---
title: "Buffer pool, page replacement và ARIES recovery"
category: "Database"
description: "Từ page cache, eviction policy và WAL semantics đến ba pha analysis, redo và undo của ARIES."
updated: 2026-10-27
translationKey: "database/buffer-management-and-aries-recovery"
---

Database không thể đọc page từ đĩa cho mỗi lần truy vấn, nên giữ page trong buffer pool. Buffer manager quyết định page nào ở RAM, pin trong lúc dùng, và khi thiếu chỗ page nào bị đẩy ra. Cùng lúc, recovery phải đảm bảo page bẩn không được ghi trước log cần thiết. Hai phần này liên kết chặt: eviction policy ảnh hưởng I/O, còn WAL protocol bảo vệ durability.

## Buffer hit, pin và dirty page

Khi query cần page, buffer pool tìm page ID. Hit thì dùng frame trong RAM; miss thì chọn frame có thể tái sử dụng, ghi page bẩn nếu cần rồi đọc page mới. Pin/reference count ngăn frame bị thay khi operation đang dùng; latch bảo vệ nội dung page khỏi concurrent mutation. Pin/latch không phải transaction lock.

Database có thể dùng buffer pool riêng thay vì để kernel page cache quản lý file. Nếu cả hai cache cùng giữ một page, dữ liệu có thể chiếm RAM hai lần và engine khó kiểm soát eviction; một số engine dùng direct I/O để tránh lớp cache của kernel. Đây là đánh đổi giữa quyền quản lý I/O/memory của database với yêu cầu alignment, behavior và durability của hệ điều hành/storage. Page đã pin phải chờ được unpin mới thành candidate; dirty page có thể được background writer flush trước khi cần tái sử dụng để tránh eviction phải chờ I/O ngay trên đường query.

### Hai lớp cache và cách chọn đường I/O

Hãy hình dung cùng một block dữ liệu có thể nằm trong buffer pool của database và kernel page cache. Hai bản cache có thể tránh được một số lần đọc vật lý, nhưng dùng RAM cho cùng dữ liệu và khiến engine khó dự đoán phần nào sẽ bị đẩy ra trước. `O_DIRECT` trên một số hệ điều hành giảm hoặc bỏ qua việc cache nội dung file ở kernel, giúp tránh double buffering; yêu cầu căn chỉnh địa chỉ/kích thước và hỗ trợ cụ thể phụ thuộc hệ điều hành, filesystem, thiết bị và engine.

`O_DIRECT` không đồng nghĩa dữ liệu đã bền trên thiết bị. Durability vẫn cần đường flush phù hợp như `fsync`/`fdatasync`, và thiết bị phải báo đúng trạng thái ghi. Vì vậy, đừng chọn direct I/O chỉ để tăng hit ratio hay vì một benchmark tổng quát. MySQL 8.4 mô tả `innodb_flush_method` theo nền tảng và workload. Chẳng hạn, `O_DIRECT` vẫn dùng `fsync` cho data/log, còn `O_DIRECT_NO_FSYNC` bỏ `fsync` sau mỗi write; hai mode direct I/O này không có cùng hành vi durability. PostgreSQL lại dựa vào cả `shared_buffers` lẫn cache của hệ điều hành. Đây là quyết định theo engine và workload, không phải quy tắc chung.

Kernel cũng có thể nhận gợi ý truy cập tuần tự/ngẫu nhiên qua `posix_fadvise`, nhưng gợi ý không buộc kernel phải giữ hay loại page nào. Memory mapping (`mmap`) cho phép chương trình truy cập file qua địa chỉ bộ nhớ, song page vẫn chịu sự quản lý của kernel page cache; ứng dụng database đổi bớt quyền tự quản lý cache/writeback lấy cách truy cập khác. Khi đọc tài liệu hoặc benchmark, hãy hỏi rõ đường I/O nào đang được dùng, cache nào được tính, và phép đo có lạnh/ấm cache hay không.

Dirty page đã đổi so với disk. Database có thể dùng steal (flush page chứa thay đổi chưa commit) hoặc no-steal; force (flush mọi page transaction khi commit) hoặc no-force. Steal cần undo để rollback dữ liệu chưa commit; no-force cần redo để phục hồi commit đã acknowledge nhưng data page chưa ghi. WAL thường phải bền trước dirty page (write-ahead rule).

Page cache tách địa chỉ logic của cây chỉ mục khỏi vị trí page trong RAM: nó nhận page ID, tìm frame đang chứa page hoặc đọc page từ địa chỉ lưu trữ tương ứng, rồi trả buffer cho storage engine. Vì page trong RAM có thể nằm ở frame bất kỳ, thứ tự frame không cần giống thứ tự page trên đĩa. Engine có thể **prefetch** các leaf kế tiếp khi range scan để I/O bắt đầu trước lúc query cần page. Ngược lại, page chỉ đọc cho một lần scan dài có thể được đẩy ra sớm; PostgreSQL dùng circular buffer cho một số sequential scan lớn. Pin các node gần root có thể giữ tầng trên của B-tree trong RAM, giảm số lần phải xuống đĩa. Các thay đổi cấu trúc được gom trong cache cũng có thể được ghi thành ít lần I/O hơn.

## FIFO, LRU, CLOCK và scan pollution

Chính sách thay page tác động đến số lần đọc đĩa, nhưng “thêm cache luôn giảm eviction” không đúng với mọi thuật toán: **Bélády’s anomaly** mô tả trường hợp tăng số frame lại làm tăng page fault với một số replacement policy. FIFO chỉ nhìn thứ tự page được nạp nên có thể đẩy root page ra trước dù root được dùng thường xuyên. LRU chuyển page vừa được truy cập về cuối hàng đợi, nhưng cập nhật danh sách trên mỗi hit có thể tranh chấp khi nhiều thread chạy đồng thời.

CLOCK-sweep đặt page cùng access bit trong vòng tròn. Kim đồng hồ bỏ qua page đang được tham chiếu; với page không được tham chiếu, bit 1 được hạ về 0 để cho page thêm một cơ hội, còn bit đã là 0 thì page có thể thành victim candidate. Cách quét này rẻ hơn exact LRU; circular buffer và compare-and-swap giúp cập nhật gọn, dù hành vi thực tế tùy biến thể. Chính sách hai hàng đợi như 2Q tách lần chạm đầu khỏi page đã được dùng lại; LRU-K dùng K lần tham chiếu gần nhất để ước lượng độ nóng.

LFU chọn nạn nhân theo số lần được truy cập; khi workload đổi, item từng nóng có thể giữ lợi thế quá lâu. TinyLFU xử lý một phần vấn đề ở bước **admission**: một frequency sketch nhỏ có aging ước lượng số lần item được dùng gần đây. Khi item mới muốn đẩy victim ra, admission policy so hai ước lượng rồi quyết định có cho item mới vào cache không. Bộ đếm nhỏ tiết kiệm RAM nhưng có sai số và không giữ toàn bộ lịch sử.

Admission, probation và protected là cách tổ chức cache có thể kết hợp với bộ ước lượng tần suất; chúng không phải ba hàng đợi bắt buộc trong định nghĩa TinyLFU. Chẳng hạn, W-TinyLFU kết hợp vùng LRU nhỏ cho item mới với main cache dùng Segmented LRU; TinyLFU quyết định ứng viên nào được nhận vào main cache. Cách kết hợp này cho item cơ hội khi vừa có một đợt truy cập dồn dập, đồng thời hạn chế scan một lượt đẩy hết working set ra ngoài. Xem [bài TinyLFU gốc](https://arxiv.org/abs/1512.00727) để phân biệt admission với chính sách thay page.

Sequential scan lớn có thể đẩy working set ra khỏi cache (scan pollution). Buffer pool có thể dùng scan-resistant region, pinning hoặc cơ chế riêng theo engine; application cũng có thể chunk query/giới hạn scan. Cache policy phải cân bằng workload, không chỉ tối đa hit ratio tổng.

## ARIES: analysis, redo, undo

ARIES là mô hình recovery dựa trên WAL với LSN, dirty-page table và transaction table. Sau crash:

1. **Analysis** bắt đầu từ checkpoint, tái dựng transaction đang chạy và page bẩn cùng `recLSN` sớm nhất.
2. **Redo** bắt đầu từ LSN nhỏ nhất cần thiết, lặp lại history để đảm bảo mọi update đã phản ánh vào page; pageLSN giúp bỏ qua record đã áp dụng.
3. **Undo** đi ngược log của transaction chưa commit, ghi compensation log record (CLR) để undo có thể resume nếu lại crash.

Ví dụ transaction ghi page A rồi page B, commit record chưa flush lúc crash. Recovery redo có thể phát lại cả hai update, sau đó undo transaction loser để state cuối không chứa thay đổi chưa commit. Transaction commit trước crash sẽ được redo kể cả page chưa flush.

### Theo dấu `recLSN`, `pageLSN` và CLR

Giả sử disk ban đầu có P=4 và Q=6, cả hai có `pageLSN=0`. Ký hiệu `5@10` nghĩa là page chứa giá trị 5 với `pageLSN=10`. Ta cố ý cho P được flush rồi bẩn lần nữa để thấy DPT lấy từ checkpoint có thể giữ `recLSN` cũ.

| Thời điểm | Log hoặc thao tác | P trong buffer → trên disk | Q trong buffer → trên disk |
| --- | --- | --- | --- |
| Ban đầu | — | chưa nạp → `4@0` | chưa nạp → `6@0` |
| LSN 10 | T1 đổi P: 4→5 | `5@10`, dirty → `4@0` | — → `6@0` |
| Checkpoint | Snapshot lưu DPT `{P:10}`; T1 còn chạy | `5@10`, dirty → `4@0` | — → `6@0` |
| LSN 20 | T2 đổi Q: 6→7 | `5@10` → `4@0` | `7@20`, dirty → `6@0` |
| LSN 30 | T1 commit; giả sử WAL bền tới 30 | `5@10` → `4@0` | `7@20` → `6@0` |
| Flush P | WAL tới 10 bền trước data page | `5@10`, clean → `5@10` | `7@20` → `6@0` |
| LSN 40 | T2 đổi P: 5→8; giả sử log bền tới 40 | `8@40`, dirty → `5@10` | `7@20`, dirty → `6@0` |
| Crash | T2 chưa commit; các frame RAM mất | mất → `5@10` | mất → `6@0` |

Khi P flush, buffer manager bỏ P khỏi DPT đang dùng. Lúc P bẩn lại ở LSN 40, `recLSN` **hiện tại** của P là 40. Nhưng checkpoint đã lưu `{P:10}` trước đó. Việc flush không nhất thiết tạo log record báo “P đã sạch”, nên Analysis dựng DPT từ checkpoint rồi thấy P đã có mục khi đọc LSN 40; nó giữ `recLSN=10`. Mốc cũ này an toàn nhưng bảo thủ: recovery có thể đọc dư log, không thể vì vậy mà bỏ sót thay đổi cần thiết.

**Analysis** quét từ checkpoint hợp lệ. T1 bị xóa khỏi transaction table khi gặp commit LSN 30; T2 còn hoạt động vì chưa có commit/end. Q được thêm vào DPT với `recLSN=20`. Sau LSN 40, DPT là `P:10, Q:20` và redo bắt đầu từ `min(recLSN)=10`.

**Redo** lặp history kể cả update của T2. Ở LSN 10, P trên disk đã có `pageLSN=10` nên bỏ qua; ARIES có thể nâng `DPT[P].recLSN` lên `pageLSN+1=11`. Ở LSN 20, Q có `pageLSN=0` nên được redo thành `Q=7@20`. LSN 30 là commit, không sửa page. Ở LSN 40, P còn `pageLSN=10` nên được redo thành `P=8@40`. Redo phục hồi trạng thái vật lý tại crash, không có nghĩa T2 đã commit; transaction table vẫn cho biết T2 là loser.

**Undo** đi ngược chuỗi `prevLSN` của T2: 40 rồi 20. Mỗi lần hoàn tác tạo một CLR (*compensation log record*) ghi hành động bù và `undoNextLSN`. CLR được redo nếu cần nhưng bản thân không bị undo. Page nhận LSN của CLR; WAL bảo vệ CLR trước khi page có thể flush.

| Log mới | Thao tác undo | Page sau thao tác | `undoNextLSN` |
| --- | --- | --- | --- |
| CLR LSN 50 | Gỡ LSN 40: P 8→5 | `P=5@50` | 20 |
| CLR LSN 60 | Gỡ LSN 20: Q 7→6 | `Q=6@60` | 0 — không còn update để undo |
| END LSN 70 | Kết thúc T2 | T1 giữ kết quả đã commit | — |

Nếu crash sau khi CLR 50 đã bền nhưng trước khi undo LSN 20, recovery lần sau redo CLR 50 để P vẫn bằng 5 rồi tiếp tục từ `undoNextLSN=20`. Nó gỡ Q mà không gỡ P lần nữa. Kết quả cuối là P=5, Q=6: T1 đã commit, mọi thay đổi của T2 đã được loại bỏ.

`recLSN` chọn vùng log có thể cần đọc; `pageLSN` cho biết page cụ thể đã nhận record chưa; `undoNextLSN` ghi tiến độ rollback. ARIES còn quy định transaction table, fuzzy checkpoint, partial rollback, WAL và log chain; xem [bài báo ARIES gốc](https://www.cs.cmu.edu/~15849g/readings/mohan92.pdf).

Trong ví dụ, LSN 40 được giả định đã bền trước crash dù T2 chưa commit. Nếu record này chưa bền, recovery không thể phát lại nó; giả định đó làm rõ vì sao transaction chưa commit vẫn có thể để lại log record cần redo trước khi được undo.

Trong pha Redo, mỗi log record được kiểm tra theo thứ tự; các điều kiện sau giúp tránh đọc hoặc áp dụng thừa:

| Record muốn redo | Quyết định | Lý do |
| --- | --- | --- |
| Page không có trong dirty page table | Bỏ qua | Recovery không ghi nhận cập nhật nào có thể còn chưa flush cho page này kể từ checkpoint. |
| LSN của record nhỏ hơn `recLSN(page)` | Bỏ qua | Record trước mốc này không thể là cập nhật đầu tiên còn thiếu trên page. |
| `pageLSN` trên disk ≥ LSN của record | Bỏ qua | Page đã chứa record đó hoặc một thay đổi mới hơn. |
| Page còn dirty, record ≥ `recLSN`, và `pageLSN` nhỏ hơn record | Áp dụng redo | Đây là thay đổi có thể còn thiếu để phục hồi trạng thái tại thời điểm crash. |

Đây là thứ tự kiểm tra ở mức page; recovery còn xét loại record, log chain và trạng thái transaction. `recLSN` giới hạn vùng log có thể cần xem, còn `pageLSN` quyết định page cụ thể đã nhận thay đổi hay chưa.

Ba mốc thường bị nhầm: **log record đã được tạo**, **log đã được flush bền**, và **data page đã được flush**. WAL yêu cầu log liên quan phải bền trước khi page bẩn được ghi; commit policy quyết định lúc nào ACK được gửi. `pageLSN` cùng checksum giúp nhận biết replay/torn-page issues nhưng không bù cho storage giả vờ đã flush khi chưa bền.

### Checkpoint, WAL và ranh giới phục hồi

Fuzzy checkpoint ghi `begin_checkpoint` rồi `end_checkpoint` chứa transaction table và dirty-page table (DPT), trong khi transaction và ghi page vẫn tiếp diễn. Recovery chỉ dùng checkpoint đã được công bố bền vững trong metadata điều khiển WAL; nếu checkpoint mới bị crash giữa chừng, nó quay về checkpoint hoàn chỉnh trước đó. Checkpoint thu hẹp log phải quét, không phải snapshot đầy đủ của database.

Có một khác biệt cần giữ rõ khi đọc sách. *Database Internals*, trang in 160, mô tả cách vận hành trong đó checkpoint chờ flush các page được liệt kê trước khi cập nhật `last_checkpoint`. Bài báo ARIES gốc nói thuật toán không yêu cầu flush dirty page như một phần của checkpoint; background writer có thể ghi chúng liên tục. Vì vậy “checkpoint phải flush hết DPT” là chính sách của một cách triển khai, không phải bất biến của ARIES. Dù checkpoint chủ động flush thêm page hay không, DPT và `recLSN` cho recovery một điểm redo an toàn.

WAL segment cũng không thể được tái sử dụng chỉ vì đã có checkpoint. Hệ thống phải giữ log từ mốc sớm nhất còn cần cho dirty page hoặc undo của transaction đang chạy, cộng mọi log còn cần cho archive, backup hay replica. Quét ít log hơn giúp startup nhanh hơn; giữ log lâu hơn tốn disk hơn.

## WAL, commit và durability

WAL là cấu trúc append-only; mỗi record nhận một **LSN** tăng đơn điệu. Record được gom trong log buffer rồi ghi theo thứ tự. Trong mô hình commit bền của ARIES, transaction chỉ được ACK sau khi log bền tới commit LSN. Đây là lựa chọn durability của engine: `synchronous_commit=off` trong PostgreSQL có thể ACK trước local flush, còn MySQL 8.4 có các mức `innodb_flush_log_at_trx_commit` làm thay đổi lúc flush. Với cấu hình bất đồng bộ, một số transaction đã ACK có thể mất sau crash dù recovery vẫn giữ database nhất quán. Điều đó khác với **no-force**: no-force chỉ nói data page chưa cần flush khi commit, không có nghĩa WAL cũng được bỏ flush. Checkpoint giúp thu hẹp log cần đọc khi khởi động, nhưng log chỉ được cắt bỏ khi mọi page cần thiết đã được đồng bộ và không còn backup, replica hay consumer nào cần đoạn log đó. Fuzzy checkpoint ghi điểm bắt đầu và kết thúc cùng transaction table và dirty-page table; transaction vẫn tiếp tục trong lúc checkpoint chạy.

**Physical log** lưu before/after image hoặc byte change của page; redo trực tiếp nhưng gắn với layout. **Logical log** lưu thao tác như “thêm record X cho key Y”; nó diễn tả undo ở mức thao tác nhưng phải định nghĩa trạng thái được phép áp dụng và bảo toàn thứ tự/idempotence. Engine có thể phối hợp logical undo với physical redo. Shadow paging là lựa chọn khác: ghi page mới theo copy-on-write rồi công bố bằng cách chuyển con trỏ từ bản cũ sang bản mới.

Durability còn phụ thuộc việc hệ điều hành và thiết bị lưu trữ thật sự thực hiện flush. `fsync` yêu cầu đồng bộ dữ liệu xuống storage, nhưng lỗi I/O và cách hệ điều hành báo lỗi có thể tinh vi; database phải thiết kế, kiểm tra và phản ứng với lỗi flush thay vì giả định một lời gọi thành công chứng minh mọi page đã được ghi đúng.

### Lỗi `fsync` có thể đến muộn và phụ thuộc hệ điều hành

Với buffered I/O, một lệnh `write` có thể chỉ đưa dữ liệu vào page cache của kernel. Lỗi thật chỉ xuất hiện khi kernel ghi page đó ra thiết bị; vì thế ứng dụng có thể nhìn thấy lỗi ở một lần `fsync` sau đó, thậm chí từ file descriptor khác đang mở cùng file. Trên Linux, kernel 4.13 cải thiện cơ chế ghi nhớ và báo lỗi writeback: phần lớn filesystem cục bộ báo lỗi cho các descriptor đang mở khi lỗi được ghi nhận. Descriptor mở sau đó không nhất thiết nhìn thấy lỗi cũ; filesystem mạng có thể theo dõi chính xác descriptor gây ghi lỗi hơn. Vì vậy hành vi không thể khái quát cho mọi filesystem và phiên bản.

Đây không chỉ là vấn đề log cảnh báo. Sau writeback failure, một số hệ điều hành có thể không biết chính xác dữ liệu nào còn ở page cache; gọi `fsync` lần nữa có thể báo thành công dù write trước đã bị quên. PostgreSQL 14 mặc định `data_sync_retry=off`: lỗi flush data file dẫn tới PANIC và dừng server để tránh tiếp tục dựa trên trạng thái không chắc chắn. Bật `data_sync_retry` cho phép server báo lỗi rồi thử flush ở checkpoint sau, nhưng chỉ nên cân nhắc sau khi hiểu semantics của OS/storage. Tài liệu PostgreSQL 14 cũng cảnh báo riêng rằng khi đồng bộ các file trước crash recovery, Linux trước 5.8 có thể không báo một số lỗi I/O cho PostgreSQL; thông báo có thể chỉ nằm trong kernel log. Khi flush fail, xử lý nguyên nhân phần cứng/filesystem và phục hồi bằng WAL theo runbook; đừng coi lần `fsync` retry thành công là bằng chứng dữ liệu đã an toàn.

Đoạn này tách ba điểm thường bị gộp: write được kernel nhận, lỗi writeback được quan sát, và dữ liệu thực sự bền trên thiết bị. Đọc [PostgreSQL 14 error handling](https://www.postgresql.org/docs/14/runtime-config-error-handling.html), [Linux `fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html), và [Linux VFS writeback errors](https://www.kernel.org/doc/html/latest/filesystems/vfs.html#handling-errors-during-writeback) theo đúng OS/filesystem triển khai.

Recovery phải xử lý torn page, checksum, partial write, doublewrite/copy-on-write và disk flush semantics theo engine. Vì vậy WAL, checkpoint và buffer eviction là một protocol chung: page dirty không thể bị quên trước khi log còn khả năng tái tạo hoặc hoàn tác thay đổi.

*Database Internals*, ch. 5, dùng ARIES làm khung recovery và phân tích cache replacement. Đối chiếu I/O và buffer của engine trong [InnoDB redo log](https://dev.mysql.com/doc/refman/8.4/en/innodb-redo-log.html), [`innodb_flush_method` của MySQL 8.4](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_flush_method), [PostgreSQL 14 resource consumption](https://www.postgresql.org/docs/14/runtime-config-resource.html) và [Linux page cache](https://docs.kernel.org/6.10/mm/page_cache.html). Đối chiếu commit và atomicity với [PostgreSQL 18 WAL introduction](https://www.postgresql.org/docs/18/wal-intro.html), [PostgreSQL 18 WAL settings](https://www.postgresql.org/docs/18/runtime-config-wal.html), [MySQL 8.4 flush at commit](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_flush_log_at_trx_commit) và [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html).

## Tự kiểm tra

**Vì sao no-force cần redo?** Commit có thể bền nhưng page của nó chưa được flush trước crash.

**Vì sao steal cần undo?** Page có thể chứa thay đổi chưa commit đã được ghi xuống disk.

**CLOCK là LRU chính xác?** Không; đó là xấp xỉ ít overhead hơn.

**Checkpoint lưu `recLSN(P)=10`, nhưng P đã flush rồi lại dirty ở LSN 40. Vì sao redo không bỏ sót update 40?** DPT checkpoint giữ mốc cũ theo hướng bảo thủ; `pageLSN` của P trên disk là 10 nên redo bỏ LSN 10, rồi vẫn phát lại LSN 40.

**Nếu máy crash sau CLR LSN 50 mà trước khi undo Q thì làm sao biết phải tiếp tục ở đâu?** Recovery redo CLR 50, đọc `undoNextLSN=20` và tiếp tục undo từ LSN 20; nó không undo P lần thứ hai.

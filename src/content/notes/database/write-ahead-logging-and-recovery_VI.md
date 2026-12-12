---
title: "WAL và phục hồi sau crash"
category: "Database"
description: "Theo dấu một transaction từ page trong RAM đến WAL bền vững, rồi xem database dùng redo, undo và checkpoint để khôi phục sau crash ra sao."
updated: 2026-11-06
translationKey: "database/write-ahead-logging-and-recovery"
---

Một transaction đổi số dư từ **10 thành 7**. Database trả lời `COMMIT` thành công, nhưng page chứa số dư vẫn chỉ nằm trong RAM. Ngay sau đó máy mất điện. Khi khởi động lại, database lấy đâu ra số 7?

Câu trả lời nằm ở **write-ahead log (WAL)**: trước khi page dữ liệu được ghi xuống file bảng, database ghi lại đủ thông tin để phục hồi vào một log bền vững. Nhờ vậy, commit không cần chờ mọi page liên quan được ghi xong. Cách làm này nhanh hơn ghi ngẫu nhiên nhiều page, nhưng chỉ đúng khi thứ tự ghi và ranh giới bền vững được giữ chính xác.

## Một thay đổi có hai bản ở hai nơi

Database thường giữ một bản page đang dùng trong buffer pool. Khi transaction sửa page, page trong RAM trở thành **dirty**: nội dung mới chưa đồng bộ với bản trên storage. Một log buffer khác giữ các log record mô tả thao tác. Đây là hai vùng đệm khác nhau; ghi vào buffer trong RAM chưa có nghĩa dữ liệu đã bền vững.

Khi buffer pool đầy, chính sách thay page như FIFO, LRU hoặc CLOCK chọn page có thể đưa ra. Page sạch có thể bị loại nếu không còn được dùng; page dirty cần được flush trước khi bị thay thế. Engine thường cho tiến trình nền ghi trước một phần page dirty để tránh phải dồn I/O đúng lúc query cần chỗ trống. Thuật toán chọn page quyết định hiệu năng cache; WAL đảm bảo thứ tự ghi cần thiết cho an toàn dữ liệu.

```text
Transaction sửa row
        │
        ├── cập nhật page trong buffer pool ──► dirty page ──► file dữ liệu
        │
        └── tạo log record ──► log buffer ──► WAL/redo log ──► storage bền vững
```

Database thường ghi WAL theo thứ tự nối tiếp, còn data page có thể nằm rải rác trong nhiều file. Vì thế, ép bền vững một đoạn log liên tục thường rẻ hơn ép ghi ngay từng page dữ liệu đã sửa. Database có thể gom nhiều thao tác lên cùng page, ghi page xuống sau, và vẫn khôi phục được nếu process hoặc máy dừng giữa chừng.

## Write-ahead là một quy tắc về thứ tự

“Write ahead” không có nghĩa ghi toàn bộ log trước khi bắt đầu sửa page. Nó có nghĩa là **log phải đi trước data page tương ứng trên storage bền vững**:

1. Database tạo log record cho thay đổi.
2. Database cập nhật page trong buffer pool và đánh dấu page là dirty.
3. Trước khi ghi page đó xuống file dữ liệu, hệ thống phải bảo đảm WAL đã bền vững ít nhất đến LSN của thay đổi trên page.
4. Trước khi báo commit thành công theo chế độ đồng bộ, hệ thống phải làm bền vững commit record và các log record đứng trước nó.

Mỗi log record có một **log sequence number (LSN)** tăng dần. Page thường ghi lại LSN mới nhất đã áp dụng. Khi recovery đọc log, LSN giúp xác định thứ tự và tránh áp dụng lại một thay đổi lên page đã chứa thay đổi đó. Chi tiết trường LSN và điều kiện bỏ qua redo tùy engine; đây là mô hình phổ biến, không phải một định dạng file dùng chung cho mọi database.

Quy tắc này giải thích vì sao “đã gọi `write()`” chưa đồng nghĩa “đã lưu bền”. Dữ liệu có thể vẫn đang ở log buffer, cache của hệ điều hành hoặc cache ghi của thiết bị. `fsync` hay cơ chế tương đương yêu cầu các tầng bên dưới đẩy dữ liệu xuống storage, nhưng kết quả còn phụ thuộc hệ điều hành, filesystem, firmware và thiết bị có thực hiện đúng cam kết hay không. Tài liệu [PostgreSQL 18 về reliability](https://www.postgresql.org/docs/18/wal-reliability.html) mô tả rõ những tầng cache và rủi ro này.

## Log ghi byte hay ghi thao tác?

Log có thể lưu **before-image** và **after-image**, phần byte bị sửa trên page, hoặc thao tác ở mức cao như “thêm record có khóa K”. Log vật lý cho biết chính xác vùng dữ liệu cần phục hồi; log logic cần hiểu ngữ nghĩa thao tác và trạng thái mà thao tác được áp dụng lên. Nhiều thiết kế kết hợp hai mức: redo vật lý để phát lại nhanh, undo logic để hoàn tác linh hoạt hơn. Không phải engine nào cũng dùng một kiểu log duy nhất cho mọi giai đoạn.

Một hướng khác là **shadow paging**: thay vì sửa page đang công bố, database ghi bản copy mới ở nơi khác, làm bền vững các page mới trước, rồi đổi root/pointer để công bố phiên bản mới một cách nguyên tử. Crash trước khi đổi pointer thì bản cũ vẫn là bản hiện hành; crash sau khi pointer mới đã bền vững thì database dùng bản mới. Cách này tránh một số nhu cầu của log page truyền thống, nhưng phải copy page/tree, thu hồi bản cũ và phối hợp nhiều cập nhật; việc đó có thể tốn ghi và tạo phân mảnh. WAL và shadow paging là hai chiến lược có đánh đổi khác nhau, không phải một bên luôn tốt hơn.

## Commit chờ điều gì, và vì sao có thể gom nhiều commit?

Trong cấu hình đồng bộ, database thường chỉ trả lời thành công sau khi commit record đã được flush bền vững. **Không cần chờ mọi data page**: nếu page chưa kịp ghi, recovery sẽ dựng lại nó từ WAL. Trong chế độ bất đồng bộ, database có thể trả lời sớm hơn; mất điện ngay sau đó có thể làm mất một số transaction mà ứng dụng đã nhận là thành công.

Một lần flush WAL có thể bao gồm commit record của nhiều transaction đang chờ cùng lúc. Cách **group commit** này vẫn cho từng transaction biết khi nào log của nó đã qua ranh giới bền vững, đồng thời chia sẻ chi phí flush. Nó giảm số lần I/O, chứ không biến log buffer trong RAM thành storage bền vững.

Tên cấu hình và lời hứa cụ thể khác nhau giữa các engine. Trong PostgreSQL 18, `synchronous_commit` điều khiển mức WAL phải hoàn tất trước khi trả lời; giá trị mặc định `on` chờ WAL được flush ở node hiện tại, còn `off` có thể làm mất transaction gần đây khi hệ điều hành hoặc máy crash. Với InnoDB trong MySQL 8.4, `innodb_flush_log_at_trx_commit=1` ghi và flush redo log theo từng commit; các chế độ `0` và `2` có thể làm mất transaction gần đây. Đây là ví dụ theo phiên bản, không nên đem cấu hình của engine này áp vào engine kia. Xem [PostgreSQL WAL configuration](https://www.postgresql.org/docs/18/runtime-config-wal.html) và [MySQL 8.4 InnoDB parameters](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html).

## Steal và no-force quyết định recovery cần gì

Hai câu hỏi về buffer pool quyết định database phải giữ loại thông tin nào trong log:

- **Steal hay no-steal:** page có chứa thay đổi chưa commit có được ghi xuống storage để giải phóng buffer hay không? Nếu được, recovery phải có cách bỏ thay đổi chưa commit.
- **Force hay no-force:** khi commit, có bắt buộc ghi tất cả page bị sửa xuống storage hay không? Nếu không, recovery phải có cách phát lại thay đổi đã commit nhưng page chưa kịp ghi.

| Chính sách | Hệ quả khi crash | Thông tin recovery có thể cần |
|---|---|---|
| Steal | Page chưa commit có thể đã xuống storage | Undo thay đổi chưa commit |
| No-steal | Page chưa commit không được phép xuống storage | Không cần undo page đó vì crash |
| No-force | Page của transaction đã commit có thể chưa xuống storage | Redo thay đổi đã commit |
| Force | Page của transaction phải xuống storage trước commit | Giảm nhu cầu redo cho transaction đã commit, nhưng commit chậm hơn |

**Steal + no-force** cho phép dùng cache linh hoạt và commit mà không chờ mọi page, nên là lựa chọn phổ biến. Cái giá là cần đủ thông tin để vừa redo phần đã commit nhưng chưa có trên page, vừa undo phần chưa commit đã bị ghi ra. Ma trận này là mô hình tổng quát; engine có thể tổ chức log và recovery khác nhau.

## ARIES khôi phục theo ba lượt

`Database Internals` dùng ARIES để giải thích một thiết kế recovery cho chính sách steal/no-force. ARIES không phải tên khác của WAL và cũng không có nghĩa PostgreSQL hay InnoDB triển khai nguyên xi thuật toán này.

1. **Analysis:** bắt đầu từ checkpoint gần nhất, dựng lại những transaction còn hoạt động và các page có thể cần redo.
2. **Redo:** phát lại lịch sử cần thiết để đưa page về trạng thái đã tồn tại ngay trước lúc crash. Trong ARIES, lượt này có thể phát lại thao tác của cả transaction chưa commit.
3. **Undo:** lần theo các transaction chưa commit và hoàn tác chúng theo thứ tự ngược. Mỗi bước undo có thể ghi **compensation log record (CLR)** để nếu crash lần nữa, recovery biết phần undo nào đã làm xong.

Hãy tưởng tượng page trên đĩa có LSN `40`, còn WAL đã ghi thay đổi ở LSN `41`, `42` và checkpoint lưu trạng thái có thể dùng để khởi đầu recovery. Recovery lần lượt kiểm tra log và page: nếu page đã phản ánh record thì không cần làm lại; nếu chưa, redo cập nhật page. Sau đó, nếu transaction sở hữu LSN `42` chưa commit, undo đưa hiệu ứng đó ra khỏi trạng thái cuối. Việc phát lại trước rồi hoàn tác giúp khôi phục lịch sử page nhất quán thay vì đoán page nào đã kịp ghi.

Đây là một mô hình giải thích. PostgreSQL 18 mô tả crash recovery bằng cách đọc từ điểm redo trong WAL; InnoDB mô tả việc áp dụng redo rồi rollback transaction chưa hoàn tất. Không nên gán cho hai engine mọi chi tiết nội bộ của ARIES.

Khác biệt này không chỉ là tên gọi. Theo *PostgreSQL 14 Internals*, PostgreSQL phục hồi page bằng cách phát lại WAL theo LSN; transaction không có trạng thái commit sau crash được xem là đã abort, nên startup không cần một lượt ARIES-style undo để ghi ngược từng page. InnoDB thì redo các thay đổi cần thiết rồi rollback transaction chưa commit bằng undo information; MySQL 8.4 có thể tiếp tục rollback đó ở background sau khi bắt đầu nhận kết nối, nên transaction vừa khôi phục có thể còn giữ lock một lúc. Đây là khác biệt trong cách engine hiện thực recovery, không phải khác biệt về kết quả mà transaction đã commit cần đạt được.

## Checkpoint rút ngắn đường phục hồi

Nếu lần nào khởi động database cũng phải đọc log từ ngày đầu tiên, startup sẽ ngày càng lâu và log không thể được tái sử dụng. **Checkpoint** ghi lại một mốc để recovery biết từ đâu cần xem xét lại lịch sử, và cho phép giải phóng log cũ khi không còn yêu cầu nào khác cần giữ chúng.

Checkpoint không phải backup, cũng không luôn có cùng một quy trình ở mọi engine. ARIES dùng **fuzzy checkpoint**: ghi trạng thái các transaction và dirty page trong khi công việc vẫn tiếp tục, rồi hoàn tất khi những điều kiện của checkpoint đã thỏa mãn. PostgreSQL 18 flush các dirty data page của checkpoint và ghi checkpoint record vào WAL; recovery lấy redo point từ record đó. InnoDB dùng fuzzy checkpoint, ghi dần các page đã sửa theo từng batch và ghi checkpoint LSN trong redo log. Cả hai tránh dừng toàn bộ database để chép mọi dữ liệu trong một khoảnh khắc, nhưng chi tiết và tên mốc không giống nhau. Xem [PostgreSQL checkpoint configuration](https://www.postgresql.org/docs/18/wal-configuration.html) và [InnoDB checkpoints](https://dev.mysql.com/doc/refman/8.4/en/innodb-checkpoints.html).

Checkpoint quá dày làm tăng I/O và có thể tăng lượng log phát sinh sau checkpoint; quá thưa có thể làm recovery dài hơn và cần giữ nhiều log hơn. Vì vậy, checkpoint là một đánh đổi giữa tải ghi thường ngày, dung lượng log và thời gian khởi động sau sự cố.

## WAL không tự sửa được mọi page bị ghi dở

WAL bảo đảm log đi trước page, nhưng một lần ghi page có thể bị ngắt giữa chừng. Kết quả là **torn page**: một phần page mang dữ liệu mới, phần còn lại là dữ liệu cũ. Các log record chỉ mô tả thay đổi nhỏ có thể không đủ để hiểu page hỗn hợp đó.

- PostgreSQL có `full_page_writes`: lần sửa đầu tiên của một page sau checkpoint ghi thêm ảnh đầy đủ của page vào WAL. Recovery có thể khôi phục page nếu lần ghi data page bị xé. Cơ chế này làm WAL lớn hơn.
- InnoDB có **doublewrite buffer**: ghi page đã flush vào vùng trung gian trước khi ghi tới vị trí cuối trong data file; sau crash, bản tốt ở vùng này có thể sửa page ghi dở.
- Checksum giúp phát hiện một số dạng hỏng, nhưng tự nó không tái tạo nội dung bị mất.

Đây là các cách bảo vệ page ở mức engine; chúng không thay cho backup, cũng không cứu được mọi hỏng hóc ở storage. Tham khảo [PostgreSQL `full_page_writes`](https://www.postgresql.org/docs/18/runtime-config-wal.html) và [InnoDB doublewrite buffer](https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html).

## WAL, redo log và binary log không phải một thứ

Tên gọi phụ thuộc sản phẩm. PostgreSQL gọi log phục hồi chính là WAL. InnoDB gọi log phục hồi của mình là **redo log**. Cả hai cho phép engine khôi phục page sau crash, nhưng bố cục log và quy trình phục hồi cụ thể là riêng của từng engine.

MySQL còn có **binary log**. InnoDB redo log phục vụ crash recovery của storage engine; binary log lưu các sự kiện thay đổi ở cấp server để replication và point-in-time recovery. Khi bật cả hai, cấu hình flush của redo và đồng bộ binary log là hai phần riêng cần phối hợp. Chẳng hạn, tài liệu MySQL 8.4 khuyến nghị `innodb_flush_log_at_trx_commit=1` và `sync_binlog=1` cho thiết lập transactional replication bền vững. Một log bền vững không tự động bảo đảm log còn lại cũng bền vững.

## Crash recovery khác backup và PITR

| Công cụ | Câu hỏi nó trả lời | Ví dụ |
|---|---|---|
| Crash recovery | Làm sao tiếp tục nhất quán sau khi process hoặc máy dừng bất ngờ? | Đọc WAL/redo từ checkpoint; redo điều đã commit, xử lý phần chưa commit |
| Backup/restore | Làm sao lấy lại dữ liệu khi file hoặc máy bị mất, bị hỏng hay dữ liệu bị xóa nhầm? | Khôi phục một bản nền đã kiểm tra |
| Point-in-time recovery (PITR) | Làm sao khôi phục tới trước một thao tác sai? | Cài bản backup nền rồi phát lại WAL hoặc binary log đến mốc đã chọn |

PITR cần **cả bản nền lẫn chuỗi log liên tục** bao phủ từ thời điểm backup đến mốc muốn khôi phục. PostgreSQL gọi cách này là continuous archiving; MySQL có thể phát lại binary log sau khi restore backup. Replica không thay cho backup: xóa nhầm có thể được nhân sang replica. Vì thế, cần kiểm thử restore, lưu bản backup và log ở failure domain phù hợp, và xác định **RPO** (mất tối đa bao nhiêu dữ liệu) cùng **RTO** (mất tối đa bao lâu để phục hồi). Xem [PostgreSQL continuous archiving/PITR](https://www.postgresql.org/docs/18/continuous-archiving.html) và [MySQL point-in-time recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).

## Đọc hai ranh giới crash

```mermaid
sequenceDiagram
    participant T as Transaction
    participant B as Buffer pool
    participant W as WAL / redo log
    participant S as Storage
    T->>B: Đổi số dư 10 thành 7
    T->>W: Ghi log record và commit record
    W->>S: Flush log tới mốc commit
    Note over B,S: Crash trước khi data page được flush
    S->>B: Recovery đọc log từ checkpoint
    B->>B: Redo phần đã commit; undo phần chưa commit
```

**Crash trước khi commit record bền vững:** database không thể coi transaction là đã commit chỉ vì client đã gửi yêu cầu. Nếu page của nó đã bị ghi xuống (steal), recovery cần undo; nếu page chưa bị ghi, thao tác đó có thể chỉ tồn tại trong vùng nhớ bị mất.

**Crash sau khi commit record bền vững nhưng trước khi data page được ghi:** với cấu hình đồng bộ và storage thực hiện đúng flush, transaction đã commit có thể được redo từ log. Nếu ứng dụng cho phép asynchronous commit, replica acknowledgment khác, `fsync` bị tắt, hoặc thiết bị báo flush thành công khi dữ liệu còn trong cache dễ mất điện, lời hứa thay đổi theo cấu hình và fault model. Thứ tự data bền vững trước, commit record bền vững sau tạo ranh giới quyết định của transaction trên một node. (DDIA 2, Ch.8, PDF p.347.)

## Tự kiểm tra

**Vì sao commit có thể thành công khi page chưa nằm trong data file?** Vì commit chờ log cần thiết qua ranh giới bền vững; log đủ để dựng page sau crash.

**Steal + no-force cần cả undo và redo để làm gì?** Undo bỏ thay đổi chưa commit có thể đã xuống đĩa; redo đưa thay đổi đã commit nhưng chưa kịp xuống đĩa trở lại.

**Checkpoint đã là backup chưa?** Chưa. Checkpoint rút ngắn crash recovery; backup giúp phục hồi khi mất dữ liệu hoặc cần quay lại trước thao tác sai.

**`fsync` có bảo đảm trước mọi kiểu mất dữ liệu không?** Không. Nó chỉ có ý nghĩa trong giới hạn hành vi hệ điều hành, filesystem, controller và storage; cấu hình flush cùng các thiết bị phải thực hiện đúng cam kết.

Nguồn đọc: *Database Internals*, chương 5, PDF pp.157–164; *Designing Data-Intensive Applications*, ấn bản 2, chương 8, PDF pp.306–307; *PostgreSQL 14 Internals*, chương 10–11, PDF pp.192–204, 220; PostgreSQL 18 và MySQL 8.4 Reference Manual liên kết trong bài. Các chi tiết cấu hình được ghi theo phiên bản tài liệu, không phải mặc định chung cho mọi database.

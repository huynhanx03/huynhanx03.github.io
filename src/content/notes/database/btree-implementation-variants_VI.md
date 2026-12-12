---
title: "B-tree trên đĩa: split, sibling link và các biến thể cập nhật"
category: "Database"
description: "Theo dõi split, merge và cách các biến thể B-tree đổi chi phí giữa đường đọc, đường ghi, bộ nhớ và thu hồi page."
updated: 2026-11-05
translationKey: "database/btree-implementation-variants"
---

Một B-tree giữ các khóa theo thứ tự trong những page có kích thước hữu hạn. Khi chèn làm một page hết chỗ, cây phải tạo page mới mà vẫn bảo đảm mỗi khóa tìm được ở đúng nơi. Câu chuyện không dừng ở thao tác chia đôi: trong lúc parent chưa biết page mới, reader vẫn phải tìm đúng; khi xóa, các page quá thưa cần được cân bằng; và mọi page cũ chỉ được thu hồi khi không còn reader cần chúng.

Ta sẽ theo một ví dụ nhỏ xuyên suốt bài: page lá P đang giữ **[10, 20, 30]**, có page kế tiếp R giữ **[40, 50]**, và ta chèn khóa **25**. Ví dụ dùng cây hướng tới leaf như B+ tree, nơi separator ở internal page định tuyến tới leaf; một số cách trình bày B-tree lưu record ngay ở internal node, nên hình dạng cụ thể sẽ khác nhưng nguyên tắc chia khoảng vẫn vậy.

Trên đĩa, parent thường giữ **page number** hoặc page ID thay vì địa chỉ RAM. Nếu các page nằm trong cùng một file và có kích thước cố định, database có thể định vị page bằng `byte_offset = page_number × page_size`. Đây là cách chuyển số page thành vị trí trong file; một engine vẫn có thể cần thêm lớp ánh xạ nếu page nằm trong tablespace, segment hoặc file khác.

## Một page chịu trách nhiệm cho khoảng khóa nào?

Internal page dùng separator để chia các khoảng khóa cho child pages. Trong ví dụ, separator **40** có nghĩa là khóa nhỏ hơn 40 đi về P, còn khóa từ 40 trở lên đi về R. Quy ước chính xác ở biên phải phụ thuộc cách lưu separator và cách xử lý khóa trùng; khi có duplicate, implementation thường cần thêm tie-breaker như row ID để thứ tự vẫn xác định.

Nếu một internal page có N separator thì thường cần N+1 child pointer. Separator tạo ra các ranh giới; các pointer trỏ tới khoảng trước, giữa và sau những ranh giới đó. Một số format lưu child cuối trong header vì phía sau nó không còn separator. Đây là cách bố trí pointer của parent, không phải high key của child.

Mỗi page là một đơn vị I/O và thường được tìm bằng binary search trên các separator hoặc slot. Page lớn làm fanout tăng, cây có thể thấp hơn và lookup đi qua ít page hơn; đổi lại page có thể phải đọc hoặc giải mã nhiều byte hơn, còn khóa/payload dài làm số entry chứa được giảm. Vì vậy split thường phải chia theo số byte và kích thước cell, không đơn giản cắt đôi số lượng key.

## Split: làm page mới mà reader vẫn tìm đúng

Khi P đầy, ta sắp các khóa sau insert rồi phân phối chúng lên hai page. Với ví dụ này, P có **[10, 20, 25, 30]**; split có thể giữ **[10, 20]** ở page trái và chuyển **[25, 30]** sang page mới Q. Parent cần boundary separator **25** để các tìm kiếm mới đi thẳng tới đúng page. Tùy cây và policy, separator có thể là bản sao của khóa đầu ở page phải hoặc một giá trị phân cách tương đương.

Một split có thể kéo dài qua nhiều tầng:

1. Tìm page lá và xác nhận page không còn đủ chỗ.
2. Cấp page Q, phân phối cell, slot và khoảng khóa giữa P với Q.
3. Sửa sibling link và high key nếu định dạng dùng chúng; bảo đảm page mới có thể đọc được trước khi công bố con trỏ trỏ tới nó.
4. Chèn separator và child pointer vào parent.
5. Nếu parent cũng đầy, split tiếp ở tầng đó. Nếu root đầy, tạo root mới và cây cao thêm một tầng.

Split là thay đổi cấu trúc, nên engine còn phải phối hợp với reader/writer đồng thời và với recovery sau crash. WAL, page latch, versioning hoặc một quy tắc publish khác có thể bảo vệ quá trình này; không có một thứ tự ghi duy nhất dùng được cho mọi engine. Bất biến cần giữ là không có khoảng khóa nào bị mất khỏi cây đang được reader quan sát, và recovery không để page mới hoặc parent pointer ở trạng thái nửa ghi mà không thể giải thích.

### Theo dõi reader trong trạng thái half-split

B-link tree bổ sung high key và sibling link để parent có thể được cập nhật trễ. High key là cận trên page hiện đang phục vụ. Nếu một reader đi theo parent cũ tới P nhưng khóa cần tìm lớn hơn high key của P, reader đi sang sibling bên phải thay vì dừng ở page cũ. Trong khoảng chuyển tiếp đó, Q đã truy cập được qua sibling link dù parent chưa có child pointer trực tiếp tới Q.

Trong sơ đồ, separator 40 vẫn còn ở parent giữa chừng. Reader tìm 25 vì thế đi vào P; nó thấy 25 lớn hơn high key 20, rồi theo link sang Q. Sau khi parent nhận separator 25, những reader bắt đầu sau đó có thể đi thẳng tới Q. Sibling link vẫn có ích cho range scan và di chuyển giữa các page.

```mermaid
flowchart LR
  subgraph before["1. Trước split"]
    direction TB
    P1["Parent: separator 40"] -->|"khóa dưới 40"| L1["P: 10, 20, 30 · high key 30"]
    P1 -->|"khóa từ 40"| R1["R: 40, 50"]
    L1 -. "sibling" .-> R1
  end
  subgraph half["2. Half-split · parent chưa đổi"]
    direction TB
    P2["Parent cũ: separator 40"] -->|"khóa dưới 40"| L2["P: 10, 20 · high key 20"]
    P2 -->|"khóa từ 40"| R2["R: 40, 50"]
    L2 -. "25 lớn hơn high key · đi phải" .-> Q2["Q: 25, 30 · high key 30"]
    Q2 -. "sibling" .-> R2
  end
  subgraph after["3. Parent đã cập nhật"]
    direction TB
    P3["Parent: separator 25, 40"] -->|"khóa dưới 25"| L3["P: 10, 20"]
    P3 -->|"25 đến dưới 40"| Q3["Q: 25, 30"]
    P3 -->|"khóa từ 40"| R3["R: 40, 50"]
    L3 -. "sibling" .-> Q3
    Q3 -. "sibling" .-> R3
  end
```

High key và rightmost child pointer có vai trò khác nhau. Rightmost pointer là cách parent biểu diễn child cuối trong N+1 khoảng của chính nó. High key mô tả cận trên của một page; sibling link cho phép đi tiếp khi reader đã tới page cũ. B-link tree phối hợp high key với sibling link để chịu được parent update trễ. Không phải engine nào cũng dùng B-link tree, và sibling links hai chiều có thể làm split/merge tốn thêm ghi vì phải sửa cả link tiến lẫn link lùi.

## Merge và rebalance sau khi xóa

Xóa key có thể làm page gần rỗng. Nếu để quá nhiều page thưa, cây dùng dung lượng kém và range scan phải chạm nhiều page hơn. Engine có thể lấy một số entry từ sibling đông hơn để page vẫn đủ đầy; nếu hai page gộp vừa một page, có thể merge rồi xóa separator/pointer tương ứng khỏi parent. Nếu parent sau đó quá thưa, việc cân bằng có thể lan lên trên.

Rebalance giúp tăng occupancy và đôi khi giữ cây thấp hơn, nhưng thêm các page cần khóa, ghi và cập nhật separator. B*-tree trì hoãn split bằng cách phân phối entry giữa hai sibling đã gần đầy. Khi cả hai hết chỗ, thuật toán có thể chia dữ liệu của hai page thành ba page, mỗi page xấp xỉ hai phần ba đầy. Đổi lại, split phải quản lý nhiều sibling và separator hơn. Đừng hiểu tỷ lệ occupancy là hằng số cho mọi implementation: payload có độ dài biến thiên và policy cụ thể quyết định kết quả.

Một engine cũng có thể dùng lazy deletion hoặc ghost record. Khi đó xóa logic không lập tức gộp page; cleanup diễn ra sau khi không còn reader cần phiên bản cũ. Đó là cách dời chi phí và giảm công việc ngay trên transaction, nhưng page/index có thể lớn hơn cho tới khi maintenance chạy.

## Metadata, slot và overflow quyết định cách page được đọc

Page header thường chứa loại page, level trong cây, số slot, ranh giới vùng trống, cờ trạng thái và một phần thông tin điều hướng. Binary search không nhất thiết so sánh những cell nằm liên tiếp theo thứ tự vật lý: trong slotted page, cell có thể nằm theo thứ tự chèn còn slot-offset array được sắp theo key. Tìm ở slot giữa, theo offset đọc key, rồi thu hẹp nửa khoảng còn lại. Cách này tránh dời toàn bộ payload mỗi lần chèn giữa page, nhưng slot array và cell offsets vẫn cần được cập nhật.

Với key hoặc payload dài, page có thể hết byte trước khi chạm giới hạn số entry. Một format có thể giữ phần cần để định tuyến trong page chính và nối payload còn lại sang overflow page. Điều đó giúp node điều hướng gọn, nhưng đọc record lớn tốn thêm bước; khi record bị thay hoặc xóa, overflow pages cũng cần được lần theo và thu hồi đúng. Overflow page là một lựa chọn của format cụ thể, không phải bảo đảm chung cho mọi B-tree.

Một cell bị xóa chưa chắc byte của nó lập tức được gom vào một vùng trống liên tục. Có thể còn mảnh trống giữa các cell; tổng free bytes đủ nhưng không có một khoảng liền đủ lớn cho cell mới. Page compaction viết lại các cell còn sống, cập nhật slot/offset rồi thu gọn vùng trống. Khi page rỗng hẳn, engine có thể đưa page ID vào freelist để tái sử dụng. Freelist phải được bảo vệ cùng cơ chế recovery: nếu cùng một page bị cấp cho hai object thì hỏng dữ liệu; nếu page đã bị tái sử dụng nhưng reader cũ vẫn giữ tham chiếu thì việc thu hồi quá sớm cũng không an toàn.

Visibility của transaction/MVCC có thể trì hoãn reclamation. Chỉ sau khi không còn reader cần record cũ, engine mới có thể reclaim cell hoặc page một cách an toàn. Vacuum, compaction hay index rebuild vì thế vừa dọn dung lượng vừa tạo I/O, WAL và contention; chúng có thể làm tail latency tăng nếu chạy cùng workload nặng. Khi theo dõi B-tree, nên nhìn cả page split, page density, garbage/dead records, index size, tốc độ reuse page và latency của maintenance.

## Khi ghi tăng dần: fast path và bulk load

Với khóa tăng đơn điệu, insert thường dồn vào leaf ngoài cùng bên phải. Nếu key mới thực sự lớn hơn các key hiện tại và page phải còn chỗ, engine có thể dùng rightmost leaf đã cache thay vì đọc lại toàn bộ path từ root. PostgreSQL gọi trường hợp phù hợp là fastpath. Đây là tối ưu workload append, không làm insert khóa cũ hoặc update ngẫu nhiên rẻ hơn.

Khi page phải đã đầy nhưng key mới vẫn là lớn nhất, SQLite quickbalance có thể cấp page phải mới thay vì chia page cũ thành hai nửa. Page vừa cấp ban đầu còn thưa, nhưng chuỗi append tiếp theo có thể lấp nó dần. Nếu workload đan xen nhiều key ngẫu nhiên, lợi thế của đường append chuyên biệt giảm đi.

Khi đã có dữ liệu được sort, bulk load có thể ghi leaf theo page rồi dựng parent từ dưới lên. Ta biết các child pointer cần thiết trước khi ghi tầng cao, nên không phải thực hiện từng split/merge như khi insert từng record một. Cách này cũng cần giữ ít state trong RAM hơn là giữ toàn bộ cây. Page của cây immutable có thể được lấp sát hơn vì không cần chừa nhiều chỗ cho update tại chỗ; cây mutable thường cần khoảng trống để giảm split trong tương lai.

## Fragmentation và page compression

Fragmentation có thể xuất hiện bên trong page sau insert/update/delete và trên toàn file khi page được di chuyển hoặc bỏ trống. Defragmentation sắp xếp lại cell có ích để tạo khoảng trống liền; vacuum/compaction có thể hợp nhất page hoặc đưa page rỗng vào pool tái sử dụng. Các thao tác này phải cập nhật mọi locator bị ảnh hưởng hoặc dựa vào page ID indirection; con trỏ vật lý cũ không thể tự nhiên trỏ tới nội dung đã chuyển.

Nén riêng từng page cho phép đọc một page rồi giải nén nó độc lập. Nén một vùng lớn hay toàn file có thể cần giải nén thêm dữ liệu không thuộc page đang tìm. Kết quả I/O còn phụ thuộc block của thiết bị: page nén nhỏ hơn block vẫn có thể khiến cả block được đọc, còn page trải qua nhiều block có thể cần nhiều lượt I/O. Nén tăng số dữ liệu hữu ích trong cache và storage, nhưng đổi bằng CPU, buffer cho bản nén/giải nén và chi phí cập nhật. Cần đo với dữ liệu và pattern truy cập thật.

## Separator ngắn và leaf page gần nhau

Separator trong page nội bộ chỉ cần đủ thông tin để phân chia đúng hai khoảng khóa. Nếu thứ tự khóa cho phép, engine có thể lưu một tiền tố ngắn thay vì lặp lại toàn bộ key; nhiều separator gọn hơn giúp page chứa được nhiều child pointer hơn, tăng fanout và có thể giảm chiều cao cây. Việc rút ngắn phải giữ nguyên thứ tự so sánh và ranh giới giữa hai khoảng, kể cả khi có collation hoặc key trùng; đây là quyết định của định dạng và engine, không phải phép cắt chuỗi tùy ý.

Một số implementation cũng cố đặt các leaf page liền nhau theo thứ tự khóa trên đĩa để range scan cần ít lần nhảy vị trí hơn. Khi cây lớn dần, split, merge và cập nhật làm thứ tự vật lý này khó duy trì. Sibling link giúp reader đi qua các leaf theo thứ tự mà không quay lại parent, nhưng **không đồng nghĩa** hai page kề nhau về logic cũng nằm cạnh nhau trên đĩa. Vì vậy, sibling link bảo đảm đường duyệt theo key; còn lợi ích giảm seek từ vị trí vật lý phụ thuộc layout và maintenance.

## Ba câu hỏi để phân loại storage structure

Một B-tree variant không chỉ khác ở tên hay thuật toán cân bằng. *Database Internals* gợi ý so sánh storage structure theo ba chiều độc lập:

| Chiều | Câu hỏi cần đặt | Điều nó thường làm thay đổi |
| --- | --- | --- |
| Buffering | Update được gom ở memory hoặc buffer nào trước khi ghi xuống tầng dưới? | Giảm nhiều lần ghi nhỏ, nhưng read phải kết hợp buffer và flush/merge cần làm sau |
| Mutability | Update sửa page tại chỗ hay ghi phiên bản/page mới? | Ảnh hưởng đồng bộ reader/writer, page cũ cần giữ bao lâu và cách reclaim |
| Ordering | Record có nằm theo thứ tự key trong các page/file không? | Có thể range-scan ra sao và đường ghi phải sort/merge thế nào |

Ba chiều này không phải ba nhóm loại trừ nhau. Một cây có thể buffer update nhưng vẫn sửa page tại chỗ; một cấu trúc immutable vẫn có thể giữ thứ tự key. COW là ví dụ tạo page mới bất biến nhưng copy path theo thứ tự để giữ B-tree. Buffering có thể gom nhiều update cùng page, nhưng phần ghi được dời đi vẫn phải reconcile; immutable runs có thể cần merge nhiều tầng. Ordering giúp range scan nhưng khiến write path phải giữ hoặc khôi phục thứ tự. Dùng ba câu hỏi này để tìm nơi chi phí được trả, thay vì kết luận một biến thể “nhanh hơn” chỉ từ tên.

## COW: copy path rồi công bố root mới

Copy-on-write không sửa các page mà reader cũ đang dùng. Khi một key thay đổi, writer tạo bản mới của leaf rồi tạo bản mới cho từng ancestor trên đường lên root; các nhánh không đổi có thể được dùng lại. Reader cũ tiếp tục đi từ root cũ, còn reader mới thấy root mới sau khi writer công bố nó. Đổi lại, mỗi update có thể ghi nhiều page theo chiều cao cây và hai phiên bản tạm thời cùng chiếm chỗ.

“Đổi root” phải an toàn cả khi có crash. Root mới không thể trỏ tới page chưa được ghi bền; bản root phải được publish atomically hoặc có recovery protocol đủ để chọn root cũ hay root mới sau restart. COW tự nó không làm cho mọi lần ghi bền vững hoặc mọi filesystem hỗ trợ atomic root update. Khi reader của root cũ đã kết thúc, những page chỉ thuộc phiên bản cũ mới được reclaim.

> Trong mô tả LMDB ở *Database Internals*, dữ liệu được truy cập trực tiếp qua memory map; writer copy branch pages trên đường root-to-leaf; reader cũ tiếp tục dùng phiên bản cũ. Thiết kế trong sách không dùng page cache, WAL, checkpoint hay compaction theo cách thông thường. Vì LMDB không dựa vào sibling pointer cho scan, range scan có thể phải quay lên parent để tìm leaf tiếp theo. Đây là mô tả của thiết kế cụ thể, không nên gán các đặc tính đó cho mọi COW tree.

## Buffered tree và FD-tree: gom nhiều update

Một node trong memory có thể được thao tác trực tiếp trên bytes của page, materialize thành object/native struct rồi serialize khi flush, hoặc truy cập qua wrapper thao tác lên backing buffer. Object trung gian có thể làm logic dễ tổ chức hơn nhưng tăng RAM vì bytes và object cùng tồn tại. Direct buffer giảm bản sao nhưng đòi hỏi quản lý layout, lifetime và truy cập đồng thời cẩn thận. File image, cached page và representation trong memory có thể có lifecycle riêng; đó là nền để buffer update rồi reconcile sau.

### Lazy B-tree và LA-Tree

Lazy B-tree giữ các update trong buffer thay vì ghi lại page ngay sau từng thay đổi. Trong mô hình WiredTiger được sách mô tả, read kết hợp base page với update buffer để thấy trạng thái mới; khi flush, reconciliation gộp update thành page image mới và có thể split nếu kết quả quá lớn. Background work có thể xử lý một phần split/merge, nhờ vậy request foreground không nhất thiết làm toàn bộ structural work ngay tại thời điểm đó. Chi phí được dời sang read/reconciliation và flush; buffer cũng chiếm RAM.

LA-Tree gắn buffer với subtree. Update vào buffer gần root; khi đầy, một batch được đẩy xuống buffer tầng kế tiếp rồi cuối cùng áp dụng ở leaf. Gộp nhiều thay đổi nhắm tới các node khác nhau giúp giảm ghi ngẫu nhiên và số lần cập nhật cấu trúc. Đổi lại, lookup phải tính đến buffer trên đường đi hoặc kết hợp trạng thái từ nhiều tầng, và flush có thể tạo ra đợt việc nền lớn. Hai cách buffer không loại bỏ công việc: chúng thay đổi nơi gom update và lúc reconcile.

### FD-tree: mutable head và immutable sorted runs

FD-tree giữ một head B-tree nhỏ có thể sửa tại chỗ cùng nhiều sorted run bất biến. Khi head đầy, dữ liệu được chuyển thành run; merge/cascade tạo các tầng có kích thước tăng theo hệ số được chọn, để số run không tăng vô hạn. Đường ghi hạn chế các random updates trên toàn cây, nhưng một key có thể cần tìm trong nhiều run và compaction phải đọc/ghi lại run.

Fractional cascading dùng bridge/fence giữa các mảng đã sort. Reader binary-search tầng trên; bridge đưa search ở tầng kế tiếp tới một vùng gần key cần tìm, thay vì bắt đầu lại trên toàn mảng. Để khoảng cách giữa bridge không quá lớn, một số phần tử tầng dưới được lấy mẫu và đưa lên tầng trên kèm con trỏ tới bản tương ứng ở dưới. Bridge tiết kiệm lượt tìm lặp nhưng tốn chỗ và cần dựng lại khi merge.

Delete trong run thường cần tombstone để che bản cũ ở tầng thấp. Không thể bỏ tombstone chỉ vì đã thấy một bản ghi mới hơn; phải biết quá trình cascade/compaction đã đi qua mọi bản sao mà tombstone cần che. Khi tombstone tới tầng thấp nhất và không còn bản cũ nào có thể bị che, nó mới có thể được loại bỏ an toàn. Đây là cùng kiểu bài toán liveness mà log-structured index cũng phải giải.

## Bw-tree: immutable delta và mapping table

Bw-tree giữ base node và các delta node bất biến. Mỗi update tạo delta mới; logical page ID được tra qua mapping table trong memory để tìm base/chain mới nhất. Writer dùng compare-and-swap (CAS) thay mapping entry. Nếu hai writer cùng dựa trên pointer cũ, một CAS thắng; writer còn lại phải đọc lại trạng thái và thử lại. Reader dựng logical node bằng cách áp dụng delta từ mới về base.

Mapping table cho phép đổi địa chỉ vật lý của node mà không phải sửa ngay mọi parent pointer. Nhưng delta chain dài làm read phải replay nhiều thay đổi, nên engine cần consolidate chain thành base mới. Sau khi mapping trỏ tới base mới, page/delta cũ vẫn chưa chắc reclaim được: một reader đang chạy có thể còn giữ pointer. Epoch-based reclamation chờ tới khi không còn reader thuộc epoch cũ mới tái sử dụng vùng nhớ/page.

Split vẫn là structural modification operation (SMO) gồm nhiều bước. Engine trước hết hợp nhất nội dung delta để biết node hiện tại, tạo page sibling mới, công bố split delta chứa separator và sibling link; sau đó mới thêm child pointer vào parent. Trong khoảng này, reader gặp half-split thì đi ngang qua sibling link. Merge cũng phải làm cho dữ liệu node phải truy cập được qua node trái trước khi bỏ child pointer bên phải khỏi parent. Bw-tree dùng các delta như abort marker để ngăn SMO cạnh tranh cùng sửa parent; đây là phối hợp bằng trạng thái bất biến và CAS, không phải toàn bộ merge/split gói trong một CAS.

Sách gọi cách cập nhật node này là lock-free/latch-free vì writer phối hợp qua CAS thay vì giữ latch độc quyền trên page. Từ đó không suy ra mọi request chắc chắn hoàn tất ngay: contention có thể khiến CAS thất bại và phải retry; SMO, consolidation và garbage collection vẫn tồn tại. Từ “lock-free” mô tả cơ chế đồng bộ cụ thể, không có nghĩa hệ thống không có điểm tranh chấp hay không có maintenance.

## Cache-oblivious B-tree: nghĩ theo nhiều tầng bộ nhớ

B-tree truyền thống thường chọn page/node size dựa theo một đơn vị truyền dữ liệu cụ thể. Cache-oblivious structure đặt mục tiêu có chi phí block transfer tốt qua nhiều tầng của memory hierarchy mà thuật toán không cần biết trước kích thước từng cache line, filesystem block hay disk page. Đây là kết quả theo mô hình lý thuyết; nó không khiến mọi lần truy cập thực tế tự động tối ưu.

Thiết kế trong sách ghép cây tĩnh có layout van Emde Boas với packed array động. Layout van Emde Boas đặt các subtree liên quan gần nhau trong vùng liên tục bằng cách chia đệ quy theo chiều cao cây. Packed array chừa gap theo density threshold để insert có thể chen vào; nếu một vùng quá dày hoặc quá thưa, phải dời phần tử và rebuild vùng, đồng thời cập nhật index trỏ tới chúng. Cách này nhắm tới locality qua nhiều tầng cache, nhưng relocation và update phức tạp. Sách cũng ghi nhận nhận xét về việc ít implementation phi học thuật ở thời điểm xuất bản; không nên biến quan sát lịch sử đó thành kết luận về thị trường hiện nay.

## So sánh nơi mỗi biến thể trả chi phí

| Thiết kế | Đường ghi | Đường đọc | Maintenance và thu hồi |
| --- | --- | --- | --- |
| B-tree sửa tại chỗ | Split/rebalance có thể ghi page và parent | Tìm theo separator; range scan theo leaf/link | Vacuum, compaction, page reuse |
| COW B-tree | Copy path và publish root | Reader chọn một root version; scan có thể cần đi lên parent | Giữ page cũ tới khi reader xong |
| Lazy/LA-Tree | Gom update rồi batch flush/reconcile | Kết hợp base với buffer trên node/subtree | Flush, reconcile, split/merge |
| FD-tree | Ghi head nhỏ rồi cascade/merge runs | Tìm qua head và nhiều run; bridge rút ngắn search lặp | Merge run và xóa tombstone an toàn |
| Bw-tree | Ghi delta, CAS mapping, retry khi cạnh tranh | Replay delta chain | Consolidate, xử lý SMO, epoch-based reclamation |
| Cache-oblivious | Có thể phải dời phần tử/rebuild vùng | Tận dụng layout qua nhiều tầng block/cache | Duy trì density và cập nhật index |

Không có biến thể nào xóa hết chi phí. Một thiết kế có thể giảm ghi ngẫu nhiên nhưng tăng lượt đọc hoặc compaction; immutable pages giúp reader dùng version ổn định nhưng cần reclaim page cũ; range order giúp scan nhưng đòi write path giữ thứ tự. Khi chọn, hãy xét tỷ lệ đọc/ghi, range scan, tail latency, RAM, concurrency, crash recovery và giới hạn dung lượng. Đo workload thật thay vì suy ra tốc độ chỉ từ tên cấu trúc.

## Tự kiểm tra

**Parent chưa có separator mới nhưng reader tìm 25 được bằng cách nào?** Reader đi theo parent cũ tới P, so 25 với high key 20, rồi theo sibling link sang Q. Khi parent đã có separator 25, lookup mới có thể đi thẳng vào Q.

**High key có giống rightmost child pointer không?** Không. Rightmost pointer giúp parent trỏ child cuối trong các khoảng của nó; high key giới hạn khoảng mà page hiện tại phục vụ. B-link tree phối hợp high key với sibling link để đi qua trạng thái parent cập nhật trễ.

**COW update có chỉ ghi một page?** Thường không. Nó tạo page mới trên đường từ leaf lên root rồi công bố root mới; phải đảm bảo các page mới bền vững và root publication phục hồi được trước khi thu hồi version cũ.

**FD-tree hoặc Bw-tree có bỏ chi phí merge?** Không. FD-tree merge sorted runs; Bw-tree consolidate delta chains. Chúng chuyển một phần chi phí khỏi từng update sang read path hoặc maintenance.

*Database Internals*, chương 2, 4, 5 và 6, bàn về ba chiều buffering/immutability/ordering, page format, split/merge, B-link tree và các biến thể COW, lazy B-tree, FD-tree, Bw-tree, cache-oblivious. *Designing Data-Intensive Applications*, ấn bản 2, chương 4, tr. PDF 149–152, mô tả separator ngắn, fanout, leaf link và khó khăn khi giữ các leaf liền nhau trên đĩa. Xem thêm [B-tree index và maintenance](../btree-indexes-and-maintenance/).

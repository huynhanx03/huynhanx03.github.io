---
title: "Concurrency trong database: MVCC, lock và deadlock"
category: "Database"
description: "Theo hai giao dịch cùng chạm một dữ liệu để phân biệt isolation, MVCC, lock và latch; hiểu deadlock xuất hiện ra sao và database xử lý thế nào."
updated: 2026-11-06
translationKey: "database/concurrency-control-mvcc-and-locks"
---

Hai khách hàng cùng mua chiếc ghế cuối cùng. Cả hai đọc số lượng là 1, cả hai trừ đi 1, và hệ thống ghi nhận hai đơn. Mỗi câu SQL có thể chạy thành công nhưng kết quả chung vi phạm quy tắc nghiệp vụ. Database cần một mô hình concurrency control để quyết định giao dịch nào được nhìn thấy thay đổi nào, giao dịch nào phải chờ, và lịch thực thi nào được phép commit.

## Một transaction nhìn thấy lịch chạy nào?

Nếu chạy từng transaction một theo một thứ tự cố định, ta có **serial schedule**. Thực tế database chạy xen kẽ thao tác để tận dụng CPU, I/O và nhiều kết nối. Mục tiêu của isolation là giới hạn các kết quả xen kẽ không hợp lệ theo mức bảo đảm của sản phẩm.

Một vài anomaly thường gặp:

- **Dirty read**: đọc thay đổi chưa commit của transaction khác; nếu transaction kia rollback, giá trị đã đọc chưa từng trở thành dữ liệu đã commit.
- **Non-repeatable read**: đọc cùng một dòng hai lần nhưng thấy một giá trị khác sau khi transaction khác commit cập nhật.
- **Phantom**: chạy lại điều kiện lọc và thấy tập dòng khớp đã đổi do insert/delete của transaction khác.
- **Lost update**: hai giao dịch cùng đọc một giá trị cũ rồi ghi kết quả riêng; lần ghi sau xóa mất hiệu ứng của lần trước.
- **Dirty write**: một giao dịch ghi đè giá trị chưa commit của giao dịch khác. Nếu giao dịch đầu rollback, database khó khôi phục đúng giá trị mà giao dịch sau đã dựa vào; hệ quản trị thường phải ngăn dirty write.
- **Write skew**: hai giao dịch đọc các dòng khác nhau nhưng cùng dựa vào một điều kiện tổng thể; mỗi giao dịch sửa một dòng riêng và cùng làm điều kiện đó sai.

Tên isolation level không đủ để suy ra mọi hành vi. Chuẩn SQL mô tả các mức bằng hiện tượng, nhưng hệ quản trị có thể dùng snapshot, khóa hoặc cơ chế khác. PostgreSQL, chẳng hạn, xử lý Read Uncommitted như Read Committed và Repeatable Read ngăn thêm phantom; MySQL InnoDB có hành vi snapshot và khóa phạm vi riêng. Hãy đọc cam kết của engine cụ thể, như [PostgreSQL isolation](https://www.postgresql.org/docs/18/transaction-iso.html) và [InnoDB isolation](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html).

## MVCC giữ nhiều phiên bản để reader có snapshot

**Multiversion Concurrency Control (MVCC)** giữ đủ thông tin về nhiều phiên bản của cùng một hàng để mỗi transaction đọc được phiên bản phù hợp với snapshot của mình. Database dùng thời điểm bắt đầu và trạng thái commit để quyết định phiên bản nào được nhìn thấy, thay vì luôn bắt reader và writer chờ nhau.

Giả sử `quantity` ban đầu là 4. Transaction A bắt đầu và nhận snapshot S1. Sau đó B đổi số lượng thành 3 rồi commit. A vẫn đọc phiên bản có giá trị 4; transaction C bắt đầu sau commit của B đọc giá trị 3.

| Phiên bản | Thời điểm xuất hiện | A với snapshot S1 | C bắt đầu sau commit của B |
| --- | --- | --- | --- |
| `quantity = 4` | Đã commit trước khi A bắt đầu | Nhìn thấy | Không còn là phiên bản hiện hành |
| `quantity = 3` | B ghi sau khi A bắt đầu, rồi commit | Chưa nhìn thấy | Nhìn thấy |

~~~mermaid
sequenceDiagram
    participant A as Transaction A
    participant B as Transaction B
    participant C as Transaction C
    Note over A: Bắt đầu, giữ snapshot S1
    B->>B: Ghi quantity = 3
    B->>B: COMMIT
    A->>A: Đọc phiên bản quantity = 4
    C->>C: Bắt đầu sau commit, thấy quantity = 3
~~~

Để chọn phiên bản, database phải biết transaction nào tạo nó và thay thế/xóa nó; snapshot kiểm tra trạng thái commit của những transaction đó. Vì thế, “phiên bản mới nhất theo số thứ tự” không luôn là phiên bản nhìn thấy. PostgreSQL lưu metadata tạo/xóa trên tuple như `xmin`/`xmax`; mỗi lần update tạo tuple version mới. InnoDB gắn `DB_TRX_ID` và roll pointer để lần theo undo record. Đây là metadata nội bộ, không phải khóa chính dùng trong ứng dụng. Xem [PostgreSQL system columns](https://www.postgresql.org/docs/18/ddl-system-columns.html).

Snapshot có thể được tạo theo từng câu lệnh hoặc giữ đến hết transaction; điều đó tùy isolation level và engine. PostgreSQL 18 ở Read Committed lấy snapshot mới cho từng câu lệnh, còn Repeatable Read giữ snapshot của transaction. InnoDB cũng phân biệt consistent read với locking read: một câu `SELECT` đọc snapshot không đồng nghĩa với việc đã khóa hàng để chuẩn bị cập nhật.

MVCC là mô hình nhìn dữ liệu, không phải lời hứa “không có khóa”. Hai writer sửa cùng hàng vẫn cần phối hợp; DDL, khóa tường minh và thao tác lên cấu trúc vật lý cũng có thể phải chờ. MVCC có thể kết hợp với lock, timestamp ordering, validation hoặc SSI.

Cách lưu phiên bản là chi tiết của từng engine:

| Engine | Giữ lịch sử phiên bản như thế nào? | Thu hồi khi nào? |
| --- | --- | --- |
| PostgreSQL 18 | `UPDATE` và `DELETE` để lại tuple cũ trong heap thay vì xóa ngay. | `VACUUM` loại phiên bản đã chết khi không còn transaction nào có thể cần nó; chỗ trống thường được tái sử dụng trong bảng, không tự động trả hết cho hệ điều hành. |
| InnoDB 8.4 | Undo log giữ thông tin để rollback và dựng lại phiên bản cũ cho consistent read. | Purge bỏ undo và bản ghi đã xóa khi snapshot cũ nhất không còn cần chúng. |

## Snapshot quyết định phiên bản nào reader được thấy

Một cách hình dung phổ biến là mỗi row version mang metadata cho biết transaction nào đã tạo hoặc xóa nó. Khi transaction bắt đầu, snapshot ghi nhận những transaction khác còn đang chạy. Từ đó, database bỏ qua thay đổi của các transaction còn chạy lúc snapshot được tạo, bỏ qua thay đổi của transaction bắt đầu sau snapshot dù transaction ấy đã commit khi reader truy vấn, và bỏ qua toàn bộ write của transaction đã abort. Các thay đổi đã commit trước snapshot được xem xét để đọc. Quy tắc áp dụng cho cả insert lẫn delete: hàng chỉ hiện nếu lần insert đã commit trước snapshot và chưa bị một lần delete đã commit trước snapshot loại bỏ.

Đây là mô hình giải thích visibility, không phải thuật toán nội bộ giống hệt giữa các engine. PostgreSQL dùng transaction ID và trạng thái tuple; InnoDB dựa vào read view cùng undo chain. Các chi tiết về wraparound, freezing, vacuum và purge cần được đọc theo từng sản phẩm. (DDIA 2, Ch.8, PDF pp.320–321.)

## Index và cây bất biến cũng phải hỗ trợ snapshot

Trong database giữ nhiều row version, một index entry có thể dẫn tới một version cũ hoặc mới của hàng. Truy vấn đi qua index vẫn phải kiểm tra version nào hợp lệ với snapshot; khi garbage collection loại version không còn ai cần, entry tương ứng cũng phải được dọn. Vì vậy, MVCC ảnh hưởng cả cách đọc index và chi phí cập nhật index. PostgreSQL có thể tránh một số lần ghi lại index khi các version cùng hàng nằm trên cùng heap page; một số engine khác lưu phần chênh lệch giữa các version thay vì chép nguyên hàng. Đây là những tối ưu triển khai, không đổi quy tắc visibility.

Một hướng khác dùng **immutable B-tree** theo kiểu copy-on-write, như các ví dụ CouchDB, Datomic và LMDB trong sách. Khi sửa một page, engine tạo page mới dọc đường từ lá lên root, còn các page không đổi được chia sẻ. Mỗi root mới đại diện cho một snapshot nhất quán; bản ghi cũ vẫn đọc qua root cũ mà không cần ghi đè page đang được reader dùng. Cái giá là mỗi write tạo thêm cấu trúc; hệ thống cần compaction hoặc garbage collection để thu hồi page không còn được root nào tham chiếu. Đây là một cách tổ chức storage khác với các heap version truyền thống. (DDIA 2, Ch.8, PDF p.322.)

Transaction đọc mở quá lâu không chỉ “để phiên làm việc treo”: snapshot cũ có thể giữ lại phiên bản mà vacuum hoặc purge chưa được phép thu hồi. Hậu quả có thể là bảng phình, undo history tăng và thêm công việc dọn dẹp. PostgreSQL 18 mô tả việc vacuum tái sử dụng phiên bản cũ; InnoDB khuyến nghị commit cả transaction chỉ đọc để undo history có thể được purge. Xem [PostgreSQL MVCC](https://www.postgresql.org/docs/18/mvcc-intro.html), [routine vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html) và [InnoDB multi-versioning](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html).

## Lock bảo vệ xung đột logic

Lock bảo vệ xung đột logic giữa các transaction. Mô hình nhập môn dùng hai mode: nhiều shared lock (S) có thể cùng đọc một đối tượng; exclusive lock (X) xung đột với truy cập cần sửa hoặc khóa đối tượng đó. Đây là mô hình giản lược: engine thực tế có thể có nhiều mode và nhiều cấp khóa.

Một cách triển khai Read Committed dựa trên lock giữ exclusive row lock đến khi transaction ghi commit hoặc rollback. Để ngăn dirty read, database cũng có thể giữ shared lock cho đến khi transaction ghi kết thúc. Khi đó, reader phải chờ nếu một transaction ghi giữ lock lâu; thời gian chờ làm tăng độ trễ và có thể khiến một phần ứng dụng không phản hồi dù reader chỉ muốn xem dữ liệu. MVCC cho phép nhiều engine phục vụ ordinary read từ phiên bản đã commit trước đó, nhưng không có nghĩa mọi thao tác đều tránh lock. Đây là trade-off của một cách triển khai, không phải quy tắc bắt buộc cho mọi Read Committed. (DDIA 2, Ch.8, PDF p.316.)

Không nên suy ra “row lock chặn mọi câu SELECT”. Trong PostgreSQL 18, row lock chặn writer hoặc transaction khác muốn khóa cùng hàng, nhưng không chặn `SELECT` thông thường. `SELECT ... FOR UPDATE` giữ lock hàng đến cuối transaction; việc khóa cũng có thể ghi thông tin lên đĩa. InnoDB thường khóa các index record mà locking read, `UPDATE` hoặc `DELETE` đã quét; access path và index vì thế có thể làm phạm vi bị khóa rộng hơn phần kết quả cuối cùng. Xem [PostgreSQL explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html) và [các lock InnoDB theo câu lệnh](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html).

Nếu transaction cần nhiều dòng, thứ tự lấy lock có thể tạo deadlock:

1. A khóa dòng 1.
2. B khóa dòng 2.
3. A chờ dòng 2 đang do B giữ.
4. B chờ dòng 1 đang do A giữ.

Đồ thị chờ biểu diễn quan hệ này: cạnh `T1 → T2` nghĩa là T1 cần tài nguyên đang do T2 giữ. Chu trình cho thấy không bên nào tự đi tiếp được.

~~~mermaid
flowchart LR
    T1[Transaction A] -->|chờ dòng 2| T2[Transaction B]
    T2 -->|chờ dòng 1| T1
~~~

Database phá chu trình bằng cách hủy một transaction làm nạn nhân; ứng dụng không nên dựa vào việc transaction nào sẽ bị chọn. Cách giảm khả năng deadlock là lấy nhiều lock theo cùng thứ tự trong mọi đường code và giữ transaction ngắn. PostgreSQL 18 và InnoDB 8.4 thường tự phát hiện deadlock; timeout là cơ chế khác và không chứng minh đã có deadlock. Với InnoDB, deadlock rollback cả transaction, còn lock-wait timeout mặc định chỉ rollback câu lệnh bị timeout. Hãy đọc đúng loại lỗi rồi thử lại tại ranh giới mà engine đã rollback.

Khi deadlock làm transaction bị rollback và nghiệp vụ có thể thử lại, chạy lại **toàn bộ** transaction với giới hạn/backoff phù hợp. Chỉ thử lại câu lệnh cuối có thể dùng dữ liệu đã đổi hoặc bỏ mất các bước trước. Bài riêng về retries/idempotency xử lý thêm kết quả commit chưa rõ.

Lock theo phạm vi có thể ngăn insert làm thay đổi tập kết quả, nhưng cũng có thể khiến một insert hợp lệ phải chờ. Phần tiếp theo phân biệt predicate lock theo nghĩa logic với cách engine gắn lock vào index range.

## Predicate lock bảo vệ điều kiện truy vấn, kể cả hàng chưa tồn tại

Row lock chỉ gắn được vào hàng đã tìm thấy. Nhưng quy tắc nghiệp vụ đôi khi phụ thuộc vào tập hợp được định nghĩa bằng điều kiện, chẳng hạn “phòng 12 chưa có lịch từ 10 đến 11 giờ”. Nếu chưa có booking nào khớp, khóa các hàng đang trả về không khóa được booking sẽ được insert sau đó. Vì vậy, để 2PL bảo vệ cả phantom và đạt serializability cho truy vấn theo điều kiện, nó cần khóa predicate hoặc một phạm vi đại diện cho những hàng có thể khớp trong tương lai.

**Predicate lock** gắn với điều kiện truy vấn. Nếu transaction đã đọc `room_id = 12` trong khoảng giờ đó, transaction khác muốn thêm hoặc sửa booking sao cho khớp cùng điều kiện phải xung đột với khóa này. Đây là cách hình dung yêu cầu serializable; tìm các predicate đang giao nhau có thể tốn kém.

Kiểm tra mọi predicate lock mỗi khi có write có thể tốn kém. Vì thế database thường khóa một vùng index rộng hơn điều kiện chính xác: với `room_id`, có thể khóa mọi booking của phòng đó; với index thời gian, có thể khóa một đoạn thời gian trên nhiều phòng. Bất kỳ hàng nào thỏa điều kiện ban đầu đều nằm trong vùng được bảo vệ, nhưng hàng không liên quan cũng có thể làm transaction chờ. Nếu không có index phù hợp, database có thể phải khóa cả bảng: an toàn nhưng chặn các writer khác. InnoDB 8.4 dùng record lock kết hợp gap lock thành **next-key lock** để bảo vệ index range; access path quyết định vùng khóa rộng đến đâu. PostgreSQL Serializable dùng SSI để ghi nhận xung đột đọc/ghi mà không bắt writer chờ ngay, thay vì dùng blocking range lock. (DDIA 2, Ch.8, PDF p.341.)

~~~sql
-- Không có hàng khớp thì khóa các hàng trả về không ngăn được phantom insert.
SELECT *
FROM bookings
WHERE room_id = 12
  AND start_time < TIMESTAMP '2026-10-27 11:00'
  AND end_time > TIMESTAMP '2026-10-27 10:00';
~~~

Vì thế, cần hỏi thêm: transaction nào có thể tạo hàng mới khiến kết quả điều kiện thay đổi?

Nếu engine không thể bảo vệ predicate trực tiếp, ứng dụng có thể tạo trước một hàng cho từng phòng/khung giờ rồi khóa hàng ấy. Sách gọi đây là **materializing conflicts**: biến xung đột với một hàng “có thể được tạo” thành xung đột trên hàng khóa đã tồn tại. Cách này đòi hỏi mọi đường ghi cùng dùng quy tắc ánh xạ và có thể làm schema phức tạp, khó bảo trì; đó thường là phương án cuối nếu Serializable hoặc predicate/range locking không phù hợp. (DDIA 2, Ch.8, PDF p.331.)

## Latch bảo vệ cấu trúc trong RAM

**Latch** thường là primitive đồng bộ ngắn hạn để bảo vệ cấu trúc bộ nhớ dùng chung, chẳng hạn buffer page hoặc node index. Lock giao dịch thường bảo vệ ý nghĩa logic lâu hơn và được giữ qua nhiều thao tác SQL; latch bảo vệ tính toàn vẹn của cấu trúc lúc thread đang đọc hoặc sửa nó.

| Cơ chế | Bảo vệ điều gì? | Thời gian sống thường gặp |
| --- | --- | --- |
| Transaction lock | Quy tắc logic trên hàng, key, phạm vi hoặc predicate | Có thể kéo dài đến commit/abort |
| Latch | Page/node và con trỏ của cấu trúc đang nằm trong RAM | Ngắn, trong lúc thread đọc/sửa cấu trúc |

Một transaction có thể giữ row lock trong khi chỉ giữ latch trên mỗi page trong một đoạn xử lý rất ngắn. Latch không thay isolation level; lock transaction cũng không đủ để ngăn hai thread làm hỏng con trỏ B-tree nếu code truy cập page mà thiếu latch.

Trong lúc tìm key qua B-tree, thread có thể latch parent rồi child. Nếu child đã an toàn và thao tác không thể làm split lan lên parent, một kỹ thuật như latch crabbing có thể nhả latch parent sớm. Quy tắc an toàn phụ thuộc thao tác và cấu trúc; nhả quá sớm có thể khiến reader theo con trỏ đã lỗi thời.

B-link tree bổ sung high key và sibling link để reader có thể đi ngang khi cấu trúc thay đổi trong một số tình huống. Đây là kỹ thuật giảm khóa chặt ở node, không phải lời hứa rằng mọi cập nhật không cần phối hợp.

## OCC và PCC chọn thời điểm phát hiện xung đột

**Pessimistic** và **optimistic** nói về lúc cơ chế xử lý xung đột, không phải là hai tên khác nhau của “có lock” và “không lock”. Pessimistic control tìm hoặc ngăn xung đột khi transaction còn chạy. Two-phase locking làm việc đó bằng cách khóa và có thể khiến transaction chờ; timestamp ordering là một cách bảo thủ khác, không nhất thiết dùng lock, nhưng có thể hủy transaction khi thứ tự timestamp bị vi phạm.

**Optimistic concurrency control (OCC)** cho transaction chạy trước rồi kiểm tra ở giai đoạn validation/commit xem read set và write set có xung đột không. Nếu có, transaction bị từ chối và phải chạy lại. OCC hợp với workload mà validation thường thành công; khi nhiều transaction tranh cùng dữ liệu, phần công việc bị bỏ và chi phí retry có thể làm throughput giảm.

MVCC, lock và OCC không phải ba lựa chọn loại trừ nhau. Một hệ quản trị có thể dùng MVCC cho snapshot read, lock cho write conflict, latch cho page trong RAM, và optimistic validation cho Serializable.

## Đọc một schedule để kiểm tra serializability

Một **schedule** là thứ tự các thao tác database thực sự chạy; phần tính toán thuần không chạm state được lược khỏi lịch. Schedule serializable nếu kết quả tương đương một thứ tự chạy transaction lần lượt. Với conflict serializability, ta chỉ xét cặp thao tác ở hai transaction khác nhau, trên cùng item, trong đó ít nhất một thao tác là write. Thứ tự conflict tạo cạnh trong precedence graph: nếu `T1` thao tác trước `T2` trên cùng item, vẽ `T1 → T2`. Graph không chu trình thì có thứ tự topo tương đương; có chu trình thì schedule không conflict-serializable.

Ví dụ, `T1: read(x), write(x)` và `T2: read(x), write(x)` xen kẽ thành `r1(x), r2(x), w1(x), w2(x)`. Các conflict tạo cạnh cả `T1 → T2` (r1 trước w2) lẫn `T2 → T1` (r2 trước w1), nên đồ thị có chu trình. Hai transaction cùng đọc giá trị cũ rồi ghi kết quả riêng có thể làm mất update.

~~~mermaid
flowchart LR
    T1[Transaction 1] -->|đọc trước khi T2 ghi| T2[Transaction 2]
    T2 -->|đọc trước khi T1 ghi| T1
~~~

Nếu đồ thị precedence có chu trình thì lịch đó không **conflict-serializable**; nếu không có chu trình, thứ tự topo của đồ thị cho lịch tuần tự tương đương theo các conflict. Đây là phép kiểm tra hữu ích cho các protocol phổ biến, nhưng conflict serializability hẹp hơn khái niệm tương đương hành vi tổng quát.

Anomaly giúp quan sát một số lịch sai, còn serializability là tiêu chí tổng quát hơn. Snapshot isolation ở nhiều hệ thống ngăn hai transaction cùng commit ghi đè một phiên bản của cùng item theo first-committer-wins, nhưng vẫn có thể write skew khi chúng ghi các item khác nhau. Vì vậy “không thấy dirty read” hoặc “mỗi transaction đọc snapshot ổn định” chưa chứng minh invariant nghiệp vụ được bảo toàn.

## Một luồng transaction có thể đạt serializability bằng cách không xen kẽ

Cách thẳng nhất để có lịch serializable là chạy từng transaction một trên một luồng xử lý. Vì không có hai transaction cùng thay đổi state trong lúc giao nhau, database không cần phát hiện conflict transaction giữa chúng. Cách này có thể hiệu quả khi working set nằm trong RAM, mỗi transaction ngắn và nhanh, và lượng ghi vừa sức một CPU core.

Đổi lại, một transaction chậm có thể làm mọi transaction phía sau phải đợi. Nếu client gửi từng câu SQL qua mạng rồi chờ kết quả trước khi gửi câu tiếp theo, luồng duy nhất mất thời gian chờ round trip. Vì vậy một số thiết kế yêu cầu transaction là một câu lệnh hoặc gửi toàn bộ logic vào database dưới dạng stored procedure để phần quyết định không dừng giữa các lượt trao đổi. Transaction chờ người dùng xác nhận không phù hợp với cách chạy này: trong lúc chờ, nó giữ chỗ trong luồng xử lý và có thể giữ lock quá lâu. Hãy để thao tác của người dùng diễn ra ngoài transaction; khi họ xác nhận, mở transaction ngắn, đọc lại trạng thái cần thiết, kiểm tra điều kiện rồi ghi.

Có thể chia dataset thành shard để mỗi shard có luồng tuần tự riêng và tăng throughput nếu mỗi transaction chỉ chạm một shard. Một stored procedure đi qua nhiều shard phải phối hợp các shard theo từng bước, thường chạy lockstep và chậm hơn đáng kể; vẫn có thể hỗ trợ loại transaction này, nhưng throughput khó mở rộng. Vì vậy khả năng scale phụ thuộc vào cách chia dữ liệu và access pattern có giữ phần lớn transaction trong một shard hay không. Đây là lựa chọn có điều kiện: dữ liệu đang hoạt động phải phù hợp với RAM, transaction phải ngắn, và write rate phải nằm trong sức một core hoặc được chia shard mà ít giao dịch liên shard. Một truy vấn chỉ đọc dài có thể đọc snapshot riêng ngoài hàng đợi transaction ghi, nên không nhất thiết chiếm luồng tuần tự suốt thời gian phân tích.

Stored procedure giảm round trip nhưng không miễn phí. Mã trong database thường khó deploy, debug, kiểm thử và theo dõi hơn mã ở service; ngôn ngữ có thể gắn với một vendor; procedure tốn CPU/RAM hoặc lỗi có thể ảnh hưởng mọi client cùng dùng database; còn mã không tin cậy trong môi trường nhiều tenant đặt ra rủi ro bảo mật. Ngôn ngữ tổng quát và công cụ tốt hơn có thể giảm một phần bất tiện, nhưng không làm biến mất yêu cầu quản lý và giới hạn tài nguyên. DDIA 2 bàn trade-off này ở Ch.8 PDF pp.333–337.

Các ví dụ trong sách dùng nhiều môi trường khác nhau: Java/Groovy ở VoltDB, Java/Clojure ở Datomic, Lua ở Redis và JavaScript ở MongoDB. Đây là ví dụ theo sản phẩm, không phải một chuẩn chung cho stored procedure. Nếu procedure xác định (deterministic), cùng một thứ tự input có thể tạo cùng một trạng thái ở các bản sao; điều đó hữu ích cho state-machine replication. Thời gian hiện tại, số ngẫu nhiên hoặc hiệu ứng bên ngoài cần được kiểm soát để không làm các bản sao tính ra kết quả khác nhau. (DDIA 2, Ch.8, PDF pp.335–336.)

## OCC có ba pha và vẫn cần điểm commit tuần tự

Trong OCC, transaction chạy read phase trên context riêng, thu read set và write set; validation kiểm tra xem các transaction chạy chồng có làm read set cũ hoặc gây xung đột write hay không; write phase mới công bố kết quả hợp lệ. Nếu validation thất bại, transaction bỏ context và chạy lại từ đầu. Khi validation thường thành công, tránh giữ lock dài; khi contention cao, retry và work bị bỏ phí có thể làm throughput giảm.

Validation có thể so transaction với các transaction đã commit, hoặc với những transaction đang validate cùng lúc; dù chọn cách nào, pha validate và publish write set phải được sắp thứ tự nguyên tử. Nếu không, hai transaction có thể cùng kiểm tra dựa trên lịch sử cũ rồi cùng vượt qua.

Vì vậy OCC không có nghĩa “không có khóa/coordination”; nó chuyển phần lớn phát hiện xung đột về cuối transaction. Điều này phù hợp khi validation thường thành công; dưới contention cao, transaction bị hủy có thể đã làm nhiều việc trước khi phải chạy lại.

## SSI giữ snapshot nhưng ghi nhận xung đột thay vì bắt transaction chờ

Snapshot isolation cho phép hai transaction đọc cùng snapshot ổn định, nhưng ví dụ hai bác sĩ trực ở bài trước cho thấy chúng vẫn có thể cùng sửa hai hàng khác nhau và phá invariant. **Serializable Snapshot Isolation (SSI)** giữ cách đọc snapshot đó rồi theo dõi các phụ thuộc đọc–ghi có thể làm kết quả không tương đương bất kỳ thứ tự chạy tuần tự nào.

SSI theo dõi hai hướng phụ thuộc. Thứ nhất, T43 có thể đọc phiên bản cũ vì T42 đã sửa hàng nhưng chưa commit lúc snapshot của T43 được tạo. Nếu T42 commit sau đó, T43 đã quyết định dựa trên dữ liệu cũ; khi T43 muốn commit một thay đổi của mình, database kiểm tra xem lần đọc cũ này có thể tham gia vào lịch không serializable không. Một transaction chỉ đọc không thể ghi quyết định dựa trên premise ấy, nên stale read đơn lẻ không phải lý do đủ để abort nó. Thứ hai, sau khi transaction đọc một hàng hoặc predicate, transaction khác có thể sửa dữ liệu thuộc phạm vi vừa đọc. Hệ thống ghi nhận dependency này như “tripwire”: nó báo cho transaction biết dữ liệu có thể đã lỗi thời, nhưng không chặn writer như predicate/range lock của 2PL.

Khi các phụ thuộc kết hợp thành lịch không serializable, database abort một transaction trước khi cả hai cùng commit kết quả sai. Index có thể giúp ghi nhận transaction đã đọc hàng hoặc phạm vi nào; theo dõi càng chính xác càng tốn metadata, còn mức theo dõi thô hơn tiết kiệm chi phí nhưng có thể abort bảo thủ cả những transaction thực ra không gây chu trình. SSI tránh kiểu reader–writer blocking của 2PL, nhưng vẫn tốn công theo dõi và có thể phải chạy lại transaction. Nếu một transaction chỉ tăng counter mà không đọc counter để quyết định việc khác, các phép tăng có thể commute và cùng được áp dụng; nếu nó đọc giá trị rồi dùng kết quả để ghi nơi khác, dependency ấy cần được xét.

PostgreSQL 18 triển khai Serializable bằng SSI trên nền Repeatable Read: nó theo dõi điều kiện có thể gây anomaly mà không thêm blocking ngoài mức Repeatable Read, nhưng vẫn có thể abort khi phát hiện nguy cơ serialization anomaly. Transaction chỉ đọc dài không tạo write dựa trên premise lỗi thời; nó có thể đợi một snapshot “deferrable” an toàn trước khi bắt đầu rồi đọc lâu mà không giữ writer lại. Ngược lại, transaction đọc và ghi trong thời gian dài có nhiều cơ hội gặp dependency mới và bị abort. SSI cũng có thể phân phối việc phát hiện xung đột qua nhiều máy, thay vì giới hạn toàn bộ write vào một CPU core như actual serial execution; ví dụ trong sách là FoundationDB. Đổi lại, dependency xuyên shard vẫn phải được theo dõi và tỷ lệ abort ảnh hưởng trực tiếp đến throughput. Xem [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html).

## Timestamp ordering và hai pha khóa

Timestamp ordering cấp thứ tự logic cho transaction. Với mỗi item, hệ thống theo dõi timestamp lớn nhất từng đọc (`readTS`) và ghi (`writeTS`). Nếu transaction cũ hơn muốn đọc một value đã bị transaction mới ghi, hoặc ghi value đã được transaction mới đọc, nó bị abort để không phá thứ tự timestamp. Một write cũ hơn `writeTS` có thể bị bỏ qua như giá trị lỗi thời theo **Thomas Write Rule** thay vì abort. Transaction bị abort phải chạy lại với timestamp mới; dùng lại timestamp cũ có thể khiến nó chắc chắn bị abort lần nữa. Cách này có thể abort nhiều transaction, nhưng không tạo wait cycle như lock-based scheme.

**Two-phase locking (2PL)** có pha growing chỉ lấy thêm lock và pha shrinking chỉ nhả lock; sau lần nhả đầu tiên không được lấy lock mới. Trong mô hình cơ bản, transaction đọc lấy shared lock (S), nhiều S có thể cùng tồn tại; transaction ghi cần exclusive lock (X), xung đột với S và X khác. Transaction đã giữ S có thể phải nâng lên X trước khi sửa. Nếu hai transaction cùng giữ S rồi cùng xin nâng cấp, mỗi bên có thể chờ bên kia nhả lock và tạo deadlock. Quy tắc hai pha tạo điều kiện để lịch đạt conflict serializability, nhưng tự nó không nói mọi lock phải được giữ đến commit. **Strict 2PL** giữ lock ghi đến commit/abort để transaction khác không đọc hoặc ghi đè kết quả chưa commit; biến thể strong-strict/rigorous giữ cả lock đọc đến ranh giới đó. **Conservative 2PL** đòi lấy đủ lock trước khi chạy, tránh phải chờ giữa chừng nhưng có thể từ chối transaction sớm và làm giảm concurrency.

Với các protocol giữ lock xung đột đến cuối transaction, reader có thể chờ writer đang giữ X, còn writer có thể chờ reader đang giữ S. Một truy vấn dài quét và khóa nhiều hàng — chẳng hạn một số cách chạy backup, phân tích hoặc kiểm tra toàn bảng — có thể khiến writer xếp hàng lâu. Thời gian chờ làm tail latency biến động và có thể kéo chậm workload khác; ngoài chi phí quản lý lock, đây là lý do 2PL thường đánh đổi concurrency để lấy bảo đảm thứ tự. Hành vi của ordinary `SELECT` vẫn tùy engine và isolation: MVCC có thể phục vụ nó từ snapshot mà không lấy row lock.

2PL khác **two-phase commit**: 2PL điều khiển xung đột transaction trên database; 2PC phối hợp quyết định commit giữa các participant phân tán. Deadlock thường được tìm bằng wait-for graph; chu trình là deadlock. Hệ thống có thể kiểm tra định kỳ hoặc mỗi khi đồ thị thêm cạnh chờ. Timeout đơn giản nhưng có thể hủy transaction chậm dù không deadlock; conservative 2PL tránh chờ giữa chừng bằng cách không bắt đầu khi chưa lấy đủ lock.

Nếu muốn phòng deadlock theo timestamp tuổi transaction, **wait-die** cho transaction cũ chờ transaction trẻ, còn transaction trẻ cần lock do transaction cũ giữ thì abort. **Wound-wait** cho transaction cũ hủy transaction trẻ đang giữ lock; transaction trẻ có thể chờ transaction cũ. Hai rule ép mọi cạnh chờ theo một chiều tuổi, tránh chu trình; transaction bị abort phải retry và cần giữ timestamp/ưu tiên phù hợp để tránh starvation.

## Reader-writer latch và latch crabbing trên cây

Reader-writer latch cho nhiều thread cùng giữ shared latch để đọc page; writer cần exclusive latch và phải chờ reader/writer khác. Khi page chỉ được đọc, exclusive latch sẽ giảm concurrency mà không tăng safety. Một số primitive dùng blocking queue; với critical section rất ngắn, spin/queue lock có thể tránh context switch nhưng đốt CPU khi phải chờ lâu. Lựa chọn phụ thuộc thời gian giữ latch và tải contention.

Upgradeable latch bắt đầu ở shared mode rồi chuyển lên exclusive khi phát hiện cần sửa cấu trúc. Nếu hai reader cùng nâng cấp, cả hai có thể chờ nhau; implementation thường giới hạn một upgrader hoặc buộc một thread nhả rồi retry. Upgrade giảm thời gian giữ exclusive latch cho đường đọc, nhưng cần quy tắc để tránh deadlock lúc nâng cấp.

Trong **latch crabbing**, thread đi từ root xuống, latch node con trước rồi mới nhả node cha. Với insert, nếu child không đầy nên split không thể lan lên parent, có thể nhả latch cha. Với delete, nếu child còn đủ key để không underflow/merge, parent cũng có thể nhả. Nếu node con có thể gây split/merge lan lên, giữ latch trên đường đi để sửa parent an toàn. Vì structural change ít khi lan tới root, root có thể được latch lạc quan; nếu node split trong lúc descend, thread phát hiện qua high key/sibling và chase pointer hoặc retry.

B-link tree dùng high key và sibling link để search đi sang sibling đúng khi parent pointer chưa kịp cập nhật sau split. Một node có thể ở trạng thái half-split: page mới và sibling link đã publish, parent separator sẽ được thêm sau. Reader so key với high key; nếu key vượt biên, nó đi ngang, tránh bỏ sót key. Cách này cho phép search chạy đồng thời với một số structural modification và tránh giữ latch từ leaf ngược lên root lâu hơn cần thiết.

## Chuyển đảm bảo thành quy tắc nghiệp vụ

Quay lại ghế cuối cùng, chỉ đọc tồn kho rồi giảm ở câu lệnh sau có thể tạo race. Một giải pháp là cập nhật có điều kiện:

```sql
UPDATE inventory
SET quantity = quantity - 1
WHERE product_id = 17 AND quantity > 0;
```

Ứng dụng kiểm tra số dòng được cập nhật. Nếu bằng 0, sản phẩm đã hết hoặc không tồn tại. Trong schema nhiều bảng, các bước liên quan vẫn phải nằm trong transaction phù hợp. Tùy yêu cầu, có thể cần ràng buộc, row lock, isolation cao hơn, hoặc retry serialization failure.

Chọn cơ chế sau khi xác định bất biến: “không bán quá số lượng”, “mỗi bác sĩ trực ít nhất một ca”, hay “một idempotency key chỉ ghi nhận một lần”. Sau đó dựng lịch xen kẽ có thể phá điều kiện, đọc isolation semantics, và thử cách database thật sự thực hiện thao tác.

## Tự kiểm tra

**MVCC có nghĩa là writer không bao giờ chờ reader?** Không nên khái quát như vậy. Một số read/write không chặn nhau, nhưng vẫn có lock khác, DDL, vacuum hoặc tài nguyên gây chờ.

**Pessimistic control luôn dùng lock?** Không. Timestamp ordering có thể phát hiện thứ tự không hợp lệ rồi abort thay vì để transaction chờ lock.

**Snapshot isolation có đồng nghĩa Serializable?** Không. Snapshot ổn định từng transaction vẫn có thể cho write skew; SSI thêm bước theo dõi xung đột và có thể buộc retry.

**Deadlock có nghĩa một transaction viết sai không?** Không nhất thiết. Mỗi thao tác có thể hợp lệ riêng; chu kỳ chờ khiến database phải hủy một bên. Ứng dụng cần coi deadlock là lỗi có thể xảy ra trong concurrency và xử lý theo thiết kế.

**Nếu bật Serializable thì có thể bỏ logic retry?** Không. Serializable có thể phát hiện lịch không tương đương tuần tự bằng cách hủy một transaction; ứng dụng phải xử lý kết quả đó.

Nguồn đọc: *Designing Data-Intensive Applications*, ấn bản 2, Ch.8 PDF pp.317–324, p.331, and pp.332–346; *Database Internals*, Ch.5 PDF pp.165–187. Đối chiếu thêm [PostgreSQL 18: MVCC](https://www.postgresql.org/docs/18/mvcc-intro.html), [system columns](https://www.postgresql.org/docs/18/ddl-system-columns.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html), [vacuum](https://www.postgresql.org/docs/18/routine-vacuuming.html), và [MySQL 8.4: InnoDB MVCC](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html), [locking](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html), [locks by statement](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html), [deadlocks](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html), [error handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html).

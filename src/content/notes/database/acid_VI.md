---
title: "ACID: transaction bảo vệ dữ liệu đến đâu?"
category: "Database"
tags: ["database", "transaction", "acid", "consistency"]
description: "Theo một lần chuyển tiền để hiểu ranh giới transaction, bốn bảo đảm ACID, lỗi mà chúng xử lý và phần ứng dụng vẫn phải chịu trách nhiệm."
updated: 2026-11-05
translationKey: "database/acid"
---

Một lần chuyển 100 đơn vị từ A sang B cần ít nhất hai thay đổi: trừ tiền bên gửi và cộng tiền bên nhận. Nếu tiến trình dừng sau lần trừ, dữ liệu còn lại kể một câu chuyện sai: tiền đã rời A nhưng chưa tới B.

Transaction gom các thao tác thuộc cùng một việc thành một đơn vị mà ứng dụng có thể commit hoặc hủy. ACID mô tả bốn loại bảo đảm liên quan đến đơn vị đó: atomicity, consistency, isolation và durability. Chúng không thay thế nhau, và chữ ACID không tự biết nghiệp vụ nào là đúng.

Các lỗi khiến ranh giới này hữu ích không chỉ là một câu lệnh SQL thất bại. Database có thể dừng giữa lúc ghi; ứng dụng có thể crash giữa hai bước; kết nối mạng có thể đứt; hai client có thể ghi đè cập nhật của nhau hoặc một lần đọc có thể thấy trạng thái chưa hoàn tất. Nếu không có transaction, ứng dụng phải tự ghép từng kết quả lỗi và lịch chạy xen kẽ. Transaction gom phần việc thuộc database thành một lần commit hoặc abort; các invariant nghiệp vụ và tác động bên ngoài database vẫn cần cách xử lý riêng.

## Transaction tạo ra ranh giới của một công việc

Giả sử A có 500, B có 200, và quy tắc của bài toán là tổng tiền phải giữ nguyên 700. Lần chuyển hợp lệ có trạng thái đầu là (500, 200) và trạng thái cuối là (400, 300).

~~~sql
BEGIN;

UPDATE accounts
SET balance = balance - 100
WHERE id = 1 AND balance >= 100;

-- Ứng dụng kiểm tra đã cập nhật đúng một tài khoản.
-- Nếu không, hãy hủy transaction thay vì tiếp tục.
UPDATE accounts
SET balance = balance + 100
WHERE id = 2;

-- Ứng dụng cũng phải xác nhận tài khoản nhận tồn tại.
COMMIT;
~~~

`BEGIN` mở transaction; các lệnh trên cùng session/connection thuộc một ranh giới; `COMMIT` yêu cầu database xác nhận toàn bộ thay đổi; `ROLLBACK` yêu cầu bỏ những thay đổi chưa commit. SQL chính xác để xử lý tiền cần thêm quy tắc nghiệp vụ, kiểm tra kết quả từng lệnh và xử lý request lặp. Đoạn trên chỉ minh họa ranh giới, không phải mã thanh toán dùng nguyên xi.

Trong PostgreSQL, nếu không viết `BEGIN`, mỗi statement vẫn chạy trong một transaction ngầm riêng và được commit nếu thành công. Client library có thể tự quản lý transaction, vì vậy cần hiểu driver đang bật autocommit hay tự mở transaction. Một lệnh `UPDATE` thành công không chứng minh toàn bộ công việc nghiệp vụ đã thành công. PostgreSQL còn có `SAVEPOINT` để đánh dấu một điểm và rollback riêng phần thay đổi sau điểm đó; transaction ngoài vẫn mở, và các thay đổi chưa commit không trở thành dữ liệu nhìn thấy được đối với session khác.

Ranh giới transaction cũng không đồng nghĩa mọi trạng thái trong hệ thống đều quay lui được. Chẳng hạn, trong PostgreSQL, giá trị do sequence tạo ra (`nextval`, thường dùng qua `serial`) được nhìn thấy ngay và không được trả lại khi transaction rollback. Vì vậy số ID có khoảng trống là điều bình thường; đừng dùng sequence như một bộ đếm giao dịch liên tục.

Bảng dưới theo dõi cả trạng thái bên trong transaction lẫn điều một session khác được phép thấy. Cột cuối giả định isolation level không cho đọc dữ liệu chưa commit.

| Thời điểm | A | B | Trạng thái đã commit mà transaction khác thấy |
| --- | ---: | ---: | --- |
| Trước khi bắt đầu | 500 | 200 | (500, 200) |
| Sau khi trừ A, chưa commit | 400 | 200 | (500, 200) |
| Sau khi cộng B, chưa commit | 400 | 300 | (500, 200) |
| Commit thành công | 400 | 300 | (400, 300) |
| Có lỗi rồi rollback | 500 | 200 | (500, 200) |

~~~mermaid
flowchart LR
  S0["Đã commit: A=500, B=200"] --> B["BEGIN"]
  B --> D["Trừ A: 400, 200<br/>chưa commit"]
  D --> C["Cộng B: 400, 300<br/>chưa commit"]
  C --> M["COMMIT thành công"]
  M --> S1["Trạng thái mới: A=400, B=300"]
  D -. "lỗi trước khi commit" .-> R["ROLLBACK: bỏ cả hai thay đổi"]
  R --> S0
~~~

Một transaction có thể tạm thời tạo ra trạng thái trung gian trong lúc chạy. Điều quan trọng là lỗi không được biến trạng thái dở dang thành một kết quả đã commit, và transaction khác không được nhìn thấy phần dở dang nếu mức cô lập đang dùng cấm điều đó.

## Atomicity và isolation xử lý hai vấn đề khác nhau

Atomicity là bảo đảm **làm hết hoặc không để lại thay đổi đã commit**. Nếu database xử lý lệnh trừ tiền rồi gặp lỗi trước lệnh cộng, transaction phải abort và bỏ thay đổi của lần trừ. Các lỗi có thể đến từ process bị dừng, kết nối mất, disk đầy hoặc constraint bị vi phạm. Không có atomicity, ứng dụng phải tự dò xem mỗi phần đã thành công tới đâu trước khi quyết định sửa lại.

Isolation là bảo đảm về **những gì transaction đồng thời được phép nhìn thấy và cách chúng can thiệp lẫn nhau**. Nếu một transaction đã trừ A nhưng chưa cộng B, transaction khác không được thấy trạng thái dở dang khi isolation level không cho dirty read. Atomicity nói kết quả cuối sau lỗi; isolation nói lịch chạy và khả năng quan sát khi nhiều client cùng làm việc.

Tên “atomic operation” đôi khi dùng trong lập trình đa luồng để nói một phép đọc-sửa-ghi không bị chen ngang. Đó không phải định nghĩa của chữ A trong ACID. Với ACID, atomicity chủ yếu nói đến rollback cả nhóm ghi khi công việc bị lỗi; vấn đề các transaction cùng chạy nằm ở chữ I.

## Consistency là những invariant mà công việc phải giữ

Trong ACID, consistency không có nghĩa database tự đoán được “dữ liệu nào hợp lý”. Nó nói rằng nếu trạng thái đầu thỏa các invariant của ứng dụng và transaction được viết để giữ chúng, thì trạng thái sau commit cũng phải thỏa các invariant ấy. Với ví dụ chuyển tiền, invariant có thể là tổng tiền hai tài khoản giữ nguyên; nếu hệ thống không cho âm tiền, mỗi số dư cũng phải không âm.

Trong ví dụ, ngay sau khi trừ A, tổng hai số dư tạm thành 600; đó là trạng thái trung gian bên trong transaction. Transaction phải cộng B trước khi commit hoặc rollback để quay về trạng thái đầu. Vì vậy invariant cần đúng ở ranh giới commit, dù một số invariant có thể tạm thời chưa đúng giữa các statement.

Một số invariant có thể khai báo để database kiểm tra:

- `PRIMARY KEY` và `UNIQUE` ngăn định danh hoặc giá trị cần duy nhất bị trùng.
- `FOREIGN KEY` giữ tham chiếu giữa các hàng hợp lệ.
- `CHECK` giới hạn giá trị trong một hàng, chẳng hạn `balance >= 0`.
- Trigger hoặc transaction logic có thể cần thiết cho quy tắc phức tạp hơn.

Nếu ứng dụng truyền nhầm ID của người nhận, hai lệnh vẫn có thể chạy thành công và tổng tiền vẫn bằng 700 nhưng giao dịch sai người. Nếu quy tắc “người nhận phải là chủ tài khoản đang yêu cầu chuyển” chưa được mô hình hóa hoặc kiểm tra, database không thể tự phát hiện. C trong ACID phụ thuộc vào invariant được nêu rõ, ràng buộc đã khai báo và code transaction đúng.

Từ *consistency* còn được dùng theo nhiều nghĩa khác, nên cần nhìn vào câu hỏi đang được nói tới:

| Ngữ cảnh | “Consistency” thường nói về |
| --- | --- |
| ACID | Database ở trạng thái hợp lệ theo invariant của ứng dụng |
| Replica | Các bản sao quan sát và nhận cập nhật như thế nào; eventual consistency nói về độ trễ hội tụ |
| Consistent snapshot | Một ảnh chụp tương ứng với một thời điểm và các quan hệ thứ tự ghi phù hợp |
| Consistent hashing | Cách phân bố key lên node khi thêm/bớt node |
| CAP | “Consistency” thường được dùng để nói linearizability |

Vì vậy, đừng suy ra ACID consistency từ chữ “eventually consistent”, hay suy ra linearizability chỉ vì một sản phẩm ghi “ACID”. BASE thường được mở rộng thành “basically available, soft state, eventual consistency”, nhưng nó còn mơ hồ hơn và không phải một hợp đồng kỹ thuật chính xác. Các thuật ngữ có giao nhau trong hệ thống thật nhưng trả lời những câu hỏi khác nhau.

## Isolation quy định mức can thiệp giữa các transaction

Một database có thể cho nhiều client chạy đồng thời. Nếu hai request cùng đọc bộ đếm 42, cùng cộng 1 rồi cùng ghi 43, kết quả cuối là 43 thay vì 44: một lần cập nhật bị mất. Mỗi câu lệnh riêng có thể hợp lệ; vấn đề nằm ở lịch đọc-sửa-ghi của hai transaction.

Khái niệm tham chiếu mạnh nhất trong sách giáo khoa là **serializability**: kết quả của các transaction đã commit tương đương với một thứ tự chạy lần lượt nào đó. Điều này không bắt buộc database phải thực sự khóa cả hệ thống và chạy từng transaction nối đuôi; engine có thể cho chúng chạy song song rồi phát hiện xung đột hoặc hủy một transaction.

Để tăng concurrency và giảm chi phí, nhiều hệ thống cung cấp mức yếu hơn serializable. Tên mức như Read Committed, Repeatable Read và Serializable là một điểm bắt đầu, không đủ để dự đoán behavior. Chuẩn SQL định nghĩa tối thiểu những anomaly mỗi mức phải ngăn; engine có thể cung cấp bảo đảm mạnh hơn hoặc dùng cách triển khai khác. Ví dụ, PostgreSQL 18 xử lý Read Uncommitted như Read Committed, và Repeatable Read của PostgreSQL cũng ngăn phantom reads. Bài kế tiếp sẽ lần từng lịch transaction để thấy các khác biệt này.

Một phép tăng bộ đếm do database thực hiện trong một statement, hoặc conditional update, có thể tránh một số lost update trên một hàng. Nó không tự bảo vệ invariant trải qua nhiều hàng. Nếu một quy tắc nghiệp vụ liên quan nhiều tài khoản, phải chọn transaction boundary và isolation/control phù hợp cho toàn bộ quy tắc. Muốn tách lỗi xen kẽ giữa các request khỏi data race trong bộ nhớ, xem bài [data race](/vi/notes/fundamentals/concurrency_race/).

## Durability phụ thuộc vào cấu hình và mô hình lỗi

Durability nói rằng sau khi database xác nhận commit theo cấu hình đang dùng, nó phải khôi phục được các thay đổi trong phạm vi sự cố mà cấu hình cam kết bảo vệ. Trên một node, database thường ghi WAL hoặc log tương đương vào storage bền trước khi báo thành công. Sau crash, log giúp dựng lại trạng thái dù data page chưa kịp ghi xong.

Trong PostgreSQL 18, synchronous commit thông thường đợi WAL được flush trước khi trả success. Tùy chọn asynchronous commit có thể trả lời nhanh hơn, trước lúc WAL nằm trên storage; nếu crash đúng cửa sổ đó, các transaction gần nhất có thể mất. PostgreSQL khôi phục tới WAL đã flush nên đây là rủi ro mất các commit cuối, không phải làm database hỏng tùy ý như khi tắt `fsync`. Đây là trade-off cụ thể của PostgreSQL, không phải định nghĩa chung cho mọi database. Trên một node, database thường yêu cầu OS flush log tới thiết bị nonvolatile, thường qua cơ chế như `fsync`; bảo đảm còn dựa vào OS, filesystem và thiết bị thật sự tôn trọng yêu cầu flush. Checksum giúp phát hiện một số dạng hỏng dữ liệu, nhưng không thể tự thay thế khả năng phục hồi từ log hay backup.

Trong hệ replicated, durability còn phụ thuộc commit có đợi replica nào xác nhận hay không; asynchronous replication có thể chưa có bản sao của các write gần nhất. Replica có thể giúp giữ khả năng phục vụ khi node lỗi, nhưng không thay backup: lỗi tương quan hoặc một write sai có thể lan sang nhiều bản sao.

Không có một kỹ thuật nào tạo ra độ bền tuyệt đối. Ổ đĩa có thể hỏng, firmware hoặc filesystem có thể có lỗi, nguồn điện có thể làm hỏng nhiều node cùng lúc, và backup cũng có thể bị lỗi hoặc đã chứa dữ liệu hỏng. WAL, checksum, replica và backup giảm các loại rủi ro khác nhau; chúng nên được hiểu cùng fault model thay vì gọi một bản sao là “không thể mất”.

Nếu client mất kết nối đúng lúc gửi `COMMIT`, database có thể đã commit nhưng response chưa tới client. Đây là **kết quả chưa biết đối với client**, không tự động là transaction đã abort. Cần một cách tra cứu hoặc chống xử lý trùng ở tầng request; bài về retry và idempotency sẽ đi sâu phần đó.

## Một đối tượng và nhiều đối tượng cần phạm vi khác nhau

Storage engine thường bảo vệ cả thao tác trên một đối tượng. Nếu đang ghi một JSON dài mà kết nối ngắt giữa chừng, ứng dụng không nên nhận nửa chuỗi JSON làm giá trị hợp lệ. Nếu một client đọc đúng lúc ghi, nó không nên thấy một nửa bản cũ ghép với một nửa bản mới. Log phục hồi và lock/version là vài cơ chế có thể hỗ trợ các bảo đảm này, tùy engine.

Atomic increment và conditional write cũng hữu ích cho một đối tượng. Chúng có thể gộp read-modify-write hoặc chỉ ghi khi giá trị vẫn bằng điều kiện mong đợi. Nhưng chúng chưa phải transaction nhiều đối tượng: một lệnh cập nhật nguyên tử cho tài khoản A không tự làm cho cập nhật tài khoản B cùng thành công.

Multi-object transaction hữu ích khi nhiều bản ghi phải cùng đúng hoặc cùng không đổi:

- Tài khoản A bị trừ và B được cộng trong cùng một lần chuyển.
- Một email mới được thêm đồng thời với bộ đếm unread; nếu chỉ một phía cập nhật, giao diện và số đếm mâu thuẫn.
- Hàng mới tham chiếu đến khách hàng qua foreign key.
- Dữ liệu đã denormalize và secondary indexes được cập nhật đồng bộ với bản ghi gốc.

Một API `multi_put` ghi nhiều key không nhất thiết có transaction semantics; nó có thể ghi được vài key rồi lỗi ở key khác. Cần kiểm tra sản phẩm bảo đảm điều gì cho chính operation, số object và chế độ cấu hình đó. Với relational database, `BEGIN`/`COMMIT` thường xác định nhóm statement trên cùng session; với các database khác, phạm vi transaction có thể chỉ là một document hoặc một nhóm record.

## Đọc ACID như một hợp đồng cụ thể

Transactions được tạo ra để đơn giản hóa cách ứng dụng xử lý lỗi và cạnh tranh: thay vì tự nối lại từng mảnh sau mỗi lỗi, ứng dụng có thể yêu cầu database commit hoặc abort một đơn vị công việc. Điều đó có chi phí và không phải workload nào cũng cần cùng mức bảo đảm; giảm scope hoặc weakening guarantees có thể giúp performance/availability nhưng làm phần xử lý lỗi của ứng dụng phức tạp hơn.

Lịch sử “NoSQL bỏ transaction, NewSQL mở rộng transaction” cũng không nên hiểu thành hai phe tuyệt đối. Một số hệ thống từng thu hẹp transaction khi ưu tiên data model, replication hoặc sharding; các hệ thống phân mảnh khác đã kết hợp sharding với consensus để cung cấp ACID ở quy mô lớn. Điều đó cho thấy transaction không tự làm hệ thống không thể scale, nhưng cũng không có nghĩa mọi workload đều miễn phí hay mọi database đều hỗ trợ cùng ranh giới.

Trước khi dựa vào chữ ACID, hãy hỏi:

1. Transaction bao gồm những statement, object hoặc partition nào?
2. Invariant nghiệp vụ nào được database kiểm tra, invariant nào do ứng dụng giữ?
3. Isolation level thực tế cho phép lịch nào? Khi xung đột database trả lỗi ra sao?
4. “Commit thành công” đã flush log hoặc chờ replica nào, và bảo vệ khỏi những fault nào?
5. Lỗi trả về là abort chắc chắn, commit thành công, hay client chưa biết kết quả?

Đó mới là hợp đồng có thể dùng để thiết kế logic ứng dụng. Nhãn ACID một mình không trả lời thay các câu hỏi này.

## Ghép các phần transaction thành một bức tranh

Transaction là một lớp trừu tượng để ứng dụng không phải tự xử lý mọi giao điểm giữa lỗi phần cứng, tiến trình dừng và các thao tác đồng thời. Khi lỗi nằm trong ranh giới mà database kiểm soát, nhiều kết quả dở dang có thể trở thành một lần abort; ứng dụng xử lý kết quả đó bằng cách thử lại an toàn khi phù hợp. Với một thao tác đơn giản trên một record, transaction có thể không cần thiết; khi một công việc đụng nhiều record, index, ràng buộc hoặc quyết định dựa trên dữ liệu đọc trước đó, transaction giúp giảm số trường hợp sai phải tự xử lý.

Các mức cô lập chỉ chặn một số anomaly nhất định. Nếu invariant cần sống qua mọi lịch chạy hợp lệ, serializable isolation là bảo đảm mạnh nhất trong các mức được bàn ở chương này; database có thể đạt nó bằng thực thi tuần tự, hai pha khóa hoặc SSI, mỗi cách có chi phí và điều kiện riêng. Xem [các anomaly theo isolation level](../isolation-levels-and-concurrency-anomalies/) để biết điều gì có thể lọt qua, rồi sang [MVCC và lock](../concurrency-control-mvcc-and-locks/) để xem engine phát hiện hoặc ngăn xung đột ra sao.

Khi transaction đi qua nhiều node, 2PC giúp các participant thống nhất commit hay abort, nhưng 2PC nhạy với lỗi coordinator và có thể giữ participant ở trạng thái chờ. Phạm vi này hữu ích khi các shard thuộc cùng một database; khi phối hợp các công nghệ lưu trữ khác nhau, XA và logic điều khiển bên ngoài có thêm failure modes. Với một số luồng request, lưu ID yêu cầu cùng hiệu ứng trong transaction của từng database rồi retry idempotent có thể tránh cần atomic commit xuyên hệ thống. Chi tiết nằm ở [protocol transaction phân tán](../distributed-transaction-protocols/) và [retry/idempotency](../transaction-retries-and-idempotency/).

Các ví dụ chương này dùng bảng quan hệ, nhưng transaction không bị giới hạn ở một data model. Điều cần xem ở từng database là transaction bao phủ những object/partition nào và engine thực sự hứa điều gì về atomicity, isolation, durability cùng lúc lỗi.

## Tự kiểm tra

- Lỗi xảy ra sau khi trừ A nhưng trước khi cộng B. Bảo đảm nào phải bỏ phần trừ chưa commit? Atomicity.
- Transaction khác đọc được A=400, B=200 trước khi commit. Đó là câu hỏi của thuộc tính nào? Isolation; atomicity nói về commit/abort khi có lỗi.
- Nếu tổng tiền vẫn là 700 nhưng code cộng cho nhầm người nhận thì ACID có tự sửa không? Không. Invariant và logic nghiệp vụ phải được nêu, kiểm tra và viết đúng.
- Database trả success trong asynchronous commit rồi crash trước khi flush WAL thì điều gì có thể xảy ra trong PostgreSQL? Một số transaction gần nhất có thể mất; mode nhanh hơn đã nới durability trong một khoảng ngắn.
- Gửi email rồi rollback SQL có hủy email không? Không. Email ở ngoài transaction boundary của database.
- `multi_put` cập nhật nhiều key thì có chắc là một transaction không? Không; phải đọc guarantee của đúng API và phạm vi đối tượng.

---

## Nguồn đọc

- *Designing Data-Intensive Applications*, ấn bản 2, Chương 8, PDF pp.301–311: các lỗi mở đầu chương, mục tiêu transaction, ACID, fault handling, durability trade-offs, single-object/multi-object operations và lý do cần nhóm thay đổi; pp.359–361: transaction như lớp trừu tượng xử lý lỗi, isolation/anomaly, cách đạt serializability, distributed commit và phạm vi áp dụng qua data model. Phần weak isolation chi tiết bắt đầu ở p.312 và nằm trong bài kế tiếp.
- [PostgreSQL 18: Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html): transaction block, commit/rollback, autocommit và savepoints.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): định nghĩa anomalies, phân biệt chuẩn isolation với behavior PostgreSQL.
- [PostgreSQL 18: Asynchronous Commit](https://www.postgresql.org/docs/18/wal-async-commit.html): WAL flush, thời điểm báo thành công và rủi ro mất các commit gần nhất.
- [PostgreSQL 18: Reliability](https://www.postgresql.org/docs/18/wal-reliability.html): các tầng cache giữa ứng dụng và thiết bị lưu trữ, yêu cầu flush, và phạm vi checksum/recovery.

---

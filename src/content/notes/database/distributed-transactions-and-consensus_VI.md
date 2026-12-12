---
title: "Một transaction trên nhiều shard cần thống nhất điều gì?"
category: "Database"
description: "Theo một lần chuyển tiền qua hai shard để phân biệt commit nguyên tử, serializability, consensus, quorum và cái giá của phối hợp."
updated: 2026-11-06
translationKey: "database/distributed-transactions-and-consensus"
---

Tài khoản Alice có 100 đồng ở shard A; tài khoản Bob có 20 đồng ở shard B. Một giao dịch chuyển 30 đồng phải giảm Alice còn 70 và tăng Bob thành 50. Nếu A ghi xong nhưng B gặp lỗi, hệ thống không thể giữ lại trạng thái “Alice đã mất tiền nhưng Bob chưa nhận”.

Trong một database một node, log và transaction manager cùng quyết định khi nào các thay đổi trở nên bền và nhìn thấy được. Với nhiều shard, mỗi shard có log, tiến trình và thời điểm lỗi riêng. Ta cần hiểu hai việc khác nhau: làm sao mọi shard có cùng kết quả commit/abort, và làm sao các transaction cạnh tranh vẫn tương đương với một thứ tự hợp lệ.

## 2PC biến các phiếu sẵn sàng thành một quyết định chung

**Two-phase commit (2PC)** dùng coordinator để điều phối transaction qua các participant. Trong ví dụ, A và B là participant; coordinator có thể nằm trong tiến trình ứng dụng hoặc trong database. Một transaction có ID duy nhất để mọi participant nhận ra các thông điệp lặp lại thuộc cùng giao dịch.

| Mốc | Coordinator | Shard A | Shard B |
| --- | --- | --- | --- |
| Bắt đầu | Tạo ID cho lần chuyển tiền | Đọc và tính phần ghi của Alice | Đọc và tính phần ghi của Bob |
| Prepare | Gửi yêu cầu prepare cho cả A và B | Kiểm tra xung đột/ràng buộc, ghi trạng thái prepared bền vững, giữ lock, trả YES | Làm tương tự với bản ghi của Bob, trả YES |
| Quyết định | Nếu mọi participant trả YES, ghi quyết định COMMIT bền vững; nếu có NO, quyết định ABORT | Chưa tự kết luận khi chưa nhận quyết định | Chưa tự kết luận khi chưa nhận quyết định |
| Hoàn tất | Gửi cùng quyết định tới các participant; gửi lại nếu response bị mất | Commit hoặc rollback rồi giải phóng lock | Commit hoặc rollback rồi giải phóng lock |

Ở pha **prepare**, mỗi shard phải kiểm tra rằng nó có thể thực hiện phần việc của mình và lưu đủ thông tin để khôi phục sau crash. Khi A trả YES, nó đang hứa rằng sau này có thể commit nếu coordinator yêu cầu. Vì vậy A giữ trạng thái prepared và thường giữ các lock cần thiết. YES chưa có nghĩa là thay đổi đã commit hay được ứng dụng khác nhìn thấy như một transaction hoàn tất.

Coordinator chỉ được quyết định commit nếu tất cả participant đồng ý. Trước khi gửi thông điệp commit, nó ghi quyết định vào log bền vững của mình. Dòng log ấy là **commit point** của coordinator: sau khi đã ghi COMMIT, không thể đổi sang ABORT chỉ vì một thông điệp bị mất. Coordinator phải khôi phục log và gửi lại đúng quyết định cho các participant.

Nếu một participant từ chối hoặc coordinator không nhận được đủ phiếu trong thời gian quy định trước commit point, coordinator có thể quyết định abort. Participant đã ở trạng thái prepared vẫn cần nhận ABORT ấy; timeout của participant không tự cho biết coordinator đã chọn nhánh nào.

## Theo dõi trạng thái khi coordinator hoặc participant hỏng

Tình huống khó nhất là coordinator hỏng sau khi A và B đều trả YES nhưng trước khi chúng nhận được quyết định. A và B biết mình đã hứa có thể commit, nhưng chưa biết quyết định toàn cục là COMMIT hay ABORT. Trạng thái đó gọi là **in-doubt** hoặc **uncertain**.

| Lỗi | Participant biết gì? | Cách an toàn để tiếp tục |
| --- | --- | --- |
| Coordinator hỏng trước khi prepare tới shard | Chưa có lời hứa YES cho transaction | Có thể rollback phần local chưa prepared |
| Coordinator mất liên lạc khi đang chờ phiếu | Chưa có quyết định commit bền vững | Coordinator có thể chọn abort; participant đã prepared vẫn chờ thông điệp cuối |
| Coordinator hỏng sau khi mọi bên prepared nhưng trước quyết định bền vững | Có những lời hứa YES nhưng chưa biết COMMIT hay ABORT | Participant không được tự chọn; chờ coordinator khôi phục log hoặc một protocol phục hồi có thẩm quyền |
| Coordinator đã ghi COMMIT rồi hỏng trước khi gửi cho B | Quyết định đã cố định trong log | Coordinator thay thế đọc log và gửi lại COMMIT |
| Participant hỏng sau khi trả YES | Log local còn trạng thái prepared | Khi khởi động lại, participant khôi phục trạng thái và chờ quyết định |
| Coordinator mất log quyết định | Không còn nguồn xác thực để phân biệt kết quả | Cần khôi phục từ bản log dự phòng hoặc xử lý quản trị; tự đoán có thể phá atomicity |

2PC là **blocking** vì một participant đã prepared không thể tự hoàn tất nếu không biết coordinator đã quyết định gì. Trong lúc chờ, lock có thể tiếp tục giữ các dòng liên quan, khiến transaction khác muốn sửa cùng dữ liệu phải đợi. Transaction không liên quan vẫn có thể chạy; mức độ ảnh hưởng phụ thuộc dữ liệu bị khóa, isolation và số giao dịch đang in-doubt.

Đây cũng là lý do log của coordinator là một phần của trạng thái bền quan trọng ngang log của shard. Sau restart, coordinator cần đọc lại quyết định và gửi tiếp. Các lệnh commit/abort lặp nên nhận diện transaction ID để participant có thể xử lý idempotently.

**Three-phase commit (3PC)** thêm pha trung gian để participant phân biệt trạng thái trước và sau khi quyết định có thể hoàn tất. Nó chỉ tránh blocking dưới các giả định đồng bộ và giới hạn thời gian phản hồi nhất định. Nếu mạng partition hoặc một tiến trình có thể dừng lâu tùy ý, các participant không thể biết timeout là do tiến trình chết hay thông điệp đến muộn; khi ấy tính an toàn hoặc khả năng tiến triển mà 3PC hứa trong mô hình đồng bộ không còn được bảo đảm. Vì vậy 3PC không phải cách sửa tổng quát cho bất định của mạng.

## Atomic commit không đồng nghĩa với serializability

2PC trả lời câu hỏi **“transaction này commit ở mọi participant hay abort ở mọi participant?”** Nó không tự kiểm tra toàn bộ thứ tự giữa các transaction cạnh tranh. 2PC có thể commit nguyên tử một transaction mà isolation của hệ thống vẫn cho phép lịch sử không serializable.

Xét hai shard A và B, mỗi shard giữ cờ cho biết một bác sĩ đang trực. Ban đầu cả A và B đều trực; quy tắc nghiệp vụ yêu cầu ít nhất một người tiếp tục trực.

- T1 đọc cờ ở B là đang trực, rồi tắt cờ của A.
- T2 đọc cờ ở A là đang trực, rồi tắt cờ của B.

Nếu mỗi shard chỉ kiểm tra lịch sử cục bộ của mình, tại A việc T2 đọc trước khi T1 ghi tạo thứ tự T2 → T1. Tại B, T1 đọc trước khi T2 ghi tạo thứ tự T1 → T2. Ghép hai lịch sử lại tạo chu trình T1 → T2 → T1; không có một thứ tự tuần tự toàn cục nào giải thích được chúng. Cả hai cờ có thể bị tắt dù mỗi transaction riêng lẻ nhìn thấy một người khác đang trực.

Vì thế **serializable ở từng shard chưa chắc serializable trên toàn database**. Muốn giữ invariant xuyên shard, hệ thống cần concurrency control cũng nhìn thấy quan hệ giữa các shard: ví dụ khóa phân tán, kiểm tra conflict/SSI toàn cục hoặc sắp thứ tự thực thi chung. 2PC có thể đảm bảo hai thay đổi của T1 cùng commit, nhưng một mình nó không phát hiện chu trình trên.

Còn một ranh giới nữa: atomic commit xác định kết quả cuối cùng chung, nhưng các shard có thể áp dụng quyết định ở những thời điểm khác nhau. Figure 8-12 cho thấy nguy cơ của một thiết kế không phối hợp: một node đã làm thay đổi nhìn thấy được trong khi node khác còn thất bại; transaction khác có thể đọc thay đổi đầu tiên rồi commit quyết định dựa trên trạng thái chỉ hoàn tất một phần. Không thể đơn giản “undo” transaction đọc sau đó nếu nó đã tạo hiệu ứng riêng. 2PC yêu cầu các participant theo cùng quyết định commit/abort; việc một truy vấn đọc nhiều shard thấy snapshot thống nhất trong lúc participant áp dụng quyết định vẫn thuộc distributed isolation/read protocol, không tự sinh ra từ 2PC.

## Consensus giữ log của từng nhóm replica

**Consensus** giúp các node trong một nhóm thống nhất một giá trị hoặc một chuỗi log, ngay cả khi một số node crash hoặc bị cô lập. Nhiều database dùng một nhóm consensus cho mỗi shard: leader đề xuất entry; quorum xác nhận; các replica áp dụng cùng log theo cùng thứ tự. Với nhóm ba node theo kiểu Raft, quorum thường là hai; nếu không còn quorum liên lạc được, nhóm giữ safety bằng cách dừng các thao tác cần quyết định mới.

Hai lớp phối hợp nằm cạnh nhau nhưng lưu những trạng thái khác nhau:

| Lớp | Các node cùng thống nhất điều gì? | Ví dụ trong lần chuyển tiền |
| --- | --- | --- |
| Replication bên trong shard A | Các replica của A có cùng log và cùng biết bản ghi prepared đã bền hay chưa | Leader A chỉ xác nhận YES sau khi trạng thái prepared được ghi theo bảo đảm durability của nhóm A |
| Replication bên trong shard B | Các replica của B có cùng log và cùng biết bản ghi prepared đã bền hay chưa | Nhóm B cũng lưu trạng thái prepared của tài khoản Bob |
| Atomic commit giữa A và B | Cả hai participant phải theo cùng quyết định COMMIT hoặc ABORT | Coordinator thu phiếu, lưu quyết định toàn cục, rồi gửi quyết định cho A và B |

Replication giúp mỗi participant khôi phục trạng thái local sau khi một replica hỏng. Nó không thay thế quyết định transaction nối các participant. Ngược lại, 2PC phối hợp transaction nhưng không tự nhân bản log của từng shard. Một triển khai có thể kết hợp hai lớp này; khi đó network round trip và durability/consensus của shard còn nằm trên đường đi trước khi coordinator có đủ phiếu.

2PC và consensus có liên hệ chặt nhưng đảm nhiệm các ranh giới khác nhau trong một database:

| Câu hỏi | Atomic commit / 2PC | Consensus và replicated log |
| --- | --- | --- |
| Đang quyết định điều gì? | Một transaction commit hay abort | Một giá trị, leader hoặc entry tiếp theo trong log |
| Ai phải đồng ý? | Mọi participant của transaction phải vote YES để commit | Một quorum theo giao thức có thể chọn log entry |
| Nếu có một phiếu NO? | Toàn transaction phải abort; thiếu một phiếu YES thì không thể commit | Consensus tuân theo tập giá trị hợp lệ của giao thức; quorum không có nghĩa là mọi replica phải online |
| Khi một node mất liên lạc? | Nếu một participant chưa vote, coordinator không được commit; nếu đã prepared, participant có thể chờ quyết định | Nhóm còn quorum có thể tiếp tục; nhóm không có quorum dừng để giữ safety |
| Ranh giới chính | Tất cả shard liên quan có cùng kết quả transaction | Các replica của một nhóm giữ cùng lịch sử |

DDIA chỉ ra rằng consensus và atomic commitment có quan hệ gần nhau về cách đặt bài toán, nhưng điều kiện hợp lệ không giống nhau. Consensus có thể chọn một đề xuất theo quorum và luật của giao thức; atomic commit chỉ được COMMIT nếu tất cả participant đồng ý, còn một phiếu NO buộc cả transaction ABORT. Vì vậy quorum của nhóm replica không thay thế phiếu của participant transaction. **Raft riêng trong shard A và Raft riêng trong shard B chưa tự quyết định transaction Alice–Bob**: mỗi nhóm chỉ thống nhất log của mình. Coordinator hoặc một protocol kết hợp atomic commit với consensus vẫn cần quyết định toàn cục và xử lý phiếu của các participant.

Ví dụ, nếu mỗi shard dùng nhóm consensus, participant có thể chỉ trả YES sau khi trạng thái prepared đã được ghi theo protocol bền của nhóm. Nếu coordinator cũng được nhân bản bằng consensus, leader mới có thể khôi phục quyết định sau khi leader cũ hỏng. Cách này giảm phụ thuộc vào một tiến trình coordinator đơn lẻ, nhưng vẫn cần tất cả shard tham gia transaction đạt trạng thái cần thiết. Mất quorum ở một shard có thể làm giao dịch chưa thể prepare hoặc để participant đã prepared chờ phục hồi.

## Ba thiết kế cho thấy phối hợp có thể được đặt ở chỗ khác nhau

Không có một cấu trúc duy nhất cho mọi transaction phân tán. *Database Internals* dùng Calvin, Spanner và Percolator để minh họa cách đặt thứ tự, khóa và commit ở các lớp khác nhau.

| Thiết kế | Phối hợp nằm ở đâu? | Điều kiện/giới hạn cần nhớ |
| --- | --- | --- |
| **Calvin** | Sequencer thống nhất thứ tự và ranh giới transaction trước lúc thực thi; các replica chạy cùng transaction theo thứ tự ấy | Cần biết trước read set/write set; các lần đọc tùy ý phát sinh giữa lúc chạy khó đưa vào kế hoạch |
| **Spanner** | Consensus/Paxos giữ log trong từng shard; 2PC nối các nhóm shard; 2PL bảo vệ isolation; TrueTime hỗ trợ thứ tự commit theo thời gian | Transaction nhiều shard chịu thêm round trip và giữ lock; quorum theo từng shard không xóa coordinator của transaction |
| **Percolator** | Timestamp oracle cấp mốc; prewrite đặt lock/kiểm tra xung đột; primary lock giúp khôi phục lúc client dừng giữa commit | Mô hình được mô tả cung cấp snapshot isolation/first-committer-wins, không đồng nghĩa serializability đầy đủ |
| **RAMP / coordination avoidance** | Metadata và quy tắc merge/read giúp một số transaction đọc hoặc ghi nhiều partition mà không khóa toàn cục | Chỉ tránh phối hợp cho thao tác và invariant thỏa điều kiện thiết kế; không áp dụng tự động cho mọi ràng buộc |

Calvin đưa chi phí vào bước sắp thứ tự trước khi transaction chạy; replicas sau đó có thể thực thi song song những phần độc lập mà vẫn theo cùng thứ tự. Spanner đặt consensus bên trong mỗi shard và dùng 2PC giữa shard groups. Percolator là ví dụ transaction API xây trên storage phân tán: nó dùng snapshot và lock metadata để tránh xung đột ghi; primary lock cho transaction khác biết cách khôi phục một commit chưa xong. Các mô hình này khác nhau về isolation và vị trí phát sinh chi phí, nên tên giao thức một mình chưa mô tả hết bảo đảm. Bài [giao thức transaction phân tán](../distributed-transactions-and-partitioning/) phân tích sâu state machine, recovery và cơ chế của từng thiết kế.

Một số thao tác có thể chạy độc lập nếu merge hai trạng thái hợp lệ vẫn giữ invariant. Khi điều đó đúng, hệ thống có thể tránh một phần coordination. RAMP tập trung vào việc ngăn reader thấy một phần của write nhiều partition mà không phải chặn mọi reader/writer; nó cung cấp read-atomic behavior, không tự biến thành serializable transaction. Bài chuyên sâu về transaction phân tán đi vào từng cơ chế này.

## Database tự kiểm soát mọi shard có thể phối hợp sâu hơn XA

Khi các shard cùng thuộc một database và chạy cùng một phần mềm, transaction manager biết protocol nội bộ, định dạng log và cơ chế concurrency control của từng shard. Vì không phải điều khiển nhiều sản phẩm qua một giao diện chung, hệ thống có thể phối hợp transaction với replication và isolation thay vì chỉ dựa vào phần giao nhau của các participant như XA.

| Cách thiết kế | Thay đổi ở đâu? | Giới hạn vẫn còn |
| --- | --- | --- |
| Nhân bản coordinator và tự failover | Consensus giữ trạng thái quyết định để một coordinator leader mới tiếp tục sau crash | Cần quorum; mất quorum thì phải dừng quyết định mới để giữ safety |
| Cho coordinator nói trực tiếp với shard | Bỏ process ứng dụng làm trung gian chuyển từng bước giữa coordinator và participant | Vẫn cần decision protocol và phục hồi coordinator; chỉ bỏ một failure boundary |
| Nhân bản shard tham gia transaction | Replica của shard có thể tiếp tục giữ log/dữ liệu sau khi một node hỏng | Hỏng một replica có thể chịu được khi quorum còn; mất quorum vẫn chặn shard và transaction |
| Ghép atomic commit với concurrency control phân tán | Hệ thống có thể theo dõi xung đột, deadlock và các lần đọc xuyên shard trong cùng một thiết kế | 2PC vẫn chỉ quyết định commit/abort; isolation mạnh phải do cơ chế concurrency control riêng bảo đảm |

Các database thường dùng consensus để sao chép coordinator hoặc log của shard. Nếu một node bị hỏng nhưng nhóm còn quorum, giao thức có thể bầu leader mới và tiếp tục mà không cần người vận hành tự đoán kết quả; nếu không còn quorum, hệ thống phải ngừng phần thao tác cần quyết định. Bảo đảm strong consistency đến từ các quy tắc consensus và log, không phải chỉ vì tất cả shard dùng cùng sản phẩm.

Isolation xuyên shard cũng là một lựa chọn mà database có thể xây vào giao thức nội bộ. Tùy hệ thống, transaction phân tán có thể dùng snapshot isolation hoặc serializable snapshot isolation; hai mức này không giống nhau: snapshot cho các lần đọc cùng ảnh chụp, còn Serializable cần phát hiện hoặc xử lý thêm các dependency có thể tạo lịch sử không tuần tự hóa. Một transaction chỉ dùng snapshot vẫn có thể gặp write skew. Vì vậy hãy kiểm tra guarantee của database cụ thể, không suy ra mức isolation chỉ từ việc nó hỗ trợ transaction nhiều shard.

Điều này không làm XA sai: XA giải quyết coordinator điều khiển các công nghệ độc lập bằng một API chung. Đổi lại, coordinator khó tận dụng thông tin nội bộ về log, deadlock và SSI của từng database, nên failure handling và isolation thường khó hơn. Bài [giao thức transaction phân tán](../distributed-transactions-and-partitioning/) phân tích state machine; bài [idempotency khi retry](../transaction-retries-and-idempotency/) giải thích một cách tránh atomic commit giữa database và hệ thống bên ngoài khi chỉ cần một effect logic trong database.

## Một ID duy nhất giúp lần xử lý lặp không tạo effect thứ hai

Với một lần nhận yêu cầu có thể được gửi lại, database có thể ghi ID đã nhận cùng thay đổi nghiệp vụ trong cùng transaction. Unique constraint phân xử hai worker cùng xử lý một ID; worker thắng ghi effect và commit, worker còn lại đọc kết quả đã lưu. Nếu process dừng trước commit, cả dấu nhận diện lẫn effect đều rollback; nếu dừng sau commit, lần thử lại thấy ID cũ và không áp dụng effect lần nữa.

Đây là bảo đảm **một effect logic trong database cho cùng một ID còn được giữ**, không phải lời hứa rằng toàn bộ hệ thống bên ngoài đã chạy “đúng một lần”. Nếu ID và dữ liệu nghiệp vụ nằm ở các shard khác nhau, cần transaction nội bộ xuyên shard để commit cả hai cùng nhau. Xác nhận hoặc xóa message ở một broker vẫn nằm ngoài transaction database; phần đó không được bảo đảm bởi unique constraint nội bộ. Xem bài [Mất phản hồi commit: chạy lại có an toàn không?](../transaction-retries-and-idempotency/) để theo dõi lần retry, crash và kết quả đã lưu.

## Độ trễ tăng theo vòng phối hợp và participant chậm nhất

Một transaction 2PC phải gửi prepare tới các participant, chờ đủ phiếu rồi gửi quyết định. Trước khi participant ghi log prepared và trả YES, nó có thể cần ghi bền các thay đổi và kiểm tra conflict. Sau đó coordinator còn phải ghi quyết định và các shard phải áp dụng nó. Network round trip, fsync và replication quorum có thể cộng dồn trên đường đi.

Các participant thường được hỏi song song, nên độ trễ pha prepare bị chi phối bởi participant chậm nhất chứ không phải trung bình. Khi transaction đã prepared, coordinator hoặc mạng chậm còn kéo dài thời gian giữ lock. Transaction nhiều shard tăng khả năng một thành phần chậm hoặc không sẵn sàng. Đây là lý do thiết kế thường cố giữ thao tác phổ biến trong một shard; khi invariant thực sự xuyên shard, chi phí coordination là một phần của bảo đảm.

DDIA cũng ghi nhận rằng một số dịch vụ database trên cloud chọn không cung cấp distributed transaction vì chi phí vận hành và độ phức tạp khi xử lý lỗi. Đó là một lựa chọn kiến trúc có đánh đổi: ứng dụng phải tự thiết kế ranh giới công việc hoặc chấp nhận ít bảo đảm hơn; nó không có nghĩa atomic commit là không cần thiết khi invariant thật sự trải qua nhiều shard.

[Sharding và data placement](../sharding-routing-and-data-placement/) giải thích cách chọn partition key. [Failure detection và leader election](../distributed-failure-detection-and-election/) đặt nền cho việc coordinator/leader phục hồi. Đọc tiếp [giao thức transaction phân tán](../distributed-transactions-and-partitioning/), [consensus algorithms](../distributed-consensus-algorithms/) và [failure traces](../consensus-protocol-failure-traces/) để xem protocol chi tiết.

## Tự kiểm tra

**Coordinator chết sau khi cả A và B đã vote YES, nhưng chưa biết quyết định đã được ghi chưa. A có được timeout rồi tự commit không?** Không. A chỉ biết mình đã prepared; nếu tự commit trong khi coordinator đã chọn abort, A và B có thể kết thúc khác nhau. A phải chờ quyết định được khôi phục từ log hoặc một protocol phục hồi có thẩm quyền.

**Mỗi shard chạy Raft và đều có quorum thì đã đủ để chuyển tiền atomic chưa?** Chưa. Hai nhóm Raft bảo vệ hai log cục bộ. Hệ thống vẫn cần một quyết định chung gắn hai participant với cùng kết quả commit/abort, cộng concurrency control cho invariant cần giữ.

**T1 đọc “B đang trực” rồi tắt A; T2 đọc “A đang trực” rồi tắt B. Nếu mỗi shard xác nhận lịch sử riêng serializable, vì sao vẫn có thể sai?** Lịch sử A buộc T2 trước T1, còn lịch sử B buộc T1 trước T2. Hai ràng buộc tạo chu trình nên không tồn tại thứ tự serial toàn cục; cần distributed serializability.

Nguồn đọc: *Designing Data-Intensive Applications*, ấn bản 2, chương 8 PDF pp.347–361 và chương 10 PDF pp.449–463; *Database Internals*, chương 13 PDF pp.403–434 và chương 14 PDF pp.435–436.

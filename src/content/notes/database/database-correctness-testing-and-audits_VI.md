---
title: "Làm sao biết dữ liệu và các bảo đảm vẫn đúng?"
category: "Database"
tags: ["database", "correctness", "testing", "integrity", "auditing"]
description: "Dùng invariant, lịch sử thực thi, kiểm thử có lỗi, đối soát và công cụ kiểm tra engine để tìm sai lệch; hiểu rõ mỗi cách kiểm tra chứng minh được gì và bỏ sót gì."
updated: 2026-10-27
translationKey: "database/database-correctness-testing-and-audits"
---

Một khách hàng yêu cầu chuyển 10 đơn vị từ tài khoản A sang B. Database trừ A, cộng B và commit thành công, nhưng phản hồi bị mất trên đường về. Client chỉ thấy timeout nên gửi lại. Nếu database coi lần gửi lại là một yêu cầu mới, tiền bị chuyển hai lần dù cả hai transaction đều nguyên tử và không hề báo lỗi.

Đây là điểm khó của tính đúng đắn: một thao tác riêng lẻ có thể chạy đúng theo hợp đồng của nó, nhưng cả lịch sử hoạt động vẫn cho ra trạng thái sai. Ta cần kiểm tra điều hệ thống phải giữ qua nhiều thao tác, retry, crash và phục hồi — rồi hiểu giới hạn của từng phép kiểm tra.

## Một ví dụ nhỏ về invariant

Giả sử A có 100 và B có 0. Ta muốn chuyển 10 đúng một lần. Trong ví dụ, mỗi yêu cầu có một `request_id`; khi yêu cầu được áp dụng, database ghi một bản ghi sổ cái và cập nhật số dư trong cùng transaction.

| Bước | Sổ cái cho yêu cầu R-17 | Số dư A | Số dư B | Điều client biết |
| --- | --- | ---: | ---: | --- |
| Ban đầu | Chưa có | 100 | 0 | Chưa gửi |
| Transaction đầu commit | `-10 A, +10 B` | 90 | 10 | Chưa nhận phản hồi |
| Phản hồi bị mất | Vẫn một dòng chuyển tiền | 90 | 10 | Chỉ thấy timeout |
| Retry cùng R-17, có khử trùng lặp | Không thêm dòng mới | 90 | 10 | Nhận lại kết quả đã lưu |
| Retry nhưng bị xem là lệnh mới | Thêm lần chuyển thứ hai | 80 | 20 | Có thể tưởng đã thành công |

Điều kiện `A + B = 100` vẫn đúng ở hàng cuối. Chỉ kiểm tra tổng tiền vì thế không phát hiện được giao dịch bị lặp. Ta cần các invariant phù hợp hơn, chẳng hạn:

- Một `request_id` chỉ có tối đa một hiệu ứng chuyển tiền đã commit.
- Tổng số dư phải bằng số dư mở đầu cộng các thay đổi trong sổ cái.
- Hai phía ghi nợ và ghi có của cùng giao dịch phải cùng xuất hiện hoặc cùng vắng mặt.

**Invariant** là điều kiện phải đúng ở mọi trạng thái được xem là hợp lệ. Nó có thể mô tả một dòng, quan hệ giữa nhiều bảng, hay toàn bộ lịch sử của một yêu cầu. Một `CHECK` constraint có thể chặn số dư âm trên một hàng; quy tắc “mỗi yêu cầu chỉ có một hiệu ứng” thường cần unique key cho ID yêu cầu và transaction gộp việc ghi ID với effect. Không có một constraint chung nào tự diễn đạt được mọi quy tắc nghiệp vụ.

## Constraint nghiêm ngặt cần một nơi phân xử

Giả sử hai khách hàng cùng lúc đăng ký username `an.nguyen`. Trong một database, unique index/constraint phải chọn một yêu cầu thắng và từ chối yêu cầu còn lại; đoạn ứng dụng “SELECT xem tên đã tồn tại rồi mới INSERT” có khe hở giữa hai thao tác nên không đủ an toàn khi hai request chạy đồng thời.

Khi dữ liệu được chia nhiều shard, mọi yêu cầu có thể xung đột phải đến cùng nơi phân xử — chẳng hạn shard theo hash của username — và được xử lý theo thứ tự có thẩm quyền. Nếu hai vùng nhận ghi độc lập rồi chỉ đồng bộ bất đồng bộ, cả hai có thể chấp nhận cùng tên trước khi nhìn thấy write của nhau. Vì vậy, đảm bảo **ngay lập tức không trùng** cần coordination/consensus phù hợp; chia shard theo khóa thu hẹp nơi cần phối hợp chứ không tự xóa nhu cầu phân xử. Nếu một thao tác phải cập nhật nhiều shard và yêu cầu là mọi thay đổi cùng xuất hiện hoặc cùng không xuất hiện, hệ thống cần một ranh giới atomicity xuyên shard, thường có coordination. Một quy trình bất đồng bộ khác vẫn có thể giữ tính toàn vẹn nếu ghi nhận ý định một lần, xử lý lại an toàn và hội tụ đủ các thay đổi; đổi lại, kết quả không nhất thiết xuất hiện đồng thời. Cơ chế đó nằm ngoài phạm vi bài này; [bài transaction phân tán](/vi/notes/database/distributed-transaction-protocols/) giải thích ranh giới atomic commit.

Không phải yêu cầu nghiệp vụ nào cũng cần được kiểm tra trước khi ghi. Một cửa hàng có thể chấp nhận đặt trước nhiều hơn số hàng hiện có nếu chính sách cho phép chờ nhập thêm hoặc hủy và hoàn tiền. Khi đó, hệ thống không còn giữ invariant cứng `available >= 0` ở mọi thời điểm; invariant phải nói rõ mỗi yêu cầu được lưu, số hàng vượt mức được theo dõi, và mọi yêu cầu cuối cùng được giải quyết. Đây là đánh đổi giữa độ kịp thời và coordination, không phải lý do để bỏ kiểm tra toàn vẹn. Nếu không thể chấp nhận một khoản ghi trùng hoặc mất dữ liệu, phải giữ ràng buộc nghiêm ngặt trong đường ghi.

## Đọc một history, không chỉ một câu lệnh

Ta mô tả một phép chạy bằng **history**: request nào bắt đầu, transaction đọc/ghi gì, khi nào commit, phản hồi nào tới client, lỗi nào xảy ra và client retry ra sao. Hai đường đi dưới đây có thể kết thúc khác nhau dù cùng bắt đầu bằng một lần gọi:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant D as Database
    C->>D: R-17: ghi request_id + sổ cái + số dư
    D-->>D: Commit cả ba trong một transaction
    D--xC: Phản hồi bị mất
    C->>D: Retry R-17
    D-->>C: Trả kết quả đã lưu, không chạy effect lần nữa
~~~

Nếu retry không mang lại cùng ID ổn định, database không thể biết đó là cùng ý định. Nếu ID đã ghi ở transaction này nhưng số dư lại cập nhật ở transaction khác, crash giữa hai transaction có thể để lại dấu khử trùng lặp mà không có effect — hoặc effect mà không có dấu. Bài [Mất phản hồi commit: chạy lại có an toàn không?](/vi/notes/database/transaction-retries-and-idempotency/) đi sâu vào cách ghép ID, unique constraint, effect và kết quả trong cùng ranh giới nguyên tử.

Một history cần cho biết các thao tác nào chồng lấn, thao tác nào đã trả lời trước thao tác khác, và client quan sát được gì. Không được tự suy ra thứ tự toàn cục chỉ từ thứ tự dòng log nếu các request chạy đồng thời. Khi test một sự cố, ghi rõ điểm crash nằm trước hay sau commit bền vững; “timeout” một mình không cho biết database đã commit chưa.

## Safety và liveness trả lời hai câu hỏi khác nhau

Hai nhóm thuộc tính giúp ta viết hợp đồng rõ ràng:

- **Safety (không xảy ra điều xấu):** không có `request_id` nào tạo hai effect; số dư không âm; một transaction không để lại nửa giao dịch đã commit.
- **Liveness (cuối cùng có tiến triển):** một yêu cầu hợp lệ cuối cùng được xử lý hoặc trả kết quả rõ ràng, nếu các giả định cần thiết như database có lúc hoạt động lại, mạng có lúc truyền được và client tiếp tục retry đều đúng.

Test một triệu lịch sử không thấy effect trùng là bằng chứng về những lịch sử đã chạy, nhưng chưa chứng minh mọi lịch sử đều an toàn. Test không thể xác nhận liveness nếu môi trường test không mô hình hóa điều kiện phục hồi. Ngược lại, một hệ thống luôn từ chối mọi yêu cầu có thể giữ được một số safety property nhưng không làm được công việc hữu ích. Hãy ghi cả thuộc tính lẫn giả định: lỗi tiến trình nào được phép, mạng có thể mất gói hay trì hoãn vô thời hạn, dữ liệu nào đã bền khi gửi ACK, và client có retry cùng ID hay không.

## Mỗi cách kiểm thử cho một loại bằng chứng

| Cách kiểm tra | Có thể tìm điều gì? | Kết quả âm tính không chứng minh gì? |
| --- | --- | --- |
| Unit/integration test với database thật | Sai ở một thao tác, constraint, isolation hoặc đường retry đã chọn | Không bao phủ mọi lịch sử đồng thời và mọi điểm crash |
| Property-based/randomized test | Sinh nhiều dữ liệu và chuỗi thao tác để tìm phản ví dụ cho invariant; seed lưu lại giúp chạy lại lỗi | Không đảm bảo đã sinh đúng chuỗi hiếm hoặc mọi giá trị biên |
| Model checking | Duyệt mọi chuyển trạng thái trong một mô hình hữu hạn, giới hạn số node, request, bước hoặc kiểu lỗi | Không kết luận về trạng thái vượt khỏi giới hạn; mô hình có thể khác code thật |
| Fault injection | Cố ý dừng tiến trình, mất phản hồi, trì hoãn hoặc làm lỗi một bước để xem recovery và retry | Chỉ kiểm tra loại lỗi, thời điểm và cấu hình được tiêm vào |
| Deterministic simulation testing | Chạy code thực với lịch chạy, mạng, đồng hồ hoặc I/O được điều khiển để phát lại lịch sử lỗi | Không tự chứng minh các thư viện, kernel hay phần cứng thật có cùng hành vi |

### Ví dụ: kiểm tra retry quanh ranh giới commit

Một test chỉ gửi yêu cầu rồi nhận HTTP 200 không kiểm tra được tình huống khó nhất. Ta cần thay đổi điểm lỗi:

1. Client gửi R-17; database ghi request ID, dòng ledger, hai thay đổi số dư và commit chúng trong cùng transaction.
2. Test để database commit thành công nhưng chặn phản hồi trước khi client nhận được.
3. Client gửi lại đúng R-17.
4. Kiểm tra số dư vẫn là A = 90, B = 10; ledger vẫn chỉ có một lần chuyển; retry nhận lại kết quả đã lưu.
5. Chạy lại với crash trước commit: không request row, ledger entry hay thay đổi số dư nào được commit. Sau khi hệ thống phục hồi, cùng ID được phép thực hiện đúng một lần.

Test còn cần một trường hợp hai client gửi cùng ID đồng thời. Unique constraint phải là điểm phân xử trong database; mẫu “đọc xem ID đã tồn tại chưa, rồi mới insert” ở ứng dụng có race giữa hai bước. Nếu cùng ID nhưng payload khác, hệ thống phải báo xung đột thay vì trả nhầm kết quả cũ.

## Model checker phải có giới hạn — và đó chính là giới hạn bằng chứng

Model checker biểu diễn database như một máy trạng thái đơn giản: trạng thái gồm số dư, request IDs và transaction đang chạy; thao tác là `begin`, `write`, `commit`, `crash`, `retry` và `recover`. Nó duyệt mọi thứ tự thao tác nằm trong giới hạn đã đặt, rồi báo một **counterexample** nếu invariant bị phá.

Ví dụ, chỉ cho tối đa hai request, hai tài khoản và sáu bước có thể bắt được race giữa “kiểm tra request ID” và “ghi ID”. Nhưng kết quả “không có counterexample” chỉ nói rằng mô hình nhỏ này không tìm thấy lỗi trong các lịch sử đã duyệt. Nó không bao gồm mọi số lượng client, mọi trạng thái bộ nhớ hay mọi bug trong engine thật. Mô hình cũng có thể bỏ sót đúng chi tiết đang gây lỗi nếu người viết giả định mọi ACK đều tới nơi.

Kiểm chứng hình thức có thể đưa ra bảo đảm mạnh hơn khi các giả định và chứng minh bao trùm đúng hệ thống. Tuy vậy, một specification được chứng minh không tự chứng minh implementation khớp với specification. Một phép thử tốt nối các lớp: đặc tả invariant; model checker sinh lịch sử đối kháng; property test và fault injection chạy trên code; integration test xác nhận cách code dùng database; audit production tìm sai lệch sau khi triển khai.

## Tính đúng cần được kiểm tra từ đầu đến cuối

Checksum ở tầng truyền dữ liệu có thể phát hiện một số thay đổi byte trên đường đi; transaction database có thể bảo vệ một nhóm ghi khỏi việc chỉ commit một nửa. Nhưng cả hai vẫn có thể hoàn thành “đúng” trong phạm vi của chúng mà yêu cầu người dùng nhận kết quả sai: ứng dụng gửi nhầm amount, đọc sai input hoặc dựng projection từ dữ liệu thiếu. Vì vậy câu hỏi cuối cùng phải nối từ ý định ban đầu tới trạng thái database đã commit và kết quả người dùng nhìn thấy. Một request ID ổn định, constraint phù hợp và một transaction chứa cả dấu nhận diện lẫn effect giúp kiểm tra đường đi đó; source ở tầng thấp hơn không tự suy ra hai lệnh là cùng một ý định.

Constraints và transaction bảo vệ những quy tắc database biết cách diễn đạt. Chúng không thể biết ứng dụng đã dùng nhầm tỷ giá, gửi sai amount hay tính projection từ thiếu dữ liệu nếu kết quả đó vẫn hợp lệ về kiểu và constraint.

Hãy giữ một đường đối chiếu có nguồn tin cậy. Ví dụ ledger là lịch sử chuẩn, còn `accounts.balance` là giá trị tổng hợp để đọc nhanh. Tại cùng một snapshot hoặc cùng một log position `L`, tính số dư kỳ vọng từ các entry đã áp dụng tới `L`, rồi so với bảng accounts. Nếu ledger cho A = 970 nhưng bảng số dư ghi 960, ta có sai lệch cần điều tra. Nếu so hai bản tại hai thời điểm khác nhau, một chênh lệch bình thường do dữ liệu mới tới trễ có thể bị hiểu nhầm thành corruption.

| Đối tượng | Phép kiểm tra hữu ích | Điều cần giữ cố định |
| --- | --- | --- |
| Một request nghiệp vụ | So ID với số effect và result đã commit | Khóa, thời hạn lưu và phạm vi tenant phải giống nhau |
| Số dư hoặc materialized view | Dựng lại từ ledger/source rồi so tổng hoặc từng key | Cùng snapshot/log watermark; xác định bản nào là nguồn chuẩn |
| Replica | So version, row count hoặc hash của các đoạn dữ liệu đã chuẩn hóa | Cùng schema và cùng replication position |
| Backup | So file/checksum/manifest, sau đó restore và kiểm tra dữ liệu sử dụng được | Môi trường restore, version và WAL cần có |

Checksum giúp phát hiện nhiều loại thay đổi byte; checksum đúng không có nghĩa giá trị nghiệp vụ đúng. Một dòng `balance = 970` có thể có checksum hoàn toàn hợp lệ dù logic trước đó ghi nhầm 960. Hash theo từng chunk giúp khoanh vùng phần dữ liệu khác nhau; cây Merkle có thể so sánh các phần có cấu trúc, nhưng cũng chỉ chỉ ra khác biệt so với dữ liệu đối chiếu, không tự nói bản nào là đúng.

Đối chiếu càng độc lập với đường ghi càng có giá trị. Nếu bảng “kỳ vọng” được tính lại bằng chính hàm đang có bug, hai phía có thể khớp và cùng sai. Hãy ghi rõ nguồn chuẩn, phiên bản schema, phạm vi thời gian, watermark và quy tắc chuẩn hóa trước khi so sánh. Nếu một view được dựng từ log, cần giữ đủ lịch sử hoặc một snapshot đáng tin cậy để dựng lại; nếu không, không thể tự suy ra phần đã mất.

## Stale khác với corrupt

Một replica hoặc view có thể **stale**: nội dung đúng theo dữ liệu đã nhận đến position `L`, nhưng còn thiếu thay đổi mới hơn. Nếu log vẫn đầy đủ và replica tiếp tục bắt kịp, chờ hoặc replay có thể khắc phục.

Dữ liệu **corrupt/sai lệch** khi nó mất, trùng, mâu thuẫn hoặc chứa kết quả tính sai — kể cả khi bản ghi mới nhất đã được áp dụng. Chờ thêm không tự sửa được một giá trị logic sai. Cần phát hiện bằng invariant/reconciliation, tìm nguồn chuẩn, rồi replay, rebuild, restore hoặc sửa có kiểm soát. Bài [Mô hình consistency và tính đúng thời điểm](/vi/notes/database/distributed-consistency-models/) giải thích thêm khác biệt giữa độ mới và tính nhất quán.

## Công cụ engine có phạm vi cụ thể

Trên PostgreSQL 18, `pg_amcheck` gọi các phép kiểm tra của `amcheck` cho một số quan hệ và B-tree index. Nó kiểm tra các invariant cấu trúc được chọn; một lần chạy không báo lỗi **không chứng minh không có corruption**. Một số chế độ kiểm tra mạnh hơn cần lock hoặc tài nguyên bổ sung. Page checksum lại nhắm tới lỗi ở data page khi đọc; nó không xác nhận constraint nghiệp vụ, dữ liệu trong mọi cấu trúc nội bộ hay logic ứng dụng. [Tài liệu `amcheck`](https://www.postgresql.org/docs/18/amcheck.html), [data checksums](https://www.postgresql.org/docs/18/checksums.html)

Với backup PostgreSQL, `pg_verifybackup` đối chiếu các file/checksum với manifest và kiểm tra WAL cần để phục hồi có thể đọc/phân tích được. Tài liệu nói rõ bước này không bao phủ mọi lỗi phục hồi; vẫn cần restore thử và kiểm tra dữ liệu sau restore. [Tài liệu `pg_verifybackup`](https://www.postgresql.org/docs/18/app-pgverifybackup.html)

Trên MySQL 8.4, `CHECK TABLE` hỗ trợ InnoDB nhưng có giới hạn được engine ghi rõ: nó kiểm tra cấu trúc trang/index theo một số quy tắc, không theo key pointer tới clustered record hay đường BLOB; trên bảng lớn nó có thể chặn thread khác, và khi gặp trang hỏng có thể khiến server thoát. Vì vậy hãy đọc đúng ghi chú theo engine và kế hoạch vận hành trước khi chạy; không xem một kết quả `OK` là chứng nhận tính đúng nghiệp vụ hay toàn bộ file. [Tài liệu MySQL 8.4 `CHECK TABLE`](https://dev.mysql.com/doc/refman/8.4/en/check-table.html)

Các phép kiểm tra engine và audit nghiệp vụ bổ sung cho nhau: phép thứ nhất tìm một số lỗi cấu trúc ở lớp lưu trữ/index; phép thứ hai hỏi dữ liệu có còn thỏa quy tắc mà người dùng quan tâm hay không. Không phép nào thay được restore thử một backup.

## Xây một quy trình kiểm chứng có thể làm lại

1. Viết invariant dưới dạng có thể tính hoặc kiểm tra; tách safety khỏi liveness và ghi giả định lỗi.
2. Chọn test khớp với rủi ro: boundary unit test, history đồng thời, randomized sequence, model nhỏ, crash/retry hoặc restore.
3. Lưu seed, lịch sử thao tác, phiên bản code/schema, cấu hình và loại lỗi đã tiêm để có thể tái hiện.
4. Chọn phép audit định kỳ cho constraint logic, dữ liệu dẫn xuất, replica và backup; đo chi phí đọc/lock để không làm quá tải hệ thống đang kiểm tra.
5. Khi phát hiện chênh lệch, lưu bằng chứng trước khi repair; xác định nguồn chuẩn, watermark, nguyên nhân và phạm vi ảnh hưởng.
6. Sau repair/rebuild/restore, chạy lại đúng phép kiểm tra đã phát hiện lỗi và một phép kiểm tra độc lập khác. Ghi lại cách ngăn tái diễn.

Một kết quả “pass” cần nói rõ **đã kiểm tra cái gì, dưới assumptions nào, trong phạm vi nào và chưa kiểm tra gì**. Cách nói đó hữu ích hơn nhãn chung “database healthy”.

## Tự kiểm tra

Một báo cáo từ replica chậm 12 phút nhưng khớp hoàn toàn với log đến position `L` của nó. Một báo cáo khác đã áp dụng tới cùng `L` nhưng tổng số dư lệch 40 so với ledger tại cùng snapshot. Tình huống nào có thể chờ bắt kịp, tình huống nào cần điều tra integrity?

**Lời giải:** báo cáo đầu là stale nếu log còn đầy đủ và bản ghi khớp với những gì đã nhận; nó có thể hội tụ sau khi đọc thêm log. Báo cáo thứ hai đã so ở cùng watermark mà vẫn lệch nên là sai lệch integrity; chờ thêm không giải thích hay sửa được nó. Ta cần xác nhận nguồn ledger là chuẩn, lưu lại dữ liệu bằng chứng, tìm request/transaction gây chênh lệch rồi replay hoặc dựng lại view một cách có kiểm soát.

Một phép kiểm tra khác: `pg_verifybackup` báo backup khớp manifest. Ta đã chứng minh gì? Chỉ rằng những phần file/checksum/WAL mà công cụ kiểm tra khớp các tiêu chí của nó. Ta chưa chứng minh server sẽ phục hồi mọi dữ liệu đúng ý nghĩa; cần restore thử rồi kiểm tra invariant trên database đã khôi phục.

## Đọc tiếp

- [Mất phản hồi commit: chạy lại có an toàn không?](/vi/notes/database/transaction-retries-and-idempotency/) — gắn request ID với effect nguyên tử để xử lý retry.
- [Giữ, cấp quyền và xóa dữ liệu có chủ đích](/vi/notes/database/database-security-privacy-and-data-lifecycle/) — theo quyền truy cập, log, replica và backup trong vòng đời dữ liệu.
- [Mô hình consistency và tính đúng thời điểm](/vi/notes/database/distributed-consistency-models/) — phân biệt stale read với guarantee consistency.
- [Materialized view và cách cập nhật tăng dần](/vi/notes/database/materialized-views-and-incremental-maintenance/) — dựng, kiểm tra và tái tạo dữ liệu dẫn xuất.
- [Sao lưu và các mục tiêu khôi phục database](/vi/notes/database/database-backups-and-recovery-objectives/) — chọn backup theo RPO/RTO và kiểm tra khả năng phục hồi.

**Nguồn sách:** *Designing Data-Intensive Applications*, ấn bản 2, Chương 9, “Formal Methods and Randomized Testing” (PDF tr. 408–411); Chương 13, “Aiming for Correctness” (PDF tr. 585–602) và phần summary về correctness/data checks (PDF tr. 603–604). Nội dung ngoài phạm vi database — như thiết kế broker, framework xử lý stream và kiến trúc workflow ứng dụng — không được đưa vào bài.

Chương 13, “Enforcing Constraints” và “Timeliness and Integrity,” PDF pp.590–598: uniqueness trong hệ phân tán, nhu cầu phân xử/coordination và trường hợp business rule có thể được kiểm tra trễ nếu invariant cho phép.

---
title: "Giữ, cấp quyền và xóa dữ liệu có chủ đích"
category: "Database"
tags: ["database", "security", "privacy", "retention", "encryption"]
description: "Thiết kế quyền truy cập, mã hóa, log và thời hạn lưu dữ liệu; theo một yêu cầu xóa qua bảng gốc, index, replica, view, log và backup."
updated: 2026-10-27
translationKey: "database/database-security-privacy-and-data-lifecycle"
---

Một người muốn xóa email khỏi hồ sơ của họ. Ứng dụng xóa trường đó trong bảng chính, nhưng email vẫn xuất hiện ở bản sao đọc, bảng tìm kiếm đã tổng hợp, log truy vấn và một backup cũ. Câu lệnh `DELETE` chạy thành công — nhưng dữ liệu đã đi qua nhiều lớp, và mỗi lớp có một vòng đời riêng.

Muốn bảo vệ dữ liệu, ta phải biết ai có thể đọc hoặc sửa từng phần, dữ liệu được bảo vệ khi nào, nó còn xuất hiện ở đâu sau khi xóa, và backup được phục hồi ra sao. Phần này học nguyên tắc thiết kế trong phạm vi database; nó không diễn giải luật hay quy định.

## Bắt đầu từ người đọc và phạm vi họ cần

**Least privilege** nghĩa là một vai trò chỉ nhận quyền cần cho công việc cụ thể của nó. Thay vì cấp một user chung quyền quản trị cho ứng dụng, hãy tách các vai trò theo nhiệm vụ:

| Vai trò | Quyền cần cho ví dụ này | Không cần mặc định |
| --- | --- | --- |
| Ứng dụng phục vụ request | Đọc/cập nhật đúng các bảng và cột phục vụ request | Tạo bảng, cấp quyền, đọc mọi schema |
| Báo cáo | Đọc view hoặc tập dữ liệu đã giới hạn | Sửa hồ sơ nguồn, đọc cột nhạy cảm không dùng |
| Migration | Thay đổi schema trong lúc triển khai có kiểm soát | Dùng làm danh tính kết nối thường ngày |
| Vận hành khẩn cấp | Quyền rộng hơn để chẩn đoán/sửa sự cố khi được phê duyệt | Quyền nằm thường trực trong cấu hình ứng dụng |

Database trước hết xác thực danh tính kết nối, sau đó kiểm tra quyền đối với thao tác trên object. Role và `GRANT` giới hạn những thao tác đó; row-level security (RLS) có thể thêm bộ lọc theo hàng khi ứng dụng cần cô lập người dùng hoặc tenant. RLS không thay thế quyền object, và role đặc quyền hoặc chủ sở hữu object có thể có khả năng vượt qua các giới hạn thông thường. Phải kiểm tra cả đường kết nối, role membership, quyền trên bảng/view/function và quyền đặc biệt.

**Trust boundary** là nơi giả định về người có thể đọc dữ liệu thay đổi: process ứng dụng, máy database, DBA, nền tảng log, người vận hành backup và môi trường restore đều là các miền truy cập khác nhau. Quyền trong database không tự bảo vệ file backup đã tải về laptop; TLS không ngăn một role được cấp `SELECT` đọc quá nhiều cột. Viết ra những boundary này giúp chọn đúng biện pháp cho đúng mối đe dọa.

## Mã hóa bảo vệ dữ liệu ở những thời điểm khác nhau

Mã hóa không phải một công tắc duy nhất. Nó bảo vệ các đường dữ liệu khác nhau, và không tự thu hẹp quyền của một người dùng đã được xác thực.

| Lớp | Khi nào có tác dụng? | Không tự giải quyết |
| --- | --- | --- |
| **In transit** — mã hóa đường client–server | Khi query, kết quả, password và thông tin kết nối đi qua mạng | Server giả mạo nếu client không xác minh danh tính certificate; user có quyền vẫn đọc dữ liệu |
| **At rest** — mã hóa volume/file hoặc tablespace | Khi ổ đĩa hay file bị lấy ra và người tấn công không có key | Người có quyền trên máy/DB đang chạy; bản sao hoặc log không nằm trong phạm vi đã mã hóa |
| **Column/client-side encryption** | Khi chỉ một số trường cần giữ dạng ciphertext hoặc máy DB không nên thấy plaintext | Search/order trên dữ liệu mã hóa phức tạp hơn; key và plaintext vẫn cần được bảo vệ ở nơi giải mã |

Mã hóa đường truyền cần cả mã hóa lẫn xác minh đúng server. Trong PostgreSQL 18, `sslmode=verify-full` yêu cầu TLS và kiểm tra hostname trong certificate; tài liệu libpq cảnh báo chế độ mặc định `prefer` có thể rơi về kết nối không mã hóa. MySQL 8.4 cũng phân biệt kết nối chỉ mã hóa với `VERIFY_CA`/`VERIFY_IDENTITY`, và server có thể yêu cầu secure transport. Cú pháp khác nhau theo client, nên phải kiểm tra cấu hình thực tế chứ không chỉ bật TLS ở server.

At-rest encryption bảo vệ dữ liệu khi media rời khỏi môi trường đã mở khóa. PostgreSQL mô tả mã hóa filesystem/block như một lựa chọn ở lớp lưu trữ; khi file system đã mount, hệ điều hành vẫn thấy dữ liệu thường. MySQL InnoDB có tùy chọn mã hóa tablespace dựa vào keyring; phạm vi bảng, redo/undo và cấu hình cần kiểm tra riêng. Key mất có thể làm dữ liệu mã hóa không phục hồi được. Vì thế key management cũng là một phần của backup: giữ key an toàn, kiểm soát quyền dùng key, có kế hoạch rotation và thử restore với đúng key cần thiết.

Column encryption có trade-off khác. Nếu database cần giải mã trường để lọc, so sánh hoặc tạo index, plaintext có thể xuất hiện trong server hoặc log. PostgreSQL ghi rõ các hàm `pgcrypto` chạy trong server, nên dữ liệu và password di chuyển plaintext giữa hàm và client; nếu không tin quản trị viên/máy chủ thì cần cân nhắc mã hóa ở client. Chọn lớp mã hóa theo người mà ta muốn ngăn đọc, không chỉ theo tên tính năng.

## Query, log và audit cũng là dữ liệu nhạy cảm

Một câu SQL có thể chứa email, token, số tài khoản hoặc nội dung khách nhập. Log tổng quát, slow query log, binary log, audit log và bản sao của chúng vì vậy cũng cần kiểm soát truy cập và thời hạn lưu. “Chỉ là log” không làm dữ liệu bớt nhạy cảm.

PostgreSQL cho phép cấu hình statement và bind parameter logging; tài liệu cảnh báo câu lệnh được log có thể chứa dữ liệu nhạy cảm hoặc password dạng rõ. Quyền đọc file log mặc định được giới hạn, và tài liệu khuyên không mở log cho mọi người. MySQL ghi nhận general query log chứa các statement nhận từ client; MySQL 8.4 có xử lý che một số password trong các lệnh tạo/cập nhật user, nhưng không phải mọi câu lệnh đều được viết lại, và cấu hình `--log-raw` bỏ qua việc che đó. Đây là lý do không nên bật log thô rộng hơn nhu cầu điều tra.

Một log hữu ích nên giúp trả lời “ai làm gì, trên object nào, khi nào, kết quả ra sao?” mà không sao chép toàn bộ giá trị nhạy cảm nếu không cần. Có thể dùng request/transaction ID, role, object, loại thao tác, thời điểm và kết quả. Audit trail cần được giới hạn người đọc và có chính sách retention giống một dataset khác; nếu chứa raw PII thì bản thân audit log kéo dài vòng đời của PII.

## Thu thập ít hơn giúp giảm nơi phải bảo vệ

*Designing Data-Intensive Applications* nhấn mạnh data minimization: lưu trường vì có mục đích cụ thể, thay vì giữ mọi thứ với hy vọng sau này sẽ có ích. Mỗi trường nên có câu trả lời cho ba câu hỏi: tính năng nào dùng nó; vai trò nào được đọc; và điều kiện nào khiến ta không cần giữ nữa?

Riêng tư ở đây không có nghĩa là mọi thứ phải được giữ bí mật. Đó còn là quyền quyết định thông tin nào được tiết lộ cho ai và vì mục đích nào. Một người có thể cho nhóm nghiên cứu dùng hồ sơ bệnh án cho một nghiên cứu nhưng không muốn nhà tuyển dụng dùng chính dữ liệu đó để sàng lọc ứng viên. Vì vậy, bảng kiểm kê nên ghi mục đích thu thập và nhóm được phép sử dụng, chứ không chỉ ghi tên trường.

Mục đích có thể thay đổi dù schema không đổi. Chẳng hạn, hệ thống thu lượt nhấp để cải thiện thứ hạng tìm kiếm; sau đó một nhóm khác nối các sự kiện đó với tài khoản người dùng để tạo hồ sơ quảng cáo. Đây là một cách dùng mới của dữ liệu, không chỉ là một câu query khác. Quyền `GRANT` hoặc RLS có thể giới hạn object hay hàng theo danh tính database, nhưng database không tự biết mục đích của người đang yêu cầu dữ liệu. Nếu nhiều chức năng cùng dùng một role ứng dụng, database nhìn thấy cùng một danh tính cho tất cả request. Hãy dùng role, view hoặc bộ lọc theo hàng để thực thi những ranh giới mà engine hỗ trợ; quy tắc mục đích phải được kiểm tra ở service đáng tin cậy và có ngữ cảnh audit nếu cần chứng minh ai đã dùng dữ liệu cho việc gì. RLS cũng không có mặt hoặc hoạt động giống nhau ở mọi engine.

Thu thập ít hơn không thay thế kiểm soát bảo mật, nhưng giảm lượng dữ liệu nhạy cảm phải bảo vệ và lượng có thể bị lộ trong một sự cố. Ví dụ, nếu chỉ cần số liệu tổng hợp để đánh giá chất lượng tìm kiếm, có thể ngừng giữ liên kết tới danh tính người dùng sau khi phép tổng hợp đã hoàn tất — miễn là tính năng không còn cần liên kết đó.

Một bảng kiểm kê thực tế có thể ghi:

| Dữ liệu | Mục đích | Nơi bản sao xuất hiện | Thời điểm xem xét/xóa |
| --- | --- | --- | --- |
| `customer.email` | Gửi thông báo theo yêu cầu người dùng | Bảng chính, index email, replica, log lỗi, backup | Khi tài khoản đóng hoặc mục đích không còn — theo chính sách đã chọn |
| `request_id` | Khử retry trùng | Bảng request, index, WAL/binlog, backup | Sau khi hết thời hạn retry/replay đã công bố |
| `search_click` | Cải thiện thứ hạng kết quả | Sự kiện click; chỉ nối với tài khoản khi tính năng cần | Khi đã tạo đủ số liệu tổng hợp cho mục đích này — theo thời hạn đã định |
| Audit event | Điều tra truy cập | Bảng audit và bản lưu log | Theo thời hạn kiểm tra sự cố; tránh lưu payload không cần thiết |

Thời hạn của dữ liệu nguồn không tự trở thành thời hạn của mọi bản sao. Nếu email được xóa khỏi bảng chính hôm nay nhưng backup giữ 30 ngày, đó là hai mốc khác nhau cần ghi rõ trong quy trình. Cần cân bằng nhu cầu vận hành/khôi phục với việc không lưu vô hạn; bài [Sao lưu và các mục tiêu khôi phục database](/vi/notes/database/database-backups-and-recovery-objectives/) giải thích cách backup và RPO/RTO ảnh hưởng thời gian phục hồi.

## Theo một yêu cầu xóa qua các lớp

Giả sử `customer_id = 42` cần xóa email. Ta bắt đầu bằng inventory: xác định bảng nguồn, foreign key, index, replica, view lưu sẵn, log và backup nào có thể giữ giá trị đó. Nếu không biết các bản sao, ta không thể chứng minh quy trình xóa đã chạy hết.

~~~mermaid
flowchart TD
    R[Yêu cầu xóa customer 42] --> P[Bảng nguồn trên primary]
    P --> I[Index do engine duy trì]
    P --> W[WAL / redo / binlog]
    W --> Q[Replica và bản copy khôi phục]
    P --> V[Materialized view / dữ liệu dẫn xuất]
    R --> L[Log và audit]
    W --> B[Backup và point-in-time recovery]
    V --> C[Kiểm tra lại sau refresh / restore]
    Q --> C
    L --> C
    B --> C
~~~

| Lớp | Điều cần làm | Dấu hiệu để kiểm tra |
| --- | --- | --- |
| Bảng nguồn | Xóa hoặc giảm định danh theo đúng chính sách trong transaction; xác định hàng liên quan bằng khóa ổn định | Truy vấn kiểm tra không còn trường cần xóa; ghi lại transaction/position |
| Index | Để engine cập nhật index theo thay đổi của bảng; không sửa file index bằng tay | Query index không còn trả hàng đã xóa; theo dõi cleanup do engine thực hiện |
| Replica | Đợi replica đã áp dụng qua position chứa delete; giữ tombstone/record xóa đủ lâu cho replica offline theo đúng cơ chế | So watermark/position và truy vấn trên từng replica được phục vụ |
| View hoặc bảng dẫn xuất | Refresh/replay/rebuild theo source sau vị trí xóa | So dữ liệu dẫn xuất với nguồn tại cùng watermark |
| WAL, redo, binlog và log audit | Thiết lập retention; giới hạn người đọc; nhận biết chúng có thể còn bản ghi trước khi xóa | Kiểm tra mốc hết hạn và nơi log được sao lưu |
| Backup/PITR | Bản cũ còn dữ liệu cho tới khi hết retention; restore có thể đưa hàng trở lại | Restore thử rồi áp lại các delete cần thiết trước khi mở dữ liệu cho người dùng |

Trong PostgreSQL, `DELETE` tạo tuple đã xóa về mặt logic; phiên bản tuple có thể còn tới khi `VACUUM` dọn. `VACUUM` thường làm chỗ trống dùng lại được trong cùng bảng chứ không nhất thiết trả ngay về filesystem. Điều đó tốt cho quản lý storage, nhưng cho thấy một câu `DELETE` không đồng nghĩa ghi đè mọi byte trên thiết bị. Các engine khác có cách purge và reclaim riêng.

Xóa khỏi primary cũng không có nghĩa backup cũ bị sửa tại chỗ. Backup và WAL/binlog phải được giữ theo mục tiêu khôi phục; vì thế một quy trình restore cần biết các delete nào đã xảy ra sau điểm backup và áp dụng chúng trước khi cho phép query. Nếu replica vắng mặt quá lâu, retention của deletion marker và replication log phải đủ để nó không mang dữ liệu cũ quay lại sau repair. Đây là một phần của thiết kế restore, không phải việc mà `DELETE` đơn lẻ có thể hứa.

“Cryptographic erasure” đôi khi được nêu như cách xóa key thay vì ghi đè từng byte. Cách đó chỉ có ý nghĩa nếu tất cả bản sao nhạy cảm thật sự được mã hóa bằng key riêng tương ứng, mọi key copy/backup được kiểm soát và không còn plaintext ở log, cache hay export. Nếu các giả định này chưa được chứng minh, đừng xem việc xóa key là bằng chứng dữ liệu đã biến mất.

## Quyền truy cập cần được rà lại theo thời gian

Role matrix không chỉ là sơ đồ lúc hệ thống mới chạy. Quyền thay đổi khi nhóm mới tạo, job cũ bị bỏ, schema mới được thêm, hoặc một người có quyền tạm thời để điều tra.

Một lượt rà quyền có thể hỏi:

1. Danh tính nào kết nối trực tiếp và danh tính nào được dùng chung? Có thể quy hành động về actor cụ thể không?
2. App, report, migration và backup mỗi role cần thao tác/object nào? Có quyền nào rộng hơn công việc thực tế?
3. Ai có thể đọc PII qua bảng, view, function, log, export hoặc backup — không chỉ qua màn hình chính?
4. Ai có thể cấp quyền, đổi role membership, dùng key hoặc xóa audit evidence?
5. Khi quyền tạm hết hạn hoặc nhân sự rời đi, có thu hồi được credential, session và bản sao key/log không?

RLS hữu ích khi hai user có cùng bảng nhưng chỉ được thấy các hàng khác nhau. Dù vậy, policy phải được kiểm tra dưới đúng role ứng dụng; query được chạy bởi owner hoặc role đặc quyền có thể không chịu cùng giới hạn. Đừng dùng RLS như lời đảm bảo chung nếu chưa kiểm tra các ngoại lệ trong engine.

## Tự kiểm tra

Email của customer 42 đã biến mất khỏi primary và màn hình chính. Replica vẫn còn chậm 5 phút, materialized view được refresh mỗi giờ, và backup PITR giữ 14 ngày. Ta đã chứng minh email bị xóa hoàn toàn chưa? Cần kiểm tra thêm những đâu?

**Lời giải:** chưa. Primary chỉ chứng minh trạng thái ở một bản và một thời điểm. Cần chờ replica vượt qua log position chứa delete; refresh/rebuild view rồi so ở cùng watermark; biết log/backup có thể giữ bản cũ đến khi retention hết; và thử restore để chắc quy trình áp lại delete trước khi phục vụ dữ liệu. Cũng phải kiểm tra audit/log có chứa email thô hay không và ai được quyền đọc chúng. Nếu chính sách cho phép dữ liệu còn trong backup trong một thời hạn, hãy nêu đúng thời hạn và điều kiện restore thay vì gọi đó là “đã xóa khỏi mọi nơi”.

Một câu hỏi khác: bật TLS là đã mã hóa dữ liệu ở mọi nơi chưa? Không. TLS bảo vệ đường truyền khi cấu hình đúng; at-rest, role permissions, key management, logs và backups là các lớp riêng.

## Đọc tiếp

- [Làm sao biết dữ liệu và các bảo đảm vẫn đúng?](/vi/notes/database/database-correctness-testing-and-audits/) — dùng invariant, reconciliation và restore test để kiểm tra kết quả.
- [Sao lưu và các mục tiêu khôi phục database](/vi/notes/database/database-backups-and-recovery-objectives/) — giữ bản backup và log theo mục tiêu khôi phục.
- [Restore và point-in-time recovery](/vi/notes/database/database-restore-and-point-in-time-recovery/) — hiểu cách phục hồi có thể đưa dữ liệu cũ trở lại.
- [Materialized view và cách cập nhật tăng dần](/vi/notes/database/materialized-views-and-incremental-maintenance/) — cập nhật hoặc dựng lại dữ liệu dẫn xuất.
- [Replication, consistency và anti-entropy](/vi/notes/database/replication-consistency-and-anti-entropy/) — theo dõi replica và bản ghi xóa khi node bị trễ.
- [Thiết kế một database và giải thích từng quyết định](/vi/notes/database/database-design-case-study/) — xem quyền, log, retention và khôi phục trong một thiết kế xuyên suốt.

**Nguồn sách:** *Designing Data-Intensive Applications*, ấn bản 2, Chương 1, “Data Systems, Law, and Society” (PDF tr. 48–49) cho rủi ro lưu trữ và nguyên tắc giảm thiểu dữ liệu; Chương 14: các đoạn liên quan database trong “Privacy and Tracking” (PDF tr. 613), “Privacy and Use of Data” (tr. 616–617), nguyên tắc giảm thiểu dữ liệu trong “Legislation and Self-Regulation” (tr. 620; không diễn giải quy định), và phần tổng kết (tr. 621–622). Các phần về predictive analytics, discrimination, surveillance, social power và phân tích luật không được chuyển thành nội dung database.

**Tài liệu triển khai:** PostgreSQL 18 về [roles](https://www.postgresql.org/docs/18/user-manag.html), [privileges](https://www.postgresql.org/docs/18/ddl-priv.html), [row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [encryption](https://www.postgresql.org/docs/18/encryption-options.html), [TLS](https://www.postgresql.org/docs/18/libpq-ssl.html), [logging](https://www.postgresql.org/docs/18/runtime-config-logging.html) và [`VACUUM`](https://www.postgresql.org/docs/18/sql-vacuum.html); MySQL 8.4 về [access control](https://dev.mysql.com/doc/refman/8.4/en/access-control.html), [TLS connections](https://dev.mysql.com/doc/refman/8.4/en/using-encrypted-connections.html), [InnoDB at-rest encryption](https://dev.mysql.com/doc/refman/8.4/en/innodb-data-encryption.html), [server logs](https://dev.mysql.com/doc/refman/8.4/en/server-logs.html), [password logging](https://dev.mysql.com/doc/refman/8.4/en/password-logging.html) và [binary log retention](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html).

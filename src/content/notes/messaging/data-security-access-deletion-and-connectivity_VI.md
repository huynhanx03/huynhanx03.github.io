---
title: "Bảo vệ dữ liệu từ quyền truy cập đến xóa bỏ"
category: "Messaging"
tags: ["data-engineering", "privacy", "access-control", "encryption", "secrets"]
description: "Theo dấu dữ liệu nhạy cảm qua bảng, topic, bản sao và backup; hiểu cách phân quyền, mã hóa, xóa và kết nối pipeline an toàn."
updated: 2026-11-24
translationKey: "messaging/data-security-access-deletion-and-connectivity"
---

Một người dùng yêu cầu xóa tài khoản. Dòng hồ sơ trong bảng chính biến mất, nhưng email ấy vẫn có thể nằm trong raw event, bảng phân tích, topic, log, bản sao dùng để chạy dashboard và backup. Ta chưa thể kết luận dữ liệu đã được xóa chỉ bằng cách nhìn vào một bảng.

Chương 7 của *Data Engineering Design Patterns* xem bảo mật dữ liệu qua bốn câu hỏi thực tế: làm sao giới hạn ai được đọc; làm sao giảm khả năng dữ liệu bị lộ; làm sao xử lý yêu cầu xóa; và làm sao cho job kết nối tới dịch vụ mà không nhúng bí mật vào mã nguồn. Chương 14 của *Designing Data-Intensive Applications* bổ sung lý do cần quan tâm: dữ liệu về một người có thể ảnh hưởng đến quyền riêng tư và cơ hội của họ. Quyền riêng tư không chỉ là giữ bí mật; đó còn là khả năng của mỗi người quyết định thông tin nào được chia sẻ với ai. Chỉ thu thập và lưu những gì có mục đích rõ ràng sẽ giảm số bản sao có thể bị lộ hoặc sử dụng sai.

Các kỹ thuật trong bài hỗ trợ việc thiết kế hệ thống. Chúng không tự xác định một yêu cầu pháp lý có được áp dụng hay có ngoại lệ nào; điều đó phụ thuộc luật và hoàn cảnh xử lý. Với hệ thống, điều cần làm là biết dữ liệu đang ở đâu, ai đang dùng nó, và khi có thay đổi thì những bản sao nào phải được cập nhật.

## Một lần xóa phải đi qua cả dòng dữ liệu

Hãy theo dõi người dùng **u-42**. Khi họ mở trang, hệ thống ghi một sự kiện gồm **user_id**, thời điểm và hành động. Job tạo bảng lượt truy cập, job khác tổng hợp số liệu theo tuần, còn một dịch vụ cá nhân hóa dùng hồ sơ người dùng để đề xuất nội dung. Những dữ liệu này có thể nằm ở nhiều nơi:

| Bản sao | Vì sao nó tồn tại | Điều cần xác định khi xóa |
| --- | --- | --- |
| Bảng hồ sơ | Phục vụ đăng nhập và quản lý tài khoản | Có xóa hoặc vô hiệu hóa định danh chính không? |
| Raw event và topic | Giữ lịch sử đầu vào để xử lý lại | Còn bản ghi nào nhận diện được người dùng không? |
| Bảng dẫn xuất và dashboard | Phục vụ truy vấn và phân tích | Có cần cập nhật, tái tạo hoặc xóa hàng tương ứng không? |
| Log, trace, cache | Hỗ trợ vận hành hoặc tăng tốc | Có ghi email, payload hoặc thông tin định danh không? |
| Snapshot và backup | Phục hồi lỗi hoặc thảm họa | Lịch hết hạn, quyền truy cập và khả năng khôi phục là gì? |

Đây là lúc **lineage** và danh mục dữ liệu trở thành một phần của quy trình xóa: quan hệ “bảng nào được tạo từ topic nào” giúp ta tìm các bản sao phát sinh sau đó. Một danh sách tên bảng viết tay nhanh chóng lạc hậu khi pipeline mới được thêm vào hoặc dữ liệu được sao chép sang hệ thống khác.

Luật cũng không đồng nghĩa với một lệnh xóa duy nhất. Chẳng hạn, GDPR nêu các nguyên tắc giới hạn mục đích, giảm dữ liệu xuống mức cần thiết và giới hạn thời gian lưu; quyền xóa có các căn cứ áp dụng và ngoại lệ cụ thể. Vì vậy, quy trình kỹ thuật cần nhận kết quả phân loại từ người có trách nhiệm về chính sách, rồi thực hiện đúng quyết định đó. Thiết kế dữ liệu tối giản từ đầu giúp cả việc truy cập lẫn xóa dễ kiểm soát hơn.

## Tách dữ liệu nhạy cảm để giảm phạm vi xóa

Giả sử mỗi sự kiện lượt truy cập đều lưu cả **visit_id**, thời gian, trang đã mở, email, ngày sinh và địa chỉ. Nếu người dùng yêu cầu xóa dữ liệu cá nhân, pipeline phải tìm và xử lý thông tin ấy trong rất nhiều hàng.

**Vertical Partitioner** chia các cột của cùng một bản ghi thành những phần lưu ở các nơi khác nhau. Ta chọn nhóm thuộc tính cần được bảo vệ riêng, rồi giữ một khóa chung để ghép lại khi có quyền và nhu cầu phù hợp. Ví dụ:

| Kho sự kiện | Kho hồ sơ riêng |
| --- | --- |
| **visit_id**, thời gian, trang, **user_id** | **user_id**, email, ngày sinh, địa chỉ |
| Nhiều hàng cho một người | Một hàng mới nhất cho mỗi người |

Khóa **user_id** cho phép nối hai phần khi một consumer được phép cần xem dữ liệu đã kết hợp. Ở bước ingestion, job chiếu các cột cần thiết ra từng đầu ra: một luồng ghi sự kiện, luồng kia ghi thông tin hồ sơ. Chương sách minh họa cách dùng Spark **foreachBatch** để tạo hai Kafka topic: topic lượt truy cập đã bỏ thông tin hồ sơ và topic **user_context** giữ thuộc tính người dùng, dùng **user_id** làm key. Batch được giữ tạm trong lúc ghi ra nhiều nơi để tránh tính lại, rồi giải phóng sau khi ghi xong; sau đó có thể chuyển topic hồ sơ thành bảng Delta và dùng **MERGE** để khử trùng lặp theo key. Nếu cần chọn bản ghi mới nhất, quy tắc phải dựa trên thời gian hoặc version rõ ràng; chỉ gọi một thao tác khử trùng lặp không tự định nghĩa bản nào là mới nhất. Theo tài liệu Spark, **foreachBatch** mặc định chỉ đảm bảo ghi ít nhất một lần; có thể dùng batch ID để làm đầu ra idempotent. Nhiều lần ghi trong cùng callback cũng là các thao tác riêng, nên cần tính đến retry và trường hợp một đầu ra ghi xong còn đầu kia lỗi. Việc tách cột này khác với **horizontal partitioning**, vốn chia các hàng thành những nhóm; hai cách có thể kết hợp, ví dụ mỗi kho dọc lại được chia theo ngày.

Khi thông tin nhận diện chỉ xuất hiện trong kho hồ sơ thay vì lặp lại ở hàng triệu sự kiện, phạm vi cần tìm và xử lý khi xóa có thể nhỏ hơn, nhờ đó giảm lượng dữ liệu phải quét và chi phí xử lý. Hai kho cũng có thể có chính sách truy cập và thời hạn lưu riêng. Đây là lợi ích về phạm vi và công sức xử lý; nó không xóa các bản sao đã được tạo ở nguồn hay ở hệ thống khác.

Lợi ích này phụ thuộc vào cách chọn khóa nối. Nếu khóa ổn định vẫn có thể kết hợp với dữ liệu khác để nhận ra một người, phần sự kiện còn lại chưa chắc đã vô danh. Bảng hồ sơ phải được bảo vệ; không thể coi **user_id** là vô hại chỉ vì nó không phải email. Các consumer cũng cần biết cách truy vấn dữ liệu đã tách, có thể qua view, catalog hoặc lớp phục vụ dữ liệu.

Đổi lại, thao tác đọc cần ghép hai phần; nếu chúng nằm ở các kho khác nhau, truy vấn còn phải truyền dữ liệu qua network. View, catalog, tài liệu và lineage giúp consumer tìm đúng quan hệ giữa các phần, nhưng không làm mất chi phí join hay tự cấp quyền truy cập. Figure 7-2 cho thấy một lựa chọn polyglot: writer của kho quan hệ nhận cả dữ liệu cá nhân bất biến lẫn dữ liệu thay đổi, còn writer của search engine chỉ nhận phần dữ liệu thay đổi để phục vụ truy vấn tìm kiếm. Cách này tối ưu từng đầu ra theo nhu cầu consumer, nhưng mỗi kho có writer, quy tắc truy cập và đường xóa riêng. Nếu raw data còn được giữ trước bước tách, pattern này chưa xử lý bản raw đó; cần xác định retention và đường xóa riêng. Giảm thời hạn giữ raw có thể thu hẹp lượng dữ liệu phải xử lý khi xóa, nhưng cũng làm mất một phần dữ liệu cũ để backfill. Vì thế, vertical partitioner hữu ích khi lợi ích về quyền, lưu trữ và phạm vi xóa đáng với chi phí join, vận hành nhiều đầu ra và migration.

## Tạo bản mới trong staging trước khi công khai

**In-Place Overwriter** là lựa chọn cho một hệ thống cũ đã có dữ liệu lớn nhưng chưa có cách quản lý/xóa thông tin cá nhân, khi việc chuyển sang thiết kế mới không khả thi vì thiếu thời gian hoặc tài nguyên. Nếu storage hỗ trợ thao tác xóa bản ghi, job có thể dùng **DELETE** với điều kiện xác định đúng đối tượng. Với file JSON hoặc CSV thô không có thao tác xóa theo hàng, job phải đọc toàn bộ dataset, lọc bản ghi cần bỏ rồi ghi lại phần còn lại; đây là công việc tốn compute. Việc viết lại từng file một cũng có thể tốn thời gian và tài nguyên hơn so với tạo một bản kết quả mới.

Chi phí này không chỉ là thời gian chạy. Đọc rồi ghi lại nhiều dữ liệu tạo I/O lớn; trong lúc xây bản mới, dung lượng dùng có thể gần gấp đôi vì bản cũ và staging cùng tồn tại. Nếu dữ liệu nằm trong Parquet, thống kê theo data block/row group có thể giúp query engine bỏ qua khối chắc chắn không chứa hàng cần xóa. Đây là cơ hội giảm lượng đọc, không phải bảo đảm rằng job không cần quét phần lớn dataset. Sách đối chiếu 2.000 bản ghi của một người: Vertical Partitioner có thể chỉ cần xử lý một hàng hồ sơ, còn In-Place Overwriter phải xử lý cả 2.000 bản ghi. Gom nhiều yêu cầu xóa vào một pipeline có thể tránh quét lại cùng dữ liệu cho từng yêu cầu.

Ghi thẳng vào đường dẫn đang phục vụ consumer rất rủi ro. Job phân tán có thể dừng giữa chừng hoặc bị retry; khi đó, consumer có thể đọc một bộ file chỉ được ghi một phần. Thay vào đó, **In-Place Overwriter** tạo kết quả mới ở một vùng staging riêng, chỉ công bố sau khi kết quả đã hoàn tất:

Ví dụ sách dùng Spark đọc mỗi dòng JSON như văn bản gốc, chỉ phân tích trường `user_id` để lọc, rồi giữ nguyên văn bản ban đầu cho những dòng còn lại. Như vậy job chỉ giải mã trường cần cho điều kiện xóa và không vô tình tái tạo hay làm biến dạng các trường JSON khác. Staging giữ kết quả riêng tư; bước đưa kết quả ra vùng public phải chọn thao tác phù hợp với storage thực tế.

| Trạng thái | Vùng public | Vùng staging |
| --- | --- | --- |
| Trước khi chạy | Dataset cũ, đang được đọc | Rỗng |
| Job đang lọc | Dataset cũ vẫn nguyên | Dataset mới đang được ghi |
| Đã kiểm tra đầu ra | Dataset cũ vẫn phục vụ | Dataset mới đầy đủ |
| Đã promotion | Dataset mới được công bố | Có thể dọn vùng staging |

Staging giữ đầu ra chưa hoàn chỉnh khỏi consumer. Figure 7-3 tóm tắt luồng: dataset public → job xóa → staging riêng → job promotion → dataset public mới. Chỉ sau khi job xóa thành công mới chạy bước **promotion** để thay dataset public; nếu job lọc bị retry hoặc dừng, consumer vẫn đọc bản cũ thay vì dữ liệu nửa vời. Promotion vẫn có thể lỗi, nên staging cần giữ bản đã tính xong để thử công bố lại. Đây là ranh giới xuất bản, nhưng không tự làm thao tác promotion nguyên tử. Sách lưu ý “đổi tên” trên object store thường là copy rồi remove, không có cùng ngữ nghĩa giao dịch với filesystem cục bộ; lỗi giữa chừng thậm chí có thể để lại trạng thái public trống nhưng vẫn hợp lệ theo API storage. Vì vậy, sau promotion cần kiểm tra nội dung và trạng thái public, rồi có cách khôi phục rõ ràng. Hãy dùng khả năng commit của table format hoặc cơ chế promotion phù hợp với storage cụ thể, đồng thời thiết kế job có thể chạy lại an toàn.

Một lần ghi thành công còn cần được xác nhận trước khi dọn bản cũ. Ngược lại, giữ lại bản cũ vô thời hạn để “có thể rollback” lại xung đột với mục tiêu xóa. Chú thích cuối sách nêu S3, Azure Storage và GCS làm ví dụ về object store có hỗ trợ versioning; khả năng và cách cấu hình vẫn cần được xác nhận với dịch vụ đang dùng. Versioning giúp phục hồi sau lỗi, nhưng có thể giữ lại phiên bản cũ chứa dữ liệu đã xóa; chính sách backup, versioning và khôi phục phải nói rõ khi nào phiên bản đó hết hạn và ai được phục hồi nó. Nếu khôi phục snapshot cũ, quy trình phải áp dụng lại các yêu cầu xóa còn hiệu lực.

Staging cũng không tự giữ được dữ liệu nguồn để sửa một job xóa sai. Sau khi bản public cũ bị thay thế, nếu phát hiện logic lọc có lỗi thì có thể không còn dataset ban đầu để chạy lại. Sách gợi ý dùng **Proxy pattern** hoặc versioning ở tầng hạ tầng để giảm rủi ro này. Dù chọn cách nào, phiên bản cũ vẫn là một bản sao chứa dữ liệu cần xóa: phải giới hạn người có thể phục hồi, đặt thời điểm hết hạn và chạy lại các yêu cầu xóa sau mỗi lần khôi phục. Thời hạn lưu ngắn hơn thời gian xử lý yêu cầu xóa có thể được cân nhắc như một chiến lược hết hạn tự nhiên, nhưng sách yêu cầu chủ sở hữu chính sách và bộ phận pháp lý xác nhận trước khi coi đó là phương án cuối cùng.

## Xóa logic, xóa file và xóa bản sao là ba thời điểm

Một lệnh xóa có thể làm hàng biến mất khỏi truy vấn hiện tại nhưng chưa ghi đè byte cũ trên đĩa. Muốn đánh giá điều gì đã được xóa, ta phải biết storage lưu lịch sử như thế nào.

Ở Delta Lake, lệnh **DELETE** tạo một trạng thái bảng mới; các file cũ có thể còn tồn tại để phục vụ time travel. **VACUUM** mới dọn file không còn được bảng dùng sau retention period. Tài liệu Delta hiện hành nói **VACUUM** không tự chạy, mặc định chỉ xét các file cũ hơn bảy ngày, và sau khi dọn thì khả năng time travel về phiên bản cần các file đó sẽ mất. Nếu bật **deletion vectors**, Delta có thể ghi nhận những hàng bị xóa trong metadata riêng thay vì viết lại cả Parquet file ngay lập tức. Consumer phải áp dụng các dấu xóa khi đọc; một cách ghi nặng hơn là viết lại file chỉ còn hàng được giữ để consumer đọc trực tiếp. Để xóa vật lý, cần purge các file chứa dấu xóa rồi mới **VACUUM** các file cũ sau thời hạn lưu. Tài liệu hiện hành lưu ý **MERGE** hay **OPTIMIZE** không nhất thiết purge hết mọi thay đổi trong deletion vectors; thao tác purge tường minh mới xác định các file cần viết lại.

Ở Kafka, **tombstone** là một record có key cần xóa và giá trị **null**, tức không có payload. Nó báo cho các consumer và quá trình log compaction rằng trạng thái cuối của key này là đã bị xóa. Cleaner chạy nền; tombstone cũng được giữ trong một khoảng thời gian rồi có thể bị dọn. Tài liệu Kafka 4.4 mô tả **delete.retention.ms** là giới hạn thời gian consumer cần để đọc tới đầu log nếu muốn chắc chắn thấy marker xóa. Consumer tụt lại lâu hơn có thể bỏ lỡ marker này.

Trong biến thể **In-Place Overwriter** cho Kafka, job đọc record, tìm những key thuộc đối tượng cần xóa rồi ghi tombstone với đúng key đó. Cách này chỉ phù hợp khi record có key và topic bật compaction; nếu không, marker không có cơ chế compact để loại giá trị cũ khỏi trạng thái topic.

Compaction giữ giá trị mới nhất cho mỗi key trong từng partition, không giữ toàn bộ lịch sử mọi sự kiện. Vì vậy, tombstone phù hợp với topic **user_context** chỉ có một trạng thái hiện hành cho mỗi **user_id**. Trong ví dụ của sách, nếu topic lượt truy cập có nhiều event chung một **visit_id** rồi bật compaction, consumer cuối cùng chỉ còn thấy lượt truy cập mới nhất cho key đó. Nếu dùng **user_id** làm key cho event log, mọi event của người ấy có thể bị rút xuống một trạng thái duy nhất. Chỉ dùng topic compacted như kho trạng thái khi đó đúng là ý nghĩa mong muốn; event log cần lịch sử phải chọn key và chính sách retention khác. Compaction cũng chạy nền, nên tombstone không có nghĩa byte dữ liệu biến mất ngay.

Cuối cùng, dữ liệu còn có thể nằm trong consumer database, search index, cache, log, snapshot hay backup. Xóa tại nguồn không tự phát lệnh xóa đến các bản sao đó. Quy trình cần danh sách nơi nhận, trạng thái hoàn thành, cách retry và thời điểm hết hạn của bản sao không thể cập nhật trực tiếp. Nếu backup được phục hồi, hệ thống cần cách áp dụng lại các yêu cầu xóa sau thời điểm backup.

## Giới hạn quyền ở cột, hàng và resource

**Authentication** trả lời hệ thống đang kết nối với danh tính nào. **Authorization** quyết định danh tính ấy được làm gì trên dữ liệu nào. Đăng nhập thành công không có nghĩa người dùng đó được đọc mọi cột của bảng.

Fine-Grained Accessor for Tables có thể giới hạn quyền theo bảng, cột hoặc hàng:

- Quyền cột chỉ mở một số trường cần thiết. Ví dụ, nhóm phân tích chỉ đọc mã đơn và thời điểm tạo, không đọc email hay địa chỉ.
- Masking giữ cột trong kết quả nhưng thay nội dung nhạy cảm bằng giá trị đã che cho nhóm không được phép.
- Row-level security thêm điều kiện theo người dùng hoặc nhóm để mỗi bên chỉ thấy những hàng thuộc phạm vi của họ.
- Policy tag trong catalog có thể gắn nhãn cột nhạy cảm rồi cấp quyền dựa trên nhãn đó.

Các hệ thống làm điều này theo những cách khác nhau. Sách nêu rằng Redshift và PostgreSQL có thể cấp `SELECT` cho một số cột; BigQuery gắn **policy tag** lên cột rồi cấp vai trò **Fine-Grained Reader** cho tag đó; Databricks Unity Catalog và Snowflake có thể giữ cột trong kết quả nhưng áp dụng hàm **masking** để người không thuộc nhóm được phép chỉ thấy giá trị đã che. Cấp quyền cột và masking không đồng nghĩa: quyền cột có thể làm truy vấn không đọc được trường, còn masking cho phép truy vấn nhìn thấy cột nhưng thay giá trị theo policy. Cú pháp, cách xác định group và phạm vi hiệu lực tùy sản phẩm, nên phải kiểm tra tài liệu đúng hệ thống và phiên bản đang chạy.

Quyền theo hàng thường được thực thi khi query chạy bằng một điều kiện bổ sung. Tên gọi khác nhau: Databricks có **row filter**, Redshift gọi là **Row-Level Security**, còn BigQuery và Snowflake dùng **row access policy**. Nhiều hệ thống chỉ cho policy dựa trên thuộc tính có sẵn trong session kết nối, như username, group hoặc IP. BigQuery có một chi tiết dễ bỏ sót: nếu cùng principal được cấp quyền trong nhiều row access policy, họ thấy phần dữ liệu được cho phép bởi bất kỳ policy nào. Muốn bắt buộc đồng thời nhiều điều kiện, hãy kết hợp chúng bằng `AND` trong filter phù hợp thay vì giả định các policy riêng tự giao nhau.

Trong PostgreSQL, **GRANT SELECT (id, created_at)** minh họa quyền cột, còn row-level security (RLS) dùng policy để giới hạn hàng. Ví dụ 7-10 chỉ cấp quyền đọc các cột `id`, `login` và `registered_datetime` của bảng `users`; nếu `user_a` chạy `SELECT *`, truy vấn bị từ chối vì các cột còn lại chưa được cấp quyền. Bật RLS mà không có policy sẽ từ chối truy cập hàng theo mặc định. Ví dụ 7-11 dùng điều kiện `login = current_user` để policy chỉ trả về hàng khớp với danh tính database của kết nối. Cách này chỉ đại diện đúng người đọc khi kết nối mang identity tương ứng; nếu ứng dụng dùng chung một tài khoản database, `current_user` chỉ nhận diện tài khoản dịch vụ chứ không tự biết người dùng ứng dụng đang đăng nhập. Policy cũng chỉ có thể phân biệt những danh tính và thuộc tính mà truy vấn thực sự cung cấp. Nếu database không có row policy phù hợp, một view có điều kiện có thể là lớp đọc thay thế. Ví dụ của sách dùng điều kiện chủ bài viết để mỗi user chỉ thấy blog của mình, tức có một phiên bản view tương ứng với user. Cách này dễ hiểu nhưng sẽ phát sinh công quản lý khi số user tăng. Điều kiện phải dựa trên identity đáng tin cậy từ session, và quyền của view, chủ sở hữu cùng quyền truy cập bảng nền đều phải được rà soát; nếu consumer vẫn đọc trực tiếp bảng gốc thì view không còn là ranh giới bảo vệ.

Chủ bảng thường bỏ qua RLS; superuser và role có **BYPASSRLS** cũng bỏ qua. **FORCE ROW LEVEL SECURITY** khiến policy áp dụng với chủ bảng trong các truy vấn thông thường, nhưng không biến superuser thành một role bị giới hạn. Vì vậy, cần kiểm tra role chạy ứng dụng, role migration, role backup và quyền kế thừa; một policy nhìn đúng chưa đủ nếu ứng dụng thực tế dùng tài khoản có quyền vượt qua nó.

Sách đưa thêm ví dụ Amazon Redshift: `GRANT SELECT (visit_id, event_time, user_id) ON visits TO user_a;`. Quyền này cho `user_a` đọc ba cột được nêu, trong khi vẫn giữ các hàng cần thiết cho job. Cú pháp và chi tiết quyền phụ thuộc database; đây là ví dụ Redshift, không phải cú pháp SQL áp dụng ở mọi hệ quản trị. Cấp quyền theo cột giới hạn những gì danh tính được truy vấn nhưng không tạo bản sao đã khử dữ liệu. Nếu cần chia sẻ một bản sao vào nơi nhiều người có quyền hơn, hãy biến đổi dữ liệu trước khi ghi; xem [Transformation Replicator](/vi/notes/messaging/data-ingestion-full-incremental-and-readiness/).

Không phải kho nào cũng là relational database. Trong ví dụ DynamoDB, IAM policy dùng điều kiện `dynamodb:LeadingKeys` để giới hạn item theo partition key của người dùng. AWS định nghĩa điều kiện này trên **partition key**, vì vậy nó chỉ cô lập được dữ liệu theo user nếu cách thiết kế key thật sự đặt user vào vị trí đó. Biến `${www.amazon.com:user_id}` trong ví dụ sách phụ thuộc identity provider; đừng sao chép nguyên biến đó nếu ứng dụng xác thực bằng một hệ thống khác.

Bảng nested có thể không hỗ trợ phân quyền tới một trường con như cột độc lập; khi đó có thể cần unnest trường đó rồi đưa ra bảng khác, hoặc tạo một bảng/view vật hóa chỉ chứa dữ liệu nhóm được phép đọc. Policy động cũng thêm công việc vào query và có thể làm tăng latency. Materialized output có thể giảm chi phí đọc lặp lại, nhưng tạo bản sao phải đồng bộ, quản trị cho từng nhóm và đưa vào quy trình xóa dữ liệu.

Với object store, stream hay cloud resource, **Fine-Grained Accessor for Resources** giới hạn hành động theo resource hoặc theo danh tính. **Resource-based policy** gắn quyền trực tiếp lên tài nguyên; ví dụ Terraform trên sách gắn IAM policy vào bucket GCS bằng role `roles/storage.admin`. Đây là một quyền rộng, nên hãy xem nó như ví dụ về vị trí gắn policy chứ không phải mặc định least privilege; workload chỉ cần đọc dữ liệu nên nhận quyền hẹp hơn. **Identity-based policy** gắn quyền với user, service account hay workload role; ví dụ job Spark trên AWS EMR nhận role để đọc/ghi Kinesis Data Streams. Policy minh họa ở ví dụ 7-14 cấp các nhóm action `kinesis:Get*`, `kinesis:Describe*` và `kinesis:Put*` trên ARN của stream. Khi viết policy, giới hạn action và ARN theo đúng thao tác, đúng tài nguyên job cần thay vì cấp mọi hành động trên mọi stream. Role còn cần trust policy để chỉ workload dự định mới được phép nhận role đó.

Hình 7-4 đặt cạnh nhau policy gắn với resource và policy gắn với identity. Quyền có thể nhắm tới đúng một resource, một nhóm resource theo prefix, hoặc một điều kiện lúc chạy như user ID. Ví dụ S3 theo tag minh họa cách dùng thuộc tính để viết rule linh hoạt. Nhưng “dùng tag” chưa đủ để hiểu policy: AWS phân biệt tag đang gắn trên resource (`aws:ResourceTag`), tag được gửi trong request (`aws:RequestTag`) và các key được phép xuất hiện (`aws:TagKeys`). Mỗi loại kiểm tra điều khác nhau, và không phải service nào cũng hỗ trợ mọi điều kiện. Nếu người dùng có thể sửa tag dùng để quyết định quyền, họ có thể tự đưa resource vào nhóm được phép; vì vậy quyền gắn/sửa tag cũng phải được bảo vệ.

Các ví dụ S3 ở trang 461–463 cho thấy cùng một nhu cầu đọc bucket có thể được cấp từ hai điểm đặt policy. Identity-based policy gắn vào role của job và cho phép các action đọc trên ARN của bucket cùng object; resource-based policy gắn lên bucket và nêu principal cùng action được phép. Lỗi `AccessDenied` lúc list bucket cũng nhắc rằng quyền đọc object không nhất thiết tự cấp quyền liệt kê bucket: action và ARN phải khớp với thao tác cụ thể. Trong cùng account, AWS có thể cho phép truy cập khi identity policy hoặc resource policy cấp quyền, trừ khi có explicit deny hay một lớp giới hạn khác. Với truy cập cross-account, cả account sở hữu resource lẫn account của principal đều phải cho phép yêu cầu. Vì thế, không có quy tắc chung rằng luôn chỉ chọn một kiểu policy; chọn điểm quản lý phù hợp với phạm vi và lần theo toàn bộ quyết định quyền.

Hình thức quản lý cũng có chi phí. Kết hợp cả resource-based và identity-based policy trong cùng project có thể làm quyền hiệu lực khó lần theo; khi được, hãy ưu tiên một kiểu đáp ứng phần lớn trường hợp sử dụng. Một policy nhỏ cho từng resource giúp quyền hẹp và dễ nhìn cục bộ, nhưng làm tăng số policy và việc kiểm tra đồng bộ. Gom resource theo prefix hoặc tag có thể giảm số rule, nhưng mở rộng phạm vi ảnh hưởng và cần bảo đảm naming/tag không cho phép cấp nhầm quyền. Tài liệu AWS hiện hành đánh dấu role instance profile mặc định của EMR là đang được loại bỏ, nên hãy xem ví dụ sách như mô hình ranh giới quyền và tra hướng dẫn EMR đúng phiên bản trước khi cấu hình. Dù chọn cách nào, least privilege vẫn là cấp đúng action, resource và điều kiện mà job cần; hãy kiểm tra quyền hiệu lực của principal thật thay vì chỉ nhìn một file cấu hình.

Khi cùng một bộ quy tắc cần áp dụng cho nhiều bảng, Databricks hiện khuyến nghị cân nhắc **ABAC** với governed tags để quản lý tập trung; row filter gắn trực tiếp vào một bảng vẫn hữu ích cho logic riêng của bảng đó. Đây là lựa chọn vận hành theo tài liệu hiện hành, không phải điều kiện cần để hiểu mô hình access control.

Policy và role cũng có quota. Chương sách nêu ví dụ AWS IAM mặc định có 1.500 customer-managed policies mỗi account và Google Cloud có 300 custom roles mỗi project. Đây là giới hạn của provider, không phải ngân sách vô hạn để tạo một policy riêng cho mọi job. Tính đến 03/11/2026, tài liệu AWS cho phép yêu cầu tăng quota policy từ 1.500 lên tối đa 10.000; Google Cloud hiện giới hạn 300 custom roles ở cấp project và 300 ở cấp organization. Trước khi triển khai, hãy kiểm tra quota thật của account/project và dự báo số policy/role cần dùng. Có thể gom quyền theo ranh giới tin cậy ổn định hoặc dùng predefined role phù hợp, nhưng đừng giải quyết cạn quota bằng wildcard rộng đến mức phá least privilege.

## Mã hóa để dữ liệu chỉ đọc được bằng khóa

Quyền truy cập database hay cloud quyết định ai được gọi API, đọc bảng hoặc lấy file. Nhưng quyền đó không làm dữ liệu tự an toàn khi storage bị truy cập ngoài dự kiến, file bị sao chép hoặc lưu lượng bị chặn. Mã hóa bảo vệ nội dung trong các tình huống ấy: **at rest** khi dữ liệu được lưu và **in transit** khi dữ liệu đang truyền. Mã hóa không thay thế phân quyền; hai lớp xử lý hai rủi ro khác nhau.

**Encryption at rest** bảo vệ dữ liệu lưu trên đĩa. Với client-side encryption, producer mã hóa trước khi gửi dữ liệu và chịu trách nhiệm quản lý key; consumer phải có cách lấy key để giải mã. Với server-side encryption, storage service mã hóa và giải mã thay mặt client, còn key được giữ trong một dịch vụ quản lý key như AWS KMS, Google Cloud KMS hoặc Azure Key Vault.

Hình 7-5 mô tả đường đọc ở mức khái quát: client gửi yêu cầu tới encrypted data store; storage xác định key cần dùng rồi hỏi key store; nếu danh tính không được phép dùng key thì thao tác thất bại; nếu được phép, storage giải mã và trả dữ liệu cho client. Cloud provider che phần lớn lời gọi dịch vụ này, nhưng không xóa trách nhiệm phân quyền của ứng dụng. Workload cần quyền đọc object/bảng và quyền sử dụng key tương ứng. Có `GetObject` mà không có quyền dùng KMS key vẫn có thể đọc thất bại; ngược lại, có quyền dùng key không tự cấp quyền lấy object.

AWS S3 minh họa rõ hơn bằng **envelope encryption**. KMS key không nhất thiết mã hóa trực tiếp từng byte của object: S3 dùng một data key để mã hóa object, còn KMS key mã hóa (bọc) data key đó. Khi ghi, S3 lấy data key rồi lưu bản data key đã mã hóa cùng object; khi đọc, S3 nhờ KMS mở lại data key, dùng data key để giải mã object rồi trả plaintext.

AWS yêu cầu `kms:GenerateDataKey` cho `PutObject` và `kms:Decrypt` khi tải object SSE-KMS; multipart upload cần cả hai quyền. Vì vậy, kiểm tra quyền ở cả S3 và key policy/IAM, cùng Region giữa S3 bucket và KMS key. Từ năm 2023, S3 tự bật SSE-S3 cho object mới nếu không cấu hình khác; SSE-KMS là lựa chọn khi cần thêm quyền kiểm soát, audit hoặc customer-managed key, và có thể phát sinh phí KMS. Ví dụ Terraform trong sách cấp cho Lambda role quyền `Encrypt`/`Decrypt` trên KMS key rồi cấu hình bucket dùng key đó. Đây là hai lớp quyền: grant trên key không tự cấp quyền gọi API S3. Code bị cắt nên ta giữ mô hình, không chép lại cấu hình thiếu.

**Encryption in transit** bảo vệ dữ liệu đang đi giữa client và service. Ví dụ Event Hubs trong sách đặt TLS tối thiểu là 1.2 để broker từ chối client dùng giao thức cũ hơn. Đây là chính sách theo service, không phải thao tác bật TLS một lần rồi quên: client, thư viện và broker phải cùng hỗ trợ phiên bản được yêu cầu. Tài liệu Event Hubs hiện hành ghi TLS 1.0 và 1.1 đã bị loại bỏ từ 20/10/2025; trước khi nâng mức tối thiểu, cần xác minh các producer và consumer đều tương thích. Hỗ trợ TLS 1.3 còn tùy giao thức và client library.

Bật TLS cũng chưa chắc xác minh đúng server. Với PostgreSQL, client dùng **verify-full** để kiểm tra certificate server và hostname; chiều ngược lại, server có thể yêu cầu certificate client để xác thực workload. Đây là hai kiểm tra khác nhau: một bên xác minh server mà client đang kết nối, bên kia xác minh client với server. TLS mã hóa đường truyền nhưng không tự bật cả hai kiểm tra này.

Mỗi lần ghi hoặc đọc được mã hóa cần thêm công việc mã hóa/giải mã, nên có thể tăng CPU hoặc độ trễ ở thành phần thực hiện thao tác. Server-side encryption chuyển phần lớn công việc khỏi ứng dụng, nhưng không làm chi phí bằng không; S3 SSE-KMS còn gọi KMS và có thể tính phí theo request. Vì vậy, đo trên workload thật và xem cách storage tái sử dụng hoặc gom key request, thay vì giả định mọi kiểu mã hóa có cùng chi phí.

Key lifecycle cũng có thể biến một hệ thống an toàn thành dữ liệu không đọc được. Sách minh họa AWS KMS với cửa sổ chờ xóa 14 ngày. Tài liệu hiện hành cho phép đặt 7–30 ngày, mặc định 30 ngày; trong trạng thái **Pending deletion**, KMS key không dùng được cho thao tác mật mã, nhưng có thể hủy lịch xóa trước khi hết hạn.

Hết thời gian chờ, xóa key là không thể đảo ngược và ciphertext phụ thuộc vào key đó có thể mất khả năng giải mã.

Tác động không nhất thiết xuất hiện ngay trên mọi service. AWS giải thích rằng một service có thể đang giữ data key đã được mở trong bộ nhớ để mã hóa I/O; các thao tác hiện tại có thể tiếp tục cho đến khi service cần KMS mở lại data key, chẳng hạn sau khi volume được tháo rồi gắn lại. Vì thế, lịch xóa KMS key không chứng minh dữ liệu đã bị xóa vật lý, và cũng không dự báo chính xác lúc mọi ứng dụng mất quyền đọc. Nếu thiết kế crypto-shredding, phải biết từng object, data key, cache, backup và consumer phụ thuộc key nào, đồng thời kiểm tra hành vi của service cụ thể.

## Chia sẻ dữ liệu: ẩn danh khác giả danh

Một công ty phân tích bên ngoài cần biết chiến dịch nào làm khách hàng quay lại, nhưng không cần tên hay email của từng người. Nếu dữ liệu chứa thông tin nhận dạng cá nhân (PII) mà người dùng không đồng ý chia sẻ trong kịch bản của sách, đội dữ liệu phải chuẩn bị tập dữ liệu trước khi gửi cho đối tác. Cùng cách suy nghĩ này áp dụng cho thông tin sức khỏe được bảo vệ (PHI) và tài sản trí tuệ (IP); PII chỉ là ví dụ thường gặp. Phép biến đổi dữ liệu là một biện pháp kỹ thuật. Bản thân nó không quyết định mục đích chia sẻ có phù hợp hay đã đáp ứng mọi nghĩa vụ khác hay chưa.

### Anonymizer: bỏ hoặc biến đổi thuộc tính nhạy cảm

**Anonymizer** phù hợp khi người nhận không cần khôi phục danh tính ban đầu. Có ba cách tổng quát:

| Cách làm | Cơ chế | Điều phải đánh đổi |
| --- | --- | --- |
| Loại bỏ | Không đưa cột nhạy cảm vào tập dữ liệu phát hành | Cách đơn giản nhất; người dùng hạ nguồn không thể truy vấn dựa trên cột đó |
| Perturb dữ liệu | Thay giá trị bằng một giá trị đã thêm nhiễu | Có thể giữ một phần đặc tính thống kê, nhưng biến đổi tùy tiện có thể làm méo phân bố hoặc tạo giá trị vô nghĩa |
| Thay bằng dữ liệu tổng hợp | Tạo giá trị mới có hình dạng tương tự dữ liệu thật | Dữ liệu trông hợp lệ chưa chắc giữ đúng quan hệ giữa các cột hoặc đủ an toàn trước rò rỉ từ mô hình |

Với Spark, ta có thể chỉ `SELECT` những cột cần thiết ngay lúc đọc, hoặc loại cột bằng `drop` sau khi dữ liệu đã được nạp. Cả hai cách đều loại cột khỏi kết quả; phép chiếu sớm còn giúp nguồn hỗ trợ projection không phải đọc cột thừa và ngăn trường đó đi sâu hơn vào pipeline. Ví dụ sách bỏ cột ngày sinh rồi thay email bằng địa chỉ ngẫu nhiên do Faker tạo. Giá trị email có thể đúng định dạng, nhưng điều đó không có nghĩa các email giả phản ánh phân bố thật hoặc thích hợp cho mọi phép phân tích. `withColumn` hợp với biến đổi một cột; `mapInPandas` có thể xử lý theo hàng khi cần nhiều trường cùng lúc.

Một cách giảm chi tiết khác là **generalization**: thay tuổi chính xác bằng nhóm tuổi, hoặc ngày cụ thể bằng tháng. Phân tích theo nhóm có thể vẫn hữu ích dù ta không còn câu trả lời cho một cá nhân tại một ngày chính xác. Đổi lại, phép biến đổi có thể đổi kiểu dữ liệu — từ số sang nhãn nhóm — nên truy vấn, biểu đồ và mô hình ở hạ nguồn phải dùng được kiểu mới.

Ví dụ Spark trong sách giữ `user_id`, khái quát `country` thành vùng như `eu` hoặc `na`, che SSN và đổi `salary` từ số nguyên thành nhãn khoảng dạng chuỗi như `0-50000` hay `60000+`. Sau phép đổi cuối, code không thể tiếp tục xem `salary` là số để cộng hoặc so sánh số học; schema và truy vấn hạ nguồn phải phản ánh kiểu chuỗi. Sách dùng biểu thức theo cột cho việc chia salary thành nhóm. Điều đó không có nghĩa `mapInPandas` luôn cấm đổi kiểu: API này nhận schema đầu ra, vì vậy kiểu trả về phải khớp schema đã khai báo.

Khi tạo các khoảng, hãy viết ranh giới sao cho mỗi giá trị thuộc đúng một nhóm. `between` trong Spark bao gồm cả cận dưới lẫn cận trên; nếu hai nhánh kề nhau đều gồm 50000, giá trị biên khớp cả hai. Một cách rõ ràng là dùng nửa khoảng: `0 <= salary < 50000`, `50000 <= salary < 60000`, rồi `salary >= 60000`. Nếu dùng `CASE` có thứ tự với các điều kiện chồng lấn, nhánh đầu tiên khớp sẽ quyết định kết quả — một chi tiết dễ làm sai nhãn nếu người đọc tưởng các khoảng không giao nhau.

Loại bỏ một trường có thể làm truy vấn của nhà phân tích không chạy được nữa. Nhiễu có thể làm mô hình dự đoán sai hoặc khiến báo cáo đưa ra kết luận lệch. Dữ liệu tổng hợp cũng cần được kiểm tra: mô hình học từ dữ liệu thật có thể ghi nhớ một số bản ghi; giá trị mới nhìn có vẻ giả không tự chứng minh rằng thông tin cá nhân không rò rỉ. NIST khuyến nghị xác định trước dữ liệu cần bảo vệ, các thuộc tính có thể kết hợp để nhận diện, dữ liệu phụ mà người nhận có thể có, rồi đánh giá cả mức riêng tư lẫn độ hữu ích của kết quả. Nếu mục tiêu là bảo vệ có bảo đảm định lượng, việc thêm nhiễu ngẫu nhiên không tự động trở thành differential privacy; phải dùng cơ chế và ngân sách riêng tư được định nghĩa, triển khai và kiểm tra theo mô hình đó.

Vì vậy, hãy bắt đầu từ câu hỏi người nhận cần trả lời. Nếu chỉ cần đếm chuyển đổi theo tháng, có thể bỏ email và ngày sinh trước khi xuất dữ liệu. Nếu họ cần kiểm tra pipeline nhận đúng kiểu email, một tập dữ liệu thử tổng hợp có thể phù hợp hơn bản ghi thật. Sau đó kiểm tra truy vấn đại diện còn cho kết quả đủ chính xác không và xem những cột còn lại có thể nhận diện ai khi kết hợp với nguồn khác không. Bản gốc vẫn cần nằm sau ranh giới quyền riêng và chính sách lưu giữ của nó.

### Pseudo-Anonymizer: giữ liên kết nhưng không gửi giá trị gốc

Đôi khi bỏ cột làm dữ liệu mất gần hết giá trị: nhóm phân tích cần theo dõi cùng một khách hàng qua nhiều đơn hàng nhưng không cần biết người đó tên gì. **Pseudo-Anonymizer** thay giá trị gốc bằng một giá trị khác để giữ lại một phần khả năng phân tích hoặc liên kết. Bốn cách trong sách có cơ chế khác nhau:

| Cách làm | Điều gì xảy ra | Khả năng và rủi ro |
| --- | --- | --- |
| Masking | Che một phần giá trị, chẳng hạn `999-55-1040` thành `XXX-XX-1040` | Hậu tố còn lộ thông tin; nhiều người có thể nhận cùng một dạng đã che |
| Tokenization | Đổi giá trị thành token và lưu phép nối ngược trong token vault | Có thể giữ khóa nối ổn định giữa các bảng; ai đọc được vault có thể khôi phục danh tính |
| Hashing | Ánh xạ giá trị sang digest có độ dài cố định, ví dụ email sang SHA-256 | Không giải mã trực tiếp như ciphertext, nhưng đầu vào dễ đoán có thể bị dò; digest giống nhau còn cho biết hai dòng có cùng đầu vào |
| Encryption | Mã hóa giá trị bằng key để người được cấp quyền khôi phục | Giữ nguyên khả năng phục hồi; ai có quyền và key đều có thể đọc giá trị gốc |

Không phương pháp nào trong bốn cách trên tự động làm dữ liệu ẩn danh. Masking chỉ giấu một phần. Tokenization dựa vào nơi lưu bảng ánh xạ. Mã hóa có đường khôi phục bằng key. Hashing thì không có thao tác giải mã, nhưng email và số điện thoại có không gian giá trị đủ nhỏ để kẻ tấn công thử từng khả năng rồi so digest. Một hash ổn định còn tạo ra mã nối giữa các bảng; điều đó hữu ích cho phân tích nhưng cũng cho phép đối chiếu với dữ liệu ngoài. Muối riêng cho mỗi dòng có thể chặn việc tra bằng một bảng dựng sẵn và làm các digest khác nhau, nhưng kẻ tấn công vẫn có thể thử khả năng cho từng giá trị. Nếu cần giữ khả năng ghép có kiểm soát, hãy xem đó là thiết kế pseudonym/key riêng, không coi một phép SHA-256 trần là lớp bảo vệ hoàn chỉnh.

Masking cũng có thể làm hỏng tính duy nhất của một khóa. Trong ví dụ sách, `999-55-1040` và `999-13-1040` đều thành `XXX-XX-1040` vì chỉ giữ lại phần đuôi. Hai người khác nhau lúc này có cùng giá trị đã che; nếu dùng giá trị đó làm join key, hệ thống có thể gộp nhầm hai hồ sơ hoặc ghép sai dữ liệu. Trước khi thay một cột định danh bằng dạng che, hãy kiểm tra va chạm, constraint `UNIQUE`, khóa ngoại và mọi phép join phụ thuộc vào cột đó.

Mức tiện lợi và mức lộ thông tin đi cùng nhau. Token ổn định giúp ghép đơn hàng của cùng khách hàng; token dùng riêng cho từng người nhận làm giảm khả năng liên kết chéo nhưng cũng khiến phép ghép đó không còn dùng được. Bảng ánh xạ, key giải mã và quy tắc tạo pseudonym vì thế là dữ liệu nhạy cảm: tách quyền, giới hạn mục đích, kiểm soát bản sao và log truy cập. Đừng gửi cùng token vault với tập dữ liệu đã thay token.

### Kiểm tra rủi ro liên kết và độ hữu ích

Ẩn tên chưa chắc ẩn được một người. Ngày sinh gần đúng, vị trí, chức vụ hiếm hoặc một tổ hợp nhỏ các thuộc tính có thể trở thành **quasi-identifiers**. Khi các bảng hay nguồn công khai có cùng trường liên kết, một dòng riêng lẻ trông vô danh có thể trở nên dễ nhận ra.

Ví dụ trên pp.481–482 cho thấy cơ chế đó: hai bảng cùng giữ `user_id = 1000`, nên người đọc có thể nối thông tin sở thích ăn uống ở bảng này với quốc gia và chức vụ đã che ở bảng kia. Một tổ hợp hiếm — người ở San Marino làm nghề phát minh, cùng các thuộc tính khác — thu hẹp nhóm đủ mạnh để suy ra người đó là ai. Bỏ tên khỏi mỗi bảng riêng lẻ không ngăn được phép nối. Khái quát quốc gia thành một vùng lớn hơn và nghề thành nhóm rộng hơn làm giảm độ chính xác của manh mối, nhưng không chứng minh rằng mọi nguồn phụ đều không thể nhận diện người đó.

NIST lưu ý rủi ro phụ thuộc dữ liệu bổ sung, khả năng và động cơ của người nhận, và có thể tăng khi xuất hiện nguồn dữ liệu mới. Do đó, khẳng định “sau khi ẩn danh thì không thể nhận diện dù kết hợp với bất cứ dữ liệu nào” mạnh hơn điều một pipeline thông thường có thể chứng minh.

Trước khi chia sẻ, cần biết người nhận được phép làm gì, họ cần trả lời câu hỏi nào, trường nào là định danh trực tiếp hay gián tiếp, và liệu giữ liên kết giữa các lần xuất có thật sự cần thiết không. Chạy truy vấn đại diện để đo độ hữu ích; rà soát khả năng nối với nguồn phụ và các trường hiếm; bảo vệ bản gốc, token vault và key; ghi lại phép biến đổi cùng phiên bản. Nếu mục đích hoặc dữ liệu bên ngoài thay đổi, đánh giá lại thay vì xem kết quả lần trước là bảo đảm vĩnh viễn.

## Secret pointer giữ giá trị ngoài mã nguồn

Job cần đăng nhập PostgreSQL để đọc bảng và ghi file JSON. Nếu password nằm trong Git, mọi người có quyền đọc repository, bản clone, log CI hoặc artifact có thể trở thành đường lộ bí mật.

**Secrets Pointer** lưu giá trị trong secret manager; code chỉ biết tên hoặc tham chiếu của secret. Khi chạy, workload có quyền đọc secret sẽ lấy giá trị cần dùng rồi tạo kết nối. Cách này cho phép thay secret mà không sửa source code, tập trung audit và giới hạn danh tính được phép đọc.

Sách minh họa bằng một tài khoản đăng nhập đã được chia sẻ cho dịch vụ tra cứu vị trí. Khi thông tin đăng nhập bị lộ, người khác có thể gọi API tính phí theo request và tạo hóa đơn lớn. Secret manager giúp giới hạn ai lấy được thông tin đăng nhập, tập trung theo dõi việc truy cập và xoay giá trị mà không phải sửa từng consumer. Nó không thể thu hồi một bản sao đã bị lộ ở nơi khác, nên vẫn cần khóa credential cũ, kiểm tra log sử dụng và điều tra hoạt động bất thường.

Có hai lần kiểm tra quyền riêng: workload có được phép đọc secret từ secret manager không, và credential lấy được có còn được dịch vụ đích chấp nhận không. Có quyền lấy secret không tự cấp quyền vào PostgreSQL hay API; ngược lại, credential hợp lệ cũng không giúp một workload không được phép đọc secret lấy được nó.

### Cache, rotation và lần retry của streaming job

Cache giảm số request tới secret manager và có thể giảm độ trễ, nhưng consumer không tự biết secret vừa bị xoay. Nếu việc refresh không được thiết kế, cách đơn giản nhất là để job lỗi rồi khởi động lại để lấy secret mới. Đổi lại, credential đổi thường xuyên có thể làm job thất bại nhiều lần. Với một pipeline ghi dữ liệu, retry phải an toàn: thiết kế idempotency để lần chạy lại không tạo thêm bản ghi hoặc tác dụng phụ ngoài ý muốn.

Refresh bất đồng bộ cũng có rủi ro riêng. Một job có thể đã bắt đầu ghi vào sink bằng thông số kết nối cũ, rồi secret đổi trước khi connection parameters được làm mới. Cần xác định cách phối hợp giữa refresh, connection pool và writer để không tạo trạng thái ghi nửa cũ nửa mới. Một ví dụ cụ thể trong tài liệu AWS hiện hành là Workload Credentials Provider: mặc định cache có TTL 300 giây và được refresh khi có yêu cầu lấy secret sau khi TTL hết; nếu secret được xoay trước đó, provider có thể trả giá trị cũ. Đây là hành vi của provider đó, không phải quy tắc chung cho mọi secret manager.

### Secret có thể lộ qua log

Secret manager bảo vệ nơi lưu trữ và quyền đọc; nó không ngăn ứng dụng vô tình in giá trị ra log. Một exception, câu lệnh debug hoặc log cấu hình ở driver/executor có thể làm credential xuất hiện ở nơi nhiều người và hệ thống hơn có quyền truy cập. Log tên secret, request ID, trạng thái refresh và mã lỗi đã lọc; không log password, token hay payload chứa bí mật.

### Ai tạo và phân phối secret?

Secret vẫn có một **producer**: quản trị viên có thể nhập giá trị, hoặc IaC có thể tạo secret ngẫu nhiên khi dựng database. Cả hai cần một quy trình bootstrap an toàn, phân quyền đúng và ghi nhận nguồn tạo. “Code chỉ giữ reference” không có nghĩa là không còn ai hay hệ thống phải tạo và nạp giá trị thật.

### Ví dụ: Spark đọc PostgreSQL bằng reference

Example 7-27 chuyển job Spark đọc một bảng PostgreSQL rồi xuất JSON sang cách lấy `user` và `password` qua AWS Secrets Manager trong lúc chạy. Cấu hình kết nối vẫn cần hai trường này; khác biệt là source code quản lý reference thay vì chứa literal credential. Khi process nhận secret, giá trị vẫn tồn tại trong bộ nhớ của nó và cần được bảo vệ khỏi log, dump hoặc truy cập không cần thiết.

Nếu IaC tạo database cho nhiều môi trường, các môi trường có thể dùng cùng tên secret trong cấu hình job, còn giá trị thật được tạo và quản lý riêng cho từng môi trường. Khi đó code không cần các file cấu hình riêng chỉ để chứa password khác nhau; hệ thống vẫn phải bảo đảm job ở môi trường này không đọc được secret của môi trường khác.

## Secretless connector dùng danh tính workload

Nếu workload chạy trong cloud provider hỗ trợ identity, **Secretless Connector** có thể tránh key dài hạn trong cấu hình. Service gắn một role hoặc service account với workload; khi gọi API, workload nhận credential tạm thời theo role đó. “Secretless” không có nghĩa không còn danh tính hay credential nào: service vẫn cần xác thực workload, nhưng ứng dụng không phải mang một password tĩnh dùng lâu ngày trong file cấu hình.

### IAM policy cấp quyền cho workload

Figure 7-6 mô tả luồng ở mức khái quát: job yêu cầu object từ storage service; service kiểm tra qua IAM xem principal có các quyền cần thiết không; IAM đánh giá policy và trả phạm vi quyền; service mới trả object hoặc lỗi. Policy có thể cấp những hành động như đọc object store hoặc message queue cho user, group hay role. Đây là sơ đồ khái niệm — cách một cloud provider thực hiện bước authorize bên trong có thể khác nhau.

Trên AWS, role thường là cách cấp quyền cho workload mà không phân phối access key dài hạn trong code. Cần cấu hình trust để đúng workload được nhận role và permission policy để giới hạn resource/action. STS tạo credential tạm thời cho role; credential vẫn tồn tại và được ký vào request, nhưng được cấp động và có thời hạn thay vì nằm lâu dài trong file cấu hình. Việc “secretless” vì thế giảm quản lý credential tĩnh chứ không bỏ danh tính, thiết lập trust hay policy.

### Certificate: phân biệt xác minh server và xác thực client

Certificate-based authentication cũng không có nghĩa là “không dùng bằng chứng”. Với PostgreSQL, có hai chiều cần tách rõ. Client dùng `sslmode=verify-full` để kiểm tra certificate của **server**: chuỗi tin cậy phải hợp lệ và hostname client đang kết nối phải khớp tên trên certificate server. Điều này giúp client tránh kết nối nhầm server.

Ở chiều ngược lại, nếu server được cấu hình yêu cầu client certificate, server kiểm tra certificate client có được CA tin cậy ký không. Cơ chế PostgreSQL `cert` có thể so sánh Common Name của client certificate với database user; user mapping có thể đổi tên tương ứng. Đây là xác thực danh tính client. Sau khi biết user là ai, quyền SQL như `GRANT` vẫn quyết định người dùng được đọc hay sửa những gì. Vì vậy `verify-full` không phải cách server kiểm tra client certificate; đó là kiểm tra phía client đối với server certificate.

Hai phía có thể cùng kiểm tra nhau trong một kết nối TLS hai chiều. Private key của client vẫn là thông tin nhạy cảm: giới hạn quyền đọc file, phân phối an toàn và lập kế hoạch thu hồi/thay certificate. Khi xoay, giữ credential cũ và mới cùng hợp lệ trong giai đoạn chuyển tiếp; phát hành certificate mới, cho consumer chuyển đổi, xác nhận kết nối mới thành công rồi mới thu hồi credential cũ. Nếu thay CA, cập nhật trust chain có thể cần thêm giai đoạn tương thích; đừng bỏ certificate cũ trước khi mọi consumer hoàn tất.

Xoay certificate mà không làm gián đoạn consumer cần một giai đoạn hai credential cùng hợp lệ: phát hành certificate mới, thêm CA/chain mới vào trust store, cho consumer chuyển sang certificate mới, xác nhận các kết nối mới hoạt động rồi mới thu hồi certificate cũ. Nếu thu hồi hoặc bỏ trust certificate cũ quá sớm, consumer chưa kịp chuyển sẽ mất kết nối; nếu giữ quá lâu, credential cũ tiếp tục dùng được. Theo dõi ngày hết hạn và trạng thái migration của consumer giúp chọn đúng thời điểm dọn certificate cũ.

So với secret pointer, identity-based connector chuyển phần cấp credential sang runtime identity. Khi một job cần quyền đọc bucket A nhưng không cần bucket B, role của job nên phản ánh đúng phạm vi đó. Nếu một cloud provider không hỗ trợ workload identity cho dịch vụ đang dùng, secret manager vẫn là nơi phù hợp hơn để cất credential dài hạn; đừng đổi một secret an toàn thành credential tĩnh đặt trong repository chỉ để gọi giải pháp là secretless.

Ví dụ GCP trong sách áp dụng ý này cho Dataflow đọc bucket GCS: tạo Service Account, gắn quyền bucket-level `roles/storage.objectViewer`, rồi đặt danh tính đó cho Dataflow job qua `service_account_email`. Quyền đọc được cấp trên đúng bucket cần dùng, thay vì cấp một key dài hạn cho mã chạy trong job. Đoạn Terraform trong sách bị cắt ở bản PDF; chỉ các trường còn nhìn thấy mới được diễn giải ở đây.

Tên “Service Account” dễ làm ta nghĩ chỉ có một tài khoản thực hiện mọi việc. Tài liệu Dataflow hiện hành phân biệt người hoặc pipeline gửi job, Dataflow service agent quản lý tài nguyên của service, và worker service account làm danh tính cho các worker. Chính worker identity cần `roles/dataflow.worker` và quyền đọc trên bucket; người gửi job cần `iam.serviceAccounts.actAs` để gắn worker service account. Service agent không thay worker identity để đọc dữ liệu đầu vào. Vì vậy, “không đưa credential vào runtime” vẫn cần danh tính, quyền tối thiểu và quá trình cấp token cho workload; nó chỉ tránh phân phối một key tĩnh có thời hạn dài.

## Theo dõi một yêu cầu xóa qua pipeline

Ta có một user **u-42**, 14 event lượt truy cập và một hồ sơ riêng. Một bảng Delta đã tổng hợp hành vi; topic profile dùng một record mới nhất theo **user_id**; dashboard đọc bảng tổng hợp mỗi giờ. Quy trình xóa có thể theo dõi như sau:

1. **Xác định phạm vi.** Dùng lineage để liệt kê hồ sơ, raw events, bảng Delta, topic compacted, dashboard, cache, log và backup. Xác định trường nào nhận diện trực tiếp, trường nào có thể kết hợp để nhận diện.
2. **Áp dụng quyết định xóa.** Xóa hoặc tách hồ sơ theo policy đã được duyệt. Với Delta, xác nhận bước vật lý dọn file phù hợp với retention và time-travel requirements; với Kafka, ghi tombstone đúng key và chờ consumer xử lý.
3. **Cập nhật dữ liệu dẫn xuất.** Chạy lại hoặc sửa bảng phân tích, search index và cache. Ghi nhận hệ nào đã xác nhận hoàn tất; sự kiện xóa cần mang đủ khóa xử lý nhưng không nên lặp lại payload nhạy cảm.
4. **Xử lý phần không cập nhật ngay.** Đặt hạn hết hiệu lực cho log, snapshot và backup theo policy. Nếu một backup được restore, chạy lại các yêu cầu xóa xảy ra sau thời điểm backup.
5. **Kiểm tra quyền và key.** Đảm bảo chỉ role cần thiết được đọc vùng dữ liệu còn lưu. Không xóa key chung chỉ để xóa một user; việc đó có thể làm cả những record khác không thể đọc.

Kết quả cuối không chỉ là “job xóa trả success”. Ta cần biết những bản sao đã được xử lý, những bản sao còn chờ đến hết retention, và điều gì xảy ra nếu chúng được phục hồi. Thay đổi một điều kiện sẽ làm cách chọn pattern đổi theo: nếu topic Kafka lưu nhiều event lịch sử cho mỗi **user_id**, compaction theo key đó không còn giữ đầy đủ lịch sử. Nếu dữ liệu mới chưa được phát hành, ta có thể tránh tạo thêm bản sao PII bằng vertical partitioning; nếu dữ liệu đã nằm trong hàng trăm file phẳng, cần quy trình overwrite và promotion có thể phục hồi.

## Chọn pattern theo ranh giới cần kiểm soát

Các pattern trong chương xử lý những điểm khác nhau của cùng một dòng dữ liệu; có thể kết hợp chúng thay vì tìm một pattern duy nhất làm tất cả:

1. **Dữ liệu nằm ở đâu?** Nếu chưa tạo nhiều bản sao, Vertical Partitioner tách trường nhạy cảm sớm để thu hẹp phạm vi lưu và xóa. Nếu dữ liệu cũ đã nằm trong một kho phẳng, In-Place Overwriter dùng lệnh xóa của kho hoặc tạo bản mới qua staging; phải tính chi phí quét, promotion, versioning và backup.
2. **Ai được đọc phần nào?** Fine-Grained Accessor for Tables giới hạn cột hoặc hàng trong bảng; Fine-Grained Accessor for Resources giới hạn hành động trên bucket, stream hay resource khác. Authentication xác định danh tính, còn authorization quyết định quyền của danh tính đó.
3. **Có thể chia sẻ dữ liệu đến mức nào?** Anonymizer giảm khả năng nhận diện nhưng phải cân bằng với độ hữu ích; Pseudo-Anonymizer giữ một đường liên kết hoặc khôi phục được, nên key, vault và dữ liệu phụ trợ vẫn phải được bảo vệ.
4. **Dữ liệu và kết nối được bảo vệ ra sao?** Encryptor bảo vệ dữ liệu lưu trữ hoặc đang truyền, nhưng quyền dùng key và xác minh certificate vẫn quyết định ai có thể giải mã hoặc đang kết nối đúng endpoint. Secrets Pointer lấy credential từ kho quản lý; Secretless Connector dùng identity/certificate của workload để tránh key tĩnh trong ứng dụng.
5. **Còn bản sao nào chưa được xử lý?** Lần theo raw data, bảng dẫn xuất, topic, cache, log, version và backup; xác nhận trạng thái từng consumer và điều gì xảy ra sau restore.

Chọn pattern theo ranh giới đang cần giải quyết, rồi kiểm tra điều kiện nó không bao phủ. Chương kế tiếp chuyển từ kiểm soát vòng đời và quyền truy cập sang cách tổ chức storage để truy vấn nhanh hơn.

## Tự kiểm tra

Một bảng hiện tại không còn email của người dùng, nhưng Delta time travel còn giữ các file cũ, topic compacted chưa xử lý tombstone, và một backup hàng tuần có thể được phục hồi. Có thể báo “đã xóa xong” chưa?

**Chưa.** Trạng thái bảng hiện tại chỉ xác nhận truy vấn mới không thấy email. Cần xem retention của file cũ và time travel, việc topic đã xử lý tombstone cùng consumer lag, và vòng đời backup sau restore. Cũng cần tìm bảng dẫn xuất, log và cache qua lineage. Nếu đổi giả định để backup hết hạn trước thời hạn đã xác định và consumer đã áp dụng tombstone, một số công việc có thể chuyển sang chờ retention; vẫn phải xác minh điều kiện đó bằng trạng thái của từng hệ.

## Đọc thêm

- [GDPR chính thức trên EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng): Điều 5 về giới hạn mục đích, giảm dữ liệu và thời hạn lưu; Điều 17 về quyền xóa và các ngoại lệ; Điều 19 về thông báo tới bên nhận dữ liệu.
- [Delta Lake: lệnh VACUUM và thời hạn lưu file](https://docs.delta.io/delta-utility/) và [deletion vectors](https://docs.delta.io/delta-deletion-vectors/): phân biệt trạng thái bảng với file dữ liệu còn trên storage.
- [Delta Lake: cập nhật, xóa và MERGE](https://docs.delta.io/delta-update/): điều kiện khi ghép/khử trùng lặp đầu vào và các thao tác dữ liệu trên bảng.
- [Apache Spark Structured Streaming: foreachBatch](https://spark.apache.org/docs/latest/streaming/apis-on-dataframes-and-datasets.html): ghi nhiều đầu ra, persist/unpersist và đảm bảo ghi ít nhất một lần mặc định.
- [Apache Kafka: log compaction](https://kafka.apache.org/documentation/#compaction) và [cấu hình topic Kafka 4.4](https://kafka.apache.org/44/configuration/topic-configs/): giá trị mới nhất theo key, tombstone và thời gian consumer có thể dựa vào marker xóa.
- [PostgreSQL 18: row-level security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [GRANT](https://www.postgresql.org/docs/18/sql-grant.html), [kết nối TLS](https://www.postgresql.org/docs/18/ssl-tcp.html), [xác minh server certificate ở client](https://www.postgresql.org/docs/18/libpq-ssl.html) và [xác thực bằng client certificate](https://www.postgresql.org/docs/18/auth-cert.html).
- [Redshift: GRANT quyền theo cột](https://docs.aws.amazon.com/redshift/latest/dg/r_GRANT.html), [BigQuery: column-level security](https://docs.cloud.google.com/bigquery/docs/column-level-security), [Databricks Unity Catalog: row filters và column masks](https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/) và [Snowflake: column-level security](https://docs.snowflake.com/en/user-guide/security-column-intro): cách từng nền tảng thực thi quyền cột, policy tag và masking.
- [BigQuery: row-level security](https://docs.cloud.google.com/bigquery/docs/managing-row-level-security), [Redshift: row-level security](https://docs.aws.amazon.com/redshift/latest/dg/t_rls.html), [Snowflake: row access policies](https://docs.snowflake.com/en/user-guide/security-row-intro) và [Databricks Unity Catalog: access control](https://docs.databricks.com/aws/en/data-governance/unity-catalog/access-control/): chính sách lọc hàng, giới hạn theo phiên và lựa chọn quản trị tập trung.
- [DynamoDB: IAM policy conditions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/specifying-conditions.html), [Cloud Storage: bucket IAM policies](https://docs.cloud.google.com/storage/docs/access-control/using-iam-permissions), [Kinesis Data Streams: IAM access control](https://docs.aws.amazon.com/streams/latest/dev/controlling-access.html) và [Amazon EMR: EC2 instance profile role](https://docs.aws.amazon.com/emr/latest/ManagementGuide/emr-iam-role-for-ec2.html): khóa truy cập theo partition key, bucket, stream ARN và workload role; trang EMR ghi nhận role mặc định đang trên lộ trình deprecation.
- [S3: mã hóa server-side bằng AWS KMS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingKMSEncryption.html), [AWS KMS: tạo và dùng data key](https://docs.aws.amazon.com/kms/latest/developerguide/data-keys.html), [AWS KMS: ảnh hưởng khi key không còn dùng được](https://docs.aws.amazon.com/kms/latest/developerguide/unusable-kms-keys.html) và [lên lịch xóa KMS key](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html): envelope encryption, quyền KMS cần cho S3, thời gian chờ và khác biệt giữa key hết khả dụng với data key đang được service sử dụng.
- [Azure Event Hubs: đặt phiên bản TLS tối thiểu](https://learn.microsoft.com/en-us/azure/event-hubs/transport-layer-security-enforce-minimum-version): mốc loại bỏ TLS 1.0/1.1, cách service áp dụng minimum TLS và lưu ý kiểm tra client tương thích trước khi nâng mức tối thiểu.
- [RFC 8996: loại bỏ TLS 1.0 và TLS 1.1](https://www.rfc-editor.org/rfc/rfc8996.html): IETF chính thức không còn khuyến nghị hai phiên bản cũ này và giải thích việc chuyển sang TLS 1.2 trở lên.
- [S3: quản lý quyền truy cập](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-management.html), [IAM: policy và quyền cross-account](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies.html), [IAM: điều kiện dựa trên tag](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_tags.html): điểm gắn resource policy và identity policy, điều kiện tag, cùng khác biệt giữa truy cập trong một account và cross-account.
- [AWS IAM: least privilege](https://docs.aws.amazon.com/IAM/latest/UserGuide/getting-started-reduce-permissions.html), [IAM quotas](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html), [credential tạm thời cho workload](https://docs.aws.amazon.com/wellarchitected/latest/framework/sec_identities_unique.html), [Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/best-practices.html), [cache trong AWS Workload Credentials Provider](https://docs.aws.amazon.com/secretsmanager/latest/userguide/workload-credentials-provider.html) và [xóa KMS key](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html).
- [Google Cloud IAM quotas and limits](https://docs.cloud.google.com/iam/quotas): giới hạn custom role và quy trình điều chỉnh quota.
- [Dataflow: bảo mật và quyền](https://docs.cloud.google.com/dataflow/docs/concepts/security-and-permissions), [xác thực Dataflow](https://docs.cloud.google.com/dataflow/docs/concepts/authentication) và [IAM policy cho bucket Cloud Storage](https://docs.cloud.google.com/storage/docs/access-control/using-iam-permissions): phân biệt job submitter, Dataflow service agent và worker service account; chỉ cấp cho worker các quyền tài nguyên nó cần.
- *Data Engineering Design Patterns*, Chương 7, PDF trang 460–461 (chi phí duy trì policy và quota), trang 496 (xoay credential).
- [NIST SP 800-188: de-identification](https://csrc.nist.gov/pubs/sp/800/188/final): khảo sát dữ liệu, định danh gián tiếp, dữ liệu phụ có thể nối, rủi ro tái nhận diện, dữ liệu tổng hợp và kiểm tra privacy–utility.
- [NIST SP 800-226: đánh giá bảo đảm của differential privacy](https://csrc.nist.gov/pubs/sp/800/226/final): phân biệt cơ chế có bảo đảm toán học với việc thêm nhiễu tùy ý, cùng các lỗi thường gặp khi triển khai.
- [Faker: tài liệu chính thức](https://faker.readthedocs.io/en/stable/index.html) và [provider tạo dữ liệu Internet](https://faker.readthedocs.io/en/latest/providers/faker.providers.internet.html): dữ liệu giả có thể tạo đúng định dạng cho thử nghiệm; thư viện tạo giá trị không tự chứng minh tập dữ liệu tổng hợp an toàn hoặc giữ đúng phân bố.
- [Spark `Column.between`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.Column.between.html) và [`DataFrame.mapInPandas`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.mapInPandas.html): `between` bao gồm hai cận; `mapInPandas` nhận schema trả về để khai báo kiểu đầu ra.
- [AWS Workload Credentials Provider: cache secrets](https://docs.aws.amazon.com/secretsmanager/latest/userguide/workload-credentials-provider.html): cấu hình TTL, refresh khi có yêu cầu sau TTL và khả năng trả secret cũ nếu rotation xảy ra trước khi cache hết hạn; đây là hành vi cụ thể của provider AWS này.
- Đọc tiếp [quan sát dữ liệu và lineage](/vi/notes/messaging/data-observability-freshness-and-lineage/) để hiểu cách tìm bản sao, và [bảo mật service, identity, secret](/vi/notes/system-design/service-security-identity-and-secrets/) để xem các nguyên tắc kết nối và key management ở cấp service.

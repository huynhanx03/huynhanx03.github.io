---
title: "Streaming data product: từ nhu cầu đến hợp đồng dữ liệu"
category: "Messaging"
tags: ["data-product", "streaming", "asyncapi", "cdc", "data-contract"]
description: "Lần theo cách biến nhu cầu của consumer thành sản phẩm dữ liệu có ý nghĩa, schema, giao diện, quyền truy cập và mục tiêu độ mới."
updated: 2026-11-22
translationKey: "messaging/streaming-data-products-and-asyncapi"
---

Một đội vận hành muốn biết mỗi cửa hàng còn bao nhiêu sản phẩm để quyết định có nên bổ sung hàng. Nếu đội Kho chỉ gửi một topic tên là inventory, consumer vẫn chưa biết một record là số tồn hiện tại hay số lượng vừa thay đổi, số liệu thuộc cửa hàng nào, có thể trễ bao lâu, hay ai sẽ sửa khi dữ liệu sai.

Một **streaming data product** giải quyết cả giao diện lẫn trách nhiệm. Nó cho người tiêu thụ biết dữ liệu nói về điều gì, được tạo ra thế nào, dùng ra sao, ai sở hữu và lời hứa vận hành nằm ở đâu. Topic Kafka có thể là một phần của sản phẩm; riêng cái tên topic chưa tạo thành sản phẩm.

Bài này theo một ví dụ xuyên suốt: đội Kho công bố thay đổi tồn kho theo từng cửa hàng và mã hàng. Ta sẽ đi từ câu hỏi của consumer đến luồng nguồn, biến đổi, schema, hợp đồng, quyền dùng và cách phát hiện khi dữ liệu đến muộn.

## 1. Bắt đầu từ quyết định consumer cần đưa ra

Giả sử đội Bổ sung hàng cần biết lượng hàng còn bán được tại từng cửa hàng. Họ muốn nhận thay đổi trong vòng một phút để tạo đề xuất bổ sung. Trước khi chọn Kafka, format hay công cụ, đội Kho cần làm rõ:

- Đơn vị dữ liệu là một mã hàng tại một cửa hàng.
- Consumer cần số tồn đã được xác nhận sau khi thao tác kho commit.
- Mỗi thay đổi cần chỉ ra thời điểm nghiệp vụ xảy ra và phiên bản của bản ghi.
- Consumer cần dựng lại trạng thái hiện tại sau khi bị ngắt; đội phân tích còn muốn xem lịch sử.
- Dữ liệu thuộc đội Kho; người dùng phải được cấp quyền theo danh tính.
- Ví dụ này đặt mục tiêu giả định: 99% thay đổi đã commit được nhìn thấy ở topic trong vòng 60 giây. Mục tiêu này phải được đo và thương lượng với consumer, không phải thuộc tính Kafka tự cấp.

Các câu trả lời xác định sản phẩm trước khi xác định hạ tầng. Nếu consumer chỉ cần số tồn hiện tại, snapshot định kỳ có thể đủ. Nếu họ cần biết một mặt hàng đã hết rồi được bổ sung lại giữa hai lần đọc, họ cần các thay đổi trung gian. Nếu cần dựng biểu đồ năm năm, retention của luồng nóng có thể không đủ và cần thêm nơi lưu lịch sử.

Data product được thiết kế từ nhu cầu sử dụng vì cùng một bảng nguồn có thể phục vụ nhiều quyết định khác nhau. Consumer quản trị tồn kho cần giá trị mới nhất; nhóm kiểm toán cần lịch sử; mô hình dự báo cần cả thời điểm và cách đo. Một giao diện gom tất cả mà không nêu mục đích thường buộc người dùng tự đoán.

## 2. Sản phẩm cần có những lời hứa nào?

Một hợp đồng hữu dụng trả lời nhiều hơn câu hỏi “record có những field nào?”. Các yêu cầu dưới đây liên quan nhau nhưng không thay thế nhau:

| Phần của hợp đồng | Câu hỏi consumer cần trả lời |
| --- | --- |
| Ngữ nghĩa | “Tồn kho” là số có thể bán, số vật lý hay số đã trừ hàng giữ chỗ? |
| Chất lượng | Giá trị nào hợp lệ? Record lỗi bị từ chối, cách ly hay sửa? |
| Độ mới | Từ lúc nguồn commit đến lúc consumer đọc được có thể mất bao lâu? |
| Tính liên tục | Khi consumer offline, họ đọc tiếp hay phải nạp snapshot mới? |
| Khả năng tương tác | Có schema, kiểu dữ liệu, khóa và quy tắc tiến hóa nào? |
| Throughput | Sản phẩm phục vụ được tốc độ ghi/đọc nào trong điều kiện đã đo? |
| Bảo mật | Ai được đọc? Field nào được phép rời khỏi domain? |
| Khả năng tìm và hỗ trợ | Ai sở hữu, xem tài liệu ở đâu, báo sự cố cho ai? |

Không phải mọi thuộc tính đều phải nằm trong một file AsyncAPI. Schema mô tả cấu trúc thông điệp; catalog hoặc trang sản phẩm có thể giữ owner, định nghĩa, freshness SLO, retention, lineage, hướng dẫn cấp quyền và kênh hỗ trợ. Consumer cần tìm thấy chúng từ cùng một điểm vào và biết mục nào là cam kết được đo.

Sách gom các yêu cầu triển khai thành bảy câu hỏi kiểm tra được: dữ liệu đã theo chuẩn chung và có chính sách xử lý record xấu chưa; PII/PHI được bảo vệ bằng tokenization hoặc encryption và quyền dùng được xác định qua ACL/RBAC chưa; schema có mô tả sản phẩm cuối cùng, với format mà các ngôn ngữ của consumer đọc được không; đường đọc có được phục vụ thuận tiện qua những cách như partition, index, bucket hay compaction không; lineage có thể lần ngược đệ quy qua metadata của các sản phẩm đầu vào không; consumer có thể tìm và hiểu sản phẩm từ mô tả đủ rõ không; và sản phẩm có phục vụ được lịch sử cần thiết thay vì chỉ giá trị mới nhất không. Các kỹ thuật tối ưu phụ thuộc hệ lưu trữ; chúng là lựa chọn cần đo, không phải danh sách phải bật đồng loạt. Cách nhận dữ liệu cũng ảnh hưởng trải nghiệm: gọi đồng bộ có thể làm consumer chờ đường đi của nguồn, còn xử lý bất đồng bộ tách hai phía ra nhưng cần nói rõ freshness, lag và cách phục hồi.

Đừng chờ đến khi có nhiều consumer mới nghĩ về lineage: nếu metadata tham chiếu các đầu vào và phép biến đổi chưa được giữ lại, việc bổ sung lineage sau này có thể đòi hỏi dựng lại lịch sử pipeline. Master data cũng là một bài toán riêng: data product có thể cung cấp hồ sơ nhân viên đã được hợp nhất, nhưng khi đó domain cần năng lực quản lý master data phù hợp; không phải sản phẩm nào cũng cần một golden record.

Chất lượng cần có hành vi khi lỗi. Ví dụ, availableUnits không được âm. Nếu một record vi phạm, pipeline có thể cách ly kèm lý do để điều tra; âm thầm bỏ nó sẽ làm consumer thấy dữ liệu cũ mà không biết vì sao. Nếu hệ thống chọn fail-fast, nó cần cảnh báo và cách phục hồi để một dòng lỗi không làm tắc luồng vô thời hạn.

Sản phẩm cũng cần dữ liệu đủ để giải thích và phục hồi. Chỉ giữ trạng thái mới nhất có thể phục vụ ứng dụng nhanh, nhưng không giúp dựng lại lịch sử. Ngược lại, lưu mọi thay đổi mãi mãi làm tăng chi phí lưu trữ, bảo mật và xử lý yêu cầu xóa. Retention là một phần của contract, không chỉ là tham số vận hành.

## 3. Một sản phẩm có thể được tạo từ nhiều nguồn

Data derivative là dữ liệu được tạo bằng cách kết hợp hoặc biến đổi một hay nhiều sản phẩm đầu vào. Sản phẩm tồn kho có thể lấy thay đổi số lượng từ hệ thống Kho, danh mục SKU từ domain Sản phẩm và ánh xạ cửa hàng từ hệ thống Cửa hàng. Consumer không nên phải tự nối ba nguồn rồi tự quyết định record nào thắng.

Một đầu vào có thể đang nằm yên trong bảng hoặc file; ingestion đưa nó vào luồng chuyển động để các domain khác nhận thay đổi liên tục. Nhưng chuyển trạng thái “at rest” sang “in motion” chỉ đổi cách vận chuyển. Sản phẩm vẫn cần schema, semantics, quyền, độ mới và lineage rõ ràng.

Luồng biến đổi cần công bố lineage: đầu vào nào được dùng, phép biến đổi nào đã chạy, sản phẩm nào phụ thuộc vào kết quả. Nếu schema upstream đổi hoặc trễ, lineage giúp tìm consumer bị ảnh hưởng. Metadata cần được cập nhật cùng vòng đời dữ liệu; ảnh chụp catalog cũ dần nói sai về pipeline đang chạy.

Khi lấy dữ liệu từ domain khác, nhóm tạo sản phẩm dẫn xuất cần tham chiếu được sản phẩm nguồn và nhận cả metadata mô tả nó. Một chuỗi dẫn xuất có thể đi qua nhiều domain, nên lineage phải lần theo các quan hệ ấy chứ không dừng ở nguồn gần nhất. Nếu chỉ chụp lineage tại một thời điểm, lần đổi schema, chất lượng hay cấu trúc sau đó có thể khiến bản chụp mất chính xác.

Mỗi domain có thể vừa tiêu thụ sản phẩm khác vừa công bố sản phẩm mới. Quyền sở hữu nằm ở nhóm hiểu ý nghĩa và chịu trách nhiệm cho hợp đồng của sản phẩm. Nó không có nghĩa domain phải tự sở hữu từng broker, registry hay processor; nền tảng tự phục vụ có thể cung cấp năng lực dùng chung.



Xem [data mesh và quyền sở hữu theo domain](/vi/notes/messaging/data-mesh-domains-and-data-products/) để hiểu cách sản phẩm nằm trong ranh giới đội nhóm, và [lineage cùng freshness](/vi/notes/messaging/data-observability-freshness-and-lineage/) để theo dõi nguồn gốc và độ mới.

## 4. Snapshot và CDC trả lời hai câu hỏi khác nhau

Consumer mới thường cần trạng thái ban đầu trước khi theo dõi thay đổi. Có thể lấy snapshot rồi tiếp tục bằng Change Data Capture (CDC), tức thu nhận thay đổi đã commit từ log của database.

Sách gọi cách client gửi request rồi nhận một snapshot theo kiểu request–response là tiêu thụ đồng bộ hoặc theo batch. Ví dụ, client dùng ODBC/JDBC để truy vấn một lô dữ liệu từ dịch vụ nguồn. Cách này đơn giản nếu chỉ cần trạng thái tại thời điểm đọc. Nhưng nếu consumer lấy snapshot lần nữa, trừ hai kết quả có thể cho thấy phần chênh lệch hiện tại; ghi đè snapshot cũ thì làm mất lịch sử thay đổi. Cả hai cách đều không khôi phục được mọi lần ghi đã xảy ra ở giữa.

Hãy xét tên khách hàng đổi từ Robert thành Bob lúc 12:01 rồi đổi lại Robert lúc 12:03. Snapshot lúc 12:00 và 12:05 giống nhau. Consumer không thể biết hai sự kiện đã xảy ra; nếu chỉ so chênh lệch giữa hai snapshot, nó thấy không có gì thay đổi. Một API snapshot vẫn có thể hữu ích, nhưng đừng xem nó như luồng sự kiện đầy đủ. Nếu dùng snapshot để giả lập stream từ nguồn không có CDC, contract cần nói rõ độ hạt, độ trễ và khả năng bỏ lỡ trạng thái trung gian.

CDC đọc transaction log hoặc cơ chế tương đương để phát các thay đổi insert/update/delete đã commit. Thay vì chỉ hỏi nguồn “giá trị hiện tại là gì?”, consumer đăng ký nhận các mục mới trong change log. Một connector có thể tạo snapshot ban đầu, ghi lại vị trí log rồi tiếp tục từ vị trí đó; cách bảo đảm tính nhất quán chính xác tùy connector và database. Tài liệu Debezium PostgreSQL hiện hành mô tả snapshot và việc tiếp tục streaming từ vị trí đọc được; hành vi thực tế vẫn phụ thuộc connector, database, quyền, log retention, offsets và cấu hình phục hồi. Nếu connector ngừng lâu đến mức WAL cần thiết không còn, có thể phải snapshot lại. CDC giảm khoảng mù giữa các lần polling nhưng không tự tạo semantics nghiệp vụ hay bảo đảm replay vô hạn; retention của log và luồng vẫn quyết định còn dựng lại được bao xa.

CDC vẫn không tự nói lên ý nghĩa nghiệp vụ. Một record UPDATE inventory SET quantity = 12 nói rằng một hàng đổi giá trị; nó không nhất thiết có nghĩa “đội kho xác nhận 12 đơn vị có thể bán”. Thay đổi có thể đến từ sửa dữ liệu, đồng bộ hoặc thao tác kỹ thuật. Nếu consumer cần sự kiện nghiệp vụ như StockReserved hay StockReleased, domain cần định nghĩa và phát event theo đúng điểm trong quy trình.

| Bản ghi | Nó trả lời điều gì? |
| --- | --- |
| Snapshot | Trạng thái được nhìn thấy tại một thời điểm đọc |
| CDC | Hàng trong database đã thay đổi ra sao |
| Domain event | Sự thật nghiệp vụ nào vừa xảy ra theo contract của domain |

Chúng có thể cùng xuất hiện trong một hệ thống, nhưng không nên gọi CDC là event nghiệp vụ nếu nội dung và thời điểm phát chưa mang semantics đó. Một nền tảng có commit log và retention phù hợp thường hỗ trợ replay/Kappa tốt hơn; connector gửi dữ liệu tới một broker khác không tự tạo lại lịch sử mà nguồn hoặc đích đã bỏ mất.

## 5. Connector giúp vận chuyển dữ liệu; không thay đội sở hữu

Kafka Connect cung cấp runtime để chạy source connector đưa dữ liệu vào Kafka và sink connector đưa dữ liệu ra ngoài. Trong distributed mode, nhiều worker có thể chạy task của connector; task là đơn vị công việc mà connector chia ra. tasks.max đặt mức tối đa được yêu cầu, còn connector có thể tạo ít task hơn nếu nguồn hoặc connector không chia nhỏ được.

Connect hữu ích khi connector có sẵn đã hiểu giao thức nguồn/đích, retry, offset và vận hành cơ bản. Connector cho các database và kho dữ liệu đám mây phổ biến có thể do nhà cung cấp duy trì, đôi khi kèm kế hoạch hỗ trợ; nếu thiếu connector, nhóm nền tảng có thể xây và chia sẻ một connector thay vì để mỗi domain tự viết lại. Simple Message Transformations (SMT) có thể đổi tên field, bỏ một field, thêm metadata nhỏ hoặc chuyển kiểu đơn giản. Join, aggregate, xử lý stateful và quy tắc nghiệp vụ nhiều bước thuộc về stream processor hoặc ứng dụng phù hợp hơn; nhồi chúng vào chuỗi transform ngắn sẽ khó kiểm thử và giải thích.

Connector không tự biến dữ liệu thành sản phẩm. Đội Kho vẫn phải xác định nguồn có thẩm quyền, bảng cần capture, ý nghĩa của từng cột, cách xử lý record lỗi, khóa partition, quyền truy cập và freshness target. Đội nền tảng có thể duy trì connector dùng chung; owner của domain chịu trách nhiệm semantics và cam kết tiêu thụ.

Trong distributed Connect, worker phối hợp chạy task và có thể phân công lại khi thành viên thay đổi. REST API của Connect dùng để tạo, sửa, xem trạng thái connector và task; đội nền tảng có thể đưa cấu hình connector qua quy trình CI/CD để review và triển khai nhất quán. Đây là cách vận hành Kafka Connect, không phải giao diện chuẩn chung cho mọi data product. Connector có sẵn giảm công sức ban đầu, nhưng đội vẫn cần xem ai duy trì plugin, cách nâng phiên bản, quyền truy cập nguồn và mức hỗ trợ khi connector lỗi.

Chương sách minh họa bốn cách bọc Spark cho các nhóm khác nhau: Big Data Integrator dùng giao diện kéo-thả cho kỹ sư tích hợp và chuyên viên phân tích; Sparknado cho kỹ sư dựng DAG theo cú pháp Airflow; Apache Envelope dùng YAML để mô tả DAG mà không cần viết Python/Scala; Splunk SPL to Spark giúp nhóm săn tìm mối đe dọa dùng cú pháp SPL quen thuộc trên dữ liệu log. Tên công cụ là ví dụ của thời điểm sách xuất bản. Bài học thiết kế vẫn còn giá trị: giao diện nên giảm rào cản đúng với công việc của người dùng và giúp họ phản ứng nhanh hơn; lớp bọc dễ dùng không tự bảo đảm pipeline đúng, phục hồi được hay giữ lineage.

Snapshot polling có thể hoạt động với nguồn không có log CDC, nhưng tần suất polling tạo độ trễ và tải truy vấn. Poll quá thường làm tăng tải; poll thưa có thể bỏ qua trạng thái trung gian. Chọn cơ chế theo điều consumer cần biết và khả năng thực tế của nguồn.

Chương sách liệt kê các connector Debezium cho MySQL, MongoDB, PostgreSQL, Oracle, SQL Server, IBM Db2, Cassandra và Vitess. Đây là danh sách theo thời điểm xuất bản, không phải cam kết rằng mọi connector hiện còn được hỗ trợ như nhau; hãy kiểm tra ma trận phiên bản và khả năng của database cụ thể. Sách minh họa Debezium chạy trong Kafka Connect và vẽ Debezium Server gửi dữ liệu tới Redpanda hoặc Pulsar như một runtime thay thế cho một số hệ đích. Đây là ví dụ theo thời điểm xuất bản, không phải ma trận hỗ trợ hiện hành. Runtime khác nhau không làm đổi semantics của dữ liệu nguồn. Connector, runtime và sink phải tương thích phiên bản; delivery/error behavior cũng có thể khác giữa hai đường chạy. Đừng suy từ một sơ đồ cũ rằng mọi connector hiện hỗ trợ mọi nền tảng đích.

Khi một phép biến đổi chạy trong stream processor, sơ đồ DAG của pipeline có thể làm rõ các bước xử lý và hỗ trợ tạo lineage. Biến đổi ẩn bên trong connector thường khó quan sát và khó truy nguyên hơn. Vì vậy, nên đặt logic có state hoặc cần giải thích ở nơi có thể quản lý state, kiểm thử và ghi lại quan hệ đầu vào–đầu ra.

## 6. Biến đổi cần giữ ý nghĩa và ranh giới bảo mật

Trước khi publish, sản phẩm có thể chuẩn hóa đơn vị, lọc dữ liệu không liên quan, làm giàu tên cửa hàng, loại field nội bộ hoặc token hóa dữ liệu nhạy cảm. Mỗi phép biến đổi có thể đổi cách consumer hiểu record; vì vậy cần ghi lại đầu vào, quy tắc và phiên bản logic.

Chuẩn hóa không chỉ là làm dữ liệu “đẹp” hơn. Nếu các domain dùng quy ước khác nhau cho số điện thoại, ngày tháng hay đơn vị đo, mỗi consumer lại phải viết bộ chuyển đổi riêng và dễ hiểu sai. Domain nên áp dụng chuẩn đã được thống nhất trước khi công bố sản phẩm, đồng thời giữ được nguồn gốc để giải thích giá trị đầu ra. Ví dụ sách chuẩn hóa số điện thoại thành một dạng như `1-234-567-8900`; đó là minh họa cho một chuẩn nội bộ, không phải quy tắc định dạng hợp lệ cho mọi quốc gia.

Ví dụ, đổi quantity từ “số vật lý” sang “số có thể bán sau khi trừ hàng giữ chỗ” mà giữ nguyên tên field sẽ làm hợp đồng sai dù schema không đổi. Tương tự, đổi đơn vị từ hộp sang sản phẩm riêng lẻ cần đổi semantics và thường cần biểu diễn rõ trong schema hoặc phiên bản event.

Quyền truy cập nên được thực thi qua identity, ACL hoặc hệ thống policy của nền tảng. Không ghi credential thật vào AsyncAPI hay payload. Hãy giảm dữ liệu đến mức cần cho mục đích consumer; một email hay mã định danh trong log có thể bị sao chép sang topic, lake, backup và nhiều projection.

Schema validation bắt lỗi hình dạng. Nó không chứng minh số tồn đúng với nghiệp vụ hay người tiêu dùng có quyền xử lý từng field. Cần kiểm tra riêng cấu trúc, invariant nghiệp vụ, quyền và đường đi dữ liệu.

Khi xử lý dữ liệu nhạy cảm, các cách làm khác nhau giữ lại những khả năng khác nhau:

| Cách xử lý | Consumer nhận được gì? | Điều cần quản lý |
| --- | --- | --- |
| Tokenization | Thay giá trị bằng token; dịch vụ riêng có thể tra ngược nếu caller được cấp quyền. Token đôi khi giữ định dạng hoặc một phần giá trị để hệ thống cũ dùng được. | Ai được phép tra token? Dịch vụ ánh xạ có được bảo vệ và ghi audit không? |
| Encryption | Thay giá trị bằng ciphertext; có thể giải mã nếu có khóa phù hợp. Định dạng ban đầu thường không được giữ lại. | Ai giữ khóa, cấp quyền, xoay khóa và bảo vệ bản sao? |
| Filtering | Loại hẳn field nhạy cảm khỏi sản phẩm. | Consumer có thực sự không cần field đó cho mục đích đã khai báo không? |

Đừng gộp ba lựa chọn thành một nhãn “đã bảo mật”. Chúng tạo ra khả năng đọc lại, định dạng và rủi ro khác nhau. Sách gợi ý SQL UDF để thực hiện một số phép obfuscation; mã đó phải được kiểm tra như logic bảo mật, không chỉ như hàm tiện ích. Nếu dùng tag FILTERED, TOKENIZED hoặc ENCRYPTED, giải thích tag có nghĩa gì và liên kết tới policy đang áp dụng.

Sách dùng HIPAA và GDPR làm ví dụ về nghĩa vụ bảo vệ dữ liệu, nhưng không phải hướng dẫn tuân thủ đầy đủ. HIPAA Privacy Rule áp dụng cho PHI trong phạm vi các covered entity và business associate được quy định; GDPR định nghĩa dữ liệu cá nhân quanh người đã được nhận diện hoặc có thể nhận diện trực tiếp hay gián tiếp. Vì vậy, không thể quyết định phạm vi pháp lý chỉ bằng tên field hoặc tag trong topic. Hãy để owner và bộ phận privacy/legal xác định luật, mục đích sử dụng, tập dữ liệu, quyền truy cập và thời hạn lưu thực tế. Xem [tóm tắt HIPAA Privacy Rule của HHS](https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html) và [GDPR chính thức trên EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).

Các bộ xử lý như Flink hoặc ksqlDB có thể biến đổi, nối và làm giàu luồng. SQL giúp nhiều kỹ sư diễn đạt pipeline dễ đọc hơn, nhưng không làm một phép join stateful trở nên miễn phí: processor vẫn phải giữ state, xử lý thời gian, lỗi, checkpoint và phục hồi. User-defined function (UDF) hữu ích khi biểu thức có sẵn không đủ, nhưng mã tùy chỉnh làm tăng yêu cầu về kiểm thử, triển khai, tương thích và bảo mật. Tên sản phẩm và ví dụ trong sách phụ thuộc thời điểm xuất bản; hãy xem chúng như các loại công cụ, rồi đối chiếu tài liệu phiên bản bạn định dùng.

Mô hình SaaS stream processor trong chương che giấu engine bên dưới một giao diện SQL. Connector đọc từ nguồn hoặc ghi ra sink; stream biểu diễn luồng dữ liệu; pipeline dùng SQL để join, aggregate và công bố stream mới. Với Flink, sách minh họa việc ghép derivative từ nhiều domain, rồi publish kết quả để domain khác dùng hoặc lưu bản sao gần consumer. Tự phục vụ như vậy có thể giảm nhu cầu mỗi domain tự cấp hạ tầng và viết code chuyên biệt, nhưng không xóa trách nhiệm theo dõi state, quyền, chi phí và lỗi.

Sách đối chiếu Flink xử lý event với Spark Structured Streaming theo micro-batch độ trễ thấp. Đây là mô tả kiến trúc tại thời điểm viết sách, không phải kết luận chung cho mọi phiên bản hiện tại. Một processor cũng có thể nối nhiều nền tảng khi connector hỗ trợ, nhưng khả năng đọc dữ liệu từ broker không có commit log không đồng nghĩa có thể replay lịch sử đầy đủ như với log được giữ lại. Hãy đánh giá connector, semantics, recovery và phạm vi hỗ trợ cụ thể thay vì gọi một hệ thống “platform-agnostic” chỉ vì nó có nhiều đầu nối.

Chương này mô tả Flink nối nhiều nền tảng, còn ksqlDB xây pipeline SQL trên Kafka. Đây là ranh giới sản phẩm cần kiểm tra theo phiên bản: tài liệu Confluent hiện hành vẫn mô tả ksqlDB là lớp xử lý trên Kafka Streams, không phải engine trung lập cho mọi broker.

Một giao diện SQL có thể giúp domain tạo source/sink connector, khai báo stream/table và lưu câu lệnh pipeline thành file để promote từ development sang staging rồi production. Đây là lợi ích về workflow và review, không phải SQL tự làm pipeline portable giữa các engine. UDF mở rộng biểu thức bằng mã như Java trong ví dụ sách; hãy giữ chúng nhỏ, đặt tên và kiểu đầu vào/đầu ra rõ, rồi triển khai đúng phiên bản mà processor hỗ trợ.

Trong ví dụ ksqlDB, một lệnh `CREATE SOURCE CONNECTOR` nối Debezium với MySQL; `CREATE SINK CONNECTOR` có thể ghi topic ra S3. Làm cả pipeline trong một CLI giảm việc chuyển giữa nhiều công cụ, nhưng cấu hình vẫn phải xác định quyền, host, task và định dạng đích. Ví dụ sách có trường user/password và AWS key dạng minh họa; không đưa secret thật vào file SQL hay repository. Luồng cấu hình connector qua code review và kho secret phù hợp vẫn cần thiết.

`EMIT CHANGES` trong ví dụ ksqlDB yêu cầu truy vấn đẩy các kết quả mới liên tục tới consumer. Đây là push query không có điểm kết thúc; pull query chỉ trả kết quả hữu hạn khi được gọi. Consumer cần hiểu họ đang đăng ký một luồng cập nhật hay đang hỏi một ảnh chụp để tránh coi kết quả snapshot là dòng sự kiện.

Sách trình bày ksqlDB như SQL layer trên Kafka Streams, tạo cấu trúc kiểu stream/table từ topic và hỗ trợ join, aggregate cùng connector source/sink trong cùng giao diện. Ví dụ sách giới hạn deployment vào một Kafka cluster, khác với processor được thiết kế để nối nhiều nền tảng. Đây là mô tả công cụ tại thời điểm xuất bản; đừng suy ra SQL chung sẽ tự chạy trên mọi broker hay engine. Khi domain thiếu kỹ năng Java, nhóm nền tảng có thể viết và duy trì UDF dùng chung thay vì yêu cầu mỗi domain tự triển khai mã tùy chỉnh.

## 7. Schema mô tả hình dạng; serialization mô tả cách truyền byte

Schema cho biết tên field, kiểu, giá trị bắt buộc và đôi khi điều kiện cấu trúc. Ví dụ JSON Schema trong sách liệt kê từng field và kiểu dữ liệu, rồi có danh sách `required`; điều đó kiểm tra sự hiện diện/hình dạng chứ chưa chứng minh phép đo đúng nghĩa nghiệp vụ. Serialization chuyển record thành bytes để gửi và đọc. Hai khái niệm liên quan nhưng không đồng nhất.

JSON thường dễ xem bằng mắt và được hỗ trợ rộng. Avro và Protocol Buffers dùng schema để biểu diễn dữ liệu gọn hơn và hỗ trợ code sinh tự động; chúng cần quy trình quản lý schema và compatibility rõ hơn. Parquet và ORC thường phù hợp lưu trữ cột và truy vấn phân tích theo lô. Không nên kết luận chúng “không dùng được cho streaming”; câu hỏi là consumer nhận từng message hay nhận file/batch, và hệ thống lưu trữ tối ưu cho kiểu đọc nào.

Bảng dữ liệu COVID trong sách minh họa một schema cần mô tả cả thực thể lẫn phép đo: quốc gia, mã quốc gia, ngày, ID bản ghi và các số liệu ca mới, tử vong, hồi phục, tổng số. Nếu bên phát gọi một cột là NewDeaths nhưng consumer hiểu đó là tổng tích lũy, hai phía vẫn parse được dữ liệu mà không interoperable về ngữ nghĩa. Hãy thống nhất tên, kiểu và ý nghĩa trước khi chọn JSON, Avro hay Protocol Buffers.

Schema compatibility có phạm vi cụ thể. Chẳng hạn, Confluent Schema Registry có các chế độ backward, forward, full và transitive, với quy tắc tùy schema format và cấu hình. “Backward-compatible” cần nói rõ reader/writer nào được hỗ trợ. Compatibility checker không biết availableUnits có bị đổi từ số vật lý sang số có thể bán hay không.

Trong AsyncAPI, `messages` mô tả envelope của một message, còn `schemas` mô tả cấu trúc payload nằm bên trong envelope đó. `headers` có thể chứa metadata như correlation ID; `payload` có thể khai báo schema ngay trong YAML hoặc tham chiếu bằng `$ref` tới định nghĩa khác. Ví dụ sách tách message `covidapi` khỏi schema `covidapi`, rồi dùng `schemaFormat` để nói payload được serialize bằng Avro. Một `$ref` tới Schema Registry giúp consumer tìm schema và phiên bản; registry có thể áp dụng compatibility policy, nhưng URL tham chiếu không tự cấp quyền đọc, bảo đảm registry luôn sẵn sàng hay kiểm tra ý nghĩa nghiệp vụ.

Hãy chốt key và thời gian bên cạnh payload. Ví dụ tồn kho có thể dùng key storeId + sku để thay đổi của cùng một cặp thường ở cùng partition và consumer cập nhật cùng entity. Đây là lựa chọn về grouping và thứ tự theo key, không phải bảo đảm thứ tự toàn cục. Nếu một key nóng chiếm phần lớn lưu lượng, partition đó có thể quá tải.

## 8. AsyncAPI làm giao diện async nhìn thấy được

AsyncAPI mô tả các thành phần của giao tiếp bất đồng bộ như server, channel, message và operation. Sách dùng AsyncAPI 2.2.0; ví dụ dưới đây dùng cấu trúc AsyncAPI 3.0.0 để phản ánh spec đã đối chiếu. Ở v3, channel/message được khai báo tách khỏi operation; operation trỏ tới channel và dùng action send hoặc receive.

AsyncAPI là một interface definition language (IDL) mã nguồn mở để mô tả API bất đồng bộ theo cách không phụ thuộc ngôn ngữ lập trình. Một file YAML có thể giúp producer và consumer thống nhất điểm kết nối, message và cách trao đổi; domain đăng ký file đó vào catalog để người dùng tìm và đăng ký dùng sản phẩm. Tool có thể đọc hợp đồng để sinh client hoặc trang tài liệu HTML cho catalog. Những bước tự động như tạo connector vẫn cần ứng dụng hoặc dịch vụ gọi API thực hiện; chỉ viết YAML không tự tạo topic, kết nối hay quyền truy cập.

Hình 4-13 đặt cấu trúc này cạnh OpenAPI: tác giả mượn cách tiếp cận hợp đồng máy đọc được và catalog tự phục vụ, nhưng hai tài liệu mô tả hai kiểu tương tác khác nhau. Hình ghi OpenAPI 3.0 và AsyncAPI 2.0; ví dụ YAML tiếp theo dùng AsyncAPI 2.2.0, còn mẫu trong note này dùng 3.0.0. Vì vậy hãy xem hình như so sánh khái niệm, không chép cấu trúc phiên bản này sang phiên bản khác.

Đây là ví dụ rút gọn cho ứng dụng đội Kho publish record tồn kho:

~~~yaml
asyncapi: 3.0.0
info:
  title: Inventory stock-level events
  version: 1.0.0
  description: >
    Owner: Inventory domain. Reports the latest sellable quantity after a
    committed stock change. Target freshness: 60 seconds.
defaultContentType: application/json
servers:
  production:
    host: kafka.example.com:9092
    protocol: kafka
channels:
  stockLevel:
    address: inventory.stock-level.v1
    messages:
      StockLevelChanged:
        name: StockLevelChanged
        title: Sellable stock level changed
        payload:
          type: object
          required:
            - eventId
            - storeId
            - sku
            - availableUnits
            - sourceRevision
            - occurredAt
          properties:
            eventId:
              type: string
            storeId:
              type: string
            sku:
              type: string
            availableUnits:
              type: integer
              minimum: 0
            sourceRevision:
              type: integer
              minimum: 1
            occurredAt:
              type: string
              format: date-time
operations:
  publishStockLevel:
    action: send
    channel:
      $ref: '#/channels/stockLevel'
    messages:
      - $ref: '#/channels/stockLevel/messages/StockLevelChanged'
    summary: Publish a committed sellable-stock change
~~~

send được đọc từ góc nhìn ứng dụng được mô tả: ứng dụng đội Kho gửi message lên channel. Nếu mô tả ứng dụng Bổ sung hàng, operation tiêu thụ sẽ là receive. Cần kiểm tra phiên bản spec và generator của dự án; cú pháp v2 đặt publish/subscribe trong channel item nên không thể chép nguyên mẫu cũ vào file v3.

Tài liệu này giúp reviewer thấy địa chỉ topic, message, payload và chiều hoạt động. Nó không tự tạo topic, cấp ACL, xác nhận compatibility trong registry, thực thi freshness SLO, hay chứng minh availableUnits có cùng nghĩa giữa producer và consumer. Owner, retention, key strategy, lineage, cách cấp quyền và dashboard cần được liên kết hoặc công bố trong catalog/hệ thống tương ứng.

### Channel mô tả nơi consumer nhận message

Trong ví dụ của sách, channel `covid` trùng với tên Kafka topic. Operation `subscribe` nói ứng dụng được mô tả sẽ đọc topic; ví dụ chỉ công bố phía consumer nên không có operation `publish`. Nếu viết hợp đồng cho producer, cần mô tả chiều gửi. Trong AsyncAPI 3, hai chiều được thể hiện bằng action `receive` và `send` theo góc nhìn ứng dụng. Extension `x-confluent-cloud-security` trong ví dụ là phần mở rộng riêng của Confluent, không phải trường bảo mật dùng chung cho mọi Kafka cluster. Phần mô tả channel có thể trỏ đến schema/message và security scheme; mỗi tham chiếu cần dẫn đến định nghĩa thực sự.

Một điểm cần tách bạch trong ví dụ: `correlationId` trỏ tới một trường message để nối/truy vết các message cùng luồng. Sách dùng `CountryCode` và gợi ý nó có thể làm Kafka key. Hai khái niệm không đồng nhất: correlation ID giúp truy vết; Kafka record key ảnh hưởng cách record được phân partition theo partitioner. Một hệ thống có thể cố ý dùng cùng giá trị cho cả hai vai trò, nhưng hợp đồng phải nói rõ và producer phải thực sự đặt Kafka key. [AsyncAPI định nghĩa correlation ID](https://www.asyncapi.com/docs/reference/specification/v3.0.0#correlationidObject) riêng; [Kafka ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) mô tả key là đầu vào cho chọn partition khi không chỉ định partition trực tiếp.

Một document hoàn chỉnh thường dùng các phần theo vai trò: info giới thiệu API; servers nêu môi trường và giao thức; channels đặt địa chỉ cùng message; operations mô tả ứng dụng gửi hay nhận; components cho cấu trúc có thể tái sử dụng; bindings bổ sung chi tiết riêng cho Kafka. externalDocs có thể trỏ tới catalog, dashboard, lineage hay hướng dẫn cấp quyền. Có thể tham chiếu schema bên ngoài, chẳng hạn schema registry, nhưng tham chiếu đó chỉ giải quyết việc tìm schema chứ không tự bảo đảm registry luôn sẵn sàng hoặc consumer có quyền đọc.

Trong các ví dụ của sách, `info` đặt tên và phiên bản sản phẩm, phần mô tả, license và thông tin hỗ trợ; `externalDocs` trỏ tới trang giải thích hoặc URL mà consumer có thể mở để tìm thêm thông tin. `tags` giúp nhóm những data product liên quan; tác giả xem đây là nền để kết nối metadata thành quan hệ ngữ nghĩa ở chương sau. Các mục này làm hợp đồng dễ tìm và hiểu hơn, nhưng chỉ có tác dụng nếu catalog thực sự nhập và lập chỉ mục chúng.

Message có thể có headers và payload. Headers mang metadata phục vụ giao thức hoặc ứng dụng; payload mang dữ liệu chính. correlationId giúp nối các message cùng luồng xử lý, còn Kafka binding có thể khai báo key dùng để định tuyến hoặc nhóm record. Components/messages và components/schemas cho phép tái sử dụng định nghĩa qua $ref; code generator có thể tạo types hoặc phần khởi đầu của client từ hợp đồng. Generated code vẫn không biết quy tắc nghiệp vụ và không chứng minh producer phát message đúng lúc.

Trong phần `components`, sách tách các object có thể tái sử dụng thành `messages`, `schemas`, `securitySchemes`, `messageTraits` và `operationTraits`. Chúng chưa trở thành hành vi của API chỉ vì có mặt trong YAML: channel/operation/message phải tham chiếu tới chúng bằng `$ref` hoặc trait. Message là lớp bao ngoài payload; schema xác định dữ liệu mà ứng dụng parse. Kafka `bindings` bổ sung trường giao thức riêng như key và `bindingVersion`, còn channel cho biết topic nào đang được mô tả. Binding không tạo topic hay tự cấu hình broker; nó là thông tin cho công cụ và người đọc hợp đồng.

Security schemes mô tả cách một ứng dụng xác thực/kết nối; chúng không phải nơi lưu username, password, API key hay secret thật. Các ví dụ ở trang này liệt kê username/password, certificate, API key, OAuth 2 và OpenID như những lựa chọn; chương chỉ triển khai username/password để minh họa. `securitySchemes` khai báo loại xác thực, còn phần `description` trong ví dụ chứa đoạn cấu hình mà client đọc để kết nối. Đoạn mô tả tự do không phải trình kiểm tra hay cấu hình được broker thực thi. Ví dụ dùng biến thay cho credential thật; note công khai cũng chỉ nên chứa tên biến/placeholder. Consumer xin quyền, owner duyệt, rồi hệ thống cấp identity/secret qua kênh được bảo vệ. Đưa key/secret thật vào YAML, catalog hoặc generated docs có thể làm lộ quyền truy cập. Khi có thể, tự động hóa việc cấp credential bằng identity, ACL và secret manager thay vì gửi chuỗi bí mật thủ công.

Các tag như QUALITY_VERIFIED hoặc TOKENIZED có thể giúp tìm kiếm, nhưng tag chỉ là metadata do người khai báo. Để tuyên bố chất lượng hoặc độ mới, cần ghi định nghĩa, ngưỡng, phép đo, thời gian quan sát và nơi xem kết quả; nhãn không thay cho kiểm tra hay giám sát.

Ví dụ Kafka trong sách mô tả server bằng địa chỉ, protocol và security scheme, rồi đặt `defaultContentType` là JSON; Avro và Protocol Buffers là các lựa chọn khác được nhắc đến. Phần security dùng tên `SASL_SSL` cùng cơ chế `PLAIN`: cần hiểu đây là SASL authentication chạy trên kết nối SSL/TLS, còn `PLAIN` không tự mã hóa mật khẩu. Tài liệu Kafka hiện hành khuyến cáo chỉ dùng SASL/PLAIN qua TLS. AsyncAPI chỉ ghi cấu hình mà ứng dụng dự định dùng; broker listener và client phải được cấu hình khớp, còn credential phải lấy từ secret manager. [Kafka security overview](https://kafka.apache.org/44/security/security-overview/) và [SASL authentication](https://kafka.apache.org/44/security/authentication-using-sasl/) xác nhận ranh giới này.

`messageTraits` và `operationTraits` gom metadata dùng chung để generator áp dụng khi tạo client. Ví dụ traits có thể thêm header/correlation ID chuẩn cho message, hoặc cấu hình Kafka `groupId` và `clientId` cho operation. AsyncAPI Generator có thể dựng mã client theo ngôn ngữ và nền tảng được khai báo. Generated code là điểm khởi đầu: vẫn cần kiểm tra group ID, quyền, retry, commit offset và hành vi lỗi trước khi chạy production; trait không tự bảo đảm runtime được cấu hình đúng.

Trang này mở đầu việc gắn data tag vì chất lượng và bảo mật khó quy về một điểm số duy nhất. Consumer có thể cần sản phẩm nguyên bản hoặc bản đã chuẩn hóa/làm giàu từ cùng nguồn; tag giúp họ nhận ra loại sản phẩm và biết cần xin quyền gì. Bảng tag cùng định nghĩa cụ thể bắt đầu ở trang kế tiếp, thuộc block R0097.

### Tag chất lượng và bảo mật giúp consumer chọn đúng sản phẩm

Các tag dưới đây là từ vựng gợi ý trong sách, không phải taxonomy mà AsyncAPI bắt buộc. Chúng giúp consumer hiểu dữ liệu đã được xử lý ra sao và cần lưu ý gì khi nhận:

| Nhóm | Tag | Ý nghĩa trong ví dụ của sách |
|---|---|---|
| Chất lượng | `RAW` | Dữ liệu thô lấy từ nguồn. |
| Chất lượng | `STANDARD` | Đã chuyển đổi để đáp ứng các chuẩn định dạng. |
| Chất lượng | `ENRICHED` | Đã chuẩn hóa định dạng và làm giàu thêm thông tin. |
| Bảo mật | `FILTERED` | Thông tin nhạy cảm đã bị lọc/bỏ đi, hoặc payload không có dữ liệu nhạy cảm. |
| Bảo mật | `TOKENIZED` | Giá trị nhạy cảm được thay bằng token và có thể khôi phục qua cơ chế tra cứu được bảo vệ. |
| Bảo mật | `ENCRYPTED` | Có thể giải mã về giá trị gốc nếu có khóa phù hợp. |

Cùng một nguồn có thể tạo sản phẩm `RAW` và `ENRICHED`; domain tiêu thụ chọn sản phẩm phù hợp rồi xin quyền truy cập. `STANDARD` chỉ nói dữ liệu đáp ứng chuẩn định dạng được nêu, không đồng nghĩa với “đúng nghiệp vụ” hay “chất lượng cao” trong mọi use case. Tag là metadata khai báo, không chứng minh biến đổi hoặc biện pháp bảo vệ đã chạy đúng. Hãy ghi định nghĩa ở một nơi consumer mở được, đồng thời kiểm tra policy, token lookup, mã hóa, khóa và dữ liệu thực tế. Nếu tag `FILTERED` có nghĩa là trường bị loại, hãy nêu trường nào và lý do; nếu mang nghĩa không có dữ liệu nhạy cảm từ đầu, cũng phải nói rõ. Không để một tag có nhiều cách hiểu giữa các domain.

### Throughput giúp consumer ước lượng khả năng phục vụ

Throughput trả lời dữ liệu đến với consumer nhanh đến đâu và topic đang gần giới hạn nào. Sách đo bằng megabyte mỗi giây (MB/s), đối chiếu dimension đổi chậm với clickstream nhanh, rồi minh họa tag `throughput` có giá trị `10/mbps` cùng URL mô tả cấu hình topic, chẳng hạn số partition. Cách viết `10/mbps` trong ví dụ dễ lẫn megabyte với megabit; hợp đồng thực tế phải ghi đơn vị chính xác, khoảng thời gian đo, điểm đo (producer, broker hay consumer), và đó là tốc độ trung bình hay đỉnh. URL nên dẫn tới cách đo và cấu hình hiện hành. Con số mô tả một quan sát/khả năng đã xác định, không phải cam kết vô thời hạn nếu không có SLO, tải thử và điều kiện vận hành đi kèm.

### Đăng ký, lineage và phiên bản

Sau khi định nghĩa giao diện, domain cần đăng ký sản phẩm trong catalog hoặc một nơi discoverable mà consumer thực sự dùng. Hãy liên kết AsyncAPI, schema registry, nguồn, tài liệu semantics, owner, lineage, hướng dẫn truy cập và dashboard. Nếu sản phẩm được dựng từ output của sản phẩm ở nhiều domain, ghi từng quan hệ đầu vào và cách biến đổi để consumer lần ngược đệ quy từ kết quả tới nguồn gốc; chỉ ghi tên topic trực tiếp có thể làm mất chuỗi phụ thuộc. Sách gợi ý đặt liên kết nguồn trong tag hoặc URL để catalog đi tiếp tới metadata của sản phẩm upstream.

Phiên bản schema và phiên bản data product trả lời những câu hỏi khác nhau. Schema version nhận diện cấu trúc; product version còn có thể bao gồm semantics, key, retention, freshness, quyền và cách khởi tạo consumer. Ví dụ của sách đặt sản phẩm ở phiên bản `0.0.1`, mô tả nó đang preview và cảnh báo có thể còn thay đổi phá vỡ tương thích, nên không dùng cho production. Đó là tín hiệu trạng thái trong ví dụ, không tự định nghĩa quy tắc semantic versioning cho mọi tổ chức. Khi contract hoặc pipeline thay đổi, changelog nên nêu cả cập nhật schema, ETL và nguồn gốc dữ liệu để consumer đánh giá tác động; nếu thay đổi phá hợp đồng, phải thông báo, cho consumer thời gian nâng cấp và giữ đường đọc lịch sử cần thiết. Chỉ tăng số trong URL/topic không tự làm thay đổi an toàn.

### Đo lời hứa freshness

Freshness cần có mốc bắt đầu và kết thúc rõ. Với ví dụ này, ta có thể đo từ thời điểm nguồn commit đến lúc record dùng được tại topic; nếu lời hứa là “consumer nhìn thấy”, phải đo thêm thời điểm consumer thực sự xử lý. Độ trễ connector, độ trễ broker và consumer lag là các thành phần khác nhau, nên một metric đơn lẻ không chỉ ra nơi tắc.

Giả sử thay đổi commit lúc 10:00:00 và consumer đọc được lúc 10:00:38: lần này đạt mục tiêu 60 giây. Nếu worker mất kết nối nguồn và record chỉ tới topic sau 95 giây, sản phẩm đã trượt SLO dù schema hợp lệ. Dashboard nên tách lag nguồn/connector, thời gian publish, consumer lag, số record lỗi và tỷ lệ quarantine; alert cần chỉ ra owner và cách xử lý. Không thể kết luận “dữ liệu real-time” chỉ từ việc pipeline dùng stream.

Consumer cũng cần biết có bao nhiêu domain đang dùng sản phẩm, lỗi/SLA hiện tại ra sao, sản phẩm còn hoạt động không, outage đã kéo dài bao lâu và khi nào dự kiến phục hồi. Số consumer cho biết mức độ phổ biến/phụ thuộc, không phải chất lượng. Throughput/bandwidth giúp thấy topic có đang gần công suất tối đa không. Hãy đưa monitoring link trong catalog hoặc AsyncAPI tới số liệu đang sống và định nghĩa metric/SLO rõ ràng. Nếu consumer cần uptime 99.999% nhưng product chỉ đạt 99.9%, chênh lệch đó có thể đòi hỏi một sản phẩm hoặc mức dịch vụ riêng; tag không thể tự nâng bảo đảm. Consumer cần có thể đăng ký alert cho các metric và nhận sự cố đủ sớm để ứng phó. Cho phép truy vấn/alert tự động giúp các domain điều phối sự cố mà không phải tự đọc thủ công từng dashboard.

### Chương 4 ghép các bước thành một vòng đời data product

Tóm lại, domain xác định yêu cầu, kết nối/ingest nguồn, biến đổi dữ liệu rồi công bố contract AsyncAPI. Contract có thể nuôi catalog, sinh tài liệu/client và giúp consumer tự phục vụ; các bước tích hợp hoặc cấp connector vẫn do platform/tooling thực thi. Metadata về version, tag, lineage, throughput và monitoring cho consumer biết sản phẩm thực sự có thể đáp ứng gì. Đây là quy trình thiết kế của chương, không phải bảo đảm rằng chỉ cần xuất một file YAML là đã có data mesh hoàn chỉnh.

## 9. Consumer cần biết cách bắt đầu, tiếp tục và phục hồi

Consumer mới thường cần dựng trạng thái cục bộ ban đầu, rồi theo dõi thay đổi mới. Có thể cung cấp snapshot qua API/bảng riêng và một stream thay đổi; khi đó contract phải nêu cách đồng bộ snapshot với vị trí bắt đầu đọc log. Nếu bắt đầu stream trước snapshot mà không có quy tắc hợp nhất, consumer có thể ghi đè trạng thái mới bằng snapshot cũ.

Consumer đã đọc một phần cần checkpoint vị trí đã xử lý. Nếu nó ghi vào database rồi chết trước khi commit offset, message có thể được xử lý lại. Consumer nên thiết kế cập nhật idempotent hoặc dùng transaction/inbox phù hợp với ranh giới hệ thống. Xem [idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) để theo dõi retry chi tiết.

Sản phẩm phải nói rõ retention và replay. Nếu log chỉ giữ bảy ngày mà consumer vắng mặt mười ngày, consumer có thể phải nạp snapshot lại. Lịch sử đầy đủ có thể được lưu ở lake hoặc kho phân tích khác, nhưng đó là giao diện và SLO riêng. Topic compacted chỉ giữ giá trị mới nhất theo key không tương đương log đầy đủ cho mọi mục đích audit.

Quyền đọc cũng thuộc consumption flow. Consumer cần biết cách yêu cầu quyền, identity nào được dùng, topic nào được cấp và ai duyệt. Public contract không nên chứa secret; quyền thực tế nằm ở hệ thống xác thực và policy.

## 10. Số partition và key ảnh hưởng đến khả năng phục vụ

Partition cho phép topic chia tải ghi/đọc và consumer group xử lý song song. Nhưng thêm partition không tự làm mọi consumer nhanh hơn: throughput phụ thuộc producer, broker, số consumer hoạt động, cách xử lý, I/O và phân bố key.

Trong ví dụ, key storeId + sku giữ thay đổi của cùng một mặt hàng tại cùng cửa hàng trong một partition, nhờ vậy consumer cập nhật trạng thái theo thứ tự trong partition. Nếu chỉ dùng sku, SKU bán chạy toàn quốc có thể dồn tải vào một key; nếu bỏ key, các thay đổi cùng entity có thể được xử lý đồng thời ở nhiều nơi.

Chọn partition bằng cách đo throughput trên cấu hình gần production, kiểm tra skew, replication, số consumer và chi phí. Công thức ước lượng trong sách là heuristic dựa trên throughput quan sát, không phải quy luật phổ quát. Thêm partition sau khi có dữ liệu cũng có thể ảnh hưởng mapping key-to-partition và thứ tự tương đối khi producer/consumer triển khai khác thời điểm.

Heuristic đó lấy giá trị lớn hơn giữa throughput đích chia cho throughput producer đo được trên một partition, và throughput đích chia cho throughput consumer đo được trên một partition: max(t/p, t/c). t là tốc độ mục tiêu; p và c phải đo trên workload gần thực tế. Ví dụ trong sách đặt mục tiêu 3 MB/s, producer ghi được 1 MB/s trên mỗi partition, còn ba consumer mỗi consumer xử lý 1 MB/s: max(3/1, 3/3) = 3 partition. Tác giả gợi ý có thể dự phòng 5–6 partition nếu dự kiến lưu lượng tăng; đó là quyết định capacity có chủ đích, không phải kết quả bắt buộc của công thức. Dùng phép tính làm điểm bắt đầu rồi benchmark; skew, kích thước record, replication, processor và phần cứng có thể làm phép chia này sai xa.

Trong mô hình minh họa của sách, key được băm/ánh xạ để chọn partition; cách viết key % p chỉ là giản lược, vì partitioner và cấu hình thực tế quyết định phép ánh xạ. Key có nhiều giá trị khác nhau và phân bố đều thường giúp tránh dồn tải, nhưng cardinality cao tự nó không bảo đảm cân bằng. Hãy đo phân bố key thật và tìm hot key: một vài partition quá tải có thể làm chậm cả pipeline phía sau.

## 11. Stream, warehouse và mô hình phân tích có vai trò khác nhau

Ứng dụng giao dịch (OLTP) cần xử lý thao tác nhỏ và cập nhật nhanh; database vận hành thường giữ trạng thái hiện tại để phục vụ công việc hằng ngày. Warehouse/OLAP gom dữ liệu lịch sử để đọc, nối, tổng hợp và chạy báo cáo. Tách hai workload giúp truy vấn phân tích không cạnh tranh trực tiếp tài nguyên với thao tác phục vụ khách hàng. Warehouse cũng cho phép hỏi dữ liệu tùy ý và chạy báo cáo định kỳ mà không làm gián đoạn hệ thống vận hành.

Trong ETL truyền thống, dữ liệu được trích từ nhiều nguồn, đưa vào staging—thường là data lake—để xử lý bằng job batch hoặc hệ thống xử lý song song khối lượng lớn (MPP), rồi nạp vào warehouse. ETL có thể chuẩn hóa và phi chuẩn hóa dữ liệu để truy vấn phân tích nhanh. Data mesh không đòi xóa bỏ các bước này: consumer dùng giao diện ổn định của data product; quy trình ETL bên trong thuộc trách nhiệm domain và không nhất thiết phơi ra cho consumer.

Một cách tổ chức warehouse là star schema: bảng fact ở giữa ghi nhận giao dịch/phép đo và các khóa tham chiếu tới dimension; dimension mô tả thực thể như thời gian, sản phẩm, cửa hàng hay khách hàng. Fact và dimension cần một grain rõ: một dòng fact là một lần đổi tồn kho, một lần thanh toán hay một snapshot mỗi giờ? Khi thuộc tính mô tả sản phẩm thay đổi, tách dimension khỏi fact giúp cập nhật ngữ cảnh mà không phải viết lại toàn bộ giao dịch. Mô hình phi chuẩn hóa có thể giúp truy vấn nhanh hơn, nhưng cần ETL giữ các bản sao thuộc tính nhất quán.

Fact và dimension không thay đổi cùng tốc độ. Giỏ hàng có thể đổi liên tục; thông tin sản phẩm thường đổi chậm hơn; hồ sơ khách hàng có thể hiếm khi đổi hoặc được làm giàu từ nguồn ngoài. Không nên giả định mọi dimension là tĩnh.

Nếu dimension thay đổi, báo cáo lịch sử cần biết dùng giá trị hiện tại hay giá trị có hiệu lực lúc fact xảy ra. Ví dụ cửa hàng chuyển vùng từ Bắc sang Trung. Gắn mọi giao dịch cũ vào vùng hiện tại làm thay đổi lịch sử báo cáo. Đây là lý do cần semantics “as of” và chính sách lưu biến động dimension (slowly changing dimension) khi use case cần.

CDC của dimension giúp tái dựng lịch sử chỉ khi log đủ đầy, thứ tự/thời gian được xử lý đúng và phép biến đổi giữ phiên bản cần thiết. Materialized view lưu kết quả tính trước để đọc nhanh nhưng cần cập nhật/refresh; regular view thường tính khi truy vấn. Chọn cách nào phụ thuộc freshness, chi phí ghi và workload đọc.

Một log sự kiện có thể được replay để dựng projection dimension mới, như cách tiếp cận Kappa, nếu lịch sử còn đủ và phép dựng lại hiểu đúng phiên bản/định nghĩa đã phát. Trong streaming mesh, dimension cũng có thể được công bố thành data product; consumer tra thuộc tính tại thời điểm fact xảy ra bằng event time và lịch sử thay đổi thay vì chỉ dùng snapshot được chụp theo lịch. Chương này nhắc đến SCD Type 6 như một cách kết hợp nhiều góc nhìn lịch sử trong warehouse; tên loại không thay thế quyết định quan trọng hơn: với mỗi fact, người đọc cần thấy giá trị dimension hiện tại, giá trị tại thời điểm fact xảy ra, hay cả hai. Nếu nguồn chỉ giữ trạng thái mới nhất thì không thể suy ra chính xác các giá trị cũ đã bị ghi đè.

Một materialized view lưu trước kết quả truy vấn và được cập nhật liên tục, nhờ vậy đọc nhanh hơn; regular view thường chạy truy vấn khi được gọi và không lưu sẵn kết quả. View thường thiên về phản hồi đồng bộ, còn materialized view có độ trễ cập nhật bất đồng bộ. Một cách triển khai tương tự là sao chép thay đổi từ database chủ sang database phục vụ đọc qua WAL; bản đọc có thể đóng vai trò replica dự phòng và nhận cập nhật trước khi failover. Bản đọc được tính/cập nhật bất đồng bộ nên có thể trễ so với bản nguồn. Đây là đánh đổi giữa giảm tải truy vấn lên nguồn và chấp nhận freshness khác nhau; không nên gọi hai bản đồng nhất tức thời chỉ vì chúng có cùng schema.

Các Hình 4-10 đến 4-12 phân biệt hai cách dùng cùng một nguồn thay đổi. Ở bản sao active/passive, transaction được ghi vào WAL của database active rồi được áp dụng ở database passive; bản sao này có thể phục vụ đọc hoặc tiếp quản khi active hỏng, nhưng replication bất đồng bộ nên nó có thể chậm hơn nguồn. Với CDC, Debezium đọc WAL nhưng phát thay đổi sang Kafka thay vì áp dụng trực tiếp vào database passive. Từ topic đó, nhiều consumer có thể dựng projection riêng: ví dụ bảng/materialized view trong ksqlDB và một database passive được Flink cập nhật. Đây là các bản chiếu độc lập; độ trễ, checkpoint và cách dựng lại của mỗi nhánh cần được theo dõi riêng. Hãy phân biệt “đọc nhanh từ bản đã tính trước” với “mọi bản chiếu luôn đồng nhất tức thì”.

Chương đặt mô hình này vào Domain-Driven Design: sự kiện tương tác giữa các entity, gắn với thời gian và trạng thái, là fact; các sự kiện tạo, sửa, xóa entity và quan hệ của nó là dimension. Vì vậy, một fact stream thường append-only còn dimension stream thường mang thay đổi từ CDC. Pipeline ETL ghép dimension phù hợp vào fact để tạo dữ liệu phân tích. Chẳng hạn, khi phân tích lượt nhấp của khách, ta có thể cần hồ sơ tại đúng thời điểm lượt nhấp xảy ra; nối mọi lượt nhấp với hồ sơ mới nhất sẽ khiến lịch sử trông như thể khách đã luôn có thông tin hiện tại. Với dữ liệu huấn luyện mô hình, lưu trạng thái dimension cùng sự kiện giúp giữ đúng bối cảnh đã dùng. “Append-only fact” là mô hình sách đề xuất cho luồng này, không phải lời khẳng định mọi hệ thống đều không bao giờ phát sự kiện sửa sai.

Sách cũng chuyển trách nhiệm tra cứu point-in-time vào sản phẩm dimension: thay vì tạo sẵn snapshot SCD Type 6 theo từng khoảng rồi để mỗi consumer tự viết logic tra cứu, sản phẩm có thể cung cấp một giao diện chuẩn hóa nhận thời điểm cần hỏi. Điều này gom logic dùng chung về phía owner, nhưng chỉ đúng nếu stream còn đủ lịch sử, thứ tự và phiên bản để trả lời câu hỏi quá khứ.

Một sản phẩm có thể cung cấp stream cho xử lý nhanh, bảng snapshot để khởi động consumer và file cột cho phân tích lịch sử. Các giao diện ấy cần cùng owner và lineage để consumer hiểu chúng khác nhau về độ mới và semantics. Trong ví dụ của sách, domain phân tích chịu trách nhiệm phục vụ lượng dữ liệu lịch sử lớn qua giao diện đã công bố; consumer không cần tự biết các job ETL hay staging area được tổ chức ra sao.

Trong mô hình streaming ETL của chương này, fact và dimension được công bố thành hai loại sản phẩm: stream fact thường append-only để giữ giao dịch/sự kiện; stream dimension thường bắt nguồn từ CDC để phản ánh thay đổi của thực thể. Consumer có thể kết hợp chúng để làm giàu fact. Đây là mô hình hữu ích cho một số pipeline, không phải quy tắc rằng mọi fact đều bất biến hoặc mọi dimension chỉ đổi chậm.

Một báo cáo có thể cần cả thuộc tính dimension hiện tại lẫn thuộc tính có hiệu lực khi fact xảy ra. Hãy mô hình hóa rõ hai cách nhìn; replay hay đổi cách lưu trữ không thể khôi phục lịch sử đã bị xóa hoặc ghi đè.

## 12. Tự kiểm tra: topic có schema đã là data product chưa?

Chưa đủ. Topic và schema cho ta địa chỉ cùng hình dạng dữ liệu, nhưng consumer vẫn cần biết ý nghĩa, nguồn có thẩm quyền, key, freshness, retention, cách khởi tạo/phục hồi, quyền đọc, owner, lineage và chính sách lỗi.

Giả sử consumer thấy availableUnits bằng 12. Nếu contract không nói đây là số vật lý hay số có thể bán, consumer có thể đặt hàng dựa trên con số đúng kiểu nhưng sai nghĩa. Nếu không có retention hoặc snapshot, consumer offline có thể không dựng lại được state. Nếu không có owner, không ai biết hỏi ai khi freshness vượt mục tiêu.

Topic chỉ là một thành phần phục vụ dữ liệu. Sản phẩm hình thành khi có người chịu trách nhiệm, consumer tìm và hiểu được giao diện, có cách truy cập/hỗ trợ, và lời hứa về chất lượng, độ mới, retention đủ rõ để kiểm tra.

## 13. Nguồn và giới hạn

Phần data product, connector, snapshot/CDC, serialization, warehouse, partition và ví dụ AsyncAPI được tổng hợp lại từ *Streaming Data Mesh*, Chương 4, PDF tr.57–101. PDF tr.102 là trang trắng. Ví dụ cửa hàng và mọi giá trị trong bài là dữ liệu dạy học giả định, không phải benchmark.

- [AsyncAPI 3.0.0 specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0) và [hướng dẫn migration từ v2 lên v3](https://www.asyncapi.com/docs/migration/migrating-to-v3): đối chiếu channel, message, operation và action.
- [AsyncAPI document structure](https://www.asyncapi.com/docs/concepts/asyncapi-document/structure): đối chiếu vai trò của info, servers, channels, operations và components có thể tái sử dụng.
- [Apache Kafka 4.4 security overview](https://kafka.apache.org/44/security/security-overview/) và [SASL authentication](https://kafka.apache.org/44/security/authentication-using-sasl/): đối chiếu ranh giới giữa mã hóa SSL/TLS và xác thực SASL, gồm phạm vi an toàn của PLAIN.
- [AsyncAPI Kafka bindings](https://www.asyncapi.com/docs/reference/bindings/kafka): đối chiếu Kafka message key và các trường channel/server riêng của giao thức.
- [Kafka ProducerRecord API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html): đối chiếu ranh giới chọn partition dựa trên key.
- [AsyncAPI 3.0.0 specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0): checked the message correlation ID location and scope.
- [Apache Kafka 4.4 Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/): đối chiếu task, tasks.max và phạm vi SMT.
- [Debezium PostgreSQL Connector, stable docs](https://debezium.io/documentation/reference/stable/connectors/postgresql.html): đối chiếu snapshot, logical decoding, WAL và offsets; không suy rộng cơ chế này cho mọi database hay connector.
- [Confluent ksqlDB architecture](https://docs.confluent.io/platform/current/ksqldb/operate-and-deploy/how-it-works.html): kiểm tra ksqlDB gắn với Kafka Streams; đây là tài liệu sản phẩm Confluent, không phải giới hạn chung cho mọi stream processor.
- [Confluent Schema Registry: schema evolution](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html): làm rõ compatibility là hành vi của công cụ/cấu hình Confluent và phụ thuộc format.
- [HHS: Summary of the HIPAA Privacy Rule](https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html): đối chiếu phạm vi PHI và nhóm covered entity/business associate; đây là tóm tắt, không phải toàn bộ quy định.
- [EUR-Lex: Regulation (EU) 2016/679 (GDPR)](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng): đối chiếu định nghĩa personal data tại Article 4; phạm vi áp dụng cần được đánh giá theo hoàn cảnh cụ thể.

Bài không xem AsyncAPI, schema registry hay Kafka Connect là bằng chứng tự thân cho đúng nghĩa nghiệp vụ, quyền truy cập, chất lượng hoặc cam kết vận hành. Các phần ấy cần được thiết kế, thực thi và quan sát riêng.

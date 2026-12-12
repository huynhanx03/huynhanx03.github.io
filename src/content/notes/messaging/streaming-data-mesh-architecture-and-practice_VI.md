---
title: "Kiến trúc và thực hành streaming data mesh"
category: "Messaging"
tags: ["streaming-data-mesh", "architecture", "data-products", "replication", "lineage", "cdc"]
description: "Theo một streaming data product từ lựa chọn hạ tầng, ingest và biến đổi dữ liệu đến công bố, cấp quyền và phục vụ nhiều domain."
updated: 2026-11-22
translationKey: "messaging/streaming-data-mesh-architecture-and-practice"
draft: false
---

Hãy hình dung đội Fulfillment có dữ liệu đơn hàng và muốn công bố một luồng báo đơn giao trễ. Customer Support cần luồng ấy để hiện cảnh báo ngay trên màn hình; đội Analytics muốn dùng nó để xem xu hướng theo vùng. Hai đội cần cùng một dữ liệu có ý nghĩa ổn định, nhưng không nhất thiết dùng chung cluster, quyền truy cập hay cách triển khai.

Một streaming data mesh phải giải quyết đồng thời hai bài toán. Dữ liệu cần đi từ nơi phát sinh đến nơi sử dụng với độ trễ và độ tin cậy phù hợp. Các nhóm cũng cần khám phá sản phẩm, hiểu contract, xin quyền và biết ai chịu trách nhiệm khi có lỗi. Bài này đi theo toàn bộ hành trình đó, từ kiến trúc đến một ví dụ thực hành có producer và hai consumer.

Các chương 7 và 10 của *Streaming Data Mesh* dùng Kafka, ksqlDB, Kafka Connect, Apicurio, Marquez/OpenLineage và Airflow để minh họa. Đây là lựa chọn của ví dụ trong sách, không phải định nghĩa bắt buộc của data mesh. Những lệnh, phiên bản và ảnh giao diện trong ví dụ phản ánh thời điểm sách được viết; ta sẽ giữ lại cơ chế kiến trúc và kiểm tra các ranh giới vận hành bằng tài liệu hiện hành.

Nếu cần ôn nền tảng data mesh và ý nghĩa của product, đọc [Data mesh: domain và data product](/vi/notes/messaging/data-mesh-domains-and-data-products/). Phần contract và phát hiện event API được mở rộng trong [Streaming data product và AsyncAPI](/vi/notes/messaging/streaming-data-products-and-asyncapi/); self-service, governance và trách nhiệm đội ngũ có bài riêng tại [Self-service platform và đội ngũ sở hữu dữ liệu](/vi/notes/messaging/self-service-data-platform-and-teams/).

## 1. Bắt đầu từ một sản phẩm đi qua nhiều miền

Trong ví dụ, producer Fulfillment đọc dữ liệu giao dịch và clickstream, chuẩn hóa rồi công bố `late-orders`. Consumer Support cần nhận event gần thời gian thực. Consumer Analytics muốn giữ bản cục bộ để xử lý truy vấn và có thể xây sản phẩm khác. Producer sở hữu nghĩa nghiệp vụ của “giao trễ”; consumer quyết định cách dùng dữ liệu trong hệ thống của mình.

Luồng công việc gồm nhiều quyết định riêng:

1. Chọn nơi chạy broker, connector và stream processor.
2. Đưa dữ liệu từ database hoặc ứng dụng vào stream.
3. Kiểm tra, biến đổi và tạo ra product có schema cùng ý nghĩa rõ.
4. Công bố contract và lineage để consumer tìm hiểu.
5. Xác thực consumer, xét quyền, kiểm tra capacity rồi mới tạo đường phân phối.
6. Theo dõi freshness, lỗi, chi phí và ai cần hành động khi một cam kết bị vi phạm.

Một lệnh có thể che nhiều bước này sau một giao diện gọn. Nhưng trong hệ thống, ta vẫn cần biết mỗi bước đã bắt đầu, hoàn tất hay thất bại. Nếu catalog đã hiện product nhưng quyền đọc chưa được cấp, consumer chưa thể dùng nó. Nếu đã có topic nhưng chưa có owner hay schema, đó cũng chưa phải product dùng được.

## 2. Tách đường đi của dữ liệu khỏi đường quản lý

**Data plane** là đường record thực sự đi qua: nguồn, connector, topic, processor, replication và consumer. Đây là nơi độ trễ, thứ tự, partition, throughput, retention và mất kết nối tác động trực tiếp lên ứng dụng.

**Control plane** là đường cấu hình và điều phối: ai yêu cầu, ai phê duyệt, schema nào được dùng, quyền nào được cấp, cluster nào cần nối và trạng thái workflow ra sao. Nó có thể ra lệnh cho các agent trong domain nhưng không phải nơi chứa mọi record của product.

Hai mặt phẳng có thể lỗi độc lập. Workflow cấp quyền thành công không chứng minh record đang tới consumer; replication lag vẫn có thể tăng. Ngược lại, record có thể đã được replicate nhưng catalog hoặc lineage chưa cập nhật. Vì vậy, dashboard và trạng thái cần phân biệt “đã được phép”, “đã cấu hình đường truyền” và “đã nhận dữ liệu mới”.

Trong mô hình của Chương 7, domain agent nhận lệnh điều phối replication từ control plane rồi cấu hình data plane. Metrics về usage và độ trễ được chuyển tới dịch vụ observability; security/audit logs được chuyển tới SIEM hoặc hệ thống log trung tâm. Agent có thể tự cấu hình các tích hợp đó để domain không phải biết từng vendor, nhưng platform vẫn cần theo dõi chúng và đảm bảo log không bị mất.

## 3. Chọn hạ tầng riêng hay dùng chung

Sách đặt ra hai hình dạng chính. Trong **dedicated infrastructure**, mỗi domain có stream platform và các runtime cần thiết của riêng mình. Trong **multitenant infrastructure**, nhiều domain dùng chung một phần stream platform và được tách bằng identity, authorization, quota cùng quy ước tài nguyên.

| Quyết định | Hạ tầng riêng theo domain | Hạ tầng nhiều tenant |
| --- | --- | --- |
| Cô lập | Tự nhiên hơn; ít phụ thuộc vào cấu hình phân quyền giữa tenant | Phải cấu hình và liên tục kiểm tra ranh giới access |
| Scale | Scale theo domain, ít noisy neighbor | Gom capacity hiệu quả hơn nhưng cần quota và kế hoạch phân bổ |
| Chi phí | Nhiều cluster và phần vận hành lặp lại | Có thể tiết kiệm tài nguyên; chi phí quản trị và sự cố phân vùng tăng |
| Tuân thủ vùng | Dễ đặt dữ liệu gần người dùng hoặc trong ranh giới riêng | Có thể dùng vùng chung, nhưng phải kiểm soát placement và luồng dữ liệu |
| Quyền tự chủ | Domain có thể chọn nhịp thay đổi trong guardrail | Thay đổi của tenant có thể ảnh hưởng tài nguyên dùng chung |

Không có lựa chọn luôn rẻ hơn hoặc an toàn hơn. So sánh phải gồm tiền hạ tầng, người trực, khả năng phục hồi, chi phí cross-region, mức độ cô lập, số lượng domain và kỹ năng cần có. Multitenancy tiết kiệm broker không tự động làm tổng chi phí thấp nếu đội nền tảng phải xây rất nhiều automation và xử lý va chạm tài nguyên.

Các mô hình cũng không loại trừ nhau. Có thể dùng cluster riêng ở vùng có yêu cầu nghiêm ngặt, còn vùng khác dùng cluster nhiều tenant. Khi trộn mô hình, central team phải quản lý nhiều quy ước, cấp phát, danh mục và đường nâng cấp hơn.

Cuốn sách chỉ ra vì sao một số tổ chức chấp nhận trả thêm tiền cho hạ tầng riêng: một tenant duy nhất làm security dễ triển khai hơn; log và usage được tách theo domain nên dễ quy chi phí và kiểm tra quyền; tải hoặc thao tác scale gây gián đoạn ở domain nào thì ít ảnh hưởng domain khác. Đặt các thành phần gần domain cũng giữ các derivative ở cùng vùng, giảm dữ liệu phải đi qua mạng liên vùng. Mỗi domain có thể có DR plan theo SLA riêng. Đổi lại, số cluster, chi phí vận hành và năng lực trực đều tăng; SaaS có thể giảm phần công việc quản lý, nhưng không tự xóa chi phí và trách nhiệm.

Trong multitenant infrastructure, Kafka được chia sẻ giữa nhiều domain; access control phải ngăn domain này đọc dữ liệu của domain khác. Hình 7-10 vẫn giữ Connect trong producing domain và ksqlDB để xử lý product, nhưng Kafka write/read được đặt ở central space và dùng chung. Shared cluster giảm phần hạ tầng lặp, đồng thời làm quota, ACL, noisy-neighbor, phân vùng tài nguyên và audit trở thành trách nhiệm rõ ràng của platform team.

## 4. Một domain sản xuất cần những gì?

Topology tối thiểu trong hình của sách đặt database hoặc dịch vụ nguồn cạnh domain; Kafka nhận dữ liệu; Kafka Connect đưa dữ liệu vào hoặc ra; ksqlDB hay stream processor thực hiện cleansing, enrichment và biến đổi. Product cuối cùng được ghi vào topic có contract và công bố cho consumer.

Luồng producing-domain trong Figure 7-3 cụ thể là source database → Kafka Connect → Kafka → ksqlDB → topic product. Connect đọc dữ liệu nguồn; processor làm sạch, chuẩn hóa, biến đổi hoặc obfuscate trước khi ghi topic đã sẵn sàng publish. Nếu microservice đã phát event thì có thể bỏ connector đọc database. Nếu product không cần phép biến đổi, có thể bỏ processor. Đây là topology tối thiểu của ví dụ, không phải bộ thành phần bắt buộc cho mọi domain.

Mỗi thành phần có một vai trò:

- **Connector runtime** kết nối hệ thống nguồn/đích với stream platform. Nó không tự quyết định product có đúng nghĩa nghiệp vụ hay được phép chia sẻ hay không.
- **Broker và topic** lưu, phân phối record theo partition và retention đã cấu hình.
- **Stream processor** biến đổi event liên tục. Nếu phép biến đổi không cần thiết, không phải domain nào cũng cần một runtime xử lý riêng.
- **Registry/catalog** giữ schema hoặc metadata giúp tìm và diễn giải product. Đây không nhất thiết là cùng một dịch vụ.
- **Identity, policy và monitoring** quyết định ai được gọi gì và cho biết luồng có đang khỏe hay không.

Nếu nguồn đã là event từ microservice, domain có thể không cần connector từ database. Nếu không có bước làm sạch hoặc biến đổi, processor riêng có thể không cần thiết. Hãy bắt đầu từ luồng thật và contract cần phát hành, rồi chỉ thêm thành phần khi nó giải quyết một yêu cầu cụ thể.

## 5. Consumer có thể nhận stream theo nhiều cách

Một consumer có thể có Kafka cục bộ và nhận bản replicate từ producer. Khi đó ứng dụng đọc ở gần vùng của mình, có thể tiếp tục xử lý stream và ít phụ thuộc vào đường mạng giữa các vùng lúc truy vấn. Phần replication chạy ở data plane, thường được ẩn khỏi code consumer.

Trong Figure 7-5 của sách, consumer domain nhận bản replicate vào Kafka cục bộ; ứng dụng replication nằm phía consumer. Nếu producer áp dụng chargeback, chi phí chạy replication vì thế thuộc hạ tầng của consumer. Consumer có thể tiếp tục biến đổi stream và phát product mới, thay vì chỉ đọc dữ liệu của producer.

Consumer cũng có thể dùng connector để đọc từ producer rồi ghi vào database của mình. Cách này có thể đơn giản nếu đích cuối cùng là bảng phục vụ báo cáo. Nhưng nếu chuyển dữ liệu thành batch snapshot hoặc chỉ xử lý định kỳ, ứng dụng không còn nhận freshness như một stream liên tục. Điều đó có thể là lựa chọn đúng; cần ghi rõ trong contract thay vì gọi nó là realtime.

Nếu consumer cần truy vấn tổng hợp độ trễ thấp cho dashboard, nó cũng có thể đưa stream vào một real-time OLAP database. Processor có thể chuẩn bị hoặc giảm dữ liệu trước khi lưu để database tập trung phục vụ query. Việc đặt thêm database tạo thêm nơi cần scale, quan sát và chịu trách nhiệm về freshness; tên sản phẩm trong hình sách chỉ là ví dụ, không phải danh sách khuyến nghị.

Trong mô hình sách, domain không có broker cục bộ phải tự vận hành phần xử lý phía sau connector. Khi sau này cần phát product hoặc biến đổi liên tục, đội có thể phải dựng thêm broker và processor, sửa pipeline và đổi cách hỗ trợ. Đó là **chi phí thay đổi topology**, không phải lý do để mọi domain luôn phải chạy đủ mọi thành phần. Hãy đo khả năng tương lai có giá trị bao nhiêu so với hạ tầng và on-call phải duy trì ngay hôm nay.

Figure 7-7 cho thấy lựa chọn rẻ hơn: chỉ dựng Kafka Connect ở consumer và ghi thẳng vào database. Nó phù hợp khi nhu cầu thật sự là bảng đích hoặc batch, nhưng consumer không có hạ tầng để cung cấp streaming product tiếp theo; phép biến đổi có thể bị đẩy vào database/pipeline nằm ngoài phạm vi hỗ trợ của platform. Nếu sau này cần realtime, phải dựng Kafka cùng stream processor và cấu hình lại pipeline. Đội central lúc đó phải hỗ trợ cả luồng có streaming platform lẫn luồng Connect-to-database; sách cảnh báo chi phí phối hợp này có thể biến lựa chọn tiết kiệm ban đầu thành một anti-pattern.

Khi consumer không có ksqlDB hay stream processor, sách nêu ba lối đi. Consumer có thể chuyển sang hạ tầng khác rồi ghi vào database; có thể dùng Spark/Flink đọc stream nhưng tự chịu kỹ năng và vận hành ngoài phạm vi central platform; hoặc nhờ producer tạo product mới đã đáp ứng nhu cầu. Lối thứ ba giữ phép biến đổi ở nơi hiểu semantics và không buộc consumer vận hành processor riêng. Hai lối đầu vẫn có thể nhận dữ liệu qua stream, nhưng nếu bước sau là batch hay database snapshot thì product tiêu thụ đã có semantics khác. Contract cần nói rõ freshness và ai hỗ trợ phép biến đổi.

## 6. Tách tải ghi và tải đọc khi có lý do

Khi producer có nhiều consumer hoặc phép biến đổi nặng, sách đề xuất tách cluster ghi và cluster phục vụ đọc. Cluster ghi nhận dữ liệu nguồn và workload phát triển product; cluster đọc phục vụ product đã công bố. Tách chúng giúp scale hai loại tải độc lập và hạn chế một tác vụ build làm ảnh hưởng SLA của consumer.

Tách cluster cũng thêm replication, cấu hình, giám sát, capacity và quy trình failover. Nó không làm hệ thống tự có disaster recovery. Cần xác định RPO/RTO, hướng replication, ai phát hiện lệch dữ liệu, consumer đổi endpoint thế nào và liệu hai phía có đủ capacity khi một phía dừng hay không. Sách nêu khả năng failover, nhưng việc vận hành failover phải được thiết kế và diễn tập riêng.

Với workload lớn, cluster ghi được tối ưu cho ingest và phát triển product; cluster đọc được tối ưu để phục vụ nhiều consumer cùng SLO của họ. Khi lượng đọc tăng, cluster đọc có thể cần lớn hơn cluster ghi. Có thể replicate bằng Kafka Connect hoặc Cluster Linking, nhưng Cluster Linking là tính năng của Confluent, còn MirrorMaker 2 là công cụ của Apache Kafka; chúng không cùng phạm vi tính năng. Sách đề xuất hai cluster có capacity tương đương nếu chúng phải fail over cho nhau, và central team tự động hóa việc phối hợp failover. Đây vẫn chưa phải DR runbook: thứ tự chuyển đổi, lag chấp nhận được và cách ứng dụng đổi endpoint phải được kiểm tra riêng.

Bảng 7-1 nêu ba lúc việc tách hữu ích: số domain tiêu thụ cùng tăng khiến read cluster cần scale riêng; phép biến đổi tốn tài nguyên không nên làm giảm khả năng phục vụ của read cluster; hoặc một cluster dừng thì cluster kia vẫn tiếp tục phần việc còn lại. Khi write cluster xuống, read cluster vẫn có thể phục vụ product đã công bố; khi read cluster xuống, write cluster vẫn có thể nhận dữ liệu và xây product. Điều đó giới hạn ảnh hưởng, nhưng không tạo sẵn failover an toàn hay bảo đảm consumer không thấy lag.

Chỉ nên thêm read/write split khi số liệu cho thấy tải đọc, ghi hoặc biến đổi tranh chấp tài nguyên, hoặc khi SLO yêu cầu cô lập. Một product nhỏ ít consumer có thể bắt đầu với topology đơn giản hơn.

## 7. Đặt dữ liệu gần người dùng và xử lý nhiều vùng

Ứng dụng đọc hoặc ghi qua đường mạng xa có thể chịu thêm latency, lỗi mạng và chi phí truyền dữ liệu. Một cách tiếp cận là đặt cluster gần producer và consumer, rồi replicate product tới vùng tiêu thụ. Record khi đó vẫn được tạo từ một nguồn có owner; các bản replicate là bản phân phối, không mặc nhiên thành những nguồn sự thật độc lập.

Nhiều vùng cần namespace tránh tên topic/schema va chạm. Nếu mỗi vùng phát product nhân viên riêng, contract cần nói rõ vùng nguồn; một stream tổng hợp có thể đọc cả ba. Không được gộp chỉ dựa vào tên topic: phải thống nhất schema, định nghĩa field, thời gian hiệu lực, quyền xử lý dữ liệu nhân viên và cách tránh tính trùng.

Replication giữa vùng thường bất đồng bộ. Consumer cục bộ có thể đọc nhanh nhưng thấy dữ liệu trễ hơn producer. SLO cần nói replication lag tối đa và quy tắc ứng dụng khi vượt ngưỡng. Nếu luật yêu cầu dữ liệu ở lại một vùng, sao chép để tiện truy vấn có thể bị cấm dù latency được cải thiện.

Mô hình trong Figures 7-11 và 7-12 đặt read/write platform ở từng vùng, cho domain publish và consume tại chỗ, rồi replicate product bất đồng bộ giữa Americas, EMEA và APAC. Replication là tiến trình chạy liên tục nên không tự biến stream thành batch. Prefix hoặc namespace nên áp dụng cho cả topic lẫn schema để tránh trùng tên. Với ví dụ employee data, các vùng có hệ thống payroll và quy định khác nhau nhưng vẫn cần thống nhất một schema nhân viên; nếu không, mỗi vùng sẽ lặp lại transformation. Một global view có thể đọc các topic đã gắn namespace của từng vùng rồi hợp nhất, miễn semantics, quyền và quy tắc dữ liệu vùng đã được thống nhất.

## 8. Control plane gom những việc dùng chung

Sách gọi phần nằm ngoài các domain là central architecture hay control plane. Ta có thể chia nó theo chức năng, dù triển khai thực tế có thể gộp vài chức năng vào cùng hệ thống:

| Phần | Trách nhiệm |
| --- | --- |
| Metadata và registry | Schema, catalog, lineage, artifact được phê duyệt và metadata cần để consumer đánh giá product |
| Management | Giao diện vận hành, usage, alert, audit, quarantine, throttling và theo dõi sự cố |
| Self-service | API/workflow mà domain dùng để xin tài nguyên, publish, request/grant access và theo dõi trạng thái |
| Data plane | Broker, connector, processor, replication và consumer chạy trong hoặc cạnh các domain |

Một dashboard “nhìn được mọi thứ” hữu ích khi nó nối metadata với trạng thái runtime. Nhưng một giao diện không làm cho dữ liệu/schema/policy đồng bộ tự động. Mỗi hệ thống vẫn có API, version, lỗi và nguồn trạng thái riêng; control plane cần reconciliation và cách xử lý khi chỉ một phần thao tác thành công.

Chương 7 gọi toàn bộ phần ngoài domain là **central architecture**, do central team vận hành; nó quản lý CLI self-service và dịch vụ như OpenLineage, Schema Registry cùng catalog. Bên trong control plane, metadata/registry plane có thể chứa OpenLineage, Apicurio, Schema Registry và repository artifact như JFrog để consumer tra contract, lineage và artifact được duyệt. Management plane cho người dùng theo dõi usage/log và khởi tạo lệnh. Đây là các vai trò, không bắt buộc phải là các sản phẩm hoặc service tách riêng.

Management plane còn là nơi central team xử lý sự cố: có thể tắt một dịch vụ, cắt kết nối, quarantine domain hoặc giới hạn throughput/storage. Metadata plane quản lý schema, deployment product, lineage và connector/UDF trong repository. Một giao diện “single pane of glass” có thể gom góc nhìn từ nhiều hệ thống; nếu thay một sản phẩm bằng sản phẩm khác, người vận hành vẫn nên thấy cùng mô hình data mesh. Giao diện tổng hợp không đồng nghĩa mọi metadata đã đồng bộ hoặc mọi thao tác đã thành công.

Self-service plane không phải một dashboard khác. Nó là các microservice do central team xây để domain gọi; chúng trao đổi với domain agent và gọi workflow khi cần. Vì vậy, control plane có thể gom giao diện và chính sách nhưng vẫn giữ thao tác tại từng domain trong ranh giới agent cùng quyền hạn của nó.

## 9. Domain agent là adapter có quyền hạn giới hạn

Domain agent, hay sidecar trong cách ví von của sách, là thành phần chạy cạnh dịch vụ của domain. Control plane giao một yêu cầu tới agent; agent gọi các API cục bộ như broker, connector hoặc REST service. Việc này giúp central team không cần công khai mọi endpoint nội bộ cho toàn tổ chức.

Agent không nên trở thành một tài khoản quản trị có thể làm mọi thứ. Nó cần xác thực nguồn lệnh, kiểm tra domain và môi trường, giới hạn action theo policy, ghi audit, và trả trạng thái có correlation ID. Nếu agent bị chiếm quyền, phạm vi thiệt hại nên bị giới hạn ở domain của nó.

Các ví dụ trong sách gồm tải connector/UDF từ repository, cấu hình replication giữa hai domain và publish product bằng cách tạo AsyncAPI, đăng ký schema, cập nhật lineage rồi đưa vào catalog. Đây là một danh sách công việc minh họa; agent có thể là service, operator hoặc adapter khác miễn ranh giới xác thực và quyền được giữ rõ.

Luồng artifact trong sách có thứ tự cụ thể: control plane tìm connector/UDF trong repository trung tâm, yêu cầu agent tải artifact về domain, rồi instruct hệ thống cài mới hoặc nâng version. Luồng replication phối hợp nhiều agent: cấp quyền product, kiểm tra capacity ở hai platform, sau đó cấu hình bản replicate tại consumer. Luồng publish tạo AsyncAPI YAML, đăng ký schema, ghi deployment vào OpenLineage rồi đưa AsyncAPI vào catalog. Nếu một bước lỗi, control plane phải giữ trạng thái từng phần thay vì báo hoàn tất chỉ vì agent đã nhận lệnh.

Figure 7-17 mở rộng publish thành DAG riêng: lấy schema, tên product, cluster và topic; dựng AsyncAPI YAML; chuẩn bị metrics/security logging; rồi đăng ký product vào catalog. Nhiều nhánh phụ thuộc hội tụ trước bước publish. Tách workflow lớn thành vài DAG nhỏ có thể làm đồ thị dễ đọc và khoanh lỗi hơn, miễn các giao kèo giữa chúng vẫn rõ.

## 10. Workflow DAG giúp nhìn thấy bước và điều kiện

Một request cấp quyền có thể được biểu diễn thành workflow:

1. Xác thực domain và kiểm tra product còn được publish.
2. Kiểm tra policy, purpose, vùng dữ liệu và thông tin nhạy cảm.
3. Kiểm tra capacity ở producer và consumer.
4. Xin owner phê duyệt nếu policy yêu cầu.
5. Cấp quyền đọc tối thiểu.
6. Tạo replication, chờ trạng thái sẵn sàng rồi kiểm tra đọc.
7. Cập nhật lineage, audit và thông báo kết quả.

Trong sách, Airflow DAG làm các bước này hiển thị được và có thể bổ sung kiểm tra GDPR, capacity hoặc phê duyệt thủ công. DAG hữu ích vì người vận hành thấy dependency, retry và bước thất bại. Nó không tự đảm bảo các thao tác phân tán có tính nguyên tử; một DAG có thể dừng giữa chừng sau khi grant đã thành công nhưng replication chưa tạo xong.

Figures 7-15 và 7-16 cho thấy vì sao DAG cần biểu diễn từng kiểm tra. Ở ví dụ đầu, kiểm tra GDPR không phát hiện vi phạm nhưng bước grant access thất bại; link, test và notify vì thế chưa được xem là hoàn tất. Hình sau đặt hai kiểm tra capacity—ở cluster nguồn để biết có thể nhận thêm consumer không, và cluster đích để biết có đủ chỗ giữ product—trước bước cấp quyền. Đồ thị chi tiết giúp auditor thấy guardrail và giúp central team tìm đúng bước lỗi; nó không chứng minh các kiểm tra đã được triển khai đúng nếu task chỉ là stub.

Hãy thiết kế workflow như state machine có trạng thái rõ, idempotency key, timeout, retry có giới hạn và nhánh bù trừ. Nếu grant đã được cấp nhưng link thất bại, hệ thống phải retry an toàn hoặc thu hồi grant tùy policy; không được báo “hoàn tất”. Airflow, saga trong service hay một workflow engine khác là lựa chọn triển khai, không thay đổi các điều kiện nghiệp vụ phải giữ.

Một workflow điều khiển provisioning không cần chạy realtime chỉ vì dữ liệu là realtime. Chờ người duyệt, policy hoặc kiểm tra compliance có thể mất lâu; data plane vẫn cần tiếp tục phục vụ những consumer đã được cấp quyền.

Airflow có thể khởi động workflow từ sensor nhận sự kiện hoặc được microservice gọi với tham số cần thiết. DAG vẫn có thể chạy theo batch và chờ phê duyệt thủ công sang ngày hôm sau. Khi workflow hoàn tất, nên thêm consumer vào lineage graph bằng OpenLineage và gửi metric log tới hệ thống quan sát như Prometheus; đây là một phần của kết quả provisioning, không phải record data-plane.

Trong Airflow, DAG mô tả quan hệ và thứ tự giữa task; mỗi task vẫn cần timeout, retry và cách xử lý lỗi phù hợp với thao tác của nó. Một task gửi request tạo replication cần kiểm tra trạng thái sau timeout trước khi gửi lại. Xem [DAGs của Apache Airflow](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) để phân biệt đồ thị dependency với việc thực thi bên trong từng task.

## 11. Xây dựng từ ví dụ on-premises mà không nhầm nó thành hướng dẫn production

Chương 10 dựng một ví dụ local bằng Docker Compose, Kafka Connect, Kafka, ksqlDB, registry, Marquez/OpenLineage, control plane, domain agent và Airflow. Thư mục được chia theo các phần như connector config, SQL, workflow, agent và control plane. Ý chính của cấu trúc là mỗi nhóm cấu hình có owner và mục đích riêng; ví dụ không phải starter kit production.

Figure 10-1 là phiên bản cố ý rút gọn: nó giữ metadata/registry, management plane, self-service và agent/domain data plane; gạch bỏ Artifactory cùng Prometheus/Grafana để giảm dịch vụ chạy local. Các nguyên tắc được tóm lại là domain generalist có thể build/publish product bằng self-service, governance được liên kết giữa các domain, còn platform do kỹ sư chuyên sâu triển khai. Nhóm dùng platform và nhóm xây platform có thể cần năng lực khác nhau.

Bài đi từ cài connector chưa có và xác nhận worker đã nạp plugin, tới tạo clickstream cùng dữ liệu user, mở stream từ topic, dùng SQL biến đổi/join rồi publish product để Apicurio tìm kiếm. Consumer yêu cầu product và replicate bản local; OpenLineage cần ghi đường đi qua nguồn, connector, topic, câu SQL, cluster và replication. Đây là một chuỗi công việc có thứ tự: tạo nguồn → ghi topic → khai báo stream/table → biến đổi → ghi lineage → công bố product → cấp quyền và đưa bản sao tới consumer. Nếu thiếu một bước, dữ liệu có thể đã chạy nhưng product vẫn chưa được khám phá hoặc consumer chưa thể dùng.

Trong Example 10-7, Datagen ghi các event giả vào topic `clickstream`; `iterations: -1` giữ nguồn chạy liên tục. Mở topic bằng `PRINT` giúp nhìn record thô và xác nhận dữ liệu tới nơi, nhưng không tạo SQL table và không hỗ trợ join. Nếu muốn xem từ đầu, ví dụ đặt `auto.offset.reset='earliest'`; đây là lựa chọn vị trí đọc của phiên shell, không phải bảo đảm topic sẽ lưu lịch sử vô hạn. Khi dùng `SHOW STREAMS` và `DESCRIBE ... EXTENDED`, ksqlDB cho thấy stream đang trỏ vào topic nào, format/key ra sao và câu DDL nào khai báo schema. Khai báo stream là lớp schema/đọc lên topic Kafka, không tự tạo một bảng độc lập trong PostgreSQL. Output sách còn cảnh báo CLI và server khác phiên bản; mismatch như vậy có thể gây lỗi hoặc kết quả khó đoán.

Các Figures 10-3–10-5 biến thao tác thành lineage: cylinder là dataset (topic, stream/table hoặc bảng nguồn), gear là job/connector/SQL tạo dữ liệu tiếp theo. Datagen connector vừa là nguồn record vừa là job ghi vào topic; job ksqlDB sau đó đọc stream và tạo dataset mới. Hình này hữu ích để theo dõi dataflow, nhưng lineage chỉ có giá trị khi job, phiên bản cấu hình, lần chạy và output được cập nhật đồng bộ. Nó không thay thế kiểm tra chất lượng record. Các Examples 10-1–10-23 minh họa chuỗi đó. docker-compose, địa chỉ localhost, credential mẫu, tên CLI, phiên bản Connect/ksqlDB/Debezium/Apicurio và API hiển thị trong sách là ví dụ lịch sử; không sao chép thẳng vào production.

Trong ví dụ on-premises, schema registry trong domain giữ schema nội bộ; Apicurio ở control plane phục vụ schema public liên domain. REST Proxy được dùng để lấy metadata và tạo cluster link. Kafka, Connect, ksqlDB, registry và proxy không lộ trực tiếp ra ngoài domain; đường truy cập quản trị đi qua domain agent. Khi triển khai lên VPC, sách cho phép outbound từ domain nhưng chỉ mở inbound tới agent từ control plane hoặc domain đã cluster-link. Đây là cách bố trí của ví dụ, không phải bộ network rule dùng chung cho mọi cloud.

Thứ tự khởi động trong Example 10-3 cũng cho thấy dependency: Confluent Platform, Marquez/OpenLineage, Apicurio, self-service của control plane, domain agents rồi Airflow. Broker phải sẵn sàng trước connector và processor; metadata/control services cần reachable trước workflow publish/access; agent phải xác thực được và liên lạc được với hệ thống cục bộ. Các lệnh `docker compose`, `astrocloud`, `flask`, port và version trong ví dụ thuộc môi trường sách, không phải hướng dẫn chạy hiện hành. Production cần health check, readiness, secret management, TLS, backup, upgrade, network policy, resource limit, disaster recovery và alert mà bản demo giản lược đi. Infrastructure as Code như Terraform hoặc Ansible có thể tạo cluster, worker và cấu hình có thể review/lặp lại; workflow vẫn phải giữ approval, quyền apply, state, drift và cách phục hồi. Kubernetes giúp chạy/scale thành phần nhưng không tự quyết định policy hay ngân sách. Phần triển khai này thuộc trách nhiệm platform/control plane; domain không cần tự viết broker operator để sở hữu product.

Phần kết Chương 7 nhắc rằng replication giữa cluster Kafka chỉ là một cách triển khai. Streaming platform khác có thể có công cụ riêng; phân tách storage layer hay dùng tiered storage là chủ đề ngoài phạm vi cuốn sách. Cách chọn công cụ vì thế phải theo khả năng nền tảng và yêu cầu vận hành, không bê nguyên một sản phẩm trong hình vào mọi môi trường.

Đội trung tâm cũng cần kỹ năng sâu về code và hạ tầng. Những data engineer từng làm trong data lake hoặc warehouse đơn khối có thể chuyển sang đội này; sách nêu Python, Java/Scala, Kubernetes, Terraform và xây microservice là các kỹ năng hữu ích. Chương 8 tiếp tục bàn cách tổ chức đội. Đây là năng lực để xây và vận hành platform, không phải danh sách công nghệ mà mọi domain phải tự học.

## 12. Quản lý connector như triển khai code

Kafka Connect plugin có thể chứa code chạy trong worker JVM. Bởi vậy, cài connector không tương đương upload một file vô hại. Cần kiểm tra nguồn gốc, checksum hoặc chữ ký, dependency, version, quyền truy cập hệ thống, quy trình cập nhật và cách rollback. Nếu môi trường air-gapped, artifact nên được đồng bộ vào repository nội bộ có kiểm soát thay vì tải tùy ý từ Internet.

REST API của Kafka Connect cũng là control surface mạnh: người gọi có thể tạo, sửa, dừng hoặc xóa connector và có thể đọc cấu hình. Kafka cảnh báo rằng plugin tin cậy là cần thiết và Connect REST API không nên được mở cho người không tin cậy; hãy đặt xác thực, network boundary và authorization phù hợp. Cấu hình cũng có thể lưu credential trong metadata/Config topic, vì vậy bảo vệ topic, log và API là một phần của secret management.

Trong các lệnh sách, domain cài plugin, xem danh sách connector, rồi tạo một connector instance riêng với config. Hai việc này khác nhau: **cài plugin** thêm code vào worker; **tạo instance** khai báo một tác vụ cụ thể với nguồn, đích, table/topic, transform và offset. Restart có thể cần thiết theo phiên bản hoặc cách triển khai, nhưng không nên tự giả định restart toàn cluster là bước phổ quát. Hãy theo tài liệu phiên bản runtime đang chạy. [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/) và [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/) mô tả các ranh giới này.

Example 10-4 minh họa tên artifact/version của Debezium Postgres connector trong sách; service ví dụ lấy plugin từ repository Confluent rồi restart Connect để worker nạp code mới. Môi trường air-gapped cần lấy package từ repository nội bộ của control plane. Plugin chỉ xuất hiện trong danh sách sau khi worker nạp xong. Đây là vòng đời của ví dụ, còn thời điểm reload/restart phụ thuộc runtime và phiên bản đang chạy.

Sau đó, Example 10-13 dùng `sdm.py connect connector add` để tạo **instance** Debezium từ file cấu hình, chọn các bảng USERS và PRODUCTS rồi bắt đầu đọc thay đổi. Lineage vì thế đi từ từng bảng PostgreSQL → connector job → topic Kafka tương ứng → cấu trúc đọc trong ksqlDB. Thêm bảng vào `table.include.list` không chỉ sửa JSON: phải kiểm tra quyền đọc/replication, publication, schema, topic naming, downstream state và lineage cùng lúc.

## 13. Ingest event và CDC là hai nguồn khác nhau

Ví dụ clickstream dùng Datagen connector để tạo event giả liên tục. Connector đọc cấu hình, ghi record vào topic; ksqlDB sau đó có thể mở stream trên topic đó. Đây là đường minh họa dễ hiểu để quan sát event mới lần lượt xuất hiện. Dữ liệu giả phù hợp để thử pipeline, không dùng để chứng minh tải, độ trễ hay chất lượng trong production.

Nguồn thứ hai là PostgreSQL. Debezium dùng logical decoding: output plugin như `pgoutput` giải mã thay đổi đã commit trong WAL, còn replication slot giữ vị trí đọc để connector tiếp tục sau khi dừng. Snapshot tạo ảnh chụp nhất quán ban đầu; sau đó connector chuyển sang đọc WAL từ điểm tương ứng, nhờ vậy các thay đổi trong lúc snapshot không bị bỏ sót. Đây là hai pha liên tiếp, không phải lựa chọn giữa “đọc snapshot” và “đọc WAL”. Snapshot mode, publication, quyền database, plugin, offset và phiên bản PostgreSQL ảnh hưởng lúc bắt đầu và lúc khôi phục.

Cấu hình trong Example 10-12 giới hạn bảng bằng `table.include.list`, đặt `slot.name`, chọn `pgoutput`, và minh họa `snapshot.mode: always`. Với Debezium hiện hành, `always` có nghĩa là mỗi lần connector khởi động đều snapshot rồi tiếp tục streaming; vì vậy nó có thể phát lại các hàng đang tồn tại. Không được coi cấu hình demo đó là mặc định production. Chọn mode theo mục tiêu khôi phục và offset/slot còn hợp lệ; mỗi connector cần slot riêng, còn publication phải khớp tập bảng cần đọc. Connector và PostgreSQL output plugin là hai thành phần khác nhau: một cái được nạp vào Kafka Connect worker, một cái được PostgreSQL dùng để logical decoding. Tham khảo [Debezium PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html) và xác nhận lại property theo version đang triển khai.

Trong cách gọi của ví dụ DDD, clickstream giả lập là **fact data** — sự kiện xảy ra giữa các entity — còn PostgreSQL cung cấp **dimension data** mô tả entity user. Consumer sẽ ghép hai loại này để tạo product giàu nghĩa hơn. Cách phân loại phụ thuộc mô hình nghiệp vụ; đừng mặc định mọi topic CDC là dimension hay mọi event là fact nếu semantics không khớp.

Ví dụ trong sách cấu hình `REPLICA IDENTITY FULL` cho `USERS` và `PRODUCTS`, rồi chèn mỗi bảng một hàng để có thể quan sát event CDC. Với FULL, logical decoding có thể đưa toàn bộ giá trị cũ vào event UPDATE/DELETE. Ngược lại, mặc định thường chỉ có thông tin khóa cũ khi bảng có primary key; FULL vì vậy không phải công tắc nên bật đồng loạt. Nó có thể làm WAL lớn hơn và khiến PostgreSQL phải tìm hàng cũ tốn kém hơn khi thiếu index thích hợp. Hãy bật khi downstream thực sự cần so sánh hoặc tái dựng giá trị trước thay đổi. Xem [Debezium về replica identity](https://debezium.io/documentation/reference/stable/connectors/postgresql.html#replica-identity) và [PostgreSQL logical replication](https://www.postgresql.org/docs/current/logical-replication-publication.html).

Đọc envelope CDC như một phép chuyển trạng thái: INSERT có `before = null`, `after = hàng mới`; UPDATE có ảnh trước và sau; DELETE mô tả hàng bị xóa, sau đó có thể có tombstone tùy connector/converter. `op`, source metadata, LSN và transaction metadata giúp phân biệt loại thay đổi và nguồn gốc. Nhưng event JSON/Avro cụ thể phụ thuộc converter và cấu hình, nên consumer phải đọc đúng contract của connector thay vì coi mọi `before`/`after` là hai cột dữ liệu thông thường. Câu SQL của demo lấy `after->userid` vì muốn dựng profile hiện hành; nếu không xử lý DELETE/tombstone thì bảng vật hóa có thể giữ user đã bị xóa.

Replication slot giúp connector tiếp tục từ vị trí đã ghi nhận, nhưng có thể giữ WAL khi connector chậm hoặc dừng. Cần theo dõi slot lag, WAL disk, throughput và tuổi của lần snapshot; nếu bỏ slot hoặc tạo slot mới không đúng quy trình, có thể mất khả năng đọc lại khoảng thay đổi cũ. Mỗi connector cần slot/publication phù hợp và không nên dùng chung tùy tiện. Xem [Debezium PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html) để kiểm tra snapshot, slot, WAL và hành vi theo version. Cấu hình cụ thể trong sách, như snapshot always và RegexRouter, cần được xác nhận lại trước khi dùng.

CDC không phải bản sao hoàn hảo tự giải quyết mọi bài toán. Consumer cần hiểu key, thứ tự theo partition, event loại delete, schema evolution và việc có thể thấy nhiều event cho cùng một entity. Nếu cần dựng current state, phải biết cách áp dụng event và xử lý delete/tombstone theo định dạng connector cùng consumer.

## 14. Stream là chuỗi sự kiện; table là trạng thái được dựng từ sự kiện

Trong ví dụ ksqlDB, `CLICKSTREAM` là stream vì mỗi click là một sự kiện mới, thường được giữ như lịch sử append. `USERS` ban đầu là stream record CDC; câu lệnh nhóm theo khóa `USERID` rồi dùng `LATEST_BY_OFFSET` trên các field trong `after` để tạo `USERS_MATERIALIZED_VIEW`. Kết quả là table/materialized view biểu diễn trạng thái user hiện có để truy vấn hoặc join. `EMIT CHANGES` nghĩa là câu truy vấn phát kết quả khi trạng thái thay đổi; đây không phải truy vấn một lần lấy snapshot rồi kết thúc.

Hãy nhìn cùng một user qua các bước: insert tạo trạng thái mới; update thay giá trị hiện tại; delete phải xóa khóa khỏi trạng thái. Stream là chuỗi thay đổi, còn table là phép diễn giải chuỗi đó theo key. Vì vậy CDC topic không tự động trở thành bảng hiện trạng đúng: cần key ổn định, chọn record mới nhất theo thứ tự phù hợp, giải mã `after`, và xử lý delete. Demo của sách minh họa ý tưởng materialize; nó không mô tả đầy đủ chính sách tombstone hoặc khôi phục mọi edge case.

Example 10-15 dùng `CREATE TABLE ... AS SELECT` để biến CDC stream USERS thành `USERS_MATERIALIZED_VIEW`: nhóm theo `after->userid`, rồi giữ field mới nhất theo offset. Trong ksqlDB, kết quả này là keyed table được duy trì liên tục; topic Kafka đứng sau mang changelog của trạng thái. Vì vậy `SHOW`/`DESCRIBE` có thể cho biết key, fields và topic backing, còn `EMIT CHANGES` cho biết query tiếp tục phát các cập nhật. Đây là cách dựng trạng thái hiện hành từ log, không phải “đọc bảng PostgreSQL qua SQL” mỗi lần join.

Tạo current state cần quy tắc cụ thể: key nào định danh entity, trường nào lấy từ `after`, event nào thắng khi có nhiều thay đổi, và delete được biểu diễn thế nào. `LATEST_BY_OFFSET` chọn giá trị có offset lớn nhất trong partition xử lý; offset là thứ tự log của partition, không phải đồng hồ toàn hệ thống hay timestamp nghiệp vụ. Nếu cùng một entity bị chia qua nhiều partition, các partition không tạo ra một thứ tự tổng thể. Vì thế key/partitioning phải giữ các thay đổi cần áp thứ tự cùng một nơi hoặc logic hợp nhất phải có quy tắc riêng.

Còn một bẫy là NULL: theo tài liệu ksqlDB hiện hành, `LATEST_BY_OFFSET(col)` mặc định bỏ qua NULL. Nếu NULL nghĩa là “xóa giá trị”, phép aggregate có thể giữ giá trị cũ. Có thể truyền `false` để NULL cũng được xem là giá trị mới nhất, nhưng đó vẫn chưa tự xử lý tombstone xóa toàn bộ key hay envelope DELETE. Hãy phân biệt NULL của một field, event DELETE, và tombstone Kafka. Xem [ksqlDB LATEST_BY_OFFSET](https://docs.confluent.io/platform/current/ksqldb/developer-guide/ksqldb-reference/aggregate-functions.html#latest-by-offset).

Một event sai hoặc bị replay có thể làm view sai nếu transformation không idempotent. Một field không có trong bản cập nhật có thể khác với field được gửi thành null. Consumer phải dựa vào hợp đồng CDC cụ thể, không suy luận ngữ nghĩa từ tên cột BEFORE/AFTER một cách chung chung.

## 15. Enrichment join cần nói rõ key và thời gian

Sách dùng bảng USERS để bổ sung tên người dùng vào event CLICKSTREAM, rồi phát stream CLICK_USERS. Ta có thể hình dung mỗi record click chứa USERID; processor tìm trạng thái user phù hợp và tạo output có thông tin bổ sung. Example 10-17 chọn các field IP, USERID, AGENT, REQUEST, STATUS từ clickstream và FIRST_NAME, LAST_NAME, PHONE từ materialized user table:

```sql
CREATE OR REPLACE STREAM CLICK_USERS AS
SELECT c.ip, c.userid, c.agent, c.request, c.status,
       u.first_name, u.last_name, u.phone
FROM CLICKSTREAM c
JOIN USERS_MATERIALIZED_VIEW u ON c.userid = u.userid
EMIT CHANGES;
```

Output là stream/topic mới, không sửa hai nguồn. Vì đây là `INNER JOIN`, click không tìm thấy user trong trạng thái table tại lúc xử lý sẽ không tạo output. `EMIT CHANGES` giữ query chạy và phát output cho các click mới; user update về sau không tự sửa lại click đã phát.

Trong ksqlDB, stream-table join là lookup theo trạng thái table khi event stream tới; thay đổi table sau đó không phát lại các output cũ của stream. Nếu dữ liệu lịch sử của table chưa được nạp khi query bắt đầu, event có thể không tìm thấy bản ghi mà ta mong đợi. Với stream-stream join, cửa sổ thời gian, grace period, thứ tự event và co-partitioning quyết định record nào gặp nhau; cửa sổ rộng hơn cũng giữ nhiều state hơn. Vì vậy cần nói rõ join này là “enrich theo state hiện có khi xử lý” hay cần ý nghĩa as-of-event-time. Xem [ksqlDB stream-table joins](https://docs.confluent.io/platform/current/ksqldb/developer-guide/joins/join-streams-and-tables.html).

Enrichment làm product tiện hơn nhưng cũng mở rộng dữ liệu được chia sẻ. Thêm phone, email hoặc thuộc tính nhân viên có thể biến stream click ít nhạy cảm thành product chứa PII. Trước khi join và publish, cần kiểm tra mục đích, phân loại field, quyền consumer và khả năng giảm dữ liệu đến mức vừa đủ.

## 16. Lineage nối nguồn, phép biến đổi và product

Lineage giúp consumer và operator lần theo dữ liệu: bảng nguồn → connector job → topic → stream/table → SQL transform → product topic → replication → consumer domain. Chương 10 vẽ graph trong Marquez/OpenLineage và mô tả các node dạng dataset cùng job. Figure 10-6 ghép hai nhánh PostgreSQL (USERS, PRODUCTS) với clickstream, các topic trung gian, stream/table ksqlDB và job join để tạo CLICK_USERS. Mỗi connector/SQL statement được đăng ký như job; topic, bảng nguồn và kết quả là dataset. Điều này cho phép lần ngược field của product tới nguồn và phép biến đổi cụ thể, miễn graph được cập nhật khi cấu hình hoặc query đổi. Nếu chỉ ghi tên product cuối, khó biết dữ liệu tới từ đâu; nếu chỉ ghi SQL mà không có version/run, khó tái hiện product đã được tạo thế nào.

Mỗi thay đổi connector, schema hoặc SQL cần cập nhật lineage cùng phiên bản triển khai. Nếu deploy thành công mà ghi lineage lỗi, workflow phải cho biết hai hệ thống lệch nhau và sửa/retry được. Graph là bằng chứng về khai báo; nó không tự chứng minh dữ liệu không bị sửa sai hay policy đã được enforce.

Figure 10-11 và Figure 10-16 mở rộng graph tới domain đích: replication là một job/dataflow hop có topic output riêng, không biến product gốc thành dữ liệu local mà không có chi phí hay độ trễ.

OpenLineage phân biệt metadata tĩnh của job với từng run cụ thể. Một batch job có thể có START rồi COMPLETE; streaming job chạy liên tục không nhất thiết có điểm kết thúc tự nhiên. Ghi RUNNING/heartbeat hay checkpoint cần theo loại job và backend tiêu thụ. Đừng để một run mở mãi rồi kết luận job đang khỏe chỉ từ trạng thái đó. Xem [OpenLineage Job Facets](https://openlineage.io/docs/spec/facets/job-facets/) và [Run Facets](https://openlineage.io/docs/spec/facets/run-facets/).

## 17. Publish contract, không chỉ publish topic

Product được công bố cần giúp consumer trả lời: dữ liệu nói về gì, ai sở hữu, schema/version nào, channel/topic nào, format/key ra sao, producer phát loại message nào, quyền yêu cầu ở đâu và lineage dẫn về nguồn nào. AsyncAPI mô tả API hướng message cùng channel, operation, message và binding phù hợp. Schema registry kiểm soát schema/compatibility theo khả năng của registry; catalog giúp người dùng tìm và đọc metadata. Ba thứ liên quan nhưng không phải cùng một dịch vụ hay cùng một guarantee.

Trong sách, lệnh `sdm.py streaming publish <STREAM_NAME>` lấy topic backing của stream/table ksqlDB, tạo AsyncAPI YAML rồi đăng ký artifact vào Apicurio dưới group/domain của producer. Như vậy một SQL product không chỉ còn là query chạy trong processor: nó có tên để tìm, contract để đọc, schema để kiểm tra và lineage để lần về nguồn.

Apicurio tạo trang tài liệu từ AsyncAPI, hiển thị schema, channel/subscription và payload mẫu; hình sách còn cho thấy câu SQL dùng để tạo product. Đây là bản mô tả được sinh từ cấu hình, không phải bảo đảm semantic business hay data quality. Owner vẫn cần bổ sung ý nghĩa field, key, retention, ordering, freshness, nhạy cảm, deprecation và service level; cũng cần cập nhật contract cùng lúc khi query/topic đổi.

AsyncAPI là một đặc tả mô tả event-driven API, không phải broker, schema registry hay engine thực thi. Catalog/API page hiển thị thành công cũng không chứng minh topic đã có record hoặc consumer được phép đọc. Xem [AsyncAPI 3.0 Specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0) để phân biệt channels, operations, messages và protocol-specific binding.

## 18. Discovery, approval và cấp access là các bước riêng

Consumer bắt đầu ở catalog: tìm product, đọc schema/tài liệu và theo tag `#lineage` sang OpenLineage để xem nguồn cùng các job trung gian. Khả năng nhìn thấy contract không đồng nghĩa có quyền đọc dữ liệu. Nếu thông tin đủ tin cậy, consumer chuyển sang domain của mình và gửi request cho producer. Ví dụ sách dùng Global ID hoặc Content ID của artifact Apicurio để chỉ đúng product; ID giúp định danh, không tự nó cấp quyền.

Request được lưu để domain sở hữu xét duyệt. Owner có thể grant hoặc thu hồi quyền cho product cụ thể và consumer domain. Grant mới chỉ là quyết định policy; trong ví dụ, nó phát động Airflow DAG tạo cluster link. DAG đợi tín hiệu/request qua endpoint HTTP rồi gọi domain agent; bản on-premises dùng REST Proxy đi kèm Confluent Platform để cấu hình link. Tên operator/sensor và API là chi tiết của stack sách; nguyên tắc quan trọng là thao tác discovery → request → approval/grant → link provisioning → ready → consumer đọc phải có trạng thái riêng.

Khi link hoàn tất, topic product xuất hiện trong Kafka của consumer và consumer xử lý bản local. Link làm đường truyền xuyên domain bớt lộ ra khỏi workflow, chứ không làm replication biến mất: vẫn có nguồn, đích, lag, capacity và dữ liệu được sao chép. Figure 10-10 giữ schema registry nội bộ trong từng domain; Apicurio ở control plane quản lý schema của product đã publish để kiểm soát thay đổi mà consumer nhìn thấy. Khả năng chặn breaking change phụ thuộc compatibility policy và phiên bản schema, không chỉ phụ thuộc việc có registry.

Các bước có trạng thái riêng: requested, under review, approved, provisioning, ready, rejected, failed hoặc revoked. Nếu đổi access policy, product schema hay consumer purpose, cần xem lại grant. Revoke có thể dừng record mới nhưng không xóa bản dữ liệu consumer đã lưu; retention/xóa dữ liệu phải là nghĩa vụ riêng trong hợp đồng.

Sách minh họa request bằng ID Apicurio, owner grant rồi Airflow/REST Proxy tạo cluster link. Đây là cơ chế riêng của ví dụ Confluent, không phải mọi registry ID đều là quyền truy cập và không phải AsyncAPI tự cấp ACL. Tách rõ “tìm thấy”, “được duyệt”, “được cấu hình” và “đọc được” giúp tránh một nút xanh che mất bước lỗi.

## 19. Replication là dịch vụ có latency, cost và semantics

Bản replicate đưa dữ liệu gần consumer và giảm phụ thuộc vào truy vấn xuyên cluster. Kafka MirrorMaker 2 có thể sao chép topic cùng một số metadata/phần liên quan theo cấu hình; khả năng và semantics không đồng nhất hoàn toàn với cluster link thương mại. Hãy kiểm tra topic filters, offset translation, consumer-group migration, ordering, ACL, schema, loop prevention và lag theo đúng version/config.

Trong Figure 10-11, OpenLineage thêm job `east_west` và dataset topic CLICK_USERS ở domain đích. Bản on-premises dùng cluster link để topic xuất hiện trong Kafka của consumer; consumer tiếp tục xử lý tại chỗ. Dù người dùng không nhìn thấy mọi bước replication, platform vẫn phải theo dõi source/destination, link readiness, lag và lỗi như một dịch vụ riêng. [Kafka Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/) phân biệt replication liên cluster với replication giữa broker trong cùng cluster.

Replication tạo thêm bản dữ liệu, ổ đĩa, network egress, retention và công việc vận hành. Nó cũng có thể trễ, bị chặn bởi quota hoặc không theo kịp khi source tăng tải. SLO nên đo end-to-end freshness, replication lag, error rate và thời gian khôi phục; chỉ đo broker đang sống là chưa đủ.

Với hai consumer, có thể dùng một bản local cho Support và một bản khác cho Analytics. Chúng có thể cần retention, schema access và capacity khác nhau. Chia quyền theo product/purpose, không cấp toàn bộ cluster vì một consumer cần topic duy nhất. Xác định ai trả tiền cho bản sao, network và support; chargeback không nên đếm cùng một tài nguyên hai lần.

## 20. SaaS giảm việc vận hành nhưng không xóa control plane

Managed broker, connector, schema service hoặc stream processor chuyển một phần công việc như upgrade, availability và capacity sang provider. Tổ chức vẫn phải cấu hình identity, network/private connectivity, schema, policy, catalog, lineage, approval, support, incident response và chi phí. Một danh sách SaaS trong sách là ảnh chụp thị trường ở thời điểm xuất bản, không phải danh sách khuyến nghị hiện hành. Các ví dụ được chia theo lớp:

| Lớp dịch vụ | Ví dụ được sách nêu |
| --- | --- |
| Nền tảng streaming/broker | Confluent Cloud (Kafka được quản lý), Redpanda Fully Managed, StreamNative Pulsar, DataStax Astra Pulsar, Amazon MSK, Aiven, Instaclustr và Red Hat |
| Stream processor | Decodable, DeltaStream, Popsink, ksqlDB, Materialized, RisingWave và Timeplus |
| Schema/metadata | Confluent Schema Registry, Aiven Schema Registry và Red Hat Service Registry |
| Connector | Confluent, Red Hat và Aiven |

Theo bối cảnh cuốn sách, chưa có một bản SaaS của toàn bộ control plane được mô tả. Nhóm phải ghép các dịch vụ riêng lại. Marquez cho lineage vẫn cần tự vận hành; để nhận AsyncAPI và làm catalog streaming tạm thời, ví dụ còn có thể cần tự vận hành Apicurio. Dùng SaaS cho broker không tự cung cấp catalog, lineage, product approval hay workflow.

Độ chặt của yêu cầu bảo mật ảnh hưởng trực tiếp đến độ khó triển khai. SaaS có thể làm nhẹ việc dựng broker, nhưng identity service, kết nối mạng riêng và kiến trúc hybrid giữa cloud với on-premises lại tạo thêm ranh giới cần bảo vệ, cấu hình và kiểm toán. Vì vậy, “managed” chỉ mô tả phần provider quản lý; nó không tự giải quyết mô hình tin cậy xuyên domain.

Muốn dựng môi trường, người dùng cần CLI của từng cloud/provider. Mỗi CLI có cách đăng nhập, credential và cấu hình bảo mật riêng. Các lệnh cài bằng Homebrew hoặc tải script qua `curl` trong sách chỉ phản ánh thời điểm viết; trước khi chạy thật, hãy dùng tài liệu cài đặt chính thức của provider và kiểm tra nguồn script, quyền truy cập cùng credential.

SaaS processor có thể kết nối nhiều broker khác nhau, giảm số bước domain phải tự dựng. Nhưng portability không tự xuất hiện: semantics, connector, SQL dialect, schema format, delivery guarantee, IAM, quota, observability và billing khác nhau. Mỗi lớp abstraction cũng là một service dependency và failure boundary.

So sánh self-managed và SaaS theo tổng chi phí: compute/storage, data egress, replication, quản lý license, on-call, incident response, audit, hỗ trợ, skill và chi phí chuyển nhà cung cấp. Câu “provider chịu SLA” chỉ đúng trong phạm vi hợp đồng và phần provider thực sự quản lý.

## 21. Workflow và API phải chịu được trạng thái từng phần

Control plane gọi nhiều API để grant, tạo link, đăng ký schema, ghi lineage, dựng dashboard. Các request có thể hoàn tất với tốc độ khác nhau hoặc timeout dù thay đổi ở phía server đã xảy ra. Client không biết kết quả của timeout là “chưa chạy” hay “đã chạy nhưng mất response”.

Mỗi thao tác nên có request ID/idempotency key; các bước ghi trạng thái và có thể retry; timeout hữu hạn; error nêu rõ owner cần hành động; reconciliation so desired state với actual state. Với bước không thể đảo ngược, hãy ghi compensating action hoặc trạng thái cần xử lý thủ công. Những nguyên tắc này áp dụng cho Airflow DAG, saga trong service hay API đồng bộ.

Ví dụ: owner grant thành công nhưng response bị mất; retry phải nhận ra grant đã tồn tại. Nếu replication tạo thất bại vì destination thiếu capacity, hệ thống báo “approved, waiting for capacity” hoặc thu hồi grant theo policy, thay vì ghi “product ready”. Đây là khác biệt giữa orchestration chạy được một lần và platform có thể vận hành khi gặp lỗi.

Các self-service API còn có thể hoàn tất lệch thời điểm. CLI vừa đăng ký schema xong mà gọi bước kế tiếp ngay thì registry có thể chưa nhìn thấy schema mới. Luồng ghép nhiều service cần timeout hữu hạn, retry có backoff, callback hoặc kiểm tra trạng thái; không nên dựa vào một khoảng sleep cố định hay giả định mọi API đồng bộ.

Airflow DAG hợp với workflow cần đầu vào từ nhiều domain và control plane. Hãy ghi rõ DAG nào sở hữu bước nào để tránh nhiều DAG làm trùng cùng một grant hoặc link. Có thể thay DAG bằng các microservice phối hợp theo saga, nhưng khi policy đổi thường xuyên, mỗi service có vòng đời build/deploy riêng và có thể làm việc cập nhật chậm hơn một DAG được phát hành cùng nhau. Chọn theo yêu cầu thay đổi, phục hồi và quyền sở hữu, không theo tên pattern.

Control plane cũng nên tích hợp ứng dụng có API client rõ ràng. Khi Airflow và các ứng dụng sẵn có đã cung cấp phần lớn thao tác self-service, đội nền tảng chỉ cần nối chúng thành luồng dùng được cho domain thay vì tự viết thêm một service cho mỗi thao tác.

## 22. Theo dõi một product đến hai consumer

Giả sử Fulfillment phát event trạng thái giao hàng. Product owner công bố delivery-events.v1 với key theo order ID, thời gian event, trạng thái, vùng nguồn và owner. Connector/producer gửi event; processor chuẩn hóa trạng thái và loại bỏ field không cần chia sẻ. Lineage ghi lại nguồn cùng transform.

Support xin product để cảnh báo khi đơn vượt ngưỡng. Analytics xin cùng product nhưng cần bản cục bộ giữ lâu hơn. Control plane xác thực cả hai, xét purpose và policy, kiểm tra capacity ở producer/consumer, rồi owner approve từng request. Domain agent tạo hai đường replication cục bộ; consumer đọc với quyền chỉ trên product cần dùng. Monitoring đo freshness, lag và consumer health.

Giờ đổi điều kiện: producer đã gần giới hạn băng thông vì có thêm consumer thứ ba. Workflow phải dừng trước bước cấp đường mới hoặc yêu cầu owner chọn một trong các phương án: tăng capacity có ngân sách, dùng một relay/replication fan-out đã được duyệt, giảm tần suất/tập field, hoặc từ chối request. Không được tạo ACL trước rồi mong hệ thống tự chịu được tải.

Nếu Analytics muốn giữ một năm dữ liệu trong khi product gốc chỉ giữ bảy ngày, replication không tự biến retention hai bên thành như nhau. Contract và policy phải nêu riêng thời gian lưu ở producer và consumer, cách xóa/ẩn danh, cùng bằng chứng hoàn thành. Producer sở hữu nguồn và nghĩa nghiệp vụ; consumer chịu trách nhiệm với bản dữ liệu đã nhận theo quy định của tổ chức.

## 23. Chọn phương án bằng câu hỏi cụ thể

| Câu hỏi | Nếu câu trả lời là “có” | Hệ quả cần tính |
| --- | --- | --- |
| Domain cần cô lập mạnh hoặc có quy định vùng riêng? | Cân nhắc dedicated cluster/domain hoặc vùng riêng | Hạ tầng, upgrade, support và DR nhiều hơn |
| Nhiều domain có tải nhỏ và guardrail tốt? | Multitenancy có thể giảm tài nguyên lặp | ACL/quota/noisy-neighbor và audit phức tạp hơn |
| Read load hoặc transform làm ảnh hưởng producer? | Tách write/read hoặc tách processing | Replication lag, thêm cluster và failover |
| Consumer cần tự phát stream hoặc xây product tiếp? | Cấp topology có streaming runtime | Chi phí luôn chạy và yêu cầu năng lực vận hành |
| Chỉ cần bảng phân tích định kỳ? | Connector tới database/warehouse có thể đủ | Freshness chuyển thành batch; ghi rõ trong contract |
| Dữ liệu qua nhiều vùng? | Local replica có thể giảm latency | Egress, lag, namespace, retention và residency |

Đừng quyết định bằng sơ đồ đẹp nhất. Viết một workload cụ thể, cam kết freshness/availability, số consumer, quy định dữ liệu, capacity và owner on-call; sau đó so sánh cách rẻ nhất vẫn đáp ứng những điều kiện ấy.

## 24. Những điều ví dụ của sách muốn ta nhìn thấy

Chuỗi Examples 10-1–10-23 đi từ clone cấu trúc dự án và khởi chạy dịch vụ, qua cài/cấu hình Datagen và Debezium, xem topic/stream, dựng trạng thái từ CDC, enrich bằng join, publish schema/AsyncAPI, đến request/grant và tạo connector cho lựa chọn SaaS. Riêng Example 10-23 ghép connector CDC cho USERS với clickstream Datagen; lineage được tạo theo các bước của workflow. Figure 10-12 cho thấy graph SaaS gọn hơn về số thành phần; Figure 10-13 dùng stream processor dạng SaaS với Pulsar ở cả hai domain. Figure 10-14 minh họa nguồn Redpanda sang đích Kafka qua processor, và nêu khả năng nối Kinesis nếu processor hỗ trợ nguồn đó.

Đây là ví dụ phụ thuộc nền tảng, không phải cam kết portability chung. Luồng ksqlDB trong sách cần nền tảng có offset semantics mà nó hỗ trợ, như Kafka/Redpanda trong ví dụ; cluster linking cũng phụ thuộc phiên bản Kafka tương thích. Khi chọn dịch vụ hiện tại, phải kiểm tra ma trận hỗ trợ chính thức của đúng phiên bản. Processor SaaS có thể giảm số bước để xây và publish product, nhưng không thay đổi ranh giới data plane/control plane hay trách nhiệm về lineage. Figures 10-15 và 10-16 đặt SaaS Flink vào kiến trúc rồi lần lineage từ nguồn, qua join, đến cluster đích.

Điều đáng giữ lại không phải tên lệnh hay phần mềm. Bài học là product có vòng đời từ nguồn tới consumer; quyền truy cập là workflow nhiều bước; metadata/lineage phải đi cùng deployment; và topology cần được chọn theo capacity, locality, security cùng tổng chi phí. Hạ tầng chỉ có ích khi các domain có thể phát hành và dùng dữ liệu có contract mà không cần học mọi chi tiết broker.

Thông điệp kết chương là lắp ghép những thành phần streaming và metadata đã có thành self-service cho domain. Mục tiêu không phải bắt mọi đội thành chuyên gia broker: họ cần hiểu streaming và SQL đủ để tạo, công bố, tìm và dùng product; control plane gom phần tích hợp và vận hành lặp lại. Đây là mục tiêu thiết kế, không phải lời hứa rằng mọi triển khai đều dễ hoặc không cần kỹ năng bảo mật, dữ liệu và on-call.

## 25. Tự kiểm tra

1. Khi nào consumer nên nhận bản replicate cục bộ, và đổi lại phải chịu những chi phí nào?
2. Vì sao dùng chung cluster có thể giảm chi phí broker nhưng tăng độ phức tạp bảo mật và điều phối?
3. Connector cài trên worker khác gì một connector instance đang chạy?
4. Tại sao đăng ký schema và tạo topic chưa đủ để gọi một luồng là product đã publish?
5. Workflow đã approve nhưng tạo replication lỗi thì trạng thái nào cần được báo?
6. Bản replicate có tự mang theo retention, quyền, lineage và nghĩa vụ xóa như producer không?

**Lời giải chuyển giao.** Điểm coupling còn lại nằm ở các hợp đồng và dịch vụ dùng chung: schema/semantics, identity, policy, catalog, protocol, quota, workflow và SLO. Domain có thể tự quản code và hạ tầng riêng, nhưng vẫn phải thống nhất cách consumer nhận diện field, yêu cầu quyền, biết thay đổi có tương thích và theo dõi lỗi. Muốn giảm coupling, hãy version contract, giới hạn surface dùng chung, làm rõ owner, tự động hóa kiểm tra và cho phép domain thay implementation bên dưới khi vẫn giữ đúng contract. Phân tán runtime không tự phân tán các phụ thuộc tổ chức.

**Nguồn chính:** *Streaming Data Mesh*, Chương 7 PDF pp.141–162 và Chương 10 pp.183–216. Đối chiếu hiện hành: [Kafka Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [Kafka multi-tenancy](https://kafka.apache.org/44/operations/multi-tenancy/), [Confluent Cluster Linking](https://docs.confluent.io/platform/current/multi-dc-deployments/cluster-linking/index.html), [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/), [ClickHouse Kafka integration](https://clickhouse.com/integrations/kafka), [Apache Pinot Kafka ingestion](https://docs.pinot.apache.org/build-with-pinot/ingestion/stream-ingestion/import-from-apache-kafka), [Debezium PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html), [AsyncAPI 3.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0), [OpenLineage Job Facets](https://openlineage.io/docs/spec/facets/job-facets/) và [Run Facets](https://openlineage.io/docs/spec/facets/run-facets/).

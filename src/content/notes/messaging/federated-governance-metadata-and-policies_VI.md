---
title: "Governance liên kết domain: metadata, lineage và policy"
category: "Messaging"
tags: ["data-mesh", "governance", "metadata", "lineage", "privacy", "catalog"]
description: "Theo dấu một yêu cầu chia sẻ dữ liệu qua policy, metadata, lineage, catalog và quyền tự chủ của domain."
updated: 2026-11-22
translationKey: "messaging/federated-governance-metadata-and-policies"
draft: false
---

Hai domain muốn chia sẻ dữ liệu nhưng không dùng cùng một hệ thống định danh. Domain Fulfillment xác thực service bằng mã dạng `svc-fulfillment-prod`; domain Customer Support lại gắn quyền vào nhóm `customer-care`. Dữ liệu cần chia sẻ còn có email khách hàng, nên không thể chỉ tạo một topic, đưa schema lên registry rồi mặc định ai tìm thấy topic cũng được đọc.

Để hợp tác, hai bên cần một bộ quy tắc đủ rõ để hiểu dữ liệu, biết ai chịu trách nhiệm, tìm nguồn gốc, xin quyền và kiểm tra cách thông tin được bảo vệ. Nhưng mỗi domain vẫn cần quyền quyết định ý nghĩa nghiệp vụ của dữ liệu mình tạo. **Governance liên kết** giải bài toán ở ranh giới đó: các domain thống nhất những quy tắc cần để làm việc với nhau, còn phần vận hành cụ thể được tự động hóa để không phải xin đội trung tâm cho từng thao tác.

Ta sẽ đi theo một yêu cầu xuyên suốt: Fulfillment muốn dùng thông tin liên hệ của khách hàng để báo một đơn bị trễ. Cuối bài, ta sẽ biết nên thống nhất những gì, domain nào quyết định điều gì, và xử lý ra sao khi danh tính từ hai hệ thống không ánh xạ được với nhau.

## 1. Governance giải quyết điều gì khi dữ liệu đi qua domain?

Khi dữ liệu ở trong một hệ thống, đội sở hữu hệ thống thường biết nó được tạo ra vì sao, field nào có ý nghĩa gì và ai được phép truy cập. Khi đưa dữ liệu sang domain khác, những giả định đó không tự đi theo payload. Consumer có thể nhận được `email` mà không biết địa chỉ này được phép dùng cho mục đích nào, được cập nhật khi nào, hay ai phải xử lý nếu một bản ghi sai.

Data governance là tập hợp policy, standard, process, role và responsibility giúp tổ chức chịu trách nhiệm về dữ liệu. Các phần này phối hợp với nhau:

| Thành phần | Câu hỏi cần trả lời |
| --- | --- |
| Policy | Việc nào được phép, bị cấm hoặc cần phê duyệt? |
| Standard | Domain dùng cách diễn đạt, schema và quy tắc tương thích nào để hiểu lẫn nhau? |
| Process | Người dùng yêu cầu quyền, báo sự cố hay thay đổi contract qua bước nào? |
| Role | Ai tạo dữ liệu, ai duyệt, ai vận hành và ai kiểm tra? |
| Responsibility | Nếu dữ liệu sai, lộ thông tin hoặc không đạt lời hứa, ai phải xử lý? |

Policy có thể đến từ mục tiêu kinh doanh hoặc từ quy định áp dụng cho một loại thông tin và một hoạt động xử lý cụ thể. Vì vậy, việc thấy field tên `email`, `SSN` hay `healthStatus` chưa đủ để tự kết luận một rule pháp lý nào áp dụng; tổ chức phải xác định bối cảnh, mục đích, chủ thể xử lý và phạm vi quy định. GDPR đặt ra nguyên tắc xử lý dữ liệu cá nhân như minh bạch, giới hạn mục đích và trách nhiệm giải trình; HIPAA Privacy Rule áp dụng cho những tổ chức và loại thông tin thuộc phạm vi của nó. Tên của hai quy định là ví dụ để hiểu vì sao policy cần hiện diện trong thiết kế, không phải nhãn để một catalog tự chứng nhận tuân thủ.

Khi các domain chia sẻ luồng dữ liệu, việc phối hợp càng cần rõ: consumer phải biết contract nào đang dùng, quyền nào đã được cấp, dữ liệu nào đã bị lọc hoặc biến đổi, và ai chịu trách nhiệm ở mỗi bước. Nếu mỗi domain tự đặt mọi quy tắc mà không có chuẩn chung, consumer gặp những schema và tên phân loại không tương thích. Nếu mọi quyết định đều chờ một nhóm trung tâm, hàng đợi tập trung quay lại dưới tên mới.

## 2. Governance liên kết giữ quy tắc chung và quyền tự chủ cùng tồn tại

Trong governance liên kết, mỗi domain quản lý dữ liệu và hoạt động trong ranh giới của mình, còn một lớp policy chung đưa ra những điều kiện để các domain có thể hợp tác an toàn. Hình ảnh gần đúng trong sách là mối quan hệ giữa chính quyền địa phương và liên bang: địa phương xử lý công việc thuộc vùng của mình; chính sách liên bang đặt ra ràng buộc chung để các vùng không làm hỏng sự phối hợp.

Ví dụ, bộ quy tắc liên domain có thể yêu cầu mọi sản phẩm phải khai báo owner, mức phân loại, schema, hướng dẫn truy cập và đường lineage. Domain Customer Support vẫn tự xác định `customerId` có nghĩa gì và ai trong domain chịu trách nhiệm cho sản phẩm. Fulfillment có thể dùng một danh tính nội bộ khác, miễn là nền tảng có cách xác thực danh tính đó và policy chung có thể đánh giá yêu cầu.

Federated không có nghĩa là tất cả domain dùng cùng một database định danh, cùng một công cụ catalog hay cùng một đội triển khai. Nó đòi hỏi các bên thống nhất **giao ước tại ranh giới**: các thuộc tính dùng để ra quyết định, cách diễn giải chúng, bằng chứng cần lưu và cách xử lý exception. Domain có thể dùng công cụ khác nhau phía sau ranh giới nếu chúng vẫn cung cấp metadata và bằng chứng cần thiết.

Hai cực đều gây vấn đề:

| Cách tổ chức | Hệ quả |
| --- | --- |
| Mọi quyết định về schema, field và consumer đều dồn vào trung tâm | Đội trung tâm trở thành hàng đợi; người hiểu nghiệp vụ không còn trực tiếp giữ ý nghĩa sản phẩm. |
| Mỗi domain tự đặt định danh, phân loại và policy mà không cần tương thích | Consumer phải viết adapter riêng, hiểu nhầm mức nhạy cảm hoặc không thể tìm sản phẩm phù hợp. |
| Policy chung có phạm vi rõ, được domain tham gia và có enforcement | Domain giữ quyết định nghiệp vụ; consumer vẫn gặp một quy tắc có thể hiểu và kiểm tra. |

Quy tắc liên kết cũng cần có cách đổi. Khi một policy chung thay đổi, domain bị ảnh hưởng phải biết phiên bản nào thay đổi, deadline nào áp dụng, cách kiểm tra tuân thủ và cách xin exception. Nếu policy chỉ được ghi trong tài liệu mà không có owner, kiểm tra hay lịch sử thay đổi, người đọc không biết đâu là yêu cầu hiện hành.

## 3. Từ policy thành kiểm soát có thể chạy

Sách gọi governance là *computational* khi policy và quy tắc được triển khai thành self-service hoặc automation. Đội xây nền tảng viết công cụ để domain tạo, đăng ký, kiểm tra và công bố data product theo một quy trình lặp lại được.

Hãy nhìn một lần công bố schema. Nếu kỹ sư phải gửi file cho trung tâm qua email, chờ review thủ công rồi nhận một câu trả lời không có log, quy tắc compatibility tồn tại nhưng chưa phải self-service. Nếu quy trình tự kiểm tra cấu trúc, chạy compatibility rule, kiểm tra owner và phân loại dữ liệu, ghi lại kết quả, rồi chặn publish khi vi phạm, policy đã có điểm enforcement cụ thể.

Tự động hóa không tự quyết định policy nào là hợp lý. Con người vẫn phải thống nhất mục tiêu, phạm vi, exception và người chịu trách nhiệm. Code chỉ giúp thực thi quyết định nhất quán hơn. Ở ranh giới liên domain, Chương 5 nêu năm năng lực nền: kiểm soát quy định với dữ liệu đang lưu chuyển; schema và standard có thể tương tác; quyền dựa trên role hoặc group; công cụ thực tế để token hóa, mã hóa và giải mã khi được phép; cùng lineage đi qua nhiều domain. Đây là các năng lực cần phối hợp, không phải năm nhãn có thể tự chứng minh compliance.

Vì thế, một control cần trả lời được bốn điều:

1. **Điều kiện nào được kiểm tra?** Ví dụ: sản phẩm restricted phải có owner, mục đích sử dụng và đường cấp quyền.
2. **Ở thời điểm nào?** Khi đăng ký schema, phát hành phiên bản, cấp quyền hay lúc consumer đọc.
3. **Nếu vi phạm thì sao?** Chặn publish, từ chối quyền, cách ly record hay cho phép exception có thời hạn.
4. **Bằng chứng ở đâu?** Lưu policy version, kết quả, identity đã yêu cầu và người phê duyệt ở nơi audit có thể tra cứu.

Một kiểm tra ở lúc đăng ký không thay thế enforcement lúc truy cập. Nếu quyền đọc topic được gỡ nhưng bản sao dữ liệu đã tải sang storage khác vẫn tồn tại, catalog không thể tự thu hồi bản sao. Mỗi bước cần một cơ chế kiểm soát tương ứng với nơi hành động thực sự xảy ra.

## 4. Lineage biến đường đi của dữ liệu thành đồ thị có thể kiểm tra

Lineage là đường đi của dữ liệu từ nguồn, qua những bước đã xử lý nó, tới sản phẩm và consumer. Một lineage graph có thể cho biết hệ thống nguồn nào tạo ra dữ liệu, ai công bố sản phẩm, bước nào chuẩn hóa hoặc lọc field, sản phẩm đầu vào nào được kết hợp, và ai chịu trách nhiệm cho mỗi kết quả.

Hình 5-1 trong sách minh họa hai đường: dữ liệu EMEA được chuẩn hóa, lọc theo policy GDPR rồi thành product dimension; dữ liệu Americas được chuẩn hóa thành fact product, sau đó được domain khác làm giàu thành product mới. Callout còn ghi domain và engineer đã công bố hoặc ghép dữ liệu. Điểm quan trọng không phải là tên của sơ đồ, mà là mỗi cạnh cần nói được dữ liệu nào được dùng và phép biến đổi nào tạo ra đầu ra.

~~~mermaid
flowchart LR
  A["Nguồn EMEA"] --> B["Chuẩn hóa"]
  B --> C["Lọc field theo policy"]
  C --> D["Dimension product<br/>Owner: domain EMEA"]
  E["Nguồn Americas"] --> F["Chuẩn hóa"]
  F --> G["Fact product<br/>Owner: domain Americas"]
  G --> H["Làm giàu với dữ liệu khác"]
  D --> H
  H --> I["Product đã làm giàu<br/>Owner: domain tiêu thụ"]
~~~

Nếu một consumer phát hiện dữ liệu sai, lineage giúp lần ngược tới nguồn và quy tắc đã chạy thay vì chỉ nhìn bản ghi cuối. Nếu nguồn thay schema, owner có thể tìm các sản phẩm downstream bị ảnh hưởng. Nếu một field nhạy cảm được bỏ trước khi publish, đồ thị phải cho biết field đó bị loại ở bước nào và policy nào yêu cầu việc đó.

Lineage tăng khả năng giải thích và điều tra, nhưng không chứng minh phép biến đổi đúng hoặc policy hợp pháp. Một graph thiếu bước, dùng metadata cũ hoặc ghi sai vẫn dẫn người dùng tới kết luận sai. Cần kiểm tra tính đầy đủ, thời điểm cập nhật, owner và nguồn phát sự kiện lineage; với dữ liệu nhạy cảm, không đưa secret hay giá trị PII thô vào metadata chỉ để “làm graph đầy đủ”.

## 5. Catalog giúp tìm sản phẩm, nhưng cần cho thấy hơn tên topic

Streaming data catalog là ứng dụng tổ chức danh mục data product cùng metadata để domain có thể tìm, hiểu và bắt đầu dùng sản phẩm. Một trang hữu ích có thể trả lời:

- Sản phẩm nói về thực thể hoặc sự kiện nào, mỗi record biểu diễn điều gì?
- Nguồn và các bước chuẩn hóa, làm giàu, lọc là gì?
- Ai là owner, ai hỗ trợ consumer và báo sự cố ở đâu?
- Schema, key, partition, retention, freshness và giới hạn phục vụ ra sao?
- Data được phân loại thế nào, có policy nào áp dụng và cách xin quyền là gì?
- Sản phẩm có consumer nào, dependency nào và dashboard nào theo dõi?

Catalog là cửa tìm kiếm và hiểu metadata; nó không nhất thiết là nơi lưu tất cả dữ liệu. Nội dung có thể đến từ registry, hệ thống lineage, policy engine, broker, công cụ observability và domain owner. Người dùng cần thấy một góc nhìn thống nhất, nhưng một “one-stop shop” không đồng nghĩa mọi hệ thống phía sau phải bị thay bằng một database trung tâm.

Catalog cũng nên cho thấy giới hạn năng lực phục vụ. Nếu sản phẩm đã gần mức throughput mà owner đo được, consumer cần biết trước khi nối thêm một workload lớn. Thông tin như throughput, số partition, số consumer và sự cố gần đây giúp người dùng đặt câu hỏi đúng. Các số đó cần đi kèm thời điểm đo, phạm vi và điều kiện tải; nếu không, một con số cũ dễ bị hiểu nhầm là lời hứa.

## 6. Metadata cũng có vòng đời và consumer

Metadata thường được tóm lại là “data about data”, nhưng định nghĩa đó quá rộng để thiết kế một product. Với một data platform, metadata có thể gồm định nghĩa bảng và cột, mô tả, quan hệ, validation rule, kiểu dữ liệu, owner, nguồn gốc và các phép biến đổi.

Consumer của metadata là người tìm sản phẩm, ứng dụng kiểm tra schema, pipeline dựng product derivative, đội bảo mật tra field nhạy cảm và owner điều tra incident. Do đó metadata phải đủ rõ để consumer biết dữ liệu đến từ đâu, được ghép như thế nào, field được bảo vệ ra sao và dùng được trong trường hợp nào. Một bảng tên `customer_data` mà không định nghĩa grain, owner hay mục đích vẫn buộc consumer tự suy đoán.

Trong một tổ chức có nhiều bản sao dữ liệu, metadata dùng chung giúp người đọc tìm đúng nguồn có thẩm quyền thay vì tự nối các bảng gần giống nhau. Nhưng “single source” cần được hiểu là một nguồn có trách nhiệm và contract rõ cho khái niệm đó, không phải cấm mọi bản sao. Replicas và derivatives có thể cần thiết; catalog phải chỉ ra chúng khác nguồn gốc ra sao.

Sách đề xuất coi metadata như slowly changing data: định nghĩa, owner hay policy có thể đổi theo thời gian, và sản phẩm cần công bố các thay đổi đó. Một lựa chọn là có data product metadata riêng, mô tả product trong domain, để người dùng và các product khác có thể tiêu thụ. Khi consumer cần metadata gần thời gian thực, stream sự kiện metadata có thể giữ các catalog view cập nhật. Nếu consumer chỉ tra cứu hàng ngày, một cơ chế đồng bộ theo lô có thể phù hợp hơn. Độ mới cần được chọn theo quyết định cần đưa ra, không phải vì kiến trúc đang dùng Kafka.

Metadata product có owner, schema và version riêng. Nếu một domain đổi nhãn field từ “internal” sang “restricted”, consumer cần biết policy version mới áp dụng từ khi nào và những sản phẩm downstream nào cần xử lý lại. Việc đẩy metadata nhanh mà không có version/effective time cũng có thể làm consumer áp dụng policy khác nhau cho cùng một record.

## 7. Schema làm rõ cấu trúc, chưa làm thay policy

Domain model giúp business expert và engineer nhận ra entity hoặc event có ý nghĩa. Schema mô tả cấu trúc và điều kiện dữ liệu để producer, consumer và công cụ có thể kiểm tra được. Ví dụ Employee có thể chứa employee ID, SSN, tên và địa chỉ. Example 5-1 biểu diễn entity này bằng JSON Schema:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.com/product.schema.json",
  "title": "Employee",
  "description": "An employee in your company",
  "type": "object",
  "properties": {
    "empid": {
      "description": "Identifier that is not a SSN",
      "type": "integer"
    },
    "SSN": { "description": "SSN", "type": "string" },
    "fname": { "description": "First name", "type": "string" },
    "lname": { "description": "Last name", "type": "string" },
    "address": { "description": "Address", "type": "string" }
  },
  "required": ["empid", "SSN", "fname", "lname", "address"]
}
```

`empid` được mô tả rõ là mã định danh riêng, không phải SSN; SSN được giữ dưới dạng chuỗi. `required` yêu cầu đủ năm key trong object, còn `type` kiểm tra kiểu của giá trị. Nó không yêu cầu chuỗi phải khác rỗng và cũng không quyết định ai được đọc SSN. Ví dụ chứa PII để minh họa entity; khi đưa vào product thật, cần cân nhắc bỏ field không cần thiết, phân loại, bảo vệ và giới hạn mục đích sử dụng.

Nhưng schema chỉ trả lời một phần câu hỏi governance. Nó có thể nói `SSN` là string, song điều đó không quyết định ai được đọc, field có cần đưa vào product hay không, retention bao lâu, hoặc có được dùng cho mục đích cụ thể hay không. Dữ liệu đúng kiểu vẫn có thể bị dùng sai mục đích. Với PII hoặc PHI, schema nên giúp nhận diện và đưa field vào quy trình phân loại, nhưng policy phải được thực thi ở điểm truy cập và biến đổi.

| Thông tin | Ví dụ | Schema có tự bảo đảm được không? |
| --- | --- | --- |
| Cấu trúc | `employeeId` là integer, `address` là string | Có thể kiểm tra một phần hình dạng. |
| Ý nghĩa | `employeeId` là mã nội bộ, không phải SSN | Cần mô tả nghiệp vụ và owner xác nhận. |
| Phân loại | `address` thuộc nhóm restricted | Cần taxonomy và policy nhận diện. |
| Quyền | Chỉ consumer có mục đích và quyền phù hợp mới đọc | Cần identity, policy decision và enforcement. |
| Nguồn gốc | Field được token hóa từ bảng HR | Cần lineage và metadata của phép biến đổi. |

Schema entity và schema message cũng có quan hệ nhưng không nhất thiết đồng nhất. Một Employee entity có thể chứa nhiều thuộc tính; event `EmployeeAddressChanged` có thể chỉ cần ID, địa chỉ mới và thời điểm hiệu lực. Công bố payload tối thiểu thường giúp giảm rủi ro và coupling, miễn consumer vẫn giải quyết được use case.

## 8. Thu lineage từ các job thực sự chạy

Lineage cần ghép metadata từ nhiều hệ thống vì scheduler, processor, broker và warehouse có thể không dùng chung format. OpenLineage là một chuẩn metadata mở để mô tả job, run, dataset input/output và metadata mở rộng qua facet. Trong mô hình này, **job** là định nghĩa tiến trình; **run** là một lần thực thi cụ thể; **dataset** là dữ liệu mà job đọc hoặc tạo. Event nối các đối tượng ấy để mô tả hoạt động và đường đi của dữ liệu.

Sách dùng OpenLineage cùng Marquez để lưu và hiển thị lineage, đồng thời gợi ý gọi API ở các bước của pipeline. Tại thời điểm sách viết, nhiều streaming engine chưa tích hợp sẵn; tác giả đề nghị dùng CI/CD để gửi START và COMPLETE. Đây là mô tả theo bối cảnh công cụ của sách, không phải quy tắc chung cho pipeline streaming hiện nay. Chuẩn hiện hành phân biệt job BATCH, STREAMING và SERVICE. Một job batch có điểm bắt đầu và kết thúc tự nhiên; một job streaming chạy liên tục nên thường cần phát event RUNNING theo chu kỳ hoặc cửa sổ, chứ không thể chờ một COMPLETE cuối cùng trong điều kiện bình thường. Hỗ trợ cụ thể còn tùy integration và phiên bản.

Figure 5-3 mô tả một luồng thu thập và tra cứu: các integration cho Airflow, Spark hoặc dbt gửi metadata vào API của OpenLineage; Marquez nhận và lưu lineage; người dùng xem graph trên UI hoặc truy vấn qua API. Đây là cách sách minh họa kiến trúc tại thời điểm xuất bản, không có nghĩa mọi integration tự thu được mọi field hay mọi phép biến đổi.

~~~mermaid
flowchart LR
  A[Airflow + OpenLineage integration] --> B[OpenLineage metadata API]
  C[Spark + OpenLineage integration] --> B
  D[dbt + OpenLineage integration] --> B
  B --> E[Marquez lineage repository]
  E --> F[Marquez UI]
  E --> G[Query API]
~~~

Chuẩn hiện hành còn tách event thực thi khỏi metadata thiết kế: `RunEvent` ghi nhận một lần chạy; `JobEvent` có thể mô tả metadata tĩnh của job; `DatasetEvent` mô tả thay đổi metadata của dataset như schema, owner hoặc documentation. Hai loại event sau không gắn với một run. Marquez hiện công bố HTTP API và UI; README của dự án ghi GraphQL là beta, nên cần kiểm tra trạng thái và endpoint theo đúng phiên bản triển khai.

Khi ghi lineage, một run nên mang đủ thông tin để consumer và người điều tra nối các bước lại:

- namespace và tên job ổn định, run ID và trạng thái;
- dataset input/output, schema hoặc phiên bản liên quan;
- transformations, enrichments, filters và lý do loại field;
- field nào đã tokenized hoặc encrypted cùng phương thức xử lý có thể tham chiếu;
- upstream product từ domain khác để graph vượt qua ranh giới;
- contact hoặc owner có thể trả lời câu hỏi về implementation.

Không ghi secret, token truy cập hay giá trị nhận diện cá nhân trực tiếp vào facet. Có thể lưu tên policy, version, ID của key reference hoặc link tới bằng chứng được kiểm soát quyền. Nếu một integration không tự phát lineage, đội có thể thêm instrumentation vào application hoặc pipeline; cần test tính đầy đủ và failure mode thay vì giả định một event CI/CD đã mô tả mọi thay đổi runtime.

## 9. Security metadata cần nối phân loại, identity và enforcement

Security metadata thường thiếu vì thông tin nằm rải rác trong broker ACL, identity provider, schema registry và code xử lý. Một consumer hoặc auditor cần biết field nào được bảo vệ, policy nào áp dụng, bước xử lý nào đã thực hiện và quyền nào đang có hiệu lực. Lineage có thể nối những bằng chứng này thành một đường có thể tra cứu.

Khi audit một field nhạy cảm, hãy lần theo từ nơi nó xuất hiện đến mọi product dẫn xuất: field nằm ở đâu, job nào đọc và biến đổi nó, lớp bảo vệ nào được áp dụng, ai hoặc service nào được phép đọc kết quả. Một lineage graph chỉ cho biết điều gì đã được khai báo và nối với nhau; nó không tự chứng minh rằng filter, tokenization hay ACL thực sự chạy đúng. Muốn kết luận, cần đối chiếu lineage với policy decision, cấu hình enforcement và audit log ở từng ranh giới. Nếu một bước không phát metadata hoặc không có bằng chứng enforcement, đó là khoảng trống cần xử lý, không phải một bước được mặc định là an toàn.

Khi dữ liệu đi qua nhiều domain, policy cần được duy trì theo đường đi. Nếu product nguồn có field email restricted và derivative lọc bỏ email, lineage cần ghi điều đó. Nếu derivative token hóa email, consumer cần biết mức bảo vệ, ai có thể resolve token và điều kiện nào cho phép thực hiện. Tokenization không mặc nhiên là anonymization; khả năng liên kết hoặc giải mã còn phụ thuộc thiết kế và quyền giữ lookup.

GDPR và HIPAA là hai ví dụ có phạm vi khác nhau. GDPR nói về việc xử lý personal data trong phạm vi quy định; HIPAA Privacy Rule xác định protected health information và áp dụng cho nhóm covered entities/business associates được nêu trong rule. Đừng biến một tag như `GDPR` hoặc `PHI` thành bằng chứng rằng tổ chức đã xác định đúng phạm vi áp dụng hay xử lý đúng. Cần phối hợp với bộ phận privacy/compliance; trang catalog nên trỏ tới policy và bằng chứng đã được tổ chức phê duyệt.

Hai mô hình cấp quyền thường gặp:

| Mô hình | Cách hỏi | Ví dụ |
| --- | --- | --- |
| RBAC | User hoặc service thuộc role nào? Role đó có quyền gì? | `customer-support-agent` được đọc product hỗ trợ khách hàng. |
| ABAC | Thuộc tính của subject, resource, action và context có thỏa policy không? | Consumer thuộc domain Fulfillment, dùng purpose `late-order-notice`, xin field email ở môi trường production và còn thời hạn quyền. |

ABAC không chỉ có nghĩa “cấp quyền theo field”. Policy có thể quyết định quyền trên product, row, field hay action tùy cơ chế enforcement. NIST SP 800-162 mô tả ABAC dựa trên thuộc tính của subject, object/resource, action và có thể cả environment. Dù dùng RBAC, ABAC hay kết hợp, phải xác thực identity trước khi đánh giá thuộc tính; nếu mapping giữa hai hệ thống không đáng tin, policy engine không nên tự đoán.

## 10. Metadata về sức chứa biến “có thể dùng” thành điều kiểm tra được

Product có schema đúng nhưng không thể chịu thêm consumer cũng chưa phải interface đủ thông tin. Catalog nên cho thấy thông lượng đã đo, số partition, giới hạn phục vụ, số consumer hiện tại, uptime hoặc sự cố trong một cửa sổ thời gian. Người dùng có thể quyết định liệu product đáp ứng workload của họ hay cần trao đổi với owner.

Các metric này cần có ngữ cảnh:

| Metric | Phải ghi cùng | Nếu thiếu ngữ cảnh |
| --- | --- | --- |
| Throughput MB/s | Cửa sổ đo, kích thước record, producer/consumer workload | Một kết quả benchmark bị hiểu như giới hạn cố định. |
| Partition count | Key strategy, skew, replication và thời điểm thay đổi | Số partition không cho biết hot key hoặc ordering risk. |
| Consumer count | Consumer group và mức sử dụng | Một nhóm nhàn rỗi bị tính như tải lớn, hoặc ngược lại. |
| Availability/outage | Khoảng thời gian, cách tính, maintenance và dependency | Số sự cố không tự chứng minh SLO hoặc SLA. |
| Serving limit | Ngưỡng đã kiểm tra, cảnh báo và owner escalation | Consumer chỉ biết quá tải sau khi pipeline đã trễ. |

Data product owner cung cấp hoặc chấp thuận lời hứa; platform có thể thu thập số liệu; catalog hiển thị số liệu với timestamp. Số consumer, số partition hay một tag “scalable” không phải cam kết nếu không có ngưỡng và cách đo.

Khả năng phục vụ cũng cần được nhìn dọc theo chuỗi derivative. Nếu một product nguồn chỉ còn ít headroom, sản phẩm được biến đổi từ nó không thể tự hứa một mức throughput lớn hơn mà không có phép đo hoặc tài nguyên bổ sung. Theo dõi cả số consumer hiện tại, giới hạn đã kiểm tra và tín hiệu gần ngưỡng giúp consumer trao đổi với owner trước khi triển khai; owner có thể cấp thêm capacity hoặc đề xuất một product khác. Số outage trong một năm là lịch sử của một cửa sổ cụ thể, không tự biến thành uptime guarantee.

## 11. Sinh trang product từ AsyncAPI, nhưng giữ rõ ranh giới

AsyncAPI mô tả giao diện bất đồng bộ. Khi document đã khai báo server, channel, message, operation và các metadata liên quan, Generator có thể dùng document cùng template để tạo HTML hoặc tài liệu khác. Pipeline công bố có thể lấy spec đã review, chạy một phiên bản CLI/template đã pin, rồi đưa output vào catalog hoặc site nội bộ.

Trang sinh ra giúp người đọc xem contract và liên kết tới owner, schema, lineage, dashboard hoặc request-access workflow. Nếu spec đổi, pipeline có thể tái sinh trang để giảm lệch giữa contract và tài liệu. Việc pin phiên bản generator/template và kiểm tra diff output giúp biết thay đổi đến từ schema hay từ công cụ sinh.

Trong ví dụ của sách, một file AsyncAPI có thể mô tả nhiều product để trang được sinh ra tổng hợp chúng; tổ chức cũng có thể tùy biến HTML cho catalog của mình hoặc để plugin hiển thị nội dung từ spec khi người dùng mở trang. Đây là hai cách trình bày: xuất trang tĩnh theo pipeline hoặc dựng trang động từ contract. Cả hai vẫn cần nối tới metadata ownership và service xử lý access request; generator không tự tạo các service đó. Ví dụ CLI `ag` của sách và cú pháp AsyncAPI CLI hiện nay thuộc những phiên bản/công cụ khác nhau, nên không nên sao chép lệnh trong sách vào pipeline hiện tại mà chưa kiểm tra.

Ví dụ theo cú pháp AsyncAPI CLI hiện được tài liệu hóa; chọn đúng phiên bản CLI/template cho repository trước khi dùng:

~~~sh
asyncapi generate fromTemplate asyncapi.yaml @asyncapi/html-template@3.5.4 -o ./generated
~~~

Đây chỉ là lệnh sinh tài liệu. Nó không tạo topic, không cấp ACL, không xác nhận mọi claim trong contract đúng, không tự cấp credentials và không thực thi request-access flow. Các nút Request Access, Create Connector hay Create Spring Client trong hình của sách là giao diện có thể gắn hành động do tổ chức xây; một nút HTML chỉ trở thành quy trình thật khi nó gọi service có state, kiểm tra policy, audit và quyền rollback/revoke.

## 12. Registry có thể lưu contract; catalog cần giải quyết cả discovery và use

API registry hoặc schema registry giải quyết một phần bài toán: lưu artifact, quản lý version, kiểm tra compatibility và để producer/consumer tham chiếu cùng một contract. Apicurio Registry, chẳng hạn, hỗ trợ artifact AsyncAPI cùng nhiều dạng schema, và cung cấp API để thêm, cập nhật hoặc bỏ artifact. Đó là năng lực hữu ích để công bố spec.

Trong ví dụ Apicurio của sách, người dùng tìm product theo tên, group, mô tả, label, global ID hoặc content ID, rồi dùng thông tin liên hệ trong artifact để hỏi domain. Đây là luồng discovery của demo; trường tìm kiếm cụ thể phụ thuộc phiên bản và cấu hình Registry đang chạy. Trang sản phẩm và artifact giúp tìm contract, nhưng việc ai được dùng dữ liệu vẫn phải dựa vào identity, policy và enforcement riêng.

Catalog thường cần thêm product semantics, owner, lineage, classification, SLO, giới hạn, consumer, hướng dẫn quyền và workflow. Một registry có search và generated documentation vẫn không tự biết ai có quyền dùng field nào, ai duyệt request hoặc ai xử lý sự cố. Cần xem năng lực theo phiên bản đang triển khai, rồi quyết định registry đóng vai trò thành phần nào trong catalog.

Sách mô tả Apicurio như registry tạm dùng để đăng ký AsyncAPI, rồi nêu khả năng mở rộng nó thành catalog có workflow. Sách cũng ghi tại thời điểm viết chưa có open-source catalog hỗ trợ AsyncAPI. Tài liệu Apicurio hiện hành mô tả API Registry có thể đăng ký, duyệt/tìm API design và hiển thị tài liệu; vì vậy câu nhận xét lịch sử về “không có catalog” không nên được lặp lại như sự thật hiện tại. Nhưng registry vẫn không tự cung cấp toàn bộ quyết định ownership, policy và access workflow của mọi tổ chức.

Bảng 5-1 còn đặt các công cụ vào những vai trò khác nhau. Đây là danh sách ví dụ của sách, không phải bảng xếp hạng hay khuyến nghị dùng mọi công cụ cùng lúc:

| Công cụ trong sách | Vai trò được nêu | Điều cần phân biệt |
| --- | --- | --- |
| Apicurio Registry | Registry AsyncAPI được dùng tạm như catalog; tác giả gợi ý có thể mở rộng thêm workflow. | Registry lưu và tìm artifact; workflow cần triển khai riêng. |
| Confluent Schema Registry | Đăng ký schema và kiểm tra compatibility, với JSON, Avro và Protobuf trong bảng của sách. | Schema compatibility không quyết định data semantics hay quyền truy cập. |
| Karapace | Phương án mã nguồn mở tương tự Schema Registry được sách nêu. | Kiểm tra khả năng tương thích, phiên bản và vận hành thực tế trước khi chọn. |
| OpenLineage/Marquez | Theo dõi lineage có thể nối qua nhiều domain. | Độ đầy đủ phụ thuộc integration và metadata mà job phát ra. |
| Datadog, AppDynamics, New Relic, Prometheus, Grafana | Thu thập và quan sát application health/metrics; Prometheus và Grafana được sách nêu như công cụ mã nguồn mở. | Observability của ứng dụng bổ sung cho catalog; nó không thay catalog hay policy engine. |

Từ phần tổng kết chương, một catalog hỗ trợ workflow này tối thiểu cần ba khả năng: giao diện phù hợp cho data product engineer, owner và consumer; nhận AsyncAPI YAML khi product được đăng ký hoặc cập nhật; và xử lý yêu cầu truy cập. Khi chọn giải pháp, hãy kiểm tra ba việc này cùng nơi lưu contract, lineage, quyền, quyết định và audit sẽ nằm.

## 13. Access workflow phải lưu trạng thái, quyết định và đường thu hồi

Một quy trình xin quyền có thể bắt đầu từ trang catalog, nhưng phải thực hiện ở các service kiểm soát thực tế:

1. Consumer tìm product và đọc semantics, classification, owner, lineage, retention cùng hướng dẫn.
2. Consumer khai mục đích, service identity, môi trường, fields hoặc topic cần dùng, thời hạn và workload ước tính.
3. Policy system xác thực identity, kiểm tra baseline liên domain, purpose và classification.
4. Domain owner hoặc người được ủy quyền đánh giá business/regulatory context và cấp, từ chối hoặc đề nghị product đã lọc khác.
5. Hệ thống provisioning cấp quyền tối thiểu ở broker/schema/API; credentials được tạo và phân phối qua identity/secret mechanism phù hợp, không nhét vào AsyncAPI YAML hay trang public.
6. Quyết định, policy version, approver, scope và expiry được ghi lại. Khi hết hạn, owner đổi, purpose chấm dứt hoặc incident xảy ra, quyền có thể được rà soát hoặc thu hồi.

Trong hình 5-7, consumer tìm product rồi gửi request. Owner có thể grant để consumer tạo connector/client, hoặc deny và gợi ý product thay thế. Đó là một mẫu workflow, không phải chuỗi nút bắt buộc. Tổ chức có thể cần bước privacy review, data-use agreement hoặc xác nhận workload. Điều quan trọng là mỗi trạng thái có người chịu trách nhiệm, deadline, lý do quyết định và cách quay về trạng thái an toàn nếu provisioning lỗi.

Hai nhánh trong hình làm rõ kết quả nhìn từ phía consumer: nếu được duyệt, họ nhận credentials rồi ingest product vào domain qua connector hoặc client; nếu bị từ chối, họ nhận thông báo và có thể được gợi ý product khác. Credentials chỉ nên đến sau quyết định được audit và provisioning đúng scope; nút trên trang HTML không phải nơi thực thi quyền.

## 14. Quyền quyết định cần chia theo thứ được sở hữu

Sách giao đội centralized engineers xây self-service và quản lý metadata/security; domain engineers xác định domain model, schema và quyền truy cập. Đây là một mô hình triển khai tham khảo. Nếu diễn giải rằng trung tâm sở hữu mọi metadata, schema và quyết định bảo mật, domain mất quyền với chính nghĩa dữ liệu và đội trung tâm thành bottleneck.

Có thể tách quyền như sau:

| Công việc | Nền tảng/federation | Domain |
| --- | --- | --- |
| Bộ từ vựng chung, mức phân loại tối thiểu, quy tắc tương thích bắt buộc | Đề xuất, điều phối và mã hóa baseline; lưu policy version | Tham gia thống nhất, khai báo classification đúng cho product |
| Ý nghĩa, grain, source of truth, event semantics | Cung cấp schema/tooling và validation | Domain producer quyết định và chịu trách nhiệm |
| Schema registry và kiểm tra compatibility | Vận hành registry, áp compatibility mode và quy trình đổi | Thiết kế semantics, chọn thời điểm phát hành, xử lý migration của consumer |
| Identity federation và policy enforcement point | Cung cấp kết nối, policy engine, audit và provisioning primitives | Ánh xạ identity local đáng tin, cung cấp context và duyệt use trong phạm vi domain |
| Lineage platform và metadata contract | Thu thập, lưu, nối graph, chuẩn hóa API | Emit nguồn, transformations, schema, owner/contact đúng theo từng bước |
| Quyền truy cập product | Broker/registry thực thi policy và log thay đổi | Owner đánh giá mục đích, cho phép/từ chối, đề xuất derivative phù hợp |
| Incident và exception | Escalation liên domain, quản lý exception có thời hạn | Xử lý lỗi nguồn, chất lượng, meaning và thông báo consumer |

Trong ví dụ phân công cụ thể của sách, đội tập trung vận hành streaming catalog, schema registry và khả năng nối lineage graph; tích hợp xác thực như LDAP/SSO và mã hóa khi dữ liệu đi giữa domain. Đội domain thường là các application engineer có hiểu biết sâu về quy trình nghiệp vụ; họ cần công cụ low-code để dựng và công bố product, định nghĩa schema từ domain model, khai báo authorization và chọn cách xử lý dữ liệu nhạy cảm. Sách giao việc kiểm soát schema evolution cho đội tập trung để tránh phá vỡ consumer hiện có, còn ACL hoặc role-based ACL trên streaming platform là nơi thực thi quyền. Có thể thay đổi cách chia đội, nhưng phải giữ đủ ba mắt xích: domain chịu trách nhiệm ý nghĩa và use được phép; platform cung cấp cơ chế dùng chung; enforcement point thực sự chặn hoặc cho phép truy cập.

Trong Chương 5, sách xem trách nhiệm của **data steward** gần với **data product owner**: bảo đảm chất lượng, khả năng truy cập, bảo mật và metadata của product. Tên vai trò có thể khác hoặc một tổ chức có thể chia việc giữa nhiều người. Nếu tách vai trò, cần chỉ rõ ai duy trì metadata/lineage, ai trả lời consumer và ai chịu trách nhiệm khi product không đạt lời hứa; không để trách nhiệm biến mất ở điểm bàn giao.

Sách gợi ý central team điều khiển schema evolution để bảo vệ consumer hiện hữu. Có thể tập trung **cơ chế kiểm tra compatibility** ở registry, nhưng không nên đồng nhất điều đó với việc đội trung tâm quyết định semantics. Domain vẫn cần sở hữu ý nghĩa và lên kế hoạch thay đổi; federation áp các ràng buộc version/compatibility đã thống nhất. Tương tự, platform có thể cấp quyền qua API, nhưng owner của dữ liệu quyết định use nào hợp lệ trong policy.

## 15. Theo một request qua hai chuẩn identity khác nhau

Giả sử Customer Support cung cấp product `customer-contact.v1`. Fulfillment muốn dùng email để thông báo đơn giao trễ. Customer Support nhận principal dạng `customer-care`; Fulfillment chạy service có identity `svc-fulfillment-prod`. Không được giả định hai chuỗi này cùng nghĩa chỉ vì chúng cùng xuất hiện trong một hệ thống request.

| Bước | Input và quyết định | Trạng thái sau bước |
| --- | --- | --- |
| Tìm product | Fulfillment đọc catalog: owner Customer Support, field email restricted, purpose được chấp thuận là thông báo đơn, freshness/retention và lineage đã công bố. | Consumer biết data cần xin và ai sở hữu. |
| Gửi yêu cầu | Service identity `svc-fulfillment-prod` yêu cầu field email cho purpose `late-order-notice`, production, đơn hàng của luồng Fulfillment, thời hạn 30 ngày. | Request có principal, purpose, scope và expiry; chưa có quyền. |
| Ánh xạ danh tính | Identity layer xác minh issuer/service account rồi ánh xạ sang thuộc tính domain Fulfillment và workload production. | Không dùng raw string do consumer tự khai để tự cấp quyền. |
| Đánh giá policy | Baseline liên domain yêu cầu authenticated principal, purpose, classification, owner, audit và expiry. Domain kiểm tra yêu cầu có cần email không. | Policy đủ điều kiện mới chuyển tới owner; thiếu thuộc tính thì dừng. |
| Owner quyết định | Customer Support duyệt đúng field và purpose, hoặc từ chối và đề nghị product `customer-contact-limited` chỉ có callback token. | Quyết định có lý do, người duyệt và thời hạn. |
| Provision | Platform tạo ACL/scope tối thiểu và phân phối thông tin xác thực qua secret mechanism được tổ chức chấp thuận. | Consumer đọc được đúng phạm vi đã cấp; event access được audit. |
| Rà soát/thu hồi | Khi purpose kết thúc hoặc contract đổi, quyền hết hạn hoặc bị thu hồi; catalog ghi product/version và contact hiện hành. | Consumer không giữ quyền cũ vô thời hạn. |

Nếu identity provider của Fulfillment không có mapping đáng tin sang các thuộc tính mà federation policy cần, request phải ở trạng thái pending hoặc denied cho tới khi domain đăng ký một mapping được phê duyệt. Không được “fallback” sang cấp quyền chỉ vì request đến từ một tên service dễ nhận biết. Nếu email không cần thiết cho mục đích giao hàng trễ, owner có thể từ chối field đó và đưa ra derivative ít nhạy cảm hơn. Như vậy, bộ quy tắc chung giữ interoperability; mỗi domain vẫn quyết định ý nghĩa, classification và quyền chia sẻ của sản phẩm mình.

## 16. Tự kiểm tra: thống nhất điều gì để không tước quyền domain?

Hãy thử trả lời trước khi đọc phần dưới: hai domain không cùng identity provider muốn dùng một product có field restricted. Nếu buộc họ chuyển sang một kho user duy nhất thì đã liên kết governance chưa? Nếu chỉ cho mỗi domain tự khai “đã có quyền” thì sao?

**Cách suy luận:** consumer identity cần được xác thực và ánh xạ tới thuộc tính có ý nghĩa trong policy; product cần owner, classification, lineage và phạm vi use; domain owner phải có chỗ duyệt hoặc từ chối theo trách nhiệm của mình; platform cần enforcement và audit. Chuẩn chung nằm ở claim/purpose/decision/evidence tại ranh giới, không nhất thiết ở vendor hay database định danh bên trong mỗi domain.

Một topic và schema chưa đủ. Một catalog và tag cũng chưa đủ. Governance chỉ thực sự hỗ trợ chia sẻ khi người dùng tìm được contract, hiểu được metadata, có đường xin quyền, policy được thi hành ở điểm truy cập, lineage giải thích được các phép biến đổi, và quyết định có người chịu trách nhiệm.

## 17. Nguồn và giới hạn

Phần governance liên kết, metadata, lineage, catalog, access workflow và phân vai được diễn giải từ *Streaming Data Mesh*, Chương 5, PDF tr.103–117; PDF tr.118 là trang trắng. Các ví dụ Customer Support–Fulfillment và mọi identity, policy, số liệu là mô hình dạy học, không phải hệ thống đã chạy.

- [AsyncAPI Generator: cách dùng CLI và template](https://www.asyncapi.com/docs/tools/generator/usage): đối chiếu cách sinh HTML từ AsyncAPI document; phiên bản CLI/template trong ví dụ phải được pin và kiểm tra tại dự án.
- [AsyncAPI CLI: usage](https://www.asyncapi.com/docs/tools/cli/usage): đối chiếu cú pháp `generate fromTemplate` hiện tại; lệnh `ag` trong ví dụ sách là ví dụ theo phiên bản của sách.
- [Apicurio Registry](https://www.apicur.io/registry/), [REST API tìm artifact](https://www.apicur.io/registry/docs/apicurio-registry/3.4.x/getting-started/assembly-managing-registry-artifacts-api.html) và [tìm theo nội dung/cấu trúc](https://www.apicur.io/registry/docs/apicurio-registry/3.4.x/getting-started/assembly-configuring-content-search.html): đối chiếu hỗ trợ API design/AsyncAPI và cách tìm theo metadata, nội dung hoặc cấu trúc ở phiên bản hiện hành; không coi Registry là toàn bộ governance workflow.
- [OpenLineage: Job Type facet](https://openlineage.io/docs/spec/facets/job-facets/job-type/): đối chiếu BATCH/STREAMING/SERVICE và kiểu phát metadata cho job dài hạn; kiểm tra ngày 22-11-2026.
- [OpenLineage: Object Model](https://openlineage.io/docs/spec/object-model/) và [Run Cycle](https://openlineage.io/docs/spec/run-cycle/): đối chiếu `RunEvent` với metadata thiết kế `JobEvent`/`DatasetEvent`, cùng vòng đời job; kiểm tra ngày 22-11-2026.
- [Marquez project README](https://github.com/MarquezProject/marquez): đối chiếu luồng thu thập OpenLineage, HTTP API, UI và trạng thái beta của GraphQL; kiểm tra ngày 22-11-2026.
- [NIST SP 800-162 về ABAC](https://nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.800-162.pdf): đối chiếu thuộc tính subject, resource, action và context; không đồng nhất ABAC với field-level authorization.
- [GDPR trên EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/) và [HIPAA Privacy Rule trên HHS](https://www.hhs.gov/hipaa/for-professionals/privacy/index.html): xác nhận đây là hai phạm vi quy định khác nhau; bài không thay thế phân tích applicability, policy hoặc tư vấn pháp lý.

Tên sản phẩm, API, integrations và workflow trong sách có thể khác phiên bản đang triển khai. Hãy kiểm tra documentation theo phiên bản repository dùng; đừng xem một nhãn, schema hoặc trang catalog là bằng chứng tự thân rằng dữ liệu đã được bảo vệ hay policy đã được tuân thủ.

---
title: "CQRS, projection và độ mới của query"
category: "System Design"
tags: ["system-design", "microservices", "cqrs", "projection", "eventual-consistency"]
description: "Theo dõi đơn O-42 từ lúc ghi vào service sở hữu đến khi xuất hiện trong màn hình lịch sử, qua đó hiểu read model, độ trễ, cách đọc lại và rebuild."
updated: 2026-11-28
translationKey: "system-design/cqrs-projections-and-query-consistency"
draft: false
---

Khách vừa tạo đơn O-42. API trả về “đã nhận đơn”, nhưng khi màn hình lịch sử tải lại, đơn vẫn chưa xuất hiện. Có phải dữ liệu bị mất không? Chưa chắc. Lệnh có thể đã được lưu ở nơi sở hữu đơn, trong khi bản dữ liệu dành cho truy vấn vẫn đang chờ nhận và xử lý event.

Ta sẽ lần theo hai phiên bản của cùng một dữ liệu: mô hình dùng để bảo vệ quy tắc khi ghi và mô hình dùng để trả lời truy vấn. Từ đó, ta có thể quyết định khi nào cần một read model riêng, hệ thống nên báo gì trong khoảng chờ, và làm sao khôi phục một projection bị xóa hoặc tụt lại.

Bài này giả định bạn đã biết [service sở hữu dữ liệu và hợp đồng riêng](/vi/notes/system-design/service-communication-and-contract-boundaries/) cùng [API composition](/vi/notes/system-design/api-gateway-bff-and-composition/). Nếu vài service vẫn có thể được hỏi trực tiếp và ghép kết quả đủ nhanh, API composition thường đơn giản hơn. CQRS hữu ích khi một query lặp lại, tốn kém hoặc có cách truy cập khác hẳn cách ghi. Phần phát event bền vững được giải thích ở bài [dual write và outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/).

## Một service có thể cần một cách ghi và một cách đọc khác nhau

Service Order phải trả lời những câu hỏi như: người mua có được đặt đơn này không, giá có còn hợp lệ không, và đơn đang ở trạng thái nào? Mô hình ghi (*write model*) giữ dữ liệu và quy tắc cần thiết để xử lý những lệnh đó. Nó được thiết kế quanh hành vi và invariant của nghiệp vụ.

Màn hình lịch sử lại cần một dạng dữ liệu khác: liệt kê nhiều đơn của một khách, sắp theo ngày tạo, hiển thị nhà hàng, tổng tiền và trạng thái giao hàng. Nếu những trường này nằm trong nhiều service, mỗi lần mở trang có thể phải gọi nhiều nơi rồi ghép lại. Khi phép ghép ngày càng tốn thời gian hoặc cần lọc, sắp xếp và phân trang xuyên qua các service, có thể rẻ hơn khi duy trì sẵn một mô hình đọc (*read model*).

CQRS là viết tắt của *Command Query Responsibility Segregation*: tách trách nhiệm xử lý lệnh làm thay đổi dữ liệu khỏi trách nhiệm trả lời truy vấn. Sự tách này có thể chỉ là hai đường đi trong cùng ứng dụng và cùng database. Khi nhu cầu thực sự khác nhau, command side và query side có thể dùng hai schema hoặc hai database khác nhau.

CQRS không buộc hệ thống phải dùng event sourcing. Order Service vẫn có thể lưu hàng hiện tại trong bảng quan hệ rồi phát OrderCreated, OrderPaid hoặc OrderCancelled sau mỗi thay đổi. Event giúp query side cập nhật view; nó không nhất thiết là bản ghi duy nhất có thể dùng để khôi phục toàn bộ Order. CQRS cũng không mặc định đòi hai database khác loại.

CQRS có thể giúp query liên-service tránh các lần join lớn trong bộ nhớ, phục vụ nhiều dạng truy vấn bằng các view riêng, và tạo read side cho hệ thống dùng event sourcing. Nó cũng tách trách nhiệm giữa mô hình giữ invariant ghi và mô hình tối ưu cho câu hỏi đọc. Đổi lại, đội phải vận hành query service, event handler và dữ liệu sao chép; phải xử lý replication lag và thêm luồng sửa hoặc dựng lại khi projection sai. Đây là lợi ích có thể đạt được, không phải thuộc tính tự sinh ra chỉ vì đặt tên CQRS.

Các ví dụ trong *Microservices Patterns* cho thấy vì sao một query có thể khó ngay cả khi ta đã biết service nào giữ dữ liệu. `findOrderHistory(consumerId, pagination, filter)` cần tìm nhiều đơn, lọc theo tuổi đơn, trạng thái hoặc từ khóa trong tên nhà hàng và món ăn, rồi trả các dòng lịch sử đã sắp xếp. Nhưng các trường cần lọc và sắp không nằm ở mọi nơi: Order và Kitchen giữ thông tin món, còn Delivery hay Accounting không có dữ liệu để lọc theo từ khóa; một số service cũng không lưu `orderCreationDate` để sắp xếp. API composer có thể tải các tập dữ liệu lớn về rồi join trong bộ nhớ, như Figure 7.7 minh họa, hoặc tìm ID trước rồi hỏi từng provider. Cách thứ hai chỉ thực tế nếu provider có bulk API; gọi riêng từng đơn dễ tạo quá nhiều network request.

Query `findAvailableRestaurants(address, time)` lại cần tìm địa điểm trong một phạm vi giao hàng. Nếu database của Restaurant Service hỗ trợ kiểu dữ liệu, index và truy vấn địa lý, service có thể trả lời hiệu quả bằng geospatial index. Nếu không, hệ thống có thể duy trì bản sao dữ liệu nhà hàng trong một cấu trúc được tối ưu cho phép tìm này. Sách nêu Geospatial Indexing Library for DynamoDB làm ví dụ về cách tạo index địa lý trên một bảng; đây là ví dụ triển khai trong sách, không phải lựa chọn bắt buộc. Bản sao phải được cập nhật khi dữ liệu gốc đổi. Ví dụ cũng cho thấy nơi sở hữu dữ liệu chưa chắc là nơi hợp nhất để thực hiện query quan trọng hoặc tải cao: nhóm Restaurant Service quản lý hồ sơ và menu, còn nhóm Order Service có thể đảm nhận tìm nhà hàng cho luồng đặt đơn để tách hai trách nhiệm.

CQRS tổ chức đường ghi và đường đọc thành các mô hình riêng. Command side giữ domain model, kiểm tra quy tắc và thực hiện create/update/delete; query side nhận các event do owner phát ra, cập nhật một read model rồi trả lời GET. Những truy vấn đơn giản, như đọc theo khóa chính và không cần join, vẫn có thể đi qua command side. Query phức tạp có thể dùng một hoặc nhiều view và chọn kiểu database phù hợp với từng access pattern. View có thể nằm trong cùng service hoặc thành query-only service: ví dụ Order History Service nhận event từ Order, Kitchen, Delivery và Accounting rồi phục vụ `findOrderHistory()`. Query-only service không nhận command thay cho các owner; nó giữ dữ liệu đọc được sao chép để trả query, nên có thể cập nhật gần thời gian thực nhưng vẫn có độ trễ. CQRS mở rộng cách làm quen thuộc là dùng RDBMS làm system of record và một search database như Elasticsearch cho truy vấn văn bản: query view có thể dùng nhiều loại store hơn, nhưng vẫn phải được đồng bộ với event từ owner.

Vì event store thường chỉ hỗ trợ truy vấn cơ bản theo khóa, ứng dụng event sourcing cần read view nếu phải phục vụ lịch sử, tìm kiếm hay sắp xếp theo các mẫu khác. Sách trình bày CQRS như phần đi cùng event sourcing trong trường hợp đó; điều quan trọng là chọn view theo query thực tế, không phải thêm CQRS vào mọi service. Cùng một nguyên tắc giải thích bốn lợi ích được liệt kê trong Chương 7: query liên-service tránh join lớn ở thời điểm đọc, nhiều query có thể có view riêng, ứng dụng event-sourced có thể tạo read side phù hợp, và trách nhiệm truy vấn có thể tách khỏi service sở hữu dữ liệu.

## Chọn giữa ghép tại thời điểm đọc và giữ sẵn một view

Giả sử màn hình cần thông tin đơn, nhà hàng, giao hàng và thanh toán. Ta có hai cách tổ chức truy vấn:

| Cách | Dữ liệu được ghép khi nào? | Hợp khi | Chi phí chính |
| --- | --- | --- | --- |
| API composition | Khi request đến; một composer gọi API của các service sở hữu dữ liệu rồi ghép response | Ít nguồn dữ liệu, số lượng gọi và latency chấp nhận được, cần dữ liệu mới từ các owner | Mỗi request phụ thuộc thời gian phản hồi và khả năng sẵn sàng của các provider; join, sort hoặc filter xuyên service có thể khó |
| CQRS read model | Trước đó; consumer xử lý thay đổi rồi cập nhật view được tạo cho truy vấn | Query thường xuyên, cần tìm kiếm hoặc sắp xếp liên-service, hay read/write có tải và cấu trúc rất khác nhau | Thêm event handler, lưu trữ, độ trễ, quy tắc phục hồi, giám sát và công việc thay đổi schema |

Ví dụ trong *Microservices Patterns* làm rõ chi phí của composition: request gọi nhiều service và database nên tốn thêm tài nguyên mạng, tính toán và chi phí vận hành. Với `findOrder`, sách minh họa rằng nếu composer cùng bốn provider đều có availability 99,5%, phép nhân đơn giản cho endpoint cần đủ cả năm thành phần là `0,995⁵ ≈ 97,5%`. Composer có thể trả dữ liệu đã cache khi provider lỗi, nhưng dữ liệu ấy có thể cũ; đó là đánh đổi về độ mới, không phải cách làm dữ liệu mới trở lại. Phần cache tiếp tục, lựa chọn trả dữ liệu thiếu và phân tích transactional consistency bắt đầu ở p258, thuộc R0258. Bài [API gateway, BFF và API composition](/vi/notes/system-design/api-gateway-bff-and-composition/) giải thích chi tiết cách composition hoạt động.

API composition không tạo một snapshot transaction chung cho nhiều service. Một response có thể ghép Order ở thời điểm t₁ với Delivery ở thời điểm t₂. CQRS cũng không tự tạo snapshot như vậy: view được cập nhật từ nhiều luồng thay đổi và có thể đang đi sau. Điểm khác nhau là composition hỏi các owner trong lúc đọc, còn CQRS đổi một phần độ tươi tức thời lấy khả năng truy vấn và tải đọc dự đoán được hơn.

Hãy bắt đầu bằng API composition nếu số lời gọi còn ít và đáp ứng được yêu cầu. Chọn CQRS khi có một query cụ thể mà cách ghép trực tiếp không còn đáp ứng được; đừng thêm projection chỉ vì hệ thống đã có broker.

## Theo dấu O-42 từ command tới màn hình lịch sử

Giả sử Order Service lưu đơn trong database của mình. Sau khi chấp nhận command, service ghi trạng thái đơn và ý định phát event trong cùng transaction cục bộ; relay phát event sau đó. Bài [dual write và outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích ranh giới transaction này. Query service nhận event và cập nhật bảng lịch sử riêng.

Để trace dễ theo dõi, ta giả định Order có version tăng theo từng thay đổi của chính đơn đó. Version 12 có nghĩa là trạng thái O-42 đã đi qua 12 lần cập nhật theo quy tắc version của Order Service; nó không phải số thứ tự toàn hệ thống.

| Thời điểm | Order Service | Query service | Điều người mua thấy |
| --- | --- | --- | --- |
| t₀ | Command CreateOrder được xác thực; database commit O-42 ở trạng thái Accepted, version 12, cùng event OrderCreated | Chưa nhận event | API có thể trả “đã tạo”, nhưng list chưa có O-42 |
| t₁ | Order và event đã commit | Event đang trên đường tới consumer hoặc consumer đang xử lý | Query vẫn trả view cũ; đây là độ trễ, chưa chứng minh dữ liệu nguồn bị mất |
| t₂ | Nguồn vẫn ở version 12 | Consumer cập nhật entry O-42, đặt trạng thái Accepted và version 12 | List bắt đầu có O-42 |
| t₃ | Đơn chuyển sang Preparing, phát version 13 | Projection xử lý event tiếp theo | Nếu consumer chưa xong, list có thể hiện Accepted dù nguồn đã là Preparing |

~~~mermaid
sequenceDiagram
  participant C as Client
  participant O as Order Service
  participant DB as Order database
  participant B as Event channel
  participant Q as Query projector
  participant V as Read view
  C->>O: CreateOrder
  O->>DB: Commit O-42 + publication intent
  DB-->>O: Commit thành công
  O-->>C: Accepted, orderId O-42, version 12
  O->>B: OrderCreated(v12)
  B->>Q: Giao event
  Q->>V: Upsert entry O-42, version 12
  C->>V: GET lịch sử
  V-->>C: O-42, asOfVersion 12
~~~

Sơ đồ cho thấy hai thời điểm khác nhau: command đã thành công ở database của Order Service và projection đã bắt kịp event. Response đầu tiên không nên giả vờ rằng query view đã cập nhật nếu điều đó chưa được xác nhận. Ngược lại, một query chưa thấy O-42 cũng không đủ để kết luận command thất bại; client cần phân biệt kết quả của lệnh với độ mới của bản đọc.

Trong trace này, event OrderCreated chứa dữ kiện đủ để tạo entry lịch sử. Nếu event chỉ mang một thay đổi từng phần, projector phải có cách nhận biết thiếu phiên bản trước đó thay vì lặng lẽ bỏ qua một bước cần thiết. Phần kiểm tra thứ tự sẽ quay lại điều này.

## Thiết kế view bắt đầu từ câu hỏi cần trả lời

Đừng bắt đầu bằng câu “dùng database nào cho CQRS?”. Hãy viết ra query và dữ liệu mà query cần:

- Màn hình hỏi: “Lịch sử đơn của khách C-17, mới nhất trước, mỗi trang 20 đơn.”
- Kết quả cần mã đơn, thời điểm tạo, nhà hàng, tổng tiền và trạng thái hiển thị.
- Bản ghi cần tìm theo customerId rồi sắp theo createdAt.
- Có thể cần lọc theo trạng thái; nếu vậy phải quyết định trạng thái nào là bộ lọc chính và cách phân trang tương ứng.

Một view quan hệ có thể biểu diễn truy vấn bằng bảng như sau. Đây là lược đồ minh họa, không phải migration đã chạy:

~~~sql
CREATE TABLE order_history (
  order_id       TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL,
  created_at     TIMESTAMP NOT NULL,
  restaurant     TEXT NOT NULL,
  total_cents    BIGINT NOT NULL,
  display_status TEXT NOT NULL,
  order_version  BIGINT NOT NULL
);

CREATE INDEX order_history_by_customer_time
  ON order_history (customer_id, created_at DESC);
~~~

Mỗi event được chuyển thành một cập nhật lên những trường mà view sở hữu. Khách có thể đổi địa chỉ hay service giao hàng có thể cập nhật trạng thái; projector phải biết event nào cung cấp trường nào, field vắng mặt có nghĩa là “giữ nguyên”, “xóa” hay “chưa biết”, và cách xử lý một cập nhật cũ.

Chọn nơi lưu theo dạng đọc, cách cập nhật, khối lượng và chi phí vận hành. Bảng quan hệ có thể tiện cho join trong một view; document store có thể hợp khi một màn hình đọc cả document; search engine hợp khi cần tìm văn bản; graph store hợp cho truy vấn quan hệ nhiều bước. Đây là lựa chọn cho projection cụ thể, không phải lý do để chuyển database của service nguồn.

### Một view cần cả đường đọc lẫn đường cập nhật

Figure 7.10 tách một CQRS view thành bốn phần: event handler nhận thay đổi từ các service sở hữu dữ liệu; Query API nhận câu hỏi; cả hai đi qua data access module; module này là nơi cô lập cách truy cập database của view.

```mermaid
flowchart LR
  Events[Events từ các owner] --> Handler[Event handlers]
  Query[Query API] --> Access[Data access module]
  Handler -->|cập nhật| Access
  Access --> Store[(View database)]
```

Tách module không có nghĩa phải tách thành nhiều service hoặc process. Ý chính là update logic và query logic cùng dùng một ranh giới truy cập dữ liệu, thay vì mỗi nơi tự nói chuyện trực tiếp với database. Khi đó ta có thể thay schema hoặc store mà không làm API query biết chi tiết bảng, đồng thời giữ các quy tắc đồng bộ, idempotency và cạnh tranh ở nơi có thể kiểm soát.

Bảng 7.1 trong sách gợi ý chọn store từ mẫu truy vấn. Đây là ví dụ để so sánh, không phải danh sách duy nhất hay quy tắc cứng:

| Mẫu đọc | Ví dụ store trong sách | Ví dụ view phù hợp |
| --- | --- | --- |
| Tìm JSON theo khóa chính | MongoDB, DynamoDB hoặc key-value store như Redis | Tìm một đơn hoặc đọc document lịch sử của một khách hàng |
| Tìm document theo thuộc tính | MongoDB hoặc DynamoDB | Tra cứu một document khách hàng theo điều kiện query |
| Tìm văn bản | Elasticsearch | Tìm từ khóa trong nội dung đơn hàng |
| Truy vấn quan hệ nhiều bước | Neo4j | Phân tích quan hệ khách hàng, đơn và dữ liệu liên quan để tìm gian lận |
| Báo cáo SQL/BI | RDBMS | Báo cáo nghiệp vụ và phân tích chuẩn |

Đừng chỉ tối ưu đường đọc. Event handler còn phải cập nhật view bằng khóa mà event thực sự mang theo. Nếu Order và Delivery có quan hệ một-một, hai bên có thể dùng chung ID. Nếu Delivery có khóa riêng hoặc một Order có nhiều Delivery, handler phải tìm bản ghi Order qua `orderId` hay một mapping từ `deliveryId`. Trong SQL hoặc MongoDB, index trên khóa liên hệ có thể hỗ trợ lookup. DynamoDB cập nhật hoặc xóa item theo primary key; nếu event chỉ có foreign key, handler phải query một secondary index để tìm primary key của item cần sửa rồi mới cập nhật. Thiết kế view tốt phải tính cả chi phí của query lẫn chi phí áp dụng event.

Figure 7.12 áp dụng cấu trúc này cho Order History Service: `OrderHistoryEventHandlers` nhận event và gọi DAO để ghi bảng; `OrderHistoryQuery` phục vụ các query như `findOrderHistory()` và `findOrder()`; cả hai đi qua `OrderHistoryDataAccess`. Đây là một service chỉ phục vụ query của view tổng hợp, không sở hữu command thay cho Order, Kitchen, Delivery hay Accounting.

Read model cũng là dữ liệu phải được sở hữu và vận hành. Cần biết ai định nghĩa schema, ai deploy event handler, ai chịu trách nhiệm sửa view lỗi, và query nào được phép dựa vào view ấy. Module query nên tách việc nhận event, chuyển event thành dữ liệu đọc, truy cập store và phục vụ query đủ rõ để ta có thể thay store mà không nhét quy tắc nghiệp vụ ghi vào đó.

## Consumer phải chịu được event trùng, đến sai thứ tự và cạnh tranh

Một event có thể được giao lại sau timeout hoặc khi consumer xử lý xong nhưng chưa kịp xác nhận. Vì vậy handler nên có danh tính event ổn định và quy tắc chống áp dụng lặp. Nếu event làm tăng số lượng bằng phép cộng, nhận lại cùng event có thể tăng hai lần. Nếu event thay thế trạng thái thành Accepted, lặp cùng giá trị thường cho cùng kết quả hơn, nhưng vẫn phải xem xét thứ tự.

Một cách là ghi event đã xử lý và cập nhật view trong cùng transaction của query store:

~~~text
BEGIN
  INSERT (consumer_name, event_id) vào inbox với ràng buộc duy nhất
  nếu cặp (consumer_name, event_id) mới:
    cập nhật entry trong read view
COMMIT
~~~

Nếu cùng consumer đã ghi nhận event ID đó, handler bỏ qua hiệu ứng lặp rồi xác nhận message. Khóa ghép giữ riêng phạm vi từng consumer: hai projection khác nhau vẫn có thể xử lý cùng event. Nếu inbox và view nằm ở hai nơi commit độc lập, ranh giới nguyên tử đó biến mất; cần thiết kế idempotency khác cho nơi còn lại. Một inbox không biến cả pipeline thành “exactly once”.

Event ID nhận diện một event; tự nó thường không cho biết event nào đến trước. Nếu cần phát hiện event bị thiếu, hãy dùng sequence number hoặc vị trí tăng dần do producer định nghĩa rõ trong phạm vi aggregate. Khi một row của view chỉ tương ứng với một aggregate và handler áp dụng tuần tự, lưu sequence cao nhất đã áp dụng có thể thay cho danh sách ID không giới hạn. Nhưng nếu event có thể đến sai thứ tự, thấy sequence 13 không chứng minh sequence 12 đã được áp dụng; cần phát hiện gap hoặc giữ đủ thông tin để xử lý lại. Với view ghép nhiều aggregate, tiến độ cũng phải giữ riêng theo từng nguồn, không gộp các sequence thành một watermark giả.

Danh tính event không cho biết thứ tự. Cùng một đơn có thể phát version 12 rồi 13, nhưng hai consumer worker có thể hoàn tất cập nhật theo thứ tự ngược lại. Với view nhận toàn bộ trạng thái ở mỗi version, ta có thể từ chối version thấp hơn version đã lưu. Với event chỉ chứa một thay đổi nhỏ, bỏ qua version 12 sau khi version 13 đến có thể làm mất một cập nhật. Khi đó projector phải phát hiện gap, đợi/retry, đọc lại trạng thái từ owner hoặc có quy tắc gộp an toàn.

Quy tắc version cũng phải nói rõ phạm vi. Version của O-42 không so sánh được với version của O-57. Một view ghép event của nhiều aggregate không thể dùng một số đơn lẻ để khẳng định mọi nguồn đã được đọc đến cùng một thời điểm. Nếu query cần đảm bảo điều đó, cần watermark hoặc checkpoint theo từng nguồn/partition và một hợp đồng nhất quán phù hợp.

Hai event khác nhau cũng có thể cùng cập nhật một row trong view. Ví dụ OrderCreated tạo entry, còn DeliveryAssigned bổ sung tài xế. Hai handler đồng thời có thể ghi đè nhau nếu mỗi handler đọc toàn row rồi ghi lại bản cũ. Cách an toàn có thể là cập nhật từng thuộc tính bằng thao tác nguyên tử, dùng optimistic version/conditional update hoặc khóa thích hợp. Chọn theo store và mức cạnh tranh; đừng mặc định rằng hai handler luôn chạy nối tiếp.

## Nói rõ độ trễ và hợp đồng read-your-writes

*Read-your-writes* là yêu cầu một người đọc thấy được thay đổi mà chính họ vừa ghi. Đây là một yêu cầu quan sát được của người dùng, không phải đặc tính tự động có của mọi CQRS view. Trước khi chọn giải pháp, hãy hỏi chính xác màn hình nào cần thấy gì và trong bao lâu.

| Cách xử lý | API hoặc UI cần làm | Đánh đổi |
| --- | --- | --- |
| Chấp nhận eventual consistency | Command trả “đã nhận/đã tạo”; giao diện báo danh sách có thể cập nhật sau và tải lại | Đơn giản, nhưng không thích hợp nếu người dùng phải xác nhận ngay trạng thái mới |
| Trả token/version và hỏi query | Command trả orderId cùng version đã commit; query có thể nhận yêu cầu “chỉ trả khi view đã đạt version này”, chờ trong giới hạn rồi trả dữ liệu hoặc trạng thái pending | Cần theo dõi tiến độ projection và đặt timeout; token phải có scope rõ |
| Đọc trạng thái cụ thể từ owner | Sau command, trang chi tiết O-42 lấy trạng thái từ Order Service; danh sách vẫn dùng projection | Tăng tải/nhánh đọc; không làm cho mọi query tổng hợp có snapshot đồng nhất |
| Cập nhật UI từ response của command | Response chứa biểu diễn đủ để thêm O-42 vào giao diện trong lúc projection bắt kịp | UI cần phân biệt dữ liệu vừa xác nhận với projection chính thức; phản hồi command phải có đủ dữ kiện |

Với O-42, Order Service có thể trả orderId, trạng thái Accepted và version 12. UI thêm dòng “O-42 — Accepted” kèm nhãn “đang đồng bộ lịch sử”. Query endpoint có thể trả projectionVersion 11 và trạng thái pending, rồi client thử lại trong một giới hạn. Khi version 12 đã được áp dụng, query trả entry cùng bằng chứng version tương ứng.

Ví dụ này chỉ có ý nghĩa nếu version 12 và version của projection đang so sánh cùng một phạm vi: O-42. Nếu view là danh sách tổng hợp từ nhiều luồng, API phải nói rõ token thể hiện điều gì; “đã bắt kịp O-42” không đồng nghĩa “đã thấy tất cả thay đổi mới nhất của mọi service”. Có thể trả trạng thái đồng bộ theo resource, watermark của projection hoặc một trạng thái pending mà client hiểu được. Không trả một version chung chung khiến người gọi tưởng nó đại diện cho toàn hệ thống.

Chờ đồng bộ cũng phải có giới hạn. Nếu projector bị lỗi hoặc broker dừng, request chờ mãi sẽ biến lỗi cập nhật view thành request treo. Sau deadline, API có thể trả trạng thái chưa sẵn sàng kèm token để client thử lại; nó không nên đổi thành “đơn chưa được tạo”, vì command đã commit.

## Khi nào nên dựng lại projection?

View là dữ liệu dẫn xuất nên có thể cần tạo lại khi schema đổi, bug làm sai nhiều hàng, hoặc store bị mất. Nhưng việc phát lại chỉ khả thi nếu nguồn thay đổi còn được giữ. Broker có thể xóa message theo retention; một luồng truyền tải không mặc nhiên là kho lịch sử vĩnh viễn. Sách gợi ý lưu event cũ ở AWS S3 và dùng công cụ xử lý dữ liệu lớn như Apache Spark để đọc kho lưu trữ; đây là ví dụ triển khai, không phải điều kiện bắt buộc.

Một quy trình rebuild an toàn thường cần ranh giới rõ:

1. Chọn nguồn có thể tái tạo dữ liệu: log sự kiện được lưu trữ, snapshot của owner, hoặc kết hợp snapshot với event sau một checkpoint.
2. Tạo view phiên bản mới riêng, chưa cho query production đọc.
3. Phát lại từ checkpoint đã xác định; handler vẫn phải chịu được retry và xử lý có thứ tự theo quy tắc của view.
4. Bắt kịp phần event mới phát sinh trong lúc rebuild. Ranh giới giữa snapshot và stream phải tránh khe hở lẫn áp dụng trùng gây sai kết quả.
5. So sánh số lượng, invariant và query đại diện giữa view mới với view cũ; sau đó chuyển traffic theo cách có thể rollback.
6. Giữ tiến độ, lỗi xử lý và thời điểm dữ liệu của view mới để biết khi nào nó thực sự sẵn sàng.

Nếu phải phát lại toàn bộ lịch sử quá lâu, snapshot trung gian có thể giảm thời gian. Snapshot phải gắn với checkpoint mà từ đó ta biết cần phát lại event nào; bản snapshot không tự thay thế lịch sử nghiệp vụ. Thời gian rebuild, dung lượng lưu trữ, event schema cũ và khả năng chạy song song đều là chi phí của projection. Khi toàn bộ lịch sử đã quá lớn, cách tăng dần có thể định kỳ tạo snapshot mới cho từng aggregate từ snapshot trước cộng các event mới; lần dựng view sau đó dùng snapshot gần nhất và chỉ phát lại event sau checkpoint. Cách này giảm lượng lịch sử phải quét, nhưng checkpoint của snapshot vẫn phải khớp chính xác với ranh giới event.

Theo dõi ít nhất tuổi event mới nhất đã xử lý, độ trễ projection, số event lỗi, số lần retry và khoảng cách giữa checkpoint consumer với nguồn. “Consumer còn chạy” chưa đủ: nó có thể chạy nhưng bị kẹt ở một event hoặc xử lý chậm hơn tốc độ phát sinh.

## Ví dụ DynamoDB trong sách và các giới hạn cần giữ

### Bắt đầu từ cách ứng dụng sẽ đọc dữ liệu

DynamoDB lưu item gồm các attribute có tên. Một attribute có thể là giá trị đơn, danh sách hoặc map. Vì vậy, ví dụ trong sách đặt mỗi đơn hàng vào một item trong bảng `ftgo-order-history`: `orderId` là khóa chính; các trường như `consumerId`, `orderCreationTime` và `status` là attribute riêng; `lineItems` là danh sách các map, mỗi map mô tả một dòng hàng. Một item có thể chứa gần như toàn bộ aggregate Order mà view cần, thay vì buộc dữ liệu phải được tách thành các bảng con như mô hình quan hệ.

Khóa chính `orderId` giúp `findOrder(orderId)` tìm đúng một đơn. Nhưng nó không trả lời trực tiếp câu hỏi “hãy lấy các đơn của khách C-17 theo thời gian”. DynamoDB Query cần biết partition key; nếu bảng chính dùng `(consumerId, orderCreationTime)` thì hai đơn của cùng khách có thể tạo cùng thời điểm và khóa ghép đó không còn duy nhất. Sách giữ `orderId` làm khóa chính, rồi tạo global secondary index `ftgo-order-history-by-consumer-id-and-creation-time`:

| Access pattern | Khóa dùng để tìm | Điều nó cho phép |
| --- | --- | --- |
| Tìm một đơn | Khóa chính `orderId` | Đọc hoặc cập nhật một item đã biết |
| Xem lịch sử của một khách | GSI: partition key `consumerId`, sort key `orderCreationTime` | Lấy các đơn của một khách theo thứ tự thời gian, có thể giới hạn một khoảng thời gian |

Figure 7.13 cho thấy dạng item ban đầu; Figure 7.14 đặt bảng và GSI cạnh nhau. Index chiếu thêm `orderId` và `status` để query có thể dùng các giá trị này mà không cần đọc lại item gốc. Đây là một cách trả lời các access pattern cụ thể, không phải lược đồ bắt buộc cho mọi ứng dụng. Nếu muốn sắp xếp, lọc hay tra cứu theo một trường khác, cần kiểm tra xem key schema và các attribute được chiếu có hỗ trợ đường đọc đó không.

### Tách điều kiện trên khóa khỏi bộ lọc

Query dùng **key condition** để chọn partition và giới hạn phạm vi của sort key. Trong ví dụ, `consumerId` chọn khách hàng còn `orderCreationTime` có thể giới hạn các đơn kể từ một thời điểm. Những điều kiện như `status = CANCELLED` dựa trên attribute không phải khóa, nên được diễn đạt bằng **filter expression**. Hai loại điều kiện có vai trò khác nhau: key condition xác định vùng dữ liệu có thể truy vấn; filter chỉ giữ lại những item thỏa điều kiện trong vùng đó. DynamoDB áp filter sau khi đọc candidate items, nên filter không làm giảm read capacity đã tiêu thụ; nếu thường phải đọc nhiều rồi bỏ đi phần lớn, hãy thiết kế lại access pattern hoặc index thay vì trông chờ filter.

Tìm theo từ khóa còn cần chuẩn bị dữ liệu khi chiếu view. Ví dụ trong sách tách tên nhà hàng và các món thành tập `keywords`, rồi dùng phép `contains` để giữ những order có từ khóa cần tìm. Cách này minh họa việc định hình read model cho một câu hỏi cụ thể; nó không tự trở thành bộ máy tìm kiếm toàn văn, không hiểu đồng nghĩa hay xếp hạng mức liên quan. Khi yêu cầu tìm kiếm phong phú hơn, cần chọn index hoặc search store phù hợp và chấp nhận thêm trách nhiệm đồng bộ.

### Phân trang bằng vị trí tiếp tục, không bằng số trang

DAO có thể nhận `pageSize` để giới hạn số item tối đa, nhưng một lần Query còn bị giới hạn bởi 1 MB dữ liệu đọc trước khi filter được áp dụng. Vì vậy một trang có thể trả ít hơn `pageSize`, thậm chí không có item nào khớp filter mà vẫn còn trang tiếp. Khi Query dừng ở giới hạn trang, DynamoDB có thể trả `LastEvaluatedKey`; DAO đưa khóa này vào `ExclusiveStartKey` của lần Query sau. Khóa khác rỗng có nghĩa là có vị trí tiếp tục, nhưng không đảm bảo trang kế tiếp sẽ có item khớp filter. Chỉ khi không còn `LastEvaluatedKey` thì đã đi hết kết quả. Order History Service bọc vị trí tiếp tục đó thành một page token mờ đối với client. Client gửi token khi muốn trang sau, không tự tính `offset = pageNumber × pageSize`.

Cursor cần gắn với cùng access pattern và điều kiện lọc ban đầu. Nếu client đổi khách hàng, bộ lọc hoặc thứ tự giữa hai trang mà vẫn tái sử dụng token cũ, vị trí đó có thể không còn ý nghĩa. API cũng nên xem token là chi tiết triển khai của query, không hứa rằng nó là số trang có thể nhảy tới tùy ý.

### Biến event thành cập nhật có thể chạy lại

Listing 7.1 cho thấy `OrderHistoryEventHandlers` nhận `DomainEventEnvelope`. Khi có `OrderCreated`, handler gọi DAO để tạo order trong read model; khi có `DeliveryPickedUp`, handler gọi một phương thức khác để đổi trạng thái giao hàng. `makeSourceEvent()` lấy event ID cùng loại và ID của aggregate phát event. Thông tin này đi theo lời gọi DAO để lớp cập nhật có thể kiểm tra event trùng. Ranh giới trách nhiệm vì thế khá rõ: handler dịch event thành thao tác của view, còn `OrderHistoryDaoDynamoDb` biết cách diễn đạt thao tác đó bằng API DynamoDB.

DynamoDB có hai thao tác cần phân biệt. `PutItem` ghi toàn bộ item theo khóa: nếu khóa đã tồn tại, giá trị cũ bị thay bằng item mới. Nếu hai handler cùng đọc một item, mỗi bên sửa một trường trong bộ nhớ rồi `PutItem`, lần ghi sau có thể xóa mất thay đổi của lần ghi trước. Có thể dùng khóa lạc quan để phát hiện tranh chấp; trong ví dụ, `UpdateItem` phù hợp hơn vì đổi trực tiếp các attribute cần thiết mà không phải đọc rồi ghi lại toàn bộ item. `addOrder()` cập nhật trạng thái, thời điểm tạo, khách hàng, dòng hàng, từ khóa và tên nhà hàng; `notePickedUp()` chỉ đặt `deliveryStatus` thành `PICKED_UP`.

Cập nhật từng attribute giảm nguy cơ ghi đè thay đổi ở những trường khác và tránh một lượt đọc trước khi ghi. Nó không tự giải quyết mọi xung đột: hai event cùng sửa một trường vẫn cần quy tắc thứ tự hoặc điều kiện version phù hợp. Đặc biệt, UpdateItem có thể tạo item nếu chưa tồn tại; projector phải tính đến khả năng event đến sai thứ tự và tránh tạo ra item thiếu dữ liệu bắt buộc.

DAO còn dùng conditional update để chống áp dụng lặp. Mỗi Order item lưu event ID lớn nhất đã nhận cho từng aggregate nguồn, với tên attribute tạo từ `aggregateType` và `aggregateId`. Điều kiện chỉ cho cập nhật nếu attribute đó chưa tồn tại hoặc event ID mới lớn hơn giá trị đang lưu. Đây là high-water mark riêng của ví dụ trong sách; nó chỉ đúng khi các ID có thể so sánh trong đúng phạm vi và thứ tự đó phù hợp với dữ liệu của view. Hệ thống dùng ID opaque như UUID nên lưu sequence/version riêng thay vì so sánh ID. Khi điều kiện sai, DynamoDB ném lỗi conditional-check; `idempotentUpdate()` nhận diện lỗi này là event cũ/trùng và bỏ qua thay đổi.

Quy tắc high-water mark chỉ an toàn khi ID có thể so sánh trong đúng phạm vi aggregate và thứ tự sự kiện phù hợp với cách view được dựng. Nếu event 13 đến trước event 12, lưu 13 rồi từ chối 12 là sai khi event 12 chứa một thay đổi riêng mà event 13 không thay thế. Khi có thể đảo thứ tự, handler cần phát hiện gap, retry/đợi, dựng lại từ trạng thái owner hoặc dùng cách gộp bảo toàn ý nghĩa. Phần trước về event ordering giải thích các trường hợp này; ví dụ DynamoDB ở đây cho thấy điều kiện đó được gắn vào chính thao tác ghi ra sao.

`findOrderHistory()` cũng thuộc DAO: nó dựng `QuerySpec` cho GSI, gắn điều kiện theo khách và thời gian, thêm filter khi người gọi yêu cầu, đặt giới hạn kết quả, chuyển page token thành `ExclusiveStartKey`, rồi đổi các item trả về thành đối tượng `OrderHistory`. Khi trả trang, DAO tuần tự hóa `LastEvaluatedKey` thành JSON token; ở request tiếp theo, nó đọc token đó và dùng `withExclusiveStartKey()` để tiếp tục đúng vị trí. Cả luồng minh họa một nguyên tắc tổng quát: DAO gom chi tiết key schema, biểu thức, cập nhật có điều kiện, ánh xạ dữ liệu và token của storage vào một nơi; query API gọi nó thay vì tự biết chi tiết DynamoDB.

### Những giới hạn riêng của DynamoDB

Đây là một cách thiết kế access pattern, không phải lược đồ bắt buộc cho mọi hệ. Trong DynamoDB hiện hành, GSI được cập nhật bất đồng bộ và chỉ hỗ trợ eventually consistent reads; vì vậy đọc GSI ngay sau khi ghi item có thể chưa thấy thay đổi đó. Query tiếp tục từ `LastEvaluatedKey`; GSI còn có chi phí dung lượng và ghi, và trong chế độ provisioned capacity, thiếu write capacity ở index có thể khiến ghi vào bảng cơ sở bị throttling. Chỉ chiếu các thuộc tính query thực sự cần khi điều đó phù hợp với cách đọc.

Đối chiếu chi tiết hiện hành ở tài liệu [GSI](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html), [read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html), [key condition](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html) và [update expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html). Các quy tắc riêng này không nên được suy rộng sang database khác.

## Tự kiểm tra

**1. CQRS có nghĩa là ứng dụng phải dùng hai database khác loại không?**  
Không. Có thể tách command/query logic trong cùng ứng dụng và cùng database. Tách store chỉ đáng làm khi có yêu cầu riêng về truy vấn, tải, schema hoặc cách mở rộng.

**2. API trả “đã tạo O-42” nhưng danh sách chưa có đơn. Ta kết luận gì?**  
Nếu command đã commit, trạng thái đơn đã được ghi ở owner. Projection có thể chưa xử lý event. Cần xem token/tiến độ hoặc trạng thái pending thay vì suy ra rằng command thất bại.

**3. Event handler thấy version 13 trước version 12. Có thể luôn bỏ version 12 không?**  
Chỉ khi version 13 thay thế đầy đủ state mà view cần hoặc phép gộp bảo đảm bỏ qua an toàn. Nếu event 12 chứa một thay đổi riêng mà event 13 không lặp lại, phải phát hiện gap và phục hồi.

**4. Inbox đã ghi `(consumer_name, event_id)` nhưng cập nhật view chưa commit thì sao?**  
Nếu inbox và view cùng transaction, cả hai cùng commit hoặc rollback. Nếu chúng ở hai transaction độc lập, có thể đánh dấu đã xử lý mà chưa đổi view; khi đó thiết kế chưa tạo ra ranh giới chống lặp đúng.

**5. Hệ thống replay event từ broker để dựng lại projection sau sáu tháng có luôn làm được không?**  
Không. Retention của broker có thể ngắn hơn sáu tháng. Cần lưu lịch sử ở nơi phù hợp hoặc dùng snapshot có checkpoint và các event sau checkpoint.

**6. API cần trả thêm dữ kiện gì để caller hiểu trạng thái này?**  
Ít nhất phải phân biệt command đã commit hay chưa với query view đã bắt kịp hay chưa. Với O-42, response có thể trả orderId, trạng thái command, version đã commit và trạng thái projection hoặc token dùng để kiểm tra version đó. Nếu là view nhiều nguồn, API cần nêu scope của watermark/token; một version của Order không chứng minh mọi service đã đồng bộ.

## Đọc tiếp

- [API gateway, BFF và API composition](/vi/notes/system-design/api-gateway-bff-and-composition/) để so sánh ghép dữ liệu khi đọc với việc giữ sẵn một view.
- [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) để hiểu cách event đến query side sau commit của service nguồn.
- [Giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/) để làm rõ ownership, timeout và semantics giữa các service.

## Tài liệu tham khảo

- Chris Richardson, *Microservices Patterns: With Examples in Java*, chương 7 “Implementing queries in a microservice architecture”, PDF vật lý tr.250–282. R0250 (tr.250–257) đối chiếu API composition với CQRS và ghi lại fan-out, overhead, availability cùng phần mở đầu của cache fallback. R0258 (tr.258–265) tiếp tục cache, giải thích partial response và transactional consistency, rồi đối chiếu các động cơ CQRS qua `findOrderHistory`, `findAvailableRestaurants`, Figures 7.7–7.9 và bốn lợi ích ở §§7.2–7.2.3. R0266 (tr.266–273) giải thích drawbacks và replication lag, Figure 7.10, lựa chọn store trong Table 7.1, update/DAO concerns, event handler trùng hoặc cạnh tranh qua Figure 7.11, cách dựng view và Order History Service trong Figure 7.12. R0274 (tr.274–281) theo ví dụ DynamoDB từ Listing 7.1 qua Figures 7.13–7.14 đến Listings 7.2–7.5: item model, khóa và GSI, filter, keyword search, cursor pagination, cập nhật có điều kiện, dedupe theo event ID, và trách nhiệm của DAO. R0282 (tr.282) hoàn tất Listing 7.5, rồi summary nhắc lại tiêu chí chọn API composition hay CQRS, chi phí vận hành view, concurrency/duplicate handling và eventual consistency ở client. P283 mở Chương 8 và không thuộc audit này. Cơ chế composition được trình bày ở bài gateway/BFF; bài này tập trung vào CQRS view, cập nhật, tính nhất quán và ví dụ OrderHistory.
- Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.244–245: command và query có thể dùng các mô hình dữ liệu, service, hạ tầng và loại storage khác nhau; event sourcing là một lựa chọn cho command side nhưng không phải điều kiện bắt buộc của CQRS. Phần này nhấn mạnh lợi ích scale đi cùng chi phí vận hành và độ phức tạp triển khai.
- [AWS Prescriptive Guidance: CQRS pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/modernization-data-persistence/cqrs-pattern.html), đối chiếu cách tách command/query và đặc tính eventual consistency; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Using Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html), đối chiếu key schema, projected attributes, cập nhật index và chi phí; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html), xác nhận GSI chỉ hỗ trợ eventual consistency; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Query key condition expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html), đối chiếu sort key, giới hạn kết quả và pagination; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Update expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html), đối chiếu cách cập nhật thuộc tính; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Filter expressions for Query](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.FilterExpression.html), xác nhận filter chạy sau Query và không giảm read capacity đã tiêu thụ; truy cập ngày 28/11/2026.
- [Amazon DynamoDB: Paginating Query results](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Pagination.html), đối chiếu 1 MB page cap, `LastEvaluatedKey`/`ExclusiveStartKey` và giới hạn ý nghĩa của continuation key; truy cập ngày 28/11/2026.
- [Amazon DynamoDB API: UpdateItem](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_UpdateItem.html), xác nhận thao tác có thể thêm item nếu item chưa tồn tại và hỗ trợ conditional update; truy cập ngày 28/11/2026.

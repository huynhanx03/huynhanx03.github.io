---
title: "Chọn REST, RPC, GraphQL, webhook và WebSocket"
category: "Go"
tags: ["golang", "api-design", "rest", "rpc", "graphql", "webhook", "websocket"]
description: "So sánh các kiểu tương tác API từ nhu cầu client, chiều trao đổi dữ liệu, hợp đồng, lỗi và chi phí vận hành."
updated: 2026-11-06
translationKey: "go/api-rest-rpc-graphql-webhooks-and-websockets"
---

Một màn hình đơn hàng cần đọc thông tin và nhận cập nhật trạng thái. Một đối tác lại cần được báo khi đơn đổi trạng thái, còn một dịch vụ nội bộ muốn gọi thao tác có kiểu dữ liệu rõ ràng. Cùng một nghiệp vụ có thể được cung cấp bằng nhiều kiểu tương tác. Chọn đúng kiểu bắt đầu từ cách consumer cần trao đổi dữ liệu; tên giao thức chỉ đến sau.

Bài này theo dõi cùng một nhu cầu qua request–response, REST, RPC, GraphQL và các cách gửi sự kiện như webhook, Server-Sent Events (SSE) và WebSocket. Ta sẽ so sánh điều client làm được, hợp đồng phải công bố, cách xử lý khi kết nối lỗi và chi phí vận hành. Không có lựa chọn nào thắng trong mọi tình huống.

Ta giả định đã biết [cách biểu diễn operation bằng HTTP](/vi/notes/go/api-http-operations-and-representations/). Bài trước giải thích kỹ method, resource, representation và status; ở đây ta dùng chúng để so sánh các mô hình tương tác.

## 1. Bắt đầu từ cuộc trao đổi mà consumer cần

Hãy mô tả yêu cầu mà chưa gọi tên công nghệ: “Màn hình cần đọc trạng thái đơn, sau đó cập nhật trong vài giây khi trạng thái đổi.” Mô tả này vẫn chưa nói ai khởi đầu từng thông điệp, server trả một kết quả hay nhiều kết quả, client có cần gửi dữ liệu trong lúc nhận cập nhật hay không, hoặc client mất mạng thì làm gì.

Một **kiểu tương tác** (interaction paradigm) quy định hình dạng cuộc trao đổi giữa consumer và provider. Nó trả lời các câu hỏi như ai chủ động gửi trước, hai bên trao đổi bao nhiêu lần, thông điệp đi theo chiều nào và client diễn đạt nhu cầu dữ liệu ra sao. Một **transport** như HTTP/1.1, HTTP/2 hay TCP chuyển thông điệp qua mạng. Một **thư viện** hoặc framework giúp lập trình với transport và hợp đồng. Ba lớp này liên quan nhưng không đồng nghĩa: RPC có thể chạy qua HTTP; GraphQL thường dùng HTTP nhưng bản thân GraphQL là ngôn ngữ truy vấn và mô hình thực thi; REST là một kiểu kiến trúc, không phải tên khác của JSON.

Vì vậy, câu “nên dùng REST hay WebSocket?” còn thiếu dữ kiện. Hãy hỏi: ai gửi thông điệp tiếp theo, client có cần gửi ngược trong cùng phiên không, phản hồi có cần đến ngay không, và hệ thống phải khôi phục thế nào sau khi mất kết nối?

## 2. Dùng cùng một nhu cầu để so sánh

Trong các ví dụ tiếp theo, một cửa hàng có đơn hàng <code>o-482</code>. Màn hình của người mua cần xem tổng tiền và trạng thái; màn hình vận hành cần thêm kho xử lý, lịch sử và lý do hoàn tiền. Đối tác vận chuyển cần nhận thông báo khi đơn sẵn sàng. Dịch vụ thanh toán nội bộ cần yêu cầu hoàn tiền và biết kết quả.

Ta chưa giả định client nào bắt buộc dùng công nghệ cụ thể. Ta chỉ ghi nhận nhu cầu khác nhau: màn hình cần một tập trường vừa đủ; đối tác cần thông báo khi đơn thay đổi; dịch vụ thanh toán gọi một nghiệp vụ có tác dụng phụ. Nếu lấy một giao thức rồi ép cả ba consumer vào cùng một hình dạng, ta có thể chuyển chi phí từ provider sang client mà không nhận ra.

## 3. Các tiêu chí chọn không phụ thuộc vào tên giao thức

Trước khi chọn, ghi rõ ít nhất các điều kiện sau:

| Điều cần biết | Câu hỏi giúp quyết định |
| --- | --- |
| Ai gửi trước? | Client gọi provider, provider gọi callback của client, hay hai bên đã mở phiên? |
| Chiều dữ liệu | Chỉ server gửi về, hay cả hai bên gửi trong khi trao đổi? |
| Số phản hồi | Một kết quả cho mỗi yêu cầu, nhiều thông điệp, hay sự kiện phát sinh độc lập? |
| Độ trễ và nhịp dữ liệu | Đọc theo yêu cầu, hỏi định kỳ, hay cần cập nhật khi trạng thái đổi? |
| Client và mạng | Trình duyệt, thiết bị di động, dịch vụ nội bộ, hay đối tác sau firewall? |
| Hợp đồng | Consumer chọn trường, gọi operation có tên, hay đăng ký nhận loại sự kiện? |
| Lỗi và khôi phục | Retry thế nào, xử lý trùng ra sao, có thể tiếp tục từ vị trí cuối không? |
| Vận hành | Ai phải mở endpoint, giữ connection, quản lý schema, giới hạn tải và hỗ trợ consumer? |

Đây không phải bảng chấm điểm để cộng ra giao thức thắng. Nó làm lộ điều kiện còn thiếu. Nếu chưa biết ai sẽ nhận callback hoặc client có giữ kết nối lâu được không, lựa chọn “đơn giản nhất” có thể đổi sau khi tích hợp thật.

## 4. Request–response là một nhịp trao đổi, không phải một giao thức riêng

Trong request–response, client gửi một yêu cầu và chờ provider trả một response cho lần trao đổi ấy. HTTP là cách phổ biến để tổ chức nhịp này. Client có thể gửi request tiếp theo sau response, hoặc giữ một kết nối nền để tái sử dụng; việc tái sử dụng kết nối không tự biến mô hình thành streaming.

Mô hình này hợp với thao tác có đầu vào và kết quả mà client cần ngay: đọc đơn, cập nhật địa chỉ, hoặc yêu cầu hoàn tiền. Khi tác vụ lâu, response <code>202 Accepted</code> chỉ nói yêu cầu đã được nhận xử lý chứ chưa xác nhận công việc hoàn tất. Client cần hợp đồng theo dõi tiếp, chẳng hạn một resource trạng thái hoặc một cơ chế thông báo. Không nên giữ request mở vô hạn chỉ để giả vờ một tác vụ nền là thao tác tức thời.

Polling là cách client hỏi lại định kỳ: “Đơn đã đổi trạng thái chưa?” Cách này dễ dùng và tương thích với nhiều mạng, nhưng tạo request ngay cả khi không có thay đổi. Chu kỳ dài làm cập nhật chậm; chu kỳ ngắn làm tăng tải và có thể tạo một đám đông request đồng thời. Cache, backoff, jitter, quota và điều kiện dừng đều là một phần của thiết kế polling, không phải chi tiết có thể bỏ qua.

## 5. REST và resource hữu ích khi cần một giao diện tài nguyên có semantics dùng chung

Một API theo phong cách resource biểu diễn các khái niệm mà consumer nhận diện được: <code>/orders/o-482</code> là đơn, còn <code>/orders/o-482/refunds</code> có thể là các yêu cầu hoàn tiền. Client thao tác với target bằng semantics HTTP đã biết. Cách này giúp proxy, cache, công cụ HTTP và nhiều client cùng hiểu cách đọc hoặc thay đổi resource.

Trong ví dụ, đọc trạng thái có thể là <code>GET /orders/o-482</code>; tạo yêu cầu hoàn tiền có thể là <code>POST /orders/o-482/refunds</code>. Tuy nhiên, tên path có danh từ và dùng JSON chưa chứng minh API đáp ứng đầy đủ các ràng buộc REST. Tài liệu thường gọi các thiết kế quen thuộc này là REST-style hoặc resource-oriented API. Bài [HTTP operation và representation](/vi/notes/go/api-http-operations-and-representations/) phân biệt cách ánh xạ method với định nghĩa REST chặt chẽ hơn.

Ví dụ GitHub trong sách đặt issue bên dưới đường dẫn repository: <code>/repos/:owner/:repo/issues</code> là collection, còn thêm số issue sẽ xác định một phần tử. Cấu trúc đó cho consumer thấy issue thuộc phạm vi repository nào; nó mô tả quan hệ trong contract API, không buộc server lưu dữ liệu theo cùng một cấu trúc. Sách tiếp tục chỉ ra các hành động khó biểu diễn bằng CRUD; bài [HTTP operation và representation](/vi/notes/go/api-http-operations-and-representations/) phân tích các ví dụ archive, lock và search.

Table và request mẫu trong sách dùng Stripe để minh họa <code>GET</code> đọc một charge và <code>POST</code> tạo charge. URL và payload ở đây là ví dụ của ấn bản năm 2018; phần có thể áp dụng rộng hơn là cùng một method có semantics dùng chung, còn target và content nói rõ charge nào đang được đọc hoặc tạo.

HTTP còn có semantics về safe, idempotency, cache và điều kiện request. Chúng giúp các thành phần trung gian suy luận đúng khi contract tuân thủ. Chẳng hạn, <code>GET</code> được định nghĩa là safe và idempotent; điều đó không có nghĩa mọi response đều có thể cache vô thời hạn. Cache phụ thuộc directive, validator, quyền riêng tư và chính sách của client hoặc intermediary. Tương tự, một server không được diễn giải request <code>GET</code> như lệnh nghiệp vụ thay đổi dữ liệu chỉ vì URL có chữ <code>?action=delete</code>.

## 6. RPC diễn đạt thao tác thay vì đặt trọng tâm vào tài nguyên

Với RPC (Remote Procedure Call), client gọi một operation có tên cùng dữ liệu đầu vào, gần với cách gọi hàm giữa hai tiến trình:

    RefundOrder(order_id, amount, reason) -> RefundResult

Đây là hình dạng hợp lý khi nghiệp vụ là một hành động rõ, có quy tắc đầu vào, tác dụng phụ và kết quả cụ thể; đặc biệt khi hành động phức tạp hơn CRUD, chạm tới các resource không liên quan trực tiếp, hoặc mô hình resource khó biểu đạt gọn. RPC không phải lời gọi hàm trong bộ nhớ: mạng có thể mất response sau khi server đã thực hiện thao tác, deadline có thể hết trong khi server còn xử lý, và hai phía có thể không cùng biết kết quả cuối. Hợp đồng phải mô tả timeout, cancellation, retry và cách kiểm tra kết quả chưa rõ.

RPC có nhiều cách triển khai. Một API có thể gửi JSON qua HTTP endpoint; gRPC dùng service/method được định nghĩa trong schema, sinh mã client/server và thường dùng Protocol Buffers. gRPC hỗ trợ unary (một request, một response), server streaming, client streaming và bidirectional streaming. Việc sinh mã làm rõ kiểu dữ liệu và giảm sai khác khi biên dịch, nhưng schema vẫn cần quy tắc tương thích, phiên bản công cụ, triển khai đa ngôn ngữ và quan sát lỗi xuyên dịch vụ.

Đừng chọn RPC chỉ vì lời gọi trông như hàm hoặc vì nghe nói nó nhanh. Hiệu năng phụ thuộc kích thước thông điệp, số round trip, serialization, tải server, mạng và cách đo. Streaming có thể tránh lặp request nhưng lại giữ trạng thái connection lâu hơn, làm khó cân bằng tải, khởi động lại và gỡ lỗi. Nếu chọn gRPC, đặt deadline rõ, truyền cancellation có chủ đích và coi <code>DEADLINE_EXCEEDED</code> là kết quả chưa chắc server chưa làm gì.

Ví dụ RPC trong sách là Slack Conversations API: client gửi <code>POST /api/conversations.archive</code> cùng mã channel. Các operation như <code>archive</code>, <code>join</code>, <code>kick</code>, <code>leave</code> và <code>history</code> có tên riêng; URL nói rõ hành động còn đối số cho biết conversation cần thao tác. Cách này diễn đạt nghiệp vụ trực tiếp, nhưng danh sách method sẽ tăng theo số operation và cần được đặt tên, tài liệu hóa, quản lý nhất quán. Sách cũng nhắc Thrift và gRPC như các lựa chọn RPC ngoài HTTP, với interface có cấu trúc và dữ liệu được serialize; đó là ví dụ của ấn bản năm 2018, không phải so sánh benchmark hiện tại.

## 7. GraphQL cho client diễn đạt tập trường cần đọc

GraphQL cho phép client gửi một query mô tả trường muốn nhận và quan hệ cần đi theo. Nếu ứng dụng màn hình người mua chỉ cần mã đơn, trạng thái và tổng tiền, nó không nhất thiết phải nhận toàn bộ lịch sử vận hành. Màn hình nhân viên có thể yêu cầu thêm kho xử lý và các mốc thời gian.

Ví dụ, màn hình người mua có thể yêu cầu:

    query BuyerOrder($id: ID!) {
      order(id: $id) {
        id
        status
        total
      }
    }

Query này nói client cần các trường nào; nó không nói server phải đọc một hàng database cụ thể hoặc mọi resolver chỉ tốn một thao tác. Nếu thêm danh sách sản phẩm và từng mặt hàng lại gọi backend riêng, một query có thể khuếch đại thành nhiều lần đọc nội bộ. Hợp đồng query vì thế cần đi cùng giới hạn chi phí và quan sát hiệu năng.

Sách minh họa cùng ý bằng query tới GitHub: tìm user theo login rồi yêu cầu các trường như <code>id</code>, <code>name</code>, <code>company</code> và <code>createdAt</code>. Trong ví dụ triển khai của sách, các query dùng một endpoint <code>/graphql</code>; request POST đặt query trong JSON body, và sách cũng nêu GET cùng POST cho lời gọi GraphQL. Đây là HTTP binding của ví dụ đó, không phải yêu cầu GraphQL nào cũng phải dùng đúng một URL hoặc chấp nhận cả hai method. Ngôn ngữ query và schema quy định dữ liệu được hỏi; contract triển khai phải nói rõ cách gửi query.

Query có thể đi qua quan hệ: đơn → mặt hàng → sản phẩm. Điều đó có thể giảm nhiều lần gọi và giảm dữ liệu thừa khi các màn hình có nhu cầu khác nhau. Đổi lại, server phải thực thi một cây lựa chọn, xác thực quyền truy cập ở các trường hoặc quan hệ phù hợp, giới hạn độ sâu/độ phức tạp, và tránh một resolver tạo quá nhiều truy vấn hậu trường. Query nhỏ trên văn bản vẫn có thể gây công việc lớn nếu mở rộng thành nhiều nhánh hoặc gọi backend lặp lại.

### Cây lựa chọn định hình response

Một màn hình chat có thể cần danh sách kênh, 50 tin nhắn mới nhất trong mỗi kênh, người gửi của từng tin và phần nội dung của tin được trả lời:

~~~graphql
query ChatChannels {
  channels {
    name
    recentMessages(latest: 50) {
      timestamp
      content
      sender {
        fullName
        imageUrl
      }
      replyTo {
        content
        sender {
          fullName
        }
      }
    }
  }
}
~~~

Response JSON có hình dạng tương ứng với cây trường đã chọn: các object kênh chứa `name` và danh sách tin; mỗi tin chỉ có timestamp, nội dung, người gửi và phần reply mà client yêu cầu. Nếu cùng một người gửi nhiều tin, tên và ảnh có thể lặp trong từng object tin. Nội dung tin được trả lời cũng có thể lặp bên trong `replyTo`. Cách trả lời đã phi chuẩn hóa này làm payload lớn hơn, nhưng giúp client có đủ dữ liệu để vẽ màn hình mà không phải gọi thêm endpoint chỉ để lấy ID rồi truy vấn lần nữa.

GraphQL vẫn cần schema khai báo những quan hệ nào client được phép đi qua. Server có thể lưu các bảng chuẩn hóa, rồi resolver nối các dòng được khai báo trong schema; GraphQL không buộc dùng graph database và có thể nằm trên relational, document hoặc graph storage. Client có thể thay đổi các trường đã được schema cung cấp mà không cần một API endpoint riêng cho mỗi màn hình. Nếu trường hoặc quan hệ chưa có trong schema, server vẫn phải bổ sung contract và cách resolve nó.

Query phải được giới hạn vì server nhận yêu cầu từ client không đáng tin cậy. GraphQL cố ý không cung cấp query đệ quy hay điều kiện tìm kiếm tùy ý như một số ngôn ngữ truy vấn database; nếu sản phẩm cần tìm kiếm đó, service phải chủ động thiết kế chức năng và ngân sách tài nguyên. Giới hạn chiều sâu và độ phức tạp vẫn cần thiết vì query hợp lệ có thể mở rộng thành nhiều nhánh tốn kém.

Kết quả GraphQL không nên được hiểu là “server luôn trả đúng một object giống query và không có lỗi”. GraphQL response có thể chứa <code>data</code>, <code>errors</code>, hoặc cả hai khi chỉ một phần đường dẫn thực thi được. Client cần biết trường nào có thể null, lỗi nào có thể xuất hiện, và khi nào phần dữ liệu còn lại vẫn dùng được. Query và mutation có ngữ nghĩa khác; mutation biểu diễn yêu cầu thay đổi, nhưng không tự cấp idempotency, transaction xuyên service hay bảo đảm một lần.

Một schema có thể phát triển bằng cách thêm trường hoặc đánh dấu trường cũ deprecated, nhưng GraphQL không xóa chi phí tương thích. Client vẫn cần biết trường cũ bị bỏ khi nào; server vẫn phải duy trì những consumer chưa nâng cấp. Cũng không nên mặc định mọi GraphQL API dùng cùng một transport, một endpoint hoặc cách subscription giống nhau: các quy ước triển khai cần được ghi trong contract.

Sách gom các lợi ích này thành ít round trip hơn khi query lồng qua nhiều resource, payload nhỏ hơn khi client chọn field, response có hình dạng dự đoán được, và việc thêm/deprecate field thuận hơn khi log cho biết client nào còn dùng field cũ. Type system giúp kiểm tra query với schema trước khi resolver chạy: field, argument và kiểu dữ liệu phải hợp lệ. Introspection cho công cụ khám phá type và field mà schema công bố; GraphiQL là IDE chạy trong trình duyệt để viết, kiểm tra và thử query. Những bước này kiểm tra hình dạng contract, không xác nhận quy tắc nghiệp vụ, quyền truy cập, hay chi phí thực thi của resolver. Vì vậy, tính linh hoạt của client vẫn cần giới hạn tài nguyên và quan sát vận hành.

Khung lời khuyên ở trang kế tiếp giải thích động lực ấy bằng “payload creep”: GitHub liên tục thêm field vào representation repository, nên client mặc định nhận ngày càng nhiều dữ liệu. Thêm endpoint, tham số chọn field và cache có thể giảm phần thừa nhưng làm provider phải duy trì nhiều cách truy vấn. GraphQL chuyển một phần quyết định sang client, nhưng đồng thời chuyển độ phức tạp sang server: query của đối tác bên ngoài khó dự đoán hơn query của một số client nội bộ đã biết, nên chi phí parse, resolver, tối ưu và hạ tầng biến đổi theo từng request. Giới hạn độ sâu/chi phí và đo workload thực tế vẫn cần thiết; GraphQL đổi nơi quản lý độ phức tạp chứ không xóa nó.

## 8. Đừng trộn paradigm, transport và kiểu dữ liệu

Ta có thể thấy các cụm “REST API”, “GraphQL qua HTTP”, “gRPC qua HTTP/2”, “WebSocket API”. Chúng đặt tên cho các lớp khác nhau:

| Cụm từ | Thường nói về điều gì |
| --- | --- |
| REST | Ràng buộc kiến trúc cho giao diện resource và tương tác |
| RPC | Giao diện thao tác có tên và dữ liệu vào/ra |
| GraphQL | Ngôn ngữ query, schema và mô hình thực thi cho API |
| HTTP | Giao thức ứng dụng dùng để trao đổi request/response |
| WebSocket | Giao thức giao tiếp hai chiều trên một phiên được thiết lập |
| JSON, XML, Protocol Buffers | Cách mã hóa dữ liệu; không tự quyết định mô hình nghiệp vụ |

Ví dụ, RPC có thể dùng HTTP nhưng vẫn mang semantics “gọi thao tác”; GraphQL có thể vận chuyển bằng HTTP nhưng query không tự biến thành REST resource. Nếu bỏ qua ranh giới này, nhóm có thể nghĩ thay serializer là đã thay paradigm, hoặc tin rằng gắn JSON vào một endpoint là đã có một contract tốt.

Request–response trong sách dùng JSON hoặc XML cho dữ liệu trao đổi. Sách xem JSON là lựa chọn phổ biến nhờ đơn giản và quen thuộc với JavaScript, nhưng XML vẫn có thể cần khi phải hỗ trợ consumer hiện hữu. Chọn format là quyết định về representation và hệ sinh thái consumer; nó không biến RPC thành REST hay làm GraphQL thành một kiểu encoding.

### Trade-off của các kiểu request–response

| Kiểu giao diện | Điểm mạnh khi dùng đúng | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Resource-oriented HTTP | Dùng các semantics HTTP quen thuộc như method, status và media type; công cụ phổ biến giúp dễ theo dõi, hợp khi resource và thao tác CRUD là trọng tâm | Màn hình có thể cần nhiều request; representation cố định có thể gửi thừa trường hoặc không khớp hoàn toàn từng client |
| RPC | Operation có tên giúp thấy rõ hành động và đối số; sách xem payload gọn và hiệu năng cao là những lợi thế có thể có | Discovery và chuẩn hóa phụ thuộc hệ RPC đã chọn; mỗi nghiệp vụ có thể tạo thêm method. Payload và tốc độ thực tế còn phụ thuộc encoding, framework và công việc backend |
| GraphQL | Schema có kiểu và introspection; client chọn trường/quan hệ nên có thể giảm round trip, payload và số lần cần đổi phiên bản endpoint | Server phải parse, thực thi và tối ưu query; schema vẫn cần quản trị tương thích, và API đơn giản có thể không đáng gánh độ phức tạp này |

Các điểm mạnh này là lý do để xem xét, không phải kết quả chắc chắn. REST-style API không tự làm payload nhỏ; RPC không tự nhanh hơn nếu backend vẫn cần cùng công việc; GraphQL không tự tránh versioning hoặc làm resolver rẻ hơn. Đo bằng workload thật và xét contract mà consumer phải duy trì.

## 9. Event-driven chuyển trọng tâm sang sự kiện phát sinh sau yêu cầu

Trong request–response, client hỏi về điều nó biết mình cần. Trong mô hình event-driven, một producer phát ra sự kiện khi một điều đã xảy ra; consumer đăng ký hoặc lắng nghe để nhận thay đổi. Sự kiện nên mô tả sự thật trong quá khứ như <code>OrderReadyForShipment</code>, khác với command <code>ShipOrder</code> vốn yêu cầu một bên thực hiện việc gì đó.

Đổi sang sự kiện có thể giảm polling và tách thời điểm bên phát khỏi thời điểm bên nhận xử lý. Nhưng nó thêm các câu hỏi: sự kiện có thể mất hay lặp không, thứ tự áp dụng thế nào, payload có đủ ngữ cảnh không, subscriber xác thực nguồn ra sao, và consumer cần làm gì nếu đang ngừng hoạt động? “Push” chỉ mô tả ai khởi đầu lần gửi; nó không tự hứa giao đúng một lần, đúng thứ tự hoặc không trễ.

Polling ở chu kỳ dài khiến client biết tin muộn; polling dày thì hỏi lại nhiều lần dù dữ liệu chưa đổi. *Designing Web APIs* dẫn một nghiên cứu Zapier trong bối cảnh năm 2018: khoảng 1,5% lần gọi polling của họ nhận được dữ liệu mới. Con số ấy mô tả workload của ví dụ, không dự đoán mọi API; nó cho thấy vì sao cần đo số lần hỏi rỗng trước khi chuyển sang cơ chế gửi sự kiện.

Từ cùng case study, sách ước tính hỗ trợ webhook có thể giảm tải server khoảng 66 lần so với polling. Đây là ước tính dựa trên tần suất cập nhật và caller trong workload đó, không phải tỷ lệ giảm được bảo đảm khi thêm webhook. Webhook còn chuyển một phần chi phí sang việc nhận, xác thực, retry, khử trùng lặp và giữ capacity cho burst.

Với client web, server có thể stream trạng thái qua SSE hoặc WebSocket. Với một dịch vụ đối tác có endpoint nhận được từ Internet, provider có thể gọi webhook. Với hai service dùng message broker, thông điệp có thể đi qua hệ thống trung gian. Bài này tập trung vào các giao diện HTTP/browser và kết nối thời gian thực; broker và luồng dữ liệu có bài riêng.

Các ví dụ trong *Designing Web APIs* cho thấy pattern nên theo nhịp cập nhật và lượng dữ liệu caller cần. Twitter chuyển nhu cầu đọc cập nhật liên tục từ việc client hỏi REST lặp đi lặp lại sang streaming theo từ khóa hoặc người dùng; kết nối dài giảm các lần hỏi rỗng nhưng phải được duy trì. Với GitHub, khi response REST phình to hoặc thiếu dữ liệu cần ghép từ nhiều lần gọi, GraphQL cho phép client chọn nhiều phần dữ liệu trong một truy vấn. Điều đó giảm round trip và việc truyền field không dùng tới, nhưng không xóa chi phí truy vấn phía server; xem thêm phần GraphQL ở trên.

Slack là ví dụ thứ ba: RTM qua WebSocket gửi mọi event, khiến app nhận cả dữ liệu không cần và Slack phải giữ nhiều kết nối lâu dài. Events API được mô tả trong sách cho phép app đăng ký một tập event rồi nhận callback HTTP. Đây là minh họa lịch sử về một lựa chọn chọn lọc hơn, không phải mô tả API Slack hiện hành. Bài học không phải cứ thay polling bằng push; cần cân đối độ tươi, khả năng lọc event, số kết nối, lượng dữ liệu và cách khôi phục khi caller vắng mặt.

## 10. Webhook là callback HTTP do provider khởi tạo

Webhook đổi hướng người gửi so với request–response thông thường. Consumer đăng ký một URL callback; khi sự kiện xảy ra, provider gửi HTTP request, thường là <code>POST</code>, tới URL ấy. Consumer không phải hỏi định kỳ mỗi vài giây, nhưng phải có endpoint mà provider gọi tới được.

Đây là khác biệt quan trọng với trình duyệt hoặc điện thoại. Một client chạy sau NAT hoặc firewall thường không thể cung cấp endpoint inbound cho provider. Webhook phù hợp hơn với server hoặc nền tảng có callback URL ổn định và kiểm soát mạng phù hợp. Nếu provider không kết nối được, một sự kiện quan trọng có thể bị chậm hoặc không tới theo chính sách riêng của nhà cung cấp.

Contract webhook phải trả lời ít nhất: provider gửi loại event nào; payload có schema/version gì; request được xác thực ra sao; bên nhận cần phản hồi trong bao lâu; provider retry trong điều kiện nào; có thể gửi trùng hoặc sai thứ tự không; cách phát lại, deduplicate và theo dõi delivery ra sao. Không được suy ra “retry tự động” hay “at least once” cho mọi dịch vụ. GitHub, chẳng hạn, ghi rõ chính sách delivery của chính họ; chính sách đó không đại diện cho mọi provider.

Consumer thường tính chữ ký trên đúng bytes của request body bằng secret dùng chung, rồi so sánh với chữ ký nhận được theo cách constant-time sau khi kiểm tra định dạng/độ dài mà provider quy định. Trong Go, <code>crypto/subtle.ConstantTimeCompare</code> không phụ thuộc nội dung khi hai lát byte cùng độ dài; nếu độ dài khác thì hàm trả về ngay. Nếu provider quy định timestamp thì kiểm tra freshness và replay theo quy tắc của họ. Sau xác thực, thường nên lưu event hoặc đưa vào hàng đợi bền trước khi trả thành công, để tránh mất công việc giữa lúc trả ACK và lúc xử lý. Cần idempotency key/event ID để xử lý lại an toàn. Chi tiết chữ ký, replay và retry là một hợp đồng riêng, không được thay bằng “webhook là HTTP”.

Tài liệu GitHub là ví dụ cụ thể chứ không phải luật chung: GitHub yêu cầu endpoint trả 2XX trong 10 giây; delivery thất bại không tự được gửi lại. Họ khuyên dùng secret, HTTPS, xử lý nền và <code>X-GitHub-Delivery</code> để nhận diện lần giao. Với provider khác, phải đọc chính sách của provider đó.

Sách đưa thêm một ví dụ lịch sử về Slack: họ thử giao lại webhook lỗi ngay lập tức, sau một phút rồi sau năm phút; nếu endpoint tiếp tục trả lỗi cho 95% request, Slack dừng gửi event tới endpoint và báo cho developer. Lịch này là chính sách Slack được mô tả trong ấn bản 2018, không phải cam kết chung. Hình cấu hình GitHub ở cùng chương cho thấy provider có thể cho consumer chọn URL, content type, secret và loại event. Chọn đúng event giảm thông báo không cần thiết, nhưng một đợt có hàng nghìn event vẫn có thể tạo nhiều request; provider và receiver phải có chính sách capacity, retry và theo dõi delivery rõ ràng.

Ví dụ thứ hai của MyFiles biến lựa chọn webhook thành một contract có thể xem xét. Developer cung cấp URL mà họ kiểm soát; MyFiles gửi <code>POST</code> chứa JSON khi file đổi, dùng OAuth 2.0 và scope <code>read</code> mà developer đã cài cho REST API. Bảng 5-7 phân biệt <code>file_added</code>, <code>file_changed</code> và <code>file_removed</code>; payload có ID, loại resource, tên event, metadata của file, permalink và URI. Với file đã xóa, một số giá trị như kích thước, permalink, notes và URI được để <code>null</code>. Đây là lựa chọn biểu diễn của ví dụ, không phải quy tắc mọi webhook phải gửi đủ payload. Nhóm còn phải quyết định event nên mô tả thay đổi thật chi tiết đến đâu và có nên gửi metadata đầy đủ hay chỉ gửi URI để consumer lấy phần còn lại. Các vấn đề ký request, retry, replay và xử lý trùng lặp thuộc [bài riêng về delivery webhook](/vi/notes/go/api-webhook-delivery-signatures-and-replay/).

### Callback gắn với operation và webhook độc lập

Chương 14 của *The Design of Web APIs* dùng “callback” cho request provider gửi lại sau một operation do consumer khởi tạo; “webhook” thường chỉ event provider gửi khi thay đổi xảy ra độc lập với operation vừa được consumer gọi. Ranh giới này giúp chọn contract: callback trả kết quả hoặc báo hoàn tất một yêu cầu cụ thể, còn webhook báo event mà consumer đã đăng ký nhận. Tên gọi thực tế đôi khi bị dùng thay nhau, nên contract cần nói event gắn với operation ID nào, có thể phát độc lập hay không, và resource nào là nguồn sự thật. OpenAPI đặt callback dưới operation khởi tạo, còn webhook độc lập trong `webhooks` cấp document; xem [ví dụ OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/). Trong ví dụ mô phỏng ngân hàng ở Chương 14, event `com.banking.simulation.end` mang tham chiếu tới các resource kết quả để consumer lấy phần cần dùng; nó không nhúng toàn bộ kết quả lớn. Portal URL và mutual TLS là lựa chọn của ví dụ, không phải nghĩa vụ chung của mọi webhook.

### Chọn webhook như một cách nhận thông tin, không phải yêu cầu bắt buộc

Webhook phù hợp khi consumer muốn được báo gần thời điểm có thay đổi và có thể vận hành một endpoint nhận request từ provider. Nó nên là lựa chọn nếu use case vẫn có thể được đáp ứng bằng API đọc thông thường. Consumer không thể mở endpoint inbound — chẳng hạn ứng dụng chạy sau firewall — có thể dùng `GET /transactions` hoặc truy vấn tương đương. Cách pull có thể trễ hơn và tạo request rỗng; webhook tăng độ kịp thời nhưng thêm vận hành endpoint và xử lý delivery. Hãy so sánh hai cách với tần suất cập nhật, độ trễ chấp nhận được, khả năng kết nối của consumer và chi phí khôi phục. Không ép mọi consumer phải dùng webhook.

### Chuẩn hóa phong bì sự kiện, nhưng vẫn định nghĩa ngữ nghĩa của domain

Khi nhiều consumer và provider cần cách đọc metadata nhất quán, CloudEvents chuẩn hóa phong bì sự kiện. Trong structured JSON mode, request dùng `Content-Type: application/cloudevents+json`; `specversion` nói phiên bản định dạng, `id` nhận diện event, `source` nêu ngữ cảnh phát sinh, `type` mô tả loại sự kiện, còn `data` mang nội dung riêng của domain.

```json
{
  "specversion": "1.0",
  "id": "evt-7842",
  "source": "https://api.example.com/accounts/17/transactions",
  "type": "com.example.transaction.settled",
  "data": {"transactionId": "txn-202", "amount": 42.50, "currency": "USD"}
}
```

Producer phải giữ cặp `source` + `id` duy nhất cho mỗi event khác nhau; cùng cặp có thể giúp consumer nhận diện lần gửi lại. `type` nên có namespace ổn định; thay đổi schema `data` vẫn cần quy tắc version/evolution riêng. CloudEvents giúp các hệ thống nhận ra hình dạng chung, không định nghĩa “transaction settled” có nghĩa gì, không thay schema dữ liệu nghiệp vụ và không tự bảo đảm gửi đúng một lần hay theo thứ tự.

### Chọn payload mỏng hay đầy theo tính ổn định và độ nhạy của dữ liệu

Payload mỏng có thể chỉ gửi ID hoặc URI của resource. Nó giảm byte và thông tin nhạy cảm bị phát tán, nhưng consumer phải gọi API đọc để lấy chi tiết; lần đọc ấy trả trạng thái mới nhất chứ không nhất thiết là snapshot đúng tại thời điểm event. Payload đầy có thể chứa representation đủ dùng, giúp xử lý event mà không cần gọi tiếp; đổi lại dữ liệu có thể nhanh lỗi thời, lặp lại thông tin, tăng kích thước và mở rộng phạm vi lộ dữ liệu. Với giao dịch đã chốt, sách chọn event đầy tương đương `GET /transactions/{id}` vì record nhỏ và ít đổi. Với số dư biến động, hãy cân nhắc payload mô tả thay đổi (ví dụ số dư trước và sau) thay vì gửi một giá trị có thể đã khác lúc consumer xử lý.

Sách nêu 64 KB như mức trần khuyến nghị để toàn bộ event vẫn nhỏ. Hãy xem đó là hướng dẫn thiết kế được nhắc trong sách, không phải giới hạn bắt buộc chung của CloudEvents hay mọi HTTP provider; giới hạn thực tế cần kiểm tra theo gateway, transport và bên nhận. Dù chọn payload nào, chỉ gửi những trường consumer thực sự cần.

### Xác nhận đã nhận nhanh; chính sách giao lại phải ghi rõ

Một response `2xx` xác nhận endpoint đã nhận request thành công; thường không cần body hay `Location`. Receiver nên kiểm tra định dạng, xác thực nguồn, lưu bền hoặc đưa event vào queue rồi trả ACK, sau đó mới chạy nghiệp vụ dài. Nếu xử lý hết trước ACK, timeout có thể khiến provider gửi lại khi lần xử lý đầu đã tạo side effect. Nếu ACK trước khi dữ liệu được lưu bền, process chết có thể làm mất event. Việc “đã nhận bền” và “nghiệp vụ đã xong” là hai trạng thái khác nhau.

Hợp đồng phải ghi provider retry khi timeout hay non-`2xx`, có giới hạn bao nhiêu lần, khoảng cách ra sao, event giữ được bao lâu, và consumer có thể yêu cầu redelivery không. Ví dụ trong sách giới hạn một nhóm retry trong 24 giờ và minh họa header `Retry`; đó là phương án của ví dụ, không phải chuẩn webhook. Khi tự hết retry, hệ thống có thể cần truy vấn danh sách thay đổi để bắt kịp, một resource liệt kê notification, hoặc công cụ redelivery thủ công. Một lần gửi lại có thể trùng với event đã xử lý; khử trùng lặp phải dùng định danh ổn định của provider/event và bảo vệ side effect. CloudEvents `source` + `id` có ích nếu provider thực sự giữ cặp đó ổn định; delivery ID của nhà cung cấp có thể là một định danh khác. Xem [bài chuyên sâu về signature, replay và delivery identity](/vi/notes/go/api-webhook-delivery-signatures-and-replay/).

### Bảo vệ endpoint và giới hạn dữ liệu theo quyền consumer

Endpoint consumer cần được bảo vệ khỏi request giả. Tùy rủi ro và khả năng hạ tầng, contract có thể kết hợp chữ ký bằng shared secret, allowlist IP, mTLS hoặc OAuth; xác thực transport và chữ ký payload bảo vệ các ranh giới khác nhau. Chỉ đưa dữ liệu nhạy cảm vào webhook nếu consumer được cấp quyền và thật sự cần. Cấu hình auth, giới hạn retry, timeout phản hồi, schema/version và redelivery nên được mô tả trong contract, chứ không để hai bên phải suy đoán.

## 11. SSE phù hợp khi server gửi chuỗi cập nhật một chiều tới client

Server-Sent Events dùng một HTTP response dạng event stream để server gửi nhiều sự kiện về client qua một kết nối do client mở. Trong trình duyệt, <code>EventSource</code> đọc nội dung <code>text/event-stream</code>; server gửi event type, data, và có thể gắn ID. Browser có thể tự kết nối lại và gửi <code>Last-Event-ID</code> sau lần gián đoạn.

ID chỉ giúp server biết client đã nhận đến mốc nào nếu server triển khai khả năng phát lại tương ứng. Nó không tự lưu event, bảo đảm mọi sự kiện cũ còn tồn tại hoặc bảo đảm client đã xử lý xong event. Hãy thiết kế cursor, retention, phát lại, phát hiện khoảng trống và cách lấy snapshot mới sau khi cursor đã quá hạn. Cũng phải phân biệt “browser nhận bytes” với “ứng dụng đã lưu và áp dụng thay đổi”.

Vì hướng dữ liệu là server → client, client gửi hành động bằng request khác. Ví dụ màn hình nhận <code>OrderStatusChanged</code> qua SSE nhưng gửi yêu cầu hủy bằng <code>POST /orders/o-482/cancellation-requests</code>. SSE tiện cho giao diện web cần cập nhật một chiều; không cần giữ WebSocket nếu client không phải gửi thông điệp liên tục trong cùng phiên.

SSE là định dạng sự kiện trên HTTP, không đồng nghĩa với HTTP/1.1 chunked transfer encoding. HTTP/1.1 có thể dùng chunking để đóng khung dữ liệu truyền, còn HTTP/2 dùng DATA frames và không dùng <code>Transfer-Encoding: chunked</code>. Lớp đóng khung không thay đổi format sự kiện hoặc cơ chế khôi phục.

**HTTP Streaming** là cách rộng hơn: client mở một request, server giữ response đó mở và gửi thêm dữ liệu khi có. Ứng dụng phải tự chọn cách đóng khung nội dung; chỉ dùng một response dài không tự cung cấp event ID, replay hay reconnect. Ví dụ Twitter trong sách dùng một kết nối HTTP lâu dài để đẩy tweet thay vì bắt developer polling liên tục. Stream dễ đọc và có thể dùng giao thức HTTP quen thuộc, nhưng client hoặc proxy có thể buffer dữ liệu tới một ngưỡng rồi mới giao cho ứng dụng; đổi loại event được đăng ký thường xuyên cũng có thể buộc client kết nối lại. SSE là một định dạng event chuẩn hóa cho trường hợp browser nhận dữ liệu một chiều, chứ không phải tên khác của mọi kiểu HTTP Streaming.

## 12. WebSocket mở một kênh hai chiều lâu dài

WebSocket bắt đầu bằng handshake rồi tạo một phiên có thể gửi thông điệp theo cả hai hướng. Đây là lựa chọn khi client và server cần trao đổi hai chiều trong cùng một phiên, chẳng hạn bảng vận hành nhiều người cùng chỉnh trạng thái hoặc giao diện cộng tác cần gửi thao tác và nhận cập nhật liên tục.

Kết nối hai chiều không có nghĩa server phải tự biết message nào hợp lệ. Contract vẫn cần định nghĩa loại message, schema, thứ tự, quyền, xác nhận, giới hạn kích thước, lỗi và phiên bản. Ứng dụng còn phải xử lý token hết hạn, Origin, disconnect, reconnect, heartbeat, backpressure, giới hạn connection và cách khôi phục state sau khi client quay lại. WebSocket không cung cấp lịch sử phát lại nghiệp vụ mặc định.

WebSocket truyền thống được chuẩn hóa như handshake và framing trên TCP; RFC 8441 bổ sung cách khởi động WebSocket trên một stream của kết nối HTTP/2. Hỗ trợ các mode cụ thể phụ thuộc hạ tầng. Đừng hứa “WebSocket vượt firewall” chỉ vì handshake ban đầu dùng HTTP: proxy, idle timeout, chính sách outbound, load balancer và nền tảng client vẫn có thể chặn hoặc đóng kết nối.

Trong một kết nối đang mở, thứ tự message theo protocol không thay thế thứ tự nghiệp vụ qua lần reconnect. Nếu ứng dụng chạy xử lý bất đồng bộ song song, các handler cũng có thể hoàn tất khác thứ tự nhận. Khi thứ tự ảnh hưởng kết quả, message cần version hoặc sequence do ứng dụng định nghĩa, và client cần phát hiện khoảng trống trước khi áp dụng trạng thái mới.

Sách dùng Slack để minh họa chi phí connection lâu dài: nếu mỗi workspace cần một WebSocket đang mở, 10.000 workspace tương ứng khoảng 10.000 connection cần duy trì và quản lý. Đây là ví dụ về quy mô, không phải công thức sizing; số connection thực tế phụ thuộc client đang hoạt động, cách gom kết nối và giới hạn hạ tầng.

## 13. So sánh các lựa chọn event-driven

| Cách giao tiếp | Ai khởi tạo lần gửi? | Chiều dữ liệu chính | Hợp khi | Chi phí phải nhận |
| --- | --- | --- | --- | --- |
| Polling bằng HTTP | Client hỏi lại | Client ↔ server, từng request | Cập nhật chậm vẫn chấp nhận được; cần đường dự phòng đơn giản | Request rỗng, độ trễ theo chu kỳ, backoff và quota |
| HTTP Streaming | Client mở request; server tiếp tục response | Server → client, trên một response dài | Client cần luồng một chiều đơn giản qua HTTP và có thể xử lý framing của ứng dụng | Kết nối dài, buffering trung gian, trao đổi hai chiều khó hơn, đổi nhóm event có thể cần reconnect, không có event ID/replay sẵn |
| Webhook | Provider gọi callback của consumer | Provider → server consumer | Server consumer có endpoint inbound mà provider truy cập được để gửi event | Không phù hợp với browser hoặc mạng chặn inbound; xử lý lỗi, retry và security cần hợp đồng riêng |
| SSE | Client mở response; server gửi tiếp | Server → client | Browser cần luồng cập nhật một chiều | Kết nối dài, cursor/replay, proxy timeout, snapshot và giới hạn client |
| WebSocket | Client mở phiên; hai bên gửi tiếp | Client ↔ server | Cần trao đổi liên tục hai chiều giữa client và server | Cần connection dài hạn; sau handshake message dùng framing WebSocket chứ không phải từng HTTP request; phải lo reconnect, resync, backpressure, quota và scale |
| gRPC streaming | Client khởi tạo RPC; một hoặc hai bên stream theo contract | Tùy kiểu RPC | Service-to-service cần schema sinh mã và stream có kiểu | Deadline, flow control, tương thích, cân bằng tải và gỡ lỗi stream |

Không một hàng nào cam kết độ trễ, độ tin cậy hay chi phí cụ thể. Các kết quả đó phụ thuộc timeout, topology, cách triển khai, hạ tầng trung gian, mức tải và chính sách retry.

Tình huống MyFiles trong *Designing Web APIs* cho thấy vì sao phải so sánh theo workload. Developer đối tác cần biết khi file được thêm, sửa hoặc xóa; **webhook** được chọn vì provider có thể gửi sự kiện tới endpoint server của developer. Đổi lại, nếu file đổi quá thường xuyên, bên gửi có thể cần hạ tầng chuyên dụng để khử lặp và tránh tạo burst request gây quá tải cho ứng dụng nhận. **WebSocket** không được chọn vì tình huống không cần client giao diện kết nối hai chiều lâu dài. **HTTP Streaming** cũng không cần thiết khi mỗi file chỉ đổi ít; nó đáng cân nhắc hơn nếu cập nhật phải đẩy thường xuyên. Cùng một hệ thống có thể dùng REST để đọc trạng thái hiện tại và webhook để báo thay đổi, thay vì ép một kiểu tương tác xử lý mọi việc.

Không có một paradigm hợp mọi tình huống. Mỗi consumer có nhu cầu và giới hạn riêng; cùng một API có thể kết hợp nhiều kiểu giao tiếp. Sách lấy Slack làm ví dụ: API của họ dùng RPC-style API, WebSockets và WebHooks. Khi chọn, hãy xét điều consumer cần, mục tiêu nghiệp vụ và ràng buộc môi trường; không cần ép mọi use-case vào cùng một pattern.

### Kiểm tra giao thức thật sự được dùng ở phía client

GraphQL subscription mô tả operation dài hạn phát ra chuỗi kết quả, nhưng GraphQL specification không áp đặt một transport duy nhất; API vẫn phải chọn và công bố cách mở stream, xác thực, reconnect và phát lại. Với browser, gRPC không đồng nghĩa chỉ có native gRPC: gRPC-Web cung cấp giao thức riêng, thường đi qua proxy, nhưng không có toàn bộ khả năng streaming hai chiều như mọi gRPC client native. Kiểm tra giới hạn của runtime và proxy trước khi chọn. Nếu cần push một chiều cho browser, SSE có thể phù hợp hơn; nếu cần trao đổi liên tục hai chiều, WebSocket có thể hợp hơn. Event-driven messaging qua broker lại phù hợp luồng service-to-service cần queue/topic và consumer độc lập, không phải một kiểu HTTP endpoint.

## 14. Hợp đồng phải mô tả điều xảy ra khi một lần trao đổi bị gián đoạn

Mất kết nối không cho client biết server đã làm gì. Client gửi lệnh hoàn tiền, server thực hiện xong nhưng response bị mất; từ góc nhìn client, timeout có thể có nghĩa request chưa tới, đang chạy, đã hoàn thành, hoặc response đến muộn. Retry một command có tác dụng phụ có thể hoàn tiền hai lần nếu hợp đồng không có idempotency.

Trên stream cũng vậy: nhận được một event không chứng minh ứng dụng đã xử lý bền vững; reconnect không chứng minh event không bị lặp hoặc bỏ qua. Mỗi kiểu tương tác cần khôi phục đúng với ngữ nghĩa của nó:

- Request–response: timeout, retry policy, idempotency key hoặc resource tra cứu kết quả.
- RPC/gRPC: deadline, cancellation, status, retry policy và kết quả chưa xác định sau disconnect.
- GraphQL: lỗi theo path, dữ liệu một phần, giới hạn query và authorization theo field.
- Webhook: xác minh nguồn, ACK, retry do provider định nghĩa, dedupe và event ordering nếu có.
- SSE: event ID, replay do server triển khai, phát hiện gap và lấy lại snapshot.
- WebSocket: xác nhận message nếu ứng dụng cần, sequence/cursor, reconnect và resync.

Không nên gộp “timeout”, “request thất bại” và “thao tác chưa xảy ra” thành một kết luận. Hợp đồng phải giúp consumer biết lúc nào có thể thử lại, lúc nào cần tra cứu trạng thái, và lúc nào cần con người xử lý.

## 15. Bảo mật và giới hạn tài nguyên đổi theo kiểu tương tác

API request–response thường kiểm tra identity, quyền trên resource, kích thước request và quota theo từng request. GraphQL đòi hỏi thêm giới hạn độ sâu/chi phí và authorization ở những quan hệ mà query có thể đi qua; một truy vấn hợp lệ cú pháp vẫn có thể đắt hoặc truy cập trường không được phép.

Webhook là request inbound đến consumer: cần xác minh chữ ký trên nội dung nhận, chống replay theo hợp đồng, giới hạn body và tránh SSRF trong quá trình quản trị callback URL. WebSocket cần kiểm tra Origin và identity, có quy trình hết hạn/re-auth, giới hạn connection/message, và không tin một handshake hợp lệ là mọi message sau đó đều hợp lệ. SSE cũng cần xác thực stream, phân quyền dữ liệu gửi, và giới hạn số kết nối. Persistent connection làm cho quota theo request đơn lẻ không đủ; cần đo connection duration, thông điệp và bộ nhớ giữ mỗi client.

Đây là các ranh giới thiết kế, không phải hướng dẫn triển khai bảo mật hoàn chỉnh. Với webhook, cần theo bài chuyên sâu để kiểm tra chữ ký, timestamp, replay, redelivery, dedupe và xử lý bền vững.

## 16. Dựng tình huống cửa hàng trước khi chọn

Màn hình người mua cần tải đơn <code>o-482</code>, hiển thị tổng tiền và trạng thái, rồi nhận thay đổi trạng thái trong vài giây. Người mua không cần gửi thông điệp liên tục. Dịch vụ thanh toán nội bộ cần yêu cầu hoàn tiền với lý do và nhận kết quả. Đối tác vận chuyển có server ổn định và muốn được thông báo khi đơn sẵn sàng.

Giả định:

1. Màn hình chạy trong trình duyệt và có thể gửi outbound HTTPS; không thể nhận inbound callback.
2. Màn hình được phép đọc order theo session người mua; nó không được thấy ghi chú nội bộ.
3. Backend có API hiện tại để đọc snapshot; sự kiện có ID, nhưng server cần triển khai giữ và phát lại chúng.
4. Hoàn tiền có tác dụng phụ và kết quả timeout có thể chưa rõ; thao tác có ID idempotency.
5. Đối tác vận chuyển có callback endpoint reachable, nhưng delivery policy tùy theo provider và phải được ghi thành hợp đồng cụ thể.

Các giả định này quan trọng. Nếu trình duyệt không thể mở stream ổn định, ta cần fallback polling. Nếu đối tác không nhận inbound traffic, webhook không phải lựa chọn dùng được.

## 17. Chọn một đường đi cho từng loại trao đổi

### Người mua đọc snapshot

Client gọi <code>GET /orders/o-482</code>. Provider kiểm tra quyền sở hữu rồi trả representation chỉ chứa trường được phép: mã đơn, tổng tiền, trạng thái hiện tại. Đây là request–response đơn giản; REST-style resource API thể hiện rõ target và method.

Nếu nhiều màn hình có nhu cầu trường khác nhau và một representation chung liên tục gửi thừa dữ liệu, GraphQL có thể cho từng màn hình chọn field cần đọc. Đổi lại, backend phải giới hạn chi phí query, ngăn đọc các field trái quyền và đo tải resolver. Với vài màn hình có cùng nhu cầu, thêm query language có thể tạo nhiều vận hành hơn giá trị nó mang lại.

### Màn hình nhận cập nhật trạng thái

Vì dữ liệu cần đi một chiều từ server xuống browser, thử SSE trước. Browser mở stream cho đúng đơn; mỗi event có event ID và phiên bản hoặc sequence đủ để nhận ra gap. Khi reconnect, browser gửi cursor; server phát lại nếu còn giữ event. Nếu cursor quá cũ hoặc không hợp lệ, server báo để client tải snapshot mới rồi tiếp tục stream.

Một request <code>GET</code> riêng không biến thao tác gửi command thành event. Khi người mua yêu cầu hủy, browser vẫn gửi request command theo contract. Nếu sản phẩm sau này cần hai chiều liên tục, ví dụ nhân viên gửi thao tác tương tác trong cùng phiên cùng lúc server đẩy bảng thay đổi, ta xem lại WebSocket thay vì mặc định giữ SSE.

### Dịch vụ thanh toán yêu cầu hoàn tiền

Đây là command có dữ liệu vào, tác dụng phụ và outcome cần theo dõi. RPC/gRPC có thể thể hiện một operation được định kiểu; HTTP resource API cũng có thể tạo refund request resource. Quyết định nên theo hệ sinh thái client, công cụ contract, cách tương thích và vận hành sẵn có. Dù chọn kiểu nào, client cần deadline, idempotency key và cách tra cứu kết quả nếu response bị mất.

### Đối tác vận chuyển nhận thông báo

Nếu đối tác cung cấp callback URL reachable, webhook phù hợp với hướng provider → consumer. Provider gửi event khi đơn sẵn sàng; consumer xác thực, ghi nhận hoặc enqueue bền, rồi trả ACK theo đúng thời hạn giao nhận. Hai bên thống nhất retry, event ID, duplicate handling, thứ tự và replay. Nếu provider không cam kết retry, consumer có thể cần reconciliation API hoặc polling để phát hiện event mất.

### Bài tập chương 14.2: shipment bị truy vấn quá thường xuyên

Giả sử GET danh sách và chi tiết shipment liên tục làm dịch vụ vận chuyển quá tải. Trước khi đổi polling thành push, hãy đo chi phí nằm ở truy vấn nguồn, fan-out sang provider, tạo representation hay số byte gửi đi. Một cải thiện có thể là resource danh sách tóm tắt có phân trang, cache với freshness phù hợp và validator như `ETag`/`If-None-Match`; response `304 Not Modified` giảm payload nhưng vẫn có request, và server vẫn cần kiểm tra validator đủ rẻ. Không cache lâu trạng thái cần cập nhật tức thì nếu không công bố độ trễ chấp nhận được.

Nếu một số consumer cần cập nhật gần thời gian thực, webhook, SSE hoặc event stream có thể bổ sung thông báo thay đổi. Chúng không thay snapshot và đường bắt kịp: consumer có thể mất kết nối, event có thể hết retention, hoặc delivery có thể thất bại. Giữ API đọc trạng thái làm cách đồng bộ lại, rồi chọn thông báo theo việc consumer có thể nhận inbound, giữ stream và xử lý cursor hay không. Đây là phương án phân tích từ bài tập, không phải đáp án chính thức của nhà xuất bản.

Lời giải ở Appendix 18, p547, đưa ra một lựa chọn cụ thể: provider gửi webhook khi trạng thái shipment mà consumer theo dõi thay đổi, thay vì để consumer gọi lặp lại chỉ để hỏi trạng thái. Đây là khuyến nghị thiết kế trong ví dụ của sách; hợp đồng vẫn cần nói rõ retry, định danh event và cách đồng bộ lại nếu notification bị lỡ. Giữ API đọc trạng thái để consumer xác minh hoặc bắt kịp thay đổi khi cần.

## 18. Thay một điều kiện có thể đổi lựa chọn

Giả sử SSE thường xuyên bị proxy công ty đóng sau 30 giây, và browser chỉ được phép gọi HTTPS ngắn theo policy. Trước khi chuyển sang WebSocket, kiểm tra timeout, heartbeat, streaming buffering, proxy behavior và khả năng hỗ trợ của client. WebSocket cũng là kết nối dài, nên có thể gặp cùng một chính sách mạng.

Nếu không thể giữ kết nối lâu, polling có khoảng chờ tăng dần có thể là fallback đáng tin cậy hơn dù độ trễ cao. Khi client có thể kết nối ra ngoài nhưng không thể nhận callback inbound, webhook vẫn không phù hợp cho chính browser đó. Nếu backend có thể làm trung gian, backend giữ stream hoặc nhận webhook rồi phục vụ browser theo cơ chế được hạ tầng hỗ trợ.

Ngược lại, nếu người dùng cần thao tác cộng tác hai chiều với xác nhận tức thời, SSE cộng với nhiều request rời có thể tạo nhiều round trip và khó đồng bộ. Khi ấy WebSocket có lý do rõ, nhưng quyết định chỉ hoàn tất sau khi thiết kế reconnect, authorization, backpressure và resync.

## 19. Trả lời câu hỏi chuyển giao

**Loại tương tác nào cần client giữ connection và loại nào cần callback an toàn?**

Client giữ connection khi chính client mở một phiên outbound và cần nhận luồng lâu dài. SSE phù hợp khi dữ liệu chủ yếu đi từ server xuống client; WebSocket khi cả hai phía cần gửi liên tục; gRPC stream khi service dùng RPC có kiểu và streaming theo contract. Client cần reconnect, cursor hoặc resync theo semantics ứng dụng; giao thức không tự khôi phục mọi state.

Callback phù hợp khi provider chủ động gửi event tới endpoint mà consumer sở hữu và provider có thể truy cập. Đây là webhook. Nó cần xác thực nguồn, ACK và delivery policy đã thống nhất; không dựa vào giả định tất cả webhook đều retry, giao đúng một lần hay theo thứ tự. “An toàn” ở đây đến từ contract, xác thực, chống replay, xử lý trùng và lưu bền chứ không phải do callback là HTTP.

## 20. Tự kiểm tra: vì sao chỉ đổi polling thành push chưa giải quyết đủ?

Một hệ thống đổi polling mỗi giây sang SSE. Trình duyệt nhận event <code>order.status=shipped</code>, nhưng tab đóng ngay trước khi ứng dụng lưu state. Khi mở lại, server chỉ phát event mới từ thời điểm kết nối.

Client có thể hiển thị sai vì event cũ không được replay. Thiết kế cần định nghĩa event ID/cursor, thời hạn giữ event, cách phát lại và điểm chuyển sang tải snapshot mới nếu lịch sử đã hết hạn. Nếu event bị nhận lặp, client cần xử lý idempotent hoặc dedupe theo ID. SSE giảm các request hỏi khi không có thay đổi; nó không tự biến dòng sự kiện thành một nguồn state bền vững.

- Brenda Jin, Saurabh Sahni và Amir Shevat, *Designing Web APIs*, ấn bản đầu, chương 5, PDF pp.86–90, Bảng 5-6 và 5-7: chọn giữa webhook, WebSocket và HTTP Streaming; hợp đồng event và payload MyFiles.

- *The Design of Web APIs, Second Edition*, Chương 14 §§14.6–14.6.8, physical PDF pp.385–389: webhook là lựa chọn nhận event do provider khởi tạo; khi nên để nó optional; CloudEvents; chọn payload mỏng/đầy; kiểm soát dữ liệu nhạy cảm; response 2xx nhanh; retry, polling bắt kịp và redelivery. Các mốc retry trong sách là ví dụ thiết kế, không phải policy chung.
- [CloudEvents core specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), [JSON event format](https://github.com/cloudevents/spec/blob/main/cloudevents/formats/json-format.md), and [HTTP protocol binding](https://github.com/cloudevents/spec/blob/main/cloudevents/bindings/http-protocol-binding.md): required context attributes, uniqueness of `source` + `id`, structured JSON media type, and HTTP content mode. CloudEvents standardizes the envelope, not business semantics or delivery guarantees.

- *The Design of Web APIs, Second Edition*, Chương 14 §§14.7.2–14.8.2, physical PDF pp.392–396: callback gắn với operation, callback OpenAPI, Prefer, và lựa chọn REST, event-driven, SSE, WebSocket, GraphQL hoặc gRPC theo context.
- *The Design of Web APIs, Second Edition*, Exercise 14.2, physical PDF p.397: GET danh sách/chi tiết shipment gây quá tải; phần trên là phương án phân tích, không phải lời giải chính thức.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509): lời giải Exercise 14.2 đề xuất webhook báo thay đổi trạng thái shipment để giảm các lượt polling lặp lại; đây là lựa chọn thiết kế, không phải bảo đảm giao nhận.
- [GraphQL Specification, September 2026](https://spec.graphql.org/September2026/): subscription operation và ranh giới giữa execution với transport.
- [gRPC-Web documentation](https://grpc.io/docs/platforms/web/basics/) và [gRPC-Web protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-WEB.md): giao thức/proxy cho browser và giới hạn so với gRPC native.
## Nguồn và phạm vi
- *The Design of Web APIs, Second Edition*, Chương 14 §§14.6–14.6.8, physical PDF pp.385–389: webhook là lựa chọn nhận event do provider khởi tạo; khi nên để nó optional; CloudEvents; chọn payload mỏng/đầy; kiểm soát dữ liệu nhạy cảm; response 2xx nhanh; retry, polling bắt kịp và redelivery. Các mốc retry trong sách là ví dụ thiết kế, không phải policy chung.
- [Đặc tả cốt lõi CloudEvents](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), [định dạng JSON](https://github.com/cloudevents/spec/blob/main/cloudevents/formats/json-format.md) và [HTTP binding](https://github.com/cloudevents/spec/blob/main/cloudevents/bindings/http-protocol-binding.md): thuộc tính ngữ cảnh bắt buộc, tính duy nhất của cặp `source` + `id`, media type JSON có cấu trúc và cách đóng gói HTTP. CloudEvents chuẩn hóa phong bì event, không chuẩn hóa nghĩa nghiệp vụ hay bảo đảm giao nhận.

- Nguồn nền: *Designing Web APIs* (Brenda Jin, Saurabh Sahni và Amir Shevat, 2018), Chương 2 “API Paradigms”, bản PDF tr. 23–40. Các ví dụ GitHub, Slack, một endpoint GraphQL, GET/POST và GraphiQL được giữ trong bối cảnh của ấn bản này. Note đã đọc phần thân và các bảng so sánh REST/RPC/GraphQL, WebHooks/WebSockets/HTTP Streaming; các claim nguồn về cache và “bypass firewalls” được đặt lại theo phạm vi chuẩn giao thức.
- Nguồn nền: *Designing Web APIs, Second Edition*, Chương 2 “API Paradigms”, bản PDF tr. 23–40. Các mô hình tương tác và trade-off được đối chiếu với phần diễn giải hiện đại; không xem các ví dụ dịch vụ trong sách là mô tả API hiện tại.
- *Designing Web APIs*, Chapter 6, PDF pp.104–108: Twitter streaming, GitHub GraphQL và các ví dụ Slack RTM/Events API dùng để so sánh polling, response selection, dữ liệu sự kiện và chi phí kết nối. Đây là các ví dụ theo thời điểm xuất bản, không phải bảo đảm về API hiện tại của các công ty.
- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, Chương 3, PDF pp.122–125: GraphQL như query language cho client/API, chọn trường và quan hệ lồng nhau, giới hạn query từ nguồn không tin cậy, JSON response theo selection, server resolve dữ liệu chuẩn hóa qua các quan hệ khai báo trong schema, và trade-off giữa duplication/payload với số lần gọi bổ sung.
- [HTTP Semantics — RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html): semantics của method và request/response HTTP.
- [GraphQL Specification, October 2021](https://spec.graphql.org/October2021/): query, execution result và errors.
- [gRPC Core Concepts](https://grpc.io/docs/what-is-grpc/core-concepts/): bốn dạng RPC, deadline, cancellation và kết quả call khi hai bên mất đồng bộ.
- [The WebSocket Protocol — RFC 6455](https://www.rfc-editor.org/rfc/rfc6455.html) và [Bootstrapping WebSockets with HTTP/2 — RFC 8441](https://www.rfc-editor.org/rfc/rfc8441.html): handshake, kết nối hai chiều và bootstrap trên HTTP/2.
- [HTTP/2 — RFC 9113](https://www.rfc-editor.org/rfc/rfc9113.html): framing của HTTP/2; chunked transfer coding của HTTP/1.1 không dùng trong HTTP/2.
- [Server-Sent Events — WHATWG HTML Standard](https://html.spec.whatwg.org/multipage/server-sent-events.html): EventSource, reconnect và Last-Event-ID.
- [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) và [failed deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries): ví dụ chính sách riêng của GitHub, không phải cam kết chung cho mọi provider.
- [Go crypto/subtle.ConstantTimeCompare](https://pkg.go.dev/crypto/subtle#ConstantTimeCompare): đặc tính thời gian của phép so sánh byte; hàm này không thay thế thiết kế xác thực toàn bộ webhook.

Phần này giải thích thêm lựa chọn webhook, CloudEvents, độ đầy của payload, ACK và đường khôi phục. Bài [delivery webhook](/vi/notes/go/api-webhook-delivery-signatures-and-replay/) đi sâu vào thuật toán chữ ký, replay window, inbox, delivery identity và deduplication; bài [OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/) mô tả webhook trong specification.

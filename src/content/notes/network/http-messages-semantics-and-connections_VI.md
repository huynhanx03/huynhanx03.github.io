---
title: "HTTP message, semantics và connection"
category: "Network"
tags: ["network", "http", "protocol", "connections", "request-response"]
description: "Theo một request từ ý nghĩa ở tầng ứng dụng tới message trên đường truyền; phân biệt HTTP/1.1, HTTP/2, HTTP/3, connection reuse, retry và transaction."
updated: 2026-11-01
translationKey: "network/http-messages-semantics-and-connections"
sources:
  - title: "The Design of Web APIs, Second Edition, Chapter 4: Representing operations with HTTP"
    url: "https://www.manning.com/books/the-design-of-web-apis-second-edition"
  - title: "Transmission Control Protocol (TCP) RFC 9293"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "HTTP Semantics (RFC 9110)"
    url: "https://www.rfc-editor.org/rfc/rfc9110.html"
  - title: "HTTP/1.1 (RFC 9112)"
    url: "https://www.rfc-editor.org/rfc/rfc9112.html"
  - title: "HTTP/2 (RFC 9113)"
    url: "https://www.rfc-editor.org/rfc/rfc9113.html"
  - title: "HTTP/3 (RFC 9114)"
    url: "https://www.rfc-editor.org/rfc/rfc9114.html"
  - title: "QUIC Transport Protocol (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
  - title: "Using TLS to Secure QUIC (RFC 9001)"
    url: "https://www.rfc-editor.org/rfc/rfc9001.html"
  - title: "QUIC Loss Detection and Congestion Control (RFC 9002)"
    url: "https://www.rfc-editor.org/rfc/rfc9002.html"
  - title: "Fielding Dissertation, Chapter 5: Representational State Transfer"
    url: "https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm"
---

Khi một ứng dụng gọi API, ta thường nói “client gửi HTTP request”. Câu đó gói nhiều việc khác nhau vào một cụm từ: ứng dụng định gửi thông tin gì, HTTP gán ý nghĩa gì cho request, phiên bản HTTP biểu diễn message ra sao, rồi transport chuyển dữ liệu qua mạng thế nào. Nếu tách được các lớp này, ta sẽ hiểu vì sao một kết nối có thể mang nhiều request, vì sao một request bị timeout chưa chắc server chưa xử lý, và vì sao HTTP/1.1, HTTP/2, HTTP/3 không dùng chung một cách đóng khung dữ liệu.

## 1. Tách ý nghĩa, message và connection

Hãy tưởng tượng client gửi một yêu cầu tạo đơn. Ở tầng ứng dụng, đây là thao tác “tạo đơn”. HTTP diễn đạt thao tác bằng method, target, fields và content. HTTP version đóng gói phần đó theo quy tắc của phiên bản. Cuối cùng, TCP hoặc QUIC vận chuyển dữ liệu giữa các đầu kết nối.

```text
Ý định của ứng dụng
        ↓
HTTP semantics: method, target, status, representation
        ↓
HTTP message / stream theo phiên bản
        ↓
Transport: TCP hoặc QUIC
        ↓
Mạng IP và các chặng trung gian
```

Mỗi lớp trả lời một câu hỏi khác. Method mô tả semantics của thao tác; message framing giúp bên nhận biết phần nào thuộc request hay response; connection là đường giao tiếp đang được tái sử dụng; transport lo việc chuyển dữ liệu theo hợp đồng riêng của nó. Một TCP connection tin cậy vẫn không biết ranh giới giữa hai request HTTP nằm ở đâu. Ngược lại, HTTP status `201` cho biết thao tác tạo resource đã thành công theo nghĩa HTTP, chứ không nói gói tin được chuyển bằng bao nhiêu segment TCP.

Đây là phần nối tiếp của [mô hình TCP/IP và quá trình đóng gói](/vi/notes/network/tcpip-layers-and-encapsulation/) và [TCP như một luồng byte tin cậy](/vi/notes/network/tcp-service-byte-stream/). Bài [thiết kế operation HTTP cho API Go](/vi/notes/go/api-http-operations-and-representations/) đi sâu hơn vào cách chọn method, status và representation cho API.

## 2. Một operation trở thành request và response

Một client không gửi trực tiếp “hàm của server”. Nó tạo một HTTP request để nêu thao tác và dữ liệu cần thiết. Server hoặc intermediary tiếp nhận request, diễn giải nó theo semantics HTTP, rồi gửi response. Response có status, metadata và có thể có content.

Trong ví dụ của *The Design of Web APIs*, ứng dụng cửa hàng tìm sản phẩm Blu-ray bằng `GET /products?type=BD`. `GET` diễn đạt việc đọc; `/products` xác định collection; `type=BD` lọc kết quả. Response `200 OK` mang danh sách sản phẩm phù hợp trong body. Ví dụ này minh họa một quy tắc quan trọng: bắt đầu từ capability và dữ liệu của operation, sau đó mới quyết định HTTP sẽ biểu diễn chúng thế nào.

Một trao đổi HTTP thường được gọi là request/response exchange. Nó không nhất thiết tương ứng với một connection mới. Connection có thể đã tồn tại từ trước, được dùng lại cho exchange này rồi tiếp tục mang exchange khác.

## 3. Request và response có cấu trúc riêng

Trong HTTP/1.1, một request có request line, các header fields, một dòng trống và phần content nếu có. Response có status line, fields, dòng trống và content nếu có. Một dạng rút gọn:

```http
GET /products?type=BD HTTP/1.1
Host: shop.example
Accept: application/json

```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: 36

[{"id":"731","name":"Cowboy Bebop"}]
```

Các ví dụ ở đây làm gọn để ta nhìn thấy cấu trúc; hãy luôn kiểm tra độ dài content trước khi dùng một message thô làm dữ liệu truyền thật. Request line gồm method, request-target và phiên bản HTTP. Status line có phiên bản, mã status và reason phrase. Header fields bổ sung metadata như media type, xác thực, cache và framing.

HTTP/2 và HTTP/3 vẫn truyền cùng ý nghĩa HTTP ở tầng giao thức, nhưng trên đường truyền chúng dùng frames và streams thay cho một request line ASCII nối tiếp các header như HTTP/1.1. Vì vậy, mở packet capture của HTTPS/2 không nhất thiết thấy dòng `GET /...` dễ đọc; ứng dụng logic vẫn có request và response dù biểu diễn wire đã khác.

## 4. Target chỉ tới resource, không chỉ tới bảng dữ liệu

Request-target thường chứa path và có thể có query. Ví dụ `/products/731` có thể chỉ tới một sản phẩm; `/products` chỉ collection. Path có thể thể hiện quan hệ cha–con: `/merchants/42/products/731` giúp người đọc đoán sản phẩm thuộc danh mục nào.

Đường dẫn API không phải sơ đồ cơ sở dữ liệu. `/products/731` không bắt buộc là tên file, thư mục hay khóa chính của một bảng. Resource là khái niệm mà API công bố; hệ thống có thể lấy representation của nó từ một bảng, nhiều bảng, cache, hay một tính toán. URI nhận diện resource qua hợp đồng API, còn cách provider hiện thực resource được giữ phía sau giao diện.

Sách khuyên dùng path có ý nghĩa, tránh abbreviation bí hiểm, dùng identifier khi cần phân biệt một phần tử và đặt collection/element theo một quan hệ dễ hiểu như `/products` và `/products/{productId}`. Các pattern này giúp consumer đọc được quan hệ; chúng là lựa chọn thiết kế có ích chứ không phải dấu hiệu đủ để chứng minh toàn API là REST.

## 5. Đặt dữ liệu vào đúng vị trí của request

Sách chia input thành ba loại vì mỗi loại trả lời câu hỏi khác nhau:

- **Resource identifier** xác định resource đang thao tác. Nếu identifier tham gia xác định resource, đặt nó trong path như `/products/731`.
- **Resource modifier** thay đổi cách chọn hoặc biến đổi kết quả nhưng không đổi resource chính, như filter `type=BD`; thường đặt trong query.
- **Resource representation** là nội dung dùng để tạo hoặc cập nhật state; thường đặt trong body.

Header fields mang metadata theo hợp đồng chuẩn: `Authorization` cho thông tin xác thực, `Content-Type` mô tả media type của content, `Accept` nêu những representation client có thể xử lý. Không nên nhét mọi giá trị vào query chỉ vì tiện nối chuỗi. Query dễ lộ qua URL trong log hoặc lịch sử, có giới hạn thực tế về độ dài và không phải nơi phù hợp cho một representation lớn.

Một category ID có thể là identifier khi đọc category (`/categories/17`), nhưng lại là filter khi tìm sản phẩm (`/products?category=17`). Vị trí của dữ liệu phụ thuộc vai trò của nó trong operation, không phụ thuộc tên kiểu dữ liệu. Trước khi tạo endpoint riêng cho mỗi filter, hãy kiểm tra consumer cần capability nào; một trang giao diện riêng không tự động đòi một API operation riêng.

## 6. Representation là cách trao đổi dữ liệu, không phải bản ghi lưu trữ

Body có thể mang JSON, XML, văn bản, ảnh hoặc bytes khác. Representation mô tả cách resource được trao đổi; server không buộc phải lưu nguyên văn body đó. Một API có thể nhận JSON, kiểm tra nó, chuyển thành mô hình nội bộ rồi ghi qua nhiều bảng. Consumer không cần biết schema vật lý đó.

`Content-Type` mô tả kiểu representation trong body. `Accept` cho server biết client có thể nhận kiểu nào. Đây là một phần của content negotiation: hai bên thương lượng representation phù hợp mà không cần tạo một URI mới cho từng định dạng. Nếu tạo resource, response thường kèm representation của resource mới hoặc dữ liệu đủ để lấy nó; header `Location` có thể chỉ URI của resource được tạo.

HTTP response có hai nơi mang dữ liệu: fields và body. Metadata chuẩn như `Location` phù hợp trong header; representation của đơn hàng, danh sách kết quả, danh sách rỗng hay thông tin lỗi thường nằm trong body. Đừng bắt người đọc suy ra toàn bộ lỗi chỉ từ status code.

## 7. Method mang semantics, không phải động từ trang trí

Method là một phần của semantics request. Cùng một path với hai method khác nhau có thể biểu diễn hai thao tác khác nhau. Sách tổng hợp các mapping phổ biến:

| Ý định | Method thường gặp | Điều cần giữ đúng |
|---|---|---|
| Đọc hoặc tìm collection | `GET` | Không yêu cầu server thay đổi state nghiệp vụ |
| Tạo resource con hoặc xử lý theo nghĩa của resource | `POST` | Có thể tạo resource hoặc thực hiện thao tác; không mặc định có thể retry |
| Thay thế representation tại target | `PUT` | Gửi state thay thế theo hợp đồng resource |
| Áp dụng thay đổi từng phần | `PATCH` | Ý nghĩa chính xác phụ thuộc format và hợp đồng patch |
| Xóa resource theo semantics của API | `DELETE` | “Xóa” không bắt buộc phải là xóa vật lý trong database |

Đừng chọn method chỉ vì endpoint có động từ trong URL. Bắt đầu từ capability, resource và tác động mà client yêu cầu. Chẳng hạn, “hủy đơn” có thể chuyển trạng thái đơn bằng `PATCH`, hoặc được biểu diễn như một action resource; `DELETE` chỉ phù hợp nếu thao tác thực sự mang semantics xóa resource mà API muốn công bố.

`POST` có nghĩa rộng: yêu cầu target resource xử lý content theo semantics riêng của resource. Vì thế nó dùng được cho những thao tác không vừa CRUD. `PUT` có thể tạo resource tại URI do client cung cấp hoặc thay thế resource tại URI đó; `POST /products` thường hợp lý hơn khi server tạo identifier mới. Chi tiết API và ví dụ Go nằm trong [bài về operation HTTP](/vi/notes/go/api-http-operations-and-representations/).

## 8. Safe và idempotent trả lời hai câu hỏi khác nhau

**Safe** hỏi client có yêu cầu thay đổi state nghiệp vụ hay không. `GET`, `HEAD`, `OPTIONS` và `TRACE` được RFC 9110 định nghĩa là safe. Server vẫn có thể ghi access log hoặc làm side effect nội bộ; điều đó không biến ý định của client thành một lệnh thay đổi resource.

**Idempotent** hỏi tác động dự định trên server sau một hay nhiều request giống nhau có như nhau không. `PUT`, `DELETE` và các method safe là idempotent theo chuẩn. Request `DELETE` thứ hai có thể nhận response khác request đầu, nhưng tác động dự định—resource không còn—vẫn như nhau. Idempotence không cấm server ghi log mỗi lần nhận request.

| Thuộc tính | Hỏi điều gì? | Ví dụ |
|---|---|---|
| Safe | Client có yêu cầu thay đổi state nghiệp vụ không? | `GET /products/731` |
| Idempotent | Gửi cùng request nhiều lần có giữ nguyên tác động dự định không? | `PUT /products/731` đặt cùng representation |

Không nên suy ra “có thể retry mọi request” chỉ vì kết nối bị đóng. Với `PUT`, nếu client chưa nhận response thì retry thường giữ nguyên tác động dự định. Với `POST`, retry có thể tạo resource thứ hai. Client chỉ nên tự retry request không idempotent khi biết operation cụ thể thật sự idempotent hoặc có cách xác định lần đầu chưa được áp dụng. Chi tiết này sẽ quan trọng ở phần trace bên dưới.

## 9. Status mô tả kết quả HTTP, không mô tả mọi thứ về hệ thống

Status code có ba chữ số; class giúp diễn giải khi client chưa biết một mã cụ thể:

- `1xx`: thông tin về tiến trình của trao đổi.
- `2xx`: request được xử lý thành công theo semantics tương ứng.
- `3xx`: cần hoặc có thể chuyển hướng.
- `4xx`: request không thể được xử lý như gửi đi, thường do input, quyền hoặc resource target.
- `5xx`: server hoặc gateway không thể hoàn tất request do lỗi phía cung cấp dịch vụ.

Một vài lựa chọn cần hiểu đúng:

- `200 OK`: thao tác hoàn tất và response có thể mang representation. Tìm kiếm không thấy phần tử thường vẫn có thể trả `200` cùng danh sách rỗng.
- `201 Created`: request đã tạo một hay nhiều resource. `Location` nhận diện resource chính nếu được gửi; nếu thiếu, target URI có thể nhận diện nó.
- `202 Accepted`: request đã được nhận để xử lý nhưng xử lý chưa hoàn tất. Nó không hứa rằng việc xử lý chắc chắn thành công về sau; API thường cần thêm cách kiểm tra trạng thái.
- `204 No Content`: thao tác thành công nhưng response không có content.
- `404 Not Found`: resource target không được tìm thấy. Nó không đồng nghĩa với một collection tồn tại nhưng hiện không có phần tử nào khớp filter.

Khi rà từng operation, hãy kiểm tra ba nhóm lỗi: input query/body bị thiếu hoặc sai cần có đường trả lỗi như `400`; path có identifier cần xem xét resource không tồn tại (`404`); và mọi operation cần có cách xử lý lỗi server ngoài dự kiến (`500`). Chọn status sau khi đã liệt kê output và failure. Một “sản phẩm không tồn tại” và một “tìm kiếm có kết quả rỗng” là hai tình huống khác nhau. API còn phải mô tả error body đủ để consumer quyết định bước tiếp theo.

## 10. HTTP/1.1 đóng khung body như thế nào?

HTTP/1.1 dùng request/status line và header fields dạng văn bản trên luồng byte TCP; phần body có thể chứa dữ liệu nhị phân. Các dòng kết thúc bằng CRLF; một dòng trống ngăn fields với message body. Bên nhận cần biết chính xác khi nào message hiện tại kết thúc, đặc biệt vì sau đó có thể là request khác trên cùng connection.

`Content-Length` cho biết số byte content. Với `Transfer-Encoding: chunked`, các chunk và dấu kết thúc xác định điểm cuối. Request HTTP/1.1 không có body được kết thúc ngay sau phần header; request body không được xác định bằng cách chờ client đóng connection.

Với một số response, nếu không có cách framing nào khác áp dụng, connection close có thể là dấu hiệu kết thúc body. Bên nhận có thể đọc hết response, nhưng connection đó không dùng lại được vì nó đã đóng. Một số response vốn không có body theo semantics, chẳng hạn response cho `HEAD` hoặc status `204`; vì thế phải xét cả method/status lẫn framing fields khi tìm boundary.

Độ dài tính bằng **byte**, không phải số ký tự người đọc nhìn thấy. UTF-8, khoảng trắng hoặc newline có thể làm độ dài khác suy đoán bằng mắt. Nếu `Content-Length` và `Transfer-Encoding` mâu thuẫn, hai parser ở proxy và server có thể hiểu ranh giới khác nhau; RFC coi trường hợp này là lỗi có rủi ro request smuggling. Message framing cần một cách hiểu duy nhất, không phải “best effort” tùy từng hop.

Request `GET` hoặc `DELETE` có thể có content ở mức framing, nhưng HTTP hiện không định nghĩa semantics chung cho content của các method này. Client nên tránh gửi content trừ khi cả origin và intermediary đã thống nhất cách xử lý. Một server có thể từ chối message đó. Vì vậy, lời giới thiệu đơn giản “GET không dùng body” là quy ước thực tế tốt trong hầu hết API, không phải tuyên bố rằng parser HTTP không thể gặp bytes body.

## 11. Persistent connection cho phép dùng lại một đường TCP

HTTP/1.1 mặc định dùng persistent connection. Sau khi nhận đủ response, client có thể gửi request tiếp theo trên cùng connection; không phải mở TCP mới cho từng request. Việc này tiết kiệm thêm một lần thiết lập transport và có thể giảm latency.

Dùng lại chỉ hợp lệ khi mỗi message có framing riêng và hai đầu vẫn xem connection là mở. `Connection: close` báo rằng connection sẽ không được giữ sau response hiện tại. Server hoặc intermediary cũng có thể đóng connection vì timeout, giới hạn tài nguyên hay lỗi. Vì vậy, “persistent” có nghĩa là có thể tái sử dụng, không có nghĩa là socket tồn tại vô hạn.

Một connection pool trong client thường giữ vài connection sẵn dùng tới cùng một origin. Pool giảm setup lặp nhưng không biến các request trên đó thành một stateful conversation hay một transaction. Request vẫn phải tự mang thông tin cần để hiểu nó.

## 12. HTTP/1.1 có pipelining, nhưng không multiplex như HTTP/2

Client HTTP/1.1 có thể gửi nhiều request mà chưa đợi response—đó là pipelining. Nếu các request đều safe, server có thể xử lý song song nhưng vẫn phải gửi response theo thứ tự nhận. Sau một method non-idempotent, client nên chờ response cuối của method đó trước khi pipeline request kế tiếp, trừ khi có cách phát hiện và khôi phục failure từng phần. Nếu connection đứt, client có thể không biết thao tác trước đã đổi state chưa; thứ tự response không biến thao tác thành retry an toàn.

Trong cách làm thông thường, client đợi response rồi mới gửi request tiếp theo trên connection đó, hoặc dùng nhiều TCP connections. Pipelining không tạo ID stream độc lập cho từng request. Đây là khác biệt quan trọng với HTTP/2: cùng một connection không có nghĩa các exchange được multiplex theo cùng một cơ chế ở mọi version.

## 13. HTTP/2 ghép nhiều stream vào một TCP connection

HTTP/2 biểu diễn request và response bằng binary frames. Các frame `HEADERS` mang thông tin message, `DATA` mang content; stream ID cho biết frame thuộc exchange nào. Một connection HTTP/2 có thể chứa nhiều stream đồng thời và đan frame của chúng với nhau.

```text
Một TCP connection
  ├─ stream 1: request A  ↔ response A
  ├─ stream 3: request B  ↔ response B
  └─ stream 5: request C  ↔ response C
```

Stream cho phép client ghép nhiều exchange mà không phải tạo một TCP connection riêng cho từng request. Flow control giới hạn lượng DATA sender được phép gửi dựa trên cửa sổ mà receiver quảng bá; nó điều tiết dữ liệu đang được chuyển, không tự giới hạn mọi queue hay công việc còn nằm trong ứng dụng. Nhưng các stream vẫn dùng cùng một TCP byte stream. Nếu segment TCP bị mất, TCP phải chờ retransmission để giao byte theo thứ tự; các frame phía sau trong cùng connection có thể bị giữ lại dù thuộc stream khác. Vì vậy multiplexing ở HTTP/2 giảm một số dạng chờ nhưng không xóa mọi ảnh hưởng của packet loss. Bài [HTTP/2 framing, stream và flow control](/vi/notes/network/http2-framing-streams-and-flow-control/) đi sâu vào cấu trúc frame, cửa sổ riêng của stream và cửa sổ dùng chung của connection.

HTTP/2 thay đổi cách đóng khung và ghép request, không thay nghĩa của `GET`, `POST`, `201` hay `Content-Type`. Ứng dụng có thể vẫn nghĩ theo request/response; packet capture nhìn thấy một chuỗi binary frames.

## 14. HTTP/3 giữ semantics HTTP và đổi transport

HTTP/3 mang semantics HTTP trên QUIC. QUIC chạy trên UDP và cung cấp reliable streams cùng flow control; RFC 9001 quy định cách dùng TLS 1.3 để bảo vệ QUIC, còn RFC 9002 mô tả phát hiện mất gói và congestion control. Vì vậy, “dùng UDP” không có nghĩa ứng dụng tự phải chấp nhận mất request: HTTP/3 dựa vào QUIC để giao dữ liệu có thứ tự trong từng stream.

Mỗi request/response pair dùng một QUIC stream. Nếu một stream phải chờ retransmission, dữ liệu của stream khác có thể tiếp tục tiến lên; đây là khác biệt so với các stream HTTP/2 cùng bị chặn phía sau một byte TCP bị mất. Congestion control điều tiết việc gửi trên connection/network path chung chứ không cấp một ngân sách độc lập cho mỗi HTTP stream, nên một luồng lớn có thể cạnh tranh năng lực truyền với luồng khác. HTTP/3 không làm network congestion biến mất.

HTTP/3 không phải HTTP/1.1 được chuyển qua UDP. Semantics cấp ứng dụng được giữ, nhưng frame format, stream model, connection establishment và cách theo dõi lỗi thuộc bộ quy tắc HTTP/3/QUIC. Hãy xác định version trước khi đọc packet hoặc suy luận message boundary.

## 15. Intermediary có thể tạo nhiều connection trên một đường đi

Client có thể kết nối tới forward proxy, CDN, load balancer hoặc reverse proxy trước khi request tới origin. Một proxy thường chấm dứt connection phía client rồi mở connection khác phía upstream. Connection A và B là hai transport connections riêng, dù chúng tham gia cùng một logical request.

```text
client ── connection A ── proxy/load balancer ── connection B ── origin
```

Intermediary có thể nhận HTTP/2 từ client rồi gửi HTTP/1.1 tới server. Vì vậy, client và server không nhất thiết dùng cùng HTTP version hoặc chia sẻ một connection vật lý. Intermediary có thể định tuyến, cache, xác thực, nén hoặc chuyển đổi representation theo quyền và cấu hình của nó; một số field chỉ có ý nghĩa trên một hop. Quan sát ở một hop không tự động cho biết request đã được áp dụng tại origin hay chưa.

Đây là phần hữu ích của kiến trúc layered system: mỗi bên làm việc với lớp liền kề mà nó biết. Nó cũng tạo thêm độ trễ và thêm nơi có thể timeout, đóng connection hoặc trả lỗi gateway. Khi điều tra sự cố, hãy vẽ từng hop thay vì tưởng tượng luôn có một socket từ browser tới ứng dụng.

## 16. Theo dấu hai request trên cùng HTTP/1.1 connection

Một đơn hàng được tạo rồi được đọc lại. Giả sử client đã thiết lập một connection HTTP/1.1 còn mở tới server:

| Thứ tự | Client gửi | Server trả | Ý nghĩa |
|---|---|---|---|
| 1 | `POST /orders` cùng body mô tả đơn | `201 Created`, `Location: /orders/731`, body mô tả đơn mới | Operation tạo một resource |
| 2 | `GET /orders/731` | `200 OK`, body hiện trạng đơn | Operation đọc resource vừa tạo |

Server đóng khung mỗi message độc lập. Sau khi đọc hết body và response của bước 1, nó có thể đọc request 2 trên **cùng TCP connection**. Nếu client có proxy, request có thể được forward qua một upstream connection khác. Hai request vẫn là hai exchange: mỗi request có method, target, input và response riêng.

Trace này cũng cho thấy vì sao status/body cần thống nhất. Nếu response đầu là `201`, consumer cần đường để nhận diện resource vừa tạo—thường `Location`—và có thể dùng response body để biết nội dung ban đầu.

## 17. Timeout không cho client biết request đã chạy hay chưa

Giả sử server nhận `POST /orders`, ghi đơn vào database và gửi `201`. Nhưng connection đứt trước khi response tới client. Client thấy timeout; server đã hoàn tất. Từ góc nhìn client, “không nhận được response” không đồng nghĩa với “server không nhận request”.

```text
client gửi POST
       ↓
server xử lý và tạo order
       ↓
server gửi 201 ── response mất trên đường về
       ↓
client chỉ thấy timeout
```

Nếu client gửi lại cùng `POST`, server có thể tạo thêm đơn. Đây là lý do RFC 9110 phân biệt method idempotent và khuyến nghị không tự retry method non-idempotent khi chưa biết semantics thực tế. Với một operation tạo đơn cần retry an toàn, API có thể định nghĩa idempotency key: server lưu kết quả gắn với key, trả lại kết quả cũ khi nhận lại đúng operation, và từ chối dùng cùng key cho payload khác. Cơ chế ấy phải được bảo vệ ở tầng ứng dụng; chỉ thêm header tên `Idempotency-Key` mà không có lưu trữ/kiểm tra đúng không tạo ra guarantee.

`PUT` và `DELETE` có semantics idempotent nhưng điều đó cũng không làm mọi side effect nội bộ tự biến mất. Server có thể ghi audit log cho mỗi lần nhận request; cái cần giữ ổn định là tác động được client yêu cầu. Retry vẫn cần timeout, giới hạn và chính sách phù hợp.

## 18. Connection không phải transaction

Hai request trên cùng connection không tự động thành một transaction. HTTP không hứa rằng nhiều message trên socket sẽ commit hoặc rollback như một đơn vị. Nếu bước POST thành công còn bước GET thất bại, resource vẫn có thể tồn tại. Nếu hai request thay đổi state, mỗi operation được xử lý theo API và storage contract riêng.

Một HTTP request có thể gọi vào handler mở database transaction để bảo vệ nhiều thay đổi nội bộ. Nhưng transaction ấy đến từ ứng dụng và database, không phải do connection HTTP. Tương tự, một response `200` chỉ cho biết server trả status đó; nó không tự chứng minh mọi service liên quan đã nhất quán.

Khi nghiệp vụ cần nhiều bước gắn với nhau, hãy thiết kế operation hoặc workflow thể hiện điều đó: ví dụ tạo checkout resource, theo dõi trạng thái, hoặc dùng cơ chế transaction/saga phù hợp với hệ thống. Đừng dựa vào việc “gửi các request liên tiếp trên một socket” để có atomicity.

## 19. HTTP và REST có liên quan nhưng không đồng nghĩa

HTTP là một protocol với semantics, message và version. REST là một architectural style cho hệ thống phân tán. Dùng HTTP không tự động làm API trở thành RESTful; đặt resource vào path và dùng các method chuẩn mới là một phần của câu chuyện.

Fielding mô tả REST bằng client/server separation, stateless interaction, cache, layered system, uniform interface và code-on-demand tùy chọn. Uniform interface còn bao gồm nhận diện resource, thao tác resource qua representation, message tự mô tả và hypermedia dẫn trạng thái ứng dụng. “Stateless” ở đây nói mỗi request phải đủ thông tin để hiểu mà không dựa vào context hội thoại giữ trên server; nó không có nghĩa server không lưu đơn hàng, người dùng hay dữ liệu nghiệp vụ.

Chương 4 của sách tập trung biến operation thành resource path, method, input location, status và output. Nó cũng đưa ra ba cách biểu diễn một thao tác không-CRUD như “check out”: dùng action resource (`POST /check-out`), danh từ hóa thành business concept (`POST /checkouts`), hoặc tập trung vào kết quả (`POST /orders`). Không có một path duy nhất đúng cho mọi miền; phải bắt đầu từ capability và khái niệm nghiệp vụ. Một action resource không tự làm API “không REST”; quan trọng là semantics và các constraint kiến trúc, không phải tranh luận plural hay singular.

## 20. Ba HTTP version, ba cách nhìn trên đường truyền

| Phiên bản | Cách framing | Transport thường dùng | Nhiều exchange ra sao? | Điểm cần nhớ |
|---|---|---|---|---|
| HTTP/1.1 | Dòng text, fields, body được xác định bằng framing | TCP; có thể dùng TLS | Reuse connection; pipeline có thứ tự response | TCP là byte stream; framing sai có thể làm lệch boundary |
| HTTP/2 | Binary frames gắn với stream ID | TCP, thường qua TLS | Nhiều stream multiplex trên một connection | Các stream vẫn chia sẻ TCP ordering và có thể cùng chờ packet loss |
| HTTP/3 | Binary frames trên QUIC streams | QUIC trên UDP, có TLS 1.3 | Mỗi exchange dùng một stream QUIC | Stream độc lập hơn khi mất gói, nhưng vẫn chịu congestion của connection |

Các version này cùng dùng HTTP semantics ở mức method, status, field semantics và resource. Chúng khác ở wire representation và transport mapping. Một server hỗ trợ cả ba không làm chúng thành ba API khác nhau; ngược lại, cũng không thể đọc byte HTTP/1.1 rồi áp quy tắc line-based vào HTTP/2/3.

## 21. Khi request lỗi, lần theo đúng lớp

Khi client nhận timeout, status lạ hoặc response bị cắt, hãy hỏi theo thứ tự:

1. **Ứng dụng định làm gì?** Có đúng operation, resource và input không?
2. **HTTP semantics có nhất quán không?** Method có đúng ý định; status và body có cùng kể một kết quả?
3. **Message có được đóng khung đúng không?** HTTP/1.1 có `Content-Length` hợp lệ hoặc transfer coding phù hợp; HTTP/2/3 có stream/frame hoàn chỉnh không?
4. **Connection/stream nào gặp sự cố?** Client–proxy hay proxy–origin? Một TCP connection bị đóng hay một H2/H3 stream bị reset?
5. **Transport đã chuyển đến đâu?** TCP ACK hoặc QUIC acknowledgement cho biết dữ liệu được transport xác nhận, không chứng minh business transaction đã commit.
6. **Ai có bằng chứng về việc xử lý?** Correlation ID, idempotency key, server log và resource status có thể phân biệt “chưa chạy” với “đã chạy nhưng response mất”.

Với HTTPS, packet capture thường không cho ta nhìn thấy request plaintext nếu không có TLS key hoặc log ở endpoint. Khi đó, client instrumentation và proxy/origin logs là nguồn đối chiếu. Mỗi công cụ nhìn thấy một lớp; hãy ghi rõ quan sát đến từ đâu.

## 22. Tự luyện: dùng chung connection có tạo transaction không?

**Câu hỏi:** Client gửi `POST /orders` và sau đó `GET /orders/731` trên cùng một connection. Có phải server xem đó là một transaction không?

**Trả lời:** Không. Trong HTTP/1.1, đó là hai message request riêng trên một connection persistent; response của từng request có boundary riêng và được ghép theo thứ tự. Trong HTTP/2/3, các exchange còn có stream ID riêng và có thể multiplex. Connection chỉ là đường vận chuyển được dùng lại; nó không gộp input, status hay commit/rollback của hai operation.

**Điều kiện cần lưu ý:** POST có thể đã tạo đơn ngay cả khi client timeout trước khi nhìn thấy response. Nếu client retry, duplicate phụ thuộc semantics endpoint và idempotency mechanism của ứng dụng. Dùng chung connection không thay đổi rủi ro đó.

Tự kiểm tra thêm:

- Tìm kiếm không có kết quả và đọc một resource không tồn tại khác nhau thế nào? Kết quả đầu có thể là `200` với list rỗng; trường hợp sau là `404` nếu target resource không có.
- Vì sao HTTP/2 có multiplex nhưng vẫn chịu ảnh hưởng của mất một TCP segment? Vì byte stream TCP giao theo thứ tự; frame của stream khác có thể đứng sau byte đang thiếu.
- HTTP/3 khác HTTP/2 ở transport nào? HTTP/2 thường chạy trên TCP; HTTP/3 ánh xạ semantics qua QUIC trên UDP.
- `202 Accepted` chứng minh công việc đã hoàn tất chưa? Chưa; nó nói request được nhận để xử lý.
- Một API dùng `POST /do` có tự động sai REST không? Không thể kết luận chỉ từ tên path. Cần xét semantics, resource model và architectural constraints.

## Tóm tắt

HTTP request mang một operation bằng method, target, fields và content; response mang kết quả qua status, fields và content. HTTP version quyết định message được đóng khung ra sao. HTTP/1.1 dùng persistent TCP connections và message framing theo byte; HTTP/2 multiplex streams trên TCP; HTTP/3 ánh xạ HTTP qua QUIC. Connection có thể được dùng lại hoặc bị intermediary chia thành nhiều hop, nhưng nó không tạo transaction hay đảm bảo request chỉ chạy một lần. Khi mất response, hãy xét semantics idempotent và bằng chứng ở tầng ứng dụng trước khi retry.

## Nguồn

- Arnaud Lauret, *The Design of Web APIs*, 2nd ed., Ch. 4 “Representing operations with HTTP”, PDF pp. 107–136; lời giải bài tập 4.3 ở phụ lục, PDF p. 527, đối chiếu cách phân biệt tìm kiếm rỗng với resource không tồn tại, request đã được nhận và thao tác đã hoàn tất. Đã đọc toàn chương, gồm các hình 4.1–4.18, bảng, chú thích và bài tập; bài về operation HTTP cho Go trình bày sâu hơn phần thiết kế API.
- [RFC 9293: Transmission Control Protocol (TCP)](https://www.rfc-editor.org/rfc/rfc9293.html): §2.2 về TCP cung cấp byte stream tin cậy, có thứ tự và việc chia byte thành segment.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html): §§ 3.1–3.2, 7, 9.2–9.3, 10, 12, 15. Đây là semantics chung, không phải quy tắc framing của riêng HTTP/1.1.
- [RFC 9112: HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html): §§ 2, 3–6, 8–9, 11.2 về message syntax, framing, incomplete messages, persistence, pipeline và request smuggling.
- [RFC 9113: HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html): §§ 2, 4–5 về frames, streams, multiplexing và flow control.
- [RFC 9114: HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html): §§ 1.2, 2, 4, 6–7 về QUIC mapping, message framing và streams.
- [RFC 9000: QUIC Transport Protocol](https://www.rfc-editor.org/rfc/rfc9000.html): streams, flow control và connection management.
- [RFC 9001: Using TLS to Secure QUIC](https://www.rfc-editor.org/rfc/rfc9001.html): tích hợp TLS để bảo vệ QUIC, gồm negotiation và bảo vệ packet.
- [RFC 9002: QUIC Loss Detection and Congestion Control](https://www.rfc-editor.org/rfc/rfc9002.html): loss detection và congestion control ở transport.
- Roy T. Fielding, [dissertation Ch. 5: Representational State Transfer](https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm), các mục 5.1–5.2.

## Đọc tiếp

- [TCP/IP: các tầng và quá trình đóng gói](/vi/notes/network/tcpip-layers-and-encapsulation/) — xem HTTP nằm ở đâu so với IP, TCP và các tầng khác.
- [TCP như một luồng byte tin cậy](/vi/notes/network/tcp-service-byte-stream/) — hiểu vì sao TCP không giữ boundary của HTTP message.
- [HTTP operation và representation trong API Go](/vi/notes/go/api-http-operations-and-representations/) — đi sâu vào resource path, method, input, status và output khi thiết kế API.

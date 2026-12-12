---
title: "HTTP operation và representation"
category: "Go"
tags: ["golang", "api-design", "http", "rest"]
description: "Đi từ operation và resource sang HTTP method, target, header, representation và status; theo dõi luồng tạo, đọc và yêu cầu hủy đơn."
updated: 2026-11-27
translationKey: "go/api-http-operations-and-representations"
---

Ở bài trước, ta bắt đầu từ nhu cầu của consumer, xác định operation và resource mà API cần cung cấp. Bây giờ ta biểu diễn operation bằng HTTP để client, server và các thành phần trung gian cùng hiểu đúng request.

Ta sẽ theo dõi một cửa hàng tạo đơn, đọc đơn và nhận yêu cầu hủy đơn. Giả sử cửa hàng giữ đơn sau khi hủy để tra cứu lịch sử. Vì vậy, trong ví dụ này, “hủy đơn” không đồng nghĩa với xóa đơn khỏi hệ thống.

Bài này giả định bạn đã quen với [hàm](/vi/notes/go/functions/), [error](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/) trong Go. Trọng tâm là hợp đồng qua mạng, chưa phải cách viết HTTP handler hay tổ chức service trong Go.

## 1. Một operation trở thành một cuộc trao đổi HTTP

Một capability như “tạo đơn” là mục tiêu ở mức nghiệp vụ. HTTP yêu cầu ta mô tả cách consumer yêu cầu mục tiêu ấy và cách provider báo kết quả.

Request có method, target, header và có thể có content. Response có status code, header và có thể có content. Các phần này phối hợp với nhau: method nói client muốn làm gì với target; target chỉ resource được áp dụng; header mô tả thông tin giao thức hoặc cách biểu diễn; content mang dữ liệu cần thiết; status tóm tắt kết quả xử lý.

```http
POST /orders HTTP/1.1
Content-Type: application/json
Accept: application/json

{"customerId":"c-17","items":[{"sku":"book-42","quantity":2}]}
```

Client gửi yêu cầu tạo đơn tới collection <code>/orders</code>. <code>POST</code> yêu cầu resource đích xử lý content theo semantics của nó. <code>Content-Type</code> cho biết dữ liệu gửi lên là JSON. <code>Accept</code> cho biết client có thể nhận JSON trong response.

Khi đọc request, đừng chỉ nhìn URL hoặc body riêng lẻ. Hãy ghép method, target, header và content để trả lời: client đang yêu cầu điều gì, đối với resource nào, với dữ liệu nào? Khi đọc response, ghép status, header và content để xác định điều gì thực sự đã xảy ra.

## 2. Target chỉ ra resource, không chỉ ra bảng dữ liệu

URI trong request xác định target mà operation tác động tới. Trong API đặt hàng, <code>/orders</code> có thể đại diện cho collection đơn; <code>/orders/o-482</code> có thể xác định một đơn cụ thể. Đây là cách consumer định danh khái niệm nghiệp vụ, không phải cam kết rằng phía sau có bảng tên orders hoặc file cùng đường dẫn.

Provider có thể tổng hợp representation của một đơn từ nhiều bảng, service hoặc hệ thống mà vẫn trình bày một resource ổn định cho consumer. Ngược lại, một bảng có thể chứa dữ liệu thuộc nhiều khái niệm nghiệp vụ khác nhau. Vì vậy, không nên sinh URL trực tiếp từ schema database.

Để tìm target, bắt đầu từ câu mô tả operation bằng động từ và đối tượng nghiệp vụ: “tạo đơn”, “đọc đơn”, “tìm đơn”. Xem operation nhận đầu vào nào và consumer cần outcome nào. Nếu câu mô tả không rõ resource, hãy làm rõ operation trước khi chọn path. “Tạo”, “tìm” hoặc “liệt kê” thường nhắm tới collection; “đọc”, “sửa” hoặc “xóa” thường nhắm tới một element. Đây là heuristic để bắt đầu, không phải luật: một operation nghiệp vụ có thể tạo một loại resource khác hoặc tác động đến nhiều resource.

Cũng đừng nhầm action nghiệp vụ với HTTP method. Trong “hủy đơn”, action là hủy, target nghiệp vụ có thể là đơn; sau đó mới quyết định liệu hợp đồng nên cập nhật đơn, tạo resource yêu cầu hủy hay dùng một representation khác. Input như lý do hủy và outcome như “đang chờ”, “đã hủy” hoặc “không thể hủy” giúp ta kiểm tra thiết kế target có bao quát đúng luồng không.

| Phần request | Vai trò thường gặp | Ví dụ |
| --- | --- | --- |
| Path | Xác định resource hoặc quan hệ phân cấp | <code>/orders/o-482</code> |
| Query | Lọc, tìm kiếm, sắp xếp hoặc điều chỉnh cách đọc | <code>/orders?status=ready&limit=20</code> |
| Header | Metadata giao thức hoặc lựa chọn representation | <code>Accept</code>: <code>application/json</code> |
| Content | Dữ liệu operation cần xử lý | <code>{"reason":"changed_mind"}</code> |

<code>/orders/o-482</code> nhắm tới một đơn. <code>/orders?status=ready</code> nhắm tới collection với điều kiện lọc. Kết quả tìm được ít hay nhiều không làm collection biến thành resource không tồn tại. Phân biệt target giúp ta chọn status và hiểu response đúng.

Path không nhất thiết phản chiếu mọi quan hệ trong database. Path lồng nhau có thể diễn tả một quan hệ có ý nghĩa với consumer, chẳng hạn <code>/orders/o-482/items</code>. Nếu quan hệ đó không có ý nghĩa như vậy, lồng path chỉ làm lộ cấu trúc nội bộ.

Một request HTTP có một target URI, nhưng xử lý nghiệp vụ vẫn có thể tạo hoặc cập nhật resource liên quan. Target chính cho biết consumer yêu cầu tương tác với điều gì; nó không phải danh sách mọi thay đổi nội bộ. Hãy đưa resource phụ vào contract khi consumer cần định danh hoặc theo dõi chúng, như resource yêu cầu hủy trong ví dụ. Các side effect mà consumer không cần thấy có thể tiếp tục do provider quản lý.

## 3. Method là nguồn chính của semantics request

Tên endpoint không quyết định request làm gì. HTTP method là nguồn chính để xác định mục đích request và kết quả client kỳ vọng. Method chuẩn có semantics dùng chung trên các resource; từng resource có thể cho phép hoặc không cho phép một method.

| Method | Ý nghĩa cần thiết kế quanh nó | Tính chất chuẩn quan trọng |
| --- | --- | --- |
| <code>GET</code> | Lấy representation hiện tại của target | Safe và idempotent |
| <code>HEAD</code> | Như <code>GET</code>, nhưng không chuyển response content | Safe và idempotent |
| <code>POST</code> | Yêu cầu target xử lý content theo semantics riêng của resource | Không mặc định idempotent |
| <code>PUT</code> | Thay representation hiện tại của target bằng representation gửi lên; có thể tạo nếu target đã được định danh | Idempotent |
| <code>PATCH</code> | Áp dụng bộ chỉ dẫn thay đổi được mô tả trong patch document | Không mặc định safe hoặc idempotent |
| <code>DELETE</code> | Gỡ các representation hiện tại của target khỏi giao diện resource | Idempotent |
| <code>OPTIONS</code> | Hỏi các lựa chọn giao tiếp được hỗ trợ cho target | Safe và idempotent |

<code>POST</code> không chỉ có nghĩa “tạo”. Nó yêu cầu target xử lý content theo quy tắc riêng; tạo resource mới chỉ là một trường hợp thường gặp. <code>DELETE</code> cũng không quy định database phải xóa vật lý một hàng: HTTP mô tả semantics nhìn từ giao diện resource. Provider có thể giữ audit log hoặc lịch sử nội bộ, miễn hợp đồng và kết quả quan sát được là đúng.

Nếu method được nhận biết nhưng resource không hỗ trợ nó, server thường trả <code>405 Method Not Allowed</code> và liệt kê các method được phép trong header <code>Allow</code>. Endpoint tên <code>/orders/search</code> không biến <code>GET</code> thành method thay đổi trạng thái; tên đường dẫn không ghi đè semantics của method.

## 4. Safe và idempotent trả lời hai câu hỏi khác nhau

Một method **safe** có semantics về cơ bản chỉ đọc: client không yêu cầu và không kỳ vọng request làm thay đổi trạng thái resource. Server vẫn có thể ghi access log hoặc cập nhật thống kê phụ; điều đó không biến yêu cầu đọc của client thành lệnh thay đổi nghiệp vụ. RFC 9110 định nghĩa <code>GET</code>, <code>HEAD</code>, <code>OPTIONS</code> và <code>TRACE</code> là safe.

Một method **idempotent** có hiệu ứng mà client yêu cầu trên server giống nhau nếu gửi một lần hay lặp lại nhiều lần. Điều này không đòi response phải giống từng byte. Sau lần <code>DELETE</code> đầu, lần sau có thể trả <code>404</code>; hiệu ứng được yêu cầu — resource không còn representation hiện tại — vẫn có thể giống nhau. Log và lịch sử kiểm toán cũng có thể ghi từng request riêng.

<code>PUT</code>, <code>DELETE</code> và các method safe được RFC 9110 định nghĩa là idempotent. <code>POST</code> không mặc định có tính chất này, nhưng API có thể thiết kế một operation <code>POST</code> idempotent nếu contract và cách xử lý bảo đảm hiệu ứng yêu cầu không bị nhân đôi. Ngược lại, endpoint có chữ “retry” hoặc “create” trong path không tự trở nên idempotent.

Khác biệt này quan trọng khi response bị mất. Client gửi <code>POST</code> <code>/orders</code>; server có thể đã tạo đơn, nhưng kết nối đứt trước khi client đọc response. Gửi lại mù quáng có thể tạo đơn thứ hai. Client chỉ có căn cứ retry an toàn nếu biết operation idempotent hoặc contract định nghĩa cách nhận diện lần gửi trùng. Bài về idempotency và cập nhật đồng thời sẽ phân tích sâu trường hợp này.

## 5. Chọn method từ hiệu ứng nghiệp vụ, không từ hình thức URL

Sau khi biết resource và outcome cần quan sát, hãy hỏi method nào có semantics gần nhất với yêu cầu đó:

- **Tạo resource mới trong collection:** thường dùng <code>POST</code> lên collection, vì server chọn định danh hoặc xử lý representation theo quy tắc của collection.
- **Ghi representation đầy đủ vào resource đã biết:** có thể dùng <code>PUT</code> lên URI của resource. Client yêu cầu thay thế trạng thái được biểu diễn; đây không chỉ là “sửa vài trường”.
- **Thay đổi một phần:** có thể dùng <code>PATCH</code> khi content là patch document có media type và quy tắc xử lý đã xác định.
- **Đọc resource hoặc tìm collection:** dùng <code>GET</code>; dữ liệu lọc và phân trang thường nằm trong query.
- **Gỡ resource khỏi giao diện hiện tại:** dùng <code>DELETE</code> nếu đúng là hiệu ứng consumer yêu cầu và resource cho phép.
- **Xử lý một operation riêng theo semantics của target:** <code>POST</code> có thể phù hợp ngay cả khi mục tiêu không phải tạo một bản ghi đơn giản.

### Ánh xạ các operation thường gặp, rồi kiểm tra xung đột

| Operation | Resource và action | Method thường dùng | Path ví dụ |
| --- | --- | --- | --- |
| Thêm Product vào catalog | Catalog / Add | <code>POST</code> | <code>/products</code> |
| Tìm sản phẩm | Catalog / Search | <code>GET</code> | <code>/products</code> |
| Xem chi tiết Product | Product / Get | <code>GET</code> | <code>/products/{productId}</code> |
| Sửa Product | Product / Modify | <code>PUT</code> hoặc <code>PATCH</code> | <code>/products/{productId}</code> |
| Gỡ Product | Product / Remove | <code>DELETE</code> | <code>/products/{productId}</code> |

Đây là recipe để bắt đầu, không phải luật ánh xạ tên động từ. Trong ví dụ của sách, “Search for products” và “Look for similar products” ban đầu trông như hai operation. Nhưng cả hai đều là một lần Search trên Catalog và đều cần <code>GET</code>; sự trùng method giúp phát hiện rằng hai bước có thể dùng chung operation. Khi hai operation trên cùng resource đòi cùng method nhưng kết quả hoặc ý nghĩa không khớp, hãy quay lại Capabilities Canvas, kiểm tra input/outcome và hỏi người hiểu nghiệp vụ xem ta đã tách nhầm operation hay resource chưa. Mỗi method trên resource cần một ý nghĩa nhất quán.

Khi tạo một Product mới, <code>POST /products</code> thường phù hợp vì server tạo identifier rồi trả reference để client đọc Product sau đó. Nếu consumer đã có identifier duy nhất, chẳng hạn một mã ISBN được quản lý trước, <code>PUT /products/{productId}</code> có thể tạo representation tại URI đã biết. Ngược lại, nếu identifier do hệ thống sinh ngẫu nhiên, <code>POST</code> giúp tránh để client tự chọn một giá trị có thể đụng với tài nguyên khác. Không dùng <code>PUT /products</code> để thêm một Product: URI đó nhắm collection và ngụ ý thay representation của cả collection.

Ở mức recipe, sách minh họa <code>PUT</code> hoặc <code>PATCH</code> cho “Modify a product” và tạm chọn <code>PUT</code> vì ví dụ đơn giản. Khi thiết kế contract thật, phân biệt chúng theo dữ liệu gửi: <code>PUT</code> thay representation tại target, còn <code>PATCH</code> áp dụng patch document như mục 6 giải thích. Hai method chỉ có vẻ thay thế nhau khi bài tập chưa xác định chi tiết representation.

Đây là điểm bắt đầu để thiết kế, không phải phép biến đổi máy móc từ động từ sang method. “Cập nhật” có thể là thay toàn bộ representation bằng <code>PUT</code>, sửa một phần bằng <code>PATCH</code>, hoặc gọi operation <code>POST</code> có nghiệp vụ riêng. Hãy chọn theo nghĩa consumer cần, dữ liệu gửi lên, trạng thái sau xử lý và hành vi retry mà hệ thống được phép dựa vào.

## 6. Phân biệt PUT với PATCH bằng nội dung được gửi

<code>PUT</code> và <code>PATCH</code> không phải hai tên thay thế cho “update”. Với <code>PUT</code>, request content là representation dùng để thay representation hiện tại của target. Nếu server chuyển đổi nội dung hoặc áp constraint theo URI, kết quả vẫn phải phù hợp contract của resource; không mặc định mọi cột không gửi lên đều được giữ nguyên.

Với <code>PATCH</code>, request content là các chỉ dẫn để biến trạng thái hiện tại thành trạng thái mới. Client và server phải thống nhất media type cùng quy tắc của patch document. Chỉ gửi JSON có vài field chưa giải thích field bị thiếu nghĩa là giữ, xóa hay đặt về giá trị mặc định. RFC 5789 yêu cầu server áp dụng toàn bộ patch một cách nguyên tử: hoặc mọi thay đổi trực tiếp trong patch được áp dụng, hoặc không thay đổi nào trong tập đó được áp dụng.

<code>PATCH</code> không mặc định idempotent. Chỉ dẫn “tăng số lượng lên 1” nếu gửi hai lần có thể tăng hai đơn vị. Chỉ dẫn “đặt số lượng thành 3” có thể được thiết kế để lặp lại với cùng hiệu ứng. Nếu patch dựa trên phiên bản cũ của resource, điều kiện như <code>If-Match</code> và <code>ETag</code> có thể giúp từ chối áp dụng trên trạng thái đã đổi; phần này thuộc bài cập nhật đồng thời.

Trước khi chọn <code>PATCH</code>, hãy xác định patch document có nghĩa gì, xử lý xung đột ra sao và có thể retry thế nào. Nếu client muốn gửi trạng thái đầy đủ mà resource nên có, <code>PUT</code> thường diễn tả ý định rõ hơn.

## 7. Đặt mỗi đầu vào vào vị trí giúp consumer hiểu đúng

API thường nhận identifier, modifier, metadata giao thức và representation. Vị trí của dữ liệu làm rõ cách nó gắn với target:

| Vai trò của input | Câu hỏi nó trả lời | Vị trí thường dùng |
| --- | --- | --- |
| **Resource identifier** | Consumer muốn nhắm tới resource hoặc element nào? | Path; query cũng có thể định danh nhưng thường kém rõ hơn |
| **Resource representation** | Dữ liệu nào sẽ tạo hoặc thay state của resource? | Body của <code>POST</code>, <code>PUT</code> hoặc <code>PATCH</code> |
| **Resource modifier** | Điều kiện nào lọc hoặc điều chỉnh kết quả mà không đổi resource chính? | Query; dùng header nếu có một header chuẩn phù hợp |


- **Path** phù hợp với identifier cần xác định target, như <code>GET</code> <code>/orders/o-482</code>.
- **Query** phù hợp với điều kiện lọc hoặc modifier của lần đọc, như <code>GET</code> <code>/orders?status=ready&limit=20</code>. Query bắt đầu bằng <code>?</code>; nhiều tham số nối nhau bằng <code>&amp;</code>. Contract của API thường coi thứ tự tham số là không quan trọng, trừ khi nó quy định khác; giá trị được biểu diễn dưới dạng chuỗi trong URI.
- **Header** phù hợp với thông tin giao thức hoặc lựa chọn representation, như <code>Accept</code>, <code>If-Match</code> hay Authorization.
- **Request content** phù hợp với representation hoặc tập chỉ dẫn mà method cần xử lý, như thông tin tạo đơn hoặc patch document.

Không phải mọi giá trị đều nên nằm trong JSON body. Nếu mã đơn ở path, method và path cùng cho biết client nhắm tới đơn nào. Nếu limit điều chỉnh cách liệt kê, query giữ request dễ đọc như một lần đọc collection với điều kiện cụ thể. Nếu body gửi representation, <code>Content-Type</code> phải mô tả đúng định dạng của body đó.

<code>GET</code> là trường hợp cần hiểu chính xác. HTTP framing có thể mang content về mặt kỹ thuật, nhưng RFC 9110 nói content của <code>GET</code> không có semantics được định nghĩa chung; client không nên tạo body <code>GET</code> trừ khi đã có thỏa thuận trực tiếp rõ ràng, và server không nên dựa vào thỏa thuận riêng qua các intermediary. Vì vậy, hãy dùng path và query cho identifier hoặc điều kiện đọc thay vì đặt chúng vào body <code>GET</code>. Sách cũng không dùng body cho <code>DELETE</code>; RFC 9110 không định nghĩa semantics chung cho content của request <code>DELETE</code>, nên client và server không nên dựa vào một hợp đồng riêng nếu cần tương thích với intermediary.

Cùng một dữ liệu có thể đổi vai trò theo operation. <code>GET /categories/17</code> dùng mã 17 để định danh Category cần đọc, nên nó là **Resource identifier** và nằm trong path. <code>GET /products?category=17</code> vẫn đọc collection Product; Category chỉ lọc danh sách nên là **Resource modifier** trong query. Nếu API có capability riêng để lấy danh sách Product thuộc một Category, path phân cấp như <code>/categories/17/products</code> có thể hợp lý. Nhưng một màn hình riêng hay một filter mới chưa đủ để tạo operation riêng: hãy xác nhận consumer thực sự cần capability nào.

Đối với input representation, đặt nội dung tạo hoặc thay resource vào body; không chuyển nó thành path hay header chỉ để rút ngắn JSON. Header mang metadata theo semantics đã định nghĩa — như <code>Content-Type</code>, <code>Accept</code> và <code>If-Match</code> — chứ không phải chỗ chứa tùy ý dữ liệu nghiệp vụ. Query phù hợp với modifier không phân cấp như loại hoặc mô tả sản phẩm; đặt filter vào path có thể khiến nó thành điều kiện bắt buộc và tạo nhiều URI cho cùng một collection. Với field ít gặp, tra [IANA HTTP Field Name Registry](https://www.iana.org/assignments/http-fields) và tài liệu chuẩn được dẫn tới. Registry có nhiều trạng thái đăng ký khác nhau, nên hãy xác nhận trạng thái và semantics của field thay vì coi tên xuất hiện trong danh mục là quyền dùng tùy ý.

### Ví dụ chuyển tiền: đặt dữ liệu nghiệp vụ trong body

Giả sử consumer tạo một lệnh chuyển tiền mới. Một request có thể là `POST /transfers` với body chứa tài khoản nguồn, tài khoản đích và số tiền:

```http
POST /transfers HTTP/1.1
Content-Type: application/json

{"sourceAccountId":"a-17","destinationAccountId":"a-42","amount":{"value":"25.00","currency":"USD"}}
```

Ba giá trị này cùng mô tả dữ liệu để tạo Transfer, nên body gom chúng thành một input dễ hiểu. Path xác định collection Transfer mà request gửi tới; header `Content-Type` nói cách đọc body. Đưa số tiền tùy ý vào header, hoặc rải tài khoản nguồn và đích qua các vị trí không cùng quy ước, sẽ làm consumer khó biết dữ liệu nào tạo nên transfer.

Quyết định vị trí phải theo vai trò của input trong operation, không theo việc một giá trị có thể được mã hóa ở đâu. Identifier chọn target thường đi trong path, điều kiện tìm kiếm thường đi trong query, metadata giao thức đi trong header, còn representation dùng để tạo hoặc thay state đi trong body. Với `GET` và `DELETE`, đừng tự đặt body theo một giả định riêng: [RFC 9110 §9.3.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.1) và [§9.3.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.5) không định nghĩa semantics chung cho request content của hai method này.

### Dùng path cho phạm vi, query cho điều kiện lọc

Giả sử consumer cần xem các giao dịch thuộc một tài khoản trong một khoảng thời gian và một nhóm chi tiêu:

```http
GET /accounts/a-17/transactions?from=2026-10-01&to=2026-10-31&category=travel
```

Path cho biết collection giao dịch đang được xem trong phạm vi tài khoản `a-17`; query chỉ rõ những giao dịch nào cần lấy. Quan hệ cha–con trong path giúp consumer nhận ra phạm vi ngay cả khi cùng một mã giao dịch có thể xuất hiện trong nhiều ngữ cảnh. Chỉ rút path thành `/transactions` nếu định danh giao dịch thực sự duy nhất trên toàn API và operation không cần giữ phạm vi tài khoản. Ngược lại, đừng biến từng filter thành một tầng path: ngày hoặc category thường là điều kiện của lần đọc collection, không phải một resource cha mới.

## 8. Representation không phải bản sao của hàng database

Resource là khái niệm được định danh qua giao diện; **representation** là cách biểu diễn trạng thái hoặc kết quả mà message mang. Một đơn có thể được trả dưới dạng JSON cho client này và một định dạng khác cho client khác. Representation có thể chỉ chứa trường hữu ích cho use case; nó không cần phơi toàn bộ cột nội bộ.

<code>Content-Type</code> mô tả media type của content trong message. <code>Accept</code> là cách client nêu các media type mà nó muốn nhận trong response. Nếu server không có representation phù hợp với lựa chọn client yêu cầu và không muốn cung cấp dạng mặc định, <code>406 Not Acceptable</code> có thể diễn tả tình huống đó.

Header và body có vai trò khác nhau. <code>Content-Type</code> là metadata về cách đọc body; <code>Location</code> có thể định danh resource vừa tạo; status nằm trong response start line. Không nên đưa status HTTP vào JSON rồi để client đoán status thật từ body. Cũng không nên dùng header như một kho tùy ý cho dữ liệu nghiệp vụ vốn thuộc representation.

### Đặt output của operation vào header hoặc body

Hãy lấy danh sách Success và Error đã xác định khi phân tích nghiệp vụ rồi quyết định mỗi output đi đâu. Response có status để báo outcome, headers để mang metadata giao thức hoặc URI chuẩn, và body để mang representation hay thông tin chi tiết. Một mã lỗi giúp client phân loại tình huống, nhưng thường chưa giải thích đủ để người dùng biết điều gì cần sửa; phần giải thích nên nằm trong body.

| Output cần trả | Vị trí thường dùng | Ví dụ |
| --- | --- | --- |
| Kết quả thành công, lỗi hoặc việc đã được nhận xử lý | Status | <code>200 OK</code>, <code>400 Bad Request</code>, <code>202 Accepted</code> |
| URI của resource vừa tạo | Header chuẩn <code>Location</code> | <code>/products/p-81</code> |
| Representation, danh sách tìm được, danh sách rỗng hoặc chi tiết lỗi | Body | JSON mô tả resource, <code>[]</code> hoặc error information |

Headers theo chuẩn thường đã đủ cho các nhu cầu phổ biến. Hãy dùng body cho dữ liệu nghiệp vụ; chỉ thiết kế header riêng khi contract có lý do rõ và consumer thật sự cần nó. Body có thể chứa dữ liệu tùy định dạng đã thương lượng; response <code>204 No Content</code> là trường hợp thành công chủ ý không có body.

JSON không quyết định API có phải REST hay không, cũng không làm resource đồng nhất với object Go. Contract mô tả dữ liệu consumer có thể dựa vào; provider chọn cách chuyển đổi giữa representation ấy với model và storage nội bộ. Phần thiết kế field, nullable, enum và schema được mở rộng ở bài mô hình dữ liệu API và JSON Schema.

## 9. Status phải mô tả kết quả thật của operation

Status trong response cho client biết outcome của request. Trong dòng status của HTTP/1.x, mã ba chữ số đi cùng một reason phrase mô tả ngắn, như <code>404 Not Found</code>; client nên dựa vào mã để phân loại, không phân tích câu chữ của phrase. Hãy chọn status sau khi xác định server thực sự đã làm gì:

| Status | Ý nghĩa trong contract API |
| --- | --- |
| <code>200 OK</code> | Request thành công; response thường mang representation resource hoặc kết quả xử lý. |
| <code>201 Created</code> | Request đã tạo một hoặc nhiều resource. Resource chính được xác định bởi <code>Location</code>, hoặc target URI nếu không có header đó. |
| <code>202 Accepted</code> | Request đã được nhận nhưng xử lý chưa hoàn tất; status này không hứa task cuối cùng sẽ được thực hiện. |
| <code>204 No Content</code> | Request thành công và response không có content. |
| <code>400 Bad Request</code> | Server không thể hoặc không muốn xử lý vì request có vẻ sai, thiếu hoặc không hợp lệ ở mức request/đầu vào. |
| <code>404 Not Found</code> | Target không có representation hiện tại, hoặc server không muốn tiết lộ nó. |
| <code>405 Method Not Allowed</code> | Method được nhận biết nhưng resource không hỗ trợ; response phải có <code>Allow</code>. |
| <code>409 Conflict</code> | Request xung đột với trạng thái hiện tại của target; content nên giúp nhận diện xung đột. |
| <code>415 Unsupported Media Type</code> | Server từ chối content vì không hỗ trợ media type đó. |
| <code>422 Unprocessable Content</code> | Content đúng định dạng nhưng các chỉ dẫn bên trong không thể xử lý. |
| <code>5xx</code> | Server biết nó gặp lỗi hoặc không thể thực hiện method trong tình huống này. |

Mã status từ <code>100</code> đến <code>599</code> thuộc một trong năm class. Class cho biết nhóm outcome ở mức tổng quát; con số cụ thể mới diễn tả nghĩa chính xác mà API contract chọn.

Với status ít gặp, hãy tra [IANA HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes) để kiểm tra mã đã được đăng ký và nghĩa chuẩn. Nếu operation dùng method ít gặp, xem thêm [IANA HTTP Method Registry](https://www.iana.org/assignments/http-methods) cùng tài liệu chuẩn được dẫn tới. Registry giúp tránh tự đặt mã và xác nhận semantics của method; status phù hợp vẫn phải dựa trên outcome, nguyên nhân và method của operation.

| Class | Ý nghĩa chung | Ví dụ hoặc vai trò thường gặp |
| --- | --- | --- |
| <code>1xx</code> | Thông tin tạm thời; request còn tiếp diễn | Ít gặp trong operation API cơ bản |
| <code>2xx</code> | Server đã xử lý request thành công | <code>200 OK</code>, <code>201 Created</code>, <code>204 No Content</code> |
| <code>3xx</code> | Client cần chuyển hướng hoặc làm thêm bước theo giao thức | Redirect; có thể xuất hiện trong luồng dài hoặc upload |
| <code>4xx</code> | Có vấn đề ở request/consumer nên server không thể hoặc không muốn xử lý | <code>400 Bad Request</code>, <code>404 Not Found</code> |
| <code>5xx</code> | Provider gặp lỗi hoặc không thể hoàn thành request | <code>500 Internal Server Error</code> |

Các API thông thường dùng <code>2xx</code>, <code>4xx</code> và <code>5xx</code> nhiều nhất. Nếu client chưa biết một mã cụ thể, class vẫn giúp nó phân loại kết quả. Hãy chọn mã cụ thể theo outcome, nguyên nhân và semantics của method. Đừng tự đặt mã ngoài registry chuẩn chỉ để tạo cách gọi riêng: mã lạ làm client và intermediary khó diễn giải. Khi chưa cần nghĩa chuyên biệt, bắt đầu từ mã phổ biến của class và ghi rõ contract.

### Ánh xạ outcome thành status và dữ liệu trả về

Bảng dưới là recipe ban đầu cho năm operation cửa hàng; nó giúp phát hiện dữ liệu response còn thiếu. Status không tự quyết định body: cùng <code>200 OK</code>, một lần đọc có thể trả Product, còn một lần tìm không có kết quả trả danh sách rỗng.

| Operation thành công | Status thường dùng | Data trong response |
| --- | --- | --- |
| Search | <code>200 OK</code> dù có hay không có kết quả | Danh sách Product hoặc danh sách rỗng trong body |
| Read | <code>200 OK</code> | Representation của resource trong body |
| Create bằng <code>POST</code> hoặc tạo tại URI đã biết bằng <code>PUT</code> | <code>201 Created</code> | Representation vừa tạo hoặc thông tin tối thiểu để đọc lại; URI resource trong <code>Location</code> |
| Update | <code>200 OK</code> nếu trả representation đã sửa; <code>204 No Content</code> nếu không có data để trả | Resource mới trong body khi dùng <code>200</code> |
| Delete | <code>204 No Content</code> nếu chỉ xác nhận đã xóa; <code>200 OK</code> nếu trả thông tin trạng thái | Không có body với <code>204</code>; data trạng thái với <code>200</code> |
| Error | <code>4xx</code> hoặc <code>5xx</code> theo nguyên nhân | Error information trong body |

Đừng trả <code>404</code> chỉ vì collection không có phần tử phù hợp. <code>GET</code> <code>/orders?status=ready&limit=20</code> có thể trả <code>200 OK</code> cùng representation rỗng []: collection tồn tại, chỉ là lần tìm này không khớp đơn nào. <code>404</code> phù hợp hơn khi target cụ thể <code>/orders/o-482</code> không có representation hiện tại hoặc bị che giấu.

<code>202</code> không có nghĩa “đã hoàn tất thành công”. Nó chỉ xác nhận request đã được nhận để xử lý và công việc chưa xong; quyết định sau đó vẫn có thể từ chối. Nếu cần theo dõi, response nên cho biết trạng thái hiện tại hoặc nơi kiểm tra tiếp. Ngược lại, <code>201</code> nói resource mới đã được tạo; nó không tự chứng minh một bước nghiệp vụ khác đã hoàn tất nếu resource vừa tạo chỉ là yêu cầu.

### Response tạo transfer phải giúp consumer dùng ngay kết quả

Nếu operation tạo một transfer resource mới, response có thể dùng `201 Created`, đặt URI của transfer trong `Location`, rồi trả representation đủ để ứng dụng hiển thị hoặc tiếp tục luồng làm việc — chẳng hạn mã giao dịch, tài khoản nguồn/đích, số tiền kèm tiền tệ và trạng thái hiện tại. Chỉ trả một ID rồi bắt client gọi thêm endpoint cho các trường nó cần ngay sẽ tạo thêm round trip không cần thiết. “Đủ” ở đây vẫn có giới hạn: chỉ trả dữ liệu liên quan đến transfer và quyền của caller, không gửi kèm mọi thông tin của chủ tài khoản.

Nếu transfer mới chỉ được nhận để xử lý và kết quả nghiệp vụ chưa có, hãy biểu diễn một trạng thái đang chờ bằng `202 Accepted` cùng cách để kiểm tra tiến độ; đừng dùng `201` để ngụ ý rằng tiền đã chuyển xong. Cách chọn status phụ thuộc outcome thật của operation và resource nào vừa được tạo.

## 10. Lần theo luồng tạo, đọc và yêu cầu hủy đơn

Giả sử cửa hàng định danh đơn bằng mã do server tạo. Client muốn tạo đơn mới, đọc trạng thái hiện tại, rồi gửi yêu cầu hủy. Mỗi request là một message riêng; response của bước trước cung cấp dữ liệu cho bước kế tiếp.

### Tạo đơn

```http
POST /orders HTTP/1.1
Content-Type: application/json
Accept: application/json

{"customerId":"c-17","items":[{"sku":"book-42","quantity":2}]}
```

Collection <code>/orders</code> nhận representation để xử lý việc tạo đơn. Server kiểm tra dữ liệu và quy tắc nghiệp vụ. Nếu resource đơn mới được tạo, response có thể là:

```http
HTTP/1.1 201 Created
Location: /orders/o-482
Content-Type: application/json

{"id":"o-482","customerId":"c-17","status":"awaiting_payment"}
```

<code>201</code> cho biết có resource mới. <code>Location</code> chỉ định danh đơn; body trả representation hữu ích cho client. RFC 9110 khuyến nghị response <code>201</code> có <code>Location</code> và representation mô tả kết quả khi <code>POST</code> tạo resource; nếu thiếu <code>Location</code> thì target URI vẫn có thể xác định resource chính.

Khi đối chiếu ví dụ MyFiles ở Chương 5 của *Designing Web APIs*, hãy để ý một chỗ bảng tự mâu thuẫn: Bảng 5-4 ghi <code>200 Created</code> cho thao tác tạo, còn Bảng 5-5 ghi <code>201 Created</code>. Theo RFC 9110, <code>200</code> là OK; <code>201</code> biểu thị một hay nhiều resource mới được tạo. Cùng ví dụ đó gọi <code>202 Accepted</code> “updated successfully”, nhưng <code>202</code> chỉ xác nhận request đã được nhận để xử lý, chưa nói việc cập nhật hoàn tất. Khi side effect đã xong, hãy chọn status phản ánh kết quả hoàn thành; dùng <code>202</code> khi xử lý vẫn đang chờ.

### Đọc trạng thái

```http
GET /orders/o-482 HTTP/1.1
Accept: application/json
```

Nếu đơn có representation hiện tại:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"id":"o-482","status":"awaiting_payment","total":480000}
```

<code>GET</code> nhắm đúng đơn qua path. Body là representation được chọn cho request này, không nhất thiết là bản dump của hàng database. Nếu đơn không tồn tại hoặc server không tiết lộ nó, response có thể là <code>404</code>.

### Gửi yêu cầu hủy

Trong giả định của bài, cửa hàng giữ đơn để xem lịch sử và việc hủy có vòng đời riêng. Ta mô hình yêu cầu hủy thành một resource có thể theo dõi:

```http
POST /orders/o-482/cancellations HTTP/1.1
Content-Type: application/json
Accept: application/json

{"reason":"changed_mind"}
```

Nếu server tạo resource yêu cầu hủy:

```http
HTTP/1.1 201 Created
Location: /orders/o-482/cancellations/c-91
Content-Type: application/json

{"id":"c-91","orderId":"o-482","status":"pending"}
```

Response nói resource yêu cầu hủy đã được tạo. Nó chưa nói đơn đã hủy xong: status đang là pending. Client có thể đọc resource yêu cầu hủy hoặc đọc đơn lại để biết outcome cuối cùng. Nếu nghiệp vụ quyết định hủy ngay, resource mới có thể biểu diễn kết quả đã hoàn tất; nếu công việc còn chờ, trạng thái của resource phải nói đúng điều đó.
## 11. Đổi điều kiện để phân biệt lỗi, xung đột và công việc đang chờ

Giả sử đơn đã được bàn giao cho hãng vận chuyển. Request hủy có target đúng và JSON hợp lệ, nhưng quy tắc hiện tại không cho phép hủy. Đây không phải lỗi cú pháp; request xung đột với trạng thái hiện tại của resource. API có thể trả <code>409 Conflict</code> cùng representation giải thích đơn đã chuyển sang giao hàng. Nếu chưa tạo resource yêu cầu hủy, response không nên giả vờ rằng resource ấy tồn tại.

Nếu request content là JSON sai cú pháp, <code>400 Bad Request</code> có thể phù hợp. Nếu JSON hợp lệ nhưng vi phạm quy tắc nghiệp vụ gắn với dữ liệu gửi lên, API có thể dùng <code>422 Unprocessable Content</code>, tùy contract. Nếu đơn đích không tồn tại hoặc không được tiết lộ, có thể trả <code>404</code>. Status cần mô tả nhánh lỗi cụ thể thay vì dùng một mã cho mọi trường hợp.

Một lựa chọn khác là xử lý yêu cầu hủy bất đồng bộ. Nếu server nhận request nhưng chưa hoàn tất xử lý, <code>202 Accepted</code> nói đúng phần đã biết: request được nhận, kết quả cuối chưa có, và nó có thể không bao giờ được thực hiện. Response nên đưa trạng thái hiện tại hoặc nơi theo dõi. Nếu server thực sự tạo một resource theo dõi việc hủy ngay trong response, <code>201 Created</code> có thể diễn tả việc tạo resource đó. Hai status trả lời hai câu hỏi khác nhau: “resource nào đã được tạo?” và “công việc đã hoàn tất chưa?”.

Nếu client gửi yêu cầu hủy mà response bị mất, client không biết server chưa nhận request, đã tạo resource yêu cầu hủy hay đã xử lý xong. Vì <code>POST</code> không mặc định idempotent, retry có thể tạo nhiều yêu cầu nếu contract không có cách chống trùng. Đừng suy ra retry an toàn từ tên endpoint; cần xác định semantics và cơ chế nhận diện request trùng trong bài idempotency.

### Dùng bảng output để tìm lỗi bị bỏ sót

Việc gắn status vào từng outcome thường làm lộ những lỗi chưa được ghi trong lúc phân tích nhu cầu. Hãy lần từ input và target của từng operation để kiểm tra ít nhất ba nhánh:

| Điều cần kiểm tra | Lỗi thường phải mô tả | Vì sao |
| --- | --- | --- |
| Query hoặc body được yêu cầu nhưng thiếu hay không hợp lệ | <code>400 Bad Request</code> | Consumer có thể sửa dữ liệu hoặc request |
| Path chứa identifier nhưng target không có representation hiện tại | <code>404 Not Found</code> | Request nhắm tới resource không tồn tại hoặc không được tiết lộ |
| Lỗi implementation hay hạ tầng bất ngờ | <code>500 Internal Server Error</code> | Provider không thể hoàn thành request dù consumer không sửa được input |

Đây là điểm bắt đầu để tìm lỗi, không phải danh sách cuối cùng. Hãy bổ sung các nhánh nghiệp vụ như conflict, quyền truy cập, media type không hỗ trợ hoặc xử lý đang chờ khi chúng có ý nghĩa với contract. Đặt nguyên nhân và outcome trong body để client biết nên sửa request, thử lại sau, hay báo lỗi cho người vận hành.

## 12. Không phải operation nghiệp vụ nào cũng là CRUD

Từ “hủy” không buộc phải dùng <code>DELETE</code>. <code>DELETE</code> <code>/orders/o-482</code> có nghĩa provider gỡ representation hiện tại của target theo contract; nó không tự biểu đạt quy trình có lý do, trạng thái xử lý và lịch sử. Nếu consumer cần theo dõi yêu cầu hủy, resource cancellations có ý nghĩa riêng. Nếu hủy chỉ đổi trạng thái đơn và không có khái niệm nghiệp vụ độc lập, <code>PATCH</code> với patch format rõ ràng có thể hợp lý. Nếu target được định nghĩa để xử lý một lệnh nghiệp vụ, <code>POST</code> cũng có thể phù hợp.

Ba hướng thường dùng cho operation không vừa CRUD:

1. **Tạo resource cho hành động hoặc yêu cầu.** <code>POST</code> <code>/orders/o-482/cancellations</code> có thể tạo yêu cầu hủy có mã và vòng đời.
2. **Dùng khái niệm nghiệp vụ có vòng đời riêng.** Ví dụ, một cancellation record mà nhân viên có thể xem, xử lý hoặc từ chối.
3. **Tập trung vào kết quả.** Nếu mục tiêu là tạo resource mới, hãy biểu diễn resource đó thay vì mô phỏng chuỗi bước nội bộ.

“Check out cart” cho thấy vì sao không thể tự động đổi mọi động từ nghiệp vụ thành một trong năm recipe CRUD. Ta phải xác định target nào có ý nghĩa với consumer: một action resource để bắt đầu xử lý, một khái niệm nghiệp vụ được đặt tên từ hành động, hay resource kết quả được tạo ra. Từ đó mới chọn method và path; từ “checkout” một mình chưa quyết định được contract.

### Ba cách biểu diễn cùng một “do” operation

**Dùng action resource.** Method <code>POST</code> nói server xử lý request theo ý nghĩa của resource; vì thế có thể đặt hành động ở path như <code>POST /do</code> hoặc <code>POST /carts/{cartId}/check-out</code>. Body có thể chứa input để thực hiện hành động; response body có thể chứa kết quả. Nếu check-out tạo Order, response có thể là <code>201 Created</code>, body mang thông tin đơn và <code>Location: /orders/123456</code>. Nếu action là phép tính tạm thời như <code>POST /sum</code>, request gửi hai số trong body và response <code>200 OK</code> mang tổng; không phải action nào cũng cần tạo resource lâu dài.

**Đổi động từ thành khái niệm nghiệp vụ.** “Check out” có thể thành resource **Checkout** với collection <code>/checkouts</code>; request tạo một checkout, rồi consumer có thể đọc trạng thái hoặc tìm các checkout. Đổi động từ thành danh từ thường cần thêm hậu tố như <code>-ing</code>, <code>-ance</code>, <code>-ence</code>, <code>-ment</code>, <code>-tion</code> hoặc <code>-sion</code> — ví dụ “do” thành “doings”, “execute” thành “executions”. Cách này hữu ích khi quá trình kéo dài hoặc có vòng đời cần theo dõi.

**Tập trung vào resource kết quả.** Nếu điều quan trọng với consumer là đơn vừa được tạo, có thể biểu diễn thẳng resource **Order** bằng <code>POST /orders</code> và trả representation của Order cùng URI trong <code>Location</code>. Không cần bắt consumer hiểu từng bước check-out nội bộ nếu contract chỉ cần tạo đơn.

Cả ba cách đều có thể phù hợp; hãy chọn theo thứ consumer cần nhận diện và theo dõi. Sách thường ưu tiên khái niệm nghiệp vụ hoặc kết quả hơn action resource vì chúng mở ra cách đọc, cập nhật và mở rộng contract rõ hơn. Action resource vẫn là lựa chọn hợp lệ khi chính hành động là target phù hợp.

Ba ví dụ GitHub trong *Designing Web APIs* làm rõ cách chọn. Để archive repository, request dùng <code>PATCH /repos/saurabhsahni/Hacks</code> với nội dung <code>{"archived": true}</code>: archive là trạng thái của repository. Để khóa một issue, ví dụ dùng <code>PUT /repos/:owner/:repo/issues/:number/Lock</code>, coi thao tác khóa như một hành động gắn với issue. Còn tìm mã nguồn được biểu diễn bằng <code>GET /search/code?q=:query</code>, vì client đang yêu cầu một kết quả đọc có điều kiện tìm kiếm. Đây là các ví dụ GitHub theo thời điểm sách xuất bản năm 2018; điều cần học là contract diễn tả state, action hay query nào, không phải sao chép URL cũ.

Đây là lựa chọn thiết kế, không phải luật buộc mọi API dùng danh từ trong path. Câu hỏi quyết định là consumer cần thao tác gì, target đại diện điều gì, kết quả nào tồn tại sau request, và method nào có semantics để các bên cùng dựa vào.

### Bài tập 9.3: đừng giấu hành động đặt lại lịch trong một lần cập nhật chung

Lời giải ở Appendix 18 chỉ ra một khác biệt quan trọng: đổi một field của event trông như cập nhật dữ liệu, nhưng đổi ngày tổ chức thực chất là **đặt lại lịch**. Nếu consumer cần yêu cầu và theo dõi hành động đó, một operation được gọi rõ là reschedule diễn tả mục đích tốt hơn `PATCH /events/{eventId}` với field `date` làm lộ ý nghĩa ngầm. Ngược lại, nếu người dùng chỉ sửa ngày như một field trong bản nháp và không có quy trình nghiệp vụ riêng, `PATCH` vẫn có thể phù hợp. Hãy chọn theo ý nghĩa và vòng đời của hành động; không phải cứ đổi ngày là phải tạo endpoint mới.

## 13. HTTP API, REST và các paradigm khác

HTTP là giao thức có semantics riêng. REST là phong cách kiến trúc rộng hơn; API dùng JSON, path là danh từ và method quen thuộc chưa tự động đáp ứng đầy đủ REST.

REST gồm các constraint sau; mỗi constraint đổi cách client và server phối hợp:

| Constraint | Ý nghĩa trong giao tiếp | Đánh đổi cần nhìn thấy |
| --- | --- | --- |
| Client–server | Tách giao diện và trải nghiệm của client khỏi phần lưu trữ, nghiệp vụ và quản lý resource của server. | Hai phía có thể phát triển độc lập hơn, nhưng phải thống nhất hợp đồng rõ. |
| Statelessness | Mỗi request mang đủ ngữ cảnh để server hiểu request đó; server không cần nhớ chuỗi request trước của client để xử lý request hiện tại. Trạng thái nghiệp vụ của resource vẫn có thể được lưu trên server. | Mở rộng và phục hồi request dễ dự đoán hơn, nhưng client thường phải gửi lại metadata cần thiết ở từng request. |
| Cache | Response nói rõ khi nào representation có thể được lưu và dùng lại. | Có thể giảm request và độ trễ; nếu quy tắc cache sai hoặc thiếu, client có thể thấy dữ liệu cũ. |
| Uniform interface | Client thao tác resource qua một bộ semantics nhất quán thay vì học một giao thức riêng cho từng endpoint. | Intermediary có thể hiểu method và metadata chung; một số domain action cần biểu diễn cẩn thận hơn. |
| Layered system | Client có thể đi qua proxy, gateway hoặc lớp trung gian mà không cần biết cấu trúc phía sau. | Tạo chỗ cho bảo mật, cache và điều phối; thêm hop có thể tăng độ trễ và làm khó quan sát đường đi. |
| Code-on-demand (tùy chọn) | Server có thể gửi code thực thi để mở rộng khả năng của client. | Có thể giảm phần client phải cài sẵn, nhưng thêm vấn đề tin cậy và thực thi; nhiều API không dùng constraint tùy chọn này. |

Uniform interface có bốn ý liên quan. URI định danh resource; representation cho phép client yêu cầu thay đổi resource mà không cần biết cách lưu bên trong; message tự mô tả nhờ method, status, header và media type; hypermedia đưa các liên kết hoặc lựa chọn tiếp theo để client điều khiển trạng thái ứng dụng thay vì tự đoán mọi URL. Một API dùng HTTP với JSON và danh từ trong path chưa chắc đã đáp ứng đủ các ý này.

API dùng HTTP semantics nhất quán có thể tận dụng giao diện chung. Nhưng nếu tuyên bố strict REST, cần xét các constraint kiến trúc chứ không chỉ nhìn shape của URL. Trong thực tế, một thiết kế có thể chọn phong cách khác nếu nó phục vụ consumer rõ hơn; khi đó đừng gọi nhầm tên của phong cách.

### REST không được quyết định bằng tranh luận về tên path

Sách chỉ ra hai cuộc tranh luận dễ đi vào ngõ cụt: action resource như <code>POST /do</code> có “RESTful” không, và collection phải dùng danh từ số nhiều hay số ít. HTTP không giới hạn resource phải là vật thể; resource có thể là khái niệm nghiệp vụ, quy trình hoặc hành động. Vì thế, action resource không tự động sai REST. Tương tự, số ít hay số nhiều là quy ước đặt tên, không phải một architectural constraint. Hãy đánh giá semantics của method, representation, message và các constraint hệ thống; đừng kết luận RESTfulness chỉ từ một URL.

REST hướng tới hệ thống phân tán hiệu quả, mở rộng được, đáng tin cậy, đơn giản, portable và có thể thay đổi. Các constraint giúp đạt những phẩm chất đó, nhưng cần xét đánh đổi của bối cảnh thật thay vì áp dụng một nhãn để thắng tranh luận.

| Paradigm | Cách consumer diễn đạt request | Điểm cần cân nhắc |
| --- | --- | --- |
| REST qua HTTP | Định danh resource rồi dùng method và representation chung | Hợp với resource và thao tác có semantics rõ |
| RPC | Gọi operation có tên cùng đối số | Hữu ích khi API xoay quanh hành động; cần quy ước rõ từng operation |
| GraphQL | Gửi query hoặc mutation và chọn shape dữ liệu | Linh hoạt cho client nhưng làm phân tích, giới hạn và tối ưu query phức tạp hơn |
| Event-driven | Nhận hoặc phát event qua webhook, WebSocket hay streaming | Hợp với cập nhật chủ động hoặc kết nối dài; phát sinh vấn đề delivery và vòng đời kết nối |

Các paradigm có thể cùng tồn tại nếu mỗi kiểu phục vụ một nhu cầu rõ. Bài này tập trung vào ánh xạ operation request–response sang HTTP; bài về REST, RPC, GraphQL và WebSocket sẽ so sánh kỹ hơn.

## 14. Tự kiểm tra: nên biểu diễn operation nghiệp vụ thế nào?

**Câu hỏi:** Cửa hàng cho khách hủy một đơn đã tạo. Đơn vẫn phải được tra cứu để xem lịch sử; yêu cầu hủy có thể cần nhân viên xác nhận. Nên dùng <code>DELETE</code> <code>/orders/{id}</code> hay operation khác?

**Cách suy luận:** Đơn vẫn là resource consumer cần đọc, nên biểu diễn “hủy” bằng cách gỡ representation hiện tại dễ sai mục tiêu. Yêu cầu có thể chưa hoàn tất và cần trạng thái riêng. Nếu domain xem yêu cầu hủy là khái niệm có mã và vòng đời, <code>POST</code> <code>/orders/{id}/cancellations</code> có thể tạo resource đó. <code>201</code> phù hợp khi resource đã được tạo; body cần nói đang chờ hay đã hoàn tất. Nếu server chỉ nhận việc để xử lý sau mà chưa tạo resource theo dõi, <code>202</code> có thể phù hợp, kèm trạng thái hoặc nơi theo dõi. Nếu đơn đã giao và trạng thái hiện tại cản trở việc hủy, <code>409</code> mô tả xung đột.

**Kết luận:** Chọn operation từ ý nghĩa và vòng đời consumer cần, sau đó kiểm tra method, target, input, status và representation có cùng kể một câu chuyện hay không. Dùng <code>DELETE</code> khi semantics được yêu cầu thật sự là gỡ resource khỏi giao diện hiện tại; không dùng nó chỉ vì từ đời thường là “xóa” hay “hủy”.

## 15. Quan sát operation từ góc REST trước khi chọn cách biểu diễn HTTP

### Giữ việc tìm capability tách khỏi việc thiết kế giao diện

Luồng thiết kế có nhiều lớp nối tiếp nhau. Ta bắt đầu bằng nhu cầu, tìm capability và operation bằng ngôn ngữ tự nhiên, rồi mới thiết kế programming interface — ở đây sách giả định REST API. Sau đó mới mô tả giao diện, làm giàu artifact thiết kế và chuyển sang phát triển, kiểm thử, triển khai, vận hành. Các lớp chất lượng như giải quyết đúng việc, dễ dùng và tương tác được, đáp ứng constraint bảo mật/hiệu năng/hiệu quả/tương thích ngược/khả năng mở rộng, cùng quy trình thiết kế có lý do vẫn phải được xem xét xuyên suốt.

Tách hai việc này giúp cuộc trao đổi với người hiểu nghiệp vụ không bị kéo sang <code>GET</code>, URL hay JSON quá sớm. Subject-matter expert giúp xác định khái niệm nghiệp vụ và dữ liệu có ý nghĩa; họ không cần quyết định trước một API action phải ánh xạ thành method HTTP nào. Khi capability đã rõ, ta mới quan sát nó từ góc REST để tìm resource, relation, action, input và outcome; rồi mới biểu diễn operation bằng method, path, status và data location. Sau bước đó mới tinh chỉnh tên, kiểu và cách tổ chức dữ liệu.

Ví dụ thư viện cho thấy vì sao thứ tự này quan trọng. Nếu bắt đầu từ CRUD, ta có thể nhanh chóng đặt <code>GET /books</code> để tìm sách và <code>GET /books/{bookId}</code> để đọc một cuốn. Nhưng <code>DELETE /books/{bookId}</code> có thật sự diễn tả đúng việc xóa sách khỏi danh mục không? Nó có xóa bản sách vật lý, xử lý khoản mượn đang mở và cập nhật người mượn không? “Cho mượn sách” là một hành động nghiệp vụ; nó không tự động trở thành thao tác CRUD trên resource <code>Book</code>. Hãy hỏi thư viện muốn consumer hoàn thành việc gì trước khi chọn resource và cách biểu diễn bằng HTTP.

### HTTP cho các ứng dụng khác công nghệ cùng trao đổi

HTTP là giao thức request–response đồng bộ: client gửi request đến server, server trả response cho request đó. Method chuẩn như <code>GET</code> và <code>POST</code> cho hai phía một bộ từ vựng chung; request còn có target chỉ resource, status báo kết quả và content mang representation khi cần.

Trình duyệt và lệnh <code>curl</code> có thể cùng gửi <code>GET /blog</code> đến một web server. Trình duyệt phân tích HTML rồi tải thêm JavaScript, CSS hoặc ảnh mà trang tham chiếu; <code>curl</code> chỉ in phần HTML nhận được. Tương tự, ứng dụng di động, terminal, ứng dụng viết bằng Go hay script Python đều có thể gửi <code>GET /products</code> đến REST API. Server không cần dùng cùng ngôn ngữ hay công nghệ với client; server có thể trả dữ liệu có cấu trúc thay cho HTML mà không đổi bản chất trao đổi HTTP. JSON chỉ là một lựa chọn representation; chương về format sẽ xét JSON, XML và CSV.

### REST cần tôn trọng semantics của HTTP

Trong phạm vi ví dụ của sách, REST API là web API dùng HTTP rộng rãi và tôn trọng semantics của nó. Chỉ dùng HTTP làm đường truyền chưa đủ để một API vận hành như REST.

So sánh hai cách xóa sản phẩm không tồn tại. Contract tôn trọng HTTP có thể gửi <code>DELETE /products/123</code> và trả <code>404 Not Found</code> vì target không có representation hiện tại. Một API chỉ “trông giống REST” có thể gửi <code>GET /deleteProduct/123</code>, thực hiện thay đổi qua method đọc, rồi trả <code>200 OK</code> cùng body <code>{"error":"Not found"}</code>. Client trung gian nhìn thấy method đọc và status thành công dù operation đã cố thay đổi dữ liệu và thất bại. Method cùng status phải kể đúng outcome để client, cache và intermediary có thể dựa vào contract chung.

Một API có thể chọn cách tương tác khác nếu bối cảnh consumer yêu cầu, nhưng khi đó cần gọi đúng phong cách và hiểu phần interoperability phải tự thỏa thuận. Trong hệ sinh thái HTTP, bám semantics chuẩn thường giúp API dễ dùng và tương thích với công cụ hơn.

### Dùng Capabilities Canvas để tìm resource, relation và action

Hãy lấy kết quả từ bài trước làm đầu vào thay vì bắt đầu bằng tên URL. Trong ví dụ cửa hàng trực tuyến, hai use case là khách mua sản phẩm và quản trị viên bổ sung catalog. Khi xoay Capabilities Canvas để nhóm theo operation, các bước như tìm sản phẩm có thể xuất hiện trong cả hai use case; so sánh input, kết quả và lỗi giúp ta nhận ra phần nào là operation dùng chung, phần nào là khả năng quản trị riêng.

| Operation nghiệp vụ | Resource hoặc khái niệm liên quan | Action | Input cần truy vết | Outcome cần ghi lại |
| --- | --- | --- | --- | --- |
| Tìm sản phẩm | Catalog | Search | Bộ lọc hoặc đặc tính cần tìm | Sản phẩm phù hợp, hoặc không có kết quả |
| Xem chi tiết sản phẩm | Product | Get details | Sản phẩm người dùng chọn | Thông tin sản phẩm, hoặc sản phẩm không tồn tại |
| Thêm sản phẩm vào catalog | Product và Catalog | Add | Sản phẩm, catalog đích | Sản phẩm có trong catalog, hoặc bị từ chối |
| Sửa sản phẩm | Product | Modify | Sản phẩm đã chọn và thông tin thay đổi | Sản phẩm được cập nhật, hoặc không tồn tại |
| Gỡ sản phẩm khỏi catalog | Product trong Catalog | Remove | Sản phẩm đã chọn | Sản phẩm được gỡ, hoặc không tồn tại |

Từ các operation, ta nhận ra Catalog và Product là khái niệm cần biểu diễn; relation là một catalog chứa nhiều product. “Search”, “get details”, “add”, “modify” và “remove” mô tả action theo nhu cầu đã tìm thấy, nhưng chưa quyết định method hay path. Bảng cũng giữ input và kết quả lỗi cạnh operation để ta không nhầm “không tìm thấy sản phẩm” với “không tồn tại resource catalog”.

Một spreadsheet pivot table có thể xoay bảng Canvas để đặt <code>OPERATION</code> trước các cột input, success, failure, step, use case và user. Có thể lọc theo operation để đối chiếu các bước tương tự, nhưng vẫn giữ thứ tự bước trong từng use case; sắp xếp tùy tiện có thể làm mất trình tự nghiệp vụ. Trong pivot table này, tắt các tùy chọn tổng hợp vì ta đang nhóm các mô tả, không cộng số liệu. Sau khi xác định tên operation duy nhất, có thể chuyển kết quả sang bảng Operations và bảng Resources để tiếp tục thiết kế. Việc chọn method, path và hình dạng dữ liệu là bước kế tiếp, không phải kết quả tự động của thao tác pivot.

## 16. Từ operation nhận ra resource, action, input và output

### Resource là khái niệm nghiệp vụ, không phải bảng hay class

Trong HTTP, resource có thể là bất kỳ thứ gì được định danh và biểu diễn, chẳng hạn trang <code>/blog</code> hay một ảnh. Khi quan sát REST API, ta tìm một khái niệm nghiệp vụ có ý nghĩa với API và subject-matter expert: thường là danh từ hoặc cụm danh từ miền nghiệp vụ, có thể được gọi tên độc lập và được thao tác. Trong cửa hàng, **Product** là resource; tên sản phẩm thường là thuộc tính của nó. Giá cũng có thể được xem như resource riêng nếu cần theo dõi vòng đời hoặc lịch sử giá.

Mô hình resource và method có thể gợi nhớ lập trình hướng đối tượng: resource giống object hoặc class, còn HTTP method giống method tác động lên nó. Đây chỉ là phép so sánh để dễ hình dung. Một class có thể có tập method riêng do người viết tự đặt; HTTP dựa vào các method chuẩn có semantics dùng chung như <code>GET</code> và <code>POST</code>. Từng resource chọn những method phù hợp, nhưng client vẫn có thể hiểu chúng bằng cùng một bộ quy ước.

Đừng suy ra resource từ sơ đồ code hay database. Resource không đồng nghĩa với class Go hoặc hàng trong bảng; mô hình vật lý có thể đổi mà khái niệm consumer dùng vẫn ổn định. Một operation thường thao tác một resource, nhưng nhiều operation có thể cùng thao tác Product: lấy chi tiết, sửa và gỡ đều liên quan tới Product.

### Dùng mô tả, input và outcome để tìm resource

Bắt đầu bằng danh từ chính mà động từ của operation tác động tới, rồi kiểm tra bằng input, success và failure. “Get product details” và “Modify a product” đều hướng tới **Product**: thông tin trả về, sản phẩm được chọn hoặc thông tin sửa đều xoay quanh nó. Nếu vẫn phân vân, thử viết lại operation ngắn hoặc dài hơn để lộ đối tượng thật.

“Add a product to the catalog” có thể làm ta nghĩ operation thao tác Product, nhưng câu ngắn hơn “Add to the catalog” làm **Catalog** nổi bật là nơi nhận sản phẩm. Ngược lại, “Remove a product from the catalog” có thể rút thành “Remove a product”; input và kết quả đều nói về **Product**, nên Product là resource. Với “Search for products”, có thể mở rộng thành “Search for products matching filters in the catalog”, rồi rút thành “Search in the catalog”: resource được tìm là **Catalog**.

Việc viết lại là cách kiểm tra giả thuyết, không phải luật đặt tên. Nếu đó là “catalog của một merchant”, có thể resource thật là catalog thuộc merchant ấy; rút thành catalog chung sẽ làm mất cấp quan hệ. Dùng hiểu biết nghiệp vụ để xác nhận. Catalog có thể chứa nhiều Product, còn Product thuộc về một Catalog. Một số resource không cần quan hệ nào; không nên tạo relation chỉ để mọi dòng trong bảng đều có đủ hai phía.

### Ghi action bằng động từ trước khi ánh xạ sang HTTP

Khi đã xác định resource, lấy động từ chính trong mô tả operation làm action: **Add** tác động lên Catalog; **Search** tác động lên Catalog; **Get**, **Modify** và **Remove** tác động lên Product. Đây là động từ nghiệp vụ mô tả điều consumer cần làm.

Đừng thay các động từ đó bằng CRUD hoặc HTTP method quá sớm. “Add” chưa tự nói có phải <code>POST</code> hay không; “Remove” chưa tự nói có phải <code>DELETE</code> hay không. Trước hết cần biết action, resource, input và outcome. Việc ánh xạ sang method chuẩn là bước sau và cần kiểm tra semantics của method.

### Gộp input của các bước dùng chung operation

Trong hai bước “Check a product detailed info” và “Verify if product is different”, consumer có thể gửi “Selected product” ở bước trước hoặc bước sau có “Found product” từ thao tác tìm kiếm. Đây là hai cách gọi cùng một dữ liệu: một **Product reference**. Ta gộp chúng thành input duy nhất theo ngôn ngữ không phụ thuộc use case. “Modify a product” cần Product reference và thông tin đã sửa; “Remove a product” cần Product reference.

Resource mà action đang thao tác thường không lặp lại trong danh sách action input. Với “Add a product to the catalog”, Product là dữ liệu được thêm, còn Catalog là resource đích mà API đã biết trong tình huống chỉ có một catalog; vì thế không cần gửi lại catalog như một input riêng. Nếu hệ thống có nhiều catalog, input có thể cần thêm Catalog reference. Đó là dấu hiệu nên hỏi SME về một use case mới như “Manage catalogs”, chứ không nên mặc định mọi API đều có hoặc không có input ấy.

Tương tự, “Search for products” có thể xuất hiện với input “filters” ở luồng mua hàng và “characteristics” ở luồng bổ sung catalog. Sau khi hỏi SME, ta có thể gộp chúng thành **Filters**: tiêu chí lọc giúp tìm sản phẩm. Nếu hai tên chưa chắc cùng nghĩa, giữ riêng rồi đánh giá lại khi thiết kế data model. Các chi tiết như phân trang hay cấu trúc từng field có thể tinh chỉnh sau; ở bước này cần không làm mất input quan trọng.

### Gộp output theo operation và phân loại thành công hoặc lỗi

Mỗi operation cần một danh sách output chung cho mọi bước dùng nó. Với mỗi output, ghi mô tả, loại **Success** hay **Error**, và data nếu có. Hai bước “Check a product detailed info” và “Verify if product is different” cùng dùng “Get product details”; ta có thể gộp kết quả thành **Product information** khi thành công, kèm data Product, và **Product not found** khi lỗi, không có data. Cách này tạo contract theo operation thay vì theo tên từng use case.

Các operation quản trị cũng theo cùng cách: **Add** có thể thành công với “Product added to the catalog” hoặc lỗi “Wrong product information”; **Modify** có thể trả “Product modified” hoặc “Product not found”; **Remove** có thể trả “Product removed” hoặc “Product not found”. Một bước riêng dùng operation thường không cần gộp nhiều kết quả, nhưng vẫn nên ghi rõ outcome và loại của nó.

Hãy kiểm tra các output có cùng bản chất. Một danh sách chứa những khái niệm không đồng nhất như Books và Toothbrushes có thể cho thấy ta đang gom nhầm nhiều resource; ngược lại, thông tin Product kèm tóm tắt provider có thể là một representation hợp lý nếu consumer cần cả hai. Đừng ép các khái niệm không liên quan vào cùng một output chỉ để bảng ngắn hơn. Tuy vậy, một operation đôi khi cố ý tổng hợp nhiều loại dữ liệu thành một khái niệm hữu ích cho consumer — như dashboard — nên cần xét ý nghĩa của kết quả thay vì áp dụng máy móc quy tắc “một loại dữ liệu mỗi response”.

### Giữ cách phân loại output ổn định giữa các use case

Khi cùng một operation xuất hiện ở nhiều luồng, success hay error phải mô tả kết quả của chính operation đó, không đổi theo việc use case kế tiếp có thuận lợi hay không. Ví dụ, **Search products** tìm kiếm thành công nhưng không có sản phẩm phù hợp vẫn là một lần tìm kiếm thành công. Có thể ghi output **No products matching filters** là **Success**, không kèm dữ liệu sản phẩm. Trong luồng mua hàng, consumer hiểu rằng hiện không thể mua món hàng đó; trong luồng bổ sung catalog, cùng kết quả rỗng có thể cho biết sản phẩm chưa tồn tại để người quản trị thêm vào. “Không tìm thấy kết quả” không đồng nghĩa với “operation tìm kiếm thất bại” hay “resource Catalog không tồn tại”.

Tương tự, **Get product details** có thể trả thông tin một Product đang hết hàng. Operation vẫn thành công vì đã tìm được và trả thông tin Product; số lượng tồn kho nằm trong dữ liệu được trả. Luồng mua hàng có thể dừng vì không thể mua ngay, còn người quản trị vẫn nhận được thông tin cần kiểm tra. Kết quả nghiệp vụ mà mỗi consumer muốn đạt được khác nhau, nhưng điều đó không làm thay đổi ý nghĩa của operation đọc Product.

Bài đọc sách cho thấy cùng nguyên tắc ở một ví dụ khác. Output thành công của **Read a book** là một **Book**; trạng thái đã được mượn là thông tin về cuốn sách. Người đọc có thể hiểu “đã được mượn” là chưa thể đọc cuốn đó, trong khi thủ thư đang kiểm tra tình trạng mượn lại nhận được câu trả lời hữu ích. Không nên biến cùng một Book thành success ở use case này và error ở use case kia. Nếu bản thân cuốn sách không tồn tại, đó mới là một outcome lỗi khác.

### Thực hành: suy ra resource, action, input và output từ bài tập

Bốn bài cuối chương giúp kiểm tra cách phân tích trên. Hãy ghi resource và action trước; sau đó tách resource đích khỏi input, rồi xét output theo ý nghĩa của operation. Các kết quả dưới đây là lời giải tham khảo của tác giả, không phải mẫu bắt buộc cho mọi API.

1. **API khóa học trực tuyến:** giáo viên thiết lập khóa học bằng syllabus, độ khó và chủ đề; người học tìm khóa theo chủ đề/độ khó rồi xem thông tin, còn thay đổi khóa học cập nhật các thuộc tính đó. Resource **Courses** dùng cho action **Set up** và **Search**; resource **Course** dùng cho **Verify** và **Modify**. Quan hệ là một Courses chứa nhiều Course. Collection và phần tử trong collection có thể là hai resource đích khác nhau; tên action không đủ để kết luận method HTTP.
2. **API hàng không:** **Search flights** thao tác resource **Flights** với các input như sân bay đi, sân bay đến, ngày khởi hành và hãng bay. **Book a flight** vẫn liên quan đến Flights, nhưng cần tham chiếu chuyến bay cụ thể (có thể là flight number), ngày và hành khách; input hành khách có thể là một reference hoặc thông tin như tên và số hộ chiếu. Tập resource đang được bàn tới không tự động trở thành input — consumer vẫn cần chỉ ra chuyến bay nào cần đặt.
3. **API sức khỏe và thể chất:** danh sách trộn nhật ký bữa ăn với nhật ký giấc ngủ, hoặc lịch sử tập luyện với lời khuyên dinh dưỡng, có thể đang gộp các khái niệm khác nhau và nên tách thành output phù hợp hơn. Nhưng **Get today’s dashboard** có thể tổng hợp bài tập hôm nay, bữa ăn và tóm tắt giấc ngủ đêm trước: ở đây “dashboard hôm nay” là một kết quả tổng hợp có ý nghĩa. Tính đa dạng của dữ liệu tự nó chưa chứng minh thiết kế sai; cần hỏi liệu consumer có xem chúng như một kết quả thống nhất hay không.
4. **API thư viện:** output thành công của **Read a book** là Book. Trạng thái mượn được diễn giải theo người dùng và mục đích: người đọc cần biết có thể mượn/đọc hay không; thủ thư có thể chỉ cần xác nhận cuốn đó đã được mượn. Hãy giữ output của operation ổn định và để consumer diễn giải trạng thái theo use case.

Các bài tập không yêu cầu ánh xạ ngay sang <code>GET</code>, <code>POST</code> hay URL. Chúng kiểm tra xem ta có nhận diện đúng khái niệm mà operation thao tác, dữ liệu consumer cần gửi và outcome operation thực sự trả hay chưa.
## 17. Biểu diễn operation bằng path có nghĩa và đúng quan hệ resource

Chương 3 giúp ta nhìn ra resource, action, input và output từ nhu cầu người dùng. Chương 4 đi tiếp: chọn cách biểu diễn những gì đã biết bằng HTTP. Hãy làm theo thứ tự để mỗi quyết định trả lời đúng một câu hỏi.

### Từ Capabilities Canvas đến một trao đổi HTTP

Ví dụ **Search for products** có resource **Catalog**, action **Search**, input **Filters**, output **Products matching filters found** và dữ liệu **Product information**. Khi chuyển sang HTTP, ta có thể ghi lại từng quyết định:

| Điều đã biết từ operation | Quyết định HTTP | Ví dụ tìm sản phẩm |
| --- | --- | --- |
| Resource là Catalog chứa các Product | Path định danh resource | <code>/products</code> |
| Action là Search | Method diễn tả tác động | <code>GET</code> |
| Input là Filters | Chọn vị trí gửi input | Query, như <code>?type=BD</code> |
| Tìm kiếm không có lỗi giao thức hay xử lý | Status diễn tả outcome | <code>200 OK</code>, kể cả khi không có kết quả phù hợp |
| Output cần Product information | Chọn vị trí trả dữ liệu | Response body |

Một trao đổi rút gọn có thể trông như sau.

Request:

```http
GET /products?type=BD HTTP/1.1
Host: shop.example
Accept: application/json
```

Response:

```http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: 50

[{"id":"12345","name":"Cowboy Bebop","type":"BD"}]
```

Các quyết định này nối operation với HTTP: path chỉ resource, method mang semantics của action, query mang tiêu chí lọc, status báo kết quả và body mang thông tin Product. Việc tìm thấy zero sản phẩm vẫn có thể là một lần Search thành công; consumer dùng kết quả rỗng để quyết định bước tiếp theo. Ở bước này ta chưa cần mô hình hóa từng field của Product. Trước hết xác định dữ liệu đi ở đâu; cấu trúc field và kiểu dữ liệu được thiết kế sau.

Đây là cách tổ chức công việc, không phải chuỗi bước runtime bên trong server. Provider có thể truy vấn nhiều bảng, gọi cache hoặc tính toán thêm; contract HTTP vẫn mô tả resource và kết quả mà consumer nhìn thấy. Để phân biệt message HTTP với connection và transport mang nó, xem thêm [ghi chú về message và connection HTTP](/vi/notes/network/http-messages-semantics-and-connections/).

### Chọn path vừa có nghĩa với consumer vừa định danh được resource

Path là phần của target URI chỉ tới resource; nó không phải đường dẫn thư mục hoặc sơ đồ database. Trong cùng một API contract, đừng dùng một path để chỉ hai resource không liên quan; một resource đôi khi có thể được truy cập qua nhiều path khác nhau. API có thể có prefix như tên API hay version — ví dụ <code>/shopping/v1</code> — trước resource path <code>/products</code>. Các segment được ngăn bằng dấu gạch chéo. Path parameter thường được viết dưới dạng placeholder trong tài liệu, như <code>/products/{productId}</code>; khi gửi request, consumer thay placeholder bằng giá trị thật, chẳng hạn <code>/products/12345</code>. Parameter có thể nằm ở nhiều segment hoặc kết hợp với phần tên cố định.

Một path chỉ duy nhất chưa chắc đã dễ hiểu. <code>/xyz</code> có thể phân biệt một resource nhưng không cho người dùng biết nó là gì; <code>/cat</code> có thể là viết tắt khó nhớ; <code>/catalog</code> cho biết khái niệm rõ hơn. Nếu API coi danh sách Product là collection mà consumer thao tác, <code>/products</code> có thể diễn đạt resource tốt hơn. Chọn tên theo ngôn ngữ nghiệp vụ, không lấy tên bảng, package hay cấu trúc storage làm chuẩn. Tránh abbreviation bí hiểm và thống nhất cách viết dấu gạch chéo cuối; <code>/path</code> và <code>/path/</code> có thể bị router hoặc hạ tầng xử lý khác nhau.

### Dùng identifier cho một element và thể hiện quan hệ bằng hierarchy

Một Product thường cần identifier vì tên sản phẩm không đủ để phân biệt hai bản ghi. Đường dẫn chỉ có <code>/product</code> chưa chọn được element nào; chỉ có <code>/12345</code> thì thiếu ngữ cảnh; còn một parameter chung như <code>/{reference}</code> có thể khó phân biệt khi API sau này thêm Supplier. Ghép loại resource với identifier giúp consumer hiểu target: <code>/products/12345</code>. Tên như <code>{productId}</code> trong tài liệu là placeholder để giải thích vai trò, không phải quyết định cuối cùng về kiểu field trong schema.

Nếu Catalog chứa Product, path có thể thể hiện cả collection và element: <code>/products</code> cho collection, <code>/products/{productId}</code> cho một Product. Khi consumer cần chọn Product trong một Catalog cụ thể, hierarchy có thể nói rõ quan hệ đó: <code>/catalogs/{catalogId}/products/{productId}</code>. Segment cha nên đứng trước element con; <code>/products/{productId}/catalogs/{catalogId}</code> khó đọc hơn vì đảo ngược quan hệ. Tên collection thường dùng số nhiều và tên element đứng sau identifier, dù collection số ít vẫn hợp lệ trong một số API. Consumer có thể lấy path của collection rồi nối identifier để tạo path của element, như <code>/products</code> → <code>/products/12345</code>; đây là pattern quen thuộc trong nhiều API.

Hierarchy phải phản ánh quan hệ mà consumer cần hiểu, không phải quan hệ tình cờ trong database. Nếu chỉ có một Catalog toàn cục, path phẳng <code>/products/{productId}</code> có thể đủ; nếu có nhiều Catalog và cùng một identifier chỉ duy nhất bên trong từng Catalog, parent path giúp định danh đúng. Nesting quá sâu làm path dài và khó diễn giải, nên chỉ thêm cấp khi nó mang thông tin có ích.

Quy ước path giúp API dễ đọc, nhưng bản thân một path danh từ hay cấu trúc cha–con không chứng minh toàn API tuân theo REST. Hãy kiểm tra cùng lúc tính duy nhất, ý nghĩa với consumer, quan hệ nghiệp vụ và cách method/status diễn tả operation.

### Làm path dễ đoán, ngắn nhưng vẫn định danh đúng

Consumer dễ đoán operation hơn khi API dùng một quy ước xuyên suốt: tên resource nói được khái niệm, collection và element có dạng nhất quán, quan hệ cha–con chỉ xuất hiện khi nó có ý nghĩa với use case, còn method HTTP giữ đúng semantics đã thống nhất ở các mục trước. Nhờ vậy, khi biết cách đọc `/accounts/{accountId}/transactions`, người dùng có cơ sở để dự đoán cách liệt kê transaction của một account khác. Một path dùng tên action như `/add-customer` thường buộc consumer học thêm quy tắc riêng thay vì áp dụng quy ước collection và method.

Path nên ngắn nhưng không được bỏ mất thông tin cần để xác định resource. Nếu `transactionId` là duy nhất trong toàn API và consumer có thể thao tác trực tiếp với transaction, `/transactions/{transactionId}` có thể đủ; không cần lặp `accountId` chỉ vì transaction từng được tạo từ account đó. Nếu ID chỉ duy nhất bên trong account, hoặc operation thực sự nhắm tới tập transaction của một account, giữ quan hệ như `/accounts/{accountId}/transactions/{transactionId}` giúp xác định đúng phạm vi. Rút gọn là quyết định về định danh và use case, không phải quy tắc xóa mọi segment cha.

Hãy kiểm tra cả hai câu hỏi trước khi chốt path: consumer có thể suy ra cách dùng từ các quy ước hiện có không, và path có còn chỉ đúng resource trong mọi trường hợp hợp lệ không? Path ngắn mà mơ hồ làm tăng công sức tích hợp; path dài với các cấp không giúp consumer hiểu thêm cũng gây gánh nặng không cần thiết.

## 18. Thực hành cuối chương: path, input, status và response

Năm bài tập cuối chương ghép các quyết định vừa học: resource nào được nhắm tới, input nằm ở đâu, status báo kết quả nào và response trả dữ liệu ra sao. Lời giải dưới đây được đối chiếu với phụ lục của sách, trang PDF 526–527. Đây là lời giải có lý do, không phải bộ URL duy nhất đúng cho mọi domain.

### API thư viện: phân biệt identifier với filter

| Nhu cầu | Cách biểu diễn | Lý do |
| --- | --- | --- |
| Đọc review 678 của sách 12345 | <code>GET /books/12345/reviews/678</code> | Review 678 là resource cụ thể, nên identifier ở path; query <code>?reviewId=678</code> làm request kém rõ hơn. |
| Liệt kê sách của borrower 7890 | <code>GET /borrowers/7890/books</code> | Path thể hiện quan hệ borrower → books. |
| Tìm sách đang có và viết bằng tiếng Anh | <code>GET /books?available=true&amp;language=en</code> | Availability và language lọc collection, nên là query modifier. |
| Đọc sách 12345 | <code>GET /books/12345</code> | Collection là <code>/books</code>; phần tử cụ thể thêm identifier. |
| Tìm tác giả khoa học viễn tưởng | <code>GET /authors?genre=science-fiction</code> | Genre là điều kiện tìm, không phải identifier của resource. Có thể thêm filter như language nếu consumer cần. |

Tên collection có thể là <code>/books</code> hoặc <code>/book</code> nếu contract nhất quán; số ít/số nhiều không tự quyết định API có REST hay không.

### API đặt vé: đặt từng input vào nơi đúng vai trò

| Operation | Method và target | Input location |
| --- | --- | --- |
| Tìm sự kiện | <code>GET /events</code> | Event type và khoảng ngày ở query. |
| Đặt vé | <code>POST /bookings</code> | Event reference, số ghế và thông tin attendee trong body tạo booking. |
| Sửa booking | <code>PUT</code> hoặc <code>PATCH /bookings/{bookingId}</code> | Booking identifier ở path; số ghế mới và thông tin thay đổi trong body. Chọn PUT/PATCH theo việc gửi toàn bộ hay một patch. |
| Hủy booking | <code>DELETE /bookings/{bookingId}</code> | Booking identifier ở path. Đây là recipe của bài tập; nếu cancellation cần lịch sử hoặc xử lý riêng, hãy mô hình hóa cancellation thành capability/resource. |
| Lấy booking của một user | <code>GET /users/{userId}/bookings</code> | User identifier ở path; event type và khoảng ngày ở query. Nếu API xem target là collection bookings và user chỉ là filter, <code>GET /bookings?userId=...</code> cũng có thể hợp lý. |

### API đặt bàn: sửa status sai bằng outcome thật

| Tình huống | Status phù hợp | Vì sao |
| --- | --- | --- |
| Tìm bàn nhưng không có bàn khớp | <code>200 OK</code> với danh sách rỗng | Search đã chạy thành công; không tìm thấy phần tử không có nghĩa resource collection bị thiếu. |
| Tạo reservation thành công | <code>201 Created</code>, hoặc <code>202 Accepted</code> nếu còn chờ xử lý | Dùng 201 khi resource đã được tạo; 202 chỉ nói request được nhận nhưng chưa hoàn tất. |
| Sửa reservation bằng identifier không tồn tại | <code>404 Not Found</code> | Target không có representation; <code>500</code> dành cho lỗi bất ngờ phía provider. |
| Hủy reservation thành công | <code>204 No Content</code> nếu không trả data; <code>200 OK</code> nếu có body; <code>202 Accepted</code> nếu đang chờ | Chọn theo việc đã hoàn tất chưa và response có output gì. |
| Gửi ngày bất khả thi hoặc party size âm | <code>400 Bad Request</code> theo recipe của chương | <code>455</code> hiện chưa được gán trong IANA HTTP Status Code Registry. RFC 9110 cho phép mở rộng status code, nhưng client không nhận ra mã này sẽ xử lý nó như <code>400</code>. Hãy dùng mã đã đăng ký phù hợp, trừ khi API có lý do rõ ràng để quản lý một extension riêng. |

### Tạo subscription: cho client biết resource ở đâu

Nếu <code>POST /subscriptions</code> tạo subscription ngay và trả dữ liệu subscription, response nên dùng <code>201 Created</code> cùng header <code>Location</code> trỏ tới resource mới. <code>200 OK</code> không diễn đạt rõ rằng một resource mới đã được tạo; nếu chỉ nhận yêu cầu để xử lý sau thì xem xét <code>202 Accepted</code> thay vì nói rằng subscription đã tồn tại.

### Dịch văn bản: chọn resource, action hay kết quả

Với input là text, ngôn ngữ nguồn và ngôn ngữ đích, sách khuyên biến động từ “translate” thành khái niệm nghiệp vụ **Translation** rồi dùng <code>POST /translations</code>. Request body mang input; response mang kết quả translation hoặc thông tin resource theo contract. Action resource <code>POST /translate</code> cũng có thể hoạt động. Cách lấy kết quả làm resource như <code>/translated-texts</code> thường gượng ép hơn vì nó đặt trọng tâm vào một output kỹ thuật thay vì capability dịch. Status phụ thuộc API tạo Translation resource hay chỉ xử lý request đồng bộ; tên path không quyết định status.

Khi áp dụng bài tập, hãy giải thích vì sao identifier ở path còn filter ở query, vì sao rỗng vẫn có thể là success, và response nào cần <code>Location</code>. Những lý do này quan trọng hơn việc ghi nhớ một URL mẫu.

## 19. Tính nhất quán giúp consumer dùng nhiều operation như một API

Một API thường có nhiều operation cùng loại. Nếu mỗi endpoint dùng một status, kiểu body và quy tắc lỗi khác nhau cho cùng outcome, consumer phải viết nhánh riêng và khó đoán điều gì sẽ xảy ra. Hãy chuẩn hóa hành vi có cùng ý nghĩa, rồi ghi rõ những chỗ phải khác do resource hoặc use case khác nhau.

| Outcome | Một hợp đồng dễ đoán |
| --- | --- |
| Tạo resource mới | Trả `201 Created`; header `Location` chỉ tới resource vừa tạo. Body có thể chứa representation sẵn sàng cho bước tiếp theo. |
| Tìm kiếm không có kết quả | Trả `200 OK` cùng collection rỗng và metadata phù hợp. Collection tồn tại; chỉ là không có phần tử khớp. |
| Thành công nhưng không có representation để trả | Dùng `204 No Content` khi operation thành công mà không có representation để trả; khi client cần kết quả, trả một representation có cấu trúc. |
| Không tìm thấy resource được target trực tiếp | Trả `404 Not Found` cho target như `GET /accounts/{id}` khi tài khoản đó không tồn tại. Điều này khác một collection tìm kiếm rỗng. |

Với input, giữ cùng chính sách giữa các operation: JSON hỏng thường là lỗi request; JSON hợp lệ nhưng vi phạm nội dung hoặc quy tắc đã công bố có thể dùng `422 Unprocessable Content`; xung đột với trạng thái hiện tại có thể cần `409 Conflict`. Chọn status khớp tình huống; các operation có cùng outcome nên áp dụng cùng quy ước. Tương tự, lỗi nên dùng cùng Problem Details shape để client có thể xử lý `type`, mã lỗi, vị trí field và hướng khắc phục bằng một cách.

Hãy so sánh cả operation tương tự lẫn các bước trong cùng workflow. Một `POST` tạo resource nên cho biết resource ở đâu; một `GET` collection nên có cùng ngữ nghĩa cho filter và pagination; một update nên xác định rõ body là toàn bộ representation hay chỉ là patch. Hãy làm rõ ranh giới giữa action có side effect và thao tác sửa thuộc tính để consumer hiểu mục đích và outcome của từng operation. Tính nhất quán tốt giảm quy tắc riêng consumer phải nhớ mà vẫn giữ đúng mục đích nghiệp vụ.


## 20. Range giúp tải lại một phần representation, không tự tạo giao thức upload

File lớn làm lộ chi phí mà response JSON nhỏ thường che đi. Nếu mạng đứt sau khi client đã nhận 10 MB của một file 80 MB, tải lại từ đầu sẽ truyền lại byte đã có. Với `GET`, client có thể yêu cầu một khoảng byte:

```http
GET /files/statements-2024.zip HTTP/1.1
Range: bytes=0-1048575
If-Range: "statement-v7"
```

Nếu validator trong `If-Range` vẫn khớp, server có thể trả `206 Partial Content` cùng phần dữ liệu được chọn và `Content-Range: bytes 0-1048575/83886080`. Client biết đoạn này nằm ở đâu trong representation 83,886,080 byte. Khi validator đã đổi, server trả representation đầy đủ thay vì để client ghép đoạn cũ với đoạn mới. Nếu khoảng được yêu cầu không thể đáp ứng, server có thể trả `416 Range Not Satisfiable`; header `Content-Range: bytes */83886080` cho biết tổng độ dài hiện tại. Server cũng có thể bỏ qua Range và gửi `200 OK` toàn bộ representation, nên client phải xử lý cả hai kết quả.

Một điểm quan trọng là `Range` của RFC 9110 dành cho request `GET`. Nó không phải chuẩn upload tiếp tục. Sách minh họa `Content-Range` trên `POST`, rồi gửi phần sau bằng `PUT`; đó là giao thức do API cụ thể định nghĩa. RFC 9110 §14.5 chỉ mô tả partial `PUT` trong một số server, với hỗ trợ không nhất quán và dựa trên thỏa thuận riêng giữa client/server; dùng sai có thể bị hiểu thành thay thế toàn bộ resource. Vì vậy, không suy ra rằng mọi server hiểu cùng offset, total length, upload ID, checksum, retry hoặc cách xử lý các part trùng lặp. Nếu cần resumable upload, hợp đồng phải định nghĩa những điều đó hoặc dùng dịch vụ lưu trữ có giao thức đã chọn.

### Chuyển tải file bằng redirect `303`

Nếu gateway bắt buộc đọc toàn bộ response trước khi forward, stream một PDF lớn qua gateway có thể tiêu thụ bộ nhớ và làm tăng độ trễ. Một cách là API trả `303 See Other` với `Location` trỏ đến URL tải file do kho lưu trữ cấp. Client theo redirect và tải representation từ nơi lưu; API vẫn kiểm soát quyền tạo redirect nhưng không chuyển byte qua gateway. `303` dẫn client tới một URI khác để lấy representation bằng `GET`; đừng nhầm nó với việc API đã trả file trong response ban đầu.

URL ký trong `Location` phải được xem như bearer credential: bất kỳ ai nắm URL đều có thể thử dùng trong phạm vi quyền và thời hạn của nó. Không đưa URL vào telemetry/log công khai, không dùng nó như link bền vững, và không giả định redirect tự bảo vệ file. Thời hạn, scope, xác thực người tải, cache policy và khả năng thu hồi phụ thuộc hệ thống storage cùng contract API. AWS S3 presigned URL có thể được dùng nhiều lần cho tới khi hết hạn; yêu cầu “chỉ một lần” cần một cơ chế khác.

### Tự kiểm tra: client đã có prefix cũ

Client có 4 MB đầu của file, kèm ETag `"v7"`. Nó gửi Range cho các byte còn lại cùng `If-Range: "v7"`. Nếu server đang giữ ETag `"v8"`, client nên nối response mới vào prefix cũ không?

**Lời giải.** Không. Khi validator không khớp, server trả toàn bộ representation mới thay vì response một phần; client phải thay dữ liệu cũ bằng bản mới. Ghép prefix của `v7` với suffix của `v8` sẽ tạo ra một file chưa từng tồn tại. Nếu response là `206`, client mới có thể dùng `Content-Range` và validator đã xác nhận để đặt byte đúng vị trí.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.4.2 và 14.5.1, physical PDF pp.381–383, Figure 14.5. Đối chiếu [RFC 9110 §§14.2, 14.4–14.5, 15.3.7, 15.4.4 và 15.5.17](https://www.rfc-editor.org/rfc/rfc9110.html).
**Liên hệ với backend Go:** Bài này chốt điều client gửi và kết quả API có thể báo. Muốn xem operation đi vào backend Go thế nào, đọc [Use case, transaction và repository trong Go](/vi/notes/go/service-usecases-transactions-and-repositories/): bài đó lần theo quy tắc nghiệp vụ, repository và transaction cục bộ. Hai bài dùng ví dụ riêng; điều cần mang theo là ranh giới giữa hợp đồng công khai và invariant service phải giữ.



**Nguồn:** *Designing Web APIs*, chương 2, trang PDF 23–40 và chương 5, trang PDF 83–86 (Bảng 5-4 và 5-5); *The Design of Web APIs, Second Edition*, chương 3, trang PDF 87–106, lời giải bài tập chương 3 ở phụ lục trang PDF 525–526, và chương 4, trang PDF 107–136, cùng lời giải bài tập chương 4 ở phụ lục trang PDF 526–527 (đối chiếu thêm, không cộng page credit); lời giải bài tập 6.4–6.5 ở Appendix 18, physical PDF p531, về response content type, status, request body và <code>Location</code> (audited in R0531); chương 9, §§9.4.1 và 9.5.1, trang PDF 249 và 252, về vị trí input và response resource vừa tạo; §§9.9–9.10.2, trang PDF 265–268, về độ lớn dữ liệu, mục đích operation và tính nhất quán hành vi. Semantics của method, status, header và representation được đối chiếu theo [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), gồm sections 8.3, 9.1–9.3, 10.2.2, 12 và 15; semantics <code>PATCH</code> được đối chiếu theo [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html). [IANA HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes) là danh mục hiện hành của các status đã đăng ký; [IANA HTTP Method Registry](https://www.iana.org/assignments/http-methods) liệt kê method đã đăng ký cùng thuộc tính safe/idempotent theo chuẩn. [IANA HTTP Field Name Registry](https://www.iana.org/assignments/http-fields) ghi nhận tên field cùng trạng thái đăng ký và tài liệu định nghĩa. RFC là nguồn chuẩn tắc; sách cung cấp phương pháp phân tích API và ví dụ thiết kế. Delivery của webhook, GraphQL và schema chi tiết được dành cho bài chuyên biệt.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.539 (printed p.501), Exercise 9.3: một hành động đặt lại lịch có thể cần operation riêng nếu nó mang ý nghĩa nghiệp vụ riêng; nếu chỉ sửa trạng thái thông thường, `PATCH` vẫn có thể phù hợp.

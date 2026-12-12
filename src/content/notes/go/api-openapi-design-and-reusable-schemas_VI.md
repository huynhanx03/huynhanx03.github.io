---
title: "OpenAPI và hợp đồng có thể kiểm tra"
category: "Go"
tags: ["golang", "api-design", "openapi", "json-schema", "contracts"]
description: "Mô tả một API bằng OpenAPI từ operation đến schema, tổ chức tham chiếu dùng chung và thiết kế kiểm tra để phát hiện spec lệch implementation."
updated: 2026-11-28
translationKey: "go/api-openapi-design-and-reusable-schemas"
---

Một nhóm đang xây API đặt hàng. Người mua có thể tạo đơn, xem lại đơn và kiểm tra trạng thái xử lý. Nếu mỗi đội tự mô tả API bằng tài liệu khác nhau, client có thể hiểu sai trường nào cần gửi, server có thể trả sai kiểu, còn hướng dẫn nhanh chóng lệch khỏi code.

OpenAPI giúp ghi những điều đó vào một hợp đồng có cấu trúc máy đọc được. Nhưng file hợp lệ chưa chắc mô tả đúng điều người dùng cần; schema hợp lệ chưa chắc được server áp dụng lúc chạy; code sinh từ schema chưa chắc chứa đủ quy tắc nghiệp vụ. Bài này đi từ một API đặt hàng, nối mô tả operation với dữ liệu, rồi chỉ ra cách tái sử dụng và kiểm tra hợp đồng.

Bài này nối tiếp [mô hình dữ liệu JSON và schema](/vi/notes/go/api-data-models-json-and-schemas/) cùng [cách biểu diễn operation qua HTTP](/vi/notes/go/api-http-operations-and-representations/). Bài về [mô hình dữ liệu JSON và schema](/vi/notes/go/api-data-models-json-and-schemas/) giải thích schema mô tả dữ liệu ra sao; ở đây ta đặt schema vào đúng vị trí trong OpenAPI và theo dõi cách tool, code, test sử dụng nó.

## 1. Bắt đầu từ việc người dùng cần làm, không bắt đầu từ YAML

Hãy tưởng tượng người mua muốn tạo đơn hàng từ một giỏ có nhiều sản phẩm. Trước khi chọn endpoint, ta cần biết người dùng phải gửi gì, hệ thống trả lời gì, trường hợp nào bị từ chối, và sau khi tạo thành công người dùng cần bước nào tiếp theo.

OpenAPI giúp ta mô tả giao diện sau khi hiểu nhu cầu ấy. Nó có thể làm lộ những câu hỏi chưa giải quyết: đơn được tạo bằng dữ liệu nào, mã định danh lấy từ đâu, lỗi nào có thể xảy ra, trạng thái xử lý được trả về ra sao. Đó là giá trị của tài liệu có cấu trúc: nó hướng dẫn suy nghĩ và giúp các bên nhìn cùng một bản mô tả.

Nếu bắt đầu từ danh sách phần tử YAML rồi cố ép nghiệp vụ vào những cấu trúc có sẵn, ta có thể tạo ra một file rất đẹp nhưng API sai nhu cầu. Quy trình tốt đi từ capability và trải nghiệm consumer, qua resource và HTTP operation, đến mô hình dữ liệu; sau đó mới gom những phần OpenAPI bị lặp.

OpenAPI nên xuất hiện khi nhóm đã hiểu nhu cầu và đang thiết kế giao diện chương trình. Trước hết xác định consumer cần làm gì; sau đó mô tả resource, operation, input và output; rồi dùng OpenAPI để ghi lại, trao đổi và kiểm tra thiết kế. Đặc tả có thể giúp nhóm nhận ra vấn đề về khả năng dùng, khả năng tương tác hoặc constraint, nhưng không thay bước tìm hiểu capability. Bắt đầu từ đường dẫn và method quá sớm dễ khiến ta chăm chăm vào REST/HTTP mà chưa biết API cần giải quyết việc gì.

## 2. OpenAPI mô tả hợp đồng, không tự thực thi hợp đồng

Một tài liệu OpenAPI (OpenAPI Description, OAD) mô tả các đường dẫn, thao tác HTTP, tham số, request, response và schema. Nhiều công cụ có thể dùng cùng tài liệu đó để hiển thị tài liệu tham khảo, tạo mock, sinh client hoặc cấu hình kiểm tra.

OAD có thể được viết bằng editor thiết kế, sinh từ implementation hoặc suy ra từ traffic đã quan sát. Ba nguồn này không có cùng ý nghĩa: traffic chỉ cho biết các request đã thấy, chưa chắc đã bao phủ mọi operation, lỗi hay cách dùng hợp lệ. Dù tài liệu được tạo bằng cách nào, hãy review nó như hợp đồng cần có chủ đích.

Điều này không có nghĩa server tự đọc file rồi tuân thủ nó. Nếu schema nói số lượng phải lớn hơn 0 nhưng handler chỉ giải mã JSON, request có số lượng âm vẫn có thể đi sâu vào chương trình. Nếu spec nói response có header <code>Location</code>, server vẫn phải thực sự gửi header ấy.

Vì thế, hãy phân biệt ba câu hỏi:

1. Tài liệu OpenAPI có cấu trúc đúng với phiên bản đặc tả đã chọn không?
2. Payload cụ thể có thỏa schema được khai báo không?
3. Implementation có thật sự kiểm tra và trả đúng những gì hợp đồng nói không?

Mỗi câu cần một kiểu kiểm tra khác nhau. Không có một nút “validate OpenAPI” nào tự trả lời cả ba.

## 3. Design-first và specification-first là hai lựa chọn khác nhau

Design-first nghĩa là ta hiểu vấn đề, use case, trải nghiệm consumer và constraint trước khi chốt implementation. Specification-first nghĩa là tài liệu OpenAPI được viết độc lập với code và làm nguồn hợp đồng để đối chiếu implementation.

Hai lựa chọn này không đồng nghĩa. Ta có thể thiết kế API trước rồi tạo tài liệu từ code, hoặc thiết kế API rồi tự viết một OpenAPI document độc lập. Ngược lại, viết spec trước code không tự động biến quá trình thành thiết kế tốt nếu ta chưa hiểu nhu cầu người dùng.

Specification-first giúp nhóm thảo luận trước khi chọn framework, cho phép kiểm tra implementation có thêm operation ngoài dự kiến hay không, và tạo mock trước khi server hoàn thành. Đổi lại, tài liệu và code có thể trôi lệch nếu không có kiểm tra nối chúng lại.

Mock ở đây có thể chỉ là một ứng dụng nhỏ trả về các response cố định theo spec, hoặc một interface nhẹ được nối vào web application hiện có. Developer và stakeholder dùng nó để đi thử một workflow trước khi API thật hoàn tất; họ có thể phát hiện bước nào thiếu dữ liệu hoặc kết quả nào gây hiểu nhầm. *Designing Web APIs* kể trường hợp Macy’s năm 2015: nhóm thống nhất spec JSON API, frontend dựng một ứng dụng Node.js mock trả response giả cố định, rồi xây và kiểm tra trải nghiệm checkout song song với backend. Khi API thật sẵn sàng, frontend thay các mock bằng endpoint mới. Đây là một cách tổ chức công việc, không phải bằng chứng rằng mock tự xác nhận server sẽ đúng contract.

Code-first đặt annotation hoặc cấu hình trong code rồi sinh OpenAPI. Nó gần với code và tiện cho đội đã có framework phù hợp; nhưng framework có thể không diễn đạt được mọi chi tiết, tài liệu bị ảnh hưởng bởi cấu trúc nội bộ, và việc sửa spec có thể đòi hỏi build ứng dụng. Tác giả DWA2 thường khuyến nghị specification-first, nhưng lựa chọn còn tùy khả năng tool và cách nhóm giữ hai phía đồng bộ.

Figure 6.6 so sánh hai cách theo bốn câu hỏi thực tế:

| Khía cạnh | Specification-first | Code-first |
| --- | --- | --- |
| Tài liệu và code có độc lập không? | OpenAPI là nguồn mô tả riêng; có thể kiểm tra code có thêm operation ngoài hợp đồng hay không. | Tài liệu sinh từ implementation nên đi cùng code, nhưng thay đổi API có thể xuất hiện âm thầm nếu không được review. |
| Ai dễ chỉnh sửa hơn? | Tài liệu tách riêng giúp người không trực tiếp viết code vẫn review được. | Developer sửa code thuận tay hơn; người không quen code có thể khó sửa mô tả. |
| Rủi ro thiết kế | Dễ nhìn API từ góc nhìn consumer và mô tả đủ hơn, nhưng spec có thể trôi khỏi code. | Dễ phản ánh góc nhìn provider hoặc cấu trúc nội bộ; tài liệu có thể thiếu mô tả, response dùng chung hoặc chi tiết quan trọng. |
| Chọn công nghệ | Có thể bàn API trước khi chốt framework. | Thường phải chọn stack sớm vì document được tạo từ framework hoặc code. |

Đây là các xu hướng để cân nhắc, không phải kết quả chắc chắn. Specification-first cần kiểm tra drift giữa mô tả và server; code-first cần xem framework có diễn đạt được cả contract mà consumer cần hay không. Có thể đổi cách làm khi bối cảnh thay đổi; điều cốt yếu là biết tài liệu được tạo từ đâu và kiểm tra nó bằng công cụ phù hợp.

Với API đã tồn tại, thêm thư viện OpenAPI vào implementation có thể nhanh chóng tạo bản kiểm kê ban đầu. Bản sinh tự động có thể chưa đầy đủ; ít nhất nó thường giúp nhìn thấy các operation và dữ liệu output thành công. Hãy xem đó là điểm bắt đầu để phát hiện khoảng trống, rồi bổ sung input, lỗi, constraint và ý nghĩa nghiệp vụ bằng cách đối chiếu consumer cùng server đang chạy.

Trong quy trình design-first, hãy viết nháp spec khi các quyết định còn đang được bàn: ghi vấn đề, người dùng, phương án chọn và lý do, operation, input/output, lỗi, quyền truy cập và câu hỏi chưa giải quyết. Dùng bản nháp để xin phản hồi cụ thể từ consumer, developer và stakeholder trước khi viết code; một mock với response cố định có thể giúp họ thử workflow sớm. Phản hồi có thể khiến ta sửa operation hoặc xem lại mục tiêu ban đầu. Khi các bên thống nhất, spec trở thành hợp đồng để triển khai song song, nhưng vẫn cần kiểm tra implementation thật có khớp không.

Ví dụ MyFiles trong *Designing Web APIs* cho thấy vì sao bản đặc tả nên giữ lại cả quyết định và lý do, không chỉ danh sách endpoint. Nhóm ghi vấn đề, phương án, cơ sở chọn REST và OAuth, cùng những điều chưa nằm trong phiên bản đầu như webhook và thao tác xóa. Tài liệu cộng tác có lịch sử phiên bản và bình luận giúp các bên xem lại từng quyết định trước khi thống nhất. OpenAPI mô tả phần hợp đồng HTTP có cấu trúc; phần mục tiêu, bối cảnh và lý do ngoài hợp đồng vẫn cần được viết đủ để người review hiểu API giải quyết vấn đề nào.

## 4. Một operation là một hành động nhìn từ HTTP

Trong tài liệu OpenAPI, <code>paths</code> chứa những đường dẫn như <code>/orders</code> hoặc <code>/orders/{orderId}</code>. Bên trong mỗi path, tên method viết thường như <code>post</code>, <code>get</code> hoặc <code>delete</code> trỏ tới một Operation Object.

Ta không cần tạo một đường dẫn riêng cho mọi động từ nghiệp vụ. <code>POST /orders</code> có thể tạo đơn; <code>GET /orders/{orderId}</code> đọc một đơn. Đây là biểu diễn HTTP của capability đã chọn ở bước thiết kế. Method và status phải ăn khớp với semantics HTTP của API; xem lại bài về operation nếu cần chọn giữa <code>PUT</code>, <code>PATCH</code>, <code>POST</code> hoặc các status cụ thể.

Một path không tự nói hết ý nghĩa. Summary, description, operation ID, tham số, dữ liệu đầu vào và từng response cùng tạo nên mô tả đủ rõ để consumer hiểu cách gọi.

### Từ bảng thiết kế sang các phần trong OpenAPI

Hãy xem bảng thiết kế API như bản ghi các quyết định; OpenAPI sắp xếp cùng thông tin vào những cấu trúc có tên chuẩn. Bảng dưới đây là bản đồ định hướng, còn các phần tiếp theo giải thích từng cấu trúc và giới hạn của nó.

| Thông tin trong bảng thiết kế | Vị trí tương ứng trong OpenAPI | Ví dụ |
| --- | --- | --- |
| Resource hoặc collection | Một path trong <code>paths</code> | Catalog → <code>/products</code> |
| Operation trên resource | HTTP method bên trong path | Search products → <code>get</code> dưới <code>/products</code> |
| Input ở path hoặc query | <code>parameters</code> với vị trí <code>path</code> hoặc <code>query</code> | <code>category</code> làm bộ lọc query |
| Body input | <code>requestBody</code>, media type và schema | JSON tạo đơn hàng |
| Output thành công hoặc lỗi | <code>responses</code>, status, header và nội dung | <code>200</code> cùng schema danh sách |
| Kiểu và trường dữ liệu | Schema của parameter, request hoặc response | <code>productReference</code>, <code>name</code> |

Đây là phép ánh xạ giữa ý nghĩa đã thiết kế và cấu trúc tài liệu; không phải lý do để ép một capability vào chỗ nào đó chỉ vì OpenAPI có sẵn một thuộc tính.

Trong ví dụ Online Shopping, bảng thiết kế có resource Catalog và Product. Chúng trở thành hai resource path: <code>/products</code> cho collection và <code>/products/{productReference}</code> cho một sản phẩm. Sau đó ta đặt từng HTTP method dưới path thích hợp:

| Capability | OpenAPI operation | Kết quả tiêu biểu trong bảng thiết kế |
| --- | --- | --- |
| Thêm sản phẩm vào catalog | <code>POST /products</code> | <code>201</code> cùng dữ liệu sản phẩm và URL trong header <code>Location</code>; thông tin sản phẩm sai có thể trả <code>400</code>. |
| Tìm sản phẩm | <code>GET /products</code> | <code>200</code> với danh sách khớp hoặc danh sách rỗng; bộ lọc sai có thể trả <code>400</code>. |
| Xem chi tiết | <code>GET /products/{productReference}</code> | <code>200</code> với sản phẩm hoặc <code>404</code> khi không tìm thấy. |
| Sửa sản phẩm | <code>PUT</code> hoặc <code>PATCH /products/{productReference}</code> | Có input body và path parameter; thành công trả <code>200</code>, còn sản phẩm không có hoặc dữ liệu sai có thể trả <code>404</code> hoặc <code>400</code>. |
| Xóa sản phẩm khỏi catalog | <code>DELETE /products/{productReference}</code> | Thành công trả <code>204</code> không có body; không tìm thấy trả <code>404</code>. |

Bảng còn gom lỗi server bất ngờ thành response <code>500</code> cho các operation. Trong OpenAPI, ta mô tả từng trường hợp ở <code>responses</code>; các phần về status và body ở dưới giải thích cách ghi chi tiết. Điểm quan trọng là operation không được nghĩ ra từ cấu trúc file: nó được chuyển từ capability đã bàn, rồi mới biểu diễn bằng path, method, input và output.

Trong YAML, tên method nằm dưới resource path và được viết thường. Tên resource cùng operation có thể nối thẳng với API Capabilities Canvas:

```yaml
paths:
  /products:
    summary: Catalog
    post:
      summary: Add a product to the catalog
```

Ở đây, summary của path giúp người đọc hiểu resource; summary của operation nói consumer làm gì với nó. Đây là các mô tả cho người đọc, không phải nơi thay thế schema hay quy tắc nghiệp vụ.

### Khởi đầu bằng một document nhỏ

Listing 6.1 dùng ba phần gốc để bắt đầu: phiên bản đặc tả, metadata API và nơi đặt resource path. Ví dụ của sách ghi OAS 3.1.0:

```yaml
openapi: 3.1.0
info:
  title: Online Shopping
  version: "1.0"
paths: {}
```

Trường <code>info.version</code> ở đây là phiên bản API description do nhóm đặt; nó không phải giá trị của <code>openapi</code>. Sách dùng <code>paths: {}</code> làm chỗ bắt đầu rồi thêm path khi thiết kế. Với tài liệu hiện đại, hãy kiểm tra quy tắc của đúng OAS version và editor đang dùng thay vì xem mẫu khởi đầu này là một yêu cầu chung cho mọi kiểu tài liệu.

Ví dụ khởi đầu là một scaffold tiện để tiếp tục thiết kế, không phải mẫu đầy đủ cho mọi hệ thống. Trong OAS 3.2.1, trường <code>paths</code> không được đánh dấu là bắt buộc; một Paths Object rỗng cũng có thể hữu ích khi tài liệu cố ý ẩn endpoint theo quyền truy cập. Hãy phân biệt yêu cầu của một listing trong sách với quy tắc của phiên bản đặc tả mà project đang dùng.

## 5. Path parameter phải khớp tên và luôn bắt buộc

Trong <code>/orders/{orderId}</code>, phần nằm trong ngoặc nhọn là dữ liệu nằm trên path. Tên khai báo phải khớp chính xác với placeholder: khai báo <code>orderId</code> cho <code>{orderId}</code>, không phải <code>id</code> hay <code>orderID</code>. OpenAPI yêu cầu parameter vị trí path có <code>required: true</code>; một request thiếu giá trị đó không thể xác định resource nào cần truy cập.

Listing 6.3 thể hiện parameter ngay trên Path Item để mọi operation bên dưới cùng dùng:

```yaml
/products/{productReference}:
  summary: Product
  parameters:
    - name: productReference
      in: path
      required: true
      schema: {}
```

Tên trong <code>name</code> phải trùng placeholder; <code>in: path</code> xác định vị trí, còn <code>required: true</code> là bắt buộc. Sách tạm để schema rỗng để tránh vướng phần mô hình dữ liệu đang học sau đó; trong API thật, hãy thay nó bằng schema mô tả kiểu và constraint của mã tham chiếu. Nếu nhiều operation cùng path không dùng chung parameter, đặt parameter trong từng operation thay vì khai báo rộng ở cấp path. Tên path parameter có thể tạm dùng dạng dễ đọc trong lúc thiết kế rồi tinh chỉnh sau, miễn là tất cả chỗ tham chiếu được đổi đồng bộ.

Tham số có thể đặt ở cấp path khi mọi operation dưới path đều dùng nó. Nếu chỉ một operation cần tham số, có thể đặt nó bên trong operation. Đặt ở cấp chung giảm lặp, nhưng không nên ép tham số vào đó nếu operation khác không áp dụng.

Query parameter như <code>?status=paid</code> phù hợp với bộ lọc hoặc tùy chọn truy vấn. Header parameter dùng cho metadata của request. Với array hoặc object ở query, cách tuần tự hóa còn phụ thuộc <code>style</code> và <code>explode</code>; hãy khai báo rõ khi default không hiển nhiên, rồi thử URL thực tế bằng client và server. Tên parameter không đảm bảo client và server tự đồng ý về cách biến object thành chuỗi.

## 6. Tên, summary và operation ID giúp máy và người cùng định hướng

<code>summary</code> nên nói ngắn gọn tác vụ, chẳng hạn “Create an order”. <code>description</code> giải thích những điều chưa rõ từ tên: điều kiện, giới hạn, side effect hoặc mối liên hệ với use case. Dùng summary để lặp lại tên method không giúp consumer biết họ nhận được gì.

<code>operationId</code> là mã nhận diện operation, thường được công cụ dùng làm tên hàm khi sinh client. Trong tài liệu, mỗi operation ID phải duy nhất. Hãy đặt tên bền và có nghĩa như <code>createOrder</code> hoặc <code>getOrder</code>; đổi tên này có thể làm đổi API sinh cho consumer dù đường dẫn HTTP chưa đổi.

Tên machine-readable nên tuân theo guideline của nhóm, nhưng không thay thế mô tả cho người đọc. Chọn một tên đẹp không thể bù cho response mơ hồ hoặc input thiếu ý nghĩa.

## 7. Tham số và body là hai vị trí nhận input khác nhau

OpenAPI đặt path, query và header parameter trong danh sách <code>parameters</code>. Mỗi parameter có tên, vị trí <code>in</code>, schema, mô tả và các tùy chọn serialization. Path parameter luôn bắt buộc; query và header thường có thể vắng mặt.

Figure 6.11 chia input HTTP thành bốn chỗ: path parameter, query parameter, header và body. Ba chỗ đầu là non-body parameter nên khai báo trong <code>parameters</code>; body được khai báo riêng ở <code>requestBody</code>. Vị trí cần phản ánh cách consumer gửi dữ liệu, không phải sở thích của người viết spec.

Với thao tác tìm sản phẩm, bảng thiết kế ban đầu chỉ có một bộ lọc mơ hồ. Khi làm rõ data model, nhóm có thể tách nó thành các query parameter như <code>keywords</code> và <code>category</code>:

```yaml
get:
  summary: Search for products
  parameters:
    - name: keywords
      in: query
      schema: {}
    - name: category
      in: query
      required: false
      schema: {}
```

<code>required</code> không có nghĩa là tùy chọn; đặt <code>false</code> tường minh cũng diễn đạt điều đó. Schema rỗng ở đây chỉ là khung tạm để thể hiện vị trí và hình dạng document trước khi chốt kiểu dữ liệu. Khi đã rõ bộ lọc, thay nó bằng schema cụ thể. Trong lúc khám phá, có thể ghi tên tạm như <code>filters</code>; sau đó thay bằng các parameter dễ hiểu và kiểm tra client/server cùng serialize query ra sao.

Request body nằm ở thuộc tính <code>requestBody</code>, không phải trong danh sách parameter. Bên trong <code>content</code>, key là media type như <code>application/json</code>; giá trị cho biết schema và ví dụ của nội dung đó. Nếu cùng endpoint chấp nhận nhiều representation, mỗi media type phải được mô tả riêng.

Ví dụ thêm input sản phẩm vào <code>POST /products</code>:

```yaml
requestBody:
  description: Product info
  content:
    application/json:
      schema: {}
```

<code>description</code> giữ tên con người đọc được từ bảng capability; <code>content</code> và media type làm body hiện rõ trong nhiều công cụ tài liệu. Schema rỗng vẫn chỉ là điểm đánh dấu cho phần data model sẽ hoàn thiện sau, không phải mô tả đủ để triển khai. Trong ví dụ của sách, thao tác thêm sản phẩm và sửa sản phẩm có body; thao tác tìm dùng query parameter.

Ở đây cần phân biệt lời giải thích trong sách với yêu cầu của chuẩn: đoạn văn p.178 gọi <code>content</code> là tùy chọn, nhưng OpenAPI 3.1.0—phiên bản listing này dùng—đánh dấu <code>Request Body.content</code> là bắt buộc. Bản đồ content nên có media type; schema bên trong có thể còn để làm rõ sau. Đừng bỏ thuộc tính <code>content</code> khỏi request body hợp lệ.

Có hai ý nghĩa “bắt buộc” dễ bị trộn lẫn: <code>requestBody.required: true</code> nói toàn bộ body có thể vắng mặt hay không; còn danh sách <code>required</code> trong schema nói thuộc tính nào của một object phải có mặt. Body có thể bắt buộc trong khi một field bên trong vẫn tùy chọn, hoặc body tùy chọn nhưng nếu có thì phải chứa các field nhất định.

Trong Listing 7.9, parameter <code>productReference</code> nằm ở <code>/products/{productReference}</code>. Nó có <code>name</code>, vị trí <code>in: path</code>, <code>required: true</code> và một schema inline <code>type: integer</code> lấy từ property cùng tên của Product. Parameter có thể nằm ở cấp path nếu mọi operation tại path đều dùng nó, hoặc ở cấp operation nếu chỉ một operation cần. Schema inline giúp đọc ngay contract tại nơi sử dụng; nhiều bản sao cũng có thể lệch nhau nếu property nguồn đổi. Khi model ổn định, hãy cân nhắc reference hoặc component parameter nếu nó diễn tả đúng cùng một khái niệm.

Schema trả lời “giá trị này có kiểu và hình dạng gì”; <code>style</code> và <code>explode</code> trả lời “giá trị đó được viết thành URI như thế nào”. Ví dụ <code>keywords</code> có schema array-of-string, nhưng query string có thể lặp tên tham số hoặc gộp các phần tử bằng dấu phẩy. Hai bên phải dùng cùng cách tuần tự hóa.

| Cấu hình query array | Cách ghi URL với hai keyword | Ý nghĩa |
| --- | --- | --- |
| <code>style: form</code>, <code>explode: true</code> | <code>?keywords=anime&amp;keywords=space</code> | Mỗi phần tử tạo một parameter cùng tên; đây là giá trị mặc định của query <code>form</code> trong OpenAPI hiện hành. |
| <code>style: form</code>, <code>explode: false</code> | <code>?keywords=anime,space</code> | Một parameter chứa các phần tử phân cách bằng dấu phẩy; Listing 7.10 chọn cách này tường minh. |

Schema không quyết định serializer. Nếu schema nói array string nhưng client gửi một chuỗi CSV trong khi server chờ nhiều key trùng tên, hai phía không còn hiểu cùng input. Các giá trị cần được encode theo quy tắc URL; đừng tự đoán cách tách khi phần tử có thể chứa dấu phân cách. Trường hợp phức tạp hơn có thể dùng <code>content</code> với media type thích hợp, thay vì trộn định dạng body vào quy tắc query parameter.

## 8. Response ghép status, header và body

Mỗi operation có thuộc tính <code>responses</code>, trong đó key là HTTP status dưới dạng chuỗi như <code>"201"</code>, <code>"400"</code> hoặc <code>"404"</code>. Mỗi response nên có <code>description</code> giải thích tình huống bằng ngôn ngữ nghiệp vụ, không chỉ ghi lại tên status.

Nếu response có body, dùng <code>content</code> để nói media type và schema. Nếu nó có header như <code>Location</code>, khai báo trong <code>headers</code>. Response <code>204 No Content</code> không có body thì không nên thêm <code>content</code> rỗng chỉ để file trông đồng đều.

Listing 6.12 biểu diễn URL của sản phẩm mới trong header response:

```yaml
"201":
  description: Product added to the catalog
  headers:
    Location:
      description: Product URL
      required: true
      schema: {}
  content:
    application/json:
      schema:
        description: Product info.
```

Tên <code>Location</code> là key của header map; mỗi giá trị mô tả header theo cấu trúc tương tự parameter, nhưng không cần lặp <code>name</code> và <code>in</code>. Header được đánh dấu bắt buộc vì thao tác tạo trong ví dụ luôn trả URL mới. Schema rỗng vẫn là chỗ sẽ được điền khi mô hình dữ liệu được định nghĩa.

Header <code>Location</code> là dữ liệu của response header, không phải một property của object <code>Product</code>. Vì vậy, ví dụ dùng schema riêng cho header thay vì tham chiếu vào model Product:

```yaml
headers:
  Location:
    description: URL của sản phẩm vừa tạo
    required: true
    schema:
      type: string
```

Tên header chính là key <code>Location</code> trong map <code>headers</code>; Header Object không lặp <code>name</code> hay <code>in</code>. <code>required: true</code> chỉ đúng khi contract bảo đảm operation luôn trả header đó. Cấu trúc header gần với parameter nhưng khác ở chỗ serialization: schema của header dùng style <code>simple</code>, còn query thường dùng <code>form</code>. Body của response là một phần riêng; nếu body biểu diễn resource Product, nó có thể dùng schema Product bằng reference, trong khi Location vẫn dùng schema string độc lập. Nếu cùng một header xuất hiện ở nhiều response, đưa định nghĩa đúng nghĩa dùng chung vào <code>components.headers</code>.

Một operation có thể có nhiều response khác nhau. Ví dụ tạo đơn thành công trả <code>201</code>, dữ liệu gửi không hợp lệ trả lỗi client, và server gặp sự cố trả lỗi server. Danh sách này là một phần hợp đồng: client cần biết những kết quả có thể gặp và representation của chúng.

Khi viết YAML, đặt status code trong dấu nháy để key là string như OpenAPI yêu cầu: <code>"201"</code>, <code>"400"</code>, <code>"500"</code>. Với xóa sản phẩm, response <code>204</code> chỉ có description vì không có body; response <code>404</code> có <code>content</code> vì trả thông tin lỗi. Cùng một operation có thể có response có body và response không có body.

Các bảng trong ví dụ MyFiles cho thấy một spec có thể nối endpoint với input, output thành công, lỗi có thể gặp và OAuth scope:

| Endpoint | Input chính | Output thành công | Scope |
| --- | --- | --- | --- |
| <code>GET /files</code> | <code>include_deleted=false</code>; <code>limit=100</code> (tối đa 1000); <code>cursor</code>; <code>last_updated_after</code> | <code>200 OK</code>; danh sách <code>$file</code> | <code>read</code> |
| <code>GET /files/:id</code> | ID file trong path | <code>200 OK</code>; một <code>$file</code> | <code>read</code> |
| <code>PATCH /files/:id</code> | Field có thể sửa: <code>name</code>, <code>notes</code> | <code>202 Accepted</code>; <code>$file</code> | <code>write</code> |
| <code>POST /files/:id</code> | <code>name</code> bắt buộc; <code>notes</code> tùy chọn | Sách ghi <code>200 Created</code>; <code>$file</code> | <code>write</code> |

Bộ lọc có kiểu, giá trị mặc định và giới hạn rõ ràng. Representation <code>$file</code> gồm <code>id</code>, <code>name</code>, <code>date_added</code>, <code>last_updated</code>, <code>size</code>, <code>permalink</code> và <code>is_deleted</code>. Bảng làm rõ field nào bắt buộc, output nào được trả và quyền nào cho phép gọi từng operation.

Bảng lỗi dùng <code>400</code> cho input thiếu/sai hoặc file quá lớn (<code>missing_parameter</code>, <code>file_size_too_large</code>), <code>401</code> cho token không hợp lệ, <code>403</code> cho thiếu quyền, <code>404</code> nếu không tìm thấy file, <code>429</code> khi bị giới hạn tốc độ và <code>500</code> khi server gặp lỗi. Hãy tách lỗi riêng của resource khỏi lỗi chung toàn API; không đưa stack trace hay nguyên nhân nội bộ vào response công khai. Ví dụ status trong sách có hai điểm cần hiệu chỉnh theo nghĩa HTTP hiện hành: Bảng 5-4 ghi <code>200 Created</code> cho thao tác tạo, trong khi Bảng 5-5 dùng <code>201 Created</code>; và Bảng 5-5 diễn giải <code>202 Accepted</code> là file đã cập nhật xong. <code>201</code> biểu thị resource mới được tạo; <code>202</code> chỉ nói request đã được nhận để xử lý, chưa khẳng định xử lý hoàn tất. Khi tạo đã xong, chọn status phù hợp như <code>201</code>; chỉ dùng <code>202</code> khi công việc còn tiếp diễn. Xem thêm [ý nghĩa status và thiết kế lỗi](/vi/notes/go/api-http-operations-and-representations/) và [thiết kế body lỗi an toàn](/vi/notes/go/api-errors-and-problem-details/).

Spec còn cần phân biệt field nullable với field có thể vắng mặt, ghi content type cho file upload và dành chỗ cho ghi chú riêng từng endpoint. Khi nhiều chiều thông tin khó theo dõi bằng văn bản, dùng bảng hoặc sơ đồ; nếu bảng quá rộng, chuyển sang trang ngang hoặc editor có thể cuộn ngang. Ngoài request/response, spec có thể nêu scaling, performance, logging, security và mục “câu hỏi còn mở” để nhóm không nhầm câu hỏi chưa giải quyết với cam kết đã chốt.

## 9. Một status xuất hiện một lần; nhiều ý nghĩa cần được mô hình hóa

Trong YAML hoặc JSON, cùng một key không thể khai báo hai lần rồi mong công cụ ghép chúng lại. Ví dụ sách dùng <code>200</code> cho cả danh sách sản phẩm tìm thấy và danh sách rỗng. Vì cả hai đều có cùng kiểu dữ liệu—một danh sách, có thể không có phần tử—hãy định nghĩa một response <code>200</code> cùng schema danh sách và mô tả cả hai kết quả trong description.

Nếu cùng một status cần trả về các kiểu dữ liệu hoàn toàn khác nhau, đừng tạo hai key <code>"200"</code>. Hãy hỏi liệu hai kết quả có một mô hình chung hợp lý, có thể biểu diễn bằng một schema đa hình có discriminator, hay thực ra là hai operation khác nhau. Thêm <code>oneOf</code> chỉ để hợp thức hóa một thiết kế chưa rõ sẽ chuyển gánh nặng sang consumer.

Status code biểu thị lớp kết quả HTTP; schema biểu diễn cấu trúc dữ liệu. Chúng có liên quan nhưng không thay thế nhau.

## 10. Phân biệt phiên bản OpenAPI với phiên bản API

Trường <code>openapi</code> ở gốc file chọn phiên bản cấu trúc OpenAPI mà tài liệu sử dụng. <code>info.version</code> là phiên bản của chính API description theo quy ước nhóm, không phải phiên bản OpenAPI. Một bên cho parser biết cách hiểu file; bên kia giúp con người theo dõi bản hợp đồng.

Trong phạm vi sách, tác giả so sánh OpenAPI 2.0, 3.0 và 3.1: 2.0 vẫn phổ biến do đã tồn tại lâu; 3.1 được khuyến nghị vì cải tiến về mô hình dữ liệu, dùng JSON Schema linh hoạt hơn và thêm khả năng như webhooks; 3.0 là phương án thực tế nếu tool chưa hỗ trợ 3.1. Sách cho rằng việc chuyển document từ 2.0 sang 3.x có thể đơn giản, nhưng cũng nhắc phải rà mọi tool trong hệ sinh thái trước khi nâng version.

Tại ngày rà soát 28-11-2026, OpenAPI Initiative công bố phiên bản 3.2.1. Ví dụ ở cuối bài ghim <code>openapi: 3.2.1</code> và dialect URI tương ứng. Đây là lựa chọn minh họa theo chuẩn hiện tại, không có nghĩa mọi editor, generator, gateway hoặc validator trong dự án đã hỗ trợ nó. Tách hai câu hỏi: “phiên bản nào là mới?” và “phiên bản nào toàn bộ toolchain cùng hiểu?”. Trước khi nâng version, thử document thật qua editor, linter, generator, gateway và thư viện kiểm tra; ghi rõ phiên bản đã chốt trong repository.

OpenAPI 3.0, 3.1 và 3.2 không có cùng khả năng biểu diễn schema. Đặc biệt, đừng đổi số <code>openapi</code> rồi giả định mọi keyword JSON Schema được diễn giải như nhau. Đặc tả OAS 3.2.1 nêu rõ <code>openapi</code> và <code>info.version</code> khác nhau, đồng thời mô tả các phiên bản Schema Object.

## 11. OpenAPI chứa schema JSON, nhưng dialect phải khớp phiên bản

Schema Object của OpenAPI 3.2.1 dựa trên JSON Schema Draft 2020-12 và bổ sung vocabulary của OpenAPI. Nó mô tả input và output có thể là object, primitive hoặc array. OpenAPI document có thể khai báo <code>jsonSchemaDialect</code> làm dialect mặc định; một <code>$schema</code> đặt ở resource schema root có thể ghi đè lựa chọn đó.

Điều này quan trọng vì cùng một từ khóa có thể không được mọi phiên bản OAS hoặc mọi validator xử lý giống nhau. Ví dụ, quy tắc <code>format</code> trong JSON Schema có thể chỉ được xem là annotation nếu validator không bật assertion; tool hỗ trợ format nào cũng khác nhau. Bài về [mô hình dữ liệu JSON và schema](/vi/notes/go/api-data-models-json-and-schemas/) đi sâu vào <code>required</code>, <code>null</code>, <code>format</code> và các ràng buộc dữ liệu. Ở đây điều cần nhớ là kiểm tra spec phải dùng dialect mà file thực sự khai báo.

Đặc tả chính thức cũng nói phần văn bản chuẩn tắc là thẩm quyền cuối cùng nếu file JSON Schema được host để kiểm tra cấu trúc có điểm không khớp. Validator là tool hỗ trợ công việc, không thay thế việc hiểu version và quy tắc được tài liệu chọn.

## 12. Schema của object mô tả trường và cấu trúc, không phải luồng nghiệp vụ

Với một object, <code>properties</code> mô tả từng field; <code>type</code> mô tả kiểu; <code>items</code> mô tả phần tử array; các constraint như <code>minimum</code>, <code>minLength</code> hay <code>minItems</code> giới hạn hình dạng dữ liệu. Một <code>required</code> đặt ở object nói field nào phải hiện diện.

Schema có thể nêu rằng <code>quantity</code> là integer ít nhất bằng 1. Nó không thể tự chứng minh tài khoản mua hàng còn hoạt động, sản phẩm thuộc đúng cửa hàng, giá hiện tại đã được tính lại từ nguồn tin cậy, hay số lượng không vượt giới hạn kho. Các điều đó cần được kiểm tra trong service/usecase dựa trên trạng thái hệ thống.

Schema càng chặt càng giúp phát hiện dữ liệu hình dạng sai, nhưng thêm ràng buộc cũng làm hợp đồng hẹp lại. Đặt <code>additionalProperties: false</code> chẳng hạn có thể khiến client cũ từ chối field mới. Chọn constraint dựa trên contract consumer và cách API tiến hóa, không phải dựa trên mong muốn “đóng schema cho chắc”.

## 13. Field vắng mặt, <code>null</code> và giá trị mặc định không giống nhau

Nếu field không nằm trong danh sách <code>required</code>, nó có thể vắng mặt trong object. Điều đó không tự động có nghĩa field nhận <code>null</code>. Trong JSON Schema 2020-12, <code>null</code> là một kiểu riêng; nếu muốn chấp nhận <code>null</code>, schema phải thể hiện điều đó.

Ba trạng thái này có thể mang ba ý nghĩa khác nhau: không gửi field nghĩa là “giữ nguyên”, gửi <code>null</code> nghĩa là “xóa”, gửi một giá trị nghĩa là “thay bằng giá trị đó”. API cập nhật cần nói rõ lựa chọn nào áp dụng. Chỉ nhìn <code>omitempty</code> trong một struct Go không đủ để quyết định contract này.

Tương tự, default được ghi trong schema có thể chỉ là metadata cho consumer; nó không bảo đảm server tự điền giá trị khi field vắng. Nếu server muốn áp default, handler hoặc service phải thực hiện, và test phải xác nhận hành vi. Đây là ranh giới giữa mô tả hợp đồng và quy tắc thực thi.

## 14. Mô hình request và response không nhất thiết là một

Yêu cầu tạo đơn không nên cho client tự đặt <code>id</code>, <code>status</code> hoặc <code>createdAt</code> nếu những giá trị ấy do server quản lý. Vì vậy, <code>CreateOrderRequest</code> và <code>Order</code> có thể chia sẻ một schema cho dòng hàng, nhưng vẫn là hai mô hình khác nhau.

Một schema đọc-ghi dùng chung có thể thuận tiện khi consumer gửi lại representation đầy đủ. Các thuộc tính <code>readOnly</code> và <code>writeOnly</code> có thể biểu đạt hướng sử dụng, nhưng tool không phải lúc nào cũng render hay thực thi nhất quán. <code>writeOnly</code> còn tạo ra một mô hình mà field gửi lên không xuất hiện trong response; nếu dùng, cần tài liệu và kiểm tra rõ ràng.

Tách request/response model làm rõ ai chịu trách nhiệm tạo từng field, ngăn client gửi các giá trị server không nên tin, và giảm phụ thuộc vào cách struct nội bộ được tổ chức. Model dùng cho transport vẫn là plain data; rule nghiệp vụ không chuyển vào DTO.

## 15. Example là ví dụ cụ thể, không phải danh sách mọi input hợp lệ

Schema trả lời “hình dạng nào được mô tả”; example giúp người đọc thấy một payload thực tế. Trong một ví dụ tạo đơn, hãy dùng đúng field, kiểu, media type và quan hệ bắt buộc như schema:

<pre><code>{
  "customerId": "cus_82",
  "items": [
    { "productId": "book-17", "quantity": 2 }
  ]
}</code></pre>

Nếu schema yêu cầu <code>items</code> nhưng example chỉ đưa <code>customerId</code>, tài liệu đang dạy một request không hợp lệ. Một số tool có thể kiểm tra điều này; dù vậy, cần có bước validate example riêng vì tool và loại ví dụ hỗ trợ khác nhau.

OAS 3.2.1 phân biệt ví dụ trong Schema Object với Example Object gắn với media type hoặc parameter. Với schema JSON, dùng <code>examples</code> theo JSON Schema để ghi ví dụ instance; Example Object có <code>dataValue</code> cho giá trị theo schema, còn <code>serializedValue</code> cho representation đã tuần tự hóa khi serialization cần được thể hiện. Với JSON body, data value thường rõ hơn; <code>serializedValue</code> đặc biệt hữu ích khi encoding hoặc format wire quan trọng. Các trường ví dụ tương thích phiên bản cũ có hành vi và giới hạn riêng, nên không nên chép cú pháp từ một tài liệu OpenAPI cũ mà không kiểm tra.

Examples không thay thế schema, không bao phủ mọi giá trị hợp lệ, và không chứng minh server trả đúng dữ liệu. Chúng là các trường hợp minh họa hữu ích cho docs, mocks và test case.

## 16. Viết rõ operation trước, tái sử dụng sau

Khi thiết kế một operation mới, khai báo request, response và schema ngay cạnh nơi dùng giúp ta đọc được luồng từ trên xuống. Ban đầu có thể có lặp: ba operation cùng mô tả một lỗi, hoặc nhiều endpoint cùng dùng trường <code>orderId</code>.

Sau khi ý nghĩa ổn định, gom các cấu trúc thật sự dùng chung vào <code>components</code>. Nếu tối ưu quá sớm, người đọc phải nhảy qua nhiều file hoặc tầng tham chiếu trước khi hiểu một operation đơn giản. DWA2 đặt ba bước theo thứ tự: mô tả operation HTTP khi nhóm đang thiết kế giao diện; mô tả model dữ liệu của input/output; cuối cùng tối ưu tài liệu bằng cách gom schema, parameter và response lặp lại. Hai bước đầu có thể diễn ra song song với việc thiết kế API. Đừng đưa OpenAPI vào phân tích nhu cầu trước khi xác định capability; và đừng để việc tối ưu cấu trúc YAML thay thế cuộc trao đổi về consumer. Với kinh nghiệm, ta có thể dùng reference sớm hơn, nhưng vẫn giữ mạch đọc được.

Tái sử dụng chỉ có ích khi nó diễn tả cùng một khái niệm. Hai response tình cờ có cùng vài field nhưng ý nghĩa khác nhau không nhất thiết nên dùng chung schema.

## 17. <code>$ref</code> nối một chỗ dùng với định nghĩa

Một <code>$ref</code> như <code>#/components/schemas/Product</code> là một URI reference trỏ tới một giá trị trong tài liệu OpenAPI. Dấu <code>#</code> mở đầu fragment và ở đây bắt đầu từ gốc document; các đoạn sau dấu gạch chéo đi lần lượt qua object <code>components</code>, object <code>schemas</code>, rồi khóa <code>Product</code>. Ở trang 202, sách dùng đúng một reference này cho body của cả response tạo sản phẩm và response đọc một sản phẩm. Hai operation vì thế cùng nói về một kiểu Product, thay vì giữ hai bản schema có thể lệch nhau.

<code>components.schemas</code> là nơi đặt các schema có tên để nhiều operation dùng lại. Chỉ khai báo schema ở đó chưa làm operation nào nhận hoặc trả kiểu ấy; nó có hiệu lực trong hợp đồng khi một vị trí như <code>requestBody.content.application/json.schema</code> hoặc <code>responses.&lt;status&gt;.content.application/json.schema</code> tham chiếu tới nó. Tên component là khóa trong tài liệu, không tự trở thành property của JSON gửi qua mạng.

Reference nội bộ dùng JSON Pointer để tìm đúng giá trị. Dấu gạch chéo tách các token trong đường dẫn; nếu chính tên khóa có ký tự <code>/</code> hoặc <code>~</code>, JSON Pointer mã hóa chúng lần lượt thành <code>~1</code> và <code>~0</code>. Vì vậy, đường dẫn tới khóa có tên <code>price/usd</code> phải dùng token <code>price~1usd</code>. Đây là escape của JSON Pointer, không phải escape chuỗi URL tùy ý. Reference tới tài liệu bên ngoài là URI tương đối hoặc tuyệt đối; công cụ phân giải nó dựa trên base URI và các quy tắc dialect của tài liệu. Đổi vị trí file, tên component hoặc cấu hình base có thể làm reference hỏng dù schema đích chưa đổi.

Có hai vị trí dễ bị gọi chung là “ref” nhưng không nên đánh đồng. Trong một <em>Reference Object</em> dùng ở chỗ như response hoặc parameter, OpenAPI áp dụng quy tắc của Reference Object. Trong một <em>Schema Object</em>, <code>$ref</code> là keyword của JSON Schema. Do đó, đừng áp quy tắc của Reference Object lên schema, hoặc thêm một keyword cạnh <code>$ref</code> rồi nghĩ rằng nó sẽ ghi đè schema đích. Khi cần kết hợp các điều kiện schema, hãy dùng logic composition đã giải thích ở §19 và kiểm tra theo đúng dialect.

Tham chiếu giúp ta sửa một định nghĩa tại một chỗ, nhưng thay đổi ở đó có thể tác động tới mọi operation dùng nó. Trước khi đổi component, hãy rà các request, response và consumer đang trỏ tới nó. Đừng nhầm <code>$ref</code> với YAML anchor: anchor chỉ giúp tái sử dụng cú pháp YAML; <code>$ref</code> có ý nghĩa URI và được công cụ OpenAPI/JSON Schema phân giải.

Chương 17 đưa việc tái sử dụng xuống tận một property khi nhiều nơi thật sự cùng dùng một định nghĩa. Nếu <code>Product.properties.id</code> là schema chuẩn cho mã sản phẩm, ta có thể tham chiếu đúng property đó từ summary và path parameter thay vì tạo thêm một component <code>ProductId</code> chỉ để tránh lặp vài dòng:

~~~yaml
components:
  schemas:
    Product:
      type: object
      properties:
        id:
          title: ProductId
          description: Mã định danh duy nhất của sản phẩm
          type: string
    ProductSummary:
      type: object
      properties:
        id:
          $ref: '#/components/schemas/Product/properties/id'
paths:
  /products/{productId}:
    get:
      parameters:
        - name: productId
          in: path
          required: true
          schema:
            $ref: '#/components/schemas/Product/properties/id'
~~~

Đây là deep reference: fragment đi qua <code>components.schemas.Product.properties.id</code> thay vì dừng ở một schema cấp cao. Cách này tránh sinh hàng loạt component nhỏ như <code>OrderId</code> hay <code>ResourceId</code> nếu chúng chỉ lặp lại cùng một định nghĩa. Dùng nó khi property được tham chiếu thực sự là nguồn chuẩn và cùng ý nghĩa ở mọi nơi; nếu một mã có quy tắc, định dạng hoặc ý nghĩa khác, hãy giữ schema riêng. Deep reference cũng phụ thuộc vào cấu trúc bên trong schema: đổi tên hoặc di chuyển property sẽ làm các chỗ tham chiếu tới nó cần được cập nhật.

Mô tả gần một <code>$ref</code> cũng phụ thuộc vị trí và phiên bản. Chương 17 dùng description cạnh tham chiếu để nói rõ một số tiền là “giá sản phẩm” hay “tổng đơn hàng”. OpenAPI 3.0 không hỗ trợ cách ghi đè description đó trong ví dụ của sách; công cụ có thể bỏ qua hoặc báo lỗi. Trong OAS 3.1 trở lên, Schema Object dựa trên JSON Schema nên các keyword bên cạnh <code>$ref</code> được xử lý theo dialect đã chọn; description bổ sung ngữ cảnh, không ghi đè các constraint. Một Reference Object nằm ở vị trí khác và có quy tắc <code>summary</code>/<code>description</code> riêng. Hãy pin phiên bản, kiểm tra renderer/generator thực tế và chỉ dùng một lớp ghép như <code>allOf</code> nếu nhóm chấp nhận độ phức tạp tăng thêm.

## 18. Schema tái sử dụng nằm trong <code>components.schemas</code>

Một resource đầy đủ thường là điểm xuất phát để nhìn thấy toàn bộ dữ liệu của sản phẩm, chứ không phải payload thích hợp cho mọi operation. Sách lấy <code>Product</code> làm resource model rồi tách ra các hình dạng nhỏ hơn theo việc consumer cần làm:

| Schema | Dữ liệu giữ lại | Operation dùng |
| --- | --- | --- |
| <code>Product</code> | Resource đầy đủ, gồm cả <code>productReference</code> và <code>dateAdded</code> do hệ thống quản lý | Response đọc một sản phẩm hoặc response sau khi tạo |
| <code>ProductCreationOrReplacement</code> | Các trường consumer được phép gửi; bỏ <code>productReference</code>, <code>dateAdded</code> và <code>supplier.name</code> | Request body cho POST và PUT |
| <code>ProductSummary</code> | Một phần nhỏ cần để liệt kê sản phẩm, như reference, tên, category và giá | Mỗi phần tử trong response tìm kiếm sản phẩm |

Khi tạo <code>ProductCreationOrReplacement</code>, ta bỏ field do implementation quản lý khỏi cả <code>properties</code> lẫn danh sách <code>required</code>. Quy tắc này cũng áp dụng ở object lồng: Supplier gửi lên chỉ cần <code>supplierCode</code>, nên <code>name</code> bị bỏ khỏi cả schema con lẫn required list riêng của Supplier. Danh sách required của Product không tự truyền xuống Supplier; mỗi object kiểm tra các property trực tiếp của nó.

Cách đơn giản trong ví dụ sách là sao chép schema Product rồi loại field không phù hợp. Nó giữ được tiến độ khi contract còn đang hình thành, nhưng hai bản sao có thể trôi khác nhau khi Product đổi. Ở bước tối ưu, ta có thể cân nhắc một mô hình đọc–ghi chung hoặc cách composition phù hợp. Đừng gộp request và response chỉ để giảm vài dòng: nếu server sở hữu identifier hay timestamp, một write schema tách riêng thể hiện đúng quyền của consumer hơn. Cũng đừng tách mọi object nhỏ thành component ngay từ đầu; schema chỉ nên dùng chung khi nó có cùng ý nghĩa và đủ ổn định.

Trình tự quan trọng ở đây là: thiết kế capability và use case trước, mô tả resource/HTTP cùng model dữ liệu sau đó, rồi mới tối ưu cách biểu diễn chúng trong OpenAPI. Hình 17.1 tách ba việc ấy thành các lượt để ta không vừa quyết định API cần làm gì, vừa lo YAML nên được gom ra sao. Khi hình dạng dữ liệu còn đổi, bản sao tạm thời có thể dễ đọc và dễ thảo luận hơn một mạng tham chiếu hoặc composition. Sau khi hiểu các operation và model, hãy làm một lượt riêng để tìm phần lặp, chọn schema chuẩn và gom chúng lại. Nhóm đã quen với kỹ thuật này có thể tối ưu ngay trong lúc viết, miễn là vẫn giữ rõ ranh giới giữa quyết định về API và cách tổ chức document.

Array có thể kết hợp schema inline với schema tham chiếu. Trong response tìm kiếm, kiểu “danh sách sản phẩm” được viết inline bằng <code>type: array</code>; <code>items</code> trỏ tới schema <code>ProductSummary</code>. Như vậy, tên và cấu trúc phần tử được tái sử dụng, còn việc response là một danh sách vẫn hiển thị ngay tại operation. Danh sách rỗng vẫn là array hợp lệ nếu schema không đặt giới hạn số phần tử; muốn bắt buộc có ít nhất một phần tử phải thêm <code>minItems</code>. Một property lồng như <code>Product.supplier</code> cũng có thể trỏ tới component <code>SupplierSummary</code> thay vì lặp lại object inline.

Reference giảm sao chép và nguy cơ các bản giống nhau bị chỉnh lệch, nhưng cũng làm một thay đổi chung lan tới nhiều vị trí. Chọn ranh giới theo câu hỏi “đây có phải cùng một khái niệm trong các operation này không?” trước khi chọn theo câu hỏi “có tiết kiệm YAML không?”.

## 19. Composition có nghĩa logic; <code>allOf</code> không phải phép ghi đè field

JSON Schema <code>allOf</code> nghĩa một instance phải hợp lệ với tất cả schema con. Nó không phải cơ chế “schema sau ghi đè schema trước” như một số merge config. Tài liệu có thể dùng nó để đặt một tập field chung cạnh field mở rộng, nhưng cần kiểm tra combined schema dưới đúng dialect.

<code>oneOf</code> yêu cầu instance khớp đúng một nhánh; <code>anyOf</code> cho phép khớp một hay nhiều nhánh. Nếu một response có nhiều dạng, một field discriminator rõ ràng giúp consumer chọn nhánh; chỉ đưa một danh sách schema vào spec mà không nói cách phân biệt sẽ khó dùng.

Composition giúp giảm lặp nhưng có chi phí: tool có thể render khó hiểu, lỗi validate khó định vị và constraint trong nhiều tầng khó theo dõi. Với schema nhỏ dùng một lần, inline thường rõ hơn. Với cấu trúc có tên nghiệp vụ và lặp ổn định, component thường dễ hiểu hơn.

Cuối p457, sách nhấn mạnh một giới hạn thực tế: nếu phải lồng nhiều lớp <code>allOf</code> chỉ để xóa hết mọi dòng lặp, document có thể khó đọc và khó sinh code hơn. Một ít lặp đôi khi dễ bảo trì hơn cấu trúc đã tối ưu quá tay. Các keyword như <code>anyOf</code> và <code>oneOf</code> cũng tăng khả năng biểu đạt nhưng có thể làm schema phức tạp; hãy thử với validator, renderer và generator thật của dự án trước khi chuẩn hóa mẫu.

Một ví dụ của chương 17 là dựng schema đầy đủ từ schema tóm tắt đã có. Thay vì chép lại các field của <code>ProductSummary</code>, schema <code>Product</code> tham chiếu nó rồi khai báo phần còn lại:

~~~yaml
components:
  schemas:
    ProductSummary:
      type: object
      required: [productReference, name]
      properties:
        productReference:
          type: string
        name:
          type: string
    Product:
      allOf:
        - $ref: '#/components/schemas/ProductSummary'
        - type: object
          required: [dateAdded]
          properties:
            dateAdded:
              type: string
              format: date-time
            description:
              type: string
~~~

Có thể đọc <code>Product</code> như giao của hai điều kiện: instance phải hợp lệ theo <code>ProductSummary</code> và đồng thời theo schema inline còn lại. Nhờ đó, thay đổi một field chung không buộc ta sửa bản sao ở nhiều nơi. Nhưng đây không phải phép kế thừa hay ghi đè: nếu hai nhánh đặt constraint mâu thuẫn, schema kết hợp có thể không chấp nhận instance nào. Trước khi dùng mẫu này, hãy kiểm tra cả các field bắt buộc, constraint object và cách tool hiển thị kết quả.

## 20. <code>readOnly</code>, <code>writeOnly</code> và mô hình đọc-ghi

Một resource có thể có field chỉ xuất hiện trong response, như <code>id</code> hoặc <code>createdAt</code>; <code>readOnly</code> mô tả hướng đó. Field chỉ gửi lên, như mật khẩu lúc đăng ký, có thể được đánh dấu <code>writeOnly</code>. Những thuộc tính này giúp công cụ hiểu mô hình tốt hơn, nhưng không thay authorization, xử lý secrets hoặc logic kiểm tra.

Dùng một schema chung có thể giảm lặp trong các resource thật sự được gửi lại đầy đủ. Nhưng nếu request là lệnh tạo còn response là resource có trạng thái do server quản lý, tách hai schema thường thể hiện contract chính xác hơn. Trước khi dùng flag để “che” field, kiểm tra kết quả generator và validator; đừng dựa vào việc mọi tool sẽ bỏ field đúng như server cần.

Ví dụ, server tạo <code>id</code>, còn consumer gửi <code>code</code> khi tạo hoặc thay thế sản phẩm:

~~~yaml
Product:
  type: object
  properties:
    id:
      type: string
      readOnly: true
    code:
      type: string
      writeOnly: true
    name:
      type: string
~~~

Ý định là <code>id</code> thuộc phía response còn <code>code</code> thuộc phía request. Khi input và output chỉ khác vài field, một model chung cho phép client đọc resource rồi gửi lại nó trong PUT sau khi sửa phần mình có quyền đổi; <code>readOnly</code>/<code>writeOnly</code> đánh dấu những field theo hướng đó. Nhưng đây là metadata của schema, không phải hàng rào bảo mật hay đoạn code tự lọc field. OAS 3.0 quy định required cho read-only có hiệu lực ở response, còn write-only ở request. OAS 3.2 giải thích đây là annotation và cho phép validator xét hướng đọc/ghi; đặc biệt, server có thể bỏ qua read-only field trong PUT thay vì bắt client xóa field khỏi representation. Vì vậy hãy pin OAS và validator, rồi kiểm tra hành vi cụ thể của generator/server. Nếu input và output khác nhau nhiều, schema riêng thường rõ hơn một mô hình chung nhiều ngoại lệ.

## 21. Tái sử dụng parameter, request body, response và header

<code>components.parameters</code> hữu ích cho những parameter lặp đúng cùng tên, vị trí, serialization và ý nghĩa. Parameter khai báo ở cấp path áp dụng cho mọi operation tại path đó; component parameter phù hợp khi nhiều path dùng cùng định nghĩa.

Parameter đặt trong Path Item chỉ áp dụng cho các operation dưới đúng path ấy. Nó không phải chỗ khai báo một parameter tự động áp dụng cho mọi path của API; nếu mọi endpoint đều cần version header, ta vẫn phải tham chiếu parameter dùng chung ở các path hoặc operation cần nó. Một parameter ở operation có thể bổ sung hoặc ghi đè parameter cùng tên-vị trí ở path, nhưng không thể xóa parameter kế thừa. Đây là cách tránh vô tình bỏ một điều kiện chung khỏi một method.

~~~yaml
components:
  parameters:
    ApiVersion:
      name: Version
      in: header
      required: true
      schema:
        type: string
        const: "2"
paths:
  /products/{productId}:
    parameters:
      - $ref: '#/components/parameters/ApiVersion'
    get: {responses: {"200": {description: Product returned}}}
    put: {responses: {"204": {description: Product replaced}}}
~~~

Nếu mọi path đều cần cùng header, component giúp các chỗ khai báo dùng cùng schema, nhưng vẫn phải gắn nó vào các path liên quan. <code>const</code> mô tả giá trị được hợp đồng chấp nhận; server và validator phải thực sự kiểm tra nó.

<code>components.requestBodies</code> và <code>components.responses</code> có thể chuẩn hóa body hoặc response dùng chung. <code>components.headers</code> mô tả header lặp lại. Mỗi operation vẫn khai báo status code trong <code>responses</code>; component response tái sử dụng mô tả response object, không thay status của operation.

Một nhóm query parameter cũng có thể được gom thành object parameter thay vì khai báo <code>next</code> và <code>limit</code> riêng ở từng endpoint:

~~~yaml
components:
  parameters:
    Pagination:
      name: pagination
      in: query
      description: Nhóm cursor và kích thước trang; tên pagination không xuất hiện trong query string.
      style: form
      explode: true
      schema:
        type: object
        properties:
          next:
            type: string
            description: Cursor của trang kế tiếp
          limit:
            type: integer
            description: Số phần tử tối đa trong trang
paths:
  /products:
    get:
      parameters:
        - $ref: '#/components/parameters/Pagination'
      responses:
        "200": {description: Product page returned}
~~~

Với cách serialize <code>form</code> và <code>explode: true</code>, các property được gửi thành những query parameter riêng như <code>?next=cursor123&amp;limit=10</code>; chuỗi <code>pagination</code> chỉ là tên trong tài liệu, không phải một key bọc quanh object. Cách này giúp gom một nhóm tham số dưới một reference, nhưng ít công cụ trình bày rõ và không phải API nào cũng dùng được cùng kiểu pagination. Kiểm tra URL mà client thực tế sinh ra.

Request body dùng chung đặt trong <code>components.requestBodies</code>, còn mỗi operation tham chiếu component ấy. Ví dụ, POST tạo sản phẩm và PUT thay thế sản phẩm có thể dùng cùng một request body Product. Ở reference của PUT, description riêng có thể nói rằng consumer được gửi representation đầy đủ mà GET trả về; các field ngoài phần cập nhật sẽ bị bỏ qua theo hợp đồng. Description làm rõ ý nghĩa tại operation, nhưng handler vẫn phải triển khai quy tắc này.

~~~yaml
components:
  requestBodies:
    ProductCreateOrReplace:
      description: Product information
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Product'
paths:
  /products:
    post:
      requestBody:
        $ref: '#/components/requestBodies/ProductCreateOrReplace'
  /products/{productId}:
    put:
      requestBody:
        description: Chấp nhận representation Product đầy đủ từ GET; field ngoài phần cập nhật được bỏ qua.
        $ref: '#/components/requestBodies/ProductCreateOrReplace'
~~~

Response header tái sử dụng có tên component riêng, nhưng tên header gửi trên HTTP vẫn phải được ghi ở operation. Ví dụ component <code>ResourceLocation</code> có thể được gắn dưới header <code>Location</code> trong response 201. Không đặt request header trong <code>components.headers</code>; request header là parameter có <code>in: header</code> và được tái sử dụng dưới <code>components.parameters</code>. Với response header, key trong <code>headers</code> phải là tên header thật; không thể dùng tên component làm tên wire header.

Response component cũng có thể tham chiếu schema, header hoặc một response component chung khác. Status HTTP vẫn nằm ở khóa của operation như <code>responses.404</code>; reusable response không mang status riêng. Nhờ ghép một <code>ResourceNotFound</code> chung với <code>ProductNotFound</code> có description theo ngữ cảnh, ta dùng lại body lỗi mà vẫn nói rõ resource nào không tìm thấy. Chỉ làm vậy khi status, body và header thực sự tương thích giữa các operation.

Chương 17 minh họa một thư viện OpenAPI dùng chung cho response <code>404</code> và các parameter phân trang chuẩn, để nhiều document không phải chép đi chép lại cùng một cấu trúc. Hãy chỉ chia sẻ khi các API thật sự cùng ý nghĩa: một response lỗi chung có thể tái sử dụng status và body, còn operation vẫn nên mô tả điều kiện cụ thể khiến lỗi đó xảy ra. Với parameter phân trang, thống nhất tên, kiểu, serialization và ý nghĩa giúp client không phải học một quy ước mới ở từng endpoint.

Tái sử dụng lỗi chung cần giữ thông tin đủ cụ thể. Nếu mọi lỗi đều bị ép thành một schema mơ hồ, consumer khó biết nên sửa request, đăng nhập lại hay thử sau. Phần này liên kết với [mô hình lỗi API](/vi/notes/go/api-errors-and-problem-details/): component dùng chung nên giữ cùng semantics, còn mỗi operation cần nói nó có thể trả lỗi đó trong điều kiện nào.

Với lỗi bảo mật, contract cần phân biệt đúng tình huống: token thiếu, hết hạn hoặc không hợp lệ thường trả <code>401</code>; token hợp lệ nhưng thiếu scope hoặc người dùng thiếu quyền có thể trả <code>403</code>. Nếu tiết lộ resource có tồn tại là rủi ro, <code>404</code> có thể che thông tin ấy. Hình 12.14 cho thấy response description của <code>GET /accounts/{accountId}</code> nên nói rõ điều kiện mà implementer cần xử lý: 401 khi access token thiếu/hết hạn/sai kiểu; 403 khi consumer thiếu scope hoặc người dùng là cố vấn không phụ trách account; 404 nếu account không tồn tại hoặc người gọi không có quyền biết nó tồn tại. Description này hướng dẫn implementer, không phải message sẽ được gửi nguyên văn cho caller. Chỉ ghi “Forbidden” thì vừa chung chung, vừa dễ dẫn tới một implementation xử lý sai điều kiện.

Server error <code>500</code> nên dùng nội dung tổng quát, không tiết lộ tên máy chủ, địa chỉ IP, database, mã lỗi nội bộ hay stack trace. Hình 12.13 đối chiếu lỗi PostgreSQL kèm IP nội bộ với một response <code>application/problem+json</code> an toàn hơn; <code>instance</code> có thể là URI tương đối như <code>/unexpected-errors/12345</code> để nhận diện một lần xảy ra và tra log, không cần mở endpoint công khai chứa chi tiết đó. RFC 9457 cũng nhắc rằng Problem Details là giao diện lỗi cho client, không phải công cụ debug implementation; đặc biệt cần rà soát <code>detail</code> để tránh lộ thông tin hệ thống hoặc riêng tư.

Schema response lỗi giúp hợp đồng chính xác hơn. Trong Hình 12.15, schema <code>UnexpectedError</code> dùng <code>const</code> để cố định status, type và title; <code>pattern</code> giới hạn hình dạng của <code>detail</code> và <code>instance</code>, còn <code>example</code> cùng <code>description</code> giúp implementer hiểu regex và ý nghĩa URI. Từng operation tham chiếu schema bằng <code>$ref</code> trong response 500 để dùng chung cùng một hợp đồng.

Đây là phiên bản chặt hơn của ý tưởng đó, có thêm <code>required</code> và <code>additionalProperties: false</code> để buộc các field phải có và từ chối field ngoài dự kiến. Hình trong sách không khai báo hai giới hạn này; nếu contract cần chúng, nhóm phải quyết định và ghi rõ:

~~~yaml
paths:
  /accounts/{accountId}:
    get:
      responses:
        "500":
          description: Unexpected server error
          content:
            application/problem+json:
              schema:
                $ref: '#/components/schemas/UnexpectedError'
components:
  schemas:
    UnexpectedError:
      type: object
      required: [status, type, title, detail, instance]
      additionalProperties: false
      properties:
        status:
          type: integer
          const: 500
        type:
          type: string
          const: https://api.example.com/unexpected-error
        title:
          type: string
          const: An unexpected error occurred
        detail:
          type: string
          pattern: '^An unexpected error occurred \(reference [0-9]+\)$'
          example: An unexpected error occurred (reference 12345)
        instance:
          type: string
          description: Relative URI identifying this occurrence for support lookup.
          pattern: '^/unexpected-errors/[0-9]+$'
          example: /unexpected-errors/12345
~~~

JSON Schema định nghĩa <code>const</code> là giá trị duy nhất được chấp nhận; regex của <code>pattern</code> không tự được neo ở đầu/cuối chuỗi nên ví dụ dùng <code>^</code> và <code>$</code> để ràng buộc toàn bộ giá trị. Một schema chỉ mô tả response được phép; nó không khiến server tuân theo hợp đồng. Vẫn cần đối chiếu response runtime và bảo đảm mọi đường lỗi đều đi qua mapper an toàn. Việc có hoặc không từ chối field bổ sung cũng phải khớp với version và khả năng toolchain đã pin.

## 22. Chia component sang file khác khi có lý do và có kiểm soát

Một OpenAPI library có thể chứa <code>info</code> và <code>components</code> mà không khai báo API operation thực tế. Ví dụ của Chương 17 đặt schema lỗi, pagination parameter, response header và response dùng chung trong một file <code>shared-components.yaml</code> nhưng không có <code>paths</code> hay webhook. File library vẫn phải là tài liệu OpenAPI hợp lệ và chỉnh sửa, kiểm tra độc lập được. Version trong <code>info.version</code> thuộc về library; nó không tự đổi version của API sử dụng library. Một file JSON Schema riêng cũng có thể được validate riêng nếu nó khai báo dialect phù hợp.

Reference ngoài file được giải quyết từ vị trí tài liệu tham chiếu hoặc base URI được thiết lập. Do đó, đổi thư mục, URL hoặc tên file có thể làm hỏng <code>$ref</code> dù nội dung schema không đổi. Một số tool không hỗ trợ split file hoàn chỉnh; bundler có thể ghép tài liệu, nhưng output cần được kiểm tra bằng đúng phiên bản toolchain.

Giá trị reference gồm URI tới file và, nếu cần, JSON Pointer tới component bên trong file:

```yaml
parameters:
  - $ref: ./shared-components.yaml#/components/parameters/Pagination
```

Phần <code>./shared-components.yaml</code> chỉ nơi chứa thư viện; fragment sau dấu <code>#</code> đi tới parameter cần dùng. Reference tương đối không được tính từ thư mục terminal đang chạy lệnh, mà từ base URI theo quy tắc của OpenAPI và dialect schema đã chọn. Dời file có thể đổi URI đích; dùng <code>$self</code> hoặc <code>$id</code> cũng có thể ảnh hưởng base của schema. Vì vậy hãy giữ các file ở vị trí có thể dự đoán, pin phiên bản thư viện và xác nhận validator, bundler, editor cùng resolve một reference như nhau. [OpenAPI 3.2.1 giải thích cách xác lập base URI](https://spec.openapis.org/oas/v3.2.1.html#establishing-the-base-uri).

Schema JSON độc lập có thể được tham chiếu tới gốc file, chẳng hạn <code>./schemas/error.json</code>, thay vì một component trong OpenAPI document. File phải là một JSON Schema document hợp lệ và dùng dialect mà consumer hiểu. Sách khuyên lưu file JSON vì nhiều OpenAPI editor xử lý JSON Schema độc lập chưa tốt; đây là lưu ý tương thích công cụ, không có nghĩa JSON Schema chỉ được viết bằng JSON. Có thể viết schema trong YAML khi toàn bộ toolchain hỗ trợ nó, nhưng một file thư viện không hoàn chỉnh, chỉ chứa vài field rời, sẽ không validate độc lập được.

Component library giúp giữ cấu trúc nhất quán giữa nhiều API, nhưng thay đổi phá tương thích trong thư viện có thể ảnh hưởng mọi API dùng nó. Hãy version hóa library, rà impact graph và pin dependency; “dùng chung” làm tăng phạm vi tác động chứ không làm mất nó. Sách lưu ý rằng trong OpenAPI 3.1, security scheme được nối theo tên ở Security Requirement thay vì dùng cùng lối <code>$ref</code> như schema/response. OpenAPI 3.2.1 hiện cho phép khai báo security scheme bằng Reference Object và Security Requirement có thể trỏ theo tên hoặc URI; khi nâng version, kiểm tra hỗ trợ của tool và quy tắc phân giải trước khi thay đổi library. Đây là chỗ mà hướng dẫn trong sách phụ thuộc vào phiên bản.

## 23. Đưa spec vào quy trình phát triển mà không nhầm việc của tool

OpenAPI có thể nuôi nhiều bước khác nhau:

- editor giúp tác giả kiểm tra cú pháp;
- validator kiểm tra document có hợp lệ với version đã chọn;
- linter kiểm tra quy ước của tổ chức;
- renderer tạo tài liệu cho người đọc;
- mock giúp consumer thử flow trước khi server hoàn tất;
- generator sinh client, server boilerplate hoặc type;
- test đối chiếu request/response thật với hợp đồng.

Mỗi tool trả lời một câu hỏi riêng. Linter có thể từ chối operation thiếu <code>operationId</code>, nhưng không biết API có đáp ứng use case người dùng không. Mock có thể dựa vào examples, nhưng không thực hiện side effect thật. Code generator sinh type từ schema, nhưng không tự đảm bảo mọi response runtime thỏa schema.

Ghim phiên bản OAS, dialect, validator, linter, generator, plugin và config. Lệnh dùng <code>latest</code> có thể đổi output giữa hai lần build. Nếu dùng remote <code>$ref</code>, lưu ý supply chain và reproducibility; vendoring hoặc bundling đã kiểm tra giúp build dùng cùng đầu vào.

Khi chọn editor, ưu tiên công cụ hiển thị được cả source lẫn tài liệu đã render, kiểm tra cú pháp ngay khi sửa và hỗ trợ chính xác OAS version của project. GUI có thể giúp người review không phải đọc toàn bộ YAML; chế độ hiển thị cạnh nhau giúp họ so cấu trúc với kết quả consumer nhìn thấy. Tuy vậy, phần render đẹp không chứng minh schema đúng, API dễ dùng hay server tuân thủ contract. Các tên editor và mức hỗ trợ trong sách phản ánh thời điểm xuất bản; trước khi dùng, kiểm tra phiên bản hiện hành và thử một document đại diện của dự án.

### Viết guideline OpenAPI thành điều nhóm có thể áp dụng

Một quy tắc có ích cần nói rõ **dùng thư viện nào**, **đặt ở đâu**, **dùng trong trường hợp nào** và **tại sao**. Chẳng hạn, nhóm có thể yêu cầu mọi API lấy pagination parameter từ component library đã version hóa; khi trỏ đến schema cho resource ID thì dùng deep reference tới schema canonical thay vì tạo nhiều schema con chỉ bọc một field. Cách này giúp các API dùng cùng một định nghĩa, nhưng chỉ hiệu quả nếu file được tìm thấy, component còn tương thích và người viết hiểu lúc nào quy tắc áp dụng.

Linter có thể tự kiểm tra những điều nhìn thấy trong document như reference có đúng vị trí, component có tồn tại, hoặc operation dùng tên parameter thống nhất. Lỗi nên chỉ ra chỗ sai và gợi ý sửa; ngoại lệ cần được giải thích để nhóm biết đó là quyết định có chủ ý. Linter không xác định được một API có giải quyết đúng nhu cầu người dùng hay việc dùng schema chung có làm hai resource mất đi khác biệt thật hay không. Những quyết định đó vẫn cần review thiết kế. Quy trình xây và tiến hóa guideline ở [bài về guideline và thiết kế review](/vi/notes/go/api-guidelines-linting-and-design-reviews/) giải thích phần governance rộng hơn; ở đây ta tập trung vào quy tắc gắn với OpenAPI.

## 24. Trong Go, generated DTO không phải domain model

Code sinh từ OpenAPI có thể giảm việc viết lặp các struct transport, router signature hoặc client interface. Nó vẫn là code phục vụ ranh giới HTTP. Trong handler, decode và kiểm tra các điều kiện thuộc protocol/request; sau đó chuyển dữ liệu sang command hoặc input của service.

Service/usecase xác minh quy tắc nghiệp vụ như sản phẩm có thể bán, customer có quyền đặt hàng, giá có hiệu lực và tồn kho còn đủ. Model truyền qua mạng chỉ giữ dữ liệu và tag cần thiết; không đặt status transition hay business validation lên DTO. Nếu generator tạo server wrapper, hãy đọc code thật để biết nó có kiểm tra schema runtime hay chỉ parse JSON.

Generated code là đầu ra của một tool có version và config. Review diff sau khi đổi spec hoặc generator; không sửa file generated rồi kỳ vọng thay đổi đó tồn tại sau lần sinh kế tiếp. Các lỗi cần bảo vệ bằng test có hành vi: handler từ chối request sai contract, service từ chối điều kiện nghiệp vụ, response không để lộ field nội bộ.

## 25. Bốn lớp kiểm tra làm lộ bốn kiểu lệch

Giả sử schema nói <code>quantity</code> có <code>minimum: 1</code>, còn server chấp nhận <code>0</code>. Một spec parser có thể thấy file hợp lệ. Một JSON Schema validator có thể kết luận payload có số lượng 0 không hợp schema. Nhưng nếu server không gọi validator hoặc không có kiểm tra ở service, request vẫn được xử lý.

Dùng các lớp kiểm tra tương ứng:

| Lớp | Câu hỏi | Ví dụ phát hiện |
| --- | --- | --- |
| Parse/validate OpenAPI | Tài liệu có cấu trúc đúng theo version và reference không? | Thiếu path parameter, <code>$ref</code> hỏng, field sai vị trí |
| Validate instance/example | Payload có thỏa schema không? | Số lượng 0, thiếu <code>customerId</code>, ngày sai format |
| Contract/integration test | Server đang chạy có chấp nhận/trả đúng representation không? | Server trả <code>200</code> thay vì <code>201</code>, body thiếu field đã hứa |
| Test nghiệp vụ | Hành động có đúng theo trạng thái và quy tắc domain không? | Đặt hàng khi hết hàng vẫn được chấp nhận |

Có thể thêm diff tool để cảnh báo thay đổi tương thích, nhưng diff không biết consumer nào đang dựa vào hành vi cụ thể. Cần review người thật cho semantics, rollout và tác động lên client.

## 26. Theo một hợp đồng đặt hàng từ request tới response

Đoạn rút gọn dưới đây ghép hai operation và các schema dùng chung. Nó minh họa tài liệu OpenAPI 3.2.1 theo dialect URI được công bố tại thời điểm rà soát; trước khi dùng trong dự án, xác nhận toolchain đang hỗ trợ phiên bản này.

```yaml
openapi: 3.2.1
jsonSchemaDialect: 'https://spec.openapis.org/oas/3.2/dialect/2026-02-26'
info:
  title: Order API
  version: 1.4.0
paths:
  /orders:
    post:
      operationId: createOrder
      summary: Create an order
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateOrderRequest'
            examples:
              twoItems:
                summary: An order with two products
                dataValue:
                  customerId: cus_82
                  items:
                    - productId: book-17
                      quantity: 2
                    - productId: pen-4
                      quantity: 1
      responses:
        "201":
          description: Order created
          headers:
            Location:
              description: URI of the created order
              required: true
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        "400":
          description: The request violates the documented input constraints
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ApiProblem'
  /orders/{orderId}:
    parameters:
      - $ref: '#/components/parameters/OrderId'
    get:
      operationId: getOrder
      summary: Read an order
      responses:
        "200":
          description: The order exists
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        "404":
          $ref: '#/components/responses/OrderNotFound'
components:
  parameters:
    OrderId:
      name: orderId
      in: path
      required: true
      schema:
        type: string
        minLength: 1
  schemas:
    CreateOrderRequest:
      type: object
      required: [customerId, items]
      properties:
        customerId:
          type: string
          minLength: 1
        items:
          type: array
          minItems: 1
          items:
            $ref: '#/components/schemas/OrderLine'
    OrderLine:
      type: object
      required: [productId, quantity]
      properties:
        productId:
          type: string
          minLength: 1
        quantity:
          type: integer
          minimum: 1
    Order:
      type: object
      required: [id, customerId, items, status]
      properties:
        id:
          type: string
        customerId:
          type: string
        items:
          type: array
          items:
            $ref: '#/components/schemas/OrderLine'
        status:
          type: string
          enum: [pending, paid, fulfilled, cancelled]
    ApiProblem:
      type: object
      required: [code, message]
      properties:
        code:
          type: string
        message:
          type: string
  responses:
    OrderNotFound:
      description: No order exists for this identifier
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/ApiProblem'
```

Request body bắt buộc, object cần cả <code>customerId</code> và <code>items</code>. Mỗi item cần product và số nguyên quantity dương. Example đáp ứng các constraint đó. Response <code>201</code> mô tả resource được tạo và header <code>Location</code> bắt buộc; response <code>GET</code> dùng lại schema resource, còn <code>404</code> tham chiếu response dùng chung.

Tài liệu này nêu hình dạng và kỳ vọng ở giao thức. Nó không chứng minh order service tính lại giá sản phẩm, kiểm tra quyền hay lượng tồn. Những kiểm tra đó thuộc ứng dụng; test cần đi qua hành vi handler/service.

## 27. So sánh hợp đồng với server bằng một điều kiện thay đổi

Với request mẫu có <code>quantity: 2</code>, schema chấp nhận payload và server có thể xử lý. Giờ đổi đúng một điều kiện: client gửi <code>quantity: 0</code>.

Nếu schema giữ <code>minimum: 1</code> nhưng handler chỉ gọi <code>json.Decoder.Decode</code>, spec validator sẽ từ chối ví dụ này còn decoder không tự áp JSON Schema constraint. Server có thể tạo order line với số lượng 0. Đây là một khoảng lệch giữa mô tả và runtime.

Ta có hai cách sửa, tùy hợp đồng dự định:

- Nếu số lượng 0 luôn không hợp lệ, kiểm tra ràng buộc tại request boundary hoặc service, trả lỗi contract đã mô tả, rồi thêm integration test chạy qua handler.
- Nếu hệ thống coi 0 là thao tác xóa dòng hàng, API cần biểu diễn thao tác đó rõ ràng; không nên lén nới <code>minimum</code> rồi để consumer đoán semantics.

Trong cả hai trường hợp, validate file OpenAPI không đủ. Cần một test đưa payload sai qua đúng code path của server và kiểm tra kết quả HTTP cũng như trạng thái nghiệp vụ.

## 28. Tự kiểm tra một OpenAPI document trước khi chia sẻ

Trước khi đưa file cho consumer hoặc generator, hãy theo một operation từ đầu đến cuối:

1. Người dùng đang hoàn thành capability nào? Operation và URL có giúp họ làm việc đó không?
2. Parameter, request body, media type, status, header và response có diễn tả đúng HTTP contract không?
3. Mọi path parameter đã khai báo, đúng tên và bắt buộc chưa?
4. <code>required</code>, <code>null</code>, default, format, enum và example có cùng một ý nghĩa không?
5. Request và response có vô tình cho client quyền đặt field do server sở hữu không?
6. Mỗi <code>$ref</code> có giải được trong đúng dialect/base URI và đúng toolchain không?
7. File được validate, example được kiểm tra, server được đối chiếu bằng test nào?
8. Nếu schema hoặc component chung đổi, consumer và API nào chịu tác động?

### Năm bài tập: kiểm tra resource, input và output

Các bài tập 6.1–6.5 trong sách buộc ta dùng những quy tắc vừa học vào các API nhỏ. Đáp án ở Appendix 18 giải thích vì sao một khai báo sai, chứ không chỉ đưa ra YAML để chép lại.

#### 6.1 — Path template và parameter phải gọi cùng một thứ

Đề bài khai báo path <code>/books/{bookReference}</code> nhưng parameter lại tên <code>bookId</code>. OpenAPI ghép giá trị theo tên placeholder, nên hai tên đó không khớp. Parameter path cũng luôn bắt buộc; phải đặt <code>required: true</code>. Cuối cùng, <code>summary</code> và <code>parameters</code> là thuộc tính của Path Item, nên phải thụt lề ngang cấp với path:

```yaml
paths:
  /books/{bookReference}:
    summary: A book
    parameters:
      - name: bookReference
        in: path
        required: true
        schema:
          type: string
```

Ta cũng có thể đổi placeholder thành <code>{bookId}</code>, miễn tên trong parameter đổi theo. <code>schema</code> ở đây chỉ minh họa kiểu dữ liệu; contract thật nên ràng buộc nó theo định dạng ID mà API chấp nhận.

#### 6.2 — Đưa cả course và instructor vào định danh

Đề bài cần chỉ một course do một instructor cụ thể giảng. Hai path parameter thể hiện đúng cả hai phần của định danh:

```yaml
paths:
  /instructors/{instructorId}/courses/{courseId}:
    parameters:
      - name: instructorId
        in: path
        required: true
        schema: { type: string }
      - name: courseId
        in: path
        required: true
        schema: { type: string }
```

Nếu chỉ dùng <code>/courses/{courseId}</code>, đường dẫn chỉ diễn đạt course. Cách đó có thể hợp lý khi course ID tự nó đã xác định đúng đối tượng; nhưng với yêu cầu bài tập, path cần thể hiện course trong phạm vi instructor.

#### 6.3 — Path chọn trail, query lọc segment

Ta đọc danh sách segment của một trail bằng <code>GET</code>. Trail là resource cần nhận diện nên nằm trong path; độ khó chỉ thu hẹp kết quả nên nằm trong query và có thể bỏ qua:

```yaml
paths:
  /trails/{trailId}/segments:
    get:
      summary: List segments of a trail
      parameters:
        - name: trailId
          in: path
          required: true
          schema: { type: string }
        - name: difficulty
          in: query
          schema:
            type: string
```

Khi consumer không truyền <code>difficulty</code>, operation trả mọi segment của trail theo cách mặc định của API. Khi có giá trị, server lọc danh sách. Query không thay đổi trail hay định danh segment; nó chọn tập kết quả cần xem.

#### 6.4 — Response thành công cũng phải mô tả đủ cách gửi

Listing 6.14 thiếu ba điểm: khai báo <code>hotelId</code> trong path parameters, đặt status code YAML thành chuỗi <code>"200"</code>, và khai báo media type cho response body. Bản sửa tối thiểu:

```yaml
paths:
  /hotels/{hotelId}:
    parameters:
      - name: hotelId
        in: path
        required: true
        schema: { type: string }
    get:
      summary: Get hotel details
      responses:
        "200":
          description: Hotel details successfully retrieved
          content:
            application/json:
              schema: {}
```

<code>schema: {}</code> là placeholder không ràng buộc hình dạng body. Trong API thật, thay nó bằng schema khách sạn để consumer biết response có trường nào. Mô tả rằng thao tác thành công không cho biết body được mã hóa ra sao; <code>content</code> và media type cung cấp phần đó.

#### 6.5 — Tạo destination cần request và kết quả mới được tạo

Destination mới thuộc một travel package, vì vậy path nhận <code>packageId</code>. Dữ liệu destination gửi trong request body; server trả <code>201 Created</code>, header <code>Location</code> trỏ đến resource vừa tạo, và representation của destination trong body:

```yaml
paths:
  /packages/{packageId}/destinations:
    parameters:
      - name: packageId
        in: path
        required: true
        schema: { type: string }
    post:
      summary: Add a new destination to a travel package
      requestBody:
        content:
          application/json:
            schema: {}
      responses:
        "201":
          description: Destination added to the travel package
          headers:
            Location:
              description: URI of the added destination
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema: {}
```

Hai schema rỗng chỉ đánh dấu vị trí dữ liệu, chưa phải mô hình domain. Thay schema request bằng những trường người gọi được phép cung cấp; thay schema response bằng destination đã tạo, thường gồm cả định danh do server cấp. Nếu thao tác không thể thực hiện khi thiếu body, khai báo <code>required: true</code>; không nên để người đọc phải đoán điều đó. Đừng để client tự gửi các field chỉ server mới có quyền quyết định.

**Câu hỏi vận dụng:** Nếu spec bắt <code>quantity &gt;= 1</code> nhưng server chấp nhận <code>0</code>, bước nào phát hiện?

**Trả lời:** Validator schema phát hiện payload không hợp lệ khi kiểm tra instance; nó không bảo đảm server gọi validator. Contract/integration test phải gửi <code>quantity: 0</code> qua handler đang chạy để xác nhận server từ chối. Test nghiệp vụ riêng xác nhận service không tạo hoặc cập nhật đơn với số lượng vô nghĩa. Ba kiểm tra này trả lời ba câu hỏi khác nhau.

### Chương 7: nối schema với operation và tái sử dụng có chủ đích

Ba bài tập tiếp theo đi theo cùng một trình tự: xác định hình dạng dữ liệu, chọn property nào bắt buộc, rồi nối schema với operation bằng <code>$ref</code>. Các schema dưới đây giải thích lời giải theo cấu trúc sách; ràng buộc bổ sung hoặc điều chỉnh HTTP đều được nói rõ.

#### 7.1 — Màn hình 36 × 36 là các array lồng nhau

Mỗi màn hình có <code>id</code> và một ma trận pixel. Ma trận có 36 hàng, mỗi hàng có 36 pixel. Mỗi pixel có mảng RGB, cờ bật/tắt và độ sáng tùy chọn. Tách thành ba schema <code>Screen</code>, <code>Pixels</code> và <code>Pixel</code> giúp nhìn rõ từng lớp:

~~~yaml
components:
  schemas:
    Screen:
      type: object
      required: [id, pixels]
      properties:
        id:
          type: string
        pixels:
          $ref: '#/components/schemas/Pixels'

    Pixels:
      type: array
      minItems: 36
      maxItems: 36
      items:
        type: array
        minItems: 36
        maxItems: 36
        items:
          $ref: '#/components/schemas/Pixel'

    Pixel:
      type: object
      required: [rgb, on]
      properties:
        rgb:
          type: array
          minItems: 3
          maxItems: 3
          items:
            type: integer
            minimum: 0
            maximum: 255
        brightness:
          type: number
          minimum: 0
          maximum: 1
        on:
          type: boolean
~~~

Phải giới hạn cả array ngoài lẫn từng hàng. Nếu chỉ ràng buộc một tầng, tầng còn lại vẫn có thể dài tùy ý. Mảng RGB cũng cần đúng ba số nguyên. Bài tập có ví dụ RGB và khoảng brightness; lời giải trong phụ lục không ràng buộc số phần tử hay giá trị RGB. Giới hạn 0–255 ở đây là quyết định hợp đồng hợp lý cho mỗi kênh màu, nhưng cần đổi nếu thiết bị dùng thang khác. Khoảng brightness 0–1 bao gồm cả hai đầu mút.

Chỉ <code>rgb</code> và <code>on</code> nằm trong <code>Pixel.required</code>, nên pixel có thể không gửi <code>brightness</code>. Ví dụ <code>{"rgb":[10,23,45],"on":true}</code> hợp lệ; thiếu <code>on</code> thì không. Property bắt buộc của object cha không tự làm property của object con trở thành bắt buộc: <code>Screen</code> yêu cầu có <code>pixels</code>, còn Pixel khai báo required riêng.

#### 7.2 — Tìm album kết hợp path, query, array và object lồng

Request mẫu là <code>GET /artists/pink-floyd/albums?releaseYear=1969</code>. Artist nằm trong path vì nó xác định collection album cần xem; năm phát hành thu hẹp collection nên đặt ở query. Response <code>200</code> là một array album, mỗi album có tóm tắt nghệ sĩ chính:

~~~yaml
paths:
  /artists/{artistId}/albums:
    get:
      summary: Search an artist's albums
      parameters:
        - name: artistId
          in: path
          required: true
          schema:
            type: string
        - name: releaseYear
          in: query
          required: false
          schema:
            type: integer
      responses:
        "200":
          description: Albums found
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/AlbumSummary'

components:
  schemas:
    AlbumSummary:
      type: object
      required: [id, name, mainArtist, releaseYear]
      properties:
        id:
          type: string
        name:
          type: string
        mainArtist:
          $ref: '#/components/schemas/ArtistSummary'
        releaseYear:
          type: integer
        comment:
          type: string

    ArtistSummary:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
        name:
          type: string
~~~

Path parameter phải có mặt; <code>releaseYear</code> là query tùy chọn. Trong response mẫu, album <code>More</code> có <code>comment</code>, còn <code>Ummagumma</code> thì không. Vì vậy, <code>comment</code> được khai báo trong <code>properties</code> nhưng không nằm trong <code>required</code>. “Có thể vắng mặt” không đồng nghĩa “có thể là <code>null</code>”: schema này vẫn từ chối null nếu ta không thêm kiểu null.

Vì response là array, mỗi phần tử tuân theo <code>AlbumSummary</code>; nghệ sĩ không có album khớp có thể trả <code>[]</code>. Phụ lục cũng cho phép viết <code>mainArtist</code> thành object inline. Component <code>ArtistSummary</code> hữu ích nếu nhiều nơi dùng cùng một summary hoặc cần tên ổn định cho tham chiếu; nếu chỉ xuất hiện một lần và ngắn, schema inline có thể dễ đọc hơn.

#### 7.3 — Tách resource đầy đủ khỏi model ghi dữ liệu

Payload mẫu có <code>reference</code>, <code>created</code>, <code>title</code> và <code>description</code>. Hệ thống quản lý hai trường đầu; caller chỉ gửi title và description. Response dùng resource đầy đủ, còn request create/replace chỉ nhận field mà caller được phép quyết định:

~~~yaml
components:
  schemas:
    JobOffer:
      type: object
      required: [reference, created, title, description]
      properties:
        reference:
          type: string
        created:
          type: string
          format: date
        title:
          type: string
        description:
          type: string

    JobOfferCreateOrReplace:
      type: object
      required: [title, description]
      properties:
        title:
          type: string
        description:
          type: string

paths:
  /job-offers:
    post:
      summary: Create a job offer
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/JobOfferCreateOrReplace'
      responses:
        "201":
          description: Job offer created
          headers:
            Location:
              description: URI of the new job offer
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/JobOffer'

  /job-offers/{jobOfferReference}:
    parameters:
      - name: jobOfferReference
        in: path
        required: true
        schema:
          type: string
    put:
      summary: Replace a job offer
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/JobOfferCreateOrReplace'
      responses:
        "200":
          description: Job offer replaced
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/JobOffer'
~~~

Cả hai request dùng cùng schema ghi, nên caller không thể đặt <code>reference</code> hay <code>created</code>. Với PUT, path xác định resource; body gửi lại toàn bộ nhóm field mà API cho phép caller thay thế. Vì <code>title</code> và <code>description</code> bắt buộc, thiếu một trong hai làm request không hợp lệ theo contract này. Nếu API cần cập nhật từng phần, hãy thiết kế PATCH với quy tắc rõ ràng cho field vắng mặt và null, thay vì âm thầm nới lỏng PUT.

Phụ lục của sách cũng gán <code>201</code> cho PUT. Status đó phù hợp nếu PUT tạo resource đích chưa tồn tại. Khi thay thế resource đã tồn tại, RFC 9110 quy định <code>200</code> nếu trả representation hoặc <code>204</code> nếu không có response body. Ví dụ này dùng <code>200</code>; nếu API hỗ trợ upsert, hãy mô tả riêng nhánh tạo mới với <code>201</code>. POST tạo resource có thể trả <code>Location</code> để chỉ resource vừa tạo.

### Bốn bài tập Chương 17: tái sử dụng mà vẫn giữ đúng nghĩa

Sách đưa các OpenAPI document nhỏ để người đọc tự tối ưu rồi đối chiếu Appendix 18. Note giải thích lựa chọn trong đáp án 17.1–17.3 và giữ rõ phần nào là khuyến nghị mở rộng của note. Mục tiêu không phải biến mọi dòng lặp thành component: chỉ tách khi phần dùng chung thật sự có cùng nghĩa.

#### 17.1 — Chỉ dùng chung response có cùng ý nghĩa

Listing 17.21 khai báo <code>GET /authors</code> và <code>GET /books</code>, mỗi operation lặp lại response lỗi <code>401</code> và <code>500</code>. Hai response thành công <code>200</code> có nội dung khác nhau — danh sách author và danh sách book — nên không được gộp thành một response chỉ vì cùng status.

Ngay cả mô tả lỗi trong listing cũng không giống hệt nhau: “Unauthorized” so với “Invalid token”, và “Server error” so với “Unexpected error”. Nếu body, header và cam kết thật sự giống nhau, component dùng chung có thể mang mô tả khái quát; nếu từng operation cần ngữ cảnh riêng, giữ response tách biệt hoặc thêm mô tả tại chỗ tham chiếu khi OAS version/tool cho phép. Đừng đánh đổi thông tin consumer cần chỉ để giảm số dòng.

Các component <code>Unauthorized</code> và <code>UnexpectedError</code> được định nghĩa ở <code>components.responses</code>; phần dưới chỉ cho thấy cách operation dùng chúng. Nội dung của mỗi response thành công vẫn được giữ riêng:

```yaml
paths:
  /authors:
    get:
      responses:
        "200":
          description: Found authors
          # Schema danh sách author được giữ riêng ở đây.
        "401":
          $ref: '#/components/responses/Unauthorized'
        "500":
          $ref: '#/components/responses/UnexpectedError'
  /books:
    get:
      responses:
        "200":
          description: Found books
          # Schema danh sách book được giữ riêng ở đây.
        "401":
          $ref: '#/components/responses/Unauthorized'
        "500":
          $ref: '#/components/responses/UnexpectedError'
```

Nếu schema body của hai lỗi cũng giống nhau, có thể đưa chúng vào response chung. Nhưng response <code>200</code> chỉ nên tái dùng khi representation và mô tả thật sự giống nhau; mã status trùng nhau tự nó chưa chứng minh hai kết quả cùng ý nghĩa.

#### 17.2 — Đặt parameter dùng chung ở cấp path

Trong Listing 17.22, cả <code>GET</code> và <code>DELETE</code> của <code>/authors/{authorId}</code> nhận cùng parameter <code>authorId</code>. Đặt parameter ở Path Item để nó áp dụng cho mọi operation dưới path, rồi đưa định nghĩa vào thư viện nếu nhiều path cũng cần:

Ví dụ giả định component <code>AuthorId</code> đã được khai báo trong <code>components.parameters</code>:

```yaml
paths:
  /authors/{authorId}:
    parameters:
      - $ref: '#/components/parameters/AuthorId'
    get:
      responses:
        "200":
          description: An author
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: string }
    delete:
      responses:
        "204":
          description: Author deleted.
```

Parameter dùng chung phải giữ <code>name: authorId</code>, <code>in: path</code>, <code>required: true</code> và schema của ID. <code>GET</code> vẫn có representation; <code>DELETE</code> trả <code>204</code> thì không khai báo body. Không đặt parameter của một path cụ thể vào danh sách global giả định: OpenAPI không có chỗ khai báo parameter áp dụng tự động cho mọi endpoint.

#### 17.3 — Tách mô hình ghi và mô hình trả về

Listing 17.23 tạo author bằng <code>POST /authors</code>. Request có trường <code>name</code>; response <code>201</code> có cả <code>id</code> do server cấp và <code>name</code>. Có thể đặt hai hình dạng vào <code>components.schemas</code>:

```yaml
components:
  schemas:
    CreateAuthorRequest:
      type: object
      properties:
        name:
          type: string
    Author:
      type: object
      properties:
        id:
          type: string
          readOnly: true
        name:
          type: string
```

Operation tham chiếu <code>CreateAuthorRequest</code> trong <code>requestBody</code> và <code>Author</code> trong response <code>201</code>. Tách như vậy làm lộ ranh giới quyền sở hữu: consumer cung cấp tên; server quyết định định danh. <code>readOnly</code> là metadata định hướng request/response theo OAS version và công cụ, nên không thay thế kiểm tra runtime chặn client gửi <code>id</code>.

#### 17.4 — Dùng <code>allOf</code> khi author mở rộng summary

Listing 17.24 mô tả <code>AuthorSummary</code> với <code>id</code> và <code>name</code>, còn <code>Author</code> có thêm mảng <code>genres</code>. Có thể biểu diễn quan hệ đó bằng giao của hai schema:

```yaml
components:
  schemas:
    AuthorSummary:
      type: object
      properties:
        id: { type: string }
        name: { type: string }
    Author:
      allOf:
        - $ref: '#/components/schemas/AuthorSummary'
        - type: object
          properties:
            id:
              type: string
              readOnly: true
            genres:
              type: array
              items: { type: string }
```

<code>allOf</code> nghĩa là instance phải thỏa cả hai subschema. Nó không ghi đè <code>id</code> của phần summary; ở đây hai schema vẫn mô tả ID dạng string, còn <code>readOnly</code> bổ sung annotation theo hướng dùng. Listing không quy định trường nào bắt buộc, vì vậy ví dụ không tự thêm <code>required</code>; API thật phải quyết định điều đó từ contract. Nếu các nhánh đặt ràng buộc mâu thuẫn, giao có thể không chấp nhận instance nào. Nếu cách compose làm schema khó đọc hoặc khó dùng với generator, một ít lặp có chủ ý có thể tốt hơn một cấu trúc quá trừu tượng.

**Câu hỏi vận dụng:** Nếu hai API đang dùng cùng response component, ta có thể đổi schema lỗi chung để thêm field tùy ý không?

**Trả lời:** Chỉ sau khi kiểm tra cả consumer và contract của mọi API phụ thuộc. Component dùng chung tạo một điểm sửa, nhưng cũng mở rộng phạm vi tác động. Nếu field mới làm client cũ parse lỗi, hãy version component hoặc tạo component mới; linter và diff có thể báo thay đổi, còn quyết định tương thích cần review.

## 29. Tài liệu mô tả API khác với danh mục giúp tìm API

Một API thường cần nhiều loại tài liệu và đường dẫn khám phá. Chúng có liên quan, nhưng mỗi loại trả lời một câu hỏi riêng:

- **Tài liệu mô tả giao diện** cho biết client có thể gọi operation nào, gửi input ở đâu, nhận response nào và tuân theo quy tắc gì. OpenAPI phù hợp với HTTP API; AsyncAPI mô tả API giao tiếp bằng message; Protobuf có thể mô tả service và message cho RPC; GraphQL SDL, OData và WSDL lần lượt mô tả các kiểu giao diện khác. CloudEvents giải quyết một lớp khác: nó chuẩn hóa envelope và metadata của event, chứ không mô tả toàn bộ channel, operation và message như AsyncAPI. ALPS mô tả vocabulary/profile cho hypermedia. Không nên chọn định dạng chỉ vì công cụ có thể sinh tài liệu hoặc code; hãy chọn theo giao diện cần mô tả.
- **Metadata và catalog API** giúp người hoặc chương trình tìm API, rồi tìm các tài liệu, contact, chính sách và phiên bản liên quan. Catalog có thể trỏ tới OpenAPI, nhưng không thay OpenAPI mô tả chi tiết từng operation.
- **Semantic profile** giải thích vocabulary và ý nghĩa của dữ liệu trong representation. Nó không thay danh sách operation, cũng không làm nhiệm vụ lập catalog.
- **Link và affordance trong response** giúp client đã kết nối biết hành động hoặc tài nguyên kế tiếp theo contract hypermedia. Đây là khám phá tại runtime; nó khác với một catalog tĩnh liệt kê API và tài liệu.

### APIs.json là một mục lục, không phải bản mô tả operation

Recipe 5.10 trong Cookbook xem APIs.json như metadata ở cấp API. Ví dụ đặt catalog tại `/apis.json` ở gốc service và quảng bá nó bằng link relation `service-meta`. Đây là quy ước của ví dụ, không phải yêu cầu rằng mọi API đều phải dùng chính đường dẫn ấy. RFC 8631 dùng `service-meta` cho metadata tổng quát; `service-doc` dành cho tài liệu chủ yếu cho người đọc, còn `service-desc` dành cho mô tả service chủ yếu cho máy đọc. `service-desc` có thể trỏ tới OpenAPI. Relation cho client biết loại tài liệu dự kiến, nhưng không chứng minh tài liệu còn mới, đầy đủ hay khớp với service đang chạy.

Catalog mẫu của sách cho thấy cách nhóm metadata: thông tin gốc như tên, kiểu, mô tả, hình, tag, ngày tạo/cập nhật, URL và phiên bản định dạng; danh sách `apis`; cùng các nhóm `tools`, `specifications`, `resources`, `common`, `include` và `maintainers`. Mỗi API có thể có `humanURL`, `baseURL` và các `properties` trỏ tới tài liệu như hướng dẫn hoặc OpenAPI. `common` gom thông tin dùng chung, chẳng hạn đăng ký và xác thực. Sách cũng nêu các property đã dành tên như `Signup`, `Login`, `TermsOfService`, `InterfaceLicense`, `PrivacyPolicy`, `Security`, `StatusPage`, `Pricing` và `Rate Limits`; tổ chức có thể thêm property riêng khi cần. Trong ví dụ health ở Recipe 5.11, property `Health` được tác giả gọi rõ là extension của ví dụ, không có trong APIs.json specification mà sách đang dùng.

Các trường đó giúp xây directory có thể duyệt, kiểm tra hoặc nạp vào công cụ tìm API. Chúng không làm catalog thành schema cho body request/response. Khi cần biết operation nhận header nào, status nào có thể trả về hay dữ liệu nào nằm trong body, hãy theo liên kết tới tài liệu giao diện tương ứng. Sách đề cập việc tự động tải lên và kiểm tra catalog; đó là quy trình quản trị quanh metadata, không phải đảm bảo do JSON tự cung cấp.

Sách dùng `specificationVersion: 0.14` và mô tả APIs.json như một format đang tiếp tục hoàn thiện. Đó là ảnh chụp theo thời điểm xuất bản. Tại ngày 28/11/2026, trang chính thức của APIs.json công bố bản ổn định v0.25. Khi đọc ví dụ cũ, hãy giữ lại cấu trúc và mục đích của nó nhưng kiểm tra schema phiên bản đang dùng trước khi triển khai.

### Khám phá catalog hiện nay và giới hạn của ví dụ trong sách

RFC 9727 định nghĩa đường dẫn well-known `/.well-known/api-catalog` cho API catalog. Dạng Linkset `application/linkset+json` là định dạng bắt buộc; server có thể cung cấp dạng khác qua content negotiation. RFC cũng liệt kê APIs.json như một định dạng thay thế có thể được cung cấp. Vì vậy, catalog theo RFC 9727 là một điểm khám phá chuẩn hóa ở cấp origin; nó vẫn có thể trỏ tới OpenAPI hoặc catalog khác, và không thay mô tả chi tiết giao diện.

Book đưa một ví dụ quảng bá `service-desc` qua response `OPTIONS` và gắn `Cache-Control: max-age=604800`. Không nên sao chép phần cache đó: RFC 9110 §9.3.7 quy định response `OPTIONS` không cacheable. Nếu cần cache metadata, hãy đưa metadata lên một tài nguyên `GET` riêng với cache policy phù hợp; header cache không biến `OPTIONS` thành một response có thể cache theo HTTP semantics.

Sách cũng nêu JSON Home như một lựa chọn để công bố các link dịch vụ. Tình trạng chuẩn hóa thay đổi theo thời gian: bản ghi IETF Datatracker của `draft-nottingham-json-home-06` đã hết hạn và được lưu trữ, không phải RFC. Có một bản dự thảo do tác giả lưu trữ năm 2026, nhưng nó cũng không phải tiêu chuẩn IETF đã được phê chuẩn. Hãy phân biệt một ý tưởng/draft hữu ích với một RFC hiện hành.

Với service có nhiều giao diện, công bố mô tả phù hợp cho từng giao diện: một OpenAPI cho HTTP endpoint không tự mô tả event stream hay GraphQL endpoint riêng. Chỉ đưa vào catalog và tài liệu những chi tiết consumer cần; thông tin triển khai nội bộ không cần thiết có thể làm lộ bề mặt tấn công. Cũng cần có quy trình để catalog và tài liệu không bị cũ so với service thực tế.

**Câu hỏi vận dụng:** Catalog trỏ tới một file OpenAPI. Tài liệu nào cho biết operation nhận header nào, catalog giúp việc gì, và response hypermedia hỗ trợ client ở thời điểm nào?

**Trả lời:** OpenAPI mô tả operation và contract HTTP; catalog giúp tìm API và các tài liệu liên quan; link/affordance giúp client đang tương tác chọn bước tiếp theo từ response runtime. Profile bổ sung nghĩa cho vocabulary trong representation. Bốn thứ này có thể liên kết với nhau nhưng không trả lời cùng một câu hỏi.

## 30. YAML và JSON ghi cùng một hợp đồng bằng cú pháp khác nhau

OpenAPI document có thể được viết dưới dạng JSON hoặc YAML. Cả hai có thể biểu diễn string, number, Boolean, object và array; khác nhau ở cách ghi cấu trúc. Sách dùng YAML vì người viết có thể thấy các cấp lồng nhau mà không phải đọc nhiều dấu ngoặc và dấu phẩy, nhưng YAML vẫn cần parser và quy tắc cú pháp rõ ràng.

| Ý tưởng | JSON | YAML |
| --- | --- | --- |
| Object | Dấu ngoặc nhọn, key có dấu nháy kép, các cặp ngăn bởi dấu phẩy | Key/value theo dòng; thụt lề biểu diễn object lồng nhau |
| Array | Dấu ngoặc vuông và dấu phẩy | Các phần tử bắt đầu bằng dấu gạch ngang |
| String | Thường đặt trong dấu nháy kép | Có thể bỏ dấu nháy nếu giá trị không mơ hồ hoặc mang ký tự đặc biệt |
| Comment | JSON chuẩn không có comment | Có thể viết comment bắt đầu bằng <code>#</code> |

Vì thụt lề là một phần cấu trúc của YAML, sai cấp lề có thể làm operation hoặc response thành con của sai object. Scalar không đặt dấu nháy cũng có thể bị parser hiểu thành kiểu khác nếu cách viết mơ hồ. Khi chuyển YAML sang JSON, comment không còn vì nó không phải dữ liệu của document. Nếu comment chứa lý do của một quyết định, hãy giữ lý do đó trong tài liệu thiết kế hoặc description có ý nghĩa với consumer; đừng trông chờ nó tồn tại sau khi chuyển đổi.

Tên gọi cũng có lịch sử: OpenAPI bắt nguồn từ Swagger Specification, sau đó được phát triển dưới OpenAPI Initiative. Các mốc trong sách—đóng góp dự án năm 2015, OpenAPI 3.0 năm 2017 và 3.1 năm 2021—là bối cảnh lịch sử, không phải version nên chọn cho dự án hiện tại. Tác giả cũng nhắc WADL, RAML và API Blueprint như các lựa chọn từng được dùng cho REST API; những kiểu giao diện khác có thể dùng định dạng riêng như WSDL, GraphQL Schema, Protocol Buffers hoặc AsyncAPI. Hãy khai báo và kiểm tra đúng phiên bản OpenAPI cùng dialect schema mà toolchain của dự án hỗ trợ.

## 31. OpenAPI mô tả file thô, Base64 và multipart theo ba representation khác nhau

Trong OpenAPI, khai báo media type là một phần của contract. `application/pdf: {}` nghĩa body là byte file PDF, không phải object JSON có field `content`. Một response có thể công bố nhiều representation: `application/pdf` cho nội dung, `application/json` cho metadata. Consumer chọn dựa trên `Accept`; request body được mô tả qua media type mà operation nhận.

Cú pháp phụ thuộc version. Ví dụ trong sách dùng OpenAPI 3.1. OpenAPI 3.0 thường mô tả file nhị phân bằng `type: string` và `format: binary`. Từ 3.1, `format: binary` không còn là cách chỉ định content encoding; JSON Schema dùng `contentMediaType` và `contentEncoding` khi byte được nhúng dưới dạng chuỗi, còn raw binary có thể được mô tả bằng schema rỗng dưới media type của nó. OpenAPI 3.2.1 diễn đạt rõ raw binary nằm ngoài JSON Schema `type`; ví dụ PNG có thể dùng `image/png: {}`. Hãy khai báo version thật trong document và kiểm tra generator, validator, gateway có hỗ trợ đúng dialect đó không.

Với Base64 nhúng trong JSON, schema mô tả chuỗi và hai sự thật khác nhau: media type của dữ liệu gốc và encoding biến byte thành text.

```yaml
icon:
  type: string
  contentMediaType: image/png
  contentEncoding: base64
```

`contentEncoding: base64` ở đây không phải `Content-Encoding: gzip` của HTTP. HTTP `Content-Encoding` áp dụng cách nén body sau khi representation đã được serialize; JSON Schema `contentEncoding` nói chuỗi chứa byte được mã hóa như thế nào. Nếu chỉ chấp nhận raw file, đừng mô tả thêm một chuỗi Base64 khiến generator tạo client khác với wire contract thực tế.

Multipart là một media type của request body. Mỗi property cấp root tương ứng một form part; `encoding` khai báo media type cho part cần định dạng cụ thể. Ví dụ dưới đây gửi metadata JSON và nhiều file PDF/PNG cùng tên part:

```yaml
openapi: 3.2.1
paths:
  /account-applications:
    post:
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [data, documents]
              properties:
                data:
                  $ref: '#/components/schemas/AccountApplicationInput'
                documents:
                  type: array
                  items: {}
            encoding:
              data:
                contentType: application/json
              documents:
                contentType: application/pdf, image/png
```

Với multipart, các file cùng một field được gửi thành nhiều part có cùng `name` trong `Content-Disposition`; array trong schema mô tả nhóm đó. `encoding.contentType` ghi kiểu part được chấp nhận; server vẫn phải xác minh nội dung thực nhận. Đừng giả định schema tự kiểm tra file, kích thước, malware hoặc quyền truy cập. Những policy này cần mô tả riêng trong hợp đồng và được thực thi ở server.

Khi tạo API raw file, mô tả request/response body theo các media type cho phép. Với file tùy ý có thể dùng `application/octet-stream`; nếu API chỉ nhận PDF và PNG thì liệt kê chúng thay vì hứa nhận mọi loại. Một response metadata `application/json` có thể đứng cạnh response file, nhưng phải giải thích consumer phân biệt hai mục đích và cách negotiate. OpenAPI giúp SDK biết shape trên dây; nó không quyết định upload có staging, file lifecycle, validation, giới hạn body, hoặc xử lý file mồ côi.

### Tự kiểm tra: một mảng file và một phần metadata

Một request multipart có object `data` và array `documents`. Nếu OpenAPI chỉ định `documents` là array string nhưng không khai báo phần tử chứa byte thô, generator có thể tạo contract nào khác với ý định?

**Lời giải.** Generator có thể hiểu phần tử là text thay vì file bytes, vì `string` tự nó không nói media type hay encoding của nội dung. Với raw file trong OAS 3.2, dùng schema phù hợp cho raw binary (chẳng hạn item schema rỗng) và `encoding.documents.contentType`; nếu dùng OAS 3.0 thì dùng quy ước `string`/`binary` đúng version. Kiểm tra OpenAPI document bằng đúng toolchain dự án và đối chiếu request thực tế với RFC 7578.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.3.4–14.3.5, physical PDF pp.378–381, Listings 14.1–14.4; [OpenAPI 3.0.3 — File Uploads](https://spec.openapis.org/oas/v3.0.3.html#considerations-for-file-uploads), [OpenAPI 3.1.0 — Working with Binary Data](https://spec.openapis.org/oas/v3.1.0.html#working-with-binary-data), [OpenAPI 3.2.1 — Working with Binary Data and Encoding Object](https://spec.openapis.org/oas/v3.2.1.html#working-with-binary-data), [RFC 7578](https://www.rfc-editor.org/rfc/rfc7578.html).

## 32. Mô tả webhook độc lập với operation trong OpenAPI

Webhook là request do provider chủ động gửi tới consumer, không phải response của một request đang mở. OpenAPI 3.1 thêm trường cấp cao nhất `webhooks` để mô tả các request mà consumer có thể nhận và tự triển khai. Tên ở dưới `webhooks` là định danh của webhook trong tài liệu; nó không phải URL callback thật. Consumer thường cấu hình URL ở một bước khác, nên đừng ghi URL cụ thể vào key rồi tưởng rằng OpenAPI đã đăng ký endpoint.

```yaml
openapi: 3.1.0
info:
  title: Transaction API
  version: 1.0.0
webhooks:
  transactionSettled:
    post:
      summary: Provider notifies the consumer that a transaction settled
      requestBody:
        required: true
        content:
          application/cloudevents+json:
            schema:
              type: object
              required: [specversion, id, source, type, data]
              properties:
                specversion: { type: string, const: "1.0" }
                id: { type: string }
                source: { type: string, format: uri }
                type: { type: string }
                data: { type: object }
      responses:
        "2XX":
          description: Event was accepted for durable processing
```

Phần `post` dùng lại các cấu phần quen thuộc: request body, schema, security requirement và response. `"2XX"` là cách OpenAPI mô tả cả dải status từ 200 đến 299; nếu 202, 204 hay một mã cụ thể mang ý nghĩa khác, có thể mô tả riêng để mã rõ ràng hơn ghi đè wildcard. Response mô tả điều consumer phải trả khi nhận event; nó không bắt provider chờ lâu để lấy kết quả nghiệp vụ.

Đừng nhầm `webhooks` với `callbacks`. Callback gắn với một operation do client gọi và thường lấy URL từ dữ liệu runtime của request ban đầu. Webhook ở cấp document mô tả request provider gửi ngoài một operation cụ thể, chẳng hạn sau khi consumer đăng ký nhận event. Trong cả hai trường hợp, OpenAPI chỉ mô tả hợp đồng: nó không tự cấu hình endpoint, gửi event, xác minh chữ ký, retry, bảo đảm thứ tự hoặc redelivery. Viết các hành vi đó vào mô tả của operation và vận hành theo đúng policy provider; phần cơ chế event và recovery xem [bài webhook](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/), phần chữ ký và delivery xem [bài chuyên sâu](/vi/notes/go/api-webhook-delivery-signatures-and-replay/).

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §14.6.9, physical PDF p.390, Figure 14.10: khai báo webhook trong OpenAPI và mô tả request/response. Ví dụ sách dùng OAS 3.1; cấu trúc `webhooks` và wildcard response được đối chiếu với [OpenAPI 3.2.1 — OpenAPI Object](https://spec.openapis.org/oas/v3.2.1.html#openapi-object), [Responses Object](https://spec.openapis.org/oas/v3.2.1.html#responses-object) và [Callback Object](https://spec.openapis.org/oas/v3.2.1.html#callback-object).

## 33. Mô tả callback gắn với operation trong OpenAPI

OpenAPI có hai hình thức nhìn gần nhau nhưng gắn với hai thời điểm khác nhau. `callbacks` nằm trong một operation do client khởi tạo; callback mô tả request mà provider có thể gửi lại trong lúc xử lý operation ấy. `webhooks` ở cấp document mô tả request provider có thể phát độc lập với một API call cụ thể của consumer, chẳng hạn event sau khi consumer đăng ký. Callback phù hợp với flow `POST /simulations` rồi provider gọi URL của consumer khi job kết thúc; resource trạng thái vẫn là nơi tra cứu kết quả.

Callback map có tên logic và runtime expression chỉ ra địa chỉ lấy từ request hoặc response ban đầu. Ví dụ tối giản:

```yaml
openapi: 3.2.1
paths:
  /simulations:
    post:
      operationId: createSimulation
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [scenarioId, callbackUrl]
              properties:
                scenarioId: { type: string }
                callbackUrl: { type: string, format: uri }
      responses:
        '202':
          description: Simulation accepted; read its status at the returned resource
      callbacks:
        simulationEnded:
          '{$request.body#/callbackUrl}':
            post:
              requestBody:
                required: true
                content:
                  application/json:
                    schema:
                      $ref: '#/components/schemas/SimulationEnded'
              responses:
                '204':
                  description: Callback notification durably accepted
components:
  schemas:
    SimulationEnded:
      type: object
      required: [simulationId, statusUrl]
      properties:
        simulationId: { type: string }
        statusUrl: { type: string, format: uri }
```

`{$request.body#/callbackUrl}` là runtime expression: OpenAPI đánh giá nó từ JSON body của request ban đầu. Trong ví dụ sách, `{webhookUrl}` là placeholder lấy từ cấu hình developer portal; nếu URL đến từ cấu hình ngoài request, placeholder đó không tự trở thành runtime expression di động của OpenAPI. Hãy mô tả rõ cấu hình ngoài băng tần bằng prose hoặc extension, hoặc đưa URL vào một vị trí request mà contract định nghĩa.

Khai báo callback chỉ mô tả shape request/response. Nó không xác thực URL hoặc consumer, ngăn SSRF, giao event đúng một lần, sắp thứ tự, retry hay bảo đảm callback đến trước khi job hết hạn. URL do client cung cấp cần được kiểm tra theo threat model; contract callback cần authentication, timeout, duplicate handling và recovery policy. Nếu notification bị mất, job status và kết quả vẫn phải đọc được qua resource đã công bố. Xem [bài so sánh cách giao tiếp API](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/).

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.7.2–14.7.3, physical PDF pp.392–393, gồm callback API, Figure 14.11 và cách cấu hình URL. Cú pháp được đối chiếu với [OpenAPI 3.2.1 — Callback Object](https://spec.openapis.org/oas/v3.2.1.html#callback-object) và [Runtime Expressions](https://spec.openapis.org/oas/v3.2.1.html#runtime-expressions); OpenAPI mô tả contract, không bảo đảm delivery.

## 34. Đối chiếu lời giải Appendix 18 cho Exercises 17.1–17.4

- **17.1 — Response dùng chung:** lời giải đặt các response lỗi `401` và `500` có cùng ý nghĩa vào `components.responses`, rồi tham chiếu từ từng operation. Response `200` của authors và books vẫn riêng vì representation khác nhau; status trùng nhau chưa đủ để tái sử dụng.
- **17.2 — Parameter ở cấp path:** `authorId` dùng chung cho `GET` và `DELETE` của `/authors/{authorId}` được khai báo một lần ở Path Item. Nếu các path khác cũng dùng cùng định nghĩa, chuyển nó vào `components.parameters` và tham chiếu bằng `$ref`.
- **17.3 — Author request/response:** lời giải dùng một schema `Author` có `id` mang `readOnly: true`, rồi tham chiếu schema cho cả request và response. Đây là lựa chọn phù hợp với ví dụ. Nếu request và response có nhiều khác biệt về quyền sở hữu, requiredness hay vòng đời, hai schema riêng vẫn có thể mô tả contract rõ hơn; `readOnly` không tự chặn dữ liệu ở runtime.
- **17.4 — Dùng AuthorSummary làm phần chung của Author:** schema `Author` ghép `AuthorSummary` bằng `allOf` rồi bổ sung `genres`. Lời giải chuyển `readOnly: true` vào thuộc tính `id` trong `AuthorSummary`; vì `Author` chứa schema này qua `allOf`, cờ ấy cũng áp dụng khi dùng model đầy đủ. Nhờ vậy response tìm kiếm vẫn có ID, còn request tạo Author không yêu cầu client gửi ID do server quản lý.

Appendix 18 physical PDF pp.552–555 (printed pp.514–517) giải các bài 17.1–17.4. Trong ví dụ 17.4, `allOf` ghép các ràng buộc; nó không phải phép merge để một field ở schema sau ghi đè field trước. `readOnly` mô tả hướng dữ liệu của contract và có thể được tool dùng khi sinh request/response, nhưng server vẫn cần validation và xử lý phù hợp.

## Nguồn đọc

- Arnaud Lauret, *The Design of Web APIs*, 2nd ed., chương 6 “Describing HTTP operations with OpenAPI” (PDF pp.160–185: vòng đời, tradeoff specification-first/code-first, chọn editor và version, YAML, ánh xạ spreadsheet, resource path, path parameter, HTTP operation và bài tập 6.1–6.5), chương 7 “Describing data with JSON Schema in OpenAPI” (PDF pp.194–209: nested/array properties, requiredness, parameter serialization, response headers, reusable operation models, mixed inline/reference schemas, the chapter summary, and Exercises 7.1–7.3 và references), chương 12 §§12.9.2–12.10.5 “Using scopes” và “Erroring securely” (PDF pp.331–336: Figures 12.10–12.15, status choices, safe unexpected errors, implementation-facing response descriptions, and the reusable JSON Schema error contract), chương 17 “Optimizing an OpenAPI document”, và Appendix 18 “Solutions to the exercises” (physical PDF pp.529–535: pp.529–530 được audit trong R0523, pp.531–535 trong R0531; lời giải Chương 6–7).
- Brenda Jin, Saurabh Sahni, Amir Shevat, *Designing Web APIs*, chương 5 “Design in Practice”, đặc biệt phần mô tả và kiểm tra thiết kế.
- Brenda Jin, Saurabh Sahni, Amir Shevat, *Designing Web APIs*, chương 5, pp.83–86, Bảng 5-4 và 5-5: operation, input/output, scope, các lỗi theo resource/toàn API và phần thông tin bổ sung trong specification; pp.91–93: mock response để thử workflow sớm, ví dụ Macy’s xây frontend song song với API và beta feedback.
- *RESTful Web API Patterns and Practices Cookbook*, Ch. 5, Recipes 5.9–5.10, PDF pp. 226–233: service definition documents và API metadata/catalog. PDF p.234 mở đầu Recipe 5.11 về health monitoring.
- [OpenAPI Specification 3.1.2 — Parameter Object](https://spec.openapis.org/oas/v3.1.2.html#parameter-object): query style/explode values and serialization.
- [OpenAPI Specification 3.2.1 — Parameter Object and Header Object](https://spec.openapis.org/oas/v3.2.1.html#parameter-object): current parameter defaults, array serialization, response-header schema and header serialization.
- [OpenAPI 3.2.1 — Path Item Object and Parameter Object](https://spec.openapis.org/oas/v3.2.1.html#path-item-object): path-level parameter scope, operation overrides, object serialization and the default <code>form</code>/<code>explode</code> behavior.
- [OpenAPI 3.2.1 — Components Object and Responses Object](https://spec.openapis.org/oas/v3.2.1.html#components-object): reusable request bodies, parameters, response headers, and responses; response status remains the operation response key.
- [OpenAPI 3.1.2 — Security Requirement Object](https://spec.openapis.org/oas/v3.1.2.html#security-requirement-object) and [OpenAPI 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): version-specific linking of a security requirement to a reusable security scheme.
- [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), nhất là [Components Object](https://spec.openapis.org/oas/v3.2.1.html#components-object), [Reference Object](https://spec.openapis.org/oas/v3.2.1.html#reference-object) và [Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object), cùng OpenAPI Object, Parameter, Request Body, Responses và Example Object; [OpenAPI 3.1.0 §4.8.13](https://spec.openapis.org/oas/v3.1.0.html#request-body-object), dùng để kiểm tra yêu cầu <code>Request Body.content</code> trong listing của sách.
- [JSON Schema Draft 2020-12 Core §8.2.1](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2.1), [§8.2.3](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2.3), [§9.1.1](https://json-schema.org/draft/2020-12/json-schema-core#section-9.1.1) và [§9.2](https://json-schema.org/draft/2020-12/json-schema-core#section-9.2): căn cứ về <code>$id</code>, external schema references, base URI ban đầu và JSON Pointer fragment.
- [OpenAPI 3.2.1 — Relative References in API Description URIs](https://spec.openapis.org/oas/v3.2.1.html#relative-references-in-api-description-uris), nhất là [Establishing the Base URI](https://spec.openapis.org/oas/v3.2.1.html#establishing-the-base-uri) và resolving URI fragments: căn cứ cho cách hiểu reference ngoài file, base URI và fragment.
- [JSON Schema Draft 2020-12 Core §8.2](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2) và [§9.2](https://json-schema.org/draft/2020-12/json-schema-core#section-9.2): căn cứ về phân giải <code>$ref</code>, schema resource và base URI.
- [OpenAPI 3.0.3 — Schema Object](https://spec.openapis.org/oas/v3.0.3.html#schema-object) và [OpenAPI 3.2.1 — Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object): semantics của <code>readOnly</code>/<code>writeOnly</code> theo từng phiên bản; [Reference Object](https://spec.openapis.org/oas/v3.2.1.html#reference-object): summary/description tại chỗ tham chiếu.
- [OpenAPI 3.1.0 — Schema Object](https://spec.openapis.org/oas/v3.1.0.html#schema-object): dialect JSON Schema cho Schema Object và cách áp dụng keyword đi cùng <code>$ref</code>.
- [JSON Schema Draft 2020-12, Core §10.2.1.1](https://json-schema.org/draft/2020-12/json-schema-core#section-10.2.1.1): <code>allOf</code> yêu cầu instance thỏa mọi subschema.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §9.3.4 cùng §§15.3.1, 15.3.2 và 15.3.5: phân biệt PUT thay thế với tạo mới và kết quả 200, 201, 204.
- [RFC 8631 — Link Relation Types for Web Services](https://www.rfc-editor.org/rfc/rfc8631.html), `service-doc`, `service-desc` và `service-meta`; [RFC 9727 — api-catalog](https://www.rfc-editor.org/rfc/rfc9727.html), API catalog và `/.well-known/api-catalog`; [RFC 9110 §9.3.7](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.7), semantics và cacheability của OPTIONS.
- [APIs.json](https://apisjson.org/) và [schema chính thức](https://apisjson.org/schema/), định dạng catalog metadata có thể liên kết tới service descriptions như OpenAPI; kiểm tra phiên bản schema thay vì dựa vào ví dụ cũ trong sách.
- [RFC 9727 Appendix A.3](https://www.rfc-editor.org/rfc/rfc9727.html#appendix-A.3), các định dạng catalog khác gồm APIs.json; [draft-nottingham-json-home trên IETF Datatracker](https://datatracker.ietf.org/doc/draft-nottingham-json-home/), trạng thái archived/expired của bản ghi draft.
- [Bản JSON Home do tác giả lưu trữ](https://projects.mnot.net/I-D/draft-nottingham-json-home.html), một bản Internet-Draft năm 2026; đây không phải RFC đã được IETF phê chuẩn.
- [AsyncAPI 3.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0), tài liệu máy đọc cho message-driven/event-driven API; [CloudEvents Specification](https://github.com/cloudevents/spec), định dạng event chung và context attributes, không phải mô tả toàn bộ API.
- [RFC 6901 — JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901.html), token separation and escaping for <code>/</code> and <code>~</code> in references.
- [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation): ngữ nghĩa validation của <code>const</code> và <code>pattern</code>, xem §§6.1.3 và 6.3.3. Schema không tự thực thi hành vi server.
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): các field của response và cân nhắc khi tiết lộ thông tin lỗi.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§15.5.2–15.5.5 và 15.6.1: ý nghĩa của 401, 403, 404 và 500.
- [OpenAPI Specification 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): cách gắn scope với security scheme và operation.
- [Trang công cụ OpenAPI Initiative cũ](https://tools.openapis.org/): trang đã ngừng duy trì và gợi ý [openapi.tools](https://openapi.tools/) làm danh sách công cụ; hãy kiểm tra version và khả năng thực tế của từng tool trong dự án.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.552–555 (printed pp.514–517), Exercises 17.1–17.4: tái sử dụng response cùng nghĩa, đặt parameter dùng chung ở cấp path, biểu diễn `Author` với `readOnly` ID và dùng `allOf` để ghép `AuthorSummary` vào model đầy đủ.

---
title: "Mô hình dữ liệu API và JSON Schema"
category: "Go"
tags: ["golang", "api-design", "json", "json-schema"]
description: "Thiết kế dữ liệu API theo nhu cầu consumer, phân biệt trường bị bỏ qua, null và zero, rồi mô tả và kiểm tra hợp đồng bằng JSON Schema."
updated: 2026-11-27
translationKey: "go/api-data-models-json-and-schemas"
---

Ở bài trước, ta đã đi từ operation đến HTTP request và response. Bây giờ ta nhìn vào dữ liệu nằm trong những message ấy: một trường có nghĩa gì, khi nào nó bắt buộc, client có thể bỏ qua hay xóa nó ra sao, và làm thế nào để hai phía hiểu cùng một hợp đồng.

Ta sẽ theo dõi hồ sơ người dùng có tên hiển thị, tiểu sử, lựa chọn nhận thông báo và giới hạn chi tiêu theo tuần. Ví dụ giả định API cho phép xóa tiểu sử, giá trị giới hạn bằng 0 có nghĩa là không được chi tiêu, còn mã người dùng do server cấp và không đổi. Những giả định này là một phần của hợp đồng; JSON tự nó không quyết định ý nghĩa nghiệp vụ.

Bài này nối tiếp các bài về [capability và resource](/vi/notes/go/api-capabilities-use-cases-and-resources/) và [HTTP operation](/vi/notes/go/api-http-operations-and-representations/). Trọng tâm là mô hình dữ liệu nhìn từ API, JSON, cách mô tả cấu trúc và những giới hạn của việc chỉ dựa vào schema.

## 1. Hợp đồng API là dữ liệu consumer được phép nhìn thấy

Một ứng dụng thường có nhiều cách biểu diễn cùng một sự thật. Trong database, tên và email có thể nằm ở bảng người dùng; lựa chọn thông báo nằm ở bảng cài đặt; giới hạn chi tiêu được tính từ gói dịch vụ. Consumer không cần biết những bảng đó được sắp xếp ra sao. Consumer cần một câu trả lời dễ hiểu cho câu hỏi của mình.

Vì vậy, hãy tách ba mô hình:

1. **Mô hình nghiệp vụ** mô tả các khái niệm và quy tắc mà hệ thống phải giữ đúng.
2. **Mô hình lưu trữ** tổ chức dữ liệu để database ghi, đọc, cập nhật và khôi phục hiệu quả.
3. **Mô hình API** là dữ liệu được gửi qua ranh giới giữa consumer và provider.

Ba mô hình có thể dùng chung một vài tên hoặc kiểu, nhưng không bắt buộc giống nhau. Một API có thể ghép dữ liệu từ nhiều bảng, đổi tên một khái niệm cho rõ hơn, bỏ trường nội bộ hoặc thêm dữ liệu đã tính sẵn để consumer không phải tự suy ra. Mã <code>id</code> trong JSON cũng không có nghĩa nó phải là khóa chính của một bảng.

Đây là một hướng diễn đạt cho wire model, tức mô hình dữ liệu trên đường truyền:

```json
{
  "id": "u-482",
  "displayName": "An",
  "bio": "Thích đi bộ đường dài",
  "emailNotifications": true,
  "weeklyBudgetCents": 5000
}
```

Consumer thấy một hồ sơ dễ dùng. Provider vẫn có thể lưu các trường trong nhiều bảng hoặc tính <code>weeklyBudgetCents</code> từ quy tắc gói dịch vụ. Nếu API vô tình phản chiếu trực tiếp bảng, mọi lần đổi tên cột, tách bảng hoặc chuyển database có thể làm client phải đổi theo. Hợp đồng tốt giữ nội dung ổn định theo nhu cầu consumer, dù cách lưu trữ bên dưới thay đổi.

Recipe 5.2 trong *RESTful Web API Patterns and Practices Cookbook* minh họa ranh giới này bằng dịch vụ ToDo. Bên trong, service có thể giữ một tập <code>items</code> với <code>id</code>, <code>text</code>, <code>status</code> và <code>nick</code>, cùng một tập <code>users</code> ánh xạ nickname sang tên đầy đủ. Trạng thái trong ví dụ chỉ có <code>active</code> hoặc <code>closed</code>. Đây là cách tổ chức nội bộ, không phải schema mà client phải nhận.

API có thể công bố hai resource riêng cho item và user; có thể tách thêm trạng thái thành resource thứ ba; hoặc làm phẳng dữ liệu để mỗi ToDo mang luôn nickname và tên người tạo. Cả ba cách đều hợp lệ nếu chúng diễn đạt đủ điều consumer cần và server giữ được tính nhất quán. Bảng dưới ghi lại một thiết kế minh họa trong sách. Các URL và method là lựa chọn của ví dụ, không phải quy tắc mà mọi API phải bắt chước.

| Việc consumer cần làm | Request trong ví dụ của sách | Dữ liệu trả về |
| --- | --- | --- |
| Đọc danh sách | <code>GET /todo/</code> | Danh sách item có <code>id</code>, <code>text</code>, <code>status</code>, <code>nick</code> và <code>name</code> |
| Lọc danh sách theo text | <code>GET /todo/?text={text}</code> | Danh sách đã lọc, cùng shape trên |
| Tạo item | <code>PATCH /todo/</code> với <code>{id,text,status,nick,name}</code> | Item sau khi tạo |
| Đổi text | <code>PATCH /todo/</code> với <code>{id,text}</code> | Item sau cập nhật |
| Đổi nickname và tên | <code>PATCH /todo/</code> với <code>{id,nick,name}</code> | Item sau cập nhật |
| Đổi trạng thái | <code>PATCH /todo/</code> với <code>{id,status}</code> | Item sau cập nhật |

Điểm cần học từ bảng không phải là “tạo thì luôn dùng PATCH” hay “mọi thao tác phải nằm trên một collection”. Sách đang cho thấy API resource có thể được thiết kế theo tương tác consumer cần, không bị buộc phải phản chiếu bảng nội bộ hoặc khuôn CRUD. Nếu làm phẳng dữ liệu, server cần chuyển đổi giữa wire model và storage model. Công việc chuyển đổi đó là một phần bình thường của việc giữ hợp đồng ổn định khi triển khai thay đổi; nó cũng phải bảo đảm không làm mất cập nhật hay tạo xung đột giữa các bản ghi liên quan.

Bảng của sách cố ý không bàn các header bảo vệ tính toàn vẹn như <code>ETag</code>, <code>If-Match</code> và <code>Last-Modified</code>. Nếu client cập nhật từ một representation có thể đã cũ, hãy thiết kế precondition và xử lý xung đột riêng; xem bài [idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/).

### Một dữ liệu nội bộ có thể có nhiều dạng message bên ngoài

Recipe 5.3 của *RESTful Web API Patterns and Practices Cookbook* tiếp tục ví dụ người dùng, lần này với dữ liệu gồm <code>id</code>, <code>givenName</code>, <code>familyName</code>, <code>nickName</code> và một danh sách số điện thoại có <code>type</code>/<code>value</code>. Nếu chỉ serialize object nội bộ thành JSON, API để lộ cách service đang đặt tên và nhóm dữ liệu. Khi model đổi, client có thể bị buộc phải đổi theo dù ý nghĩa công khai không thay đổi.

Hãy thiết kế bước chuyển sang representation như một phần riêng của contract. Cùng thông tin có thể thành CSV với các cột như <code>telephone_home</code> và <code>telephone_work</code>, hoặc thành Collection+JSON với từng giá trị nằm trong cặp <code>name</code>/<code>value</code>, nhãn <code>prompt</code> dễ hiểu và link tới resource số điện thoại. Consumer khi đó dựa vào grammar của media type và vocabulary công bố, không dựa vào object nội bộ. Ánh xạ thủ công hoặc thư viện cho media type tốn công lúc đầu, nhưng có thể dùng lại khi storage hay model nội bộ đổi.

Đừng vì có nhiều format mà mặc định mọi operation phải hỗ trợ tất cả. Mỗi format cần được chuyển đổi, mô tả và duy trì; nội dung biểu diễn cũng có thể cần khác nhau. <code>Accept</code> chọn loại response client có thể đọc, còn <code>Content-Type</code> phải mô tả body thực tế. Phần về [content negotiation](/vi/notes/go/api-caching-conditional-requests-and-negotiation/) giải thích chọn biến thể HTTP; phần về [media type và hypermedia control](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/) giải thích grammar mà client phải hiểu.

## 2. Bắt đầu từ câu hỏi của consumer, rồi tạo các mô hình theo operation

Đừng bắt đầu bằng câu hỏi “bảng này có những cột nào?”. Hãy hỏi consumer muốn làm gì, cần gửi thông tin nào và cần nhận lại điều gì. Một mô hình đầy đủ của hồ sơ giúp ta liệt kê mọi khái niệm có liên quan. Sau đó, mỗi operation nhận đúng phần cần cho việc đó.

Ví dụ, thao tác tạo hồ sơ thường không cần client gửi <code>id</code> do server cấp. Nó cũng không nên nhận các trường nội bộ như thời điểm ghi database. Thao tác đọc một hồ sơ có thể trả đủ dữ liệu. Danh sách hồ sơ có thể chỉ trả bản tóm tắt. Thao tác sửa một phần chỉ chứa những trường được phép thay đổi.

| Mục đích | Dữ liệu thường cần | Dữ liệu thường không nên nhận |
| --- | --- | --- |
| Tạo hồ sơ | Tên hiển thị, lựa chọn ban đầu | ID server cấp, thời điểm tạo do server quản lý |
| Đọc hồ sơ | ID, dữ liệu consumer được phép thấy | Cột nội bộ hoặc bí mật vận hành |
| Liệt kê hồ sơ | ID và trường tóm tắt phục vụ việc duyệt danh sách | Toàn bộ lịch sử lớn của từng hồ sơ |
| Thay toàn bộ biểu diễn | Các trường tạo thành trạng thái hoàn chỉnh theo semantics của PUT | Những trường mà client không được quyền thay |
| Sửa một phần | Chỉ các thay đổi được phép trong operation | Một bản sao tùy tiện của cả đối tượng nội bộ |

Một property có thể bắt buộc trong response nhưng không xuất hiện trong request tạo. Ví dụ, <code>id</code> là bắt buộc khi server trả hồ sơ đã tạo, nhưng không thuộc đầu vào tạo hồ sơ nếu server tự cấp ID. Từ “required” luôn cần gắn với một message cụ thể: bắt buộc trong create, response, hay một loại update?

Cách này cũng tránh một struct khổng lồ dùng cho mọi operation. Nếu dùng cùng một kiểu cho create, read, update và database, các trường chỉ đọc có thể vô tình được ghi lại, trường server quản lý có thể bị client giả mạo, còn thay đổi ở một phía làm ảnh hưởng các phía khác. Các mô hình riêng nên được suy ra từ khái niệm đầy đủ, không phải sao chép tùy tiện.

### Dựng mô hình resource trước, rồi mới rút dữ liệu cho từng operation

Trước khi quyết định request hay response mang những trường nào, hãy phác thảo các resource và quan hệ có ý nghĩa với những use case đang thiết kế. Đây là mô hình khái niệm để giúp API nhất quán; nó không phải sơ đồ bảng database. Chẳng hạn, một catalog có thể là một collection gồm nhiều product, còn mỗi product là một object có mã tham chiếu, tên, category, giá, thông tin nhà cung cấp và những thuộc tính consumer cần để hiểu sản phẩm.

Một mô hình product minh họa có thể có <code>productReference</code>, <code>name</code>, <code>category</code>, <code>price</code>, <code>dateAdded</code>, <code>description</code>, <code>keywords</code>, trạng thái còn hàng và một object <code>supplier</code>. Không phải mọi operation đều cần toàn bộ các trường đó. Khi tạo product, server có thể tự cấp <code>productReference</code>; khi đọc chi tiết, response có thể trả các trường consumer cần; khi tìm kiếm, request thường chỉ mang category hoặc keyword làm bộ lọc.

Figure 5.9 cụ thể hóa mô hình đầy đủ này. Dấu sao ở cột Required nói field phải có trong một Product hoàn chỉnh; nó chưa nói consumer phải gửi field ấy khi tạo sản phẩm. Bảng là mô hình thiết kế, chưa phải schema cho mọi request:

| Property | Kiểu trong mô hình | Bắt buộc trong Product đầy đủ? | Ý nghĩa trong bảng thiết kế |
| --- | --- | --- | --- |
| <code>productReference</code> | integer | Có | Mã định danh duy nhất |
| <code>name</code> | string | Có | Tên sản phẩm |
| <code>description</code> | string | Không | Nội dung giới thiệu |
| <code>keywords</code> | array of string | Không | Từ khóa tìm kiếm |
| <code>category</code> | string | Có | Nhóm sản phẩm |
| <code>price</code> | number (float) | Có | Giá tính bằng USD |
| <code>dateAdded</code> | string | Có | Ngày thêm theo dạng <code>YYYY-MM-DD</code> |
| <code>isProductUnavailable</code> | boolean | Có | Sản phẩm tạm thời không có hàng |
| <code>supplier</code> | object | Có | Nhà cung cấp lồng bên trong Product |
| <code>supplier.supplierCode</code> | string | Có trong object supplier | Mã duy nhất của nhà cung cấp |
| <code>supplier.name</code> | string | Có trong object supplier | Tên nhà cung cấp |

Khi chuyển sang request tạo, server có thể tạo <code>productReference</code> và <code>dateAdded</code>; khi đó chúng vẫn bắt buộc trong Product đầy đủ hoặc response, nhưng không thuộc input mà client được gửi. Ngược lại, <code>supplierCode</code> có thể là input để server tra nhà cung cấp và điền <code>supplier.name</code>. Vì vậy, không chép nguyên danh sách Required của mô hình đầy đủ vào schema của mọi operation.

Ta có thể làm việc này theo ba lượt:

1. **Liệt kê khái niệm và dữ liệu có thể cần trong phạm vi use case.** Hỏi người hiểu nghiệp vụ (SME) để xác nhận resource, quan hệ và ý nghĩa của từng thuộc tính. Màn hình, request hiện tại hay bảng database có thể gợi ý câu hỏi, nhưng không nên tự quyết định hợp đồng thay consumer.
2. **Chiếu mô hình đầy đủ lên từng operation.** Ghi rõ trường nào consumer gửi, trường nào provider tạo hoặc tính, trường nào response cần trả. Một resource có thể có nhiều biểu diễn cho create, read, search và update.
3. **Kiểm tra lại độ đầy đủ và độ tập trung.** So các mô hình với capability, đầu vào thực tế và nơi consumer sẽ dùng kết quả. Nếu consumer cần dữ liệu chưa có, bổ sung resource, quan hệ hoặc operation còn thiếu. Nếu một cột chỉ phục vụ nội bộ và không giúp use case nào, đừng đưa nó vào API chỉ vì nó tồn tại trong database.

Với một collection, JSON array biểu diễn danh sách các resource. Nếu response còn cần metadata như cursor trang tiếp theo, có thể đặt array trong một object, chẳng hạn <code>{"items":[...],"nextPageToken":"..."}</code>. Lớp object giúp thêm metadata mà không đổi array thành cấu trúc khác; chỉ dùng nó khi hợp đồng thực sự cần metadata hoặc một điểm mở rộng như vậy.

Từ "required" cũng phải được xét trên từng message. Một trường có thể bắt buộc trong response đọc nhưng không được gửi trong request tạo; một object <code>supplier</code> có thể bắt buộc trong mô hình product trong khi <code>supplier.name</code> là tùy chọn và <code>supplier.supplierCode</code> là bắt buộc để nhận diện nhà cung cấp. Ghi rõ required ở cấp object nào giúp consumer biết chính xác payload nào phải có trường đó.

### Từ mô hình đầy đủ đến request và response của từng operation

Khi đã có mô hình <code>Product</code> đầy đủ, ta có thể tạo những mô hình nhỏ hơn theo công việc. Đây là các tên gọi cho hình dạng dữ liệu, không phải yêu cầu phải có đúng bảy struct Go trong chương trình:

| Mô hình | Vai trò | Nơi thường dùng |
| --- | --- | --- |
| Complete, hay theoretical (<code>Product</code>) | Chứa các thuộc tính nghiệp vụ trong phạm vi; làm nguồn để rút ra mô hình khác | Chi tiết sản phẩm và output đầy đủ |
| Summarized (<code>ProductSummary</code>) | Giữ phần dữ liệu đủ để nhận diện và so sánh nhanh một sản phẩm | Danh sách tìm kiếm: mã, tên, keyword, category và giá |
| Minimal (<code>ProductMinimal</code>) | Chỉ giữ identifier của resource | Output tạo ngắn gọn hoặc một quan hệ chỉ cần trỏ tới resource |
| Identifier (<code>ProductReference</code>) | Quy định kiểu của giá trị định danh | Path parameter như <code>/products/{productReference}</code> |
| Creation (<code>ProductCreation</code>) | Chứa dữ liệu consumer được phép cung cấp để tạo resource | Body của <code>POST</code>; bỏ trường do server tạo hoặc suy ra |
| Replacement (<code>ProductReplacement</code>) | Chứa trạng thái consumer có thể thay thế đầy đủ | Body của <code>PUT</code>; thường gần với mô hình creation |
| Modification (<code>ProductModification</code>) | Chứa những thay đổi được phép sau khi resource tồn tại | Body của <code>PATCH</code>; các trường có thể bỏ qua thường đều optional |

Các tên gọi này giúp ta kiểm tra mỗi message có đúng lượng dữ liệu hay chưa. Ví dụ, product summary dùng cho danh sách không cần <code>description</code>, ngày thêm hay object supplier nếu chúng không giúp người dùng chọn sản phẩm. Trong cách thiết kế này, filter dùng các thuộc tính được đưa vào model phục vụ tìm kiếm: sách dùng <code>keywords</code> và <code>category</code>, còn filter theo tình trạng còn hàng cần đưa <code>isProductUnavailable</code> vào model liên quan. Nếu consumer cần lọc theo nước xuất xứ, mô hình cần có <code>origin</code> trong cả Product và ProductSummary; nếu thiếu dữ liệu đó, API chưa thể công bố filter này một cách có nghĩa. Database có cột đó chưa đủ để biến nó thành một khả năng công khai; consumer cần được biết filter nhận gì và có thể nhận output nào.

| Operation | Input | Output thành công và lý do |
| --- | --- | --- |
| Đọc chi tiết: <code>GET /products/{productReference}</code> | Identifier ở path | Một <code>Product</code> đầy đủ; field được đánh dấu required ở output là field implementation luôn trả |
| Tìm kiếm: <code>GET /products?keywords=anime&category=BD</code> | Filter ở query | Mảng <code>ProductSummary</code>; không có kết quả vẫn có thể trả <code>[]</code> như một kết quả tìm kiếm thành công |
| Tạo: <code>POST /products</code> | <code>ProductCreation</code> trong body | Có thể trả <code>Product</code> hoặc chỉ <code>ProductMinimal</code>; header <code>Location</code> có thể chỉ tới resource mới |
| Thay thế: <code>PUT /products/{productReference}</code> | Identifier ở path và <code>ProductReplacement</code> đầy đủ trong body | Trạng thái <code>Product</code> mới sau khi thay thế |
| Sửa một phần: <code>PATCH /products/{productReference}</code> | Identifier ở path và <code>ProductModification</code> trong body | Trạng thái <code>Product</code> mới sau khi áp dụng thay đổi |
| Xóa: <code>DELETE /products/{productReference}</code> | Identifier ở path | Operation này có thể không trả response body thành công |

Ở operation tạo, consumer có thể gửi <code>supplierCode</code>; server dùng mã đó để tìm supplier và tự điền tên, đồng thời tự tạo <code>productReference</code> và <code>dateAdded</code>. Vì vậy, “Product information” trong request tạo không đồng nghĩa với “Product information” trong response: tên gọi có thể gần nhau nhưng tập trường và người chịu trách nhiệm tạo chúng khác nhau. Required trong mô hình khái niệm nói thuộc tính có thiết yếu cho một Product hay không; required trong input nói consumer phải gửi gì; required trong output nói server luôn trả gì. Với modification, các trường được phép thay thường đều optional vì request chỉ mang phần thực sự đổi.

Sách dùng một object <code>{"message":"A required product value is missing."}</code> làm mô hình lỗi tạm thời chung cho output 4xx/5xx. Cách này giúp hoàn tất bảng input/output trong lúc thiết kế, chưa phải hợp đồng lỗi cuối cùng. Cấu trúc lỗi chi tiết, mã lỗi và cách consumer xử lý được trình bày riêng ở [bài về lỗi API](/vi/notes/go/api-errors-and-problem-details/).

Khi chọn property cho từng model, giải quyết từng việc một: trước hết ghi các khái niệm bằng tên hoặc mô tả tạm; nhóm trường thuộc một sub-concept thành object; rồi chọn type, tên cuối và requiredness; lặp lại với object lồng; cuối cùng xem lại để bỏ dữ liệu không có lý do. Việc tách các bước giúp ta không tranh luận về tên hoặc kiểu trước khi biết resource cần diễn tả điều gì. Sau khi có mô hình cơ bản, các lượt thiết kế tiếp theo mới cân bằng rõ hơn giữa nhu cầu consumer, tính dễ dùng, hiệu năng và bảo mật.

### Chọn model, chọn field và bỏ body là ba cách giảm việc khác nhau

Khi một response đầy đủ quá lớn, trước hết hỏi consumer cần model tóm tắt hay đầy đủ. API có thể dùng media type riêng để mô tả những representation ổn định, hoặc chấp nhận preference như <code>Prefer: model=complete</code> và báo lựa chọn đã áp dụng bằng <code>Preference-Applied</code>. Token <code>model=complete</code> là quy ước của API, không tự có nghĩa chuẩn trên mọi server. <code>Accept</code> chọn representation; <code>Content-Type</code> nói server đã trả format nào. Giữ một default dễ đoán nếu consumer không gửi preference.

Nếu consumer chỉ cần một vài thuộc tính, API có thể công bố field selection thay vì tạo model mới cho mọi tổ hợp. Ví dụ <code>fields[account]=balance</code> thuộc quy ước JSON:API; một API JSON thường cũng có thể định nghĩa parameter riêng, nhưng cần allowlist, semantics rõ và giới hạn query cost. Lựa chọn field không cấp quyền xem dữ liệu: server vẫn kiểm tra quyền trên từng resource và field nhạy cảm.

Với POST hoặc PATCH, client đôi khi chỉ cần biết thao tác thành công và nơi tài nguyên mới nằm, không cần tải toàn bộ representation. Trong §13.5.2, sách minh họa <code>POST /account-applications</code> với <code>Prefer: model=none</code> hoặc <code>Prefer: return-no-content</code>: response vẫn là <code>201 Created</code>, có <code>Location</code> trỏ đến resource mới nhưng không có body. Tác giả chọn giữ <code>201</code> thay vì <code>204 No Content</code> để response vẫn báo rõ tài nguyên đã được tạo. Các giá trị <code>model=none</code>, <code>return-no-content</code>, <code>model=summarized</code> và <code>model=minimal</code> thuộc quy ước của API trong ví dụ, không phải token chuẩn. RFC 7240 định nghĩa các preference tùy chọn <code>return=minimal</code> và <code>return=representation</code>; server có thể không áp dụng chúng. Contract nên nói rõ preference nào được hỗ trợ, model mặc định khi client không gửi yêu cầu, và khi nào server dùng <code>Preference-Applied</code> để báo preference đã được áp dụng. Ngay cả response tạo resource không có body vẫn có thể cần header <code>Location</code>.

## 3. JSON cho ta kiểu dữ liệu, không tự định nghĩa ý nghĩa

JSON có object, array, string, number, boolean và <code>null</code>. Object nhóm những thuộc tính thuộc cùng một khái niệm. Array biểu diễn một dãy phần tử cùng vai trò. String phù hợp với văn bản và mã định danh; number phù hợp khi phép tính số học thực sự có ý nghĩa; boolean chỉ có hai trạng thái đúng/sai.

JSON là một định dạng trao đổi dạng văn bản, độc lập với ngôn ngữ lập trình; nó không phải chính mô hình dữ liệu. JSON phổ biến vì consumer có thể đọc và nhiều môi trường hỗ trợ, nhưng HTTP API không bắt buộc phải dùng JSON. Tùy dữ liệu và operation, một API có thể trao đổi XML, CSV, ảnh hoặc định dạng nhị phân. Dù chọn định dạng nào, hai phía vẫn cần thống nhất tên trường, kiểu, ý nghĩa và quy tắc diễn giải.

Chọn kiểu dựa trên cách consumer hiểu và dùng dữ liệu. Một số tài khoản như <code>"000482"</code> nên là string nếu các số 0 đầu có ý nghĩa. Mã quốc gia, mã sản phẩm hoặc ID ngoài hệ thống thường là mã, không phải đại lượng để cộng trừ. Với tiền, tránh chuỗi đã định dạng như <code>"$50.00"</code>; có thể gửi số nguyên theo đơn vị nhỏ nhất cùng mã tiền tệ, chẳng hạn <code>amountCents: 5000</code> và <code>currency: "USD"</code>, nếu đơn vị này phù hợp với miền nghiệp vụ.

Ngày giờ cũng cần hợp đồng rõ. Một chuỗi ISO 8601 có offset hoặc quy ước UTC thường dễ trao đổi hơn một chuỗi do giao diện người dùng định dạng. Nếu gửi epoch dạng số, phải nói rõ giây hay mili giây. Giá trị <code>2026-10-31T04:30:00Z</code> chỉ xác định rõ thời điểm theo UTC; một ngày lịch như <code>2026-10-31</code> lại không phải một thời điểm có múi giờ.

JSON không có kiểu ngày hay tiền tệ riêng. Vì vậy, trường <code>dateAdded</code> cần nói rõ là ngày lịch với định dạng như <code>YYYY-MM-DD</code> hay một thời điểm có múi giờ; trường giá cần nói rõ đơn vị và tiền tệ. Tên thuộc tính cũng nên theo một quy ước nhất quán, chẳng hạn dùng <code>productReference</code> xuyên suốt thay vì đổi qua lại giữa <code>product_reference</code> và các cách viết khác. Một kiểu dữ liệu hợp lệ về cú pháp vẫn có thể gây hiểu nhầm nếu thiếu đơn vị hoặc quy tắc đặt tên.

Trong các hình Product của sách, bảng mô hình khai báo <code>productReference</code> là integer và <code>price</code> là float, nhưng một vài JSON minh họa lại đặt các giá trị ấy trong dấu nháy. Trong JSON, dấu nháy biến chúng thành string. Khi công bố hợp đồng thật, schema và payload phải dùng cùng kiểu; ở đây ta theo kiểu trong bảng mô hình và không sao chép sự lệch nhau đó.

Figure 5.9 còn ghi <code>dateAdded</code> theo dạng <code>YYYY-MM-DD</code>, nhưng ví dụ của sách là <code>1997-18-09</code>. Tháng 18 không hợp lệ, nên ví dụ đó không thể biểu diễn một ngày theo định dạng đã nêu. Bản minh họa bên dưới dùng <code>1997-09-18</code>; đây là cách sửa ví dụ, không phải đổi ý nghĩa của field.

JSON không nói rằng các phần tử trong object có thứ tự ngữ nghĩa. Nếu thứ tự quan trọng, hãy dùng array và quy định cách sắp xếp. Chọn object khi nhóm trường theo một khái niệm; chọn array khi có nhiều phần tử cùng loại. Đừng lồng object sâu chỉ để bắt chước cấu trúc màn hình hoặc sơ đồ bảng.

## 4. ID là một phần của hợp đồng, không phải chi tiết kỹ thuật

Một identifier cho consumer biết họ đang nói về đối tượng nào qua nhiều request. Identifier thường cần ổn định lâu hơn tên hiển thị: người dùng có thể đổi tên, sản phẩm có thể đổi nhãn, còn consumer vẫn cần tham chiếu đúng hồ sơ cũ.

Trong ví dụ, <code>u-482</code> là ID công khai do server cấp. API không hứa nó là số thứ tự database. Nếu có mã chuẩn bên ngoài, chẳng hạn mã quốc gia, có thể đưa mã đó vào đúng nơi consumer cần và giữ ID nội bộ riêng khi có lý do. Đừng biến một ID tuần tự dễ đoán thành quyền truy cập; authorization vẫn phải kiểm tra quyền trên từng resource.

Tên ID nên nhất quán trong toàn API và nói rõ đối tượng khi ngữ cảnh chưa đủ, như <code>userId</code> hoặc <code>accountId</code>. Nếu cùng một khái niệm xuất hiện ở path, body và response, hãy giữ định dạng và quy tắc so sánh tương thích. ID không phải số đo: client không nên dựa vào việc có thể tăng ID lên một để tìm đối tượng kế tiếp.

## 5. Ba trạng thái dễ nhầm: absent, null và zero

Khi client gửi một object JSON, một property có thể vắng mặt, có giá trị <code>null</code>, hoặc có một giá trị cụ thể. Với kiểu như boolean và số, giá trị cụ thể có thể là <code>false</code> hoặc <code>0</code>. Chúng không phải những cách viết khác nhau của “không gửi gì”.

| Dữ liệu gửi | Cách hiểu trong ví dụ update | Trạng thái của hồ sơ |
| --- | --- | --- |
| Không có <code>bio</code> | Không yêu cầu đổi tiểu sử | Giữ nội dung cũ |
| <code>"bio": null</code> | Xóa tiểu sử theo quy ước patch đã chọn | Không còn tiểu sử |
| <code>"bio": "Thích chạy bộ"</code> | Thay nội dung tiểu sử | Lưu nội dung mới |
| Không có <code>emailNotifications</code> | Không yêu cầu đổi lựa chọn | Giữ giá trị cũ |
| <code>"emailNotifications": false</code> | Tắt email | Giá trị trở thành false |
| Không có <code>weeklyBudgetCents</code> | Không yêu cầu đổi giới hạn | Giữ giá trị cũ |
| <code>"weeklyBudgetCents": 0</code> | Đặt giới hạn thành 0 cent | Không cho phép chi tiêu |

Ý nghĩa trên là quyết định của hợp đồng và miền nghiệp vụ, không phải quy tắc mặc định của JSON. Một API khác có thể dùng <code>null</code> để lưu một giá trị rỗng tường minh, hoặc từ chối null hoàn toàn. Điều quan trọng là phải định nghĩa từng trường trong từng operation.

Từ “optional” chỉ cho biết property có thể vắng khỏi object theo schema. Nó không tự trả lời liệu <code>null</code> có hợp lệ hay không, và cũng không có nghĩa <code>false</code> hoặc <code>0</code> sẽ bị bỏ qua. Cần đọc cả danh sách <code>required</code>, kiểu được phép và semantics của operation.

## 6. Quy tắc update phụ thuộc cả HTTP method lẫn patch format

Với <code>PUT</code>, request thường biểu diễn trạng thái đầy đủ mà client muốn đặt cho target. Nếu một trường không có trong replacement model, client không thể mặc định rằng server sẽ giữ nguyên nó. Quy tắc thay thế phải theo HTTP contract của operation.

<code>PATCH</code> không tự định nghĩa ý nghĩa của từng trường. Nó áp dụng một patch document; media type của document quyết định cách diễn giải patch. Với JSON Merge Patch chuẩn, một property không xuất hiện giữ nguyên; property có giá trị mới được thêm hoặc thay; property mang <code>null</code> bị xóa khỏi object đích. Đây là lựa chọn phù hợp cho nhiều object, nhưng không phải định dạng cho mọi kiểu dữ liệu.

Giả sử server đang có hồ sơ như JSON ở đầu bài. Nếu client gửi:

```http
PATCH /users/u-482 HTTP/1.1
Content-Type: application/merge-patch+json

{"emailNotifications":false,"weeklyBudgetCents":0}
```

thì server giữ nguyên <code>bio</code>, tắt thông báo email và đặt giới hạn chi tiêu bằng 0. Trường bị bỏ qua không bị reset về zero. Nếu client gửi <code>{"bio":null}</code>, Merge Patch xóa property <code>bio</code>. Nếu gửi <code>{"bio":"Thích chạy bộ"}</code>, nó thay giá trị. Media type và hợp đồng API cho biết đây là một yêu cầu sửa, không phải một JSON object bất kỳ.

Merge Patch có giới hạn: null được dành cho thao tác xóa nên không thể dùng cùng định dạng để đặt một property thành giá trị JSON null tường minh. Patch object cũng thay trọn một array thay vì sửa riêng từng phần tử bên trong array. Nếu API cần các thao tác đó, hãy chọn patch format khác hoặc thiết kế operation cụ thể, rồi mô tả semantics riêng. Đừng giả định mọi PATCH hiểu absent và null giống nhau.

Mô hình dữ liệu cũng làm rõ khác biệt giữa hai input này. Với <code>PUT</code>, body cần mô tả toàn bộ phần trạng thái consumer được phép thay thế; nếu thiếu một trường trong replacement model, client không nên đoán server sẽ giữ giá trị cũ. Với <code>PATCH</code>, body có thể là một tập thay đổi nhỏ và từng property được phép thay thường không bắt buộc. Nếu một trường không được sửa sau khi tạo, hãy loại nó khỏi replacement/modification model thay vì chỉ dựa vào giao diện không gửi trường đó. Chẳng hạn, nếu supplier được chốt khi tạo Product và không thể đổi sau đó, đừng nhận supplier trong model sửa; chỉ cho phép thay nhà cung cấp nếu contract thực sự công bố khả năng đó.

Một cách triển khai được sách nêu là nhận complete model hoặc modification model khi xử lý <code>PUT</code>, rồi bỏ qua các property thừa để tránh lỗi không cần thiết. Đây là một chính sách, không phải yêu cầu chung của HTTP: bỏ qua có thể làm typo bị im lặng, còn từ chối field lạ giúp phát hiện client gửi sai. Hãy chọn và công bố hành vi của API; đừng để consumer phải suy ra nó từ code.

Chương 13 còn nhìn PATCH từ góc độ request size: PUT thường truyền toàn bộ phần trạng thái được thay, còn PATCH có thể chỉ truyền field đổi. Điều đó hữu ích khi resource lớn, thay đổi ít và pattern lặp đủ thường xuyên để giảm bytes, thời gian xử lý hoặc chi phí truyền dữ liệu; với một object nhỏ và một lần cập nhật hiếm, phần tiết kiệm có thể không đáng kể. Chọn theo workload và giữ semantics của media type rõ ràng—không biến PATCH thành “JSON tùy ý”.

## 7. Go struct có thể làm mất khác biệt giữa absent, null và zero

Một struct Go thường khởi tạo field chưa có trong request bằng zero value: string thành <code>""</code>, số thành <code>0</code>, boolean thành <code>false</code>. Khi decode vào struct mới, JSON có một field bị bỏ qua sẽ để lại zero value đó. Với field kiểu giá trị, <code>null</code> thường không đổi giá trị đang có và không báo lỗi; nếu struct vừa tạo, nó vẫn thường là zero. Vì vậy, chỉ nhìn field sau khi decode thì có thể không biết client đã gửi <code>0</code> hay không gửi property.

Pointer giúp phân biệt một số trường hợp nhưng không tự giải quyết đủ cả ba trạng thái. Với một pointer, vắng mặt và <code>null</code> đều có thể trở thành <code>nil</code>; giá trị khác null tạo giá trị được trỏ tới. Nếu operation cần phân biệt absent, null và value, decoder phải lưu sự hiện diện của key, ví dụ bằng một kiểu field có trạng thái tường minh:

```go
type OptionalField[T any] struct {
    Present bool
    Null    bool
    Value   T
}
```

Đoạn trên chỉ mô tả dữ liệu trạng thái. Cần một custom decoder hoặc bước decode riêng để đánh dấu <code>Present</code> khi key thực sự xuất hiện và <code>Null</code> khi token là null. Sau đó, tầng xử lý request mới áp dụng quy tắc nghiệp vụ: bỏ qua, xóa, hay xác nhận giá trị mới. Tạo DTO mới cho từng request để trạng thái decode trước đó không bị giữ lại.

Một số hành vi khác của Go cũng ảnh hưởng wire contract:

- <code>omitempty</code> điều khiển việc marshal output; nó không giúp decoder biết client đã gửi field hay chưa.
- <code>encoding/json</code> mặc định bỏ qua key object không khớp field Go. Có thể bật <code>Decoder.DisallowUnknownFields</code>, nhưng chính sách strict có thể làm client cũ lỗi khi server thêm property. Hãy chọn theo hướng tương thích cần hỗ trợ.
- Khi decode JSON vào <code>map[string]any</code>, number mặc định thành <code>float64</code>. Nếu cần giữ cách biểu diễn số trước khi quyết định kiểu, <code>Decoder.UseNumber</code> cho phép xử lý qua <code>json.Number</code>. Với message đã biết cấu trúc, kiểu Go cụ thể thường giúp bắt lỗi kiểu rõ hơn.
- Với API <code>encoding/json</code>, method JSON được promote từ field embedded có thể làm thay đổi toàn bộ representation của struct ngoài. Phần dưới theo dõi cả chiều encode lẫn decode.
- JSON chỉ giữ phần thời gian lịch của <code>time.Time</code>, không giữ monotonic clock reading của process. Phần dưới giải thích vì sao cùng một instant có thể làm <code>==</code> trả về <code>false</code>.

### Embed `time.Time` có thể thay cả JSON object

Hãy giả sử một event cần giữ mã định danh và thời điểm:

```go
type Event struct {
    ID int `json:"id"`
    time.Time
}
```

Embedding đưa các method của `time.Time` vào method set của `Event`. Vì `time.Time` có `MarshalJSON`, `Event` cũng thỏa `json.Marshaler`. Khi `json.Marshal` nhìn thấy interface này, nó gọi method được promote trước khi đi qua từng field của struct. Kết quả có dạng một JSON string chứa timestamp; field `ID` không nằm trong object như người đọc có thể mong đợi.

Chiều decode có một đường gọi riêng. `*Event` có thể nhận method `UnmarshalJSON` được promote từ `*time.Time`. Khi đó, `json.Unmarshal` đưa cả JSON value vào method của `time.Time`; một object có cả `id` lẫn thời gian không được tự động giải thành hai field của `Event` theo cách ta dự tính.

Nếu `time.Time` chỉ là dữ liệu của event, đặt nó vào field có tên để không promote method lên object ngoài:

```go
type Event struct {
    ID   int       `json:"id"`
    Time time.Time `json:"time"`
}
```

Nếu struct cần embed vì một lý do khác, hãy tự định nghĩa representation cho cả object và xử lý cả `MarshalJSON` lẫn `UnmarshalJSON` khi cần round-trip. Go 1.27 đưa `encoding/json/v2` vào trạng thái phát hành chính thức (generally available); package này có default chặt hơn và quy tắc embed riêng: field Go được embed như JSON nếu không đặt tên JSON; struct được embed không được tự implement JSON methods. Package `encoding/json` cũ vẫn được hỗ trợ theo cam kết tương thích và trong Go 1.27 chạy trên implementation v2; semantics marshal/unmarshal được giữ, dù text của một số lỗi có thể khác. Đoạn này mô tả API `encoding/json`, nên đừng mặc định hành vi đó áp dụng nguyên xi cho `encoding/json/v2`.

### JSON giữ thời gian lịch, không giữ monotonic reading

`time.Now()` thường tạo `time.Time` có cả wall-clock reading để nói “mấy giờ” và monotonic reading để đo thời lượng trong process. Monotonic reading không có ý nghĩa sau khi giá trị rời process, nên `MarshalJSON` không ghi nó vào chuỗi timestamp. Khi decode chuỗi đó, giá trị mới chỉ có wall-clock reading.

```go
original := time.Now()
wire, _ := json.Marshal(original)

var restored time.Time
_ = json.Unmarshal(wire, &restored)

sameInstant := original.Equal(restored) // true nếu wall time được giữ nguyên
sameValue := original == restored      // false: chỉ original có monotonic reading
```

`==` so sánh cả instant, location và monotonic reading. `Time.Equal` hỏi hai giá trị có biểu diễn cùng instant không; nếu chỉ một bên còn monotonic reading, phép so sánh dùng wall time. Vì vậy, dùng `Equal` để so sánh thời điểm. Nếu phải dùng `time.Time` làm map hoặc database key, chuẩn hóa cả location lẫn monotonic reading trước; không dùng `==` như phép so instant. Hợp đồng API vẫn cần nói rõ timezone hoặc quy tắc UTC nếu consumer phụ thuộc vào cách hiển thị thời gian.

Có hai chi tiết riêng cần giữ rõ khi chuẩn hóa:

- `t.Round(0)` là cách được tài liệu Go khuyến nghị để bỏ monotonic reading. Sách cũng dùng `t.Truncate(0)`; với duration bằng 0, nó bỏ monotonic reading mà không đổi wall time.
- `Time.MarshalJSON` ghi offset của thời điểm nhưng không lưu tên location như `America/New_York` hay toàn bộ quy tắc DST của nó. Nếu representation cần ổn định giữa các máy, chuẩn hóa sang UTC trước khi serialize. Nếu consumer cần lịch địa phương và quy tắc múi giờ, gửi thêm tên IANA như một field riêng; offset hiện tại không đủ để tái tạo các quy tắc tương lai.

Khi một bài kiểm tra cần so sánh cả struct bằng `==`, chỉ bỏ monotonic reading có thể vẫn chưa đủ nếu hai `Time` dùng location khác nhau. Chuẩn hóa cùng location, thường là UTC, rồi bỏ monotonic reading; còn khi câu hỏi chỉ là “cùng một instant không?”, dùng `Time.Equal`.

### Decode JSON vào `map[string]any`

Map hữu ích khi shape của object chưa biết trước, nhưng nó đổi một hợp đồng có kiểu thành các giá trị động. Với `encoding/json`, mọi JSON number decode vào `any` thành `float64` mặc định, kể cả số nguyên:

```go
var payload map[string]any
if err := json.Unmarshal([]byte(`{"id": 32}`), &payload); err != nil {
    return err
}

id, ok := payload["id"].(float64) // ok; kiểu động là float64
if !ok {
    return fmt.Errorf("id is not a JSON number")
}
_ = id
```

Ép trực tiếp bằng `payload["id"].(int)` sẽ panic nếu key tồn tại nhưng kiểu động là `float64`. Còn chuyển `float64` sang số nguyên mà không kiểm tra miền và độ chính xác có thể làm sai dữ liệu lớn; `float64` không biểu diễn chính xác mọi số nguyên lớn hơn `2^53`.

Nếu shape đã biết, decode vào struct có field kiểu cụ thể. Nếu shape phải linh hoạt nhưng vẫn cần đọc số nguyên chính xác, dùng `Decoder.UseNumber`; giá trị sẽ thành `json.Number`, rồi parse bằng `Int64` hoặc `Float64` và xử lý lỗi. `UseNumber` giữ cách viết số để ta quyết định kiểu sau, nhưng không tự xác nhận giá trị hợp lệ cho nghiệp vụ.

Các quy tắc này áp dụng ở biên decode/encode. Chúng không thay thế validation nghiệp vụ, và không nên đưa quy tắc trạng thái hay quyền truy cập vào DTO. DTO giữ dữ liệu; decoder diễn giải wire format; service/use case quyết định request có hợp lệ với trạng thái hiện tại không.

## 8. JSON Schema mô tả cấu trúc; nó không định nghĩa toàn bộ nghiệp vụ

JSON Schema là một cách mô tả những JSON instance nào phù hợp với một cấu trúc: kiểu object, property, kiểu phần tử, giới hạn cơ bản và danh sách field bắt buộc. OpenAPI dùng Schema Object để mô tả kiểu dữ liệu của operation và resource. Bản mô tả này giúp người đọc, công cụ tài liệu, mock, client generator hoặc validator hiểu cấu trúc; việc dùng generator là lựa chọn riêng.

JSON Schema không chỉ sống bên trong OpenAPI. Có thể dùng nó độc lập để mô tả hoặc kiểm tra JSON, và một số hệ thống còn dùng schema để sinh form cùng kiểm tra đầu vào. Trong OpenAPI, ta giữ tài liệu API ở JSON hoặc YAML; các Schema Object vẫn tuân theo dialect tương ứng của OpenAPI. Nhờ vậy, một mô hình dữ liệu có thể phục vụ việc thiết kế, viết tài liệu, tạo mock và kiểm tra mà không cần duy trì một bảng spreadsheet song song với cùng thông tin.

Mô hình resource dùng lại thường được đặt trong <code>components.schemas</code>. Tên như <code>Product</code> là khóa giúp tài liệu trỏ tới schema; nó không tự trở thành tên field trên dây truyền và không có một kiểu viết bắt buộc. PascalCase thường gặp vì các tên đó hiện trong tài liệu. Component chưa ảnh hưởng operation nào cho tới khi request, response hoặc vị trí khác tham chiếu nó.

Ta có thể bắt đầu bằng một schema object rỗng rồi thêm <code>properties</code>; mỗi property lại có schema riêng. Schema rỗng chỉ là khung để điền tiếp: nó chấp nhận instance bất kỳ, nên chưa mô tả một hợp đồng Product có ích.

```yaml
components:
  schemas:
    Product:
      type: object
      required:
        - productReference
        - name
        - category
        - price
        - dateAdded
        - isProductUnavailable
        - supplier
      properties:
        productReference:
          type: integer
          description: Mã định danh duy nhất
        name:
          type: string
        description:
          type: string
        keywords:
          type: array
          items:
            type: string
        category:
          type: string
        price:
          type: number
          description: Giá tính bằng USD
        dateAdded:
          type: string
          format: date
        isProductUnavailable:
          type: boolean
          description: Sản phẩm tạm thời không có hàng
        supplier:
          type: object
          required: [supplierCode, name]
          properties:
            supplierCode:
              type: string
              description: Mã định danh duy nhất của nhà cung cấp
            name:
              type: string
```

Ở đây <code>properties</code> mô tả các field, còn <code>required</code> đặt tại đúng object và liệt kê tên field cần có. Vì <code>supplier</code> là object lồng, các field bắt buộc bên trong nó cần một danh sách <code>required</code> riêng. JSON Schema dùng <code>number</code> cho cả giá trị thập phân; bảng của sách gọi <code>price</code> là float để người thiết kế hiểu ý nghĩa số học. Một ví dụ Product phù hợp với kiểu trên là:

```json
{
  "productReference": 12345,
  "name": "Cowboy Bebop",
  "description": "An amazing ...",
  "keywords": ["anime"],
  "category": "BD",
  "price": 49.99,
  "dateAdded": "1997-09-18",
  "isProductUnavailable": false,
  "supplier": {
    "supplierCode": "SUNR",
    "name": "Sunrise"
  }
}
```

Đây là mô hình Product đầy đủ, không phải body thích hợp cho mọi operation. Schema tạo sản phẩm cần bỏ các giá trị server tự cấp; schema danh sách có thể chỉ giữ summary. Việc đặt schema ở một component chung giúp các operation tham chiếu một định nghĩa nhất quán, rồi từng operation vẫn có thể dùng mô hình riêng đúng với hướng input/output của nó.

Ví dụ, response hồ sơ và patch body có tập field khác nhau. Response cần ID do server cấp. Patch body không được phép thay ID; các field đều có thể vắng vì client chỉ gửi phần cần đổi. Schema của patch cũng phải cho phép null ở <code>bio</code> nếu API dùng null để xóa.

```yaml
Profile:
  type: object
  properties:
    id:
      type: string
      description: ID công khai do server cấp
    displayName:
      type: string
      minLength: 1
    bio:
      type: string
    emailNotifications:
      type: boolean
    weeklyBudgetCents:
      type: integer
      minimum: 0
  required:
    - id
    - displayName
    - emailNotifications
    - weeklyBudgetCents
  additionalProperties: false

ProfileMergePatch:
  type: object
  properties:
    bio:
      type: [string, "null"]
    emailNotifications:
      type: boolean
    weeklyBudgetCents:
      type: integer
      minimum: 0
  additionalProperties: false
```

Trong <code>Profile</code>, <code>bio</code> có thể vắng nhưng nếu có thì phải là string. Trong patch, <code>bio</code> có thể vắng, là string hoặc là null; media type Merge Patch quy định null có nghĩa xóa. <code>id</code> không xuất hiện trong schema patch, nên client không thể dùng operation này để thay ID. <code>required</code> ở object ngoài chỉ áp dụng cho object đó; nếu property lồng bên trong cũng là object, nó cần danh sách <code>required</code> riêng.

Schema mô tả được kiểu và nhiều ràng buộc cục bộ, nhưng chưa chắc diễn tả được mọi quy tắc miền. Ví dụ, <code>weeklyBudgetCents</code> có thể là số nguyên không âm theo schema, nhưng mức tối đa có thể còn phụ thuộc gói tài khoản, quyền người gọi hoặc trạng thái hiện tại. Những điều kiện đó thuộc xử lý nghiệp vụ sau khi request được decode.

## 9. Đọc các keyword schema theo đúng vai trò

Một Schema Object có thể mô tả cả object lớn lẫn một property bên trong object đó. Với một object, <code>type: object</code> nói kiểu của giá trị; <code>properties</code> là map từ tên field sang schema riêng của field. Mỗi schema con lại có thể là giá trị đơn, object lồng hoặc array.

| Hình dạng dữ liệu | Schema mô tả | Cách đọc |
| --- | --- | --- |
| Property đơn | <code>type: string</code>, <code>type: integer</code>, <code>type: number</code>, <code>type: boolean</code> | Giá trị phải thuộc kiểu đã nêu; <code>description</code> giải thích cho người đọc, không tự tạo điều kiện kiểm tra. |
| Object lồng | <code>type: object</code> cùng <code>properties</code> | Mỗi field con có schema của nó, có thể tiếp tục lồng sâu hơn nếu có lý do. |
| Array | <code>type: array</code> cùng <code>items</code> | <code>items</code> mô tả từng phần tử, không mô tả toàn bộ danh sách. |

Ba keyword <code>type</code>, <code>required</code> và <code>properties</code> có thể xuất hiện theo bất kỳ thứ tự nào; chúng không phải các bước chạy từ trên xuống. Sách khuyến nghị viết <code>type</code>, rồi <code>required</code>, rồi <code>properties</code> để người đọc thấy kiểu và điều kiện hiện diện trước một danh sách field dài. Đây là quy ước giúp đọc dễ hơn, không làm thay đổi nghĩa của schema. JSON object là tập hợp các cặp tên–giá trị không có thứ tự; công cụ phải hiểu keyword theo tên, không dựa vào vị trí của nó.

Trong Product, <code>supplier</code> là object có hai field con; <code>keywords</code> là array gồm các string. Có thể mô tả hai field trong phần <code>properties</code> như sau:

```yaml
properties:
  keywords:
    type: array
    items:
      type: string
  supplier:
    type: object
    required:
      - supplierCode
      - name
    properties:
      supplierCode:
        type: string
      name:
        type: string
```

Các điều kiện về số phần tử là một quy tắc khác với kiểu phần tử: nếu danh sách không được rỗng, schema cần thêm <code>minItems</code>; nếu có giới hạn trên thì dùng <code>maxItems</code>. Không suy ra giới hạn kích thước chỉ từ <code>type: array</code> hoặc <code>items</code>.

<code>required</code> thuộc về một object và liệt kê tên các property phải hiện diện trong object ấy. Danh sách ở Product gốc có thể yêu cầu <code>supplier</code>; object Supplier lồng bên trong lại có danh sách riêng cho <code>supplierCode</code> và <code>name</code>. Required ở object cha không tự truyền xuống object con. Chiều dữ liệu cũng quan trọng: với input, consumer phải gửi các field được yêu cầu; với output, provider phải trả chúng. Mỗi operation cần schema phù hợp, vì Product đầy đủ, request tạo và response tóm tắt có thể có các danh sách required khác nhau.

Khai báo field dưới <code>properties</code> không làm nó tự thành bắt buộc. Nếu tên field không có trong danh sách <code>required</code>, object vẫn có thể bỏ field đó. Điều này độc lập với null: field tùy chọn có thể vắng nhưng vẫn không chấp nhận <code>null</code>, trừ khi schema cho phép kiểu null tường minh.

JSON Schema dùng <code>number</code> cho số nguyên hoặc số thập phân; không có kiểu <code>float</code> hay <code>double</code> riêng. <code>integer</code> là giá trị số không có phần thập phân theo định nghĩa toán học của JSON Schema. Vì thế, Product dùng <code>number</code> cho giá, còn một số lượng đếm được có thể dùng <code>integer</code>.

<code>format</code> bổ sung cách diễn giải cho string như <code>date</code>, <code>time</code>, <code>date-time</code> hoặc <code>duration</code>; nó không thay <code>type: string</code>. Figure 7.5 ở p193 và Listing 7.5 ở p194 đều cho thấy ví dụ <code>1997-18-09</code> dù hợp đồng nói ngày theo dạng <code>YYYY-MM-DD</code>. Tháng 18 không tồn tại. Ví dụ đúng định dạng có thể là <code>1997-09-18</code>, và thời điểm tương ứng là <code>1997-09-18T13:08:23+00:00</code>. Cách dùng <code>format</code> còn tùy validator: có công cụ coi nó là annotation, có công cụ chỉ kiểm tra khi assertion được bật và format được hỗ trợ.

Một schema object cơ bản thường dùng các keyword sau:

- <code>type: object</code> nói instance là object.
- <code>properties</code> mô tả schema của từng property nếu property ấy xuất hiện.
- <code>required</code> ở object hiện tại liệt kê những tên property không được thiếu.
- <code>items</code> mô tả schema của từng phần tử array.
- <code>minimum</code>, <code>maxLength</code>, <code>pattern</code>, <code>minItems</code> và những keyword tương tự giới hạn giá trị theo kiểu phù hợp.
- <code>additionalProperties</code> quyết định có cho phép property chưa được liệt kê hay không khi schema đặt rõ chính sách đó.

Nếu không khai báo <code>additionalProperties</code> hay một quy tắc tương ứng, JSON Schema không mặc định từ chối property chỉ vì nó chưa được liệt kê. Hãy chọn chính sách mở hay đóng dựa trên cách API cần tiến hóa; từ chối mọi field lạ có thể khiến client cũ khó tương thích khi server bổ sung dữ liệu.

<code>null</code> là một kiểu JSON riêng. Trong JSON Schema 2020-12, muốn chấp nhận string hoặc null thì schema phải nói rõ, chẳng hạn <code>type: [string, "null"]</code>. Đặt <code>format: date-time</code> không tự buộc instance thành string; hãy khai báo <code>type: string</code> và thêm format. Validator có thể coi <code>format</code> là annotation hoặc kiểm tra thêm; đừng mặc định mọi công cụ đều xác nhận format giống nhau.

### Ràng buộc một ma trận lồng ở đúng từng tầng

Bài màn hình 36 × 36 trong W080 cho thấy vì sao một array lồng cần ràng buộc ở nhiều chỗ. <code>items</code> của array ngoài mô tả một hàng; <code>items</code> của hàng mô tả một pixel. Muốn đúng 36 hàng và đúng 36 pixel mỗi hàng, đặt <code>minItems: 36</code> cùng <code>maxItems: 36</code> ở cả hai schema array. Nếu chỉ đặt <code>items</code>, ta mới giới hạn kiểu của phần tử, chưa giới hạn số phần tử. Tương tự, RGB cần ba số nguyên nên giới hạn độ dài mảng ngay tại property RGB; miền 0–255 là quyết định hợp đồng cho từng kênh, còn <code>minimum</code>/<code>maximum</code> của brightness áp dụng cho giá trị số chứ không cho array.

Trong bài album ở W080, <code>comment</code> xuất hiện ở một phần tử nhưng vắng ở phần tử khác; vì vậy nó nằm trong <code>properties</code> chứ không có trong <code>required</code>. Điều đó vẫn không cho phép giá trị <code>null</code>. Lời giải của sách minh họa đúng cấu trúc và kiểu; nó không thêm các giới hạn kích thước hoặc miền RGB. Xem ví dụ đầy đủ ở [bài OpenAPI và hợp đồng có thể kiểm tra](/vi/notes/go/api-openapi-design-and-reusable-schemas/) §28, bài 7.1. Trước khi dùng các giới hạn bổ sung trong API thật, hãy xác nhận định dạng thiết bị thực sự yêu cầu chúng.


## 10. Phân biệt JSON Schema với phiên bản OpenAPI và generator

JSON Schema là bộ keyword mô tả và kiểm tra JSON; OpenAPI là tài liệu mô tả API HTTP, trong đó có thể đặt schema cho request, response, parameter và header. Schema được sử dụng trong tài liệu OpenAPI phải theo dialect tương ứng với phiên bản OpenAPI và cấu hình tài liệu.

Các ví dụ trong sách phản ánh phiên bản OpenAPI được dùng khi sách được viết. OAS 3.0 định nghĩa Schema Object như một tập con mở rộng của JSON Schema Wright Draft 00; <code>null</code> thường được mô tả bằng <code>nullable: true</code>. Từ OAS 3.1, Schema Object là một superset của JSON Schema Draft 2020-12 cộng với vocabulary của OpenAPI; OAS 3.2.1 tiếp tục dùng dialect đặc thù của mình. Đây không phải một lý do để tự động đổi version: toolchain có thể chưa hỗ trợ cùng keyword hoặc cách kiểm tra. Hãy ghi rõ version, dialect và khả năng của validator/generator đang dùng, rồi xác nhận tài liệu phản ánh hợp đồng thực tế.

Trong OpenAPI, <code>$ref: '#/components/schemas/Profile'</code> có thể trỏ tới một schema dùng lại thay vì chép cùng cấu trúc vào nhiều chỗ. Reference tiết kiệm lặp nhưng nếu mọi operation bị buộc dùng một schema duy nhất thì input và output có thể bị gộp sai; cách tổ chức components và refs sẽ được triển khai riêng ở bài về OpenAPI. Generator biến schema thành mã hoặc client tiện dụng; điều đó không chứng minh rằng request runtime đã được validate. Ngược lại, runtime validator chỉ kiểm tra quy tắc mà nó hỗ trợ và được cấu hình để chạy. Schema cũng không tự tạo ra validation xuyên field, authorization, kiểm tra trạng thái hiện tại hay transaction. Đây là các lớp khác nhau:

1. **Parse:** body có phải JSON hợp lệ và đúng giới hạn kích thước không?
2. **Decode:** kiểu và cấu trúc có thể chuyển vào DTO mà không mất thông tin cần giữ không?
3. **Validate cấu trúc:** field có đúng kiểu, bắt buộc, định dạng và giới hạn đã công bố không?
4. **Validate nghiệp vụ:** người gọi có quyền sửa field này không; giá trị có hợp với gói và trạng thái hiện tại không?
5. **Thực hiện thay đổi:** cập nhật có an toàn trước concurrency và lỗi hạ tầng không?

Một API có thể dùng cả code generation lẫn runtime validation. Chúng phục vụ mục tiêu khác nhau và nên được kiểm tra độc lập trong pipeline triển khai.

## 11. Schema tương thích là quan hệ giữa producer và consumer

Thay đổi schema không chỉ là sửa một file. Có thể có nhiều phiên bản client đang đọc cùng response, và nhiều server đang nhận request từ client khác nhau. Tương thích phụ thuộc phía nào thay đổi và mỗi phía xử lý field lạ hoặc field thiếu ra sao.

Một số thay đổi thường ít gây gián đoạn hơn khi các bên tuân theo cùng quy ước:

- Thêm một response property không bắt buộc có thể tương thích với client bỏ qua field lạ; client strict hoặc generator cũ vẫn có thể gặp lỗi.
- Thêm một field bắt buộc vào request khiến client cũ không gửi field đó có thể bị từ chối.
- Thêm field response mà client mới coi là bắt buộc có thể không hoạt động với server cũ chưa gửi field.
- Đổi kiểu từ string sang array, hoặc giữ tên field nhưng đổi ý nghĩa, thường phá giả định đã có của consumer.
- Thay đổi enum có thể làm client không xử lý giá trị mới nếu code của họ giả định danh sách đóng.

Quy tắc an toàn thường là **thêm ý nghĩa mới bằng field mới, không đổi lén ý nghĩa đã công bố**. Một media type có thể xác định parser và vocabulary mà message dùng; format có cấu trúc rõ giúp các bên dựa vào khung chung, còn nội dung linh hoạt hơn đòi consumer hiểu đúng vocabulary. Dù chọn cách nào, media type không tự bảo đảm mọi thay đổi đều tương thích. Server có thể từ chối property mới; client có thể fail khi gặp property chưa biết; field mới có thể vô tình chứa thông tin nhạy cảm. Hãy xác định khả năng tương thích theo từng chiều request và response, rồi kiểm tra hành vi của các client/server thật. Schema cũng không quyết định việc gửi lại một request có lặp side effect hay không; đó là semantics của operation và chính sách retry.

Khi cần thay đổi không tương thích, có thể phục vụ đồng thời contract cũ và mới trong một giai đoạn, chuyển consumer theo kế hoạch, theo dõi việc sử dụng rồi mới gỡ contract cũ. Cần giữ bộ từ vựng và ý nghĩa ổn định, không chỉ giữ tên property. Phiên bản media type hoặc API có ích khi nó giúp consumer chọn đúng hợp đồng; thêm một số version vào URL không tự làm migration an toàn.

Cookbook minh họa quy tắc này bằng một message có nhiều thế hệ consumer. Thay vì đổi hoặc xóa field `name` ngay khi muốn tách họ tên, producer có thể tiếp tục gửi `name` và bổ sung `givenName`, `familyName`; consumer mới đọc field mới, còn consumer cũ vẫn đọc được field đã biết. Server nhận dữ liệu cũ và mới cũng có thể ánh xạ cả hai dạng vào mô hình nội bộ, miễn là quy tắc ưu tiên khi cả hai cùng xuất hiện được định nghĩa rõ. Đây là tương thích do contract và parser phối hợp tạo ra, không phải phép màu của JSON.

Sách còn minh họa thêm một collection kiểu name/value pair có thể mang giá trị scalar, array hoặc object. Cấu trúc linh hoạt đó giúp mở rộng message, nhưng consumer cần biết vocabulary, kiểu dữ liệu và ý nghĩa của từng tên; một object linh hoạt không làm mất nhu cầu kiểm tra dữ liệu. Một envelope như `message` hoặc `person` cũng có thể dành chỗ để sau này thêm `personv2`, metadata hay link ở bên trong. Nếu client cũ đọc trực tiếp các property ở root, chuyển toàn bộ chúng vào một envelope mới vẫn là thay đổi breaking. Hãy thiết kế điểm mở rộng từ đầu và xác định rõ consumer phải bỏ qua property chưa biết hay từ chối chúng; validator nghiêm có thể làm một field “chỉ thêm vào” vẫn gây lỗi.

## 12. Chọn mức dữ liệu giúp consumer làm đúng việc

Một response quá ít dữ liệu buộc consumer gọi thêm nhiều endpoint. Một response quá lớn gửi theo mọi lần đọc làm tăng payload, ghép nhầm dữ liệu và khiến contract khó thay đổi. Hãy chọn dữ liệu theo operation: danh sách có thể dùng summary; trang chi tiết có thể trả complete model; một quan hệ có thể chỉ cần identifier, summary hoặc resource đầy đủ tùy thao tác tiếp theo. Kết quả danh sách không bắt buộc là một array trần. Một object bao ngoài có thể đặt <code>items</code> cạnh metadata như cursor hoặc tổng số, để response có chỗ mở rộng khi cần phân trang.

Với quan hệ một-nhiều nhỏ, có giới hạn và thường được đọc cùng cha, embed có thể làm một lần đọc đủ dùng. Nếu danh sách có thể tăng không giới hạn, cần phân trang, lọc, sắp xếp hoặc có vòng đời riêng, hãy cân nhắc collection/resource riêng. Quan hệ nhiều-nhiều thường cần định danh tham chiếu rõ hơn thay vì nhân bản bản sao không đồng bộ ở nhiều response.

Đó là quyết định về hợp đồng API, không phải chỉ dẫn rằng database phải lưu nested JSON hay phải chuẩn hóa thành bảng. Trong database quan hệ, chuẩn hóa có thể giảm lặp và lỗi cập nhật nhưng cần join; denormalization có thể giúp đường đọc cụ thể nhưng phát sinh chi phí đồng bộ khi ghi. API cũng có thể trả dữ liệu đã ghép sẵn trong khi lưu trữ vẫn chuẩn hóa. Chọn dựa trên cách consumer đọc, tần suất thay đổi, kích thước và chi phí vận hành; đừng suy ra một mô hình từ mô hình kia.

Một danh sách giao dịch thường cần nhiều hơn ID: thời điểm, người nhận hoặc nội dung, số tiền kèm đơn vị tiền tệ và trạng thái có thể giúp consumer dựng ngay danh sách lịch sử. Nếu response chỉ trả ID, màn hình có thể phải gọi thêm một lần cho từng giao dịch; nếu trả toàn bộ mô hình tài khoản cùng mỗi dòng thì payload lặp lại dữ liệu không liên quan. Hãy chọn summary hoặc complete transaction model theo bước tiếp theo của consumer, đồng thời giữ ranh giới dữ liệu nhạy cảm.

### Bài tập: tìm khóa học cần danh sách để so sánh, không cần mọi chi tiết

Nền tảng học trực tuyến có hàng nghìn đến hàng chục nghìn khóa học thuộc hàng trăm lĩnh vực. Người dùng muốn tìm theo lĩnh vực, mô tả và điểm đánh giá. Một `GET /courses` trả tất cả khóa học nhưng mỗi phần tử chỉ có `id` và `name` chưa giải quyết được nhu cầu đó: client không thể lọc bằng các trường còn thiếu, có thể phải tải chi tiết từng khóa học, và số kết quả không có giới hạn.

Hãy tách **trường dùng để tìm** khỏi **độ chi tiết cần trả**. Hợp đồng có thể nhận các filter đã được API công bố, như `domain`, từ khóa trong `description` và ngưỡng `minStars`; không nên cho client gửi biểu thức database tùy ý. Kết quả danh sách nên phân trang và trả summary đủ để so sánh: định danh, tên, lĩnh vực và điểm đánh giá, kèm đoạn mô tả ngắn nếu người dùng cần phân biệt kết quả. Trang `GET /courses/{courseId}` có thể trả mô tả đầy đủ và các bài học khi người dùng mở một khóa học.

Đây là một hướng thiết kế cho exercise, không phải bộ filter duy nhất mà sách quy định. Chỉ thêm filter có ý nghĩa sản phẩm và có thể hỗ trợ bằng ngân sách truy vấn phù hợp. Nếu mô tả dài được dùng để tìm kiếm, điều đó không bắt buộc phải gửi toàn bộ mô tả trong mọi dòng danh sách; ngược lại, giấu hết thông tin so sánh trong trang chi tiết có thể buộc client gọi quá nhiều lần.

## 13. Làm dữ liệu dễ diễn giải và dùng lại

Consumer của API có thể là lập trình viên, ứng dụng khác, người phân tích hoặc người kiểm tra chất lượng; trải nghiệm của họ không giống nhau, nhưng đều phụ thuộc vào dữ liệu có thể tìm và diễn giải được. Một hợp đồng dễ dùng không bắt consumer đoán đơn vị, mã trạng thái hoặc múi giờ. Dùng tên dễ hiểu và thống nhất casing. Hạn chế viết tắt riêng của provider. Với code enum, giữ giá trị ổn định và cung cấp ý nghĩa; đừng bắt consumer suy ra từ nhãn giao diện có thể đổi ngôn ngữ.

Tính nhất quán còn cần đi qua các operation liên quan. Sách minh họa SOCNET bằng cùng một người nhưng hai cách gọi: thêm bạn cần `userId`, còn nhắn tin cho người đó lại cần `friendId`. Nếu cả hai đều chỉ cùng một danh tính, consumer phải tự nhớ và chuyển đổi hai quy ước. Giữ tên và ý nghĩa ổn định giữa các operation giúp giảm phần “dịch” đó và hạn chế nhầm lẫn.

Thiết kế API cũng ảnh hưởng tới trải nghiệm của người dùng cuối. Một thông báo như “Không thể tạo tài khoản” quá chung để người dùng hiểu chuyện gì đã xảy ra. Hợp đồng lỗi nên giúp ứng dụng đưa ra thông tin hữu ích, nhất quán; phần cấu trúc lỗi và Problem Details được giải thích trong bài [Lỗi API và Problem Details](/vi/notes/go/api-errors-and-problem-details/).

### Trải nghiệm API có nhiều người tham gia

Người gọi trực tiếp thường là developer, nhưng trải nghiệm API còn liên quan đến ứng dụng, người phân tích dữ liệu, người kiểm thử và người quyết định API có phù hợp hay không. Với API riêng dùng trong một tổ chức, việc người dùng gần như không có lựa chọn khác không làm API tự nhiên trở nên dễ dùng. Tài liệu khó tìm, quy trình nhiều bước, thông tin giá hoặc điều khoản mơ hồ, credential khó lấy, bảo mật không phù hợp, hoặc dữ liệu đến chậm đều làm giảm khả năng dùng API và có thể ảnh hưởng tới người dùng cuối. Vì vậy, hãy nhìn trọn hành trình từ lúc tìm API, hiểu cách gọi, nhận credential, gửi yêu cầu đến lúc ứng dụng dùng được kết quả.

Sách mô tả user experience như tổng thể cách người dùng nhận biết và tương tác với sản phẩm hay hệ thống. Với API, thiết kế là một phần quan trọng nhưng chưa phải toàn bộ trải nghiệm: tài liệu, độ tin cậy, điều khoản và cách ứng dụng tích hợp cũng góp phần. Một endpoint trả dữ liệu đúng vẫn có thể khiến consumer tốn công nếu tên khó hiểu, phải gọi sáu operation cho một việc đơn giản, hoặc nhận mã lỗi và thông báo không cho biết dữ liệu nào đang thiếu. Ngược lại, operation có tên rõ và lỗi chỉ ra `phone number` còn thiếu giúp ứng dụng giải thích vấn đề cụ thể hơn.

### Dữ liệu thân thiện cần đạt đúng nhu cầu và giảm công việc

Trước khi thêm property, hỏi consumer đang cố hoàn thành việc gì. Ví dụ của sách là API cho thuê xe: người dùng cần tìm xe có thể thuê, nên trả cả dữ liệu của mọi chiếc xe ở cửa hàng có thể làm payload nặng và làm mờ ý nghĩa. Tương tự, consumer nên thấy khái niệm phù hợp với domain công khai; tên như `shopLocation` thường dễ hiểu hơn một tên nội bộ như `businessAreaReference` nếu hai tên cùng chỉ vị trí cửa hàng.

Sau khi biết dữ liệu nào cần có, hãy làm cho nó dễ tìm và diễn giải. `la` hay `lo` không cho biết ngay đó là gì. `latitude` và `longitude` rõ hơn; nhóm chúng vào object `location` còn giúp người đọc nhận ra các giá trị thuộc cùng một khái niệm. Cấu trúc chỉ có ích khi thể hiện đúng quan hệ domain: đừng nhóm các trường chỉ vì chúng tình cờ được tính cùng nhau.

Một hợp đồng cũng có thể trả sẵn dữ liệu giúp consumer hoàn thành việc mà không phải tự biến đổi nhiều. Chẳng hạn, địa chỉ đầy đủ có thể giúp tìm đường trực tiếp, thay vì bắt mọi ứng dụng đổi tọa độ thành địa chỉ. Nhưng “thêm cho tiện” không phải quy tắc chung: nếu consumer chỉ cần địa chỉ, tọa độ có thể không cần thiết; nếu nhiều dạng cùng được trả, chúng phải được giữ nhất quán và có ý nghĩa rõ. Cân bằng giá trị cho consumer với công sức duy trì dữ liệu của provider.

### Dùng cùng cách biểu diễn và chọn chuẩn có chủ đích

Nếu cùng một vị trí xuất hiện trong nhiều resource hoặc operation, hãy giữ tên field, kiểu biểu diễn và đơn vị thống nhất. Một model dùng `place` là mảng độ–phút–giây, model khác lại dùng `location` với tọa độ thập phân; consumer sẽ phải ghi nhớ hai hợp đồng cho cùng một dữ kiện. Một object có tên và trường rõ ràng giúp dữ liệu dễ tìm hơn, nhưng việc chọn object nào vẫn phải dựa trên khái niệm và consumer của API.

Chuẩn hóa làm nhiều hệ thống có thể trao đổi dữ liệu mà không cần tự đoán cấu trúc. Sách lấy ví dụ biểu tượng giặt là theo ISO 3758 và dữ liệu địa lý GeoJSON: với GeoJSON, một điểm có thể được biểu diễn bằng `{"type":"Point","coordinates":[-73.9857,40.7484]}`. Theo [RFC 7946](https://www.rfc-editor.org/rfc/rfc7946.html), tọa độ dùng độ thập phân và hai phần tử đầu theo thứ tự kinh độ rồi vĩ độ; đảo thứ tự sẽ đổi vị trí. Dùng một chuẩn domain hoặc chuẩn phổ biến thường tốt hơn việc tự chế định dạng mới, nhưng chuẩn quen với máy móc chưa chắc là cách dễ đọc nhất với mọi người. Chọn theo hệ sinh thái cần tích hợp, rồi ghi rõ định dạng và đơn vị trong contract.

### Coi tính thân thiện là lượt rà soát sau khi đã mô hình hóa

Đừng cố giải quyết mọi lựa chọn biểu diễn ngay ở bước đầu. Trước hết xác định resource và dữ liệu cần thiết để API làm đúng việc. Sau đó quay lại kiểm tra tên, kiểu, cách nhóm, mức chi tiết, đơn vị và chuẩn để consumer tìm, hiểu và dùng dữ liệu dễ hơn. Khi thiết kế operation, tiếp tục rà các vị trí khác như path, header, query, request body, response và lỗi; một model tốt không bù được cho một operation khó dùng.

Đây là một lượt tinh chỉnh, không phải lý do để xem nhẹ trải nghiệm. Thông tin mới từ consumer có thể buộc ta sửa model, và những giới hạn về hiệu năng, bảo mật hoặc khả năng triển khai cũng có thể ảnh hưởng tới lựa chọn. Mục tiêu là tìm điểm cân bằng có chủ đích giữa API làm đúng việc, dễ dùng và có thể phối hợp với hệ thống khác.

Thêm dữ liệu phụ trợ khi nó giảm logic trùng lặp nhưng vẫn là sự thật có thể giải thích. Chẳng hạn, nếu consumer cần biết hạn mức còn lại, trả giá trị đã tính kèm đơn vị hoặc nguồn quy tắc có thể hữu ích hơn việc bắt mọi client tái hiện thuật toán gói dịch vụ. Nhưng trường tính sẵn cần có semantics: nó được tính tại thời điểm nào, có thể cũ bao lâu, và có được dùng để quyết định một giao dịch mới không?

Các chuẩn chung như mã tiền tệ hoặc định dạng ngày giờ có thể giúp hai hệ thống hiểu nhau hơn. Chọn chuẩn theo domain và đối tượng dùng. Một identifier chuẩn toàn cầu đôi khi quá phức tạp hoặc tiết lộ thông tin; API có thể giữ ID nội bộ ổn định bên cạnh identifier ngoài nếu consumer thật sự cần cả hai.

### Chọn dữ liệu đơn giản nhưng vẫn đủ dùng

Một hệ thống có thể lưu nhiều dạng số dư: số dư sổ cái, số dư khả dụng, số dư đã tính các khoản đang chờ, hoặc những đại lượng phục vụ use case chuyên biệt. Trả tất cả không tự động làm API tốt hơn; mỗi lựa chọn buộc consumer hiểu và chọn đúng. Hãy bắt đầu từ nhu cầu đã xác định: nếu đa số chỉ cần số dư phổ biến nhất, một `balance` rõ nghĩa có thể dễ dùng hơn `balances` với nhiều công thức khó phân biệt. Nếu người dùng chuyên sâu thật sự cần các biến thể, hãy công bố chúng cùng tên và ý nghĩa đủ rõ. “Đơn giản” không có nghĩa là bỏ dữ liệu thiết yếu.

### Thêm dữ liệu hỗ trợ để người đọc không phải đoán

Con số `123` chưa nói đó là 123 euro, đô la hay đơn vị nào khác. Thêm mã tiền tệ khiến giá trị có thể diễn giải và kiểm tra được:

```json
{
  "balance": {
    "amount": 1234.5,
    "currency": "EUR"
  }
}
```

[ISO 4217](https://www.iso.org/standard/64758.html) định nghĩa mã chữ ba ký tự cho tiền tệ; dùng mã như `EUR` hoặc `USD` rõ ràng hơn một ký hiệu `€` vốn phụ thuộc ngữ cảnh. Một mặc định có thể giúp nhóm người dùng phổ biến, nhưng contract vẫn phải nói giá trị nào được áp dụng và khi nào consumer cần cung cấp lựa chọn khác.

### Trả dữ liệu đã xử lý khi nó giảm công việc của consumer

Một API ngân hàng có thể trả `safeToSpend` thay vì bắt từng ứng dụng tự cộng số dư với hạn mức thấu chi. Trường này hữu ích chỉ khi ý nghĩa nghiệp vụ được định nghĩa: hạn mức nào được tính, khoản giao dịch đang chờ có được trừ chưa, và giá trị phản ánh thời điểm nào? Nếu provider chưa tính các khoản chưa xử lý, ứng dụng có thể hiểu nhầm số tiền khả dụng. Giá trị được tính sẵn giảm mã lặp lại ở consumer nhưng chuyển trách nhiệm giải thích và giữ đúng công thức về phía provider.

### Chọn định danh theo người dùng và hệ thống cần kết nối

ID nội bộ dạng UUID có thể duy nhất nhưng khó để con người đọc, ghi nhớ hoặc tìm ở hệ thống khác. Số tài khoản có thể đã quen thuộc với khách hàng và các hệ thống của ngân hàng; IBAN là một định dạng chuẩn được dùng rộng hơn giữa các tổ chức. Định danh dễ nhận biết giúp kết nối dữ liệu, nhưng yếu tố bảo mật có thể là lý do chọn một ID khác. Nếu consumer cần nhiều dạng định danh, hãy biểu diễn chúng thành các trường có tên riêng thay vì đánh tráo một giá trị cho mọi mục đích.

Định danh không phải đại lượng để tính toán. Một số tài khoản có thể bắt đầu bằng số không, chẳng hạn `0001234567`; cần giữ nguyên các ký tự và độ dài nên kiểu chuỗi phù hợp hơn kiểu số. Tên trường như `accountNumber` giúp consumer không nhầm nó với số tiền hay số lượng.

### Dùng kiểu và định dạng mà consumer có thể hiểu

Giá trị phục vụ tính toán nên giữ ở dạng dữ liệu, còn cách hiển thị theo dấu phẩy, dấu chấm và ký hiệu tiền tệ thuộc locale của ứng dụng. `"€1,234.5"` là chuỗi đã định dạng; consumer muốn cộng hoặc so sánh phải phân tích lại. Contract có thể trả `amount` dạng số và `currency` riêng, còn ứng dụng quyết định cách trình bày cho người dùng ở từng khu vực.

Tương tự, mã như `1`, `7`, `xbt` hay `tvp` không tự cho biết loại tài khoản là gì. Nếu có thể, dùng từ mô tả như `checking` và `savings`. Khi mã ngắn phải được giữ vì nhiều hệ thống đã trao đổi nó, hãy kèm nhãn dễ đọc hoặc cung cấp cách tra cứu mã; đừng bắt consumer đoán.

Ngày giờ cũng cần một biểu diễn và một đơn vị rõ ràng. ISO 8601 hỗ trợ dạng ngày `1982-12-20`, dạng ngày giờ như `1982-12-20T10:31:00Z`, và offset như `+01:00`; `Z` biểu thị UTC. Unix timestamp có thể tính bằng giây hoặc mili giây: giá trị số mà không có quy ước đơn vị sẽ dễ bị diễn giải sai. Dùng UTC khi không có yêu cầu nghiệp vụ về giờ địa phương; nếu thời điểm địa phương quan trọng cho kiểm toán hay quy định, hãy công bố offset hoặc thông tin cần thiết. [ISO 8601-1](https://www.iso.org/standard/70907.html) cũng định nghĩa dạng thời lượng như `P2Y3M5DT1H30M5S` — hai năm, ba tháng, năm ngày, một giờ, ba mươi phút và năm giây.

### Giá trị mặc định không được làm mờ ý nghĩa của dữ liệu

Bài tập chương 9 đưa ra một bản ghi huyết áp thiếu thời điểm đo và đơn vị, trong khi response tự điền thời gian cùng `mmHg`. Trước khi server tự thêm giá trị, hãy xác định timestamp đó mô tả sự kiện nào. `recordedAt` có thể là thời điểm server nhận và lưu bản ghi; nó không chứng minh rằng phép đo diễn ra lúc đó. Nếu caller gửi dữ liệu được đo từ trước, hãy nhận `measuredAt` riêng hoặc nêu rõ nguồn của timestamp.

Đơn vị cũng là một phần của ý nghĩa. Hai con số `120` và `80` không đủ nếu consumer không biết đó là `mmHg` hay một đơn vị khác. Có thể đặt đơn vị một lần ở cấp measurement khi toàn bộ giá trị dùng cùng đơn vị, hoặc gắn đơn vị với từng quantity nếu chúng có thể khác nhau. Nếu server chuẩn hóa đơn vị, hãy công bố cách đổi và trả lại đơn vị đã chuẩn hóa; nếu cho phép bỏ trống rồi dùng default, default đó phải có phạm vi rõ và không làm caller tưởng rằng server biết điều họ chưa gửi.

Cùng nguyên tắc áp dụng cho thời gian và số đo workout. `2024-12-20` là ngày lịch, không tự xác định timezone hay biên ngày; `1734669900` không nói rõ seconds hay milliseconds nếu tên field và schema không định nghĩa. `duration: "45 minutes"` và `distance: "3.5 kilometers"` dễ đọc nhưng khó xử lý bằng máy. Hãy dùng kiểu có quy tắc rõ, chẳng hạn timestamp RFC 3339 hoặc epoch với đơn vị được ghi rõ, duration dạng số giây hoặc một chuẩn được chọn, và quantity có value cùng unit. Nếu dùng date-only để lọc, ghi rõ quy tắc bao gồm ngày đầu/cuối và timezone áp dụng.

### Nhóm dữ liệu để quan hệ được nhìn thấy

Một object có thể làm rõ các trường cùng mô tả một khái niệm. Ví dụ `overdraftFacility` có thể gom trạng thái `active` với `limit`; `balance` có thể gom `amount` với `currency`. Nhóm dữ liệu bằng object hoặc cấu trúc phù hợp giúp người đọc tìm và duyệt dữ liệu nhanh hơn khi quan hệ đó có ý nghĩa trong domain.

Sắp xếp field trong tài liệu hoặc ví dụ giúp người đọc quét nội dung, nhưng thứ tự key trong JSON object không mang ý nghĩa contract: [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html) định nghĩa object là tập các cặp name/value không có thứ tự. Consumer không nên dựa vào thứ tự field để diễn giải dữ liệu. Hãy ưu tiên tên, quan hệ và cấu trúc rõ ràng; thứ tự hiển thị chỉ giúp đọc thuận tiện.

### Dùng mảng khi dữ liệu thật sự tạo thành một danh sách

Một array phù hợp khi có nhiều phần tử cùng vai trò và số lượng có thể thay đổi. Trong mô hình tài khoản ngân hàng, số dư theo ngày ghi sổ và số dư dự kiến đều là số dư, nhưng có loại và ngày áp dụng khác nhau. Nếu trải chúng thành các property như <code>valueDateBalance</code>, <code>expectedBalance</code>, rồi tiếp tục thêm <code>balance3</code> khi phát sinh loại mới, mô hình vừa khó duyệt vừa khó mở rộng. Một danh sách làm rõ rằng tài khoản có nhiều số dư và mỗi phần tử có cấu trúc chung:

    {
      "balances": [
        {
          "type": "value-date",
          "default": true,
          "balance": { "amount": 2501, "currency": "EUR" },
          "date": "2024-01-28"
        },
        {
          "type": "expected",
          "default": false,
          "balance": { "amount": 2600, "currency": "EUR" },
          "date": "2024-01-29"
        }
      ]
    }

Trường <code>type</code> giải thích mỗi phần tử là loại số dư nào; <code>default</code> đánh dấu lựa chọn mặc định; object <code>balance</code> giữ số tiền cạnh đơn vị tiền tệ; <code>date</code> đặt giá trị vào đúng mốc thời gian. Các property này không tự có ý nghĩa chỉ vì xuất hiện trong JSON: API phải định nghĩa loại nào được phép, có thể có bao nhiêu phần tử mặc định và ngày đó mang nghĩa nghiệp vụ gì.

Array JSON có thứ tự, nhưng schema không tự nói consumer phải hiểu thứ tự ấy là gì. Nếu API yêu cầu phần tử mặc định đứng đầu, ngày tăng dần hay mức liên quan giảm dần, hãy ghi quy tắc vào mô tả hợp đồng và giữ nhất quán giữa các lần trả. Nếu thứ tự không biểu thị điều gì, consumer nên dựa vào <code>type</code>, <code>date</code> hoặc identifier thay vì vị trí phần tử. Với object, thứ tự property không có semantics như vậy.

### Giữ dữ liệu có liên quan, không tối ưu số lượng field

Một mô hình không trở nên thân thiện chỉ vì có ít trường hoặc ít tầng lồng nhau hơn. Câu hỏi đúng là mỗi property có giúp một consumer hoàn thành việc đã xác định hay không. Hình 8.16 dùng một Bank Account có khoảng 30 property và độ sâu tối đa ba cấp để minh họa rằng kích thước riêng lẻ chưa đủ để kết luận mô hình quá lớn. Ta vẫn phải xem từng giá trị dùng vào đâu.

Trong ví dụ đó, IBAN, số tài khoản, loại tài khoản và tên giúp diễn tả tài khoản; <code>safeToSpend</code> phục vụ nhu cầu biết số tiền có thể dùng. Ngày tạo không có tác dụng rõ trong nhu cầu ban đầu theo đánh giá của chuyên gia nghiệp vụ, nên có thể bỏ. Không nên xóa field ngẫu nhiên chỉ để giảm payload: trước hết hỏi người dùng nghiệp vụ và consumer về mục đích hiện tại, nhu cầu có khả năng xuất hiện, cùng chi phí duy trì dữ liệu. Nếu một field không giúp diễn giải, thao tác hay quyết định nào trong phạm vi API, nó chỉ làm người đọc phân tâm.

### Chọn danh sách nhúng theo kích thước và cách consumer truy cập

Một danh sách nhỏ, có giới hạn và thường được đọc cùng resource cha có thể nằm trong resource đó. Ví dụ, một tài khoản thường chỉ có vài loại số dư hiện hành; trả chúng cùng tài khoản tránh thêm một lần gọi mà không khiến response phình đáng kể.

Lịch sử giao dịch có tính chất khác: số phần tử có thể tăng liên tục, consumer thường cần lọc theo ngày, sắp xếp hoặc đọc theo trang, và giao dịch có ý nghĩa nghiệp vụ riêng. Nhét toàn bộ danh sách vào mọi response tài khoản khiến response lớn dần và không cho consumer cách lấy đúng đoạn cần xem. Hãy để lịch sử thành resource hoặc collection có operation riêng cho lọc, sắp xếp và phân trang. Nếu một use case chỉ cần vài giao dịch gần nhất ảnh hưởng đến số tiền có thể chi, có thể tạo một phần tóm tắt giới hạn rõ; đừng trình bày nó như toàn bộ lịch sử giao dịch.

Các tiêu chí này là dấu hiệu để đặt câu hỏi, không phải một ngưỡng máy móc. Một danh sách ngắn vẫn có thể thuộc resource riêng nếu nó có vòng đời hoặc quyền truy cập độc lập; một nhóm lồng nhau vẫn có thể hợp lý nếu nó nhỏ và luôn được dùng cùng cha. Chọn theo use case, quy mô dự kiến, nhu cầu truy vấn và quan hệ trong domain.

### Nhúng resource ở mức đủ cho bước tiếp theo

Khi một resource liên quan xuất hiện trong mô hình khác, có thể biểu diễn nó bằng identifier, bản tóm tắt hoặc mô hình đầy đủ. Hãy hỏi consumer làm gì sau khi nhận response. Nếu họ chỉ cần biết quan hệ tồn tại hoặc gửi identifier vào operation khác, ID là đủ. Nếu giao diện cần tên chủ tài khoản để hiển thị ngay, một summary có <code>id</code> và <code>name</code> giảm thao tác tiếp theo. Nếu consumer gần như luôn phải gọi thêm để lấy toàn bộ thông tin cần thiết, trả bản đầy đủ hoặc một summary phù hợp có thể hiệu quả hơn.

Figure 8.18 minh họa hai quan hệ của Bank Account: danh sách <code>owners</code> và <code>overdraftFacility</code>. ID của cơ sở thấu chi đủ khi consumer chỉ cần biết tài khoản gắn với cơ sở nào; nếu họ cần điều kiện, giới hạn hoặc trạng thái ngay khi xem tài khoản, ID đơn độc buộc họ gọi thêm và tự ghép dữ liệu. Với chủ tài khoản, một danh sách ID có thể không nói được người đó là ai; nếu nhu cầu là màn hình tư vấn ngân hàng, summary có tên có thể là mức phù hợp. Đừng gửi mô hình đầy đủ theo thói quen: mỗi field thêm vào vẫn phải có lý do, quyền truy cập và quy tắc cập nhật.

Thông tin nhúng quá ít có thể làm API chậm hơn và trải nghiệm người dùng cuối kém đi vì phải thực hiện nhiều operation mới có câu trả lời. Thông tin nhúng quá nhiều tăng payload, lặp dữ liệu và tạo thêm nguy cơ stale khi resource thay đổi. Hãy chọn ID, summary hay full model dựa trên việc consumer tiếp theo sẽ làm, không chỉ dựa vào cách resource đang lưu trong database.

### Hoàn thiện tên sau khi đã rõ khái niệm và cấu trúc

Ở lượt đầu, tên tạm có thể giúp nhóm nhận diện khái niệm: ví dụ “overdraft facility active”. Khi đã thống nhất đây là trạng thái boolean, cách nhóm nó vào object và dữ liệu nào thực sự được giữ, hãy chọn tên cuối. Bàn quá sớm về camelCase hay viết tắt dễ làm chậm việc hiểu domain; để tên tạm kéo dài đến production lại khiến consumer phải giải mã jargon.

Tên tốt nên đơn giản, dễ tổ chức, ngắn gọn và vẫn giữ đủ nghĩa. Xếp từ theo quan hệ rộng đến cụ thể: object <code>overdraftFacility</code> có thể chứa <code>active</code> và <code>limit</code>. Không cần đặt <code>activeBln</code> nếu kiểu boolean đã cho biết loại dữ liệu; không cần lặp tiền tố <code>overdraftFacility</code> trong mọi property con. Tránh viết tắt khó đoán như <code>ACTBLN...</code>; chỉ giữ dạng rút gọn phổ biến khi người dùng domain thật sự hiểu nó. Khi có nhiều từ, casing giúp người đọc nhìn thấy ranh giới; camelCase hay snake_case đều có thể dùng, nhưng toàn API phải theo một quy ước nhất quán.

Tên cũng cần có thứ tự dễ hiểu. Đặt khái niệm cha hoặc phạm vi rộng trước, phần con cụ thể sau; bỏ từ thừa nếu ngữ cảnh object đã nói rõ. Đừng rút gọn đến mức mất domain meaning, và đừng dùng từ nội bộ của provider nếu consumer không biết. Khi một nhóm property lặp cùng tiền tố, hãy kiểm tra xem chúng có nên nằm trong một object mang tên khái niệm chung hay không.

### Dùng chuẩn khi chuẩn phù hợp với nhu cầu

Tính nhất quán có thể xét ở nhiều phạm vi: trong một API, giữa các API của tổ chức, trong một domain/ngành, rồi đến hệ sinh thái rộng hơn. Hãy tìm model hoặc chuẩn sẵn có trước khi tự tạo định dạng. Sách nêu ISO 20022 như một nguồn model ngân hàng có thể xem xét. Nhưng “đã chuẩn hóa” chưa đủ: chuẩn phải đáp ứng dữ liệu consumer cần, và độ phức tạp của nó không được làm người dùng khó hiểu hơn. Khi không có chuẩn phù hợp, hãy dùng lại pattern đã có trong API hoặc domain thay vì tạo một kiểu mới cho từng endpoint.

Identifier cần nhất quán giữa các mô hình có nhắc đến cùng resource. Nếu Bank Account dùng IBAN để nhận diện tài khoản trong các tình huống liên quan, Money Transfer cũng không nên lúc thì dùng IBAN, lúc thì dùng một số tài khoản khác mà không giải thích quan hệ. IBAN có thể hữu ích cho trao đổi giữa nhiều tổ chức; một ID nội bộ có thể phù hợp hơn trong phạm vi một hệ thống. Không phải identifier nào cũng cần là chuẩn toàn cầu, nhưng phải xác định một giá trị có phải cùng một danh tính hay không và giữ cách biểu diễn đó xuyên suốt.

Tên field định danh cũng nên cho biết nó định danh resource nào. Trong chính representation của một resource, <code>id</code> thường dễ nhận ra; khi tham chiếu resource khác, tên như <code>ownerId</code> giúp phân biệt với <code>accountId</code>. Đừng dùng <code>ownerRef</code> ở một operation và <code>ownerId</code> ở operation khác nếu cả hai mang cùng identifier. Một quy ước ổn định giúp consumer tìm đúng ID mà không phải đoán nó là mã tham chiếu, khóa ngoài hay identifier của resource hiện tại.

Một quyết định đặt ra tiền lệ cho các model về sau. Nếu ngày tạo tài khoản dùng chuỗi ISO 8601 nhưng ngày thực hiện chuyển tiền lại là Unix timestamp không ghi đơn vị, consumer phải nhớ hai cách hiểu cho cùng loại dữ kiện. Nếu số tài khoản có số 0 đầu, mỗi nơi phải giữ nguyên nó như string; nếu số tiền được nhóm với mã ISO 4217 trong một object, các model chuyển tiền nên tái sử dụng cách biểu diễn đó. Ghi các lựa chọn đã thống nhất thành design guideline giúp người khác áp dụng cùng tên, kiểu, định dạng và cấu trúc thay vì tự chọn lại ở mỗi endpoint.

### Dữ liệu nhận từ xa vẫn là một bản sao

Trên web, cùng một dữ kiện có thể tồn tại ở nhiều service, cache và index. Đừng coi “single source of truth” là một máy chủ toàn cục có thể kiểm soát mọi nơi; hãy xác định **service nào có quyền sở hữu và xác nhận dữ kiện nào**. Service giữ nguồn chính quyết định schema, kiểm tra tính hợp lệ và có thể từ chối một write; consumer khác không thể buộc nó nhận dữ liệu chỉ vì request đã gửi đi.

Khi service quản lý dữ liệu của mình, ownership cũng kéo theo trách nhiệm giữ tính toàn vẹn. Nó nên biết ai đã yêu cầu đọc dữ liệu, ai gửi cập nhật và kết quả cập nhật ra sao; log các lần đọc/ghi giúp lần theo bằng chứng khi có tranh chấp hoặc lỗi. Mọi đường ghi phải áp dụng cùng quy tắc nghiệp vụ tại nơi dữ liệu được sở hữu. Một client gửi giá trị hợp lệ theo JSON vẫn có thể bị từ chối vì vi phạm invariant của domain.

Local cache giúp đọc nhanh và giảm phụ thuộc mạng, nhưng nó vẫn là một bản sao. Hợp đồng nên nói dữ liệu được cập nhật từ nguồn nào, độ mới quan trọng đến đâu và thao tác nào cần xác nhận lại với owner. Đọc lại nguồn mới nhất ở mọi request có thể tăng độ trễ và làm một outage lan tới consumer; dùng bản local có thể trả dữ liệu cũ. Chọn theo hậu quả nếu giá trị stale, rồi công bố freshness khi consumer cần quyết định dựa trên nó. Với dữ liệu mà tính mới quyết định tính đúng, consumer cần hỏi owner trước khi hành động; cache phù hợp hơn khi hệ thống chấp nhận một khoảng trễ đã nêu rõ.

Đọc và ghi qua nhiều nguồn có failure boundary khác nhau. Một read tổng hợp có thể chậm hoặc thiếu một phần khi một source không phản hồi. Một write tới customer service có thể thành công rồi write tới billing service bị từ chối; khi đó customer đã đổi còn billing thì chưa. Không có transaction phân tán nào tự đảo ngược thay đổi đầu tiên. Hệ thống phải ghi nhận từng kết quả rồi quyết định theo invariant nghiệp vụ: có thể bù lại thay đổi customer nếu thao tác đảo ngược còn an toàn, hoặc giữ trạng thái một phần và chạy reconciliation. Cookbook cũng khuyến nghị cho phép khôi phục update hoặc delete trong một khoảng thời gian giới hạn; đây là chính sách phục hồi cần retention và quyền truy cập rõ, không phải cam kết rằng mọi thao tác đều có thể hoàn tác vô thời hạn. Xem [workflow, progress và compensation](/vi/notes/go/api-hypermedia-workflows-and-progress/).

### Dữ liệu là bằng chứng của action, nhưng cần giữ đúng mức

Create hoặc update tạo ra dữ liệu; nhìn theo chiều ngược lại, dữ liệu là bằng chứng còn lại của các action ấy. Một bản ghi hữu ích cần giữ đủ ngữ cảnh để trả lời ai yêu cầu gì, service đã nhận hay từ chối ra sao và dữ liệu nào thay đổi. Cookbook xem HTTP exchange đầy đủ—metadata cùng body của request và response—là bằng chứng trực tiếp nhất của giao dịch trên Web. HAR gom các exchange vào một tài liệu; còn `message/http` và `application/http` là hai media type được định nghĩa cho HTTP message.

Hai media type này không đồng nghĩa: `message/http` chứa một HTTP request hoặc response; `application/http` chứa một pipeline gồm một hay nhiều request hoặc một hay nhiều response, không trộn hai loại trong cùng pipeline. RFC 9112 vẫn định nghĩa cả hai và IANA vẫn liệt kê chúng. RFC 9110 bỏ yêu cầu chuẩn tắc phải dùng `message/http` cho response của `TRACE`; điều đó không xóa đăng ký media type. Xem [RFC 9112 §§10.1–10.2](https://www.rfc-editor.org/rfc/rfc9112.html), [RFC 9110 §9.3.8](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.8) và [IANA Media Types Registry](https://www.iana.org/assignments/media-types).

Raw exchange giữ được chi tiết tốt nhưng khó truy vấn hiệu quả. Một bảng hoặc index dẫn xuất có thể giúp tìm theo actor, resource hay trạng thái nhanh hơn, nhưng mỗi phép chuẩn hóa có thể bỏ mất header, thứ tự hoặc dữ liệu gốc. Hãy coi đó là một representation tối ưu cho truy vấn, không phải bằng chứng thay thế hoàn hảo; nếu cần điều tra hay replay trong môi trường kiểm soát, phải giữ liên kết tới exchange gốc. Replay có thể lặp lại side effect, nên không được mặc định là an toàn chỉ vì request đã được ghi lại.

Giữ nguyên request và response có thể lưu cả token, dữ liệu cá nhân hoặc bí mật nghiệp vụ. Việc ghi toàn bộ message cần mục đích cụ thể, phân quyền, redaction, mã hóa và thời hạn lưu rõ. Nếu không cần body thô, có thể chỉ giữ operation ID, actor đã xác thực, resource/version, thời điểm, status, kết quả và tham chiếu tới các bước downstream. Mức chi tiết cần lưu phải cân bằng giữa khả năng điều tra, hiệu năng truy vấn, quyền riêng tư và chi phí lưu trữ.

### Contract bên ngoài không phải mô hình lưu trữ bên trong

Consumer dựa vào resource, property và kết quả mà API công bố; họ không cần biết dữ liệu bên trong nằm ở bảng nào, collection nào hay hệ lưu trữ nào. Provider có thể ghép một resource từ nhiều bảng, lưu nhiều property chung trong một collection, hoặc đổi database mà vẫn giữ nguyên ý nghĩa và hành vi đã hứa. Điều cần giữ ổn định là giao diện đọc/ghi mà consumer dùng. Ở p67, Cookbook minh họa bằng các resource `user`, `job-type` và `job-status`: đây là cách biểu diễn phía ngoài, không phải schema mà provider bắt buộc phải lưu nguyên dạng. Provider có thể tổ chức lại dữ liệu nội bộ nếu vẫn giữ contract mà consumer đang dùng.

Recipe 6.1 mở rộng cùng ranh giới sang công nghệ lưu trữ và cách truy vấn. Interface nên diễn đạt việc consumer muốn hoàn thành, chẳng hạn `updateCustomer` hay `findUnpaidInvoices`, thay vì yêu cầu họ gọi `writeToDB` hoặc gửi một câu SQL. Khi database đổi từ SQLite sang GraphQL-backed service, client vẫn có thể tiếp tục nếu ý nghĩa và kết quả của operation không đổi. Một API bên ngoài ổn định không có nghĩa implementation bên trong đứng yên; nó có nghĩa provider chịu trách nhiệm ánh xạ contract sang implementation mới.


### Một write có thể gom quan hệ dữ liệu mà không bộc lộ schema

Recipe 6.3 dùng ví dụ một người có nhiều địa chỉ. Client gửi một biểu diễn phẳng chứa những trường cần thiết của cả person lẫn address; API kiểm tra quan hệ rồi ánh xạ message đó thành các thao tác lưu trữ phù hợp. Response có thể trả một link hoặc form “thêm địa chỉ” để client tiếp tục mà không phải biết bảng nào chứa địa chỉ. Đây là hình dạng của contract công khai, không phải yêu cầu database phải lưu tất cả thành một bản ghi.

Với các quan hệ nhiều entity như company, contact và sales representative, request có thể mang toàn bộ dữ liệu cho hai entity mới nhưng chỉ gửi ID tham chiếu tới sales representative đã tồn tại. Service sở hữu quy tắc quyết định đó là foreign key trong database quan hệ hay phải đọc dữ liệu rồi nhúng vào một document store. Một request HTTP duy nhất cũng không đảm bảo các lần ghi bên trong là một transaction: nếu ghi company thành công còn contact thất bại, hệ thống cần transaction cục bộ nếu có thể, hoặc một contract lỗi/khôi phục đủ rõ. Đoạn ví dụ dùng `Promise.all` để chạy hai write; chạy đồng thời không tự tạo atomicity.

Một client form có thể dùng hint như `class="company"` để nhóm trường trước khi submit, nhưng sách gọi đây là cách có tính “leaky”: hint dựa vào cách provider phân nhóm dữ liệu và có thể sai khi storage model đổi. Client nên phụ thuộc vào ý nghĩa quan hệ công khai, không phụ thuộc vào tên bảng hay collection. Ghi lại request hoàn chỉnh giúp điều tra khi client hủy một write, nhưng phải redaction dữ liệu nhạy cảm và đặt retention rõ.

### Tách ưu tiên của thao tác đọc và thao tác ghi

Đọc và ghi thường chịu những rủi ro khác nhau. Một lượt đọc tổng hợp có thể phải chờ nhiều service; mỗi nguồn mới làm tăng độ trễ và thêm một điểm có thể không phản hồi. Cache gần consumer giúp giảm thời gian chờ và bớt phụ thuộc mạng, nhưng kết quả có thể cũ. Vì vậy, hãy quyết định dựa trên việc dữ liệu stale gây hậu quả gì, rồi công bố thời điểm cập nhật, độ mới hoặc cách kiểm tra lại khi consumer cần những thông tin đó.

Với báo cáo lớn hoặc truy vấn mất nhiều thời gian, có thể tách thời gian nhận request khỏi thời gian tạo kết quả: chấp nhận yêu cầu, trả về một resource trạng thái để consumer theo dõi, rồi cung cấp kết quả khi sẵn sàng. Đây là một lựa chọn cho operation dài, không phải lý do để mọi endpoint đọc đều bất đồng bộ; xem [resource job và tiến độ](/vi/notes/go/api-hypermedia-workflows-and-progress/). Một người có thể chấp nhận đợi một lúc để xem báo cáo, nhưng trong luồng machine-to-machine, một service chậm có thể giữ các bước phụ thuộc phía sau ở trạng thái chờ. Con số độ trễ trong sách là ví dụ theo ngữ cảnh, không phải SLA chung.

Ghi dữ liệu cần giữ invariant tại service sở hữu dữ kiện. Việc gửi một write không đảm bảo owner sẽ chấp nhận nó; nếu một thao tác ghi nhiều service, có thể một nơi thành công trong khi nơi khác từ chối. Khi đó phải lưu kết quả từng bước và xử lý trạng thái một phần bằng compensation an toàn hoặc reconciliation. Giảm số đích ghi làm giảm số ranh giới lỗi, nhưng không thay thế việc định nghĩa rõ kết quả nghiệp vụ khi có lỗi.

### Query công khai không phải ngôn ngữ của storage

Một filter API trả lời câu hỏi đã giới hạn cho consumer; nó không cần phơi SQL hay cú pháp của search engine. SQL thường trả lời điều kiện nào đúng với các hàng dữ kiện; information-retrieval query (IRQL) thường tìm tài liệu qua một index hoặc tham chiếu tới kho tài liệu rồi xếp hạng mức liên quan. Vì thế “top kết quả” không đồng nghĩa với tập sự thật đầy đủ. Service có thể dịch cùng một contract ngoài sang database query hoặc search index bên trong. Nếu index cập nhật trễ hơn nguồn ghi, freshness và giới hạn của kết quả tìm kiếm phải được nói rõ. Bài [lọc, sắp xếp và phân trang API](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) đi sâu hợp đồng query phía consumer.

Hãy công bố năng lực truy vấn nhỏ nhất vẫn giải quyết được câu hỏi của consumer. Link hoặc form có tên như `unpaid30` có thể đưa người gọi tới một tập kết quả được định nghĩa rõ; một query `unpaid` với input `days` linh hoạt hơn, nhưng buộc provider định nghĩa phạm vi hợp lệ và cách xử lý giá trị thiếu. Nếu `days` bắt buộc, thay đổi về sau có thể buộc phải sửa contract; một giá trị mặc định có thể giữ input gọn hơn nhưng cũng phải có semantics rõ và thêm logic ở provider. Đừng xem một query language tổng quát là giải pháp miễn phí: nó khiến client phụ thuộc vào mô hình dữ liệu mà biểu thức ấy cho phép truy cập.

### Phân biệt ngôn ngữ truy vấn với đặc tả API

Cookbook dùng IRQL như một nhãn bao quát cho các cách truy vấn bên ngoài database, nhưng các ví dụ ở trang 69 khác nhau về mục đích. **GraphQL** là ngôn ngữ truy vấn API và runtime thực thi; schema cùng resolver nối field với code hoặc dữ liệu sẵn có, chứ GraphQL không phải database. **SPARQL** truy vấn đồ thị RDF. **OData** định nghĩa giao thức và quy ước URL cho dịch vụ dữ liệu dựa trên REST, gồm các query option mà service hỗ trợ. **JSON:API** quy định cách client yêu cầu và server trả resource; nó dành họ query parameter **filter** cho lọc nhưng để chiến lược lọc cho từng implementation. Đây không phải bốn search engine hay database cùng loại. Tham khảo định nghĩa chính thức: [GraphQL](https://graphql.org/learn/introduction/), [SPARQL 1.1](https://www.w3.org/TR/sparql11-query/), [OData 4.02 URL Conventions](https://docs.oasis-open.org/odata/odata/v4.02/odata-v4.02-part2-url-conventions.pdf), [JSON:API 1.1](https://jsonapi.org/format/).

Trang này cũng mô tả MongoDB như một lựa chọn “SQL-based”; không nên giữ phân loại đó. Tài liệu hiện hành của MongoDB mô tả nó là document database: [MongoDB Manual](https://www.mongodb.com/docs/manual/). Ví dụ sản phẩm phản ánh cách tác giả minh họa vào thời điểm viết sách; điều cần giữ là ranh giới kiến trúc: contract công khai có thể ổn định trong khi provider thay đổi cách lưu, lập chỉ mục hay tìm kiếm bên trong.

### Để dữ liệu đầu ra gợi ý input hợp lệ

Model của request nên khớp với dữ liệu mà operation tạo hoặc cập nhật. Ví dụ, nếu thao tác tạo tài khoản trả về một `AccountModel`, những property người dùng được phép cung cấp thường nên dùng cùng khái niệm và cách biểu diễn với model đó. Điều này giúp consumer đoán được input cần gửi và giúp team nhận ra field nào bị thiếu. Nhưng output không phải danh sách field nào cũng được phép ghi: ID, trạng thái do server quản lý, số dư tính toán hoặc dữ liệu chỉ đọc vẫn phải bị loại khỏi input. Quyền ghi và quy tắc nghiệp vụ của từng operation mới quyết định chính xác field nào được chấp nhận.

Filter cũng nên phản ánh những dữ liệu consumer có thể hiểu từ resource. Nếu người dùng cần lọc giao dịch theo tiền tệ, model giao dịch phải biểu diễn currency một cách rõ nghĩa; nếu không, consumer không thể biết một filter đang áp dụng lên dữ kiện nào. Việc có field trong response chưa tự động cấp quyền lọc hay sắp xếp theo nó — API vẫn cần chọn tập query được hỗ trợ và giới hạn chi phí.

### Giảm input bằng giá trị mặc định có thể giải thích

Yêu cầu client gửi một giá trị chỉ hợp lý khi client biết giá trị đó và quyết định được nó. Với transfer, nguồn, đích và số tiền thường phải do người dùng chọn; currency có thể suy ra từ tài khoản nguồn nếu hợp đồng nói rõ transfer chỉ dùng currency đó. Nếu cho phép đổi tiền, server không nên tự chọn currency thay người dùng. Tương tự, thay vì bắt gửi một enum `type` cho “ngay”, “đã lên lịch” hay “định kỳ”, model có thể biểu diễn ngày thực hiện và tần suất; chỉ yêu cầu frequency khi người dùng chọn lịch định kỳ.

Giá trị mặc định chỉ an toàn khi nó thể hiện lựa chọn có chủ đích và consumer hiểu được hệ quả. Ngày bắt đầu mặc định là hôm nay hoặc ngày kết thúc bị bỏ trống có thể phù hợp với một lịch định kỳ, nếu contract nói rõ “bỏ trống” nghĩa là tiếp tục tới khi người dùng dừng. Nhưng đừng mặc định thời điểm thực hiện một giao dịch thành thời điểm server nhận request nếu xử lý có thể chậm vài phút hoặc vài giờ: server có thể làm sai ý định thời gian của người dùng. Tách giá trị bắt buộc, giá trị có thể suy ra, giá trị mặc định và giá trị do server tính; ghi semantics của từng trường hợp thay vì xem chúng là tùy chọn giống nhau.

## 14. Làm schema tiến hóa mà không để consumer đoán

Một schema sống lâu cần chỗ cho thay đổi. Hãy tách những giá trị có thể tiến hóa thành property riêng, giữ tên và kiểu ổn định, và định nghĩa cách xử lý giá trị chưa biết. Với dữ liệu tùy chọn, quyết định rõ khi thiếu nghĩa là “chưa biết”, “để server chọn mặc định” hay “không áp dụng”. Đừng dùng chung một giá trị rỗng cho nhiều ý nghĩa.

Khi thêm field, hãy triển khai theo thứ tự tương thích: xác định consumer cũ và mới; cập nhật server để chấp nhận hoặc phát field tùy chọn; cập nhật client có thể bỏ qua field lạ; phát hành tài liệu và mã sinh; theo dõi traffic; chỉ sau khi có bằng chứng mới cân nhắc làm field bắt buộc hoặc ngừng field cũ. Nếu cần chuyển dữ liệu, có thể đọc cả hai field một thời gian, ghi field mới, chuyển consumer, rồi dọn field cũ.

Validator strict với <code>additionalProperties: false</code> có thể bắt lỗi đánh máy, nhưng cũng có thể chặn một client/server mở rộng message theo kiểu cộng thêm field. Cho phép field lạ có thể giúp tiến hóa nhưng không nên âm thầm nhận mọi dữ liệu không giới hạn: kích thước request, phân quyền và trường nhạy cảm vẫn phải được kiểm soát. Chọn chính sách theo vai trò của schema và threat model, ghi nó trong contract, rồi kiểm tra hành vi thật.

## 15. Một lượt cập nhật từ request tới kết quả

Giả sử trạng thái ban đầu của <code>u-482</code> là:

```json
{
  "id": "u-482",
  "displayName": "An",
  "bio": "Thích đi bộ đường dài",
  "emailNotifications": true,
  "weeklyBudgetCents": 5000
}
```

Client muốn tắt email và đặt trần chi tiêu về 0. Nó gửi patch:

```json
{
  "emailNotifications": false,
  "weeklyBudgetCents": 0
}
```

Server trước tiên đọc media type và parse JSON. Sau đó, schema kiểm tra body là object, hai field có kiểu đúng, số không âm và không có ID trong phần được phép sửa. Decoder giữ được cả <code>false</code> lẫn <code>0</code> thay vì coi chúng là thiếu. Service kiểm tra người gọi có quyền sửa hồ sơ và giới hạn 0 có hợp lệ theo gói hay không. Nếu mọi điều kiện đạt, server cập nhật hai field; <code>bio</code> và <code>displayName</code> không đổi.

Bây giờ client muốn xóa tiểu sử. Với Merge Patch, nó gửi:

```json
{"bio": null}
```

Patch format diễn giải null là xóa property. Server xác nhận operation cho phép xóa tiểu sử, cập nhật trạng thái và trả representation theo quy ước response đã công bố. Nếu thay điều kiện thành gửi <code>"emailNotifications": null</code>, schema từ chối vì boolean đó không nullable. Nếu thay thành gửi <code>{}</code>, không có trường nào thay đổi; API có thể chấp nhận no-op hoặc từ chối vì không có thay đổi, nhưng phải mô tả lựa chọn.

Trace này cho thấy cần giữ từng lớp riêng: media type định nghĩa semantics patch; schema kiểm tra shape; decoder giữ sự khác biệt cần thiết; service quyết định quyền và quy tắc nghiệp vụ; response phản ánh kết quả theo wire model, không theo cấu trúc bảng.

### Khi cần sửa một phần tử trong array, JSON Patch mô tả thao tác rõ hơn

Merge Patch xem array như một giá trị: gửi `addresses` là thay toàn bộ array cũ bằng array mới. Nếu client chỉ muốn đổi thành phố của địa chỉ đầu tiên, nó phải gửi lại cả danh sách. JSON Patch dùng một chuỗi thao tác có thứ tự, mỗi thao tác chỉ tới một vị trí bằng JSON Pointer:

Một endpoint phải công bố format nó chấp nhận. Client gửi đúng `Content-Type` cho document—ví dụ `application/merge-patch+json` hoặc `application/json-patch+json`—vì media type quyết định ý nghĩa của body. RFC 5789 định nghĩa `Accept-Patch` để server có thể quảng bá các format patch được hỗ trợ; format này vẫn phải được kiểm tra cùng quyền trên tài nguyên và path.

```http
PATCH /owners/123 HTTP/1.1
Content-Type: application/json-patch+json
If-Match: "etag-715"

[
  {"op": "replace", "path": "/addresses/0/city", "value": "Lyon"}
]
```

`/addresses/0/city` đi qua property `addresses`, phần tử index `0` rồi tới `city`. Index array bắt đầu từ 0; khi xóa một phần tử, những index phía sau dịch chuyển. Với thao tác `add` vào array, path `/-` nghĩa là thêm sau phần tử cuối. Trong JSON Pointer, ký tự `~` được viết thành `~0`, còn `/` bên trong tên property thành `~1`. JSON Patch định nghĩa `add`, `remove`, `replace`, `move`, `copy` và `test`; các thao tác chạy lần lượt trên kết quả của thao tác trước. Ví dụ, thêm vào array rồi dùng `test` ở index kế tiếp có thể cho kết quả khác nếu thứ tự bị đảo.

Server phải công bố và kiểm tra media type, đường dẫn được phép sửa, kiểu giá trị và quyền trên tài nguyên; một path hợp lệ về cú pháp không đồng nghĩa caller được sửa field đó. Theo semantics PATCH, toàn bộ patch document được áp dụng nguyên tử: nếu một thao tác thất bại thì không được để lại nửa patch đã áp dụng. Patch có thể phụ thuộc trạng thái ban đầu; `If-Match` với ETag mạnh giúp từ chối thao tác dựa trên representation cũ, nhưng chỉ khi server thực sự kiểm tra validator đó. PATCH không tự idempotent: thao tác append cùng một phần tử hai lần có thể tạo hai phần tử. Nếu API chỉ cần vài kiểu thay đổi ổn định, operation có tên nghiệp vụ thường dễ kiểm tra và giải thích hơn một ngôn ngữ patch tổng quát.

JSON Patch hữu ích khi thay một phần nhỏ của object lồng hoặc array và caller cần nêu thao tác chính xác. Đổi lại, client phải tạo đúng thứ tự path/index, server phải kiểm tra nhiều dạng operation và lỗi giữa chuỗi thao tác khó xử lý hơn một object đơn giản. Hãy chọn theo độ lớn representation, tần suất cập nhật, khả năng cạnh tranh và mức phức tạp mà cả hai phía có thể vận hành.

## 16. Tự kiểm tra: optional có đồng nghĩa chấp nhận null không?

Không. “Optional” thường nói property có thể vắng khỏi object. “Nullable” nói giá trị null được chấp nhận. Chúng là hai điều kiện khác nhau. Trong JSON Schema, một property có thể optional nhưng chỉ nhận string khi xuất hiện; muốn nó nhận cả string và null thì schema phải cho phép cả hai kiểu.

Trong một request update, absent còn có thể có nghĩa “giữ nguyên”; null có thể có nghĩa “xóa”; false và 0 vẫn là các giá trị phải áp dụng. Ý nghĩa chính xác phụ thuộc operation và media type. Trước khi viết DTO Go, hãy lập bảng trạng thái cho từng trường cần phân biệt rồi chọn decoder và validation phù hợp.

## 17. Câu hỏi vận dụng: nếu client mới thêm field thì server cũ làm gì?

Giả sử một client mới gửi <code>"timeZone": "Asia/Ho_Chi_Minh"</code>, còn server cũ chưa biết field này. Không có một kết quả đúng cho mọi API. Nếu server cũ bỏ qua field, cập nhật có thể thành công nhưng lựa chọn múi giờ không được áp dụng. Nếu server cũ từ chối field lạ, client nhận lỗi và có thể chọn fallback. Nếu field quyết định cách tính hóa đơn, bỏ qua âm thầm có thể làm sai kết quả.

Vì vậy, hãy quyết định hợp đồng theo tác động nghiệp vụ: field nào có thể bỏ qua, field nào phải được hiểu, và client phải làm gì khi capability chưa có. Nếu client cần biết chắc, dùng version/capability negotiation hoặc một operation có kết quả rõ thay vì phỏng đoán từ việc request thành công. Trước khi đổi schema, kiểm tra cả client strict, generator và server đang triển khai.

## 18. Rà soát model bằng use case thật

Một model chưa chắc đầy đủ chỉ vì JSON hợp lệ hoặc vì nó có đủ cột trong database. Hãy lần theo use case từ lúc consumer biết dữ liệu nào, qua request, tới lúc họ sử dụng response. Mỗi vòng rà soát nên trả lời ba câu:

1. **Consumer lấy được mọi dữ liệu đầu vào ở đâu?** Nếu một thao tác tạo cần mã nguyên liệu, use case phải có bước để người dùng chọn hoặc tìm mã đó. Đừng yêu cầu client gửi một giá trị mà trước đó API chưa cung cấp cách khám phá.
2. **Consumer sẽ dùng những phần nào của output?** Kiểm tra trang hiện tại, tác vụ tiếp theo và các consumer khác có lý do hợp lý. Bổ sung sự thật nghiệp vụ bị thiếu; bỏ dữ liệu chỉ có ý nghĩa nội bộ. Một model đầy đủ cho trang chi tiết có thể quá lớn cho danh sách.
3. **Những lỗi nghiệp vụ nào có thể xảy ra?** Cùng SME liệt kê lỗi khi tạo hoặc sửa, rồi làm rõ nguyên nhân để consumer biết cách xử lý. “Thông tin sai” có thể cần tách thành giá âm, vượt giới hạn, hoặc một quy tắc nghiệp vụ cụ thể. Phần shape, status và cách consumer xử lý lỗi được trình bày trong [bài về lỗi API](/vi/notes/go/api-errors-and-problem-details/).

Sau lượt rà soát, có thể phải thêm field, quan hệ, bước trong quy trình hoặc operation còn thiếu. Chẳng hạn, để thêm product vào catalog, người dùng phải cung cấp category nhưng không thể tự đoán một giá trị mà hệ thống chưa cho chọn. Khi hỏi SME, ta có thể phát hiện use case cần bước “Chọn category” trước bước điền catalog, và người mua cũng cần operation tìm sản phẩm. Đây là cách kiểm tra mô hình dựa trên capability đã thống nhất, chứ không phải mục tiêu phơi toàn bộ domain ra ngoài.

### Operation “do” có thể trả về một kết quả nghiệp vụ

Một thao tác thực hiện hành động không nhất thiết phải được mô hình hóa bằng endpoint tên <code>/do</code>. Nếu xem kết quả là một khái niệm nghiệp vụ, chẳng hạn một lần chạy, ta có thể dùng <code>POST /executions</code> hoặc <code>POST /results</code>. Model đầy đủ của resource kết quả chứa ID cùng input và output; body tạo chỉ chứa dữ liệu cần để thực hiện hành động. Consumer có thể dùng ID để đọc hoặc tham chiếu kết quả sau này.

Một action resource như <code>POST /do</code> cũng có thể nhận input và trả kết quả trực tiếp. Output không nhất thiết có ID resource, nhưng nên giữ input lẫn output cần thiết để consumer biết kết quả đến từ dữ liệu nào. Nếu kết quả có vòng đời, được lưu, truy vấn hoặc cần liên kết tiếp, một resource nghiệp vụ có tên rõ như <code>Execution</code> hay <code>Translation</code> thường diễn đạt tốt hơn. Hãy chọn theo khái niệm và use case.

### Cùng tên chưa chắc cùng khái niệm

Một <code>Product</code> trong catalog và một sản phẩm đã thêm vào giỏ có liên hệ, nhưng chúng không nhất thiết là cùng resource. Catalog product mô tả món hàng được bán; dòng trong giỏ còn có thể mang số lượng, mức giá đã chọn và trạng thái mua. Gọi khái niệm thứ hai là <code>CartItem</code> giúp tránh làm như thể hai loại dữ liệu có cùng ý nghĩa chỉ vì cùng nói về sản phẩm. Chúng vẫn có thể dùng chung một phần, chẳng hạn lồng <code>CatalogProductSummary</code> vào output của <code>CartItem</code>.

Trước khi dùng lại tên hoặc schema, hỏi SME xem hai khái niệm có cùng ý nghĩa, quy tắc thay đổi và vòng đời không. Nếu khác, dùng tên riêng hoặc schema con rõ nghĩa; tái sử dụng dữ liệu chung ở nơi nó thật sự giúp consumer.

### Bốn phép thử từ use case

| Use case | Điều cần sửa hoặc giữ | Bài học thiết kế |
| --- | --- | --- |
| Đọc và tìm phim | Output chi tiết thiếu <code>stars</code> dù đó là dữ liệu chính của phim. Search summary thiếu <code>id</code>, nên consumer không thể mở resource; <code>music</code> có thể là dữ liệu phụ không cần cho danh sách. | Chi tiết và danh sách có thể cần hai model khác nhau; mỗi item trong danh sách vẫn cần định danh để đi tiếp. |
| Tạo công thức nấu ăn | Body <code>POST /recipes</code> không nên nhận <code>id</code> và <code>creationDate</code> do server quản lý. Người dùng phải chọn được các ingredient ID; nếu chưa có bước đó, cần operation tìm hoặc liệt kê nguyên liệu. | Trace ngược input có thể làm lộ một use case hay operation còn thiếu. Listing 5.3 in các key như <code>id</code> và <code>quantity</code> không có dấu nháy kép; nếu dùng làm JSON literal, cần viết key đúng cú pháp JSON. |
| Đọc buổi tập | Giữ ID, loại tập và thời lượng. Khoảng cách và ngày tập vẫn có ý nghĩa nghiệp vụ dù màn hình hiện tại không hiển thị chúng; consumer khác có thể cần. <code>lastDbSync</code> trông như chi tiết đồng bộ nội bộ nên thường không thuộc model công khai. | Đừng rút model theo một giao diện duy nhất; cũng đừng để thông tin triển khai lọt vào API. |
| Thuê và bảo dưỡng xe | Khách thuê chọn dòng hoặc mẫu xe, còn thợ máy cần thông tin của chiếc xe cụ thể như mileage, tình trạng và lịch kiểm tra. Một endpoint <code>GET /cars/{id}</code> với một model khổng lồ không tự nhiên phục vụ cả hai việc. | Tách resource/use case phù hợp—ví dụ <code>CarModel</code> cho lựa chọn thuê và <code>Car</code> cho chiếc xe thực—rồi dùng lại phần dữ liệu chung có ý nghĩa. |

Các phép thử này không bảo mọi API phải có đúng những field hay resource trên. Chúng minh họa cách phát hiện thiếu định danh, input không thể khám phá, trường chỉ phục vụ một màn hình và hai khái niệm bị ép vào cùng một model. Với product, chẳng hạn, kích thước có thể là dữ liệu quan trọng dù hiện tại chưa được trả ở endpoint nào; mô tả sản phẩm vẫn có thể cần nếu đó là sự thật nghiệp vụ, dù wireframe chưa hiển thị. Ngược lại, câu kiểu “giảm 10% vào thứ Sáu từ 4 đến 7 giờ” có thể làm lộ góc nhìn quảng bá của provider, còn gom <code>description</code> và <code>keywords</code> vào một summary chỉ vì giao diện hiện tại nhóm chúng như vậy có thể không hợp với consumer khác. Khi thay đổi, kiểm tra lại từng operation liên quan và nói rõ ranh giới giữa dữ liệu consumer cần với chi tiết provider giữ riêng.

### Tổng kết Chương 8: rà lại toàn bộ dữ liệu như một hợp đồng

Tóm tắt cuối chương gom các quyết định thành một lượt kiểm tra thực tế:

- Người dùng mong API dễ hiểu và dễ dùng. Tên, dữ liệu và cách gọi operation ảnh hưởng trực tiếp tới công việc của developer lẫn ứng dụng.
- Trước tiên bảo đảm model có dữ liệu đúng để làm use case. Sau đó thực hiện lượt thiết kế thứ hai để cải thiện tính dễ hiểu và khả năng trao đổi; áp dụng lượt này cho path, parameter, header, request, response và lỗi.
- Trả dữ liệu vừa đủ nhưng có ích. Có thể thêm giá trị hỗ trợ hoặc đã tính sẵn nếu nó giúp consumer, nhưng phải nêu rõ đơn vị, ý nghĩa và giới hạn.
- Dùng string cho mã định danh cần giữ nguyên ký tự; tránh biến con số dùng để tính toán thành chuỗi đã định dạng. Mã khó đọc cần có nhãn hoặc quy tắc tra cứu.
- Chọn định dạng ngày giờ thống nhất và chỉ thêm độ chính xác, timezone hay offset khi nghiệp vụ cần chúng.
- Dùng object để nhóm property cùng khái niệm và array cho các phần tử cùng vai trò. Nếu thứ tự array có nghĩa, mô tả cách sắp xếp; thứ tự key trong object chỉ phục vụ trình bày.
- Đánh giá từng field theo mức liên quan, không theo phép đếm field hoặc độ sâu.
- Với resource lồng, chọn identifier, summary hay mô hình đầy đủ theo việc consumer cần làm tiếp. Đưa danh sách lớn cần tìm kiếm hoặc phân trang ra collection/operation riêng.
- Đặt tên ở lượt sau khi đã rõ khái niệm, kiểu và cấu trúc. Ưu tiên từ dễ hiểu, thứ tự rộng đến cụ thể; bỏ tiền tố, hậu tố kiểu dữ liệu và từ thừa nhưng giữ đủ nghĩa.
- Tái sử dụng model/standard phù hợp ở phạm vi API, tổ chức, domain hoặc ngành; kiểm tra cả độ phức tạp lẫn nhu cầu người dùng. Tính nhất quán nội bộ vẫn có ích khi chưa có chuẩn rộng hơn phù hợp.

### Bài tập 8.1: làm dữ liệu chuyến bay dễ so sánh

Sách yêu cầu dùng một flight comparator thật như “SME ảo” để tìm dữ liệu mà hành khách cần so sánh. Listing ban đầu có mã chuyến, mã sân bay dạng số, giờ khởi hành dạng epoch không ghi đơn vị, field <code>endTime</code>, hạng vé dạng số, và giá trong đó <code>taxes</code> lại là chuỗi còn <code>discount</code> là số thập phân chưa giải thích.

| Dữ liệu hiện có | Câu hỏi cần giải quyết | Hướng làm rõ |
| --- | --- | --- |
| <code>departureAirport</code>, <code>arrivalAirport</code> là số | Đây là ID nội bộ hay mã sân bay mà consumer biết? | Nếu là ID, đặt tên như <code>departureAirportId</code>; nếu là mã liên hệ thống, dùng một code có tên và quy ước rõ. Chọn theo cách comparator tìm và hiển thị sân bay. |
| <code>departureTime</code>, <code>endTime</code> là số | Đơn vị là giây hay mili giây? <code>endTime</code> là giờ đến hay một mốc khác? | Dùng cùng một tên rõ nghĩa, chẳng hạn <code>departureTime</code>/<code>arrivalTime</code>, cùng định dạng ISO 8601 có timezone; hoặc ghi chính xác đơn vị nếu dùng epoch. |
| <code>class: 56</code> | Người dùng hiểu mã này là hạng nào? | Dùng nhãn như <code>business</code> nếu đó là lựa chọn của domain; nếu buộc dùng code, công bố danh mục và nhãn dễ đọc. |
| <code>base</code>, <code>taxes</code>, <code>discount</code> | Các số tiền cùng currency chưa? Discount là 10%, một khoản tiền hay một hệ số? Giá đã gồm thuế chưa? | Dùng kiểu nhất quán, đặt tên phản ánh ý nghĩa, gửi currency cạnh amount và định nghĩa quy tắc tính tổng. Không để consumer đoán từ <code>0.1</code> hay <code>"50.00"</code>. |

Không có một bản sửa đúng nếu chưa hỏi người so sánh chuyến bay về cách lọc, xếp hạng và chọn vé. Bài học là dùng nhu cầu thật để chọn mã, đơn vị, thời điểm, currency và những field cần có; không tự giả định ý nghĩa chỉ từ tên hiện tại.

Lời giải trong phụ lục làm rõ cách biểu diễn cụ thể: ghép airport code với tên sân bay; ghi giờ khởi hành và đến theo ISO 8601 có timezone; đổi <code>endTime</code> thành <code>arrivalTime</code>; biểu diễn thời lượng theo ISO 8601 như <code>PT2H35M</code>; dùng tên hạng vé người đọc hiểu được; và gửi amount cùng mã currency ISO 4217. Giá tổng có thể được tính sẵn để consumer so sánh, miễn là contract nói rõ nó đã gồm những khoản nào. Đây là bộ dữ liệu để người dùng đặt các chuyến bay cạnh nhau; không phải mọi API chuyến bay đều cần đúng các field ấy.

### Bài tập 8.2: giới hạn model nghệ sĩ theo nhu cầu

Resource nghệ sĩ trong sách có tên, tiểu sử, thể loại, album và tracks. Tên, tiểu sử và thể loại thường phù hợp với trang hồ sơ, nhưng hai danh sách có kích thước và quan hệ khác nhau: nghệ sĩ có thể có nhiều album, còn mỗi album có thể có nhiều track. Gắn toàn bộ tracks của mọi album vào mỗi response nghệ sĩ khiến payload lớn, trùng quan hệ và khó tìm hoặc phân trang.

Trước tiên hỏi consumer có cần xem danh sách album khi đọc hồ sơ không, mỗi album cần đủ thông tin hay chỉ cần <code>id</code>/<code>name</code>, và tracks được duyệt theo album hay tìm trên toàn bộ nghệ sĩ. Có thể trả summary album trong hồ sơ, còn danh sách album hoặc tracks có operation riêng; một track thường thuộc album cụ thể. Nếu consumer cần phân trang, lọc hoặc sắp xếp album/tracks, collection riêng giúp các thao tác đó có hợp đồng rõ ràng. Ngược lại, một danh sách genre ngắn và thiết yếu có thể ở lại trong resource nghệ sĩ. Không xóa <code>albums</code> hay <code>tracks</code> chỉ vì chúng là array: quyết định phụ thuộc vào use case, kích thước, quan hệ và nhu cầu tìm kiếm.

### Bài tập 8.3: sửa tên và quan hệ trong model Book

Listing Book trộn <code>bookReference</code>, <code>authorCode</code>, <code>name</code>, <code>published_year</code>, <code>authDob</code> và <code>ctry</code>. Các tên không theo một quy ước, vài tên viết tắt, và model không cho thấy dữ liệu nào thuộc sách hay tác giả. Giả sử <code>authorCode</code> là định danh tác giả, <code>authDob</code> là ngày sinh, còn <code>ctry</code> là quốc gia xuất bản, một biểu diễn rõ hơn có thể là:

    {
      "id": "B12345",
      "title": "The Eternal Champion",
      "author": {
        "id": "A123",
        "name": "Michael Moorcock",
        "dateOfBirth": "1939-12-18"
      },
      "publicationYear": 1970,
      "publicationCountryCode": "GBR",
      "genre": "Fantasy"
    }

Ở đây <code>id</code> xác định chính Book; <code>title</code> không bị nhầm với tên tác giả; thông tin tác giả nằm trong object <code>author</code>; <code>publicationYear</code> dùng cùng quy ước từ ghép; và <code>publicationCountryCode</code> nói rõ quốc gia nào được mã hóa. Nếu consumer không cần ngày sinh để dùng sách, hãy bỏ field đó; nếu tác giả được quản lý độc lập hoặc có nhiều thông tin, hãy chọn ID/summary/resource riêng theo luồng consumer. Nếu <code>ctry</code> thực ra nói về quốc tịch tác giả, chuyển nó vào <code>author</code> và đổi tên tương ứng. Bản mẫu chỉ đúng với các giả định đã ghi; cần hỏi thủ thư hoặc SME trước khi chốt semantics.

### Bài tập 9.5: cùng một phép đo cần cùng một mô hình

Bài tập về huyết áp cho thấy request và response không nên chia cùng dữ liệu theo hai cách khiến consumer phải đoán. Nếu `systolic` và `diastolic` tạo thành một phép đo, hãy nhóm chúng trong cùng object ở cả request lẫn response, rồi ghi rõ đơn vị như `mmHg`; chỉ dùng hai số riêng nếu đó là chuẩn mà mọi consumer của API đã thống nhất. Với phép đo thời gian thực, `measuredAt` phải nói thời điểm thiết bị thực sự đo. Thời điểm server nhận request là `receivedAt`, không thể thay thế cho lúc đo nếu mạng làm trễ dữ liệu.

## 19. File content và metadata có thể có vòng đời riêng

Một file không chỉ là một chuỗi byte. Ứng dụng thường cần biết loại tài liệu, ai gửi, hồ sơ nào tham chiếu nó, trạng thái kiểm tra và URI tải. Hãy giữ những dữ liệu mô tả nghiệp vụ ở model JSON; gửi byte qua representation file riêng khi consumer không cần nhận chúng trong mọi response.

Ví dụ, một hồ sơ có thể lưu tham chiếu như sau:

```json
{
  "id": "application-12345",
  "documents": [
    { "type": "residence", "fileId": "file-8b21" }
  ]
}
```

`type` nói vai trò nghiệp vụ; `fileId` định danh nội dung được quản lý riêng. Nó không khẳng định file hợp lệ, an toàn hay đã được người kiểm duyệt chấp nhận. Những trạng thái đó cần được biểu diễn rõ nếu các operation phụ thuộc vào chúng. Nếu client cần preview hoặc download, API có thể trả URI hoặc một operation tải file; nếu cần đưa toàn bộ dữ liệu vào một request, hợp đồng có thể dùng một `multipart/form-data` representation. Đó là lựa chọn wire format, không phải lý do để biến model nghiệp vụ thành một field Base64 khổng lồ mặc định.

Tách metadata và bytes giúp các bên đổi độc lập: nội dung có thể được cache hoặc chuyển sang storage khác trong khi `fileId` vẫn giữ vai trò tham chiếu; thay file có thể là cập nhật `fileId` mà không đổi loại giấy tờ. Nhưng sự tách biệt sinh ra câu hỏi vòng đời: thao tác nào được quyền gắn file, file nào được tái sử dụng, liệu xóa tham chiếu có xóa byte không, và ai dọn file không còn ai trỏ tới. Nếu file được chia sẻ, việc một consumer xóa file có thể làm hỏng use case khác; quyền xóa nên gắn với owner/lifecycle thật.

Không dùng tên file do người gửi cung cấp làm định danh lưu trữ hoặc bằng chứng loại file. `filename`, `Content-Type` và metadata đều đến từ client; server phải xác minh theo policy riêng. Model có thể giữ tên hiển thị đã được xử lý nếu nghiệp vụ cần nó, còn kho nên dùng key do hệ thống sinh và quyền truy cập rõ ràng.

### Tự kiểm tra: thay giấy xác nhận nơi ở

Một hồ sơ đang trỏ `residence` tới `file-A`. Người dùng tải bản mới thành `file-B`. Nếu cập nhật thành công, có thể xóa ngay `file-A` không?

**Lời giải.** Chỉ khi hệ thống biết không còn resource hoặc workflow nào tham chiếu `file-A`, và policy lưu trữ cho phép xóa. Với generic file có thể dùng lại, cần đếm hoặc truy vấn tham chiếu, hay có quy trình dọn file mồ côi sau một khoảng chờ. Nếu file gắn trực tiếp vào hồ sơ và `PUT` có semantics thay thế, API có thể quản lý phiên bản cũ như một phần của vòng đời đó. Việc đổi con trỏ trong JSON tự nó không chứng minh byte cũ đã an toàn để xóa.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.3.1–14.3.3, physical PDF pp.376–380, Figures 14.3–14.4; *OpenAPI Specification 3.2.1*, [Working with Binary Data](https://spec.openapis.org/oas/v3.2.1.html#working-with-binary-data). Chi tiết wire contract được trình bày ở bài [OpenAPI cho file và multipart](../api-openapi-design-and-reusable-schemas/).

## 20. Tài liệu tham khảo và giới hạn

Bài này tổng hợp mô hình dữ liệu trong <em>Designing Data-Intensive Applications, Second Edition</em>, cách xác định dữ liệu API trong <em>The Design of Web APIs, Second Edition</em>, các quy tắc message mở rộng và ghi dữ liệu trong <em>RESTful Web API Patterns and Practices Cookbook</em>, cùng các lỗi JSON thực tế trong <em>100 Go Mistakes and How to Avoid Them</em>. Nội dung về schema dialect được cập nhật theo tài liệu chính thức, vì sách được viết trước các phiên bản OpenAPI mới hơn.

- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 7, “Describing data with JSON Schema in OpenAPI,” PDF pp.186–201: JSON Schema’s role, spreadsheet mapping, Product object/array/nested properties, object-local requiredness, parameter and header schemas, query serialization, and resource-model references.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 8, “Designing user-friendly, interoperable data,” PDF pp.213–240: consumer-focused data, JSON models, arrays, resource granularity, naming, standardization, consistency, summary, and Exercises 8.1–8.3.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Appendix 18, “Solutions to the exercises,” physical PDF pp.535–537 (printed pp.497–499): worked answers for Exercises 8.1–8.3 on flight-comparison data, album/track resource granularity, and clearer Book naming and relationships.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 9, §§9.4.2–9.5.2, PDF pp.250–253: deriving request data from output models, standard identifiers and values, safe input minimization, ready-to-use responses, and choosing response detail for the consumer.
- *The Design of Web APIs, Second Edition*, Chapter 9 §9.9.1, PDF pp.265–266, and Exercise 9.5, PDF p.272: response data granularity, meaningful measurement time, server-recorded time, and explicit units.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.364, and Exercise 13.1, PDF p.365: separate a searchable course collection from a detail representation; the exercise names domain, description, and star rating as search needs. Filters and summary/detail fields in this note are a proposed answer.
- [OpenAPI Specification 3.0.4 — Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object), subset of JSON Schema Wright Draft 00.
- [OpenAPI Specification 3.1.2 — Schema Object](https://spec.openapis.org/oas/v3.1.2.html#schema-object), JSON Schema Draft 2020-12 plus the OAS vocabulary.
- [OpenAPI Specification 3.2.1 — Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object) and [Components Object](https://spec.openapis.org/oas/v3.2.1.html#components-object).
- [JSON Schema 2020-12 — Validation vocabulary](https://json-schema.org/draft/2020-12/json-schema-validation), including the <code>date</code> format as an RFC 3339 full-date; see also [RFC 3339 §5.6](https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6).
- IETF, [RFC 8259 §4 — Objects](https://www.rfc-editor.org/rfc/rfc8259.html#section-4): JSON objects are unordered name/value collections; software should not depend on member order.
- [RFC 7396 — JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396.html)
- *The Design of Web APIs, Second Edition*, Chương 13 §13.5.2 và §§13.5.4–13.5.6, PDF pp.354–356, Hình 13.11: chọn phản hồi tối giản, lookup dữ liệu lặp, partial update theo workload, Merge Patch và JSON Patch.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html), §§2–3: preference tokens such as <code>return=minimal</code>, <code>return=representation</code>, and the <code>Preference-Applied</code> response field.
- [RFC 5789 — PATCH Method for HTTP](https://www.rfc-editor.org/rfc/rfc5789.html), §§2–3.1: PATCH applies a patch document atomically; conditional requests such as <code>If-Match</code> help protect a patch based on a known resource version, and <code>Accept-Patch</code> advertises supported patch media types.
- [RFC 6902 — JavaScript Object Notation (JSON) Patch](https://www.rfc-editor.org/rfc/rfc6902.html): sequential <code>add</code>, <code>remove</code>, <code>replace</code>, <code>move</code>, <code>copy</code>, and <code>test</code> operations.
- [RFC 6901 — JavaScript Object Notation (JSON) Pointer](https://www.rfc-editor.org/rfc/rfc6901.html): pointer path tokens, escaping, and array indexes.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Ch. 5, “Modeling data,” PDF pp.137–159; exercise solutions, Appendix, PDF pp.527–529 (printed pp.489–491): operation-specific models, action results, completeness checks, and the movie, recipe, workout, and car-rental examples.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Ch. 2, “Supporting Distributed Data,” PDF pp.64–66: bản sao dữ liệu từ xa, bằng chứng của action, media type cho HTTP message và phần mở đầu về ranh giới bên trong/bên ngoài.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 2, “Outside Versus Inside,” “Read Versus Write,” and “Robust Data Languages,” physical PDF pp.67–70: external resource representations versus provider storage, read/write latency and integrity trade-offs, long-running report status, and the distinct roles of information-retrieval systems, GraphQL, SPARQL, OData, and JSON:API.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.2 “Preventing Internal Model Leaks,” physical PDF pp.191–194: keeping internal ToDo/user collections private, choosing separate or flattened public representations, mapping the public model as storage changes, a resource-design example that does not follow CRUD, and the integrity headers omitted from its table.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.3 “Converting Internal Models to External Messages,” physical PDF pp.195–200: separate representation design, mapping internal data to JSON/CSV/Collection+JSON, preserving stable public properties as internals change, adding fields without breaking consumers, and evaluating format-extension trade-offs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: express consumer jobs instead of storage operations, keep query technology behind a domain contract, prefer bounded links/forms over leaking a generic query language, and treat required query inputs as future compatibility costs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.3 “Hiding Data Relationships for External Actions,” physical PDF pp.280–284: flatten related entities into a public write model, split storage writes behind the API, return follow-up actions, keep client hints independent from storage, and choose WIP for long human forms.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chương 3, Recipe 3.10 “Designing for Extensible Messages,” physical PDF pp.115–118: giữ field cũ khi thêm tên mới, collection name/value mở rộng, ánh xạ song song giữa các dạng message, và dùng envelope có sẵn để thêm version/metadata/link mà không đổi các root property client đang đọc.
- Official references used to correct the source page’s broad taxonomy: [GraphQL](https://graphql.org/learn/introduction/), [W3C SPARQL 1.1](https://www.w3.org/TR/sparql11-query/), [OASIS OData 4.02 Part 2](https://docs.oasis-open.org/odata/odata/v4.02/odata-v4.02-part2-url-conventions.pdf), [JSON:API 1.1](https://jsonapi.org/format/), and [MongoDB Manual](https://www.mongodb.com/docs/manual/).
- IETF, [RFC 9112 §§10.1–10.2](https://www.rfc-editor.org/rfc/rfc9112.html), định nghĩa `message/http` và `application/http`.
- IETF, [RFC 9110 §9.3.8](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.8), semantics của TRACE; RFC nêu `message/http` là một cách biểu diễn response có thể dùng.
- IANA, [Media Types Registry](https://www.iana.org/assignments/media-types), đã kiểm tra ngày 21/11/2026; cả hai media type vẫn được đăng ký.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 10, #77.1–#77.3, PDF pp.258–263 (printed pp.238–243): promoted JSON methods, monotonic time and location, and numbers decoded into `map[string]any`.
- [Go <code>encoding/json</code> package, Go 1.27.4](https://pkg.go.dev/encoding/json@go1.27.4) — method dispatch, embedded fields, and v1-compatible behavior.
- [Go <code>encoding/json/v2</code> package, Go 1.27.4](https://pkg.go.dev/encoding/json/v2@go1.27.4) — explicit embed rules for structs that implement JSON methods.
- [Go 1.27 Release Notes](https://go.dev/doc/go1.27) — availability of <code>encoding/json/v2</code> and continued compatibility of <code>encoding/json</code>.
- [Go 1.27 <code>encoding/json/v2</code> migration guide](https://go.dev/doc/jsonv2-migration) — compatibility, behavioral differences, and gradual migration.
- [Go <code>time</code> package, Go 1.27.4](https://pkg.go.dev/time@go1.27.4) — monotonic readings, <code>Time.Equal</code>, equality, and JSON serialization.

Phần GraphQL, graph database, event sourcing, dữ liệu phân tích, hypermedia affordance, retry/idempotency, và cách nối schema vào toàn bộ OpenAPI document có các cơ chế riêng. Bài này chỉ lấy những điểm cần để đặt ranh giới cho wire model và schema; xem các bài chuyên sâu tương ứng trước khi áp dụng chúng.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.541 (printed p.503), Exercise 9.5: request và response nên dùng một hình dạng nhất quán cho cùng phép đo; đơn vị và thời điểm đo cần được xác định rõ, không đánh đồng `measuredAt` với thời điểm server nhận dữ liệu.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.545 (printed p.507), Exercise 13.1: response cho tìm kiếm khóa học cần những trường giúp người dùng chọn khóa học; bản tóm tắt và representation chi tiết có thể phục vụ hai nhu cầu khác nhau.

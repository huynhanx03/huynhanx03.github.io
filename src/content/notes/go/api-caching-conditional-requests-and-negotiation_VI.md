---
title: "Caching, conditional request và content negotiation"
category: "Go"
tags: ["golang", "api-design", "http", "caching", "etag", "content-negotiation"]
description: "Hiểu cache đang lưu bản nào, ai được dùng bản đó và khi nào server cần gửi lại dữ liệu."
updated: 2026-11-27
translationKey: "go/api-caching-conditional-requests-and-negotiation"
---

Một API trả danh mục sản phẩm cho hàng triệu request. Nhiều người đọc cùng một dữ liệu, nhưng server vẫn phải truy vấn database, dựng JSON và truyền cả response qua mạng. Cache có thể giữ một bản response để request sau dùng lại. Việc đó chỉ đúng khi bản được giữ còn mới và thực sự thuộc về request đang hỏi.

Hai câu hỏi vì vậy luôn đi cùng nhau: cache có thể dùng lại bản nào, và server làm sao biết bản đó còn đúng? Cache key và `Vary` chọn đúng biến thể. Freshness và validator quyết định có thể dùng ngay hay phải hỏi lại origin. Những khái niệm này nối với nhau; chỉ thêm một `ETag` chưa đủ để cache an toàn.

## 1. Cache là một bản sao có thời hạn và phạm vi

Cache giữ lại một kết quả đã tạo để lần đọc sau không phải làm lại toàn bộ công việc. Bản sao có thể giúp giảm độ trễ, giảm tải cho database và giảm lượng dữ liệu truyền qua mạng. Đổi lại, giữa lúc nguồn dữ liệu thay đổi và lúc cache biết điều đó, người đọc có thể thấy một bản cũ.

Vì thế, câu hỏi không phải chỉ là “có cache được không?”. Ta cần biết ai tạo bản sao, ai được phép dùng nó, bản sao biểu diễn dữ liệu nào, còn mới trong bao lâu, và khi nào phải kiểm tra lại. Một câu trả lời sai vì dùng nhầm dữ liệu người dùng nguy hiểm hơn nhiều so với một cache miss.

## 2. Cache có thể nằm ở nhiều tầng

Trình duyệt có thể giữ response cho lần quay lại của cùng người dùng. CDN hoặc reverse proxy có thể phục vụ response công khai ở gần client. Ứng dụng có thể giữ kết quả query trong bộ nhớ hoặc Redis; database còn có thể cache page và index riêng.

Các tầng này giải quyết những chi phí khác nhau. HTTP cache hiểu URI, method, header, freshness và validator. Application cache hiểu key nghiệp vụ như `team_id` hay `product_id`, còn database cache gắn với cách engine đọc dữ liệu. Cùng gọi là cache nhưng quy tắc key, chủ sở hữu và invalidation không giống nhau.

Trong chương “Scaling APIs”, Designing Web APIs kể cách Slack chuyển từ tải trạng thái lớn ngay lúc khởi động sang để client lấy phần dữ liệu cần dùng theo nhu cầu. Đó là thay đổi access pattern và cache trong ứng dụng; ví dụ này giúp thấy vì sao không thể giải mọi bài toán hiệu năng chỉ bằng CDN hoặc `Cache-Control`.

## 3. Xác định bản representation trước khi bàn chuyện cache

Một tài nguyên có thể được biểu diễn bằng nhiều response. Cùng danh mục sản phẩm có thể được trả bằng JSON hoặc một media type khác, bằng tiếng Việt hoặc tiếng Anh, bằng gzip hoặc không nén. Response cũng có thể khác theo tenant, quyền truy cập hay trạng thái đăng nhập.

Cache lưu một representation cụ thể, không lưu khái niệm trừu tượng “danh mục”. Trước khi chọn policy, hãy ghi ra những đầu vào nào làm response thay đổi. Nếu server không phân biệt được các biến thể đó trong cache key, bản sao của biến thể này có thể được dùng cho request khác.

## 4. Cache key trả lời “request này có thể dùng bản nào?”

HTTP cache dùng target URI làm phần chính của key; query string vì vậy cũng có thể tạo ra URI khác. Semantics của method cũng quan trọng. Khi response có `Vary`, cache còn phải so sánh các request header được liệt kê với request đã tạo ra response được lưu.

Có thể hình dung key của một response như sau:

~~~text
method + target URI + các request header được Vary chỉ định
~~~

Đây là cách hình dung cho HTTP cache, không phải lời khuyên rằng mọi application cache nên dùng đúng công thức này. Cache trong ứng dụng có thể phải thêm tenant, locale, quyền hoặc phiên bản dữ liệu vào key. Key phải phản ánh mọi đầu vào có ảnh hưởng đến giá trị được lưu.

## 5. `Vary` khai báo biến thể được chọn từ request header

Nếu server chọn representation theo `Accept-Language`, response cần chỉ ra chiều đó bằng `Vary: Accept-Language`. Nếu nội dung thay đổi theo `Accept-Encoding`, `Vary` cũng phải kể đến header này. Khi request mới mang giá trị khác, cache không được lấy response cũ như thể hai request giống nhau.

Ví dụ, nếu server trả JSON khi `Accept: application/json` và XML khi `Accept: application/xml`, cache cần biết `Accept` ảnh hưởng tới lựa chọn. Thiếu `Vary: Accept`, một client có thể nhận định dạng do request trước chọn.

`Vary: *` không khớp với một request khác theo cách thông thường. Liệt kê mọi header cũng có chi phí: nhiều giá trị khác nhau tạo nhiều biến thể, giảm cache hit. Hãy chỉ đưa vào những request header thật sự làm representation thay đổi.

## 6. Negotiation chọn representation; `Content-Type` mô tả kết quả

`Accept` nói client có thể xử lý những response media type nào. `Accept-Language` bày tỏ ưu tiên ngôn ngữ. `Accept-Encoding` nêu các content coding client chấp nhận, chẳng hạn gzip. Các giá trị có thể có trọng số ưu tiên; server chọn một representation theo khả năng của mình và những lựa chọn client gửi.

`Content-Type` lại trả lời câu hỏi khác: body response hiện tại là loại media nào? Nếu client gửi `Accept: application/json`, đó là một sở thích đầu vào; server trả `Content-Type: application/json` để mô tả body thực tế. `Content-Encoding: gzip` mô tả cách body được mã hóa khi truyền, không thay `Content-Type`.

Server không nhất thiết phải trả `406 Not Acceptable` mỗi khi không làm đúng sở thích của `Accept`; semantics HTTP cho phép một số server bỏ qua preference. Nếu API chọn trả 406 khi không có lựa chọn phù hợp, hãy mô tả quy tắc đó trong contract. `415 Unsupported Media Type` thường nói về định dạng request mà server không nhận, không phải response mà client không thích.

Chương 13 của *The Design of Web APIs* đưa ra tỷ lệ nén “tới 75%” như một ước lượng minh họa cho body văn bản/JSON, không phải bảo đảm cho mọi payload. Body có thể đã nén, chứa nhiều dữ liệu ngẫu nhiên hoặc quá nhỏ để tiết kiệm đáng kể; nén và giải nén cũng dùng CPU. Đo bằng dữ liệu thực tế và phân biệt content coding của body với cơ chế nén header fields của HTTP/2. Đừng bật nén chồng chỉ vì thấy một con số trong ví dụ.

`Prefer` không phải một cách viết khác của content negotiation. Theo RFC 7240, header này đề nghị server dùng một hành vi tùy chọn nhưng không bắt buộc server phải làm theo; ví dụ `Prefer: return=minimal` xin response tối giản. Server có thể gửi `Preference-Applied` để xác nhận preference đã được áp dụng khi điều đó không thể suy ra rõ từ response. Đừng dùng `Prefer` để chọn media type. Nếu response có thể cache và body thay đổi theo `Prefer`, cache phải được báo bằng `Vary: Prefer`.

`OPTIONS /orders/42` hỏi các tùy chọn giao tiếp của resource đó. Một response thành công nên công bố các header cho biết tính năng tùy chọn phù hợp, chẳng hạn `Allow: GET, PATCH`; tập method được phép có thể thay đổi theo resource và thời điểm. `OPTIONS *` hỏi ở phạm vi server, không cho biết riêng contract của `/orders/42`. Dù response có `Allow`, client vẫn chưa biết body cần gửi có hình dạng gì, điều kiện nghiệp vụ nào áp dụng, hay request cụ thể sẽ thành công. Hãy dùng tài liệu API cho ngữ nghĩa và schema; coi `OPTIONS` là tín hiệu capability trong phạm vi nó thực sự công bố.

### Công bố các lựa chọn client được hỗ trợ

Recipe 5.5 trong *RESTful Web API Patterns and Practices Cookbook* đặt một câu hỏi thực tế: client biết service hỗ trợ media type, ngôn ngữ, encoding, form hay profile nào bằng cách nào? Sách gợi ý trả metadata có thể khám phá được qua `OPTIONS` hoặc qua một resource riêng liên kết từ trang chủ API. Danh sách preference có thể bao gồm `Allow`, định dạng form như `enctype`, charset, content coding, language, profile và byte range; đây là các loại metadata khác nhau, không phải một bộ header HTTP đồng nhất.

| Client muốn biết | Ví dụ cách công bố | Ranh giới cần giữ |
| --- | --- | --- |
| Method áp dụng cho resource | HTTP `Allow` trong response `OPTIONS` | Không mô tả schema hay điều kiện nghiệp vụ của từng action. |
| Representation server có thể trả | Danh sách capability trong metadata ứng dụng; client vẫn gửi HTTP `Accept` để nêu preference | Một thuộc tính body tên `accept` do API định nghĩa không tự động có semantics của header `Accept`. |
| Ngôn ngữ hoặc content coding | Metadata về các giá trị hỗ trợ; client có thể gửi `Accept-Language` hoặc `Accept-Encoding` | Server vẫn chọn response thực tế và mô tả nó bằng các metadata response thích hợp. |
| Form, profile hoặc khả năng byte range | Metadata của affordance, link/profile và `Accept-Ranges` khi áp dụng | `enctype` của form, profile URI và HTTP header có phạm vi khác nhau. |

Sách khuyên công bố metadata qua `OPTIONS` hoặc link `meta` mà ứng dụng định nghĩa, chẳng hạn từ resource `home`; ngay cả khi hiện chỉ có một lựa chọn được hỗ trợ, ghi rõ lựa chọn đó giúp client đọc khả năng runtime thay vì suy đoán. `OPTIONS` có thể mô tả capability của resource nhưng không phải tài liệu nghiệp vụ đầy đủ. Nếu cần metadata ổn định để liên kết, lưu hoặc cache, resource riêng lấy bằng `GET` thường dễ xử lý hơn.

Có một điểm cần hiệu chỉnh theo HTTP hiện hành. Ví dụ trong sách gắn `Cache-Control: max-age=604800` vào response `OPTIONS`, nhưng RFC 9110 quy định response `OPTIONS` không cacheable; thêm `max-age` không đổi quy tắc đó. RFC 9205 cũng nêu `OPTIONS` làm tăng lượt gọi và khuyên cân nhắc resource metadata riêng có thể được liên kết, khi phù hợp. Resource `GET` riêng có thể được cache theo policy của chính nó.

Tương tự, đừng đọc danh sách `accept` trong body mẫu hoặc header `Accept` ở response như một cách chung để server công bố mọi response format được hỗ trợ. Theo RFC 9110, request header `Accept` là preference của client cho media type response; nếu server gửi `Accept` trong response, nó chỉ ra media type được ưu tiên cho nội dung của request tiếp theo tới cùng resource. Thuộc tính JSON tên `accept` chỉ mang nghĩa do schema ứng dụng quy định. Trang mẫu còn nêu `Accept-Charset`, nhưng header này đã deprecated; đa số client dùng UTF-8 trực tiếp. Hãy ghi rõ ý nghĩa của metadata ứng dụng và đối chiếu từng HTTP header với đúng hướng request/response.

### Proactive: client nêu preference, server chọn representation

Trong proactive content negotiation, request nêu các dạng response client có thể dùng; server chọn một dạng mà nó hỗ trợ rồi khai báo kết quả bằng `Content-Type`. Đây là cách thường gọn nhất: một lần gọi có thể trả ngay representation phù hợp. Ví dụ:

~~~http
GET /search
Accept: application/vnd/siren+json, application/vnd.hal+json, application/json

HTTP/1.1 200 OK
Content-Type: application/json
~~~

`Accept` là preference để server cân nhắc, không phải mệnh lệnh buộc response phải khớp. Trọng số `q` biểu đạt thứ tự ưu tiên tương đối; ví dụ `Accept: application/vnd.hal+json;q=0.8, application/json;q=0.4` xếp HAL trước JSON. Trong ví dụ của sách, server vẫn chọn JSON dù client ưu tiên HAL. RFC 9110 cũng cho phép origin server trả `406 Not Acceptable` nếu không có representation chấp nhận được và nó không muốn trả mặc định, hoặc bỏ qua preference và gửi một representation khác. Vì vậy client cần xử lý đúng `Content-Type` nhận được, còn contract cần nói rõ chính sách fallback. Nếu cùng URI có nhiều response theo `Accept`, khai báo `Vary: Accept` để cache phân biệt chúng.

### Reactive: server đưa lựa chọn, client chọn sau

Trong reactive (agent-driven) negotiation, response đầu tiên cung cấp danh sách representation thay thế; client hoặc người dùng chọn một URI rồi gửi request GET tiếp theo. Recipe 5.6 minh họa `300 Multiple Choices` với các link `rel="alternate"`, một trang HTML có lựa chọn, và `Location` trỏ tới phương án server ưu tiên:

~~~http
GET /search

HTTP/1.1 300 Multiple Choices
Link: <https://api.example.test/html/search>; rel="alternate"; type="text/html"
Link: <https://api.example.test/api/search>; rel="alternate"; type="application/json"
Location: https://api.example.test/html/search
~~~

`300` có nghĩa resource có nhiều representation với identifier riêng để user agent chọn. RFC 9110 khuyên response cung cấp metadata và URI của các lựa chọn; `Location` có thể chỉ phương án ưu tiên, nhưng client chỉ tự chuyển hướng khi hành vi đó phù hợp. HTTP không định nghĩa một định dạng phổ quát để mọi máy tự xếp hạng và chọn danh sách này. Vì thế, reactive negotiation hợp với UI cho người chọn; M2M chỉ nên dùng khi hai phía đã thống nhất format danh sách, thuật toán chọn, retry và request tiếp theo. Nó thường thêm một request và độ trễ, dù có thể hữu ích khi có nhiều chiều lựa chọn.

Một lựa chọn khác là cấp URI riêng cho từng format, như `/siren/search`, `/hal/search` và `/json/search`. Cách này làm URI dễ nhận biết nhưng tăng số đường dẫn cùng chính sách phải duy trì. Recipe 5.6 khuyến nghị tác giả mô tả format ở tài liệu thiết kế, công bố preference runtime qua cơ chế của Recipe 5.5, rồi thường dùng proactive negotiation. Đây là lời khuyên thiết kế của tác giả, không phải luật HTTP; chọn cách nào cũng cần quy ước nhất quán giữa các endpoint.

### Request và response có thể dùng hai định dạng khác nhau

`Content-Type` của request mô tả body client gửi; `Accept` mô tả các định dạng response client có thể đọc. Hai lựa chọn này độc lập. Client có thể gửi XML để tạo transfer nhưng yêu cầu response JSON:

~~~http
POST /transfers
Content-Type: application/xml
Accept: application/json
~~~

Server có thể trả `201 Created` với `Content-Type: application/json`; nó không cần phản chiếu format đầu vào. Với thao tác đọc, cùng resource `/accounts/12345/transactions` có thể trả JSON mặc định hoặc CSV khi client gửi `Accept: text/csv`. Response khai báo representation thực tế bằng `Content-Type`. Nếu CSV không có metadata cấu trúc như JSON, contract phải nói rõ client lấy metadata ở đâu hoặc biến thể CSV bỏ phần đó. Chỉ hỗ trợ format mà operation cần: mỗi format thêm vào cần schema, lỗi và chính sách tương thích riêng.

Nếu request không nêu `Accept`, API có thể chọn JSON mặc định và công bố lựa chọn đó. Khi client chỉ chấp nhận format server không cung cấp, `406 Not Acceptable` phù hợp nếu server từ chối trả representation mặc định; response nên giúp client biết các lựa chọn hiện có. Request body dùng media type mà operation không nhận thì gặp `415 Unsupported Media Type`; response có thể liệt kê media type được chấp nhận bằng `Accept`. Nếu lỗi là content coding không hỗ trợ, chẳng hạn gzip, RFC 9110 dùng `Accept-Encoding` trong response để báo coding hợp lệ. Hai status này mô tả hai hướng khác nhau của cuộc trao đổi.

### Ngôn ngữ hiển thị không thay mã dữ liệu

`Accept-Language: fr-CA, fr;q=0.8, en;q=0.5` cho biết client ưu tiên tiếng Pháp Canada, sau đó tiếng Pháp nói chung rồi tiếng Anh. API có thể chọn locale được hỗ trợ gần nhất và khai báo ngôn ngữ response bằng `Content-Language`. Nếu không có lựa chọn phù hợp, contract có thể dùng tiếng Anh mặc định thay vì buộc phải triển khai mọi locale.

Chỉ dịch giá trị dành cho con người, như nhãn category “Travel agency”. Giữ ổn định mã máy `travel_agency`, tên thuộc tính JSON `category` và identifier; nếu dịch chúng, code gọi API phải xử lý tập giá trị thay đổi theo ngôn ngữ. Khi body đổi theo locale, thêm `Accept-Language` vào `Vary` để cache không gửi nhãn của locale này cho request locale khác. Trọng số `q` cho biết thứ tự ưu tiên, không bảo đảm server có bản dịch đó.

**Đính chính ví dụ trong nguồn.** Ở ví dụ CSV của Recipe 5.3, request gửi <code>Accept: text/csv</code> nhưng response in ở trang kế tiếp ghi <code>Content-Type: application/json</code>, trong khi body tiếp tục thành các cột CSV. Header này không khớp representation được minh họa và có vẻ là lỗi biên tập/in ấn của sách. Khi tự thiết kế API, luôn đặt <code>Content-Type</code> theo body thực tế; đừng sao chép header sai này.

### Query có thể đổi cách biểu diễn một giá trị

`GET /accounts/12345?currency=EUR` có thể yêu cầu số dư được biểu diễn bằng EUR thay vì USD. Đây là một cách nhìn khác của cùng resource, không phải lệnh chuyển tiền hay resource mới. API cần công bố nguồn tỷ giá, thời điểm áp dụng, cách làm tròn và chính xác điều gì được đổi. Đừng dùng query để âm thầm thay đổi cấu trúc lớn của response hoặc chuyển sang tập resource khác; khi đó hãy thiết kế representation hay resource riêng. Query cũng là một chiều của cache key nên lựa chọn currency phải có trong URI mà cache so sánh.

### Quy ước format cần nhất quán giữa các operation tương tự

Một API có thể chọn format response bằng `Accept`, bằng query như `?format=csv`, hoặc bằng hậu tố path như `.json`. Mỗi cách có thể hoạt động, nhưng trộn cả ba mà không quy định ưu tiên sẽ khiến caller khó biết representation nào được chọn và cache khó nhận diện hai response là cùng resource hay hai URI khác nhau. Với request có body, `Content-Type` mô tả format của body gửi lên; `Accept` mô tả representation response mà caller muốn nhận. Hai hướng này độc lập.

Bài tập 9.2 đặt các representation vào cả path (`/games/{name}/classes.json`, `.xml`, `.csv`) lẫn query (`/games/{name}/spells?format={format}`). Khi cùng một resource được trả ở nhiều media type, hãy ưu tiên một quy ước nhất quán như `Accept` cho response; giữ `Content-Type` cho body request. Nếu API quyết định giữ format trong URI vì lý do tương thích hoặc routing, áp dụng cùng một chính sách trong nhóm endpoint và nêu rõ cache/URI variant.

Hãy chọn một quy ước cho các operation tương tự và ghi rõ phạm vi hỗ trợ. Nếu `Accept` chọn representation, response thay đổi theo header đó cần khai báo `Vary: Accept` để cache không dùng nhầm JSON cho caller muốn XML. Nếu query hoặc path chọn format, chính URI đã khác; nếu cho phép đồng thời cả URI và `Accept`, hãy công bố trường hợp xung đột được giải quyết ra sao. Hãy bật XML, CSV hoặc ngôn ngữ theo nhu cầu đã xác nhận; các endpoint cùng nhóm nên dùng một quy ước chung và nêu rõ phạm vi hỗ trợ.

## 7. Freshness cho biết cache có thể dùng bản sao ngay không

Response có thể đặt thời hạn bằng `Cache-Control: max-age=60`, nghĩa là một cache được phép xem response là fresh trong khoảng thời gian quy định. `Expires` là cách biểu đạt freshness theo thời điểm tuyệt đối; khi có chỉ thị freshness phù hợp khác, cache áp dụng precedence theo RFC.

`Age` cho biết ước lượng thời gian response đã ở trong cache. Khi response đi qua nhiều proxy, client không nên hiểu `max-age=60` như “mỗi người dùng luôn nhận dữ liệu mới trong 60 giây từ lúc request của họ bắt đầu”. Tuổi bản sao được tính qua hành trình cache.

Một response fresh có thể được dùng mà không hỏi origin. Khi hết freshness, response trở thành stale; cache thường phải kiểm tra lại trước khi dùng, trừ khi policy và điều kiện cho phép một cách phục vụ stale cụ thể. Freshness là thỏa hiệp rõ ràng giữa giảm tải và độ trễ cập nhật.

## 8. `max-age` và `s-maxage` có thể đặt policy cho hai tầng

`max-age` đặt thời gian freshness chung. `s-maxage` dành cho shared cache như CDN hoặc proxy và có precedence cao hơn `max-age` ở shared cache. Điều này cho phép trình duyệt và CDN giữ cùng response trong thời hạn khác nhau.

~~~http
Cache-Control: public, max-age=60, s-maxage=300
~~~

Trong ví dụ, private cache được chỉ dẫn freshness 60 giây; shared cache có thể dùng 300 giây. Từ `public` không có nghĩa response tự nhiên an toàn cho mọi người: đội API vẫn phải chắc chắn representation không cá nhân hóa theo cookie, tài khoản hay tenant.

Đừng đặt thời hạn dài chỉ vì dữ liệu “thường ít đổi”. Hãy xem độ trễ chấp nhận được, cách phát hiện thay đổi và tác hại nếu người dùng tạm thời thấy bản cũ. Dữ liệu giá sản phẩm, quyền truy cập và số dư có thể cần chính sách khác nhau.

## 9. `no-cache`, `no-store` và `private` không đồng nghĩa

`no-cache` không cấm lưu. Nó nói cache không được dùng response để đáp ứng request khác nếu chưa forward request để validation và nhận được kết quả validation thành công. Vì vậy, `private, no-cache` có thể giữ bản trong cache riêng nhưng phải hỏi origin trước mỗi lần dùng lại.

`no-store` yêu cầu cache không lưu request hoặc response và không dùng response cho request khác. Nó hữu ích với dữ liệu nhạy cảm, nhưng không phải bảo đảm toàn diện về quyền riêng tư: log, extension độc hại, thiết bị bị xâm nhập hoặc hệ thống ngoài cache vẫn có thể giữ dữ liệu.

`private` ngăn shared cache lưu response; cache riêng của trình duyệt vẫn có thể lưu nếu các điều kiện khác cho phép. Chỉ thị này không tự thay thế authentication, authorization hay việc cách ly dữ liệu trong application cache. Nếu response không được phép rời origin dưới dạng bản sao, chọn policy nghiêm hơn và không dựa vào việc người dùng “có lẽ không dùng chung máy”.

## 10. Response có `Authorization` cần được xử lý theo quy tắc shared cache

Theo RFC 9111, shared cache không được dùng response cho request có `Authorization` để đáp ứng một request sau, trừ khi response mang chỉ thị cho phép shared caching và cache tuân thủ chỉ thị đó. Các ngoại lệ hiện rõ trong contract quan trọng hơn một giả định rằng CDN “chắc sẽ không cache”.

Response có dữ liệu theo tài khoản nên thường dùng `private` hoặc `no-store`, tùy dữ liệu có được giữ ở cache riêng hay không. Không dùng `Vary: Authorization` làm biện pháp phân quyền. Header đó không xác thực người nhận, có thể tạo cache key theo từng token, và một cấu hình sai vẫn có thể làm rò dữ liệu.

Ngay cả khi shared cache đã bị chặn, cache trong process của ứng dụng cũng phải key theo identity cần thiết hoặc không cache dữ liệu đó. Chỉ thị HTTP không tự sửa một map trong Go được key mỗi `user_id` thiếu tenant.

## 11. Validator mô tả phiên bản của representation được chọn

`ETag` là validator gắn với một representation. Origin có thể tạo tag mạnh, chẳng hạn `"catalog-v42"`, khi cần nhận diện nội dung ở mức byte; tag yếu có dạng `W/"catalog-v42"` và cho biết các representation có thể được xem là tương đương về mặt ngữ nghĩa dù dữ liệu truyền không giống từng byte.

`Last-Modified` dùng thời điểm sửa đổi làm validator. Nó đơn giản và hữu ích khi nguồn có timestamp đáng tin, nhưng độ phân giải theo giây có thể không đủ để phân biệt những cập nhật gần nhau. `ETag` có thể phù hợp hơn khi cần version rõ hoặc khi representation được render khác theo locale/encoding.

Validator chỉ giúp so sánh với đúng representation đã chọn. Hãy tạo hoặc chọn ETag sau khi biết ngôn ngữ, media type và content coding. Không dùng một version chung nếu hai representation có thể thay đổi độc lập.

## 12. Conditional GET cho cache hỏi “bản này còn là bản hiện tại không?”

Cache có response stale và ETag cũ có thể gửi lại request kèm `If-None-Match`:

~~~http
GET /v1/catalog/items/sku-17 HTTP/1.1
If-None-Match: "catalog-v42-vi-json-gzip"
Accept-Language: vi
Accept: application/json
Accept-Encoding: gzip
~~~

Origin trước tiên chọn đúng representation cho request hiện tại, sau đó so validator. RFC yêu cầu so sánh yếu cho `If-None-Match`; giá trị có thể là `*` hoặc danh sách nhiều entity tag. Vì vậy, so sánh chuỗi header nguyên văn với một ETag đơn lẻ không phải parser production đúng.

Nếu tag khớp, GET có thể nhận `304 Not Modified`. Nếu representation đã thay đổi, server trả `200 OK`, ETag mới và body mới. `If-Modified-Since` cung cấp lựa chọn theo timestamp khi phù hợp; nếu có cả hai loại điều kiện, semantics HTTP xác định thứ tự ưu tiên.

## 13. `304` không mang body thay cho response đã lưu

`304 Not Modified` nói rằng request GET/HEAD có điều kiện đáng lẽ sẽ nhận 200, nhưng representation đang lưu chưa cần thay. Response 304 không mang body representation. Cache ghép metadata thích hợp từ response validation với body đã có để tạo response cho client.

Do đó, server chỉ nên trả 304 khi có validator phù hợp với representation request đang chọn. Nếu client không có body đã lưu, `304` không cung cấp dữ liệu để dựng response hoàn chỉnh. Khi dữ liệu thay đổi, trả 200 với representation mới thay vì 304 chỉ vì tài nguyên có cùng URL.

So sánh nhanh:

| Kết quả origin | Body trong response | Ý nghĩa với cache |
| --- | --- | --- |
| `200 OK` | Có representation mới | Lưu hoặc thay response tương ứng với key/variant này |
| `304 Not Modified` | Không có body representation | Dùng lại body đã lưu, cập nhật metadata theo quy tắc HTTP |

## 14. Invalidation sau khi ghi không tự hiểu quan hệ nghiệp vụ

HTTP cache có quy tắc invalidation cơ bản quanh request method không an toàn. Nhưng một `PUT /orders/O-730` không giúp mọi cache tự biết rằng `/customers/C-42/orders`, trang tìm kiếm, dashboard tổng hợp hay một CDN tag nào cũng phải xóa.

Hãy xác định representation nào phụ thuộc vào dữ liệu được đổi và thiết kế purge, tag, version key hoặc thời hạn tương ứng. Nếu ứng dụng không thể chỉ ra mọi phụ thuộc, thời hạn ngắn hoặc validation có thể an toàn hơn invalidation thủ công tưởng rằng đã bao phủ hết. Lộ trình W146 đi sâu vào invalidation ở cache nghiệp vụ và cache dùng chung.

## 15. Cache dữ liệu ứng dụng không phải HTTP cache

Ví dụ Slack Flannel trong *Designing Web APIs* cho thấy cache có thể giải quyết một vấn đề về **cách client lấy dữ liệu**, chứ không chỉ giữ nguyên response HTTP lâu hơn. Khi các nhóm Slack còn nhỏ, mỗi client tải gần như toàn bộ trạng thái workspace lúc khởi động: channels, users và bots. Cách đó tiện để dựng giao diện ngay, nhưng khi nhóm lớn lên, kết nối khởi động chậm, client giữ quá nhiều dữ liệu trong memory, việc reconnect đắt hơn và nhiều client kết nối lại cùng lúc có thể tạo resource storm.

Slack thay đổi luồng bằng Flannel, một cache service ở edge cung cấp query API và lazy loading. Thay vì tải toàn bộ state một lượt, client yêu cầu từng phần cần để dựng UI rồi thực hiện các request tiếp theo để cập nhật local state. Sách báo cáo lượng dữ liệu khởi động giảm 7 lần ở một nhóm cỡ vừa và 44 lần ở một nhóm lớn. Đây là kết quả của thiết kế và workload Slack tại thời điểm câu chuyện được viết, không phải benchmark có thể áp vào mọi API. Câu chuyện minh họa việc đổi access pattern và giảm payload ban đầu; nó không chứng minh rằng shared HTTP cache có thể dùng chung response giữa các team mà không cần key và quyền hạn đúng, cũng không tự bảo đảm các phần state tạo thành một snapshot nhất quán.

Ví dụ cửa hàng ở Chương 13 nêu một trường hợp nhỏ hơn: ứng dụng mobile có thể giữ representation sản phẩm khi người dùng đi qua lại giữa các màn hình, rồi kiểm tra lại bằng conditional request khi cần biết dữ liệu có đổi không. Chọn validator theo representation và giữ cache key phân biệt locale, encoding, identity hoặc quyền làm thay đổi response. Cache giúp tránh tải lại body chưa đổi; nó không sửa được endpoint trả quá nhiều field hay query tốn kém.

Với application cache, hãy ghi rõ:

- key có tenant, user, quyền, locale hoặc version nào;
- giá trị là dữ liệu domain hay một representation HTTP;
- entry hết hạn hoặc bị invalidation bởi event nào;
- có thể trả stale trong bao lâu;
- nhiều instance cùng cập nhật key như thế nào.

Đó là các quyết định khác với `Vary` và `Cache-Control`. Hai tầng có thể cùng tồn tại, nhưng phải có ranh giới dễ kiểm tra.

## 16. Chọn policy từ dữ liệu và ngữ cảnh

*The Design of Web APIs*, ấn bản thứ hai của Arnaud Lauret, nhấn mạnh server nên đặt cache policy theo dữ liệu và ngữ cảnh sử dụng thay vì để mỗi consumer tự đoán. REST Cookbook minh họa cách công bố cache directive qua HTTP. Ghép hai góc nhìn lại: API sở hữu hiểu biết về quyền và tốc độ thay đổi; client và intermediary tuân theo contract được trả về.

Một danh mục công khai ít đổi có thể cho phép CDN cache lâu và revalidate bằng ETag. Trạng thái đơn hàng đang cập nhật nhanh có thể cần freshness rất ngắn. Trang tài khoản riêng không nên được phát cho shared cache. Không có một directive phù hợp cho mọi endpoint chỉ vì tất cả đều dùng GET.

Ví dụ ngân hàng trong Chương 13 cho thấy policy cần theo từng loại dữ liệu. Giá của một thẻ có thể ổn định đến ngày cập nhật đã biết; số dư tài khoản lại thay đổi theo giao dịch. Hệ thống xử lý giao dịch theo lô có thể chấp nhận giữ số dư đến một mốc nhất định, còn hệ thống cập nhật realtime cần xác nhận trước khi dùng bản cache. Biểu đồ phân loại giao dịch có thể chấp nhận cũ vài giờ hoặc một ngày nếu response cho biết dữ liệu được tính đến lúc nào. Đừng để mỗi consumer tự đặt TTL; người sở hữu API cần chốt rủi ro, quy tắc freshness và validation cùng chuyên gia nghiệp vụ, bảo mật và pháp lý, rồi công bố chúng trong response/OpenAPI.

### Bài tập: kết quả tìm sách có cả dữ liệu ổn định lẫn dữ liệu biến động

Thư viện thêm sách mới vào ngày 12 mỗi tháng lúc 00:00, nhưng tình trạng còn sách có thể đổi bất cứ lúc nào. Một lần tìm kiếm lúc 11:00 ngày 11 còn cách đợt thêm sách 13 giờ. Nếu response gộp thông tin sách và tình trạng mượn, đặt `max-age=13 giờ` chỉ vì mốc bổ sung kế tiếp sẽ khiến tình trạng mượn có thể cũ ngay sau lần đọc đầu. Thời điểm cập nhật theo lịch không mô tả được vòng đời của mọi trường trong response.

Nếu client phải nhìn thấy tình trạng còn sách mới nhất, có thể cho cache lưu response nhưng yêu cầu revalidate trước mỗi lần dùng lại, chẳng hạn policy `Cache-Control: no-cache` cùng ETag cho **toàn bộ kết quả đã chọn**. Nếu representation chưa đổi, origin có thể trả `304 Not Modified` để cache dùng lại body; nếu trạng thái sẵn có hoặc tập kết quả đổi, origin trả representation mới. ETag phải thay đổi khi bất kỳ dữ liệu nào trong response thay đổi; tag chỉ theo danh sách sách nhưng bỏ qua availability sẽ xác nhận sai một bản cũ.

Một thiết kế khác là tách dữ liệu danh mục đổi chậm khỏi trạng thái còn sách đổi nhanh. Phần danh mục có thể dùng freshness dài hơn, nhưng phải hết hạn hoặc revalidate trước mốc thêm sách; availability có thể dùng freshness rất ngắn hoặc revalidate thường xuyên. Nếu kết quả phụ thuộc vào tài khoản, chi nhánh được phép xem hoặc quyền của người dùng, phải giữ đúng phạm vi cache riêng tư và không để shared cache phát nhầm dữ liệu. Đây là các lựa chọn thiết kế suy ra từ điều kiện bài tập; TTL cụ thể còn tùy mức cũ mà nghiệp vụ chấp nhận.

## 17. Trong Go, tách chọn dữ liệu khỏi việc viết HTTP metadata

Service chọn dữ liệu và representation theo quyền, locale, media type và coding được hỗ trợ. Handler xác thực request, gọi service, sau đó đặt header tương ứng và ghi status/body. DTO chỉ giữ dữ liệu; không nên tự chứa policy cache, gọi database hay quyết định quyền.

Ví dụ phần ghi response có thể trông như sau:

~~~go
import "net/http"

type CatalogRepresentation struct {
	Body            []byte
	ETag            string
	MediaType       string
	Language        string
	ContentEncoding string
}

func writeCatalog(w http.ResponseWriter, rep CatalogRepresentation) {
	h := w.Header()
	h.Set("Cache-Control", "public, max-age=60, s-maxage=300")
	h.Set("ETag", rep.ETag)
	h.Set("Vary", "Accept, Accept-Language, Accept-Encoding")
	h.Set("Content-Type", rep.MediaType)
	h.Set("Content-Language", rep.Language)
	if rep.ContentEncoding != "" {
		h.Set("Content-Encoding", rep.ContentEncoding)
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(rep.Body)
}
~~~

Đoạn này giả định `rep` đã được service chọn và đúng là public; nó chỉ minh họa lúc đặt header trước khi ghi status/body. Handler thực tế phải xử lý request điều kiện trước khi ghi body, chỉ bật `Content-Encoding` khi bytes đã được mã hóa, và không được áp dụng policy `public` cho response cá nhân hóa. `net/http` cung cấp các kiểu request/response và header cơ bản, không tự biến đoạn code thành một shared cache tuân thủ đầy đủ RFC.

## 18. Theo dấu một response danh mục công khai

Giả sử `sku-17` hiện có representation tiếng Việt, JSON, gzip với ETag `"catalog-v42-vi-json-gzip"`. API chọn thời hạn ngắn vì giá và tồn kho có thể đổi. Response ban đầu:

~~~http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Language: vi
Content-Encoding: gzip
Vary: Accept, Accept-Language, Accept-Encoding
Cache-Control: public, max-age=60, s-maxage=300
ETag: "catalog-v42-vi-json-gzip"
~~~

Giả định response không chứa giá riêng theo user hoặc tồn kho riêng theo phiên đăng nhập. Body đã được gzip trước khi ghi; ETag gắn với biến thể đang gửi. Trình duyệt và shared cache lưu response theo key và các chiều `Vary`.

## 19. Request giống nhau đến khi policy hoặc thời gian thay đổi

Sau 40 giây, một request đến với cùng method, URI, `Accept`, `Accept-Language` và `Accept-Encoding`. Nếu cache còn coi response fresh, nó trả body đã lưu mà không hỏi origin. `Age` cho biết bản lưu đã tồn tại bao lâu; server không chạy lại query chỉ để xác nhận điều mà freshness contract đã cho phép.

Khi shared cache đã qua 300 giây, response stale. Nó có thể hỏi origin với `If-None-Match`. Nếu ETag vẫn khớp, origin trả 304 và cache phục vụ body cũ với metadata mới. Nếu catalog chuyển sang version 43, origin trả 200 và body mới.

### Query resource và kết quả chạy lại có hai vòng đời

Với stored query chỉ đọc, URI của query xác định cấu hình cần chạy; `GET` có thể chạy lại cấu hình đó và trả kết quả hiện tại nếu thao tác đáp ứng semantics safe của GET. Không dùng GET để yêu cầu thay đổi trạng thái; đồng thời giới hạn chi phí và tần suất query vì request có thể được tự động lặp hoặc cache. **Resource query còn tồn tại** và **response kết quả còn fresh** là hai câu hỏi khác nhau. API có thể giữ query để owner chạy lại nhiều lần nhưng chỉ cho cache giữ mỗi kết quả trong một thời hạn ngắn. Hết retention có thể làm URI query không còn dùng được; response cached hết freshness chỉ cần hỏi origin lại.

Khi cache kết quả, key cần phân biệt query identity và các chiều representation; response theo tenant hoặc user phải được cách ly hoặc dùng private caching. ETag xác thực phiên bản response được chọn, không xác thực người gửi query và không chứng minh query đã được cấp quyền. Kiểm tra quyền mỗi lần thực thi, quản lý ai được sửa/chia sẻ query, và đặt freshness theo độ biến động của dữ liệu nguồn. Cookbook nêu `cacheTTL`/caching directives như metadata tùy chọn; con số TTL vẫn phải theo contract và tính mới của dữ liệu.

Ví dụ replay của Cookbook trả `Cache-Control: public, max-age=3600` cùng `ETag`. Đây là policy cho response kết quả của lần `GET` đó; nó không phải thời hạn tồn tại của query resource. `public` cho phép shared cache lưu response trong phạm vi quy tắc HTTP, vì vậy chỉ dùng khi kết quả thực sự có thể dùng chung. Nếu query gắn với user, tenant, quyền truy cập hoặc dữ liệu riêng, hãy chọn policy phù hợp như `private` hoặc `no-store`, đồng thời bảo đảm cache key không trộn identity. ETag ở đây xác nhận representation kết quả, không thay thế kiểm tra quyền hay việc cấp ID cho query.

The Cookbook còn cho thấy owner có thể cho caller quyền share nhưng không cho list, edit hoặc remove query; chia sẻ query không tự biến kết quả thành public. Hãy cấp quyền chạy riêng với quyền sửa/chia sẻ, kiểm tra quyền mỗi lần thực thi và chọn cache policy theo representation mà caller được phép đọc. Recipe 7.15 cũng cảnh báo field tiến độ biến động trong header làm caching phức tạp; giữ `status`/`percentCompleted` trong representation và đặt freshness/revalidation phù hợp cho mỗi lần poll. Xem [phần quản lý stored query](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để biết vòng đời và action của query resource.

## 20. Đổi ngôn ngữ hoặc encoding tạo biến thể khác

Một request mới gửi `Accept-Language: en`. Vì response khai báo `Vary: Accept-Language`, cache không lấy body tiếng Việt làm body tiếng Anh. Origin chọn representation tiếng Anh và trả `Content-Language: en` cùng validator thích hợp.

Tương tự, client không chấp nhận gzip tạo biến thể khác với `Accept-Encoding: identity`. `Vary` giúp cache giữ đúng cặp request/response. Nếu server đổi representation theo một header nhưng quên khai báo header đó, cache có thể phát nhầm biến thể dù ETag của mỗi body đều chính xác.

## 21. Response có dữ liệu user cần một contract khác

Giả sử `/v1/me/settings` chứa email và lựa chọn riêng của tài khoản đang đăng nhập. Dù URL không đổi, body phụ thuộc vào identity và quyền trong request. Đừng đưa response đó vào shared cache dưới `public` chỉ để giảm tải.

Với dữ liệu nhạy cảm, server có thể trả `Cache-Control: private, no-store`. Nếu sản phẩm muốn cache riêng có điều kiện, cần xác định rõ rủi ro, dùng policy như `private, no-cache` để buộc revalidate trước khi dùng lại, và xác thực identity ở origin trong lần validation đó. `private` không bảo vệ một application cache bị key sai; `no-store` cũng không thay các biện pháp bảo mật khác.

## 22. ETag đúng không sửa được cache key thiếu identity

Không. ETag kiểm tra xem representation đã lưu có còn tương ứng với representation mà origin chọn hay không. Cache fresh có thể trả response trước khi hỏi origin, nên ETag thậm chí chưa được so sánh trong lần hit đó. Nếu tenant hoặc user không có trong key hay bị policy shared-cache chặn, cache có thể đưa response của người trước cho người sau.

Hãy đặt đúng ranh giới trước: response thật sự công khai thì chỉ đưa các chiều representation công khai vào key; response theo identity thì tránh shared cache hoặc dùng cơ chế cách ly identity được thiết kế rõ. Validator giải quyết phiên bản của bản sao, không xác thực người nhận và không cấp quyền.

## 23. Các lỗi thiết kế dễ bỏ sót

- Dùng `no-cache` với ý nghĩ response sẽ không được lưu; thực ra cache vẫn có thể lưu nhưng phải validation trước khi dùng.
- Đổi thành `no-store` nhưng vẫn để application cache tự lưu dữ liệu theo key thiếu tenant.
- Gửi `ETag` ổn định cho nhiều locale rồi nghĩ tag sẽ khiến CDN phân biệt locale; thiếu `Vary` thì cache key vẫn thiếu chiều đó.
- Trả 304 mà client/cache không có representation tương ứng để dùng lại.
- Gắn `Content-Encoding: gzip` lên body chưa nén hoặc trả `Content-Type` không đúng định dạng body.
- Cache response chứa dữ liệu user vì endpoint dùng GET, mà chưa kiểm tra Authorization, cookie và shared-cache policy.
- Đặt TTL dài cho dữ liệu nhạy cảm với độ trễ mà chưa nói được tác hại của một bản stale.

## 24. Một lượt kiểm tra trước khi bật cache

Trước khi phát hành policy cho endpoint, hãy đi lần lượt qua các câu hỏi sau:

1. Response đại diện cho trạng thái nào và có cá nhân hóa theo identity không?
2. Cache nằm ở trình duyệt, CDN/proxy hay trong ứng dụng?
3. URI và mọi header làm thay đổi representation đã có trong key/`Vary` chưa?
4. Ai được phép lưu và ai được phép dùng lại response này?
5. Freshness bao lâu là chấp nhận được; khi stale sẽ revalidate hay phải gọi origin?
6. ETag hoặc Last-Modified đang xác thực đúng representation nào?
7. `200` gửi body mới và `304` dùng lại body cũ có được xử lý đúng không?
8. Khi dữ liệu đổi, response liên quan nào phải hết hạn hoặc bị purge?

Nếu không trả lời được câu 3 hoặc 4, đừng bật shared cache cho response đó. Bài W146 trong lộ trình sẽ đi sâu vào key và vòng đời cache ở tầng hệ thống.

## 25. Cache file representation theo phiên bản và biến thể được chọn

File thường lớn nhưng ít đổi hơn metadata giao dịch. Vì vậy, việc tách endpoint đọc file cho phép client giữ bản đã tải và chỉ hỏi server xem representation còn hiện hành không. `ETag` phải nhận diện phiên bản representation thực sự được trả; sau đó `If-None-Match` có thể nhận `304 Not Modified` để client dùng lại byte trong cache thay vì tải lại.

Range download cũng cần gắn với đúng phiên bản. Client gửi `Range` cùng `If-Range` chứa validator của bản đã có. Nếu còn khớp, server có thể trả `206` cho đoạn thiếu; nếu không, client cần nhận bản đầy đủ mới. Không ghép các phần từ hai ETag khác nhau. Đây là conditional transfer, còn policy cache vẫn do `Cache-Control`, quyền riêng tư của dữ liệu và cách dùng quyết định.

Biến thể theo kích thước hoặc định dạng cũng là representation khác. Nếu cùng URI chọn PNG hay WebP theo `Accept`, cache trung gian cần biết `Accept` ảnh hưởng response, thường qua `Vary: Accept`, hoặc API dùng URI rõ ràng cho từng biến thể. Nếu width/height nằm trong query, chúng đã tạo URI khác nhưng API vẫn cần giới hạn các kích thước để tránh vô số biến thể và cache phân mảnh. Khi response chứa thông tin riêng tư, không áp dụng policy shared-cache chỉ vì byte file ít thay đổi.

Nếu embed Base64 trong mỗi JSON response, cache của JSON và file bị buộc vào cùng một vòng đời: thay bất kỳ field nào của hồ sơ cũng có thể khiến client nhận lại byte file lặp lại. Tách resource cho phép cập nhật metadata thường xuyên mà giữ cache file riêng cho tới khi nội dung hoặc biến thể đổi.

### Tự kiểm tra: cùng URI, hai định dạng

`GET /avatars/amy` trả WebP khi `Accept: image/webp` và PNG khi `Accept: image/png`. Một shared cache chỉ dùng URI làm cache key có thể trả nhầm representation không?

**Lời giải.** Có. Cùng URI có nhiều representation nhưng key chỉ chứa URI; cache có thể trả WebP cho client chỉ chấp nhận PNG. Hãy dùng URI riêng theo format hoặc cấu hình cache tôn trọng `Vary: Accept` và kiểm tra policy cho response có xác thực. Với kích thước lấy từ query, URI thường đã tách biến thể, nhưng vẫn cần giới hạn input và xác định cách chuẩn hóa giá trị.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.3.3–14.4.2, physical PDF pp.378–382; [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) và [RFC 9110 §§12.5, 13.1.2–13.2, 14.2–14.4](https://www.rfc-editor.org/rfc/rfc9110.html).

## 26. Provider và consumer cùng quyết định cách dùng cache

Một cache có thể nằm ngay trong process của provider, trên reverse proxy hoặc CDN, hay trên thiết bị của consumer. Cache càng gần người đọc thì thường càng giảm latency và số lần gọi dịch vụ từ xa. Đổi lại, mỗi tầng có thể giữ một bản dữ liệu cũ theo một chính sách khác nhau. Vì vậy, provider cần công bố response được giữ ở đâu và bao lâu; consumer phải đọc metadata đó thay vì mặc định mọi response đều có thể lưu hoặc mọi lần đọc đều lấy dữ liệu mới.

Với danh sách tra cứu ít đổi, provider có thể trả `Cache-Control: max-age=600`; cache được phép dùng response khi nó còn fresh trong thời hạn đó. Không cần thêm `public` chỉ để một response GET vốn đã cacheable được lưu. Nếu response phụ thuộc người dùng, tenant hoặc quyền, hãy chọn `private` hoặc `no-store` theo việc có cho phép cache riêng lưu bản sao hay không. Không dùng một policy chung cho danh mục công khai, hồ sơ cá nhân và trạng thái giao dịch.

Với một resource có thể đổi trong khi client còn giữ bản cũ, provider có thể gắn `ETag` và chọn policy yêu cầu revalidation. Chẳng hạn, `Cache-Control: private, no-cache` cho phép cache riêng giữ response nhưng buộc nó hỏi lại trước khi dùng; nếu representation chưa đổi, origin có thể trả `304` để cache dùng lại body. `must-revalidate` có ý nghĩa mạnh hơn sau khi response stale: cache không được phục vụ bản đó nếu chưa validation thành công. RFC 9111 khuyến nghị dùng nó khi không validation có thể làm ứng dụng hoạt động sai, nên đừng thêm theo thói quen.

Hãy phân biệt hai cách dùng cùng một validator. Cache thường gửi `If-None-Match` khi muốn biết body đã lưu còn dùng được không; với một lần ghi như PUT hoặc DELETE, client có thể gửi `If-Match` để yêu cầu server chỉ sửa khi resource vẫn mang version mà client đã đọc. Nếu version đã đổi, server không áp dụng ghi và thường trả `412 Precondition Failed`. Đây là bảo vệ trước lost update; nó không tự gộp hai lần sửa. Chi tiết nằm trong bài [Idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/).

Client cũng có thể gửi request directive. `max-age=600` nói rằng client ưu tiên response có tuổi không quá 600 giây; `min-fresh=300` yêu cầu cache còn ít nhất 300 giây freshness. Đây là preference mà cache có thể hỗ trợ, không phải lệnh bảo đảm origin vừa được gọi. `no-cache` yêu cầu validation trước khi reuse, nhưng validation thành công vẫn có thể là `304` chứ không nhất thiết tải một body mới. `max-stale` biểu thị rằng client chấp nhận một response stale; một directive nghiêm hơn ở response vẫn có thể ngăn điều đó.

Các extension `stale-while-revalidate` và `stale-if-error` đổi trade-off theo hai cách: cách thứ nhất có thể trả bản stale trong một cửa sổ ngắn trong lúc validation chạy nền; cách thứ hai có thể giữ bản stale khi gặp lỗi server trong giới hạn tuổi đã nêu. Chúng giúp giảm latency hoặc giữ khả năng đọc khi dependency tạm lỗi, nhưng đồng nghĩa client chấp nhận dữ liệu cũ. Cache phải hiểu extension và áp dụng giới hạn của nó. Nếu muốn dùng stale khi lỗi, đừng đồng thời đặt một policy `must-revalidate` mà chưa xác minh cách cache mục tiêu diễn giải hai chỉ thị; chọn kết quả mong muốn rõ ràng rồi kiểm tra trên đúng CDN/proxy/browser đang triển khai.

Một API tổng hợp có thể cần policy khác nhau cho từng nguồn. Ví dụ, trang customer-order có thể yêu cầu bản customer được revalidate vì địa chỉ vừa đổi cần có hiệu lực sớm, trong khi danh sách orders chấp nhận dữ liệu cũ hơn để giảm tải. Cách đó là một thỏa hiệp theo nghiệp vụ, không tạo ra snapshot giao dịch chung giữa hai dịch vụ. Nếu response ghép các nguồn ở những thời điểm khác nhau, hãy tránh mô tả nó như một trạng thái đồng thời chính xác; khi nghiệp vụ cần nhất quán theo cùng một thời điểm, cần thêm cơ chế snapshot/version riêng. Response của service trung gian cũng không nên tuyên bố freshness dài hơn dữ liệu upstream mà nó đang dựa vào.

Cache response ổn định ở client có thể hoạt động như một bản sao cục bộ có độ trung thực thấp: đọc lại nhanh và giảm số lần tải, nhưng không thay thế nguồn sự thật, không tự đồng bộ mọi thay đổi và không phù hợp với mọi quyết định. Chọn TTL theo tốc độ thay đổi và tác hại của việc đọc dữ liệu cũ; dùng validator nếu cần kiểm tra mà không tải lại toàn body. Với file có URL chứa version hoặc hash nội dung, `immutable` có thể cho biết representation sẽ không đổi trong thời hạn freshness; khi response đã stale, cache vẫn phải revalidate như bình thường.

## 27. Nguồn đọc và ranh giới của bài

- *The Design of Web APIs, Second Edition*, Chapter 9 §9.10.3, PDF pp.268–269, and Exercise 9.2, PDF p.271: using shared representation-format conventions and avoiding redundant format selectors.

- **Designing Web APIs**, Ch.6 “Scaling APIs”, PDF vật lý pp.101–103 (trang in 87–89): cache ứng dụng, edge cache và ví dụ Slack Flannel, gồm khó khăn của cách tải toàn workspace cùng kết quả giảm dữ liệu khởi động 7 lần/44 lần trong hai nhóm được sách nêu; pp.128–130: cache cục bộ và hành vi SDK. Các phần pagination, rate limit, bulk và scaling khác đã được route đến những bài chuyên biệt.
- **RESTful Web API Patterns and Practices Cookbook**, Ch.6, §6.9, PDF pp.309–316: cache directives; phần thân đã được đọc trong W073 và các locator cache được rà lại cho bài này.
- **RESTful Web API Patterns and Practices Cookbook**, Ch.5, §5.6, PDF pp.210–214: chọn representation theo content negotiation.
- **RESTful Web API Patterns and Practices Cookbook**, Ch.5, Recipe 5.3, PDF pp.195–199: request <code>Accept</code>, chọn representation theo preference và ví dụ CSV; bản in ví dụ CSV có <code>Content-Type</code> không khớp body.
- **RESTful Web API Patterns and Practices Cookbook**, Ch.5, Recipe 5.5, PDF pp.205–210: cách service công bố response preference mà client hỗ trợ và ý nghĩa của `OPTIONS`.
- [RFC 9205 — Building Protocols with HTTP](https://www.rfc-editor.org/rfc/rfc9205.html), §4.5.2: giới hạn của `OPTIONS` và lựa chọn metadata resource riêng có thể liên kết.
- **RESTful Web API Patterns and Practices Cookbook**, Ch.7, §7.14, PDF pp.400, 402 (R0395): metadata cache và `Cache-Control`/`ETag` cho response replay; pp.403–404 (R0403): query sharing/owner permission; p410 (R0403): field tiến độ động làm cache phức tạp.
- **The Design of Web APIs, Second Edition**, Ch.13 §§13.1–13.5, PDF pp.340–352: hiệu năng API, policy caching theo dữ liệu/ngữ cảnh, cache directives, conditional reads và giảm response volume.
- *The Design of Web APIs, Second Edition*, Ch.13 §§13.1.3, 13.2.1 và 13.3, PDF pp.343–347: ví dụ cache/conditional read trong ứng dụng mobile, ước lượng nén body văn bản và trace giảm số lượt gọi cho màn hình ngân hàng. Mức “tới 75%” là ví dụ của sách, không phải bảo đảm.
- *The Design of Web APIs, Second Edition*, Ch.13 §§13.4.1–13.4.5, PDF pp.349–352: cache sai lệch có thể ảnh hưởng quyết định tài chính; đặt policy theo độ bền, biến động, cách dùng và thời điểm dữ liệu; công bố directives; dùng ETag/conditional read và document hành vi cache trong OpenAPI.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.364, and Exercise 13.2, PDF p.366: chọn freshness cho kết quả tìm kiếm có sách mới theo lịch tháng và availability thay đổi bất cứ lúc nào. Các phương án revalidate hoặc tách representation là lời giải thiết kế cho điều kiện bài tập, không phải TTL phổ quát.
- Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.246–248: cache phía client/proxy/server; `Cache-Control`, `Expires`, ETag và conditional GET với `If-None-Match`/`304 Not Modified`; write-behind và lựa chọn stale response khi dependency lỗi. Đây là phần giới thiệu, còn quy tắc HTTP chuẩn được đối chiếu theo RFC bên dưới.
- [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html), §§2, 3.2, 3.5, 4.1–4.4, 5.2.2, 7.1, 7.3.
- [RFC 5861 — HTTP Cache-Control Extensions for Stale Content](https://www.rfc-editor.org/rfc/rfc5861.html), §§3–4: bounded stale-while-revalidate and stale-if-error behavior; cache support and the accepted stale window matter.
- [RFC 8246 — HTTP Immutable Responses](https://www.rfc-editor.org/rfc/rfc8246.html), §2: `immutable` applies during freshness; stale responses are revalidated normally.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§8.3–8.4, 9.3.7, 10.2.1, 12.5.1–12.5.4, 13.1.2–13.1.3, 13.2, 15.4.5: `OPTIONS` scope/cacheability, negotiation fields, and charset deprecation.
- *The Design of Web APIs, Second Edition*, Ch.9 §§9.7.1–9.7.3, PDF pp.258–260, và §9.8.2 p.262: thương lượng format response, format request/response độc lập, locale, điều chỉnh giá trị trả về và status cho format không hỗ trợ.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§12.1–12.5, 15.4.1, 15.5.7, 15.5.16: proactive/reactive negotiation, `300`, `406` và `415`.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html), §§2–3: preference là hành vi tùy chọn và `Preference-Applied` báo preference đã được dùng.
- [Go 1.27.4 `net/http`](https://pkg.go.dev/net/http@go1.27.4), checked 27/11/2026: request/response API; không phải một HTTP cache implementation tổng quát.

Các trang PDF được ghi theo số trang vật lý của file. Đọc các trang được giao không có nghĩa là đã đọc hết ba cuốn sách hoặc toàn bộ chuẩn HTTP.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.539 and 545 (printed pp.501 and 507), Exercises 9.2 and 13.2: chọn một quy ước rõ ràng để consumer yêu cầu format, rồi đặt freshness theo nhịp thay đổi khác nhau của dữ liệu trong cùng kết quả.

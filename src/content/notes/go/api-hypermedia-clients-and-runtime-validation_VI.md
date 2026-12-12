---
title: "Client hypermedia và kiểm tra runtime"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "validation"]
description: "Theo dõi cách một client tìm action, đọc đúng biểu diễn, kiểm tra dữ liệu và tự bảo vệ khi phản hồi hoặc trạng thái thay đổi."
updated: 2026-11-21
translationKey: "go/api-hypermedia-clients-and-runtime-validation"
---

Ở bài [Hypermedia, vocabulary và các thao tác được công bố](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/), ta đã thấy server có thể gửi các liên kết và action trong biểu diễn của tài nguyên. Bài này đi vào phía client: chương trình tìm những điều khiển đó ra sao, quyết định có thể xử lý chúng không, kiểm tra dữ liệu thế nào và làm gì khi phản hồi đã cũ.

Ta sẽ theo một client quản lý đơn hàng. Mục tiêu của client là hủy một đơn đang chờ thanh toán. Client phải hiểu HTTP, định dạng phản hồi và vocabulary của đơn hàng. Nó cũng phải tự bảo vệ trước dữ liệu sai hoặc không mong đợi. Việc tìm được action chỉ giúp client biết cách thử thao tác; server vẫn phải xác thực và quyết định thao tác có được phép ở thời điểm nhận request hay không.

## 1. Client cần hiểu cả mục tiêu lẫn cách trao đổi

Một client không trở nên “tổng quát” chỉ vì nó đọc được JSON. Nó cần biết mục tiêu của ứng dụng — chẳng hạn hủy một đơn — và cần biết cách trao đổi với server: chọn biểu diễn, phân tích response, tìm action, tạo request và diễn giải kết quả.

Có thể tách trách nhiệm thành hai lớp:

- **Lớp giao thức và định dạng** biết gửi HTTP, đọc status/header, phân tích media type đã hỗ trợ và tìm các cấu trúc link/action theo định dạng đó.
- **Lớp ứng dụng** biết “hủy đơn” có nghĩa gì, action nào trong vocabulary biểu thị thao tác đó, người dùng đang yêu cầu mục tiêu nào và dữ liệu nào client được phép gửi.

Tách hai lớp giúp tái sử dụng parser và HTTP transport mà không giả vờ rằng một client máy có thể hiểu mọi domain. Parser có thể hiển thị một action lạ cho người vận hành; ứng dụng không nên tự thực thi action đó nếu chưa biết nghĩa, chính sách và đích gửi.

## 2. Giảm URL hard-code theo từng mức

Nếu mọi URL đều nằm rải rác trong code, một thay đổi đường dẫn buộc ta tìm và cập nhật nhiều nơi. Có vài cách giảm sự phụ thuộc ấy, mỗi cách giữ lại một loại công việc:

| Cách làm | Điều client cần biết | Chi phí còn lại |
| --- | --- | --- |
| Đặt URL trong biến có tên | Các URL vẫn cố định, nhưng tập trung tại một chỗ | Khi dịch vụ đổi, phải phát hành hoặc cấu hình lại client |
| Đưa URL sang cấu hình | Code không mang địa chỉ triển khai | Cấu hình phải được phân phối, bảo vệ và đồng bộ với server |
| Dùng một điểm vào ổn định | Client biết URL bắt đầu và khám phá các target tiếp theo | Client vẫn phải hiểu media type và relation/action |
| Đọc link từ response hiện tại | Target được gửi cùng ngữ cảnh và trạng thái hiện tại | Client phải xử lý dữ liệu động và kiểm tra target có đáng tin không |

Đặt URL vào biến có tên giúp tránh rải địa chỉ như `.../list`, `.../filter`, `.../read` hay `.../update` khắp code. Nó chỉ gom chỗ cần sửa: nếu server đổi host hoặc route, client vẫn phải nhận cấu hình mới hoặc phát hành lại. File cấu hình tách địa chỉ triển khai khỏi mã nguồn, nhưng chính file đó cũng phải được phân phối và cập nhật. Tùy nền tảng, đổi config vẫn có thể cần khởi động lại hoặc triển khai client.

Nếu server hỗ trợ hypermedia, client thường chỉ cần biết URL bắt đầu; nó có thể lần theo relation như `list` để lấy target mới từ response thay vì tự giữ mọi đường dẫn. Khi server chưa thể công bố link, một file cấu hình do service cung cấp là phương án trung gian. Các URL có biến như `/orders/{id}` cần được dựng bằng URI Template theo cú pháp đã thống nhất; không nối chuỗi thủ công hoặc tự đoán quy tắc encode. Hãy chọn thư viện hiểu đúng template và kiểm tra đích trước khi gọi.

Điểm vào ổn định hữu ích khi server công bố link tiếp theo trong response. Nó không phải điều kiện để mọi API dùng hypermedia; client có thể nhận URL tài nguyên từ một cấu hình hay luồng nghiệp vụ khác.

Một API có thể công bố URI template khi target cần biến đầu vào. Nếu hai phía dùng template, hãy thống nhất cú pháp và cách mở rộng theo [RFC 6570, URI Template](https://www.rfc-editor.org/rfc/rfc6570.html). Đừng tự thay chuỗi vào URL rồi giả định việc mã hóa query/path sẽ đúng. Giá trị do người dùng hoặc response cung cấp cũng cần được mã hóa theo vị trí và kiểm tra chính sách đích đến trước khi gửi request.

Một config tĩnh cũng có thể tụt lại phía sau khi team service đổi URL. Cần có kênh thông báo và kế hoạch cập nhật; client-side monitoring có thể giúp phát hiện thay đổi sớm hơn nhưng thêm công vận hành và không ngăn URL đổi bất ngờ. Nếu phải lưu danh sách URL trong code, hãy coi đó là một fallback có chủ ý và gom vào cấu hình tập trung, thay vì để từng chỗ gọi tự tạo đường dẫn.

## 3. SDK nên làm HTTP dễ dùng nhưng không giấu hệ quả

SDK giúp gọi API bằng kiểu dữ liệu và hàm quen thuộc. Nhưng một method tiện lợi có thể che khuất điều quan trọng: nó gọi bao nhiêu request, có gọi song song không, tự retry không, theo redirect nào, gửi header nào và trả response ra sao.

Vì thế, client không nhất thiết phải chọn “SDK hoặc HTTP thuần”. Có thể dùng SDK cho các operation phổ biến và gọi HTTP trực tiếp khi cần một khả năng mới hoặc một luồng chưa có trong SDK. Một HTTP helper dùng chung nên làm request/response dễ xử lý nhưng vẫn để người gọi thấy URL, method, header, query, body, status và số request thực sự được gửi. Nếu một helper đổi từ một request thành nhiều request, chạy song song hoặc tự retry, hành vi đó phải được thể hiện rõ trong cách gọi và kết quả.

Đây cũng là vòng phản hồi giữa client và service: provider có thể quan sát những operation và chuỗi request client thường dùng để nhận ra một workflow đang khó làm. Log truy cập có thể giúp ưu tiên cải tiến và phát hành action an toàn hơn, nhưng cần quản lý dữ liệu nhạy cảm và không thay thế trao đổi với consumer. Client vẫn phải hiểu HTTP đủ để chẩn đoán khi SDK không theo kịp contract.

Một ranh giới tốt cho client giữ được hai điều: phần lớn code gọi API có thể dùng hàm tiện lợi; khi cần chẩn đoán hoặc làm thao tác SDK chưa hỗ trợ, người viết vẫn có thể nhìn thấy request/response HTTP và bổ sung logic có chủ đích. Gọi thẳng HTTP không tự động an toàn hơn: caller vẫn phải đặt deadline, quản lý xác thực, đọc status, giới hạn dữ liệu và đóng response body.

Với Go, <code>net/http</code> không coi response status ngoài 2xx là lỗi transport. <code>Client.Do</code> có thể trả <code>resp</code> với <code>err == nil</code> cho response như <code>404</code> hoặc <code>409</code>; chương trình phải kiểm tra status theo hợp đồng API. Khi nhận được response, caller cần đóng <code>resp.Body</code> sau khi dùng xong. Request context giúp giới hạn vòng đời request và việc đọc response. Đây là trách nhiệm của HTTP client; bài này chỉ dùng các điểm đó để giải thích luồng runtime. Xem [tài liệu package net/http của Go](https://pkg.go.dev/net/http).

### Client bền hơn khi bám vào message thay vì từng thao tác nghiệp vụ

Một client hướng theo domain có thể có các hàm riêng như `refreshList`, `searchList`, `addToList` và `removeItem`. Cách này dễ đọc khi mỗi thao tác ổn định. Nhưng khi server thêm field `dueDate`, đổi method từ `POST` sang `PUT` hoặc công bố một action mới, code client phải được sửa theo. Đây là một liên kết trực tiếp giữa phiên bản client và danh sách operation của service.

Một client hướng theo message tổ chức code quanh việc gửi request, đọc message phản hồi, hiển thị dữ liệu và các control mà message mô tả. Thay vì viết riêng logic cho từng action, renderer có thể đọc form, field và link do server gửi rồi dựng giao diện từ chúng. Cách này cho phép client thích ứng với một action mới mà không sửa code nếu media type cung cấp đủ cấu trúc và renderer đã biết cách trình bày các kiểu control đó.

| Client hướng theo từng operation | Client hướng theo message |
| --- | --- |
| Code biết các hành động như thêm, xóa, tìm kiếm | Code xử lý request, response và các control được biểu diễn |
| Action mới thường cần thay đổi và phát hành client | Action có thể xuất hiện từ response mà không thêm một hàm domain riêng |
| Hợp khi nghiệp vụ đặc thù và trải nghiệm cần kiểm soát chặt | Hợp khi nhiều service chia sẻ vocabulary và định dạng có cấu trúc |

“Không cần viết code mới” có điều kiện: client vẫn phải hiểu media type, vocabulary và loại control; renderer không thể đoán ý nghĩa của một action lạ. Nếu response chỉ là JSON/XML không có cấu trúc và vocabulary đủ rõ, client khó biết field nào là dữ liệu, field nào là hành động. HTML có thể giữ cách tương tác ổn định qua nhiều lần thay phần cài đặt trình duyệt; ở API máy-với-máy, các định dạng có cấu trúc như HAL, SIREN hoặc Collection+JSON có thể cung cấp lớp giao tiếp tương tự nếu hai phía thống nhất cách dùng.

## 4. Chọn parser theo biểu diễn server thực sự trả

Client có thể gửi <code>Accept</code> để nêu các media type nó hiểu. Server lựa chọn response và gửi <code>Content-Type</code> cho biểu diễn thực tế. Parser phải dựa trên header response, không chỉ dựa vào điều client mong đợi.

<code>Accept</code> là một sở thích thương lượng nội dung, không phải bảo đảm server sẽ trả đúng một loại duy nhất. Theo [RFC 9110 §12.5.1 và §15.5.7](https://www.rfc-editor.org/rfc/rfc9110.html), nếu không có biểu diễn phù hợp với <code>Accept</code>, server có thể trả <code>406 Not Acceptable</code>; server cũng được phép bỏ qua một số trường thương lượng và vẫn trả biểu diễn mặc định. Vì thế client cần biết mình có thể xử lý những gì và cách báo lỗi khi nhận định dạng ngoài tập hỗ trợ.

Khi đọc <code>Content-Type</code>, hãy parse media type cùng parameter thay vì so sánh nguyên chuỗi. Ví dụ, <code>application/example+json; charset=utf-8</code> có parameter mà client có thể cần bỏ qua hoặc xử lý theo quy tắc media type. Tên type/subtype không phân biệt chữ hoa chữ thường; ý nghĩa parameter phụ thuộc định nghĩa của media type.

| Kết quả | Client nên làm gì |
| --- | --- |
| Media type đã hỗ trợ | Chọn parser tương ứng, rồi kiểm tra cấu trúc cần dùng |
| Media type hỗ trợ nhưng có parameter mới | Xử lý theo quy tắc đã biết; đừng âm thầm đổi parser chỉ vì chuỗi khác |
| Media type chưa hỗ trợ | Dừng phần xử lý domain, ghi nhận lỗi tương thích và giữ giới hạn khi hiển thị dữ liệu |
| Server trả response lỗi | Diễn giải status và error representation theo hợp đồng; không parse như response thành công chỉ vì body là JSON |

### Một client có thể chọn parser theo media type ở runtime

Khi client gọi nhiều service, chúng có thể trả các representation khác nhau. Client gửi <code>Accept</code> để nêu những định dạng nó hiểu; khi response đến, nó kiểm tra <code>Content-Type</code> rồi chuyển body đến parser tương ứng. Chẳng hạn, một ứng dụng có thể đăng ký parser riêng cho Collection+JSON, SIREN và HAL. Đây là ý tưởng “media type first”: chọn cách đọc theo định dạng được khai báo, không coi mọi payload JSON là cùng một cấu trúc.

Sau khi parse, client có thể chuyển representation wire thành model nội bộ qua một **Message Translator**. Mỗi translator biết grammar của một định dạng; phần xử lý tiếp theo làm việc với một model ổn định hơn. Nếu đích là HTML để hiển thị, một translator tổng quát có thể dùng lại giữa nhiều domain. Nếu client cần dựng model nghiệp vụ sâu hơn, nó cần vocabulary/profile hoặc schema làm metadata bổ sung.

Nếu nhận media type không hỗ trợ, dừng phần xử lý domain và báo lỗi phù hợp với loại client: giao diện người dùng có thể hiện thông báo; client máy-với-máy có thể trả lỗi cho caller hoặc ghi log có giới hạn. Đừng gửi body chưa kiểm tra thẳng vào HTML hay log nguyên payload. Khi service chỉ trả JSON/XML không có cấu trúc, profile hoặc schema đáng tin cậy, adapter tự suy đoán ý nghĩa field từ tài liệu dành cho người đọc sẽ mong manh: đổi nhỏ trong tài liệu hay payload có thể làm hỏng translator.

## 5. Parser dùng chung không phải client nghiệp vụ dùng chung

Một parser cho SIREN, HAL hay HTML có thể tách phần tử theo grammar của media type. Một translator có thể đổi chúng sang một cấu trúc nội bộ phục vụ hiển thị. Nhờ vậy, nhiều ứng dụng có thể dùng chung phần đọc định dạng.

Nhưng parser không thể tự biết rằng action <code>cancel-order</code> là thao tác nào, có cần lý do hay không và có hợp với mục tiêu đang chạy không. Client nghiệp vụ phải nhận ra vocabulary mà nó hiểu rồi mới quyết định hành động. Các control lạ có thể được bỏ qua, ghi nhận hoặc hiển thị an toàn; không nên chạy URL, method hay nội dung tùy ý mà client nhận được.

Điều này cũng giới hạn kỳ vọng “server thêm action là client tự dùng được”. Một renderer chung có thể hiển thị nút mới nếu định dạng cung cấp đủ nhãn và field. Nhưng chương trình tự động chỉ nên thực thi các action có ngữ nghĩa và chính sách mà nó đã hiểu. Khả năng phân tích một cấu trúc không đồng nghĩa với khả năng thực hiện an toàn mọi mục tiêu nghiệp vụ.

## 6. Profile giúp client nhận ra vocabulary đã chia sẻ

Profile là metadata ngữ nghĩa bổ sung cho một biểu diễn: nó cho biết những quy ước hoặc vocabulary nào được dùng. Quan hệ <code>profile</code> trong [RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html) nhận diện một profile mà biểu diễn tuân theo; profile không thay thế media type nền và không tự định nghĩa toàn bộ operation của API.

Client thường đã được lập trình để hiểu một số profile nhất định. Khi response quảng bá một profile đã biết, client có thể dùng các tên domain tương ứng để tìm property, relation hoặc action. Nếu profile lạ xuất hiện, client vẫn có thể xử lý phần media type nền mà nó hiểu, nhưng không nên đoán nghĩa của các trường riêng trong profile đó.

Ví dụ trong sách dùng các header <code>Accept-Profile</code> và <code>Content-Profile</code> cho thương lượng. RFC 6906 định nghĩa link relation <code>profile</code>, không định nghĩa cặp header này. Một [Internet-Draft IETF năm 2021](https://datatracker.ietf.org/doc/html/draft-svensson-profiled-representations-00) từng đề xuất <code>Accept-Profile</code> nhưng bản đó đã hết hạn; draft mô tả response bằng link <code>rel="profile"</code>. Vì vậy, hãy coi các header này là hợp đồng riêng trừ khi một đặc tả đang được áp dụng nêu rõ khác. Contract phải nói cách chọn nhiều profile, profile thực tế trong response, trường hợp không hỗ trợ và fallback; nếu representation thay đổi theo header request, cache cần nhận được <code>Vary</code> tương ứng. Profile URI thường là identifier; RFC 6906 khuyến nghị client không tự động tải mọi URI ấy như một link thông thường.

Trong pattern của sách, client gửi <code>Accept-Profile</code> với profile mong muốn; service phản hồi <code>Content-Profile</code> để nói representation được tạo theo vocabulary nào. Nếu profile không được hỗ trợ, service có thể trả <code>406 Not Acceptable</code> kèm các link <code>rel="profile"</code> liệt kê profile phù hợp — trong body hoặc HTTP <code>Link</code> header — để client chọn lại. Đây là hành vi phải được hai phía thỏa thuận; HTTP không bắt buộc mọi response 406 phải kèm danh sách lựa chọn. Nếu response quảng bá nhiều profile, client tìm identifier nó hiểu rồi mới dùng các tên domain đó.

Profile không nhất thiết cần version URI cho mọi thay đổi nhỏ. Nên giữ các bổ sung tương thích trong cùng vocabulary khi client cũ vẫn làm đúng; nếu thay đổi phá hợp đồng, có thể công bố identifier mới và duy trì profile cũ trong thời gian chuyển đổi. Cần so sánh identifier profile thực sự dùng trong response với tập profile client hỗ trợ, thay vì suy ra compatibility chỉ từ một chuỗi version.

Profile, schema và OpenAPI giải quyết các câu hỏi khác nhau:

| Mô tả | Câu hỏi chính |
| --- | --- |
| Media type | Response có grammar nào và parser đọc nó ra sao? |
| Profile/vocabulary | Các tên domain trong biểu diễn mang ý nghĩa nào? |
| JSON Schema | Dữ liệu có cấu trúc/ràng buộc nào theo một dialect đã chọn? |
| OpenAPI | API công bố operation, parameter, request, response và yêu cầu bảo mật nào? |

Chúng có thể dùng cùng nhau. Profile không thay schema; schema không tự giải thích luồng nghiệp vụ; OpenAPI không mặc nhiên biến một response thành danh sách action thay đổi theo trạng thái runtime. Xem [hợp đồng OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/).

### Tài liệu profile là từ điển chung giữa client và service

Một profile có ích khi nó giúp hai phía gọi cùng một ý nghĩa bằng cùng một tên, dù mỗi service có cách cài đặt riêng. Trong ví dụ ToDo của sách, tài liệu profile mô tả mục đích ứng dụng, dữ liệu `id` và `body`, các khái niệm `home`/`list`, cùng những action như `goHome`, `goList`, `doAdd` và `doRemove`. Profile còn nối action với dữ liệu đầu vào cần thiết: thêm một mục cần nội dung; xóa một mục cần định danh của nó. Sách minh họa action theo các nhóm `safe`, `unsafe` và `idempotent`; client cần hiểu cách profile và media type đang dùng định nghĩa các nhãn này, không tự xem chúng là quy tắc HTTP mới.

Service và client có thể công bố hoặc dùng cùng tài liệu vocabulary, chẳng hạn một profile viết theo ALPS. Khi client được cấu hình URL bắt đầu, profile và media type, nó có thể đọc các affordance trong response rồi gửi request theo tên action/relation mà hai bên đã thống nhất. Profile giúp client hiểu *tên và ý nghĩa*; cấu trúc link/form runtime vẫn cho biết target và dữ liệu cụ thể của lần tương tác đó.

Tách profile vocabulary khỏi tài liệu mô tả riêng một service giúp client bớt phụ thuộc vào chi tiết triển khai của service. Nếu service chưa có vocabulary ổn định, nhóm tích hợp có thể tạo một profile dựa trên tài liệu API hiện có, đặt quyền sở hữu và phiên bản cho nó, rồi chia sẻ cùng code client. Đây vẫn là một hợp đồng tĩnh cần cập nhật khi vocabulary đổi; OpenAPI có thể là nguồn mô tả operation hữu ích, nhưng profile và OpenAPI trả lời hai câu hỏi khác nhau. Lợi ích lớn nhất xuất hiện khi service trả hypermedia khớp với profile. Nếu không, client có thể dùng vocabulary như thể nó đang nhận control runtime, nhưng phải tự nối các tên đó với cấu hình/adapter tĩnh.

Bước sang Recipe 4.5, sách đặt câu hỏi tiếp theo: nếu client chỉ chấp nhận một số profile đã biết, làm sao xác nhận ngay lúc chạy rằng service đang hỗ trợ vocabulary cần thiết? Phần cơ chế thương lượng nằm ở trang kế tiếp và được ghi ở lượt đọc sau.

## 7. Tách định danh của tài nguyên khỏi định danh bên trong response

Trong một response, các tên nhìn giống nhau có thể có phạm vi khác nhau. Sách chia định danh trong document thành bốn nhóm, rồi tách riêng địa chỉ của target:

| Nhãn trong mô hình sách | Phạm vi | Ví dụ vai trò |
| --- | --- | --- |
| <code>ID</code> | Duy nhất trong một document | Chọn một phần tử trong danh sách hiện tại |
| <code>NAME</code> | Duy nhất theo quy ước ứng dụng | Tìm một form hoặc phần tử đã đặt tên |
| <code>REL</code> | Tên relation dùng chung | Nhận ra quan hệ như <code>self</code> hoặc <code>next</code> |
| <code>TAG</code> | Nhãn phân loại theo giải pháp | Lọc phần tử theo class hoặc tag |
| <code>href</code> | URI của target | Truy cập tài nguyên được liên kết |

Đừng buộc <code>id</code> nội bộ phải trùng URL công khai. URL có thể đổi khi chuyển host, thêm proxy hoặc đổi cách định tuyến; identifier nghiệp vụ vẫn có thể giữ nguyên. Cũng đừng dùng mọi chuỗi để thay thế cho nhau: relation mô tả quan hệ của link, còn tên action là capability theo vocabulary ứng dụng.

Các nhãn ID/NAME/REL/TAG là mô hình phân loại của sách, không phải yêu cầu để mọi media type phải có đủ năm trường. Mỗi định dạng quy định cấu trúc và phạm vi của chính nó; client phải theo đặc tả định dạng thật mà nó nhận.

Ví dụ ở sách theo dõi một client cập nhật người dùng từ một URL gốc. Client tìm form `nickSearch` trong response, gửi truy vấn `mingles`, đọc dữ liệu người dùng rồi tìm form `userUpdate` để đổi email; sau đó nó có thể theo `emailSearch` để kiểm tra kết quả. Trong script, client cần biết các tên form/action và dữ liệu cần gửi, nhưng chỉ cần cấu hình URL bắt đầu; các URL của thao tác tiếp theo được server đưa trong response. Cách này giảm route hard-code và tách logic nghiệp vụ khỏi việc một representation dùng HTML, MASH hay SIREN.

Bản ghi ví dụ mang các metadata khác nhau: `id` định danh duy nhất trong document; `href` là URI hệ thống để truy cập; `name` là tên theo vocabulary ứng dụng; `rel` là quan hệ được chia sẻ; `tags` là nhãn lọc riêng của giải pháp. Giá trị `id` của bản ghi và URL `href` của nó không cần giống nhau. Tách chúng giúp đổi host, thêm proxy hoặc di chuyển service mà không phải đổi identifier nội bộ của client.

## 8. Các định dạng công bố được những kiểu điều khiển khác nhau

Sách dùng mô hình chín “H-Factors” để so sánh khả năng biểu diễn. Đây là khung của tác giả, không phải taxonomy HTTP đã đăng ký như một chuẩn:

| Factor theo sách | Client có thể tìm thấy gì? | Ví dụ minh họa trong sách |
| --- | --- | --- |
| <code>LE</code> — link nhúng | Nội dung được đưa vào view hiện tại | HTML <code>img</code> |
| <code>LO</code> — link đi ra | Đích để chuyển sang view/tài nguyên khác | HTML <code>a</code> |
| <code>LT</code> — link template | Tham số cần mở rộng trước khi gọi | URI Template |
| <code>LN</code> — action không idempotent | Thao tác có thể tạo thêm hiệu ứng nếu lặp | Form <code>POST</code> |
| <code>LI</code> — action idempotent | Thao tác được thiết kế để lặp lại cùng hiệu ứng yêu cầu | Action <code>PUT</code> trong ví dụ |
| <code>CR</code> — điều khiển request đọc | Chi tiết về lựa chọn nội dung đọc | Header <code>Accept</code> |
| <code>CU</code> — điều khiển request cập nhật | Cách mã hóa dữ liệu gửi lên | <code>enctype</code> của form |
| <code>CM</code> — điều khiển HTTP method | Method dùng để gửi action | Form <code>method</code> |
| <code>CL</code> — điều khiển link relation | Relation gắn với link/action | <code>rel="create-form"</code> |

Ví dụ trong bảng mô tả yếu tố mà định dạng có thể biểu diễn; chúng không thay semantics HTTP. Một form <code>POST</code> không tự trở thành idempotent. Client có thể hỏi: định dạng có link để chuyển tiếp không, có template đầu vào không, có method và request content không, có relation giúp nhận ra mục đích không, và có control nào mà client cần nhưng định dạng không mô tả?

HTML form đưa ra method, đích gửi và field theo grammar của HTML. HAL cơ bản tập trung vào link và embedded resource, không tự cung cấp form tổng quát. SIREN có action cùng field. HAL-FORMS là extension của HAL được mô tả trong [đặc tả của dự án](https://rwcbook.com/hal-forms/), không phải form có sẵn trong HAL nền. Có thể tra tên media type trong [IANA Media Types Registry](https://www.iana.org/assignments/media-types), nhưng việc đăng ký không chứng minh server hay client cụ thể có hỗ trợ. Mỗi định dạng chỉ hữu ích khi server phát nó và client có parser phù hợp; H-Factors không chứng minh một lựa chọn tốt nhất cho mọi API.

### H-Factor signature cho biết client phải tự biết thêm bao nhiêu

Mỗi media type có một **H-Factor signature**: tập các yếu tố hypermedia mà định dạng đó có thể biểu diễn. Figure 4-2 so sánh chữ ký của SVG, Atom và HTML; sách chỉ ra SVG có <code>LE</code> và <code>LO</code>: nó có thể nhúng nội dung như ảnh và dẫn tới một đích khác. Sách cũng nhận xét SIREN biểu diễn được đầy đủ các H-Factors, còn HAL cơ bản chỉ có một số yếu tố.

Chữ ký này giúp dự đoán phần nào client phải hard-code. Nếu response mô tả method, đích, dữ liệu đầu vào và relation của action, client có thể lấy các chi tiết đó từ response thay vì tự đoán chúng từ URL. Định dạng biểu diễn được càng nhiều yếu tố client cần dùng, client càng có cơ hội chịu được thay đổi ở các chi tiết hypermedia. Nhưng “nhiều yếu tố” không đồng nghĩa client hiểu mọi nghiệp vụ: nó vẫn cần biết action có ý nghĩa gì, chọn media type có parser tương ứng và áp dụng chính sách của ứng dụng. Một body JSON thuần cũng không tự có link/action semantics chỉ vì nó chứa chuỗi trông giống URL.

Ví dụ HyperCLI trong sách chỉ cấu hình URL bắt đầu. Từ response SIREN, script lấy <code>href</code> của entity đầu tiên và các thuộc tính của nó, sửa <code>tags</code>, rồi gửi dữ liệu qua action <code>taskFormEdit</code> được service công bố. Sau đó script đọc lại entity để xác nhận kết quả. Nó không tự đặt URL, method hay cách mã hóa của action cập nhật. Script vẫn gọi action theo tên mà vocabulary của task định nghĩa; hypermedia giúp tìm cách gọi, còn profile nghiệp vụ cho biết action đó phù hợp với mục tiêu sửa bản ghi.

## 9. Nếu response không có link/form, metadata tĩnh là phương án dự phòng

Khi server không công bố affordance trong response, client có thể lấy thông tin từ OpenAPI, tài liệu API hoặc một cấu hình riêng: path, method, request shape, field và relation giả lập ở phía client. Cách này giúp nhiều ứng dụng dùng chung adapter thay vì chép metadata vào từng nơi.

Phần metadata ấy là snapshot do client hoặc đội tích hợp quản lý. Nếu API đổi method, field, quyền theo vai trò hoặc trạng thái nào cho phép thao tác, snapshot có thể lỗi thời. Cần có cách phát hành, đối chiếu phiên bản và thông báo thay đổi. OpenAPI là hợp đồng tĩnh hữu ích cho codegen, documentation và tooling; một operation trong OpenAPI không khẳng định user hiện tại được phép thực hiện nó ngay lúc này.

Không gọi metadata tĩnh là hypermedia do server gửi. Nó là một adapter client xây từ tài liệu. Ghi rõ chủ sở hữu và nguồn sinh ra metadata sẽ giúp tìm ra nơi cần cập nhật khi contract thay đổi.

Recipe 4.10 minh họa metadata cục bộ như một bảng action theo ngữ cảnh — chẳng hạn <code>users</code> và <code>tasks</code>. Một mục có thể giữ target, hàm gửi HTTP, method, nhãn hiển thị và mô tả các tham số như nickname, email hay password; constraint như <code>required</code> và <code>pattern</code> cũng được chuyển thành cấu hình máy đọc được. Đội tích hợp có thể đặt bảng này trong module dùng chung hoặc file cấu hình riêng, để nhiều client không phải chép cùng một bộ quy tắc.

Trong ví dụ đó, lớp giao diện lặp qua danh sách action, tạo liên kết bằng <code>href</code>, dùng <code>rel</code> để phân loại và hiện <code>prompt</code> cho người dùng; hàm xử lý của action quyết định cách gọi HTTP. Nếu response hypermedia không có, cùng giao diện có thể đọc bảng metadata cục bộ. Các dòng sau tóm tắt một số entry trong bảng của sách; đây là ví dụ cho cách biểu diễn, không phải quy ước endpoint bắt buộc cho API khác:

| Action trong ví dụ | Method và target | Metadata đầu vào nổi bật |
| --- | --- | --- |
| <code>byNick</code> | <code>GET /user</code> | nickname bắt buộc để tìm user |
| <code>add</code> | <code>POST /user/</code> | nickname/password có pattern; full name bắt buộc |
| <code>edit</code> | <code>PUT /user/{id}</code> | nickname chỉ đọc; full name bắt buộc |
| <code>changepw</code> | <code>POST /task/pass/{id}</code> | nickname chỉ đọc; old/new/confirmation password có pattern |

Tên action, method, target và validation pattern ở đây thuộc ví dụ trong sách. Một client thực tế chỉ nên dùng chúng khi API contract của chính nó công bố đúng các chi tiết đó.

Phần dùng chung chỉ giải quyết việc phân phối snapshot. API vẫn có thể thay action hoặc field, và quyền giữa khách với quản trị viên có thể khác nhau. Vì vậy metadata phải có phiên bản và chủ sở hữu; có thể cần một bộ action riêng theo vai trò hoặc context. Nếu một thay đổi chỉ cần cập nhật cấu hình, client tránh phải sửa logic cốt lõi, nhưng cấu hình cũ vẫn có thể khiến client gửi request sai. Server phải kiểm tra quyền và trạng thái thật khi nhận request, không dựa vào danh sách action mà client đang giữ.

## 10. Runtime hints giúp nhập liệu, nhưng không quyết định nghiệp vụ

Response có thể mô tả field bắt buộc, kiểu dữ liệu, giới hạn, biểu thức kiểm tra, placeholder hoặc danh sách lựa chọn. Những mô tả đó giúp client dựng form và báo lỗi sớm. HTML, HAL-FORMS và SIREN dùng các cấu trúc khác nhau để diễn tả gợi ý input.

Trong HAL-FORMS, các thuộc tính như <code>required</code>, <code>readOnly</code>, <code>regex</code> và <code>templated</code> mô tả nhóm điều khiển cốt lõi theo đặc tả của dự án. Những trường như <code>min</code>, <code>max</code>, <code>minLength</code>, <code>maxLength</code>, <code>type</code>, placeholder, hoặc <code>options</code> có thể bổ sung giới hạn, gợi ý giao diện hay tập giá trị được chọn. Không phải client nào cũng hỗ trợ mọi thuộc tính; client cần tuân theo mức hỗ trợ mà định dạng công bố.

Recipe 4.11 gọi các mô tả giàu này là **Rich Input Descriptions (RIDs)**. Trong HAL-FORMS, sách gom chúng thành ba nhóm:

| Nhóm | Mô tả được gì? | Ví dụ |
| --- | --- | --- |
| Core | Những điều khiển cốt lõi mà client nên hỗ trợ | <code>required</code>, <code>readOnly</code>, <code>regex</code>, <code>templated</code> |
| Additional | Giới hạn hoặc gợi ý bổ sung cho field | <code>cols</code>, <code>rows</code>, <code>min</code>, <code>max</code>, <code>minLength</code>, <code>maxLength</code>, <code>placeholder</code>, <code>step</code>, <code>type</code> |
| Options | Một tập lựa chọn có thể được liệt kê | <code>small</code>, <code>medium</code>, <code>large</code> |

Trong ví dụ chọn đơn vị vận chuyển, field <code>shipping</code> là radio. Mỗi lựa chọn có nhãn hiển thị như “Federal Express” và giá trị gửi như <code>FedEx</code>; <code>selectedValues</code> cho biết giá trị đang chọn. Nhãn và giá trị không nhất thiết giống nhau: giao diện trình bày cho người đọc, còn request gửi giá trị mà contract quy định. SIREN có thể tham chiếu các kiểu input của HTML, trong khi HAL-FORMS mô tả chúng bằng cấu trúc riêng của extension.

Client vẫn phải phân biệt yêu cầu hợp đồng với gợi ý giao diện. Regex hoặc <code>type=date</code> không xác nhận ý nghĩa nghiệp vụ: ngày đúng cú pháp vẫn có thể ngoài chính sách; số tiền đúng kiểu vẫn có thể vượt hạn mức. Gợi ý đầu vào không cấp quyền thực hiện action. Sách khuyến nghị client dùng các kiểm tra mà format cung cấp; vì mức hỗ trợ có thể khác nhau, contract cần nói rõ client nào phải hiểu những RID nào.

Nếu một action không xuất hiện trong response hiện tại, client không nên tự dựng action chỉ vì nó nằm trong tài liệu tĩnh. Nếu người dùng vẫn yêu cầu mục tiêu đó, hãy báo chưa có affordance phù hợp hoặc làm mới tài nguyên qua một bước đã được xác định.

Metadata đầu vào cũng có thể thay đổi theo identity và state: người dùng thường chỉ thấy các field được phép gửi, còn quản trị viên có thể được cung cấp thêm field. Hãy parse mô tả của response hiện tại thay vì giả định một form đã lưu luôn đúng. Parser có thể thực thi ràng buộc hình thức mà không hiểu nghĩa domain của field; client nghiệp vụ vẫn phải biết dữ liệu nào cần cho goal, và server vẫn kiểm tra lại quyền cùng quy tắc nghiệp vụ khi request đến.

Một RID còn có thể giúp client chọn cách **hiển thị** input, ví dụ radio, danh sách thả xuống hoặc trường ngày. Client hướng tới người dùng có thể dùng các gợi ý đó để dựng giao diện; client máy-với-máy thường không cần render giao diện, nhưng vẫn phải hiểu các giới hạn thuộc contract mà nó hỗ trợ. Nếu response không gửi RID ở runtime, người viết client phải đọc tài liệu API rồi chuyển các quy tắc cần thiết thành kiểm tra trong code hoặc cấu hình. Cách này có thể làm được, nhưng phần quy tắc ấy sẽ trở thành metadata tĩnh cần cập nhật cùng contract.

## 11. Kiểm tra request trước khi gửi để bắt lỗi gần nơi tạo dữ liệu

Client nên kiểm tra request body mà nó tự tạo: nội dung có parse được không, field cần thiết có mặt không, kiểu/giới hạn theo hợp đồng chưa và media type có mô tả đúng cách mã hóa không. Kiểm tra sớm giúp lỗi xuất hiện tại giao diện hoặc use case trước khi tốn một round trip.

### Tách “đọc được” khỏi “đúng theo contract”

Một message **well-formed** có cú pháp và cấu trúc đủ hợp lệ để parser đọc được. Một message **valid** còn phải có đúng phần tử, kiểu dữ liệu và giá trị mà contract cho phép. Ví dụ, chuỗi `"pending"` có thể là JSON string hợp lệ, nhưng chỉ được chấp nhận cho `status` nếu vocabulary và schema cho phép giá trị đó. Client cần kiểm tra request do chính nó tạo để giảm request bị từ chối; server vẫn có trách nhiệm xử lý những request hợp lệ theo contract.

Cookbook minh họa một FORMS+JSON để lọc công ty với các property <code>status</code>, <code>companyName</code>, <code>stateProvince</code> và <code>country</code>. Schema JSON ví dụ dùng Draft-04, mô tả các property là string và giới hạn <code>status</code> vào <code>pending</code>, <code>active</code> hoặc <code>closed</code>. Body mẫu chứa <code>{"status":"pending","country":"CA"}</code>. Đoạn schema trên trang chỉ mô tả kiểu và enum cho các property được khai báo; đừng suy ra rằng một property là bắt buộc nếu schema không có ràng buộc required tương ứng. Đây là ví dụ theo phiên bản của sách, còn dự án hiện nay phải chọn dialect và validator rõ ràng như phần JSON Schema 2020-12 đã nêu.

Luồng validator có thể tách thành hai thao tác: biên dịch schema thành validator một lần, sau đó kiểm tra từng message và trả cả trạng thái lẫn danh sách lỗi. Như vậy giao diện có thể chỉ ra dữ liệu nào sai, còn ứng dụng không phải viết lại từng phép kiểm tra cấu trúc bằng tay. Schema cũng có thể nằm ở nguồn ngoài; client cần biết nguồn đó thuộc contract nào và được cập nhật ra sao.

Với XML, sách dùng XSD để mô tả cùng các field. Ví dụ dùng <code>xs:all</code>, nên các child element có thể xuất hiện theo thứ tự khác nhau; mỗi element là string và được khai báo có thể vắng mặt tối đa một lần. Validator XML đọc schema rồi kiểm tra message. Đây là một cách mô tả cấu trúc khác JSON Schema, không phải lý do để serialize XML thành JSON trước rồi hy vọng semantics được giữ nguyên.

Snippet XSD ở p168 có lỗi như được in trong sách: nhánh thành công của <code>parseFile</code> chỉ đặt <code>status = true</code>, còn lời gọi <code>schemaCheck.validate(message)</code> lại nằm trong <code>catch</code>. Vì vậy đường chạy bình thường không kiểm tra message; nếu đọc schema thất bại thì <code>schemaCheck</code> có thể chưa được tạo mà vẫn bị gọi. Hãy xem đây là ví dụ ý tưởng, không phải code chạy được. Validator thật cần tách lỗi tải/parse schema khỏi kết quả validate message, rồi chỉ báo hợp lệ sau khi cả hai bước thành công.

JSON Schema có thể mô tả cấu trúc request. Hãy ghi rõ dialect vì từ khóa và hành vi validator phụ thuộc phiên bản. Trong JSON Schema 2020-12, <code>format</code> mặc định là annotation trong meta-schema phổ biến; validator không buộc phải coi mọi format là assertion. Muốn kiểm tra ngữ nghĩa ngày/email/URI, cấu hình validator và dialect cần thiết hoặc viết kiểm tra tường minh. [Đặc tả JSON Schema 2020-12](https://json-schema.org/specification) tách Core và Validation.

Body <code>application/x-www-form-urlencoded</code> có thể parse thành các cặp tên–giá trị đơn giản rồi đổi sang object JSON để dùng lại JSON Schema. Ví dụ <code>status=pending&amp;country=CA</code> trở thành hai property phẳng. Nhưng tên như <code>user.familyName</code> hay <code>user[0].name</code> chỉ mang nghĩa lồng nhau khi contract định nghĩa quy ước đó; chuyển máy móc có thể tạo object khác với ý server. Với tên phức tạp, hãy dùng validator theo contract hoặc kiểm tra trực tiếp body đã serialize.

Schema cần có một đường tham chiếu mà client có thể tìm và kiểm tra phiên bản. Cookbook minh họa service đính kèm link schema trong response header và một property <code>schema</code> trong message body; ví dụ của sách dùng tham số <code>profile=schema</code>. Đây là quy ước của ví dụ, không nên hiểu nó tự mang semantics chuẩn cho mọi API. Hãy thống nhất vị trí, relation/parameter, version và cách xử lý khi không tải được schema. Không tải một schema tùy ý từ dữ liệu không tin cậy.

Kiểm tra phía client bắt lỗi và cải thiện trải nghiệm; nó không thay kiểm tra phía server. Request có thể đến từ client cũ, script hoặc tác nhân độc hại. Server vẫn phải parse, validate và áp quy tắc nghiệp vụ độc lập. “Client đã validate schema” không chứng minh người gửi được quyền hủy đơn.

Schema từ service cần theo kịp contract. Nếu service không cung cấp schema dùng được, người tích hợp có thể viết một schema từ tài liệu, nhưng phải giữ nó cùng phiên bản với service. Sách lưu ý schema JSON thường dễ nới rộng hơn schema XML trong ví dụ của họ; việc đổi XML sang JSON khi chạy cũng không phải lúc nào đáng tin. Nếu tên field của form bắt đầu biểu diễn cấu trúc lồng nhau hoặc schema không còn chính xác, một validator bằng code có thể phản ánh contract tốt hơn. Dù service cố giữ schema mới tương thích ngược, client vẫn nên xử lý an toàn khi gặp thay đổi mà nó chưa biết.

## 12. Đọc response theo ba lớp: giao thức, cấu trúc, giá trị

Khi nhận response, trước hết hãy xác định giao thức nói gì: status code, media type, redirect, header có điều kiện và response có content hay không. Sau đó parse cấu trúc theo định dạng, rồi kiểm tra các giá trị mà ứng dụng sẽ thực sự dùng.

| Lớp | Câu hỏi cho response đơn hàng |
| --- | --- |
| Giao thức | Status có phải kết quả mà use case xử lý được không? <code>Content-Type</code> có nằm trong tập parser hỗ trợ? |
| Cấu trúc | Body có entity/action/property đúng cấu trúc SIREN mà client kỳ vọng không? |
| Giá trị | <code>orderNumber</code> có kiểu hợp lệ? <code>status</code> có giá trị ứng dụng nhận biết? Action có method, href và field mà client hỗ trợ không? |

Đừng parse body thành model thành công trước khi xét status. Một response <code>409</code> có thể chứa lỗi nghiệp vụ hoặc representation cập nhật; client phải xử lý theo hợp đồng, không lẫn nó với body thành công. Tương tự, body JSON không chứng minh response thuộc một media type mà client hiểu.

### Theo một ví dụ kiểm tra message trước khi dùng dữ liệu

Recipe 4.13 làm rõ ba lớp bằng một client xử lý dữ liệu thuế trong Collection+JSON:

| Lớp | Client kiểm tra trong ví dụ | Vì sao cần kiểm tra riêng? |
| --- | --- | --- |
| Protocol | Status <code>200</code>, media type Collection+JSON và profile <code>taxes.v1.alps</code> | Status, format và vocabulary cho biết client đang đọc đúng loại phản hồi dự kiến. |
| Structure | JSON parse được; có link <code>submit</code>/<code>reject</code> và property <code>countryCode</code>, <code>stateProvince</code>, <code>salesTotal</code> | Body có thể parse được nhưng vẫn thiếu thành phần mà luồng nghiệp vụ cần. |
| Value | Link có <code>href</code>, <code>method</code>, <code>encoding</code>; các property có <code>value</code> và dữ liệu khớp quy tắc thuế của ứng dụng | Có field chưa đủ: giá trị phải đúng kiểu/miền và phù hợp quy tắc tính toán. |

Trong ví dụ, client lập danh sách check trước, chỉ tính thuế khi kiểm tra thành công, rồi mới chuẩn bị gửi kết quả. Hãy giữ các check độc lập: media type đúng không chứng minh body đúng cấu trúc; có link <code>submit</code> không chứng minh số tiền hợp lệ. Đoạn JavaScript của sách tìm media type và profile bằng phép tìm chuỗi con trong header; code production nên parse header theo grammar của chúng thay vì dựa vào substring. Đây là ví dụ giản lược để thấy thứ tự, không phải thư viện validator dùng được nguyên xi.

Trang tiếp theo khép luồng đó: khi <code>validMessage</code> là true, client mới tính thuế và đi theo action <code>submit</code>; nếu không, nó dùng nhánh <code>reject</code>. Thứ tự này quan trọng hơn tên hàm: không tính toán hoặc gửi dữ liệu tiếp khi response chưa qua đủ các kiểm tra mà phép tính phụ thuộc vào.

## 13. Schema là một công cụ tương thích, không phải luật “validate hết” hay “đừng validate”

Sách cảnh báo rằng strict schema ở client có thể từ chối response có thêm field mà ứng dụng vẫn xử lý an toàn. Cảnh báo đó hữu ích, nhưng không nên biến thành quy tắc cứng “không kiểm tra schema với dữ liệu nhận vào”. Hãy quyết định theo contract và mức dữ liệu ứng dụng sẽ dùng:

- Parse đúng định dạng, kiểm tra body size và các giới hạn tài nguyên.
- Kiểm tra các field mà logic client dựa vào: kiểu, ranh giới số, quan hệ giữa các giá trị và trạng thái.
- Cho phép hay từ chối field không biết theo chính sách compatibility của API.
- Không thực thi nội dung lạ và không đưa mọi field chưa kiểm tra vào hành động tiếp theo.
- Dùng schema khi cần phát hiện sai contract; chọn rõ dialect, mức strictness và cách xử lý field mở rộng.

JSON Schema có thể cho phép field chưa biết hoặc giới hạn chúng bằng các keyword như <code>additionalProperties</code>/<code>unevaluatedProperties</code>. Đây là quyết định của schema, không phải bảo đảm mọi validator sẽ áp dụng cùng chính sách nếu dialect hay cấu hình khác. Client có thể bỏ qua field mới để tiếp tục đọc dữ liệu nó hiểu; điều đó không có nghĩa phải chép field ấy vào request kế tiếp.

Sách gợi ý dùng schema như metadata bổ sung khi service trả JSON/XML không có vocabulary hoặc media type đủ giàu. Nếu response chứa định danh schema mà client đã biết, client có thể dùng nó để chọn cách ánh xạ message vào model nội bộ. Sách khuyến cáo không từ chối mọi response đầu vào chỉ vì không khớp tuyệt đối schema: field mới hoặc thứ tự phần tử khác có thể vẫn tương thích. Ngược lại, schema có thể kiểm tra request đầu ra do chính client tạo để bắt lỗi trước khi gửi.

Hãy hiểu đây là lời nhắc tránh validator quá cứng, không phải luật “không bao giờ validate response”. Client vẫn cần kiểm tra cấu trúc tối thiểu, field và giá trị mà logic phụ thuộc vào, cũng như giới hạn kích thước/độ sâu. Chỉ chấp nhận sai khác khi client vẫn xử lý dữ liệu đó an toàn; nếu thiếu field thiết yếu, kiểu dữ liệu sai hoặc cấu trúc không thể diễn giải, phải dừng. Một schema identifier chỉ nói client nên tra metadata nào; nó không tự chứng minh body hợp lệ. Nếu cần tải schema từ mạng, nguồn schema phải qua chính sách tin cậy riêng.

#### Schema identifier là khóa metadata; đừng tự đoán cơ chế thương lượng

Sách minh họa các header `Accept-Schema` và `Schema` từ một đề xuất W3C đã hết hạn, để hai phía báo trước những phiên bản schema họ hỗ trợ. Đây không phải cơ chế HTTP có thể mặc định dùng cho mọi API. Chỉ dùng khi service và client có contract rõ về identifier được chọn, response khi không hỗ trợ và fallback.

Identifier schema không nhất thiết là URL có thể dereference; nó có thể là URI hoặc URN chỉ dùng làm khóa nhận diện. Một URL đọc được có thể hữu ích cho con người, nhưng client nên map các identifier đã cho phép sang parser/schema được quản lý, thay vì tự tải mọi URI response gửi đến. Tương tự, parameter như `schema=...` sau dấu chấm phẩy trong <code>Content-Type</code> chỉ hợp lệ khi định nghĩa media type và contract cho phép; không phải media type nào cũng chấp nhận parameter tùy ý.

Một schema ID giúp chọn parser, ví dụ phân biệt `task`, `task-v2`, `user` và `user-v2`. Nhưng không phải mọi cặp phiên bản đều không tương thích: chính client phải biết quan hệ nào nó hỗ trợ. Profile thường mô tả vocabulary rộng và ổn định hơn; schema thường chi tiết theo domain, nên thay đổi có thể đến thường xuyên hơn. Nếu không có metadata ổn định, code client dựa vào tài liệu prose sẽ phải tự duy trì các mapping và dễ vỡ khi tài liệu đổi.

JSON object thường có thể nhận thêm property theo schema mở; việc property lạ xuất hiện chưa tự nó là lỗ hổng. Nguy cơ nằm ở chỗ client dùng dữ liệu lạ như lệnh, đường dẫn hay quyền hạn mà không kiểm tra. XML schema có thể nhạy với thứ tự element và phần tử mới, nên validator cứng có thể từ chối response còn dùng được. Ta vẫn phải kiểm tra các field thiết yếu, nhưng nên đưa chính sách tương thích vào contract thay vì so sánh toàn bộ response một cách máy móc.

Sách gợi ý JSONPath để chọn field trong JSON và XPath cho XML, nhưng query không thay kiểm tra protocol hoặc giá trị. Claim trong sách rằng JSONPath còn đang hoàn thiện đã cũ: [RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html) chuẩn hóa cú pháp và ngữ nghĩa JSONPath từ năm 2024. Thư viện vẫn cần được kiểm tra mức tương thích; query tìm ra một node không chứng minh kiểu, miền giá trị hoặc quyền nghiệp vụ của node ấy là hợp lệ.

Query có thể thu hẹp phần representation mà client cần đọc, để code chỉ đưa các field liên quan vào bước tiếp theo. Với JSON, hãy chọn thư viện JSONPath tương thích với [RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html); với XML, [XPath 3.1](https://www.w3.org/TR/xpath-31/) là một ngôn ngữ biểu thức để chọn dữ liệu trong cây XML. Sau khi chọn được field, client vẫn phải kiểm tra field có tồn tại, đúng kiểu, đúng miền giá trị và thỏa quy tắc nghiệp vụ hay không. Query trả về một node không phải là một chứng nhận hợp lệ.

## 14. Xem dữ liệu từ API là dữ liệu chưa đáng tin

Ngay cả API nội bộ cũng có thể trả dữ liệu sai do bug, phiên bản cũ hoặc tích hợp bị xâm nhập. Một client mạnh chỉ lấy các giá trị mà nhiệm vụ của nó cần, kiểm tra kiểu và miền giá trị, rồi chuyển chúng thành representation nội bộ có ranh giới rõ.

Ví dụ, client tính thuế chỉ cần mã quốc gia, tỉnh và tổng tiền. Nó nên kiểm tra mã quốc gia trong danh sách hỗ trợ, kiểm tra số tiền nằm trong giới hạn hợp lý và kiểm tra tỉnh có tương ứng với quốc gia. Không cần đưa toàn bộ payload vào code tính toán.

### Kiểm tra cú pháp trước, rồi kiểm tra ý nghĩa của dữ liệu

Kiểm tra cú pháp trả lời “giá trị này có đúng hình dạng để parse không?”; kiểm tra ngữ nghĩa trả lời “giá trị này có hợp lệ trong miền nghiệp vụ và trong quan hệ với dữ liệu khác không?”. Hai lớp bắt các lỗi khác nhau:

| Dữ liệu | Kiểm tra cú pháp | Kiểm tra ngữ nghĩa |
| --- | --- | --- |
| Mã ZIP trong ví dụ của sách | Năm chữ số, có thể theo sau bởi dấu gạch nối và bốn chữ số | Mã đó có dùng được cho địa chỉ hoặc dịch vụ đang xử lý không? |
| Khoảng ngày | Cả hai giá trị parse được thành ngày | <code>startDate</code> phải sớm hơn <code>stopDate</code> |
| Yêu cầu tính thuế | Country, province và salesTotal có đúng kiểu | Quốc gia/tỉnh có thuộc chính sách hỗ trợ; doanh số có trong miền cho phép và đủ an toàn để tính? |

Pattern có thể phát hiện một hình thức sai nhưng không chứng minh giá trị có thật hoặc được phép. Quy tắc quan hệ như <code>startDate &lt; stopDate</code> phải được kiểm tra riêng. Với tập lựa chọn đã biết — ví dụ quốc gia hay action client được phép hiểu — ưu tiên allowlist các giá trị hợp lệ. Denylist chỉ liệt kê những gì hiện biết là xấu thường bỏ lọt biến thể mới. Đồng thời đặt min/max và giới hạn tài nguyên phù hợp; đừng để một giá trị ngoài khoảng đi vào phép tính chỉ vì nó parse được.

### Dùng metadata làm gợi ý, sau đó tạo representation hẹp cho use case

Collection+JSON và một số định dạng khác có thể công bố kiểu field hoặc gợi ý nhập liệu. Hints này giúp client chọn cách parse hoặc dựng input, nhưng vẫn là metadata: nó không chứng minh dữ liệu nhận được hợp lệ và không thay kiểm tra domain ở client/server. Nếu kiểu và range không có trong response runtime, có thể lấy từ tài liệu hoặc cấu hình, nhưng khi đó chúng thành metadata tĩnh cần theo dõi cùng phiên bản contract để tránh drift.

Ví dụ cấu hình thuế trong sách cho phép country trong <code>CA</code>, <code>GL</code>, <code>US</code>, giới hạn danh sách <code>stateProvince</code>, và đặt <code>salesTotal</code> trong khoảng 0–1.000.000. Đây là input của ví dụ, không phải bộ giá trị đúng cho mọi hệ thống thuế. Sau khi kiểm tra, client tạo một representation nội bộ chỉ gồm dữ liệu nó cần; logic tính thuế không phải đọc tùy ý mọi property trong payload.

Nếu client còn phải chuyển tài liệu gốc cho một service khác, hãy chỉ lọc phần client cần dùng, kiểm tra phần đó, thực hiện công việc của mình rồi cập nhật kết quả vào tài liệu gốc theo contract. Client không thể tuyên bố đã làm sạch toàn bộ document cho mọi downstream consumer nếu nó chưa hiểu và xác thực mọi field. Trách nhiệm của client là không dùng hoặc làm hỏng dữ liệu ngoài phạm vi nó hiểu.

Nếu client render dữ liệu trong HTML, phải escape theo context; JSON parser không chạy script nhưng nội dung được đưa vào DOM không tự an toàn. Nếu client chạy phía server và đi theo URL do response gửi, cần giới hạn scheme/origin, port và redirect; không chuyển credential sang host không được phép. Client backend có thể tạo đường SSRF nếu nội dung không tin cậy điều khiển đích request. Với client chạy trong trình duyệt, rủi ro khác: điều hướng hoặc gửi credential/cookie còn phụ thuộc chính sách trình duyệt. OWASP tách SSRF và việc tiêu thụ API ngoài không an toàn thành [API7:2023](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/) và [API10:2023](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/).

## 15. Theo một lần hủy đơn từ discovery đến response

Giả sử client đã GET đơn <code>ord_4821</code> và nhận biểu diễn SIREN sau:

~~~json
{
  "class": ["order"],
  "properties": {
    "orderNumber": "ord_4821",
    "status": "awaiting_payment"
  },
  "actions": [
    {
      "name": "cancel-order",
      "method": "POST",
      "href": "https://api.example.test/operations/cancel/ord_4821",
      "type": "application/x-www-form-urlencoded",
      "fields": [
        { "name": "reason", "type": "text" }
      ]
    }
  ]
}
~~~

Client hiểu vocabulary <code>cancel-order</code>, parser xác nhận action có cấu trúc SIREN, rồi ứng dụng kiểm tra action phù hợp với goal và có field <code>reason</code> mà nó biết cách gửi. Nếu action thiếu hoặc field/method/media type không hỗ trợ, client dừng trước khi gửi. Client không ghép URL từ ID; nó dùng target được công bố sau khi áp chính sách origin. Contract minh họa giả định thao tác thành công trả <code>200 OK</code> cùng representation SIREN đã cập nhật. Code dưới đây cho thấy cách kiểm tra input, response media type, giới hạn body và trạng thái order; imports được lược bớt:

~~~go
type SirenField struct {
    Name string
    Type string
}

type SirenAction struct {
    Name   string
    Method string
    Href   string
    Type   string
    Fields []SirenField
}

func findAction(actions []SirenAction, wanted string) (SirenAction, bool) {
    for _, action := range actions {
        if action.Name == wanted {
            return action, true
        }
    }
    return SirenAction{}, false
}

func sendCancel(
    ctx context.Context,
    client *http.Client,
    baseURL *url.URL,
    allowedOrigin *url.URL,
    action SirenAction,
    reason string,
) error {
    if action.Name != "cancel-order" ||
        action.Method != http.MethodPost ||
        action.Type != "application/x-www-form-urlencoded" {
        return errors.New("unsupported cancellation action")
    }
    reasonFieldFound := false
    for _, field := range action.Fields {
        if field.Name == "reason" && field.Type == "text" {
            reasonFieldFound = true
            break
        }
    }
    if !reasonFieldFound || strings.TrimSpace(reason) == "" {
        return errors.New("the supported reason field needs a value")
    }

    ref, err := url.Parse(action.Href)
    if err != nil {
        return err
    }
    target := baseURL.ResolveReference(ref)
    if target.Scheme != "https" ||
        target.Host != allowedOrigin.Host ||
        target.User != nil {
        return errors.New("action target is outside the trusted API origin")
    }

    form := url.Values{"reason": {reason}}
    req, err := http.NewRequestWithContext(
        ctx, http.MethodPost, target.String(), strings.NewReader(form.Encode()),
    )
    if err != nil {
        return err
    }
    req.Header.Set("Accept", "application/vnd.siren+json")
    req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

    resp, err := client.Do(req)
    if err != nil {
        return err
    }
    defer resp.Body.Close()

    if resp.StatusCode != http.StatusOK {
        return fmt.Errorf("cancel request returned %s", resp.Status)
    }
    mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
    if err != nil || !strings.EqualFold(mediaType, "application/vnd.siren+json") {
        return errors.New("cancel response has an unsupported media type")
    }

    const maxResponseBytes int64 = 1 << 20
    body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
    if err != nil {
        return err
    }
    if int64(len(body)) > maxResponseBytes {
        return errors.New("cancel response exceeds the client limit")
    }
    var result struct {
        Properties struct {
            OrderNumber string `json:"orderNumber"`
            Status      string `json:"status"`
        } `json:"properties"`
    }
    if err := json.Unmarshal(body, &result); err != nil {
        return err
    }
    if result.Properties.OrderNumber != "ord_4821" || result.Properties.Status != "cancelled" {
        return errors.New("cancel response does not confirm the expected order state")
    }
    return nil
}
~~~

Các struct chỉ giữ trường dữ liệu; hàm ở lớp client áp chính sách cho action. Ví dụ này kiểm tra đích ban đầu nhưng chưa cấu hình redirect: <code>http.Client</code> mặc định có thể tự theo redirect, nên client thật phải từ chối redirect hoặc kiểm tra lại từng đích đến và không chuyển credential sang origin khác. Client cũng cần timeout/transport phù hợp; lớp gọi đọc response có giới hạn và diễn giải status cùng error format theo contract. Thành công phải được xác định theo contract cụ thể; không phải operation nào cũng coi mọi 2xx là kết quả cuối cùng.

Sau khi client nhận biểu diễn, có thể trạng thái đơn đổi trước khi POST tới server. Action vẫn hợp lệ về cấu trúc và lý do vẫn qua schema, nhưng hủy không còn hợp lệ vì đơn đã được đóng gói. Server kiểm tra quyền và trạng thái hiện tại rồi từ chối theo contract (ví dụ trả <code>409 Conflict</code>). Client cần đọc lỗi, làm mới state nếu phù hợp và không tự lặp POST mà không có chính sách retry.

## 16. Lưu đủ trạng thái để tiếp tục, nhưng không biến lịch sử thành kho bí mật

Client có thể cần theo dõi URL, method, query, một số header và body của request; cùng URL, status, <code>Content-Type</code> và body của response. Lịch sử này giúp điều tra vì sao client chọn action, response nào làm client chuyển bước và khi nào dữ liệu được làm mới. Nếu workflow cần một giá trị để tiếp tục, hãy giữ giá trị đã parse, validate và gắn với đúng request/resource thay vì tin một biến toàn cục có thể bị response sau ghi đè.

### Gắn mỗi response với request đã tạo ra nó

Trong ví dụ HyperCLI, request record giữ URL, method, query, headers và body; response record giữ URL, status, content type, headers và body, đồng thời trỏ về request tương ứng. URL trong response có thể khác URL request ban đầu, chẳng hạn khi đích được hoàn tất từ một URL tương đối hoặc khi có redirect. Vì vậy chỉ lưu “URL hiện tại” có thể không đủ để tái dựng chuyện gì đã xảy ra.

Sách minh họa history như một stack có thể xem response mới nhất, xem thông tin của request liên quan, lấy phần tử ra, xem độ dài hoặc xóa lịch sử. Lệnh <code>PATH</code> áp JSONPath lên response hiện tại để lấy một giá trị dùng ở bước sau. Tên lệnh như <code>SHOW</code>, <code>REQUEST</code>, <code>STATUS</code>, <code>HEADERS</code>, <code>PEEK</code>, <code>POP</code>, <code>LENGTH</code> và <code>CLEAR</code> thuộc HyperCLI của sách, không phải giao thức hay API chuẩn. Ý tưởng có thể áp dụng trong client thật: giữ các trao đổi thành cặp có quan hệ rõ, rồi trích một giá trị đã kiểm tra thay vì tìm thủ công trong log rời rạc.

Lịch sử đầy đủ tốn bộ nhớ và công sức dựng; một thư viện dùng chung có thể gánh phần ghi và tra cứu đó. Với client nhỏ, lưu một vài biến trạng thái đã chọn có thể đơn giản hơn. Nếu client trình duyệt không có nơi lưu file nhưng vẫn cần history qua nhiều lần tương tác, một interaction service bên ngoài có thể ghi và trả history; đổi lại, client phụ thuộc thêm một dịch vụ HTTP có thể chậm hoặc không sẵn sàng. Hãy chọn mức lưu trữ theo thời gian sống và cách khôi phục mà use case thực sự cần.

Không nhất thiết lưu toàn bộ trao đổi. Header và body có thể chứa bearer token, cookie, dữ liệu cá nhân hoặc nội dung thanh toán. Chỉ giữ phần cần cho mục tiêu hỗ trợ, che thông tin nhạy cảm, giới hạn retention và quyền truy cập. Với Go, đóng response body sau khi đọc và giữ giới hạn kích thước phù hợp. Trạng thái nghiệp vụ thuộc lớp application/use case, không thuộc DTO/model. Bài về [workflow giữa nhiều tài nguyên](/vi/notes/go/api-hypermedia-workflows-and-progress/) sẽ đào sâu checkpoint và tiếp tục sau lỗi.

## 17. Client tự chạy theo mục tiêu cần giới hạn vòng đời

Một chương trình có thể lặp thao tác cho tới khi đạt một điều kiện. Sách mô tả mô hình PAGE — Percepts, Actions, Goals, Environment — để giúp xác định phần client cần biết:

| Thành phần | Câu hỏi client phải trả lời |
| --- | --- |
| Percepts | Thuộc tính nào cần quan sát? |
| Actions | Client có thể gọi thao tác nào để tác động đến chúng? |
| Goals | Điều kiện dừng hoặc trạng thái mong muốn là gì? |
| Environment | Những service/resource nào cung cấp dữ liệu và nhận thao tác? |

Client cần có quy tắc đánh giá và action phù hợp từ trước hoặc được cấu hình. Mô hình này không tự cung cấp machine learning hay khả năng lập kế hoạch tổng quát. Sách phân biệt hai dạng goal hữu ích:

- **Defined exit goal:** dừng khi gặp trạng thái kết thúc, như tìm thấy link thoát.
- **Defined state goal:** giữ một giá trị trong miền mong muốn, như đọc nhiệt độ định kỳ rồi yêu cầu tăng/giảm.

### Hai goal này tạo ra hai kiểu vòng lặp khác nhau

Với **defined exit goal (DEG)**, client tiếp tục đi qua các response cho tới khi tìm thấy tín hiệu kết thúc đã định nghĩa. Ví dụ mê cung trong sách thu thập các link của căn phòng hiện tại, kiểm tra link <code>exit</code>, rồi chọn link <code>start</code> hoặc một hướng đi theo luật đã biết. Khi tìm được lối ra, client đánh dấu hoàn thành và dừng. Đây là điều hướng theo những affordance mà mỗi response công bố; đoạn mã mẫu không phải thuật toán giải mê cung tổng quát và không tự suy ra một đường đi nếu vocabulary hay luật chuyển phòng chưa được định nghĩa.

Với **defined state goal (DSG)**, client quan sát một giá trị theo thời gian, so sánh nó với miền mong muốn và chọn action tương ứng. Ví dụ trong sách đọc nhiệt độ một phòng mỗi 15 phút, muốn giữ từ 18°C đến 22°C: thấp hơn ngưỡng thì dùng form <code>heat</code>, cao hơn ngưỡng thì dùng <code>cool</code>, còn nằm trong khoảng thì không gửi action điều chỉnh. Hai ngưỡng và khoảng chờ là cấu hình của ví dụ. Chúng cần được chọn theo hệ thống thật; chu kỳ 15 phút không phải khuyến nghị chung cho mọi bộ điều khiển.

Trong đoạn mã, điều kiện dùng <code>temp &lt; min</code> và <code>temp &gt; max</code>, nên các giá trị đúng bằng hai ngưỡng nằm trong miền không cần điều chỉnh. Nếu hệ thống muốn quy ước khác, hãy đổi điều kiện một cách có chủ ý và giải thích biên nào được tính là đạt goal.

### Client chỉ tự chủ khi có đủ thông tin và quyền hành động

Goal-oriented client thành công khi bốn điều đã được xác định: goal cuối cùng; action có thể đưa hệ thống về gần goal; cách quan sát trạng thái hiện tại đủ chính xác; và quy tắc so sánh trạng thái đó với goal. Mô hình PAGE giúp đặt các điều kiện này thành câu hỏi cụ thể thay vì để chúng ẩn trong một vòng lặp. Nếu response thiếu property cần quan sát, dữ liệu không đáng tin hoặc action không có trong affordance được công bố, client chưa có cơ sở để tiếp tục.

Đôi khi phép đánh giá đơn giản như so nhiệt độ với hai ngưỡng. Nhưng goal có thể còn phụ thuộc thời gian trong ngày, người có mặt, giá năng lượng hoặc nhiều percept khác. Khi đó cần thu thập thêm dữ liệu và định nghĩa chính sách đánh giá. Sách cũng nêu một lựa chọn khác: một service chuyên trách nhận các input rồi trả về action được khuyến nghị, còn client thực thi action đó. Việc giao phép tính không chuyển trách nhiệm thực thi an toàn sang service đó; client vẫn cần kiểm tra recommendation và affordance trước khi gọi.

Đặt các property cần theo dõi và giá trị dùng để đánh giá trong cấu hình có chủ sở hữu rõ ràng, thay vì rải chúng thành hằng số trong code. Cấu hình có thể đến từ file lúc khởi động hoặc một service cấu hình từ xa. Nguồn từ xa giúp đổi chính sách mà không build lại client, nhưng cũng thêm lỗi mạng, phiên bản cấu hình và dữ liệu sai; client cần định nghĩa cấu hình mặc định và hành vi khi không lấy được bản mới.

### Luôn có đường dừng do client kiểm soát

Một DEG không tìm được link thoát có thể chạy mãi; một DSG có thể tiếp tục polling khi service cảm biến chết. Đặt điều kiện thoát như deadline, số bước tối đa, số lần đọc liên tiếp thất bại và cách báo động. Với cảm biến mất phản hồi hoặc trả giá trị xa ngoài miền dự kiến, dừng điều chỉnh tự động và cảnh báo thay vì hành động với một trạng thái không đáng tin.

Điều kiện thoát phải nằm trong phần client vẫn kiểm soát được. Nếu chỉ hỏi một service từ xa xem đã đến lúc dừng chưa, chính service đó có thể unavailable hoặc trả dữ liệu xấu. Mục tiêu cuối cùng có thể không đạt được; client vẫn cần kết thúc có kiểm soát, giữ lịch sử đủ để chẩn đoán và cho phép người vận hành can thiệp.

Trước khi retry một action có side effect, hãy xét idempotency và trạng thái hiện tại. Nếu nhiều service cùng tham gia một goal, state cần ghi rõ service nào đã phản hồi và bước nào đã hoàn tất; bài về workflow nhiều tài nguyên sẽ đi sâu vào phần đó.

## 18. Đổi một điều kiện để tự kiểm tra mô hình

Ban đầu response của đơn có action <code>cancel-order</code>. Trước khi client gửi request, đơn được chuyển sang <code>shipped</code>, nhưng client chưa tải lại response.

1. Schema của action vẫn hợp lệ. Điều đó có buộc server phải hủy đơn không?
2. Client có nên tự tạo URL hủy nếu action không còn trong response mới nhất?
3. Nếu API trả <code>409</code>, có nên coi đó là lỗi mạng và lặp request?

**Lời giải.** Không. Schema chỉ mô tả hình dạng/giới hạn dữ liệu; nó không cấp quyền và không bảo đảm state của resource vẫn phù hợp. Client nên dùng affordance mà nó hiểu, nhưng server phải kiểm tra quyền và state hiện tại tại thời điểm thực thi. Action thiếu nghĩa là client chưa có cơ sở để thực hiện thao tác theo biểu diễn đó. <code>409</code> là response HTTP đã nhận được, không phải lỗi transport; client cần diễn giải body/status theo contract, làm mới state khi hợp lý và chỉ retry nếu quy tắc operation cho phép.

Ta có thể mô tả toàn bộ client bằng một chuỗi: **chọn goal → chọn media type → parse response → nhận diện vocabulary/action → kiểm tra dữ liệu và chính sách → gửi HTTP → diễn giải kết quả → cập nhật state hoặc dừng**. Mỗi bước có một loại lỗi khác nhau; giữ chúng tách biệt giúp client dễ chẩn đoán và không biến metadata thành lời hứa về quyền truy cập.

## Nguồn và tiêu chuẩn tham khảo

- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 3, Recipe 3.5, physical PDF pp.97–100: công bố form/action nhúng trong response, metadata thay đổi theo context, đổi target hoặc workflow lúc chạy và chi phí chọn media type/parser.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Figure 4-1 và Recipes 4.1–4.2, physical PDF pp.126–132: bốn mục tiêu của hypermedia client; gom URL vào biến/config, chỉ giữ điểm bắt đầu và khám phá URL runtime; template theo RFC 6570; giữ request metadata; giao diện SDK không che HTTP; và dùng quan sát client để cải thiện service.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipes 4.2–4.5 (phần đã đọc), physical PDF pp.133–140: minh bạch số lượng/thứ tự/tính song song của request trong SDK; so sánh client gắn với operation với client xử lý message; profile vocabulary qua ví dụ ALPS cho ToDo; và câu hỏi mở đầu về thương lượng profile lúc runtime. Cơ chế của Recipe 4.5 bắt đầu ở p141.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipes 4.5–4.7 (phần đã đọc), physical PDF pp.141–148: thương lượng profile và khám phá profile được hỗ trợ; chọn parser theo <code>Accept</code>/<code>Content-Type</code>, chuyển representation qua Message Translator; và dùng định danh schema làm metadata trong khi tránh từ chối dữ liệu tương thích chỉ vì schema quá chặt. Phần schema-negotiation tiếp tục ở p149.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipes 4.7–4.9 (phần đã đọc), physical PDF pp.149–156: schema negotiation/identifier và giới hạn versioning; tìm form/action/data bằng ID, NAME, REL, TAG và <code>href</code> qua ví dụ cập nhật người dùng; cùng phần mở đầu phân loại H-Factors của hypermedia.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipes 4.9–4.11, physical PDF pp.156–165: H-Factor signatures và client HyperCLI dựa trên affordance; dựng link/form metadata tĩnh khi service không công bố hypermedia; Rich Input Descriptions, HAL-FORMS Options và fallback sang tài liệu/cấu hình khi không có RID runtime. P165 chỉ được đọc để khép đoạn thảo luận bắt đầu ở p164; Recipe 4.12 thuộc block tiếp theo.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipe 4.12, physical PDF pp.165–170: well-formed so với valid; JSON Schema Draft-04 và XSD cho message đầu ra; validate form-urlencoded khi field phẳng; tham chiếu và bảo trì schema; cùng lúc nào validator viết bằng code đáng tin cậy hơn.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipe 4.13, physical PDF pp.171–173: kiểm tra response theo protocol, structure, value; chỉ tính thuế và submit khi các check qua, còn dữ liệu không hợp lệ đi theo nhánh reject.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipe 4.14, physical PDF pp.174–177: allowlist và giới hạn giá trị; phân biệt validation cú pháp/ngữ nghĩa; metadata kiểu/range; representation thu gọn cho client và cập nhật document gốc khi cần chuyển tiếp.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipe 4.15, physical PDF pp.178–180: lịch sử request/response do client giữ, nối response với request tương ứng, giao diện HyperCLI dạng stack, trích state đã chọn và chi phí/sẵn sàng của history cục bộ hay dịch vụ ngoài.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 4, Recipe 4.16, physical PDF pp.181–185: mô hình PAGE, DEG điều hướng theo link đến tín hiệu thoát, DSG dùng percept/action để duy trì miền trạng thái, giả định về goal/quan sát/quy tắc đánh giá, cấu hình chính sách và đường thoát do client kiểm soát. P186 trống; p187 mở Chương 5.
- [HTTP Semantics — RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)
- [URI Template — RFC 6570](https://www.rfc-editor.org/rfc/rfc6570.html)
- [Web Linking — RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html)
- [The <code>profile</code> Link Relation Type — RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html)
- [JSON Schema 2020-12](https://json-schema.org/specification)
- [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html)
- [JSONPath — RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html)
- [XML Path Language (XPath) 3.1 — W3C Recommendation](https://www.w3.org/TR/xpath-31/)
- [Go <code>net/http</code> package](https://pkg.go.dev/net/http)
- [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)
- [OWASP API7:2023 — Server Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/)
- [OWASP API10:2023 — Unsafe Consumption of APIs](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/)


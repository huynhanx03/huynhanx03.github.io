---
title: "Phân trang API: lọc, sắp xếp và giới hạn"
category: "Go"
tags: ["golang", "api-design", "pagination", "http", "database"]
description: "Thiết kế API danh sách có thứ tự ổn định, bộ lọc rõ ràng, phân trang offset hoặc cursor và giới hạn phù hợp với chi phí truy vấn."
updated: 2026-11-27
translationKey: "go/api-pagination-filtering-sorting-and-limits"
---

Một trang quản trị cần hiển thị đơn hàng mới nhất trước. Hôm nay có vài chục nghìn đơn; vài tháng nữa có thể có hàng triệu. Nếu API trả cả tập dữ liệu trong một lần, response vừa lớn vừa chậm. Nếu cắt tùy tiện mười dòng đầu, người dùng không điều khiển được kết quả và lần gọi sau có thể nhận lại những dòng khác.

Một API danh sách vì vậy cần trả lời bốn câu hỏi cùng lúc: người gọi được lọc theo điều gì, kết quả được xếp theo thứ tự nào, họ tiếp tục ở đâu, và một truy vấn được phép tiêu tốn bao nhiêu tài nguyên. Phân trang chỉ là một phần của hợp đồng ấy.

Nếu cần ôn vị trí query parameter trong HTTP, xem [các operation và representation HTTP](../api-http-operations-and-representations/). Bài này dùng lại cách mô hình hóa tài nguyên và kiểu dữ liệu trong [data model và schema](../api-data-models-json-and-schemas/); lỗi tham số được dẫn về [thiết kế lỗi API](../api-errors-and-problem-details/).

## 1. Một danh sách không phải là toàn bộ tập dữ liệu

Giả sử kho có 300.000 đơn hàng. Màn hình chỉ đang cần 25 đơn mới nhất của một khách hàng, có trạng thái đang giao. Câu trả lời hữu ích không phải “đây là toàn bộ bảng orders”, mà là “đây là một đoạn có thể xác định của tập đơn thỏa điều kiện”.

~~~http
GET /orders?customer_id=c-42&status=shipping&sort=-created_at&page_size=25
~~~

Server áp dụng phạm vi truy cập trước, chọn các đơn phù hợp với filter, sắp xếp theo quy tắc đã công bố, rồi mới lấy một trang. Thứ tự này quan trọng: nếu lấy 25 dòng trước rồi lọc, kết quả có thể bỏ sót đơn hợp lệ ở phía sau; nếu sort một trang nhỏ thay vì toàn bộ tập phù hợp, “đơn mới nhất” chỉ là mới nhất trong 25 dòng ngẫu nhiên.

Các query parameter là một ngôn ngữ nhỏ mà API hứa sẽ hỗ trợ. Chúng không phải chỗ để truyền nguyên câu SQL hay để client điều khiển trực tiếp cách database thực thi.

## 2. Chốt hợp đồng danh sách trước khi viết handler

Một hợp đồng rõ ràng cho endpoint danh sách nên nói được:

- Tài nguyên nào đang được liệt kê và phạm vi của caller là gì.
- Filter nào được chấp nhận, cú pháp của từng filter, và filter có kết hợp theo AND hay OR.
- Thứ tự mặc định là gì; các lựa chọn sort nào được hỗ trợ.
- Cách phân trang, page size mặc định và tối đa.
- Cách nhận biết còn trang sau, cùng ý nghĩa của metadata.
- Những giới hạn nào áp dụng cho độ phức tạp hoặc thời gian của truy vấn.

Chỉ những điều này tạo nên lời hứa cho client. Có thể mô tả tên, kiểu, giá trị cho phép và ý nghĩa của query parameter trong tài liệu API như OpenAPI. Ví dụ PostgreSQL hôm nay có thể dùng B-tree, ngày mai có thể đổi database hoặc thêm search index; hợp đồng “lọc theo status và xem đơn mới nhất trước” vẫn nên giữ nguyên nếu nhu cầu người dùng không đổi.

Nên thiết kế phân trang ngay từ đầu cho endpoint trả về collection. Thêm page_size hay token sau khi nhiều client đã phụ thuộc vào response không phân trang có thể thay đổi cách họ đọc dữ liệu và là thay đổi hợp đồng, kể cả khi JSON vẫn hợp lệ.

## 3. Filter phải tương ứng với một câu hỏi của người dùng

Một filter tốt có ý nghĩa trong nghiệp vụ và áp dụng được vào chính dữ liệu response. status=shipping dễ hiểu hơn một điều kiện mơ hồ như field7=3. created_after cũng nói rõ nó giới hạn trường nào và theo mốc nào.

### Link và form có thể công bố truy vấn nghiệp vụ có giới hạn

Trong Recipe 6.1, Cookbook đưa ra hai cách hỏi hóa đơn quá hạn: công bố các affordance riêng như `unpaid30`, `unpaid60`, `unpaid90`, hoặc một affordance `unpaid` nhận số ngày. Cách thứ nhất giúp người dùng thấy rõ những lựa chọn đã hỗ trợ; cách thứ hai linh hoạt hơn nhưng cần quy định miền giá trị, quyền truy cập và chi phí. Nếu số ngày là bắt buộc, một thay đổi trong cách service tính kỳ hạn có thể buộc contract phải đổi. Cho phép bỏ qua và dùng mặc định có thể giữ input tương thích, nhưng mặc định phải có nghĩa rõ và provider phải thực hiện thêm logic.

Chọn theo câu hỏi thật của sản phẩm: đưa link cho một lựa chọn phổ biến, parameter cho một lựa chọn mà consumer cần tự quyết định, và không biến filter thành cú pháp SQL hay query engine không giới hạn. Bài [mô hình dữ liệu API và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/) giải thích vì sao query công khai nên độc lập với ngôn ngữ của storage.

Filter thường làm một trong các việc sau:

- Chọn một giá trị: status=shipping.
- Chọn một tập giá trị có giới hạn: status=paid&status=shipping, nếu API công bố cú pháp lặp và ý nghĩa OR.
- Chọn một khoảng: created_after=...&created_before=....
- Tìm kiếm văn bản theo một quy tắc đã định: q=....

Đừng thêm mọi biểu thức mà database có thể chạy. Mỗi toán tử mới tạo thêm câu hỏi về kiểu dữ liệu, null, locale, quyền truy cập, index, giới hạn chi phí và khả năng tương thích. Một filter chỉ đáng có khi client cần nó và server có thể thực hiện nó trong một ngân sách được hiểu rõ.

Tên và ngữ nghĩa filter phải ổn định. Nếu created_before bao gồm đúng thời điểm được truyền vào, hãy nói rõ đó là điều kiện nhỏ hơn hoặc bằng; nếu không bao gồm thì là nhỏ hơn. Với timestamp, quy định múi giờ và định dạng. Mơ hồ ở biên thời gian dễ khiến hai client cho rằng chúng đã yêu cầu cùng một tập nhưng nhận các dòng khác nhau.

Hãy tách ba câu hỏi thường bị gọi chung là “filter”: **search** chọn dòng khớp quy tắc tìm kiếm; **sort** quyết định thứ tự của các dòng đó; còn **field selection** quyết định mỗi dòng trả về những trường nào. Một field mask như `fields=id,name,status` có thể giảm payload và tránh tính các trường đắt mà caller không dùng, nhưng nó làm representation thay đổi theo request. API phải công bố field được phép, mặc định khi không truyền, cách xử lý tên field lạ và các giới hạn quyền; đừng biến lựa chọn trường thành truy vấn tùy ý. Sách minh họa các kiểu này bằng tìm kiếm/timeline, lọc theo ngày, sắp xếp sản phẩm và lược bớt object user trong một số API mạng xã hội; các ví dụ sản phẩm là theo thời điểm xuất bản.

Ví dụ với lịch sử tài khoản, các filter `from`, `to`, `category` và `amount.gte` chỉ hữu ích nếu response thật sự chứa ngày giao dịch, nhóm chi tiêu và số tiền. Khi đổi tên field trong resource, hãy xem filter là một phần của contract cần được đánh giá cùng lúc; nếu giữ filter cũ, giải thích nó đang trỏ đến dữ liệu nào. Tập filter nên phản ánh câu hỏi người dùng thường hỏi, không phải mọi cột mà database đang có.


### Query string không tự quyết định nghĩa của filter

Recipe 6.4 mở đầu bằng một IRQL rất nhỏ: mỗi cặp tên/giá trị dùng `=`, còn `&` ghép điều kiện bằng AND. Ví dụ sách chọn cách hiểu `=` là “có chứa” thay vì bằng tuyệt đối: `?ID=e3` có thể khớp cả `q1w2e3` và `e3r4t5`; thêm `&NAME=Mi` thu hẹp xuống bản ghi có tên Mick. Đây là ngữ nghĩa do API định nghĩa, không phải ý nghĩa tìm kiếm được URI tự cung cấp. Phần lớn filter nghiệp vụ nên bắt đầu bằng phép bằng chính xác; nếu muốn tìm chuỗi con, hãy công bố rõ quy tắc, giới hạn và chi phí thực thi.

RFC 3986 xem các thành phần URI ngoài scheme và host là phân biệt hoa thường trừ khi quy tắc của scheme nói khác. Một API vẫn có thể chọn so khớp giá trị không phân biệt hoa thường, như ví dụ của sách, nhưng phải ghi điều đó vào contract và áp dụng nhất quán. Khi tự phân tích query, dùng parser URL để xử lý percent-encoding và dấu phân cách; không nối chuỗi thành điều kiện database.

### Form và hypermedia phải giữ nguyên ý nghĩa của query

Một form HTML dùng `GET` biến các ô nhập thành cặp tên/giá trị trong URL. Nếu form có các trường `ID=e3`, `NAME=` và `CITY=Mo`, request có thể thành `GET /persons?ID=e3&NAME=&CITY=Mo`. Trường để trống vẫn có thể xuất hiện. Provider phải quyết định giá trị rỗng có nghĩa là tìm chuỗi rỗng, bỏ qua điều kiện hay không hợp lệ; đừng chuyển nó vào search service trước khi biết service xử lý giá trị rỗng ra sao.

Các representation hypermedia cũng có thể công bố cùng một truy vấn. Collection+JSON biểu diễn tên và giá trị bằng các mục query; HAL có thể cung cấp URI template như `/persons{?ID,NAME,CITY}` để consumer điền giá trị. Template đó nêu tên tham số nhưng không tự mang các giá trị của form. Dù được sinh từ HTML, JSON hay một link template, query cuối cùng vẫn phải tuân theo cùng một contract và cách encode URL.

Một tên có thể xuất hiện nhiều lần trong query, chẳng hạn `?city=northville&city=southland`. Cú pháp lặp này tự nó chưa nói các giá trị có nghĩa OR, AND hay một thứ tự ưu tiên nào; API phải định nghĩa điều đó. Trong Go, `url.Values` giữ được các giá trị lặp, còn `Values.Get` chỉ trả giá trị đầu tiên — xem phần đọc query ở mục 17 để tránh vô tình bỏ mất input.

Giữ ngữ pháp nhỏ nếu nó trả lời đủ câu hỏi của consumer. Có thể nghĩ ra các toán tử `LIKE`, `BETWEEN` hay biểu thức phức tạp hơn, nhưng URI không cung cấp một ngữ pháp truy vấn chung cho chúng. Nếu thật sự cần tìm kiếm nâng cao, hãy công bố một ngôn ngữ truy vấn có giới hạn và cách thực thi của nó. Đừng nhét SQL thô vào `?query=...`: URL dài có thể bị cắt ở browser, proxy hoặc gateway; ký tự dành riêng và percent-encoding dễ làm sai cú pháp; SQL còn có thể mở lỗ hổng, lộ mô hình storage và buộc client phụ thuộc vào backend. Một query hợp lệ ở tầng URI vẫn cần được parse, phân quyền và giới hạn chi phí ở tầng API.

## 4. Kết hợp filter, giá trị lạ và biểu thức quá nặng

Nếu endpoint chấp nhận nhiều filter, người đọc và server đều cần hiểu cách chúng ghép lại. Một quy ước phổ biến là filter khác tên kết hợp bằng AND: status phải khớp và ngày phải nằm trong khoảng. Các giá trị lặp của cùng một filter có thể là OR, nhưng phải được ghi trong hợp đồng thay vì suy đoán.

~~~http
GET /orders?status=paid&status=shipping&created_after=2026-10-01T00:00:00Z
~~~

Request trên có thể mang nghĩa “đơn đã thanh toán hoặc đang giao, đồng thời được tạo sau mốc thời gian”. Nếu API không hỗ trợ lặp status, nó nên từ chối tham số lặp hoặc định nghĩa cách xử lý khác; âm thầm lấy giá trị đầu tiên dễ làm client hiểu sai.

Giữ tập filter và toán tử ở mức có thể dự đoán. Cho phép client gửi trường tùy ý, biểu thức lồng nhau vô hạn, regex không giới hạn hoặc tên cột tùy ý sẽ biến một API nghiệp vụ thành query engine. Khi cần tìm kiếm nâng cao, hãy thiết kế nó thành một năng lực riêng: cú pháp, quyền, timeout, giới hạn kết quả và cách báo lỗi đều phải có hợp đồng.

Một tham số `q` có thể gom tìm kiếm văn bản hoặc logic phức tạp, nhưng chỉ khi API định nghĩa được cú pháp mà consumer có thể học và server có thể giới hạn. Nếu dùng dấu ngoặc kép, dấu phẩy hoặc ký tự dành riêng, tài liệu phải cho biết cách URL-encode chúng. Đừng để chuỗi `q` âm thầm trở thành SQL, tên cột hay biểu thức tìm kiếm nội bộ; provider cần phân tích nó thành một tập phép toán được cho phép.

Giá trị không hợp lệ không đồng nghĩa với kết quả rỗng. status=shippng có thể là lỗi gõ tên enum; trả danh sách rỗng khiến người gọi tưởng không có đơn nào. Phân biệt input không hiểu được với input hợp lệ nhưng không khớp dữ liệu. Cách chọn status và body theo đúng API được giải thích ở bài lỗi.

## 5. Sắp xếp phải tạo ra một thứ tự ổn định

ORDER BY created_at DESC chưa chắc xác định thứ tự duy nhất. Hai đơn có thể cùng timestamp, và database không hứa thứ tự giữa chúng nếu truy vấn không nêu thêm tiêu chí. Một dòng có thể xuất hiện ở trang đầu lần này nhưng chuyển sang trang hai lần sau dù dữ liệu nghiệp vụ chưa đổi.

Hãy tạo thứ tự toàn phần bằng cách thêm khóa phân biệt duy nhất:

~~~sql
ORDER BY created_at DESC, id DESC
~~~

created_at thể hiện ý nghĩa “đơn mới nhất”; id phân định các đơn có cùng thời gian. Nếu API cho sort theo tổng tiền thì vẫn thêm khóa duy nhất cuối cùng:

~~~sql
ORDER BY total_amount ASC, id ASC
~~~

Thứ tự này phải được dùng thống nhất trong trang đầu, trang tiếp theo và điều kiện cursor. Nếu cột có thể null, API cần định nghĩa null đứng đầu hay cuối và cursor phải tái tạo đúng quy tắc ấy. Collation và cách so sánh chuỗi cũng ảnh hưởng thứ tự; không nên để client và database âm thầm dùng hai cách hiểu khác nhau.

Sắp xếp mặc định có giá trị thực tế: client chỉ cần gọi endpoint vẫn nhận kết quả có thể đọc được. Một yêu cầu sort được hỗ trợ nên có trong tài liệu, có giới hạn, và có thứ tự mặc định khi không truyền.

Với lịch sử tài khoản, `createdAt DESC` thường là mặc định hữu ích vì giao dịch mới hiện trước. Nếu cho phép sort khác, chỉ nhận các tên đã công bố, chẳng hạn `createdAt` hoặc `amount`, cùng hướng `asc`/`desc`; luôn thêm định danh duy nhất làm khóa cuối để kết quả phân trang không đổi chỗ tùy tiện. Không nhất thiết phải hỗ trợ mọi tổ hợp sort nếu chúng không phục vụ use case hoặc khiến truy vấn quá tốn kém.

## 6. Filter, sort rồi mới lấy trang

Với collection, logic đọc có ba bước:

1. Thu hẹp tập theo phạm vi quyền và các filter hợp lệ.
2. Xếp toàn bộ tập phù hợp theo thứ tự xác định.
3. Chọn một đoạn của thứ tự đó.

Ví dụ “25 đơn đang giao mới nhất của khách c-42” có nghĩa lọc theo khách hàng và trạng thái, sắp xếp theo created_at DESC, id DESC, rồi mới lấy 25 dòng. Database cần được giao đúng thứ tự và giới hạn để tránh tải hết dữ liệu về Go rồi mới làm.

Không dùng thứ tự trong bộ nhớ của map, thứ tự insert ban đầu, hay thứ tự hiện ra trong một lần chạy làm hợp đồng. Database không đảm bảo những thứ tự đó.

## 7. Offset phân trang theo vị trí

Offset pagination gọi trang thứ 4 bằng cách bỏ qua 75 dòng rồi lấy 25 dòng:

~~~sql
SELECT id, status, created_at
FROM orders
WHERE customer_id = $1
ORDER BY created_at DESC, id DESC
LIMIT 25 OFFSET 75;
~~~

Ưu điểm là cách hiểu đơn giản: client có thể nhảy đến số trang tùy ý và giao diện có thể hiển thị “trang 4”. Đây là lựa chọn hợp lý cho tập dữ liệu nhỏ, ít biến động, hoặc sản phẩm thực sự cần nhảy đến vị trí cụ thể.

Nhưng offset mô tả một vị trí, không mô tả một bản ghi. OFFSET 75 có nghĩa là bỏ qua 75 dòng trong kết quả hiện tại. Nếu tập trước đó đổi, vị trí 75 có thể trỏ đến một dòng khác.

## 8. Offset bị xô lệch khi tập dữ liệu thay đổi

Giả sử trang đầu trả về O-105 và O-104. Client gọi trang hai với OFFSET 2. Trước khi request đó đến, một đơn mới O-106 được chèn vào đầu danh sách.

Thứ tự bây giờ là O-106, O-105, O-104, O-103, ... Bỏ qua hai dòng sẽ trả O-104 lần nữa. Client thấy một bản ghi lặp. Nếu thay vào đó một dòng trước vị trí bị xóa, trang sau có thể bỏ qua một bản ghi mà người dùng chưa hề thấy.

Đây không phải lỗi tính offset; đó là hệ quả của việc đánh địa chỉ bằng vị trí trên một tập đang dịch chuyển. ORDER BY ổn định giúp thứ tự xác định cho mỗi truy vấn, nhưng không đóng băng tập giữa hai request HTTP.

Offset sâu cũng tốn kém. Với OFFSET 500000, database thường vẫn phải tìm hoặc tính các dòng bị bỏ qua trước khi trả đoạn tiếp theo. Một page size nhỏ không làm cho việc bỏ qua nửa triệu dòng trở nên rẻ.

## 9. Cursor phân trang theo ranh giới của dữ liệu

Cursor pagination không nói “bỏ qua N dòng”. Nó nói “tiếp tục sau dòng cuối cùng tôi đã nhận”. Với thứ tự created_at DESC, id DESC, cursor cần lưu cả hai giá trị của dòng cuối, vì hai giá trị đó xác định vị trí trong thứ tự.

Nếu trang đầu kết thúc ở (created_at=10:02, id=O-104), trang kế tiếp trong PostgreSQL có thể dùng:

~~~sql
SELECT id, status, created_at
FROM orders
WHERE customer_id = $1
  AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT $4;
~~~

Điều kiện so sánh tuple ở đây dựa trên giả định hai cột không null, cùng thứ tự chiều giảm dần và kiểu so sánh khớp với ORDER BY. Với sort hỗn hợp chiều tăng/giảm, null hoặc collation riêng, predicate phải được viết tương ứng; không thể áp dụng máy móc dấu nhỏ hơn.

Cursor phải mang đủ các khóa sort để phân định ranh giới. Nếu chỉ lưu timestamp và có nhiều đơn trùng timestamp, trang tiếp theo có thể bỏ những đơn còn lại cùng thời điểm hoặc lặp chúng, tùy predicate. Khóa duy nhất cuối cùng giải quyết trường hợp hòa điểm.

## 10. Cursor không phải số trang được mã hóa

Một token cursor thường chứa phiên bản định dạng, khóa sort cuối cùng, dấu thời gian hết hạn nếu cần và dấu vân tay của phạm vi query. Ví dụ về mặt khái niệm:

~~~json
{
  "v": 1,
  "after": ["2026-10-17T10:02:00Z", "O-104"],
  "scope": "hash-of-tenant-filter-sort"
}
~~~

Client không cần biết cách đọc cấu trúc này. Token nên được coi là opaque: client gửi lại nguyên token, không tự tạo hoặc sửa các thành phần bên trong. Base64 chỉ là encoding, không phải mã hóa bí mật. Nếu token chứa dữ liệu nhạy cảm, hãy tránh đưa dữ liệu đó vào token; dùng mã ngẫu nhiên tham chiếu trạng thái server hoặc mã hóa phù hợp. Nếu token có thể bị sửa, server cần kiểm tra tính toàn vẹn, chẳng hạn bằng chữ ký xác thực.

Cursor phải gắn với đúng query scope. Một token tạo cho tenant A, filter status=shipping và sort theo thời gian không được dùng lại cho tenant B, filter khác hoặc thứ tự khác. Có thể lưu fingerprint của phạm vi trong token rồi so sánh khi request sau đến. Đừng tin token như bằng chứng cấp quyền; server vẫn kiểm tra danh tính, quyền và tenant ở mỗi request.

Token cũng cần giới hạn kích thước, cách xử lý sai định dạng và có thể có thời hạn nếu nó giữ trạng thái tốn kém. Không để lộ khóa bí mật, dữ liệu cá nhân hoặc cấu trúc nội bộ qua một token chỉ vì client được dặn “đừng đọc”.

Một cursor opaque có thể biểu diễn nhiều khóa định danh, hoặc một khóa cùng thông tin tiếp tục ở shard mà server cần đọc tiếp. Client không cần biết token được mã hóa theo cách nào. Opaque chỉ che chi tiết khỏi contract; nó không tự mã hóa hay bảo vệ bí mật, nên tránh đặt thông tin nhạy cảm vào token.

## 11. Cursor không tự tạo snapshot

Cursor xác định điểm tiếp tục trong thứ tự; nó không tự hứa rằng mọi trang nhìn thấy cùng một phiên bản dữ liệu. Đây là hai thuộc tính khác nhau.

Nếu có đơn mới được tạo sau trang đầu:

- Đơn mới nằm **trước** ranh giới cursor thường không xuất hiện trong lần duyệt đang diễn ra.
- Đơn mới nằm **sau** ranh giới có thể xuất hiện ở trang kế tiếp, dù nó không tồn tại khi trang đầu được đọc.

Nếu một đơn đã đọc đổi khóa sort, nó có thể chuyển từ trước sang sau cursor hoặc ngược lại, khiến client gặp lại hoặc bỏ lỡ nó. Nếu đơn bị xóa trước khi tới lượt, nó sẽ không còn xuất hiện. Token không thể tự khắc phục những thay đổi đó vì nó không phải một bản chụp dữ liệu.

Muốn tất cả trang biểu diễn cùng một snapshot, hệ thống cần một cơ chế riêng: giữ một snapshot database, dùng snapshot/version có thể mở lại, hoặc materialize danh sách kết quả. Mỗi cách có chi phí và giới hạn cụ thể. Chẳng hạn PostgreSQL Repeatable Read giữ cùng snapshot giữa các câu lệnh trong **một transaction**; nó không tự biến nhiều request HTTP thành cùng một transaction. Giữ transaction mở lâu trong lúc người dùng bấm trang chiếm kết nối, và những row version cũ còn được transaction tham chiếu có thể chờ lâu hơn trước khi VACUUM thu hồi. Database khác có cơ chế và chi phí khác. Không nên hứa snapshot nếu kiến trúc không thực sự cung cấp nó.

Vì vậy câu hỏi nên là: sản phẩm cần “tiếp tục duyệt gần đúng tập hiện hành” hay cần “duyệt chính xác một tập tại thời điểm T”? Chọn cursor không tự trả lời câu hỏi đó.

## 12. Page size là một phần của hợp đồng

Hãy định nghĩa page size mặc định để client không phải tự đặt trong mọi request, và một giá trị tối đa để giới hạn response. Chẳng hạn mặc định 25, tối đa 100. Giá trị cụ thể phụ thuộc kích thước mỗi bản ghi, độ trễ, database và nhu cầu giao diện; đừng sao chép con số này như hằng số phổ quát.

Ở ví dụ trong §13.6.1, sách cho rằng giới hạn tối đa 10 mục quá thấp cho use case đang bàn, rồi nâng tối đa lên 100, đặt mặc định 10 và cho phép tối thiểu 1 mục để client có thể chỉ lấy giao dịch mới nhất. Đây là cách tác giả điều chỉnh một contract cụ thể, không phải khuyến nghị mọi API đều dùng 10/100/1. Trang lớn hơn có thể giảm lượt gọi nhưng tăng payload, bộ nhớ client, thời gian serialize và công việc phía server; chọn điểm cân bằng bằng dữ liệu đo của workload.

Quy định các trường hợp biên: bỏ trống thì dùng mặc định; bằng 0 thì lỗi hay cũng dùng mặc định; số âm bị từ chối; vượt mức tối đa thì báo lỗi hay ép xuống mức tối đa. Dù chọn cách nào, API phải nhất quán và ghi rõ kết quả hiệu lực. Google AIP-158 là một quy ước pagination cụ thể dùng mặc định, mức tối đa và token kế tiếp; không phải chuẩn HTTP bắt mọi API phải theo nguyên xi.

Nếu response được phép trả ít hơn page size dù chưa tới cuối tập, token kế tiếp mới là tín hiệu đáng tin để tiếp tục. Đừng yêu cầu client suy ra “hết dữ liệu” chỉ vì trang này ngắn hơn trang trước.

### Bài tập: giới hạn timeline phải có giá trị hữu hạn và response phải nói cách đi tiếp

Một hợp đồng `GET /threads` có `q`, `next` và `limit`, nhưng đặt mặc định `limit=10000`, tối đa `1000000`, rồi chỉ ghi response là “Found threads”. Mặc định và mức trần lớn như vậy có thể biến một lần đọc timeline thành response khổng lồ, tốn query, bộ nhớ và thời gian serialize. Mức tối đa chỉ có ích khi được đặt từ ngân sách thực tế; không có con số chung đúng cho mọi hệ thống.

Hãy chọn default và max hữu hạn dựa trên kích thước một thread, độ trễ chấp nhận được, chi phí truy vấn và kiểu màn hình. Hợp đồng response cũng cần chỉ rõ danh sách item nằm ở đâu và client tiếp tục thế nào, ví dụ một object có `items` cùng `next`. Nếu dùng cursor, hãy coi `next` là token opaque: nó cần giữ đúng filter `q` và thứ tự ổn định, không được cho phép sửa để vượt phạm vi truy cập, và phải được kiểm tra quyền ở lần gọi kế tiếp. Cursor giúp tiếp tục từ ranh giới dữ liệu; tự nó không tạo snapshot.

Đây là đề xuất sửa contract theo thông tin của exercise. Phần đặc tả ban đầu không cho biết cấu trúc response, semantics chính xác của `next` hay yêu cầu nhất quán snapshot; các điểm đó cần được API quyết định và mô tả rõ trong OpenAPI.

## 13. Page size không phải toàn bộ ngân sách truy vấn

Giới hạn 100 dòng trả về chỉ giới hạn kích thước response. Nó không bảo đảm truy vấn rẻ: một filter không có index có thể quét hàng triệu dòng rồi mới tìm đủ 100 kết quả; một regex phức tạp có thể tốn CPU; một phép đếm tổng có thể xử lý nhiều dữ liệu hơn phần trang.

Ngân sách cần xét ít nhất:

- Số bản ghi tối đa trong response và kích thước các field.
- Những filter/sort được phép và khả năng database thực hiện chúng.
- Thời gian truy vấn, timeout, giới hạn kết nối và mức tải chia sẻ.
- Số request, theo các chính sách rate limit ở lớp API.

Giới hạn collection và rate limit là hai chốt khác nhau. Một request có thể hợp lệ về số lần nhưng vẫn rất đắt; một request rẻ vẫn có thể bị gọi quá thường xuyên. Hãy đo trước khi tối ưu, đặt timeout và giới hạn hợp lý, rồi kiểm tra query plan trên dữ liệu có quy mô gần thực tế.

### Trần số kết quả không tự tạo ra phân trang

Một API có thể cần bảo đảm rằng một lần gọi không trả về quá nhiều dòng, kể cả khi client không gửi giới hạn hoặc yêu cầu một con số quá lớn. Đặt một default hữu hạn, công bố mức tối đa và chặn giá trị client vượt trần. Giá trị hiệu lực phải được đưa vào query gửi xuống backend; đừng chỉ tin rằng client sẽ tự giới hạn.

Đây là giới hạn số kết quả của một operation, còn page size là số mục trong mỗi bước của một hợp đồng phân trang. Nếu request yêu cầu 500 nhưng server chỉ cho tối đa 100, API có thể áp `limit=100`; nếu consumer cần đi tiếp, response cũng phải có cơ chế continuation như cursor hoặc link `next`. Một response chỉ bị cắt ở 100 dòng không tự cho client biết 100 dòng tiếp theo nằm ở đâu.

Cookbook gọi hai cách này là `DirectLimit` và `TruncatedLimit`. Với `DirectLimit`, API đặt giới hạn ngay trong query gửi xuống engine, chẳng hạn `LIMIT` trong SQL, `$top`/max page size của OData, `first` của GraphQL hoặc `rows` của Solr. Tên và semantics tùy backend; đây là ví dụ của sách, không phải một cú pháp chung cho mọi API. Với `TruncatedLimit`, service lấy collection rồi cắt tại ranh giới API nếu backend không hỗ trợ giới hạn. Cách sau chỉ giảm payload gửi ra ngoài: backend vẫn có thể đã đọc, tính toán, truyền và giữ toàn bộ kết quả trong bộ nhớ. Khi cần bảo vệ database hoặc dependency, phải giới hạn ngay tại tầng có thể ngăn phần việc tốn kém.

Response nên nói chính sách nào đã áp dụng và liệu kết quả có bị cắt. Chẳng hạn, `limit.applied: 100` và `truncated: true` giúp consumer phân biệt một kết quả đầy đủ có đúng 100 dòng với một kết quả bị chặn ở 100 dòng. Nếu trả tổng số, hãy ghi rõ đó là tổng chính xác hay ước tính; việc biết rằng có thêm kết quả không đồng nghĩa API đã cung cấp cách lấy trang sau. Cookbook minh họa metadata `Q-Status`, `Q-Returned` và `Q-Count`; các tên `Q-*` đó là ví dụ riêng của sách, không phải header hay quy ước HTTP chuẩn. Metadata công khai nên mô tả hợp đồng của API, không phơi tên query nội bộ hoặc chi tiết engine.

### Một màn hình chậm có thể là chuỗi nhiều request nhỏ

Hình 13.3 trong *The Design of Web APIs* lần theo màn hình trang chủ ngân hàng. API đọc danh sách owner, rồi lần lượt đọc từng owner và account, sau đó lấy từng trang giao dịch và đọc tiếp từng transaction. Các dòng dữ liệu đầu tương đối nhẹ; phần đọc 100 transaction riêng lẻ là đoạn nặng nhất: sách minh họa 400–11.400 ms và khoảng 630 KB chỉ cho nhóm lần đọc đó. Vì các bước phụ thuộc nhau, tổng thời gian chờ còn bị cộng dồn qua nhiều lượt mạng. Hãy xem các con số là một trace minh họa trong sách, không phải benchmark dự đoán hệ thống khác.

Hình 13.4 đổi shape của các operation: list owners và accounts mang theo phần tóm tắt cần cho màn hình; transaction được lấy bằng một list có page size lớn hơn thay vì gọi đọc từng record. Trong trace, các list trả khoảng 20 KB owner, 55 KB account và 560 KB transaction. Số round trip giảm mạnh, nhưng payload vẫn khoảng 0,6 MB; đổi nhiều request lấy một response lớn không tự làm dữ liệu trở nên rẻ.

Page size 100 và mức trung bình 33 transaction mỗi tháng mà sách nêu thuộc workload của ví dụ, không phải mặc định nên sao chép. Hãy chọn giới hạn từ nhu cầu màn hình, phân bố dữ liệu, độ lớn response và khả năng xử lý của client.

### Chọn representation trước khi chỉ tăng kích thước trang

Chương 13 tiếp tục giảm response volume bằng cách chọn model tóm tắt hoặc đầy đủ, chỉ trả các field client được phép cần, bỏ body của thao tác tạo/cập nhật khi consumer không dùng, hoặc chuyển nhãn lặp lại sang một lookup operation có thể cache. Sách dùng code giao dịch <code>123</code> với nhãn “Restaurant” làm ví dụ: một endpoint tổng quát như <code>GET /codes/transaction-category/values</code> trả nhãn theo code; endpoint chuyên biệt <code>GET /transaction-categories</code> có thể thêm icon cùng nhãn ngắn/dài để UI chọn theo chỗ trống. Tách lookup giúp tránh gửi lại cùng nhãn trong từng transaction response và cho phép tái sử dụng/caching. Đổi lại, transaction riêng lẻ ít sẵn sàng để hiển thị hơn: client phải gọi thêm endpoint rồi ghép code với nhãn. Cân nhắc cách này khi dữ liệu lặp lại trên nhiều response và phần payload/công việc tiết kiệm được đáng giá hơn lượt mạng mới. Mỗi lựa chọn đổi một phần hợp đồng: thêm biến thể representation, query parameter hay một lượt gọi. Bắt đầu từ dữ liệu màn hình thật sự dùng; nếu client phải gọi từng item chỉ để dựng danh sách, model tóm tắt trong list có thể giảm cả lượt mạng lẫn dữ liệu. Chi tiết về model, field allowlist và các kiểu chọn response nằm trong [bài về data model và schema API](/vi/notes/go/api-data-models-json-and-schemas/).

Chọn page size từ nhu cầu của người dùng và kích thước thật của mỗi item. Sách lấy trung bình 33 giao dịch một tháng làm lý do ví dụ cho mức tối đa 100; đây không phải con số mặc định. Nếu người dùng chỉ cần ít hơn, cho phép trang nhỏ hơn. Nếu họ cần danh sách dài, vẫn phải giới hạn dữ liệu và đo thời gian, byte, database work cùng mức đồng thời. Các giới hạn truy vấn trong mục này xử lý phần chi phí đó; [thiết kế API theo use case](/vi/notes/go/api-capabilities-use-cases-and-resources/) giải thích vì sao response list nên chứa đúng phần dữ liệu giao diện cần.

## 14. Đừng coi tổng số kết quả là metadata miễn phí

Nhiều giao diện muốn hiện “1–25 trong 83.412 đơn”. Để trả total_count, database thường phải đếm toàn bộ các dòng thỏa filter, kể cả khi chỉ cần 25 dòng. Với một filter chọn lọc tốt, con số này có thể rẻ; với query lớn hoặc dữ liệu phân tán, nó có thể gần như một truy vấn đầy đủ khác.

Nếu người dùng chỉ cần nút “Xem thêm”, không cần tính tổng chính xác. Lấy page_size + 1 dòng: trả tối đa page_size, giữ thêm dòng dư để biết có trang sau, rồi tạo cursor từ dòng cuối **đã trả**. Ví dụ yêu cầu 25, truy vấn lấy 26; nếu có 26 thì còn trang tiếp theo. Dòng thứ 26 không được dùng làm cursor, nếu không lần sau sẽ bỏ qua nó.

Nếu sản phẩm cần tổng, hãy nói nó là chính xác hay ước tính, tại thời điểm nào, và có thể chậm hoặc vắng mặt trong một số chế độ. Metadata hữu ích không nhất thiết phải hoàn hảo đến từng dòng nếu hợp đồng diễn đạt đúng độ chính xác.

## 15. Metadata phải giúp client tiếp tục, không làm lộ máy bên trong

Một response có thể giữ dữ liệu và điều khiển trang tách biệt:

~~~json
{
  "data": [
    { "id": "O-105", "status": "shipping" },
    { "id": "O-104", "status": "paid" }
  ],
  "page": {
    "size": 2,
    "has_more": true,
    "next_cursor": "eyJ2IjoxLC..."
  },
  "sort": ["created_at:desc", "id:desc"],
  "filters": {
    "customer_id": "c-42",
    "status": "shipping"
  }
}
~~~

Các field là quy ước của API này. Có thể chọn next_cursor làm tín hiệu duy nhất: không có token nghĩa là hết trang. Nếu đồng thời trả has_more, hai field phải nhất quán. Ghi page size hiệu lực và sort mặc định giúp người gọi hiểu server đã áp dụng điều gì.

### Metadata truy vấn có thể trả lời những câu hỏi khác nhau

Recipe 6.5 phân biệt metadata mô tả lần chạy truy vấn với chính các bản ghi trả về. Những trường `q-*` dưới đây là tên minh họa của tác giả, không phải header HTTP hay chuẩn metadata bắt buộc:

| Trường minh họa | Điều nó nói cho consumer biết | Giới hạn cần giữ rõ |
| --- | --- | --- |
| `q-status` | Truy vấn đã hoàn tất hay bị dừng, hết thời gian, hoặc cần sửa điều kiện. | Đây không phải mã trạng thái lỗi HTTP. Một response HTTP lỗi vẫn dùng status code và error body riêng. |
| `q-sent` | Query mà client gửi lên, giúp người dùng kiểm tra và service xác nhận đã parse đúng. | Có thể chứa dữ liệu nhạy cảm; không echo hay lưu trữ nguyên văn nếu không có lý do và chính sách bảo vệ. |
| `q-executed` | Dạng query mà service thực sự gửi xuống tầng lưu trữ sau khi chuyển đổi. | SQL, tên bảng và biểu thức nội bộ có thể tạo rủi ro bảo mật và khóa consumer vào công nghệ backend. |
| `q-returned` | Số bản ghi có trong response hiện tại. | Đây có thể chỉ là một trang, không phải tổng số dòng khớp query. |
| `q-count` | Ước lượng số bản ghi khớp trên toàn bộ tập kết quả. | Ghi rõ nó là ước lượng hay chính xác và ở phạm vi nào; phép đếm chính xác có thể tốn gần bằng một truy vấn riêng. |
| `q-seconds` | Thời gian tầng service dùng để thực thi truy vấn, hữu ích cho chẩn đoán. | Không xem nó như cam kết latency; chỉ công khai nếu consumer có thể dùng thông tin đó. |
| `q-datetime` | Thời điểm truy vấn được chạy, hữu ích khi kết quả được cache hoặc xem lại sau này. | Phải phân biệt lúc tạo cache, lúc thực thi và lúc response được gửi nếu chúng khác nhau. |
| `q-score` | Độ liên quan do search engine cung cấp cho kết quả. | Chỉ trả khi có ý nghĩa với consumer; cần giải thích phạm vi hoặc cách đọc điểm. |
| `q-source` | Nguồn dữ liệu tham gia tạo kết quả. | Có thể tiết lộ hệ thống nội bộ hoặc buộc client biết topology; chỉ công bố khi nguồn đó là một phần có chủ ý của contract. |
| `q-suggest` | Gợi ý thêm/bớt field hoặc thu hẹp khoảng khi kết quả quá nhiều hoặc không có dòng nào. | Gợi ý phải tuân theo quyền và ngữ pháp query mà API hỗ trợ. |
| `q-location` | Link tới truy vấn đã lưu để xem lại kết quả hoặc chạy lại cùng tham số. | Link không thay thế xác thực; cần định nghĩa quyền sở hữu, thời hạn lưu và việc chạy lại có lấy dữ liệu mới hay giữ kết quả cũ. |

Không phải response nào cũng cần tất cả các trường này. Chọn metadata theo việc consumer cần quyết định tiếp theo: tiếp tục trang, điều chỉnh filter, kiểm tra chất lượng kết quả hay mở lại một query đã lưu. Cùng một lần chạy có thể đặt vài giá trị nhỏ trong header hoặc body, còn metadata lớn có thể ở một resource riêng được liên kết từ response. Có thể kết hợp các cách đó. Nếu consumer cần lưu hoặc chạy lại query, hãy thiết kế query resource với identity, quyền và vòng đời rõ ràng như mục 20.

Các tên `q-*` là convention của ứng dụng; Cookbook lưu ý chúng không phải tên header hay link relation đã đăng ký rộng rãi. Hãy định nghĩa chúng trong tài liệu API và chỉ đưa ra phần consumer cần. Phía service vẫn phải giới hạn số dòng, thời gian và chi phí, kể cả khi response có metadata để giải thích truy vấn. Đừng biến metadata thành nơi gửi SQL đã chạy, thống kê debug nội bộ, hostname hay địa chỉ shard.

Một lựa chọn HTTP là gửi liên kết trang kế tiếp trong header Link với quan hệ rel="next". Dù dùng body metadata hay link header, liên kết/token phải giữ đúng filter, sort và phạm vi cần thiết. Đừng trả actual_query_executed, tên bảng, host database, địa chỉ shard hoặc biểu thức nội bộ chỉ để cho metadata “đầy đủ”. Những chi tiết này có thể lộ dữ liệu triển khai và khiến client phụ thuộc vào backend.

Một URL trang kế tiếp cho server quyền đổi cách phân trang bên dưới mà không buộc client tự tính `page`, `offset` hay cursor. Client cứ theo link như một phần của contract. Link rỗng hoặc không tồn tại có thể báo đã hết danh sách. Nếu API hiện trả cả collection nhưng sau này cần chia trang, hãy thêm continuation theo cách giữ tương thích; đừng âm thầm cắt response rồi để client cũ tưởng dữ liệu đã đầy đủ.

### Metadata ghi lại chính sách danh sách đã áp dụng

Giả sử danh sách giao dịch mặc định có 40 mục mỗi trang, sắp xếp ngày giảm dần. Caller gửi thêm `amount >= 100`, `amount < 400`, ngày `2024-03-06` và category `restaurant`; response có thể mô tả dữ liệu cùng các điều kiện thực tế đã áp dụng:

~~~json
{
  "data": [{ "id": "T-817", "amount": 145, "currency": "EUR" }],
  "metadata": {
    "pagination": { "page": 1, "size": 40, "last": 10, "elements": 398 },
    "sort": [{ "name": "date", "direction": "desc" }],
    "filters": [
      { "name": "amount", "range": { "min": 100, "exclusiveMax": 400 } },
      { "name": "date", "value": "2024-03-06" },
      { "name": "category", "enum": ["restaurant"] }
    ]
  }
}
~~~

`data`, `metadata`, `last` và `elements` là tên trong contract ví dụ, không phải cấu trúc JSON bắt buộc của HTTP. Nếu `page` bắt đầu từ 1, `last: 10` có nghĩa trang cuối là trang 10; `elements: 398` có nghĩa filter hiện khớp 398 giao dịch. Khi caller không gửi `page` hoặc `sort`, metadata vẫn có thể ghi giá trị mặc định đã dùng. Client biết mình đang xem 40 giao dịch đầu theo ngày mới nhất trước, thay vì phải đoán.

Tổng số phần tử có thể cần một phép đếm tốn kém. Chỉ trả `elements` nếu sản phẩm cần con số đó và backend có thể cung cấp với độ chính xác, thời điểm và chi phí đã xác định. Nếu không, bỏ tổng hoặc ghi rõ đó là ước lượng; cũng đừng trả `last` nếu nó phụ thuộc một tổng mà API không tính. Metadata ghi lại filter và sort nhưng không khóa dataset thành snapshot: giao dịch mới vẫn có thể làm trang sau thay đổi.

### Cùng nhóm operation danh sách nên có ngữ pháp query nhất quán

Khi nhiều operation trả các collection có cách dùng tương tự, hãy để consumer gặp cùng một bộ quy tắc: tên filter có cùng nghĩa, cú pháp sort được diễn giải như nhau, page size có cùng đơn vị và giới hạn, metadata nói rõ các giá trị đã áp dụng. Chẳng hạn, trang tìm bài tập có thể nhận `exerciseType`, `fromDate`, `toDate`, `page` và `pageSize`; nếu bài tập, giao dịch và đơn hàng đều có phân trang, đừng bắt client học `pageSize`, `limit` và `count` như ba khái niệm khác nhau nếu chúng làm cùng một việc.

Mỗi collection chỉ cần nhận những filter có ý nghĩa với resource đó. Một filter chỉ có ý nghĩa khi nó trả lời câu hỏi hợp lệ trên resource đó; filter không hỗ trợ nên được báo rõ, không được âm thầm bỏ qua. Hãy giữ thứ tự ổn định bằng tie-breaker duy nhất, giới hạn page size, và trả `200` với collection rỗng khi không có phần tử khớp. Metadata nên ghi lại sort, filter và kích thước trang hiệu lực để consumer hiểu response đã được tạo theo chính sách nào.

Bài tập chương 9 minh họa một request tìm bài tập bằng `POST /fitness/tracking/summary/exercises?user=5678`, ngày bắt đầu/kết thúc và loại bài tập tùy chọn. Nếu đây là thao tác đọc thuần với bộ lọc gọn, hãy cân nhắc một collection `GET`, đặt user scope ở path và điều kiện tìm kiếm ở query, chẳng hạn `GET /users/5678/exercises?type=walking&fromDate=2024-12-20&toDate=2024-12-23`. Khi tiêu chí lớn, cần lưu để chạy lại hoặc vượt giới hạn query thông thường, hãy chọn query resource hay cơ chế truy vấn được API công bố; method cần phản ánh cách consumer dùng operation. Dù chọn cách nào, hãy giữ cùng semantics phân trang cho các collection cùng loại và cho biết date-only được hiểu theo timezone, biên ngày nào.

Lời giải ở Appendix 18 yêu cầu so request với response, nhưng bản thân ví dụ có vài chỗ không khớp. Listing A.18 ở p538 đặt `userId` trong path `/users/5678/exercises`; phần giải thích ở p539 lại nói `userId` là query parameter bắt buộc và đề nghị chuyển nó vào path nếu SME xác nhận đó là phạm vi resource. Listing cũng gửi `fromStartTime` và `toEndTime` với giá trị chỉ có ngày, trong khi phần giải thích nói `fromStartDate` và `endDate`, đề xuất `fromStartDate`/`toEndDate`, rồi mô tả request dùng hậu tố `Date` cùng UNIX timestamp còn response dùng `startTime`/`endTime` theo ISO 8601. Vì vậy không nên chép listing và lời giải thành một contract thống nhất: tên field, vị trí `userId` và kiểu thời gian trong sách chưa đồng bộ.

Khi thiết kế thật, trước tiên quyết định bộ lọc biểu diễn **ngày lịch** hay **thời điểm**. Với ngày lịch, tên như `fromDate`/`toDate` cần đi cùng quy tắc timezone, biên đầu/cuối và mặc định được công bố; với thời điểm, dùng cặp tên như `fromTime`/`toTime` và một format có timezone nhất quán với `startTime`/`endTime` trong response. Đặt `userId` ở path nếu operation thực sự đọc collection thuộc về một user; nếu nó chỉ là một filter trên collection rộng hơn, để nó ở query. Ngày có thể bắt buộc hoặc có mặc định như mười ngày gần nhất hay tuần hiện tại. Nếu response có duration và distance, tránh chuỗi mơ hồ như `45 minutes` hay `3 kilometers`: dùng duration ISO 8601 như `PT45M`, và một giá trị kèm đơn vị như `{ "value": 3, "unit": "km"}`. Lời giải cũng yêu cầu operation hỗ trợ pagination, có thể cả sorting, và metadata phải mô tả các lựa chọn đã áp dụng; chỉ thêm khả năng mà sản phẩm thật sự cần.

## 16. Danh sách rỗng khác với tài nguyên không tồn tại

Một collection hợp lệ có thể không có phần tử nào khớp:

~~~http
HTTP/1.1 200 OK
Content-Type: application/json
~~~

~~~json
{"data":[],"page":{"size":25,"has_more":false}}
~~~

Endpoint đang trả lời rằng “collection này tồn tại, nhưng hiện không có dòng thỏa filter”. 404 Not Found thường phù hợp hơn khi một tài nguyên riêng lẻ không tồn tại, chẳng hạn /orders/O-999. Dùng 404 cho list trống dễ khiến client hiểu sai phạm vi của lỗi.

Tham số sai cú pháp hoặc filter không được hỗ trợ lại là vấn đề của request, không phải một kết quả rỗng. Lỗi cú pháp thường được biểu diễn bằng 400; nếu cú pháp đúng nhưng nội dung query không xử lý được theo contract, API có thể chọn 422. Hãy trả lỗi theo hợp đồng đã định, giải thích tên tham số hoặc giá trị nào cần sửa, nhưng không đưa SQL hay chi tiết nội bộ vào body. Kết thúc cursor bình thường cũng không phải lỗi: trả trang cuối, không có next cursor.

Recipe 6.6 kiểm tra cùng ranh giới này bằng bốn tình huống. Collection query hợp lệ nhưng không có dòng khớp vẫn trả `200 OK` cùng collection rỗng; metadata có thể ghi trạng thái thành công và số kết quả bằng 0. Nếu URI nhắm tới một resource đơn lẻ không tồn tại, chẳng hạn `/persons/p-42`, lúc đó `404 Not Found` phù hợp. Filter sai như một thuộc tính mà API không hỗ trợ là lỗi client; ví dụ của sách trả `400`, còn API có thể chọn `422` nếu contract của nó phân biệt cú pháp với ngữ nghĩa. Nếu service hợp lệ không thể lấy dữ liệu vì upstream lỗi hoặc timeout, đó là lỗi phía server; `504` chỉ phù hợp khi API thực sự đang đóng vai gateway/proxy chờ upstream. Body lỗi có thể dùng Problem Details và metadata chẩn đoán đã được chọn lọc, nhưng không được tiết lộ topology, SQL hay chi tiết lưu trữ. Nếu service bên dưới trả `404` cho danh sách không có dòng, adapter của API nên ánh xạ lại theo contract collection thay vì để lỗi của backend làm đổi nghĩa endpoint công khai.

Đây là ví dụ của một cuốn sách, không phải bảng status thay thế cho [bài thiết kế lỗi API](/vi/notes/go/api-errors-and-problem-details/). Tách rõ request HTTP sai, query hợp lệ không có kết quả, resource riêng lẻ không tồn tại và service tạm thời không phục vụ được.

## 17. Đọc query parameter có kiểm soát trong Go

HTTP query là dữ liệu do caller gửi. Trước khi chạm database, handler cần phân tích cú pháp, kiểm tra số lần xuất hiện, parse kiểu và xác thực giới hạn. url.ParseQuery báo lỗi khi query không hợp lệ; còn Values.Get chỉ trả về giá trị đầu tiên nếu một key xuất hiện nhiều lần, nên dùng Get một mình có thể che input mơ hồ.

~~~go
values, err := url.ParseQuery(r.URL.RawQuery)
if err != nil {
    writeBadQuery(w, "Query string không hợp lệ.")
    return
}

sizes := values["page_size"]
if len(sizes) > 1 {
    writeBadQuery(w, "page_size chỉ được xuất hiện một lần.")
    return
}

pageSize := 25 // default công bố trong hợp đồng
if len(sizes) == 1 {
    n, err := strconv.Atoi(sizes[0])
    if err != nil || n < 1 {
        writeBadQuery(w, "page_size phải là số nguyên dương.")
        return
    }
    if n > 100 {
        n = 100
    }
    pageSize = n // maximum công bố trong hợp đồng
}
~~~

Ví dụ minh họa boundary parsing, không phải một hàm hoàn chỉnh cho mọi API. Filter lặp có thể hợp lệ nếu hợp đồng nói rõ; page_size trùng thường nên bị từ chối vì không có cách hiển nhiên để chọn một. Nếu query string cần dữ liệu nhạy cảm hoặc biểu thức lớn, cân nhắc một giao diện riêng thay vì nhét thêm nội dung vào URL.

Handler chịu trách nhiệm kiểm tra định dạng request; service/usecase áp dụng các quy tắc nghiệp vụ và quyền truy cập; repository biến các filter đã được kiểm tra thành truy vấn an toàn. DTO của response chỉ chứa dữ liệu. Không đưa logic build query và kiểm tra quyền vào model.

## 18. Dùng parameter cho giá trị, allowlist cho tên cột

SQL placeholder bảo vệ **giá trị** filter; nó không thay thế tên cột hoặc từ khóa sort. Vì vậy không nối trực tiếp sort từ request vào SQL:

~~~go
sortColumns := map[string]string{
    "created_at": "o.created_at",
    "total":      "o.total_amount",
}

column, ok := sortColumns[requestedSort]
if !ok {
    return ErrUnsupportedSort
}

direction := "DESC"
if requestedDirection == "asc" {
    direction = "ASC"
} else if requestedDirection != "" && requestedDirection != "desc" {
    return ErrUnsupportedSort
}

// column và direction chỉ đến từ allowlist/nhánh đã xác thực.
query := "SELECT o.id, o.created_at, o.total_amount FROM orders o " +
    "WHERE o.tenant_id = $1 ORDER BY " + column + " " + direction + ", o.id DESC LIMIT $2"
rows, err := db.QueryContext(ctx, query, tenantID, pageSize+1)
~~~

Với cursor tiếp theo, phần WHERE phải thêm điều kiện ranh giới tương ứng với cùng thứ tự; mọi giá trị cursor tiếp tục là SQL argument, không được ghép thành text. Mỗi database driver có quy tắc placeholder riêng, nên $1 trong ví dụ là phong cách PostgreSQL, không phải cú pháp chung của mọi driver.

QueryContext nhận context để deadline và hủy request có thể truyền xuống database driver. Điều đó giúp kiểm soát thời gian khi client ngắt kết nối; nó không thay thế statement timeout, connection budget hoặc xác nhận nghiệp vụ về việc truy vấn có thể bị hủy tức thời hay không.

## 19. Cursor và index phải cùng mô tả một thứ tự

Nếu API lọc theo tenant, lọc status, rồi sắp xếp theo created_at DESC, id DESC, một index phù hợp có thể bắt đầu bằng các cột lọc thường dùng và tiếp tục bằng các cột sort. Thứ tự cụ thể phụ thuộc selectivity, kiểu truy vấn, database và dữ liệu thực; không có một index “cho mọi filter”.

Ví dụ trong PostgreSQL có thể xem xét index trên (tenant_id, status, created_at DESC, id DESC) nếu các truy vấn chính luôn dùng tenant và status như vậy. Nếu status là tùy chọn, planner có thể cần index khác. Hãy đối chiếu query plan và workload trước khi thêm index: index mới tốn đĩa, bộ nhớ và làm INSERT/UPDATE/DELETE đắt hơn.

Cursor pagination thường tận dụng index để tiếp tục từ khóa sort cuối, nhất là ở phần sâu. Điều này không bảo đảm mọi truy vấn cursor luôn nhanh: filter phức tạp, data skew, join, collation hoặc index không khớp vẫn có thể làm database xử lý nhiều hàng. Offset sâu có thể tốn vì phải đi qua các dòng bị bỏ qua; keyset tránh đếm vị trí nhưng có thể không hỗ trợ nhảy tùy ý đến trang 100.

## 20. GET, body truy vấn và HTTP QUERY

Với filter/sort/page vừa phải, GET cùng query parameters là giao diện đơn giản: URL có thể bookmark, chia sẻ và dùng trong cache thông thường. Tuy nhiên URI có giới hạn thực tế qua browser, proxy và server; query nhạy cảm còn có thể xuất hiện trong access log, lịch sử hoặc telemetry. Không nên để bí mật trong URL.

Không nên chỉ đổi sang POST /orders/search rồi mặc định mọi trung gian sẽ hiểu đây là một truy vấn chỉ đọc, có thể retry hoặc cache như GET. Từ năm 2026, [RFC 10008 định nghĩa HTTP QUERY](https://www.rfc-editor.org/rfc/rfc10008.html): method này mang query trong request body và được định nghĩa là safe, idempotent; media type chỉ rõ định dạng query. RFC cũng quy định điều kiện cache và header Accept-Query. Hỗ trợ thực tế của proxy, gateway, framework và browser vẫn cần kiểm tra; request cross-origin từ browser cần CORS preflight vì QUERY không nằm trong nhóm method safelisted.

QUERY phù hợp hơn khi một query thật sự lớn hoặc có cấu trúc không tiện biểu diễn trong URI và server chủ động công bố dạng nội dung nó hiểu. Nó không phải lý do để phơi SQL tùy ý cho mọi client. Hãy phân quyền, giới hạn cú pháp và chi phí, giữ API độc lập với database, và tránh log nội dung nhạy cảm. Body ít có khả năng bị ghi log hơn URI nhưng không tự biến thành bí mật.

### Media type gọi tên cú pháp query; method vẫn giữ semantics riêng

`Content-Type` cho server biết body request được viết theo định dạng nào; `Accept` cho biết client muốn nhận representation kết quả nào. Chúng giải quyết hai chiều khác nhau. Ví dụ, client có thể gửi một query dạng SQL với `Content-Type: application/sql` nhưng yêu cầu kết quả JSON qua `Accept: application/json`. Header media type chỉ giúp chọn parser và cách diễn giải body; nó không cấp quyền, không giới hạn truy vấn, và không khiến SQL an toàn.

Recipe 6.7 dùng media type để nhận các ngôn ngữ query có sẵn thay vì tự xây một query language hoàn chỉnh. Tác giả minh họa `application/sql`, cùng những chuỗi `application/prs.*+json` cho Solr, OData và GraphQL. Các chuỗi `prs.*` là ví dụ của tác giả trong ấn bản này, không nên coi là chuẩn phổ quát; khi thiết kế API thật, kiểm tra registry và mức hỗ trợ của client trước khi chọn media type. Hiện IANA liệt kê `application/sql` và dẫn RFC 6922; RFC đó là tài liệu Informational chứ không phải Internet Standard, đồng thời cảnh báo nội dung SQL có thể để lộ thông tin tài khoản/cấu trúc database và khác nhau giữa các implementation. Vì vậy đừng mở cổng chạy SQL thô cho caller không tin cậy chỉ vì body đã có `Content-Type`.

Cách cookbook minh họa dùng `POST` hoặc `PUT` để gửi query và có thể lưu nó thành resource; đây là một cách thiết kế operation/resource, không phải HTTP `QUERY`. HTTP `QUERY` ở đoạn trên là method riêng cho request query có body với semantics safe/idempotent. Nếu dùng `PUT` để tạo resource query có tên, định nghĩa precondition, owner, quyền, thời hạn, phản hồi và quan hệ với resource kết quả. Một query resource và một result resource có thể là hai tài nguyên: một lưu query, một trả kết quả đã tạo hoặc được chạy lại. Client nên theo `Location`/link và media type mà API công bố, thay vì tự suy ra backend sẽ thực thi ngôn ngữ nào.

Dù dùng một ngôn ngữ đã có hay query language riêng, provider vẫn phải có allowlist capability, phân quyền theo tenant/resource, giới hạn số dòng và thời gian, kiểm tra chi phí, và không trả lại nội dung query đã thực thi hoặc lỗi storage cho người không được phép. SQL hợp lệ về cú pháp vẫn có thể quá đắt hoặc vượt quyền. Với filter phổ biến, GET cùng query parameter nghiệp vụ hữu hạn vẫn thường dễ hiểu và dễ được hạ tầng hỗ trợ hơn.

### Adapter query giữ hợp đồng ổn định khi backend thay đổi

Các ví dụ trên cùng một resource query dùng nhiều cú pháp: Solr chọn `id`, `name`, `city` rồi lọc `city:ville`; OData dùng `$select` và `$filter`; GraphQL gửi một document với selection set cho biết field cần trả. Chúng là representation khác nhau. Vì vậy client và server cần thống nhất media type, phiên bản cú pháp, schema, cách báo lỗi và tập thao tác mà query được phép làm. Các tên `application/prs.*` trong sách là ví dụ của tác giả trong ấn bản này; đừng coi đó là tên đã đăng ký hay dùng được rộng rãi.

Cookbook viết rằng quy tắc OData “4.1” thay đổi đáng kể so với ví dụ theo 4.0. Đối chiếu với OASIS thêm một sắc thái: phiên bản chuẩn được gọi là 4.01, và OASIS mô tả nó là bản tăng cường có tính tương thích cao; một service 4.01 tuân chuẩn vẫn hỗ trợ client 4.0. Bản 4.01 có thêm query features và cú pháp giản lược, nên client vẫn phải kiểm tra capability và version mà service công bố. Tính đến 27/11/2026, trang OASIS ghi OData 4.02 ở giai đoạn Committee Specification 01, công bố ngày 20/10/2026; đây chưa phải OASIS Standard. Vì thế, đừng suy từ câu trong sách rằng 4.0 và 4.01 không tương thích. Bài học thiết kế là adapter phải biết chính xác cú pháp mà API nhận và engine hiện tại hỗ trợ.

Có thể hình dung đường đi như sau: đọc `Content-Type` → parse theo ngôn ngữ/version đã công bố → kiểm tra schema, quyền và giới hạn → adapter chuyển thành biểu thức mà engine hiểu → chạy query → tạo representation theo `Accept`. GraphQL định nghĩa document, schema và selection; OData định nghĩa model cùng query options; còn transport, method, quyền và giới hạn vẫn thuộc contract của service. `Content-Type` tự nó không làm query an toàn.

Tách lớp query khỏi storage giúp API giữ nguyên khi thay đổi cách lưu: contract nhận SQL chẳng hạn vẫn có thể được triển khai trên dữ liệu file-based nếu service có adapter phù hợp. Ngược lại, dùng trực tiếp cú pháp của database hay engine cũng có thể hợp lý khi muốn công khai chính sự phụ thuộc đó và chấp nhận ràng buộc nâng cấp. Adapter có chi phí thật: media type, endpoint, parser, bước chuyển đổi, kiểm thử tương thích và hỗ trợ nhiều version. Hãy cân nhắc chi phí ban đầu với lợi ích giữ contract ổn định hoặc hỗ trợ nhiều ngôn ngữ trên cùng nguồn dữ liệu. SPARQL là ví dụ trong sách về ngôn ngữ được thiết kế để dùng qua HTTP. Đừng tự tạo một query language khác nếu sản phẩm không có lý do rõ và đội ngũ không thể duy trì nó. Dù dùng cú pháp nào, vẫn cần allowlist khả năng, giới hạn thời gian/kết quả và xác thực quyền truy cập; cú pháp có kiểu không tự làm query an toàn.

### Query resource phù hợp khi cần lưu và chạy lại

Một lựa chọn khác là lưu query như một resource có identity ổn định: client tạo hoặc cập nhật `/queries/{id}` bằng phần query, sau đó gọi `GET` lên URI đó để chạy lại query và nhận kết quả. API có thể cung cấp URI riêng cho việc quản lý resource (xem, sửa, xóa, chia sẻ) và URI chạy query; client cần theo đúng liên kết và quyền mà server công bố. Đây là pattern dùng resource và HTTP GET, không phải một tính năng mà HTTP tự cấp cho mọi query body.

Pattern này hợp với query dài, có cấu trúc phức tạp hoặc cần được lưu để dùng lại. Khác với HTTP `QUERY`, query resource có vòng đời, owner, retention và thao tác quản lý. Hãy xem query là input không đáng tin: xác thực cú pháp, giới hạn chi phí, kiểm tra quyền ở mỗi lần chạy và không coi ID khó đoán là authorization. Nếu query kết quả thay đổi theo người dùng hoặc dữ liệu nguồn, cache policy phải xét đúng identity, trạng thái dữ liệu và freshness; xem [bài cache và conditional request](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

Một resource có thể giữ identifier/URL, query gốc, mô tả, tag, owner, thời điểm tạo/sửa/lần chạy gần nhất và policy cache kết quả. Collection query cũng cần operation để list, filter, cập nhật, xóa và tùy chọn chia sẻ; nếu URL thực thi khác URL quản lý thì phải công bố rõ cả hai. Query tạm hết hạn hoặc bị xóa không còn chạy được; hãy định nghĩa response hết hạn, thời gian lưu và quyền của owner thay vì để lộ hoặc giữ query vô thời hạn.

Recipe 7.14 cho thấy lý do tách hai bước. Client gửi một query dài trong body của request tạo/cập nhật resource; trong ví dụ, `PUT` lưu query và service vừa lưu vừa chạy nó, rồi trả kết quả cùng metadata như query đã nhận, thời điểm, trạng thái, thời gian chạy và số dòng. Lần sau, `GET` tới URI thực thi chạy lại cấu hình đã lưu và trả kết quả hiện tại. Vì dữ liệu nguồn có thể đổi, đây không nhất thiết là snapshot giống hệt lần đầu; contract phải nói rõ “replay” có nghĩa chạy lại hay đọc lại kết quả đã lưu.

Các metadata mà Cookbook nêu gồm `identifier`, URI, `resourceQuery`, `cacheTTL`, `cachingDirectives`, mô tả, owner, tag, thời điểm tạo/sửa và lần chạy gần nhất. Đây là thuộc tính của pattern, không phải field bắt buộc của HTTP. `cacheTTL` mô tả ý định lưu kết quả ở phía client; response thực tế vẫn cần cache header hợp lệ. Phần cache nằm trong [bài cache và conditional request](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

### Quản lý query collection và tách quyền theo action

Ở phần tiếp theo của Recipe 7.14, collection có thể công bố action `list`, `filter`, `update`, `remove`, và tùy chọn `share`. Link có thể nằm trong representation hoặc trong HTTP `Link`; response ví dụ chỉ đưa link `share` cho caller được phép chia sẻ nhưng không được xem toàn bộ danh sách, sửa hay xóa query. Đây là cách biểu diễn affordance theo quyền, không thay kiểm tra authorization ở mỗi request. Server vẫn phải xác thực quyền đọc/chạy/sửa/xóa/chia sẻ trên từng resource; biết URI hoặc nhận được link không tự cấp quyền.

URI dùng để thực thi query và URI dùng để quản lý query có thể khác nhau. Cookbook minh họa cách gắn action vào URI resource hoặc tách, chẳng hạn collection `/queries/list` với execution URI `/queries/{id}`. Đây là lựa chọn trong hợp đồng ứng dụng; client nên theo link server trả về thay vì tự ghép action vào URL. Nếu không cần lưu, list, sửa hay chia sẻ query, service có thể tạo URI tạm để chạy một lần rồi xóa sớm; ví dụ sách trả `410 Gone` khi URI tạm không còn. Dùng 410 khi service biết resource đã bị gỡ vĩnh viễn; nếu không biết tình trạng đó, HTTP dùng 404.

Chia sẻ làm query dễ tái sử dụng nhưng không có nghĩa người nhận được sửa query gốc. Nếu họ cần tùy biến, action copy tạo resource độc lập giúp tránh thay đổi ngoài ý muốn cho những người đang dùng query nguồn. Quyền xem, chạy, chỉnh sửa, xóa và sao chép cần được nêu riêng; việc hiển thị link `share` không làm query hay kết quả trở thành public/cacheable. Phần cache của response chạy query vẫn phải xét dữ liệu và caller như ở note cache.

## 21. Theo dõi một lần duyệt danh sách đơn

Giả sử đơn được sắp theo created_at DESC, id DESC, page size bằng 2. Một vài đơn có cùng timestamp:

| Đơn | created_at | id |
| --- | --- | --- |
| O-105 | 10:02 | O-105 |
| O-104 | 10:02 | O-104 |
| O-103 | 10:02 | O-103 |
| O-102 | 10:01 | O-102 |
| O-101 | 10:00 | O-101 |

Trang đầu trả O-105 và O-104. Token lưu (10:02, O-104). Trước khi trang hai được gọi, O-106 được tạo lúc 10:03:

| Bước | Offset OFFSET 2 | Cursor sau (10:02, O-104) |
| --- | --- | --- |
| Trước khi có đơn mới | O-103, O-102 | O-103, O-102 |
| Sau khi O-106 vào đầu danh sách | O-104, O-103 | O-103, O-102 |

Offset lặp O-104 vì một dòng mới chen trước vị trí đã đếm. Cursor tiếp tục bằng điều kiện sort nhỏ hơn ranh giới cuối, nên không lặp dòng cũ. Việc có O-106 trước cursor cũng có nghĩa lần duyệt này có thể không thấy đơn mới đó. Điều này ổn nếu giao diện đang duyệt tiếp; không ổn nếu nghiệp vụ yêu cầu bản chụp chính xác.

Nếu bỏ id khỏi sort và token, ba đơn cùng timestamp không có thứ tự xác định. Server có thể trả O-105 và O-104 trang đầu, rồi truy vấn “timestamp nhỏ hơn 10:02” sẽ nhảy qua O-103. Vì vậy cursor cần toàn bộ sort key và khóa cuối cùng phải phân biệt từng dòng.

## 22. Chọn cách phân trang theo nhu cầu thật

Chọn **offset** khi client cần nhảy đến số trang, tập kết quả còn nhỏ hoặc ổn định, và độ sâu bị giới hạn. Chấp nhận rằng dataset có thể dịch giữa các trang và offset sâu cần đo.

Chọn **cursor/keyset** khi người dùng chủ yếu đi tiếp/lùi tuần tự, dữ liệu lớn, truy vấn có một thứ tự ổn định và database có thể tìm từ khóa ranh giới. Giải thích rằng cursor không nhất thiết hỗ trợ nhảy tùy ý hoặc snapshot. Nếu use case chủ yếu cần mục mới nhất, có thể sắp xếp mới trước để client dừng khi đã đi qua khoảng thời gian họ quan tâm, thay vì buộc họ duyệt từ đầu đến cuối. Chỉ dùng thứ tự này khi nó đúng với ý nghĩa nghiệp vụ của collection.

Trong một giao diện hypermedia, collection có thể mở một lượt duyệt rồi cung cấp các link `first`, `previous`, `next`, `last`, `select`, `exit` và `home`. Đây là bộ action của Recipe 7.11, không phải tập relation hay tên endpoint HTTP bắt buộc. Server chỉ công bố bước hợp lệ ở trạng thái hiện tại: trang đầu không có `previous`, trang cuối không có `next`; có thể bỏ `last` nếu tính trang cuối đòi hỏi quét cả collection lớn. `select` có thể chọn một mục trong list ngay cả khi item đó không có URL đọc riêng. `exit` kết thúc lượt duyệt—có thể hỏi người dùng trước khi bỏ lựa chọn hoặc giữ những mục đã chọn—còn `home` trở về resource gốc; hai action này không có cùng ý nghĩa.

Hãy để client theo URI của `next`/`previous` như link opaque thay vì tự ghép `page=2` hay đoán `page1`. Nếu server cho client đề nghị page size, vẫn cần một default hữu hạn và mức tối đa theo ngân sách truy vấn; ví dụ 50 của Cookbook là giá trị minh họa, không phải mặc định phổ quát. Với mỗi trang, trả phần tóm tắt đủ để nhận biết item cùng link tới chi tiết thay vì tải toàn bộ representation của mọi item. Tính trang đang được yêu cầu khi cần giúp tránh dựng cả kết quả lớn trước khi người dùng tiếp tục.

Không nên hứa nhảy tùy ý tới trang sâu nếu backend phải tính hoặc lưu toàn bộ list chỉ để tạo link. Một danh sách được lọc rồi chụp thành snapshot có thể giữ nguyên thứ tự suốt lượt duyệt, nhưng phải tốn công tạo và lưu tập kết quả; một danh sách đang thay đổi thì có thể dịch giữa các lần gọi. Snapshot đó là cơ chế của lượt duyệt ứng dụng, không phải HTTP cache. Nếu sản phẩm thật sự cần nhảy tới trang bất kỳ hoặc nhìn một snapshot cố định, hãy đưa chi phí và vòng đời của cơ chế đó vào contract.

Trước khi quyết định, trả lời:

1. Thứ tự nào có ý nghĩa với người dùng và khóa nào làm thứ tự đó duy nhất?
2. Filter và cursor có cùng query scope, quyền và tenant không?
3. Page size và mọi toán tử đều nằm trong ngân sách không?
4. Client cần chỉ báo trang tiếp theo, tổng chính xác, hay snapshot?
5. Khi dữ liệu đổi giữa hai request, ứng dụng chấp nhận được kết quả nào?

## 23. Tự kiểm tra: cursor bảo đảm điều gì?

**Không.** Cursor chỉ mang ranh giới tiếp tục trong một thứ tự và một phạm vi query đã xác định. Nó không lưu tự động phiên bản dữ liệu ở lần đọc trước. Insert, delete hoặc thay đổi khóa sort giữa các request có thể làm kết quả khác với một snapshot cố định. Nếu cần snapshot, hệ thống phải thêm cơ chế snapshot/materialization và chấp nhận chi phí của nó.

Một cursor đáng tin tối thiểu phải gắn với thứ tự ổn định có khóa phân biệt, filter/scope đúng, token không thể bị caller tùy ý sửa theo cách làm lộ hoặc vượt quyền, và kiểm tra quyền lại ở request kế tiếp. Nó vẫn không phải bằng chứng rằng mọi trang được đọc từ cùng trạng thái.

## 24. Tài liệu đối chiếu và phạm vi

- *The Design of Web APIs, Second Edition*, §§9.6.1–9.6.7, PDF pp.254–258: filter, sort, lựa chọn pagination và metadata cho biết filter/sort/default/page đang có hiệu lực. `elements` và `last` là các trường trong ví dụ của sách, không phải metadata bắt buộc hay miễn phí; xem giới hạn chi phí đếm ở §14. Chapter 13 §§13.6–13.6.2, PDF pp.357–358: ví dụ page-size theo workload và trade-off giữa page number/offset với cursor. Các giá trị 10/100/1 là quyết định trong ví dụ, không phải mặc định phổ quát. Các phần rate limit, cache, chọn field và bulk được chuyển sang bài chuyên sâu tương ứng.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.364, and Exercise 13.3, PDF pp.366–367: the summary compares cursor and offset pagination, while the timeline exercise shows an excessive page-size default/maximum and an underdescribed response/continuation contract. The replacement values and response shape in this note are proposals, not numbers specified by the book.
- *Designing Web APIs*, Chapter 6, PDF pp.109–110: search, time-based filters, ordering, và chọn field include/exclude như các cách giảm tập kết quả hoặc payload. Ví dụ Twitter, Facebook, Slack và Amazon là minh họa theo thời điểm xuất bản; semantics của từng query phải được công bố bởi API.
- *Designing Web APIs*, Chapter 6, physical PDF pp.111–116: offset và cursor trade-offs, Figure 6-7, cursor ID/timestamp/opaque-token choices, default/max page size, next-page links, compatibility, newest-first use cases, and the warning not to place sensitive information in a cursor. Product examples are edition-specific.
- *RESTful Web API Patterns and Practices Cookbook*, Ch.6, §6.4–6.7, PDF pp.284–303: filter/query, metadata, kết quả rỗng và query theo media type; §6.12, PDF pp.326–330: giới hạn response và phân biệt query limit với page size. Chi tiết cache, idempotency, model evolution, remote store và proxy được định tuyến sang bài riêng.
- *RESTful Web API Patterns and Practices Cookbook*, Ch.6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: dùng link/form để diễn đạt các truy vấn nghiệp vụ như các khoảng ngày quá hạn, cân nhắc parameter bắt buộc hay mặc định, và giữ query contract tách khỏi storage/query engine.
- *RESTful Web API Patterns and Practices Cookbook*, Chương 7 §7.11, PDF vật lý pp.382–386 (R0379): link điều hướng và các action first/previous/next/last/select/exit/home, URI opaque, response tóm tắt kèm link chi tiết, ví dụ page size mặc định, tính trang theo nhu cầu và chi phí snapshot sau lọc. Recipe 7.14, pp.399–402 (R0395), giải thích tạo và replay query resource; pp.403–404 (R0403) bổ sung list/filter/update/remove/share, phân quyền action, URI chạy so với URI quản lý và query URI tạm. Các action trong recipe không phải semantics HTTP bắt buộc.
- [RFC 10008 — The HTTP QUERY Method](https://www.rfc-editor.org/rfc/rfc10008.html), §§1–4: safe/idempotent query body, media type, cache key, Accept-Query và cân nhắc bảo mật.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2, 9.3 và 15: semantics method và phản hồi HTTP; request content của GET không có semantics được định nghĩa chung.
- IETF, [RFC 3986 — URI Generic Syntax](https://www.rfc-editor.org/rfc/rfc3986.html), §§3.4 and 6.2.2.1: query component syntax and default case-sensitive comparison outside scheme/host normalization.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.4 opening, physical PDF p.284: the example assigns `=` to contains and `&` to AND; these are API-defined rules, not universal URI or database search semantics.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.4 continuation, physical PDF pp.285–288: repeated parameters, HTML GET forms, Collection+JSON and HAL query templates, case handling, and why putting a raw database query in a URL creates length, encoding, security, and coupling problems.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.5, physical PDF pp.288–292: query status, sent/executed query, returned and estimated counts, elapsed time, execution time, relevance, sources, suggestions, replay locations, metadata placement, and the security/coupling cost of exposing service internals. The `q-*` names are the author’s examples, not standardized HTTP metadata.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipes 6.5–6.7, physical PDF pp.293–303: metadata discussion; when an empty collection uses 200 versus a missing single resource uses 404, with 4xx/5xx for query/service failures; and media types for data-query bodies, including separate query/result resources and Solr, OData, and GraphQL examples of keeping the service interface stable across query engines. The book’s response examples are patterns to evaluate against the API’s own contract.
- [RFC 6922 — The application/sql Media Type](https://www.rfc-editor.org/rfc/rfc6922.html) and the [IANA Media Types registry](https://www.iana.org/assignments/media-types): `application/sql` is registered; RFC 6922 is Informational and documents SQL security and implementation-variation concerns.
- [OData Version 4.01, Part 1: Protocol](https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html) và [What’s New in OData 4.01](https://docs.oasis-open.org/odata/new-in-odata/v4.01/new-in-odata-v4.01.html): version/capability rules and OASIS’s compatibility description.
- [OData Version 4.02, Part 1: Protocol, Committee Specification 01](https://docs.oasis-open.org/odata/odata/v4.02/cs01/part1-protocol/odata-v4.02-cs01-part1-protocol.html): công bố ngày 20/10/2026, kiểm tra ngày 27/11/2026; trang OASIS ghi đây là Committee Specification 01, chưa phải OASIS Standard.
- [GraphQL Specification, September 2026](https://spec.graphql.org/September2026/): query documents, selection sets, and schema validation; the service still defines its HTTP method, media type, and authorization rules.
- [RFC 8288 — Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): mô hình quan hệ link và header Link; rel="next" là một cách biểu diễn liên kết trang.
- [PostgreSQL 18: LIMIT and OFFSET](https://www.postgresql.org/docs/18/queries-limit.html): thứ tự không duy nhất khiến tập con không ổn định; dòng bị OFFSET vẫn phải được tính.
- [Google AIP-158 — Pagination](https://google.aip.dev/158): một convention cụ thể về default/max page size, page token opaque và việc token không thay thế authorization.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), §13.2.2 và [Routine Vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html), §24.1.2: ví dụ PostgreSQL về phạm vi snapshot Repeatable Read trong transaction và thu hồi row version cũ; không suy rộng thành hành vi của mọi database.
- [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), §4.12: mô tả vị trí, kiểu và ý nghĩa của parameter trong hợp đồng HTTP API.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/): giới hạn thiếu hoặc đặt sai có thể gây cạn tài nguyên và tăng chi phí.
- [Go package net/url](https://pkg.go.dev/net/url@go1.27.4) và [Go package database/sql](https://pkg.go.dev/database/sql@go1.27.4): ParseQuery, Values và QueryContext; tài liệu API không thay thế kiểm tra hành vi driver/database thật.

- *The Design of Web APIs, Second Edition*, Chapter 9 §9.10.3 and summary, PDF pp.268–270; Exercise 9.1, PDF pp.270–271, and Appendix 18 solution, physical PDF pp.538–539 (audited across R0531 and R0539): keeping filter, sort, pagination, time fields, units, and search-result conventions aligned with the response contract.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.1.3 and 13.3, PDF pp.343–347, Figures 13.3–13.4: reduce sequential calls and return only the data a screen needs; the banking trace shows the trade-off between many individual reads and fewer, larger list responses.
- *The Design of Web APIs, Second Edition*, Ch.13 §§13.3.4 and 13.5.1–13.5.4, PDF pp.348, 353–355: a user-focused dashboard operation, choosing summary/complete models, optional mutation responses, field selection and centralizing repeated labels. These choices change the API contract and may trade payload for another call.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.545–546, Exercises 13.1 and 13.3: filtering/sorting/pagination for a searchable course collection and why an excessive default/max page size needs a workload-based cap, meaningful continuation, and audience-specific limits.

### Liên kết trong bài

- [Operation và representation HTTP](../api-http-operations-and-representations/)
- [Data model, JSON và schema](../api-data-models-json-and-schemas/)
- [Lỗi API và Problem Details](../api-errors-and-problem-details/)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.545–546 (printed pp.507–508), Exercises 13.1 and 13.3: define the fields needed by course search and keep default/maximum page sizes within ordinary consumer use and the service resource budget.

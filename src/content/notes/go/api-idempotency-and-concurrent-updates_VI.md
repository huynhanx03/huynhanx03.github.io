---
title: "Idempotency và cập nhật đồng thời trong API"
category: "Go"
tags: ["golang", "api-design", "http", "idempotency", "concurrency", "database"]
description: "Phân biệt retry an toàn, khóa idempotency và cập nhật có điều kiện."
updated: 2026-11-27
translationKey: "go/api-idempotency-and-concurrent-updates"
---

Một ứng dụng gửi yêu cầu tạo đơn hàng. Server đã ghi đơn và trừ tồn kho, nhưng response bị mất trên đường về. Màn hình chỉ thấy timeout. Nếu gửi lại, ứng dụng có thể tạo đơn thứ hai; nếu không gửi lại, người dùng có thể nghĩ đơn đầu chưa tồn tại.

Đây không chỉ là câu hỏi có retry hay không. Ta cần biết hai điều khác nhau: lần gửi lại có thể tạo thêm tác dụng phụ không, và hai người cùng sửa một phiên bản dữ liệu thì ai được quyền ghi. Idempotency xử lý việc nhận lại cùng một ý định; cập nhật có điều kiện phát hiện một ý định khác đang sửa cùng dữ liệu.

## 1. Response mất không cho biết thao tác đã chạy hay chưa

Timeout có thể xảy ra trước khi server nhận request, khi server đang xử lý, sau khi database commit, hoặc khi response đang quay về. Từ phía client, nhiều trạng thái đó trông giống nhau. Vì vậy, “không thấy response” là trạng thái chưa biết kết quả, không đồng nghĩa với “thao tác thất bại”.

Nếu một request mới được tạo mỗi lần người dùng bấm lại, server không có cách đáng tin để biết hai request đó là cùng một ý định. Cơ chế retry cần giữ được danh tính của ý định ban đầu.

## 2. Idempotency nói về tác dụng, không hứa response giống hệt

Một thao tác idempotent có cùng tác dụng dự định lên tài nguyên khi được thực hiện một lần hay lặp lại nhiều lần. HTTP định nghĩa thuộc tính này theo intended effect của request. Nó không hứa rằng hai response phải có cùng status, body, thời gian hay log.

Đặt địa chỉ giao hàng thành “Số 10” là thao tác thay thế một giá trị. Gửi lại vẫn để địa chỉ ở “Số 10”. Ngược lại, lệnh “tăng số lượng lên 1” chạy hai lần sẽ tăng hai đơn vị, nên bản thân lệnh đó không idempotent.

Server vẫn có thể ghi một dòng log cho từng lần nhận request. Nhưng các tác dụng phụ như tính phí, gửi email hoặc phát sự kiện cũng phải được thiết kế để không nhân đôi ngoài ý muốn.

## 3. Cùng một ý định cần có cùng request identity

| Danh tính | Trả lời câu hỏi nào? | Ví dụ |
| --- | --- | --- |
| ID tài nguyên | Tài nguyên nào đang được tạo hoặc sửa? | /orders/O-730 |
| Idempotency key | Đây có phải lần gửi lại của cùng một thao tác không? | K-91 |
| ETag/version | Tài nguyên đang ở phiên bản nào? | order-v7 |

ID tài nguyên giúp chỉ đến một địa chỉ. Idempotency key giúp nhận ra lần gửi lại của cùng ý định. ETag giúp phát hiện client đang sửa một phiên bản đã cũ. Một hệ thống có thể dùng ID do client tạo để hỗ trợ PUT-create, nhưng không nên mặc định mọi ID tài nguyên đều là idempotency key.

Khóa cũng không phải credential. Ai biết khóa không vì thế mà có quyền đọc kết quả hoặc thực hiện thao tác; server vẫn xác thực và phân quyền trên mỗi request.

## 4. Method HTTP chỉ cho ta một lớp bảo đảm

RFC 9110 định nghĩa GET, HEAD, OPTIONS, PUT và DELETE là các method idempotent. Ý nghĩa là lặp request không làm tác dụng dự định lên tài nguyên tăng thêm sau lần đầu. POST không được định nghĩa idempotent mặc định, nhưng một API có thể công bố và triển khai một hợp đồng idempotency riêng cho một operation POST.

PUT thường phù hợp khi client biết URL của tài nguyên và muốn đặt trạng thái của nó thành một representation xác định. POST thường phù hợp khi server tiếp nhận một lệnh hoặc chọn tài nguyên mới thay client. Chọn method theo nghĩa của operation; đừng đổi mọi POST thành PUT chỉ vì muốn retry.

PATCH cũng không tự động thuộc một phía. Một patch thay trường thành giá trị cụ thể có thể lặp an toàn; patch mang ý nghĩa “cộng thêm một” thường không như vậy. Hợp đồng phải mô tả tác dụng, không chỉ nhìn tên method.

Hãy tách **idempotence ở tầng HTTP** khỏi **idempotence của operation**. PUT giúp client gửi lại cùng một representation để đặt tài nguyên về cùng trạng thái; nhưng một body PUT kiểu “tăng mọi giá thêm 5%” vẫn có thể cộng thêm lần nữa nếu handler thực hiện phép tính ấy trên mỗi request. Ngược lại, một request dùng POST vẫn có thể được thiết kế để lặp an toàn nếu body biểu đạt giá trị đích và server có contract phù hợp. Method tạo một lớp ngữ nghĩa; thiết kế tác dụng nghiệp vụ tạo lớp còn lại.

JSON Patch làm sự khác biệt này cụ thể hơn. Lặp lại `replace /profile/city` với cùng giá trị thường giữ nguyên trạng thái resource, nhưng lặp `add /addresses/-` có thể nối thêm cùng địa chỉ lần nữa. Các index array cũng có thể đổi sau `remove`, nên một chuỗi thao tác được tạo từ representation cũ không nên áp dụng mù lên phiên bản mới. Nếu client dựng patch từ dữ liệu vừa đọc, gửi validator như `If-Match` để server chỉ áp dụng khi representation vẫn khớp; `If-Match` không thay authorization hay validation từng path. Bài [mô hình JSON và schema](/vi/notes/go/api-data-models-json-and-schemas/) giải thích format, JSON Pointer và các operation của JSON Patch.

### Bài tập đổi lịch: PATCH cập nhật trạng thái hay phát sinh một lần chuyển trạng thái?

Xét request `PATCH /events/12345` với ngày mới và lý do đổi lịch. Câu hỏi quan trọng là gửi lại cùng request sẽ làm gì. Nếu nó chỉ đặt `date` thành đúng một ngày cố định, trạng thái cuối có thể giống nhau sau nhiều lần áp dụng. Nhưng ứng dụng có thể đồng thời ghi thêm event “đã đổi lịch”, gửi thông báo hoặc tăng bộ đếm; các tác dụng đó có thể lặp dù field cuối không đổi. Hãy đánh giá idempotence của PATCH theo tác dụng nghiệp vụ sau một lần áp dụng và sau lần lặp, bao gồm cả side effect.

Hợp đồng cần nói rõ ý nghĩa của lần gọi lại và các side effect. Nếu sửa đổi phụ thuộc vào representation mà caller vừa đọc, gửi `ETag` cùng `If-Match` để server từ chối bản cập nhật dựa trên phiên bản cũ; lỗi precondition là `412 Precondition Failed`. PATCH request phải được áp dụng nguyên tử: nếu một phần patch không hợp lệ, không để lại nửa trạng thái. RFC 5789 nói PATCH không safe và không idempotent theo mặc định, nhưng một patch cụ thể có thể được thiết kế idempotent. Từ kết quả đó, xác định precondition cần thiết để tránh áp dụng thay đổi lên phiên bản đã cũ.

### Ví dụ: cập nhật giá cho cả catalog

Giả sử catalog có 55 sản phẩm và service nhận một request kiểu `updatePercent=.05`. Nếu request dừng giữa danh sách, client không biết sản phẩm nào đã được cập nhật; gửi lại có thể tăng lần nữa giá của các sản phẩm đã chạy xong. Việc method là PUT không làm phép “cộng 5%” tự nhiên trở thành thao tác lặp an toàn.

Một cách là gửi từng dòng gồm `productId`, `currentPrice` và `newPrice`. Service chỉ áp dụng dòng khi giá hiện tại vẫn bằng `currentPrice`; nếu đã đổi, nó bỏ qua dòng đó và xử lý tiếp. Client có thể gửi lại cùng các giá trị mà không cộng thêm lần nữa, còn phép so sánh ngăn ghi đè một giá vừa được người khác sửa. Một cách khác là gửi `productId` và `newPrice`; chạy lại sẽ đặt từng sản phẩm về cùng giá đích. Hai cách đều cần định nghĩa rõ kết quả của dòng xung đột và cách báo cáo các phần đã thành công.

Thiết kế biểu diễn đầu vào và quy tắc xử lý kỹ hơn sẽ tốn công trước khi đưa API vào dùng. Đổi lại, khi service hoặc mạng gặp lỗi giữa một đợt cập nhật, client có thể gửi lại cùng ý định mà không làm các dòng đã hoàn tất bị thay đổi thêm lần nữa.

## 5. ID do client tạo giúp biết trước địa chỉ

REST Cookbook mô tả client tự tạo ID rồi gửi địa chỉ tài nguyên cho server. API có thể nhận ID trong target URI hoặc trong request body theo contract đã công bố. Khi mỗi tài nguyên có URI ổn định ngay từ đầu, client không phải đợi server trả ID sau từng bước mới biết cách tham chiếu tới tài nguyên đó.

Biết trước ID có thể giảm các bước phải chờ nhau trong workflow: client chuẩn bị URI và các tham chiếu trước khi gửi request, nên một số bước có thể chạy song song thay vì đợi server trả ID sau từng lần ghi. Điều này chỉ bỏ được bước chờ ID; nếu database hoặc quy tắc nghiệp vụ yêu cầu một tài nguyên phải tồn tại trước tài nguyên khác, thứ tự phụ thuộc ấy vẫn còn. Client cần hiểu rõ phần nào thật sự độc lập trước khi chạy song song.

Recipe 5.14 minh họa ba lệnh tạo customer, account và sales record. Client biết trước các ID nên có thể gửi chúng cùng lúc nếu API và database chấp nhận các tham chiếu trước khi tài nguyên cha được commit. Nếu một bước thất bại, ví dụ gọi `rollbackAll` với các ID đã chọn. Đây là các thao tác bù trừ sau những lần ghi riêng, không phải một transaction bao trọn nhiều service. Tài nguyên đã tạo có thể đã được nhìn thấy, và chính thao tác dọn dẹp cũng có thể thất bại; workflow thật cần ghi nhận trạng thái để tiếp tục hoặc xử lý lại.

ID ngẫu nhiên vẫn có thể va chạm. Database cần ràng buộc `UNIQUE`, còn server phải kiểm tra định dạng và xác nhận ID chưa thuộc một tài nguyên khác. Nếu hợp đồng coi ID trong body là một khóa duy nhất và nó đã được dùng, API có thể trả `409 Conflict`; nếu điều kiện `If-None-Match` của PUT không đạt, status phù hợp là `412 Precondition Failed`. Lỗi định dạng nên theo hợp đồng validation của API. Ví dụ `Math.random()` trong sách chỉ minh họa cách tạo chuỗi ngắn, không phải bộ sinh ID production. Nếu dùng UUID, hãy dùng thư viện đã được kiểm chứng; chuẩn hiện hành là RFC 9562, thay thế RFC 4122 mà sách trích dẫn.

Nếu client không cung cấp ID, API vẫn có thể tạo ID ở server như một lựa chọn tương thích, miễn là contract nói rõ ai chọn URI. Cách này hữu ích khi API chỉ đóng vai trò proxy mỏng cho một backend đã có quy tắc cấp ID riêng.

ID khó đoán cũng không thay thế phân quyền. Server không được xem “khó tìm URL” là quyền truy cập. Nếu URL mang bí mật hoặc capability thì đó là một hợp đồng bảo mật riêng.

ID ngẫu nhiên thường không tuần tự và khó đọc. Nếu người dùng cần nhận diện bản ghi, giao diện có thể hiển thị một mã thân thiện riêng rồi ánh xạ mã đó tới ID tài nguyên. Giữ ID ổn định cho máy và để lớp trình bày lo cách gọi dễ nhớ.

## 6. PUT-create và điều kiện chưa có tài nguyên

Khi client đã chọn URL, có thể tạo tài nguyên bằng PUT kèm điều kiện If-None-Match: *. Điều kiện nói rằng chỉ tạo khi hiện chưa có representation tại URL đó. Nếu client gửi lại cùng request, server không tạo một bản sao ở URL khác.

Trong ví dụ của Recipe 5.15, lần tạo thành công trả `201 Created` cùng `Location` trỏ tới URI vừa tạo. Nếu tài nguyên đã tồn tại tại URI đó, server không được lặng lẽ thay thế khi client yêu cầu create-only. Một request `POST` bị mất response cũng để lại trạng thái chưa biết; đừng retry tự động chỉ vì chưa thấy kết quả. Hãy dùng identity và precondition mà API có thể kiểm tra, hoặc tra trạng thái của operation.

Đây là pattern **PUT-create**: client biết URI đích và gửi representation mà nó muốn đặt tại URI ấy. Nếu server phải tự chọn URI hoặc request có nghĩa là ra lệnh thực hiện một hành động, POST thường khớp hơn; đừng đổi method chỉ để có thể retry. Điều kiện `If-None-Match: *` phải được kiểm tra cùng lúc với thao tác ghi. Một lượt GET trước rồi PUT không điều kiện vẫn có race: hai client cùng thấy “chưa có” và sau đó một bên có thể ghi đè bên kia.

Tuy nhiên response lần gửi lại cần được hiểu đúng. Nếu URL đã tồn tại vì chính request trước đó, server có thể xác minh nội dung và trả kết quả phù hợp theo hợp đồng. Nếu URL tồn tại do một tài nguyên khác, request phải báo xung đột hoặc điều kiện không đạt; server không được âm thầm ghi đè.

Cookbook in ví dụ “209 Conflict” ở PDF trang 254. Nhãn này không khớp semantics HTTP: 209 nằm trong lớp 2xx, trong khi điều kiện If-None-Match không đạt là một failed precondition và status thích hợp theo RFC 9110 là 412 Precondition Failed. Không chép lỗi đó vào API mới.

## 7. 409 và 412 trả lời hai câu hỏi khác nhau

412 Precondition Failed cho biết điều kiện request như If-Match hoặc If-None-Match đã không đúng tại thời điểm server đánh giá. Client có thể đọc phiên bản hiện tại rồi quyết định sửa lại.

409 Conflict mô tả xung đột với trạng thái hiện tại theo quy tắc ứng dụng, chẳng hạn một idempotency key đang được request khác xử lý, nếu API chọn hợp đồng đó. Nó không phải status thay thế tùy tiện cho mọi ETag mismatch.

Cookbook p255 gọi ETag mismatch là `409 Conflict`. Khi điều kiện `If-Match` không đúng, đó là precondition thất bại và `412 Precondition Failed` mô tả chính xác hơn; hãy giữ `409` cho xung đột trạng thái theo hợp đồng ứng dụng.

Một request có thể đồng thời vi phạm điều kiện HTTP và quy tắc nghiệp vụ. Server cần đánh giá theo thứ tự semantics HTTP, rồi biểu diễn lỗi theo contract nhất quán. Bài lỗi API giải thích thêm cách giúp client biết bước tiếp theo.

## 8. ETag và If-Match ngăn ghi đè phiên bản mới hơn

Client A và B cùng đọc đơn O-730 khi ETag là v7. A đổi địa chỉ và ghi thành công; server tạo ETag v8. Nếu B vẫn gửi bản cũ với If-Match v7, server không được áp dụng thay đổi như thể nó còn mới. Điều kiện sai, vì representation hiện tại không còn khớp.

Recipe 6.2 áp dụng cơ chế này cho hai tình huống ghi có thể bị gửi lại. Khi client đã biết URI, `PUT` kèm `If-None-Match: *` yêu cầu tạo resource chỉ khi URI chưa có representation hiện tại. Để sửa resource, client đọc representation và ETag, rồi gửi `PUT` với `If-Match` mang đúng ETag đã đọc. Server phải kiểm tra điều kiện cùng lúc với thao tác ghi; một lượt GET rồi một lượt PUT không điều kiện vẫn có khe race.

Nếu lần PUT đầu đã được áp dụng nhưng response bị mất, gửi lại cùng `If-Match` cũ có thể nhận `412` vì ETag hiện tại đã đổi. Điều đó chưa chứng minh lần đầu thất bại. Client cần đọc trạng thái hiện tại để xác định request trước đã tạo đúng kết quả hay có một cập nhật khác chen vào. RFC 9110 cho phép server trả `2xx` khi nó xác định thay đổi được yêu cầu đã thành công; nếu không xác định được và precondition không còn đúng, `412` là kết quả phù hợp. `ETag` được trả về trong response sau khi ghi để dùng cho lần cập nhật tiếp theo.

PUT có semantics idempotent cho tác dụng dự kiến lên resource; điều đó không hứa response giống nhau hoặc loại bỏ mọi side effect trong handler. Sách khuyên chỉ dùng PUT cho mọi lần ghi vì nó dễ lặp lại hơn PATCH/POST, nhưng đây là khuyến nghị thiết kế của tác giả, không phải quy tắc HTTP bắt buộc. PATCH có thể được thiết kế idempotent nếu patch document và side effect của operation đáp ứng điều đó; hãy chọn method theo ý nghĩa của operation, rồi định nghĩa retry và precondition rõ ràng.

Trong database, một cách triển khai tương đương là cập nhật theo cả ID lẫn version:

~~~sql
UPDATE orders
SET shipping_address = $1, version = version + 1
WHERE id = $2 AND version = $3;
~~~

Nếu không có hàng nào được cập nhật, repository biết rằng điều kiện không còn đúng hoặc tài nguyên không tồn tại. Tùy hợp đồng, service có thể cần đọc lại để phân biệt hai trường hợp trước khi trả 412 hay 404.

Điều kiện này bảo vệ một tài nguyên hoặc representation được chọn. Nó không tạo transaction cho nhiều database hay nhiều service.

Form HTML không gửi được tùy ý các HTTP header như `If-Match`. Ví dụ trong sách đặt validator vào hidden field rồi để server chuyển nó thành điều kiện có kiểm tra khi ghi. Field đó vẫn là dữ liệu do client gửi: server phải xác minh và áp dụng precondition nguyên tử cùng thao tác cập nhật. Cách truyền qua form không làm `POST` trở thành idempotent theo semantics HTTP.


### ETag chia lỗi cập nhật thành conflict, response thất lạc và tài nguyên đã mất

Recipe 6.2 tiếp tục ví dụ PUT bằng ETag trả về sau khi tạo hoặc cập nhật. ETag là validator mờ do server quản lý cho một representation; client gửi lại nguyên giá trị mà nó đã đọc, không tự suy ra số phiên bản từ chuỗi. Hai representation của cùng resource có thể mang ETag khác nhau. Với `If-Match`, server dùng so sánh mạnh và kiểm tra điều kiện trước khi áp dụng thay đổi.

Nếu một client khác đã ghi trước, ETag cũ không còn khớp. Server trả `412 Precondition Failed`; client GET representation mới, xem thay đổi nào đã xảy ra rồi mới quyết định hợp nhất và gửi lại. Đây không phải lỗi để client lặp mù payload cũ, vì làm vậy có thể xóa mất thay đổi hợp lệ của người khác. Response mẫu trong sách ghi “412 Conflict”; tên status chuẩn là `412 Precondition Failed`.

Nếu kết nối mất sau khi gửi PUT mà client chưa nhận response, client không biết request đã tới server hay chưa. PUT có thể được gửi lại vì HTTP định nghĩa tác dụng dự định của method này là idempotent. Retry vẫn cần giới hạn; nếu những lần thử tiếp tục thất bại, dừng, ghi nhận operation để đối soát và tránh tiếp tục gây tải cho đích. Idempotency của resource không tự làm email, thanh toán hay side effect trong handler an toàn khi chạy lặp.

Sách cũng nêu trường hợp resource đã bị xóa: service có thể trả `410 Gone` khi biết việc không còn khả dụng có khả năng là vĩnh viễn, rồi ghi log để người vận hành xem lại. Nếu server không biết tình trạng có vĩnh viễn hay không, RFC 9110 dùng `404 Not Found`. Đừng xem `410` là phản hồi bắt buộc cho mọi lần PUT vào resource không tồn tại.

Tác giả khuyên data service yêu cầu validator cho mọi thay đổi trạng thái: `If-None-Match: *` khi tạo và `If-Match` khi cập nhật hoặc xóa. Đây là chính sách hợp đồng hữu ích để hạn chế lost update, nhưng HTTP không bắt mọi API phải áp dụng cùng một quy tắc cho tất cả write. `If-Unmodified-Since` là phương án theo thời gian có độ phân giải thấp hơn; ETag thường phân biệt phiên bản chính xác hơn. Dù chọn chính sách nào, server phải đánh giá precondition cùng ranh giới cập nhật, rồi công bố cách xử lý khi xung đột không thể tự hòa giải.


Một ví dụ liên quan trong Cookbook dùng `If-Match` khi service trung gian lấy address record từ service khác, sửa mỗi địa chỉ email rồi gửi lại **toàn bộ** record. Validator gắn với representation vừa đọc giúp provider từ chối bản PUT đã cũ; sau khi đọc bản hiện tại, service mới có thể quyết định merge hay yêu cầu xử lý lại. Điều này quan trọng khi record chứa field lạ mà client phải giữ lại: gửi lại một bản snapshot cũ không điều kiện có thể vừa xóa field mới, vừa ghi đè thay đổi đồng thời. `If-Match` ngăn lần ghi stale theo precondition; nó không tự merge dữ liệu hay giải quyết xung đột nghiệp vụ.

## 9. Khóa idempotency khác khóa phiên bản

Idempotency key hỏi: “Request này đã được nhận như cùng một thao tác trước đây chưa?” ETag hỏi: “Tôi có đang sửa đúng phiên bản mà tôi đã đọc không?”

Nếu A và B gửi hai yêu cầu khác nhau với cùng ETag, conditional write giúp chỉ một yêu cầu thắng. Nếu cùng client gửi lại một request sau timeout, idempotency record giúp server nhận ra request cũ. Một ứng dụng thường cần cả hai: request identity cho retry và precondition cho tranh chấp dữ liệu.

Dùng idempotency key thay If-Match có thể khiến hai người sửa đè nhau. Dùng If-Match thay key có thể tránh một số lần ghi lặp, nhưng không luôn cho client biết request trước đã commit hay chưa.

## 10. Idempotency-Key là hợp đồng ở tầng ứng dụng

Client có thể gửi header Idempotency-Key để server nhận diện lần retry của operation POST hoặc PATCH. Tại ngày 27/11/2026, phiên bản HTTPAPI hiện hành là [draft -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09), công bố ngày 21/11/2026 và dự kiến hết hạn ngày 25/5/2027. Đây vẫn là Internet-Draft đang phát triển, chưa phải RFC hay chuẩn cuối cùng.

Draft định nghĩa giá trị header theo Structured Fields; ví dụ dùng chuỗi có dấu ngoặc kép. Quan trọng hơn cú pháp là hợp đồng API: operation nào hỗ trợ key, khóa có phạm vi ra sao, server lưu trong bao lâu, cùng key gửi lại nhận kết quả nào, và khi request còn đang chạy thì client được phản hồi thế nào.

Đừng dựa vào tên header để giả định server đã thực thi idempotency. Client chỉ được retry theo bảo đảm mà resource owner công bố và triển khai.

### Phát hiện giao dịch nghiệp vụ trùng là một lớp kiểm tra khác

Idempotency key nhận ra **cùng một request được gửi lại**. Nó không nhất thiết nhận ra hai request mới, mỗi request mang key riêng, nhưng cùng thể hiện một giao dịch mà người dùng có thể vừa gửi hai lần. Sách minh họa việc so sánh số tiền, tài khoản nguồn, tài khoản đích và một khoảng thời gian ngắn, chẳng hạn một phút. Nếu giao dịch mới có vẻ trùng với giao dịch vừa tạo, API có thể trả `409 Conflict` để yêu cầu caller xác nhận.

Đây là heuristic nghiệp vụ chứ không phải định nghĩa phổ quát về “trùng”: hai khoản cùng số tiền giữa cùng hai tài khoản vẫn có thể là hai giao dịch có chủ ý. Hợp đồng phải nói rõ điều gì kích hoạt cảnh báo và cách tiếp tục. Ví dụ của sách dùng `Confirm-Duplicate` để biểu thị xác nhận rõ ràng; khi áp dụng, hãy yêu cầu actor có quyền thực hiện lần chuyển tiếp theo và ghi audit cho quyết định đó.

| Câu hỏi | Cơ chế phù hợp |
| --- | --- |
| Cùng một lần gọi bị retry sau timeout? | Cùng `Idempotency-Key` và fingerprint; trả kết quả đã ghi nhận thay vì thực hiện lại |
| Caller tạo request mới nhưng nội dung giống một giao dịch gần đây? | Quy tắc phát hiện trùng nghiệp vụ; có thể yêu cầu xác nhận theo hợp đồng |
| Hai người cập nhật cùng một phiên bản tài nguyên? | `ETag`/`If-Match` để từ chối thay đổi dựa trên phiên bản cũ |

## 11. Phạm vi của key phải tránh đụng nhau và rò rỉ kết quả

Một khóa có thể được xác định trong phạm vi tenant, principal, operation và resource. Ví dụ, key K-91 của tenant A khi tạo đơn không được trùng ngữ nghĩa với key K-91 của tenant B hoặc với operation hoàn tiền.

Database thường cần ràng buộc unique trên tổ hợp như tenant_id, operation, idempotency_key. Cấu trúc cụ thể tùy hệ thống, nhưng uniqueness phải được quyết định ở nơi có thể phân xử hai request đồng thời, không chỉ trong một map ở process.

Khi tìm record cũ, server vẫn kiểm tra quyền truy cập. Token idempotency không được trở thành đường vòng để đọc response của tenant khác.

## 12. Fingerprint phân biệt retry thật với key bị dùng sai

Key trả lời “đã thấy danh tính này chưa”, còn fingerprint giúp đối chiếu request hiện tại có cùng ý nghĩa với request đã ghi nhận không. Fingerprint có thể dựa trên các trường nghiệp vụ đã chuẩn hóa, operation, resource, phiên bản API và metadata thực sự ảnh hưởng đến kết quả.

Draft -09 cho phép resource dùng fingerprint nhưng không bắt buộc phải dùng. Nếu chọn fingerprint, resource nên mô tả cách tính và cách xử lý khi không khớp. Nếu không dùng fingerprint, server không thể nhận ra cùng key đã được gửi với payload khác; theo draft, nó xử lý request đó như một request trùng. Vì vậy, API cần công bố rõ bảo đảm thực tế của mình, thay vì để client đoán rằng server luôn so payload.

Hash raw JSON bytes thường quá nhạy với khác biệt vô nghĩa như khoảng trắng hoặc thứ tự key; ngược lại, bỏ một trường có ý nghĩa ra khỏi fingerprint có thể khiến hai thao tác khác nhau bị xem là một. Hãy xác thực request trước, tạo representation ngữ nghĩa ổn định, rồi xác định chính xác trường nào tham gia fingerprint.

Không ghi raw body nhạy cảm chỉ để so sánh. Có thể lưu digest cùng dữ liệu tối thiểu cần thiết; digest không tự mã hóa dữ liệu nếu đầu vào có miền giá trị dễ đoán.

## 13. Vòng đời của một key cần có trạng thái rõ

Một bản ghi idempotency thường đi qua các trạng thái như:

| Trạng thái | Ý nghĩa | Request trùng xử lý thế nào? |
| --- | --- | --- |
| Chưa có | Server chưa nhận identity này | Một request được chọn làm request đầu tiên |
| Đang xử lý | Một request đã chiếm identity | Chờ, trả lỗi đang xử lý, hoặc dùng cơ chế polling đã công bố |
| Hoàn tất | Kết quả đã được lưu | Trả lại kết quả tương ứng với request gốc |
| Thất bại có kết luận | Server biết operation không được áp dụng | Trả lại lỗi hoặc cho retry theo chính sách đã định |
| Kết quả chưa rõ | Có thể đã tác động nhưng chưa ghi được kết luận | Reconcile; không được xóa record rồi coi như chưa chạy |

Không phải mọi API cần lưu mọi trạng thái. Nhưng phải định nghĩa lúc nào key được giữ, khi nào client nhận lại response, và recovery xử lý ra sao nếu process chết giữa chừng.

## 14. Hai request đồng thời với cùng key

Client gửi một request tạo đơn rồi timeout. Trước khi request đầu hoàn tất, client retry cùng key. Nếu hai handler cùng kiểm tra “chưa có key” rồi cả hai tiếp tục, cả hai có thể cùng tạo đơn. Kiểm tra bằng câu lệnh SELECT riêng rồi mới INSERT không loại bỏ race này.

Ràng buộc unique ở nơi lưu idempotency record giúp database phân xử ai sở hữu identity. Request đầu chiếm key; request sau đọc trạng thái của cùng record. Nếu bản ghi đã hoàn tất, server trả kết quả đã ghi. Nếu còn PROCESSING, API có thể chờ trong giới hạn, trả 409 kèm chỉ dẫn retry, hoặc cung cấp operation-status resource.

Nếu trạng thái PROCESSING được commit riêng trước transaction nghiệp vụ, process có thể chết và để lại một claim không tự biến mất. Thiết kế đó cần thời hạn sở hữu hoặc lease, quy tắc nhận quyền xử lý lại, và đường phục hồi có thể kiểm tra; chỉ thêm cột trạng thái chưa tạo ra recovery. Nếu claim, order và kết quả hoàn tất cùng nằm trong một transaction, crash trước commit làm cả nhóm rollback, nhưng transaction dài cũng giữ lock và connection lâu hơn.

PostgreSQL 18 mô tả INSERT ... ON CONFLICT DO UPDATE như thao tác INSERT hoặc UPDATE nguyên tử dưới concurrency. Đây là khả năng PostgreSQL cụ thể; các database và cách phân lớp transaction khác cần được kiểm tra riêng.

## 15. Retry hoàn tất nên trả kết quả hữu ích

Khi operation đã commit nhưng response thất lạc, retry cùng key và fingerprint nên cho client biết kết quả của operation gốc. Một hợp đồng phổ biến là lưu status code, body ổn định và một allowlist header cần thiết như Location hoặc ETag.

Không nên phát lại mọi header nguyên xi. Header chứa cookie, credential, thông tin hop-by-hop hoặc dữ liệu thay đổi theo mỗi lần truyền có thể không phù hợp để lưu và replay. Có thể tạo response mới dựa trên kết quả đã lưu, miễn là resource ID và ý nghĩa nghiệp vụ giữ nhất quán.

Response replay không phải “chạy lại operation rồi hy vọng nó idempotent”. Nó đọc kết quả đã ghi nhận của request identity.

## 16. Cùng key nhưng khác payload là một request khác

Client gửi key K-91 với đơn gồm hai sản phẩm, rồi gửi lại K-91 với bốn sản phẩm. Nếu server chỉ nhìn key và replay kết quả đầu, client có thể tưởng đơn bốn sản phẩm đã được tạo. Nếu server thực thi request mới, key không còn đại diện cho cùng ý định.

Theo draft -09, nếu resource phát hiện cùng key được gửi lại với payload khác, resource nên trả `422 Unprocessable Content`. Phát hiện này cần có fingerprint hoặc một phép so sánh tương đương; nếu không kiểm tra fingerprint thì draft xem request đó như request trùng. Khi request trùng đến trong lúc request gốc vẫn đang xử lý, resource nên trả `409 Conflict`. Đây là hướng dẫn trong Internet-Draft, chưa phải quy tắc phổ quát đã thành RFC; API vẫn cần công bố lỗi và cách client khắc phục.

Trong mọi trường hợp, không âm thầm thay fingerprint hoặc chạy request mới dưới cùng identity.

## 17. Ghi key và tác dụng nghiệp vụ trong cùng ranh giới nguyên tử

Nếu đơn hàng và idempotency record nằm trong cùng database, service có thể mở transaction, ghi order, lưu trạng thái hoàn tất cùng response cần phát lại, rồi commit một lần. Nếu transaction rollback, cả order lẫn kết quả của lần gọi đều không được coi là đã hoàn tất. Nếu commit thành công nhưng response mất, retry tìm thấy kết quả đã lưu.

Sơ đồ đơn giản:

~~~text
BEGIN
  claim unique idempotency identity
  validate fingerprint and current business state
  insert order O-730
  store completed status and replayable result
COMMIT
send HTTP response
~~~

Không gửi response thành công trước khi transaction quyết định. Nếu response gửi trước commit rồi transaction rollback, client đã được báo một kết quả chưa tồn tại.

Đây là phạm vi atomicity của một transaction trong database đó. Nó không tự bao gồm một dịch vụ thanh toán hay một broker ngoài transaction.

## 18. Key trong database không làm cả hệ thống “exactly once”

Giả sử database commit đơn thành công rồi service gọi cổng thanh toán. Process chết sau khi cổng đã trừ tiền nhưng trước khi ghi kết quả thanh toán. Khi restart, server không thể biết chỉ từ idempotency record nội bộ là bên ngoài đã xử lý đến đâu. Giữ transaction database mở trong lúc gọi mạng không làm hai hệ thống commit nguyên tử; nó chỉ giữ lock và connection lâu hơn trong khi kết quả bên ngoài vẫn có thể không rõ.

Muốn phối hợp các ranh giới này, cần một hợp đồng riêng với dependency. Outbox là bản ghi ý định gửi được lưu cùng thay đổi nghiệp vụ trong một transaction; worker gửi nó sau commit và có thể gửi lại. Inbox/dedup ghi identity của thông điệp hoặc callback đã xử lý **cùng tác dụng local trong transaction của consumer**, để lần giao lại không lặp tác dụng. Reconcile, hay đối soát, là hỏi hệ thống sở hữu resource về trạng thái hiện tại rồi sửa hoặc báo phần chênh lệch theo chính sách. Các cách này giúp phục hồi qua từng ranh giới nhưng không làm nhiều hệ thống commit như một transaction nguyên tử. Nếu cần bù trừ, compensation là một thao tác mới có thể thất bại.

Vì vậy hãy nói rõ phạm vi của bảo đảm: “một lần tạo order trong database này theo key trong 24 giờ” là câu có thể kiểm chứng; “hệ thống chạy đúng một lần” thường không mô tả đủ ranh giới và failure mode.

## 19. Expiry giới hạn thời gian chống trùng

Idempotency record chiếm storage và thường cần được dọn. API vì thế có thể công bố retention window, ví dụ giữ kết quả trong 24 giờ. Hết hạn, server không còn bảo đảm nhận ra một retry rất muộn.

Nếu client gửi lại key đã hết hạn, thao tác có thể chạy lại. Do đó expiry không phải chi tiết vận hành nhỏ: client cần biết retry window, và nghiệp vụ giá trị cao có thể cần giữ identity lâu hơn hoặc cung cấp truy vấn trạng thái theo order/reference riêng.

Cleanup cũng không nên xóa PROCESSING record đang có tác dụng phụ chưa được đối chiếu. Expiration policy cần tính đến thời gian tối đa của workflow, recovery và lưu giữ dữ liệu nhạy cảm.

## 20. Lỗi trước và sau khi có thể phát sinh tác dụng phụ

Một lỗi kiểm tra request trước khi operation bắt đầu thường có thể trả thẳng cho client mà không cần đánh dấu thành công. Nhưng sau khi ghi dữ liệu hoặc gọi dependency, timeout không còn chứng minh rằng chưa có tác dụng.

API phải quyết định lỗi nào là kết quả cuối cùng gắn với key, lỗi nào cho phép thử lại, và trạng thái không rõ được reconcile thế nào. Không nên xóa key mỗi khi gặp 5xx: lỗi có thể xuất hiện sau commit. Cũng không nên replay một lỗi tạm thời mãi mãi nếu operation chưa thực sự kết thúc.

Status 4xx hay 5xx chỉ là một phần thông tin. Chính sách retry phải dựa vào semantics operation và trạng thái side effect, như phân tích trong bài [thiết kế lỗi API](../api-errors-and-problem-details/).

### Recipe 7.16: retry không thay thế việc biết outcome

Recipe 7.16 trong Cookbook bắt đầu bằng việc xem response ban đầu trước khi quyết định retry. Một response lỗi do request phía caller thường cần sửa; 5xx hoặc mất kết nối có thể là tạm thời nhưng vẫn để lại outcome chưa rõ. Đây chỉ là hướng dẫn ban đầu: không retry mọi 5xx, và đừng kết luận “chưa commit” chỉ từ timeout. Nếu operation là POST hoặc có side effect không idempotent, retry cần key/fingerprint hoặc cách kiểm tra kết quả trước đó. Đặt retry budget ở một lớp, vì SDK, proxy, worker và job cùng retry sẽ nhân số lần gọi. Thảo luận lịch chờ và deadline nằm trong [note bulk và async](../api-bulk-operations-and-async-jobs/).

## 21. Ranh giới triển khai trong Go

Handler đọc header, kiểm tra cú pháp, xác thực request và xây input thuần. Service điều phối claim key, kiểm tra fingerprint, phân quyền và transaction của use case. Repository làm việc với constraint, transaction và câu lệnh database. Model/DTO chỉ giữ dữ liệu; không tự mở transaction hay gọi service.

~~~go
type CreateOrderInput struct {
    CustomerID string
    Items      []OrderItemInput
}

type IdempotencyScope struct {
    TenantID  string
    Operation string
    Key       string
}

type CreateOrderResult struct {
    OrderID  string
    Replayed bool
}
~~~

Đây chỉ là dạng dữ liệu. Quy tắc “cùng key phải cùng fingerprint” và các chuyển trạng thái nằm ở service/usecase; repository thực hiện các thao tác nguyên tử cần thiết. Handler ánh xạ lỗi miền sang response HTTP, không biến DTO thành nơi chứa policy.

Context request cần được truyền đến thao tác database để cancellation và deadline có hiệu lực. Nhưng client ngắt kết nối không tự hủy được side effect đã commit; service vẫn phải ghi trạng thái đủ để retry sau đó tra cứu.

## 22. Theo dấu request tạo đơn sau khi response mất

Client gửi:

~~~http
POST /orders
Idempotency-Key: "K-91"
Content-Type: application/json

{"customer_id":"c-42","items":[{"sku":"P-7","quantity":2}]}
~~~

Giả sử server xác thực scope, claim K-91, tạo O-730 và ghi response 201 vào cùng transaction. Database commit xong, response bị mất. Lần retry có cùng scope, key và fingerprint tìm thấy bản ghi hoàn tất, nên server trả lại kết quả chỉ O-730; nó không trừ tồn kho lần nữa.

Nếu retry xảy ra trước khi request đầu hoàn tất, nó thấy trạng thái PROCESSING. Server chờ có giới hạn hoặc trả response “đang xử lý” theo contract; nó không tạo O-731. Nếu transaction đầu rollback trước khi tạo tác dụng phụ, hệ thống có thể cho một request sở hữu lại key theo thiết kế lưu trữ.

Nếu cùng K-91 nhưng client đổi quantity từ 2 thành 4, fingerprint khác. Server báo lỗi key bị dùng lại sai; client phải tra trạng thái đơn O-730 trước khi quyết định gửi một ý định mới bằng key mới.

## 23. Trả lời câu hỏi: dùng lại key với payload khác?

Không chạy payload mới dưới key cũ và không replay response cũ như thể nó đại diện cho payload mới. So fingerprint trước khi tác động dữ liệu. Theo draft -09, khi resource phát hiện payload khác dưới cùng key, resource nên trả `422` kèm hướng dẫn; khi request gốc vẫn đang chạy, nên trả `409`. Nếu không có fingerprint, resource không phát hiện được payload khác và draft xử lý lần gửi đó như request trùng. Vì tài liệu vẫn là Internet-Draft, API phải công bố contract cụ thể của mình.

Client cần tạo key mới cho một ý định khác, nhưng trước đó nên tra trạng thái ý định cũ nếu kết quả của nó còn chưa rõ. Tạo key mới ngay sau timeout có thể tạo hai đơn nếu request đầu đã commit.

## 24. Reversible không đồng nghĩa idempotent

Lặp một thao tác idempotent nhằm đạt cùng trạng thái dự định; rollback nhằm khôi phục trạng thái trước đó. Ghi lại địa chỉ cũ lần nữa có thể là compensation, nhưng nếu người khác đã sửa địa chỉ sau đó, rollback mù sẽ xóa thay đổi mới.

ETag/If-Match có thể đặt điều kiện cho một lần bù trừ trên cùng tài nguyên. Khi một thao tác chạm nhiều service hoặc nhiều record, hoàn tác cần phối hợp và có thể thất bại một phần. Hãy mô hình hóa đó như workflow/compensation riêng, không gộp vào hứa hẹn của idempotency key.

Với một record, sách đề xuất gửi request HTTP thứ hai để đặt property về giá trị cũ. Cách này chỉ an toàn nếu client còn biết giá trị trước đó và resource chưa bị người khác sửa theo cách cần giữ lại. Hãy dùng version validator như ETag/If-Match để server chỉ thực hiện lần bù trừ khi resource vẫn ở phiên bản mà client dự kiến. Đây là một HTTP write mới có điều kiện, không phải thao tác “quay ngược thời gian”.

Nếu cần khôi phục tài nguyên đã DELETE, HTTP không có method `UNDELETE` chuẩn. Service phải giữ đủ dữ liệu và công bố operation phục hồi riêng, chẳng hạn `undoDelete`, có thể nhận URL cũ cùng validator để chỉ khôi phục đúng phiên bản dự kiến. Nếu bản ghi đã bị xóa vĩnh viễn hoặc các hệ quả bên ngoài đã xảy ra, API không thể hứa khôi phục chỉ bằng cách phát lại request.

Ví dụ hai PUT trong Cookbook cho thấy validator thay đổi theo từng phiên bản: client GET resource, nhận `ETag: E1`, rồi thay giá trị bằng PUT kèm `If-Match: E1`. Sau khi server cập nhật và trả phiên bản mới `E2`, request bù trừ gửi lại giá trị cũ với `If-Match: E2`. Nếu resource đã đổi lần nữa, lần undo bị từ chối thay vì xóa chỉnh sửa mới hơn. Có một lỗi header trong ví dụ in: sách ghi `If-Match` ở response đầu tiên; theo HTTP, response mang validator bằng `ETag`, còn `If-Match` là điều kiện trong request tiếp theo.

Với DELETE, sách minh họa request xóa có `If-Match`, sau đó gọi một lệnh phục hồi riêng bằng PUT; response `201 Created` kèm `Location` cho biết tài nguyên đã được tạo lại ở URL cũ. Command có thể đặt dưới URI tài nguyên cũ hoặc một đường dẫn như `/rollbacks/users/{id}`—đó là lựa chọn của contract. Cách này giúp client không phải giữ toàn bộ chi tiết để dựng lại resource, nhưng service phải lưu lịch sử đủ lâu. Nếu một action sửa nhiều resource, mọi service phụ thuộc đều cần hỗ trợ undo/rollback của mình; phối hợp đó khó hơn và có thể cần operator hoặc hỗ trợ thủ công khi tự động khôi phục không đủ.

## 25. Chọn cơ chế theo vấn đề đang giải quyết

Trước khi thiết kế, hãy xác định:

1. Client biết URL tài nguyên đích không? Nếu biết, PUT với representation xác định và precondition có thể phù hợp.
2. Server chọn ID hoặc operation là lệnh? POST có thể đúng, nhưng cần thêm idempotency contract nếu retry được yêu cầu.
3. Hai người sửa cùng resource? Dùng ETag/If-Match hoặc version check để phát hiện bản cũ.
4. Hai request là bản retry của cùng intent? Dùng key với scope, fingerprint, trạng thái, replay và expiry.
5. Tác dụng phụ nằm trong cùng transaction không? Nếu không, ghi rõ cách deduplicate và reconcile từng ranh giới.
6. Kết quả không rõ thì client tra cứu bằng gì? Đừng buộc họ tạo identity mới khi kết quả cũ chưa biết.

## 26. Nguồn đọc và phạm vi áp dụng

- *RESTful Web API Patterns and Practices Cookbook*, chương 7, Recipe 7.16, PDF vật lý pp.411–415 (R0411): tính lặp an toàn, outcome chưa rõ sau khi mất response, heuristic theo response ban đầu, cấu hình retry có giới hạn và ranh giới log nội bộ; lịch chờ và ngân sách deadline được giải thích trong note bulk/async.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 15.6.1–15.6.5: tác dụng idempotent của method và việc không phải mọi status lỗi server đều biểu thị sự cố tạm thời.


- *RESTful Web API Patterns and Practices Cookbook*, Ch.3, recipes 3.6/3.8/3.9, PDF pp.100–115: PUT-create, If-None-Match/If-Match, repeatable writes và rollback có điều kiện qua HTTP request hoặc command riêng; ví dụ p113 đặt `If-Match` sai vị trí response, cần dùng `ETag` theo RFC 9110. Ch.5, recipes 5.14–5.15, PDF pp.248–255: ID do client cấp, giới hạn của workflow chạy song song, create-only PUT, lost response, ETag và form client; pp.248–250 được đọc trong R0243, pp.251–255 trong R0251. Lời khuyên “dùng PUT cho mọi write” và status `409` cho ETag mismatch là lựa chọn/lỗi trong ví dụ sách, không phải semantics HTTP hiện hành.
- [RFC 9562 — Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562.html): đặc tả UUID hiện hành, thay thế RFC 4122 mà Cookbook trích dẫn.
- *The Design of Web APIs, Second Edition*, Ch.9, Exercise 9.3, PDF p.271: thao tác reschedule bằng PATCH cần được đánh giá theo ý nghĩa update và khả năng lặp.
- *The Design of Web APIs, Second Edition*, Chương 13 §13.5.6, PDF p.356, Hình 13.11: array replacement trong Merge Patch so với thao tác phần tử bằng JSON Patch; đối chiếu semantics retry/atomicity với [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html) và [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html).
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.2 “Making All Changes Idempotent,” physical PDF pp.275–276: conditional PUT-create with `If-None-Match: *`, conditional replacement with the ETag read by the client, and the author’s recommendation to use PUT for writes. The method recommendation is not a universal HTTP requirement; design the operation’s effect and retry contract explicitly.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.2, physical PDF pp.277–280: refreshed ETags, stale validators and 412, retry after a lost response, 410 Gone, and the author’s proposal to require validators on state-changing writes.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.8, physical PDF pp.306–307: full address-record GET/PUT across an intermediary, with the ETag returned by GET sent in If-Match for the full-resource update.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 13.1.1, 13.1.2, 13.2.2, 15.5.10, 15.5.13 và 15.5.21: semantics idempotent, If-Match/If-None-Match, đánh giá precondition, 409, 412 và 422. RFC cho phép 2xx trong một số retry có điều kiện chỉ khi server xác định thay đổi trước đã thành công.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§8.8.3, 9.2.2, 13.1.1–13.2, và 15.5.11–15.5.13: ETag là validator mờ của representation, If-Match dùng strong comparison, cách retry method idempotent, và semantics 410/412/404.
- [The Idempotency-Key HTTP Header Field, draft -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09), §§1–2.7, phiên bản 21/11/2026: key, fingerprint tùy chọn, expiry, request đang xử lý và gợi ý error handling. Đây là Internet-Draft đang phát triển, không phải RFC hoặc chuẩn cuối cùng.
- [RFC 9651 — Structured Field Values for HTTP](https://www.rfc-editor.org/rfc/rfc9651.html), §3.3.3: cú pháp structured string được draft -09 tham chiếu; RFC 9651 thay thế RFC 8941.
- [PostgreSQL 18 — INSERT](https://www.postgresql.org/docs/18/sql-insert.html): uniqueness conflict và atomic INSERT/UPDATE của ON CONFLICT DO UPDATE; đây là mô tả riêng của PostgreSQL, không suy rộng nguyên xi sang mọi database.
- [PostgreSQL 18 — Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): transaction định nghĩa phạm vi atomicity/snapshot trong database; không bao trùm dịch vụ bên ngoài.
- [Go package database/sql](https://pkg.go.dev/database/sql): transaction và thao tác database nhận context; ví dụ trong bài là minh họa thiết kế, cần kiểm tra driver thật.

- *The Design of Web APIs, Second Edition*, Chapter 9 Exercise 9.3, PDF p.271: evaluate the repeated effect and concurrency behavior of a PATCH rescheduling operation; compared with [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html), §§2–2.2, and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2 and 13.1.1.

*The Design of Web APIs, Second Edition*, Chương 12 §§12.5.1–12.5.4, PDF tr. 319–321: lost update, semantics method, phát hiện giao dịch trùng và cập nhật có điều kiện bằng ETag/If-Match.

### Ghi chú liên quan

- [Lỗi API và Problem Details](../api-errors-and-problem-details/)
- [Handler, service và repository](../architecture-ports-adapters-and-data-boundaries/)
- [Model thuần dữ liệu, rule ở service](../plain-models-and-service-rules/)
- [Ranh giới handler, service, repository](../architecture-ports-adapters-and-data-boundaries/)
- [Model dữ liệu thuần và quy tắc ở service](../plain-models-and-service-rules/)

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.539 (printed p.501), Exercise 9.3: đánh giá riêng ý nghĩa của thao tác đặt lại lịch, ảnh hưởng khi request được lặp lại và cách bảo vệ cập nhật đồng thời; phần phân biệt operation nghiệp vụ nằm ở bài HTTP.

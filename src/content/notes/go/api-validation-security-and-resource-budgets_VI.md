---
title: "Validation, an toàn và ngân sách tài nguyên cho API Go"
category: "Go"
tags: ["golang", "api-security", "validation", "ssrf", "resource-limits"]
description: "Theo dấu dữ liệu không tin cậy từ request đến tác vụ tốn tài nguyên và request outbound; đặt giới hạn ở đúng ranh giới thay vì chỉ kiểm tra định dạng."
updated: 2026-11-27
translationKey: "go/api-validation-security-and-resource-budgets"
---

Một API cho phép khách hàng đăng ký webhook bằng cách gửi lên một URL. Server lưu URL đó rồi chủ động gọi nó để báo sự kiện. Một ngày, một request đổi URL thành địa chỉ của dịch vụ chỉ server mới truy cập được. URL vẫn có thể đúng cú pháp; điều nguy hiểm nằm ở việc server đang dùng quyền mạng của chính nó để đi theo dữ liệu do khách hàng chọn.

Đây là một ví dụ của **SSRF** (*Server-Side Request Forgery*). Nhưng điểm yếu bắt đầu sớm hơn: API chưa xác định dữ liệu nào được phép đi qua, mỗi request được tiêu tốn bao nhiêu CPU, bộ nhớ, thời gian và kết nối, hay server được phép gọi tới đâu. Ta sẽ lần theo những ranh giới đó từ lúc đọc request cho đến khi server thực hiện một tác vụ outbound. Bài này tiếp nối [các operation và representation HTTP](/vi/notes/go/api-http-operations-and-representations/) và dùng [context](/vi/notes/go/context/) để truyền deadline.

## 1. Kiểm tra đúng định dạng chưa có nghĩa là an toàn

Giả sử endpoint nhận một lô hóa đơn, giải mã JSON, ghi vào database rồi gọi dịch vụ tính thuế. Request có thể là JSON hợp lệ nhưng vẫn chứa 200.000 hóa đơn. Một URL có thể phân tích được nhưng lại trỏ tới địa chỉ nội bộ. Một email có thể đúng định dạng nhưng người gửi không có quyền thay đổi email của tài khoản ấy.

Mỗi câu trên là một loại quyết định khác nhau. Nếu gom chúng thành một hàm tên `Validate` rồi cho rằng mọi dữ liệu qua hàm đó đều an toàn, ta sẽ bỏ sót câu hỏi quan trọng nhất: **hợp lệ cho mục đích nào, trong giới hạn nào, và đối với hành động nào?**

## 2. Bốn lớp kiểm tra giải quyết bốn vấn đề

Ta có thể tách các quyết định thành bốn lớp để biết mỗi lớp cần kiểm tra điều gì:

| Lớp | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Cú pháp | Dữ liệu có thể được phân tích và có hình dạng mong đợi không? | JSON có trường `items`; URL có scheme và host |
| Giới hạn dữ liệu | Kích thước và số lượng có nằm trong ngân sách không? | Body không vượt quá giới hạn; một lô có tối đa N phần tử |
| Ý nghĩa nghiệp vụ | Giá trị có hợp lệ trong quy trình này không? | Ngày kết thúc không trước ngày bắt đầu |
| Quyền và đích đến | Actor có được làm việc đó trên object hoặc destination này không? | Người dùng sở hữu đơn; webhook chỉ gọi đối tác đã được cho phép |

Lớp trước không thay lớp sau. `url.Parse` có thể tách một URL thành các thành phần; nó không chứng minh host được phép gọi. JSON Schema có thể mô tả `maxItems`; schema không tự làm server từ chối request nếu implementation không chạy validator. Một email đúng dạng vẫn có thể thuộc tài khoản khác.

## 3. Đặt mỗi rule ở ranh giới có đủ thông tin

Handler là nơi nhận dữ liệu bên ngoài. Tại đây, ta kiểm tra giới hạn giao thức như body bytes, content type và dạng cấu trúc để request không làm bộ giải mã tiêu tốn vô hạn tài nguyên. DTO chỉ giữ dữ liệu và JSON tags; theo [quy ước về model thuần dữ liệu](/vi/notes/go/plain-models-and-service-rules/), không nhét business logic hay luồng validation vào struct.

Use case hoặc service quyết định quy tắc nghiệp vụ: ví dụ số lượng tối đa theo loại đơn, khoảng ngày được phép, có được tạo webhook hay không, và tài khoản nào được cấu hình nó. Adapter outbound chịu trách nhiệm tạo kết nối theo chính sách mạng: host, port, DNS, timeout, redirect và kích thước response. Mỗi lớp có một quyết định rõ ràng; không lớp nào được mặc định rằng lớp kia đã bảo vệ mọi thứ.

Một giới hạn giao thức có thể được dùng chung, nhưng rule nghiệp vụ cần nằm cạnh hành động mà nó bảo vệ. Ví dụ, `maxItems=100` của endpoint import là một hợp đồng của endpoint; nó không phải lý do để thêm một phương thức `Validate()` vào model hóa đơn.

## 4. Chặn sớm trước khi công việc trở nên đắt

Hãy nhìn thứ tự xử lý của một request:

1. Nhận header và body từ mạng.
2. Giải mã JSON, cấp phát string, slice và object.
3. Kiểm tra quyền và quy tắc nghiệp vụ.
4. Ghi database hoặc gọi dịch vụ khác.
5. Tạo response.

Nếu chỉ phát hiện lô có 100.000 phần tử ở bước 3, server đã đọc và có thể đã cấp phát bộ nhớ cho toàn bộ body. Nếu đợi tới bước 4 mới nhận ra request sẽ gây 10.000 lời gọi thuế, tài nguyên upstream đã bị tiêu thụ.

Vì vậy, đặt giới hạn rẻ và có thể kiểm tra sớm ở trước bước tốn kém: body bytes trước decode; số phần tử trong lúc đọc hoặc ngay khi cấu trúc được kiểm soát; quyền trước side effect; deadline trước khi chờ hệ thống khác. Giới hạn sau cùng là hàng rào bổ sung, không phải lý do để bỏ giới hạn ở các lớp trước.

## 5. Giới hạn body trước khi giải mã JSON

`http.MaxBytesReader` bọc body của request và trả lỗi nếu lần đọc vượt giới hạn. Nó giới hạn số byte thực sự được đọc, vì thế vẫn hữu ích khi body không gửi `Content-Length` đáng tin cậy. `Server.MaxHeaderBytes` thì chỉ giới hạn header và request line; nó **không** giới hạn body.

Ví dụ sau minh họa vị trí đặt giới hạn. Mức 64 KiB chỉ là con số giả định cho một cấu hình webhook nhỏ; endpoint thật cần chọn giới hạn theo dữ liệu hợp lệ mà nó phải nhận.

~~~go
const maxWebhookConfigBytes = 64 << 10 // ví dụ: 64 KiB

func decodeWebhookConfig(w http.ResponseWriter, r *http.Request) (CreateWebhookRequest, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxWebhookConfigBytes)
	defer r.Body.Close()

	var input CreateWebhookRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&input); err != nil {
		return CreateWebhookRequest{}, err
	}
	return input, nil
}
~~~

Trong handler hoàn chỉnh, cần phân biệt `*http.MaxBytesError` với JSON sai để trả response phù hợp; lỗi vượt body limit thường ánh xạ thành `413 Content Too Large`. Cũng cần từ chối dữ liệu rác hoặc JSON thứ hai sau object đầu tiên. `DisallowUnknownFields` là một lựa chọn làm hợp đồng chặt hơn, không phải biện pháp giới hạn kích thước. Mọi đường đọc body phải đi qua wrapper này, và body cần được đóng khi xử lý xong.

## 6. Giới hạn cấu trúc ở bên trong body

Một body nhỏ vẫn có thể yêu cầu nhiều việc nếu nó chứa nhiều phần tử nhỏ, nhiều trường tùy ý hoặc cấu trúc lồng sâu. Hợp đồng nên đặt giới hạn cho những chiều có thể làm chi phí tăng: độ dài chuỗi, số trường, số item, độ dài danh sách lồng nhau, số operation trong batch và độ sâu nếu định dạng/parser hỗ trợ kiểm soát điều đó.

JSON Schema 2020-12 có các keyword như `maxLength`, `maxItems`, `maxProperties`, `minimum` và `maximum` để mô tả một phần những giới hạn ấy. Chúng làm hợp đồng dễ đọc và có thể giúp code sinh client, nhưng runtime phải thực sự validate. Validator cũng có thể có cấu hình `format` khác nhau; schema không thay thế kiểm tra nghiệp vụ hoặc authorization.

Với mảng lớn, decode toàn bộ thành slice rồi mới đếm có thể đã tốn phần lớn bộ nhớ cần hạn chế. Khi số phần tử là rủi ro chính, đọc theo stream và dừng ngay sau ngưỡng, hoặc chọn body cap đủ nhỏ để giới hạn tổng chi phí trước khi decode. Nếu chấp nhận nội dung nén, cần có giới hạn cho cả bytes truyền vào lẫn bytes sau giải nén; một giới hạn trên dữ liệu nén không giới hạn lượng dữ liệu đã nở ra.

## 7. Giới hạn query, upload và phần việc được nhân lên

Body không phải nguồn duy nhất tạo chi phí. Một `page_size=1000000`, một danh sách hàng nghìn ID, query có nhiều bộ lọc kết hợp, upload rất lớn, hay endpoint batch có thể làm database, CPU hoặc bộ nhớ phải xử lý nhiều hơn caller dự đoán.

Đặt trần cho page size, số ID, số phần tử trong batch, kích thước file và tổng số operation trong một request. Khi việc đọc dữ liệu có thể mở rộng theo số record, cần phân trang hoặc một dạng tiếp tục có giới hạn. Với nội dung file, kiểm tra kích thước thực tế khi đọc; không chỉ dựa vào header do client khai báo.

Nếu một request tạo ra N truy vấn hoặc N lệnh gửi SMS, ta cần xem chi phí theo N. Một request HTTP duy nhất vẫn có thể tạo hàng nghìn công việc downstream. Rate limit đếm request sẽ không chặn được mọi kiểu fan-out; giới hạn kích thước batch hoặc ngân sách theo operation vẫn cần thiết.

## 8. Ngân sách của request phải bao gồm thời gian chờ

Giới hạn byte không giúp nếu handler chờ upstream vô hạn. Một deadline nên bao trùm ngân sách thời gian mà request được phép dùng, còn các lời gọi downstream có thể nhận deadline con ngắn hơn để phần còn lại của request còn thời gian hoàn tất.

Trong Go, `context.WithTimeout` tạo context có thể hủy khi hết giờ. Hàm gọi database hoặc HTTP client phải nhận context và truyền nó tiếp; chỉ tạo context mà adapter bỏ qua thì không dừng được công việc. Luôn gọi cancel để giải phóng timer và liên kết của context khi xử lý xong. `http.Client.Timeout` cũng có thể đặt trần cho toàn bộ request outbound, gồm lúc kết nối, redirect và đọc response body; giá trị 0 nghĩa là không đặt timeout. Dù dùng cách nào, giới hạn byte response vẫn là một ngân sách riêng.

~~~go
func (s *WebhookService) SendTest(ctx context.Context, target Target) error {
	callCtx, cancel := context.WithTimeout(ctx, 2*time.Second) // ví dụ theo SLO
	defer cancel()
	return s.sender.Send(callCtx, target)
}
~~~

Hai giây không phải mặc định đúng cho mọi dịch vụ. Chọn deadline theo SLA, thời gian xử lý thực tế và số hop còn lại. Timeout giới hạn thời gian chờ, nhưng code đang tính CPU hoặc thư viện không quan sát context vẫn có thể tiếp tục chạy; ta cần giữ công việc hữu hạn và truyền việc hủy đến đúng nơi.

## 9. Giới hạn đồng thời và tốc độ theo chi phí

Rate limit giới hạn tần suất request; concurrency limit giới hạn số việc cùng chạy; quota giới hạn tổng lượng tiêu thụ trong một khoảng thời gian. Chúng giải quyết các hình thức cạnh tranh tài nguyên khác nhau.

Một endpoint gửi email có thể chỉ cần vài mili giây CPU nhưng tạo chi phí tiền cho mỗi lần gọi. Một endpoint phân tích báo cáo có thể không gọi dịch vụ trả phí nhưng giữ nhiều CPU và kết nối trong vài giây. Tùy hành vi, ta có thể cần kết hợp giới hạn theo actor hoặc tenant, giới hạn số lần cho operation nhạy cảm, worker pool, semaphore, hàng đợi hữu hạn, hoặc trần chi tiêu với nhà cung cấp.

Khi hàng đợi đầy, hệ thống cần từ chối hoặc trì hoãn công việc theo hợp đồng đã thiết kế; một hàng đợi không giới hạn chỉ biến quá tải tức thời thành bộ nhớ tăng dần. Nếu trả `429 Too Many Requests`, response có thể kèm `Retry-After` để hướng dẫn client chờ; status code không tự thực hiện rate limiting.

### Hạn mức cần có cách giải thích và cách báo cho consumer

*The Design of Web APIs* minh họa một dịch vụ chuyển tiền giới hạn số request mỗi consumer trong một phút. Gateway trả `429 Too Many Requests` khi client chạm hạn mức; `Retry-After` giúp client biết lúc nào nên thử lại. Hạn mức có thể khác theo gói dịch vụ và đổi khi tải, chi phí hoặc hạ tầng thay đổi. Vì vậy hãy mô tả quota như policy vận hành hiện tại, không phải cam kết rằng một request chắc chắn được chấp nhận; phối hợp giữa các API và đội vận hành gateway để giới hạn không mâu thuẫn.

Các header `X-RateLimit-Limit`, `X-RateLimit-Remaining` và `X-RateLimit-Reset` trong ví dụ của sách là quy ước do provider đặt, không phải bộ tên header chuẩn chung. RFC 6648 không khuyến nghị tiền tố `X-` cho extension mới. Tính đến 27/11/2026, IETF HTTPAPI có Internet-Draft `draft-ietf-httpapi-ratelimit-headers-12`, công bố ngày 20/11, đề xuất `RateLimit-Policy` và `RateLimit`. Đây vẫn là bản nháp đang làm việc, chưa phải RFC hay chuẩn đã hoàn tất. Nếu triển khai theo draft, hãy ghim phiên bản, theo dõi thay đổi và thiết kế client chịu được việc header không có mặt. Khi response có cả `Retry-After` lẫn `RateLimit`, draft-12 yêu cầu `Retry-After` được ưu tiên; khoảng hiệu lực của `RateLimit` có thể được bỏ qua.

Phần tổng kết hiệu năng API trong Chương 13 nhắc lại cùng nguyên tắc: giới hạn chỉ giúp client lẫn provider khi contract nói được điều gì xảy ra lúc vượt quota. Vì vậy hãy xem `429`, `Retry-After` và header quota như một giao kèo giữa API, gateway và client; không coi một header là cơ chế tự giới hạn tải.

Rate limit cũng không thay thế giới hạn kích thước, page size, concurrency hay ngân sách theo chi phí. Một request báo cáo có thể đắt hơn nhiều request đọc đơn giản; policy có thể cần tính theo operation, actor/tenant hoặc tài nguyên bị tiêu thụ thay vì chỉ đếm request. Xem thêm [ngân sách truy vấn và page size](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để tách hai loại giới hạn.

## 10. Ghép các giới hạn thành một ngân sách có thể vận hành

Một endpoint thường cần nhiều trần đồng thời: header bytes, body bytes, field lengths, item count, page size, thời gian, số kết nối đang mở, số lần gọi upstream và số lần gọi theo tenant. Mỗi giới hạn nên gắn với một nguồn chi phí cụ thể và có chủ sở hữu cấu hình rõ ràng.

`http.Server.ReadHeaderTimeout` bảo vệ thời gian đọc header; `ReadTimeout` có phạm vi đọc toàn request; `WriteTimeout` giới hạn việc ghi response; `IdleTimeout` giới hạn thời gian chờ request kế tiếp trên kết nối keep-alive. Mỗi trường có phạm vi riêng. Ví dụ, chỉ đặt `MaxHeaderBytes` không chặn body lớn; chỉ đặt timeout ở server cũng không đặt trần cho một lời gọi dịch vụ ngoài.

Chọn giá trị quá cao thì giới hạn ít tác dụng; chọn quá thấp làm từ chối dữ liệu hợp lệ và tạo lỗi cho người dùng. Bắt đầu bằng hợp đồng nghiệp vụ và mức tối đa thật cần thiết, sau đó quan sát phân phối kích thước, thời gian, fan-out và chi phí. Dùng số liệu để điều chỉnh, nhưng không log nguyên payload nhạy cảm chỉ để đo nó.

## 11. Xác định dữ liệu và operation nào thật sự cần tồn tại

*The Design of Web APIs* nhắc ta hỏi trước tiên liệu dữ liệu hoặc operation nhạy cảm có cần xuất hiện trong API không. Dữ liệu nhạy cảm không chỉ là số thẻ hay mật khẩu: tên, số điện thoại, địa chỉ, vị trí và thông tin có thể kết hợp để nhận diện một người cũng có thể gây hại nếu lộ. Mức độ nhạy cảm phụ thuộc bối cảnh và cần được xác nhận với người phụ trách bảo mật, quyền riêng tư hoặc pháp lý.

Nếu mobile client không cần số điện thoại để hiển thị hồ sơ, response không nên gửi nó. Nếu không có use case nào đọc hồ sơ, endpoint ấy không cần được tạo chỉ vì database có trường đó. Bớt một trường hoặc một operation làm giảm nơi dữ liệu có thể bị đọc, cache, ghi log hay xuất sang hệ thống khác.

Một workout có thể cần ngày, loại hoạt động và thời lượng để vẽ lịch sử tập luyện, nhưng không nhất thiết cần trả toàn bộ tọa độ GPS kèm timestamp. Chuỗi tọa độ có thể tiết lộ tuyến đường, giờ sinh hoạt và nơi người đó thường xuất phát hoặc kết thúc. Nếu tính năng chỉ cần bản tóm tắt, hãy trả bản tóm tắt; nếu một tính năng khác thật sự cần bản đồ, hãy thiết kế quyền và operation cho phần dữ liệu chi tiết đó.

Đừng hiểu tối giản là bỏ dữ liệu khiến sản phẩm không còn đáp ứng nhu cầu. Trước hết xác định actor, mục đích và dữ liệu cần thiết cho mục đích ấy; sau đó giảm mức chi tiết hoặc chọn operation khác nếu vẫn đáp ứng được nhu cầu.

### Bài tập 12.1: vị trí GPS có thể nhạy cảm, nhưng cũng có thể phục vụ một nhu cầu thật

Trong lời giải ở Appendix 18, tên, điện thoại, email và ngày sinh của bệnh nhân được xem là dữ liệu nhận diện cần cân nhắc loại bỏ. Vị trí GPS phụ thuộc vào mục đích: chuỗi tọa độ có thể tiết lộ nơi một người đi qua, nhưng cũng có thể cần để tính quãng đường hoặc độ khó của một tuyến. Nếu consumer chỉ cần kết quả, API có thể trả quãng đường và chỉ báo đã tính thay vì toàn bộ tọa độ; nếu một use case thực sự cần bản đồ, dữ liệu chi tiết cần một ranh giới truy cập phù hợp. Trước khi xóa field, hãy hỏi ai dùng nó và để làm gì. Với thao tác dùng chung, có thể giới hạn dữ liệu cho người không sở hữu hồ sơ; đây là quyết định theo quyền và mục đích, không phải quy tắc loại bỏ GPS cho mọi sản phẩm.

## 12. Giảm độ nhạy và tách hành động có rủi ro khác nhau

Sách đưa ra những cách giảm dữ liệu: thay số thẻ đầy đủ bằng bốn số cuối; chỉ giữ tên chủ thẻ thay vì cả tên, số điện thoại và địa chỉ; thay tên merchant bằng nhóm như “nhà hàng”; hoặc gom số tiền thành các khoảng “thấp”, “vừa”, “cao”. Mỗi lần giảm chi tiết đều đổi khả năng sử dụng dữ liệu. Khi đối tác cần tính toán mà không thấy số tiền thật, homomorphic encryption là một hướng chuyên biệt: có thể tính trên dữ liệu mã hóa nhưng kéo theo độ phức tạp và không phù hợp mặc định cho mọi API.

Nếu một operation vừa sửa thông tin thông thường vừa phê duyệt giao dịch nhạy cảm, tách thành operation riêng có thể giúp quyền, audit và quy trình vận hành rõ hơn. Sách minh họa việc tách bước **kiểm tra một giao dịch bất thường** khỏi bước **thực hiện chuyển tiền**: một consumer có thể được phép khởi tạo giao dịch nhưng không được tự phê duyệt trường hợp rủi ro cao. Hai operation cần quy tắc đầu vào, quyền và side effect riêng.

Một hệ thống cũng có thể dành API quản trị chuyển tiền riêng cho nhân viên có trách nhiệm xử lý ngoại lệ, trong khi API chuyển tiền thông thường phục vụ các consumer khác. Tách API có thể giúp giới hạn tập consumer và scope được cấp, nhưng không tự bảo vệ dữ liệu hay bảo đảm implementation đúng. Mỗi API vẫn phải mô tả đầy đủ use case của actor tương ứng; quá trình tách còn có thể làm lộ bước nghiệp vụ đang thiếu, chẳng hạn ai được phê duyệt và người thực hiện biết kết quả ra sao. Tách endpoint một mình không phải authorization: implementation vẫn phải chọn đúng property trả về và kiểm tra quyền trước mỗi side effect.

Bulk là một capability riêng cần cấp có chủ đích. §13.7.7 của *The Design of Web APIs* đưa ví dụ partner được tạo nhiều application trong một request, còn mobile app chỉ được tạo từng application một. Đừng suy quyền bulk từ quyền tạo một item: scope `application:create:bulk` có thể giới hạn actor và operation, nhưng server vẫn phải kiểm tra tenant, ownership, trạng thái và quy tắc nghiệp vụ của từng item trước khi ghi. Nếu policy bắt buộc all-or-nothing, kiểm tra cả batch trước mọi side effect hoặc dùng transaction thật trong phạm vi nó bảo vệ.

## 13. HTTPS bảo vệ một chặng, không xóa mọi bản sao

HTTPS mã hóa dữ liệu giữa hai điểm kết thúc TLS của một chặng, tức hai nơi bắt đầu và giải mã kết nối đó. URL và body vẫn có thể được ghi ở ứng dụng client, reverse proxy, API gateway, access log, trace hoặc hệ thống hỗ trợ. Khi TLS kết thúc tại proxy, proxy nhìn thấy nội dung trước khi chuyển tiếp qua chặng kế tiếp.

Vì vậy, với từng trường nhạy cảm, hãy hỏi nó xuất hiện ở URL, body, response, exception, log, metric hay trace nào. Cần có chính sách che hoặc bỏ trường khỏi log, giới hạn ai được xem telemetry, và tránh đưa dữ liệu bí mật vào thông báo lỗi. HTTPS vẫn cần thiết cho credential và nội dung truyền qua mạng; nó chỉ không thay các kiểm soát tại endpoint và nơi lưu trữ.

Nếu thành phần trung gian như gateway không được phép đọc một số field, mã hóa ở tầng ứng dụng có thể bảo vệ nội dung tới thành phần cuối đã định, nhưng chỉ người giữ khóa mới giải mã được và các endpoint vẫn nhìn thấy plaintext. Chữ ký có thể giúp phát hiện payload bị thay đổi hoặc kiểm chứng nguồn theo mô hình khóa đã chọn; chữ ký không giấu nội dung, không cấp quyền nghiệp vụ và tự nó không ngăn replay. Cần phân biệt mục tiêu, vòng đời khóa và nơi xác minh; dùng cơ chế đã được đánh giá thay vì tự thiết kế thuật toán mật mã.

Hình 12.6 lần theo request từ ứng dụng của consumer, qua Internet và gateway, đến API của provider. HTTPS bảo vệ từng chặng giữa hai TLS endpoint; nó không ngăn ứng dụng, gateway, access log hay hệ thống hỗ trợ ghi lại URL hoặc body. Vì vậy, phải xem cả các thành phần nằm ngoài quyền kiểm soát của provider và consumer, rồi lần theo nơi dữ liệu được giải mã, lưu hoặc ghi telemetry.

Bài tập 12.2 nêu một endpoint tra cứu công khai dạng <code>GET /identifiers?id=…&amp;country=BRA</code>. Nếu định dạng ID dễ đoán, người gọi có thể thử nhiều giá trị và dùng response để xác nhận một ID có thật hay không. Query còn có nguy cơ xuất hiện trong history, access log, proxy và telemetry. Chuyển tiêu chí nhạy cảm sang body, chẳng hạn <code>POST /identifier-searches</code>, có thể giảm lộ qua URL nhưng không ngăn enumeration: endpoint vẫn cần mục đích truy cập rõ, authorization phù hợp, giới hạn tần suất/chi phí và response không tiết lộ thêm dữ liệu. Nếu body nhạy cảm, chính sách log vẫn phải che hoặc bỏ nó.

Trước khi thêm mã hóa hoặc chữ ký, hãy thống nhất với người phụ trách bảo mật: bảo vệ toàn bộ request/response hay chỉ một vài field; áp dụng cho mọi consumer hay chỉ nơi có rủi ro cụ thể; thành phần nào được mã hóa/ký; và consumer lấy, trao đổi, xoay vòng hoặc thu hồi khóa ra sao. Mô tả rõ lựa chọn đó ở cấp operation, request, response hoặc property để bên tích hợp biết họ phải tạo và xử lý dữ liệu thế nào. Nếu ký thông điệp HTTP, bên ký phải chọn rõ các thành phần được ký; verifier chỉ có thể dựa vào phần thực sự được bảo vệ. Chống replay còn cần quy tắc riêng như nonce dùng một lần hoặc thời hạn được phía nhận kiểm tra. Nếu cần vừa giấu nội dung vừa phát hiện sửa đổi, có thể kết hợp mã hóa với chữ ký theo một protocol đã được định nghĩa; tài liệu phải nói rõ ai mã hóa, ai ký, ai giải mã hoặc xác minh, và dùng khóa nào.

## 14. POST không tự biến dữ liệu thành bí mật

Query string thường xuất hiện trong access log, lịch sử trình duyệt và telemetry. Không đặt bearer token vào URI query; RFC 6750 khuyến cáo tránh cách truyền này vì URL dễ bị ghi lại. Nếu bộ lọc tìm kiếm chứa dữ liệu nhạy cảm, có thể chuyển chúng khỏi URL vào body, chẳng hạn `POST /holders/search`. Không dùng lại `POST /holders` nếu route đó mang nghĩa tạo holder; một đường dẫn search riêng làm rõ request đang truy vấn. Nếu mô hình tài nguyên của sản phẩm dễ hiểu hơn với một search resource, có thể đặt tên như `/holder-searches`. Path không quyết định quyền riêng tư: body cũng có thể bị log, nên đổi GET thành POST không thay chính sách log, mã hóa lưu trữ hay phân quyền. Credential trong `Authorization` header cũng cần được che khỏi log.

Một mã định danh do hệ thống khác cấp, như số định danh cá nhân, có thể được biết rộng rãi và không nên xuất hiện trong path chỉ vì nó là duy nhất. Dùng ID nội bộ của holder cho các thao tác tài nguyên, rồi cung cấp operation tìm kiếm có quyền kiểm soát để ánh xạ dữ liệu định danh bên ngoài sang ID nội bộ. ID nội bộ tránh đưa thông tin nhận diện trực tiếp vào URL; nó vẫn có thể xuất hiện trong log và không chứng minh người gọi được phép đọc object.

Một ID khó đoán không phải bằng chứng về quyền sở hữu. Dữ liệu trong body vẫn là input không tin cậy và vẫn phải được đối chiếu với principal, tenant và operation như bài [xác thực, phân quyền và cách ly tenant](/vi/notes/go/api-authentication-authorization-and-tenants/) đã trình bày. Bài này tập trung vào nơi dữ liệu có thể lộ và cách giới hạn chi phí xử lý nó.

## 15. Lỗi và telemetry cần đủ dùng mà không mở thêm đường lộ

Client thường cần biết request sai ở đâu và có thể sửa thế nào; họ không cần stack trace, hostname nội bộ, địa chỉ IP, câu truy vấn hay credential. Log nội bộ cần đủ thông tin để điều tra nhưng không nên lưu access token, toàn bộ webhook URL có query bí mật, body cá nhân hay response upstream nguyên vẹn.

Thay vì ghi URL đầy đủ, có thể ghi integration ID, host đã được chuẩn hóa nếu chính sách cho phép, thời gian, số byte và loại lỗi đã phân loại. Thay vì phản hồi nguyên văn body của endpoint được gọi, trả một kết quả ổn định như “đích webhook không phản hồi đúng hạn” cùng mã tham chiếu. Kể cả khi response chỉ lộ qua thời gian hoặc độ dài, nó cũng có thể giúp caller dò trạng thái nội bộ; cần tránh phản hồi làm proxy cho dịch vụ bị gọi.

## 16. SSRF biến server thành người gọi hộ

Server-Side Request Forgery xảy ra khi chức năng của server dùng dữ liệu từ caller để tạo request tới một đích không được kiểm soát đúng. Những chỗ hay gặp gồm tải ảnh từ URL, xem trước liên kết, cấu hình webhook, tích hợp callback và tùy chỉnh SSO.

Caller không cần tự kết nối được tới mạng nội bộ. Họ chỉ cần khiến server có quyền mạng rộng hơn gửi request thay mình. Đích đó có thể là localhost, một dịch vụ trong VPC, trang quản trị hoặc metadata service trên hạ tầng cloud. Nếu API trả nội dung nhận được, lỗ hổng còn cho phép đọc dữ liệu; nếu chỉ trả thời gian hoặc mã lỗi, vẫn có thể tiết lộ liệu cổng hay dịch vụ có tồn tại.

## 17. Vì sao kiểm tra URL một lần vẫn chưa đủ?

URL có nhiều phần: scheme, userinfo, host, port, path, query và fragment. Parser giúp tách những phần này theo một quy tắc. Nó không trả lời liệu host đó thuộc đối tác tin cậy, DNS sẽ trả IP nào lúc kết nối, IP đó có phải mạng nội bộ hay không, hoặc request có bị chuyển hướng sang host khác không.

`net/url.Parse` có nhiệm vụ phân tích URL; tài liệu Go nói URL có thể là relative hoặc absolute và một hostname thiếu scheme có thể mơ hồ. Một lần parse thành công không phải policy an toàn. So sánh chuỗi URL thô bằng prefix cũng không phải allowlist: host có userinfo, dấu chấm, port hay dạng biểu diễn khác khiến chuỗi bề ngoài gây hiểu nhầm. Parser cũng cần được cập nhật: Go đã công bố GO-2026-4601 cho lỗi `net/url` xác thực chưa đủ thành phần host/authority. Advisory liệt kê các bản trước Go 1.25.8 và các bản Go 1.26.0 prerelease trước 1.26.1 là bị ảnh hưởng. Bản vá sửa lỗi parser cụ thể; nó vẫn không thay policy về destination.

DNS tạo thêm một ranh giới thời gian: nếu code kiểm tra một địa chỉ rồi HTTP client tự phân giải host lại, địa chỉ thật được kết nối có thể khác địa chỉ vừa kiểm tra. Redirect cũng thay đổi đích sau lần kiểm tra đầu. Chính sách cần áp dụng vào destination thực tế của từng hop, không chỉ URL ban đầu.

## 18. Thiết kế đường gọi outbound theo loại nhu cầu

Nếu chỉ gọi một số đối tác đã biết, ưu tiên nhận `integrationID` thay vì URL tùy ý. Server tra cấu hình do mình quản lý, tự dựng scheme, host, port và path cho operation cần gọi. So sánh host đã chuẩn hóa theo allowlist chính xác; quyết định cả việc dùng redirect, DNS, cổng và loại nội dung được nhận.

Nếu sản phẩm thật sự phải gọi tới URL do người dùng chọn trên internet, bề mặt rủi ro lớn hơn. Dùng parser được duy trì và một policy rõ ràng cho scheme/port; loại các đích loopback, private, link-local, multicast và metadata; kiểm tra cả IPv4 lẫn IPv6; ràng buộc kết nối với IP đã kiểm tra để DNS rebinding không đổi đích giữa kiểm tra và dial. Tắt redirect tự động hoặc kiểm tra lại từng đích chuyển hướng. Thêm egress firewall hoặc network isolation để code lỗi vẫn không thể truy cập mạng nhạy cảm.

Mỗi request outbound cần deadline, giới hạn response thực đọc, số lần thử lại và concurrency. `http.Client.Timeout` bao trùm cả việc đọc body; nếu tự đọc body theo stream thì dừng khi vượt ngưỡng thực tế, không dựa riêng vào `Content-Length` mà host đích gửi. Ví dụ, đọc tối đa một byte vượt trần để nhận ra response quá lớn mà không buffer toàn bộ:

~~~go
const maxResponseBytes int64 = 256 << 10

defer resp.Body.Close()
body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
if err != nil {
	return err
}
if int64(len(body)) > maxResponseBytes {
	return ErrResponseTooLarge // lỗi nội bộ do use case/adapter định nghĩa
}
~~~

Không gửi header credential tùy ý, không chuyển tiếp body/headers trả về nguyên trạng, và đóng response body. Các lớp bảo vệ này bổ sung cho nhau: allowlist ứng dụng mô tả đích hợp lệ; mạng outbound giới hạn tác động nếu policy ứng dụng bị sai.

## 19. Luồng dữ liệu an toàn cho webhook Go

Một đường xử lý có thể chia trách nhiệm như sau:

| Bước | Lớp | Quyết định |
| --- | --- | --- |
| Nhận request | Handler | Giới hạn body trước decode; kiểm tra content type, độ dài tên, số lượng và cấu trúc |
| Tạo cấu hình | Use case | Xác thực actor được phép cấu hình webhook cho tenant; chỉ chấp nhận integration được hỗ trợ |
| Tạo request | Adapter outbound | Lấy host từ cấu hình tin cậy; dùng scheme/port/path đã định; deadline và response cap |
| Kết nối | Egress/network | Chỉ cho phép luồng mạng cần thiết; chặn metadata, loopback và mạng nội bộ ngoài nhu cầu |
| Ghi log/trả kết quả | Telemetry/handler | Ghi integration ID và lỗi đã phân loại; không trả raw body hay URL chứa bí mật |

Handler có thể dùng `MaxBytesReader` trước `json.Decoder`; use case vẫn kiểm tra quyền và ý nghĩa cấu hình; adapter không được nhận một URL tùy ý rồi coi việc parse là đủ. Các model/config structs chỉ giữ trường cần thiết, không tự kết nối mạng hay tự quyết định policy.

## 20. Ví dụ theo dấu: URL hợp cú pháp nhưng đích không được phép

Giả sử tenant **north** đăng ký webhook cho `invoice.paid`. Endpoint hiện nhận URL client gửi, lưu nó rồi gửi request kiểm tra. Tài khoản chạy API có quyền kết nối trong VPC và có thể truy cập metadata service của cloud. Với ví dụ này, hợp đồng đặt giới hạn minh họa: body tối đa 64 KiB, tối đa 20 event name, rule lồng tối đa 3 cấp; một lần gọi thử outbound có deadline 2 giây và response cap 256 KiB. Các con số này do sản phẩm chọn, không phải khuyến nghị chung.

| Request đang xét | Quyết định theo thứ tự | Việc nào được phép chạy? |
| --- | --- | --- |
| Cấu hình 8 KiB, 3 event, rule 2 cấp, integration hợp lệ | Đọc body, decode, kiểm tra tenant và policy; sau đó mới thử gọi đối tác | Được gọi với timeout và response cap; event chỉ gửi ID và loại event, không gửi hồ sơ khách hàng |
| Body 400 KiB, trong đó có hàng trăm event | `MaxBytesReader` báo vượt trần trong lúc đọc; handler từ chối trước khi use case bắt đầu | Không decode phần còn lại, không lưu cấu hình, không gọi downstream |
| Body 8 KiB nhưng có 80 event hoặc rule sâu hơn hợp đồng | Body cap giới hạn lượng parser đọc; validator cấu trúc từ chối count/depth trước side effect. Nếu chấp nhận cấu trúc đệ quy tùy ý, cần giới hạn depth ngay tại parser khi có thể | Không lưu cấu hình, không phát sinh lời gọi đối tác |
| Body nhỏ và đúng schema nhưng URL là `http://169.254.169.254/latest/meta-data/` | Cú pháp có thể parse được; destination policy từ chối IP metadata trước khi dial | Không tạo kết nối mạng |
| Đích được phép nhưng trả chậm hoặc gửi response 10 MiB | Deadline 2 giây dừng chờ; response cap dừng đọc khi vượt 256 KiB | Không chờ vô hạn và không buffer toàn bộ response |

Luồng an toàn đổi input URL tùy ý thành `integrationID=partner-webhooks`. Use case xác nhận tenant north có quyền dùng integration; adapter tra host do server quản lý; network egress chặn metadata và các mạng nội bộ không cần thiết. Nếu response đối tác chứa lỗi nội bộ, API chỉ lưu trạng thái đã phân loại như `unreachable` hoặc `rejected`; nó không trả body đó cho người đăng ký.

Thứ tự là điều quyết định: size và cấu trúc chặn việc đọc quá nhiều; quyền tenant chặn cấu hình trái phép; destination policy chặn server gọi sai đích; deadline và response cap giới hạn chi phí của lần gọi được phép. Allowlist không thay authorization, và body cap không thay SSRF defense.

## 21. Đổi một điều kiện: đối tác được phép trả redirect

Giả sử `hooks.partner.example` nằm trong allowlist nhưng trả `302 Location: http://127.0.0.1:8080/admin`. Nếu HTTP client tự theo redirect, kiểm tra host ban đầu không kiểm soát request thứ hai.

Go `http.Client` mặc định theo redirect và dừng sau một số hop liên tiếp; `CheckRedirect` cho phép áp policy riêng. Có thể cấu hình không theo redirect, nhưng `http.ErrUseLastResponse` trả response gần nhất cùng body còn mở, nên caller phải kiểm tra status và đóng body. Việc này vẫn phải đi cùng policy DNS/địa chỉ ở connect và egress controls.

Nếu nghiệp vụ bắt buộc theo redirect, trước từng hop cần áp dụng lại toàn bộ policy destination, giới hạn số hop và không chuyển credential nhạy cảm. Đổi đúng một điều kiện — từ “không có redirect” sang “được follow tự động” — đã mở thêm đường tới một đích khác, dù URL đầu hợp lệ.

## 22. Câu hỏi vận dụng: validate cú pháp URL có đủ không?

Một endpoint nhận callback URL, gọi `url.Parse`, thấy không có lỗi rồi gửi HTTP request. Nhóm phát triển nói rằng URL đã được validate. Request đó có thể vẫn truy cập dịch vụ nội bộ không? Hãy lần theo ít nhất ba cách đích cuối khác URL đầu.

**Lời giải:** Có. `url.Parse` chỉ phân tích cấu trúc; nó không xác nhận host được cho phép. Host có thể phân giải thành IP nội bộ; DNS có thể trả kết quả khác giữa lúc kiểm tra và lúc kết nối; hoặc server có thể tự theo redirect tới IP/host khác. Một proxy outbound cũng có thể thay đổi nơi request được gửi. Cần xác định destination policy theo chức năng, áp dụng nó lên địa chỉ thực sự được kết nối, tắt hoặc kiểm tra lại redirect, và giới hạn egress ở mạng. Sau đó mới bổ sung body/time/concurrency/response limits để một đích hợp lệ không thể giữ tài nguyên vô hạn.

## 23. Một lượt rà soát trước khi đưa endpoint vào dùng

Với mỗi endpoint mới hoặc thay đổi, hãy tự lần theo:

1. Input đến từ đâu, parser nào đọc nó, và có những giới hạn byte/cấu trúc nào trước khi cấp phát lớn?
2. Trường, danh sách, batch, trang kết quả, upload, thời gian và số lời gọi downstream có trần cụ thể chưa?
3. Rule cú pháp, nghiệp vụ, quyền object và chính sách destination có được phân biệt và đặt ở đúng lớp?
4. Request có chứa dữ liệu nhạy cảm nào trong URL, body, response, error, log, trace hay cache?
5. Nếu server gọi tới đích do user chọn, DNS, IP thực, port, scheme, proxy, redirect và response body được kiểm soát ra sao?
6. Khi timeout, hết quota hoặc đầy queue, side effect nào đã xảy ra và client nhận thông tin gì?
7. Giới hạn có phản ánh nhu cầu sản phẩm và chi phí thực tế không, hay chỉ là số tiện tay chưa được giải thích?

Nếu chỉ có regex, schema hoặc `url.Parse`, ta mới kiểm tra một phần đầu vào. API an toàn cần giới hạn việc nó có thể khiến hệ thống làm, dữ liệu nó có thể làm lộ, và đích mà server được phép tiếp cận.

## 24. Upload file cần kiểm tra trước body và sau khi nhận byte

Với file lớn, phát hiện sớm request chắc chắn bị từ chối có thể tránh truyền hàng trăm megabyte vô ích. Trước body, server có thể kiểm tra token, quyền trên resource đích, route, media type được khai báo và giới hạn request. Nếu biết kích thước vượt ngưỡng, trả `413 Content Too Large`; nếu không được phép, trả lỗi quyền phù hợp trước khi client gửi phần thân.

HTTP `Expect: 100-continue` cho client một điểm dừng trước khi gửi body:

1. Client gửi method, URI, header và `Expect: 100-continue` nhưng chưa gửi file.
2. Server hoặc intermediary có thể kiểm tra những gì biết được từ header.
3. Nếu muốn nhận body, server gửi `100 Continue`; nếu đã biết request không thể thực hiện, nó có thể gửi response cuối cùng như `401`, `403`, `404`, `413` hoặc `415`.
4. Client nhận `100` thì gửi body; sau khi đọc và kiểm tra byte, server gửi status cuối cùng.

`100 Continue` chỉ nói request chưa bị từ chối dựa trên phần đầu; nó không xác nhận nội dung an toàn hay đảm bảo upload sẽ thành công. Client và server có thể timeout, proxy có thể ảnh hưởng handshake, và một client không đợi `100` vẫn có thể gửi body. Vì vậy vẫn phải giới hạn byte ở proxy và ứng dụng, đọc theo ngân sách, hủy công việc khi client ngắt, và kiểm tra nội dung sau khi nhận.

Không tin `Content-Type` hay tên file như bằng chứng. Cho phép một danh sách loại cần thiết; so sánh metadata khai báo với chữ ký/nội dung thực tế và parser phù hợp. Chữ ký file đơn lẻ cũng không đủ bảo đảm an toàn; với định dạng phức tạp, cần giải mã trong môi trường có giới hạn CPU/bộ nhớ, cập nhật thư viện và cân nhắc quét hoặc cách ly trước khi phát hành. Dùng key lưu trữ do hệ thống sinh thay cho đường dẫn từ filename; đặt giới hạn kích thước, số file, tổng quota, kích thước sau giải nén, thời gian xử lý và quyền tải xuống.

### URL ký không phải quyền một lần

URL ký thường cho phép người giữ URL thực hiện một thao tác storage trong phạm vi method, object và thời hạn đã ký. Hãy xem nó như bearer secret: giới hạn quyền, thời gian sống, đối tượng, header cần thiết và nơi URL được chuyển tới. AWS nêu rõ presigned URL S3 có thể dùng nhiều lần cho tới khi hết hạn; tạo URL ngắn hạn không đồng nghĩa single-use. Nếu nghiệp vụ bắt buộc chỉ dùng một lần, cần token trạng thái ở API/gateway hoặc cơ chế khác để ghi nhận và từ chối lần dùng tiếp theo.

### Tự kiểm tra: `Content-Length` nhỏ nhưng dữ liệu giải nén lớn

Một upload ZIP có kích thước nén 8 MB nhưng giải nén thành 4 GB. Chỉ kiểm tra `Content-Length` có bảo vệ được dịch vụ xử lý ảnh/tài liệu không?

**Lời giải.** Không. Giới hạn body chặn lượng byte truyền vào nhưng không chặn chi phí sau giải nén hoặc phân tích. Đặt cả giới hạn nén lẫn giới hạn đầu ra, số entry, độ sâu/nesting, thời gian và bộ nhớ; chạy parser trong giới hạn tài nguyên. Nếu loại file không cần hỗ trợ thì từ chối nó thay vì cố phân tích mọi định dạng.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.4.3–14.5.1, physical PDF pp.382–383; [RFC 9110 §§10.1.1, 15.2.1, 15.4.4 và 15.5.14](https://www.rfc-editor.org/rfc/rfc9110.html); [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html); [AWS S3 presigned URL documentation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) và [AWS Prescriptive Guidance FAQ](https://docs.aws.amazon.com/prescriptive-guidance/latest/presigned-url-best-practices/faq.html).

## Nguồn đọc và phạm vi

Phần tối giản dữ liệu/operation và tách hành động nhạy cảm được diễn giải từ *The Design of Web APIs, Second Edition*, Chương 12, PDF tr. 313–316; giới hạn bảo vệ của HTTPS và ID nhạy cảm ở §§12.6.1–12.6.4, PDF tr. 322–324, gồm Hình 12.6 ở tr. 323; bài tập về profile/workout và ID trong URL ở PDF tr. 337–338. Phần webhook chỉ dùng khuyến nghị payload tối giản và không gửi dữ liệu nhạy cảm từ *Designing Web APIs*, Chương 3, PDF tr. 58–59; chi tiết xác minh chữ ký, replay và vòng đời secret thuộc bài webhook riêng. Các sách đặt nền cho cách nghĩ về bề mặt và dữ liệu; SSRF, budget HTTP và cấu hình Go được bổ sung từ tài liệu OWASP và Go chính thức vì hai chương này không trình bày chi tiết các giới hạn đó.

Số 64 KiB và 2 giây trong ví dụ là giá trị minh họa, không phải mặc định cho sản phẩm. Đoạn Go giải thích vị trí của giới hạn và deadline, chưa được thực thi trong một ứng dụng hoàn chỉnh. `url.Parse` được mô tả đúng theo vai trò parser; một lần parse thành công không phải bằng chứng rằng destination an toàn. Kiểm tra Go Vulnerability Database và cập nhật lên bản đã vá GO-2026-4601 nếu đang dùng phiên bản bị ảnh hưởng.

- [OWASP API4:2023 — Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/)
- [OWASP API7:2023 — Server-Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/)
- [OWASP Server-Side Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
- [Go 1.27.4 `net/http`: `MaxBytesReader`, `Server`, `Client`, `Transport`](https://pkg.go.dev/net/http@go1.27.4)
- [Go 1.27.4 `net/url`: URL parsing](https://pkg.go.dev/net/url@go1.27.4)
- [Go 1.27.4 `encoding/json`: decoder and validation behavior](https://pkg.go.dev/encoding/json@go1.27.4)
- [Go 1.27.4 `context`: deadlines and cancellation](https://pkg.go.dev/context@go1.27.4)
- [Go Vulnerability Database: GO-2026-4601 (`net/url` host validation)](https://pkg.go.dev/vuln/GO-2026-4601)
- [JSON Schema 2020-12 Validation](https://json-schema.org/draft/2020-12/json-schema-validation)
- *The Design of Web APIs, Second Edition*, Ch.13 §§13.2.2–13.2.4, PDF pp.344–345: giới hạn request theo quota, phản hồi `429`, `Retry-After`, header thông báo quota do provider định nghĩa và lựa chọn policy theo chi phí/nhóm khách hàng.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: recap that quota limits and their client-facing response belong in the API contract.
- [RFC 6585 §4 — 429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4), [RFC 9110 §10.2.3 — Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3), and [RFC 6648 — Deprecating the X- Prefix](https://www.rfc-editor.org/rfc/rfc6648.html).
- [IETF HTTPAPI RateLimit Fields draft-12](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-ratelimit-headers-12): bản nháp đang phát triển, đối chiếu ngày 27/11/2026; chưa phải RFC đã hoàn tất.
- [RFC 6585: Additional HTTP Status Codes (`429 Too Many Requests`)](https://www.rfc-editor.org/rfc/rfc6585.html#section-4)
- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 7515: JSON Web Signature (JWS)](https://www.rfc-editor.org/rfc/rfc7515.html)
- [RFC 7516: JSON Web Encryption (JWE)](https://www.rfc-editor.org/rfc/rfc7516.html)
- [RFC 9421: HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421.html)
- [RFC 9110: HTTP Semantics — `413 Content Too Large`](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.14)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.544–546 (printed pp.506–508), Exercises 12.1–12.2 and the opening of 14.2: dữ liệu cá nhân và GPS cần được đánh giá theo mục đích/consumer; đưa tiêu chí tìm kiếm khỏi URL có thể giảm lộ trong log nhưng không loại bỏ enumeration. Trang 546 mới mở đầu câu hỏi 14.2; lời giải tiếp tục ở trang 547.

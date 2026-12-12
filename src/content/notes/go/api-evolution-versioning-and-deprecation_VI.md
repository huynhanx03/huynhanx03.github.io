---
title: "Thay đổi API: tương thích, migration và version"
category: "Go"
tags: ["golang", "api-design", "compatibility", "versioning", "deprecation"]
description: "Đánh giá tác động của một thay đổi API lên client cũ, triển khai chuyển tiếp an toàn, phân biệt version hợp đồng với version implementation và kết thúc API theo lộ trình rõ ràng."
updated: 2026-11-16
translationKey: "go/api-evolution-versioning-and-deprecation"
---

Một API vừa được phát hành không còn thuộc riêng đội viết server. Client bên ngoài có thể đang dùng nó trong ứng dụng web, mobile, hệ thống đối tác hoặc một service khác. Những client ấy không cùng được cập nhật với server: một bản mobile có thể nằm trên thiết bị nhiều tháng, một đối tác có lịch release riêng, còn một đợt rolling deployment có thể để code cũ và mới chạy song song.

Vì vậy, thay một dòng trong response không chỉ là sửa code. Ta cần biết client nào nhận dữ liệu đó, chúng có thể hiểu dữ liệu mới không, dữ liệu cũ còn tồn tại ở đâu, và nếu thay đổi bắt buộc phải phá tương thích thì người dùng sẽ có bao lâu để chuyển. Bài này đi từ một giá trị trạng thái mới trong API chuyển tiền, rồi mở rộng ra schema, migration dữ liệu, versioning và deprecation.

Bài nối tiếp các note về [mô hình dữ liệu JSON và schema](/vi/notes/go/api-data-models-json-and-schemas/), [HTTP operation](/vi/notes/go/api-http-operations-and-representations/), [idempotency](/vi/notes/go/api-idempotency-and-concurrent-updates/) và [authentication, authorization, tenant](/vi/notes/go/api-authentication-authorization-and-tenants/). Những bài đó giải thích cách tạo một hợp đồng; ở đây ta xem cách hợp đồng thay đổi sau khi đã có consumer.

## 1. Một API được tiêu thụ thì thiết kế đã có lịch sử

Giả sử phiên bản đầu của API chuyển tiền trả về một trong ba trạng thái: <code>scheduled</code>, <code>executed</code> hoặc <code>failed</code>. Các client đã đưa ba giá trị ấy vào UI, báo cáo, quy trình xử lý và đôi khi cả database của chính họ.

Sau này, nhà cung cấp thanh toán có thể trả lời chậm. Server không biết giao dịch thất bại hay chỉ chưa xác nhận xong, nên đội sản phẩm muốn thêm trạng thái <code>reconciling</code>. Về phía server, thay đổi chỉ là thêm một chuỗi vào danh sách giá trị hợp lệ. Về phía client, giá trị mới có thể đi tới một switch chỉ biết đúng ba trường hợp cũ.

Đây là lý do API cần được xem như một hợp đồng đang được nhiều phía cùng sử dụng. Một sửa đổi hợp lý với người viết server vẫn có thể làm hỏng ứng dụng khác, làm đổi kết quả nghiệp vụ hoặc khiến dữ liệu bị mất khi được ghi ngược trở lại.

Chương 15 của *The Design of Web APIs* minh họa bằng API cửa hàng: đổi `price` từ một con số thành object gồm giá trị và tiền tệ khiến mọi operation nhận hoặc trả giá đều phải đổi, nên client chưa cập nhật sẽ không còn gửi hoặc đọc được dữ liệu. Một phương án giữ tương thích là giữ `price` cũ và thêm `priceCurrency` với giá trị mặc định rõ ràng. Phương án này giữ được đường cũ cho consumer hiện hữu, nhưng phải chọn một mặc định có ý nghĩa và không gom giá với tiền tệ vào cùng một object.

## 2. Hợp đồng không chỉ là danh sách field

Consumer quan sát được nhiều hơn tên và kiểu của các field. Hợp đồng API bao gồm:

- dữ liệu có thể gửi và dữ liệu có thể nhận;
- ý nghĩa của từng giá trị, kể cả <code>null</code>, giá trị vắng mặt và giá trị mặc định;
- URL, HTTP method, status code và header;
- thứ tự các bước mà consumer phải đi qua để hoàn thành use case;
- quyền và scope cần có;
- hành vi quan sát được như thứ tự phần tử, lỗi, thời gian phản hồi và cách xử lý retry.

Một schema có thể vẫn giống hệt mà server đổi ý nghĩa của <code>amount</code> từ cent sang dollar. Client vẫn parse được số, nhưng chuyển sai số tiền. Ngược lại, response thêm field có thể không ảnh hưởng client nào chỉ đọc các field đã biết, nhưng lại làm hỏng một client từ chối mọi key lạ.

Cần xét **những gì client thực sự thấy và dựa vào**, chứ không chỉ so hai file OpenAPI rồi kết luận.

### Mỗi lần sửa vẫn là một vòng thiết kế

Sách xem việc sửa một API đã được dùng gần như một vòng thiết kế API mới, với thêm yêu cầu phải đánh giá tác động lên consumer và quyết định có cần trade-off hay không. Quy trình bắt đầu từ nhu cầu mới, nhưng phải ghi ra toàn bộ thay đổi sẽ xuất hiện trong interface: input, output, path, operation, HTTP method, status và các bước của workflow. Sau đó, xét từng thay đổi theo chiều dữ liệu và cách consumer dùng API; kiểm tra cả rủi ro bảo mật, vì một sửa đổi có thể vô tình mở quyền hoặc làm client mất quyền.

Nếu thay đổi gây breaking, hãy so giá trị nó mang lại với công sức nâng cấp, ảnh hưởng tới người dùng cuối và khả năng chạy song song các phiên bản. Có thể giữ thiết kế tương thích hoặc chọn trade-off khác nếu chi phí thay đổi quá cao. Version policy vì vậy cần nói rõ version áp dụng cho phần nào, scheme nhận diện version và nơi request mang thông tin đó, có thể phục vụ nhiều version đồng thời không, hỗ trợ bao nhiêu version cũ và mỗi version được duy trì bao lâu. Product owner và architect định nghĩa policy cùng kiến trúc; designer góp phần chọn scheme vì lựa chọn này ảnh hưởng trực tiếp tới interface. Cuối cùng mới cập nhật mô tả API, version và changelog để cả đội triển khai lẫn consumer có cùng danh sách thay đổi. Đây là các quyết định có thể giới hạn cách thiết kế operation; chúng không chỉ là việc chọn một con số sau cùng.

Figure 15.1 nhắc rằng chất lượng thiết kế ban đầu có thể giúp hoặc làm khó các lần mở rộng sau. Tuy nhiên, API phải được sửa cẩn thận dù là REST hay kiểu khác, dù dùng nội bộ, cho đối tác hay công khai, dù hệ thống là microservice hay monolith.

## 3. Hai chiều tương thích của một lần rollout

Tên “backward compatibility” và “forward compatibility” thường bị dùng theo hướng khác nhau giữa schema, message format và API. Thay vì học thuộc một nhãn, hãy hỏi ai gửi dữ liệu, ai đọc nó và version nào đang chạy.

| Tình huống | Câu hỏi cần trả lời | Điều cần giữ |
| --- | --- | --- |
| Client cũ gọi server mới | Server mới có hiểu request theo hợp đồng cũ không? | Server tiếp tục chấp nhận input cũ |
| Server mới trả về cho client cũ | Client cũ có đọc và xử lý response mới không? | Client không lỗi hoặc diễn giải sai khi gặp output mới |
| Client mới gọi server cũ | Server cũ có hiểu request mà client mới gửi không? | Client chưa gửi tính năng mới tới node chưa nâng cấp |
| Dữ liệu mới được code cũ đọc lại | Reader cũ có đọc được record mà writer mới lưu không? | Các phiên bản schema phải cùng tồn tại theo lộ trình triển khai |

Trong một dịch vụ, server thường được cập nhật trước rồi client mới bắt đầu dùng tính năng mới. Cách triển khai đó giảm rủi ro, nhưng không loại bỏ mọi trường hợp: mobile client cũ vẫn gọi server mới, còn rolling deployment có thể khiến client mới gặp một node server cũ.

## 4. “Thêm vào” không đồng nghĩa “không thể phá”

Từ góc nhìn schema, thêm một response field thường được coi là thay đổi additive. Điều đó chỉ an toàn nếu consumer chấp nhận phần mở rộng ấy. Một parser strict có thể từ chối key mới. Một UI có thể dựa vào việc field không xuất hiện. Một client đọc object, sửa một thuộc tính rồi gửi lại toàn bộ object có thể làm mất các field mà nó không hiểu.

Thêm một giá trị vào enum của **response** cũng khác thêm giá trị được phép vào **request**. Client cũ vốn không gửi giá trị mới, nên server mới chấp nhận thêm một input thường không cản các client cũ. Nhưng server bắt đầu trả giá trị output mới có thể khiến client cũ rơi vào nhánh lỗi.

Bởi vậy, “additive” mô tả hình dạng thay đổi; “backward-compatible” là kết quả cần xác định dựa trên contract và cách consumer hoạt động.

## 5. Theo dấu enum mới tới code Go cũ

Giả sử response cũ là:

~~~json
{"transferId":"tr-208","status":"scheduled"}
~~~

Client Go dùng kiểu string cho status, rồi tự quyết định nó hiểu những trạng thái nào:

~~~go
type TransferStatus string

func statusLabel(status TransferStatus) (string, error) {
	switch status {
	case "scheduled":
		return "Đã lên lịch", nil
	case "executed":
		return "Đã hoàn tất", nil
	case "failed":
		return "Không thành công", nil
	default:
		return "", fmt.Errorf("trạng thái chưa được hỗ trợ: %q", status)
	}
}
~~~

Go không tạo một enum đóng và cũng không bắt compiler liệt kê hết các chuỗi có thể nhận. Khi JSON decoder ghi chuỗi vào một field có kiểu nền là <code>string</code>, giá trị <code>reconciling</code> vẫn được đọc vào field. Lỗi xảy ra ở chính quy tắc của ứng dụng: switch không có case cho giá trị mới nên trả lỗi.

Nếu server đổi response thành <code>{"transferId":"tr-208","status":"reconciling"}</code>, request HTTP và JSON decode vẫn có thể thành công, nhưng client không hiển thị được trạng thái. Client khác có thể parse xong rồi mặc định mọi giá trị lạ thành “thất bại”. Cả hai đều là tác động thực, dù schema chỉ thêm một giá trị.

Client có thể có nhánh <code>default</code> thân thiện để hiển thị “trạng thái mới, hãy kiểm tra lại”. Với thao tác tài chính, nhánh này không được tự kết luận giao dịch thất bại hoặc thành công; trạng thái chưa biết không cho phép suy ra kết quả. Đặc biệt, không nên gửi lại POST tạo chuyển tiền một cách mù quáng: server có thể đã tạo giao dịch. Hãy dùng cơ chế tra cứu trạng thái và idempotency đã định nghĩa cho operation.

## 6. Hướng thay đổi quyết định nó có tương thích hay không

Hãy tách input và output trước khi duyệt một enum. Cùng một thay đổi cấu trúc có thể an toàn ở một chiều nhưng phá client ở chiều kia. Các quy tắc dưới đây tóm tắt Figure 15.3–15.6 trong sách; chúng là cách phân loại cho consumer còn dùng hợp đồng cũ, không phải bảo đảm cho mọi implementation.

### Thay đổi ở output

Output gồm body lẫn response header, trong cả response thành công và lỗi. Theo cách phân loại của sách, những thay đổi sau thường giữ được consumer chưa cập nhật nếu chúng vẫn tuân thủ giới hạn cũ:

| Thay đổi output | Vì sao client cũ thường tiếp tục chạy |
| --- | --- |
| Thêm dữ liệu mới | Client cũ có thể bỏ qua phần chưa biết nếu parser cho phép mở rộng. Ví dụ của sách là thêm `merchantCity`. |
| Làm dữ liệu tùy chọn thành luôn có mặt | Consumer cũ vốn phải xử lý trường hợp dữ liệu đó có mặt. |
| Bỏ dữ liệu vốn tùy chọn | Consumer theo hợp đồng cũ đã phải chịu được trường hợp dữ liệu không xuất hiện. |
| Giảm giới hạn tối đa của chuỗi | Giá trị mới vẫn nằm trong giới hạn cũ mà consumer đã khai báo. |

Những thay đổi này vẫn có thể phá client thực tế: parser strict có thể từ chối field mới; database phía consumer có thể không chứa được chuỗi dài hơn; một ứng dụng có thể dựa vào field vắng mặt như ví dụ `is_bot` ở §8. Vì thế, hãy xác minh cách parser và từng nhóm consumer hoạt động trước khi gọi một thay đổi là tương thích.

Các thay đổi output thường breaking gồm đổi tên hoặc chuyển vị trí dữ liệu, bỏ field bắt buộc, làm field bắt buộc trở thành tùy chọn, đổi type/format/ý nghĩa, thêm enum value chưa từng được client xử lý, hoặc tăng độ dài tối đa khiến response vượt giới hạn mà client cũ chấp nhận. Chẳng hạn, đổi `amt` thành `amount`, đổi đơn vị từ cent sang dollar, đổi timestamp sang ngày ISO 8601, hoặc tăng `label` từ 100 lên 150 ký tự đều có thể làm parser, logic hay database phía consumer lỗi.

Lỗi cũng là output contract. Ví dụ trong Figure 15.5 đổi key `items` thành `errors`, rồi thay mã cụ thể `MISSING_SOURCE` và `MISSING_DESTINATION` bằng mã chung `REQUIRED`. Client có thể không tìm thấy danh sách lỗi hoặc không còn ánh xạ được mã mà nó biết. Header cũng chịu cùng quy tắc: nếu consumer luôn đọc `Location` từ response `POST` mà server ngừng trả header đó, request đã thành công vẫn có thể làm client lỗi.

### Thay đổi ở input

Input gồm body, header request, query parameter, path và path parameter. Sách phân loại các thay đổi dưới đây là tương thích với consumer chưa cập nhật vì request cũ vẫn có thể được server mới hiểu:

| Thay đổi input | Điều kiện để request cũ còn hợp lệ |
| --- | --- |
| Thêm dữ liệu tùy chọn | Server không đòi consumer cũ gửi field mới; object mới có thể chứa field con bắt buộc khi object đó hiện diện. |
| Ngừng dùng dữ liệu cũ | Server mới vẫn cần chấp nhận hoặc bỏ qua input cũ trong giai đoạn chuyển tiếp. Client đang dùng trường đó vẫn cần được kiểm tra riêng. |
| Làm field bắt buộc thành tùy chọn | Request cũ vẫn có thể gửi field như trước; server chỉ chấp nhận thêm cách gọi thiếu field. |
| Mở rộng giới hạn số hoặc độ dài | Khoảng giá trị cũ tiếp tục nằm trong khoảng server mới chấp nhận: giảm minimum, tăng maximum, giảm minimum length hoặc tăng maximum length. |
| Thêm giá trị vào enum request | Server mới tiếp tục chấp nhận các giá trị cũ và chỉ mở rộng tập giá trị hợp lệ. |

Ngược lại, thêm field bắt buộc, biến field tùy chọn thành bắt buộc, đổi tên/vị trí/type/format/ý nghĩa, thu hẹp khoảng số hoặc độ dài chuỗi, hay bỏ enum value đều có thể khiến server từ chối request cũ hoặc hiểu sai dữ liệu. Ví dụ trong sách: bỏ `EUR` khỏi enum khiến request cũ bị từ chối; siết amount tối đa từ 1.000.000 xuống 9.000 hoặc đổi độ dài mô tả từ 10–300 thành 20–150 làm một số input trước đây hợp lệ không còn được chấp nhận.

Thêm một object tùy chọn vẫn có thể chứa field con bắt buộc. Ví dụ object `reason` có thể vắng mặt hoàn toàn; nếu client gửi object này thì phải có `code`. Client cũ không gửi `reason` nên không bị ảnh hưởng. Đây là khác biệt giữa “object tùy chọn” và “mọi field bên trong nó đều tùy chọn”.

Đối chiếu hai chiều cho enum: server mới thường có thể chấp nhận thêm giá trị request vì client cũ vẫn gửi giá trị cũ; server mới trả thêm giá trị response thì client cũ có thể không biết phải làm gì. Tương tự, một field response mới cần được đánh giá theo parser, còn field request mới chỉ cần được giữ tùy chọn để request cũ tiếp tục hợp lệ.

Trong rollout theo từng node server và từng nhóm client, hãy lập ma trận các cặp version thực sự có thể giao tiếp: client cũ với server mới, client mới với server cũ và reader cũ với dữ liệu mới. Tương thích theo một chiều chưa đủ để chứng minh toàn bộ rollout an toàn.

Table 7-3 trong sách cũng là một quy tắc phân loại hữu ích: thêm request parameter, response field hoặc method thường được xem là tương thích; xóa response field, đổi cách operation hoạt động, đổi kiểu response hoặc gỡ endpoint được xem là breaking. “Thường” rất quan trọng: client strict có thể từ chối response field mới. Sách xem việc thêm response field là gần như luôn tương thích nếu field được trả nhất quán; hãy xét riêng trường hợp field vốn thường vắng mặt mà client có thể đang dựa vào việc thiếu key. Nếu chưa thể chứng minh consumer chịu được thay đổi, hãy để tính năng mới opt-in qua operation hoặc parameter riêng. Đổi lại, quá nhiều parameter tạo thêm tổ hợp phải tài liệu hóa và kiểm thử; schema như JSON Schema cũng khó mô tả và tự động kiểm tra hơn. Field có kiểu ổn định giúp công cụ sinh code và SDK, còn với giao diện truy vấn, thêm một field có thể chọn thường dễ hơn gỡ field đã được query.  Một endpoint mới có thể rõ hơn khi nó biểu diễn một khả năng riêng, miễn là cách định danh tài nguyên, xác thực và quy tắc response vẫn nhất quán, đồng thời namespace không trở thành tập endpoint trùng lặp.

### Figure 15.7 cho thấy một lần nới schema — và một chỗ lệch số liệu

Ở ví dụ tương thích trong Figure 15.7, server vẫn nhận field `amt` như cũ, nhưng mở rộng khoảng số được chấp nhận, thêm `JPY` vào enum tiền tệ và bỏ `delayed` vì field `date` đã biểu đạt thông tin cần thiết. Độ dài `destinationAccount` được mở rộng từ 10–300 lên 5–500 ký tự. Client cũ vẫn gửi được request trước đây; server mới tiếp tục nhận field cũ trong giai đoạn chuyển tiếp. Hình còn thêm object `reason` tùy chọn: client có thể bỏ cả object, nhưng nếu gửi thì phải có `code`. “Object tùy chọn” vì vậy không đồng nghĩa mọi field con đều tùy chọn.

Có một chỗ không thống nhất cần giữ nguyên khi đọc nguồn: Figure 15.7 ghi khoảng cũ là 100–1.000.000 và khoảng mới là 1–1.500.000; phần văn bản ngay dưới hình lại nêu 100–10.000.000 và 1–15.000.000. Figure 15.6 ở trang trước còn dùng ví dụ siết maximum từ 1.000.000 xuống 9.000. Vì vậy, đừng ghép các con số thành một giá trị chuẩn duy nhất. Ý có thể áp dụng chắc chắn là hướng thay đổi: mở rộng miền input vẫn giữ các giá trị cũ thường cho request cũ tiếp tục hợp lệ; thu hẹp miền có thể làm server từ chối request trước đây được chấp nhận.

## 7. Field lạ có ba số phận khác nhau

Khi consumer nhận một field mà nó chưa từng thấy, thường có ba khả năng:

1. **Từ chối message.** Ví dụ schema phía client đặt <code>additionalProperties: false</code>, hoặc Go decoder bật <code>DisallowUnknownFields</code>. API thêm field nhưng client strict không chạy tiếp.
2. **Bỏ qua field.** Client dùng các property đã biết rồi bỏ field lạ. Việc này có thể an toàn cho một consumer chỉ đọc, miễn là field lạ không làm thay đổi ý nghĩa của các field khác.
3. **Giữ nguyên và chuyển tiếp field.** Nếu client sửa một record đầy đủ rồi gửi record đó về nguồn, nó cần giữ những dữ liệu nó không hiểu. Nếu nó decode vào kiểu hẹp rồi marshal lại, field lạ có thể biến mất và bị xóa ở server.

Cookbook về REST mô tả cách một service trung gian đổi riêng email nhưng chuyển lại toàn bộ address record, kể cả property nó không hiểu. Điều kiện quan trọng là service đó đang làm việc với một representation đầy đủ và update theo semantics phù hợp. “Bỏ qua field lạ” không có nghĩa cứ nhận mọi input tùy ý; property vẫn cần validation, quyền và quy tắc nghiệp vụ. Đây cũng không phải lý do để public API phơi thẳng mô hình lưu trữ nội bộ.

Quy tắc “Must Ignore” cần đọc đúng phạm vi. Tài liệu W3C TAG mà Cookbook dẫn là một editorial draft về mở rộng ngôn ngữ: consumer không hiểu extension thì không diễn giải nó, trừ khi contract đánh dấu extension đó là bắt buộc phải hiểu. Đây là quy tắc về **xử lý ý nghĩa**; nó không tự bảo đảm parser sẽ giữ field khi serialize lại. Cookbook đặt thêm một yêu cầu cho intermediary đang thay thế representation đầy đủ: giữ phần nó không hiểu để không xóa dữ liệu của provider. “Bỏ qua khi quyết định hành vi” và “giữ lại khi chuyển tiếp” có liên quan nhưng không đồng nghĩa. Draft W3C này cũng không phải quy tắc bắt buộc cho mọi JSON API.

Một cách tiếp cận khác xuất hiện trong OData 4.02 Committee Specification 01, bản dự thảo OASIS ngày 20/10/2026 được kiểm tra ngày 22/11/2026: client phải sẵn sàng nhận property không có trong metadata; khi update entity, dùng `PATCH` giúp property bị bỏ khỏi request không mất khỏi resource. Đây là guidance của một contract cụ thể và tài liệu còn là draft, không phải yêu cầu phổ quát hay kết luận rằng mọi API phải dùng PATCH. Hãy làm theo update semantics mà API công bố: full replacement thì giữ representation đầy đủ; partial update thì chỉ đổi field được chỉ định.

## 8. Tính vắng mặt cũng có thể thành hành vi mà client dựa vào

Một API có thể từng bỏ <code>is_bot</code> khỏi response trong một số trường hợp và trả nó trong trường hợp khác. Người dùng API có thể dựa vào sự khác biệt ấy, dù tài liệu không nói nó là tín hiệu. Khi Slack thay đổi để luôn trả field này nhằm làm hành vi nhất quán hơn, một ứng dụng đã dựa vào việc field vắng bị hỏng; thay đổi phải được rút lại và triển khai lại sau khi báo trước.

Chi tiết của sự cố cho thấy vì sao “field optional” chưa mô tả hết hợp đồng. Vào tháng 3 năm 2016, Slack chưa có metadata API chuẩn và đang phát triển nhanh. Bot bên thứ ba có thể gọi <code>chat.postMessage</code> với parameter <code>as_user</code>: khi parameter là <code>false</code>, response có <code>is_bot: true</code>; khi là <code>true</code>, field <code>is_bot</code> vắng mặt. Slack muốn giữ khả năng giả danh nhưng làm rõ tin nhắn đó đến từ bot; một ứng dụng phổ biến trong câu chuyện lại kiểm tra key có tồn tại hay không, không kiểm tra giá trị. Khi Slack luôn ghi field bất kể true hay false, ứng dụng hỏng và nhiều người dùng không truy cập được. Slack rollback, cho developer ba tháng tìm cách thích ứng, đăng blog thông báo vào ngày 13 tháng 4 rồi bật lại thay đổi vào ngày 30 tháng 4. Đây là sự cố lịch sử của sách, không phải lịch báo trước cho mọi API.

Bài học không phải là server không bao giờ được sửa dữ liệu thiếu. Bài học là đừng đoán client chỉ dùng những gì ta định nghĩa. Trước khi thay đổi sự hiện diện của field, status, thứ tự list hoặc timing, hãy xem đó là một hành vi có thể đang được consumer quan sát.

## 9. Cùng một quy tắc tương thích áp dụng cho nhiều phần của API

Dưới đây là một số thay đổi dễ bị đánh giá thấp:

- **Request:** đổi tên path/query/body field, đổi đơn vị hoặc format ngày, thu hẹp range, bỏ enum input mà client đang gửi, làm field bắt buộc.
- **Response:** đổi tên field, đưa field vào object khác, thay type hoặc semantics, giảm độ dài tối đa, bỏ một value khỏi enum output.
- **URL và operation:** chuyển path, đổi HTTP method hoặc xóa operation. Redirect có thể giúp một số client nhưng client khác không theo redirect.
- **Status và error:** đổi <code>200</code> thành <code>201</code>, thêm <code>202</code> với body hoặc ý nghĩa khác, đổi error code hay cấu trúc lỗi. Client có thể so sánh status một cách strict.
- **Flow:** thêm bước xác nhận bắt buộc, OTP hoặc thao tác mới giữa các bước cũ. Client có thể không hoàn thành use case dù không có response parse error.
- **Authorization:** đổi security scheme hoặc scope có thể làm client mất quyền. Mở rộng nhầm scope còn có thể là lỗ hổng chứ không phải lỗi tương thích đơn thuần.
- **Thời gian:** thêm xử lý khiến response chậm vượt timeout do client cấu hình; schema không đổi nhưng service vẫn bị xem như hỏng.

Một operation mới thường ít gây ảnh hưởng vì client cũ không gọi nó. Ngược lại, thay cách một operation cũ hoạt động có thể phá client mà không đổi tên operation.

### Path, method và cách client gọi cũng thuộc contract

Đổi route từ `/accounts/{accountNumber}` sang `/accounts/{iban}` có thể làm client cũ nhận `404`. Redirect `308 Permanent Redirect` có thể giúp một số client chuyển sang route mới, nhưng không phải client nào cũng theo redirect; nó không thay thế kế hoạch migration. Tên placeholder trong tài liệu, như `{accountNumber}` hay `{iban}`, tự nó không được gửi qua HTTP. Thứ quyết định tương thích là path thật mà client gọi và các dạng giá trị server còn chấp nhận. Nếu segment cũ chứa account number còn segment mới bắt buộc là IBAN, server có thể tạm nhận cả hai dạng trong cùng vị trí để chuyển đổi dần.

Một số API nhận giá trị đặc biệt ngay trong path, chẳng hạn `/accounts/{account}/transfers` với `{account}` chỉ nhận `current` hoặc `savings`. Thêm một lựa chọn mới thường không làm client cũ gửi sai; xóa hay đổi tên một giá trị mà client đang dùng thì có thể làm request cũ thất bại. Tương tự, bật pagination lần đầu hoặc giảm page size có thể khiến client chỉ nhận được một phần danh sách mà trước đây nó tưởng đã lấy đủ. Bắt buộc mọi `PUT` hoặc `PATCH` phải gửi `If-Match` cũng chặn client chưa biết gửi precondition này.

### Giữ giao diện cũ khi cần thêm khả năng mới

Recipe 3.11 của Cookbook xem giao diện như những gì client thật sự gọi: URL, HTTP method và các input mà operation yêu cầu. Khi cần thay đổi làm client cũ không chạy được, có thể tạo một nhánh contract mới, phục vụ cả giao diện cũ và mới trong thời gian chuyển đổi, rồi chỉ ngừng giao diện cũ sau khi có kế hoạch migration phù hợp. Ba nguyên tắc của sách là không lấy đi điều đã công bố, không đổi nghĩa của điều cũ, và chỉ thêm input theo cách client cũ có thể bỏ qua.

Điều đó ảnh hưởng trực tiếp đến thiết kế action. Nếu form cũ chỉ nhận input A, thêm input B nhưng để B tùy chọn và có mặc định giữ nguyên hành vi cũ thường dễ tương thích hơn. Nếu B bắt buộc để action có nghĩa mới, hãy công bố action/form mới thay vì âm thầm bắt mọi client cũ gửi thêm B. Hypermedia có thể đưa input và affordance hiện hành cho client ở runtime, giúp client ít phải hard-code tên method hay tham số; nhưng client vẫn có thể dựa vào URL, method hoặc hành vi đã công bố. Metadata runtime không xóa lời hứa của contract cũ.

Ví dụ trong sách mở rộng form `findUsers` bằng field tùy chọn `regions`, có mặc định `all`. Client cũ không gửi field này; server phải coi trường hợp vắng mặt giống như client đã chọn giá trị mặc định để kết quả cũ không đổi. Mặc định chỉ an toàn khi nó giữ hành vi mà consumer đang quan sát, chứ không phải vì field mới được đánh dấu optional.

Nếu tính năng mới cần một input bắt buộc, như mã `salesRep` để ghi nhận người giới thiệu một đơn hàng, hãy giữ action `processOrder` và thêm action riêng `ProcessSalesRepOrder`. Client cũ có thể bỏ qua action mà nó chưa hiểu; client đã cập nhật sẽ chọn form mới và gửi đủ dữ liệu. Đây là cách cho phép consumer di chuyển theo tốc độ riêng mà không thay nghĩa action cũ.

Tài liệu và lịch sử thay đổi giúp consumer chuẩn bị nhưng không bảo đảm mọi người sẽ đọc hoặc nâng cấp. Chạy bộ kiểm tra client cũ với service mới có thể phát hiện một số thay đổi gây hỏng; đó là bằng chứng hữu ích, không phải chứng minh mọi client đều an toàn. Bất kỳ hành vi quan sát được nào cũng có thể trở thành phụ thuộc, kể cả từ vựng/profile mà message dùng, nên hãy kiểm tra cả action lẫn semantics đã công bố.

### Status và trình tự nghiệp vụ có thể đổi dù JSON vẫn parse

Nếu bỏ một HTTP method nhưng vẫn giữ các operation khác trên cùng path, server có thể trả `405 Method Not Allowed`; nếu xóa toàn bộ path thì client có thể gặp `404 Not Found`. Đổi `PATCH` thành `PUT` vì vậy không chỉ là đổi cách đặt tên: client còn gửi method cũ sẽ không gọi được operation mới. Client cũng có thể so sánh status thành công rất chặt. Một client chỉ chấp nhận `200` có thể coi `201` là lỗi; `202 Accepted` còn có thể báo rằng công việc mới được xếp hàng, chưa có kết quả cuối cùng. Ở chiều lỗi, đổi `400` thành `422` hoặc bắt đầu trả thêm `429` có thể làm hỏng client dùng switch đóng cho các status đã biết. Ngừng trả một status mà operation không còn tạo ra có thể ít rủi ro hơn, nhưng cần kiểm tra client thực tế thay vì suy ra chỉ từ ý nghĩa HTTP.

Thay đổi luồng có thể khó phát hiện hơn status. Nếu sau bước chuyển tiền API thêm bước xác minh OTP bắt buộc, client cũ vẫn có thể gọi được từng endpoint và parse được response nhưng không hoàn tất use case. Bởi vậy, kiểm tra tương thích phải đi theo cả chuỗi hành động của client: trạng thái nào được tạo, bước nào còn thiếu và khi nào tác vụ thật sự hoàn tất.

### Hành vi “không được ghi trong schema” vẫn có thể thành phụ thuộc

Khi một API có đủ người dùng, có thể có client dựa vào một hành vi mà tài liệu không hề hứa — chẳng hạn thứ tự phần tử trong array. Sách gọi sự phụ thuộc này là “invisible contract”: một thay đổi không sửa schema vẫn có thể đổi kết quả mà client quan sát được. Tương tự, `429` do gateway trả ra vẫn là một phần trải nghiệm API, dù gateway do đội khác vận hành; response chậm thêm cũng có thể vượt timeout mà consumer cấu hình. Ownership nội bộ không làm thay đổi những gì client nhìn thấy.

### Thay đổi bảo mật cần có lộ trình chuyển đổi riêng

Chuyển từ API key sang mutual TLS có thể là breaking change cần thiết. Một lộ trình có hạn định có thể tạm chấp nhận cả hai cơ chế, báo cho consumer và bỏ API key sau khi nhóm bị ảnh hưởng đã chuyển đổi. Đổi scope cũng cần cách chuyển tương tự: chuyển một operation từ `account:all` sang `transfer:read` sẽ làm client chỉ có scope cũ mất quyền; trong thời gian di chuyển có thể chấp nhận cả hai scope rồi loại scope cũ theo policy.

Không nên giải quyết mọi lỗi truy cập bằng cách mở rộng quyền quá tay. Nếu thêm quyền xóa account vào scope rộng dùng cho chủ tài khoản, client có thể vô tình nhận quyền nguy hiểm hơn mức cần thiết. Compatibility không quan trọng hơn việc giới hạn quyền; hãy xác định operation và tài nguyên mà client cần, rồi cấp scope hẹp nhất phù hợp. Xem thêm bài [authentication và authorization](/vi/notes/go/api-authentication-authorization-and-tenants/).


### Chừa chỗ phát triển cho representation mà không làm API thành “một endpoint cho mọi thứ”

Thiết kế extensible theo sách vẫn phải có giao diện thống nhất, trả dữ liệu consumer có thể dùng trực tiếp, cho input linh hoạt và không khóa business flow vào đúng thứ tự của một màn hình. “Linh hoạt” không phải là làm một API tổng quát đến mức người dùng phải tự dựng lại toàn bộ quy trình. Chia endpoint theo năng lực nghiệp vụ vừa đủ giúp mỗi thay đổi ảnh hưởng phạm vi nhỏ hơn.

Ở gốc request/response, dùng object ngay từ đầu thay vì mảng, chuỗi hay con số đơn lẻ. Nếu <code>GET /accounts</code> trả thẳng một mảng, thêm pagination metadata sau này có thể phá client đang mong array ở gốc; dạng object như <code>{"accounts": [...], "next_page": "..."}</code> chừa chỗ cho dữ liệu phân trang. Tương tự, một chuỗi trả về từ <code>POST /transfers</code> khó mở rộng để thêm thông tin khi response ban đầu đã cần thêm trạng thái hay cảnh báo.

Khi một phần tử có thể cần thuộc tính mới, ưu tiên mảng object thay vì mảng giá trị nguyên thủy. Danh sách owner dạng <code>[123, 456]</code> không có chỗ tự nhiên để thêm tên hay vai trò; <code>[{"id": 123}, {"id": 456}]</code> mở rộng dễ hơn. Nhưng không cần bọc mọi giá trị: tag chỉ là nhãn độc lập có thể để chuỗi. Chọn cấu trúc theo thông tin mà consumer có thể cần, không theo quy tắc máy móc.

Ưu tiên format tự mô tả, có thể thêm trường hợp mới, thay vì tập giá trị đóng khi khái niệm vốn có cấu trúc. Ví dụ, duration theo ISO 8601 như <code>P1M</code> hoặc <code>P3M</code> có thể biểu diễn thêm <code>P1W</code> mà không cần tạo một enum riêng cho từng chu kỳ. Cách này chỉ giúp khi consumer thật sự parse format và hiểu rõ semantics; “format chuẩn” không làm mọi parser tự động tương thích với mọi dạng mở rộng.

Gom những giá trị tương tự vào một mảng khi client chỉ cần duyệt qua từng phần tử. Danh sách mốc ngày/trạng thái có thể thêm mốc hủy mà không phải thêm một field cố định mới. Nếu client lại diễn giải từng phần tử như một tập giá trị đóng, phần tử mới vẫn có thể làm hỏng switch hoặc business rule. Boolean chỉ có hai trạng thái; enum output có thể diễn tả thêm trạng thái nhưng cũng có thể phá client cũ khi giá trị mới xuất hiện. Với danh sách thường thay đổi như loại giao dịch, có thể cung cấp operation đọc các lựa chọn kèm nhãn/icon thay vì buộc mọi client cập nhật enum tĩnh.

Cho phép mở rộng input và bỏ qua field không dùng chỉ an toàn nếu field bị bỏ qua không tạo hiểu nhầm rằng server đã áp dụng hay lưu nó, và việc bỏ qua không làm sai behavior. Với luồng đăng ký tài khoản, cho phép thu thập các thông tin theo thứ tự khác nhau giúp API không lệ thuộc thứ tự của form. Ghi lại những vấn đề thiết kế chỉ lộ ra sau khi API chạy để đưa vào guideline và cân nhắc cho version sau. Các mẫu này mở ra chỗ phát triển; không thay thế việc kiểm tra nhu cầu consumer và không biện minh cho một contract quá tổng quát.

## 10. Storage model và API model liên quan nhưng không phải một

Một database có thể chứa record được ghi bởi nhiều version của code. Code có thể được cập nhật trong vài phút; dữ liệu nhiều năm tuổi vẫn còn cho tới khi được migration. Đó là lý do cần tách:

- **API model:** representation client được phép dựa vào;
- **storage model:** cách service tổ chức dữ liệu để đọc, ghi, migrate và khôi phục;
- **domain model:** các trạng thái và quy tắc nghiệp vụ mà service phải giữ.

Đổi bảng, thêm cột hoặc lưu thuộc tính linh hoạt không bắt buộc phải đổi response công khai. Ngược lại, thay đổi API có thể cần biến đổi qua nhiều bảng mà không được đẩy cấu trúc database ra ngoài. Bài [mô hình dữ liệu và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/) giải thích sâu hơn việc thiết kế representation cho consumer.

### Dùng nhóm thuộc tính linh hoạt để chừa chỗ cho storage model

Recipe 6.10 gợi ý tách dữ liệu thành hai nhóm. **Field tường minh** có tên và kiểu ổn định trong model, như `givenName`, `familyName` và `age`. **Field linh hoạt** nằm trong một collection name-value thuộc record, chẳng hạn:

~~~json
{
  "givenName": "John",
  "familyName": "Doe",
  "age": 23,
  "nvp": [
    { "name": "middleName", "value": "Seymore" }
  ]
}
~~~

Khi cần lưu thêm thuộc tính ít quan trọng hoặc đang được thử nghiệm, service có thể thêm cặp tên–giá trị mà không phải thêm cột hay đổi toàn bộ schema storage ngay. Nếu release mới cần rút lại, record cũ vẫn giữ cặp đó để lần sửa sau có thể dùng lại. Cách này hỗ trợ code và data khác phiên bản cùng tồn tại, nhưng chỉ khi reader mới biết cách đọc collection và writer cũ không xóa nó khi ghi lại cả record.

Property bag không làm dữ liệu tự tương thích và không phải chỗ tốt để giấu mọi field. Tên, kiểu, độ dài, quyền ghi, quy tắc xóa và giới hạn kích thước vẫn cần được kiểm soát. Field được lọc thường xuyên hoặc có ý nghĩa nghiệp vụ quan trọng có thể cần kiểu tường minh để truy vấn, lập chỉ mục, validate và quan sát được. Nếu một property linh hoạt trở thành contract ổn định, hãy nâng nó thành field có tên, lập lộ trình chuyển dữ liệu và giữ cách đọc giá trị cũ trong giai đoạn chuyển tiếp. Một JSON Schema đặt `additionalProperties: false` có thể đóng object và từ chối key mới; việc cho phép một field ổn định như `nvp` không đồng nghĩa cho phép thêm key tùy ý ở cấp ngoài. Storage schema, schema API và quy tắc validator cần thể hiện đúng nơi nào được mở rộng.

Recipe 6.10 đi xa hơn với một **name-value bag có schema riêng**: mỗi phần tử có `name` và `value`; `value` được giới hạn vào những kiểu JSON mà schema khai báo. Một hàm truy cập chung tìm thuộc tính tường minh trước, sau đó mới tìm trong bag. Nhờ vậy, cùng một ứng dụng có thể đọc nhiều phiên bản schema: `middleName` ban đầu ở `nvp`, rồi được chuyển thành field tường minh trong phiên bản mới. Chiều quay lại cũng có thể biểu diễn field đó theo dạng linh hoạt để bản code cũ còn đọc được. Nhưng việc đổi vị trí vẫn cần quy ước rõ về field nào là tường minh, cách xử lý tên trùng, giá trị `null`, kiểu dữ liệu và quyền ghi; một hàm tiện ích không tự giải quyết các quy tắc này.

Sách còn chỉ ra một cách lưu trong SQL: bảng chính giữ các field ổn định, còn bảng `NameValuePairs` giữ `link-id`, `name` và `value`. Liên kết này tránh thêm một cột cho mỗi thuộc tính thử nghiệm, nhưng đổi lại việc truy vấn, lọc và lập chỉ mục một field cụ thể phức tạp hơn. Một giá trị kiểu JSON tổng quát cũng làm giảm khả năng áp đặt constraint bằng schema quan hệ. Vì vậy, property bag phù hợp hơn với metadata mở rộng có tần suất truy vấn thấp; field trở thành trọng tâm của nghiệp vụ nên được nâng lên thành cấu trúc có kiểu và constraint phù hợp.

Độ linh hoạt này có một ranh giới bảo mật. Service ghi dữ liệu phải kiểm tra cả tên property lẫn giá trị: không cho phép một client tạo key tùy ý để ghi đè thông tin nhạy cảm, đưa payload quá lớn vào storage, hoặc đặt giá trị sai kiểu. Cookbook nhắc rằng schema JSON và XML không mặc định mở giống nhau, đồng thời cảnh báo đừng giả định schema phía client luôn cho phép field lạ. Cần diễn đạt chính xác hơn theo JSON Schema hiện hành: nếu bỏ `additionalProperties`, thuộc tính bổ sung được phép về mặt validation; nếu đặt `false`, chúng làm instance không hợp lệ. Cả hai trường hợp đều không tự xóa hay giữ lại dữ liệu trong object — validator trả lời object có hợp schema không, còn parser và logic round-trip quyết định field có bị bỏ mất khi đọc rồi ghi lại hay không. Đó là hai cơ chế khác nhau, không nên gọi chung là “bỏ qua field lạ”.

Cuối cùng, tên-value bag là **mô hình lưu trữ nội bộ**, không phải lý do để công bố `nvp` như một phần của API. Cookbook khuyên dùng media type/representation được thiết kế cho consumer. Khi response ghép thuộc tính từ nhiều nguồn, một schema duy nhất cũng có thể trở nên khó mô tả; khi cần chọn field hoặc query trên nhiều nguồn, hãy xác định rõ phần nào là contract của service và phần nào là chi tiết implementation.

## 11. Vì sao record cũ và code mới phải cùng sống được

Trong một rolling deployment, một instance cũ có thể đọc record vừa được instance mới ghi. Một client mobile mới cũng có thể đọc API cũ nếu server rollout chưa xong. Chiều ngược lại, code mới có thể phải đọc dữ liệu được ghi theo schema trước đó.

Một record trong database còn có thể tồn tại lâu hơn process tạo ra nó. Không phải cứ deploy code schema mới là toàn bộ dữ liệu cũ tự được viết lại. Có migration ghi lại toàn bộ dữ liệu, có migration chạy dần khi record được đọc, có storage engine hoãn việc đổi format. Cách thực hiện khác nhau, nhưng hợp đồng phải trả lời: reader phiên bản hiện tại xử lý record thiếu field mới ra sao, và reader cũ có thể gặp field mới nào?

Với Protobuf, field tag là định danh wire; đổi tag đã dùng có thể làm bytes cũ bị hiểu sai. Có thể thêm field với tag mới; tag đã bỏ cần được dành riêng để không vô tình tái sử dụng. Với Avro, reader so sánh writer schema với reader schema; default và quy tắc resolution quyết định có đọc được không. JSON thường dễ nhìn hơn nhưng compatibility phụ thuộc schema và cách mỗi parser xử lý field/value. Các format không tự làm migration an toàn; chúng chỉ có quy tắc khác nhau để diễn tả evolution.

Nếu cần đọc sâu kiểu và giới hạn của JSON trong Go, hãy xem bài [mô hình dữ liệu API và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/). Bài này chỉ dùng các format làm ví dụ cho nguyên tắc: hai phía phải có cách hiểu tương thích trong thời gian code và data khác version cùng tồn tại.

## 12. Migration cần có đường lui, không chỉ một câu lệnh đổi schema

Giả sử ta muốn thay <code>category: string</code> bằng <code>categories: []string</code>. Nếu xóa <code>category</code> và đồng thời bắt tất cả client đọc <code>categories</code>, client cũ lỗi ngay. Nếu cột cũ đã bị bỏ trước khi rollback, bản code cũ có thể không còn khôi phục được dữ liệu cần thiết.

Một lộ trình **expand → migrate → contract** thường giảm rủi ro:

1. **Expand:** thêm biểu diễn mới nhưng vẫn đọc/nhận dạng cũ; server mặc định tiếp tục trả hợp đồng cũ hoặc giữ cả hai theo policy đã công bố.
2. **Chuyển dữ liệu:** backfill từ <code>category</code> sang <code>categories</code>, theo dõi record thiếu hoặc không chuyển được. Nếu cần dual-write, xác định một phía là nguồn sự thật và cách xử lý lệch.
3. **Chuyển consumer:** cung cấp client, hướng dẫn, thời gian và quan sát mức dùng. Không nhầm “đã có traffic mới” với “mọi consumer đã rời traffic cũ”.
4. **Contract:** chỉ bỏ cột, field hoặc endpoint cũ khi policy, bằng chứng consumer và kế hoạch rollback cho phép.

Đây là một mẫu tư duy chứ không phải công thức áp dụng nguyên xi. Dual-write có thể tạo hai giá trị lệch nhau; backfill có thể làm tải database tăng; rollback chỉ dễ nếu bản mới không ghi dữ liệu mà bản cũ không thể hiểu hoặc phục hồi. Kế hoạch cần xét cả response ngoài API, việc ghi database và phiên bản code đang chạy.

## 13. Thay đổi đúng schema vẫn có thể làm sai nghĩa

Giả sử client cũ gửi <code>amount: 1250</code> theo đơn vị cent. Một bản server mới vẫn nhận number nhưng hiểu đó là dollar. JSON schema không thay đổi, request vẫn parse, nhưng thao tác tạo khoản chuyển tiền thành 1.250 dollar thay vì 12,50 dollar.

Các thay đổi sau thường cần được xem như breaking vì consumer nhìn thấy một ý nghĩa khác:

- đổi đơn vị, timezone hoặc cách làm tròn;
- đổi thứ tự ưu tiên khi nhiều giá trị có mặt;
- thay default khi field vắng;
- đổi meaning của <code>false</code>, <code>null</code> hoặc một enum cũ;
- trả status thành công trước khi workflow thật sự hoàn tất;
- thay thứ tự list khi client đã dựa vào thứ tự ấy.

Versioning theo type chỉ phát hiện được một phần. Compatibility review phải có ví dụ trước/sau và mô tả hành vi, không chỉ một diff kiểu dữ liệu.

## 14. Compatibility test hữu ích, nhưng diff schema không phải toàn bộ hợp đồng

Response schema và OpenAPI diff giúp phát hiện field bị xóa, type đổi, enum bị thu hẹp, parameter đổi từ optional thành required, hoặc operation bị deprecate. Contract test còn có thể kiểm tra server có tiếp tục trả đúng kiểu và status đã hứa hay không.

Nhưng một file OpenAPI có thể không mô tả hết hành vi của production. Nó khó nhìn thấy logic <code>200</code> nay có side effect khác, response mất thứ tự mà client vẫn dựa vào, latency vượt timeout, scope đổi ở gateway, hay một field vẫn cùng kiểu nhưng đổi ý nghĩa. DWA2 nhấn mạnh cả những “invisible contract” như hành vi quan sát được và thời gian phản hồi.

Do đó, hãy dùng nhiều bằng chứng: schema diff, test theo hành vi consumer, logs/metrics có phạm vi và thời gian lưu rõ ràng, trao đổi với đối tác và migration rehearsal. Một tool đánh dấu “non-breaking” chỉ báo theo các quy tắc mà tool hiểu; nó không chứng minh mọi client đều an toàn.

Một bước có thể tự động hóa là so sánh OpenAPI đã được kiểm tra của bản đang deploy với tài liệu của thay đổi mới bằng công cụ diff chuyên cho API, rồi chặn deploy khi phát hiện thay đổi breaking chưa được chấp nhận. Hãy so với contract đã deploy, không mặc định rằng commit trước là thứ production đang chạy. Công cụ này chỉ thấy điều OpenAPI mô tả: nó có thể bỏ sót thay đổi flow, hành vi runtime, thứ tự list, latency hoặc status thực tế nếu đặc tả chưa ghi đúng. Vì thế, diff là một lớp cảnh báo trong CI/CD; contract test và kiểm thử luồng vẫn phải đối chiếu implementation với điều consumer được hứa.

### Validate request trước khi chạy logic nghiệp vụ

Example 7-5 gọi endpoint <code>repositories.fetch</code> trong RSpec rồi so response thật với JSON Schema. Có thể chạy test theo yêu cầu hoặc trong CI; mỗi khi payload đổi, schema cũng phải được cập nhật. Ngay sau đó, sách mở rộng schema từ response sang request. Schema request cho biết operation chấp nhận field nào, kiểu gì và có thể tái sử dụng type như response schema. Server có thể kiểm tra input tại ranh giới, từ chối request sai cấu trúc và trả lỗi hữu ích trước khi phải dựng một response lỗi hơn về sau. Việc này bảo vệ server nhưng không cập nhật client bên ngoài. Với public API, mô tả rõ input và kiểm tra lúc chạy bổ trợ cho nhau: tài liệu hướng dẫn người gọi tạo request đúng, còn server vẫn cần xử lý an toàn khi họ gửi sai. Công cụ mô tả request cũng không đòi API phải RESTful; lợi ích đến từ việc contract web rõ ràng và được nối với tài liệu.

Sách kể Slack xây một hệ thống metadata API khi chưa có cách mô tả request thống nhất. Ban đầu nhóm lập danh mục parameter từ traffic lịch sử; sau đó metadata trở thành cách chủ động mô tả interface, sinh tài liệu và API tester tương tác, đưa số liệu vào data warehouse để phân tích traffic, rồi thành middleware nằm giữa web request và bước tạo response. Middleware kiểm tra argument, kiểu token và các điều kiện khác, đồng thời phát generic error/warning để bắt request không hợp lệ sớm thay vì dựng một response lỗi tốn kém. Traffic lịch sử giúp khám phá cách người dùng gọi API, nhưng không đủ để định nghĩa contract: một luồng ít gặp có thể chưa xuất hiện trong log. Hãy giữ metadata được review và cập nhật cùng code, rồi kiểm tra nó với hành vi thực tế.

### Tính nhất quán phải giảm số quy tắc riêng mà client phải nhớ

Người dùng API cần hình thành được một mô hình ổn định: một loại tài nguyên thường có tên, kiểu dữ liệu và cách truyền nhận nhất quán giữa các operation. Trong ví dụ Slack của sách, <code>channels.join</code> nhận tên channel, còn <code>channels.invite</code> nhận channel ID. Client muốn dùng cả hai phải giữ cả tên lẫn ID, rồi tự biết endpoint nào cần giá trị nào. Nếu tên đổi mà ID không đổi, client còn phải tự cập nhật bản sao của tên. Hai API có thể chạy đúng riêng lẻ nhưng tạo thêm trạng thái và logic mà mỗi consumer phải tự quản.

Nhất quán không có nghĩa mọi operation phải nhận cùng input khi mục tiêu khác nhau. Nó có nghĩa khác biệt phải có lý do dễ hiểu và không phát sinh chỉ vì mỗi nhóm thiết kế một endpoint mà không đối chiếu phần đã có. Khi hai operation thao tác trên cùng loại tài nguyên, hãy so sánh cách chúng nhận định danh, biểu diễn object, báo lỗi và phân trang; client càng ít phải đoán hoặc chuyển đổi dữ liệu thì càng dễ dùng API đúng.

Ví dụ repository trong sách cho thấy một kiểu lệch khác. Ban đầu, <code>repositories.fetch</code> trả tối đa 10 repository. Khi sản phẩm cho phép lưu không giới hạn, client lớn dần cần lấy nhiều trang nhưng endpoint chưa có pagination; việc gom repository từ nhiều shard khiến request chậm và timeout. Đội thêm <code>repositories.fetchSingle</code> để lấy một repository. Endpoint mới giải quyết một nhu cầu thật, nhưng response của endpoint cũ là một object chứa mảng, còn endpoint mới dùng một cấu trúc khác để tra theo ID. Đây là lúc cần phân biệt “thêm operation chuyên biệt có ích” với “hai operation đã tạo ra cùng một mô hình nhất quán”. Hãy ghi rõ giới hạn, response và cách client chuyển đổi; với tập kết quả lớn, dùng hợp đồng pagination có giới hạn thay vì bắt client dựa vào một lần lấy tất cả.

### Đưa kiểm tra hợp đồng vào đường đi tới merge

Một test hợp đồng hữu ích kiểm tra response mà server thực sự tạo: đúng status, đúng cấu trúc, đúng kiểu dữ liệu và đúng các quy tắc hành vi đã công bố. Khi test chạy trong CI trước merge, thay đổi vô tình như xóa field, đổi kiểu, hoặc làm endpoint trả object khác có thể bị phát hiện khi vẫn còn trên nhánh làm việc. Sách cũng gợi ý thêm bước review cho thay đổi ảnh hưởng output để người duyệt đối chiếu request và response mới với các contract đã phát hành.

Figure 7-1 mô tả vòng lặp: developer sửa working copy, CI server chạy test tự động, kết quả không đạt thì quay lại sửa, còn chỉ khi đạt mới merge vào main. Test cần phản hồi nhanh, ít báo lỗi giả và đủ rõ để nhóm thiết kế API hiểu điều gì đã đổi. Nếu tổ chức chưa tin suite, sách khuyên chạy thường xuyên trước, ban đầu không chặn merge; sau khi độ tin cậy tăng thì chuyển thành blocking. Sách dùng mục tiêu “0% false negatives” làm mốc. Ta cần hiểu đây là mục tiêu chất lượng, không phải điều có thể chứng minh chỉ bằng một số lần CI xanh: một test có thể bỏ sót kiểu thay đổi chưa được đưa vào case. Vì vậy, hãy thêm test cho các failure mode đã biết và review thay đổi có ảnh hưởng tới output, thay vì xem một suite xanh là bằng chứng mọi consumer vẫn tương thích.

Test cũng không được dừng ở việc so kiểu dữ liệu. Ví dụ, schema có thể vẫn đúng trong khi thứ tự mảng đổi, ý nghĩa trạng thái bị thay, hoặc latency vượt timeout mà consumer đang dùng. Giữ các kiểm tra hành vi và điều kiện tương thích ở §14; schema bắt cấu trúc, còn review và test theo use case bắt phần ý nghĩa không nằm trong schema.

### Schema dùng chung làm lộ chỗ lệch response

Schema mô tả cấu trúc có thể dùng để sinh tài liệu và xác thực response trong test. Ví dụ ở pp.137–138 định nghĩa response của <code>repositories.fetch</code> là object có field bắt buộc <code>repositories</code>, kiểu mảng; mỗi phần tử tham chiếu một định nghĩa repository dùng lại. Định nghĩa repository lại nêu các field như <code>id</code>, <code>name</code>, <code>description</code> và <code>created</code> cùng kiểu tương ứng. Khi nhiều endpoint trả cùng loại repository, tham chiếu một định nghĩa chung giúp chúng không vô tình dùng kiểu hoặc tên field khác nhau.

Trong ví dụ của sách, response schema dùng <code>additionalProperties: false</code>: object chỉ hợp lệ khi không có field ngoài những field đã mô tả. Đây là lựa chọn đóng schema có chủ ý, không phải quy tắc an toàn cho mọi API. Nếu client cũ cũng từ chối field lạ, thêm field response có thể phá nó; nếu contract cho phép mở rộng, schema hoặc parser cần thể hiện điều đó. Phân biệt nơi kiểm tra: server có thể dùng schema strict trong CI để buộc mọi thay đổi cấu trúc được review; consumer-facing contract vẫn phải nói rõ client có nên bỏ qua, giữ lại hay từ chối field chưa biết. Cập nhật schema để test qua chỉ xác nhận server khớp mô tả mới, chứ không tự trả lời câu hỏi tương thích.

Các ví dụ trong sách gồm JSON Schema và Apache Avro bên cạnh những cách mô tả API khác, nhưng chúng không cùng một vai trò: JSON Schema mô tả và kiểm tra cấu trúc instance JSON; OpenAPI mô tả giao diện HTTP; Avro là hệ thống serialization dựa trên schema, trong đó reader và writer cần có schema để trao đổi dữ liệu. Chọn công cụ theo representation và toolchain của API, không xem tên “schema” là đủ để thay thế lẫn nhau. Bản sách năm 2018 minh họa JSON Schema Draft 4; JSON Schema chính thức hiện ghi 2020-12 là phiên bản hiện hành. OpenAPI 3.2.1 mô tả giao diện HTTP và dùng dialect Schema Object dựa trên JSON Schema 2020-12 cùng vocabulary của OpenAPI. Khi chọn validator, hãy kiểm tra dialect/version khai báo trong chính tài liệu và khả năng của tool; đừng chép phần <code>$schema</code> Draft 4 từ sách vào một schema mới mà không kiểm tra tương thích.

R0131 covers the response-schema example through physical PDF p.138. R0139 continues with request descriptions and validation on pp.139–140, then API metadata, compatibility and change communication through p.146. Physical p.147 begins versioning and is only the boundary for R0139.

## 15. Cần biết ai bị ảnh hưởng trước khi chọn versioning

Đối với API nội bộ chỉ có một client cùng repository, có thể đồng bộ release. Với hàng chục team, đối tác hoặc ứng dụng mobile, ta không thể yêu cầu tất cả update vào một ngày.

Trước khi phá contract, hãy tìm:

- consumer nào có thể gọi operation, scope hoặc version đang đổi;
- họ có thực sự dùng field/operation đó không;
- logs có bỏ lỡ mùa vụ, hết hạn sớm, hay không ghi request/response body vì an toàn và chi phí không;
- có cách liên hệ consumer để xác nhận code của họ không;
- thay đổi đem lại giá trị gì cho consumer và nhà cung cấp;
- có thể giữ operation cũ, mở rộng contract, hoặc adapter để tránh breaking change không.

Usage metrics hữu ích nhưng không chứng minh client không dựa vào field. Một client có thể chỉ dùng operation vào cuối năm; log sáu tháng không thấy nó vào tháng Mười Một không có nghĩa đã bỏ. Với public API, có thể không xem được code của client. Chính sách version/deprecation phải tính đến phần không thể quan sát này.

Mức quan sát còn phụ thuộc kiểu API. GraphQL request nêu field nào được yêu cầu, nên query log có thể cho biết client đã xin field nào; nhưng điều đó chưa chứng minh code của client thực sự dùng field ấy. Client cũng có thể chọn tất cả field. REST thường trả representation định trước cho operation; provider biết endpoint được gọi nhưng không biết client đã đọc property nào trong JSON. Vì vậy, thống kê giúp tìm nhóm cần hỏi, chứ không chứng minh một field không còn được dùng.

Hãy chọn kênh báo thay đổi theo mức độ tương thích. Bảng 7-3 trong sách xếp thêm request parameter, response field hoặc operation vào nhóm thường tương thích; bỏ response field, đổi chức năng hay kiểu response, và gỡ endpoint vào nhóm không tương thích. Với thay đổi ít rủi ro, RSS và tài liệu API có thể đủ. Với thay đổi phá hợp đồng, sách đề xuất thêm email trực tiếp cho developer bị ảnh hưởng và bài viết giải thích; ví dụ của sách dành 18 tháng báo trước, chỉ là một mốc minh họa của tổ chức đó chứ không phải chuẩn chung. Hãy xác định consumer từ log trong một khoảng thời gian phù hợp, rồi liên hệ trực tiếp thay vì chờ họ tình cờ đọc feed. Với ví dụ repository-fetch, sách gợi ý xem những client đã gọi endpoint trong 12 tháng trước là nhóm cần liên hệ. Khoảng này giúp lập danh sách ban đầu, không chứng minh rằng không còn ai khác phụ thuộc vào API.

Scope chỉ cho biết token có thể gọi thao tác nào, không cho biết ứng dụng thật sự gọi thao tác đó hay chưa. Với ứng dụng mobile, một cách bổ sung là cho app hỏi API hoặc đọc một tệp JSON tĩnh khi khởi động để biết có bản cập nhật bắt buộc; điều này hữu ích khi bản mới được phát hành dần qua store. Cơ chế chỉ có tác dụng nếu app còn chạy, kiểm tra tín hiệu và biết xử lý trạng thái phải cập nhật. Đây là một cách thu hẹp rủi ro rollout, không phải bằng chứng rằng mọi consumer khác đã sẵn sàng.

Response cũng có thể mang tín hiệu về thay đổi sắp tới. Ví dụ 7-6 đặt ngày áp dụng, severity, object bị ảnh hưởng và chi tiết trong <code>response_metadata.response_change</code>:

~~~json
{
  "response_metadata": {
    "response_change": {
      "date": "January 1, 2021",
      "severity": 1,
      "affected_object": "repository",
      "details": "Starting January 1, 2021, a new field date will be added to each repository object"
    }
  }
}
~~~

Đây là ví dụ thông báo trong sách: field <code>date</code> sắp được thêm vào từng repository. Metadata giúp client phát hiện thông báo khi gọi API, nhưng không thay changelog, migration guide hay liên hệ chủ động. Khi release nhiều và phải báo qua nhiều kênh, quy trình thủ công dễ bị quên; sách gợi ý nối thông tin thay đổi với code release để giảm độ trễ và tránh nội dung thông báo lệch với code.

Với thay đổi lớn, có thể cho một nhóm đối tác hoặc developer chủ chốt thử field hay operation mới trước khi mở cho mọi người. Feedback sớm cho biết thiết kế có giải quyết đúng nhu cầu và dễ tích hợp không; khi ấy ta còn thời gian sửa trước khi nhiều consumer phụ thuộc vào contract. Beta không chứng minh mọi client đều tương thích, nên vẫn cần xác định phạm vi thử, version, cách gửi feedback và kế hoạch rollout rộng hơn.

## 16. Version API là version của contract

API version nên mô tả thứ consumer thấy: operation, input/output, status và semantics. Implementation có thể được nâng từ Go 1.26 lên 1.27, sửa bug hoặc chuyển database mà không đổi contract; khi đó không nhất thiết tạo một API version mới.

Ngược lại, thêm operation mới có thể làm contract tiến lên dù implementation chỉ có một release. Tách ba khái niệm: trường <code>openapi</code> chỉ version của đặc tả OpenAPI; theo OpenAPI Specification 3.2.1, <code>info.version</code> chỉ version của tài liệu OpenAPI và khác cả version API được mô tả; API contract version là policy riêng mà consumer dùng để chọn contract.

Giá trị <code>info.version</code> phải được ghi thành chuỗi. Trong YAML, viết <code>version: "1.2"</code>, không viết số không có dấu nháy như <code>version: 1.2</code>. Một số generator tự điền version của implementation vào tài liệu; hãy xem generator đang làm gì và cấu hình lại nếu giá trị đó không phải version contract hoặc version tài liệu mà đội muốn công bố. Một OpenAPI document có thể được chỉnh sửa mà không đổi API, nên cần ghi rõ quy ước của trường này thay vì suy ra ý nghĩa từ tên.

Figure 15.11 của sách dùng `info.version` cho hai việc: đánh dấu contract từ `1.1` lên `1.2`, hoặc đánh dấu tài liệu được sắp xếp lại từ `1.1.0` lên `1.1.1`. Đây là cách minh họa của sách; OpenAPI Specification 3.2.1 hiện quy định `info.version` mô tả phiên bản tài liệu và phân biệt nó với API version. Giữ sự khác nhau này khi áp dụng: chọn API contract bằng path/header hoặc metadata riêng đã công bố, còn `info.version` theo nghĩa đặc tả là version của tài liệu. Figure để giá trị ba thành phần không có dấu nháy vì YAML đọc nó thành chuỗi; với giá trị dễ bị hiểu là số như `1.2`, dấu nháy làm kiểu dữ liệu rõ ràng hơn. Dấu `openapi: 3.1.0` vẫn mô tả phiên bản đặc tả OpenAPI; nó không đổi theo hai việc trên.

Giữ riêng ba dấu mốc giúp người đọc release notes biết “API có gì đổi?”, thay vì chỉ thấy “server lên version nào”.

Figure 15.8 lần theo nhiều lần đổi implementation nhưng chỉ tăng API version khi contract đổi: bản đầu cung cấp accounts là API v1; bản kế tiếp sửa lỗi vẫn là API v1; thêm transfers làm contract thành v2; thay kiến trúc nội bộ bằng queue vẫn giữ v2; thêm account applications làm contract thành v3. Một build hoặc deploy mới không tự động tạo API version mới. Hãy đổi version khi điều consumer quan sát được vượt ranh giới của policy đã công bố.

## 17. Chọn cách đánh version theo policy người dùng có thể hiểu

Với Semantic Versioning 2.0.0, <code>MAJOR.MINOR.PATCH</code> lần lượt báo thay đổi không tương thích, tính năng tương thích mới và bug fix tương thích trong một public API đã được khai báo. Với API service, đội sản phẩm cần định nghĩa rõ phiên bản đó áp dụng cho interface contract như thế nào. Một số tổ chức dùng <code>major.minor</code> cho contract và để PATCH cho implementation; tổ chức khác công bố API theo ngày release. Đó là policy của họ, không phải tự nhiên mà mọi API phải theo cùng một kiểu.

Trong khuyến nghị riêng của DWA2, contract API tăng MAJOR khi có breaking change, tăng MINOR khi có thay đổi tương thích; PATCH dành cho bug fix của implementation chứ không tạo thêm API contract version. Đây là policy thiết kế được tác giả đề xuất, không phải luật buộc mọi HTTP API áp dụng SemVer theo cách đó. Nếu tổ chức chọn cách khác, cần nói rõ PATCH đại diện cho code release hay thay đổi contract nào.
Với API private, sách nêu một ngoại lệ thực dụng: nếu bằng chứng đủ chắc rằng breaking change không ảnh hưởng consumer nào, đội có thể coi nó như MINOR để tránh buộc client đổi base path như <code>/banking/v1</code>. Đây không phải cách âm thầm phá policy MAJOR–breaking đã công bố; chỉ cân nhắc khi API thật sự nội bộ, phạm vi consumer đã được xác nhận và policy cho phép. Với partner hoặc public API, thường không thể chứng minh rằng mọi client đều không bị ảnh hưởng.

| Cách version | Điểm mạnh | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Semantic (<code>v1</code>, <code>v2</code> hoặc <code>1.2</code>) | Consumer có thể biết nhóm thay đổi và breaking boundary theo policy | Phải giữ policy nhất quán, ghi rõ thay đổi nào được vào MINOR |
| Theo ngày (<code>2026-11-01</code>) | Dễ phân biệt snapshot khi release thường xuyên | Ngày không tự cho biết hai snapshot khác nhau ở đâu |
| Không version từng client, giữ họ ở version mặc định | Dễ tích hợp consumer mới; có thể ghim version tài khoản | Cần giao diện/admin và lịch hỗ trợ cho version cũ |

Figure 15.9 làm rõ khác biệt: `2.1.0` gợi ý loại thay đổi theo SemVer nếu mọi người tuân thủ policy; `2026-11-01` cho biết mốc của snapshot nhưng không cho biết thay đổi là breaking hay tương thích. DWA2 nghiêng về SemVer vì nó truyền được ý nghĩa tương thích và nhiều developer đã quen cách đánh số này. Version theo ngày có thể hợp với release đều đặn, chẳng hạn theo quý, khi consumer cần biết đang chọn snapshot nào. Dù chọn cách nào, changelog vẫn phải giải thích thay đổi thật.

Tên version chỉ có ích khi đi với changelog, migration guide, ngày bắt đầu hỗ trợ và mốc kết thúc được công bố. “v2” mà không nói đổi gì vẫn bắt consumer tự đoán.

Hãy chọn cách đánh số và vị trí truyền version ngay khi công bố policy cho consumer, đồng thời áp dụng nhất quán trong tổ chức. Điều đó không có nghĩa API nhất định phải tăng version: một contract có thể ở <code>/v1</code> lâu dài nếu chỉ cần các thay đổi tương thích. Quyết định trước giúp consumer biết phải ghim hay đổi version ở đâu; việc tăng số vẫn phải theo thay đổi thực sự của contract và policy đã công bố.

Nếu dự kiến API sẽ có breaking change lớn, chuẩn bị cơ chế quản lý version từ đầu thường dễ hơn việc bổ sung khi nhiều client đã phụ thuộc vào cách triển khai cũ. Ngược lại, một API ổn định hoặc ít thay đổi có thể tiếp tục một contract duy nhất bằng các bổ sung tương thích. Versioning sớm không phải mệnh lệnh cho mọi dự án; quyết định cần dựa trên nhịp thay đổi và khả năng hỗ trợ các bản cũ.

Khả năng nâng cấp của consumer cũng quan trọng như lịch phát hành của provider. Tích hợp doanh nghiệp có thể chỉ được cập nhật theo đợt; thiết bị phần cứng có thể không có cơ chế nâng phần mềm thuận tiện. Vì vậy, một version cũ đôi khi còn được gọi lâu sau khi server mới đã phát hành. Hãy chọn thời hạn hỗ trợ dựa trên chu kỳ nâng cấp thực tế và năng lực bảo trì đã cam kết, thay vì giả định mọi client đều cập nhật ngay.

*Designing Web APIs* phân biệt chiến lược additive với việc tạo một version mới. Theo cách additive, API cũ vẫn giữ contract hiện tại; provider bổ sung lựa chọn mới để consumer chủ động dùng. Những thay đổi như xóa hoặc đổi tên operation/parameter, đổi kiểu dữ liệu response, đổi behavior của cùng request, hay đổi cách báo lỗi có thể làm client hiện có hỏng. Bảng 7-4 minh họa lựa chọn cụ thể: `GET /users/1234?exclude_friends=1` bỏ danh sách bạn bè chỉ khi caller yêu cầu; khi thiếu parameter, response cũ vẫn có danh sách đó. Parameter opt-in giúp consumer nâng cấp theo nhịp của họ, nhưng mỗi nhánh lựa chọn làm contract, tài liệu và kiểm thử phức tạp hơn.

Khi phát hành major version mới, policy cũng cần nói minor version được phép thay đổi gì. Một nhóm có thể chỉ thêm endpoint, parameter hoặc field; nhóm khác có thể cho phép thay đổi output khi cùng request được gửi. Đây là quyết định của tổ chức, không phải SemVer tự quy định cho mọi HTTP API. Bảng tương thích cần nêu rõ thay đổi nào đòi hỏi consumer sửa code; tài liệu của các version cũ còn được hỗ trợ cũng cần truy cập được.

## 18. Client chọn version ở đâu?

Các cách thường gặp là path (<code>/v2/transfers</code>), header, media type/content negotiation, domain, query parameter hoặc cấu hình riêng gắn với consumer. Cách chọn cần là một phần ổn định của policy, không nên đổi ngẫu hứng giữa các operation.

Figure 15.10 gom các vị trí này thành một bản đồ. Cùng một version `2` có thể được gửi trong path như `/v2/accounts`, trong hostname như `api-v2.example.com`, query như `/accounts?version=2`, header như `Version: 2`, media type trong `Accept` như `application/vnd.example.v2+json` hoặc `application/json;version=2`, hay được lưu trong cấu hình riêng của consumer mà không xuất hiện trên từng request. Vị trí chỉ chọn contract cần dùng; nó không tự quyết định thay đổi nào tương thích.

Version trong path dễ thấy, dễ thử bằng curl và đơn giản khi route server. Header tránh thêm version vào URI nhưng consumer có thể quên gửi và cache phải phân biệt biến thể theo header. Media type versioning dựa vào content negotiation nhưng phức tạp hơn cho tooling và lựa chọn representation khác. Query parameter trộn thông tin version với filter/resource query, nên DWA2 không khuyến nghị cách này mặc định. Consumer configuration ngoài request hữu ích khi cần ghim version, nhưng cần nơi để xem và đổi cấu hình.

DWA2 khuyến nghị path-level làm mặc định vì dễ dùng, đồng thời nói rõ đây là lựa chọn thiết kế của tác giả. API thực tế cần thống nhất toàn tổ chức và phù hợp với hạ tầng, caching, client library và nhu cầu consumer. Tránh version riêng từng resource/operation nếu các operation phải ghép với nhau; client sẽ khó biết chúng có thể dùng chung trong một luồng nghiệp vụ không.

Ví dụ, nếu nguồn tiền đang ở <code>/v2/sources</code>, đích ở <code>/v1/destinations</code> còn lệnh chuyển tiền ở <code>/v3/transfers</code>, client phải tự biết tổ hợp version nào giữ đúng nghĩa nghiệp vụ. Đặt hậu tố version vào từng RPC operation như <code>deleteTransferV1</code> cũng để lại câu hỏi tương tự. Tách một API quá rộng thành các API theo năng lực nghiệp vụ rõ ràng có thể dễ quản lý hơn việc version độc lập từng mảnh.

Chương này cho ví dụ để thấy mỗi vị trí có hệ quả khác nhau: Uber đặt version như `/v1.2/requests`, còn Twitter Ads dùng `/2/accounts`; đặt version trước resource thường biểu thị một contract cho toàn API, còn đặt sau resource có thể ngụ ý version riêng cho tài nguyên hoặc operation. URI version dễ thấy và dễ gắn với SDK, nhưng URI trở thành địa chỉ lâu dài; nếu chuyển tài nguyên, cần redirect phù hợp (sách nêu HTTP 300 như một lựa chọn). Với header, Stripe dùng `Stripe-Version`; cũng có thể đưa version vào media type trong `Accept`, chẳng hạn `application/json; version=1` hoặc vendor media type. Header ít lộ ra khi xem URL và có thể khó kiểm tra trong browser; cache phải tính đến header làm đổi representation. Query như Google Maps `?v=3` dễ nhìn nhưng khiến routing phụ thuộc query parsing và có thể xung đột với query nghiệp vụ. Đây là ví dụ lịch sử trong sách, không phải mô tả policy hiện hành của nhà cung cấp.

Nếu major version chọn ở cấp API, đặt dấu version trước resource giúp một request ở bất kỳ endpoint nào vẫn thuộc cùng contract. Khi policy bảo đảm minor version chỉ có thay đổi tương thích, không cần tạo một route khác cho mỗi minor; consumer có thể theo minor mới mà không đổi địa chỉ. Cách đánh số chỉ có ý nghĩa khi khớp với quy tắc thay đổi đã công bố.


Media type cũng có giới hạn: nếu cùng một tài khoản cần được biểu diễn dưới dạng JSON lẫn PDF, dùng media type đồng thời để chọn format và version có thể khiến việc phân biệt hai chiều này khó hơn. Tham số kiểu <code>application/json;version=v2</code> có thể biểu diễn version nhưng ít phổ biến. Một lựa chọn khác là lưu version mặc định trong cấu hình của consumer—có thể ghim account vào bản đang mới nhất lúc tích hợp—rồi cho phép đổi cấu hình hoặc gửi header override ở từng request. Cách ngoài request giúp rollout theo từng consumer, nhưng phải có nơi kiểm tra, sửa và theo dõi lịch hỗ trợ của cấu hình đó.

## 19. Hỗ trợ nhiều version có chi phí vận hành thật

Có thể chạy các instance riêng cho từng version, hoặc một service instance nhận version rồi chuyển request/response qua adapter. Cách adapter thường biến request v1 thành mô hình nội bộ hiện tại, xử lý domain một lần, rồi biến kết quả về response v1. Nhưng transformation không thể tạo lại thông tin đã bị loại bỏ và không thể che được một thay đổi behavior vốn không có ánh xạ tương đương.

Giữ nhiều version làm tăng số đường code cần bảo trì, tài liệu, authorization, telemetry, security fixes và migration. Chạy hai instance còn có chi phí tài nguyên và ràng buộc schema dùng chung. Trước khi hứa hỗ trợ vô thời hạn, product owner cần chọn số major version được hỗ trợ và lifespan của mỗi version. Một phiên bản deprecated mà vẫn cần hotfix bảo mật cũng vẫn là trách nhiệm vận hành.

DWA2 nghiêng về một service instance khi kiến trúc cho phép: mỗi instance riêng tốn thêm tài nguyên và các bản có thể không cùng chạy được trên schema dữ liệu hiện tại. Nếu v2 đòi schema khiến v1 không thể hoạt động, việc giữ hai version không còn chỉ là định tuyến; đội phải duy trì dữ liệu hoặc adapter tương thích. Sách nêu một policy minh họa là giữ hai major version gần nhất, có thể phát hành breaking change hằng năm và các cập nhật tương thích theo quý. Đây là ví dụ để thấy policy cần đặt cả số bản lẫn lịch thay đổi, không phải lịch khuyến nghị cho mọi sản phẩm.

Một translation layer có thể giữ representation cũ trong khi mô hình nội bộ thay đổi. Chẳng hạn, khi một sản phẩm chuyển từ một user ID sang ID toàn cục và ID riêng cho từng workspace, adapter có thể tiếp tục trả ID mà client cũ đã biết. Cách này giữ tương thích cho consumer nhưng cần hạ tầng và phép ánh xạ được duy trì; ở ví dụ Slack Enterprise Grid trong sách, lựa chọn này làm trì hoãn ngày ra mắt vài tháng. Dùng nó khi giá trị của việc giữ contract đáng với chi phí, và chỉ khi có thể ánh xạ ý nghĩa cũ một cách chính xác.

Các hình 7-2 đến 7-4 mô tả ba cách tổ chức phần tương thích: giữ hàm riêng theo version, tách controller theo version, hoặc dùng lớp chuyển đổi đưa request cũ về mô hình hiện tại rồi đổi kết quả về response cũ. Cách thứ nhất giữ logic gần contract nhưng có thể nhân bản nghiệp vụ; controller riêng cô lập route và policy nhưng vẫn phải quản lý nhiều luồng; adapter gom xử lý domain nhưng cần ánh xạ hai chiều. Cả ba đòi hỏi kiểm thử contract cho từng version còn hỗ trợ. Nếu dữ liệu hay semantics mới không biểu diễn được theo cách cũ, adapter không thể tạo ra tương thích giả: phải giới hạn migration, giữ version cũ thật sự, hoặc công bố breaking change.

Adapter cũng không giải quyết được mọi thay đổi schema. Nếu mô hình mới gộp hoặc bỏ dữ liệu mà response cũ cần, lớp chuyển đổi không thể khôi phục thông tin không còn tồn tại. Khi đó phải giữ dữ liệu/logic cũ lâu hơn, thay đổi lộ trình migration hoặc báo breaking change; một adapter chỉ có ý nghĩa khi ánh xạ hai chiều giữ được behavior mà contract cũ hứa.

Stripe là case study về việc ghim version theo tài khoản. Trong mốc thời gian cuốn sách mô tả, request đầu tiên ghim account vào version mới nhất lúc đó; developer có thể đổi version qua dashboard hoặc gửi override `Stripe-Version` cho từng request. URL vẫn dùng `/v1`, trong khi contract thay đổi theo version gắn với account/request. Cách này hỗ trợ rollout dần nhưng đòi hỏi nơi để xem và đổi version cùng lịch hỗ trợ từng snapshot. Sách còn mô tả mỗi version của API Resource giữ tài liệu, hàm chuyển đổi và kiểu resource liên quan; changelog được tạo tự động khi service deploy. Tự động hóa giảm lệch giữa code và thông báo, nhưng chỉ đáng tin khi metadata release phản ánh đúng thay đổi contract.

Bảng 7-5 đưa ra một policy ví dụ: thay đổi major gồm đổi output của cùng request, xóa endpoint, ngừng nhận parameter hoặc deprecate sản phẩm; thay đổi minor gồm endpoint, parameter và response field mới. Đây là policy của ví dụ trong sách, không phải quy tắc SemVer phổ quát. Banner trong tài liệu có thể chỉ rõ version endpoint mới nhất và các version trước; release note gắn với endpoint giúp developer thấy điều cần nâng cấp thay vì chỉ đọc số version.

Versioning còn tạo công việc vận hành: tài liệu phải giải thích changelog và khác biệt giữa các API; đội phải triển khai đúng code theo version hoặc đặt một lớp kiểm soát truy cập để giữ behavior cũ. Thư viện nền được nâng cấp cũng có thể làm output API thay đổi ngoài dự tính. Vì thế, đội phải quyết định cùng lúc hỗ trợ bao nhiêu version, ưu tiên bản vá bảo mật cho các bản cũ hay nâng tất cả consumer, và tổ chức hỗ trợ developer khi họ gặp lỗi. Đây là chi phí lặp lại theo thời gian, không chỉ là chi phí viết adapter ban đầu.

Đánh giá breaking change theo giá trị nhận được. Thêm hỗ trợ nhiều currency theo yêu cầu có thể đủ giá trị để chấp nhận một lần chuyển đổi; đổi một thao tác dashboard chỉ để tên API “đẹp” hơn có thể không đáng buộc nhiều client sửa code. Nếu lợi ích nhỏ, giữ hành vi cũ và thêm field/operation thường ít tốn hơn. Ở chiều ngược lại, giữ mọi thứ mãi có thể tạo những ngoại lệ chồng lên nhau. Một API có thể ở v1 đủ lâu để học nhu cầu thật; chỉ làm v2 khi lợi ích bù được chi phí. Nhiều lần breaking change liên tiếp làm consumer mệt mỏi, còn có thể khiến khách hàng bên ngoài chọn đối thủ; giữ tương thích bằng mọi giá cũng làm contract ngày càng khó hiểu.

## 20. Breaking change có thể đáng làm, nhưng cần quyết định có căn cứ

Giữ tương thích bằng mọi giá có thể tích lũy API lắt léo: boolean phải tồn tại song song với status mới, operation lỗi thời không bao giờ xóa, hoặc mỗi endpoint cần tham số ngoại lệ. Nhưng với một số sản phẩm, breaking change gần như không thể chấp nhận. Cloudinary duy trì backward compatibility rất cao vì URL ảnh dựa trên API của họ đã được nhúng khắp nơi; không thể lập danh sách đầy đủ mọi website và ứng dụng đang gọi chúng. Họ thiết kế interface để có thể mở rộng về sau, nên bài toán chính là giúp khách hàng biết tính năng và phần bổ sung mới. Đôi khi một breaking change đem lại lợi ích đủ lớn—sửa sai đơn vị tiền, đóng lỗ hổng quyền, cho phép tính năng consumer đã yêu cầu hoặc bỏ một thiết kế làm hệ thống quá khó vận hành.

Trước quyết định, so chi phí của hai phía: ai phải sửa code, độ phức tạp version adapter, độ dài hỗ trợ cũ, nguy cơ mất dữ liệu, lợi ích với consumer, cùng khả năng làm một thay đổi additive hơn. Nếu ích lợi nhỏ mà migration đắt, giữ behavior cũ và thêm endpoint/field mới có thể là lựa chọn tốt. Nếu security sai, tránh phá client không được ưu tiên hơn việc ngăn lộ dữ liệu; thay vào đó thiết kế transition có hạn định như hỗ trợ tạm hai security schemes và thông báo rõ mốc loại bỏ. Xem thêm bài [authentication và authorization](/vi/notes/go/api-authentication-authorization-and-tenants/).

Khi tiếp tục phát triển API, hãy tránh breaking change gây bất ngờ cho consumer đang dùng; dùng telemetry và pattern truy cập để biết họ thật sự gọi gì; trao đổi trực tiếp với developer và đối tác để hiểu vì sao; rồi thử pattern mới với một nhóm nhỏ trước khi mở rộng. Đây là bốn bước sách gom lại cho việc tiến hóa API, không phải lời hứa rằng telemetry hay một đợt beta chứng minh mọi client đều tương thích. Log cho biết điều gì đang xảy ra nhưng không tự giải thích vì sao. *Designing Web APIs* kể Slack đã bổ sung `rtm.connect` sau khi `rtm.start` trả toàn bộ trạng thái ứng dụng dù phần lớn caller chỉ cần URL WebSocket. Câu chuyện này minh họa một operation chuyên biệt có thể giảm payload không cần thiết mà không bắt mọi client nhận cùng một response mới.

Ở bước tiếp theo, Slack gom các danh sách channel, group và tin nhắn trực tiếp vào Conversations API với một biểu diễn chung, cờ loại hội thoại và phân trang. Sách nêu `users.conversations` có thể trả tối đa 1.000 hội thoại thay cho 1.001 lần gọi trong ví dụ trước đó; đây là con số của tình huống được mô tả, không phải benchmark phổ quát. Gom endpoint chỉ có ích nếu các loại dữ liệu thật sự chia sẻ semantics, quyền và vòng đời đủ gần; nếu không, một response chung có thể che đi khác biệt mà client cần biết.

Không phải API nào cũng cần version ngay. Một interface duy nhất tránh nhiều lớp phụ thuộc và giữ code dễ đọc với đội nội bộ; lợi ích bảo trì này cũng đáng cân nhắc. Nếu chưa có tài liệu, hạ tầng rollout, cách ưu tiên security fix và năng lực hỗ trợ consumer, có thể hoãn versioning tới khi đội sẵn sàng. Mục tiêu là cân bằng khả năng giữ tương thích đã cam kết với tốc độ cải thiện sản phẩm: thu thập feedback, giảm ma sát cho developer và giới hạn mỗi đợt thay đổi ở mức consumer có thể tiếp nhận.

## 21. Deprecation là thông báo chuyển đi, chưa phải tắt API

Khi quyết định bỏ một field, parameter, operation hoặc version, hãy tạo một giai đoạn chuyển tiếp:

1. Công bố điều gì sẽ kết thúc, vì sao và lựa chọn thay thế.
2. Ghi migration guide với request/response trước và sau.
3. Báo cho nhóm consumer bị ảnh hưởng qua kênh họ thực sự theo dõi.
4. Cho khoảng thời gian phù hợp với chu kỳ release và policy support.
5. Quan sát traffic và lỗi, hỏi lại consumer nếu telemetry không đủ.
6. Chỉ ngừng hoạt động sau mốc đã thông báo và kiểm tra điều kiện hỗ trợ.

Thông báo deprecation cũng có thể bộc lộ rằng consumer cần thêm thời gian chuyển đổi. Hãy lắng nghe feedback và cập nhật mốc kết thúc khi policy, rủi ro và hỗ trợ cho phép; trong ví dụ Twitch của sách, đội đã lùi ngày end-of-life sau khi developer báo rằng tích hợp của họ sẽ bị hỏng. Việc đổi lịch cần được công bố lại rõ ràng, không nên biến một mốc dự kiến thành cam kết hỗ trợ vô thời hạn.

Hãy cho consumer một lý do để chuyển, bên cạnh deadline. Trong câu chuyện sách, các method lấy channel của Slack trở nên ngày càng phức tạp sau khi nhiều tính năng được thêm từ 2015 đến 2016. Khi Shared Channels ra mắt năm 2017, đội tạo Conversations API với bộ method mới, giúp chuyển sang hệ thống mới dễ hơn và chỉ cung cấp một số dữ liệu qua method đó. Developer có lý do thực tế để migration. Một động lực tốt là khả năng mới hoặc cách dùng dễ hơn—có thể gộp cùng tính năng hữu ích cho người dùng cuối; vẫn cần nói rõ điều gì đổi, ai mất cách truy cập nào và contract cũ còn được hỗ trợ bao lâu. Sách cũng trích directive <code>@deprecated</code> từ bản nháp GraphQL năm 2016. Giống nhãn deprecation trong OpenAPI, annotation báo client nên chuyển dần; bản thân nó không xóa field và không đặt ngày tắt.

Một field gắn nhãn deprecated trong OpenAPI nói consumer nên chuyển dần khỏi nó. Nó không tự xóa field, không bắt client upgrade và không tạo lịch sunset. Tài liệu vẫn cần chỉ ra đường đi mới, và implementation vẫn giữ behavior cũ cho tới khi policy cho phép bỏ.

OpenAPI có thể đánh dấu `deprecated: true` trên operation, parameter, response header hoặc property trong schema. Sách xem đây là thay đổi tương thích vì phần tử vẫn còn được phục vụ; theo policy MAJOR/MINOR mà chương này đề xuất, đây là thay đổi MINOR. Có thể xuất bản tài liệu cho consumer mới mà bỏ phần tử đã deprecated để họ không bắt đầu phụ thuộc vào nó, trong khi response runtime vẫn giữ nó cho client cũ. Đây là khác biệt giữa tài liệu mô tả lựa chọn được khuyến nghị và contract đang thực sự chạy.

Đánh dấu deprecated hữu ích cho người đọc nhưng không cho biết chính xác phần tử nào sắp biến mất hoặc giá trị nào bị thu hẹp. Diff OpenAPI có thể chỉ ra các thay đổi cụ thể hơn, như bỏ enum hoặc làm một parameter tùy chọn thành bắt buộc. Hai cách bổ trợ nhau: marker truyền ý định chuyển đổi; diff mô tả chính xác contract đã đổi. Cả hai vẫn cần migration path và thông báo cho consumer.

Các mốc hỗ trợ trong sách là ví dụ policy, không phải khuyến nghị mặc định: Salesforce khi đó cam kết hỗ trợ mỗi API version tối thiểu ba năm và báo trước ít nhất một năm trước khi ngừng. Bản nháp GraphQL năm 2016 nêu rõ field deprecated vẫn truy vấn được cho client hiện dùng, trong khi tài liệu và tooling đánh dấu để migration. Với Google+ Hangouts, thông báo ngày 10/1/2017 nêu API sẽ ngừng sau 25/4/2017, kèm danh sách ngoại lệ; developer thấy cảnh báo trong tài liệu và response. Hình 7-7 ở trang kế tiếp cho thấy banner tài liệu báo API không còn được hỗ trợ. Các ví dụ này cho thấy kế hoạch cần nói cả thời hạn, ngoại lệ và nơi consumer nhìn thấy thông báo; chúng mô tả giai đoạn lịch sử của sản phẩm.

## 22. Hai HTTP header truyền hai tín hiệu khác nhau

RFC 9745 định nghĩa response header <code>Deprecation</code> để báo resource đang hoặc sẽ bị deprecate; có thể dùng <code>Link</code> với relation <code>deprecation</code> để trỏ đến policy hoặc migration documentation. Bản thân deprecation không thay đổi cách resource hoạt động.

RFC 8594 định nghĩa <code>Sunset</code> để thông báo resource dự kiến sẽ không còn phản hồi vào một thời điểm trong tương lai. Sunset không chỉ nói “đây không còn là lựa chọn được khuyên dùng”, và thời điểm này là tín hiệu dự kiến chứ không phải bảo đảm tuyệt đối resource chắc chắn hoạt động đến đúng giây đó. RFC 9745 cho phép đi cùng <code>Deprecation</code> và yêu cầu ngày Sunset không sớm hơn ngày deprecation.

Ví dụ minh họa:

~~~http
Deprecation: @1793491200
Sunset: Wed, 31 Mar 2027 00:00:00 GMT
Link: <https://api.example.com/migrations/transfers-v1>; rel="deprecation"
~~~

Dãy số trong <code>Deprecation</code> là Structured Field date; <code>Sunset</code> dùng HTTP-date. Client cần hiểu đúng hai format nếu muốn xử lý tự động. Header giúp phát hiện policy khi đang gọi resource, nhưng thay thế không rõ ràng, timeline và hướng dẫn vẫn cần ở tài liệu có thể đọc.

Mẫu deprecation khi chạy trong sách là gửi <code>Sunset</code> trên mọi response của API version sắp ngừng. Tín hiệu này chỉ hữu ích nếu consumer, gateway hoặc SDK kiểm tra nó; SDK của provider có thể ghi warning, nhưng header không thể tự khiến client migration. Vẫn cần kế hoạch ngừng hỗ trợ và hướng dẫn chuyển đổi được công bố rõ.

## 23. Theo một lần thêm trạng thái mới từ đầu đến cuối

Quay lại giao dịch <code>tr-208</code>. Client cũ chỉ nhận ba trạng thái <code>scheduled</code>, <code>executed</code>, <code>failed</code>. Server mới muốn trả thêm <code>reconciling</code> khi cổng thanh toán đã nhận yêu cầu nhưng chưa xác nhận kết quả.

| Mốc | Thay đổi | Kết quả với client cũ |
| --- | --- | --- |
| Trước rollout | Server chỉ trả ba giá trị cũ | Switch của client luôn có nhánh phù hợp |
| Bản server A | Server thêm khả năng lưu/đọc trạng thái mới nhưng chưa trả nó cho v1 | Client cũ chưa nhìn thấy thay đổi |
| Bản client mới | UI thêm nhãn “Đang đối soát”; unknown-value fallback không kết luận thành công/thất bại | Client mới có thể hiểu trạng thái khi nhận được |
| Bật tính năng | Chỉ response contract đã cho phép client mới nhìn thấy <code>reconciling</code>; client cũ tiếp tục ở contract cũ hoặc có fallback an toàn | Tránh gửi output mới tới consumer chưa sẵn sàng |
| Kết thúc transition | Nếu v1 không thể biểu đạt trạng thái an toàn, thông báo version mới, migration và thời điểm retire | Chỉ bỏ v1 sau khi policy và hỗ trợ cho phép |

Trong thực tế, mobile client cũ có thể còn được dùng lâu. Vì vậy, có thể phải giữ endpoint v1 để nó tiếp tục nhận một representation an toàn, hoặc định nghĩa cách v1 biểu diễn trạng thái chưa biết. Không được biến <code>reconciling</code> thành <code>failed</code> chỉ để vừa enum cũ: người dùng có thể tạo giao dịch trùng. Nếu server chưa thể duy trì mapping an toàn, đó là lý do để version/transition rõ, không phải sửa nghĩa âm thầm.

## 24. Nếu thay đổi chỉ nằm ở input thì sao?

Giả sử server mới **chấp nhận** thêm request status <code>reconciling</code>, nhưng chưa hề trả status đó trong response. Client cũ vẫn gửi <code>scheduled</code>, <code>executed</code> hoặc <code>failed</code>; các request ấy có thể tiếp tục chạy như trước. Thay đổi input mở rộng này thường không làm client cũ lỗi.

Nhưng client mới bắt đầu gửi <code>reconciling</code> trong lúc còn một server instance cũ phía sau load balancer thì request vẫn có thể lỗi. Vì vậy, rollout an toàn thường triển khai server hỗ trợ cả cũ lẫn mới trước, xác nhận mọi instance đã sẵn sàng, rồi mới bật client phát input mới. Sau đó mới cân nhắc ngừng chấp nhận giá trị cũ—nếu contract/policy cho phép và consumer đã chuyển.

Điều kiện đổi ở đây là hướng dữ liệu: server mới nhận thêm input chưa buộc client cũ gửi nó, trong khi server mới tự phát output mới thì client cũ phải xử lý. Phân tích theo direction giúp tránh kết luận chung chung “enum additive là an toàn”.

## 25. Tự kiểm tra bằng một câu hỏi mới

Một API cũ luôn trả <code>{"id":"u-482","name":"An"}</code>. Ta định thêm field <code>"timezone":"Asia/Ho_Chi_Minh"</code>. Có thể kết luận thay đổi này không phá client chỉ vì field mới là optional không?

**Lời giải:** Chưa đủ dữ kiện. Client chỉ đọc <code>id</code> và <code>name</code>, bỏ qua key lạ thì thường tiếp tục được. Client dùng schema <code>additionalProperties: false</code> hoặc decoder strict có thể từ chối response. Client đọc object rồi gửi lại như một bản thay thế có thể bỏ mất <code>timezone</code>. Client khác lại có thể dựa vào việc field luôn vắng để chọn timezone mặc định. Trước khi kết luận, cần biết parser, update semantics, cách response được dùng và policy tương thích công bố cho consumer.

Một test CI của server được cập nhật schema rồi chạy xanh sau khi thêm <code>timezone</code>. Điều đó chứng minh điều gì? **Lời giải:** Nó chứng minh response mới khớp schema mới mà nhóm vừa chấp nhận. Nó chưa chứng minh client cũ chấp nhận field này. Ta vẫn phải xem client dùng parser nào, schema consumer đóng hay mở, có ghi lại cả object không và hợp đồng đã hứa cho phép extension chưa. Test provider và kiểm tra tương thích với consumer trả lời hai câu hỏi khác nhau.

## 26. Checklist trước một lần release thay đổi API

- Ta đang thay input, output, path, status, operation, flow, quyền hay timing?
- Client cũ, server cũ và data cũ có thể cùng tồn tại bao lâu?
- Thay đổi có đổi meaning, presence, default, order hoặc error behavior không?
- Enum mới được client gửi vào hay server trả ra? Node cũ có thể gặp nó không?
- Client parse field lạ thế nào; nếu ghi lại object, có giữ field chưa biết không?
- Có schema/API diff, test hành vi, traffic evidence và consumer contact đủ tin cậy không?
- Request schema, API metadata, tài liệu sinh ra và middleware kiểm tra có được cập nhật cùng một thay đổi không?
- Các operation liên quan có dùng mô hình tài nguyên mà client dễ dự đoán không; khác biệt đã được giải thích chưa?
- Response schema, tài liệu sinh ra và validator trong CI có cùng dialect schema và policy tương thích không?
- Migration có thể chạy lại/rollback không, và dual-write/backfill có rủi ro lệch hay tải không?
- API version là gì, được chọn ở đâu, version cũ được hỗ trợ bao lâu?
- Consumer đã có replacement, migration guide, deprecation notice và mốc sunset rõ chưa?
- Thay đổi được báo qua đúng kênh chưa; có cần liên hệ từng consumer, thông báo ngay trong response hay nối thông báo vào release pipeline không?
- Một breaking change có lợi ích xứng đáng với chi phí chuyển đổi không?

## 27. Để changelog nằm cạnh contract mà consumer đọc

Figure 15.13 dùng phần `info.description` của OpenAPI làm changelog chung và phần `description` của operation để ghi thay đổi gắn với endpoint cụ thể. Các description hỗ trợ Markdown, nên có thể viết version, phần thêm mới, phần bị deprecate và operation thay thế ngay cạnh contract mà consumer đang xem. Ví dụ của sách đánh dấu `GET /current-year-dashboard` là deprecated và hướng người đọc sang `GET /dashboard`.

OpenAPI UI cũng có thể nhóm operation theo tag. Gắn tag `All` cho mọi operation và tag như `Modified by v1.2` cho operation vừa thay đổi giúp consumer lọc nhanh phạm vi release. Tag chỉ là thông tin điều hướng; nó không sửa runtime và không chứng minh client đã migration.

Diff tool có thể liệt kê các sửa đổi biểu diễn trong OpenAPI, rồi hỗ trợ soạn phần changelog. Nhưng nó không thấy mọi hành vi đã đổi: cách xử lý một request hợp lệ, thứ tự bước trong workflow, nội dung lỗi hoặc cách gateway xử lý đều có thể khác dù schema y nguyên. Hãy bổ sung các thay đổi hành vi bằng tay và giữ chúng trong cùng release record, thay vì tin rằng tài liệu sinh tự động đã kể đủ câu chuyện.

## 28. Tự giải bài tập thay đổi contract

Các bài dưới đây chuyển câu hỏi cuối Chương 15 thành cách phân tích từng bước và đối chiếu với Appendix 18. Phần giải thích mở rộng về compatibility là diễn giải kỹ thuật cho người học, không chép nguyên văn đáp án.

### Bài 15.1: version trong OpenAPI có cùng nghĩa không?

Ví dụ của sách khai báo `GET /v1/courses` để tìm khóa học và thêm `POST /v2/courses` để tạo khóa học. Nếu hai operation cùng thuộc một API contract, consumer phải biết liệu họ được phép gọi chúng trong cùng luồng hay không; dùng hai prefix có thể vô tình tạo một API nửa v1, nửa v2. Hãy tổ chức mọi operation theo ranh giới version đã công bố, hoặc giải thích rõ vì sao hai API riêng có vòng đời độc lập.

`info.version: athena-build.20250117.1830` trông giống nhãn build của implementation. Nếu nó đổi ở mỗi lần deploy nhưng tài liệu và contract không đổi, nó không giúp consumer biết API đã thay đổi điều gì. Tách build/release metadata khỏi version của tài liệu lẫn contract; `openapi: "3.1.0"` lại là version của đặc tả OpenAPI. OpenAPI Specification 3.2.1 nói `info.version` không phải API version, nên Figure 15.11 của sách cần được hiểu là ví dụ/convention của tác giả, không phải ý nghĩa chuẩn của trường trong đặc tả hiện hành.

### Bài 15.2: request body của workout

Trong schema mới, `duration` đổi từ số phút kiểu integer sang chuỗi ISO 8601; client cũ gửi số và cần sửa. Mỗi activity cũng đổi `duration` từ number sang chuỗi và `repetitions` thành bắt buộc, nên client cũ thiếu trường này có thể bị từ chối. Giới hạn mới `maxItems: 20` thu hẹp tập request hợp lệ: client gửi hơn 20 hoạt động trước đây nay hỏng. Thêm `insane` vào enum mở rộng lựa chọn server chấp nhận, nhưng code client có kiểm tra cứng enum vẫn có thể cần cập nhật nếu giá trị đó xuất hiện trong response hoặc bị phản chiếu lại.

Ngược lại, bỏ `difficulty` khỏi danh sách bắt buộc làm server chấp nhận thêm request thiếu trường; đây thường là nới rộng input. Điều đó không giúp client mới gửi request thiếu `difficulty` tới server cũ còn yêu cầu trường này. Khi rollout hai phía khác lịch, cần giữ tương thích theo chiều writer/reader thực tế hoặc dùng version/transition riêng.

Đáp án Appendix 18 còn chỉ ra một thay đổi riêng: đổi tên `activities[].dur` thành `duration` làm request cũ gửi sai property; đổi kiểu của property đó là một breaking change khác. Bỏ `difficulty` khỏi `required` chỉ mở rộng những request server chấp nhận. Thêm `insane` vào enum mở rộng tập giá trị theo schema, nhưng client dùng enum đóng vẫn phải xử lý giá trị chưa biết. Thêm `maxItems: 20` lại thu hẹp request hợp lệ. Đổi thứ tự property trong object JSON không tự đổi ý nghĩa, nhưng đừng nhầm điều đó với đổi tên hoặc đổi kiểu field.

### Bài 15.3: response của hệ thống giám sát máy

Đổi tên `machineIdentifier` thành `machineId`, chuyển `conditionComment` và `conditionStatus` vào object `condition`, đổi `date` từ integer sang `date-time` string, và đổi pattern của `id` đều có thể phá client đang đọc schema cũ. Đổi `temperature` từ Celsius sang Fahrenheit còn nguy hiểm hơn một đổi tên: field và kiểu vẫn có thể hợp lệ nhưng ý nghĩa số đo đổi, khiến client tính sai mà không báo lỗi.

Thêm `pressure` dạng tùy chọn thường tương thích nếu consumer bỏ qua field lạ, nhưng không tương thích với parser đóng từ chối field chưa biết. Hãy định nghĩa rõ chính sách unknown fields. Một phương án an toàn hơn có thể thêm field mới `temperatureFahrenheit` trong giai đoạn chuyển đổi, giữ field cũ và đơn vị cũ đủ lâu, rồi deprecate sau khi quan sát migration.

Ở response của bài 15.3, đổi `date` từ tùy chọn sang bắt buộc cũng có thể làm hỏng consumer cũ đang nhận response không có ngày. Thêm `maintenance` vào enum `status` có thể tương thích nếu consumer chỉ hiển thị giá trị, nhưng phá client có nhánh xử lý đóng. Do đó, “thêm field” hay “thêm enum value” không tự bảo đảm backward compatibility; cần biết cách consumer parse và dùng dữ liệu.

### Bài 15.4: phân trang danh sách event

Nếu `GET /events` trước đây trả toàn bộ dữ liệu nhưng nay mặc định chỉ trả 50 event, client cũ không gửi `page` vẫn âm thầm chỉ nhận một phần. Thêm parameter `page` tùy chọn không cứu được client đó vì behavior mặc định đã đổi. Có thể giữ nguyên kết quả cũ khi chưa yêu cầu phân trang, cho consumer opt in rõ ràng, hoặc tạo contract/version mới. Khi bật phân trang, định nghĩa thứ tự ổn định, cursor/điểm tiếp tục và cách biết đã hết dữ liệu; nếu không, event thêm trong lúc đọc có thể gây trùng hoặc bỏ sót.

### Bài 15.5: endpoint tải file tổng quát

`POST /files` với `application/octet-stream` có thể là lựa chọn hợp lý nếu operation chỉ nhận byte của file và metadata nằm ở nơi khác. Trước khi gọi thiết kế đó là lỗi, cần hỏi contract đã mô tả tên file, media type, kích thước tối đa, quyền truy cập, checksum, trạng thái xử lý và cách tải/xóa file chưa. Nếu các metadata ấy quan trọng nhưng không thể truyền hoặc đọc lại, interface đang thiếu thông tin cần cho consumer.

Response JSON chứa một integer có thể hợp lệ nếu đó đúng kiểu ID được trả về, nhưng scalar khó mở rộng hơn object có tên field như `id`, `contentType` hoặc `downloadUrl`. Đổi scalar thành object sau này có thể phá client. Hãy chọn ngay response shape đủ mở rộng cho metadata tương lai; nếu thiết kế hiện tại đã công bố, hãy thêm representation/operation tương thích thay vì đổi kiểu ngầm.

Đáp án Exercise 15.5 trong Appendix 18 dùng response object có property `id` thay cho scalar `12345`, để sau này có thể thêm metadata mà không đổi type của representation. Nếu thao tác tạo file, hãy cân nhắc `201 Created` cùng `Location` trỏ tới resource vừa tạo. `Location` bổ sung đường dẫn tới resource; nó không thay thế metadata về tên, media type, kích thước hay cách lấy file.

## Nguồn đọc và giới hạn

- *Designing Data-Intensive Applications*, 2nd ed., Chapter 5, “Encoding and Evolution”: schema evolution, forward/backward compatibility, coexistence giữa code/data cũ mới, field preservation, REST/RPC dataflow.
- *Designing Web APIs*, Chapter 4, “Design Best Practices,” PDF pp.70–73, và Chapter 7, “Managing Change”: API extensibility, feedback trước khi phát hành rộng, trade-off khi version sớm, translation layer, compatibility, deprecation và quản lý thay đổi theo consumer. Các câu chuyện Slack và Twitch ở Chapter 4 là ví dụ tại thời điểm sách xuất bản, không phải policy áp dụng cho mọi API.
- *Designing Web APIs*, Chapter 6, PDF pp.104–109: theo dõi cách consumer thực sự dùng API, trao đổi và thử pattern mới với một nhóm nhỏ; Slack `rtm.connect` và Conversations API minh họa việc thêm operation hẹp hoặc thống nhất các danh sách liên quan. Chi tiết sản phẩm và số lần gọi là ví dụ theo ấn bản, không phải trạng thái hay benchmark hiện hành.
- *Designing Web APIs*, Chapter 6, physical PDF p.111: the four-point API-evolution checklist—avoid surprising breaks, inspect usage, speak with developers/partners, and pilot a pattern with a small group. This block does not claim material from p.119 onward.
- *Designing Web APIs*, Chapter 7, physical PDF pp.131–138: consistency across similar operations, Slack’s different channel identifiers, repository-fetch response drift as usage grows, pre-merge CI and review, and reusable response schemas. Its JSON Schema example uses Draft 4.
- *Designing Web APIs*, Chapter 7, physical PDF pp.139–146: response-schema tests, request description and validation, Slack API metadata and field-presence compatibility, limits of usage data, targeted communication, response-change metadata, additive-change trade-offs, and deprecation incentives.
- *Designing Web APIs*, Chapter 7, physical PDF pp.147–154: compatible and breaking-change boundaries; additive opt-in; URI, header, media-type, and query version selection; version-specific functions/controllers and translation layers; SemVer policy examples; Stripe’s source-era account/request pinning and generated version changelog; and historical Salesforce, GraphQL, and Google+ Hangouts deprecation notices. P.155 begins process management and is only the boundary to R0155.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.399–406 (printed pp.361–368): modifications as a full design cycle; initial extensibility; parallel API versions versus a compatible field addition; version policy and a complete modification inventory; and the different compatibility rules for success/error output and request input, including bodies, headers, paths, and query parameters. PDF p.407 begins the next source block.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.407–414 (printed pp.369–376): Figure 15.7’s schema-change examples and numeric discrepancy; path, method, status, pagination, workflow, invisible-contract, and security changes; OpenAPI-diff automation and its limits; the separation between API contract and implementation versions; SemVer versus date-based versions; and the locations where a consumer can select an API version. PDF p.415 begins R0415.
- *Designing Web APIs*, Chapter 7, physical PDF pp.155–156: Figure 7-7’s historical Hangouts warning banner; documentation, deployment, security-update, staffing, and developer-support costs of multiple versions; when delaying versioning may be reasonable; and the chapter’s closing balance between backward compatibility and change velocity. P.157 begins Chapter 8 and is outside Chapter 7.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, đặc biệt Recipe 6.8 “Ignoring Unknown Data Fields,” physical PDF pp.304–308 (R0301) và Recipe 6.10 “Modifying Data Models in Production,” pp.315–320 (R0309–R0317). Recipe 6.10 bàn về data-store evolution; tác giả không khuyến nghị đưa thẳng mô hình internal này ra API.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chương 3, Recipe 3.11 “Designing for Modifiable Interfaces,” physical PDF pp.119–122: URL, method, input là một phần interface; field tùy chọn có mặc định, action mới cho input bắt buộc, giữ hai action để consumer chuyển đổi, kiểm tra client cũ và không giả định tài liệu sẽ tiếp cận mọi người dùng.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.415–422 (printed pp.377–384): trade-off khi chọn vị trí truyền version và policy toàn tổ chức; tránh version riêng từng resource/operation; nhóm consumer, tín hiệu cập nhật mobile và giới hạn của usage data; ràng buộc triển khai/adapters khi giữ nhiều version; chi phí và lợi ích của breaking change; nguyên tắc REST extensible và các pattern representation; tín hiệu runtime <code>Sunset</code>; cùng hướng dẫn <code>info.version</code> của OpenAPI. PDF p.423 tiếp tục phần OpenAPI và là ranh giới của R0423.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.423–430 (printed pp.385–392): phân biệt contract version với OpenAPI document version; OpenAPI `deprecated` marker, consumer docs và diff; changelog Markdown cùng tags cho operation đã sửa; giới hạn của changelog sinh tự động; summary chương và bài tập 15.1–15.5 về version, request/response schema, phân trang và API tải file. PDF p.431 là ranh giới sang phần tiếp theo.
- *The Design of Web APIs*, 2nd ed., Chapter 15, “Modifying an API”: breaking changes theo hướng input/output/operation, API versioning, extensibility, deprecation và OpenAPI description.
- [W3C TAG, Extending and Versioning Languages Part 1](https://www.w3.org/2001/tag/doc/versioning-20060710.html): editorial draft on Must Ignore and Must Understand; explanatory background, not a universal JSON API requirement.
- [OData Version 4.02, Part 1: Protocol, Committee Specification 01](https://docs.oasis-open.org/odata/odata/v4.02/cs01/part1-protocol/odata-v4.02-cs01-part1-protocol.html), §11.4.1.4: as of this review, an OASIS draft says clients must handle unadvertised properties and notes that PATCH avoids losing omitted properties.
- [Go encoding/json/v2 package documentation](https://pkg.go.dev/encoding/json/v2): default behavior for unknown object names; see [RawMessage](https://pkg.go.dev/encoding/json#RawMessage) for holding raw JSON values.
- [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), [JSON Schema specification](https://json-schema.org/specification) (currently 2020-12; Core §10.3.2.3 and [Understanding JSON Schema: Additional Properties](https://json-schema.org/understanding-json-schema/reference/object#additional-properties) describe validation of keys not matched by `properties` or `patternProperties`), [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [RFC 9745](https://www.rfc-editor.org/rfc/rfc9745.html), [RFC 8594](https://www.rfc-editor.org/rfc/rfc8594.html), [Go 1.27 language specification](https://go.dev/ref/spec#Switch_statements) và [Go encoding/json package documentation, version 1.27.3](https://pkg.go.dev/encoding/json@go1.27.3). [Apache Avro specification](https://avro.apache.org/docs/current/specification/).

Các ví dụ trong bài là mô hình giải thích, chưa chạy như một service. Lịch hỗ trợ, version identifier, parser behavior và khả năng của consumer phụ thuộc vào contract mà mỗi API công bố; không có một quy tắc additive/versioning áp dụng an toàn cho mọi client.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.548–551 (printed pp.510–513), Exercises 15.1–15.5: phân biệt OpenAPI/document/API version; phân loại thay đổi request/response; đổi behavior pagination; và giữ response file có chỗ mở rộng.

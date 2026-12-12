---
title: "Decode request, validation và mapping lỗi trong Go"
category: "Go"
tags: ["golang", "net-http", "json", "validation", "api-errors"]
description: "Theo JSON từ body có giới hạn đến use case; phân biệt lỗi biểu diễn với lỗi nghiệp vụ và ánh xạ chúng thành response an toàn."
updated: 2026-11-01
translationKey: "go/http-decoding-validation-and-error-mapping"
---

Một request có thể là JSON đúng cú pháp nhưng vẫn không thể xử lý. Trường <code>quantity</code> có thể là chuỗi thay vì số; số đó có thể là 0; hoặc 3 sản phẩm được yêu cầu trong khi kho chỉ còn 2. Ba tình huống cần ba cách suy luận khác nhau. Nếu gộp chúng thành một câu trả lời “JSON lỗi”, ta sẽ khó chỉ cho client cách sửa và dễ đặt quy tắc nghiệp vụ sai chỗ.

Bài này theo một <code>POST /orders</code> từ header đến body, DTO, use case và response. Ta sẽ giới hạn dữ liệu trước khi decode, phân biệt lỗi media type, cú pháp, hình dạng và nghiệp vụ, rồi xem vì sao worker phải tự bảo vệ quy tắc mà handler đã kiểm tra.

Bài nối tiếp [mô hình dữ liệu và hành vi JSON trong Go](/vi/notes/go/api-data-models-json-and-schemas/), [giới hạn đầu vào API](/vi/notes/go/api-validation-security-and-resource-budgets/), [HTTP server và middleware](/vi/notes/go/http-server-routing-and-middleware/) và [cách biểu diễn lỗi API](/vi/notes/go/api-errors-and-problem-details/). W071 giữ phần giải thích đầy đủ về JSON; ở đây ta dùng nó trong luồng nhận request.

## 1. JSON hợp lệ vẫn có thể thất bại ở các bước khác

Giả sử client gửi:

~~~http
POST /orders HTTP/1.1
Content-Type: application/json

{"sku":"SKU-41","quantity":3}
~~~

Body là một JSON object. Nhưng để tạo đơn, server còn phải trả lời các câu hỏi: endpoint có nhận media type này không? Object có đúng hình dạng mà API công bố không? Quantity có phù hợp với quy tắc của đơn hàng không? Tài khoản này có được đặt sản phẩm không? Hàng còn đủ để ghi đơn không?

Các câu hỏi xuất hiện ở những thời điểm khác nhau. Bộ giải mã biết JSON có thể được đọc vào kiểu Go hay không. Nó không biết kho còn hàng hoặc tài khoản có quyền gì. Use case biết quy tắc nghiệp vụ; database hoặc cơ chế khóa/ghi có điều kiện phải bảo vệ trạng thái cạnh tranh tại thời điểm cập nhật.

## 2. Đặt từng kiểm tra ở nơi có đủ thông tin

Một luồng đầu vào có thể chia thành các ranh giới sau:

| Ranh giới | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Giao thức và biểu diễn | Server có nhận loại nội dung này không; body có đúng một JSON object theo contract không? | Content-Type, JSON sai cú pháp, field lạ, sai kiểu |
| Ngân sách tài nguyên | Request có nằm trong giới hạn server cho phép không? | Body vượt 1 MiB |
| Quy tắc đầu vào của operation | Những field bắt buộc và định dạng mà operation yêu cầu là gì? | SKU và quantity phải được gửi |
| Quy tắc nghiệp vụ và quyền | Hành động có hợp lệ với actor và trạng thái hiện tại không? | Tài khoản được mua SKU; kho còn đủ |
| Ánh xạ response | Client được phép biết kết quả nào và dưới dạng nào? | 400, 413, 415, 409/422 hoặc 500 |

Không có bước nào tự động làm thay bước kế tiếp. JSON parse thành công chưa chứng minh request hợp lệ; body nhỏ chưa chứng minh nó không tạo quá nhiều công việc; DTO không nên tự quyết định quyền hoặc cập nhật trạng thái. Bài [giới hạn và trust boundary của API](/vi/notes/go/api-validation-security-and-resource-budgets/) giải thích sâu hơn các ngân sách byte, số phần tử và downstream.

## 3. Content-Type chọn cách server diễn giải body

Nếu operation nhận JSON, server nên kiểm tra <code>Content-Type</code> trước khi decode. Một endpoint có thể yêu cầu chính xác <code>application/json</code>; endpoint khác có thể nhận một tập media type <code>+json</code> đã công bố. Đừng suy luận rằng một body trông giống JSON thì client đã gửi đúng representation mà endpoint hỗ trợ.

~~~go
mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
if err != nil || !strings.EqualFold(mediaType, "application/json") {
    // Ánh xạ theo contract, thường là 415 Unsupported Media Type.
    return
}
~~~

Ví dụ này chấp nhận media type <code>application/json</code> và không quyết định rằng mọi kiểu <code>+json</code> đều hợp lệ. Tham số như charset cũng cần được xử lý theo contract. Nếu endpoint nhận content coding như gzip, đó là một điều kiện khác với media type; nếu ứng dụng giải nén body, cần giới hạn cả bytes sau giải nén vì dữ liệu nén nhỏ có thể nở lớn.

## 4. Giới hạn số byte trước khi parse

Hãy đặt giới hạn trước khi bất kỳ decoder nào đọc body. <code>Content-Length</code> có thể giúp từ chối sớm một request đã khai báo quá lớn, nhưng không phải hàng rào duy nhất: độ dài có thể không biết trước và dữ liệu vẫn cần được giới hạn khi thực sự đọc.

~~~go
const maxCreateOrderBody = 1 << 20 // 1 MiB minh họa

r.Body = http.MaxBytesReader(w, r.Body, maxCreateOrderBody)
payload, err := io.ReadAll(r.Body)
if err != nil {
    var tooLarge *http.MaxBytesError
    if errors.As(err, &tooLarge) {
        // Body đã vượt giới hạn; không chuyển payload vào use case.
        return
    }
    // Lỗi đọc body khác cần được phân loại riêng.
    return
}
~~~

<code>MaxBytesReader</code> giới hạn bytes được đọc qua wrapper và cung cấp <code>*http.MaxBytesError</code> khi lần đọc vượt trần. Nó không giới hạn số item, độ dài từng chuỗi hoặc số lần gọi downstream; các trần đó thuộc contract và ngân sách khác. Nếu server đã giải nén body trước đoạn này, đặt giới hạn ở vị trí đọc dữ liệu sau giải nén nữa. Phần [giới hạn body và cấu trúc request](/vi/notes/go/api-validation-security-and-resource-budgets/#gi%E1%BB%9Bi-h%E1%BA%A1n-body-tr%C6%B0%E1%BB%9Bc-khi-gi%E1%BA%A3i-m%C3%A3-json) có ví dụ sâu hơn.

## 5. Parse được JSON chưa có nghĩa là nhận được một request

Một body có thể sai cú pháp: dấu ngoặc chưa đóng, dấu phẩy thừa hoặc ký tự rác ở cuối. Nó cũng có thể là JSON hợp lệ nhưng không đúng cấu trúc: một array trong khi operation chờ object, hoặc <code>quantity</code> là chuỗi trong khi kiểu request đòi số nguyên.

Một lần gọi <code>Decoder.Decode</code> không nên bị hiểu nhầm là đã chứng minh toàn bộ stream chỉ có một JSON value. Decoder stream có thể trả về value đầu tiên rồi để phần tiếp theo chưa đọc. Nếu dùng decoder streaming, hãy thử đọc value kế tiếp và yêu cầu kết quả cuối là <code>io.EOF</code>, cho phép khoảng trắng cuối. Nếu body được giới hạn và đọc vào bytes trước, <code>jsonv2.Unmarshal</code> nhận một JSON value hoàn chỉnh và báo lỗi khi phần dư không phải khoảng trắng hợp lệ.

Endpoint cũng nên quy định top-level shape. Trong ví dụ tạo đơn, chỉ object là hợp lệ; body rỗng hoặc top-level <code>null</code> không phải “đơn hàng trống” trừ khi contract nói như vậy.

## 6. Giải mã vào request type riêng

Kiểu nhận JSON chỉ giữ dữ liệu mà operation cần. Nó không mở kết nối, không tìm sản phẩm và không quyết định có thể đặt hàng hay không.

~~~go
type createOrderBody struct {
    SKU      *string `json:"sku"`
    Quantity *int64  `json:"quantity"`
}
~~~

Pointer ở đây giúp nhận ra field bắt buộc chưa tạo được giá trị sau khi decode, kể cả số 0 hợp lệ về cú pháp. Field absent và field có JSON <code>null</code> đều có thể trở thành nil; với operation tạo đơn, ta chọn từ chối cả hai. Nếu operation cần phân biệt absent, null và value, một pointer thường chưa đủ. Dùng kiểu presence tường minh theo bài [JSON và absent/null/zero](/vi/notes/go/api-data-models-json-and-schemas/#ba-tr%E1%BA%A1ng-th%C3%A1i-d%E1%BB%85-nh%E1%BA%A7m-absent-null-v%C3%A0-zero).

## 7. Chính sách field lạ ảnh hưởng cả an toàn lẫn tương thích

Nếu client gửi <code>{"quanity":3}</code>, nó có thể muốn gửi <code>quantity</code> nhưng gõ sai tên. Decoder bỏ qua field lạ có thể tạo request với quantity vắng mặt; decoder strict bắt lỗi gần nơi dữ liệu đi vào. Tuy nhiên, server strict cũng có thể từ chối client mới gửi field mà server cũ chưa biết. Đây là lựa chọn tương thích của API, không chỉ là một cờ parser.

Go 1.27 có package <code>encoding/json/v2</code>. Package v2 mặc định từ chối tên field lặp và UTF-8 không hợp lệ, nhưng vẫn bỏ qua member lạ nếu chưa bật <code>RejectUnknownMembers</code>. API v1 <code>encoding/json</code> tiếp tục được hỗ trợ với hành vi tương thích v1; với v1, <code>Decoder.DisallowUnknownFields</code> bật từ chối field không khớp struct. Đừng suy ra “v2 luôn strict” từ việc nó có một số mặc định chặt hơn. Chi tiết về embedding, number, null và wire contract nằm ở [bài JSON](/vi/notes/go/api-data-models-json-and-schemas/).

## 8. Decode body giới hạn với Go 1.27+

Đoạn dưới đây đặt trần trước khi đọc, kiểm tra Content-Type, dùng kiểu request riêng và yêu cầu decoder v2 từ chối field lạ. Các lỗi sentinel và import được rút gọn để làm rõ đường đi:

~~~go
type createOrderBody struct {
    SKU      *string `json:"sku"`
    Quantity *int64  `json:"quantity"`
}

func decodeCreateOrder(w http.ResponseWriter, r *http.Request) (*createOrderBody, error) {
    mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
    if err != nil || !strings.EqualFold(mediaType, "application/json") {
        return nil, errUnsupportedMediaType
    }

    r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
    payload, err := io.ReadAll(r.Body)
    if err != nil {
        return nil, err
    }

    var body *createOrderBody
    if err := jsonv2.Unmarshal(payload, &body, jsonv2.RejectUnknownMembers(true)); err != nil {
        return nil, err
    }
    if body == nil || body.SKU == nil || body.Quantity == nil {
        return nil, errRequiredField
    }
    return body, nil
}
~~~

Việc decode chỉ xây representation đầu vào. Một body <code>{"sku":"SKU-41","quantity":0}</code> có thể vượt qua bước parse và kiểm tra field hiện diện, nhưng vẫn bị use case từ chối vì quantity không phù hợp với hợp đồng đặt hàng. Nếu dự án dùng Go trước 1.27, có thể áp dụng cùng thứ tự với <code>encoding/json.Decoder</code>, bật <code>DisallowUnknownFields</code>, và tự kiểm tra đã đọc hết một JSON value. Hãy đọc khác biệt API v1/v2 trước khi đổi semantics của hệ thống đang chạy.

## 9. Tách lỗi đọc body khỏi lỗi decode

Body có thể không đọc hết vì đã vượt giới hạn, client đóng kết nối, hoặc một lỗi I/O khác. JSON parser có thể từ chối cú pháp hoặc giá trị không thể đưa vào kiểu Go. Các trường hợp này không nên bị gom thành một lỗi “invalid JSON”.

Hãy giữ nguyên loại lỗi hoặc bọc nó bằng một loại lỗi nội bộ có stage rõ: kiểm tra media type, đọc bytes, parse representation, kiểm tra field bắt buộc, rồi mới chạy use case. <code>errors.As</code> nhận diện <code>*http.MaxBytesError</code>; <code>errors.Is</code> nhận diện lỗi sentinel do adapter định nghĩa. Không so sánh chuỗi lỗi vì câu chữ có thể thay đổi theo phiên bản thư viện và không phải hợp đồng.

Nếu <code>r.Context()</code> đã bị hủy do client ngắt kết nối, thường không còn client để nhận JSON error. Ghi telemetry phù hợp rồi return. Nếu client còn kết nối và body vượt trần, có thể trả 413. Nếu lỗi là JSON không hợp lệ, map theo contract sang lỗi request. Một lỗi storage hoặc panic trong use case không được giả dạng thành lỗi JSON của client.

## 10. Field bắt buộc khác với giá trị nghiệp vụ hợp lệ

Một field cần có trong representation có thể được khai báo required trong schema và được kiểm tra sau decode. Điều đó chỉ trả lời “client có gửi giá trị có thể đọc vào kiểu này không?”. Nó chưa trả lời giá trị có phù hợp để đặt đơn trong trạng thái hiện tại không.

Trong ví dụ, SKU có thể là chuỗi hợp lệ nhưng không tồn tại. Quantity có thể là số nguyên nhưng bằng 0, vượt giới hạn đơn hàng, hoặc vượt lượng hàng còn lại. Nếu mọi điều kiện nghiệp vụ bị đặt thành một chuỗi kiểm tra trong handler, một worker hoặc lệnh quản trị có thể bỏ qua chúng khi gọi service trực tiếp. Handler kiểm tra representation; use case bảo vệ hành động.

## 11. Use case quyết định quy tắc và bảo vệ transition

Handler chuyển dữ liệu đã decode thành input plain-data rồi gọi use case. DTO chỉ giữ các trường và tags; các rule như “tài khoản có thể mua SKU này không?”, “đơn được tạo từ trạng thái nào?” và “còn đủ hàng không?” thuộc service/use case hoặc ranh giới persistence cần thiết.

Việc kiểm tra tồn kho rồi mới ghi đơn cũng không được tách thành hai thao tác không bảo vệ nhau nếu có request đồng thời. Hai request có thể cùng đọc thấy còn 2 sản phẩm rồi cùng tạo đơn 2 sản phẩm. Use case cần một thao tác nguyên tử phù hợp—chẳng hạn conditional update, khóa/transaction, hoặc cơ chế reservation—để kiểm tra và thay đổi trạng thái như một quyết định nhất quán. Chi tiết storage nằm ở bài transaction, nhưng handler không thể giải quyết race bằng cách parse kỹ hơn.

## 12. Representation validation không phải transaction

Một số lỗi đầu vào có thể được phát hiện trước use case: JSON hỏng, field không biết, field bắt buộc vắng mặt, số không thể biểu diễn bằng int64, hoặc chuỗi vượt giới hạn của API. Những kiểm tra đó giúp đưa lỗi gần biên dữ liệu và tránh gọi service khi request không thể hiểu.

Kiểm tra trạng thái hiện tại lại có thể thay đổi ngay sau khi kiểm tra. Giá sản phẩm, quyền sở hữu, hạn mức và tồn kho cần được xác nhận tại nơi hành động được áp dụng. Nếu use case trả <code>ErrInsufficientInventory</code>, lỗi đó đến từ trạng thái domain/persistence, không phải decoder. Cùng một lệnh được gọi qua HTTP hoặc worker phải đi qua cùng policy.

## 13. Ánh xạ lỗi theo loại, không theo câu chữ

Adapter cần biến lỗi nội bộ thành response công khai. Một bảng quyết định giúp giữ ranh giới rõ:

| Điều kiện | Tầng phát hiện | Cách ánh xạ ví dụ |
| --- | --- | --- |
| Content-Type không được operation nhận | HTTP adapter | 415 |
| Body vượt giới hạn bytes | Reader/decoder boundary | 413 |
| JSON hỏng, sai kiểu hoặc top-level sai | Representation decoder | 400 |
| Field bắt buộc thiếu hoặc field lạ theo strict policy | Contract adapter | 400 theo lựa chọn của ví dụ |
| Input đúng representation nhưng quantity vi phạm rule | Use case/domain | 422 theo contract |
| Tồn kho đổi và không còn đủ khi ghi | Use case/transaction | 409 theo contract |
| Lỗi nội bộ bất ngờ | Service boundary | 500, không lộ chi tiết |

RFC 9110 mô tả 413 cho nội dung quá lớn, 415 cho representation không được hỗ trợ và 422 cho nội dung có cú pháp đúng nhưng chỉ thị không xử lý được. RFC không ép mọi API ánh xạ mọi loại lỗi nghiệp vụ theo cùng một bảng. Hãy công bố chính sách nhất quán; 400 cho field sai hoặc 422 cho rule không thỏa đều cần được hiểu trong contract riêng của API.

## 14. Status code không thay quy tắc lỗi của API

Một handler có thể dùng <code>errors.Is</code> hoặc <code>errors.As</code> để phân biệt domain error đã biết rồi tạo mã lỗi công khai. Không nên dựa vào so sánh text như <code>err.Error() == "not enough stock"</code>; nội dung này không ổn định và có thể chứa chi tiết nội bộ.

Một mã lỗi như <code>insufficient_inventory</code> giúp client biết có thể giảm quantity hay chọn sản phẩm khác. Một mã <code>invalid_json</code> nói rằng representation không đọc được. HTTP status giúp phân loại ở tầng giao thức; response body giải thích contract-level code và trường cần sửa. Dùng một định dạng lỗi chung của dự án như [Problem Details](/vi/notes/go/api-errors-and-problem-details/) thay vì để mỗi handler tự tạo envelope khác nhau.

## 15. Giữ lỗi công khai hữu ích mà không phơi chi tiết

Client cần biết request nào cần sửa và có thể thử lại hay không. Nó không cần stack trace, SQL, tên bảng, token, hay raw body đã gửi. Hãy log lỗi nội bộ với request ID và loại stage phù hợp; chỉ đưa mã lỗi, status, field/path an toàn và hướng dẫn công khai vào Problem Details.

Đừng tự nhét toàn bộ decoder error vào response. Một parser có thể nêu vị trí, tên field hoặc một phần dữ liệu; việc echo nguyên thông báo vừa ràng buộc client vào câu chữ thư viện, vừa có nguy cơ lộ dữ liệu. Nếu cần vị trí lỗi, ánh xạ nó thành pointer hoặc tên field theo contract và giới hạn giá trị hiển thị.

## 16. Ví dụ chính: một order qua decoder và use case

Input:

~~~json
{"sku":"SKU-41","quantity":3}
~~~

Giả định: endpoint nhận tối đa 1 MiB JSON; account acc-7 đã được xác thực; SKU-41 tồn tại và đang được bán; kho hiện có 2 sản phẩm; use case ghi đơn và trừ kho bằng một thao tác nhất quán. Body có cú pháp đúng, hai field đúng kiểu và không có field lạ.

Kết quả mong đợi: decode thành công, handler tạo input cho use case, use case kiểm tra trạng thái rồi từ chối vì chỉ còn 2 sản phẩm. API không tạo order và trả mã lỗi công khai tương ứng với xung đột tồn kho.

## 17. Theo request từ header đến lỗi domain

1. Handler kiểm tra media type. <code>application/json</code> được chấp nhận; một media type khác bị từ chối trước khi parse.
2. Handler bọc body bằng <code>MaxBytesReader</code>, rồi đọc tối đa theo giới hạn.
3. Decoder v2 kiểm tra cú pháp JSON, object shape, field names và kiểu số. Body này tạo được SKU-41 và quantity 3.
4. Kiểm tra field required xác nhận cả SKU lẫn quantity đều có mặt. Nó chưa hỏi kho còn bao nhiêu.
5. Handler truyền acc-7 cùng SKU-41 và quantity 3 vào use case. Identity đến từ xác thực, không lấy từ một field client tự khai.
6. Use case kiểm tra quyền/mặt hàng và thử thay đổi trạng thái trong ranh giới phù hợp. Điều kiện tồn kho thất bại nên không tạo order.
7. Adapter ánh xạ lỗi domain thành 409 và mã <code>insufficient_inventory</code>; response không chứa câu SQL hay snapshot kho nội bộ.

Luồng này giữ cùng một nguồn quyết định cho request HTTP và các caller khác. JSON decoder không biết còn hàng; handler không thay thế transaction; response chỉ mô tả kết quả mà contract cho phép công bố.

## 18. Đổi loại lỗi thì đổi tầng phản hồi

| Thay đổi input hoặc trạng thái | Kết quả trước use case | Response theo contract ví dụ |
| --- | --- | --- |
| Thêm dấu phẩy thừa vào JSON | Parser từ chối representation | 400 |
| Đổi <code>quantity</code> từ 3 thành chuỗi <code>"three"</code> | Kiểu JSON không khớp int64 | 400 |
| Thêm field lạ <code>price</code> khi bật strict mode | Decoder từ chối tên không biết | 400 |
| Gửi body lớn hơn 1 MiB | <code>MaxBytesReader</code> báo vượt trần | 413 |
| Gửi <code>Content-Type: text/plain</code> | Adapter không nhận media type | 415 |
| Gửi quantity bằng 0 với JSON đúng | Decoder xong; use case từ chối rule quantity | 422 |
| Gửi quantity 3 trong khi kho còn 2 | Use case/transaction từ chối cập nhật | 409 |

Các status cho lỗi representation và domain là policy công khai của ví dụ, không phải kết quả tự động mà Go gán cho mọi lỗi. Điểm cần giữ là phát hiện đúng tầng và không biến lỗi nội bộ thành lỗi client.

## 19. Thay đổi số lượng tồn kho, cùng body có thể thành công

Giữ nguyên body quantity 3, nhưng đổi điều kiện tồn kho từ 2 lên 5 trước khi use case thực hiện transaction. Parse và validation representation không thay đổi. Use case giờ có thể ghi một order và trừ 3, để lại 2 sản phẩm; response thành công theo contract, chẳng hạn 201 Created và Location của order mới.

Nếu chỉ đổi handler để kiểm tra “kho còn đủ” rồi vẫn để use case ghi mà không bảo vệ trạng thái, hai request đồng thời có thể cùng qua bước kiểm tra. Thành công an toàn đến từ việc quyết định và cập nhật được bảo vệ tại ranh giới nghiệp vụ/persistence, không phải vì handler đã nhìn thấy con số 5.

## 20. Đưa lệnh sang worker không mang theo sự bảo vệ của handler

Giả sử handler decode body, thấy quantity hợp lệ, rồi đẩy một job vào queue. Worker nhận job sau vài giây. Trong khoảng đó, tồn kho hoặc quyền có thể đổi. Worker cũng có thể được gọi từ một lịch chạy, một hàng đợi cũ hoặc một lệnh sửa dữ liệu; các đường này không đi qua HTTP handler.

Vì vậy, handler nên xác minh representation và có thể từ chối sớm điều hiển nhiên để tiết kiệm tài nguyên. Worker vẫn phải gọi use case có cùng rule nghiệp vụ, và use case/persistence phải bảo vệ thao tác nhạy với trạng thái. Không sao chép rule vào ba handler và hy vọng mọi caller nhớ cập nhật chúng giống nhau.

## 21. Đọc DTO như dữ liệu, không phải một mini-service

Một kiểu request có thể có trường SKU, quantity hoặc trạng thái hiện diện. Nó không nên có phương thức tự tra database, gọi network, suy ra quyền actor hoặc tự đổi trạng thái order. Giữ DTO plain data giúp decoder có một mục tiêu rõ và không khiến lỗi parse kéo theo side effect ẩn.

Handler có thể tạo một input khác cho use case để bỏ field không thuộc nghiệp vụ, bổ sung identity đã xác thực, hoặc chuẩn hóa representation sau khi đã parse. Use case mới quyết định action có hợp lệ không. Đây là cùng nguyên tắc [model thuần dữ liệu, rule ở service/use case](/vi/notes/go/plain-models-and-service-rules/).

## 22. Dùng liên kết để giữ trách nhiệm riêng

- [Mô hình API, absent/null/zero và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/) giải thích wire model, semantics của field và hành vi JSON.
- [Validation, an toàn và ngân sách tài nguyên](/vi/notes/go/api-validation-security-and-resource-budgets/) bao quát size/count limits, chi phí downstream, dữ liệu nhạy cảm và SSRF.
- [HTTP server, routing và middleware](/vi/notes/go/http-server-routing-and-middleware/) theo request tới handler, context và timeout của connection.
- [Lỗi API và Problem Details](/vi/notes/go/api-errors-and-problem-details/) định nghĩa response lỗi công khai dùng chung.
- [Use case, repository và transaction](/vi/notes/go/service-usecases-transactions-and-repositories/) giữ quy tắc nghiệp vụ và bảo vệ thay đổi trạng thái.

Bài này chỉ nối các ranh giới đó vào một decoder và một lần gọi use case. Nó không định nghĩa lại schema tài nguyên, policy SSRF, toàn bộ Problem Details hay cách triển khai transaction.

## 23. Trả lời câu hỏi vận dụng

**Đặt rule ở handler có bảo vệ lời gọi worker không?** Không. Handler chỉ bảo vệ request đi qua handler đó. Worker nhận job trực tiếp, và trạng thái có thể đổi giữa lúc handler kiểm tra với lúc worker xử lý. Đưa quyết định nghiệp vụ vào use case mà cả HTTP handler lẫn worker cùng gọi; bảo vệ thao tác phụ thuộc trạng thái bằng transaction, conditional write hoặc cơ chế nguyên tử phù hợp. Handler vẫn kiểm tra media type, giới hạn body và hình dạng representation trước khi chấp nhận công việc.

## 24. Nguồn và phạm vi phiên bản

Chương 10 của **100 Go Mistakes** được tái sử dụng từ bốn body-read blocks đã ghi nhận trước đó. W093 dùng phần #77 về hành vi JSON làm ngữ cảnh cho biên request; bài [JSON và Schema](/vi/notes/go/api-data-models-json-and-schemas/) vẫn giữ lời giải thích đầy đủ về absent/null/zero, field lạ, number, embedding và monotonic clock. Các phần SQL, resource ownership, handler return và HTTP server tiếp tục ở các note chuyên biệt của chúng.

Đối chiếu hiện hành: [net/http Go 1.27.3: MaxBytesReader](https://pkg.go.dev/net/http@go1.27.3#MaxBytesReader), [encoding/json/v2 Go 1.27.3](https://pkg.go.dev/encoding/json/v2@go1.27.3), [Go 1.27 release notes](https://go.dev/doc/go1.27), [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) và [RFC 9457: Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html). Ví dụ dùng <code>encoding/json/v2</code> của Go 1.27+; với API v1 hoặc toolchain cũ, chính sách unknown fields và các khác biệt JSON phải được kiểm tra riêng.


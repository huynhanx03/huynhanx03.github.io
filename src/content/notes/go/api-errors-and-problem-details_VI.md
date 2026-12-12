---
title: "Thiết kế lỗi API để caller biết bước tiếp theo"
category: "Go"
tags: ["golang", "api-design", "http", "errors"]
description: "Phân biệt lỗi nội bộ với hợp đồng HTTP công khai, dùng Problem Details đúng lúc, ánh xạ lỗi an toàn và quyết định retry dựa trên điều ta biết."
updated: 2026-11-27
translationKey: "go/api-errors-and-problem-details"
---

Một request có thể thất bại vì dữ liệu không hợp lệ, người dùng không có quyền, trạng thái nghiệp vụ đã đổi, hoặc một dịch vụ phụ trợ không trả lời kịp. Nếu API chỉ nói “đã xảy ra lỗi”, caller không biết nên sửa dữ liệu, đăng nhập lại, chờ, thử lại hay liên hệ hỗ trợ. Nếu API trả nguyên văn lỗi database hoặc stack trace, nó có thể làm lộ cấu trúc nội bộ.

Thiết kế lỗi tốt giữ được cả hai phía: caller nhận hợp đồng ổn định để chọn hành động; người vận hành có dấu vết để tìm nguyên nhân; dữ liệu riêng tư không đi qua ranh giới công khai. Ta sẽ lần theo lỗi từ Go đến HTTP response và áp dụng nguyên tắc đó vào các tình huống thường gặp.

## 1. Lỗi cũng là một kết quả của operation

Hãy hình dung client gửi yêu cầu đặt trước ba sản phẩm. Có ba khả năng khác nhau:

- Request sai định dạng: client có thể sửa nó.
- Kho chỉ còn hai sản phẩm: client có thể đổi số lượng hoặc chọn sản phẩm khác.
- API không liên lạc được với dịch vụ kho: client có thể chờ, nhưng chưa chắc biết yêu cầu đã được xử lý hay chưa.

Cả ba đều là lỗi theo nghĩa operation không trả về kết quả thành công mong muốn, nhưng bước tiếp theo không giống nhau. Response cần nói rõ **loại vấn đề**, **phần caller có thể sửa**, và **mức độ chắc chắn về kết quả**. Status code cùng dữ liệu có cấu trúc giúp caller quyết định; một đoạn văn tự do thì không đủ làm giao kèo cho chương trình.

## 2. Lần theo nơi phát sinh lỗi

Request thường đi qua decode HTTP, kiểm tra quyền, use case, database hoặc dịch vụ bên ngoài, rồi quay lại handler. Mỗi ranh giới có thể phát hiện vấn đề khác nhau:

- **Định dạng request:** thiếu trường bắt buộc, cú pháp sai hoặc tham số không thể dùng cùng nhau.
- **Xác thực:** thông tin đăng nhập thiếu, sai hoặc hết hạn.
- **Phân quyền:** người gọi đã được xác thực nhưng không có quyền làm việc này.
- **Nghiệp vụ:** request hợp lệ về cú pháp nhưng xung đột với trạng thái hiện tại, chẳng hạn kho không đủ hàng.
- **Hạ tầng hoặc phụ thuộc:** database hay dịch vụ khác lỗi, quá tải hoặc không phản hồi đúng hạn.

Nhóm lỗi giúp chẩn đoán; nó không tự quyết định status code. “Lỗi database” không phải một câu trả lời HTTP duy nhất. Handler cần biết API đang đóng vai trò gì và operation đã đi đến đâu. Xác thực cũng khác phân quyền dù cả hai đều chặn request.

## 3. Giữ riêng lỗi Go và hợp đồng HTTP

Trong Go, error là giá trị nội bộ để các tầng truyền nguyên nhân và ngữ cảnh. HTTP response là hợp đồng bên ngoài mà client có thể lưu, kiểm thử và dựa vào qua nhiều phiên bản. Hai thứ có liên quan nhưng không nên dùng chung một cấu trúc.

Lỗi nội bộ có thể chứa tên adapter, câu SQL, địa chỉ dịch vụ, timeout hoặc nguyên nhân đã wrap. Thông tin đó có ích cho code và log, nhưng không mặc nhiên phù hợp để gửi cho người dùng API. Ngược lại, một loại lỗi công khai như “không đủ hàng để đặt” cần mã ổn định ngay cả khi implementation đổi từ PostgreSQL sang một dịch vụ kho riêng.

Hãy chọn lỗi công khai tại ranh giới transport: handler hoặc mapper chuyển lỗi thành HTTP biết status, headers và schema response. Service trả lỗi nghiệp vụ hay lỗi phụ thuộc theo hợp đồng nội bộ; nó không cần biết JSON Problem Details sẽ trông ra sao.

## 4. Status code có ý nghĩa khái quát

Status code mô tả tình trạng HTTP tổng quát. Body bổ sung loại lỗi ổn định và hướng dẫn cụ thể hơn.

| Tình huống | Ý nghĩa HTTP thường phù hợp |
| --- | --- |
| Thiếu hoặc sai credential | **401 Unauthorized**; response phải nêu cơ chế xác thực qua **WWW-Authenticate** |
| Đã xác thực nhưng không được phép | **403 Forbidden** |
| Không tìm thấy tài nguyên, hoặc API cố ý không tiết lộ tài nguyên có tồn tại | **404 Not Found** |
| Request xung đột với trạng thái hiện tại | **409 Conflict** |
| Cú pháp hoặc cấu trúc request sai | **400 Bad Request** |
| Nội dung đúng cú pháp nhưng không xử lý được theo ngữ nghĩa operation | **422 Unprocessable Content** |
| Không có response representation nào caller chấp nhận và server không chọn default | **406 Not Acceptable** |
| Request body dùng format mà operation không hỗ trợ | **415 Unsupported Media Type** |
| Caller gửi quá nhiều request trong một khoảng thời gian | **429 Too Many Requests**; có thể kèm **Retry-After** |
| Server gặp tình trạng không dự kiến | **500 Internal Server Error** |
| Gateway nhận phản hồi upstream không hợp lệ | **502 Bad Gateway** |
| API tạm thời quá tải hoặc bảo trì | **503 Service Unavailable** |
| Gateway/proxy không nhận phản hồi upstream đúng hạn | **504 Gateway Timeout** |

Hai cặp dễ nhầm là **401 với 403** và **503 với 504**. 401 yêu cầu caller cung cấp hoặc sửa thông tin xác thực; 403 nói caller đã được nhận diện nhưng thiếu quyền. 503 nói server này tạm thời không phục vụ được; 504 nói gateway/proxy chờ upstream quá hạn. Nếu API không đóng vai gateway, đừng gắn 504 cho mọi timeout.

Recipe 5.16 dùng `500 Internal Server Error` trong ví dụ dừng xử lý khi dependency không đáp ứng. Đó là lựa chọn của ví dụ, không phải status cho mọi outage tạm thời. Nếu service hiện không thể xử lý request vì một dependency đang unavailable, `503 Service Unavailable` thường diễn đạt đúng hơn và có thể kèm `Retry-After`; giữ `500` cho lỗi server không dự kiến.

Đây là ngữ nghĩa giao thức, không phải quy tắc bất biến cho mọi API. Dùng 404 để che sự tồn tại của tài nguyên là lựa chọn bảo mật. Dùng 409 cho hết hàng trong bài này cũng là một lựa chọn phù hợp vì yêu cầu đặt chỗ xung đột với lượng hàng hiện có, không phải chân lý áp dụng cho mọi cửa hàng.

`Accept` và `Content-Type` giúp phân biệt hai lỗi format dễ nhầm. `Accept` nói caller muốn nhận response nào; nếu không có format phù hợp và API không trả default, server có thể dùng 406. `Content-Type` mô tả body request; nếu operation không nhận media type đó, 415 phù hợp hơn. Với 415 do media type, response có thể dùng `Accept` để nêu những loại body được nhận. Nếu request dùng content coding không hỗ trợ, chẳng hạn gzip, RFC 9110 dùng `Accept-Encoding` trong response để báo coding hợp lệ.

Đặt target URI cạnh dữ liệu gây lỗi trước khi chọn 404. Với `POST /transfers`, target là operation tạo transfer; nếu `source` trong body trỏ tới account không dùng được, 400 hoặc 422 thường mô tả input tốt hơn việc nói chính `/transfers` không tồn tại. Nếu caller đang nhắm `GET /accounts/12345` và account ấy không có, 404 có thể đúng. Quyết định phụ thuộc resource được yêu cầu, ngữ nghĩa input và chính sách không tiết lộ sự tồn tại; không chỉ phụ thuộc identifier nào đó trong body không tìm thấy.

Bảng lỗi của MyFiles trong Chương 5 *Designing Web APIs* là một ví dụ gọn để bắt đầu rà error contract: <code>400</code> cho tham số thiếu/sai hoặc file quá lớn, <code>401</code> cho token không hợp lệ, <code>403</code> khi thiếu quyền, <code>404</code> nếu file không tồn tại, <code>429</code> khi gửi quá nhiều request và <code>500</code> khi server gặp lỗi. Đây là lựa chọn minh họa, không phải bộ status tự động dùng cho mọi API. Bảng chỉ viết “token không hợp lệ” cho <code>401</code>; trong HTTP, response <code>401</code> còn phải mang challenge <code>WWW-Authenticate</code>. Bài về [HTTP operation và status](/vi/notes/go/api-http-operations-and-representations/) cũng ghi rõ điểm không khớp trong ví dụ <code>200 Created</code>/<code>202 Accepted</code> của sách.

## 5. Problem Details tạo body có cấu trúc

Status code thường quá rộng để phân biệt các trường hợp mà ứng dụng cần xử lý khác nhau. RFC 9457 định nghĩa **Problem Details for HTTP APIs**, một định dạng mô tả vấn đề bằng các trường có cấu trúc. RFC này thay thế RFC 7807 mà sách REST cũ tham khảo.

Media type chuẩn là **application/problem+json**:

```json
{
  "type": "https://api.example.com/problems/inventory-unavailable",
  "title": "Không đủ hàng để đặt",
  "status": 409,
  "detail": "Hãy giảm số lượng hoặc chọn sản phẩm khác.",
  "instance": "https://api.example.com/problem-occurrences/req_7f3a",
  "code": "inventory_unavailable"
}
```

Định dạng này hữu ích khi client cần phân biệt loại lỗi ổn định, hiện hướng dẫn phù hợp hoặc nối response với một lần xảy ra cụ thể. Không cần tạo body dài nếu status đã đủ và API không có thông tin có ích để bổ sung.

## 6. Phân biệt trường ổn định và thông tin của một lần xảy ra

- **type** nhận diện loại vấn đề. URI phải ổn định; nếu bỏ qua, giá trị mặc định là **about:blank**, nghĩa là client chỉ dựa vào status. Client không nên tự động truy cập URI này; nó là identity để so khớp theo hợp đồng.
- **title** là nhãn ngắn cho loại vấn đề, thường ổn định theo type và có thể được bản địa hóa.
- **status** có thể lặp lại status HTTP trong body cho tiện xử lý. Nếu server đưa trường này vào, nó phải khớp status thực tế; status line vẫn có thẩm quyền trên đường truyền.
- **detail** giải thích lần xảy ra cụ thể bằng ngôn ngữ người đọc hiểu. RFC khuyến cáo consumer không phân tích câu chữ này để lập trình.
- **instance** nhận diện lần xảy ra cụ thể. Nó có thể nối với mã hỗ trợ hoặc trace nội bộ, nhưng không nên làm lộ danh tính hay tài nguyên nội bộ.

Nếu đổi cách viết detail mà client hỏng, có thể client đang dựa vào phần không ổn định của hợp đồng. Logic máy cần dựa vào type, mã lỗi đã định nghĩa hoặc extension có schema rõ ràng, không dựa vào câu tiếng Việt hay tiếng Anh.

Recipe 5.12 minh họa hai lần xảy ra cùng một loại lỗi: <code>type</code>, <code>title</code> và HTTP <code>status</code> giữ nguyên; <code>detail</code>, <code>instance</code> và dữ liệu mở rộng như số dư hoặc danh sách tài khoản thay đổi theo lần xảy ra. Khi dùng cùng một problem type, hãy giữ identity và ý nghĩa ổn định; status trong body phải khớp HTTP response thực tế.

## 7. Extension dành cho dữ liệu máy cần xử lý

Problem Details cho phép thêm trường mở rộng. Ví dụ validation có thể trả danh sách trường sai:

```json
{
  "type": "https://api.example.com/problems/validation",
  "title": "Request chưa hợp lệ",
  "status": 422,
  "code": "validation_failed",
  "invalidParams": [
    {
      "pointer": "/quantity",
      "code": "must_be_positive",
      "detail": "Số lượng phải lớn hơn 0."
    }
  ]
}
```

**invalidParams**, **pointer** và **code** là quy ước của API này, không phải field RFC 9457 chuẩn hóa. Schema cần nói rõ client có thể trông đợi gì, cách ghi đường dẫn, và một response có thể chứa nhiều lỗi hay không. Giao diện có thể hiển thị detail, nhưng nên dùng code và pointer để gắn lỗi vào đúng trường.

Lỗi có thể nằm ở body, query, path hoặc header; `pointer` chỉ phù hợp khi vị trí nằm trong body JSON. Extension có thể ghi vị trí, tên đầu vào và lựa chọn hợp lệ để caller sửa ngay:

~~~json
{
  "type": "https://api.example.com/problems/invalid-transfer",
  "title": "Transfer input is not valid",
  "status": 400,
  "detail": "Correct the listed inputs and submit again.",
  "errors": [
    {
      "type": "MISSING_REQUIRED_VALUE",
      "source": { "location": "body", "name": "source", "pointer": "/source" },
      "detail": "A source account is required."
    },
    {
      "type": "INVALID_VALUE",
      "source": { "location": "body", "name": "currency", "pointer": "/amount/currency" },
      "values": ["EUR", "USD"],
      "detail": "Use EUR or USD."
    }
  ]
}
~~~

`errors`, `source`, `location`, `name` và `values` ở đây là extension do API định nghĩa, không phải field tiêu chuẩn của Problem Details. Mã tổng quát như `INVALID_VALUE` có thể dùng ở nhiều operation; `values` và `detail` nói caller cần chọn gì trong trường hợp này. Với response 415, hãy dùng status đúng cho format rồi liệt kê media type được nhận; đừng trả 400 chỉ để dùng lại mẫu validation.

Client cũng phải bỏ qua extension chưa biết thay vì lỗi khi server bổ sung field. Đừng dùng extension để gửi toàn bộ object nghiệp vụ, dữ liệu debug hoặc object tùy ý từ framework.

Cookbook nhắc rằng format không định nghĩa sẵn mọi extension. Nếu bổ sung field, hãy giữ tương thích ngược và công bố cách dùng cùng ý nghĩa của field trong tài liệu dễ đọc. URI ở <code>type</code> có thể dẫn tới trang giải thích problem type và các extension của nó; nó định danh loại lỗi, không tự làm client tải tài liệu đó ở mỗi response.

Mã lỗi nên đủ cụ thể để người dùng API biết nguyên nhân, nhưng phải ổn định và có tài liệu. Ví dụ, **token_revoked** phân biệt được credential đã bị thu hồi tốt hơn **invalid_auth**; **name_too_long** nói rõ điều caller sửa được hơn **invalid_name**. Đừng mã hóa thông tin bí mật hoặc dữ liệu của một cá nhân vào mã lỗi.

Các bảng 4-1 đến 4-3 trong *Designing Web APIs* cho ví dụ gần với thực tế: `rate_limit_exceeded` đi cùng 429 và `Retry-After`, `missing_required_parameter` đi cùng 400; sách cũng minh họa 401 với `invalid_request`. Tên mã là lựa chọn của từng hợp đồng, không phải danh sách HTTP bắt buộc. Riêng ví dụ cuối cần đọc cùng ngữ nghĩa chuẩn: RFC 9110 yêu cầu 401 có `WWW-Authenticate`, còn OAuth 2.0 quy định lỗi `invalid_request` của token endpoint thường đi với 400. Vì vậy, hãy giữ status đúng nghĩa, rồi dùng mã ổn định để mô tả nguyên nhân mà client cần xử lý.

Khi schema mô tả được field bắt buộc hoặc định dạng, thư viện có thể kiểm tra request sớm và tạo phần lỗi validation nhất quán; tài liệu API cũng nên liệt kê mã lỗi cùng điều kiện phát sinh và cách khắc phục. Tự động hóa giúp giảm sai khác giữa operation, nhưng thông báo tự sinh vẫn phải được rà soát để không làm lộ chi tiết nội bộ hoặc khiến caller hiểu sai.

## 8. Tôn trọng hợp đồng media type

Sách và ví dụ cũ đôi khi khuyên mọi lỗi dùng cùng một định dạng. Tính nhất quán là tốt, nhưng không có nghĩa ép mọi response vào một schema bất kể media type đã định nghĩa gì. Nếu media type của representation có định dạng lỗi riêng, hãy tôn trọng hợp đồng đó. Khi API cần representation lỗi độc lập, **application/problem+json** là lựa chọn chuẩn hóa hữu ích.

Không trả Problem Details chỉ vì status thuộc nhóm 4xx hoặc 5xx. Có lỗi không cần body; có API dùng representation riêng; có response như 404 cần tránh xác nhận tài nguyên tồn tại. Client cần hiểu lựa chọn theo hợp đồng và server không nên trộn nhiều kiểu body khó đoán cho cùng trường hợp.

## 9. Error trong Go là hợp đồng với caller trong code

Trong package Go, caller thường nên phân biệt lỗi bằng **errors.Is** hoặc **errors.As**, không bằng cách so sánh chuỗi. Dùng sentinel cho điều kiện cố định, hoặc kiểu lỗi khi caller cần dữ liệu có cấu trúc:

```go
import "errors"

var ErrInventoryUnavailable = errors.New("inventory unavailable")

type GatewayUpstreamTimeout struct {
    Cause error
}

func (e *GatewayUpstreamTimeout) Error() string {
    return "required upstream timed out"
}

func (e *GatewayUpstreamTimeout) Unwrap() error {
    return e.Cause
}
```

Sentinel phù hợp khi caller chỉ cần nhận diện điều kiện. Kiểu lỗi hợp lý khi caller cần đọc thông tin có cấu trúc, chẳng hạn loại dependency hoặc giới hạn bị vi phạm. Không cần tạo một kiểu lỗi cho mọi câu thông báo.

Các giá trị và kiểu lỗi thuộc hợp đồng nội bộ Go, không phải response DTO. DTO giữ dữ liệu và JSON tags; quy tắc chọn status và nội dung public thuộc handler hoặc mapper transport.

## 10. Wrap có chủ ý vì nó làm lộ nguyên nhân

**fmt.Errorf** với directive **%w** giữ lỗi bên trong error chain để caller phía trên tìm thấy nó. Đây là quyết định về API nội bộ: package cho phép caller phụ thuộc vào nguyên nhân đó. Nếu nguyên nhân thuộc implementation mà ta muốn thay đổi được, wrap nó ra ngoài có thể khóa caller vào chi tiết ấy.

Ngược lại, nếu caller phải nhận diện **ErrInventoryUnavailable**, hãy wrap để thông tin còn truy cập được. Ngữ cảnh như “reserve inventory” giúp người vận hành lần theo đường đi, nhưng caller không nên phân tích câu đó. Error message phục vụ đọc; nó không phải giao thức giữa package.

Khi sang HTTP, đừng tự động trả **err.Error()**. Mapper chọn lỗi công khai đã được thiết kế; error chain có thể được ghi log nội bộ theo chính sách bảo mật.

## 11. Dùng errors.Is và errors.As, không rẽ nhánh bằng chuỗi

**errors.Is** tìm sentinel trong error tree; **errors.As** tìm một kiểu lỗi mà caller cần. Cả hai tiếp tục hoạt động sau khi lỗi được wrap:

```go
switch {
case errors.Is(err, ErrInventoryUnavailable):
    // Chọn problem type inventory-unavailable.
default:
    var timeout *GatewayUpstreamTimeout
    if errors.As(err, &timeout) {
        // Chọn nhánh timeout đã được nhận diện.
    }
}
```

Không so **err.Error()** với chuỗi hoặc tìm từ “timeout”. Câu chữ có thể đổi, được dịch hoặc thêm ngữ cảnh trong khi logic vẫn phải ổn định. Phân loại theo kiểu cũng tránh nhầm lỗi database bất kỳ với timeout upstream chỉ vì message giống nhau.

## 12. Ánh xạ lỗi tại ranh giới HTTP

Mapper transport chuyển hợp đồng nội bộ thành Problem Details. Đoạn rút gọn sau minh họa trách nhiệm; nó chưa được chạy như một server hoàn chỉnh:

```go
import "errors"

type Problem struct {
    Type     string `json:"type"`
    Title    string `json:"title"`
    Status   int    `json:"status"`
    Detail   string `json:"detail,omitempty"`
    Instance string `json:"instance,omitempty"`
    Code     string `json:"code,omitempty"`
}

var ErrForbidden = errors.New("forbidden")

func publicProblem(err error, requestID string) Problem {
    switch {
    case errors.Is(err, ErrInventoryUnavailable):
        return Problem{
            Type: "https://api.example.com/problems/inventory-unavailable",
            Title: "Không đủ hàng để đặt",
            Status: 409,
            Detail: "Hãy giảm số lượng hoặc chọn sản phẩm khác.",
            Instance: "https://api.example.com/problem-occurrences/" + requestID,
            Code: "inventory_unavailable",
        }
    case errors.Is(err, ErrForbidden):
        return Problem{
            Type: "https://api.example.com/problems/forbidden",
            Title: "Không được phép thực hiện thao tác này",
            Status: 403,
            Code: "forbidden",
        }
    default:
        var timeout *GatewayUpstreamTimeout
        if errors.As(err, &timeout) {
            return Problem{
                Type: "https://api.example.com/problems/upstream-timeout",
                Title: "Dịch vụ chưa thể hoàn tất yêu cầu",
                Status: 504,
                Detail: "Hãy dùng mã hỗ trợ để tra cứu kết quả trước khi gửi yêu cầu khác.",
                Instance: "https://api.example.com/problem-occurrences/" + requestID,
                Code: "upstream_timeout",
            }
        }
        return Problem{
            Type: "https://api.example.com/problems/internal",
            Title: "Không thể hoàn tất yêu cầu",
            Status: 500,
            Code: "internal_error",
        }
    }
}
```

Chỉ tạo GatewayUpstreamTimeout khi request đang đóng vai gateway và upstream hết thời hạn; context deadline hoặc cancellation ở nơi khác chưa đủ để kết luận 504. Trong code thật, handler còn phải ghi đúng HTTP status, đặt **Content-Type: application/problem+json**, giữ header bắt buộc như **WWW-Authenticate** cho 401 và không ghi body trước khi quyết định response. Struct Problem chỉ là dữ liệu; logic phân loại thuộc transport. Mỗi nhánh phải phản ánh hợp đồng đã chọn, không phải mapping tùy tiện.

## 13. Lỗi validation phải chỉ ra điều caller sửa được

Validation lỗi khi request không thỏa cấu trúc hoặc quy tắc đầu vào đã công bố. Trả vị trí có ý nghĩa và mã ổn định, chẳng hạn **/quantity** với **must_be_positive**, thay vì chỉ nói “bad request”.

Phân biệt cú pháp sai với nội dung không thể xử lý. JSON hỏng hoặc thiếu cấu trúc thường là 400. JSON hợp lệ nhưng giá trị không đáp ứng ngữ nghĩa operation có thể là 422 theo hợp đồng API. Chọn chính sách nhất quán và ghi lại; đừng để từng handler quyết định khác nhau.

Validation đầu vào cũng không thay kiểm tra nghiệp vụ. Quantity là số nguyên dương vẫn có thể bị từ chối vì kho chỉ còn hai sản phẩm. Lỗi đầu nói dữ liệu client không hợp lệ; lỗi sau nói dữ liệu hợp lệ nhưng xung đột với trạng thái hiện tại, có thể dùng 409 theo thiết kế này.

Sách nhắc lại nguyên tắc robustness của Postel: linh hoạt với thứ consumer gửi, thận trọng với điều server trả. Đừng biến câu đó thành việc chấp nhận dữ liệu sai theo cách mơ hồ. Có thể chấp nhận các dạng được contract công bố, field tùy chọn hoặc biến thể tương đương đã hiểu rõ; nên từ chối JSON lỗi, tham số trùng gây nhập nhằng và giá trị không hỗ trợ. Hai parser khác nhau mà tự đoán khác nhau có thể tạo lỗi hoặc lỗ hổng. Với `PATCH`, chỉ kiểm tra field caller được phép đổi và các invariant cuối cùng; không đòi caller gửi lại những field không thuộc thao tác cập nhật một phần.

Khi có thể xác định độc lập nhiều vấn đề, API có thể trả chúng cùng response để caller không phải sửa từng lỗi rồi gửi lại nhiều lần. Trước khi ghi transfer, use case có thể phát hiện `destination` bị thiếu và currency không thuộc tập hỗ trợ, sau đó trả cả hai vị trí. Handler vẫn chịu trách nhiệm đọc HTTP và kiểm tra cú pháp; quy tắc nghiệp vụ thuộc use case/service theo contract của ứng dụng.

“Trả mọi lỗi” không có nghĩa bỏ qua thứ tự nghiệp vụ hoặc đoán trạng thái. Chỉ gộp những lỗi có thể kiểm tra an toàn trước side effect. Nếu số dư chỉ có ý nghĩa sau một lần đọc nhất quán, hãy kiểm tra trong cùng transaction hoặc trả lỗi được phát hiện tại thời điểm đó; đừng xác nhận danh sách “đầy đủ” dựa trên trạng thái đã cũ. Cũng tránh trả lỗi account cụ thể nếu việc đó làm lộ sự tồn tại cho caller không có quyền.

Bài tập 9.4 cho một request JSON hợp lệ về cú pháp nhưng có `lastNam` thay vì field bắt buộc `lastName`, đồng thời role `administrator` không thuộc tập giá trị API chấp nhận. Một response “432 Missing And Invalid Data” không giúp consumer biết sửa field nào. Status 432 hiện chưa được phân công trong IANA HTTP Status Code Registry; hãy dùng status đã có nghĩa phù hợp và để extension của Problem Details mô tả lỗi cụ thể.

Nếu hợp đồng chọn `422 Unprocessable Content` cho JSON parse được nhưng vi phạm schema hoặc rule input, response có thể gộp hai lỗi độc lập:

```json
{
  "type": "https://api.example.com/problems/validation-error",
  "title": "Request validation failed",
  "status": 422,
  "errors": [
    {
      "code": "missing_required_field",
      "source": { "pointer": "/lastName" },
      "detail": "Provide the required lastName field."
    },
    {
      "code": "unsupported_value",
      "source": { "pointer": "/permissions/0/role" },
      "detail": "Choose a supported role.",
      "values": ["member", "admin"]
    }
  ]
}
```

JSON không parse được thường là `400 Bad Request`; `422` phù hợp khi server hiểu kiểu nội dung và cú pháp nhưng không thể xử lý chỉ dẫn trong body. Nếu API chọn chính sách khác, hãy ghi rõ và dùng nhất quán. Chỉ trả những giá trị cho phép mà caller có quyền biết, đồng thời kiểm tra các lỗi độc lập trước side effect để không tạo user một phần rồi mới phát hiện role sai.

## 14. Chi tiết hữu ích không đồng nghĩa với lộ nội bộ

Detail nên giúp caller biết việc cần làm, không giải thích implementation. “Hãy giảm quantity hoặc chọn sản phẩm khác” hữu ích hơn “query warehouse.stock_v3 trả về 2”. Lỗi không dự kiến nên có thông báo công khai chung; nguyên nhân thật được giữ trong log có kiểm soát.

Không đưa vào response:

- stack trace, SQL, tên bảng, đường dẫn file hoặc tên package;
- địa chỉ nội bộ, host, topology hoặc chi tiết cấu hình;
- token, credential, header nhạy cảm hoặc dữ liệu cá nhân không cần thiết;
- response nguyên bản từ provider hoặc message thư viện chưa được rà soát.

Thông tin quá rộng cũng có thể gây lộ dữ liệu. Với lỗi quyền, đôi khi trả 404 thay vì 403 để không xác nhận tài nguyên tồn tại. Với validation, chỉ trả phần cần thiết để caller sửa. Hãy coi response là dữ liệu công khai có thể được lưu phía client.

## 15. Nối response với chẩn đoán mà không biến API thành trang debug

Response an toàn vẫn có thể giúp đội vận hành tìm request. **instance** hoặc request ID công khai nhận diện một lần xảy ra; log nội bộ dùng cùng ID để nối handler, use case và dependency. Ghi loại lỗi, operation, status, thời gian và ID được phép lưu. Đừng ghi raw input hoặc credential chỉ để log có vẻ đầy đủ.

Tách lỗi dự kiến khỏi lỗi hệ thống giúp dashboard có ý nghĩa. Hết hàng có thể là kết quả nghiệp vụ bình thường, không phải outage. Dependency timeout hoặc lỗi nội bộ cần metric và cảnh báo khác. Health endpoint nên chỉ trả trạng thái vận hành cơ bản, không phơi chi tiết debug; thiết kế health check và reconciliation nằm ở bài khác.

Đội vận hành có thể theo dõi số lượng lỗi theo status, loại lỗi và thời gian để tìm xu hướng, còn người dùng API có thể tra mã lỗi trong tài liệu công khai. Log request gốc cần loại bỏ PII và bí mật; không biến dashboard thành bản sao nguyên văn của mọi payload.

Log có cấu trúc còn giúp trả lời câu hỏi vận hành cụ thể: operation nào được gọi nhiều, tham số nào hầu như không xuất hiện, nhóm lỗi nào lặp lại, và chỉ số thành công nào đang xấu đi? Có thể xem xu hướng theo giờ hoặc theo ngày và mở một request cụ thể từ mã tương quan để hỗ trợ điều tra. Figure 4-2 trong sách là ví dụ dashboard Stripe ở thời điểm xuất bản, không phải mô tả giao diện hiện tại. Khi lưu request/response để chẩn đoán, chỉ thu những trường cần thiết, che PII, credential và secret, đồng thời giới hạn quyền truy cập và thời gian lưu. Mức dùng thấp là tín hiệu để hỏi thêm consumer, chưa tự chứng minh một capability hoặc parameter có thể bị xóa an toàn.

## 16. Retry là quyết định về operation, không phải phản xạ với 5xx

Không có quy tắc “thấy 5xx thì retry”. Caller cần biết thao tác có thể lặp an toàn không, server có thể đã áp dụng thay đổi chưa, và hợp đồng có chỉ dẫn thời gian chờ không.

GET cùng các method an toàn/idempotent có thể thường được thử lại sau một số lỗi kết nối theo ngữ nghĩa của chúng. Với POST tạo reservation, timeout không chứng minh server chưa nhận request: lần đầu có thể đã ghi thành công rồi mất response. Gửi lại có thể tạo reservation thứ hai. Thao tác ghi cần idempotency key, endpoint tra cứu trạng thái hoặc hợp đồng operation phù hợp trước khi retry.

503 có thể kèm **Retry-After** để nói nên chờ bao lâu. Header này chỉ hướng dẫn thời gian; nó không chứng minh side effect cũ chưa xảy ra. 504 nói gateway chưa nhận response đúng hạn; upstream vẫn có thể đang xử lý. 500, 502, 503 và 504 không tự động dùng cùng retry policy. [Bài về timer và ngân sách thời gian](/vi/notes/go/timers-tickers-and-time-budgets/) giải thích giới hạn thời gian tổng và cho mỗi lần thử; cơ chế retry HTTP đầy đủ được giao W096.

Ở p260, Cookbook gợi ý khi đã phải dừng thì API trả một lỗi 5xx cùng phần thông tin caller cần để xử lý các bước trước trong một chuỗi request. Đây là lời khuyên về hợp đồng workflow, không có nghĩa mọi dependency failure đều phải trả cùng một mã hoặc một body nội bộ. Gateway nên phân biệt upstream trả lời sai (`502`), service tạm thời không phục vụ (`503`) và gateway chờ upstream quá hạn (`504`); giữ `500` cho lỗi server không dự kiến. Nếu cần compensation, caller vẫn phải biết bước nào đã hoàn tất và hành động bù có thể thất bại; response không thể bảo đảm rollback như transaction.

429 cũng có thể kèm Retry-After, nhưng nó nói caller đã vượt giới hạn request; client cần tôn trọng thời điểm thử lại và giới hạn số lần. RFC 6585 không quy định server phải đếm theo user, token, resource hay toàn hệ thống, nên API phải công bố policy của chính mình. Response 429 không được cache lưu lại. Fallback chỉ nên thay câu trả lời khi dữ liệu thay thế vẫn đúng mức tươi và đúng ý nghĩa caller cần. Nếu chuyển yêu cầu thành công việc xử lý nền, chỉ trả 202 sau khi đã nhận trách nhiệm lưu và theo dõi operation; API job và workflow bất đồng bộ có bài chuyên sâu riêng.

## 17. Theo dõi ba response và điều kiện làm đổi quyết định

Giả sử client gọi **POST /reservations** với productId **p-17** và quantity **3**. API đã xác thực client, nhưng kho chỉ còn hai sản phẩm.

**Kết quả nghiệp vụ:** trả 409 với type **inventory-unavailable**, mã **inventory_unavailable**, và hướng dẫn giảm số lượng. Caller có thể sửa quantity. Đây là xung đột với trạng thái kho hiện tại; retry nguyên request không có lý do sẽ giúp gì.

**Quyền truy cập:** credential hợp lệ nhưng caller không được tạo reservation thì trả 403 với mã ổn định. Credential thiếu hoặc sai thì trả 401 cùng **WWW-Authenticate**. Nếu sự tồn tại của tài nguyên là bí mật, policy có thể cố ý trả 404 thay 403.

**Dependency timeout:** API đang làm gateway cho dịch vụ kho nhưng không nhận response đúng hạn. 504 với mã **upstream_timeout** nói gateway chưa có câu trả lời kịp thời; **instance** nối đến log hỗ trợ. Detail không nói kho chưa đặt reservation. Nếu upstream có thể đã xử lý POST, caller không được gửi lại bằng key mới. Với GET tồn kho, retry có thể hợp lý theo read policy nhưng vẫn cần deadline và giới hạn.

Đổi một điều kiện: dịch vụ kho trả lời rõ “không đủ hàng” trước khi tạo reservation, vậy kết quả nghiệp vụ đã biết và ta dùng 409. Nếu dịch vụ im lặng đến deadline, kết quả có thể chưa rõ; timeout không biến thành “hết hàng” hoặc “chưa tạo”. Khác biệt nằm ở bằng chứng nhận được, không nằm ở tên exception.

## 18. Tự kiểm tra: caller được retry lỗi nào?

Không status code nào tự trả lời đủ. Hãy kết hợp:

1. **Operation:** đọc hay ghi, và hợp đồng có cho phép lặp an toàn không?
2. **Mức chắc chắn:** lỗi xảy ra trước khi gửi, server từ chối rõ ràng, hay response mất sau khi side effect có thể đã xảy ra?
3. **Hướng dẫn và ngân sách:** có Retry-After, deadline tổng, giới hạn số lần và backoff không?
4. **Khử trùng:** thao tác ghi có idempotency key hoặc endpoint tra cứu trạng thái không?

Caller có thể retry GET lỗi tạm thời trong giới hạn đã định. Không nên tự lặp POST thanh toán hoặc đặt chỗ sau timeout nếu chưa bảo vệ side effect. Khi chưa biết kết quả, hãy nói đúng là chưa biết và dùng quy trình tra cứu/reconciliation đã thiết kế.

Detail công khai chỉ chứa điều caller cần để khắc phục. Stack trace, SQL, host nội bộ, token và dữ liệu cá nhân không cần thiết thuộc log có kiểm soát, không thuộc Problem Details.

## 19. Tài liệu đối chiếu và phạm vi

- *Designing Web APIs*, chương 4, PDF trang 61–74: cách biểu diễn lỗi nhất quán, nhóm lỗi API, status và header, hỗ trợ vận hành, extensibility và versioning. Chi tiết versioning được chuyển sang bài riêng.
- *RESTful Web API Patterns and Practices Cookbook*, Chương 5, Recipe 5.12, PDF pp.240–244: chuẩn hóa error reporting; R0235 đọc pp.240–242 về alternate response, các field Problem Details, extension và media type JSON/XML; R0243 đọc p.243 về lúc nào body hữu ích, tránh dùng response để debug, tài liệu hóa type/title/status và gợi ý `Retry-After`. Recipe 5.16 dùng 500 trong ví dụ give-up ở p257; R0251 đối chiếu với status hiện hành, còn R0259 đọc p260 về thông tin caller cần cho workflow đã chạy một phần. Retry/fallback chi tiết nằm ở W096.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6): §§15.6.1–15.6.5 định nghĩa 500, 502, 503 và 504; chọn status theo vai trò API và failure thực tế.
- [RFC 9457 — Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): cấu trúc hiện hành, problem type, instance, extension và giới hạn bảo mật; thay RFC 7807.
- *The Design of Web APIs, Second Edition*, Chương 9 §§9.8.1–9.8.6, PDF pp.261–265, gồm ví dụ chuẩn Figure 9.15 ở p.265 được đọc trong R-api-design-2-0265; pp.261–264 được đọc ở block trước. Exercise 9.4, PDF pp.271–272, minh họa cách trả lỗi nhiều field và vì sao không nên dùng status chưa được đăng ký.
- *Designing Web APIs*, chương 5, PDF pp.85–86, Bảng 5-5, dùng làm ví dụ phân biệt lỗi riêng của resource với lỗi chung toàn API; body mẫu được đối chiếu với yêu cầu HTTP hiện hành.

- [RFC 6585 — Additional HTTP Status Codes](https://www.rfc-editor.org/rfc/rfc6585.html), §4: 429 Too Many Requests, nội dung giải thích giới hạn và Retry-After; RFC không quy định cách server nhận diện caller hoặc đếm request.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 10.2.3, 11.3, 11.6.1, 15.5 và 15.6: semantics của method, Retry-After, xác thực và status.
- [IANA — HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes): kiểm tra status đã đăng ký; API nên dùng code có semantics phù hợp thay vì tự tạo status chưa được phân công.
- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749.html), §5.2: token-endpoint error response thường dùng HTTP 400, trừ khi có quy định khác.
- [Go package errors](https://pkg.go.dev/errors) và [Go 1.13 errors](https://go.dev/blog/go1.13-errors): error tree, Is, As, %w và wrapping như quyết định API.
- [OWASP Error Handling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html): giữ response công khai an toàn, đưa chi tiết nội bộ vào log có kiểm soát.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.540 (printed p.502), Exercise 9.4: thay status `432` chưa được phân công bằng status HTTP đã đăng ký có semantics phù hợp, rồi trả các lỗi validation có thể sửa theo cấu trúc nhất quán.

---
title: "Timeout thanh toán: giữ trạng thái đúng và chọn cách phục hồi"
category: "Go"
tags: ["golang", "errors", "recovery", "backend"]
description: "Theo một lần timeout thanh toán từ adapter đến service và HTTP để phân biệt lỗi tạm thời với kết quả chưa rõ, rồi chọn retry, đối soát và cleanup an toàn."
updated: 2026-11-28
translationKey: "go/service-errors-and-recovery-policy"
---

Một khách đặt hàng và thanh toán 125.000 đồng. Cổng thanh toán nhận yêu cầu, trừ tiền, nhưng phản hồi bị thất lạc trên đường về. Ứng dụng chờ hai giây rồi nhận lỗi hết hạn. Khi đó, ta biết lời gọi đã chờ quá lâu; ta chưa biết cổng thanh toán đã trừ tiền hay chưa.

Nếu đổi đơn thành “chưa thanh toán” rồi gửi yêu cầu mới, khách có thể bị trừ hai lần. Nếu đánh dấu đã thanh toán chỉ vì request được gửi đi, hệ thống có thể giao hàng dù cổng chưa thu tiền. Bài này theo thất bại ấy từ I/O qua service đến HTTP và worker, để thấy tầng nào có đủ thông tin quyết định và cách giữ trạng thái trung thực. Bạn cần biết cách trả và wrap error trong [bài xử lý lỗi](/vi/notes/go/errors/), [context](/vi/notes/go/context/) và cách lắp dependency ở [bài interface phía dùng](/vi/notes/go/consumer-interfaces-and-dependency-wiring/). Các đoạn code là ví dụ minh họa, chưa được chạy; kết quả được suy luận theo các giả định nêu kèm.

## Timeout cho biết điều gì?

Error mô tả điều caller quan sát được. Nó không tự kể hết chuyện đã xảy ra ở hệ thống bên kia.

Context hết hạn cho biết deadline gắn với context đã qua. Nó phát tín hiệu hủy cho các hàm nhận context và có thể trả về lỗi context deadline exceeded; nó không hoàn tác side effect mà server có thể đã thực hiện. Adapter có thể gặp lỗi trước khi gửi request, trong lúc gửi, hoặc sau khi provider đã nhận và xử lý request. Thời điểm và hợp đồng của provider quyết định ta biết được gì.

```go
ctx, cancel := context.WithTimeout(parent, 2*time.Second)
defer cancel()

_, err := provider.Charge(ctx, request)
if errors.Is(err, context.DeadlineExceeded) {
    // Deadline của lời gọi đã hết.
    // Kết quả ở provider còn phụ thuộc vào hợp đồng của nó.
}
```

Đoạn này giả sử parent, provider và request đã được tầng gọi dựng; cần import context, errors và time. cancel giải phóng tài nguyên của context con khi lời gọi kết thúc sớm; nó không đợi mọi công việc bên kia dừng và không bảo đảm payment đã được hoàn tác. Truyền context xuống request giúp giới hạn thời gian và chuyển tín hiệu hủy, nhưng hủy và rollback là hai hợp đồng khác nhau.

Vì vậy không nên xem context deadline exceeded là đồng nghĩa với “có thể retry” hay “provider chắc chắn chưa làm gì”. errors.Is giúp nhận ra lỗi qua các lớp wrap; quyết định recovery vẫn cần biết request đã đi tới đâu, provider hứa điều gì, và trạng thái nào đã được ghi bền.

## Phân loại kết quả trước khi chọn hành động

Trước khi viết vòng retry, hãy hỏi hệ thống biết chắc điều gì về lần thao tác vừa rồi:

| Điều ta biết | Ví dụ | Hướng quyết định |
| --- | --- | --- |
| Đã thành công | Receipt hoặc tra cứu xác nhận provider đã thu tiền | Giữ kết quả thành công; không gửi một lần charge mới |
| Bị từ chối rõ ràng | Provider trả kết quả thẻ bị từ chối theo hợp đồng | Ghi nhận từ chối; nghiệp vụ có thể yêu cầu phương thức khác |
| Chắc chắn chưa được áp dụng | Validation thất bại trước khi gửi, hoặc adapter chứng minh request chưa rời tiến trình | Sửa input hoặc thử lại nếu nguyên nhân có thể hết |
| Lỗi tạm thời nhưng chưa biết tác dụng | Kết nối đứt sau khi request có thể đã tới provider | Giữ kết quả chưa rõ; không suy ra rằng chưa trừ tiền |
| Lỗi cấu hình hay hợp đồng | Credential sai, request không hợp lệ, thiếu cấu hình | Dừng retry tự động tới khi sửa nguyên nhân |

Hai câu hỏi thường bị nhập làm một là “lỗi có thể tạm thời không?” và “lặp lại thao tác có an toàn không?”. Lỗi mạng có thể tự hết sau vài giây trong khi lần charge trước đã thành công. Tính tạm thời nói về khả năng nguyên nhân biến mất; tính an toàn nói về hậu quả nếu lặp thao tác. Cần trả lời cả hai.

Adapter nên chuyển phản hồi riêng của SDK hoặc provider thành hợp đồng ứng dụng hiểu được, chẳng hạn payment declined hoặc payment outcome unknown. Chỉ phân loại outcome unknown khi hợp đồng provider và trạng thái gửi request cho thấy thao tác có thể đã được áp dụng nhưng chưa có kết quả xác nhận. Đừng gom mọi timeout vào loại này một cách máy móc: có lỗi xảy ra trước khi gửi, và có provider đưa ra bằng chứng khác.

Service không nên đọc chuỗi lỗi như “timeout” hay so sánh nguyên văn message của SDK. Chuỗi có thể đổi theo phiên bản, chứa chi tiết nội bộ hoặc mô tả một tầng không biết trạng thái nghiệp vụ. Dùng sentinel hoặc kiểu lỗi trong hợp đồng nội bộ, giữ nguyên nhân phù hợp khi wrap và không đưa lỗi provider thô vào response công khai. Wrap bằng %w giữ quan hệ nguyên nhân để caller kiểm tra; bản thân thao tác wrap không biến error thành retryable. [Bài xử lý lỗi](/vi/notes/go/errors/) giải thích errors.Is, errors.As và %w.

## Theo dõi một lần charge qua service

Giả sử ứng dụng lưu từng lần thử thanh toán vào database trước khi gọi provider. Mỗi lần thử có key ổn định để nhận diện cùng một thao tác logic:

```go
type PaymentState string

const (
    PaymentSubmitting PaymentState = "submitting"
    PaymentUnknown    PaymentState = "unknown"
    PaymentPaid       PaymentState = "paid"
    PaymentDeclined   PaymentState = "declined"
)

type PaymentAttempt struct {
    ID             string
    OrderID        string
    IdempotencyKey string
    AmountCents    int64
    State          PaymentState
}
```

PaymentAttempt chỉ giữ dữ liệu; nó không tự quyết định chuyển trạng thái. Service/use case xác nhận input, gọi adapter và quyết định cập nhật theo kết quả đã biết. Đây là quy ước của repository: model và DTO giữ dữ liệu thuần, còn validation và state transition thuộc service.

Lần charge minh họa có OrderID là O-417, số tiền 12500 cent, và key payment:O-417:attempt-1. Các giả định cần giữ rõ:

- Bản ghi lần thử cùng key được ghi bền trước khi request đi ra ngoài.
- Provider có hợp đồng idempotency cho key đó; các lần thử lại cùng thao tác không đổi key.
- Có thể tra cứu kết quả theo key hoặc mã operation tương đương. Tính nhất quán và thời gian lưu key phụ thuộc provider.
- Worker chỉ kết luận “chưa thực hiện” khi provider trả bằng chứng đủ thẩm quyền theo hợp đồng; một lần tra cứu tạm thời không thấy dữ liệu chưa chắc là kết luận cuối.

| Thời điểm | Sự kiện | Trạng thái ta biết |
| --- | --- | --- |
| t0 | Service lưu attempt O-417 ở trạng thái submitting cùng key ổn định | Chưa gọi provider |
| t1 | Adapter gửi yêu cầu 12500 cent kèm key | Request có thể đã rời ứng dụng |
| t2 | Provider charge và tạo receipt | Provider biết kết quả; ứng dụng chưa nhận |
| t3 | Response bị mất; context hết hai giây | Ứng dụng biết lời gọi hết hạn, chưa biết charge |
| t4 | Adapter báo outcome unknown theo hợp đồng của nó | Service không được ghi attempt là declined |
| t5 | Service ghi unknown; nếu lần ghi lỗi, attempt có thể còn submitting | State không khẳng định sai rằng đã thành công hoặc chắc chắn chưa thu |
| t6 | Worker tra cứu cùng attempt/key | Chỉ chuyển sang paid hoặc declined khi có xác nhận |

Nếu process chết giữa t2 và t5, bản ghi có thể còn submitting. Worker cần tìm các attempt không có kết quả cuối cùng đủ lâu rồi đối soát chúng. Nếu ghi unknown cũng thất bại, lỗi database không biến charge thành thất bại; nó tạo thêm một điều chưa chắc về trạng thái cục bộ. Bản ghi trước lời gọi và quy trình quét/reconcile giúp tìm ra việc còn dang dở. Triển khai thật cần định nghĩa tuổi attempt, quyền sở hữu, giới hạn tra cứu và cách báo động khi provider không trả lời; các quyết định đó phụ thuộc hợp đồng vận hành.

## Chỉ retry khi thao tác lặp lại an toàn

Retry thực hiện lại thao tác, không chỉ gọi lại một hàm cho tới khi hết lỗi. Với charge, lần gọi thứ hai có thể tạo side effect thứ hai. RFC 9110 định nghĩa method idempotent theo hiệu ứng dự kiến của các request giống nhau và khuyến nghị client không tự retry request non-idempotent nếu không biết thao tác vốn idempotent hoặc biết request đầu chưa được áp dụng. Một API POST dùng idempotency key chỉ an toàn trong phạm vi hợp đồng mà ứng dụng và provider thực sự bảo đảm. HTTP method tự nó không tạo hợp đồng key đó.

Một quyết định retry có căn cứ thường cần:

1. **Nguyên nhân có thể hết:** lỗi tạm thời theo hợp đồng adapter/provider, không phải request sai hoặc credential hỏng.
2. **Không tạo side effect trùng:** provider hỗ trợ idempotency cho đúng thao tác và thời hạn, hoặc ta có bằng chứng lần trước chưa được áp dụng.
3. **Giữ cùng identity:** dùng lại key đã lưu cho attempt đó. Key mới sau timeout biến retry thành thao tác khác.
4. **Có ngân sách:** giới hạn số lần và tổng thời gian; timeout từng lần nằm trong ngân sách chung; tôn trọng context bị hủy.
5. **Chờ đúng cách:** backoff tránh gọi liên tục. Retry-After cho biết nên chờ bao lâu trước request kế tiếp khi được gửi trong response phù hợp; nó không chứng minh side effect cũ chưa xảy ra.

| Trạng thái đã biết | Hành động hợp lý |
| --- | --- |
| Từ chối nghiệp vụ đã xác nhận | Không retry charge giống hệt như lỗi mạng; để nghiệp vụ chọn bước kế tiếp |
| Chắc chắn chưa gửi/áp dụng và lỗi tạm thời | Có thể thử lại trong ngân sách |
| Outcome chưa rõ, tra cứu được provider | Tra cứu trước; giữ attempt chưa kết luận tới khi có bằng chứng |
| Outcome chưa rõ, provider cam kết deduplicate key | Chỉ lặp đúng request với cùng key trong giới hạn của provider |
| Outcome chưa rõ, không có tra cứu đáng tin cậy hoặc idempotency | Không gửi charge mới với key khác; giữ pending cho quy trình recovery đã thiết kế |
| Lỗi vĩnh viễn hay cấu hình | Dừng retry tự động và sửa nguyên nhân |

Provider nói key vẫn đang xử lý hoặc operation chưa hoàn tất không có nghĩa là thành công hay thất bại. Tiếp tục theo dõi cùng operation. Nếu tra cứu báo không tìm thấy, hãy kiểm tra hợp đồng về độ trễ nhất quán và thời gian lưu key trước khi coi đó là bằng chứng chưa charge. Khoảng trống dữ liệu tạm thời có thể khiến ta gửi lại quá sớm.

Hàm retry nên nằm nơi hiểu ý nghĩa thao tác. Helper tổng quát chỉ nhìn error không biết charge, gửi email hay đọc dữ liệu có thể lặp lại an toàn. [Bài giới hạn thời gian và ngân sách retry](/vi/notes/go/timers-tickers-and-time-budgets/) giải thích deadline tổng và deadline từng attempt; bài này tập trung vào câu hỏi nghiệp vụ mà vòng lặp không thể tự trả lời.

## Đưa kết quả qua HTTP mà không nói quá điều ta biết

Adapter hiểu giao thức provider và đổi kết quả sang hợp đồng nội bộ. Service sở hữu chính sách payment và trạng thái attempt. HTTP handler ánh xạ kết quả service thành API công khai; worker dùng cùng trạng thái để đối soát nền. Mỗi tầng thêm ngữ cảnh nó hiểu; một tầng cuối cùng xử lý kết quả mới ghi log thay vì mọi tầng ghi cùng một lỗi.

Nếu operation đã được lưu bền và API có endpoint xem trạng thái, handler có thể trả 202 Accepted để nói request đã được nhận nhưng xử lý chưa hoàn tất, kèm operation ID hoặc URL theo thiết kế API. RFC 9110 nói rõ 202 không bảo đảm việc xử lý cuối cùng sẽ thành công. Nếu server đang làm gateway/proxy không nhận phản hồi kịp từ upstream, 504 Gateway Timeout mô tả việc thiếu phản hồi đúng hạn; nó cũng không nói upstream chưa charge. Status code mô tả điều HTTP server biết và vai trò của nó, không thay thế state machine thanh toán.

Nếu chưa lưu operation để client hoặc worker theo dõi, đừng trả 202 như thể đã có quy trình tiếp tục. Chọn response theo hợp đồng API hiện có, giữ mã theo dõi nếu có, và tránh thông báo “thanh toán thất bại” khi sự thật là “chưa biết kết quả”. Khi client thử lại, nhận diện cùng logical attempt bằng key hoặc request ID thay vì tạo payment mới.

Ghi log một lần ở ranh giới quyết định kết quả. Có thể lưu attempt ID, order ID, loại kết quả và provider request ID được phép lưu; không ghi số thẻ, credential, token hay raw response tùy tiện. Response công khai nên dùng mã đã thiết kế, không trả nguyên văn lỗi SDK hoặc database. Như vậy vừa giảm lộ thông tin vừa tránh nhiều dòng log trùng nhau cho một request.

## Ai sở hữu trạng thái và cleanup?

Hai dạng ownership cần rõ ràng:

- **Ownership của thao tác:** service/use case tạo PaymentAttempt và quyết định khi nào nó đổi trạng thái. Adapter không tự biến timeout thành kết quả nghiệp vụ “unpaid”; handler không tự ghi database để sửa kết quả.
- **Ownership của tài nguyên:** hàm/adapter mở response body, rows hay file ngắn hạn thì đóng theo hợp đồng. Database pool hoặc provider client dùng chung được tạo và đóng ở composition root như đã giải thích trong [bài lắp dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/).

Vòng đời tài nguyên tạo ra phụ thuộc theo thứ tự: chỉ đọc file sau khi mở thành công; chỉ release semaphore sau khi acquire thành công. Đặt `defer Close()` ngay sau lần acquire/mở thành công giúp cleanup gắn với đúng owner và vẫn chạy khi return sớm. Nếu hàm chuyển tài nguyên cho caller, hãy chuyển cả trách nhiệm đóng một cách rõ ràng. Thứ tự này không thay thế đồng bộ hóa: lock hoặc ownership vẫn cần thiết khi nhiều goroutine cùng truy cập state.

defer cancel giải phóng timer và tài nguyên context con, nhưng không join goroutine tùy ý hoặc rollback request provider đã nhận. Nếu một hàm tạo tài nguyên rồi return sớm, cleanup vẫn thuộc owner đó. Lỗi Close có thể cần được giữ cùng lỗi chính bằng errors.Join; caller vẫn phải phân biệt nguyên nhân nào ảnh hưởng tới kết quả payment. Nếu provider đã trả receipt xác nhận charge và chỉ cleanup cục bộ lỗi, đừng đổi trạng thái thành “chưa charge” chỉ vì hàm trả thêm error. Nếu cleanup làm ta không đọc được response xác nhận, outcome có thể còn unknown. [Bài xử lý lỗi](/vi/notes/go/errors/) có ví dụ giữ cả lỗi thao tác lẫn cleanup.

Clean Code Ch.8 xem xử lý lỗi là trách nhiệm cần tách rõ khỏi luồng thành công, đồng thời cảnh báo package error dùng chung có thể thành điểm hút dependency. Trong Go, điều đó không có nghĩa ta cần dựng exception framework. Adapter dịch lỗi ngoài; service chọn policy; HTTP/worker xử lý kết quả ở ranh giới phù hợp. Giữ hợp đồng lỗi gần caller và không đặt retry vào tiện ích mù về side effect giúp trách nhiệm rõ hơn.

## Tự kiểm tra

**Chỉ vì request charge hết hạn, có được trả đơn về unpaid không?**

Không. Deadline chỉ xác nhận lời gọi không hoàn thành trong ngân sách. Nếu request có thể đã tới provider, charge vẫn có thể thành công. Giữ attempt chưa kết luận, tra cứu/đối soát bằng cùng key, và chỉ ghi paid, declined hoặc “chưa áp dụng” khi hợp đồng cho đủ bằng chứng. Nếu provider cam kết idempotency, retry cùng key có thể an toàn trong phạm vi cam kết; key mới có thể gây side effect thứ hai.

**Đổi một điều kiện:** provider phản hồi ngay rằng thẻ bị từ chối, còn attempt ID và key giữ nguyên. Ta vẫn ghi unknown chứ?

Không. Phản hồi từ chối có thẩm quyền là kết quả đã biết: ghi declined. Nghiệp vụ có thể yêu cầu khách chọn phương thức khác; nếu tạo lần charge mới thì đó là attempt mới với identity mới theo hợp đồng. Khác biệt nằm ở bằng chứng về kết quả, không phải ở việc cả hai đường đều trả error.

## Tài liệu đối chiếu

- *Clean Code, Second Edition*, chương 8, “Function Heuristics”, PDF trang 193–198 và 208–211: tách xử lý lỗi, tránh dependency magnet, side effect và temporal coupling. Trang 188–195, 212–215 cũng được rà để định tuyến function arguments, CQS, structured programming và phần kết sang bài về hàm; bài này không nhận đã dạy lại cả chương.
- *100 Go Mistakes and How to Avoid Them*, chương 7, lỗi #48–#54, PDF trang 163–181. Bài này áp dụng ranh giới wrapping/phân loại, xử lý ở một tầng và ownership cleanup cho service; giải thích đầy đủ panic và bỏ qua error vẫn nằm trong [bài xử lý lỗi](/vi/notes/go/errors/).
- [Go package context](https://pkg.go.dev/context): deadline/cancel, Context.Err, WithTimeout và trách nhiệm gọi cancel.
- [Go package errors](https://pkg.go.dev/errors): Is, As, wrapping và error tree của Join.
- [Go specification: defer statements](https://go.dev/ref/spec#Defer_statements) và [Go memory model](https://go.dev/ref/mem): thời điểm cleanup được defer và yêu cầu đồng bộ dữ liệu dùng chung.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#handle-errors): trả về, xử lý hoặc panic trong tình huống đặc biệt; không vô tình bỏ qua error.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): dùng clarity và simplicity như hướng dẫn đọc code, không phải quy tắc về kết quả payment.
- [RFC 9110 §§9.2.2, 10.2.3, 15.3.3 và 15.6.5](https://www.rfc-editor.org/rfc/rfc9110.html): tính idempotent của HTTP method, Retry-After, 202 Accepted và 504 Gateway Timeout. Cần xác minh hợp đồng idempotency riêng của provider; RFC không định nghĩa hành vi key của một cổng thanh toán cụ thể.


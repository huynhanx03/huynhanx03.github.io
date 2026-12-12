---
title: "Gắn log, trace và metric vào hành vi Go"
category: "Go"
tags: ["golang", "observability", "logging", "tracing", "metrics"]
description: "Theo một request qua log, trace và metric để hiểu ba tín hiệu trả lời những câu hỏi khác nhau, context nối chúng ra sao và vì sao cần giới hạn cardinality lẫn dữ liệu nhạy cảm."
updated: 2026-11-09
translationKey: "go/logging-tracing-metrics-in-go"
---

Một request tạo đơn hàng đi qua handler Go, truy vấn database rồi gọi cổng thanh toán. Khách hàng thấy request chậm, nhưng chỉ biết con số “158 ms” thì ta chưa biết thời gian nằm ở đâu; chỉ đọc log lỗi cũng chưa biết đây là một request cá biệt hay nhiều request cùng gặp vấn đề.

Ta cần ghi lại hành vi theo nhiều góc nhìn. Log nói sự kiện nào đã xảy ra; trace cho thấy các thao tác liên hệ với nhau thế nào; metric cho biết một đại lượng thay đổi ra sao trên nhiều request. Mỗi loại giữ một phần thông tin khác nhau, vì vậy không loại nào có thể thay thế hai loại còn lại.

Các đoạn Go bên dưới là mảnh minh họa, không phải file có thể chạy riêng. Những phần như `tracer`, provider, client, instrument và import được giả định đã được khởi tạo ở composition root.

## Một sự cố cần ba loại câu trả lời

Giả sử khách báo rằng đặt hàng chậm. Ta có thể hỏi ba câu riêng:

| Câu hỏi | Tín hiệu hữu ích | Điều tín hiệu đó không tự chứng minh |
| --- | --- | --- |
| Trong năm phút qua, tỷ lệ lỗi hoặc độ trễ có tăng không? | Metric tổng hợp theo thời gian | Request cụ thể đã đi qua những bước nào |
| Request `ord-742` đã mất thời gian ở bước nào? | Trace và các span của request đó | Vì sao nghiệp vụ quyết định từ chối một khoản thanh toán |
| Tại thời điểm đó, ứng dụng nhận kết quả gì từ cổng thanh toán? | Log sự kiện có ngữ cảnh phù hợp | Toàn bộ service đang chậm hay chỉ một request |

Ta thường gọi khả năng trả lời câu hỏi chưa biết trước là **observability**. Điều đó không có nghĩa cứ xuất đủ ba loại dữ liệu là hệ thống tự giải thích mọi lỗi. Câu trả lời chỉ đáng tin khi code ghi đúng sự kiện, các điểm đo được đặt đúng ranh giới, và pipeline lưu trữ không làm ta hiểu nhầm dữ liệu thiếu thành dữ liệu không tồn tại.

Một log, trace hay metric cũng không thay thế dữ liệu nghiệp vụ có thẩm quyền. Nếu cần biết thanh toán đã được chấp nhận và ghi nhận hay chưa, hãy kiểm tra kết quả từ provider hoặc bản ghi nghiệp vụ theo hợp đồng của hệ thống. Telemetry giúp ta tìm đường tới bằng chứng đó; nó không phải sổ cái của giao dịch.

## Trace ghép các span thành hành trình của một request

Một **trace** biểu diễn hành trình của một operation, thường là một request, qua các thành phần. Mỗi đoạn công việc được ghi bằng một **span**: tên operation, thời điểm bắt đầu và kết thúc, quan hệ parent–child, trạng thái và các thuộc tính liên quan. Trace ID nhận diện trace; Span ID nhận diện một span trong trace.

Ví dụ, `POST /orders/{id}` có thể tạo span cho handler. Khi handler gọi database, thư viện instrument database tạo span con. Khi handler gọi payment service, client span chứa lời gọi đó; nếu service bên kia nhận được context của trace, server span của nó trở thành hậu duệ trong cùng trace. Đồ thị parent–child cho ta thấy quan hệ nhân quả được instrumentation ghi nhận.

Thời lượng span là khoảng thời gian đo quanh operation, không phải tổng CPU time của mọi goroutine bên trong. Span con có thể chồng lấp nếu công việc chạy song song. Span cha thường bao trùm thời gian con nhưng không nên cộng tất cả thời lượng con như thể chúng là những khoảng thời gian nối tiếp; làm vậy có thể đếm một khoảng chờ nhiều lần.

Trace cũng không phải bản ghi tự động của mọi hàm. Nếu một đoạn code hoặc thư viện chưa được instrument, trace có thể cho thấy khoảng trống ở đó. Ta chọn instrumentation theo ranh giới có ích: handler, database query, RPC và một operation nghiệp vụ cần chẩn đoán. Tạo span cho từng hàm nhỏ làm trace dày lên mà không nhất thiết giúp trả lời thêm câu hỏi.

OpenTelemetry định nghĩa span như một operation có thời điểm, parent, thuộc tính, event và status; thư viện instrumentation có thể tạo các span quen thuộc cho framework hoặc client. Xem [hướng dẫn instrumentation Go của OpenTelemetry](https://opentelemetry.io/docs/languages/go/instrumentation/) để đối chiếu API hiện hành.

## Context mang quan hệ trace qua các lời gọi

Trong một tiến trình Go, span hiện tại được gắn với `context.Context`. `tracer.Start(ctx, ...)` trả về một context mới chứa span con. Code phía sau phải nhận context mới ấy và truyền nó vào operation tiếp theo:

~~~go
ctx, span := tracer.Start(ctx, "payment.authorize")
defer span.End()

err := paymentClient.Authorize(ctx, request)
if err != nil {
	span.RecordError(err)
	span.SetStatus(codes.Error, "payment authorization failed")
	return fmt.Errorf("authorize payment: %w", err)
}
~~~

Đoạn này giả định `tracer` đã được cấu hình và `paymentClient` có API nhận context. `RecordError` ghi lỗi lên span nhưng không tự đổi status thành `Error`; nếu lỗi có nghĩa operation thất bại, code phải đặt status theo chính sách của mình. Nếu payment bị từ chối là kết quả nghiệp vụ dự kiến chứ không phải lỗi operation, hãy ghi outcome phù hợp thay vì tự động đánh dấu span thất bại.

Context chỉ nối trace bên trong process. Khi request đi qua mạng, propagator mã hóa phần context cần thiết vào carrier như metadata RPC hoặc HTTP header; instrumentation phía nhận đọc carrier để phục hồi parent context. Nếu middleware hoặc client không inject/extract, service bên kia có thể tạo trace độc lập thay vì span con. [Bài Context trong Go](/vi/notes/go/context/) giải thích vòng đời context; tài liệu [context propagation của OpenTelemetry](https://opentelemetry.io/docs/concepts/context-propagation/) giải thích ranh giới giữa tiến trình.

Việc truyền `ctx` cũng giữ deadline và cancellation của operation. Tạo `context.Background()` giữa một chuỗi lời gọi chỉ vì cần “context mới” có thể cắt cả quan hệ trace lẫn tín hiệu vòng đời. Nếu công việc thật sự có vòng đời khác, hãy tạo nó có chủ đích và ghi rõ ranh giới đó.

## Tên span và thuộc tính phải giúp trả lời câu hỏi

Tên span nên mô tả operation có ý nghĩa và ổn định, chẳng hạn `payment.authorize` hoặc `orders.load`. Tên như `authorize-order-742` trộn dữ liệu riêng của request vào tên operation, làm khó nhóm các request cùng loại.

Thuộc tính span thêm ngữ cảnh để lọc hoặc hiểu operation: service, operation, loại kết quả, loại database hoặc mã trạng thái phù hợp. Ưu tiên tên thuộc tính theo semantic conventions mà instrumentation dùng chung hỗ trợ. Chỉ thêm chi tiết có ích cho chẩn đoán; một query SQL đầy đủ với giá trị người dùng có thể lộ dữ liệu và tạo thêm chi phí lưu trữ.

Event phù hợp với mốc xảy ra một lần trong thời gian span, như “bắt đầu chờ khóa” hoặc “nhận tín hiệu hủy”. Thuộc tính phù hợp với đặc điểm mô tả cả operation, như loại phương thức thanh toán hoặc endpoint đã chuẩn hóa. Đưa một danh sách lặp lại dày đặc vào span events sẽ làm trace phình ra; hãy chọn mốc có thể giúp phân biệt các nguyên nhân.

## Metric tóm tắt nhiều request

Metric là một phép đo có kiểu được gom theo thời gian và các thuộc tính. Counter có thể đếm số request hoặc lỗi. Histogram ghi nhận phân phối một đại lượng như thời gian xử lý. Khác với trace, metric thông thường không giữ toàn bộ danh tính và thứ tự từng request; nó giúp nhận ra xu hướng trên một tập lớn.

~~~go
requestCount.Add(ctx, 1, metric.WithAttributes(
	attribute.String("http.route", "POST /orders/{id}"),
	attribute.String("outcome", "success"),
))

requestDuration.Record(ctx, elapsed.Seconds(), metric.WithAttributes(
	attribute.String("http.route", "POST /orders/{id}"),
	attribute.String("outcome", "success"),
))
~~~

Ở đây `requestCount` là counter và `requestDuration` là histogram đã được khởi tạo; ví dụ bỏ phần cấu hình SDK và import để tập trung vào phép ghi. Mỗi request cần được tính đúng một lần với một kết quả cuối cùng; nhánh thất bại ghi outcome thuộc một nhóm hữu hạn như `error`, không bỏ qua phép đo hay ghi hai lần. Nếu middleware đã tự đo cùng operation, đừng ghi thêm một metric trùng nghĩa mà không chủ ý.

Metric thời gian nên giữ phân phối đủ để nhìn phần đuôi. Trung bình có thể che khuất một nhóm request rất chậm: 99 request mất 1 ms và một request mất 4.000 ms có trung bình gần 41 ms, dù một khách hàng vẫn chờ bốn giây. Percentile như p95 hoặc p99 hỏi mốc mà phần lớn quan sát nằm dưới nó; cách tính hoặc ước lượng cụ thể phụ thuộc cách lưu histogram và backend.

Ví dụ ở PDF p.156 của *gRPC Microservices in Go* có lỗi số học cần nhận ra: 1.000 request mất 1 ms và 10 request mất 4.000 ms tạo tổng thời gian 41.000 ms; chia cho 1.010 request thì trung bình xấp xỉ 40,6 ms, không phải 5 ms như sách in. Ý chính về tail latency vẫn đúng: con số trung bình không cho biết một request riêng lẻ đã phải chờ 4 giây.

Cùng chương đó dùng mẫu nhỏ `10, 22, 2, 3, 9, 1, 87, 11, 7, 4` để minh họa p80. Nếu dùng nearest-rank, xếp tăng dần được `1, 2, 3, 4, 7, 9, 10, 11, 22, 87`; vị trí `ceil(0,8 × 10) = 8` cho kết quả 11 ms. Một quy ước nội suy khác có thể cho kết quả khác, nên phải nêu cách tính. Mười mẫu chỉ giúp hiểu phép tính, không đủ để kết luận tail latency ổn định. Với histogram Prometheus, tính percentile từ bucket đã gom trong cùng cửa sổ; không lấy trung bình p95 của từng replica để suy ra p95 toàn service. Xem [hướng dẫn histogram của Prometheus](https://prometheus.io/docs/practices/histograms/).

Một **SLI** là phép đo đại diện cho chất lượng mà người dùng quan tâm, chẳng hạn tỷ lệ request hợp lệ hoàn thành dưới 500 ms. **SLO** là mục tiêu cho SLI trong một cửa sổ thời gian đã chọn; **SLA** có thể là cam kết với khách hàng và hậu quả khi không đạt. Một điểm p95 trên dashboard không tự là SLO. Cần nói rõ tập request, điều kiện thành công, ngưỡng, cửa sổ và cách loại trừ traffic không thuộc phép đo.

## Cardinality đặt giới hạn cho thuộc tính metric

Mỗi tổ hợp giá trị thuộc tính có thể tạo một chuỗi thời gian riêng. Nếu metric có 6 route, 4 method và 5 nhóm kết quả, số tổ hợp tối đa từ ba thuộc tính đó là `6 × 4 × 5 = 120`. Nếu thêm `user_id` có hàng triệu giá trị, số chuỗi có thể phình theo số người dùng.

Đó là **cardinality**: số tổ hợp thuộc tính phân biệt mà metric phải theo dõi. Nó ảnh hưởng bộ nhớ SDK, lưu trữ, truy vấn và khả năng vận hành. Dùng route template `/orders/{id}` thay cho path thực `/orders/742`; dùng nhóm trạng thái hoặc kết quả hữu hạn thay vì ID người dùng, request, trace hay order. Nếu cần tìm một order cụ thể, log hoặc trace có thể phù hợp hơn metric.

Tài liệu OpenTelemetry hiện hành nêu mặc định giới hạn cardinality cho một metric stream là 2.000 tổ hợp ở Metrics SDK; khi vượt giới hạn, phép đo có thể được gộp vào điểm overflow mang thuộc tính `otel.metric.overflow=true`. Tổng số đo vẫn có thể được giữ, nhưng query lọc theo thuộc tính đã bị gộp có thể thiếu kết quả. Đây là giới hạn bảo vệ của SDK ở phiên bản được tài liệu hóa, không phải lý do để thiết kế metric với ID không giới hạn; xem [giải thích cardinality của OpenTelemetry](https://opentelemetry.io/docs/concepts/signals/metrics/#cardinality-limits).

Cardinality của metric không đồng nghĩa với chi phí của log hay trace. Một order ID trong log có thể hữu ích khi tìm một giao dịch, nhưng phải được cho phép theo chính sách dữ liệu và có thể làm tăng chi phí lập chỉ mục. Một thuộc tính trace cũng cần có mục đích và giới hạn lưu trữ; nó không tự tạo ra một chuỗi metric cho mỗi giá trị.

## Log ghi lại sự kiện có cấu trúc

Một log entry nên cho người đọc và hệ thống biết sự kiện gì xảy ra, thời điểm, mức độ, service phát ra và các thuộc tính an toàn có ích. Thay vì ghép mọi thứ thành một câu văn khó lọc, ta ghi message ổn định cùng các cặp key–value.

~~~go
logger.InfoContext(ctx, "payment authorization completed",
	"provider", "acme-pay",
	"outcome", "approved",
	"duration_ms", 87,
)
~~~

Với `slog.JSONHandler`, các thuộc tính này có thể được ghi thành record JSON mà log backend lọc theo field. `InfoContext` truyền context cho handler; bản thân lời gọi đó không bắt buộc handler phải ghi JSON hay tự tạo trace ID. Handler quyết định format và cách xử lý các field. Tài liệu [`log/slog`](https://pkg.go.dev/log/slog) mô tả record, handler, JSON output và các hàm nhận context.

Log nên bổ sung điều trace không nói: quyết định nghiệp vụ, mã kết quả của provider, retry đang ở lần nào, hoặc lỗi đã được phân loại ra sao. Tránh log một thông điệp chung như “failed” khi người vận hành cần biết operation nào, kết quả nào và có thể tiếp tục hay không. Mặt khác, không biến mọi bước nhỏ thành log mức Info; lưu quá nhiều sự kiện làm tăng chi phí và che mất điều đáng chú ý.

## `slog.InfoContext` không tự gắn Trace ID

`InfoContext` gửi `ctx` đến `Handler` để handler có thể đọc giá trị context. Nhưng handler mặc định không nhất thiết biết OpenTelemetry; gọi `logger.InfoContext(ctx, ...)` không bảo đảm JSON có `trace_id` hoặc `span_id`.

Muốn log và trace tìm thấy nhau, hệ thống cần một handler hoặc bridge có chủ đích: nó lấy span hiện tại từ context, kiểm tra span context có hợp lệ không, rồi ghi trace ID và span ID theo field thống nhất. Dùng context được trả về từ `tracer.Start`, không dùng context cha cũ nếu muốn log gắn với span con. OpenTelemetry cũng định nghĩa các trường TraceId và SpanId trong log record; cách nối giữa `slog` và pipeline log cụ thể phụ thuộc bridge hoặc handler mà ứng dụng chọn.

Nếu span chưa được tạo, context đã bị thay bằng root mới, hoặc handler không đọc span context, field liên kết có thể vắng mặt. Không nên ghi chuỗi ID rỗng như thể nó xác nhận “không có trace”. Xử lý riêng trạng thái span không hợp lệ để dashboard và truy vấn không đánh đồng thiếu dữ liệu với một ID thật.

## Không đưa bí mật vào telemetry

Log, span attribute, event, metric label và baggage đều có thể rời process, qua collector, lưu ở backend hoặc hiển thị cho nhiều nhóm người. Đừng ghi access token, mật khẩu, cookie phiên, khóa mã hóa, chuỗi kết nối, dữ liệu thẻ thanh toán hay nội dung cá nhân nhạy cảm vào các trường đó.

Cho mỗi loại sự kiện một schema allow-list: field nào được phát, kiểu dữ liệu, giới hạn độ dài và mục đích sử dụng. Kiểm tra hoặc làm sạch dữ liệu không tin cậy để ký tự newline hay delimiter không thể giả mạo record mới. Giới hạn ai được đọc backend, cách truyền dữ liệu, thời hạn giữ và cách xử lý bản sao hoặc export. Hướng dẫn [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) lưu ý log cũng là dữ liệu cần bảo vệ.

Không thể mặc định hash một giá trị là an toàn: giá trị có miền nhỏ có thể dò ngược bằng cách thử. Nếu cần tra cứu theo một định danh, hãy quyết định liệu được phép giữ định danh nào, ở dạng nào, trong bao lâu và ai có quyền truy cập. Đưa user ID, email hoặc path thô vào metric còn có thêm rủi ro cardinality; hai giới hạn này cần được đánh giá riêng.

Trace context hoặc baggage cũng có thể đi tới service bên ngoài. Chỉ propagate header và thuộc tính mà boundary cho phép; không nhét token hay PII vào baggage. [Hướng dẫn context propagation của OpenTelemetry](https://opentelemetry.io/docs/concepts/context-propagation/#baggage) nêu rõ dữ liệu này có thể bị log hoặc gửi tới downstream không tin cậy.

## API, SDK, collector và backend làm việc khác nhau

**API** là chỗ code yêu cầu tạo span hoặc ghi metric. **SDK** chọn cách tạo, gom, lấy mẫu và xuất dữ liệu. **Exporter** định dạng/gửi dữ liệu tới đích; **collector** có thể nhận, xử lý, lọc hoặc chuyển tiếp; **backend** lưu trữ và cung cấp giao diện truy vấn. Tách vai trò giúp ứng dụng không phải gắn chặt mọi handler với một vendor cụ thể.

Trong Go, tracer và meter cần provider được khởi tạo theo vòng đời của service. Nếu code gọi API nhưng SDK chưa được cài đặt hoặc gắn provider thích hợp, API có thể hoạt động như no-op và không tạo dữ liệu. Gắn exporter, processor, propagator và resource metadata ở composition root; khi service dừng, cho provider thời gian flush/shutdown theo ngân sách có giới hạn. [Ví dụ OpenTelemetry Go hiện hành](https://opentelemetry.io/docs/languages/go/getting-started/) minh họa việc cấu hình và shutdown provider. Bài [cấu hình, khởi động và nối dependency](/vi/notes/go/config-startup-wiring-and-cleanup/) giải thích cách đặt các thành phần khởi động vào đúng ranh giới.

Một **Collector pipeline** thường đi theo thứ tự `receiver → processor → exporter`: receiver nhận tín hiệu; các processor đã được gắn vào pipeline có thể gom batch, lọc, bổ sung hoặc biến đổi dữ liệu; exporter gửi dữ liệu tới backend. Mỗi pipeline xử lý một loại tín hiệu như traces, metrics hoặc logs, và Collector có thể có nhiều pipeline. Có thể gửi thẳng từ SDK tới backend nếu hệ thống phù hợp; Collector là một chặng tùy chọn để tập trung định tuyến, xử lý hoặc đổi đích xuất. Vì Collector nằm trên đường dữ liệu, nó cũng cần giới hạn queue/buffer, theo dõi lỗi và kiểm tra tình trạng gửi. Trong các trang 178–179, sách dùng một Collector trong chart Helm để nhận telemetry rồi nối với Jaeger và Prometheus; cổng, chart và cách cấu hình ở đó là ví dụ theo phiên bản sách, không phải cấu hình mặc định hiện nay. [Kiến trúc Collector](https://opentelemetry.io/docs/collector/architecture/) mô tả pipeline và các thành phần; [tài liệu cấu hình](https://opentelemetry.io/docs/collector/configuration/) nhấn mạnh processor phải được gắn vào pipeline mới hoạt động.

## Resource cho biết service nào tạo telemetry

Mỗi tín hiệu OpenTelemetry gắn với một **Resource**: tập thuộc tính mô tả service hoặc instance đang được quan sát. Các thuộc tính này đi cùng telemetry do SDK phát ra, nên phải ổn định trong vòng đời của service instance. Hãy dùng `service.name` cho tên logic của service (giống nhau giữa các replica), `service.version` cho phiên bản đang chạy, và `deployment.environment.name` cho môi trường như `staging` hay `production`. Chỉ đặt `service.instance.id` khi muốn nhận diện một instance cụ thể; giá trị đó phải thực sự phân biệt các instance của cùng service. Đây là quy ước hiện hành, thay vì tự đặt các field chung như `environment` hoặc `ID`. Xem [mô hình Resource](https://opentelemetry.io/docs/specs/otel/resource/), [quy ước service](https://opentelemetry.io/docs/specs/semconv/resource/service/) và [deployment environment](https://opentelemetry.io/docs/specs/semconv/resource/deployment-environment/).

Ở pp.180–181, sách tạo provider với service name, environment và một `ID` dùng trên dashboard. Ý tưởng gắn thông tin nhận diện vào telemetry là đúng; điều quan trọng là `ID` đó phải nhận diện service instance ổn định, không phải một order hay request mới cho mỗi lần gọi. Nếu cần liên kết một request cụ thể, hãy đặt correlation ID đã được chính sách dữ liệu cho phép ở span hoặc log; đừng biến nó thành Resource hay metric label. Resource trả lời “telemetry này đến từ service/instance nào?”, còn thuộc tính span/log trả lời “operation cụ thể này có gì đáng biết?”.

Đừng gộp kho trace với kho metric thành một vai trò. Jaeger nhận, lưu và truy vấn trace; tính năng Service Performance Monitoring (SPM) của Jaeger có thể tổng hợp span thành các metric RED (request, error, duration). Với backend Prometheus, một `spanmetrics` connector chuyển dữ liệu từ pipeline trace sang pipeline metric; Prometheus lưu chuỗi thời gian và giao diện Jaeger truy vấn metric backend đó. Cassandra có thể làm kho lưu trace cho Jaeger; điều đó không biến nó thành kho metric mà đoạn văn ở p.160 mô tả. Cấu hình SPM và các backend khả dụng phụ thuộc phiên bản. Xem [kiến trúc Jaeger](https://www.jaegertracing.io/docs/latest/architecture/), [Jaeger SPM](https://www.jaegertracing.io/docs/latest/architecture/spm/) và [Jaeger Cassandra storage](https://www.jaegertracing.io/docs/latest/storage/cassandra/).

Đường log có thể khác đường trace và metric. Một ứng dụng có thể ghi JSON ra stdout, agent trên node thu thập log container rồi chuyển tới nơi tìm kiếm tập trung. Nếu ứng dụng ghi file trực tiếp, cần giới hạn kích thước và xoay file; collector cũng phải đọc được các file mới sau khi xoay. Mô hình cấp cluster thường chạy một agent trên mỗi node để chuyển log về một backend chung. Trace và metric thường đi qua exporter hoặc collector riêng. Sơ đồ trong sách phân biệt log tại node với collector cấp cluster; nó cũng cho thấy việc thêm field vào JSON chỉ có ích khi collector và backend giữ lại field đó để tra cứu.

Trong phần mô tả ở PDF p.158, sách gọi Elasticsearch/Graylog là “central agent”, nhưng cần tách rõ collector và backend. Kubernetes không cung cấp sẵn một hệ thống cluster-level logging duy nhất: một lựa chọn thường gặp là agent chạy như DaemonSet trên mỗi node để đọc log container rồi gửi tới kho tập trung. Elasticsearch thường là nơi lưu và tìm log trong ELK; Logstash hoặc Fluent Bit làm khâu thu thập/xử lý, còn Kibana là giao diện truy vấn. Hãy xác định vai trò theo pipeline thực tế, không chỉ theo tên sản phẩm. [Tài liệu Kubernetes về logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/) mô tả các lựa chọn node agent, sidecar và ứng dụng tự đẩy log.

### Theo một log từ stdout tới ô tìm kiếm

Trong Kubernetes, luồng thường gặp là: ứng dụng ghi `stdout`/`stderr` → container runtime chuyển dòng log cho kubelet → kubelet quản lý file log trên node và xoay file → node agent đọc log → bộ lọc hoặc parser giữ, bổ sung hay loại field → backend lưu thành tài liệu có thể tìm → Kibana hiển thị kết quả. Đường dẫn cụ thể tùy cấu hình node và agent; Kubernetes mặc định lưu log Pod Linux dưới `/var/log/pods`, còn một số agent dùng các đường dẫn mount như `/var/log/containers`. Vì vậy, khi debug agent không đọc được log, hãy kiểm tra đường dẫn thực tế và quyền mount thay vì mặc định rằng mọi cluster dùng cùng một path. Kubelet chỉ giữ file log hiện hành theo chính sách xoay vòng; log của Pod bị xóa khỏi node hoặc file cũ bị thay thế không tự động trở thành bản lưu lâu dài. [Tài liệu Kubernetes](https://kubernetes.io/docs/concepts/cluster-administration/logging/) mô tả vai trò runtime, kubelet, node agent và các lựa chọn kiến trúc này.

Sách ghi `trace_id` và `span_id` vào log rồi dùng Kibana lọc log theo Trace ID. Hình minh họa tìm các field lồng như `Context.TraceID`/`Context.SpanID`, trong khi listing formatter cũng tạo field dạng `trace_id`/`span_id`. Đây là khác biệt về cách formatter và backend biểu diễn dữ liệu, không phải hai chuẩn tên field mà ứng dụng có thể trộn tùy ý. Hãy kiểm tra JSON thật sau khi agent parse và backend index, rồi chọn một schema ổn định, chẳng hạn hai field chuỗi `trace_id` và `span_id`. Parser phải giữ chúng đúng kiểu và đúng đường dẫn để truy vấn hoạt động. Nếu tên field bị đổi chữ hoa/thường, lồng vào object, hoặc bị loại trong pipeline, Kibana sẽ không tìm theo field path ta dự tính.

Trace ID là dữ liệu liên kết giữa các sự kiện telemetry. Propagator chuyển trace context qua metadata của lời gọi RPC để service nhận có thể tiếp tục trace; nó không tự chèn ID vào payload phản hồi gRPC. Muốn trả một request ID cho caller thì đó là quyết định riêng của API. Dù log ở hai service có chung Trace ID, chúng vẫn chỉ cho biết những sự kiện mà code đã ghi và pipeline đã chuyển tới backend; chúng không chứng minh toàn bộ thao tác nghiệp vụ đã commit.

### Retry, buffer và bảo mật ở chặng gửi log

Listing Fluent Bit trong sách đặt `Retry_Limit False`, bật TLS nhưng đặt `tls.verify Off`, và đưa thông tin xác thực của Elasticsearch vào cấu hình. Đây là cấu hình minh họa theo phiên bản, không phải bộ mặc định an toàn để mang nguyên vào production. `tls.verify` tắt khiến client không kiểm tra chứng thư server; TLS có mã hóa nhưng client không còn xác minh đúng danh tính đầu bên kia, nên có thể bị giả mạo trên đường truyền. Khi bật TLS, tài liệu Fluent Bit hiện hành mặc định bật xác minh chứng thư và yêu cầu luôn giữ xác minh trong production. Hãy tin cậy CA phù hợp, dùng hostname khớp chứng thư, và cấp credential qua cơ chế quản lý bí mật của môi trường với quyền ghi log tối thiểu; tránh chép password vào ConfigMap hay repository.

Retry vô hạn cũng không đồng nghĩa với lưu log bền vững. Nó chỉ yêu cầu Fluent Bit thử gửi lại khi output báo có thể retry. Dữ liệu đang chờ vẫn nằm trong buffer: cấu hình chỉ dùng memory dễ mất khi process hoặc node dừng; filesystem buffering giảm rủi ro nhưng cần đường dẫn lưu trữ, giới hạn dung lượng và chỗ đĩa còn trống. Nếu backend lỗi lâu, hàng đợi có thể tăng tới giới hạn; nếu retry bị giới hạn, chunk hết lượt có thể bị loại theo cấu hình. Vì thế hãy chọn chính sách backoff, retry, buffer và dead-letter theo mức độ quan trọng của log, rồi theo dõi backlog, số bản ghi bị drop và lỗi output. Log vận hành best-effort không nên được dùng thay cho một kênh audit cần bảo đảm lưu bền vững. Xem tài liệu Fluent Bit về [retry](https://docs.fluentbit.io/manual/administration/scheduling-and-retries), [buffering](https://docs.fluentbit.io/manual/data-pipeline/buffering) và [TLS](https://docs.fluentbit.io/manual/administration/transport-security).

## Theo một request từ handler tới database và payment

Giả sử `POST /orders/{id}` được nhận lúc `t=0 ms`. Tất cả con số dưới đây chỉ là dữ liệu minh họa để theo dấu các điểm đo, không phải benchmark. Request mất 158 ms ở phía service đặt hàng.

| Khoảng thời gian | Operation | Quan sát trong trace |
| --- | --- | --- |
| 0–158 ms | `orders-api` nhận và xử lý request | Span gốc của `POST /orders/{id}` |
| 12–20 ms | Đọc/ghi dữ liệu order | Span database 8 ms |
| 32–137 ms | Gọi payment client | Client span 105 ms |
| 41–129 ms | Payment service xử lý RPC | Server span 88 ms |
| 78–108 ms | Payment service ghi database | Span con 30 ms |

Trace cho thấy một phần lớn thời gian nằm quanh lời gọi payment, còn server-side span và database span chỉ giải thích một phần thời gian client span. Khoảng chênh 17 ms giữa client span và server span không thể tự gán hết cho mạng: nó còn có thể gồm queue, instrumentation, xử lý trước/sau handler hoặc khác biệt ranh giới đo. Ta dùng trace để khoanh vùng câu hỏi tiếp theo, rồi kiểm tra metric, log và dữ liệu provider.

Ở cửa sổ năm phút cùng endpoint, metric minh họa ghi 12.000 request, 120 lỗi, p95 khoảng 220 ms và p99 khoảng 850 ms. Con số này cho biết vấn đề rộng hơn request `ord-742`; nó không cho biết request nào bị lỗi. Một log có cấu trúc có thể ghi `payment.authorization` với `outcome=approved`, `duration_ms=87`, cùng trace/span ID của operation hiện tại. ID order chỉ xuất hiện ở log nếu chính sách cho phép, không dùng làm metric label.

Các phép đo này cũng phụ thuộc điểm đo. Nếu histogram bắt đầu ở handler, nó có thể gồm thời gian chờ middleware nhưng không gồm một phần việc sau khi response được gửi. Nếu client span và server span được tạo bởi instrumentation khác nhau, ranh giới bắt đầu/kết thúc cũng có thể khác. Ghi rõ operation và ranh giới đo trước khi so hai con số.

## Đọc ba tín hiệu mà không trộn câu hỏi

Khi dashboard báo p95 tăng, trước tiên metric cho biết phạm vi và thời điểm: service, route, kết quả và cửa sổ đo nào đang xấu. Sau đó trace của request đại diện giúp theo các span để tìm database, downstream call hoặc queue nào chiếm thời gian. Log cho biết mã trả về, quyết định nghiệp vụ và chi tiết lỗi đã được code chủ động ghi lại.

Đừng lấy một trace chậm để kết luận mọi request chậm. Đừng lấy metric tỷ lệ lỗi để suy ra order nào thất bại. Đừng xem log “provider accepted” như bằng chứng rằng toàn bộ transaction phía ứng dụng đã commit thành công. Mỗi tín hiệu là phép chiếu có giới hạn của hoạt động thật; kết hợp chúng bằng thời gian, route và context liên kết, rồi kiểm tra bản ghi có thẩm quyền khi quyết định liên quan đến trạng thái nghiệp vụ.

## Đổi một điều kiện: context bị bỏ trước lời gọi payment

Giữ nguyên mọi bước nhưng thay lời gọi `paymentClient.Authorize(ctx, request)` bằng một lời gọi dùng `context.Background()`. Request vẫn có thể tới payment service và được chấp nhận; thay đổi đó không tự hủy network call. Nhưng context có trace của request đặt hàng không còn đi vào lời gọi.

Nếu client instrumentation tạo span từ context mới, span payment có thể trở thành root hoặc thuộc một trace khác. Nếu client call chưa được instrument, trace đặt hàng có thể không có client span. Server payment vẫn có thể xử lý thành công và ghi log riêng. Database span của order vẫn nối đúng vì nó dùng context ban đầu.

Kết quả có thể là hai mảnh bằng chứng: trace order không có payment descendant, còn log payment cho biết đã nhận yêu cầu. Điều đó không mâu thuẫn. Nó chỉ cho thấy đường liên kết bị mất hoặc instrumentation chưa đủ. Truyền context hiện hành tới client, bật propagator/instrumentation phù hợp, rồi đối chiếu kết quả RPC và trạng thái nghiệp vụ thay vì kết luận payment chưa chạy.

## Span vắng mặt có nhiều nguyên nhân

Một span payment không xuất hiện trong giao diện có thể do code path chưa được instrument, context không được truyền hoặc inject/extract, exporter/collector không giao được dữ liệu, truy vấn đang lọc sai service/attribute, hoặc trace bị loại theo sampling. Dấu hiệu cụ thể giúp phân biệt: downstream tạo trace ID mới gợi ý boundary propagation; downstream có log nhưng không có span gợi ý instrumentation/export; cả trace không thấy ở backend còn có thể liên quan đến sampling hay pipeline.

Đó là các giả thuyết để kiểm tra, không phải kết luận chỉ từ một màn hình. Xác nhận thao tác đã được gọi bằng RPC result, log an toàn, metric và nguồn dữ liệu có thẩm quyền. Chỉ khi biết SDK sampling, propagation, collector và query đang hoạt động thế nào, ta mới thu hẹp được nguyên nhân.

## Sampling giảm chi phí nhưng không biến trace thành mẫu đầy đủ

Sampling chọn một phần trace để xuất hoặc giữ lại nhằm giới hạn CPU, network và storage. Head sampling quyết định sớm, trước khi biết toàn bộ trace có lỗi hay latency cao không. Tail sampling có thể đợi thấy nhiều span rồi chọn theo lỗi hoặc độ trễ, nhưng cần bộ xử lý giữ trạng thái và đủ tài nguyên.

Nếu head sampler giữ 5% trace theo một chính sách thống nhất, giao diện chỉ đại diện cho phần được giữ. “Không thấy trace” không có nghĩa request không xảy ra. Nếu backend suy ra tỷ lệ request bằng cách đếm trace đã sample, kết quả chỉ đúng dưới những giả định về chính sách sample; dùng counter/histogram cho số tổng hợp thường rõ hơn. Tài liệu [sampling của OpenTelemetry](https://opentelemetry.io/docs/concepts/sampling/) mô tả trade-off giữa head và tail sampling.

Sampling một trace nhất quán thường chọn trace trước khi xét các span con; một span đơn lẻ thiếu trong trace đang được giữ thường cần kiểm tra thêm instrumentation, propagation hoặc export. Đừng gộp mọi trường hợp “thiếu span” thành sampling. Ngược lại, việc trace hiển thị đầy đủ không chứng minh mọi function, log hoặc request trong toàn service đều đã được instrument.

## Pipeline telemetry cũng có thể mất hoặc làm chậm dữ liệu

Ứng dụng có thể tạo record nhưng handler không ghi, buffer đầy, exporter lỗi, mạng gián đoạn, collector quá tải hoặc backend không lưu do policy/retention. Log stdout trong Kubernetes có thể được runtime ghi ra file rồi agent thu thập; đó là một pipeline nhiều tầng, không phải đường ghi trực tiếp và bền vững tới backend. Trace/metric dùng batch exporter cũng có thể cần shutdown có deadline để gửi phần dữ liệu còn trong hàng đợi.

Vì vậy, theo dõi cả chính pipeline: số record bị drop, exporter error, queue/buffer, collector health, dung lượng, retention và độ trễ ingest. Nếu backend telemetry gặp sự cố, phần lớn ứng dụng không nên treo request nghiệp vụ vô hạn chỉ để ghi log; đồng thời sự kiện kiểm toán bắt buộc có thể cần một cơ chế bền vững riêng thay vì dựa vào debug log best-effort. Bài [Context trong Go](/vi/notes/go/context/) và bài [quản lý kết nối database](/vi/notes/go/sql-connections-context-and-resource-ownership/) giải thích thêm cách đặt deadline cho operation; ngân sách telemetry cũng cần được chọn có chủ đích.

## Thiết kế instrumentation quanh điều muốn biết

Trước khi thêm field hoặc span, viết câu hỏi chẩn đoán bằng một câu cụ thể. Nếu câu hỏi là “route nào có tỷ lệ lỗi tăng?”, metric cần route template và nhóm kết quả hữu hạn. Nếu là “request này chờ provider bao lâu?”, cần client span có context liên kết. Nếu là “provider trả mã nào?”, log có event rõ và field đã được kiểm duyệt.

Mỗi tín hiệu nên có tên và đơn vị ổn định, một owner, giới hạn kích thước/cardinality, thời hạn giữ và cách phát hiện lỗi xuất dữ liệu. Cấu hình ở ranh giới khởi động; truyền context dọc call chain; dùng instrumentation thư viện khi nó ghi đúng operation; thêm span thủ công khi một ranh giới nghiệp vụ còn thiếu. Đây là cách giữ telemetry hữu ích mà không biến code thành danh sách field để thỏa dashboard.

## Tự kiểm tra: trace order không có payment span

Trace của order có HTTP span 158 ms và database span 8 ms nhưng không có payment span. Một log từ payment service cho biết yêu cầu `ord-742` đã được chấp nhận. Ta có thể kết luận điều gì?

**Lời giải:** Không thể kết luận payment chưa được gọi. Log cho thấy payment service đã quan sát một sự kiện, nhưng nếu log chưa được xác thực hoặc không cùng correlation ID thì cần đối chiếu thêm. Trace thiếu span có thể do context bị thay, propagator không inject/extract, client chưa instrument hoặc pipeline bỏ dữ liệu. Kiểm tra kết quả RPC, trace ID trong log hai service, cấu hình instrumentation và trạng thái thanh toán có thẩm quyền. Nếu payment log thuộc trace ID khác, đó là bằng chứng về việc mất liên kết, không phải bằng chứng request không chạy.

## Nguồn và phạm vi của bài

Nền tảng ví dụ đến từ *gRPC Microservices in Go*, chương 9, PDF pp. 170–191: trace và span cho PlaceOrder; metrics, SLI/SLO và percentile; log event có field; liên kết Trace ID/Span ID; pipeline thu log theo node/cluster; cùng giao diện Jaeger, Prometheus, Elasticsearch và Kibana. Các con số trong ví dụ của bài này là dữ liệu minh họa mới, không phải benchmark của sách. Ở p.184, lời văn nói request rate là 6 lần/giây nhưng Figure 9.14 hiển thị khoảng 0,15 request/giây trong bảng; hai giá trị không khớp, nên bài không lặp lại con số cụ thể của sách.

Sách dùng `logrus` và các phiên bản OpenTelemetry, Jaeger, Fluent Bit, Elasticsearch, Kibana cùng cấu hình Kubernetes cụ thể ở thời điểm xuất bản. Sơ đồ gợi ra các lớp trace, metric và log nhưng phần diễn giải có chỗ nhập nhằng: Jaeger là nền tảng truy vấn trace và có thể cung cấp SPM bằng cách tổng hợp span; Prometheus-compatible backend lưu metric; Elasticsearch thường lưu log, Kibana truy vấn chúng. Tương tự, agent thu log trên node khác với backend nhận và lưu log. Cassandra có thể là kho trace của Jaeger, không phải vì vậy mà trở thành metric store như cách p.160 diễn đạt. Bài giữ vai trò của từng lớp, không coi đây là bộ sản phẩm duy nhất hay coi tên exporter, cổng, Helm chart và API trong ví dụ cũ là cấu hình hiện hành. Đối chiếu thêm [Go `log/slog`](https://pkg.go.dev/log/slog), [OpenTelemetry Go](https://opentelemetry.io/docs/languages/go/), [trace signal](https://opentelemetry.io/docs/concepts/signals/traces/), [metrics signal](https://opentelemetry.io/docs/concepts/signals/metrics/), [context propagation](https://opentelemetry.io/docs/concepts/context-propagation/), [Prometheus histograms](https://prometheus.io/docs/practices/histograms/), [Google SRE service objectives](https://sre.google/sre-book/service-level-objectives/), [Kubernetes logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/), [Fluent Bit Elasticsearch output](https://docs.fluentbit.io/manual/data-pipeline/outputs/elasticsearch), [Fluent Bit retry](https://docs.fluentbit.io/manual/administration/scheduling-and-retries), [Fluent Bit buffering](https://docs.fluentbit.io/manual/data-pipeline/buffering), [Fluent Bit TLS](https://docs.fluentbit.io/manual/administration/transport-security), [Elasticsearch TLS verification](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/security-settings), [Jaeger architecture](https://www.jaegertracing.io/docs/latest/architecture/), [Jaeger SPM](https://www.jaegertracing.io/docs/latest/architecture/spm/), [Jaeger Cassandra storage](https://www.jaegertracing.io/docs/latest/storage/cassandra/) và [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). Các tài liệu này được đọc để kiểm tra API, vai trò thành phần và giới hạn được trích; chúng không phải một cuộc audit toàn bộ OpenTelemetry hay bảo đảm mọi backend dùng cùng policy.

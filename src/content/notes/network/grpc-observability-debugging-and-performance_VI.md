---
title: "Quan sát và chẩn đoán gRPC"
category: "Network"
tags: ["grpc", "observability", "tracing", "metrics", "performance"]
description: "Đọc latency, trace, metrics và payload ở đúng ranh giới để tìm RPC chậm; phân biệt thời gian client, server và handler, rồi đo hiệu năng theo workload thật."
updated: 2026-11-28
translationKey: "network/grpc-observability-debugging-and-performance"
---

Một service gọi `GetOrder` tới service Đơn hàng. Người dùng chờ 530 ms rồi nhận kết quả. Con số đó báo rằng operation chậm, nhưng chưa cho biết 530 ms nằm ở client, proxy, hàng đợi server, handler hay database.

Để tìm nguyên nhân, ta cần nối ba góc nhìn. **Metric** cho biết hiện tượng xảy ra với bao nhiêu request và phân bố độ trễ ra sao. **Trace** lần theo một request qua các service và dependency. **Log** ghi những sự kiện có ý nghĩa mà code chủ động phát ra. Với gRPC, cần thêm một câu hỏi riêng: mỗi điểm đo bắt đầu và kết thúc ở đâu? Client RPC, server transport và hàm handler không đo cùng một đoạn.

Bài này tập trung vào quan sát và chẩn đoán riêng cho RPC gRPC. Các khái niệm chung về [log, trace và metric trong Go](/vi/notes/go/logging-tracing-metrics-in-go/) đã có bài riêng; ở đây ta dùng chúng để tìm một RPC chậm, kiểm tra kích thước message và hiểu benchmark gRPC đang đo điều gì.

## Latency của RPC là triệu chứng, chưa phải chẩn đoán

Giả sử dashboard báo p95 của `orders.v1.OrderService/GetOrder` tăng từ 90 ms lên 520 ms. Ta biết phần lớn request trong nhóm đang xét chậm hơn trước. Ta chưa biết một request cụ thể chậm ở đâu, và cũng chưa biết handler chạy 520 ms.

Thời gian nhìn từ ứng dụng có thể chứa nhiều đoạn: client chờ chọn subchannel, gửi request, mạng và proxy chuyển tiếp, server nhận và giải mã message, chờ được xử lý, chạy handler cùng các dependency, rồi mã hóa và gửi response. Với một RPC unary tuần tự, ta có thể hình dung gần đúng các đoạn như tổng thời gian. Với streaming, các bước có thể chồng lấn theo từng message, nên không thể cộng mọi khoảng như thể cả stream là một lần gọi tuần tự.

Hãy bắt đầu bằng cách xác định phép đo nào đang tăng: client latency, server call duration, handler duration, queue wait hay dependency span. Chỉ sau đó mới đặt giả thuyết về nguyên nhân.

## Xác định ranh giới của từng phép đo

Một **span** có thời điểm bắt đầu, kết thúc và operation mà nó đại diện. Client span thường mô tả lời gọi đi từ ứng dụng client tới khi lời gọi kết thúc theo instrumentation. Server span mô tả phía server nhận và xử lý RPC theo ranh giới của thư viện. Handler span, nếu ứng dụng tự đo, bao quanh phần code nghiệp vụ sau khi handler bắt đầu.

Các ranh giới này không giống nhau. Client span có thể gồm thời gian chọn đường, chờ kết nối, proxy và phản hồi về client. Server call span có thể bắt đầu trước khi hàm handler chạy và kết thúc sau khi response được gửi. Handler span thường không gồm thời gian trước lúc ứng dụng gọi vào handler. Vì vậy, hai span lệch nhau không tự chứng minh phần chênh là “network latency”. Nó có thể gồm queue, proxy, decode, instrumentation, encode hoặc những cách định nghĩa ranh giới khác nhau.

Trước khi so hai con số, ghi rõ tên operation, phía đo, lúc bắt đầu, lúc kết thúc và dữ liệu đã gồm retry hay chưa. Nếu không, ta có thể lấy một phép đo rộng so với một phép đo hẹp rồi kết luận sai về nơi tiêu tốn thời gian.

## Trace nối một lời gọi qua client, server và dependency

Một trace giúp ta theo một RPC qua các span liên quan. Ứng dụng cần truyền context từ request cha vào client gRPC; instrumentation ở client ghi span gọi ra và truyền trace context qua metadata; server instrumentation đọc context đó rồi tạo span phía server. Nếu server gọi database hay một service khác với cùng context, các span tiếp tục thành một cây.

Hình 9.2 trong sách minh họa các tag RPC nhưng dùng cách đặt tên cũ và đặt `span.kind` như một cặp key/value. Theo semantic conventions gRPC hiện hành, span dùng `rpc.system.name = "grpc"`, tên method nằm ở `rpc.method`, còn `CLIENT` hoặc `SERVER` là **span kind** của chính span chứ không phải attribute thông thường. Instrumentation thường thêm `rpc.status_code` để phân biệt kết quả. Khi đọc trace từ hệ thống khác phiên bản, hãy kiểm tra convention và phiên bản instrumentation thay vì giả định tên trong hình vẫn là chuẩn hiện tại. [Quy ước OpenTelemetry cho gRPC](https://opentelemetry.io/docs/specs/semconv/rpc/grpc/) liệt kê các field và span kind này.

```text
Order API request
└─ gRPC client: GetOrder
   └─ gRPC server: GetOrder
      ├─ Order handler
      └─ Database query
```

Cây này cho biết instrumentation ghi nhận quan hệ giữa các operation. Nó không bảo đảm mọi dòng code đều có span. Một đoạn không được instrument sẽ không hiện ra; context bị thay bằng context mới có thể làm mất quan hệ cha–con; exporter hoặc collector lỗi cũng có thể khiến span không tới backend. Việc không thấy span không chứng minh request chưa chạy.

Khi thêm span thủ công, đặt nó quanh một operation mà người vận hành cần phân biệt: chờ slot, gọi provider, query database hoặc chuyển đổi dữ liệu lớn. Không tạo span cho từng dòng code nếu điều đó không trả lời thêm câu hỏi nào. Bài Go về tracing giải thích sampling và context propagation; bài này áp dụng chúng vào biên RPC.

## Client duration và server duration trả lời hai câu hỏi khác nhau

gRPC định nghĩa các phép đo theo ranh giới khác nhau. Trong bộ OpenTelemetry metrics của gRPC-Go, `grpc.client.call.duration` hướng tới thời gian gRPC hoàn tất một call theo góc nhìn ứng dụng; `grpc.client.attempt.duration` đo một attempt và gồm cả thời gian chọn subchannel; `grpc.server.call.duration` đo call từ góc nhìn transport phía server. Tên metric và khả năng bật chúng phụ thuộc instrumentation/package/version đang dùng, vì vậy hãy xác nhận tài liệu của đúng phiên bản được pin.

| Phép đo | Nhìn từ đâu? | Câu hỏi phù hợp |
| --- | --- | --- |
| Client call duration | Toàn lời gọi mà ứng dụng client quan sát | Người gọi chờ bao lâu đến khi call kết thúc? |
| Client attempt duration | Một lần thử cụ thể, gồm chọn subchannel | Một attempt tốn bao lâu và có thêm attempt nào không? |
| Server call duration | Transport phía server | Server nhận call và hoàn tất response trong bao lâu? |
| Handler span | Code ứng dụng sau khi handler bắt đầu | Phần xử lý nghiệp vụ được đo mất bao lâu? |

Nếu client mất 530 ms còn server call mất 420 ms, 110 ms còn lại không tự động là network. Có thể có thời gian ở phía client trước khi server nhận request, proxy queue, thời gian sau khi server hoàn tất hoặc khác biệt ranh giới instrumentation. Dùng trace và các span tại điểm cần đo để chia nhỏ câu hỏi.

## Hàng đợi có thể nằm trước handler

gRPC chạy trên HTTP/2, nơi một connection mang nhiều stream nhưng có giới hạn đồng thời. Khi các stream đang hoạt động chạm giới hạn, call mới có thể đợi phía client trước khi được gửi. Sau khi server nhận RPC, call cũng có thể chờ admission limit, semaphore, worker, goroutine scheduling hoặc connection pool của database trước khi handler tiến tiếp.

Một server span dài cùng handler span ngắn là dấu hiệu đáng điều tra, nhưng chưa đủ để phân biệt scheduler queue với admission queue hay thời gian decode. Hãy đặt thêm phép đo hẹp tại ranh giới ứng dụng: thời gian đợi semaphore, số request đang đợi, thời gian chờ DB connection, số worker bận và độ sâu queue. Mỗi metric phải đo đúng operation; số request đang chạy không giống số request đang đợi.

Không tạo thêm nhiều `ClientConn` ngay khi thấy latency cao. Trước hết xác nhận call có chờ ở client, server hay dependency; channel pooling có chi phí bộ nhớ, kết nối và cấu hình, còn cách khắc phục phụ thuộc tải và giới hạn của phiên bản. Streaming dài có thể giữ slot lâu và gắn với một backend tới khi stream kết thúc; xem thêm [streaming và backpressure](/vi/notes/network/grpc-streaming-and-backpressure/) và [channel, resolution và load balancing](/vi/notes/network/grpc-channels-resolution-and-load-balancing/).

## Metrics cho biết hiện tượng rộng đến đâu

Trace giúp lần theo một request; histogram metric cho ta phân bố trên nhiều request. Theo từng phương thức RPC, theo dõi số call, latency histogram, status code và kích thước message ở client/server nếu instrumentation hỗ trợ. Từ các histogram phù hợp, ta có thể tính request rate, tỷ lệ lỗi và percentile trong một cửa sổ thời gian.

**Mean** có thể che khuất nhóm request rất chậm. Nếu 99 request mất 20 ms và một request mất 2 giây, mean tăng nhưng không diễn tả rõ trải nghiệm của nhóm gần như luôn nhanh hay tail rất chậm. p50 mô tả điểm giữa; p95 và p99 cho biết phần đuôi. Hãy ghi rõ cửa sổ, method, status và nhóm traffic đang được tổng hợp.

Metric dùng để phát hiện phạm vi, không để tìm một order cụ thể. Thuộc tính phù hợp thường là method đã khai báo, target/service có số lượng giới hạn và status code. Không thêm `order_id`, `user_id`, trace ID hay giá trị tùy ý thành label: mỗi giá trị mới có thể tạo một chuỗi thời gian riêng, làm tăng bộ nhớ, chi phí lưu trữ và độ khó truy vấn. Dùng trace hoặc log có chính sách dữ liệu phù hợp để tìm một operation cụ thể.

## Phân biệt một call với nhiều attempt

Một logical call có thể có nhiều attempt nếu retry policy cho phép. Metric per-call trả lời thời gian người gọi đã chờ toàn bộ operation; metric per-attempt cho biết từng lần gửi mất bao lâu. Nếu chỉ nhìn latency attempt thành công cuối cùng, ta có thể bỏ sót các lần trước đã lỗi và thời gian backoff. Nếu chỉ nhìn call duration, ta không biết nó chứa bao nhiêu attempt.

Ví dụ một call bắt đầu lúc 0 ms, attempt đầu thất bại ở 100 ms, client chờ backoff 80 ms rồi attempt thứ hai thành công sau 250 ms. Call duration xấp xỉ 430 ms; attempt thành công mất 250 ms. Chênh lệch 180 ms đến từ attempt trước và thời gian giữa các attempt. Cách đặt mốc chính xác tùy instrumentation, nhưng câu hỏi per-call và per-attempt vẫn khác nhau.

Đối chiếu với [deadline, cancellation và retry trong gRPC](/vi/notes/network/grpc-deadlines-cancellation-and-retries/). Retry có thể tăng tải lên server và làm một call trông chậm hơn dù attempt cuối nhanh; hãy theo dõi status, số attempt và deadline cùng nhau. Đừng coi retry là miễn phí hoặc suy ra write chưa commit chỉ từ client timeout.

## Gắn instrumentation ở biên gRPC trong Go

Instrumentation nên được cài ở nơi khởi tạo client và server, cùng các provider/exporter của service. Ví dụ sau là mảnh cấu hình: các provider, TLS credentials và propagator được tạo ở composition root; imports và shutdown đã lược để tập trung vào điểm gắn handler.

```go
clientHandler := otelgrpc.NewClientHandler(
    otelgrpc.WithTracerProvider(tracerProvider),
    otelgrpc.WithMeterProvider(meterProvider),
    otelgrpc.WithPropagators(propagators),
)

conn, err := grpc.NewClient(
    target,
    grpc.WithTransportCredentials(credentials),
    grpc.WithStatsHandler(clientHandler),
)
if err != nil {
    return err
}

serverHandler := otelgrpc.NewServerHandler(
    otelgrpc.WithTracerProvider(tracerProvider),
    otelgrpc.WithMeterProvider(meterProvider),
    otelgrpc.WithPropagators(propagators),
)
server := grpc.NewServer(grpc.StatsHandler(serverHandler))
```

Client handler tạo telemetry quanh các RPC đi ra; server handler làm tương tự cho RPC đi vào. Propagator nối trace context qua ranh giới process. `google.golang.org/grpc/stats/opentelemetry` là instrumentation metrics do gRPC-Go cung cấp; nó không tự thay thế việc tạo span và truyền trace context. Handler `otelgrpc` của OpenTelemetry contrib có thể instrument trace và metrics. Hãy chọn rõ thành phần nào phát từng tín hiệu; nếu bật cả hai đường metrics, kiểm tra các metric bị trùng để tránh ghi nhận hoặc đếm hai lần. API và metric hỗ trợ còn tùy phiên bản đã pin.

Gắn handler chưa đủ nếu `MeterProvider` hay `TracerProvider` chưa được nối với SDK/exporter. Khi đó API có thể hoạt động nhưng dữ liệu không được xuất tới nơi cần xem. Khởi tạo một lần ở startup, gắn resource như service name/version/environment, flush có giới hạn khi shutdown, và kiểm tra riêng rằng client lẫn server đều phát tín hiệu. Provider ở pp.180–181 của sách cũng gắn service, environment và `ID`; resource nên mô tả service hoặc instance ổn định, còn mã của từng request thuộc span/log theo chính sách dữ liệu. Bài [observability trong Go](/vi/notes/go/logging-tracing-metrics-in-go/) giải thích ranh giới đó và tên thuộc tính OpenTelemetry hiện hành; bài [khởi động và wiring dependency](/vi/notes/go/config-startup-wiring-and-cleanup/) nói thêm về vòng đời thành phần ở composition root.

## Chọn thuộc tính giúp so sánh mà không làm nổ cardinality

Một metric `grpc.client.call.duration` có thể mang method, target và status. Các trường này giúp so `GetOrder` với `CreateOrder`, nhưng target phải đủ ổn định và method không được thay bằng chuỗi tự do do caller cung cấp. Thư viện gRPC-Go cảnh báo việc cho phép quá nhiều tên method tùy ý có thể làm tăng cardinality và ảnh hưởng bộ nhớ hoặc hiệu năng.

Trace có thể chứa nhiều thuộc tính hơn metric vì nó thường được lấy mẫu và truy vấn theo một operation, nhưng nó vẫn đi qua exporter, collector và nơi lưu trữ. Chỉ ghi các field cần để chẩn đoán; không đưa token, dữ liệu cá nhân hoặc nội dung request nhạy cảm vào span. Metrics, traces và logs đều cần chính sách dữ liệu, nhưng hậu quả cardinality không giống nhau ở cả ba tín hiệu.

## Payload size ảnh hưởng truyền tải và xử lý

Protobuf encode message thành bytes; gRPC đóng khung message và gửi qua HTTP/2. Một payload lớn tốn CPU serialize/deserialize, có thể tốn CPU nén/giải nén, cần bộ nhớ để giữ request/response và chiếm băng thông. Nếu client gửi nhiều message trên stream, hãy nhìn tổng bytes và tốc độ phát, không chỉ kích thước của một message.

Trong gRPC-Go stats, `Length` là kích thước payload chưa nén và không gồm framing; `CompressedLength` là kích thước payload sau nén nhưng vẫn không gồm framing; `WireLength` gồm payload nén cùng gRPC framing nhưng không gồm HTTP/2 framing. Các số này trả lời những câu hỏi khác nhau: dung lượng dữ liệu ứng dụng, hiệu quả nén hay gần với lượng bytes gRPC gửi. Chúng không nhất thiết bằng bytes trên mạng do còn header/frame HTTP/2, TLS record và TCP/IP overhead.

Nén có thể giảm bytes nhưng tăng CPU, và dữ liệu đã nén thường giảm được ít hơn. Đo ở workload thật trước khi bật nén mặc định cho mọi method. Nếu người dùng cần lấy một danh sách rất lớn, pagination hoặc streaming theo chunk có giới hạn có thể phù hợp hơn một message đơn khổng lồ; phải cân nhắc memory, thời gian giữ stream, thứ tự, backpressure và khả năng khôi phục khi stream lỗi.

## Message limit và flow control bảo vệ các tài nguyên khác nhau

Giới hạn kích thước message là ngưỡng chấp nhận cho một message. Flow control HTTP/2 giới hạn dữ liệu đang được gửi trong connection/stream dựa trên credit của receiver. Giới hạn message không điều tiết tốc độ toàn stream; flow control không làm một message lớn trở thành nhỏ hay đảm bảo handler có đủ bộ nhớ để giữ nhiều message.

Trong tài liệu gRPC-Go hiện hành, giới hạn mặc định cho message nhận là 4 MiB ở phía client và server; mặc định gửi lớn hơn nhiều, thường tới `math.MaxInt32`. API cho phép cấu hình riêng `MaxCallRecvMsgSize`, `MaxCallSendMsgSize`, `MaxRecvMsgSize` và `MaxSendMsgSize`. Đây là chi tiết implementation theo phiên bản, không phải giới hạn chung của giao thức gRPC hay mọi ngôn ngữ.

Tăng receive limit có nghĩa là một peer có thể yêu cầu service giải mã và giữ message lớn hơn. Giới hạn phải dựa trên contract, memory budget, số call đồng thời và quyền của caller. Đặt rõ ngưỡng ở cả hai phía giao tiếp, kiểm tra lỗi vượt ngưỡng, và đo phân bố message size. Với streaming, flow control, application queue và giới hạn message vẫn là ba thứ cần xem riêng; xem [flow control và backpressure](/vi/notes/network/grpc-streaming-and-backpressure/).

## Benchmark chỉ có ý nghĩa trong workload đã đo

Một con số benchmark chỉ trả lời câu hỏi cho cấu hình tạo ra nó. Kết quả thay đổi theo payload, unary hay streaming, số client, số channel, số request đồng thời, TLS, compression, phần cứng, network, phiên bản gRPC/protobuf và việc client hay server bị nghẽn trước.

Trước khi so hai bản, cố định cách sinh traffic và khai báo những điều kiện trên. Warm up kết nối và runtime; đo median cùng tail latency, throughput và lỗi; kiểm tra CPU, memory, network và queue để biết benchmark bị giới hạn ở đâu. Chạy đủ lâu để thấy ổn định và lặp lại nhiều lần. Nếu benchmark dùng payload nhỏ, không dùng nó để dự đoán message lớn; nếu đo một client đơn lẻ, không dùng để kết luận scalability.

Bộ benchmark chính thức của gRPC tách các kịch bản như latency khi chỉ một client gửi tuần tự, QPS với nhiều channel và số request đồng thời, cùng throughput mỗi server core. Chính cách họ tách kịch bản cho thấy “gRPC nhanh bao nhiêu?” chưa phải một câu hỏi đủ cụ thể. Đo cùng workload của hệ thống trước khi chọn streaming, channel pool, compression hoặc tăng message limit.

## Trace một RPC chậm do queue phía server

Giả sử client gọi `GetOrder(ord-742)` và ghi nhận 530 ms. Thời gian dưới đây là dữ liệu minh họa mới để theo dõi luồng; không phải benchmark hay số đo mặc định của gRPC.

| Thời điểm | Quan sát | Thời lượng |
| --- | --- | ---: |
| 0 ms | Client bắt đầu call | — |
| 80 ms | Server transport nhận request; server call span bắt đầu | 80 ms từ client start |
| 220 ms | Hàm handler bắt đầu sau một hàng đợi admission | 140 ms từ lúc server nhận |
| 300 ms | Query database kết thúc | 80 ms trong handler |
| 420 ms | Handler hoàn tất | 200 ms tổng |
| 500 ms | Server call kết thúc sau encode/send | 420 ms từ server receive |
| 530 ms | Client nhận kết quả và call kết thúc | 530 ms tổng |

Trace cho thấy handler span dài 200 ms, trong đó database span chiếm 80 ms. Server call kéo dài 420 ms. Khoảng 140 ms từ lúc server nhận đến khi handler bắt đầu gợi ý việc chờ trước handler, nhưng tự nó chưa nói đó là semaphore, worker, scheduler hay middleware. Metric queue-wait được đặt ngay ở admission boundary cho thấy 125 ms nằm trong hàng chờ; phần còn lại cần điều tra theo đúng điểm đo.

Client call dài hơn server call 110 ms. Khoảng đó có thể gồm thời gian client chọn đường/gửi, proxy và response quay về, cũng như chênh lệch ranh giới measurement. Ta không gọi toàn bộ nó là network latency. Khi giảm được queue admission, nếu các đoạn khác giữ nguyên, call có thể giảm xấp xỉ phần queue đã loại bỏ; xác nhận điều đó bằng trace và histogram mới thay vì suy ra từ một request.

## Đổi một điều kiện: hàng chờ admission biến mất

Giữ nguyên client, payload, database và handler. Chỉ thay một điều kiện: service trước đây phải đợi slot admission 125 ms, còn sau khi sửa giới hạn concurrency/worker thì thời gian chờ đo được gần 0.

Nếu những đoạn còn lại không đổi, server call và client call nên giảm gần 125 ms. Query database vẫn mất 80 ms; handler vẫn cần thời gian còn lại; lỗi không biến mất nếu bottleneck thực là database. Nếu latency không giảm dù queue-wait đã giảm, hãy kiểm tra span khác, CPU, lock, retries, payload decode hoặc proxy. Một lần thay đổi điều kiện giúp kiểm tra causal hypothesis tốt hơn việc tăng channel hay thread rồi nhìn một con số tổng hợp.

Việc nâng concurrency không luôn làm nhanh hơn. Nhiều request đồng thời có thể làm tranh chấp CPU, lock hoặc connection pool nặng hơn. Hãy đo queue wait cùng số request đang chạy, tài nguyên dependency và tail latency trước/sau thay đổi.

## Tự kiểm tra: client latency có phải handler duration không?

Client đo một call mất 480 ms. Server call metric ghi 360 ms, handler span ghi 190 ms, trong đó database span là 150 ms. Ta có thể nói handler chạy 480 ms không?

**Lời giải:** Không. 480 ms là thời gian client quan sát toàn bộ call theo ranh giới instrumentation client. 360 ms là call ở phía transport server; 190 ms là đoạn code handler đã đo; 150 ms là child span database. Phần chênh lệch giữa các mốc có thể nằm ở client selection, proxy, chờ trước handler, response, encode/decode hoặc instrumentation boundary. Muốn phân biệt, đặt span/metric ở queue và điểm cần kiểm tra; không gán toàn bộ chênh lệch cho network hay handler.

## Nguồn sách và phần được giữ lại

Chương 9, *gRPC Microservices in Go*, PDF pp.170–191 trình bày trace/span của lời gọi qua nhiều service, metric và percentile, log theo node/cluster, OpenTelemetry instrumentation, giao diện monitoring, trace waterfall và các cách truy vấn log theo Trace ID. Bài này giữ cơ chế RPC-specific: ranh giới client/server, client call so với attempt, gắn instrumentation Go, payload measurement, message limits, queueing và benchmark.

Các trang chung về ý nghĩa của trace, metric, log, sampling, context propagation, cardinality, pipeline thu thập log và dữ liệu nhạy cảm đã được giải thích trong [bài observability cho Go](/vi/notes/go/logging-tracing-metrics-in-go/), nên ở đây chỉ nối chúng vào tình huống gRPC. Ví dụ `logrus`, API OpenCensus, phiên bản Jaeger/Prometheus/Elasticsearch/Kibana, cổng, Helm chart và cấu hình Kubernetes trong sách được xem là ảnh chụp theo thời điểm xuất bản; bài giữ vai trò của các lớp và đối chiếu API hiện hành thay vì sao chép lệnh deploy cũ.

## Tài liệu đối chiếu

- [gRPC OpenTelemetry Metrics](https://grpc.io/docs/guides/opentelemetry-metrics/)
- [gRPC Performance Best Practices](https://grpc.io/docs/guides/performance/)
- [gRPC Compression](https://grpc.io/docs/guides/compression/)
- [gRPC Flow Control](https://grpc.io/docs/guides/flow-control/)
- [gRPC Benchmarking](https://grpc.io/docs/guides/benchmarking/)
- [gRPC-Go OpenTelemetry instrumentation](https://pkg.go.dev/google.golang.org/grpc/stats/opentelemetry)
- [gRPC-Go stats package](https://pkg.go.dev/google.golang.org/grpc/stats)
- [OpenTelemetry gRPC instrumentation for Go](https://pkg.go.dev/go.opentelemetry.io/contrib/instrumentation/google.golang.org/grpc/otelgrpc)
- [OpenTelemetry Collector architecture](https://opentelemetry.io/docs/collector/architecture/)
- [OpenTelemetry Resource model](https://opentelemetry.io/docs/specs/otel/resource/)
- [gRPC-Go message size options](https://pkg.go.dev/google.golang.org/grpc)
- [OpenTelemetry RPC metric conventions](https://opentelemetry.io/docs/specs/semconv/rpc/rpc-metrics/)
- [OpenTelemetry gRPC semantic conventions](https://opentelemetry.io/docs/specs/semconv/rpc/grpc/)
- [Protobuf Encoding](https://protobuf.dev/programming-guides/encoding/)
- [gRPC HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)

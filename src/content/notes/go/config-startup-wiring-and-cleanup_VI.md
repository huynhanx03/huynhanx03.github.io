---
title: "Khởi động ứng dụng Go: cấu hình, lắp dependency và dọn dẹp"
category: "Go"
tags: ["golang", "configuration", "startup", "dependency-injection", "secrets", "lifecycle"]
description: "Theo một dịch vụ từ lúc đọc cấu hình đến khi resource thứ ba khởi tạo thất bại để hiểu composition root, giới hạn của init và cleanup ngược thứ tự."
updated: 2026-11-08
translationKey: "go/config-startup-wiring-and-cleanup"
---

Một dịch vụ cần đọc cấu hình, mở database, tạo HTTP client thanh toán, rồi tạo Kafka producer trước khi nhận request. Nếu Kafka không kết nối được, database và client đã tạo vẫn đang chiếm tài nguyên. Nếu cấu hình sai chỉ được phát hiện sau khi mở database, ứng dụng đã làm việc không cần thiết. Nếu token xuất hiện trong log, lỗi chẩn đoán có thể thành sự cố bảo mật.

Khởi động ứng dụng cũng là một quy trình có thứ tự, có lỗi và có quyền sở hữu tài nguyên. Ta sẽ theo dịch vụ qua ba ranh giới: đọc và kiểm tra cấu hình; tạo dependency tại một điểm nhìn thấy được; dọn thứ đã tạo nếu bước sau thất bại. Bài này nối với [cách lắp dependency tại composition root](/vi/notes/go/consumer-interfaces-and-dependency-wiring/), [factory và resource](/vi/notes/go/factories-and-resource-construction/), cùng [vòng đời và state toàn cục](/vi/notes/go/singletons-global-state-and-lifetime/).

## 1. Khởi động là quy trình có thể thất bại

Giả sử dịch vụ `orders` cần ba dependency bắt buộc:

1. Database lưu đơn hàng.
2. HTTP client gọi nhà cung cấp thanh toán.
3. Kafka producer phát sự kiện đơn hàng.

Ứng dụng chỉ nên nhận traffic khi những điều kiện nó coi là bắt buộc đã sẵn sàng. Nhưng cấu hình có thể sai, thông tin xác thực bị thiếu, database không phản hồi, hoặc Kafka từ chối kết nối.

| Giai đoạn | Kết quả | Resource ứng dụng đang sở hữu |
| --- | --- | --- |
| Đọc và validate cấu hình | Hợp lệ | Chưa có |
| Mở database | Thành công | Database |
| Tạo payment client | Thành công | Database, payment client |
| Tạo Kafka producer | Thất bại | Database, payment client |
| Xử lý lỗi | Trả lỗi khởi động | Đóng payment client rồi database |

Trước khi viết code, cần trả lời hai câu hỏi: “bước tiếp theo cần gì?” và “nếu bước ấy lỗi, ai đóng những gì đã tạo?”. Đặt cả hai câu trả lời ở điểm lắp ứng dụng giúp thứ tự startup không bị giấu trong package khác.

## 2. Config là dữ liệu đã được đọc và kiểm tra

Cấu hình có thể đến từ biến môi trường, file, flag dòng lệnh hoặc hệ thống cấp secret. Hãy chọn nguồn và quy tắc ưu tiên rõ ràng; không có thứ tự mặc định phù hợp với mọi ứng dụng.

~~~go
type Config struct {
    HTTPPort     int
    DatabaseDSN  string
    PaymentToken string
    KafkaBrokers []string
}
~~~

`Config` chỉ giữ dữ liệu. Theo quy ước của dự án này, nó không tự đọc môi trường, mở kết nối, gọi dịch vụ hoặc chứa quy tắc nghiệp vụ. Hàm ở ranh giới startup đọc và phân tích đầu vào; validation kiểm tra điều kiện trước khi mở resource.

Pipeline có thể nhìn như sau:

`nguồn đầu vào → parse → áp dụng default → validate → tạo dependency → chạy ứng dụng`

Default phải dựa theo ý nghĩa của trường. Địa chỉ lắng nghe có thể có default cục bộ; token xác thực với nhà cung cấp thường cần được cấp. Nếu cùng một giá trị đến từ nhiều nơi, nói rõ nguồn nào thắng thay vì để từng package tự đọc.

## 3. Phân biệt biến vắng mặt, rỗng và sai

`os.Getenv` trả chuỗi rỗng khi biến môi trường không được đặt, nên kết quả đó không phân biệt được “không có” với “có nhưng rỗng”. `os.LookupEnv` trả thêm cờ hiện diện. Dùng nó khi giá trị vắng mặt được phép nhận default, còn giá trị hiện diện nhưng rỗng phải báo lỗi. Xem [tài liệu os.LookupEnv](https://pkg.go.dev/os#LookupEnv).

~~~go
func loadConfig() (Config, error) {
    portText, found := os.LookupEnv("HTTP_PORT")
    if !found {
        portText = "8080" // Default chỉ áp dụng khi biến vắng mặt.
    }

    port, err := strconv.Atoi(portText)
    if err != nil || port < 1 || port > 65535 {
        return Config{}, errors.New("HTTP_PORT must be a valid TCP port")
    }

    paymentToken, found := os.LookupEnv("PAYMENT_TOKEN")
    if !found || paymentToken == "" {
        return Config{}, errors.New("PAYMENT_TOKEN is required")
    }

    cfg := Config{HTTPPort: port, PaymentToken: paymentToken}
    if err := validateConfig(cfg); err != nil {
        return Config{}, err
    }
    return cfg, nil
}
~~~

Đây là đoạn minh họa; phần đọc DSN và broker được lược bỏ. Nếu `HTTP_PORT` vắng mặt, ứng dụng chọn 8080. Nếu biến có mặt nhưng rỗng hoặc sai định dạng, startup bị từ chối. Token thiếu hoặc rỗng cũng bị từ chối, nhưng thông báo không in giá trị secret.

Không áp dụng cùng một phép trim cho mọi trường. Bỏ khoảng trắng quanh địa chỉ có thể hợp lý; tự sửa một secret opaque có thể làm token khác với giá trị đã cấp. Kiểm tra theo từng trường và theo hợp đồng của nguồn dữ liệu.

## 4. Validate trước khi mở resource

Validation startup nên kiểm tra điều có thể kết luận từ dữ liệu cục bộ: trường bắt buộc, kiểu số, giới hạn, định dạng URL, chế độ hợp lệ và các tổ hợp option mâu thuẫn. Phát hiện sai trước khi mở resource giúp trả lỗi rõ ràng mà không cần rollback.

Validation không chứng minh dependency ở xa đang hoạt động. Nếu chính sách yêu cầu database sẵn sàng trước khi nhận request, readiness là bước riêng, có deadline và lỗi riêng. Nếu ứng dụng có thể chạy khi thiếu một thành phần tùy chọn, hãy nói rõ tính năng nào bị tắt, tín hiệu nào tới người vận hành và phần nào vẫn được phục vụ.

“DSN sai cú pháp” là lỗi đầu vào; “database hiện không kết nối được” là lỗi môi trường. Cách khắc phục và chính sách retry có thể khác nhau.

## 5. Secret không phải dữ liệu để in debug

Token thanh toán, mật khẩu database và private key có thể được inject lúc deploy hoặc lấy từ secret manager. Biến môi trường là một cách truyền cấu hình có thể phù hợp với một số môi trường, nhưng bản thân nó không phải kho bí mật: quyền đọc tiến trình, cấu hình deploy, memory dump và log đều thuộc mô hình đe dọa. Đừng ghi secret vào mã nguồn, Docker `ENV`/`ARG` hay file cấu hình được commit.

Giới hạn ai được đọc secret và thiết kế cách cấp, xoay vòng, thu hồi theo hệ thống triển khai. Đừng log toàn bộ `Config`, môi trường hay request xác thực. Lỗi của driver có thể chứa DSN hoặc đầu vào nhạy cảm; `fmt.Errorf("open database: %w", err)` không tự làm thông báo an toàn để log. Ở ranh giới log, che dữ liệu nhạy cảm trong error nhưng vẫn ghi metadata an toàn như dependency, giai đoạn, mã lỗi đã lọc và correlation ID. [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) bàn về quyền truy cập, vòng đời secret và rủi ro truyền qua môi trường container.

## 6. `init` chạy trước `main`, nhưng không phải API bootstrap

Hàm `init` không nhận tham số và không trả kết quả. Go khởi tạo biến cấp package rồi gọi các `init` của package; package được import được khởi tạo trước package nhập nó. Sau khi khởi tạo chương trình, Go mới gọi `main`. Đây là trình tự của ngôn ngữ, không phải callback mà ứng dụng gọi tùy ý. [Go specification về package initialization](https://go.dev/ref/spec#Package_initialization) nêu rõ trình tự này.

Một package có thể có nhiều hàm `init`, cả trong cùng file lẫn ở các file khác nhau. Trong một file, chúng chạy theo thứ tự xuất hiện; giữa các file, thứ tự là thứ tự mà build system đưa chúng vào compiler. Đặc tả khuyến khích đưa file theo thứ tự tên từ điển để kết quả ổn định, nhưng việc đổi tên file có thể đổi thứ tự ấy. Vì vậy, đừng dùng thứ tự `init` để biểu đạt dependency: nếu B phải chạy sau A, hãy gọi A rồi B tường minh trong hàm khởi động.

`init` không nhận cấu hình runtime và không trả error theo hợp đồng constructor thông thường, nên không phù hợp để mở database hoặc gọi dịch vụ ngoài. Nếu kết nối lỗi, package có thể chỉ panic hoặc che lỗi; caller chưa thể chọn fallback, thêm ngữ cảnh, hay dọn dependency đã tạo trước đó.

Mục #3 trong *100 Go Mistakes and How to Avoid Them* dùng kết nối tạo trong `init` để chỉ ra các hệ quả: test không kịp chọn cấu hình; lỗi khởi tạo có thể chặn cả chương trình; state toàn cục làm dependency khó thấy và thay thế. Bài học không phải “cấm mọi `init`”, mà là chuyển việc cần đầu vào hoặc có thể thất bại sang hàm được gọi tường minh.

## 7. Khi `init` vẫn phù hợp

`init` có thể dùng cho thiết lập package tất định, không cần cấu hình từ caller và không cần caller xử lý lỗi, như điền bảng tra cứu bất biến hoặc đăng ký loại với registry. Blank import như `import _ "driver/package"` có thể chủ ý đăng ký driver theo cơ chế của thư viện. Ví dụ cấu hình HTTP tĩnh trong sách đăng ký các route và file handler theo cách này; ứng dụng không thể gọi `init()` như một hàm bootstrap thông thường. Nếu cần tạo mux riêng cho từng test hoặc chọn route theo config, hãy đưa việc đăng ký vào hàm tường minh nhận `*http.ServeMux` thay vì ghi vào mux toàn cục.

Dù vậy, import có side effect là một lựa chọn cần nhìn thấy. Đừng biến dependency trông như dữ liệu thuần thành lời gọi mạng, ghi file hoặc workflow nền mà caller không kiểm soát. Với kết nối, token theo môi trường, retry, readiness và cleanup, composition root nên gọi hàm có đầu vào và đường trả lỗi. [Bài về singleton và state theo vòng đời](/vi/notes/go/singletons-global-state-and-lifetime/) phân tích thêm chi phí của khởi tạo ẩn.

## 8. Composition root là nơi ứng dụng được lắp

**Composition root** là ranh giới biết implementation cụ thể nào được chọn và truyền chúng vào nhau. Trong Go, nó thường gần `main`, trong `cmd/...`, hoặc trong hàm `run` do `main` gọi.

Tại đó ứng dụng đọc config, tạo database/payment/Kafka dependency, truyền chúng cho service, rồi khởi động server hoặc consumer. Handler và usecase nhận dependency qua constructor hoặc tham số; chúng không tự đọc môi trường rồi lặng lẽ tạo client. Xem [interface phía consumer và dependency wiring](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) cùng [bài về factory](/vi/notes/go/factories-and-resource-construction/).

Không phải chỗ nào cũng cần interface hoặc container dependency. Nếu implementation ổn định, một lời gọi constructor cụ thể tại composition root có thể đủ. Điều cần nhìn thấy là ai tạo, ai truyền và ai đóng dependency.

## 9. Dựng object khác với bắt đầu workflow

Tên constructor nên nói đúng việc nó làm. `NewPaymentClient` có thể chỉ tạo client cục bộ từ URL và token; `OpenDatabase` hoặc `ConnectKafka` gợi ý lời gọi có thể mở resource hoặc gọi mạng. Nếu hàm kiểm tra readiness, đăng ký consumer hoặc khởi chạy goroutine, contract nên nói rõ và chỉ cách dừng.

Đừng biến `NewOrderService` thành nơi mở database, chạy migration, phát “service started” lên Kafka rồi mới trả service. Những việc đó có side effect và chính sách lỗi riêng. Migrations có thể là một giai đoạn startup có chủ đích, nhưng cần quyết định ai sở hữu, chạy đúng một lần ra sao, xử lý nhiều instance thế nào và lỗi gây hậu quả gì.

Điều này không buộc mọi hàm `New` phải thuần. Tạo resource thật có thể cần I/O. Hãy nói rõ I/O bắt đầu lúc nào, lỗi nào được trả, resource nào đã được tạo và ai dọn nếu khởi tạo dở dang. Xem [dựng resource và xử lý khởi tạo thất bại](/vi/notes/go/factories-and-resource-construction/).

## 10. Theo dấu khi dependency thứ ba lỗi

Giả sử `loadConfig` trả cấu hình hợp lệ. `run` mở database, thực hiện readiness check theo chính sách, rồi tạo payment client. Mỗi lần thành công, `run` nhận ownership và đăng ký cleanup ngay. Tiếp theo `ConnectKafka` trả `ErrBrokerUnavailable`.

Ứng dụng biết Kafka chưa sẵn sàng theo contract của lời gọi; `run` đang sở hữu database và payment client; và ứng dụng hoàn chỉnh chưa được bàn giao cho `main`. Vì cả ba dependency trong ví dụ đều bắt buộc, startup thất bại. Ứng dụng đóng payment client trước rồi database, sau đó trả lỗi Kafka cùng lỗi cleanup nếu có.

Ví dụ giả định constructor Kafka khi trả error không để lại resource cho caller. Nếu API có thể trả resource khác nil cùng error, caller phải đóng giá trị đó theo contract của API.

## 11. Đăng ký cleanup ngay khi ownership bắt đầu

`defer` chạy theo thứ tự ngược với lúc đăng ký khi hàm trả về. Vì vậy có thể đăng ký cleanup ngay sau từng bước tạo thành công. Đoạn dưới là composition-root fragment; tên kiểu và constructor chỉ minh họa. Mỗi `open...` có contract all-or-nothing và tự dọn resource nội bộ nếu chính nó khởi tạo thất bại.

~~~go
func run(ctx context.Context, cfg Config) (runErr error) {
    db, err := openDatabase(ctx, cfg.DatabaseDSN)
    if err != nil {
        return fmt.Errorf("open database: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, db.Close())
    }()

    payment, err := openPaymentClient(ctx, cfg.PaymentToken)
    if err != nil {
        return fmt.Errorf("open payment client: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, payment.Close())
    }()

    kafka, err := connectKafka(ctx, cfg.KafkaBrokers)
    if err != nil {
        return fmt.Errorf("connect Kafka: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, kafka.Close())
    }()

    app := newApplication(db, payment, kafka)
    if err := app.Run(ctx); err != nil {
        return fmt.Errorf("run application: %w", err)
    }
    return nil
}
~~~

Nếu `connectKafka` lỗi, defer của payment chạy trước, rồi đến database. Nếu cả ba thành công, defer Kafka, payment, database vẫn chạy khi `app.Run` trả về, dù ứng dụng dừng bình thường hay trả lỗi. `run` chỉ hoàn tất sau khi đã thử dọn từng resource nó sở hữu.

`errors.Join` giữ lỗi startup hoặc lỗi từ `app.Run` cùng lỗi `Close` gặp trong defer; `errors.Is`/`errors.As` vẫn dò được cây lỗi. API này có từ Go 1.20. Nếu dự án hỗ trợ toolchain cũ, cần chính sách khác để không làm rơi lỗi cleanup. Xem [errors.Join](https://pkg.go.dev/errors#Join) và [bài về lỗi và recovery](/vi/notes/go/errors/).

## 12. Dọn ngược thứ tự vì dependency sử dụng lẫn nhau

Payment client và Kafka producer có vòng đời riêng. Nếu B được dựng dựa trên A hoặc còn cần A khi shutdown, đóng A trước B có thể làm B mất nền tảng. Dọn ngược thứ tự tạo cho resource được tạo sau cơ hội giải phóng trước resource nền tảng.

Đây là quy tắc hữu ích khi dependency tạo thành chuỗi, không thay thế contract `Close` của từng resource. Kafka client có thể cần flush trước khi đóng; server có thể phải ngừng nhận việc trước khi database đóng; một handle không thể chứng minh mọi side effect từ xa đã được rollback. Ngân sách và thứ tự graceful shutdown được bàn trong [bài về hủy, rò goroutine và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/).

## 13. Constructor lỗi giữa chừng phải nói ai dọn

Giả sử `openDatabase` tạo `*sql.DB` nhưng `PingContext` thất bại. Nếu hàm chỉ trả `nil, err`, caller không thể đóng handle đã bị bỏ đi. `openDatabase` phải đóng phần nó sở hữu trước khi trả lỗi. Nếu việc đóng cũng lỗi, error trả về nên giữ cả lỗi ping lẫn lỗi cleanup. [Bài về kết nối SQL và quyền sở hữu resource](/vi/notes/go/sql-connections-context-and-resource-ownership/) giải thích riêng vòng đời của `sql.DB` và `PingContext`.

Một contract đơn giản là:

- Thành công: trả resource hoàn chỉnh, ownership chuyển cho caller.
- Thất bại: không trả resource cho caller; constructor tự dọn phần đã tạo.
- Nếu API trả resource dở dang cùng error: nói rõ caller phải đóng gì và ở trạng thái nào.

Contract này giúp `run` chỉ phải dọn constructor đã trả thành công. Nếu không có bảo đảm đó, caller cần nhánh đóng resource dở dang. Đừng suy ra ownership chỉ từ tên `New`.

## 14. Lỗi chính và lỗi cleanup nói về hai vấn đề

`ErrBrokerUnavailable` giải thích vì sao service không khởi động được. `payment.Close` có thể lỗi khi flush buffer; `db.Close` có thể báo vấn đề khác. Nếu chỉ trả lỗi close cuối cùng, nguyên nhân startup bị che. Nếu bỏ qua mọi lỗi close, ta mất tín hiệu resource có thể chưa giải phóng như mong muốn.

`errors.Join` cho caller kiểm tra lỗi gốc cùng lỗi cleanup mà không đổi chúng thành một chuỗi duy nhất. Log cần nêu giai đoạn và lọc secret; giữ error object cho caller không có nghĩa phải log nguyên văn mọi error.

Nếu chỉ cleanup bị lỗi, `run` vẫn có thể trả error để caller biết shutdown không sạch. Ứng dụng quyết định lỗi close làm tiến trình thất bại hay chỉ tạo cảnh báo dựa trên resource và khả năng phục hồi; `errors.Join` không tự chọn chính sách ấy.

## 15. Dependency bắt buộc và tùy chọn có chính sách khác nhau

Database giao dịch có thể là bắt buộc vì không có nó service không xử lý được lệnh mới. Metrics exporter có thể tùy chọn: service vẫn hoạt động nhưng giảm khả năng quan sát. Kafka có thể bắt buộc nếu luồng nghiệp vụ phải phát sự kiện đồng bộ; hệ khác có thể dùng outbox để tiếp tục xử lý rồi phát lại sau.

Đừng áp dụng một quy tắc “mọi dependency lỗi đều dừng ứng dụng”. Với mỗi dependency, ghi rõ:
- Có phải sẵn sàng trước khi nhận traffic không?
- Có retry lỗi kết nối startup trong một khoảng giới hạn không?
- Khi thiếu, tính năng nào dừng hoặc dữ liệu nào bị trì hoãn?
- Health/readiness báo trạng thái nào?
- Ai sở hữu resource và cleanup?

Readiness chỉ là quan sát ở một thời điểm. Dependency vẫn có thể lỗi sau đó; một lần ping không đảm bảo nó khỏe suốt đời ứng dụng.

## 16. Để `main` quyết định cách kết thúc tiến trình

`run` có thể trả error sau khi defer chạy xong. `main` nhận kết quả rồi quyết định cách báo lỗi và mã thoát. Đừng gọi `log.Fatal` hoặc `os.Exit` trong hàm đang sở hữu resource: thoát tiến trình ở đó bỏ qua các defer chưa chạy.

[Bài dependency wiring](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) cũng tách lỗi `Serve` khỏi trách nhiệm đóng resource của composition root. Nhận signal, hủy context, ngừng request mới và chờ worker thuộc chính sách graceful shutdown; xem riêng [bài vòng đời và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/).

## 17. Tự kiểm tra: Kafka lỗi sau hai bước thành công

Database và payment client đã mở. Kafka trả lỗi khi kết nối. Cần đóng resource nào, theo thứ tự nào, và phải giữ lỗi nào?

**Lời giải:** `run` đăng ký cleanup database trước, payment sau; Kafka chưa chuyển ownership vì constructor lỗi theo contract all-or-nothing. Khi `run` trả, defer đóng payment rồi database. Error cuối phải giữ lỗi kết nối Kafka làm nguyên nhân startup và giữ các lỗi đóng resource nếu chúng xảy ra. Nếu constructor Kafka có thể trả producer dở dang cùng error, phải dọn producer ấy theo contract trước khi trả; không giả định `nil, err` nếu API không đảm bảo.

Nếu chỉ đổi điều kiện để `HTTP_PORT` hiện diện nhưng chứa `abc`, parse/validate phải lỗi. Chưa resource nào được mở nên không có database hoặc payment để dọn. Vì vậy nên kiểm tra dữ liệu cục bộ trước I/O.

## 18. Nguồn và ranh giới áp dụng

Phần `init` được diễn giải từ *100 Go Mistakes and How to Avoid Them*, Chương 2, mục #3, PDF trang 32–37. Bài giữ cả hai phía của lời khuyên: không tạo kết nối có thể lỗi trong `init`, nhưng vẫn có thể dùng `init` cho thiết lập tĩnh, tất định và registration có chủ đích. Trình tự package được đối chiếu với [Go specification, Package initialization](https://go.dev/ref/spec#Package_initialization).

Phụ lục *Build an Orchestrator in Go* PDF trang 420–422 hướng dẫn cài Go trên Linux, khởi tạo project và tải danh sách package của phiên bản sách. Đây là setup gắn với môi trường và thời điểm phát hành, nên bài không biến chúng thành quy tắc cấu hình bền vững. Cơ chế Go module đã có ở [bài modules và dependencies](/vi/notes/go/modules-dependencies-and-workspaces/). PDF trang 423–427 là index để tìm trang, không thêm quy tắc startup.

`os.LookupEnv` đối chiếu với [tài liệu package os](https://pkg.go.dev/os#LookupEnv); việc gộp lỗi cleanup đối chiếu với [errors.Join](https://pkg.go.dev/errors#Join) và [Go 1.20 release notes](https://go.dev/doc/go1.20). Quyền truy cập và vòng đời secret tham khảo [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html). Code minh họa cơ chế và contract; chưa được biên dịch hoặc chạy.

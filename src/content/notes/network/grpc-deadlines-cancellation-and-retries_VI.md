---
title: "Deadline, retry và circuit breaker trong gRPC"
category: "Network"
tags: ["grpc", "deadline", "retry", "circuit-breaker", "distributed-systems"]
description: "Theo dõi ngân sách thời gian qua nhiều RPC, hiểu cancellation và kết quả chưa rõ, rồi kết hợp retry, circuit breaker và lỗi gRPC có cấu trúc."
updated: 2026-11-28
translationKey: "network/grpc-deadlines-cancellation-and-retries"
---

Một yêu cầu đặt hàng gọi lần lượt dịch vụ Kho và Thanh toán. Mỗi dịch vụ có thể chậm, lỗi hoặc xử lý xong nhưng response bị thất lạc. Nếu client đặt timeout riêng cho từng RPC, toàn bộ yêu cầu có thể kéo dài hơn điều người dùng chấp nhận. Nếu client retry mỗi khi thấy lỗi, nó có thể thu tiền hai lần.

Muốn chịu lỗi tốt, hệ thống cần theo dõi một **ngân sách thời gian chung**, truyền tín hiệu hủy đến công việc phía sau, chỉ retry khi thao tác và ngân sách cho phép, đồng thời giới hạn áp lực lên dependency đang lỗi. Bài này nối [vòng đời lời gọi gRPC](/vi/notes/network/grpc-call-lifecycle-metadata-and-status/) với [ranh giới giữa lỗi giao tiếp và kết quả nghiệp vụ](/vi/notes/network/api-communication/).

## Deadline giới hạn thời gian chờ của operation

**Timeout** là khoảng thời gian, chẳng hạn 3 giây. **Deadline** là mốc cuối cùng mà caller còn chờ. RPC bắt đầu lúc 10:00:00 với timeout 3 giây thì deadline là 10:00:03.

gRPC không đặt deadline mặc định. Nếu client không đặt giới hạn, nó có thể chờ vô thời hạn khi backend treo. Caller nên chọn deadline dựa trên độ trễ quan sát được và thời gian mà người dùng hoặc công việc phía trên còn cần kết quả.

Deadline hết hạn nghĩa là caller dừng chờ đúng hạn. Nó **không** chứng minh server chưa nhận request, chưa chạy handler hay chưa ghi dữ liệu. Deadline giới hạn thời gian chờ; nó không phải transaction bao quanh toàn hệ thống.

Nếu Kho chậm, handler của service Đặt hàng giữ goroutine, slot kết nối và chỗ trong hàng đợi lâu hơn. Khi nhiều request cùng chờ, chính service Đặt hàng cũng cạn worker; các service phía trên tiếp tục chờ nó và độ trễ lan rộng thành **cascading failure**. Deadline giới hạn thời gian giữ một request; cancellation giúp dừng công việc còn dừng được; retry phải có budget; circuit breaker ngăn tiếp tục gửi vào dependency đang lỗi.

Sách minh họa một service phụ thuộc database bị lỗi hoàn toàn và một trường hợp chỉ chậm đến mức vượt cam kết latency. Ví dụ dùng giới hạn trung bình 50 ms để minh họa lúc tạm ngừng gửi request rồi thử lại sau; con số này không phải ngưỡng dùng chung cho mọi hệ thống. Trung bình có thể che khuất các request ở đuôi phân phối, nên khi vận hành cần chọn chỉ số, cửa sổ đo và ngưỡng phù hợp với SLO của chính dependency.

## Các RPC nối tiếp dùng chung một ngân sách

Giả sử endpoint đặt hàng có tổng ngân sách 3 giây. Nó gọi Kho trước, rồi gọi Thanh toán. Cấp timeout 3 giây mới cho mỗi RPC là sai: nếu Kho dùng 2,4 giây và Thanh toán dùng thêm 2,4 giây, caller có thể chờ gần 4,8 giây.

Thay vào đó, trừ thời gian đã dùng khỏi cùng một ngân sách:

~~~text
Deadline tổng: 3.0 giây
  ├─ gọi Kho: dùng 1.8 giây
  └─ gọi Thanh toán: còn tối đa 1.2 giây
Kết quả cần về trước mốc 3.0 giây
~~~

Caller có thể dành phần cuối cho xử lý cục bộ, dọn dẹp hoặc trả lỗi có ý nghĩa. Mỗi tầng phải tôn trọng deadline cha, không tạo một deadline độc lập dài hơn để kéo dài operation.

## Truyền phần thời gian còn lại xuống dependency

Trong Go, `context.Context` mang deadline và tín hiệu cancellation. gRPC-Go truyền deadline của RPC đang xử lý sang RPC kế tiếp khi handler đưa context nhận được vào client stub. Hãy truyền `ctx` xuống, đừng bắt đầu lại bằng `context.Background()` ở mỗi service. Các đoạn Go dưới đây minh họa luồng điều khiển; kiểu request, client và helper được giả định đã có, imports được lược bớt.

~~~go
func (s *OrderService) PlaceOrder(
    ctx context.Context,
    req *PlaceOrderRequest,
) (*PlaceOrderResponse, error) {
    inventory, err := s.inventoryClient.Reserve(ctx, &ReserveRequest{
        OrderID: req.OrderID,
        Items:   req.Items,
    })
    if err != nil {
        return nil, err
    }

    payment, err := s.paymentClient.Authorize(ctx, &AuthorizeRequest{
        OrderID: req.OrderID,
        Amount:  req.Amount,
    })
    if err != nil {
        return nil, err
    }

    return &PlaceOrderResponse{
        InventoryReservationID: inventory.ReservationID,
        PaymentAuthorizationID: payment.AuthorizationID,
    }, nil
}
~~~

Nếu operation có deadline 3 giây và `Reserve` mất 1,8 giây, `Authorize` nhận phần còn lại, xấp xỉ 1,2 giây. Chi phí mạng và xử lý cũng dùng budget đó. Điểm cốt lõi là không khởi động lại đồng hồ.

Một bước có thể đặt giới hạn nhỏ hơn bằng context con. Context con không thể kéo dài deadline cha:

~~~go
stepCtx, cancel := context.WithTimeout(ctx, 700*time.Millisecond)
reservation, err := s.inventoryClient.Reserve(stepCtx, request)
cancel() // Giải phóng timer sau bước này.
if err != nil {
    return nil, err
}
~~~

Nếu deadline cha còn 200 ms, context con cũng chỉ sống tối đa 200 ms. `defer cancel()` hợp khi function sắp kết thúc; trong vòng lặp dài, gọi `cancel()` ngay sau bước để không giữ timer.

Listing 6.1 tạo deadline từ `context.Background()`; Listing 6.2 dùng `context.TODO()` cho request ngoài cùng. Cả hai đều bỏ hàm `cancel`. Chúng minh họa giới hạn thời gian cho ví dụ độc lập, nhưng không mang theo deadline hay tín hiệu dừng từ request cha, và cũng không giải phóng timer sớm. Trong handler thật, bắt đầu từ `ctx` nhận vào, giữ hàm `cancel` và gọi nó sau khi xong bước công việc.

## Cancellation là tín hiệu dừng mang tính hợp tác

Caller có thể hủy RPC khi deadline hết, người dùng rời trang hoặc kết quả không còn cần thiết. gRPC báo cancellation cho server, nhưng thư viện không thể tự dừng mọi vòng lặp ứng dụng. Handler phải kiểm tra context và truyền nó tới dependency.

~~~go
func (s *ReportService) Build(ctx context.Context, req *ReportRequest) (*Report, error) {
    report := &Report{}

    for _, part := range req.Parts {
        if err := ctx.Err(); err != nil {
            return nil, status.FromContextError(err).Err()
        }

        rows, err := s.store.LoadPart(ctx, part)
        if err != nil {
            return nil, err
        }
        report.Append(rows)
    }

    return report, nil
}
~~~

`ctx.Err()` giúp không bắt đầu phần tiếp theo sau khi caller dừng chờ. `LoadPart` nhận cùng context để driver có cơ hội hủy I/O. Nếu dependency không hỗ trợ cancellation hoặc handler chạy phép tính không kiểm tra context, công việc có thể tiếp tục tiêu tốn tài nguyên.

Hãy hiểu cancellation là lời nhắn “kết quả này không còn cần nữa; dừng phần nào còn dừng được và giải phóng tài nguyên”. Nó không ngắt goroutine tại một dòng tùy ý.

Listing 6.2 dùng `time.Sleep(2 * time.Second)` để giả lập service chậm. `Sleep` không kiểm tra context; nếu deadline hết trong lúc ngủ, handler vẫn chờ đủ hai giây rồi mới đi tiếp. Có thể chờ timer và cancellation đồng thời:

~~~go
timer := time.NewTimer(2 * time.Second)
defer timer.Stop()

select {
case <-timer.C:
    // Hết thời gian giả lập.
case <-ctx.Done():
    return nil, status.FromContextError(ctx.Err()).Err()
}
~~~

Trong ứng dụng thật, truyền `ctx` cho database, HTTP client hoặc RPC tiếp theo; chỉ đổi `Sleep` thành `select` không làm một lời gọi I/O khác tự hủy nếu dependency đó không hỗ trợ context.

## Hủy RPC không rollback side effect đã commit

Nếu Thanh toán đã tạo authorization nhưng response bị trễ, client hết deadline không thu hồi authorization đó. Server có thể đã ghi thành công trong khi client không biết kết quả. Đây là **kết quả chưa rõ** (*ambiguous outcome*), không phải thất bại chắc chắn.

| Sự kiện | Nó cho biết gì? | Nó không cho biết gì? |
| --- | --- | --- |
| Client deadline hết | Client dừng chờ đúng hạn | Server chưa chạy request |
| Server nhận cancellation | Caller không còn cần kết quả | Transaction đã rollback |
| Database rollback | Thay đổi trong transaction đó không commit | Dịch vụ khác cũng rollback |

Cancellation gRPC không biến nhiều dịch vụ thành distributed transaction. Phần đã commit cần được truy vấn hoặc bù trừ theo contract nghiệp vụ. Phần chưa chạy có thể dừng; phần đang chạy chỉ dừng nếu dependency hợp tác; phần đã commit cần hành động nghiệp vụ riêng nếu muốn đảo ngược.

## Chỉ retry khi lỗi có thể hồi phục

Retry tạo attempt mới sau khi attempt trước không cho kết quả dùng được. Nó có ích khi server vừa khởi động lại, kết nối đứt trước khi request tới logic ứng dụng, hoặc dependency tạm thời quá tải nhưng có thể phục hồi.

Retry không sửa request sai, credential sai hay điều kiện nghiệp vụ chưa đạt. Thử lại `INVALID_ARGUMENT`, `UNAUTHENTICATED` hoặc `PERMISSION_DENIED` mà không đổi request/quyền thường lặp lại cùng lỗi. `UNAVAILABLE` có thể tạm thời, nhưng không chứng minh thao tác ghi chưa chạy. Status là một tín hiệu; quyết định còn phụ thuộc loại operation, thời gian còn lại và khả năng chống lặp.

Trước khi retry, hỏi:

1. Lỗi này có thể biến mất sau một khoảng chờ ngắn không?
2. Request chắc chắn chưa được xử lý, hay có thể đã commit nhưng response mất?
3. Deadline còn đủ cho attempt mới hoàn tất hữu ích không?

Nếu câu thứ hai chưa rõ, retry thao tác đọc thường ít rủi ro hơn retry thu tiền, tạo đơn hay gửi email. Thao tác ghi cần idempotency hoặc cách tra kết quả trước khi phát lại.

Listing 6.3 minh họa client interceptor của `go-grpc-middleware`: chỉ retry `UNAVAILABLE` và `RESOURCE_EXHAUSTED`, giới hạn bằng `WithMax(5)`, rồi chờ một giây tuyến tính giữa các lần retry. Trong API `v1.4.0`, `WithMax` là số lần retry ngoài lần gọi đầu; nó không có nghĩa tổng số lần gọi là năm. Sách không pin phiên bản dependency trong listing, nên hãy kiểm tra đúng phiên bản của dự án trước khi dùng các tên option này.

Sách phân biệt interceptor cho unary RPC và streaming RPC; listing này chỉ cấu hình `UnaryClientInterceptor`. Nó retry lời gọi `CreateShippingRequest`, nhưng không cho thấy idempotency key hay cơ chế server khử trùng lặp. Nếu server đã tạo shipment mà response mất, attempt sau có thể tạo shipment thứ hai. Chỉ retry thao tác ghi khi contract của nó an toàn khi phát lại hoặc server có cơ chế deduplicate bền vững.

Ví dụ cấu hình đó cũng không tự tạo deadline cho toàn operation: lời gọi dùng `context.Background()`. Khoảng chờ tuyến tính một giây là **backoff**, không phải timeout cho mỗi RPC. Hãy truyền context có deadline từ caller để giới hạn tổng thời gian gồm cả các lần gọi và khoảng chờ. `RESOURCE_EXHAUSTED` cũng không phải lúc nào chờ rồi thử lại là đúng; quota cố định có thể tiếp tục từ chối request, nên cần hiểu ý nghĩa status và tôn trọng pushback nếu có.

Sách chọn middleware để áp dụng retry cho unary RPC. Tài liệu middleware hiện tại có đường dẫn package v2 riêng, còn gRPC cũng có retry policy tích hợp qua Service Config. Đây là các lựa chọn triển khai khác nhau; không bật retry đồng thời ở nhiều tầng nếu chưa tính attempt budget chung.

## gRPC retry có điểm dừng trước khi ứng dụng nhận response

gRPC hỗ trợ retry nhưng không bật một retry policy cụ thể mặc định. Khi có policy, runtime lưu lịch sử call; nếu status cuối khớp và còn attempt, nó chờ backoff rồi mở attempt khác. Không có policy tường minh, runtime vẫn có thể *transparent retry* khi biết request chưa được xử lý: có thể retry nhiều lần nếu request chưa rời client, hoặc một lần nếu đã tới thư viện server nhưng chưa tới application handler. Đây không phải quyền retry mọi lỗi.

Mốc quan trọng là **response headers**: khi client nhận headers phản hồi, gRPC xem RPC đã commit cho mục đích retry. Runtime giao call cho ứng dụng và không âm thầm tạo attempt thay thế nữa. Điều này không cho biết side effect nghiệp vụ đã commit chưa; nó chỉ giới hạn khi runtime được thay attempt.

Với server streaming hay bidi streaming, phát lại toàn bộ stream sau khi message bắt đầu có thể tạo message trùng hoặc mất vị trí tiếp tục. Không áp quy tắc retry unary cho stream; resume cần cursor, sequence number hoặc giao thức tiếp tục do ứng dụng thiết kế.

## Backoff và attempt limit ngăn retry tạo bão

Khi hàng nghìn client retry cùng lúc, tải mới có thể khiến service đang hồi phục lại quá tải. **Exponential backoff** tăng thời gian chờ sau mỗi lỗi; **jitter** thêm ngẫu nhiên để client không đồng loạt retry.

| Tham số | Vai trò |
| --- | --- |
| `maxAttempts` | Giới hạn tổng số attempt, thường gồm cả lần đầu |
| `initialBackoff` | Thời gian trước retry đầu |
| `maxBackoff` | Trần của khoảng chờ |
| `backoffMultiplier` | Hệ số tăng khoảng chờ |
| `retryableStatusCodes` | Status được cân nhắc retry |
| deadline tổng | Giới hạn mọi attempt và backoff |

Nếu chỉ còn 900 ms nhưng backoff tiếp theo là 1 giây, retry không thể trả kết quả đúng hạn. Dừng khi deadline không còn đủ cho attempt hữu ích. Tính cả backoff, kết nối, xử lý và response vào cùng budget. Ba tầng cùng thử ba lần có thể tạo tới 27 request tới dependency cuối; tránh retry lồng nhau không có giới hạn tổng.

Policy gRPC cấu hình số attempt, backoff và status theo service; một số runtime còn hỗ trợ retry throttling và server pushback để hạn chế áp lực khi backend lỗi. Các cơ chế này không thay giới hạn operation ở tầng ứng dụng. Chi tiết phụ thuộc phiên bản thư viện; hãy xác minh API đang dùng và theo dõi retry rate, số attempt, latency, deadline exceeded. Chỉ đo request cuối có thể che khuất lượng tải lặp.

## Idempotency khiến lần phát lại giữ cùng ý định

Operation **idempotent** có thể chạy lặp mà trạng thái cuối không đổi thêm so với chạy một lần. Đọc hồ sơ thường có tính chất này; “cộng thêm 10.000 đồng” thường không.

Client tạo `operation_id` ổn định cho ý định nghiệp vụ, ví dụ `pay-order-741`. Server lưu ID cùng kết quả trong ranh giới bền vững phối hợp với side effect. Khi cùng ID tới lần nữa, server trả kết quả đã lưu thay vì thu tiền lần hai.

~~~text
Attempt 1: operation_id=pay-order-741
  Payment commit thành công
  Response bị mất
Attempt 2: operation_id=pay-order-741
  Server tìm thấy kết quả cũ
  Trả cùng authorization; không thu lần hai
~~~

Idempotency cần định nghĩa phạm vi tenant, thời gian lưu khóa, request trùng đồng thời và nơi lưu kết quả. Header tên `idempotency-key` tự nó không tạo bảo đảm nếu server không lưu và áp dụng quy tắc. Nếu chưa có, hãy query hoặc reconcile trạng thái trước khi gửi lại sau timeout.

## Circuit breaker chặn request khi dependency liên tục lỗi

Circuit breaker là **policy ở tầng gọi**, không phải TCP connection và không thay thế kết nối gRPC. Nó theo dõi kết quả tới dependency rồi tạm từ chối request mới khi lỗi có khả năng tiếp tục. Mục tiêu là giảm công việc vô ích, giữ tài nguyên cho phần khỏe và cho dependency thời gian phục hồi.

| Trạng thái | Hành vi | Chuyển trạng thái |
| --- | --- | --- |
| Closed | Cho request qua và ghi nhận kết quả | Mở khi lỗi vượt ngưỡng |
| Open | Từ chối nhanh hoặc dùng fallback | Sang half-open sau thời gian chờ |
| Half-open | Chỉ cho một số probe giới hạn | Probe thành công thì đóng; thất bại thì mở lại |

Ngưỡng có thể dựa trên số lỗi hoặc tỷ lệ lỗi trong cửa sổ đo. Half-open cần giới hạn probe đồng thời, nếu không service vừa phục hồi có thể nhận bão request. Breaker phải phân loại lỗi: input sai không nên bị tính là dependency hỏng. `INVALID_ARGUMENT` thường phản ánh dữ liệu caller; lỗi kết nối hoặc một nhóm lỗi server có thể phản ánh sức khỏe dependency.

Breaker thường có trạng thái cục bộ trong từng process. Nó không sửa dependency và không đảm bảo lần kế tiếp thành công; nó chỉ điều tiết quyết định gửi request theo tín hiệu đang quan sát. Sách gọi circuit breaker là “connection”; đây là cách gọi dễ gây nhầm, vì breaker là policy chặn lời gọi chứ không phải trạng thái của socket hay HTTP/2 connection.

Sơ đồ sách chuyển `closed → open` khi tỷ lệ lỗi vượt ngưỡng; sau thời gian chờ, breaker cho một số probe đi qua ở `half-open`. Con số trung bình 50 ms ở phần trước chỉ là ví dụ về cam kết latency, không tự xác định cách breaker tính lỗi. Khi cấu hình thật, cần tách điều kiện mở breaker khỏi mục tiêu latency của một request và xác định rõ lỗi nào được tính vào tỷ lệ.

### Đọc các cấu hình breaker qua ý nghĩa của chúng

Trong ví dụ dùng `github.com/sony/gobreaker`, mỗi trường điều khiển một phần khác nhau của máy trạng thái:

| Cấu hình | Tác dụng | Câu hỏi cần quyết định |
| --- | --- | --- |
| `MaxRequests` | Giới hạn số request được thử ở `half-open` | Dependency chịu được bao nhiêu probe đồng thời? |
| `Interval` | Bản cũ: chu kỳ làm mới bộ đếm; v2: khoảng đo tổng, được căn theo bucket | Lỗi cũ còn có ý nghĩa trong cửa sổ quan sát nào? |
| `BucketPeriod` (v2) | Chọn độ dài mỗi bucket của rolling window; `Interval` được điều chỉnh thành bội số của giá trị này | Muốn làm mượt số liệu lỗi theo những bucket nào? |
| `Timeout` | Thời gian breaker ở `open` trước khi thử `half-open` | Bao lâu mới cho dependency cơ hội hồi phục? |
| `ReadyToTrip` | Đánh giá số lỗi hoặc tỷ lệ lỗi để chuyển sang `open` | Cần bao nhiêu mẫu trước khi kết luận? |
| `OnStateChange` | Gọi khi trạng thái đổi | Làm sao quan sát lần mở, đóng và thử hồi phục? |

Tên trường không tự tạo ra một sliding window thống kê. Với API `gobreaker` đời đầu trong ví dụ của sách, `Interval` làm mới bộ đếm theo chu kỳ khi breaker đang `closed`; `ReadyToTrip` nhận bản sao bộ đếm rồi quyết định có mở hay không. API v2 bổ sung `BucketPeriod` cho rolling window: thư viện chia khoảng đo thành bucket và điều chỉnh `Interval` thành bội số của bucket; nếu `BucketPeriod` không dương thì dùng fixed window. Vì thế không nên suy ra hành vi rolling window từ cấu hình đời đầu trong sách. Nếu chỉ nhìn tỷ lệ `TotalFailures / Requests`, một hoặc hai lỗi đầu tiên có thể tạo tỷ lệ rất cao. Có thể đặt thêm ngưỡng số mẫu tối thiểu, nhưng phải chọn theo lưu lượng và thời gian phát hiện lỗi mong muốn.

Các giá trị mặc định cũng ảnh hưởng đến hành vi: `MaxRequests` bằng 0 chỉ cho một probe ở `half-open`; `Interval` không dương thì bộ đếm không được làm mới khi `closed`; `Timeout` không dương dùng 60 giây; và nếu không đặt `ReadyToTrip`, mặc định thư viện mở sau hơn năm lỗi liên tiếp. Hãy cấu hình tường minh để người đọc vận hành không phải đoán giá trị thư viện tự chọn.

Các thời lượng của thư viện là `time.Duration`, được biểu diễn bằng nanosecond. Vì thế `Timeout: 4` trong Listing 6.4 là **4 nanosecond**, dù đoạn văn mô tả bốn giây; nếu thật sự muốn bốn giây, hãy viết `Timeout: 4 * time.Second`. Listing này còn có hai điểm không khớp với lời giải thích: `rand.Intn(max-min)+min` với `min=10`, `max=30` chỉ tạo số từ 10 đến 29, còn điều kiện `result != 20` tạo lỗi với mọi kết quả trừ 20 trong khi văn bản nói lỗi ở 25. Hãy xem nó là ví dụ minh họa có lỗi, không lấy nguyên cấu hình để triển khai.

Listing 6.5 còn gọi RPC bằng `context.Background()` không có deadline, rồi dùng `log.Fatalf` khi `Execute` trả lỗi. Bất kỳ lỗi nào được trả về—kể cả breaker đang mở—đều có thể kết thúc cả tiến trình thay vì chỉ xử lý request hiện tại. Trong service thật, truyền context của caller và thời hạn còn lại; trả lỗi có thể phân loại hoặc fallback đã định nghĩa, đồng thời để tầng quản lý tiến trình quyết định có thoát hay không.

Listing 6.6 đặt breaker trong unary client interceptor nhưng coi mọi error khác `nil` là lỗi của dependency. Cách đếm đó có thể mở breaker vì `INVALID_ARGUMENT`, `UNAUTHENTICATED` hoặc một lỗi quyền truy cập—những lỗi không chứng minh dependency mất sức khỏe. Hãy phân loại theo status và nguyên nhân. API `github.com/sony/gobreaker` đời đầu có `IsSuccessful`; tài liệu v2 hiện hành có cả `IsSuccessful` lẫn `IsExcluded`, trong đó `IsExcluded` bỏ qua lỗi không nên cập nhật bộ đếm, chẳng hạn cancellation do caller. Chọn semantics theo phiên bản đang dùng, đừng gộp mọi lỗi RPC vào một tỷ lệ.

## Kết hợp breaker, retry và deadline

Ba cơ chế trả lời ba câu hỏi khác nhau:

- Deadline: caller chờ tối đa bao lâu?
- Retry: có nên tạo attempt khác sau lỗi này?
- Circuit breaker: có nên gửi request tới dependency ngay lúc này?

Nếu retry bỏ qua breaker, client tiếp tục dội request vào service lỗi. Nếu mỗi attempt nhận timeout mới, tổng operation vượt deadline. Nếu breaker đếm mỗi retry như operation độc lập, số liệu lỗi có thể méo.

Dùng deadline tổng, giới hạn attempt, backoff có jitter và quy tắc breaker rõ ràng. Mỗi attempt đi qua breaker; breaker open thì trả lỗi nhanh theo contract hoặc dùng fallback đã chọn. Chỉ retry khi lỗi có thể hồi phục, thao tác an toàn để phát lại, breaker cho phép và deadline còn đủ. Tránh bật retry đồng thời ở gateway, thư viện client và application service nếu không có attempt budget tổng.

## Mã gRPC không phải mã trạng thái HTTP

gRPC có tập mã riêng như `INVALID_ARGUMENT`, `UNAVAILABLE` và `DEADLINE_EXCEEDED`. Chúng thuộc contract gRPC, không phải số HTTP. `codes.InvalidArgument` là enum gRPC; `400` là HTTP Bad Request.

Một ví dụ trong sách gọi `status.New(400, ...)`. Không nên sao chép 400 như thể đó là mã gRPC. Hãy chọn enum từ `google.golang.org/grpc/codes`, ví dụ `codes.InvalidArgument` cho request không hợp lệ. HTTP status trong binding HTTP/2 và gRPC status thuộc hai lớp khác nhau; xem [vòng đời lời gọi gRPC](/vi/notes/network/grpc-call-lifecycle-metadata-and-status/).

| Mã | Ý nghĩa thường gặp | Hướng xử lý |
| --- | --- | --- |
| `CANCELLED` | Caller hoặc luồng xử lý hủy RPC | Dừng công việc còn hủy được; không kết luận side effect đã rollback |
| `INVALID_ARGUMENT` | Request sai bất kể trạng thái hệ thống | Sửa input; không retry nguyên trạng |
| `NOT_FOUND` | Resource được yêu cầu không tồn tại | Xác nhận ID và hợp đồng lookup; retry cùng ID thường không đổi kết quả |
| `ALREADY_EXISTS` | Resource đã tồn tại | Đọc lại resource hoặc trả kết quả đã có theo contract |
| `FAILED_PRECONDITION` | Điều kiện hiện tại chưa cho phép | Thay đổi hoặc chờ điều kiện nghiệp vụ |
| `ABORTED` | Xung đột ở cấp transaction | Cân nhắc retry transaction lớn hơn |
| `UNAVAILABLE` | Service tạm thời không sẵn sàng | Backoff; kiểm tra idempotency với ghi |
| `RESOURCE_EXHAUSTED` | Quota hoặc tài nguyên bị giới hạn | Tôn trọng pushback; không tăng tải |
| `DEADLINE_EXCEEDED` | Deadline đã hết | Kết quả ghi có thể chưa rõ; tra cứu trước |
| `INTERNAL` | Lỗi nội bộ hoặc invariant của server bị phá vỡ | Ghi log có correlation; không trả chi tiết nội bộ hoặc retry mù |
| `UNAUTHENTICATED` / `PERMISSION_DENIED` | Danh tính thiếu/sai / caller thiếu quyền | Sửa credential hoặc quyền |
| `UNKNOWN` | Lỗi chưa được ánh xạ thành status gRPC cụ thể | Kiểm tra nguyên nhân ở server; client không parse message để đoán mã |

Status là phần contract để nhiều ngôn ngữ phân loại cùng một kết quả; message giải thích thêm nhưng không nên là khóa để client rẽ nhánh. Sách cho thấy nếu handler trả một `errors.New(...)` thông thường, `grpcurl` nhận `UNKNOWN` kèm message. Hãy đổi lỗi đã hiểu thành status phù hợp ở ranh giới RPC. Ví dụ tiếp theo của sách dùng `INVALID_ARGUMENT` cho lỗi thanh toán; chỉ làm vậy nếu nguyên nhân thật sự là input caller sai. Timeout, lỗi dependency hoặc lỗi nội bộ không nên bị gắn nhãn `BadRequest` chỉ để caller nhìn thấy một field.

Trong gRPC-Go, `status.FromError` trả thêm boolean cho biết error có mang status gRPC hay không; hãy kiểm tra kết quả đó nếu cần phân biệt lỗi gRPC với lỗi Go thông thường. `status.Convert` tiện khi ta chấp nhận quy đổi lỗi không nhận diện được thành `UNKNOWN`. `DEADLINE_EXCEEDED` có thể xuất hiện sau khi server hoàn tất thay đổi dữ liệu, còn `UNAVAILABLE` không chứng minh request chưa tới server. Status giúp phân loại lỗi; nó không thay cause, operation ID hay trạng thái ghi bền vững.

## Structured error details mang thông tin có kiểu

Status gRPC tiêu chuẩn có code và message. Với protobuf, server có thể thêm message có kiểu như `google.rpc.BadRequest` để chỉ rõ field không hợp lệ. Details đi trong trailers; client chuyển lỗi thành `status.Status` rồi đọc `Details()`.

Figure 6.5 của sách vẽ riêng `Code`, `Status`, `Message` và `ErrorDetails`. Hãy dùng hình như cách phân loại để giải thích, không coi đó là bốn trường độc lập của status gRPC chuẩn. Mô hình chuẩn có code và message tùy chọn; richer error model có thể mang thêm protobuf details trong trailers. Trong gRPC-Go, `status.Status` gom code, message và details vào một API. Câu mô tả `Status` là cách viết thân thiện của `Code` dễ làm người đọc tưởng có thêm một mã HTTP; `400` trong Listing 6.7 cũng không phải mã gRPC. Với input sai, dùng `codes.InvalidArgument`; đừng truyền HTTP 400 vào `status.New`.

~~~go
func validateEmail(email string) error {
    if isValidEmail(email) {
        return nil
    }

    st := status.New(codes.InvalidArgument, "request validation failed")
    detailed, err := st.WithDetails(&errdetails.BadRequest{
        FieldViolations: []*errdetails.BadRequest_FieldViolation{
            {
                Field:       "email",
                Description: "must be a valid email address",
            },
        },
    })
    if err != nil {
        return status.Error(codes.Internal, "could not encode validation details")
    }
    return detailed.Err()
}
~~~

Client giải mã kiểu detail mà nó biết. Đoạn ví dụ giả định đã có hàm hiển thị field và các imports tương ứng:

~~~go
st, ok := status.FromError(err)
if !ok {
    return fmt.Errorf("call failed with a non-gRPC error: %w", err)
}

for _, detail := range st.Details() {
    badRequest, ok := detail.(*errdetails.BadRequest)
    if !ok {
        continue // Có thể nhận một kiểu detail khác.
    }
    for _, violation := range badRequest.GetFieldViolations() {
        reportInvalidField(violation.GetField(), violation.GetDescription())
    }
}
~~~

Chỉ dùng `BadRequest` cho input sai. Nếu Payment timeout hoặc từ chối charge vì lý do nghiệp vụ, đừng bọc thành “field sai”. Code và kiểu detail phải kể đúng nguyên nhân; client cũng phải xử lý detail không biết.

Đây là điểm cần chú ý trong ví dụ Order/Payment của Chương 5: Order lưu đơn ở trạng thái `PENDING`, sau đó gọi Payment. Nếu Payment lỗi, handler trả lỗi nhưng listing không cho thấy transaction bao trùm cả hai service, rollback database hay bước bù trừ. Bản ghi `PENDING` vì thế có thể vẫn còn; trạng thái này cần được tiếp tục, đối soát hoặc xử lý theo workflow nghiệp vụ. Một lỗi trả về qua RPC không xóa side effect đã xảy ra ở service trước. Bài [Saga, compensation và business invariants](/vi/notes/system-design/sagas-compensation-and-business-invariants/) bàn về cách giữ invariant khi một quy trình đi qua nhiều dịch vụ.

Richer details có chi phí tương thích: proxy/log HTTP có thể không hiểu protobuf, trailers lớn có thể vượt giới hạn header, và thư viện các ngôn ngữ hỗ trợ khác nhau. Không đặt stack trace, token, dữ liệu cá nhân hay thông tin nhạy cảm trong message/details. Giữ error schema nhỏ, ổn định và có tài liệu.

## Theo một operation đặt hàng qua deadline chung

Caller bắt đầu `PlaceOrder` với deadline 3 giây. Kho trả sau 1,8 giây; Thanh toán cần 0,9 giây để commit và response mất thêm 0,45 giây mới tới client.

| Thời điểm | Sự kiện | Budget còn |
| --- | --- | --- |
| 0,00 s | Bắt đầu `PlaceOrder` với deadline tổng 3,00 s | 3,00 s |
| 1,80 s | Kho trả reservation; handler gọi Thanh toán | 1,20 s |
| 2,70 s | Thanh toán commit authorization | 0,30 s |
| 3,00 s | Deadline caller hết trước response | 0,00 s |
| 3,15 s | Response tới trễ; client đã trả `DEADLINE_EXCEEDED` | Quá hạn |

Payment đã commit nhưng client không nhận response kịp. Cancellation không xóa authorization. Retry bằng operation ID mới có thể tạo authorization thứ hai; ID ổn định cùng lưu kết quả idempotent cho phép attempt sau nhận lại kết quả cũ.

### Thay một điều kiện: response về trước deadline

Giữ nguyên request và thời điểm commit 2,70 giây; chỉ giảm độ trễ response để client nhận lúc 2,95 giây. Client nhận response đúng hạn nên RPC thành công và kết quả operation đã rõ. Deadline tổng không đổi; chỉ đường phản hồi nhanh hơn. Deadline đo lúc caller nhận kết quả, còn side effect có thể đã xảy ra trước đó.

## Quyết định gì khi RPC trả lỗi

Đừng bắt đầu bằng “retry mấy lần?”. Hãy xác định:

1. Status phân loại lỗi nào: input, quyền, dependency hay deadline?
2. Operation có thể đã commit không? Client nhận status cuối hay mất kết nối trước khi biết?
3. Server có thể nhận ID cũ và trả kết quả cũ nếu phát lại không?
4. Deadline còn đủ cho backoff và attempt hữu ích không?
5. Breaker đang ở trạng thái nào? Request mới có làm phục hồi khó hơn không?
6. Nếu dừng retry, client có thể query/reconcile kết quả chưa rõ không?

### Tự kiểm tra

Client gửi `CapturePayment(operation_id="pay-741")`. Server commit khoản thu nhưng response mất. Client nhận `UNAVAILABLE` và còn 500 ms.

- Gửi lại cùng ID có thể tránh thu lần hai bằng cách nào?
- ID mới làm rủi ro thay đổi ra sao?
- Có nên chờ backoff 800 ms khi chỉ còn 500 ms?

**Lời giải.** Dùng lại ID chỉ an toàn nếu server lưu ID và kết quả cùng side effect, đồng thời xử lý request trùng đồng thời. ID mới là ý định mới, có thể tạo khoản thu thứ hai. Backoff 800 ms vượt deadline còn lại nên attempt không thể trả kết quả đúng hạn; dừng retry và query/reconcile ID cũ.

## Đọc tiếp

- [gRPC Deadlines](https://grpc.io/docs/guides/deadlines/) và [Cancellation](https://grpc.io/docs/guides/cancellation/)
- [gRPC Retry](https://grpc.io/docs/guides/retry/) và [Status Codes](https://grpc.io/docs/guides/status-codes/)
- [gRPC Error Handling](https://grpc.io/docs/guides/error/) — status tiêu chuẩn và richer protobuf details
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status), [gRPC-Go codes](https://pkg.go.dev/google.golang.org/grpc/codes), [Go error detail types](https://pkg.go.dev/google.golang.org/genproto/googleapis/rpc/errdetails), và [Go context package](https://pkg.go.dev/context)
- `go-grpc-middleware` [retry package v1.4.0](https://pkg.go.dev/github.com/grpc-ecosystem/go-grpc-middleware/retry) và [retry package v2](https://pkg.go.dev/github.com/grpc-ecosystem/go-grpc-middleware/v2/interceptors/retry) — đối chiếu cách đếm retry và API theo phiên bản.
- Brian O'Sullivan, *gRPC Microservices in Go*, chương 6, PDF vật lý pp.98–113; R98 đọc pp.98–105 và R106 đọc pp.106–113. Các ví dụ retry, breaker và error model được đối chiếu theo API Go/gRPC hiện hành.
- Brian O'Sullivan, *gRPC Microservices in Go*, chương 5, PDF trang 91–96: Payment được gọi sau khi lưu Order `PENDING`; raw Go error, status code và `google.rpc.BadRequest` details được xử lý ở ranh giới RPC. Source sample được đối chiếu với status/error API hiện hành.
- [Sony gobreaker v1](https://pkg.go.dev/github.com/sony/gobreaker) và [v2](https://pkg.go.dev/github.com/sony/gobreaker/v2) — kiểu cấu hình, ngưỡng, timeout, và cách phân loại error theo phiên bản.
- [Go time.Duration](https://pkg.go.dev/time#Duration) và [Go log.Fatalf](https://pkg.go.dev/log#Fatalf) — đơn vị nanosecond và hành vi kết thúc tiến trình của ví dụ.


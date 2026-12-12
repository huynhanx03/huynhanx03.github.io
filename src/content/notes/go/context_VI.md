---
title: "Context: tín hiệu hủy, deadline và dữ liệu theo request"
category: "Go"
tags: ["golang", "context", "advanced", "fundamentals"]
description: "Context truyền tín hiệu “không cần làm nữa”, deadline và dữ liệu đi cùng request qua các hàm. Nó không tự giết goroutine, không chờ worker dừng và không thay mọi tham số nghiệp vụ."
updated: 2026-11-08
translationKey: "go/context"
---

Một HTTP handler khởi chạy truy vấn database rồi gọi service khác. Giữa chừng, client ngắt kết nối. Những thao tác phía sau cần biết request không còn cần kết quả, dù chúng nằm cách handler vài tầng lời gọi hàm.

`context.Context` truyền thông tin vòng đời ấy qua chuỗi lời gọi: tín hiệu hủy, deadline và dữ liệu theo request. Mỗi operation vẫn phải hợp tác. Context không tự giết goroutine và không chờ nó dừng.

Bài này giả định bạn biết hàm, [Goroutines](/vi/notes/go/goroutines/) và receive từ channel. Các đoạn trích độc lập; thêm import cần thiết và đặt khai báo ngoài `main`. Kết quả dự kiến được suy từ hợp đồng API, không phải số đo thời gian.

## Truyền vòng đời của caller xuống công việc phía sau

Giả sử handler gọi `lookup(ctx, id)`, rồi lookup gọi database. Truyền `r.Context()` của handler qua cả hai tầng cho phép việc client ngắt hoặc deadline sớm hơn tới được database operation. Tạo `context.Background()` giữa đường sẽ cắt nhánh truyền cancellation ấy.

Background là root context rỗng, không value, không cancellation và không deadline. Nó phù hợp lúc khởi động hoặc khi chủ ý tạo vòng đời cấp cao mới. TODO có hành vi tương tự nhưng ghi nhận rằng chưa chọn được context đúng. Không nên dùng chúng để âm thầm thay request context. Không truyền nil thay context; chọn root phù hợp khi thật sự không có context từ caller.

Interface chung cung cấp bốn câu hỏi mà operation có thể đặt ra:

```go
type Context interface {
    Deadline() (time.Time, bool)
    Done() <-chan struct{}
    Err() error
    Value(key any) any
}
```

Deadline trả thời điểm và cờ có giới hạn hay không. Done trả channel đóng khi hủy hoặc hết hạn; channel có thể nil nếu context không thể hủy. Việc đóng Done có thể xảy ra không đồng bộ sau khi hàm cancel trả về, nên gọi cancel không phải barrier. Err là nil trước cancellation, rồi báo `context.Canceled` hoặc `context.DeadlineExceeded`. Value tra dữ liệu theo key, không có thì trả nil.

Nhiều goroutine dùng cùng context đồng thời được. Điều đó bảo vệ method của context, không bảo vệ object mutable bất kỳ đặt trong nó. Pointer lấy qua Value vẫn cần quy tắc ownership hoặc khóa thông thường.

## Tạo vòng đời ngắn hơn mà vẫn giữ giới hạn của caller

Giả sử request có ngân sách mười giây, nhưng lookup database chỉ nên được tối đa hai giây:

```go
func query(ctx context.Context, db *sql.DB) (string, error) {
    ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
    defer cancel()
    var name string
    err := db.QueryRowContext(ctx,
        "SELECT name FROM users WHERE id = ?", 1).Scan(&name)
    return name, err
}
```

Import `context`, `database/sql` và `time`. Caller cung cấp database handle; đổi placeholder `?` theo driver. WithTimeout trả child context cùng hàm hủy child đó. Query dùng child nên timeout riêng hoặc cancellation sớm hơn từ parent đều có thể kết thúc ngân sách.

Child không kéo dài deadline sớm hơn của parent. Nếu upstream chỉ còn nửa giây, hàm này không được thêm hai giây mới. Cancel child để nguyên parent và các sibling; cancel parent lan xuống mọi descendant.

WithDeadline nhận thời điểm tuyệt đối thay vì duration. WithCancel thêm quyền hủy thủ công mà không thêm deadline. Các hàm cancel trả về có thể gọi nhiều lần an toàn. Defer ngay sau khi tạo thành công để các nhánh trả về sớm giải phóng timer và liên kết parent-child phù hợp, thay vì giữ tới deadline hoặc parent cancellation. Sách mô tả `WithTimeout` tạo một goroutine riêng; đó không phải hợp đồng công khai. Source hiện tại biểu diễn deadline bằng `timerCtx` và callback từ `time.AfterFunc`, nên không suy ra mỗi timeout luôn có một goroutine cố định.

Deadline là tín hiệu, không bảo đảm hàm trả đúng tại mốc ấy. Driver và operation nền phải hỗ trợ hủy. WithTimeout không tạo một goroutine bọc query, không cưỡng bức driver bị chặn phải thoát và không rollback side effect bất kỳ.

### Theo dấu một request bị hủy khi đang chờ database

Giả sử middleware đặt deadline 900 ms cho request. Handler gọi hàm `query` ở trên; child của database có timeout riêng hai giây. `net/http` không tự đặt cùng một ngân sách deadline cho mọi handler: ví dụ này cố ý giả định middleware đã tạo deadline cho parent.

| Mốc | Sự kiện | Điều xảy ra với công việc |
| --- | --- | --- |
| `t=0` | Handler bắt đầu; deadline parent là `t=900 ms`. | Child được tạo với timeout hai giây, nhưng deadline hiệu lực không thể muộn hơn `t=900 ms`. |
| `t=100 ms` | Handler đang đợi `QueryRowContext`. | Request chưa bị hủy; database operation vẫn có thể chạy. |
| `t=250 ms` | Client đóng kết nối. | Context của request đến server bị hủy; child nhận cancellation từ parent. Nếu driver hỗ trợ context, query có thể dừng và trả lỗi. |
| Sau khi `query` trả về | `defer cancel()` chạy. | Child được giải phóng; parent và các thao tác song song khác không bị hủy chỉ vì child này bị cancel. |

Đây là đường chạy có thể xảy ra, không phải bảo đảm driver trả đúng loại error hay thoát tức thì. Nếu client vẫn kết nối, deadline 900 ms của parent vẫn thắng timeout hai giây của child. Nếu parent không có deadline, timeout hai giây của child đặt giới hạn riêng. Dù vậy, handler vẫn phải tự quyết định cách xử lý lỗi và rollback theo hợp đồng transaction của database.

## Công việc tự viết cần điểm quan sát cancellation

Một hàm chờ có thể cùng lắng nghe thời gian và cancellation:

```go
func wait(ctx context.Context, delay time.Duration) error {
    timer := time.NewTimer(delay)
    defer timer.Stop()
    select {
    case <-timer.C:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}
```

Hàm cần context và time. Nếu bị hủy khi timer còn chờ, case thứ hai cho phép kết thúc chờ. Nếu cả hai sẵn sàng thì case nào cũng có thể thắng. Thứ tự case không ưu tiên cancellation; context đã hủy cũng không tự cấm mọi side effect phía sau.

CPU loop phải kiểm tra hủy tại khoảng phù hợp; chọn khoảng là đánh đổi overhead với độ trễ phản ứng. I/O chặn cần API hỗ trợ context hoặc deadline. Kiểm tra `ctx.Err()` ngay trước lời gọi không thể hủy không làm lời gọi đó trở nên interruptible sau khi bắt đầu. Context cũng không phải transaction rollback: khi cần, hãy dùng bảo đảm transaction của chính operation.

Channel send và receive cũng là điểm chờ do chương trình tự viết, nên phải đưa `ctx.Done()` vào cùng `select` nếu caller cần hủy lúc channel chưa sẵn sàng:

```go
func send(ctx context.Context, out chan<- int, value int) error {
    select {
    case out <- value:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}

func receive(ctx context.Context, in <-chan int) (int, error) {
    select {
    case value, ok := <-in:
        if !ok {
            return 0, io.EOF
        }
        return value, nil
    case <-ctx.Done():
        return 0, ctx.Err()
    }
}
```

Đoạn trích cần `context` và `io`. Khi channel đã đóng, receive trả `ok == false`; ví dụ chuyển trạng thái đó thành `io.EOF`. Channel gửi phải còn mở trong suốt thời gian có sender: đặt send và `Done` trong `select` không ngăn panic nếu goroutine khác đóng channel. Nếu cả giao tiếp lẫn cancellation cùng sẵn sàng, `select` có thể chọn một trong hai; nó không ưu tiên hủy. `select` tạo đường thoát khỏi lần chờ này, không hủy công việc trước đó hoặc bảo đảm mọi side effect phía sau đều bị chặn.

## Yêu cầu dừng và xác nhận đã dừng là hai bước riêng

Giả sử owner chỉ được giải phóng tài nguyên sau cleanup của worker. Nó cần tín hiệu completion bên cạnh cancellation:

```go
ctx, cancel := context.WithCancel(context.Background())
done := make(chan struct{})

go func() {
    defer close(done)
    <-ctx.Done()
    // Hoàn tất phần cleanup mà goroutine này phụ trách trước khi return.
}()

cancel()
<-done
fmt.Println(ctx.Err()) // context canceled
```

Worker sở hữu done và đóng nó sau cleanup; trong ví dụ này không còn việc nào sau điểm đóng. `cancel()` yêu cầu dừng; `<-done` đợi tín hiệu hoàn tất ấy. Nó xác nhận worker đã làm xong phần việc được bảo vệ bởi tín hiệu, không phải phép đo lúc runtime thu hồi goroutine. Cancellation có thể xảy ra trước khi goroutine bắt đầu chờ mà vẫn đúng: receive từ Done đã đóng sẽ đi tiếp khi worker được chạy. Không cần sleep để đoán worker sẵn sàng chưa.

Worker thật phải bố trí sự hợp tác ấy quanh tất cả việc nó làm. Ví dụ không có nghĩa mọi hàm chặn đều ngắt được. Bước chờ hoàn tất vẫn có thể lâu nếu cleanup chậm hoặc dependency bỏ qua cancellation.

## Thêm metadata theo request mà vẫn giữ tham số bắt buộc rõ ràng

Request ID hữu ích xuyên qua logging và các tầng service, dù không phải đầu vào nghiệp vụ chính của từng hàm. Kiểu key riêng giữ metadata ấy tách khỏi key của package khác:

```go
type requestIDKey struct{}

func withRequestID(ctx context.Context, id string) context.Context {
    return context.WithValue(ctx, requestIDKey{}, id)
}
func requestID(ctx context.Context) (string, bool) {
    id, ok := ctx.Value(requestIDKey{}).(string)
    return id, ok
}
```

WithValue tạo child wrapper, không sửa parent. Tra cùng key từ child sẽ thấy value gần nhất, che value cùng key ở parent. Hàm accessor gom assertion tại một nơi và cho caller xử lý trường hợp vắng mặt rõ ràng.

Key phải comparable. Hai giá trị `requestIDKey{}` trong package này cố ý bằng nhau, nhờ đó ghi bằng một instance và đọc bằng instance khác vẫn đúng. Struct không export không khiến từng instance thành key độc nhất. Với metadata khác, dùng kiểu private khác hoặc phân biệt giá trị có chủ ý; tránh key string mà package không liên quan cũng có thể chọn trùng.

Request ID, tracing metadata và principal theo request là những trường hợp hợp lý. Input nghiệp vụ bắt buộc và dependency như database client nên nằm ở tham số có kiểu hoặc field service rõ ràng. Giấu chúng sau Value biến việc thiếu tham số thành bất ngờ lúc chạy. Context truy cập đồng thời được cũng không làm object bên trong bất biến. Đừng log secret chỉ vì context đang mang nó.

### Đưa metadata qua các lớp middleware HTTP

Một middleware có thể tạo context con, gắn metadata theo request rồi chuyển request mới xuống lớp kế tiếp:

```go
type validHostKey struct{}

func isValidHost(ctx context.Context) bool {
    valid, _ := ctx.Value(validHostKey{}).(bool)
    return valid
}

func checkHost(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        ctx := context.WithValue(r.Context(), validHostKey{}, r.Host == "example.com")
        next.ServeHTTP(w, r.WithContext(ctx))
    })
}
```

Đoạn trích cần `context` và `net/http`. Mỗi lần `WithContext` tạo một request nông mới gắn context mới; request gốc không bị sửa. Middleware bên trong và handler đọc metadata qua `r.Context()`. Với nhiều lớp, từng lớp có thể bọc lớp sau và truyền cùng request đã được làm giàu dần; nên giữ key có kiểu riêng để package khác không vô tình tra nhầm value.

## Tách đúng công việc được phép sống qua HTTP response

Một handler làm xong nghiệp vụ rồi muốn publish event trước khi trả response, nhưng không muốn bắt client đợi publisher. Nếu goroutine publish tiếp tục dùng `r.Context()`, nó còn phụ thuộc vào request: context của request server bị hủy khi kết nối đóng, request HTTP/2 bị hủy, hoặc `ServeHTTP` trả về. Vì thế publish có thể đua với lúc handler kết thúc và bị hủy ngay khi phần đồng bộ đã xong.

Chỉ khi nghiệp vụ đã thành công và chính sách yêu cầu event vẫn phải được gửi sau response, ta mới tách riêng việc publish:

```go
func publishAfterResponse(ctx context.Context, pub Publisher, event Event) {
    go func(parent context.Context, event Event) {
        publishCtx, cancel := context.WithTimeout(
            context.WithoutCancel(parent), 2*time.Second)
        defer cancel()
        if err := pub.Publish(publishCtx, event); err != nil {
            log.Printf("publish event: %v", err)
        }
    }(ctx, event)
}
```

`Publisher`, `Event` và logger thuộc ứng dụng; đoạn trích cần thêm `context`, `log` và `time`. `WithoutCancel` giữ các value như trace ID nhưng không giữ deadline, `Done`, `Err` hay cause của request. Child timeout mới giới hạn lần publish. Event đưa qua goroutine phải là snapshot an toàn để đọc; không giữ con trỏ tới request hoặc dữ liệu mutable mà handler còn sửa.

Trong sách, #61 phải tự viết một wrapper `Context` để bỏ cancellation nhưng giữ `Value`. Từ Go 1.21, `context.WithoutCancel` cung cấp đúng ranh giới đó bằng API chuẩn; phần ngân sách mới vẫn phải do ứng dụng chọn.

| Điều kiện | Quyết định về context | Kết quả mong đợi |
| --- | --- | --- |
| Client ngắt khi handler còn đợi database. | Giữ `r.Context()` trên query. | Dependency được báo request không còn cần kết quả; operation phải hợp tác để dừng. |
| Nghiệp vụ thành công; event theo chính sách phải được gửi dù response đã trả. | Tách riêng context của publisher, giữ metadata cần thiết, rồi thêm timeout hữu hạn. | Việc ghi response không tự hủy lần publish; publish vẫn có giới hạn thời gian. |
| Publisher không dừng khi timeout hoặc tiến trình shutdown. | Không coi `WithoutCancel` là giải pháp lifecycle. | Cần worker do ứng dụng sở hữu để cancel và chờ khi shutdown; việc phải sống qua crash cần queue/outbox bền vững. |

Không tách toàn bộ request khỏi cancellation chỉ để tránh lỗi một dependency. Chọn điểm nghiệp vụ mà từ đó side effect được phép sống độc lập; trước điểm ấy, cancellation của caller vẫn có ý nghĩa.

## Giữ nguyên nhân hủy khi caller cần biết thêm

Có lúc caller cần cả phân loại cancellation chuẩn lẫn nguyên nhân cụ thể khiến công việc dừng:

```go
ctx, cancel := context.WithCancelCause(parent)
cancel(errors.New("upstream unavailable"))
fmt.Println(ctx.Err())          // context canceled
fmt.Println(context.Cause(ctx)) // upstream unavailable
```

Đoạn trích giả định có parent context và import context, errors, fmt. WithCancelCause và Cause có từ Go 1.20. Err giữ phân loại chuẩn cho xử lý cancellation thông thường, còn Cause mang thêm thông tin lỗi. Cause được xác lập bởi lần hủy đầu tiên của context hoặc ancestor: nếu parent hủy trước, child nhận cause đó; nếu child hủy trước, cause riêng của child được giữ dù parent hủy sau.

Go 1.21 thêm WithTimeoutCause và WithDeadlineCause để đặt cause khi hết giới hạn thời gian. CancelFunc trả về không nhận tham số error và không tự đặt cause đã cấu hình cho trường hợp timeout. WithoutCancel, cũng từ 1.21, giữ values nhưng bỏ deadline, cancellation, `Done`, `Err` và cause của parent. Vì `Done()` là nil nên case nhận từ channel này bị vô hiệu trong select; phải tạo timeout/cancel mới nếu việc tách là có chủ ý. Tách mọi operation gây bất tiện khỏi cancellation có thể biến request bị bỏ thành background work vô hạn.

## Implementation giải thích vì sao cần cleanup và chuỗi value vừa phải

```text
backgroundCtx / todoCtx → emptyCtx
cancelCtx: parent | done | children | error/cause
  └─ timerCtx: deadline | timer
valueCtx: parent | key | value

cancel(parent) → children → descendants
Value(key) → this wrapper → parent → root
```

Đây là mô hình đọc source, không phải struct layout công khai. Source đối chiếu ngày 2026-10-31 dùng `emptyCtx` dựa trên `struct{}`; `Background` và `TODO` là hai kiểu wrapper riêng cùng nhúng nó. Mô tả integer lịch sử không còn đúng với source ấy.

Context có thể hủy theo dõi quan hệ children để truyền cancellation xuống dưới. Cancel giải phóng liên kết phù hợp và dừng timer; đó là lý do bỏ qua cancel có thể giữ tài nguyên sau khi operation đã trả về. Wrapper value được tìm ngược về root thay vì nằm trong một map trung tâm. Chuỗi sâu có thể tăng chi phí lookup, thêm một lý do để mỗi value có mục đích rõ.

## Để vòng đời hiện rõ trong thiết kế API

Đặt `ctx context.Context` đầu danh sách tham số và truyền tiếp cho operation thuộc cùng request. Nhận context cho mỗi operation thay vì dùng lại context đã canceled. Struct service sống lâu thường giữ dependency, còn mỗi method nhận context từ caller của lần gọi ấy.

Tránh context trong struct là hướng dẫn thiết kế để tránh nhập nhằng lifetime, không phải compiler cấm. API lịch sử như http.Request có lý do cụ thể để mang context. Khi cân nhắc ngoại lệ, câu hỏi hữu ích là caller có biết context lưu trong đó thuộc operation và vòng đời nào hay không.

## Thử dự đoán trước khi xem đáp án

1. Parent còn 300 ms; child đặt timeout hai giây. Ngân sách nào giới hạn operation? Cancel child có dừng sibling không?
2. Vì sao query bỏ qua context vẫn có thể chạy quá deadline? `cancel()` có chứng minh worker xong chưa?
3. Hai `requestIDKey{}` trong ví dụ có là hai key khác nhau không? Nếu package khác tự định nghĩa kiểu cùng tên thì sao?

**Giải thích:**

1. Deadline sớm hơn của parent giới hạn operation. Cancel child tác động child và descendants, không tác động parent/sibling.
2. Operation phải quan sát hủy; context không cưỡng bức code bất kỳ thoát. Cần completion signal hoặc WaitGroup riêng để xác nhận đã thoát và cleanup xong.
3. Chúng bằng nhau trong cùng kiểu do package định nghĩa. Kiểu do package khác định nghĩa là kiểu riêng, giúp tránh va chạm vô tình.

## Tài liệu đối chiếu

- **Nguồn sách:** Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, #60, trang in 186–192 (PDF 206–212); #61, trang in 193–196 (PDF 213–216).
- [context package](https://pkg.go.dev/context) — method, dẫn xuất context, cause và hợp đồng dùng đồng thời.
- [Go 1.20 release notes](https://go.dev/doc/go1.20) và [Go 1.21 release notes](https://go.dev/doc/go1.21) — mốc ra đời của cause, `WithoutCancel` và timeout cause.
- [`http.Request.Context`](https://go.dev/src/net/http/request.go) — các điều kiện hủy context của request server.
- [`http.Request.WithContext`](https://go.dev/src/net/http/request.go) — tạo shallow copy mang context mới để middleware chuyển metadata xuống handler.
- [Context and structs](https://go.dev/blog/context-and-structs) — thiết kế vòng đời API và ngoại lệ lịch sử.
- [Context implementation](https://go.dev/src/context/context.go) — mô hình triển khai, đối chiếu ngày 2026-10-31.

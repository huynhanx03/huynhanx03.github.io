---
title: "HTTP server, routing và middleware trong Go"
category: "Go"
tags: ["golang", "net-http", "server", "routing", "middleware", "timeouts"]
description: "Theo request từ kết nối tới handler và response; hiểu route của ServeMux, thứ tự middleware, vòng đời request và các timeout phía server."
updated: 2026-11-27
translationKey: "go/http-server-routing-and-middleware"
---

Một request gửi tới service không nhảy thẳng vào hàm nghiệp vụ. Server phải nhận kết nối, đọc request, chọn route, chạy các lớp middleware, gọi handler, rồi gửi response. Mỗi chặng có một hợp đồng riêng. Nếu handler ghi lỗi nhưng quên return, code nghiệp vụ vẫn chạy; nếu đặt timeout cho server rồi nghĩ rằng use case tự bị hủy, công việc có thể tiếp tục chạy sau khi client đã hết kiên nhẫn.

Bài này theo một request **GET /orders/42** và một request **POST /orders** qua HTTP server Go. Ta sẽ dùng **net/http** để thấy chỗ nào thuộc transport, chỗ nào thuộc handler, và chỗ nào là quy tắc của use case. Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/) trong Go.

## 1. Một request đi qua nhiều ranh giới

Giả sử client gửi:

~~~http
GET /orders/42 HTTP/1.1
Host: shop.example
Authorization: Bearer token-abc
X-Request-ID: req-81
~~~

Go server chấp nhận kết nối và đọc bytes thành một **http.Request**. Server chọn handler từ mux; middleware có thể thêm request ID, log, xác thực hay giới hạn. Handler lấy ID 42, gọi use case đọc đơn hàng, chuyển kết quả thành HTTP status/header/body rồi return.

Transport chịu trách nhiệm đọc/ghi HTTP và quản lý kết nối. Handler chuyển giao thức thành lời gọi ứng dụng. Service/use case kiểm tra quy tắc nghiệp vụ. Tách các phần này giúp ta biết lỗi nằm ở đâu: route không khớp là lỗi dispatch; token sai là lỗi xác thực; đơn không tồn tại là kết quả nghiệp vụ được ánh xạ sang 404.

## 2. Handler là một lời gọi đồng bộ có điểm kết thúc rõ

Hợp đồng trung tâm của net/http là:

~~~go
type Handler interface {
    ServeHTTP(ResponseWriter, *Request)
}
~~~

**http.HandlerFunc** là adapter giúp một hàm đúng chữ ký dùng được như Handler. Handler ghi response qua **ResponseWriter**, đọc request, rồi return. Return báo server rằng lần gọi handler đã hoàn tất. Sau đó không được dùng ResponseWriter hoặc tiếp tục đọc Request.Body; cũng không được để goroutine nền giữ hai giá trị đó để ghi sau.

Server có thể gọi cùng handler đồng thời cho nhiều request. Đừng để một map dùng chung bị ghi không khóa hoặc lưu trạng thái request trong biến global. Thường handler giữ dependency an toàn đồng thời như service, logger và client; dữ liệu của từng request nằm trong tham số hoặc biến cục bộ.

## 3. Tạo mux tường minh thay vì phụ thuộc global

**http.NewServeMux** tạo một mux riêng mà ứng dụng có thể cấu hình và truyền vào **http.Server.Handler**:

~~~go
mux := http.NewServeMux()
mux.HandleFunc("GET /orders/{id}", getOrder)
mux.HandleFunc("POST /orders", createOrder)

server := &http.Server{
    Addr:    ":8080",
    Handler: mux,
}
~~~

Có thể dùng **http.DefaultServeMux**, nhưng đó là trạng thái package dùng chung. Hàm đăng ký route ở package khác có thể âm thầm làm thay đổi server mặc định. Mux tường minh cho thấy route nào thuộc ứng dụng và tránh phụ thuộc thứ tự khởi tạo global.

Mux chỉ chọn handler dựa trên request. Nó không xác thực người dùng, không kiểm quyền trên từng order, không validate payload và không thực hiện transaction. Những trách nhiệm đó thuộc middleware hoặc use case được gọi sau khi route khớp.

## 4. Route có thể mô tả method và biến đường dẫn

Từ Go 1.22, ServeMux chuẩn nhận pattern có method và wildcard:

~~~go
mux.HandleFunc("GET /orders/{id}", getOrder)
mux.HandleFunc("POST /orders", createOrder)
mux.HandleFunc("GET /files/{path...}", downloadFile)
mux.HandleFunc("GET /{$}", home)
~~~

**GET /orders/{id}** khớp GET tới một segment sau /orders/. Giá trị segment có thể lấy bằng **r.PathValue("id")**. Wildcard kết thúc bằng **...** nhận các segment còn lại; **{$}** khớp đúng cuối path. Một pattern kết thúc bằng dấu slash thường mang nghĩa tiền tố, không nhất thiết là một path chính xác.

Pattern theo method làm route tự diễn đạt hợp đồng: handler chỉ đăng ký GET không cần tự kiểm tra method GET lần nữa. GET cũng khớp HEAD theo quy tắc HTTP trong ServeMux. Nếu path tồn tại nhưng không có handler cho method đó, server có thể trả 405 Method Not Allowed và header Allow.

## 5. Route cụ thể hơn được chọn; route mơ hồ bị từ chối

ServeMux chọn pattern cụ thể nhất theo tập request mà pattern đó khớp. Chẳng hạn:

~~~go
mux.HandleFunc("GET /orders/{id}", orderByID)
mux.HandleFunc("GET /orders/recent", recentOrders)
~~~

Với **GET /orders/recent**, pattern literal /orders/recent khớp tập nhỏ hơn nên được chọn thay vì wildcard id. Kết quả không phụ thuộc pattern nào được đăng ký trước.

Nếu hai pattern chồng lấn mà không pattern nào cụ thể hơn, chúng xung đột. Ví dụ **GET /{resource}/latest** và **GET /orders/{id}** cùng có thể khớp **GET /orders/latest**. ServeMux báo panic khi đăng ký xung đột, thường ngay lúc ứng dụng khởi động. Đây là lỗi cấu hình cần phát hiện trước khi nhận traffic, không phải request lỗi để handler tùy ý giải quyết.

## 6. Cách route phụ thuộc phiên bản Go

Pattern method/wildcard là thay đổi của Go 1.22. Trước đó, nhiều route dùng chuỗi tiền tố như **/orders/** rồi tự kiểm tra method và tách ID bên trong. Go 1.22 vẫn hỗ trợ pattern cũ nhưng thay đổi cách diễn giải dấu ngoặc nhọn và cách giải mã từng segment; **GODEBUG=httpmuxgo121=1** khôi phục hành vi mux cũ.

Khi route khác với điều bạn mong đợi, ghi lại toolchain, dòng **go** trong **go.mod**, và GODEBUG. Đừng giả định một pattern nhìn giống nhau sẽ có cùng semantics trong mọi binary. Tài liệu Go 1.22 và tài liệu runtime hiện hành mô tả compatibility setting; xem [nguồn chính thức](https://go.dev/doc/godebug#httpmuxgo121).

## 7. PathValue lấy dữ liệu route, chưa xác nhận dữ liệu hợp lệ

Handler đọc ID đã match:

~~~go
func getOrder(w http.ResponseWriter, r *http.Request) {
    idText := r.PathValue("id")
    id, err := strconv.ParseInt(idText, 10, 64)
    if err != nil || id <= 0 {
        http.Error(w, "invalid order id", http.StatusBadRequest)
        return
    }
    // Chỉ sau khi parse thành công mới gọi use case.
}
~~~

PathValue cho biết segment mà mux bắt được; nó không chứng minh đây là ID tồn tại, người gọi có quyền xem, hay giá trị nằm trong miền nghiệp vụ hợp lệ. Handler parse cú pháp và chuyển thành input. Use case vẫn phải kiểm tra quyền truy cập đơn hàng theo danh tính/tenant và trạng thái.

Đừng lấy một path string rồi cho rằng slash encoded hay URL decoding sẽ giống nhau trên mọi router. ServeMux chuẩn giải mã từng segment khi match; adapter hoặc reverse proxy khác có thể có quy tắc riêng. Nếu ID là số, UUID hay slug, validate sau khi route đã chọn thay vì tự tách chuỗi URL ở nhiều nơi.

## 8. Theo request từ socket tới response

Một lượt xử lý đơn giản diễn ra như sau:

1. Server listener nhận kết nối; net/http đọc request line, header và tạo Request.
2. Server chọn handler đã cấu hình. Với mux, method, host và path tham gia vào việc match.
3. Các middleware bên ngoài chạy trước, có thể gắn metadata hoặc từ chối request.
4. Mux chọn pattern; wildcard trở thành PathValue.
5. Handler xác thực đầu vào cần thiết rồi gọi use case với context của request.
6. Handler ghi status, header và body vào ResponseWriter.
7. Handler return; server kết thúc request và có thể giữ connection cho request tiếp theo nếu protocol/keep-alive cho phép.

Đây là mô hình đọc; chi tiết connection khác giữa HTTP/1.1, HTTP/2, TLS và proxy. Đừng suy ra “một connection bằng một request” hoặc “một request luôn có goroutine riêng”. Điều handler cần biết là mỗi lần ServeHTTP có một request/response riêng và những request khác có thể chạy đồng thời.

## 9. Handler chuyển giao thức thành input của use case

Model request HTTP không nhất thiết là model nghiệp vụ. Handler có thể nhận JSON, parse **PathValue**, rồi tạo plain-data input:

~~~go
type CreateOrderInput struct {
    AccountID string
    SKU       string
    Quantity  int
}
~~~

Handler chuyển danh tính đã xác thực, SKU và quantity vào use case. Use case quyết định account được đặt SKU này không, quantity có hợp lệ không, hàng tồn kho còn đủ không và transaction cần làm gì. Đừng giấu các phép tính/trạng thái nghiệp vụ trong DTO hoặc để mux quyết định quyền sở hữu một order.

Handler thường cần ánh xạ kết quả use case sang HTTP: not-found thành 404, lỗi đầu vào thành 400/422 theo API contract, lỗi nội bộ thành 500. Việc ánh xạ cần giữ nguyên ranh giới bảo mật: log lỗi chi tiết phía server nhưng không trả stack trace hay SQL cho client.

## 10. Ghi response lỗi không dừng hàm

Một lỗi dễ bỏ sót trong HTTP handler là nghĩ **http.Error** kết thúc control flow. Hàm đó ghi status/body rồi return về caller; nó không return thay cho handler.

~~~go
if err := authorize(r.Context(), user, orderID); err != nil {
    http.Error(w, "forbidden", http.StatusForbidden)
    return
}

if err := orders.Cancel(r.Context(), orderID); err != nil {
    // Ánh xạ lỗi rồi return.
}
~~~

Nếu bỏ dòng **return**, lệnh Cancel vẫn chạy sau khi handler đã viết 403. ResponseWriter thường không thể đổi status đã gửi; side effect nghiệp vụ vẫn có thể commit. Client thấy “forbidden” trong khi order đã bị hủy. Lệnh viết response chỉ thay đổi response; nó không thay thế return, break hay cơ chế điều khiển luồng của Go.

## 11. Lần theo lỗi thiếu return bằng trạng thái cụ thể

Ban đầu order **ord-42** ở trạng thái **open**; token của caller không có quyền hủy order. Handler phát hiện lỗi authorize:

| Thời điểm | Status đã ghi | Control flow | Trạng thái order |
| --- | --- | --- | --- |
| Bắt đầu | Chưa có | Vào handler | open |
| authorize trả lỗi | Chưa có | Đi vào nhánh lỗi | open |
| http.Error ghi 403 | 403 Forbidden | Handler vẫn chạy tiếp nếu không return | open |
| orders.Cancel được gọi | 403 đã chọn | Side effect vẫn được thử | canceled nếu use case không kiểm quyền độc lập |

Giả định ở dòng cuối là use case trông cậy vào handler để kiểm quyền. Nếu use case cũng kiểm quyền, lần gọi có thể bị từ chối; nhưng handler vẫn gọi thừa, có thể log/charge/notify sai hoặc tạo race. Cách đúng là return ngay và đặt rule quan trọng trong service/use case để các đường gọi khác cũng được bảo vệ.

## 12. Middleware là handler bọc handler

net/http không áp đặt một framework middleware duy nhất. Middleware thường là hàm nhận handler tiếp theo và trả handler mới:

~~~go
type Middleware func(http.Handler) http.Handler
~~~

Request ID, access log, authentication, recovery và rate limit có thể tạo thành lớp bọc. Mỗi lớp quyết định làm gì trước khi gọi **next.ServeHTTP**, có gọi next hay không, rồi làm gì khi next return. Một middleware có thể short-circuit bằng cách ghi response và return; nếu gọi next hai lần, nghiệp vụ có thể chạy hai lần.

Giữ wrapper tập trung vào concern chung. Quyết định “đơn này có được hủy không?” thuộc policy/domain; middleware xác thực identity/permission, còn use case vẫn bảo vệ transition quan trọng.

## 13. Thứ tự middleware có thể quan sát được

Giả sử server được bọc theo thứ tự **requestID → accessLog → ServeMux**, còn route GET `/orders/{id}` bọc handler bằng **authenticate**. Request đi từ ngoài vào; sau khi handler kết thúc, response/unwind đi ngược ra ngoài:

1. requestID gắn **req-81** vào context và header response.
2. accessLog ghi thời điểm bắt đầu.
3. ServeMux chọn route phù hợp với method và path.
4. authenticate đọc credential; nếu hợp lệ, gọi handler của route.
5. Handler gọi use case và ghi response.
6. accessLog thấy status cuối cùng và thời lượng rồi ghi log.
7. requestID wrapper return về server.

Nếu route không tồn tại, mux tạo response lỗi mà không gọi handler; accessLog bên ngoài vẫn quan sát được response đó. Nếu authenticate từ chối, handler/use case không chạy; accessLog vẫn ghi kết quả 401/403 vì wrapper đang đợi mux return. Đặt middleware toàn server bên ngoài mux nếu cần theo dõi mọi route; đặt auth trên handler route nếu chỉ route đó cần policy ấy.

## 14. Thứ tự wrapper trong code

Một hàm chain nhỏ có thể giữ thứ tự middleware toàn server dễ đọc:

~~~go
type Middleware func(http.Handler) http.Handler

func chain(final http.Handler, layers ...Middleware) http.Handler {
    for i := len(layers) - 1; i >= 0; i-- {
        final = layers[i](final)
    }
    return final
}

mux := http.NewServeMux()
mux.Handle("GET /orders/{id}", authenticate(http.HandlerFunc(getOrder)))
handler := chain(mux, requestID, accessLog)
~~~

Vòng lặp đi ngược để middleware truyền vào đầu tiên trở thành lớp ngoài cùng. Request chạy **requestID → accessLog → mux → authenticate → getOrder**. Mux chọn route trước khi handler route cùng middleware xác thực được gọi. Nếu đổi cách lặp, kết quả có thể đảo; hãy truy vết bằng một request cụ thể thay vì đoán từ danh sách.

Trong hệ thống nhỏ, nối wrapper trực tiếp cũng được. Không cần framework middleware chỉ để bọc ba hàm. Dù chọn cách nào, hãy ghi rõ thứ tự chạy trên request và response.

## 15. Bọc ResponseWriter có thể làm mất capability

Một middleware ghi status/bytes thường bọc ResponseWriter. Nhưng **ResponseWriter** có thể được mở rộng ở runtime bằng các capability tùy chọn như **Flusher** hoặc **Hijacker**; HTTP streaming, WebSocket và một số protocol upgrade phụ thuộc chúng. Wrapper chỉ giữ ba method cơ bản có thể làm handler bên trong không còn thấy capability thật.

Nếu wrapper cần tương thích, hãy implement các capability cần thiết hoặc cung cấp **Unwrap** để **http.NewResponseController** truy cập ResponseWriter gốc. Đừng khẳng định wrapper hỗ trợ flush/hijack chỉ vì underlying writer hỗ trợ; hãy chuyển tiếp method đúng và xử lý **ErrNotSupported**. Middleware dùng cho API JSON đơn giản có thể không cần mọi capability, nhưng ranh giới đó nên rõ.

## 16. Context của request có vòng đời của handler

Với incoming server request, **r.Context()** bị hủy khi client đóng kết nối, request bị hủy (HTTP/2), hoặc ServeHTTP return. Truyền context xuống use case và database để dependency có cơ hội dừng khi request không còn cần kết quả.

Không khởi chạy goroutine rồi giữ context/request để tiếp tục sau khi handler return mà không định nghĩa ai sở hữu công việc. Nếu cần tác vụ bền vững sau response, ghi job vào queue/database và để worker có lifecycle riêng. Handler không nên trả 202 rồi kỳ vọng goroutine vô danh luôn sống đến khi xong.

Context cancellation là tín hiệu hợp tác. Hàm phải quan sát **ctx.Done()** hoặc gọi dependency có hỗ trợ context. Nó không cưỡng chế dừng đoạn code CPU-bound đang bỏ qua context.

## 17. Bốn timeout của server bảo vệ các khoảng khác nhau

Các trường timeout của **http.Server** không phải một “request deadline” chung:

| Trường | Khoảng được giới hạn | Lưu ý |
| --- | --- | --- |
| ReadHeaderTimeout | Đọc request headers | Giảm nguy cơ client gửi header quá chậm |
| ReadTimeout | Đọc toàn bộ request, gồm body | Một mức chung có thể quá chặt cho upload chậm |
| WriteTimeout | Thời hạn write response; deadline được reset khi đọc header request mới | Không hủy handler/use case theo context riêng |
| IdleTimeout | Chờ request tiếp theo trên connection keep-alive | Nếu bằng 0, dùng ReadTimeout theo quy tắc của Server |

**`http.TimeoutHandler` là một giới hạn khác, không phải field thứ năm của `http.Server`.** Wrapper này đặt thời hạn cho handler: nếu handler chưa trả lời kịp, nó gửi 503 cùng thông điệp đã cấu hình và hủy context được truyền vào handler. Handler và các dependency phải quan sát context để dừng công việc; wrapper không cưỡng chế kết thúc code đang bỏ qua cancellation. Lệnh ghi qua ResponseWriter sau timeout trả `http.ErrHandlerTimeout`.

TimeoutHandler không hỗ trợ capability **Flusher** và **Hijacker**, nên không phù hợp để bọc handler cần stream/SSE hoặc nâng cấp kết nối như WebSocket. Dùng nó cho thời gian chờ handler khi semantics của endpoint phù hợp; giữ `ReadHeaderTimeout`, `ReadTimeout` và `WriteTimeout` cho các khoảng connection riêng của chúng.

Giá trị zero thường có nghĩa không đặt deadline cho trường đó, hoặc dùng fallback đã nêu trong docs. Không nên dựa vào zero như một cấu hình production an toàn mặc định. **MaxHeaderBytes** giới hạn header; nó không giới hạn kích thước body.

`http.ListenAndServe` là hàm tiện ích, không tự đặt timeout đọc/ghi/idle an toàn cho service; các trường timeout của Server nó tạo vẫn bằng zero. Nếu cần giới hạn các khoảng này, hãy tự cấu hình một `http.Server` rồi gọi `ListenAndServe` trên server đó.

## 18. Server timeout khác thời gian nghiệp vụ

Giả sử client gửi header trong 2 giây, body trong 8 giây, use case cần 12 giây gọi database và response ghi trong 1 giây. ReadHeaderTimeout chỉ quan tâm phần đầu; ReadTimeout có thể bao trùm cả body; WriteTimeout dùng deadline của connection để giới hạn write, không gọi **cancel** cho use case. Nếu handler đang tính CPU hoặc database call không nhận context, timeout phía connection không đảm bảo phép tính đó dừng.

Ngược lại, context deadline của use case có thể dừng dependency nhưng không tự cấu hình server để chống slow headers hoặc giữ connection idle quá lâu. Hãy đặt từng deadline theo trách nhiệm: server bảo vệ socket; request context và use case cùng giới hạn công việc; client có deadline riêng.

Với upload lớn, streaming, SSE hoặc long polling, một WriteTimeout ngắn có thể cắt response hợp lệ. Với API JSON nhỏ, body-size cap và timeout ngắn hơn thường phù hợp hơn. Giá trị phải theo kích thước dữ liệu, mạng, dependency và SLO thực tế; không có bộ số dùng chung mọi endpoint.

## 19. Cấu hình server cho API JSON nhỏ

Ví dụ sau giả định API không nhận upload lớn và không stream response:

~~~go
server := &http.Server{
    Addr:              ":8080",
    Handler:           router,
    ReadHeaderTimeout: 5 * time.Second,
    ReadTimeout:       15 * time.Second,
    WriteTimeout:      30 * time.Second,
    IdleTimeout:       60 * time.Second,
    MaxHeaderBytes:    1 << 20,
}
~~~

Các con số chỉ minh họa policy cho loại workload giả định. ReadTimeout 15 giây bao trùm cả request body; WriteTimeout 30 giây không thay thế context deadline của use case. Nếu API nhận file, giữ connection lâu hoặc stream, cần policy body/response phù hợp thay vì bê nguyên cấu hình này.

Server timeout cũng không giới hạn body theo số byte. Handler cần **http.MaxBytesReader** hoặc policy khác để giới hạn payload; việc này thuộc bài về decoding và validation API, không được giải quyết chỉ bằng ReadTimeout hay MaxHeaderBytes.

Một advisory Go cho thấy giới hạn byte chưa phải toàn bộ câu chuyện: [GO-2026-6859](https://pkg.go.dev/vuln/GO-2026-6859) ghi nhận lỗi `net/http` trên HTTP/1 khi `MaxBytesReader` vượt giới hạn, handler đồng thời đọc request body và ghi response header; cập nhật `Connection: close` có thể đua với header khác và làm server panic. Advisory áp dụng cho bản trước Go 1.26.11 và Go 1.27 trước 1.27.4. Chạy bản Go đã vá; `MaxBytesReader` vẫn hữu ích để chặn payload lớn, nhưng không thể thay bản vá runtime.

## 20. Trace GET /orders/42 từ request đến response

Input là GET /orders/42, token hợp lệ, và service có order ord-42 thuộc account acc-7:

| Bước | Thành phần | Dữ liệu/kết quả |
| --- | --- | --- |
| 1 | net/http server | Đọc request; deadline header/connection áp dụng theo cấu hình |
| 2 | requestID middleware | Gắn req-81 vào context và response header |
| 3 | accessLog middleware | Bắt đầu đo thời lượng |
| 4 | ServeMux | Chọn GET /orders/{id}; PathValue("id") trả 42 |
| 5 | authenticate của route | Xác thực token thành account acc-7 |
| 6 | Handler/use case | Parse ID 42; gọi GetOrder với context và account ID |
| 7 | ResponseWriter | Ghi 200 và biểu diễn đơn hàng; handler return |
| 8 | Middleware unwind | Access log ghi status/thời gian; requestID wrapper return |

Giả định service trả order thuộc account acc-7. Nếu ID không parse được, handler trả 400 trước use case. Nếu order không tồn tại, use case trả not-found và adapter trả 404. Nếu token thuộc account khác, quyền sở hữu được kiểm tra trong application/domain path; không nên tin rằng route ID tự bảo vệ dữ liệu.

## 21. Khi đổi method hoặc thời gian tải, đường đi đổi

**Đổi request thành DELETE /orders/42:** nếu chỉ có GET route, handler GET không chạy. Server trả 405 nếu path đó được nhận dạng nhưng method không được hỗ trợ. Nếu thêm route DELETE, route mới cần gọi use case hủy đơn và kiểm tra trạng thái/quyền riêng.

**Đổi tải thành body upload mất 25 giây:** ReadTimeout 15 giây có thể làm connection hết deadline trước khi body hoàn tất. Tăng ReadTimeout có thể phù hợp nhưng cũng giữ socket lâu hơn; nếu chỉ header bị gửi chậm, ReadHeaderTimeout vẫn là lớp kiểm soát riêng. Nếu use case xử lý 40 giây, WriteTimeout 30 giây có thể hết trước response dù dependency không bị hủy bởi deadline ấy.

**Đổi handler thành ghi 400 rồi không return:** Response status vẫn là lỗi đầu tiên đã commit, còn lệnh sau đó vẫn chạy. Đáp án không đổi theo router hay middleware; đây là control flow của Go.

## 22. Response đã commit thì không thể thay bằng lỗi mới

Lần gọi **WriteHeader** đầu tiên chọn status cuối; nếu ghi body trước, ResponseWriter tự dùng 200 OK. Gọi **WriteHeader** lần nữa không đổi status đã chọn và `net/http` ghi cảnh báo `http: superfluous response.WriteHeader call`. Handler vẫn có thể ghi thêm bytes vào body, nhưng không thể hoàn tác hay thay response đã gửi.

Vì vậy hãy làm những việc có thể thất bại trước khi bắt đầu ghi response: parse input, kiểm tra quyền, gọi use case và chọn status. Với stream, response có thể đã được gửi một phần; lỗi giữa stream không thể biến nó thành JSON error mới. Ghi log/metric và kết thúc theo protocol phù hợp.

## 23. Trả lời câu hỏi vận dụng

**Ghi response rồi tiếp tục chạy code có gây side effect nào?** Có. Ghi response chỉ gửi hoặc buffer status/body; nó không return khỏi handler. Trong ví dụ #80, nếu handler ghi 403 khi authorize thất bại nhưng thiếu return, lệnh Cancel phía dưới vẫn có thể cập nhật database. Client thấy Forbidden trong khi order đã bị hủy. Return ngay sau nhánh response; đồng thời giữ rule quan trọng trong use case để các caller khác cũng không thể lách qua.

Tách riêng timeout: WriteTimeout có thể làm việc gửi response thất bại nhưng không tự hủy logic ứng dụng. Context deadline cần được truyền tới use case/dependency và được các hàm quan sát. Mỗi ranh giới giải quyết một failure mode khác nhau; không cái nào thay control flow hoặc business validation.

## 24. Nguồn và phạm vi phiên bản

Các ý nguồn chính là mục #80, “Forgetting the return statement after replying to an HTTP request”, và phần HTTP server của #81, “Using the default HTTP client and server”, Chương 10 của **100 Go Mistakes** (PDF pp.279–280). Phần client của #81 được route sang bài riêng về HTTP client; W092 sở hữu phần server và handler.

Đối chiếu hiện hành: [net/http ServeMux và Server (Go 1.27.4)](https://pkg.go.dev/net/http@go1.27.4), [Go 1.22 release notes — enhanced routing](https://go.dev/doc/go1.22), [Routing Enhancements for Go 1.22](https://go.dev/blog/routing-enhancements), và [Go GODEBUG compatibility](https://go.dev/doc/godebug#httpmuxgo121). Semantics route cần được kiểm tra theo toolchain và compatibility setting của binary.

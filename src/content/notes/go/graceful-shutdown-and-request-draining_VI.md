---
title: "Graceful shutdown và công việc đang chạy"
category: "Go"
tags: ["golang", "graceful-shutdown", "lifecycle", "http", "grpc", "kubernetes"]
description: "Theo một dịch vụ nhận SIGTERM để phân biệt ngừng nhận việc, drain request, dừng worker, chờ hoàn tất và đóng dependency trong ngân sách thời gian hữu hạn."
updated: 2026-11-01
translationKey: "go/graceful-shutdown-and-request-draining"
---

Một bản triển khai mới thay thế một Pod cũ. Pod nhận yêu cầu dừng khi đang xử lý request tạo đơn; một worker khác đang gửi trạng thái đơn sang dịch vụ thanh toán. Nếu process thoát ngay, response có thể bị cắt giữa chừng và worker có thể chưa ghi kết quả. Nếu process chờ vô hạn, bản mới không thể tiến lên và nền tảng cuối cùng vẫn buộc phải kết thúc Pod.

Dừng service là một giao thức phối hợp. Ta phải ngăn việc mới đi vào, cho việc đã nhận cơ hội hoàn tất, yêu cầu phần việc không thể chờ thêm dừng lại, xác nhận các goroutine đã rời khỏi dependency, rồi mới đóng tài nguyên. Bài này tập trung vào ranh giới vận hành của HTTP, gRPC và worker; [bài về goroutine bị kẹt và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/) phân tích sâu hơn cách goroutine nhận cancellation và báo hoàn tất.

## 1. Dừng process là giao thức có thứ tự

“Shutdown” thường bị dùng như thể đó là một lời gọi duy nhất. Trong service, ít nhất có năm bước khác nhau:

1. **Ngừng nhận việc mới** — không đưa thêm request hoặc job vào nghiệp vụ.
2. **Drain việc đã nhận** — cho handler và operation đang hoạt động chạy tiếp trong thời gian cho phép.
3. **Yêu cầu dừng phần còn lại** — gửi cancellation tới worker và force transport sau khi hết thời gian graceful.
4. **Chờ kết quả dừng** — nhận xác nhận handler, RPC và worker do ứng dụng sở hữu đã return.
5. **Đóng dependency** — chỉ đóng database client, pool hoặc exporter sau khi các công việc có thể dùng chúng đã dừng.

Tín hiệu dừng chỉ bắt đầu giao thức. Nó không tự đóng listener, hủy mọi goroutine, đợi worker hay ghi trạng thái job. API HTTP cũng không quản lý worker hoặc dependency do ứng dụng tự tạo. Composition root hoặc lifecycle coordinator phải biết thành phần nào đang chạy và thứ tự kết thúc. Bài [khởi động và lắp dependency](/vi/notes/go/config-startup-wiring-and-cleanup/) giải thích thêm về ownership tài nguyên.

## 2. Mỗi loại công việc có vòng đời riêng

| Công việc | Admission bắt đầu ở đâu? | Ai xác nhận đã dừng? |
| --- | --- | --- |
| HTTP request | Listener, mux hoặc admission gate của ứng dụng | Handler return và server hoàn tất drain connection nó quản lý |
| gRPC unary hoặc stream RPC | gRPC server và định tuyến phía client | RPC kết thúc; server báo graceful stop đã hoàn tất |
| Job nền | Consumer, poller hoặc queue worker | Worker return sau khi ghi hoặc bàn giao trạng thái job |
| Dependency | Composition root mở client hoặc pool | Owner đóng sau khi user cuối cùng đã dừng |

Các tín hiệu này không tương đương. HTTP server có thể drain xong trong khi worker vẫn gọi database. RPC stream có thể còn mở dù listener không nhận connection mới. Queue consumer có thể ngừng poll trong khi job đã nhận tiếp tục chạy. “Process nhận SIGTERM” không cho biết bước nào trong bảng đã hoàn tất.

## 3. Signal báo bắt đầu, không phải context để hủy mọi việc

Trên Unix, `signal.NotifyContext` có thể biến SIGTERM hoặc SIGINT thành tín hiệu cho coordinator:

~~~go
signalCtx, stopSignals := signal.NotifyContext(
    context.Background(),
    os.Interrupt,
    syscall.SIGTERM,
)
defer stopSignals()

<-signalCtx.Done()
stopSignals() // Ngừng chặn tín hiệu tiếp theo; hành vi mặc định có thể được khôi phục.
~~~

Đoạn này chờ signal rồi trả lại hành vi signal mặc định sau khi bắt đầu shutdown. Nó chưa dừng server hay worker. `syscall.SIGTERM` dành cho Unix; cách nhận signal cần được điều chỉnh nếu chương trình chạy hệ điều hành khác. `stopSignals` giải phóng đăng ký signal của context. Xem [tài liệu os/signal](https://pkg.go.dev/os/signal#NotifyContext).

`signalCtx` đã bị hủy ngay khi signal tới. Đừng dùng nó làm parent context cho `Server.Shutdown` hoặc mọi operation; graceful budget có thể hết ngay và request đang xử lý nhận lệnh hủy quá sớm. Hãy tạo context shutdown với deadline riêng. Context chỉ **gửi yêu cầu hợp tác dừng**; nó không tự ngắt hàm tùy ý, đợi goroutine hay rollback side effect đã hoàn tất. Bài [Go context](/vi/notes/go/context/) giải thích các ranh giới này.

## 4. Ngừng admission trước khi drain

Readiness và admission trả lời hai câu hỏi khác nhau. Readiness báo với hệ thống định tuyến rằng instance không còn nên nhận traffic bình thường. Admission gate trong ứng dụng quyết định request mới đã tới instance có được phép bắt đầu nghiệp vụ không.

Khi shutdown bắt đầu, service có thể đánh dấu readiness false và đóng gate nghiệp vụ. Controller cập nhật EndpointSlice và load balancer bất đồng bộ; trong khoảng ngắn, proxy cũ vẫn có thể gửi request tới địa chỉ đang rút khỏi traffic. Gate cục bộ ngăn request mới lọt vào nghiệp vụ trong lúc đó. Đừng dùng một thời gian `sleep` cố định làm bằng chứng mọi proxy đã cập nhật; nếu cần chờ propagation, hãy đặt giới hạn và quan sát tín hiệu thực.

Kubernetes đánh dấu endpoint đang kết thúc `ready=false`; một số client kiểm tra điều kiện `serving` để drain connection đang mở. Vì vậy “không nhận traffic mới” và “vẫn phục vụ connection cũ” có thể cùng đúng. Readiness không đóng listener trong process, còn đóng listener không tự cập nhật mọi tầng định tuyến. Xem [vòng đời Pod](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) và [luồng kết thúc Pod và EndpointSlice](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).

## 5. HTTP drain không phải force close

`http.Server.Shutdown(ctx)` đóng listener, đóng connection idle, rồi chờ connection hoạt động trở về idle. Request đang chạy có cơ hội hoàn tất; sau shutdown, `ListenAndServe` thường return `http.ErrServerClosed`, nên `main` vẫn phải đợi kết quả shutdown thay vì thoát ngay. Nếu context hết hạn, `Shutdown` trả lỗi context; nó không buộc mọi handler đang chạy phải return. Theo policy ứng dụng, có thể gọi `Server.Close()` để đóng connection do HTTP server quản lý sau khi hết thời gian graceful.

`Server.Close` là bước force ở transport. Handler có thể còn goroutine riêng hoặc đang dùng dependency; đóng socket không chứng minh goroutine đã dừng. Connection đã hijack như WebSocket cũng nằm ngoài phạm vi `Shutdown` tự đóng và tự đợi; chúng cần owner riêng gửi close signal, chờ hoàn tất và đặt deadline theo giao thức. Xem [Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown), [Server.Close](https://pkg.go.dev/net/http#Server.Close), [RegisterOnShutdown](https://pkg.go.dev/net/http#Server.RegisterOnShutdown) và [vòng đời Request.Context](https://pkg.go.dev/net/http#Request.Context). Server, route và middleware thuộc [bài HTTP server trong Go](/vi/notes/go/http-server-routing-and-middleware/).

Đừng nhầm request context với signal context. Request context còn sống khi client giữ request; nó có thể bị hủy nếu client đóng connection, request HTTP/2 bị hủy hoặc handler return. Graceful shutdown không nên tự hủy request đã nhận chỉ vì signal tới. Nếu client tự hết deadline, operation xử lý cancellation đó theo contract riêng.

## 6. gRPC có graceful stop và force stop

Trong grpc-go, `GracefulStop` ngừng nhận connection/RPC mới và chờ RPC đang chạy hoàn tất. Nó không nhận context hay timeout. Một server stream hoặc handler chờ upstream vô hạn có thể làm lời gọi chờ mãi. `Stop` là đường force: đóng listener và connection, rồi hủy context của RPC đang hoạt động. Nó không giết mọi goroutine do handler tự tạo; handler và worker vẫn phải hợp tác với cancellation.

Muốn giới hạn thời gian, coordinator thường chạy `GracefulStop` trên goroutine riêng rồi đợi một trong hai tín hiệu: graceful stop xong hoặc deadline tới. Khi hết ngân sách, gọi `Stop` và ghi nhận transport đã bị force. Sau đó vẫn phải kiểm tra công việc ứng dụng sở hữu đã return chưa trước khi đóng database/client mà chúng còn dùng. [API GracefulStop và Stop của grpc-go](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop) mô tả hai hành vi riêng.

## 7. Worker ngừng nhận job và dừng job đang chạy ở hai thời điểm

Worker thường có ít nhất hai admission point: lấy job khỏi queue và bắt đầu xử lý. Khi shutdown, ngừng poll hoặc lease job mới để instance không làm drain dài thêm. Job đã nhận có thể tiếp tục trong drain window. Khi window hết, cancel context của chúng rồi đợi worker báo completion.

Nếu request hiện tại cần enqueue job trước khi trả response, protocol phải xác định job được chấp nhận vào lúc nào. Với queue bền vững, request có thể commit job để worker khác xử lý sau khi Pod này rời đi. Với channel trong memory, process thoát có thể làm mất job chưa xử lý; đừng gọi đó là “đã nhận bền vững”. Nếu handler vẫn được enqueue trong shutdown, gate và worker phải phối hợp để không đóng channel khi producer còn gửi.

Bài [goroutine, deadlock và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/) phân tích sâu hơn cách cancel và join worker, ownership của goroutine và giới hạn của `WaitGroup`. Ở đây cần nhớ thứ tự: ngừng thêm việc, drain phần đã nhận, gửi cancellation nếu cần, chờ completion rồi mới đóng resource.

## 8. Một deadline chung phải chứa mọi pha

Cho `Shutdown` 20 giây, đợi worker thêm 20 giây, rồi flush telemetry thêm 20 giây không tạo quy trình tối đa 20 giây. Các timeout riêng có thể cộng dồn. Coordinator cần một deadline tuyệt đối và phân phần thời gian còn lại cho từng pha.

Gọi **G** là thời gian nền tảng cho phép trước force-kill, **H** là thời gian đã dùng cho `preStop`, **R** là phần dự phòng. Ngân sách ứng dụng sau khi signal tới không vượt quá:

**Thời gian ứng dụng ≤ G − H − R**

Ví dụ: Pod có grace period 30 giây; hook đã dùng 4 giây trước SIGTERM; ta giữ 4 giây dự phòng để force và process exit. Ứng dụng còn tối đa 22 giây sau signal. Drain request/worker, cancel phần còn lại, đợi worker và đóng dependency đều phải nằm trong 22 giây ấy. Đây là kế hoạch minh họa, không phải cấu hình phù hợp với mọi service.

Truyền deadline còn lại xuống operation thay vì đặt lại toàn bộ timeout cho từng dependency. Khi chỉ còn 500 ms, thử kết nối mới 5 giây không còn phù hợp. Dành thời gian cho force và exit; đừng tiêu hết ngân sách vào một lần chờ không có điểm kết thúc.

## 9. Kubelet và ứng dụng dùng chung thời gian kết thúc

Kubernetes dùng `terminationGracePeriodSeconds` giới hạn vòng đời kết thúc Pod; tài liệu hiện hành ghi mặc định 30 giây. Nếu cấu hình `preStop`, hook chạy trước khi kubelet gửi stop signal và thời gian hook nằm trong grace period đó. Khi signal tới process chính trong container, ứng dụng bắt đầu phần graceful còn lại. Nếu deadline Pod hết trước khi process thoát, runtime có thể gửi SIGKILL; lúc ấy process không còn cơ hội cleanup.

EndpointSlice được cập nhật đồng thời với việc Pod kết thúc; đây không phải hàng rào đồng bộ chứng minh mọi load balancer đã ngừng gửi traffic. Kubelet cũng không bảo đảm thứ tự xử lý signal giữa các container thông thường trong Pod. Nếu sidecar hoặc agent cần cho cleanup, đừng giả định nó sống lâu hơn ứng dụng trừ khi cấu hình lifecycle bảo đảm điều đó. Việc xuất telemetry cuối và gọi dependency trong shutdown vì thế cũng cần deadline nằm trong ngân sách tổng.

Ranh giới trách nhiệm là: ứng dụng sở hữu thứ tự trong process; nền tảng giới hạn thời gian và phối hợp Pod/endpoint; load balancer quyết định cách xử lý connection đang mở. Không tầng nào thay thế contract của hai tầng còn lại.

## 10. Chỉ đóng dependency sau khi user cuối cùng đã dừng

Giả sử HTTP handler và worker đều có thể dùng database; telemetry exporter cần logger và network. Thứ tự hợp lý là ngừng admission, drain handler/worker, xác nhận họ đã dừng, flush telemetry trong deadline exporter, rồi đóng dependency theo thứ tự ngược khi quan hệ phụ thuộc yêu cầu.

Nếu worker chưa return, gọi `db.Close()` không chứng minh worker đã dừng. API có thể cho phép close đồng thời, nhưng phải dựa vào contract cụ thể; đừng suy ra điều đó từ `context.Cancel`. Khi deadline hết, ghi rõ shutdown chưa hoàn tất và dependency nào còn được dùng. Policy cuối có thể đóng transport, trả lỗi để process thoát hoặc để nền tảng force kill; đừng báo thành công chỉ vì đã gọi API shutdown.

## 11. Rolling update giữ hai phiên bản cùng sống

Trong hình rolling update của sách, replica mới xuất hiện khi replica cũ vẫn còn; Service có thể gửi request tới cả hai trước khi replica cũ bị bỏ. Canary cũng phân phối request giữa deployment cũ/mới; blue-green đổi hướng traffic khi bản thay thế sẵn sàng. Các chiến lược đó đổi cách traffic chuyển phiên bản, nhưng không chứng minh connection cũ đã kết thúc hoặc handler cũ đã return.

Protocol, event và schema lưu trữ do đó phải tương thích trong thời gian phiên bản chồng lấn. Khi rollback, bản cũ vẫn có thể đọc dữ liệu hoặc gọi API mà bản mới tạo. Shutdown của một Pod là drain một instance; rollout thay đổi tập instance và đường traffic. Sách nhấn mạnh backward compatibility trong rolling update. Bài này chỉ dùng các hình deployment để giải thích sự chồng lấn phiên bản; không đi sâu vào Docker, cấu hình Kubernetes, certificate hay cách chọn chiến lược rollout.

## 12. Theo một request và một job khi SIGTERM tới

Giả sử service có ngân sách shutdown tổng 22 giây từ lúc nhận signal. Request **req-42** đang chờ payment; worker **export-77** đang ghi database. Database và payment client phải còn mở khi một trong hai operation còn chạy.

| Mốc tương đối | Sự kiện | Request và worker | Dependency |
| --- | --- | --- | --- |
| 0 giây | SIGTERM tới; readiness hạ; admission gate và job polling ngừng nhận mới. | req-42 và export-77 tiếp tục trong drain window. | Database, payment client và logger còn mở. |
| 0 giây | HTTP bắt đầu `Shutdown`; gRPC bắt đầu `GracefulStop`. | Request/RPC đã nhận có cơ hội kết thúc; transport không nhận việc mới. | Không đóng dependency còn đang được dùng. |
| 6 giây | Payment trả kết quả; handler ghi response và return. | req-42 hoàn tất. | Database/payment còn tới khi user khác dừng. |
| 11 giây | Worker ghi trạng thái job hoàn tất rồi return. | export-77 xong và báo completion cho owner. | Owner biết worker này không còn dùng DB. |
| 12–16 giây | Coordinator xác nhận server/worker kết thúc, flush telemetry và đóng resource. | Không còn work đã theo dõi trong service. | Đóng dependency theo ownership. |

Trace này giả định payment trả kết quả, worker tuân thủ deadline, và completion signal phát sau khi state bền vững được cập nhật. Bảng không khẳng định timeout cho mọi client hay database. Nó giải thích protocol; ví dụ chưa được chạy.

## 13. Deadline hết không cho biết job thành công hay thất bại

Đổi một điều kiện: **export-77** vẫn chờ xác nhận từ dịch vụ ngoài khi drain deadline tới. Coordinator cancel context, nhưng request có thể đã tới dịch vụ và chỉ response bị mất. Cancellation cho biết không chờ worker thêm, chứ không cho biết side effect ngoài đã xảy ra chưa.

Trạng thái job phải dựa trên dữ liệu nghiệp vụ bền vững và contract của operation:

| Bằng chứng trước khi process rời đi | Cách diễn giải an toàn |
| --- | --- |
| Job chưa bắt đầu; record queue bền vững vẫn pending. | Job còn chờ và worker khác có thể nhận. |
| Worker ghi success và transaction/state đã commit. | Job hoàn tất theo contract đã ghi. |
| Operation trả lỗi nghiệp vụ xác định và ứng dụng ghi failed. | Job thất bại theo policy domain. |
| Request ngoài timeout sau khi có thể tạo side effect nhưng kết quả chưa được ghi. | Kết quả chưa biết; reconcile hoặc retry có idempotency, không tự động ghi failed/cancelled. |
| Job chỉ tồn tại trong memory và process bị force kết thúc. | Không bảo đảm job còn sau restart; hệ thống phải chấp nhận mất hoặc dùng queue/state bền vững. |

Phân biệt **đã yêu cầu cancellation** với **job đã bị hủy**. Chỉ ghi cancelled khi có bằng chứng operation dừng trước side effect hoặc business rule cho phép trạng thái đó. Với thanh toán, timeout không chứng minh nhà cung cấp chưa thu tiền; dùng idempotency key hoặc truy vấn trạng thái để tránh tạo giao dịch thứ hai.

## 14. Kết quả nào cần quan sát

Dashboard shutdown có thể ghi: signal tới lúc nào; readiness/admission đổi khi nào; thời lượng drain HTTP/gRPC; số request/RPC đang hoạt động; worker và queue còn bao nhiêu; job nào hoàn tất, trả lại queue, bị cancel hoặc cần reconcile; deadline có hết không; dependency nào đóng thành công.

Log “received SIGTERM” chỉ chứng minh process nhận signal. Log “called Shutdown” chỉ chứng minh code gọi API. Muốn kết luận service drain xong, cần completion từ owner đã đăng ký và outcome job được ghi theo domain. Observability giúp điều tra, không thay cho job state bền vững. Xem [bài logging, tracing và metrics trong Go](/vi/notes/go/logging-tracing-metrics-in-go/) để nối sự kiện shutdown với trace/metric mà không ghi secret.

## 15. Tự kiểm tra

Khi deadline shutdown hết, worker **export-77** chưa báo completion. Nó đã gọi payment API nhưng chưa nhận response. Trạng thái job nên là gì?

**Chưa thể kết luận thành công, thất bại hay đã hủy.** Deadline chỉ kết thúc thời gian service chờ. Nếu state bền vững còn processing, owner cần lease/recovery rule để worker khác tiếp tục; nếu payment có thể đã áp dụng side effect, chuyển job sang reconcile hoặc retry bằng idempotency key. Chỉ ghi succeeded, failed hoặc cancelled khi có bằng chứng outcome nghiệp vụ. Cũng không đóng dependency mà worker còn dùng rồi tuyên bố shutdown hoàn tất.

## 16. Nguồn đọc và phạm vi

- *gRPC Microservices in Go*, Chương 8, PDF pp.144–166: topology Pod/Service/Ingress, workload deployment, certificate automation và hình rollout. Hình 8.9 cho thấy replica cũ/mới cùng tồn tại; trang 163 nói về backward compatibility khi rollback; hình 8.10–8.11 mô tả traffic switch và canary. Chương này không định nghĩa coordinator shutdown chuẩn của Go; bài dùng chương làm bối cảnh triển khai rồi đối chiếu API hiện hành.
- [os/signal.NotifyContext](https://pkg.go.dev/os/signal#NotifyContext) — signal thành cancellation và hủy đăng ký signal.
- [net/http Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown), [Server.Close](https://pkg.go.dev/net/http#Server.Close) — phạm vi drain, deadline và force close HTTP transport.
- [gRPC-Go GracefulStop](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop) — graceful/force stop cho RPC.
- [Kubernetes Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) và [EndpointSlice termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/) — preStop, grace period, signal và trạng thái endpoint.
- Mô hình worker/cancel/wait nối với [goroutine lifecycle và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/); bài này giữ trọng tâm điều phối service, ngân sách platform và trạng thái job.

Thời gian trong trace chỉ để minh họa, không phải benchmark. Code mẫu chỉ minh họa API signal; các phần còn lại được suy luận từ contract API chính thức và chưa chạy.

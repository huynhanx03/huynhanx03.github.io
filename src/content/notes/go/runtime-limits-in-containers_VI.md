---
title: "Go trong container có giới hạn tài nguyên"
category: "Go"
tags: ["golang", "runtime", "containers", "cpu", "memory", "shutdown"]
description: "Phân biệt CPU quota với GOMAXPROCS, giới hạn bộ nhớ mềm với hard limit của container, và dừng service Go an toàn trong ngân sách thời gian."
updated: 2026-11-27
translationKey: "go/runtime-limits-in-containers"
---

Một service Go có thể chạy ổn trên máy phát triển nhưng chậm đi, bị OOM kill hoặc mất request khi đưa vào container. Cùng một binary giờ chia sẻ CPU và RAM theo ngân sách của container; khi container bị dừng, tiến trình còn một khoảng thời gian để kết thúc công việc. Ba chuyện ấy liên quan nhau, nhưng được kiểm soát bởi ba cơ chế khác nhau.

Bài này nối [goroutine và scheduler](/vi/notes/go/goroutines/), [context](/vi/notes/go/context/), [garbage collector](/vi/notes/go/garbage_collection/) và [vòng đời shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/). Ta sẽ theo một service có giới hạn **500 millicpu và 512 MiB RAM**, rồi lần lượt đổi quota CPU, memory pressure và thời điểm container bị kết thúc.

## 1. Container đặt ngân sách bên ngoài chương trình

Container không cấp riêng một CPU vật lý hay vùng RAM luôn thuộc về ứng dụng. Trên Linux, các nhóm điều khiển của kernel giới hạn tiến trình dùng tài nguyên máy chủ. Runtime Go có thể quan sát một phần cấu hình đó, nhưng kernel vẫn thực thi quota và giới hạn cứng.

Hãy tách ba câu hỏi:

1. **Ứng dụng được phép tiêu thụ tối đa bao nhiêu?** Đây là quota CPU và hard memory limit của container.
2. **Có bao nhiêu goroutine được chạy đồng thời trên các processor của Go?** Đây chủ yếu là vai trò của **GOMAXPROCS**.
3. **Ứng dụng còn bao lâu để dừng?** Đây là deadline của vòng đời container; runtime Go không tự đặt nó.

Nếu gộp chúng thành một con số “CPU Go nhìn thấy”, ta dễ kết luận sai: hai goroutine chạy song song không có nghĩa container có hai CPU; đặt GOMAXPROCS bằng 1 cũng không biến quota thành một CPU đầy đủ.

## 2. CPU request và CPU limit không giống nhau

Trong Kubernetes, **request** giúp scheduler chọn node và là cơ sở phân bổ tương đối khi container tranh CPU. **Limit** đặt trần tiêu thụ CPU; khi chạm trần, container thường bị kernel throttle. Pod có thể được ít CPU hơn limit khi node bận, nhưng không thể duy trì mức dùng cao hơn CPU limit.

CPU biểu diễn theo core hoặc millicpu: **1000m = 1 CPU**, **500m = 0,5 CPU**. Đây là thông lượng CPU trung bình theo thời gian, không phải một nửa lõi chạy liên tục ở nửa tốc độ.

Với bộ nhớ, request cũng giúp lập lịch; trên Linux, memory limit là giới hạn cứng. Khi memory pressure vượt ngưỡng, kernel có thể kết thúc tiến trình trong container. Nền tảng và kernel quyết định chi tiết enforcement, nên phải quan sát metric của container/cgroup thay vì dùng một biến Go làm đại diện cho toàn bộ.

## 3. CPU quota giới hạn tổng thời gian chạy

Giả sử quota là **50.000 micro giây CPU trong mỗi 100.000 micro giây**, tương đương 0,5 CPU. Ứng dụng có thể chạy trên một lõi trong nửa khoảng thời gian, hoặc chạy trên hai lõi đồng thời một lúc rồi dùng hết quota. Kernel sẽ tạm ngừng các luồng của cgroup đến kỳ quota tiếp theo.

Quota giới hạn **tổng CPU time theo thời gian**. Nó không chọn goroutine nào được chạy và không hứa độ trễ mỗi request. Một batch CPU-bound có thể dùng hết ngân sách sớm; request sau đó chờ tới kỳ tiếp theo dù một phần khác của máy chủ vẫn còn CPU rảnh.

Trong thực tế, theo dõi CPU usage cùng dấu hiệu throttling, p95/p99 latency và hàng đợi công việc. CPU trung bình có thể trông bình thường trong khi những đợt bị dừng ngắn cứ lặp lại.

## 4. GOMAXPROCS điều khiển mức song song, không cấp CPU

Go runtime dùng tối đa **GOMAXPROCS** processor để thực thi mã Go cùng lúc. Nó không giới hạn số goroutine được tạo; scheduler có thể luân phiên nhiều goroutine trên số processor ấy. Nó cũng không thay CPU quota của cgroup.

Nếu GOMAXPROCS bằng 2, hai goroutine có thể chạy Go code đồng thời. Nhưng khi quota chỉ 0,5 CPU, kernel vẫn giới hạn tổng thời gian CPU của container. Hai processor có thể đốt hết quota nhanh hơn rồi cùng bị throttle; chúng không tạo thêm thông lượng CPU được cấp.

| Đại lượng | Quyết định | Cơ chế thực thi |
| --- | --- | --- |
| CPU quota/limit | Tổng CPU time container được tiêu thụ | Kernel/cgroup |
| GOMAXPROCS | Số processor Go dùng đồng thời | Go runtime scheduler |
| Số goroutine | Số luồng công việc nhẹ trong chương trình | Ứng dụng và scheduler |

Trong mô hình G–M–P của scheduler, `GOMAXPROCS` giới hạn số **P** có thể chạy Go code đồng thời; nó không đặt tổng số **M** (OS thread). Runtime có thể cần thêm M cho công việc bị block hoặc syscall, nhưng các M đó không làm quota cgroup lớn hơn.

## 5. Vì sao quota 0,5 CPU vẫn có thể cho GOMAXPROCS bằng 2?

Từ Go 1.25, trên Linux, giá trị GOMAXPROCS mặc định có thể xét logical CPU, CPU affinity và throughput limit lấy từ quota cgroup. Nếu quota là số lẻ, runtime làm tròn lên số nguyên kế tiếp. Giá trị mặc định cũng thường không thấp hơn 2, trừ khi số logical CPU hoặc số CPU trong affinity thấp hơn 2. Vì vậy, máy có đủ CPU và quota **0,5** vẫn có thể có GOMAXPROCS mặc định bằng **2**.

Con số 2 không nói container được dùng hai CPU. Runtime chọn mức song song cho scheduler; kernel vẫn throttle theo quota. Với workload CPU-bound, hai luồng có thể dùng hết 50 ms CPU nhanh hơn một luồng, nhưng ngân sách trong kỳ 100 ms vẫn chỉ là 50 ms. Kết quả có thể là một burst ngắn rồi chờ.

Đừng suy luận quota chỉ từ **runtime.NumCPU**. Hàm này báo số logical CPU mà hệ điều hành cho process dùng lúc khởi động; nó không theo dõi mọi thay đổi phân bổ sau đó. GOMAXPROCS mặc định hiện đại liên quan quota chặt hơn, nhưng hai giá trị vẫn trả lời hai câu hỏi khác nhau.

## 6. Phiên bản Go làm thay đổi mặc định

**100 Go Mistakes** xuất bản năm 2022, trước khi Go tự động điều chỉnh mặc định GOMAXPROCS theo CPU quota của container. Cảnh báo trong mục #100 rằng Go không nhận biết CPU limit mô tả hành vi lịch sử; không nên chép nguyên thành kết luận cho runtime hiện nay.

Go 1.25 bắt đầu tính quota container vào mặc định trên Linux và cập nhật giá trị mặc định theo thay đổi quota hoặc affinity. Tính tương thích phụ thuộc cả toolchain, chỉ thị **go** trong **go.mod** và GODEBUG. Tài liệu runtime hiện hành ghi các mặc định tương thích cũ **containermaxprocs=0** và **updatemaxprocs=0** vẫn áp dụng cho language version 1.24 trở xuống.

Mục #100 gợi ý dùng `automaxprocs` của Uber để tránh chọn GOMAXPROCS theo số CPU của host. Đó là giải pháp cho runtime cũ trong bối cảnh sách. Với Go hiện đại, hãy kiểm tra default, language version và override trước; chỉ thêm thư viện nếu runtime mục tiêu chưa tự xét quota hoặc cấu hình triển khai cần hành vi khác đã được đo.

Khi điều tra một container, ghi lại phiên bản toolchain thực tế, dòng **go** trong go.mod, giá trị GOMAXPROCS trong environment, GODEBUG và quota cgroup. Chỉ biết “Go 1.25 trở lên” chưa giải thích được mọi binary.

## 7. Override có thể tắt cập nhật tự động

Đặt biến môi trường **GOMAXPROCS** hoặc gọi **runtime.GOMAXPROCS(n)** sẽ thay giá trị mặc định và tắt cập nhật tự động. Nếu nền tảng đổi quota từ 0,5 lên 2 CPU, giá trị bị ghim có thể không đổi. Các Go version hỗ trợ có **runtime.SetDefaultGOMAXPROCS** để khôi phục default cùng cơ chế cập nhật.

Đừng ghim một con số chỉ vì một benchmark chạy nhanh hơn. Nếu cần override, ghi rõ lý do đo được và giới hạn/version mà cấu hình giả định; đo lại sau khi autoscaling hoặc nền tảng đổi quota. Nếu chưa có bằng chứng ngược lại, mặc định hiện hành là điểm bắt đầu hợp lý.

## 8. GOMEMLIMIT không phải memory limit của container

Container có thể có hard limit **512 MiB**, trong khi Go đặt giới hạn runtime mềm **GOMEMLIMIT**. Giới hạn Go tính trên memory do runtime quản lý, gần với **Sys - HeapReleased** trong **runtime.MemStats**. Nó không phải RSS của process và không phải tổng memory cgroup tính cho container.

Runtime limit bao quát những vùng memory runtime quản lý, nhưng không bao gồm mọi vùng mà tiến trình/container có thể dùng. Chẳng hạn, allocation do C/cgo quản lý không được tính như Go heap. Cgroup cũng có thể charge các phần memory khác. Vì vậy:

- GOMEMLIMIT là nút điều khiển GC/runtime, không phải hàng rào kernel.
- Container memory limit là ranh giới cứng do nền tảng thực thi.
- RSS, runtime.MemStats và cgroup usage đo những tập hợp memory khác nhau.

Đối chiếu chúng để tìm nguyên nhân; đừng coi chúng là ba tên cho cùng một con số.

## 9. Giới hạn Go là soft limit có chủ đích

Giới hạn runtime này có từ Go 1.19. Có thể đặt GOMEMLIMIT lúc khởi động hoặc đổi khi chạy bằng **runtime/debug.SetMemoryLimit**. Khi runtime tiến gần giới hạn, GC có thể chạy thường xuyên hơn và trả memory không dùng về hệ điều hành nhiều hơn. Điều đó giúp ứng dụng thích nghi với ngân sách chặt.

Giới hạn vẫn là **soft**. Runtime có thể vượt ngưỡng nếu cố giữ nó tuyệt đối sẽ khiến GC chạy liên tục, ăn CPU và cản chương trình tiến triển. Nó cũng không nhìn thấy mọi memory ngoài Go runtime. GOMEMLIMIT giảm rủi ro; nó không chứng minh container sẽ không OOM.

**GOGC** đặt mục tiêu tăng trưởng heap giữa các chu kỳ GC; GOMEMLIMIT tạo áp lực theo tổng memory runtime quản lý. Khi giới hạn chặt, runtime có thể cần GC thường xuyên hơn mức GOGC đơn lẻ gợi ý. Nếu CPU quota thấp, GC cũng dùng quota ấy. Memory pressure và CPU throttling có thể làm độ trễ xấu đi cùng lúc. Phần cost model của GC nằm trong [bài về garbage collector](/vi/notes/go/garbage_collection/).

## 10. Chừa headroom theo số liệu, không theo tỷ lệ chung

Nếu container có hard limit **512 MiB**, điểm thử ban đầu có thể là GOMEMLIMIT **384 MiB**. Khoảng cách 128 MiB không phải chuẩn. Đó là headroom ban đầu cho memory ngoài runtime hoặc có thể dao động: C/cgo, memory mapping, thư viện native, process phụ, page cache/kernel accounting và đỉnh tải.

Đo cgroup usage dưới tải đại diện, xem peak và xu hướng tăng rồi điều chỉnh. Nếu ứng dụng có native allocation lớn, đặt GOMEMLIMIT sát 512 MiB vẫn có thể OOM. Nếu limit quá thấp, GC có thể tiêu thụ CPU liên tục và làm request chậm dù container chưa chạm hard limit.

Không có công thức cố định kiểu “GOMEMLIMIT cộng 20% bằng memory limit” dùng được cho mọi service. Headroom phụ thuộc loại heap, cgo, mapping, số process, concurrency và cách runtime/kernel tính memory.

## 11. Cấu hình minh họa cho service

Giả sử Pod request 250m CPU và 384 MiB RAM; limit lần lượt là 500m CPU và 512 MiB RAM. Go process khởi đầu với soft memory limit 384 MiB:

~~~yaml
resources:
  requests:
    cpu: "250m"
    memory: "384Mi"
  limits:
    cpu: "500m"
    memory: "512Mi"
env:
  - name: GOMEMLIMIT
    value: "384MiB"
~~~

**Mi** trong Kubernetes và **MiB** trong GOMEMLIMIT thuộc cú pháp hai hệ thống khác nhau, dù đều dùng bội số 2. Ví dụ không đặt GOMAXPROCS; runtime có thể tự xét quota tùy phiên bản. Nếu workload CPU-bound cần override, hãy benchmark và theo dõi throttling trước khi quyết định.

Hard limit 512 MiB vẫn có thể khiến container bị kill nếu cgroup usage vượt ngưỡng, dù runtime đang cố giữ GOMEMLIMIT quanh 384 MiB. Hãy đánh giá cấu hình trên chính nền tảng triển khai với tải đại diện.

## 12. Theo CPU qua một kỳ quota

Giả sử cgroup có 50 ms CPU trong mỗi kỳ 100 ms. Trong kỳ đầu, nhiều request mã hóa dữ liệu làm hai goroutine chạy song song vì GOMAXPROCS=2. Chúng tiêu thụ 50 ms CPU sau khoảng 25 ms thời gian thực. Phần còn lại của kỳ, cgroup bị throttle; request mới xếp hàng dù handler không chờ lock.

Đến kỳ sau, quota được cấp lại. Nếu tải đến theo burst, service lại dùng hết ngân sách sớm. Con số 25 ms là mô hình lý tưởng giả sử hai luồng thật sự chạy song song trên hai CPU trước khi hết quota; tải, scheduler và kỳ quota thực tế có thể tạo trace khác. P99 có thể tăng theo nhịp quota trong khi CPU trung bình trông không quá cao.

Đổi điều kiện: tăng quota lên 2 CPU nhưng giữ GOMAXPROCS=2. CPU throughput có thể tăng vì kernel không còn dừng cgroup ở 0,5 CPU mỗi kỳ. Nếu GOMAXPROCS bị ghim bằng 1, chương trình vẫn chỉ cho một Go processor chạy đồng thời; tăng quota không tự mở thêm parallelism. Nếu workload chờ I/O thì tăng GOMAXPROCS có thể không giúp.

### Một kỳ quota bốn CPU trong hình của sách

YAML của sách đặt CPU limit ở **4.000m** trên node có tám logical CPU; theo runtime thời điểm đó, tác giả quan sát GOMAXPROCS vẫn bằng 8 thay vì tự giảm về 4. Sách minh họa quota tổng **400 ms CPU trong mỗi kỳ 100 ms** cùng tám luồng CPU-bound có thể chạy song song. Nếu cả tám cùng chạy trên các CPU riêng, mỗi luồng dùng khoảng 50 ms CPU là quota chung đã hết: `8 × 50 ms = 400 ms`, tương ứng khoảng 50 ms thời gian thực. Cgroup sau đó bị throttle cho tới khi được cấp quota ở kỳ tiếp theo. Ngược lại, các ví dụ chỉ tiêu thụ 275, 360 hoặc đủ 400 ms trong ngân sách cho thấy vì sao một nhóm chưa dùng hết quota không nhất thiết bị throttle sớm.

Hình tiếp theo dùng tình huống đó để chỉ ra một thao tác vốn mất khoảng **50 ms** có thể lên gần **150 ms** khi phần công việc khác tiêu thụ quota trước lúc thao tác hoàn tất: tổng latency minh họa xấp xỉ gấp ba, không phải một hằng số của Linux hay Kubernetes. Thời điểm request đến trong kỳ, mức song song thật, số CPU đang rảnh, runtime và cgroup version đều có thể đổi kết quả. Điều bền vững là quota áp lên **tổng CPU time của nhóm**; nó có thể làm mọi luồng cùng chờ dù một request riêng chỉ còn ít CPU work.

Đây là hình dung theo CFS bandwidth control thời sách viết. Các tên `cpu.cfs_quota_us` và `cpu.cfs_period_us` trong ví dụ thuộc cgroup v1; với cgroup v2, cần đọc `cpu.max` và các chỉ số throttling tương ứng. Hãy đối chiếu metric thật của cgroup thay vì suy ra latency chỉ từ `GOMAXPROCS`.

## 13. Theo memory từ runtime đến kernel

Giả sử process giữ 300 MiB runtime-managed memory, còn cgroup tính 430 MiB. GOMEMLIMIT là 384 MiB và container limit là 512 MiB. Runtime có thể tiếp tục phục vụ vì số runtime-managed còn dưới soft limit; khoảng lệch 130 MiB giữa cgroup usage và Go accounting cần được giải thích, nhưng chưa đủ để gọi là “rò rỉ GC”.

Nếu thư viện cgo cấp thêm 100 MiB ngoài runtime, cgroup usage có thể tiến gần hard limit trong khi GOMEMLIMIT vẫn thấy ít runtime-managed memory hơn. Khi kernel kết thúc container, Go không còn cơ hội chạy thêm GC. Đo riêng cgroup, Go heap/runtime và native memory; đặt headroom theo peak quan sát được.

Đổi điều kiện lần nữa: bỏ cgo nhưng giữ nhiều Go object còn reachable. Runtime-managed memory thật sự tăng; GC không thể thu hồi object vẫn được tham chiếu. GOMEMLIMIT có thể làm GC chạy thường xuyên mà không giải quyết retention. Cần tìm root đang giữ object, không chỉ hạ GOGC.

## 14. Đọc CPU và memory như các lớp khác nhau

Khi service chậm hoặc restart, lần lượt hỏi:

1. Container có CPU limit nào, quota/period hiện tại ra sao, có bị throttle không?
2. Binary dùng toolchain và language version nào? GOMAXPROCS đến từ default hay override?
3. Workload CPU-bound hay đang chờ I/O/lock? Queue có tăng, goroutine có bị block không?
4. GOMEMLIMIT là bao nhiêu? Runtime-managed memory, live heap, GC CPU và cgroup usage đổi thế nào?
5. Cgroup có OOM-kill process không, hay chương trình tự thoát vì lỗi? Có memory ngoài Go không?

runtime.NumCPU không trả lời quota hiện tại; RSS không mô tả đầy đủ cgroup usage; GOMEMLIMIT không chứng minh còn headroom. So sánh metric cùng khoảng tải và tìm xem thay đổi bắt đầu trước hay sau khi limit đổi.

## 15. Dừng container bắt đầu bằng signal

Khi Kubernetes kết thúc Pod bình thường, kubelet yêu cầu container runtime gửi stop signal tới process 1, thường là SIGTERM, rồi chờ grace period. Khi thời gian hết, process còn chạy có thể bị SIGKILL. Tài liệu Kubernetes hiện hành đặt mặc định **terminationGracePeriodSeconds** là 30 giây, nhưng workload có thể cấu hình khác.

SIGTERM là yêu cầu dừng có thời hạn, không phải xác nhận chương trình đã dừng. Ứng dụng phải nhận signal, ngừng nhận việc mới, xử lý hoặc hủy việc đang chạy theo policy, đóng resource và thoát trước deadline. Không bắt hay xử lý được SIGKILL; đừng trông chờ defer chạy sau khi bị kill.

Stop signal thực tế còn phụ thuộc container runtime và STOPSIGNAL trong image. Process Go phải nhận đúng tín hiệu mà môi trường triển khai gửi.

## 16. Process chính cần nhận được signal

Trong Dockerfile, exec form đặt executable trực tiếp làm process của container:

~~~dockerfile
ENTRYPOINT ["/app/server"]
~~~

Shell form có thể chạy ứng dụng con dưới **/bin/sh -c**; shell không nhất thiết chuyển signal tiếp cho process con. Go server khi đó không biết có yêu cầu dừng, rồi có thể bị SIGKILL khi hết grace period.

Nếu cần wrapper để chuẩn bị môi trường, wrapper phải gọi **exec** để thay process hoặc tự chuyển tiếp signal và chờ process con. Kiểm tra PID 1 thật trong image, đừng chỉ nhìn tên command cuối.

## 17. Biến signal thành context hủy được

**signal.NotifyContext** biến SIGTERM thành Done channel để coordinator bắt đầu shutdown:

~~~go
// Mẫu này nhắm tới process chạy trong Linux/Unix container.
rootCtx, stop := signal.NotifyContext(
    context.Background(),
    syscall.SIGTERM,
    os.Interrupt,
)
defer stop()

<-rootCtx.Done()
stop() // Ngừng chuyển signal tiếp theo vào context.
~~~

**stop** giải phóng signal registration và khôi phục hành vi mặc định phù hợp. Trong service thật, đừng chỉ chờ context ở main: truyền cancellation tới worker sở hữu tác vụ nền, rồi quyết định việc nào được hoàn tất, việc nào phải dừng. Context báo hủy; nó không tự đóng listener, flush file hay giải phóng tài nguyên.

Tách context nghe signal khỏi deadline cleanup. Nếu truyền context đã bị hủy vào **Server.Shutdown**, shutdown sẽ thất bại ngay. Tạo context timeout mới cho giai đoạn drain.

## 18. HTTP server cần thời gian drain request

**http.Server.Shutdown(ctx)** đóng listener, đóng kết nối idle rồi chờ kết nối active trở về idle. Nó trả lỗi khi context hết hạn. Nó không đóng hoặc chờ WebSocket/hijacked connection; nếu có, ứng dụng phải thông báo và đợi theo policy riêng.

Đây là skeleton điều phối signal và HTTP shutdown. Đoạn dùng các package chuẩn context, errors, fmt, net/http, os, os/signal, syscall và time:

~~~go
func serve(server *http.Server) error {
    rootCtx, stop := signal.NotifyContext(
        context.Background(),
        syscall.SIGTERM,
        os.Interrupt,
    )
    defer stop()

    serveErr := make(chan error, 1)
    go func() {
        serveErr <- server.ListenAndServe()
    }()

    select {
    case err := <-serveErr:
        if errors.Is(err, http.ErrServerClosed) {
            return nil
        }
        return fmt.Errorf("serve HTTP: %w", err)
    case <-rootCtx.Done():
    }

    stop()
    shutdownCtx, cancel := context.WithTimeout(
        context.Background(),
        20*time.Second,
    )
    defer cancel()

    if err := server.Shutdown(shutdownCtx); err != nil {
        forceCloseErr := server.Close()
        return fmt.Errorf(
            "graceful shutdown failed: %w; force close: %v",
            err,
            forceCloseErr,
        )
    }

    if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
        return fmt.Errorf("HTTP server stopped unexpectedly: %w", err)
    }
    return nil
}
~~~

Đây là khung điều phối; nó chưa quản lý worker hay WebSocket. Handler có thể chạy quá lâu cần deadline riêng. Nếu server có callback OnShutdown hoặc worker nền, phải điều phối chúng trong cùng ngân sách.

## 19. Grace period là ngân sách dùng chung

Giả sử **terminationGracePeriodSeconds** là 30 giây và hook **preStop** mất 4 giây. Khi ứng dụng nhận SIGTERM, còn xấp xỉ 26 giây. Nếu HTTP drain có deadline 20 giây, chỉ còn khoảng 6 giây cho worker shutdown, flush và process exit.

Đây là một ngân sách, không phải 30 giây cho từng lớp. preStop, request đang xử lý, worker, cleanup database và flush cùng dùng một cửa sổ. Cộng các timeout dài hơn grace period tạo cảm giác graceful, nhưng thực tế vẫn có thể kết thúc bằng SIGKILL.

Đặt deadline nội bộ ngắn hơn deadline container để còn thời gian đóng listener, ghi log kết quả và thoát. Đo shutdown dưới request dài, worker bị kẹt và dependency không phản hồi.

## 20. Theo một lần kết thúc từ kubelet đến handler

1. Kubelet đánh dấu Pod đang kết thúc và bắt đầu grace period.
2. preStop chạy; ví dụ này mất 4 giây.
3. Runtime gửi SIGTERM tới process 1 trong container.
4. Ứng dụng chủ động đánh dấu readiness là false; sau đó listener ngừng accept kết nối mới.
5. Handler hiện tại và worker drain trong giới hạn đã đặt.
6. Server đóng resource và process thoát trước giây thứ 30.
7. Nếu code mắc kẹt hoặc vượt deadline, runtime gửi SIGKILL tới process còn lại.

EndpointSlice hoặc load balancer cập nhật không đảm bảo mọi client ngừng gửi request ngay lập tức. Ứng dụng vẫn phải xử lý request đang đi qua, lỗi kết nối phía client và tính idempotency khi client retry.

## 21. Đổi điều kiện thì kết quả cũng đổi

**Đổi quota 500m thành 2 CPU:** Go runtime mới có thể tự tăng GOMAXPROCS mặc định sau khi phát hiện quota. Giá trị đã override không tự cập nhật. So sánh p95, throttling và throughput trước khi giữ override.

**Đổi RAM limit 512 MiB thành 384 MiB nhưng giữ GOMEMLIMIT ở 384 MiB:** headroom biến mất. Native allocation, mapping, process phụ hoặc peak cgroup usage có thể đẩy container qua hard limit. Hạ GOMEMLIMIT chỉ là điểm thử; phải đo tải và GC CPU.

**Đổi request đang xử lý thành WebSocket:** Server.Shutdown không tự kết thúc connection đã hijack. Nếu không gửi close/control signal và chờ theo policy riêng, process có thể giữ socket đến lúc SIGKILL.

## 22. Mỗi cơ chế bảo đảm điều gì?

| Cơ chế | Bảo đảm chính | Không bảo đảm |
| --- | --- | --- |
| CPU quota | Kernel giới hạn throughput CPU của cgroup | Độ trễ ổn định hay CPU rảnh luôn có sẵn |
| GOMAXPROCS | Trần số Go code chạy đồng thời | Được dùng từng ấy CPU suốt kỳ quota |
| GOMEMLIMIT | Runtime điều chỉnh GC quanh soft budget | Tổng memory container luôn dưới hard limit |
| Container memory limit | Nền tảng áp dụng ranh giới cứng | Go luôn kịp cleanup trước OOM |
| SIGTERM + shutdown deadline | Ứng dụng có cơ hội drain trong thời gian giới hạn | Mọi goroutine/resource tự dừng đúng hạn |

Nếu thành phần cần bảo đảm mạnh hơn, hãy tạo đường dừng rõ ràng cho nó và quan sát enforcement bên ngoài runtime Go.

## 23. Trả lời câu hỏi vận dụng

**Runtime thấy bao nhiêu CPU có thể khác ngân sách thực tế thế nào?** Runtime thấy logical CPU và affinity; trên Linux hiện đại, nó có thể xét throughput limit của cgroup để chọn GOMAXPROCS mặc định. Nhưng quota vẫn là CPU time do kernel cấp theo kỳ. Với 0,5 CPU, GOMAXPROCS có thể bằng 2 vì làm tròn và mức tối thiểu; hai goroutine có thể chạy cùng lúc trong chốc lát, dùng quota sớm rồi cùng bị throttle. Do đó GOMAXPROCS là mức song song, còn quota là throughput tổng.

Tương tự, GOMEMLIMIT điều khiển GC cho memory runtime quản lý, còn hard memory limit do container/cgroup thực thi. Soft limit bỏ ngoài một số nguồn memory và không thể ngăn OOM tuyệt đối. Khi container kết thúc, Go chỉ thoát êm nếu process nhận SIGTERM, truyền tín hiệu tới đúng thành phần, drain trong grace period và thoát trước SIGKILL.

## 24. Nguồn và phạm vi phiên bản

Ý tưởng nền tảng về chạy Go trong Docker/Kubernetes đến từ mục #100, *Not understanding the impacts of running Go in Docker and Kubernetes*, chương 12 của **100 Go Mistakes**. Sách xuất bản năm 2022; nhận định rằng runtime không biết CPU limit đã cũ với mặc định Go 1.25 trở lên trên Linux. Cần tách cơ chế sách mô tả khỏi hành vi runtime hiện hành.

Ví dụ CFS của mục này nằm ở PDF pp.372–374 (trang in 352–354): quota 4.000m, chu kỳ 100 ms, hai lịch chạy minh họa và latency tăng từ 50 ms lên gần 150 ms khi nhóm bị throttle. Đây là mô hình về ngân sách CPU tổng, không phải dự báo độ trễ cho mọi Pod.

Tài liệu chính thức dùng để cập nhật: [runtime.GOMAXPROCS](https://pkg.go.dev/runtime@go1.27.4#GOMAXPROCS), [Go 1.25 container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs), [Go GC guide — memory limit](https://go.dev/doc/gc-guide#Memory_limit), [runtime/debug.SetMemoryLimit](https://pkg.go.dev/runtime/debug@go1.27.4#SetMemoryLimit), [Linux CFS bandwidth control](https://docs.kernel.org/scheduler/sched-bwc.html), [os/signal.NotifyContext](https://pkg.go.dev/os/signal#NotifyContext), [http.Server.Shutdown](https://pkg.go.dev/net/http@go1.27.4#Server.Shutdown), [Kubernetes resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/), [Kubernetes Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination), và [Docker ENTRYPOINT](https://docs.docker.com/reference/dockerfile/#entrypoint).

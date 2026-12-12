---
title: "ants: giới hạn công việc và hiểu cách goroutine pool vận hành"
category: "Libraries"
tags: ["golang", "concurrency", "ants", "pool", "performance"]
description: "Hiểu pool giới hạn worker đến đâu, admission và overload hoạt động thế nào, rồi chọn chính sách panic và shutdown theo hợp đồng ants v2.12.1."
updated: 2026-11-28
translationKey: "libraries/ants"
---

Một chương trình cần xử lý nhiều công việc độc lập. Tạo một goroutine cho mỗi việc khá thuận tiện, nhưng nếu đầu vào lớn hơn khả năng xử lý, số công việc đang sống có thể tăng quá mức: tốn stack, giữ dữ liệu và gây áp lực lên dependency.

`ants` cung cấp goroutine pool để giới hạn và tái sử dụng worker. Pool giúp kiểm soát số task được worker chạy đồng thời, nhưng không tự giới hạn mọi request, goroutine hay dữ liệu đang chờ trong ứng dụng. Bài này dùng **ants v2.12.1 làm phiên bản đối chiếu cụ thể**; API và chi tiết nội bộ có thể khác ở phiên bản khác.

## Theo dõi vòng đời một công việc

Khi `Submit` nhận một task, pool tìm worker đang rảnh. Nếu chưa có worker rảnh và chưa chạm giới hạn, nó có thể tạo worker mới. Khi hết chỗ, lời gọi có thể phải chờ hoặc trả lỗi overload tùy cấu hình. Sau task, worker có thể quay về hàng đợi rảnh để nhận việc tiếp.

Pool không tự làm phép tính nhanh hơn. Nếu hệ thống chỉ cho phép 20 truy vấn đồng thời, pool giúp biểu đạt giới hạn ấy, nhưng hàng nghìn goroutine đang chờ Submit vẫn có thể giữ nhiều bộ nhớ. Cần giới hạn cả cách nhận đầu vào và số người chờ, không chỉ số worker. `Nonblocking` và `MaxBlockingTasks` là các lựa chọn cần đọc theo hợp đồng phiên bản đang dùng.

```go
func runBatch() error {
    pool, err := ants.NewPool(2)
    if err != nil {
        return err
    }
    defer pool.Release()

    results := make([]int, 4)
    var wg sync.WaitGroup
    var submitErr error
    for index := range results {
        index := index // Capture this iteration's index for older Go language versions too.
        wg.Add(1)
        err := pool.Submit(func() {
            defer wg.Done()
            results[index] = index * index
        })
        if err != nil {
            wg.Done()
            submitErr = err
            break
        }
    }
    wg.Wait()
    if submitErr != nil {
        return submitErr
    }
    fmt.Println(results) // [0 1 4 9]
    return nil
}
```

Đây là hàm minh họa, cần import `fmt`, `sync` và `github.com/panjf2000/ants/v2`. `index := index` tạo biến riêng cho closure ngay cả trong module còn dùng ngữ nghĩa vòng lặp cũ; nếu bỏ dòng này, Go 1.22 trở lên chỉ bảo đảm biến riêng khi language version của module/file đã chọn ngữ nghĩa mới. Task ghi các index khác nhau; `Wait` chờ trước khi đọc kết quả. Thứ tự task hoàn tất không cố định, nhưng vị trí kết quả đã được xác định nên output thành công ổn định.

Nếu Submit thất bại, task chưa được nhận nên caller cân bằng lại `wg.Add(1)` bằng `Done`, dừng gửi rồi vẫn chờ các task đã nhận. `Release` không phải cơ chế đợi kết quả nghiệp vụ; bước chờ ở đây do WaitGroup đảm nhiệm. `Submit` chỉ báo việc đã được nhận vào một worker; nó không trả kết quả task và không đợi task hoàn tất. Với task có thể panic hoặc bị treo, ứng dụng cần chính sách lỗi, deadline và cleanup riêng.

## Giới hạn worker chưa phải giới hạn admission

Admission là quyết định nhận thêm một công việc, giữ caller lại để chờ, hay từ chối trước khi công việc đi sâu vào hệ thống. Pool size chỉ đặt trần cho số worker đang chạy; muốn biết tải có được chặn thật không, cần theo cả caller đang đợi và dữ liệu họ còn giữ.

Hãy xét một service gọi database chỉ chịu được hai truy vấn đồng thời. Ta tạo pool sức chứa hai worker và cho tối đa ba caller được phép chờ bên trong `Submit`:

```go
func newDatabasePool() (*ants.Pool, error) {
    return ants.NewPool(2, ants.WithMaxBlockingTasks(3))
}
```

Khởi tạo pool một lần theo vòng đời của service; đừng tạo một pool mới cho mỗi request.

Giả sử A và B đang chạy. Khi C, D và E gọi `Submit`, cả ba có thể chờ vì pool đã hết worker. F gọi tiếp thì nhận `ants.ErrPoolOverload`: số caller đang chờ đã chạm giới hạn ba. Cấu hình này tạo một quy tắc admission rõ hơn, nhưng chưa giới hạn tất cả goroutine đã được server tạo hoặc dữ liệu mà chúng đang giữ.

Trong bản v2.12.1, những caller chờ nằm trong goroutine gọi `Submit`; pool chưa nhận task closure của họ vào một hàng đợi task độc lập. Khi worker rảnh, caller được đánh thức, kiểm tra lại điều kiện rồi mới giao task cho worker. Vì vậy mỗi caller đang chờ vẫn có thể giữ stack, request, closure và dữ liệu được closure bắt giữ. `MaxBlockingTasks` chỉ đếm caller chờ tại pool này.

| Thay đổi | Điều xảy ra khi hai worker đều bận | Điều cần nhớ |
| --- | --- | --- |
| `MaxBlockingTasks(3)`, `Nonblocking=false` | Ba caller đầu có thể đợi; caller kế tiếp nhận `ErrPoolOverload`. | Có giới hạn cho người đợi tại `Submit`, nhưng vẫn phải chặn đầu vào trước khi vô số handler tích tụ. |
| `Nonblocking=true` | `Submit` không đợi worker; task không thể được nhận ngay thì trả `ErrPoolOverload`. | Tùy chọn này làm `MaxBlockingTasks` không còn tác dụng. Caller phải từ chối, thử lại có kiểm soát hoặc chuyển sang hàng đợi do ứng dụng quản lý. |
| `MaxBlockingTasks` để mặc định bằng 0 và `Nonblocking=false` | Pool có thể để caller tiếp tục chờ mà không áp giới hạn này. | Worker vẫn có thể hữu hạn trong khi lượng caller và bộ nhớ đang giữ tăng tiếp. |

Ở phiên bản này, `NewPool(0)` có nghĩa là pool không giới hạn worker, không phải pool không chạy task. Nếu cần giới hạn hệ thống, hãy nối các lớp riêng: giới hạn request hoặc admission ở server, giới hạn worker tại pool, rồi dùng timeout/rate limit của dependency. `ants.Submit` không nhận `context.Context`; context của request không tự đánh thức một goroutine đã mắc trong lời gọi `Submit` blocking. Đặt chờ có thể hủy ở lớp ứng dụng hoặc dùng chế độ nonblocking khi phù hợp.

Đừng nhầm hàm tiện ích cấp package `ants.Submit` với một giới hạn nhỏ: trong v2.12.1, pool mặc định của package có capacity `math.MaxInt32`. Muốn đặt trần có ý nghĩa, hãy tạo pool riêng với capacity tường minh.

**Nếu đổi giả định:** giữ nguyên pool hai worker nhưng bật `Nonblocking=true`. Khi A và B đang chạy, C không còn chờ; `Submit` trả lỗi overload ngay. Số worker không đổi, nhưng chính sách nhận việc đã đổi từ “giữ caller chờ” thành “trả quyết định cho caller”.

Khi chọn capacity, bắt đầu từ tài nguyên đang thực sự giới hạn: CPU cho việc tính toán, connection/rate limit cho I/O, hoặc ngân sách bộ nhớ cho mỗi task đang giữ dữ liệu. Số worker là điểm bắt đầu để đo, không phải hằng số tối ưu. Theo dõi cả lượng việc đang chạy, caller chờ, thời gian chờ admission, overload và latency của dependency; nếu chỉ nhìn throughput tổng, hàng chờ tăng có thể bị che khuất.

## Worker rảnh được chọn theo cấu trúc nào?

Trong phiên bản đối chiếu, cấu hình thường dùng worker stack: worker trả về sau nằm trên đỉnh và được lấy trước. Khi bật PreAlloc, pool dùng loop queue dựa trên ring buffer. Đó là lựa chọn cấu trúc lưu worker rảnh, không phải cam kết thứ tự hoàn tất task.

LIFO có thể tạo cơ hội dùng lại worker vừa hoạt động; không nên suy thành bảo đảm dữ liệu vẫn nằm trong L1/L2 hoặc worker chạy trên cùng CPU. FIFO của cấu trúc queue cũng không bảo đảm công bằng cho mọi goroutine Submit, vì còn tranh khóa và lịch scheduler.

Nguồn đối chiếu: [worker_stack.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker_stack.go), [worker_loop_queue.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker_loop_queue.go).

## Chờ worker khác với chờ giành khóa

Các thao tác lấy/trả worker cần bảo vệ trạng thái pool. Phiên bản này dùng spin lock với atomic CAS, gọi `runtime.Gosched()` khi chưa lấy được khóa và tăng số lượt nhường theo exponential backoff có giới hạn. Đây là quyết định triển khai cho đoạn khóa ngắn; không chứng minh spin lock luôn hơn `sync.Mutex`. Mutex của Go cũng có fast path và cách park goroutine, không phải mỗi lần Lock đều đưa OS thread xuống ngủ.

Khi vấn đề là pool hết worker, chờ bằng `sync.Cond` cho phép goroutine tạm dừng thay vì liên tục kiểm tra. `Wait` nhả khóa và chờ; trước khi trả về nó lấy lại khóa. Caller phải kiểm tra lại điều kiện vì một goroutine khác có thể lấy worker trước. `Signal` không bảo đảm goroutine được đánh thức sẽ giành khóa đầu tiên.

Có hai thời gian chờ khác nhau: rất ngắn để giành khóa cấu trúc và có thể dài để có năng lực xử lý. Không nên dùng một vòng spin thay cho mọi loại chờ.

Đối chiếu [spinlock v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/pkg/sync/spinlock.go) và [sync.Cond](https://pkg.go.dev/sync#Cond).

## Channel nhỏ và đồng hồ cache giải quyết chi phí khác nhau

`workerChanCap` được tính lúc khởi tạo package: nếu `GOMAXPROCS(0)==1` thì chọn channel không buffer; nếu lớn hơn 1 thì chọn buffer 1. Đây không phải bộ điều chỉnh liên tục theo số core hay theo mọi thay đổi GOMAXPROCS sau đó. Channel không buffer tạo điểm gặp sender/receiver, không bảo đảm receiver được scheduler chạy ngay lập tức; buffer 1 cũng không khiến mọi lần gửi đều không block.

Một goroutine ticktock cập nhật thời gian cache mỗi 500 ms trong bản này. Từ v2.12.0, cache lưu timestamp nanosecond dạng số nguyên qua `atomic.StoreInt64`/`atomic.LoadInt64`, thay cho `time.Time`; worker cũng lưu thời điểm dùng gần nhất dưới dạng nanosecond. Đây là khác biệt giữa các phiên bản, không phải thuộc tính của API pool. Mục đích là giảm việc đọc đồng hồ trên đường nóng; đổi lại thời gian cache được cập nhật theo chu kỳ.

`time.Now()` không luôn là một system call theo cách đơn giản; nền tảng có thể có đường lấy thời gian nhanh. Kích thước struct hoặc số lệnh CPU cũng không đủ chứng minh chênh lệch hiệu năng tổng thể. [ants.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/ants.go) là nguồn cho những lựa chọn cụ thể này.

## Thu hồi worker và tái sử dụng object

Scavenger định kỳ xét worker rảnh đã quá thời hạn. Các cấu trúc của bản này tìm ranh giới thời gian bằng binary search trên thứ tự idle thích hợp. Tuy bước tìm ranh giới có chi phí logarit, tách danh sách, dịch/xóa phần tử và kết thúc nhiều worker vẫn có chi phí theo số phần tử cần xử lý; không gọi cả đợt cleanup là O(log n).

Worker struct còn được tái sử dụng qua `sync.Pool`, giúp giảm một phần allocation churn. Pool này có quyền bỏ object cache, nên không dùng nó như kho giữ tài nguyên sống lâu. Tái sử dụng struct cũng không có nghĩa mọi goroutine và mọi task của ứng dụng đều zero-allocation.

`PoolWithFuncGeneric[T]` cho phép định nghĩa hàm worker nhận T và `Invoke` truyền T, tránh phải tự assertion từ `any` trong code người dùng. Đây là lợi ích hợp đồng kiểu. Generic không bảo đảm mọi boxing/heap allocation biến mất hay mọi workload đều nhanh hơn; closure, T và phần xử lý bên trong vẫn ảnh hưởng.

Đối chiếu [PoolWithFuncGeneric v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/pool_func_generic.go).

## Panic và shutdown thuộc về hợp đồng nào?

Trong v2.12.1, panic thoát khỏi task được bắt ở biên worker. Mặc định, `ants` ghi giá trị panic cùng stack trace; có thể đặt `PanicHandler` để thay cách xử lý. Worker gặp panic kết thúc, nhưng `Submit` caller không nhận panic như một error, task cũng không tự được chạy lại. Nếu kết quả nghiệp vụ phải có trạng thái, hãy đưa kết quả hoặc lỗi qua kênh/result object do ứng dụng sở hữu; đừng dùng `Submit` như lời hứa task thành công.

`Release()` đánh dấu pool đã đóng, dọn worker đang rảnh và đánh thức caller chờ để họ nhận `ErrPoolClosed`. Một lời `Submit` đã qua bước kiểm tra trạng thái ban đầu đúng lúc `Release` chạy song song có thể đua với thao tác đóng. Vì vậy, đừng dùng `Release` làm cổng admission của service; hãy dừng nhận việc mới ở tầng ứng dụng trước. `Release` cũng không đợi các task đang chạy kết thúc. `ReleaseContext(ctx)` trong v2.12.1 thực hiện đóng rồi chờ worker cùng các goroutine nền liên quan dừng; nếu context hết hạn, lời gọi trả lỗi của context. Context này chỉ giới hạn thời gian chờ shutdown — nó không được truyền vào task và không buộc task dừng. Task cần dừng theo shutdown phải tự nhận context vòng đời của ứng dụng và hợp tác kiểm tra nó.

Ví dụ, owner của service có thể dùng `ReleaseContext` với deadline shutdown hữu hạn. Nếu deadline hết, service biết pool chưa xác nhận đã dừng hết worker; không nên coi lỗi timeout như xác nhận cleanup hoàn tất. `ReleaseContext(nil)` trở về hành vi đóng không chờ như `Release`. Chỉ reboot sau khi worker và goroutine nền trước đó đã dừng; bản v2.12.1 sửa lỗi reboot có thể reset pool khi worker/goroutine nền cũ chưa rời hẳn.

**Phạm vi phiên bản.** `ants v2.12.0` thêm `ReleaseContext`, nâng phiên bản Go tối thiểu lên 1.19 và chuyển timestamp cache sang nanosecond. Bản vá `v2.12.1` sửa tài liệu `WithNonblocking` và lỗi đồng bộ vòng đời worker/reboot. Chi tiết stack/queue, spin lock, channel và ticktock trong bài chỉ là ảnh chụp mã nguồn của `v2.12.1`; hợp đồng sử dụng nên được kiểm tra lại theo phiên bản mà dự án ghim.

## Chọn giới hạn theo tài nguyên, không theo một con số đẹp

Nếu task chờ network, số worker hợp lý có thể khác task bão hòa CPU. Cần xét giới hạn database, thời gian giữ dữ liệu, số caller chờ và yêu cầu latency. Đừng chuyển hàng triệu task từ goroutine chạy sang goroutine chờ rồi coi vấn đề tải đã được giải quyết.

Một task giữ worker mà Submit công việc khác vào cùng pool có giới hạn có thể tạo bế tắc: mọi worker đều chờ một công việc chưa có worker nhận. Cần thiết kế cách phân rã tác vụ và quan hệ chờ, không chỉ tăng size cho lần chạy hiện tại.

**Tự kiểm tra.** Pool size 10 có bảo đảm chỉ 10 request sống trong ứng dụng không? Không: request đang chờ nhận worker hoặc chờ ở tầng khác vẫn sống. Cần giới hạn admission và backpressure toàn luồng.

**Có nên mặc định dùng pool cho mọi goroutine không?** Không. Go đã quản lý goroutine nhẹ; pool thêm giới hạn, chính sách chờ và chi phí điều phối. Chọn khi có nhu cầu rõ về concurrency hoặc tái sử dụng, rồi đo đúng workload.

Đọc [goroutine](/vi/notes/go/goroutines/) và [channel](/vi/notes/go/channels/) để hiểu vòng đời trước khi tối ưu pool.

## Tài liệu đối chiếu phiên bản

- [Tài liệu package ants v2.12.1](https://pkg.go.dev/github.com/panjf2000/ants/v2@v2.12.1), [ants.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/ants.go), [worker.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker.go) và [options.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/options.go).
- [Phát hành ants v2.12.0](https://github.com/panjf2000/ants/releases/tag/v2.12.0) và [bản vá v2.12.1](https://github.com/panjf2000/ants/releases/tag/v2.12.1).
- Hợp đồng [`sync.Cond`](https://pkg.go.dev/sync#Cond) và [context](https://pkg.go.dev/context).

---
title: "Pipeline, fan-out và fan-in: chia việc, gom kết quả, dừng đúng cách"
category: "Go"
tags: ["golang", "concurrency", "pipeline", "channels", "cancellation"]
description: "Theo một giá trị qua các stage Go, phân biệt chia việc với phát tán, giới hạn lượng việc đang chờ và đóng pipeline sau khi mọi sender đã kết thúc."
updated: 2026-11-27
translationKey: "go/pipelines-fan-in-and-fan-out"
---

Hãy tưởng tượng một dịch vụ cần tính dấu vân tay cho hàng nghìn tệp. Một goroutine tìm tệp, một nhóm worker đọc và tính toán, còn một consumer thu kết quả. Nếu chỉ tạo một goroutine cho mỗi tệp, lượng việc đang chạy có thể tăng theo số tệp. Nếu chỉ có một worker, CPU hoặc I/O có thể bị bỏ phí. Ta cần chia chương trình thành các bước có giới hạn, cho dữ liệu đi qua đúng thứ tự trách nhiệm, và vẫn dừng được khi người nhận không cần kết quả nữa.

Trong Go, ta thường nối các bước ấy bằng channel. Một pipeline làm rõ dữ liệu đi từ đâu, ai xử lý nó, ai chịu áp lực khi bước sau chậm, và ai chịu trách nhiệm kết thúc từng channel. Nó không tự bảo đảm chương trình chạy nhanh hơn hay giữ nguyên thứ tự đầu vào. Những điều đó phải được thiết kế riêng.

## Pipeline nối các stage bằng channel

Go không định nghĩa một kiểu `Pipeline` đặc biệt. Đây là một cách tổ chức chương trình: một chuỗi **stage** nhận dữ liệu từ upstream, biến đổi dữ liệu, rồi gửi kết quả downstream. Stage đầu thường tạo dữ liệu; stage cuối tiêu thụ hoặc ghi dữ liệu.

Ví dụ xử lý đơn hàng có thể đi theo đường:

`đọc ID → tải đơn hàng → tính tổng → ghi báo cáo`

Mỗi mũi tên là một giao tiếp có thể chặn. Producer chờ nếu queue đã đầy; consumer chờ nếu chưa có item. Khi consumer chậm, áp lực truyền ngược về producer thay vì để mỗi stage âm thầm tích lũy vô hạn. [Bài về channel và buffer](/vi/notes/go/channels/) giải thích hợp đồng gửi, nhận, đóng và sức chứa; ở đây ta dùng chúng để tổ chức nhiều stage và worker.

Một stage có thể chỉ là hàm đồng bộ nếu chưa cần concurrency. Chỉ tách goroutine khi ta muốn các công việc độc lập chồng lấp nhau, hoặc cần xử lý song song. Channel là đường trao đổi giữa những stage ấy, không phải lý do tự thân để biến mọi hàm thành goroutine.

## Fan-out chia việc cho worker

**Fan-out** là cho nhiều worker nhận từ cùng một input channel. Khi một job tới, một worker nhận job đó; các worker còn lại không nhận bản sao của cùng job. Đây là cách phân phối việc, không phải phát thông báo cho tất cả worker.

```text
                       ┌─ worker A ─┐
producer ── jobs ──────┼─ worker B ─┼── results
                       └─ worker C ─┘
```

Một queue dùng chung thường giúp mỗi worker tự nhận việc tiếp theo khi sẵn sàng. Số worker giới hạn số phép tính đang hoạt động; capacity của `jobs` giới hạn số job có thể chờ trong channel. Hai con số trả lời hai câu hỏi khác nhau:

| Cơ chế | Giới hạn điều gì? | Khi chạm giới hạn |
| --- | --- | --- |
| `workerCount` | Số phép xử lý đang chạy | Job tiếp theo phải chờ worker rảnh |
| Capacity của `jobs` | Số job đang xếp trong channel | Producer phải chờ gửi hoặc quan sát cancellation |
| Capacity của `results` | Số kết quả đang đợi consumer | Worker phải chờ gửi hoặc quan sát cancellation |

Đây là các giới hạn tài nguyên khác nhau. `workerCount` giới hạn số việc đang chạy; buffer giới hạn số message chờ trong một queue. Nếu mỗi worker giữ một connection tới database, số worker còn quyết định áp lực lên connection pool; nếu worker giữ buffer lớn trong bộ nhớ, giới hạn concurrency cũng ảnh hưởng bộ nhớ đang dùng. Một buffer hữu hạn không tự giới hạn tổng input, kết quả đang giữ ở nơi khác hay dữ liệu mà mỗi worker đã lấy ra khỏi queue. Hãy vẽ từng chỗ giữ tài nguyên rồi đặt giới hạn ở đúng chỗ.

Nếu mọi worker cùng nhận một channel, một lần gửi vẫn được một receiver nhận. Muốn mỗi worker cùng thấy một sự kiện, phải thiết kế broadcast hoặc gửi bản sao một cách tường minh. Đừng nhầm fan-out phân phối job với fan-out phát thông báo.

## Fan-in gom kết quả và cần một chủ sở hữu đóng

**Fan-in** gom kết quả từ nhiều worker về một output channel hoặc một collector. Worker có thể hoàn thành theo thứ tự khác với lúc nhận job. Vì thế, một channel kết quả dùng chung gom được dữ liệu nhưng không sắp xếp lại nó.

Nếu nhiều worker gửi vào cùng `results`, không worker riêng lẻ nào có thể biết mình là sender cuối cùng. Để một coordinator chờ toàn bộ sender xong rồi mới đóng channel:

```text
worker A ─┐
worker B ─┼── results ── collector
worker C ─┘       ↑
          coordinator đóng sau Wait
```

Đóng output quá sớm làm lần gửi sau panic. Không đóng output thì consumer dùng `range` có thể chờ mãi. Quy tắc sở hữu ở đây rất cụ thể:

- Producer sở hữu `jobs` vì nó là nơi phát job và biết khi nào không còn gửi nữa.
- Worker chỉ gửi vào `results`; chúng không tự đóng channel chung.
- Coordinator đợi mọi producer/worker có thể gửi vào output kết thúc, rồi đóng `results` đúng một lần.
- Consumer đọc tới khi `results` đóng; consumer không đóng channel mà mình chỉ nhận.

`WaitGroup` ở đây là hàng rào hoàn tất: coordinator chỉ đóng sau khi các hàm đã đăng ký trả về. Nó không hủy công việc. Vòng đời và hợp đồng của primitive này được giải thích trong [bài WaitGroup và Cond](/vi/notes/go/waitgroups-conditions-and-lifecycles/).

## Consumer dừng sớm phải báo upstream

Một pipeline chạy hết dữ liệu có thể để mỗi stage nhận tới khi input đóng. Nhưng consumer đôi khi chỉ cần một phần kết quả, hoặc phát hiện lỗi rồi trả về. Nếu nó ngừng đọc mà worker vẫn gửi, worker có thể kẹt ở send; producer có thể kẹt khi queue job đầy. Chỉ thêm một buffer lớn hơn thường chỉ trì hoãn lúc kẹt.

Truyền cùng một `context.Context` qua các stage để mỗi điểm chờ có đường thoát. [Bài về Context](/vi/notes/go/context/) phân biệt yêu cầu hủy với việc xác nhận công việc đã dừng; pipeline cần cả hai. Khi cancellation xảy ra, producer và worker phải quan sát nó ở chỗ gửi hoặc nhận có thể block. Nếu một phép tính hoặc lời gọi I/O không kiểm tra context, context không thể cưỡng ép nó dừng giữa chừng.

`select` không ưu tiên nhánh `ctx.Done()`. Nếu gửi kết quả và cancellation cùng sẵn sàng, một trong các nhánh có thể được chọn. Vì vậy cancellation là giao thức hợp tác, không phải thao tác preempt. Code có thể kiểm tra `ctx.Err()` trước vòng lặp để không bắt đầu thêm việc khi đã biết mình bị hủy; một giao tiếp đang tranh chấp với cancellation vẫn có thể hoàn tất.

## Capacity giới hạn queue chứ không tự đặt trần bộ nhớ

Một buffered channel có `C` vị trí chỉ giữ tối đa `C` giá trị chờ trong chính channel đó. Nó không tự giới hạn số goroutine, số job một upstream đã tạo, dữ liệu một stage đang xử lý, hay kết quả mà collector giữ ngoài channel. Muốn pipeline có giới hạn rõ, phải xem đồng thời số worker, mọi queue, các giá trị đang nằm trong stack của goroutine, và cách producer tạo nguồn.

Trong ví dụ dưới đây có ba worker, queue job chứa tối đa hai job và queue kết quả chứa tối đa hai kết quả. Ngoài các queue, mỗi worker có thể đang giữ một job/kết quả, và producer có thể đang giữ job tiếp theo khi chờ gửi. Đây là giới hạn số item đang ở trong pipeline, không phải giới hạn byte tuyệt đối: một item có thể chứa một slice lớn hoặc tham chiếu tới một object lớn.

Ví dụ còn sao chép `values` và cuối cùng gom toàn bộ kết quả vào slice, nên bộ nhớ tổng thể vẫn tăng theo số đầu vào. Với luồng dữ liệu lớn, hãy đọc nguồn theo từng phần và phát kết quả cho nơi tiêu thụ thay vì nạp sẵn toàn bộ đầu vào. Buffer là ngân sách queue; số worker là ngân sách xử lý đồng thời; chúng không thay thế quyết định về tổng dữ liệu cần giữ.

## Dựng một pipeline có worker cố định

Hàm dưới đây có một producer, ba worker cùng nhận `jobs`, và một output chung. Hai capacity được cấu hình riêng. Ví dụ giả định `ctx` không nil; các giá trị nhỏ trong phần minh họa nằm trong miền mà phép bình phương vừa `int`.

```go
import (
    "context"
    "errors"
    "fmt"
    "sync"
)

type Job struct {
    Sequence int
    Value    int
}

type Result struct {
    Sequence int
    Value    int
}

func squarePipeline(
    ctx context.Context,
    values []int,
    workerCount, jobCapacity, resultCapacity int,
) (<-chan Result, error) {
    if ctx == nil {
        return nil, errors.New("ctx must not be nil")
    }
    if workerCount < 1 {
        return nil, errors.New("workerCount must be positive")
    }
    if jobCapacity < 0 || resultCapacity < 0 {
        return nil, errors.New("channel capacities must not be negative")
    }

    // Copy before starting goroutines; the caller may reuse its slice after return.
    inputs := append([]int(nil), values...)
    jobs := make(chan Job, jobCapacity)
    results := make(chan Result, resultCapacity)

    var tasks sync.WaitGroup

    tasks.Go(func() {
        defer close(jobs)

        for sequence, value := range inputs {
            if ctx.Err() != nil {
                return
            }

            job := Job{Sequence: sequence, Value: value}
            select {
            case jobs <- job:
            case <-ctx.Done():
                return
            }
        }
    })

    for worker := 0; worker < workerCount; worker++ {
        tasks.Go(func() {
            for {
                if ctx.Err() != nil {
                    return
                }

                var job Job
                var ok bool
                select {
                case <-ctx.Done():
                    return
                case job, ok = <-jobs:
                    if !ok {
                        return
                    }
                }

                if ctx.Err() != nil {
                    return
                }

                result := Result{
                    Sequence: job.Sequence,
                    Value:    job.Value * job.Value,
                }

                select {
                case results <- result:
                case <-ctx.Done():
                    return
                }
            }
        })
    }

    // This coordinator is the sole owner that closes the shared output.
    go func() {
        tasks.Wait()
        close(results)
    }()

    return results, nil
}
```

`WaitGroup.Go` có từ Go 1.25; hàm truyền vào không được panic. Tất cả tác vụ được đăng ký trước khi coordinator gọi `Wait`. Producer là sender duy nhất của `jobs` và đóng channel đó sau khi gửi xong. Nhiều worker gửi chung `results`; coordinator chờ cả producer lẫn worker rồi mới đóng output. Cách này bảo đảm không còn sender nào chạy khi `results` đóng.

Hàm sao chép slice trước khi tạo goroutine nên caller có thể sửa hoặc dùng lại slice sau khi `squarePipeline` trả về. Caller vẫn không được sửa đồng thời trong lúc hàm đang sao chép nó.

## Thứ tự hoàn tất có thể khác thứ tự đầu vào

Giả sử producer phát `[3, 2, 5, 4]` với sequence lần lượt `0, 1, 2, 3`. Worker xử lý mỗi số trong thời gian khác nhau. Một lịch chạy hợp lệ có thể trả sequence `1`, rồi `2`, rồi `0`, rồi `3`. Channel không khôi phục thứ tự producer đã gửi; nó chỉ truyền mỗi kết quả khi worker gửi.

Nếu caller chỉ cần kết quả cuối cùng theo thứ tự đầu vào, giữ sequence trong `Result` rồi đặt mỗi kết quả vào đúng vị trí. Phần thu thập này chạy ở một goroutine nên mỗi vị trí chỉ được ghi bởi collector:

```go
func collectInOrder(values []int, results <-chan Result) []int {
    ordered := make([]int, len(values))
    for result := range results {
        ordered[result.Sequence] = result.Value
    }
    return ordered
}
```

Với đầu vào trên, kết quả sắp theo sequence là `[9, 4, 25, 16]`, bất kể worker hoàn tất theo lịch nào. Caller có thể tạo pipeline và tiêu thụ hết output như sau:

```go
func runAll(values []int) {
    ctx, cancel := context.WithCancel(context.Background())
    defer cancel()

    results, err := squarePipeline(ctx, values, 3, 2, 2)
    if err != nil {
        return
    }

    ordered := collectInOrder(values, results)
    fmt.Println(ordered)
}
```

Ví dụ này giả định pipeline chạy hết batch; nếu cancellation xảy ra giữa chừng, các vị trí chưa có kết quả vẫn giữ giá trị 0. Vì thu toàn bộ batch, `ordered` cần O(n) bộ nhớ. Nếu vừa phải xuất đúng thứ tự vừa xử lý một luồng vô hạn, một kết quả sớm có thể bị giữ lại trong khi nhiều kết quả sau nó đã hoàn thành. Hãy giới hạn “cửa sổ” sequence còn đang được phát: khi khoảng cách tới sequence kế tiếp quá lớn, producer phải chờ. Nếu không, reorder buffer có thể tăng vô hạn dù channel và số worker đều có giới hạn.

## Hủy là yêu cầu; đóng output mới xác nhận đã xong

Nếu caller đọc một kết quả rồi không cần phần còn lại, nó phải báo hủy để producer và worker rời khỏi những điểm gửi/nhận có thể block. Sau đó vẫn cần đọc tới khi output đóng để biết các goroutine do pipeline sở hữu đã kết thúc:

```go
func consumeFirst(cancel context.CancelFunc, results <-chan Result) {
    for result := range results {
        fmt.Println(result)
        cancel()

        // Drain until the coordinator closes output after every task exits.
        for range results {
        }
        return
    }
}
```

Goroutine coordinator chờ cả producer lẫn worker. Vì vậy, khi `results` đóng, các stage đã đăng ký đều trả về; coordinator đã tới thao tác đóng output và không còn việc nào khác. Đây là ranh giới hoàn tất mà consumer cần cho pipeline này, chứ không chỉ là caller đã gửi cancellation. Một dependency I/O phải tự nhận và quan sát context; nếu dependency không dừng, `Wait` và việc đóng output cũng phải đợi nó. [Bài về Context](/vi/notes/go/context/) giải thích thêm vì sao `cancel()` không phải là join.

## Các quyết định cần tách riêng

| Câu hỏi | Cơ chế phù hợp | Điều cơ chế đó không tự giải quyết |
| --- | --- | --- |
| Bao nhiêu phép xử lý có thể chạy cùng lúc? | Số worker cố định | Không giới hạn dữ liệu đã được nạp vào nguồn hoặc collector |
| Producer phải làm gì khi consumer chậm? | Buffer hữu hạn tạo backpressure | Buffer lớn không ngăn leak nếu consumer bỏ đọc |
| Consumer dừng sớm thì sao? | Cancellation được mọi điểm chờ quan sát, sau đó join | Cancellation không cưỡng ép lời gọi không hợp tác dừng |
| Cần output theo thứ tự đầu vào? | Sequence ID và bước reorder | Sequence ID không giới hạn bộ nhớ nếu đầu vào tiếp tục vượt trước |
| Khi nào đóng output? | Coordinator đóng sau khi mọi sender xong | Một worker riêng không thể tự nhận mình là sender cuối cùng |
| Một worker lỗi thì ai giữ lỗi đầu tiên? | Giao thức lỗi hoặc nhóm xử lý lỗi được thiết kế riêng | WaitGroup và channel kết quả không tự chọn chính sách lỗi |

Pipeline không bắt buộc mọi stage phải đồng thời hoặc mọi kết quả phải đi qua buffer. Hãy bắt đầu từ số việc độc lập, tốc độ producer/consumer, giới hạn tài nguyên, yêu cầu thứ tự và cách rời khỏi pipeline. Sau đó chọn số worker, capacity và giao thức cancellation để trả lời từng điều ấy.

## Tự kiểm tra

Ba worker xử lý các sequence `0`, `1`, `2`. Sequence `0` chậm nhất; sequence `2` xong trước. Caller bắt buộc trả kết quả theo thứ tự ban đầu và không muốn giữ vô hạn các kết quả đi trước. Chỉ thêm `Sequence` vào `Result` đã đủ chưa?

**Chưa.** Sequence ID cho phép nhận ra thứ tự đúng, nhưng nếu producer tiếp tục phát việc trong lúc sequence `0` chưa xong, collector có thể phải giữ mọi kết quả phía sau nó. Cần thêm một cửa sổ hữu hạn cho số sequence đang hoạt động hoặc đang chờ sắp xếp; khi cửa sổ đầy, chặn producer tới khi kết quả kế tiếp được phát. Việc giữ thứ tự và giới hạn bộ nhớ là hai yêu cầu liên quan nhưng khác nhau.

## Nguồn đọc và phạm vi áp dụng

- *Clean Code*, 2nd Edition, Chương 22, mục Know Your Execution Models/Producer-Consumer, PDF p.476: tài nguyên bị giới hạn có thể là pool connection hay buffer có kích thước cố định; queue nối producer và consumer bằng điều kiện đầy/rỗng. Đây là nguyên lý thiết kế; ví dụ Java trong sách không được dùng làm hợp đồng `sync` của Go.
- [Go Concurrency Patterns: Pipelines and cancellation](https://go.dev/blog/pipelines) — định nghĩa pipeline theo stage, fan-out/fan-in, đóng output sau WaitGroup, receiver dừng sớm, cancellation và bounded parallelism; công bố 13/03/2014, truy cập 31/10/2026. Bài này hiện đại hóa ví dụ `done` thành `context.Context`.
- [Package context](https://pkg.go.dev/context@go1.27.4) — truyền cancellation và `Done`, hợp đồng Go 1.27.4, đối chiếu ngày 27/11/2026.
- [Package sync: WaitGroup](https://pkg.go.dev/sync@go1.27.4#WaitGroup) — `WaitGroup.Go`, `Wait`, và đồng bộ khi tác vụ hoàn tất; Go 1.27.4, đối chiếu ngày 27/11/2026.
- [Go specification: select statements](https://go.dev/ref/spec#Select_statements) — khi nhiều nhánh giao tiếp cùng tiến hành được, một nhánh được chọn pseudo-random đồng đều; kiểm tra ngày 27/11/2026.
- [Go memory model](https://go.dev/ref/mem) — gửi/nhận channel và quan hệ đồng bộ; kiểm tra ngày 27/11/2026.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments) — vòng đời goroutine cần có điểm kết thúc rõ.

Các lịch chạy trong bài là những lịch có thể xảy ra theo hợp đồng đã nêu, không phải thứ tự Go hứa sẽ lặp lại. Code được rà bằng suy luận; không chạy ví dụ hoặc tests trong lượt này.

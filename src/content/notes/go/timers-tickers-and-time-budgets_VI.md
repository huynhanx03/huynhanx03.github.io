---
title: "Timer, ticker và ngân sách thời gian"
category: "Go"
tags: ["golang", "time", "timer", "ticker", "context", "concurrency"]
description: "Phân biệt đơn vị thời gian, timer một lần, ticker định kỳ và deadline tổng để timeout, retry và lịch nền không vượt ngân sách hay dựa vào hành vi sai phiên bản Go."
updated: 2026-11-28
translationKey: "go/timers-tickers-and-time-budgets"
---

Một lời gọi dịch vụ chậm có thể làm cả luồng retry kéo dài hơn giới hạn mà caller đã đặt. Một ticker chạy chậm có thể bỏ qua vài nhịp mà chương trình vẫn tưởng mình đã nhận đủ. Cả hai lỗi đều bắt đầu từ việc coi thời gian như một con số đơn giản, trong khi mỗi API lại mang một hợp đồng khác nhau.

Bài này phân biệt `time.Duration`, thời điểm trên đồng hồ, timer một lần, ticker lặp lại và deadline của `context`. Ta sẽ theo một vòng retry có cả giới hạn cho từng lần thử lẫn ngân sách chung, rồi xét điều gì thay đổi khi module dùng timer semantics từ Go 1.23.

Các đoạn Go ngắn là mảnh code để đặt vào hàm thích hợp; hãy thêm import cần thiết và thay thao tác mẫu bằng operation của ứng dụng. Hàm retry và vòng ticker là ví dụ đầy đủ hơn, nhưng vẫn cần import như phần giải thích ghi rõ. Không có đoạn nào được chạy trong lượt viết.

## Đơn vị của Duration nằm trong kiểu, không nằm trong con số

`time.Duration` là một kiểu có tên được định nghĩa dựa trên `int64`; giá trị của nó đếm nanosecond. Nó không lưu một nhãn như “mili giây” bên cạnh con số. Vì vậy, một untyped numeric constant có thể truyền vào nơi cần `time.Duration`, nhưng compiler không thể biết người viết định hiểu con số ấy theo giây hay mili giây.

```go
ticker := time.NewTicker(1000)
defer ticker.Stop()
```

Lệnh này hợp lệ, nhưng `1000` nghĩa là 1.000 nanosecond, tức 1 microsecond; nó không có nghĩa là một giây. Đó là lỗi #75 trong sách. Tên API có thể nhận “duration”, nhưng một số trần vẫn không nói được đơn vị mà con người muốn biểu đạt.

Hãy dùng hằng số có đơn vị hoặc phép nhân với hằng số đơn vị:

```go
secondTicker := time.NewTicker(time.Second)
millisecondTicker := time.NewTicker(250 * time.Millisecond)
microsecondTicker := time.NewTicker(time.Microsecond)
```

`time.Duration` là **defined type**, không phải alias của `int64` theo nghĩa chính xác của Go. Một literal `1000` là untyped constant nên có thể biểu diễn thành `time.Duration`, nhưng một biến `int` thông thường không tự chuyển thành `time.Duration`. Nếu cấu hình đưa số nguyên mili giây vào, hãy chuyển đổi có chủ đích sau khi xác thực:

```go
milliseconds := 250
period := time.Duration(milliseconds) * time.Millisecond
```

Nếu đầu vào đến từ file cấu hình hoặc biến môi trường, chuỗi có đơn vị giúp người đọc kiểm tra dễ hơn:

```go
period, err := time.ParseDuration("250ms")
if err != nil {
    return err
}
```

`ParseDuration` nhận các đơn vị `ns`, `us`/`µs`, `ms`, `s`, `m` và `h`. Khi đổi một số nguyên rất lớn sang `time.Duration` rồi nhân với đơn vị, phép nhân vẫn có thể tràn `int64`; hãy kiểm tra miền cấu hình trước khi nhân. Giá trị dương, âm và bằng không cũng không có cùng hành vi ở mọi API: `NewTicker` panic nếu chu kỳ không dương, trong khi `Sleep` trở về ngay với duration không dương.

## Dùng monotonic clock để đo thời gian đã trôi qua

Đồng hồ treo tường trả lời “bây giờ là mấy giờ?”, còn monotonic clock trả lời “đã trôi qua bao lâu?”. NTP hoặc thao tác đồng bộ giờ có thể làm wall clock nhảy tới trước hay lùi về sau. Nếu lấy hai mốc lịch rồi trừ để đo một lời gọi, kết quả có thể bị ảnh hưởng bởi cú nhảy ấy.

Giá trị do `time.Now()` trả về thường mang cả hai thành phần. Khi hai `time.Time` đều còn monotonic reading, phép trừ và so sánh của package `time` dùng thành phần monotonic. Vì thế, cách quen thuộc này phù hợp để đo thời lượng:

```go
started := time.Now()
doWork()
elapsed := time.Since(started)
```

`time.Until(deadline)` và so sánh `time.Now().Before(deadline)` cũng dùng monotonic reading nếu có. Ngược lại, marshal một `time.Time` thành JSON, parse lại, hoặc dựng nó từ Unix timestamp không khôi phục monotonic reading: dữ liệu ấy biểu diễn thời điểm lịch, không mang đồng hồ tiến trình ban đầu. Đừng serialize một mốc rồi kỳ vọng dùng nó như đồng hồ đo elapsed đáng tin cậy.

Monotonic clock không biến timer thành lịch thực thi chính xác. `NewTimer(d)` gửi thời điểm sau *ít nhất* duration đó; độ phân giải còn tùy runtime, hệ điều hành và phần cứng. Hãy hiểu timeout là giới hạn để operation hợp tác dừng, không phải cam kết hàm sẽ được ngắt đúng tại nanosecond của deadline.

Trên một số hệ thống, monotonic clock có thể ngừng đếm khi máy ngủ; khi đó phép trừ không nhất thiết bằng tổng thời gian lịch đã trôi qua. Nếu yêu cầu nghiệp vụ phải tính cả khoảng máy sleep, cần chọn biểu diễn thời gian phù hợp với yêu cầu ấy thay vì mặc định mọi phép đo đều bao gồm nó.

## Timer, timeout và ticker giải quyết ba việc khác nhau

Các tên gọi gần nhau nhưng vai trò khác nhau:

| Công cụ | Câu hỏi nó trả lời | Khi phù hợp |
| --- | --- | --- |
| `time.Timer` | Một sự kiện có thể xảy ra sau bao lâu? | Chờ một lần, có thể cần dừng hoặc đặt lại timer. |
| `context.WithTimeout` | Một operation còn bao lâu trước khi bị yêu cầu dừng? | Truyền deadline và cancellation qua chuỗi lời gọi. |
| `time.Ticker` | Khi nào có thể thử chạy công việc định kỳ tiếp theo? | Thức dậy theo nhịp để kiểm tra hoặc làm mới trạng thái. |

Timer phát một mốc qua channel `C`; nó không buộc hàm đang chạy phải dừng. Context đóng `Done` khi deadline đến hoặc caller hủy, nhưng operation phải quan sát tín hiệu ấy. Ticker gửi thời điểm qua channel, nhưng không tích lũy một hàng đợi đầy đủ mọi nhịp đã trôi qua.

`time.After(d)` tiện khi chỉ cần một channel cho một lần chờ. `time.NewTimer(d)` trả về cả timer, nên code sở hữu có thể gọi `Stop` hoặc `Reset`. `context.WithTimeout(parent, d)` tạo một deadline cho operation và trả về hàm `cancel` để giải phóng tài nguyên context sớm khi operation hoàn tất. Không dùng `time.Sleep` để thay những API này nếu goroutine cần phản ứng khi context bị hủy.

`time.After` trả về `<-chan time.Time`: caller chỉ nhận được giá trị, không có quyền đóng channel vì package `time` sở hữu phía gửi. Nó cũng không trả handle để stop hoặc reset timer. Nếu công việc cần tín hiệu hủy xuyên nhiều hàm, dùng context; nếu chính owner phải dừng hay đặt lại timer, dùng `NewTimer`.

## Lời khuyên về time.After đổi từ Go 1.23

Sách đặt tên #76 là “time.After và memory leaks”. Ví dụ của sách lặp `time.After(time.Hour)` mỗi lần nhận message. Trên Go 1.15, mỗi timer chưa hết hạn giữ tài nguyên tới khi timeout tới; nếu message đến liên tục, các channel timer cũ không còn được nhận nhưng vẫn tồn tại. Kích thước khoảng 200 byte mỗi timer trong sách là số đo cho ví dụ và runtime thời đó, không phải hằng số của Go.

Sách cũng minh họa `context.WithTimeout` cho mỗi vòng lặp: nếu event đến trước timeout, nhánh nhận event gọi hàm cancel để kết thúc ngân sách chờ đó. Trong code chạy lâu, phải gọi cancel trên mọi đường kết thúc sớm; đặt `defer cancel()` trực tiếp bên trong vòng lặp có thể giữ các context con tới khi hàm ngoài cùng trả về. Context hợp với việc truyền deadline/cancellation tới operation; nó không phải bản thay thế mặc định nhẹ hơn cho mọi timer.

Go 1.23 thay đổi vòng đời timer: timer không còn được tham chiếu có thể được garbage collector thu hồi trước khi hết hạn. Tài liệu package `time` hiện hành nói không cần chọn `NewTimer` chỉ để tránh giữ một timer không còn được tham chiếu khi `After` diễn đạt đúng nhu cầu. Vì vậy, không nên lặp lại lời khuyên trong sách rằng gọi `time.After` trong vòng lặp luôn giữ mọi timer tới deadline.

Điều kiện bật đã thay đổi theo phiên bản. Với Go 1.23 đến 1.26, release notes gắn hành vi mới với dòng `go` của **main module**; cấu hình `GODEBUG=asynctimerchan=1` có thể khôi phục hành vi channel cũ. Từ Go 1.27, `asynctimerchan` bị gỡ và channel do package `time` tạo luôn đồng bộ, bất kể dòng `go` trong `go.mod` hay `GODEBUG`. Tài liệu `time` hiện hành cũng xác nhận timer không còn được tham chiếu có thể được thu hồi. Nếu phải hỗ trợ toolchain cũ hoặc cấu hình tương thích cũ, hãy kiểm tra đúng hợp đồng của phiên bản đó thay vì suy từ Go mới.

Đây không phải lý do để chọn một API bất kể ngữ cảnh. Dùng `After` khi cần một lần chờ ngắn và dễ đọc; dùng `NewTimer` khi cần chủ động dừng, tái sử dụng hoặc theo dõi vòng đời timer. Nếu vòng lặp tạo rất nhiều timeout có chủ đích, hãy đo workload thật và xem chi phí cấp phát, số lần đánh thức cùng độ phức tạp quản lý; Go hiện hành không bảo đảm một API luôn nhanh nhất cho mọi tình huống.

## Stop và Reset phụ thuộc timer semantics của project

Trước Go 1.23, channel `Timer.C` được buffer một giá trị. Timer có thể đã đặt một tick cũ vào channel khi `Stop` hoặc `Reset` trả về; code tái sử dụng timer phải làm theo quy tắc stop rồi drain trước khi đặt lại, và phải bảo đảm không có receiver cạnh tranh làm thay đổi trạng thái mà mình đang drain.

Với semantics mới, timer channel đồng bộ và không buffer. Sau khi `Stop` hoặc `Reset` trả về, receiver không thể nhận tick cũ từ lần cài đặt trước. Từ Go 1.27, đây là hành vi của package `time` bất kể dòng `go` trong module. Trên Go 1.23–1.26, dòng `go` và `GODEBUG=asynctimerchan=1` còn có thể chọn hành vi cũ; các toolchain trước Go 1.23 cũng dùng hợp đồng channel cũ. Không áp dụng máy móc đoạn drain của code cũ: với channel đồng bộ, một receive chờ drain có thể treo.

`Stop` trả `true` nếu nó ngăn timer đang chạy phát; trả `false` nếu timer đã hết hạn hoặc đã bị dừng. `false` không tự nói “có một giá trị đang đợi” trong mọi phiên bản và trạng thái; quy tắc drain chỉ áp dụng khi tái sử dụng channel timer dưới semantics cũ.

Đừng gộp `time.AfterFunc` vào cùng quy tắc với timer channel. Với timer gọi hàm, `Stop` trả `false` không chờ callback cũ hoàn thành; `Reset` có thể lên lịch một callback khác trong khi callback trước vẫn chạy. Nếu hai lần callback chạm cùng state, phải điều phối chúng bằng cơ chế đồng bộ riêng.

`Stop` vẫn có ý nghĩa khi muốn ngừng công việc định thời; từ Go 1.23, nó không còn cần chỉ để giúp GC thu hồi một timer không được tham chiếu. Hai lý do đó khác nhau: một bên là vòng đời nghiệp vụ, bên kia là khả năng thu hồi bộ nhớ.

## Một retry cần hai giới hạn

Một lần thử không nên được phép chờ vô hạn. Nhưng chỉ giới hạn từng lần thử cũng chưa giới hạn tổng thời gian: ba lần thử, mỗi lần 2 giây, cộng hai lần chờ 500 ms có thể tiêu tốn hơn 7 giây. Vòng retry cần tách hai ngân sách:

| Giới hạn | Bao trùm điều gì? | Tác dụng |
| --- | --- | --- |
| Deadline tổng | Tất cả lần thử và khoảng nghỉ giữa chúng | Giữ lời hứa thời gian với caller. |
| Timeout mỗi lần thử | Một operation cụ thể | Không để một dependency chậm chiếm hết ngân sách còn lại. |

Context con không kéo dài deadline cha. Nếu caller còn 400 ms, `WithTimeout(callerCtx, 2*time.Second)` tạo operation có deadline hiệu lực không muộn hơn 400 ms ấy. Nhưng nếu mỗi lần thử được tạo từ `context.Background()`, mỗi lần có thể bắt đầu lại một khoảng thời gian mới và vượt quá deadline của caller.

Ngân sách tổng cũng chỉ phát tín hiệu. Một operation tùy biến bỏ qua `ctx.Done()` có thể tiếp tục sau deadline; wrapper không thể cưỡng bức nó kết thúc. Hãy truyền context tới API hỗ trợ nó, hoặc thiết kế deadline/đóng resource riêng cho I/O không hỗ trợ context.

## Theo dõi từng lần thử trong một ngân sách tổng

Giả sử caller dành 450 ms cho cả operation, mỗi lần thử tối đa 150 ms và giữa các lần chờ 50 ms. Lần đầu trả lỗi sau 80 ms; lần hai hết timeout 150 ms. Timeline dự kiến theo các hợp đồng context là:

| Khoảng từ lúc bắt đầu | Công việc | Ngân sách còn lại sau bước |
| --- | --- | ---: |
| 0–80 ms | Lần thử 1 trả lỗi. | 370 ms |
| 80–130 ms | Chờ trước lần thử 2. | 320 ms |
| 130–280 ms | Lần thử 2 chạm timeout 150 ms. | 170 ms |
| 280–330 ms | Chờ trước lần thử 3. | 120 ms |
| 330–450 ms | Lần thử 3 chỉ còn tối đa 120 ms theo deadline tổng. | 0 ms |

Đoạn code dưới đây tập trung vào quan hệ giữa deadline tổng, timeout từng lần thử và khoảng chờ. Nó không quyết định lỗi nào có thể retry, backoff có jitter hay hành động nghiệp vụ có idempotent không; caller phải chọn các chính sách ấy theo operation cụ thể.

```go
func retryWithBudget(
    callerCtx context.Context,
    totalBudget time.Duration,
    maxAttempts int,
    perAttempt time.Duration,
    pause time.Duration,
    operation func(context.Context) error,
) error {
    if maxAttempts < 1 || totalBudget <= 0 || perAttempt <= 0 || pause < 0 {
        return errors.New("invalid retry budget")
    }

    retryCtx, cancel := context.WithTimeout(callerCtx, totalBudget)
    defer cancel()

    var lastErr error
    for attempt := 1; attempt <= maxAttempts; attempt++ {
        if err := retryCtx.Err(); err != nil {
            return err
        }

        attemptErr := func() error {
            attemptCtx, cancelAttempt := context.WithTimeout(retryCtx, perAttempt)
            defer cancelAttempt()
            return operation(attemptCtx)
        }()

        if attemptErr == nil {
            if err := retryCtx.Err(); err != nil {
                return err
            }
            return nil
        }
        if err := retryCtx.Err(); err != nil {
            return err
        }
        lastErr = attemptErr
        if attempt == maxAttempts {
            break
        }

        timer := time.NewTimer(pause)
        select {
        case <-retryCtx.Done():
            timer.Stop()
            return retryCtx.Err()
        case <-timer.C:
        }
    }

    return fmt.Errorf("operation failed after %d attempts: %w", maxAttempts, lastErr)
}
```

Đoạn trích cần import `context`, `errors`, `fmt` và `time`. `attemptCtx` được tạo từ `retryCtx`, nên deadline của mỗi lần thử là mốc sớm hơn giữa timeout riêng và ngân sách tổng còn lại. Closure giúp `cancelAttempt` chạy ngay sau khi operation trả về, thay vì defer trong vòng lặp khiến các context con chỉ được hủy khi toàn hàm kết thúc.

Timer chờ `pause` chỉ dùng một lần. `Stop` khi context tổng thắng giúp dừng timer nếu nó còn chạy; timer không được tái sử dụng. Khi project hỗ trợ trước Go 1.23, hãy xem phần semantics cũ nếu chuyển đoạn này thành một timer dùng lại. Nếu operation trả nil đồng thời deadline tổng đã hết, ví dụ ưu tiên báo deadline đã hết thay vì tuyên bố thành công sau ngân sách.

Giờ đổi một điều kiện: tạo mỗi `attemptCtx` từ `context.Background()` thay vì `retryCtx`. Deadline tổng 450 ms không còn là cha của các lần thử. Ba lần thử đủ 150 ms và hai lần nghỉ 50 ms có thể kéo dài tới 550 ms. Nếu operation còn phớt lờ context thì thời gian thực tế có thể vượt cả hai timeout; deadline không phải cơ chế ngắt cưỡng bức.

## Ticker báo cần làm việc, không đếm đủ mọi nhịp

`time.NewTicker(d)` yêu cầu `d > 0`. Nếu receiver không theo kịp, ticker điều chỉnh khoảng cách hoặc bỏ tick để bù cho thời gian đã trễ. Vì vậy, nhận một tick có nghĩa là “đến lúc kiểm tra lại”, không chứng minh rằng mọi tick kể từ lần trước đều được xếp hàng.

```go
func refreshLoop(
    ctx context.Context,
    refresh func(context.Context, time.Time) error,
) error {
    ticker := time.NewTicker(30 * time.Second)
    defer ticker.Stop()

    for {
        select {
        case <-ctx.Done():
            return ctx.Err()
        case tickAt := <-ticker.C:
            if err := ctx.Err(); err != nil {
                return err
            }
            if err := refresh(ctx, tickAt); err != nil {
                return err
            }
        }
    }
}
```

Nếu mục tiêu là làm mới cache từ trạng thái hiện tại, bỏ một nhịp thường chấp nhận được: lần thức dậy tiếp theo đọc lại state mới nhất. Nếu mỗi nhịp đại diện cho một khoản phải thu, một lần tính lương hay một job cần xử lý, ticker không phải hàng đợi bền. Hãy lưu lịch hoặc công việc ở nơi có thể truy vết và khôi phục.

Gọi `ticker.Stop()` dừng các tick tương lai nhưng không đóng `ticker.C`. Vì thế, `for range ticker.C` không tự kết thúc khi ticker dừng; vòng lặp cần một tín hiệu thoát riêng như `ctx.Done()`. Go 1.23 cũng cho GC thu hồi ticker không còn được tham chiếu, nên `Stop` không còn bắt buộc chỉ vì lý do GC. Ta vẫn gọi nó ở đây để thể hiện rõ chủ sở hữu đang kết thúc nhịp định kỳ.

## Rà lại vòng đời và giới hạn của thời gian

Khi xem một đoạn code dùng timer, ticker hoặc timeout, lần lượt hỏi:

1. Con số biểu diễn nanosecond, millisecond hay một cấu hình có đơn vị?
2. Đây là mốc lịch hay thời lượng đã trôi qua? Nếu đo thời lượng, có thể dùng `time.Since` hoặc `time.Until` không?
3. Cần một lần báo, một deadline truyền xuyên nhiều hàm, hay nhịp định kỳ?
4. Timeout có được dẫn xuất từ context caller để giữ deadline sớm hơn không?
5. Deadline tổng có bao trùm cả lần thử và khoảng nghỉ không?
6. Operation thực sự có quan sát context hoặc deadline I/O không?
7. Nếu tái sử dụng `Timer`, project dùng semantics nào theo dòng `go` trong `go.mod` và cấu hình `GODEBUG`?
8. Tick bị bỏ có làm mất một sự kiện nghiệp vụ, hay chỉ trì hoãn lần kiểm tra trạng thái?

Thông tin có thể đổi theo phiên bản phải được đọc ở API hiện hành. Đừng kết luận `time.After` luôn gây giữ bộ nhớ tới khi hết giờ, đừng bê đoạn `Stop`/drain cũ sang timer channel đồng bộ mà chưa hiểu ngữ nghĩa, và đừng xem tick là bằng chứng hệ thống đã xử lý đủ mọi chu kỳ.

## Tự kiểm tra

Caller đặt deadline tổng 500 ms. Mỗi retry tạo một `context.WithTimeout(context.Background(), 200*time.Millisecond)` mới. Tối đa ba lần thử, giữa các lần nghỉ 50 ms. Điều gì có thể xảy ra?

**Lời giải:** Deadline của caller không nằm trong cây context của từng lần thử. Ba lần thử và hai khoảng nghỉ có thể tiêu tốn tới 700 ms nếu operation tôn trọng timeout riêng. Nếu operation không quan sát context, còn có thể kéo dài hơn. Hãy tạo một context tổng từ caller trước, rồi dẫn xuất timeout từng lần thử từ context tổng ấy.

## Nguồn và phạm vi

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.10: #75, PDF p.255 (sách in p.235), về đơn vị `time.Duration`; #76, PDF pp.255–258 (sách in pp.235–238), về `time.After`, vòng lặp lặp lại và tái sử dụng `Timer`.
- [Tài liệu package `time` Go 1.27.4](https://pkg.go.dev/time@go1.27.4) — `Duration`, monotonic clocks, `Since`/`Until`, `After`, `NewTimer`, `Timer.Stop`/`Reset`, `NewTicker` và `Ticker.Stop`; kiểm tra 28/11/2026.
- [Go 1.23 Release Notes: Timer changes](https://go.dev/doc/go1.23#timer-changes) — thay đổi GC/channel ban đầu và điều kiện bật theo dòng `go` trong main module.
- [Go 1.26 Release Notes: time](https://go.dev/doc/go1.26#time) — báo trước timer channel sẽ luôn đồng bộ từ Go 1.27, không phụ thuộc dòng `go` trong module.
- [Go 1.27 Release Notes: Runtime](https://go.dev/doc/go1.27#runtime) — gỡ `asynctimerchan`; channel timer luôn đồng bộ trong Go 1.27.
- [Tài liệu `context.WithTimeout` Go 1.27.4](https://pkg.go.dev/context@go1.27.4#WithTimeout) — timeout con không vượt deadline cha và phải gọi hàm cancel khi operation kết thúc; kiểm tra 28/11/2026.

Mục #76 trong sách mô tả hành vi và số đo của Go 1.15. Bài này giữ lại tình huống lặp timer chưa hết hạn, phân biệt điều kiện theo module ở Go 1.23–1.26 với channel đồng bộ bắt buộc từ Go 1.27, rồi cập nhật kết luận theo API `time` hiện hành. Phần JSON bắt đầu ở PDF pp.258–261 được để cho bài về JSON, không tính là nội dung W029. Các đoạn code ở đây được suy luận từ hợp đồng API, không được chạy trong lượt viết.


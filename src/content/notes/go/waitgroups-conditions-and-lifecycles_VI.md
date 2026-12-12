---
title: "WaitGroup và Cond: chờ công việc hoàn tất, chờ đúng điều kiện"
category: "Go"
tags: ["golang", "concurrency", "waitgroup", "condition-variable", "lifecycle"]
description: "Theo dõi đăng ký và hoàn tất batch công việc, rồi dùng sync.Cond để chờ predicate mà không bận chờ hay bỏ lỡ tín hiệu."
updated: 2026-11-08
translationKey: "go/waitgroups-conditions-and-lifecycles"
---

Một request cần gọi ba dịch vụ độc lập rồi ghép kết quả. Caller phải biết cả ba việc đã xong trước khi trả response. Ở một chỗ khác, consumer muốn ngủ khi buffer chưa có việc và thức dậy khi producer thêm dữ liệu.

`WaitGroup` và `Cond` đều có thể làm goroutine chờ, nhưng chúng chờ hai điều khác nhau. Một WaitGroup đếm những công việc đã đăng ký và mở chờ khi bộ đếm về không. Cond đánh thức goroutine để nó kiểm tra lại một điều kiện nằm trong state dùng chung. Điều kiện dạng đúng/sai ấy gọi là predicate; trong buffer bên dưới, đó là buffer đang đầy hay đang rỗng. Dùng đúng loại chờ giúp ta biết chính xác điều gì đã hoàn tất và điều gì mới chỉ vừa thay đổi.

## WaitGroup đếm những việc đã đăng ký

Một `WaitGroup` có bộ đếm. `Add` tăng số việc còn phải chờ, `Done` giảm một, còn `Wait` block cho tới khi bộ đếm bằng không. Zero value dùng được ngay.

| Sự kiện | Bộ đếm | Kết quả |
| --- | ---: | --- |
| `Add(3)` | 3 | Caller đã đăng ký ba việc |
| Hai lần `Done()` | 1 | Vẫn còn một việc chưa hoàn tất |
| `Done()` cuối | 0 | `Wait()` đang block có thể tiếp tục |

`Done` tương đương `Add(-1)`. Nếu bộ đếm xuống dưới không, chương trình panic. Bộ đếm không tự phát hiện mọi goroutine trong process; nó chỉ biết những việc mà code đã đăng ký. Vì thế, một WaitGroup mô tả tập công việc cụ thể mà caller muốn đợi, chứ không phải danh sách goroutine đang chạy.

## Đặt Add trong goroutine có thể làm Wait trở về quá sớm

Lỗi thường gặp là khởi chạy goroutine rồi mới gọi `Add` từ bên trong goroutine đó. Đoạn rút gọn sau cần các import `fmt`, `sync` và `sync/atomic`:

```go
var wg sync.WaitGroup
var completed atomic.Uint64

for i := 0; i < 3; i++ {
    go func() {
        wg.Add(1) // Đăng ký đã xảy ra sau khi việc bắt đầu.
        completed.Add(1)
        wg.Done()
    }()
}

wg.Wait()
fmt.Println(completed.Load())
```

Có thể `Wait` được gọi khi bộ đếm vẫn bằng không. Khi đó, nó trở về ngay; ba goroutine chưa kịp chạy `Add`. Caller có thể in `0`, dù các việc ấy vừa được khởi chạy. Nếu một số goroutine đã đăng ký và hoàn tất trước khi những goroutine còn lại đăng ký, caller cũng có thể chỉ đợi một phần batch.

| Bước | Goroutine cha | Worker | Bộ đếm |
| --- | --- | --- | ---: |
| 1 | Khởi chạy ba worker | Chưa worker nào chạy | 0 |
| 2 | Gọi `Wait`; thấy bộ đếm bằng 0 và trở về | Vẫn chưa gọi `Add` | 0 |
| 3 | Đọc kết quả hiện có | Các worker bắt đầu chạy | 0 |
| 4 | Đã tiếp tục xử lý | Worker mới gọi `Add`, rồi mới làm việc | 1, 2 hoặc 3 |

`atomic` chỉ làm phép cập nhật của `completed` an toàn trước những lần cập nhật atomic khác; nó không đăng ký worker với WaitGroup. Trong ví dụ này ta dùng `Load` để tách riêng lỗi chờ quá sớm. Bản trong sách đọc biến bằng phép đọc thường trong khi worker cập nhật atomic, nên nếu các thao tác đó chồng lấp, nó còn có thể tạo data race.

## Đăng ký công việc trước khi khởi chạy

Từ Go 1.25, `WaitGroup.Go` gộp việc đăng ký và khởi chạy một goroutine. Hàm truyền vào phải không panic:

```go
type Job struct {
    ID int
}
type Result int

func runBatch(jobs []Job, handle func(Job) Result) []Result {
    results := make([]Result, len(jobs))
    var wg sync.WaitGroup

    for i, job := range jobs {
        index, input := i, job
        wg.Go(func() {
            results[index] = handle(input)
        })
    }

    wg.Wait()
    return results
}
```

Mỗi worker ghi vào một vị trí riêng của slice đã có độ dài cố định; không worker nào append hoặc sửa cùng một vị trí. `Wait` chỉ trở về sau khi các hàm đã đăng ký hoàn tất, nên caller có thể đọc các kết quả sau đó.

Với toolchain trước Go 1.25, dùng `Add` ở goroutine cha và gọi `Done` trong worker:

```go
for i, job := range jobs {
    wg.Add(1)
    go func(index int, input Job) {
        defer wg.Done()
        results[index] = handle(input)
    }(i, job)
}
wg.Wait()
```

Điểm cốt lõi là positive `Add` khi bộ đếm đang bằng không phải xảy ra trước `Wait`. Khi một batch trước đã được `Wait` hoàn tất, hãy bắt đầu batch mới sau khi lần `Wait` ấy trả về. Không copy `WaitGroup` sau lần dùng đầu; quy tắc này áp dụng cho các sync value khác như `Mutex` và `RWMutex` trong [bài về khóa và state dùng chung](/vi/notes/go/mutexes-rwmutex-and-shared-state/).

`Done` đồng bộ trước khi lần `Wait` mà nó mở chờ trả về. Vì vậy, các kết quả worker ghi trước `Done` có thể được caller đọc sau `Wait`. `Add` chỉ điều chỉnh bộ đếm; đừng dùng nó thay cho cơ chế công bố dữ liệu.

Với `WaitGroup.Go`, khi hàm worker trả về, lần return đó đồng bộ trước khi `Wait` mà nó mở chờ trả về. Đây là guarantee hoàn tất của API, không phải lý do để bỏ khóa nếu nhiều worker cùng sửa một cấu trúc dữ liệu.

## WaitGroup không giới hạn hay hủy công việc

`Wait` chỉ block đến khi bộ đếm về không. Nó không gửi tín hiệu hủy cho worker, không giới hạn số goroutine được tạo và không gom lỗi trả về từ các hàm. Nếu một worker kẹt mãi, `Wait` cũng có thể kẹt mãi. Muốn hủy, code công việc phải nhận một giao thức cancellation, thường là `context.Context`; muốn giới hạn tải, cần worker pool hoặc admission control. Các ranh giới vòng đời sẽ được giải thích riêng trong lộ trình concurrency.

Giữ hàm xử lý đồng bộ nếu nó không cần tự tạo goroutine. Caller có thể thêm concurrency khi cần, còn một API tự khởi chạy công việc phải nói rõ ai chờ, ai hủy và việc gì xảy ra khi hàm trả về. Đây là lý do WaitGroup thường nằm trong một thao tác batch do service sở hữu, thay vì bị rải qua nhiều model hoặc caller không liên quan.

## Một channel gửi update cho một receiver

Trong ví dụ mục tiêu quyên góp của *100 Go Mistakes*, nhiều listener chờ các ngưỡng khác nhau. Một vòng lặp khóa, đọc số dư rồi nhả khóa liên tục sẽ bận chờ: nó tiêu thụ CPU dù state chưa đổi.

Có thể gửi số dư mới qua một channel dùng chung, nhưng mỗi message được một receiver nhận. Channel không phát cùng một message tới mọi listener. Sách minh họa một lịch chạy trong đó các listener luân phiên nhận các mức số dư; không được hiểu lịch đó là cam kết round-robin hay fairness của Go. Nếu một listener đạt mục tiêu rồi dừng nhận, updater cũng cần cách thoát; nếu không, nó có thể mắc lại ở send sau này.

Hình 9.12 cho thấy một lịch cụ thể: listener chờ `$10` nhận các update `$1, $3, $5, $7, $9, $11`, còn listener chờ `$15` nhận `$2, $4, $6, $8, $10, $12, $13, $14, $15`. Update `$10` đã được listener thứ hai lấy, nên listener thứ nhất chỉ nhận ra mình đạt mục tiêu ở `$11`. Đây là ví dụ về việc một message có thể đến nhầm người đang chờ; thứ tự được vẽ không đảm bảo sẽ lặp lại ở mọi lần chạy.

`sync.Cond` phù hợp khi nhiều goroutine cần chờ một predicate được biểu diễn bằng state chung. Thay vì phát lại từng giá trị cho từng listener, updater đổi state dưới khóa rồi báo những waiter đang ngủ rằng có thể đã đến lúc kiểm tra lại. Nếu mọi lần cập nhật đều phải được xử lý như một sự kiện riêng, ta cần một hàng đợi hoặc luồng message; Cond chỉ giúp quan sát state hiện tại.

Đây là mô hình rút gọn của ví dụ quyên góp trong sách. `balance` là predicate được bảo vệ bởi `cond.L`; mỗi listener ngủ cho tới khi số dư đạt ngưỡng của mình:

```go
type Donation struct {
    cond    *sync.Cond
    balance int
}

func NewDonation() *Donation {
    d := &Donation{}
    d.cond = sync.NewCond(&sync.Mutex{})
    return d
}

func (d *Donation) WaitFor(goal int) int {
    d.cond.L.Lock()
    defer d.cond.L.Unlock()

    for d.balance < goal {
        d.cond.Wait()
    }
    return d.balance
}

func (d *Donation) Add(amount int) {
    d.cond.L.Lock()
    d.balance += amount
    d.cond.L.Unlock()
    d.cond.Broadcast()
}
```

Mọi lần đọc và đổi `balance` đều nằm dưới cùng Locker. `Broadcast` có thể gọi sau khi nhả khóa; nó chỉ đánh thức waiter để chúng tranh lấy khóa rồi kiểm tra ngưỡng lại. Mỗi listener có predicate riêng, vì vậy một lần `Broadcast` có thể đánh thức cả nhóm nhưng không bảo đảm tất cả đều đã đạt mục tiêu.

## Cond chờ predicate dưới cùng một khóa

Một `Cond` giữ tham chiếu tới `Locker` bảo vệ predicate. Ta phải giữ Locker khi đọc hoặc đổi predicate, và phải giữ nó khi gọi `Wait`. `Wait` nhả khóa và đưa goroutine vào trạng thái chờ như một thao tác nguyên tử; khi được đánh thức, nó lấy lại khóa trước khi trả về.

Đây là ví dụ độc lập; `Item` là dữ liệu thuần, còn `Slot` sở hữu buffer và quy tắc khóa. Buffer một chỗ dưới đây có hai predicate: `full` và `!full`. Một phía chờ dữ liệu; phía kia chờ chỗ trống:

```go
type Item struct {
    ID int
}

type Slot struct {
    mu       sync.Mutex
    notEmpty *sync.Cond
    notFull  *sync.Cond
    item     Item
    full     bool
}

func NewSlot() *Slot {
    slot := &Slot{}
    slot.notEmpty = sync.NewCond(&slot.mu)
    slot.notFull = sync.NewCond(&slot.mu)
    return slot
}

func (s *Slot) Put(item Item) {
    s.mu.Lock()
    defer s.mu.Unlock()

    for s.full {
        s.notFull.Wait()
    }

    s.item = item
    s.full = true
    s.notEmpty.Signal()
}

func (s *Slot) Take() Item {
    s.mu.Lock()
    defer s.mu.Unlock()

    for !s.full {
        s.notEmpty.Wait()
    }

    item := s.item
    s.item = Item{}
    s.full = false
    s.notFull.Signal()
    return item
}
```

`Put` chỉ ghi `item` và đặt `full` dưới `mu`. `Take` cũng kiểm tra, đọc và xóa state dưới cùng mutex. Mỗi Cond trỏ tới chính mutex ấy. `Wait` tạm nhả khóa để phía còn lại thay đổi state, rồi lấy lại khóa trước khi method tiếp tục.

Dùng hai Cond giúp đánh thức đúng nhóm: khi slot đầy, `Put` chờ `notFull`; khi slot rỗng, `Take` chờ `notEmpty`. Nếu gộp hai nhóm có predicate khác nhau vào một Cond rồi gọi `Signal`, nó có thể đánh thức một producer đang chờ chỗ trống trong khi consumer cần lấy item vẫn ngủ. Producer kiểm tra lại, thấy slot vẫn đầy, rồi ngủ tiếp; không ai tiến triển. Khi nhiều loại waiter chia sẻ cùng locker, tách condition hoặc dùng `Broadcast` có thể cần thiết.

Ví dụ cố ý chỉ có một slot và chưa định nghĩa đóng buffer, cancellation hay shutdown. Một buffer thực tế cần thêm chính sách vòng đời; Cond không tự cung cấp chính sách đó.

## Signal đánh thức; predicate mới quyết định

Tên “condition variable” dễ khiến ta nghĩ bản thân Cond lưu điều kiện. Thực ra `full`, số dư hoặc số phần tử mới là state cần kiểm tra. `Signal` và `Broadcast` chỉ thông báo cho goroutine đang chờ rằng state có thể đã đổi:

1. Consumer giữ khóa và thấy buffer rỗng.
2. Consumer gọi `Wait`; thao tác này vừa nhả khóa vừa chuyển nó vào hàng chờ.
3. Producer lấy khóa, ghi item, đặt `full = true`, gọi `Signal`, rồi nhả khóa.
4. Consumer thức dậy và lấy lại khóa. Nếu buffer vẫn đầy, nó mới được lấy item.

Nếu producer signal trước khi consumer chạy, notification không được cất lại. Điều đó vẫn đúng: consumer lấy khóa sau đó sẽ thấy `full == true` và không cần chờ. Nếu ta đọc predicate, nhả khóa thủ công, rồi sau đó mới đăng ký chờ, producer có thể đổi state và signal trong khoảng trống ấy; waiter sẽ ngủ dù item đã có. Gọi `Wait` bên trong vùng khóa và để `Wait` tự nhả khóa sẽ đóng khoảng trống đó.

Go đảm bảo `Cond.Wait` không tự trả về nếu chưa được `Signal` hoặc `Broadcast`. Tuy vậy, vẫn phải viết `for`, không phải `if`: một `Broadcast` có thể đánh thức nhiều consumer cho một item, nhưng chỉ một consumer lấy được item trước. Các consumer còn lại phải kiểm tra lại predicate khi đã lấy lại khóa. Tương tự, một listener có thể được đánh thức nhưng predicate mục tiêu của nó vẫn chưa đúng.

`Signal` đánh thức một waiter nếu có; `Broadcast` đánh thức các waiter đang chờ tại thời điểm gọi. Chúng không ưu tiên waiter nào và không hứa rằng waiter sẽ chạy ngay. Thường ta đổi predicate dưới khóa rồi gọi notification trong cùng giao thức để người đọc nhìn thấy quan hệ giữa state và tín hiệu.

Theo hợp đồng Go, `Signal` hoặc `Broadcast` đồng bộ trước lần `Wait` mà chúng đánh thức. Dù vậy, khóa vẫn bảo vệ state: notification không thay thế việc đọc và đổi predicate dưới cùng Locker.

Một notification không có người chờ sẽ mất. Một send vào channel có buffer còn chỗ có thể giữ message cho tới khi receiver đọc; nếu buffer đã đầy, sender vẫn phải chờ. Đóng channel có thể đánh thức mọi receiver đang chờ nhưng chỉ là sự kiện đóng một lần. Với các use case đơn giản, channel thường biểu đạt giao tiếp rõ hơn; Cond hữu ích khi nhiều goroutine chờ nhiều predicate trên cùng state mutable và ta cần `Signal`/`Broadcast` lặp lại.

## Tự kiểm tra

Slot đang rỗng và hai consumer cùng đợi `notEmpty`. Producer thêm một item rồi gọi `Broadcast` thay cho `Signal`. Khi cả hai consumer thức dậy, có thể bỏ vòng `for !full` và dùng một `if` không?

**Không.** Cả hai waiter sẽ lần lượt lấy lại mutex, nhưng consumer đầu tiên đặt `full = false` sau khi lấy item. Consumer thứ hai có thể chỉ reacquire khóa sau thời điểm đó. Nếu nó dùng `if`, nó tiếp tục như thể item vẫn còn và đọc state rỗng. Vòng `for` buộc mỗi goroutine kiểm tra predicate trên state mới nhất sau khi đã lấy lại khóa.

Cũng hãy hỏi ai sở hữu việc kết thúc các worker. WaitGroup cho biết các việc đã đăng ký đều hoàn tất; nó không yêu cầu chúng dừng. Cond đánh thức waiter; nó không thay đổi predicate thay cho producer. Cả hai chỉ hữu ích khi component sở hữu state và giao thức vòng đời rõ ràng.

## Nguồn đọc và phạm vi áp dụng

- *100 Go Mistakes*, Chương 9, #71, PDF pp.241–243: bộ đếm WaitGroup, lỗi gọi Add bên trong goroutine, lịch chạy có thể làm Wait trở về sớm và hai cách đăng ký đúng.
- *100 Go Mistakes*, Chương 9, #72, PDF pp.243–248: busy waiting, giới hạn của channel dùng chung, cách `Cond` chờ predicate dưới một `Locker`, vòng lặp kiểm tra lại state, cùng `Signal` và `Broadcast`; đọc qua R0237 và R0245.
- [sync.WaitGroup và sync.Cond](https://pkg.go.dev/sync@go1.27.4) — hợp đồng API Go 1.27.4, đối chiếu ngày 27/11/2026. WaitGroup.Go có từ Go 1.25.0.
- [Đặc tả ngôn ngữ Go: giao tiếp qua channel](https://go.dev/ref/spec#Channel_types) — một lần gửi được ghép với một lần nhận tương ứng; một giá trị không được phát lại cho mọi receiver.
- [Go 1.25 Release Notes](https://go.dev/doc/go1.25) — mốc phát hành WaitGroup.Go, truy cập 8/11/2026.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments) — làm rõ khi nào goroutine kết thúc.
- [Google Go Style: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — ưu tiên hàm đồng bộ và giữ vòng đời goroutine trong phạm vi dễ theo dõi.
- [Go Memory Model](https://go.dev/ref/mem) — tài liệu phiên bản 6/6/2022; dùng để phân biệt cập nhật bộ đếm với việc đồng bộ hóa dữ liệu.

Ví dụ được diễn giải lại cho Go hiện tại. Cách gọi WaitGroup.Go phụ thuộc phiên bản toolchain; code dùng Add trước go phù hợp với các toolchain cũ hơn. Mọi lịch chạy trong bài được suy luận từ các hợp đồng đã dẫn, không được thực thi trong lượt viết này.


---
title: "Channel: gửi nhận, đóng kênh, select và ownership"
category: "Go"
tags: ["golang", "concurrency", "channels", "fundamentals"]
description: "Channel truyền giá trị và tạo điểm đồng bộ giữa goroutine. Để đọc một đoạn code channel, hãy xác định người gửi, người nhận, điều kiện block và ai bảo đảm không còn send trước khi close."
updated: 2026-11-08
translationKey: "go/channels"
---

Producer có thể tính xong một giá trị khi consumer chưa sẵn sàng. Producer nên chờ, xếp giá trị vào hàng đợi hay bỏ cuộc khi request kết thúc? Channel làm những lựa chọn ấy hiện rõ trong giao thức trao đổi của chương trình.

Để suy luận về channel, hãy xác định ai gửi, ai nhận, điều kiện nào khiến thao tác chờ và ai biết chắc không còn lần gửi nào. Bài này giả định kiến thức từ [Goroutines](/vi/notes/go/goroutines/). Các đoạn trích độc lập; đặt câu lệnh trong `main`, khai báo bên ngoài, import `fmt`, `context` hoặc `sync` khi dùng.

## Bắt đầu từ một lần gửi và nhận gặp nhau

```go
ch := make(chan int)
go func() { ch <- 100 }()
fmt.Println(<-ch) // 100
```

`make(chan int)` tạo unbuffered channel. Một send và một receive phải gặp nhau để chuyển số 100. Worker tới send trước thì chờ receiver; main tới receive trước thì chờ sender. Không phía nào tự hoàn thành cuộc trao đổi ấy một mình.

Channel phối hợp lần trao giá trị này; nó chưa join mọi hành động diễn ra sau đó trong goroutine gửi. Nếu caller cần biết cleanup đã xong, hãy đặt cleanup trước một tín hiệu completion riêng.

Gán giá trị channel vẫn tham chiếu cùng channel, kể cả cùng buffer nếu có. Giới hạn hướng trong chữ ký hàm thu hẹp thao tác được phép mà không tạo channel khác:

```go
func produce(out chan<- int) { out <- 1 }
func consume(in <-chan int) int { return <-in }
```

`chan int` dùng được cả hai hướng, `chan<- int` chỉ gửi và `<-chan int` chỉ nhận. Hướng thể hiện vai trò hàm và giúp compiler từ chối thao tác sai hướng. Tuy nhiên, riêng hướng chưa diễn đạt toàn bộ giao thức sở hữu, kể cả ai được đóng channel có quyền gửi.

## Buffer thay đổi thời điểm sender phải chờ

```go
ch := make(chan int, 2)
ch <- 10
ch <- 20
fmt.Println(len(ch), cap(ch)) // 2 2
fmt.Println(<-ch) // 10
```

Hai lần gửi hoàn thành dù chưa có receiver vì buffer có hai slot. Lần gửi thứ ba sẽ chờ một receive giải phóng slot. Nhận từ channel mở nhưng rỗng phải chờ sender. Trong ví dụ chỉ có một sender này, giá trị được nhận theo thứ tự gửi.

Unbuffered channel tạo rendezvous: send chỉ hoàn tất khi có receiver nhận, nên hai goroutine có một điểm đồng bộ rõ ràng. Với buffered channel, send có thể hoàn tất ngay khi còn slot. Send và receive tương ứng vẫn có quan hệ đồng bộ theo Go memory model, nhưng việc xếp giá trị vào buffer không chờ consumer xử lý xong. Nói buffered channel “không đồng bộ” là quá rộng; điều nó không đảm bảo là một lần bắt tay ở mỗi send. Buffer lớn hơn cũng có thể chỉ trì hoãn chỗ deadlock lộ ra, chứ không sửa giao thức chờ.

Buffer tách thời điểm producer và consumer trong giới hạn capacity. Khi đầy, nó tạo **backpressure**: producer phải chậm lại theo consumer. Tăng capacity giữ nhiều dữ liệu chờ hơn và có thể tăng thời gian nằm trong queue; nó không sửa được consumer đã dừng hẳn. Buffered channel cũng không mặc định nhanh hơn unbuffered.

Không có một capacity đúng cho mọi channel. *100 Go Mistakes* đề xuất 1 làm giá trị mặc định ban đầu khi cần buffer; đó là heuristic của tác giả, không phải quy tắc của Go hay đáp án cho mọi workload. Capacity lớn hơn cần có lý do: trong worker pool, nó có thể gắn với số worker; trong rate limiter, nó có thể biểu diễn giới hạn cho phép. Với queue thông thường, cân số giá trị có thể đợi, kích thước mỗi giá trị, độ trễ chấp nhận được, burst cần hấp thụ và bộ nhớ. Producer và consumer hiếm khi chạy khớp chính xác trong thời gian dài, nên queue thường có lúc gần đầy hoặc gần rỗng. Con số tùy ý như 40, 50 hay 1000 cần được giải thích bằng hợp đồng, workload hoặc phép đo; capacity nhỏ có thể tăng tranh chấp CPU, capacity lớn dùng thêm bộ nhớ và giữ dữ liệu chờ lâu hơn. Queue channel giới hạn số giá trị đang chờ trong buffer. Semaphore channel lại dùng số slot để giới hạn công việc đang hoạt động: worker lấy một token trước khi gọi dependency và trả token sau khi hoàn tất. Cùng một kiểu dữ liệu channel, nhưng capacity mang ý nghĩa khác do giao thức khác.

`len(ch)` quan sát số giá trị đang đệm tại một thời điểm; `cap(ch)` là capacity buffer cố định. Lần quan sát không giữ chỗ. Goroutine khác có thể lấp slot trước lần send tiếp theo, nên `if len(ch) < cap(ch)` không bảo đảm send không block. Hãy thử chính thao tác cần làm:

```go
select {
case ch <- 30:
    fmt.Println("queued")
default:
    fmt.Println("not queued")
}
```

Default chạy nếu send chưa tiến hành được. Đây là quyết định bỏ qua hoặc xử lý công việc theo cách khác, không phải tự động retry. Nếu ch đã đóng, case send có thể panic; default không bảo vệ được giao thức close/send sai.

## Đóng channel thông báo kết thúc việc gửi

```go
ch := make(chan int, 1)
ch <- 7
close(ch)
v, ok := <-ch
fmt.Println(v, ok) // 7 true
v, ok = <-ch
fmt.Println(v, ok) // 0 false
```

Close không xóa số 7. Receive đầu nhận giá trị đã được gửi nên ok vẫn true. Khi channel đã đóng và rỗng, receive trả ngay zero value của element cùng ok=false. Nếu cứ nhận một kết quả, ta sẽ nhận số 0 mãi; dùng ok hoặc range khi cần biết hoàn tất.

| Trạng thái | Send | Receive | Close |
| --- | --- | --- | --- |
| nil | Chờ vô hạn | Chờ vô hạn | Panic |
| open | Trao/đệm giá trị hoặc chờ | Nhận giá trị hoặc chờ | Đóng |
| closed | Panic | Drain giá trị đệm, rồi zero và false | Panic |

Nil channel là zero value của biến channel. Nó không có điểm trao đổi; send/receive case tương ứng trong select bị vô hiệu hóa. Close không phải free bộ nhớ channel hay thao tác bắt buộc với mọi channel. Channel có thể trở thành unreachable mà chưa đóng. Đóng khi receiver cần biết sẽ không còn giá trị mới.

### Một producer biết khi nào mình gửi xong

```go
func sequence(count int) <-chan int {
    out := make(chan int)
    go func() {
        defer close(out)
        for n := 0; n < count; n++ {
            out <- n + 1
        }
    }()
    return out
}

sum := 0
for value := range sequence(3) {
    sum += value
}
fmt.Println(sum) // 6
```

Producer đóng output vì nó biết đã hoàn tất mọi send. Range nhận tới khi channel đóng và buffer hết dữ liệu. Consumer ở đây nhận hết dãy nên cho producer tiến tới kết thúc; channel không buffer khiến producer chờ tại từng lần trao giá trị.

Với `sequence(3)`, nếu consumer nhận số 1 rồi `break`, producer có thể đang chờ ở lần gửi số 2:

| Bước | Producer | Consumer | Trạng thái |
| --- | --- | --- | --- |
| 1 | Gửi 1 | Nhận 1 | Send/receive gặp nhau. |
| 2 | Thử gửi 2 | Đã rời vòng lặp | Send không còn receiver và bị chặn. |
| 3 | Chưa tới `defer close(out)` | Không nhận thêm | Goroutine producer còn sống; channel chưa được đóng. |

Thêm buffer capacity 1 chỉ cho producer xếp số 2 vào queue; nó sẽ chờ ở lần gửi số 3. Buffer hữu hạn trì hoãn việc kẹt chứ không tạo lối thoát. API cho phép consumer bỏ nhận sớm cần cancellation mà producer quan sát được tại điểm gửi; [Context](/vi/notes/go/context/) trình bày giao thức đó.

Đây là một biến thể dùng output không buffer. Consumer nhận một giá trị, quyết định dừng, rồi hủy context. Vì nó không quay lại nhận giá trị tiếp theo, send kế tiếp không thể tiến hành; producer chọn nhánh cancellation, return, và `defer close` báo nó đã dừng:

```go
func sequenceWithCancel(ctx context.Context, count int) <-chan int {
    out := make(chan int)
    go func() {
        defer close(out)
        for n := 0; n < count; n++ {
            select {
            case out <- n + 1:
            case <-ctx.Done():
                return
            }
        }
    }()
    return out
}

ctx, cancel := context.WithCancel(context.Background())
out := sequenceWithCancel(ctx, 3)
for value := range out {
    fmt.Println(value) // 1
    cancel()
    break
}
for range out { // chờ producer đóng output
}
fmt.Println("producer stopped")
```

Điều kiện thay đổi so với ví dụ bị kẹt là consumer không chỉ `break`: nó phát tín hiệu hủy. Vòng `range` thứ hai chờ producer thoát và đóng channel; nếu bỏ bước chờ này, caller chưa biết cleanup đã xong. Với channel có buffer, send và cancellation có thể cùng sẵn sàng, nên select vẫn có thể gửi thêm một giá trị; ví dụ trên dùng channel không buffer để khi consumer rời đi thì send không còn receiver.

### Nhiều sender cần một coordinator

Mỗi sender chỉ biết phần việc của chính mình đã xong. Không sender nào được tự đóng output khi sender khác còn có thể gửi. Đoạn trích sau minh họa giao thức hữu hạn với điều kiện caller nhận hết kết quả:

```go
func merge(inputs ...<-chan int) <-chan int {
    out := make(chan int)
    var wg sync.WaitGroup
    wg.Add(len(inputs))
    for _, input := range inputs {
        go func(in <-chan int) {
            defer wg.Done()
            for value := range in {
                out <- value
            }
        }(input)
    }
    go func() {
        wg.Wait()
        close(out)
    }()
    return out
}
```

Giả định mọi input cuối cùng đóng và consumer drain out. Worker dừng khi input kết thúc; coordinator chờ tất cả sender rồi đóng output đúng một lần. Giá trị từ các input khác nhau có thể xen theo nhiều thứ tự. Nếu một input không kết thúc hoặc consumer bỏ output, phiên bản hỗ trợ hủy phải xử lý cả chờ nhận lẫn chờ gửi. Receiver tự close sẽ đua với sender còn hoạt động.

### Khi chỉ cần báo sự kiện, không cần gửi dữ liệu

Nếu receiver chỉ cần biết “sự kiện đã xảy ra”, một giá trị `bool` buộc người đọc phải đoán `true` và `false` đại diện cho trạng thái nào. `chan struct{}` nói rõ rằng nội dung không mang ý nghĩa; sự kiện nằm ở việc receive xảy ra:

```go
func signal(out chan<- struct{}) {
    out <- struct{}{}
}

func wait(in <-chan struct{}) {
    <-in // sự kiện đã đến; không có payload cần đọc
}
```

Với channel không buffer, `signal` chờ receiver gặp send; với buffer 1, có thể giữ một tín hiệu đang chờ. Nếu một sự kiện duy nhất cần đánh thức nhiều receiver, chủ sở hữu có thể `close(done)` một lần; mọi receiver chờ trên channel sẽ quan sát trạng thái đóng. Đóng channel như vậy là thông báo một lần, không phải cách gửi nhiều sự kiện hoặc lưu trạng thái reconnect. Chỉ bên có thể chứng minh sẽ không còn send mới được close.

`struct{}` là kiểu có kích thước bằng 0 theo đặc tả; `unsafe.Sizeof(struct{}{})` trả về 0. Điều đó chỉ nói payload của từng phần tử không có byte dữ liệu, không có nghĩa channel hoặc buffer của nó miễn phí: channel vẫn có cấu trúc runtime và capacity vẫn giới hạn số signal có thể chờ. Giá trị chính của `chan struct{}` ở đây là nói rõ “chỉ có sự kiện, không có payload”. `interface{}` có thể mang dynamic type và value; các số byte mà sách nêu cho interface là chi tiết của implementation/kiến trúc cụ thể, không phải contract ngôn ngữ để thiết kế API.

## Trao giá trị công bố dữ liệu, không tự chuyển quyền sở hữu độc quyền

Theo Go memory model, send được đồng bộ trước completion của receive tương ứng. Receiver vì thế có thể thấy dữ liệu đã chuẩn bị trước send. Close cũng được đồng bộ trước receive quan sát việc đóng bằng cách trả zero value. Các quy tắc ấy giải thích vì sao channel có thể mang tín hiệu hoàn tất.

Nhưng giá trị được chuyển vẫn copy theo kiểu của nó. Pointer, slice và map tiếp tục tham chiếu dữ liệu chung. Gửi `[]byte` không copy backing array. Sender sửa byte trong lúc receiver đọc vẫn có thể race dù đã trao qua channel. Hoặc chuyển quyền sử dụng theo convention rồi ngừng dùng dữ liệu, hoặc gửi bản copy độc lập, hoặc có đồng bộ riêng cho việc sửa chung.

Các cạnh đồng bộ khác nhau giữa channel có buffer và không buffer:

| Sự kiện | Điều được bảo đảm | Điều không được bảo đảm |
| --- | --- | --- |
| Send và receive tương ứng | Send đồng bộ trước khi receive tương ứng hoàn tất; receiver có thể thấy dữ liệu được ghi trước send. | Sender không biết receiver đã xử lý xong công việc sau receive. |
| Đóng channel | Close đồng bộ trước receive trả zero value vì channel đã đóng. | Close không xác nhận receiver đã cleanup xong. |
| Channel capacity `C` | Receive thứ `k` đồng bộ trước khi send thứ `k+C` hoàn tất. | Các send còn chỗ trong buffer không phải chờ receiver xử lý; capacity không tự xác nhận công việc hoàn tất. |

Quy tắc cuối giải thích vì sao channel có buffer có thể làm semaphore đếm số lượt đang dùng. Nó không biến mọi channel buffer thành giới hạn worker: phải xác định token nào được lấy trước khi vào vùng làm việc và trả lúc nào.

## Select chờ các khả năng, không ưu tiên cancellation

Đoạn send hỗ trợ hủy dưới đây nằm trong hàm trả error, có các tham số ctx, out và value:

```go
select {
case out <- value:
    return nil
case <-ctx.Done():
    return ctx.Err()
}
```

Nếu chỉ cancellation sẵn sàng, hàm có thể ngừng chờ receiver. Nếu cả hai case sẵn sàng, select chọn pseudo-random đều giữa chúng. Thứ tự source không ưu tiên hủy, nên context đã canceled chưa bảo đảm không gửi thêm. Quy tắc chọn case cũng không hứa mỗi case sẵn sàng sẽ được chọn trong một số vòng lặp hữu hạn. Cancellation cần sự hợp tác; bài [Context](/vi/notes/go/context/) giải thích bước riêng để chờ worker thoát.

Đặt case nhận message trước case disconnect không tạo ưu tiên. #64 minh họa một producer gửi các số 0–9 vào `messageCh`, rồi gửi tín hiệu vào `disconnectCh`. Nếu `messageCh` có buffer, nhiều message và tín hiệu disconnect có thể cùng sẵn sàng. `select` có thể chọn disconnect khi hàng đợi vẫn còn message; vì vậy receiver có thể xử lý 0 message, một phần, hoặc cả 10 tùy lịch chạy. Những kết quả đó đều có thể xảy ra, không kết quả nào được bảo đảm.

Giao thức phải nói rõ ai gửi và lúc nào biết đã gửi xong:

| Producer và kênh | Giao thức | Điều được bảo đảm và chi phí |
| --- | --- | --- |
| Một producer gửi các message rồi tự gửi disconnect trên goroutine đó. | Dùng `messageCh` không buffer; mỗi send phải gặp receiver trước khi producer đi tới tín hiệu disconnect. | Tín hiệu không thể vượt qua các lần gửi trước của producer ấy. Producer chịu backpressure và chờ receiver ở từng message. |
| Một producer phát nhiều loại event. | Gửi message và disconnect như các loại event trên cùng một stream, theo đúng thứ tự producer tạo ra chúng. | Stream giữ thứ tự gửi của producer đó; thiết kế kiểu event và consumer phải cùng hiểu protocol. |
| Nhiều producer còn có thể gửi. | Coordinator theo dõi tất cả producer, đợi chúng kết thúc, rồi mới đóng message stream; receiver đọc tới khi channel đóng và hết buffer. | Không còn sender nào có thể gửi sau điểm đóng. Thứ tự giữa các producer vẫn phụ thuộc lịch chạy, trừ khi protocol gắn sequence/barrier riêng. |

Một vòng `select` không chặn để drain sau khi nhận disconnect chỉ lấy được message đang có tại thời điểm drain. Nó không chứng minh producer khác đã dừng; producer đó có thể gửi thêm ngay sau khi receiver trả về. Dùng drain này chỉ khi protocol bảo đảm không còn lần gửi nào khác, hoặc chấp nhận rõ việc bỏ message đến muộn. Nếu cần đủ mọi message, coordinator phải xác lập completion trước khi receiver kết thúc.

Không có default, select chờ tới khi có thao tác tiến hành được. Có default, nó đi tiếp ngay khi không case nào sẵn sàng. Select không case chờ mãi. Lặp một nhánh default trong loop chặt có thể busy-spin thay vì park.

Channel expression và vế phải của send được tính một lần theo thứ tự source khi vào select, kể cả với case không thắng. Tránh đặt side effect tốn kém ở đó rồi giả định chỉ case được chọn mới tính chúng.

Receive từ channel đóng luôn sẵn sàng; điều đó cần xử lý trong loop nhận nhiều nguồn:

```go
for left != nil || right != nil {
    select {
    case value, ok := <-left:
        if !ok {
            left = nil
            continue
        }
        fmt.Println(value)
    case value, ok := <-right:
        if !ok {
            right = nil
            continue
        }
        fmt.Println(value)
    }
}
```

Đoạn trích giả định hai biến `<-chan int` cuối cùng đều đóng. Gán nguồn đã hết về nil vô hiệu hóa case cục bộ; nó không thay channel gốc hay alias khác. Trong một `select`, case nhận từ channel đã đóng luôn sẵn sàng và khi buffer hết sẽ trả zero value cùng `ok == false`; nếu vẫn giữ case ấy, loop có thể liên tục chạy mà không chờ input còn lại. Khi gán channel đã hết thành nil, case đó bị vô hiệu hóa trong lần `select` tiếp theo. Khi cả hai biến thành nil, điều kiện loop kết thúc. Hình 9.9 thể hiện trạng thái này: ban đầu nghe cả hai nguồn, sau đó chỉ nghe nguồn còn mở, rồi thoát khi cả hai đã nil. Cách làm chỉ kết thúc nếu cả hai nguồn cuối cùng đóng; nil ở đây tắt một nhánh `select`, không hủy producer hay tự đóng channel nguồn.

## Bên trong runtime: queue, parking và copy

Mô hình dưới giúp đọc source runtime, không phải layout công khai để ứng dụng phụ thuộc:

```text
hchan:
  qcount | dataqsiz | buf
  sendx | recvx
  sendq | recvq
  lock | closed | element type information

ring buffer: [0][1][2] ... [cap-1]
              sendx and recvx wrap around
```

qcount đếm giá trị trong queue; dataqsiz là capacity. sendx và recvx là index, không phải pointer. Ring buffer dùng lại slot thay vì dồn mọi phần tử sau receive. Bookkeeping queue có thể O(1), nhưng copy element vẫn tốn thời gian theo kích thước payload.

Khi phù hợp, partner đang đợi cho phép direct handoff. Nếu không, send/receive dùng buffer. Khi thao tác không tiến hành được, G đăng ký một wait record `sudog` vào queue rồi park. Partner có thể làm nó runnable trở lại; runnable chưa có nghĩa được chạy tức thì.

Runtime lock bảo vệ metadata channel, dù không phải mọi fast check đều lấy lock. Khi buffer đầy và sender đang đợi, receive có thể lấy giá trị cũ nhất rồi đưa value sender vào slot vừa trống để giữ thứ tự queue. Direct handoff là tối ưu triển khai, không phải tùy chọn bật trong ứng dụng.

Select tổng quát quản lý `scase`, thứ tự poll ngẫu nhiên và thứ tự khóa channel ổn định nhằm tránh deadlock nội bộ. Khi chờ, nó đăng ký vào các queue liên quan; khi có case thắng thì gỡ đăng ký còn lại. Compiler có thể tối ưu select đơn giản, nên không có một hệ số overhead cố định so với thao tác channel thường.

## Chọn tối ưu theo áp lực cần giảm

Nhiều goroutine tranh một channel có thể làm lock nóng. Batching giảm số send nhưng tăng payload hoặc thời gian chờ. Sharding chia contention nhưng khó giữ thứ tự toàn cục. Buffer cục bộ cần quy tắc flush lúc shutdown. Các kỹ thuật này đổi latency, bộ nhớ hoặc quy tắc thứ tự; hãy xem contention và đo workload trước khi chọn.

## Thử dự đoán trước khi xem đáp án

1. Vì sao nhận số 7 sau close vẫn có ok=true? Khi buffer đã hết, các lần nhận sau ra sao?
2. Gửi pointer có làm các lần sửa tiếp của sender an toàn không?
3. Worker pool nhiều worker gửi thì ai đóng result channel? Nếu consumer bỏ sớm thì sao?
4. Buffer có capacity 2 chứa hai giá trị. Vì sao send thứ ba có thể đồng bộ với một receive trước đó, nhưng hai send đầu không chứng minh receiver đã xử lý xong?

**Giải thích:**

1. Số 7 là giá trị thật đang đệm. Close chấm dứt gửi mới mà không xóa nó. Khi hết dữ liệu, receive trả ngay zero/false nên loop phải quan sát completion.
2. Không. Pointer được copy, còn object vẫn chung. Cần chuyển ownership, copy dữ liệu hoặc phối hợp truy cập.
3. Coordinator có thể chứng minh mọi sender đã xong sẽ đóng. Consumer bỏ sớm còn cần cancellation và join; close từ receiver là không an toàn khi sender vẫn hoạt động.
4. Theo memory model, receive thứ `k` trên channel capacity `C` đồng bộ trước khi send thứ `k+C` hoàn tất; với `C=2`, receive đầu giải phóng chỗ để send thứ ba hoàn tất. Các send đầu chỉ xếp giá trị vào buffer. Send vẫn đồng bộ trước completion của receive tương ứng, nhưng không đợi phần xử lý tiếp theo của consumer.

## Tài liệu đối chiếu

- [Go specification: channels](https://go.dev/ref/spec#Channel_types), [select](https://go.dev/ref/spec#Select_statements) và [close](https://go.dev/ref/spec#Close) — hợp đồng ngôn ngữ.
- [The Go memory model](https://go.dev/ref/mem#chan) — thứ tự đồng bộ khi giao tiếp.
- [Go specification: `close`](https://go.dev/ref/spec#Close) và [receive](https://go.dev/ref/spec#Receive_operator) — đóng channel, nhận dữ liệu còn đệm, `ok` và hành vi với nil channel.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #66, PDF pp. 229–230 — đặt input đã đóng thành nil để tắt case trong select rồi thoát sau khi cả hai nguồn đóng (Hình 9.9).
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #67, PDF pp. 231–233 — rendezvous so với buffered send, capacity khởi đầu có lý do, trường hợp worker/rate limit và đánh đổi khi chọn kích thước queue.
- [Channel source](https://go.dev/src/runtime/chan.go) và [select source](https://go.dev/src/runtime/select.go) — mô hình implementation, đối chiếu ngày 2026-10-31.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #64, PDF pp. 220–224 — buffered message và disconnect cạnh tranh trong `select`, lựa chọn cho một producer, và giới hạn của drain khi nhiều producer còn chạy.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #65, PDF pp. 224–225 — `chan struct{}` biểu diễn tín hiệu không có payload; ý nghĩa thuộc về protocol chứ không phải giá trị bool.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #66, PDF pp. 225–228 — nil send/receive, ghép hai input, receive trên channel đóng và busy loop trong state-machine; cách kết thúc bằng nil channel bắt đầu ở p.229 và được rà tiếp ở R0229.
- [Go specification: size and alignment guarantees](https://go.dev/ref/spec#Size_and_alignment_guarantees) và [`unsafe.Sizeof`](https://pkg.go.dev/unsafe#Sizeof) — zero-sized struct và cách xác định kích thước giá trị trên implementation hiện tại.
- *Clean Code*, ấn bản 2, Chương 22, phần Producer-Consumer, PDF p.476 — queue khiến producer chờ khi đầy và consumer chờ khi rỗng; đây là nguyên lý phối hợp, còn hành vi Go được xác định bởi contract channel ở trên.

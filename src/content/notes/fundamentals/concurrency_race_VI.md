---
title: "Data race và race condition: hiểu lịch chạy và ranh giới bảo vệ"
category: "Fundamentals"
tags: ["concurrency", "distributed-systems", "basics"]
description: "Theo dõi truy cập bộ nhớ và lịch xen kẽ của request để biết khi nào cần đồng bộ dữ liệu, khi nào phải bảo vệ cả invariant nghiệp vụ."
updated: 2026-11-28
translationKey: "fundamentals/concurrency_race"
---

Hai khách cùng đặt món hàng cuối. Từng lần đọc và ghi đều có khóa, nhưng cả hai đơn vẫn được nhận. Đây không phải nghịch lý: khóa có thể bảo vệ dữ liệu khỏi bị truy cập đồng thời mà vẫn để hở một quyết định gồm nhiều bước.

Bài này theo dõi hai ranh giới khác nhau. **Data race** hỏi các goroutine có truy cập xung đột vào cùng vùng nhớ mà thiếu đồng bộ hay không. **Race condition** hỏi kết quả của cả thao tác có còn đúng khi các bước xen kẽ theo một lịch khác hay không. Ta sẽ bắt đầu từ một bộ đếm, rồi dùng tồn kho để thấy vì sao câu trả lời cho câu hỏi thứ nhất chưa giải quyết câu hỏi thứ hai.

Các ví dụ dùng Go và mỗi code block là một ví dụ độc lập. Hai phiên bản `Inventory.Buy` là hai lựa chọn thay thế nhau, không khai báo cùng lúc. Đặt câu lệnh trong `main`, khai báo kiểu và hàm ở cấp package, đồng thời thêm các import `fmt`, `sync` hoặc `sync/atomic` khi dùng. Một số đoạn được cố ý viết sai để cho thấy lỗi; comment ghi rõ điều đó.

## Data race là truy cập xung đột không được sắp thứ tự

Xét hai goroutine cùng tăng một bộ đếm:

```go
var count int
var wg sync.WaitGroup

for i := 0; i < 2; i++ {
    wg.Add(1)
    go func() {
        defer wg.Done()
        count++ // Cố ý viết sai: hai goroutine cùng sửa count không đồng bộ.
    }()
}

wg.Wait()
fmt.Println(count) // Không thể kết luận kết quả luôn là 2.
```

`count++` trông như một lệnh, nhưng về ý nghĩa nó phải đọc giá trị cũ, cộng một, rồi ghi giá trị mới. Nếu cả hai goroutine cùng đọc `0`, mỗi bên tính ra `1` và lần ghi sau có thể ghi đè lần ghi trước. Kết quả khi đó là `1` thay vì `2`.

Data race không đòi hai CPU phải thực hiện hai lệnh đúng cùng một khoảnh khắc. Điều cần quan tâm là hai truy cập xung đột có thể chồng lấn trong lịch chạy và không có quan hệ đồng bộ sắp thứ tự chúng hay không. Ở đây, cả hai cùng truy cập vùng nhớ của `count`, có thao tác ghi, nhưng không có khóa, atomic hay trao đổi channel nào nối hai phép tăng lại với nhau.

`wg.Wait()` chỉ bảo đảm goroutine chính chờ hai goroutine hoàn tất rồi mới in. Nó không xếp thứ tự phép tăng của goroutine này trước phép tăng của goroutine kia. Chờ cho công việc xong và bảo vệ dữ liệu trong lúc công việc chạy là hai trách nhiệm riêng.

Go không xem mọi chương trình có race như thể toàn bộ ngữ nghĩa của chương trình biến mất. Mô hình bộ nhớ đặt ra một số giới hạn cho những gì implementation được phép làm, nhưng điều đó không biến kết quả của code có race thành thứ ta có thể dựa vào. Với giá trị nhiều word, các truy cập không đồng bộ còn có thể tạo trạng thái không nhất quán. Cách đúng là loại bỏ race thay vì suy đoán output tình cờ.

### Hai slice header vẫn có thể dùng chung một array

Không phải mọi lần `append` đồng thời đều gây race. Trong ví dụ mở đầu của #69, `s := make([]int, 1)` có `len=1` và `cap=1`. Mỗi goroutine append một phần tử vào slice đã hết capacity, nên mỗi lần phải tạo backing array riêng. Chúng chỉ đọc phần tử ban đầu, rồi ghi vào hai array khác nhau:

```go
s := make([]int, 1) // len == cap == 1
results := make(chan []int, 2)

go func() { results <- append(s, 10) }()
go func() { results <- append(s, 20) }()

left, right := <-results, <-results
fmt.Println(left, right) // [0 10] and [0 20], in either order
```

Kết luận này dựa vào hai điều kiện cụ thể: không goroutine nào sửa `s` hoặc phần tử đã có, và append vượt capacity. Nếu `cap(s)` còn chỗ, `append` có thể ghi vào array đang được chia sẻ.

Sao chép giá trị slice chỉ sao chép mô tả gồm con trỏ, độ dài và capacity; các phần tử phía sau vẫn có thể nằm trong cùng backing array. Điều này trở thành data race nếu hai goroutine append vào cùng vị trí còn trống trong array ấy:

```go
backing := make([]int, 1, 2)
backing[0] = 7

left := backing[:1]
right := backing[:1]

var wg sync.WaitGroup
wg.Add(2)
go func() {
    defer wg.Done()
    left = append(left, 10)
}()
go func() {
    defer wg.Done()
    right = append(right, 20)
}()
wg.Wait()
```

Hai biến `left` và `right` khác nhau, nên mỗi goroutine sở hữu một slice header riêng. Nhưng cả hai header bắt đầu từ cùng array, cùng độ dài `1` và cùng capacity `2`. Vì còn một ô trống, cả hai lần `append` đều ghi phần tử mới vào `backing[1]`. Đó là hai lần ghi không được sắp thứ tự vào cùng vị trí.

Đổi capacity ban đầu từ `2` thành `1` làm thay đổi kết quả cơ học: mỗi lần append phải cấp một backing array mới vì array cũ không đủ chỗ. Hai lần ghi khi đó đi vào hai array riêng. Điều kiện này chỉ nói về ví dụ trên; nếu code khác vẫn sửa dữ liệu cũ dùng chung, ta vẫn phải đồng bộ các truy cập ấy. Muốn tránh phụ thuộc vào capacity, hãy tạo bản sao độc lập hoặc giữ các thao tác lên vùng nhớ dùng chung dưới cùng cơ chế đồng bộ. Quy tắc `append` có thể dùng lại array cũ khi đủ capacity được mô tả trong [Go specification](https://go.dev/ref/spec#Appending_and_copying_slices). Có thể đọc thêm [bài về slice](/vi/notes/go/slices/) để theo dõi `len`, `cap` và backing array.

Nếu mỗi worker cần tự thêm phần tử, hãy cho mỗi worker một array riêng thay vì để chúng cùng dùng capacity còn trống:

```go
func appendToCopy(source []int, value int) []int {
    own := make([]int, len(source), len(source)+1)
    copy(own, source)
    return append(own, value)
}

source := []int{7}
results := make(chan []int, 2)
go func() { results <- appendToCopy(source, 10) }()
go func() { results <- appendToCopy(source, 20) }()

left, right := <-results, <-results
fmt.Println(left, right) // [7 10] and [7 20], in either order
```

Hai lời gọi chỉ đọc `source`, rồi mỗi lời gọi cấp một array và chép phần tử sang đó. Khi append, chúng ghi vào hai vị trí mới không dùng chung. Cách này tốn thêm bộ nhớ và công chép `O(n)` cho mỗi worker. Với `[]int`, như ví dụ này, các giá trị đã độc lập; nếu phần tử là pointer hoặc chứa slice/map, phép chép chỉ nông và object bên trong vẫn có thể dùng chung. Khi không thể sao chép hợp lý, hãy khóa thao tác append hoặc để một goroutine sở hữu slice.

Đọc hai index khác nhau của cùng slice không tự tạo data race nếu array đã được công bố an toàn, slice header không bị sửa đồng thời và mỗi goroutine chỉ truy cập phần tử riêng. Map có quy tắc sử dụng khác: với map dựng sẵn của Go, nhiều goroutine có thể đọc đồng thời khi không ai ghi; khi có writer, phải đồng bộ mọi truy cập liên quan, kể cả các thao tác dùng key khác nhau. Map là một cấu trúc dùng chung, không phải tập ô độc lập theo cách ta có thể tự cập nhật song song từng key. [Bài về mutex và state dùng chung](/vi/notes/go/mutexes-rwmutex-and-shared-state/) giải thích cách khóa toàn bộ map hoặc tạo snapshot thật.

## Happens-before cho biết thao tác nào được nhìn thấy

Mô hình bộ nhớ Go giúp trả lời câu hỏi: một lần đọc ở goroutine này được bảo đảm nhìn thấy lần ghi ở goroutine khác trong điều kiện nào? Ta cần phân biệt thứ tự trong một goroutine với đồng bộ giữa nhiều goroutine.

Trong cùng một goroutine, các thao tác được thực hiện theo thứ tự chương trình. Giữa nhiều goroutine, chỉ có thể suy ra thứ tự khi có một cạnh đồng bộ được Go bảo đảm. Khi thao tác A xảy ra trước thao tác B theo thứ tự chương trình hoặc theo một cạnh đồng bộ, và ta có thể nối các cạnh đó thành chuỗi, ta gọi quan hệ bắc cầu ấy là **happens-before**.

Ví dụ, goroutine gửi một tín hiệu sau khi ghi dữ liệu:

```go
var message string
ready := make(chan struct{})

go func() {
    message = "đã sẵn sàng"
    ready <- struct{}{}
}()

<-ready
fmt.Println(message) // Theo bảo đảm đồng bộ, in "đã sẵn sàng".
```

Ta suy ra kết quả theo từng cạnh:

```text
ghi message
    happens-before
gửi ready
    happens-before
nhận ready hoàn tất
    happens-before
đọc message
```

Vì phép ghi đứng trước lần gửi, còn lần gửi được đồng bộ trước khi lần nhận tương ứng hoàn tất, phép đọc sau khi nhận sẽ nhìn thấy giá trị đã gửi. Channel ở đây làm nhiệm vụ đồng bộ; nó không có nghĩa mọi truy cập về sau vào `message` tự động an toàn. Nếu hai goroutine tiếp tục cùng sửa biến đó sau lần nhận, ta vẫn cần một quan hệ bảo vệ cho các truy cập mới.

Một số cạnh đồng bộ thường gặp trong Go:

| Thao tác trước | Thao tác sau được sắp thứ tự | Điều cần giữ trong đầu |
| --- | --- | --- |
| Ghi trước câu lệnh `go f()` | Bắt đầu thực thi của `f` | Khởi chạy goroutine truyền trạng thái đã thiết lập trước đó; việc goroutine kết thúc không tự tạo cạnh ngược về goroutine gọi |
| Gửi một giá trị trên channel | Lần nhận tương ứng hoàn tất | Lần nhận có thể nhìn thấy các thay đổi đứng trước lần gửi |
| Đóng channel | Lần nhận trả về zero value vì channel đã đóng | Nhận một giá trị còn nằm trong buffer chưa chắc đã quan sát việc đóng |
| Nhận từ channel không buffer | Lần gửi tương ứng hoàn tất | Đây là chiều đồng bộ ngược bổ sung riêng cho trao đổi không buffer |
| `Unlock` trên mutex | Lần `Lock` tiếp theo trên cùng mutex trả về | Dữ liệu được sửa trong vùng khóa có thể được đọc an toàn nếu mọi đường truy cập tuân theo cùng mutex |
| Atomic A được atomic B quan sát | Atomic B | Các atomic Go tạo một thứ tự nhất quán tuần tự; điều đó không tự gộp nhiều field hoặc nhiều bước nghiệp vụ thành một transaction |

Channel có buffer vẫn đồng bộ lần gửi với lần nhận tương ứng theo quy tắc gửi–nhận. Nhưng một lần gửi có thể hoàn tất chỉ vì buffer còn chỗ; nó không đợi người nhận hoàn tất. Vì vậy, không thể suy ra cạnh ngược “người nhận đã xử lý xong” từ một lần gửi vào channel có buffer. Nếu cần xác nhận công việc đã hoàn tất, phải có một tín hiệu phản hồi hoặc cơ chế chờ phù hợp.

Go còn đưa ra bảo đảm **data-race-free sequential consistency**: nếu chương trình không có data race, kết quả của mỗi lần chạy tương đương với một thứ tự tuần tự nào đó của các goroutine. Điều này không buộc mọi lần chạy phải chọn cùng một thứ tự. Hai goroutine có thể ghi `1` và `2` dưới cùng mutex mà không có data race, nhưng giá trị cuối vẫn phụ thuộc vào goroutine nào khóa trước. Nếu thứ tự đó ảnh hưởng quy tắc nghiệp vụ, chương trình phải điều phối rõ ràng thứ tự.

## Race condition xảy ra khi lịch chạy phá invariant

Ta mô hình hóa tồn kho bằng `stock`. Ban đầu có đúng một món. Hai request cùng gọi hàm dưới đây:

```go
type Inventory struct {
    mu       sync.Mutex
    stock    int
    reserved int
}

func (i *Inventory) Buy() bool {
    i.mu.Lock()
    available := i.stock > 0
    i.mu.Unlock()
    if !available {
        return false
    }

    i.mu.Lock()
    i.stock--
    i.reserved++
    i.mu.Unlock()
    return true
}
```

Hàm này khóa mọi lần đọc và ghi, nên hai goroutine không cùng truy cập các field trong lúc khóa đang được giữ. Tuy vậy, nó nhả khóa giữa lúc kiểm tra và lúc trừ tồn kho. Khi `stock = 1`, lịch sau hoàn toàn có thể xảy ra:

| Bước | Request A | Request B | `stock` | `reserved` |
| --- | --- | --- | ---: | ---: |
| 0 | | | 1 | 0 |
| 1 | Đọc `stock > 0`, được `true`, rồi nhả khóa | | 1 | 0 |
| 2 | | Đọc `stock > 0`, cũng được `true`, rồi nhả khóa | 1 | 0 |
| 3 | Trừ tồn và tăng số đơn đã giữ | | 0 | 1 |
| 4 | | Trừ tồn và tăng số đơn đã giữ | -1 | 2 |

Mỗi đoạn truy cập bộ nhớ đều lần lượt giữ mutex, nên ví dụ không có data race theo giả định mọi nơi khác cũng tuân theo cùng mutex. Nhưng mỗi request quyết định dựa trên kết quả đọc đã cũ. Invariant `stock >= 0` bị phá và hai đơn cùng nhận một món. Đây là race condition về logic: tính đúng phụ thuộc vào cách các bước không được điều phối xen kẽ.

Đổi một điều kiện là giữ khóa xuyên suốt cả kiểm tra lẫn cập nhật:

```go
func (i *Inventory) Buy() bool {
    i.mu.Lock()
    defer i.mu.Unlock()

    if i.stock <= 0 {
        return false
    }
    i.stock--
    i.reserved++
    return true
}
```

Từ trạng thái ban đầu `stock = 1`, một request lấy khóa trước sẽ giảm stock xuống `0` và tăng `reserved` lên `1`. Request còn lại chỉ kiểm tra sau khi lấy được khóa, thấy `stock <= 0` và trả về `false`. Cả hai field cùng chuyển trạng thái trong một vùng loại trừ lẫn nhau, nên invariant được giữ.

Kết luận này có điều kiện: mọi đường đọc và sửa `stock`/`reserved` đều phải tuân theo cùng quy tắc; giá trị tồn kho ban đầu phải hợp lệ; và các field này thuộc cùng một process. Mutex trong một tiến trình không khóa được service khác. Nếu tồn kho nằm trong database, cần một ranh giới nguyên tử ở chính nơi dữ liệu được quản lý, chẳng hạn cập nhật có điều kiện `UPDATE inventory SET stock = stock - 1, reserved = reserved + 1 WHERE stock > 0` rồi kiểm tra số dòng bị ảnh hưởng, hoặc transaction với khóa/isolation phù hợp. Chỉ đặt hai câu SQL trong transaction ở một isolation level tùy ý chưa chứng minh invariant đã được bảo vệ.

## Chọn công cụ theo ranh giới cần bảo vệ

Không chọn công cụ chỉ vì đã đặt tên được lỗi. Trước hết, hãy viết invariant cần giữ rồi xác định chính xác dữ liệu và các bước tạo nên invariant đó.

| Cách làm | Phù hợp khi | Giới hạn cần nhớ |
| --- | --- | --- |
| `sync/atomic` | Một giá trị có thể được thay đổi bằng một phép toán atomic đã có, như tăng bộ đếm | `Load`, tính toán rồi `Store` vẫn là nhiều bước; atomic trên một field không tự bảo vệ invariant qua nhiều field |
| `sync.Mutex` | Nhiều goroutine cùng đọc hoặc sửa trạng thái trong một process | Mọi đường truy cập phải dùng cùng mutex; khóa riêng từng getter/setter không bảo vệ check-then-act |
| Channel và một goroutine sở hữu trạng thái | Cần chuyển dữ liệu, ra lệnh hoặc xếp thứ tự cập nhật qua một điểm sở hữu | Gửi pointer không cấm bên gửi tiếp tục sửa object; phải quy định ai còn quyền thay đổi sau khi gửi |
| Cập nhật có điều kiện hoặc transaction | Nhiều process cùng thay đổi dữ liệu do database quản lý | Cần kiểm tra ranh giới nguyên tử, isolation, retry và tác dụng phụ bên ngoài database |
| Idempotency | Cùng một yêu cầu có thể được gửi lại sau timeout hoặc retry | Không ngăn hai yêu cầu khác nhau cùng giành phần hàng cuối; vẫn cần giữ invariant tồn kho |
| Dữ liệu bất biến | Có thể tạo trạng thái mới rồi công bố thay vì cho nhiều goroutine cùng sửa | Việc thay reference hoặc cập nhật nhiều trạng thái liên quan vẫn cần được sắp thứ tự |

Với một phép tăng bộ đếm, atomic là đủ:

```go
var count atomic.Int64

count.Add(1)
fmt.Println(count.Load())
```

`Add` thực hiện một phép tăng atomic. Nhưng nếu viết `Load`, cộng một trong code thường rồi `Store`, hai goroutine vẫn có thể cùng đọc giá trị cũ rồi cùng ghi một kết quả. Hơn nữa, atomic của `count` không tự làm thao tác “còn hàng thì giảm stock và tạo reservation” thành một đơn vị nguyên tử.

Mutex phù hợp khi invariant nằm trong trạng thái cùng process. Channel phù hợp khi các goroutine cần trao đổi hoặc một goroutine duy nhất nên sở hữu dữ liệu. Ví dụ, goroutine chủ có thể nhận các delta `+1` qua channel rồi tự cập nhật biến cục bộ; không có goroutine nào khác ghi biến ấy. Chọn theo ranh giới cần giữ giúp tránh dùng atomic cho một quy trình nhiều bước hoặc giữ mutex quá hẹp.

```go
updates := make(chan int)
done := make(chan int, 1)

go func() {
    total := 0 // Chỉ goroutine này sở hữu và sửa total.
    for delta := range updates {
        total += delta
    }
    done <- total
}()

updates <- 1
updates <- 1
close(updates)
fmt.Println(<-done) // 2
```

Goroutine chính gửi hai thông điệp; goroutine sở hữu `total` nhận từng thông điệp rồi cập nhật biến của chính nó. Việc đóng channel báo rằng không còn delta mới, còn channel `done` đưa kết quả trở lại sau khi chủ sở hữu đã xử lý xong. Cách này thay việc nhiều goroutine cùng sửa một biến bằng trao đổi có thứ tự; nó không tự bảo vệ object khác nếu object đó vẫn được chia sẻ.

## Race detector phát hiện được gì?

Go có thể chèn bộ phát hiện data race bằng cờ `-race`, ví dụ `go run -race ./cmd/app` hoặc `go test -race ./...` trên môi trường được hỗ trợ. Khi báo lỗi, detector cung cấp các stack trace của những truy cập xung đột và nơi goroutine được tạo. Đây là lệnh hướng dẫn; các ví dụ trong bài chưa được chạy.

Race detector chỉ quan sát các đường chạy thật sự diễn ra. Một bài test bỏ sót nhánh hoặc một tải thực tế chưa gặp lịch xấu có thể không tạo ra cảnh báo. Vì thế, không có báo cáo không chứng minh hết data race. Detector cũng không hiểu quy tắc “không được bán vượt tồn”: bài `Inventory.Buy` sai ở trên có thể hoàn toàn không phát cảnh báo vì mọi lần truy cập đều được khóa.

Race detector cũng không tìm **false sharing**. Hai goroutine ghi hai field khác nhau có thể không xung đột ở vùng nhớ mà Go memory model kiểm tra, nhưng field vẫn nằm chung cache line và làm coherence tốn công. Đây là vấn đề hiệu năng phần cứng, không phải data race; xem bài [profiling và cache locality trong Go](/vi/notes/go/profiling-cpu-memory-contention-and-traces/) để hiểu cơ chế và cách đo.

Khi rà race condition, hãy viết invariant, liệt kê các bước đọc–kiểm tra–ghi, rồi thử xếp chúng theo các lịch xen kẽ hợp lệ. Hỏi ở mỗi bước: dữ liệu đọc được có thể cũ đi trước khi dùng không, và ranh giới khóa/transaction có bao trọn quyết định không? Test và race detector bổ sung bằng chứng cho những đường chạy đã thử; chúng không thay thế lập luận về invariant.

## Tự kiểm tra

Hai goroutine cùng gọi `Inventory.Buy()` khi `stock = 1`. Sau khi giữ khóa xuyên suốt kiểm tra và cập nhật, kết quả hợp lệ là gì?

Chỉ một lời gọi trả `true`. Lời gọi đó chuyển trạng thái thành `stock = 0`, `reserved = 1`; lời gọi kia đọc trạng thái sau khi lấy khóa và trả `false`. Không có data race vì các truy cập dùng chung mutex, còn invariant được giữ vì mutex bao trọn thao tác cần bảo vệ.

Nếu hai lần `append` ở ví dụ trước bắt đầu từ các slice có `len = 1, cap = 1`, điều gì đổi? Mỗi lần phải cấp backing array mới, nên hai lần ghi thêm không còn chạm cùng ô trong array cũ. Nếu capacity trở lại `2`, cả hai có thể ghi `backing[1]` và race xuất hiện lại. Kết quả phụ thuộc vào cấu trúc bộ nhớ cụ thể, không phụ thuộc việc tên slice header có khác nhau hay không.

Đọc tiếp [slice trong Go](/vi/notes/go/slices/), [map trong Go](/vi/notes/go/maps/), [channel](/vi/notes/go/channels/) và [ACID](/vi/notes/database/acid/) để xem các ranh giới chia sẻ dữ liệu ở những bối cảnh khác.

Nếu gửi pointer qua channel rồi người gửi tiếp tục sửa object trong khi người nhận đọc, data race đã biến mất chưa? Chưa chắc. Channel sắp thứ tự những sự kiện gửi–nhận, nhưng không cấm các truy cập xảy ra sau đó. Hai phía cần thống nhất quyền sở hữu hoặc dùng cơ chế đồng bộ phù hợp.

Nguồn đọc nền tảng: *100 Go Mistakes and How to Avoid Them*, chương 8, mục 8.4 (PDF tr.194–201), chương 9, mục 9.9 phần mở đầu (PDF tr.236) và ví dụ data race (PDF tr.237–238; đọc qua R0229 và R0237). Đối chiếu ngữ nghĩa hiện hành với [Go Memory Model](https://go.dev/ref/mem), tài liệu [`sync`](https://pkg.go.dev/sync), [`sync/atomic`](https://pkg.go.dev/sync/atomic), [Data Race Detector](https://go.dev/doc/articles/race_detector) và [Go specification về `append`](https://go.dev/ref/spec#Appending_and_copying_slices).

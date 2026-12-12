---
title: "Mutex và RWMutex trong Go: bảo vệ state dùng chung"
category: "Go"
tags: ["golang", "concurrency", "mutex", "rwmutex", "shared-state"]
description: "Theo dõi một invariant qua nhiều request để hiểu Mutex, RWMutex, phạm vi khóa, snapshot map/slice và quyền sở hữu dữ liệu."
updated: 2026-11-08
translationKey: "go/mutexes-rwmutex-and-shared-state"
---

Hai request cùng đặt chỗ cho một sản phẩm. Trong kho chỉ còn một món. Mỗi request cần kiểm tra số lượng rồi giảm tồn kho và tăng số món đã giữ. Nếu hai bước đó tách rời, cả hai request có thể cùng thấy món cuối còn hàng và cùng đặt thành công.

Concurrency giúp tách việc *cần làm* khỏi thời điểm việc đó chạy. Hãy tưởng tượng một báo cáo phải lấy dữ liệu từ nhiều website: chạy tuần tự có thể không kịp hạn 24 giờ khi số nguồn tăng, còn các lần chờ I/O độc lập có thể chồng lấp. Một server cũng có thể nhận request mới trong lúc request trước đang chờ, nhờ đó giảm hàng đợi. Đây là lợi ích có điều kiện: phải có việc độc lập và tài nguyên đủ sức phục vụ nó. Đổi lại, chương trình có thêm lịch chạy cần phối hợp và dữ liệu dùng chung cần quy tắc rõ. Web framework xử lý nhiều request cùng lúc không tự bảo vệ invariant mà các request cùng sửa; một lỗi phụ thuộc lịch chạy hiếm cũng có thể khó tái hiện. Vì vậy, hãy giữ phần điều phối goroutine, khóa và queue trong ranh giới dễ nhận biết, để quy tắc nghiệp vụ vẫn đọc được như một thao tác hoàn chỉnh. Bài [Goroutine](/vi/notes/go/goroutines/) giải thích cách công việc chạy; ở đây ta tập trung vào câu hỏi: khi nhiều goroutine đụng tới cùng state, đâu là ranh giới cần được bảo vệ?

## Kiểm tra và cập nhật phải cùng một quyết định

Ta lưu mỗi mã hàng cùng số lượng còn lại và số lượng đã được giữ. Với một sản phẩm có tổng cộng năm món, invariant cần luôn đúng là:

```text
available >= 0
available + reserved = 5
```

Ban đầu, `SKU-7` còn một món và đã giữ bốn món. Hai request A và B cùng muốn giữ món cuối.

```go
type ItemStock struct {
    Available int
    Reserved  int
}

type InventoryService struct {
    mu    sync.Mutex
    items map[string]ItemStock
}

func (i *InventoryService) Reserve(sku string) bool {
    i.mu.Lock()
    defer i.mu.Unlock()

    item, ok := i.items[sku]
    if !ok || item.Available <= 0 {
        return false
    }

    item.Available--
    item.Reserved++
    i.items[sku] = item
    return true
}
```

Ví dụ cần `import "sync"`. Khởi tạo dữ liệu minh họa bằng `&InventoryService{items: map[string]ItemStock{"SKU-7": {Available: 1, Reserved: 4}}}`. Receiver là pointer để mọi lời gọi dùng cùng một `InventoryService` và cùng một mutex.

`Reserve` khóa trước khi kiểm tra. Nếu A lấy khóa trước, nó đọc `(1, 4)`, chuyển state thành `(0, 5)` rồi nhả khóa. Sau đó B mới vào vùng khóa, đọc `(0, 5)` và trả về `false`. Mỗi request đều kiểm tra state hiện tại tại đúng thời điểm nó có quyền thay đổi state.

`ItemStock` là dữ liệu thuần; `InventoryService` là component điều phối, giữ map và bảo vệ thao tác nghiệp vụ. Tách concurrency code khỏi model giúp không biến entity thành nơi chứa lock và quy tắc chạy đồng thời. Caller gọi một thao tác hoàn chỉnh, còn service giữ invariant ở cạnh state mà nó quản lý.

Phần code mà nhiều goroutine không được cùng thực thi được gọi là **critical section**, hay vùng tới hạn. Ở đây critical section không chỉ là phép trừ `Available`; nó gồm cả kiểm tra điều kiện, giảm `Available`, tăng `Reserved` và ghi giá trị trở lại map. Những bước đó cùng làm nên một quyết định nghiệp vụ.

## Khóa từng lần truy cập vẫn có thể phá invariant

Bây giờ hãy tách phần kiểm tra và cập nhật thành hai lần khóa:

```go
func (i *InventoryService) ReserveBroken(sku string) bool {
    i.mu.Lock()
    item, ok := i.items[sku]
    i.mu.Unlock()
    if !ok || item.Available <= 0 {
        return false
    }

    i.mu.Lock()
    defer i.mu.Unlock()

    item = i.items[sku] // đọc state mới, nhưng không kiểm tra lại điều kiện
    item.Available--
    item.Reserved++
    i.items[sku] = item
    return true
}
```

Giả sử ban đầu là `(Available: 1, Reserved: 4)`. Lịch sau vẫn tuân thủ mutex ở từng lần đọc và ghi:

| Bước | Request A | Request B | Available | Reserved |
| --- | --- | --- | ---: | ---: |
| 0 | | | 1 | 4 |
| 1 | Đọc thấy còn hàng, nhả `Lock` | | 1 | 4 |
| 2 | | Cũng đọc thấy còn hàng, nhả `Lock` | 1 | 4 |
| 3 | Giữ `Lock`, chuyển state thành `(0, 5)`, nhả khóa | | 0 | 5 |
| 4 | | Giữ `Lock`, dùng kết quả kiểm tra cũ, chuyển state thành `(-1, 6)` | -1 | 6 |

Các truy cập bộ nhớ vẫn lần lượt được khóa, nên giả sử mọi đường truy cập khác cũng dùng cùng mutex thì đây không phải data race. Nhưng hai request dùng cùng một kết quả kiểm tra cũ. Invariant nghiệp vụ bị phá. Đây là **race condition**: tính đúng phụ thuộc vào thứ tự các bước, ngay cả khi các lần đọc/ghi riêng lẻ đã được đồng bộ. Xem [bài data race và race condition](/vi/notes/fundamentals/concurrency_race/) để phân biệt hai loại lỗi.

Vì vậy, câu hỏi khi đặt khóa không phải “mỗi dòng đọc hoặc ghi đã có khóa chưa?” mà là “toàn bộ quyết định nào phải xảy ra như một đơn vị?”. Với `Reserve`, giữ `Lock` qua cả kiểm tra và thay đổi là cần thiết. Nếu invariant cần nhiều field hoặc nhiều entry, critical section phải che phủ đủ tất cả field và entry đó.

## Mutex tạo thứ tự giữa các goroutine

`sync.Mutex` là khóa loại trừ: tại một thời điểm chỉ một goroutine giữ được khóa. Zero value của `Mutex` dùng được ngay. Khi một goroutine ghi dữ liệu rồi gọi `Unlock`, lần `Lock` kế tiếp trên cùng mutex chỉ trả về sau khi lần mở khóa trước đó đã tạo quan hệ đồng bộ. Goroutine tiếp theo có thể dựa vào state đã được bảo vệ, miễn mọi truy cập xung đột đều theo cùng giao thức khóa.

Khóa không tự tìm ra dữ liệu nào thuộc về nó. Ta phải xác định state mà một mutex bảo vệ, rồi dùng mutex ấy cho mọi đường đọc hoặc ghi có thể xung đột. Chỉ khóa hàm ghi nhưng để hàm đọc truy cập map tự do vẫn chưa đủ. Tương tự, một mutex trong process không bảo vệ dữ liệu đang được process khác cập nhật hay invariant được lưu trong database; trường hợp đó cần giao thức ở tầng database hoặc dịch vụ phân tán.

Với map thường của Go, đọc đồng thời chỉ an toàn khi không có goroutine nào ghi hoặc xóa entry. Khi đọc và ghi cùng lúc, hoặc khi có nhiều writer, cần đồng bộ. Một map được bảo vệ bởi mutex thường dễ lý luận vì dữ liệu và quy tắc truy cập nằm gần nhau.

## Bản sao biến map chưa phải snapshot

Map và slice là giá trị có thể được gán cho biến khác, nhưng phép gán không nhân bản toàn bộ nội dung phía sau. Với map, biến mới vẫn tham chiếu tới cùng dữ liệu map. Với slice, biến mới chứa descriptor khác nhưng có thể trỏ vào cùng backing array.

Phần tổng kết chương 9 gọi slices và maps là “pointers”. Hãy hiểu đây là cách nói tắt về dữ liệu có thể được chia sẻ, không phải khẳng định rằng hai kiểu ấy là `*T` trong Go: slice là một descriptor trỏ tới backing array; gán map sang biến khác vẫn giữ tham chiếu tới cùng map data. Vì thế, copy biến chưa tạo ra bản dữ liệu độc lập. Bài [slice trong Go](/vi/notes/go/slices/) giải thích riêng descriptor, `len`, `cap` và backing array.

Hãy xét hàm tính trung bình các số dư:

```go
type BalanceCache struct {
    mu       sync.RWMutex
    balances map[string]float64
}

func (c *BalanceCache) Average() float64 {
    c.mu.RLock()
    if len(c.balances) == 0 {
        c.mu.RUnlock()
        return 0
    }
    balances := c.balances
    c.mu.RUnlock()

    sum := 0.0
    for _, balance := range balances {
        sum += balance
    }
    return sum / float64(len(balances))
}
```

`balances := c.balances` chỉ chép giá trị map; vòng lặp bên dưới vẫn đọc map gốc. Nếu `AddBalance` ghi cùng lúc, đọc và ghi chồng lấp. Khóa ngắn ở đầu hàm không bảo vệ các lần tra cứu trong vòng lặp.

Nếu vòng lặp nhẹ, có thể giữ `RLock` trong cả lúc duyệt. Nếu xử lý sau đó tốn thời gian, hãy chụp các cặp key/value thật sự vào map mới dưới khóa rồi nhả khóa trước khi tính:

```go
func (c *BalanceCache) Snapshot() map[string]float64 {
    c.mu.RLock()
    snapshot := make(map[string]float64, len(c.balances))
    for key, value := range c.balances {
        snapshot[key] = value
    }
    c.mu.RUnlock()
    return snapshot
}
```

Ở đây value là `float64`, nên phép gán từng value tạo snapshot độc lập cho dữ liệu cần đọc. Nếu value là struct chứa slice, map, pointer hoặc object có thể bị sửa từ nơi khác, phép gán struct chỉ tạo **bản sao nông**. Muốn xử lý snapshot bên ngoài khóa, phải chép tiếp các vùng dữ liệu có thể thay đổi hoặc quy định chúng bất biến trong suốt thời gian sử dụng.

Khi các request có thể xử lý trên dữ liệu riêng, một lựa chọn khác là tạo input bất biến hoặc bản sao cho từng công việc, rồi gom kết quả tại một nơi có chủ sở hữu rõ ràng. Cách đó giảm số vùng dùng chung cần khóa, nhưng phải cân nhắc chi phí sao chép và cách hợp nhất kết quả. Nếu việc cần làm vốn chia thành producer/consumer hoặc nhiều stage chuyển dữ liệu, channel thường diễn đạt giao thức ấy trực tiếp hơn; bài Channels và Pipeline đi sâu phần đó.

Hai cách có chi phí khác nhau. Giữ khóa khi duyệt tốn ít bộ nhớ nhưng writer phải đợi lâu hơn. Chép snapshot tốn thêm thời gian và bộ nhớ `O(n)`, nhưng phần tính toán nặng có thể chạy sau khi đã nhả khóa. Chọn theo kích thước thật, thời gian xử lý và mức tranh chấp; đừng gọi một cách là luôn tối ưu.

## Phạm vi khóa cần vừa đủ cho invariant

**Lock scope** là khoảng thời gian một goroutine giữ khóa; **critical section** (vùng tới hạn) là phần code truy cập state dùng chung cần được bảo vệ. Nếu scope quá hẹp, state có thể đổi giữa lúc kiểm tra và lúc cập nhật. Nếu quá rộng, goroutine khác phải đợi lâu dù đang làm việc không liên quan.

Giữ khóa quanh thao tác sửa state, nhưng tránh giữ nó khi gọi network, database, chờ channel, ghi log chậm hoặc gọi callback không kiểm soát. Những lời gọi đó có thể kéo dài thời gian chờ, gọi ngược vào cùng object, hoặc lấy khóa khác. Nếu nhiều mutex cần cùng lúc, lấy chúng theo một thứ tự nhất quán. Chẳng hạn A giữ `accountMu` rồi đợi `ledgerMu`, còn B giữ `ledgerMu` rồi đợi `accountMu`; cả hai đều không thể tới lệnh nhả khóa. Dùng một thứ tự toàn cục cho mọi đường gọi sẽ loại bỏ vòng chờ kiểu này. Các lỗi vòng chờ và shutdown sẽ được phân tích riêng trong lộ trình concurrency.

**Contention** xảy ra khi nhiều goroutine cùng tranh một lock và phải đợi nhau. Khi đó, một mutex nóng biến đoạn xử lý được bảo vệ thành hàng nối tiếp; thời gian một goroutine giữ khóa ảnh hưởng trực tiếp tới thời gian các goroutine khác phải chờ. Có thể giảm tranh chấp bằng cách rút ngắn critical section đúng mức, tách state độc lập hoặc chia khóa theo key, nhưng mỗi cách tăng độ phức tạp và có thể tạo thêm lock order cần quản lý. Hãy xác định lock nào đang chờ trước khi đổi thiết kế; thêm RWMutex hoặc sharding theo cảm giác không đảm bảo throughput tốt hơn.

Giữ vùng khóa rộng hơn phần tối thiểu cần thiết làm tăng thời gian chờ của các goroutine khác. Nhưng chia cùng một invariant thành nhiều vùng khóa bé cũng không tốt: mỗi vùng có chi phí điều phối, và state có thể đổi giữa các lần khóa. Mục tiêu không phải “ít dòng được khóa nhất” hay “một khóa cho cả hàm”; hãy che phủ đúng một quyết định nghiệp vụ rồi nhả khóa trước công việc không liên quan.

Đừng để một method đang giữ khóa gọi một method khác lại lấy chính khóa đó. `sync.Mutex` của Go không reentrant: cùng goroutine gọi `Lock` lần nữa trước `Unlock` sẽ chờ mãi. Ví dụ, nếu `Reserve` khóa rồi gọi `HasStock` mà `HasStock` cũng tự khóa, chương trình deadlock. Hãy đặt khóa quanh thao tác nghiệp vụ tổng hợp ở một owner; helper nội bộ được gọi khi đã khóa cần có hợp đồng rõ, chẳng hạn hậu tố `Locked`, và không tự lấy lại mutex. Nếu nhiều khóa khác nhau cần cùng lúc, mọi đường gọi phải tuân theo một thứ tự thống nhất.

Hãy để component giữ dữ liệu cũng sở hữu quy tắc khóa. Chương 22 nêu ba lựa chọn: caller giữ khóa xuyên suốt từ method đầu đến method cuối; server cung cấp một method tổng hợp để tự khóa và gọi các thao tác cần thiết; hoặc adapter bọc server không thể sửa rồi quản lý khóa ở ngoài. Cách thứ hai thường dễ kiểm tra hơn: thay vì cho caller lần lượt gọi `HasStock` và `DecreaseStock`, hãy cung cấp `Reserve` để owner kiểm tra và đổi state trong một quyết định. Caller-side locking dễ bị bỏ sót ở một đường gọi khác hoặc giữ khóa lâu hơn dự kiến. Nếu không sửa được component gốc, adapter chỉ an toàn khi mọi đường truy cập đều đi qua nó. Những API đọc có thể trả snapshot; chúng không nên trả map hoặc pointer mutable mà caller có thể dùng sau khi khóa đã được nhả.

Một lời gọi tưởng như chỉ tạo chuỗi vẫn có thể chạy code khác. Với `%v` hoặc `%s`, `fmt` có thể gọi `String` hoặc `Format` của giá trị. Chẳng hạn, nếu `UpdateAge` đang giữ `Customer.mu.Lock()` rồi tạo error với `%s` và receiver `Customer`, `fmt` gọi `Customer.String()`. Nếu `String()` lấy `RLock()` trên cùng `RWMutex`, nó chờ chính writer lock mà lời gọi hiện tại chưa nhả. Một goroutine tự chờ khóa của nó và không thể tiến tới `Unlock`.

Formatting còn có thể đọc state khác: một `String`/`Format` method có thể duyệt map hoặc pointer dùng chung. *100 Go Mistakes* kể một lỗi lịch sử trong etcd: watcher dùng chuỗi format từ context làm key; việc dựng chuỗi có thể chạm dữ liệu trace đang được goroutine khác cập nhật. Bản sửa thêm một context wrapper có `String()` trả về chuỗi cố định, không phụ thuộc values. Đây là hành vi của implementation context ở ví dụ đó, không phải cam kết rằng mọi `context.Context` ở mọi phiên bản đều in toàn bộ values. Trong Go hiện hành, `fmt` có thể gọi `String` hoặc `Format` tùy kiểu động; implementation chuẩn của context cũng có chi tiết định dạng riêng. Quy tắc bền vững là không dùng chuỗi format của context làm identity: dùng request ID hoặc key nghiệp vụ tường minh, ổn định. `context.WithValue` cũng không làm object mutable được đặt vào context trở thành immutable.

Đừng giả định format là thao tác chỉ đọc giá trị trơ. Trình tự deadlock ở ví dụ là: `UpdateAge` lấy write lock → age âm khiến hàm tạo error với receiver `Customer` → `fmt` gọi `Customer.String()` → `String()` lấy `RLock` trên cùng `RWMutex` → goroutine phải đợi chính write lock nó chưa nhả. Hình 9.10 vẽ đúng đường chờ này. Hãy kiểm tra input không phụ thuộc state trước khi khóa; khi cần báo state, chép các giá trị cần thiết dưới khóa rồi format sau khi nhả. Nếu phải tạo thông báo trong critical section, đọc field primitive đã biết trực tiếp và không gọi method tùy biến. Ví dụ, `c.id` chỉ nên đọc không khóa nếu nó bất biến sau khi khởi tạo; nếu có thể đổi, hãy đọc nó dưới khóa rồi format snapshot sau khi nhả.

## Chọn mutex hay channel theo điều cần diễn đạt

Mutex phù hợp khi nhiều goroutine cùng cần đọc/sửa một state như map cache hoặc bộ đếm. Channel phù hợp khi một goroutine gửi công việc, kết quả hoặc quyền sở hữu dữ liệu cho goroutine khác. Hai công cụ bổ sung cho nhau: channel không tự biến mọi object được gửi thành object chỉ còn một chủ sở hữu, còn mutex không diễn đạt sẵn việc chuyển giao công việc hay báo kết quả.

Một channel có thể được dùng để đồng bộ hoặc giới hạn số tác vụ, tùy cách thiết kế. Vì thế “dùng mutex cho mọi parallel work, channel cho mọi concurrency” là quy tắc quá cứng. Hãy chọn biểu đạt ngắn và rõ nhất cho state hoặc giao tiếp đang cần. Nếu quy tắc khóa của một state trở nên rối, đó là dấu hiệu cần xem lại quyền sở hữu hoặc ranh giới giao tiếp.

Hãy nhìn vào thao tác cần bảo đảm thay vì chỉ nhìn số goroutine:

| Tình huống | Câu hỏi cần giải quyết | Cách thường dùng |
| --- | --- | --- |
| Hai goroutine chạy cùng lúc và cùng sửa một map hoặc slice | Làm sao bảo vệ vùng state và invariant dùng chung? | Cùng dùng một mutex quanh các lần đọc/sửa liên quan; atomic chỉ phù hợp với phép chuyển đổi đơn đã được hỗ trợ. |
| Hai goroutine tạo kết quả riêng, goroutine thứ ba ghép chúng | Làm sao báo kết quả đã sẵn sàng và chờ các bước phụ thuộc? | Gửi kết quả qua channel; `WaitGroup` cũng có thể chờ nhiều nhánh hoàn thành nếu không cần nhận từng giá trị. |
| Một goroutine hoàn tất một giai đoạn rồi bàn giao object cho goroutine khác | Ai biết object đã sẵn sàng, và ai còn được phép sửa nó? | Channel có thể diễn đạt tín hiệu/bàn giao; Go không ép sender ngừng dùng object, nên quyền sở hữu sau send phải là quy ước rõ. |

Ví dụ sách phân biệt hai goroutine song song làm cùng loại bước với các goroutine đồng thời thuộc những bước phụ thuộc khác nhau. Đây là cách nhận diện vấn đề để chọn primitive, không phải quy tắc “parallel thì luôn mutex, concurrent thì luôn channel”. Một channel cũng có thể điều phối truy cập; một mutex cũng có thể bảo vệ state trong một pipeline. Chọn theo hành vi cần biểu đạt và kiểm tra chính xác cạnh đồng bộ mà primitive tạo ra.

## Khi nào RWMutex hữu ích?

`sync.RWMutex` cho phép nhiều reader giữ `RLock` đồng thời, hoặc một writer giữ `Lock` độc quyền. Mô hình readers–writers đặt ra một đánh đổi cụ thể: cho nhiều reader chạy song song có thể tăng throughput khi dữ liệu chủ yếu được đọc, nhưng writer vẫn cần một khoảng độc quyền để cập nhật; chính sách cho bên nào được vào trước ảnh hưởng độ trễ, độ mới dữ liệu và nguy cơ một bên phải chờ quá lâu. Đây là bài toán để chọn theo workload, không phải bằng chứng rằng RWMutex luôn tốt hơn Mutex. Thêm reader lock cũng không làm invariant check-then-update an toàn nếu ta vẫn tách hai đoạn như ví dụ hỏng.

RWMutex có những giới hạn cần biết:

- Không lấy `RLock` lồng nhau theo cách đệ quy. Khi writer đang đợi, reader mới bị chặn để writer có cơ hội chạy; một goroutine giữ read lock rồi xin thêm read lock có thể tự mắc kẹt.
- Không nâng `RLock` thành `Lock`, cũng không hạ `Lock` thành `RLock`. Hãy nhả khóa cũ rồi tạo lại giao thức rõ ràng; giữa hai lần khóa, state có thể đổi.
- Writer cần đợi các reader hiện tại nhả khóa; read-heavy workload không bảo đảm writer có độ trễ thấp.
- Mỗi read lock cũng có chi phí. Với vùng đọc ngắn hoặc ít tranh chấp, `Mutex` đơn giản có thể nhanh và dễ hiểu hơn.

Zero value của `RWMutex` cũng dùng được và không được copy sau lần dùng đầu. Tài liệu `sync.Map` mô tả nó cho một số workload chuyên biệt như entry chỉ ghi một lần nhưng được đọc nhiều, hoặc nhiều goroutine thao tác các key rời nhau. Nó không phải lý do để thay mọi `map` bằng `sync.Map`; hãy bắt đầu từ invariant và chọn cấu trúc đơn giản nhất.

Hãy xem các công cụ này như những hợp đồng khác nhau. Một collection thread-safe bảo vệ các thao tác mà API của nó cam kết; nó không tự làm chuỗi đọc–kiểm tra–ghi thành một cập nhật nguyên tử. Framework chạy task như `errgroup` có thể phối hợp goroutine và cancellation, nhưng không tự bảo vệ state mà chúng cùng truy cập. Atomic operation phù hợp khi một giá trị đơn lẻ và phép chuyển trạng thái đó đã đủ cho invariant; nếu quy tắc liên quan nhiều field, vài atomic riêng lẻ không tự biến toàn bộ chuỗi thành một quyết định chung. Nonblocking cũng không có nghĩa mặc định là nhanh hơn hay đúng hơn. Hãy kiểm tra hợp đồng thread-safe của từng type trong thư viện, đừng suy ra từ việc package hoặc object được dùng trong chương trình concurrent. Bài [atomics và memory ordering](/vi/notes/go/atomics-and-memory-ordering/) giải thích phạm vi phù hợp của atomic.

Bảng công cụ trong sách kể tên `ReentrantLock`, `Semaphore` và `CountDownLatch` của Java. Đừng thay tên các lớp ấy bằng một type Go rồi cho rằng hợp đồng giống nhau: `sync.Mutex` không reentrant, `sync.WaitGroup` đếm công việc hoàn tất chứ không tự tạo hàng rào cho mọi goroutine bắt đầu cùng lúc, còn channel có thể đóng vai trò queue hoặc giới hạn concurrency tùy protocol. Hãy bắt đầu từ câu hỏi cần giải quyết—loại trừ, giới hạn tài nguyên, chờ nhóm công việc hay đồng bộ tại một điểm—rồi đọc hợp đồng Go của primitive được chọn.

Sách nêu `ConcurrentHashMap` như một lựa chọn Java và đưa ra nhận định hiệu năng trong ngữ cảnh JDK; không chuyển nhận định ấy sang Go. Trong Go, `sync.Map` có workload phù hợp được tài liệu hóa riêng, còn `map` thường cần giao thức bảo vệ mà chương trình sở hữu. Hãy chọn theo invariant và workload đo được, không theo tên tương tự giữa hai ngôn ngữ.

## Giữ một instance của sync value

Mutex bảo vệ state chỉ khi những goroutine liên quan cùng dùng **một instance** của nó. Đây là lý do không được copy `Mutex`, `RWMutex` hoặc các sync value khác sau lần dùng đầu:

```go
type CounterStore struct {
    mu       sync.Mutex
    counters map[string]int
}

// Sai: receiver value tạo bản sao CounterStore, bao gồm một bản sao mutex.
func (c CounterStore) Increment(name string) {
    c.mu.Lock()
    defer c.mu.Unlock()
    c.counters[name]++
}
```

Hai lời gọi có thể khóa hai bản mutex khác nhau trong khi map vẫn là dữ liệu dùng chung. Quy tắc không copy sau lần dùng đầu áp dụng cho `sync.Cond`, `sync.Map`, `sync.Mutex`, `sync.Once`, `sync.Pool`, `sync.RWMutex` và `sync.WaitGroup`. Hãy dùng pointer receiver và giữ object ở một vị trí ổn định:

```go
func (c *CounterStore) Increment(name string) {
    c.mu.Lock()
    defer c.mu.Unlock()
    c.counters[name]++
}
```

Lời gọi trên vẫn cần `CounterStore` được dùng chung qua cùng pointer; pointer receiver không tự chống việc tạo bản sao trước đó. Tránh truyền struct chứa lock bằng value, trả về nó bằng value sau khi đã sử dụng, hoặc gán nó sang object mới. *100 Go Mistakes* minh họa `go vet .` báo lỗi receiver truyền `Counter` bằng value vì struct chứa `sync.Mutex`:

```text
$ go vet .
./main.go:19:9: Increment passes lock by value: Counter contains sync.Mutex
```

Go có analyzer `copylocks` để tìm một số trường hợp lock bị truyền bằng value. Cảnh báo giúp rà soát; việc `go vet` không báo lỗi không chứng minh mọi goroutine đang dùng cùng một instance hay mọi đường copy đã an toàn.

## Đọc lại thiết kế bằng một câu hỏi mới

Một hàm `Snapshot` trả về `map[string]Item`, trong đó `Item` có field `Tags []string`. Hàm đã tạo map mới dưới `RLock`, rồi nhả khóa trước khi return. Người gọi sửa `snapshot["SKU-7"].Tags[0]`. Việc đó có chắc không ảnh hưởng cache gốc không?

**Không chắc.** Bản map mới và các struct value đã được chép, nhưng field `Tags` vẫn có thể trỏ vào backing array dùng chung. Snapshot độc lập chỉ khi mọi mutable data cần dùng sau khi nhả khóa đã được sao chép đủ sâu, hoặc khi API cam kết những object đó bất biến. Muốn giảm chi phí, có thể chỉ trả các field cần thiết thay vì sao chép toàn bộ object.

## Nguồn đọc và phạm vi áp dụng

- *Clean Code*, ấn bản 2, Chương 22, tr. PDF 471–475 và 477–478: lợi ích có điều kiện và chi phí của concurrency; giới hạn dữ liệu dùng chung; chia sẻ bằng bản sao; hợp đồng thư viện; mô hình readers-writers; ba cách phối hợp nhiều method; phụ thuộc giữa các phương thức khóa; và kích thước vùng tới hạn. Producer-consumer ở p.476 được giải thích qua Channels/Pipeline; dining philosophers ở p.477, startup/shutdown, kiểm thử cùng các ca cập nhật 2025 được route sang bài leak, deadlock, shutdown để giữ đúng trọng tâm.
- *100 Go Mistakes*, Chương 8, mục #57, tr. PDF 193–194; Chương 9, #68 tr.233–236, #70 tr.238–240, #74 tr.251–253 và phần tổng kết chương ở p.253.
- [sync.Mutex, sync.RWMutex và sync.Map](https://pkg.go.dev/sync@go1.27.4) — hợp đồng API Go 1.27.4, đối chiếu ngày 27/11/2026.
- [Go Memory Model: Locks](https://go.dev/ref/mem) — quan hệ đồng bộ do lock tạo ra; tài liệu ghi phiên bản ngày 6/6/2022, truy cập 8/11/2026.
- [Go maps: concurrency](https://go.dev/blog/maps#concurrency) — quy tắc an toàn khi nhiều goroutine đọc hoặc ghi cùng map, truy cập 8/11/2026.
- [fmt.Stringer và Formatter](https://pkg.go.dev/fmt@go1.27.4) — các method có thể được gọi khi format; API Go 1.27.4, đối chiếu ngày 27/11/2026.
- *100 Go Mistakes*, Chương 9, #68, PDF pp.233–236 — race khi context được format để làm key; deadlock do `fmt` gọi `String()` trong lúc giữ `RWMutex`; và thu hẹp thời gian giữ khóa.
- [etcd PR #7816](https://github.com/etcd-io/etcd/pull/7816) — bản sửa lịch sử dùng một context wrapper có chuỗi cố định để tránh phụ thuộc vào trace values khi format.
- [Go context implementation](https://go.dev/src/context/context.go) — `String` của các context chuẩn là implementation detail; không dùng biểu diễn đó làm identity.
- [Go fmt implementation](https://go.dev/src/fmt/print.go) — `fmt` gọi `Formatter`, `error`, hoặc `Stringer` tùy kiểu và verb.
- [go vet](https://pkg.go.dev/cmd/vet) và [analyzer copylock](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/copylock) — kiểm tra một số trường hợp lock bị truyền bằng value; API Go 1.27.3, đối chiếu ngày 8/11/2026.
- [FAQ về map](https://go.dev/doc/faq) và [chọn Mutex hay channel](https://go.dev/wiki/MutexOrChannel) — giới hạn truy cập map đồng thời và hướng dẫn chọn primitive theo biểu đạt.

Các nguyên tắc từ Chương 22 được diễn giải lại cho Go: ví dụ `synchronized` và `ConcurrentHashMap` trong sách không phải API Go. Những ví dụ trong bài được suy luận theo hợp đồng Go nêu trên; code không được thực thi trong lượt viết này.

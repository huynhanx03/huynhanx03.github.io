---
title: "Composition và embedding: lắp ghép mà không kế thừa"
category: "Go"
tags: ["golang", "composition", "struct-embedding", "fundamentals"]
description: "Composition nghĩa là một thành phần sử dụng các thành phần khác để làm việc. Go hỗ trợ điều này bằng field thông thường, embedded field và interface; embedding chỉ là một trong các cách lắp ghép."
updated: 2026-11-28
translationKey: "go/composition"
---

Một use case checkout cần ghi log và gửi yêu cầu thanh toán. Caller muốn bắt đầu một lần checkout; họ không nhất thiết cần truy cập logger hay SDK thanh toán thông qua đối tượng checkout. Đây là câu hỏi thiết kế phía sau composition: đối tượng được tạo từ những thành phần nào, và thao tác nào thuộc API công khai của nó?

Go hỗ trợ composition qua field thông thường, embedded field và interface. Embedding bổ sung promotion cho selector và method, nên cần hiểu chính xác sự tiện lợi ấy đưa những gì ra ngoài. Bài này dựa trên [struct](/vi/notes/go/structs/), [method](/vi/notes/go/methods/) và [interface](/vi/notes/go/interfaces/). Mỗi khối code là đoạn riêng trừ khi nói rõ dùng lại kiểu trước đó; đặt method ở cấp package, câu lệnh trong `main`, thêm các import đang dùng như `context`, `errors`, `fmt`, `io`, `log` và `sync`. Comment mô tả kết quả dự kiến; phần trace là suy luận từ code, không phải kết quả đã chạy.

## Bắt đầu với dependency tường minh

Field có tên cho phép checkout quyết định cách sử dụng logger:

```go
type Logger interface { Println(...any) }

type Checkout struct {
    logger Logger
}

func NewCheckout(logger Logger) *Checkout {
    return &Checkout{logger: logger}
}

func (c *Checkout) Place(orderID string) {
    c.logger.Println("placing order", orderID)
}
```

`Place` gọi thành phần qua `c.logger`. Caller dùng được `Place`, nhưng field này không tự tạo method `Println` cho `Checkout`. Ghi log vẫn là dependency bên trong. Với package `log` chuẩn, `NewCheckout(log.Default()).Place("A17")` ghi log thao tác; prefix cụ thể phụ thuộc cấu hình logger.

Constructor yêu cầu logger sử dụng được. Không thể gọi method trên interface nil, còn interface giữ typed nil có hành vi tùy method cụ thể. Ví dụ chưa kiểm tra dependency đó. `Place` cũng chỉ minh họa ghi log, chưa thực hiện giao dịch đặt hàng. Cách viết `any` cần Go 1.18 trở lên.

Nếu field được nhúng dưới dạng `Logger`, `Println` sẽ được promote và caller có thể gọi qua checkout. Cả hai thiết kế đều lắp ghép hành vi từ thành phần khác. Field có tên phù hợp khi thành phần nên ở bên trong; embedding phù hợp khi hành vi được promote là phần có chủ đích của API ngoài.

## Thay payment adapter mà giữ usecase ổn định

Usecase cần một hợp đồng nhỏ để yêu cầu thanh toán. Nó không cần biết nhà cung cấp gọi thao tác đó là tạo charge hay trừ ví:

```go
type PaymentGateway interface {
    Charge(ctx context.Context, orderID string, amountCents int64) error
}

type Order struct {
    ID          string
    AmountCents int64
}

var ErrInvalidAmount = errors.New("amount must be positive")

type CheckoutUseCase struct {
    payments PaymentGateway
}

func NewCheckoutUseCase(payments PaymentGateway) *CheckoutUseCase {
    return &CheckoutUseCase{payments: payments}
}

func (u *CheckoutUseCase) Pay(ctx context.Context, order Order) error {
    if order.AmountCents <= 0 {
        return ErrInvalidAmount
    }
    return u.payments.Charge(ctx, order.ID, order.AmountCents)
}
```

`Order` chỉ mang dữ liệu. Quy tắc số tiền phải dương nằm trong usecase, nơi quyết định có gọi dependency hay không. Interface `PaymentGateway` nằm gần usecase đang cần nó và chỉ mô tả nhu cầu của usecase: một thao tác `Charge` là đủ. Constructor ở đây giả định nhận một implementation dùng được; nó chưa xử lý interface nil hoặc interface chứa typed nil.

Hai adapter có thể chuyển hợp đồng đó sang API của hai nhà cung cấp khác nhau:

```go
type CardAPI interface {
    CreateCharge(ctx context.Context, amountCents int64, reference string) error
}

type CardAdapter struct{ client CardAPI }

func NewCardAdapter(client CardAPI) CardAdapter {
    return CardAdapter{client: client}
}

func (a CardAdapter) Charge(ctx context.Context, orderID string, amountCents int64) error {
    return a.client.CreateCharge(ctx, amountCents, orderID)
}

type WalletAPI interface {
    DebitOrder(ctx context.Context, orderID string, amountCents int64) error
}

type WalletAdapter struct{ client WalletAPI }

func NewWalletAdapter(client WalletAPI) WalletAdapter {
    return WalletAdapter{client: client}
}

func (a WalletAdapter) Charge(ctx context.Context, orderID string, amountCents int64) error {
    return a.client.DebitOrder(ctx, orderID, amountCents)
}

var _ PaymentGateway = CardAdapter{}
var _ PaymentGateway = WalletAdapter{}
```

`CardAPI` và `WalletAPI` ở đây mô tả những client SDK đã được tạo ở tầng khởi động ứng dụng; chúng không phải API thật của một nhà cung cấp cụ thể. Mỗi adapter dùng field có tên `client` rồi tự dịch thứ tự và tên tham số. Constructor giúp package wiring khác tạo adapter dù field này không export. Adapter không nhúng SDK, vì vậy method khác của SDK không tự xuất hiện trên adapter.

Ở composition root, chọn implementation khi tạo usecase. Trong HTTP/RPC handler thật, `ctx` thường đến từ request; `context.Background()` bên dưới chỉ giúp đoạn minh họa có đủ dữ liệu đầu vào:

```go
ctx := context.Background()
order := Order{ID: "ORD-17", AmountCents: 12_500}

checkout := NewCheckoutUseCase(NewCardAdapter(cardAPI))
err := checkout.Pay(ctx, order)
// CardAPI nhận CreateCharge(ctx, 12500, "ORD-17").

checkout = NewCheckoutUseCase(NewWalletAdapter(walletAPI))
err = checkout.Pay(ctx, order)
// WalletAPI nhận DebitOrder(ctx, "ORD-17", 12500).
```

Giả sử mỗi client chấp nhận yêu cầu và trả `nil`, cả hai lần gọi đều trả `nil`. Usecase kiểm tra `12_500 > 0`, gọi đúng một lần qua `PaymentGateway`, rồi trả error của adapter. Ví dụ chưa chuẩn hóa error riêng của từng nhà cung cấp; adapter thực tế có thể đổi chúng thành lỗi trung tính của ứng dụng và vẫn giữ cause để chẩn đoán. Khi đổi adapter, phần wiring đổi; quy tắc trong `Pay` không đổi. Nếu số tiền là `0` hoặc âm, usecase trả `ErrInvalidAmount` trước khi gọi adapter. Ví dụ giả định số tiền dùng cùng đơn vị cent và tiền tệ đã được quyết định; hệ thống thật cần mang currency cùng các quy tắc thanh toán tương ứng. Timeout từ nhà cung cấp cũng không tự chứng minh họ chưa xử lý giao dịch; retry và idempotency cần được thiết kế ở phạm vi phù hợp.

## Embedding thay đổi selector thế nào?

```go
type Persona struct { Name string }
func (p Persona) Greet() string { return "Hello, " + p.Name }

type Employee struct {
    Persona
    ID int
}

e := Employee{Persona: Persona{Name: "An"}, ID: 7}
fmt.Println(e.Name, e.Greet()) // An Hello, An
```

Khai báo `Persona` bỏ tên field tường minh. Tên kiểu trở thành tên field, nên `Employee` vẫn có một field `Persona` thật. Go cho phép selector `e.Name`, `e.Greet` thay cho `e.Persona.Name`, `e.Persona.Greet`; đó là selector được **promote**. Hai đường dẫn cùng tới một field `Persona.Name`, không tạo thêm bản sao dữ liệu. Hình 2.8 trong *100 Go Mistakes* minh họa cùng cơ chế: `Baz` được promote qua field nhúng `Bar`, nhưng vẫn có đường dẫn tường minh `Foo.Bar.Baz`.

Khởi tạo vẫn dựa trên các field thật. Nhưng cú pháp keyed literal đã được mở rộng ở Go 1.27. Với file dùng Go language version từ 1.27 trở lên — thường do dòng `go` trong `go.mod` quyết định — key có thể là selector hợp lệ của kiểu, kể cả field được promote, miễn đường dẫn không đi qua embedded field kiểu pointer. Vì thế `Employee{Name: "An", ID: 7}` khởi tạo `Name` bên trong `Persona`.

Trước Go 1.27, cần viết `Employee{Persona: Persona{Name: "An"}, ID: 7}`. `Name` vẫn không phải field được khai báo trực tiếp trong `Employee`; Go chỉ cho phép dùng selector đã promote làm key. Không thể ghi đồng thời `Persona: Persona{...}` và `Name: ...` trong cùng literal vì hai key chạm vào cùng struct nhúng. Quy tắc này không đổi danh sách field thật dùng bởi unkeyed literal.

## Thành phần được nhúng vẫn giữ receiver riêng

`Employee` chứa `Persona`, nhưng không phải subtype tự động truyền được vào hàm nhận `Persona`. Với hàm ấy, cần truyền `e.Persona`. Hàm nhận interface phù hợp có thể nhận cả hai kiểu khi method set của chúng thỏa interface. Generics cung cấp một dạng tái sử dụng theo kiểu khác với constraint riêng; embedding không thay thế các cơ chế ấy.

Ranh giới tương tự áp dụng cho method. Bổ sung các method cấp package sau vào ví dụ trước:

```go
func (p Persona) Introduction() string { return p.Greet() }
func (e Employee) Greet() string { return "Employee " + e.Name }
```

Với cùng `e`, `e.Greet()` trả `Employee An`, còn `e.Introduction()` trả `Hello, An`. `Employee.Greet` khai báo trực tiếp che selector được promote. Nhưng `Introduction` vẫn chạy với receiver `Persona`, và `p.Greet()` được phân giải thành `Persona.Greet`. Embedding không tạo virtual dispatch đến method trùng tên của đối tượng ngoài.

Điều này có ý nghĩa khi tái sử dụng thành phần có các method gọi lẫn nhau. Thêm method ngoài thay đổi thứ caller chọn trên kiểu ngoài; nó không viết lại hành vi nội bộ của thành phần.

Hình 2.9 trong sách đặt embedding cạnh subclassing để chỉ ra khác biệt receiver: method được promote vẫn chạy với receiver của thành phần nhúng; Go không tự thay receiver thành kiểu ngoài. Ví dụ `Persona.Introduction` gọi `Persona.Greet`, dù `Employee` có method `Greet` riêng.

## Giải quyết xung đột bằng đường dẫn field

```go
type A struct { Name string }
type B struct { Name string }
type C struct { A; B }

c := C{A: A{Name: "A"}, B: B{Name: "B"}}
fmt.Println(c.A.Name) // A
// c.Name is ambiguous.
```

Khai báo `C` hợp lệ. Vấn đề xuất hiện khi dùng `c.Name`: có hai field ứng viên ở cùng độ sâu selector. Go không thể chọn một trong hai. Đường dẫn `c.A.Name` xác định rõ thành phần mong muốn nên hợp lệ.

Field hoặc method ở mức nông hơn có thể che tên ở mức sâu hơn. Vì vậy việc phân giải theo độ sâu selector và quy tắc method set, thay vì theo một hệ thống phân cấp kế thừa chung. Đường dẫn tường minh còn cho biết thành phần nào sở hữu trạng thái, đôi khi hữu ích ngay cả khi selector ngắn hơn hợp lệ.

## Promotion có thể trở thành cam kết interface

```go
type Logger struct{}
func (Logger) Log(message string) { fmt.Println(message) }

type Service struct { Logger }
type Logging interface { Log(string) }
var _ Logging = Service{}
```

Đây là ví dụ riêng với ví dụ interface `Logger` trước đó. `Service` thỏa `Logging` nhờ method `Log` được promote. Caller nhận `Logging` vì thế có thể nhận một `Service` và gọi method mà không biết field nhúng.

Với pointer receiver, cần xét cả kiểu ngoài và field được nhúng:

| Field nhúng | Method khai báo trên `T` | Method khai báo trên `*T` |
| --- | --- | --- |
| `T` | Promote vào `Outer` và `*Outer` | Promote vào `*Outer` |
| `*T` | Promote vào `Outer` và `*Outer` | Promote vào `Outer` và `*Outer` |

Bảng giả định tên method không mơ hồ và không bị che. Đây là mô tả method set, không bảo đảm mọi lời gọi đều có dữ liệu receiver dùng được. Nhúng `*T` cho phép nhiều struct ngoài chia sẻ cùng một đối tượng, nhưng zero value của struct ngoài chứa pointer nil. Method được promote cần field của đối tượng ấy có thể panic. Cần xác định zero value dùng được hay phải khởi tạo thành phần nhúng trước.

Promotion còn có chi phí API: method mới được export từ kiểu nhúng có thể hiện ra qua kiểu ngoài. Chọn embedding có chủ đích cần xét quan hệ ấy, thay vì chỉ xem đây là cách giảm vài dòng forwarding.

## Đừng để promotion làm lộ phần cần được giữ kín

Một mutex thường bảo vệ dữ liệu bên trong struct. Nếu nhúng `sync.Mutex`, các method `Lock` và `Unlock` được promote thành method của kiểu ngoài:

```go
type InMem struct {
    sync.Mutex
    m map[string]int
}

func (i *InMem) Get(key string) (int, bool) {
    i.Lock()
    defer i.Unlock()
    value, ok := i.m[key]
    return value, ok
}
```

`m` không được export, nhưng embedded field có tên `Mutex` được export, và client của package vẫn gọi được `store.Lock()` cùng `store.Unlock()` qua promotion. Client có thể giữ lock lâu hơn dự kiến. Chẳng hạn, nếu nó gọi `store.Lock()` rồi gọi `store.Get()`, `Get` sẽ cố khóa lại cùng một `sync.Mutex`; mutex không reentrant nên lời gọi bị chặn. API cũng đã trao cho caller quyền can thiệp vào cơ chế đồng bộ mà struct cần tự kiểm soát.

Field có tên giữ mutex ở bên trong:

```go
type InMem struct {
    mu sync.Mutex
    m  map[string]int
}

func (i *InMem) Get(key string) (int, bool) {
    i.mu.Lock()
    defer i.mu.Unlock()
    value, ok := i.m[key]
    return value, ok
}
```

`mu` không được export, method không được promote ra API của `InMem`, còn `Get` vẫn bảo vệ thao tác đọc. Theo tài liệu `sync.Mutex`, không được copy mutex sau lần dùng đầu tiên; vì vậy code nên giữ và truyền `InMem` bằng pointer, đồng thời tránh sao chép giá trị đã hoạt động. Nếu mục tiêu duy nhất của embedding là viết `outer.Value` thay cho `outer.inner.Value`, field có tên thường diễn tả ownership rõ hơn mà không mở rộng selector bên ngoài.

Embedding vẫn hợp lý khi phần được lắp ghép phải trở thành hợp đồng công khai. Logger dưới đây chủ ý cung cấp đúng các thao tác của `io.WriteCloser`:

```go
type Logger struct {
    io.WriteCloser
}

var _ io.WriteCloser = Logger{}
```

`Write` và `Close` được promote nên `Logger` thỏa `io.WriteCloser` mà không cần hai method chỉ chuyển tiếp. Caller được phép dùng cả hai thao tác; đó là API đã chọn. Khi khởi tạo, cần gán một `WriteCloser` dùng được vào field cùng tên; zero value `Logger{}` giữ interface nil nên gọi method được promote sẽ panic. Nếu wrapper cần đổi hành vi, ví dụ thêm metrics quanh `Write`, hãy khai báo method tường minh rồi gọi dependency bên trong.

Trên struct được export, method mới của kiểu nhúng có thể làm rộng method set hoặc tạo selector mơ hồ với một nhánh embedding khác. Vì vậy kiểu public cần được rà lại khi dependency nhúng thay đổi. Đây là chi phí bảo trì đi cùng API được promote.

## Kết hợp hợp đồng hoặc chuyển tiếp hành vi

Interface có thể kết hợp interface khác mà không chứa các field thành phần ở runtime:

```go
type Reader interface { Read([]byte) (int, error) }
type Writer interface { Write([]byte) (int, error) }
type ReadWriter interface { Reader; Writer }
```

Một giá trị thỏa `ReadWriter` khi method set cung cấp cả hai thao tác. Method trùng phải có chữ ký tương thích, giống nhau; hai chữ ký `Read` khác nhau không thể trở thành overload.

Mục #10 của sách tập trung vào field nhúng trong struct. Nhúng interface để kết hợp method set là cơ chế khác; xem [bài Interface](/vi/notes/go/interfaces/) cho các hợp đồng `io.Reader`, `io.Writer` và `io.ReadWriter`.

Ngược lại, field có tên giữ dependency thật và cần chuyển tiếp tường minh:

```go
type Service struct { logger Logging }
func (s Service) Run() { s.logger.Log("start") }
```

`Service` này là đoạn riêng với bản dùng embedding và giả định có `Logging` ở trên. Nó cung cấp `Run`, nhưng không tự thỏa `Logging`. Decorator hoặc proxy có thể theo cùng cách: giữ interface, khai báo những method muốn đưa ra ngoài, thêm logging hoặc metrics rồi chuyển tiếp đến giá trị được bọc. Retry cần thêm quy tắc an toàn theo thao tác cụ thể; bọc một dependency không tự làm retry an toàn.

## Chọn quan hệ trước khi chọn cú pháp

**1.** Khi module dùng Go language version 1.27 trở lên, vì sao `Employee{Name: "An"}` hợp lệ dù `Name` vẫn được khai báo trong `Persona`? Cú pháp nào cần dùng ở phiên bản cũ hơn?

**2.** Service cần logger nhưng không nên cung cấp ghi log như thao tác công khai. Dạng field nào diễn đạt thiết kế đó, và service có tự thỏa interface logger không?

**3.** Nếu `Log` đổi sang receiver `*Logger` còn `Service` nhúng value `Logger`, `Service{}` còn thỏa `Logging` không? `*Service` thì sao?

**4.** Một client gọi `store.Lock()` rồi gọi `store.Get("x")` trên kiểu `InMem` nhúng `sync.Mutex`. Điều gì xảy ra, và nên đổi field ra sao?

**Giải thích:**

1. Go language version 1.27 cho phép key là selector hợp lệ của kiểu, bao gồm field được promote qua embedded field không phải pointer. Vì thế `Employee{Name: "An"}` khởi tạo `Persona.Name`. Trước Go 1.27, phải viết `Employee{Persona: Persona{Name: "An"}}`. Field được khai báo thật vẫn là `Persona`.
2. Dùng field có tên như `logger Logging` và gọi tường minh. Service cần method `Log` riêng để thỏa `Logging`; field ấy không tự promote method.
3. Value `Service` không còn method đó trong method set. `*Service` có, nếu không mơ hồ hay bị che. Biến `Service` addressable vẫn có thể gọi pointer method bằng cú pháp rút gọn; việc thỏa interface vẫn theo method set của kiểu.
4. `Get` cố khóa cùng mutex lần nữa và bị chặn, vì `sync.Mutex` không reentrant. Dùng field riêng `mu sync.Mutex`, không embedding; usecase giữ quyền kiểm soát khóa bên trong các method của nó.

## Tài liệu đối chiếu

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 2, mục #10, PDF tr.56–59 (trang in 36–39), Figures 2.8–2.9 — promotion, lộ `Lock`/`Unlock` khi nhúng mutex, forwarding `io.WriteCloser`, và receiver của method được promote.
- [Go 1.27 specification: struct types](https://go.dev/ref/spec#Struct_types), [selectors](https://go.dev/ref/spec#Selectors), [method sets](https://go.dev/ref/spec#Method_sets), [composite literals](https://go.dev/ref/spec#Composite_literals) và [embedded interfaces](https://go.dev/ref/spec#Embedded_interfaces); [Go 1.27 release notes](https://go.dev/doc/go1.27) — keyed literal được dùng selector field promote từ Go 1.27; đối chiếu ngày 28/11/2026.
- [Effective Go: embedding](https://go.dev/doc/effective_go#embedding) — ví dụ chuyển tiếp method và khác biệt giữa embedding với subclassing.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) và [Handle Errors](https://go.dev/wiki/CodeReviewComments#handle-errors) — truyền `context.Context` tường minh và xử lý error trả về.
- [Go toolchains](https://go.dev/doc/toolchain) — dòng `go` trong module xác định language version mà compiler áp dụng.
- [sync.Mutex documentation](https://pkg.go.dev/sync#Mutex) — `Lock` chờ khi mutex đang được giữ; giá trị mutex không được copy sau lần dùng đầu tiên, đối chiếu với Go 1.27.4 ngày 28/11/2026.

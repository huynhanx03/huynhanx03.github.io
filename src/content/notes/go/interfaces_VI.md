---
title: "Interface: hợp đồng hành vi, kiểu động và nil"
category: "Go"
tags: ["golang", "interfaces", "abstraction", "fundamentals"]
description: "Interface mô tả hành vi mà caller cần. Một kiểu thỏa interface khi method set của nó đáp ứng hợp đồng, giúp caller dùng nhiều implementation mà không phụ thuộc vào cấu trúc dữ liệu cụ thể."
updated: 2026-11-28
translationKey: "go/interfaces"
---

Một hàm tạo lời chào cần tên của một người. Hàm không cần biết tên đó đến từ map, database hay service khác. Interface cho phép caller nêu hành vi cần dùng, để các implementation cung cấp hành vi ấy bằng những cấu trúc dữ liệu khác nhau.

Hai câu hỏi chính là điều gì khiến một kiểu thỏa hợp đồng và giá trị interface giữ gì sau phép gán. Câu hỏi thứ hai giải thích cách chọn method, sao chép, assertion và trường hợp pointer nil nằm trong interface không nil. Nếu chưa quen method set, hãy đọc [bài method](/vi/notes/go/methods/) trước. Các đoạn code độc lập để học từng ý: khai báo và hàm đặt ở cấp package, còn câu lệnh chạy thử đặt trong `main`, trừ đoạn nào ghi rõ là hàm kiểm thử. Ví dụ `TestCopySourceToDest` cần nằm trong file `_test.go`. Import các package được liệt kê ở từng đoạn. Ví dụ có `any` cần Go 1.18 trở lên; comment ghi kết quả dự kiến.

## Mô tả hành vi caller cần

Các ví dụ usecase bên dưới dùng thêm những package chuẩn context và errors.

Bắt đầu với một hành vi nhỏ mà nhiều kiểu có thể cung cấp:

```go
type Speaker interface { Speak() string }

type Dog struct{}
func (Dog) Speak() string { return "Woof" }

type Human struct { Name string }
func (h Human) Speak() string { return "Hello, " + h.Name }

func greet(s Speaker) { fmt.Println(s.Speak()) }
var _ Speaker = (*Human)(nil)
```

`Speaker` yêu cầu method tên `Speak`, không nhận tham số và trả `string`. Cả hai kiểu đều cung cấp đúng chữ ký này. `greet(Dog{})` in `Woof`; `greet(Human{Name: "An"})` in `Hello, An`. Bên trong `greet`, kiểu tĩnh của `s` là `Speaker`, nên code gọi method đã cam kết mà không cần xem field của chó hay người.

Go không có khai báo `implements`. Compiler kiểm tra tên và chữ ký method theo quy tắc kiểu. Method `Speak() error` không thỏa `Speak() string` dù tên giống nhau. Đây là implicit structural satisfaction được kiểm tra tĩnh, thay vì duck typing tùy ý lúc chạy. Defined type nền số nguyên hay map cũng có thể có method; cơ chế này không giới hạn ở struct.

Dòng `var _` kiểm tra việc thỏa interface khi biên dịch mà không cấp một `Human`. Vì `Speak` dùng value receiver, cả `Human` lẫn `*Human` đều có method cần thiết. Nếu receiver là `*Human`, chỉ kiểu pointer thỏa `Speaker`; cú pháp gọi rút gọn trên biến addressable không thêm method vào method set của `Human`.

## Giá trị interface có kiểu động và giá trị động

Biến khai báo là `Speaker` vẫn giữ kiểu tĩnh ấy. Lúc chạy, một giá trị interface không nil còn có kiểu động và giá trị thuộc kiểu đó. Gọi `s.Speak()` chọn implementation của kiểu động.

Phép gán vẫn sao chép giá trị:

```go
h := Human{Name: "An"}
var s Speaker = h
h.Name = "Mai"
fmt.Println(s.Speak()) // Hello, An

s = &h
h.Name = "Lan"
fmt.Println(s.Speak()) // Hello, Lan
```

Lần gán đầu lưu một giá trị `Human` được sao chép từ `h`. Cập nhật `h.Name` không cập nhật bản sao đó. Lần thứ hai lưu bản sao pointer `*Human`, nên cả hai đường truy cập đi đến cùng `h`. Khi gọi `Speak` qua pointer này, Go sao chép giá trị `Human` hiện tại để làm receiver cho lời gọi. Interface không mặc nhiên trỏ ngược về biến struct ban đầu; giá trị được gán quyết định phần nào dùng chung.

## Pointer nil vẫn mang theo một kiểu

```go
type User struct { Name string }
var p *User
var value any = p
fmt.Println(p == nil)     // true
fmt.Println(value == nil) // false
```

Interface nil không có kiểu động và không có giá trị động. Ở đây `value` có kiểu động `*User` cùng giá trị pointer nil. Vì vậy nó khác interface nil. Gọi đây là **typed nil** mô tả cặp thông tin ấy; hai kết quả so sánh không mâu thuẫn vì chúng so hai giá trị khác nhau, có kiểu tĩnh khác nhau.

Điều này có ý nghĩa khi hàm trả một interface như `error`. Trả `*MyError` nil qua kết quả `error` lưu cả kiểu lẫn pointer nil. Caller vì thế thấy `err != nil`. Hàm thành công nên trả `nil` tường minh. [Bài xử lý lỗi](/vi/notes/go/errors/) giải thích hệ quả đối với việc quyết định có thất bại hay không.

Method có nil pointer receiver có thể hợp lệ nếu phần cài đặt kiểm tra nil trước khi dereference. Interface không thêm việc kiểm tra đó. Truy cập field qua pointer nil vẫn panic; gọi method value receiver qua pointer nil cũng không tạo được giá trị receiver cụ thể cần thiết.

## any chứa được nhiều kiểu nhưng không cam kết hành vi

any không xóa kiểu động: ta vẫn có thể lấy lại kiểu bằng assertion hoặc type switch. Điều nó không làm là giới hạn kiểu nào được truyền vào hay cam kết một method mà caller có thể gọi. Dùng any hợp lý ở ranh giới thật sự nhận dữ liệu nhiều kiểu, như formatter hoặc decoder tổng quát. Nếu usecase luôn cần một hành vi, interface chỉ gồm method ấy diễn đạt và kiểm tra yêu cầu sớm hơn. Nếu thuật toán dùng cùng một thao tác trên nhiều kiểu đã biết lúc biên dịch, hãy cân nhắc type parameter; [tài liệu Generics của Go](https://go.dev/doc/tutorial/generics) giải thích khác biệt giữa tái sử dụng theo kiểu và chứa giá trị khác kiểu lúc chạy.

`any` là alias của `interface{}`, có từ Go 1.18. Nó không đặt yêu cầu method, nên nhiều giá trị không liên quan có thể được gán vào. Kiểm tra kiểu tĩnh vẫn áp dụng: muốn thao tác đặc thù với chuỗi, trước hết phải xác định giá trị bên trong đúng kiểu.

```go
var value any = "Go"
text, ok := value.(string)
fmt.Println(text, ok) // Go true

switch v := value.(type) {
case string:
    fmt.Println(len(v))
case int:
    fmt.Println(v + 1)
default:
    fmt.Println("unsupported")
}
```

Assertion hai kết quả trả chuỗi bên trong và true ở đây. Khi không khớp, nó trả zero value của kiểu được assertion cùng false. Assertion một kết quả, `text := value.(string)`, sẽ panic nếu không khớp. Type switch chọn nhánh bằng kiểu động; trong case chỉ có kiểu cụ thể `string`, `v` mang kiểu `string`, nên `len(v)` hợp lệ và in 2.

So sánh interface có ranh giới liên quan. So `any([]int{1})` với `any([]int{1})` sẽ panic: cả hai chứa cùng kiểu động slice, vốn không comparable. Gán được vào interface không làm giá trị cụ thể có thêm phép so sánh bằng nhau.

Interface chứa type terms như `interface{ ~int }` phục vụ mục đích khác. Chúng ràng buộc type parameter trong generics và không được dùng làm kiểu giá trị runtime thông thường. `any` và những interface chỉ có method trong bài này dùng được làm kiểu runtime.

### Khi đầu vào thật sự khác kiểu lúc chạy

Một API tổng quát đôi khi cần nhận các kiểu không liên quan: `json.Marshal(v any)` chọn cách mã hóa theo kiểu động của giá trị, còn `(*sql.DB).QueryContext(ctx, query, args ...any)` nhận danh sách tham số truy vấn có thể gồm nhiều kiểu. `database/sql` vẫn kiểm tra và chuyển các giá trị theo hợp đồng của driver; `any` không có nghĩa mọi giá trị đều hợp lệ với mọi driver. Trong hai API này, sự đa dạng kiểu là một phần thật của công việc.

Khác với vậy, `Store.Set(id string, value any)` có thể che mất quan hệ mà caller cần biết: mỗi ID mong đợi `Customer`, `Contract` hay kiểu nào khác? Chữ ký không làm mất kiểu động khỏi giá trị, nhưng nó không ghi các lựa chọn ấy trong hợp đồng tĩnh; caller phải biết quy ước bên ngoài rồi assertion hoặc type switch. Hãy cân nhắc method có kiểu cụ thể hoặc một mô hình dữ liệu có tên nếu các loại giá trị đã biết từ trước.

## Ba lý do interface thật sự giúp caller

Chương 2 #5 của *100 Go Mistakes* gom các trường hợp đáng cân nhắc thành ba mục đích: gom hành vi chung, tách caller khỏi một implementation, và chỉ cấp một capability hẹp hơn. Đây là cách nhận ra abstraction có ích, không phải danh sách buộc mỗi kiểu phải có interface. Một interface tốt làm rõ điều caller cần làm; tên interface hoặc khả năng mock tự chúng chưa đủ lý do.

### Gom hành vi chung

Nếu nhiều kiểu cung cấp cùng một hành vi mà thuật toán không cần biết chúng lưu dữ liệu ra sao, interface có thể đặt hợp đồng ở giữa. `sort.Interface` mô tả collection đánh chỉ mục bằng `Len`, `Less` và `Swap`; thuật toán sắp xếp có thể thao tác trên nhiều collection mà không biết cấu trúc cụ thể. Contract này có giá trị vì các method phục vụ chung một hành vi, không phải vì interface có đúng ba method. Với Go 1.21 trở lên, code chỉ sắp xếp slice có thể dùng `slices.Sort` hoặc `slices.SortFunc` để diễn đạt trực tiếp hơn; ví dụ `sort.Interface` chủ yếu minh họa cách một hành vi chung tạo điểm tái sử dụng.

### Tách caller khỏi implementation

Một service có thể phụ thuộc vào hành vi lưu khách hàng thay vì kiểu MySQL cụ thể. Khi hợp đồng nhỏ được đặt gần consumer, service có thể kiểm tra bằng implementation trong bộ nhớ, còn integration test vẫn kiểm tra adapter và database thật. Interface không thay thế integration test, và không có ích nếu nó chỉ đổi tên một implementation duy nhất mà không tạo ranh giới caller cần. Xem [bài interface phía consumer và lắp dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) để theo dõi ranh giới đó từ usecase đến adapter.

### Chỉ cấp capability caller được phép dùng

Một hàm chỉ cần đọc ngưỡng cấu hình có thể nhận một interface chỉ có `Get() int`, dù implementation đầy đủ còn có `Set(int)`. Qua giá trị interface ấy, hàm không gọi được `Set`; compiler giúp giới hạn những thao tác mà code này có thể thực hiện. Đây là giới hạn quyền qua API, không phải ranh giới bảo mật hay cam kết dữ liệu bất biến: code khác vẫn có thể giữ concrete value và sửa nó. Hãy dùng cách này khi capability đọc-only có ý nghĩa với hợp đồng của caller.

### Giữ method set nhỏ, rồi ghép khi cần

`io.Reader` chỉ yêu cầu `Read([]byte) (int, error)`, còn `io.Writer` chỉ yêu cầu `Write([]byte) (int, error)`. Hình 2.3 trong sách cho thấy reader lấy dữ liệu từ nguồn vào byte slice, rồi writer đưa slice ấy tới đích. Vì caller có thể cần một hoặc cả hai hành vi, Go ghép hai interface nhỏ thành `io.ReadWriter`; không cần làm mọi reader biết cách ghi.

```go
import (
    "bytes"
    "io"
    "strings"
    "testing"
)

func copySourceToDest(source io.Reader, dest io.Writer) error {
    _, err := io.Copy(dest, source)
    return err
}

func TestCopySourceToDest(t *testing.T) {
    const input = "foo"
    source := strings.NewReader(input)
    dest := new(bytes.Buffer)

    if err := copySourceToDest(source, dest); err != nil {
        t.Fatal(err)
    }
    if got := dest.String(); got != input {
        t.Fatalf("got %q, want %q", got, input)
    }
}
```

Test dùng `strings.Reader` làm nguồn và `bytes.Buffer` làm đích; không cần tạo file để xác nhận hành vi sao chép. Bài học là cùng một caller có thể nhận nhiều implementation tuân thủ hợp đồng, còn unit test vẫn kiểm tra kết quả quan sát được. Không cần tạo interface riêng cho từng kiểu chỉ để thay bằng fake: method set phải diễn đạt một nhu cầu hoặc ranh giới thật. Nếu caller chỉ cần đọc, đừng truyền `io.ReadWriter`; nếu nó cần đọc và ghi, ghép hai contract là đủ.

## Đặt hợp đồng gần phía sử dụng

Consumer thường có thể định nghĩa interface nhỏ trong package của mình vì biết chính xác mình cần gì. Concrete type của producer thỏa interface ngầm, nên package cung cấp database không cần import interface riêng của usecase. Interface chuẩn như io.Reader và io.Writer là hợp đồng dùng chung ổn định; interface đặt ở producer cũng phù hợp khi đó thật sự là abstraction mà nhiều caller chia sẻ. Nên tránh để producer định nghĩa interface lớn chỉ vì nó có struct với nhiều method, rồi buộc từng caller phụ thuộc vào những method họ không dùng.

Tương tự, hàm khởi tạo thường có thể trả concrete type để caller còn dùng được khả năng đặc thù. Trả về interface hợp lý khi abstraction đó chính là API ổn định được chủ ý cung cấp, như error hoặc reader. Interface không tự làm API linh hoạt hơn: nếu không có caller, implementation thay thế hoặc ranh giới hành vi thực tế, nó chỉ thêm một kiểu cần hiểu.

Có ngoại lệ có chủ đích: nếu concrete implementation chỉ tồn tại để cung cấp abstraction và caller không nên truy cập method nào khác, trả interface có thể là API phù hợp. Một số hàm tạo trong thư viện chuẩn trả về hợp đồng như hash.Hash32 vì caller cần dùng cùng một bộ method với các thuật toán khác nhau.

Tình huống tạo lời chào trở nên thực tế hơn khi thao tác đọc dữ liệu có thể thất bại. Đây là ví dụ riêng, không ghép với `Speaker` và hàm `greet` trước đó:

```go
type NameReader interface {
    Name(id int) (string, error)
}

func greet(reader NameReader, id int) (string, error) {
    name, err := reader.Name(id)
    if err != nil {
        return "", fmt.Errorf("greet user %d: %w", id, err)
    }
    return "Hello, " + name, nil
}

type Names map[int]string

func (n Names) Name(id int) (string, error) {
    name, ok := n[id]
    if !ok {
        return "", fmt.Errorf("user %d not found", id)
    }
    return name, nil
}

message, err := greet(Names{7: "An"}, 7)
fmt.Println(message, err) // Hello, An <nil>
```

`greet` phụ thuộc một thao tác. `Names` cung cấp thao tác ấy bằng method trên defined type nền map, cho thấy implementation không cần là struct. Với key 7, lookup thành công, `Name` trả `"An", nil`, rồi `greet` tạo thông báo. Với key thiếu, nó trả error và caller nhận ngữ cảnh bổ sung thay vì lời chào.

Implementation dùng database có thể đáp ứng cùng chữ ký. Consumer thường có thể định nghĩa interface nhỏ này trong package của mình vì biết chính xác mình cần gì. Interface chuẩn như `io.Reader`, `io.Writer` cũng thể hiện nguyên tắc hợp đồng hành vi hẹp hữu ích ấy. Constructor có thể trả concrete type đến khi thật sự cần abstraction; tạo interface cho mọi struct thêm tên nhưng chưa chắc thêm khả năng thay thế có ích.

Hợp đồng chữ ký này chưa nói về thao tác có nguyên tử không, ghi map đồng thời ra sao hay hỗ trợ timeout. Các điều kiện đó cần được ghi trong hợp đồng hành vi; thêm context.Context cho phép caller yêu cầu hủy nhưng không tự làm implementation hủy đúng. Thay dependency trong kiểm thử hoặc bằng implementation khác chỉ có ích nếu implementation thay thế cũng tuân thủ các bảo đảm ấy.

### Usecase chỉ cần một hành vi giữ hàng

Một usecase đặt interface nhỏ ở phía caller vì caller biết nó cần đúng thao tác nào:

~~~~go
type StockReserver interface {
    // Hold phải giữ đủ số lượng như một thao tác.
    // Nếu trả ErrInsufficientStock, lượng hàng phải được giữ nguyên.
    Hold(context.Context, string, int) error
}

type ReserveStockUseCase struct {
    stock StockReserver
}

var (
    ErrInvalidReservation = errors.New("SKU and positive quantity are required")
    ErrInsufficientStock = errors.New("insufficient stock")
)

func (u *ReserveStockUseCase) Execute(
    ctx context.Context,
    sku string,
    quantity int,
) error {
    if sku == "" || quantity <= 0 {
        return ErrInvalidReservation
    }
    if err := u.stock.Hold(ctx, sku, quantity); err != nil {
        return fmt.Errorf("reserve %q: %w", sku, err)
    }
    return nil
}

type MemoryInventory map[string]int

var _ StockReserver = MemoryInventory(nil)

func (m MemoryInventory) Hold(
    _ context.Context,
    sku string,
    quantity int,
) error {
    if m[sku] < quantity {
        return ErrInsufficientStock
    }
    m[sku] -= quantity
    return nil
}

inventory := MemoryInventory{"book": 5}
useCase := ReserveStockUseCase{stock: inventory}
err := useCase.Execute(context.Background(), "book", 2)
fmt.Println(err, inventory["book"]) // <nil> 3

err = useCase.Execute(context.Background(), "book", 4)
fmt.Println(errors.Is(err, ErrInsufficientStock), inventory["book"]) // true 3
~~~~

Ở lần gọi đầu, kho có 5 cuốn. Yêu cầu 2 hợp lệ nên Hold giảm số lượng xuống 3 và usecase trả nil. Lần gọi sau yêu cầu 4 trong khi chỉ còn 3. Implementation kiểm tra trước khi trừ, nên trả ErrInsufficientStock và giữ nguyên 3 cuốn. Usecase bọc lỗi bằng %w nên caller vẫn nhận ra nguyên nhân bằng errors.Is.

MemoryInventory là implementation tối giản cho một luồng gọi; map này không tự an toàn nếu nhiều goroutine cùng giữ hàng. Implementation thật phải thực hiện kiểm tra và cập nhật nguyên tử ở ranh giới phù hợp, chẳng hạn trong transaction database. Interface kiểm tra chữ ký Hold, không chứng minh tính nguyên tử, quy tắc hủy hay idempotency. Nếu concrete client bổ sung method Restock, StockReserver và usecase không cần đổi. Nếu thêm Restock vào chính interface, mọi implementation muốn thỏa interface đó phải cung cấp method mới. MemoryInventory dùng receiver value nhưng vẫn sửa map dùng chung; đây là ngữ nghĩa map đã học ở [bài Maps](/vi/notes/go/maps/).

## Biểu diễn runtime là chi tiết giúp giải thích

Đối chiếu source runtime và ABI Go ngày 2026-11-28; đây là ảnh chụp implementation tại thời điểm tra cứu.

Source ABI Go hiện công bố biểu diễn interface có method (`NonEmptyInterface`) và empty interface (`EmptyInterface`) bằng hai trường. Runtime dùng các dạng tương ứng `iface` và `eface`:

```text
non-empty interface: [itab reference | data]
empty interface:     [type reference | data]
itab: concrete type + interface type + method dispatch information
```

Word liên quan đến kiểu giải thích cách runtime chọn method dù caller chỉ thấy interface. Nó cũng giúp hình dung typed nil: thông tin kiểu còn đó trong khi giá trị pointer nil.

Sơ đồ này khớp với source ABI và runtime được đối chiếu ngày 2026-11-28, nhưng không phải bảo đảm của spec để thao tác bằng `unsafe`; runtime có thể thay đổi. Một data word cũng không có nghĩa mỗi phép gán đều gây một heap allocation riêng. Biểu diễn và boxing phụ thuộc kiểu và compiler. Dùng mô hình ngôn ngữ để suy luận hành vi, còn khi phân tích hiệu năng cần bằng chứng đo đạc.

## Xác định caller cần thông tin gì

**1.** Cho `var e *MyError = nil`, với `*MyError` thỏa `error`. `var err error = e` lưu gì, và `err == nil` có đúng không?

**2.** Một hàm chỉ gọi `Read([]byte) (int, error)`. Tham số `any` hay interface reader nhỏ diễn đạt yêu cầu tốt hơn?

**3.** Ví dụ sao chép `Human` thay đổi thế nào nếu chuyển `Speak` sang pointer receiver?

**4.** MemoryInventory bổ sung method Restock. Usecase và StockReserver có cần sửa không? Điều gì đổi nếu method ấy được thêm vào interface?

**Giải thích:**

1. Nó lưu kiểu động `*MyError` và giá trị pointer nil. Interface không nil. Trả literal `nil` để báo thao tác thành công.
2. Interface reader nêu thao tác cần thiết và cho compiler kiểm tra implementation. `any` phù hợp khi xử lý dữ liệu khác kiểu và chủ động kiểm tra kiểu, thay vì lúc hàm đã biết mình cần method nào.
3. `var s Speaker = h` không còn biên dịch vì method set của `Human` thiếu method ấy. `s = &h` vẫn hợp lệ và chia sẻ đối tượng gốc.

4. Không. Thêm method vào một concrete type không đổi interface method-only do caller định nghĩa; MemoryInventory vẫn thỏa StockReserver. Nếu thêm method vào StockReserver, method set mới rộng hơn nên mọi implementation phải cài đặt method đó trước khi được gán vào interface.

## Tài liệu đối chiếu

- [Go specification: interface types](https://go.dev/ref/spec#Interface_types), [method sets](https://go.dev/ref/spec#Method_sets), [type assertions](https://go.dev/ref/spec#Type_assertions) và [comparison operators](https://go.dev/ref/spec#Comparison_operators).
- [Go package `io`: Reader, Writer and ReadWriter](https://pkg.go.dev/io) and [package `sort`: Interface](https://pkg.go.dev/sort#Interface) — các hợp đồng thư viện chuẩn được nhắc đến ở trên. Với code chỉ sắp xếp slice, xem [`slices.Sort`](https://pkg.go.dev/slices#Sort) và [`slices.SortFunc`](https://pkg.go.dev/slices#SortFunc).
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 2, #5 “Interface pollution,” PDF tr.38–43 — hành vi chung, tách implementation, giới hạn capability, method set của Reader/Writer và kiểm thử trong bộ nhớ.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 2, #8 “any says nothing,” PDF tr.48–50 — kiểu động vẫn hiện diện, nhưng chữ ký `any` không cho caller biết tập kiểu mong đợi; sách đối chiếu API kho mơ hồ với các ranh giới thật sự cần giá trị khác kiểu.
- [Package `encoding/json`: `Marshal`](https://pkg.go.dev/encoding/json#Marshal) and [package `database/sql`: `DB.QueryContext`](https://pkg.go.dev/database/sql#DB.QueryContext) — examples of standard-library APIs that intentionally accept arbitrary values or heterogeneous query arguments; checked 2026-11-08.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) — vị trí interface và concrete return.
- [Effective Go](https://go.dev/doc/effective_go) — interface và method.
- [Go runtime ABI: iface.go](https://go.dev/src/internal/abi/iface.go) — định nghĩa `EmptyInterface`, `NonEmptyInterface` và `ITab`; đối chiếu ngày 2026-11-28. [Runtime runtime2.go](https://go.dev/src/runtime/runtime2.go) cho thấy các dạng `iface`, `eface` tương ứng.

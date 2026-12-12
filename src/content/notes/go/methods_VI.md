---
title: "Method và receiver: bản sao, pointer và method set"
category: "Go"
tags: ["golang", "methods", "receivers", "fundamentals"]
description: "Method là hàm gắn với một receiver. Hiểu receiver giúp bạn xác định method có sửa trạng thái gốc không, method value giữ gì và một kiểu có thỏa interface không."
updated: 2026-11-28
translationKey: "go/methods"
---

Một hình chữ nhật có thể trả diện tích và thay đổi kích thước. Cả hai hành vi đều gắn tự nhiên với hình chữ nhật, nhưng cần dữ liệu theo cách khác nhau: tính diện tích có thể dùng bản sao, còn co giãn hình đang có phải truy cập được các field gốc.

**Method** là hàm được khai báo với receiver, tức giá trị viết trước tên method. Chọn receiver quyết định thứ gì được sao chép vào lời gọi. Lựa chọn ấy còn ảnh hưởng interface và callback, nên cần hiểu nhiều hơn việc nhớ `T` hay `*T`. Bài này giả định bạn đã biết [sao chép struct](/vi/notes/go/structs/) và pointer. Các đoạn code độc lập trừ khi nói rõ dùng lại kiểu trước đó. Đặt khai báo method ở cấp package, câu lệnh trong `main`, import `fmt`, `time`, `context` hoặc `errors` tại nơi sử dụng. Comment mô tả kết quả dự kiến.

## Theo receiver vào lời gọi

```go
type Rectangle struct { Width, Height float64 }

func (r Rectangle) Area() float64 {
    return r.Width * r.Height
}
func (r *Rectangle) Scale(factor float64) {
    r.Width *= factor
    r.Height *= factor
}
```

`Area` nhận một giá trị `Rectangle`. Khi gọi, receiver được sao chép, giống như truyền tham số struct. Nếu `Area` gán lại `r.Width`, nó chỉ sửa bản sao cục bộ. Hình chữ nhật của caller vẫn giữ chiều rộng cũ.

`Scale` nhận một giá trị `*Rectangle`: pointer được sao chép, nhưng hình chữ nhật mà pointer trỏ tới vẫn dùng chung. Truy cập `r.Width` qua pointer sửa field gốc. Trong ví dụ này, pointer nil sẽ gây panic khi method truy cập field; dùng pointer receiver không tự làm nil trở thành đầu vào được hỗ trợ.

Value receiver không hứa dữ liệu hoàn toàn bất biến. Nếu struct chứa slice, map hoặc pointer, sao chép struct có thể vẫn để dữ liệu bên dưới dùng chung, và method vẫn sửa được dữ liệu đó. Tương tự, pointer receiver cho phép truy cập đối tượng nhưng không cung cấp đồng bộ. Đọc và ghi đồng thời vẫn cần cách phân quyền sở hữu hoặc khóa phù hợp.

Một lời gọi trên pointer nil không nhất thiết phải panic ngay khi bắt đầu method. Nếu method kiểm tra nil trước khi đọc field, nó có thể xử lý giá trị ấy một cách có chủ đích:

~~~~go
type Profile struct { Name string }

func (p *Profile) DisplayName() string {
    if p == nil {
        return "khách chưa có hồ sơ"
    }
    return p.Name
}

var profile *Profile
fmt.Println(profile.DisplayName()) // khách chưa có hồ sơ
~~~~

Panic xảy ra khi code dùng pointer nil để truy cập dữ liệu, như đọc `p.Name` mà không kiểm tra trước. Đây là hành vi do method chọn, không phải thuộc tính tự động của pointer receiver. Nhưng nếu đưa `profile` vào một interface, interface vẫn khác nil vì nó đang giữ kiểu động `*Profile`; cách method xử lý nil không làm interface đó thành nil. Bài [Interfaces](/vi/notes/go/interfaces/) giải thích kiểu nil này, còn [Errors](/vi/notes/go/errors/) chỉ ra lỗi thường gặp khi trả nó dưới dạng `error`.

## Vì sao value gọi được Scale nhưng không gán được vào interface?

Dùng lại các method của `Rectangle` ở trên:

```go
r := Rectangle{Width: 3, Height: 4}
r.Scale(2)
fmt.Println(r.Area()) // 48

type Scaler interface { Scale(float64) }
var _ Scaler = (*Rectangle)(nil)
// var _ Scaler = Rectangle{} // Would not compile.
```

`r` là biến addressable: Go có thể lấy địa chỉ của nó. Vì vậy lời gọi `r.Scale(2)` có thể dùng dạng rút gọn của `(&r).Scale(2)`. Chiều rộng thành 6, chiều cao thành 8 và tích của chúng là 48.

Việc thỏa interface xét **method set của kiểu**, thay vì áp dụng cú pháp rút gọn ấy cho một biến cụ thể. Method set của `Rectangle` có `Area`; method set của `*Rectangle` có cả `Area` và `Scale`. Chỉ `*Rectangle` thỏa `Scaler`. Khai báo với blank identifier kiểm tra điều này lúc biên dịch; nó không gọi `Scale` trên pointer nil.

Map element cho thấy vì sao addressability có ý nghĩa:

```go
rectangles := map[string]Rectangle{"card": {Width: 3, Height: 4}}
// rectangles["card"].Scale(2) // Would not compile.
r := rectangles["card"]
r.Scale(2)
rectangles["card"] = r
fmt.Println(rectangles["card"].Area()) // 48
```

Map element không addressable, nên Go không thể cung cấp `&rectangles["card"]`. Lấy value ra tạo một biến có thể lấy địa chỉ; sau khi scale bản sao ấy, gán lại mới cập nhật map. Map chứa `*Rectangle` là lựa chọn khác, nhưng các entry khi đó có thể chia sẻ đối tượng và có thể nil. Chọn cách ấy khi ngữ nghĩa phù hợp với ứng dụng.

## Lưu method cũng là lưu receiver

Một callback có thể được dùng lâu sau dòng tạo ra nó. Phân biệt method expression với method value cho biết callback sẽ dùng dữ liệu nào.

```go
r := Rectangle{Width: 3, Height: 4}
areaOf := Rectangle.Area
fmt.Println(areaOf(r)) // 12

savedArea := r.Area
savedScale := r.Scale
r.Width = 10
fmt.Println(savedArea()) // 12
savedScale(2)
fmt.Println(r.Width) // 20
```

`Rectangle.Area` là **method expression**, có kiểu `func(Rectangle) float64`. Receiver trở thành tham số đầu tiên được truyền tường minh. Vì thế `areaOf(r)` tính diện tích của receiver mà caller cung cấp ở lần gọi ấy.

`r.Area` là **method value**. Receiver được đánh giá và giữ lại tại lúc tạo `savedArea`. Vì `Area` dùng value receiver, hình chữ nhật được giữ có chiều rộng 3 và chiều cao 4. Đổi chiều rộng bản gốc về sau không đổi bản sao đã giữ, nên callback trả 12.

Tạo `savedScale` giữ một pointer đến `r`, nhờ cú pháp rút gọn với biến addressable. Pointer đó trỏ đến cùng hình chữ nhật có chiều rộng được đổi thành 10 sau đó, nên scale sẽ nhân đôi chiều rộng hiện tại thành 20. Method value giữ receiver đã được đánh giá; nó không tìm lại một biến cùng tên mỗi lần chạy. Vì vậy giữ method value cũng có thể kéo dài thời gian dữ liệu receiver còn truy cập được.

Một bộ đếm nhỏ làm rõ ý nghĩa của snapshot:

```go
type Meter struct { Count int }

func (m Meter) Value() int { return m.Count }
func (m *Meter) Add(delta int) { m.Count += delta }

m := Meter{Count: 4}
m.Add(3)
fmt.Println(m.Value()) // 7

snapshot := m.Value
m.Add(2)
fmt.Println(snapshot(), m.Value()) // 7 9
```

Snapshot giữ giá trị 7, còn lời gọi mới sao chép giá trị hiện tại là 9. Nếu `Value` dùng receiver `*Meter`, callback được lưu cũng đọc bộ đếm đã cập nhật. Như vậy receiver thay đổi hành vi quan sát được trước khi ta xét hiệu năng.

Quy tắc lưu receiver này cũng giải thích một khác biệt dễ bỏ sót với `defer`:

~~~~go
type Connection struct { Name string }

func (c *Connection) Close() {
    fmt.Println("đóng", c.Name)
}

func closeLater() {
    current := &Connection{Name: "cũ"}
    defer current.Close()
    defer func() { current.Close() }()
    current = &Connection{Name: "mới"}
}
~~~~

Khi chạy `closeLater`, lời gọi `defer current.Close()` đánh giá method và receiver ngay tại dòng đăng ký; nó giữ pointer tới connection tên `cũ`. Closure thứ hai chỉ giữ quyền truy cập biến `current`, rồi đọc biến này khi closure chạy. Các lệnh defer chạy theo thứ tự ngược, nên kết quả là `đóng mới` rồi `đóng cũ`. Nếu muốn closure cũng dùng receiver hiện tại lúc đăng ký, truyền nó thành tham số: `defer func(c *Connection) { c.Close() }(current)`. Bài [Functions](/vi/notes/go/functions/) trình bày thêm thời điểm đánh giá đối số và thứ tự LIFO của defer.

## Gắn hành vi với kiểu do package sở hữu

Method không giới hạn ở struct. Import `time` cho khai báo ở cấp package sau:

```go
type Seconds int
func (s Seconds) Duration() time.Duration {
    return time.Duration(s) * time.Second
}
```

`Seconds` là defined type có underlying type là số nguyên. Method làm phép chuyển sang duration rõ ràng tại nơi sử dụng. Ví dụ giả định số nguyên và phép nhân nằm trong miền biểu diễn của `time.Duration`; nó chưa kiểm tra overflow.

Receiver base type phải là kiểu được định nghĩa trong cùng package và đáp ứng các hạn chế của spec; riêng base type không được tự nó là kiểu pointer hoặc interface. Nó không bắt buộc phải là struct: ta có thể định nghĩa method trên kiểu nền là số, slice, map, function hoặc channel. Có thể khai báo method có receiver `*Seconds`, nhưng không thêm method trực tiếp cho `int` hay kiểu của package khác. Go cũng không overload tên method theo danh sách tham số: hãy chọn tên khác có ý nghĩa hoặc một hợp đồng chung.

## Method được nhúng vẫn giữ receiver gốc

```go
type Base struct { ID int }
func (b Base) Identify() int { return b.ID }

type User struct {
    Base
    Name string
}
u := User{Base: Base{ID: 1}, Name: "An"}
fmt.Println(u.Identify()) // 1
```

`Identify` được promote, cho phép viết `u.Identify()` thay cho `u.Base.Identify()`. Receiver vẫn là `Base`. Method không tự truy cập được `User.Name`, và method trùng tên ở ngoài cũng không biến lời gọi bên trong `Base` thành virtual dispatch. Promotion phụ thuộc độ sâu selector và field nhúng `T` hay `*T`; [bài composition](/vi/notes/go/composition/) tiếp tục với các quy tắc ấy và hệ quả đối với API.

Field được nhúng còn quyết định kiểu nào có method được promote vào method set. Giả sử `T` có một method value receiver `Value` và một method pointer receiver `Change`:

| Kiểu nhúng trong `S` | Method set của `S` nhận `Value` | Method set của `S` nhận `Change` | Method set của `*S` nhận cả hai |
| --- | --- | --- | --- |
| `T` | Có | Không | Có |
| `*T` | Có | Có | Có |

Vì vậy, nếu API yêu cầu interface có method pointer receiver, `S` với field nhúng `T` có thể không thỏa interface trong khi `*S` thỏa. Field nhúng `*T` đưa cả hai nhóm method vào method set của `S` và `*S`. Đây là promotion của selector; nó không biến method của `T` thành method có receiver `S`. Nếu field `*T` đang nil, gọi method được promote vẫn có thể panic khi đường dẫn phải dereference pointer đó.

## Xem receiver là một phần hợp đồng dữ liệu

Pointer receiver phù hợp khi method cần sửa đối tượng đang có, giữ identity, tránh copy đối tượng đáng kể hoặc làm việc với struct chứa khóa không được copy sau khi sử dụng. Value receiver hợp với dữ liệu nhỏ được thiết kế để có hành vi như một giá trị độc lập. Cần xét field dùng chung trước khi kết luận dữ liệu thật sự độc lập.

Dùng dạng receiver nhất quán thường giúp API dễ theo dõi hơn. Trộn hai dạng là hợp lệ và có thể có chủ đích như ví dụ hình chữ nhật; đồng thời nó làm thay đổi interface mà kiểu value thỏa được. Với một kiểu map, function hoặc channel đã đặt tên, receiver value thường là lựa chọn đủ dùng vì bản thân các giá trị này đã chứa tham chiếu tới dữ liệu hoặc hành vi; receiver pointer thường không thêm ích lợi. Đây là khuyến nghị thiết kế, không phải giới hạn của ngôn ngữ: nếu `T` là kiểu đã định nghĩa, Go vẫn cho phép khai báo method với receiver `*T`, kể cả khi kiểu nền của `T` là map, function hoặc channel. Với slice, receiver value vẫn chia sẻ backing array: sửa phần tử có thể thấy từ caller, nhưng đổi độ dài hoặc thay backing array cần trả slice mới hoặc thay slice header qua pointer. Đừng chọn pointer chỉ vì giả định nó luôn nhanh hơn. Chi phí copy, escape behavior, chia sẻ dữ liệu và workload thật đều ảnh hưởng hiệu năng; hãy đo khi hiệu năng là lý do chọn.

Một quy tắc thực tế khác: struct chứa `sync.Mutex` hoặc primitive đồng bộ tương tự nên dùng pointer receiver để tránh copy khóa sau khi đã sử dụng. Khi method chỉ sửa phần tử của một slice nhỏ hoặc làm việc với giá trị bất biến như `time.Time`, value receiver có thể diễn đạt ngữ nghĩa tốt hơn. Lựa chọn cuối cùng vẫn phụ thuộc vào hợp đồng và hành vi của kiểu.

## Method cần tạo thêm một hợp đồng hữu ích

Method chỉ đáng thêm khi nó tạo ra một hành vi hoặc ranh giới có nghĩa. Go không yêu cầu bọc mỗi field bằng getter và setter. Nếu một getter chỉ trả nguyên field `Balance`, caller phải gọi thêm một method mà chưa nhận được hợp đồng mới; theo convention Go, getter thường là `Balance()` thay vì `GetBalance()`, còn setter nếu cần thường đặt tên `SetBalance(value)`. Method `Area()` của `Rectangle` ở đầu bài có giá trị vì nó diễn đạt phép tính từ hai field. Một method khác có thể che cách lưu bên trong để API không buộc caller phụ thuộc vào representation.

Accessor có thể đáng dùng khi nó thực sự thêm điều kiện hoặc hành vi: setter chuẩn hóa hay từ chối input; getter trả giá trị tính từ nhiều field; phương thức che cấu trúc lưu trữ; hoặc mọi lần đọc/ghi phải đi qua cùng một điểm đồng bộ, ghi log hay theo dõi lúc debug. Đây là những khả năng của phần cài đặt, không phải thuộc tính tự sinh: nếu field vẫn exported, caller có thể bỏ qua method; accessor không tự làm object bất biến hay thread-safe. Muốn đồng bộ, mọi đường đọc và ghi liên quan phải tuân cùng cơ chế khóa hoặc ownership.

Trong Go, bắt đầu một API bằng field exported cũng cho caller phụ thuộc trực tiếp vào cách biểu diễn; đổi field ấy thành unexported về sau là thay đổi tương thích mà caller phải xử lý. Vì vậy hãy chọn ranh giới có lý do từ đầu, nhưng đừng thêm accessor chỉ để dự phòng một tương lai chưa có nhu cầu. Theo quy ước repo này, validation và thay đổi trạng thái nghiệp vụ thuộc service/usecase, không chuyển vào method của model; xem [bài model thuần và quy tắc service](/vi/notes/go/plain-models-and-service-rules/).

## Đặt luồng nghiệp vụ trên service, giữ model là dữ liệu

Trong repo này, struct model/entity/DTO chỉ giữ field và tag; validation, chuyển trạng thái và lời gọi dependency nằm ở service hoặc usecase. Quy tắc này là quy ước kiến trúc của dự án, không phải giới hạn của Go. Một service có thể giữ repository và clock làm dependency:

~~~~go
type Subscription struct {
    CustomerID string
    PlanID     string
    StartedAt  time.Time
}

type SubscriptionStore interface {
    Save(context.Context, Subscription) error
}

type SubscriptionService struct {
    store SubscriptionStore
    now   func() time.Time
}

var ErrMissingSubscriptionData = errors.New("customer and plan are required")

func (s *SubscriptionService) Start(
    ctx context.Context,
    customerID, planID string,
) error {
    if customerID == "" || planID == "" {
        return ErrMissingSubscriptionData
    }

    subscription := Subscription{
        CustomerID: customerID,
        PlanID:     planID,
        StartedAt:  s.now(),
    }
    return s.store.Save(ctx, subscription)
}
~~~~

Giả sử service đã được tạo với store và clock khác nil, store ban đầu chưa có bản ghi, và clock trả về ngày 31 tháng 10 năm 2026 lúc 09:00 UTC. Với input `customerID="c-17"`, `planID="pro"`, method kiểm tra hai ID, đọc clock một lần, tạo một `Subscription` rồi gọi `Save`. Store nhận dữ liệu có `StartedAt` bằng thời điểm trên; nếu lưu thành công, method trả nil. Model không cần biết clock hay repository tồn tại.

Đổi input thành `planID=""`: method trả `ErrMissingSubscriptionData` trước khi đọc clock và trước khi gọi store. Vì vậy không có bản ghi mới. Method dùng receiver `*SubscriptionService` để nhất quán với service được khởi tạo một lần và có thể giữ thêm state; với đúng các field hiện tại, receiver value cũng có thể hợp lệ. Pointer receiver không tự làm method thành an toàn luồng, không tự quản lý transaction và cũng không thay thế việc kiểm tra lỗi từ store.

## Đọc receiver trước khi dự đoán kết quả

**1.** Vì sao `r.Scale(2)` biên dịch được nhưng `var s Scaler = r` thì không?

**2.** Nếu tạo `savedArea := r.Area` rồi thực hiện `r = Rectangle{Width: 10, Height: 10}`, callback đã lưu có dùng giá trị thay thế không?

**3.** Method dùng value receiver gán `r.Items[0] = "new"`, với `Items` là field slice. Bản sao receiver có bảo vệ dữ liệu của caller không?

**Giải thích:**

1. Lời gọi có thể lấy địa chỉ biến. Phép gán interface xét method set của `Rectangle`, mà method set này thiếu `Scale` có pointer receiver.
2. Không. Nó đã giữ bản sao value receiver tại lúc tạo. Method value có pointer receiver được lưu từ biến ấy sẽ giữ địa chỉ biến và nhìn thấy các field thay thế.
3. Không. Sao chép receiver sao chép phần mô tả slice nên array nền vẫn có thể dùng chung. Muốn sửa độc lập cần dữ liệu nền riêng hoặc hợp đồng API cấm thao tác sửa đó.

## Tài liệu đối chiếu

- [Go specification: method declarations](https://go.dev/ref/spec#Method_declarations), [method sets](https://go.dev/ref/spec#Method_sets), [calls](https://go.dev/ref/spec#Calls), [method expressions](https://go.dev/ref/spec#Method_expressions) và [method values](https://go.dev/ref/spec#Method_values).
- [Go specification: struct types and embedded fields](https://go.dev/ref/spec#Struct_types), [defer statements](https://go.dev/ref/spec#Defer_statements).
- [Go Code Review Comments: Receiver Type](https://go.dev/wiki/CodeReviewComments#receiver-type) — cách cân nhắc pointer và value receiver.
- [Effective Go](https://go.dev/doc/effective_go) — pointer, value và method.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 2, #4 “Overusing getters and setters,” PDF pp. 37–38 — accessor có thể thêm validation, giá trị tính toán, đồng bộ hoặc che representation; dùng khi phần hợp đồng đó có ích. Getter Go thường bỏ tiền tố `Get`.

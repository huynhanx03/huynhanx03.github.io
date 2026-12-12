---
title: "Generics trong Go: dùng type parameter đúng chỗ"
category: "Go"
tags: ["golang", "generics", "type-parameters", "constraints"]
description: "Theo một thuật toán qua nhiều kiểu để hiểu type parameter, constraint, suy luận kiểu, comparable và lúc interface rõ hơn."
updated: 2026-11-28
translationKey: "go/generics-type-parameters-and-constraints"
---

Ta có hai hàm tìm kiếm gần như giống nhau: một hàm tìm số nguyên, hàm kia tìm chuỗi. Nếu thuật toán chỉ khác kiểu phần tử, mỗi lần thêm kiểu mới ta lại sao chép rồi sửa một chỗ. Generics cho phép viết thuật toán một lần nhưng vẫn giữ kiểm tra kiểu lúc biên dịch.

Điều đó không có nghĩa mọi hàm nên nhận mọi kiểu. Type parameter chỉ cho phép những thao tác mà constraint mô tả. Ta sẽ lần theo một phép tìm kiếm, xem constraint thay đổi hợp đồng ra sao, rồi so với interface để biết abstraction nào làm code rõ hơn.

Ví dụ dùng cú pháp generics từ Go 1.18. Phần generic method và suy luận kiểu hàm theo Go 1.27; các đoạn đó cần toolchain Go 1.27 trở lên. Mỗi đoạn code là một snippet độc lập: khai báo hàm và kiểu đặt ở cấp package, câu lệnh gọi đặt trong main. Các ví dụ dùng fmt và io khi cần.

Nếu chưa quen cách interface mô tả hành vi trong Go, hãy đọc trước [bài Interface](/vi/notes/go/interfaces/).

## Hai phép tìm kiếm, một thuật toán

Giả sử ta cần tìm một mã số trong danh sách:

~~~go
func indexOfInt(values []int, target int) int {
    for i, value := range values {
        if value == target {
            return i
        }
    }
    return -1
}
~~~

Sau đó ta cần tìm tên trong danh sách chuỗi. Vòng lặp và điều kiện dừng không đổi; chỉ kiểu dữ liệu thay đổi. Ta có thể viết một bản song song, nhưng mỗi bản mới tạo thêm chỗ phải sửa nếu thuật toán thay đổi.

Phép tìm kiếm cần hai điều: danh sách và giá trị cần so sánh cùng kiểu phần tử, và hai giá trị hỗ trợ phép so sánh bằng. Một type parameter đặt tên cho kiểu chưa biết đó:

~~~go
func IndexOf[T comparable](values []T, target T) int {
    for i, value := range values {
        if value == target {
            return i
        }
    }
    return -1
}

func main() {
    ids := []int{41, 52, 63}
    names := []string{"Mai", "An", "Linh"}

    fmt.Println(IndexOf(ids, 52))       // 1
    fmt.Println(IndexOf(names, "Linh")) // 2
    fmt.Println(IndexOf(ids, 99))       // -1
}
~~~

Ở lời gọi đầu, compiler suy ra `T` là `int`; ở lời gọi thứ hai, `T` là `string`. Cùng một phần thân hàm được kiểm tra với từng kiểu cụ thể. Kết quả `-1` nghĩa là không tìm thấy; slice đầu vào không bị thay đổi.

`comparable` cho phép phép `value == target` hợp lệ với các kiểu được chấp nhận. Nếu bỏ constraint hoặc thay bằng `any`, phần thân hàm không còn quyền so sánh hai giá trị kiểu `T`. Compiler báo lỗi thay vì chờ lúc chạy để đoán ý định.

## Type parameter giữ quan hệ giữa các kiểu

Trong khai báo `IndexOf[T comparable]`, `T` là **type parameter**. Nó không phải kiểu cụ thể, cũng không phải biến chứa nhiều kiểu cùng lúc. Khi gọi hàm, Go chọn một kiểu cụ thể làm **type argument** cho `T`.

Trong `IndexOf(ids, 52)`, `T` là `int` cho lần gọi đó. Trong `IndexOf(names, "Linh")`, `T` là `string`. Mỗi lần khởi tạo có một kiểu `T`; generic function không tự biến thành một vòng lặp xử lý các phần tử thuộc những kiểu không liên quan.

Type parameter còn giữ mối liên hệ giữa nhiều vị trí trong hợp đồng: `values` và `target` đều dùng cùng `T`. Vì vậy danh sách `int` đi với target `int`, còn target chuỗi không khớp:

~~~go
func main() {
    IndexOf([]int{1, 2}, 2)   // hợp lệ: T là int
    IndexOf([]int{1, 2}, "2") // lỗi biên dịch: hai đối số không cùng T
}
~~~

Nếu đầu vào là `[]any` thì `T` có thể là `any`. Khi đó mỗi phần tử có kiểu tĩnh `any`, dù giá trị động bên trong có thể thuộc các kiểu khác nhau. Đây là lựa chọn rõ ràng của caller; generic function không tự gộp kiểu phần tử khác nhau thành một union.

## Constraint xác định thao tác nào hợp lệ

Một **constraint** mô tả kiểu nào có thể thay cho type parameter và thao tác nào phần thân hàm được phép thực hiện. Trong Go, constraint là interface. Interface liệt kê method để mô tả hành vi; constraint cũng có thể mô tả tập kiểu bằng các type term.

`any` tương đương `interface{}` và không yêu cầu method hay phép toán cụ thể. Nó phù hợp khi hàm chỉ lưu, chuyển tiếp hoặc trả lại giá trị:

~~~go
func First[T any](values []T) (T, bool) {
    if len(values) == 0 {
        var zero T
        return zero, false
    }
    return values[0], true
}
~~~

Hàm có thể lấy phần tử, trả nó về và tạo zero value của `T`. Nhưng không thể viết `values[0] < values[1]` vì `any` không bảo đảm các phần tử có toán tử `<`.

Nếu thuật toán cần một hành vi, constraint có thể yêu cầu method đó:

~~~go
type Stringer interface {
    String() string
}

func Describe[T Stringer](value T) string {
    return value.String()
}
~~~

Compiler cho phép gọi `String` vì mọi kiểu hợp lệ cho `T` phải cung cấp method ấy. Constraint không tự thêm method vào kiểu; kiểu truyền vào vẫn phải đáp ứng hợp đồng.

Trong phép tìm kiếm đầu tiên, `comparable` cho phép `==` và `!=`. Nó không cho phép `<`, cộng số học hay mọi thao tác khác. Nếu phép toán cần thứ tự, phải mô tả kiểu có thứ tự hoặc nhận một hàm so sánh; so sánh bằng không kéo theo các phép toán khác.

### Một hàm lấy key cho nhiều kiểu map

Sách dùng thao tác lấy toàn bộ key để cho thấy constraint phải xuất phát từ những phép toán mà hàm thật sự cần:

~~~go
func Keys[K comparable, V any](values map[K]V) []K {
    keys := make([]K, 0, len(values))
    for key := range values {
        keys = append(keys, key)
    }
    return keys
}

func main() {
    counts := map[string]int{"tea": 2, "coffee": 1}
    keys := Keys(counts) // K được suy ra là string; V là int.
    fmt.Println(len(keys)) // 2
}
~~~

`K` phải comparable vì Go chỉ cho kiểu comparable làm map key; `V` chỉ được chuyển qua map nên không cần method nào và dùng `any` được. Caller không phải đổi key sang `any`, tự kiểm tra kiểu, hay chờ hàm trả lỗi vì gặp key không được hỗ trợ. Thứ tự phần tử kết quả không phải thứ tự sắp xếp: thứ tự duyệt map không được bảo đảm. Nếu caller cần thứ tự ổn định, hãy sắp xếp key với quy tắc so sánh phù hợp.

## Type set và ký hiệu ~

Constraint có thể liệt kê các type term. Ví dụ này cho phép kiểu có underlying type là `int` hoặc `int64`:

~~~go
type Integer interface {
    ~int | ~int64
}

func Add[T Integer](left, right T) T {
    return left + right
}

type UserID int

func main() {
    total := Add(UserID(20), UserID(22)) // 42, kiểu UserID
    _ = total
}
~~~

Dấu `|` là hợp của các tập kiểu được liệt kê. `~int` gồm `int` và các kiểu được định nghĩa riêng có **underlying type** là `int`, như `UserID`. Nếu bỏ `~` và viết `int | int64`, `UserID` không thuộc tập đó vì nó là một kiểu được định nghĩa riêng.

Type term cũng giới hạn phép toán hợp lệ. Mọi kiểu `Add` chấp nhận đều hỗ trợ `+` và cho kết quả cùng kiểu `T`. Nếu constraint chứa kiểu không có phép toán ấy, compiler không thể kiểm tra thân hàm đúng cho toàn bộ tập kiểu.

Ta có thể đặt nhiều type parameter để giữ quan hệ giữa container và phần tử. Đây là dạng thường gặp trong thư viện chuẩn:

~~~go
func Contains[S ~[]E, E comparable](values S, target E) bool {
    for _, value := range values {
        if value == target {
            return true
        }
    }
    return false
}

type Names []string

func main() {
    fmt.Println(Contains(Names{"Mai", "An"}, "An")) // true
}
~~~

`S` là kiểu slice có phần tử `E`; `~[]E` cho phép kiểu slice được định nghĩa riêng như `Names`. `E comparable` cho phép so sánh phần tử. Thư viện chuẩn dùng cùng ý tưởng trong `slices.Contains` và `slices.Index`: ràng buộc kiểu slice và kiểu phần tử riêng, để API nhận named slice mà vẫn giữ kiểu của nó.

## Go suy luận type argument thế nào?

Ta có thể ghi type argument tường minh:

~~~go
func main() {
    IndexOf[int]([]int{10, 20, 30}, 20) // ghi rõ T = int
}
~~~

Trong lời gọi thông thường, compiler thường suy ra type argument từ kiểu các đối số:

~~~go
func main() {
    IndexOf([]int{10, 20, 30}, 20) // compiler suy ra T = int
}
~~~

Suy luận chỉ thành công nếu các quan hệ kiểu và constraint đều khớp. Khi không có đối số để suy ra kiểu, ta cần ghi rõ type argument, như `Zero[int]()` với hàm generic không nhận tham số. Đừng dựa vào giả định compiler có thể đoán kiểu từ phần thân hàm.

Từ Go 1.27, suy luận function type được mở rộng cho generic function được chuyển đổi hoặc gán vào kiểu hàm đã biết. Ví dụ này suy ra `T` là `int` từ chữ ký đích:

~~~go
func Format[T any](value T) string {
    return fmt.Sprint(value)
}

type IntFormatter func(int) string

func main() {
    formatInt := IntFormatter(Format) // Go 1.27: suy ra T = int
    fmt.Println(formatInt(42))        // "42"
}
~~~

Đây là suy luận từ kiểu hàm đích. Nó khác với việc yêu cầu compiler đoán một type argument bất kỳ chỉ từ kết quả mong muốn của lời gọi hàm.

## Generic type dùng lại cấu trúc dữ liệu

Generics áp dụng cho cả kiểu dữ liệu. Ví dụ, stack chỉ cần lưu và lấy lại phần tử:

~~~go
type Stack[T any] struct {
    items []T
}

func (s *Stack[T]) Push(value T) {
    s.items = append(s.items, value)
}

func (s *Stack[T]) Pop() (T, bool) {
    if len(s.items) == 0 {
        var zero T
        return zero, false
    }

    last := len(s.items) - 1
    value := s.items[last]
    var zero T
    s.items[last] = zero
    s.items = s.items[:last]
    return value, true
}
~~~

`Stack[int]` và `Stack[string]` là hai kiểu đã khởi tạo khác nhau nhưng dùng chung một định nghĩa. Mỗi instance chỉ chứa phần tử thuộc type argument của nó. Constraint `any` đủ vì stack không so sánh hay sắp thứ tự phần tử; nó chỉ lưu và trả lại.

Generic data structure hợp lý khi thuật toán và cấu trúc thật sự dùng chung cho nhiều kiểu. Nó không tự làm cấu trúc nhanh hơn. Nếu cấu trúc chỉ có ý nghĩa với `UserID`, kiểu cụ thể có thể diễn đạt mô hình miền rõ hơn một `Stack[T]` tổng quát chỉ được dùng một lần.

### Những nơi type parameter thường dùng được

Sách gom ba nhóm: cấu trúc dữ liệu chứa nhiều loại phần tử; hàm dùng chung trên slice, map hoặc channel; và cấu trúc gom một hành vi có thể thay đổi như comparator. Ví dụ, nếu hai input channel cùng phát `T`, một hàm `merge[T any](left, right <-chan T) <-chan T` biểu đạt rằng thuật toán có thể ghép chúng mà không cần biết phần tử là số hay chuỗi. Với sắp xếp, `sort.Interface` cho phép thuật toán dùng chung `Len`, `Less`, `Swap`; cách hiện hành cho slice thường là [`slices.SortFunc`](https://pkg.go.dev/slices#SortFunc), nhận comparator tường minh.

Đây là nhóm ứng viên, không phải danh sách bắt buộc để generic hóa. Thêm type parameter khi các kiểu thật sự dùng chung thuật toán hoặc quan hệ kiểu; nếu mọi phần thân chỉ gọi một method đã có trong interface, nếu phải thêm nhiều nhánh theo từng kiểu, hoặc nếu bản sao ngắn hơn và dễ đọc hơn, hãy giữ cách cụ thể.

## Generic method trong Go hiện hành

Sách *100 Go Mistakes* xuất bản trước khi Go hỗ trợ generic method nên mô tả quy tắc tại thời điểm đó. Từ Go 1.27, method có thể khai báo type parameter riêng ngoài tham số mà receiver nhận từ generic type:

~~~go
type Box[T any] struct {
    value T
}

func (b Box[T]) Map[U any](convert func(T) U) Box[U] {
    return Box[U]{value: convert(b.value)}
}

func main() {
    box := Box[int]{value: 7}
    textBox := box.Map(func(value int) string {
        return fmt.Sprint(value)
    })
    fmt.Println(textBox.value) // "7"
}
~~~

Ở đây `T` là kiểu giá trị đã nằm trong `Box`; `U` là kiểu kết quả hàm chuyển đổi tạo ra. `Map` nhận `func(T) U` nên compiler biết kết quả mới có kiểu `U`.

Giới hạn còn lại: method khai báo bên trong interface không được có type parameter riêng, và generic method không thể thỏa một interface method. Generic method mở rộng cách tổ chức API nhưng không thay đổi hợp đồng method của interface.

## Chọn generic, interface hay kiểu cụ thể

Bắt đầu từ thao tác caller hoặc thuật toán thật sự cần, rồi chọn hợp đồng kiểu nhỏ nhất diễn đạt đúng thao tác đó.

| Nhu cầu | Hợp đồng thường rõ hơn |
| --- | --- |
| Cùng thuật toán thao tác trên `int`, `string` hoặc nhiều slice khác kiểu phần tử | Type parameter với constraint hẹp |
| Caller chỉ cần gọi hành vi như `Read` hoặc `Write` | Interface mô tả hành vi |
| Hàm xử lý một mô hình nghiệp vụ | Kiểu cụ thể |
| Mỗi kiểu cần cách xử lý khác hẳn, không có thao tác chung | Hàm riêng; đôi khi reflection phù hợp ở ranh giới tổng quát |

`any` phù hợp khi API thật sự xử lý các kiểu động khác nhau, như `json.Marshal(v any)` hoặc danh sách tham số `...any` của `database/sql.DB.QueryContext`. Type parameter thường giúp giữ quan hệ kiểu xuyên suốt một lần gọi, chẳng hạn nhận và trả `[]T`; nó không mặc định cấm caller chọn `T` là một interface như `any`. Khác biệt nằm ở hợp đồng: generic giúp biểu đạt thao tác chung và quan hệ kiểu; chữ ký `any` không hứa cách xử lý cụ thể mà buộc tài liệu hoặc logic runtime giải thích quy ước. Xem thêm [bài interface](/vi/notes/go/interfaces/) để phân biệt hợp đồng hành vi với việc chứa giá trị nhiều kiểu.

Ví dụ, hàm chỉ đọc từ nguồn dữ liệu nên nhận `io.Reader`:

~~~go
func ReadHeader(reader io.Reader) ([]byte, error) {
    header := make([]byte, 16)
    n, err := io.ReadFull(reader, header)
    return header[:n], err
}
~~~

Nếu đổi chữ ký thành `func ReadHeader[T io.Reader](reader T)`, thân hàm vẫn chỉ gọi `Read`. Type parameter không thêm thao tác hay kết quả phụ thuộc kiểu; chữ ký dài hơn nhưng caller không hiểu thêm điều gì. Interface là hợp đồng hành vi phù hợp ở đây.

Ngược lại, `IndexOf` thực hiện cùng một phép toán trên mọi kiểu comparable. Khi có nhiều bản sao chỉ khác kiểu, constraint cho thấy điều kiện để dùng chung thuật toán. Nếu phần thân bắt đầu chứa type switch, cờ hoặc ngoại lệ theo từng kiểu, có thể các kiểu đó không còn chia sẻ cùng thuật toán; tách xử lý thường dễ đọc hơn.

Đừng dùng generics chỉ vì có thể khai báo nhiều type parameter, và đừng xem chúng là cam kết hiệu năng. Cách compiler triển khai có thể thay đổi; tốc độ phụ thuộc code và workload. Khi hiệu năng là lý do, hãy benchmark chính chương trình cần cải thiện.

## comparable cho phép so sánh nhưng có một cạnh cần nhớ

Slice, map và function không thể so sánh hai giá trị bằng `==`. Struct và array chỉ comparable khi các thành phần của chúng cũng comparable. Vì vậy `IndexOf[T comparable]` từ chối kiểu có field `[]byte`:

~~~go
type Person struct {
    Name  string
    Photo []byte
}

func main() {
    people := []Person{{Name: "An"}, {Name: "Mai"}}
    // IndexOf(people, Person{Name: "Mai"}) không biên dịch:
    // Person chứa []byte nên không comparable.
}
~~~

Đổi điều kiện từ “hai giá trị bằng nhau” thành “tên bằng nhau” làm thay đổi phép toán cần thiết. Ta không cần so sánh toàn bộ `Person`; caller có thể đưa vào quy tắc so khớp:

~~~go
func FindIndexFunc[T any](values []T, match func(T) bool) int {
    for i, value := range values {
        if match(value) {
            return i
        }
    }
    return -1
}

func main() {
    people := []Person{{Name: "An"}, {Name: "Mai"}}
    index := FindIndexFunc(people, func(person Person) bool {
        return person.Name == "Mai"
    })
    fmt.Println(index) // 1
}
~~~

Constraint `any` đủ vì hàm chỉ chuyển từng phần tử cho callback. Quy tắc so sánh nằm trong callback, nơi ta chọn field `Name`; field `Photo` không còn liên quan. Thư viện chuẩn có dạng tương tự là `slices.IndexFunc`.

Có một ngoại lệ tinh tế: từ Go 1.20, kiểu interface như `any` có thể **thỏa** constraint `comparable` dù không **implement** `comparable` theo nghĩa chặt. Do đó `IndexOf[any]` có thể được chấp nhận. Nhưng nếu hai interface value cùng chứa một kiểu động không comparable, phép `==` vẫn panic lúc chạy:

~~~go
func main() {
    values := []any{[]int{1}}
    target := any([]int{1})
    // Lời gọi được chấp nhận theo quy tắc constraint hiện hành,
    // nhưng so sánh hai interface chứa slice sẽ panic.
    IndexOf(values, target)
}
~~~

Vì vậy `comparable` chặn phần lớn kiểu không thể so sánh ở compile time, nhưng không chứng minh mọi giá trị động bên trong interface đều an toàn với `==`. Nếu API nhận `any` hoặc interface làm type argument, cần nói rõ dữ liệu nào được phép chứa và xử lý rủi ro đó.

## Tự kiểm tra: abstraction nào diễn đạt đúng công việc?

1. Ta có `ContainsInt` và `ContainsString` với cùng vòng lặp. Điều gì cần đúng để thay chúng bằng một generic function?
2. Một hàm chỉ gọi `Write` trên tham số. Vì sao `io.Writer` thường rõ hơn `T io.Writer`?
3. Danh sách là `[]Person` và `Person` chứa `[]byte`. Constraint nào phù hợp nếu chỉ tìm theo tên?

**Lời giải:** Cùng một thuật toán phải áp dụng cho các kiểu được chọn; constraint phải cho phép phép toán thân hàm sử dụng. Nếu chỉ gọi `Write`, caller cần cung cấp một hành vi, nên `io.Writer` nêu đúng hợp đồng mà không thêm type parameter. Nếu phần tử không comparable nhưng ta chỉ so tên, dùng `T any` cùng callback như `FindIndexFunc`; không bắt `Person` phải so sánh toàn bộ.

Generic function làm hợp đồng khó đọc hơn khi nó chỉ chuyển tiếp tới một method, khi mỗi kiểu lại cần thuật toán riêng, hoặc khi constraint và type parameter buộc caller hiểu thêm mà không tạo thao tác dùng chung. Giữ abstraction khi nó làm lộ quy tắc chung; nếu không, interface nhỏ hoặc tham số kiểu cụ thể truyền đạt ý định trực tiếp hơn.

## Tài liệu đối chiếu

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 2, mục #9, PDF tr.51–55 — ví dụ lấy key từ nhiều kiểu map, constraint `comparable`/`any`, suy luận kiểu, type set, linked list, channel merge, `sort.Interface`, và giới hạn generic method ở phiên bản Go lúc sách xuất bản; phần tổng kết ở PDF tr.74–75.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 2, mục #8, PDF tr.48–50 — ranh giới giữa giá trị khác kiểu có chủ đích và chữ ký `any` che mất loại dữ liệu caller trông đợi.
- [Package `encoding/json`: `Marshal`](https://pkg.go.dev/encoding/json#Marshal) and [package `database/sql`: `DB.QueryContext`](https://pkg.go.dev/database/sql#DB.QueryContext) — standard-library examples of runtime-heterogeneous values and query arguments; checked 2026-11-28.
- [Đặc tả ngôn ngữ Go: type parameters, constraints, inference, comparable và range](https://go.dev/ref/spec), đối chiếu ngày 28/11/2026.
- [When To Use Generics](https://go.dev/blog/when-generics), Go Blog.
- [Hướng dẫn Generics chính thức](https://go.dev/doc/tutorial/generics).
- [Go 1.27 Release Notes](https://go.dev/doc/go1.27): generic methods và suy luận function type; đối chiếu ngày 28/11/2026.
- [Package slices](https://pkg.go.dev/slices) trong Go 1.27.4: `Contains`, `Index` và API nhận predicate.

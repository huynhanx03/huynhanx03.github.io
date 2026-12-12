---
title: "Struct: mô hình dữ liệu, sao chép và bố trí bộ nhớ"
category: "Go"
tags: ["golang", "structs", "fundamentals"]
description: "Struct gom các giá trị liên quan thành một kiểu có tên. Một struct rõ nghĩa mô tả dữ liệu và các trạng thái hợp lệ của nó; method sẽ bổ sung hành vi ở bài tiếp theo."
updated: 2026-11-28
translationKey: "go/structs"
---

Một hồ sơ người dùng có mã định danh, tên và cờ kích hoạt. Nếu truyền từng giá trị riêng lẻ, ta dễ ghép nhầm dữ liệu của hai người hoặc quên những giá trị nào thuộc cùng một hồ sơ. Struct tạo một hình dạng chung cho nhóm dữ liệu; khi khai báo bằng `type`, ta còn đặt tên cho hình dạng ấy để dùng trong chữ ký hàm.

Việc gom dữ liệu cũng đặt ra câu hỏi ít thấy hơn: sau khi sao chép hồ sơ, những thay đổi nào độc lập? Bài này theo câu hỏi ấy từ field thông thường đến slice, phép so sánh và bố trí bộ nhớ. Bạn cần biết biến và hàm; [bài slice](/vi/notes/go/slices/) giải thích array dùng chung ở phần sau. Các đoạn code độc lập: đặt câu lệnh trong `main`, khai báo kiểu ở cấp package khi cần và import `fmt` để in. Comment là kết quả dự kiến theo quy tắc ngôn ngữ, không phải ghi nhận đã chạy code.

## Đặt hình dạng cho các giá trị liên quan

```go
type User struct {
    ID int
    Name string
    Active bool `json:"active"`
}

u := User{ID: 1, Name: "An", Active: true}
v := User{2, "Binh", false}
var empty User
fmt.Println(u.Name, v.Name) // An Binh
fmt.Println(empty)          // {0  false}
```

`User` khai báo ba field cùng kiểu của chúng. Composite literal cung cấp giá trị cho các field đó. Literal có tên field của `u` cho biết ý nghĩa từng giá trị; literal theo vị trí của `v` dựa vào thứ tự khai báo. Khi thêm hoặc đổi thứ tự field, cách khởi tạo theo vị trí cần được xem lại kỹ. Literal có tên field dễ đối chiếu hơn và cho phép bỏ qua field; field bị bỏ qua nhận zero value.

`var empty User` khởi tạo mọi field bằng zero value: `ID` bằng 0, `Name` là chuỗi rỗng và `Active` bằng false. Hai khoảng trắng trong kết quả in nằm hai bên chuỗi rỗng. Zero value là quy tắc khởi tạo của ngôn ngữ; hồ sơ như vậy có hợp lệ hay không lại do ứng dụng quyết định. Chẳng hạn, điều kiện ID phải dương vẫn cần bước kiểm tra riêng.

Phần trong dấu backtick là **struct tag**: metadata mà thư viện có thể đọc. `json:"active"` chỉ dẫn tên field cho `encoding/json`; bản thân tag không chạy code hay kiểm tra giá trị. Field bắt đầu bằng chữ hoa được export. Thư viện ở package khác thường cần field được export để truy cập dữ liệu; gắn tag vào field riêng tư không biến nó thành field công khai. ORM và các thư viện khác có quy ước tag riêng.

Tag cũng không thay cho kiểm tra đầu vào. `json:"active"` có thể đổi tên khóa khi mã hóa, nhưng nó không tự bảo đảm ID hợp lệ hay tên không rỗng. Trong hệ thống này, model và DTO giữ dữ liệu, tag và các accessor đơn giản; bước kiểm tra, chuyển trạng thái và quy tắc nghiệp vụ được đặt ở service, use case hoặc handler. Đây là quy ước thiết kế của dự án, không phải giới hạn của ngôn ngữ Go.

## Sao chép hồ sơ hay trỏ tới cùng hồ sơ

Bắt đầu với `u := User{ID: 1, Name: "An", Active: true}` ở trên:

```go
copyUser := u
copyUser.Name = "Lan"
fmt.Println(u.Name) // An

p := &u
p.Name = "Mai"
fmt.Println(u.Name) // Mai
```

Phép gán đầu sao chép các field của struct. `copyUser.Name` là field riêng, nên thay chuỗi trong field đó không đổi `u.Name`. Phép gán thứ hai chép một địa chỉ vào `p`. Lúc này `p.Name` chọn field của hồ sơ gốc. Go cho phép viết `p.Name` thay cho `(*p).Name`, nên lần ghi này làm thay đổi `u`.

Quy tắc ấy cũng áp dụng khi truyền tham số và trả kết quả: Go sao chép giá trị. Pointer được sao chép vẫn xác định cùng một đối tượng. Struct được sao chép có các field riêng, nhưng những field ấy có thể mô tả dữ liệu dùng chung.

## Field slice khiến bản sao chỉ độc lập một phần

Giả sử đơn hàng chứa danh sách tên món:

```go
type Order struct {
    ID    int
    Items []string
}

original := Order{ID: 1, Items: []string{"tea", "cake"}}
copyOfOrder := original
copyOfOrder.ID = 2
copyOfOrder.Items[0] = "coffee"
fmt.Println(original.ID, original.Items) // 1 [coffee cake]

independent := original
independent.Items = append([]string(nil), original.Items...)
independent.Items[0] = "water"
fmt.Println(original.Items) // [coffee cake]
```

Sau `copyOfOrder := original`, hai field `ID` giữ hai số nguyên độc lập. Hai field `Items` giữ hai phần mô tả slice riêng, nhưng cùng tham chiếu một array nền. Ghi phần tử số 0 đi qua phần mô tả đến array chung. Vì vậy ID gốc vẫn bằng 1 còn món đầu tiên đã thay đổi.

Lệnh `append` phía sau sao chép các phần tử chuỗi sang vùng chứa slice riêng cho đầu vào không rỗng này. Từ đó, thay `independent.Items[0]` không chạm vào array gốc. Như vậy đủ để thay các phần tử của `[]string` độc lập. Với `[]*Item` hoặc `[][]byte`, phần tử được chép là pointer hoặc mô tả slice con; đối tượng hay array mà chúng tham chiếu vẫn có thể dùng chung. Hàm clone phải quyết định phần nào trong cấu trúc dữ liệu thật cần vùng chứa độc lập.

Một số struct còn có hạn chế sao chép ngoài vấn đề chia sẻ dữ liệu thông thường. [Tài liệu sync.Mutex](https://pkg.go.dev/sync#Mutex) cấm copy mutex sau lần sử dụng đầu tiên. Struct chứa mutex cũng chịu hạn chế thực tế ấy: dùng pointer khi truyền quanh đối tượng đã có, kể cả khi chọn [receiver của method](/vi/notes/go/methods/).

## `==` cần các field có thể so sánh

Nếu mọi kiểu field đều comparable, hai struct cùng kiểu có thể được so sánh bằng `==`. Với `User`, phép so sánh đối chiếu cả ID, tên và cờ kích hoạt. Array comparable khi kiểu phần tử comparable, nên field array cũng có thể tham gia. Field slice, map hoặc function khiến kiểu struct không comparable; `Order` ở trên không dùng được `==`.

Field interface cần xét thêm một bước. Kiểu struct có thể comparable nhưng một lần so sánh cụ thể vẫn panic vì dữ liệu bên trong interface:

```go
type Label struct { Value any }
a := Label{Value: []int{1}}
b := Label{Value: []int{1}}
// fmt.Println(a == b) // Would panic: the dynamic []int values are not comparable.
_, _ = a, b
```

Phép so sánh đi đến hai interface có cùng kiểu động `[]int`, mà kiểu này không có phép so sánh bằng nhau. [Bài interface](/vi/notes/go/interfaces/) giải thích mô hình kiểu động; `any` cần Go 1.18 trở lên. So sánh pointer lại kiểm tra identity: hai hồ sơ được cấp riêng có thể có mọi field bằng nhau nhưng pointer khác nhau. Hãy xác định cần so cùng đối tượng, so field hay so theo quy tắc nghiệp vụ trước khi viết phép so sánh.

## `reflect.DeepEqual` so sâu nhưng không định nghĩa equality của nghiệp vụ

Khi struct chứa slice hoặc map, `==` không biên dịch. `reflect.DeepEqual(a, b)` đi đệ quy qua các field, kể cả field không export, nên có thể hữu ích khi kiểm tra cấu trúc trong test. Nhưng “deeply equal” là một hợp đồng kỹ thuật cụ thể, không tự động đồng nghĩa với “cùng một người dùng” hay “cùng một đơn hàng” theo nghiệp vụ.

```go
type Customer struct {
    ID         string
    Operations []float64
}

a := Customer{ID: "c-1", Operations: []float64{1}}
b := Customer{ID: "c-1", Operations: []float64{1}}
fmt.Println(reflect.DeepEqual(a, b)) // true
fmt.Println(reflect.DeepEqual([]int(nil), []int{})) // false
```

Đoạn này cần import `reflect` và `fmt`. Hai giá trị phải cùng kiểu thì `DeepEqual` mới có thể coi là bằng nhau.

`DeepEqual` phân biệt slice hoặc map nil với collection rỗng nhưng khác nil. Function chỉ deep-equal khi cả hai đều nil. `NaN` không bằng chính nó theo quy tắc số thực, nên giá trị chứa `NaN` có thể làm một cấu trúc không deep-equal với bản sao của chính nó. Có thêm ngoại lệ identity: cùng một pointer, map hoặc slice có thể được xem là bằng nhau mà không cần so toàn bộ nội dung lần nữa. Các quy tắc này giúp phép duyệt xử lý chu trình, nhưng có thể khác điều ta muốn cho API hoặc domain.

Nếu cần equality theo nghiệp vụ ở thời gian chạy, viết một hàm so sánh đặt cạnh service/use case và nêu rõ field nào có ý nghĩa. Ví dụ, có hệ thống xem hai customer là cùng một hồ sơ nếu ID bằng nhau; hệ thống khác lại cần so toàn bộ lịch sử hoạt động. Khi chỉ cần assertion trong test, thư viện như [go-cmp](https://pkg.go.dev/github.com/google/go-cmp/cmp) có thể giúp biểu đạt khác biệt mong đợi. `DeepEqual` dùng reflection và thường chậm hơn so sánh field tường minh; đo trên dữ liệu thực nếu chi phí này nằm trên đường nóng.

## Viết comparator khi cần kiểm soát hợp đồng và chi phí

Trong ví dụ cuối của mục này, sách dùng `Customer{ID string, Operations []float64}`. Vì `Operations` là slice, `a == b` không biên dịch. `reflect.DeepEqual(a, b)` đi qua được field slice và có thể trả `true`, nhưng nếu so sánh này nằm trên đường nóng, ta có thể viết rõ phép so sánh cần dùng:

```go
type Customer struct {
    ID         string
    Operations []float64
}

a := Customer{ID: "c-1", Operations: []float64{1}}
b := Customer{ID: "c-1", Operations: []float64{1}}

equalCustomer := func(a, b Customer) bool {
    if a.ID != b.ID || len(a.Operations) != len(b.Operations) {
        return false
    }
    for i := range a.Operations {
        if a.Operations[i] != b.Operations[i] {
            return false
        }
    }
    return true
}

fmt.Println(equalCustomer(a, b)) // true
```

Hàm này so ID, độ dài và từng phần tử theo thứ tự. Vì chỉ kiểm tra độ dài, nó coi slice nil và slice rỗng là bằng nhau; thêm kiểm tra nil nếu hợp đồng cần phân biệt chúng. Phần tử `NaN` cũng không bằng chính nó vì vòng lặp dùng `==`. Hàm không so mọi thứ mà reflection có thể nhìn thấy: nếu `Customer` có thêm field, người viết phải quyết định field đó có thuộc hợp đồng equality hay không. Với slice phần tử comparable, xem trước [`slices.Equal`](https://pkg.go.dev/slices#Equal) hoặc `slices.EqualFunc`; chúng đã làm phép so sánh tuần tự, còn comparator riêng chỉ cần thiết khi quy tắc nghiệp vụ khác.

Sách đo `reflect.DeepEqual` chậm khoảng 100 lần so với `==` trên các struct thử nghiệm; một comparator tự viết cho slice 100 phần tử nhanh khoảng 96 lần so với `DeepEqual` trong benchmark tiếp theo. Đây là kết quả trên máy và kiểu dữ liệu của tác giả, không phải hệ số cố định. Chúng cho thấy reflection có thể tốn đáng kể, nhưng không chứng minh rằng tự viết comparator luôn nhanh hơn hay đúng hơn. Trong test, thư viện như [`go-cmp`](https://github.com/google/go-cmp) hoặc `testify` có thể diễn đạt khác biệt rõ; trước khi tự cài so sánh, kiểm tra xem thư viện chuẩn đã có phép so đúng hợp đồng chưa.

## Khác tên kiểu và tag không có nghĩa tự ánh xạ field

Hai kiểu struct được định nghĩa riêng là hai kiểu khác nhau, nhưng explicit conversion có thể hợp lệ khi cấu trúc nền phù hợp:

```go
type Public struct { Name string `json:"name"` }
type Internal struct { Name string `json:"display_name"` }

p := Public{Name: "An"}
i := Internal(p)
fmt.Println(i.Name) // An
```

Ở quy tắc conversion này, Go bỏ qua struct tags khi đối chiếu underlying types. Tên, thứ tự và kiểu field vẫn phải đáp ứng quy tắc; tên field không export còn có identity theo package. Tags vẫn có ý nghĩa khi xét type identity trong những ngữ cảnh khác. Vì vậy phép chuyển trên giữ nguyên chuỗi. Nó không ghép các field khác tên, đổi đơn vị, áp dụng quy tắc JSON hay kiểm tra tính hợp lệ. Những việc ấy cần code tường minh. [Quy tắc conversion](https://go.dev/ref/spec#Conversions) mô tả các điều kiện chính xác.

## Đặt tên kiểu khi mô hình được dùng chung

Có những dữ liệu chỉ cần hình dạng tại một vị trí:

```go
done := make(chan struct{})
set := map[string]struct{}{"Go": {}}

report := struct {
    Title string
    Count int
}{Title: "Daily", Count: 3}

_, _, _ = done, set, report
```

Struct không tên của `report` hợp với DTO dùng một chỗ hoặc bảng case. Khi nhiều hàm chia sẻ cùng một khái niệm, kiểu có tên giúp diễn đạt quan hệ giữa chúng rõ hơn.

`struct{}` không có field và có size bằng 0. `chan struct{}` diễn đạt tín hiệu không cần payload; `map[string]struct{}` biểu diễn tư cách thành viên mà không cần giá trị dữ liệu đi kèm. Một defined type dựa trên empty struct cũng có thể cung cấp method mà không giữ trạng thái. Những cách dùng ấy không làm channel hay map miễn phí bộ nhớ: metadata của channel, vùng chứa map và các key vẫn chiếm chỗ.

## Bố trí bộ nhớ đáng xét khi có nhiều hồ sơ

Mô hình ngôn ngữ mô tả field, còn compiler phải đặt chúng vào bộ nhớ. Alignment ràng buộc offset mà một giá trị có thể bắt đầu. Padding lấp các khoảng trống để thỏa điều kiện ấy và alignment của các struct liên tiếp.

```go
type Scattered struct {
    A bool
    B int64
    C bool
}
type Grouped struct {
    B int64
    A bool
    C bool
}

fmt.Println(unsafe.Sizeof(Scattered{}), unsafe.Sizeof(Grouped{}))
fmt.Println(unsafe.Alignof(Scattered{}), unsafe.Offsetof(Scattered{}.B))
// Một số target phổ biến: size 24 và 16; B bắt đầu ở offset 8.
```

Đoạn này cần thêm `import "unsafe"`. Trên target có alignment 8 byte cho `int64`, `Scattered` chừa khoảng trống sau boolean đầu và thêm padding ở cuối; `B` nằm tại offset 8 và struct có size 24. `Grouped` đặt số nguyên trước rồi xếp hai boolean cạnh nhau, nên thường có size 16. `unsafe.Sizeof` tính cả padding nhưng không tính vùng nhớ mà field có thể tham chiếu; `unsafe.Alignof` cho biết alignment cần thiết, còn `unsafe.Offsetof` cho biết khoảng cách từ đầu struct đến field.

Có thể lần theo từng byte trên target ấy:

| Struct | Offset field | Khoảng trống được thêm | Tổng size |
| --- | --- | --- | --- |
| `Scattered` | `A` ở 0, `B` ở 8, `C` ở 16 | 7 byte trước `B`, 7 byte cuối struct | 24 byte |
| `Grouped` | `B` ở 0, `A` ở 8, `C` ở 9 | 6 byte cuối struct | 16 byte |

`B` cần bắt đầu ở địa chỉ chia hết cho 8. Sau `A` một byte, compiler chèn 7 byte để đến offset 8. Sau `C`, compiler làm tròn tổng size lên bội số của alignment của struct; đây là 8 trên target giả định.

Ví dụ trong sách cho cùng phép tính với `Foo`:

~~~go
type Foo struct {
	b1 byte
	i  int64
	b2 byte
}
~~~

Trên target mà `int64` cần alignment 8 byte, `b1` nằm ở offset 0; compiler chèn 7 byte để `i` bắt đầu ở offset 8; `b2` ở offset 16; rồi thêm 7 byte cuối để size của struct là bội số của alignment 8. Kết quả là 24 byte, gồm 10 byte dữ liệu và 14 byte padding. Đây là layout của target với giả định ấy, không phải cam kết rằng mọi kiến trúc đặt `int64` giống nhau. Sách có chỗ ghi `int32 (32 bytes)` và `int64 (64 bytes)`; đó là nhầm đơn vị: 32 và 64 ở đây là **bit**, tương ứng 4 và 8 byte. Go specification bảo đảm size của `int32` là 4 byte và `int64` là 8 byte; alignment cụ thể vẫn phải xét implementation/target.

Để không nhầm **size** với **alignment**, đây là các size mà Go specification bảo đảm cho những kiểu số trong danh sách của sách:

| Kiểu | Size được bảo đảm |
| --- | ---: |
| `byte`, `int8`, `uint8` | 1 byte |
| `int16`, `uint16` | 2 byte |
| `int32`, `uint32`, `float32` | 4 byte |
| `int64`, `uint64`, `float64`, `complex64` | 8 byte |
| `complex128` | 16 byte |

Không nên suy ra từ bảng này rằng mỗi kiểu luôn có alignment bằng size trên mọi target. Alignment cụ thể của kiểu có thể khác theo implementation; hãy hỏi `unsafe.Alignof` ở target cần hỗ trợ.

Với compiler `gc` hiện hành, các field trong struct được bố trí theo thứ tự khai báo và compiler chèn padding giữa chúng. Specification quy định thứ tự field dùng trong positional literal cùng một số kích thước và alignment tối thiểu, nhưng không ấn định offset vật lý giống nhau cho mọi implementation và kiến trúc. Hãy xem layout như thuộc implementation/target và đo bằng `unsafe` trên từng target cần hỗ trợ.

Sắp các field có alignment lớn trước là một gợi ý để giảm padding, không phải quy tắc phải áp dụng máy móc. Trước khi đổi thứ tự, xét positional literal, conversion và code phụ thuộc layout. Kích thước nhỏ hơn có thể giúp khi giữ nhiều struct trong bộ nhớ hoặc duyệt field dày đặc, nhưng benchmark trong sách chỉ là kết quả trên máy của tác giả. Đo workload của mình trước khi gọi đó là cải thiện. Layout bộ nhớ runtime cũng không phải định dạng serialization ổn định; hãy mã hóa từng field có chủ đích.

Phần tiếp theo của ví dụ `Foo` cho thấy tác động khi đổi thứ tự field:

~~~go
type CompactFoo struct {
	i  int64
	b1 byte
	b2 byte
}
~~~

Với cùng giả định `int64` cần alignment 8 byte, `CompactFoo` có 16 byte: 8 byte cho `i`, 2 byte dữ liệu và 6 byte padding cuối. So với 24 byte của `Foo`, mỗi bản ghi bớt 8 byte, tức footprint của một mảng 10.000 bản ghi giảm từ khoảng 240.000 xuống 160.000 byte. Hai kiểu vẫn giữ cùng dữ liệu, nhưng đổi thứ tự field có thể ảnh hưởng positional literal và code phụ thuộc layout. Hình trong sách minh họa bốn giá trị `i` vừa một cache line thay vì ba; đó là cách bố trí minh họa, còn số thực tế tùy kích thước cache line và vị trí bắt đầu của mảng. Benchmark duyệt slice 10.000 `Foo` trong sách nhanh hơn khoảng 15% sau khi sắp field. Đây là kết quả trên máy và workload của tác giả, không phải mức tăng được bảo đảm. Bản ghi nhỏ hơn chắc chắn giảm dung lượng theo giả định trên; tốc độ cần đo lại trong chương trình của mình.

Layout còn liên quan đến cache line khi nhiều goroutine ghi các field khác nhau nằm sát nhau. Hai goroutine có thể ghi hai biến riêng nên không tạo data race, nhưng nếu hai biến cùng cache line, cơ chế đồng bộ cache giữa core có thể làm giảm hiệu năng (false sharing). Padding có thể giúp trong trường hợp đã đo được, nhưng nó tăng footprint và kích thước cache; đôi khi tách kết quả cục bộ rồi gộp lại là lựa chọn dễ hiểu hơn. [Bài concurrency](/vi/notes/go/goroutines/) sẽ nối sâu hơn từ chia sẻ dữ liệu đến hiệu năng.

## Suy luận với một hồ sơ mới

**1.** Sau `copyOfOrder := original`, gán `copyOfOrder.Items = nil` có làm `original.Items` thành nil không? Điều này khác gì với gán một phần tử?

**2.** Struct chứa `[2]int` có làm map key được không? Nếu đổi field đó thành `[]int` thì sao?

**3.** `reflect.DeepEqual([]int(nil), []int{})` cho kết quả gì? Đây có nhất thiết là câu trả lời đúng cho API của bạn không?

**4.** Trong ví dụ conversion, có thể đổi `Internal.Name` thành `DisplayName` rồi mong `Internal(p)` tự ánh xạ tên không?

**Giải thích:**

1. Không. Hai field slice là hai giá trị riêng. Thay một phần mô tả không thay phần mô tả còn lại; ghi `Items[0]` lại truy cập array nền đang dùng chung.
2. Có, nếu các field khác cũng comparable. `[2]int` comparable. Field `[]int` làm struct không comparable, nên không thể dùng làm map key.
3. Kết quả là `false`: collection nil và collection rỗng không nil là hai trạng thái khác nhau theo hợp đồng của `DeepEqual`. API có nên phân biệt chúng hay không phụ thuộc ý nghĩa dữ liệu; nếu không muốn phân biệt, hãy chọn hoặc viết phép so sánh theo hợp đồng đó.
4. Không. Tên field không còn phù hợp với quy tắc conversion đang minh họa. Cần tạo `Internal{DisplayName: p.Name}` tường minh và thêm kiểm tra nếu cần.

Thói quen có ích là nhìn kiểu của từng field trước khi kết luận về sao chép, so sánh hay conversion. [Bài method](/vi/notes/go/methods/) áp dụng cùng cách suy luận cho giá trị mà receiver nhận được.

## Tài liệu đối chiếu

- [Go specification: struct types](https://go.dev/ref/spec#Struct_types), [comparison operators](https://go.dev/ref/spec#Comparison_operators), [conversions](https://go.dev/ref/spec#Conversions) và [size and alignment guarantees](https://go.dev/ref/spec#Size_and_alignment_guarantees).
- [Go `gc` internal ABI: struct layout](https://go.dev/src/cmd/compile/abi-internal) — implementation-specific field sequence; not a portable layout contract.
- [`unsafe.Sizeof`, `unsafe.Alignof` và `unsafe.Offsetof`](https://pkg.go.dev/unsafe).
- [`reflect.DeepEqual`](https://pkg.go.dev/reflect#DeepEqual) — quy tắc so sâu, nil/empty, function, NaN và identity shortcut.
- [Effective Go](https://go.dev/doc/effective_go) — composite literal và kiểu dữ liệu.
- [sync.Mutex](https://pkg.go.dev/sync#Mutex) — hạn chế sao chép sau lần dùng đầu tiên.

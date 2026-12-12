---
title: "Slice trong Go: hiểu dữ liệu dùng chung và append"
category: "Go"
tags: ["golang", "slices", "arrays", "fundamentals"]
description: "Theo dõi array nền, len và cap để hiểu khi nào slice chia sẻ dữ liệu, append ghi vào đâu và lúc nào cần copy."
updated: 2026-11-08
translationKey: "go/slices"
---

Bạn có một danh sách điểm và muốn lấy hai điểm đầu để chỉnh sửa. Bạn tạo thêm một biến, sửa phần tử của nó, rồi nhận ra danh sách ban đầu cũng thay đổi. Vì sao hai biến khác tên lại ảnh hưởng nhau?

Với slice trong Go, tên biến chưa cho biết dữ liệu có độc lập hay không. Muốn dự đoán đúng kết quả, ta cần theo dõi hai thứ: giá trị slice và array chứa các phần tử phía sau nó.

Bài này đi từ việc chia sẻ dữ liệu đến `append`, sao chép và giữ bộ nhớ. Bạn chỉ cần biết biến, hàm và vòng lặp; nếu chưa quen địa chỉ và pointer, có thể đọc thêm [bài con trỏ](/vi/notes/go/pointers/). Các đoạn code độc lập với nhau: đặt câu lệnh trong `main`, khai báo hàm ở ngoài `main` và thêm import được sử dụng. Kết quả trong comment là kết quả dự kiến theo quy tắc ngôn ngữ.

## Hai biến, một vùng dữ liệu

```go
scores := []int{10, 20, 30, 40}
firstTwo := scores[:2]
firstTwo[0] = 99

fmt.Println(firstTwo) // [99 20]
fmt.Println(scores)   // [99 20 30 40]
```

Cú pháp `scores[:2]` lấy đoạn từ đầu đến trước index 2, tức hai phần tử có index 0 và 1. Đoạn này không sao chép các phần tử sang array khác. `firstTwo[0]` và `scores[0]` đang truy cập cùng một vị trí, nên phép gán qua `firstTwo` cũng được nhìn thấy khi in `scores`.

Array chứa dữ liệu đó được gọi là **array nền**, hay *backing array*. Slice mô tả một đoạn của array nền; nhiều slice có thể mô tả các đoạn chồng lên nhau. Có thêm biến slice chưa đồng nghĩa với có thêm bản sao dữ liệu.

Để thấy vì sao, ta tạm nhìn vào array trước.

## Array giữ phần tử; slice mô tả một đoạn

```go
original := [3]int{10, 20, 30}
other := original
other[0] = 99

fmt.Println(original) // [10 20 30]
fmt.Println(other)    // [99 20 30]
```

`[3]int` là array có ba phần tử kiểu `int`. Số 3 thuộc về kiểu, nên `[3]int` và `[4]int` là hai kiểu khác nhau. Gán array sang biến khác sao chép các phần tử: `other[0]` độc lập với `original[0]` trong ví dụ này.

Với slice, kiểu được viết là `[]int`, không có kích thước trong dấu ngoặc. Có thể hình dung mỗi giá trị slice bằng ba thành phần:

| Thành phần | Ý nghĩa |
| --- | --- |
| Pointer | Xác định điểm bắt đầu trong array nền |
| `len` | Số phần tử hiện có thể truy cập qua slice |
| `cap` | Số phần tử tính từ điểm bắt đầu ấy đến giới hạn array mà slice còn được phép mở rộng tới |

Khi gán slice, Go sao chép giá trị mô tả này; array nền vẫn có thể được dùng chung. Mô hình pointer–len–cap đủ để theo dõi hành vi ở đây, không yêu cầu tự dựng cấu trúc bằng `unsafe`.

Phép sao chép array cũng không tự sao chép sâu mọi thứ: nếu phần tử là slice, map hoặc pointer, các giá trị được sao chép vẫn có thể tham chiếu chung dữ liệu bên trong. Ta sẽ gặp lại điều này khi dùng `copy`.

## Đọc đúng len, cap và các biên

```go
scores := []int{10, 20, 30, 40}
middle := scores[1:3]

fmt.Println(middle)           // [20 30]
fmt.Println(len(middle))      // 2
fmt.Println(cap(middle))      // 3
fmt.Println(middle[:3])       // [20 30 40]
// fmt.Println(middle[2])     // Would panic: index is outside len.
```

`scores[1:3]` bắt đầu ở index 1 và dừng trước index 3. `middle` có hai phần tử, nhưng từ chỗ nó bắt đầu đến cuối array vẫn còn ba vị trí: 20, 30 và 40. Vì thế `len(middle)` bằng 2, còn `cap(middle)` bằng 3.

Một điểm dễ nhầm là **index dựa vào len**, không dựa vào cap. `middle[2]` chưa hợp lệ, dù array phía sau còn phần tử 40. Ta có thể tạo slice dài hơn bằng `middle[:3]` vì biên mới vẫn nằm trong capacity; thao tác này không tự thay đổi `len(middle)` nếu chưa gán lại kết quả.

Với slice, biểu thức `s[low:high]` có độ dài `high-low`; các biên hợp lệ thỏa `0 ≤ low ≤ high ≤ cap(s)`. Đây là lý do reslice có thể đi xa hơn độ dài hiện tại. Truy cập phần tử `s[i]` vẫn cần `0 ≤ i < len(s)`.

## make: có chỗ trống chưa có nghĩa là có phần tử

```go
scores := make([]int, 0, 4)
fmt.Println(len(scores), cap(scores)) // 0 4
// scores[0] = 10                    // Would panic.

scores = append(scores, 10, 20)
fmt.Println(scores) // [10 20]

zeros := make([]int, 2, 4)
fmt.Println(zeros) // [0 0]
```

`make([]int, 0, 4)` tạo slice rỗng có chỗ cho bốn phần tử trước khi cần vượt capacity. Vì độ dài vẫn bằng 0, ta chưa thể gán `scores[0]`. Ở đây, `append` đưa phần tử vào và trả về slice có độ dài mới.

Ngược lại, `make([]int, 2, 4)` đã có hai phần tử truy cập được; chúng được khởi tạo bằng zero value của `int`, tức 0. Nếu dùng `append` ngay trên slice này, giá trị thêm vào nằm sau hai số 0, không thay thế chúng.

### Chọn len hay cap theo số phần tử sẽ ghi

Khác biệt giữa `make([]T, n)` và `make([]T, 0, n)` nằm ở những vị trí đã thuộc slice, không chỉ ở lượng bộ nhớ dự kiến. Cách đầu tạo `n` phần tử có thể truy cập ngay; cách sau tạo slice rỗng với chỗ dự trữ cho tối đa `n` phần tử. Vì vậy, hãy chọn dựa trên việc mỗi đầu vào có chắc chắn tạo ra một đầu ra hay không:

| Tình huống | Cách khởi tạo | Cách ghi |
| --- | --- | --- |
| Mỗi phần tử đầu vào tạo đúng một phần tử đầu ra | `make([]T, len(input))` | Gán vào `output[i]` |
| Một số phần tử có thể bị bỏ, nhưng tổng đầu ra không vượt đầu vào | `make([]T, 0, len(input))` | Dùng `append` khi điều kiện đạt |
| Chưa biết số đầu ra hoặc có thể vượt dự đoán | Slice rỗng, hoặc capacity dự kiến có căn cứ | Dùng `append` và giữ slice được trả về |

```go
func doubleAll(values []int) []int {
	result := make([]int, len(values))
	for i, value := range values {
		result[i] = value * 2
	}
	return result
}

func keepPositive(values []int) []int {
	result := make([]int, 0, len(values))
	for _, value := range values {
		if value > 0 {
			result = append(result, value)
		}
	}
	return result
}

fmt.Println(doubleAll([]int{2, -1, 3})) // [4 -2 6]
fmt.Println(keepPositive([]int{2, -1, 3})) // [2 3]
```

`doubleAll` biết trước có đúng ba kết quả nên gán thẳng từng index. `keepPositive` chỉ biết kết quả có nhiều nhất ba phần tử; capacity ba giúp `append` dùng lại chỗ dự trữ nếu cần, còn độ dài cuối phản ánh đúng số phần tử được giữ. Nếu tạo `make([]int, len(values))` rồi `append` cho trường hợp lọc, kết quả sẽ có các số 0 ban đầu đứng trước dữ liệu thật. Có thể dùng độ dài cố định với bộ đếm và trả `result[:written]`, nhưng khi phần tử bị bỏ nhiều, cách đó vẫn cấp chỗ cho mọi đầu vào.

Sách so sánh ba cách chuyển một triệu phần tử: bắt đầu từ slice rỗng rồi append mất `49,739,882 ns/op`; cấp capacity trước rồi append mất `13,438,544 ns/op`; tạo đúng độ dài rồi gán index mất `12,800,411 ns/op`. Trong lần đo được in ở sách, cách đầu chậm gần bốn lần; gán index nhanh hơn cách cấp capacity khoảng 4%. Đây là số liệu của một lần benchmark cụ thể, không phải cam kết về máy, phiên bản Go hay dữ liệu khác. Nó cho thấy cấp capacity có thể giảm đáng kể việc tạo và sao chép array; chênh lệch nhỏ hơn giữa `append` và gán index cần được cân với độ dễ đọc.

Một ví dụ ở Pebble làm rõ đánh đổi đó: hàm biết mỗi tombstone đóng góp tối đa hai key, nhưng dùng capacity dự kiến cùng `append` để code dễ theo dõi hơn phép tính index `i*2`. Hàm không nằm trên đường chạy nhạy hiệu năng, nên tác giả chọn cách đơn giản hơn. Khi số phần tử thay đổi theo điều kiện, hoặc tính index làm luồng code khó đọc, đừng đổi sự rõ ràng lấy một cải thiện chưa đo được. Nếu hiệu năng quan trọng, benchmark với dữ liệu và workload của chương trình mình.

## append ghi vào đâu?

Ta quay lại danh sách điểm. Lần này, dùng capacity rõ ràng để kết quả không phụ thuộc cách runtime chọn kích thước khi mở rộng.

```go
scores := make([]int, 3, 5)
copy(scores, []int{10, 20, 30})
firstTwo := scores[:2]

firstTwo = append(firstTwo, 99)
fmt.Println(firstTwo) // [10 20 99]
fmt.Println(scores)   // [10 20 99]
```

`firstTwo` ban đầu có `len=2`, `cap=5`. Khi thêm 99, capacity vẫn đủ nên `append` dùng lại array nền. Phần tử mới nằm ở index 2 tính từ đầu `firstTwo`, cũng chính là vị trí đang chứa 30 của `scores`. Vì vậy, 30 bị thay bằng 99.

| Thời điểm | `scores` | `firstTwo` | Dữ liệu liên quan trong array chung |
| --- | --- | --- | --- |
| Trước append | len 3, cap 5 | len 2, cap 5 | 10, 20, 30 |
| Sau append | len 3, cap 5 | len 3, cap 5 | 10, 20, 99 |

`append` không biết ta muốn giữ nguyên dữ liệu mà slice khác đang nhìn thấy. Nó chỉ làm việc với slice được truyền vào và capacity của slice đó.

Bây giờ chỉ thay giới hạn capacity, giữ cách thêm phần tử như cũ:

```go
scores := []int{10, 20, 30}
firstTwo := scores[:2:2]
firstTwo = append(firstTwo, 99)

fmt.Println(scores)   // [10 20 30]
fmt.Println(firstTwo) // [10 20 99]
```

Cú pháp ba biên `s[low:high:max]` cho `len=high-low` và `cap=max-low`. Với `scores[:2:2]`, cả len và cap đều bằng 2. Thêm phần tử thứ ba vượt capacity, nên `append` cần array mới rồi sao chép hai phần tử cũ sang. Lần ghi 99 diễn ra ở array mới, không thay 30 trong array cũ.

Nhưng việc giới hạn capacity **chưa tạo bản sao ngay lúc cắt slice**. Nếu gán `firstTwo[0] = 77` trước lần append, `scores[0]` vẫn đổi. Cách này buộc lần append vượt capacity tách vùng nền; nó không ngăn sửa các phần tử đang được chia sẻ. Nếu cần độc lập ngay từ đầu, hãy copy dữ liệu.

Khi slice bắt đầu ở giữa array nền, lần cấp array mới chỉ mang theo các phần tử thuộc slice, theo đúng thứ tự của chúng:

```go
base := []int{10, 20, 30, 40}
middle := base[1:3:3] // [20 30], len 2, cap 2
grown := append(middle, 99)

fmt.Println(base)   // [10 20 30 40]
fmt.Println(grown)  // [20 30 99]
```

`middle` bắt đầu ở vị trí chứa 20 và đã dùng hết capacity. Khi `append` cần array mới, nó chép hai phần tử đang có trong `middle` vào đầu array mới; phần tử 10 đứng trước nó trong `base` không được chép. Do đó lần ghi mới không đổi `base`. Hình 3.9 trong sách cho thấy chính ranh giới này.

Ranh giới capacity cũng quan trọng khi nhiều goroutine append: nếu vượt capacity, mỗi lần append có thể tạo array riêng; nếu còn slot trong array đang chia sẻ, hai slice header khác nhau vẫn có thể ghi cùng một ô. Xem [data race do append](/vi/notes/fundamentals/concurrency_race/) để theo dõi cả trường hợp không race lẫn trường hợp race.

## Vì sao hàm phải trả slice sau append?

```go
func addScore(scores []int, value int) []int {
    return append(scores, value)
}

scores := make([]int, 2, 3)
copy(scores, []int{10, 20})
longer := addScore(scores, 30)

fmt.Println(scores)       // [10 20]
fmt.Println(longer)       // [10 20 30]
fmt.Println(scores[:3])   // [10 20 30]
```

Go truyền tham số bằng giá trị. Hàm nhận bản sao của giá trị slice, bao gồm len và cap; bản sao ấy vẫn có thể trỏ tới cùng array với caller. Trong ví dụ, hàm ghi 30 vào array dùng chung, nhưng `len(scores)` ở caller vẫn bằng 2. `longer` giữ slice mà hàm trả về nên có len bằng 3.

Nếu mục tiêu là cập nhật danh sách hiện tại, cách gọi thường là `scores = addScore(scores, 30)`. Giữ kết quả như vậy cũng đúng khi append phải cấp array mới. Chỉ trông chờ tác động lên array cũ sẽ làm hàm có vẻ chạy được khi còn chỗ nhưng sai khi capacity không đủ.

Một hàm chỉ sửa phần tử đã có, chẳng hạn `scores[0] = 99`, có thể làm caller thấy thay đổi mà không trả slice mới. Cần phân biệt sửa dữ liệu nền với thay giá trị slice mà caller đang giữ.

### Truyền slice ngắn hơn vẫn có thể để lộ phần đuôi

Một hàm nhận slice có thể append vào capacity còn trống phía sau `len` mà caller nhìn thấy:

```go
func appendMarker(values []int) {
	_ = append(values, 99)
}

scores := []int{10, 20, 30}
appendMarker(scores[:2])
fmt.Println(scores) // [10 20 99]
```

`scores[:2]` có `len=2`, nhưng capacity vẫn đủ tới phần tử thứ ba. Hàm nhận một bản sao header có cùng array nền, nên `append` ghi 99 vào vị trí đang chứa 30. Bên gọi không nhận header mới, nhưng vẫn nhìn thấy phép ghi qua `scores` vì array cũ đang được dùng chung.

Nếu hàm chỉ được phép append sau hai phần tử đã truyền, có thể giới hạn capacity bằng `scores[:2:2]`. Khi append thêm phần tử, hàm phải dùng array mới. Điều đó chỉ bảo vệ phần đuôi: nếu hàm sửa `values[0]`, caller vẫn thấy thay đổi. Muốn không chia sẻ bất kỳ phần tử nào, hãy tạo bản sao trước khi gọi; cách đó tốn thêm bộ nhớ và công chép.

## Copy để có dữ liệu độc lập

```go
scores := []int{10, 20, 30}
independent := make([]int, 2)
copied := copy(independent, scores[:2])
independent[0] = 99

fmt.Println(copied)      // 2
fmt.Println(scores)      // [10 20 30]
fmt.Println(independent) // [99 20]
```

Lần này `make` tạo vùng chứa riêng, rồi `copy` chép phần tử từ nguồn sang đích. Sửa `independent` không làm đổi `scores` vì hai slice không còn dùng chung array.

`copy` trả số phần tử đã chép, bằng giá trị nhỏ hơn giữa độ dài nguồn và đích. Nó không tự tăng len hoặc cấp thêm chỗ cho đích: copy vào nil slice hay slice có len bằng 0 sẽ chép 0 phần tử, dù slice đích có thể còn capacity.

Thứ tự tham số là `copy(destination, source)`. Hai slice cùng kiểu khiến việc đảo nhầm thường vẫn biên dịch, nhưng khi đó chương trình chép theo hướng ngược lại. Một cách khác là `append([]int(nil), source...)`; cách này tạo slice mới khi nguồn có phần tử. Sách chọn `copy` làm cách dễ nhận ra hơn khi đọc code, dù cần thêm một dòng để tạo đích.

Với `[]int`, sao chép phần tử đủ để sửa các số độc lập. Với `[][]int` hoặc `[]*User`, `copy` chỉ chép các slice hoặc pointer bên trong. Chúng vẫn có thể tham chiếu chung dữ liệu. Cần quyết định độ sâu sao chép theo cấu trúc thật, thay vì mặc định `copy` đã clone toàn bộ đối tượng. [Bài struct](/vi/notes/go/structs/) giải thích cùng vấn đề khi slice nằm trong một field.

## Lọc tại chỗ: dùng lại bộ nhớ cũng là sửa dữ liệu chung

```go
func positiveInPlace(src []int) []int {
    n := 0
    for _, value := range src {
        if value > 0 {
            src[n] = value
            n++
        }
    }
    clear(src[n:])
    return src[:n]
}

values := []int{-1, 2, 0, 3}
alias := values
values = positiveInPlace(values)

fmt.Println(values) // [2 3]
fmt.Println(alias)  // [2 3 0 0]
```

Biến `n` chỉ vị trí ghi tiếp theo. Khi gặp số dương, hàm đưa nó về đầu slice và tăng `n`. Vị trí ghi không vượt vị trí đang đọc, nên phép ghi không làm hỏng phần chưa duyệt. Các số dương giữ nguyên thứ tự tương đối.

Sau vòng lặp, hai số cần giữ nằm ở đầu array. `clear(src[n:])` đưa phần đuôi về zero value; hàm trả slice có len bằng `n`. Caller gán lại vào `values`, còn `alias` vẫn giữ len cũ nên nhìn thấy cả hai số 0 ở đuôi. Đây là lý do API lọc tại chỗ cần nói rõ nó sửa dữ liệu chung.

`clear` có từ Go 1.21. Với `[]int`, nó chỉ xóa giá trị đuôi; khi áp dụng mẫu này cho phần tử có pointer, xóa đuôi còn giúp bỏ các tham chiếu không cần thiết. `clear` không đổi len hoặc cap. Nếu caller cần giữ nguyên dữ liệu đầu vào, hãy tạo slice kết quả riêng thay vì dùng cách lọc này.

Từ Go 1.22, các hàm như `slices.Delete` và `slices.Compact` cũng xóa các phần tử thừa ở đuôi để tránh giữ tham chiếu không còn cần thiết. Chúng vẫn trả về slice có độ dài mới, nên caller phải gán kết quả, chẳng hạn `values = slices.Delete(values, i, j)`. Nếu tự viết hàm xóa hoặc lọc, hãy xác định rõ có cần `clear` phần đuôi hay không. [Bài viết chính thức về các hàm slice tổng quát](https://go.dev/blog/generic-slice-functions) giải thích thay đổi này.

## Một slice ngắn có thể giữ array lớn sống

Giả sử một hàm đọc packet lớn rồi chỉ trả vài byte đầu:

```go
func header() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    return packet[:6]
}
```

Kết quả chỉ có len bằng 6, nhưng vẫn tham chiếu array 8 MiB. Khi caller còn giữ kết quả, array ấy vẫn có thể truy cập được và chưa trở thành rác để GC thu hồi.

Ví dụ trong sách dùng thông điệp dài 1.000.000 byte, trong đó năm byte đầu là loại thông điệp. **msg[:5]** chỉ có **len=5**, nhưng **cap** vẫn là 1.000.000 vì slice bắt đầu từ đầu array. Nếu giữ loại của 1.000 thông điệp, chương trình có thể giữ khoảng 1 GB array chỉ để dùng khoảng 5 KB dữ liệu. Đây là phép tính minh họa dung lượng payload; header, allocator và số đo RSS còn phụ thuộc runtime.

Giới hạn thành `packet[:6:6]` cũng không tách array. Nếu cần giữ header lâu nhưng không cần packet, hãy trả dữ liệu được sao chép:

```go
func headerCopy() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    result := make([]byte, 6)
    copy(result, packet[:6])
    return result
}
```

Bây giờ kết quả không giữ array lớn sống. Điều này không bảo đảm RSS của tiến trình giảm ngay sau khi hàm trả: thời điểm GC, allocator và việc trả bộ nhớ cho hệ điều hành còn ảnh hưởng số đo. Xem [bài garbage collector](/vi/notes/go/garbage_collection/) để phân biệt chúng.

Copy có chi phí, nên cân nhắc theo vòng đời sử dụng: giữ vài byte lâu dài khác với dùng chúng tức thời rồi bỏ.

### Slice rút gọn vẫn có thể giữ các phần tử chứa pointer

Slice chứa struct có field tham chiếu tạo ra một trường hợp khác. Đổi **len** không xóa các field ở những slot đuôi của array nền:

```go
type Foo struct {
    data []byte
}

foos := make([]Foo, 3)
for i := range foos {
    foos[i].data = make([]byte, 1<<10)
}

keep := 2
clear(foos[keep:]) // Xóa các slice header trong phần đuôi trước.
foos = foos[:keep]
fmt.Println(len(foos), cap(foos)) // 2 3
```

Nếu chỉ viết **foos = foos[:keep]**, slice header mới có **len=2**, nhưng array nền vẫn còn slot thứ ba chứa slice header trỏ tới **data**. GC có thể tiếp tục lần theo tham chiếu ấy và giữ mảng byte của phần tử đã bỏ. **clear** đặt các Foo phía sau về zero value, nhờ đó bỏ các tham chiếu không còn cần thiết. Nó không rút ngắn **len**, không giảm **cap**, và vẫn sửa array mà mọi alias đang chia sẻ.

Trong thí nghiệm của sách, 1.000 phần tử mỗi phần tử giữ một mảng byte 1 MiB. Số **Alloc/1024** được in ra là khoảng 83 KB ban đầu, 1.024.072 KB sau khi cấp payload, và vẫn 1.024.072 KB sau khi chỉ giữ hai phần tử rồi chạy GC. Đây là số đo của môi trường trong sách, không phải kết quả cố định của Go hay RSS dự đoán được. Ý nghĩa của phép đo là các slice header còn sót ở phần đuôi giữ những payload kia reachable.

Nếu muốn bỏ cả array **foos** cũ, hãy copy những phần tử cần giữ sang array mới:

```go
kept := make([]Foo, keep)
copy(kept, foos[:keep])
foos = kept
```

Bản copy vẫn giữ payload của hai Foo còn lại; nó chỉ làm cho 998 phần tử bị bỏ không còn nằm trong array được giữ. Copy tốn vùng nhớ mới và công chép theo số phần tử giữ lại. **clear** tốn công theo phần đuôi bị bỏ nhưng giữ lại capacity để tái sử dụng. Chỉ clear khi chương trình sở hữu phần đuôi ấy và các alias khác không cần dữ liệu đó nữa.

## Nil và rỗng: giống khi duyệt, khác khi biểu diễn

```go
var missing []int
nilLiteral := []int(nil)
emptyLiteral := []int{}
emptyMake := make([]int, 0)

fmt.Println(len(missing), len(nilLiteral), len(emptyLiteral), len(emptyMake)) // 0 0 0 0
fmt.Println(missing == nil, nilLiteral == nil, emptyLiteral == nil, emptyMake == nil) // true true false false

missingJSON, _ := json.Marshal(missing)
emptyJSON, _ := json.Marshal(emptyLiteral)
fmt.Println(string(missingJSON)) // null
fmt.Println(string(emptyJSON))   // []
```

Cả bốn slice đều có len bằng 0, duyệt được bằng `range` mà không có lượt lặp nào, và dùng được với `append`. Hai cách đầu tạo nil slice; hai cách sau tạo slice rỗng nhưng khác nil. Không thể so sánh hai slice với nhau bằng `==`; phép so sánh trực tiếp với nil là trường hợp được phép.

Nếu hàm chưa có phần tử nào và hợp đồng không yêu cầu trạng thái rỗng khác biệt, giá trị nil thường là kết quả đơn giản nhất. Nó là zero value của slice và không cần tạo slice rỗng không-nil chỉ để “phòng thủ”. Ngược lại, dùng `[]T{}` hoặc `make([]T, 0)` khi API cần thể hiện rõ “đã có một collection nhưng hiện rỗng”. Hãy kiểm tra quy tắc serializer thực tế trước khi chọn: `encoding/json` và `encoding/json/v2` có mặc định khác nhau ở Go 1.27.

Nếu chỉ cần biết slice có phần tử hay không, hãy kiểm tra `len`:

```go
func hasItems(values []int) bool {
    return len(values) > 0
}

fmt.Println(hasItems(nil))      // false
fmt.Println(hasItems([]int{}))  // false
```

Cả nil slice lẫn slice rỗng đều có len bằng 0, nên điều kiện `values != nil` không trả lời câu hỏi “có phần tử không?”. Chỉ kiểm tra nil khi hợp đồng của hàm cần phân biệt “không được cung cấp” với “được cung cấp nhưng rỗng”.

Một hàm được gọi có thể chủ động trả slice rỗng không-nil dù không tìm thấy phần tử. Kiểm tra nil trong trường hợp đó sẽ chạy nhầm nhánh:

```go
operations := make([]float32, 0) // ví dụ một API trả empty thay vì nil
fmt.Println(operations != nil)   // true: chỉ cho biết slice không-nil
fmt.Println(len(operations) > 0) // false: không có operation nào
```

Nếu không kiểm soát được hàm trả kết quả — chẳng hạn nó thuộc thư viện bên ngoài — kiểm tra `len` là cách hoạt động cho cả nil và empty. Map cũng vậy: để biết map có phần tử không, kiểm tra `len(m)`, không kiểm tra `m != nil`.

Ví dụ trên cần import `encoding/json` và `fmt`, dùng `json.Marshal` trực tiếp với `[]int` nên bỏ qua lỗi cho hai đầu vào cụ thể này. Khi marshal dữ liệu tổng quát, vẫn phải xử lý lỗi. Ở Go 1.27, `encoding/json.Marshal` tiếp tục giữ mặc định tương thích v1: nil slice thành `null`, slice rỗng thành `[]`. Package mới `encoding/json/v2` mặc định mã hóa cả hai thành mảng rỗng; có thể yêu cầu `null` bằng `jsonv2.FormatNilSliceAsNull(true)`:

```go
import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"fmt"
)

var missing []int
empty := []int{}

compat, _ := json.Marshal(missing) // null: encoding/json compatibility behavior
modern, _ := jsonv2.Marshal(missing) // []: encoding/json/v2 default
explicitNull, _ := jsonv2.Marshal(missing, jsonv2.FormatNilSliceAsNull(true)) // null
emptyJSON, _ := jsonv2.Marshal(empty) // []

fmt.Printf("%s %s %s %s\n", compat, modern, explicitNull, emptyJSON)
```

Đoạn so sánh v2 cần Go 1.27 trở lên. Field có `omitempty`, kiểu tự định nghĩa marshaling hoặc các option của package có thể làm thay đổi đầu ra. Chọn theo hợp đồng API và cấu hình encoder thực tế, không dựa vào địa chỉ nội bộ của slice rỗng. Một lint rule đổi `[]T{}` thành nil có thể thay đổi cả phép kiểm tra `s != nil` lẫn JSON đầu ra, nên cần hiểu hợp đồng trước khi áp dụng tự động. [Tài liệu Marshal](https://pkg.go.dev/encoding/json#Marshal), [package `encoding/json/v2`](https://pkg.go.dev/encoding/json/v2) và [Go 1.27 release notes](https://go.dev/doc/go1.27#standard_library) mô tả các quy tắc này.

## So sánh nội dung slice theo hợp đồng cần dùng

Slice không thể so với slice khác bằng `==`, nhưng package chuẩn `slices` có hàm so sánh phần tử. `slices.Equal` yêu cầu phần tử comparable, kiểm tra hai slice có cùng độ dài rồi so theo thứ tự index. Theo hàm này, nil slice và slice rỗng được xem là bằng nhau:

```go
left := []string{"go", "db"}
right := []string{"go", "db"}

fmt.Println(slices.Equal(left, right)) // true
fmt.Println(slices.Equal([]int(nil), []int{})) // true
fmt.Println(slices.Equal([]string{"go", "db"}, []string{"db", "go"})) // false
```

Đoạn này cần import `fmt` và `slices`; `slices.Equal` có từ Go 1.21. Hai slice có cùng phần tử nhưng khác thứ tự vẫn không bằng nhau vì phép so sánh dừng khi gặp cặp phần tử khác đầu tiên. Phần tử float dùng `==`, nên `NaN` không bằng `NaN`. Nếu kiểu phần tử không comparable hoặc ứng dụng cần một nghĩa equality khác, truyền hàm so sánh qua `slices.EqualFunc`:

```go
left := [][]int{{1, 2}}
right := [][]int{{1, 2}}
equalInts := func(a, b []int) bool { return slices.Equal(a, b) }
fmt.Println(slices.EqualFunc(left, right, equalInts)) // true
```

`reflect.DeepEqual` cũng có thể đi đệ quy qua slice lồng nhau, nhưng phân biệt nil với empty; nó còn áp dụng quy tắc identity và các trường hợp như `NaN`. Bài [Struct](/vi/notes/go/structs/) trình bày các giới hạn ấy. Không có một phép so sánh phù hợp cho mọi API: nếu slice đại diện cho tập hợp không thứ tự, hoặc mỗi phần tử chỉ bằng nhau theo một vài field nghiệp vụ, hãy thể hiện quy tắc đó bằng comparator rõ ràng. So sánh nội dung không giống kiểm tra hai slice có cùng array nền.

## Đọc thêm: địa chỉ, kích thước và tăng capacity

Các chi tiết sau hữu ích khi đọc mã hoặc phân tích hiệu năng; chúng không cần thiết để giải thích việc chia sẻ dữ liệu ở trên.

`&array` trỏ tới cả array, còn `&array[0]` trỏ tới phần tử đầu. Chúng có kiểu khác nhau, dù địa chỉ được in ra có thể trùng:

```go
array := [3]int{10, 20, 30}
fmt.Printf("%T %T\n", &array, &array[0]) // *[3]int *int
```

Array rỗng không có phần tử index 0 để lấy địa chỉ. Trên nhiều kiến trúc 64-bit, phần mô tả slice chiếm ba word; đó là chi tiết biểu diễn, không phải hợp đồng để lưu trực tiếp thành định dạng dữ liệu hay tự dựng bằng `unsafe`.

Khi append vượt capacity, đừng tính chính xác cap tiếp theo chỉ bằng quy tắc “gấp đôi”. Trong [mã runtime được đối chiếu ngày 2026-11-08](https://go.dev/src/runtime/slice.go), `nextslicecap` dùng ngưỡng 256 và chuyển dần sang tăng xấp xỉ 1,25 lần ở slice lớn. Số phần tử cần thêm và việc làm tròn cấp phát cũng ảnh hưởng cap thực tế. Chi tiết này có thể thay đổi theo phiên bản; code ứng dụng nên dựa vào việc capacity mới đủ chứa kết quả, không dựa vào một chuỗi cap cố định.

Nếu biết kích thước đầu vào hợp lý, preallocate có thể giảm những lần phải cấp array khác. Dành quá nhiều chỗ lại tăng bộ nhớ giữ lại. Chỉ tối ưu sau khi xác định nhu cầu và chi phí cần giảm.

## Thử dự đoán trước khi xem giải thích

Không cần nhớ địa chỉ cụ thể. Với mỗi câu, hãy xác định slice nào đang chia sẻ array và len/cap nào quyết định thao tác tiếp theo.

**1. Chỉ thay một giới hạn.** Trong ví dụ append có `scores := make([]int, 3, 5)`, nếu đổi `firstTwo := scores[:2]` thành `firstTwo := scores[:2:2]`, giá trị 30 trong `scores` có bị thay không? Vì sao?

**2. Giữ capacity nhưng bỏ độ dài.** Đoạn dưới chép được bao nhiêu phần tử?

```go
source := []int{10, 20}
destination := make([]int, 0, 2)
n := copy(destination, source)
```

**3. Dùng lại hay giữ nguyên?** Bạn cần lọc số dương nhưng vẫn dùng danh sách gốc để ghi log sau đó. Có nên truyền thẳng danh sách vào `positiveInPlace` không? Hãy đề xuất cách giữ nguyên dữ liệu.

**4. Hai collection rỗng có cùng nghĩa không?** Với `slices.Equal`, kết quả của `slices.Equal([]int(nil), []int{})` là gì? Kết quả đó có bắt buộc phải là hợp đồng của API của bạn không?

**Giải thích — đọc sau khi đã thử:**

1. Không. `firstTwo` có cap bằng 2, nên thêm phần tử thứ ba cần array khác. Nếu sửa một trong hai phần tử trước append thì vẫn ảnh hưởng array cũ.
2. `n` bằng 0 vì độ dài đích bằng 0. Muốn chép hai phần tử, tạo đích có len bằng 2 hoặc reslice đích tới len bằng 2 trước khi copy.
3. Không nên nếu muốn giữ nguyên dữ liệu. Có thể copy `[]int` rồi lọc bản sao, hoặc xây slice kết quả riêng. Đáp án cần giải thích được phần dữ liệu nào còn chia sẻ và chi phí cấp phát thêm; không bắt buộc cùng một cách triển khai.
4. Kết quả là `true`, vì `slices.Equal` xem nil và empty slice là bằng nhau. API có thể chọn hợp đồng khác; khi đó cần chuẩn hóa dữ liệu hoặc dùng phép so sánh phù hợp, thay vì dựa vào phép so sánh không nói rõ ý nghĩa.

Điều cần mang sang các bài tiếp theo là cách theo dõi dữ liệu: slice nào đang giữ mô tả riêng, array nào đang dùng chung và thao tác nào làm thay đổi mỗi thứ. Từ đó có thể suy ra kết quả thay vì học thuộc từng đoạn code.

## Tài liệu đối chiếu

- [Go specification: slices](https://go.dev/ref/spec#Slice_types), [slice expressions](https://go.dev/ref/spec#Slice_expressions), [append và copy](https://go.dev/ref/spec#Appending_and_copying_slices) — đối chiếu quy tắc ngôn ngữ.
- *100 Go Mistakes*, Chương 9, mục #69, PDF pp.236–238 — trường hợp hết capacity không race và trường hợp capacity còn dư gây ghi chung array; đọc qua R0229 và R0237.
- [Go Slices: usage and internals](https://go.dev/blog/slices-intro) — mô hình array nền và cách sử dụng slice; bài viết cũ nên không dùng làm cam kết cho thuật toán tăng cap hiện tại.
- [Robust generic functions on slices](https://go.dev/blog/generic-slice-functions) — thay đổi từ Go 1.22 để xóa phần tử thừa ở đuôi trong các hàm xóa/compact của package `slices`.
- [Go 1.21 release notes: clear](https://go.dev/doc/go1.21#language) — thời điểm `clear` được thêm vào ngôn ngữ.
- [Package slices: Equal và EqualFunc](https://pkg.go.dev/slices#Equal) — so sánh theo phần tử, thứ tự và quy tắc nil/empty.
- [Runtime slice.go](https://go.dev/src/runtime/slice.go) — chi tiết triển khai; đối chiếu ngày 2026-11-08.
- [encoding/json.Marshal](https://pkg.go.dev/encoding/json#Marshal) — quy tắc biểu diễn nil và empty slice.
- [Go 1.27 release notes: `encoding/json/v2`](https://go.dev/doc/go1.27#standard_library), [package `encoding/json/v2`](https://pkg.go.dev/encoding/json/v2) — hành vi mặc định và option `FormatNilSliceAsNull`.
- [Go Code Review Comments: Declaring Empty Slices](https://go.dev/wiki/CodeReviewComments#declaring-empty-slices) — mặc định ưu tiên zero-value nil khi nil và empty không cần mang nghĩa riêng.

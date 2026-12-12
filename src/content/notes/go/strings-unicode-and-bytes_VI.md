---
title: "String trong Go: byte, rune và Unicode"
category: "Go"
tags: ["golang", "strings", "unicode", "utf-8"]
description: "Theo dõi byte và rune trong chuỗi tiếng Việt để hiểu indexing, range, Unicode, cắt chuỗi và cách ghép chuỗi an toàn."
updated: 2026-11-28
translationKey: "go/strings-unicode-and-bytes"
---

Một tên như `Hân` có ba phần ta thường gọi là ký tự: `H`, `â` và `n`. Nhưng trong UTF-8, phần `â` cần hai byte. Nếu lấy hai phần tử đầu bằng phép cắt chuỗi, ta có thể nhận được nửa đầu của một ký tự thay vì `Hâ`.

Muốn dự đoán đúng kết quả, ta phải phân biệt ba lớp: **byte** là đơn vị dữ liệu của Go string; **rune** là giá trị Unicode code point được giải mã từ UTF-8; còn một **cụm ký tự người dùng nhìn thấy** có thể chứa một hoặc nhiều code point. Mỗi lớp trả lời một câu hỏi khác nhau.

Các đoạn code dưới đây là ví dụ độc lập. Đặt câu lệnh trong `main` và thêm import tương ứng. Kết quả code được suy luận theo quy tắc Go; bài không chạy lại benchmark. Bảng ở phần #39 ghi số liệu được in trong sách, không phải kết quả đo trên máy này.

## Chuỗi tiếng Việt có thể bị cắt giữa một ký tự

Xét tên `Hân`:

```go
name := "Hân"

fmt.Println(len(name))                    // 4 byte
fmt.Println(utf8.RuneCountInString(name)) // 3 rune

for offset, r := range name {
    fmt.Printf("%d: %U\n", offset, r)
}
// 0: U+0048
// 1: U+00E2
// 3: U+006E
```

Các byte của tên này là:

| Byte offset | Byte | Nội dung được giải mã |
| ---: | --- | --- |
| 0 | `48` | `H`, U+0048 |
| 1 | `c3 a2` | `â`, U+00E2 |
| 3 | `6e` | `n`, U+006E |

`len(name)` đếm bốn byte. `utf8.RuneCountInString` giải mã chúng thành ba rune. Trong vòng `range`, giá trị đầu tiên là **byte offset** nơi rune bắt đầu, nên offset tiếp theo sau `â` là 3 chứ không phải 2.

Thay cách duyệt bằng phép cắt `name[:2]`:

```go
name := "Hân"
byBytes := name[:2]
byRunes := string([]rune(name)[:2])

fmt.Printf("%q, valid UTF-8: %v\n", byBytes, utf8.ValidString(byBytes))
fmt.Printf("%q\n", byRunes)
// "H\xc3", valid UTF-8: false
// "Hâ"
```

`name[:2]` chọn byte offset 0 và 1. Byte ở offset 1 mới là byte mở đầu của encoding cho `â`; byte tiếp theo `a2` bị bỏ lại. Kết quả vẫn là một string hợp lệ theo kiểu dữ liệu Go, nhưng dãy byte của nó không còn là UTF-8 hợp lệ. Ngược lại, `[]rune(name)` giải mã chuỗi thành các code point trước, nên phần tử thứ hai là trọn rune `â`. Cách này phù hợp khi thật sự cần truy cập theo chỉ số rune; nó phải duyệt chuỗi và tạo slice, tốn O(len(name)) thời gian cùng bộ nhớ phụ theo số rune. Nếu chỉ cần một rune, `range` có thể tìm đến offset tương ứng mà không cần tạo cả slice.

Nếu dữ liệu được bảo đảm là ASCII, mỗi ký tự ASCII chiếm đúng một byte, vì vậy byte offset cũng khớp với vị trí ASCII; khi đó `s[i]` cho byte chứa rune ở vị trí `i`. Đừng áp dụng giả định đó cho văn bản UTF-8 tổng quát.

## String là dãy byte bất biến

Trong Go, `string` là một dãy byte có độ dài cố định sau khi được tạo. Ta không thể sửa một byte bên trong string bằng phép gán như với `[]byte`. Kiểu string không tự xác nhận rằng các byte tạo thành UTF-8 hợp lệ; nó cũng có thể chứa dữ liệu nhị phân hoặc một chuỗi byte lỗi.

Trong cách triển khai Go phổ biến, giá trị string được mô hình hóa bằng địa chỉ vùng byte và độ dài. Mô hình này giúp hiểu vì sao substring có thể giữ vùng dữ liệu nguồn lớn còn sống, nhưng layout đó là chi tiết triển khai; chương trình chỉ nên dựa vào hợp đồng string là dãy byte bất biến.

Trong phần lớn chương trình, ta dùng string để biểu diễn văn bản UTF-8. Đây là quy ước hữu ích, nhưng không phải ràng buộc của kiểu. String literal viết trực tiếp trong mã nguồn được mã hóa UTF-8; escape dạng byte như `"\xff"` vẫn có thể tạo một byte không hợp lệ. Khi xử lý nội dung từ file, socket hay input bên ngoài, hãy kiểm tra giả định về encoding ở ranh giới hệ thống nếu ứng dụng phụ thuộc vào văn bản UTF-8.

Ba thao tác cơ bản có nghĩa cụ thể:

- `len(s)` trả số byte.
- `s[i]` trả byte tại byte offset `i`; giá trị có kiểu `byte`.
- `s[low:high]` cắt theo byte offset, với `high` không được vượt quá `len(s)`.

Không thao tác nào trong ba thao tác trên tự tìm ranh giới ký tự Unicode.

## Unicode, UTF-8, byte và rune là các khái niệm khác nhau

Một **bộ ký tự** xác định tập ký tự có thể biểu diễn; **encoding** quy định cách chuyển chúng thành byte. Unicode gán một **code point** cho mỗi giá trị trong bảng mã, chẳng hạn `H` là U+0048 và `â` là U+00E2; UTF-8 là một encoding biến code point thành byte. Với UTF-8 hợp lệ, một code point chiếm từ một đến bốn byte.

Trong Go, `rune` là bí danh của `int32`. Khi một chuỗi UTF-8 được giải mã, mỗi rune chứa giá trị code point. Rune không phải một kiểu ký tự đặc biệt và cũng không lưu byte offset hay cách viết gốc của văn bản.

| Lớp | Ví dụ | Câu hỏi nó trả lời |
| --- | --- | --- |
| Byte | `c3 a2` | Dữ liệu lưu trong string gồm những byte nào? |
| Rune / code point | U+00E2 | UTF-8 này giải mã thành giá trị Unicode nào? |
| Grapheme cluster | `e` + dấu sắc kết hợp | Người dùng thường xem đoạn nào là một đơn vị chữ viết? |

Hai cách viết sau thường hiển thị giống nhau:

```go
composed := "é"         // U+00E9
decomposed := "e\u0301" // U+0065 rồi U+0301

fmt.Println(composed == decomposed) // false
fmt.Println(len(composed))          // 2 byte
fmt.Println(len(decomposed))        // 3 byte
fmt.Println(utf8.RuneCountInString(composed))   // 1 rune
fmt.Println(utf8.RuneCountInString(decomposed)) // 2 rune
```

Phép so sánh string kiểm tra dãy byte, không đo xem hai chuỗi có hình dáng giống nhau trên màn hình hay không. Khi hệ thống cần coi hai dạng Unicode tương đương về chuẩn tắc, chuẩn hóa cả hai về cùng một dạng trước khi so sánh, chẳng hạn NFC:

```go
composed := "é"
decomposed := "e\u0301"
sameCanonicalText :=
    norm.NFC.String(composed) == norm.NFC.String(decomposed)
fmt.Println(sameCanonicalText) // true
```

`norm` thuộc module ngoài `golang.org/x/text`; dự án cần thêm module này trước khi dùng ví dụ.

Chuẩn hóa chỉ giải quyết các dạng Unicode tương đương theo quy tắc chuẩn tắc. Nó không tự giải quyết viết hoa/thường, cách sắp xếp theo ngôn ngữ, ký tự trông gần giống nhau hay mọi quy tắc tìm kiếm. Chỉ chuẩn hóa khi quy tắc của ứng dụng yêu cầu, và áp dụng nhất quán ở nơi so sánh hoặc tạo khóa.

## Một rune không phải lúc nào cũng là một ký tự người dùng nhìn thấy

`[]rune(s)` và `utf8.RuneCountInString(s)` làm việc ở cấp code point đã giải mã. Chúng không đếm grapheme cluster. Ví dụ, chữ `e` theo sau bởi dấu sắc kết hợp có hai rune nhưng thường được đọc như một chữ có dấu. Emoji `👩‍💻` gồm code point cho người phụ nữ, ký tự nối không độ rộng và máy tính; nhiều môi trường hiển thị cả chuỗi như một cụm emoji.

Ranh giới grapheme phụ thuộc các quy tắc phân đoạn Unicode và đôi lúc cách ứng dụng dùng văn bản. Vì vậy, số rune phù hợp để đếm code point hoặc duyệt giá trị Unicode; nó không đủ để cắt văn bản theo vị trí con trỏ trong giao diện, đặt giới hạn độ dài theo ký tự người dùng, hay xóa một emoji hiển thị như một đơn vị. Những thao tác đó cần bộ phân đoạn grapheme theo Unicode Text Segmentation.

## Duyệt chuỗi theo byte hay bằng range?

Dùng vòng lặp chỉ số khi ta muốn xử lý byte, ví dụ phân tích giao thức ASCII hoặc tìm dấu phân cách đã biết là ASCII:

```go
name := "Hân"
for i := 0; i < len(name); i++ {
    fmt.Printf("%d: %02x\n", i, name[i])
}
```

Vòng lặp này chạy bốn lần với `Hân`. Nó không giải mã UTF-8; nếu gặp byte `c3`, nó không tự ghép byte `a2` thành rune `â`.

Một lỗi tinh vi hơn là duyệt bằng `range` nhưng dùng chỉ số đó để lấy lại một byte:

```go
name := "Hân"
for i := range name {
    fmt.Printf("%c", name[i])
}
// HÃn
```

`range` chỉ đưa vị trí bắt đầu của mỗi rune: `0`, `1`, `3`. Đọc `name[i]` lấy byte đầu tiên tại các vị trí đó; với `â`, byte `0xc3` được in như ký tự `Ã`, còn byte tiếp theo `0xa2` không được đọc. Dùng giá trị rune thứ hai của `range` nếu muốn in từng rune.

Dùng `range` khi cần từng rune và byte offset của rune đó:

```go
name := "Hân"
for offset, r := range name {
    fmt.Printf("byte %d: %U\n", offset, r)
}
```

Với `Hân`, nó tạo ba lượt: `(0, 'H')`, `(1, 'â')`, `(3, 'n')`. Nếu chỉ cần rune, có thể bỏ chỉ số bằng `for _, r := range name`. Nếu cần **ordinal index** của rune, tăng một biến đếm riêng; chỉ số do `range` trả về vẫn luôn là byte offset.

Nếu chuỗi chứa UTF-8 không hợp lệ, `range` phát `utf8.RuneError` (`U+FFFD`) cho sequence lỗi và đi tiếp một byte. Với dữ liệu có quy tắc “phải là UTF-8 hợp lệ”, hãy kiểm tra trước thay vì để ký tự thay thế che khuất lỗi:

```go
raw := string([]byte{'A', 0xff, 'B'})
fmt.Println(utf8.ValidString(raw)) // false

for offset, r := range raw {
    fmt.Printf("%d: %U\n", offset, r)
}
// 0: U+0041
// 1: U+FFFD
// 2: U+0042
```

`utf8.RuneCountInString` cũng đếm một byte lỗi như một rune thay thế; nó không phải phép kiểm tra tính hợp lệ. Dùng `utf8.ValidString` khi cần xác nhận encoding.

## Cắt theo byte chỉ an toàn khi biên nằm giữa các rune

Offset byte hữu ích để đọc giao thức hoặc cắt token ở vị trí byte đã biết. **Nếu chuỗi nguồn là UTF-8 hợp lệ**, muốn đoạn không rỗng vẫn hợp lệ sau khi cắt thì hai đầu mút phải nằm ở ranh giới rune. Nếu nguồn đã có byte lỗi, chọn đúng hai biên không thể sửa các byte lỗi còn lại. Offset tùy ý có thể nằm giữa hai byte của cùng một encoding, như `name[:2]` ở ví dụ đầu. Có thể kiểm tra kết quả bằng `utf8.ValidString`, nhưng phép kiểm tra đó không cho biết việc cắt có đúng theo ngữ nghĩa văn bản hay không.

Nếu cần đoạn đầu gồm một số rune, duyệt đến ranh giới rune thứ `n`, hoặc chuyển sang `[]rune` khi kích thước nhỏ và truy cập theo chỉ số là mục tiêu rõ ràng. Nếu cần “số ký tự hiển thị”, dùng phân đoạn grapheme. Ba thao tác này có chi phí và đơn vị khác nhau; đừng thay thế chúng cho nhau.

## TrimRight nhận một tập ký tự; TrimSuffix nhận hậu tố

Hàm trim thường gây lỗi vì hai hàm có tên gần nhau nhưng nhận ý nghĩa đầu vào khác nhau:

```go
s := "123oxo"

fmt.Println(strings.TrimRight(s, "xo"))  // "123"
fmt.Println(strings.TrimSuffix(s, "xo")) // "123o"
```

`TrimRight` xem `"xo"` là **tập rune có thể loại bỏ**. Nó đi từ cuối chuỗi, bỏ `o`, rồi `x`, rồi `o` tiếp theo vì cả ba đều thuộc tập, nên còn `"123"`.

`TrimSuffix` chỉ kiểm tra đúng chuỗi con `"xo"` ở cuối. Chuỗi `"123oxo"` kết thúc bằng `"xo"`, nên bỏ hai rune cuối và còn `"123o"`. Tương tự, `TrimLeft` nhận cutset còn `TrimPrefix` nhận một prefix chính xác; `Trim` bỏ cutset ở cả hai đầu.

Khi muốn bỏ một dấu phân cách hoặc hậu tố cố định, chọn `TrimSuffix`/`TrimPrefix`. Khi muốn bỏ mọi rune thuộc một tập hoặc thỏa predicate, chọn `TrimRight`/`TrimLeft`/`Trim`. Hãy viết input có lặp ký tự ở biên để kiểm tra đúng ý định.

## Ghép nhiều phần mà không sao chép mọi tiền tố

String bất biến nên biểu thức nối tạo một giá trị string mới theo ngữ nghĩa. Khi nối từng mảnh vào kết quả ngày càng dài trong vòng lặp, một cách triển khai phải sao chép các tiền tố lặp lại; tổng lượng dữ liệu có thể tăng gần bậc hai theo số mảnh. Tình huống này khác vài phép nối cố định mà toán tử `+` dễ đọc và thường là lựa chọn tốt.

Với nhiều mảnh, `strings.Builder` gom các lần ghi vào buffer tăng trưởng:

```go
parts := []string{"Xin", " ", "chào", " ", "Hân"}

totalBytes := 0
for _, part := range parts {
    totalBytes += len(part)
}

var b strings.Builder
b.Grow(totalBytes)
for _, part := range parts {
    b.WriteString(part)
}

greeting := b.String()
fmt.Println(greeting) // Xin chào Hân
```

`len(part)` là số byte nên tổng trên là kích thước byte cần ghi. `Grow(n)` bảo đảm còn chỗ cho ít nhất `n` byte tiếp theo mà không phải tăng buffer giữa các lần ghi. Nếu không biết trước tổng kích thước, vẫn dùng được Builder mà không gọi `Grow`; nó sẽ tăng buffer khi cần.

Chọn phương thức ghi theo loại dữ liệu cần nối:

| Dữ liệu | Phương thức |
| --- | --- |
| `[]byte` | `Write(p)` |
| Một byte | `WriteByte(c)` |
| Một rune được mã hóa UTF-8 | `WriteRune(r)` |
| Một string | `WriteString(s)` |

`Builder.WriteString` trả về số byte đã ghi và một giá trị `error` vì phương thức này đáp ứng interface `io.StringWriter`. Riêng `strings.Builder` luôn trả `len(part), nil`, nên có thể gọi nó như một câu lệnh mà không bỏ sót một lỗi có thể xảy ra.

Zero value của Builder dùng được. Không sao chép một Builder sau khi đã ghi vào nó; và vì đây là buffer đang thay đổi, không cho nhiều goroutine ghi đồng thời nếu không có đồng bộ hóa. Với hai hay ba phần cố định, `a + b + c` thường dễ đọc hơn. Chỉ chọn Builder/Grow khi dạng công việc có nhiều lần nối hoặc phép đo cho thấy cấp phát là vấn đề.

### Benchmark trong sách: kết quả phụ thuộc workload

Tác giả so sánh ba cách ghép một slice gồm 1.000 string, mỗi string 1.000 byte: `+=` trong loop, Builder không gọi `Grow`, và Builder được cấp trước tổng số byte. Cột giữa là số lần benchmark lặp (`b.N`), không phải số allocation.

| Cách ghép | Số lần benchmark | Thời gian mỗi lượt |
| --- | ---: | ---: |
| `+=` trong loop | 16 | 72.291.485 ns/op |
| Builder, không `Grow` | 1.188 | 878.962 ns/op |
| Builder với `Grow` | 5.922 | 190.340 ns/op |

Trong phép đo của sách, phiên bản có `Grow` mất ít thời gian hơn khoảng 99% so với `+=` và 78% so với Builder không cấp trước. Đây là một workload và môi trường đo cụ thể, không phải cam kết rằng Builder luôn nhanh hơn đúng tỷ lệ đó. Sách đưa “nối hơn năm string” như một quy tắc kinh nghiệm; hãy xem đó là gợi ý để benchmark, không phải ngưỡng của ngôn ngữ hay thư viện. Với vài phần cố định, ưu tiên cách viết dễ đọc.

## Giữ dữ liệu là byte khi thao tác vốn là thao tác byte

I/O thường trả `[]byte`. Nếu mục tiêu là trim khoảng trắng hoặc tìm chuỗi con, package `bytes` có các phép tương ứng; không cần chuyển qua string rồi quay lại slice chỉ để gọi hàm tương tự. Hai cách dưới đây cho cùng nội dung, nhưng cách thứ hai giữ dữ liệu ở dạng byte trong suốt phép trim:

```go
raw := []byte("  query \n")
throughString := []byte(strings.TrimSpace(string(raw)))
asBytes := bytes.TrimSpace(raw)

fmt.Printf("%q\n", throughString) // "query"
fmt.Printf("%q\n", asBytes)       // "query"
```

Đường đầu chuyển byte thành string, tạo kết quả trim rồi chuyển lại thành byte. Nó có thể tạo thêm bản sao và cấp phát. Compiler có tối ưu cho một số chuyển đổi trong những ngữ cảnh cụ thể, nên không suy ra một số cấp phát cố định chỉ từ cú pháp; đường byte làm rõ ý định và tránh các chuyển đổi không cần thiết ở cấp chương trình.

Package `bytes` cung cấp nhiều phép toán song song với `strings`, nên thường có thể giữ nguyên `[]byte` suốt workflow:

| Thao tác | Với string | Với byte slice |
| --- | --- | --- |
| Trim khoảng trắng | `strings.TrimSpace` | `bytes.TrimSpace` |
| Tìm chuỗi con | `strings.Contains` | `bytes.Contains` |
| Tìm vị trí đầu tiên | `strings.Index` | `bytes.Index` |
| Tách theo dấu phân cách | `strings.Split` | `bytes.Split` |
| Đếm số lần xuất hiện | `strings.Count` | `bytes.Count` |

Đổi kiểu chỉ để gọi một phép toán tương đương tạo thêm công việc và làm mờ quyền sở hữu dữ liệu. Chuyển sang `string` khi nội dung thực sự cần đi qua API nhận string; chuyển ngược khi kết quả cần là byte slice.

Chuyển `[]byte` sang string giữ nội dung quan sát được ngay cả khi slice bị sửa sau đó:

```go
data := []byte{'a', 'b', 'c'}
snapshot := string(data)
data[1] = 'x'
fmt.Printf("%s / %s\n", snapshot, data)
// abc / axc
```

String không đổi thành `axc`; byte slice mới là giá trị đã bị sửa. Compiler có thể tránh một số bản sao trong ngữ cảnh cụ thể, nhưng phải giữ nguyên kết quả quan sát được.

```go
buffer := []byte(" Hân ")
trimmed := bytes.TrimSpace(buffer)

trimmed[0] = 'h'
fmt.Printf("%q\n", buffer) // " hân "
```

`bytes.TrimSpace` trả một subslice của `buffer`; nó không cấp vùng chứa độc lập cho phần đã trim. Sửa `trimmed[0]` vì thế sửa byte tương ứng trong `buffer`. Nếu giữ kết quả lâu hơn buffer nguồn hoặc muốn quyền sở hữu riêng, hãy clone:

```go
owned := bytes.Clone(bytes.TrimSpace(buffer))
```

Chuyển `[]byte` sang string cho ta một string có nội dung tương ứng; string không thể bị thay đổi bởi các phép sửa sau đó lên slice. Chiều `string` sang `[]byte` cho một slice có thể sửa độc lập theo ngữ nghĩa ngôn ngữ. Compiler có thể bỏ một số bản sao trong ngữ cảnh cụ thể, chẳng hạn tra cứu map, nhưng đó là tối ưu của compiler chứ không phải bảo đảm của ngôn ngữ. Hãy chọn kiểu theo quyền sở hữu và thao tác cần làm; chỉ tối ưu chuyển đổi sau khi đo.

## Substring ngắn có thể giữ string nguồn lớn

Một phép cắt string tạo đoạn theo byte offset. Trong triển khai Go hiện hành, substring thường dùng chung vùng byte với string nguồn. Vì vậy, giữ một đoạn nhỏ có thể giữ toàn bộ vùng nguồn lớn còn reachable. Đây là quyết định triển khai, không phải cam kết về cách biểu diễn string trong đặc tả ngôn ngữ.

Giả sử log line dài vài megabyte nhưng chương trình chỉ lưu UUID ASCII dài 36 byte đầu dòng. Nếu UUID sẽ sống lâu hơn dòng log, có thể tách bản sao nhỏ:

```go
func extractID(line string) string {
    // Giả sử định dạng bảo đảm 36 byte đầu là UUID ASCII.
    if len(line) < 36 {
        return ""
    }
    return strings.Clone(line[:36])
}
```

`strings.Clone` (có từ Go 1.18) tạo bản sao string mới; tài liệu package nêu rõ trường hợp giữ substring nhỏ của string lớn. Trước đó, `string([]byte(sub))` thường được dùng để tạo bản sao tách rời, nhưng `strings.Clone` diễn đạt mục đích trực tiếp hơn. Với `[]byte`, `bytes.Clone` làm điều tương tự. Clone có chi phí sao chép và cấp phát; không cần clone mọi substring ngắn. Chỉ tách khi vòng đời dữ liệu cho phép string lớn bị bỏ đi và việc giữ nó là vấn đề đã đo hoặc có cơ sở rõ.

Vì slice string cũng dựa trên byte offset, ví dụ UUID ASCII an toàn với chỉ số 36. Nếu định dạng chứa UTF-8 tùy ý, số 36 byte chưa chắc là biên rune hay ranh giới ký tự.

## Tóm tắt chương: chọn đúng đơn vị và cách giữ dữ liệu

- `rune` chứa một Unicode code point; nó không luôn là một grapheme người dùng nhìn thấy.
- `range` trên string trả byte offset và rune. Dùng giá trị rune để đọc ký tự; chỉ đổi sang `[]rune` khi cần chỉ số rune và chấp nhận bộ nhớ phụ.
- `TrimRight`/`TrimLeft` nhận tập rune; `TrimSuffix`/`TrimPrefix` nhận hậu tố hoặc tiền tố chính xác.
- Nối nhiều mảnh trong loop có thể lặp việc sao chép tiền tố. Builder hỗ trợ gom ghi và `Grow` nhận sức chứa tính bằng byte.
- Khi dữ liệu vốn là `[]byte`, ưu tiên các phép tương ứng của package `bytes`; nhớ rằng nhiều kết quả là subslice dùng chung vùng chứa.
- Substring có thể giữ string nguồn lớn còn sống. Dùng `strings.Clone` khi cần tách vòng đời, không phải mặc định cho mọi đoạn cắt.

## Tự kiểm tra: chọn đúng đơn vị trước khi thao tác

Cho `s := "Hân"`:

1. `len(s)` bằng bao nhiêu? Có bao nhiêu rune?
2. `s[:2]` có phải `"Hâ"` không?
3. Nếu muốn lấy hai code point đầu, nên cắt bằng byte offset nào?
4. Nếu muốn đặt giới hạn cho số ký tự người dùng nhìn thấy, `len` hay `[]rune` đã đủ chưa?

**Lời giải:** `len(s)` là 4 byte, còn `utf8.RuneCountInString(s)` là 3 rune. `s[:2]` cho hai byte đầu: `H` và byte mở đầu `c3` của `â`, nên kết quả không phải UTF-8 hợp lệ. Hai rune đầu kết thúc ở byte offset 3; có thể dùng `string([]rune(s)[:2])` hoặc duyệt đến offset 3. Cả số byte lẫn số rune đều không luôn bằng số grapheme người dùng nhìn thấy, nên giới hạn giao diện cần bộ phân đoạn grapheme.

Trước khi thao tác với string, hãy tự hỏi mình đang làm việc ở lớp nào: byte của giao thức, rune/code point của văn bản, hay grapheme mà người đọc nhìn thấy. Chọn đúng lớp sẽ cho ta chỉ số, hàm và cách kiểm tra đúng.

## Tài liệu đối chiếu

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 5, PDF tr. 133–145.
- [Đặc tả ngôn ngữ Go: string, conversion và range](https://go.dev/ref/spec).
- [Strings, bytes, runes and characters in Go](https://go.dev/blog/strings).
- [Package unicode/utf8](https://pkg.go.dev/unicode/utf8), [package strings](https://pkg.go.dev/strings) và [package bytes](https://pkg.go.dev/bytes).
- [Package io](https://pkg.go.dev/io) và [io.StringWriter](https://pkg.go.dev/io#StringWriter) cho hợp đồng phương thức `WriteString`.
- [Unicode Text Segmentation, UAX #29](https://unicode.org/reports/tr29/).
- [Package golang.org/x/text/unicode/norm](https://pkg.go.dev/golang.org/x/text/unicode/norm) khi cần chuẩn hóa Unicode.
- [Các tối ưu compiler cho string và []byte](https://go.dev/wiki/CompilerOptimizations).

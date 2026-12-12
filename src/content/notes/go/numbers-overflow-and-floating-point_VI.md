---
title: "Số nguyên, số thực và tiền tệ trong Go"
category: "Go"
tags: ["golang", "numbers", "overflow", "floating-point", "money"]
description: "Hiểu miền giá trị, overflow, sai số số thực và cách biểu diễn tiền có quy tắc rõ ràng trong Go."
updated: 2026-11-28
translationKey: "go/numbers-overflow-and-floating-point"
---

Một đơn hàng có giá 12,50 USD, mua ba món và cộng thêm 7,25 USD phí giao hàng. Ta muốn tổng là 44,75 USD. Lưu bằng số thực có thể khiến kết quả lệch một lượng nhỏ; lưu bằng số nguyên vẫn có thể tràn khi nhân. Muốn chọn đúng cách biểu diễn, ta phải biết giá trị lớn đến đâu, đơn vị nào cần chính xác và chương trình cần làm gì khi kết quả không vừa kiểu.

Bài này đi từ cách Go biểu diễn số đến overflow, sai số số thực và phép tính tiền. “Dùng số nguyên cho tiền” chỉ an toàn khi đơn vị, giới hạn và quy tắc làm tròn cũng được xác định. Các đoạn mã là ví dụ để suy luận, chưa được chạy.

## Một con số phải giữ được điều gì?

Kiểu dữ liệu quyết định những giá trị có thể lưu, điều xảy ra ở sát giới hạn và sai số có được chấp nhận hay không.

| Dữ liệu | Câu hỏi cần chốt | Cách biểu diễn thường gặp |
| --- | --- | --- |
| Số lượng, chỉ số, bộ đếm | Miền nhỏ nhất/lớn nhất là gì? Có thể âm không? | <code>int</code>, hoặc kiểu độ rộng cố định nếu hợp đồng cần |
| Đo đạc, mô phỏng, xác suất | Sai số tối đa nào chấp nhận được? | <code>float64</code> hoặc kiểu số thực phù hợp |
| Tiền, điểm, số lượng theo bước cố định | Đơn vị nhỏ nhất là gì? Làm tròn ở đâu? | Số nguyên theo đơn vị nhỏ nhất hoặc số thập phân có chính sách rõ |

Không có kiểu số tốt nhất cho mọi bài toán. Chọn kiểu trước khi xác định miền và hợp đồng thường chỉ đẩy lỗi sang nơi khó thấy hơn.

## Đọc đúng hệ cơ số của literal

Trong Go, <code>010</code> không phải số thập phân mười. Số nguyên bắt đầu bằng <code>0</code> là bát phân, nên <code>010</code> bằng 8; vì vậy <code>100 + 010</code> bằng 108.

Bát phân hữu ích khi nhóm bit có ý nghĩa, chẳng hạn quyền tệp Unix. Viết cơ số rõ ràng:

```go
permission := 0o644 // bát phân tường minh
decimalTen := 10
decimalEight := 0o10
```

Tiền tố <code>0o</code> là cơ số 8, <code>0b</code> là cơ số 2, <code>0x</code> là cơ số 16. Dấu gạch dưới chia nhóm chữ số, như <code>1_000_000</code>. Các dạng tiền tố này và dấu gạch dưới được hỗ trợ từ Go 1.13. Đặc tả cũng cho phép viết <code>0O</code> với chữ O hoa, nhưng nên dùng chữ o thường để tránh nhầm với số 0. Dùng dạng thập phân cho giá trị thường; dùng cơ số khác khi ý nghĩa của bit hoặc giao thức giúp code dễ đọc hơn.

Go còn có literal số phức như <code>3i</code>. Hậu tố <code>i</code> tạo phần ảo của một hằng số phức, không phải một hệ cơ số khác; phần số đứng trước vẫn tuân theo quy tắc literal tương ứng.

## Độ rộng quyết định miền giá trị

Các kiểu số nguyên độ rộng cố định có miền như sau:

| Độ rộng | Có dấu | Không dấu |
| --- | --- | --- |
| 8 bit | <code>int8</code>: −128 đến 127 | <code>uint8</code>: 0 đến 255 |
| 16 bit | <code>int16</code>: −32.768 đến 32.767 | <code>uint16</code>: 0 đến 65.535 |
| 32 bit | <code>int32</code>: −2.147.483.648 đến 2.147.483.647 | <code>uint32</code>: 0 đến 4.294.967.295 |
| 64 bit | <code>int64</code>: −9.223.372.036.854.775.808 đến 9.223.372.036.854.775.807 | <code>uint64</code>: 0 đến 18.446.744.073.709.551.615 |

<code>int</code> và <code>uint</code> phụ thuộc kiến trúc: thường 32 bit trên hệ 32 bit và 64 bit trên hệ 64 bit. Chúng phù hợp với chỉ số, kích thước mà API Go định nghĩa là <code>int</code>. Nếu dữ liệu được ghi vào định dạng tệp, gửi qua giao thức hoặc cần cùng miền trên mọi kiến trúc, chọn kiểu có độ rộng khớp hợp đồng, như <code>int64</code> hoặc <code>uint32</code>.

Đừng chọn <code>uint</code> chỉ vì giá trị “không âm”. Phép trừ, sentinel âm và chuyển đổi signed/unsigned có thể làm code khó hiểu. Dùng unsigned khi miền không âm có ích cho hợp đồng, thường gặp trong thao tác bit và giao thức.

## Hằng số chính xác đến lúc cần kiểu cụ thể

Hằng số số có thể chưa mang kiểu ngay khi khai báo. Hằng số chưa định kiểu được giữ chính xác đến khi ngữ cảnh cần kiểu cụ thể. Vì vậy, giá trị không vừa <code>int8</code> bị từ chối lúc biên dịch:

```go
const tooLarge int8 = 128 // lỗi biên dịch
```

Biến chạy theo quy tắc khác. Tăng biến <code>int8</code> đang bằng 127 vẫn chạy và tràn theo biểu diễn kiểu. Kiểm tra lúc biên dịch không thay cho kiểm tra đầu vào hay kết quả runtime.

Ép kiểu cũng không báo rằng dữ liệu bị mất. Chuyển số nguyên sang kiểu hẹp hơn cắt các bit không vừa. Chuyển số thực sang số nguyên bỏ phần lẻ về phía 0: <code>int(3.9)</code> thành 3, <code>int(-3.9)</code> thành -3. Nếu kết quả không vừa kiểu đích, giá trị chuyển đổi có thể phụ thuộc implementation; Go không trả tín hiệu overflow. Hãy kiểm tra miền, phần lẻ và các giá trị NaN/Inf trước khi chuyển.

## Overflow khi chạy không tự làm chương trình dừng

Overflow xảy ra khi kết quả toán học nằm ngoài miền kiểu. Go không tự panic vì overflow số nguyên runtime.

Với unsigned độ rộng <code>n</code>, cộng, trừ, nhân và dịch được tính modulo <code>2ⁿ</code>; bit cao bị bỏ. Nếu biến <code>uint8</code> bằng 255 rồi tăng 1, nó quay về 0.

Với số nguyên có dấu, Go định nghĩa kết quả theo biểu diễn bù hai và toán hạng. Nếu biến <code>int8</code> bằng 127 rồi tăng 1, nó thành <code>-128</code>; kết quả tồn tại và chương trình tiếp tục. Có thể nhìn thấy hiện tượng qua bit:

```text
 127  = 0111_1111
+  1  = 0000_0001
       -----------
-128  = 1000_0000
```

Runtime không tự báo tổng tiền, bộ đếm hay kích thước đã vượt miền.

Hằng số được tính chính xác và bị từ chối nếu không biểu diễn được bằng kiểu đích. Hãy phân biệt <code>const n int8 = 127 + 1</code> (không biên dịch) với <code>n := int8(127); n++</code> (chạy và tràn thành -128).

## Kiểm tra cộng, trừ và tăng trước khi thực hiện

So sánh toán hạng với giới hạn trước khi cộng hoặc trừ:

```go
package arithmetic

import "math"

func addInt64(a, b int64) (int64, bool) {
	if b > 0 && a > math.MaxInt64-b {
		return 0, false
	}
	if b < 0 && a < math.MinInt64-b {
		return 0, false
	}
	return a + b, true
}

func subtractInt64(a, b int64) (int64, bool) {
	if b < 0 && a > math.MaxInt64+b {
		return 0, false
	}
	if b > 0 && a < math.MinInt64+b {
		return 0, false
	}
	return a - b, true
}
```

Mỗi nhánh chỉ tính ngưỡng khi phép tính ngưỡng còn nằm trong miền <code>int64</code>. Kiểm tra tăng một đơn vị bằng cách gọi phép cộng với <code>b = 1</code>. Khi vượt miền, caller quyết định trả lỗi, từ chối giao dịch hay xử lý theo chính sách hệ thống. Điều kiện <code>a+b &lt; a</code> không bao phủ mọi trường hợp signed; hãy dùng điều kiện suy ra từ miền giá trị.

## Phép nhân cần xét miền đầu vào

Nếu nghiệp vụ giới hạn hai đầu vào không âm, như giá mỗi món và số lượng, có thể kiểm tra bằng phép chia trước khi nhân:

```go
func multiplyNonNegativeInt64(a, b int64) (int64, bool) {
	if a < 0 || b < 0 {
		return 0, false
	}
	if b != 0 && a > math.MaxInt64/b {
		return 0, false
	}
	return a * b, true
}
```

Điều kiện này chỉ đúng với đầu vào không âm; signed tổng quát cần xét cả dấu và giá trị nhỏ nhất <code>math.MinInt64</code>. Ta có thể kiểm tra từng trường hợp dấu, tính tích trung gian bằng <code>math/big</code> rồi xác nhận vừa <code>int64</code>, hoặc giới hạn hàm theo miền nghiệp vụ. Với phép nhân unsigned cần toàn bộ tích, <code>math/bits.Mul64</code> trả hai nửa của tích 128 bit; nửa cao khác 0 nghĩa là tích không vừa <code>uint64</code>.

## Số thực là các giá trị gần đúng

<code>float32</code> và <code>float64</code> tuân theo IEEE 754 và dùng hữu hạn bit cho dấu, phần định trị, số mũ. Có vô hạn số thực nên nhiều số thập phân phải được làm tròn về giá trị nhị phân gần nhất.

Hình 3.1 trong sách tách một giá trị <code>float32</code> thành 1 bit dấu, 8 bit số mũ và 23 bit phần phân số được lưu. Với số chuẩn hóa, bit 1 đứng đầu phần định trị được ngầm hiểu nên độ chính xác có 24 bit nhị phân có nghĩa. Trong ví dụ, trường số mũ <code>01111111</code> có giá trị 127; trừ độ lệch 127 của <code>float32</code> thì số mũ thực là 0, tức nhân với <code>2⁰</code>. Vì vậy <code>1.0001</code> được lưu gần nhất thành khoảng <code>1.000100016593933</code>, không phải đúng giá trị thập phân ban đầu. Hình này giúp thấy vì sao thêm chữ số thập phân khi in không thể khôi phục phần đã mất lúc biểu diễn.

<code>0.5</code> chính xác vì bằng <code>1/2</code>; <code>0.1</code> không có biểu diễn nhị phân hữu hạn. Vì vậy tổng sau có thể gần 0.3 nhưng không bằng chính xác literal đó:

```go
sum := 0.1 + 0.2
fmt.Println(sum == 0.3) // false với các giá trị float64 này
```

Chuyển <code>float32</code> sang <code>float64</code> thường tăng độ chính xác và miền biểu diễn, nhưng không làm các phân số thập phân khó biểu diễn trở nên chính xác. In ít chữ số hơn chỉ đổi hiển thị.

## Sai số có thể tích lũy và phụ thuộc thứ tự

Mỗi chuyển đổi và phép toán số thực có thể làm tròn. Chuỗi phép tính dài tích lũy sai số; thứ tự phép toán có thể làm thay đổi thông tin còn lại:

```go
large := 1e16
first := (large + -large) + 1
second := large + (-large + 1)
```

<code>first</code> bằng 1. Trong <code>second</code>, <code>-large + 1</code> quá nhỏ so với <code>large</code>; sau làm tròn nó có thể thành <code>-large</code>, khiến kết quả cuối bằng 0. Hai biểu thức bằng nhau trong số học thực nhưng không nhất thiết trong floating point.

Sách minh họa cùng vấn đề bằng cách cộng lặp <code>1.0001</code> vào giá trị bắt đầu <code>10_000</code>, rồi so với cách cộng các số nhỏ trước và chỉ cộng <code>10_000</code> một lần ở cuối. Trong lần chạy x86 được in ở sách, cách thứ hai gần kết quả chính xác hơn với các số vòng lặp 10, 1.000 và 1.000.000; sai số vẫn tăng theo số phép tính. Các chữ số cụ thể là kết quả của lần chạy đó, không phải đầu ra được bảo đảm giống nhau trên mọi kiến trúc và toolchain. Bài học là khi một số nhỏ được cộng nhiều lần vào tổng lớn, các bit thấp có thể bị làm tròn mất.

Hãy xét độ lớn và thứ tự phép tính như sách khuyến nghị, nhưng “luôn nhân và chia trước” không phải luật chung. Chọn công thức dựa trên phân tích sai số, miền dữ liệu và phép đo. Go còn cho phép gộp một số phép toán thành fused operation; nếu điểm làm tròn quan trọng, hãy thể hiện nó bằng chuyển đổi hoặc kiểu phù hợp.

Số thực có <code>+Inf</code>, <code>-Inf</code> và <code>NaN</code>. <code>NaN</code> không bằng chính nó: <code>x == x</code> là false nếu <code>x</code> là NaN. Đặc tả Go để implementation quyết định phép chia số thực cho 0 có panic lúc chạy hay không. Nếu phép toán trả kết quả theo IEEE 754, số khác 0 chia 0 cho vô cực có dấu, còn <code>0/0</code> cho <code>NaN</code>. Hãy quyết định cách xử lý giá trị không hữu hạn trước khi so sánh hay xuất số đo.

## So sánh gần đúng theo sai số cho phép

<code>==</code> phù hợp khi cần cùng giá trị biểu diễn hoặc hợp đồng bảo đảm phép tính chính xác. Với đo đạc, câu hỏi thường là hai kết quả có đủ gần nhau không. Có thể kết hợp sai số tuyệt đối và tương đối:

```go
func nearlyEqual(a, b, absTol, relTol float64) bool {
	if math.IsNaN(a) || math.IsNaN(b) {
		return false
	}
	if a == b { // gồm cùng vô cực và hai dạng zero
		return true
	}
	if math.IsInf(a, 0) || math.IsInf(b, 0) {
		return false
	}
	difference := math.Abs(a - b)
	scale := math.Max(math.Abs(a), math.Abs(b))
	return difference <= math.Max(absTol, relTol*scale)
}
```

Hàm giả định <code>absTol</code> và <code>relTol</code> không âm. Sai số tuyệt đối hữu ích gần 0; sai số tương đối tính theo quy mô giá trị. Caller phải chọn tolerance theo đơn vị và sai số nghiệp vụ; không có epsilon đúng cho mọi thang đo. Với tiền cần chính xác đến đơn vị nhỏ nhất, đừng dùng tolerance để che sai số biểu diễn.

## Ví dụ TDD dùng float64 để diễn tả phần lẻ

Trong *Learning Test-Driven Development*, phép chia <code>4002 KRW / 4 = 1000.5 KRW</code> làm lộ giới hạn của trường <code>int</code>: nó không giữ được phần thập phân. Ví dụ Go đổi trường <code>amount</code> sang <code>float64</code>, rồi đổi multiplier và divisor từ <code>int</code> sang <code>float64</code> để phép toán cùng kiểu. Các test trước đó dùng định dạng <code>%d</code> cũng phải sửa vì <code>amount</code> giờ là số thực.

Đây là một bước trong bài tập TDD để diễn tả kết quả phân số. Nó không xác lập rằng KRW trong sản phẩm thật chấp nhận nửa đơn vị, cũng không phải khuyến nghị lưu mọi khoản tiền bằng float. Phần helper so sánh và loại bỏ test trùng trong chương được ghi nhận ở các bài về TDD và thiết kế test.

## Quy tắc làm tròn thuộc về nghiệp vụ

Chuyển <code>float64</code> sang số nguyên bỏ phần lẻ về phía 0. Chia số nguyên cũng bỏ phần dư: <code>1001 / 3</code> cho thương 333 và dư 2. Phép tính không biết nên phân hai đơn vị còn lại cho ai.

Khi chia tiền, ta phải chọn làm tròn lên, xuống, đến gần nhất hoặc phân phần dư theo thứ tự ổn định. Cũng cần chọn làm tròn từng dòng hay tổng cuối và xử lý trường hợp nằm giữa hai đơn vị. Đây là hợp đồng nghiệp vụ, không nên là hệ quả ngầm của kiểu dữ liệu.

## Lưu tiền theo đơn vị nhỏ nhất

Khoản tiền cần chính xác đến đơn vị nhỏ nhất thường được lưu bằng số nguyên thay cho binary float. Ví dụ, 12,50 USD thành 1.250 cent. Không giả định mọi đồng tiền có hai chữ số thập phân; đơn vị và scale phải theo quy tắc tiền tệ ứng dụng hỗ trợ.

Model chỉ giữ dữ liệu; phép tính nằm trong hàm nghiệp vụ:

```go
type Money struct {
	Currency   string
	MinorUnits int64
}

func orderTotal(unitPrice, shipping Money, quantity int64) (Money, bool) {
	if unitPrice.Currency != shipping.Currency ||
		unitPrice.MinorUnits < 0 ||
		shipping.MinorUnits < 0 ||
		quantity < 0 {
		return Money{}, false
	}
	items, ok := multiplyNonNegativeInt64(unitPrice.MinorUnits, quantity)
	if !ok {
		return Money{}, false
	}
	total, ok := addInt64(items, shipping.MinorUnits)
	if !ok {
		return Money{}, false
	}
	return Money{Currency: unitPrice.Currency, MinorUnits: total}, true
}
```

Giá 1.250 cent, số lượng 3, phí giao hàng 725 cent cho tổng 4.475 cent, tức 44,75 USD. Hàm từ chối currency khác nhau và báo thất bại nếu số lượng âm hoặc phép tính vượt <code>int64</code>. Ứng dụng thật nên trả lỗi có ý nghĩa để phân biệt dữ liệu sai với overflow.

Nếu đổi số lượng thành <code>math.MaxInt64</code>, tích không vừa <code>int64</code>; hàm dừng thay vì tạo số âm trông có vẻ hợp lệ. Lưu theo đơn vị nhỏ nhất vẫn cần kiểm tra overflow.

## Fixed-point chính xác ở đơn vị nào?

Lưu cent là fixed-point: giữ số nguyên <code>1250</code> và hiểu theo scale 2 thành 12,50. Cộng đơn vị nhỏ nhất không gặp sai số phân số nhị phân, nhưng scale phải rõ, miền <code>int64</code> hữu hạn và tích trung gian vẫn có thể overflow.

Chia 1.001 đơn vị nhỏ nhất cho 3 không thể tạo ba số nguyên bằng nhau. Phải giữ thương và phần dư rồi phân bổ theo chính sách. Tính thuế theo tỷ lệ cũng cần scale thống nhất, kiểm tra tích trung gian và quy định bước làm tròn.

Khi cần phân số chính xác qua nhiều phép tính, <code>math/big.Rat</code> giữ tử và mẫu nguyên lớn chính xác, nhưng mẫu số có thể tăng và kết quả cuối vẫn cần làm tròn khi đổi về đơn vị tiền. <code>math/big.Float</code> có độ chính xác tùy chọn nhưng vẫn là binary floating point; nó không tự trở thành số thập phân tiền tệ.

## Theo dấu một đơn hàng

1. Giá mỗi món: 1.250 cent USD.
2. Số lượng 3 tạo tích 3.750 cent; kiểm tra overflow trước khi nhân.
3. Phí giao hàng: 725 cent USD.
4. Cùng currency nên cộng bằng <code>addInt64</code>, được 4.475 cent.
5. Khi hiển thị, định dạng theo scale USD thành 44,75 USD; không đổi giá trị lưu thành <code>float64</code> chỉ để in.
6. Nếu số lượng làm tích vượt <code>math.MaxInt64</code>, dừng và báo lỗi.

Nếu phí giao hàng là EUR, không thể cộng chỉ vì cả hai đều là số nguyên. Cần tỷ giá, thời điểm áp dụng, nguồn tỷ giá và quy tắc làm tròn; chuyển đổi tiền tệ là thao tác nghiệp vụ riêng.

## Tự kiểm tra

**Vì sao <code>sum == 0.3</code> sau phép cộng <code>0.1 + 0.2</code> có thể sai?** Vì <code>float64</code> giữ các giá trị nhị phân hữu hạn, còn 0.1 và 0.2 không có biểu diễn nhị phân hữu hạn. Tổng đã làm tròn có thể gần 0.3 nhưng khác literal <code>0.3</code>. Với đo đạc, so sánh theo sai số đã chọn; với tiền, dùng đơn vị nhỏ nhất hoặc decimal kèm chính sách làm tròn.

**Khi nào <code>int64</code> theo đơn vị nhỏ nhất chưa đủ?** Khi tổng hoặc tích trung gian có thể vượt miền, khi cần giữ phân số nhỏ hơn đơn vị tiền hoặc khi quy tắc cần độ chính xác thập phân qua nhiều bước. Xác định miền và làm tròn trước, rồi chọn số học độ chính xác tùy ý hoặc kiểu decimal phù hợp.

## Tài liệu đối chiếu

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 3, mục #17 “Creating confusion with octal literals”, #18 “Neglecting integer overflows” và #19 “Not understanding floating points”, PDF tr. 76–84. Nội dung giữ cơ chế và ví dụ cốt lõi, đồng thời đối chiếu đặc tả hiện hành.
- James W. Grenning, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, chương 2 “Multicurrency Money”, PDF tr. 61–74. Ví dụ Go dùng <code>float64</code> để biểu diễn 1000.5 trong bài TDD; đó không phải khuyến nghị lưu tiền thật bằng số thực.
- [Go specification: numeric types](https://go.dev/ref/spec#Numeric_types), [integer literals](https://go.dev/ref/spec#Integer_literals), [integer overflow](https://go.dev/ref/spec#Integer_overflow), [floating-point operators](https://go.dev/ref/spec#Floating_point_operators), [numeric conversions](https://go.dev/ref/spec#Conversions).
- [Go <code>math</code> package](https://pkg.go.dev/math), [<code>math/bits</code>](https://pkg.go.dev/math/bits), [<code>math/big</code>](https://pkg.go.dev/math/big).

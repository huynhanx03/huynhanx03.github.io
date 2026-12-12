---
title: "Điều khiển luồng: lần theo nhánh rẽ và từng lượt lặp"
category: "Go"
tags: ["golang", "basics", "flow-control", "loops"]
description: "Theo dõi if, switch, for và range để biết nhánh nào chạy, vòng lặp dừng ở đâu và biến nào được dùng lại hoặc tạo mới."
updated: 2026-11-28
translationKey: "go/flow"
---

Một chuỗi `"8080"` có thể trở thành số cổng hợp lệ; `"abc"` không đọc được thành số; `"70000"` đọc được nhưng nằm ngoài miền cho phép. Ba đường đi này cần những điều kiện khác nhau. Điều khiển luồng giúp diễn đạt khi nào tiếp tục, khi nào chọn một nhánh khác và khi nào dừng hẳn.

Bài này giả định bạn đã biết [biến, kiểu và block](/vi/notes/go/variables/). Các đoạn code độc lập: khai báo hàm ở phạm vi package, đặt câu lệnh trong hàm và thêm import được nêu gần ví dụ. Output trong comment là kết quả dự kiến.

## if: kiểm tra một điều kiện, giới hạn một biến

Điều kiện của `if` phải có kiểu boolean. Không dùng số 0 hay chuỗi rỗng thay cho `false`, và không cần ngoặc tròn bao điều kiện.

```go
items := []string{"book", "pen"}
if value := len(items); value == 0 {
    fmt.Println("empty")
} else {
    fmt.Println(value) // 2
}
// value is not in scope here.
```

Phần trước dấu `;` chạy một lần trước khi xét điều kiện. Vì có hai phần tử, `value == 0` là false và chương trình chạy nhánh `else`. `value` chỉ được dùng trong toàn bộ câu `if`, gồm các nhánh `else if` và `else` tương ứng, rồi hết phạm vi. Đặt biến ở đây diễn đạt rằng nó chỉ phục vụ quyết định này.

Nếu phần khởi tạo cần nhiều bước, hãy viết trước `if` để mạch xử lý dễ đọc. `else` cần đặt trên cùng dòng với `}` trước nó: quy tắc chèn dấu chấm phẩy của Go khiến cách xuống dòng khác có thể không còn là một câu `if` hợp lệ.

## Dừng sớm để đường đi thành công rõ ràng

Ta hiện thực ba trường hợp của số cổng bằng một hàm. Cú pháp trả nhiều kết quả sẽ được giải thích trong [bài hàm](/vi/notes/go/functions/); ở đây, hãy theo thời điểm hàm kết thúc.

```go
func parsePort(raw string) (int, error) {
    port, err := strconv.Atoi(raw)
    if err != nil {
        return 0, fmt.Errorf("parse port: %w", err)
    }
    if port < 1 || port > 65535 {
        return 0, fmt.Errorf("port outside range: %d", port)
    }
    return port, nil
}
```

Ví dụ cần `strconv` và `fmt`. Với `"abc"`, `Atoi` trả lỗi và câu `return` đầu kết thúc hàm; phép kiểm tra miền giá trị không chạy. Với `"70000"`, chuyển đổi thành công nhưng điều kiện thứ hai đúng, nên hàm kết thúc với lỗi miền giá trị. Với `"8080"`, cả hai nhánh lỗi đều bị bỏ qua và hàm trả `(8080, nil)`.

Điều kiện `port < 1 || port > 65535` ghép hai trường hợp không hợp lệ bằng OR. Chính sách ví dụ chủ động loại cổng 0; trong một số API, cổng 0 mang ý nghĩa khác, nên cần đổi hợp đồng nếu muốn hỗ trợ nó. Chuyển được sang `int` chỉ xác nhận dạng số, chưa xác nhận ý nghĩa nghiệp vụ.

Mỗi nhánh lỗi dừng ngay khiến đường đi thành công còn lại đọc từ trên xuống. Không cần thêm một tầng `else` để bao toàn bộ phần xử lý sau mỗi `return`.

Cùng lựa chọn này hiện rõ hơn nếu so hai cách viết cùng một quy tắc: chỉ cho phép xuất bản khi tài khoản đang hoạt động, người dùng có quyền và bản nháp đã sẵn sàng.

```go
func canPublishNested(active, allowed, ready bool) bool {
	if active {
		if allowed {
			if ready {
				return true
			}
		}
	}
	return false
}
```

Trong bản này, mỗi điều kiện đúng mới cho phép đi sâu thêm một tầng. Khi một điều kiện sai, luồng rơi xuống cuối hàm và trả `false`; muốn thấy đường thành công, người đọc phải lần qua cả ba tầng.

```go
func canPublish(active, allowed, ready bool) bool {
	if !active {
		return false
	}
	if !allowed {
		return false
	}
	if !ready {
		return false
	}
	return true
}
```

Hai hàm có cùng hợp đồng: kết quả chỉ là `true` khi cả ba đầu vào đều `true`. Bản thứ hai trả về ngay tại điều kiện không đạt, nên phần cuối hàm chính là đường thành công. Đây là lý do guard clause thường làm hàm ít lồng hơn; nó không đổi quy tắc nghiệp vụ. Thứ tự kiểm tra vẫn có ý nghĩa nếu mỗi lỗi có thông báo riêng hoặc phép kiểm tra có tác dụng phụ. Giữ block lồng nhau khi nó thể hiện một phạm vi thật sự, chẳng hạn một thao tác chỉ có ý nghĩa bên trong một nhánh.

Chương 2 của *100 Go Mistakes* minh họa thêm bằng hàm `join`: kiểm tra hai chuỗi đầu vào, gọi hàm ghép có thể trả lỗi, rồi giới hạn chiều dài kết quả. Bản lồng nhiều tầng vẫn có thể đúng, nhưng người đọc phải giữ nhiều điều kiện cha trong đầu để biết đường chạy. Bản phẳng đưa lỗi lên đầu và để luồng thành công đi thẳng xuống. Đây là cách giảm tải nhận thức khi các nhánh thật sự kết thúc hàm, không phải yêu cầu xóa mọi `else` hay mọi block lồng nhau.

## switch: chỉ một case khớp được chọn

Khi nhiều nhánh xét cùng một giá trị, `switch` giúp nhìn thấy các lựa chọn cạnh nhau:

```go
switch os := runtime.GOOS; os {
case "darwin", "linux":
    fmt.Println("Unix-like")
default:
    fmt.Println(os)
}
```

Import `runtime` và `fmt`. Phần khởi tạo đặt tên `os` cho chuỗi hệ điều hành; đây là biến cục bộ, không phải package `os`. Nếu giá trị là `"darwin"` hoặc `"linux"`, cùng một thân case chạy. Các hệ khác đi vào `default`. Không có output cố định độc lập với hệ đang chạy.

Expression switch chọn case khớp đầu tiên và tự kết thúc sau case đó; không cần `break` ở cuối từng case. Các phép so sánh phải hợp lệ theo quy tắc kiểu và equality. Chẳng hạn, không dùng slice làm biểu thức switch thông thường để so hai slice với nhau.

Có thể bỏ biểu thức sau `switch` để xét các điều kiện khác nhau, tương đương `switch true`:

```go
hour := 10
switch {
case hour < 12:
    fmt.Println("morning")
case hour < 17:
    fmt.Println("afternoon")
default:
    fmt.Println("evening")
}
```

10 thỏa cả hai điều kiện đầu, nhưng chỉ `morning` được in vì case đầu tiên thắng. Đảo hai case sẽ làm 10 đi vào `afternoon`; thứ tự là một phần của logic. Ví dụ giả định `hour` đã nằm trong 0–23, chưa kiểm tra đầu vào ngoài miền đó.

`fallthrough` là ngoại lệ tường minh: sau khi chạy case hiện tại, nó chạy thân case kế tiếp mà không kiểm tra điều kiện của case ấy. Nếu chỉ muốn nhiều giá trị có chung xử lý, nhóm chúng trong cùng `case` thường rõ hơn. **Type switch** xét kiểu động của interface và có quy tắc riêng; không dùng `fallthrough` trong type switch.

## for: theo dõi khởi tạo, điều kiện và bước tiếp theo

Go dùng `for` cho cả lặp theo bộ đếm, lặp theo điều kiện và lặp không có điều kiện:

```go
for i := 0; i < 3; i++ {
    fmt.Println(i)
}
// 0
// 1
// 2

sum := 1
for sum < 16 {
    sum *= 2
}
fmt.Println(sum) // 16

finished := false
for {
    if finished {
        break
    }
    finished = true
}
```

Vòng đầu khởi tạo `i` một lần. Trước mỗi lượt, nó kiểm tra `i < 3`; sau thân vòng, `i++` chuẩn bị lượt tiếp theo. Khi `i` bằng 3, điều kiện sai và thân không chạy nữa. Vòng thứ hai không cần biến đếm riêng: trạng thái lần lượt là 1 → 2 → 4 → 8 → 16, rồi điều kiện sai.

Vòng thứ ba không có điều kiện nên không tự dừng. Ở lượt đầu, `finished` còn false và được đổi thành true; ở lượt sau, `break` thoát vòng. Đây là mô hình nhỏ để giải thích lặp đến khi có tín hiệu dừng, không phải cách chờ công việc đồng thời: vòng chờ thực tế cần cơ chế nhận tín hiệu phù hợp để tránh quay liên tục hoặc data race.

`continue` bỏ phần còn lại của thân vòng và sang lượt tiếp theo; trong `for` ba thành phần, bước post vẫn chạy. `break` không nhãn thoát `for`, `switch` hoặc `select` gần nhất bao quanh nó trong cùng hàm. `return` thoát cả hàm. Vì thế, `break` trong một switch nằm trong loop thường chỉ thoát switch, chưa dừng loop. Panic cũng có thể làm rời vòng nhưng đi vào luồng panic/unwinding, không phải cơ chế kết thúc lặp thông thường.

## range: cần biết mỗi giá trị đại diện cho gì

Với slice, `range` có thể trả index và bản sao giá trị phần tử. Để sửa danh sách gốc, ghi qua index:

```go
nums := []int{2, 3, 4}
for i, value := range nums {
    nums[i] = value * 2
}
fmt.Println(nums) // [4 6 8]
```

Nếu chỉ gán `value = value * 2`, biến tạm thay đổi nhưng phần tử `nums[i]` không được ghi. Quy tắc sao chép cũng áp dụng khi range array. Nếu phần tử là pointer hoặc có chứa tham chiếu, bản sao phần tử vẫn có thể dẫn đến dữ liệu dùng chung; “bản sao” không có nghĩa clone sâu.

### Sửa struct trong slice: ghi qua đúng phần tử

Giả sử mỗi tài khoản là một struct có số dư. Các ví dụ dùng `fmt`; `account` trong vòng lặp đầu tiên là bản sao của struct tại lượt đó:

```go
type Account struct {
    balance int
}

accounts := []Account{{100}, {200}, {300}}
for _, account := range accounts {
    account.balance += 1000
}
fmt.Printf("%+v\n", accounts)
// [{balance:100} {balance:200} {balance:300}]
```

Phép cộng chỉ sửa bản sao `account`, nên số dư trong slice không đổi. Nếu mục tiêu là cập nhật mọi phần tử, dùng index để ghi vào slice:

```go
type Account struct {
    balance int
}

accounts := []Account{{100}, {200}, {300}}
for i := range accounts {
    accounts[i].balance += 1000
}
fmt.Printf("%+v\n", accounts)
// [{balance:1100} {balance:1200} {balance:1300}]
```

Vòng `for` ba thành phần cũng có thể làm việc đó. Nó hữu ích khi cần tự điều khiển chỉ số, chẳng hạn chỉ sửa một vài vị trí; nếu đi tuần tự qua toàn bộ slice, `for i := range accounts` gọn hơn và vẫn ghi vào phần tử thật.

Một lựa chọn khác là lưu con trỏ trong slice. Khi ấy `account` vẫn là bản sao, nhưng bản sao này là địa chỉ trỏ tới cùng struct, nên sửa qua nó sẽ thấy ở đối tượng được chia sẻ:

```go
type Account struct {
    balance int
}

accounts := []*Account{
    &Account{balance: 100},
    &Account{balance: 200},
    &Account{balance: 300},
}
for _, account := range accounts {
    account.balance += 1000
}
for _, account := range accounts {
    fmt.Print(account.balance, " ")
}
// 1100 1200 1300
```

Chọn `[]*Account` khi danh tính và việc chia sẻ cùng một đối tượng là một phần của thiết kế; nếu phần còn lại của chương trình đã làm việc với con trỏ, giữ cùng kiểu dữ liệu cũng có thể tự nhiên hơn. Không đổi kiểu slice chỉ để né phép sao chép một struct nhỏ. Slice con trỏ làm quan hệ chia sẻ dễ lan rộng hơn và có thể kém thân thiện với CPU cache vì chương trình phải lần theo các địa chỉ rời rạc. Khi hiệu năng là lý do, hãy đo workload thật trước khi chọn.

Range không hỏi lại độ dài slice sau mỗi lượt. Biểu thức sau `range` được đánh giá trước khi vòng bắt đầu; với slice, vòng giữ thông tin duyệt ban đầu, gồm vị trí dữ liệu và độ dài ban đầu. Ví dụ cần import `fmt`; hãy theo dõi từng bước:

```go
nums := make([]int, 3, 6)
copy(nums, []int{0, 1, 2})

for i, value := range nums {
    nums = append(nums, 10)
    fmt.Println(i, value, len(nums))
}
fmt.Println(nums) // [0 1 2 10 10 10]
```

Khi bắt đầu, slice có độ dài 3 nên thân vòng chạy đúng ba lần. Trace là `(index, value, len(nums))`: `(0, 0, 4)`, `(1, 1, 5)`, `(2, 2, 6)`. `append` làm biến `nums` nhận một slice header mới có độ dài 4, rồi 5, rồi 6; nhưng nó không thay đổi độ dài mà vòng range đã nhận lúc đầu. Vì đã dành sẵn sức chứa 6, cả ba giá trị `10` được ghi vào cùng array nền. Nếu không biết trước sức chứa, `append` có thể cấp phát array nền khác; quy tắc số lượt duyệt vẫn như cũ. Vì vậy, không dùng `range` nếu ý định là “tiếp tục cho đến khi xử lý hết những phần tử mới được thêm”. Hãy dùng một vòng có điều kiện gắn với hàng đợi hiện tại.

Header của slice chỉ được sao chép, không sao chép các phần tử phía sau nó. Do đó, nếu thân vòng sửa một ô của array nền còn dùng chung, lần đọc ô đó ở lượt sau có thể thấy giá trị mới; còn tăng độ dài biến slice không mở rộng danh sách chỉ số mà range đang duyệt. Khi cần hiểu chính xác số lượt, hãy ghi riêng độ dài ban đầu và độ dài hiện tại.

Điều kiện dừng quyết định kết quả. Nếu thay range bằng điều kiện động `i < len(nums)` trong khi mỗi lượt vừa tăng `i` vừa append một phần tử, trace bắt đầu là `(i, len) = (0, 3)`, rồi `(1, 4)`, `(2, 5)`. Hiệu `len-i` luôn bằng 3 nên điều kiện không tự trở thành false. Vòng đó không có điểm dừng bình thường; khi duyệt hàng đợi đang tăng, cần một giới hạn rõ ràng hoặc xử lý theo cơ chế tiêu thụ hàng đợi.

Với array, range làm việc với giá trị array; array là kiểu giá trị nên khi cần các giá trị phần tử, biểu thức array được đánh giá thành một bản sao. Thay đổi array gốc trong thân vòng không thay đổi bản sao đang được duyệt. Ví dụ tiếp tục dùng `fmt`:

```go
a := [3]int{0, 1, 2}
for i, value := range a {
    if i == 0 {
        a[2] = 10
    }
    fmt.Print(value, " ")
}
fmt.Println(a) // 0 1 2 [0 1 10]
```

Nếu duyệt qua con trỏ tới array, các lượt đọc từ chính array gốc nên thay đổi tại chỉ số chưa duyệt có thể được nhìn thấy:

```go
b := [3]int{0, 1, 2}
for i, value := range &b {
    if i == 0 {
        b[2] = 10
    }
    fmt.Print(value, " ")
}
fmt.Println(b) // 0 1 10 [0 1 10]
```

Dùng con trỏ tới array lớn có thể tránh bản sao mảng, nhưng đây không phải cách làm cho mọi array đều nhanh hơn; hãy dựa vào kích thước và mục đích thật. Có một ngoại lệ tinh tế của ngôn ngữ: nếu chỉ khai báo tối đa một biến nhận trong range và biểu thức hoặc `len` của nó là hằng số, biểu thức range không cần được đánh giá. Với channel, biểu thức cũng được đánh giá một lần: gán biến channel sang channel khác trong thân vòng không đổi channel mà vòng đang nhận.

### Vòng `range` trên channel giữ channel đã nhận lúc đầu

Ví dụ giả sử đã import `fmt`. Mỗi lần chạy, chương trình dưới đây nhận từ `ch1`. Gán `ch = ch2` trong thân vòng chỉ đổi biến `ch`; nó không chuyển vòng lặp sang `ch2`:

```go
ch1 := make(chan int, 3)
ch1 <- 0
ch1 <- 1
ch1 <- 2
close(ch1)

ch2 := make(chan int, 3)
ch2 <- 10
ch2 <- 11
ch2 <- 12

ch := ch1
for value := range ch {
    fmt.Println(value)
    ch = ch2
}
// In ra 0, 1, 2

close(ch) // Đóng ch2; vòng range phía trên đã nhận hết ch1.
```

Đây là ví dụ để lần theo việc đánh giá biểu thức, không phải mẫu đổi channel khi đang nhận. Nếu cần chọn giữa nhiều channel theo từng lượt, `select` thể hiện ý định đó rõ hơn. Việc gán lại `ch` vẫn có tác dụng với lệnh chạy sau vòng lặp, như `close(ch)` ở đây.

Với string, hai giá trị lại mang nghĩa khác. Ví dụ cần import `fmt`:

```go
for byteIndex, r := range "éa" {
    fmt.Println(byteIndex, r)
}
// 0 233
// 2 97
```

`é` được mã hóa UTF-8 bằng hai byte, nên `a` bắt đầu ở offset 2. `r` là rune được giải mã, mang giá trị code point 233 hoặc 97; không phải byte tại offset đó. Một ký tự người dùng nhìn thấy có thể gồm nhiều rune, như chữ kèm dấu kết hợp hoặc một số emoji. Với UTF-8 không hợp lệ, range sinh rune thay thế `U+FFFD` và tiến một byte tại vị trí lỗi.

Các nguồn khác có hợp đồng duyệt riêng:

| Nguồn | Hành vi cần nhớ |
| --- | --- |
| Map | Trả key/value; thứ tự không được bảo đảm, có thể khác giữa hai lần duyệt và không hứa thứ tự sắp xếp hay thứ tự chèn. Xóa khóa chưa đến lượt thì khóa đó sẽ không được trả về; khóa mới thêm khi đang duyệt có thể được hoặc không được trả về. |
| Channel | Nhận giá trị đến khi channel đóng và các giá trị đã buffer được nhận hết |
| Nil slice hoặc nil map | Không có lượt lặp |
| Nil channel | Chờ mãi nếu không có cách khác làm hàm kết thúc |

Từ Go 1.22 có thể `for i := range 3` để nhận 0, 1, 2. Từ Go 1.23, range còn hỗ trợ iterator function với chữ ký phù hợp. Đó là các dạng mở rộng; không cần học chúng để dùng những ví dụ slice/string ở đây.

### Duyệt map: đừng dựa vào thứ tự hoặc key mới vừa thêm

Map phù hợp để tra cứu theo key, nhưng không phải danh sách có thứ tự. Go không bảo đảm key được trả theo thứ tự chèn, thứ tự tăng dần, hay cùng một thứ tự ở lần duyệt kế tiếp. Nếu kết quả cần ổn định, lấy key ra một slice rồi sắp xếp trước khi dùng:

Ví dụ cần import `fmt` và `sort`:

```go
prices := map[string]int{"pear": 2, "apple": 1, "orange": 3}
keys := make([]string, 0, len(prices))
for key := range prices {
    keys = append(keys, key)
}
sort.Strings(keys)

for _, key := range keys {
    fmt.Printf("%s=%d\n", key, prices[key])
}
// apple=1
// orange=3
// pear=2
```

Thứ tự ổn định ở đây đến từ `sort.Strings`, không phải từ map. Chẳng hạn, `encoding/json` có quy tắc sắp key khi chuyển map thành JSON; đó là hành vi của bộ tuần tự hóa, không phải bảo đảm của `range` và cũng không biến map thành cấu trúc có thứ tự.

Go cho phép thêm hoặc xóa entry trong cùng goroutine đang duyệt map. Nhưng nếu thêm key mới, vòng lặp có thể trả về key ấy hoặc bỏ qua; lựa chọn có thể khác giữa các key và giữa các lần chạy. Ví dụ cần import `fmt`:

```go
m := map[int]bool{0: true, 1: false, 2: true}
visited := make([]int, 0, len(m))
for key, enabled := range m {
    visited = append(visited, key)
    if enabled && key < 10 {
        m[key+10] = true
    }
}
fmt.Println("visited:", visited)
```

Các key ban đầu 0, 1, 2 được duyệt; key 10 và 12 được thêm vào map, nhưng mỗi key mới có thể xuất hiện hoặc không trong `visited`. Thứ tự trong `visited` cũng không được bảo đảm. Điều kiện `key < 10` ngăn key mới tạo thêm một lớp key nữa, nên ví dụ minh họa đúng một lần thêm. Nếu kết quả phải dự đoán được, đọc map gốc và ghi sang map đích riêng; như vậy các key vừa tạo không tham gia chính lượt duyệt đang chạy:

```go
next := make(map[int]bool, len(m)*2)
for key, enabled := range m {
    next[key] = enabled
    if enabled && key < 10 {
        next[key+10] = true
    }
}
fmt.Println(next) // map[0:true 1:false 2:true 10:true 12:true]
```

Ví dụ này giả định chỉ một goroutine truy cập `m`. Quy tắc thêm key trong lúc range không phải quy tắc cho phép nhiều goroutine cùng đọc/ghi map; truy cập đồng thời cần đồng bộ riêng.

Ở đây `fmt` in các key theo một thứ tự ổn định; đó là quy tắc định dạng của package `fmt`, không làm thay đổi thứ tự không được bảo đảm khi `range` duyệt map. Nếu tiếp tục dùng `range next`, code vẫn không được dựa vào thứ tự key.

## Lấy địa chỉ biến range không đồng nghĩa lấy địa chỉ phần tử

Biến nhận giá trị từ slice vẫn là bản sao của phần tử. Vì vậy, lấy địa chỉ biến đó không tự nhiên biến nó thành địa chỉ ô trong slice. Ví dụ dùng `fmt` để in kết quả:

```go
values := []int{10, 20, 30}
var copies []*int
for _, value := range values {
    copies = append(copies, &value)
}

var elements []*int
for i := range values {
    elements = append(elements, &values[i])
}

*copies[0] = 99
*elements[0] = 99
fmt.Println(values) // [99 20 30]
```

`copies` giữ địa chỉ các biến range, mỗi biến vẫn chứa một bản sao. Trong module dùng ngữ nghĩa Go 1.22 trở lên, biến khai báo bằng `:=` trong range được tạo riêng cho từng lượt; với module dùng ngữ nghĩa cũ hơn, các con trỏ có thể cùng trỏ tới biến được dùng lại. Dù dùng version nào, chúng cũng không phải địa chỉ phần tử trong `values`. `elements` mới trỏ trực tiếp đến ba ô của slice. Điều này quan trọng khi muốn cập nhật phần tử qua con trỏ hoặc giữ tham chiếu đến đúng phần tử sau khi vòng kết thúc.

Nếu `values` là slice các struct và ta đưa `&value` vào map, map đang giữ địa chỉ các bản sao do range tạo ra. Với ngữ nghĩa Go 1.22 trở lên, mỗi khóa có thể trỏ tới một bản sao riêng; với module dùng ngữ nghĩa cũ hơn, nhiều khóa có thể cùng trỏ tới biến được dùng lại và cuối cùng thấy phần tử cuối. Nếu mục tiêu là map trỏ ngược về các struct trong slice, lấy địa chỉ qua chỉ số như `&customers[i]`. Nếu muốn map sở hữu các bản sao độc lập, hãy tạo một biến bản sao riêng trong mỗi lượt rồi lưu địa chỉ của nó. Chọn theo quyền sở hữu dữ liệu mong muốn, không chỉ theo cách viết ngắn hơn.

Ví dụ map cần trỏ tới đúng các phần tử `Customer` trong slice:

Ví dụ dùng `fmt` để in số dư sau khi sửa.

```go
type Customer struct {
    ID      string
    Balance int
}

customers := []Customer{{ID: "a", Balance: 10}, {ID: "b", Balance: 20}}
byID := make(map[string]*Customer, len(customers))
for i := range customers {
    customer := &customers[i]
    byID[customer.ID] = customer
}
byID["a"].Balance += 5
fmt.Println(customers[0].Balance) // 15
```

Lấy `&customer` trong vòng `for _, customer := range customers` mang nghĩa khác: đó là địa chỉ biến nhận giá trị, không phải địa chỉ ô `customers[i]`. Từ Go 1.22, biến được khai báo bằng `:=` có instance riêng mỗi lượt, nên các địa chỉ không còn tự động trùng nhau; chúng vẫn trỏ đến các bản sao, vì vậy sửa bản sao không sửa phần tử slice. Với ngữ nghĩa cũ, nhiều địa chỉ có thể cùng trỏ đến biến được tái sử dụng. Dùng `&customers[i]` khi cần map trỏ về dữ liệu gốc.

Khi phần tử range chứa pointer hoặc slice/map/channel, phép gán phần tử vẫn là shallow copy: trường dữ liệu trực tiếp của struct là bản sao, còn các tham chiếu bên trong có thể vẫn dẫn tới đối tượng chung. Sửa `value.Balance` không cập nhật struct gốc; sửa `value.Profile.Name` có thể cập nhật profile mà cả bản gốc lẫn bản sao cùng trỏ tới. Cần phân biệt thay trường trong bản sao với thay đổi qua một tham chiếu dùng chung.

## Biến mỗi lượt và closure: điều kiện theo phiên bản

Một closure có thể giữ biến loop để dùng sau khi loop kết thúc. Dùng closure ở đây giúp quan sát biến mà không cần goroutine hay lịch chạy không xác định:

Ví dụ dùng `fmt` để gọi các closure và in giá trị chúng giữ lại.

```go
var readers []func() int
for _, value := range []int{10, 20, 30} {
    readers = append(readers, func() int { return value })
}
fmt.Println(readers[0](), readers[1](), readers[2]()) // 10 20 30
```

Output này yêu cầu package dùng ngữ nghĩa Go 1.22 trở lên: biến khai báo bằng `:=` trong loop được tạo riêng cho từng lượt. Closure thứ nhất giữ biến của lượt nhận 10, closure thứ hai giữ biến của lượt nhận 20. Quy tắc cũng liên quan đến loop ba thành phần có biến được khai báo trong phần init.

| Lượt | Giá trị lúc tạo closure | Closure đọc sau vòng lặp (ngữ nghĩa Go 1.22 trở lên) |
| --- | ---: | ---: |
| 1 | 10 | 10 |
| 2 | 20 | 20 |
| 3 | 30 | 30 |

Với module dùng ngữ nghĩa trước Go 1.22, cả ba closure ở dạng khai báo `:=` có thể đọc giá trị cuối 30 vì chúng cùng tham chiếu một biến được dùng lại. Bảng này nói về giá trị closure thấy khi được gọi sau vòng lặp; nó không dự đoán thứ tự chạy nếu mỗi closure là một goroutine.

Nếu khai báo `var value int` trước loop rồi viết `for _, value = range ...`, mọi lượt gán vào cùng một biến, nên ba closure đều đọc 30 sau loop. Với module dùng ngữ nghĩa trước Go 1.22, dạng khai báo bằng `:=` cũng dùng lại biến qua các lượt. [Tài liệu thay đổi Go 1.22](https://go.dev/doc/go1.22#language) mô tả thay đổi này; phiên bản ngôn ngữ áp dụng cho package, thường lấy từ dòng `go` trong `go.mod`, có ý nghĩa chứ không chỉ phiên bản toolchain đã cài. Khi tạo goroutine, truyền giá trị làm tham số vẫn là cách thể hiện rõ dữ liệu dành cho lần gọi đó; đồng bộ dữ liệu dùng chung vẫn là việc riêng.

Khi closure chạy trong goroutine, quy tắc biến vòng lặp vẫn vậy nhưng lịch chạy thêm một yếu tố: goroutine có thể đọc biến trước hoặc sau lượt gán kế tiếp. `WaitGroup` dưới đây chỉ giữ hàm gọi chờ các goroutine; nó không quyết định thứ tự in và không làm biến dùng chung trở nên an toàn:

```go
var wg sync.WaitGroup
for _, value := range []int{10, 20, 30} {
    wg.Add(1)
    go func() {
        defer wg.Done()
        fmt.Println(value)
    }()
}
wg.Wait()
```

Đoạn này cần `fmt` và `sync`. Với ngữ nghĩa Go 1.22 trở lên, mỗi closure giữ biến của lượt riêng nên sẽ in 10, 20, 30 theo một thứ tự không được bảo đảm. Với ngữ nghĩa cũ, closure cùng đọc một biến bị loop gán lại; việc đọc và ghi đồng thời là data race, nên không được xem một output cụ thể—chẳng hạn ba số 30—là kết quả được bảo đảm. Phải giải quyết cả biến được capture lẫn thứ tự hoàn tất nếu chương trình cần một thứ tự cụ thể.

Ví dụ dưới đây an toàn với cả ngữ nghĩa loop cũ lẫn mới về việc closure đọc biến vòng lặp:

```go
for _, value := range []int{10, 20, 30} {
    go func(value int) {
        fmt.Println(value)
    }(value)
}
```

Đối số được truyền vào mỗi lần gọi là một bản sao của giá trị lúc đó. Tuy nhiên, nếu `value` là con trỏ, map, channel hoặc slice, bản sao vẫn có thể trỏ đến dữ liệu được chia sẻ; cần đồng bộ nếu nhiều goroutine cùng truy cập dữ liệu có thể thay đổi. Thứ tự các dòng in cũng không được bảo đảm, vì goroutine có thể chạy theo lịch khác nhau. Truyền tham số giải quyết câu hỏi “goroutine nhận giá trị nào”, không tự giải quyết vòng đời hay đồng bộ.

## Khi cần thoát nhiều tầng

Một `break` không nhãn luôn nhắm tới cấu trúc `for`, `switch` hoặc `select` trong cùng hàm gần vị trí đó nhất. Vì vậy, nếu `switch` nằm bên trong `for`, `break` trong một case chỉ kết thúc `switch`; vòng `for` vẫn chạy tiếp. Ví dụ đầu dưới đây in đến 4, dù ý định là dừng khi `i == 2`:

Các đoạn code dưới đây dùng `fmt`:

```go
for i := 0; i < 5; i++ {
    fmt.Print(i, " ")
    switch i {
    case 2:
        break // Chỉ thoát switch.
    }
}
// 0 1 2 3 4
```

Gắn nhãn cho vòng cần thoát để nói rõ đích của `break`:

```go
loop:
for i := 0; i < 5; i++ {
    fmt.Print(i, " ")
    switch i {
    case 2:
        break loop
    }
}
// 0 1 2
```

Nhãn ở đây không tạo một cú nhảy tùy ý như `goto`; `break loop` vẫn chỉ kết thúc loop được gắn nhãn. Đặt tên nhãn theo mục tiêu, chẳng hạn `readlines`, giúp người đọc thấy ngay tầng nào sẽ dừng. Thư viện chuẩn Go cũng dùng kiểu `break` có nhãn khi cần thoát một loop bao quanh `switch` hoặc `select`.

```go
outer:
for i := 0; i < 5; i++ {
    for j := 0; j < 5; j++ {
        if i*j > 10 {
            break outer
        }
    }
}
```

Lần đầu điều kiện đúng là `i=3`, `j=4`. `break outer` thoát vòng ngoài đã gắn nhãn, vì vậy không tiếp tục các giá trị sau. Một `break` không nhãn ở vị trí ấy chỉ thoát vòng `j`. `continue outer` bỏ phần còn lại của lượt ngoài và chuyển sang lượt tiếp theo của vòng `i`.

Quy tắc tương tự áp dụng khi `select` nằm trong loop: `break` không nhãn chỉ thoát `select`. Nếu muốn kết thúc cả vòng khi nhận tín hiệu dừng, gắn nhãn cho vòng và dùng `break` kèm nhãn. Ví dụ giả sử `done` và `items` là các channel đã khai báo, còn `handle` xử lý một phần tử:

```go
loop:
for {
    select {
    case <-done:
        break loop
    case item, ok := <-items:
        if !ok {
            break loop
        }
        handle(item)
    }
}
```

Nếu chỉ dùng `break` trong case `<-done`, chương trình sẽ thoát `select` rồi quay lại đầu `for`. Nếu `done` đã đóng, case đó luôn sẵn sàng; vòng có thể quay liên tục thay vì dừng. `break loop` làm rõ ý định kết thúc đúng tầng.

Nhãn hữu ích khi chính hành vi “thoát hai tầng” là điều muốn diễn đạt. Khi cần nhiều nhãn để hiểu một đoạn, tách việc tìm kiếm hoặc kiểm tra thành hàm rồi dùng `return` có thể làm trách nhiệm rõ hơn.

## defer trong loop: đóng ở cuối hàm, không phải cuối lượt

`defer` xếp lời gọi để chạy khi hàm chứa nó sắp kết thúc, theo thứ tự vào sau ra trước. Thân `for` không tạo một lần trả về hàm mới cho mỗi lượt. Vì vậy, nếu mở tài nguyên rồi `defer Close` trong vòng lặp, các tài nguyên thường vẫn mở cho tới khi toàn bộ hàm trả về:

Ví dụ giả sử đã import `os`; `process` là hàm xử lý dữ liệu đọc từ file.

```go
for _, path := range paths {
    file, err := os.Open(path)
    if err != nil {
        return err
    }
    defer file.Close()
    if err := process(file); err != nil {
        return err
    }
}
```

Với nhiều file, cách này có thể giữ nhiều file descriptor cùng lúc; nếu hàm chứa loop còn chờ lâu hoặc không trả về, chúng tiếp tục mở trong suốt thời gian đó. Đặt một lần xử lý vào helper để mỗi lời gọi có điểm kết thúc riêng:

```go
func processFile(path string) error {
    file, err := os.Open(path)
    if err != nil {
        return err
    }
    defer file.Close()
    return process(file)
}

func processAll(paths []string) error {
    for _, path := range paths {
        if err := processFile(path); err != nil {
            return err
        }
    }
    return nil
}
```

Khi `processFile` trả về, `Close` được gọi trước khi vòng bắt đầu xử lý file tiếp theo. Một hàm ẩn danh gọi ngay trong loop cũng tạo điểm kết thúc riêng cho từng lượt; helper có tên thường dễ đọc và dễ kiểm tra hơn. Chỉ khi đo đạc cho thấy chi phí lời gọi hàm ảnh hưởng đáng kể mới cân nhắc bỏ `defer` và đóng thủ công. Khi đó phải bảo đảm mọi nhánh lỗi đều đóng file. Ví dụ `defer file.Close()` cố ý chưa xử lý lỗi trả về từ `Close`; với thao tác ghi mà lỗi đóng có ý nghĩa, cần thu nhận và xử lý lỗi ấy thay vì bỏ qua.

## Thử lần theo luồng

**1.** Đổi `nums[i] = value * 2` thành `value = value * 2`. `nums` có đổi không?

**2.** Với `hour=10`, nếu đưa `case hour < 17` lên trước `case hour < 12`, nhánh nào chạy?

**3.** Trong ví dụ closure, thay khai báo mỗi lượt bằng một `value` có sẵn và phép gán `=`. Vì sao kết quả sau loop khác, kể cả dùng Go 1.22 trở lên?

**4.** Trong ví dụ `append`, vì sao `nums` có sáu phần tử sau vòng lặp nhưng thân vòng chỉ chạy ba lần?

**5.** Nếu chuyển `defer file.Close()` vào một helper được gọi mỗi lượt, thời điểm đóng file thay đổi thế nào?

**6.** Nếu thay `range` ở ví dụ đầu bằng điều kiện `i < len(nums)` và mỗi lượt vẫn append một phần tử, điều gì xảy ra với điều kiện dừng?

**7.** Với `canPublish(true, false, true)`, cả hai cách viết trả gì? Bản dùng guard clause dừng ở lần kiểm tra nào?

**8.** Trong slice `[]*Account`, vì sao `account.balance += 1` sửa đối tượng, còn `account = &Account{}` không thay con trỏ ở phần tử slice?

**9.** Vì sao không thể dựa vào thứ tự key khi duyệt map? Nếu cần in key theo alphabet, phần nào của ví dụ tạo ra thứ tự ấy?

**10.** Trong ví dụ thêm key vào `m` khi đang range, vì sao `visited` có thể có hoặc không chứa 10 và 12? Cách dùng map `next` thay đổi điều gì?

**Giải thích:**

1. Không. Chỉ bản sao phần tử trong `value` được gán lại; cần ghi qua index để sửa slice số nguyên.
2. Nhánh `<17` chạy vì khớp đầu tiên. Switch không tự chọn điều kiện “cụ thể nhất”.
3. Ba hàm đều đọc cùng biến cuối cùng bằng 30. Quy tắc mỗi lượt tạo biến mới áp dụng cho biến được loop khai báo, không áp dụng cho một biến cũ mà loop chỉ gán vào.
4. Range đã nhận slice có độ dài 3 khi bắt đầu. `append` thay đổi header hiện tại của `nums`, nhưng không làm range duyệt thêm chỉ số.
5. Defer chạy khi helper trả về, nên file được đóng trước khi lượt xử lý kế tiếp tiếp tục.
6. `i` và `len(nums)` cùng tăng một đơn vị mỗi lượt, nên khoảng cách giữa chúng không đổi và điều kiện vẫn đúng. Vòng không dừng theo điều kiện ấy.
7. Cả hai trả `false`. Bản guard clause dừng ngay ở `if !allowed`; điều kiện `ready` không còn cần cho quyết định.
8. Biến `account` là bản sao của con trỏ. Sửa qua con trỏ chạm đến struct dùng chung; gán lại `account` chỉ thay bản sao. Muốn thay con trỏ trong slice, gán vào `accounts[i]`.
9. Go không hứa map được duyệt theo thứ tự chèn, sắp xếp hay giữ nguyên qua lần lặp. `sort.Strings(keys)` tạo thứ tự; map chỉ được tra cứu theo các key đã sắp.
10. Đặc tả cho phép entry mới được trả về hoặc bị bỏ qua trong chính lần duyệt đó. `next` nhận kết quả trong khi `m` giữ nguyên, nên các key mới không thể đi vào luồng đọc của loop đang chạy.

## Tài liệu đối chiếu

- [Go specification: if](https://go.dev/ref/spec#If_statements), [switch](https://go.dev/ref/spec#Switch_statements), [for và range](https://go.dev/ref/spec#For_statements) — lựa chọn nhánh và dữ liệu từng lượt.
- [Go specification: defer](https://go.dev/ref/spec#Defer_statements) — thời điểm chạy và thứ tự LIFO.
- [Go 1.22 language changes](https://go.dev/doc/go1.22#language) — biến loop và range số nguyên.
- [Go 1.23 release notes](https://go.dev/doc/go1.23) — range over function iterators.
- [Fixing For Loops in Go 1.22](https://go.dev/blog/loopvar-preview) — cách phiên bản Go khai báo trong module quyết định quy tắc biến loop áp dụng.
- [Go specification: map iteration and break](https://go.dev/ref/spec#For_statements) — thứ tự duyệt map, thêm/xóa entry trong khi duyệt, và đích của `break` không nhãn.
- [encoding/json](https://pkg.go.dev/encoding/json) — quy tắc riêng khi chuyển key của map thành key trong JSON.
- [Package `fmt`](https://pkg.go.dev/fmt#hdr-Printing) — `fmt` định dạng map theo key đã sắp; đối chiếu ngày 28/11/2026.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #63, PDF pp. 218–220 — closure trong goroutine, biến vòng lặp và truyền giá trị làm tham số.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 4, #30–#35, PDF pp. 115–132 — giá trị `range` được sao chép, địa chỉ phần tử, duyệt map, điểm đích của `break`, vòng đời `defer` và phần tổng kết chương.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 2, #2 “Unnecessary nested code,” PDF pp. 29–32 — so sánh code lồng nhau với early return; guard clause là lựa chọn để giảm độ sâu, không phải quy tắc phải áp dụng máy móc.

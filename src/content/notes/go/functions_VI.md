---
title: "Hàm: dữ liệu đi vào, kết quả đi ra và công việc để lại"
category: "Go"
tags: ["golang", "basics", "functions", "closures"]
description: "Theo dõi dữ liệu qua lời gọi hàm, thiết kế tham số và kết quả, closure, variadic, hiệu ứng phụ và thời điểm defer chạy."
updated: 2026-11-28
translationKey: "go/functions"
---

Một hàm tính ra số đúng chưa đủ để caller dùng đúng. Caller còn cần biết đầu vào có bị sửa không, kết quả nào dùng được khi lỗi và tài nguyên được đóng vào lúc nào. Đó là những phần của hợp đồng hàm mà chữ ký và thân hàm cần làm rõ.

Bài này nối các quy tắc ấy với từng lần gọi cụ thể. Bạn cần biết biến và vòng lặp. Các ví dụ độc lập: khai báo hàm ở phạm vi package, đặt các câu lệnh gọi trong `main` hoặc hàm phù hợp, và thêm import được sử dụng. Comment mô tả kết quả dự kiến, không phải báo cáo thực thi.

## Một lời gọi tạo ra các biến tham số riêng

```go
func add(x, y int) int {
    return x + y
}

func apply(a, b int, operation func(int, int) int) int {
    return operation(a, b)
}
```

`x, y int` là cách viết gộp hai tham số cùng kiểu `int`; kiểu kết quả nằm sau danh sách tham số. Khi gọi `add(10, 5)`, hàm nhận hai giá trị vào các biến tham số `x` và `y`, tính 15 rồi trả giá trị đó cho nơi gọi. Gán lại `x` trong hàm không gán lại biến mà caller đã dùng làm đối số.

Tham số `operation` có kiểu hàm nhận hai `int` và trả một `int`. Vì `add` có chữ ký phù hợp, `apply(10, 5, add)` gọi `add` và trả 15. Ta truyền giá trị hàm `add`, chưa gọi nó tại vị trí đối số. Khả năng giữ và truyền hàm như dữ liệu cho phép caller chọn phép xử lý mà không thay phần điều phối trong `apply`.

Go truyền **mọi đối số bằng giá trị**. Với pointer, giá trị được chép là pointer; với slice, bản sao vẫn có thể mô tả cùng array; với map, bản sao vẫn truy cập cùng dữ liệu map. Vì vậy, một biến tham số riêng chưa đồng nghĩa dữ liệu bên trong độc lập:

```go
func doubleFirst(values []int) {
    if len(values) == 0 {
        return
    }
    values[0] *= 2
}

scores := []int{10, 20}
doubleFirst(scores)
fmt.Println(scores) // [20 20]
```

`values` riêng về giá trị slice nhưng vẫn truy cập phần tử đầu của array mà `scores` dùng. Nhánh rỗng bảo đảm không index phần tử không có. Ngược lại, gán lại `values` thành slice khác chỉ thay tham số. [Bài slice](/vi/notes/go/slices/) theo dõi kỹ khác biệt giữa sửa phần tử và trả slice mới sau `append`; [bài pointer](/vi/notes/go/pointers/) giải thích việc sao chép địa chỉ.

## append trả slice mới, không viết lại biến slice của caller

Slice là một giá trị gồm địa chỉ array nền, độ dài và sức chứa. Khi truyền `scores` vào hàm, hàm nhận một bản sao của cả ba phần. `append` có thể trả về một slice header mới; gán header đó cho tham số không thể tự gán lại biến `scores` ở bên ngoài.

```go
func appendScore(values []int, score int) []int {
    return append(values, score)
}

scores := make([]int, 2, 4)
scores[0], scores[1] = 10, 20
withRoom := appendScore(scores, 30)
fmt.Println(len(scores), cap(scores), len(withRoom), withRoom) // 2 4 3 [10 20 30]
fmt.Println(scores[:3]) // [10 20 30]

limited := scores[:len(scores):len(scores)]
withoutRoom := appendScore(limited, 40)
fmt.Println(len(limited), cap(limited), withoutRoom) // 2 2 [10 20 40]
fmt.Println(scores[:3]) // [10 20 30]
```

Ở lần gọi đầu, `scores` có `len=2`, `cap=4`. `append` dùng lại array nền còn chỗ, ghi `30` vào phần tử thứ ba và trả header có độ dài 3. Biến `scores` vẫn giữ header cũ nên `len(scores)` vẫn là 2; vì sức chứa còn đủ, ta có thể reslice `scores[:3]` để nhìn thấy phần tử vừa ghi.

Biểu thức ba chỉ số ở lần gọi thứ hai tạo một view có `len=2`, `cap=2`. Vì không còn chỗ, `append` phải cấp array nền khác; `withoutRoom` trỏ tới array mới còn `scores` vẫn nhìn thấy `[10 20 30]`. Cả hai trường hợp đều cho thấy caller chỉ nhận độ dài mới khi gán kết quả, chẳng hạn `scores = appendScore(scores, 30)`. Chỉ đổi capacity của một slice view cũng không cập nhật header của caller.

## Chữ ký hàm nên giữ các đầu vào cùng một ý

Mỗi tham số làm người đọc phải hiểu thêm một phần hợp đồng: giá trị nào được đọc, giá trị nào có thể bị sửa và các giá trị liên hệ với nhau ra sao. *Clean Code* xem số đối số là dấu hiệu để rà lại chữ ký: không đối số hoặc một đối số thường dễ đọc; hai thường vẫn rõ; từ ba trở lên cần xem người gọi có hiểu được quan hệ giữa chúng không. Tác giả nêu ba như giới hạn ông thường tự đặt, đồng thời nói rõ đây là lựa chọn cá nhân tùy tình huống, không phải luật. Compiler Go không giới hạn số tham số, và con số này không tự quyết định hàm tốt hay xấu.

Không có tham số được khai báo không đồng nghĩa lời gọi không phụ thuộc vào context. Sách xem `this`, `self` hoặc phạm vi bao quanh như một đầu vào ngầm. Trong Go, receiver được ghi rõ ở khai báo method nhưng thường nằm trước dấu chấm ở chỗ gọi: `stack.Pop()` vẫn dựa vào `stack`. Các lời gọi như `file.Close()` hay `semaphore.Release()` dễ đọc vì người đọc thấy object đang giữ state hoặc tài nguyên.

Thứ tự positional arguments thường khó đọc hơn lúc viết: IDE có thể gợi ý khi ta gõ, nhưng người đọc sau đó vẫn phải lần ra vị trí từng giá trị. Sách tính rằng ba đối số có năm cách xếp sai, còn bốn có hai mươi ba cách xếp sai nếu không có dấu hiệu chỉ thứ tự; đây là cách minh họa nguy cơ, không phải xác suất cho mọi chữ ký. Hai đối số có thể dễ đọc hơn nếu quan hệ rõ hoặc phép toán giao hoán. Một số hàm nhiều đối số vẫn có thứ tự tự nhiên, như `distance(x1, y1, x2, y2)`; số lượng tự nó chưa kết luận chữ ký xấu.

Nếu nhiều giá trị luôn đi cùng nhau và có chung ý nghĩa, một struct nhỏ có tên miền có thể làm chữ ký dễ đọc hơn; một số ngôn ngữ còn hỗ trợ tên đối số hoặc map với key có nghĩa. Đừng tạo struct chỉ để giấu nhiều giá trị không liên quan. Sách cũng nhắc đến việc giữ dữ liệu trong context hiện tại để không phải truyền lặp lại qua nhiều lời gọi. Với Go, chỉ đưa state vào receiver/service khi owner và vòng đời của nó rõ; nếu không, ta chỉ đổi tham số tường minh thành dependency ẩn.

Một đối số cũng có thể đóng những vai trò khác nhau: `isEmpty(path)` hỏi về dữ liệu, `normalize(path)` biến đổi dữ liệu rồi trả kết quả, còn `save(document)` yêu cầu một hành động. Tên hàm nên giúp người đọc phân biệt các trường hợp này. Với hai đối số, quan hệ giữa chúng cần đọc ra được từ lời gọi; `movePoint(x, y)` thường rõ hơn hai giá trị trần nếu tên kiểu hoặc tên hàm chưa đủ cho biết thứ tự. Một số ngôn ngữ cho phép ghi tên argument ngay tại chỗ gọi hoặc truyền map với key rõ nghĩa; Go không có named arguments, nên người đọc dựa vào thứ tự, kiểu và tên hàm. Một struct có tên chỉ hữu ích khi nó gom các giá trị vốn cùng diễn tả một ý.

Cờ boolean đáng xem lại khi nó chọn hai hành vi khác nhau trong cùng một lời gọi. Ví dụ của sách là `getMonths(false)`: tại chỗ gọi, ta không biết `false` yêu cầu tên tháng dài hay ngắn. Nếu đó là hai hành vi riêng, `getLongMonthNames()` và `getShortMonthNames()` làm ý định lộ ra; nhưng một method có nhiệm vụ duy nhất là đặt cờ nhị phân, như `setEnabled(bool)`, không tự động là vấn đề. Tương tự, variadic phù hợp khi nhiều giá trị cùng một vai trò — chẳng hạn `fmt.Sprintf(format, args...)`, về ý nghĩa là format cùng một nhóm argument — chứ không phải túi giá trị không liên quan. Mục tiêu là để caller hiểu lời gọi mà không phải mở thân hàm để đoán.

## Nhiều kết quả tách giá trị khỏi trạng thái thất bại

```go
func divide(a, b float64) (float64, error) {
    if b == 0 {
        return 0, errors.New("division by zero")
    }
    return a / b, nil
}
```

Hàm cần import `errors`. Với đầu vào số thực hữu hạn thông thường, caller có thể dùng hàm để chia và kiểm tra mẫu số bằng 0. Ví dụ không thêm chính sách loại `NaN` hay vô cực; nếu miền dữ liệu yêu cầu số hữu hạn, validation cần thể hiện điều đó.

Hai kết quả đi cùng nhau: khi `error` khác nil, số 0 ở kết quả đầu không phải một phép chia thành công. Caller cần đọc hợp đồng trước khi dùng kết quả:

```go
quotient, err := divide(10, 0)
if err != nil {
    fmt.Println("cannot divide:", err)
    return
}
fmt.Println(quotient)
```

Đoạn gọi đặt trong `main`, cần `fmt`. Nhánh lỗi in thông báo rồi kết thúc hàm, nên không in `quotient` như một kết quả hợp lệ. Đặt `error` cuối là convention phổ biến, không phải yêu cầu compiler cho mọi hàm. Martin xem việc trả giá trị cùng lỗi là cách hợp lý trong Go khi quy ước được dùng nhất quán. Ý nghĩa của các kết quả khi thất bại vẫn do API quy định.

Với một kết quả dữ liệu và một trạng thái lỗi, quy ước này giúp caller kiểm tra lỗi trước khi dùng dữ liệu. Nếu một hàm trả nhiều giá trị cùng kiểu, tên như `lat, lng` trong chữ ký hoặc một struct như `Coordinates{Latitude, Longitude}` cho biết thứ tự có nghĩa gì. Không phải lúc nào cũng cần struct: chữ ký hàm cũng có thể mang tên kết quả.

Một cách thiết kế khác là nhận một con trỏ để ghi kết quả vào biến caller đã có:

```go
func addInto(out *int, a, b int) {
    *out = a + b
}

var total int
addInto(&total, 4, 5)
fmt.Println(total) // 9
```

Giả sử caller truyền một con trỏ khác nil; nếu `out == nil`, phép ghi sẽ panic. Trong Go, `out` vẫn là tham số con trỏ được truyền theo giá trị; hàm ghi qua con trỏ nên caller thấy `total` đổi. Điều này có thể vi phạm kỳ vọng thông thường rằng dữ liệu đi vào qua tham số và kết quả đi ra qua `return`. Chữ ký chưa cho biết rõ hàm chỉ tính rồi trả kết quả hay còn sửa biến caller sở hữu. Lời gọi dùng `fmt.Println`, nên cần import `fmt`. Nếu không cần ghi vào buffer có sẵn, `func add(a, b int) int` và `total := add(4, 5)` cho luồng dữ liệu trực tiếp hơn. API như `io.Reader.Read(p)` là ngoại lệ có chủ đích: hợp đồng của nó chính là ghi byte đọc được vào buffer caller cung cấp, thường để buffer có thể dùng lại. Điều cần tránh là biến kết quả bình thường thành thay đổi ẩn trên tham số bất kỳ.

## Kết quả có tên vẫn là biến

```go
func split(total int) (first, second int) {
    first = total * 4 / 9
    second = total - first
    return first, second
}
```

`first` và `second` được tạo khi vào hàm, nhận zero value rồi được gán. Với `total=17`, số học nguyên cho `first=7`, `second=10`, nên tổng vẫn bằng 17. Ví dụ giả định phép nhân trung gian `total * 4` không tràn `int`; chia nguyên không giữ phần lẻ.

Go cho phép `return` không đối số ở hàm có kết quả được đặt tên. Tuy nhiên, khi hàm dài, câu `return first, second` cho người đọc thấy ngay thứ tự và nguồn kết quả. Với hàm public, hãy xem chữ ký sẽ hiện ra sao trong Go documentation: tên kết quả hữu ích khi nó phân biệt các giá trị cùng kiểu, nhưng có thể thành lặp lại nếu ý nghĩa đã rõ. Named result còn có thể bị một deferred closure sửa trước khi caller nhận nó; ta sẽ xem thứ tự đó sau khi hiểu `defer`.


### Zero value có thể che một lỗi trả về

Kết quả có tên là biến cục bộ, được khởi tạo bằng zero value. Điều đó tiện, nhưng một đường lỗi có thể vô tình trả về `nil`:

```go
func compute(ctx context.Context) (value int, err error) {
    if ctx.Err() != nil {
        return 0, err
    }
    return 42, nil
}
```

Đoạn ví dụ cần import `context`; giả sử `ctx` khác nil và đã bị hủy. Điều kiện đúng, nhưng ta chưa gán `ctx.Err()` vào biến kết quả `err`; biến ấy vẫn là `nil`. Vì có named result, đoạn code vẫn biên dịch và caller nhận `value=0, err=nil`, trái với ý định. Viết `if err := ctx.Err(); err != nil { return 0, err }` tạo biến lỗi cục bộ rồi trả chính giá trị đó. Trong khối `if`, tên `err` chỉ biến cục bộ này; vì thế hãy trả rõ `return 0, err`, đừng viết naked `return`. Đặc tả cho phép compiler từ chối naked return khi tên kết quả đang bị một biến khác che khuất. Nếu bỏ tên kết quả `err`, lỗi gõ nhầm sẽ thành lỗi compile thay vì một lỗi logic khó thấy.

Named result đáng dùng khi tên làm rõ chữ ký hoặc khi thao tác trên biến kết quả thật sự giúp code dễ theo dõi. Đừng dùng nó chỉ để tránh viết các giá trị trong câu `return`; naked return buộc người đọc giữ trạng thái các kết quả trong đầu, nên chỉ hợp với hàm ngắn và đường đi đơn giản.

## Tách điều hàm đọc khỏi điều hàm làm

Command Query Separation (CQS) là một cách nhìn hữu ích: **query** trả thông tin mà không đổi trạng thái quan sát được; **command** làm một việc có hiệu ứng như cập nhật số dư, ghi file hoặc gửi thông báo. Tên và chữ ký nên giúp caller đoán được loại hành động đang diễn ra. Một hàm đọc dữ liệu từ file nhưng tên chỉ là `parse` có một hiệu ứng chưa lộ ở hợp đồng.

CQS là nguyên tắc thiết kế, không phải luật bắt mọi hàm chỉ được trả dữ liệu hoặc chỉ được thay đổi dữ liệu. `debit` có thể vừa cập nhật số dư vừa trả `error`; `Pop` có thể vừa trả phần tử vừa xóa nó vì đó là một thao tác duy nhất. Nếu caller gọi `Top` rồi `RemoveTop`, goroutine khác có thể thay stack ở giữa: hai kết quả không còn nói về cùng một phần tử. Một `Pop` được bảo vệ bằng cùng một lock có thể giữ việc đọc-và-xóa thành một bước nguyên tử. Đây là lý do về hợp đồng và đồng bộ hóa, không phải giấy phép trộn tùy ý mọi query với mọi command. Tách máy móc có thể khiến giữa hai lời gọi trạng thái đổi, hoặc bắt caller tự ghép một thao tác vốn cần diễn ra cùng nhau.

Sách còn nêu một rủi ro riêng của C++: nếu phép gán kết quả trả về có thể ném exception sau khi `pop` đã xóa phần tử, container có thể ở trạng thái không xác định. Kiểu của Go không thể overload toán tử gán theo cách ấy; với Go, vấn đề chính ở `Pop` là giữ thao tác lấy-và-xóa nguyên tử khi có concurrency.

Sách minh họa sự mơ hồ bằng `if (set("username", "unclebob"))`: `set` vừa sửa giá trị vừa trả `bool`, nên caller khó biết điều kiện đang hỏi giá trị đã tồn tại hay lần ghi vừa thành công. Tách thành query `attributeExists(...)` và command `setAttribute(...)` làm vai trò dễ đọc hơn. Trong Go, command trả `error` vẫn là quy ước hữu ích để báo thành công hay thất bại; đó không có nghĩa ta phải tách một thao tác nguyên tử thành nhiều lời gọi hoặc biến mọi kết quả thành query riêng.

## Khi hiệu ứng tạo phụ thuộc vào thứ tự

Nghĩa của **hiệu ứng phụ** đã thay đổi giữa hai lần xuất bản của *Clean Code*. Cách hiểu phổ biến khi sách xuất bản lần đầu là hàm có việc chính rồi còn làm thêm một việc ngoài dự kiến; ví dụ cũ của tác giả là hàm kiểm tra mật khẩu đăng nhập nhưng đồng thời khởi tạo session nếu mật khẩu hợp lệ. Cách dùng hiện nay rộng hơn: mọi thay đổi trạng thái còn tồn tại sau khi hàm kết thúc đều là hiệu ứng phụ, kể cả khi thay đổi ấy chính là mục tiêu của hàm. Theo nghĩa đó, `Pop` làm đổi stack, hàm thanh toán cập nhật trạng thái đơn hàng và hàm ghi file đổi nội dung trên đĩa đều không thuần (impure). Một command có thể chủ ý tạo hiệu ứng mà vẫn được thiết kế tốt; cách phân loại này giúp ta nhìn ra phụ thuộc trạng thái.

Điều cần làm rõ là trạng thái nào đổi, ai sở hữu nó và caller được dựa vào điều gì sau lời gọi. Một hiệu ứng không nhất thiết là bug; nó trở thành rủi ro thiết kế khi phần còn lại của chương trình phải đoán hoặc ghi nhớ thứ tự, vòng đời hay trạng thái ẩn.

Khi một lời gọi đổi trạng thái mà bước sau phụ thuộc vào thay đổi đó, ta có **temporal coupling** — các bước bị ràng buộc theo thời gian. Mở file phải xảy ra trước khi đọc và đóng; chỉ được release semaphore sau khi acquire thành công; vùng nhớ phải được cấp trước khi giải phóng. Đổi thứ tự hoặc bỏ một bước có thể làm tài nguyên rò rỉ, đóng sai tài nguyên, deadlock hay để dữ liệu chưa được ghi đủ. Cặp thao tác thường đi cùng nhau, nhưng chi tiết cân bằng vẫn do hợp đồng của tài nguyên quyết định. Garbage collector có thể thu hồi một số vùng nhớ, nhưng không tự đóng file descriptor hoặc release semaphore; cleanup vẫn cần owner rõ ràng.

Trong Go, đặt `defer file.Close()` ngay sau khi `os.Open` thành công giúp cleanup vẫn chạy khi hàm return sớm. Đây không phải cùng cơ chế với RAII trong C++, dù cả hai đều gắn cleanup với vòng đời tài nguyên; không nên mang máy móc ngữ nghĩa C++ sang Go. `defer` chỉ biểu diễn thứ tự cleanup trong goroutine hiện tại: nó không chờ một goroutine khác kết thúc, không thay lock, và không quyết định ai sở hữu tài nguyên nếu vòng đời vượt qua nhiều hàm. Khi trạng thái được chia sẻ, phải làm rõ ownership và đồng bộ hóa; gọi các bước theo đúng thứ tự trong một goroutine không tự làm chúng an toàn với goroutine khác. Temporal coupling cũng có thể lộ ra thành lỗi khởi tạo/hoàn tất, re-entrancy hoặc race; nếu hai lời gọi sát nhau chỉ chạy đúng theo một thứ tự khó thấy, hãy tìm state chung và ranh giới đồng bộ hóa.

Ngôn ngữ hàm giảm một số thay đổi trạng thái bằng cách giữ các giá trị bất biến. Sách ban đầu diễn đạt ý này như ngôn ngữ thuần hàm không có phép gán và không có biến; sau đó tác giả làm rõ rằng tên vẫn có thể được gắn lại, nhưng giá trị cũ không bị ghi đè. Ví dụ Clojure dùng cùng tên `clouds` cho kết quả qua các bước `map`, `filter` và `doall`; mỗi tên trỏ tới một giá trị mới, còn các giá trị trước không bị sửa tại chỗ. Mô hình này tập trung vào giá trị bất biến; ngôn ngữ vẫn có tên và binding cục bộ.

Điều đó làm luồng biến đổi dễ lần theo hơn, nhưng không loại bỏ mọi hiệu ứng. Clojure có `atom` như một cơ chế mutable tường minh; chương trình vẫn mở file và dùng các khả năng của hệ điều hành. Thậm chí có thể mô phỏng một môi trường thực thi mệnh lệnh như Lua bên trong ngôn ngữ thuần hàm. Functional programming giúp quản lý hiệu ứng và làm ranh giới mutable dễ thấy; các hiệu ứng ở biên hệ thống vẫn cần được xử lý. Go không phải ngôn ngữ thuần hàm; ta có thể giữ phép tính cục bộ dễ dự đoán và đặt mutation ở ranh giới có chủ đích mà không phải cấm cập nhật state.

Object cũng gom state và hành vi vào cùng một nơi, nên method có thể che một hiệu ứng hoặc temporal coupling phía sau lời gọi ngắn. Encapsulation hữu ích khi nó làm rõ ai quản lý state và vòng đời; nó gây bất ngờ khi method thay đổi state dùng chung mà hợp đồng không nói ra. Ví dụ C++ `LineCounter` của sách đặt `nLines`, file và các bước `initialize`/`countTheLines`/`finalize` trong class. Các hàm private làm phần việc có hiệu ứng; lời gọi public `count` ghép chúng theo thứ tự và chỉ trả số dòng. Từ phía caller, một lời gọi che thứ tự mở file, đọc từng dòng rồi đóng file; thao tác vẫn đọc file, nên Go cần thể hiện I/O và lỗi của nó trong hợp đồng. Với một ứng dụng chạy một thread, client không phải tự nhớ chuỗi bước ấy. Đây là một class tĩnh dùng như namespace, chưa phải object theo từng lần đếm. Nếu nhiều thread gọi đồng thời, state tĩnh bị chia sẻ và có thể bị cập nhật chồng chéo; sách đề xuất tuần tự hóa lời gọi hoặc đổi thành object thật với state riêng. Trong Go, giữ state theo operation hoặc dùng receiver có ownership rõ là cách chuyển ý tưởng này; nếu cố ý chia sẻ state, cần đồng bộ hóa.

*Clean Code* mô tả xử lý lỗi bằng ngôn ngữ exception, nhưng không nên dịch nguyên xi thành `panic` trong Go. Go thường trả lỗi dự kiến như một kết quả `error`; caller kiểm tra lỗi gần chỗ gọi rồi dùng early return để không lồng sâu luồng thành công. Trong ví dụ xóa trang của sách, các mã trạng thái khiến lần xóa trang, tham chiếu và cấu hình lồng vào nhau. Guard clauses bỏ phần thụt lề nhưng không xóa thứ tự phụ thuộc giữa ba thao tác. Go thường dùng `if err != nil { return ... }` để giữ đường thành công phẳng; vẫn phải kiểm tra từng lỗi và quyết định đúng tầng sẽ trả, chuyển đổi hay khôi phục nó. Phê bình của sách nhắm vào mã trạng thái được dùng trực tiếp làm điều kiện và luồng lỗi lồng sâu; nó không bác bỏ quy ước Go trả `error` cùng kết quả.

Quy tắc chính sách, bọc lỗi và quyết định lỗi nào được retry sẽ học ở [bài về error](/vi/notes/go/errors/).

Trong ví dụ của sách, hàm bên ngoài chỉ điều phối `try/catch` và ghi nhận lỗi; hàm được gọi bên trong chỉ xóa trang cùng các tham chiếu. Tách như vậy giúp người đọc xem riêng đường lỗi hoặc quy trình chính. Sách còn gợi ý để `try` mở đầu hàm và không đặt việc khác sau `catch/finally`; đó là lời khuyên cho ngôn ngữ dùng exception. Go không có khối tương đương: không cần bọc mọi `if err != nil` vào helper. Hãy giữ lỗi dự kiến cạnh thao tác gây ra nó, rồi trả lỗi hoặc áp dụng chính sách tại đúng tầng.

Nhánh xử lý lỗi nên làm rõ một việc: trả lỗi, chuyển đổi nó theo hợp đồng, hoặc khôi phục khi chính sách cho phép. Sau đó luồng thành công tiếp tục với dữ liệu hợp lệ. Nếu một thao tác thật sự có quy trình xử lý lỗi riêng gồm nhiều bước, có thể đặt quy trình ấy sau một tên hàm rõ; đừng tạo hàm chung chỉ để giấu vài dòng `if err != nil` dễ đọc.

## Closure giữ một biến qua nhiều lần gọi

```go
func sequence() func() int {
    next := 0
    return func() int {
        next++
        return next
    }
}

first := sequence()
fmt.Println(first(), first()) // 1 2
second := sequence()
fmt.Println(second()) // 1
```

Biểu thức `func() int { ... }` tạo hàm ẩn danh. Khi nó dùng biến `next` thuộc hàm bao ngoài, ta có **closure**: giá trị hàm giữ khả năng truy cập biến đó. `sequence` trả về rồi nhưng biến `next` vẫn sống đủ lâu để các lần gọi `first` tăng từ 0 lên 1 rồi 2.

Lần gọi `sequence()` thứ hai tạo biến `next` khác, nên `second()` bắt đầu từ 1. Nếu viết `another := first`, ta sao chép giá trị hàm đang có; `another` và `first` sẽ cùng làm việc với biến trạng thái ấy, không tạo bộ đếm riêng.

Có thể mở rộng factory để chọn giá trị ban đầu:

```go
func counter(start int) func() int {
    n := start
    return func() int {
        n++
        return n
    }
}

a := counter(10)
b := counter(10)
fmt.Println(a(), a(), b()) // 11 12 11
```

Đây là cùng cơ chế với `sequence`, thêm tham số `start`. Closure giữ biến, không chụp một bản sao bất biến của giá trị. Hai goroutine gọi cùng `a` có thể race trên `n`; trạng thái riêng so với `b` chưa làm `a` tự an toàn khi dùng đồng thời. Việc tăng cũng có giới hạn miền `int` nếu gọi đủ nhiều lần.

Zero value của kiểu hàm là nil; gọi một function value nil gây panic. Có thể so sánh hàm với nil để kiểm tra sự hiện diện, nhưng không so hai function value với nhau bằng `==`. Với API nhận hàm như `apply`, cần quy định hàm không nil hoặc quyết định một hành vi hợp lệ khi vắng mặt.

## Variadic: nhiều đối số được nhìn như một slice

```go
func sumAll(nums ...int) int {
    total := 0
    for _, n := range nums {
        total += n
    }
    return total
}

values := []int{1, 2, 3}
fmt.Println(sumAll(), sumAll(1, 2), sumAll(values...)) // 0 3 6
```

Tham số variadic phải đứng cuối. Trong thân hàm, `nums` có kiểu `[]int`, nên dùng vòng lặp như slice thông thường. Không truyền đối số nào cho `nums` thì nó là slice nil; vòng lặp vẫn không chạy và tổng là 0. Ví dụ giả định các phép cộng không tràn `int`.

Khi gọi `sumAll(1, 2)`, Go tạo một slice mới chứa các đối số của lần gọi. Khi đã có `values`, dấu `...` trong `sumAll(values...)` truyền chính slice đó vào hàm mà không tạo slice nền mới. Nếu hàm gán `nums[0]`, caller có thể thấy `values[0]` đổi; với slice rỗng thì không có phần tử để index. Chữ ký `...int` không tự hứa hàm chỉ đọc dữ liệu.

Variadic thuận tiện cho số lượng đối số thay đổi, nhưng không mang nghĩa lượng dữ liệu vô hạn: bộ nhớ, thời gian và giới hạn số học vẫn tồn tại.

## Đệ quy: giảm bài toán rồi quay về

```go
func factorial(n uint) uint64 {
    if n <= 1 {
        return 1
    }
    return uint64(n) * factorial(n-1)
}
```

Hàm minh họa dành cho `0 ≤ n ≤ 20`; `21!` đã vượt `uint64`. Kiểu `uint` loại số âm, nhưng không tự chặn giá trị quá lớn. Với `factorial(3)`, hàm để lại phép nhân `3 * ...`, gọi `factorial(2)`, rồi gọi `factorial(1)`. Base case trả 1; các lời gọi trước lần lượt hoàn thành `2 * 1`, rồi `3 * 2`, được 6.

Tính dừng đến từ hai phần: có base case, và mỗi lời gọi còn lại làm `n` nhỏ hơn để tiến đến base case. Mỗi lời gọi còn việc chưa làm phải giữ trạng thái trên stack. Go không bảo đảm tối ưu tail call; với phép tính tuyến tính đơn giản, vòng lặp thường dễ thể hiện giới hạn và ít cần stack hơn. Nếu công bố hàm này như một API tổng quát, cần kiểm tra miền đầu vào hoặc chọn cách biểu diễn số phù hợp hơn.

## defer gắn việc dọn dẹp với lần gọi hàm

Sau khi mở file thành công, mọi đường ra khỏi hàm đọc đều cần đóng file. `defer` cho phép đặt lời gọi đóng ngay sau chỗ nhận tài nguyên:

```go
func readFile(name string) ([]byte, error) {
    f, err := os.Open(name)
    if err != nil {
        return nil, err
    }
    defer f.Close()
    return io.ReadAll(f)
}
```

Import `os` và `io`. Nếu `Open` thất bại, hàm trả trước khi đăng ký `Close`. Nếu thành công, `defer f.Close()` đăng ký lời gọi; nó chưa đóng file ở dòng đó. `io.ReadAll` đọc dữ liệu, các biểu thức return được tính, rồi `Close` chạy trước khi caller nhận kết quả.

Ví dụ đọc này chủ động bỏ qua lỗi `Close`; nó không phải mẫu xử lý mọi tài nguyên. Với file ghi hoặc lớp có buffer, lỗi `Flush`/`Close` có thể quyết định dữ liệu đã được ghi đủ hay chưa và cần được xử lý. Defer chạy khi hàm return hoặc khi stack unwinding do panic đi qua hàm; `os.Exit` kết thúc process mà không chạy defer. Defer cũng không phải bảo đảm dọn dẹp khi process bị cưỡng bức kết thúc.

Hai quy tắc khác cần theo dõi là thời điểm tính đối số và thứ tự thực hiện:

```go
value := 1
defer fmt.Println(value)
defer func() { fmt.Println(value) }()
value = 2
// Khi hàm kết thúc: in 2 trước, rồi đến 1.
```

Lời gọi đầu tính đối số `value` ngay khi đăng ký, nên giữ số 1. Lời gọi thứ hai không truyền đối số; thân closure đọc chính biến `value` khi chạy, lúc đó bằng 2. Defer chạy theo thứ tự ngược lúc đăng ký, LIFO, nên closure in 2 trước rồi lời gọi đầu in 1.

Nếu hàm nhận đối số giá trị nhưng ta cần nó thấy trạng thái cuối, có thể truyền địa chỉ thay vì truyền bản sao của chuỗi:

```go
func reportStatus(status *string) {
    fmt.Println(*status)
}

func finishWithPointer() {
    status := "đang chờ"
    defer reportStatus(&status)
    status = "đã xong"
}
```

Khi `finishWithPointer` trả về, output là `đã xong`: defer lưu địa chỉ của `status` lúc đăng ký, rồi `reportStatus` đọc giá trị ở địa chỉ đó khi chạy. Cách này cần hàm nhận một pointer. Nếu không thể đổi chữ ký, dùng closure để gọi hàm hiện có với biến ở thời điểm cleanup; cả hai cách đều phải giữ scope của `status` sống tới khi defer chạy.

Đặt defer trong loop không tạo một vòng đời cleanup cho mỗi block. Các lần đăng ký tích lũy đến khi **hàm chứa loop** kết thúc. Nếu cần đóng từng file trước khi đọc file tiếp theo, tách xử lý một file thành hàm nhỏ có defer của riêng nó.


Quy tắc đánh giá ngay cũng áp dụng cho **receiver** của method được defer. Receiver value bị sao chép tại chỗ đăng ký; receiver pointer cũng được sao chép ngay, nhưng địa chỉ ấy vẫn dẫn tới cùng object nếu object tiếp tục bị sửa:

```go
type jobStatus struct{ value string }

func (s jobStatus) printValue()   { fmt.Println(s.value) }
func (s *jobStatus) printPointer() { fmt.Println(s.value) }

func showDeferredReceivers() {
    byValue := jobStatus{value: "queued"}
    defer byValue.printValue()

    byPointer := &jobStatus{value: "queued"}
    defer byPointer.printPointer()

    byValue.value = "done"
    byPointer.value = "done"
}
```

Khi `showDeferredReceivers` kết thúc, kết quả dự kiến là `done` rồi `queued`: defer pointer chạy trước do LIFO và đọc object đã đổi; defer value giữ bản sao struct từ lúc đăng ký. Nếu gán `byPointer` sang một địa chỉ khác sau câu `defer`, deferred call vẫn giữ pointer đã được tính lúc đăng ký.

## Một return vẫn còn bước trước khi giao kết quả

```go
func adjusted() (result int) {
    defer func() { result++ }()
    return 10
}
```

Kết quả dự kiến là 11. Trước tiên, `return 10` gán 10 vào biến kết quả `result`. Sau đó deferred closure tăng biến ấy thành 11. Cuối cùng caller mới nhận kết quả. Điều này giải thích vì sao named result có thể hữu ích khi cần xử lý lỗi cleanup; đồng thời, nó đòi hỏi người đọc biết rõ deferred code đang sửa kết quả nào. Không cần dùng mẫu này cho một hàm vốn rõ ràng với return thông thường.

## Tách hàm khi tên gọi giúp người đọc thấy quy tắc chung

Lặp lại vài dòng chưa đủ lý do để tạo helper. Hãy hỏi hai bản sao có cần thay đổi cùng nhau không và đoạn lặp dài hay quan trọng đến mức nào. *Clean Code* nhắc rằng ý tưởng giảm duplication đã có từ lâu: *The Pragmatic Programmer* nói về DRY từ năm 2000, một số normal forms của Codd giảm lặp dữ liệu và Meyer nêu Single Choice Principle năm 1988. Điều đó không biến DRY thành lệnh trích mọi đoạn code giống nhau. Sách dùng `P` cho số nơi lặp lại và `L` cho độ dài đoạn code. Đoạn càng dài càng có khả năng phải sửa về sau; nhiều bản sao khiến một thay đổi phải được tìm và làm ở nhiều nơi. Tác giả dùng bảng này để cân nhắc, không đưa ra công thức hay ngưỡng dòng cố định:

| Số bản sao `P` | Đoạn ngắn `L` | Đoạn dài `L` |
| --- | --- | --- |
| Ít | Có thể tách để người đọc dễ hiểu; bản sao ngắn tự nó chưa gây nhiều hại | Thường nên tách vì đoạn dài dễ cần sửa |
| Nhiều | Thường nên tách để thay đổi chỉ cần cập nhật một nơi | Nên tách vì vừa có nguy cơ đổi hành vi, vừa tốn công đồng bộ bản sao |

Hai trục đều là tương đối. Helper chỉ đáng tạo khi các đoạn cùng diễn tả một quy tắc; hai đoạn giống vài dòng nhưng thuộc hai trách nhiệm khác nhau có thể đọc rõ hơn nếu để riêng.

Phân biệt hai kiểu trùng lặp trước khi hợp nhất. **Essential duplication** nghĩa là các đoạn hiện thực cùng một quy tắc và thường phải đổi cùng nhau. **Accidental duplication** chỉ trông giống nhau: hai module phục vụ actor hoặc trách nhiệm khác nhau có thể phát triển theo hai hướng. Dựa trên SRP, nếu yêu cầu từ hai bên độc lập, gom code vào helper chung sẽ buộc một thay đổi riêng ảnh hưởng cả hai bên. Hãy trừu tượng hóa theo hành vi và quyền sở hữu thay đổi, không chỉ theo số dòng giống nhau.

Nếu hai đoạn gần giống nhau nhưng khác một bước xử lý, tham số hàm hoặc một function value có thể diễn tả điểm khác đó. `apply` ở đầu bài cho caller chọn phép tính mà vẫn dùng chung phần điều phối. Sách lấy ví dụ `TestableHtml` từ dự án FitNesse khoảng năm 2001: bốn đoạn tìm trang setup/teardown gần giống nhau, khác tên trang và chuỗi include, được gom thành `includeInheritedPage`. Thay đổi cách tìm trang chỉ còn một nơi, còn hàm chính cho thấy thứ tự thêm nội dung. Đổi lại, helper cần nhiều đối số để nhận tên trang, trang hiện tại, buffer và chuỗi include.

Sách thử giảm hai tham số cuối bằng cách chuyển `wikiPage` và `buffer` thành `static` fields của class. Cách đó rút ngắn lời gọi trong ví dụ tuần tự, nhưng biến dữ liệu tạm của một lần dựng HTML thành state dùng chung: hai lần gọi đồng thời có thể ghi đè page hoặc buffer của nhau. Trong Go, hãy giữ state theo từng operation hoặc gom nó vào một helper value có vòng đời rõ; đừng thay tham số tường minh bằng package-level mutable state chỉ để làm chữ ký ngắn hơn. Sau bước này tác giả còn chỉ ra rằng vẫn có thể tìm thêm duplication — việc trích helper chưa tự chứng minh cấu trúc đã tối ưu.

Trùng lặp cũng có thể nằm ở **vòng lặp duyệt**, trong khi mỗi nơi cần tính điều khác nhau cho từng phần tử. Sơ đồ sách biểu diễn building với hai floor, mỗi floor có nhiều space; `Room` là một dạng chuyên biệt của `Space`. Phần code sau cố ý đơn giản hóa mô hình, chỉ tập trung vào `Building → Floor → Space`. Ví dụ của sách có `SpaceFeature` đếm số space và `AreaFeature` cộng diện tích từng space. Cả hai đều đi qua cùng cấu trúc; chỉ phần tính bên trong vòng lặp khác nhau. Trong hệ thống thực tế, nhóm tác giả có hàng chục feature như vậy, nên mỗi bản sao của traversal là thêm một nơi phải sửa khi cấu trúc building đổi. Ta có thể giữ traversal ở một hàm và truyền callback cho phần việc biến đổi:

```go
type Building struct { Floors []Floor }
type Floor struct { Spaces []Space }
type Space struct { Width, Length float64 }

func visitSpaces(b Building, visit func(Floor, Space)) {
    for _, floor := range b.Floors {
        for _, space := range floor.Spaces {
            visit(floor, space)
        }
    }
}

func countSpaces(b Building) int {
    count := 0
    visitSpaces(b, func(_ Floor, _ Space) {
        count++
    })
    return count
}

func totalArea(b Building) float64 {
    var area float64
    visitSpaces(b, func(_ Floor, space Space) {
        area += space.Width * space.Length
    })
    return area
}
```

Ví dụ cho thấy cùng một traversal có thể đếm hoặc tính diện tích; callback vẫn nhận `Floor` để phép tính khác có thể dùng ngữ cảnh của tầng. `visitSpaces` gọi callback đồng bộ và không giữ nó lại; closure chỉ sửa biến cục bộ `count` hoặc `area`. Callback là cách Go diễn đạt lambda/block trong ví dụ sách. Bản gốc truyền cả accumulator `value` vào block, còn cách viết Go này để closure nắm accumulator tại chỗ — hai cách đều tách phần duyệt khỏi phép tính. Khi cấu trúc building đổi, nhiều khả năng chỉ traversal chung cần sửa; phép đếm và phép tính diện tích có thể giữ nguyên.

Sách cũng nêu Command, Strategy và Template Method. Phần Template Method dùng một hàm `score` giữ vòng lặp chung rồi gọi hook `score_space` để từng feature cung cấp phép tính; tác giả thích cách này hơn lambda trong ví dụ lịch sử của mình và gọi ý tưởng đó là “Write a Loop Once”. Trong Go không có kế thừa class như C++; có thể diễn đạt nhu cầu tương tự bằng function, interface hoặc composition tùy điểm biến đổi. Strategy hợp khi policy có tên và nhiều hành vi; Command hữu ích khi cần gói hành động cùng dữ liệu để thực hiện sau. Đây là lựa chọn cho nhu cầu khác nhau, không phải pattern bắt buộc. Đừng dựng pattern chỉ để tránh một vòng lặp ngắn: mục tiêu là chỉ có một nơi sở hữu quy tắc traversal thực sự dùng chung.

Sách tiếp tục chuyển một phần ngữ cảnh sang field để rút ngắn danh sách tham số. Đây là một đánh đổi, không phải mẹo luôn đúng: field làm dữ liệu phụ thuộc ít lộ ở lời gọi hơn và kéo dài vòng đời state. Trong Go, receiver trên một struct có thể phù hợp nếu field thật sự là state riêng của một lượt render. Đừng thay tham số bằng biến package-level có thể sửa hoặc một renderer dùng chung mà nhiều request cùng ghi; một lượt gọi có thể ghi đè dữ liệu của lượt khác. Nếu helper chỉ cần ngữ cảnh cục bộ, giữ nó trong biến cục bộ hoặc closure có vòng đời rõ thường an toàn hơn.

Cách tách hàm cũng định hình luồng đọc. Một hàm nên có một mục đích người đọc diễn đạt được bằng một câu; nếu câu đó phải nối nhiều việc không liên quan bằng “và”, hãy xem có thể tách trách nhiệm hay không. Sau khi giữ các việc cùng mục đích với nhau, để hàm điều phối ở mức ý tưởng của nó và chuyển chi tiết xuống hàm con có tên rõ. Người đọc khi ấy theo dõi được câu chuyện chính mà chưa cần đọc cách từng bước được cài đặt. Đây là phép thử thiết kế, không phải luật đếm số câu hay chia hàm đến mức mỗi dòng có một wrapper.

## Dựng luồng bằng ba cấu trúc

Ý tưởng **Structured Programming** xuất phát từ bài viết năm 1968 của Edsger Dijkstra về việc hạn chế `goto`. Tên bài *Go To Statement Considered Harmful* do biên tập viên Niklaus Wirth đặt; Wirth cũng là người tạo ra Pascal. Tranh luận về cách viết này kéo dài nhiều năm, rồi đến thập niên 1980 nó đã trở thành thông lệ và các ngôn ngữ mới thường cung cấp cấu trúc tương ứng.

Dijkstra đề xuất xây chương trình từ ba cấu trúc điều khiển: **sequence** chạy các bước lần lượt; **selection** dùng một điều kiện Boolean để chọn giữa hai nhánh; **iteration** lặp một đơn vị khi điều kiện còn đúng. Mỗi đơn vị có một lối vào và một lối ra, rồi các đơn vị nhỏ được ghép lồng nhau để thành hành vi lớn hơn. Trong Go, ta đọc chúng qua các câu lệnh theo thứ tự, `if`/`switch`, và `for`/`range`.

Sơ đồ Nassi–Shneiderman trong sách áp dụng các cấu trúc ấy vào hàm `QUAD(a, b, c)`. Nếu `a = 0`, sơ đồ kiểm tra tiếp `b`: khi `b ≠ 0`, trả nghiệm `-c/b`; khi `b = 0`, trả `NIL`. Nếu `a ≠ 0`, hàm tính biệt thức `d = b² − 4ac`: `d < 0` cho `NIL`, `d = 0` cho một nghiệm `-b/(2a)`, còn `d > 0` cho hai nghiệm `x₁ = (-b + √d)/(2a)` và `x₂ = (-b − √d)/(2a)`. Mỗi điều kiện và nhánh hiện thành một vùng trong sơ đồ, nên người đọc lần được đường đi mà không phải đoán bước kế tiếp.

Đây là sơ đồ về luồng điều khiển, không phải bộ giải tổng quát đã xử lý mọi trường hợp suy biến. Khi `a = 0` và `b = 0`, sơ đồ trả `NIL` mà không xét `c`. Nhưng phương trình khi ấy là `c = 0`: nếu `c = 0`, mọi `x` đều là nghiệm; nếu `c ≠ 0`, phương trình vô nghiệm. Vì vậy, riêng nhãn `NIL` chưa phân biệt được hai kết quả này. Một bộ giải đầy đủ cần trả trạng thái riêng cho “vô nghiệm” và “vô số nghiệm”.

Lý do của Dijkstra là ba cấu trúc này giúp lần theo đường đi và đánh giá kết quả; nếu `goto` có thể chuyển từ bất kỳ điểm nào đến bất kỳ điểm nào khác, việc suy luận trở nên khó thực hiện. Go vẫn có `goto`, nhưng phần lớn luồng có thể viết bằng sequence, selection và iteration; hãy tránh cú nhảy tùy tiện làm mờ thứ tự xử lý.

Đây là mô hình để giữ luồng nhìn thấy được, không phải yêu cầu mọi hàm Go chỉ có đúng một `return`. Guard clause và early return có thể làm nhánh lỗi lộ rõ, giảm lồng nhau và giữ đường thành công thẳng; điều cần kiểm tra là mỗi đường đều xử lý state và cleanup đúng hợp đồng. Có thể xem thêm các lựa chọn nhánh, vòng lặp và điều khiển trong [bài về luồng điều khiển](/vi/notes/go/flow/).

## Viết nháp rồi sửa để làm rõ ý

Hàm đầu tiên thường dài, lặp, lồng nhiều tầng hoặc có tên tạm. Martin kể rằng bộ unit test của ông bao phủ những dòng code vụng về ấy; ông viết bản nháp trước rồi đổi tên, tách hàm, bỏ duplication, giảm temporal coupling và sắp xếp lại cấu trúc trong khi vẫn giữ test chạy qua. Ý có thể áp dụng cho Go là kiểm tra hành vi quan trọng trước khi refactor rồi dùng lại các kiểm tra ấy để bảo vệ hợp đồng; không cần viết một test riêng cho từng dòng. Xem [bài về test theo hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/) để chọn test theo ranh giới hành vi.

## Hàm là ngôn ngữ của hệ thống

Một hệ thống được mô tả bằng những từ ngữ do nhóm lập trình chọn. Tên domain và context giúp người đọc thấy **đối tượng** đang được nói tới; tên hàm cho thấy **hành động** xảy ra với chúng. Chẳng hạn `approveTransfer(transfer)` đọc như một câu ngắn: duyệt một lệnh chuyển tiền. Một cây hàm tốt tiếp tục kể các bước của câu chuyện nghiệp vụ bằng chính các tên đó, còn chi tiết triển khai nằm phía dưới.

Vì vậy, mục tiêu không chỉ là làm hàm ngắn hoặc đạt một bộ heuristic. Các hàm cần ghép thành một ngôn ngữ nhất quán, đủ chính xác để người đọc hiểu hệ thống đang làm gì mà chưa phải nhảy ngay vào mọi chi tiết. Đây là lý do cuối cùng để chọn tên, ranh giới và mức trừu tượng cẩn thận.

## Thử dự đoán

**1.** Gọi `appendScore(scores, 40)` nhưng bỏ kết quả trả về. `len(scores)` có đổi không? Điều gì xảy ra với array nền khi còn chỗ và khi đã hết capacity?

**2.** Sau `first := sequence(); other := first`, nếu gọi `first()` rồi `other()`, hai kết quả là gì?

**3.** Nếu `sumAll` được đổi thành hàm gán `nums[0] = 99` khi không rỗng, lời gọi với `values...` có thể sửa `values` không?

**4.** Trong ví dụ hai defer, đổi `value = 2` thành `value = 7`. Thứ tự in là gì, và vì sao không phải cả hai đều 7?

**5.** Trong `showDeferredReceivers`, `printPointer` và `printValue` in gì? Thời điểm nào quyết định receiver mà mỗi lời gọi giữ?

**6.** Khi nào `render(page, true)` nên thành hai hàm có tên riêng, và khi nào boolean vẫn đủ rõ?

**7.** Vì sao `Pop` có thể hợp lý khi vừa trả phần tử vừa xóa nó? Điều gì có thể xảy ra nếu tách thành `Top` rồi `RemoveTop`?

**8.** Khi nào nên trả kết quả bằng các giá trị trả về, và khi nào buffer đầu ra như tham số của `io.Reader.Read` là hợp đồng phù hợp?

**9.** Theo mô hình sequence, selection và iteration, luồng `đọc file → nếu còn dữ liệu thì xử lý → lặp tới EOF` gồm những cấu trúc nào? Vì sao một `goto` nhảy tùy tiện có thể làm khó việc lần theo lỗi?

**10.** `LineCounter` dùng state tĩnh có thể chạy đúng trong chương trình một thread. Điều gì thay đổi nếu nhiều goroutine gọi `count` cùng lúc, và hai hướng xử lý nào nêu trong sách?

**11.** Vì sao “functions are verbs, contexts are nouns” hữu ích khi đặt tên? Viết một tên hàm cùng đối tượng để tạo thành câu dễ đọc.

**12.** Sơ đồ `QUAD` gặp `a = 0, b = 0`. Nếu `c = 0` thì phương trình có nghiệm nào? Nếu `c ≠ 0` thì sao, và vì sao `NIL` chưa mô tả đủ hai trường hợp?

**Giải thích:**

1. `len(scores)` vẫn là 2 vì hàm nhận một bản sao slice header. Khi còn capacity, `append` có thể ghi vào array nền đang được `scores` dùng, nhưng caller vẫn cần reslice hoặc gán kết quả để dùng độ dài mới. Khi hết capacity, `append` tạo array nền mới; nếu bỏ kết quả thì caller không nhận slice mới đó.
2. 1 rồi 2: hai giá trị hàm cùng giữ một biến trạng thái. Gọi factory một lần nữa mới tạo biến riêng.
3. Có. Slice truyền bằng `...` vẫn có thể chia sẻ array nền. Muốn giữ đầu vào, hàm phải không sửa hoặc phải sao chép phù hợp.
4. 7 rồi 1. Closure đọc biến lúc chạy, còn đối số `fmt.Println(value)` đã được tính và giữ từ lúc đăng ký defer. Thứ tự LIFO quyết định lời gọi nào chạy trước.
5. `printPointer` in `done`, `printValue` in `queued`. `defer` tính receiver ngay lúc đăng ký: nó giữ một bản sao giá trị struct hoặc bản sao địa chỉ pointer. Bản sao địa chỉ vẫn trỏ tới object đã được sửa.
6. Nếu cờ đổi ý nghĩa thao tác, tên riêng có thể làm ý định rõ hơn; nếu nó chỉ là thuộc tính nhỏ của cùng thao tác thì boolean vẫn có thể dễ hiểu. Ba đối số là dấu hiệu để rà chữ ký, không phải ngưỡng compiler.
7. `Pop` có thể giữ việc đọc và xóa trong một thao tác được đồng bộ hóa. Nếu tách ra, goroutine khác có thể đổi stack giữa hai lời gọi, khiến caller xóa một phần tử khác với phần tử vừa đọc.
8. Trả giá trị trực tiếp khi hàm tính dữ liệu cho caller. Buffer đầu ra phù hợp khi ghi vào vùng nhớ caller sở hữu là một phần của API, như `io.Reader.Read`; nếu không, con trỏ đầu ra thường làm luồng dữ liệu khó thấy hơn.
9. Các bước theo thứ tự là sequence; điều kiện “còn dữ liệu” là selection; xử lý lặp đến EOF là iteration. `goto` có thể nhảy qua các bước trung gian hoặc tới nhiều điểm, nên người đọc khó xác định đường nào đã chạy và state nào đang hợp lệ.
10. Nhiều goroutine cùng cập nhật `nLines` hoặc dùng chung file có thể race. Có thể bảo vệ một lượt `count` bằng đồng bộ hóa, hoặc tạo một instance có state riêng cho từng lần gọi; lựa chọn phụ thuộc vào hợp đồng và tuổi thọ state.
11. Danh từ giúp nhận ra đối tượng/context, động từ nói hành động. `approveTransfer(transfer)` đọc thành “duyệt lệnh chuyển tiền”, nên tên hàm cho thấy điều xảy ra với đối tượng nào.
12. Khi `a = b = c = 0`, phương trình `0 = 0` đúng với mọi `x`, nên có vô số nghiệm. Khi `a = b = 0` nhưng `c ≠ 0`, phương trình `c = 0` không có nghiệm. Cùng trả `NIL` làm mất khác biệt ấy; bộ giải đầy đủ cần biểu diễn riêng hai trạng thái.

## Tài liệu đối chiếu

- [Go specification: function types](https://go.dev/ref/spec#Function_types), [calls](https://go.dev/ref/spec#Calls), [function literals](https://go.dev/ref/spec#Function_literals), [return statements](https://go.dev/ref/spec#Return_statements) — chữ ký, truyền giá trị, variadic, closure và kết quả có tên.
- [Defer statements](https://go.dev/ref/spec#Defer_statements), [Defer, Panic, and Recover](https://go.dev/blog/defer-panic-and-recover) — thời điểm tính đối số, thứ tự và named results.
- [Go memory model](https://go.dev/ref/mem) — truy cập đồng thời vào dữ liệu dùng chung cần được tuần tự hóa bằng channel hoặc primitive đồng bộ.
- [Go specification: goto statements](https://go.dev/ref/spec#Goto_statements) — cú pháp và phạm vi giới hạn của `goto` trong Go.
- [Effective Go](https://go.dev/doc/effective_go) — nhiều kết quả và cách sử dụng hàm.
- [Go Code Review Comments: Named Result Parameters](https://go.dev/wiki/CodeReviewComments#named-result-parameters), [Don’t Panic](https://go.dev/wiki/CodeReviewComments#dont-panic), [Handle Errors](https://go.dev/wiki/CodeReviewComments#handle-errors) — cách cân nhắc tên kết quả và xử lý lỗi theo Go.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — ưu tiên sự rõ ràng và đơn giản với người đọc; tránh tầng trừu tượng không cần thiết.
- [os.Exit](https://pkg.go.dev/os#Exit) — kết thúc process mà không chạy defer.
- [io.Reader](https://pkg.go.dev/io#Reader) — ví dụ API dùng buffer đầu ra có chủ ý.
- [Go FAQ: Why does Go not have exceptions?](https://go.dev/doc/faq#exceptions) — Go thường biểu diễn lỗi thông thường bằng giá trị `error` trả cùng kết quả; `panic`/`recover` dành cho tình huống thực sự bất thường.
- Robert C. Martin, *Clean Code*, 2nd ed., chương 8 “Function Heuristics”, PDF pp. 188–215 — đối số, CQS, lỗi, trùng lặp, hiệu ứng phụ và cấu trúc hàm. Các nguyên tắc được chuyển theo ngữ nghĩa Go; lời khuyên dựa trên exception không được thay bằng `panic`.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 6, PDF pp. 149–153 và 158–162 — named result, shadowing và cách Go đánh giá đối số/receiver của `defer`.

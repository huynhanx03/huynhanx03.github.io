---
title: "Xử lý lỗi: trả error, wrap nguyên nhân và chọn cách phục hồi"
category: "Go"
tags: ["golang", "errors", "fundamentals"]
description: "Error cho caller biết thao tác nào thất bại, nguyên nhân nào còn truy vết được, và cả lỗi cleanup cuối cùng cần được xử lý ra sao."
updated: 2026-11-15
translationKey: "go/errors"
---

Một đơn hàng không giữ được số lượng hàng yêu cầu. Tầng lưu trữ biết hàng không đủ; tầng đơn hàng biết đang xử lý mã đơn nào; caller biết có nên đề nghị khách đổi số lượng hay không. Xử lý lỗi tốt mang đủ thông tin qua các tầng mà không buộc tầng nào cũng quyết định giống nhau.

Trong Go, thất bại thông thường được trả về dưới dạng giá trị. Bài này theo một lỗi từ nơi phát sinh qua bước wrap và phân loại, rồi phân biệt đường đi ấy với panic và recovery. Bạn cần biết hàm, interface và `defer`; [bài interface](/vi/notes/go/interfaces/) giải thích typed nil. Các đoạn code độc lập trừ khi nói rõ dùng lại. Đặt khai báo hàm, method ở cấp package và câu lệnh trong `main`, import `database/sql`, `errors`, `fmt`, `log` hoặc `net/http` khi dùng. Comment là kết quả dự kiến, không phải kết quả đã chạy.

## Error trả về cần caller quyết định

Interface `error` có sẵn của ngôn ngữ có hình dạng sau; không khai báo lại nó trong code ứng dụng:

```go
type error interface { Error() string }
```

Kiểu phù hợp có method `Error() string` có thể mô tả thất bại. Một thao tác nhỏ có thể trả error cùng kết quả:

```go
func divide(a, b float64) (float64, error) {
    if b == 0 {
        return 0, errors.New("division by zero")
    }
    return a / b, nil
}

value, err := divide(10, 0)
if err != nil {
    fmt.Println("cannot calculate:", err)
    return
}
fmt.Println(value)
```

Kết quả dự kiến là `cannot calculate: division by zero`. `divide` trả về bình thường với hai giá trị. Nó không ném exception cho lỗi thông thường hay tự dừng caller. Caller kiểm tra `err` rồi return khỏi `main` của mình trong đoạn này, nên không in giá trị giữ chỗ 0 như một thương hợp lệ.

Theo quy ước, `error` nằm cuối danh sách kết quả và nil nghĩa thành công. Khi thất bại, kết quả khác chỉ dùng được trong phạm vi hợp đồng hàm cho phép; một số API trả dữ liệu từng phần có ích, còn hàm này thì không. Go không có `try/catch` cho lỗi thông thường để thay thế bước quyết định ấy.

Hợp đồng lỗi bắt đầu từ việc caller cần biết gì. Giả sử `Evaluate` cộng một danh mục tiền sau khi đổi từng khoản sang một đơn vị đích. Nếu thiếu ba tỷ giá, chỉ trả cặp thiếu đầu tiên khiến caller phải gọi lại để tìm phần còn lại. Chương về xử lý lỗi trong *Learning Test-Driven Development* đặt rõ hai yêu cầu: báo đủ mọi cặp tỷ giá còn thiếu và không đưa một `Money` có vẻ hợp lệ ra ngoài khi phép tính thất bại.

Với hợp đồng đó, bài kiểm tra mô tả đầu ra lỗi trước: danh sách cặp `from->to` phải đủ, và caller phải nhận `error` riêng với kết quả. Vì `Evaluate` đổi từ một kết quả sang `(Money, error)`, mọi nơi gọi nó cũng phải cập nhật để xử lý cả hai. Chỉ nơi có bảo đảm rõ rằng lỗi không thể xảy ra mới được bỏ kết quả lỗi một cách tường minh. Bộ chuyển đổi bên dưới cũng cần cho biết không tìm thấy tỷ giá. Sau khi bài kiểm tra thất bại dẫn tới phần triển khai xử lý mọi thất bại và các bài kiểm tra qua, ta mới dọn cấu trúc lặp mà vẫn giữ nguyên hợp đồng. Khi `err != nil`, caller không dùng giá trị `Money` mặc định như tổng thành công.

### Một test buộc `Evaluate` báo đủ mọi tỷ giá thiếu

Giữ danh mục có ba khoản — 1 USD, 1 EUR và 1 KRW — rồi yêu cầu tổng bằng Kalganid, một loại tiền giả định chưa có tỷ giá nào. Ba phép tra cần thiết là `USD->Kalganid`, `EUR->Kalganid` và `KRW->Kalganid`. Nếu `Evaluate` dừng ở cặp đầu tiên, caller phải sửa một lỗi, chạy lại, rồi mới thấy các lỗi tiếp theo.

| Khoản tiền | Cặp tỷ giá cần tra | Khi chưa có rate |
| --- | --- | --- |
| 1 USD | `USD->Kalganid` | Ghi cặp này vào danh sách thiếu |
| 1 EUR | `EUR->Kalganid` | Tiếp tục duyệt và ghi cặp này |
| 1 KRW | `KRW->Kalganid` | Tiếp tục duyệt và ghi cặp này |

Vì thế, `Evaluate` duyệt hết danh mục thay vì return sớm. Phép đổi thành công được cộng vào tổng tạm; phép đổi thất bại thêm cặp nguồn–đích vào `failedConversions`, còn vòng lặp tiếp tục. Sau khi xem mọi khoản, danh sách thiếu rỗng nghĩa là trả tổng và loại tiền đích cùng `nil`. Nếu danh sách có phần tử, hàm bỏ tổng tạm và trả `NewMoney(0, "")` cùng một `error` liệt kê tất cả cặp. Caller không được dùng `Money` này như kết quả hợp lệ khi `err != nil`; phép tính một phần không phải tổng hoàn chỉnh.

Trong ví dụ Go của sách, `convert` trả `(float64, bool)`. `bool` nhận kết quả `ok` của phép tra map hai giá trị để phân biệt có và không có cặp tỷ giá; nếu hai loại tiền giống nhau, hàm giữ nguyên amount và trả `true`. `Evaluate` đổi từ một kết quả sang `(Money, error)`. Test mới yêu cầu thông báo `Missing exchange rate(s):[USD->Kalganid,EUR->Kalganid,KRW->Kalganid,]`. Dấu phẩy cuối có trong code mẫu vì vòng lặp nối dấu phẩy sau từng cặp; đó là chi tiết trình bày của ví dụ, không phải định dạng nên sao chép cho mọi API. Test cố ý so thông báo vì yêu cầu là để caller thấy mọi cặp đang thiếu. Nếu code cần phân loại lỗi ổn định, hãy dùng sentinel hoặc kiểu lỗi có cấu trúc thay vì phân tích câu chữ.

Chữ ký mới làm các lời gọi cũ không biên dịch: `convert` cần trả cả số đã đổi lẫn trạng thái thành công, còn `Evaluate` cần trả thêm error. Lỗi biên dịch chỉ ra mọi nơi phải cập nhật. Trong test chỉ kiểm tra tổng thành công, sách nhận `actualValue, _` vì error không phải điều test ấy đang kiểm tra; trong ứng dụng, chỉ bỏ error khi hợp đồng đảm bảo nó không thể xảy ra hoặc việc bỏ qua là có chủ ý.

Sau khi test đỏ dẫn tới code xanh, sách mới dọn helper so sánh: `assertEqual` vốn nhận hai `Money` được đổi thành hai `interface{}`, nên có thể so cả `Money` lẫn chuỗi `Error()`. Đây là refactor sau khi hành vi đã có test bảo vệ. Phép `!=` ở helper chỉ phù hợp với các giá trị có kiểu động so sánh được; `Money` trong ví dụ gồm số và chuỗi nên so sánh được. Empty interface không biến helper này thành bộ so sánh đúng cho mọi kiểu Go.

Sách bắt đầu đường đi JavaScript bằng `assert.throws` nhận một callback gọi hàm đang kiểm tra; nếu gọi hàm trước assertion, exception thoát ra ngoài. Cách thử hard-code riêng cho `Kalganid` chỉ làm xanh đúng một ca nên bị từ chối. Thay vào đó, `convert` trả `undefined` nếu thiếu rate, còn `evaluate` gom mọi cặp thiếu rồi ném `Error`. Ví dụ hoàn tất ở p155; `undefined` là quy ước của JavaScript, không phải giá trị lỗi của Go.

Python diễn đạt cùng yêu cầu bằng exception. Test dùng `assertRaisesRegex`, tức đối chiếu một biểu thức chính quy chứ không phải chuỗi thuần; vì vậy sách escape các ký tự như ngoặc trong mẫu thông báo. Lần đầu chạy, test nhận `KeyError` cho cặp đầu tiên thay vì message tổng hợp. Khi `evaluate` bắt `KeyError` và gom chúng, chuỗi vẫn lệch vì cách biểu diễn `KeyError` bọc khóa trong dấu nháy đơn. Sách thừa nhận đôi khi có thể đổi yêu cầu, nhưng ở đây không muốn dời mục tiêu chỉ để khớp output tình cờ: code lấy `f.args[0]`, tức khóa gốc, rồi ghép các khóa thành thông báo mong muốn. Sau khi tất cả cặp được thu thập, không có lỗi thì trả `Money`; có lỗi thì ném exception chứa toàn bộ danh sách. Test đỏ giúp lộ cách exception thật được biểu diễn, rồi implementation đổi để đáp ứng hợp đồng đã nêu. Footnote nhắc một proposal về bắt exception trong lambda đã bị từ chối năm 2014; đây là bối cảnh lịch sử của cách trình bày Python trong sách, không ảnh hưởng quy ước lỗi Go.

Ở checkpoint cuối, Chương 10 đánh dấu hoàn thành Error Wish List nhưng để lại hai mục thiết kế: cải thiện cách cài đặt quy tắc tỷ giá và cho phép thay đổi tỷ giá. JavaScript cũng làm lộ việc cùng tạo khóa chuyển đổi ở cả `convert` lẫn `evaluate`, nên việc bỏ phần lặp được thêm vào danh sách refactor. Hành vi báo đủ lỗi đã xong; cấu trúc biểu diễn và cập nhật tỷ giá chưa xong. Sách ghi code chương trên branch `chap10` và một lệnh commit local; cả hai chỉ mô tả repository ví dụ của sách, không phải thao tác cần chạy trong repo này.

## Tạo định danh khi caller cần nhận biết lỗi

**Sentinel** là một giá trị lỗi cụ thể đại diện cho điều kiện có thể nhận diện:

```go
var ErrOutOfStock = errors.New("out of stock")

func reserve(available, requested int) error {
    if requested > available {
        return ErrOutOfStock
    }
    return nil
}

err := reserve(2, 3)
if err != nil {
    err = fmt.Errorf("order A17: %w", err)
}
fmt.Println(err) // order A17: out of stock
fmt.Println(errors.Is(err, ErrOutOfStock)) // true
```

Ví dụ giả định số lượng không âm và chỉ kiểm tra hàng sẵn có; nó chưa sửa tồn kho hay thực hiện giữ hàng nguyên tử. Yêu cầu 3 khi có 2 làm hàm trả sentinel. Tầng sau thêm mã đơn bằng `%w`, tạo error giữ lại nguyên nhân bên trong.

Error ngoài là giá trị mới, nên `err == ErrOutOfStock` bằng false sau khi wrap. Message của nó cũng có thêm chữ. `errors.Is` đi theo quan hệ lỗi được giữ lại và nhận ra sentinel. So chuỗi `Error()` sẽ khiến logic nghiệp vụ phụ thuộc câu chữ, dấu câu và ngữ cảnh được bổ sung.

Điều kiện khác có thể có sentinel riêng, chẳng hạn `var ErrInvalid = errors.New("invalid input")`. Nên chọn những phân biệt mà caller thực sự cần. Với thất bại không có caller nào cần phân loại, một message dễ đọc có thể đã đủ.

Thư viện chuẩn cũng có sentinel cho những kết quả caller cần nhận diện: `sql.ErrNoRows` báo truy vấn không có dòng phù hợp, còn `io.EOF` báo đã hết dữ liệu để đọc. Nếu một tầng thêm ngữ cảnh bằng `%w`, hãy dùng `errors.Is` thay vì so trực tiếp:

```go
err := fmt.Errorf("find customer: %w", sql.ErrNoRows)
fmt.Println(err == sql.ErrNoRows) // false
fmt.Println(errors.Is(err, sql.ErrNoRows)) // true
```

Hai sentinel này không mang cùng ý nghĩa: không tìm thấy dòng có thể là kết quả nghiệp vụ hợp lệ, còn `io.EOF` thường báo luồng đã kết thúc. `io.EOF` còn có hợp đồng đặc biệt: reader phải trả chính `io.EOF`, không bọc nó; caller có thể so trực tiếp với `==`. Nếu một cấu trúc dữ liệu kết thúc bất ngờ, hãy dùng `io.ErrUnexpectedEOF` hoặc một lỗi giàu ngữ cảnh hơn. Lỗi kết nối hay lỗi đọc khác cần được phân loại theo hợp đồng riêng, không đổi thành “không có dữ liệu” chỉ vì cùng xuất hiện trong thao tác đọc.

Một convention hữu ích là dùng sentinel cho tình huống dự kiến mà caller sẽ nhận diện, như không có hàng hoặc không có dòng dữ liệu. Một lỗi có dữ liệu thay đổi theo lần xảy ra thường hợp với kiểu lỗi riêng có field. Đây là cách thiết kế thường gặp, không phải ranh giới tuyệt đối: điều quan trọng là hợp đồng nào ổn định và caller thật sự cần phân biệt điều gì.

## Thêm dữ liệu có cấu trúc khi phân loại chưa đủ

Lỗi validation cần chỉ ra input nào phải sửa:

```go
type ValidationError struct {
    Field string
    Reason string
}
func (e *ValidationError) Error() string {
    return fmt.Sprintf("%s: %s", e.Field, e.Reason)
}

err := fmt.Errorf("load account: %w", ErrInvalid)
fmt.Println(errors.Is(err, ErrInvalid)) // true

err = fmt.Errorf("create user: %w", &ValidationError{
    Field: "email", Reason: "missing",
})
var validation *ValidationError
if errors.As(err, &validation) {
    fmt.Println(validation.Field) // email
}
```

Đoạn này dùng lại `ErrInvalid` ở trên. `ValidationError` cung cấp message dễ đọc qua `Error`, còn các field cho code thông tin để sử dụng mà không cần phân tích chuỗi. Structured error khác có thể giữ code hoặc timestamp khi ứng dụng cần.

`errors.Is` hỏi một error có khớp điều kiện đích hay không. Nó có thể đi qua wrapper và gọi method tùy chỉnh `Is(error) bool`; đây không phải phép kiểm tra kiểu nói chung. `errors.As` tìm error gán được vào kiểu đích và lưu nó vào biến đích. Ở đây `validation` có kiểu `*ValidationError`, nên `&validation` cho `As` chỗ để ghi pointer ấy. Nó không chuyển mọi error tùy ý thành `ValidationError`.

Một lỗi dễ nhầm là pointer nil được bọc trong interface:

```go
func invalidInput() error {
    var detail *ValidationError
    return detail
}

err := invalidInput()
fmt.Println(err == nil) // false
```

`error` lưu cả kiểu động lẫn giá trị động. Ở đây kiểu động là `*ValidationError`, còn giá trị động là pointer nil; vì interface đã có kiểu nên `err == nil` là false. Caller tưởng có error và có thể gọi `Error`, nhưng method hiện tại dereference pointer nil. Khi thành công, hãy trả literal `nil`, không trả một typed nil. Đây là cùng một cơ chế typed nil được giải thích rộng hơn trong [bài interface](/vi/notes/go/interfaces/).

Khi một lỗi đã được wrap, `switch err.(type)` chỉ xét kiểu của error ngoài cùng. Nếu tầng dưới trả `*ValidationError` nhưng tầng trên bọc nó trong error khác, nhánh type switch không còn khớp. Dùng `errors.As` để tìm kiểu trong chuỗi hoặc cây lỗi.

### Phân loại lỗi sau khi nó đã được wrap

Giả sử ứng dụng có kiểu lỗi ổn định `DependencyUnavailableError`, còn use case thêm tên thao tác bằng `%w`. Type switch ở handler nhìn thấy wrapper ngoài cùng nên có thể bỏ lỡ kiểu bên trong. `errors.As` đi theo chuỗi lỗi và lấy kiểu mà handler cần:

```go
type DependencyUnavailableError struct{}

func (e *DependencyUnavailableError) Error() string {
    return "a required dependency is unavailable"
}

type InvalidIDError struct{}

func (e *InvalidIDError) Error() string { return "invalid ID" }

func responseStatus(err error) int {
    if err == nil {
        return http.StatusOK
    }
    var invalidID *InvalidIDError
    if errors.As(err, &invalidID) {
        return http.StatusBadRequest
    }
    var unavailable *DependencyUnavailableError
    if errors.As(err, &unavailable) {
        return http.StatusServiceUnavailable
    }
    return http.StatusInternalServerError
}

func main() {
    unavailable := fmt.Errorf("load transaction: %w", &DependencyUnavailableError{})
    invalidID := fmt.Errorf("parse transaction ID: %w", &InvalidIDError{})
    unexpected := errors.New("unexpected failure")
    fmt.Println(responseStatus(unavailable)) // 503
    fmt.Println(responseStatus(invalidID))   // 400
    fmt.Println(responseStatus(unexpected))  // 500
}
```

Ví dụ giả định `DependencyUnavailableError` là một phần hợp đồng ổn định do ứng dụng sở hữu. Lỗi không nhận diện được thành 500; chỉ lỗi input đã được xác định mới thành 400. Ứng dụng khác có thể cần ánh xạ khác. “Tạm thời” không tự chứng minh thao tác chưa xảy ra, không tự cho phép retry và cũng không có nghĩa mọi lỗi mạng đều thành 503. Adapter nên chuyển lỗi riêng của driver thành loại lỗi domain/API thích hợp; handler không nên phụ thuộc kiểu driver hoặc phân loại bằng chuỗi message.

Tài liệu hiện hành còn có `errors.AsType[T](err)`, thêm từ Go 1.26. Khi cần lấy một kiểu lỗi cụ thể và phiên bản Go tối thiểu của dự án từ 1.26 trở lên, hàm này trả trực tiếp giá trị cùng bool khớp; `errors.As` vẫn cần khi truy vấn qua một interface hoặc khi hỗ trợ phiên bản cũ hơn. Không cần nâng phiên bản chỉ để đổi cú pháp.

## Giữ nguyên nhân có chủ đích

`fmt.Errorf("create user: %w", err)` giữ liên kết để unwrap và kiểm tra. Dùng `%v` chỉ tạo chữ, không giữ liên kết unwrap đó. Khác biệt này là một phần API: nếu caller tìm được sentinel riêng của storage qua wrapping, họ có thể bắt đầu phụ thuộc nó. Hãy đưa ra nguyên nhân phù hợp để caller biết, hoặc chuyển thành hợp đồng lỗi do tầng hiện tại sở hữu.

Chọn cách trả dựa trên điều caller được phép biết:

| Caller cần gì? | Cách trả | Caller nhận được gì? |
| --- | --- | --- |
| Không cần ngữ cảnh hay phân loại mới | `return err` | Chính lỗi hiện có; không tạo thêm lớp |
| Cần ngữ cảnh và được phép kiểm tra nguyên nhân | `fmt.Errorf("load account: %w", err)` | Có message mới và có thể dùng `errors.Is`/`errors.As` với nguyên nhân bên dưới |
| Cần thêm chữ nhưng phải giấu kiểu/giá trị nội bộ | `fmt.Errorf("load account: %v", err)` hoặc lỗi domain không có `Unwrap` | Chỉ thấy lỗi ở ranh giới hiện tại; không kiểm tra được nguyên nhân nội bộ |
| Cần một điều kiện ổn định hoặc dữ liệu có cấu trúc | Sentinel hoặc kiểu lỗi có field | Caller nhận diện hợp đồng đã công bố; chỉ thêm `Unwrap` nếu nguyên nhân cũng thuộc hợp đồng |

Wrapping có thể vừa thêm ngữ cảnh vừa đánh dấu một điều kiện cụ thể, chẳng hạn wrap `ErrNotFound` để `errors.Is` nhận ra nó. Cả hai trường hợp đều làm nguyên nhân trở thành điều caller có thể dựa vào. Nếu đó không phải cam kết API, hãy chuyển lỗi sang loại do domain sở hữu thay vì để chi tiết triển khai lọt qua.

Một package chứa tất cả sentinel và error type cho mọi tính năng cũng có thể thành điểm phụ thuộc chung: nhiều package không liên quan phải import nó, và thay đổi ở đó ảnh hưởng cả hệ thống. *Clean Code* giải thích vì sao áp lực này có thể làm hợp đồng lỗi kém đi: ví dụ C dùng chung `error.h` được mọi module include; trong build system cũ, thêm mã lỗi có thể buộc cả hệ thống biên dịch lại, nên lập trình viên ngại thêm mã mới và đôi khi dùng lại mã cũ với ý nghĩa khác. Java enum có thể giảm số class cần biên dịch lại, nhưng nhiều class vẫn phụ thuộc cùng một danh mục.

Go có interface `error` chung, còn giá trị và kiểu lỗi cụ thể có thể đặt cạnh domain sở hữu chúng. Việc thỏa interface ngầm không bắt buộc phải gom mọi lỗi vào một package trung tâm. Nếu nhiều domain phải import package `errors` chứa tất cả sentinel, dependency hub vẫn hình thành dù build nhanh hơn. Giữ lỗi cục bộ gần nơi tạo ra nó; chỉ chia sẻ khi nó thật sự là hợp đồng ổn định giữa các domain. Caller có thể nhận diện điều kiện bằng `errors.Is` hoặc lấy kiểu cụ thể bằng `errors.As`, không cần một danh mục toàn hệ thống. Đừng dựng một “error manager” tổng quát chỉ để gom mọi lỗi vào một chỗ.

Nhiều tầng có thể thêm ngữ cảnh hữu ích mà vẫn để ranh giới ngoài xử lý:

```go
err := error(&ValidationError{Field: "email", Reason: "missing"})
err = fmt.Errorf("create user: %w", err)
err = fmt.Errorf("submit signup: %w", err)

var validation *ValidationError
if errors.As(err, &validation) {
    fmt.Println("please correct", validation.Field) // please correct email
}
```

`As` đi qua hai wrapper đến lỗi validation. Mỗi tầng đóng góp thao tác mình hiểu; không tầng nào phải log chỉ vì nó trả error. Handler cuối có thể log toàn bộ ngữ cảnh một lần và đưa ra phản hồi phù hợp.

`errors.Is`, `errors.As` và wrapping bằng `%w` có từ Go 1.13. Từ Go 1.20, `errors.Join` ghép các thất bại thành error có nhiều con. Vì vậy việc kiểm tra hoạt động trên cả cây lỗi lẫn chuỗi wrap tuyến tính. `Is`, `As` xét các nhánh; đừng giả định gọi lặp `errors.Unwrap` dạng trả một error sẽ duyệt hết lỗi được join. [Tài liệu package errors](https://pkg.go.dev/errors) mô tả các quy tắc duyệt này.

## Chọn phản ứng từ ý nghĩa thao tác

Cùng một error có thể dẫn đến quyết định khác nhau tại các ranh giới khác nhau:

| Quyết định | Khi phù hợp | Điều caller phải xác định |
| --- | --- | --- |
| Trả lên trên | Tầng khác biết thất bại có ý nghĩa gì với người dùng hoặc nghiệp vụ | Thêm ngữ cảnh có ích và giữ nguyên nhân phù hợp |
| Retry | Điều kiện có thể tạm thời và lặp thao tác an toàn | Giới hạn số lần hoặc tổng thời gian, dùng backoff và tôn trọng hủy |
| Kết thúc | Chương trình không thể tiếp tục, chẳng hạn thiếu cấu hình bắt buộc | Để ranh giới chương trình quyết định và dọn tài nguyên cần thiết |
| Log rồi tiếp tục | Có fallback hoặc kết quả từng phần chấp nhận được | Làm rõ kết quả đó và tránh log trùng |

Timeout khi thanh toán không chứng minh thanh toán chưa xảy ra. Server có thể đã thực hiện trước khi response bị mất. Retry thiếu kiểm soát có thể trừ tiền hai lần. Retry an toàn phụ thuộc ngữ nghĩa thao tác, cơ chế idempotency và trạng thái bên ngoài đã biết, thay vì dò từ như “timeout” trong message.

Tương tự, “hết hàng” không tự dẫn đến retry. Trạng thái có thể chưa đổi trong khoảng thời gian hữu ích, và quy tắc nghiệp vụ có thể yêu cầu chọn số lượng khác. Thư viện thông thường nên trả thất bại thay vì gọi `os.Exit`, vì chương trình sở hữu quyết định kết thúc. `os.Exit` không chạy deferred function; cần dọn tài nguyên bắt buộc trước khi thoát. Log hữu ích nhất ở tầng xử lý thất bại cuối cùng, nơi đã biết kết quả sẽ được xử lý ra sao.

### Xử lý lỗi một lần, và bỏ qua phải có chủ ý

Ghi log là một cách xử lý lỗi; trả lỗi lên caller cũng là một cách chuyển trách nhiệm. Nếu tầng validation log chi tiết rồi tầng HTTP lại log cùng error, một lỗi tạo ra nhiều dòng trùng nhau. Khi nhiều request chạy đồng thời, các dòng ấy còn có thể xen vào log khác. Thường hãy để tầng thấp trả error; tầng giữa thêm ngữ cảnh bằng `%w`; tầng quyết định kết quả cuối cùng mới ghi log. Log thêm ở giữa chỉ khi tầng đó thật sự xử lý một phần lỗi mà tầng ngoài không thể ghi lại.

Đôi khi hợp đồng cho phép bỏ lỗi, chẳng hạn một thông báo best-effort có cơ chế thử lại riêng. Việc bỏ phải nhìn thấy được tại chỗ gọi:

```go
_ = notify()
```

Gán vào blank identifier không đổi kết quả chạy, nhưng báo rõ với người đọc đây là quyết định. Nếu cần comment, giải thích vì sao mất thông báo vẫn chấp nhận được; comment chỉ lặp lại “ignore error” không giúp thêm thông tin. Bỏ lỗi nên là lựa chọn có lý do, không phải cách làm im cảnh báo.

## Lỗi cleanup trong `defer` cũng thuộc hợp đồng

Một lời gọi `defer rows.Close()` bảo đảm `Close` được gọi, nhưng nếu `Close` trả lỗi thì error đó bị bỏ. Với tài nguyên đọc, có thể điều này được chấp nhận; với writer có buffer, lỗi lúc đóng có thể cho biết thao tác chưa hoàn tất như caller mong đợi. Ta cần quyết định lỗi thao tác chính và lỗi cleanup được ưu tiên hay giữ lại cả hai.

Với `database/sql.Rows`, sau khi `Next` trả false, hãy kiểm tra `Rows.Err()` để phân biệt hết dòng bình thường với lỗi khi duyệt. Rows tự đóng khi duyệt xong; `Close` idempotent và không đổi kết quả `Rows.Err()`. Tuy vậy, lỗi do driver trả về từ `Close` vẫn có thể quan trọng, nhất là khi một batch vừa đọc vừa ghi. `defer` bảo vệ vòng đời tài nguyên nhưng không tự xử lý lỗi cleanup.

Named result cho phép closure trong `defer` sửa `err` trước khi hàm trả về, nhưng câu lệnh `err = w.Close()` không đủ an toàn: nếu `Close` thành công, nó có thể xóa lỗi ghi/đọc đã có; nếu `Close` cũng lỗi, nó có thể thay thế nguyên nhân chính. `return closeErr` bên trong closure cũng chỉ return khỏi closure, không trả lỗi đó khỏi hàm bên ngoài. Hãy kiểm tra `err` trước rồi chọn hợp đồng rõ ràng: giữ cả hai bằng `errors.Join`, ưu tiên lỗi thao tác và ghi nhận lỗi cleanup riêng, hoặc bỏ qua cleanup một cách có chủ ý.

Ví dụ sau sở hữu một writer và đóng nó sau đúng một lần ghi. `n` là số byte `Write` chấp nhận; lỗi đóng có kiểu riêng để caller nhận diện:

```go
type CleanupError struct{ Err error }

func (e *CleanupError) Error() string { return "close output: " + e.Err.Error() }
func (e *CleanupError) Unwrap() error { return e.Err }

func writeAndClose(w io.WriteCloser, data []byte) (n int, err error) {
    defer func() {
        closeErr := w.Close()
        if closeErr == nil {
            return
        }
        cleanupErr := &CleanupError{Err: closeErr}
        if err == nil {
            err = cleanupErr
            return
        }
        err = errors.Join(err, cleanupErr)
    }()

    n, err = w.Write(data)
    if err == nil && n != len(data) {
        err = io.ErrShortWrite
    }
    if err != nil {
        err = fmt.Errorf("write output: %w", err)
    }
    return n, err
}
```

Đoạn này cần import `errors`, `fmt` và `io`; giả sử `w` chứa một writer dùng được, không phải interface nil hay typed-nil pointer, và ownership được chuyển vào hàm. `return n, err` trước khi giao kết quả sẽ gán giá trị cho named results, rồi closure trong `defer` mới chạy. `io.Writer` yêu cầu trả error khi `n < len(data)`; code cũng đổi trường hợp writer vi phạm hợp đồng và trả thiếu byte nhưng không báo lỗi thành `io.ErrShortWrite`. Hàm ghi đúng một lần, không tự retry. Nếu ghi thành công nhưng đóng lỗi, caller nhận `n` byte đã được `Write` chấp nhận cùng `CleanupError`; điều đó không tự bảo đảm dữ liệu đã bền vững ở đích. Nếu cả `Write` lẫn `Close` lỗi, `errors.Join` giữ được cả hai để `errors.Is`/`As` kiểm tra.

Caller có thể phân biệt lỗi cleanup mà không đọc message:

```go
n, err := writeAndClose(w, payload)
if err != nil {
    var cleanupErr *CleanupError
    if errors.As(err, &cleanupErr) {
        fmt.Println("cleanup failed after", n, "bytes were accepted")
    }
}
```

Nếu chỉ lỗi ghi, kết quả không chứa `CleanupError`. Nếu chỉ lỗi đóng, `n` vẫn cho biết số byte được writer nhận trước khi đóng. Nếu cả hai lỗi, cây lỗi có cả lỗi ghi lẫn lỗi cleanup. Cách ưu tiên cần theo hợp đồng: không được để lỗi đóng ghi đè lỗi ghi ban đầu như thể thao tác chính đã thành công. Cũng không nên bỏ `Close` error nếu nó có thể ảnh hưởng dữ liệu hoặc tài nguyên.

## Panic tháo stack; recover thuộc ranh giới kiểm soát

Panic đi theo luồng điều khiển khác với trả error:

```go
func boundary() {
    defer func() {
        if value := recover(); value != nil {
            log.Printf("panic: %v", value)
        }
    }()
    panic("unexpected state")
}
```

Import `log` cho hàm này. Gọi `boundary` gây panic, bắt đầu tháo call stack của goroutine đó và chạy các deferred function trên đường đi. Hàm được defer trực tiếp gọi `recover`, nhận giá trị panic rồi ghi log. Prefix log có thể thay đổi. Khi recovery xong, `boundary` return; chương trình không tiếp tục ở câu lệnh ngay sau `panic`.

`panic` phù hợp với tình huống thật sự không thể tiếp tục, thường là vi phạm do lập trình viên như status code không hợp lệ, hoặc dependency bắt buộc không thể khởi tạo. Ví dụ, regular expression cố định trong source có thể dùng `regexp.MustCompile`: pattern sai là lỗi cấu hình của chương trình và package chủ động panic khi khởi tạo. Với pattern đến từ config hoặc input bên ngoài, dùng `regexp.Compile` để trả error và cho caller sửa hoặc báo lỗi. Lỗi mạng, file thiếu, request không hợp lệ và điều kiện nghiệp vụ thường không phải lý do để panic.

`database/sql.Register` cũng panic nếu truyền driver nil hoặc đăng ký trùng tên. Đây là lỗi thiết lập chương trình, không phải cách báo một request hay lỗi kết nối thông thường.

Ngay cả khi ứng dụng không thể chạy nếu dependency bắt buộc lỗi, constructor hoặc bước startup trả error thường giúp `main` quyết định rõ cách dừng, ghi log và cleanup. Chỉ dùng panic khi đó thực sự là bất biến khởi tạo mà chương trình không thể đáp ứng; không biến mọi lỗi startup thành panic mặc định.

Recovery chỉ có tác dụng khi `recover` được gọi trực tiếp bởi deferred function trên cùng goroutine đang panic. Recover trong `main` không bắt được panic của goroutine khác; chuyển chính lời gọi `recover()` vào helper thông thường do hàm defer gọi cũng không đáp ứng điều kiện gọi trực tiếp này.

Đoạn code minh họa cơ chế, không phải wrapper mặc định cho mọi hàm. Thất bại dự kiến như input sai, file thiếu và timeout thường nên được trả dưới dạng error. Ranh giới recovery có kiểm soát cần kế hoạch ghi log, stack trace và kết quả của thao tác thất bại; nuốt panic rồi báo thành công che đi thất bại. Recovery cũng không rollback trạng thái đã đổi trước panic. Một số fatal runtime errors không recover được như panic thông thường.

## Theo lỗi đến quyết định xử lý

**1.** `Evaluate` gặp ba tỷ giá còn thiếu trong một danh mục. Error contract nên trả gì, và caller dùng kết quả `Money` thế nào?

**2.** Error giữ hàng đã được wrap thêm `order A17`. Nên kiểm tra thế nào để nhận biết thiếu hàng, và vì sao so bằng trực tiếp sai?

**3.** Handler cần tên field không hợp lệ từ lỗi đã wrap hai lần. Nên dùng `Is` hay `As`, và log ở đâu?

**4.** `Write` nhận đủ byte nhưng `Close` trả lỗi. Caller có thể kết luận gì từ `n` và `err`?

**5.** Goroutine gửi yêu cầu thanh toán rồi nhận timeout. Chỉ riêng dữ kiện ấy có đủ để retry không?

**Giải thích:**

1. Trả một error nêu đủ ba cặp `from->to`, đồng thời không đưa tổng chưa hoàn chỉnh ra như `Money` thành công. Caller chỉ dùng kết quả nghiệp vụ khi `err == nil`.
2. Dùng `errors.Is(err, ErrOutOfStock)`. Wrapper ngoài là giá trị error khác nhưng vẫn giữ sentinel làm nguyên nhân.
3. Dùng `As` với `var validation *ValidationError` và `&validation`, rồi đọc `validation.Field` khi khớp. Log ở tầng xử lý kết quả, thường một lần với ngữ cảnh tích lũy; tầng giữa có thể trả error bổ sung ngữ cảnh.
4. `n` cho biết writer nhận bao nhiêu byte, còn `err` cho biết cleanup thất bại. Caller có thể nhận diện `CleanupError` bằng `errors.As`; lỗi đóng không chứng minh bytes đã được lưu bền vững, cũng không xóa lỗi ghi nếu cả hai cùng xảy ra.
5. Không. Phải xác định yêu cầu đầu có thể đã có tác dụng hay chưa và lặp lại có an toàn không. Dùng thiết kế idempotency hoặc đối soát phù hợp nếu cần, cùng giới hạn thời gian và số lần khi được phép retry.

## Tài liệu đối chiếu

- Robert C. Martin, *Clean Code*, 2nd ed., chương 8 “Function Heuristics”, PDF pp.197–198 — danh mục error, chi phí coupling khi build và nguy cơ dependency magnet; ví dụ được chuyển theo ranh giới package của Go.
- [Interface `error`](https://pkg.go.dev/builtin#error) và [package errors](https://pkg.go.dev/errors) — hợp đồng lỗi của Go và cách caller phân loại.
- [errors package](https://pkg.go.dev/errors) — matching, extraction, join và duyệt cây lỗi; `AsType` có từ Go 1.26.
- [Working with errors in Go 1.13](https://go.dev/blog/go1.13-errors) — wrapping và quyết định API.
- [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — `%w` và khả năng unwrap error.
- [regexp.Compile and regexp.MustCompile](https://pkg.go.dev/regexp#Compile) — trả lỗi khi pattern không hợp lệ hoặc panic với pattern cố định không hợp lệ.
- [database/sql.Register](https://pkg.go.dev/database/sql#Register) — các trường hợp đăng ký driver bị panic.
- [database/sql.ErrNoRows](https://pkg.go.dev/database/sql#ErrNoRows) và [io.EOF](https://pkg.go.dev/io#EOF) — sentinel kết quả truy vấn và hợp đồng kết thúc luồng; `io.EOF` không được wrap.
- [database/sql.Rows.Close and Rows.Err](https://pkg.go.dev/database/sql#Rows.Close) — đóng rows, tự đóng khi duyệt hết và báo riêng lỗi duyệt.
- [io.Writer and io.WriteCloser](https://pkg.go.dev/io#Writer) — số byte được nhận và hợp đồng ghi/đóng.
- [Go specification: defer and handling panics](https://go.dev/ref/spec#Defer_statements) — thứ tự chạy defer, named result và ngữ nghĩa panic/recover.
- [Go Code Review Comments: PanicAndRecover](https://go.dev/wiki/CodeReviewComments#PanicAndRecover) — panic không thay thế cho error ở luồng xử lý thông thường.
- [os.Exit](https://pkg.go.dev/os#Exit) — kết thúc mà không chạy defer.
- James W. Grenning, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, chương 10 “Error Handling”, PDF pp.147–160 — viết rõ error contract, phản ánh error qua nhiều chữ ký và hoàn thiện test qua Red–Green–Refactor. Ví dụ JavaScript/Python được dùng để hiểu cùng yêu cầu, không áp cú pháp của chúng sang Go.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 7 “Error management”, PDF pp.163–181 — panic, wrapping, `Is`/`As`, xử lý một lần, bỏ qua có chủ ý và error trong `defer`.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 6 #45, PDF pp.153–156 — typed nil trong error interface; phần giải thích đầy đủ nằm ở [bài interface](/vi/notes/go/interfaces/).

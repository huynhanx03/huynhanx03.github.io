---
title: "Interface phía dùng và cách lắp dependency"
category: "Go"
tags: ["golang", "interfaces", "dependency-injection", "architecture"]
description: "Tìm interface từ nhu cầu thật của caller, phân biệt hợp đồng với dependency injection, rồi lắp adapter và quản lý vòng đời ở điểm khởi động."
updated: 2026-11-28
translationKey: "go/consumer-interfaces-and-dependency-wiring"
---

Một dịch vụ báo giá cần biết kho còn bao nhiêu hàng và phương thức thanh toán có thêm khoản phí nào. Nếu `OrderService` tự mở kết nối database và tự tạo client thanh toán bên trong, code có thể chạy với hai hệ thống ấy, nhưng mỗi nơi dùng dịch vụ lại bị buộc vào cùng cách dựng chúng. Ta muốn thay bằng dữ liệu giả khi kiểm tra hành vi, hoặc thay adapter khi triển khai, mà quy tắc báo giá vẫn chỉ hỏi đúng hai điều nó cần.

Bài này đi từ một yêu cầu cụ thể đến hợp đồng nhỏ ở phía dùng, rồi theo dependency qua service, adapter và điểm khởi động. Ta phân biệt **interface** (hành vi caller cần) với **dependency injection** (cách caller cung cấp implementation), và kết thúc ở vòng đời startup/shutdown để biết ai tạo, chạy và giải phóng tài nguyên. Bạn nên biết [hàm và error](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/), [interface trong Go](/vi/notes/go/interfaces/), cùng [cách package phụ thuộc nhau](/vi/notes/go/packages-cohesion-and-dependencies/).

Các đoạn code là mảnh minh họa theo giả định ghi rõ; chúng chưa được chạy. Model, entity và DTO vẫn chỉ giữ field, tag hoặc accessor đơn giản theo quy ước của repository. Quyết định nghiệp vụ nằm trong service/use case.

## Nhu cầu cụ thể cho ta biết phần nào cần khái quát

Trong chương 9 của *Learning Test-Driven Development*, một danh mục tiền tệ ban đầu chỉ cần đổi EUR sang USD bằng một tỷ giá cố định. Khi ví dụ phải xử lý thêm USD sang KRW, một biến tỷ giá đơn lẻ không còn diễn tả đủ dữ liệu. Ta cần một bảng tra theo cả tiền nguồn lẫn tiền đích:

| Từ | Đến | Tỷ giá minh họa |
| --- | --- | ---: |
| EUR | USD | 1.20 |
| USD | EUR | 0.82 |
| USD | KRW | 1,100 |
| KRW | USD | 0.00090 |
| EUR | KRW | 1,344 |
| KRW | EUR | 0.00073 |

Tỷ giá hai chiều không nhất thiết là nghịch đảo chính xác. Với các số trên, `100 EUR → 120 USD → 98.4 EUR`; phần chênh lệch có thể phản ánh spread hoặc giả định của ví dụ, chứ không phải lỗi làm tròn. Một test yêu cầu `2 USD = 2,200 KRW` buộc chương trình dùng tỷ giá đúng cho cặp tiền ấy. Đây là cách chương về **transformation priority premise** dùng test cụ thể để dẫn dần tới cách cài đặt tổng quát hơn; nó không phải quy tắc rằng mọi test đều cần thêm interface.

Trong Go, bảng tỷ giá có thể là một map. Cặp tiền phải là khóa vì `EUR → USD` và `USD → EUR` là hai tra cứu khác nhau:

```go
import (
    "errors"
    "fmt"
)

type Currency string

type CurrencyPair struct {
    From Currency
    To   Currency
}

type Rates map[CurrencyPair]float64

var ErrRateNotFound = errors.New("exchange rate not found")

func Convert(
    rates Rates,
    amount float64,
    from Currency,
    to Currency,
) (float64, error) {
    rate, ok := rates[CurrencyPair{From: from, To: to}]
    if !ok {
        return 0, fmt.Errorf("%s to %s: %w", from, to, ErrRateNotFound)
    }
    return amount * rate, nil
}
```

Ví dụ giả định các rate đã được nạp từ cấu hình và số tiền trong phạm vi biểu diễn phù hợp với `float64`; code ở đây tập trung vào cách tra bảng, không thiết kế kiểu tiền chính xác cho hệ thống tài chính. Khi thêm tỷ giá `USD → GBP` chưa có trong map, phép tra chỉ trả zero value nếu ta bỏ kết quả `ok`. Khi ấy phép nhân có thể trả 0 mà không báo thiếu dữ liệu. Đọc cả giá trị lẫn cờ tồn tại rồi trả lỗi giúp caller phân biệt “tỷ giá bằng 0 hợp lệ” với “không tìm thấy cặp tiền”. Cách đọc này cũng khác ngôn ngữ: Go trả zero value nếu bỏ cờ; JavaScript có thể đưa `undefined` vào phép tính; Python báo `KeyError` khi tra khóa thiếu. Đừng chuyển một kết quả của sách sang Go mà bỏ qua ngữ nghĩa map của Go. [Bài xử lý lỗi](/vi/notes/go/errors/) giải thích cách truyền ngữ cảnh lỗi tới caller.

Sách kiểm tra giới hạn ấy bằng cách tạm bỏ cả tỷ giá EUR → USD lẫn USD → KRW. Trong Go, phép tra không kiểm tra `ok` tạo ra giá trị 0: test danh mục USD 5 + EUR 10 trả USD 5 thay vì USD 17, còn test USD 1 + KRW 1.100 trả KRW 1.100 thay vì KRW 2.200. JavaScript nhận `undefined`, nên phép nhân thành `NaN`; Python dừng ở `KeyError` với khóa bị thiếu. Đây là ba hành vi runtime khác nhau, không phải cùng một hợp đồng lỗi. Sách đưa xử lý lỗi tốt hơn vào danh sách công việc tiếp theo; implementation Go ở đây chủ động đổi cặp thiếu thành `ErrRateNotFound` ngay tại ranh giới caller.

Điều vừa khái quát là **dữ liệu và thuật toán tra cứu**, chưa phải interface. Bài học thiết kế là bắt đầu từ điều kiện đã có, nhận ra phần nào thay đổi khi có yêu cầu thứ hai, rồi chỉ thêm lớp khái quát mà những điều kiện ấy đòi hỏi. Nếu một hàm hiện chỉ dùng một implementation ổn định, gọi concrete type có thể là lựa chọn rõ hơn.

## Caller định nghĩa capability mình thật sự cần

Giả sử package `order` cần đọc số lượng trong kho. Nó không cần mọi thao tác mà package storage có thể cung cấp như thêm hàng, xóa hàng, xuất báo cáo hay đổi nhà cung cấp. Caller chỉ cần một capability:

```go
package order

import "context"

type InventoryReader interface {
    Available(ctx context.Context, sku string) (int, error)
}
```

Trong Go, kiểu có method phù hợp tự thỏa interface; producer không cần import interface của consumer hay viết `implements`. Adapter PostgreSQL có thể cung cấp `Available`, adapter bộ nhớ cũng có thể cung cấp cùng hành vi. Mỗi package dùng interface riêng nhỏ nếu nhu cầu của chúng khác nhau. Ví dụ package `order` chỉ cần `Available`, còn package kiểm kê có thể cần `Adjust` hoặc `Reconcile`; gom tất cả vào `InventoryStore` sẽ bắt mỗi caller phụ thuộc vào method họ không gọi.

Interface có giá trị khi nó thể hiện một ranh giới có lý do: nhiều kiểu chia sẻ hành vi, caller cần thay implementation, hoặc caller muốn nhận capability hẹp hơn để không thể gọi thao tác ngoài ý muốn. Ví dụ nhận `InventoryReader` thay vì `InventoryAdmin` làm `OrderService` không thể sửa tồn kho. Đây là hợp đồng về quyền gọi, không phải bảo đảm rằng tồn kho sẽ ổn định sau lần đọc.

Go Mistakes #5 nhắc rằng interface thêm một tầng chuyển tiếp; nếu không làm rõ hành vi chung, ranh giới phụ thuộc hay quyền cần giới hạn, nó chỉ khiến người đọc phải lần thêm một nơi. Sách cũng nêu chi phí dispatch như một cân nhắc; không nên biến nhận xét về runtime thành khẳng định rằng mọi interface đều có chi phí đáng kể. Trước hết hãy xem code có dễ đọc, dễ thay đổi và đáp ứng workload không; chi phí hiệu năng cần được đo trong hệ thống thật.

Go Mistakes #6 gọi vị trí interface là phía consumer và phía producer. Trong đa số package ứng dụng, consumer hiểu mình cần method nào nên định nghĩa interface ở đó. Chẳng hạn package lưu trữ có thể cung cấp `*CustomerStore`, còn package màn hình chỉ đặt một interface chứa `GetCustomer`. Producer không phải chọn trước một abstraction lớn cho mọi client. Hình 2.4 đặt interface cùng producer; Hình 2.5 chuyển hợp đồng hẹp về package consumer, còn Hình 2.6 nhấn mạnh kiểu concrete thỏa hợp đồng ngầm mà không phải import package đó. Vì Go kiểm tra method set ngầm, package storage không cần import package order chỉ để viết `implements order.InventoryReader`; nếu order lại import storage, khai báo phụ thuộc ngược ấy có thể tạo import cycle. Tài liệu [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) cũng khuyên đặt interface ở package dùng giá trị interface và để implementation trả kiểu cụ thể. Đây là hướng dẫn thiết kế phổ biến, không phải điều kiện của compiler.

Go Mistakes #7 liên quan đến kiểu trả về. Một constructor thường nên trả concrete type để caller còn dùng được các method cụ thể khi cần:

```go
import "database/sql"

type CustomerStore struct {
    db *sql.DB
}

func NewCustomerStore(db *sql.DB) *CustomerStore {
    return &CustomerStore{db: db}
}
```

Caller muốn thu hẹp quyền sử dụng thì truyền giá trị ấy vào interface nhỏ của mình. Trả interface có chủ đích khi interface chính là API ổn định mà thư viện muốn công bố, không phải chỉ vì function có thể trả interface. Chữ ký trả về interface cũng khóa góc nhìn caller vào đúng method set đó: caller không gọi được method riêng của concrete type nếu không khôi phục kiểu. Hình 2.7 cho thấy một hệ quả nữa khi producer trả về interface do client định nghĩa: producer phải phụ thuộc vào package client, có thể tạo vòng import. `error`, `io.Reader` và một số abstraction chuẩn là những hợp đồng dùng chung đã được thiết kế như vậy. Tương tự, producer có thể định nghĩa interface nếu đó thật sự là protocol chung mà nhiều implementation cần tuân thủ, như các abstraction trong `io` hoặc `encoding`. Quy tắc “consumer định nghĩa” có ngoại lệ rõ ràng; câu hỏi là abstraction có người dùng thật và lý do ổn định hay chưa. [Go Best Practices của Google](https://google.github.io/styleguide/go/best-practices.html#interfaces) cũng khuyến khích interface nhỏ và consumer-owned trong phần lớn trường hợp, đồng thời nêu các ngoại lệ protocol dùng chung.

## Chữ ký method chưa phải toàn bộ hợp đồng

Hai kiểu cùng có `Available(context.Context, string) (int, error)` chưa chắc thay thế được nhau. Caller cần biết thêm: kết quả có phải số không âm không, `error` nghĩa là chưa đọc được hay mã SKU không tồn tại, phép đọc có sửa trạng thái không, và dữ liệu là snapshot hay reservation. Chữ ký cho compiler biết cách gọi; tài liệu hợp đồng cho người gọi biết kết quả có nghĩa gì.

Đây là cách áp dụng hai nguyên tắc trong *Clean Code* Ch.19. **Interface Segregation** hỏi caller có bị buộc phụ thuộc method không dùng không. **Liskov Substitution** hỏi implementation thay thế có giữ được lời hứa hành vi mà caller dựa vào không. Một fake trả số lượng âm hoặc báo `nil` khi database thật báo lỗi không phải fake tương đương, dù nó thỏa cùng interface về mặt cú pháp. Các nguyên tắc còn lại cũng giúp cân nhắc ranh giới: SRP hỏi phần nào đổi vì cùng một actor; OCP hỏi có điểm mở rộng thật nào cần bảo vệ; DIP hỏi policy có bị gắn với chi tiết đổi thường xuyên không. Xem [bài SOLID](/vi/notes/fundamentals/solid/) để học trọn bộ nguyên tắc và giới hạn của chúng. Đừng đổi năm nguyên tắc thành quota “mỗi struct một interface”.

`context.Context` cũng là một phần của hợp đồng khi caller cần chuyển deadline hoặc tín hiệu hủy. Việc nhận `ctx` không tự bảo đảm adapter dừng truy vấn đúng lúc; implementation phải truyền nó xuống API hỗ trợ context và xử lý kết quả hủy. Vòng đời goroutine và hủy tác vụ được giải thích sâu hơn trong [bài context](/vi/notes/go/context/) và [bài về rò rỉ goroutine, deadlock và shutdown](/vi/notes/go/concurrency-leaks-deadlocks-and-shutdown/).

## Interface và dependency injection trả lời hai câu hỏi khác nhau

Interface trả lời: **caller cần hành vi nào?** Dependency injection (DI) trả lời: **ai cung cấp implementation đó cho caller?** Một interface có thể tồn tại mà không dùng DI — code vẫn có thể tự tạo implementation concrete rồi gán vào interface. DI có thể truyền một concrete dependency mà không cần interface nếu không có lợi ích từ abstraction. Hai khái niệm thường phối hợp, nhưng không đồng nghĩa và không bắt buộc đi cùng nhau.

Trong constructor injection, caller tạo các dependency rồi truyền chúng vào service:

```go
type OrderService struct {
    inventory InventoryReader
    fees      PaymentFeeQuoter
}

func NewOrderService(
    inventory InventoryReader,
    fees PaymentFeeQuoter,
) *OrderService {
    return &OrderService{inventory: inventory, fees: fees}
}
```

Constructor trả concrete `*OrderService`. Nó nhận các hành vi mà service dùng và không tự mở database, tạo client mạng hay truy cập biến toàn cục. Hàm khởi tạo làm cho dependency nhìn thấy ngay ở nơi lắp ghép. Không cần framework DI để truyền hai giá trị qua constructor.

Ví dụ giả định caller truyền các dependency hợp lệ và khác `nil`; nó chưa viết phần kiểm tra cấu hình khi khởi động. Ứng dụng thật nên phát hiện adapter thiếu hoặc cấu hình sai trước khi bắt đầu nhận request, thay vì chờ đến lúc service gọi một interface nil.

Dependency Inversion Principle nói về **hướng phụ thuộc trong source code**. Luồng chạy có thể đi từ service sang adapter, nhưng package policy không cần import package PostgreSQL hoặc gRPC:

```text
Phụ thuộc khi biên dịch: adapter ──implements──> interface trong package order
Luồng gọi lúc chạy:      OrderService ─────────> adapter được truyền vào

cmd/main ──tạo concrete adapter và service, rồi nối chúng lại
```

Điểm khởi động biết cả hai phía và đặt chúng cạnh nhau; service không cần biết adapter nào đã được chọn. Nếu mỗi interface đều có một implementation duy nhất và không bảo vệ hợp đồng nào khỏi thay đổi, thêm interface chỉ làm tăng số tên và đường nhảy. DI không sửa được package boundary đã đặt sai.

Chương 3 của *Clean Code* cho thấy quá trình đi đến ranh giới ấy qua nhiều bước. Ở trang 70, thêm `NotePads` có thể đòi sửa cùng một quyết định ở tới năm chỗ; tác giả trước hết chuyển giá và thuế ổn định sang Java `enum`, rồi tách `enum` khỏi module `Statement`. Nhưng `Statement` vẫn phụ thuộc vào `CatalogItem`, nên sách hỏi module nào còn phải biên dịch lại. Martin chấp nhận rằng project nhỏ có thể chịu chi phí đó; với hệ thống lớn, recompilation, redeployment và việc phải nhớ đồ thị phụ thuộc có thể trở thành gánh nặng. Đây là lập luận trong ví dụ Java, không phải mô tả trực tiếp cách Go build package.

Tiếp theo, tác giả tách hành vi thêm mặt hàng khỏi hành vi tổng hợp danh sách bằng record `RentalItem` và module `ItemList`; ông cũng nhận ra `getItems` còn có vẻ vi phạm SRP nhưng chủ động để lại phần sửa đó cho sau. Vì giả định chương trình sẽ tiếp tục lớn, cây thư mục trên trang 74 được dùng như bản đồ cho các phần mới, dù việc chia nhỏ có thể làm người đọc phải điều hướng nhiều hơn. Sau đó `CatalogItem` đổi từ Java `enum` thành interface với các hành vi như lấy giá, thuế, tên và kiểm tra điều kiện giảm giá; các loại cụ thể cung cấp phần triển khai. Để giữ mã nhận diện mặt hàng trong `RentalItem`, ví dụ đổi field từ enum sang `String`, đồng thời mất một phần kiểm tra kiểu tĩnh. Đây là cái giá cụ thể của cách tách trong ví dụ ấy, không phải quy luật rằng mọi abstraction đều phải dùng chuỗi.

Khi chuyển ý tưởng sang Go, hãy giữ model/entity là dữ liệu thuần theo quy ước repo; nếu cần interface, đặt hợp đồng quanh capability mà service tiêu thụ, không đưa business method vào struct dữ liệu. Cách tổ chức package Go cũng cần xét dependency và toolchain thật của Go, thay vì sao chép số module hay chi phí biên dịch của Java. Phần về cách nhóm package nằm trong [bài về cohesion và dependency](/vi/notes/go/packages-cohesion-and-dependencies/).

Ở các trang 78–81, mỗi mặt hàng cụ thể như `SmallRoom`, `Coffee` hay `Cookies` cung cấp giá, thuế và điều kiện giảm giá qua `CatalogItem`. Sơ đồ dependency do IDE tạo cho thấy các lớp policy vẫn nối với nhau như một “rat’s nest”, nhưng các chi tiết giá/thuế/discount đã bị đẩy ra khỏi policy và phụ thuộc vào hợp đồng `CatalogItem`. Martin gọi những implementation cụ thể là các plugin tiềm năng: đổi giá `Cookies` hay thuế `Coffee` không nhất thiết buộc luồng policy phải đổi. Đây là cách đọc sơ đồ và trade-off trong ví dụ Java, không phải cam kết tổng quát rằng một thay đổi Go sẽ không biên dịch lại package nào.

Trang 80 cũng đặt YAGNI dưới dạng câu hỏi về chi phí: điều gì xảy ra nếu ta không cần chỗ cho tăng trưởng? Tác giả chọn đầu tư vì CEO đang theo đuổi các thị trường mới; đây là một giả định kinh doanh cụ thể, không phải lời khuyên xây plugin phòng xa trong mọi ứng dụng. Trang 82 tiếp tục tách phần thưởng: `CookieBonus` thực hiện hợp đồng `Bonus`, còn module đang tên `ItemList` gom và hoàn tất các bonus. Vì vậy tên được đổi thành `RentalReceipt`; `Statement` thành `RentalOrder`. Khi các khái niệm tăng lên, những tên này giữ vai trò nghiệp vụ rõ hơn trong đầu người đọc.

Sơ đồ ở trang 83 vẽ một đường biên giữa policy cấp cao và chi tiết cấp thấp. `RentalOrder` phụ thuộc vào `RentalReceipt`; cả hai dùng hợp đồng `Bonus`, còn `CookieBonus` và các loại mặt hàng phụ thuộc vào các hợp đồng ổn định hơn. Quy tắc kiến trúc mà tác giả rút ra là dependency băng qua đường biên theo một chiều, hướng về phía policy cấp cao. Ông đồng thời đánh dấu `RentalItem` là phần còn quá cụ thể: thay đổi record này có thể kéo nhiều module vào recompilation/redeployment, và ông để việc xử lý nó cho phần sau.

Các listing ở trang 84–90 làm rõ phần việc của từng phía. `RentalOrder` vẫn tính thuế và tổng tiền; `RentalReceipt` duyệt mặt hàng rồi gọi `Bonus` mà không cần biết điều kiện của từng phần thưởng. `SmallRoom` và `LargeRoom` giảm 10% khi thuê đúng năm ngày, còn `Coffee` và `Cookies` tính theo đơn giá. `CookieBonus` chỉ thêm cookies khi đơn có cả phòng lớn lẫn coffee, mỗi loại thuê năm ngày. Nếu quy tắc giảm giá coffee đổi, tác giả đặt nó ở `Coffee`; nếu cần bonus cho phòng nhỏ, có thể thêm implementation `Bonus`. Như vậy, các loại biến thiên được đặt gần implementation tương ứng thay vì biến luồng hóa đơn thành một chuỗi nhánh.

Ranh giới ấy vẫn có một điểm ghép cụ thể. Trang 87 gọi `RentalItem` là coupling còn lại: cả hai component cùng hiểu record này, nên đổi cấu trúc của nó có thể buộc cả hai phải biên dịch và triển khai lại. Tác giả nêu `HashMap` như một khả năng nhưng để dành vì nó vượt quá mục tiêu hiện tại là chừa chỗ cho tăng trưởng. Interface khoanh vùng được một số thay đổi; nó không tự làm dữ liệu dùng chung biến mất. Đây là trade-off trong ví dụ Java, không phải quy tắc về Go package hay lý do đưa business method vào model.

Các trang 91–94 trả lời câu hỏi những implementation cụ thể được lắp ở đâu trong ví dụ: `RentalOrderTest.setUp` tạo `SmallRoom`, `LargeRoom`, `Coffee`, `Cookies` và `CookieBonus`, rồi gắn bonus vào order. Những test tiếp theo kiểm tra receipt và tổng tiền. Chẳng hạn, phòng nhỏ năm ngày có giá 450 sau giảm giá và thuế được làm tròn thành 23; ghép phòng nhỏ với coffee một ngày cho tổng 110 và thuế 5. Trang 94 bổ sung hai case thuê năm ngày: phòng nhỏ cùng coffee và cookies tính phí có tổng 575, thuế được làm tròn thành 23; phòng lớn cùng coffee kích hoạt `CookieBonus` và receipt có một dòng cookies miễn phí. Các con số này thuộc fixture cụ thể, không phải quy tắc chung cho mọi tổ hợp. Đây là test fixture đang lắp các đối tượng để kiểm tra hành vi. Khi chuyển sang Go, production thường lắp dependency ở composition root như `cmd/main`, còn test tự tạo service cùng fake hoặc implementation phù hợp. Không nên suy ra rằng ứng dụng thật phải khởi tạo các implementation trong test hay rằng Java build-cost này áp dụng nguyên xi cho Go.

Trang 94 nói bộ test đã có trước lần refactor và vẫn chạy qua từng bước. Có thay đổi production khiến test cũng phải chỉnh, nhưng việc giữ test và production decoupled giúp giảm những chỉnh sửa ấy; chi tiết về test bảo vệ refactor nằm ở [bài về refactor an toàn](/vi/notes/go/refactoring-behavior-and-change-safety/). Cũng ở trang này, tác giả gọi hai component là independently deployable: chúng có thể thành hai Java JAR và thay đổi một JAR không đòi triển khai lại JAR kia. Ví dụ browser cache với JavaScript minh họa lợi ích tải lại riêng component đã đổi. Lời hứa đó giả định ranh giới và dữ liệu dùng chung ổn định; chính `RentalItem` ở trang 87 cho thấy một thay đổi vào hợp đồng chung vẫn có thể kéo cả hai phía vào việc.

Đoạn kết trang 95 thừa nhận cấu trúc mới có cognitive price: nhiều module và indirection làm người đọc phải lần thêm đường đi. Tác giả cũng dự đoán thêm reference và polymorphic dispatch có thể chậm hơn `switch`, nhưng cho rằng chênh lệch thường quá nhỏ để quan tâm. Đây là nhận định của ông về ví dụ, không phải số đo cho Go hay workload của ta. Nếu latency hoặc throughput là yêu cầu, hãy đo trên workload đại diện; còn lại, cân chi phí đọc với loại thay đổi mà boundary thực sự khoanh vùng.

## Theo dõi một báo giá qua hai capability

Ví dụ dưới đây chỉ tạo **báo giá**, không giữ hàng và không trừ tiền. `InventoryReader` trả snapshot số lượng; `PaymentFeeQuoter` tính phí nhưng không gọi cổng thanh toán để thu tiền. Giả định số tiền là cent của cùng một loại tiền, phí không âm, và tổng không vượt `int64`. Các struct input/output chỉ chứa dữ liệu; validation và phép cộng nằm trong service theo quy ước của repository:

```go
package order

import (
    "context"
    "errors"
    "fmt"
)

var (
    ErrInvalidQuote      = errors.New("invalid quote input")
    ErrInsufficientStock = errors.New("insufficient stock")
    ErrInvalidInventory  = errors.New("inventory returned an invalid quantity")
    ErrInvalidFee        = errors.New("invalid payment fee")
)

const maxInt64 int64 = 1<<63 - 1

type InventoryReader interface {
    // Available returns a nonnegative snapshot; it does not reserve stock.
    Available(context.Context, string) (int, error)
}

type PaymentFeeQuoter interface {
    // FeeCents returns a nonnegative quote and does not charge the customer.
    FeeCents(context.Context, string, int64) (int64, error)
}

type QuoteInput struct {
    SKU           string
    Quantity      int
    PaymentMethod string
    SubtotalCents int64
}

type Quote struct {
    Available  int
    FeeCents   int64
    TotalCents int64
}

type OrderService struct {
    inventory InventoryReader
    fees      PaymentFeeQuoter
}

func NewOrderService(
    inventory InventoryReader,
    fees PaymentFeeQuoter,
) *OrderService {
    return &OrderService{inventory: inventory, fees: fees}
}

func (s *OrderService) Quote(
    ctx context.Context,
    input QuoteInput,
) (Quote, error) {
    if input.SKU == "" || input.Quantity <= 0 ||
        input.PaymentMethod == "" || input.SubtotalCents < 0 {
        return Quote{}, ErrInvalidQuote
    }

    available, err := s.inventory.Available(ctx, input.SKU)
    if err != nil {
        return Quote{}, fmt.Errorf("read inventory: %w", err)
    }
    if available < 0 {
        return Quote{}, ErrInvalidInventory
    }
    if available < input.Quantity {
        return Quote{}, ErrInsufficientStock
    }

    fee, err := s.fees.FeeCents(ctx, input.PaymentMethod, input.SubtotalCents)
    if err != nil {
        return Quote{}, fmt.Errorf("quote payment fee: %w", err)
    }
    if fee < 0 || input.SubtotalCents > maxInt64-fee {
        return Quote{}, ErrInvalidFee
    }

    return Quote{
        Available:  available,
        FeeCents:   fee,
        TotalCents: input.SubtotalCents + fee,
    }, nil
}
```

Ta dùng các implementation giả có cùng method set để thấy chỗ thay đổi. Chúng được khai báo ở package dùng trong đoạn minh họa; implementation thật có thể ở package adapter riêng:

```go
type fixedInventory int

func (n fixedInventory) Available(context.Context, string) (int, error) {
    return int(n), nil
}

type fixedFee int64

func (f fixedFee) FeeCents(context.Context, string, int64) (int64, error) {
    return int64(f), nil
}

func main() {
    service := NewOrderService(fixedInventory(5), fixedFee(80))
    quote, err := service.Quote(context.Background(), QuoteInput{
        SKU: "BOOK-7", Quantity: 2,
        PaymentMethod: "card", SubtotalCents: 2500,
    })
    fmt.Printf("%+v %v\n", quote, err)
    // {Available:5 FeeCents:80 TotalCents:2580} <nil>
}
```

Với đầu vào này, kho báo 5 món, yêu cầu 2 món nên bước kiểm tra tồn kho đi tiếp. Phí 80 cent được cộng vào subtotal 2,500 cent; tổng là 2,580 cent. Hai dependency giả cho kết quả xác định để người đọc tập trung vào luồng của service. Đoạn này chưa phải test đã chạy.

Điểm thay đổi đầu vào từ kho còn `5` xuống còn `1`, giữ nguyên yêu cầu `2`. Service trả `ErrInsufficientStock` ngay sau `Available`; `FeeCents` chưa được gọi và báo giá không được tạo. Vì ví dụ chỉ đọc, tồn kho vẫn là `1`. Caller chỉ thay `fixedInventory(5)` thành một adapter đọc PostgreSQL mà không đổi code bên trong `OrderService`; interface mô tả khả năng đọc cần thiết, còn DI đưa implementation vào.

Snapshot tồn kho không giữ chỗ cho lần đặt hàng sau. Nếu chuyển ví dụ này thành lệnh đặt hàng thật, cần một thao tác reservation có điều kiện và hợp đồng rõ về idempotency, timeout, release, đối soát và kết quả chưa biết. Đọc tồn kho rồi gọi thanh toán không tạo ra transaction chung. Quy trình nhiều service được dành cho các bài saga và workflow trong System Design/Messaging.

## Điểm khởi động sở hữu việc dựng và giải phóng

Trong cấu trúc ports-and-adapters của *gRPC Microservices in Go*, application core điều phối quy tắc, adapter đầu vào chuyển giao thức như gRPC sang lời gọi application, còn adapter đầu ra chuyển capability như lưu dữ liệu sang thao tác database. Hình trong sách cho thấy actor “driver” đi vào core qua port; database hoặc service khác nằm ở phía “driven”. Trong Go, port ở package consumer thường là interface chứa đúng method core cần.

Ví dụ `Order` trong chương giúp tách hai cổng thường bị gọi chung là “interface”. `APIPort` cho biết bên ngoài có thể yêu cầu use case nào; `DBPort` mô tả khả năng lưu trữ mà application cần. Nếu dùng gRPC làm đầu vào, adapter gRPC đổi request thành lời gọi `PlaceOrder`; use case gọi `DBPort`, còn adapter GORM thực hiện thao tác với database:

```text
client → adapter gRPC → APIPort.PlaceOrder → application
application → DBPort.SaveOrder → adapter GORM → database
```

Mũi tên đầu là luồng gọi lúc chạy. Hướng phụ thuộc mã nguồn lại đi từ adapter tới hợp đồng mà core sở hữu hoặc sử dụng; application không cần import gói gRPC hay GORM. Hai hướng này giải thích vì sao thay database có thể chỉ cần thay adapter, nhưng chỉ khi adapter mới giữ đúng hợp đồng hành vi. Sơ đồ mô tả ranh giới, không buộc mỗi ô thành một package riêng. Phần [kiến trúc và ranh giới dữ liệu](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/) đi sâu hơn vào cách đặt hợp đồng và đổi dữ liệu qua boundary.

Chương cũng gợi ý có thể dùng Protobuf message làm business model và lặp lại model qua các lớp để tăng portability. Hãy xem đây là một lựa chọn cần cân nhắc, không phải lợi ích tự động: kiểu do compiler sinh ra gắn với schema và API của Protobuf; nếu application dùng trực tiếp kiểu ấy, thay đổi hợp đồng transport có thể lan vào use case. Khi hai hợp đồng cần tiến hóa độc lập, adapter nên chuyển request message sang kiểu dữ liệu application. Chỉ dùng chung kiểu khi hai phía thật sự có cùng contract và việc cùng thay đổi là chủ đích.

Một cách bố trí minh họa cho các ranh giới ấy:

```text
cmd/orders/main.go                       dựng ứng dụng và khởi động server
internal/order/service.go                policy và use case
internal/order/ports.go                  capability mà service cần
internal/adapter/inventory/postgres.go   đọc tồn kho từ PostgreSQL
internal/adapter/transport/grpc/         chuyển RPC thành lời gọi use case
```

Đây là một cách chia, không phải bộ tên thư mục bắt buộc. Trong Go, mỗi thư mục thường là một package; chỉ tách package khi ranh giới giúp diễn đạt ownership và dependency rõ hơn. Package `order` định nghĩa port theo nhu cầu của service, còn adapter PostgreSQL và gRPC phụ thuộc vào phía core để thực hiện việc của mình. Xem thêm [bài về cohesion và dependency giữa package](/vi/notes/go/packages-cohesion-and-dependencies/).

Ở `cmd/main`, composition root đọc cấu hình, tạo concrete adapter, truyền chúng cho service rồi bắt đầu server. Ví dụ theo dạng lắp ghép:

```go
db, err := sql.Open("mysql", dsn)
if err != nil {
    return fmt.Errorf("open database: %w", err)
}
defer db.Close()

if err := db.PingContext(ctx); err != nil {
    return fmt.Errorf("verify database: %w", err)
}

inventory := postgres.NewInventory(db) // concrete adapter
fees := payment.NewFeeQuoter(client)   // concrete adapter
orders := order.NewOrderService(inventory, fees)
server := grpcapi.NewServer(orders, port)
return server.Run(ctx)
```

Tên package và constructor là minh họa, không phải ứng dụng hoàn chỉnh. `Server.Run(ctx)` ở đây là wrapper của ứng dụng; nó theo dõi context rồi điều phối shutdown, không phải method `Serve` của thư viện gRPC. `sql.DB` là handle lâu dài quản lý pool, không phải một connection dùng một lần; mở một lần khi khởi động rồi chia sẻ cho adapter. Nếu ứng dụng cần xác nhận database sẵn sàng trước khi nhận request, `PingContext` báo lỗi kết nối ngay tại startup. Ở đây `run` sở hữu `db` nên đăng ký `defer db.Close()` ngay sau khi tạo. Đoạn ngắn này bỏ qua error mà `Close` trả về; code production nên quyết định cách ghi nhận hoặc ghép error cleanup nếu chúng ảnh hưởng kết quả shutdown. Nếu khởi tạo server thất bại, database vẫn được đóng khi `run` trả lỗi. Khi nhiều resource được tạo lần lượt, mỗi resource đã tạo cần cleanup nếu bước sau thất bại; khi shutdown, đóng theo thứ tự ngược với thứ tự tạo. Nếu payment client hay adapter khác giữ tài nguyên cần đóng, composition root cũng đăng ký cleanup cho chúng.

Với gRPC, `GracefulStop` ngừng nhận kết nối/RPC mới rồi đợi RPC đang chạy hoàn tất. Lời gọi này có thể chờ vô hạn nếu một RPC không kết thúc, nên chủ sở hữu server thường đặt giới hạn thời gian và gọi `Stop` khi hết hạn; `Stop` đóng listener/connection và hủy RPC còn hoạt động. Sau khi server ngừng phục vụ, `run` mới trả về và đóng DB. Gọi `DB.Close` theo từng request là sai vòng đời: handle này được thiết kế để tồn tại lâu và dùng đồng thời; đóng DB ngăn query mới bắt đầu và đợi query đã chạy xong.

Chương gRPC trong sách gọi `log.Fatalf` khi `Serve` lỗi. Trong ứng dụng có cleanup bằng `defer`, nên để hàm `run` trả error cho caller thay vì gọi fatal ở sâu bên trong. `log.Fatal` kết thúc bằng `os.Exit(1)`, không chạy các defer đang chờ; `main` chỉ log/thoát sau khi `run` đã quay về và cleanup hoàn tất. Điều này làm rõ ai sở hữu lỗi startup, ai sở hữu server và ai đóng tài nguyên.

Chương sách cũng dựng `Order` cùng GORM và dùng method khởi tạo domain object. Đây là ví dụ của tác giả, không phải quy tắc cho repository này. Theo `AGENTS.md`, model/entity/DTO ở đây giữ field/tag/accessor đơn giản; adapter có thể sở hữu kiểu row của GORM và chuyển nó sang dữ liệu application, còn validation và phép chuyển trạng thái nằm ở service/use case. Tách hai mô hình tránh để policy import thư viện lưu trữ.

Ví dụ cũng khai báo `UnitPrice float32`. Hãy đọc đây như kiểu dữ liệu trong đoạn minh họa, không phải khuyến nghị lưu tiền: `float32` là số dấu phẩy động có độ chính xác hữu hạn. Hệ thống tính tiền cần chọn biểu diễn, đơn vị tiền tệ và quy tắc làm tròn một cách tường minh.

### Adapter persistence chuyển đổi giữa row lưu trữ và dữ liệu application

Figure 4.3 mô tả một đơn hàng có nhiều dòng hàng: `orders.id` là khóa được `order_items.order_id` tham chiếu. Adapter GORM có thể giữ các kiểu lưu trữ riêng, chẳng hạn `OrderRow` và `OrderItemRow`; `OrderRow` chứa slice dòng hàng, còn `OrderItemRow` chứa khóa ngoại. Nhúng `gorm.Model` vào row thêm `ID`, `CreatedAt`, `UpdatedAt` và `DeletedAt`. Những field này thuộc cách lưu trữ, không buộc model application phải nhúng GORM.

Chương dựng adapter quanh `*gorm.DB`, mở kết nối MySQL rồi gọi `AutoMigrate`. Đây là đường khởi động tiện cho ví dụ nhỏ: GORM tạo bảng, cột, index và constraint còn thiếu. Nhưng `AutoMigrate` không xóa cột cũ chỉ vì struct không còn field ấy; khi schema cần các bước có thứ tự, backfill hay rollback, hãy dùng chiến lược migration có phiên bản thay vì coi lệnh tự đồng bộ schema là toàn bộ quy trình phát hành.

Adapter `Get` đổi row và các dòng hàng thành dữ liệu application; `Save` đổi theo chiều ngược lại, gọi `Create` rồi chép ID do database sinh về đối tượng. Đây là điểm chuyển đổi hữu ích, nhưng đoạn nguồn cần hai sửa chính nếu dùng như code thực tế:

- `Get` gọi `First(&orderEntity, id)` rồi duyệt `OrderItems` mà không preload quan hệ. GORM không tự nạp mọi has-many relation trong truy vấn này; nếu hợp đồng trả về phải có dòng hàng, truy vấn cần `Preload("OrderItems")` và phải xử lý lỗi trước khi ánh xạ.
- `NewOrder` lưu `CreatedAt` bằng Unix seconds, trong khi adapter nguồn đổi `time.Time` thành `UnixNano()`. Hai đơn vị không khớp. Chọn một đơn vị, ghi rõ trong contract, rồi dùng nhất quán ở cả lúc ghi và đọc.

Tên `Save` trong ví dụ cũng che hành vi thật: implementation gọi `Create`, tức là thêm một đơn mới chứ không cập nhật đơn đã có. GORM có thể lưu các association được cung cấp khi tạo parent, nhưng lệnh create lặp lại vẫn có thể tạo nhiều đơn nếu không có unique key hay idempotency rule phù hợp với use case. Hãy đặt tên và hợp đồng theo hành vi mà caller cần; việc một ORM tự lưu association không quyết định chính sách retry của nghiệp vụ.

### Adapter gRPC đổi request thành lời gọi use case

Adapter đầu vào giữ `APIPort`, nhận method do service gRPC sinh ra rồi nối ba bước: chuyển request Protobuf thành dữ liệu application, gọi `PlaceOrder`, và đổi kết quả thành response Protobuf. Ở ví dụ sách, adapter còn nhúng `UnimplementedOrderServer` để đáp ứng interface server được sinh ra và giữ khả năng tương thích khi service thêm method. Với generator hiện dùng quy ước này, embed bằng value; tên và yêu cầu chính xác cần theo code được sinh từ `.proto` của dự án.

Việc đổi field ở adapter là ánh xạ, không phải chỗ quyết định đơn có hợp lệ hay đổi sang trạng thái nào. Đoạn sách gọi `domain.NewOrder` ngay trong handler để đặt status và thời điểm tạo; theo rule plain-data của repo, handler nên tạo input cho use case, còn default nghiệp vụ và chuyển trạng thái thuộc service. Xem [bài gRPC về contract RPC và server](/vi/notes/network/grpc-go-testing-deployment-and-lifecycle/) để nối adapter này với generated client, status và kiểm tra qua ranh giới mạng.

### Đọc cấu hình trước khi dựng và chạy adapter

Chương lấy `ENV`, `DATA_SOURCE_URL` và `APPLICATION_PORT` từ environment để chọn môi trường, mở database và bind listener. Hãy đọc chúng một lần ở startup thành một cấu trúc cấu hình có kiểu; kiểm tra biến bắt buộc, phân tích port và từ chối giá trị ngoài miền hợp lệ trước khi nhận request. Cấu hình hỏng phải trả lỗi về composition root để nó dọn những resource đã mở. Helper gọi `log.Fatalf` khi thiếu biến hoặc parse lỗi kết thúc cả process bằng `os.Exit`, vì vậy các `defer` cleanup đang chờ sẽ không chạy.

Trong ví dụ Order, điểm khởi động lắp DB adapter vào Application, đưa Application vào gRPC adapter, rồi mở listener. Đó là dependency injection bằng constructor và một composition root viết thủ công; không cần framework DI. GORM dùng `database/sql` làm connection pool bên dưới, nên chủ sở hữu adapter phải lấy và đóng pool khi application dừng; không tạo hay đóng pool theo từng RPC. Phần [vòng đời server và cleanup](/vi/notes/network/grpc-go-testing-deployment-and-lifecycle/) mô tả thời hạn graceful shutdown để resource chỉ đóng sau khi server ngừng nhận request.

## Interface chỉ để mock có đang che hợp đồng chưa rõ?

Hãy hỏi interface ấy đang bảo vệ điều gì. Nếu `OrderService` chỉ cần `Available` và `FeeCents`, hai method đó diễn đạt capability cụ thể; fake giúp kiểm tra service mà không gọi database hay nhà cung cấp phí thật. Khi ấy interface là ranh giới sử dụng thật, còn việc có fake là một lợi ích thêm.

Nếu interface được tạo trước khi có caller, chứa mọi method của một struct, hoặc chỉ đổi tên cùng implementation mà không tạo khả năng thay thế hữu ích, hãy thử gọi concrete type trực tiếp. Nếu caller cần một loại hành vi duy nhất, thu hẹp interface ở package caller. Nếu abstraction là protocol ổn định dùng chung, producer có thể công bố nó. Trong cả hai trường hợp, ghi điều kiện và lỗi mà implementation phải giữ; fake và thật chỉ thay thế được khi giữ cùng hợp đồng hành vi.

**Tự kiểm tra.** Một adapter PostgreSQL là implementation duy nhất của `InventoryReader`. Có cần bỏ interface vì hiện chỉ có một implementation không?

Không nhất thiết. Số implementation hiện tại không quyết định một mình. Nếu `OrderService` cần phụ thuộc vào capability nhỏ để tách policy khỏi database, interface có lý do ngay cả khi chỉ một adapter đang chạy. Nếu không có ranh giới, nhu cầu thay thế, giới hạn quyền gọi hay lợi ích kiểm tra cụ thể, interface chưa đem lại đủ giá trị. Quyết định dựa trên điều caller cần và thay đổi cần cô lập, không dựa trên quota.

## Nguồn đọc và phạm vi áp dụng

- *Learning Test-Driven Development*, Ch.9, PDF tr.137–146 (R-learning-tdd-0137 kiểm toán tr.137–144; R-learning-tdd-0145 còn phụ trách tr.145–146): ví dụ tỷ giá, bảng tra, quá trình test buộc code tổng quát hơn, các khác biệt lookup Go/JavaScript/Python và phần tổng kết. Bài dùng tiến trình ấy để giải thích cách tìm abstraction từ nhu cầu; phần tổng quát về quy trình viết test nằm ở các bài testing.
- *Clean Code*, 2nd ed., Ch.19, PDF tr.381–404: SRP theo actor, OCP qua tách calculation/presentation và dependency direction, LSP với subtype/service contract, ISP với caller dùng từng nhóm method, DIP với source dependency, factory và concrete composition point. Các nguyên tắc được dùng như lăng kính cho ranh giới Go; phần giải thích SOLID đầy đủ nằm ở [bài SOLID](/vi/notes/fundamentals/solid/).
- *Clean Code*, 2nd ed., Ch.3, PDF tr.70–95: tiến trình từ dữ liệu Java `enum` và chi phí dependency/recompilation tới `RentalItem`/`ItemList`, implementation `CatalogItem`/`Bonus`, tên `RentalReceipt`/`RentalOrder` và đường biên kiến trúc. Tr.86–90 trình bày cụ thể mức giảm giá phòng năm ngày và điều kiện `CookieBonus`; tr.87 giữ `RentalItem` là coupling point và để phương án `HashMap` lại sau. Tr.91–94 cho thấy test wiring, các assertion receipt/thuế và bộ test có trước refactor; tr.94–95 bàn về triển khai component độc lập, chi phí nhận thức và performance trade-off. Đây là trade-off trong code Java, không phải quy tắc build Go hay yêu cầu đặt business method lên model Go; xem nguồn như lăng kính để thiết kế interface phía consumer.
- *100 Go Mistakes*, Ch.2 #5–#7, PDF tr.38–49: ba lý do dùng interface (#5), vì sao consumer thường đặt contract (#6), và vì sao constructor thường trả concrete type (#7). Cũng ghi nhận interface chuẩn và protocol dùng chung là ngoại lệ có chủ đích; không biến hướng dẫn thành cấm đoán tuyệt đối.
- [Go language specification: Packages](https://go.dev/ref/spec#Packages): package import cycle là không hợp lệ; implicit interface satisfaction giúp implementation không phải import package chỉ để khai báo rằng nó thỏa interface.
- [Go language specification: Index expressions](https://go.dev/ref/spec#Index_expressions): map lookup cho zero value nếu khóa vắng mặt; dạng hai kết quả bổ sung boolean cho biết khóa có tồn tại.
- [Organizing a Go module](https://go.dev/doc/modules/layout): cấu trúc `cmd` và `internal` là hướng dẫn bố trí phổ biến, không phải mẫu thư mục bắt buộc cho mọi dự án.
- [Alistair Cockburn, Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/): bài gốc mô tả ứng dụng được điều khiển qua nhiều adapter và được cô lập khỏi UI/database.
- [Protobuf Go Generated Code Guide](https://protobuf.dev/reference/go/go-generated/): kiểu Go được compiler sinh từ `.proto` là API của Protobuf, gồm các message implement `proto.Message`; đây là căn cứ để phân biệt kiểu transport với kiểu application.
- [Go language specification: numeric types and conversions](https://go.dev/ref/spec#Numeric_types): `float32` là kiểu IEEE 754 32-bit và phép chuyển đổi làm tròn theo độ chính xác đích.
- [GORM models](https://gorm.io/docs/models.html), [associations](https://gorm.io/docs/associations.html), [preloading](https://gorm.io/docs/preload.html), [migration](https://gorm.io/docs/migration.html) và [database connections](https://gorm.io/docs/connecting_to_the_database.html): đối chiếu convention model, lưu association, nạp quan hệ, giới hạn `AutoMigrate` và connection pool.
- [gRPC-Go generated code](https://grpc.io/docs/languages/go/generated-code/) và [generator guidance for forward-compatible servers](https://github.com/grpc/grpc-go/blob/master/cmd/protoc-gen-go-grpc/README.md): đối chiếu interface đăng ký server và việc embed `Unimplemented<Service>Server` theo generated code.
- [Twelve-Factor App: Config](https://12factor.net/config): cấu hình môi trường nằm ngoài code và được cấp cho process khi chạy.
- *gRPC Microservices in Go*, Ch.4, PDF tr.64–81: hình ports/adapters, project layout, application core, port/adapter database và gRPC, wiring ở entry point, cấu hình và lời gọi endpoint. Bài chỉ dùng phần kiến trúc/lắp dependency; thiết kế giao thức và gọi RPC được dành cho bài gRPC trong lộ trình.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) và [Google Go Best Practices: interface ownership](https://google.github.io/styleguide/go/best-practices.html#interfaces): hướng dẫn vị trí và kích thước interface; đây là khuyến nghị thiết kế, không phải luật ngôn ngữ.
- [gRPC graceful shutdown](https://grpc.io/docs/guides/server-graceful-stop/), [API gRPC-Go: `GracefulStop`](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop), [package `database/sql`: `DB.Close`](https://pkg.go.dev/database/sql#DB.Close) và [package `log`: `Fatal`](https://pkg.go.dev/log#Fatal): hành vi shutdown, tuổi thọ handle và đường thoát của logging được đối chiếu ngày 28/11/2026.

Các ví dụ về service, adapter và kết quả báo giá là minh họa suy luận, chưa được chạy. Bài không khẳng định một snapshot kho là reservation hay hai service ngoài process có thể commit nguyên tử cùng nhau.

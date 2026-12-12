---
title: "Adapter, facade và hợp đồng bên ngoài"
category: "Go"
tags: ["golang", "adapter", "facade", "boundaries", "integration", "clean-architecture"]
description: "Phân biệt Adapter, Facade và Decorator; thiết kế hợp đồng Go theo nhu cầu ứng dụng, giữ đúng ngữ nghĩa khi tích hợp nhà cung cấp và cô lập thay đổi bên ngoài."
updated: 2026-11-26
translationKey: "go/adapter-facade-and-external-contracts"
---

Một dịch vụ thanh toán muốn có thể đổi nhà cung cấp mà không sửa luồng tạo đơn. Hai nhà cung cấp có thể dùng tên field, mã trạng thái và quy trình khác nhau. Nếu ta chỉ đổi tên field cho giống nhau nhưng gộp “đã giữ tiền” với “đã thu tiền” thành một trạng thái, code trông có vẻ thống nhất nhưng hành vi đã sai.

**Adapter** chuyển một hợp đồng sang hợp đồng khác để hai phần vốn không tương thích có thể làm việc cùng nhau. **Facade** gom một hệ thống nhiều bước thành một giao diện dễ dùng hơn. Cả hai có thể bọc một hoặc nhiều đối tượng; mục đích mới là thứ phân biệt chúng. Trong Go, hợp đồng phía ứng dụng nên nói bằng khái niệm ứng dụng cần, còn struct nhận dữ liệu vẫn chỉ chứa dữ liệu; adapter/service mới chịu trách nhiệm chuyển đổi và thực thi.

Các đoạn Go dưới đây là ví dụ thiết kế để phân tích, chưa được chạy. Nếu cần ôn nền, đọc [hàm](/vi/notes/go/functions/), [lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/).

## Khi hai interface không khớp nhau

Giả sử ứng dụng đã viết theo một hợp đồng thanh toán nhưng cần tích hợp thêm nhà cung cấp mới. API hiện có thể dùng kiểu request khác, trả mã kết quả riêng, hoặc yêu cầu nhiều lời gọi. Ta không muốn usecase phải biết mọi tên hàm của từng nhà cung cấp; cũng không thể sửa thư viện bên ngoài theo ý mình.

Adapter đứng giữa hai bên. Phía ứng dụng gọi bằng hợp đồng mà nó hiểu; Adapter chuyển request sang cách gọi của provider, nhận response rồi chuyển kết quả về ngôn ngữ ứng dụng. Nhờ đó, caller phụ thuộc vào target interface mà ứng dụng mong muốn, còn adapter phụ thuộc vào adaptee cụ thể.

Đây không phải là cố làm hai hệ thống vốn khác nhau trở nên giống hệt nhau. Ta chỉ tạo một ranh giới ổn định cho phần ngữ nghĩa thật sự dùng chung, đồng thời giữ lại những khác biệt mà ứng dụng cần biết.

Chương mở đầu bằng một **bộ chuyển đổi điện**: ổ cắm ở Anh và phích cắm của laptop Mỹ không khớp nhau, nên bộ chuyển đổi tạo ra đầu nối mà laptop cần. Trong hệ thống phần mềm, ý tưởng tương tự là giữ nguyên client và thư viện/vendor, rồi đặt một lớp dịch ở giữa. Adapter vật lý đôi khi còn phải xử lý đặc tính điện; tương tự, Adapter phần mềm có thể phải đổi đơn vị, trạng thái hoặc chuỗi lời gọi chứ không chỉ đổi tên phương thức.

## Ví dụ của sách: biến Turkey thành Duck

Ví dụ gốc dùng hai hợp đồng không tương thích. `Duck` có `quack()` và `fly()`; `Turkey` có `gobble()` và `fly()`. Mallard phát ra tiếng quack và bay một quãng dài. WildTurkey phát ra tiếng gobble, còn mỗi lần gọi `fly()` chỉ bay một quãng ngắn.

`TurkeyAdapter` giữ một `Turkey` bằng composition nhưng công khai interface `Duck`. Nó chuyển `quack()` thành `gobble()`. Khi client gọi `fly()`, adapter gọi `turkey.fly()` năm lần để mô phỏng quãng bay dài mà phía `Duck` mong đợi. Đây là quyết định của ví dụ minh họa, không phải một bảo đảm rằng năm lần bay ngắn luôn tương đương một lần bay dài.

| Vai trò trong pattern | Đối tượng trong ví dụ |
| --- | --- |
| Client | Hàm kiểm tra nhận một `Duck` |
| Target | Interface `Duck` mà client đã biết |
| Adapter | `TurkeyAdapter`, triển khai `Duck` |
| Adaptee | `WildTurkey`, cung cấp interface `Turkey` |

Điểm đáng chú ý là test gọi cùng một hàm với MallardDuck và với TurkeyAdapter. Hàm kiểm tra chỉ gọi `quack()` rồi `fly()`; nó không cần nhánh riêng để nhận biết Turkey. Khi chạy trực tiếp, Turkey gobble và bay ngắn một lần; khi đi qua adapter, nó vẫn gobble nhưng bay ngắn năm lần. Như vậy, test minh họa client được tách khỏi class cụ thể, đồng thời để lộ một giới hạn quan trọng: tương thích về tên method chưa chắc là tương thích về hành vi.

Trong Go, ta thường biểu diễn cùng ý tưởng bằng interface và composition; đây là bản chuyển thể của ví dụ Java trong sách:

~~~go
type Duck interface {
    Quack()
    Fly()
}

type Turkey interface {
    Gobble()
    Fly()
}

type TurkeyAdapter struct {
    turkey Turkey
}

func (a TurkeyAdapter) Quack() {
    a.turkey.Gobble()
}

func (a TurkeyAdapter) Fly() {
    for i := 0; i < 5; i++ {
        a.turkey.Fly()
    }
}
~~~

Trong code thật, số lần gọi phải xuất phát từ hợp đồng và hành vi có thể kiểm chứng của hệ thống, không nên được chọn chỉ vì ví dụ sách dùng con số năm. Nếu một thao tác có tác dụng phụ, gọi nó nhiều lần còn có thể sai nghiêm trọng hơn việc chỉ tạo ra quãng bay khác.

## Theo một lần gọi xuyên qua Adapter

Có thể theo dõi một request qua bốn bước:

1. Usecase tạo request theo hợp đồng của ứng dụng: ID thao tác, số tiền theo đơn vị nhỏ nhất và loại tiền.
2. Adapter chuyển các giá trị đó sang request mà SDK của nhà cung cấp yêu cầu.
3. Nhà cung cấp trả response bằng mã trạng thái, ID và lỗi riêng của họ.
4. Adapter ánh xạ kết quả sang trạng thái và lỗi ứng dụng; caller không phải đọc trực tiếp mã của SDK.

Client không gọi phương thức trên adaptee. Adapter nhận lời gọi qua target interface, thực hiện một hoặc nhiều lời gọi trên adaptee rồi trả kết quả về client. Adapter có thể giữ nhiều adaptee nếu phải kết hợp chúng để đáp ứng target; số lượng đối tượng được bọc không quyết định pattern.

Định nghĩa chính thức của chương có thể nói gọn như sau: **Adapter chuyển interface của một class thành interface mà client mong đợi, để các class vốn không tương thích vẫn cộng tác được.** Trong sơ đồ runtime, client chỉ phụ thuộc vào `Target`; Adapter triển khai `Target`, giữ Adaptee và đổi `request()` thành một hoặc nhiều lời gọi cụ thể như `specificRequest()`. Vì client phụ thuộc vào hợp đồng thay vì implementation, ta còn có thể đưa vào một implementation `Target` khác sau khi client đã được viết.

## Định nghĩa hợp đồng gần phía ứng dụng

Hợp đồng nên diễn đạt việc ứng dụng cần làm, không sao chép API của vendor vào trong usecase. Dưới đây là dữ liệu thuần và một interface nhỏ do consumer cần dùng:

~~~go
type CreatePaymentRequest struct {
    OperationID string
    AmountMinor int64
    Currency    string
}

type PaymentState string

const (
    PaymentPending    PaymentState = "pending"
    PaymentAuthorized PaymentState = "authorized"
    PaymentCaptured   PaymentState = "captured"
    PaymentDeclined   PaymentState = "declined"
)

type PaymentOutcome struct {
    ProviderReference string
    State             PaymentState
}

type PaymentGateway interface {
    Create(context.Context, CreatePaymentRequest) (PaymentOutcome, error)
}
~~~

Request và outcome chỉ chứa dữ liệu; chúng không có method để tạo giao dịch hay quyết định chính sách. Usecase sở hữu quy tắc như khi nào được giao hàng; adapter chỉ chuyển hợp đồng và giữ đúng ý nghĩa của kết quả. Interface nhỏ giúp consumer nêu đúng điều nó cần. Nếu consumer chỉ cần tạo payment, đừng buộc nó biết mọi API quản trị của SDK.

Trong Go, concrete type thỏa interface ngầm. Package usecase thường có thể định nghĩa interface cục bộ vì chính nó biết cần gọi hành vi nào. Hướng dẫn review của Go cũng khuyến khích tránh tạo interface quá sớm chỉ để sao chép concrete type. Đó là hướng dẫn thiết kế, không phải luật của trình biên dịch; một abstraction dùng chung được chủ ý vẫn có thể nằm ở package cung cấp nó.

## Ánh xạ trạng thái, không chỉ đổi tên field

Ta đặt hai provider giả định để nhìn rõ khác biệt. Provider North trả mã AUTH_OK khi đã giữ quyền thu tiền nhưng chưa capture. Provider South trả PAYMENT_DONE khi tiền đã capture. Nếu Adapter đổi cả hai mã thành Succeeded, usecase có thể giao hàng quá sớm khi đang dùng North.

| Phản hồi từ provider | Ý nghĩa trong ví dụ | Trạng thái ứng dụng | Hệ quả cho usecase |
| --- | --- | --- | --- |
| North: AUTH_OK | Đã được cấp quyền; tiền chưa capture | Authorized | Chưa xem như đã thu tiền |
| North: CAPTURED | Tiền đã capture | Captured | Có thể áp dụng bước sau nếu chính sách cho phép |
| South: PAYMENT_DONE | Tiền đã capture | Captured | Cùng ý nghĩa với Captured của North |
| South: REVIEW | Đang chờ xử lý thêm | Pending | Theo dõi trạng thái; chưa báo thất bại cuối cùng |
| Cả hai: từ chối nghiệp vụ | Provider không chấp nhận giao dịch | Declined hoặc lỗi miền theo hợp đồng | Không retry mù như lỗi mạng |

Tên mã, field và trạng thái trong bảng là ví dụ giả định, không mô tả API của nhà cung cấp thật. Điều cần giữ là sự khác nhau giữa authorize, capture, pending và decline. Nếu provider không có thao tác capture tương đương, adapter không thể tự bịa ra cùng bảo đảm; ứng dụng cần hợp đồng nhỏ hơn, workflow khác hoặc từ chối provider đó cho use case này.

## Chuyển đổi request và kết quả ở lớp Adapter

Một Adapter cụ thể có thể dịch hợp đồng ứng dụng sang API của North, rồi đổi mã phản hồi về trạng thái chuẩn. Các kiểu NorthRequest, NorthResponse và NorthClient dưới đây đại diện cho SDK của vendor; chúng không thuộc model của ứng dụng.

~~~go
type NorthAdapter struct {
    client *NorthClient
}

func (a NorthAdapter) Create(
    ctx context.Context,
    request CreatePaymentRequest,
) (PaymentOutcome, error) {
    response, err := a.client.Submit(ctx, NorthRequest{
        MerchantRequestID: request.OperationID,
        AmountInCents:     request.AmountMinor,
        CurrencyCode:      request.Currency,
    })
    if err != nil {
        return PaymentOutcome{}, translateNorthError(err)
    }

    switch response.Code {
    case "AUTH_OK":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentAuthorized,
        }, nil
    case "CAPTURED":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentCaptured,
        }, nil
    case "DECLINED":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentDeclined,
        }, nil
    default:
        return PaymentOutcome{}, fmt.Errorf(
            "north returned an unsupported payment code %q", response.Code,
        )
    }
}
~~~

Adapter không chỉ đổi AmountMinor thành AmountInCents. Nó còn xác định mã nào là kết quả nghiệp vụ, mã nào là trạng thái chờ, và điều gì chưa đủ thông tin để kết luận. Trạng thái lạ không nên biến thành thành công mặc định; báo lỗi rõ giúp ta phát hiện phiên bản API mới hoặc hợp đồng chưa được xử lý.

## Dịch lỗi mà vẫn giữ điều caller cần biết

Không phải mọi phản hồi xấu đều cùng loại. Bị từ chối vì hạn mức là kết quả nghiệp vụ; timeout sau khi gửi request có thể để lại trạng thái chưa biết; credential sai thường cần sửa cấu hình; quá tải tạm thời có thể thử lại theo chính sách.

Adapter nên ánh xạ các khác biệt cần cho caller thành một hợp đồng lỗi của ứng dụng, đồng thời giữ nguyên thông tin chẩn đoán nội bộ như mã provider, request ID và nguyên nhân. Không nên trả nguyên văn lỗi SDK ra API công khai nếu nó chứa chi tiết nội bộ; cũng không nên xóa nguyên nhân khiến vận hành không thể tìm giao dịch.

Nếu request timeout, ta chưa thể suy ra provider không tạo giao dịch. Hãy tra cứu theo OperationID hoặc gửi lại cùng identity nếu hợp đồng provider đảm bảo deduplication. Đừng tạo ID mới cho mỗi lần thử: khi đó hệ thống có thể biến một ý định thanh toán thành nhiều giao dịch.

## Adapter object và class adapter

**Object adapter** giữ adaptee bằng composition và chuyển tiếp các lời gọi. Nó có thể bọc một implementation hoặc một subclass cụ thể, đồng thời dễ phối hợp nhiều thành phần. Đây là dạng được chương sách dùng cho TurkeyAdapter và EnumerationIterator.

**Class adapter** dùng kế thừa để trở thành cả target lẫn adaptee; kiểu trong sách phải kế thừa hai lớp nên cần multiple inheritance, điều Java không hỗ trợ. Nếu áp dụng ý tưởng này sang Go, embedding cũng không tạo subtype và Go không có class inheritance. Ta thường dùng composition, viết rõ phương thức cần chuyển đổi rồi để compiler xác nhận interface được thỏa.

 
| Khía cạnh | Object adapter | Class adapter |
| --- | --- | --- |
| Cách ghép | Adapter giữ một object Adaptee rồi ủy quyền | Adapter kế thừa Target và Adaptee |
| Độ linh hoạt | Có thể bọc object bất kỳ thỏa kiểu Adaptee, kể cả instance của subclass | Gắn với lớp Adaptee được kế thừa; không thay object adaptee tùy ý lúc chạy |
| Thay đổi hành vi | Thêm mapping quanh object được bọc | Có thể override hành vi kế thừa trong class Adapter |
| Chi phí cấu trúc | Cần reference và lời gọi chuyển tiếp | Không cần object Adaptee riêng, nhưng cần multiple inheritance |

Đây là hai cách hiện thực cùng ý tưởng, không phải hai pattern khác nhau. Object adapter linh hoạt hơn khi muốn thay implementation hoặc ghép nhiều dependency; class adapter có thể truy cập trực tiếp hành vi được kế thừa và ghi đè nó, nhưng bị ràng buộc vào cây kế thừa và không thể bọc tùy ý một object subclass tại runtime. Nếu subclass có hành vi mới mà client cần, phải thiết kế adapter phù hợp với hành vi đó; kế thừa không tự tạo ra phép ánh xạ cần thiết.

Phần hỏi đáp ở trang 282 còn nhắc đến chi phí theo độ rộng của `Target`: interface càng nhiều thao tác thì càng nhiều mapping phải viết và giữ đúng. Hãy so sánh công đó với việc sửa client. Nếu chỉ có một client nhỏ, đổi nó đôi khi đơn giản hơn; nếu nhiều client cần cùng khả năng tương thích, một Adapter gom phần thay đổi tại một chỗ có thể dễ bảo trì hơn. Đây là quyết định theo số lượng caller và phạm vi thay đổi, không phải luật rằng mọi khác biệt đều cần Adapter.

## Một adapter có thể hỗ trợ hai hướng

Nếu một phần hệ thống mới dùng interface mới, còn client cũ vẫn cần interface cũ, **two-way adapter** có thể triển khai cả hai hợp đồng và chuyển lời gọi theo hướng tương ứng. Điều này có ích trong giai đoạn chuyển đổi nếu hai phía thực sự cần giao tiếp hai chiều.

Nó không phải lựa chọn mặc định. Hai interface có thể tiến hóa khác nhau; triển khai cả hai dễ tạo trạng thái mơ hồ về hợp đồng nào có thẩm quyền. Nếu có thể, giữ một target trong ứng dụng và đặt adapter tại ranh giới; chỉ dùng hai chiều khi có caller cụ thể cần cả hai.

## Enumeration và Iterator: chuyển hợp đồng mà client đang dùng

Chương dùng một ví dụ có thật trong Java. Các collection đời đầu như `Vector`, `Stack` và `Hashtable` cung cấp `elements()` để trả về `Enumeration`; client duyệt phần tử mà không cần biết cách collection lưu chúng. Các collection mới hơn dùng `Iterator`, vẫn duyệt từng phần tử nhưng có thêm thao tác xóa phần tử hiện tại.

| Ý định | `Enumeration` (adaptee) | `Iterator` (target) |
| --- | --- | --- |
| Còn phần tử để đọc? | `hasMoreElements()` | `hasNext()` |
| Lấy phần tử kế tiếp | `nextElement()` | `next()` |
| Xóa phần tử hiện tại | Không có | `remove()` |

`EnumerationIterator` bọc một `Enumeration` và công khai `Iterator`. Hai lời gọi đọc được ủy quyền khá trực tiếp: `hasNext()` gọi `hasMoreElements()`, còn `next()` gọi `nextElement()`. Ví dụ giúp client mới dùng hợp đồng `Iterator` với một nguồn chỉ cung cấp `Enumeration`, mà không cần sửa class collection cũ.

Trong Go, thư viện chuẩn không định nghĩa đúng cặp interface Java này. Có thể dùng đoạn dưới như một **bản chuyển thể để học cách ánh xạ**, không phải interface iterator chuẩn của Go. Phần `(T, error)` thể hiện việc lấy phần tử có thể thất bại; thao tác xóa trả về lỗi rõ ràng vì nguồn không có khả năng ấy.

~~~go
import "errors"

var ErrUnsupportedOperation = errors.New("remove is not supported")

type Enumeration[T any] interface {
    HasMoreElements() bool
    NextElement() (T, error)
}

type Iterator[T any] interface {
    HasNext() bool
    Next() (T, error)
    Remove() error
}

type EnumerationIterator[T any] struct {
    source Enumeration[T]
}

func (a EnumerationIterator[T]) HasNext() bool {
    return a.source.HasMoreElements()
}

func (a EnumerationIterator[T]) Next() (T, error) {
    return a.source.NextElement()
}

func (EnumerationIterator[T]) Remove() error {
    return ErrUnsupportedOperation
}
~~~

## Khi target có method mà adaptee không hỗ trợ

Ví dụ Enumeration của Java có hasMoreElements và nextElement, còn Iterator có hasNext, next và remove. Hai method đầu ánh xạ khá trực tiếp. Enumeration không có cách xóa phần tử, nên EnumerationIterator của sách ném UnsupportedOperationException khi caller gọi remove.

Đây là adapter không hoàn hảo nhưng trung thực: caller vẫn biết thao tác ấy không được hỗ trợ. Java implementation giữ `Enumeration` trong một field, constructor nhận nguồn đó; `hasNext()` và `next()` ủy quyền như bảng trên, còn `remove()` ném `UnsupportedOperationException`. Cách khác là thiết kế target nhỏ hơn nếu consumer không cần remove. Điều không nên làm là trả success giả hoặc âm thầm bỏ qua thao tác xóa.

Bài tập ngược chiều đưa ra một `ArrayList` có `Iterator`, trong khi client cần `Enumeration`. Lời giải của sách giữ `Iterator` trong `IteratorEnumeration`, rồi ủy quyền `hasMoreElements()` cho `hasNext()` và `nextElement()` cho `next()`. Trong Java, lớp lưu `Iterator<?>` và triển khai `Enumeration<Object>`; nó chuyển tiếp phần tử mà không đổi dữ liệu. Sau đây là bản chuyển thể Go của đúng ánh xạ đó; nó tiếp tục dùng các interface minh họa ở trên:

~~~go
type IteratorEnumeration[T any] struct {
    source Iterator[T]
}

func (a IteratorEnumeration[T]) HasMoreElements() bool {
    return a.source.HasNext()
}

func (a IteratorEnumeration[T]) NextElement() (T, error) {
    return a.source.Next()
}
~~~

Target `Enumeration` không bộc lộ thao tác xóa, nên Adapter không chuyển tiếp `Remove()`. Bài Duck/Turkey cũng có hai hướng. TurkeyAdapter biến gobble thành quack, rồi gọi turkey.fly nhiều lần để giả lập quãng bay dài. Lời giải Java của `DuckAdapter` giữ một `Duck` và bộ sinh số ngẫu nhiên; `gobble()` gọi `duck.quack()`, còn `fly()` chỉ gọi `duck.fly()` khi `rand.nextInt(5) == 0`. Vì vậy vịt bay trung bình một trong năm lần; đây là luật chơi của bài tập chứ không phải bảo đảm thực tế. Nó nhắc ta rằng đổi tên method không đồng nghĩa với dịch đúng khả năng hay tần suất của đối tượng.

## Adapter, Facade và Decorator khác nhau ở mục đích

| Pattern | Câu hỏi cần trả lời | Điều nó thay đổi |
| --- | --- | --- |
| Adapter | Client cần target nào, nhưng adaptee đang có interface gì? | Chuyển interface và ánh xạ request/response |
| Facade | Client phải phối hợp quá nhiều phần của subsystem? | Tạo giao diện cấp cao, gọn hơn cho một phần hoặc toàn subsystem |
| Decorator | Ta muốn thêm trách nhiệm nhưng giữ interface của object? | Thêm hành vi quanh object mà không đổi hợp đồng caller dùng |

Adapter và Facade đều có thể bọc nhiều object; con số không phân biệt chúng. Facade không nhất thiết chuyển một interface sang interface khác mà client đã đòi hỏi. Decorator có thể nằm thành chuỗi; mỗi decorator giữ interface nhưng bổ sung trách nhiệm. Nếu wrapper đổi cách hiểu lời gọi, đó không còn đơn thuần là Decorator.

Cuộc đối thoại trong sách nhấn vào câu hỏi **caller đang cần kiểu thay đổi nào?** Adapter đưa một class có interface khác vào hợp đồng mà client đang dùng, nên client có thể sử dụng thư viện mới mà không phải sửa theo API của nó. Decorator giữ interface để caller tiếp tục gọi như cũ, nhưng thêm trách nhiệm hoặc hành vi. Bọc ngoài nhìn có thể giống nhau; ý định quyết định pattern. Decorator trên interface lớn có thể phải ủy quyền rất nhiều method và nhiều lớp bọc làm đường gọi khó theo dõi; Adapter cũng tốn công khi `Target` quá rộng, vì mỗi method cần được dịch trung thực.

## Facade gom quy trình subsystem thành một mặt gọi

Một phòng chiếu phim tại nhà có popcorn popper, đèn, màn chiếu, projector, amplifier, tuner và streaming player. Để xem phim, client phải bật popcorn, bắt đầu nổ, dim đèn, hạ màn, bật projector và chọn widescreen, cấu hình amplifier, bật player rồi mới play. Kết thúc phim phải tắt và dừng các thành phần theo trình tự khác.

Trong sơ đồ, nhiều class có những method riêng và các kết nối chéo khiến caller phải nhớ cả thứ tự lẫn interface của từng thiết bị. Bài tập còn hỏi các thao tác phụ: tắt hệ thống sau phim có phải gọi lại các bước theo thứ tự ngược không, nghe radio có đơn giản hơn không, và đổi hệ thống thì procedure có đổi không. Những câu hỏi đó cho thấy client đang gánh cả một workflow dễ đổi.

**HomeTheaterFacade** giữ references tới các thành phần và cung cấp các method cấp cao như `watchMovie()`, `endMovie()`, `listenToRadio()` và `endRadio()`. Theo định nghĩa chính thức của sách, Facade cung cấp một interface thống nhất trên tập interface của subsystem; interface cấp cao hơn này làm subsystem dễ sử dụng và giảm coupling giữa client với các thành phần bên dưới. Constructor nhận các collaborator của subsystem rồi gán chúng vào các field tương ứng; nó không tự tạo ra thiết bị bên trong. Ví dụ `watchMovie()` gom 13 lời gọi sau thành một thao tác:

| Thứ tự | Lời gọi subsystem | Mục đích |
| ---: | --- | --- |
| 1 | `popper.on()` | Bật máy làm bắp |
| 2 | `popper.pop()` | Bắt đầu nổ bắp |
| 3 | `lights.dim(10)` | Hạ đèn xuống 10% |
| 4 | `screen.down()` | Hạ màn chiếu |
| 5 | `projector.on()` | Bật máy chiếu |
| 6 | `projector.setInput(player)` | Chọn đầu phát làm nguồn vào |
| 7 | `projector.wideScreenMode()` | Chọn chế độ màn rộng |
| 8 | `amp.on()` | Bật ampli |
| 9 | `amp.setStreamingPlayer(player)` | Nối ampli với đầu phát |
| 10 | `amp.setSurroundSound()` | Chọn âm thanh vòm |
| 11 | `amp.setVolume(5)` | Đặt âm lượng ở mức 5 |
| 12 | `player.on()` | Bật đầu phát |
| 13 | `player.play(movie)` | Phát phim |

Client gọi một method của Facade thay vì tự gọi cả 13 method trên nhiều subsystem. Có một chi tiết đáng giữ khi đối chiếu mã: phần checklist có `projector.setInput(player)`, nhưng method `watchMovie()` được viết ở trang sau không có lời gọi đó; code mẫu chỉ bật projector rồi chọn widescreen. Vì vậy, checklist diễn tả quy trình bằng tay, còn implementation in ra không khớp từng dòng với đủ 13 bước.

Method `endMovie()` trong ví dụ tắt hệ thống bằng trình tự riêng: tắt popper, bật lại đèn, nâng màn, tắt projector, tắt amplifier, dừng player rồi tắt player. Nó không chỉ đảo ngược mọi bước khởi động — chẳng hạn tuner không tham gia quy trình xem phim. Test drive tạo các component, truyền chúng vào constructor của Facade, rồi gọi `watchMovie("Raiders of the Lost Ark")` và `endMovie()`. Output xác nhận Facade ủy quyền các việc bật/nổ bắp, chỉnh sáng, hạ màn, bật máy chiếu/âm thanh và phát phim; sau đó chạy chuỗi shutdown. Bản in cho thấy projector dùng tỉ lệ widescreen 16x9, amplifier cấu hình âm thanh vòm với 5 loa và 1 subwoofer, rồi phát “Raiders of the Lost Ark”. Facade kết hợp dependency có sẵn; test drive khởi tạo chúng bên ngoài rồi truyền vào Facade.

Các object mức thấp vẫn có thể được gọi trực tiếp khi caller cần tính năng nâng cao; Facade tạo một lối dùng đơn giản, không làm các thành phần bên dưới biến mất. Nó cũng có thể thêm chút logic hữu ích — ví dụ bảo đảm bật popper trước khi bắt đầu nổ bắp — thay vì chỉ chuyển nguyên lời gọi. Một subsystem có thể có nhiều Facade cho các nhu cầu khác nhau. Lợi ích sâu hơn sự tiện lợi là client phụ thuộc vào giao diện ổn định của Facade, nên thay đổi nhà sản xuất hoặc implementation bên dưới thường không buộc client phải đổi theo.

Facade có thể giữ một chút hiểu biết về trình tự cần thiết, như phải bật popcorn maker trước khi bắt đầu nổ. Nhưng theo quy ước hệ thống này, chính sách nghiệp vụ vẫn nằm trong usecase/service; facade không nên biến thành nơi chứa mọi quyết định đơn hàng, refund hay retry. Có thể có nhiều facade cho cùng subsystem nếu các caller cần những góc nhìn khác nhau. Sơ đồ chương còn cho thấy nếu subsystem quá phức tạp và các class liên kết chéo nhiều, ta có thể xếp các Facade thành các lớp để gom những nhóm quan hệ; mỗi lớp mới cũng có chi phí nên chỉ thêm khi nó làm ranh giới dễ hiểu hơn.

## Facade không được che khuất failure guarantee

Một facade có giao diện gọn nhưng vẫn phải cho caller biết công việc nào thành công, đang chờ hay thất bại. Nếu watchMovie trả nil dù amplifier không bật được, giao diện đã đơn giản bằng cách xóa mất thông tin mà caller cần.

Với thanh toán, một facade có thể gom gọi provider, tra cứu trạng thái và ghi audit nếu đó là điều phối kỹ thuật có hợp đồng rõ. Nhưng nếu nó quyết định đơn nào được hoàn tiền hoặc lúc nào được giao hàng, đó là rule ứng dụng và thuộc usecase/service. Đơn giản hóa số lần gọi không cho phép hứa một transaction hay rollback mà subsystem không cung cấp.

Adapter AC minh họa ranh giới với Decorator: một adapter du lịch chuyển hình dạng ổ cắm; nếu muốn thêm bảo vệ quá áp, đèn báo, chuông hoặc tính năng khác mà vẫn giữ interface điện ban đầu, đó là trách nhiệm mới và phù hợp hơn với Decorator. Bài tập Brain Power ở p.291 đặt chính câu hỏi này; đáp án là Decorator vì ta thêm chức năng mà không đổi interface. Một wrapper có thể cùng lúc chuyển đổi và thêm hành vi, nhưng cần nói rõ cả hai lý do để người đọc không nhầm mục đích pattern.

## Principle of Least Knowledge giảm số quan hệ trực tiếp

Định nghĩa trong sách là **chỉ trò chuyện với những người bạn trực tiếp**. Principle of Least Knowledge yêu cầu ta để ý mỗi object tương tác với bao nhiêu class và nó lấy đường đi tới các collaborator ấy như thế nào. Nhiều dependency nối tiếp khiến thay đổi ở một phần dễ lan sang phần khác và làm hệ thống khó hiểu, khó bảo trì.

Các lời gọi nên giới hạn vào bốn nhóm:

1. Chính object đó.
2. Object được truyền vào method như tham số.
3. Object mà method tự tạo hoặc khởi tạo.
4. Component của object, tức object mà nó giữ trực tiếp.

Ví dụ sách hỏi mức coupling của `station.getThermometer().getTemperature()`. Caller lấy Thermometer từ WeatherStation rồi gọi method trên object vừa nhận; như vậy nó phải biết Thermometer tồn tại. Cách áp dụng nguyên tắc là để WeatherStation cung cấp `getTemperature()` và tự hỏi Thermometer bên trong. Caller chỉ yêu cầu điều nó cần, còn object sở hữu cấu trúc nội bộ.

Facade có thể giúp giữ số lượng subsystem mà client cần biết ở mức thấp, nhưng nguyên tắc này áp dụng cho mọi quan hệ giữa object, không riêng Facade.

Ví dụ `Car.start(key)` của chương minh họa các nhóm được phép: `key.turns()` gọi method trên tham số; `new Doors()` tạo object rồi gọi `doors.lock()`; `engine.start()` gọi component của Car; `updateDashboardDisplay()` gọi method của chính Car. Khi điều kiện xác thực đúng, chúng phối hợp mà Car không phải lần theo một chuỗi object nhiều tầng.

Đây là hướng dẫn để quản lý coupling, không phải quy tắc cấm dấu chấm. Bài tập sách xem chuỗi lời gọi trực tiếp là vi phạm, còn phương án lấy Thermometer rồi truyền vào helper là tuân thủ theo danh sách rule hình thức vì helper nhận nó như tham số. Nhưng nếu helper chỉ vòng qua để che dependency, cấu trúc mà module hiểu vẫn chưa chắc giảm. Đánh giá mục đích và độ ổn định của ranh giới, không đếm dấu chấm.

Sách xem **Law of Demeter** và **Principle of Least Knowledge** là hai tên cho cùng nguyên tắc, nhưng ưu tiên chữ “principle” vì “law” dễ làm người đọc nghĩ đây là lệnh bắt buộc. Nguyên tắc hướng dẫn suy xét, không thay cho quyết định kỹ thuật. Sách đưa `System.out.println()` làm ví dụ Java thường gặp và hỏi có nên quan tâm hay không. Câu trả lời là phải cân nhắc tác động trong bối cảnh cụ thể, thay vì áp dụng nguyên tắc một cách máy móc.

Áp dụng nguyên tắc này có chi phí: nhiều wrapper class, nhiều method chuyển tiếp, tăng thời gian phát triển và có thể làm giảm hiệu năng lúc chạy. Sách khuyên cân nhắc đổi lại giữa độ dễ hiểu/bảo trì và chi phí đó. Hãy dùng khi nó thật sự giới hạn những quan hệ dễ đổi, không biến mọi field thành một facade mới.

## Giữ thư viện bên thứ ba ở ranh giới hẹp

Chương 26 do James Grenning viết mở đầu bằng một việc quen thuộc: phần mềm hiếm khi chỉ gồm code do một nhóm sở hữu. Ta có thể mua SDK, dùng thư viện mã nguồn mở hoặc nhận component từ một team khác. Những phần “ngoại lai” ấy cần được ghép vào sản phẩm mà không để mọi use case phải biết chi tiết của chúng. Câu chuyện Hydra cho thấy cách làm đó trong một hệ thống đo áp suất.

Sản phẩm của anh trai tác giả hỗ trợ kỹ thuật viên kiểm tra bơm nước công suất lớn trong tòa nhà thương mại hoặc công nghiệp. Nước được cho chảy qua các vòi; kỹ thuật viên đo áp suất ở cạnh bơm và tại nhiều đầu vòi ngoài trời, ghi kết quả bằng tay rồi dùng hình học vòi để suy ra lưu lượng. Bơm có công suất hàng nghìn gallon mỗi phút, nước chảy ra lề đường và cống mưa, còn một lần thử thủ công thường mất 20–30 phút và làm lãng phí nhiều nước.

Nhóm muốn dùng đồng hồ điện tử gửi số đo mỗi giây lên tablet hoặc điện thoại. Bluetooth chạy tốt trong phòng thử, nhưng tường gạch giữa bơm và người vận hành làm nó thất bại ở công trường. Họ chuyển sang một hệ thống IoT bán sẵn: hình p.505 cho thấy cảm biến nối radio vào IoT LAN, một hub Linux nói chuyện với mạng đó, rồi trình duyệt tablet đến hub qua Wi-Fi LAN. Cách này đưa số đo qua tường; nó cũng thêm một vendor framework và protocol vào sản phẩm.

Nhà cung cấp có radio sẵn và hệ thống ứng dụng viết bằng Python, nên nhóm có thể dựng proof of concept nhanh. Ở giai đoạn prototype, giá chưa phải mối lo chính; tới lúc bán thật, giá có thể đổi quyết định. Thị trường IoT đang tăng nhanh nên vendor cũng có thể phá sản hoặc bị công ty khác mua lại. Nhóm muốn giữ khoản đầu tư vào business logic, vì thế chỉ phụ thuộc vào phần hạ tầng vendor cần thiết. Họ bắt đầu từ ứng dụng “hello world” của vendor, dùng nó làm lớp chứa dependency. Hub Linux nhỏ có môi trường Python đầy đủ, còn radio vi điều khiển chỉ chạy MicroPython. SDK rất rộng nhưng use case chỉ cần truyền một ít message; dùng một phần nhỏ giúp nhóm không buộc ứng dụng vào toàn bộ interface của vendor.

`HydraNetwork` bọc các lời gọi RPC và hạ tầng của vendor. Khi khởi động, hub broadcast `announceHub` rồi poll framework để nhận phản hồi. RPC gọi hàm cùng tên trên radio; radio nhớ địa chỉ hub, lấy `nodeIdentity()` và gửi ACK kèm thông tin đó. `HydraNetwork.processAck()` nhận ACK qua callback được inject (`ack_handler`, trong ví dụ là `HydraDataSource`) và chuyển nó cho application. ACK của `announceHub` chỉ xác nhận radio đã biết hub; application không có việc gì khác cần làm với nó.

Mỗi giây, `HydraDataSource.flow_update()` tăng `sync_token` và broadcast `initiateRead` cùng token ấy. Các phản hồi đến không đồng bộ. Khi sang giây mới, report của giây trước được lưu; token giúp ghép từng phép đo với khoảng thời gian đã yêu cầu nó. Bản thân token không bảo đảm radio nào cũng trả lời đúng hạn hay report đã đủ số đo — chính sách cho phản hồi thiếu hoặc muộn cần được quyết định riêng.

Mỗi radio nhận `initiateRead`, gửi ACK chứa token trước, rồi gọi `reportMeasurement()` để yêu cầu vi điều khiển ADC đọc áp suất tiếp theo qua serial. Sau thời gian chuyển đổi, ADC trả một chuỗi CSV; hook `HOOK_STDIN` gọi `measurementDone()`. Code kiểm tra trạng thái đầu vào serial và tạo payload lỗi khi `STDIN_INFO` không hợp lệ. Nếu trao đổi serial thành công, reply chứa token cùng cấu hình cảm biến và được gửi về hub dưới dạng `SensorReply` ACK. Ở hub, `HydraNetwork` chuyển ACK đến handler đã inject; `reply_dispatcher` nhận ra `SensorReply`, biết cách phân tích CSV và nơi chuyển kết quả. Các collaborator xử lý phép đo được test-driven và không phụ thuộc IoT framework.

Tác giả nói trải nghiệm TDD khiến ông ưu tiên bắt đầu từ một hệ thống đang chạy rồi thêm thay đổi nhỏ đã được kiểm tra, vì giữ hệ thống chạy ổn định dễ hơn sửa sau khi làm hỏng. Đây là kinh nghiệm của tác giả về cách phát triển prototype; nó không bảo đảm radio, serial hay toàn bộ vendor framework không có lỗi. Boundary giúp khoanh vùng điều cần kiểm tra: adapter hiểu giao thức bên ngoài, còn logic ứng dụng nhận kết quả theo hợp đồng của mình.

Để thấy ranh giới có ý nghĩa gì, sách đặt ra giả định một vendor khác không hỗ trợ broadcast. Đây là tình huống minh họa, không phải lần đổi vendor đã xảy ra: một `HydraNetwork` thay thế có thể gửi yêu cầu lần lượt tới từng radio trong khi phần lõi vẫn yêu cầu “đọc cảm biến”. Adapter gánh phần khác biệt. Nhưng nếu provider mới không thể đáp ứng tần suất đọc, độ tin cậy hay dữ liệu mà use case cần, interface đẹp cũng không biến nó thành lựa chọn tương đương.

## Tách UI, application và concurrency bằng queue

Ví dụ Hydra chạy trên một Linux box nhỏ thành hai process. WebServer phục vụ giao diện Flask ở luồng chính; Collector lấy phép đo từ HydraNetwork trong process riêng. Nút start và stop trên tablet ghi command vào CommandQueue; CommandRunner chuyển chúng thành thao tác bắt đầu hoặc dừng flow test. Trong `measurement_loop()`, Collector đợi queue đến `update_interval`. Nếu hết thời gian mà chưa có command, nó chuyển thành `HYDRA_REFRESH`, gọi `CommandRunner.run()` rồi gửi kết quả qua ReplyQueue. Vì vậy, dù người dùng không bấm thêm nút, mỗi lần timeout vẫn bắt đầu một lần đọc mới.

Có một lỗi viết hoa trong listing p.511. Khi hết thời gian chờ, code gán `HYDRA_REFRESH` cho `Command`, nhưng lại truyền `command` vào `run()`. Python phân biệt hai tên này nên giá trị truyền đi vẫn là `None`. Muốn timeout kích hoạt lượt đọc như trong sơ đồ, nhánh đó phải gán `command = HYDRA_REFRESH`.

Sequence diagram ở p.511 lần theo đường đi của một lần chạy: WebServer đưa `start` vào CommandQueue; Collector chuyển lệnh cho CommandRunner để gọi `start_test()`; trong khi phép thử chạy, timeout định kỳ tạo `refresh`, rồi `flow_update()` yêu cầu cảm biến đọc và `get_latest_report()` lấy báo cáo. Các readings của cùng nhịp được gộp, chuyển thành dữ liệu để giao diện render và gửi qua ReplyQueue về WebServer. Khi dừng, `hydra_run()` đưa `HYDRA_EXIT` vào CommandQueue rồi `join()` Collector để process kết thúc.

Thiết kế này không xóa concurrency mà giữ nó ở những hàm có phạm vi rõ. Sách tổng kết rằng business logic không phải quản lý concurrency; các cơ chế như queue, timeout và process nằm trong những hàm ít phức tạp và ít khả năng phải đổi. Nó cũng tách việc tạo object khỏi nơi dùng object: lúc khởi tạo, các concrete object được nối vào process và collaborator cần chúng, theo nguyên tắc mỗi thành phần chỉ biết điều nó cần.

## Tạo dependency ở điểm khởi động

`hydra_run()` được gọi từ `main()` và nhận `data_source` qua tham số. Production truyền `HydraDataSource` với `HydraNetwork` thật; trong development và test có thể truyền data source mô phỏng để không cần mạng IoT. Hàm này tạo `CommandRunner`, cấu hình và khởi chạy Collector process, rồi chạy web server trong luồng chính. Khi web server thoát, nó gửi lệnh kết thúc và đợi Collector join xong.

Đoạn code gọi `sleep(1)` sau `collector.start()` rồi ghi log rằng Collector đã khởi chạy. Đây là một khoảng chờ cố định; trang sách không cho thấy tín hiệu bắt tay xác nhận process đã sẵn sàng. Vì vậy không nên mô tả nó như readiness check. Ví dụ minh họa composition root gom concrete dependencies vào một nơi, không tự động giải quyết mọi lỗi khởi động hay vòng đời process.

Khi áp dụng trong Go, composition root có thể tạo adapter và service cụ thể rồi truyền port vào use case. Code nghiệp vụ không tự khởi tạo SDK hoặc tra package global. Struct dữ liệu giữ field/tag; chuyển đổi, kiểm tra hợp đồng và chính sách nghiệp vụ thuộc adapter cùng service/use case.

## Hexagonal Architecture đặt port theo nhu cầu ứng dụng

James Grenning nối việc cô lập dependency bên ngoài với Hexagonal Architecture của Alistair Cockburn, còn gọi là Ports and Adapters. Bên trong “hexagon” là logic và hành vi của sản phẩm, được chia thành class, function và domain object thay vì dồn thành một khối. Môi trường thực thi nằm bên ngoài; ứng dụng tương tác với nó qua các abstraction ở rìa.

Hai queue tạo thành ranh giới UI/application. CommandQueue đưa lệnh từ Flask UI vào Collector; ReplyQueue mang báo cáo trở lại. Hình p.514 cho thấy phía trong còn có `CommandRunner`, `HydraDataSource`, `ReplyDispatcher` và `PumpTestReporter`, rồi biểu diễn `Pump` cùng các `Nozzle` (3 đến 12 vòi). `HydraNetwork` nằm ở rìa, bọc ACME IoT; các radio gửi kết quả vào `HydraDataSource` để phần ứng dụng tiếp tục xử lý. Sơ đồ giúp thấy Adapter không cần kéo vendor SDK vào các lớp mô tả phép thử và thiết bị.

Port nên diễn đạt điều Hydra cần: `broadcast()` yêu cầu mạng cảm biến cập nhật, còn `handle_reply()` nhận các cập nhật đó. Chúng không cần sao chép toàn bộ interface của ACME. ACME vốn đã khá sát nhu cầu nên adapter hiện tại mỏng và ít phức tạp. Trong ví dụ BrandX trên p.515 — một tình huống giả định do chính sách đặt ra trong sách, chưa phải lần thay vendor thật — mỗi radio phải được gọi riêng vì BrandX không có broadcast. Adapter mới phải biết danh sách/kết nối cảm biến để dựng `broadcast()`, có thể phức tạp hơn; đổi lại, lõi Hydra vẫn giữ nguyên. Port giữ ý nghĩa ứng dụng ổn định, nhưng không làm adapter miễn phí hoặc biến hai nhà cung cấp thành tương đương nếu chúng không đáp ứng cùng nhu cầu.

## Learning tests giúp hiểu API trước khi tích hợp

Tác giả phân biệt việc kiểm tra thư viện của nhà cung cấp với việc kiểm tra cách ứng dụng dùng thư viện: ta không cần kiểm định toàn bộ code bên thứ ba, nhưng nên thử đúng phần API mình định dựa vào. Nếu vừa học API vừa tích hợp nó vào production code, mỗi lỗi sẽ khó quy về phía mình hay phía nhà cung cấp. Learning tests tách việc học thành các thí nghiệm nhỏ, có thể lặp lại. James Grenning ghi công Jim Newkirk với tên gọi này; footnote p.515 dẫn tới *Test-Driven Development: By Example*, pp.136–137.

Trong chương, nhóm dùng các queue Python một phần tử để xác nhận các hành vi cụ thể:

| Thí nghiệm với queue Python | Kết quả nhóm muốn xác nhận |
| --- | --- |
| Lấy message từ queue rỗng với timeout ngắn hoặc không chờ (`0.01`/`0.0`) | Nhận `None`, không bị chờ vô hạn |
| Đưa “hey” vào queue còn chỗ rồi lấy ra | `put_message()` báo thành công; `get_message()` trả đúng message |
| Queue đã có “hey1”, tiếp tục đưa “hey2” | `put_message()` báo thất bại; “hey1” vẫn còn trong queue |
| Process worker nhận “Do this” rồi gửi sang reply queue | Caller nhận lại cùng message; nếu không có message, lần chờ hữu hạn kết thúc |

Listing process timeout ở p.517 có một dấu ngoặc đóng dư ở cuối `self.assertEqual(None, reply))`. Đây là lỗi đánh máy trong sách; assertion đúng cú pháp là `self.assertEqual(None, reply)`, vẫn kiểm tra rằng worker không có reply trước timeout.

Đây là kết quả thí nghiệm của nhóm với Python Queue và các wrapper `get_message()`/`put_message()`, không phải bảo đảm phổ quát cho mọi queue hay cho Go. Learning test cũng không chứng minh thư viện không có lỗi. Chúng ghi lại các hành vi ứng dụng đang cần và báo động khi nâng phiên bản làm những hành vi đó đổi. Khi chuyển Hydra từ Python 2 sang Python 3, nhóm phải sửa phần packaging; các test cho thấy hành vi queue mà ứng dụng dựa vào vẫn được giữ. Sau khi hiểu API, boundary tests tiếp tục gọi interface giống production để việc nâng cấp có thể phát hiện sự không tương thích trước khi ứng dụng bị phụ thuộc quá lâu vào bản cũ.

## Định nghĩa seam cho phần cứng chưa biết

Có lúc team biết phần mềm của mình kết thúc ở đâu nhưng API bên kia chưa tồn tại. Trong câu chuyện radio communications, nhóm chưa biết transmitter sẽ được hiện thực bằng phần cứng hay library nào, nên không thể viết Adapter thật và không muốn chờ team kia định nghĩa xong API.

Họ tự định nghĩa port `Transmitter` theo hành động mà `CommunicationsController` cần: gọi `transmit(frequency, dataStream)` để phát biểu diễn analog của dữ liệu trên stream ở tần số đã cho. Đây là hợp đồng mong muốn của phía ứng dụng; sách nhấn mạnh họ chưa biết hardware/API thực hiện ra sao. Tự sở hữu interface giúp controller mô tả ý định mà không kéo theo các chi tiết của nhà cung cấp. Một HAL chưa biết cũng chưa chắc trừu tượng đủ theo góc nhìn ứng dụng; trong tình huống đó, chưa phụ thuộc vào HAL lại là lợi thế.

Sơ đồ p.519 cho thấy `CommunicationsController` chỉ gọi interface `Transmitter`. Trong lúc API phần cứng chưa có, `FakeTransmitter` thực hiện interface để kiểm tra controller. Khi `TransmitterAPI` được định nghĩa, `TransmitterAdapter` thực hiện `Transmitter` rồi nối tới API đó. Controller không cần đổi theo hình dạng của API tương lai. Sau khi API tồn tại, boundary tests kiểm tra Adapter dùng API đó đúng cách; đây là việc khác với dùng fake để kiểm tra hành vi của controller. Footnote p.519 dẫn tới [WELC] để đọc thêm về seams.

Đây là nguyên tắc Ports and Adapters ở một seam chưa thể triển khai: trước hết định nghĩa ngữ nghĩa mà client cần, rồi mới dịch sang contract ngoài khi nó được biết. Port không dự đoán trước mọi khả năng phần cứng; nếu hardware không thể đáp ứng tần số hoặc dữ liệu cần thiết, contract và lựa chọn sản phẩm vẫn phải được xem lại.

## Ranh giới sạch giữ chi phí thay đổi ở phạm vi nhỏ

Phần kết luận p.519 nhắc rằng thay đổi thường bộc lộ ở ranh giới. Thiết kế tốt giúp thích nghi mà không phải đầu tư lại hoặc sửa chữa trên diện rộng. Khi dùng code ngoài quyền kiểm soát, cần bảo vệ phần đầu tư của mình và giữ chi phí thay đổi tương lai ở mức có thể quản lý.

Ranh giới cần được tách rõ và có test định nghĩa điều ta kỳ vọng. Chỉ nên có ít điểm trong code biết chi tiết của nhà cung cấp; một Adapter có thể chuyển từ interface do ứng dụng định nghĩa sang interface vendor cung cấp. Cách này giúp code dùng từ vựng nhất quán của sản phẩm và giảm số điểm bảo trì khi dependency đổi. Nó thu hẹp nơi cần sửa, chứ không bảo đảm thay đổi bên ngoài sẽ không bao giờ tác động đến sản phẩm.

## Theo dõi payment qua một lần đổi provider

Giả sử checkout nhận yêu cầu **pay-7842**, số tiền **12.000 USD cents**, currency **USD**. Usecase gửi CreatePaymentRequest đến PaymentGateway. Khi cấu hình chọn North, NorthAdapter chuyển ID, amount và currency sang SDK; phản hồi AUTH_OK được đổi thành Authorized. Khi cấu hình chọn South, SouthAdapter chuyển phản hồi PAYMENT_DONE thành Captured.

Usecase nhận cùng PaymentOutcome shape nhưng không coi hai trạng thái là một. Nếu chính sách giao hàng yêu cầu capture, Authorized chưa đủ; Captured mới đáp ứng điều kiện đó. Nếu provider trả REVIEW, trạng thái vẫn Pending. Nếu trả DECLINED, đây là từ chối nghiệp vụ. Nếu timeout, outcome có thể chưa biết và cần tra cứu theo OperationID thay vì tạo lần thanh toán mới.

| Điều kiện | North | South | Cách caller hiểu |
| --- | --- | --- | --- |
| Request được chấp nhận nhưng chưa capture | Authorized | Có thể không có state tương ứng | Chưa giao hàng nếu cần captured funds |
| Tiền đã capture | Captured | Captured | Có thể áp dụng bước sau theo rule usecase |
| Kết quả chưa hoàn tất | Pending hoặc chưa biết | Pending hoặc chưa biết | Tra cứu/đợi; không báo thành công cuối cùng |
| Bị từ chối | Declined | Declined nếu ý nghĩa tương đương | Trả kết quả nghiệp vụ; không retry như lỗi tạm thời |

Kết quả đổi shape nhưng giữ state riêng sẽ cho phép thay adapter mà không làm usecase hiểu nhầm ý nghĩa. Nếu South không thể authorize riêng, không nên dựng một method Authorize giả chỉ để interface có vẻ đồng nhất; tách capability hoặc không chọn South cho workflow yêu cầu authorization.

## Khi một điều kiện đổi, hợp đồng phải giữ đúng

Giờ giả sử North thay API và không còn trả mã AUTH_OK; nó trả IN_REVIEW cho các giao dịch đang xác minh. Adapter nên map sang Pending nếu hợp đồng cho phép, hoặc báo trạng thái chưa hỗ trợ để bổ sung chính sách. Không map thành Captured để tránh báo “chưa biết”.

Nếu North đổi trường AmountInCents thành Amount, đó là đổi shape có thể xử lý bên trong adapter. Nếu North đổi “approved” từ authorization sang capture, đó là đổi semantics; phải rà lại workflow giao hàng, sổ cái và thông báo cho caller. Một thay tên field có thể chỉ cần sửa adapter; một thay ý nghĩa có thể cần đổi contract và quy tắc sản phẩm.

## Tự kiểm tra: đổi shape có sửa được semantics không?

Một provider trả Authorized, provider kia trả Captured. Ta đổi cả hai thành string “success” để caller dùng một nhánh. Việc này có giải quyết khác biệt không?

**Không.** Caller mất thông tin quyết định hành động tiếp theo. Nếu giao hàng chỉ được phép sau capture, mapping đã làm cho provider A trông như provider B dù tiền chưa được thu. Hãy giữ hai state trong contract, hoặc định nghĩa capability/usecase riêng để cả hai implementation thật sự đáp ứng cùng một bảo đảm.

Cũng hỏi thêm: request timeout sau khi provider nhận thanh toán thì hệ thống có biết kết quả không? Không, trừ khi provider trả một bảo đảm cụ thể. Dùng OperationID để tra cứu hoặc retry cùng idempotency identity theo hợp đồng của provider; không suy luận thất bại từ việc client không nhận được response.

## Bộ công cụ của chương nối các pattern lại với nhau

Phần tổng kết chương nhắc lại các nguyên tắc hướng đối tượng: đóng gói điều hay thay đổi; ưu tiên composition hơn kế thừa; lập trình với interface thay vì implementation; giữ các object tương tác ít phụ thuộc nhau; cho phép mở rộng mà không phải sửa client không liên quan; phụ thuộc vào abstraction thay vì class cụ thể; và chỉ trò chuyện với các “bạn gần”. Principle of Least Knowledge nhắc caller chỉ biết những collaborator gần mình. Thẻ “OO Basics” liệt kê abstraction, encapsulation, polymorphism và inheritance; các thẻ pattern đặt Adapter/Facade cạnh những pattern hướng đối tượng đã gặp ở các chương trước. Đây là những công cụ để cân nhắc cùng nhau, không phải lý do để tạo interface hoặc wrapper cho mọi lời gọi.

Bảng Bullet Points của chương tổng kết rằng Adapter dùng khi interface class có sẵn không khớp nhu cầu client, còn Facade dùng để thống nhất một interface lớn hoặc phức tạp. Adapter có thể đòi hỏi ít hay nhiều công tùy kích thước Target; Facade được tạo bằng composition các subsystem object rồi ủy quyền công việc. Object Adapter dùng composition; Class Adapter cần multiple inheritance; một subsystem có thể có hơn một Facade. Thẻ pattern cuối cùng phân biệt ba wrapper theo ý định: Adapter đổi interface, Decorator thêm hành vi/trách nhiệm, Facade gom nhiều object để đơn giản hóa cách dùng.

Có thể chọn pattern bằng câu hỏi cụ thể:

| Tình huống | Pattern phù hợp | Điều cần kiểm tra |
| --- | --- | --- |
| Có lớp sẵn nhưng interface không khớp với caller | Adapter | Target có giữ nguyên ngữ nghĩa và khả năng caller cần không? |
| Caller phải phối hợp quá nhiều bước hoặc subsystem có interface rối | Facade | Giao diện mới có giảm kiến thức caller mà vẫn cho biết lỗi và phần đã hoàn tất không? |
| Muốn thêm trách nhiệm nhưng giữ interface caller đang dùng | Decorator | Hành vi mới có được thêm quanh object mà không đổi cách caller hiểu method không? |

Chương kết thúc bằng các bài tập và crossword để truy hồi khái niệm. Đáp án crossword cũng nhắc lại các điểm dễ quên: Adapter có thể phối hợp nhiều object; nó chuyển đổi interface; có thể là two-way; Facade vẫn cho phép truy cập mức thấp nhưng giúp decoupling; Principle of Least Knowledge có thể tạo thêm wrappers; Decorator thêm hành vi; lời thoại đùa gọi Adapter là “simple pass through”; Turkey giả làm Duck; client gọi Target interface; còn Adapter và Decorator đều có thể wrap object. Tên bộ phim rạp tại gia là *Raiders of the Lost Ark*; adapter bảo vệ quá áp trong câu hỏi AC adapter hướng tới Decorator.

## Phần nội dung chương được giữ và giới hạn nguồn

Chương Adapter/Facade bao gồm AC adapter, vendor mismatch, TurkeyAdapter hai chiều, object/class adapter, Iterator/Enumeration, khác biệt với Decorator, rạp phim tại gia, least knowledge, các bài tập/lời giải, toolbox và crossword. Bài giữ các ví dụ đặc trưng cùng điểm yếu của adapter không thể hỗ trợ remove.

*Clean Code*, chương 26, PDF trang 503–519, đóng góp Hydra IoT, ranh giới UI/application, queue, SOLID/Hexagonal Architecture, cách kiểm tra thư viện bên thứ ba, learning tests, boundary tests, interface cho phần cứng chưa định nghĩa và seam với FakeTransmitter. Trang 520–529 trong PDF là đoạn trích riêng “Clean Craftsmanship” về lịch sử nghề, tác động xã hội, sự cố phần mềm và lời thề nghề nghiệp; nó không thuộc kiến thức Adapter/Facade nên sẽ được định tuyến thành bài riêng, không bị bỏ khỏi kế hoạch đọc.

## Nguồn đọc và đối chiếu

Các pattern, ví dụ vịt/gà tây, Enumerator/Iterator, phòng chiếu phim, Principle of Least Knowledge, bài tập và toolbox được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 7, PDF trang 275–314. Phần ranh giới và Hydra do James Grenning viết, thuộc chương 26 “Clean Boundaries” của *Clean Code*, ấn bản 2, PDF trang 503–519. Footnote p.507 dẫn thêm tài liệu về SOLID; p.513 trỏ tới [Hex] về Hexagonal Architecture; p.515 dẫn *Test-Driven Development: By Example*, pp.136–137, cho learning tests; p.518 nhắc Adapter trong [GOF95], còn p.519 dẫn [WELC] để đọc thêm về seams. Phần SOLID được giải thích tại [bài SOLID](/vi/notes/fundamentals/solid/). Trang 520–529 là đoạn Clean Craftsmanship riêng như đã nêu trên.

Hướng dẫn Go về thiết kế interface được đối chiếu với [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#interfaces), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) và [Go language specification](https://go.dev/ref/spec), phần interface và method set. Hai trang đầu là hướng dẫn thiết kế, không phải quy tắc của ngôn ngữ; specification xác định hành vi của ngôn ngữ. Các ví dụ payment North/South là nhà cung cấp giả định; chúng minh họa việc giữ semantics, không mô tả API cụ thể. Các đoạn code là ví dụ suy luận, chưa chạy.

---
title: "Strategy bằng function và interface"
category: "Go"
tags: ["golang", "design-patterns", "strategy", "composition"]
description: "Từ một hành vi thay đổi đến Strategy trong Go: dùng function khi một lời gọi đã đủ, dùng interface khi hợp đồng cần một ranh giới có tên."
updated: 2026-11-10
translationKey: "go/strategy-functions-and-composition"
---

Một đơn hàng có thể tính phí giao hàng theo khu vực, theo cân nặng hoặc miễn phí khi giá trị đơn đạt ngưỡng. Nếu nhét cả ba công thức vào một hàm xử lý đơn, hàm ấy phải vừa hiểu quy trình đặt hàng, vừa quyết định công thức nào áp dụng. Khi thêm chính sách thứ tư, ta lại sửa đúng nơi đang điều phối các bước vốn không đổi.

Bài này đi từ lỗi thiết kế trong ví dụ SimUDuck của *Head First Design Patterns* đến cách tách một nhóm chính sách trong Go. Ta sẽ theo cùng một đơn giao hàng qua ba công thức, thay một điều kiện để kiểm tra kết quả, rồi so function với interface. Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface trong Go](/vi/notes/go/interfaces/).

Các code block là mảnh minh họa nối tiếp nhau, được suy luận chứ chưa chạy. Chúng giả định service nhận input đã được giải mã, tiền dùng cùng một đơn vị cent, vùng giao hàng đã được chuẩn hóa và cấu hình chính sách được nạp ở điểm khởi động. Các struct dữ liệu chỉ giữ field; validation và phép tính thuộc service hoặc policy service, không đặt lên model.

## Thêm một hành vi vào lớp cha có thể làm đổi những lớp không liên quan

Chương đầu của *Head First Design Patterns* bắt đầu với một ứng dụng có nhiều loại vịt. Lớp `Duck` giữ những điều chung như hiển thị và kêu; các loại cụ thể kế thừa lớp này. Khi sản phẩm cần vịt biết bay, thêm `fly()` vào `Duck` có vẻ như sửa đúng một nơi. Nhưng vịt cao su và vịt mồi cũng kế thừa method ấy, dù chúng không thể bay.

Một design pattern ghi lại kinh nghiệm xử lý một kiểu vấn đề thiết kế đã lặp lại. Vì vậy, điều ta tái sử dụng là cách nhìn ra vấn đề, những vai trò trong lời giải và lý do chúng phối hợp với nhau; ta không bê nguyên một bộ class hay đoạn code sang hệ thống mới. Pattern chỉ có ích khi vấn đề và các ràng buộc hiện tại thật sự giống nhau. Trước khi áp dụng, hãy hiểu tình huống rồi điều chỉnh lời giải cho cấu trúc của chương trình mình.

Ta có thể ghi đè `fly()` để không làm gì ở từng loại không bay. Cách đó tránh hành vi sai trước mắt, nhưng mỗi lớp con phải nhớ ghi đè đúng. Khi thêm một hành vi khác, hoặc thêm một loại vịt mới, các ngoại lệ tiếp tục lan rộng. Một interface như `Flyable` giúp xác định loại nào có thể bay, nhưng trong ví dụ Java của sách, interface chỉ khai báo lời hứa; nhiều loại vịt vẫn có thể phải lặp lại cùng phần cài đặt.

Phần tự kiểm tra cuối chương xác nhận bốn chi phí của cách dựa vào subclass: code bị lặp, khó đổi hành vi lúc chạy, khó nắm hết các hành vi của mọi loại vịt, và một thay đổi có thể vô tình ảnh hưởng loại khác. Hai lựa chọn sai trong bài là “không thể làm vịt nhảy múa” và “vịt không thể vừa bay vừa kêu”: đó không phải giới hạn thật của thiết kế, chỉ là đáp án gây nhiễu.

Vấn đề không phải kế thừa luôn sai. Vấn đề là ta đặt một hành vi thường xuyên biến đổi vào đúng cấu trúc đang được dùng để biểu diễn những đặc điểm ổn định. Sửa `Duck` làm thay đổi các loại không liên quan; đổi cách bay có thể buộc sửa nhiều lớp.

## Tách phần hay thay đổi và để đối tượng ủy quyền cho nó

Thay vì để mỗi subclass tự cài cách bay và cách kêu, sách xác định hai nhóm biến thiên: hành vi bay và hành vi kêu. Mỗi nhóm có một hợp đồng riêng, với nhiều implementation. `Duck` giữ tham chiếu đến hành vi đang dùng và ủy quyền lời gọi `performFly()` hoặc `performQuack()` cho đối tượng đó.

Đây là **composition**: một đối tượng có một capability mà nó sử dụng. Trong ví dụ sách, `Duck` có `FlyBehavior` và `QuackBehavior`; đề bài vũ khí yêu cầu mỗi `Character` dùng một `WeaponBehavior` tại một thời điểm và cho phép đổi vũ khí bất cứ lúc nào trong game. Bài tập còn yêu cầu đặt `setWeapon()` vào lớp phù hợp. Đối tượng chính vẫn chịu trách nhiệm về danh tính và quy trình của nó, còn phần hành vi biến thiên nằm ở một đối tượng khác. Đây là quan hệ HAS-A thay vì giả vờ một kiểu vịt *là một* kiểu bay. Từ ví dụ này, sách nêu nguyên tắc **ưu tiên composition hơn inheritance**: ghép hành vi khi việc đó làm thay đổi dễ kiểm soát hơn; không phải cấm inheritance hay biến mọi quan hệ thành interface.

Lời giải cuối chương dùng `Character` làm lớp trừu tượng cho `King`, `Queen`, `Knight` và `Troll`. `Character` giữ một `WeaponBehavior`; `setWeapon()` nằm ở lớp cha này, còn lúc đánh nhau, `fight()` gọi `useWeapon()` trên vũ khí hiện tại. `WeaponBehavior` là interface; `SwordBehavior`, `BowAndArrowBehavior`, `KnifeBehavior` và `AxeBehavior` là các lớp cụ thể triển khai nó. Như vậy, quan hệ kế thừa mô tả loại nhân vật, còn vũ khí là capability được ghép vào và thay thế được. Sách cố ý nhắc rằng bất kỳ object nào cũng có thể triển khai interface này, kể cả kẹp giấy, ống kem đánh răng hay cá vược đột biến: method set đúng kiểu chỉ chứng minh object đáp ứng hình dạng kỹ thuật của hợp đồng, chưa chứng minh nó là vũ khí hợp lệ trong nghiệp vụ. Đây là sơ đồ Java của bài tập; khi chuyển sang Go, giữ model là dữ liệu thuần và để service/use case điều phối hành vi theo quy ước của repository.

Sách dùng *composition* theo nghĩa OO rộng là HAS-A; đó không nhất thiết là composition theo nghĩa UML chặt hơn về quan hệ whole–part và vòng đời. Trong ví dụ Go này, field và lời gọi ủy quyền thể hiện dependency; tự chúng không quyết định ai sở hữu hay quản lý vòng đời dependency.

Sách gọi cấu trúc này là **Strategy**: một họ thuật toán được đóng gói, có thể thay thế cho nhau để thuật toán thay đổi độc lập với client sử dụng nó. “Đóng gói” ở đây có nghĩa là caller dùng cùng một hợp đồng thay vì phải biết từng nhánh thực hiện bên trong. “Thay thế” chỉ đúng khi các implementation giữ cùng lời hứa về kết quả, lỗi và tác dụng phụ; cùng tên method chưa đủ. Catalog GoF xếp Strategy vào nhóm **Behavioral**, vì pattern mô tả cách các object phối hợp để dùng một trong các hành vi thay thế. Nhãn này giúp tìm và so sánh pattern; nó không quyết định Go phải dùng class, interface hay function.

Tách hành vi không có nghĩa phải xóa mọi phần kế thừa hay biến `Duck` thành interface. `Duck` vẫn có thể giữ phần chung ổn định; sách chỉ chuyển `fly()` và `quack()` ra ngoài vì chúng thay đổi theo từng loại vịt. Một behavior cũng không nhất thiết là một hàm không trạng thái: implementation có thể giữ cấu hình riêng, như bảng giá trong `ZoneFeePolicy`, hoặc dữ liệu cần cho cách bay. Và khi hợp đồng chỉ mô tả capability, một đối tượng khác như thiết bị gọi vịt (`DuckCall`) cũng có thể dùng hành vi kêu mà không cần trở thành một con vịt.

Sách còn cho phép đổi hành vi của một con vịt trong lúc chương trình chạy. `ModelDuck` bắt đầu với `FlyNoWay`, nên `performFly()` trả lời “I can't fly”; sau khi setter thay nó bằng `FlyRocketPowered`, lần gọi tiếp theo trả lời “I'm flying with a rocket!”. Trước đó, bài chạy thử `MallardDuck` cho thấy `performQuack()` ủy quyền và in `Quack`, còn `performFly()` ủy quyền và in `I'm flying!!`. Đó là khả năng của cấu trúc, không phải yêu cầu service Go phải có setter để thay dependency bất kỳ lúc nào. Ta cần chọn thời điểm cấu hình theo vòng đời thật của request và service. Sách cũng chỉ ra rằng cùng cách tổ chức này có thể biểu diễn nhiều công thức thuế bán hàng theo từng bang; họ thuật toán không phụ thuộc riêng vào ví dụ con vịt.

Ví dụ Java vẫn có một điểm phụ thuộc cụ thể: constructor của `MallardDuck` tự tạo `Quack` và `FlyWithWings`, dù các field được khai báo bằng kiểu behavior interface. Sách gọi đây là cách khởi tạo chưa linh hoạt và hẹn dùng pattern tạo đối tượng để cải thiện về sau. Trong Go, ta có thể đặt việc tạo implementation ở composition root rồi truyền nó vào service; interface ở field không tự quyết định ai tạo dependency.

Trong sách, “program to an interface” nói về kiểu trừu tượng mà caller dựa vào, không nhất thiết là cú pháp `interface` của Java: một abstract class cũng có thể làm supertype. Trong Go, một field có kiểu interface nhận được concrete value nào thỏa method set ấy; interface được thỏa mãn ngầm. Method set cho biết có thể gọi gì, nhưng không tự chứng minh hai implementation có cùng ý nghĩa. Một function value cũng có thể đại diện cho hành vi. Vì vậy câu hỏi khi áp dụng Strategy là: hành vi nào thật sự đổi, ai chọn implementation, và ranh giới nào làm code dễ hiểu hơn?

Ta không nhất thiết phải đợi code hỏng mới tách phần biến thiên. Nếu yêu cầu đã cho thấy một capability sẽ có nhiều cách thực hiện, ta có thể thiết kế ranh giới đó ngay; còn nếu chưa có lý do cụ thể, cứ bắt đầu đơn giản rồi tách khi thay đổi làm lộ ra chi phí. Hai bài tập của chương minh họa kết quả: thêm kiểu bay tên lửa bằng một implementation mới của hợp đồng bay; hoặc để `DuckCall` dùng hợp đồng kêu mà không kế thừa từ `Duck`. Cả hai đều mở rộng cách dùng hành vi mà không buộc client phụ thuộc vào danh tính của đối tượng cụ thể.

## Đặt một hợp đồng chung cho phép tính phí

Giả sử input đã được giải mã và có ba chính sách:

| Chính sách | Cách tính |
| --- | --- |
| **Theo khu vực** | Mỗi khu vực có một mức phí cấu hình, ví dụ `Z2` là 499 cent. |
| **Theo cân nặng** | Mỗi kilogram bắt đầu tính 180 cent; phần lẻ cũng tính thành một kilogram. |
| **Miễn phí theo ngưỡng** | Đơn từ 10.000 cent trở lên được miễn phí; thấp hơn ngưỡng thì phí là 550 cent. |

Ta giữ input là dữ liệu đơn giản. Hợp đồng behavior nhận context vì một implementation khác trong tương lai có thể hỏi một hãng vận chuyển từ xa; ba phép tính cục bộ dưới đây không cần dùng context:

```go
package shipping

import "context"

type ShippingInput struct {
    Zone          string
    WeightGrams   int64
    SubtotalCents int64
}

type FeeCents int64

type FeeStrategy interface {
    Calculate(context.Context, ShippingInput) (FeeCents, error)
}
```

`ShippingInput` và `FeeCents` mang dữ liệu. `FeeStrategy` nằm ở phía service dùng hành vi; nó mô tả đúng một capability mà service cần. Không có method nghiệp vụ trên struct model. Các kiểu có method tương ứng sẽ thỏa interface này ngầm.

Service kiểm tra những điều kiện chung một lần, rồi gọi chính sách đã được cung cấp:

```go
var (
    ErrInvalidShippingInput = errors.New("invalid shipping input")
    ErrNilContext          = errors.New("nil context")
    ErrMissingFeeStrategy  = errors.New("missing fee strategy")
    ErrNegativeFee         = errors.New("fee strategy returned a negative fee")
)

type ShippingFeeService struct {
    strategy FeeStrategy
}

func NewShippingFeeService(strategy FeeStrategy) ShippingFeeService {
    return ShippingFeeService{strategy: strategy}
}

func (s ShippingFeeService) Quote(
    ctx context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if ctx == nil {
        return 0, ErrNilContext
    }
    if s.strategy == nil {
        return 0, ErrMissingFeeStrategy
    }
    if strings.TrimSpace(in.Zone) == "" || in.WeightGrams <= 0 || in.SubtotalCents < 0 {
        return 0, ErrInvalidShippingInput
    }
    if err := ctx.Err(); err != nil {
        return 0, err
    }

    fee, err := s.strategy.Calculate(ctx, in)
    if err != nil {
        return 0, fmt.Errorf("calculate shipping fee: %w", err)
    }
    if fee < 0 {
        return 0, ErrNegativeFee
    }
    return fee, nil
}
```

Đoạn này còn cần import `context`, `errors`, `fmt` và `strings`. Block cân nặng bên dưới dùng thêm `math` cho giới hạn `MaxInt64`. Service từ chối context nil, thiếu khu vực, cân nặng không dương và subtotal âm trước khi gọi policy. Policy có thể trả phí 0 hợp lệ; vì vậy zero value không được dùng để biểu thị lỗi. Service bọc lỗi bằng `%w` để caller vẫn nhận ra nguyên nhân qua `errors.Is` hoặc `errors.As`. Với input hợp lệ, nếu context đã bị hủy trước khi tính, service trả lỗi hủy thay vì tiếp tục gọi policy.

## Ba policy thay thế nhau nhưng không đổi hợp đồng

Policy theo khu vực đọc bảng cấu hình. Khu vực chưa có trong bảng là lỗi rõ ràng, không tự biến thành giao hàng miễn phí:

```go
var ErrUnknownZone = errors.New("unknown delivery zone")

type ZoneFeePolicy struct {
    CentsByZone map[string]FeeCents
}

func (p ZoneFeePolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    fee, ok := p.CentsByZone[in.Zone]
    if !ok {
        return 0, fmt.Errorf("zone %q: %w", in.Zone, ErrUnknownZone)
    }
    return fee, nil
}
```

Policy theo cân nặng dùng số kilogram bắt đầu thay vì làm tròn xuống. Với `1.500g`, kết quả phải là 2 kilogram tính phí. Phép tính `1 + (grams-1)/1000` tránh cộng 999 vào một số rất lớn; kiểm tra trước phép nhân để không tràn `int64`:

```go
var ErrInvalidFeePolicy = errors.New("invalid fee policy")

type WeightFeePolicy struct {
    CentsPerStartedKilogram int64
}

func (p WeightFeePolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if p.CentsPerStartedKilogram <= 0 {
        return 0, ErrInvalidFeePolicy
    }

    startedKilograms := 1 + (in.WeightGrams-1)/1000
    if startedKilograms > math.MaxInt64/p.CentsPerStartedKilogram {
        return 0, ErrInvalidFeePolicy
    }
    return FeeCents(startedKilograms * p.CentsPerStartedKilogram), nil
}
```

Policy miễn phí theo ngưỡng giữ hai tham số cấu hình cùng với thuật toán:

```go
type FreeAboveSubtotalPolicy struct {
    ThresholdCents FeeCents
    FeeBelowCents  FeeCents
}

func (p FreeAboveSubtotalPolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if p.ThresholdCents <= 0 || p.FeeBelowCents < 0 {
        return 0, ErrInvalidFeePolicy
    }
    if FeeCents(in.SubtotalCents) >= p.ThresholdCents {
        return 0, nil
    }
    return p.FeeBelowCents, nil
}
```

Các policy là service behavior có cấu hình, không phải entity đơn hàng. Mỗi implementation nhận cùng một input và trả cùng dạng kết quả. Một policy ở xa có thể dùng `ctx` để gọi API hãng vận chuyển; các policy tính toán thuần không cần giả vờ rằng chúng thực hiện I/O.

Các policy trong ví dụ được gọi qua `ShippingFeeService`, nơi input chung đã được kiểm tra. Nếu công khai method `Calculate` để caller gọi trực tiếp, implementation cũng phải bảo vệ các tiền điều kiện mà service thường bảo vệ; một interface chỉ kiểm tra chữ ký, không tự thực thi hợp đồng hành vi. Tương tự, `s.strategy == nil` phát hiện interface nil thông thường, nhưng không phát hiện mọi typed-nil pointer được bọc bên trong interface. Điểm lắp ghép nên truyền một policy có giá trị thật, không phải `(*WeightFeePolicy)(nil)`; [bài interface](/vi/notes/go/interfaces/) giải thích vì sao.

## Theo dõi cùng một đơn rồi đổi đúng một điều kiện

Với input `{Zone: "Z2", WeightGrams: 1500, SubtotalCents: 12000}`, kết quả là:

| Implementation được chọn | Diễn tiến | Phí |
| --- | --- | ---: |
| `ZoneFeePolicy` | Tìm `Z2` trong bảng; giá trị cấu hình là 499. | 499 cent |
| `WeightFeePolicy` | `1 + (1500-1)/1000 = 2` kilogram bắt đầu; `2 × 180`. | 360 cent |
| `FreeAboveSubtotalPolicy` | `12000 >= 10000`, nên áp dụng mức miễn phí. | 0 cent |

Đổi duy nhất cân nặng từ `1.500g` thành `2.501g`. Policy theo cân nặng tính 3 kilogram bắt đầu, nên phí thành `3 × 180 = 540` cent. Policy theo khu vực vẫn tra cùng khóa `Z2` và giữ 499 cent; policy theo ngưỡng vẫn thấy subtotal 12.000 cent và giữ 0. Việc thay một điều kiện cho thấy từng thuật toán phụ thuộc vào dữ liệu nào; tên “Strategy” tự nó không chứng minh phép tính đúng.

Caller chọn strategy theo nơi chịu trách nhiệm về quyết định đó. Ví dụ composition root có thể chọn một policy lúc khởi động:

```go
service := NewShippingFeeService(WeightFeePolicy{
    CentsPerStartedKilogram: 180,
})
fee, err := service.Quote(ctx, input)
```

Nếu mỗi đơn được chọn theo loại giao hàng hoặc hợp đồng khách hàng, một policy resolver ở use case có thể chọn cho từng request từ dữ liệu đã xác thực, rồi dựng service scope ngắn cho lần báo giá đó. Không nên đổi field `strategy` trên một service dùng chung bằng setter trong lúc các request chạy: hai request đồng thời có thể vô tình dùng policy của nhau; nếu setter ghi trong khi `Quote` đọc mà không đồng bộ, đó còn là data race. Giữ dependency bất biến thường dễ suy luận hơn. [Go Memory Model](https://go.dev/ref/mem) yêu cầu serialize dữ liệu bị nhiều goroutine đọc/ghi đồng thời.

Trong sách, `MallardDuck` được tạo với hành vi cụ thể trong constructor rồi ví dụ thay behavior bằng setter để minh họa thay đổi lúc chạy. Go có thể làm tương tự, nhưng ta cần quyết định riêng về ai sở hữu thời điểm thay đổi và có request đồng thời hay không. Khả năng của pattern không phải khuyến nghị dùng mutable setter ở mọi service.

## Một thay đổi thật làm lộ policy phạt trễ cần tách

Chương 13 của *Clean Code*, trang PDF 314–327, nối việc tìm ranh giới với Strategy bằng một ví dụ thư viện. `isLate` trước tiên được tách khỏi `checkIn`; sau đó `calculateLateFine` chuyển qua vài nơi vì method không chỉ cần số ngày trễ mà còn quyết định theo loại vật phẩm, mức phạt và chính sách khuyến khích. Tác giả nhấn mạnh phải đánh giá lại sau mỗi lần di chuyển: gọi một method trên object đang chứa dữ liệu không tự làm trách nhiệm trở nên cohesion.

Điểm mở rộng chỉ hiện ra khi yêu cầu mới cụ thể xuất hiện: thư viện muốn cho mượn puzzle và board game, đồng thời thử cách phạt khác. Sách tách phép tính khỏi luồng check-in bằng `LateStrategy`. Bản đầu vẫn chọn strategy bằng switch; bản sau gắn strategy với cấu hình từng loại `Material`, rồi để `Holding` ủy quyền phép tính. Vì vậy Strategy gom **công thức có thể thay thế**, còn mapping từ loại vật phẩm sang công thức vẫn là quyết định cấu hình cần quản lý.

Switch trong listing trang 316 là cú pháp Java cũ; tác giả cảnh báo một nhánh có thể rơi sang nhánh kế nếu thiếu `break`. Đừng bê nguyên nguy cơ đó sang Go: một `case` Go không tự chạy tiếp sang `case` sau; chỉ câu lệnh `fallthrough` viết rõ ở cuối một nhánh mới chuyển điều khiển như vậy ([Go specification](https://go.dev/ref/spec#Switch_statements)). Bài học có thể chuyển sang Go là phải làm rõ nhóm loại vật phẩm nào dùng policy nào và nhận ra khi một switch bắt đầu gom quá nhiều lý do thay đổi.

Hai công thức trong listing trang 318 là:

| Strategy | Công thức trong ví dụ | Ý nghĩa |
| --- | --- | --- |
| `DaysLateStrategy` | `dailyFine × daysLate` | Phạt tuyến tính theo số ngày trễ. |
| `ConstrainedFineStrategy` | `min(1000, 100 + dailyFine × daysLate)` | Có phí gốc 100 và tổng phạt tối đa 1000. |

Bảng vật phẩm ở trang 319 cho biết cách ví dụ chọn chính sách. Các con số là giá trị minh họa trong sách, không phải khuyến nghị biểu phí thực tế:

| Loại vật phẩm | Hạn mượn (ngày) | Mức phạt mỗi ngày | Strategy |
| --- | ---: | ---: | --- |
| `BOOK` | 21 | 10 | `DaysLateStrategy` |
| `AUDIO_CASSETTE` | 14 | 10 | `ConstrainedFineStrategy` |
| `VINYL_RECORDING` | 14 | 10 | `ConstrainedFineStrategy` |
| `MICRO_FICHE` | 7 | 200 | `ConstrainedFineStrategy` |
| `AUDIO_CD` | 7 | 100 | `ConstrainedFineStrategy` |
| `SOFTWARE_CD` | 7 | 500 | `ConstrainedFineStrategy` |
| `DVD` | 3 | 100 | `ConstrainedFineStrategy` |
| `NEW_RELEASE_DVD` | 1 | 200 | `DaysLateStrategy` |
| `BLU_RAY` | 3 | 200 | `ConstrainedFineStrategy` |
| `VIDEO_CASSETTE` | 7 | 10 | `ConstrainedFineStrategy` |

Trong Go, `Material` vẫn là dữ liệu. Hàm policy và bảng cấu hình có thể nằm trong package service/use case; đoạn mã dưới đây chỉ minh họa hai công thức. Tiền điều kiện là caller chỉ gọi chúng khi `daysLate > 0` và `dailyFine >= 0`; việc xác định vật phẩm có thực sự trễ hay không thuộc luồng check-in:

```go
type lateFinePolicy func(dailyFine, daysLate int) int

func daysLateFine(dailyFine, daysLate int) int {
    return dailyFine * daysLate
}

func constrainedFine(dailyFine, daysLate int) int {
    fine := 100 + dailyFine*daysLate
    if fine > 1000 {
        return 1000
    }
    return fine
}

type materialRule struct {
    checkoutDays int
    dailyFine    int
    lateFine     lateFinePolicy
}

var materialRules = map[string]materialRule{
    "BOOK": {checkoutDays: 21, dailyFine: 10, lateFine: daysLateFine},
    "DVD":  {checkoutDays: 3, dailyFine: 100, lateFine: constrainedFine},
}
```

Bản đồ trên được rút gọn còn hai dòng để cho thấy điểm lắp ghép; bảng phía trên ghi đủ mười loại. `materialRule` ở đây là cấu hình nội bộ của service, không phải entity/model. Một luồng có thể tính `daysLate`, tìm rule đã được xác thực, rồi gọi `rule.lateFine(rule.dailyFine, daysLate)`. Nếu thêm loại vật phẩm mới, cần một mapping; nếu thêm công thức mới, cần implementation policy và lựa chọn phù hợp. Strategy giảm số nơi chứa thuật toán, nhưng không tự xóa mọi nhánh chọn chính sách.
Đoạn mã chỉ minh họa phép tính; ứng dụng thật cần chốt đơn vị tiền, kiểm tra cấu hình và giới hạn tràn số trước khi nhân.
Trang 320–321 còn cân nhắc singleton cho mỗi Strategy hoặc dùng reflection để chọn class từ cấu hình enum, rồi kết luận không nên nhận thêm độ phức tạp đó nếu chưa cần. Bài học không phải “không bao giờ dùng reflection”; nó là phải so chi phí của cách chọn động với một bảng function đơn giản. Trong Go, map cấu hình policy thường là điểm bắt đầu dễ đọc hơn.

Có hai chi tiết nguồn cần giữ rõ khi học ví dụ. Thứ nhất, phần diễn giải trước đó trong chương nêu DVD có hạn mượn 7 ngày, còn bảng `MaterialType` trang 319 ghi `DVD(3, 100)`. Hãy xem đây là các con số minh họa không nhất quán trong sách, thay vì âm thầm trộn chúng thành một quy tắc. Thứ hai, các listing không giữ một hợp đồng duy nhất: trang 317–318 gọi `calculateFine(daysLate)` trong khi strategy giữ `fineBasis`; listing trang 321 lại gọi `calculateFine(dailyFine, daysLate)` và đồng thời mô tả các subclass không có dữ liệu. Khi triển khai, chọn một nơi duy nhất sở hữu `dailyFine` và thống nhất chữ ký của toàn bộ policy; không sao chép các đoạn rời rạc như thể chúng tạo thành một chương trình Java biên dịch được.

Trang 321 kết thúc bằng lời dẫn tới hình giải pháp; sơ đồ UML đầy đủ nằm trên trang 322. Sơ đồ cho thấy `HoldingService` phối hợp `Holding`, `MaterialType` và `LateStrategy`, còn hai class chiến lược thực thi hai công thức. Đây là cách đọc cấu trúc ủy quyền trong ví dụ, không phải bằng chứng rằng Go cần tái tạo class graph đó. Trong hệ thống này, dùng function khi mỗi policy chỉ là một phép tính; dùng interface khi caller thật sự cần hợp đồng thay thế cùng cấu hình/phụ thuộc riêng; giữ model thuần dữ liệu. Phần đánh giá feature envy và nguyên tắc chờ thay đổi thật được giải thích trong [bài cohesion và ranh giới package](/vi/notes/go/packages-cohesion-and-dependencies/).

### DegradingFineStrategy: mức phạt giảm dần theo từng ngày

Khi thư viện muốn thêm puzzle và board game cùng một policy mới, sách đưa `DegradingFineStrategy` vào `MaterialType`. Strategy này nhận mức phạt ban đầu `fineBasis` và tỷ lệ giảm `degradationRate`. Nếu mỗi ngày tiền phạt giảm theo tỷ lệ `r`, các mức cho `d` ngày là `basis`, `basis(1-r)`, `basis(1-r)^2`, …; cộng cấp số nhân cho ta:

`total = basis × (1 - (1 - r)^d) / r`

Sau đó listing làm tròn tổng bằng `Math.round`. Với `basis = 1000` và `r = 0.1`, ngày thứ nhất là 1000; hai ngày cộng lại là `1000 + 900 = 1900`; năm ngày là `1000 + 900 + 810 + 729 + 656.1`, làm tròn thành 4095. Cách tính này khác strategy “phí mỗi ngày” đơn giản ở trên: nó cộng một khoản theo từng ngày, và mỗi khoản sau giảm theo tỷ lệ.

Bản Go dưới đây là một function strategy giữ hai tham số cấu hình trong closure. Nó chỉ minh họa công thức, giả sử `fineBasis >= 0`, `0 < rate < 1` và `daysLate >= 1`; mã production cần kiểm tra điều kiện đó, xử lý rate bằng 0 nếu domain cho phép, và bảo vệ chuyển đổi/overflow:

```go
func degradingFine(fineBasis int, rate float64) func(daysLate int) int {
    return func(daysLate int) int {
        total := float64(fineBasis) *
            (1-math.Pow(1-rate, float64(daysLate))) / rate
        return int(math.Round(total))
    }
}
```

Cần import `math`. Các ca trong sách có thể viết thành bảng hành vi:

| Số ngày trễ | Expected fine |
| ---: | ---: |
| 1 | 1000 |
| 2 | 1900 |
| 5 | 4095 |

Bảng này thể hiện kết quả nhìn từ caller; nó không yêu cầu test biết công thức bên trong. Khi áp dụng top-down, ta có thể xác nhận fine qua luồng check-in trước. Chỉ kiểm tra strategy trực tiếp khi policy ấy là một khái niệm kín, ổn định, có thể tái sử dụng hoặc khó quan sát từ service. Dù đặt test ở đâu, expected value phải được tính độc lập từ yêu cầu.

Sách thêm `GAMES_AND_PUZZLES(21, new DegradingFineStrategy(500, 0.20))` vào enum hiện hữu. Tác giả thừa nhận phải sửa enum nên thêm strategy chưa đạt OCP hoàn toàn; ông đề xuất một lớp `MaterialType` đọc cấu hình từ database để thêm policy mới bằng class và dữ liệu cấu hình. Đây là trade-off có thể chọn, không phải bằng chứng database configuration luôn tốt hơn enum: nó giảm lần sửa code ở một điểm nhưng thêm schema/configuration, kiểm tra dữ liệu và vận hành.

## Function cũng có thể là một Strategy

Nếu policy chỉ cần một phép tính, một function type có thể mang hành vi mà không cần tạo type riêng cho mỗi nhánh. Go cho phép gắn method lên một kiểu function để kiểu này thỏa `FeeStrategy`:

```go
type FeeFunc func(context.Context, ShippingInput) (FeeCents, error)

func (f FeeFunc) Calculate(
    ctx context.Context,
    in ShippingInput,
) (FeeCents, error) {
    return f(ctx, in)
}

var byWeight FeeStrategy = FeeFunc(func(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    startedKilograms := 1 + (in.WeightGrams-1)/1000
    return FeeCents(startedKilograms * 180), nil
})
```

Đoạn closure ngắn minh họa cùng một hành vi; trước khi dùng trong service thật, vẫn cần kiểm tra rate và tràn số như `WeightFeePolicy` phía trên. Adapter `FeeFunc.Calculate` không thêm nghiệp vụ: nó chỉ cho function vừa với hợp đồng đặt tên.

Nếu caller chỉ cần đúng một phép gọi và không cần lưu dependency trong service, có thể nhận function trực tiếp:

```go
func QuoteOneOperation(
    ctx context.Context,
    subtotalCents int64,
    calculate func(context.Context, int64) (FeeCents, error),
) (FeeCents, error) {
    if ctx == nil {
        return 0, ErrNilContext
    }
    if calculate == nil {
        return 0, ErrMissingFeeStrategy
    }
    if subtotalCents < 0 {
        return 0, ErrInvalidShippingInput
    }
    if err := ctx.Err(); err != nil {
        return 0, err
    }
    fee, err := calculate(ctx, subtotalCents)
    if err != nil {
        return 0, fmt.Errorf("calculate shipping fee: %w", err)
    }
    if fee < 0 {
        return 0, ErrNegativeFee
    }
    return fee, nil
}
```

Ở đây chữ ký hàm đã nói rõ hành vi duy nhất cần có. Không có object policy để lưu cấu hình; nếu closure bắt một cấu hình bên ngoài, người gọi vẫn cần biết cấu hình ấy được tạo và giữ ở đâu.

| Cách biểu diễn | Hợp khi | Điều cần để ý |
| --- | --- | --- |
| Function hoặc `FeeFunc` | Một lời gọi diễn tả đủ capability; không có method/lifecycle nào khác cần gắn cùng nhau. | Closure có thể giữ cấu hình ngầm; kiểm tra nil vì function nil khi gọi sẽ panic. |
| Interface như `FeeStrategy` | Caller muốn một hợp đồng có tên để lắp nhiều implementation; policy cần giữ cấu hình hoặc phụ thuộc riêng; nhiều method thật sự thuộc cùng capability. | Tạo kiểu và bước gián tiếp; interface vẫn không nói hết ý nghĩa, tính xác định hay tác dụng phụ của kết quả. |
| Phân cấp kế thừa | Go không có class inheritance kiểu Java; cố mô phỏng nó thường che việc ai sở hữu hành vi. | Dùng interface và composition theo nhu cầu, không tạo hierarchy giả. |

Một hàm đơn lẻ cũng có thể được truyền trực tiếp mà không qua interface. Interface không mặc nhiên “xịn hơn” function; nó đáng có khi tên capability hoặc hợp đồng thay thế giúp caller hiểu hệ thống hơn. Ngược lại, closure không phải lúc nào cũng đơn giản hơn: nếu cấu hình cần quan sát, thay đổi hoặc quản lý vòng đời, một kiểu policy có field rõ ràng dễ kiểm tra hơn. Cả function lẫn interface đều là phương tiện để truyền hành vi; sự khác nhau nằm ở hợp đồng mà code cần biểu đạt.

## Lỗi, context và giới hạn của điểm thay thế

Service kiểm tra dữ liệu dùng chung; từng policy kiểm tra cấu hình riêng và điều kiện thuộc phép tính của nó. Lỗi `ErrUnknownZone` giữ nghĩa khu vực chưa được cấu hình. Lỗi từ API hãng vận chuyển được wrap với operation nhưng vẫn giữ nguyên nguyên nhân. Caller quyết định có thử lại, báo lỗi hay dừng; policy không tự đổi lỗi thành phí 0, vì 0 là mức giá hợp lệ và có thể làm mất doanh thu.

`context.Context` được truyền như tham số đầu tiên theo hợp đồng của strategy. Strategy gọi dịch vụ bên ngoài phải truyền context xuống API hỗ trợ hủy và deadline; không lưu context trong struct. Policy cục bộ có thể bỏ qua tham số này vì nó không có I/O cần hủy. Hủy context chỉ báo caller không còn chờ hoặc muốn dừng công việc hợp tác; nó không tự hoàn tác giao dịch hoặc yêu cầu đã gửi tới hãng vận chuyển. Hãy xem [bài context](/vi/notes/go/context/) khi cần theo dõi vòng đời hủy.

Strategy làm rõ một trục biến thiên nhưng có chi phí: thêm bước dispatch, một hợp đồng phải giữ ổn định và có thể phải theo dõi cấu hình ở nhiều policy. Nếu chỉ có một công thức ít khả năng thay đổi và `if` làm ý định rõ hơn, tách thêm interface có thể khiến người đọc phải nhảy file mà không giảm ripple. Nếu các nhánh thay đổi vì những lý do độc lập, cần thử policy riêng, hoặc use case cần tránh phụ thuộc hãng vận chuyển, ranh giới này có thể trả lại giá trị.

Strategy không phải code có sẵn để bê vào, và gọi tên một interface không làm nó tự thay thế được mọi thuật toán. Pattern là một cấu trúc đã được dùng để xử lý một loại áp lực thiết kế; ta vẫn phải kiểm tra hợp đồng, dữ liệu, lỗi và chi phí thật của ứng dụng.

## Tự kiểm tra: khi nào function parameter đã đủ?

Giả sử `Quote` chỉ cần gọi đúng một phép tính thuần: nhận subtotal và trả phí giao hàng. Chỉ có một nơi gọi, không có cấu hình riêng cần giữ, không gọi mạng và không cần vòng đời phụ. Có cần tạo `FeeStrategy` interface, ba struct policy và một factory ngay từ đầu không?

**Chưa cần.** Truyền một function với chữ ký rõ ràng là đủ để caller đưa thuật toán vào. Nếu yêu cầu sau đó có nhiều policy độc lập, cấu hình cần được biểu diễn rõ, hoặc các implementation trở thành một capability mà nhiều package cùng dùng, ta có căn cứ để chuyển sang interface. Bắt đầu bằng function giúp giữ ít khái niệm; đổi sang interface khi một nhu cầu cụ thể chứng minh ranh giới đó có ích. Nếu ngay từ đầu đã có ba chính sách giao hàng như ví dụ bài này, interface một method hoặc `FeeFunc` đều có thể hợp lý—quyết định dựa vào cách selection và cấu hình sống trong hệ thống, không dựa vào việc pattern có tên.

## Nguồn đối chiếu

- Robert C. Martin, *Clean Code*, 2nd ed., Chapter 13, physical PDF pp.314–327; p.321 cues the updated-solution figure; the complete UML diagram is on p.322. Read the late-policy extraction, feature envy, change-driven refactoring, all three Strategy formulas, ten existing material mappings, the new strategy configuration, its behavior examples, and footnotes 5–12. The source listings differ in fine-policy signatures and data ownership; this note calls out that inconsistency instead of treating the snippets as one compiling program.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns, Second Edition*, chương 13, PDF trang 609–616: catalog xếp Strategy vào nhóm Behavioral; phân loại này mô tả mục đích pattern, không quy định cách Go phải cài đặt nó.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns, Second Edition*, phần giới thiệu “Read Me”, PDF trang 34–35; phần mở chương 1, PDF trang 13; và thân chương 1, PDF trang 39–74: trang mở chương giới thiệu pattern như kinh nghiệm thiết kế có thể dùng lại để nhận ra và xử lý những vấn đề tương tự, không phải mã để sao chép nguyên xi. Chương 1 trình bày thay đổi trong SimUDuck, đóng gói hành vi bay/kêu, ủy quyền, thay behavior lúc chạy, Strategy và ví dụ vũ khí; sách dùng composition theo nghĩa HAS-A rộng và chủ ý rút gọn một số ví dụ Java để làm rõ ý. [Bài SOLID](/vi/notes/fundamentals/solid/) giải thích bối cảnh thay đổi và vocabulary của pattern; bài này hoàn thiện cơ chế Strategy bằng Go.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types), [function types](https://go.dev/ref/spec#Function_types) và [method sets](https://go.dev/ref/spec#Method_sets): hợp đồng interface ngầm, kiểu hàm và tập method của kiểu. [Package math](https://pkg.go.dev/math#MaxInt64) định nghĩa giới hạn `MaxInt64` dùng trong phép kiểm tra tràn.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): hướng dẫn thiết kế interface ở phía dùng, không phải quy tắc cú pháp.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) và [package context](https://pkg.go.dev/context): truyền context tường minh và dùng nó cho deadline/hủy.
- [Go Memory Model](https://go.dev/ref/mem): các truy cập đồng thời cần được serialize; tài liệu này ghi phiên bản ngày 6/6/2022.
- [Go style guide: Simplicity](https://google.github.io/styleguide/go/guide.html#simplicity): cân nhắc rõ ràng, ít cơ chế và abstraction vừa đủ; đây là hướng dẫn phong cách, không phải bảo đảm của ngôn ngữ.

---
title: "SOLID: đặt ranh giới để phần mềm dễ thay đổi"
category: "Fundamentals"
tags: ["solid", "clean-code", "design-patterns", "architecture"]
description: "Hiểu năm nguyên tắc qua một luồng thanh toán Go, từ lý do thay đổi đến hợp đồng, interface và dependency; tránh chia class máy móc."
updated: 2026-11-28
translationKey: "fundamentals/solid"
---

Một đơn hàng `O-17` cần thu `12.500` cent USD. Hôm nay hệ thống dùng cổng thanh toán A; tháng sau đội vận hành muốn thêm cổng B vì một số khách hàng ở khu vực mới không dùng được A. Nghiệp vụ đặt hàng vẫn vậy, nhưng nếu quy tắc đơn hàng, mã HTTP của nhà cung cấp, cách giải mã lỗi và gửi email cùng nằm trong một hàm, một thay đổi nhỏ có thể kéo theo nhiều phần không liên quan.

SOLID là năm câu hỏi giúp ta lần theo các ranh giới đó: phần nào đổi vì ai, điểm nào thực sự cần mở rộng, caller đang dựa vào lời hứa nào, mỗi caller cần những thao tác gì, và chính sách đang phụ thuộc vào chi tiết nào. Năm chữ cái không phải danh sách lớp bắt buộc phải tạo. Một abstraction chỉ có ích khi nó bảo vệ được một hợp đồng hoặc một hướng thay đổi có thể chỉ ra.

Chương 19 của Martin là một tuyển đoạn đã biên tập từ *Clean Architecture*, được viết như bản tham khảo nhanh chứ không thay thế phần nghiên cứu sâu hơn. Ông ví code sạch như những viên gạch được làm tốt: kiến trúc không cứu được viên gạch tệ, nhưng gạch tốt vẫn có thể được xếp thành một hệ thống rối. SOLID nói về cách tổ chức và nối các nhóm hàm/dữ liệu ở tầng thiết kế module—cao hơn một hàm riêng lẻ, thấp hơn nguyên tắc cho component và kiến trúc. Ở đây, “class” chỉ là một nhóm hàm và dữ liệu gắn với nhau; các nguyên tắc vẫn áp dụng khi hệ thống gọi nhóm đó là module hoặc package. Cấu trúc tốt ở tầng này nên chịu được thay đổi, dễ hiểu và có thể dùng lại trong hệ thống khác. Các module tốt vẫn có thể ghép thành một hệ thống tệ, nên sách tiếp tục sang nguyên tắc component và kiến trúc ở những phần sau.

Martin kể rằng ông bắt đầu gom các nguyên tắc thiết kế từ cuối thập niên 1980 khi tranh luận trên Usenet; nhóm nguyên tắc thay đổi rồi ổn định vào đầu những năm 2000. Theo câu chuyện của ông, năm 2004 Michael Feathers nhận ra rằng đổi thứ tự chữ cái đầu của năm tên viết tắt sẽ tạo thành “SOLID”. Đây là lịch sử tên gọi theo lời tác giả, không phải lý do để biến mỗi chữ thành một kiểu bắt buộc.

Hai cuốn sách dùng ví dụ Java; bài này giữ lập luận thiết kế nhưng chuyển ví dụ chính sang Go. Quy ước của repository yêu cầu model/entity/DTO chỉ giữ dữ liệu, còn business rule ở service/use case. Vì vậy `PaymentOrder` là dữ liệu; `Checkout` kiểm tra điều kiện rồi gọi một khả năng thu tiền. Đây chỉ là ranh giới xử lý khoản thu USD, không phải thanh toán hoàn chỉnh: lưu đơn, transaction database, chống gửi lặp và đối soát nằm ngoài fragment.

Các đoạn code giả định ứng dụng đã truyền vào một `PaymentCharger` hợp lệ; việc dựng SDK client, nạp cấu hình và kiểm tra dependency nil ở composition root không được triển khai trong ví dụ.

```go
package checkout

import (
	"context"
	"errors"
)

type PaymentOrder struct {
	ID          string
	AmountMinor int64 // Trong ví dụ USD này, đơn vị nhỏ nhất là cent.
	Currency    string
}

type ChargeRequest struct {
	OrderID     string
	AmountMinor int64
	Currency    string
}

type Receipt struct {
	ProviderReference string
}

var (
	ErrInvalidAmount          = errors.New("payment amount must be positive")
	ErrUnsupportedCurrency    = errors.New("currency is not supported")
	ErrPaymentDeclined        = errors.New("payment was definitively declined")
	ErrPaymentOutcomeUnknown  = errors.New("payment outcome is unknown")
)

// PaymentCharger là hợp đồng mà use case cần từ một cổng thanh toán.
type PaymentCharger interface {
	Charge(context.Context, ChargeRequest) (Receipt, error)
}

// PaymentOrder chỉ giữ dữ liệu; quy tắc xử lý thuộc Checkout.
type Checkout struct {
	charger PaymentCharger
}

func NewCheckout(charger PaymentCharger) Checkout {
	return Checkout{charger: charger}
}

func (c Checkout) Pay(ctx context.Context, order PaymentOrder) (Receipt, error) {
	if order.AmountMinor <= 0 {
		return Receipt{}, ErrInvalidAmount
	}
	if order.Currency != "USD" {
		return Receipt{}, ErrUnsupportedCurrency
	}
	return c.charger.Charge(ctx, ChargeRequest{
		OrderID:     order.ID,
		AmountMinor: order.AmountMinor,
		Currency:    order.Currency,
	})
}
```

Hợp đồng của `Charge` trong ví dụ cần được mô tả rõ ngoài chữ ký: trả `nil` cùng `Receipt` khi nhà cung cấp xác nhận khoản thu; trả `ErrPaymentDeclined` chỉ khi biết chắc khoản thu bị từ chối; trả `ErrPaymentOutcomeUnknown` khi chưa biết nhà cung cấp đã xử lý hay chưa. Adapter chuyển kiểu dữ liệu và lỗi riêng của SDK sang hợp đồng này. Go compiler có thể kiểm tra method set, nhưng không thể chứng minh một adapter diễn giải timeout hoặc kết quả thanh toán đúng ý caller.

Ta sẽ giữ cùng đơn `O-17`, cùng số tiền, cùng currency và cùng hợp đồng trong cả năm nguyên tắc. Như vậy, khi thay cổng thanh toán, ta nhìn được phần nào đổi và lời hứa nghiệp vụ nào phải được giữ.

Với input `O-17 / 12.500 USD`, hai điều kiện trong `Pay` đều qua. Nếu gateway A trả `Receipt{ProviderReference: "A-91"}` cùng `nil`, `Checkout.Pay` trả đúng receipt đó cho caller. Khi thay adapter B và nhận `B-44` theo cùng hợp đồng, caller vẫn xử lý thành công như cũ; chỉ chi tiết tích hợp thay đổi. Việc chuyển đơn sang trạng thái đã thu tiền diễn ra ở luồng nghiệp vụ lưu đơn, phần không có trong fragment này.

## S: gom những việc đổi vì cùng một lý do

**Single Responsibility Principle** không có nghĩa mỗi kiểu chỉ được có một method, và cũng không đồng nghĩa với quy tắc cấp hàm “một hàm làm một việc” dùng khi tách hàm dài. Martin lần theo cách diễn đạt từ “một lý do thay đổi”, qua “một user hoặc stakeholder”, đến “một actor”. Actor là một người hoặc nhóm người cùng cần hệ thống đổi theo một hướng; một module nên chịu trách nhiệm với một actor. Module là nhóm hàm và dữ liệu gắn kết với nhau, còn cohesion là lực giữ cùng nhau phần code phục vụ actor đó. Chẳng hạn, nhóm tài chính có thể đổi điều kiện một đơn được thu tiền; nhóm tích hợp có thể phải đổi cách ký request khi nhà cung cấp thay API. Hai yêu cầu đó không nhất thiết nên sửa cùng một khối code.

### Employee: một hàm dùng chung có thể nối hai actor

Trong ví dụ payroll của sách, `Employee` có `calculatePay`, `reportHours` và `save`. Ba hành vi lần lượt phục vụ kế toán báo cáo cho CFO, nhân sự báo cáo cho COO, và DBA báo cáo cho CTO.

| Hành vi | Actor trong ví dụ | Quy tắc họ có thể muốn đổi |
| --- | --- | --- |
| `calculatePay` | Kế toán / CFO | Cách tính lương và giờ thường |
| `reportHours` | Nhân sự / COO | Cách báo cáo giờ làm |
| `save` | DBA / CTO | Cách lưu trữ dữ liệu nhân viên |

Nguy cơ xuất hiện khi `calculatePay` và `reportHours` cùng gọi `regularHours`. CFO muốn đổi cách tính giờ không tăng ca cho payroll, nhưng nhân sự dùng cùng con số đó cho một mục đích khác. Lập trình viên kiểm tra thay đổi với nhóm kế toán rồi triển khai; báo cáo của HR vô tình đổi theo và chứa số sai. Trong câu chuyện của Martin, việc này gây thiệt hại ngân sách hàng triệu đô. Đây là ví dụ minh họa cho shared code nối hai actor, không phải một quy tắc rằng mọi đoạn trùng lặp đều cần tách.

Một cách tách trong sách tạo `PayCalculator`, `HourReporter` và `EmployeeSaver`, cùng đọc `EmployeeData` thuần dữ liệu nhưng không biết về nhau. Lợi ích là thay đổi một hành vi khó lan sang actor kia; chi phí là phải khởi tạo và theo dõi thêm ba đối tượng. `EmployeeFacade` có thể gom việc dựng và ủy quyền. Martin cũng nêu lựa chọn giữ quy tắc nghiệp vụ quan trọng nhất gần dữ liệu rồi để `Employee` làm façade cho các hành vi phụ; và ông nhắc rằng mỗi lớp phụ trách vẫn có thể chứa nhiều hàm, không phải một lớp cho mỗi hàm.

Khi chuyển ví dụ sang Go của repository này, `EmployeeData` nên là struct dữ liệu thuần. Service/use case sở hữu việc tính lương, lập báo cáo hoặc lưu dữ liệu; package khởi động ghép các thành phần cần phối hợp. Cách triển khai cụ thể có thể khác Java, nhưng câu hỏi vẫn vậy: một actor có thể đổi quy tắc của actor khác thông qua code dùng chung hay không?

`Checkout.Pay` điều phối quy tắc chấp nhận số tiền và gọi khả năng thu tiền. Nó không cần biết SDK mã hóa HTTP ra sao. Adapter của cổng thanh toán chuyển `ChargeRequest` sang định dạng nhà cung cấp, rồi đổi response và lỗi của họ về các kết quả mà use case hiểu. Nếu mẫu email đổi, phần trình bày email cũng có một lý do thay đổi riêng; không nên nhét HTML vào adapter thanh toán.

Tách ranh giới không làm mọi thay đổi chỉ chạm một file. Khi chính sách cho phép thêm currency, quy tắc trong `Checkout` và kiểm tra của nó phải đổi. SRP giúp không gom những lý do độc lập vào một nơi; nó không hứa rằng mỗi yêu cầu chỉ sửa đúng một module.

Chia quá nhỏ cũng có giá: thêm tên, dependency, bước điều hướng và chỗ cần hiểu. Nếu cùng một nhóm luôn đổi hai phần cùng lúc, chưa chắc tách chúng tạo được ranh giới hữu ích. Hãy chỉ ra ai yêu cầu thay đổi trước khi kết luận cần thêm kiểu hoặc package.

Nguyên tắc này còn xuất hiện ở tầng cao hơn: Martin gọi biến thể ở cấp component là **Common Closure Principle**; ở kiến trúc, các ranh giới có thể hình thành quanh những trục thay đổi. Phần tiếp theo của sách phát triển các ý đó; ở đây chỉ cần nhớ rằng actor hữu ích để tìm nhóm code nên thay đổi cùng nhau.

## O: mở rộng ở điểm biến thiên đã có lý do

**Open–Closed Principle** khuyến khích thêm một cách thực hiện mới mà giảm việc sửa phần chính sách đã ổn định. Martin ghi nhận Bertrand Meyer đã nêu nguyên tắc này năm 1988; footnote dẫn *Object-Oriented Software Construction*, trang 23. Với ví dụ này, nếu `Checkout` chứa `switch providerName` rồi tự dựng request cho từng SDK, mỗi cổng mới lại mở rộng nhánh đó. Một adapter mới có thể đáp ứng `PaymentCharger`, còn `Checkout.Pay` giữ nguyên luồng nghiệp vụ.

### Ví dụ báo cáo tài chính: thêm cách trình bày, giữ phép tính riêng

Martin thử nghĩ về một trang web đang trình bày bản tóm tắt tài chính có thể cuộn, trong đó số âm tô màu đỏ. Stakeholder muốn cùng dữ liệu ấy thành bản in đen trắng, có phân trang, đầu/cuối trang, nhãn cột và đặt số âm trong ngoặc. Câu hỏi không phải “có viết code mới không?”—chắc chắn cần—mà là có bao nhiêu code cũ buộc phải sửa. Một kiến trúc tốt cố giảm phần sửa không liên quan xuống mức thấp nhất, lý tưởng là gần như không có.

Sơ đồ trên trang 388 tách luồng thành dữ liệu tài chính → bộ phân tích tạo dữ liệu báo cáo → hai bộ trình bày cho web và máy in. Đây là SRP: tính dữ liệu cần báo cáo và trình bày nó là hai trách nhiệm. Sau đó, DIP giúp sắp xếp dependency giữa chúng để thêm reporter mới mà không làm phép tính đổi theo.

### Sơ đồ báo cáo: bảo vệ policy bằng hướng phụ thuộc

Sơ đồ tiếp nối ở trang 389 biến luồng báo cáo thành các component: `Controller`, `Interactor`, `Database`, cùng các cặp `Presenter`/`View` cho màn hình và bản in. Ký hiệu trong hình cần đọc đúng: `<I>` là interface, `<DS>` là cấu trúc dữ liệu, mũi tên mở biểu diễn quan hệ sử dụng, mũi tên kín biểu diễn implements hoặc kế thừa. `FinancialReportController` gửi request tới `FinancialReportGenerator` qua interface `FinancialReportRequester`; sau khi tạo dữ liệu báo cáo, Interactor gọi interface `FinancialReportPresenter` để đưa response tới presenter màn hình hoặc bản in. Generator làm việc với `FinancialEntities` qua `FinancialDataGateway`; phía database có `FinancialDataMapper` và `FinancialDatabase`. Presenter cho màn hình và bản in tạo view model tương ứng rồi đưa cho `ScreenView`/`PrintView`; các view cụ thể là web và PDF. Cấu trúc này tách phép tính và dữ liệu nghiệp vụ khỏi cách người dùng xem hoặc in báo cáo. Mũi tên là **phụ thuộc mã nguồn**: nếu A trỏ tới B, mã A nhắc đến tên B; B không cần biết A tồn tại. Đây không nhất thiết là hướng gọi hàm lúc chạy.

Các ranh giới component chỉ bị vượt qua theo một hướng. Mũi tên hướng về component cần được bảo vệ khỏi thay đổi: nếu A cần ổn định trước thay đổi ở B, thì B phụ thuộc vào A. `Interactor` chứa business rules và policy mức cao nhất nên được bảo vệ khỏi thay đổi của database, controller, presenter và view. `Controller` vẫn có thể là phần trung tâm đối với presenter/view; presenter lại ổn định hơn view. Ta có một thứ bậc: policy trung tâm ở trên, chi tiết trình bày và lưu trữ ở ngoài.

Một số interface trong sơ đồ giải quyết hai vấn đề khác nhau. `FinancialDataGateway` đảo chiều phụ thuộc vốn sẽ đi từ `Interactor` sang database; `FinancialReportPresenter` và các interface của view tạo các biên tương tự. Còn `FinancialReportRequester` chủ yếu giấu nội bộ `Interactor` khỏi `Controller`. Nếu bỏ nó, controller có thể bị phụ thuộc bắc cầu vào `FinancialEntities`, dù không dùng trực tiếp. Đó là lý do khác với dependency inversion: **đảo chiều** bảo vệ policy khỏi chi tiết; **information hiding** ngăn caller biết những thứ nó không cần. Martin nối loại phụ thuộc thừa này tới ISP và Common Reuse Principle (CRP).

Khi áp dụng vào Go, interface có thể do package use case khai báo để mô tả khả năng nó cần; adapter database và presenter implement hợp đồng đó; package khởi động nối các thành phần. Đây là bản chuyển ý tưởng, không phải yêu cầu tạo đủ component hoặc interface giống sơ đồ Java. Câu hỏi là thay đổi nào cần cô lập, ai cần biết hợp đồng nào, và chiều import hiện tại có giữ policy độc lập không. Kết luận OCP của chương: phân hoạch chức năng theo cách, lý do và thời điểm thay đổi, rồi sắp component thành thứ bậc để component mức cao ít bị thay đổi mức thấp kéo theo.

```go
// Giả sử adapter đã được dựng với cấu hình của ứng dụng.
// Package ghép ứng dụng chọn adapter cụ thể khi khởi động.
checkout := NewCheckout(primaryGatewayAdapter)
```

Khi cấu hình chuyển sang adapter B, composition root đổi đối tượng được truyền vào. Use case vẫn kiểm tra số tiền và currency như cũ. Đây là phần mở rộng được bảo vệ; cấu hình khởi động đương nhiên vẫn phải biết adapter cụ thể nào được dùng.

OCP không có nghĩa không bao giờ sửa code đã có. Nếu sản phẩm bắt đầu hỗ trợ EUR, chính sách hiện giới hạn USD cần được sửa có chủ ý; nếu kết quả thu tiền có thêm trạng thái đang chờ, hợp đồng cũng phải xem lại. Hãy mở rộng tại biến thiên dự kiến sẽ lặp lại, không tạo plugin cho mọi `if`. Interface chỉ đáng giữ khi nó bảo vệ một thay đổi thật và không làm lời gọi khó theo dõi hơn.

Một adapter duy nhất hôm nay không tự động có nghĩa interface là thừa; có thể use case cần một biên ổn định để không phụ thuộc SDK. Ngược lại, dự đoán “sau này chắc có adapter thứ hai” cũng chưa đủ để thêm abstraction. Hãy nêu thay đổi mà biên này giúp khoanh vùng cùng chi phí nó tạo ra.

Chương 3 của *Clean Code* lần theo quyết định này qua ví dụ thuê phòng: trước tiên gom giá và thuế ổn định vào dữ liệu `enum` để giảm các nhánh cần sửa; sau đó chuyển các loại mặt hàng và bonus sang hợp đồng `CatalogItem`/`Bonus` cùng implementation cụ thể. Các trang 86–90 làm rõ điểm mở rộng ấy: phòng được giảm giá 10% khi thuê đúng năm ngày, còn `CookieBonus` chỉ thêm cookies khi đơn có cả phòng lớn lẫn coffee thuê năm ngày. `RentalOrder` ít phải biết từng loại, nhưng `RentalItem` vẫn là dữ liệu chung có thể kéo nhiều phần vào thay đổi. Xem [bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) để theo dõi sơ đồ, cách lắp test và chi phí của ví dụ Java. Đây là một cách đáp ứng biến thiên đã được dự đoán trong bối cảnh sách, không phải lý do thêm plugin cho mọi nhánh Go.

## L: thay implementation mà không làm caller hiểu sai

**Liskov Substitution Principle** hỏi một implementation mới có giữ các điều caller được phép dựa vào không. Barbara Liskov nêu thuộc tính thay thế năm 1988: nếu đổi một đối tượng của kiểu cha bằng đối tượng kiểu con mà hành vi chương trình dùng kiểu cha không đổi, kiểu con mới thực sự thay thế được kiểu cha. Ví dụ `License` có `calcFee`; `PersonalLicense` và `BusinessLicense` dùng cách tính khác nhau nhưng `Billing` không cần biết loại nào đang chạy. Chữ ký `Charge(...) (Receipt, error)` giống nhau chưa đủ: hai adapter còn phải hiểu cùng đơn vị tiền, cùng ý nghĩa của `Receipt`, và cùng ranh giới giữa bị từ chối với chưa biết kết quả.

| Input của O-17 | Gateway A | Gateway B thay thế được khi… |
| --- | --- | --- |
| `12.500` cent, `USD` | Trả receipt khi xác nhận khoản thu | Nó cũng trả receipt theo cùng điều kiện xác nhận |
| Số tiền bằng 0 | Use case từ chối trước khi gọi gateway | Gateway B không được đòi caller bỏ qua kiểm tra này |
| Nhà cung cấp từ chối chắc chắn | Trả `ErrPaymentDeclined` | Gateway B giữ nguyên ý nghĩa lỗi từ chối |
| Request timeout, chưa rõ đã thu chưa | Trả `ErrPaymentOutcomeUnknown` | Gateway B không được đổi trạng thái chưa rõ thành “đã thất bại chắc chắn” |

Giả sử gateway B chỉ hỗ trợ chuyển khoản và trả “đã nhận yêu cầu, đang chờ tiền vào”. Nếu caller hiểu `nil` là khoản thu đã được xác nhận, adapter B không thể trả `nil` như thể đã hoàn tất. Chuyển khoản cần một luồng có trạng thái `pending`, callback hoặc đối soát riêng. Ép hai cách thu khác ngữ nghĩa vào cùng hợp đồng sẽ làm caller xử lý sai.

LSP không cấm subtype báo lỗi. Nó yêu cầu lỗi và điều kiện đầu vào không phá lời hứa trước đó. Hợp đồng nên ghi được: khi nào lời gọi thành công, khi nào chắc chắn thất bại, khi nào kết quả còn mơ hồ và dữ liệu nào không được đổi. Với khoản thu thật, không được xem timeout là bằng chứng rằng giao dịch chưa xảy ra; chính sách retry và idempotency cần được thiết kế ở một phạm vi riêng.

Tương tự, một interface repository chung không làm MySQL và PostgreSQL có cùng kiểu dữ liệu, ngữ nghĩa transaction hay hành vi lỗi. Hợp đồng chỉ che được khác biệt mà nó mô tả; tính năng đặc thù vẫn có thể cần đường xử lý riêng.

Hình chữ nhật/hình vuông trong sách cho thấy vì sao quan hệ kế thừa không tự chứng minh được khả năng thay thế. `Rectangle` cho phép đổi chiều rộng và chiều cao độc lập; `Square` phải đổi cả hai cùng lúc. Caller đặt rộng 5, cao 2 rồi mong diện tích bằng 10. Nếu đối tượng thực tế là `Square`, đặt rộng 5 rồi cao 2 sẽ làm cả hai cạnh thành 2; diện tích là 4 chứ không phải 10, nên assertion sai. Caller phải thêm `if` để hỏi có phải hình vuông không; lúc đó hành vi caller phụ thuộc loại cụ thể, và phần code ấy lại cần sửa khi xuất hiện subtype khác. Vì vậy Martin gọi vi phạm LSP là một vi phạm OCP tiềm ẩn.

Sách mở rộng LSP ra khỏi kế thừa: nó áp dụng cho interface và implementation, kể cả nhiều service cùng công bố một REST API. Ví dụ hãng taxi có thể bất đồng về ý nghĩa của trường `destination`; khi Acme gửi `dest`, aggregator không thể lắp dịch vụ đó như thể nó tuân thủ cùng hợp đồng. Thêm `if` theo hostname (`acme.com`) làm chính sách dispatch biết chi tiết nhà cung cấp. Martin còn cảnh báo nhúng tên hãng trực tiếp vào code có thể gây lỗi khó truy vết và rủi ro bảo mật. Dùng tên thương hiệu làm khóa cũng mong manh nếu doanh nghiệp đổi tên hoặc hệ thống được hợp nhất.

Bảng trong sách minh họa hai hợp đồng URI: Acme dùng trường `dest`, các hãng còn lại dùng `destination`.

| URI của hãng | Mẫu dispatch trong ví dụ |
| --- | --- |
| `Acme.com` | `/pickupAddress/%s/pickupTime/%s/dest/%s` |
| Hãng khác (`*.*`) | `/pickupAddress/%s/pickupTime/%s/destination/%s` |

Câu chuyện của sách cho thấy chi phí có thể phình ra: nó đề xuất đưa quy tắc dispatch vào cấu hình được tra theo URI, với một mẫu cho Acme và một mẫu mặc định cho các hãng khác. Việc này loại nhánh hard-code khỏi caller nhưng thêm database cấu hình, cơ chế chọn quy tắc và chỗ vận hành cần bảo trì. Bài học không phải “mọi khác biệt đều cần một framework”; trước hết hãy thống nhất và kiểm tra contract. Nếu một adapter bắt buộc dùng tên trường khác, chuyển đổi tại adapter là đủ khi ngữ nghĩa tương đương. Nếu các service thực sự khác ngữ nghĩa, biểu diễn khác biệt đó trong hợp đồng thay vì giả vờ chúng thay thế nhau.

## I: mỗi caller chỉ phụ thuộc khả năng nó dùng

**Interface Segregation Principle** nhìn interface từ phía client. Ví dụ mở đầu của sách có ba user chỉ gọi lần lượt `op1`, `op2`, `op3` trên cùng `OPS`. Trong ngôn ngữ như C++, mã `User1` vẫn phụ thuộc khai báo của `op2` và `op3`; sửa source của `op2` có thể buộc User1 compile và deploy lại dù nó không gọi thao tác đó. Chú thích của Martin nói Java/C# tinh tế hơn: compiler theo dõi khai báo thay đổi chứ không chỉ ngày sửa file. Bài học chung là phụ thuộc không dùng có thể làm thay đổi lan rộng; phần kế tiếp của ví dụ sẽ tách các operation theo client.

Trong luồng này, `Checkout` chỉ cần thu tiền nên `PaymentCharger` chỉ công khai `Charge`. Nó không cần buộc mọi adapter còn phải cài `Refund`, `Reconcile` hay `CloseBatch` nếu use case này không gọi những thao tác đó.

Hoàn tiền có thể cần một capability khác; đối soát có thể cần một reader riêng. Một nhà cung cấp có thể đáp ứng nhiều interface, nhưng use case thu tiền không vì thế phải phụ thuộc vào tất cả khả năng của nhà cung cấp. Ngược lại, nếu hai method luôn được một nhóm caller dùng như một hợp đồng thống nhất, tách chúng chỉ để interface “nhỏ nhất có thể” có thể khiến quan hệ khó đọc.

Go kiểm tra interface theo method set: kiểu có các method cần thiết thì thỏa interface, không phải khai báo `implements`. Vì vậy package gọi thường là nơi hợp lý để mô tả capability nó cần; adapter có thể đáp ứng capability đó mà không buộc use case nhập package SDK. Đây là quy tắc ngôn ngữ và một hướng tổ chức thường hữu ích, không phải yêu cầu mọi interface đều chỉ có đúng một method. [Bài interface Go](/vi/notes/go/interfaces/) giải thích method set và nơi đặt interface sâu hơn.

### Tách operation theo từng caller

Sơ đồ ở trang 397 biến `OPS` thành ba hợp đồng nhỏ: `U1Ops` chỉ công khai `op1`, `U2Ops` chỉ `op2`, `U3Ops` chỉ `op3`; `OPS` có thể implement cả ba. `User1` giờ biên dịch với `U1Ops`, không phụ thuộc tên `OPS` hay các operation còn lại. Thay `op2` không còn buộc User1 build/deploy lại nếu hợp đồng `U1Ops` không đổi.

Martin phân biệt tác động theo ngôn ngữ. Trong C++, các khai báo được include tạo dependency source và có thể kéo theo compile/deploy; trong Java/C#, compiler theo dõi từng khai báo nên một đổi implementation không nhất thiết tác động client nếu declaration giữ nguyên. Với Ruby/Python, interface được suy ra lúc chạy thay vì khai báo source; Martin xem việc thiếu dependency khai báo này là một lý do khiến hệ thống dynamic ít coupling source hơn. Đó là nhận xét về dependency và vòng build, không có nghĩa chương trình dynamic không có contract hay không thể lỗi khi chạy.

Từ ví dụ đó, ISP không chỉ là quy tắc “interface ít method”. Câu hỏi sâu hơn là một module có mang theo capability, dependency hoặc rủi ro mà caller không cần hay không.

### Đừng kéo theo dependency mình không cần

Martin mở rộng ISP từ operation sang module. Giả sử hệ thống `S` dùng framework `F`, còn `F` gắn với database `D`. Nếu `D` có feature mà `F` không dùng, đổi feature ấy vẫn có thể buộc `F` rồi `S` redeploy; lỗi của feature cũng có thể lan qua framework tới hệ thống. Dependency không cần thiết vì thế có thể mang theo baggage về lịch phát hành lẫn failure.

Câu chốt của tác giả là: **đừng phụ thuộc vào thứ mình không cần**. Đây là cầu nối từ ISP sang Common Reuse Principle (CRP), được phát triển ở Chương 20. Khi chọn thư viện hoặc package, hãy hỏi không chỉ “API có thao tác thừa không?” mà còn “module này kéo theo những dependency, thay đổi và failure nào mà use case của tôi không dùng?”

## D: chính sách không phụ thuộc SDK cụ thể

Chương mở đầu DIP bằng lời nhắc của James Grenning: nên dựa vào thứ ta kiểm soát, thay vì để thứ ngoài tầm kiểm soát chi phối mình. **Dependency Inversion Principle** nói về hướng phụ thuộc trong mã nguồn: chính sách ổn định không nên nhập trực tiếp chi tiết dễ đổi. `Checkout` nhận `PaymentCharger`; adapter phụ thuộc vào kiểu request/receipt của ứng dụng rồi gọi SDK bên ngoài. Gói khởi động ứng dụng nhìn thấy cả hai phía và nối chúng lại.

Ở runtime, lời gọi vẫn đi từ `Checkout` sang adapter rồi tới SDK. “Đảo ngược dependency” không có nghĩa luồng gọi lúc chạy phải đi ngược. Điều được đảo là quan hệ biên dịch và quyền định nghĩa hợp đồng: nghiệp vụ không phải biết tên SDK để mô tả khả năng nó cần.

`NewCheckout(primaryGatewayAdapter)` là **Dependency Injection**: caller cung cấp dependency cho use case. DI là kỹ thuật truyền đối tượng; nó không tự làm thiết kế tuân theo DIP. Nếu interface chỉ bọc SDK mà không bảo vệ hợp đồng hoặc hướng thay đổi có lý do, ta chỉ tạo thêm một lớp gián tiếp.

### Từ flow of control tới dependency inversion

Martin mô tả rằng trong các chương trình thập niên 1960–1970, mã nguồn phụ thuộc thường đi cùng hướng với flow of control: module cấp cao gọi module cấp thấp nên cũng nhập tên module thấp hơn. Interface đa hình cho phép tách hai hướng: `HL1` vẫn gọi hàm `f` do `ML1` thực hiện, nhưng lời gọi đi qua interface `I`; mã `ML1` implement `I`, nên dependency source chạy từ chi tiết lên abstraction, ngược với flow lúc chạy. Nhờ vậy, nơi gọi không phải nhập trực tiếp module triển khai. Martin xem khả năng đổi hướng một dependency có vấn đề bằng cách đặt interface vào giữa là quyền kiểm soát quan trọng của người thiết kế.

Trong ví dụ plug-in, `BusinessRules` khai báo abstraction; cả `UI` và `Database` phụ thuộc vào, rồi implement, các interface ở phía policy. Các mũi tên source-code hướng từ module cấp thấp tới module cấp cao. Martin cho rằng thiết kế linh hoạt thường để dependency tham chiếu abstraction thay vì concretion. Quy tắc này cũng áp dụng với Ruby và Python, dù ở ngôn ngữ dynamic khó xác định module nào là concrete hơn; trong ngữ cảnh này, đó là module trực tiếp cài các hàm được gọi. Với Go, cách dịch tự nhiên là package use case định nghĩa interface caller cần, package adapter implement interface đó, còn package khởi động ghép hai bên. Mã chạy vẫn gọi adapter như bình thường; chỉ chiều biên dịch/import là hướng về policy.

### Abstraction ổn định, concretion dễ biến động

Mỗi khi hợp đồng của một interface thay đổi, các implementation theo interface đó cũng phải được cập nhật; ngược lại, đổi nội bộ implementation thường không buộc sửa interface. Vì vậy interface thường ít biến động hơn implementation. Người thiết kế cố giữ hợp đồng ổn định và thêm khả năng ở implementation khi không cần bắt caller đổi. Martin lấy `String` và các facility nền tảng làm ví dụ concretion ổn định mà ta có thể phụ thuộc; điều cần dè chừng là concretion đang được phát triển và đổi thường xuyên. Đây không phải luật “không bao giờ import kiểu cụ thể”.

Bốn cảnh báo ông nêu có thể đọc như một bộ câu hỏi khi code đổi:

1. Có đang tham chiếu trực tiếp tới class/module cụ thể hay đổi thường xuyên, trong khi caller có thể dựa vào abstraction ổn định không?
2. Có đang kế thừa từ một concretion biến động, tạo dependency chặt hơn composition hoặc hợp đồng không?
3. Có đang override hàm cụ thể mà implementation lại dựa vào chi tiết cha, khiến dependency vẫn bị kéo theo không?
4. Có để tên một concretion biến động xuất hiện trong policy cấp cao không?

Đây là cảnh báo để cân nhắc, không phải luật cấm tuyệt đối. Martin nói tuân theo máy móc có thể làm bùng nổ interface không ai cần; bỏ qua hoàn toàn có thể khiến code cứng và rối. Thêm abstraction dần theo nhu cầu thay đổi thật, và dùng test suite đáng tin để kiểm tra việc đảo dependency an toàn hơn.

### Factory đặt dependency tạo object ở đâu?

Khởi tạo concretion tự nó tạo dependency source: muốn gọi constructor thì mã phải biết kiểu cụ thể. Khi policy cần dùng `Service` nhưng không nên biết `ConcreteImpl`, ví dụ Java của sách đặt `ServiceFactory` với `makeSvc()`. Ứng dụng gọi factory interface; `ServiceFactoryImpl` tạo `ConcreteImpl` và trả về dưới dạng `Service`. Footnote dẫn mẫu Abstract Factory của GoF (1995). Sách lưu ý việc tránh phụ thuộc concretion có thể khiến ứng dụng cần một abstraction để tạo object, thường là Abstract Factory trong ví dụ Java. Factory có ích khi nó cô lập quyết định tạo implementation; nếu composition root đã biết adapter cụ thể lúc khởi động, một constructor/factory function bình thường có thể đủ.

Đường cong trong sơ đồ là architectural boundary giữa abstract và concrete. Mọi dependency mã nguồn đi qua biên về phía abstraction; flow of control lúc chạy đi chiều ngược lại. Mã concrete vẫn có dependency cần thiết, nên sách gom chúng vào một số component triển khai nhỏ—thường có `main`/composition root—thay vì để chúng rải trong policy. Ví dụ sách đặt `ServiceFactoryImpl` trong `main` và lưu interface vào global; footnote 6 nhắc `main` là hàm được hệ điều hành gọi khi ứng dụng bắt đầu chạy. Với Go của repository này, nên đọc phần đó như sơ đồ vai trò: package khởi động tạo concrete adapter rồi truyền rõ ràng vào service/use case. Không cần sao chép global state.

Martin nối đường cong này với “Dependency Rule” của các chương kiến trúc sau: ranh giới có thể đổi hình, nhưng source dependency vẫn hướng vào phía trừu tượng/chính sách.

Ở sơ đồ kiến trúc Chương 3 của *Clean Code*, các mũi tên qua biên giữa chi tiết cấp thấp và policy cấp cao đều hướng về policy. Tuy nhiên, `RentalItem` vẫn là kiểu dữ liệu cụ thể mà nhiều module hiểu; tác giả ghi nhận rằng thay đổi nó có thể kéo cả hệ thống vào recompilation và để vấn đề đó lại sau. Trang 94 gọi hai component là independently deployable khi mỗi component nằm trong JAR riêng, nhưng lời hứa đó không xóa coupling từ dữ liệu chung. Trang 95 cũng nhắc thêm module/indirection làm tăng cognitive price và có thể thêm chi phí dispatch; đây là trade-off của ví dụ Java, không phải khẳng định hiệu năng Go. Vì vậy DIP khoanh vùng được một số thay đổi, chứ không xóa mọi coupling hay chi phí. [Bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) phân tích sơ đồ ấy cùng giới hạn của ví dụ Java.

Điều này cũng cho thấy nguyên tắc “program to an interface” của Head First không phải mệnh lệnh tạo interface cho mọi giá trị. Trong Java, sách dùng kiểu interface/supertype để caller không khóa vào class cụ thể. Trong Go, interface mô tả tập method và được thỏa mãn ngầm; hãy để phía dùng khai báo đúng capability cần. Điểm chung là caller phụ thuộc vào hành vi được hứa, không phụ thuộc chi tiết triển khai.

## Những nguyên tắc thiết kế đứng phía sau SOLID

Chương đầu *Head First Design Patterns* bắt đầu bằng một thay đổi nhỏ: thêm `fly()` vào lớp `Duck` khiến vịt cao su cũng bay. Sửa lớp cha có vẻ cục bộ nhưng ảnh hưởng lan sang lớp con vốn không nên có hành vi ấy. Chỉ thêm `Flyable` lại có thể làm mỗi kiểu bay phải lặp code. Ví dụ đó dẫn tới một nguyên tắc hữu ích: xác định phần hay thay đổi, rồi tách nó khỏi phần ổn định.

Ba ý trong chương đó liên hệ với SOLID nhưng không đồng nhất với nó:

- **Tách phần biến thiên:** chính sách nào ổn định thì để caller/use case giữ; cách nói chuyện với từng cổng thanh toán nằm ở adapter.
- **Dựa vào một supertype:** caller biết khả năng cần, còn kiểu cụ thể có thể thay đổi. Trong Go, supertype ở ví dụ này là interface nhỏ `PaymentCharger`, được thỏa mãn ngầm.
- **Ưu tiên composition khi phù hợp:** `Checkout` *có* một `PaymentCharger`; nó không kế thừa từ SDK hay adapter. Ghép dependency bằng field giúp lựa chọn implementation tại composition root.

Ví dụ con vịt cho thấy cả chi phí của những cách sửa đầu tiên. Đưa `fly()` lên lớp cha khiến vịt cao su bay; ghi đè method để vô hiệu hóa cho vịt cao su và vịt mồi lại làm mỗi subclass phải tự biết ngoại lệ. Tách `Flyable` sửa được nhóm kiểu nào được phép bay, nhưng interface Java không tự cung cấp phần code bay dùng chung. Nếu hàng chục lớp lặp cùng hành vi, một thay đổi lại phải tìm và sửa nhiều nơi; ta còn khó nhìn hết hành vi của từng kiểu và khó đổi hành vi theo instance lúc chạy. Câu đố về nhân vật đổi vũ khí trong chương dùng cùng ý HAS-A: nhân vật giữ capability đang dùng, thay vì giả vờ mọi nhân vật là một loại vũ khí. Phần cài đặt Strategy và trace thay hành vi được dành cho bài riêng.

Head First tiếp tục dùng chính ý đó để xây **Strategy**: một nhóm thuật toán được đóng gói và có thể thay thế cho nhau. Khi ứng dụng cần đổi hành vi lúc chạy, object đang dùng có thể nhận implementation khác; điều đó không đồng nghĩa mọi service Go nên có setter thay dependency sau khi khởi động. Ta chọn composition và thời điểm cấu hình theo yêu cầu thật của luồng gọi. Một pattern không phải thư viện hay framework có sẵn code để nối vào ứng dụng; nó mô tả một cấu trúc giải quyết một nhóm vấn đề và nhóm phải điều chỉnh cấu trúc đó cho hợp đồng của mình. Thư viện và framework cung cấp implementation cụ thể để ghép vào chương trình; đôi khi chính chúng dùng pattern bên trong, nên biết pattern cũng giúp ta hiểu cách API của chúng được tổ chức. Những cách thiết kế linh hoạt không phải lúc nào cũng hiển nhiên: pattern là kinh nghiệm được đúc kết từ việc giải quyết vấn đề, chứ không phải công thức giúp bỏ qua suy nghĩ. Tên pattern tạo từ vựng chung. Chẳng hạn, nói “dùng Strategy” không chỉ nêu tên: nó gợi ra việc đóng gói hành vi thành những implementation riêng có thể mở rộng hoặc thay lúc chạy. Khi cả nhóm cùng hiểu các phẩm chất, đặc điểm và ràng buộc ấy, họ có thể trao đổi nhanh hơn ở tầng thiết kế, giảm hiểu lầm và giúp người mới học từ kinh nghiệm của đồng đội. Nhưng OOP cơ bản và tên pattern đều không tự bảo đảm thiết kế tốt: người thiết kế vẫn phải xét bối cảnh, giới hạn và chi phí. Gọi mọi hàm nhỏ là pattern là “pattern fever”, không phải dùng SOLID có căn cứ.

Ở cuối phần mở đầu, sách yêu cầu tự liệt kê nguyên nhân khiến code phải đổi và gợi ý hai tình huống: người dùng muốn chức năng mới; công ty chuyển sang nhà cung cấp database khác hoặc nhận dữ liệu từ một nhà cung cấp khác dùng định dạng khác. Những nguồn thay đổi khác cũng thường gặp: giao thức và công nghệ đổi, hoặc sau khi hiểu hệ thống rõ hơn, nhóm muốn thay cách làm. Không có thiết kế nào loại bỏ nhu cầu thay đổi; ranh giới tốt chỉ giảm những phần không liên quan bị kéo vào cùng một lần sửa.

## Dùng SOLID như câu hỏi khi có thay đổi

| Dấu hiệu trong luồng thanh toán | Câu hỏi cần đặt |
| --- | --- |
| Quy tắc số tiền và mã HTTP của SDK đổi cùng nhau | Hai lý do thay đổi độc lập có đang bị buộc chung không? |
| Mỗi gateway mới thêm một nhánh vào `Checkout` | Đâu là biến thiên dự kiến sẽ lặp lại, và interface có thật sự giữ use case ổn định không? |
| Đổi gateway làm kết quả `pending` bị coi như đã thu xong | Implementation mới có giữ hợp đồng về trạng thái và lỗi không? |
| Use case phải cài `Refund` dù nó chỉ gọi `Charge` | Interface có chứa thao tác mà caller không cần không? |
| `Checkout` phải import SDK để tạo client | Chính sách có phụ thuộc vào chi tiết hay nhận capability từ composition root? |

**Tự kiểm tra.** Gateway B chỉ nhận yêu cầu chuyển khoản và trả trạng thái `pending`; hiện caller coi receipt thành công là khoản thu đã được xác nhận. Có thể cắm B vào `PaymentCharger` rồi giữ nguyên use case không?

Không, nếu adapter biến `pending` thành receipt thành công thì caller nhận một lời hứa sai. B cần hợp đồng hoặc use case có trạng thái chờ và đường xác nhận sau đó. Ta giữ được hành vi của gateway A bằng cách từ chối ép B vào cùng abstraction; thêm interface không làm khác biệt nghiệp vụ biến mất.

[Bài OOP](/vi/notes/fundamentals/oop/) giải thích object, data structure và hợp đồng hành vi; phần interface Go ở trên dẫn tới bài đi sâu vào method set và interface phía caller.

## Nguồn đối chiếu

- Robert C. Martin, *Clean Code, Second Edition*, chương 19, “The SOLID Principles”, PDF trang 381–404: mục tiêu thiết kế tầng module, SRP theo actor và ví dụ payroll, OCP qua ví dụ financial report, LSP, ISP và DIP. Chương này là tuyển đoạn rút gọn từ *Clean Architecture*; footnote p.383 nêu [PPP02] và bài “Principles of OOD” để đọc thêm, còn footnote p.387 dẫn *Object-Oriented Software Construction*, p.23, cho phát biểu OCP của Bertrand Meyer.
- Barbara Liskov, “Data Abstraction and Hierarchy,” *ACM SIGPLAN Notices* 23, no. 5 (tháng 5 năm 1988): 17–34; được dẫn trong Martin, *Clean Code*, ấn bản 2, trang 393.
- Robert C. Martin, *Clean Code, Second Edition*, chương 3, PDF trang 70–90: tiến trình giảm các `switch` lặp, tách policy khỏi `CatalogItem`/`Bonus`, sơ đồ kiến trúc với dependency hướng về policy cấp cao, và các implementation giảm giá/bonus cụ thể. Ví dụ Java này minh họa OCP/DIP cùng cái giá còn lại của dữ liệu dùng chung; phần giải thích theo Go và test wiring trang 91–93 nằm trong [bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/).
- Erich Gamma, Richard Helm, Ralph Johnson và John Vlissides, *Design Patterns: Elements of Reusable Object-Oriented Software* (1995), tài liệu GoF được Clean Code 2e trang 403 dẫn cho Abstract Factory.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns, Second Edition*, chương 1, PDF trang 39–74: thay đổi trong SimUDuck, đóng gói phần biến thiên, lập trình với supertype, composition, Strategy và từ vựng pattern. Phần code Strategy đầy đủ được dành cho bài riêng.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types) và [method sets](https://go.dev/ref/spec#Method_sets): quy tắc interface và method set của ngôn ngữ.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): gợi ý đặt interface ở package dùng nó; đây là hướng dẫn review, không phải quy tắc cú pháp.

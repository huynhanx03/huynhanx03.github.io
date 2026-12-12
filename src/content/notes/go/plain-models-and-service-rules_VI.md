---
title: "Model dữ liệu và nơi đặt quy tắc nghiệp vụ"
category: "Go"
tags: ["golang", "models", "services", "validation", "state-transitions"]
description: "Tách dữ liệu khỏi quyết định nghiệp vụ trong Go: theo request qua validation, invariant, transaction và chuyển trạng thái mà không giấu quy tắc trong model, mapper hay repository."
updated: 2026-11-28
translationKey: "go/plain-models-and-service-rules"
---

Một đơn hàng đang ở trạng thái `pending`, khách muốn xác nhận và kho còn đủ hàng. Nếu request đến qua HTTP, ta có thể kiểm tra mọi thứ trong handler. Nhưng ngày mai một worker cũng cần xác nhận đơn; nếu worker gọi thẳng service khác, kiểm tra ở handler không còn bảo vệ được quy tắc. Ta cần một nơi mà mọi lối vào đều phải đi qua trước khi thay đổi dữ liệu.

Bài này theo một yêu cầu xác nhận đơn từ lúc nhận payload đến khi giữ hàng và đổi trạng thái. Trọng tâm là giữ model/entity/DTO ở dạng plain data, còn validation nghiệp vụ, invariant và chuyển trạng thái thuộc service hoặc use case theo quy ước của repository này. Các ví dụ là minh họa dựa trên giả định được nêu, chưa chạy. Bạn nên biết [struct và dữ liệu nó lưu](/vi/notes/go/structs/), [hàm và error](/vi/notes/go/functions/), [cách diễn đạt dependency bằng interface](/vi/notes/go/interfaces/), và [hướng phụ thuộc giữa package](/vi/notes/go/packages-cohesion-and-dependencies/).

## Dữ liệu mô tả; service quyết định điều gì được làm

Một struct như `Order` có thể giữ mã đơn, trạng thái, mã hàng và số lượng. Những field đó mô tả một trạng thái dữ liệu; tự chúng chưa trả lời được câu hỏi “đơn này có được xác nhận không?”. Câu trả lời phụ thuộc vào quy tắc như đơn đang ở trạng thái nào, số lượng có hợp lệ không và kho còn hàng không. Trong hệ thống này, code kiểm tra các điều kiện ấy nằm ở service/use case, không nằm trong method của `Order`.

Đây là quy ước kiến trúc của repository, không phải giới hạn của Go. Go cho phép khai báo method trên kiểu do package sở hữu. *Clean Code* Ch.12 mô tả hai cách tổ chức đối lập: object che giấu dữ liệu và bộc lộ hành vi; data structure bộc lộ dữ liệu để các hàm bên ngoài xử lý. Mỗi cách làm một hướng thay đổi dễ hơn:

| Cách tổ chức | Dễ thêm hơn | Tốn công hơn |
| --- | --- | --- |
| Object giữ state riêng và cung cấp hành vi | Kiểu dữ liệu mới mà các hành vi cũ có thể gọi qua hợp đồng chung | Hành vi mới phải được bổ sung ở những object liên quan |
| Data structure giữ field và procedure/service xử lý | Hành vi mới áp dụng lên dữ liệu hiện có | Kiểu dữ liệu mới có thể đòi sửa những procedure đang phân nhánh theo kiểu |

Không có lựa chọn thắng trong mọi hệ thống. Ta hỏi loại thay đổi nào thường đến: thêm loại dữ liệu hay thêm quy tắc lên dữ liệu đang có? Sách dùng ví dụ hình học: nếu thêm hình mới, một thiết kế nhiều `switch` phải cập nhật các nhánh liên quan; nếu thêm phép tính mới, procedure tập trung có thể thêm một hàm mà không sửa các cấu trúc dữ liệu. Thiết kế hướng object đảo chiều chi phí đó. Đây là cách suy nghĩ về độ biến động, không phải lệnh thay mọi `switch` bằng interface.

*Clean Code* gọi đây là sự bất đối xứng giữa data và object: thiết kế hướng object thường dễ thêm kiểu dữ liệu hơn, còn thiết kế thủ tục thường dễ thêm hàm hơn. Trộn hai cách mà không chọn ranh giới có thể tạo **hybrid**: field được mở cho caller sửa trực tiếp nhưng method lại ngầm giả định rằng trạng thái luôn đi qua một quy trình. Caller có thể lách invariant, còn người đọc không biết đâu là hợp đồng thật. Ở đây struct là data-only có chủ ý; service thể hiện quy trình.

**Data abstraction** cũng không chỉ là giấu field rồi mở một getter tương ứng. Một abstraction hữu ích cho caller biết họ có thể làm gì mà không phải dựa vào cách lưu bên trong. Trong kiến trúc này, hợp đồng use case như `ConfirmOrder` diễn đạt capability đó; model vẫn giữ dữ liệu, và service thực thi quy tắc.

Trong bộ notes và mã theo quy tắc của bạn, model/entity/DTO chỉ giữ field, tag và accessor thật đơn giản. Business rule, validation flow, calculation, status transition và lời gọi sang service khác thuộc service/use case/handler. Vì vậy ta dùng data structure cùng một use case có trách nhiệm rõ. Điều đó không có nghĩa nhét mọi quy tắc vào một `OrderService` khổng lồ: mỗi use case phối hợp một luồng nghiệp vụ; khi policy có lý do thay đổi riêng, ta có thể tách hàm hoặc collaborator trong tầng service. Tránh chuyển quyết định sang một method chỉ vì nó đang sửa field của struct.

## Request, model và hàng trong database không nhất thiết là một kiểu

Một JSON request là hợp đồng với client; model trong ứng dụng là dữ liệu mà use case cần; hàng database là cách lưu trữ do schema quyết định. Ba hình dạng này có thể giống nhau lúc đầu, nhưng mục đích của chúng khác nhau.

Ví dụ, request chỉ cần `order_id`; model cần thêm `status`, `sku`, `quantity`; database có thể lưu `version` để phát hiện một cập nhật cạnh tranh. DTO giúp biểu diễn payload, còn model giữ dữ liệu cho luồng nghiệp vụ. Mapper có thể đổi tên field, parse định dạng và chuyển dữ liệu giữa các kiểu. Nhưng nếu mapper tự đặt số lượng thiếu thành `1`, tự đổi đơn `pending` thành `confirmed`, hoặc bỏ một dòng không hợp lệ, nó đã quyết định hành vi chứ không còn chỉ chuyển đổi.

Điều này nối với phân biệt DTO và object trong *Clean Code*. DTO là cấu trúc dữ liệu hữu ích khi nhận/gửi message hoặc đọc dữ liệu từ database. ORM cũng không làm schema quan hệ và model ứng dụng trở thành cùng một khái niệm; nó chuyển dữ liệu từ dạng lưu trữ sang dạng chương trình dùng. Dùng lại một struct cho API, database và logic nội bộ có thể hợp lý khi các hợp đồng thật sự trùng nhau. Khi chúng đổi vì những lý do khác nhau, tách kiểu giúp một thay đổi ở schema không âm thầm làm đổi JSON công khai.

Ví dụ, API có thể gửi `lineItems` lồng trong JSON, còn database lưu mỗi dòng ở bảng `order_line_items` với khóa ngoại `order_id`. Mapper lắp các hàng đó thành model ứng dụng; đây là chuyển đổi giữa hai biểu diễn, không phải bằng chứng rằng bảng, aggregate và DTO phải có cùng cấu trúc. Việc một đơn được lưu thành nhiều hàng cũng không có nghĩa từng hàng được phép thay độc lập khỏi quy tắc của cả đơn.

### DTO và ORM chuyển dữ liệu qua ranh giới

*Clean Code* gọi cấu trúc dữ liệu điển hình là context/class/struct có field công khai nhưng không có function; DTO là ví dụ hữu ích cho việc gửi message, đọc database hoặc parse dữ liệu từ socket. Nó có thể là bước đầu trong một chuỗi chuyển đổi: dữ liệu thô từ database được parse, đổi tên hoặc ghép lại, rồi mới thành dạng mà phần ứng dụng sử dụng. Không cần gắn hành vi nghiệp vụ vào DTO để nó “trông hướng đối tượng”.

Ví dụ JavaBean trong chương giữ field private nhưng phơi từng field qua getter/setter. Tác giả gọi đây là quasi-encapsulation: nếu các method chỉ phản chiếu nguyên field và không thêm policy hay bảo vệ representation, chúng không tạo ra boundary hữu ích hơn field công khai. Trong Go, DTO thường có field để `encoding/json`, driver hoặc mapper đọc/ghi; đó là chủ đích của kiểu dữ liệu truyền tải. Giữ accessor khi nó cung cấp hợp đồng thật, không viết chúng chỉ để bắt chước bean.

Chương kể rằng cuối thập niên 1980, khi OOP phổ biến hơn, khác biệt giữa object công khai behavior/ẩn data và mô hình quan hệ công khai data/không có behavior trở nên rõ ràng. Các lập trình viên từng tìm cách hợp nhất hai ý tưởng và thử database hướng đối tượng, nhưng theo lời kể của tác giả, chúng không giải quyết được vấn đề; cuối cùng họ quay lại ORM. Đây là lịch sử lập luận trong chương, không phải khẳng định rằng mọi database hướng đối tượng đều thất bại trong mọi trường hợp. ORM truy vấn bảng, unpack row rồi lắp dữ liệu vào kiểu chương trình thuận tiện hơn. Điều đó giúp chuyển đổi và truy vấn, nhưng không làm schema quan hệ với model ứng dụng thành cùng một mô hình, cũng không tự quyết định invariant hay hành vi của nghiệp vụ. Martin diễn đạt mạnh rằng ORM chỉ tải data structure chứ không tạo object giàu behavior. Hãy hiểu đây là phân biệt khái niệm của chương—ORM ánh xạ dữ liệu, còn ranh giới behavior do thiết kế ứng dụng chọn—không phải lời khẳng định rằng mọi ORM ở mọi ngôn ngữ chỉ có khả năng đọc/ghi field.

Vì vậy, giữ `OrderRow`, request DTO và model ứng dụng thành một kiểu chỉ hợp lý nếu chúng thực sự có cùng contract và lý do thay đổi. Tách chúng khi schema, payload công khai và luồng nghiệp vụ cần tiến hóa độc lập; mapper chỉ đổi biểu diễn, còn use case/service quyết định default hay chuyển trạng thái. Cùng nguyên tắc này giúp repository vừa dùng ORM/SQL thuận tiện vừa giữ model thuần dữ liệu theo coding rule hiện tại.

Go không bắt buộc mọi field phải có getter/setter. Go Mistakes #4 nhắc rằng method có thể đáng dùng nếu nó thêm một hành vi hữu ích như che representation, trả giá trị tính sẵn hoặc giữ tương thích API; nếu chỉ bọc field bằng `GetX` và `SetX` mà không tạo hợp đồng mới, lớp bọc làm người đọc phải đi thêm một bước. Tác giả gợi ý getter thường mang tên `Balance()` thay vì `GetBalance()`. Với quy ước hiện tại của bạn, model giữ field và accessor đơn giản; method `SetStatus` không được phép lén xác nhận một đơn, kiểm tra số lượng hay gọi repository. Struct tag cũng chỉ là metadata cho thư viện, không tự validation dữ liệu.

## Validation cần nằm đúng bước trong luồng

Một từ “validation” thường che ba câu hỏi khác nhau: payload có đọc được không, yêu cầu có hợp lệ theo nghiệp vụ không, và trạng thái lưu có còn như lúc ta kiểm tra không?

| Bước | Ví dụ | Nơi chịu trách nhiệm chính |
| --- | --- | --- |
| Hợp đồng đầu vào | JSON hỏng, thiếu `order_id`, sai kiểu field | Handler/adapter chuyển lỗi giao thức thành phản hồi phù hợp |
| Quy tắc nghiệp vụ | Đơn không còn `pending`, số lượng không dương, kho không đủ hàng | Service/use case quyết định có cho phép hành động không |
| Tính đúng của lần ghi | Một request khác vừa đổi version; hai đơn cùng giữ đơn vị hàng cuối | Repository/transaction dùng điều kiện ghi, version hoặc cơ chế khóa phù hợp; service xử lý kết quả xung đột |

Handler có thể kiểm tra điều kiện của giao thức trước khi gọi use case, nhưng đó không thay cho invariant. HTTP handler, command handler và worker đều nên gọi cùng use case `ConfirmOrder`; như vậy mỗi đường vào gặp cùng quy tắc nghiệp vụ. Nếu một worker gọi repository để tự đổi trạng thái, invariant đã bị bỏ qua.

Constructor cũng không phải lối tắt để giấu kiểm tra. Trong style của repository này, một hàm tạo model chỉ nên lắp dữ liệu nếu điều đó giúp cách dùng rõ hơn; không nên tự kiểm tra business rule hoặc thay đổi trạng thái. Service xác định dữ liệu có đủ điều kiện hay không, còn struct giữ kết quả sau quyết định đó. Database constraint vẫn hữu ích như lớp bảo vệ cuối, nhưng nó không thay cho lỗi nghiệp vụ có nghĩa mà use case cần trả.

## Theo một lần xác nhận đơn từ đầu đến cuối

Giả sử `O-42` đang `pending`, có một dòng hàng `SKU-7` với số lượng `2`, kho đang có `5` đơn vị và phiên bản của đơn là `9`. Request hợp lệ yêu cầu xác nhận đơn. Ta dùng một database quan hệ trong cùng service và một transaction cục bộ để cập nhật tồn kho cùng trạng thái đơn. Đây là giả định của ví dụ, không phải khẳng định mọi hệ thống đều nên lưu hai loại dữ liệu trong cùng transaction.

Model chỉ mô tả dữ liệu:

```go
type OrderStatus string

const (
    OrderPending   OrderStatus = "pending"
    OrderConfirmed OrderStatus = "confirmed"
)

type Order struct {
    ID      string
    Status  OrderStatus
    SKU     string
    Quantity int
    Version int64
}

type ConfirmOrderInput struct {
    OrderID string
}
```

`Order` không có `Confirm`, `Validate` hay `SetStatus`. `Version` cũng chỉ là dữ liệu để repository so sánh lúc ghi; nó không tự bảo vệ lần cập nhật. Policy thuộc use case. Dưới đây là phần hợp đồng và luồng service; implementation của repository cùng transaction runner được lược bỏ:

```go
package confirmation

import (
    "context"
    "errors"
)

var (
    ErrInvalidOrderID     = errors.New("invalid order id")
    ErrOrderNotFound      = errors.New("order not found")
    ErrInvalidTransition  = errors.New("order cannot be confirmed from this state")
    ErrInvalidQuantity    = errors.New("order quantity must be positive")
    ErrInsufficientStock  = errors.New("insufficient stock")
    ErrConcurrentChange   = errors.New("order changed concurrently")
)

type OrderRepository interface {
	FindByID(context.Context, string) (Order, bool, error)
    SaveIfVersion(context.Context, Order, int64) (bool, error)
}

type StockRepository interface {
    HoldIfAvailable(context.Context, string, int) (bool, error)
}

type TxRepositories interface {
    Orders() OrderRepository
    Stock() StockRepository
}

type TransactionRunner interface {
    Within(context.Context, func(context.Context, TxRepositories) error) error
}

type Service struct {
    tx TransactionRunner
}

func NewService(tx TransactionRunner) *Service {
    return &Service{tx: tx}
}

func (s *Service) ConfirmOrder(ctx context.Context, input ConfirmOrderInput) error {
    if input.OrderID == "" {
        return ErrInvalidOrderID
    }

    return s.tx.Within(ctx, func(ctx context.Context, repos TxRepositories) error {
        order, found, err := repos.Orders().FindByID(ctx, input.OrderID)
        if err != nil {
            return err
        }
        if !found {
            return ErrOrderNotFound
        }
        if order.Status != OrderPending {
            return ErrInvalidTransition
        }
        if order.Quantity <= 0 {
            return ErrInvalidQuantity
        }

        held, err := repos.Stock().HoldIfAvailable(ctx, order.SKU, order.Quantity)
        if err != nil {
            return err
        }
        if !held {
            return ErrInsufficientStock
        }

        expectedVersion := order.Version
        order.Status = OrderConfirmed
        saved, err := repos.Orders().SaveIfVersion(ctx, order, expectedVersion)
        if err != nil {
            return err
        }
        if !saved {
            return ErrConcurrentChange
        }
        return nil
    })
}
```

Luồng có thứ tự rõ: service tìm đơn; kiểm tra đơn còn `pending`; kiểm tra số lượng; yêu cầu kho giữ đúng mã hàng; rồi mới đổi trạng thái và lưu theo version đã đọc. `TransactionRunner.Within` trong ví dụ cam kết mọi lời gọi repository bên trong cùng dùng một transaction cục bộ: callback trả error thì rollback; callback thành công thì thử commit. Cách cài đặt thật phải dùng transaction cho mọi truy vấn trong callback, không gọi nhầm qua `*sql.DB` bên ngoài transaction. `database/sql` yêu cầu kết thúc `Tx` bằng `Commit` hoặc `Rollback`; isolation mặc định phụ thuộc driver.

Repository kho nên thực hiện thao tác kiểu “giảm tồn nếu số lượng hiện tại vẫn đủ” trong một câu lệnh hoặc cơ chế tương đương có tính nguyên tử. Nếu nó chỉ đọc `available = 5` rồi ghi `available = 3` bằng hai bước tách rời, request khác có thể đọc cùng số `5` và cùng bán phần hàng cuối. Hợp đồng `HoldIfAvailable` trả `false` nếu điều kiện ghi không còn đúng; service đổi kết quả đó thành `ErrInsufficientStock`. Tương tự, `SaveIfVersion` trả `false` nếu version đã đổi và service trả `ErrConcurrentChange`. Repository thực hiện thao tác lưu có điều kiện; service sở hữu cách diễn giải nó thành kết quả nghiệp vụ. Repository không tự chuyển đơn sang `confirmed`.

Trong repository thật, `SaveIfVersion` cần kiểm tra version ngay trong câu lệnh cập nhật, chẳng hạn `UPDATE ... WHERE id = ? AND version = ?`, rồi tăng version khi cập nhật được một dòng. Đọc version ở service rồi ghi không điều kiện sẽ mở lại race giữa bước kiểm tra và bước lưu. Hợp đồng `bool` chỉ cho biết có đúng một dòng được cập nhật hay không; chi tiết câu SQL thuộc adapter.

Với dữ liệu ban đầu, thao tác giữ hàng thành công, kho còn `3`, đơn đổi từ `pending` sang `confirmed` và transaction commit. Nếu lưu đơn thất bại vì version không còn là `9`, transaction trả lỗi; trong giả định cùng transaction, lần giữ hàng cũng bị rollback. Nếu lỗi xảy ra lúc commit hoặc client mất kết nối đúng thời điểm ấy, trạng thái thực tế có thể cần được đối soát trước khi retry; đừng mặc định rằng mọi error đều chứng minh database chắc chắn chưa commit.

## Đổi một điều kiện để kiểm tra invariant

Giữ nguyên `O-42`, nhưng đổi lượng hàng khả dụng từ `5` thành `1`. Service vẫn tải được đơn và thấy trạng thái `pending`, song `HoldIfAvailable` không thể giữ `2` đơn vị. Callback trả `ErrInsufficientStock`; transaction rollback; đơn vẫn `pending`, kho vẫn còn `1`, và handler có thể ánh xạ lỗi sang phản hồi phù hợp. Không có trạng thái “đơn đã xác nhận nhưng hàng chưa giữ” trong kết quả của transaction cục bộ.

Nếu đơn đã `confirmed` trước khi request mới đến, service trả `ErrInvalidTransition` ngay sau khi tải đơn, trước khi gọi repository kho. Hợp đồng API khác có thể chọn trả thành công cho lệnh xác nhận lặp lại để tạo tính idempotent; đó là quyết định phải ghi rõ, không để model hoặc mapper tự đoán.

Hai request cạnh tranh làm lộ vì sao chỉ kiểm tra bằng một lần đọc chưa đủ. Giả sử `O-42` và `O-43` mỗi đơn cần một `SKU-7`, trong kho còn đúng một đơn vị. Cả hai request có thể cùng đọc thấy `1`. Nếu kho dùng một lần cập nhật có điều kiện `available >= 1`, database chỉ cho phép một cập nhật trừ tồn thành công; request còn lại thấy không có hàng phù hợp và transaction của nó không xác nhận đơn. Cách viết SQL, khóa và isolation cụ thể phụ thuộc database/driver; ý chính là quyết định dựa trên dữ liệu đang cạnh tranh phải được kiểm tra lại tại ranh giới ghi nguyên tử, thay vì tin một snapshot đã cũ.

Đây cũng là lý do service cần nhận và xử lý context/error đến hết transaction. `database/sql.BeginTx` dùng context đến khi commit/rollback; context bị hủy khiến package rollback transaction và `Commit` trả lỗi. Đây là hợp đồng của thư viện Go, còn việc biểu diễn lỗi đó thành timeout, retry hay kết quả chưa biết cần theo hợp đồng database và API của ứng dụng.

## Aggregate là ranh giới nhất quán, không phải nơi bắt buộc đặt method

Trong DDD, **aggregate** là một cụm entity và value object có ranh giới rõ, được xem như một đơn vị nhất quán; **aggregate root** là entity đứng ở lối vào của cụm. Nó xác định dữ liệu nào cùng tuân theo invariant và thao tác nào phải được kiểm soát cùng nhau. Aggregate là ranh giới mô hình và nhất quán; tự nó không phải một service, một bảng hay một bảo đảm transaction của database.

*Microservices Patterns* đưa ra ba quy tắc vận hành:

| Quy tắc | Ý nghĩa khi cập nhật |
| --- | --- |
| **Bên ngoài chỉ tham chiếu root** | Service nạp aggregate qua repository; mọi thay đổi đi qua root để phạm vi invariant không bị bỏ qua. Theo quy ước Go của repository này, use case/service giữ quyết định ấy, còn struct root vẫn là dữ liệu thuần. |
| **Aggregate khác được nối bằng identity** | `Order` giữ `consumerId` và `restaurantId`, không giữ object reference trỏ vào `Consumer` hay `Restaurant`. Ranh giới này làm rõ quyền sở hữu và tránh object graph xuyên service. |
| **Một transaction tạo hoặc cập nhật một aggregate** | Nếu một thay đổi chạm nhiều aggregate, hãy chia thành các local transaction được phối hợp; một saga có thể cập nhật một aggregate ở mỗi bước. Database quan hệ có transaction phong phú đôi khi cho phép cập nhật nhiều aggregate cùng service, nhưng đó là một lựa chọn có chi phí, không phải bảo đảm mặc định. |

Figure 5.5 cho thấy một Order aggregate gồm root `Order`, các `OrderLineItem` và value object như địa chỉ, thông tin thanh toán. Xét về nghiệp vụ, load/update/delete áp dụng lên aggregate như một đơn vị; root có thể được bảo vệ bằng version hoặc database lock để giữ invariant. Điều đó không bắt buộc phải ghi lại mọi hàng: database có thể chỉ cập nhật các row tương ứng với object đã đổi, miễn là không có lối ghi bỏ qua ranh giới và cơ chế đồng thời vẫn giữ đúng quy tắc.

Ví dụ trong sách cho thấy ranh giới mơ hồ có thể làm hỏng invariant toàn đơn. Sam và Mary cùng đọc một tổng đơn ban đầu là `T`, với mức tối thiểu `M`. Sam giảm một dòng hàng `X`, còn Mary giảm dòng khác `Y`. Mỗi người tự thấy thay đổi của mình vẫn để lại ít nhất `M` (`T − X ≥ M` và `T − Y ≥ M`), nhưng nếu cả hai ghi thành công thì tổng có thể xuống dưới mức tối thiểu (`T − X − Y < M`). Vì mỗi người sửa một dòng khác nhau, optimistic lock riêng trên từng dòng không phát hiện xung đột; trang 183 mở đầu tình huống và trang 184 hoàn tất kết quả của hai lần ghi. Aggregate làm rõ rằng invariant và phạm vi kiểm tra thuộc về toàn đơn. Database vẫn có thể chỉ ghi những hàng thay đổi, nhưng quyết định phải đi qua root và cơ chế đồng thời phải bảo vệ đúng invariant.

Các building block của DDD chỉ những trách nhiệm khác nhau trong domain model:

| Vai trò | Cách nhận ra |
| --- | --- |
| **Entity** | Có identity bền vững. Hai object có cùng thuộc tính vẫn là hai entity khác nhau nếu identity khác nhau; `Order.ID` là ví dụ. |
| **Value object** | Được hiểu qua các giá trị cấu thành. Hai object có cùng giá trị có thể thay thế cho nhau; `Money(currency, amount)` là ví dụ. |
| **Factory** | Gom logic tạo object khi dựng trực tiếp bằng constructor trở nên rắc rối, hoặc khi cần ẩn kiểu cụ thể được tạo. |
| **Repository** | Cung cấp cách truy cập entity đã lưu và che cơ chế đọc/ghi database. |
| **Service** | Thực hiện hành vi nghiệp vụ không tự nhiên thuộc về một entity hay value object. |

Trong sách, `OrderService` còn là lối vào điều phối operation: nó tải domain object rồi gọi hành vi phù hợp. Đừng nhầm vai trò này với mục **Service** trong danh sách tactical pattern: mục đó nói về quy tắc miền không có chủ sở hữu tự nhiên trong entity/value object. Theo quy ước của repository này, use case/service điều phối request và giữ quyết định nghiệp vụ; struct model vẫn chỉ chứa dữ liệu. Factory cũng không phải lý do để chuyển validation vào constructor.

Trong mô hình Order của sách, root giữ các dòng hàng và value object như thông tin giao hàng, thanh toán, tổng tối thiểu; Consumer và Restaurant là aggregate khác nên đơn giữ `consumerId` và `restaurantId`, không giữ con trỏ đến object của chúng. Điểm quan trọng không phải bắt chước nguyên trạng các class JPA, mà là làm rõ dữ liệu nào thuộc một đơn, dữ liệu nào chỉ được đổi qua ranh giới của nó, và dữ liệu nào thuộc service khác.

Chương sách dùng `Order` để cho thấy vì sao aggregate cần một state machine chứ không chỉ một enum. Một thao tác dài qua nhiều service có thể đặt đơn vào trạng thái chờ trước, để request cạnh tranh biết rằng tiến trình khác đang xử lý, rồi mới chốt kết quả:

| Thao tác | Trạng thái bắt đầu | Trạng thái chờ | Kết quả thành công | Nếu bước phối hợp bị từ chối |
| --- | --- | --- | --- | --- |
| Tạo đơn | Chưa có đơn | `APPROVAL_PENDING` | `APPROVED` | `REJECTED` |
| Sửa đơn đã duyệt | `APPROVED` | `REVISION_PENDING` | `APPROVED` với dữ liệu mới | Quay lại `APPROVED` với dữ liệu cũ |
| Hủy đơn đã duyệt | `APPROVED` | `CANCEL_PENDING` | `CANCELLED` | Quay lại `APPROVED` |

Trạng thái `*_PENDING` trong ví dụ sách là **semantic lock**: nó ghi nhận một saga đang giữ quyền quyết định kết quả, nên thao tác mới không được giả vờ rằng đơn vẫn ở trạng thái ổn định trước đó. Đây khác với lệnh xác nhận cục bộ trong ví dụ tồn kho, nơi toàn bộ thay đổi nằm trong một transaction database ngắn. Với saga, việc phản hồi từ service khác có thể đến sau; state machine cần nói rõ trạng thái trước, trạng thái chờ, kết quả cuối và nơi quay về khi thất bại. Cơ chế điều phối, retry và phục hồi saga được dành cho các bài workflow.

Trong sách, các method trên aggregate root kiểm tra transition rồi sửa trạng thái, còn `OrderService` là lối vào được REST API, command handler và event consumer dùng chung; service cũng nạp dữ liệu, tạo saga và phối hợp repository/publisher. Thiết kế đó là một domain model có hành vi. Quy ước của repository này không cho phép business method trong model, nên ta giữ nguyên ý nghĩa của state machine nhưng đặt kiểm tra transition và cập nhật trạng thái trong service/use case. Adapter chỉ chuyển request tới use case chung; không tự chọn nhánh state machine riêng.

Áp dụng vào Go theo quy ước của repository này, aggregate root vẫn có thể là struct dữ liệu thuần. Quy tắc “đi qua root” trở thành quy tắc về luồng gọi: adapter chuyển yêu cầu đến service/use case; service tải dữ liệu cần thiết, kiểm tra trạng thái và invariant, rồi gọi repository để lưu. Code bên ngoài không tự sửa một dòng con trong database mà bỏ qua service. Các liên kết giữa hai aggregate thường giữ ID thay vì một object graph trỏ chéo; điều này làm quyền sở hữu và phạm vi cập nhật dễ nhìn hơn.

Figure 5.9 ghép các phần thành business logic của Order Service: inbound adapter gọi `OrderService`; service dùng repository để nạp/lưu aggregate, còn domain service xử lý quy tắc không thuộc tự nhiên về một aggregate và Saga điều phối thay đổi qua nhiều bước. Request chỉ chạm một aggregate có thể dùng local transaction; nếu cần đổi dữ liệu ở service khác, không giả định repository hay aggregate có thể mở một transaction xuyên database.

Ví dụ vừa rồi chủ động giữ cả `Order` và tồn kho trong một transaction cục bộ để ta thấy lỗi giữ hàng có thể rollback cùng status. Nếu coi đơn hàng và sản phẩm là hai aggregate riêng, lựa chọn này đi xa hơn quy tắc một-aggregate-per-transaction mà sách đề xuất cho microservice. *Microservices Patterns* cũng ghi nhận có thể dùng transaction giàu tính năng của RDBMS để cập nhật nhiều aggregate trong một service, nhưng đó là đánh đổi: các yêu cầu cạnh tranh có thể khóa nhiều dữ liệu hơn và làm hai phần khó tách hoặc mở rộng độc lập. Nếu kho thuộc service/database khác, transaction cục bộ không thể bao trùm cả hai; luồng `pending` rồi xác nhận/từ chối cần một quy trình saga hoặc reservation riêng. Cơ chế saga và phục hồi được dành cho các bài system design tương ứng.

Kích thước aggregate cũng là một quyết định có hai phía. Gộp nhiều dữ liệu vào một aggregate giúp cập nhật một invariant cùng lúc, nhưng mọi thao tác trên cùng root có thể cạnh tranh với nhau. Tách nhỏ tăng cơ hội xử lý song song, nhưng nếu một quy tắc cần hai phần luôn đồng bộ, ta phải thiết kế transaction hoặc quy trình phối hợp khác. Sách minh họa phương án gộp nhiều Order vào aggregate Consumer: transaction có thể đổi Consumer và các đơn cùng lúc, nhưng cập nhật hai đơn khác nhau của cùng Consumer cũng bị tuần tự hóa; logic đơn hàng khi đó phải ở cùng service với Consumer. Không nên tạo aggregate theo từng struct; hãy xác định dữ liệu nào phải nhất quán cùng nhau và lối vào nào được quyền thay đổi nó.

Trong DDD, **domain event** là fact về một thay đổi đáng kể đã xảy ra với aggregate. Tên thường dùng dạng quá khứ như `OrderCreated`, `OrderCancelled` hoặc `OrderShipped`; event ghi nhận kết quả, còn command như `ConfirmOrder` yêu cầu một hành động có thể được chấp nhận hoặc từ chối. Event nên mang đủ ý nghĩa để bên nhận hiểu fact nào đã xảy ra. Metadata có thể gồm `eventId`, thời điểm xảy ra và người thực hiện; envelope cũng có thể giữ loại aggregate và aggregate ID thay vì lặp các giá trị ấy trong mọi event. Xem bài [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) và [event contract, schema và ý nghĩa](/vi/notes/messaging/event-contracts-schemas-and-meaning/) để phân biệt payload với envelope và contract.

Sách nêu nhiều lý do để bên khác quan sát thay đổi aggregate: phối hợp Saga theo choreography, cập nhật replica hoặc projection, kích hoạt bước nghiệp vụ qua webhook/broker, cập nhật giao diện, gửi thông báo, giám sát và phân tích hành vi. Ví dụ `OrderConfirmed` có thể giúp một bên biết đơn đã được xác nhận; nó không ra lệnh cho consumer làm một hành động cụ thể. Chỉ tạo event khi business fact đã được ghi nhận theo quy trình sở hữu nó.

Event cũng là plain data; use case/service quyết định khi nào tạo fact. Trong ví dụ Java ở Chương 5, thao tác trên aggregate có thể trả event cho service, rồi service gọi publisher; một biến thể khác để aggregate root ghi event vào danh sách. Với quy ước repository này, ta chỉ giữ ranh giới trách nhiệm ấy: use case/service kiểm tra transition và tạo event struct thuần sau khi nghiệp vụ thành công; không đặt method phát broker trong model. Gửi message trước commit có thể báo một chuyển trạng thái đã rollback; gửi sau commit lại có thể mất message nếu tiến trình dừng giữa hai thao tác. Outbox giải quyết khoảng hở bằng cách ghi fact cùng transaction với trạng thái rồi để relay phát sau commit; cơ chế này được giải thích đầy đủ ở bài [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Trang 192 bổ sung trade-off của event enrichment: consumer giảm truy vấn khi event có chi tiết cần dùng, nhưng contract có thể kém ổn định hơn. Event storming thuộc bài về ngôn ngữ nghiệp vụ và bounded context; chi tiết contract, consumer và publication nằm ở các bài messaging tương ứng.

## Transaction script và domain model không phải bài kiểm tra đúng/sai

Trước khi chọn cách tổ chức bên trong, hãy xác định request đi qua ranh giới nào. Figure 5.1 đặt business logic ở lõi service: REST API và `OrderCommandHandlers` là **inbound adapter**, nhận request rồi gọi logic; database adapter và domain-event publisher là **outbound adapter**, được business logic gọi để lưu dữ liệu hoặc phát event. Vì vậy HTTP handler và worker có thể là hai lối vào khác nhau nhưng vẫn dùng chung một luồng nghiệp vụ. Adapter chuyển đổi giao thức; nó không nên tự tạo một bộ invariant riêng.

Chương này so sánh hai cách xếp hành vi và trạng thái:

| Cách tổ chức | Hành vi nằm ở đâu? | Phù hợp khi nào và cần để ý điều gì? |
| --- | --- | --- |
| **Transaction Script** | Mỗi request/operation có một method xử lý luồng nghiệp vụ; service class giữ các method như `createOrder`, `reviseOrder`, `cancelOrder`, còn DAO và `Order` chủ yếu lưu/truy cập dữ liệu. | Gọn và dễ theo dõi khi luật đơn giản. Khi quy tắc tăng lên, các method có thể phình ra hoặc lặp lại logic quanh những data class ít hành vi. |
| **Domain Model** | Các object nhỏ tương ứng với khái niệm miền giữ state và phần lớn hành vi liên quan; service thường nạp object đã lưu rồi giao việc cho nó. | Hữu ích khi luật phức tạp: trách nhiệm dễ đọc, class có thể kiểm thử riêng và thiết kế có thể mở rộng bằng các pattern phù hợp. Đổi lại, phải thiết kế mô hình có chủ đích; ngôn ngữ hướng đối tượng tự nó không tạo ra một domain model tốt. |

Trong Figure 5.2, `OrderService` chứa logic theo request, còn `OrderDao` và `Order` nằm phía lưu/truy cập state. Figure 5.3 chuyển phần lớn hành vi vào các domain object: `OrderService` mỏng hơn, `Order` vừa giữ state vừa có operation như `revise()` và `cancel()`, còn state được che sau method. Một transaction script không đáng xấu hổ nếu nghiệp vụ thật sự đơn giản; sách cảnh báo nó khó bảo trì hơn khi logic lớn dần. Ngược lại, domain model cũng không cần thiết cho một luồng chỉ có vài quy tắc thẳng.

Trong ứng dụng microservice, còn hai giới hạn cần nhìn cùng lúc: object graph không được kéo reference xuyên qua service boundary, và transaction ACID chỉ bao phủ dữ liệu trong service/database của nó. Chương giới thiệu Aggregate như cách cấu trúc model để mỗi transaction tạo hoặc cập nhật một aggregate; khi nghiệp vụ phải phối hợp qua nhiều service, ranh giới đó vẫn cần Saga như đã học ở bài [Saga và compensation](/vi/notes/system-design/sagas-compensation-and-business-invariants/).

*Microservices Patterns* dùng Kitchen Service như ví dụ transaction script tương đối thẳng: command handler gọi `KitchenService`, service nạp Ticket rồi xử lý thao tác và trả lời thành công/thất bại. Domain model gom state và behavior vào object; trong phần Order phức tạp hơn, service phối hợp aggregate, repository, event và saga. Tác giả đề xuất cân nhắc domain model khi luật nghiệp vụ phức tạp, nhưng đó là lựa chọn trong sách chứ không phải cách Go bắt buộc.

Figure 5.11 làm rõ các adapter quanh Kitchen Service: REST API, command handler nhận lệnh bất đồng bộ từ Saga và event consumer là ba lối vào; database adapter truy cập Ticket/Restaurant repository, còn domain-event publishing adapter đưa event ra ngoài. Cả ba inbound adapter đều đi vào `KitchenService`, nên rule không bị nhân bản theo giao thức. Trong quy ước Go ở đây, service/use case giữ các quyết định nghiệp vụ và model vẫn là dữ liệu thuần.

`Ticket` là aggregate của góc nhìn nhà hàng: nó biểu diễn việc bếp cần chuẩn bị đơn để courier đến lấy, không phải bản sao của toàn bộ `Order`. Listing 5.10 cho thấy Ticket giữ ID, trạng thái, `restaurantId`, các món cần chuẩn bị, thời gian dự kiến sẵn sàng và các mốc nhận đơn/bắt đầu nấu/lấy món. `restaurantId` là khóa tham chiếu thay vì object `Restaurant`; dữ liệu consumer, thanh toán và giao hàng không thuộc Ticket. Đây là ví dụ cụ thể cho quyền sở hữu theo service và tham chiếu aggregate bằng ID.

Ticket của Kitchen Service là ví dụ cụ thể cho một state machine ngắn nằm trong một service. Factory `Ticket.create` tạo Ticket và trả về `TicketCreatedEvent`; `preparing()` chỉ hợp lệ sau khi nhà hàng đã nhận đơn, còn `cancel()` chỉ chấp nhận hủy ở các trạng thái chưa bắt đầu nấu:

| Lệnh | Trạng thái được phép | Trạng thái mới | Dữ liệu/event đi kèm |
| --- | --- | --- | --- |
| Tạo Ticket | Chưa có | `CREATED` | Factory trả Ticket cùng `TicketCreatedEvent` |
| Nhà hàng nhận đơn | `CREATED` | `ACCEPTED` | Ghi thời gian dự kiến sẵn sàng |
| Bắt đầu chuẩn bị | `ACCEPTED` | `PREPARING` | Ghi `preparingTime`, tạo event bắt đầu chuẩn bị |
| Hủy Ticket | `CREATED` hoặc `ACCEPTED` | `CANCELLED` | Tạo `TicketCancelled` |
| Hủy Ticket | `READY_FOR_PICKUP` | Không đổi | Trả lỗi riêng vì món đã sẵn sàng để lấy |
| Lệnh không có transition tương ứng | Trạng thái khác | Không đổi | Trả lỗi transition không hỗ trợ |

Các method aggregate trong sách kiểm tra điều kiện, sửa state và trả domain event. `preparing()` từ chối trạng thái ngoài `ACCEPTED`; `cancel()` từ chối hủy sau khi món sẵn sàng lấy. Với quy tắc plain model của bạn, cùng luồng được đặt trong service: nạp Ticket, kiểm tra state, tạo giá trị trạng thái/mốc thời gian mới, lưu bằng cơ chế chống ghi đè cạnh tranh rồi phát fact sau khi thay đổi được chấp nhận. Listing 5.12 cho thấy `KitchenService` nạp Ticket theo ID, gọi `accept()` rồi gửi danh sách event cho publisher. REST API và command handler dùng cùng service; command handler ánh xạ lệnh Saga sang thao tác và trả reply thành công hoặc thất bại. Đó là cách giữ invariant mà không chuyển business method vào struct.

Order Service cho thấy một service phức tạp hơn nhưng vẫn giữ các lối vào quanh cùng một lõi nghiệp vụ. Figure 5.12 đặt `OrderService` ở giữa: REST API nhận yêu cầu consumer; `OrderEventConsumer` nhận thay đổi từ Restaurant Service để cập nhật một bản sao cục bộ chỉ chứa dữ liệu nhà hàng cần cho việc kiểm tra và tính giá; command handler nhận yêu cầu bất đồng bộ từ Saga; `SagaReplyAdapter` tiếp nhận kết quả. Các lối ra gồm database adapter cho repository, domain-event publisher và command-message adapter gửi yêu cầu tới các participant. Bản sao Restaurant là dữ liệu do Order Service giữ để phục vụ câu hỏi của nó, không biến Order Service thành chủ sở hữu dữ liệu gốc.

Figure 5.13 và Listing 5.14 làm rõ phạm vi Order aggregate. Root giữ các dòng hàng, thông tin giao hàng, thanh toán và mức đơn tối thiểu; `Consumer` và `Restaurant` là aggregate khác nên chỉ được tham chiếu bằng ID. Các value object như `OrderLineItem`, `DeliveryInformation`, `PaymentInformation`, `Address` và `Money` thuộc bên trong Order. Ví dụ JPA nhúng các value object thành cột của bảng `ORDERS`; đó là một cách lưu trữ, không phải định nghĩa rằng mỗi object cần một bảng hoặc một aggregate riêng. Trường `version` của `Order` hỗ trợ optimistic locking để phát hiện hai lần ghi cạnh tranh.

Figure 5.14 nối state machine của Order với Saga. Khi tạo đơn, Order đi vào `APPROVAL_PENDING`; khi sửa hoặc hủy một đơn đã duyệt, nó đi qua `REVISION_PENDING` hoặc `CANCEL_PENDING`. Các trạng thái chờ này là **semantic lock**: chúng cho biết một quy trình nghiệp vụ đang quyết định kết quả, để một lệnh cạnh tranh không thể coi đơn vẫn ở trạng thái ổn định cũ. Khi Saga thành công, Order chuyển sang kết quả cuối; nếu participant từ chối, nó trở lại trạng thái trước đó hoặc đi vào `REJECTED` theo luồng tương ứng. Đây là trạng thái nghiệp vụ, không phải database lock được giữ trong lúc chờ phản hồi từ service khác. Cách điều phối, retry và phục hồi Saga vẫn thuộc các bài workflow.

Listings 5.15–5.16 cho thấy các thao tác trên Order root tạo event cùng với transition. `createOrder()` tạo Order ở trạng thái chờ duyệt và trả `OrderCreatedEvent` có `OrderDetails` gồm consumer ID, restaurant ID, line items, tổng tiền và tên nhà hàng. Khi Saga xác nhận kết quả, `noteApproved()` chỉ chấp nhận `APPROVAL_PENDING` rồi chuyển sang `APPROVED`; `noteRejected()` cũng chỉ nhận trạng thái chờ rồi chuyển sang `REJECTED`. Các transition khác bị từ chối thay vì ghi đè trạng thái bất kỳ.

Sửa đơn cũng có hai bước. `revise()` chỉ bắt đầu từ `APPROVED`, kiểm tra tổng mới không thấp hơn `orderMinimum`, rồi chuyển sang `REVISION_PENDING` và phát `OrderRevisionProposed` kèm tổng hiện tại/mới. Sau khi Saga cập nhật các participant liên quan, `confirmRevision()` chỉ nhận trạng thái pending, áp dụng line items hoặc delivery info mới, rồi đưa Order về `APPROVED` và phát `OrderRevised`. Nhờ tách “đề nghị” khỏi “xác nhận”, một request sửa chưa được các service khác chấp nhận không bị ghi nhầm thành kết quả hoàn tất.

Listing 5.17 đưa quy trình đó về `OrderService`: service lấy Restaurant replica, dựng các line item, gọi factory tạo Order, lưu Order, phát các event được trả về rồi tạo `CreateOrderSaga`; luồng sửa nạp Order hiện tại và khởi chạy `ReviseOrderSaga`. Trong ví dụ Java, annotation `@Transactional` bao quanh công việc local của service, không biến Saga thành một transaction ACID xuyên service. Thứ tự gọi publisher trong listing cũng không tự chứng minh giao event đúng một lần; ranh giới lưu state/outbox và relay được giải thích riêng ở [bài outbox và xuất bản event](/vi/notes/messaging/outbox-cdc-and-event-publication/).

Quy ước plain model của repository này chọn data-only model và use case/service làm điểm thực thi. Khi một use case lớn dần, đừng biến handler thành nơi làm mọi việc hay thêm toàn bộ logic vào một model. Tách luồng thành hàm private có tên diễn tả policy, các collaborator service có trách nhiệm hẹp, và repository chỉ lo đọc/ghi. Nếu một helper chỉ che một phép gán hiển nhiên, nó có thể khiến người đọc phải nhảy file mà không thêm khái niệm. Hãy giữ ranh giới khi nó gom một quyết định hoặc một lý do thay đổi thật.

### Nhìn lý do thay đổi qua policy trong `HoldingService`

*Clean Code* dùng service quản lý vật phẩm thư viện để cho thấy một interface có thể trông như chỉ có một trách nhiệm nhưng implementation vẫn chứa nhiều policy. `dateDue` trả ngày phải hoàn vật phẩm; chính sách trong ví dụ là 21 ngày với sách và 7 ngày với DVD. `checkIn` lại phối hợp nhận vật phẩm về chi nhánh, cập nhật người đang mượn, đánh dấu vật phẩm sẵn sàng và tính tiền phạt nếu trả trễ. Nếu chính sách checkout và check-in có thể thay đổi riêng, ta có thể tách chúng thành các collaborator nhỏ rồi giữ `HoldingService` làm đầu mối thống nhất. Nhưng đây là quyết định dựa trên các lý do thay đổi quan sát được, không phải lời khuyên tạo một class cho mỗi method.

Ở phần tiếp theo của chương, sách mô tả hai kiểu service không nên trộn: service điều phối policy rồi giao chi tiết cho collaborator, hoặc một thành phần chỉ triển khai nhóm hành vi miền/utility liên quan. Với repository này, use case giữ luồng và quyết định nghiệp vụ; hàm hoặc collaborator policy thực hiện phép tính có lý do thay đổi riêng. Tách theo trách nhiệm thật, không tạo một class cho mỗi route, điều kiện hay bước workflow.

Điều kiện trả trễ cũng là một policy ẩn: returnedAt.After(dueAt) hiện đủ để biểu diễn luật, nhưng sau này có thể có thời gian gia hạn hoặc miễn phạt cho patron VIP. Comment bên cạnh điều kiện không thay thế được khái niệm có tên. Bước đầu của sách là rút phép so sánh thành `isLate`; phần còn lại của quy trình refactor nằm ở các trang sau. Trong Go, giữ `Holding` là struct dữ liệu theo quy ước của repository này, rồi để service/use case hoặc một hàm private quyết định policy:

~~~go
import "time"

func isLate(returnedAt, dueAt time.Time) bool {
	return returnedAt.After(dueAt)
}
~~~

Hàm nhỏ này làm tên policy hiện ra khi đọc luồng check-in. Chưa cần interface hay package riêng chỉ vì có một điều kiện. Nếu quy tắc trễ thật sự thay đổi độc lập theo từng thư viện hoặc loại thành viên, lúc ấy hãy tách collaborator với hợp đồng cần thiết. Xem [bài package và cohesion](/vi/notes/go/packages-cohesion-and-dependencies/) để phân biệt ranh giới có lý do thay đổi riêng với việc chia nhỏ theo hình thức.


Trong Java của sách, bước chuyển `isLate` sang `Holding` giải quyết feature envy vì method đang hỏi cùng một object hai lần để tự tính policy. Sau đó `calculateLateFine` vẫn chưa gắn kết với `Holding`: nó hỏi `Material` loại vật phẩm và mức phạt để chọn quy tắc. Những dấu hiệu này cho ta biết nên xem lại nơi sở hữu policy; chúng không chứng minh rằng mọi hành vi phải chuyển lên model. Với Go theo quy tắc của repo, giữ dữ liệu trong `Holding` và để service/use case hoặc policy function xử lý.

Khi thật sự có nhiều công thức phạt, hãy tách policy ra khỏi luồng check-in. Ví dụ trong sách dùng một Strategy tính theo ngày và một Strategy có phí gốc cộng mức trần; sau đó đưa lựa chọn vào cấu hình từng loại vật phẩm. Trong Go, function có thể biểu diễn một phép tính độc lập; interface chỉ cần thiết khi caller cần hợp đồng thay thế được và policy có cấu hình hay vòng đời riêng. Xem [bài Strategy bằng function và composition](/vi/notes/go/strategy-functions-and-composition/) để đọc công thức, bảng mười loại vật phẩm và điểm không nhất quán giữa các listing nguồn. Cấu hình policy thuộc service, không biến `Holding` hay `Material` thành model có business method.

### Law of Demeter trong ứng dụng Go dùng plain data

*Clean Code* dùng Law of Demeter để cảnh báo việc một module biết quá nhiều cấu trúc bên trong của các object có hành vi. Heuristic của chương cho phép method gọi method trên receiver hiện tại; object nó tự tạo; object nhận qua argument; hoặc object nó giữ trực tiếp trong field. Nó cảnh báo việc tiếp tục gọi method trên object được trả về bởi lời gọi trước, vì như vậy caller có thể phụ thuộc vào một chuỗi chi tiết nội bộ.

Ví dụ trong sách là `ctxt.getOptions().getScratchDir().getAbsolutePath()`. Tách nó thành `opts`, rồi `scratchDir`, rồi `outputDir` làm từng bước dễ đọc và debug hơn, nhưng caller vẫn phải biết context chứa options, options chứa thư mục scratch, và thư mục có đường dẫn tuyệt đối. Việc đổi cách viết không đổi bản chất dependency.

Tuy nhiên, chính chương sách nói kết luận còn tùy loại dữ liệu. Nếu `ctxt`, `Options` và `ScratchDir` là object có behavior, cấu trúc của chúng nên được che; caller biết quá nhiều về các mắt xích có thể làm thay đổi bên trong lan ra ngoài. Nếu chúng là plain data không có behavior, đọc `ctxt.options.scratchDir.absolutePath` là truy cập cấu trúc dữ liệu và Law of Demeter không tự động áp dụng. Accessor làm hai trường hợp khó phân biệt, vì vậy hãy hỏi kiểu đó có hứa giữ invariant hay chỉ mang dữ liệu.

Trong Go và theo quy ước của repository này, đọc field lồng nhau trên request/DTO không phải lý do để thêm method nghiệp vụ vào struct. Ngược lại, một service không nên phải lần qua nhiều object có hành vi để tự ghép một hành động mà một collaborator nên sở hữu. Chỉ khi chuỗi đó cho thấy ranh giới phụ thuộc thực sự, hãy chuyển sang một capability hoặc hàm có tên và trách nhiệm rõ; đừng tạo getter/method chuyển tiếp cho từng dấu chấm. Tên “train wreck” là tín hiệu cần kiểm tra, không phải luật cấm mọi chuỗi truy cập. Xem thêm phần [object và data structure trong OOP](/vi/notes/fundamentals/oop/).

**Tell the Other Guy** bổ sung một câu hỏi hữu ích: caller muốn object khác cung cấp một mẩu dữ liệu, hay muốn object đó thực hiện một hành động? Trong ví dụ của sách, caller lần từ `ctxt` qua `options` đến thư mục scratch, lấy đường dẫn, tự ghép tên file rồi mở stream. Nếu các mắt xích có hành vi, một output service hoặc collaborator có thể tạo scratch-file stream từ tên class để caller không phải biết cách lắp đường dẫn và stream. Nhưng object sở hữu hành động phải là service/use case hoặc collaborator theo quy ước ở đây, không phải model Go. Nếu các mắt xích chỉ là DTO/data structure thì đọc field vẫn là duyệt dữ liệu bình thường. Martin nối lời khuyên này với DRY, “Shy” (Law of Demeter), message passing và command/query separation; đó là một gợi ý thiết kế, không phải lệnh bọc mọi field access bằng method.

Chương còn nhắc rằng switch và polymorphism phục vụ hai hướng thay đổi khác nhau. Martin đề xuất switch ở rìa hệ thống, tối đa một switch cho mỗi loại cần dispatch, để các case tạo implementation đa hình cho phần còn lại; đó là mặc định ưa thích của ông, không phải lệnh cấm switch. Nếu behavior thay đổi thường xuyên hơn data type, một procedure/switch có thể hợp lý. Dispatch cũng có thể có chi phí hiệu năng: sách nói switch có thể nhanh hơn một chút trong ví dụ của tác giả, nhưng đó không phải benchmark Go. Đừng dựng interface vì lo ngại hiệu năng chưa được chứng minh; nếu một nhánh nằm trên đường nóng, đo workload Go thực tế rồi tối ưu tại chỗ. [Bài OOP](/vi/notes/fundamentals/oop/) đi sâu vào ví dụ ShapeManager, trade-off, giới hạn của OCP/DIP và kết luận của chương.

## Tự kiểm tra: handler đã chặn worker được chưa?

Một HTTP handler kiểm tra `order.Status == pending` trước khi gọi `ConfirmOrder`. Một worker khác gọi cùng use case nhưng không đi qua HTTP. Giả sử status ban đầu là `confirmed`. Worker có được phép giữ hàng thêm lần nữa không?

**Lời giải:** không. Handler chỉ bảo vệ đường vào HTTP; worker bỏ qua bước đó. Service/use case phải kiểm tra trạng thái hiện tại bên trong luồng nghiệp vụ trước khi gọi thao tác giữ hàng. Repository và database vẫn cần bảo vệ lần ghi khỏi cạnh tranh bằng version hoặc điều kiện cập nhật nguyên tử, vì trạng thái có thể đổi sau lần đọc. Một lời gọi thành công từ HTTP hay worker do đó đi qua cùng invariant; adapter chỉ khác cách nhận request và trình bày lỗi.

**Câu hỏi chuyển giao:** nếu mapper thấy `quantity == 0`, có nên tự đổi thành `1` để `Order` luôn hợp lệ không?

**Lời giải:** không nên để mapper quyết định ngầm. Nếu API định nghĩa số lượng thiếu là lỗi, handler/use case cần trả lỗi phù hợp. Nếu nghiệp vụ thật sự quy định số lượng mặc định bằng `1`, use case nên áp dụng và ghi rõ policy trước khi tạo model. Mapper giữ nhiệm vụ đổi hình dạng dữ liệu; model lưu kết quả sau quyết định.

## Nguồn và phạm vi

- Robert C. Martin, *Clean Code*, 2nd ed., Ch.12, PDF pp.288–305: object và data structure; data abstraction; khác biệt giữa procedure và OO khi thêm function/type; Law of Demeter và trainwreck; hybrid; DTO; object/relational mismatch; lựa chọn theo loại thay đổi; switch/polymorphism và giới hạn performance. Các ví dụ Java được chuyển thành nguyên tắc lựa chọn, không áp thành quota hoặc yêu cầu đặt business method trong Go model.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.306–327: class/module và file, SRP, policy ngày đến hạn/trả trễ, predicate extraction, feature envy, OCP, refactor theo yêu cầu thật, và Strategy cho mức phạt. Phần phân tích cohesion/feature envy ở [bài package](/vi/notes/go/packages-cohesion-and-dependencies/); phần Go Strategy ở [bài Strategy](/vi/notes/go/strategy-functions-and-composition/). Source Java chuyển behavior lên object; quy tắc repository giữ model Go thuần dữ liệu. Các ý về service, overengineering, test hành vi con và AI được bổ sung qua R0322.
- Chris Richardson, *Microservices Patterns*, Ch.5, PDF pp.176–212: transaction script/domain model; entity, value object, factory, repository, service; aggregate boundary/root/rules/granularity; luồng Kitchen/Order Service và state machine. R0200 đối chiếu Listing 5.10–5.14 và Figures 5.12–5.14 để bổ sung trạng thái Ticket, adapter của Kitchen/Order Service, bản sao Restaurant, value object và semantic lock. R0208 theo Listings 5.15–5.17: Order tạo event có payload giàu dữ liệu, sửa Order qua pending/confirm, kiểm tra order minimum, và `OrderService` khởi chạy Saga sau thao tác local. Listing 5.15 còn được dẫn ở W166 để giải thích event enrichment. Chương event được đọc và route theo phạm vi: event storming tới bài ngôn ngữ nghiệp vụ/bounded context; command/event và consumer tới các bài messaging về semantics/topology; enrichment tới bài event contract; publication/outbox tới bài outbox; saga/choreography tới bài saga/workflow. W032 giải thích purpose và ranh giới command/event ở mức cần thiết cho luồng trạng thái, không thay các bài event chuyên sâu.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.2, #4 “Overusing getters and setters”, PDF pp.37–38: accessor có thể thêm kiểm tra, giá trị tính toán, đồng bộ hoặc ranh giới biểu diễn, nhưng không nên bọc field theo thói quen. Bài methods giải thích thêm convention Go và trade-off API; quy tắc repo vẫn giữ model thuần. #3 thuộc bài khởi động/configuration; #5 về interface thuộc bài interface.
- [Go language specification: struct types and method declarations](https://go.dev/ref/spec#Struct_types), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [package `database/sql`](https://pkg.go.dev/database/sql), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html). Tài liệu chính thức được đối chiếu ngày 28/11/2026. Tài liệu Go xác định khả năng của ngôn ngữ và transaction API; quy tắc model thuần ở bài này là lựa chọn kiến trúc của repository.

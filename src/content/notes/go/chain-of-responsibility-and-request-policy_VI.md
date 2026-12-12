---
title: "Chain of Responsibility trong xử lý yêu cầu"
category: "Go"
tags: ["golang", "design-patterns", "chain-of-responsibility", "request-policy"]
description: "Theo dõi request qua các policy theo thứ tự, hiểu điểm dừng, quyền sở hữu dữ liệu và cách phát hiện request bị bỏ rơi."
updated: 2026-11-27
translationKey: "go/chain-of-responsibility-and-request-policy"
---

Một request tạo đơn thường phải qua nhiều quyết định: caller đã được xác thực chưa, có quyền trên tenant này không, dữ liệu có hợp lệ không, rồi mới ghi đơn. Nếu một handler chứa cả chuỗi kiểm tra, mọi nhánh sẽ tụ lại trong cùng một chỗ. Nếu để từng bước gọi trực tiếp nhau, bước đầu lại phải biết ai đứng sau nó.

Chain of Responsibility cho mỗi handler cơ hội xem request. Handler có thể quyết định kết quả hoặc chuyển request cho bước kế tiếp. Bài này dùng cách đó để làm rõ ba điều: thứ tự policy ảnh hưởng kết quả ra sao, ai được quyền thay đổi request, và làm sao biết một request đã được xử lý hay rơi khỏi cuối chuỗi.

Bạn nên biết [hàm](/vi/notes/go/functions/), [interface](/vi/notes/go/interfaces/) và [xử lý lỗi](/vi/notes/go/errors/). Ví dụ đặt trong package application/usecase: request và response chỉ mang dữ liệu; các quyết định và thao tác ghi nằm ở các bước xử lý.

## Mỗi handler nhận một request và có thể quyết định hoặc chuyển tiếp

*Head First Design Patterns* minh họa pattern bằng một hộp thư có bốn loại email. Thư khen được chuyển đến CEO, khiếu nại đến bộ phận pháp lý, đề nghị đặt máy ở địa điểm mới đến nhóm phát triển kinh doanh, còn thư rác bị xóa. Bộ phân loại đã cho biết email thuộc nhóm nào; việc cần thiết kế là tổ chức các bộ phận xử lý nó.

Trong sơ đồ của sách, email được đưa vào handler đầu tiên. Nếu handler đó nhận trách nhiệm, nó xử lý request; nếu không, nó chuyển cho successor. Quá trình tiếp tục theo thứ tự cho đến khi có handler xử lý hoặc request đi hết chuỗi. Người gửi không cần biết cấu trúc các bộ phận nhận email.

Ta có thể đổi danh sách handler hoặc thứ tự khi lắp chain mà không sửa nơi tạo request. Sách cho phép thay đổi thành viên/thứ tự linh hoạt; ví dụ Go ở đây dựng một chain đã có thứ tự, chưa xử lý việc thay chain an toàn giữa lúc nhiều request đang chạy. Đổi thứ tự không chỉ đổi hiệu năng: nếu nhiều handler cùng có thể quyết định, handler đứng trước sẽ quyết định kết quả quan sát được. Sách cũng nêu hai giới hạn cần giữ trong thiết kế: không bảo đảm sẽ có handler nhận request, và luồng chạy có thể khó quan sát khi debug. Sách còn nhắc cách xử lý event chuột/bàn phím trong hệ thống Windows như một nơi pattern này xuất hiện.

Trong Go, một cách biểu diễn đơn giản là lưu các bước theo thứ tự rồi để một vòng lặp điều phối. Mỗi bước trả lời rõ một trong hai ý: tiếp tục với request nào, hoặc trả response nào. Vì bước xử lý không nhận callback next, nó không thể gọi next hai lần. Cách này giữ ý tưởng “mỗi handler có cơ hội” mà không cần dựng các object successor tự trỏ vào nhau.

## Đặt chuỗi policy quanh việc tạo đơn

Giả sử một API nhận request tạo đơn. Trước khi ghi dữ liệu, use case phải kiểm tra caller, chuẩn hóa mã sản phẩm, kiểm tra quyền với tenant và xác thực số lượng. Nếu qua hết các bước, bước cuối gọi cổng ghi đơn.

Trong ví dụ, Principal đã được dựng từ thông tin xác thực ở ranh giới transport. Không lấy UserID hoặc TenantID đáng tin từ body do client gửi. Request chỉ có các field scalar để việc truyền theo value không tạo ra một map hay slice mutable đang được chia sẻ âm thầm. Struct Request, Response và Outcome chỉ là dữ liệu; logic nằm trong các hàm policy và Chain. So sánh hai TenantID chỉ là quy tắc minh họa cho tình huống này. Hệ thống thật cần kiểm tra quyền theo chính sách của nó, chẳng hạn qua một cổng authorization ở service layer; một chuỗi bằng nhau không đại diện cho RBAC hay ACL đầy đủ.

~~~go
package orders

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

var ErrUnhandled = errors.New("request was not handled")

type Principal struct {
	UserID   string
	TenantID string
}

type CreateOrderRequest struct {
	Principal Principal
	TenantID  string
	ProductID string
	Quantity  int
}

type ResponseKind uint8

const (
	ResponseCreated ResponseKind = iota + 1
	ResponseUnauthenticated
	ResponseForbidden
	ResponseInvalid
)

type Response struct {
	Kind    ResponseKind
	Message string
}

type Action uint8

const (
	ActionContinue Action = iota + 1
	ActionRespond
)

type Outcome struct {
	Action   Action
	Request  CreateOrderRequest
	Response Response
}

type StepFunc func(context.Context, CreateOrderRequest) (Outcome, error)

type Step struct {
	Name   string
	Handle StepFunc
}

type DispatchResult struct {
	Response  Response
	HandledBy string
}

type Chain struct {
	steps []Step
}

func NewChain(steps ...Step) Chain {
	return Chain{steps: append([]Step(nil), steps...)}
}

func (c Chain) Dispatch(
	ctx context.Context,
	request CreateOrderRequest,
) (DispatchResult, error) {
	for _, step := range c.steps {
		if step.Name == "" || step.Handle == nil {
			return DispatchResult{}, errors.New("request chain has an invalid step")
		}

		outcome, err := step.Handle(ctx, request)
		if err != nil {
			return DispatchResult{}, fmt.Errorf("request step %q: %w", step.Name, err)
		}

		switch outcome.Action {
		case ActionContinue:
			request = outcome.Request
		case ActionRespond:
			return DispatchResult{
				Response:  outcome.Response,
				HandledBy: step.Name,
			}, nil
		default:
			return DispatchResult{}, fmt.Errorf(
				"request step %q returned an invalid action",
				step.Name,
			)
		}
	}

	return DispatchResult{}, ErrUnhandled
}

func continueWith(request CreateOrderRequest) Outcome {
	return Outcome{Action: ActionContinue, Request: request}
}

func respondWith(kind ResponseKind, message string) Outcome {
	return Outcome{
		Action: ActionRespond,
		Response: Response{
			Kind:    kind,
			Message: message,
		},
	}
}

func requirePrincipal(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.Principal.UserID == "" {
		return respondWith(ResponseUnauthenticated, "authentication required"), nil
	}
	return continueWith(request), nil
}

func normalizeProductID(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	request.ProductID = strings.TrimSpace(request.ProductID)
	return continueWith(request), nil
}

func requireTenantAccess(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.TenantID != request.Principal.TenantID {
		return respondWith(ResponseForbidden, "tenant access denied"), nil
	}
	return continueWith(request), nil
}

func validateOrder(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.ProductID == "" || request.Quantity <= 0 {
		return respondWith(ResponseInvalid, "product and positive quantity are required"), nil
	}
	return continueWith(request), nil
}

type OrderCreator interface {
	CreateOrder(context.Context, string, string, int) (string, error)
}

func createOrderStep(create OrderCreator) Step {
	return Step{
		Name: "create-order",
		Handle: func(
			ctx context.Context,
			request CreateOrderRequest,
		) (Outcome, error) {
			id, err := create.CreateOrder(
				ctx,
				request.TenantID,
				request.ProductID,
				request.Quantity,
			)
			if err != nil {
				return Outcome{}, err
			}
			return respondWith(ResponseCreated, "created order "+id), nil
		},
	}
}

func newCreateOrderChain(create OrderCreator) Chain {
	return NewChain(
		Step{Name: "require-principal", Handle: requirePrincipal},
		Step{Name: "normalize-product-id", Handle: normalizeProductID},
		Step{Name: "require-tenant-access", Handle: requireTenantAccess},
		Step{Name: "validate-order", Handle: validateOrder},
		createOrderStep(create),
	)
}
~~~

Chain giữ một bản sao của slice Step được truyền vào, nên caller không thể đổi thứ tự bằng cách sửa lại chính slice ban đầu sau khi dựng chain. Bản sao này chỉ bao phủ các Step bên ngoài. Nếu một hàm Handle đóng trên một dependency mutable, dependency đó vẫn cần quy tắc ownership và an toàn đồng thời riêng. Trong ví dụ, OrderCreator là interface phía use case cần; phần lưu đơn có thể được cung cấp bởi adapter.

ActionContinue mang theo request tiếp theo. normalizeProductID tạo một giá trị request mới rồi chuyển nó đi; nó không ghi đè vào request do caller giữ. ActionRespond kết thúc dispatch tại bước hiện tại. `Response.Kind` mô tả kết quả của use case, không chứa mã HTTP; adapter ở tầng transport ánh xạ kết quả đó thành status code và body phù hợp. Chain vì thế không phải tự biết giao thức nào đang gọi nó.

## Truy vết cho thấy short-circuit và thứ tự

Request hợp lệ có Principal của user u-17 trong tenant north; tenant đích cũng là north, ProductID là chuỗi có khoảng trắng ở hai đầu và Quantity bằng 2.

| Bước | Kiểm tra hoặc thay đổi | Kết quả |
| --- | --- | --- |
| require-principal | Principal có UserID | Tiếp tục |
| normalize-product-id | Bỏ khoảng trắng quanh ProductID | Request kế tiếp mang mã đã chuẩn hóa |
| require-tenant-access | Tenant đích trùng tenant trong Principal | Tiếp tục |
| validate-order | Mã sản phẩm không rỗng, số lượng dương | Tiếp tục |
| create-order | Gọi OrderCreator đúng một lần trong lượt dispatch này | ResponseCreated, HandledBy là create-order |

Bước cuối trả ActionRespond nên vòng lặp kết thúc ngay. Không policy nào phía sau có cơ hội ghi đơn lần hai. Nếu CreateOrder trả error, Chain dừng tại đó và gắn tên bước vào error để caller có thể xác định nơi lỗi phát sinh. Error không bị đổi thành một response thành công, và Chain cũng không tự retry thao tác có side effect.

Bây giờ đổi riêng tenant đích thành south nhưng giữ Principal của north. require-tenant-access trả ResponseForbidden; validate-order và create-order không chạy. Việc dừng sớm vừa tránh thao tác không được phép, vừa ngăn các bước sau làm lộ thêm thông tin.

Nếu request đồng thời có Quantity bằng 0, thứ tự vẫn quyết định phản hồi. Với kiểm tra quyền đứng trước validation, use case trả ResponseForbidden. Nếu đưa validate-order lên trước, client nhận ResponseInvalid và biết thêm rằng request sai số lượng dù không có quyền ở tenant đó. Adapter có thể ánh xạ các kết quả này sang status phù hợp, nhưng thứ tự policy vẫn quyết định thông tin nào được tiết lộ. Đây không chỉ là chuyện sắp xếp code; order là một phần của policy quan sát được.

## Request được truyền thế nào và ai sở hữu kết quả?

Request trong ví dụ chỉ gồm struct lồng nhau có các field scalar. Khi một hàm nhận request theo value, việc thay ProductID trong bản sao của handler không thay struct mà caller ban đầu giữ. Sau đó handler trả request đã sửa trong Outcome để Chain dùng cho bước tiếp theo.

Cách này thay đổi nếu request có map, slice, pointer hoặc object tham chiếu khác. Gán struct khi đó chỉ sao chép field; dữ liệu mutable bên dưới có thể vẫn được chia sẻ. Nếu một policy sửa map hoặc phần tử slice, bước trước, bước sau hoặc caller có thể nhìn thấy cùng thay đổi. Hãy chọn rõ một hợp đồng: request chỉ đọc; policy tạo bản sao độc lập cho phần cần sửa; hoặc một bước cụ thể sở hữu việc biến đổi. Không để mỗi handler tự đoán.

Chain sở hữu thứ tự đã được dựng và chịu trách nhiệm gọi từng step tối đa một lần trong lượt chạy tuần tự này. Step sở hữu hành vi của nó; dependency mà closure nắm giữ có lifecycle riêng. Handler ghi đơn sở hữu điểm phát sinh side effect. Vì vậy, Chain có thể bảo đảm không tự dispatch lại một Step sau khi nó đã trả kết quả, nhưng không thể bảo đảm bên trong Step không gọi dependency hai lần, cũng không thể biến thao tác ghi thành exactly-once.

## Request rơi khỏi cuối chuỗi phải có kết quả rõ ràng

Nếu mọi Step đều trả ActionContinue, Dispatch trả ErrUnhandled thay vì trả một Response zero-value. Với một router, ta có thể thêm catch-all cuối để tạo 404. Với chuỗi policy dự kiến luôn kết thúc ở use case, ErrUnhandled thường cho thấy cấu hình thiếu bước cuối và cần được ghi log hoặc đưa vào metric.

HandledBy cho biết Step nào đã tạo response; lỗi được gắn tên Step trước khi truyền ra ngoài. Có thể dùng thông tin đó trong log, trace hoặc metric mà không đưa tên nội bộ hay dữ liệu nhạy cảm ra client. Không nên ghi token hoặc toàn bộ request body chỉ để tìm handler chặn luồng. Nếu nhiều Step trùng tên, dấu vết này khó phân biệt, nên tên Step cần ổn định và có ý nghĩa.

Debug cũng phải phân biệt ba tình huống: policy từ chối có chủ đích, handler trả lỗi thực thi, và request không ai nhận. Ba kết quả này cần telemetry và cách chuyển đổi ở lớp transport khác nhau. Gộp cả ba thành “không được xử lý” sẽ làm mất thông tin cần để điều tra.

## Chain of Responsibility không đồng nghĩa với mọi middleware

Chain trong sách nối handler bằng successor và chuyển cùng request cho đến khi một handler nhận nó. Đoạn Go trên dùng slice và vòng lặp để thể hiện cùng quyết định, đồng thời làm rõ một bước chỉ tiếp tục hoặc kết thúc. Nó phù hợp khi các policy độc lập cần được thay đổi thứ tự hoặc thay thành viên.

HTTP middleware thường có dạng hàm bọc một Handler khác. Middleware có thể làm việc trước và sau lời gọi tiếp theo, thêm context, ghi log thời lượng hoặc chặn request mà không gọi handler bên trong. Đó là hình thức Decorator có luồng next rõ ràng; xem [Decorator, middleware và instrumentation](/vi/notes/go/decorator-middleware-and-instrumentation/). Đừng nhầm hai giao diện chỉ vì cả hai thường được xếp thành chuỗi.

Nếu toàn bộ logic có bốn nhánh cố định và chỉ một nơi dùng, một hàm switch rõ ràng có thể dễ đọc hơn. Pattern này đáng dùng khi thứ tự hoặc thành viên của chuỗi là điểm thay đổi thực sự. Đổi lại, người đọc phải theo dõi cấu hình chuỗi và điều tra handler nào đã dừng request.

## Tự kiểm tra: một policy không gọi bước kế tiếp thì response thế nào?

Trong cách viết Chain nhận callback next, handler có thể không gọi callback: nếu nó cũng không tự tạo response, kết quả phụ thuộc contract của caller và transport; caller có thể nhận kết quả rỗng hoặc không có response từ các bước phía sau. Không thể kết luận mọi trường hợp đều treo. Nếu handler gọi callback hai lần, side effect phía sau có thể chạy lặp.

Trong phiên bản ở đây, handler không được truyền callback next. Nó trả ActionContinue hoặc ActionRespond, còn Dispatch tự chạy đúng một lượt qua slice. Bước không trả kết quả tiếp tục hay dừng hợp lệ sẽ thành lỗi; hết chuỗi mà chưa có response sẽ thành ErrUnhandled. Cấu trúc này không ngăn handler tự gọi dependency nhiều lần, nên thao tác ghi vẫn cần quy tắc idempotency khi phù hợp.

## Đọc tiếp

- [Decorator, middleware và instrumentation](/vi/notes/go/decorator-middleware-and-instrumentation/)
- [Adapter, Facade và hợp đồng bên ngoài](/vi/notes/go/adapter-facade-and-external-contracts/)
- [Bridge và hai chiều thay đổi độc lập](/vi/notes/go/bridge-and-implementation-variation/)
- [Builder, Prototype và cấu hình phức tạp](/vi/notes/go/builder-and-prototype-data-construction/)
- [Interface trong Go](/vi/notes/go/interfaces/)
- [Xử lý lỗi](/vi/notes/go/errors/)

### Nguồn

- *Head First Design Patterns, Second Edition*, Phụ lục: “Chain of Responsibility”, PDF tr. 640–641. Bài dùng lại tình huống email và trade-off trong sách, rồi chuyển thành policy cho request tạo đơn.
- [Go language specification](https://go.dev/ref/spec): phép gán struct sao chép các field theo giá trị; các field chứa tham chiếu vẫn cần được theo dõi riêng. Đặc tả hiện hành ghi phiên bản ngôn ngữ Go 1.27 tại ngày 27/11/2026.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, phát hành ngày 10/11/2026, là bản ổn định hiện hành khi rà soát ngày 27/11/2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): truyền Context rõ ràng qua chuỗi gọi và xử lý/return error tường minh.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên rõ ràng và cách đơn giản nhất diễn đạt được ý định; đây là hướng dẫn phong cách, không phải bảo đảm của ngôn ngữ.


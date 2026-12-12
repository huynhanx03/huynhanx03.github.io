---
title: "Ports, adapter và ranh giới dữ liệu trong Go"
category: "Go"
tags: ["golang", "architecture", "ports-and-adapters", "clean-architecture"]
description: "Theo cùng một use case qua HTTP, worker, dữ liệu ứng dụng và database; hiểu port, adapter, hướng phụ thuộc và phạm vi của context."
updated: 2026-11-08
translationKey: "go/architecture-ports-adapters-and-data-boundaries"
---

Một đơn hàng có thể được tạo bởi người dùng gửi HTTP request hoặc bởi worker đọc một message. Hai đầu vào có thể khác tên field, format và quy tắc xác nhận. Nhưng nếu cả hai yêu cầu cùng có nghĩa là “tạo đơn”, ta không muốn sao chép quy tắc kiểm tra số lượng vào hai đường xử lý rồi chờ chúng lệch nhau. Ta muốn mỗi đầu vào được chuyển về cùng một input của use case, còn HTTP và queue vẫn giữ quyền quyết định cách nhận dữ liệu, trả response, acknowledge hay retry.

Bài này lần theo một lần tạo đơn từ transport DTO qua use case, port lưu trữ, adapter PostgreSQL và kết quả trả về. Ta sẽ phân biệt **luồng gọi lúc chạy** với **hướng phụ thuộc khi biên dịch**, rồi xem dữ liệu nào được phép đi qua mỗi ranh giới. Bạn nên biết [hàm và error](/vi/notes/go/functions/), [cách xử lý lỗi](/vi/notes/go/errors/), [interface trong Go](/vi/notes/go/interfaces/), cùng [cách tổ chức package và dependency](/vi/notes/go/packages-cohesion-and-dependencies/). [Bài về interface phía dùng](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) đi sâu hơn vào cách chọn một hợp đồng nhỏ.

Các đoạn code tập trung vào ranh giới và được suy luận, chưa chạy. `CreateOrderData`, `PlaceOrderInput` và các DTO chỉ giữ dữ liệu; quy tắc nghiệp vụ ở use case theo quy ước của repository. Ví dụ giả định caller truyền `context.Context` hợp lệ, adapter đã được dựng ở composition root, và `OrderWriter.Create` có hợp đồng rõ với storage. Phần triển khai SQL, transaction, xử lý trùng lặp khi worker retry, authorization và schema validation đầy đủ nằm ngoài fragment.

## Kiến trúc giúp nhìn thấy use case và giữ những lựa chọn có ích

Trong *Clean Code*, chương “Independence” gom mục tiêu của kiến trúc thành bốn nhu cầu. Chúng cùng quan trọng, nhưng kiến trúc bắt đầu từ việc làm cho mục đích của hệ thống hiện ra rõ ràng.

**Use case — cấu trúc cho thấy hệ thống làm gì.** Sách dùng ứng dụng giỏ hàng: nhìn vào kiến trúc nên nhận ra các luồng của một giỏ hàng. Kiến trúc không quyết định phần lớn hành vi chi tiết và chỉ để ngỏ một số ít lựa chọn hành vi. Giá trị chính của nó là làm hành vi dễ thấy ở cấp cao: lớp, hàm hoặc module có tên nói rõ công việc và được đặt ở vị trí nổi bật. Trong ví dụ của bài này, `PlaceOrder` nên dễ tìm hơn chi tiết của HTTP framework hay driver database. Điều đó giúp người đọc định vị quy tắc; tự nó chưa chứng minh quy tắc đúng.

**Operation — mỗi use case phải đáp ứng nhu cầu vận hành của nó.** Vai trò kiến trúc ở đây trực tiếp hơn: một luồng có thể cần thông lượng 100.000 giao dịch mỗi giây, luồng khác có thể cần truy vấn khối dữ liệu trong vài mili giây. Đây là ví dụ của sách để cho thấy tải và độ trễ phải được xét theo từng use case, không phải lời hứa hiệu năng cho mọi hệ thống. Sách nêu nhiều cách tổ chức thực thi: các service chạy song song trên nhiều máy; nhiều lightweight thread chia sẻ một không gian địa chỉ trong một process; một vài process với không gian địa chỉ tách biệt; hoặc một chương trình monolith trong một process. Kiến trúc tốt không mặc định phải dùng tất cả các cách ấy. Nó giữ khả năng chọn cách phù hợp nếu các component được cô lập đúng mức và giao tiếp giữa chúng không bị gắn chặt vào một hình thức thực thi duy nhất. Một monolith phụ thuộc sâu vào cấu trúc một process sẽ khó chuyển sang nhiều thread, process hay service hơn. Trong Go, goroutine là một lựa chọn thực thi ở cấp runtime; không nên đồng nhất nó với OS thread hay cho rằng đổi goroutine thành service chỉ là đổi cấu hình.

**Development — các nhóm cần có thể phát triển phần việc tương đối độc lập.** Khi tổ chức có nhiều nhóm và mối quan tâm, kiến trúc nên chia hệ thống thành các component đủ cô lập để nhóm này không liên tục chặn nhóm kia. Sách liên hệ điều đó với Conway’s Law và Single Responsibility Principle (SRP): cấu trúc cần hỗ trợ cách tổ chức thật sự phát triển sản phẩm. Ranh giới package chỉ hữu ích khi đi kèm hợp đồng và phạm vi thay đổi đủ rõ; thêm package không tự làm các nhóm độc lập.

**Deployment — build nên sẵn sàng được đưa vào chạy.** Mục tiêu sách gọi là “immediate deployment”: tránh một quy trình mong manh phải chạy hàng chục script cấu hình, sửa property hoặc tạo thủ công thư mục và file theo đúng thứ tự. Việc cô lập cũng áp dụng cho component điều phối hệ thống: chúng phải khởi động, tích hợp và giám sát các component còn lại một cách đáng tin cậy. Đây là mục tiêu giảm ma sát triển khai, không có nghĩa hệ thống thực tế không cần cấu hình hay kiểm tra môi trường.

**Leaving options open — giữ lựa chọn mở chừng nào còn có ích.** Lúc bắt đầu, ta có thể chưa biết hết use case, tải vận hành, cấu trúc nhóm hay yêu cầu triển khai; ngay cả khi đã biết, các mục tiêu ấy vẫn đổi theo vòng đời sản phẩm. Sách đề xuất dùng những nguyên tắc kiến trúc có chi phí hợp lý để tạo các component cô lập, qua đó giữ lại nhiều cách thay đổi khi cần. “Dễ thay đổi” không có nghĩa dự đoán trước mọi tương lai hoặc trừu tượng hóa mọi thứ. Hãy giữ một lựa chọn mở khi lợi ích của nó đáng với chi phí của ranh giới, rồi chọn cách thực thi theo yêu cầu đã quan sát được.

Điều đó không có nghĩa kiến trúc phải làm hệ thống thành microservice. Một chương trình một process có thể là lựa chọn đúng; hệ khác cần goroutine, nhiều process, hoặc nhiều service. Nếu code giả định mọi phần phải sống trong một process và chỉ nói chuyện theo cách gắn chặt với nó, chuyển sang cách vận hành khác sẽ tốn công. Ranh giới hợp lý giữ cho thay đổi khả thi hơn, nhưng không làm việc tách hệ thống sau này miễn phí. Tương tự, chia code để nhiều team làm song song chỉ có ích khi các phần thật sự có API và lịch thay đổi đủ độc lập; thêm nhiều package không tự giải được vấn đề phối hợp.

Clean Architecture là một cách vẽ các mối quan hệ ấy. Chương 27 đặt nó cạnh Hexagonal Architecture (Ports and Adapters) của Alistair Cockburn, DCI của James Coplien và Trygve Reenskaug, cùng BCE của Ivar Jacobson. Sách ghi nhận Steve Freeman và Nat Pryce đã dùng Ports and Adapters trong *Growing Object-Oriented Software, Guided by Tests*. Tên gọi và chi tiết của các trường phái khác nhau, nhưng điểm chung là tách business rules khỏi giao diện và cơ chế bên ngoài. Những vòng tròn dưới đây là bản đồ để suy nghĩ, không phải yêu cầu mỗi project phải có đúng bốn thư mục.

| Vùng trong bản vẽ | Câu hỏi | Ví dụ trong luồng tạo đơn |
| --- | --- | --- |
| **Entities** | Quy tắc kinh doanh cốt lõi nào ít phụ thuộc một ứng dụng cụ thể? | Các quy tắc đơn hàng có thể được nhiều ứng dụng dùng chung. |
| **Use cases** | Ứng dụng phối hợp dữ liệu và quy tắc nào để đạt một mục tiêu? | Kiểm tra yêu cầu tạo đơn, điều phối dữ liệu và nơi lưu, trả mã đơn. |
| **Interface adapters** | Dữ liệu bên ngoài được đổi sang dạng nào mà use case cần? | HTTP handler, worker, presenter và adapter database. |
| **Frameworks and drivers** | Công cụ hoặc giao thức cụ thể nào giao tiếp với hệ thống bên ngoài? | `net/http`, queue client, `database/sql`, driver PostgreSQL; thường chủ yếu là chi tiết và glue code. |

Chương 27 gắn các ranh giới này với năm kết quả: business rules không bị trói vào framework, có thể được kiểm tra mà không dựng UI hoặc database, UI có thể đổi, database có thể được thay, và policy không phải biết giao diện của external service. “Có thể thay” không có nghĩa migration dữ liệu hay khác biệt transaction biến mất; ý ở đây là package policy không import những kiểu và tên cụ thể của công cụ bên ngoài. Thư mục ngoài cùng thường chứa framework, database và công cụ; phần code ta viết ở đó nên chủ yếu là glue code để nói chuyện với vòng bên trong.

Tên `Entities` trong sách không bắt buộc mọi repository phải tạo một package `entity` rồi đặt business method lên model. Theo sách, entity giữ các quy tắc kinh doanh rộng và ổn định nhất; use case điều phối chúng để thực hiện quy tắc riêng của ứng dụng. Entity có thể là object có method hoặc tập dữ liệu đi cùng function. Một thay đổi ở điều hướng trang hay bảo mật của một ứng dụng không nên làm entity đổi theo; thay đổi cách ứng dụng thực hiện use case thì có thể làm lớp use case đổi, nhưng không nên kéo UI, database hay framework vào đó. Quy tắc repository này yêu cầu model/entity/DTO chỉ giữ field, tag hoặc accessor đơn giản; business rule ở service/use case. Vì vậy bài để `PlaceOrder` giữ validation/điều phối và truyền `CreateOrderData` qua port; đây là cách thích ứng với quy ước dự án, không phải yêu cầu Go hay hình dạng duy nhất của Clean Architecture. Khi policy không phụ thuộc HTTP và database, ta có thể kiểm tra nó mà không dựng UI, database, web server hoặc thành phần bên ngoài khác. Điều đó tạo điều kiện cho test, nhưng không tự chứng minh logic đúng.

Chương sách cũng không bắt buộc đúng bốn vòng tròn. Có thể cần ít hơn hoặc nhiều hơn; khi đi vào trong, mức trừu tượng và policy tăng dần, còn chi tiết cụ thể nằm phía ngoài. Điều cốt lõi là source code phụ thuộc hướng vào policy ổn định hơn; chi tiết HTTP, database hay framework không được buộc phần trong import tên và kiểu dữ liệu của chúng.

## Luồng chạy và hướng phụ thuộc là hai câu chuyện khác nhau

Trước tiên, nhìn đường đi của một request lúc chương trình đang chạy. Hai adapter đi vào cùng một use case; use case gọi qua port lưu đơn. Adapter PostgreSQL đáp ứng port đó và thực hiện lệnh database.

```mermaid
flowchart LR
  H[HTTP adapter] -->|DTO thành input| U[PlaceOrder use case]
  W[Worker adapter] -->|message thành input| U
  U -->|gọi Create| P[OrderWriter port]
  P -. được cài bởi .-> A[PostgreSQL adapter]
  A -->|SQL| DB[(PostgreSQL)]
  U -->|output| H
  U -->|output hoặc error| W
```

Mũi tên liền biểu diễn lời gọi hoặc kết quả lúc chạy; mũi tên chấm biểu diễn quan hệ cài đặt. Port là hành vi use case cần. Khi method của interface được gọi, Go dispatch tới adapter cụ thể đã được truyền vào lúc khởi động. Ở đây không cần service biết driver nào sẽ xử lý lệnh.

Giờ nhìn quan hệ import khi biên dịch. Adapter PostgreSQL cần import package khai báo kiểu `CreateOrderData` và `OrderWriter` để cài method. Use case không import ngược package PostgreSQL. Điểm khởi động có thể import cả hai để lắp chúng lại.

```mermaid
flowchart LR
  H[HTTP package] --> U[orderapp: use case và port]
  W[worker package] --> U
  A[postgres package] -. import kiểu / implement port .-> U
  M[cmd/api hoặc cmd/worker] --> H
  M --> W
  M --> A
  M --> U
  A --> DB[(PostgreSQL)]
```

Các mũi tên package chỉ quan hệ mã nguồn, không phải thứ tự xử lý request. Khi `PlaceOrder` gọi `OrderWriter.Create`, runtime đi từ use case qua interface tới PostgreSQL adapter; source dependency vẫn đi từ adapter vào package của use case. Hai hướng này có thể khác nhau nhờ một hợp đồng được đặt ở ranh giới. Đó là một ứng dụng của Dependency Inversion Principle; xem [bài SOLID](/vi/notes/fundamentals/solid/) để phân biệt đầy đủ DIP với Dependency Injection.

## Use case giữ input, output và quy tắc ứng dụng

Hai adapter có format riêng, nên use case không nhận trực tiếp một `http.Request`, JSON DTO hay message của queue. Nó nhận một cấu trúc dữ liệu do application định nghĩa. Port lưu trữ nhận một hợp đồng dữ liệu do application sở hữu, không dùng row type của driver. Use case có thể chuyển từ input sang kiểu port riêng khi hai ranh giới có mục đích khác nhau.

```go
package orderapp

import (
    "context"
    "errors"
    "fmt"
)

var ErrInvalidOrder = errors.New("invalid order")

type LineInput struct {
    SKU      string
    Quantity int
}

type PlaceOrderInput struct {
    CustomerID string
    Lines      []LineInput
}

type PlaceOrderOutput struct {
    OrderID string
}

// CreateOrderData là dữ liệu application gửi qua storage port; adapter tự map sang row hoặc tham số SQL.
type CreateOrderData struct {
    CustomerID string
    Lines      []CreateOrderLineData
}

type CreateOrderLineData struct {
    SKU      string
    Quantity int
}

// OrderWriter là capability PlaceOrder cần để lưu một đơn.
type OrderWriter interface {
    Create(context.Context, CreateOrderData) (string, error)
}

type PlaceOrder struct {
    orders OrderWriter
}

func NewPlaceOrder(orders OrderWriter) *PlaceOrder {
    return &PlaceOrder{orders: orders}
}

func (uc *PlaceOrder) Execute(
    ctx context.Context,
    input PlaceOrderInput,
) (PlaceOrderOutput, error) {
    if input.CustomerID == "" || len(input.Lines) == 0 {
        return PlaceOrderOutput{}, ErrInvalidOrder
    }

    lines := make([]CreateOrderLineData, len(input.Lines))
    for i, line := range input.Lines {
        if line.SKU == "" || line.Quantity <= 0 {
            return PlaceOrderOutput{}, fmt.Errorf("line %d: %w", i, ErrInvalidOrder)
        }
        lines[i] = CreateOrderLineData{SKU: line.SKU, Quantity: line.Quantity}
    }

    orderID, err := uc.orders.Create(ctx, CreateOrderData{
        CustomerID: input.CustomerID,
        Lines:      lines,
    })
    if err != nil {
        return PlaceOrderOutput{}, fmt.Errorf("create order: %w", err)
    }
    return PlaceOrderOutput{OrderID: orderID}, nil
}
```

`CreateOrderData` và các kiểu input/output chỉ mang dữ liệu; `Execute` giữ invariant: phải có khách hàng, ít nhất một dòng, SKU không rỗng và quantity dương. Nó chuyển từng dòng input thành dữ liệu mà storage port nhận, rồi gọi port. Nếu input vi phạm rule, `OrderWriter.Create` chưa được gọi. Nếu storage trả lỗi, use case thêm ngữ cảnh và giữ nguyên nguyên nhân để caller quyết định. Constructor giả định nhận port khác nil; kiểm tra cấu hình adapter là việc của composition root.

Hợp đồng của `Create` trong ví dụ chỉ trả ID khi lưu thành công và trả lỗi khi không hoàn tất theo cách adapter có thể xác nhận. Fragment chưa giải quyết trường hợp commit thành công nhưng response bị mất, hoặc message được gửi lại sau đó. Một worker tạo đơn không được coi mọi lỗi là an toàn để retry: production cần một hợp đồng idempotency hoặc cách đối soát kết quả chưa rõ. Ta không thể suy ra điều đó chỉ từ chữ ký `Create`.

## Mỗi đầu vào được đổi ở adapter của nó

Giả sử HTTP nhận `customer_id` và `lines`, còn worker nhận `buyer_ref` và `products`. Đây là hai schema bên ngoài. Adapter kiểm tra biểu diễn có đọc được và đủ trường bắt buộc, rồi đổi chúng thành `PlaceOrderInput`. Nếu ngày mai JSON field đổi tên, mapper HTTP cần sửa; message worker và use case không nên phải đổi theo.

```go
package transport

import "example.com/shop/internal/orderapp"

type httpLine struct {
    SKU      *string `json:"sku"`
    Quantity *int    `json:"quantity"`
}

type createOrderRequest struct {
    CustomerID *string     `json:"customer_id"`
    Lines      *[]httpLine `json:"lines"`
}

type queueLine struct {
    Code  string
    Units int
}

type createOrderEvent struct {
    BuyerRef    string
    Products    []queueLine
}

func fromHTTP(req createOrderRequest) (orderapp.PlaceOrderInput, error) {
    if req.CustomerID == nil || req.Lines == nil {
        return orderapp.PlaceOrderInput{}, ErrMalformedRequest
    }

    lines := make([]orderapp.LineInput, len(*req.Lines))
    for i, line := range *req.Lines {
        if line.SKU == nil || line.Quantity == nil {
            return orderapp.PlaceOrderInput{}, ErrMalformedRequest
        }
        lines[i] = orderapp.LineInput{SKU: *line.SKU, Quantity: *line.Quantity}
    }
    return orderapp.PlaceOrderInput{CustomerID: *req.CustomerID, Lines: lines}, nil
}

func fromWorker(event createOrderEvent) orderapp.PlaceOrderInput {
    lines := make([]orderapp.LineInput, len(event.Products))
    for i, line := range event.Products {
        lines[i] = orderapp.LineInput{SKU: line.Code, Quantity: line.Units}
    }
    return orderapp.PlaceOrderInput{CustomerID: event.BuyerRef, Lines: lines}
}
```

`ErrMalformedRequest` thuộc package transport trong fragment này; phần khai báo bị lược khỏi code block. Pointer ở HTTP DTO chỉ giúp phân biệt field bị thiếu với field được gửi nhưng mang zero value. Worker event đã được giải mã và kiểm tra schema trước khi `fromWorker`; nếu message thiếu bắt buộc, adapter xử lý theo giao thức của queue trước khi gọi use case. Các DTO vẫn là dữ liệu thuần, không có method nghiệp vụ.

Hai đường dẫn sau đó gọi cùng một method:

```go
input, err := fromHTTP(request)
if err != nil {
    // HTTP adapter trả lỗi biểu diễn, chẳng hạn 400.
    return
}

output, err := placeOrder.Execute(r.Context(), input)
```

Worker dùng cùng input nhưng nguồn cancellation khác:

```go
func (w *Worker) Handle(jobCtx context.Context, event createOrderEvent) error {
    input := fromWorker(event)
    _, err := w.placeOrder.Execute(jobCtx, input)
    return err
}
```

Với dữ liệu `C-7`, một dòng `{SKU: "BOOK-1", Quantity: 2}`, cả hai mapper tạo cùng `PlaceOrderInput`. Use case qua validation rồi gọi `Create` với `CreateOrderData{CustomerID: "C-7", Lines: [...]}`. Nếu PostgreSQL adapter lưu thành công và trả `O-42`, use case trả `PlaceOrderOutput{OrderID: "O-42"}`. HTTP adapter chiếu output thành status `201` và JSON `{"order_id":"O-42"}`. Worker trả nil để runner acknowledge theo hợp đồng của queue; nếu có error, runner áp dụng chính sách retry hoặc dead-letter. Use case không cần biết status HTTP, message ack hay queue client.

## Data qua boundary không nên mang theo chi tiết của adapter

Clean Architecture yêu cầu dữ liệu qua ranh giới phải ở dạng thuận tiện cho phần trong. Sách cho phép truyền tham số hàm, struct/DTO đơn giản, map hoặc object; cách đóng gói không quan trọng bằng việc dữ liệu không kéo dependency bên ngoài vào inner code. Trong ví dụ Go này, struct có kiểu giúp hợp đồng hiện rõ, nhưng map không tự nhiên là sai nếu nó vẫn giữ ranh giới độc lập. Controller có thể đổi JSON thành `PlaceOrderInput`, database adapter có thể đổi `CreateOrderData` thành câu lệnh SQL, và presenter có thể đổi `PlaceOrderOutput` thành response.

| Ranh giới | Dữ liệu đi qua | Không nên đẩy qua boundary |
| --- | --- | --- |
| HTTP → use case | `PlaceOrderInput` do app định nghĩa | `*gin.Context`, `http.Request`, JSON decoder hoặc header map |
| Worker → use case | Cùng `PlaceOrderInput` | Queue message type, acknowledgement handle hoặc SDK client |
| Use case → storage port | `CreateOrderData` do application sở hữu và kết quả theo hợp đồng | `*sql.Rows`, ORM row, database model có import driver |
| Use case → caller | `PlaceOrderOutput` và error nghiệp vụ | HTTP status, response writer hay lệnh ack queue |

Không phải lúc nào mỗi struct cần một struct mapping tương ứng. Nếu format giống nhau và không có dependency xấu, có thể dùng chung kiểu đơn giản. Nhưng đừng đưa entity gắn với một lớp ngoài hoặc database row vào inner code chỉ để khỏi tạo kiểu qua boundary: làm vậy có thể buộc phần trong biết API và ngữ nghĩa của chi tiết bên ngoài. Đổi driver lúc đó có thể kéo code nghiệp vụ đi cùng. Mapping có chi phí, nên chỉ tạo kiểu riêng khi nó làm hợp đồng hoặc ranh giới phụ thuộc rõ hơn.

Với database, adapter chuyển `CreateOrderData` thành row hoặc tham số SQL nội bộ rồi thực hiện storage call bằng context. Khi đọc, nó map kết quả driver về dữ liệu application trước khi trả qua port. Nếu use case cần atomicity cho order và line items, hợp đồng adapter cùng transaction cần bảo đảm điều đó trong phạm vi database đã chọn. Nếu kết quả commit có thể chưa biết, idempotency và reconcile vẫn là vấn đề riêng; interface không tự cung cấp chúng.

## Một port có thể dẫn tới một lời gọi service từ xa

Luồng Order gọi Payment trong *gRPC Microservices in Go* là một ví dụ khác của cùng ranh giới. Use case gọi capability `PaymentPort`; adapter cài port đó, giữ generated gRPC client và đổi dữ liệu application thành Protobuf request. Generated stub trông như một method Go, nhưng phía sau nó vẫn marshal dữ liệu, gửi RPC qua mạng và chờ status/response. Port giúp policy của Order không import package Protobuf của Payment; nó không làm lời gọi thành local, nhanh, hay chắc chắn thành công.

```go
type ChargeInput struct {
    OrderID     string
    CustomerID  string
    AmountMinor int64
    Currency    string
}

type PaymentPort interface {
    Charge(context.Context, ChargeInput) error
}
```

`ChargeInput` là dữ liệu thuần do application định nghĩa. Adapter chuyển nó thành kiểu request được sinh từ `.proto`, gọi client và chuyển lỗi RPC về hợp đồng mà use case hiểu. Giữ generated client, request, response và status gRPC trong adapter; không để chúng len vào model hoặc use case. Cấu trúc này cũng giúp thay transport mà không đổi policy, nhưng chỉ khi adapter thật sự bảo toàn ý nghĩa của port.

Có ba chi tiết trong listing của sách cần được sửa khi áp dụng vào codebase này. Thứ nhất, mẫu `NewAdapter` gọi `defer conn.Close()` rồi trả adapter đang giữ client dùng `conn`. `defer` chạy ngay khi constructor kết thúc, nên connection bị đóng trước lần `Charge` đầu tiên. Hãy chuyển quyền sở hữu connection cho adapter hoặc composition root; đóng nó trong quá trình shutdown có trật tự. API gRPC-Go hiện hành khuyến nghị `grpc.NewClient`; xem [bài về channel và vòng đời ClientConn](/vi/notes/network/grpc-channels-resolution-and-load-balancing/) để phân biệt API, trạng thái kết nối và việc đóng tài nguyên.

Thứ hai, `Charge` trong listing tạo RPC bằng `context.Background()`. Context đó tách lời gọi Payment khỏi cancellation/deadline của use case. Truyền `ctx` nhận từ caller xuống port và generated client để khi request hết hạn hoặc bị hủy, RPC có thể dừng theo cùng lifecycle. Việc có deadline vẫn cần policy timeout phù hợp; cancellation không thể thu hồi một khoản tiền mà Payment đã commit.

Thứ ba, ví dụ đặt phép tính `TotalPrice()` trên `domain.Order` và biểu diễn tiền bằng `float32`. Theo quy ước repository, model/entity chỉ giữ dữ liệu và accessor tầm thường; phép tính và quyết định số tiền thuộc service/use case. Không dùng số chấm động nhị phân làm hợp đồng tiền tệ: chọn biểu diễn chính xác, kèm currency và quy tắc làm tròn của nghiệp vụ, rồi chuyển kết quả qua port dưới dạng dữ liệu. Nếu RPC báo lỗi sau khi Payment có thể đã ghi nhận giao dịch, một retry mù có thể thu tiền hai lần. Port phải đi cùng hợp đồng idempotency hoặc cách truy vấn/đối soát kết quả chưa rõ; xem [deadline, cancellation và retry trong gRPC](/vi/notes/network/grpc-deadlines-cancellation-and-retries/).

Sơ đồ web/database trong sách cho thấy rõ cả hai phía của boundary: controller gói input thành object thuần rồi đưa qua input boundary cho use case interactor; use case lấy dữ liệu qua data-access interface, phối hợp entities, tạo `OutputData` thuần và gửi qua output boundary tới **Presenter**. Output boundary được khai báo ở phía trong; presenter ở ngoài implement nó. Luồng chạy đi từ controller qua use case rồi mới tới presenter, nhưng source dependency vẫn chỉ về use case. Presenter đóng gói dữ liệu thành `ViewModel` cho giao diện: ngày hoặc tiền được format thành chuỗi, còn nút/menu có thể có tên và cờ bật/tắt để View chỉ cần dựng HTML. Bài này dùng dạng Go gọn hơn: use case trả `PlaceOrderOutput`, caller adapter tự chuyển nó thành HTTP response hoặc kết quả job. Đó là cách đơn giản cho ví dụ; khi cách trình bày cần một ranh giới riêng, có thể đặt output-port interface trong application và để presenter bên ngoài implement, theo đúng hướng của sách.

## Kiểm tra schema ở ngoài, kiểm tra business rule ở use case

Validation thay đổi theo câu hỏi ta đang trả lời. JSON không parse được, trường bắt buộc không có hoặc quantity không biểu diễn được thành integer là vấn đề của HTTP representation; handler trả lỗi theo API contract mà không gọi use case. Message queue sai schema được worker adapter từ chối hoặc đưa vào đường lỗi riêng của queue.

Ngược lại, quantity bằng 0 có thể được biểu diễn hoàn toàn hợp lệ trong JSON và message, nhưng không tạo được một đơn có ý nghĩa trong ví dụ này. Quy tắc `Quantity > 0` thuộc `PlaceOrder`, vì cả HTTP lẫn worker cần nhận cùng quyết định. Cả hai map số 0 thành `LineInput{Quantity: 0}`, rồi use case trả `ErrInvalidOrder` trước khi gọi storage. HTTP có thể ánh xạ lỗi đó thành `422`; worker có thể xem nó là lỗi vĩnh viễn và đưa message sang dead-letter, tùy hợp đồng vận hành của queue. Không đưa những quyết định transport đó vào use case.

Thay điều kiện để kiểm tra trace: giữ `C-7`, `BOOK-1` nhưng đổi quantity từ `2` thành `0`. Decoder vẫn đọc được biểu diễn; mapper vẫn tạo input; use case phát hiện rule vi phạm và trả `ErrInvalidOrder`. Vì vậy không có lệnh `Create` nào được gửi tới adapter và database không tạo `O-42`. Đường HTTP chuyển lỗi sang response validation; đường worker trả lỗi cho runner. Nếu cùng rule được viết riêng trong hai handler, một nơi có thể quên chặn quantity zero và hai caller sẽ có hành vi khác nhau.

## Context: chuyển tín hiệu hủy, không chuyển cả framework

Không truyền `*gin.Context`, `*echo.Context` hoặc object tương tự vào mọi package. Framework context thường chứa request, response writer, route parameter và method tiện ích dành cho HTTP. Nếu use case phụ thuộc vào nó, worker không gọi use case được nếu không giả lập HTTP; package nghiệp vụ cũng có thể bắt đầu chọn status code hoặc ghi response. Adapter nên lấy những field cần thiết ra DTO và giữ xử lý HTTP ở ngoài.

Điều đó **không** có nghĩa bỏ `context.Context` chuẩn của Go. Khi use case gọi storage hoặc dịch vụ có thể chờ I/O, nó nhận `ctx context.Context` tường minh rồi truyền xuống các method cần cancellation/deadline. HTTP handler dùng `r.Context()`; worker dùng context theo vòng đời job hoặc worker. Theo tài liệu `net/http`, context của incoming request bị hủy khi kết nối client đóng, request HTTP/2 bị hủy hoặc handler trả về. Nếu muốn một tác vụ sống sau response, đừng giữ `r.Context()` để chạy nền; hãy bàn giao công việc cho queue/worker với lifecycle của riêng nó. [Tài liệu Context của Go](https://pkg.go.dev/context#Context), [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) và [tài liệu `Request.Context`](https://pkg.go.dev/net/http#Request.Context) giải thích các hợp đồng này.

Go khuyến nghị truyền `context.Context` làm tham số đầu tiên cho function cần nó và không cất context vào field của struct. Ta cũng không đặt `CustomerID`, danh sách dòng hàng hay một tham số business tùy chọn vào `ctx.Value`; chúng là input tường minh của use case. Context dùng cho dữ liệu request-scoped cần đi qua API như cancellation, deadline, credentials hoặc tracing khi ứng dụng thật sự cần chúng. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#contexts) và [Go Style Best Practices](https://google.github.io/styleguide/go/best-practices.html) cung cấp hướng dẫn thiết kế Go; hướng dẫn style không thay thế hợp đồng của ứng dụng.

## Chọn đúng ranh giới thay vì nhân bốn vòng tròn

Một hệ thống nhỏ có thể có HTTP handler, một use case và một repository adapter trong vài package; không cần tạo đủ `entities`, `usecases`, `interfaces`, `frameworks` chỉ để trông giống hình. Ngược lại, khi framework bắt đầu rò vào nghiệp vụ, HTTP và worker viết hai bản rule, hoặc database row đi qua mọi package, đó là bằng chứng cụ thể rằng một boundary đang thiếu hoặc đặt sai.

Đây là kết luận của chương: chia lớp và giữ Dependency Rule hướng vào trong giúp policy dễ kiểm tra; khi UI, database hay framework lỗi thời, ta có thể thay chi tiết ngoài với ít xáo trộn hơn. “Ít xáo trộn” không có nghĩa thay miễn phí: migration dữ liệu, khác biệt transaction, tương thích API và vận hành vẫn cần xử lý. Clean Architecture hứa hẹn gì cũng cần đọc đúng phạm vi. Nó làm policy dễ nhìn và dễ tách khỏi một số chi tiết; nó không khiến UI, database, queue hay external service thay đổi miễn phí. Một interface chỉ có ích nếu nó giữ hợp đồng, hướng phụ thuộc hoặc capability có thể chỉ ra. Mỗi lớp mới tăng số khái niệm, mapper và chỗ điều hướng. Nếu các phần luôn đổi cùng nhau, một package nhỏ hơn có thể rõ hơn.

**Tự kiểm tra.** Một HTTP handler gọi `PlaceOrder.Execute` bằng `r.Context()`. Sau khi người dùng nhận response, worker vẫn cần thử lưu lại đơn nếu database tạm lỗi. Vì sao không đưa `*gin.Context` vào `PlaceOrder` rồi giữ nó cho retry? Context nào cần được truyền trong lần xử lý mới?

**Lời giải.** `*gin.Context` gắn với HTTP handler và chứa khả năng ghi response; nó không phải input của use case và không đại diện vòng đời worker. `r.Context()` cũng bị hủy khi handler kết thúc, nên không thể giữ nó làm context cho công việc sau response. Hãy đưa message bền vững cho worker và để worker bắt đầu lần xử lý bằng `context.Context` thuộc lifecycle của job; truyền context đó xuống `PlaceOrder.Execute` và storage trong lần chạy mới. Dùng idempotency/reconciliation nếu lần ghi trước có kết quả chưa rõ. Cả hai caller vẫn gọi cùng use case với cùng application input, nhưng mỗi lần gọi dùng context và chính sách retry của caller riêng.

[Bài SOLID](/vi/notes/fundamentals/solid/) giải thích hướng phụ thuộc và giới hạn của DIP. [Bài interface phía dùng](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) phân biệt contract với cách lắp implementation. [Bài context](/vi/notes/go/context/) đi sâu vào deadline, cancellation và `context.Context`.

## Nguồn đối chiếu

- Robert C. Martin, *Clean Code, Second Edition*, chương 24 “Independence”, PDF trang 493–495: kiến trúc hỗ trợ use case, operation, development, deployment và giữ lựa chọn khi mục tiêu thay đổi.
- Robert C. Martin, *Clean Code, Second Edition*, chương 27 “The Clean Architecture”, PDF trang 530–537: các vùng policy/adapter/framework, Dependency Rule, hướng phụ thuộc, chuyển đổi dữ liệu qua boundary, typical web/database scenario và lưu ý số vòng tròn là sơ đồ.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts): truyền Context tường minh, không lưu trong struct và dùng `Value` có phạm vi.
- [Go `context` package](https://pkg.go.dev/context#Context) và [Go `net/http.Request.Context`](https://pkg.go.dev/net/http#Request.Context): vai trò context chuẩn và thời điểm incoming HTTP request bị hủy.
- [Google Go Style Best Practices](https://google.github.io/styleguide/go/best-practices.html): hướng dẫn về package, interfaces và context; đây là style guidance cho dự án Go của Google, không phải ngữ nghĩa của ngôn ngữ.
- *gRPC Microservices in Go*, chương 5, PDF trang 82–89, Figures 5.1–5.6 và Table 5.1: luồng Order/Payment, server-side/client-side balancing, Payment port và adapter. Các lỗi vòng đời connection, context và tiền tệ được đối chiếu với quy ước repository và tài liệu hiện hành.
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc), [gRPC-Go client creation anti-patterns](https://github.com/grpc/grpc-go/blob/master/Documentation/anti-patterns.md), [Deadlines](https://grpc.io/docs/guides/deadlines/) và [Cancellation](https://grpc.io/docs/guides/cancellation/): vòng đời ClientConn, tạo client, truyền deadline và hủy RPC.

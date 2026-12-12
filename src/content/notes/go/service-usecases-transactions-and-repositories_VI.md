---
title: "Use case, repository và ranh giới transaction trong Go"
category: "Go"
tags: ["golang", "usecase", "repository", "transactions", "database"]
description: "Theo một use case giữ hàng và tạo đơn để thiết kế repository contract, gom các thao tác database vào cùng transaction, rồi tách hiệu ứng bên ngoài khỏi atomicity cục bộ."
updated: 2026-11-01
translationKey: "go/service-usecases-transactions-and-repositories"
---

Một đơn hàng chỉ hợp lệ khi hệ thống vừa lưu được đơn, vừa giữ đủ hàng. Nếu ghi đơn trước rồi cập nhật kho sau, lỗi ở bước thứ hai có thể để lại đơn không có hàng. Nếu gọi dịch vụ thanh toán giữa hai bước, database không thể tự hoàn tác khoản tiền mà dịch vụ kia đã nhận.

Ta cần xác định use case nào đang được thực hiện, dữ liệu nào phải đổi cùng nhau, và phần nào nằm ngoài khả năng rollback của database. Bài này theo một lần đặt hàng qua use case, các repository và một transaction database. Sau đó ta thay số lượng hàng, làm lỗi một bước, rồi thêm một lời gọi dịch vụ bên ngoài để thấy ranh giới bảo đảm thực sự nằm ở đâu.

Bài nối tiếp [kiến trúc ports và adapters](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/), [nơi đặt quy tắc nghiệp vụ](/vi/notes/go/plain-models-and-service-rules/) và [error khi một thao tác có thể thành công một phần](/vi/notes/go/testing-errors-partial-success-and-transactions/). Bài [database/sql, connection pool và ownership](/vi/notes/go/sql-connections-context-and-resource-ownership/) đi sâu hơn vào vòng đời connection, rows và <code>sql.Tx</code>. Cơ chế isolation, anomalies, retry và transaction phân tán có bài chuyên sâu trong topic Database.

## 1. Một use case có thể cần nhiều lần ghi

Giả sử cửa hàng nhận yêu cầu đặt ba quyển sách. Hệ thống cần tạo một đơn, trừ ba quyển khỏi tồn kho và ghi lại ý định yêu cầu thanh toán. Ba thay đổi này có quan hệ với nhau: đơn không nên được chấp nhận nếu kho chưa giữ hàng, và payment worker không nên nhận một event cho một đơn chưa được lưu.

Mỗi lần ghi có thể thành công riêng lẻ. Vấn đề xuất hiện khi một bước sau thất bại:

| Bước | Thay đổi mong muốn |
| --- | --- |
| Tạo đơn | Lưu đơn ở trạng thái <code>pending_payment</code> |
| Giữ hàng | Giảm tồn nếu còn đủ số lượng |
| Ghi ý định gửi | Thêm event <code>PaymentRequested</code> vào outbox |

Nếu chỉ tạo đơn thành công rồi việc giữ kho thất bại, database có thể chứa một đơn không thể thực hiện. Nếu giữ kho thành công nhưng insert đơn thất bại, hàng bị giữ mà không có đơn tương ứng. Câu hỏi thiết kế không phải “mỗi repository có thể chạy câu SQL nào?” mà là “những thay đổi nào phải được commit như một nhóm để invariant của use case còn đúng?”.

## 2. Ranh giới transaction đi theo invariant

Một transaction cục bộ gom các thao tác database cần cùng thành công hoặc cùng bị hủy. Trong ví dụ, transaction có thể bao trùm việc tạo đơn, giữ kho và ghi outbox vì cả ba nằm trong cùng database và cùng phục vụ một quyết định nghiệp vụ.

Nó không cần bao trùm toàn bộ hành trình của người mua. Người mua có thể chọn sản phẩm, nhập địa chỉ, rời trang, quay lại sau; những khoảng thời gian đó không nên giữ database transaction mở. Ta mở transaction gần lúc cần áp dụng thay đổi và đóng ngay sau khi quyết định được lưu.

~~~mermaid
flowchart LR
  H[HTTP hoặc worker] --> U[PlaceOrder use case]
  U --> T[Transaction boundary]
  T --> O[Orders repository]
  T --> I[Inventory repository]
  T --> X[Outbox repository]
  T --> C[Commit cục bộ]
  C --> D[Dispatcher]
  D --> P[Payment API]
~~~

Use case quyết định ba lần ghi thuộc một operation. Adapter transaction thực hiện chúng trên cùng transaction database. Dispatcher chỉ gửi event sau commit. Vì vậy “transaction boundary” được nhìn thấy ở luồng use case, thay vì bị một repository riêng lẻ tự mở và tự commit những thao tác mà caller tưởng vẫn cùng atomic.

## 3. Mỗi tầng có một trách nhiệm khác nhau

Một use case có thể được gọi từ HTTP, queue, lệnh dòng lệnh hoặc một job. Adapter của từng đường vào chuyển dữ liệu riêng thành input chung; use case kiểm tra điều kiện nghiệp vụ và điều phối các capability; repository lưu hoặc đọc dữ liệu theo hợp đồng đã đặt ở phía caller.

| Thành phần | Quyết định hoặc hành động thuộc về nó |
| --- | --- |
| HTTP handler / worker | Đọc giao thức, xác thực định dạng, gọi use case, đổi kết quả sang response hoặc ACK |
| Use case | Xác định ý nghĩa operation, kiểm tra quy tắc nghiệp vụ và chọn nhóm thay đổi cần nguyên tử |
| Repository port | Mô tả capability lưu trữ mà use case cần, cùng semantics của kết quả |
| Database adapter | Dùng SQL và driver để thực hiện port trong transaction được truyền vào |
| Transaction runner | Mở transaction, gắn các repository vào cùng transaction, commit hoặc rollback theo kết quả callback |

Quy tắc của repository này giữ model, entity và DTO ở dạng plain data. Vì thế ta đặt validation, orchestration và status transition trong service/use case, không chuyển chúng thành method trên model. Adapter persistence vẫn có thể thực hiện một câu ghi có điều kiện để bảo vệ dữ liệu cạnh tranh; service diễn giải kết quả đó theo nghĩa nghiệp vụ.

## 4. Repository contract thuộc về phía sử dụng

Interface hữu ích trả lời một câu hỏi cụ thể của use case. <code>ReserveIfAvailable</code> nêu rõ rằng lời gọi chỉ giữ hàng nếu điều kiện còn đúng. <code>InsertPending</code> nói rõ use case tạo đơn ở trạng thái ban đầu. <code>Append</code> ghi ý định gửi event, không tuyên bố broker đã nhận event.

Hợp đồng cần mô tả điều caller được phép suy ra:

- Khi <code>ReserveIfAvailable</code> trả <code>true</code>, thay đổi tồn kho đã được thực hiện trong transaction đang dùng.
- Khi nó trả <code>false</code>, điều kiện giữ hàng không được đáp ứng; caller có thể trả lỗi nghiệp vụ phù hợp.
- Khi một method trả lỗi, caller không tự biết lỗi đến từ SQL, kết nối hay constraint; adapter nên giữ nguyên nguyên nhân để lớp trên quyết định.
- Repository không tự commit. Việc một thao tác thuộc transaction nào do use case/transaction boundary quyết định.

Đừng tạo interface CRUD tổng quát chỉ vì “sau này có thể mock”. Hãy khai báo capability nhỏ ở package use case đang dùng nó. Nếu use case cần đọc đơn, giữ kho và ghi event trong cùng transaction, hợp đồng của nó có thể cung cấp ba repository con nhưng phải ghi rõ chúng cùng chia sẻ một phạm vi transaction.

## 5. Atomicity không đồng nghĩa với mọi bảo đảm khác

Atomicity trả lời điều gì xảy ra với nhóm ghi của transaction: trong phạm vi database transaction đó, hoặc các thay đổi được commit, hoặc transaction bị rollback theo semantics của engine. Nó không tự nói rằng những transaction đồng thời luôn được chạy như thể không có cạnh tranh.

ACID còn tách atomicity khỏi isolation. Isolation là hành vi quan sát giữa các transaction đang chạy cùng lúc; consistency nói về invariant của ứng dụng và constraint database thực sự khai báo; durability phụ thuộc cấu hình, engine và mô hình sự cố. Đừng thấy chữ <code>transaction</code> rồi suy ra mọi race đã bị loại bỏ. Bài [ACID](/vi/notes/database/acid/) giải thích hợp đồng rộng hơn; bài [isolation và concurrency anomalies](/vi/notes/database/isolation-levels-and-concurrency-anomalies/) theo các lịch đọc/ghi cụ thể.

Ví dụ này dùng một conditional write cho tồn kho. Nếu invariant phụ thuộc nhiều hàng hoặc một tập bản ghi, cách cô lập phù hợp có thể cần constraint, khóa, version check hoặc isolation mạnh hơn. Các lựa chọn và anomaly cụ thể phụ thuộc database; ghi nhiều repository trong cùng transaction là điều cần thiết cho atomicity, nhưng chưa đủ để chứng minh mọi invariant concurrency.

## 6. Hợp đồng transaction nên hiện rõ trong use case

Một cách biểu đạt là đặt interface nhỏ trong package application. Callback nhận một unit of work gồm các repository có thể dùng trong cùng transaction. Adapter không truyền <code>*sql.Tx</code> vào code nghiệp vụ, nhưng lời gọi <code>Within</code> làm rõ rằng các thao tác bên trong thuộc cùng một ranh giới.

~~~go
package orderapp

import "context"

type OrderID string

type NewOrder struct {
    OperationID string
    CustomerID  string
    SKU         string
    Quantity    int64
}

type PaymentRequested struct {
    EventID string
    OrderID OrderID
}

type Orders interface {
    InsertPending(context.Context, NewOrder) (OrderID, error)
}

type Inventory interface {
    ReserveIfAvailable(context.Context, string, int64) (bool, error)
}

type Outbox interface {
    AppendPaymentRequested(context.Context, PaymentRequested) error
}

type OrderUnitOfWork interface {
    Orders() Orders
    Inventory() Inventory
    Outbox() Outbox
}

type TransactionRunner interface {
    Within(context.Context, func(context.Context, OrderUnitOfWork) error) error
}
~~~

Đây là một hợp đồng do use case sở hữu. Adapter cụ thể có thể tạo các repository bao quanh <code>*sql.Tx</code>, nhưng không làm lộ driver, kiểu row hoặc câu SQL vào package application. Bài ports/adapters giải thích vì sao hướng import đi từ adapter vào package định nghĩa port.

## 7. Unit of work phải thật sự dùng cùng transaction

Chỉ truyền một object tên <code>OrderUnitOfWork</code> chưa đủ. Cài đặt phải bảo đảm <code>Orders()</code>, <code>Inventory()</code> và <code>Outbox()</code> đều gửi câu lệnh qua cùng transaction đang hoạt động. Nếu một repository âm thầm giữ <code>*sql.DB</code> rồi gọi <code>DB.ExecContext</code>, câu lệnh đó có thể chạy ở connection khác và không được rollback cùng các thao tác còn lại.

Hợp đồng của <code>Within</code> trong ví dụ là:

1. Mở một transaction database cục bộ.
2. Tạo unit of work gắn với transaction đó.
3. Gọi callback một lần với context và unit of work.
4. Nếu callback trả lỗi, rollback transaction rồi trả lỗi.
5. Nếu callback trả nil, thử commit; nếu commit báo lỗi, trả lỗi và không coi các kết quả trước đó là đã chắc chắn được lưu.

Việc callback có thể được tự động gọi lại hay không cũng phải nằm trong hợp đồng. Phiên bản này không âm thầm chạy lại callback. Nếu adapter tự retry serialization failure bằng cách gọi lại callback, callback phải chỉ chứa thao tác database an toàn khi chạy lặp; tuyệt đối không được gọi payment API, gửi email hoặc publish trực tiếp trong callback.

## 8. Theo một use case giữ hàng và tạo đơn

Giả sử database ban đầu có <code>SKU-41</code> với năm quyển còn lại. Khách <code>C-7</code> đặt ba quyển, operation có định danh ổn định <code>order-op-17</code>. Đơn cần được tạo, kho giảm từ năm xuống hai, và outbox nhận một event thanh toán.

Use case đầu tiên kiểm tra dữ liệu đầu vào mà không cần giữ connection: customer ID và SKU phải có, quantity phải dương. Điều kiện phụ thuộc vào trạng thái hiện tại—chẳng hạn “còn hàng không?”—sẽ được bảo vệ trong operation database, không chỉ được kiểm tra trước transaction rồi tin rằng vẫn đúng.

## 9. Use case điều phối các bước cùng một ranh giới

~~~go
package orderapp

import (
    "context"
    "errors"
    "fmt"
)

var (
    ErrInvalidOrder      = errors.New("invalid order")
    ErrInsufficientStock = errors.New("insufficient stock")
)

type PlaceOrderInput struct {
    OperationID string
    CustomerID  string
    SKU         string
    Quantity    int64
}

type PlaceOrder struct {
    tx TransactionRunner
}

func (uc *PlaceOrder) Execute(ctx context.Context, input PlaceOrderInput) (OrderID, error) {
    if input.OperationID == "" || input.CustomerID == "" ||
        input.SKU == "" || input.Quantity <= 0 {
        return "", ErrInvalidOrder
    }

    var orderID OrderID
    err := uc.tx.Within(ctx, func(txCtx context.Context, work OrderUnitOfWork) error {
        createdID, err := work.Orders().InsertPending(txCtx, NewOrder{
            OperationID: input.OperationID,
            CustomerID:  input.CustomerID,
            SKU:         input.SKU,
            Quantity:    input.Quantity,
        })
        if err != nil {
            return fmt.Errorf("insert pending order: %w", err)
        }

        reserved, err := work.Inventory().ReserveIfAvailable(
            txCtx, input.SKU, input.Quantity,
        )
        if err != nil {
            return fmt.Errorf("reserve stock: %w", err)
        }
        if !reserved {
            return ErrInsufficientStock
        }

        err = work.Outbox().AppendPaymentRequested(txCtx, PaymentRequested{
            EventID: input.OperationID + ":payment-requested",
            OrderID: createdID,
        })
        if err != nil {
            return fmt.Errorf("record payment intent: %w", err)
        }

        orderID = createdID
        return nil
    })
    if err != nil {
        return "", fmt.Errorf("place order: %w", err)
    }
    return orderID, nil
}
~~~

Use case chọn thứ tự và ý nghĩa của các bước: tạo đơn pending, giữ kho, rồi ghi ý định thanh toán. Nếu callback trả lỗi ở bước nào, transaction runner phải rollback các thay đổi database trước đó. Nếu callback trả nil, runner thử commit cả ba. Use case không gọi <code>Commit</code> trên từng repository; điều đó sẽ khiến caller không biết chính xác nhóm ghi nào đi cùng nhau.

Mã minh họa dùng một SKU để làm rõ invariant. Nếu một đơn chứa nhiều dòng, ứng dụng cần quy định việc gộp các dòng trùng SKU và thứ tự giữ từng SKU. Cùng thứ tự khóa giúp giảm một số deadlock do hai transaction giữ các SKU theo thứ tự ngược nhau, nhưng không loại bỏ mọi deadlock. Cơ sở dữ liệu vẫn có thể hủy một transaction; retry phải áp dụng chính sách có giới hạn và không được lặp side effect bên ngoài.

## 10. Repository bảo vệ thao tác lưu, không sở hữu toàn bộ nghiệp vụ

Adapter kho có thể thực hiện một conditional update tương đương với:

~~~sql
UPDATE inventory
SET available = available - $1
WHERE sku = $2
  AND available >= $1;
~~~

Placeholder <code>$1</code>/<code>$2</code> là kiểu thường gặp ở PostgreSQL; driver và dialect khác có thể dùng cú pháp khác. Repository cần xác định theo cơ chế phù hợp của database xem điều kiện có được đáp ứng hay không, rồi trả <code>true</code> hoặc <code>false</code>. Bài này không coi cú pháp trên là cam kết portable hay bằng chứng về isolation của mọi engine.

Conditional write đặt điều kiện ngay tại thời điểm cập nhật, thay vì đọc số tồn rồi dựa vào một giá trị có thể đã cũ. Repository chịu trách nhiệm thực hiện capability lưu trữ đúng hợp đồng. Service/use case vẫn là nơi quyết định <code>false</code> có nghĩa là từ chối đơn, đề nghị đổi số lượng hay trả một kết quả nghiệp vụ khác.

Các constraint database cũng hữu ích: khóa duy nhất bảo vệ uniqueness, foreign key bảo vệ quan hệ đã khai báo, check constraint bảo vệ miền giá trị mà schema hỗ trợ. Chúng là lớp bảo vệ tại nơi lưu, không thay thế giải thích invariant và điều phối của use case.

## 11. Adapter transaction gắn các repository vào cùng <code>sql.Tx</code>

Go <code>database/sql</code> cung cấp <code>*sql.DB</code> như một handle an toàn cho nhiều goroutine và quản lý connection pool. Khi gọi <code>BeginTx</code>, kết quả <code>*sql.Tx</code> gắn transaction với một connection; các thao tác cần nằm trong nhóm phải dùng các method của <code>Tx</code>. Hướng dẫn Go cảnh báo không trộn lệnh <code>DB</code> bên ngoài với các lệnh đang ở transaction vì chúng có thể chạy ngoài transaction và tạo trạng thái không nhất quán.

Đoạn dưới là fragment minh họa; import và phần cài đặt binder repository được lược để tập trung vào việc truyền cùng <code>tx</code>:

~~~go
type SQLTransactionRunner struct {
    db *sql.DB
}

func (r *SQLTransactionRunner) Within(
    ctx context.Context,
    fn func(context.Context, OrderUnitOfWork) error,
) error {
    tx, err := r.db.BeginTx(ctx, nil)
    if err != nil {
        return fmt.Errorf("begin order transaction: %w", err)
    }
    defer tx.Rollback()

    work := newSQLOrderUnitOfWork(tx)
    if err := fn(ctx, work); err != nil {
        return err
    }
    if err := tx.Commit(); err != nil {
        return fmt.Errorf("commit order transaction: %w", err)
    }
    return nil
}
~~~

Đây là khung adapter để thấy luồng liên kết; chi tiết xử lý lỗi rollback, isolation options và lifecycle của connection được mở rộng ở bài kế tiếp về <code>database/sql</code>. Mỗi repository trong <code>newSQLOrderUnitOfWork(tx)</code> phải dùng chính <code>tx</code> được truyền vào. Không được tạo repository mới từ <code>*sql.DB</code> bên trong rồi gọi database ngoài transaction.

Theo API Go 1.27.3, context truyền vào <code>BeginTx</code> được dùng đến khi transaction kết thúc; nếu context bị hủy, package <code>database/sql</code> sẽ rollback và <code>Commit</code> trả lỗi. Driver vẫn ảnh hưởng hành vi hủy truy vấn. Nếu đặt isolation khác mặc định mà driver không hỗ trợ, <code>BeginTx</code> có thể trả lỗi. Vì vậy transaction runner không nên giả vờ rằng mọi driver có cùng chế độ.

## 12. Đổi điều kiện: kho chỉ còn hai quyển

Giữ nguyên customer, SKU, operation ID và request; chỉ đổi tồn ban đầu từ năm xuống hai. Khi callback tới <code>ReserveIfAvailable</code> với quantity ba, conditional write không giữ được hàng. Repository trả <code>false</code>, use case trả <code>ErrInsufficientStock</code>, transaction runner rollback.

Theo hợp đồng đã nêu, kết quả bền vững là:

| Dữ liệu | Trước | Sau lỗi giữ hàng |
| --- | --- | --- |
| Tồn <code>SKU-41</code> | 2 | 2 |
| Đơn <code>order-op-17</code> | Chưa có | Không có |
| Outbox <code>PaymentRequested</code> | Chưa có | Không có |
| Kết quả use case | Chưa chạy | Lỗi thiếu hàng |

Nếu runner chỉ rollback qua kho nhưng một repository khác ghi bằng <code>*sql.DB</code>, bảng trên không còn đúng: đơn có thể vẫn được lưu ngoài transaction. Vì thế “các repository cùng unit of work” phải được bảo đảm trong adapter, không chỉ xuất hiện trong tên interface.

## 13. Lỗi callback và lỗi commit cho ta biết khác nhau

Nếu insert đơn, giữ hàng hoặc insert outbox trả lỗi trước khi gọi commit, transaction runner có thể yêu cầu rollback. Theo giả định engine thực thi rollback như hợp đồng, các ghi trong transaction không được xem là đã commit. Nếu lỗi xảy ra ở lời gọi <code>Commit</code>, ứng dụng biết commit call báo lỗi nhưng không nên lấy những kết quả trước đó làm bằng chứng rằng dữ liệu chắc chắn chưa được lưu.

<code>database/sql</code> hướng dẫn bỏ các kết quả query/exec trên transaction nếu <code>Commit</code> lỗi. Một đứt kết nối quanh commit có thể khiến client không biết quyết định cuối của server. Bài [retry transaction và idempotency](/vi/notes/database/transaction-retries-and-idempotency/) đi sâu vào trạng thái không biết này. Ở tầng use case, trả error không đồng nghĩa caller có thể gửi lại lệnh bằng một operation ID mới.

Ví dụ dùng <code>OperationID</code> ổn định để đặt khóa duy nhất thích hợp và tra cứu kết quả cũ khi caller gửi lại cùng operation. Điều đó chỉ có ích nếu adapter và schema thực sự lưu được quan hệ giữa operation với kết quả, và hợp đồng API định nghĩa replay. Một chuỗi ID trong struct tự nó chưa tạo idempotency.

## 14. Vì sao không gọi payment API bên trong transaction?

Giả sử use case giữ transaction mở rồi gọi <code>ChargeCard</code>. Nếu payment service nhận tiền nhưng client timeout trước khi nhận response, use case không biết khoản tiền đã được tạo chưa. Rollback database chỉ tác động tới database cục bộ; nó không gửi một lệnh hoàn tác cho payment service.

Giữ transaction trong lúc chờ mạng còn kéo dài thời gian giữ connection, lock và snapshot; request chậm làm các transaction khác phải chờ hoặc tăng tranh chấp. Nếu payment service đang lỗi, database resources bị giữ trong thời gian outage. Ta vẫn chưa đạt atomicity xuyên hai hệ thống.

| Thứ tự | Lỗi có thể xảy ra | Trạng thái còn lại |
| --- | --- | --- |
| Gọi payment trước, rồi rollback DB | Payment đã charge nhưng DB không có order | Tiền đã thu, đơn không có |
| Commit DB, rồi gọi payment | Đơn đã lưu nhưng payment chưa biết hoặc thất bại | Order và payment lệch nhau |
| Gọi payment trong khi giữ DB transaction | Timeout/response mất | Không biết payment đã làm gì; DB vẫn chỉ rollback phần của nó |

Cần một workflow có trạng thái và cách đối soát, không phải transaction cục bộ dài hơn.

## 15. Outbox ghi ý định gửi cùng commit với dữ liệu

Trong ví dụ, use case ghi một event intent vào bảng outbox trong cùng transaction với đơn và tồn kho. Sau commit, dispatcher đọc các hàng pending rồi gọi dịch vụ thanh toán. Nếu process tắt trước khi gọi, hàng outbox vẫn tồn tại để một lần chạy sau thử tiếp.

Outbox tạo ra hai hệ quả cần phân biệt:

1. Transaction database có thể bảo vệ rằng order, stock và event intent cùng được commit hoặc rollback trong database đó.
2. Nó không chứng minh payment API đã nhận hoặc charge thành công. Dispatcher giao tiếp qua một ranh giới khác và cần xử lý timeout, retry và duplicate.

Nếu dispatcher gọi payment thành công rồi chết trước khi đánh dấu outbox đã gửi, lần chạy tiếp theo có thể gửi lại. Vì vậy payment command cần operation ID ổn định, còn consumer cần một hợp đồng idempotency phù hợp. Bài [partial success và transaction boundary khi test](/vi/notes/go/testing-errors-partial-success-and-transactions/) minh họa sự khác nhau giữa event intent đã lưu và event đã được broker nhận.

## 16. Outbox không biến mọi side effect thành exactly-once

“Exactly once” phải nói rõ đối tượng và ranh giới. Một consumer có thể ghi message ID đã xử lý và thay đổi dữ liệu của chính nó trong cùng transaction. Khi message được giao lặp, unique constraint hoặc bản ghi inbox cho phép bỏ qua lần lặp đó. Đây là cách xử lý lặp hiệu quả trong một kho dữ liệu cụ thể, không phải bằng chứng rằng email, thanh toán, SMS hay mọi downstream đã xảy ra đúng một lần.

Nếu consumer ghi dấu đã xử lý rồi gọi dịch vụ bên ngoài, crash giữa hai bước lại tạo một khe lỗi khác. Nếu nó gọi bên ngoài trước rồi mới ghi dấu, message giao lại có thể lặp tác động. Mỗi boundary cần định danh operation, khả năng tra cứu và chính sách retry/đối soát riêng. Chương 8 DDIA phân biệt exactly-once trong phạm vi transactional message processing với giao dịch qua các hệ thống khác nhau; bài Messaging sẽ đi sâu hơn.
## 17. Saga gồm các transaction cục bộ và bước bù

Khi quy trình đi qua database của cửa hàng và payment service, mỗi bên thường tự commit dữ liệu của nó. Một saga mô tả các bước cục bộ và hành động bù khi bước sau không thành công: tạo đơn/giữ kho, yêu cầu thanh toán, rồi xác nhận đơn; nếu thanh toán bị từ chối, giải phóng hàng và chuyển đơn sang trạng thái bị từ chối.

Hành động bù không phải rollback lịch sử. Payment đã charge có thể cần một giao dịch refund mới; refund có thể thất bại hoặc xử lý lâu. Vì vậy workflow cần trạng thái trung gian, operation ID, timeout, retry, điều kiện kết thúc và cách điều tra. Compensation là quy tắc nghiệp vụ mới nhằm đưa hệ thống tới một trạng thái chấp nhận được; nó không hứa khôi phục byte-for-byte trạng thái trước đó.

## 18. Một database transaction không phải distributed transaction

<code>sql.Tx</code> trong ví dụ chỉ điều khiển transaction của một database connection/engine thông qua driver. Gọi hai repository không tự khiến hai database khác nhau thành một transaction. Nếu dữ liệu nằm ở hai database độc lập, mỗi bên có thể commit khác thời điểm và để lại kết quả một phần.

Có các giao thức distributed transaction như two-phase commit khi tất cả participant thật sự tham gia cùng giao thức. Chúng cần coordinator, log, chuẩn bị commit và cách vận hành khi participant mất kết nối; một HTTP API thông thường không tham gia chỉ vì ứng dụng gọi nó trước <code>Commit</code>. Chi tiết 2PC và transaction phân tán thuộc các bài [distributed transaction protocols](/vi/notes/database/distributed-transaction-protocols/) và [distributed transactions and consensus](/vi/notes/database/distributed-transactions-and-consensus/).

## 19. Transaction boundary không thay thế isolation policy

Giả sử hai request đồng thời cùng đọc “còn một chỗ”, rồi mỗi request ghi một booking ở hàng khác nhau. Cả hai transaction đều có thể commit mà invariant “chỉ một người giữ chỗ cuối” bị phá, nếu isolation và cơ chế ghi không phát hiện xung đột đó. Tính nguyên tử chỉ đảm bảo nhóm thao tác của từng transaction, không nhất thiết ngăn write skew.

Ta bắt đầu bằng cách viết invariant bằng câu rõ ràng, tìm những dữ liệu mà nó phụ thuộc, rồi chọn cơ chế tại database: constraint, conditional write, locking hoặc isolation phù hợp. Không chọn mức isolation chỉ theo tên chung như <code>RepeatableRead</code>; semantics khác nhau giữa hệ quản trị. Bài Database về anomalies có timeline và triển khai cụ thể theo engine.

## 20. Một transaction dài có chi phí vận hành

Transaction có thể giữ connection, lock hoặc phiên bản dữ liệu cần cho snapshot trong lúc nó còn mở. Đặt HTTP call, chờ người dùng, mã hóa file lớn hoặc tính toán lâu trong callback làm ranh giới giữ tài nguyên dài hơn mà không tăng atomicity.

Chuẩn bị dữ liệu độc lập trước khi mở transaction; bên trong giữ các bước đọc/ghi cần bảo vệ invariant; kết thúc sớm khi đã quyết định commit hay rollback. Tuy nhiên, đừng chuyển một điều kiện phụ thuộc dữ liệu có thể thay đổi ra ngoài transaction rồi tin rằng nó còn đúng. Bài W095 về <code>database/sql</code> sẽ theo dõi connection pool, <code>Rows</code>, context và vòng đời <code>Tx</code> chi tiết hơn.

## 21. Cách đọc một repository contract

Trước khi thêm method repository, hãy thử trả lời các câu hỏi sau:

- Caller cần biết **khả năng lưu trữ** nào để hoàn thành use case?
- Điều kiện nào được kiểm tra ngay trong thao tác ghi, để tránh quyết định dựa trên dữ liệu đã cũ?
- Kết quả như <code>false</code>, <code>ErrNotFound</code> hay conflict cho phép use case suy ra điều gì?
- Method này có cần dùng cùng transaction với repository khác không?
- Adapter có thể thực hiện hợp đồng đó với database và driver đã chọn không?
- Retry có gọi lại method hay toàn bộ use case; operation có side effect ngoài không?
- Nếu commit trả lỗi, hệ thống lưu operation ID nào để tra cứu hoặc đối soát?

Câu trả lời làm hợp đồng rõ hơn và ngăn repository thành một lớp CRUD mơ hồ. Nếu use case cần một transaction nhưng interface không thể biểu đạt nhóm thao tác đó, transaction boundary đang bị giấu ở sai nơi.

## 22. Tự kiểm tra: bọc API trong transaction có làm hai hệ nguyên tử?

Một use case mở transaction database, gọi payment API, rồi commit. Payment service có thể đã nhận yêu cầu nhưng response bị mất nên client timeout; database sau đó trả lỗi commit. Ta có thể kết luận payment đã bị hoàn tác không?

**Giải thích:** Không. Database transaction chỉ có authority đối với các thao tác trong chính transaction database. Timeout làm kết quả phía client chưa rõ; lỗi commit cũng không chứng minh payment đã bị hủy. Dùng operation ID để tra cứu hoặc idempotency ở payment service; dùng local transaction để ghi dữ liệu và outbox intent; xử lý phản hồi payment qua workflow có trạng thái. Nếu nhiều participant cùng hỗ trợ giao thức distributed transaction, đó là một thiết kế khác với việc đặt lời gọi HTTP bên trong callback.

## Tài liệu đối chiếu
Muốn theo dõi event sau commit, đọc [Dual write và ranh giới phát event](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) để xem relay và cửa sổ crash; tiếp đó là [retry và idempotency của Kafka producer](/vi/notes/messaging/kafka-producer-errors-retries-and-idempotence/), [inbox và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/), rồi [projection và độ trễ khi đọc](/vi/notes/system-design/cqrs-projections-and-query-consistency/). Mỗi bài dùng ví dụ riêng. Khi nối các chặng, hãy hỏi: ID nào nhận diện lần xử lý, trạng thái nào đã bền, thứ tự nào được giữ, và retry có thể lặp hiệu ứng nào?


- *Designing Data-Intensive Applications*, 2nd ed., Chương 8, PDF trang 301–368: transaction, multi-object operations, isolation/anomalies, serializability, distributed transaction và exactly-once message processing. Các phần chuyên sâu đã được phân tuyến sang notes Database và Messaging tương ứng.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): dùng các thao tác trên <code>sql.Tx</code> trong nhóm transaction; không trộn truy vấn trên <code>DB</code> ngoài transaction; cách diễn giải lỗi commit.
- [Package <code>database/sql</code> Go 1.27.3](https://pkg.go.dev/database/sql@go1.27.3): <code>DB</code> pool, <code>BeginTx</code>, context và transaction bound connection.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): đặt interface ở phía code sử dụng khi hợp đồng cần thiết.
- [ACID](/vi/notes/database/acid/), [isolation và concurrency anomalies](/vi/notes/database/isolation-levels-and-concurrency-anomalies/), [transaction retry và idempotency](/vi/notes/database/transaction-retries-and-idempotency/), [error và thao tác thành công một phần](/vi/notes/go/testing-errors-partial-success-and-transactions/).

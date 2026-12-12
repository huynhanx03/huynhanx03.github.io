---
title: "database/sql: connection pool và vòng đời tài nguyên"
category: "Go"
tags: ["golang", "database", "database/sql", "connection-pool", "context"]
description: "Theo một request qua sql.DB, pool, Rows, Conn, Tx và context để hiểu connection bị giữ khi nào, request phải chờ ra sao, và cách chọn giới hạn dựa trên bằng chứng."
updated: 2026-11-27
translationKey: "go/sql-connections-context-and-resource-ownership"
---

Một API nhận danh sách đơn hàng. Hai request đang đọc dữ liệu và xử lý kết quả khá chậm. Request thứ ba đến đúng lúc đó, nhưng chưa thể gửi query tới database: cả hai connection trong pool của ứng dụng đều đang được giữ. Database chưa chắc đã quá tải; connection có thể chỉ đang bị giữ lâu hơn cần thiết.

Để tìm nguyên nhân, ta sẽ lần theo một thao tác từ `sql.DB` tới connection, từ connection tới `Rows`, rồi xem điều gì trả connection về pool. Sau đó ta sẽ đưa context và transaction vào cùng một trace, để biết timeout giúp dừng ở đâu và vì sao tăng giới hạn pool không phải lúc nào cũng giải quyết được hàng chờ.

## 1. `sql.DB` là handle quản lý pool

Tên `DB` dễ khiến ta tưởng đây là một kết nối trực tiếp tới database. Thực tế, `*sql.DB` là handle quản lý không hoặc nhiều connection bên dưới. Nhiều goroutine có thể dùng chung handle này; `database/sql` lấy connection rảnh trong pool hoặc mở thêm connection khi cần.

Vì vậy, một `*sql.DB` phù hợp để sống lâu cùng tiến trình và được nhiều use case dùng chung. Mở một `*sql.DB` cho mỗi request không tạo ra một pool lớn có tổ chức hơn; nó tạo thêm các pool tách rời, khó quản lý tổng số connection và khó quan sát.

Ta có thể hình dung đường đi như sau:

~~~mermaid
flowchart LR
  R[Request] --> Q[QueryContext]
  Q --> P[Pool]
  P -->|Có connection rảnh| C[Connection]
  P -->|Chạm giới hạn| W[Request đang chờ]
  W -->|Được cấp chỗ khi connection trả về| P
  C --> X[Rows / kết quả]
  X -->|Đọc xong hoặc Close| P
~~~

## 2. `sql.Open` chưa chứng minh server đang reachable

`sql.Open` tạo handle cho driver và thông tin kết nối. Với `database/sql`, lời gọi này có thể chỉ kiểm tra tham số mà chưa mở connection thật. Nếu khởi động cần xác nhận kết nối, gọi `PingContext` với context có deadline.

```go
ctx, cancel := context.WithTimeout(startupCtx, 2*time.Second)
defer cancel()

if err := db.PingContext(ctx); err != nil {
    return fmt.Errorf("ping database: %w", err)
}
```

Ping cho biết ứng dụng có thể nói chuyện với database tại thời điểm kiểm tra. Nó không chứng minh migration đã chạy, quyền trên mọi bảng đều đúng, hay các query nghiệp vụ sẽ thành công. Những điều đó cần bằng chứng riêng.

## 3. Dùng một pool có vòng đời rõ ràng

Tạo pool trong lúc dựng ứng dụng, truyền nó tới các adapter cần dùng, rồi đóng khi ứng dụng shutdown có kiểm soát. `DB.Close` ngăn query mới bắt đầu và chờ các query đã chạy xong; vì vậy nó thường thuộc lifecycle của service, không thuộc từng handler.

Đừng đặt `defer db.Close()` trong một hàm được gọi cho mỗi request. Hàm đó sẽ đóng pool sau request đầu tiên. Ngược lại, cũng đừng để mỗi package tự mở một pool mà không có chỗ quản lý cấu hình và shutdown.

## 4. Một query mượn connection trong một khoảng thời gian

Khi gọi `db.QueryContext`, `database/sql` cần một connection để thực hiện query. Query trả `*sql.Rows` thì việc dùng kết quả chưa xong: chương trình còn có thể phải gọi `Next` và `Scan` nhiều lần. Khi vòng đời kết quả kết thúc, tài nguyên liên quan mới được dọn và connection có thể quay lại pool.

Điều đó biến cách viết vòng lặp thành một quyết định về capacity. Nếu code vừa đọc một dòng, vừa gọi API chậm, vừa tiếp tục đọc dòng sau, một connection có thể bị giữ trong suốt các lần chờ mạng ấy. SQL có thể chạy nhanh mà pool vẫn thiếu connection vì tầng Go chưa kết thúc việc sử dụng `Rows`.

## 5. Đóng `Rows` khi không đọc hết

Khi `Next` đọc tới cuối tất cả result set, `database/sql` tự đóng `Rows`. Tuy vậy, hàm vẫn nên sở hữu việc dọn tài nguyên trên mọi đường thoát. `defer rows.Close()` bảo vệ trường hợp `Scan` lỗi, caller chỉ lấy vài dòng đầu, hoặc một nhánh khác return sớm.

Đoạn dưới là fragment để thấy luồng sở hữu; kiểu `OrderSummary` và imports được lược. Placeholder `$1` là cú pháp ví dụ kiểu PostgreSQL; driver/database khác có thể dùng dạng khác.

```go
func listOpenOrders(ctx context.Context, db *sql.DB) ([]OrderSummary, error) {
    rows, err := db.QueryContext(ctx, `
        SELECT id, customer_id, status
        FROM orders
        WHERE status = $1`, "open")
    if err != nil {
        return nil, fmt.Errorf("query open orders: %w", err)
    }
    defer rows.Close()

    var orders []OrderSummary
    for rows.Next() {
        var order OrderSummary
        if err := rows.Scan(&order.ID, &order.CustomerID, &order.Status); err != nil {
            return nil, fmt.Errorf("scan order: %w", err)
        }
        orders = append(orders, order)
    }
    if err := rows.Err(); err != nil {
        return nil, fmt.Errorf("iterate orders: %w", err)
    }
    return orders, nil
}
```

Nếu hàm phải dừng sau một số dòng, `defer` sẽ gọi `Close` trước khi trả kết quả. Đặt `defer` bên trong một vòng lặp dài không làm tài nguyên đóng ở cuối mỗi lượt; nó chỉ chạy khi hàm hiện tại return. Nếu mỗi lượt mở một kết quả query mới, hãy đưa một lượt vào helper có phạm vi ngắn hoặc đóng rõ ràng trước khi sang lượt kế tiếp. Với query đọc thông thường, lỗi đóng được xử lý theo hợp đồng ứng dụng; nếu kết quả có thể mang theo lỗi commit tự động hoặc nhiều result set, hãy xem hướng dẫn driver và kiểm tra lỗi đóng theo thao tác đó.

## 6. `Next` trả `false` chưa nói vì sao vòng lặp dừng

`Rows.Next()` trả `false` khi đã hết dòng hoặc khi xảy ra lỗi trong lúc đọc tiếp. Chỉ nhìn điều kiện vòng lặp không phân biệt được hai trường hợp. Sau vòng lặp, kiểm tra `Rows.Err()` để không biến một kết quả đọc dở thành danh sách có vẻ hoàn chỉnh.

`Scan` cũng có thể lỗi: ví dụ số cột không khớp, dữ liệu không chuyển được sang kiểu đích, hoặc driver báo lỗi. Hãy trả lỗi cùng ngữ cảnh của thao tác hiện tại, nhưng đừng ghi log rồi âm thầm trả một phần dữ liệu nếu caller tưởng đó là toàn bộ kết quả.

`QueryRowContext` phù hợp khi hợp đồng chỉ cần một dòng. Lỗi của nó được báo qua `Scan`; không tìm thấy dòng thì `Scan` trả `sql.ErrNoRows`. Đừng dùng `QueryRow` rồi bỏ qua lỗi vì lời gọi ban đầu không trả về error trực tiếp.

## 7. SQL `NULL` không phải giá trị zero của Go

Một cột SQL có thể chứa `NULL`. `NULL` không đồng nghĩa với chuỗi rỗng, số 0 hay `false`; nếu kiểu Go đích không biểu diễn được trường hợp vắng mặt, `Scan` có thể báo lỗi thay vì âm thầm chọn một giá trị nghiệp vụ.

Với `database/sql`, có thể dùng kiểu nullable như `sql.NullString`:

~~~go
var note sql.NullString
if err := rows.Scan(&note); err != nil {
    return err
}

if note.Valid {
    // note.String chứa giá trị.
} else {
    // Cột là SQL NULL; xử lý theo hợp đồng của ứng dụng.
}
~~~

Trạng thái `Valid` giữ riêng hai câu hỏi: cột có giá trị hay không, và nếu có thì giá trị đó là gì. Chọn kiểu nullable theo ý nghĩa schema, không gán `NULL` thành `""` chỉ để làm lỗi scan biến mất.

Ngoài con trỏ và các kiểu `sql.NullString`, `sql.NullInt64`..., các phiên bản Go hiện nay còn có generic `sql.Null[T]` (từ Go 1.22):

```go
var department sql.Null[string]
if err := rows.Scan(&department); err != nil {
    return err
}
if department.Valid {
    // department.V chứa giá trị string.
}
```

Ở cả ba cách, ứng dụng vẫn phải quyết định `NULL` có ý nghĩa gì trong miền nghiệp vụ. Kiểu Go chỉ giữ trạng thái qua ranh giới scan; nó không tự biến một cột nullable thành dữ liệu bắt buộc hay ngược lại.

## 8. Prepared statement cũng có vòng đời

Prepared statement hữu ích khi cùng một câu SQL được dùng lặp lại và driver/database có thể hưởng lợi từ việc chuẩn bị. Nó không tự động làm mọi query nhanh hơn: chi phí và cách thực hiện phụ thuộc driver, database và mẫu tải. Không cần tạo statement riêng cho từng request chỉ để “dùng prepared statement”.

Một statement chuẩn bị qua `DB` có thể được dùng an toàn đồng thời và được `database/sql` duy trì qua các connection của pool. Đóng nó khi phạm vi dùng kết thúc, thường bằng `defer stmt.Close()` ở nơi khởi tạo lâu dài. Statement chuẩn bị trên `Tx` hoặc `Conn` gắn với connection đó; khi transaction hoặc connection kết thúc, statement ấy không còn dùng được.

Tách giá trị khỏi câu SQL cũng quan trọng cho bảo mật. Với query có tham số, truyền giá trị riêng qua đối số của `QueryContext`/`ExecContext`; không ghép input vào chuỗi bằng `fmt.Sprintf`:

```go
row := db.QueryRowContext(ctx,
    "SELECT name FROM users WHERE id = ?",
    userID,
)
```

Placeholder phụ thuộc database và driver; PostgreSQL thường dùng `$1`, còn một số driver dùng `?`. `database/sql` có thể chuẩn bị query có tham số cho từng lần gọi, nên gọi `Prepare` riêng không phải điều kiện để tránh SQL injection. Tham số bảo vệ **giá trị**; chúng không thay tên bảng, tên cột hay từ khóa SQL. Nếu một phần cấu trúc query phải thay đổi, chọn từ danh sách cho phép thay vì nối trực tiếp input không tin cậy.

## 9. `Conn.Close` trả connection về pool

Phần lớn truy vấn nên gọi trực tiếp qua `DB`, để pool tự chọn connection. Chỉ lấy `db.Conn(ctx)` khi ứng dụng thật sự cần nhiều thao tác trên cùng database session, chẳng hạn một tính năng phụ thuộc trạng thái riêng của connection.

`DB.Conn(ctx)` có thể phải chờ tới khi pool có connection hoặc context bị hủy. Sau khi dùng xong, gọi `Conn.Close()` để trả connection về pool. Tên `Close` ở đây không có nghĩa ứng dụng đóng hẳn connection vật lý rồi loại nó khỏi database; pool quyết định giữ lại hay thay thế nó theo trạng thái và cấu hình.

Một `Conn` bị giữ lâu cũng chiếm một chỗ trong giới hạn pool. Vì thế chỉ nên lấy nó khi cần, và không giữ nó qua lúc chờ người dùng, gọi dịch vụ khác hay xử lý công việc không liên quan tới session database.

## 10. Transaction giữ một connection cho tới khi kết thúc

Khi gọi `BeginTx`, `database/sql` gắn transaction vào một connection. Các thao tác trong transaction phải đi qua `tx`, không phải quay lại `db`. Connection được trả lại pool khi transaction commit hoặc rollback.

Đây là lý do transaction dài làm giảm số connection còn dùng được. Một transaction không nên mở ở đầu request rồi giữ trong khi ta gọi payment API, chờ người dùng, hoặc tạo response. Hãy giữ transaction ngắn quanh các thao tác cần cùng commit; phần giải thích ranh giới use case và lỗi commit nằm trong [bài trước về transaction](/vi/notes/go/service-usecases-transactions-and-repositories/).

Nếu context truyền vào `BeginTx` bị hủy, `database/sql` rollback transaction; `Commit` sẽ báo lỗi. Điều đó không xóa giới hạn của driver đối với query cancellation và cũng không biến một lỗi commit thành bằng chứng tuyệt đối về trạng thái server. Với lỗi trước commit, dọn rollback; với lỗi commit, xử lý theo hợp đồng về trạng thái không chắc chắn và idempotency.

## 11. Giới hạn pool tạo hàng chờ thật

Giả sử một tiến trình đặt `SetMaxOpenConns(2)`. Nếu hai thao tác cùng đang dùng connection, thao tác thứ ba không thể lấy thêm connection từ pool; nó phải đợi connection được trả lại hoặc hết deadline. Đây là backpressure ở tầng ứng dụng, không phải tín hiệu đủ để kết luận database đang chậm.

Giới hạn này hoạt động tương tự semaphore. Ta có thể tạo deadlock nếu code giữ connection hiện có nhưng lại đòi thêm một connection từ cùng pool để hoàn tất. Ví dụ, với giới hạn một connection, transaction đang giữ connection gọi nhầm `db.QueryContext` thay vì `tx.QueryContext`: query mới chờ connection mà transaction chỉ trả lại sau khi callback kết thúc. Nếu callback chờ query đó, cả hai cùng mắc kẹt.

Dùng đúng `tx` trong transaction, đóng tài nguyên sớm, và truyền context có hạn thời gian sẽ giúp phát hiện hoặc tránh một số kiểu chờ vô tận. Đặt timeout không sửa sai cấu trúc: nó chỉ khiến request thoát bằng lỗi sau khi đã chờ.

## 12. Theo dõi một request chậm qua pool

Trong ví dụ mở đầu, pool có hai connection. Request A và B đều chạy query rồi giữ `Rows` trong lúc xử lý thêm dữ liệu. Request C gọi query khi cả hai chỗ đang bận. `database/sql` chờ connection; thời gian chờ của C cộng thêm vào latency ngay cả khi query của C còn chưa bắt đầu.

| Thời điểm | Request A | Request B | Request C | Pool |
| --- | --- | --- | --- | --- |
| t0 | Query đang trả kết quả | Query đang trả kết quả | Chưa tới | 2 connection đang dùng |
| t1 | Giữ `Rows` để xử lý thêm | Giữ `Rows` để xử lý thêm | Cần chạy query | Không còn connection rảnh |
| t2 | Chưa đóng `Rows` | Chưa đóng `Rows` | Chờ lấy connection | `WaitCount` có thể tăng |
| t3 | Đóng/đọc hết kết quả | Còn đang xử lý | Nhận connection vừa được trả | C bắt đầu được phục vụ |

`DB.Stats()` cung cấp `InUse`, `Idle`, `WaitCount` và `WaitDuration`. Hai giá trị wait là bộ đếm tích lũy; so sánh mức tăng trong một khoảng thời gian cùng với latency request và số query đang chạy. Chúng giúp đặt câu hỏi “có bao nhiêu request phải xếp hàng?”, chứ không tự chỉ ra hàng chờ do query lâu, giữ `Rows`, transaction dài hay giới hạn đặt quá thấp.

## 13. Đổi một điều kiện: giải phóng `Rows` trước bước chậm

Giữ nguyên query, số connection và số request; chỉ chuyển bước xử lý tốn thời gian ra sau khi đã đọc xong các cột cần thiết và đóng `Rows`. Nếu tập kết quả nhỏ, ta có thể scan vào slice rồi trả connection trước khi dựng response. Khi đó request C có cơ hội nhận connection sớm hơn, dù A và B vẫn đang định dạng dữ liệu.

Nếu result set rất lớn, nạp tất cả vào bộ nhớ có thể tạo áp lực RAM. Khi ấy hãy xử lý từng phần đủ nhanh để không giữ cursor trong lúc chờ tác vụ xa, hoặc phân trang theo một hợp đồng phù hợp. Quyết định nằm ở trade-off giữa thời gian giữ connection, lượng bộ nhớ, độ trễ và tính nhất quán của cách phân trang; không có một lựa chọn đúng cho mọi truy vấn.

## 14. Context mang deadline của operation tới database

Request đến từ HTTP thường đã có context. Truyền context đó qua use case tới `QueryContext`, `ExecContext` hoặc `BeginTx`; không thay bằng `context.Background()` giữa đường nếu thao tác vẫn thuộc request ban đầu. Context cho phép deadline và tín hiệu hủy đi theo operation.

```go
func loadOrder(ctx context.Context, db *sql.DB, id int64) (Order, error) {
    var order Order
    err := db.QueryRowContext(ctx, `
        SELECT id, status
        FROM orders
        WHERE id = $1`, id,
    ).Scan(&order.ID, &order.Status)
    if err != nil {
        return Order{}, fmt.Errorf("load order %d: %w", id, err)
    }
    return order, nil
}
```

Nếu ứng dụng tạo context con bằng `WithTimeout`, phải gọi hàm cancel để giải phóng timer và tham chiếu. Chọn deadline từ ngân sách còn lại của request; đừng đặt một timeout database dài hơn toàn bộ thời gian caller còn chờ.

## 15. Hủy operation không giống lệnh cưỡng bức mọi database dừng ngay

`Context` báo cho các hàm rằng caller không còn cần công việc. `database/sql` truyền tín hiệu đó qua API context-aware, nhưng package cũng cảnh báo rằng driver không hỗ trợ cancellation có thể chưa trả về cho tới khi query hoàn tất. Khả năng hủy ở server và thời điểm connection có thể tái sử dụng phụ thuộc driver/database.

Vì vậy, timeout giúp giới hạn việc chờ ở phía ứng dụng nhưng không phải bằng chứng rằng mọi thao tác đã bị hủy tức thì ở server. Với thao tác ghi, hãy hiểu rõ khả năng có kết quả không chắc chắn, constraint/idempotency và cách tra trạng thái trước khi tự retry. Bài [Context trong Go](/vi/notes/go/context/) giải thích thêm vòng đời request và cách truyền cancellation qua các tầng.

## 16. Pool limit phải tính trên toàn hệ thống

`SetMaxOpenConns` giới hạn số connection của một `*sql.DB` trong một tiến trình. Nếu có tám replica, mỗi replica cho phép tối đa hai mươi connection, tổng tiềm năng đã là 160, chưa tính worker, tiến trình migration, console vận hành hay ứng dụng khác.

Mặt khác, tăng pool có thể giúp nếu ứng dụng chỉ bị giới hạn bởi hai connection trong khi database còn dư năng lực và nhiều query độc lập đang phải đợi. Nó có thể làm tình hình xấu hơn nếu database đã bận CPU, lock hoặc I/O: nhiều query đồng thời hơn khiến contention tăng và thời gian mỗi query kéo dài. Pool size không phải núm “throughput” độc lập với giới hạn database.

Hãy lập ngân sách connection cho toàn bộ service và môi trường, rồi điều chỉnh theo quan sát thực tế. `SetMaxIdleConns`, `SetConnMaxIdleTime` và `SetConnMaxLifetime` quyết định pool giữ connection rảnh hoặc tái sử dụng lâu đến đâu; chúng có trade-off reconnect và trạng thái server, không thay thế capacity planning.

Bốn giới hạn điều khiển những điều khác nhau:

| Cấu hình | Điều nó giới hạn | Câu hỏi vận hành |
| --- | --- | --- |
| `SetMaxOpenConns` | Tổng số connection mở; mặc định hiện tại là không giới hạn | Mỗi process được phép chiếm tối đa bao nhiêu connection trong ngân sách chung? |
| `SetMaxIdleConns` | Số connection rảnh được giữ lại; mặc định hiện tại là 2 | Sau đợt tải cao, ta muốn giữ sẵn bao nhiêu connection để tránh reconnect? |
| `SetConnMaxIdleTime` | Thời gian một connection có thể nằm idle; mặc định hiện tại là không giới hạn | Sau burst, bao lâu thì nên dọn connection rảnh? |
| `SetConnMaxLifetime` | Thời gian connection được phép tái sử dụng; mặc định hiện tại là không giới hạn | Có cần luân phiên connection để theo kịp load balancer hoặc chính sách hạ tầng không? |

Connection hết idle time hoặc lifetime có thể được đóng lười trước lần dùng tiếp theo; đặt một mốc không đồng nghĩa pool lập tức đóng mọi connection đúng tại thời điểm đó. Các default là theo tài liệu `database/sql` hiện tại và có thể đổi theo phiên bản Go. Chọn giới hạn dựa trên ngân sách toàn hệ thống, hành vi database và số đo của service.

## 17. Đọc số liệu pool cùng với số liệu database

Bắt đầu với `DB.Stats()` theo từng pool: `MaxOpenConnections`, `OpenConnections`, `InUse`, `Idle`, `WaitCount` và `WaitDuration`. So mức tăng qua các cửa sổ thời gian thay vì nhìn một tổng tích lũy. Nếu `InUse` luôn chạm giới hạn và wait tăng, pool đang có người chờ; nguyên nhân có thể là query lâu hoặc tài nguyên giữ lâu.

Đối chiếu với latency query, latency handler, CPU/I/O database, lock wait, số kết nối từ các replica và lượng truy vấn thực tế. Nếu chỉ tăng `MaxOpenConns`, queue có thể chuyển từ pool của Go sang database mà không làm request nhanh hơn. Bài [quan sát và chẩn đoán hiệu năng database](/vi/notes/database/database-observability-and-performance-diagnosis/) đi sâu vào cách đọc các tín hiệu ở database.

## 18. Ai chịu trách nhiệm đóng từng tài nguyên?

| Tài nguyên | Chủ sở hữu thông thường | Điểm kết thúc |
| --- | --- | --- |
| `*sql.DB` | Composition root / tiến trình service | Shutdown có kiểm soát |
| `*sql.Rows` | Hàm đã gọi query | Hết result set hoặc `Close`, kể cả trước `return` |
| `*sql.Stmt` | Thành phần khởi tạo statement | Khi không còn dùng; statement trong `Tx` tự kết thúc cùng transaction |
| `*sql.Conn` | Hàm cần một session cụ thể | `Conn.Close` để trả về pool |
| `*sql.Tx` | Use case hoặc transaction runner | `Commit` hoặc `Rollback` |

“Đóng” ở mỗi loại có semantics riêng. Đóng `Rows` kết thúc việc đọc kết quả; đóng `Conn` trả nó cho pool; đóng `DB` dừng handle cho cả tiến trình. Hãy viết lifecycle ở đúng lớp đang sở hữu tài nguyên, thay vì để helper sâu bên dưới tự đóng một pool dùng chung.

## 19. Tăng số connection có luôn tăng throughput không?

Không. Tăng giới hạn chỉ tăng số thao tác có thể cùng mượn connection từ pool. Nếu queue chỉ do giới hạn pool và database còn đủ capacity, nó có thể giảm thời gian đợi. Nếu database đã bão hòa, nhiều thao tác cùng chạy có thể tăng tranh chấp, làm latency cao hơn và khiến nhiều connection bị giữ lâu hơn.

Ta cần cùng lúc biết hàng chờ nằm ở đâu, thời gian query, thời gian giữ tài nguyên, số replica và ngân sách connection phía database. Khi số liệu chỉ ra `Rows` hoặc transaction đang giữ connection quá lâu, sửa lifecycle thường có ích hơn việc mở rộng pool.

## 20. Tự kiểm tra: request hết hạn khi đang chờ connection thì sao?

Giả sử pool chỉ cho một connection. Request A giữ connection trong lúc đọc `Rows`; request B gọi `db.Conn(ctx)` với deadline còn 100 ms. Nếu A chưa trả connection trước deadline, B có thể nhận lỗi do context hết hạn thay vì một session. Deadline giới hạn thời gian B chờ; nó không tự sửa việc A đang giữ resource lâu.

Nếu A đóng `Rows` sớm sau khi lấy xong dữ liệu cần thiết, B có thể nhận connection trước deadline. Nếu B đã gửi query tới driver rồi mới hết hạn, khả năng query dừng ra sao còn tùy driver. Khi người dùng yêu cầu làm lại thao tác ghi sau timeout, trước tiên phải biết request cũ có thể đã được database xử lý tới đâu; không lấy lỗi ở client làm bằng chứng duy nhất rằng không có thay đổi.

## Tài liệu đối chiếu

- [Managing connections — Go](https://go.dev/doc/database/manage-connections): pool, giới hạn connection, idle connections và lifetime.
- [Querying for data — Go](https://go.dev/doc/database/querying): `QueryContext`, lặp `Rows`, `Close` và kiểm tra lỗi.
- [Package `database/sql`, Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4): `DB`, `Conn`, `Rows`, `Stmt`, `Tx`, `DBStats` và các hợp đồng API theo phiên bản.
- [Avoiding SQL injection risk — Go](https://go.dev/doc/database/sql-injection): truyền giá trị riêng qua query arguments và khác biệt placeholder giữa driver.
- [Package `context`, Go 1.27.4](https://pkg.go.dev/context@go1.27.4): deadline, cancellation và truyền context.
- [Canceling in-progress operations — Go](https://go.dev/doc/database/cancel-operations): truyền context tới operation database và giới hạn phụ thuộc driver.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): lifecycle transaction, `Commit`, `Rollback` và transaction-specific operations.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chương 10: #78 “Common SQL mistakes” (PDF trang 264–268). Phần giới thiệu #79 ở p.269 mở rộng sang resource tạm; chi tiết HTTP body, file và các lỗi vòng đời khác ở notes chuyên biệt.
- [Use case, repository và transaction](/vi/notes/go/service-usecases-transactions-and-repositories/), [đọc và quản lý I/O](/vi/notes/go/io-readers-writers-and-resource-lifetimes/), [Context trong Go](/vi/notes/go/context/).

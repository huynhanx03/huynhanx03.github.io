---
title: "Test use case với database thật"
category: "Go"
tags: ["golang", "testing", "database", "transactions", "integration-tests"]
description: "Dựng integration test cô lập để kiểm tra migration, constraint, transaction và hai request cùng tranh phần hàng cuối trong PostgreSQL."
updated: 2026-11-27
translationKey: "go/testing-database-and-external-boundaries"
---

Kho chỉ còn một cuốn sách. Hai khách gửi yêu cầu mua gần như cùng lúc. Cả hai request đều hợp lệ, nhưng hệ thống chỉ được tạo một đơn và không thể bán cuốn sách đó hai lần.

Một fake trong bộ nhớ có thể giúp ta kiểm tra use case khi kho trả về “hết hàng”. Nó không biết PostgreSQL đã chạy migration nào, câu SQL có cú pháp đúng không, foreign key có hoạt động không, hay hai transaction tranh cùng một dòng sẽ nhìn thấy trạng thái nào. Khi câu hỏi nằm ở các hành vi đó, cần chạy service và adapter thật với đúng loại database mà ứng dụng dùng.

Bài này dựng một test cho PostgreSQL 18: hai lời gọi use case cùng giữ đơn vị hàng cuối, sau đó đọc lại số tồn và số đơn từ database. Ta cũng tạo một lỗi constraint sau khi đã trừ kho để xem transaction có hoàn tác cả hai thao tác hay không. Đây là phần áp dụng sâu hơn cho [test fake và adapter thật](/vi/notes/go/testing-fakes-mocks-and-real-adapters/), [lỗi trong transaction](/vi/notes/go/testing-errors-partial-success-and-transactions/) và [fixture cùng isolation](/vi/notes/go/testing-fixtures-isolation-and-order/).

## 1. Dùng database thật khi cần bằng chứng từ database

Hãy bắt đầu bằng câu hỏi mà test cần trả lời:

| Câu hỏi | Bằng chứng phù hợp |
| --- | --- |
| Use case có từ chối request khi số lượng không hợp lệ không? | Gọi use case với fake kho để ép các nhánh nghiệp vụ. |
| Adapter có gửi đúng SQL và ánh xạ kết quả đúng không? | Chạy adapter thật qua database dùng trong ứng dụng. |
| Migration có tạo constraint cần thiết không? | Khởi tạo database test bằng migration thật, rồi kiểm tra hành vi của constraint. |
| Hai transaction có thể cùng bán một đơn vị hàng không? | Gửi hai lời gọi đồng thời qua service và database thật; đọc lại cả tồn kho lẫn đơn đã lưu. |

Integration test tốn thời gian khởi tạo, dùng tài nguyên thật và cần dọn trạng thái. Vì thế không nên thay mọi test nhanh bằng database thật. Fake vẫn tốt cho quy tắc service có nhiều nhánh. Database test bổ sung bằng chứng về SQL, schema, driver, transaction và engine cụ thể.

Phần code trong bài đặt SQL theo PostgreSQL 18 và placeholder `$1`, `$2`. Đây là lựa chọn có chủ đích để hành vi cạnh tranh được xác định rõ. MySQL, SQLite hay phiên bản PostgreSQL khác có thể khác cú pháp, mặc định isolation hoặc cách driver báo lỗi; hãy chạy test trên đúng engine và cấu hình mục tiêu.

## 2. Mỗi test cần database và dữ liệu nó sở hữu

Một integration test cần kết nối tới database chỉ dành cho test. Có thể để CI dựng PostgreSQL dùng một lần, hoặc cấu hình một database test riêng qua biến như `TEST_DATABASE_URL`. Chạy migration production lên một database dùng chung với dữ liệu thật là sai môi trường; test có thể xóa hoặc sửa dữ liệu không thuộc về nó.

Fixture nên mở kết nối, ping để phát hiện cấu hình không dùng được, chạy migration thật, và đăng ký cleanup bằng `t.Cleanup`. Mỗi test tạo mã SKU và khách riêng; cleanup xóa các hàng con trước hàng cha, theo đúng phạm vi mình đã tạo. Như vậy test không phải `TRUNCATE` bảng dùng chung và không phụ thuộc thứ tự chạy. Nếu CI coi integration test là điều kiện bắt buộc, pipeline phải cấp database và chạy chúng thật; một biến môi trường thiếu làm test `Skip` âm thầm thì không tạo ra bằng chứng nào.

`*sql.DB` là handle quản lý pool và an toàn để nhiều goroutine cùng dùng. Một `sql.Tx` thì gắn với một connection. Test đồng thời cần cho pool mượn ít nhất hai connection; nếu giới hạn `SetMaxOpenConns(1)`, chính pool sẽ xếp các lời gọi thành hàng và làm mất tình huống cạnh tranh mà ta muốn kiểm tra. Tránh mở một `*sql.DB` mới cho mỗi query; fixture có thể tạo một handle cho test rồi đóng khi test kết thúc.

Go Mistakes #90 dùng ví dụ dựng container cho integration test và giải thích setup/teardown theo từng test hoặc cả package. `t.Cleanup` phù hợp với tài nguyên thuộc một test; `TestMain` phù hợp khi tài nguyên thật sự được chia sẻ ở cấp package. Chia sẻ database không có nghĩa các test nên chia sẻ cùng SKU hoặc xóa toàn bộ bảng.

Go Mistakes #90 cũng chỉ ra lợi ích của `package orders_test`: bài test chỉ nhìn thấy API mà package công khai, giống cách một package khác sử dụng nó. Đây là lựa chọn phù hợp cho use case này: test gọi `orders.NewService` và kiểm tra `orders.ErrOutOfStock`, thay vì đọc field riêng hoặc gọi hàm nội bộ. Test cùng package vẫn có chỗ đứng khi cần kiểm tra chi tiết triển khai khó quan sát qua API; đừng dùng nó chỉ để né việc thiết kế hợp đồng công khai rõ ràng.

Helper như `seedOrderFixture` nên chuẩn bị dữ liệu và giúp lỗi dễ đọc, không tự tính kết quả mong đợi bằng logic production. Gọi `t.Helper()` ở đầu helper để lỗi từ `t.Fatalf` trỏ về dòng test gọi helper, thay vì chỉ vào dòng bên trong helper. Helper làm test gọn hơn; nó không tự tạo thêm bằng chứng.

## 3. Migration và constraint cũng là một phần của hành vi

Một quy tắc quan trọng có thể được bảo vệ ở nhiều nơi. Service từ chối đơn khi hết hàng để trả lỗi rõ cho caller. Database giữ `CHECK (available >= 0)` để không cho bất kỳ đường ghi nào lưu số tồn âm. Khóa ngoại giữ cho đơn chỉ trỏ tới SKU và khách tồn tại. Các constraint không thay thế logic service; chúng bảo vệ invariant ở nơi cuối cùng ghi dữ liệu.

Ví dụ schema giản lược cho PostgreSQL:

~~~sql
CREATE TABLE inventory (
    sku       text PRIMARY KEY,
    available integer NOT NULL CHECK (available >= 0)
);

CREATE TABLE customers (
    id bigint PRIMARY KEY
);

CREATE TABLE orders (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text NOT NULL REFERENCES inventory(sku),
    customer_id bigint NOT NULL REFERENCES customers(id)
);
~~~

Trong dự án thật, integration test nên chạy migration đang được production dùng thay vì tự chép một schema gần giống vào test. Nếu migration thiếu khóa ngoại hoặc tên cột đã đổi, test tự tạo bảng riêng có thể vẫn xanh trong khi ứng dụng triển khai sẽ hỏng.

`CHECK (available >= 0)` ngăn số âm, nhưng tự nó không ngăn hai đơn cùng chiếm một đơn vị nếu code đọc `1` hai lần rồi cả hai cùng ghi `0`. Vì vậy test cần đếm đơn đã tạo, không chỉ kiểm tra số tồn. Constraint chỉ bảo vệ điều nó diễn đạt; nó không tự suy ra rằng tổng số đơn hợp lệ phải bằng số lượng đã trừ.

## 4. Gộp điều kiện và phép trừ trong một câu lệnh

Mẫu dễ mắc lỗi là đọc số tồn vào Go, so sánh ở ứng dụng rồi ghi giá trị mới trong một câu lệnh riêng:

1. Transaction A đọc `available = 1`.
2. Transaction B cũng đọc `available = 1`.
3. A tạo một đơn và ghi số tồn `0`.
4. B tạo đơn thứ hai, cũng ghi số tồn `0`.

Không có data race trong bộ nhớ Go ở đây. Hai goroutine có thể hoàn toàn được đồng bộ; lỗi nằm trong cách hai lần đọc/ghi của database tương tác. Kết quả `available = 0` nhìn có vẻ hợp lệ, nhưng đã có hai đơn cho một cuốn sách. Đây là **lost update** ở ranh giới lưu trữ.

PostgreSQL mặc định dùng `READ COMMITTED`. Với một `UPDATE` cạnh tranh, PostgreSQL có thể phải chờ transaction cập nhật trước; sau khi transaction đó commit, PostgreSQL xét lại điều kiện `WHERE` trên phiên bản mới của dòng. Ta có thể đưa cả điều kiện còn hàng và phép trừ vào cùng câu lệnh:

~~~sql
UPDATE inventory
SET available = available - 1
WHERE sku = $1 AND available > 0
RETURNING available;
~~~

Nếu hai transaction cùng giữ một dòng có số tồn bằng `1`, một câu lệnh cập nhật nó thành `0`. Câu lệnh còn lại chờ; sau đó điều kiện `available > 0` không còn đúng, nên không trả về dòng nào. `sql.ErrNoRows` khi đọc kết quả trở thành `ErrOutOfStock` theo hợp đồng của use case.

Tạo đơn và trừ kho phải nằm trong cùng transaction. Nếu insert đơn thất bại vì khách không tồn tại, transaction rollback sẽ hoàn tác phép trừ. Các câu SQL thuộc transaction phải gọi qua `tx`, không gọi nhầm qua `db`; lời gọi qua `*sql.DB` sẽ chạy ngoài transaction đó. Ta đã đi sâu vào trạng thái commit, rollback và lỗi dọn dẹp ở [bài transaction trước](/vi/notes/go/testing-errors-partial-success-and-transactions/); ở đây dùng một luồng nhỏ để test database thật.

## 5. Use case giữ ranh giới transaction

`Order` chỉ là dữ liệu. Quy tắc tạo đơn và transaction thuộc service/use case. Đoạn dưới cố ý dùng cú pháp PostgreSQL, `RETURNING`, cùng `sql.Tx`; nó không phải SQL đa database:

~~~go
package orders

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

var (
	ErrInvalidOrder = errors.New("invalid order")
	ErrOutOfStock   = errors.New("out of stock")
)

type Order struct {
	ID         int64
	SKU        string
	CustomerID int64
}

type Service struct {
	db *sql.DB
}

// NewService connects order operations to the database.
func NewService(db *sql.DB) *Service {
	return &Service{db: db}
}

func (s Service) CreateOrder(ctx context.Context, sku string, customerID int64) (Order, error) {
	if sku == "" || customerID <= 0 {
		return Order{}, ErrInvalidOrder
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Order{}, fmt.Errorf("begin create order: %w", err)
	}
	defer tx.Rollback()

	var remaining int
	err = tx.QueryRowContext(ctx, `
		UPDATE inventory
		SET available = available - 1
		WHERE sku = $1 AND available > 0
		RETURNING available`, sku).Scan(&remaining)
	if errors.Is(err, sql.ErrNoRows) {
		return Order{}, ErrOutOfStock
	}
	if err != nil {
		return Order{}, fmt.Errorf("reserve inventory: %w", err)
	}

	order := Order{SKU: sku, CustomerID: customerID}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO orders (sku, customer_id)
		VALUES ($1, $2)
		RETURNING id`, sku, customerID).Scan(&order.ID)
	if err != nil {
		return Order{}, fmt.Errorf("insert order: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return Order{}, fmt.Errorf("commit create order: %w", err)
	}
	return order, nil
}
~~~

Đây là ví dụ use case qua transaction, không phải bài test độc lập. `defer tx.Rollback()` dọn mọi đường thoát trước commit; sau commit, transaction đã kết thúc nên rollback không đảo dữ liệu. `BeginTx` gắn context vào vòng đời transaction. Nếu dự án cần giữ cả lỗi rollback và lỗi thao tác, hãy dùng chính sách ở bài transaction trước thay vì bỏ mất lỗi có ý nghĩa.

## 6. Gửi hai request cạnh tranh và đọc lại dữ liệu

Test phải gọi `Service.CreateOrder` thật qua hai goroutine và cùng `*sql.DB`, không gọi trực tiếp một helper đã được fake thay thế. Fixture tạo một khách hợp lệ và một SKU có đúng một đơn vị. Kênh `start` giúp hai lời gọi bắt đầu gần nhau; pool có ít nhất hai connection để chúng không bị xếp hàng từ trước khi tới PostgreSQL.

~~~go
package orders_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"example.com/bookstore/orders" // Replace with the module path used by the application.
)

func TestConcurrentOrdersCannotClaimLastUnit(t *testing.T) {
	db := openMigratedPostgres(t) // Disposable database, real production migrations.
	sku, customerID := seedOrderFixture(t, db, 1)
	service := orders.NewService(db)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	start := make(chan struct{})
	results := make(chan error, 2)

	for i := 0; i < 2; i++ {
		go func() {
			<-start
			_, err := service.CreateOrder(ctx, sku, customerID)
			results <- err
		}()
	}
	close(start)

	successes, outOfStock := 0, 0
	for i := 0; i < 2; i++ {
		select {
		case err := <-results:
			switch {
			case err == nil:
				successes++
			case errors.Is(err, orders.ErrOutOfStock):
				outOfStock++
			default:
				t.Fatalf("CreateOrder() error = %v, want nil or ErrOutOfStock", err)
			}
		case <-ctx.Done():
			t.Fatalf("concurrent requests did not finish: %v", ctx.Err())
		}
	}

	if successes != 1 || outOfStock != 1 {
		t.Fatalf("results = (%d successful, %d out of stock), want (1, 1)", successes, outOfStock)
	}
	if got := availableForTest(t, db, sku); got != 0 {
		t.Fatalf("remaining stock = %d, want 0", got)
	}
	if got := orderCountForTest(t, db, sku); got != 1 {
		t.Fatalf("stored orders = %d, want 1", got)
	}
}
~~~

Các hàm `openMigratedPostgres`, `seedOrderFixture`, `availableForTest` và `orderCountForTest` là helper riêng của ứng dụng: helper đầu mở database dùng một lần, chạy migration production và đăng ký cleanup; các helper còn lại seed/đọc/xóa dữ liệu theo SKU của test. Trong external test package, helper thuộc package test và gọi API được export của `orders`; thay import path ví dụ bằng module path của dự án. Không dùng helper để tự tính expected result bằng logic production. Test có giới hạn thời gian để lỗi không treo suite, nhưng timeout là watchdog chứ không phải điều kiện thành công.

Kết quả phải đồng thời có một đơn thành công, một `ErrOutOfStock`, số tồn bằng `0` và một đơn đã lưu. Nếu chỉ assert số tồn, một implementation lỗi có thể ghi `0` hai lần và tạo hai đơn. Nếu chỉ assert error, ta cũng chưa biết transaction để lại bao nhiêu dữ liệu.

Một kênh bắt đầu chung không bắt buộc database chạy đúng mọi interleaving. Test kiểm tra invariant qua một lần tranh chấp thực; nó không chứng minh mọi lịch chạy. Có thể lặp lại integration case trong một vòng kiểm tra ngắn hoặc thêm test theo cơ chế lock của engine để tăng cơ hội chạm vào cạnh tranh. Nếu test chỉ xanh khi pool có một connection, nó chưa hề thử hai transaction cùng tồn tại.

## 7. Cố ý làm insert lỗi để kiểm tra rollback

Bây giờ thay một điều kiện: SKU vẫn có một đơn vị và khách có ID dương, nhưng ID đó không tồn tại trong bảng `customers`. `UPDATE inventory` chạy trước và giảm số tồn; `INSERT orders` sau đó vi phạm foreign key. Vì hai câu lệnh ở cùng transaction, kết quả mong đợi là lỗi insert, số tồn vẫn `1`, và không có đơn nào được lưu.

Ca này kiểm tra cả schema và ranh giới transaction. Nếu adapter gọi nhầm `db.ExecContext` cho lệnh update, hoặc commit trước khi insert, số tồn có thể vẫn bị trừ sau khi đơn thất bại. Đọc lại database sau khi service trả lỗi mới cho biết trạng thái bền vững; không suy luận rollback chỉ từ loại error.

Kiểm tra số dòng liên quan thay vì số ID liên tiếp. PostgreSQL dùng sequence cho cột identity; cấp số sequence không được hoàn tác khi transaction rollback, nên khoảng trống trong ID là điều bình thường. Test ép ID tiếp theo phải bằng đúng `N+1` sẽ ràng buộc một chi tiết không thuộc hợp đồng tạo đơn.

## 8. Test này chứng minh gì, và fake không chứng minh được gì?

**Test chỉ dùng map fake có phát hiện lost update này không?** Không, nếu câu hỏi là hành vi của SQL và PostgreSQL. Một fake được khóa mutex có thể nối các thao tác thành hàng; nó kiểm tra quyết định của service nhưng không mô phỏng isolation, row lock, transaction, migration hay constraint của database. Một fake không khóa có thể tạo data race trong process, nhưng race detector cũng không quan sát cách PostgreSQL xử lý hai câu SQL trên server.

Integration test trên cho bằng chứng cụ thể: với PostgreSQL 18, migration đã chạy, pool và dữ liệu fixture như đã dựng, hai request tranh đúng một đơn vị tạo được một đơn và một lỗi hết hàng; lỗi foreign key không để lại thay đổi kho. Bằng chứng đó không tự áp dụng cho MySQL hoặc mọi mức isolation. Cần chạy lại trên engine và cấu hình hệ thống thật sử dụng.

Nếu đổi tồn ban đầu từ `1` sang `2`, hai lời gọi hợp lệ phải cùng thành công, tồn kho về `0` và có hai đơn. Điều kiện duy nhất thay đổi là lượng ban đầu; kết quả thay đổi vì tài nguyên đã đủ. Ca này kiểm tra cả biên “chỉ còn một” lẫn trường hợp đúng bằng tổng nhu cầu.

**Nguồn đã đọc:** *100 Go Mistakes and How to Avoid Them*, chương 11, mục #90 “Not exploring all the Go testing features”, PDF trang 314–318, tập trung vào test từ package ngoài, helper, setup/teardown và `t.Cleanup`. Đã đối chiếu [`testing` trong Go 1.27.4](https://pkg.go.dev/testing@go1.27.4) cho external test package và `t.Helper`, [`database/sql` trong Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4), [Go: Executing transactions](https://go.dev/doc/database/execute-transactions), [Go: Managing connections](https://go.dev/doc/database/manage-connections), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) như nguồn hướng dẫn hành văn, cùng [PostgreSQL 18: transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [PostgreSQL 18: constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), và [PostgreSQL 18: `UPDATE`](https://www.postgresql.org/docs/18/sql-update.html).

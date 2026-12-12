---
title: "Test a Use Case Against a Real Database"
category: "Go"
tags: ["golang", "testing", "database", "transactions", "integration-tests"]
description: "Build isolated integration tests for migrations, constraints, transactions, and two requests competing for the last item in PostgreSQL."
updated: 2026-11-27
translationKey: "go/testing-database-and-external-boundaries"
---

The warehouse has one book left. Two customers submit purchase requests almost at the same time. Both requests are valid, but the system must create only one order and must not sell that book twice.

An in-memory fake can help test how a use case behaves when the warehouse reports “out of stock.” It cannot tell us whether PostgreSQL ran the intended migration, whether the SQL is valid, whether a foreign key works, or what two transactions competing for the same row will observe. When the question concerns those behaviors, run the real service and adapter against the same kind of database the application uses.

This note builds a test for PostgreSQL 18: two calls to the use case compete for the last unit, then the test reads stock and stored orders back from the database. We also create a constraint failure after the stock update to see whether the transaction rolls both changes back. This applies ideas from [testing fakes and real adapters](/en/notes/go/testing-fakes-mocks-and-real-adapters/), [transaction failures](/en/notes/go/testing-errors-partial-success-and-transactions/), and [fixtures and isolation](/en/notes/go/testing-fixtures-isolation-and-order/).

## 1. Use a real database when the evidence must come from the database

Start with the question the test needs to answer:

| Question | Appropriate evidence |
| --- | --- |
| Does the use case reject an invalid quantity? | Call the use case with a fake store to exercise business branches. |
| Does the adapter send valid SQL and map results correctly? | Run the real adapter against the database used by the application. |
| Does the migration create the required constraint? | Initialize a test database with the real migration and check the constraint’s behavior. |
| Can two transactions sell the same last unit? | Send two concurrent calls through the service and real database; read back both inventory and stored orders. |

An integration test costs time to start, uses real resources, and requires cleanup. We should not replace every fast test with a real database. Fakes still work well for use-case rules with many branches. A database test adds evidence about SQL, schema, driver, transaction, and a specific engine.

The code in this note uses PostgreSQL 18 syntax and `$1`, `$2` placeholders. This is intentional so the concurrency behavior has a defined scope. MySQL, SQLite, or a different PostgreSQL version may differ in syntax, isolation defaults, or driver error reporting; run the test against the engine and configuration you target.

## 2. Each test needs a database and data it owns

An integration test needs a connection to a database reserved for tests. CI can start a disposable PostgreSQL instance, or configure a separate test database through a variable such as `TEST_DATABASE_URL`. Running production migrations against a database shared with real data is the wrong environment; a test could delete or change data it does not own.

A fixture should open the connection, ping it to catch an unusable configuration, run the real migrations, and register cleanup with `t.Cleanup`. Each test creates its own SKU and customer; cleanup removes child rows before parent rows, within the scope the test created. This avoids `TRUNCATE` on shared tables and removes order dependence. If CI requires integration tests, the pipeline must provide the database and actually run them; silently skipping because an environment variable is missing creates no evidence.

`*sql.DB` is a pool handle and is safe to share among goroutines. A `sql.Tx` is bound to one connection. A concurrent test needs the pool to provide at least two connections; if `SetMaxOpenConns(1)` is used, the pool queues the calls and removes the contention we want to test. Avoid opening a new `*sql.DB` for each query; the fixture can create one handle for the test and close it at the end.

Go Mistakes #90 uses a container as an example for integration testing and explains setup/teardown per test or per package. `t.Cleanup` fits a resource owned by one test; `TestMain` fits a resource genuinely shared at package scope. Sharing a database does not mean tests should share the same SKU or delete every row.

Go Mistakes #90 also points out a benefit of `package orders_test`: the test sees only the API the package exports, just like another package using it. That is a good fit here: the test calls `orders.NewService` and checks `orders.ErrOutOfStock` instead of reading private fields or calling internal functions. Same-package tests still have a place when an implementation detail is hard to observe through the API; do not use them merely to avoid designing a clear public contract.

A helper such as `seedOrderFixture` should prepare data and make failures readable, not calculate expected results by reusing production logic. Call `t.Helper()` near the start of a helper so a failure from `t.Fatalf` points to the test call site rather than only to a line inside the helper. A helper makes a test smaller; it does not create additional evidence on its own.

## 3. Migrations and constraints are part of the behavior

An important rule can be protected in more than one place. The service rejects an order when stock is empty so it can return a clear error to the caller. The database keeps `CHECK (available >= 0)` so no write path can store negative stock. Foreign keys ensure an order points to an existing SKU and customer. Constraints do not replace service logic; they protect invariants where data is ultimately written.

A simplified PostgreSQL schema:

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

In a real project, the integration test should run the migration used in production instead of copying a nearly identical schema into the test. If a migration is missing a foreign key or a column has changed names, a test-created table can still pass while a deployed application fails.

`CHECK (available >= 0)` prevents negative stock, but by itself it does not stop two orders from claiming one unit if code reads `1` twice and both writes `0`. That is why the test must count created orders, not only check the stock value. A constraint protects the rule it expresses; it does not infer that the total number of valid orders must equal the quantity decremented.

## 4. Put the condition and decrement in one statement

A common mistake is to read stock into Go, compare it in the application, then write a new value in a separate statement:

1. Transaction A reads `available = 1`.
2. Transaction B also reads `available = 1`.
3. A creates an order and writes stock as `0`.
4. B creates a second order and also writes stock as `0`.

There is no Go memory data race here. The goroutines may be fully synchronized; the bug is in how the database’s separate reads and writes interact. The result `available = 0` looks valid, but two orders now claim one book. This is a **lost update** at the storage boundary.

PostgreSQL defaults to `READ COMMITTED`. For a competing `UPDATE`, PostgreSQL may need to wait for the transaction that updated the row first; after that transaction commits, PostgreSQL rechecks the `WHERE` condition on the new row version. We can put both the non-empty condition and decrement in one statement:

~~~sql
UPDATE inventory
SET available = available - 1
WHERE sku = $1 AND available > 0
RETURNING available;
~~~

If two transactions try to claim a row whose stock is `1`, one statement changes it to `0`. The other waits; afterward, `available > 0` no longer holds, so it returns no row. The `sql.ErrNoRows` from reading the result becomes `ErrOutOfStock` under the use-case contract.

Order creation and stock decrement must be in the same transaction. If inserting the order fails because the customer does not exist, rollback undoes the decrement. Statements belonging to the transaction must use `tx`, not `db`; a call through `*sql.DB` runs outside that transaction. We examined commit state, rollback, and cleanup errors in the [earlier transaction note](/en/notes/go/testing-errors-partial-success-and-transactions/); here we use a small flow to test the real database.

## 5. The use case owns the transaction boundary

`Order` is plain data. The create-order rule and transaction belong to the service/use case. The following excerpt intentionally uses PostgreSQL syntax, `RETURNING`, and `sql.Tx`; it is not database-agnostic SQL:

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

This illustrates a use case through a transaction, not a standalone test. `defer tx.Rollback()` cleans up every exit before commit; after commit, the transaction has ended and rollback cannot undo the data. `BeginTx` binds the transaction lifetime to its context. If a project must preserve both an operation error and a rollback error, use the policy in the earlier transaction note instead of dropping a meaningful error.

## 6. Send two competing requests and read the data back

The test must call the real `Service.CreateOrder` through two goroutines using the same `*sql.DB`, not call a helper that has been replaced with a fake. The fixture creates one valid customer and one SKU with exactly one unit. A `start` channel helps both calls begin close together; the pool has at least two connections so they are not queued before reaching PostgreSQL.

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

`openMigratedPostgres`, `seedOrderFixture`, `availableForTest`, and `orderCountForTest` are application-specific helpers: the first opens a disposable database, runs the production migration, and registers cleanup; the others seed/read/delete data using the test's SKU. In an external test package, the helpers live in the test package and call the exported `orders` API; replace the example import path with the project's module path. Do not use a helper to calculate expected output by reusing production logic. The test has a deadline so a failure cannot hang the suite, but the timeout is a watchdog, not the success condition.

The result must include one successful order, one `ErrOutOfStock`, stock at `0`, and one stored order. If we assert stock alone, a broken implementation could write `0` twice and create two orders. If we assert an error alone, we still do not know how much data the transaction left behind.

A shared start signal does not force the database into every interleaving. This test checks the invariant through one real contention scenario; it does not prove every schedule. Repeating the integration case in a short stress loop or adding an engine-specific lock/barrier test can increase the chance of hitting contention. If the test only passes with a single pool connection, it never tested two overlapping transactions.

## 7. Cause an insert failure to verify rollback

Now change one condition: the SKU still has one unit and the customer ID is positive, but that ID does not exist in the `customers` table. `UPDATE inventory` runs first and reduces stock; `INSERT orders` then violates the foreign key. Because both statements are in one transaction, the expected result is an insert error, stock still at `1`, and no stored order.

This case checks both the schema and transaction boundary. If the adapter accidentally uses `db.ExecContext` for the update, or commits before the insert, stock can remain decremented after the order fails. Reading the database after the service returns an error tells us the durable state; do not infer rollback from the error type alone.

Check related row counts rather than consecutive ID values. PostgreSQL uses a sequence for an identity column; sequence numbers are not rolled back with a transaction, so gaps in IDs are normal. A test that insists the next ID is exactly `N+1` couples itself to a detail outside the create-order contract.

## 8. What does this test prove, and what can a fake not prove?

**Can a test that uses only a map fake detect this lost update?** No, if the question is how SQL and PostgreSQL behave. A mutex-protected fake may serialize its operations; it tests the service's decision but does not model database isolation, row locks, transactions, migrations, or constraints. An unlocked fake may cause an in-process data race, but the race detector cannot observe how PostgreSQL handles two SQL statements on its server.

The integration test supplies bounded evidence: with PostgreSQL 18, the migration, pool, and fixture data shown, two requests competing for one unit create one order and one out-of-stock result; a foreign-key failure leaves stock unchanged. That evidence does not automatically apply to MySQL or every isolation level. Run the test with the same engine and configuration the real system uses.

If the initial stock changes from `1` to `2`, both valid calls should succeed, stock should reach `0`, and two orders should exist. The only changed condition is the initial quantity; the result changes because the resource is sufficient. This covers the “only one left” boundary and the case where stock exactly matches total demand.

**Sources read:** *100 Go Mistakes and How to Avoid Them*, chapter 11, item #90 “Not exploring all the Go testing features,” PDF pp.314–318, focusing on external-package tests, helpers, setup/teardown, and `t.Cleanup`. Also checked [`testing` in Go 1.27.4](https://pkg.go.dev/testing@go1.27.4) for external test packages and `t.Helper`, [`database/sql` in Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4), [Go: Executing transactions](https://go.dev/doc/database/execute-transactions), [Go: Managing connections](https://go.dev/doc/database/manage-connections), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) as style guidance, plus [PostgreSQL 18: transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [PostgreSQL 18: constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), and [PostgreSQL 18: `UPDATE`](https://www.postgresql.org/docs/18/sql-update.html).

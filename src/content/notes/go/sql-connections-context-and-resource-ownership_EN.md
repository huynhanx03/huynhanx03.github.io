---
title: "database/sql: pools, connections, and resource lifetimes"
category: "Go"
tags: ["golang", "database", "database/sql", "connection-pool", "context"]
description: "Follow a request through sql.DB, the pool, Rows, Conn, Tx, and context to see when a connection is held, how requests wait, and how to choose limits from evidence."
updated: 2026-11-27
translationKey: "go/sql-connections-context-and-resource-ownership"
---

An API receives a list of orders. Two requests are reading data and processing the results slowly. A third request arrives, but it cannot send its query to the database yet: both connections in the application pool are still in use. The database may not be overloaded; the connections may simply be held longer than necessary.

To find the cause, we will follow one operation from `sql.DB` to a connection, from that connection to `Rows`, and then see what returns the connection to the pool. We will add context and a transaction to the same trace to learn where a timeout can stop work and why raising a pool limit does not always remove a queue.

## 1. `sql.DB` is a handle that manages a pool

The name `DB` can make it sound like a direct connection to a database. In practice, `*sql.DB` is a handle that manages zero or more underlying connections. Multiple goroutines can share this handle; `database/sql` takes an idle connection from the pool or opens another when needed.

That makes one `*sql.DB` a suitable long-lived resource for a process and for the use cases that share it. Opening one `*sql.DB` per request does not create a better organized large pool; it creates separate pools whose total connection count and behavior are harder to manage and observe.

We can picture the path like this:

~~~mermaid
flowchart LR
  R[Request] --> Q[QueryContext]
  Q --> P[Pool]
  P -->|Connection is idle| C[Connection]
  P -->|Limit reached| W[Waiting request]
  W -->|Slot opens when a connection is returned| P
  C --> X[Rows / result]
  X -->|Finished or Close| P
~~~

## 2. `sql.Open` does not prove that the server is reachable

`sql.Open` creates a handle for a driver and its connection information. With `database/sql`, this call may only validate its arguments without opening a real connection. If startup must verify connectivity, call `PingContext` with a context that has a deadline.

```go
ctx, cancel := context.WithTimeout(startupCtx, 2*time.Second)
defer cancel()

if err := db.PingContext(ctx); err != nil {
    return fmt.Errorf("ping database: %w", err)
}
```

Ping tells us whether the application can communicate with the database at that moment. It does not prove that migrations have run, that permissions are correct on every table, or that business queries will succeed. Those require separate evidence.

## 3. Give the pool a clear lifetime

Create the pool while assembling the application, pass it to the adapters that need it, and close it during a controlled shutdown. `DB.Close` prevents new queries from starting and waits for queries already running to finish, so it usually belongs to the service lifecycle rather than an individual handler.

Do not put `defer db.Close()` in a function called for every request. That function would close the pool after the first request. Conversely, do not let every package open a pool without a place to manage configuration and shutdown.

## 4. A query borrows a connection for a period of time

When we call `db.QueryContext`, `database/sql` needs a connection to run the query. If the query returns `*sql.Rows`, using the result is not finished yet: the program may still need to call `Next` and `Scan` several times. Related resources are cleaned up and the connection can return to the pool when the result's lifetime ends.

That makes the way we write the loop a capacity decision. If the code reads one row, calls a slow API, and only then reads the next row, it may hold one connection throughout those network waits. SQL can finish quickly while the pool still lacks connections because the Go layer has not finished using `Rows`.

## 5. Close `Rows` when you do not read it all

When `Next` reaches the end of all result sets, `database/sql` closes `Rows` automatically. Even so, the function should own cleanup on every exit path. `defer rows.Close()` protects cases where `Scan` fails, the caller takes only the first few rows, or another branch returns early.

The following fragment shows the ownership flow; `OrderSummary` and imports are omitted. `$1` is a PostgreSQL-style placeholder; other drivers/databases may use a different form.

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

If the function stops after some rows, `defer` calls `Close` before returning. A `defer` inside a long loop does not close a resource at the end of each iteration; it runs when the current function returns. If each iteration opens a new query result, move one iteration into a short helper or close explicitly before starting the next. For an ordinary read query, handle close errors according to the application's contract; if a result can carry an automatic-commit error or multiple result sets, check the driver guidance and inspect close errors for that operation.

## 6. `Next` returning `false` does not tell us why the loop stopped

`Rows.Next()` returns `false` when there are no more rows or when an error occurs while reading the next row. The loop condition alone does not distinguish those cases. After the loop, check `Rows.Err()` so a partially read result does not look like a complete list.

`Scan` can also fail: for example, the column count may not match, a value may not convert to the target type, or the driver may report an error. Return the error with the current operation's context, but do not log it and silently return partial data when the caller expects the whole result.

`QueryRowContext` is appropriate when the contract needs one row. Its error is reported by `Scan`; if no row is found, `Scan` returns `sql.ErrNoRows`. Do not call `QueryRow` and ignore the error because the initial call does not return an error directly.

## 7. SQL `NULL` is not a Go zero value

A SQL column may contain `NULL`. `NULL` is not the same as an empty string, zero, or `false`; if the Go target type cannot represent absence, `Scan` may return an error instead of silently choosing a business value.

With `database/sql`, use a nullable type such as `sql.NullString`:

~~~go
var note sql.NullString
if err := rows.Scan(&note); err != nil {
    return err
}

if note.Valid {
    // note.String contains the value.
} else {
    // The column is SQL NULL; handle it according to the application contract.
}
~~~

The `Valid` flag keeps two questions separate: whether the column has a value, and what that value is. Choose a nullable type according to the schema's meaning; do not turn `NULL` into `""` just to make a scan error disappear.

Alongside pointers and types such as `sql.NullString` and `sql.NullInt64`, current Go versions also provide the generic `sql.Null[T]` (since Go 1.22):

```go
var department sql.Null[string]
if err := rows.Scan(&department); err != nil {
    return err
}
if department.Valid {
    // department.V contains the string value.
}
```

With all three approaches, the application still decides what `NULL` means in the domain. The Go type preserves state across the scan boundary; it does not make a nullable database column required business data, or the other way around.

## 8. Prepared statements have a lifetime too

A prepared statement can be useful when the same SQL is executed repeatedly and the driver/database can benefit from preparation. It does not automatically make every query faster: the cost and behavior depend on the driver, database, and workload. There is no need to create a separate statement for every request just to “use prepared statements.”

A statement prepared through `DB` can be used concurrently and is maintained by `database/sql` across the pool's connections. Close it when its usage scope ends, often with `defer stmt.Close()` where it is initialized for long-term use. A statement prepared on a `Tx` or `Conn` is bound to that connection; it becomes unusable when the transaction or connection ends.

Keeping values separate from SQL text also matters for security. For a parameterized query, pass each value through the arguments to `QueryContext` or `ExecContext`; do not interpolate input with `fmt.Sprintf`:

```go
row := db.QueryRowContext(ctx,
    "SELECT name FROM users WHERE id = ?",
    userID,
)
```

Placeholders depend on the database and driver; PostgreSQL commonly uses `$1`, while some drivers use `?`. `database/sql` can prepare a parameterized query for an individual call, so a separate `Prepare` call is not required to avoid SQL injection. Parameters protect **values**; they cannot stand in for table names, column names, or SQL keywords. If query structure must vary, choose from an allowlist instead of concatenating untrusted input.

## 9. `Conn.Close` returns a connection to the pool

Most queries should call `DB` directly and let the pool choose a connection. Use `db.Conn(ctx)` only when the application truly needs several operations on the same database session, such as a feature that depends on connection-specific state.

`DB.Conn(ctx)` may wait until the pool has a connection or the context is canceled. After use, call `Conn.Close()` to return the connection to the pool. Here, `Close` does not mean the application permanently closes the physical connection and removes it from the database; the pool decides whether to retain or replace it based on its state and configuration.

A `Conn` held for too long also occupies one place under the pool limit. Acquire it only when needed, and do not hold it while waiting for a user, calling another service, or doing work unrelated to the database session.

## 10. A transaction holds one connection until it ends

When `BeginTx` is called, `database/sql` binds the transaction to a connection. Operations inside that transaction must use `tx`, not return to `db`. The connection goes back to the pool when the transaction commits or rolls back.

That is why a long transaction reduces the number of connections available to other work. Do not open a transaction at the start of a request and hold it while calling a payment API, waiting for a user, or building a response. Keep it short around the operations that need to commit together; the [previous note on transactions](/en/notes/go/service-usecases-transactions-and-repositories/) explains the use-case boundary and commit errors.

If the context passed to `BeginTx` is canceled, `database/sql` rolls the transaction back and `Commit` returns an error. This does not remove driver limitations around query cancellation or make a commit error absolute proof of server state. For errors before commit, perform rollback cleanup; for commit errors, follow the contract for uncertain outcomes and idempotency.

## 11. A pool limit creates a real queue

Suppose a process calls `SetMaxOpenConns(2)`. If two operations are using connections, a third operation cannot get another connection from the pool; it must wait for one to be returned or for its deadline to expire. This is backpressure at the application layer, not enough evidence to conclude that the database is slow.

The limit behaves much like a semaphore. Code can deadlock if it holds an existing connection but asks the same pool for another connection to finish. For example, with a limit of one, a transaction that holds the connection calls `db.QueryContext` by mistake instead of `tx.QueryContext`: the new query waits for a connection that the transaction will return only after its callback finishes. If the callback waits for that query, both are stuck.

Use the right `tx` inside a transaction, close resources early, and pass a context with a time limit to detect or avoid some forms of unbounded waiting. A timeout does not fix the structure; it only lets the request exit with an error after waiting.

## 12. Follow a slow request through the pool

In the opening example, the pool has two connections. Requests A and B both run queries and keep `Rows` open while processing additional data. Request C calls a query while both slots are busy. `database/sql` waits for a connection; C's latency grows even though its query may not have started.

| Time | Request A | Request B | Request C | Pool |
| --- | --- | --- | --- | --- |
| t0 | Query is returning results | Query is returning results | Not here yet | 2 connections in use |
| t1 | Keeps `Rows` for more work | Keeps `Rows` for more work | Needs to run a query | No connection is idle |
| t2 | Has not closed `Rows` | Still processing | Waits for a connection | `WaitCount` may rise |
| t3 | Closes/finishes the result | Still processing | Gets the returned connection | C can start being served |

`DB.Stats()` provides `InUse`, `Idle`, `WaitCount`, and `WaitDuration`. The two wait values are cumulative counters; compare their change over a time window with request latency and the number of running queries. They help answer “how many requests are queued?” but do not identify on their own whether the cause is a slow query, long-held `Rows`, a long transaction, or a pool limit that is too low.

## 13. Change one condition: release `Rows` before the slow step

Keep the same query, connection count, and requests; move the expensive processing until after the needed columns have been read and `Rows` has been closed. If the result set is small, scan it into a slice and return the connection before building the response. Request C can then get a connection sooner even while A and B are still formatting data.

If the result set is very large, loading everything into memory can create RAM pressure. In that case, process each part quickly enough not to hold a cursor while waiting on remote work, or paginate with a suitable contract. The choice trades connection hold time, memory, latency, and pagination consistency; there is no single answer for every query.

## 14. Context carries an operation deadline to the database

An HTTP request usually already has a context. Pass it through the use case to `QueryContext`, `ExecContext`, or `BeginTx`; do not replace it with `context.Background()` midway if the operation still belongs to the original request. Context carries deadlines and cancellation signals with the operation.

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

If the application creates a child context with `WithTimeout`, call its cancel function to release its timer and references. Choose the deadline from the request's remaining budget; do not give a database call a timeout longer than the entire time the caller is willing to wait.

## 15. Canceling an operation is not a command that forces every database to stop immediately

`Context` tells functions that the caller no longer needs the work. `database/sql` passes that signal through context-aware APIs, but the package also warns that a driver without cancellation support may not return until the query completes. Cancellation at the server and the time when a connection can be reused depend on the driver and database.

Therefore, a timeout limits waiting on the application side but does not prove that every operation stopped on the server immediately. For writes, understand the possibility of an uncertain outcome, the constraints/idempotency contract, and how to check state before retrying. The [Go Context note](/en/notes/go/context/) explains request lifetime and passing cancellation across layers.

## 16. Pool limits must fit the whole system

`SetMaxOpenConns` limits the number of connections managed by one `*sql.DB` in one process. With eight replicas, each allowing up to twenty connections, the potential total is already 160, before counting workers, migration processes, operational consoles, or other applications.

On the other hand, a larger pool can help if the application is limited by only two connections while the database still has capacity and independent queries are waiting. It can make things worse if the database is already busy with CPU, locks, or I/O: more concurrent queries increase contention and execution time. Pool size is not an independent “throughput” control separate from the database's limits.

Set a connection budget across services and environments, then tune it from real observations. `SetMaxIdleConns`, `SetConnMaxIdleTime`, and `SetConnMaxLifetime` control how long the pool retains idle connections or reuses them; they trade off reconnection and server state and do not replace capacity planning.

The four settings control different things:

| Setting | What it limits | Operational question |
| --- | --- | --- |
| `SetMaxOpenConns` | Total open connections; currently unlimited by default | How many connections may this process consume from the shared budget? |
| `SetMaxIdleConns` | Idle connections retained; currently defaults to 2 | After a traffic burst, how many connections should stay ready to avoid reconnects? |
| `SetConnMaxIdleTime` | How long a connection may stay idle; currently unlimited by default | After a burst, when should idle connections be retired? |
| `SetConnMaxLifetime` | How long a connection may be reused; currently unlimited by default | Should connections rotate to follow a load balancer or infrastructure policy? |

An idle-time or lifetime expiry may be enforced lazily before the next use; setting a limit does not mean the pool closes every connection at that exact instant. These defaults come from the current `database/sql` documentation and may change between Go releases. Choose limits from the system-wide budget, database behavior, and service measurements.

## 17. Read pool metrics alongside database metrics

Start with `DB.Stats()` for each pool: `MaxOpenConnections`, `OpenConnections`, `InUse`, `Idle`, `WaitCount`, and `WaitDuration`. Compare their changes across time windows instead of reading one cumulative total. If `InUse` stays at the limit and wait rises, callers are waiting; the cause could be a slow query or a resource held too long.

Compare that with query latency, handler latency, database CPU/I/O, lock waits, connections from all replicas, and actual query volume. If you only raise `MaxOpenConns`, the queue may move from Go's pool to the database without making requests faster. The [database observability and performance diagnosis note](/en/notes/database/database-observability-and-performance-diagnosis/) goes deeper into database-side signals.

## 18. Who owns closing each resource?

| Resource | Usual owner | End of lifetime |
| --- | --- | --- |
| `*sql.DB` | Composition root / service process | Controlled shutdown |
| `*sql.Rows` | Function that ran the query | End of result set or `Close`, including before `return` |
| `*sql.Stmt` | Component that initialized the statement | When no longer used; a statement in a `Tx` ends with the transaction |
| `*sql.Conn` | Function that needs a specific session | `Conn.Close` to return it to the pool |
| `*sql.Tx` | Use case or transaction runner | `Commit` or `Rollback` |

“Close” has different semantics for each type. Closing `Rows` finishes reading results; closing `Conn` returns it to the pool; closing `DB` stops the handle for the whole process. Put lifecycle code in the layer that owns the resource instead of letting a deep helper close a shared pool.

## 19. Does increasing the number of connections always increase throughput?

No. Raising the limit only allows more operations to borrow connections from the pool at once. If the queue is caused only by a pool limit and the database has spare capacity, it may reduce wait time. If the database is saturated, more concurrent operations may increase contention, raise latency, and keep even more connections busy.

We need to know where the queue is, query duration, resource hold time, replica count, and the database-side connection budget together. When evidence shows `Rows` or a transaction holds a connection for too long, fixing the lifetime is often more useful than enlarging the pool.

## 20. Self-check: what if a request expires while waiting for a connection?

Suppose the pool allows one connection. Request A holds it while reading `Rows`; request B calls `db.Conn(ctx)` with 100 ms remaining before its deadline. If A has not returned the connection before the deadline, B may get a context error instead of a session. The deadline limits B's wait; it does not fix A's long-held resource.

If A closes `Rows` soon after reading the data it needs, B may receive the connection before its deadline. If B has already sent a query to the driver when its context expires, whether the query stops depends on the driver. When a user asks to retry a write after a timeout, first determine how far the original request may have progressed in the database; do not treat the client's error as sole proof that no change occurred.

## References

- [Managing connections — Go](https://go.dev/doc/database/manage-connections): pools, connection limits, idle connections, and lifetime.
- [Querying for data — Go](https://go.dev/doc/database/querying): `QueryContext`, iterating `Rows`, closing it, and checking errors.
- [Package `database/sql`, Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4): the versioned contracts for `DB`, `Conn`, `Rows`, `Stmt`, `Tx`, and `DBStats`.
- [Avoiding SQL injection risk — Go](https://go.dev/doc/database/sql-injection): passing values separately as query arguments and placeholder differences across drivers.
- [Package `context`, Go 1.27.4](https://pkg.go.dev/context@go1.27.4): deadlines, cancellation, and context propagation.
- [Canceling in-progress operations — Go](https://go.dev/doc/database/cancel-operations): passing context to database operations and driver-dependent limits.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): transaction lifetime, `Commit`, `Rollback`, and transaction-specific operations.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chapter 10: #78 “Common SQL mistakes” (PDF pp.264–268). The #79 introduction on p.269 opens the transient-resource discussion; detailed HTTP body, file, and other lifetime mistakes remain in specialist notes.
- [Use cases, repositories, and transactions](/en/notes/go/service-usecases-transactions-and-repositories/), [I/O and resource lifetime](/en/notes/go/io-readers-writers-and-resource-lifetimes/), [Go Context](/en/notes/go/context/).

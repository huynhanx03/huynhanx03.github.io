---
title: "Testing Failures and Partial Success"
category: "Go"
tags: ["golang", "testing", "transactions", "errors", "outbox"]
description: "Follow an order through a transaction, commit, and event publication to see which state a test must inspect when each boundary fails."
updated: 2026-11-27
translationKey: "go/testing-errors-partial-success-and-transactions"
---

An order moves from `pending` to `paid`, and the system then sends an `OrderPaid` event to another service. If the database records the order but the event-sending call returns an error, “the function failed” is not a complete answer. Was the order paid? Did the event reach the broker? Could retrying the operation record it twice?

To answer, we need to track state in both places and the order in which the boundaries occur: the database begins a transaction, statements change data, `Commit` runs, and then the application calls an external system. This note uses that scenario to design testable error contracts, inject failures at specific steps, and distinguish rollback from an unknown commit outcome. You should know [how Go classifies and wraps errors](/en/notes/go/errors/), [interfaces](/en/notes/go/interfaces/), and [how to choose a fake, mock, or real adapter](/en/notes/go/testing-fakes-mocks-and-real-adapters/).

## 1. An error reports a failed call; it does not describe persisted state

Suppose the initial state is:

| Store | Initial state |
| --- | --- |
| `orders` table | Order `A17` is `pending` |
| `outbox_events` table | Event `evt-42` does not exist |
| Broker | Has not received `evt-42` |

The first version of the use case might do two things in sequence: update the order in the database, then call a publisher. If the `UPDATE` succeeds and the transaction commits, but the publisher fails, the state may be `orders(A17)=paid` while the broker has not received the event. The use case returns an error, but that error does not undo a commit that has already happened.

This is partial success: one step in the workflow is durable while a later step is incomplete. An `error` is the result returned to the caller; it is not a copy of the state in the database or broker. A test that only checks `if err == nil` or compares an error message misses the most important fact.

## 2. A transaction covers only the operations inside that transaction

A transaction groups multiple database operations into one atomic change within the database and engine in use. Before commit, an error in one statement can lead us to roll back the work performed inside the transaction. After `Commit` succeeds, `Rollback` cannot take back the committed data.

With `database/sql`, statements that belong to the transaction must be issued through `sql.Tx`. Calling `db.ExecContext` midway through the workflow instead of `tx.ExecContext` runs outside the transaction. When `Commit` returns `nil`, the Go documentation confirms that the transaction's changes are applied as one atomic change. When `Commit` returns an error, results from earlier queries and executions through that `Tx` must be treated as invalid; do not use them as proof that the commit succeeded.

A database transaction does not include an HTTP call, an email, or a publish to a broker. If we commit the order and then publish, the process can stop between the two steps. If we publish first and the transaction rolls back, another service may receive an event about a change that was never committed. Changing the order only changes which side can be wrong; the two systems do not become one shared transaction.

## 3. Inject a failure at each boundary, then inspect durable state

Fault injection means deliberately making a dependency or a particular step return an error. We do not choose a random failure; we choose a boundary so we can check whether state before and after that boundary matches the contract.

For `A17`, first define the possible failure points:

| Injected failure point | What has happened | What to check |
| --- | --- | --- |
| Order update fails before commit | Transaction has not committed | Order remains `pending`; publisher was not called |
| Writing the outbox event fails | Order update may have run inside the transaction | Rollback keeps the order `pending`; `evt-42` is absent from the outbox |
| `Commit` is definitively rejected by the database | The transaction was not committed under the simulated outcome | Order remains `pending`; no publish occurred |
| `Commit` returns an error because the connection is lost around acknowledgement | The client does not know the actual state if the database/driver gives no definite answer | Do not claim rollback; reconcile using `A17` or a stable operation key |
| Commit succeeds, publisher rejects before accepting the event | Order is `paid`; broker has not received the event | With direct publishing, the test must expose this inconsistent state |
| Publisher times out after it may have accepted the event | Order is `paid`; broker may or may not have received the event | Publish outcome is unknown; do not assume retry is harmless |

A fake can provide named failures such as `failUpdate`, `failOutboxInsert`, or `failPublishBeforeAccept`. Let the fake keep transaction changes as temporary state and copy them into durable state only on commit; rollback discards the temporary changes. This makes use-case branches repeatable. But the fake proves only the model it implements: it does not prove that real SQL, a driver, or an engine applies transactions the way the fake does.

An integration test using the real adapter and database should check questions about the real transaction: seed order `A17` as `pending`, fail the outbox insert, read the row back from the database, and confirm the order is still `pending`. This also exercises the selected migration, statement, driver, and engine configuration. It does not establish every concurrent schedule or every kind of network failure.

## 4. Follow the main example: commit succeeds, then event publication fails

Start with the state in section 1. A direct-publish workflow does this:

1. Begin a transaction.
2. Change `A17` from `pending` to `paid`.
3. Commit the transaction and receive confirmation of success.
4. Call `Publish(evt-42)`.
5. The publisher returns `ErrBrokerUnavailable` before accepting the event.

Under these specific assumptions, the result is `orders(A17)=paid`, the broker does not have `evt-42`, and the use case returns a publish error. Changing one condition reveals the important boundary: if the failure occurs at step 2 or 3 and the transaction really rolls back, the order remains `pending`; if commit succeeded before the failure appeared, rollback cannot return the order to `pending`.

A useful test must observe what can remain after the function returns:

- Read the order from the database: is its state `paid`?
- Ask a publisher fake whether it accepted the event, or inspect durable queue/outbox state if that is the application's contract.
- Check the error by the type or cause that callers are promised to recognize, such as `errors.Is(err, ErrBrokerUnavailable)`, instead of pinning the test to the full wording.

If a test only expects an error, it still passes even if the database marks the order `paid` and there is no way to resend the event. If it only expects the text `broker unavailable`, it also fails to reveal a lost event when the message changes. Persisted state and delivery state tell us which step actually occurred.

## 5. An outbox stores the intent to publish in the same transaction as the data change

When the order and its event must be recorded together, one approach is a transactional outbox. Instead of calling the broker in the transaction flow, the application updates the order and inserts an event row in the same database transaction:

~~~go
func markPaid(ctx context.Context, db *sql.DB, orderID int64, eventID string) (err error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin payment transaction: %w", err)
	}
	defer func() {
		rollbackErr := tx.Rollback()
		if rollbackErr != nil && !errors.Is(rollbackErr, sql.ErrTxDone) {
			err = errors.Join(err, fmt.Errorf("rollback payment: %w", rollbackErr))
		}
	}()

	result, err := tx.ExecContext(ctx,
		"UPDATE orders SET status = ? WHERE id = ? AND status = ?",
		"paid", orderID, "pending")
	if err != nil {
		return fmt.Errorf("mark order paid: %w", err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("check order transition: %w", err)
	}
	if changed != 1 {
		return ErrOrderNotPending
	}

	if _, err := tx.ExecContext(ctx,
		"INSERT INTO outbox_events (id, kind, aggregate_id) VALUES (?, ?, ?)",
		eventID, "OrderPaid", orderID); err != nil {
		return fmt.Errorf("record OrderPaid event: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit payment and event intent: %w", err)
	}
	return nil
}
~~~

This is illustrative code that has not been run; the `?` placeholders, table names, affected-row handling, and error structure must match the real driver and schema. Some drivers do not support `RowsAffected`; the adapter must use an equivalent mechanism for the selected engine. `ErrOrderNotPending` is a domain error declared in the package that uses the use case, not a method on a model. The example assumes `eventID` is stable for one intent and has an appropriate uniqueness constraint. The named `err` lets the deferred function preserve both the operation error and a rollback error with `errors.Join` (Go 1.20 or later), while ignoring `sql.ErrTxDone` after the transaction has ended; a project with a lower Go baseline needs a compatible way to combine errors.

Now the `paid` state and the intent to emit `evt-42` are recorded in one database commit. A separate dispatcher reads outbox rows and sends the event. If the broker is temporarily unavailable before it accepts the event, the row remains for retry. After that failure, a test can establish that “the event intent was persisted and remains pending,” but not that “the broker received the event.”

An outbox does not provide exactly-once delivery across a database and a broker. If the broker receives the event but the dispatcher loses its connection before marking the row sent, the dispatcher may send it again. Give the event a stable identity; a consumer can record processed identities to detect repeated delivery. To make that record prevent the business effect from repeating, the processed marker must be consistent with the consumer's own business change—usually by writing both in one transaction in that store. Retry is safe only when both producer and consumer have an appropriate contract for repeated attempts.

[The note on jobs and invocation](/en/notes/go/command-jobs-and-invocation/) goes deeper into operation logs, replay, and repeated side effects; here, we only need to distinguish a persisted intent from an event accepted by the broker.

## 6. An unknown commit outcome is not the same as a rollback

Separate two things: what the database did and what the client knows. The database may process `COMMIT`, then the connection may break before the client receives confirmation. On the client side, an error while calling `Commit` does not by itself prove that the transaction rolled back. The `database/sql` guidance requires callers to discard results from earlier operations on the transaction when `Commit` fails; those results cannot establish the final state. Calling `Rollback` after a failed `Commit` is not a way to reconcile the outcome: the `sql.Tx` has already ended at the API boundary, so a later operation cannot tell the client what the server persisted.

A context timeout also says only that the caller could no longer wait within its deadline. It does not prove that an external command never ran. The way to determine the final commit outcome depends on the database, driver, and protocol. PostgreSQL states in its separate documentation for **libpq pipeline mode** that a client should treat `COMMIT` as confirmed only after receiving its corresponding result; that caveat is specific to libpq's pipeline mode, not a rule for every Go driver.

A test that controls the outcome “the server definitely rejected commit” is not a substitute for a test of a lost response around commit. For operations that may be retried, an application often needs an idempotency key or stable operation ID to look up the result before creating a new operation. For example, query `A17` by operation `pay-42`, inspect the order state and event intent, and then decide whether to continue, return the previous result, or report that reconciliation is needed. If the database does not provide enough information to distinguish the outcome, keep it unknown until reconciliation; do not relabel it “rolled back” just to make the caller's logic easier.

## 7. Preserve both the operation error and cleanup error when both matter

A transaction is often opened with `defer tx.Rollback()` so every error path before commit cleans it up. After a successful commit, the transaction has ended; the deferred rollback does not undo anything. With `database/sql`, an operation on a finished transaction may return `sql.ErrTxDone`; that is not evidence that the commit was reversed. The Go documentation also says that even if rollback returns an error, the transaction is no longer usable and has not been committed.

If the main operation has failed and rollback or cleanup also fails, do not silently replace the primary error with the cleanup error or discard both when they are important for diagnosis. In Go 1.20 and later, `errors.Join` can preserve multiple causes for callers to inspect; for a lower project baseline, use an approach compatible with that baseline. Join only errors that the contract or operations need to know about, and do not report rollback as a new failure when the transaction already committed successfully.

The right level of checking depends on what we need to establish. A fake is fast and controls each branch; an integration test checks the adapter against a particular database; a test with a real broker or separate contract environment is needed for evidence about the publisher connection. No single test proves every failure, every schedule, or exactly-once event delivery.

## 8. Check yourself: which assertion catches a lost event?

Order `A17` has changed to `paid`, but the event-send call returned an error. Is `errors.Is(err, ErrBrokerUnavailable)` enough to prove the event will be sent?

**Explanation:** No. That assertion confirms only the error category returned to the caller. With direct publishing, read the order state again and check the publisher or broker according to the contract: if the order is `paid` but the event was not accepted, the test has exposed partial success. With an outbox, check that the order is `paid` and `evt-42` remains `pending`; test retry in a separate dispatcher test, then verify that the consumer handles repeated delivery by event ID. These assertions follow state and durable effects instead of depending on an error message.

Do not call the production function to calculate its own expected state and then compare the result with itself; the same bug can exist on both sides. A small, independently stated expected state — `pending` before commit, `paid` after commit, `evt-42` awaiting delivery — is an easier oracle to inspect. This does not forbid sharing fixtures or data in tests; it reminds us to keep the verification independent from the logic under test.

*Learning Test-Driven Development* illustrates this trade-off with two assertions for `factorial(5)`: compare it with the separately written calculation `5 * 4 * 3 * 2`, or with `5 * factorial(4)`. The second calls the function under test to produce part of its expected value; if the same defect affects both calls, actual and expected can be wrong in the same way. The first repeats the multiplication but uses an independent calculation, so it can catch some failures the second form misses. This is not a rule to remove every repeated expression: an oracle should be independent of the defect under test while remaining clear and correct. Here, reading the order and outbox state after commit is more independent evidence than calling the use case to calculate its own expected state.

## References

- *Learning Test-Driven Development*, Chapter 10, PDF pp. 147–160: the Error Wish List and Go example establish a caller-visible error contract; the Code Smell discussion on p.159 warns that tests can hide the same mistake when they repeat implementation logic, without banning all duplication.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): `sql.Tx` scope, commit results, and deferred rollback.
- [Canceling in-progress operations — Go](https://go.dev/doc/database/cancel-operations): canceling database operations with a context.
- [Package `database/sql`](https://pkg.go.dev/database/sql): transaction `Commit`, `Rollback`, and finished-transaction state.
- [Package `errors`](https://pkg.go.dev/errors#Join): joining errors so callers can still inspect their underlying causes.
- [PostgreSQL libpq Pipeline Mode](https://www.postgresql.org/docs/18/libpq-pipeline-mode.html): commit acknowledgement in pipeline mode specifically.
- [Transactional outbox pattern — AWS Prescriptive Guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html): dual-write failures, repeated delivery, and idempotent consumers.
- [Go Test Comments](https://go.dev/wiki/TestComments): keep assertions focused on behavior rather than fragile error wording.

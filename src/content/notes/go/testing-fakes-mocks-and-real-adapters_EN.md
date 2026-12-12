---
title: "Choosing Fakes, Mocks, and Real Dependencies"
category: "Go"
tags: ["golang", "testing", "fake", "mock", "integration-tests"]
description: "Follow a stock reservation to understand a dependency's contract, distinguish fakes, stubs, mocks, and real adapters, and see what each kind of test can prove."
updated: 2026-11-27
translationKey: "go/testing-fakes-mocks-and-real-adapters"
---

A shop has five blue shirts left. A use case receives a request to reserve three. If the next request also asks for three, it must report insufficient stock and must not make the quantity negative. We want to check this rule quickly without opening a database for every run. But an in-memory fake cannot prove that the SQL statement and the real database behave correctly together.

So we need to choose a dependency according to the question the test is answering. A fake helps control behavior at the use-case boundary. A real adapter tells us whether the code works with the chosen driver, schema, and database. A mock can observe interactions, but it should lock down only interactions that belong to the contract.

You should know about [Go interfaces](/en/notes/go/interfaces/), [error handling](/en/notes/go/errors/), and [testing at the behavior-owning layer](/en/notes/go/testing-behavior-boundaries-and-top-down/). The example assumes that the SKU exists. Each reservation is one operation: success subtracts the requested quantity exactly once; insufficient stock leaves the quantity unchanged. A real system must separately define what happens when a connection failure leaves us unsure whether the operation was recorded.

## 1. Write the contract before choosing a dependency

A contract is more than a method signature. For a reservation operation, the caller needs to know which inputs are valid, what each result means, and which state is allowed to change.

| Situation | Use-case result | Inventory state under the contract |
| --- | --- | --- |
| Quantity is positive and enough stock exists | No error | Decrease by exactly the requested quantity |
| Quantity is positive but stock is insufficient | `ErrStockUnavailable` | Unchanged |
| Quantity is zero or negative | `ErrInvalidQuantity` | The inventory dependency is not called |
| Operational adapter failure | An error is returned with its cause preserved | Do not infer that the operation definitely did not happen |

The last case needs a clear condition. If a database reports a timeout after processing a command but before the client receives the result, the caller may not know whether the stock was decremented. A technical error does not automatically mean “nothing was reserved.” For a networked operation or one that may be retried, the contract must describe an unknown outcome, reconciliation, or an idempotency key; this article's example does not implement that workflow.

The interface should describe the capability the use case needs, not the database's entire API. This example places the interface in the package that uses it; a production adapter can be a concrete type such as `SQLStock`. Business rules and validation belong in the service or use case; a model only holds data.

~~~go
type Stock interface {
	Reserve(ctx context.Context, sku string, quantity int) error
}

type ReservationService struct {
	stock Stock
}

func (s ReservationService) Reserve(ctx context.Context, sku string, quantity int) error {
	if quantity <= 0 {
		return ErrInvalidQuantity
	}

	if err := s.stock.Reserve(ctx, sku, quantity); err != nil {
		return fmt.Errorf("reserve stock: %w", err)
	}
	return nil
}
~~~

The code is illustrative and omits imports, error declarations, and a constructor. `Stock` has one method because that is the capability the service needs to reserve stock. At application wiring time, the startup composition point passes the real adapter to the service; a test can pass a different implementation. The current number of implementations alone is not a sufficient reason to add an interface: the boundary should express a capability and help its caller.

## 2. Fakes, stubs, mocks, and real adapters answer different questions

Terminology can vary a little between teams and libraries. In this article, we use these distinctions:

| Choice | What it does | What the test can conclude |
| --- | --- | --- |
| **Stub** | Returns a configured result, such as always returning `ErrDatabaseUnavailable`. | How the caller reacts to that result. A stub does not model the inventory's full state. |
| **Fake** | Provides a simplified stateful implementation, such as a map from SKU to quantity. | How the use case handles branches implemented by the fake. |
| **Mock** | Records and checks expectations about calls, arguments, or interaction order. | Whether a particular interaction occurred as the contract requires. |
| **Real adapter** | Calls the selected driver and database using their schema and configuration. | How the adapter actually issues commands and reads results in the test environment. |

A fake can be small and still have state: reserve three from five, then two remain. A stub is useful for deliberately supplying an external failure, such as a temporary outage. A mock is useful when an interaction itself is an observable promise, such as “invalid input does not call inventory” or “publish an event only after saving succeeds.”

Do not use a mock to verify every internal call just because it can record a trace. If a refactor renames a helper or combines two functions while caller-visible behavior stays the same, the test should not need to change. On the other hand, when the order of side effects is part of the contract, such as requiring a successful save before publishing an event, check that order at the boundary that owns the behavior.

## 3. Use a fake to follow the use case's decision

The fake below stores quantities by SKU. If enough stock exists, it subtracts the requested amount; if the SKU is missing or the quantity is insufficient, it returns `ErrStockUnavailable` without changing the map. This is enough to model the use-case branches in the example, but it is not a copy of a database.

~~~go
type memoryStock struct {
	available map[string]int
	calls     int
}

func (f *memoryStock) Reserve(_ context.Context, sku string, quantity int) error {
	f.calls++

	available, ok := f.available[sku]
	if !ok || available < quantity {
		return ErrStockUnavailable
	}

	f.available[sku] = available - quantity
	return nil
}
~~~

Follow one purchase flow: with five units, reserving three leaves two; another request for three must be rejected without changing those two. In the suite, each subtest creates a new inventory instead of sharing state: the insufficient-stock case starts at two, the same state left by the first reservation; the “exact amount” case starts at three to check the equality boundary. Each subtest calls the service once and checks the result and fake:

~~~go
func TestReserveStock(t *testing.T) {
	cases := []struct {
		name           string
		available      int
		quantity       int
		wantErr        error
		wantAvailable  int
		wantStorageUse int
	}{
		{name: "enough stock", available: 5, quantity: 3, wantAvailable: 2, wantStorageUse: 1},
		{name: "exact amount", available: 3, quantity: 3, wantAvailable: 0, wantStorageUse: 1},
		{name: "insufficient stock", available: 2, quantity: 3, wantErr: ErrStockUnavailable, wantAvailable: 2, wantStorageUse: 1},
		{name: "zero quantity", available: 5, quantity: 0, wantErr: ErrInvalidQuantity, wantAvailable: 5, wantStorageUse: 0},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stock := &memoryStock{
				available: map[string]int{"shirt-blue": tc.available},
			}
			service := ReservationService{stock: stock}

			err := service.Reserve(context.Background(), "shirt-blue", tc.quantity)
			if tc.wantErr == nil {
				if err != nil {
					t.Fatalf("Reserve() error = %v, want nil", err)
				}
			} else if !errors.Is(err, tc.wantErr) {
				t.Fatalf("Reserve() error = %v, want %v", err, tc.wantErr)
			}

			if got := stock.available["shirt-blue"]; got != tc.wantAvailable {
				t.Fatalf("available after Reserve() = %d, want %d", got, tc.wantAvailable)
			}
			if stock.calls != tc.wantStorageUse {
				t.Fatalf("storage calls = %d, want %d", stock.calls, tc.wantStorageUse)
			}
		})
	}
}
~~~

Here, checking that inventory is not called for an invalid quantity is meaningful because it is a promised boundary. The counter is not intended to force the service to call an internal helper in a particular order. The fake is created anew for this test; if tests shared one map, an earlier case could make a later case depend on execution order. This fake is also not safe for concurrent calls; parallel tests should use separate instances or add synchronization if they need to test concurrent behavior itself.

Running the same cases with a fake proves only how the use case behaves with that fake implementation. If the fake subtracts incorrectly, the test can stay green while the real adapter has a different bug. Therefore, a fake must follow the contract the test relies on, and the real adapter needs a separate check.

## 4. Put the real adapter and database into the appropriate test

The service calls the reservation port only after checking that the quantity is positive. If an adapter has other callers, it must validate that precondition too. A SQL adapter can combine the sufficient-stock condition and the subtraction in the same statement. The example below uses PostgreSQL-style placeholders; MySQL and some drivers use different syntax.

~~~sql
UPDATE inventory
SET available = available - $2
WHERE sku = $1 AND available >= $2;
~~~

Assume that `sku` is unique. If the database reports one updated row, the adapter can return success. If no row matches, the SKU is missing or stock is insufficient; the example contract groups both cases under `ErrStockUnavailable`. The adapter must check execution errors and how the driver reports the affected-row count. The `database/sql` API does not guarantee that every driver supports `RowsAffected`.

Putting the condition and subtraction in one statement avoids the error-prone pattern of “read quantity, compare in Go, then write a new value” as separate steps. Still, SQL dialect, engine, transaction, and isolation level affect how competing operations are handled. Do not treat the statement above as universal proof for every database; check it against the engine the actual system uses.

A useful integration test runs the adapter against a real database or an isolated instance using the same engine/dialect and migrations. Each case starts from a separately seeded row so one test does not inherit another test’s state:

1. Seed `shirt-blue` with five units and reserve three; expect no error and read back two.
2. Seed two units and reserve three; expect `ErrStockUnavailable` and read back two still. This is the state left by the first case, but it is created independently.
3. Seed exactly three units and reserve three; expect success and read back zero.

The third case changes only the starting quantity from two to three compared with the insufficient-stock case; the same request for three changes from failure to success. It can reveal an adapter that used `>` instead of `>=`. These cases provide evidence about the schema, SQL, driver, and engine in that configuration; they do not prove every load, isolation level, long transaction, or concurrent schedule. If the system promises to handle two competing requests, add an integration case for that promise against the real database.

The `*sql.DB` handle manages a connection pool and can be shared between goroutines; it is not one connection. `PingContext` can verify connectivity to a database, but a successful ping does not prove that the adapter's migration, query, or transaction works. Those need checks using the actual operation the adapter provides.

## 5. Choose evidence by the question, not by the test's name

| What we need to know | Suitable dependency | Limitation to remember |
| --- | --- | --- |
| How does the use case reject invalid quantities, preserve errors, and handle insufficient stock? | Stateful fake | Covers only behavior modeled by the fake. |
| How does a caller react to a known failure? | Stub returning a configured error | Does not prove the real storage returns the same error in every situation. |
| Does invalid input call inventory? | Fake with a counter or a mock at the boundary | Assert an interaction only when it is part of the contract. |
| Do the SQL, migrations, driver, and read/write results agree? | Real adapter with a database integration test | Proves only the scenarios run on that configuration. |
| Do important user flows connect the layers? | A few end-to-end tests | Broader evidence, usually slower and harder to diagnose. |

Each layer has a different cost. A fake runs quickly and isolates a use-case decision, but can repeat a production assumption incorrectly. A real database takes time to provision and isolate state, but is needed when the question involves SQL, schema, driver, or transactions. A mock can check a meaningful interaction, but overly detailed expectations make tests brittle and force harmless refactors to change them.

Clean Code, Chapter 15, helps us keep tests readable, focused on one action, and less coupled to internal structure. The author accepts extra CPU or memory when it makes a test easier to read, but does not relax the requirement for clean code. FIRST stands for **Fast, Isolated, Repeatable, Self-Validating, Timely**; the chapter lists “designed” separately, outside this acronym. The fixture note explains what those qualities mean for speed, independence, repeatability, self-validating outcomes, and when tests are written. Single Act does not mean exactly one assertion: one action may need several checks; what should be avoided is combining several actions in one test. A fake lowers execution cost, while an integration test uses real resources when the question requires adapter evidence. The chapter’s named FitNesse operations make tests read closer to the domain; those composed assertions emerged through refactoring, rather than a prebuilt DSL. This is guidance about presentation and coupling; the chapter does not define fakes, stubs, or mocks. Go Test Comments warns that assertion libraries can create a second language, so this example keeps the condition explicit and its failure identifies the actual and expected results. Go documentation also recommends readable subtest names, while Code Review Comments recommends that interfaces usually belong to the package that uses them. These are practical guidelines, not language rules.

## 6. Check your understanding: what does a fake guarantee that the real database does not?

What a fake gives us that is hard to keep stable with a real database is control: we can choose the starting state, force a particular failure branch, and repeat the case quickly. But a fake does not guarantee storage semantics stronger than the real database; it demonstrates only the rules encoded in that fake implementation.

A fake does not prove the SQL is valid, a migration created the constraint, the driver reads `RowsAffected` correctly, or the engine preserves an invariant under contention. An integration test supplies narrower evidence tied to a real database: in the tested configuration, reserving three from five leaves two, and an oversized reservation leaves the state unchanged. That evidence is limited to the engine, schema, driver, and cases that ran.

## Sources and scope

- *Clean Code*, 2nd ed., Ch. 15, PDF pp. 340–349: readable test language, Arrange–Act–Assert, composed test operations/results, dual standard, Single Act, FIRST, and coupling/maintenance. These pages do not present a fake/stub/mock taxonomy; this article uses them for test presentation and coupling.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): interfaces are generally defined by the consumer and implementations should usually return concrete types; design guidance, not a compiler requirement.
- [Go Test Comments](https://go.dev/wiki/TestComments): recommends readable subtest names and failures, and warns that assertion libraries can hide test conditions.
- [Package testing, Go 1.27.4](https://pkg.go.dev/testing@go1.27.4): the example uses the `T.Run` and `T.Fatalf` APIs; this is API documentation, not evidence that the code was executed.
- [Package database/sql, Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4): `DB` is a pool handle, `PingContext` checks connectivity, and drivers may not support `RowsAffected`. The Go 1.27.4 API was checked on 2026-11-27.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): favors clarity, simplicity, and avoiding unnecessary abstraction. This is a style guide for Google-originated Go projects, not Go semantics.

The Go and SQL fragments are illustrative; imports, error declarations, wiring, schema, migrations, and driver are omitted. They have not been compiled or executed. The `ErrStockUnavailable` contract groups an unknown SKU with insufficient quantity; a system that must distinguish them should change the contract and test accordingly.


---
title: "Testing Behavior: Choosing the Right Layer and Evidence"
category: "Go"
tags: ["golang", "testing", "unit-tests", "test-driven-development", "quality"]
description: "Follow an order use case through stock reservation, payment, and failure handling to choose the right test layer, write meaningful assertions, and understand the limits of race detection, coverage, and benchmarks."
updated: 2026-11-27
translationKey: "go/testing-behavior-boundaries-and-top-down"
---

A customer orders two shirts. The warehouse has only one. The system must reject the order and must not charge the customer. If we replace an in-memory stock map with a database, that rule should still hold. A good test records the promise so a later change can reveal when the behavior breaks.

The hard part is not the number of tests. We need to place a test at the right boundary, choose an outcome that matters to the caller, and understand what that evidence can establish. This article follows one order use case through out-of-stock, declined-payment, and successful-payment paths, then expands to Go's testing tools.

You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). In the example, model structs hold data only. The stock and payment rules belong to the use case/service.

## 1. What promise should a test protect?

Start with something a user or another component can observe. For an order, we can promise that the result is never marked “paid” if stock could not be reserved; that a confirmed payment rejection releases the reservation; and that a confirmed payment approval returns a paid order.

These statements describe behavior. They do not depend on whether the use case calls a helper with a particular name, uses a map or a database, or contains a certain number of lines. If an internal refactor preserves the promise, the test should usually continue to pass. If someone removes the stock reservation step, the out-of-stock test should fail.

An assertion is useful when it distinguishes outcomes the business treats differently. Checking `payment.called == false` in the out-of-stock case matters: it shows that the system does not charge when it cannot reserve stock. Checking that every internal helper was called once, or comparing unrelated internal fields, often locks a test to its implementation. If removing the rule leaves the test green, the test does not protect that rule.

## 2. Put the test at the layer that owns the rule

Suppose an HTTP handler receives a request, converts it to input, and calls `PlaceOrderUseCase.Execute`. The rule “reserve stock before charging” belongs to the use case because that is where the two ports are coordinated and the business outcome is decided. We call the use case entry point, replace external ports with small fakes, and observe the result and interactions that matter.

That is a top-down choice: start at the highest layer that owns the behavior under test, without assuming we must run the whole website or start the entire system. Test a handler-owned behavior at the handler. Call a use case for a use-case rule. If we need to prove that real SQL and a database work together, add an integration test for the adapter or schema. A few end-to-end tests can help with critical workflows, but they are usually slower and harder to diagnose.

| Question to answer | Usually suitable layer | Evidence it provides |
| --- | --- | --- |
| Are the rule's calculations correct for boundary inputs? | Function or small service | Inputs, outputs, and errors for that rule. |
| How does the use case handle out-of-stock and payment failure? | Use-case entry point with port fakes | Business outcomes and interactions needed to keep the promise. |
| Which status, headers, and body does the handler return? | Handler with `httptest.NewRecorder` | The handler's HTTP contract; it does not exercise a real network or transport. |
| How does an HTTP client send a request and read a response? | Client with an `httptest` server | Request and response behavior through a local HTTP server. |
| Do SQL, transactions, or real configuration work? | Integration test with real dependencies | The adapter's interaction with a specific system. |
| Do several components coordinate into a user workflow? | A small set of end-to-end tests | Behavior across multiple boundaries, at higher run and diagnosis cost. |

The test pyramid is often used to remind us that small, fast, stable tests should make up most of a suite, with integration and end-to-end tests adding evidence that lower layers cannot provide. It is a way to think about cost and reliability, not a fixed quota for every project. A unit test cannot prove that a real database created the right index; an end-to-end test does not replace small boundary cases that are easy to diagnose.

## 3. Follow one order through the use case

This example focuses on one part of the workflow: the use case asks stock to reserve an item, then sends a payment request. The price has already been calculated and approved by an earlier step. To keep an undecided policy visible, this example does not save the order to a database; a real system must define what happens if payment succeeds but saving the order fails.

The payment contract distinguishes three outcomes. `approved` means the charge is confirmed; `declined` means the provider confirms that it did not charge; `unknown` means we do not know whether the request was processed, such as a timeout after the provider received it. Releasing stock while the outcome is unknown could let us sell the same item to someone else while the first payment is still collected.

The example assumes `Stock.Hold` returns an error only when it is certain no reservation was created. If the stock service can reserve an item and then lose its response, its contract needs an unknown outcome and its own reconciliation path; we cannot treat every error as “nothing was reserved.”

~~~go
package orders

import (
	"context"
	"errors"
	"fmt"
)

var (
	ErrInvalidQuantity       = errors.New("quantity must be positive")
	ErrOutOfStock            = errors.New("not enough stock")
	ErrPaymentDeclined       = errors.New("payment was declined")
	ErrPaymentOutcomeUnknown = errors.New("payment outcome is unknown")
)

type Stock interface {
	Hold(ctx context.Context, sku string, quantity int) (reservationID string, err error)
	Release(ctx context.Context, reservationID string) error
}

type PaymentOutcome uint8

const (
	PaymentUnknown PaymentOutcome = iota
	PaymentApproved
	PaymentDeclined
)

type PaymentResult struct {
	Outcome PaymentOutcome
}

type Payment interface {
	Charge(ctx context.Context, amountCents int64) (PaymentResult, error)
}

type PlaceOrderInput struct {
	SKU         string
	Quantity    int
	AmountCents int64
}

type OrderStatus string

const (
	OrderPaid                      OrderStatus = "paid"
	OrderPaymentPending            OrderStatus = "payment_pending"
	OrderReservationReleasePending OrderStatus = "reservation_release_pending"
)

// Order is plain data returned by the use case.
type Order struct {
	SKU           string
	Quantity      int
	AmountCents   int64
	ReservationID string
	Status        OrderStatus
}

type PlaceOrderUseCase struct {
	stock   Stock
	payment Payment
}

func NewPlaceOrderUseCase(stock Stock, payment Payment) PlaceOrderUseCase {
	return PlaceOrderUseCase{stock: stock, payment: payment}
}

func (u PlaceOrderUseCase) Execute(ctx context.Context, input PlaceOrderInput) (Order, error) {
	if input.Quantity <= 0 {
		return Order{}, ErrInvalidQuantity
	}

	reservationID, err := u.stock.Hold(ctx, input.SKU, input.Quantity)
	if err != nil {
		return Order{}, fmt.Errorf("hold stock: %w", err)
	}

	result, err := u.payment.Charge(ctx, input.AmountCents)
	switch result.Outcome {
	case PaymentApproved:
		if err != nil {
			return Order{
				SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
				ReservationID: reservationID, Status: OrderPaymentPending,
			}, fmt.Errorf("payment outcome unknown: %w", errors.Join(ErrPaymentOutcomeUnknown, err))
		}
		return Order{
			SKU: input.SKU, Quantity: input.Quantity,
			AmountCents: input.AmountCents, ReservationID: reservationID, Status: OrderPaid,
		}, nil

	case PaymentDeclined:
		cause := ErrPaymentDeclined
		if err != nil {
			cause = errors.Join(cause, err)
		}
		if releaseErr := u.stock.Release(ctx, reservationID); releaseErr != nil {
			return Order{
				SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
				ReservationID: reservationID, Status: OrderReservationReleasePending,
			}, errors.Join(cause, fmt.Errorf("release stock reservation: %w", releaseErr))
		}
		return Order{}, cause

	case PaymentUnknown:
		return Order{
			SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
			ReservationID: reservationID, Status: OrderPaymentPending,
		}, fmt.Errorf("payment outcome unknown: %w", errors.Join(ErrPaymentOutcomeUnknown, err))

	default:
		return Order{
			SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
			ReservationID: reservationID, Status: OrderPaymentPending,
		}, fmt.Errorf("unsupported payment outcome %d: %w", result.Outcome, ErrPaymentOutcomeUnknown)
	}
}
~~~

`Order` does not decide whether payment or stock should be handled. It only carries data. The rule lives in `PlaceOrderUseCase.Execute`, at the service/use-case boundary: validate the quantity, reserve stock, and only then call the payment port. Only a `PaymentApproved` outcome with no error produces `OrderPaid`.

We can test this public entry point from an external test package through its constructor and `Execute`. A fake records only what matters: the error from stock, whether payment was called, and which reservation must be released. We do not need to mock every internal helper. The import path below is illustrative; replace it with the module path from the project's `go.mod`.

The example uses `errors.Join`, which has been available since Go 1.20. If the project needs an older toolchain, replace the error aggregation and check compatibility with the target version. See the [Go 1.20 Release Notes](https://go.dev/doc/go1.20).

~~~go
package orders_test

import (
	"context"
	"errors"
	"testing"

	"example.com/shop/orders"
)

type stockFake struct {
	reservationID string
	holdErr       error
	holdCalled    bool
	heldSKU       string
	heldQuantity  int
	releasedID    string
	releaseErr    error
}

func (s *stockFake) Hold(_ context.Context, sku string, quantity int) (string, error) {
	s.holdCalled = true
	s.heldSKU = sku
	s.heldQuantity = quantity
	return s.reservationID, s.holdErr
}

func (s *stockFake) Release(_ context.Context, reservationID string) error {
	s.releasedID = reservationID
	return s.releaseErr
}

type paymentFake struct {
	result orders.PaymentResult
	err    error
	called bool
	amount int64
}

func (p *paymentFake) Charge(_ context.Context, amount int64) (orders.PaymentResult, error) {
	p.called = true
	p.amount = amount
	return p.result, p.err
}

func TestPlaceOrderRejectsInvalidQuantity(t *testing.T) {
	cases := []struct {
		name     string
		quantity int
	}{
		{name: "zero", quantity: 0},
		{name: "negative", quantity: -1},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stock := &stockFake{reservationID: "hold-16"}
			payment := &paymentFake{}
			useCase := orders.NewPlaceOrderUseCase(stock, payment)

			_, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
				SKU: "shirt-blue", Quantity: tc.quantity, AmountCents: 2500,
			})

			if !errors.Is(err, orders.ErrInvalidQuantity) {
				t.Fatalf("Execute() error = %v, want ErrInvalidQuantity", err)
			}
			if stock.holdCalled || payment.called {
				t.Fatal("invalid quantity reached an external dependency")
			}
		})
	}
}

func TestOutOfStockDoesNotCharge(t *testing.T) {
	stock := &stockFake{holdErr: orders.ErrOutOfStock}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentApproved}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 2, AmountCents: 5000,
	})

	if !errors.Is(err, orders.ErrOutOfStock) {
		t.Fatalf("Execute() error = %v, want ErrOutOfStock", err)
	}
	if !stock.holdCalled || stock.heldSKU != "shirt-blue" || stock.heldQuantity != 2 {
		t.Fatalf("stock hold = (%q, %d), want (shirt-blue, 2)", stock.heldSKU, stock.heldQuantity)
	}
	if payment.called {
		t.Fatal("payment was charged before stock was held")
	}
	if got.Status == orders.OrderPaid {
		t.Fatalf("out-of-stock order has paid status: %+v", got)
	}
}

func TestDeclinedPaymentReleasesHeldStock(t *testing.T) {
	stock := &stockFake{reservationID: "hold-17"}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentDeclined}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentDeclined) {
		t.Fatalf("Execute() error = %v, want ErrPaymentDeclined", err)
	}
	if stock.releasedID != "hold-17" {
		t.Fatalf("released reservation = %q, want hold-17", stock.releasedID)
	}
	if got.Status == orders.OrderPaid {
		t.Fatalf("declined order has paid status: %+v", got)
	}
	if !payment.called || payment.amount != 2500 {
		t.Fatalf("payment call = (%v, %d), want (called, 2500)", payment.called, payment.amount)
	}
}

func TestDeclinedPaymentKeepsReservationWhenReleaseFails(t *testing.T) {
	releaseErr := errors.New("stock service unavailable")
	stock := &stockFake{reservationID: "hold-20", releaseErr: releaseErr}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentDeclined}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentDeclined) || !errors.Is(err, releaseErr) {
		t.Fatalf("Execute() error = %v, want payment decline and release failure", err)
	}
	if got.Status != orders.OrderReservationReleasePending || got.ReservationID != "hold-20" {
		t.Fatalf("Execute() = %+v, want pending release for hold-20", got)
	}
	if stock.releasedID != "hold-20" || !payment.called {
		t.Fatal("use case did not charge and then attempt to release the reservation")
	}
}

func TestUnknownPaymentOutcomeKeepsReservationForReconciliation(t *testing.T) {
	stock := &stockFake{reservationID: "hold-18"}
	payment := &paymentFake{
		result: orders.PaymentResult{Outcome: orders.PaymentUnknown},
		err:    errors.New("gateway timed out"),
	}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentOutcomeUnknown) {
		t.Fatalf("Execute() error = %v, want ErrPaymentOutcomeUnknown", err)
	}
	if !payment.called || payment.amount != 2500 {
		t.Fatalf("payment call = (%v, %d), want (called, 2500)", payment.called, payment.amount)
	}
	if stock.releasedID != "" {
		t.Fatalf("released reservation %q while payment outcome is unknown", stock.releasedID)
	}
	if got.Status != orders.OrderPaymentPending || got.ReservationID != "hold-18" {
		t.Fatalf("Execute() = %+v, want pending order for hold-18", got)
	}
}

func TestApprovedPaymentReturnsPaidOrder(t *testing.T) {
	stock := &stockFake{reservationID: "hold-19"}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentApproved}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if err != nil {
		t.Fatalf("Execute() error = %v, want nil", err)
	}
	if got.Status != orders.OrderPaid || got.SKU != "shirt-blue" || got.Quantity != 1 {
		t.Fatalf("Execute() = %+v, want paid order for one shirt-blue", got)
	}
	if !stock.holdCalled || !payment.called {
		t.Fatal("approved order was returned without reserving stock and charging payment")
	}
	if stock.heldSKU != "shirt-blue" || stock.heldQuantity != 1 || payment.amount != 2500 {
		t.Fatalf("dependency inputs = stock(%q, %d), payment(%d); want stock(shirt-blue, 1), payment(2500)", stock.heldSKU, stock.heldQuantity, payment.amount)
	}
}
~~~

The tests check six related scenarios. An invalid quantity must be rejected before touching a dependency. Out-of-stock must return `ErrOutOfStock` without calling payment. A confirmed decline makes the use case release the right reservation; if release fails, the result must retain the reservation ID and both error causes so the caller can continue cleanup. A timeout that leaves the result unknown must return a pending status and reservation ID for reconciliation instead of being mistaken for a failed transaction. When payment is confirmed, the order is returned as `paid` only after stock was reserved and the payment port was called. These assertions connect directly to business consequences.

If the logic ignores the stock-reservation result and still proceeds to payment, `TestOutOfStockDoesNotCharge` should fail. The fake stock port is configured to return `ErrOutOfStock`; the test expects the use case to propagate that error and never call the payment port. If the test still passes, its assertion or execution path has not reached the rule it claims to protect.

The example still has limits. When the payment outcome is unknown, the use case returns a `payment_pending` order with its reservation ID and an error; when payment is declined but release fails, it returns `reservation_release_pending` with the reservation ID and both the payment and release errors. The caller must persist these pending states so it can reconcile or retry cleanup. If the caller discards every result whenever it sees an error, the reservation ID is lost and this example is not safe to use as-is. It also does not handle idempotency when a client retries or cancellation while stock is being released. Persistence, compensation timeouts, and transaction policy must be defined alongside the real architecture.

## 4. TDD creates a feedback loop; it does not design the architecture for you

In **Test-Driven Development (TDD)**, we write a failing example for missing behavior, add the smallest amount of production code that makes it pass, then improve the design while there is evidence. The rhythm is often remembered as **red → green → refactor**:

1. **Red:** write a test for the desired outcome and confirm it fails for the right reason. A test that does not run, or fails because of bad configuration, is not evidence about the rule.
2. **Green:** write enough production code to pass the test. If it remains red, find the cause; do not add unrelated features.
3. **Refactor:** improve structure while the test remains green. If the business meaning changes, add a new example before changing the behavior.

*Clean Code* states TDD as three stricter laws, explained in the comparison below. Their aim is a very short feedback loop, measured in seconds; this is a discipline for focusing on one small change, not proof that code is correct in every situation.
Siddiqui’s Preface summarizes the practice with two related guardrails: write production code only to make a failing test pass, and refactor if and only if the tests are green. He also distinguishes tests written after production code—which are better than no tests—from test-first work, which acts as a forcing function against arbitrary complexity. Both formulations are feedback disciplines; neither guarantees the simplest code or correctness beyond the behaviors exercised.

The “Testing Disciplines” chapter in *Clean Code* distinguishes three work rhythms. They differ in the order of test and production code, and in what happens to a small step:

| Discipline | Order and cycle length | What closes a cycle | Trade-off |
| --- | --- | --- | --- |
| **TDD** | Test first; a very short feedback loop, which the author imagines in seconds. | Write a test for missing behavior; at first it may not compile. Add the minimum code to run it and get an assertion failure, then make it pass and refactor. | Makes us clarify behavior before expanding the implementation, but the three laws can be hard to follow at first without suitable skill and preparation. |
| **TCR** (*Test && Commit \|\| Revert*) | Does not require a test-first order; every file save triggers tests. | If the suite passes, a script commits the change; if it fails, the script reverts the saved change. | Enforces very small steps. Martin finds TCR stressful, while others may prefer it to TDD. |
| **Small Bundles** | Code may come first, tests may come first, or they may be interleaved; a bundle takes longer, which the author contrasts with TDD/TCR's seconds. | Finish a small bundle with passing tests and enough coverage for its relevant branches and conditions. | Allows a more flexible order; calling a growing bundle “small” or writing tests that do not check meaningful behavior does not preserve quality. |

Martin attributes TCR to Kent Beck in 2018; Small Bundles came from a suggestion John Ousterhout shared with him while he was writing this edition. Martin does not treat bundles as watered-down TDD/TCR: he argues that a small bundle with tests for its branches can be just as useful as the stricter rhythms. That is the author's assessment. He recognizes that these rhythms can feel tedious, slow, and disruptive to concentration; he compares them with a pilot's checklist and procedures that must be memorized when there is no time to consult a checklist. The point of that example is to choose a discipline deliberately, not to follow it mechanically. Preserve checks that fit the risk without trading away evidence for convenience.

The chapter's three TDD laws explain why the loop is small: write no production code until a test fails; write only enough test for it to fail or fail to compile; then write only enough production code to resolve the current failure. Once the test is green, write another test for the next behavior. Martin says this is not a one-line trick; newcomers may find it difficult and become frustrated if they follow the laws before developing the necessary skills. In the Go example, the first test might not compile because the API does not exist yet; after adding the minimum structure to compile, its assertion identifies the missing behavior. A configuration error or a test that never ran is still not a useful red.

TCR automatically keeps a green state and discards a red one. This is a specific mechanism, not just a reminder to “test often.” Because a script may remove work when tests fail, a team needs to understand the revert scope, preserve valuable work, and choose whether the rhythm fits its workflow. Small Bundles relax the order, but “small” still means readers can inspect the change and the tests genuinely cover the branches being added.

Tests also influence design. If a use case is hard to call without starting a database, network, and server, we may have mixed responsibilities or created dependencies that are difficult to replace. Keeping an HTTP handler thin and separating business logic is the **Humble Object** idea: make the hard-to-test boundary small, and place important policy in code we can call directly. This does not mean we need an interface for every function. Add a boundary when it replaces a real dependency or clarifies a contract.

Konstantin Läufer’s foreword to *Learning Test-Driven Development* connects testability with process and architecture: making behavior reliably testable often requires making responsibilities and boundaries clearer. He calls testability a particularly important quality attribute. This is the foreword author’s perspective, not a universal ranking or a guarantee that adding automated tests will produce a sound architecture.

This chapter also uses a timer to show why time should be controlled through a replaceable boundary; section 7 follows that example with a repeatable Go test.

Test code is maintained code. If setup is repetitive and unclear, assertions do not express expectations, or helpers hide the behavior, the suite becomes slow to read and trust. A green test is useful only when readers understand what it checks. TDD can encourage smaller units and lower coupling, but it does not guarantee a good architecture; tests can depend too much on internals, miss a branch, or repeat the same mistaken assumption.

When tests run quickly and state their intent clearly, they give earlier feedback, make code changes easier to approach with confidence, and give readers executable documentation for how selected cases should behave. These benefits have limits: tests do not make a risky change absolutely safe, and they mislead if assertions are weak or have drifted from the requirement.

Martin says a suite he trusts can support important decisions, such as deploying a system or moving a build from DEV to QA. This is his account of the confidence his team placed in its suite; it should not be reduced to “green tests mean ship.” Such a decision has a basis only when the suite checks important behavior and the team has reason to trust its evidence.

In the Reprise, Martin groups four benefits he expects: less debugging, executable low-level documentation, a trustworthy suite that can support deployment decisions, and a less-coupled design. He says these benefits are not the ultimate reason to follow a discipline; they connect to keeping code clean so people are not afraid to change it and let it continue to decay. This is the author’s argument, not a guarantee that every suite will produce all four outcomes.

Martin presents these disciplines as tactical work after thinking strategically about design. He calls this earlier thinking **hammock-driven development**: spend time considering direction, then bring assumptions back to code regularly. Months of planning without bringing ideas back to code is dangerous, but so is coding without a design direction. Tests view a system from the user's perspective and can help us examine local design. In his own assessment, however, TDD helps him check lower-level design more than overall architecture; code can still be built with TDD and produce a poor design. Tests therefore help us check a decision we have described, but they do not choose service boundaries or the shape of the whole system for us.

Short feedback cycles also explain some benefits Martin expects. If the latest green state was only a few minutes ago, a change that caused failure is often within a smaller range to investigate; returning to the green state and trying again may be easier than searching through a long sequence of changes. He says TDD reduced his debugging time significantly, but this is the author's experience and argument, not a guarantee that every defect disappears or that a debugger is never needed.

Small tests can also serve as usable examples for readers: one group can show how to create an object in supported cases; another can show how to call an API. Each test should stand alone enough for readers to understand its setup and what it verifies. Martin describes tests as executable low-level documentation because they run and stay connected to the implementation. They do not replace high-level documentation about goals, architecture, or why the system behaves that way; a green test suite can also remain consistent with a misunderstood requirement.

The chapter warns about what happens when tests are written only after a module has taken shape. If a module is tightly coupled to the OS, database, or network, a developer may skip difficult tests, leave holes, and still treat a green suite as sufficient evidence. Writing tests alongside code pressures us to create a callable boundary and control dependencies; that separation makes a module easier to test. Confidence matters only when tests reach the right behavior, cover needed branches, and do not avoid difficult cases. High coverage by itself does not prove that assertions are correct. In the timer example, the author also cleans the tests after they pass and keeps them with the production code in the same source package; section 10 explains the corresponding Go choice between same-package and external-package tests.

At the end of page 335, Martin returns to the image from Chapter 1: code can degrade until programmers fear changing it because they might make it worse. On page 336, he shows a sequence of small edits: rename a variable and run the tests; split a function and run them; move a function to another class and see a failure, revert, then move it correctly and get a green result. This illustrates how a fast suite can help narrow down the change that caused a failure. It creates confidence only when the tests are trustworthy and cover the relevant behavior; tests do not make every refactor “risk free.” See also [the refactoring and behavior-safety note](/en/notes/go/refactoring-behavior-and-change-safety/) for the difference between structural and behavior changes.

Martin also describes parts of a system that are difficult to test automatically: interactions beyond the machine's hardware boundary, the final image on a screen, mouse movement, data over a socket, a hard-to-replace framework API, and subjective results such as a font or report layout. He does not say that these parts can never be tested; building a reliable test is often costly or impractical. He also asks how to test AI-generated results as an open question and admits that the list of difficult cases may be incomplete. When an outcome cannot be judged automatically, human review remains necessary. Tests can check objective properties we have specified, but cannot decide by themselves what “looks right.” For AI output, see also [the AI specification and code-verification note](/en/notes/go/ai-assisted-coding-and-verification/) on independent oracles and expected examples.

One way to limit the impact is to keep hard-to-test code thin, move as much logic as possible away from hardware or framework boundaries, and put an isolation layer between adapters and business code. Martin calls this the **Humble Object Pattern**. In a Go application, an HTTP handler, database driver, or framework connector can translate input and output at the edge; business rules can live in a service/use case that is callable directly. We do not need to turn every dependency into an interface: add a seam for a boundary that is genuinely hard to control or needs replacement. Framework choice can also affect how much code is forced into a difficult-to-test area.

Martin recounts a Java Swing application that had about 70% coverage because code touching Swing was difficult to test, and says he could refactor the component separated from Swing more easily than the rest. This is experience with one framework, not a coverage target for Go or a modern application. Coverage reports which code ran during tests; it does not say whether assertions are correct or users find the interface attractive.

A large suite also becomes a product that needs maintenance. Martin imagines that teams following these disciplines might write dozens of tests each day, hundreds each month, and thousands each year; the tests could rival production-code volume and create a management burden. This is a scale illustration, not a target. He describes a team that let tests be “quick and dirty,” with unclear variable names, long functions, and tangled structure. As production code changed, the dirty tests became harder to change and took more work to extend; eventually the team discarded the suite, lost regression feedback, saw defects rise, and became afraid of refactoring again. Martin concludes that dirty tests can be equivalent to, or worse than, no tests because maintenance cost may cause the entire suite to be abandoned. This is an argument from his coaching experience, not a measured result for every project. The practical lesson is that test code needs the same thought, naming, and cleanup as production code.

In “Tests Enable the -ilities,” Martin argues that clean, fast tests help code remain flexible, maintainable, and reusable because the team becomes less afraid of change. He describes fear falling as coverage rises, but this should be read as the author's view, not a linear measured relationship. A high-coverage suite that checks the wrong requirement can still pass. Prioritize behavior and branches with real consequences, keep assertions understandable, and isolate hard-to-test areas from the rest; then tests can support improving the design over time.

The *Clean Code* APP19 debate (PDF pp.636–640) asks whether TDD encourages design or pushes developers into an overly tactical cadence. Ousterhout agrees unit tests matter but doubts TDD uniquely reduces debugging or coupling; Martin replies that short cycles help locate faults and that testability can expose boundaries. They disagree about tests as documentation and whether mocks force unnecessary abstractions, but share the view that a trustworthy unit-test suite makes refactoring less frightening. Ousterhout worries that TDD gives too little guidance on when and what to refactor; Martin argues that strategic design thought can be independent of the test/code cadence. This is a practitioner debate, not a controlled comparison. In Go, choose a cadence based on uncertainty, reviewability, and design complexity; tests protect stated behavior but do not choose architecture. [The note on TDD through small changes](/en/notes/go/tdd-small-cycles-and-service-design/) records the full arguments.

## 5. Distinguish behavior tests from acceptance tests

The use-case tests in the example are usually close to unit tests: they run the use-case code while stock and payment are fakes. **Acceptance tests** answer a requirement-level question: what outcome must a user or business stakeholder see before the feature is considered complete? Martin describes this as a discipline programmers cannot control well without business participation. He also observes that many businesses had not yet been willing to engage properly at the time of writing; this is his publication-era observation, not a rule about every organization. He opens with a QA “blessing” a deployment: when QA decides by running its suite, those tests are the requirements that take effect in practice, whatever the written requirements document says. In his strict form, BA and QA write feature-by-feature scenarios before implementation: BA focuses on the happy path, while QA explores the many ways the system can fail. QA does not repeatedly run the suite; Martin’s argument is that programmers automate repetitive work, so programmers who must rerun it will likely automate it. They must then show the authors that the automation checks what they specified. The test language therefore needs to be understandable—and ideally writable—by BA and QA. If they are not used to writing detailed specifications, programmers can co-author them; the first goal is for stakeholders to read and approve the tests, then become comfortable writing them. Organizations may use different role names and arrangements; the key is shared responsibility for a checkable criterion.

**Given–When–Then** tells a story: *Given* there are not enough shirts, *When* a customer orders two, *Then* the order is not paid. In code, that often maps to **Arrange–Act–Assert**: prepare state, call the action, compare the result with expectations. The chapter treats tools such as FitNesse, JBehave, SpecFlow, and Cucumber as secondary; what matters is specifying **input, action, and expected output** clearly. The FitNesse table on page 352 uses “widget should render” as the action, wiki text as input, and HTML as output. Its rows show plain text staying unchanged; italic/bold markup becoming `<i>`/`<b>` tags; center alignment becoming `<center>`; `!1` through `!6` becoming heading tags; URLs and file paths becoming links; and a missing wiki word becoming a link to create that page. The same scenario can use Given–When–Then prose or a simple spreadsheet/editor table if the expected result is clear enough to automate. AAA and Given–When–Then name the same three-part reasoning structure; Go tests do not need three comments when their names and code already make it clear.

Acceptance tests are written alongside or just before a feature; in the author's sprint example, BA/QA write them in the first few days and aim for all to pass by sprint end. Once an acceptance test passes, it stays in the suite. The suite becomes the definition of done: a feature is incomplete until its acceptance tests pass, and the full suite is the maintained requirements document for the system. BA/QA carry substantial responsibility: their tests must fully specify each feature and certify it as complete and working. If they are not yet used to detailed specifications, programmers can write them with BA/QA guidance until stakeholders can read, approve, and ultimately author them.

Martin's “continuous build” describes a publication-era process that runs whenever a programmer checks code into source control; a footnote sets the target at within a few minutes. It builds from source, runs automated unit and acceptance suites, and visibly posts the result—often by email—so the team can monitor the state. If a previously passing acceptance test breaks, the team should investigate and repair it before making other changes; allowing failures to accumulate makes it harder to identify which change broke a feature. This is the process the book describes, not a mandatory definition for every current CI system. Acceptance tests often cross wider boundaries than unit tests and may cost more. If the suite misses scenarios, falls behind requirements, or is no longer understood, a green CI line is not trustworthy; “done” criteria must be maintained with the product.

In the conclusion, Martin calls acceptance testing one of software development's weak areas in the first half of the twenty-first century and asks businesses and developers to collaborate on a language and process for BA/QA to specify requirements formally and programmers to check them quickly. He argues that AI makes this need more important; that is the author's view in the book's publication context, while the specific workflow should fit the organization.

## 6. Organize Go tests to be readable and intentional

When many inputs share the same action and assertion structure, **table-driven tests** with `t.Run` can group the repeated parts. Each row has a name, input, and expectation; subtest names let us select one case with `go test -run`. This works well for variations such as a quantity of zero, a negative quantity, or a positive quantity.

`TestPlaceOrderRejectsInvalidQuantity` above is table-driven because zero and negative quantities share the same setup, action, and business assertion. Each named subtest calls the real use case and verifies that invalid input is rejected before either external dependency is touched.

Mistake #85 in *100 Go Mistakes* shows why this style reduces repetition. The `removeNewLineSuffixes` function needs to handle five inputs: an empty string, a string ending in `\n`, one ending in `\r\n`, one ending in several `\n` characters, and one with no newline. Five separate test functions would repeat the same call, expected value, comparison, and failure reporting; a table changes only each case’s data while writing the behavior and assertion once. `t.Run` gives each row its own name, so the runner reports the failing case and can select one with `go test -run 'TestRemoveNewLineSuffix/ending_with_CRLF' -v`. Name a case after the condition it checks; if its setup or behavioral question is substantially different, a separate test is often easier to read.

Not every test should be forced into a table. If each case has different setup, action, and consequence, separate test functions often tell the story better. Use a slice when order should stay stable; map iteration can vary and may expose order dependence, but is not a good fit when readers need a predictable sequence.

A subtest closure can capture a loop variable. For modules with a `go 1.22` line or later, a variable declared in the `for` statement has a new instance on each iteration; older module versions may need `tc := tc` before the closure if iterations share a variable. Check the `go` line in `go.mod`, because the module's language version determines these semantics. When a subtest calls `t.Parallel`, it pauses there and resumes only after the parent test function returns. Understand captured variables and shared state before enabling parallel execution. The [Go 1.22 Release Notes](https://go.dev/doc/go1.22) describe this change.

The testing pyramid in the book suggests one way to balance a suite: unit tests are usually cheaper, faster, and more stable; integration and end-to-end tests cross more components, so they tend to be slower, more complex, and more environment-dependent. Treat this as a guide for arranging feedback, not a rule that every project needs a fixed test ratio. The useful question is which tests are close enough to run frequently and which need a real environment to check contracts between components.

Go offers three ways to select test groups, but they operate at different scopes:

- **Build tags select whole files.** Put `//go:build integration` near the top of a test file, before `package` and separated from the rest by a blank line. `go test -tags=integration` selects files whose build constraints match, but files without a tag remain selected. An `integration` tag therefore does not mean “run only integration tests”; if the groups must be mutually exclusive, unit-test files can use `//go:build !integration`. When the tag is not enabled, an integration test file is omitted from that build, so its tests do not appear as skipped tests.
- **Environment variables select individual tests at runtime.** A test can check `os.Getenv("INTEGRATION")` and call `t.Skip("requires integration environment")` when the condition is absent. The test is still compiled and the runner reports that it was skipped. In return, CI must set the variable in the job meant to run that group; otherwise the tests may always be skipped.
- **Short mode selects by test duration.** A test checks `testing.Short()` and skips its long-running part when the command uses `go test -short`. Unlike a file-level build tag, this keeps the test in the same file and decides to skip inside the test function.

These approaches can be combined: tags or environment variables select groups that need particular environments; short mode shortens the local feedback loop. Document which command runs each group in CI so a green result cannot hide a test that was never executed. See the [build constraints](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Build_constraints), [`testing` package](https://pkg.go.dev/testing@go1.27.4#Short), and [`go test` flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags).

Other execution modes can also reveal hidden dependencies:

- `t.Parallel()` pauses the current test; it resumes alongside other parallel tests only after its parent returns and sequential tests have completed. It can reduce suite time, but it does not reset package globals or isolate shared files, databases, and ports. The note on [fixtures and state ownership](/en/notes/go/testing-fixtures-isolation-and-order/) explains this boundary and the `-parallel` flag.
- `go test -shuffle=on -v ./...` randomizes test and benchmark order and prints a seed for investigating one run. When a failure appears, rerun the same package set with the printed seed, such as `go test -shuffle=1636399552801504000 -v ./...`; replace the example with the actual output value. A seed reproduces the observed order; it does not prove that every other order is safe. Shuffling can expose shared dependencies, but it does not reset fixtures or repair leaked state.

Categories help us select fast or slow, unit or integration tests, but they do not make a test trustworthy by themselves. `t.Parallel`, `-shuffle`, build tags, and short mode help only when the suite defines which group must run, when it runs, and which command CI actually invokes.

A test function that is present but never called by the runner is not evidence. In Chapter 6, the author builds a small JavaScript runner and discovers that the program stays silent even when an assertion has been deliberately broken: the test methods were never invoked. Go has test discovery built in: `go test` finds `TestXxx(*testing.T)` functions in `_test.go` files; `go test -run '^TestName$' -v` can run one test and show each test name. On success, default output usually shows only an `ok` summary for the package; silence at the individual-test level does not mean those tests were skipped.

### A test counts only when the runner actually calls it

Chapter 6 begins by noting that the JavaScript tests sit together in a large file without much structure, making the data used by each test hard to see. Table 6-1 lists five goals: remove one multiplication test considered redundant (the reasoning is in the TDD note), organize tests as named methods that express intent, run future tests automatically, keep successful output brief while retaining useful failure detail, and continue running tests after an assertion fails. Organizing them as a class with methods belongs to the JavaScript example; Go uses `TestXxx(*testing.T)` functions.

Page 112 raises a concrete problem: if the suite prints nothing, the author cannot tell whether every test passed or some broken tests were never called. In Go, `go test` discovers test functions in `_test.go` files; its default output summarizes a successful package, while `go test -v` shows each test name. Read the run result and choose the output level that helps diagnose it; silence at the individual-test level alone does not show that a test was skipped.

### Verify the feedback path, then let the runner do the repetition

Table 6-2 on page 113 adapts Red–Green–Refactor for a suite that is silent when green: run the full suite to establish a passing baseline; refactor in small steps and rerun; if no failure appears, deliberately break one assertion to check that it is invoked and reported; restore it and run until green. This is a temporary check of the feedback path, not proof that every behavior is covered or a reason to leave a failing test.

Page 114 shows why organizing tests is not enough. The author deliberately changes the expected multiplication value from 20 to 2,000 but still sees no error because the methods in `MoneyTest` are never called. Adding and invoking `runAllTests` makes the assertion failure visible. The chapter splits automatic execution into two problems: discover method names following a `test` prefix convention, then invoke each method. The first version lists names manually; page 116 replaces that list with properties defined on the `MoneyTest` prototype, filters functions whose names start with `test`, and uses reflection to call them. Prototype and reflection behavior is JavaScript-specific, not a Go implementation pattern.

On page 117, the runner prints each test name before invoking it so a passing run still shows progress. Page 118 wraps each invocation in `try/catch`: it prints assertion errors so later tests can run, but rethrows other error types instead of hiding programming faults such as `TypeError` or `ReferenceError`. Go’s `go test` already discovers `TestXxx(*testing.T)` functions. Default output summarizes the package; `-v` lists test names. `t.Error` records a failure and continues within the current test, `t.Fatal` stops that test, and `-failfast` prevents new tests from starting after the first failure. We do not need to build a reflection runner or catch panics to get these behaviors.

Page 119 summarizes the goals and records a local commit in the book repository. It is a checkpoint in the source example, not an operation on this notes repository. Page 120 closes the chapter; p121 opens Chapter 7.

## 7. Make time and asynchronous work less flaky

A **flaky** test can pass or fail without a code change. A manual stopwatch check gives one result under the machine load at that moment; it is difficult to repeat precisely enough to serve as reliable evidence. Likewise, if a background goroutine updates a result, `time.Sleep(10 * time.Millisecond)` only guesses that it has finished. A busy machine or different scheduler can make the test read the state too early. When possible, synchronize with a channel, WaitGroup, or actual completion condition; if a timeout is needed, use it to prevent an infinite hang, not as a substitute for the event that means success.

In Martin's example, a scheduled command must run after a specified number of milliseconds. At first, he typed keys to schedule each character, waited five seconds, and listened to or watched the melody replay; this was a manual driver that he discarded after the demonstration. Instead of continuing to wait five seconds, he replaces the OS timing calls with a test double. The test sets a flag when the command runs, advances a fake clock to just before the deadline and then to the deadline, and checks that the flag changes only at the scheduled time. This makes time a controllable input: the test does not depend on machine load or an estimated sleep.

In Go, a small clock/timer interface can be passed to the service or scheduler that needs it, with a fake implementation used in tests. If work must finish within five seconds, a test can check that after four seconds the flag is still `false`, then after one more second it becomes `true`. This models deadline logic; it does not measure the OS timer's real speed. Do not abstract every call to `time.Now`; use this boundary when time is part of behavior that must be tested or controlled.

If the only practical observation is an eventual state, retries with an interval and a clear deadline can be reasonable. But if a completion channel models the event naturally, use it: it wakes the test at the right moment and checks the right event. When testing goroutines, also make sure the goroutine can exit when the test ends; otherwise it may leave background work that interferes with later cases.

Code that calls `time.Now()` directly is hard to test at a precise boundary. Two common options are to pass a specific time/cutoff into a function when it is an input to the calculation, or inject a clock when an object needs to read time in several places. A global variable that replaces `time.Now` may look short, but makes tests share state and harder to run in parallel. Add a clock abstraction only when it clarifies behavior that needs control.

## 8. Use `httptest` and `iotest` at the right boundary

For an HTTP handler, `httptest.NewRequest` builds the request and `httptest.NewRecorder` records the response. We can check status, headers, and body by calling the handler directly. That test does not go through a network or HTTP transport; it answers a handler question. To test how a client sends a request and reads a response, create a server with `httptest` and call the real client at the server's URL. Close the server when done; its cleanup can be registered with `t.Cleanup`.

In Go 1.27, `httptest.NewTestServer` uses an in-memory network by default; `NewServer` creates the traditional loopback server. Choose based on the project's Go version and what you need to observe. Neither API tests a database or third-party service. Check the [`net/http/httptest` documentation](https://pkg.go.dev/net/http/httptest) before relying on version-specific details.

For code that reads or writes through `io.Reader` or `io.Writer`, `testing/iotest` provides small inputs with special behavior. `iotest.TestReader` checks content and how the reader handles different read sizes; `ErrReader`, `OneByteReader`, `HalfReader`, `TimeoutReader`, and `TruncateWriter` put errors or partial I/O at a controlled boundary. This lets a test ask “does our reader follow its contract when it returns only one byte or encounters an error?” without depending on a real file or network. The note on [Reader, Writer, and resource lifetimes](/en/notes/go/io-readers-writers-and-resource-lifetimes/) explains each wrapper and the `Read` contract in more detail. See [`testing/iotest`](https://pkg.go.dev/testing/iotest).

## 9. Race detection, benchmarks, and coverage answer different questions

`go test -race ./...` runs tests with the race detector. The tool instruments code to find data races that occur while the program runs. A report identifies conflicting accesses and includes file/line locations and stack traces for the involved goroutines; goroutine creation stacks help trace who started that work. This is a lead for investigating both sides of a conflict, not a report of every schedule that could occur.

The detector sees only paths that actually execute; if a test never makes two goroutines reach the faulty access, it may not report a race. Repeating a test or using a realistic workload can increase the chance of observing another schedule, but it does not guarantee that all schedules were tried. The book explains happens-before tracking with vector clocks: this model tracks ordering introduced by synchronization rather than comparing wall-clock timestamps. That detail helps explain how the detector distinguishes ordered from concurrent accesses; it does not turn a clean run into proof that the program is correct. It costs more time and memory and has limited platform support. The note on [race detection and concurrency](/en/notes/go/testing-time-concurrency-and-cancellation/) explains how to read the stacks, the schedule-coverage limit, the costs, and when to use the tool. See the official [Data Race Detector](https://go.dev/doc/articles/race_detector) documentation for its scope and report format.

A **benchmark** asks how much time or allocation code uses under a defined workload. It does not prove that the output is correct. The *100 Go Mistakes* examples use a `b.N` loop; Go increases the iteration count toward `-benchtime` (one second by default). With that style, `b.ResetTimer` after setup resets elapsed time and allocation counters, while `b.StopTimer`/`b.StartTimer` pause and resume the timer around preparation excluded from measurement. A stopped timer does not stop the loop. A result sink can keep the compiler from removing a computation whose result is otherwise unobserved. Current Go documentation recommends `b.Loop()` for new benchmarks, introduced in Go 1.24. In the exact form `for b.Loop() { ... }`, setup before and cleanup after the loop are outside the timed region; function calls, their arguments and results, and variables assigned in the loop body are kept alive so the compiler cannot optimize away the entire body. This does not guarantee that the workload represents production. Do not also control a `b.N` loop in the same benchmark. On older toolchains, keep using `b.N`. To compare before and after, `benchstat` summarizes repeated samples; its documentation recommends at least 10 runs for each version. “Statistically significant” does not mean the improvement is large. If a benchmark creates input once and reuses it, CPU caches may make us measure “data used just now” instead of a fresh-workload case. State which setup is timed, whether data is reused, and the measurement environment. The note on [benchmarking the work you mean to measure](/en/notes/go/benchmarking-and-measuring-real-work/) walks through a full example. See [`testing.B.Loop`](https://pkg.go.dev/testing#B.Loop), [`testing.B.ResetTimer`](https://pkg.go.dev/testing#B.ResetTimer), the [Go 1.24 Release Notes](https://go.dev/doc/go1.24), and [`benchstat`](https://pkg.go.dev/golang.org/x/perf/cmd/benchstat).

**Code coverage**, such as `go test -coverprofile=coverage.out ./...`, shows which code ran during the test suite; `go tool cover -html=coverage.out` helps inspect those regions. By default, each test instruments only the package being tested. If code in package `foo` is exercised only by a test in `bar`, we can broaden the scope with `go test -coverpkg=./... -coverprofile=coverage.out ./...`. `-coverpkg` chooses which packages are instrumented for the report; it does not make tests assert more behavior. Coverage does not tell us whether an assertion is correct: a test can execute a line without checking the important behavior. 100% coverage does not mean an application has no bugs. Treat coverage as a map of unanswered questions, not a quality score. See the [`go test` coverage flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags).

When a bug lives in a parser or input handler with many possible forms, modern Go **fuzz tests** can run a target with inputs generated from a seed corpus and save inputs that cause failures. Fuzzing adds examples we may not have thought of; it still needs a meaningful invariant or oracle and does not replace deliberate business tests. [Go Fuzzing](https://go.dev/doc/security/fuzz/) explains how seed corpora and targets work.

## 10. Keep fixtures small and evidence repeatable

Tests in the `orders` package can access unexported identifiers and check internal invariants. Tests in `orders_test` see only exported APIs, forcing examples to use the package from a caller's perspective. Both views are useful: use external-package tests for public behavior and same-package tests when an internal algorithm or invariant is difficult to verify from the outside. We do not need to turn every test into a black-box test to make it “correct.”

Test helpers should reduce repeated setup without hiding the main action. For a helper used only in tests, we can pass `*testing.T` so it can call `t.Fatal` when fixture creation fails; the current test then stops instead of continuing with invalid data. If the caller needs to choose how to handle the error, return an `error` as an ordinary Go function would. Call `t.Helper()` so failures point to the helper call in the test; a helper that calls `t.Fatal` must run in the goroutine executing the test, because `Fatal` stops that goroutine.

If a test creates a server, temporary file, or database, `t.Cleanup` ties teardown to the test’s lifetime. Its callbacks run after the test and its subtests complete; multiple callbacks run in reverse registration order, like `defer`. This is useful when a helper creates a resource and returns it to the test, because cleanup is not triggered early when the helper returns. Package-wide setup can live in `TestMain`, but only when a resource truly must be shared across tests. `TestMain` wraps one run of the package: set up, call `m.Run()` to run the suite, tear down, then pass the exit code to `os.Exit`. If we call `os.Exit` ourselves, teardown must happen first because `os.Exit` terminates the process without running deferred functions. In current Go, if `TestMain` returns, the wrapper generated by `go test` uses the result from `m.Run()` to exit; `TestMain` is a low-level primitive and is usually unnecessary for ordinary setup. When each case can own and clean its dependency, local setup is easier to isolate. See [`testing.T.Cleanup`](https://pkg.go.dev/testing@go1.27.4#T.Cleanup), [`testing.T.Helper`](https://pkg.go.dev/testing@go1.27.4#T.Helper), [`TestMain` convention](https://pkg.go.dev/testing@go1.27.4#hdr-Main), and [`os.Exit`](https://pkg.go.dev/os@go1.27.4#Exit).

Looking back at chapter 11, test flags help choose and shuffle cases; synchronization and fake clocks stabilize time-related tests; `httptest` and `iotest` make HTTP and I/O boundaries controllable; benchmarks measure cost; coverage maps executed code; and external-package tests, helpers, and cleanup make contracts easier to inspect and maintain. These tools produce evidence only when tests check meaningful behavior and the project’s real workflow runs them.

### From formal proof to runnable evidence

Chapter 30 begins with a demanding goal: proving a program correct. The author recalls Dijkstra’s approach: enumerate sequential steps and branch alternatives to reason about each path; use induction to reason about loops; then use abstraction to divide a program into chunks small enough to prove. The book’s remainder example moves through a Java program, a handwritten proof, and an old Fortran version. Together they show how even a small loop requires careful assumptions and reasoning. They illustrate a method of reasoning; they are not code to copy verbatim into a Go application.

Dijkstra did not argue that every practical program needed a formal proof for every loop. In the passage quoted by the book, he considered such a demand impossible for programs of useful size. He imagined a reusable theorem library like Euclid’s; the author argues that the scale and variety of modern software make a comprehensive library impractical as an everyday tool. This is the chapter’s account of the history and the author’s view, not a conclusion that formal verification is useless: it remains valuable in domains where the cost and assurance level justify it.

### Control structure makes reasoning traceable

From the ambition of proving a whole program, the chapter turns to something more broadly applicable: writing control flow that people can follow. The three basic constructs are **sequence** (one step after another), **selection** (`if`, `else`, `switch`), and **iteration** (`for`, `while`). The book cites the Böhm–Jacopini theorem for the claim that these constructs are sufficient to express general programs. Clear structure can therefore replace many arbitrary jumps with regions whose boundaries are easier to read.

The chapter’s Fortran example uses `GOTO` to calculate a remainder. The author’s concern is not merely old syntax: when control can jump into or out of a region, it becomes harder to identify where that region begins, which states can reach it, and which paths a loop argument must cover. A region with one entry and one exit helps isolate what must be considered, especially when reasoning about a loop by induction. This is a benefit for reading and reasoning; it should not be treated as an absolute rule that any `GOTO` makes a program untestable or that using `if` and `for` makes it correct. Good structure makes correctness questions easier to ask and examine, but does not answer them by itself.

### Functional decomposition and TDD

**Functional decomposition** starts with what a program must do, then repeatedly divides a large task into smaller parts that can be understood and examined on their own. The chapter places this practice in the shift toward structured programming and mentions work on functional analysis by Yourdon, Constantine, DeMarco, and Page-Jones. Small parts help when each still expresses a meaningful responsibility; arbitrary fragmentation merely moves complexity into more function names and confusing boundaries.

The author places the TDD loop, **red → green → refactor**, in the same line of reasoning: first write a small test for missing behavior, make it pass, then improve the structure while the test protects that behavior. Because each step requires a concrete behavior, TDD can encourage decomposition into small, testable parts; refactoring helps keep the program structured as those parts are connected. The author calls structured programs *provable* and goes further by arguing that a system composed of structured, TDD-developed parts can also be proved; he connects this to the claim that if a program cannot be reasoned about, it cannot be properly tested. This is the chapter’s argument and terminology, not a mathematical guarantee produced by TDD alone. TDD does not guarantee that functions are divided well, that tests include every important condition, or that the whole system has been formally proved.

### “Repeatable proof” is empirical evidence

After discussing the ambition of formal proof and the structures that support reasoning, the author returns to the chapter’s oath: **quick, sure, and repeatable**. He calls a test suite with these qualities *repeatable proof*. “Proof” is the author’s term for repeatable empirical evidence, not a mathematical proof for every input. The author disagrees with the view that tests can only prove a program wrong: in his account, tests resemble scientific experiments and can make a theory more credible within the scope observed. That analogy helps explain the role of tests, but it does not turn them into a complete proof or guarantee that a theory is correct beyond the conditions tested.

**Quick** means the suite gives feedback in minutes rather than hours, so programmers can run it frequently. The author’s footnote borrows a line from James T. Kirk in *Star Trek II: The Wrath of Khan* to underline this demand. **Sure** means the author wants a green result to provide enough confidence to ship; in practice, that confidence matters only when the suite has a sound oracle, covers important behavior, runs in a suitable environment, and is combined with the required release checks. A green suite does not guarantee safety for every input, concurrent schedule, or external dependency. **Repeatable** means another person can run the same suite later and get a clear, stable result that distinguishes pass from fail. The suite should be quick and easy enough for the team to run many times a day, without depending on a secret sequence of steps known only to its author.

The chapter says programmers owe this evidence to customers, employers, teammates, business analysts, testers, project managers, and themselves. That obligation is not the formal proof Dijkstra hoped for; it is a repeatable scientific suite that checks required behavior and reports a clear result quickly. Before trusting a green run, ask: which behavior was modeled, which oracle decides pass or fail, which conditions remain untested, and can another person reproduce the result?

### Check your understanding

Suppose someone removes the `Hold` step but still calls `Charge` and returns `OrderPaid`. Which test should fail?

**Answer:** `TestOutOfStockDoesNotCharge` should fail. The stock fake is set up to return `ErrOutOfStock`; the test expects the use case to propagate that error and not call the payment port. If ignoring the reservation result leaves the test green, its assertion or execution path did not reach the rule it was meant to protect.

**Sources read:** Konstantin Läufer’s foreword to *Learning Test-Driven Development* (PDF pp.13–14), presented as a perspective on the connection between testability, process, and architecture, and Siddiqui’s Preface (pp.15–16) on TDD guardrails and their limits. Chapter 6, pp.111–120 (R0105 and R0113), is checked page by page: p111 has Table 6-1; p112 records the removed assertion and the ambiguity of a silent runner; pp.113–118 cover runner verification, discovery by method name, output, and assertion-error handling; pp.119–120 are the checkpoint and summary. JavaScript module loaders on pp.107–110 are out of scope for Go. The assigned *Introduction and Setup* pages (pp.33–40) configure the environment and tools, p.41 is the Part I, *Getting Started*, divider and p.42 is blank; Chapter 1 begins on p.43. These pages do not teach the TDD loop. *Clean Code, Second Edition*, chapter 14 “Testing Disciplines,” PDF pp.328–339, and Appendix APP19, pp.636–640, on the TDD–bundling disagreement; chapter 16 “Acceptance Testing” (pp.350–354), chapter 30 “Repeatable Proof” (pp.552–559); *100 Go Mistakes and How to Avoid Them*, chapter 11 “Testing”, items #82–#90 (PDF pp.282–318). The official [Go 1.27.4 `testing` package](https://pkg.go.dev/testing@go1.27.4#T.Run), [`go test` flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), and [`os.Exit`](https://pkg.go.dev/os@go1.27.4#Exit) check `t.Run`, `t.Cleanup`, `t.Helper`, `TestMain`, coverage scope, selecting subtests with `-run`, shuffling/replaying a seed, and that `os.Exit` does not run deferred functions; the [Go 1.22 Release Notes](https://go.dev/doc/go1.22) confirm loop-variable semantics by module language version.

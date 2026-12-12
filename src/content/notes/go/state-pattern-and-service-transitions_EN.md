---
title: "State pattern and service transitions in Go"
category: "Go"
tags: ["golang", "state-pattern", "state-machine", "backend-design"]
description: "Use a transition table to place guards, keep models as plain data, and separate business decisions from side effects, persistence, and retries."
updated: 2026-11-27
translationKey: "go/state-pattern-and-service-transitions"
---

An order is `pending`. At about the same time, the system receives a payment confirmation and a cancellation request. Each operation looks valid on its own: an unpaid order can be paid, and an unfulfilled order can be canceled. But if both requests read the same old state and then write their own result, the order could end up marked both `paid` and `canceled`.

There are two problems here. First, the current state determines which action is allowed and what state comes next. Then the system must persist the change and handle external work such as notifications, refunds, or payment-provider calls. The **State pattern** helps organize behavior that changes with state; it does not turn a database update, an email, and a payment into one atomic operation.

Chapter 10 of *Head First Design Patterns* uses a gumball machine to move from an `if/else` state machine to state objects. This note follows that path, then adapts it to a Go `OrderService`: write a transition table, make guards explicit, record events, and trace a race between payment and cancellation. You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). The code is reasoned illustration and has not been run.

## State is where the system is; a command is what a caller wants

Three concepts are easy to blur together:

| Concept | Example | Question it answers |
| --- | --- | --- |
| State | `pending`, `paid`, `canceled` | What condition is the object currently in? |
| Command/action | `PaymentConfirmed`, `Cancel` | What does the caller want to do? |
| Transition | `pending + PaymentConfirmed → paid` | How does this action change the state? |

State describes the current data; a command expresses a request. The same command can be valid in one state and rejected in another. For example, `Cancel` may be allowed while an order is `pending`, but it cannot simply turn a `paid` order into a canceled one. That case usually needs a separate refund process.

In the book's state-machine diagram, circles represent states, arrows represent transitions, and labels on the arrows say which action moves the machine. The machine also remembers how many gumballs remain: after it sells the last one, the next state is `SoldOut`, not `NoQuarter`. An action may also leave the state unchanged. If someone calls `ejectQuarter` when no quarter is present, the machine reports that there is no money to return.

A transition therefore often has four parts: the current state, a command, an additional condition (a **guard**), and an outcome consisting of the next state and any effect to produce. If an enum is stored and changed from many methods, the relationships between those parts can become scattered.

## The gumball machine: turn a state diagram into behavior

The book starts with a request from Mighty Gumball: the machines will have controllers, network access, inventory tracking, and more accurate customer-satisfaction measurement. Before adding monitoring, we need to describe exactly how a machine reacts to its three external actions: insert a quarter, eject a quarter, and turn the crank. The diagram has four states: `NoQuarter`, `HasQuarter`, `Sold`, and `SoldOut`; a separate `count` field tracks inventory.

| Current state | Action | Behavior and next state |
| --- | --- | --- |
| `NoQuarter` | `insertQuarter` | Accept the quarter and move to `HasQuarter`. |
| `NoQuarter` | `ejectQuarter` | Report that there is no quarter to return; stay in this state. |
| `NoQuarter` | `turnCrank` | Report that payment is required first; stay in this state. |
| `HasQuarter` | `insertQuarter` | Reject a second quarter; stay in this state. |
| `HasQuarter` | `ejectQuarter` | Return the quarter and move to `NoQuarter`. |
| `HasQuarter` | `turnCrank` | Move briefly to `Sold`, then call the internal `dispense` step. |
| `Sold` | Internal `dispense` | Decrement `count`; return to `NoQuarter` if gumballs remain, otherwise move to `SoldOut`. |
| `Sold` | Customer action | Accept no more money, give no refund after the crank turns, and do not dispense a second gumball. |
| `SoldOut` | `insertQuarter`, `ejectQuarter`, or `turnCrank` | Report that the machine is empty or that no quarter is present; remain `SoldOut`. |

`Sold` is an intermediate step in a sale: `turnCrank` calls `dispense` only after accepting the action in `HasQuarter`. That makes `dispense` an internal machine action, not a button a customer can invoke independently. When `dispense` removes the last gumball, the `count == 0` guard selects `SoldOut`; if some remain, the machine returns to `NoQuarter`. Initialization also depends on inventory: a positive count starts in `NoQuarter`, while zero starts in `SoldOut`.

The first implementation represents the four states with integer constants and puts a chain of state checks in each method. `insertQuarter`, `ejectQuarter`, `turnCrank`, and `dispense` therefore all need to know many rules. For example, `insertQuarter` in `Sold` must be rejected, while `ejectQuarter` in `HasQuarter` must return to `NoQuarter`. If a new state is added and one method is not updated, the same state can behave inconsistently across actions.

The test drive on printed page 388 creates a machine with five gumballs and then tries a successful sale, a quarter refund, a crank with no payment, repeated cranks, two inserted quarters, and selling the inventory out. The output on printed page 389 shows the inventory after each group:

| Action group | Output behavior | Inventory afterward |
| --- | --- | --- |
| One successful sale | The machine returns to `NoQuarter`, ready for another transaction. | `5 → 4` |
| Insert and return a quarter, then crank without one | The quarter is returned and the crank is rejected; no gumball is dispensed. | Still `4` |
| Two consecutive sales, then another crank without payment | The two valid sales reduce stock; the third crank is rejected because no quarter is present. | `4 → 2` |
| Insert a quarter, try to insert a second, sell one gumball, then insert again to sell the last | The second quarter is rejected; each valid crank sells one gumball; after the last one, both insertion and crank are rejected. | `2 → 1 → 0`, `SoldOut` |

The printed snapshots keep the output and state consistent: rejected actions do not decrement `count`, and the final sale moves the machine to `SoldOut`. This checks the book’s single-threaded example; it makes no claim about safety when requests run concurrently.

## A transition table makes rules readable and reviewable

Before writing code, list the important cases. In this example, `PaymentConfirmed` reaches the use case only after the payment component reports a successful capture; this service does not call the provider itself.

| Current state | Command | Guard | Next state | Outcome |
| --- | --- | --- | --- | --- |
| `pending` | `PaymentConfirmed` | Provider confirms a valid capture | `paid` | Create `StatusChanged` (`pending → paid`) |
| `pending` | `Cancel` | Policy allows cancellation for this snapshot | `canceled` | Create `StatusChanged` (`pending → canceled`) |
| `paid` | `Cancel` | Not applicable | No change | Reject; a refund is a separate process |
| `canceled` | `PaymentConfirmed` | Not applicable | No change | Reject or reconcile according to policy |
| Unrecognized state | Any command | Stored state is invalid | No change | Return an error for repair or investigation |

The table forces us to state the guard. If the system allows cancellation while a provider call is in flight, `pending` may not be detailed enough: add a state such as `payment_processing`, or define what happens when a late provider confirmation arrives. Do not use `paid` to mean both “payment requested” and “the provider captured the funds.”

The compact code example below assumes that `pending` is still cancellable in the system's own state. It does not claim that a service can prove from this enum alone that the provider has not captured funds. A real system needs to persist payment progress separately or define a protocol that checks cancellation with the provider. If the provider has captured payment but its callback has not arrived, writing `canceled` cannot reverse that transaction; reconciliation or a refund is required.

A guard is a condition for a transition, not a solution to concurrency. An in-memory check that “there has been no capture” can be stale as soon as code calls a database or payment provider. We will separate those concerns when we discuss persistence.

## The book's starting point: one state variable and conditional branches

The gumball machine first represents state with integer constants such as `SOLD_OUT`, `NO_QUARTER`, `HAS_QUARTER`, and `SOLD`. Each action—insert a quarter, eject one, or turn the crank—uses a series of `if/else` checks to inspect `state`, print a message, and possibly assign a new state. A `count` variable tracks the remaining gumballs.

With four states and a few actions, this can work. The trouble appears when the company adds a promotion sticker: one in ten turns should release two gumballs instead of one. The machine needs a `WINNER` state, which changes the result of a sale and must cooperate with inventory. In the `if/else` version, we must add a state constant and check for Winner in every method, especially `turnCrank` and `dispense`, while deciding what `ejectQuarter` or `insertQuarter` should do in that state. A missed branch can make the same state behave inconsistently.

This is where the chapter connects to “encapsulate what varies.” Behavior varies by state, so each state can become a unit that is easier to read on its own. Multiple `if` statements are not automatically a design failure: for a small, stable state machine, a few branches may be clearer than many classes. The question is whether each change now forces us to edit too many places.

The design exercise on printed page 391 asks readers to redraw the diagram for the one-in-ten promotion. After `turnCrank` in `HasQuarter`, the path must distinguish a normal sale from a `Winner` sale; a later part of the chapter implements that state. The next self-check asks why the branch-heavy version is difficult to extend: transitions are buried among conditionals, changing behavior has not been localized, and each new state increases the chance of an incomplete change to working code.

## The State pattern delegates behavior to the object for the current state

In the book's Java version, `State` declares the actions that a state handles. Each state—`NoQuarterState`, `HasQuarterState`, `SoldState`, and `SoldOutState`—implements those actions differently. `GumballMachine` is the **Context**: it keeps the current state, and its public methods forward requests to that state.

In `NoQuarterState`, `insertQuarter()` accepts the coin and asks the Context to move to `HasQuarterState`. In `HasQuarterState`, the same action is rejected because the machine already has a quarter. The caller still calls `gumballMachine.insertQuarter()`; it does not select or replace the state object. A state object represents the Context's internal condition; it is not an API that lets clients control that condition directly.

The book defines State as allowing an object to change its behavior when its internal state changes, making it appear as though its class changed. The Context is still the same object. It is composed with a different state object and delegates the action to it. The client sees the behavior change, not a new object with a different type.

The new design is introduced in three steps: define a `State` interface with a method for every machine action; create one class for each state and place its behavior there; then remove the conditional chain from `GumballMachine` and let the Context call the current state object. The book uses **encapsulation** to group behavior by state and **composition** so the Context delegates to a state object. Changes are still required, but most behavior for a new state can live in its own class.

The class diagram on printed page 395 gives `State` four methods—`insertQuarter`, `ejectQuarter`, `turnCrank`, and `dispense`—implemented by `NoQuarterState`, `HasQuarterState`, `SoldState`, `SoldOutState`, and `WinnerState`. `WinnerState` appears in the diagram to show that the promotion needs a state, although the book implements it later. The exercise on page 396 asks readers to assign each method’s behavior: `NoQuarterState` accepts a quarter and moves to `HasQuarterState`, while eject/crank report that no money was inserted; `HasQuarterState` can return the quarter to `NoQuarterState` or move to `SoldState` after a crank; `SoldState` rejects a new transaction, and its `dispense` step reduces inventory, selecting `NoQuarterState` if gumballs remain or `SoldOutState` after the last one; `SoldOutState` reports that the machine is empty. The `WinnerState` rows are left for the later implementation.

At this stage, the diagram still shows `state` and `count` on the Context to connect the old and new designs. Do not read it as a decision to move all inventory data into state objects: the important change is to move **state-dependent behavior** into separate classes, while shared data such as the gumball count remains with the machine.

The book's diagram places every action on the `State` interface. This gives all states the same entry points, but it also means each state must handle actions that may not make sense there. For example, `SoldOutState.ejectQuarter()` may only print that no quarter is available. In Go, such a case might return a domain error from a service; a model should not print to the terminal.

### When can state objects be shared, and why use an interface?

The Q&A on printed page 408 distinguishes the diagram from the code: the diagram shows `State` as an abstract class, while the Java example uses an interface because the states have no shared fields or implementation to inherit. If shared default behavior is needed later, an abstract base class can provide it; changing that base contract may affect every concrete state. Either way, clients still send requests through the Context.

The book also says state objects can be shared across Contexts if they do not keep a Context reference of their own. The current example passes `GumballMachine` into each constructor and stores it, so each machine needs its own state instances. “Are there too many classes?” is a trade-off: state classes make each behavior explicit and avoid one large conditional block, but increase the class count. Implementation classes can remain package-private instead of being exposed to clients.

### The Context holds the current state; each state handles its actions

After the refactor, `GumballMachine` holds four `State` instances—`SoldOutState`, `NoQuarterState`, `HasQuarterState`, and `SoldState`—plus a `state` field pointing to the current instance. Its constructor creates state objects tied to that machine, stores `count`, and chooses the initial state: `NoQuarterState` when stock is positive, otherwise `SoldOutState`. Each state object holds a reference back to the Context so it can ask the Context to change state; inventory remains on the machine as shared data.

| Java component | What it holds or does |
| --- | --- |
| `GumballMachine` (Context) | Holds `state`, the state instances, and `count`; accepts external actions, delegates to the current state, exposes other states through getters, and provides `setState`/`releaseBall`. |
| `NoQuarterState` | Accepts a quarter by moving the Context to `HasQuarterState`; other actions report that there is no quarter or that dispensing is not allowed. |
| `HasQuarterState` | Returns a quarter by moving to `NoQuarterState`; a crank moves to `SoldState`; a second quarter and direct dispense are rejected. |
| `SoldState` | Rejects a new transaction while dispensing; `dispense` calls `releaseBall`, checks `count`, and selects `NoQuarterState` or `SoldOutState`. |
| `SoldOutState` | Accepts no quarter, has no quarter to return, and cannot sell; the exercise asks readers to fill in these responses. |

A sale shows how the classes coordinate. The public `turnCrank()` calls the current state. If it is `HasQuarterState`, that state changes the Context to `SoldState`. After the crank call returns, the Context calls `dispense()` on the new current state; `SoldState` releases one gumball through `releaseBall()` and then chooses the next state from inventory. This is dynamic dispatch: the same `dispense()` method has a different result depending on which state the Context currently references.

The machine's `releaseBall()` helper prints the dispensing message and decrements `count` only when its current value is greater than zero. After calling the helper, `SoldState` reads the new count and chooses `NoQuarterState` or `SoldOutState`.

This design adds classes and a two-way link between each state object and the Context. In the book’s code, each machine has its own state instances because each object holds a reference to one particular `GumballMachine`. A state object can be shared if it stores no Context-specific data and receives the Context on each call; sharing an object that stores a Context field would make it act on the wrong machine. Clients call the `GumballMachine` API rather than the state classes directly; implementation classes can be package-private when clients do not need them. In return, behavior for one state stays together instead of being spread across Context branches. Adding a state still requires an instance, initialization, and a way for the Context to access it; it does not require editing every existing state class to add another branch.

The review on printed page 403 stresses that the original four-state machine behaves the same from the outside; its structure has changed. State behavior is localized, the Context’s conditional branches are gone, and the class diagram more closely reflects the machine diagram. The book describes this as closing existing states to modification while opening `GumballMachine` to extension. Concretely, a new class still has to be added and wired into the Context; the point is to avoid adding a Winner branch inside every existing state class.

### The `SoldOutState` exercise and delegation diagram

Printed page 402 leaves `SoldOutState` as an exercise: it also implements `State`, receives the Context in its constructor, and responds to each action according to the empty-machine condition. This reinforces the shared contract: every state has the same methods, but each method does only what makes sense for that state. There is no quarter to return, no gumball to release, and both a new quarter and a crank must be rejected.

The diagram on printed page 404 traces those two calls: the client calls the Context; the Context delegates `turnCrank()` to `HasQuarterState`, which changes the state to `SoldState`; then `dispense()` reaches `SoldState`, reduces inventory, and selects `NoQuarterState` or `SoldOutState`. The diagram makes the division clear: states decide behavior, while the Context owns lifecycle, current state, and inventory.

## A coordination bug shows why internal actions need clear outcomes

The “Brain Power” question on printed page 401 identifies a bug in the book’s code: `GumballMachine.turnCrank()` calls `state.turnCrank()` and then `state.dispense()`, even when the first state rejects the crank. In `HasQuarterState`, `turnCrank()` changes the current state to `SoldState`, so the following call dispenses the gumball. But if the machine is in `NoQuarterState`, `turnCrank()` only reports that no quarter was inserted and leaves the state unchanged; the later call to `dispense()` still reaches `NoQuarterState` and prints another message saying to pay first.

The book asks how to avoid that extra `dispense()` call. One possible design answer is for `turnCrank()` to return a boolean so the Context dispenses only when the crank was accepted, or to return an error so the flow stops. This explains a design response to the prompt; it is not a printed answer at this point in the book. The general point is that `dispense` is an internal step of the sale, not an independent command for a user to invoke. The coordinator needs to know whether the action succeeded before running the next step.

In a Go use case, a service commonly returns `(result, error)`. When a transition is rejected, the service returns an error and does not create a success event. It should not report “invalid” while continuing with side effects as if the command had succeeded.

## Put the rules in a service and keep Order as data

Go does not need one Java-style class for every state. With three states and two commands, a transition table or `switch` in the service may be clearer. The `Order` struct below contains fields only; `OrderService` owns the transition rules and creates an event. This keeps the model as plain data, as required by this repository.

```go
package orders

import (
	"errors"
	"fmt"
)

var ErrInvalidTransition = errors.New("invalid order transition")

type Status string

const (
	Pending  Status = "pending"
	Paid     Status = "paid"
	Canceled Status = "canceled"
)

type Command string

const (
	PaymentConfirmed Command = "payment_confirmed"
	Cancel           Command = "cancel"
)

// Order is data; transition rules live in OrderService.
type Order struct {
	ID      string
	Status  Status
	Version uint64
}

type StatusChanged struct {
	OrderID string
	From    Status
	To      Status
	Version uint64
}

type OrderService struct{}

func (OrderService) Apply(order Order, command Command) (Order, StatusChanged, error) {
	var next Status
	switch {
	case order.Status == Pending && command == PaymentConfirmed:
		next = Paid
	case order.Status == Pending && command == Cancel:
		next = Canceled
	default:
		return order, StatusChanged{}, fmt.Errorf(
			"%w: status=%s command=%s",
			ErrInvalidTransition,
			order.Status,
			command,
		)
	}

	updated := order
	updated.Status = next
	updated.Version++
	event := StatusChanged{
		OrderID: updated.ID,
		From:    order.Status,
		To:      updated.Status,
		Version: updated.Version,
	}
	return updated, event, nil
}
```

`Apply` is the decision step: it receives an order snapshot and a command, checks the state/command pair, and returns a new order and an event. It does not mutate the caller's `order` variable, call a database, send email, or call a payment provider. Since `Order` is a value, the function copies it before changing `Status` and `Version`.

The error is wrapped with `%w`, so a caller can identify `ErrInvalidTransition` with `errors.Is` instead of parsing the text. On failure, the function returns the old order and an empty event. An HTTP handler might map this domain error to HTTP 409; that belongs in the transport layer, not the model.

## Trace a successful transition and a rejected command

Suppose the database returns order `ORD-42` in `pending` at version 7. The payment component confirms a successful capture and sends `PaymentConfirmed`.

| Before command | Command | Guard/outcome | After command |
| --- | --- | --- | --- |
| `ORD-42`, `pending`, v7 | `PaymentConfirmed` | This pair is allowed | `paid`, v8; create `pending → paid` |

Now replace the command with `Cancel`, still using the snapshot at `pending`, v7. The service returns `canceled`, v8, and a `pending → canceled` event. This is another path in the same transition table, not a failed payment.

If `PaymentConfirmed` is applied to an order already in `paid`, the table has no transition for that pair. `Apply` returns `ErrInvalidTransition`, leaves the status and version unchanged, and creates no `StatusChanged` event. That is deliberate: a duplicate payment notification should not silently create a second paid event. A system may need to recognize provider retries with an idempotency key before calling `Apply`; that rule depends on the identity of the payment event, not only the order status.

## Persistence and event delivery form a separate boundary

`Apply` has produced a proposed result; it has not committed anything. A real service must save the change only if the snapshot is still current. A persistence contract might look like this:

```go
type TransitionStore interface {
	Commit(
		ctx context.Context,
		expectedVersion uint64,
		next Order,
		event StatusChanged,
	) error
}
```

The name and signature of this method do not guarantee atomicity. Its implementation must make a transition win only if the stored version still equals `expectedVersion` and, on success, keep the new order and event consistent. If the system uses an event outbox, writing the order and outbox record must happen in the same database transaction. A worker can send notifications later; delivery may repeat, so consumers or notifiers should be idempotent.

If the service saves the order and then sends an email, the process can stop between the two steps. The status may be changed even though the email was never sent. If it sends the email first, the database may reject the write after the customer has already received it. Simply choosing an order for those two ordinary calls does not create a transaction shared by the database and mail provider.

Payment providers make this boundary even more sensitive: rolling back a database transaction cannot undo a successful capture. Use an idempotency key with the provider, an intermediate state when necessary, and reconciliation or refund workflows for uncertain outcomes. Do not blindly retry the whole use case just because the caller did not receive a response.

## Two individually valid commands can still conflict when they run together

Suppose two requests both load `ORD-42` as `pending`, version 7. Request A computes a transition to `paid`, version 8. Request B computes a transition to `canceled`, also version 8. Each calculation is valid for the snapshot it read.

If storage writes both results without a condition, the later write may overwrite the earlier one. The database must check the current version/state in the same commit operation. One request wins; the other receives a conflict, reloads the order, and evaluates its command again. If it now sees `paid`, cancellation should be rejected or handled through a separate refund process. If cancellation wins while the payment provider is still processing, a late payment callback needs reconciliation; the internal state machine cannot make the provider forget a transaction.

The version in the struct is just data that supports compare-and-set. Incrementing `updated.Version` in memory does not provide synchronization. Protection belongs where the state is stored: a transaction/lock or a conditional update on the version, depending on the database and design. On conflict, do not repeat external side effects before determining which transition committed.

## When should each state have its own handler?

The State pattern becomes worth considering when many behaviors depend on state and each branch has substantial logic. A service package could define a small behavior interface and handlers such as `pendingState`, `paidState`, and `canceledState`. The use case calls the handler for the current state; the handler returns a transition plan or asks the service to move to another state.

Those handlers are behavior objects in the service layer, not the `Order` model. If a handler holds a hard reference to one specific order, it is difficult to share across orders. Pass the relevant data or context on each call, or keep the handler stateless. Share a handler only when it does not hold mutable data for one particular order; otherwise, two orders could accidentally share changing state.

If transitions are nearly fixed and there are only a few states, a table or `switch` in `OrderService` often makes the flow easier to read. If every state has several rules and commands that need to change independently, separate handlers may isolate those changes. Either way, keep the use-case entry point in the service so the order of loading data, checking a transition, and committing it remains visible.

The book also considers two places that can own transitions: the Context or the state objects. When transitions are fixed, the Context can coordinate them. When the destination depends on runtime data—for example, whether `count == 0` after a gumball is released—the state handler may choose it. Having concrete state classes call one another directly increases coupling; Context accessors or a transition plan can make that connection explicit. Put the decision where the necessary information is available and where a rule change should be localized.

## State and Strategy differ in what drives the change

State and Strategy can have similar class diagrams: a Context holds an interface and delegates behavior to a composed object. Their intent differs:

| | State | Strategy |
| --- | --- | --- |
| What selects the behavior? | State-machine progress and the current command | Configuration or the client's/context's algorithm choice |
| Relationship between behaviors | The current state constrains the next transition | Alternatives solve the same task |
| Example | An order moves from `pending` to `paid` | Choose a shipping-cost algorithm |
| What does the client usually know? | It sends commands to the Context | It may select a strategy when constructing or configuring the Context |

A Strategy can be replaced at runtime, but that does not make it State. The distinction is not simply whether an object can change: ask who chooses the change, what the choice depends on, and whether the alternatives form a restricted set of transitions.

The previous chapter’s duck example makes the choice concrete: a Mallard uses ordinary flying behavior, while a Rubber Duck is configured not to fly, like a decoy. The client chooses the suitable behavior; with State, commands and internal progress determine the next state.

The chapter-end pattern-matching exercise puts three similar-looking designs side by side:

| Pattern | What it encapsulates | Who selects the next behavior? |
| --- | --- | --- |
| State | Behavior for the current internal state | The state machine progresses through commands and allowed transitions |
| Strategy | Interchangeable algorithms for the same goal | The client or configuration chooses the algorithm |
| Template Method | An algorithm skeleton with selected steps left to subclasses | The base class controls step order; subclasses provide details |

So “several behavior objects” is not enough to identify State. Follow the control flow: State models a process with states and transitions; Strategy swaps one way of solving a task for another; Template Method keeps the overall sequence while allowing some steps to vary.

## Adding a state means reviewing the other transition paths

In the chapter, the one-in-ten promotion adds `WinnerState`. `GumballMachine` stores an instance and provides a getter so `HasQuarterState` can select it. `HasQuarterState` draws a random integer from 0 through 9; the turn moves to Winner only when the result is 0 **and at least two gumballs remain**. If only one remains, the machine uses `SoldState` even when the draw wins, because it cannot deliver the full prize.

`WinnerState` handles insert/eject/crank like `SoldState`: a sale is in progress, so another transaction cannot start and the quarter cannot be returned. On `dispense`, it calls `releaseBall()` for the first gumball; if the machine is empty, it moves to `SoldOutState`. If stock remains, it releases the second gumball, tells the customer they won, and selects `NoQuarterState` when stock remains or `SoldOutState` when the sale used the last one. The `count > 1` guard before entering Winner ensures the second gumball is available.

The CEO demo starts with five gumballs and repeatedly calls `insertQuarter`/`turnCrank`. In the printed run, the first turn wins and reduces stock from `5` to `3`; the next sale dispenses one, leaving `2`; the final turn wins again, dispenses both, and ends at `0`/`SoldOut`.

This is one concrete path through the branches, not statistical evidence that the observed win frequency is one in ten.

Separating `WinnerState` from `SoldState` adds a class and duplicates some dispensing behavior. The book asks whether `SoldState` could decide when to release two gumballs instead: this reduces classes, but one class would then represent two states and take on another responsibility. A separate class gives the promotion a name and makes it easier to remove when the promotion ends; combining them uses fewer classes but makes the state less explicit. The lesson is not “always make a class for every variation.” Weigh the clarity of a named state against the cost of repeated code.

The chapter-end refill exercise asks for a `refill(count)` operation, where `count` is the number of gumballs being added. The machine must update its inventory and reset its state consistently. The exercise diagram shows the path out of `SoldOut`: after a refill, the machine returns to `NoQuarter`, so a customer can begin another transaction. The important invariant is that a state meaning “ready to accept a quarter” cannot coexist with `count == 0`.

The prompt does not define every edge case, such as a negative amount or refilling a machine that still has stock; those rules must be decided when completing the API. In a Go service, a `Refill` use case should validate the amount, update inventory, and choose the state from the resulting stock. Keep the business transition out of the model.

## Chapter answers: check each state's behavior and refill

The answers on printed pages 421–424 turn the exercises into a concrete behavior checklist. The sanity check marks all six observations: the design violates Open–Closed, is not meaningfully object-oriented, hides transitions inside conditional statements, fails to encapsulate what varies, and makes future changes likely to introduce bugs. “Make a FORTRAN programmer proud” is a joke about procedural structure; it does not mean the Java code is literally FORTRAN.

`SoldOutState` must implement the full `State` contract too: inserting a quarter reports that the machine is sold out; ejecting reports that no quarter was inserted; cranking reports that there are no gumballs; and `dispense` reports that no gumball was dispensed. Having every method does not mean every method changes state.

| Current state | `insertQuarter` / `ejectQuarter` / `turnCrank` | `dispense` |
| --- | --- | --- |
| `NoQuarterState` | Accepts a quarter and moves to `HasQuarter`; eject/crank report no quarter | Tells the customer to pay first |
| `HasQuarterState` | Rejects a second quarter; eject returns it and moves to `NoQuarter`; crank moves to `Sold` | Reports that no gumball was dispensed |
| `SoldState` | Reports that a sale is underway; does not return the quarter or sell another ball on a second crank | Releases one ball; moves to `NoQuarter` if stock remains or `SoldOut` otherwise |
| `SoldOutState` | Reports that the machine is empty or has no quarter to return | Reports that no gumball was dispensed |
| `WinnerState` | Behaves like `SoldState` while the prize is being delivered | Releases two balls; moves to `NoQuarter` if stock remains or `SoldOut` otherwise |

The self-guided tour has four steps and assumes stock remains: (1) the customer inserts a quarter; `GumballMachine` delegates to `NoQuarterState`, which changes the state to `HasQuarter`; (2) the customer turns the crank; Context delegates to the new state, which changes to `Sold`; (3) Context calls `dispense` on `SoldState` and releases one ball; (4) the state checks inventory and returns to `NoQuarter` if stock remains. This trace shows a regular sale, not a Winner sale.

The pattern-matching answer is: State encapsulates state-based behavior and delegates to the current state; Strategy encapsulates interchangeable behaviors for the Context to choose; Template Method lets subclasses decide how to implement steps in an algorithm. Their class structures can look alike, but their decision points and control flow differ.

The refill answer adds `refill()` to the `State` interface. Most states do nothing; `SoldOutState.refill()` moves the Context to `NoQuarterState`. `GumballMachine.refill(count)` adds `count` to inventory, prints the new count, then calls `state.refill()`. Only a machine currently in `SoldOut` changes state; a machine in `HasQuarter` or `Sold` keeps its current state during that transaction.

The book's code does not check that `count` is positive. It assumes the caller supplies a valid amount: calling refill with zero on a `SoldOut` machine still moves it to `NoQuarter` even though it has no stock. That is a limitation of the example. A production service should validate the amount before adding it and only allow a state meaning “ready to sell” when inventory is positive. This connects the exercise contract to the inventory/state invariant above.

## What the chapter's checklist and exercises ask us to review

The chapter asks readers to implement `SoldOutState`, draw the state diagram for the one-in-ten game, trace actions in a self-guided tour, add refill, and distinguish State, Strategy, and Template Method. The tour on printed page 405 starts at `NoQuarterState`, assumes plenty of inventory, and asks readers to record each action and output on the diagram. It checks the path through Context and state objects by hand; it is not a guarantee about random distribution.

The final toolbox recap says that State lets behavior depend on internal state; represents each state as a class; gives the Context behavior by delegation; localizes state-specific changes; allows the Context or states to own transitions; and usually increases the number of classes. State instances can be shared only when sharing does not leak Context-specific data. These are the pattern’s characteristics and trade-offs, not a requirement to use State for every cluster of `if/else` branches.

The Winner diagram solution on printed page 420 confirms the path already described: after a crank, `HasQuarter` selects `Winner` when the random draw wins and at least two gumballs remain; `Winner` releases two and ends in `NoQuarter` or `SoldOut` according to the remaining count. The refill pages on printed pp.416–417 specify the contract and exercise; the answer on printed p.424 is explained in the chapter-answer section below.

The sanity check raises additional design questions worth keeping:

- Is state behavior duplicated in several objects, and should some of it be shared? If a default behavior is used, does it apply to every state?
- Can `dispense` run after an invalid crank command? Should the flow return a clear result or error and stop?
- Should the Context or a state handler own the transition? Which one has the runtime information needed to choose?
- Can the same state object be shared by multiple Contexts? Only if it does not hold a reference to one Context's mutable data.
- Does refill validate the amount and change state only after inventory has been updated?

These questions are review material without a dedicated PDF bookmark. They are included in the article and source map rather than being dropped because they are not in the bookmark list.

## Check your understanding of transitions and side effects

1. Why does `Order` contain fields only while `OrderService` owns the transition table?
2. Should `PaymentConfirmed` on an already paid order create another `OrderPaid` event? What identity is needed if the provider may retry a callback?
3. Two requests read version 7 and calculate `paid` and `canceled`. Where is the winner decided?
4. If the database commits a status change but the email fails, should the whole transition run again?
5. When does a separate State handler deserve its own class, and when is a `switch` in the service clearer?
6. Why should a State handler shared across orders avoid a mutable reference to one particular `Order`?

Answers: the model holds data and the service holds business rules; a duplicate callback needs an idempotency key or event identity; persistence must commit against the expected version/state; notifications should retry independently through a durable event/outbox rather than blindly rerunning the transition; separate handlers help when state-dependent behavior is complex enough to isolate; keep shared handlers stateless or pass context on each call so data cannot leak between orders.

## References

- *Head First Design Patterns*, 2nd ed., Chapter 10, “The State Pattern: The State of Things,” PDF pp. 419–462. The chapter body, diagrams, code, change request, State/Strategy discussion, exercises, toolbox, and answer material were read; unbookmarked material was routed separately.
- [Go specification: method declarations](https://go.dev/ref/spec#Method_declarations) and [struct types](https://go.dev/ref/spec#Struct_types): these define language mechanisms; they do not prescribe where business rules belong.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): guidance on defining interfaces at the point of use, not a compiler rule.
- The [`errors` package](https://pkg.go.dev/errors) and [`fmt.Errorf`](https://pkg.go.dev/fmt#Errorf): `%w` wraps an error so callers can use `errors.Is` to identify the underlying error.
- [Go Style Guide: Simplicity](https://google.github.io/styleguide/go/guide.html#simplicity): prefer the simplest mechanism that works; this is style guidance, not language semantics.
- [Go release history](https://go.dev/doc/devel/release): method/struct and error-wrapping contracts were rechecked against Go 1.27.4 documentation on 2026-11-27.
- The Go snippets are reasoned illustrations and have not been run. Transactions, conditional updates, outboxes, payment idempotency, and notification retries must be implemented at the appropriate storage/integration boundary; `OrderService.Apply` alone does not guarantee them.

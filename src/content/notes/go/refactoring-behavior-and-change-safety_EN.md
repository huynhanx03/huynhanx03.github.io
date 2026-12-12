---
title: "Refactor Without Changing Behavior"
category: "Go"
tags: ["golang", "refactoring", "software-design", "testing"]
description: "Record the behavior to preserve, extract a use case from an HTTP handler, and change the structure in small steps without silently changing the API, side effects, or their order."
updated: 2026-11-25
translationKey: "go/refactoring-behavior-and-change-safety"
---

A handler that creates an order often starts simply: decode JSON, validate it, save the order, and return `201 Created`. After a few changes, the same function may also check permissions, apply ordering rules, write to the database, publish an event, and map errors to HTTP responses. We want to move the business workflow out of HTTP so it is easier to change. But if we also change the order of saving and publishing while doing that, clients and other systems can observe a different result even though no requirement changed.

Refactoring changes the internal structure to make code easier to understand or change while preserving the behavior we selected as the contract. Before editing, we need to know what that contract includes; then we make a small change and check what just changed. This is a guide to doing that safely, not a list of rename operations or a rule about how many lines a function may contain. You should know how to write functions, return errors, and use consumer-side interfaces; review [Go functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [consumer-owned interfaces](/en/notes/go/interfaces/). The code fragments below are reasoned examples and have not been run.

Chapter 1 of *Clean Code* frames a deadline paradox: a rushed change may look fast but leave a tangle that makes each later change take more effort; that cost accumulates and affects the next person too. The author recounts a once-popular application that declined through longer releases, unresolved bugs, slower loading, and more crashes; he explicitly says the ten-year story is a composite. Use it to picture a cycle of delay and maintenance cost, not as evidence that every product fails because of bad code. “The only way to go fast is to go well” is a practitioner’s thesis, not a benchmark that guarantees every team will ship sooner. The book also says to make behavior work before making its structure right; this does not license knowingly shipping a harmful defect. It helps separate behavior changes from refactoring and preserve the selected contract at each step.

The author also points out a difficulty in long-running systems: the way a program actually behaves may become the only remaining statement of its requirements, even when nobody wrote those requirements down. When changing or replacing an older Go application, trace callers, state, and observable results before deciding what behavior must stay. Characterization tests or old-versus-new result comparisons can record what we have confirmed; this is a practical application of the book’s point, not advice to preserve every bug or treat existing code as a correct specification.

## Which behavior must stay the same?

“Same behavior” does not mean every line of code stays identical. It means callers and related systems can still observe the results we agreed to preserve. For an order endpoint, we usually need to record at least:

- What a valid request looks like and how invalid input is rejected.
- The method, path, status code, headers, and body returned by the API.
- Which data is written or sent outside the process, and the order of meaningful side effects.
- Whether later steps run after a failure and how errors are mapped.
- Contract-relevant constraints such as deadlines, processing order, or a promised performance target.

Some current behavior may be a bug. So distinguish **what the system currently does** from **what the product intends to promise**. A characterization test helps record what is happening, but it does not prove that behavior is correct. If we know the current error response is wrong, record it as a requirement change or bug fix and define the intended result; do not quietly fix it under the label “behavior-preserving refactor.”

Suppose the current `POST /orders` endpoint follows this sequence:

| Step | What happens | What can be observed |
| --- | --- | --- |
| 1 | The handler decodes JSON and rejects a malformed body | `400 Bad Request`; the use case is not called |
| 2 | The use case checks the ordering rules | Invalid input is neither saved nor published |
| 3 | The store saves the order successfully | Order `O-17` is stored |
| 4 | The publisher sends `OrderCreated` | An event for `O-17` is published after the save |
| 5 | The handler returns success | `201 Created`, `Location: /orders/O-17`, and the body defined by the existing API |

This table is the contract for the example, not a recommendation that every system publish an event synchronously after a database write. It also exposes a question that refactoring alone cannot solve: if the save succeeds but publishing fails, the order exists while the client receives an error. We must preserve that behavior during a structural-only change, or define a separate change to address consistency; we should not silently reverse the order and assume the result is equivalent.

## Extract a use case while keeping the API

Initially, a handler may perform both HTTP protocol work and business orchestration:

```go
// Illustrative fragment; types and some error details are omitted.
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
	var req CreateOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}

	if err := h.validate(req); err != nil {
		http.Error(w, "invalid order", http.StatusBadRequest)
		return
	}
	order := h.newOrder(req)
	if err := h.store.Save(r.Context(), order); err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}
	if err := h.publisher.Publish(r.Context(), OrderCreated{OrderID: order.ID}); err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Location", "/orders/"+order.ID)
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(order)
}
```

This fragment illustrates responsibilities mixed together; it is not a complete production handler. We can move the business decisions and save/publish ordering into a use case. The order struct still holds data only; policy and dependency calls belong in the service:

```go
type CreateOrderInput struct {
	CustomerID string
}

type OrderIDs interface {
	New() string
}

type OrderCreated struct {
	OrderID string
}

type Order struct {
	ID         string
	CustomerID string
}

type OrderStore interface {
	Save(context.Context, Order) error
}

type OrderPublisher interface {
	Publish(context.Context, OrderCreated) error
}

type CreateOrder struct {
	store     OrderStore
	publisher OrderPublisher
	ids       OrderIDs
}

func (uc *CreateOrder) Execute(ctx context.Context, req CreateOrderInput) (Order, error) {
	if err := validateOrder(req); err != nil {
		return Order{}, err
	}

	order := Order{ID: uc.ids.New(), CustomerID: req.CustomerID}
	if err := uc.store.Save(ctx, order); err != nil {
		return Order{}, err
	}
	if err := uc.publisher.Publish(ctx, OrderCreated{OrderID: order.ID}); err != nil {
		return Order{}, err
	}
	return order, nil
}
```

`Order`, `CreateOrderInput`, and `OrderCreated` are data. `CreateOrder.Execute` owns the business sequence; the handler remains responsible for decoding the request and mapping the result to HTTP. The small interfaces here belong to the use case that needs them. If the codebase already has a suitable contract, use it instead of adding an interface just to make the code look “clean.” This repository requires models and DTOs to remain plain data, so `validateOrder`, `Save`, and state transitions do not become methods on `Order`.

After the orchestration moves, the handler can keep the public protocol unchanged:

```go
order, err := h.createOrder.Execute(r.Context(), toInput(req))
if err != nil {
	writeCreateOrderError(w, err) // retain the accepted error mapping
	return
}

w.Header().Set("Location", "/orders/"+order.ID)
w.WriteHeader(http.StatusCreated)
_ = json.NewEncoder(w).Encode(order)
```

In this example, “keep the API” means retaining the method and path, success status, `Location`, body shape, and malformed-body handling. “Keep the orchestration” means validating before writing, saving before publishing, and not publishing if the save fails. If callers also depend on timeout, retry, or other side effects, include those in the relevant acceptance criteria.

## Change one step at a time

### A working first draft is not the final version

Chapter 2 treats cleaning as part of writing software. While solving a problem, we often spend most of our attention on getting it to work; only then do we look again at its boundaries, names, and test structure. This does not mean postponing requirements or all tests until the end. It asks us to separate two questions: does the behavior meet the requirement, and is the way we express it clear enough for someone else to change?

Chapter 9 describes two nested loops. The short loop makes one change work: write a small piece of code, with possible AI assistance, compile and check it, then repeat. Page 216 estimates that the modern IDE loop can take anywhere from five seconds to an hour, depending on the programmer’s discipline; p.217 contrasts it with an older workflow: write a large amount of code by hand, desk-check it manually, have it encoded into a machine-readable form, then compile and test. One cycle could take one to three days. These are the author’s historical comparisons, not current measurements. He connects that cost to the working style: when each cycle is expensive, people plan more to avoid waste; a cheaper cycle makes it practical to try a small change and learn from the result. Before IDEs, erasing, cutting, and pasting handwritten pages made cleanup inconvenient; refactoring tools made it easier, while the fast workflow can make pausing to clean feel wasteful. An IDE or a fast loop does not clean code by itself: we still need to make code easier to change.

Martin credits Kent Beck with the rule “make it work, then make it right.” It does not mean knowingly giving users an incorrect result; it separates meeting the required behavior from arranging the code so the next person can understand and change it. Martin borrows Martin Fowler’s definition: refactoring changes internal structure to make code easier to understand and cheaper to modify while preserving its observable behavior. A refactor needs tests that run quickly, are convenient to run, and cover the important behavior the team is protecting. Tests do not prove that the contract is complete; when the feedback loop is slow or untrusted, we are less likely to clean the code.

The book’s refactoring loop is: clean one small thing, run the tests, revert if they fail, and repeat; the author estimates five seconds to two minutes per pass. He recommends moving between the coding and cleaning loops often; the outer loop usually takes a few minutes to about an hour. These numbers describe the author’s workflow, not a time target. He compares it with a sushi chef who keeps making food while cleaning the tools and work area, so cleanup does not become an overwhelming pile.

Martin illustrates the point with a Roman-numeral converter. He and GitHub Copilot assembled a first version in one function and wrote some tests that he was not sure covered every case. He says cleaning took roughly as long as writing the first draft; organizing his thinking, code, and tests helped him find one or two small bugs. Treat this as the author’s experience, not a universal time ratio or evidence that AI tools are always more useful in one phase than another. The example is in Java, so this note uses it to discuss an editing loop rather than copying its class structure into Go.

In the first cleaned version, the author separates initial syntax checks, character-to-number conversion, and decreasing-order validation into named methods. Their call sequence lets a reader follow the conversion without scanning every condition at once. This is an intermediate step in the cleaning process, not a claim that every piece of logic should become a method or that every helper is useful. The Java version also keeps data in mutable fields; in Go, choose pure functions or local state when they make the flow of data clearer.

When he describes his process, Martin says he first tried a state-machine approach and discarded it when it did not make progress. He then made small improvements: extracting checks for illegal prefixes, extracting repetition checks, and then separating digraph replacement, conversion, and order validation. He kept the tests passing after each step. We do not have to choose the final algorithm or structure on the first try; the important part is to make experiments small enough to recognize when an idea is not helping and back out.

In later steps, he removes the odd-character encoding for digraphs such as `49FNGO` because it is too clever and hard to understand, then combines digraph handling with character conversion one case at a time while keeping the tests passing. When he reviews the suite, he finds it was assembled somewhat ad hoc and adds missing invalid combinations. There is one discrepancy worth recording in the printed example: on PDF p.56, the `M` branch adds 100, while the test on p.47, the value map on p.52, and the test on p.60 all require `M` to return 1000. The listing therefore conflicts with its own tests and with the account that the tests still pass; treat this as an apparent typo in the example, not as a correct algorithm.

For a Go feature, we can use a short loop: define inputs and intended results; write checks from agreed requirements; make one small path work; then reread and separate anything that hides the intent. After each structural change, run the relevant checks and compare observable behavior. If tests were generated alongside the same code, inspect their assumptions and add independent counterexamples—a passing test only shows that the program matches its assertions; it does not prove those assertions cover the requirement. This connects to [the note on verifying AI-assisted Go code](/en/notes/go/ai-assisted-coding-and-verification/).

### Let fixtures keep tests focused on the rule under test

The tax example at the start of Chapter 9 shows how tests can evolve as we understand the problem. The chapter announces a worked example combining TDD, refactoring, design principles, and design patterns; pp.219–223 only begin the tax problem and do not yet demonstrate all of those techniques. Bobolia is a fictional state with a 15% base tax; its initial return is a nested map at `income.salary`. The first test says that a person earning 50,000 bobbles owes 7,500; the author deliberately makes it fail by returning zero, then hard-codes 7,500 to make it pass. That minimal red–green step proves the test is running; Martin says this simple practice has saved him debugging time, an author-reported experience rather than a guarantee for every project. This is not a general tax calculator. Later tests add the exemption through 30,000 and a floor that keeps after-tax income at or above 30,000: income of 30,001 is taxed by 1, while 35,000 is taxed by 5,000. Along the way, the author moves `tax_return` from the constructor to a `get_tax` argument and renames the class to follow PEP 8; the test names also become clearer as the domain rules emerge. These are design choices in the example, not requirements for a Go calculator to follow the same Python structure.

When the problem adds `badbobs`, many tests have to change only because the input structure has grown. The author notices that this couples tests too closely to the full shape of the production input, so he introduces `make_return`: it supplies defaults and lets each test override the parts it cares about. The example assumes that each bobble spent on whiskey earns one badbob point, and class-1 points add tax at 50%. A new test supplies the Python tuple `(100,)` and expects 50 more tax, taking the result from 7,500 to 7,550; it also forces the helper to give `badbobs.class1` the right nested shape with an empty tuple as its default. The helper reduces repeated setup and isolates unrelated structural changes, but it cannot anticipate every new requirement: when the domain shape itself changes, the shared fixture still needs an update. After adding this calculation, the author says `get_tax` is getting messy and turns to function extraction on p.224; that extraction belongs to the next block. Martin’s claim that many test edits can reveal a test-design flaw is a heuristic for reviewing setup, not a rule that tests must remain unchanged through every meaningful contract or schema change.

In Go, the same idea can be expressed with a typed helper that builds a minimally valid return and accepts the values a test needs. Let each test highlight the rule it checks, but do not use broad defaults that hide a required field or make invalid input look valid. A good helper removes noise; it should not become a hard-to-read configuration API of its own. The chapter’s examples are in Python, so this is a Go adaptation rather than a literal translation. [Small-cycle TDD](/en/notes/go/tdd-small-cycles-and-service-design/) covers the red–green–refactor rhythm in more depth; [test fixtures, isolation, and order](/en/notes/go/testing-fixtures-isolation-and-order/) discusses Go test data setup and cleanup.

### Pass data as arguments or store it on the object?

As the tax calculation gains steps, Martin separates base tax from the badbob adjustment. The first version passes `tax_return` and `total_income` as arguments. He notices that `TaxCalculator` forces every method to receive `self`, tries removing the class, and then tries keeping data on the instance so methods can communicate through fields instead of passing more arguments. On p.225 he decides to keep the class because it at least provides a namespace for the tax calculation.

This is the author’s design experiment, not a conclusion that hidden state is always better than several parameters. Reading the instance-field version requires following `get_tax` as it stores `tax_return`, `determine_base_tax` as it updates `total_income`, and another method as it reads those values later. In Go, we can choose a pure function with the required inputs, local state for one call, or a service with long-lived dependencies; do not put request-specific data into a shared calculator if goroutines may call it concurrently. When extracting `BadBobAdjuster`, passing the whole `TaxCalculator` lets it read fields but also makes it depend on a broader object. In Go, pass only the data it needs across that boundary and keep models as plain data.

### More specific tests, more general production rules

The next rule divides class-2 badbobs by the total points earned from buying gasoline-powered vehicles; each bobble spent on a vehicle earns one badbob. The percentage applies to **total income**, not only to the badbobs above the threshold:

| Total class-2 badbobs | Adjustment on income |
| --- | --- |
| Below 1,001 | 0% |
| 1,001–10,000 | 5% |
| 10,001–50,000 | 10% |
| Above 50,000 | 15% |

With income of 50,000 and base tax of 7,500, the author checks four sides of the boundaries: 400+600 points add no tax; 10,000 adds 2,500; 10,000+40,000 adds 5,000; and adding 1,000 more for 51,000 adds 7,500. He makes each test pass one at a time. The `make_return` fixture also changes: instead of replacing the entire `badbobs` map when a test supplies only `class2`, it updates the nested map, preserving the `class1` default while adding a `class2` default. Each test can then state the points it checks without accidentally removing the other field. Production code then represents the thresholds as a table of `(threshold, rate)` pairs and loops to select the first threshold above the total badbobs. The tests state inputs and results at the boundaries, while the production code does not need a separate branch for each test case.

Martin observes that the tests become more specific while the calculation becomes more general: tests need to know which rule applies, but need not lock down whether production uses an `if` chain, a table, or a helper. This is the design direction of the example, not a law that tests always change less than code. Expected results may change when the policy itself changes. Also, the listed `BadBobAdjuster` holds a reference to the entire `TaxCalculator` and reads its `tax_return` and `total_income`; extracting a class creates a named boundary, but does not make the dependency smaller. In Go, consider a function with explicit input instead of copying the Python class and its state.

### Tests can still miss a bug; new requirements change tests

A new rule limits the penalty so badbobs cannot leave after-tax income below 20,000. The test on p.229 uses salary of 20,000 and 10,000 class-2 badbobs, then expects zero tax. But the code returns **negative 9,000**: the base-tax branch calculates `20,000 - 30,000 = -10,000`, then the badbob adjustment adds 1,000. The author finds the bug, adds a guard for income at or below 30,000, and then sees that the after-tax guards are awkward. He replaces them with a limit of `max(0, income - 20,000)`; base tax uses a similar maximum at the 30,000 threshold to avoid a negative value.

This case shows that tests provide feedback but are not a magic shield: a new test reveals an interaction that the previous cases did not describe. It also shows why domain invariants matter—here, tax must not be negative and after-tax income must not fall below the floor—instead of checking a formula only at a familiar salary. Adding a guard and then simplifying it with `max` are two refactoring steps after the needed behavior is visible; negative tax is a bug that deserves its own check.

At the end of p.231, the tax policy changes again: the marginal rate rises with income. The new table combines the tax accumulated at a lower boundary with a rate on the **amount above that boundary**:

| Income | New base-tax formula |
| --- | --- |
| 0–30,000 | 0% |
| 30,001–100,000 | 15% of the amount over 30,000 |
| 100,001–250,000 | 10,500 + 20% of the amount over 100,000 |
| 250,001–500,000 | 40,500 + 30% of the amount over 250,000 |
| Above 500,000 | 115,500 + 40% of the amount over 500,000 |

This is a requirement change, not a refactor: for a salary of 50,000, the new table gives base tax of 3,000 instead of 7,500, so tests that assert the old tax rule need review. The author notices that many tests use salary 50,000 and defines a `tax_50K` constant for the expected value. R0232 continues by replacing repeated setup with helpers and updating the suite for the new rule. We should not keep old tests green by merely renaming them or hiding the expected value: decide which tests still express the current contract.

### Helpers make tests shorter; expected values still need to be independent

After the tax rule changes, `tax_50K = 3000` centralizes an expected value used by several tests. In the test class, `make_return`, `make_simple_return`, and `get_tax` collect fixture construction and the calculator call. On p.232, `get_tax()` reads `tax_return` stored on the test object, so each case calls a setup helper and then calculates tax without passing the return again. This removes repeated arguments but creates implicit test state; in Go, a helper that returns a `TaxReturn` value and passes it explicitly to the calculator is often easier to follow. The author then composes the helpers into `assert_tax_with_badbobs` for cases with badbobs and `assert_tax_for` for income-only cases. Tests get shorter because repeated setup has a name; the test name, input, and expected result still make the rule under examination visible.

This is useful when a helper removes noise without hiding an important condition. In Go, use typed helpers and data owned by each test; avoid a fixture so general that required fields disappear from the test's story. If tests run in parallel, do not let cases mutate the same return value or shared calculator. Go requires synchronization for concurrent access when writes are involved; in most tests, creating fresh values per case is simpler and safer.

### A production table does not require a test table

The tests record expected values at progressive-tax boundaries. A new rate applies only to income above its threshold; the tax accumulated in lower brackets remains part of the total:

| Income checked | Expected base tax |
| ---: | ---: |
| 15,000 or 30,000 | 0 |
| 30,001 | 0 |
| 50,000 | 3,000 |
| 100,000 or 100,001 | 10,500 |
| 200,000 | 30,500 |
| 250,000 or 250,001 | 40,500 |
| 500,000 or 500,001 | 115,500 |
| 1,000,000 | 315,500 |

The zero at 30,001 comes from the Python listing: one unit above the threshold is multiplied by 15%, producing 0.15, then `round` returns a whole bobble, so the result is 0. This is the example's arithmetic policy, not a money-rounding rule to copy into a real application. For real money, define precision, representation, and rounding policy from the contract before writing tests.

The tests keep individually calculated expected values; the author says they might become table-driven later, but they are not repetitive enough yet to need that form. On p.235, production first uses an `if/elif` chain, calculating and rounding the formula for each bracket to a whole bobble. Expecting more brackets, the author then replaces it with a table of `(maximum threshold, tax rate)` pairs and a loop. `previous_maximum` marks the bottom of the current bracket; `offset` accumulates tax from completed brackets. Once the loop finds the bracket containing the income, the function adds `offset` to the rate times the amount above that bracket's lower boundary. Thus, 40% applies only to income above 500,000, not to the entire salary.

These forms serve different purposes: the table makes production easier to extend with new brackets, while separately written expected values let tests state the policy independently. If a test reads the production table to calculate its own result, the same wrong threshold or rate can exist in both code and test and they may still agree. Table-driven tests are useful when many cases share a shape; the key is that expected data remains independent and easy to compare with the requirement.

### A new boundary is useful only if it reduces coupling

In the page 238 diagram, `TaxCalculator` and `BadBobAdjuster` depend on each other. The author identifies the reason: the adjuster reads the calculator's `tax_return` field. The proposal on page 239 makes `TaxCalculator` the coordinator, separates `TaxBracketer` and `BadBobAdjuster`, and has the parts work with `TaxReturn`. The author notes that the tests require only minor changes, which suggests they are not tightly coupled to the old implementation.

The lesson is not to create another class whenever one component has several responsibilities. Examine the actual dependencies: who coordinates, which data each part needs, and whether one part must know too much about another part's implementation. When applying the idea in Go, keep `TaxReturn` a plain-data struct; put formulas and business decisions in functions or a service/use-case layer. Specialized functions with one coordinator may be clear enough; there is no need to create matching classes just to reproduce the Python diagram. If an interface is useful, define it around the caller's need and keep inputs explicit.

### Separate change axes and point dependencies toward policy

On p.242, the author sees at least two axes of change: the base-tax formula and the social demerit calculation. He places them in `TaxBracketter` and `BadBobAdjuster`, while `TaxCalculator` combines their results with the after-tax income floor. `TaxReturn` hides the nested dictionary from the calculation code: modules ask for “total income” or “total badbobs” instead of traversing individual keys. The author acknowledges the concern about “classitis” and argues that the classes give names to complexity that already existed; class count alone does not tell us whether a design is good or bad.

The p.243 diagram draws a boundary around the central contracts. Every arrow crossing it points toward the more stable policy; `main` creates the concrete `TaxBracketter` and `BadBobAdjuster` implementations and supplies them to the calculator before tax is calculated. `TaxCalculator` uses Strategy to delegate the two calculations to their respective objects. Python relies on duck typing, so the book does not need a separate interface declaration; the contract is the methods the calculator calls. On p.244, the test constructs the collaborators and passes them into the calculator, playing the example's composition-root role. This is the same idea as wiring adapters in an application’s `main`, while a test can wire fakes or other implementations suited to the behavior under test.

The listings show this boundary forming in stages. On p.240, `get_tax` still creates `TaxBracketter` and `BadBobAdjuster` itself; extraction has named the responsibilities, but the calculator still chooses the implementations. By p.244, its constructor receives both collaborators from outside. Then `main` or a test can choose which implementations to use and pass them in. This makes the substitution point real and visible instead of only moving code around.

A better boundary does not automatically remove all state. On pp.245–246, `BadBobAdjuster` still assigns `tax_return` and `total_income` to fields on each call, then other methods read them. If several goroutines use the same instance concurrently, this is shared state with writes and needs separate review; dependency injection does not make an object thread-safe. In Go, passing the return value into a call and keeping intermediate values local often makes the data flow easier to see. If shared mutable state is necessary, its access must be synchronized under a clear contract.

Go has interfaces as explicit types, but they should still be small and shaped around the caller’s need rather than turning a class diagram into default interfaces. Base-tax calculation and the adjustment can be separate functions or services, with a use case coordinating them. `TaxReturn` in the book hides its internal representation behind getters; under this repository’s convention, model/DTO structs still hold plain fields and tags. To hide an external dictionary, JSON shape, or schema, put conversion in a mapper/adapter and pass a clear input type to the service. The [ports, adapters, and data boundaries note](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) explains dependency direction and composition roots in more depth; [Strategy in Go](/en/notes/go/strategy-functions-and-composition/) discusses when to use a function or interface for a replaceable behavior.

### Treat the chapter conclusion as the author's assessment, not a guarantee

In the conclusion on pp.246–247, Martin assesses the example as having separated `main`, `TaxCalculator`, `TaxBracketter`, and `BadBobAdjuster` behind architectural boundaries; the tests and algorithms survived many changes, and tables made the algorithms flexible when brackets were added. He also observes that tests became more specific while the calculation code became more general. This is a useful design aim: each part can change with its own policy. But the conclusion does not prove that all future changes will be independent or that the current tests cover every rule; we still need independent expected values, a review of dependency direction, and a contract check after each change.

The author says he is not a Python programmer and may have violated conventions or missed more efficient techniques. He also explicitly notes that `TaxBracketter` is misspelled, so there is no reason to preserve that name when applying the design. Finally, he praises test responsiveness and says IntelliJ and Copilot helped him work in Python after more than 20 years away from the language. This is personal experience, not a benchmark or evidence that AI always writes correct code. The practical point is that fast feedback makes experimentation cheaper; correctness still depends on clear requirements, assertions with an independent oracle, and a person reviewing the result.

Across Chapter 9, the example also offers a way to read architecture: do not just count classes or interfaces; ask which part changes for which reason, which boundary protects that policy, and whether dependencies point toward it. Continue with [Strategy in Go](/en/notes/go/strategy-functions-and-composition/) for a deeper discussion of replaceable algorithms; this note uses Strategy only to explain the collaborators in the tax example.

### Leave the area easier to read than you found it

*Clean Code* calls this reminder the **Boy Scout Rule**: when leaving an area of code, make it a little easier to read than when you arrived. Cleanup does not need to become a major refactoring effort. It might mean renaming a misleading variable, splitting a function that handles two jobs, removing a small duplication, or clarifying a compound condition.

Keep the change small and preserve the behavior selected as the contract. After identifying that contract and the relevant checks, choose one improvement you can explain, inspect the diff, and check again. Do not use a bug fix or feature as an excuse to restructure unrelated areas; that makes it harder to tell which difference caused a new outcome. If no safe improvement is apparent, do not invent cleanup work.

A safe refactor does not require turning every change into a large testing project. Break it into steps that can be explained:

1. Record acceptance criteria and important failure paths before changing structure.
2. Add or adjust checks at the layer that owns the behavior: the handler for the HTTP contract, and the use case for business decisions and ordering.
3. Run relevant checks to establish a baseline before changing the structure.
4. Make one narrow structural change, such as moving orchestration into a use case without changing the API.
5. Check behavior again immediately. If it differs, find the cause or undo the last step before adding another change.
6. Once the structure is stable, add a requirement such as new behavior with its own acceptance criteria.

Running checks in step three is not the only evidence of correctness, but it helps identify which change caused a difference. No build or test command was run for this article; the code examples and trace below are reasoned from the stated assumptions.

A check through the HTTP handler can validate both the response and side-effect order using fake dependencies that record a trace:

```go
// Test pseudocode; not run.
got := requestCreateOrder(`{"customerId":"C-9"}`)

wantTrace := []string{"save:O-17", "publish:O-17"}
if !reflect.DeepEqual(trace, wantTrace) {
	t.Fatalf("trace = %v, want %v", trace, wantTrace)
}
if got.Code != http.StatusCreated || got.Header().Get("Location") != "/orders/O-17" {
	t.Fatalf("response = %d %q", got.Code, got.Header().Get("Location"))
}
```

This check is useful because it exercises the handler contract and observes an order that was confirmed to matter. Add a save-failure case to ensure the publisher is not called. If order is not a business promise and no other system depends on it, do not lock down private calls just because a mock can record them. Conversely, when order can create or prevent a side effect, checking only status and body is insufficient.

## What do tests protect?

A useful test describes what a caller is allowed to rely on. It should fail when a required behavior breaks, yet still pass when we rename a function, change private structure, or extract a helper. That requires tests independent enough from implementation to observe outputs, data changes, and meaningful side effects.

Coverage tells us which code ran in a particular measurement. It does not prove that assertions detect every wrong result. Mutation testing deliberately changes code to see whether the suite catches the variants; surviving variants can reveal missing checks, but catching all selected variants still does not prove the program correct. Use these numbers to find blind spots, not as the sole quality measure or as a team-punishment metric.

The Roman-numeral example in *Clean Code* shows why an initial suite needs review: the author says his first set of tests was inadequate, then adds valid and invalid cases while cleaning. He also thinks some valid cases may be redundant. Do not treat the number of tests in the example as proof of complete coverage; derive checks from the domain rules, boundaries, and invalid inputs, then ask whether each assertion distinguishes the intended result from a fault.

### Video Store: one formatting test, and tests that show which rule ran

Robert Martin takes the Video Store example from the first edition of Martin Fowler’s *Refactoring*: Fowler wrote it in Java in 1999, and this chapter rewrites it in Go and adds tests that Fowler did not include in his book. The `Customer.statement()` method loops over rentals, selects a price by movie type, adds renter points, appends each line to a string, accumulates the total, and formats the footer. The same method calculates a new release as `3 × days rented`; a regular movie starts at 2 and adds 1.5 per day after day two; a children’s movie starts at 1.5 and adds 1.5 per day after day three. Each rental earns one point; a new release rented for more than one day earns one extra point. This listing exposes several reasons to change in one flow: pricing/point policies and invoice presentation both live in `statement()`. It is the book’s extraction example; its `float64` amounts and one-decimal formatting are not a currency policy to copy into production.

The first tests all call `Customer.statement()` and compare the full invoice string. Martin calls that string the example’s UI: if marketing changes “Rental Record” to “Rental Statement,” every test fails even though the rental charges are still correct. He separates two questions: keep one test for the complete format, while the others check the total amount and renter points. The cases include a three-day new release: 9.0 and 2 points; two new releases: 18.0 and 4 points; a three-day children’s movie: 1.5 and 1 point; and three regular movies rented for 1, 2, and 3 days: 7.5 and 3 points. This reduces repeated checks of the same formatting contract; it is not a rule that every API needs only one output test. If formatting is part of the caller’s contract, verify the stable parts callers rely on.

Martin also renames fixtures from values such as `Fred` and `The Cell` to `Customer Name`, `New Release 1`, `Regular 1`, and so on, so test data tells us which rule a case represents instead of resembling production data. Test names such as `TestTotalsForOneNewRelease` and `TestTotalsForManyRegularMovies` also state the condition to read. Reusable movie variables and a composed assertion make the tests shorter. But the book’s example uses package-global test variables, and its `assertOwedAndPoints` helper calls `statement()` and then reads `customer.totalAmount` and `customer.frequentRenterPoints`—private `Customer` details. Page 263 says these test changes led the author to move the two calculated locals into `Customer` fields. That is a sign that tests can pull the implementation toward their own checking method: a compact assertion is not necessarily a good contract if it forces production code to expose or retain derived state.

In Go, keep a single format test only when the string is a contract worth protecting; rule-focused tests should exercise the API owned by the behavior and check meaningful results, without reading private fields or making a model store totals just to simplify an assertion. Give each test its own fixture; do not copy the old example’s package globals, especially when tests may run in parallel. The choices of test layer, assertions, and fixtures are explained further in [behavior tests and top-down testing](/en/notes/go/testing-behavior-boundaries-and-top-down/).

Characterization tests also require judgment. If a test records that the API returns `500` after an order has been saved, and we know this combination is a bug, the test should not turn that bug into a permanent contract. Record which behavior is being preserved to finish the refactor, which behavior will change under a new requirement, and what result the new change should produce. A test confirms a selected contract; it does not choose that contract for us.

## Extract functions without adding more tangles

Extracting a function helps when its name expresses a responsibility or concept the reader needs to see. For example, `writeCreateOrderResponse` can group status, headers, and body into a recognizable HTTP step. But if a new function merely wraps one line with a generic name such as `doStep`, readers must take another jump to understand the same operation.

### “One thing” is a question about meaningful extraction

In Chapter 10, Martin challenges the slogan that a function should “do one thing”: from the name `gi` (“graphic interpreter”) alone, one might say that it interprets graphics, but his example is 3,000 lines long and plainly hides many pieces of work. He offers a practical criterion: a function does one thing when no more function can be extracted from it meaningfully. “Meaningfully” matters, and the author leaves this judgment to the reader rather than giving a mechanical test. Moving the whole body of `addRental` into `doTheAdd` leaves only a delegator—unless that delegator is deliberately a seam for moving the implementation to another module; splitting the two assignments in `clearTotals` into `clearAmount` and `clearPoints` also adds no new concept if each name merely repeats its statement. Under the Stepdown Rule mentioned here, a function name should give the reader a useful level of abstraction above its implementation.

“Extract till you drop” is a nudge to consider many possible boundaries—not necessarily to choose them all—not an order to turn every line into a function. The book expects many functions to be short, often only a few lines, but allows that switches, formatting, and language differences may call for other shapes. Extracting an `if` or loop body, or naming its predicate, can make a high-level flow read almost like prose; the benefit disappears if the new name merely repeats syntax or hides a condition or ordering the reader needs to see.

Martin groups common objections into five questions: will we drown in tiny functions, will intent become hidden, will calls slow the program, will readers have to jump around, and will the extracted function become tangled with its caller? His answers emphasize names and order: grouping functions in namespaces/classes/modules can provide context, good names act as signposts, and placing helpers in call order can support reading from higher to lower level. His brief history runs from early Fortran—a single program, without functions or modules in the later sense—through COBOL paragraphs connected by `goto`, to functions and separately compiled modules in Algol and C. As names collide, classes and namespaces create named places, then hierarchies, that help readers find functions and their context. This is Martin’s explanation of naming structure, not a complete history of programming languages. He recalls knowing his old `gi` function by its indentation “geography”; a newcomer has no such map, so a path such as `Axis.setScalingOnX` can reveal both intent and where to look. This is the author’s argument for navigability, not a guarantee that every hierarchy of names is good.

Performance cost should not be dismissed. The author treats this as a real concern in a first-person shooter, high-speed trading, or a hypersonic guidance system, where each nanosecond may matter; he contrasts these with a travel website, payroll system, or even a small-aircraft autopilot as examples less constrained by the cost of one call. These are Martin’s illustrations of call time, not claims that those systems have no latency, safety, or other performance requirements.  notes that function calls used to cost more on older machines, and says modern compilers may inline some calls. These timing statements are the book’s context, not a prediction for every program or the Go runtime. If extraction is on a hot path, measure it with a representative workload and keep the structure aligned with latency/throughput goals; inline again only when measurements show a need. For code navigation, he suggests ordering helpers by call sequence (A, then B, then C; a footnote names a language-specific exception such as Clojure). Other footnotes are anecdotes, not rules: p.249 jokes about the gap between an IDE with Extract Method and the year 1974; p.251 recounts a 500-byte module limit that forced programmers to chain modules with `goto`. The ordering convention can preserve a reading path, but it does not replace organizing files/packages by responsibility.

The author considers “entanglement” the most reasonable objection: a lower-level function may depend on several facts established by its caller, forcing readers to hold both contexts in mind. If those dependencies are numerous and hard to see, extraction can make the code more expensive to understand; if there are few, a descriptive name placed near the caller may help. This is a judgment about how much information must cross the boundary, not a line-count calculation.

The section “What Are Large Functions Anyway?” illustrates another risk. In the Java example, the Extract Method tool cannot directly extract an `if` body that updates two local variables, `i` and `j`; the author promotes them to object fields so the new method can still access them. Further extractions produce many methods operating on that set of fields—a sign that a large function may hide an object or responsibility. But changing local state into shared state just to satisfy an IDE also creates coupling and hidden state; the book uses it to expose a possible structure, not as a mechanical Go recipe. In Go, prefer explicit inputs and returned outputs, and keep per-call data local; put long-lived state in a service only when that service truly owns its lifecycle. Models and DTOs remain plain data under the repository rule. Page 255 ends by asking what we call a group of functions that manipulates a set of variables; the answer and the Video Store example continue on page 256, in block R0256.

### Video Store: extract around the behavior’s owner

In the first extraction pass, `makeStatement` clears the previous totals and composes `makeHeader`, `makeDetails`, and `makeFooter`. `makeDetails` loops over rentals; `makeDetail` calculates the amount and points, updates the totals, and formats one line. The names expose the report’s path instead of interleaving the loop, switch, arithmetic, and formatting in `statement()`. Martin calls this code “polite”: a reader sees the high-level procedure and knows where to look for footer behavior. That is the author’s judgment; a sequence of calls helps only when the boundaries clarify the flow without hiding side effects.

Next, `determineAmount` and `determinePoints` still have a `Customer` receiver even though their bodies use only `Rental`. The author moves those rules to `Rental`, then renames `Customer` to `RentalStatement` because its remaining responsibility is mainly building the invoice. He explicitly leaves `formatDetail` for later: that method also does not read `Customer` state, but this first pass moves only the amount and point calculations. He reports that the previous tests still pass unchanged—evidence in the example that moving responsibility need not change output, not a test result independently run in this repository. Under this repository’s rules, do not move business methods onto the `Rental` struct: keep `Rental` as data and put the calculation in a service/use case or policy that accepts `Rental` as input. When responsibility changes, renaming helps callers understand what the object owns.

The example also changes where `movieType` lives. The earlier tests use “The Tigger Movie” both as a new release and as a children’s movie; the author infers that the pricing category belongs to a rental rather than being fixed to a movie title, so he moves the field and type constants to `Rental`. The constructor changes with it, so the test setup must change even though the business outcomes should remain. This is an inference from the example’s cases, not a rule that every attribute belongs to a transaction: in a real system, identify whether the policy is determined by the catalog, rental date, or another contract.

At the end of this block, the author warns that switches over type codes can spread and begins replacing dispatch with `RentalType`, which exposes amount and point calculations; `Rental` delegates to its selected policy, and `NewReleaseRental` starts the first concrete variant. This is the Strategy/polymorphic-dispatch direction covered separately in [Go Strategy](/en/notes/go/strategy-functions-and-composition/). A single centralized switch may still be clearer; consider polymorphic dispatch when the same type choice starts repeating or each variant needs to change independently. Page 271 only begins the type hierarchy; the remaining variants continue in R0272. A p.266 footnote also jokes that experienced Go programmers may object to this style and points to “Future Bob” later in the example, so do not treat this listing as idiomatic Go. As printed, the listing separates `return` from its expression and splits a receiver declaration from its method name. Go’s semicolon-insertion rule ([language specification](https://go.dev/ref/spec#Semicolons)) means the displayed code needs syntax repairs before it can compile.

Two well-known guides do not fully agree about function length. *Clean Code* favors short, meaningfully named functions and a readable high-level flow; the appendix debate also argues that excessive shallow extraction can force readers to jump around and obscure side-effect relationships. No line count determines quality by itself. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#line-length) also sets no fixed line limit: overly long functions and many tiny repetitive functions can both be problems; inspect the actual boundaries and repetition.

The Roman-numeral example makes two reading perspectives visible. Named helpers in call order help a newcomer see the algorithm’s story; when the author returned two months later, he found it annoying to scroll back for field types and felt the functions were over-split. He recognized that this reaction partly came from already understanding the algorithm from the earlier version. So ask how the code will read to the next person who does not yet have that mental model. A name that feels “obvious” only because its author already knows the intent has not yet done its communication job.

When considering extraction, ask: Does the new function name communicate purpose? Can readers see the important order in the main flow? Does the function group work that tends to change together? Does it hide side effects, error paths, or dependencies the caller needs to know? A short helper that makes the reader open several files to reconstruct a write sequence can make code harder to understand. Refactoring can also accidentally add another data scan, allocation, or I/O call; if latency or throughput is part of the contract, track it separately instead of assuming the new structure is free.

Martin explicitly notes that object allocation and method calls cost time. He accepts that cost for his converter because clarity is more important for this case, while recognizing that real-time code or a performance-critical system may make a different choice. This trade-off depends on workload and contract; it is not a rule that clear code is always slow or that readability is always worth a performance loss. If timing matters, measure with a representative workload before deciding.

He does not claim one cleanliness standard is right for everyone: each person should develop a disciplined standard, while a team should agree on and support a shared one. He wants that standard visible in the code itself; an external document is useful only when the code does not yet represent the team’s agreement. In Go, this supports consistent reviews without turning a personal preference—such as a maximum function length—into a language rule.

APP19 moves the question from “are comments good?” to a more practical issue: does the code give enough information to the person who will maintain it? The section below preserves Martin’s and Ousterhout’s disagreement; Go naming and documentation practice is developed in [names, functions, and comments](/en/notes/go/clean-go-naming-functions-and-comments/).

Ousterhout worries that Chapter 4’s strong rhetoric—especially language framing comments as failures—may make junior developers reluctant to write comments. Martin replies that the chapter also says a well-placed comment is helpful, includes good and bad examples, and aims to correct the older assumption that comments are always good; his Assembly and FORTRAN experience in the 1970s and 1980s explains that editorial purpose. These are views about teaching and professional experience, not empirical evidence. The authors still agree that comments can express what code has trouble conveying: rationale, an overall idea, or a qualitative property. They differ on the risks: Ousterhout says missing documentation makes him spend a long time tracing code, while Martin recalls being distracted by comments that were wrong, misplaced, or gratuitous. Ousterhout’s estimates that reading code for missing information can take 50–80% of development time and that missing comments cost 10–100 times more than incorrect comments are personal claims in this debate, not research measurements.

PrimeGenerator has no comments because Martin used it for a pedagogical purpose: showing how to break up a very large method into classes and functions. Ousterhout still believes that production code should explain some decisions; they also disagree about the commenting in a different PrimeGenerator listing at the end of Chapter 4. The debate does not prescribe comments on every function or removal of all comments. In Go, a comment should record what the caller cannot infer from the name, signature, and code path, such as a rationale or constraint; keep it beside the behavior and accurate. A comment cannot replace behavior or a guarantee that the code does not implement.

### APP19: comments can add what code does not say

Ousterhout worries that the strong rhetoric in *Clean Code* Chapter 4—its emphasis on the harmful side of comments and memorable language about comments as failures—may lead junior developers to think that writing a comment signals incompetence. He compares four pages on good comments with fifteen pages on bad ones, then points to *Agile Principles, Patterns, and Practices in C#* as a more constructive discussion. Martin replies that the chapter opens by acknowledging the value of a well-placed comment, includes both good and bad examples, and spends more pages on bad comments because there are more ways to write them badly. He does not oppose all comments; he opposes treating them as automatically good, a mindset he connects to his experience writing Assembly and FORTRAN in the 1970s and 1980s. This explains the chapter’s editorial aim; it is not evidence that one teaching approach is more effective.

They agree that important information can be difficult or impossible to express concisely in code: why an order exists, an overall idea, or a qualitative property. Ousterhout argues that English can express these things; Martin regards the need for a human language as a limitation of programming languages, but accepts that English often communicates the “why” and an overall idea better. They also disagree about the cost: Ousterhout reports losing substantial time because documentation is missing and estimates that reading code for such information can consume 50–80% of development time; he estimates missing comments cost 10–100 times as much as incorrect comments. Martin recounts being distracted by comments that were wrong, misplaced, or gratuitous. These numbers and comparisons are personal reports in a practitioner debate, not time-use research or evidence of causation. The practical point is that both failure modes exist: missing information forces readers to infer; an incorrect comment can make them trust a false contract.

The PrimeGenerator listing has no comments because Martin used it to illustrate breaking a very large method into classes and smaller functions, not to teach a production algorithm. Ousterhout still believes that if this code were used in practice, some decisions should be explained; he also considers the different PrimeGenerator listing at the end of Chapter 4 under-commented, although Martin calls its commenting style more appropriate. The debate does not conclude that every helper needs a comment or that comments should be banned. Add one when it records a rationale, constraint, or usage rule that the name, signature, and code path do not tell the reader; keep it accurate and close to the relevant code. Do not use prose to replace behavior that must exist in code.

### Long names or short names plus comments?

Near the end of this block, Ousterhout objects to names such as **isLeastRelevantMultipleOfLargerPrimeFactor**: callers have to repeat the method’s documentation at each use, the name consumes horizontal space, can wrap lines, and makes the eye parse each syllable. He says students often struggle with such names; “least relevant” and “larger factor” also remain vague even when the code is understood. Martin favors method names that read as sentence fragments with conditions or assignments; he proposes shorter names at broader scopes and longer names for private, narrow helpers that are usually called from one place. Ousterhout agrees that **isTooHot** reads naturally but considers the PrimeGenerator name a confusing interface; he argues that the need for many words may indicate a shallow helper. Martin replies that the scope is narrower, not necessarily the function itself; as scope narrows, situational detail increases, so a name or comment may need to grow. He also argues that readers can become accustomed to long names. This is a disagreement about where to put detail, not a Go rule about name length. In Go, choose the shortest name that still describes the responsibility accurately; if a name has to carry an entire explanation, reconsider the abstraction and whether a brief comment can supply the missing rationale.



### An unfamiliar reader is not a reader defect

Ousterhout rejects the idea that long names become easy once readers practice enough. If a reader finds code complicated, he says, that is feedback to examine rather than a reason to blame the reader for lacking experience. Martin acknowledges that an author can be so familiar with a solution that leastRelevant seems clearer to them than it is to someone who has not learned the problem. The useful common ground is to review names and structure from the perspective of someone without the author’s mental map. Familiarity does not prove that an interface explains itself.

### An API contract can go beyond its signature

Ousterhout treats a method header comment as part of an abstraction: callers should know enough to use a method without reading its entire implementation. Martin agrees that a well-placed comment can help, but not that comments are always the only or best way; sometimes names and signatures are sufficient.

The declaration addSongToLibrary(title, authors, durationInSeconds) looks concise, but Martin asks what its signature leaves unanswered: the author-name format, whether author order matters, what happens when a title already exists, and whether the library is stored in memory or on disk. The last detail need not be repeated if class or package documentation already states it. Ousterhout says interface comments are especially important for public APIs or APIs used by another team. Martin often expects a team that shares the code to understand an internal API from method and argument names. Ousterhout objects to keeping all the code mentally loaded or asking its author: developers forget code too, so making others trace the implementation to infer the contract adds cognitive load and risks mistakes. Martin concedes that some team-internal interfaces need comments, though he believes good names and arguments are more often sufficient within a team that understands the system.

In Go, document what callers can observe and must rely on: input format, the meaning of ordering, duplicate handling, errors, side effects, or usage limits. If package documentation or a shared contract already states a fact, point there instead of copying it and letting descriptions drift apart. API documentation explains the contract; it need not narrate the whole function body.

### A comment can record preconditions and side effects that a name cannot

The debate returns to isMultipleOfNthPrimeFactor. Ousterhout proposes a comment stating that the check uses primes[n], may modify multiplesOfPrimeFactors[n], requires candidate to be no smaller than any value previously passed, and requires n to be within the list’s bounds. Martin finds it accurate and keeps the side-effect warning, but considers the first sentence redundant with the method name and says it need not be formatted as Javadoc. Ousterhout agrees that the first sentence is partly redundant, yet would shorten the method name so the comment could state precisely “primes[n]”—detail the name cannot express compactly. Martin accepts that a comment can sometimes be more precise than a name. They do not agree on where that detail belongs; the example shows how a signature can omit a precondition or mutation that callers need to know.

Ousterhout reads comments as information to cross-check against the code. In his view, a good comment says something surprising but verifiable; a bad one repeats the obvious or is wrong. He does not describe trust as binary: confidence depends on how gratuitous or accurate a comment seems and whether it helps with cross-checking; he says he has been led down rabbit holes by poor comments. Martin responds that if every contract must be verified by tracing the implementation recursively, readers spend more effort and may still struggle to distinguish the stable contract from details that are allowed to change. This is a disagreement about how much verification is appropriate, not a conclusion that comments are always trustworthy or useless.

### Comments can explain rationale that the code does not reveal

John identifies two non-obvious decisions in the PrimeGenerator algorithm: the original version avoids division because division used to be expensive, and the first multiple marked for a prime p starts at p² rather than 3p. The odd multiples in between have smaller prime factors and have already been marked while processing smaller primes, so starting at p² avoids duplicate checks. Martin says this choice makes a very large difference in the example and implies that only primes up to the square root of the candidate need to be tested. This explains the illustrative algorithm and the historical context John gives; it is not advice that modern Go code must avoid division or hand-roll a prime generator for speed.

Martin tries to convey the idea with a symbolic diagram on p.622. He maintains that the picture is accurate and can help readers cross-check the code, but acknowledges that it is not easy to understand and asks readers to work through it. John finds the notation difficult and wants explicit prose so readers do not have to guess the important steps; in his view, even someone in a hurry should be able to understand the basic flow correctly. Martin agrees that clean code should be as easy to understand as possible, but still defends the diagram as a clue for readers willing to compare it with the code. They disagree about how much guidance to provide, not about the goal of making code understandable.

### The disagreement about comments, summarized

In his summary on pp.623–624, John says that he sees comments as fundamental and would probably write five to ten times as many as Martin; he believes missing comments usually cost more productivity than incorrect ones, English can express what code cannot, interfaces need documentation, and an accurate comment can save readers from tracing a whole call chain. Martin generally sees more unhelpful comments; he prefers expressing information in code when possible, sees less need to document interfaces internal to a team, and cross-checks comments against implementations before trusting them. They agree that implementation code needs comments only when its logic is nonobvious. Martin says their positions largely reflect different personal experiences; this is a discussion between practitioners, not a study comparing comment rates or proving one practice best for every team.

Page 624 begins John’s PrimeGenerator rewrite, which he had written before the discussion. He says he would change some comments after the exchange but has kept the original version so readers can see his initial example; therefore, the following listing is not a conclusion the authors reached together. The code continues in R-clean-code-2-0625; this block is not enough to assess the complete rewrite.

### The rewrite: both names and comments can fail an outsider

John Ousterhout presents PrimeGenerator2 as a complete rewrite. He deliberately keeps one method because its parts seem to form natural steps; students often split it into two or three methods, which can also be reasonable. He counts 65 lines in the new version versus 70 in the old one. He rarely writes comments this densely inside a method, but considers the algorithm subtle enough to need them; the length of some comments also signals that he struggled to find a simple explanation. Robert C. Martin (UB) judges John’s version better than both Knuth’s and his own earlier refactoring, yet says that the names, structure, and comments still do not help him understand why the pieces generate primes. Martin has to reconstruct the algorithm’s mental model.

### One wrong word can make the comment and code tell different stories

Martin questions the comment for generate: the signature already says that n is an input and the return type is an integer array; “the first n primes in increasing order” repeats what he considers obvious from a better name such as generateNPrimeNumbers. He does not ban Javadoc, but writes it only when it adds needed information. Go’s documentation rules for exported APIs still apply; the lesson here is not to turn a doc comment into a copy of the signature.

Martin notices that the multiples-array comment calls every entry odd even though `multiples[0] = 4`; at first he wonders whether “odd” should have been “even,” since the code adds an even number. After following the squared value, he realizes the array contains odd multiples except for its first slot, which represents 2. Martin suggests either shortening the comment to “multiples of corresponding prime” or renaming the array `primeMultiples`. John replies that this removes the motivation for avoiding division and the monotonicity invariant; he revises the comment to state that the first slot is unused while retaining the useful information. This is a correction to the comment and its rationale, not Martin changing the implementation.

Martin objects to the loop comment saying it tests the candidate against a “prime factor”: the code actually compares the candidate with current multiples in `multiples`, rather than dividing by a factor. John explains that he intended to describe the logical role instead of restating each operation. He still accepts that a comment that confuses readers is a bad comment and rewrites it: each iteration considers one existing prime and rules out the candidate if it is a multiple of that prime. An abstract comment must still match the code’s role accurately.

### Why the square comment is hard even when each sentence is true

Martin questions why the inner loop avoids division and why a prime’s first multiple starts at `candidate²`; temporarily changing it to `candidate` appears to work, so he suspects an optimization. He also speculates that Knuth chose this algorithm to save memory—a more important trade-off in 1982—but this is Martin’s hypothesis, not a confirmed explanation from Knuth. John’s comment explains that smaller primes rule out the intervening multiples: for 7, 21 and 35 are ruled out by 3 and 5, so 49 is the first remaining value. Martin says he had to think, visualize, and take a bike ride before understanding the array state.

Martin’s mental model is that multiples is not exactly equivalent to the boolean array in the Sieve of Eratosthenes; each position holds the next multiple to examine for a prime. On a whiteboard, we can erase numbers below the current candidate and mark only the next multiple of each prime already found. Thus, a position can hold a multiple of a number larger than the prime it represents—for example, the position for 2 moves through 2×3 and 2×5. The difficult part is not the multiplication itself but seeing the state between iterations. A diagram, comments, and an array name can provide clues, but without the relationship among state, prime, and candidate, a reader still has to reconstruct the mechanism.

John argues that nonobvious information should not be left for readers to discover on their own; programmers are responsible for doing their best to communicate what they know. Martin does not say comments never help: he trusts a comment when code validates it, and sometimes a comment makes that check easier. Still, both acknowledge that this example was difficult for writers and readers. These are accounts about one algorithm and two experiences, not proof that long or numerous comments are always better.

### Revise comments using reader feedback

John proposes a collaborative process: ask which words misled the reader, what information made the squared-prime idea click, and then try the revision with several other people. Keep the comment if it does not mislead and at least some readers find it helpful. He revises “odd multiple” to state the exception for the first entry and proposes replacing “prime factor” with an accurate description of the loop’s logical role. Martin agrees that both code and comments should receive review and feedback.

This practical point is stronger than an abstract argument about whether comments should be numerous or scarce: put the wording next to the code, ask someone unfamiliar with the algorithm what they understood, note where they had to guess, then recheck the comment when the implementation changes. If a reader misunderstands, do not answer that they need more practice with the code; examine whether the name, state, and explanation omit a link in the reasoning. One reader finding a comment useful does not prove it works for every team, but that feedback deserves consideration.

### Bob continues with a different organization

On p.632, Martin (UB/Bob) introduces PrimeGenerator3 after he has understood John’s version. He says he loaded the code into his IDE, wrote some simple tests, extracted a few methods, removed the labeled `continue`, and added 3 to the prime list so that -1 could mark the first entry as irrelevant. He likes how `generateFirstNPrimes` hints at the moving parts, but is unsure whether the comment helps. This is only the introduction; the listing continues in R-clean-code-2-0633. This block gives no test cases or assertions, so it does not establish a TDD process or test coverage.

### Extraction is a runtime decision, not an end in itself

The first PrimeGenerator3 version splits the flow into five named methods but still keeps `primes`, `primeMultiples`, `candidate`, `primesFound`, and `lastRelevantMultiple` in Java class `static` fields. Martin puts -1 in the first slot to mark it irrelevant; this is a choice in the Java example, not a reason to put request state in a Go package variable. The names make the overall flow easier to describe, but the first split has a consequence that method names alone do not reveal.

In the first version, `increaseEachPrimeMultipleToOrBeyondCandidate` scans and updates every relevant prime multiple. Then `candidateIsNotOneOfThePrimeMultiples` scans them again to decide whether the candidate is composite. For most candidates, the check can stop at the first matching multiple; the earlier update loop cannot stop that way. John Ousterhout reports that the two-loop version ran three to four times slower than either earlier version because it performed five to ten times as many loop iterations. This is his reported measurement; no machine, runtime, or workload details are supplied.

Martin accepts the criticism and combines advancing multiples with candidate checking in `candidateIsPrime`: advance a multiple while it is below the candidate, then return `false` as soon as it equals the candidate. The code still has methods named for initialization, checking, and registering a prime, while the candidate-rejection path can now stop early. Martin reports 440 ms for one million primes in his update versus John’s 561 ms; John confirms that the merge fixes the problem and notes that Martin’s version now has four methods instead of the eight in the older *Clean Code* version. These figures are the authors’ reports, not a controlled benchmark comparison or proof that one method structure is always faster.

The lesson is not “avoid extraction.” John says Martin’s version is easier to read than the earlier one and has cleaner interfaces; the added methods in the first rewrite did not particularly help readability, but did not hurt it either. His objection is to treating method count as the goal: this algorithm exists to find primes quickly, so a new abstraction must be checked for the extra work it causes. When refactoring a hot path, trace the algorithm and measure a representative workload; clear names do not replace checking the execution path.

Their comment disagreement continues too. John finds “predicting the next composite number and skipping over it” cryptic, sees “prime the pump” as a joke, and still wants the reason for starting at the square explained. Martin had called the labeled `continue` awful; John defends it as a clear exit from nested loops instead of a flag and another layer of checks. These are different reading and design preferences, not proof that comments or labeled `continue` should always be used or removed. The Go-specific guidance is in [the note on Go names and comments](/en/notes/go/clean-go-naming-functions-and-comments/).



### Unit tests do not imply support for TDD

After revising PrimeGenerator, John says he strongly values unit tests but does not support TDD. Martin corrects the inaccurate definition John had previously written, then sets out the three laws and the Red–Green–Refactor loop. John admits the definition was wrong but keeps his concerns about TDD’s design effects. Their discussion continues beyond this block: both treat unit testing as important, while disagreeing about TDD’s distinct benefits and how much design should precede code. [The note on TDD through small changes](/en/notes/go/tdd-small-cycles-and-service-design/) records the full arguments and their source limits.

### Completing Strategy and another extraction example: classes, state, and closures

The next passes complete the three pricing policies: `NewReleaseRental`, `ChildrensRental`, and `RegularRental`. Each type implements rental pricing and customer points: a new release costs `3 × days rented` and earns two points when rented for more than one day (one otherwise); a children’s rental starts at 1.5 and adds 1.5 per day after day three, always earning one point; a regular rental starts at 2 and adds 1.5 per day after day two, also earning one point. The tests change to pass the matching implementation into `NewRental`; the author calls the change small and shows one example: a three-day new release totals 9.0 and two points. `Movie` now holds little more than a title. `RentalStatement` owns report formatting; `formatDetail` stays there even though it reads no statement fields, because it belongs to presentation. The before-and-after diagram on page 274 shows the transition: initially, `Customer` handles pricing, points, and reporting; afterward, `RentalStatement` and `Rental` work with policy types below `RentalType`. In the printed Go listing on page 272, the `ChildrensRental` method declaration is split between its receiver and method name; Go’s semicolon-insertion rule ([language specification](https://go.dev/ref/spec#Semicolons)) means that listing needs a syntax repair before it can compile.

Martin describes an architectural boundary below `RentalType`, but says he does not draw it in the diagram; the reader should infer it from how policy details sit beneath the higher-level flow in `RentalStatement` and `Rental`. If a new rental type satisfies the same contract, those higher-level parts may not need to change—this is OCP in this example. The key condition is that the new requirement is truly another variant of the modeled policy. If it changes the contract, adds state, or brings a different rule elsewhere, an interface does not make that change closed by itself. The book also admits that the initial Go example is rough; “Future Bob” credits Robert Laszczak with feedback and links to an idiomatic-Go revision, while Martin keeps longer names and `get` prefixes as personal preferences. Read this as a learning and revision process, not as a Go style template.

**The quadratic-formula example tests a different boundary.** Page 275 introduces a Java class where `QuadraticFormula` is only a namespace for `solve(a, b, c)`. When `a = 0`, the problem becomes linear: if `b = 0`, the listing returns an empty list; otherwise, it returns the root `−c/b`. When `a ≠ 0`, the discriminant `b² − 4ac` determines whether to return two real roots, one repeated root, or an empty list for a negative discriminant. In the full mathematical problem, `a = b = 0` also depends on `c`: every value is a solution when `c = 0`, and none is a solution when `c ≠ 0`; the listing collapses both cases into `[]`, so it is a simplified extraction example rather than a complete solver. The author pretends the problem will become more involved and extracts branches into `linearSolution`, `quadraticSolution`, `singleQuadraticSolution`, `twoQuadraticSolutions`, and `complexSolution`. These extracted functions still receive the parameters they need; the listing’s `complexSolution` returns an empty list rather than computing complex roots.

The book then tries storing `a`, `b`, `c`, and the discriminant in `static` fields so helpers can read them instead of receiving parameters. Martin finds the code a little cleaner, but also points out that shared fields can be overwritten by two calculations running at the same time. He says they could become instance fields and methods, then sets the risk aside for the example. The lesson is not “turn variables into fields to shorten helper signatures”: it widens local data into state with a larger scope, so ownership, lifetime, and concurrent access become part of the design. In Go, keep `a`, `b`, `c`, and the discriminant within one call; pass needed values to helpers or return results explicitly. Do not put request-specific data in package variables or a shared service. The [global state and lifecycle note](/en/notes/go/singletons-global-state-and-lifetime/) examines when shared state can cause races or leak between requests.

**Clojure shows lexical scope.** A single `quad` function uses `let` to calculate the discriminant and `cond` to select a branch; Martin finds this concise version clear and would not extract it further. When he assumes a larger function, he begins creating local `linear-solution` and `single-solution` functions inside `let`. They can use parameters and values from that invocation through closures instead of writing them into shared static variables. Page 279 only starts this approach; it continues in R0280. In Go, a closure can also keep a helper close to its use, but if it mutates captured data, escapes the call, or is shared among goroutines, ownership and synchronization still matter.

### Closing the closure example: extract first, then consider inlining

Page 280 completes the local functions inside `quad`: `linear-solution`, `single-solution`, and `two-solutions` sit within the same `let`, and `cond` selects one for each case. They do not receive `a`, `b`, `c`, or the discriminant again because the closures retain bindings from that invocation. Martin says this keeps the final flow concise and avoids the shared `static` variables he just tried in Java. That is his explanation of the example; in Go, a closure retains captured variables, but concurrent safety still depends on whether they belong to one call or are shared and mutated by multiple goroutines. Narrow scope makes ownership easier to see; it does not replace checking aliasing and synchronization.

In the conclusion, “Extract Till You Drop” does not become a line-count rule. Martin says function length partly reflects style—he uses 20 or 25 lines as preference examples—but emphasizes that extraction in the Video Store example exposed pricing behavior that did not belong in `Customer`. So even when you prefer larger functions, check whether one is hiding another responsibility. You can extract first to discover where code belongs, then inline selectively to reduce navigation after the boundaries are clear. But inlining also removes a name that may express a useful concept. Decide by whether readers can follow the flow and responsibility, not by counting functions or lines.

## Simple design with Kent Beck: untangle what must change

Chapter 18 credits Kent Beck for an excerpt edited and abridged from *Clean Craftsmanship*. It opens with this idea: the best design is the simplest one that supports the required features while leaving the greatest flexibility for change. “Simple” does not mean easy to write or fewest lines; it means untangled, and untangling is hard. A footnote points readers to Rich Hickey’s 2012 talk “Simplicity Made Easy.”

The most expensive tangles join high-level policy to low-level details: SQL to HTML, a framework to core values, or a report’s format to the business rules that calculate its numbers. These combinations are easy to write in one place, but a change to presentation, framework, or storage can then force a change to business policy. A simple design keeps high-level policy ignorant of implementation details so that changing a detail does not alter the policy.

Abstraction helps create this separation by amplifying what matters at one level and hiding what is irrelevant at that level. Polymorphism is one means: policy calls through an interface, and a low-level adapter or implementation fulfills it. When the interface belongs to the side that uses the policy, source-code dependencies point from details toward the high-level abstraction. This is how the chapter explains DIP; its footnote points to *Clean Architecture*. In this Go repository, keep model/DTO structs as plain data; let a use case or service own its rules and the interfaces it needs; and keep database, HTTP-client, or framework details behind concrete adapters.

### YAGNI: count the cost of a hook before adding it

In an Extreme Programming course in 1999, someone wrote “You Aren’t Gonna Need It.” Kent Beck reframed the idea as a question: “What if you aren’t going to need it?” Whenever you want to add a hook for future flexibility, count the cost of leaving it out. If omission creates tolerable inconvenience, while keeping the hook requires years of maintenance and the chance of needing it is low, it is usually better to wait for a real requirement.

This is not an instruction to ignore the future. The author says there are times when adding a hook is wise; compare both sides of the cost and benefit. A trustworthy test suite and skill at refactoring often make it cheaper to add a feature and reshape the design later than to implement, read, and maintain every extension point one might need someday. Decide based on the likelihood and cost of change, not only on the feeling that something “might be useful.”

### “Covered by tests”: testability is a form of decoupling

Kent Beck’s four principles of simple design are: covered by tests, reveals intent, minimizes duplication, and minimizes size. Martin emphasizes the first. He rejects 80% or 90% as “good enough” targets and argues that the only reasonable goal is 100% line and branch coverage. At the same time, he acknowledges that 100% can be difficult or impractical; he calls it an asymptotic goal—keep improving coverage with each check-in. His account of projects with tens of thousands of lines maintaining coverage in the very high 90s is personal experience, not a universal result.

His design rationale is that each piece of code must be separated well enough to construct and invoke it in isolation if we want to test it individually. Isolated tests therefore examine behavior and decoupling; the code must be designed to be testable. A trusted, fast suite reduces fear of change and lets us refactor when requirements outgrow the current design. Martin makes it the first principle because the other three are mostly applied through refactoring after code exists; without a sufficiently comprehensive test suite, that refactoring becomes very difficult.

Keep two kinds of claim separate. “Martin recommends moving toward 100% line/branch coverage” is his position; high coverage alone does not prove that assertions are correct or every required behavior has been checked. In practice, use coverage to find code that did not run, then inspect whether the scenarios and assertions check the contract. The [note on how far tests protect behavior](#how-far-do-tests-protect-behavior) discusses those limits.

### Reveal intent through names and structure

Martin contrasts a 1960s assembly listing, where comments had to explain nearly every line because the code revealed little about the program’s intent, with modern languages that can express code like well-written prose. His Java example is <code>RentalCalculator</code>: its type, variable, and function names show that it collects rentals and adds rental fees and renter points. Someone outside the project may not understand every rule, but can recognize the intent and algorithm’s sequence after a quick look. Good names help, but they are not the whole of expressiveness.

Code must also expose its underlying abstraction: each line, function, and module should live at a clear level in a well-defined partition that shows its responsibility. The payroll example has several rules: hourly employees are paid each Friday, with time-and-a-half after 40 hours; commissioned employees are paid on the first and third Fridays of the month with base pay and commission; salaried employees receive a fixed salary on the last day of the month. A switch or if/else chain containing all those details can hide the system’s underlying task: pay all employees on their payday. The high-level flow should say that it gets the current date, iterates over employees, and handles those due for payment; schedules, calculations, and data sources belong behind appropriate boundaries.

That is the Java example in the book. In this repository’s Go adaptation, do not put business logic such as <code>IsPayDay</code> or <code>CalculatePay</code> on a model struct. Keep employee data plain; let a service/use case orchestrate payroll, suitable policy functions calculate each pay type, and clock/repository dependencies be called through abstractions owned by the use case.

Page 377 quotes Kent Beck’s wording for the second principle: the system communicates what we intend through both code and tests. Page 378 completes the idea: a well-written test, especially an isolated and decoupled one, is an executable example of how to use the production code it checks. Together, code and tests show what each part does and how it should be called in context. A test therefore checks behavior and explains the use of an abstraction, helping other programmers understand, improve, and upgrade the system.

## Keep duplication where it has meaning

Martin recalls that before programs could call reusable subroutines, people copied snippets into notebooks for reuse. Subroutines reduced that need, even though calls consumed CPU cycles and avoiding copies then saved memory. Later, editors made copy/paste easy while memory became cheaper; in his account, many systems consequently accumulated more repeated code. This is Martin’s framing of the history, not a measurement of duplication across every era.

When two blocks express one rule and usually need to change together, keeping both makes it easy to update one and miss the other. If their only difference is context, extract the shared part into a function and pass the difference through clear arguments. The book’s example is several callers traversing a complex data structure: one traversal can accept the operation to perform as a lambda, Command, Strategy, or Template Method; the footnote points to *Design Patterns* (GoF, 1995). In Go, a callback or a small interface may be enough; introduce a pattern only when it solves a recurring change.

Similar code does not always express the same intent. Martin calls nearly identical blocks that will change for different reasons accidental duplication: leave them separate so they can evolve independently as requirements diverge. His footnote connects this point to SRP in Chapter 19. Real duplication has convergent intent; accidental duplication has divergent intent. Finding the boundary requires understanding who owns each rule and why it changes, not just comparing text. That is why the author ranks duplication third, after tests and expression, with size reduction last; refactoring to unify genuine repetition needs a solid test suite to reveal changed behavior.

### Find copies of the same concept

Langr stresses removing duplicate implementations of one concept, not creating an abstraction every time two lines look alike. Replacing concrete details with a shared function or module can improve concision, clarity, confirmability, and cohesion together. But if two fragments only happen to share a few lines, forcing them into one abstraction can make independent policies change together.

Duplication makes readers scan and search more code, increases test work, requires maintainers to find every change point, and creates a risk of missing one. When copies begin to diverge, we must decide whether each difference is intentional or a defect; a defect in shared code can also spread to every use. Langr recounts an operating-room scheduling system where the same five lines of Java date handling appeared in more than fifty places, making a move to a modern library costly. He also estimates that rampant duplication had made some systems two or three times larger; these are the author’s experience and anecdotes, not measurements that apply to every codebase.

His process is to find a clump of details representing one concept, extract a function, inspect the new function on its own to see whether it has a clear responsibility, and move it to another module if that improves cohesion. Once a module has a name and readers know it exists, related behavior becomes easier to recognize and place together. In Go, start with a named function; add a package or interface only when the boundary has a real owner and helps related changes move together.

The final principle is to minimize size: after tests pass, code reveals its intent, and real duplication has been handled, ask whether the number of modules, classes, functions, or lines can be reduced. Beck and Martin order the principles as tests first, expression next, duplication third, and size last. Reduce size only when doing so does not compromise test coverage or expression. Fewer lines alone do not prove a simpler design.

## Continuous design: keep the next change understandable

Chapter 21, written by Jeff Langr, treats design as both a plan for building software and the form and functionality the system currently has. User goals become behaviors; code and configuration implement the decisions behind those behaviors. Design therefore does not end after an early project-planning session. Every new behavior and every code change alters the current design, even when the change is small.

A Czech flash-card system might begin with the goal of presenting random noun cards. The team must decide how to retrieve words, ask questions, collect answers, and handle mistakes; several product flows could support the same goal. It might repeat a question until the learner gets it right, offer a hint after each mistake, or replace multiple-choice questions with fill-in-the-blank prompts as the learner improves. These flows serve the same broad goal but create different behaviors. There are even more choices in how modules, functions, variables, and expressions implement that flow. Together, those choices form the current design. A change may work today yet make the next one harder: code takes longer to find, the places that need edits are unclear, old behavior is easier to break, or tests are difficult to write. The aim is not to predict every future requirement; it is to avoid increasing tomorrow’s change cost without a good reason.

### The four Cs are questions, not a score

Langr proposes four lenses for reviewing a change. **Clarity** asks whether the programmer’s intent is stated plainly. **Conciseness** asks whether that intent is expressed with the minimum reasonable amount of code. **Confirmability** asks whether each behavior is easy to test, with tests both checking and recording the behavioral choices. **Cohesion** asks whether the elements inside a module truly relate to one another. These are the author’s memorable formulation alongside SOLID, code smells, patterns, and other design principles.

Langr calls the set **YADP — Yet Another Design Perspective**, an additional viewpoint alongside SOLID, code smells, and patterns. The four considerations can support one another or pull in different directions. Extracting a transformation into a named function may add lines while making the main flow easier to read; compressing too aggressively can hide intent. A tiny helper is not automatically useful if readers must jump among many places to reconnect the flow. Use the Cs to consider the trade-offs in the change at hand, not to calculate a score or maximize one criterion in isolation.

### Edit after the code works

The author treats getting code to work as the first step, not the finish line. We will return to it to adjust a rule, answer a teammate’s question, or add related behavior. Langr rejects “if it ain’t broke, don’t fix it”: code may still run yet be broken in the sense that teammates cannot quickly understand it and make a safe next change. Fear of editing is a quality smell. That does not justify blind cleanup; behavioral tests help reveal whether a small edit broke behavior that already worked. If a passage only makes sense after tracing every detail, each return costs time. Langr compares this to writing: after putting ideas on paper, edit them so another person can read them more quickly.

The original `retrieveWords` combines several jobs: choosing `word` or `words`, quoting and joining the word list in a loop, building a prompt, sending it, slicing JSON out of the response, and parsing it. A later version gives distinct transformations names—`pluralizeIfMany`, `joinQuoted`, and `sliceJSONArrayFrom`—so `retrieveWords` shows the main flow: build the prompt, call the service, extract JSON, and parse it. The author argues that readers can understand this version sooner because function names explain the details while the main function states policy at a higher level. His estimate of about fifteen seconds for the new version versus half a minute to a couple of minutes for the old one is an illustration, not a performance benchmark or a user study.

In Go, extract a transformation when it has a clear domain name and that name helps explain its purpose. Keep a function in its module when the responsibility still belongs there; move it only when doing so improves cohesion and helps readers find the code. Use `strings.Join` when the values are already strings; when each element needs transformation, a `range` loop with a result slice or builder may be clearer. Do not translate JavaScript’s `map`/`join` literally when a familiar Go form better explains the flow. Short functions are not the goal by themselves: too many unnamed-in-meaning steps also tire the reader.

Langr’s quick steps are to extract implementation detail from multipurpose functions into concise, named functions; move functions to another module when that increases cohesion; use clear declarations instead of comments that merely restate the code; and write tests as executable documentation for behavioral intent. In practice, a name cannot replace a comment that explains a reason, limit, or contract that is hard to infer from code. The point is to avoid comments that merely repeat a good name and quickly become stale.

The author also warns against mistaking a familiar-looking expression for a correct one. The JavaScript loop `for (let i = 0; i <= words.length; i++)` is likely a defect because `words.length` is outside the array’s valid indexes; the condition should use `<`, not `<=`. In Go, `range` often avoids this off-by-one form; when an index is needed, keep the condition `i < len(words)` and check both an empty slice and the final element. The book’s `map(...).join(...)` pipeline declares the result to create; a manual loop must manage the index, separators, and temporary string. Prefer the declarative form when it truly makes intent clearer, and an explicit loop when the transformation logic needs to be visible. Both need behavioral tests, especially for boundaries and empty input.

### Keep pipelines readable instead of minimizing tokens

A pipeline with many short lambdas can still make readers inspect each transformation to understand the whole flow. Langr names them hasTitle, highlyRated, byPrice, and categoryAndTitle; the main code now reads as filtering books with titles, filtering high ratings, sorting by price, projecting the needed data, and taking the first result for each category. Clear names let readers skip implementation details until they need to change them. If a helper must be opened before its purpose is apparent, extraction has not yet improved clarity. Langr also notes that some pipeline helpers might belong in a book module rather than next to the caller; choose the package by cohesion and where readers expect to find that responsibility.

The author considers slice(0, 1) as a way to preserve an empty result when no book matches, then suggests a firstOrDefault helper if the idiom becomes confusing. One detail needs precise reading: JavaScript slice(0, 1) returns a new array containing up to one element; it does not return a single element. If we replace it with a function that returns one book or a default value, we must state the result type and the meaning of “no result.” That changes the contract, not just the spelling of an idiom.

Conciseness does not mean using the fewest possible tokens. Very short code can hide reasoning; on the other hand, statements, temporary variables, and comments that repeat every calculation can lengthen the path through the code. The author lists deliberate obfuscation after development for compression or security, and challenge or entertainment such as IOCCC, as exceptions; this is his list, not a recommendation to write obscure Go. The first generateCard example puts adjective and noun selection, singular/plural, grammatical case, form lookup, and prompt construction into one sequential function. Its variable names are understandable, yet readers still have to assemble the statements into larger behaviors. The later version uses generateRandomCardData, selectNoun, selectAdjective, and formatCard, so the main function tells the policy: choose data, find the answer, format the card. Langr recommends watching teammates read the code to find a balance between clarity and concision; this is qualitative feedback, not a line-count optimization rule.

A further pass groups related values into phrase (the chosen adjective and noun) and caseAgreement (number and grammatical case). generateCard then passes fewer arguments and no longer carries a loose collection of local variables. selectAdjective receives gender directly because the noun’s gender is the value it needs to look up the adjective; passing the entire noun object creates a broader dependency than necessary. In Go, a plain-data struct can group values that form one concept; do not add a struct merely to hide a long function signature, and do not move business methods onto a model. The book assumes the adjective and noun lists are non-empty: randomInt(0) followed by indexing cannot produce a valid element. A Go version must define the empty-slice behavior, such as returning an error, instead of hiding it inside random selection.

The author considers the individual statements in the first generateCard version clear enough to remove comments that explain them. Treat this as a choice for that listing: comments that restate randomInt or pluralizeIf add little, but comments about business rationale, invariants, or limits that are hard to infer can still help. Likewise, tests can be executable examples of behavior and illustrate input; they are not the only place to document data shapes. In Go, type declarations describe the data shape, while tests should check behavior and the boundary cases required by the contract.

### Use idioms to remove clutter without hiding intent

On pp.450–451, Langr suggests returning a boolean expression directly instead of an `if/else` whose only purpose is to return `true` or `false`, and removing an `else` after a branch has already returned. He treats a ternary as an idiom that may become familiar after a few readings, while acknowledging that its use can be a matter of taste. This is advice about his JavaScript examples, not a rule that fewer lines are always better. Go has no ternary operator; every `if` uses braces, and `gofmt` keeps formatting consistent. We can return a boolean expression directly and use an early return to avoid `else`, as long as the flow remains clear:

```go
func hasTitle(book Book) bool {
    return book.Title != ""
}

func pluralizeIf(word string, plural bool) string {
    if plural {
        return word + "s"
    }
    return word
}
```

`book.Title != ""` is correct only if the contract defines an empty string as “no title”; it is not equivalent to JavaScript’s `null` check. If “no value” and “an empty string” must be distinct, the data type and contract need to represent both states. Likewise, an idiom is not automatically clear the first time: a team should choose forms familiar enough that readers do not have to decode them.

### Fast tests make change less of a guess

Langr treats confirmability as a condition for continuous design. A small, fast unit-test suite can quickly show when a refactor breaks a recorded behavior, but it does not replace tests at broader levels. End-to-end, performance, load, and contract tests answer different questions and often cost more or give slower feedback. Unit tests also cannot guarantee that every case was considered; choose behaviors and boundaries that belong to the contract.

The author recounts a high-performance C++ system where shipping a defective variant of existing behavior could cost millions of dollars per minute. Afraid to touch working code, developers copied entire member functions over 100 lines long and changed the copies instead of the original; duplication and costs grew. This is an anecdote used to show how fear of change can create duplication, not evidence that every lack of tests causes the same level of damage.

### Separate responsibilities so tests and changes stay manageable

The `postCheckoutTotal` example on pp.452–455 receives a request/response, retrieves a checkout, decides discounts based on membership and exempt items, calculates totals and savings, rounds amounts, formats receipt lines, and sends the response. A small rule change can affect calculation, formatting, HTTP status, and side-effect order at once; that makes it hard to enumerate tests and locate a failure. The author says covering every nuance could take hours and still miss a case—an estimate for this example, not an effort formula.

The refactor is introduced as work in progress: the handler retrieves the checkout, handles the missing case, calls `createReceipt`, and sends the result. Response helpers group status and body handling; the `receipt.js` module contains separately named formatting and calculation functions that can be tested on their own. Langr proposes a couple of end-to-end tests for the main flow and unit tests for the smaller receipt behaviors. In Go, keep the handler/use case at the orchestration boundary, put rules in an appropriate service or policy, and keep models as plain data. Start tests from the behavior owned by the top layer, then add a lower-level test for complex logic that is hard to reach from above; a helper does not need a test merely because it was extracted.

The listings use JavaScript floating-point values and multiply/round to two decimal places; do not copy that money arithmetic directly into Go. Choose a money representation and rounding points that match the business contract—such as integer minor units or a deliberate decimal type—then check boundaries such as multi-item totals, discounts, exempt items, and rounding. The p.455 comment “send total saved instead” also does not fully match the body that sends both `total` and `totalSaved`; treat the example as a work in progress, not a final contract. The receipt module listing continues beyond p.456 and will be checked in the next block.

### Separate calculation from receipt formatting

Page 457 completes `createReceiptMessages` and `createReceipt`: `receipt.js` receives a checkout and calculated totals, then builds item lines, discount lines, the total, and the savings line. On p.458, the author says `postCheckoutTotal` now mainly orchestrates the response; receipt assembly and totals belong to `receipt.js`, while `checkout-model.js` contains calculations. This is cohesion by responsibility: a change to money rules need not trace string padding, and a formatting change need not alter the HTTP flow. Langr also notes that `round2` and `formatAmount` could be moved again and tested alone. That is not a requirement to turn every helper into a package; stop when the boundary makes changes easier to locate and behavior easier to confirm.

The p.458 listing spells JavaScript `Else` with a capital E; the syntax must be lowercase `else`. The listing cannot be copied verbatim and treated as runnable code. It is another reason to inspect examples as material to verify rather than assume every printed line is correct.

### Test behavior before refining the structure

The `calculateTotal` tests on pp.459–461 cover an empty checkout, one undiscounted item, a member’s discount on an eligible item, an exempt item, and a mix of exempt and discounted items. One test is named “does not discount item when no member attached,” but its fixture sets `exempt: true`. Since that item is ineligible for a discount anyway, a result of 100 does not confirm the “no member means no discount” rule. To test what the name claims, use an item with `exempt: false` and omit `member`; the test name and input should point to the same behavior.

With tests in place, the listing extracts `memberDiscountPct`, `shouldApplyDiscount`, and `calculateDiscountedPrice`, then sums discountable and non-discountable items separately. The flow makes intent more visible, but `calculateTotal` filters/traverses the items twice. The author notes that this function gains lines, while the whole module loses a few after similar changes to the other calculations. This cannot be decided by line count alone: consider cohesion, readability, tests, number of passes, and the collection’s actual cost. If performance is part of the contract, measure a representative workload before choosing multiple passes or one pass.

Pages 462–463 continue the coverage debate. Langr argues against mandates such as “at least 75%” or “80%” because a team may optimize the number instead of testing meaningful decisions. He says tests written later are harder when code lacks clarity, cohesion, concision, or has deep dependency chains; tests written with a behavior can be named after that behavior and show how to use it. However, “75% coverage means one quarter of the system lacks unit tests” is his framing of the risk, not a mathematical implication: line coverage measures executed lines, not the number of behaviors checked. Preserve the difference within the book as well: Martin in Chapter 18 treats very high coverage as a design aim, while Langr here rejects mandates and says the number is not the goal. A safe application is to use coverage as a signal for code that has not run, then judge quality by whether tests check the behaviors and boundaries in the contract.

### Cohesion groups work that changes for the same reason

On p.463, Langr introduces `words.js` for a Czech flash-card application. The module holds a local vocabulary store and operations to read, clear, and load definitions; `addWord` skips a word already present, otherwise calls an external service for a definition and stores the result. `definition` and `allDefinitions` read the stored data. The design question is that the module both owns the definition store and coordinates remote lookup: whether that is cohesive depends on whether both belong to the “manage vocabulary” capability and change together. The tests begun on p.464 continue on pp.465–466: adding a new word calls the service and stores its definition; an existing word does not call the service again; adding multiple words leaves both in the store. The fixtures use Czech forms for “orange” and “dog.” These are the behaviors the tests show, not evidence for every error case or concurrent scenario.

When adapting the idea to Go, keep the definition model as plain data; let a service/use case coordinate lookup, and pass the external client across an appropriate boundary. If the package-local store is read and written by multiple goroutines, synchronize it or make ownership explicit; the book’s single-threaded JavaScript example does not settle concurrency for a Go version.



### Chapter 11: exchange rates show that `Portfolio` has too many responsibilities

In Chapter 3, `Portfolio` appears to hold several `Money` values and calculate their total. Across the currency-conversion chapters, it gradually learns about the exchange-rate table, how to build keys such as `EUR->USD`, how to multiply amounts, and how to report a missing rate. Chapter 11 treats this growth as new information about the domain: conversion does not share the same responsibility as collecting amounts. The book chooses `Bank` as the name for the new entity; a real domain might instead have a bank, exchange, or quote provider, depending on what actually exists.

This is domain-driven design as a learning process: new understanding of the business can reveal a missing concept or boundary, and the design changes to reflect it. The book points to Eric Evans’s work as a foundational reference for this approach. Here, a concrete warning sign is that `Portfolio` repeatedly joins `from` and `to` into a rate key. When callers must know an internal representation like that, an abstraction is exposing a detail it should manage; the chapter calls this a *leaky abstraction*. Moving the map, key construction, and conversion into `Bank` lets `Portfolio` ask for a conversion without knowing how the rate is stored.

In Figure 11-1, `Portfolio` holds a list of `Money`, while `Bank` holds directed exchange rates, converts one `Money` value to a target currency, and reports when a pair is missing. `Bank` also becomes the only place that builds the key from two currencies, so `Portfolio` no longer needs to know the `EUR->USD` representation. Bringing the rate data and conversion operation behind one boundary makes ownership of that policy visible; it does not mean every application should use the name `Bank` or reproduce the book’s class diagram.

The dependency arrow in the figure is implemented as method injection: `Evaluate` receives `Bank` as a parameter. Dependency injection separates where a dependency is created or selected from the code that uses it; the book also names constructor injection and property injection. In this example, the caller passes `Bank` to the operation that needs it, without a container or DI framework. In this repository’s Go adaptation, keep `Money`, `Portfolio`, and `ExchangeRate` as plain structs. Put addition and conversion rules in a service/use case; pass its dependency through a function argument or a small consumer-owned interface. Choose the wiring based on actual lifetime and use, rather than adding an interface or framework just to match the diagram.

#### A new test reveals the dependency contract

The book’s new test creates a `Bank`, adds the rate `EUR->USD = 1.2`, and asks to convert `EUR 10` into `USD 12`. At first the test calls names that do not exist yet—`NewBank`, `AddExchangeRate`, and `Convert`; the compile error exposes the surface to build, and the next run checks behavior. `Convert` returns a `Money` and an `error` because the domain operation changes one money value into another and needs to describe a failed conversion; this is a domain contract, not merely a numeric multiplication. The implementation uses a map keyed by the ordered pair `from->to`, leaves the amount unchanged when both currencies match, multiplies by the rate when the pair exists, and returns an error when it does not. A forward rate does not imply a reverse rate: `EUR->USD` does not prove that `USD->EUR` is its exact reciprocal, especially when rounding or fees apply.

A follow-up test requires a missing `EUR->Kalganid` pair to produce an error naming that pair and no `Money` that could be mistaken for a result. The book changes the first result from `Money` to `*Money`, so the earlier successful-conversion test must also dereference its pointer. This is important feedback about the result contract and every existing caller. In Go, a pointer is not the only option: a function can return `(Money, error)` and define that the caller uses `Money` only when `err == nil`. The zero value `Money{}` may itself be valid data, so it cannot identify failure by itself; callers must not use the result when an error is present.

#### A typed nil inside an interface is not nil

The listing also reveals a subtle failure when a test helper accepts `interface{}`. Passing `(*Money)(nil)` into an interface preserves the dynamic type `*Money` even though the pointer value inside is nil:

```go
var converted *Money
var result any = converted

fmt.Println(converted == nil) // true
fmt.Println(result == nil)    // false
```

Therefore `assertNil(t, any)` cannot detect every typed nil by checking only `actual == nil`. The book uses `reflect.ValueOf(actual).IsNil()`; this generic approach must also ensure the dynamic type is one for which `IsNil` is valid, or reflection can panic. In an ordinary Go test, check a typed pointer directly or use an assertion suited to the result type; do not add reflection just to generalize a small helper. The [Go interfaces note](/en/notes/go/interfaces/) explains the interface’s dynamic type/value pair; the [error-handling note](/en/notes/go/errors/) applies the same mechanism to an `error` containing a typed nil.

#### Separating Bank also centralizes key construction and errors

The next part of the chapter implements the Bank idea in JavaScript. `addExchangeRate` builds an ordered key from the source and target currencies; `convert` looks up that exact pair, returns a new `Money` even when both currencies match, and throws an error containing the missing key. Returning a new object avoids accidentally changing the input object—an important detail in this JavaScript example because objects are passed by reference. When transferring the idea to Go, do not copy that language-specific explanation wholesale: a `Money` struct is passed by value when no pointer is used, while maps, slices, and pointers can still share state. The contract should say whether the service may mutate its input; this conversion does not need to change the original amount.

In the Go listing on p.170, `Portfolio.Evaluate` receives `Bank`, adds amounts from successful conversions, and collects the error message from each failed item. If there are no failures, it returns `*Money` with `nil`; if one or more pairs are missing, it returns a nil pointer with one aggregated error listing them. The test on p.172 checks all three missing rates and confirms that there is no Money result. The later JavaScript listing expresses the same intent: return the total only when no conversion failed, otherwise report every missing pair in one error. This lets the caller fix all missing rates instead of discovering them one at a time over repeated runs. That is the behavior of the example’s pure calculation; if this aggregation pattern is transferred to a use case with side effects, define separately whether earlier operations remain or must be rolled back.

Changing the signature from `evaluate(currency)` to `evaluate(bank, currency)` also requires every caller to provide the new dependency. Figure 11-2 shows that JavaScript does not check the number of arguments: an old call can assign the currency string to `bank`, leave `currency` as `undefined`, and fail only when the code calls `bank.convert`. Go gives different feedback: a typed function signature makes a missing argument or wrong type a compile-time error. That is useful when a contract changes, but callers still need deliberate updates and behavior checks; successful compilation does not prove the calculation is correct. The same principle remains: dependency and structure changes should reveal the affected call sites, while tests confirm the result callers observe.

#### The same contract in JavaScript and Python, with different language feedback

In the JavaScript test on p.177, a regular callback passed to `assert.throws` makes `this` refer to the callback’s nearest object rather than the test case holding `bank`. The author shows that the test could copy `this.bank` into a local variable, but chooses an arrow function because it keeps `this` from the surrounding scope; the test turns green and the old `convert` method in `Portfolio` is removed. This is JavaScript receiver behavior in the example, not syntax Go should imitate.

The Python section repeats the contract in another language. The first test calls a Bank that does not yet exist to convert EUR 10 into USD 12; the implementation creates a dictionary of directed rates, returns a new `Money` for same-currency or successful conversion, and initially raises a generic error when a pair is missing. A new test requires an error naming `EUR->Kalganid`; after the test goes red because it sees only `Failed`, Bank uses its constructed key to report the exact pair. `Portfolio.evaluate(self, bank, currency)` then delegates each conversion, sums successful items, and collects failures. It reports every missing pair if any conversion fails, otherwise it returns the total. When the signature changes but old tests still call `evaluate(currency)`, Python assigns arguments by position: the currency string goes into `bank`, while `currency` is missing. Figure 11-3 illustrates left-to-right positional binding; Go instead reports the missing argument at compile time.

To avoid rebuilding Bank in every Python test, the book puts it in the test case’s `setUp()`, seeds EUR → USD = 1.2 and USD → KRW = 1100, then updates callers to use `self.bank`. Once the tests are green, the old `__convert` implementation is removed. This slice shows that dependency injection requires every caller to declare its rate source, while shared fixtures help only when each test receives isolated state. Python’s `setUp()` mechanism is not a Go test-organization prescription; W060 explains how to transfer the idea with a helper that creates a fresh Go fixture.

#### Chapter 11 closes with rate updates still open

In “Where We Are” on p.183, the book treats separating Bank from Portfolio and improving rate-error handling as complete. One behavior remains on the checklist: **allow existing exchange rates to be changed**. Bank now illustrates adding a rate and using it during evaluation, but updating a rate is the next feature; the new abstraction alone does not mean that behavior has been implemented. The page also gives a local commit command and points to the example repository’s `chap11` branch; these describe the author’s code, not instructions to run commands on this repository.

The design lesson is to separate responsibility in response to new domain understanding, then keep observable tests running after each structural change. The tests protect the stated behaviors—convert a pair with a rate, preserve same-currency amounts, report a missing rate, and return no usable result on failure—but do not prove every rate, reverse direction, rounding rule, overflow case, or rate update. W060 follows the TDD cadence and signature changes in more detail; this section focuses on responsibility boundaries and dependency cost.

### A cohesion failure reveals a boundary worth separating

On p.466, the first example’s report card gives clarity, confirmability, and concision a “pass,” but cohesion a “fail.” The issue is not function length: `words.js` manages word definitions and also embeds their JavaScript-object storage. Replacing that object with real persistence would require editing much of the module. The author relates this to SRP: cohesion asks whether a module’s parts serve the same purpose; SRP asks whether a module has one primary reason to change. They are close, but cohesion describes how well the parts fit together, while SRP emphasizes change forces and responsibility.

The refactor on pp.466–467 moves storage operations behind a `Data` abstraction: `words.js` calls `containsKey`, `add`, `get`, `allValues`, and `deleteAll`; the object detail lives in `database.js`. Replacing an object with a list or database can then require changing only the implementation if the contract stays stable. The claim that “the words module will not be impacted” depends on that assumption: if a new store brings errors, latency, transactions, or different consistency requirements, the interface and caller’s error handling may also need to change. Also, the listing’s `containsKey` returns `data[key]`, so it relies on truthiness. That works for the definition objects in this example, but is not a general contract for distinguishing a missing key from a stored falsy value. A real interface should state existence and storage-error behavior explicitly.

In Go, a use case can own a small interface such as `DefinitionStore`, implemented by an adapter backed by a map, file, or database. Keep the definition model as data; put `AddWord` in a service/use case and pass the lookup client as a dependency. If multiple goroutines may call it, a shared map needs synchronization; two concurrent `AddWord` calls can both check before lookup and issue duplicate requests. Choose ownership, locking, or duplicate-request suppression based on the guarantee actually needed. A database and API client may also return errors, accept a context, and support cancellation, so do not copy the example’s simple synchronous signatures into production without specifying those contracts.

### Design continues from planning through delivery

“When Else Do We Design?” begins on p.467, which is the correct start for TOC locator 0086. Langr answers that design also happens while shaping a product, estimating, preparing work, and slicing behavior—not only while writing code.

At first, a team identifies new user capabilities, reviews summary views of the current design, and sketches possible changes. An estimate for a feature that may take weeks or months depends on both its size and how much the current design resists it. If the estimate exposes a high cost, the team may trim scope and revise the design and estimate; before implementation, larger work is sliced into pieces deliverable in hours or days. These are planning estimates used to make decisions, not exact architectural guarantees.

When work is ready, ask for product details and revisit assumptions in the existing code. A “bell or whistle” that seems small to a user may be difficult to fit into the design; the system may also have changed since the estimate. The Czecher adverb example is first divided into adding one adverb, bulk-loading a CSV, and creating example cards; then the first slice is split into prompt text, persistence, and card-building changes. Slicing also checks whether the proposed pieces fit the design boundaries that exist.

While working, each test describes a behavior and gives an example of how a client uses the system. We write code to realize the behavior, run the test, revise code or design until it passes, then edit for clarity, concision, and cohesion before moving to the next behavior. Langr describes delivery after every behavior has a test and all tests pass. This is the chapter’s continuous-design workflow; tests still need to reflect the actual contract, and security, integration, or operational checks may be needed beyond the unit-test example. The chapter ends on p.469 with “design is omnipresent”; Chapter 22 begins separately on p.470.

## Use design criteria as lenses, not as a formula

Chapter 18 of *Clean Code* uses tests, expression of intent, duplication, and size as four principles of simple design. Chapter 21 adds clarity, concision, confirmability, and cohesion to help us inspect code while changing it. The views complement one another: tests and duplication help assess how a design behaves and changes; the four Cs focus attention on understanding, verification, and responsibility boundaries. Neither set replaces understanding requirements and architectural principles.


At the chapter’s end, Martin does not claim these four criteria guarantee that a program will satisfy OCP or SRP; he says he is not sure. What he is confident about is that learning design principles such as SOLID makes it easier to create well-partitioned, simple designs. The four criteria are therefore a practical guide, not a proof that replaces understanding architectural principles.

At the start of the Chapter 3 conference-room example, `Statement.rent` handles several decisions in one function. The author says the requirements arrived gradually: one small room became multiple room types; then the system added projectors, untaxed coffee, a full-week rental discount, and conditional free cookies. Each addition made the function know more about prices, discount eligibility, taxes, and bonuses. In the first cleanup pass, he extracts unit-price lookup, price calculation, and tax calculation into named functions, so `rent` shows the sequence instead of containing every formula. On p.69 he says this adds names and places for responsibility, not more executable work in the flow; the structure leaves room for expected growth. This is a Java example of a deliberate extraction, not an instruction to create a Go package or interface for every function. The package-level question of who owns a change is explored in the [cohesion and packages note](/en/notes/go/packages-cohesion-and-dependencies/). At the end of p.69, Martin begins another experiment with Grok 3 and says its first solution is nearly identical to his; the comparison continues beyond this block.

On page 94, Martin says the room-rental tests were written before the refactor and kept passing at every step. Some production changes required test edits, but he minimized them by keeping test details separate from production details. This is an example of using tests for feedback during refactoring without tying them too closely to how implementations are assembled. Passing tests only confirms that the existing assertions still pass; it does not prove the suite is complete or replace checking behavior against the requirement.

The YAGNI heuristic reminds us not to add abstractions for future requirements without evidence. On the other hand, if the current change repeats a decision in several places, a small abstraction may reduce a real risk. A pattern is also a solution used for a recurring problem in a particular context and set of forces; it is not a rule to apply to every handler. Before adding Strategy, Factory, or another pattern, identify the recurring change it would make easier and the new cost it introduces. If a clear `switch` works better, keep it.

### Use a catalog to check whether a pattern fits

“A solution to a problem in a context” is a useful shorthand, but those three words are not enough to identify a pattern. The context should be a situation that can recur; the problem includes a goal and constraints; and the solution should be a reusable design that balances them. The chapter uses locked keys in a car as an example: the goal is getting to work on time, while time, distance, and cost are constraints. Breaking a window may solve that one incident, but it is hard to reuse and its cost may outweigh the goal. A story containing “context, problem, solution” does not automatically describe a design pattern.

Pattern authors often call the goals and constraints pulling a design in different directions **forces**. A useful pattern balances those forces; it does not make them disappear. When reading a catalog, use each section to test a candidate rather than selecting a pattern because its name sounds familiar:

| Part of a pattern description | Question to ask before applying it |
| --- | --- |
| Name and classification | Which solution are we discussing, and where do related patterns fit? |
| Intent, motivation, and applicability | What goal does it address, in which situation, and does it match our recurring problem? |
| Structure, participants, and collaborations | Which roles take part, how do they depend on one another, and which decision is separated? |
| Consequences | What benefit do we gain, and what costs, constraints, or complexity do we add? |
| Implementation, sample code, known uses, and related patterns | What implementation pitfalls exist, where has it been used, and how does the nearest alternative differ? |

The GoF catalog contains 23 foundational object-oriented patterns; other catalogs cover domains such as enterprise systems, distributed computing, and business systems. A catalog is a map for learning and comparison, not an automatic selector. First learn the relationships among patterns. For a concrete need, read intent, motivation, and applicability; inspect consequences to understand the trade-offs; study structure and roles before implementation details; then compare known uses and related patterns. Moving from “why use it” to “how to implement it” helps avoid choosing a pattern only because its diagram or code looks familiar.

A catalog also suggests how a team can record its own experience. Patterns are recognized from experience, not invented as arbitrary abstractions before a problem appears. Before proposing a new name, study existing catalogs: many solutions that seem new are variants of familiar patterns. When a solution to a recurring problem has enough evidence, describe it with a name, intent, motivation, applicability, roles, collaborations, consequences, implementation guidance, known uses, and related patterns. Let others try it, collect feedback, and refine the description until they can understand it, apply it, and recognize its limits.

The chapter calls the **Rule of Three** a useful criterion: a solution should have been used successfully in three real-world situations before it qualifies as a pattern. Read this as a filter against naming a one-off solution, not as a mathematical proof or a universal law for every domain. A narrowly scoped pattern may still help a specialized field; the questions are whether it truly recurs and whether its description is clear enough for others to use.

Catalogs commonly use three purpose-based groups: **Creational** patterns address object creation and decoupling clients from concrete classes; **Behavioral** patterns focus on object interaction and responsibility; **Structural** patterns describe composing classes/objects into larger structures. This is a map for narrowing a search, not three sealed boxes: a pattern may seem to fit more than one group, and another catalog may add subcategories. A second axis distinguishes class patterns, whose inheritance relationships are fixed at compile time, from object patterns, which mostly compose objects at runtime for greater flexibility. The [OOP note](/en/notes/fundamentals/oop/) records both classifications and GoF examples; choose by purpose and mechanism rather than treating a label as a hard rule.

When translating an object-oriented pattern into Go, keep the problem, forces, and responsibilities, then express them with functions, data types, and interfaces where they help. Do not create a GoF class for every struct or add interfaces merely to match a diagram. If the team uses a variant, document how it differs from the familiar description so readers do not assume guarantees it does not provide. Then compare it with a simpler option: if the pattern does not make a recurring change easier to understand or provide useful shared vocabulary, do not keep it just because the catalog names it.


### Let patterns emerge from a real need

Start from the goal and the simplest solution that handles it. As p.625 puts it, patterns are accumulated experience for recurring problems, not mandatory shapes: extend when practice calls for it, avoid hypothetical generality, prefer simplicity, and adapt the pattern to the problem. A clear `switch` may be best when there are only a few stable branches. If a real requirement makes several places change the same policy, or refactoring reveals repeated state-dependent branches that can drift apart, that is a signal to consult the catalog and consider Strategy, State, or Factory. A signal is not a conclusion: check the context, constraints, applicability, and consequences.

Patterns can also emerge during refactoring, when we change structure while preserving behavior. A group of `if` statements that handles state transitions may suggest State; several dependent classes used to create one product may suggest Factory. But if the change exists only on a hypothetical roadmap, wait until the need is real. If the current pattern adds classes, objects, call layers, or cost that the problem does not need, we can remove it and keep the simpler solution. More classes added “to match the pattern” do not make a design better by themselves.

The chapter uses three images to remind readers how pattern knowledge can be applied: a beginner may use many patterns to practice recognition; someone who has learned more patterns may start seeing them everywhere and force problems into those shapes; a more experienced designer starts from principles, chooses a simple solution, and recognizes a pattern when it truly fits. These are teaching metaphors, not mandatory career stages. The point is not to let pattern vocabulary replace understanding the problem.

**Check yourself:** a team is building a simple endpoint with two states and a short `switch`. The product roadmap says that more states might be added next year. Should the team build a State pattern today?

**Not yet.** A possible future requirement does not tell us what the transitions will be or which abstraction will help. Keep the `switch` if it expresses the current rule clearly. When a real change forces several places to be updated or states gain distinct behavior and transitions, revisit the catalog, compare the costs, and refactor without changing the behavior users already depend on.

### Use patterns as a shared vocabulary

A pattern name lets a team discuss one way to organize a design without retelling the whole structure every time. That value does not come from dropping pattern names into every meeting; listeners still need the problem and the reason for the choice. When a pattern genuinely helps explain a design, use it in a review, a developer conversation, architecture documentation, code names/comments, or a technical community. These five settings grow a shared vocabulary so others can understand intent, compare options, and continue the discussion.

A class named `Observer` does not prove that the code follows the Observer contract; likewise, a comment calling a struct a `Factory` does not replace its actual behavior. Use the pattern name to begin the explanation, then state the context, participants, collaboration, and trade-offs of this implementation. That gives the team the benefit of shared vocabulary without mistaking a label for a technical guarantee.


### Patterns have habitats beyond the GoF catalog

GoF is an important catalog, not the whole world of patterns. The chapter traces pattern thinking to building architecture: Christopher Alexander studied recurring solutions in houses, towns, and cities, and that work inspired the recognition of similar solutions in software. GoF—Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides—brought a foundational catalog to object-oriented software; the chapter does not say they invented every pattern. It also names Ward Cunningham, Kent Beck, Jim Coplien, Grady Booch, Bruce Anderson, Richard Gabriel, Doug Lea, Peter Coad, and Doug Schmidt as people who continued to contribute to the community. A note on this page commemorates John Vlissides, who died in 2005.

In its “Patterns Zoo,” the book groups patterns by different domains and scales. These groups answer “in what habitat does this pattern apply?” That differs from Creational/Behavioral/Structural, which classify a pattern by purpose:

| Habitat | Common concern | Example or context in the chapter |
| --- | --- | --- |
| Building architecture | Organizing houses, buildings, and towns. | This is where pattern thinking began before software. |
| Application architecture | Organizing system-level architecture. | Multitier systems; the chapter calls MVC an application pattern. |
| Domain-specific | Problems tied to a particular kind of system. | Concurrent, real-time, and enterprise computing. |
| Business process | How businesses, customers, and data interact to make and communicate decisions. | Cross-business processes and decision communication. |
| Organizational | Structures and practices among people who build software. | A development team or customer-support team. |
| User-interface design | Designing interactive software. | Games, GUI builders, and producers. |

Do not treat these habitats as a complete hierarchy or mutually exclusive boxes. A pattern may address more than one level; the key is to describe the context, forces, and scale it targets. The chapter points readers to two works by Christopher Alexander—*The Timeless Way of Building* and *A Pattern Language*—then separately to the GoF’s *Design Patterns* (1995), the foundational catalog on which *Head First Design Patterns* builds. Page 627 names the Portland Patterns Repository, a pattern wiki run by Ward Cunningham; the Hillside Group, with articles, books, mailing lists, and tools; and O’Reilly Online Learning, with books, courses, and live teaching. It also lists PLoP, OOPSLA (which the edition says had become part of SPLASH), and search and discussion services such as Google, Stack Overflow, and Quora. These are pointers from the edition, not a guarantee that every site or event is still active; check current status and quality before relying on them.

The pattern-matching exercise on p.612 has its complete answer key on p.634. The pairings and short descriptions are in the [OOP note](/en/notes/fundamentals/oop/); the dedicated pattern notes explain each mechanism and its limits in more depth.

### Document anti-patterns so others can avoid repeating them

An **anti-pattern** documents a solution that looks attractive at first but tends to produce a bad result when applied. Recording it helps because the same poor choice can recur across teams; explaining the cause can help the next person recognize the temptation before investing in it. A useful description says why the approach is attractive, why it causes trouble in the long run, and what alternative may work better. Anti-pattern catalogs can also focus on software development, object-oriented design, organizations, or a specialized domain.

**Golden Hammer** shows how a familiar tool can replace the question of fit. A team must choose technology for a new system, believes exactly one technology should dominate the architecture, and knows its current technology well. Unfamiliar tools seem risky, while the familiar one is easy to plan and estimate. The attractive bad solution is to apply the familiar tool to every problem, including places where it does not fit. In the book’s example, one corrective path is to expose developers to other options through education, training, books, and study groups before comparing them with the actual need. The book mentions companies that keep maintaining in-house caching systems despite available open-source alternatives as an observed example; it is an example from the edition, not a claim about every cache system.

| Description field | What to make explicit |
| --- | --- |
| Name | A short identifier the team can use to recognize and discuss the anti-pattern. |
| Problem and context | What does the team need to solve, and in which situation? |
| Forces | What makes the poor choice seem safe or convenient? |
| Supposed solution | Which attractive approach creates the problem? |
| Refactored solution | How could the team change its knowledge, decision, or design? |
| Examples | Where has the approach been observed, and with what limits? |

**Check yourself:** a team chooses a platform because everyone already knows it, then wants to use it for every new service. Does familiarity alone prove that it is a good fit?

**No.** Familiarity explains why the Golden Hammer is attractive, but it does not prove that the tool fits the workload. State the forces, check the actual need and alternatives, and consider long-term consequences before standardizing on it.

The toolbox page closes by gathering the chapter’s guidance: let patterns emerge from need; adapt them instead of treating descriptions as immutable; use the simplest solution that meets the requirement; study catalogs and use classifications when helpful; be patient when writing a new pattern; remember that many patterns are variations on earlier experience; and build a shared vocabulary for discussing designs. It also points to pattern cards and the Appendix as starting points for further learning, not as a closed list of every solution. The book also notes that pattern communities have their own jargon; do not let that put you off, because readers who have completed this book already know much of it.

### Method length: assess how much information a boundary hides

At the start of the APP19 debate, Ousterhout agrees that dividing code into smaller units can reduce how much information a reader must keep in mind. A “deep” method hides many details behind a simple interface: callers can use its behavior without reading the full implementation. But continued subdivision means each call hides less behavior while the reader has to navigate more names and shallow interfaces. Worse, two methods may become entangled: understanding one implementation requires reading the other. Having to move back and forth between both bodies is a warning to reconsider the boundary; sometimes combining them makes the full behavior easier to see. “Deep” here describes how much complexity is hidden behind the interface, not a compliment for a long method.

Martin still strongly recommends short functions, but disputes that two to four lines is a mandatory limit. He explains that length as an observation from the Sparkle applet he and Kent Beck wrote in 1999 as a TDD exercise: most functions in that Swing example happened to be that short. He points back to the book’s introduction, which says the recommendations worked for the authors but may not work for everyone; they are offered for consideration, not as absolute truth. When extracting a Go function, then, ask whether its name and interface reveal a decision or hide meaningful work. If the caller still has to assemble several shallow functions, follow shared state or side effects, or keep opening related implementations, fewer lines do not necessarily make the code easier to understand.

#### “One Thing” does not decide an extraction boundary by itself

Ousterhout asks whether “one thing” is precise enough to serve as a rule: almost any fragment can be given a name. A two-line method can still contain two ideas; conversely, two small operations may form a meaningful initialization step when considered together. Martin defends his criterion with a more concrete question: can a part be extracted into a small, named function whose name describes meaningful behavior? `clearTotals`, for example, may group two assignments because the reader needs to understand them as one initialization step. Ousterhout remains skeptical without wider context: the values may share a responsibility, or they may merely sit next to each other. A good name is therefore useful evidence, but it does not by itself prove that two actions should be combined or separated.

The lock example shows that boundaries also depend on how behavior is used. Martin argues that it can be useful to separate critical-section work from lock acquisition when the behavior must also run in single-threaded mode or while a lock is already held. This is not permission to remove synchronization from shared state: in Go, if other goroutines can read or write the same data, lock ownership and synchronization requirements must remain explicit and correct on every call path. Evaluate the helper’s contract and its real callers, not just its length.

Martin admits that the first edition did not give enough guidance about over-decomposition. The context was very large web methods, and he wanted to show how to break them down; the second edition tries to give a more balanced account. If he must lean one way, he still favors extraction because an over-split function can be inlined again. But the option to combine it later does not make every initial extraction useful: readers still pay to learn names, trace control flow, and understand shared state.

#### PrimeGenerator: a small name can hide a long path

Ousterhout proposes looking at Listing 10-8 in *Clean Code*: the Java `PrimeGenerator` class, which produces the first N prime numbers. The listing divides the algorithm among many small methods. To answer a question such as “is this candidate prime?”, the reader must follow `isPrime` → `isNotMultipleOfAnyPreviousPrimeFactor` → `isMultipleOfNthPrimeFactor` → `smallestOddNthMultipleNotLessThanCandidate`. The checks also update a `multiplesOfPrimeFactors` list; that side effect is not apparent from the outer method’s name. Understanding one call requires opening several implementations and tracking state as it changes along the chain. This shows how short, named helpers can still be shallow and entangled, hiding information the reader needs to understand the behavior.

Martin adds important context before anyone treats the listing as a model to copy. The algorithm originated in Pascal in Donald Knuth’s 1982 paper on literate programming; the WEB system generated a single large method, which Martin translated into Java. He says plainly that this code was not intended for production: in the “Classes” chapter, the goal was to show how a very large method can contain sufficiently independent sections to extract into `PrimePrinter`, `RowColumnPagePrinter`, and `PrimeGenerator`, not to teach prime generation. The many-helper listing shown in APP19 was Martin’s later cleanup; he says the variable names and overall structure still came from Knuth. Do not cite it as a Java or Go implementation to copy.

Martin recounts that when he returned after a few days, he too struggled to understand the code because he had forgotten the algorithm. Ousterhout replies that eventually understanding it after tracing many helpers does not make the structure less entangled: a designer must anticipate rereading instead of using one reader’s difficulty at one moment as the measure. Martin counters that he also struggled with Ousterhout’s rewrite; that experience reminds us that neither a method nor a style of decomposition automatically produces code everyone can read. The debate continues after p.608, so this block has no “winner.” For Go, try following a path from caller to helper without traversing many methods just to reconstruct state and meaning; if a boundary merely replaces statements with a name while leaving the reader’s mental work unchanged, consider combining it or clarifying its state and contract.

#### When a method boundary hides caller conditions

In the next part of the listing, Ousterhout points out that isMultipleOfNthPrimeFactor sounds like a pure predicate, but it also mutates multiplesOfPrimeFactors. That mutation creates a caller precondition: candidate must increase monotonically and never decrease between calls. isNotMultipleOfAnyPreviousPrimeFactor therefore depends on both its callees and the loop that invokes it; to verify the algorithm, the reader must trace from checkOddNumbersForSubsequentPrimes through several helpers to the list update. Martin argues that method ordering lets a reader see the loop and candidate’s increments of two first; Ousterhout replies that ordering does not remove the hidden dependency, especially when the code that creates the precondition is far from the caller. They also disagree about whether the concerns belong in separate functions or adjacent code sections with comments. The concrete design point is that a question-shaped name often suggests a side-effect-free check; if the function also updates state or only works when its caller maintains an invariant, the name and interface must make that relationship clear enough, or the boundary should change.

In the next part of the listing, Ousterhout points out that isMultipleOfNthPrimeFactor sounds like a pure predicate, but it also mutates multiplesOfPrimeFactors. That mutation creates a caller precondition: candidate must increase monotonically and never decrease between calls. isNotMultipleOfAnyPreviousPrimeFactor therefore depends on both its callees and the loop that invokes it; to verify the algorithm, the reader must trace from checkOddNumbersForSubsequentPrimes through several helpers to the list update. Martin argues that method ordering lets a reader see the loop and candidate’s increments of two first; Ousterhout replies that ordering does not remove the hidden dependency, especially when the code that creates the precondition is far from the caller. They also disagree about whether the concerns belong in separate functions or adjacent code sections with comments. The concrete design point is that a question-shaped name often suggests a side-effect-free check; if the function also updates state or only works when its caller maintains an invariant, the name and interface must make that relationship clear enough, or the boundary should change.

#### When concerns become functions or commented sections

When Ousterhout asks whether PrimeGenerator’s decomposition is actually useful, Martin says he wants to expose three concerns—iterating over odd numbers, checking primality, and marking prime multiples—through small named functions. Ousterhout argues that placing those concerns in nearby code sections with comments also makes readers reconnect context, while avoiding a trip through many helpers. Martin says the sections fit on his screen and the names provide clear landmarks; Ousterhout says line distance matters less than whether the reader must reconstruct all the relationships.

In the p.612 summary, both agree that modular design is good, that over-decomposition is possible, and that the first edition offered little guidance for recognizing it. They disagree on how far to decompose: Martin believes small, well-named functions can expose the problem’s decomposition and can be combined again if they go too far; Ousterhout believes One Thing lacks guardrails and that entangled methods force readers to retain too much information even when definitions are ordered to help. They also agree that PrimeGenerator’s internal method decomposition is problematic; Martin clarifies that his original goal was to show how to extract classes from a very large method, not to recommend the helper breakdown in the later listing. Both value modularity and avoiding entanglement, but weigh those values differently. This is the participants’ conclusion, not a measurement that identifies an optimal method size.


The source books present two views on TDD and the approach of “bundling a larger design before completing the tests”; the authors differ about work cadence and the risk of neglecting design. They still agree that tests matter and that either approach can produce good design when applied with discipline. There is no conclusion that one cadence is right for every team. Whether we write tests first or during a larger design pass, we still need quick feedback and an independent way to verify behavior.

The end of APP19 (pp.641–646) clarifies the limits of the debate: John Ousterhout says empirical data would be needed to compare outcomes, but he is not aware of such data; his warnings about tactical design therefore remain arguments and reported experience. Martin agrees with the safeguards John recommends—make clean design the goal, refactor continuously, revisit the structure, and be willing to rewrite—but does not agree that TDD causes bad code. Their summary confirms that unit tests matter and that both TDD and bundling can produce good designs; they remain divided over risk, coverage, and average or worst-case results. In his closing remarks, Ousterhout asks readers to balance design advice: extracting functions, avoiding comments, and writing tests first can all go too far if they distract from the design goal. This supports using the advice as review questions, not turning it into a quota or a verdict on one process.

## When AI contributes to a refactor

Generated code can look tidy, and AI-written tests can pass, without confirming that the contract survived. A test may repeat the same mistaken assumption as the code. Read the change against the input/output criteria, errors, side effects, and ordering; add a counterexample the new code must handle. Whoever integrates a change remains responsible for understanding and verifying its behavior. The Go workflow for AI is discussed further in [AI-assisted Go development](/en/notes/go/ai-assisted-coding-and-verification/).

At the end of Chapter 13, the author extends this idea from AI editing a fragment to generating a module and its tests from examples supplied by a person. That is useful only when the examples really describe the contract: before regenerating code, the reviewer must confirm each expected result; tests created by the same model are not an independent oracle. Martin also recommends small modules and functions with little state/side effect and clear responsibilities so a local replacement is easier to inspect. This is the author’s design proposal, not a guarantee that current AI always generates a correct module. The context and future claims are separated in [the AI-assisted Go note](/en/notes/go/ai-assisted-coding-and-verification/).

In the Chapter 2 postscript, Martin says he gave the “clean” version to Grok 3 for improvement; he reports that the result compiled and passed the tests he had at the time. He likes its regular-expression validation and per-character addition/subtraction algorithm, but not the comments it added, and then asks the model to improve the test suite. This is the author’s account and judgment, not independent confirmation that the regex covers every requirement or that the tests are strong enough. On p.60, valid cases are grouped as edge cases, single symbols, subtractive notation, and complex values; invalid cases are grouped by excessive repetition, invalid subtraction, and improper structure. Martin praises the organization but says the tests still rely heavily on the regex and miss invalid input such as `IM`. Clear grouping therefore does not establish adequate coverage: the cases still need to be compared with the contract’s valid and invalid rules.

On p.61, the author puts final responsibility on the person reviewing the result. He compares AI to an airplane autopilot: it can reduce workload, but the pilot must oversee it and maintain the skill needed to recognize when something is wrong. Applied to code, the person accepting a patch must understand the contract well enough to assess both generated code and tests from the same tool. The [AI-assisted Go development note](/en/notes/go/ai-assisted-coding-and-verification/) expands on test oracles and the review workflow.

Justin Michael Martin’s Afterword adds a related argument: he compares AI output to unfinished raw material, says intent needs to be inherent in code if another person or tool is to understand it, and predicts that Clean Code principles will remain important as AI changes. The named tools reflect the book’s 2025 context; these are the author’s views and forecast, not a comparison of current model capabilities. Justin also recounts that, across his startup experience, teams emphasizing tests, continuous deployment, review, and clean code often had the highest product velocity. The story does not isolate the effect of each practice or establish causation; treat it as attributed experience, not a guarantee that more tests or reviews always make every project deliver faster.



Chapter 21 gives a concrete example in postItem: when the UPC or checkout is missing, both branches set HTTP 400, log the error, and send an error response. Moving the repeated work into sendRequestError exposes the main flow—retrieve the item, validate the checkout, add the item, and return success—while keeping the error steps together. But the p.448 listing appears to contain a defect: the helper accepts message and calls logError(errorMessage), although the printed helper does not declare errorMessage. Unless an outer binding omitted from the listing exists, this is a reference error; do not copy the sample verbatim. The helper also calls response.send without returning its value. The caller still sends a response through that side effect, but return sendRequestError(...) evaluates to undefined. Confirm the contract before relying on the return value. The lesson is to remove duplication while preserving status, logging, body, order, and any relevant return behavior—then inspect the helper after extraction.
## Check yourself: did the side-effect order change?

After extracting the use case, the response is still `201` with the same body, but the trace shows `publish:O-17` before `save:O-17`. Can we call this a behavior-preserving refactor?

Not if that order is part of the contract or another system relies on it. An unchanged response confirms only part of the observable behavior; a consumer may process the event before the order exists. A handler-level check with a fake store and publisher can record the trace and compare it with the agreed acceptance criteria: `save` must succeed before `publish`. If the old order was a bug and we want to change it, record the new requirement and what happens when the first step fails; do not merely adjust the test to accept the new order without explaining the consequence.

## Source references

- [ECMAScript specification: Array.prototype.slice](https://tc39.es/ecma262/#sec-array.prototype.slice): specifies that slice returns a new array containing the selected range.

- [The Go Programming Language Specification: if statements](https://go.dev/ref/spec#If_statements): syntax and control flow for Go conditionals.
- [How to Write Go Code: tests](https://go.dev/doc/tutorial/add-a-test): official starting point for Go tests.
- *Clean Code, Second Edition*: Chapter 1, “Bad Code,” “Attitude,” and “The Primal Conundrum” (PDF pp. 22–25), plus “The Boy Scout Rule” (28–35); Chapter 2, “Clean That Code!” (36–61); Chapter 3, “First Principles” (62–69) on function extraction and the first cleanup of the conference-room example; Chapter 9, “The Clean Method” (216–247); Chapter 10, “One Thing” (248–280); Chapter 18, “Simple Design” (370–380); Chapter 21, “Continuous Design” (433–469); Chapter 32, “Relentless Improvement” (571–573); Chapter 13, “Enter AI; It Will Be Wrong” subsection (326–327); Appendix APP19, “The Clean Code Debate” (597–646), including the One Thing/PrimeGenerator debate and method-length summary (601–612), followed by the comments/method-name debate and PrimeGenerator rewrites (612–636), plus the TDD/bundling debate (636–644), followed by the summary of both positions and closing comments/trade-off discussion (645–646).
- Justin Michael Martin, *Clean Code*, 2nd ed., Afterword, PDF pp.593–596: the Ward Cunningham pairing story, startup-productivity observations, and 2025-era views on AI and code intent. These are attributed anecdotes and forecasts, not controlled evidence or current tool advice.
- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chapter 11, “Banking on Redesign” (PDF pp. 161–186). R0161 reconciles pp.161–168: the Portfolio/Bank boundary, method injection, result signature, and typed nil. R0169 reconciles pp.169–176: aggregated errors and signature changes. R0177 reconciles pp.177–184: JavaScript callbacks, the Python Bank implementation, positional-argument failures, fixtures, and the chapter checkpoint. R0185 confirms that pp.185–186 are the Part IV divider and a blank page; p187 opens Chapter 12. Chapter 11 is fully audited. JavaScript/Python mechanics are comparisons, not Go prescriptions.
- *Head First Design Patterns, Second Edition*, Chapter 13, “Patterns in the Real World” (PDF pp. 601–634). This article covers pattern selection and removal, habitats beyond the GoF catalog, anti-pattern documentation, and the Design Toolbox; the detailed GoF taxonomy is in the OOP note, and each pattern’s mechanism is in its dedicated note.
- [Go Code Review Comments: Line Length](https://go.dev/wiki/CodeReviewComments#line-length): there is no fixed line-count limit; consider both overly long functions and many tiny repetitive ones.
- [The Go Memory Model](https://go.dev/ref/mem): data accessed by multiple goroutines with writes must be synchronized; this supports the warning against sharing a calculator with mutable request state.
- [Google Go Style Guide: Clarity and simplicity](https://google.github.io/styleguide/go/guide.html): use clarity and simplicity to review how code communicates and how much abstraction it adds.

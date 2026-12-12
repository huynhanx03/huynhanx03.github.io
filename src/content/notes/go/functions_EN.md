---
title: "Functions: inputs, results, and work left to finish"
category: "Go"
tags: ["golang", "basics", "functions", "closures"]
description: "Follow data through function calls, design parameters and results, and understand closures, variadic parameters, side effects, and defer timing."
updated: 2026-11-28
translationKey: "go/functions"
---

A function producing the correct number is not enough for callers to use it correctly. They also need to know whether inputs change, which results are valid on failure, and when resources are closed. These belong to the function contract expressed through its signature and body.

This article connects those rules to individual calls. It assumes variables and loops. Examples are independent: declare functions at package scope, put calls in `main` or another appropriate function, and add the imports being used. Comments describe expected results rather than execution reports.

## A call creates separate parameter variables

```go
func add(x, y int) int {
    return x + y
}

func apply(a, b int, operation func(int, int) int) int {
    return operation(a, b)
}
```

`x, y int` groups two parameters of type `int`; the result type follows the parameter list. Calling `add(10, 5)` supplies values to parameter variables `x` and `y`, computes fifteen, and returns that value to the caller. Reassigning `x` inside the function does not reassign the variable used as the caller's argument.

`operation` has a function type taking two integers and returning one. Because `add` has the appropriate signature, `apply(10, 5, add)` calls it and returns fifteen. We pass the function value `add`, without invoking it at the argument position. Keeping and passing functions as data lets the caller select processing without changing coordination inside `apply`.

Go passes **every argument by value**. A pointer copy still points somewhere; a slice copy can describe the same array; a map copy accesses the same map data. A separate parameter variable therefore does not establish independent underlying data:

```go
func doubleFirst(values []int) {
    if len(values) == 0 {
        return
    }
    values[0] *= 2
}

scores := []int{10, 20}
doubleFirst(scores)
fmt.Println(scores) // [20 20]
```

`values` is a separate slice value but still accesses the first element of the array used by `scores`. The empty-input branch avoids indexing a nonexistent element. In contrast, assigning a different slice to `values` only changes the parameter. [Slices](/en/notes/go/slices/) follows element mutation versus returning a new slice after `append`; [pointers](/en/notes/go/pointers/) explains copying addresses.

## append returns a slice, not a reassigned caller variable

A slice is a value containing the backing-array address, length, and capacity. Passing `scores` gives the function a copy of all three. `append` can return a new slice header; assigning that header to the parameter cannot reassign the caller's `scores` variable.

```go
func appendScore(values []int, score int) []int {
    return append(values, score)
}

scores := make([]int, 2, 4)
scores[0], scores[1] = 10, 20
withRoom := appendScore(scores, 30)
fmt.Println(len(scores), cap(scores), len(withRoom), withRoom) // 2 4 3 [10 20 30]
fmt.Println(scores[:3]) // [10 20 30]

limited := scores[:len(scores):len(scores)]
withoutRoom := appendScore(limited, 40)
fmt.Println(len(limited), cap(limited), withoutRoom) // 2 2 [10 20 40]
fmt.Println(scores[:3]) // [10 20 30]
```

In the first call, `scores` has `len=2` and `cap=4`. `append` reuses the backing array because there is room, writes `30` into the third element, and returns a header with length 3. The caller's `scores` still has its old header, so `len(scores)` remains 2. Its capacity is large enough to reslice to `scores[:3]` and see the element that was written.

The three-index expression in the second call creates a view with `len=2` and `cap=2`. With no room left, `append` must allocate another backing array; `withoutRoom` points to it while `scores` still sees `[10 20 30]`. Both cases show that the caller receives the new length only if it assigns the result, for example `scores = appendScore(scores, 30)`. Changing the capacity of one slice view does not update the caller's header.

## Keep function parameters focused on one idea

Each parameter makes readers understand one more part of the contract: which value is read, which might be changed, and how the values relate. *Clean Code* treats argument count as a signal to review a signature: zero or one is often easy to read, two are often still clear, and three or more call for checking whether readers can understand their relationships. The author says three is the limit he usually sets for himself, while making clear that this is a personal choice that depends on the situation, not a rule. Go's compiler does not limit the number of parameters, and the count alone does not make a function good or bad.

No declared parameters does not mean a call has no context. The book treats `this`, `self`, or the enclosing scope as an implicit input. In Go, a receiver is written explicitly in a method declaration but usually appears before the dot at the call site: `stack.Pop()` still depends on `stack`. Calls such as `file.Close()` or `semaphore.Release()` are easy to read because the object that owns the state or resource is visible.

Positional argument order is often harder to read than to write: an IDE can help while typing, but a later reader still has to trace which value occupies each position. The book counts five wrong arrangements for three arguments and twenty-three for four when there is no clue to their order; this illustrates the risk, not the probability for every signature. Two arguments can be easier when their relationship is clear or the operation is commutative. Some multi-argument functions still have a natural order, such as `distance(x1, y1, x2, y2)`; count alone does not prove a signature is poor.

If several values always travel together and have one domain meaning, a small named struct can make the signature clearer; some languages also support named arguments or maps with meaningful keys. Do not create a struct just to hide unrelated values. The book also mentions storing values in the current context to avoid passing them repeatedly. In Go, put state on a receiver or service only when its owner and lifetime are clear; otherwise this merely replaces explicit parameters with hidden dependencies.

A single argument can also play different roles: `isEmpty(path)` asks about data, `normalize(path)` transforms data and returns a result, while `save(document)` requests an action. The function name should help readers distinguish them. With two arguments, their relationship should be clear at the call site; `movePoint(x, y)` is usually clearer than two bare values when the type or function name does not reveal their order. Some languages let callers name arguments or pass maps with meaningful keys; Go has no named arguments, so readers rely on order, types, and the function name. A named struct helps only when it groups values that already express one idea.

A boolean flag deserves review when it selects two different behaviors in one call. The book’s example is `getMonths(false)`: at the call site, we cannot tell whether `false` requests long or short month names. If those are separate behaviors, `getLongMonthNames()` and `getShortMonthNames()` reveal the intent; a method whose sole purpose is setting a binary flag, such as `setEnabled(bool)`, is not automatically a problem. Likewise, variadic parameters fit multiple values with one role—`fmt.Sprintf(format, args...)` is conceptually a format plus a group of arguments—not a bag of unrelated values. The goal is to let callers understand the call without opening the function body to guess.

## Multiple results separate a value from failure

```go
func divide(a, b float64) (float64, error) {
    if b == 0 {
        return 0, errors.New("division by zero")
    }
    return a / b, nil
}
```

Import `errors`. For ordinary finite floating-point inputs, the caller can divide while checking for a zero divisor. This example does not add a policy rejecting `NaN` or infinities; a finite-only domain needs that validation expressed separately.

The results travel together: when the error is non-nil, the first result's zero is not a successful division. Callers must understand the contract before using it:

```go
quotient, err := divide(10, 0)
if err != nil {
    fmt.Println("cannot divide:", err)
    return
}
fmt.Println(quotient)
```

Put this call in `main` and import `fmt`. The error branch prints a message and ends the function, so it does not print `quotient` as a valid result. Placing `error` last is a common convention, rather than a compiler requirement for every function. Martin considers returning a value alongside an error reasonable in Go when the convention is applied consistently. Each API still defines what its results mean on failure.

With one data result and one error status, this convention lets callers check the error before using the data. If a function returns several values of the same type, names such as `lat, lng` in the signature or a struct such as `Coordinates{Latitude, Longitude}` make their order meaningful. A struct is not always necessary: the function signature can name the results too.

Another design writes a result into a pointer supplied by the caller:

```go
func addInto(out *int, a, b int) {
    *out = a + b
}

var total int
addInto(&total, 4, 5)
fmt.Println(total) // 9
```

Assume the caller passes a non-nil pointer; if `out == nil`, the write panics. In Go, `out` is still a pointer parameter passed by value; the function writes through it, so the caller sees `total` change. This can violate the usual expectation that data enters through arguments and results leave through `return`. The signature does not make it as clear whether the function simply calculates a value or also mutates caller-owned state. The call uses `fmt.Println`, so import `fmt`. If there is no need to write into an existing buffer, `func add(a, b int) int` and `total := add(4, 5)` show the data flow more directly. An API such as `io.Reader.Read(p)` is a deliberate exception: its contract is to place bytes read into the caller-provided buffer, often so that buffer can be reused. The goal is to avoid turning an ordinary result into a hidden mutation of an arbitrary parameter.

## Named results are variables too

```go
func split(total int) (first, second int) {
    first = total * 4 / 9
    second = total - first
    return first, second
}
```

`first` and `second` are created on entry, initialized to zero, and then assigned. For `total=17`, integer arithmetic produces `first=7` and `second=10`, preserving a total of seventeen. The example assumes intermediate multiplication `total * 4` does not overflow `int`; integer division discards the fractional part.

Go permits an argument-free `return` with named results. In longer functions, however, `return first, second` shows the result sources and order immediately. For an exported function, also consider how the signature will appear in Go documentation: result names help distinguish values of the same type, but can be repetitive when their meaning is already clear. A deferred closure can also modify a named result before the caller receives it; we will examine that ordering after introducing `defer`.


### A zero value can hide a return bug

A named result is a local variable initialized to its zero value. That is convenient, but an error path can accidentally return `nil`:

```go
func compute(ctx context.Context) (value int, err error) {
    if ctx.Err() != nil {
        return 0, err
    }
    return 42, nil
}
```

Import `context`; assume `ctx` is non-nil and has been canceled. The condition is true, but we have not assigned `ctx.Err()` to the result variable `err`; it remains `nil`. Because the result is named, the code still compiles and the caller receives `value=0, err=nil`, contrary to the intent. Writing `if err := ctx.Err(); err != nil { return 0, err }` creates a local error variable and returns that value. Inside this `if`, `err` names only the local variable, so return `0, err` explicitly; do not use a naked `return`. The specification permits a compiler to reject a naked return when a different variable shadows a named result. Without the named result `err`, the original typo would fail to compile instead of becoming a subtle logic bug.

Use a named result when its name clarifies the signature or when working with the result variable makes the code easier to follow. Do not use it merely to avoid listing values in `return`; a naked return makes readers keep the current results in mind, so it fits only short functions with a simple path.

## Separate what a function reads from what it changes

Command Query Separation (CQS) is a useful lens: a **query** returns information without changing observable state; a **command** performs an effect such as updating a balance, writing a file, or sending a notification. Names and signatures should help callers predict which kind of action is happening. A function that reads a file but is named only `parse` hides an effect from its contract.

CQS is a design principle, not a rule that every function may only return information or only change data. `debit` can update a balance and return an `error`; `Pop` can return an element and remove it because that is one operation. If a caller invokes `Top` and then `RemoveTop`, another goroutine may change the stack in between: the two results no longer refer to the same element. A `Pop` protected by the same lock can keep reading and removing the element as one atomic step. This is a contract and synchronization reason, not permission to combine any query with any command. Splitting mechanically can let state change between calls or force callers to assemble an operation that needs to happen together.

The book adds a C++-specific risk: if assigning a returned value can throw after `pop` has removed the item, the container may be left in an unknown state. Go types cannot overload assignment that way; for Go, the main `Pop` concern is keeping the read-and-remove operation atomic under concurrency.

The book illustrates ambiguity with `if (set("username", "unclebob"))`: `set` both changes a value and returns a `bool`, so the caller cannot tell whether the condition asks if the value already existed or if the write just succeeded. Separating the query as `attributeExists(...)` and the command as `setAttribute(...)` makes their roles easier to read. In Go, a command returning `error` is still a useful convention for reporting success or failure; it does not mean an atomic operation must be split into several calls or every result must become a separate query.

## When effects make call order matter

The meaning of **side effect** changed between editions of *Clean Code*. A common earlier definition was that a function has a main purpose and also does something unexpected on the side; the author's first-edition example checks a login password but also initializes the current session when the password is valid. The broader current definition is any state change that remains after a function returns, even when that change is the function's primary purpose. By that definition, `Pop` changes the stack, a payment function updates an order, and a file-writing function changes disk contents; each is impure. A command can deliberately produce an effect and still be well designed; this classification helps reveal its state dependencies.

The important questions are which state changes, who owns it, and what the caller may rely on after the call. An effect is not automatically a bug; it becomes a design risk when the rest of the program must guess or remember hidden ordering, lifetime, or state.

When one call changes state and a later step depends on that change, the calls have **temporal coupling**. Opening a file must happen before reading and closing it; a semaphore may be released only after a successful acquire; memory must be allocated before it is freed. Reordering or omitting a step can leak a resource, close the wrong one, deadlock, or leave data incomplete. Such operations often come in pairs, but the resource contract determines exactly how they must be balanced. A garbage collector can reclaim some memory, but it does not close file descriptors or release semaphores; cleanup still needs a clear owner.

In Go, placing `defer file.Close()` immediately after a successful `os.Open` keeps cleanup on early-return paths. This is not the same mechanism as C++ RAII, even though both connect cleanup to a resource lifetime; do not import C++ semantics into Go mechanically. `defer` only expresses cleanup order in the current goroutine: it does not wait for another goroutine, replace a lock, or decide who owns a resource whose lifetime crosses several functions. Shared state needs explicit ownership and synchronization; calling steps in order within one goroutine does not make them safe for another goroutine to access. Temporal coupling can also surface as initialization/finalization bugs, re-entrancy problems, or races; if adjacent calls work only in an unclear order, look for shared state and the synchronization boundary.

Functional languages reduce some state changes by keeping values immutable. The book first describes this as a lack of assignment and variables in a strict functional language, then clarifies that names can still be rebound while their previous values are not overwritten. Its Clojure example reuses the name `clouds` for successive results from `map`, `filter`, and `doall`; each name refers to a new value while earlier values remain unchanged. This model focuses on immutable values; the language still has names and local bindings.

That model makes transformations easier to follow, but does not eliminate every effect. Clojure has `atom` as an explicit mutable facility; programs still open files and use operating-system capabilities. A functional language can even simulate an imperative runtime such as Lua. Functional programming helps manage effects and makes mutable boundaries visible; effects at system boundaries still need to be handled. Go is not a purely functional language; we can keep local calculations predictable and place mutation at deliberate boundaries without banning state updates.

Objects also group state and behavior, so a method can hide an effect or temporal coupling behind a short call. Encapsulation helps when it makes ownership and lifecycle clearer; it surprises when a method changes shared state without revealing that contract. The book's C++ `LineCounter` puts `nLines`, a file, and `initialize`/`countTheLines`/`finalize` steps inside a class. The private methods have effects; public `count` orders them and returns only the line count. From the caller's perspective, one call hides the sequence of opening the file, reading lines, and closing it; the operation still reads a file, so a Go contract should expose its I/O and errors. In a single-threaded program, clients do not have to remember that sequence. This is a static class used as a protected namespace, not an instance per count. If several threads call it at once, the static state is shared and can be updated concurrently; the book suggests serializing calls or making `LineCounter` a real object with per-instance state. In Go, keep state local to the operation or use a receiver with clear ownership; synchronize state that is intentionally shared.

*Clean Code* describes error handling in exception-based terms, but it should not be translated directly into `panic` in Go. Go usually returns expected failures as an `error` result; the caller checks it near the call and can use an early return to keep the success path from nesting. In the book’s page-deletion example, status codes make deletion of the page, references, and configuration nest inside one another. Guard clauses remove indentation but do not remove the dependency order among those operations. Go commonly uses `if err != nil { return ... }` to keep the success path flat; each error still needs to be checked and returned, translated, or recovered from at the right layer. The book’s criticism targets status codes used directly as conditions and deeply nested error flow; it does not reject Go’s convention of returning `error` alongside a result.

Error policy, wrapping, and decisions about which failures to retry belong in [the errors note](/en/notes/go/errors/).

In the book's example, the outer function coordinates `try/catch` and records the error, while the inner function only deletes the page and its references. This separation lets readers inspect the error path and the main operation independently. The book also suggests starting a function with `try` and putting no work after `catch/finally`; that advice is for exception-based languages. Go has no equivalent block, so there is no need to wrap every `if err != nil` in a helper. Keep an expected error beside the operation that produced it, then return it or apply policy at the right layer.

An error branch should make one action clear: return the error, translate it according to the contract, or recover when policy allows. The success path can then continue with valid data. If an operation truly has a separate multi-step error workflow, give that work a clearly named function boundary; do not create a generic helper merely to hide a few readable `if err != nil` statements.

## A closure retains a variable across calls

```go
func sequence() func() int {
    next := 0
    return func() int {
        next++
        return next
    }
}

first := sequence()
fmt.Println(first(), first()) // 1 2
second := sequence()
fmt.Println(second()) // 1
```

`func() int { ... }` creates an anonymous function. When it uses the enclosing function's `next` variable, it forms a **closure**: the function value retains access to that variable. Although `sequence` returns, `next` remains alive long enough for calls to `first` to increase it from zero to one and then two.

The second `sequence()` call creates a different `next`, so `second()` begins at one. Writing `another := first` instead copies the existing function value; `another` and `first` work with the same state variable rather than creating separate counters.

Extend the factory to choose an initial value:

```go
func counter(start int) func() int {
    n := start
    return func() int {
        n++
        return n
    }
}

a := counter(10)
b := counter(10)
fmt.Println(a(), a(), b()) // 11 12 11
```

This is the same mechanism as `sequence`, with a `start` parameter. A closure retains a variable rather than an immutable snapshot. Two goroutines calling the same `a` can race on `n`; independent state relative to `b` does not make `a` safe for concurrent use. Incrementing also remains subject to the `int` range after enough calls.

The zero value of a function type is nil; calling a nil function value panics. Functions can be compared with nil to check presence, but two function values cannot be compared with `==`. An API accepting a function, such as `apply`, should require a non-nil function or define valid behavior for its absence.

## Variadic parameters expose arguments as a slice

```go
func sumAll(nums ...int) int {
    total := 0
    for _, n := range nums {
        total += n
    }
    return total
}

values := []int{1, 2, 3}
fmt.Println(sumAll(), sumAll(1, 2), sumAll(values...)) // 0 3 6
```

A variadic parameter must come last. Inside the function, `nums` is a `[]int`, so ordinary slice iteration applies. When no arguments are supplied for `nums`, it is a nil slice; the loop still runs zero times and the total remains zero. This example assumes addition does not overflow `int`.

Calling `sumAll(1, 2)` makes Go create a new slice containing the arguments for that call. With an existing `values` slice, `sumAll(values...)` passes that slice to the function without creating a new backing slice. If the function assigns `nums[0]`, the caller may observe a changed `values[0]`; an empty slice has no element to index. A `...int` signature does not promise read-only access.

Variadic calls accommodate a changing argument count; they do not provide literally unlimited data. Memory, execution time, and arithmetic limits still apply.

## Recursion reduces a problem and then returns

```go
func factorial(n uint) uint64 {
    if n <= 1 {
        return 1
    }
    return uint64(n) * factorial(n-1)
}
```

This illustration is for `0 ≤ n ≤ 20`; `21!` already exceeds `uint64`. `uint` prevents negative inputs but does not reject overly large values. With `factorial(3)`, the function leaves `3 * ...` pending, calls `factorial(2)`, and then `factorial(1)`. The base case returns one; earlier calls finish `2 * 1` and then `3 * 2`, producing six.

Termination follows from having a base case and making `n` smaller on every remaining call until reaching it. Each call with pending work retains state on the stack. Go does not guarantee tail-call optimization; a loop often expresses bounds more simply and uses less stack for a straightforward linear calculation. A general-purpose API would need input validation or a suitable larger-number representation.

## defer ties cleanup to a function call

After opening a file successfully, every exit from a reading function needs to close it. `defer` lets the closing call sit near resource acquisition:

```go
func readFile(name string) ([]byte, error) {
    f, err := os.Open(name)
    if err != nil {
        return nil, err
    }
    defer f.Close()
    return io.ReadAll(f)
}
```

Import `os` and `io`. If `Open` fails, the function returns before registering `Close`. On success, `defer f.Close()` registers a call rather than closing the file at that line. `io.ReadAll` reads data, return expressions are evaluated, and `Close` then runs before the caller receives the results.

This reading example deliberately ignores the `Close` error; it is not a template for every resource. For a writer or buffered layer, `Flush`/`Close` errors may determine whether data was fully written and need handling. Defers run on return and when panic unwinding passes through the function. `os.Exit` terminates the process without running defers, and defers do not guarantee cleanup after forced process termination.

Two further rules concern argument evaluation and execution order:

```go
value := 1
defer fmt.Println(value)
defer func() { fmt.Println(value) }()
value = 2
// At function exit: 2, then 1.
```

The first deferred call evaluates its `value` argument when registered, preserving one. The second passes no argument; its closure body reads the variable when it executes, after it has become two. Deferred calls execute in reverse registration order, LIFO, so the closure prints two before the first call prints one.

If a helper takes a value but must see the final state, pass an address instead of copying the string:

```go
func reportStatus(status *string) {
    fmt.Println(*status)
}

func finishWithPointer() {
    status := "pending"
    defer reportStatus(&status)
    status = "complete"
}
```

When `finishWithPointer` returns, the output is `complete`: defer saves the address of `status` at registration, and `reportStatus` reads the value at that address when it runs. This approach requires a helper that accepts a pointer. If its signature cannot change, use a closure to call the existing helper with the variable during cleanup; either approach requires `status` to remain in scope until the defer runs.

A defer inside a loop does not create per-block cleanup. Registrations accumulate until the **function containing the loop** ends. If each file must be closed before opening the next, move one file's processing into a small function with its own defer.


Immediate evaluation also applies to a deferred method's **receiver**. A value receiver is copied when the defer is registered; a pointer receiver is copied then too, but that address still reaches the same object if the object is later mutated:

```go
type jobStatus struct{ value string }

func (s jobStatus) printValue()    { fmt.Println(s.value) }
func (s *jobStatus) printPointer() { fmt.Println(s.value) }

func showDeferredReceivers() {
    byValue := jobStatus{value: "queued"}
    defer byValue.printValue()

    byPointer := &jobStatus{value: "queued"}
    defer byPointer.printPointer()

    byValue.value = "done"
    byPointer.value = "done"
}
```

When `showDeferredReceivers` ends, the expected output is `done` followed by `queued`: the pointer defer runs first because of LIFO and reads the changed object; the value defer holds a struct copy from registration time. If `byPointer` is reassigned to another address after the `defer` statement, the deferred call still holds the pointer value evaluated when it was registered.

## Returning still has a step before delivery

```go
func adjusted() (result int) {
    defer func() { result++ }()
    return 10
}
```

The expected result is eleven. First, `return 10` assigns ten to result variable `result`. Then the deferred closure increases it to eleven. Only then does the caller receive the result. This explains why named results can help handle cleanup errors, while requiring readers to know which result the deferred code modifies. There is no need to use the pattern where ordinary return expressions already make a function clear.

## Extract a function when its name reveals a shared rule

A few repeated lines are not enough reason to create a helper. Ask whether the copies need to change together and whether the repeated block is long or important enough to make future changes risky. *Clean Code* notes that reducing duplication is an old idea: *The Pragmatic Programmer* discussed DRY in 2000, some of Codd’s normal forms reduce duplicated data, and Meyer described the Single Choice Principle in 1988. That history does not turn DRY into a command to extract every similar block. The book uses `P` for the number of repeated places and `L` for the length of a code block. A longer block is more likely to need a future change; more copies mean that one change must be found and made in several places. The author uses this table as a decision aid, not as a formula or a fixed line-count threshold:

| Number of copies `P` | Short block `L` | Long block `L` |
| --- | --- | --- |
| Few | Maybe extract for readability; a short duplicate is not harmful by itself | Usually extract because a longer block is more likely to change |
| Many | Usually extract so a change needs to be made in one place | Extract because both future changes and keeping copies in sync are costly |

Both dimensions are relative. A helper is useful only when the blocks express the same rule; two snippets that look alike but belong to different responsibilities may be clearer when left separate.

Distinguish two kinds of duplication before combining them. **Essential duplication** means the blocks implement the same rule and are likely to change together. **Accidental duplication** only looks similar: two modules serving different actors or responsibilities may evolve in different directions. From an SRP perspective, if the two sides receive independent requests, putting their code in one helper makes a change for one side affect the other. Abstract by behavior and change ownership, not only by matching lines.

If two blocks are similar but differ in one processing step, a function parameter or function value can express that variation. `apply` near the beginning of this note lets the caller choose a calculation while reusing the coordination. The book uses `TestableHtml` from the FitNesse project around 2001: four similar setup/teardown traversals, differing in page names and include strings, are extracted into `includeInheritedPage`. A change to the page-lookup algorithm now has one home, while the main function reveals the order in which content is added. The trade-off is that the helper needs several arguments for the page name, current page, buffer, and include prefix.

The book then reduces two parameters by moving `wikiPage` and `buffer` into static class fields. That shortens calls in the sequential example, but turns per-render data into shared state: two concurrent calls can overwrite each other's page or buffer. In Go, keep state local to each operation or group it in a helper value with a clear lifetime; do not replace explicit parameters with mutable package-level state just to shorten a signature. The author then points out that more duplication may remain, showing that extracting one helper does not prove the structure is finished.

Duplication can also be in the **traversal loop**, while each caller needs a different calculation for every element. The book's sketch shows a building with two floors, each containing many spaces; `Room` is a specialized kind of `Space`. The code that follows deliberately simplifies the model to `Building → Floor → Space`. The book's examples have `SpaceFeature` count spaces and `AreaFeature` add each space's area. Both traverse the same structure; only the work inside the loop differs. In the real system, the team had dozens of such features, so every copy of the traversal was another place to update when the building structure changed. One function can own the traversal and accept a callback for the varying work:

```go
type Building struct { Floors []Floor }
type Floor struct { Spaces []Space }
type Space struct { Width, Length float64 }

func visitSpaces(b Building, visit func(Floor, Space)) {
    for _, floor := range b.Floors {
        for _, space := range floor.Spaces {
            visit(floor, space)
        }
    }
}

func countSpaces(b Building) int {
    count := 0
    visitSpaces(b, func(_ Floor, _ Space) {
        count++
    })
    return count
}

func totalArea(b Building) float64 {
    var area float64
    visitSpaces(b, func(_ Floor, space Space) {
        area += space.Width * space.Length
    })
    return area
}
```

The same traversal can count spaces or calculate area; the callback still receives `Floor` so another feature can use the floor context. `visitSpaces` calls the callback synchronously and does not retain it; the closure only changes its local `count` or `area`. A callback is Go's direct expression of the lambda/block in the example. The original block receives an accumulator named `value`; this Go version lets the closure capture that accumulator locally. Both approaches separate traversal from the calculation. When the building structure changes, the shared traversal is likely the only part that needs updating; counting and area calculation can stay the same.

The book also names Command, Strategy, and Template Method. Its Template Method version keeps the loop in `score` and calls a `score_space` hook for each feature's calculation. The author preferred it to the lambda example in his historical setting and called the idea “Write a Loop Once.” Go has no C++-style class inheritance; express a similar need with a function, interface, or composition, depending on what varies. An interface strategy fits a named policy with several behaviors; Command is useful when an action and its data need to be packaged for later execution. These options solve different needs; none is mandatory. Do not introduce a pattern just to remove a short loop: the goal is one owner for a traversal rule that is genuinely shared.

The book then moves some of that context into fields to shorten the argument list. This is a trade-off, not an automatic improvement: fields make supporting data less visible at the call site and extend the lifetime of state. In Go, a receiver on a struct can fit when those fields really are state owned by one render operation. Do not replace parameters with package-level mutable variables or one shared renderer that multiple requests mutate; one call could overwrite another call's data. If a helper needs only local context, a local variable or closure with a clear lifetime is often safer.

Function boundaries also shape the reading flow. A function should have one purpose that readers can state in a sentence; if that sentence must join unrelated tasks with “and,” consider separating the responsibilities. Once the work with one purpose stays together, let the coordinating function express its steps at one level of abstraction and move implementation details into clearly named helpers. Readers can then follow the main story before they need to inspect how each step works. This is a design check, not a sentence-counting rule or a reason to wrap every line in another function.

## Build flow from three structures

The idea of **Structured Programming** grew from Edsger Dijkstra's 1968 writing about restricting `goto`. The title *Go To Statement Considered Harmful* was supplied by editor Niklaus Wirth, who also created Pascal. The debate lasted for years; by the 1980s the approach was widely accepted, and languages that followed generally provided matching control structures.

Dijkstra proposed building programs from three control structures: **sequence** runs steps in order; **selection** uses a Boolean condition to choose between two branches; **iteration** repeats a unit while its condition remains true. Each unit has one entry and one exit, and small units are composed recursively into larger behavior. In Go, we see these as statements in order, `if`/`switch`, and `for`/`range`.

The book's Nassi–Shneiderman diagram applies these structures to a `QUAD(a, b, c)` function. If `a = 0`, it checks `b`: when `b ≠ 0`, it returns `-c/b`; when `b = 0`, it returns `NIL`. If `a ≠ 0`, it computes the discriminant `d = b² − 4ac`: `d < 0` returns `NIL`, `d = 0` returns one root `-b/(2a)`, and `d > 0` returns two roots, `x₁ = (-b + √d)/(2a)` and `x₂ = (-b − √d)/(2a)`. Each condition and branch has its own region in the diagram, so readers can follow the path without guessing what happens next.

This is a control-flow diagram, not a general solver for every degenerate equation. When `a = 0` and `b = 0`, the diagram returns `NIL` without checking `c`. The equation is then `c = 0`: if `c = 0`, every `x` is a solution; if `c ≠ 0`, there is no solution. So `NIL` alone does not distinguish these outcomes. A complete solver needs separate result states for “no solution” and “infinitely many solutions.”

Dijkstra's rationale is that these three structures make paths and outcomes easier to reason about; if `goto` can transfer control from any point to any other point, that reasoning becomes impractical. Go still has `goto`, but most program flow can be written with sequence, selection, and iteration; avoid arbitrary jumps that hide the processing order.

This is a model for keeping flow visible, not a requirement that every Go function have exactly one `return`. Guard clauses and early returns can expose error branches, reduce nesting, and keep the success path straight; check that every path still handles state and cleanup under its contract. The [control-flow note](/en/notes/go/flow/) covers branch, loop, and control-transfer choices in more detail.

## Draft first, then revise for clarity

An initial function is often long, repetitive, deeply nested, or full of temporary names. Martin says his unit-test suite covers those clumsy lines of code; he writes the draft first, then renames, extracts functions, removes duplication, reduces temporal coupling, and reshapes the code while keeping the tests passing. For Go, the transferable lesson is to check important behavior before refactoring and reuse those checks to protect the contract; it does not call for one test per line. See [the behavior-testing note](/en/notes/go/testing-behavior-boundaries-and-top-down/) for tests organized around behavior boundaries.

## Functions are the system's language

A system is described with words the programming team chooses. Domain names and contexts show the **things** being discussed; function names show the **actions** applied to them. For example, `approveTransfer(transfer)` reads like a short sentence: approve a transfer. A useful function hierarchy keeps telling the business story through those names, while implementation details stay below.

The goal is therefore not merely to make functions short or satisfy a set of heuristics. Functions should fit together into a consistent language precise enough for readers to understand what the system does before jumping into every implementation detail. That is the deeper reason to choose names, boundaries, and abstraction levels carefully.

## Predict before reading

**1.** Call `appendScore(scores, 40)` and discard its result. Does `len(scores)` change? What happens to the backing array when there is capacity left and when it is full?

**2.** After `first := sequence(); other := first`, what do successive calls to `first()` and `other()` return?

**3.** If `sumAll` were changed to assign `nums[0] = 99` for nonempty input, could a call using `values...` change `values`?

**4.** In the two-defer example, replace `value = 2` with `value = 7`. What prints, and why are both values not seven?

**5.** What do `printPointer` and `printValue` print in `showDeferredReceivers`? When is the receiver each call keeps determined?

**6.** When should `render(page, true)` become two separately named functions, and when might a boolean remain clear enough?

**7.** Why can it make sense for `Pop` to return and remove an element together? What could happen if it were split into `Top` followed by `RemoveTop`?

**8.** When should a function return values directly, and when is an output buffer such as the one passed to `io.Reader.Read` the right contract?

**9.** In the sequence, selection, and iteration model, which structures appear in `read file → if data remains, process it → repeat until EOF`? Why can an arbitrary `goto` make a bug harder to trace?

**10.** A `LineCounter` with static state may work in a single-threaded program. What changes if multiple goroutines call `count` at the same time, and what two approaches does the book suggest?

**11.** Why is “functions are verbs, contexts are nouns” useful when choosing names? Write a function name and object that read as a clear sentence.

**12.** The `QUAD` diagram reaches `a = 0, b = 0`. If `c = 0`, what are the solutions? What if `c ≠ 0`, and why does `NIL` fail to describe both cases?

**Explanations:**

1. `len(scores)` remains 2 because the function receives a copy of the slice header. With spare capacity, `append` may write to the backing array already used by `scores`, but the caller still needs to reslice or assign the result to use the new length. At full capacity, `append` allocates a new backing array; discarding the result means the caller does not receive that new slice.
2. One and then two: both function values retain the same state variable. Calling the factory again creates separate state.
3. Yes. A slice passed with `...` can still share its backing array. Preserving input requires avoiding mutation or making a suitable copy.
4. Seven and then one. The closure reads the variable at execution time, while `fmt.Println(value)` already evaluated its argument when registered. LIFO determines which call runs first.
5. `printPointer` prints `done`; `printValue` prints `queued`. `defer` evaluates each receiver at registration, keeping either a copy of the struct value or a copy of the pointer address. The copied address still points to the mutated object.
6. If the flag changes the operation's meaning, separate names can reveal intent; if it is a small property of the same operation, a boolean may remain clear. Three arguments are a signal to review the signature, not a compiler limit.
7. `Pop` can keep reading and removing the element in one synchronized operation. If those steps are separate, another goroutine can change the stack between calls, so the caller may remove an element different from the one it just observed.
8. Return values directly when the function calculates data for the caller. An output buffer fits when writing into caller-owned storage is part of the API, as with `io.Reader.Read`; otherwise, an output pointer can obscure the data flow.
9. The ordered steps form a sequence; “data remains” is a selection; repeating until EOF is iteration. An arbitrary `goto` can skip intermediate steps or jump to many destinations, making it harder to tell which path ran and which state is valid.
10. Multiple goroutines could race while updating `nLines` or using the shared file. The book suggests synchronizing each `count` call or making `LineCounter` a real instance with separate state for each operation; the right choice depends on the contract and state lifetime.
11. A noun identifies the object or context; a verb names the action. `approveTransfer(transfer)` reads as “approve a transfer,” so the function name shows what happens and to which object.
12. When `a = b = c = 0`, `0 = 0` is true for every `x`, so there are infinitely many solutions. When `a = b = 0` but `c ≠ 0`, the equation `c = 0` has no solution. Returning `NIL` for both loses the distinction; a complete solver must represent the two outcomes separately.

## References

- [Go specification: function types](https://go.dev/ref/spec#Function_types), [calls](https://go.dev/ref/spec#Calls), [function literals](https://go.dev/ref/spec#Function_literals), [return statements](https://go.dev/ref/spec#Return_statements) — signatures, value passing, variadic calls, closures, and named results.
- [Defer statements](https://go.dev/ref/spec#Defer_statements), [Defer, Panic, and Recover](https://go.dev/blog/defer-panic-and-recover) — argument timing, ordering, and named results.
- [Go memory model](https://go.dev/ref/mem) — concurrent access to shared data must be serialized with channels or synchronization primitives.
- [Go specification: goto statements](https://go.dev/ref/spec#Goto_statements) — Go's `goto` syntax and scope restrictions.
- [Effective Go](https://go.dev/doc/effective_go) — multiple results and function usage.
- [Go Code Review Comments: Named Result Parameters](https://go.dev/wiki/CodeReviewComments#named-result-parameters), [Don’t Panic](https://go.dev/wiki/CodeReviewComments#dont-panic), [Handle Errors](https://go.dev/wiki/CodeReviewComments#handle-errors) — how to choose named results and handle errors in Go.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — prioritize clarity and simplicity for readers; avoid unnecessary abstraction layers.
- [os.Exit](https://pkg.go.dev/os#Exit) — process termination without deferred calls.
- [io.Reader](https://pkg.go.dev/io#Reader) — an API that intentionally uses an output buffer.
- [Go FAQ: Why does Go not have exceptions?](https://go.dev/doc/faq#exceptions) — ordinary errors are generally returned as `error` values alongside results; `panic`/`recover` are for truly exceptional situations.
- Robert C. Martin, *Clean Code*, 2nd ed., chapter 8, “Function Heuristics,” PDF pp. 188–215 — arguments, CQS, errors, duplication, side effects, and function structure. The principles are adapted to Go semantics; exception-based advice is not translated into `panic`.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 6, PDF pp. 149–153 and 158–162 — named results, shadowing, and how Go evaluates `defer` arguments and receivers.

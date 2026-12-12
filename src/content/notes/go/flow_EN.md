---
title: "Control flow: following branches and loop iterations"
category: "Go"
tags: ["golang", "basics", "flow-control", "loops"]
description: "Follow if, switch, for, and range to determine which branch runs, where a loop stops, and which variables are reused or newly created."
updated: 2026-11-28
translationKey: "go/flow"
---

The string `"8080"` can become a valid port number; `"abc"` cannot be read as a number; `"70000"` can be read but falls outside the accepted range. These paths need different conditions. Control flow expresses when to continue, choose another branch, or stop altogether.

This article assumes [variables, types, and blocks](/en/notes/go/variables/). Examples are independent: declare functions at package scope, put statements inside functions, and add the imports identified near each example. Output comments describe expected results.

## if: test a condition and limit a variable's scope

An `if` condition must be boolean. Zero or an empty string cannot stand for `false`, and parentheses around the condition are unnecessary.

```go
items := []string{"book", "pen"}
if value := len(items); value == 0 {
    fmt.Println("empty")
} else {
    fmt.Println(value) // 2
}
// value is not in scope here.
```

The initialization before `;` runs once before the condition is checked. With two elements, `value == 0` is false and execution enters `else`. `value` exists throughout this `if` statement, including its associated `else if` and `else` branches, and then goes out of scope. Declaring it here expresses that it belongs to this decision.

If initialization requires several steps, write them before the `if` to keep the flow readable. Place `else` on the same line as the preceding `}`: Go's semicolon-insertion rules mean another line layout may no longer form a valid `if` statement.

## Return early to expose the successful path

Implement the three port cases in a function. [Functions](/en/notes/go/functions/) explains multiple-result syntax; here, follow the point at which execution ends.

```go
func parsePort(raw string) (int, error) {
    port, err := strconv.Atoi(raw)
    if err != nil {
        return 0, fmt.Errorf("parse port: %w", err)
    }
    if port < 1 || port > 65535 {
        return 0, fmt.Errorf("port outside range: %d", port)
    }
    return port, nil
}
```

Import `strconv` and `fmt`. For `"abc"`, `Atoi` returns an error and the first `return` ends the function; range validation never executes. For `"70000"`, conversion succeeds but the second condition holds, so the function ends with a domain error. For `"8080"`, both error branches are skipped and the function returns `(8080, nil)`.

`port < 1 || port > 65535` combines two invalid cases with OR. This example deliberately rejects port zero; some APIs give zero another meaning, so accepting it requires a different contract. Conversion to `int` establishes numeric form without establishing business meaning.

Ending each error branch immediately leaves the successful path reading straight down. There is no need for an extra `else` around everything following a `return`.

The same choice is easier to see by comparing two versions of one rule: publishing is allowed only when the account is active, the user has permission, and the draft is ready.

```go
func canPublishNested(active, allowed, ready bool) bool {
	if active {
		if allowed {
			if ready {
				return true
			}
		}
	}
	return false
}
```

Here, each true condition permits one more level of nesting. When a condition is false, execution falls through to the end and returns `false`; readers must follow all three levels to see the successful path.

```go
func canPublish(active, allowed, ready bool) bool {
	if !active {
		return false
	}
	if !allowed {
		return false
	}
	if !ready {
		return false
	}
	return true
}
```

Both functions have the same contract: the result is `true` only when all three inputs are `true`. The second returns as soon as a condition fails, so the end of the function is the successful path. That is why guard clauses often reduce nesting; they do not change the business rule. Check order still matters when each failure has a distinct message or a check has side effects. Keep a nested block when it represents a real scope, such as work that only makes sense inside one branch.

Chapter 2 of *100 Go Mistakes* also illustrates the idea with a `join` function: validate two strings, call a concatenation function that may return an error, then limit the result’s length. The deeply nested version can be correct, but readers must keep several parent conditions in mind to understand the path. The flatter version moves failures to the top and lets the successful path continue downward. This reduces cognitive load when branches really end the function; it is not a rule to remove every `else` or nested block.

## switch selects one matching case

When several branches examine the same value, `switch` puts the alternatives together:

```go
switch os := runtime.GOOS; os {
case "darwin", "linux":
    fmt.Println("Unix-like")
default:
    fmt.Println(os)
}
```

Import `runtime` and `fmt`. Initialization gives the operating-system string the local name `os`; this variable is unrelated to the `os` package. Either `"darwin"` or `"linux"` selects the shared case body. Other systems reach `default`. Output therefore depends on the system running the program.

An expression switch selects the first matching case and finishes after that case; no `break` is needed at each case's end. Comparisons must obey type and equality rules. For example, an ordinary expression switch cannot use a slice to compare two slices directly.

Omitting the expression means `switch true`, allowing different conditions:

```go
hour := 10
switch {
case hour < 12:
    fmt.Println("morning")
case hour < 17:
    fmt.Println("afternoon")
default:
    fmt.Println("evening")
}
```

Ten satisfies both initial conditions, but only `morning` is printed because the first case wins. Reversing them would put ten in `afternoon`; order belongs to the logic. This example assumes `hour` is already within 0–23 and does not validate other inputs.

`fallthrough` is an explicit exception: after the current case, it executes the next case's body without testing that case's condition. If several values merely share handling, grouping them in one `case` is usually clearer. A **type switch** examines an interface's dynamic type under separate rules; it does not allow `fallthrough`.

## for: follow initialization, condition, and the next step

Go uses `for` for counted loops, conditional loops, and loops with no condition:

```go
for i := 0; i < 3; i++ {
    fmt.Println(i)
}
// 0
// 1
// 2

sum := 1
for sum < 16 {
    sum *= 2
}
fmt.Println(sum) // 16

finished := false
for {
    if finished {
        break
    }
    finished = true
}
```

The first loop initializes `i` once. It checks `i < 3` before each iteration, then performs `i++` after the body to prepare the next one. At three, the condition fails and the body no longer runs. The second loop needs no separate counter: its state is 1 → 2 → 4 → 8 → 16, when the condition becomes false.

The third loop has no condition and cannot stop by itself. On its first iteration, `finished` is false and becomes true; on the next, `break` exits. This small model explains looping until a stop signal. It is not a concurrent waiting technique: real waiting needs suitable signaling to avoid spinning or a data race.

`continue` skips the remaining body and advances to the next iteration; in a three-part `for`, the post statement still runs. An unlabeled `break` exits the innermost surrounding `for`, `switch`, or `select` in the same function. `return` exits the whole function. Consequently, a `break` inside a switch nested in a loop normally exits the switch while leaving the loop running. A panic can also leave a loop through panic unwinding; it is not an ordinary loop-termination mechanism.

## range: understand what each value represents

For a slice, `range` can return an index and a copy of the element value. Write through the index to update the original list:

```go
nums := []int{2, 3, 4}
for i, value := range nums {
    nums[i] = value * 2
}
fmt.Println(nums) // [4 6 8]
```

Assigning only `value = value * 2` changes the temporary variable without writing `nums[i]`. Element-copy rules also apply when ranging over arrays. If an element is a pointer or contains references, its copy may still lead to shared data; copying an element is not deep cloning.

### Updating a struct in a slice: write through the element

Suppose each account is a struct with a balance. The examples use `fmt`; `account` in the first loop is a copy of the struct for that iteration:

```go
type Account struct {
    balance int
}

accounts := []Account{{100}, {200}, {300}}
for _, account := range accounts {
    account.balance += 1000
}
fmt.Printf("%+v\n", accounts)
// [{balance:100} {balance:200} {balance:300}]
```

The addition changes only the copy, so the balances in the slice stay the same. To update every element, use its index to write back into the slice:

```go
type Account struct {
    balance int
}

accounts := []Account{{100}, {200}, {300}}
for i := range accounts {
    accounts[i].balance += 1000
}
fmt.Printf("%+v\n", accounts)
// [{balance:1100} {balance:1200} {balance:1300}]
```

A three-part `for` loop can do this too. It helps when you need direct control over the index, such as changing only selected positions. For a sequential pass over the whole slice, `for i := range accounts` is shorter and still writes to the actual elements.

Another option is to store pointers in the slice. `account` is still a copy, but it is a copy of an address that points to the same struct, so mutation through it is visible on the shared object:

```go
type Account struct {
    balance int
}

accounts := []*Account{
    &Account{balance: 100},
    &Account{balance: 200},
    &Account{balance: 300},
}
for _, account := range accounts {
    account.balance += 1000
}
for _, account := range accounts {
    fmt.Print(account.balance, " ")
}
// 1100 1200 1300
```

Choose `[]*Account` when identity and sharing the same object are part of the design; keeping the same type can also be natural when the rest of the program already works with pointers. Do not change the slice type just to avoid copying a small struct. A pointer slice makes sharing easier to spread and may be less CPU-cache-friendly because the program follows separate addresses. If performance is the reason, measure a real workload before choosing.

Range does not ask for the slice length again after each iteration. The expression after `range` is evaluated before the loop starts; for a slice, the loop keeps the traversal information it received initially, including the data position and initial length. This example uses `fmt`; trace it step by step:

```go
nums := make([]int, 3, 6)
copy(nums, []int{0, 1, 2})

for i, value := range nums {
    nums = append(nums, 10)
    fmt.Println(i, value, len(nums))
}
fmt.Println(nums) // [0 1 2 10 10 10]
```

At the start, the slice length is three, so the body runs exactly three times. The trace of `(index, value, len(nums))` is `(0, 0, 4)`, `(1, 1, 5)`, `(2, 2, 6)`. Each `append` assigns a new slice header to `nums`, with length four, then five, then six; it does not change the length the range loop received initially. Because capacity six was reserved, all three tens are written to the same backing array. Without known spare capacity, `append` might allocate another backing array; the iteration count is still unchanged. Do not use `range` when the intent is “keep going until every newly added item has been processed.” Use a loop whose condition follows the current queue.

The slice header is copied; the elements behind it are not. If the body changes an element in a still-shared backing array, a later read of that element can see the new value. Increasing the slice variable's length does not add indices to the range loop's original traversal. To reason about the exact number of iterations, track the initial and current lengths separately.

The stopping condition determines the outcome. If we replace range with the dynamic condition `i < len(nums)` while each iteration increments `i` and appends one element, the trace starts at `(i, len) = (0, 3)`, then `(1, 4)`, `(2, 5)`. The difference `len-i` stays three, so the condition never becomes false by itself. That loop has no normal stopping point; a loop processing a growing queue needs an explicit bound or a queue-consumption mechanism.

For an array, range works with an array value. Arrays are value types, so when element values are needed, an array expression is evaluated as a copy. Changing the original array in the loop body does not change the copy being traversed. These examples also use `fmt`:

```go
a := [3]int{0, 1, 2}
for i, value := range a {
    if i == 0 {
        a[2] = 10
    }
    fmt.Print(value, " ")
}
fmt.Println(a) // 0 1 2 [0 1 10]
```

Ranging over a pointer to an array reads the original array, so a change to an element not yet reached can be observed:

```go
b := [3]int{0, 1, 2}
for i, value := range &b {
    if i == 0 {
        b[2] = 10
    }
    fmt.Print(value, " ")
}
fmt.Println(b) // 0 1 10 [0 1 10]
```

A pointer to a large array can avoid an array copy, but it is not automatically faster for every array; use it based on actual size and intent. The language has a subtle exception: when at most one range variable is declared and the expression or its `len` is constant, the range expression need not be evaluated. A channel expression is evaluated once as well: assigning the channel variable to a different channel in the body does not change the channel the loop is receiving from.

### A channel range keeps the channel it received at the start

Assume `fmt` is imported. The program below receives from `ch1` on every iteration. Assigning `ch = ch2` in the body changes the variable `ch`; it does not switch the loop to `ch2`:

```go
ch1 := make(chan int, 3)
ch1 <- 0
ch1 <- 1
ch1 <- 2
close(ch1)

ch2 := make(chan int, 3)
ch2 <- 10
ch2 <- 11
ch2 <- 12

ch := ch1
for value := range ch {
    fmt.Println(value)
    ch = ch2
}
// Prints 0, 1, 2

close(ch) // Closes ch2; the range above already received all of ch1.
```

This example is for tracing expression evaluation, not a pattern for switching channels while receiving. If the program must choose among channels on each iteration, `select` expresses that intent more clearly. Reassigning `ch` still affects later statements, such as the `close(ch)` here.

Strings give the two iteration values different meanings. This example uses `fmt`:

```go
for byteIndex, r := range "éa" {
    fmt.Println(byteIndex, r)
}
// 0 233
// 2 97
```

`é` uses two UTF-8 bytes, so `a` starts at offset two. `r` is a decoded rune with code point 233 or 97, rather than the byte at that offset. A user-visible character may contain several runes, including combining marks or some emoji sequences. At invalid UTF-8, range produces replacement rune `U+FFFD` and advances one byte at the error position.

Other sources have their own traversal contracts:

| Source | Behavior to remember |
| --- | --- |
| Map | Produces key/value pairs; order is unspecified, can differ between iterations, and is not promised to be sorted or insertion order. A deleted entry not yet reached will not be produced; a new entry may or may not be produced during the iteration. |
| Channel | Receives until closure and consumption of buffered values |
| Nil slice or nil map | Executes zero iterations |
| Nil channel | Blocks forever unless something else terminates the function |

Go 1.22 added `for i := range 3`, producing 0, 1, and 2. Go 1.23 added range over iterator functions with appropriate signatures. These extensions are unnecessary for understanding the slice and string examples here.

### Map iteration: do not rely on order or newly added keys

A map is useful for lookup by key, but it is not an ordered list. Go does not promise insertion order, ascending key order, or the same order on the next iteration. If output needs a stable order, collect the keys into a slice and sort them before use:

Assume `fmt` and `sort` are imported:

```go
prices := map[string]int{"pear": 2, "apple": 1, "orange": 3}
keys := make([]string, 0, len(prices))
for key := range prices {
    keys = append(keys, key)
}
sort.Strings(keys)

for _, key := range keys {
    fmt.Printf("%s=%d\n", key, prices[key])
}
// apple=1
// orange=3
// pear=2
```

The stable order here comes from `sort.Strings`, not the map. For example, `encoding/json` has its own rule for sorting map keys when producing JSON; that is serializer behavior, not a guarantee of `range`, and it does not make maps ordered.

Go allows adding or deleting entries in the same goroutine that is iterating over a map. But a newly added key may be produced by the loop or skipped; the choice may differ across entries and iterations. Assume `fmt` is imported:

```go
m := map[int]bool{0: true, 1: false, 2: true}
visited := make([]int, 0, len(m))
for key, enabled := range m {
    visited = append(visited, key)
    if enabled && key < 10 {
        m[key+10] = true
    }
}
fmt.Println("visited:", visited)
```

The original keys 0, 1, and 2 are visited; keys 10 and 12 are added to the map, but each new key may or may not appear in `visited`. Its order is also unspecified. The `key < 10` condition prevents a new key from creating another layer of keys, so this example shows one insertion step. If the result must be predictable, read the original map and write to a separate destination map; newly created keys then cannot enter the active traversal:

```go
next := make(map[int]bool, len(m)*2)
for key, enabled := range m {
    next[key] = enabled
    if enabled && key < 10 {
        next[key+10] = true
    }
}
fmt.Println(next) // map[0:true 1:false 2:true 10:true 12:true]
```

This example assumes only one goroutine accesses `m`. The rule for adding keys during range does not allow concurrent map reads and writes; concurrent access needs its own synchronization.

Here, `fmt` prints the keys in a consistent order. That is a formatting rule of the `fmt` package; it does not change the unspecified order of iterating over a map with `range`. Code that later ranges over `next` still must not rely on key order.

## Taking a range variable's address is not taking an element's address

A variable receiving a slice value still contains a copy of the element. Taking its address does not turn it into the address of the slice slot. The example uses `fmt` to print the result:

```go
values := []int{10, 20, 30}
var copies []*int
for _, value := range values {
    copies = append(copies, &value)
}

var elements []*int
for i := range values {
    elements = append(elements, &values[i])
}

*copies[0] = 99
*elements[0] = 99
fmt.Println(values) // [99 20 30]
```

`copies` holds addresses of the range variables, each of which still contains a copy. With Go 1.22 language semantics or newer, a range variable declared with `:=` is created separately for each iteration; in an older module, the pointers may all refer to a reused variable. Either way, these are not addresses of elements in `values`. `elements` points directly to the three slice slots. This matters when updating an element through a pointer or retaining a reference to the correct element after the loop.

If `values` were a slice of structs and we stored `&value` in a map, the map would hold addresses of the copies created by range. With Go 1.22 or newer, each key could point to a distinct copy; with an older language version, several keys could point to the reused variable and eventually see the last element. If the map should point back to structs in the slice, take addresses by index, such as `&customers[i]`. If the map should own independent copies, create a separate copy variable during each iteration and store its address. Choose based on the ownership you want, not just the shorter syntax.

For example, suppose a map should point to the actual `Customer` elements in the slice. The example uses `fmt` to print the updated balance:

```go
type Customer struct {
    ID      string
    Balance int
}

customers := []Customer{{ID: "a", Balance: 10}, {ID: "b", Balance: 20}}
byID := make(map[string]*Customer, len(customers))
for i := range customers {
    customer := &customers[i]
    byID[customer.ID] = customer
}
byID["a"].Balance += 5
fmt.Println(customers[0].Balance) // 15
```

Taking `&customer` in `for _, customer := range customers` means something different: it is the address of the iteration variable, not the address of `customers[i]`. Since Go 1.22, a variable declared with `:=` has a separate instance per iteration, so the addresses no longer automatically alias; they still point to copies, so changing a copy does not change the slice element. Under older language semantics, several addresses may point to the reused variable. Use `&customers[i]` when the map must point to the original data.

When a ranged element contains a pointer, slice, map, or channel, copying the element is still a shallow copy: direct struct fields are copied, while references inside can still lead to shared objects. Changing `value.Balance` does not update the original struct; changing `value.Profile.Name` may update the profile that both the original and copy point to. Distinguish changing a field in the copy from changing data through a shared reference.

## Per-iteration variables and closures depend on language version

A closure can retain a loop variable to read after the loop. Closures let us observe the variable without goroutines or nondeterministic scheduling. The example calls the closures and prints their retained values with `fmt`:

```go
var readers []func() int
for _, value := range []int{10, 20, 30} {
    readers = append(readers, func() int { return value })
}
fmt.Println(readers[0](), readers[1](), readers[2]()) // 10 20 30
```

This output requires Go 1.22 or newer language semantics: loop variables declared with `:=` are separate for each iteration. The first closure retains the variable holding ten; the second retains the one holding twenty. The rule also affects three-part loops with variables declared in their initialization.

| Iteration | Value when the closure is created | Value read when called after the loop (Go language version ≥ 1.22) |
| --- | ---: | ---: |
| 1 | 10 | 10 |
| 2 | 20 | 20 |
| 3 | 30 | 30 |

With an older language version, all three closures in the `:=` form may read the final value, 30, because they refer to one reused variable. This table describes what a closure sees when called after the loop; it does not predict execution order if each closure is a goroutine.

If you declare `var value int` before the loop and use `for _, value = range ...`, every iteration assigns the same variable, and all three closures read thirty after the loop. Before Go 1.22 semantics, even the `:=` form reused variables across iterations. The [Go 1.22 changes](https://go.dev/doc/go1.22#language) document this transition. The package's applicable language version, normally declared by the `go` line in `go.mod`, matters alongside the installed toolchain. For goroutines, passing a value as a function argument remains an explicit way to show data for that invocation; shared-data synchronization is a separate concern.

When a closure runs in a goroutine, the loop-variable rule is the same, but scheduling adds another factor: a goroutine may read the variable before or after the next assignment. The `WaitGroup` below only keeps the caller waiting for the goroutines; it does not choose print order or make a shared variable safe:

```go
var wg sync.WaitGroup
for _, value := range []int{10, 20, 30} {
    wg.Add(1)
    go func() {
        defer wg.Done()
        fmt.Println(value)
    }()
}
wg.Wait()
```

This snippet needs `fmt` and `sync`. With Go 1.22 or newer language semantics, each closure retains its own iteration variable, so it prints 10, 20, and 30 in an unspecified order. With older semantics, the closures read one variable that the loop keeps updating; concurrent reads and writes are a data race, so do not treat a particular output—such as three 30s—as guaranteed. Solve both the captured value and completion order if the program requires a specific order.

This example avoids relying on old or new loop-variable capture behavior:

```go
for _, value := range []int{10, 20, 30} {
    go func(value int) {
        fmt.Println(value)
    }(value)
}
```

Each call receives a copy of the value at that point. However, if `value` is a pointer, map, channel, or slice, the copy can still refer to shared data; synchronization is needed if goroutines access mutable data concurrently. The print order is also unspecified because goroutines may run on different schedules. Passing an argument answers “which value does this goroutine receive?”; it does not by itself handle lifetime or synchronization.

## Exiting several nested levels

An unlabeled `break` targets the nearest surrounding `for`, `switch`, or `select` in the same function. So when a `switch` is inside a `for`, a `break` in one case ends only the `switch`; the `for` keeps running. The first example below prints through four, even though its intent is to stop when `i == 2`. Both snippets use `fmt`:

```go
for i := 0; i < 5; i++ {
    fmt.Print(i, " ")
    switch i {
    case 2:
        break // Exits only the switch.
    }
}
// 0 1 2 3 4
```

Label the loop to make the intended `break` target explicit:

```go
loop:
for i := 0; i < 5; i++ {
    fmt.Print(i, " ")
    switch i {
    case 2:
        break loop
    }
}
// 0 1 2
```

This label does not create an arbitrary jump like `goto`; `break loop` still only exits the labeled loop. Naming a label for its purpose, such as `readlines`, makes the exit target clear. The Go standard library also uses labeled `break` when code must exit a loop around a `switch` or `select`.

```go
outer:
for i := 0; i < 5; i++ {
    for j := 0; j < 5; j++ {
        if i*j > 10 {
            break outer
        }
    }
}
```

The condition first holds at `i=3`, `j=4`. `break outer` exits the labeled outer loop, so later values are never reached. An unlabeled `break` there would only exit the `j` loop. `continue outer` skips the rest of the outer iteration and advances the `i` loop.

The same rule applies when a `select` is inside a loop: an unlabeled `break` exits only the `select`. To end the whole loop when a stop signal arrives, label the loop and use a labeled `break`. Assume `done` and `items` are declared channels, and `handle` processes one item:

```go
loop:
for {
    select {
    case <-done:
        break loop
    case item, ok := <-items:
        if !ok {
            break loop
        }
        handle(item)
    }
}
```

If the `<-done` case uses only `break`, execution exits the `select` and returns to the top of `for`. Once `done` is closed, that case is always ready, so the loop can spin instead of stopping. `break loop` makes the intended exit level explicit.

A label is useful when “leave both loops” is exactly the intended action. If understanding a fragment requires several labels, extracting the search or check into a function with `return` can clarify its responsibility.

## defer in a loop: it runs when the function ends, not the iteration

`defer` schedules a call for when its containing function is about to return, in last-in-first-out order. A `for` body does not create a separate function return for each iteration. If a loop opens a resource and defers its close, resources generally remain open until the containing function returns:

Assume `os` is imported; `process` represents the work that reads from the file.

```go
for _, path := range paths {
    file, err := os.Open(path)
    if err != nil {
        return err
    }
    defer file.Close()
    if err := process(file); err != nil {
        return err
    }
}
```

With many files, this can keep many file descriptors open at once; if the containing function waits for a long time or never returns, they remain open for that whole period. Move one item's work into a helper so each call has its own return point:

```go
func processFile(path string) error {
    file, err := os.Open(path)
    if err != nil {
        return err
    }
    defer file.Close()
    return process(file)
}

func processAll(paths []string) error {
    for _, path := range paths {
        if err := processFile(path); err != nil {
            return err
        }
    }
    return nil
}
```

When `processFile` returns, `Close` runs before the loop continues with the next file. An immediately invoked anonymous function inside the loop creates the same per-iteration return point; a named helper is often easier to read and test. Consider removing `defer` and closing manually only when measurement shows function-call overhead matters. Then make sure every error path closes the file. The example intentionally does not handle the error returned by `Close`; for writes where a close error matters, collect and handle it instead of discarding it.

## Trace the flow yourself

**1.** Replace `nums[i] = value * 2` with `value = value * 2`. Does `nums` change?

**2.** With `hour=10`, put `case hour < 17` before `case hour < 12`. Which branch runs?

**3.** In the closure example, replace each iteration's declaration with a preexisting `value` assigned using `=`. Why does the post-loop output change even with Go 1.22 or newer?

**4.** In the `append` example, why does `nums` contain six elements after the loop while the body ran only three times?

**5.** If `defer file.Close()` moves into a helper called on each iteration, when does the file close?

**6.** If the first example uses `i < len(nums)` instead of `range` and still appends one element each iteration, what happens to the stopping condition?

**7.** What do both versions return for `canPublish(true, false, true)`? At which check does the guard-clause version stop?

**8.** In a `[]*Account` slice, why does `account.balance += 1` mutate the object, while `account = &Account{}` does not replace the pointer in the slice element?

**9.** Why should map iteration not be trusted to return keys in a particular order? Which part of the example creates alphabetical output?

**10.** In the example that adds keys to `m` during range, why might `visited` contain or omit 10 and 12? What changes when the code writes to `next`?

**Explanations:**

1. No. Only the copied element in `value` is reassigned; updating an integer slice requires writing through its index.
2. The `<17` branch runs because it matches first. Switch does not choose the “most specific” condition automatically.
3. All functions read the same variable, whose final value is thirty. Fresh-per-iteration semantics apply to variables the loop declares, not an existing variable it assigns.
4. Range received a slice of length three at the start. `append` changes the current header in `nums`, but it does not add indices to the range traversal.
5. The defer runs when the helper returns, so the file closes before processing continues with the next iteration.
6. `i` and `len(nums)` both increase by one per iteration, so their difference stays the same and the condition remains true. That condition does not stop the loop.
7. Both return `false`. The guard-clause version stops at `if !allowed`; it no longer needs to check `ready`.
8. `account` is a copy of the pointer. Mutating through it reaches the shared struct; assigning to `account` changes only the copy. Assign to `accounts[i]` to replace the pointer stored in the slice.
9. Go does not promise insertion order, sorted order, or the same order on each map iteration. `sort.Strings(keys)` creates the order; the map is only looked up using those sorted keys.
10. The specification allows a newly created entry to be produced or skipped during the same iteration. `next` receives the result while `m` remains unchanged, so new keys cannot enter the active traversal.

## References

- [Go specification: if](https://go.dev/ref/spec#If_statements), [switch](https://go.dev/ref/spec#Switch_statements), [for and range](https://go.dev/ref/spec#For_statements) — branch selection and iteration values.
- [Go specification: defer](https://go.dev/ref/spec#Defer_statements) — execution time and LIFO order.
- [Go specification: map iteration and break](https://go.dev/ref/spec#For_statements) — map traversal order, adding/removing entries during traversal, and the target of an unlabeled `break`.
- [encoding/json](https://pkg.go.dev/encoding/json) — the package's own rule for encoding map keys as JSON object keys.
- [The `fmt` package](https://pkg.go.dev/fmt#hdr-Printing) — `fmt` formats maps in key-sorted order; checked on 2026-11-28.
- [Go 1.22 language changes](https://go.dev/doc/go1.22#language) — loop variables and integer range.
- [Go 1.23 release notes](https://go.dev/doc/go1.23) — range over function iterators.
- [Fixing For Loops in Go 1.22](https://go.dev/blog/loopvar-preview) — language-version condition for the loop-variable change.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #63, PDF pp. 218–220 — goroutine closures, loop variables, and passing a value as a function argument.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 4, #30–#35, PDF pp. 115–132 — range copies, element addresses, map iteration, `break` targets, `defer` lifetime, and the chapter summary.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 2, #2 “Unnecessary nested code,” PDF pp. 29–32 — compares nested code with early returns; guard clauses reduce nesting when they preserve the intended contract, rather than acting as an absolute rule.

---
title: "Data races and race conditions: execution order and protection boundaries"
category: "Fundamentals"
tags: ["concurrency", "distributed-systems", "basics"]
description: "Trace memory accesses and interleaved requests to learn when to synchronize data and when to protect a whole business invariant."
updated: 2026-11-28
translationKey: "fundamentals/concurrency_race"
---

Two customers place an order for the last item. Every individual read and write is locked, yet both orders are accepted. There is no contradiction: a lock can protect data from simultaneous access while still leaving a multi-step decision exposed.

This article follows two different boundaries. A **data race** asks whether goroutines make conflicting, unsynchronized accesses to the same memory. A **race condition** asks whether the whole operation remains correct when its steps interleave in a different schedule. We will start with a counter, then use inventory to see why answering the first question does not settle the second.

The examples use Go, and each code block is independent. The two versions of `Inventory.Buy` are alternatives and should not be declared together. Put statements inside `main`, declare types and functions at package scope, and add the `fmt`, `sync`, or `sync/atomic` imports where used. Some snippets are intentionally incorrect to show a failure; comments identify them.

## A data race is an unordered conflict between accesses

Consider two goroutines incrementing the same counter:

```go
var count int
var wg sync.WaitGroup

for i := 0; i < 2; i++ {
    wg.Add(1)
    go func() {
        defer wg.Done()
        count++ // Intentionally incorrect: both goroutines update count without synchronization.
    }()
}

wg.Wait()
fmt.Println(count) // We cannot conclude that the result is always 2.
```

`count++` looks like one statement, but conceptually it reads the old value, adds one, and writes the new value. If both goroutines read `0`, each computes `1`, and the later write can overwrite the earlier one. The result can then be `1` instead of `2`.

A data race does not require two CPUs to execute their instructions at precisely the same instant. What matters is whether conflicting accesses can overlap in the execution schedule without a synchronization relation ordering them. Here, both goroutines access the memory occupied by `count`, including a write, but no lock, atomic operation, or channel exchange connects the increments.

`wg.Wait()` only makes the main goroutine wait until both goroutines finish before printing. It does not order one increment before the other. Waiting for work to finish and protecting data while that work runs are separate responsibilities.

Go does not treat every racy program as though all of its semantics disappear. The memory model places some limits on what an implementation may do, but that does not make a racy result something we can rely on. Unsynchronized accesses to multiword values can also produce inconsistent states. The right response is to remove the race instead of guessing which incidental output will occur.

### Two slice headers can still use the same array

Not every concurrent `append` causes a race. In the opening example for #69, `s := make([]int, 1)` has length 1 and capacity 1. Each goroutine appends to a slice that has no remaining capacity, so each call must create its own backing array. They only read the original element, then write to two different arrays:

```go
s := make([]int, 1) // len == cap == 1
results := make(chan []int, 2)

go func() { results <- append(s, 10) }()
go func() { results <- append(s, 20) }()

left, right := <-results, <-results
fmt.Println(left, right) // [0 10] and [0 20], in either order
```

This conclusion depends on two specific conditions: neither goroutine writes to `s` or its existing element, and each append exceeds capacity. If `s` has spare capacity, `append` may write into the shared array.

Copying a slice value copies its description—pointer, length, and capacity—not the elements behind it. This can cause a data race if two goroutines append into the same unused position in that backing array:

```go
backing := make([]int, 1, 2)
backing[0] = 7

left := backing[:1]
right := backing[:1]

var wg sync.WaitGroup
wg.Add(2)
go func() {
    defer wg.Done()
    left = append(left, 10)
}()
go func() {
    defer wg.Done()
    right = append(right, 20)
}()
wg.Wait()
```

`left` and `right` are different variables, so each goroutine owns a separate slice header. But both headers start at the same array, with length `1` and capacity `2`. Because one slot is available, both `append` calls write their new element to `backing[1]`. These are unordered writes to the same location.

Change the initial capacity from `2` to `1` and the mechanics change: each append must allocate a new backing array because the old one has no room. Both writes then go to separate arrays. That condition applies only to this example; if other code still mutates shared old data, those accesses still need synchronization. To avoid depending on capacity, make independent copies or protect operations on shared memory with the same synchronization mechanism. The [Go specification](https://go.dev/ref/spec#Appending_and_copying_slices) describes how `append` reuses an array when capacity is sufficient. See also [Slices in Go](/en/notes/go/slices/) for a step-by-step model of `len`, `cap`, and backing arrays.

If each worker needs to append its own value, give it a separate array instead of letting workers share spare capacity:

```go
func appendToCopy(source []int, value int) []int {
    own := make([]int, len(source), len(source)+1)
    copy(own, source)
    return append(own, value)
}

source := []int{7}
results := make(chan []int, 2)
go func() { results <- appendToCopy(source, 10) }()
go func() { results <- appendToCopy(source, 20) }()

left, right := <-results, <-results
fmt.Println(left, right) // [7 10] and [7 20], in either order
```

Both calls only read `source`; each then allocates an array and copies the elements into it. The append writes to separate new slots. This costs `O(n)` copying and additional memory per worker. For `[]int`, as shown, the values are independent. If elements are pointers or contain slices or maps, the copy is shallow and the referenced objects may still be shared. When copying is not appropriate, protect appends with a lock or let one goroutine own the slice.

Reading two different indices of the same slice does not by itself create a data race when the array has been safely published, the slice header is not being changed concurrently, and each goroutine accesses a separate element. A built-in Go map has a different access rule: multiple goroutines may read it concurrently when no goroutine writes; once a writer is involved, synchronize all related map accesses, including operations on different keys. A map is one shared structure, not a set of independent slots that callers can update in parallel. The [mutex and shared-state lesson](/en/notes/go/mutexes-rwmutex-and-shared-state/) explains protecting a whole map or making a real snapshot.

## Happens-before tells us which operations are visible

The Go memory model helps answer this question: under what conditions is a read in one goroutine guaranteed to observe a write from another? We need to distinguish order within one goroutine from synchronization between goroutines.

Within one goroutine, operations follow the program's order. Across goroutines, we can infer order only from an edge guaranteed by Go synchronization. When operation A precedes operation B in program order or through a synchronization edge, and those edges form a chain, the transitive relation is called **happens-before**.

For example, a goroutine sends a signal after writing some data:

```go
var message string
ready := make(chan struct{})

go func() {
    message = "ready"
    ready <- struct{}{}
}()

<-ready
fmt.Println(message) // The synchronization guarantee makes this print "ready".
```

We can derive the result from each edge:

```text
write message
    happens-before
send on ready
    happens-before
completion of the matching receive
    happens-before
read message
```

Because the write precedes the send, and the send is synchronized before the matching receive completes, the read after that receive observes the sent value. The channel provides synchronization here; it does not make every later access to `message` automatically safe. If both goroutines later mutate the variable, those new accesses still need a protecting relationship.

Common synchronization edges in Go include:

| Earlier operation | Later operation ordered after it | What to keep in mind |
| --- | --- | --- |
| Writes before `go f()` | The start of `f` | A goroutine can start with state already set up; its exit does not create a reverse edge to its caller |
| A send of a value on a channel | Completion of the matching receive | The receiver can observe changes made before the send |
| Closing a channel | A receive that returns the zero value because the channel is closed | Receiving a value that was still buffered does not necessarily observe the close |
| A receive from an unbuffered channel | Completion of the matching send | This is an additional reverse synchronization edge specific to an unbuffered exchange |
| `Unlock` on a mutex | A later `Lock` on the same mutex returns | Data changed in the critical section can be read safely when all accesses follow the same mutex discipline |
| Atomic operation A is observed by atomic operation B | Atomic operation B | Go atomics form a sequentially consistent order; this does not combine multiple fields or business steps into a transaction |

A buffered channel still orders a send before completion of its matching receive. But a send can complete just because buffer space is available; it does not wait for the receiver to finish. Therefore, a send to a buffered channel does not imply the reverse edge “the receiver has finished processing.” If completion must be acknowledged, use a reply signal or another suitable waiting mechanism.

Go also provides **data-race-free sequential consistency**: if a program has no data races, each run is equivalent to some sequential ordering of its goroutines. This does not force every run to choose the same order. Two goroutines can write `1` and `2` under the same mutex without a data race, while the final value still depends on which goroutine locks first. If that order affects a business rule, the program must coordinate it explicitly.

## A race condition occurs when an execution schedule breaks an invariant

We will model inventory with a `stock` count. Initially, there is exactly one item. Two requests call this method:

```go
type Inventory struct {
    mu       sync.Mutex
    stock    int
    reserved int
}

func (i *Inventory) Buy() bool {
    i.mu.Lock()
    available := i.stock > 0
    i.mu.Unlock()
    if !available {
        return false
    }

    i.mu.Lock()
    i.stock--
    i.reserved++
    i.mu.Unlock()
    return true
}
```

This method locks every read and write, so the two goroutines never access its fields at the same time while the lock is held. However, it releases the lock between checking and decrementing. With `stock = 1`, this schedule is entirely possible:

| Step | Request A | Request B | `stock` | `reserved` |
| --- | --- | --- | ---: | ---: |
| 0 | | | 1 | 0 |
| 1 | Reads `stock > 0`, gets `true`, then unlocks | | 1 | 0 |
| 2 | | Reads `stock > 0`, also gets `true`, then unlocks | 1 | 0 |
| 3 | Decrements stock and increments reservations | | 0 | 1 |
| 4 | | Decrements stock and increments reservations | -1 | 2 |

Each memory access holds the mutex in turn, so this example has no data race, assuming all other code follows the same mutex discipline. But each request makes its decision from a read that can become stale. The invariant `stock >= 0` is broken and two orders claim the same item. This is a logical race condition: correctness depends on steps interleaving in a way the program has not controlled.

Change one condition: keep the lock across both the check and the update.

```go
func (i *Inventory) Buy() bool {
    i.mu.Lock()
    defer i.mu.Unlock()

    if i.stock <= 0 {
        return false
    }
    i.stock--
    i.reserved++
    return true
}
```

Starting from `stock = 1`, whichever request gets the lock first decrements stock to `0` and increments `reserved` to `1`. The other request can check only after obtaining the lock; it sees `stock <= 0` and returns `false`. Both fields change within one mutually exclusive region, so the invariant holds.

This conclusion has conditions: every read and update of `stock` and `reserved` must follow the same rule; the initial inventory must be valid; and these fields must belong to one process. A mutex in one process cannot lock data for another service. If inventory is stored in a database, the atomic boundary must live where the data is managed. For example, issue a conditional update such as `UPDATE inventory SET stock = stock - 1, reserved = reserved + 1 WHERE stock > 0` and check the number of affected rows, or use a transaction with suitable locking and isolation. Putting two SQL statements inside a transaction at an arbitrary isolation level does not prove the invariant is protected.

## Choose a tool for the boundary that needs protection

Do not choose a tool only because you have named the bug. First write down the invariant, then identify the exact data and steps that make up that invariant.

| Technique | Useful when | Limit to remember |
| --- | --- | --- |
| `sync/atomic` | One value can be changed with an available atomic operation, such as incrementing a counter | `Load`, compute, then `Store` is still multiple steps; an atomic on one field does not protect an invariant across fields |
| `sync.Mutex` | Multiple goroutines share and mutate state within one process | Every access path must use the same mutex; locking each getter/setter separately does not protect check-then-act |
| A channel with one goroutine owning the state | Goroutines need to exchange data, issue commands, or serialize updates through one owner | Sending a pointer does not prevent the sender from continuing to mutate the object; define who retains mutation rights after the send |
| Conditional update or transaction | Multiple processes change data managed by a database | Check the atomic boundary, isolation, retries, and side effects outside the database |
| Idempotency | The same request may be repeated after a timeout or retry | It does not stop two different requests from competing for the last item; the inventory invariant still needs protection |
| Immutable data | You can create a new state and publish it instead of allowing shared mutation | Replacing a reference or updating several related states still needs ordering |

For a counter increment, an atomic operation is enough:

```go
var count atomic.Int64

count.Add(1)
fmt.Println(count.Load())
```

`Add` performs one atomic increment. But if code calls `Load`, adds one with an ordinary expression, and then calls `Store`, two goroutines can still read the same old value and store the same result. Also, an atomic on `count` does not turn “if stock is available, decrement it and create a reservation” into one atomic unit.

A mutex fits process-local shared state. A channel fits communication or ownership when one goroutine should own the data. For example, one owner goroutine can receive `+1` deltas through a channel and update a local counter; no other goroutine writes that counter. Choosing by the boundary you must preserve prevents using an atomic for a multi-step workflow or holding a mutex over too small a region.

```go
updates := make(chan int)
done := make(chan int, 1)

go func() {
    total := 0 // Only this goroutine owns and mutates total.
    for delta := range updates {
        total += delta
    }
    done <- total
}()

updates <- 1
updates <- 1
close(updates)
fmt.Println(<-done) // 2
```

The main goroutine sends two messages; the goroutine that owns `total` receives each one and updates its local variable. Closing `updates` signals that there are no more deltas, while `done` returns the result after the owner finishes processing them. This replaces several goroutines mutating one variable with ordered communication; it does not protect another object that remains shared.

## What can the race detector establish?

Go can instrument a program with the data race detector by using the `-race` flag, for example `go run -race ./cmd/app` or `go test -race ./...` on a supported environment. When it reports a problem, it includes stack traces for conflicting accesses and where the goroutines were created. These are tool instructions; the examples in this article have not been run.

The race detector observes only execution paths that actually run. A test that misses a branch or a real workload that has not encountered an unlucky schedule may produce no warning. Therefore, no report does not prove the absence of data races. The detector also does not understand the rule “never sell more items than are in stock”: the incorrect `Inventory.Buy` above may produce no warning because every access is locked.

The race detector does not find **false sharing** either. Two goroutines can write different fields that do not conflict in the memory locations checked by Go’s memory model, while the fields still occupy one cache line and cause coherence traffic. This is a hardware performance issue, not a data race; see [profiling and cache locality in Go](/en/notes/go/profiling-cpu-memory-contention-and-traces/) for the mechanism and ways to measure it.

To look for logical race conditions, write the invariant, list the reads, checks, and writes, then try arranging them into valid interleavings. At each step, ask whether a value can become stale before it is used and whether the lock or transaction covers the whole decision. Tests and the race detector add evidence for paths they exercise; they do not replace reasoning about the invariant.

## Check your understanding

Two goroutines call `Inventory.Buy()` concurrently when `stock = 1`. After keeping the lock across the check and update, what result is valid?

Only one call returns `true`. It changes the state to `stock = 0`, `reserved = 1`; the other call checks after acquiring the lock and returns `false`. There is no data race because shared accesses use the same mutex, and the invariant holds because the mutex covers the whole operation that needs protection.

If the two `append` calls in the earlier example start with slices whose `len = 1` and `cap = 1`, what changes? Each call must allocate a new backing array, so the added elements no longer write to the same slot in the old array. If capacity returns to `2`, both may write to `backing[1]` and the race appears again. The result depends on the memory layout, not on whether the slice headers have different names.

Continue with [Slices in Go](/en/notes/go/slices/), [Maps in Go](/en/notes/go/maps/), [Channels](/en/notes/go/channels/), and [ACID](/en/notes/database/acid/) to see data-sharing boundaries in other contexts.

If a pointer is sent through a channel and the sender keeps mutating the object while the receiver reads it, has the data race disappeared? Not necessarily. A channel orders send and receive events, but it does not prohibit later accesses. The two sides must agree on ownership or use suitable synchronization.

Primary reading: *100 Go Mistakes and How to Avoid Them*, chapter 8, section 8.4 (PDF pp.194–201), the opening of chapter 9, section 9.9 (PDF p.236), and the append data-race example (PDF pp.237–238, read across R0229 and R0237). Current semantics were checked against the [Go Memory Model](https://go.dev/ref/mem), the [`sync`](https://pkg.go.dev/sync) and [`sync/atomic`](https://pkg.go.dev/sync/atomic) documentation, the [Data Race Detector](https://go.dev/doc/articles/race_detector), and the [Go specification for `append`](https://go.dev/ref/spec#Appending_and_copying_slices).

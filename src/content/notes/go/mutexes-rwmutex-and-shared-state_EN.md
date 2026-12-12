---
title: "Mutexes and RWMutexes in Go: protecting shared state"
category: "Go"
tags: ["golang", "concurrency", "mutex", "rwmutex", "shared-state"]
description: "Follow an invariant across concurrent requests to understand Mutex, RWMutex, lock scope, map and slice snapshots, and data ownership."
updated: 2026-11-08
translationKey: "go/mutexes-rwmutex-and-shared-state"
---

Two requests try to reserve the same product. Only one unit remains. Each request must check the quantity, decrease the available count, and increase the reserved count. If those steps are separated, both requests can see the last unit and both can succeed.

Concurrency separates *what* needs to happen from *when* it runs. Imagine a report that must fetch data from many websites: a sequential version may miss a 24-hour deadline as the number of sources grows, while independent I/O waits can overlap. A server can also accept a new request while an earlier one is waiting, reducing the queue. These benefits are conditional: there must be independent work and enough resources to serve it. In return, the program has more schedules to coordinate and shared data needs clear rules. A web framework that handles many requests concurrently does not protect an invariant those requests update together; a rare schedule-dependent failure can also be hard to reproduce. Keep goroutine, lock, and queue coordination within a recognizable boundary so the business rule still reads as one complete operation. [Goroutines](/en/notes/go/goroutines/) explains how work runs. This lesson focuses on a narrower question: when several goroutines touch the same state, which boundary must be protected?

## The check and update must be one decision

We store each product key with its remaining quantity and reserved quantity. For a product with five units in total, these invariants must always hold:

```text
available >= 0
available + reserved = 5
```

Initially, `SKU-7` has one available unit and four reserved units. Requests A and B both want to reserve the final unit.

```go
type ItemStock struct {
    Available int
    Reserved  int
}

type InventoryService struct {
    mu    sync.Mutex
    items map[string]ItemStock
}

func (i *InventoryService) Reserve(sku string) bool {
    i.mu.Lock()
    defer i.mu.Unlock()

    item, ok := i.items[sku]
    if !ok || item.Available <= 0 {
        return false
    }

    item.Available--
    item.Reserved++
    i.items[sku] = item
    return true
}
```

Add `import "sync"`. Initialize the example with `&InventoryService{items: map[string]ItemStock{"SKU-7": {Available: 1, Reserved: 4}}}`. The pointer receiver makes calls use the same `InventoryService` and mutex.

`Reserve` locks before checking. If A acquires the lock first, it reads `(1, 4)`, changes the state to `(0, 5)`, and unlocks. Only then can B enter the critical section, read `(0, 5)`, and return `false`. Each request checks the current state at the moment it is allowed to change it.

`ItemStock` is plain data; `InventoryService` is the coordinating component that owns the map and protects the business operation. Keeping concurrency code out of the model prevents an entity from becoming the place that stores locks and scheduling rules. The caller invokes one complete operation, while the service keeps the invariant next to the state it manages.

A region of code that multiple goroutines must not execute at the same time is a **critical section**. Here, the critical section is not just the decrement of `Available`; it includes the condition check, decrementing `Available`, incrementing `Reserved`, and writing the value back to the map. Together those steps form one business decision.

## Locking each access can still break an invariant

Now split the check and update into two separate lock sections:

```go
func (i *InventoryService) ReserveBroken(sku string) bool {
    i.mu.Lock()
    item, ok := i.items[sku]
    i.mu.Unlock()
    if !ok || item.Available <= 0 {
        return false
    }

    i.mu.Lock()
    defer i.mu.Unlock()

    item = i.items[sku] // read the new state, but do not check the condition again
    item.Available--
    item.Reserved++
    i.items[sku] = item
    return true
}
```

Assume the initial state is `(Available: 1, Reserved: 4)`. This schedule still respects the mutex for every individual read and write:

| Step | Request A | Request B | Available | Reserved |
| --- | --- | --- | ---: | ---: |
| 0 | | | 1 | 4 |
| 1 | Sees stock, then releases `Lock` | | 1 | 4 |
| 2 | | Also sees stock, then releases `Lock` | 1 | 4 |
| 3 | Holds `Lock`, changes the state to `(0, 5)`, then unlocks | | 0 | 5 |
| 4 | | Holds `Lock`, uses the stale check result and changes the state to `(-1, 6)` | -1 | 6 |

Assuming all other access paths follow the same mutex, the memory accesses are locked in turn, so this is not a data race. But both requests act on an outdated check. The business invariant is broken. This is a **race condition**: correctness depends on how steps interleave, even though each individual read and write is synchronized. See [Data races and race conditions](/en/notes/fundamentals/concurrency_race/) for the distinction.

So the lock-design question is not “does every read or write line have a lock?” It is “which complete decision must happen as one unit?” For `Reserve`, keeping `Lock` across both the check and the changes is necessary. If an invariant spans several fields or entries, the critical section must cover all of them.

## A mutex orders goroutines

`sync.Mutex` is an exclusive lock: only one goroutine can hold it at a time. Its zero value is ready to use. When a goroutine writes data and calls `Unlock`, the next `Lock` on that same mutex returns only after the prior unlock has established a synchronization relation. The next goroutine can rely on the protected state, provided every conflicting access follows the same locking protocol.

A lock does not identify the data that belongs to it. We must decide which state a mutex protects, then use that mutex for every read or write path that may conflict. Locking only a writer while allowing a reader to access the map freely is not enough. Likewise, a mutex in one process does not protect data updated by another process or an invariant stored in a database; those cases need a database- or service-level protocol.

Concurrent reads of an ordinary Go map are safe only when no goroutine is writing or deleting entries. When reads overlap writes, or when there are multiple writers, synchronization is needed. A map paired with a mutex is often straightforward to reason about because the data and its access rules stay close together.

## Assigning a map variable does not make a snapshot

Map and slice values can be assigned to other variables, but assignment does not duplicate all of the contents behind them. A new map variable still refers to the same map data. A new slice variable has its own descriptor but may point to the same backing array.

Chapter 9's summary calls slices and maps “pointers.” Read that as shorthand for data that may be shared, not as a claim that either is a Go `*T` pointer type: a slice is a descriptor that refers to a backing array, while assigning a map value preserves a reference to the same map data. Copying the variable therefore does not create an independent dataset. The [Go slices lesson](/en/notes/go/slices/) explains the descriptor, `len`, `cap`, and backing array in detail.

Consider a function that computes the average balance:

```go
type BalanceCache struct {
    mu       sync.RWMutex
    balances map[string]float64
}

func (c *BalanceCache) Average() float64 {
    c.mu.RLock()
    if len(c.balances) == 0 {
        c.mu.RUnlock()
        return 0
    }
    balances := c.balances
    c.mu.RUnlock()

    sum := 0.0
    for _, balance := range balances {
        sum += balance
    }
    return sum / float64(len(balances))
}
```

For a nonempty map, `balances := c.balances` copies only the map value; the loop still reads the original map. The empty-map case returns `0` while still holding the lock. If `AddBalance` writes at the same time, the reads and writes overlap. The short lock at the start does not protect the lookups in the loop.

If the loop is cheap, keep `RLock` for the entire iteration. If the work afterward is expensive, copy the actual key/value pairs into a new map under the lock and release it before computing:

```go
func (c *BalanceCache) Snapshot() map[string]float64 {
    c.mu.RLock()
    snapshot := make(map[string]float64, len(c.balances))
    for key, value := range c.balances {
        snapshot[key] = value
    }
    c.mu.RUnlock()
    return snapshot
}
```

Here the values are `float64`, so copying each value makes the data needed for reading independent. If a value is a struct containing a slice, map, pointer, or object that another goroutine can mutate, assigning the struct makes only a **shallow copy**. To process a snapshot after unlocking, copy any mutable data it depends on or define that data as immutable for the duration of use.

When requests can operate on separate data, another option is to give each task immutable input or its own copy, then collect results at a single, clearly owned point. This reduces the shared regions that need locks, but the cost of copying and merging still matters. If the work is naturally a producer/consumer relationship or several stages passing values, channels express that protocol more directly; the Channels and Pipeline lessons cover those patterns.

The two approaches have different costs. Holding the lock during iteration uses little extra memory but makes writers wait longer. Copying a snapshot costs time and `O(n)` memory, but expensive computation can happen after unlocking. Choose based on the actual collection size, processing time, and contention; neither approach is always best.

## Lock scope must fit the invariant

**Lock scope** is the interval during which a goroutine holds a lock; a **critical section** is the code that accesses shared state and must be protected. If the scope is too narrow, state can change between the check and the update. If it is too broad, other goroutines wait even while the current one does unrelated work.

Keep the lock around the state change, but avoid holding it during network or database calls, channel waits, slow logging, or uncontrolled callbacks. Those calls may take a long time, call back into the same object, or acquire another lock. If several mutexes must be acquired together, use one consistent order. For example, A holds `accountMu` and waits for `ledgerMu`, while B holds `ledgerMu` and waits for `accountMu`; neither can reach its unlock. Requiring every call path to acquire them in one global order rules out this cycle. Wait cycles and shutdown will be analyzed separately in the concurrency sequence.

**Contention** occurs when several goroutines compete for the same lock and have to wait for one another. A hot mutex turns its protected work into a queue; the time one goroutine holds the lock directly affects how long others wait. Contention can be reduced by shortening a critical section where correctness allows, separating independent state, or sharding a lock by key, but each option adds complexity and can introduce more lock-order relationships. Identify which lock is causing the wait before changing the design; adding an RWMutex or sharding by intuition does not guarantee higher throughput.

Holding a lock for longer than the smallest correct region makes other goroutines wait. But splitting one invariant across many tiny lock regions is also a problem: each region has coordination cost, and state can change between lock operations. The goal is not “the fewest locked lines” or “one lock around the whole function”; protect one complete business decision, then unlock before unrelated work.

Do not let a method that already holds a lock call another method that tries to acquire the same lock. Go's `sync.Mutex` is not reentrant: calling `Lock` again in the same goroutine before `Unlock` waits forever. For example, `Reserve` can deadlock if it locks and then calls `HasStock`, which also locks. Put the lock around the complete business operation in one owner; internal helpers called while locked need a clear contract, such as a `Locked` suffix, and must not acquire the mutex again. If several different locks are needed together, every path must follow one consistent order.

Let the component that owns the data also own the locking rules. Chapter 22 gives three options: the caller holds a lock from the first method through the last; the server provides one composite method that locks and calls the required operations; or an adapter wraps a server that cannot be changed and manages the lock externally. The second option is often easiest to review: instead of asking callers to invoke `HasStock` and `DecreaseStock` in sequence, provide `Reserve` so the owner checks and changes state as one decision. Caller-side locking is easy to omit on another call path or to hold longer than intended. If the original component cannot be changed, an adapter is safe only if every access goes through it. Read APIs can return snapshots; they should not return a mutable map or pointer that callers may use after the lock is released.

A call that seems to only create a string may run other code. For `%v` or `%s`, `fmt` may call a value's `String` or `Format` method. For example, if `UpdateAge` holds `Customer.mu.Lock()` and creates an error with `%s` and the `Customer` receiver, `fmt` calls `Customer.String()`. If `String()` calls `RLock()` on the same `RWMutex`, it waits for the writer lock that the current call has not released. A goroutine waits for its own lock and cannot progress to `Unlock`.

Formatting can also read other state: a `String` or `Format` method may traverse a shared map or pointer. *100 Go Mistakes* describes a historical etcd bug: a watcher used a formatted context string as a key, and building that string could touch trace data while another goroutine updated it. The fix added a context wrapper whose `String()` returned a fixed string independent of its values. This is behavior of the context implementation in that example, not a promise that every `context.Context` in every Go version prints all values. In current Go, `fmt` may call `String` or `Format` depending on the dynamic type; the standard context implementation also has its own formatting details. The durable rule is not to use a formatted context string as identity: use an explicit, stable request ID or domain key. `context.WithValue` also does not make a mutable object placed in the context immutable.

Do not assume formatting only reads inert values. The deadlock trace is: `UpdateAge` takes the write lock → a negative age makes it format an error with the `Customer` receiver → `fmt` calls `Customer.String()` → `String()` takes `RLock` on the same `RWMutex` → the goroutine waits for the write lock it has not released. Figure 9.10 draws this wait path. Validate inputs that do not depend on shared state before locking; when an error needs state, copy the required values under the lock and format them after unlocking. If an error must be built inside the critical section, read a known primitive field directly and do not invoke a custom method. For example, read `c.id` without a lock only if it is immutable after initialization; if it can change, read it under the lock and format the snapshot after unlocking.

## Choose a mutex or channel to express the operation

A mutex fits when several goroutines need to read or change the same state, such as a cache map or counter. A channel fits when one goroutine sends work, a result, or ownership of data to another. They complement each other: a channel does not automatically make every sent object exclusively owned, and a mutex does not by itself express work transfer or result notification.

A channel can also synchronize or limit the number of tasks, depending on its design. So “use a mutex for all parallel work and a channel for all concurrency” is too rigid. Choose the clearest expression for the state or communication you need. If the locking rules for a piece of state become complicated, reconsider its ownership or communication boundary.

Look at the operation that needs a guarantee, not just at the number of goroutines:

| Situation | Question to answer | Common approach |
| --- | --- | --- |
| Two goroutines run at once and both change a map or slice | How do we protect the shared state and invariant? | Use the same mutex around related reads and writes; atomics fit only a supported single transition. |
| Two goroutines produce separate results and a third combines them | How do we signal that results are ready and wait for dependent steps? | Send results through channels; a `WaitGroup` can also wait for branches when individual values need not be received. |
| One goroutine finishes a stage and hands an object to another | How does the next owner know the object is ready, and who may still change it? | A channel can express the signal or handoff; Go does not force the sender to stop using the object, so ownership after the send needs a clear convention. |

The book's example distinguishes two parallel goroutines doing the same kind of step from concurrent goroutines in different dependent stages. This helps identify the problem and choose a primitive; it is not a rule that parallel work always requires a mutex or concurrent work always requires a channel. A channel can also coordinate access, and a mutex can protect state inside a pipeline. Choose based on the behavior to express and check the exact synchronization edge the primitive creates.

## When is an RWMutex useful?

`sync.RWMutex` permits several readers to hold `RLock` concurrently, or one writer to hold `Lock` exclusively. The readers-writers model poses a specific trade-off: letting readers proceed together may improve throughput when data is read much more often than it is updated, but a writer still needs an exclusive interval; the admission policy affects latency, data freshness, and whether one side waits too long. This is a workload question, not proof that RWMutex is always better than Mutex. Adding reader locks also does not make a check-then-update invariant safe if the example still splits those steps.

An RWMutex has limits to understand:

- Do not recursively acquire `RLock`. When a writer is waiting, new readers are blocked so the writer can make progress; a goroutine holding a read lock and requesting another can deadlock itself.
- You cannot upgrade `RLock` into `Lock`, or downgrade `Lock` into `RLock`. Release the old lock and establish a clear new protocol; state can change between the two lock operations.
- A writer must wait for current readers to unlock; a read-heavy workload does not guarantee low writer latency.
- Each read lock also has a cost. For short read sections or little contention, a simple `Mutex` may be faster and easier to understand.

An `RWMutex` zero value is ready to use and must not be copied after first use. The `sync.Map` documentation describes specialized workloads such as entries written once and read many times, or goroutines operating on disjoint key sets. This is not a reason to replace every map with `sync.Map`; start from the invariant and choose the simplest suitable structure.

Treat these tools as different contracts. A thread-safe collection protects the operations its API promises; it does not make a read-check-write sequence one atomic update. A task framework such as `errgroup` can coordinate goroutines and cancellation, but it does not protect state they access together. An atomic operation fits when one value and one state transition are sufficient for the invariant; if a rule spans several fields, separate atomics do not turn the whole sequence into one decision. Nonblocking does not automatically mean faster or more correct. Check each library type's concurrency contract instead of inferring it from a package or from an object being used in a concurrent program. The lesson on [atomics and memory ordering](/en/notes/go/atomics-and-memory-ordering/) explains where atomic operations fit.

The book's Java toolbox lists `ReentrantLock`, `Semaphore`, and `CountDownLatch`. Do not replace those class names with Go types and assume the contracts match: `sync.Mutex` is not reentrant, `sync.WaitGroup` counts task completion rather than making all goroutines start at one barrier, and a channel can act as a queue or concurrency limit depending on its protocol. Start with the need—mutual exclusion, bounded resources, waiting for a group of tasks, or synchronization at a point—then read the Go contract for the selected primitive.

The book presents `ConcurrentHashMap` as a Java option and makes a performance claim in the context of the JDK; do not transfer that claim to Go. In Go, `sync.Map` has documented workload guidance, while an ordinary `map` usually needs a protection protocol owned by the program. Choose from the invariant and measured workload, not from similar names across languages.

## Keep one instance of a sync value

A mutex protects state only when the goroutines involved use the **same instance**. That is why a `Mutex`, `RWMutex`, or other sync value must not be copied after first use:

```go
type CounterStore struct {
    mu       sync.Mutex
    counters map[string]int
}

// Wrong: a value receiver copies CounterStore, including its mutex.
func (c CounterStore) Increment(name string) {
    c.mu.Lock()
    defer c.mu.Unlock()
    c.counters[name]++
}
```

Two calls can lock different mutex copies while the map remains shared. The no-copy-after-first-use rule applies to `sync.Cond`, `sync.Map`, `sync.Mutex`, `sync.Once`, `sync.Pool`, `sync.RWMutex`, and `sync.WaitGroup`. Use a pointer receiver and keep the object in a stable location:

```go
func (c *CounterStore) Increment(name string) {
    c.mu.Lock()
    defer c.mu.Unlock()
    c.counters[name]++
}
```

The call still requires `CounterStore` to be shared through the same pointer; a pointer receiver does not prevent an earlier copy. Avoid passing a struct containing a lock by value, returning it by value after it has been used, or assigning it into a new object. *100 Go Mistakes* shows `go vet .` reporting a value receiver because `Counter` contains a `sync.Mutex`:

```text
$ go vet .
./main.go:19:9: Increment passes lock by value: Counter contains sync.Mutex
```

Go's `copylocks` analyzer catches some cases where a lock is passed by value. The warning helps with review; a clean `go vet` run does not prove that all goroutines use one shared instance or that every copy path is safe.

## Recheck the design with a new question

A `Snapshot` method returns a new `map[string]Item`, where `Item` has a `Tags []string` field. The method built the map under `RLock` and released the lock before returning. Is it guaranteed that changing `snapshot["SKU-7"].Tags[0]` cannot affect the original cache?

**No.** The map and the struct values were copied, but `Tags` may still refer to a shared backing array. A snapshot is independent only if all mutable data needed after unlocking has been copied deeply enough, or if the API guarantees those objects remain immutable. To reduce the cost, return only the fields the caller needs instead of copying the entire object.

## Sources and scope

- *Clean Code*, 2nd edition, Chapter 22, PDF pp.471–475 and 477–478: conditional benefits and costs of concurrency; limiting shared data; working on copies; library contracts; readers-writers; three ways to coordinate multiple methods; synchronized-method dependencies; and critical-section size. Producer-consumer on p.476 is explained through Channels/Pipeline; dining philosophers on p.477, startup/shutdown, testing, and the 2025 field cases are routed to the leaks, deadlocks, and shutdown lesson.
- *100 Go Mistakes*, Chapter 8, #57, PDF pp.193–194; Chapter 9, #68 pp.233–236, #70 pp.238–240, #74 pp.251–253, and the chapter summary on p.253.
- [sync.Mutex, sync.RWMutex, and sync.Map](https://pkg.go.dev/sync@go1.27.4) — Go 1.27.4 API contracts, checked on 2026-11-27.
- [Go Memory Model: Locks](https://go.dev/ref/mem) — synchronization established by locks; document version dated 2022-06-06, accessed on 2026-11-08.
- [Go maps: concurrency](https://go.dev/blog/maps#concurrency) — rules for safe concurrent reads and writes to a map, accessed on 2026-11-08.
- [fmt.Stringer and Formatter](https://pkg.go.dev/fmt@go1.27.4) — methods that formatting may invoke; Go 1.27.4 API, checked on 2026-11-27.
- *100 Go Mistakes*, Chapter 9, #68, PDF pp.233–236 — a race when formatting a context as a key; a deadlock when `fmt` invokes `String()` while an `RWMutex` is held; and reducing lock scope.
- [etcd PR #7816](https://github.com/etcd-io/etcd/pull/7816) — the historical fix uses a context wrapper with a fixed string, independent of trace values.
- [Go context implementation](https://go.dev/src/context/context.go) — `String` methods on standard context values are implementation details; do not use their representation as identity.
- [Go fmt implementation](https://go.dev/src/fmt/print.go) — `fmt` invokes `Formatter`, `error`, or `Stringer` according to dynamic type and verb.
- [go vet](https://pkg.go.dev/cmd/vet) and the [copylock analyzer](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/copylock) — checks some lock-by-value cases; Go 1.27.3 API, checked on 2026-11-08.
- [Map FAQ](https://go.dev/doc/faq) and [Mutex or channel?](https://go.dev/wiki/MutexOrChannel) — concurrent map access and choosing a primitive to express the operation.

Chapter 22's principles are adapted to Go: its `synchronized` examples and `ConcurrentHashMap` are not Go APIs. The examples here are reasoned from the Go contracts above; the code was not executed during this writing pass.

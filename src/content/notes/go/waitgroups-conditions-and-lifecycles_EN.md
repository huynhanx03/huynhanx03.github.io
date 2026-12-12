---
title: "WaitGroup and Cond: wait for completion and the right condition"
category: "Go"
tags: ["golang", "concurrency", "waitgroup", "condition-variable", "lifecycle"]
description: "Track batch registration and completion, then use sync.Cond to wait for a predicate without busy-waiting or missing a notification."
updated: 2026-11-08
translationKey: "go/waitgroups-conditions-and-lifecycles"
---

A request needs to call three independent services and combine their results. The caller must know that all three tasks finished before returning a response. Somewhere else, a consumer should sleep while a buffer has no work and wake when a producer adds an item.

`WaitGroup` and `Cond` can both make a goroutine wait, but they wait for different things. A WaitGroup counts registered work and releases waiters when its counter reaches zero. A Cond wakes goroutines so they can recheck a condition stored in shared state. A true/false condition like this is called a predicate; in the buffer below, it is whether the slot is full or empty. Using the right kind of wait tells us precisely what has completed and what has only changed.

## A WaitGroup counts registered work

A `WaitGroup` has a counter. `Add` increases the number of tasks to wait for, `Done` decreases it by one, and `Wait` blocks until the counter reaches zero. Its zero value is ready to use.

| Event | Counter | Result |
| --- | ---: | --- |
| `Add(3)` | 3 | The caller has registered three tasks |
| Two calls to `Done()` | 1 | One task is still incomplete |
| Final `Done()` | 0 | A blocked `Wait()` can continue |

`Done` is equivalent to `Add(-1)`. If the counter becomes negative, the program panics. The counter does not discover every goroutine in the process; it knows only about work that the code registered. A WaitGroup therefore describes the specific set of tasks its caller intends to wait for, not a list of currently running goroutines.

## Calling Add inside a goroutine can make Wait return too early

A common error is to start a goroutine and call `Add` from inside that goroutine. The shortened example needs the `fmt`, `sync`, and `sync/atomic` imports:

```go
var wg sync.WaitGroup
var completed atomic.Uint64

for i := 0; i < 3; i++ {
    go func() {
        wg.Add(1) // Registration happens after the task starts.
        completed.Add(1)
        wg.Done()
    }()
}

wg.Wait()
fmt.Println(completed.Load())
```

`Wait` may run while the counter is still zero. It then returns immediately, before the three goroutines have reached `Add`. The caller may print `0` even though the tasks were just launched. If some goroutines register and finish before the others register, the caller may also wait for only part of the batch.

| Step | Parent goroutine | Worker | Counter |
| --- | --- | --- | ---: |
| 1 | Starts three workers | No worker has run yet | 0 |
| 2 | Calls `Wait`; sees zero and returns | Has not called `Add` | 0 |
| 3 | Reads the current result | Workers begin running | 0 |
| 4 | Has already continued | A worker calls `Add`, then starts work | 1, 2, or 3 |

`atomic` makes updates to `completed` safe relative to other atomic updates; it does not register workers with the WaitGroup. This reduced example uses `Load` to isolate the early-wait bug. The book's original plain read could also race with an in-flight atomic write if they overlap.

## Register work before starting it

Since Go 1.25, `WaitGroup.Go` combines registration with starting a goroutine. The function passed to it must not panic:

```go
type Job struct {
    ID int
}
type Result int

func runBatch(jobs []Job, handle func(Job) Result) []Result {
    results := make([]Result, len(jobs))
    var wg sync.WaitGroup

    for i, job := range jobs {
        index, input := i, job
        wg.Go(func() {
            results[index] = handle(input)
        })
    }

    wg.Wait()
    return results
}
```

Each worker writes to a different position in a fixed-length slice; no worker appends or writes to the same position. `Wait` returns only after registered functions complete, so the caller can read the results afterward.

For toolchains older than Go 1.25, call `Add` in the parent goroutine and call `Done` in the worker:

```go
for i, job := range jobs {
    wg.Add(1)
    go func(index int, input Job) {
        defer wg.Done()
        results[index] = handle(input)
    }(i, job)
}
wg.Wait()
```

The key rule is that a positive `Add` when the counter is zero must happen before `Wait`. After an earlier batch has been fully waited on, start the next batch only after that `Wait` returns. Do not copy a `WaitGroup` after first use; the same rule applies to other sync values such as `Mutex` and `RWMutex` in [the lesson on locks and shared state](/en/notes/go/mutexes-rwmutex-and-shared-state/).

`Done` synchronizes before the return of any `Wait` call it unblocks. The caller can therefore read results written by a worker before `Done` after `Wait` returns. `Add` only adjusts the counter; do not use it as a data-publication mechanism.

With `WaitGroup.Go`, a worker function's return synchronizes before the return of any `Wait` call it unblocks. This is the API's completion guarantee, not a reason to omit a lock when multiple workers modify the same data structure.

## A WaitGroup does not limit or cancel work

`Wait` blocks until the counter reaches zero. It does not send a cancellation signal to workers, limit how many goroutines are created, or collect errors returned by functions. If a worker gets stuck forever, `Wait` can also block forever. Cancellation requires the work to participate in a cancellation protocol, often through `context.Context`; load limits need a worker pool or admission control. Lifecycle boundaries will be explained separately in the concurrency sequence.

Keep a handler synchronous if it does not need to create goroutines itself. The caller can add concurrency when needed. An API that starts work on its own must make clear who waits, who cancels, and what happens when the function returns. That is why a WaitGroup usually belongs inside a batch operation owned by a service, rather than being scattered through unrelated models or callers.

## One channel update goes to one receiver

In the donation-goal example from *100 Go Mistakes*, several listeners wait for different thresholds. A loop that repeatedly locks, reads the balance, and unlocks is busy-waiting: it consumes CPU even though the state has not changed.

We can send each new balance through one shared channel, but each message is received by one receiver. A channel does not deliver the same message to every listener. The book illustrates one schedule in which listeners take turns receiving balance updates; that schedule is not a Go guarantee of round-robin delivery or fairness. If a listener reaches its goal and stops receiving, the updater also needs an exit path; otherwise, it can get stuck on a later send.

Figure 9.12 shows one concrete schedule: the `$10` listener receives `$1, $3, $5, $7, $9, $11`, while the `$15` listener receives `$2, $4, $6, $8, $10, $12, $13, $14, $15`. The second listener consumes the `$10` update, so the first listener notices its goal only at `$11`. This illustrates how a message can reach the wrong waiting listener; the drawn order is not guaranteed to repeat on every run.

`sync.Cond` fits when multiple goroutines need to wait for a predicate represented by shared state. Instead of replaying every value to every listener, the updater changes state under a lock and notifies sleeping waiters that they may need to check again. If every update must be processed as a separate event, use a queue or message stream; a Cond helps observe current state, not an event history.

This is a smaller version of the book’s donation example. `balance` is the predicate protected by `cond.L`; each listener sleeps until the balance reaches its own goal:

```go
type Donation struct {
    cond    *sync.Cond
    balance int
}

func NewDonation() *Donation {
    d := &Donation{}
    d.cond = sync.NewCond(&sync.Mutex{})
    return d
}

func (d *Donation) WaitFor(goal int) int {
    d.cond.L.Lock()
    defer d.cond.L.Unlock()

    for d.balance < goal {
        d.cond.Wait()
    }
    return d.balance
}

func (d *Donation) Add(amount int) {
    d.cond.L.Lock()
    d.balance += amount
    d.cond.L.Unlock()
    d.cond.Broadcast()
}
```

Every read and change to `balance` uses the same Locker. `Broadcast` may run after unlocking; it only wakes waiters so they can compete for the lock and recheck their goals. Each listener has its own predicate, so one broadcast may wake the whole group without making every goal true.

## Cond waits for a predicate under the same lock

A `Cond` holds a reference to the `Locker` that protects its predicate. We must hold the Locker when reading or changing the predicate, and when calling `Wait`. `Wait` atomically unlocks and suspends the goroutine; when woken, it locks again before returning.

This is a separate example: `Item` is plain data, while `Slot` owns the buffer and its locking rules. The one-slot buffer below has two predicates: `full` and `!full`. One side waits for data; the other waits for an empty slot:

```go
type Item struct {
    ID int
}

type Slot struct {
    mu       sync.Mutex
    notEmpty *sync.Cond
    notFull  *sync.Cond
    item     Item
    full     bool
}

func NewSlot() *Slot {
    slot := &Slot{}
    slot.notEmpty = sync.NewCond(&slot.mu)
    slot.notFull = sync.NewCond(&slot.mu)
    return slot
}

func (s *Slot) Put(item Item) {
    s.mu.Lock()
    defer s.mu.Unlock()

    for s.full {
        s.notFull.Wait()
    }

    s.item = item
    s.full = true
    s.notEmpty.Signal()
}

func (s *Slot) Take() Item {
    s.mu.Lock()
    defer s.mu.Unlock()

    for !s.full {
        s.notEmpty.Wait()
    }

    item := s.item
    s.item = Item{}
    s.full = false
    s.notFull.Signal()
    return item
}
```

`Put` writes `item` and sets `full` only while holding `mu`. `Take` also checks, reads, and clears state under the same mutex. Each Cond refers to that exact mutex. `Wait` temporarily releases the lock so the other side can change state, then reacquires it before the method continues.

Using two Cond values wakes the right group: when the slot is full, `Put` waits on `notFull`; when the slot is empty, `Take` waits on `notEmpty`. If both groups with different predicates shared one Cond and the code used `Signal`, it could wake a producer waiting for space while a consumer that needs the item stays asleep. The producer checks again, still sees a full slot, and sleeps; nobody makes progress. With different classes of waiters using one Locker, separate conditions or `Broadcast` may be necessary.

This example intentionally has one slot and does not define buffer closure, cancellation, or shutdown. A real buffer needs an explicit lifecycle policy; Cond does not provide one.

## Signal wakes; the predicate decides

The name “condition variable” can make it sound as if Cond stores the condition. In reality, `full`, a balance, or a queue length is the state to inspect. `Signal` and `Broadcast` only tell waiting goroutines that the state may have changed:

1. A consumer holds the lock and sees an empty buffer.
2. The consumer calls `Wait`; this both releases the lock and moves it into the wait set.
3. A producer takes the lock, writes an item, sets `full = true`, calls `Signal`, then unlocks.
4. The consumer wakes and reacquires the lock. It can take the item only if the buffer is still full.

If the producer signals before the consumer runs, the notification is not saved. That is still correct: the consumer takes the lock afterward, sees `full == true`, and does not need to wait. If we read the predicate, manually unlock, and only later register a wait, a producer could change state and signal in that gap; the waiter would sleep even though the item is ready. Calling `Wait` while holding the lock and letting `Wait` release it closes this gap.

Go guarantees that `Cond.Wait` does not return unless `Signal` or `Broadcast` wakes it. Still, use `for`, not `if`: a `Broadcast` may wake multiple consumers for one item, but only one consumer can take it first. The others must recheck the predicate after reacquiring the lock. Likewise, a listener may wake while its own threshold is still unmet.

`Signal` wakes one waiter if any exist; `Broadcast` wakes the waiters currently waiting. Neither prioritizes a waiter or promises that it runs immediately. A common, readable protocol changes the predicate under the lock and performs the notification as part of that same protocol.

The Go contract says that `Signal` or `Broadcast` synchronizes before the `Wait` call it unblocks. The lock still protects state: notification does not replace reading and changing the predicate under the same Locker.

A notification with no waiter is lost. A send to a buffered channel with free capacity can retain a message until a receiver reads it; if the buffer is full, the sender still waits. Closing a channel can wake all waiting receivers but is a one-time event. For simple cases, a channel often expresses communication more clearly. Cond is useful when multiple goroutines wait on predicates over the same mutable state and need repeated `Signal` or `Broadcast` notifications.

## Check your reasoning

The slot is empty, and two consumers are waiting on `notEmpty`. A producer adds one item and calls `Broadcast` instead of `Signal`. Once both consumers wake, can we replace `for !full` with `if !full`?

**No.** Both waiters reacquire the mutex one at a time, but the first consumer sets `full = false` after taking the item. The second may only reacquire the lock afterward. With `if`, it continues as though the item were still present and reads empty state. The `for` loop makes each goroutine check the newest predicate after reacquiring the lock.

Also ask who owns worker termination. A WaitGroup tells us that all registered tasks completed; it does not ask them to stop. A Cond wakes waiters; it does not change the predicate on behalf of the producer. Both primitives are useful only when a component owns the state and its lifecycle protocol.

## Sources and scope

- *100 Go Mistakes*, Chapter 9, #71, PDF pp.241–243: the WaitGroup counter, calling Add inside a goroutine, an execution schedule where Wait returns too early, and two correct registration patterns.
- *100 Go Mistakes*, Chapter 9, #72, PDF pp.243–248: busy-waiting, the limits of a shared channel, waiting on a predicate with `Cond` and a `Locker`, looping to recheck state, and `Signal` versus `Broadcast`; read across R0237 and R0245.
- [sync.WaitGroup and sync.Cond](https://pkg.go.dev/sync@go1.27.4) — Go 1.27.4 API contract, checked on 2026-11-27. WaitGroup.Go has been available since Go 1.25.0.
- [Go Language Specification: Channel types](https://go.dev/ref/spec#Channel_types) — each send is matched to a corresponding receive; a value is not broadcast to every receiver.
- [Go 1.25 Release Notes](https://go.dev/doc/go1.25) — WaitGroup.Go release milestone, accessed 2026-11-08.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments) — make clear when goroutines exit.
- [Google Go Style: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — prefer synchronous functions and keep goroutine lifetimes easy to follow.
- [Go Memory Model](https://go.dev/ref/mem) — document version dated June 6, 2022; used to distinguish counter updates from data synchronization.

The examples adapt the book to current Go. WaitGroup.Go availability depends on the toolchain; the Add-before-go version also works with older toolchains. The schedules in this lesson are reasoned from the cited contracts and were not executed during this writing pass.


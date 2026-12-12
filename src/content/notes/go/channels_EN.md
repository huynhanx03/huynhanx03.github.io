---
title: "Channels: communication, closure, select, and ownership"
category: "Go"
tags: ["golang", "concurrency", "channels", "fundamentals"]
description: "A channel transfers values and establishes synchronization between goroutines. To read channel code, identify senders, receivers, blocking conditions, and who guarantees no further sends before closure."
updated: 2026-11-08
translationKey: "go/channels"
---

A producer can calculate a value before its consumer is ready. Should the producer wait, queue the value, or give up when the request ends? A channel makes these choices visible in the program's communication protocol.

To reason about a channel, identify who sends, who receives, what makes an operation wait, and who knows there will be no more sends. This lesson assumes [Goroutines](/en/notes/go/goroutines/). Snippets are independent; place statements in `main`, declarations outside it, and import `fmt`, `context`, or `sync` where used.

## Begin with a rendezvous

```go
ch := make(chan int)
go func() { ch <- 100 }()
fmt.Println(<-ch) // 100
```

`make(chan int)` creates an unbuffered channel. The send and receive meet to transfer 100. If the worker reaches its send first, it waits for a receiver. If `main` reaches its receive first, it waits for a sender. Neither operation can complete the exchange alone.

The channel coordinates this exchange; it does not by itself join every later action in the sending goroutine. Put cleanup before a separate completion signal if the caller needs proof that cleanup has finished.

Assignments of channel values refer to the same channel, including the same buffer if one exists. Restricting direction in a function signature narrows the operations available without creating a different channel:

```go
func produce(out chan<- int) { out <- 1 }
func consume(in <-chan int) int { return <-in }
```

`chan int` permits both directions, `chan<- int` permits sends, and `<-chan int` permits receives. Direction documents a function's role and lets the compiler reject an operation in the wrong direction. It does not alone encode the complete ownership protocol, including who may close a send-capable channel.

## Buffering changes when the sender must wait

```go
ch := make(chan int, 2)
ch <- 10
ch <- 20
fmt.Println(len(ch), cap(ch)) // 2 2
fmt.Println(<-ch) // 10
```

Both sends complete without a receiver because there are two buffer slots. A third send would wait until a receive frees a slot. Receiving from an empty open channel waits for a sender. In this single-sender example values are received in send order.

An unbuffered channel creates a rendezvous: a send completes only when a receiver accepts it, giving the two goroutines a clear synchronization point. With a buffered channel, a send may complete as soon as a slot is available. The corresponding send and receive still have a synchronization relation under the Go memory model, but queuing a value does not wait for the consumer to finish processing it. Saying that a buffered channel “does not synchronize” is too broad; what it does not guarantee is a handshake at every send. A larger buffer can also delay where a deadlock becomes visible instead of fixing the waiting protocol.

A buffer separates producer and consumer timing up to its capacity. Once full, it applies **backpressure**: the producer must slow down with the consumer. Increasing capacity retains more queued values and can increase waiting time; it cannot fix a consumer that stops permanently. Buffered channels are not universally faster than unbuffered ones.

There is no universally correct capacity. *100 Go Mistakes* suggests 1 as an initial default when buffering is needed; that is the author's heuristic, not a Go rule or an answer for every workload. A larger capacity needs a reason: in a worker-pool pattern, it may be tied to the number of workers; in a rate limiter, it may represent the allowed limit. For an ordinary queue, consider how many values may wait, their size, acceptable latency, the burst to absorb, and memory. Producers and consumers rarely run at exactly matching rates for long, so a queue is often near full or near empty. An arbitrary value such as 40, 50, or 1,000 needs justification from the contract, workload, or measurement; a smaller capacity can increase CPU contention, while a larger one uses more memory and keeps waiting data around longer. A queue channel limits buffered values that are waiting. A semaphore channel instead uses its slots to limit active work: a worker takes a token before calling a dependency and returns it after completion. The same channel type has a different capacity meaning because the protocols differ.

`len(ch)` observes how many values are queued at one instant, and `cap(ch)` gives the fixed buffer capacity. The observation reserves nothing. Another goroutine may fill a slot before a later send, so `if len(ch) < cap(ch)` does not guarantee a nonblocking send. Use an actual attempted operation:

```go
select {
case ch <- 30:
    fmt.Println("queued")
default:
    fmt.Println("not queued")
}
```

The default branch runs if the send cannot proceed. This is a policy decision to skip or handle work, not an implicit retry. If `ch` is closed, a send case can panic; default does not protect against an invalid close/send protocol.

## Closing announces the end of sends

```go
ch := make(chan int, 1)
ch <- 7
close(ch)
v, ok := <-ch
fmt.Println(v, ok) // 7 true
v, ok = <-ch
fmt.Println(v, ok) // 0 false
```

Closing does not discard 7. The first receive retrieves a previously sent value, so `ok` is true. Once the closed channel is empty, receives return immediately with the element's zero value and `ok=false`. Repeated one-result receives then keep producing zero; use `ok` or `range` when completion matters.

| State | Send | Receive | Close |
| --- | --- | --- | --- |
| nil | Blocks indefinitely | Blocks indefinitely | Panics |
| open | Transfers/queues, or waits | Retrieves a value, or waits | Closes |
| closed | Panics | Drains queued values, then zero and false | Panics |

A nil channel is the zero value of a channel variable. It has no exchange point; in select its send/receive case is disabled. Closing is neither freeing channel memory nor a universal requirement. Channels can become unreachable without being closed. Close when receivers need to learn that no future values will arrive.

### One producer can prove when sending ends

```go
func sequence(count int) <-chan int {
    out := make(chan int)
    go func() {
        defer close(out)
        for n := 0; n < count; n++ {
            out <- n + 1
        }
    }()
    return out
}

sum := 0
for value := range sequence(3) {
    sum += value
}
fmt.Println(sum) // 6
```

The producer closes its output because it knows it has finished every send. Range receives until closure and buffer exhaustion. Here the consumer drains the sequence, so producer progress is guaranteed by that consumer behavior; the unbuffered channel makes the producer wait at each handoff.

With `sequence(3)`, if the consumer receives 1 and then breaks, the producer may be waiting to send 2:

| Step | Producer | Consumer | State |
| --- | --- | --- | --- |
| 1 | Sends 1 | Receives 1 | Send and receive meet. |
| 2 | Tries to send 2 | Has left the loop | No receiver remains, so the send blocks. |
| 3 | Has not reached `defer close(out)` | Receives nothing else | The producer goroutine remains alive; the channel stays open. |

Adding a buffer of capacity 1 only lets the producer queue 2; it then waits at the send of 3. A finite buffer delays the blockage but creates no exit path. An API that allows early abandonment needs cancellation that the producer observes at its send point; [Context](/en/notes/go/context/) explains that protocol.

Here is a variation with an unbuffered output. The consumer receives one value, decides to stop, and cancels the context. Since it will not receive another value, the next send cannot proceed; the producer selects cancellation, returns, and its deferred close reports that it stopped:

```go
func sequenceWithCancel(ctx context.Context, count int) <-chan int {
    out := make(chan int)
    go func() {
        defer close(out)
        for n := 0; n < count; n++ {
            select {
            case out <- n + 1:
            case <-ctx.Done():
                return
            }
        }
    }()
    return out
}

ctx, cancel := context.WithCancel(context.Background())
out := sequenceWithCancel(ctx, 3)
for value := range out {
    fmt.Println(value) // 1
    cancel()
    break
}
for range out { // wait for the producer to close its output
}
fmt.Println("producer stopped")
```

The condition changed from the stuck example is that the consumer does more than `break`: it sends a cancellation signal. The second range waits for the producer to exit and close the channel; without this step, the caller would not know cleanup had finished. With a buffered channel, a send and cancellation may both be ready, so select could send one more value; this example uses unbuffered output so that once the consumer leaves, no receiver remains for the send.

### Several senders need a coordinator

Each sender knows only when its own work ends. None can safely close output while others might send. This fragment demonstrates a finite protocol whose caller must drain all results:

```go
func merge(inputs ...<-chan int) <-chan int {
    out := make(chan int)
    var wg sync.WaitGroup
    wg.Add(len(inputs))
    for _, input := range inputs {
        go func(in <-chan int) {
            defer wg.Done()
            for value := range in {
                out <- value
            }
        }(input)
    }
    go func() {
        wg.Wait()
        close(out)
    }()
    return out
}
```

Assume every input eventually closes and the consumer drains `out`. Workers stop after their inputs end; the coordinator waits for all senders, then closes output exactly once. Values from different inputs can interleave in different orders. An input that never ends or a consumer that abandons output needs a cancellation-aware version at both receive and send waits. Closing from the receiver would leave a race with active senders.

### Signaling an event without sending data

If a receiver only needs to know that “an event happened,” a `bool` forces readers to guess what `true` and `false` mean. `chan struct{}` makes it clear that the content has no meaning; the event is the receive itself:

```go
func signal(out chan<- struct{}) {
    out <- struct{}{}
}

func wait(in <-chan struct{}) {
    <-in // the event arrived; there is no payload to inspect
}
```

With an unbuffered channel, `signal` waits to meet a receiver; a buffer of 1 can hold one pending signal. If one event should wake multiple receivers, its owner can `close(done)` once; every receiver waiting on the channel can observe closure. Closing is a one-time notification, not a way to send repeated events or store reconnect state. Only the party that can prove there will be no more sends should close it.

`struct{}` is a zero-size type by specification; `unsafe.Sizeof(struct{}{})` returns 0. That only says each element payload has no data bytes, not that a channel or its buffer is free: the channel still has runtime structure, and its capacity still limits how many signals can wait. The main value of `chan struct{}` here is that it says “event only, no payload.” An `interface{}` can carry a dynamic type and value; the byte counts quoted by the book are details of a particular implementation/architecture, not a language contract for API design.

## Communication publishes values, not exclusive ownership

Under the Go memory model, a send synchronizes before completion of its corresponding receive. A receiver can therefore observe data prepared before the send. Closing also synchronizes before a receive that observes closure by returning a zero value. These rules explain why communication can carry completion signals.

However, the transferred value is copied according to its type. A pointer, slice, or map still refers to shared data. Sending `[]byte` does not copy its backing array. If the sender rewrites the bytes while the receiver reads them, that can race despite the channel exchange. Either transfer ownership by convention and stop using the data, send an independent copy, or use separate synchronization for shared mutations.

The synchronization edges differ for buffered and unbuffered channels:

| Event | What is guaranteed | What is not guaranteed |
| --- | --- | --- |
| Corresponding send and receive | The send synchronizes before the corresponding receive completes; the receiver can observe writes made before the send. | The sender does not know that the receiver finished work after the receive. |
| Channel close | Closing synchronizes before a receive that returns the zero value because the channel is closed. | Close does not confirm that receivers completed cleanup. |
| Channel capacity `C` | The `k`th receive synchronizes before completion of the `k+C`th send. | Sends that fit in the buffer do not wait for the receiver to process them; capacity alone does not prove completion. |

The final rule explains how a buffered channel can model a semaphore that counts active uses. It does not make every buffered channel a worker limit: identify which token is acquired before work and when it is released.

## Select waits for alternatives; it gives cancellation no priority

A cancellable send belongs inside an error-returning function with `ctx`, `out`, and `value` parameters:

```go
select {
case out <- value:
    return nil
case <-ctx.Done():
    return ctx.Err()
}
```

If only cancellation is ready, the function can stop waiting for a receiver. If both cases are ready, select chooses uniformly pseudo-randomly among ready cases. Source order does not prioritize cancellation, so a canceled context does not guarantee no further send. The selection rule also does not promise that every ready case will be chosen within any finite number of loop iterations. Cancellation is cooperative; see [Context](/en/notes/go/context/) for the separate requirement to await worker exit.

Putting the message receive case before disconnect does not create priority. Mistake #64 uses a producer that sends values 0–9 to `messageCh`, then sends a signal to `disconnectCh`. If `messageCh` is buffered, several messages and the disconnect signal can be ready together. `select` may choose disconnect while messages remain queued, so the receiver may process zero, some, or all ten depending on the schedule. Each outcome is possible; none is guaranteed.

The protocol must make clear who sends and when that sender knows it is done:

| Producer and channels | Protocol | Guarantee and cost |
| --- | --- | --- |
| One producer sends messages, then sends disconnect from that same goroutine. | Use an unbuffered `messageCh`; each send must meet a receiver before the producer reaches the disconnect signal. | The signal cannot overtake that producer's earlier sends. The producer incurs backpressure and waits for a receiver on every message. |
| One producer emits several event kinds. | Send messages and disconnect as event variants on one stream, in the order the producer creates them. | The stream preserves that producer's send order; the event type and consumer must share the protocol. |
| Multiple producers may still send. | A coordinator tracks every producer, waits for them to finish, and only then closes the message stream; the receiver reads until closure and buffer exhaustion. | No sender can publish after the close point. Ordering among producers still depends on scheduling unless a separate sequence/barrier protocol defines it. |

A nonblocking drain after receiving disconnect collects only messages present at that instant. It does not prove another producer has stopped; that producer may send after the receiver returns. Use this drain only when the protocol guarantees there are no later sends, or when dropping late messages is an explicit choice. If every message matters, the coordinator must establish completion before the receiver exits.

Without default, select waits until an operation can proceed. With default, it proceeds immediately when none can. A select with no cases blocks forever. Repeating a default-only fallback inside a tight loop can busy-spin rather than park.

Channel expressions and send right-hand sides are evaluated once in source order when entering select, even for cases that are not selected. Avoid putting expensive side effects there under the assumption only the winning case executes them.

A closed receive case is always ready, which needs care in a loop handling several sources:

```go
for left != nil || right != nil {
    select {
    case value, ok := <-left:
        if !ok {
            left = nil
            continue
        }
        fmt.Println(value)
    case value, ok := <-right:
        if !ok {
            right = nil
            continue
        }
        fmt.Println(value)
    }
}
```

This fragment assumes two `<-chan int` variables that eventually close. Setting the local exhausted source to nil disables its case; it does not change the original channel or other aliases. In a `select`, a receive from a closed channel is always ready and, once its buffer is empty, returns the zero value with `ok == false`; keeping that case active can spin while the other input has no value. Setting the exhausted channel to nil disables that case on the next select. Once both variables are nil the loop condition ends. Figure 9.9 shows this state change: listen to both sources, then only to the source that remains open, and exit after both are nil. This works only if both sources eventually close; nil disables a local `select` case but does not cancel a producer or close the source channel.

## Inside the runtime: queues, parking, and copying

The following model is useful for reading runtime source, not a public layout to depend on:

```text
hchan:
  qcount | dataqsiz | buf
  sendx | recvx
  sendq | recvq
  lock | closed | element type information

ring buffer: [0][1][2] ... [cap-1]
              sendx and recvx wrap around
```

`qcount` counts queued values; `dataqsiz` is capacity. `sendx` and `recvx` are indexes, not pointers. A ring buffer reuses slots instead of shifting all elements after a receive. Queue bookkeeping may be constant-time, but copying an element still costs time according to payload size.

When appropriate, a waiting partner allows direct handoff. Otherwise a send or receive uses the buffer. If the operation cannot progress, the G registers a `sudog` wait record on a queue and parks. A partner can make it runnable again; runnable does not mean it immediately executes.

Runtime locks protect channel metadata, though not every fast check acquires a lock. When a full buffer has a waiting sender, a receive may take the oldest value and put that sender's value into the newly available slot, preserving queue order. Direct handoff is an implementation optimization, not an application switch.

A general select manages `scase` records, randomized polling, and a consistent channel-lock order to avoid internal deadlocks. Waiting registers on the relevant queues; selecting a winner removes the other registrations. The compiler can optimize simple select forms, so there is no fixed universal overhead ratio versus a plain channel operation.

## Choose performance changes by the pressure they relieve

Many goroutines contending on one channel can make its lock hot. Batching reduces send count while increasing payload size or waiting time. Sharding spreads contention but complicates total ordering. Local buffers need a flush rule during shutdown. These techniques change the protocol's latency, memory, or ordering properties; inspect contention and measure the workload before choosing one.

## Predict before reading the answers

1. Why does receiving 7 after `close` still return true? What happens on every later receive once the buffer is empty?
2. Does sending a pointer make continued sender writes safe?
3. Who closes a worker pool's result channel when several workers send? What if the consumer leaves early?
4. A channel with capacity 2 already holds two values. Why can the third send be synchronized after an earlier receive, while the first two sends do not prove the receiver has finished processing?

**Answers:**

1. Seven is an actual queued value. Closure ends future sends without discarding it. Later empty receives return zero and false immediately, so loops must inspect completion.
2. No. The pointer is copied, while its object remains shared. Transfer ownership, copy data, or coordinate access.
3. A coordinator that can prove all senders have finished closes it. Early abandonment also needs cancellation and a join; receiver-side closure is unsafe while senders remain active.
4. Under the memory model, the `k`th receive from a channel of capacity `C` synchronizes before completion of the `k+C`th send. With `C=2`, the first receive frees room for the third send to complete. The first two sends only queued values. Each send still synchronizes before completion of its corresponding receive, but it does not wait for the consumer's later processing.

## References

- [Go specification: channels](https://go.dev/ref/spec#Channel_types), [select](https://go.dev/ref/spec#Select_statements), and [close](https://go.dev/ref/spec#Close) — language contracts.
- [The Go memory model](https://go.dev/ref/mem#chan) — communication ordering.
- [Go specification: `close`](https://go.dev/ref/spec#Close) and [receive](https://go.dev/ref/spec#Receive_operator) — channel closure, queued values, `ok`, and nil-channel behavior.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #66, PDF pp. 229–230 — disables an exhausted merge input by assigning nil, then exits after both inputs close (Figure 9.9).
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #67, PDF pp. 231–233 — contrasts rendezvous with buffered sends, recommends a reasoned initial capacity, and discusses worker/rate-limit cases and queue-sizing trade-offs.
- [Channel source](https://go.dev/src/runtime/chan.go) and [select source](https://go.dev/src/runtime/select.go) — implementation models, checked on 2026-10-31.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #64, PDF pp. 220–224 — buffered message/disconnect selection, single-producer choices, and the limits of draining while multiple producers remain active.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #65, PDF pp. 224–225 — `chan struct{}` marks a signal without payload; its meaning comes from the protocol rather than a boolean value.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 9, #66, PDF pp. 225–228 — nil send/receive, merging inputs, receives from closed channels, and a busy loop in the state machine; the nil-channel finish begins on p.229 and is audited in R0229.
- [Go specification: size and alignment guarantees](https://go.dev/ref/spec#Size_and_alignment_guarantees) and [`unsafe.Sizeof`](https://pkg.go.dev/unsafe#Sizeof) — zero-sized structs and measuring values under the current implementation.
- *Clean Code*, 2nd edition, Chapter 22, Producer-Consumer section, PDF p.476 — a queue makes the producer wait when full and the consumer wait when empty; this is a coordination principle, while Go behavior is defined by the channel contract above.

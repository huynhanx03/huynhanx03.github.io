---
title: "Acquire/Release and Happens-Before"
category: "Operating System"
tags: ["concurrency", "atomic", "memory-model"]
description: "Trace a one-time publication through an atomic flag, understand happens-before, and see exactly what release/acquire guarantees."
updated: 2026-10-29
translationKey: "operating-system/memory-ordering-acquire-release"
---

## 1. Atomicity and memory ordering answer different questions

An atomic operation guarantees that the operation on **that atomic object** follows the language's atomicity contract. That alone does not tell another thread what it may conclude about other variables.

Memory ordering answers the second question: when one thread publishes a state, which earlier operations are considered to happen before which later operations in the receiving thread? C++ and C define this using relations such as *sequenced-before*, *synchronizes-with*, and *happens-before*. These are rules for the program, not a promise that the CPU must write everything back to RAM.

## 2. Publish data with release/acquire

The example below publishes one value exactly once. The two functions run on separate threads.

```cpp
#include <atomic>
#include <iostream>
#include <thread>

int payload = 0;
std::atomic<bool> ready{false};

void producer() {
    payload = 42;
    ready.store(true, std::memory_order_release);
}

void consumer() {
    while (!ready.load(std::memory_order_acquire)) {
        // Wait for the one-time publication in this small example.
    }
    std::cout << payload << '\n';
}

int main() {
    std::thread writer(producer);
    std::thread reader(consumer);
    writer.join();
    reader.join();
}
```

Trace the ordering:

1. `payload = 42` executes before the producer's `store(..., release)`.
2. The loop continues only when an `load(..., acquire)` reads `true` written by that release store.
3. In this case, the release store **synchronizes-with** the acquire load.
4. The write to `payload` therefore *happens-before* its read: the write is sequenced-before the release, the release synchronizes with the acquire, and the acquire is sequenced-before the read.

No other write to `payload` occurs after publication, so the consumer reads `42`. If acquire still reads `false`, it has not received the publication signal; that iteration does not read `payload`.

This reasoning depends on specific assumptions: there is one publication; the payload is fully written before release; the consumer reads only after acquire receives the signal; and no thread modifies the payload concurrently afterward. Remove an assumption and a different synchronization protocol is needed.

## 3. Why `relaxed` is not enough to publish a payload

If both memory orders above are changed to `memory_order_relaxed`, `ready` remains atomic, and operations on the flag itself are still indivisible. But relaxed does not create a synchronization relationship with `payload`:

```cpp
payload = 42;
ready.store(true, std::memory_order_relaxed);

// Another thread
if (ready.load(std::memory_order_relaxed)) {
    std::cout << payload << '\n'; // No happens-before relation protects this read.
}
```

If the two threads make conflicting accesses to `payload` without a *happens-before* relation, the ordinary object has a data race in C/C++, and the behavior is undefined. Do not conclude that “seeing the `true` flag means the payload must be new”: relaxed only specifies the atomic object; it does not establish the required link for the remaining data.

Relaxed is still useful for an independent counter whose value does not publish or protect other state. Choose it based on the invariant that must hold, not because it merely looks faster.

## 4. When does acquire actually pair with release?

Acquire must read a value from the corresponding release store on the **same atomic object**, or from one of its side effects in a release sequence under the language's rules. Merely labeling an arbitrary load `acquire` does not create synchronization. In the one-time example above, the condition is easy to check because `ready` changes from `false` to `true` only once.

If a Boolean flag is reused for multiple rounds of data transfer, a `true` value may belong to an earlier round. The consumer could then mistake an old signal for publication of new data. Use a sequence number, buffer ownership, a mutex, or a proven protocol to distinguish generations; acquire/release does not manage data lifetime or reuse for you.

## 5. What does this guarantee not mean?

- **It is not an instruction to flush every cache to RAM.** Release/acquire are ordering semantics that the compiler and hardware must implement according to the memory model. The implementation depends on the architecture.
- **It does not guarantee that the consumer sees `true` by a deadline.** Acquire specifies what follows if a load receives the published value; it does not guarantee when the scheduler runs a thread or that a wait loop is fair.
- **It does not protect writes after release.** The publication relation connects operations before release to operations after acquire. If the producer keeps modifying the payload while the consumer reads it, more synchronization is required.
- **It does not turn several variables into one atomic transaction.** A single atomic flag may not protect an invariant spanning multiple fields.

The spin loop makes the protocol easy to see, but it is usually not the right way for an application to wait. Use a mutex, condition variable, or a blocking wait/notify primitive when the thread should sleep. Their API contracts also provide synchronization and are often easier to reason about.

## 6. Fences and mutexes

A fence is not a repair that can be placed arbitrarily around a data race. A fence has an effect only within an atomic protocol with a suitable communication link; if no atomic operation carries a signal between the two threads, a fence by itself does not publish data.

A mutex is often simpler: one thread writes data and unlocks; another locks the **same mutex** and reads. Lock and unlock create the required ordering under the API contract. Start with a mutex; write a custom atomic protocol only when there is a clear reason and you can prove its execution paths.

## 7. Check your understanding

**The consumer loads `false` with acquire. May it read the payload just written?** Not yet. That load has not received the release signal. In this example, the consumer keeps waiting and reads the payload only after a successful load.

**The producer writes the payload after the release store. Does the consumer's acquire make that write safe?** No. That write is not before release, so it is not part of the publication relation; it needs separate synchronization.

**A relaxed flag now reads `true`. Why can the program still be wrong when the payload is ordinary data?** The load does not synchronize with the store, so there is no happens-before relation protecting the payload read, and a data race may occur.

## Further reading

See [Atomic Operations and Memory Ordering](/en/notes/operating-system/atomic-operations-memory-order/) to distinguish atomicity, ordering, and multi-variable invariants; see [Locks and Mutexes](/en/notes/operating-system/locks-and-mutexes/) for higher-level synchronization primitives.

## Primary standards

- [WG21 C++ working draft N5014 (2025)](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2025/n5014.pdf), clauses `[atomics.order]` and `[intro.races]`: relaxed ordering, release/acquire, happens-before, and data races.
- [WG14 C11 committee draft N1570](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf), §§5.1.2.4 and 7.17.3: happens-before, release/acquire, relaxed ordering, and data races.

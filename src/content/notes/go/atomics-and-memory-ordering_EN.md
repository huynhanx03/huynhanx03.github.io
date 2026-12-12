---
title: "Go Atomics and the Memory Model: Publishing Data Safely"
category: "Go"
tags: ["golang", "concurrency", "atomic", "memory-model", "synchronization"]
description: "Follow an atomic Store and Load to understand publication, happens-before, immutable snapshots, and the limits of atomics when an invariant spans multiple fields."
updated: 2026-11-28
translationKey: "go/atomics-and-memory-ordering"
---

A service reads configuration for every request while another task occasionally loads a new version. Readers need to see a real version: for example, an endpoint and retry count that both belong to configuration version 8. If we update fields directly on the object in use, a request may see half of the old version and half of the new one. An atomic pointer lets us prepare a separate snapshot, then replace the published pointer with one operation.

Atomics are useful when we choose the right scope for them. Each atomic operation protects one atomic value; it does not turn several variables into one transaction. To use it correctly, we must follow the relation between the write, the read, and the data the pointer refers to.

## An atomic operation cannot be interleaved on one value

`sync/atomic` provides operations such as `Load`, `Store`, `Add`, `Swap`, and `CompareAndSwap` (CAS). Each operation is atomic for the value it operates on. For example, `Add(1)` is not split into an ordinary read, an addition, and an ordinary write that another goroutine can interleave between.

Named types such as `atomic.Int64`, `atomic.Bool`, and `atomic.Pointer[T]` have been available since Go 1.19. They make the value type explicit and require code to use atomic APIs to read or write the fields inside:

| Operation | What it does to one value | What to keep in mind |
| --- | --- | --- |
| `Load` | Reads the current value | Returns one atomically loaded value; it does not lock other fields |
| `Store` | Replaces the value | Publishes a new value; it does not update the object behind a pointer |
| `Add` | Adds an amount | Atomically performs a read-modify-write on one number |
| `Swap` | Writes a new value | Also returns the old value |
| `CompareAndSwap` | Compares, then writes if it still matches | The condition and write on that exact value form one atomic operation |

All Go atomics have **sequentially consistent** semantics. Go does not expose relaxed memory-order modes like some other languages. If atomic operation A is observed by operation B, A synchronizes before B. The memory-model section below connects that relation to ordinary data fields.

Atomics are not a promise that a program will be faster or that every operation is implemented without locks. The package describes them as low-level primitives and recommends channels or `sync` facilities for most ordinary synchronization. Choose atomics only when the data protocol fits, then measure a representative workload if performance is the reason.

## Publish a configuration snapshot

A model that is easy to follow is to build a new version that readers cannot yet see, then store a pointer to it. After publication, do not modify the snapshot:

```go
type Config struct {
	Version    uint64
	Endpoint   string
	MaxRetries int
}

type ConfigStore struct {
	current atomic.Pointer[Config]
}

func (s *ConfigStore) Publish(next Config) {
	snapshot := new(Config)
	*snapshot = next
	s.current.Store(snapshot)
}

func (s *ConfigStore) Load() (Config, bool) {
	snapshot := s.current.Load()
	if snapshot == nil {
		return Config{}, false
	}
	return *snapshot, true
}
```

The excerpt uses `sync/atomic`. `Config` deliberately contains only immutable or safely copied values such as numbers and strings; assume `Publish` is not called concurrently by multiple writers. The first `Load` may see nil because the zero value of `atomic.Pointer` is nil. The caller must decide whether a missing configuration means wait, use a default, or return an error.

`Publish` fills the snapshot before `Store`. `Load` reads the pointer once and returns a copy of the struct. The reader keeps every field from the same version. If `Config` later contains a map, slice, or pointer to a mutable object, copying the struct copies only those references; deep-copy that data or define ownership so nobody mutates published data.

Each read should keep one snapshot locally. Do not load a separate pointer for each field: a writer could publish a new version between the loads, making one request combine the `Endpoint` from version 7 with the `MaxRetries` from version 8. If there are multiple writers, atomic stores still avoid a data race on the pointer, but the last store is not necessarily the highest business version; serialize writers or define a version-checking protocol.

## Why a reader can see the prepared fields

Suppose a writer prepares version 8 in memory, then stores its pointer. A reader calls `Load` and receives the pointer published by that `Store`:

```text
writer: writes Version=8 and MaxRetries=4
        → atomic Store(pointer-to-v8)
        → atomic Load() returns pointer-to-v8
        → reader reads Version and MaxRetries
```

The field writes precede `Store` in program order. The atomic `Load` observes that store, so the store synchronizes before the load. By transitivity of happens-before, the writes that initialized the snapshot occur before the reads after `Load`. This is **publication**: an atomic operation publishes an already-built object for another goroutine to read.

Publication is not a lock around every later access. The example is also safe because the writer does not modify the object after `Store`. If a writer changes `snapshot.MaxRetries` while a reader reads it, the pointer can still be loaded atomically while the ordinary field is accessed concurrently without synchronization. Similarly, if a field refers to a map or slice and the writer modifies its elements after publication, the atomic pointer does not protect that mutable data.

In Go, **happens-before** is a transitive relation combining program order within each goroutine with the synchronization edges defined by the specification. It tells us which writes are guaranteed to be visible to reads in another goroutine. For atomics, Go specifies that all atomic operations behave as though they occurred in one sequentially consistent order; when an atomic read observes an atomic write, the corresponding synchronizes-before edge is created.

The memory model also says a program without data races can be explained by an appropriate sequential order. It does not force every execution to choose the same interleaving. Two valid outcomes can still differ when independent operations have not been ordered by the business protocol. Race freedom is a basis for reasoning; it does not define the order the product requires.

## An atomic pointer preserves a version while configuration changes

Suppose a reader has loaded a pointer to version 7. A writer builds version 8 and stores its new pointer. That reader still holds a pointer to version 7; a request starting later may load version 8. Because the old snapshot is not modified and remains referenced by the reader, both requests can read a complete version. Go keeps the old object reachable in memory; we do not manually reclaim memory as we would with a manually managed pointer.

This fits configuration that is read frequently, updated rarely, and can be replaced as a whole snapshot. It does not protect side effects in `Publish` or decide which writer is allowed to publish a version. If an update also creates external resources such as file descriptors, connections, or subscriptions, the lifetime and cleanup of old resources still need a separate design.

## Two atomics do not create a transaction for two fields

Suppose a wallet invariant is `available + reserved = 100`. We store the two numbers in separate atomics and move 30 units from available to reserved:

```go
var available atomic.Int64
var reserved atomic.Int64

available.Store(100)
reserved.Store(0)

// The writer transfers 30 units:
available.Store(70)
reserved.Store(30)

// The reader takes a snapshot:
a := available.Load()
r := reserved.Load()
```

Every access in the example is atomic, so these two fields have no data race under the assumption that there are no other ordinary accesses. But each field has its own position in the sequentially consistent execution:

| Step | Reader | Writer | Value after the step |
| --- | --- | --- | --- |
| 0 | | | `(available=100, reserved=0)` |
| 1 | Reads `available`, gets `100` | | `(100, 0)` |
| 2 | | Writes `available=70` | `(70, 0)` |
| 3 | | Writes `reserved=30` | `(70, 30)` |
| 4 | Reads `reserved`, gets `30` | | Reader combines `(100, 30)` |

The reader sees a total of `130` even though both stable states before and after total `100`. Go has not violated sequential consistency: the read/write schedule above is a valid order. The mistake is assuming that two `Load` calls create one simultaneous snapshot.

If an invariant requires two fields to be observed together, protect both the update and the read with the same mutex, or publish one immutable snapshot object through an atomic pointer. Two separate atomics are appropriate only when each value can be read independently without a shared transaction.

## CAS handles a conditional update on one value

A single quota may need to be checked and decremented without letting two callers consume the final unit:

```go
func takeOne(quota *atomic.Int64) bool {
	for {
		old := quota.Load()
		if old <= 0 {
			return false
		}
		if quota.CompareAndSwap(old, old-1) {
			return true
		}
	}
}
```

If another goroutine changes the quota after `Load` but before CAS, the value no longer equals `old`, so CAS returns false. The loop reads the new state and tries again. If the quota is still positive and CAS succeeds, the condition and decrement happen on one atomic value. `old > 0` also ensures that the subtraction in this example does not pass below zero.

The loop must recompute from the new state after every failed attempt. Do not put an email, charge, or non-repeatable side effect inside a CAS loop: a failed attempt may make the loop body run again. CAS gives a conditional update on that one atomic value; it does not lock another object or guarantee that every waiting goroutine eventually wins fairly.

## Choose an atomic or a mutex based on the invariant

Atomics fit a small boundary such as a counter, flag, one-word state, or replacement of an immutable snapshot. A mutex is usually easier to explain when one rule must read and update several fields together. A channel fits when we are transferring work or results between goroutines. [Data races and race conditions](/en/notes/fundamentals/concurrency_race/) shows why a program can have no data race and still break an invariant; [the mutex note](/en/notes/go/mutexes-rwmutex-and-shared-state/) explains a protection boundary across several fields.

Atomic types have usable zero values and must not be copied after first use. Keep them at a stable address, usually as a field in a service passed by pointer. `atomic.Value` fits when one needs to atomically load and store values of a consistent concrete type; every Store must use that same concrete type and Store(nil) is not allowed. For a known `*Config`, `atomic.Pointer[Config]` expresses the contract more directly.

Do not guess that an atomic will be faster than a mutex. Contention, cache coherence, writer count, how readers use the data, and snapshot construction costs all affect the result. First choose the mechanism that makes the invariant easy to verify; optimize only after a representative benchmark identifies the cost to address.

## Check your understanding

A task changes `available` from 100 to 70, then changes `reserved` from 0 to 30. Both fields are atomic. A reader gets `available=100` before the two stores and reads `reserved=30` after them. Is this a valid result under the API, and is the total-100 invariant protected?

**The read/write order is valid; the invariant is not protected.** Each operation is sequentially consistent on its own, but the two reads are not joined into one snapshot. Use one shared mutex or replace both fields with one immutable snapshot published through an atomic pointer.

## Sources and scope

- *100 Go Mistakes*, Chapter 8, Section 8.4.2 “The Go memory model,” PDF pp. 199–201: order within one goroutine; goroutine creation and exit; channel send/receive/close; buffered versus unbuffered channels; happens-before. The foundation about data races and race conditions remains in [the race note](/en/notes/fundamentals/concurrency_race/).
- *Clean Code*, 2nd edition, Chapter 22, “Know Your Language and Library,” PDF p.475: check each concurrent library's contract instead of inferring it from its name or popularity. The book discusses Java; the Go atomic contracts below come from official Go documentation.
- [`sync/atomic`](https://pkg.go.dev/sync/atomic@go1.27.4) — atomic types, Load/Store/Add/Swap/CAS, `atomic.Pointer`, `atomic.Value`, and sequential consistency; Go 1.27.3 docs accessed 2026-11-28.
- [Go memory model](https://go.dev/ref/mem) — synchronizes-before between atomic operations, happens-before, and sequential consistency; page dated 2022-06-06, accessed 2026-11-28.
- [Go 1.19 Release Notes](https://go.dev/doc/go1.19) — introduction of atomic types such as `atomic.Int64` and `atomic.Pointer[T]`.

The examples are reasoned from the book and official contracts; they were not run during this writing pass. This article publishes snapshots within one process; transactions across services or reload procedures with side effects need an application-level protocol.

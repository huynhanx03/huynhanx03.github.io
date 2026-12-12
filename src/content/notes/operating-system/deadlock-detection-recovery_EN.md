---
title: "Deadlock Detection and Recovery"
category: "Operating System"
tags: ["concurrency", "deadlock", "resource"]
description: "When prevention or avoidance is not used, detect cycles and choose a controlled recovery strategy."
updated: 2026-10-28
translationKey: "operating-system/deadlock-detection-recovery"
---

A deadlock occurs when a set of processes or threads wait cyclically for resources and none can progress far enough to release what it holds. If a system chooses detection and recovery instead of preventing every deadlock, it must track ownership and outstanding requests, find the stuck state, and choose a way to break it.

## Detection

With one instance of each resource type, a cycle in a wait-for graph indicates deadlock. For example, A holds `L1` and waits for `L2`, while B holds `L2` and waits for `L1`; `A → B` and `B → A` form a cycle.

When a resource type has multiple instances, a cycle alone is not enough. Suppose the system has two instances of `R1` and one of `R2`:

| Thread | Currently held `(R1, R2)` | Still needed `(R1, R2)` to continue |
| --- | ---: | ---: |
| A | `(1, 0)` | `(0, 1)` |
| B | `(0, 1)` | `(1, 0)` |
| Available | `(1, 0)` | — |

A waits for `R2` held by B; B waits for an `R1` held by A, so the graph has a cycle. But one `R1` is available: the system can grant it to B, B can finish and release both resources, and then A can continue. This is a cycle without deadlock.

For multiple instances, a detector can start with `Work = Available`. Repeatedly find an unfinished thread whose current request does not exceed `Work`; simulate it finishing, then add the resources it holds back to `Work`. The model assumes that once the current request is met, the thread can finish and release its allocation; if it issues another blocking request first, the detector must inspect the new state. Any threads that remain unfinished cannot finish under this snapshot model. This check assumes requests and allocations were captured consistently; a snapshot assembled across different moments can produce a false conclusion.

Here is the step-by-step trace for the example above. Every pair is ordered as `(R1, R2)`:

| Step | `Work` before checking | Can the request be met? | Simulate completion and update `Work` |
| --- | ---: | --- | --- |
| Start | `(1, 0)` | — | — |
| Check A | `(1, 0)` | No: A needs `(0, 1)` | Keep `(1, 0)` and check another thread |
| Check B | `(1, 0)` | Yes: B needs `(1, 0)` | B returns its held `(0, 1)`, so `Work = (1, 1)` |
| Check A again | `(1, 1)` | Yes: A needs `(0, 1)` | A returns its held `(1, 0)`, so `Work = (2, 1)` |

The subtle point is why B's completion adds only `Allocation_B = (0, 1)` to `Work`, not its request `(1, 0)` as well. To simulate B finishing, the detector temporarily grants the available `R1` to B. When B finishes, that `R1` returns to the pool it came from. Therefore `Work_after = Work_before − Request_B + Allocation_B + Request_B = Work_before + Allocation_B`. The two transfers of `R1` cancel out; the net increase in `Work` is the resource B held before the snapshot: `(0, 1)`. Since A can then finish too, the graph cycle is not a deadlock.

In an application, an instrumented lock graph can detect reversed lock ordering. Thread dumps and lock-wait traces help find real cycles, but one snapshot does not always prove deadlock: a thread may be waiting for I/O, a callback, or an external service that can still complete. Combine wait state with resource ownership, wait duration, progress across multiple snapshots, and the operation's timeout boundary.

## Recovery

Options include terminating a task, rolling back a transaction, preempting a resource that supports it, or restarting a service. For a transaction, rolling back to a savepoint or restarting can be safe when the boundary is clear and external side effects are handled separately. For a process mutex, forcibly stopping its owner may leave an invariant half-updated; it is often safer to stop or restart a larger recoverable owner.

Choose a victim based on priority, work that would be lost, rollback ability, restart cost, and data or service impact. Repeatedly choosing the same task can turn deadlock into starvation; track victim history or increase its effective cost after each rollback. Once the cycle is broken, verify that resources were released, invariants were restored, and the canceled request can be retried safely.

Timeouts detect long waits but do not resolve consistency and do not prove deadlock. Cleanup handlers, transaction boundaries, idempotent operations, or a supervisor that can safely restart the service may be required. Before retrying, determine whether the previous attempt committed; otherwise it may perform the same side effect twice.

## Check your understanding

**Does a timeout prove deadlock?** No; the operation may simply be slow.

**Is it always safe to terminate a thread holding a lock?** No.

**Does a wait cycle with multiple instances of `R1` and `R2` always prove deadlock?** No. One available instance may let a thread finish and release resources, breaking the cycle.

**If the detector sees A requesting `(0,1)`, B requesting `(1,0)`, and `Available=(1,0)`, who can run first?** B can take `R1`, finish, and release its resources; `Work` is then `(1,1)`, so A can take `R2` and finish. B's request does not increase `Work` net: B uses `R1` and returns it; the net increase is the `R2` it held already.

**Is it always safe to retry after a timeout?** No. The first attempt may have written data or called another system before its response was lost.

## Further reading

Prevention often breaks a necessary deadlock condition through lock ordering or allocation rules. The vector `Work`/`Request` procedure was also checked against the [MIT Operating Systems Lecture Notes: Deadlock](https://people.csail.mit.edu/rinard/teaching/osnotes/h4.html); OSTEP Chapter 32 presents detection through resource graphs and cycles, not this vector table.

---
title: "Robust Mutexes and Handling Owner Death"
category: "Operating System"
tags: ["concurrency", "mutex", "recovery"]
description: "Trace data state after a mutex owner dies and design recovery around the POSIX robust-mutex contract."
updated: 2026-10-30
translationKey: "operating-system/robust-mutexes-owner-death"
---

A mutex normally provides mutual exclusion when every owner follows the expected path: acquire the lock, preserve the invariant, then unlock. If a thread or process terminates unexpectedly while still holding the lock, two separate problems arise: **the lock is held by an owner that no longer exists**, and **the data may have been only partly updated**. A robust mutex detects the first problem; the application still has to recover from the second.

## How does an ordinary mutex differ from a robust one?

With the default PTHREAD_MUTEX_STALLED behavior, if an owner dies without unlocking, the mutex remains locked; a later lock attempt may wait forever. A robust mutex is initialized with PTHREAD_MUTEX_ROBUST. If its owner dies while holding it, the next lock attempt returns EOWNERDEAD but still transfers ownership to the caller.

Here is the easy bug to make: EOWNERDEAD is nonzero, but it does not mean “the lock was not acquired.” The caller owns the mutex and the protected data is marked inconsistent. Do not continue reading or writing as if pthread_mutex_lock had returned zero.

## Recovery sequence

Suppose shared memory stores two balances, available and reserved, with the invariant available + reserved = total. The owner transfers 30 units by subtracting from available before adding to reserved, then is killed halfway through. The invariant is temporarily broken.

| Step | State |
| --- | --- |
| Owner starts | Acquires the lock; available decreases by 30; owner dies before increasing reserved |
| Next waiter | pthread_mutex_lock returns EOWNERDEAD; the caller owns the lock |
| Recovery | Caller reads a journal/version to identify the unfinished operation, then repairs or rolls back |
| Recovered | Calls pthread_mutex_consistent, then unlocks |
| Cannot recover | Unlocks without consistent; the mutex becomes ENOTRECOVERABLE |

If the recovery thread also terminates before calling pthread_mutex_consistent, the next waiter still receives EOWNERDEAD. If the lock is unlocked while inconsistent, later attempts return ENOTRECOVERABLE; under the API contract, the mutex may then only be destroyed. Robustness does not roll back changes, replay a journal, or decide which balance is correct.

## Scope and setup

Robustness is an attribute configured when the mutex is initialized; it is not the default behavior. With multiple processes, the mutex must be in shared memory and configured with both PTHREAD_PROCESS_SHARED and PTHREAD_MUTEX_ROBUST. Every process must agree on the recovery protocol and shared-memory lifecycle.

On Linux, the man page records an implementation-specific case: with a process-shared robust mutex, an owner that calls execve without unlocking may also cause an EOWNERDEAD notification. This is a Linux detail, not a POSIX rule to assume on every system.

## Design data that can be recovered

A robust mutex only reports that the previous owner disappeared while holding the lock. It does not reveal how far an update got. For reliable recovery, the critical section needs a checkable invariant and a way to identify the incomplete step, for example:

- write a journal intent before changes, then mark the operation committed after all steps;
- write a new copy elsewhere and switch a pointer/version as the final step;
- use a version/checksum to recognize an incomplete structure;
- if the correct state cannot be determined, report failure and rebuild from an authoritative source.

Not every operation can be rolled back. Sending an email or calling an external service cannot be undone by a mutex; an application-level transaction protocol or idempotency key is needed.

## Check your understanding

**pthread_mutex_lock returns EOWNERDEAD: does the caller own the lock?** Yes. The caller owns the mutex and must choose between recovery and marking the state unrecoverable.

**Is it safe to call pthread_mutex_consistent before repairing the data?** No. It declares that the data has been repaired; calling it too early may let the next thread use a broken invariant.

**Can a robust mutex replace a journal?** No. It reports owner death; a journal, version, or transaction is how the application finds the correct data state.

## Further reading

- [Locks and mutexes](../locks-and-mutexes/) explains ownership and invariants during the normal path.
- [Deadlocks and livelocks](../deadlocks-and-livelocks/) distinguishes mutual waiting from recovery after an owner dies.

## Sources

- [Linux man-pages: pthread_mutexattr_setrobust(3)](https://man7.org/linux/man-pages/man3/pthread_mutexattr_setrobust.3.html), stalled/robust states and Linux behavior.
- [POSIX Programmer's Manual: pthread_mutex_lock(3p)](https://man7.org/linux/man-pages/man3/pthread_mutex_lock.3p.html), ownership after EOWNERDEAD and the unrecoverable state.
- [POSIX Programmer's Manual: pthread_mutex_consistent(3p)](https://man7.org/linux/man-pages/man3/pthread_mutex_consistent.3p.html), the recovery confirmation contract.


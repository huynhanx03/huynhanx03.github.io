---
title: "System calls, traps, and the user/kernel boundary"
category: "Operating System"
tags: ["system call", "kernel", "protection", "process"]
description: "Follow an application request into the kernel, see how the CPU changes privilege, and learn why a system call is not just a function call."
updated: 2026-10-29
translationKey: "operating-system/system-calls-and-traps"
---

An application needs to read a file, create a process, or send network data, but must not freely manipulate devices and machine memory. A **system call** is a controlled interface through which a program asks the kernel to provide those services.

A library call such as `read()` may prepare arguments and enter the corresponding system call. Library APIs and system calls are not necessarily one-to-one: a library may validate data, combine operations, or use another mechanism depending on the OS. In the book's C/Unix model, the wrapper places the syscall number and arguments according to a calling convention/ABI, executes an architecture-defined trap instruction, then decodes the kernel result before returning to the caller. This wrapper is why C code looks like an ordinary function call even though a privilege transition occurs inside it.

## Transferring control

A user program runs with limited privileges. To make a system call, it places a service number and arguments according to the ABI, then executes a trap/syscall instruction provided by the CPU. The CPU enters kernel mode, selects a safe entry point, and saves state for the kernel to handle. The kernel checks pointers, arguments, identity, and permissions before accessing resources.

After processing, the kernel returns a result or error according to the ABI and restores user mode. An application cannot elevate privileges simply by jumping to a kernel address; hardware and page-table configuration enforce the protection boundary.

## System calls, traps, interrupts, and exceptions

- **System call:** a program deliberately requests a service.
- **Interrupt:** an asynchronous event, commonly from a device or timer, that needs CPU attention.
- **Exception/fault:** a condition raised while an instruction executes, such as division by zero or a page fault.
- **Trap:** an architectural term for a special control-transfer mechanism; exact classification differs among documents and ISAs.

These events can all enter the kernel, but their causes and continuation behavior differ. A timer interrupt lets the scheduler regain the CPU; a page fault lets the kernel load a page or report an error; a system call starts with an application request.

## Why does a system call have a cost?

Changing privilege requires saving/restoring state and running kernel logic. The operation may also wait for a device or be rescheduled. But do not assume all system calls cost the same: a short call may complete quickly, while a `read` from a slow device may block. Combining operations can sometimes reduce overhead, but changed semantics and buffering also matter.

The kernel must validate data coming from userspace. A pointer may be invalid or memory may change between checks; kernel APIs must handle this safely. This is why system calls have explicit limits and errors instead of trusting every application argument.

### Measuring a cost without confusing a function call with a system call

A system call crosses the kernel boundary, but it does not necessarily switch the CPU from one process to another. If the kernel handles the request and returns to the calling thread, privilege changes without a context switch. A call may take longer when it blocks, is preempted, or wakes other work, so “system-call cost” and “context-switch cost” are different measurements.

To estimate a short system-call path, repeatedly call an operation such as `read(fd, buffer, 0)` on a valid file descriptor. Open the file before timing, run N calls in one batch, and calculate:

```text
average time per call ≈ (t_end - t_start) / N
```

This measures the specific `read` path on that machine: the library wrapper, kernel entry/exit, descriptor checks, and other path work may all contribute. It is not a constant for every system call. A long batch makes clock-read and loop costs a smaller fraction of the result. An empty-loop measurement can show some baseline cost, but subtracting it does not automatically isolate kernel overhead.

For elapsed time, use `clock_gettime(CLOCK_MONOTONIC, ...)` instead of a wall clock that can jump when system time changes. Linux also provides `CLOCK_MONOTONIC_RAW`, which is not frequency-adjusted but is not a portable POSIX clock. `clock_getres()` reports a clock's stated resolution; that number does not guarantee a noise-free measurement or accuracy to every nanosecond. On some architectures, `clock_gettime()` is served through the vDSO in userspace, so reading the clock itself does not represent a kernel system call. The book suggests `gettimeofday()` and `RDTSC`: `gettimeofday()` measures wall-clock time and can jump, while x86 `RDTSC` does not by itself serialize earlier or later instructions. Use the TSC only for architecture-specific measurements after handling instruction ordering, migration, and the execution environment correctly.

Measuring a context switch requires a thread or process to block so the scheduler runs another task. A simple model uses two processes, A and B, connected by two pipes: A writes a token to B and reads a reply; B reads the token and writes the reply back. If both run on one CPU and block in turn, each A→B→A round trip has about two process switches. If R is the number of round trips and Δt is total elapsed time, divide by the actual number S of switches; in this model S is approximately 2R. The result `Δt/S` is a handoff time for this workload, not the pure cost of saving registers: the pipes, system calls, wakeups, scheduler decisions, caches, and benchmark code also contribute.

On Linux, `sched_setaffinity()` can restrict each process to the same CPU on which it is allowed to run; read the affinity back to see the effective mask. Affinity only restricts where a task is eligible to run; it does not reserve that CPU for the benchmark, and a cpuset cgroup can further restrict the mask. If A and B run on different CPUs, the measurement includes cross-core communication and is no longer the same-CPU context-switch experiment. Report the CPU/OS, synchronization method, iteration count, switch count used as the divisor, timer, and distribution across batches; do not present one number as a fixed property of the system.

## Errors are part of the contract

If a file does not exist, access is denied, or a socket is closed, the kernel returns an error status. A library wrapper may expose it as a return value, error code, or exception depending on the language. Applications need to distinguish retryable errors, configuration problems, and permanent failures.

Not every error means the kernel failed the entire operation. A write that returns fewer bytes than requested may be a partial write, and the caller may need to continue. Read the API contract instead of treating a success return as a guarantee that every byte reached its final destination.

## Summary

- A system call lets a user program request protected kernel work.
- The CPU changes privilege through an architectural mechanism; the kernel validates arguments and permissions.
- System calls, interrupts, and exceptions have different causes even though each can enter the kernel.
- Cost depends on the operation; waiting for I/O differs from a mode switch alone.
- Entering the kernel does not automatically mean a context switch; measure system calls and task handoffs separately.
- System-call results have specific semantics, including partial success and errors.

## Check your understanding

**Is every library function call a system call?** No. It may run only in userspace or call the kernel when needed.

**Are interrupts and system calls the same because both enter the kernel?** No. An interrupt is commonly asynchronous; a system call begins with a deliberate program request.

**Does a successful network write system call mean the data reached the remote machine?** No. It reports success according to the sending layer's contract, not application acknowledgment or remote processing.

**`clock_getres()` reports 1 ns. Does that make a 300 ns system-call measurement exact?** No. Clock resolution does not remove noise, loop and timer costs, or machine variation. Measure many operations per batch and report the result as a conditional estimate.

**Two processes take 2 μs per pipe ping-pong round trip. Can we call that 1 μs for every context switch?** No. Only divide by two if the trace actually has two handoffs per round trip; the elapsed time also includes system calls, pipes, wakeups, scheduling, and caches. Running the processes on different CPUs measures another path.

## Read next

Next: create and finish processes with operations such as `fork`, `exec`, and `wait`.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 6 §§6.1–6.2 (chapter pp. 1–5; supplied PDF pp. 69–73), explains the library wrapper, calling convention, trap instruction, trap table, and state saving on kernel entry. Its x86 register/stack example is not generalized to other ISAs.
- *Operating Systems: Three Easy Pieces*, Chapter 6 measurement homework (chapter p. 14; supplied PDF p. 82), proposes batched system-call timing, warns about timer precision, describes pipe ping-pong, and asks readers to pin both processes to one CPU.
- [clock_gettime(2)](https://man7.org/linux/man-pages/man2/clock_gettime.2.html), [gettimeofday(2)](https://man7.org/linux/man-pages/man2/gettimeofday.2.html), and [sched_setaffinity(2)](https://man7.org/linux/man-pages/man2/sched_setaffinity.2.html), Linux man-pages 6.19, checked 2026-10-29. Clock, vDSO, and affinity details are scoped to POSIX/Linux as applicable.
- [Intel 64 and IA-32 Architectures Software Developer's Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), `RDTSC` instruction entry, checked 2026-10-29; used only to describe x86 timestamp-ordering limits.

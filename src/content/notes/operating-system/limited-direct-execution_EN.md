---
title: "Limited direct execution: speed with control"
category: "Operating System"
tags: ["operating system", "cpu virtualization", "trap", "kernel"]
description: "Learn why user code runs directly on the CPU and how system calls and timers preserve kernel control."
updated: 2026-10-29
translationKey: "operating-system/limited-direct-execution"
---

If the kernel simulated every user instruction in software, programs would be slow. But if a program ran on the CPU with full privileges, it could occupy the processor forever or modify system state. **Limited direct execution** addresses both concerns: user code runs directly in user mode, while controlled entry points let the CPU and kernel regain control when needed.

## User mode and kernel mode

The CPU supports privilege levels. Ordinary user instructions run directly for performance; privileged instructions, such as configuring trap entry or controlling a device, are allowed only in kernel mode. User mode does not mean that a program is emulated: it runs on the real CPU but cannot perform every operation on its own.

When an application needs a service, a library prepares the system-call number and arguments according to the ABI, then executes a CPU-supported control-transfer instruction. The CPU enters the kernel through a configured entry and saves enough state to resume the program later; the exact save mechanism depends on the architecture. The kernel validates the request, performs the work, and returns through a privileged mechanism. User code cannot choose an arbitrary address and jump into a kernel routine.

## Trap tables and responsibility boundaries

During boot, the kernel runs in privileged mode and installs a trap table so the hardware has safe handlers for system calls, exceptions, and interrupts. Only privileged code can change this setup; letting a user process choose its own handler could bypass permission checks. When creating a process, the kernel records metadata, builds an address space and initial stack, then uses the return-from-trap path to enter user mode. When `main` returns, the runtime commonly calls `exit`, trapping into the kernel so it can collect status and release resources. This is a conceptual protocol; actual steps and instruction names depend on the ISA and OS.

A system call looks like a function call because a userspace library wraps the privilege transition in an ordinary function following the usual calling convention. Inside the wrapper, arguments and the syscall number are placed according to the ABI; after the kernel returns, the wrapper decodes the result and returns it to the program. A C function call and an entry into the kernel are related layers, not the same event.

## Timer interrupts reclaim the CPU

If the kernel only waits for a process to make a system call or call `yield`, that is a cooperative approach: a program that never yields can keep the CPU in an infinite loop. A timer interrupt gives the kernel a way to regain control without the process's cooperation. The timer is configured during boot; when it expires, hardware transfers control to a kernel handler and the scheduler can preempt the process. If the timer is unavailable or incorrectly masked, one task could make the system unresponsive.

Timers also add overhead and have finite resolution; modern schedulers use more advanced tickless and timer mechanisms than a simple fixed-tick model. An interrupt enters the kernel but does not require a process switch: the scheduler may choose to continue the current process.

## Kernel code can be interrupted too

A timer does not arrive only while the CPU is running user code. It can interrupt the kernel while the kernel is handling a system call or another interrupt. The kernel must therefore protect internal state that takes several steps to update; otherwise, another handler may read it halfway through a change.

For example, suppose a run queue stores both a `head` pointer and an element `count`, with the invariant “the queue is empty exactly when `head == NULL` and `count == 0`.” When removing the last item, the kernel sets `head = NULL` and then decrements `count`. If a timer handler runs between those writes, it sees `head == NULL` but `count == 1`. Neither individual write is wrong; the problem is that the handler observed the invariant while it was being updated.

A simple kernel can disable local interrupts during a very short critical section so a handler on the same CPU cannot interrupt it. This is only local protection: on a multiprocessor, another CPU can still access the queue, so state shared across CPUs needs an inter-CPU synchronization mechanism such as a lock. Keeping interrupts disabled too long also increases handling latency; depending on the device and architecture, events may be delayed, accumulated, or lost.

The lock must also fit the execution context. If ordinary kernel code holds a spinlock and is preempted by a local interrupt handler that tries to acquire the same lock, the handler may spin forever: the lock holder cannot resume to release it until the handler finishes. The kernel must prevent this kind of re-entry or choose a locking protocol safe for the contexts that share the data. In Linux, the choice depends on the interrupt type and kernel configuration; notably, `spinlock_t` semantics differ under PREEMPT_RT. This is a model for understanding kernel races and deadlocks, not an instruction to disable interrupts or write locks in an application. See [how locks are implemented and how waiters behave](/en/notes/operating-system/lock-implementation-spin-wait/).

## Creating a process safely

The kernel creates an address space, initializes the stack and registers, sets an entry point and required permissions, then uses return-from-trap to start the process in user mode. When a timer interrupt arrives, hardware first saves some user state to enter the kernel; if the scheduler selects another process, the kernel then saves the old process's required context, restores the new process's context, and switches kernel stacks. The later return-from-trap restores the selected process's user state. These are two save/restore layers in the book's xv6/architecture example, not a universal register layout.

## Summary

- User code runs directly on the CPU for performance.
- CPU privilege levels prevent user code from performing kernel-only operations.
- The kernel installs privileged handlers before running user code; a system call or trap is a controlled entry.
- A timer interrupt lets the kernel preempt a task that does not yield.
- Entering the kernel on an interrupt does not necessarily switch processes.
- Hardware provides mechanisms; the kernel enforces policy and checks permissions.

## Check your understanding

**Does the kernel simulate every user instruction?** Usually not; user code runs directly with limited privileges.

**Is a system call an ordinary function jump?** No. The CPU changes privilege through a special mechanism.

**Must a process voluntarily yield before the scheduler can switch tasks?** No. Timer interrupts enable preemption.

**Does every system call or timer interrupt switch processes?** No. The kernel can handle the event and continue the same process.

**Do interrupts disabled on one CPU protect a queue from other CPUs?** No. They only prevent some local handlers from interrupting; state shared across CPUs needs inter-CPU synchronization.

**Why should a handler not spin on a lock held by the thread it interrupted?** The interrupted thread can run again and release the lock only after the handler finishes; if the handler waits for that lock, both are stuck.

## Read next

A scheduler distributes CPU time using queues and weights; lottery scheduling is one proportional-sharing model.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 6 §§6.1–6.5 (chapter pp. 1–12; supplied PDF pp. 69–80), covers limited direct execution, trap tables, user/kernel mode, timer interrupts, cooperative/preemptive control, and the context-switch sequence. The book's xv6/x86 details are treated as architecture examples, not universal rules.
- Linux kernel documentation, [Lock types and their rules](https://docs.kernel.org/locking/locktypes.html), distinguishes locking by execution context, CPU-local scope, and semantics that change under PREEMPT_RT. This checks a current Linux implementation, not a rule for every OS.

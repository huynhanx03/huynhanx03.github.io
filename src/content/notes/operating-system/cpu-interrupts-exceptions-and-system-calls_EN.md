---
title: "Interrupts, Exceptions, and System Calls"
category: "Operating System"
tags: ["computer-architecture", "kernel", "interrupt", "system-call"]
description: "Distinguish three paths into the kernel and trace a blocked read as a device wakes it and it returns to userspace."
sources:
  - title: "Intel 64 and IA-32 Architectures Software Developer's Manual"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html"
  - title: "Linux kernel: Entry/exit handling"
    url: "https://docs.kernel.org/core-api/entry.html"
  - title: "Linux kernel: Generic IRQ handling"
    url: "https://docs.kernel.org/core-api/genericirq.html"
  - title: "Linux kernel: Unreliable Guide To Locking"
    url: "https://docs.kernel.org/kernel-hacking/locking.html"
updated: 2026-10-29
translationKey: "operating-system/cpu-interrupts-exceptions-and-system-calls"
---

The CPU must transfer control to the kernel when a device needs service, an instruction encounters a special condition, or a program requests an operating-system service. All three paths can lead to kernel code, but they differ in **who starts them**, **when they happen**, and **how the kernel resumes the program**.

## 1. Three causes, three meanings

| Event | What starts it? | Tied to the current instruction? | Example |
| --- | --- | --- | --- |
| **Device interrupt** | A device or interrupt controller reports an event | No; it comes from outside the instruction stream and the CPU accepts it at an architecturally permitted point | A device reports I/O completion; a timer reports a time boundary |
| **Exception** | The CPU detects a condition while processing an instruction | Yes; the instruction is the place to inspect to resolve or report the condition | Page fault, invalid opcode, CPU divide error |
| **System call** | A program deliberately requests a kernel service | The request is deliberate; the CPU usually enters the kernel through a synchronous instruction such as `syscall` or `svc` | `read`, `write`, `open`, `fork` |

Keep **meaning** separate from the **CPU entry mechanism**. A system call is a program's request; on many architectures, the system-call instruction uses a controlled trap/exception path. It is not an external device interrupt. The syntax, vector, registers, and state-saving rules depend on the ISA and ABI.

## 2. CPU entry transfers control; it may not switch tasks

When the CPU accepts an event, the architecture's entry mechanism transfers control to the appropriate handler. The hardware records the return state required by that architecture; kernel entry code may save additional registers, select a kernel stack, and establish the handling context. The hardware does not necessarily save the entire state of a process by itself.

The handler then classifies the event and updates kernel state. After handling it, the kernel can:

- return to the same task and continue at the appropriate instruction;
- return a system-call result to userspace;
- or invoke the scheduler to run a different task.

Entering the kernel **does not mean** a context switch happened. A short interrupt often finishes and the interrupted task resumes. A system call can instead block its task; the kernel then switches to another task before the original call can finish.

Details such as the vector table, privilege level, stack transition, and return instruction differ across x86-64, Arm, and other ISAs. The trace below is conceptual; it is not a register-by-register trace for a specific CPU.

## 3. Trace a `read` that must wait for a device

Suppose a task calls `read` on a device and the data is not ready. A library wrapper commonly packages the system-call number and arguments according to the ABI, then executes the entry instruction.

| Step | What happens | State of the task calling `read` |
| --- | --- | --- |
| 1 | The CPU enters the system-call path from userspace; the kernel reads the call number and arguments according to the ABI. | Running in the kernel |
| 2 | The kernel checks the descriptor, length, and userspace buffer according to the syscall's rules. The device has no data yet. | Moves to wait for an event |
| 3 | The kernel removes the task from the runnable queue and the scheduler runs another task. `read` has not returned. | Sleeping; syscall is incomplete |
| 4 | The device reports completion with an interrupt. The IRQ handler identifies the source, handles the necessary state, and wakes the waiting task. | Runnable, but not necessarily running yet |
| 5 | When the scheduler selects the task again, it resumes in the kernel's `read` path; the kernel completes the result or reports an error/partial result. | Running again in the kernel |
| 6 | The kernel follows the system-call return path, restores the required state, and returns the CPU to userspace. | `read` returns a byte count or an error under the API |

The interrupt only makes the task **runnable**; it does not guarantee immediate execution. The scheduler still decides which task gets the CPU. If data is already available in the page cache or a kernel buffer, another `read` may finish without waiting for a device interrupt. This trace assumes the operation really blocks while waiting for the device.

The device path in more detail—request, DMA/PIO, completion queue, and wakeup—is covered in [Interrupts and DMA](/en/notes/operating-system/interrupts-and-dma/) and the [I/O device model](/en/notes/operating-system/io-device-model/).

## 4. Exceptions: handle the instruction that caused the event

An exception is tied to instruction execution, but recovery depends on the condition and the program state.

- **Recoverable fault:** a page fault may occur because a page is not in RAM yet. The kernel may load it and retry the instruction; if the address is invalid or access is not permitted, the operating system may report an error to the process instead.
- **Trap or breakpoint:** often used to report an intentional event such as a debugging breakpoint. The resume address rule depends on the ISA and trap type.
- **Serious failure:** some hardware errors or CPU states cannot be safely recovered; the kernel may stop the task or the whole system.

`fault`, `trap`, and `abort` are common classification terms in x86 documentation; do not assume every architecture uses them with identical rules. Likewise, an instruction-level divide error does not mean that every `x / 0` expression in C/C++ must raise a catchable exception: the language may define that operation as undefined behavior.

If the kernel returns without fixing the cause of a fault, the same instruction will usually fault again. A fault in kernel code is not automatically delivered as a signal to a process; the kernel may handle it internally, report a kernel error, or stop depending on the fault and context.

## 5. Interrupt handlers must respect their execution context

In Linux, a hard-IRQ handler runs in interrupt context and generally needs to stay short: identify the device, read or write the required state, record the event, and hand longer work to a deferred-work mechanism. A handler generally cannot sleep like an ordinary task because there is no task context that can block in that way.

A driver can register a threaded interrupt handler: the primary handler still runs in hard-IRQ context, does minimal work, and requests that a thread be woken; the thread-side handler runs in process context and can use operations that may sleep under their API contracts. PREEMPT_RT also changes interrupt execution through forced threading and has its own exceptions. Do not generalize from one kernel configuration to all others.

Edge-triggered and level-triggered IRQs also differ in how the event source is held or recorded. The driver and IRQ controller must coordinate acknowledge/mask/EOI operations for the device; incorrect handling can cause repeated interrupts or missed events. Consult Linux's generic IRQ documentation for implementation details.

## 6. Kernel entry is different from a context switch

Two operations are often conflated:

1. **Entry/exit** transfers the CPU between userspace and the kernel to handle a request or event.
2. **Context switch** saves the state needed for the current task and restores another task's state.

A fast system call can enter and leave the kernel without switching tasks. A timer interrupt may lead to the scheduler and a context switch, but it may also return to the task that was running. A system call waiting for I/O usually needs to switch tasks so the CPU can do useful work elsewhere. These paths are related; they are not three names for the same operation.

## 7. A userspace pointer is untrusted input

A parameter such as `buf` in `read` is an address supplied by userspace. The kernel cannot treat it as a valid kernel pointer: the region may be unmapped, lack the required permissions, or change state while the syscall runs. The kernel must access it under the operating system's safety rules, handle copy failures, and prevent an invalid address from corrupting kernel memory.

So parameter validation is more than “check whether the pointer is non-null.” The exact checks, copy behavior, and possibility of a partial result depend on the syscall and operating system. Continue with [System Calls and Traps](/en/notes/operating-system/system-calls-and-traps/) to trace the ABI/kernel API boundary.

## 8. Check your understanding

**A device has just reported I/O completion. Is the waiting task guaranteed to run immediately?** No. The handler can wake it; the scheduler decides when it runs.

**Is every page fault a program bug?** No. Demand paging can cause an ordinary fault; the kernel may load the page and retry the instruction.

**Must a fast system call switch context?** No. The kernel can handle it and return to the same task.

**Is a system call a device interrupt?** No. It is a deliberate request from a program, although the ISA often uses a trap/exception entry path to enter the kernel.

## Further reading

Read [Context Switches and Process State](/en/notes/operating-system/context-switch-and-process-state/) to see what the scheduler saves/restores; read [I/O Polling, Interrupts, and Completion Queues](/en/notes/operating-system/io-polling-interrupts-completion-queues/) to compare ways to detect completion.

## Sources

- *Operating Systems: Three Easy Pieces*, chapter 6 §§6.1–6.5 (supplied PDF pp. 69–80): traps, user/kernel mode, timer preemption, trap state, and context switching; chapter 36 §§36.1–36.10 (PDF pp. 410–420): devices, polling, interrupts, DMA, and completion. These are mechanisms in the supplied book, not a complete description of current Linux implementation.
- [Intel 64 and IA-32 Architectures Software Developer's Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), Vol. 3A, chapter 6 and Vol. 2, `SYSCALL`: a concrete example of entry, interrupts/exceptions, and an instruction; Intel-specific details do not transfer unchanged to Arm.
- [Linux kernel: entry/exit handling](https://docs.kernel.org/core-api/entry.html), [generic IRQ handling](https://docs.kernel.org/core-api/genericirq.html), and the [locking guide](https://docs.kernel.org/kernel-hacking/locking.html): current entry boundaries, hard/threaded IRQs, and limits on operations that can sleep.

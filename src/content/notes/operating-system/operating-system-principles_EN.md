---
title: "What Does an Operating System Do? Three Pillars and Design Goals"
category: "Operating System"
tags: ["operating system", "virtualization", "concurrency", "persistence"]
description: "Understand the OS as a resource manager and service interface through virtualization, concurrency, and persistent storage."
updated: 2026-10-30
translationKey: "operating-system/operating-system-principles"
---

A running program repeatedly fetches instructions from memory, decodes them, and executes them. But a computer usually needs to run many programs, share RAM and devices, and preserve data after power is turned off. The operating system coordinates hardware and applications so these tasks can happen without every program having to control the entire machine itself.

An OS is both a **resource manager**, distributing physical resources, and a provider of **abstractions and APIs** through which programs request services. Some of this interface looks like a library, but privileged operations pass through system calls so the kernel can check permissions and protect machine state.

The subject can be organized around three big questions:

| Pillar | Problem to solve | Familiar abstractions |
| --- | --- | --- |
| **Virtualization** | Share CPUs, RAM, and devices among programs while providing a usable interface | process, virtual address space, file |
| **Concurrency** | Keep programs and the kernel correct when work interleaves or runs in parallel | thread, lock, condition variable, atomic operation |
| **Persistence** | Preserve data across crashes or power loss, and organize and retrieve it efficiently | file, directory, filesystem, storage device |

These areas are connected, but they are not interchangeable. A process can be scheduled to use a CPU, processes can access the same file, and the filesystem must coordinate concurrent requests while remaining recoverable after failures.

## Virtualization: one physical resource, many logical interfaces

### Turning a CPU into processes

On a single CPU core, the kernel runs one process for a while, saves its state, and switches to another. This rotation creates the impression that each process has its own CPU. The scheduler chooses what runs; interrupts and privilege mechanisms let the kernel regain control when needed. In OSTEP's example, four programs repeatedly print `A`, `B`, `C`, and `D`, producing interleaved output on one CPU. Interleaving shows that the processes are being served over time; it does not prove simultaneous execution or that the scheduler uses round robin.

### Turning RAM into separate address spaces

A process sees its own virtual addresses. The MMU and page tables map them to physical RAM; another process can use the same virtual address number but receive a different mapping. OSTEP illustrates this with two runs that both print `0x00200000`: each increments its own counter without changing the other's. The same virtual number does not mean the same physical byte; with ASLR disabled, the example also shows that isolation does not come from randomizing addresses. This private view lets the kernel manage shared RAM, and an address printed by a program is not automatically a physical address.

### Accessing disks and devices through APIs

Applications request services through system calls such as `open`, `read`, and `write`; the kernel and drivers communicate with devices. In OSTEP's example, `open` creates a file, `write` requests data be written, and `close` closes the file descriptor. The `write` call reports 13 bytes from the C string `"hello world\n"`—including its terminating NUL byte—without by itself proving that the bytes survive power loss. A filesystem also does not necessarily create a separate disk for every process: files are often shared by an editor, compiler, and running program. Permissions and concurrency semantics determine whether that sharing is safe.

Two common ways to share resources are **time sharing** and **space sharing**. CPU time is divided over time; memory and disk blocks are usually divided into regions or units of space. A resource can use both approaches depending on the mechanism: a network link may divide transmission time among flows, while its buffers are divided by capacity. The choice affects latency, utilization, and isolation.

## Concurrency: happening together does not mean being safe

Concurrency exists when multiple tasks can make progress in overlapping intervals; on a multicore machine, some tasks also run at the same instant. Even a seemingly simple operation such as `counter++` usually involves reading a value, adding one, and writing it back. If two threads start at zero, both can read zero, calculate one, and then each write one; that schedule loses an update. This is a conceptual trace for explaining a lost update, not the only result a data-racing C program is allowed to produce.

The book's example has two threads increment a shared `volatile int counter`. With `loops = 1,000`, its sample run prints `2000`; with `loops = 100,000`, two runs print `143012` and `137298`, while another run may sometimes produce the expected `200000`. These are observations from the book's environment, not outputs the program is guaranteed to produce. Under C11, two threads accessing the same non-atomic variable without a happens-before relation create a data race and undefined behavior; `volatile` does not make `counter++` atomic. Use the example to understand why synchronization is needed, not to predict every run. A real program needs an appropriate atomic operation or mutex.

This is not only an application problem. Interrupts, multiple CPUs, and kernel workers may all access a process table, page table, or filesystem metadata. Synchronization primitives protect invariants. “It worked once” or “it rarely fails” does not prove correctness under every possible interleaving.

## Persistence: `write` does not mean the data is durable

RAM is volatile: a crash or power loss can erase data that has not been saved. A filesystem manages files on storage devices, chooses block locations, updates metadata, and performs I/O. To improve performance, a system may batch or delay writes; to preserve consistency, it needs write-ordering rules and a recovery method such as journaling or copy-on-write.

It is therefore important to distinguish a write call returning from data reaching the level of durability the application requires. Buffers, caches, the filesystem, and the device may all sit between the application and persistent storage. The exact guarantee depends on the API, filesystem, device, and configuration.

## One file read shows how the pillars connect

Assume a Linux program calls `read(fd, buffer, 4096)` for a regular file on a local filesystem. The page holding the requested data is absent from the page cache, and the file is backed by a block device. This is a conceptual trace for a buffered-I/O cache miss; a cache hit, direct I/O, socket, terminal, or network filesystem can follow a different path.

| Step | State and event |
| --- | --- |
| 1. The process asks | A running thread in user mode calls `read`. The file descriptor refers to an already-open file, and the kernel continues from the current file position. |
| 2. The kernel locates data | The system call enters the kernel. The VFS and filesystem identify the file range and check the page cache. A file offset, the virtual address of `buffer`, a device block, and a RAM frame are different kinds of addresses. |
| 3. Cache miss | Because the data is not in RAM, the filesystem maps the allocated file range to blocks and submits a read request down the storage stack. Readahead may request nearby data too. |
| 4. The process waits | If the call must wait for this request, the thread becomes blocked. The scheduler can give the CPU to another thread while the device works. |
| 5. I/O completes | The device reports completion; kernel layers process the result, make the data available, and wake the waiting thread. The thread becomes runnable, but it is not guaranteed to run immediately. |
| 6. The call returns | When the scheduler selects the thread again, the kernel resumes `read`, puts the bytes read into the buffer, and returns that byte count to the application. The result may be less than 4096; 0 means end-of-file, while an error is reported separately. |

This one path connects three ideas: the OS provides file and system-call abstractions; concurrency lets the CPU do other work while a process waits for I/O; persistence explains where file data lives and why the storage stack can be slower than RAM. If the page is already in the page cache, the device request and wait may not happen. For VFS, block requests, and their exceptions, see the [Linux storage-stack note](../linux-block-storage-stack/); [`read(2)`](https://man7.org/linux/man-pages/man2/read.2.html) documents the return semantics.

## Mechanism, policy, and design goals

A **mechanism** is how the system implements a capability—for example, a timer interrupt gives the kernel an opportunity to reclaim the CPU. A **policy** is the decision about how to use that capability—for example, which process runs next. Separating them makes it possible to change decisions without redesigning all the underlying machinery.

Operating systems balance several goals:

- **Abstraction and usability:** provide understandable interfaces instead of requiring each application to control hardware directly.
- **Performance:** reduce time and memory overhead while retaining necessary functionality.
- **Protection and isolation:** prevent a faulty or malicious application from arbitrarily damaging another application or the kernel.
- **Reliability:** keep the system running and recover a reasonable state when software or hardware fails.
- **Energy efficiency, security, and mobility:** priorities vary among servers, desktops, embedded devices, and phones.

No single policy optimizes every goal at once. OS design means choosing trade-offs for a workload and environment, then measuring whether the mechanism adds overhead or new failure modes.

## A short history: each era gave the OS more responsibility

OSTEP's history is more than a list of operating systems. It shows how a change in the way people used computers gave the OS more work to do. The table summarizes the main stages in the book's account; it is an introductory path, not a complete history of every system.

| Stage in the account | How computers were used | What more the OS had to handle |
| --- | --- | --- |
| Libraries and batch processing | Mainframes often ran one program at a time. An operator chose the job order; because computers were too expensive for a person to spend most of the time waiting, the operator grouped jobs into batches. OS libraries spared programmers from writing low-level device I/O code themselves. | A common interface made hardware easier to use, but choosing jobs and protecting data were not yet full kernel responsibilities. |
| Protection and system calls | Multiple programs needed the machine. If an application could read any disk area or RAM, it could expose data or corrupt another program's state. | A system call creates a controlled entry point: a trap transfers the CPU to a registered handler and hardware raises privilege to kernel mode; the return lowers it to user mode. OSTEP cites Atlas as an early milestone for this transition. |
| Multiprogramming | Cheaper minicomputers brought several jobs into memory. When one job waited for slow I/O, the kernel could run another instead of leaving the CPU idle. | Overlap improves CPU utilization, but it requires memory isolation, interrupt handling, and synchronization of shared state. Better utilization therefore brings new correctness requirements. |
| Unix and composable software | Unix combined successful ideas into small tools that could be connected with a shell and pipes; for example, `grep foo file.txt | wc -l` filters lines and then counts them. C, readable source, and shared copies helped a community extend the system. | An OS can provide application abstractions and an environment in which users combine programs into new workflows. |
| Personal computers and modern systems | Cheaper computers moved from shared machine rooms to individual desks. OSTEP uses DOS and Mac OS 9 as historical examples of weak memory protection or cooperative scheduling; a program stuck in an infinite loop could leave the whole machine unresponsive. | Later operating systems brought protection and preemption back to personal computers and then mobile devices. Product names in the book describe its publication era, not a classification of current versions. |

Remember the causal chain: **shared machines → controlled privileged entry → multiple jobs to hide I/O wait → protection and synchronization → those abstractions reach personal computers**. Each step adds capability, along with mechanisms and failure cases the OS must manage.

OSTEP explains Unix's influence through more than its kernel. Unix drew ideas from Multics, TENEX, and the Berkeley Time-Sharing System, then aimed for a simpler implementation. Shells and pipes let users combine small programs into workflows; C and readable source made it easier for programmers to understand and modify the system. The book points to BSD as one example of a community extending virtual memory, filesystems, and networking. Sharing source encouraged contributions, while ownership disputes slowed Unix's wider spread; companies also developed variants such as SunOS, AIX, HP-UX, and IRIX. Unix's influence is therefore connected to software organization, its development community, and how its source was distributed.

The book also says Linux was written by Linus Torvalds using Unix ideas but not Unix source code. In the book's account, free distribution and modifiability made Linux attractive to Internet-era companies; Android brought Linux to phones. It connects NeXTStep, a Unix-based environment, with Mac OS X's history, and describes Windows NT as a major step forward for Microsoft's OS features. These are examples from the 2014 edition, not a complete account of current product architecture or market share.

On Linux, picture the shell and utilities as processes in user space, with the kernel between them and the hardware. Requests cross a system-call boundary; the kernel manages processes and memory, then coordinates a driver when a device is needed. This is a conceptual map, not a fixed pipeline: many services also run in user space, and a page-cache hit can return file data from RAM without reaching a device. The opening chapter of *How Linux Works* draws this boundary; the file-read trace below follows one specific path through the layers.

## Summary

- An operating system manages resources and provides abstractions to applications.
- Its three pillars are virtualization, concurrency, and persistence.
- Processes and virtual address spaces provide interfaces for sharing CPU and RAM with isolation; a filesystem organizes persistent data without necessarily giving every app its own disk.
- Concurrency exposes races in applications and kernels; persistence requires write ordering and recovery.
- Mechanisms describe how a capability works; policies choose what to do.
- Performance, usability, protection, reliability, energy use, and security require trade-offs.

## Check your understanding

**Does every process really have its own CPU and physical RAM?** Usually not. The OS and hardware create abstractions for sharing physical resources.

**Is an increment atomic because it fits on one line?** No. The compiler or CPU may perform several steps; competing accesses need synchronization.

**Does `write()` returning guarantee that data survives a power loss?** Not necessarily. Durability depends on API semantics and the storage layers below it.

**Is there one correct OS policy for every machine?** No. Goals and workloads differ, so trade-offs differ too.

**Do two processes printing `0x00200000` have to be writing the same RAM cell?** No conclusion follows from that number alone. The MMU translates virtual addresses through the page table of the running process; the mappings can point to different frames.

**Why does a trace where two threads read zero and then write one not prove that a C program will always print one?** It illustrates one instruction-level schedule. Unsynchronized non-atomic shared accesses form a data race with undefined behavior under C11; `volatile` does not fix it.

**Multiprogramming can keep the CPU busy while one job waits for I/O. Why does it also make memory protection and interrupt handling necessary?** The kernel can run another job while the device works, so both jobs are now present in memory and can be interrupted at arbitrary points. Without memory isolation and protection of invariants around interrupts, one job or handler could corrupt state another job is using.

## Read next

**If the page cache already has the data, which steps may be skipped?** The device request and I/O wait may be unnecessary; the thread still enters the kernel to return the data.


Continue with [processes](/en/notes/operating-system/process-model/), [address spaces](/en/notes/operating-system/memory-address-space/), [concurrency](/en/notes/operating-system/concurrency-fundamentals/), and [filesystems](/en/notes/operating-system/filesystem-implementation/).

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 2, “Introduction to Operating Systems” (chapter pages 1–16; supplied PDF pp. 24–39): CPU, `mem.c`, shared-counter, `open`/`write`/`close`, design-goal, and history examples. Figures 2.1–2.6 were rendered and visually inspected on PDF pp. 26–32; code and sample output were read from the source, not rerun.
- Brian Ward, *How Linux Works*, 3rd ed., Chapter 1, “The Big Picture” (printed pp. 1–10; supplied PDF pp. 27–36): the user-space/kernel/hardware map, privilege boundary, and system calls. The layered drawing is an introductory model; specific services can run in user space, and an operation need not traverse every subsystem.
- [Linux VFS and page-cache documentation](https://docs.kernel.org/filesystems/vfs.html) and [page-cache documentation](https://docs.kernel.org/mm/page_cache.html): file mappings, cache lookup, and asynchronous read completion; the detailed block-layer path is linked in the storage-stack note.
- [Linux `read(2)` manual](https://man7.org/linux/man-pages/man2/read.2.html): returned byte count, short reads, EOF, and errors.
- [WG14 N1570, C11 committee draft, §5.1.2.4](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf): defines data races and specifies undefined behavior for conflicting non-atomic accesses without a happens-before relation.

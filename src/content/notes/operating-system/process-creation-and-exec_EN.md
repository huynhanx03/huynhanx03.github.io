---
title: "Process creation: fork, exec, and wait"
category: "Operating System"
tags: ["process", "fork", "exec", "unix"]
description: "Understand three operations for creating, replacing, and collecting process results in the Unix model."
updated: 2026-10-29
translationKey: "operating-system/process-creation-and-exec"
---

On Unix-like systems, process creation is commonly taught through three operations: `fork` creates a child process from the parent's state; `exec` replaces the current program image with another program; `wait` lets the parent collect the child's termination status. These are Unix-family APIs, not rules for every operating system.

## `fork`: create a new execution branch

After `fork`, parent and child continue running after the call. They receive different return values to distinguish their roles: the parent receives the child's PID, and the child receives 0; errors are reported separately. The processes have logically separate address spaces even though their initial contents may be physically shared through copy-on-write.

File descriptors are inherited according to OS rules and commonly refer to the same open file description, so offsets or file state may be shared. This can surprise programs that assume the child receives a fully independent copy of every resource.

```c
pid_t pid = fork();
if (pid < 0) {
    /* handle error */
} else if (pid == 0) {
    /* child */
} else {
    /* parent: pid is the child's PID */
}
```

This is illustrative C code; a real program needs the right headers and error handling. After `fork`, do not assume a fixed execution order between parent and child without synchronization.

### Follow the two branches after `fork`

Suppose the parent has PID 4200 and `fork` creates child PID 4201. Both processes continue at the same point, but the return value tells each one which branch it is on:

| Process | `fork` return value | Possible next action |
| --- | ---: | --- |
| Parent 4200 | 4201 | Print `P`, then continue the parent's work |
| Child 4201 | 0 | Print `C`, then continue the child's work |

Without synchronization, either order—`P` then `C`, or `C` then `P`—may occur. If the parent calls `wait` before printing its next line, that line must wait for the child to exit. `wait` creates this ordering constraint; it does not choose which process gets the CPU first after `fork`.

If the process has several threads, the child keeps only the thread that called `fork`; mutex state held by another thread can be copied in a locked state that the child cannot clear. POSIX therefore restricts the child to async-signal-safe functions before it calls `exec`. Keep the interval between `fork` and `exec` very short; see [`fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html).

## `exec`: replace the program image

The `exec` family loads a new executable into the current process. The PID usually stays the same; code, data, and address space are replaced by the new image. On success, `exec` does not return to the old code. On failure, it returns an error for the existing program to handle.

### From an executable file to its first instruction

To create the new image, the OS reads the executable format and builds an address space. Code and initialized data may be loaded eagerly before execution, or mapped so that pages are loaded when the program first touches them. Lazy loading avoids reading unused parts up front, but the first access to a page may pay extra I/O latency. A process being runnable therefore does not mean its entire executable is already in RAM.

The OS also prepares the initial stack and passes `argc`/`argv` so the program can inspect its command-line arguments. The stack holds startup information; the heap used for dynamic allocation can grow when the allocator needs more memory. In the Unix model, a command usually receives `stdin`, `stdout`, and `stderr` through file descriptors 0, 1, and 2. They are commonly inherited from the shell, but may already be closed or replaced before the program starts.

The book simplifies the path by saying that the OS transfers control to `main()`. For hosted C on Unix-like systems, runtime startup usually prepares the environment and then calls `main`; the exact executable entry point depends on the ABI and runtime. Distinguish the executable's entry point from the `main` function C programmers see.

A common pattern is for a child to `fork` and then `exec` another command. A shell can set up pipes and redirect file descriptors, then let the child execute the target program. This separates process creation from executable selection.

### How does a shell redirect output before `exec`?

For `wc file.txt > result.txt`, the shell must open the destination and make the child's descriptor 1 refer to it before calling `exec`. In the textbook example, the child closes descriptor 1 and then opens the file; Unix assigns the lowest-numbered descriptor that is still free, so the successful open can receive number 1. `wc` does not need to know that the shell redirected it: writes to stdout now go to the file.

A common implementation uses `dup2` to connect the newly opened descriptor to descriptor 1, then closes the temporary descriptor. Either way, check that opening and connecting the file succeeded before `exec`. A descriptor survives `exec` unless it is marked close-on-exec, so the new program can keep using the stdin/stdout/stderr setup prepared for it.

A pipe uses the same idea to connect two processes: the write end becomes stdout for the first process, and the read end becomes stdin for the next. The kernel holds bytes in a pipe queue. Each process must close pipe ends it does not use; if any reference to a write end remains open, a reader may not see EOF even after the main writer exits. Because `fork` copies descriptors that refer to the same open file description, two processes can also share the offset of a file opened before the fork.

## `wait`: collect the child's result

When a child exits, the kernel retains minimal information so the parent can learn its termination status. `wait` commonly collects any one direct child; `waitpid` can select a particular child. The call returns the PID of the child whose state was reported, while the exit status is provided through a status value that the program must decode. If no matching state is ready, the call may block; signals or `waitpid` options can also change the result from the simple case of waiting for an exited child. A process that has exited but not yet been collected is commonly called a zombie—it is no longer running and no longer holds the full address space of a live process.

The parent need not wait immediately. It can do other work and collect the child later. If the parent exits first, reparenting behavior depends on the OS and process-management mechanisms.

## Why are these APIs useful?

Separating `fork`, resource setup, `exec`, and `wait` lets a shell compose programs, pipelines, and redirection. Each child can receive file descriptors prepared before the new image starts. The OS still checks executable permissions, environment, and resource limits.

### Exercise: connect the APIs into a pipeline

Write a small program that creates a child with `fork`, calls an `exec` variant in the child, and collects its status with `waitpid` in the parent. Compare passing arguments as an array with passing them individually; verify that after successful `exec`, the child does not continue through the old code. Then open a file before `fork` and observe the inherited descriptors and shared open-file state; add synchronization to distinguish guaranteed order from incidental order. Finally create two children, connect a pipe to stdout/stdin, and close unused pipe ends in each process, or EOF may never arrive. These are experiments to understand Unix semantics; error behavior, buffering, and available APIs depend on the OS and runtime.

On another system, process creation may use a single-step API or a different mechanism. Language runtimes may provide their own abstraction. For portable code, use APIs supported by the runtime rather than assuming Unix semantics.

## OSTEP coding homework: understand the process API through eight questions

The eight questions below are the Chapter 5 *Coding Homework* from OSTEP (PDF pages 67–68). For each one, first predict what the program should do, then connect the result to the underlying rule. The answers describe the Unix/POSIX model and call out behavior specific to Linux, BSD, or the C library where needed.

### 1. The variable `x` after `fork`

Suppose the program sets `x = 100` and then calls `fork()`. The child reads `100`, because its initial memory state matches the parent's at the time of creation. But `x` is no longer one shared variable: if the child changes it to `200` and the parent changes it to `300`, the child sees `200` and the parent sees `300`.

The kernel commonly delays copying memory pages through copy-on-write. At first both processes may read the same physical page; when one writes, the kernel gives it a private copy so that the change cannot leak into the other process. This is an implementation optimization. The program-visible rule is that the processes have separate address spaces. To share changes, use shared memory or another IPC mechanism.

### 2. Both processes write to a file opened before `fork`

Both the parent and child can use the descriptor number returned by `open()`. After `fork`, each process has its own descriptor-table entry, but both entries refer to the same kernel *open file description*. They therefore share the file offset and file-status flags such as append state. The descriptor number itself and descriptor flags belong to each process.

If both processes write concurrently, the order of their writes depends on scheduling. Do not assume that each `printf()` call or logical record is written as one indivisible unit: the library may buffer or split output, and one program operation may use several `write()` calls. If ordering or record boundaries matter, synchronize the processes or define a clear write protocol. `O_APPEND` can help choose the end-of-file position on systems that support it, but it is not a synchronization protocol for a multi-step record.

### 3. Make the child print `hello` before the parent without `wait`

Calling `fork()` and then letting the child run `printf("hello")` while the parent runs `printf("goodbye")` does not ensure an order: the scheduler may run the parent first. `sleep()` does not prove an ordering either.

A pipe can act as a synchronization signal. The child writes `hello` to stdout, flushes the data with `fflush(stdout)` if it used `printf`, and then writes one byte to the pipe. The parent blocks on the read end until that byte arrives, and only then writes `goodbye`. The parent does not use `wait`; the pipe only signals that the child's print step has completed. The child may still be alive afterward. For a demonstration, using `write()` for both the line and the signal also avoids confusion from stdio buffering.

### 4. Why are there so many `exec` variants?

The letters describe how arguments are passed, how the executable is found, and how its environment is chosen:

| Variant | Program arguments | Program lookup | New environment |
| --- | --- | --- | --- |
| `execl` | List each argument | Use the supplied path | Inherit `environ` |
| `execle` | List each argument | Use the supplied path | Pass `envp` explicitly |
| `execlp` | List each argument | Search `PATH` if the name has no `/` | Inherit `environ` |
| `execv` | Pass an `argv` array | Use the supplied path | Inherit `environ` |
| `execvp` | Pass an `argv` array | Search `PATH` if the name has no `/` | Inherit `environ` |
| `execvP` | Pass an `argv` array | BSD: accept a separate `search_path` string | Inherit `environ` |

A mnemonic: `l` means a list of arguments, `v` means an `argv` vector, `p` means path search, and `e` means an explicitly supplied environment. For example, `execv("/bin/ls", argv)` uses a specific path, while `execvp("ls", argv)` searches `PATH`. The capital `P` in `execvP` is a BSD interface that accepts `search_path`; it is not another spelling of `execvpe`. Lowercase `execvpe` is a different GNU/Linux variant that takes `envp` and searches `PATH`.

These interfaces support different calling needs in shells and programs. They all replace the current process image; on success they do not return to the old code and do not create a new PID. If one returns, an error needs handling.

### 5. What does `wait()` return? What if the child calls it?

In the parent, `wait(&status)` waits for one direct child to terminate. On success it returns the PID of the child it collected; on error it returns `-1`. Termination information is written to `status`, which should be decoded with macros such as `WIFEXITED(status)` and `WEXITSTATUS(status)` rather than treated as a plain exit-code integer.

`wait()` waits only for children of the calling process. If the child has not created any children of its own, calling `wait()` in that child fails with `ECHILD`; it does not wait for its parent. If the child has children, it can use `wait()` to collect them.

### 6. When is `waitpid()` useful?

`waitpid(pid, &status, 0)` lets the parent wait for the particular child whose PID it already knows. This is useful when one process manages several children and needs to match a result to the right job. With `WNOHANG`, the call returns immediately if the child has no state to collect yet; the program can do other work and check again later. Handle the three outcomes separately: the child's PID, `0` when a nonblocking check finds no ready child, and `-1` on error.

### 7. Close stdout, then call `printf()`

`close(STDOUT_FILENO)` closes descriptor 1 in the child. The C library's `stdout` stream object still exists, but it still needs that descriptor when it sends output to the operating system. Thus `printf()` may first place text in a user-space buffer; when the buffer is flushed, the write fails because the descriptor is closed. If it is flushed immediately, the program can observe an error (commonly `EBADF` on Linux).

Because of buffering, one cannot conclude that `printf()` will definitely print or definitely produce no bytes: what becomes visible also depends on when the stream is flushed, how stdout is configured, and whether another open operation reuses descriptor number 1. For a clear experiment, check return values and call `fflush(stdout)` after `printf()`; the fact that the process continues is not evidence that data reached the terminal.

### 8. Connect one child's stdout to another child's stdin

`pipe()` creates two descriptors: the read end `p[0]` and write end `p[1]`. Connect the producer's stdout to the write end with `dup2(p[1], STDOUT_FILENO)`, connect the consumer's stdin to the read end with `dup2(p[0], STDIN_FILENO)`, then have each child `exec` its program.

```text
producer: stdout → p[1] → [kernel byte queue] → p[0] → stdin :consumer
```

After `dup2`, each child must close the original pipe descriptors it no longer needs; the parent should close both ends after creating the children. If any process still holds a write end open, the consumer may wait indefinitely because the kernel cannot report EOF yet. A pipe is a byte stream; it does not preserve boundaries between writes, so the consumer must interpret the data format itself. The parent commonly uses `waitpid()` to collect both producer and consumer when they finish.

Together, these rules explain the whole pipeline: `fork` creates two branches with separate memory; inherited descriptors may still refer to the same open state; `dup2` replaces standard descriptors; `exec` replaces the program while preserving descriptors not marked close-on-exec; and `wait`/`waitpid` collect child status. A pipeline is these small rules composed into one operation.

## Summary

- `fork` creates a child; parent and child continue independently after the call.
- Copy-on-write can avoid immediately copying all memory contents.
- `exec` replaces the running program image; on success, it does not return.
- `wait` collects the status of an exited child.
- Inherited file descriptors and resources have semantics worth checking.
- `waitpid` selects a particular child; pipes connect process output and input through file descriptors.

## Check your understanding

**Does `exec` create a new PID?** Usually not; it replaces the image in the current process.

**Do parent and child run in a fixed order after `fork`?** Not without synchronization.

**Is a zombie still running in the background?** No. It has exited; the kernel retains status until collected.

## Read next

When multiple processes are ready, the scheduler decides who uses the CPU. The next note builds scheduling goals.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 4, “Process Creation: A Little More Detail” (chapter pp. 4–5; supplied PDF pp. 49–50), discusses code/data, eager/lazy loading, stack, `argc`/`argv`, heap, and standard file descriptors; Chapter 5, §§5.1–5.6 (chapter pp. 1–9; supplied PDF pp. 58–66), covers `fork`/`wait`/`exec`, scheduling nondeterminism, redirection, pipes, and process observation/control APIs. All eight Chapter 5 *Coding Homework* questions on supplied PDF pp. 67–68 have been read and answered with explanations in the section above; the homework programs were not run.
- [Linux `fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html) and [Linux `open(2)`](https://man7.org/linux/man-pages/man2/open.2.html) clarify copy-on-write and the open file description, offset, and file status shared after `fork`.
- [Linux `exec(3)`](https://man7.org/linux/man-pages/man3/exec.3.html) documents `l`/`v`/`p`/`e`, environment selection, and PATH search; [BSD `execvp(3)`](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/execvp.3.html) documents `execvP` with a separate search path.
- [Linux `wait(2)`](https://man7.org/linux/man-pages/man2/waitpid.2.html), [`dup(2)`](https://man7.org/linux/man-pages/man2/dup.2.html), [`pipe(7)`](https://man7.org/linux/man-pages/man7/pipe.7.html), and [`fflush(3)`](https://man7.org/linux/man-pages/man3/fflush.3.html) ground child-status collection, descriptor mapping, pipe EOF, and stdio-buffer flushing.
- [GNU C Library, Program Arguments](https://sourceware.org/glibc/manual/latest/html_node/Program-Arguments.html), describes how a C program receives `argc` and `argv` at startup.
- [POSIX `open()`](https://pubs.opengroup.org/onlinepubs/9799919799/functions/open.html), [POSIX shell redirection](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html), [POSIX `pipe()`](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pipe.html), and [Linux `wait(2)`](https://www.man7.org/linux/man-pages/man2/wait.2.html) specify descriptor, pipe, and child-status behavior.

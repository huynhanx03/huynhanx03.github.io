---
title: "Processes and Job Control in the Shell"
category: "Operating System"
tags: ["linux", "process", "job control", "signals", "bash"]
description: "Trace how a shell groups processes into jobs, controls foreground and background work, handles signals, and collects exit status."
updated: 2026-10-30
translationKey: "operating-system/linux-jobs-and-process-control"
---

A command typed into a terminal may create one process or a whole pipeline. The shell does not manage them as unrelated windows: with job control, it groups the processes of a pipeline into a **job** so it can move the group between foreground and background, stop it, and resume it.

To understand why Ctrl-C can stop an entire pipeline, why a background command may stop when it reads from the keyboard, or why closing a terminal does not guarantee that a program will keep running, distinguish four ideas: process, process group, job, and session.

## Process, process group, job, and session

- A **process** is a running program instance with its own PID.
- A **process group** is a set of processes that share a PGID. The terminal sends control signals such as Ctrl-C to the foreground process group.
- A **job** is the shell’s interactive concept for a pipeline or asynchronous command that it manages. In an interactive Bash session, a job usually corresponds to a process group, but the terms belong to different layers: a job belongs to the shell; a process group is an operating-system mechanism.
- A **session** groups process groups and can be attached to a controlling terminal. An interactive shell is commonly the center of such a session.

For example, `producer | sorter | viewer` can create three processes in one process group and appear as one Bash job. When the pipeline is in the foreground, the terminal gives its process group access to terminal input. When the pipeline stops or exits, foreground control returns to the shell.

## Move a job between foreground and background

Appending `&` asks the shell to start a command asynchronously. The shell usually prints another prompt; that does not mean the command has completed. Under shell rules, `$!` holds the PID associated with the most recent asynchronous command, while `jobs` lists jobs known to the current shell.

In interactive Bash, `Ctrl-Z` usually makes the terminal send `SIGTSTP` to the foreground process group. The shell records the job as stopped and returns the prompt. `bg %1` resumes job 1 in the background; `fg %1` resumes it and gives that job terminal control. `jobs -l` shows PIDs and states; `%+` commonly denotes the current job and `%-` the previous one.

A background process cannot freely read from the terminal. If it tries to read while it is not in the foreground, the kernel normally sends `SIGTTIN` to its process group and stops it. Background writes are generally allowed unless the terminal has `TOSTOP` enabled; then a write can cause `SIGTTOU`. These are terminal job-control rules, not general restrictions on files.

## Wait for results and preserve status

A background job may still be running, may be stopped, or may have finished. The shell can report completion when it next regains control; `wait %1` waits for a specific job and returns its status. In Bash, `wait "$!"` is commonly used to collect the result of the job just started. Save a status before running another command if a script needs it later, because the next command changes `$?`.

For a pipeline, `$?` normally reflects the last command by default. Bash provides `set -o pipefail` so a pipeline returns nonzero if a component fails. When a script depends on several statuses, use the rules of the shell it actually runs under.

## Signals: request a shutdown or force one

`kill PID` normally sends `SIGTERM`; it does not immediately erase a process. `SIGTERM` requests termination so a program can close files, flush data, and release resources. If the program does not respond after a reasonable interval, `SIGKILL` forces the kernel to terminate it. A process cannot catch, block, or ignore `SIGKILL`; `SIGSTOP` is also uncatchable and unblockable.

Check the PID, command line, user, and process group before sending a signal. A PID can be reused after its original process exits. `kill -0 PID` only checks whether a process appears to exist and whether the caller may signal it; it does not prove that the PID still belongs to the intended program.

If a multi-process job must stop, signaling the correct process group may be more appropriate than signaling only its first process. Group-signal syntax depends on how a negative PID and `kill` options are written; verify the PGID before using it. Do not start with `kill -9`, because it bypasses application cleanup.

## Does a background job survive terminal closure?

There is no general guarantee. When a terminal or session closes, the shell, terminal multiplexer, and login configuration may send `SIGHUP` or terminate jobs in other ways. `nohup` helps a command ignore `SIGHUP`; `disown` changes whether the shell tracks a job; `tmux` keeps a terminal session separate from the current window. These solve different parts of the problem and do not replace a service manager.

If a program must restart automatically, run without a logged-in user, write logs, and expose a clear state, configure it as a systemd service instead of relying on a terminal job. Background describes how the shell returns its prompt; it is not a durable operations mechanism.

## Children, zombies, and reaping

When a child process exits, the kernel retains some state so its parent can read the exit status with `wait` or `waitpid`. The interval after a child exits but before its parent collects that state is called a **zombie**. A zombie is no longer running and normally consumes no CPU; sending it `SIGKILL` cannot help. The parent must collect it, or the system’s reparenting mechanism must take responsibility for reaping it.

## A workflow for a stuck job

1. Run `jobs -l` in the correct shell to identify the job, its processes, and their states.
2. Use `ps -o pid,ppid,pgid,sid,stat,tty,cmd -p PID` to inspect parent, process group, session, and state.
3. If the job is stopped, look for the cause: `Ctrl-Z`, a terminal read from the background, or another signal.
4. Bring it to the foreground with `fg %N` when interaction is needed; to shut it down cleanly, send `TERM` to the correct process or group and wait.
5. If the command has left the job table, identify its service, session, or process owner before signaling it.

## Check your understanding

**Is a job the same as one process?** Not necessarily; a job can contain a whole pipeline.

**Does `command &` detach a program from the terminal and guarantee survival after logout?** No. It asks the shell to run it asynchronously.

**Why can a background command stop when it reads the keyboard?** The terminal protects input by sending `SIGTTIN` to a process group that is not in the foreground.

**Should you send `SIGKILL` to remove a zombie?** No. The zombie has exited; its parent must collect its status.

**Reasoning exercise:** Run `cat &`, then use `jobs -l` and find that the job is stopped. Why has it not read terminal input? What changes if you then run `fg`?

**Answer:** `cat` is in the background, so its process group has not been given terminal-read permission. The kernel sends `SIGTTIN` and stops the job. `fg` moves the job to the foreground and resumes it, allowing `cat` to read input. Running only `bg` does not fix the cause: the job remains in the background and is stopped again when it reads the terminal.

## Further reading

- [Shell streams, pipes, and redirection](../shell-streams-and-pipelines/) explains how stdin, stdout, and stderr are connected.
- [Quoting, status, and safe pipelines](../shell-quoting-exit-status-pipelines/) distinguishes command status from pipeline status.
- [Process, thread, and signal lifecycles](../process-thread-signal-lifecycle/) explores processes and signals at the operating-system level.

## References

- [Bash Reference Manual: Job Control Basics](https://www.gnu.org/s/bash/manual/html_node/Job-Control-Basics.html) and [Job Control Builtins](https://www.gnu.org/s/bash/manual/html_node/Job-Control-Builtins.html).
- [GNU Bash manual: signals and job control](https://www.gnu.org/software/bash/manual/bash.html).
- [setpgid(2)](https://www.man7.org/linux/man-pages/man2/setpgid.2.html), Linux process groups and sessions.
- [wait(2)](https://man7.org/linux/man-pages/man2/wait.2.html) and [kill(2)](https://man7.org/linux/man-pages/man2/kill.2.html), child collection and signal delivery.

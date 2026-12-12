---
title: "Event Loops and Asynchronous I/O"
category: "Operating System"
tags: ["concurrency", "event loop", "asynchronous io"]
description: "Trace a request through readiness, completion, handlers, and workers to understand how event-driven servers operate."
sources:
  - title: "Linux man-pages: epoll(7)"
    url: "https://man7.org/linux/man-pages/man7/epoll.7.html"
  - title: "Linux man-pages: io_uring(7)"
    url: "https://man7.org/linux/man-pages/man7/io_uring.7.html"
  - title: "Linux man-pages: select(2) and poll(2)"
    url: "https://man7.org/linux/man-pages/man2/select.2.html"
  - title: "Linux man-pages: POSIX AIO"
    url: "https://man7.org/linux/man-pages/man7/aio.7.html"
  - title: "Linux man-pages: signal safety"
    url: "https://man7.org/linux/man-pages/man7/signal-safety.7.html"
  - title: "Linux man-pages: signalfd(2)"
    url: "https://man7.org/linux/man-pages/man2/signalfd.2.html"
  - title: "Linux man-pages: signal(7)"
    url: "https://man7.org/linux/man-pages/man7/signal.7.html"
  - title: "Linux man-pages: sigevent(3type)"
    url: "https://man7.org/linux/man-pages/man3/sigevent.3type.html"
  - title: "OSTEP, chapter 33: Event-based Concurrency"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/threads-events.pdf"
updated: 2026-10-29
translationKey: "operating-system/event-based-concurrency"
---

A server can create one thread per connection, or let an event loop monitor many connections and run a handler when work is ready. An event loop can serve some I/O workloads with fewer threads. In return, each handler must yield control quickly, and the program must manage request state across multiple I/O operations.

## How does one request move through the event loop?

A typical loop has four steps:

1. Register sockets, timers, and operations to wait for.
2. Sleep until one or more readiness or completion events arrive.
3. Select an event, look up its request state, and call a handler.
4. Let the handler do part of the work, save remaining state, and register the next wait.

For example, a client sends a request that requires reading a file and returning its data over a socket:

```text
socket readable
    → read the request until no current data remains
    → submit a file read
    → wait for file I/O completion
    → receive completion and look up request_id
    → write the response, continuing if the write is partial
```

A handler does not need to finish the whole request in one turn. It can process a bounded amount of data, then let another connection run. This prevents one continuously active client from monopolizing the loop.

## Readiness and completion are different signals

**Readiness** says that an I/O operation can be attempted without waiting for that descriptor to become ready. It does not promise that the next `read` or `write` will transfer the entire buffer: it may return fewer bytes, `EAGAIN`, EOF, or an error. The application still performs I/O and updates its buffers and state.

On Linux, `epoll` tracks registered descriptors and returns those currently ready. **Level-triggered** mode continues reporting a condition while it remains true; **edge-triggered** mode reports a state transition. With edge-triggered mode, sockets are commonly nonblocking and read or written repeatedly until `EAGAIN`; stopping early can leave data queued without the notification behavior the program expects. In either mode, a TCP response may be written in parts, so the application needs an outbound buffer and offset.

**Completion** reports that an operation finished and includes its result. Linux `io_uring` uses a submission queue for requests and a completion queue for results. The application attaches a `request_id` so it can match each completion to its request; it must not assume independent operations complete in submission order. A buffer the kernel is reading or writing must stay alive until completion. `io_uring` does not make every operation zero-copy or guarantee that every opcode avoids a worker or kernel path; check the operation's semantics and measure the actual workload.

| Model | What does the event tell you? | What does the program do next? |
| --- | --- | --- |
| Readiness, such as `epoll` | I/O can be attempted on a descriptor | Perform nonblocking I/O, handle partial results or `EAGAIN`, and update state |
| Completion, such as `io_uring` | An I/O request has a result | Read status/byte count, match it to the request, and advance its state |

### `select` and `poll`: wait for descriptor readiness

In the classic readiness model, `select` takes descriptor sets to watch for reading, writing, or errors, then returns sets marked ready. Its `nfds` argument is one more than the highest descriptor. The call modifies the sets in place, so a loop must rebuild them before its next call. `poll` represents the list as an array of `pollfd` records: the program fills `fd` and `events`, and the kernel reports actual events in `revents`.

The basic flow is like Figure 33.1:

```text
loop:
    readfds = copy(watched_read_sockets)  // select modifies this set
    nready = select(max_fd + 1, &readfds, NULL, NULL, &timeout)
    for fd in watched_read_sockets:
        if FD_ISSET(fd, &readfds):
            handle_readable(fd)
```

Figure 33.1 is a teaching skeleton: each iteration rebuilds the `fd_set`, adds the descriptors to watch, calls `select` with a read set, and scans the descriptors marked ready. The example passes a `NULL` timeout, so it may sleep indefinitely; it also checks only for readability and does not show error handling for the `select` return value. A real server should track the sockets it actually uses, set a timeout when the task requires a deadline, and register a write set when data is waiting to be sent.

Both APIs say “try the corresponding operation without waiting for this descriptor”; they do not say the whole message has arrived or the whole buffer will be written. If the state changes before the handler runs, nonblocking I/O may still return `EAGAIN`; the application must retain its buffer and wait for readiness again. On Linux, a descriptor number passed to `select` must be less than `FD_SETSIZE` (1024); `poll` and `epoll` avoid this `fd_set` limit. `epoll` retains descriptor registrations across loop iterations, while `select` and `poll` receive the set to examine on each call.

### POSIX AIO: attach a request to a control block

POSIX AIO uses an `aiocb` for each outstanding operation. The control block holds the file descriptor, offset, buffer, byte count, and completion-notification method. The program fills it in and calls `aio_read`; the call returns when the request is queued, not when the data has necessarily been read. `aio_error` reports whether the request is still `EINPROGRESS`, has completed, or failed; after completion, `aio_return` retrieves the result. A program can wait for a group with `aio_suspend` or choose notification such as a signal or thread instead of polling continuously.

While I/O is in progress, do not modify the `aiocb` or free the memory it references; the buffer and request state must remain alive until the API reports completion or cancellation. POSIX AIO and `io_uring` both represent completion, but they are different APIs with different structures and contracts. POSIX AIO implementations also vary by operating system, so check the target documentation rather than inferring performance from the word “asynchronous.”

On Linux, the current man-pages describe POSIX AIO as a glibc user-space implementation that uses threads to perform I/O and can be expensive and scale poorly with many requests. This is a Linux implementation detail, not the POSIX definition for every operating system; it underscores that an API returning early does not prove the I/O uses no threads or fewer resources.

A signal reporting AIO completion is a notification, not a replacement for the operation's result. A `sigevent` can include an identifying value for the handler to find a request; the program must still obtain the status and byte count/error with `aio_error`/`aio_return`. The handler runs on the thread that receives the signal and can interrupt that thread while it updates state; if that is the event-loop thread, the handler can land between state transitions. Do not make the handler process the whole request; use only async-signal-safe operations, such as writing one byte to a self-pipe, and let the loop handle completion in its normal context. OSTEP's `printf` handler demonstrates control flow; it is not a production pattern because stdio is not async-signal-safe.

On Linux, `signalfd` can turn a blocked signal into a readable descriptor that can be added to `select`, `poll`, or `epoll`; this is a Linux-specific API. Signals are not always a one-to-one queue of I/O completions: if the same standard signal is generated more than once while blocked, Linux retains only one pending instance. Treat the signal as a prompt to inspect outstanding requests, not as a completion count; read each request's state from its `aiocb`.

## Blocking stops the whole loop

If a handler calls an operation that waits on disk, a network service, or a mutex, the loop thread cannot run other handlers while it waits. An API named “async” is not enough to conclude the entire path is nonblocking; a library may call blocking code, touch a page that is not resident in RAM, or wait for a lock.

Choose the structure based on the work:

- Socket readiness: event loop with nonblocking I/O.
- I/O with a suitable completion API: submit a request and retain state/buffers until completion.
- An API that must block: move it to a bounded worker pool.
- Long CPU work: split it into steps or run it in a worker so the loop can keep receiving events.

A worker pool needs limits on both worker count and queue length. When the queue is full, the server must delay further reads, reject or back off, or apply quotas. Otherwise, accepting every request into memory turns the queue into an unbounded waiting line.

## A state machine replaces the waiting call stack

A blocked thread keeps the next part of its function on its stack. For example, a thread reads a file through `fd=8` and sends the data over socket `sd=12`; when `read` returns, the stack still holds `sd`, the buffer, and the next `write` instruction. In the manual-continuation event-loop model used here, the program does not keep a separate waiting stack for every request; it saves the continuation—the information needed to resume work after an event—in a state object. A coroutine or fiber can preserve a stack differently, but it still has to manage state and data lifetimes.

Suppose the same file descriptor serves two requests that read different regions and return data to two clients:

| `request_id` | File descriptor / offset | Reply socket |
| --- | --- | --- |
| 71 | `fd=8`, offset `0` | `sd=12` |
| 72 | `fd=8`, offset `4096` | `sd=15` |

Each record also keeps its own `aiocb`, buffer, bytes read, phase, and write offset. If request 72's completion arrives before request 71's, the loop uses `request_id` to find the right socket, `sd=15`; looking only at `fd=8` cannot distinguish these continuations. When the read finishes, the program obtains the actual byte count from the AIO result, changes state to send the response, and preserves the write offset if the socket accepts only part of it. This extends the book's example: its `fd→sd` hash table introduces continuations, while request-level state can represent multiple outstanding operations on one file descriptor.

One possible record is:

```text
Request {
  id,
  aio_request,
  file_fd,
  socket_fd,
  file_offset,
  requested_bytes,
  phase: READING_FILE | WRITING_RESPONSE | DONE,
  buffer,
  bytes_read,
  write_offset,
  cancellation_state
}
```

When completion arrives, `id` finds the right object, `phase` identifies the next step, and `write_offset` records how many bytes were sent. Free the object and buffer only after every operation that references them has completed or been canceled according to the API contract. Timeout and cancellation also need explicit state transitions so a late completion does not access a freed object.

## One loop does not mean the whole program has one thread

A single loop serializes only the handlers running on that loop. Worker pools, multiple loops, reentrant callbacks, and shared caches can still race and need clear ownership or synchronization. When several loops run on multiple cores, decide which loop owns each connection or synchronize shared state.

Fairness matters too: a handler should not read megabytes or run unlimited CPU work before yielding. Use per-turn quotas, bounded outbound buffers, and backpressure so one connection cannot consume all CPU or memory.

## Choose a model for the workload

Thread-per-task is easy to follow when the task count is moderate and blocking is appropriate. An event loop fits many outstanding I/O operations when APIs and libraries along the path have clear nonblocking or completion semantics. A worker pool isolates blocking APIs and CPU work; many systems combine loops and pools. Evaluate tail latency, memory and thread count, queue depth, and operational complexity—not just the maximum connection count.

## Summary

- An event loop receives events, runs a short handler, saves state, and returns to waiting.
- Readiness says I/O can be attempted; completion says the operation has returned a result.
- Partial reads and writes, EOF, `EAGAIN`, errors, and completion order all need handling.
- Buffers and request state must remain alive while I/O still uses them.
- Blocking, unbounded worker queues, long handlers, and multiple loops can all harm progress or overload a service.

## Check your understanding

**Does `epoll` reporting a readable socket mean the whole request can be read at once?** No. Use nonblocking reads and handle partial results until the protocol is complete or I/O returns `EAGAIN`.

**If request A is submitted before request B, will A's completion definitely arrive first?** No. Attach IDs to match completions and serialize only operations that require an order.

**Two AIO requests both read from `fd=8`, but request 72's completion arrives first. Which socket should receive its result?** The socket stored in request 72's continuation (`sd=15` in the table), not a socket inferred from the file descriptor or submission order.

**Does an eight-worker pool protect a server from overload if its queue is unbounded?** No. The queue can still grow until memory is exhausted; add bounds and backpressure.

**If two AIO requests both generate `SIGUSR1` while it is blocked, can you use the signal count as the number of completed requests?** No. A standard signal can be coalesced; inspect the relevant `aiocb` states and collect each request's result.

## Read next

See the [TCP connection state machine](/en/notes/network/tcp-connection-state-machine/) to connect descriptor readiness with data and connection closure at the network layer.

See [signals and IPC](/en/notes/operating-system/signals-interprocess-communication/) for handler limits and safe ways to wake an event loop.

Sources: OSTEP, chapter 33, §§33.1–33.9, Figure 33.1; Linux man-pages [`select(2)`](https://man7.org/linux/man-pages/man2/select.2.html), [`poll(2)`](https://man7.org/linux/man-pages/man2/poll.2.html), [`aio(7)`](https://man7.org/linux/man-pages/man7/aio.7.html), [`aio_read(3)`](https://man7.org/linux/man-pages/man3/aio_read.3.html), [`aio_error(3)`](https://man7.org/linux/man-pages/man3/aio_error.3.html), [`aio_return(3)`](https://man7.org/linux/man-pages/man3/aio_return.3.html), [`aio_suspend(3)`](https://man7.org/linux/man-pages/man3/aio_suspend.3.html), [`sigevent(3type)`](https://man7.org/linux/man-pages/man3/sigevent.3type.html), [`signal-safety(7)`](https://man7.org/linux/man-pages/man7/signal-safety.7.html), [`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html), and [`signalfd(2)`](https://man7.org/linux/man-pages/man2/signalfd.2.html).

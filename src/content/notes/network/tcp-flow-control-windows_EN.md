---
title: "TCP windows, flow control, and Nagle's algorithm"
category: "Network"
tags: ["network", "tcp", "flow control", "window"]
description: "Understand the sliding window, receive window, zero window, delayed ACK, and interaction with Nagle's algorithm."
sources:
  - title: "Congestion Control in IP/TCP Internetworks"
    url: "https://www.rfc-editor.org/rfc/rfc896.html"
  - title: "Requirements for Internet Hosts — Communication Layers"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Transmission Control Protocol (TCP)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "Linux socket options (socket(7))"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
  - title: "Linux TCP receive-buffer autotuning implementation"
    url: "https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c"
updated: 2026-10-30
translationKey: "network/tcp-flow-control-windows"
---

TCP does not send one byte and then stop to wait for an ACK for each byte. A sliding window allows multiple bytes to be in flight at once. The receiver advertises a receive window to report how much buffer remains; the sender should not exceed what the receiver can accept.

## Flow control differs from congestion control

**Flow control** protects the receiver from overflowing its buffer. **Congestion control** protects the network from overload. The amount of data a sender may send is commonly limited by the smaller of the receive window and congestion window.

A small receive window limits throughput on a path with a large bandwidth-delay product. The Window Scale option allows windows larger than 65,535 bytes; it is negotiated during the handshake.

Each TCP direction has its own send and receive windows. The receive window is the number of bytes that can still be accepted starting at the next expected ACK number; it limits how far the sender may put byte sequence into the network to protect the peer's buffer. The send window tracks acknowledged bytes, bytes in flight, and bytes the sender is allowed to transmit. Sending can also be limited by the congestion window, so receiver flow control and network congestion control are independent constraints.

An advancing ACK moves the left edge of the offered window forward; as the receiver reads data from its buffer, it can move the right edge forward with a window update. Let `SND.UNA` be the first unacknowledged byte, `SND.WND` the offered window, and `SND.NXT` the next byte the sender will send. Usable window space is roughly `SND.UNA + SND.WND - SND.NXT`. TCP tries to avoid moving the right edge backward (window shrinking), even if that means advertising a smaller window.

## Calculate additional bytes, not just the smaller window

Assume one direction A→B has enough queued application data, MSS=1000 bytes, and no loss, reordering, retransmissions, or SACK recovery. Window scaling is already included in the byte values below; these are not raw unscaled 16-bit header fields. Ignore pacing and other local limits to isolate flow and congestion control.

B advertises `ACK=1001, rwnd=8000`, allowing `[1001,9001)`. A has sent `[1001,4001)` without receiving another ACK: `SND.UNA=1001`, `SND.NXT=4001`, leaving 3000 bytes unacknowledged. Suppose `cwnd=5000` bytes.

```text
Remaining receive-window space = 1001 + 8000 − 4001 = 5000 bytes
Remaining congestion-window space = 5000 − 3000 = 2000 bytes
Maximum additional payload = min(5000, 2000) = 2000 bytes
```

`min(rwnd,cwnd)=5000` limits total outstanding data in this model, rather than permitting **another** 5000 bytes on top of the existing 3000. Here flight size is `SND.NXT−SND.UNA` because loss/recovery is excluded; during SACK recovery, estimating data still in the network requires more than subtracting cumulative-prefix boundaries. Data buffered by the receiver still counts as unacknowledged at the sender while its ACK is in transit.

Now B receives the first two segments (2000 bytes), but its application does not read. It sends `ACK=3001, rwnd=6000`. The right edge remains `3001+6000=9001`: the advertised window has decreased by 2000 without **shrinking**, because the earlier right-edge commitment remains valid. When A receives this ACK, only `[3001,4001)`, 1000 bytes, remains outstanding. If cwnd stays 5000, there is room for 5000 bytes under rwnd and 4000 under cwnd, allowing at most 4000 additional bytes.

If B's application then reads 2000 bytes and sends `ACK=3001, rwnd=8000`, the ACK does not advance but the right edge grows to 11001. This is a window update: an application read frees buffer without receiving new network bytes. With cwnd still 5000 and 1000 bytes outstanding, the additional allowance remains 4000. A larger receive window has not removed the congestion-window constraint. With `cwnd=2000`, only 1000 additional bytes are allowed despite rwnd=8000.

The window grants permission over a sequence range and is related to buffering; it need not equal physically free bytes at every instant. Receiver SWS avoidance, out-of-order data, and buffer allocation policy also matter. ACK/window updates can be reordered, so the sender checks freshness; the last packet displayed on a screen is not automatically the authoritative window state.

### Rejecting an old window update after segment reordering

TCP does not use a “last packet to arrive wins” rule for the send window. For a segment that has passed the sequence and ACK checks, the sender updates `SND.WND` only when its ACK is acceptable (`SND.UNA ≤ SEG.ACK ≤ SND.NXT`) and its sequence/ACK pair is not older than the pair used for the previous update. `SND.WL1` and `SND.WL2` retain the `SEG.SEQ` and `SEG.ACK` of the most recent window update. The rule is:

```text
accept the window update if:
    SND.WL1 < SEG.SEQ
    or (SND.WL1 == SEG.SEQ and SND.WL2 ≤ SEG.ACK)
```

When accepted, TCP sets `SND.WND = SEG.WND` and stores the new sequence/ACK pair in `SND.WL1/SND.WL2`. Sequence numbers are modulo 2³²; real comparisons use TCP's sequence-ordering rules rather than ordinary integer `<` across wraparound. The trace below uses small nonwrapping values and assumes every segment passes the other receive-sequence and ACK checks; it follows only the window-update decision.

Assume `SND.UNA=1200`, `SND.NXT=2000`, the current marker is `(SND.WL1,SND.WL2)=(5000,1200)`, and `SND.WND=4000`.

| Arriving segment | Decision against the current marker | State afterward |
| --- | --- | --- |
| `(SEQ=5001, ACK=1200, WND=6000)` | SEQ is greater than 5000, so accept the update | `WND=6000`, marker `(5001,1200)` |
| `(SEQ=5000, ACK=1200, WND=0)` arrives late | SEQ is older than the marker; ignore the stale window | `WND` remains 6000, marker unchanged |
| `(SEQ=5001, ACK=1300, WND=7000)` | SEQ ties the marker and ACK is at least 1200, so accept | `WND=7000`, marker `(5001,1300)` |

An old ACK can still be within the acceptable `SND.UNA…SND.NXT` range, so `SND.WL1/SND.WL2` have a separate role: they prevent an older advertised window from overwriting newer state merely because segments were reordered. This mechanism decides only whether to replace `SND.WND`; it does not replace sequence validation, ACK validation, loss recovery, or congestion control. See [RFC 9293 §3.10.7](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7), which processes arriving segments.

The sliding-window model follows §15.5.1 of *TCP/IP Illustrated, Volume 1, second edition*; [RFC 9293 §3.8.6](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6) cross-checks window management. These calculations bound the stated trace rather than simulating the entire TCP scheduler.

## Zero window and persist

The receiver may advertise a zero window when its buffer is full. The sender pauses data but uses a persist timer and probe to learn when the window reopens, avoiding deadlock if a window update was lost. An application that reads its socket slowly can cause a zero window even when the network is healthy.

A window update is usually a pure ACK, so it is not retransmitted like data bytes. If an update that opens the window is lost, sender and receiver may both wait. The persist timer periodically probes with a small segment that makes the peer send an ACK containing the current window; probe intervals commonly back off. Persist differs from the retransmission timer: it breaks a closed-window deadlock and may continue for a long time while the peer advertises zero. This retains state and resources, so applications also need their own deadlines and timeout policy.

### One lost update leaves both endpoints waiting

Assume B has a fixed 4000-byte receive buffer, has received `[1,4001)`, and its application has not read. B acknowledged 4001 and advertised win=0; A has more data queued beginning at byte 4001. No earlier transmitted data remains unacknowledged in this example.

| Step | What sender A knows | What receiver B actually has | Result |
| --- | --- | --- | --- |
| 1. Receive `ACK=4001, win=0` | Normal new-payload transmission is blocked | 4000 buffered bytes | A retains queued data and uses persist |
| 2. A probes with one byte at seq=4001 | It has not learned of an open window | Buffer remains full | B rejects that byte and replies `ACK=4001, win=0` |
| 3. B's application reads 2000 bytes | A still knows only win=0 | B has 2000 free bytes | B sends `ACK=4001, win=2000`, but this update is lost |
| 4. Next probe repeats the byte at seq=4001 | A is still probing the window | B has room and accepts one byte | B replies `ACK=4002, win=1999`; A learns that data advanced and the window opened |
| 5. A resumes sending | The new window permits sending | B has 1999 bytes available in this trace | cwnd and other send constraints still apply |

Without step 4, A waits for an update while B waits for data, even though the path works and buffer space exists. Probing does not free the buffer for the application; it makes the **current window state** visible again. If B is still full, the ACK remains 4001; a reply alone does not establish that B accepted the probe byte.

This trace chooses a probe carrying queued data for illustration; a stack may use a different probe form. [RFC 1122 §4.2.2.17](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.2.17) requires zero-window probing and recommends an initial probe after one RTO, with later intervals increasing. Exact timing is stack-specific; an application should not depend on a fixed interval.

| Mechanism | Condition being handled | What a probe/ACK can reveal | What it cannot establish |
| --- | --- | --- | --- |
| Retransmission | Sent bytes remain unacknowledged | Newly acknowledged bytes and reported gaps | A timeout alone does not prove packet loss |
| Persist / zero-window probe | Data is waiting to be sent but the peer's window is closed | Current window; a probe byte may be accepted once room exists | ACK with win=0 does not prove the application is reading |
| TCP keepalive | Idle connection with no new/unacknowledged data to send, when enabled | The TCP peer/path responds to a probe | Application business logic is healthy or a request will complete |

`SO_KEEPALIVE` neither replaces persist nor makes the receiver read its socket. A peer can keep acknowledging probes with win=0 for a long time; the protocol permits this, while applications and operating systems still need appropriate deadline/resource policies. [RFC 9293 §3.8.6.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.1) notes resource-management limits; permission for persist to wait does not promise infinite socket retention regardless of resources.

### Persist, retransmission, and user timeout solve different problems

A persist probe asks whether the receiver's window has reopened. The retransmission timer resends bytes that were transmitted but remain unacknowledged. Both let a connection continue trying to make progress, so an application may need its own limit on how long it waits.

On Linux, the `TCP_USER_TIMEOUT` socket option sets the maximum number of milliseconds that transmitted data may remain unacknowledged, or data blocked by a zero window may remain queued, before TCP closes the connection and reports `ETIMEDOUT`. It does **not** change when a packet is retransmitted or how often persist probes are sent. This timeout limits connection lifetime; RTO and persist control the next transport action. See [tcp(7)](https://man7.org/linux/man-pages/man7/tcp.7.html).

RFC 5482 also defines the TCP User Timeout Option (UTO), a wire option that can advertise a timeout for the peer to consider. A UTO value is advice to the other endpoint; each endpoint still applies local policy and may not receive or adopt it. A wire UTO option is not the same as an application setting `TCP_USER_TIMEOUT` on Linux. Whatever timeout is selected, if a request is abandoned after the connection closes, the application may still not know how much of that request the server processed.

## Delayed ACK and Nagle's algorithm

Delayed ACK controls when the receiver sends an ACK; Nagle controls when the sender transmits small pieces while bytes remain unacknowledged. The two mechanisms can make a request/response flow wait in turns, but each addresses a different cost. [The Nagle, delayed-ACK, and TCP-latency note](/en/notes/network/tcp-nagle-delayed-ack-latency/) follows a detailed trace, explains the wait conditions, and considers `TCP_NODELAY` based on measurement.

## Silly window syndrome and buffer autotuning

If a receiver continually advertises very small windows, the sender may transmit many small segments. Algorithms that avoid silly window syndrome try to batch data or wait until enough is available. Modern TCP stacks autotune buffers, but configured limits can affect throughput.

Silly window syndrome (SWS) occurs when the sender repeatedly sends tiny payloads or the receiver repeatedly advertises tiny windows. Receiver-side avoidance usually waits for enough free buffer before advertising a larger window. Sender-side avoidance groups small bytes until it can send near an MSS, a meaningful fraction of the largest window seen, or the remaining data under Nagle's conditions. The algorithm must avoid shrinking the window's right edge, which complicates progress.

### When should the sender release a small batch?

Receiver SWS avoidance decides when to enlarge the receive permission; sender SWS avoidance decides when to release small data waiting in the send buffer. RFC 1122 gives a recommended algorithm: the sender uses `Max(SND.WND)`, the largest receive window it has seen, as an estimate of the peer's total receive buffer. This is only an estimate because the peer can reduce its buffer while the connection is active.

Let `D` be the bytes the application has handed to TCP but that have not been sent, `U` the remaining usable space in the peer's advertised window, and `MSS` the effective send MSS. The usable window is:

```text
U = SND.UNA + SND.WND - SND.NXT
```

`SND.UNA` is the first byte not yet acknowledged; `SND.NXT` is the next byte TCP will send. Thus `U` is the part of the advertised window left after bytes already sent but not yet acknowledged. Under RFC 1122's recommended conditions, the sender may send when any of these is true:

1. It can send at least one full segment: `min(D, U) >= MSS`.
2. The data has been PUSHed and all queued data fits in `U`: `D <= U`. With Nagle enabled, this condition also requires no data to be in flight (`SND.NXT = SND.UNA`).
3. With Nagle enabled, no data is in flight and at least half of the largest window seen can be sent: `min(D, U) >= 0.5 × Max(SND.WND)`. The no-data-in-flight condition in this branch is also imposed by Nagle; RFC 1122 recommends `0.5`, rather than requiring every operating system to use that fixed threshold.
4. The data has been PUSHed and the override timer expires. RFC 1122 suggests 0.1–1.0 seconds to avoid waiting forever if the peer unexpectedly reduces its buffer; the exact timer is implementation-dependent.

These conditions distinguish Nagle from sender SWS avoidance. Nagle usually holds a small piece while earlier bytes remain unacknowledged, then releases it when an ACK arrives or when a full MSS is available. Sender SWS avoidance may also wait when no bytes are in flight if the queued amount is still too small relative to the largest observed window. `PUSH` indicates that the application wants the current data pushed; it does not create a record boundary visible to the peer application. Congestion control still applies in parallel, so satisfying one of these conditions does not guarantee that TCP transmits immediately.

For example, let `MSS=1000`, `Max(SND.WND)=4000`, and `U=2500`. There are 500 unacknowledged bytes and another `D=600` bytes waiting, marked PUSH. `min(D,U)=600`, so there is not a full MSS; the half-window threshold is `2000`. Because bytes are still in flight, Nagle does not release the 600-byte piece yet. Once an ACK covers the old 500 bytes, nothing remains in flight; since the 600 bytes were PUSHed and fit in the usable window, the sender may send that final piece. If the application has not PUSHed, the two pushed-data branches do not apply; TCP must wait for the MSS or window-fraction condition, or for the data to be PUSHed before the override timer can apply.

RFC 1122 states recommended sender algorithm conditions; its override timer and use of `PUSH` should not be read as one fixed transmission schedule across all stacks. If a shrinking peer buffer would otherwise leave the sender waiting, RFC 1122 calls for a timeout to break the rare deadlock.

A small receive buffer limits the receive window, which limits in-flight data and throughput even when the link has spare capacity. The window needs to cover the bandwidth-delay product (bandwidth × RTT), but large buffers increase memory pressure and can hold queues longer. Linux enables receive-buffer autotuning by default; the upper bound depends on `net.ipv4.tcp_rmem` and `net.ipv4.tcp_moderate_rcvbuf`. To diagnose Linux, use `ss -tinm` for TCP and socket-memory information, then inspect `sysctl net.ipv4.tcp_rmem net.ipv4.tcp_moderate_rcvbuf`. Change limits only after measuring throughput, RTT/queueing delay, and memory use on the real workload.

### Linux adjusts the buffer to the application's read rate

The BDP estimates how many bytes must be in flight to keep a link busy. A large receive buffer helps only when the application drains the socket steadily; if it reads slowly, the queue still fills and the receiver must shrink its window or advertise zero.

Linux exposes three `tcp_rmem` values: `min`, `default`, and `max`. They set a minimum TCP socket buffer, its initial size, and the cap for an automatically selected buffer. `tcp_moderate_rcvbuf=1` enables autotuning and is documented as enabled by default. An application that calls `setsockopt(SO_RCVBUF)` to fix a receive-buffer size locks autotuning for that socket; `tcp_rmem[2]` is not the cap used for a socket that has been locked this way.

### `SO_RCVBUF` is not the amount of application data the socket can hold

On Linux, if an application requests `SO_RCVBUF=65,536` bytes and `net.core.rmem_max` permits it, `getsockopt(SO_RCVBUF)` reports `131,072` bytes: the kernel doubles the value to allow for bookkeeping. This is socket-memory accounting; it does not mean the application is guaranteed to hold exactly 131,072 bytes of payload or that the peer may send exactly that many bytes. The advertised window also depends on free space, TCP state, and the separate window limits.

For an unprivileged application, `net.core.rmem_max` limits a manual request; `SO_RCVBUFFORCE` lets a process with `CAP_NET_ADMIN` exceed that limit. Do not confuse this limit with `tcp_rmem[2]`: `rmem_max` caps an `SO_RCVBUF` request, while `tcp_rmem[2]` caps the buffer chosen by TCP autotuning. Setting `SO_RCVBUF` still locks autotuning for that socket. See [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html) and [`tcp(7)`](https://man7.org/linux/man-pages/man7/tcp.7.html).

### The send buffer is not the receive window

When A sends data to B, A's `SO_SNDBUF` is space where the kernel holds data written by the application that TCP has not yet released from the send queue. It is not the receive window (`rwnd`): B advertises `rwnd` to say how many bytes it can currently accept. A's congestion control sets `cwnd`; new data entering the network also depends on `rwnd`, `cwnd`, bytes already in flight, and path state. A large send buffer can keep TCP supplied with data, but it cannot override B's small window or congestion limits.

Linux exposes `tcp_wmem = min default max` for TCP send buffers. `min` is the minimum reserved to each socket even under moderate memory pressure, `default` is the initial TCP socket buffer, and `max` caps automatic sizing; the TCP-specific default overrides `net.core.wmem_default`. `net.core.wmem_max` limits an application's `SO_SNDBUF` request. Calling `setsockopt(SO_SNDBUF)` locks send-buffer autotuning for that socket; the kernel doubles the requested value for bookkeeping, so `getsockopt(SO_SNDBUF)` returns the doubled value. `SO_SNDBUFFORCE` lets a process with `CAP_NET_ADMIN` exceed `wmem_max`. These are socket-memory limits, not `cwnd`, `rwnd`, or guaranteed throughput. See the [kernel `tcp_wmem` documentation](https://docs.kernel.org/networking/ip-sysctl.html#tcp-wmem) and [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html).

The book uses Windows Vista/7 to illustrate receiver autotuning: its example disables heuristics with `netsh interface tcp set heuristics disabled`, then chooses an `autotuninglevel` of `disabled`, `highlyrestricted`, `restricted`, `normal`, or `experimental`. It warns that the `experimental` level can fail with websites or firewalls that handle TCP Window Scale incorrectly. These are edition-specific examples, not a shared configuration recipe for current Windows versions.

The book also prints sample values from a Linux system of that era. They are retained here so readers can recognize the source's variable names, not as current configuration advice:

```text
net.core.rmem_max=131071       net.core.wmem_max=131071
net.core.rmem_default=110592  net.core.wmem_default=110592
net.ipv4.tcp_rmem=4096 87380 174760
net.ipv4.tcp_wmem=4096 16384 131072
```

The book itself says these values can vary by distribution. On a real host, inspect the running settings with `sysctl`; current kernel documentation defines the meaning and defaults for that kernel, which cannot be inferred from values printed in the book.

A 1-Gbit/s path with a 100-ms RTT has a BDP of `1×10⁹ × 0.1 / 8 = 12.5 MB`. If a TCP flow can keep at most 64 KiB unacknowledged/in flight, a one-RTT model gives about `65,536 × 8 / 0.1 ≈ 5.24 Mbit/s` before overhead and other limits. That calculation concerns data in flight; `SO_SNDBUF=64 KiB` does not automatically become exactly a 64-KiB window because the buffer includes bookkeeping and bytes in different states. Find the active constraint: is the application writing enough, is the send queue full, are the peer's `rwnd` and sender's `cwnd` large enough? Increase a buffer only when measurements show that buffer is the limit; increasing it while the peer advertises `win=0` does not make the peer read faster.

In the Linux mainline source snapshot checked on 2026-10-29, `tcp_rcv_space_adjust()` runs as data is copied to the application. It tracks how much the application has read, what remains in the receive queue, and an RTT-based interval. If the application's drain rate exceeds the current estimate, `tcp_rcvbuf_grow()` may enlarge the buffer, capped at `tcp_rmem[2]`, and update the window clamp (Linux's cap on the receive window it may advertise). Separate receiver-window growth code adjusts the advertised-window threshold under memory pressure. For very small RTTs, `tcp_rcvbuf_low_rtt` makes buffer growth more conservative to avoid oversized allocations and cache pressure; current kernel documentation lists 1 ms as its default threshold.

This is Linux's implementation, not a TCP rule every operating system must follow. Autotuning cannot make an application read faster, exceed the memory budget, or repair congestion control. When using `ss -tinm`, inspect receive-space information together with socket memory; a buffer value alone does not tell you exactly how many bytes are currently advertised to the peer.

For example, a 100-Mbit/s path with a 100-ms RTT has a BDP of about `100×10⁶ × 0.1 / 8 = 1.25 MB`. If the application reads steadily and has not reached the buffer cap, autotuning may grow the receive buffer toward that need. If the application stops reading, raising `tcp_rmem[2]` does not drain the queue; if the application has locked `SO_RCVBUF` at a low value, autotuning will not enlarge that socket either.

### The book's trace: the window closes while the application waits

Section 15.5.4.1 follows a Linux 2.6.11 receiver and a Windows XP sender. The receiving application deliberately waits 20 seconds before reading from the socket. This packet trace belongs to those versions and that setup; it helps us read the mechanism, but it is not a window-growth schedule that every current kernel must produce.

| Stage | Evidence in the capture | What is happening |
| --- | --- | --- |
| Connection starts | The initial window is `1,460 B`, MSS is `1,412 B`, and the window-scale shift is `2`, allowing a maximum representable window of about `256 KiB`. | The representable maximum is not the amount the sender may send immediately. Cwnd, bytes already in flight, and actual buffer space still constrain the flow. |
| Sender increases its rate while the application waits | The advertised window rises `10,712 → 13,536 → 16,360 → 19,184 B...`; each step is `2 × 1,412 = 2,824 B`. | In this trace, the receiver opens room for more data as the sending rate rises; the application has not read yet, but buffer space remains during the early phase. |
| The receive queue fills | At about `0.678 s`, the window reaches roughly `33,304 B`, then stops growing and contracts. The receiver eventually advertises `win=0` in packet 117, and the sender sends zero-window probes. | Autotuning cannot create free space while the application leaves data in the queue. Once there is no room to receive, flow control pauses new data from the sender. |
| The application starts reading at `20.043 s` | The receiver sends a window update; the window grows again in `2 × MSS` steps and reaches `67,808 B`. | Reading from the socket frees room. The receiver can permit more data and grow the window beyond the earlier peak. |

Keep three quantities separate: window scaling expands how a value is encoded; the advertised window is the number of bytes the peer may currently send; receive-buffer occupancy describes how much of the local buffer is in use. `win=0` is a flow-control pause; by itself, it does not prove packet loss or congestion. A zero-window probe lets the sender detect that the window has reopened; it cannot make the application read.

### When many sockets share TCP memory pressure

`tcp_rmem = min/default/max` is a per-TCP-socket limit; `tcp_mem = min/pressure/max` tracks, in pages, the combined memory use of TCP sockets. When usage crosses `pressure`, Linux enters memory-pressure mode; the mode ends after total usage falls below `min`. Thus `tcp_rmem[2]` is an autotuning cap for one socket, not memory reserved for that socket. The [kernel IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html) says `tcp_rmem[0]` is guaranteed per socket under moderate memory pressure; it does not promise that every socket can grow to `max`.

In the checked [Linux mainline `tcp_input.c` snapshot](https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c) from 2026-10-29, `tcp_grow_window()` uses its ordinary receive-window-threshold growth path only when the system is not under memory pressure. Under pressure, it adjusts `rcv_ssthresh` according to reserved memory; `tcp_clamp_window()` also avoids growing `sk_rcvbuf` in that mode. If socket-buffer use exceeds the current limit, the source lowers the window threshold for subsequent processing. This is an implementation's resource-allocation policy, not a TCP protocol rule.

Memory pressure does not mean every connection immediately advertises `win=0`. Each advertised window still depends on data waiting for the application, free space in that socket, and any right edge already advertised. When investigating a server with many connections, inspect per-socket memory and receive space alongside aggregate TCP limits; a large `tcp_rmem[2]` alone does not prove autotuning can still grow.

### Freeing 100 bytes need not advertise 100 bytes

Assume B has a 4000-byte buffer and MSS=1000; its buffer is full and win=0. If the application reads 100 bytes at a time and the receiver immediately advertises exactly 100 bytes each time, the sender may repeatedly send 100-byte payloads with TCP/IP headers and ACKs. Data progresses, but too many segments must be processed for the same volume.

Under receiver SWS avoidance in [RFC 1122 §4.2.3.3](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.3), one illustrative threshold is `min(MSS, buffer/2)=min(1000,2000)=1000` bytes. Reading 100 and then another 200 bytes need not reopen the window; once 1000 bytes are free, the receiver can advertise an increase of one MSS. Thus win=0 does not necessarily mean every physical buffer byte is occupied. Sender SWS avoidance is separate; Nagle coalesces small writes and complements it.

If B previously advertised `ACK=4001, win=2000`, it committed to right edge 6001. After receiving 1500 bytes and sending ACK 5501, it must retain at least a 500-byte advertisement to avoid moving the right edge below 6001, even though 500 is smaller than MSS. Avoiding window shrink may preserve a small allowance already promised; the SWS threshold does not justify setting win=0 in every ACK with a small remaining window.

## Summary

- A sliding window allows multiple bytes in flight.
- The receive window is flow control; the congestion window is congestion control.
- A zero window commonly reflects receiver buffering and uses persist probes.
- `TCP_USER_TIMEOUT` limits connection lifetime; it does not change RTO or the persist-probe schedule.
- Sender SWS batches small data according to MSS, usable window, and the largest window seen; Nagle adds a condition while bytes remain unacknowledged.
- Linux receive-buffer autotuning follows application read demand and can be locked per socket with `SO_RCVBUF`.
- Linux send-buffer autotuning has a separate `tcp_wmem` limit; `SO_SNDBUF`, `rwnd`, and `cwnd` are different constraints.
- Delayed ACK and Nagle can interact to cause waits for small messages.
- Disabling Nagle or increasing buffers should be benchmarked for the workload.

## Change the limiting constraint

**1. With rwnd=8000, cwnd=5000, and 3000 outstanding bytes, may A send another 5000 bytes?** No. Cwnd permits only 2000 more; sending another 5000 makes 8000 outstanding and exceeds cwnd. Distinguish the total limit from remaining space.

**2. Win falls from 8000 to 6000 while ACK rises from 1001 to 3001. Did the peer shrink the window?** No. Both have right edge 9001. If ACK stayed unchanged while win fell from 8000 to 6000, the right edge would move back 2000; that would be shrinking and require careful sender handling.

**3. In the persist trace, B regularly replies ACK 4001 win=0 but its application does not read for 30 seconds. Will enabling keepalive at A help finish the request?** No. B's TCP remains alive but has not granted room for data; keepalive does not free buffer or make the application read. Diagnose slow consumption and apply backpressure/application deadlines. If the connection is aborted, how much of the request took effect is still an application concern.

**4. A link offers 1 Gbit/s and RTT is 100 ms, but the receive window is 64 KiB. Ignoring every other bottleneck, what throughput limit follows?** Approximately `65536 / 0.1 = 655360 bytes/s`, or 0.625 MiB/s, about 5.24 Mbit/s. Filling 1 Gbit/s over 100 ms needs roughly `10⁹×0.1/8 = 12.5 MB` outstanding, with adequate cwnd and buffers too. This is a model bound, not a benchmark or a recommendation to allocate exactly 12.5 MB per socket.

**5. A Linux connection has data queued because its peer advertises win=0. What does `TCP_USER_TIMEOUT=10000` do?** If the blocked state lasts beyond the 10-second limit, Linux can close the connection and report `ETIMEDOUT`; the option does not open the peer's window, send probes faster, or tell you how much of the request the server processed.

**6. `MSS=1000`, the largest window seen is 4000 bytes, and `U=2500`; 500 bytes remain unacknowledged and the application PUSHes another 600 bytes. Will the sender release the 600 bytes immediately?** Not with Nagle enabled: 600 bytes are less than an MSS, bytes remain in flight, and the amount is below `0.5×4000=2000`. After an ACK clears the old 500 bytes, the sender may release all 600 because they were PUSHed and fit in the usable window. If they were not PUSHed, the send-all-pushed branches do not apply; the sender waits for the MSS or window-fraction condition, or until the application PUSHes the data before the override timer can apply.

**7. A Linux receiver gets a 100-Mbit/s stream with a 100-ms RTT; the application reads steadily, `tcp_moderate_rcvbuf=1`, and `tcp_rmem[2]` is large enough, but the program has called `setsockopt(SO_RCVBUF)` to lock the socket buffer at a small size. Why does autotuning not enlarge this socket's receive buffer?** That `SO_RCVBUF` call locks autotuning for the socket; `tcp_rmem[2]` does not unlock it. The BDP is about 1.25 MB, but changing the sysctl alone cannot remove the per-socket lock. Check the socket configuration, read rate, and actual window before concluding that the link is the bottleneck.

**8. In the §15.5.4.1 trace, why does the window reach `0` despite receiver autotuning, then rise to `67,808 B` after the application reads?** During the first 20 seconds, the sender puts data into the receive queue faster than the application removes it, so the queue fills; autotuning cannot free those bytes. When the application starts reading at `20.043 s`, space becomes available and the receiver sends a window update. In this capture, the window then grows with the receive/read progress until it reaches `67,808 B`. This is a specific Linux 2.6.11 trace, not a TCP-mandated value or schedule.

**9. A server has many TCP sockets; aggregate TCP memory has crossed the `tcp_mem` `pressure` threshold, but each socket is still below `tcp_rmem[2]`. Is autotuning guaranteed to keep growing every socket to `max`?** No. `tcp_mem` reflects aggregate pressure, while `tcp_rmem[2]` is only one socket's cap. In the checked Linux snapshot, memory-pressure mode adjusts receive-window-threshold growth, and `tcp_clamp_window()` does not increase `sk_rcvbuf` in that mode. `max` is not reserved for every connection; inspect aggregate pressure, per-socket use, and application read rate together.

**10. On Linux, an application requests `SO_RCVBUF=65,536` bytes and `getsockopt` returns `131,072`. Is the peer guaranteed permission to send 131,072 bytes?** No. The kernel doubles the value for memory accounting; the returned number is not the advertised window or a payload-capacity guarantee. Separate the `SO_RCVBUF` request, `net.core.rmem_max`, the actual TCP buffer, free socket space, and the advertised window.

**11. A sender raises `tcp_wmem[2]`, but the peer advertises `win=0`. Can the larger send buffer make new data flow?** No. It may provide more local queue space, but the peer's receive window is the current flow-control stop; also check `cwnd`, bytes in flight, and whether the receiving application is draining its socket.

## Read next

Congestion control adjusts sending based on network conditions, not only peer buffering.

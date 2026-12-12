---
title: "TCP keepalive, application heartbeats, and timeouts"
category: "Network"
tags: ["network", "tcp", "keepalive", "timeout"]
description: "Distinguish TCP keepalive from application deadlines, NAT idle timeouts, and ways to detect a failed peer."
updated: 2026-10-28
sources:
  - title: "Requirements for Internet Hosts (RFC 1122), TCP Keep-Alives"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.6"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "Linux TCP manual (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "OpenSSH client configuration (ssh_config)"
    url: "https://man.openbsd.org/ssh_config"
  - title: "OpenSSH server configuration (sshd_config)"
    url: "https://man.openbsd.org/sshd_config"
translationKey: "network/tcp-keepalive-and-timeouts"
---

A TCP connection can be quiet and still valid; a peer may also have failed while the local host has not noticed. Keepalive sends probes after an idle period to detect some connection failures. It is usually too slow for a request deadline and does not replace an application heartbeat.

## TCP keepalive

An application enables keepalive per socket with `SO_KEEPALIVE`; on Linux, it can set the system-wide timers or override them per socket with `TCP_KEEPIDLE`, `TCP_KEEPINTVL`, and `TCP_KEEPCNT`. RFC 1122 requires keepalive to be off by default, lets an application enable or disable it per connection, and requires the default idle interval to be at least two hours. Current Linux defaults are 7200 seconds, 75 seconds, and 9 probes. Inspect the running settings with `sysctl net.ipv4.tcp_keepalive_time net.ipv4.tcp_keepalive_intvl net.ipv4.tcp_keepalive_probes`; Linux values are not defaults for every operating system.

Keepalive checks the peer and path at the TCP layer; an application process may be hung while the kernel still ACKs. Therefore, a live connection does not prove a healthy service.

### How does keepalive work?

After a connection has been idle for the configured `keepalive time`, an endpoint with keepalive enabled sends a probe. If no response arrives, it sends further probes at `keepalive interval`; the loss of a single probe is not enough evidence that the connection failed. After the configured number of attempts, TCP reports an error to the application and usually closes the connection. An ACK proves only that TCP on the other side responded over the path at that moment; it does not prove that the application is running.

The keepalive probe usually carries no application data. TCP sends a segment with a sequence number just before the next byte expected by the peer, so the segment does not change the stream but prompts the other TCP endpoint to ACK. Some implementations may send one “garbage” byte to interoperate with devices that process the protocol incorrectly; applications should rely on TCP's response semantics, not a specific probe-byte format. Keepalive probes and their ACKs do not carry new application data and are not retransmitted like ordinary data segments.

When no ACK arrives, TCP cannot know for certain whether the peer is down or the path is temporarily broken. Four observable outcomes are possible:

| Peer or path condition | Observed response | Meaning |
|---|---|---|
| Peer and path are still working | Normal ACK | The TCP peer responded; the service may still be hung. |
| Peer is shut down or still starting | No response | TCP reports an error after the retry limit; it cannot distinguish the peer from the path. |
| Peer rebooted and lost the connection state | Usually an RST | The old connection no longer exists at the peer. |
| Peer is alive but the path is temporarily unreachable | Usually no response | To TCP, this usually looks like a failed peer; an ICMP error may provide more information if it reaches the sender. |

### Read a packet capture: three different outcomes

An ACK to a probe tells us that the TCP endpoint on the other side still has connection state. If that machine rebooted and lost the state, a later probe may receive an immediate RST. If the path is broken, probes receive no response; the sender cannot tell whether the peer is down or merely isolated.

Three traces in *TCP/IP Illustrated* show this boundary. In the second trace, the first probe is ACKed before the server reboots; a later probe receives an RST because the server no longer has the old connection. In the third trace, the first probe is also ACKed, then the path is disconnected. Later probes, 75 seconds apart, go unanswered until the client closes the connection. The final RST that the client sends to signal its close cannot reach the server because the path is still down. The 75-second interval and probe count in these traces are example settings, not defaults for every operating system.

The first trace also shows a data retransmission after about 200 ms because of a delayed ACK. That is a data retransmission timer, not a keepalive retry: keepalive uses a separate timer, and TCP does not retransmit the probe itself. When reading a capture, identify the segment type and timer behind an event instead of treating every repeated packet as the same mechanism.

An orderly close usually sends FIN, so the peer can observe EOF without waiting for keepalive. A power loss or crash cannot send FIN; keepalive may help detect that loss of state when the connection is otherwise silent.

Current Linux defaults are `tcp_keepalive_time=7200` seconds, `tcp_keepalive_intvl=75` seconds, and `tcp_keepalive_probes=9`. If an application enables `SO_KEEPALIVE` without setting per-socket timers, detection can take approximately `7,200 + 9 × 75 = 7,875` seconds, or about 2 hours and 11 minutes. This is an approximate duration for Linux defaults; socket settings, kernels, and other operating systems can differ.

Keepalive is an optional TCP feature, not mandatory polling in the protocol. Only the endpoint sending probes needs to enable it; the peer can ACK them through normal TCP processing without its own keepalive timer ([RFC 1122](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.6)). Linux uses the values above when an application does not set per-socket values; other operating systems have their own parameters and defaults. The [Linux TCP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html) describes the kernel settings.

### Choosing the right check

| Mechanism | What it answers | What it does not answer |
|---|---|---|
| TCP keepalive | Does the TCP peer still respond over the path after an idle period? | Is the process/service healthy? Was a request processed? |
| Application heartbeat | Does the service respond to an application-layer check? | Did a particular business operation commit, unless the check is designed to verify that? |
| Request deadline | How long will the caller wait for this operation? | Is an idle connection still usable? |
| `TCP_USER_TIMEOUT` | How long may transmitted data remain unacknowledged, or buffered data remain unsent because of a zero receive window, before TCP closes the connection? | When is a keepalive probe sent? Did a business request complete? |
| NAT/load balancer/firewall idle timeout | How long does a middlebox retain idle connection state? | Is the peer/service still running? |

TCP keepalive can clean up idle half-open connections or preserve some NAT state, but a temporary network issue can make it close a connection that would otherwise recover. NAT, load balancers, and firewalls have independent timeouts; a middlebox may remove state before the first probe. Setting the interval below the middlebox timeout can help preserve state, but only if the device permits the probes and refreshes its state for them.

An application heartbeat can require a service-layer response. In SSH, `TCPKeepAlive` uses the TCP socket option; client-side `ServerAliveInterval` and server-side `ClientAliveInterval` send SSH messages inside the encrypted channel. OpenSSH describes the latter as harder to spoof over the path than plain TCP keepalive.

Choose the interval by considering middlebox idle lifetimes, desired detection time, probe load, and temporary network failures. `TCP_USER_TIMEOUT` limits how long transmitted data may remain unacknowledged; on Linux, when used with keepalive, it controls when the connection closes after keepalive failure but does not change when probes are sent. For RPC, a heartbeat does not replace a deadline; a retry after timeout still needs idempotency because the server may have processed the request while its response was lost.

### Limits and risks

TCP probe/ACK traffic has no encryption or authentication at the TCP layer. An observer may infer timer patterns, and forged feedback may extend resource retention in some situations. A keepalive timer also differs from a retransmission timer: it checks an idle connection, not unacknowledged data. Do not use keepalive as the sole measure of application health, proof that a request completed, or an availability mechanism.

## Application heartbeats

A heartbeat can ask a service to confirm state at the application layer and detect a worker that is not processing. But frequent heartbeats add load; overly short timeouts create false positives during garbage-collection pauses, scheduler stalls, or network jitter.

## Deadlines and middlebox idle timeouts

A deadline limits how long a caller waits for an operation. A NAT, load balancer, or firewall may remove an idle connection before TCP keepalive sends its first probe. Coordinate keepalive interval, middlebox idle timeout, and application deadline.

Retries after timeouts need idempotency or an operation ID because the remote state may be unclear. Closing a connection does not roll back work on the server.

## Summary

- TCP keepalive checks an idle connection and is often unsuitable for fast failure detection.
- A TCP ACK does not prove that the application process is healthy.
- Application heartbeats check higher-level semantics but need sensible timeouts.
- Middleboxes have independent idle timeouts and may remove state while endpoints remain alive.
- Timeouts and retries need idempotency because remote state may be uncertain.

## Check your understanding

**Does a successful keepalive prove that the server processed a request?** No. The kernel can send the ACK without the application.

**Does a timeout mean the server definitely did not perform the operation?** No. The response may have been lost after completion.

**Does a 1 ms heartbeat detect failures faster and better?** No. It can increase false positives and overhead.

## Read next

When a server listens on a port, the backlog and bind address also affect how incoming connections are accepted.

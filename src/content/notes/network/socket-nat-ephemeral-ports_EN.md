---
title: "Ephemeral Ports, Socket Tuples, and Connection Limits"
category: "Network"
tags: ["network", "tcp", "socket", "nat"]
description: "Separate port exhaustion on a host, conntrack, and NAT; understand tuples, TIME_WAIT, and ways to reduce connection churn."
updated: 2026-10-28
translationKey: "network/socket-nat-ephemeral-ports"
---

When a client opens an outbound connection, the application usually chooses the server address/port and lets the kernel assign an **ephemeral source port**. A TCP connection is distinguished by its protocol and a tuple containing the source IP/port and destination IP/port. Many clients can therefore connect to server port `443`; their source address or source port differs.

An ephemeral port is not a fixed number consumed permanently by one connection. The kernel assigns one when needed, avoiding conflicting tuples, ports bound by applications, and reserved ports. The range depends on the operating system and configuration; inspect the running value instead of assuming one range applies to every host.

## A tuple helps locate the limit

A connected TCP socket has an identity of the form:

```text
TCP, local-IP:local-port, remote-IP:remote-port
```

If a process creates many connections to the same `remote-IP:remote-port`, each simultaneous connection needs a unique local/remote tuple. When destinations differ, the same local port can appear in multiple distinct tuples, depending on bind behavior and kernel policy. Therefore, the size of the port range alone is not an absolute limit on the number of connections.

TCP also retains some tuples in `TIME_WAIT` after close. This prevents old packets from being mistaken for data in a new connection using the same tuple. `TIME_WAIT` grows when a client repeatedly creates and closes short-lived connections; that may indicate connection churn, but is not by itself proof of a system failure.

## Ephemeral ranges and reserved ports

Linux uses `net.ipv4.ip_local_port_range` for automatically assigned TCP/UDP ports and `net.ipv4.ip_local_reserved_ports` to exclude ports from automatic allocation. The settings are independent; a reserved port may be inside or outside the range. Other operating systems have their own ways to inspect and configure these values.

```sh
sysctl net.ipv4.ip_local_port_range
sysctl net.ipv4.ip_local_reserved_ports
ss -s
ss -tan state time-wait
```

`ss -s` summarizes sockets; `ss -tan state time-wait` counts TCP sockets in `TIME_WAIT`. These commands show current configuration and state, but a diagnosis must relate the counts to processes, destinations, connection rate, and application errors.

## Several different resources can run out

| Exhausted resource | What to investigate |
| --- | --- |
| **Host/client** | The kernel cannot allocate a suitable local tuple; the application may see `EADDRNOTAVAIL` or a bind/connect error. |
| **Conntrack** | The router/firewall flow table is near or at its limit; many new flows are dropped. |
| **NAT/CGNAT** | The translator cannot allocate a suitable mapping/port or enforces a quota per address/customer. |
| **Destination service** | The server may hit accept-queue, file-descriptor, rate-limit, or connection-quota limits. |

NAT may translate source ports so multiple machines can share an external address. When it must allocate from the same external address/port pool for many flows, each mapping is also constrained by port allocation, filtering behavior, timeout, protocol, and the number of external addresses. CGNAT adds another pool at the provider; expanding a laptop's range does not expand the router's or provider's pool.

Conntrack/NAT timeouts can also look like port exhaustion: an idle flow loses its mapping, then one side keeps sending while replies are no longer recognized. Distinguish **port allocation failure**, **full state table**, **expired idle mapping**, and **server refusal** using logs, socket state, and captures on both sides.

## Reduce connection churn before changing the range

1. Reuse connections and use a connection pool with sensible limits.
2. Where the protocol supports it, multiplex requests over fewer connections instead of opening one per request.
3. Limit concurrency and use queues/backpressure so a traffic spike does not create a burst of new flows.
4. Close sockets/file descriptors correctly; check timeouts and retries so many retries do not happen at once.
5. Measure `TIME_WAIT`, connections per destination, flow creation rate, `connect()` failures, and conntrack state before and after a change.

Expand the ephemeral range only when measurements show that the host lacks local tuples. A wider range does not fix socket leaks, an exhausted NAT pool, a full conntrack table, or a server-side connection limit; inspect reserved ports and bound services before changing it.

## Check your understanding

**Does every connection to server port 443 need a separate server port?** No. The server distinguishes connections by tuple; many client source ports can connect to destination port 443.

**Can the number of ports in the ephemeral range be treated as the absolute connection limit of every host?** No. Tuples also depend on addresses/protocol/destination, reserved ports, sockets in use, and bind behavior.

**Does a large `TIME_WAIT` count mean `TIME_WAIT` should be disabled?** No. First look for connection churn and reuse opportunities; `TIME_WAIT` protects tuple reuse.

**Will a larger client ephemeral range fix CGNAT mapping exhaustion?** No. Those are resource pools on different devices.

**If an application cannot connect, must ephemeral ports be the cause?** No. Check bind/connect errors, socket state, conntrack/NAT, and server limits to locate the bottleneck.

## Read next

Read [Firewalls, NAT, and connection tracking](/en/notes/network/firewalls-nat-conntrack/) to trace mappings through a router; see [Conntrack, NAT state, and firewall timeouts](/en/notes/network/conntrack-nat-state-timeouts/) to distinguish timeouts from port exhaustion.

## Technical references

- [Linux kernel: IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html)
- [Linux `ss(8)` manual](https://man7.org/linux/man-pages/man8/ss.8.html)
- [RFC 6056 — ephemeral port selection](https://www.rfc-editor.org/rfc/rfc6056.html)

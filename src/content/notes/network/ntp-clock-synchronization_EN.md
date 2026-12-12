---
title: "NTP and Clock Synchronization in Networked Systems"
category: "Network"
tags: ["network", "ntp", "time"]
description: "From offset measurements to source filtering, clock discipline, leap seconds, NTS, and time-sync troubleshooting."
sources:
  - title: "Network Time Protocol Version 4: Protocol and Algorithms Specification"
    url: "https://www.rfc-editor.org/rfc/rfc5905.html"
  - title: "Network Time Protocol Best Current Practices"
    url: "https://www.rfc-editor.org/rfc/rfc8633.html"
  - title: "Network Time Security for the Network Time Protocol"
    url: "https://www.rfc-editor.org/rfc/rfc8915.html"
updated: 2026-10-29
translationKey: "network/ntp-clock-synchronization"
---

A computer clock does not naturally stay aligned with UTC. Its hardware oscillator runs slightly fast or slow, and that error accumulates. NTP helps a machine estimate the offset by exchanging timestamps over a network, comparing multiple samples, and gradually disciplining the clock.

To read NTP status correctly, separate three questions: how far the clock is offset, how much confidence to place in that estimate, and which kind of clock an application uses. “Synchronized” is an operational state; it does not prove absolute accuracy or establish a shared event order across machines.

## First, which clock does the computer provide?

The **wall clock** represents a calendar time, usually synchronized to UTC and then converted to local time for display. NTP disciplines this system clock. It can be initialized at boot or adjusted by a time-sync daemon; depending on policy, a large error may cause the wall clock to jump forward or backward.

A **monotonic clock** measures elapsed time inside a process. It does not jump backward or forward because of a wall-clock correction, so it is usually a better choice for timeouts and elapsed-time measurements. On Linux, a monotonic clock can still be adjusted gradually in frequency while the system synchronizes; “monotonic” does not mean it is an independent UTC standard.

The machine may also have an RTC, often battery-backed and read during boot. RTC, system clock, UTC, and timezone are different concepts:

- The RTC retains time while the machine is off; the operating system interprets it according to configuration.
- The system clock is the clock the kernel exposes to programs.
- UTC is a reference time scale; a timezone converts an instant to local date and time for display.
- Changing the timezone does not itself correct the instant represented by the system clock.

Use a monotonic clock for timeouts. When recording event times for comparison across machines, synchronize wall clocks and state the time convention.

## How do four timestamps estimate offset?

An NTP client/server exchange records four times:

| Timestamp | Recorded by | Event |
| --- | --- | --- |
| T1 | Client | Sends the request |
| T2 | Server | Receives the request |
| T3 | Server | Sends the response |
| T4 | Client | Receives the response |

This note uses the convention **θ = server time − client time**. The estimated offset and round-trip delay are:

~~~text
θ = ((T2 − T1) + (T3 − T4)) / 2
δ = (T4 − T1) − (T3 − T2)
~~~

T4 − T1 measures the time spent by the request and response on the network plus the server's processing time. T3 − T2 is the server processing time; subtracting it leaves an estimate of the total forward and return path delay. A positive θ means the server is estimated to be ahead of the client.

For example:

~~~text
T1 = 0 ms
T2 = 40 ms
T3 = 41 ms
T4 = 61 ms
~~~

Then θ = ((40 − 0) + (41 − 61)) / 2 = **10 ms**, while δ = (61 − 0) − (41 − 40) = **60 ms**. This is a sample calculation; the 10 ms result is only an estimate under assumptions about the path.

### Asymmetric path delay biases the offset

The calculation assumes that request and response delays are roughly balanced. Round-trip delay does not reveal the delay of each direction separately. Let d₁ be the client-to-server delay and d₂ the server-to-client delay; the offset error caused by asymmetry is approximately (d₁ − d₂)/2.

Suppose the server is truly **12 ms ahead** of the client, the request takes **30 ms**, server processing takes **1 ms**, and the response takes **70 ms**. Then T2−T1 = 42 ms, T3−T4 = 43−101 = −58 ms, so NTP calculates θ = **−8 ms**. The timestamp arithmetic is correct, but the estimate has the wrong sign because the return path is slower. Network asymmetry cannot be removed by printing more decimal places.

Queueing also makes delay vary between samples. A low-delay sample often has less queueing, but it is not guaranteed to be the correct one; the client must also consider dispersion, jitter, other sources, and its own clock.

## What does stratum say, and what does it not say?

NTP forms a hierarchy:

- **Stratum 1** usually receives time directly from a reference clock such as GNSS or a standard clock.
- **Stratum 2** synchronizes from one or more stratum 1 sources.
- Later levels continue distributing time to clients.
- The stratum value represents logical distance through the hierarchy; an unsynchronized source is represented separately and should not be treated as a valid time source.

A lower stratum does not automatically mean greater accuracy. A stratum 1 server can be wrong because its GNSS antenna failed, its reference source is wrong, its configuration is faulty, or it was attacked. A source farther down the hierarchy can still provide a useful estimate if its sources and network paths are good.

NTPv4 does more than ask “which server has the lowest stratum?” For each peer, it keeps multiple samples; the clock filter selects samples used to estimate offset, delay, dispersion, and jitter. Selection, clustering, and combining algorithms then check which time intervals agree, reject sources that clearly disagree, and combine the remaining sources. This is why a machine should use multiple independent upstream sources instead of trusting one server name.

A single source cannot detect that it is wrong. Two disagreeing sources also cannot identify the correct one without other information. RFC 8633 recommends at least four independent, diverse sources when accuracy matters; many addresses that ultimately depend on one device, operator, or network path do not provide equivalent diversity.

**Root delay** accumulates round-trip delay to the reference source. **Root dispersion** represents accumulated uncertainty and grows with time since a measurement. RFC 5905 defines root synchronization distance as:

~~~text
λ = root dispersion + root delay / 2
~~~

λ is an error-distance indicator under the NTP model, not a certificate that the clock is within an absolute bound if the source or network is compromised. **Jitter** reflects variation in offset estimates; low jitter is useful but does not prove that a source is correct.

## NTP messages and the time scale

NTP commonly uses UDP port **123**. Its fixed header includes fields such as the leap indicator, version, mode, stratum, poll interval, precision, root delay, root dispersion, reference ID, and timestamps; extension fields can carry additional data and security mechanisms. Client/server unicast is common, but NTP also has other modes for peer configurations or broadcast on managed networks.

An NTP timestamp is 64 bits: 32 bits for seconds and 32 bits for the fractional part, measured from the NTP epoch of **January 1, 1900 UTC**. The 32-bit seconds field wraps in **2036**; implementations infer the appropriate era from context. An NTP timestamp does not include a timezone: timezone matters only when a machine converts an instant for local display.

NTP must also handle leap-second notifications. The **leap indicator** reports leap status according to the protocol; how the system applies the adjustment depends on its daemon and policy. Some systems use a **leap smear**, spreading a one-second adjustment across a time window. During the smear, the clock may differ from UTC by nearly a second while machines following the same policy remain closer to one another. Smearing is not an equivalent representation of UTC, and a client should not mix smeared servers with servers using standard leap-second handling.

## From samples to a disciplined clock

One sample is not enough to change the system time. NTPv4 follows a feedback loop:

1. Receive and validate a packet; update the peer's reachability.
2. Compute offset and delay from the four timestamps, while updating dispersion and jitter.
3. Filter each source's sample history to reduce the effect of queueing and bad samples.
4. Compare peers, reject sources that do not fit the consensus, and combine the survivors.
5. Use the clock-discipline algorithm to adjust the phase and frequency of the system clock.

**Slewing** changes the clock rate slightly to correct an offset without jumping to a new instant. A **step** sets the wall clock directly and is commonly reserved for a large offset or initial synchronization, depending on daemon policy. The exact threshold and decision depend on the implementation and configuration; there is no single rule for every Linux host.

A step can make two wall-clock readings go backward or make log timestamps non-monotonic. That is why timeouts should use a monotonic clock, while event timestamps should be interpreted with synchronization uncertainty in mind. NTP disciplines a physical clock; it does not create a logical clock, prove causal order, or replace version numbers and consensus protocols in distributed systems.

## What does NTS protect?

NTP commonly runs over UDP, and timestamp arithmetic alone does not prove that a response came from a trustworthy server. An on-path attacker may forge or alter packets; even without changing their contents, the attacker can delay requests and responses asymmetrically and bias the estimate.

**Network Time Security (NTS)** adds cryptographic authentication to client/server operation:

1. The client uses NTS-KE to open a TLS connection to a key-establishment server, commonly on TCP port **4460**.
2. The peers authenticate using certificates, negotiate algorithms, and the client receives cookies and the required key material.
3. The client sends an NTP request, commonly over UDP port **123**, with NTS extension fields; the server uses the cookie to validate the request and produce an authenticated response.

NTS protects server identity, integrity, replay resistance, and request/response binding according to the protocol. Basic time data need not be encrypted. NTS cannot prove that the server's time is correct, prevent packets from being dropped or delayed, or fix path asymmetry. If NTS negotiation fails, automatically falling back to unauthenticated NTP can enable NTS stripping; fallback policy should be explicit.

## Troubleshoot synchronization

| Symptom | Check | How to interpret it |
| --- | --- | --- |
| Not synchronized | Daemon state, source reachability, UDP/123, routes, and DNS | An open port does not prove a valid reply arrived or that a source was selected |
| Synchronized but offset is high | Offset, root delay/dispersion, jitter, selected source, and network location | A low-delay but wrong source can still report the wrong time; compare diverse sources |
| Clock jumps or logs are hard to order | Whether the daemon stepped the clock and whether the application uses wall or monotonic time | Check which clock the timer, log agent, and application API use |
| Machines agree with each other but not UTC | Upstream sources, leap-smear policy, and leap configuration | Machines using the same smear can agree internally but differ from UTC during the smear window |

On Linux, start with **timedatectl status** to inspect system synchronization. With chrony, **chronyc tracking** reports overall clock state and **chronyc sources -v** lists sources and the daemon's assessment. With ntpd, **ntpq -pn** shows configured peers and selection status. The commands differ because the daemons differ; read the documentation for the implementation actually running instead of mixing fields between them.

Trace the chain: which daemon manages the clock, which sources are reachable, which source is selected, what the offset and dispersion are, whether NTS or another authentication method is used, whether the machines share a leap policy, and whether the application uses wall or monotonic time. NTP does not fix a timezone, timestamps already written incorrectly, or application logic that assumes the clock can never be adjusted.

## Check your understanding

**What does a positive offset mean under this note's convention?** The server is estimated to be ahead of the client.

**Why does a low round-trip delay not prove the offset is right?** The two path directions can be asymmetric, and the server or reference can also be wrong.

**Is stratum 1 guaranteed to be more accurate than stratum 2?** No. Stratum is logical distance, not an accuracy certificate.

**Why does NTP use multiple sources instead of trusting the lowest-stratum server?** Multiple sources can be compared to detect a peer that clearly disagrees; one source cannot confirm itself.

**Can NTS stop an attacker from delaying packets?** No. NTS authenticates packets but cannot make the network deliver them on time or balance the two path delays.

**Does changing the timezone change the UTC sent by an NTP server?** No. Timezone converts an instant for display; it is not the clock offset between client and server.

## Continue reading

- [NTPv4: Protocol and Algorithms Specification](https://www.rfc-editor.org/rfc/rfc5905.html): packet format, clock filter, selection/clustering/combining, and clock discipline.
- [NTP Best Current Practices](https://www.rfc-editor.org/rfc/rfc8633.html): source diversity, secure operations, and leap-second policy.
- [Network Time Security](https://www.rfc-editor.org/rfc/rfc8915.html): NTS-KE and authenticated extension fields for NTP.

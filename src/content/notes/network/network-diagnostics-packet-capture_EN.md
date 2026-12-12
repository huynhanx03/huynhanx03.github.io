---
title: "Network Troubleshooting: From Routes to Packet Captures"
category: "Network"
tags: ["network", "diagnostics", "tcpdump", "troubleshooting"]
description: "Use hypotheses and observations at each layer to distinguish DNS, routing, firewall, TCP, and application failures."
updated: 2026-10-28
translationKey: "network/network-diagnostics-packet-capture"
---

“I cannot reach the server” could mean incorrect DNS, a missing route, a firewall drop, a TCP port that is not listening, a TLS certificate error, or an application returning 500. Effective troubleshooting starts by reproducing the problem and identifying the layer instead of trying random changes.

## Work from nearby layers outward

1. Check interface, link, and address: `ip link`, `ip addr`.
2. Check the route and next hop to a specific address: `ip route get 198.51.100.20`.
3. Check neighbor resolution: `ip neigh`.
4. Query DNS separately and compare the result with the expected IP.
5. Try a TCP connection to the host and port, according to policy.
6. Inspect the TLS handshake and application response.
7. Compare captures at the client and server when you need to know where packets stop.

Ping is useful but is not the only connectivity check; a firewall may block ICMP.

## Sockets and connection state

On Linux, `ss -lntup` shows TCP/UDP sockets and, when permitted, their owning processes; `ss -ti` can show TCP details. `lsof -i` provides another view. A LISTEN entry proves that the kernel has a socket listening on the shown interface and port, not that the application behind it is healthy.

```sh
ss -ltnp                 # TCP listeners, bind addresses, and process when permitted
ss -lunp                 # UDP sockets
ss -tn state established # established TCP connections
lsof -nP -i              # skip reverse DNS and service-name lookups
```

If no process appears, check permissions, network namespaces, and containers before concluding there is no listener. `127.0.0.1:PORT`, `[::1]:PORT`, and `0.0.0.0:PORT` have different scopes; inspect the actual bind address rather than only the port number.

## Use clients to test one boundary at a time

`nc -vz -w 3 HOST PORT` can ask whether a TCP connection completes from the point where the command runs. It does not verify the application protocol, TLS, login, or authorization. UDP has no handshake; sending with `nc -u` and seeing no reply does not prove that the server or firewall is broken.

`curl -v --connect-timeout 5 https://HOST/` shows the DNS, TCP, TLS, and HTTP steps visible to the client. Headers, cookies, URLs, or traces may contain secrets; use test data, filter output, and redact it before sharing. Do not send real payloads without understanding whether the operation can change data.

Nmap can inspect ports and the states visible from one vantage point. Scan only hosts or ranges you own or are authorized to assess; a scan from another source may differ because of firewalls, NAT, routes, or policies along the path. `open`, `closed`, and `filtered` describe observed responses, not a complete assessment of application security.

## Packet capture

`tcpdump` captures only what the interface and capture point on that machine can see. A capture filter is applied while traffic is collected; a filter that is too narrow can remove packets needed to understand the sequence. On a switch, a host usually cannot see unicast traffic between two other hosts unless the switch mirrors it through SPAN/TAP. Captures at the client and server answer different questions.

```sh
sudo tcpdump -ni enp1s0 -c 100 'host 198.51.100.20 and (tcp port 443 or port 53)'
sudo tcpdump -ni enp1s0 -w /tmp/connection.pcap 'host 198.51.100.20'
tcpdump -n -r /tmp/connection.pcap
```

`-i` selects an interface, `-n` keeps addresses and ports numeric instead of converting them to names, `-c` stops after the specified packet count, and `-w` writes packets to a file that can later be read with `-r`. `-s` sets the snapshot length, or the number of bytes retained per packet: too small a value can truncate the data you need, while larger snapshots use more buffer space and processing. When capture ends, inspect the `dropped by kernel` count if the platform reports it; a nonzero value means the capture mechanism dropped packets, while zero does not prove every packet was observable. Captures may need elevated permissions and contain sensitive metadata or payloads. Limit interface, filter, duration, snapshot length, and file access; collect only traffic you are authorized to observe.

NIC offload can make a host capture show an outgoing checksum before the hardware has finished calculating it. GSO/TSO may show a large packet at the sender before it is divided into wire frames; GRO may combine received packets into a larger block on the host. Packet boundaries and checksums in a host capture therefore do not always match the traffic on the wire. A switch mirror provides another view. Decide where to capture and synchronize clocks before drawing conclusions.

### Follow a failed TCP handshake from both ends

| Client capture | Server capture | What the observation suggests |
| --- | --- | --- |
| Outgoing SYN is visible | No arriving SYN is visible | The packet may be lost before the server capture point; also rule out the wrong interface/filter or packets dropped by the capture buffer. This does not identify the exact hop. |
| Outgoing SYN, then retransmissions | SYN arrives, but no outgoing SYN-ACK is visible | Check the listener, firewall, and local server handling. A single capture still cannot identify which component caused the failure. |
| Outgoing SYN, no SYN-ACK received | SYN arrives and SYN-ACK leaves | The problem is on the return path or at the client capture point; compare routes, firewalls, and capture counters on both ends. |
| SYN, SYN-ACK, ACK are visible | The same handshake is visible | TCP is established at these observation points. If the request still hangs, move up to TLS, HTTP, and the application. |

If only one side sees an RST, that does not prove the other endpoint's process sent it: a firewall or middlebox may create the reset. Retransmissions can result from loss, delay, reordering, or missing capture packets. Treat these signs as clues for the next measurement, not unique diagnoses.

These are troubleshooting clues, not unique diagnoses.

## Summary

- Troubleshoot layer by layer: link, route, neighbor, DNS, transport, TLS, application.
- `ss`/`lsof` show listeners and sockets; `nc`/`curl` test steps from a client.
- Nmap reports states from one source, so only scan within an authorized scope.
- A packet capture shows one vantage point; filters, capture loss, switches, and capture placement limit visibility.
- Blocked ICMP does not mean all traffic fails.
- Offload and capture location affect packet interpretation.
- Captures may contain sensitive data; manage scope and retention.

## Check your understanding

**Does an outgoing SYN prove the server received it?** No; you need a response or an observation on the server side.

**Does a client seeing a SYN while the server capture does not prove that a firewall dropped it?** No. It may have been lost on a hop, but first check the interface, filter, and whether the capture dropped packets.

**Does an established TCP connection mean an application request succeeded?** No.

**Does Wireshark showing a bad checksum in a host capture prove the packet was corrupted on the wire?** No; offload may mean the capture happened before checksum completion.

## Further reading

Read [Linux Network Services: Sockets, Daemons, and systemd](../linux-network-services-and-sockets/) to connect ports to processes, and [Linux Firewall: nftables, Chains, and Connection State](../linux-firewall-nftables/) to inspect hooks, policy, and conntrack.

## References

- Linux man-pages: [`ss(8)`](https://man7.org/linux/man-pages/man8/ss.8.html), [`tcpdump(8)`](https://man7.org/linux/man-pages/man8/tcpdump.8.html), [`pcap-filter(7)`](https://man7.org/linux/man-pages/man7/pcap-filter.7.html)
- Linux kernel: [Segmentation Offloads](https://docs.kernel.org/networking/segmentation-offloads.html)
- [Wireshark User's Guide: checksum offloading and capture filters](https://www.wireshark.org/docs/wsug_html/)
- [curl manual: `--verbose` and `--trace`](https://curl.se/docs/manpage.html)
- [Nmap Reference Guide](https://nmap.org/book/man.html)

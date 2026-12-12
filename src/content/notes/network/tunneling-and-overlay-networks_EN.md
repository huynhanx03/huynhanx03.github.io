---
title: "Tunneling and Overlay Networks"
category: "Network"
tags: ["network", "tunnel", "overlay", "vpn", "encapsulation"]
description: "Understand how tunnels encapsulate packets or frames, and how overhead, MTU, asymmetric paths, and security boundaries affect their design."
updated: 2026-10-28
sources:
  - title: "WireGuard: a fast, modern, secure VPN tunnel"
    url: "https://www.wireguard.com/"
  - title: "IP Encapsulating Security Payload (ESP) (RFC 4303)"
    url: "https://www.rfc-editor.org/rfc/rfc4303.html"
  - title: "Generic Routing Encapsulation (RFC 2784)"
    url: "https://www.rfc-editor.org/rfc/rfc2784.html"
  - title: "Key and Sequence Number Extensions to GRE (RFC 2890)"
    url: "https://www.rfc-editor.org/rfc/rfc2890.html"
  - title: "Point-to-Point Tunneling Protocol (PPTP) (RFC 2637)"
    url: "https://www.rfc-editor.org/rfc/rfc2637.html"
  - title: "Layer Two Tunneling Protocol (RFC 2661)"
    url: "https://www.rfc-editor.org/rfc/rfc2661.html"
  - title: "Layer Two Tunneling Protocol Version 3 (RFC 3931)"
    url: "https://www.rfc-editor.org/rfc/rfc3931.html"
  - title: "Securing L2TP using IPsec (RFC 3193)"
    url: "https://www.rfc-editor.org/rfc/rfc3193.html"
  - title: "Configure VPN protocols in Routing and Remote Access"
    url: "https://learn.microsoft.com/en-us/windows-server/remote/remote-access/configure-vpn-protocols"
translationKey: "network/tunneling-and-overlay-networks"
---

A tunnel creates a logical link by encapsulating traffic inside another protocol. For example, an IPv4 packet can be carried inside IPv6, or an Ethernet frame inside UDP/IP. The tunnel endpoint at the other side removes the wrapper and forwards the original traffic. The underlay network only needs to deliver the outer packet to the remote endpoint, allowing tunnel endpoints to form an **overlay network** without a direct physical connection between every pair of nodes.

## How does a packet travel through a tunnel?

Suppose host A sends an original packet to host B. The tunnel gateway receives it, adds an outer header containing the addresses of the tunnel endpoints, and sends it through the intermediate network. Intermediate routers forward according to the outer header. The gateway at the other end removes the wrapper and continues forwarding the original packet to B.

```text
original packet → add tunnel header → intermediate network → remove header → original packet
```

Encapsulation does not replace routing: the intermediate network still needs to route the outer packet, while the tunnel endpoint needs to know where to forward the inner packet. Depending on the tunnel, its payload may be a layer 3 IP packet or a layer 2 frame. That determines which traffic types it can carry and whether it can extend a link or its broadcast scope.

GRE illustrates general-purpose encapsulation: its header identifies the inner protocol, while extensions can add a key or sequence number. For current VPN deployments, IPsec ESP can protect packets in tunnel mode; WireGuard encapsulates IP over UDP and authenticates and encrypts traffic between configured peers. GRE and IP-in-IP only add an encapsulation layer; they do not authenticate or encrypt by themselves. Choose a tunnel based on peer identity, confidentiality, routing, NAT, and MTU requirements; these mechanisms are not interchangeable.

## How do GRE, L2TP, and PPTP differ?

GRE places a header between the outer header and the payload. Its **Protocol Type** identifies the inner payload. For GRE over IPv4, IP protocol number 47 carries the GRE packet; this is an IP protocol number, not a TCP or UDP port. The base header can include a checksum, while extensions can add a 32-bit **Key** to identify a logical flow and a 32-bit **Sequence Number** to check ordering. The key is a flow label, not a secret key. The sequence field can help identify out-of-order packets, but GRE does not retransmit lost payloads, and these fields do not provide authentication or encryption.

L2TP tunnels PPP sessions; L2TPv3 also defines how to carry multiple layer 2 connections between IP nodes. L2TP itself does not encrypt the data. In an L2TP/IPsec setup, IPsec provides the protection while L2TP handles encapsulation and session control.

PPTP also carries PPP over IP, but uses a GRE version 1 variant. It separates a control channel over TCP port 1723 from a GRE data channel; the data header includes a Call ID, payload length, and sequence/acknowledgment fields where present. Its acknowledgment supports rate control and transmission feedback; it does not mean user payload is retransmitted like TCP. Microsoft's current documentation says new Windows Server 2025 RRAS setups do not accept PPTP/L2TP by default, while existing configurations and earlier releases retain their own behavior. Microsoft does not recommend these protocols because of their lack of security features. This context helps identify the protocols; it is not a recommendation for a new VPN deployment.

## A tunnel does not secure traffic by itself

Encapsulation only creates a logical transport path. A network observer may still see the outer endpoints, packet sizes, timing, and traffic volume. Without encryption and authentication, packets may be read or injected, depending on the mechanism and the attacker's position. When security is required, use a suitable protocol that authenticates peers and protects integrity and confidentiality, such as IPsec or TLS at the application layer. Endpoint authentication and key protection matter as much as algorithm selection.

Tunnel endpoints are part of the trust boundary. An attacker may target their resource limits or peer configuration, compromise keys or certificates, or try to inject unauthorized traffic into the inner network. Define which peers may establish tunnels, which traffic may pass, and how endpoint resources are logged and limited.

## Overhead and MTU

The outer header consumes space in each packet, reducing the maximum payload that can travel without exceeding the path's MTU. Nested tunnels, encryption, UDP encapsulation, and extra tags can add more overhead. If an endpoint still sends packets larger than the Path MTU, they may be fragmented or dropped. Small application messages may work while file transfers or larger handshakes stall. Accounting for MTU and MSS, and allowing the ICMP messages needed by Path MTU Discovery, is part of the design rather than a final tuning step.

## Asymmetry and endpoint configuration

The two ends of a tunnel may traverse different physical paths. Even a logically symmetric tunnel does not guarantee the same latency, bandwidth, or Path MTU in both directions. A one-way link may not support a link protocol that requires exchanges in both directions. One workaround is to carry the return traffic through a tunnel over another network; this hides the asymmetry from upper layers, but does not remove the delay or bandwidth limits.

Both endpoints need compatible addresses, payload types, routes, policies, and authentication mechanisms. Automatic configuration reduces manual work but does not remove dependencies on NAT, firewalls, DNS, or interoperability. Before deployment, verify bidirectional routes, effective MTU after encapsulation, firewall policy, peer identity, key lifecycle, and the update policy of the selected implementation.

## Summary

- A tunnel encapsulates packets or frames to create a logical link across an intermediate network.
- Tunnels can form overlays, but routing is needed in both the outer and inner networks.
- Encapsulation does not provide encryption or authentication on its own.
- Added headers reduce usable payload and affect Path MTU.
- Endpoints, policies, peer configuration, and bidirectional paths are all part of tunnel design.

## Check your understanding

**Does an active tunnel mean its payload is encrypted?** No. Check whether a separate security protocol is in use.

**Is the NIC's MTU also the usable MTU inside a tunnel?** No. Tunnel headers reduce the remaining payload size.

**Do packets necessarily take the same path in both directions?** No. Routing, latency, and Path MTU may be asymmetric.

## Further reading

See [IPsec: IKE, ESP, and transport/tunnel modes](/en/notes/network/ipsec-ike-esp-modes/) for an authenticated suite that protects packets. See [MTU and fragmentation](/en/notes/network/ethernet-wifi-switching-mtu/) and [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/) to investigate dropped packets.

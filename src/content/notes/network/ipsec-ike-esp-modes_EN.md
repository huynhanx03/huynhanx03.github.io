---
title: "IPsec: IKE, ESP, and transport or tunnel mode"
category: "Network"
tags: ["network", "ipsec", "ikev2", "esp", "vpn"]
description: "Follow a Security Association from IKEv2 to an ESP packet, and understand modes, key lifetimes, and NAT traversal."
sources:
  - title: "Internet Key Exchange Protocol Version 2 (IKEv2) (RFC 7296)"
    url: "https://www.rfc-editor.org/rfc/rfc7296.html"
  - title: "Algorithm Implementation Requirements and Usage Guidance for IKEv2 (RFC 8247)"
    url: "https://www.rfc-editor.org/rfc/rfc8247.html"
  - title: "Minimal IP Encapsulating Security Payload (ESP) (RFC 9333)"
    url: "https://www.rfc-editor.org/rfc/rfc9333.html"
  - title: "IP Encapsulating Security Payload (ESP) (RFC 4303)"
    url: "https://www.rfc-editor.org/rfc/rfc4303.html"
  - title: "IP Authentication Header (AH) (RFC 4302)"
    url: "https://www.rfc-editor.org/rfc/rfc4302.html"
  - title: "Security Architecture for the Internet Protocol (RFC 4301)"
    url: "https://www.rfc-editor.org/rfc/rfc4301.html"
  - title: "IPsec-Network Address Translator Compatibility Requirements (RFC 3715)"
    url: "https://www.rfc-editor.org/rfc/rfc3715.html"
  - title: "Cryptographic Algorithm Guidance for ESP and AH (RFC 8221)"
    url: "https://www.rfc-editor.org/rfc/rfc8221.html"
  - title: "Deprecation of IKEv1 and Obsoleted Algorithms (RFC 9395)"
    url: "https://www.rfc-editor.org/rfc/rfc9395.html"
  - title: "IKEv2 Parameters (IANA)"
    url: "https://www.iana.org/assignments/ikev2-parameters/ikev2-parameters.xhtml"
updated: 2026-10-29
translationKey: "network/ipsec-ike-esp-modes"
---

IPsec is a suite of protocols and policies for protecting IP packets. IKEv2 authenticates peers, negotiates parameters, and creates Security Associations (SAs); ESP applies protection to packets. An SA holds an SPI, algorithms, keys, lifetime, replay window, and processing direction. Inbound and outbound SAs are usually separate.

Each ESP SA protects traffic in one direction; bidirectional protection usually needs a pair. An IKE SA is bidirectional control state for managing CHILD_SAs, so it differs from an ESP SA ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296.html#section-1)). An endpoint can be a host or a security gateway. Policy does not have to protect every packet: the Security Policy Database (SPD) decides whether a packet is bypassed, discarded, or protected; the Security Association Database (SAD) stores SA state; and the Peer Authorization Database (PAD) maps peers to permitted authentication methods. Traffic selectors such as addresses, protocol, and port help determine which packets belong to a policy or SA.

## IKEv2

IKEv2 authenticates peers, negotiates policies and algorithms, and derives keys for CHILD_SAs. Authentication can use certificates or a pre-shared key. Rekeying creates new keys before a lifetime expires; an incorrect identity or mode can leave a tunnel working in only one direction or cause traffic not to match policy.

In the initial exchange, `IKE_SA_INIT` negotiates a suite and exchanges nonces and key shares; `IKE_AUTH` authenticates both identities and establishes the first CHILD_SA. Later, `CREATE_CHILD_SA` can create or rekey an SA, while `INFORMATIONAL` carries status or deletes an SA. Message IDs pair requests with responses and help detect replay. Both peers must agree on proposals for the IKE and ESP SAs; when configuring them, check currently supported transforms, peer authentication, rekeying, and anti-replay against [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247.html) and the [current IANA registry](https://www.iana.org/assignments/ikev2-parameters/ikev2-parameters.xhtml).

## AH: authenticate packets without encryption

The Authentication Header (AH) provides integrity, data-origin authentication under the SA, and optional anti-replay; it does not hide the content. Unlike ESP transport mode, AH can also protect selected IP-header fields that do not change in transit. Fields that routers may modify are handled by their own rules rather than being assumed constant. NAT commonly changes IP addresses covered by AH, making AH difficult to use through address translators. In many cases ESP can provide integrity without confidentiality, so deployments often choose ESP; AH is useful only when policy needs header-authentication coverage ESP does not provide ([RFC 4301](https://www.rfc-editor.org/rfc/rfc4301.html), [RFC 4302](https://www.rfc-editor.org/rfc/rfc4302.html), [RFC 3715](https://www.rfc-editor.org/rfc/rfc3715.html)).

## ESP

ESP can provide encryption, integrity/authentication, or both; the actual service depends on the transforms the peers negotiate. When confidentiality and tamper detection are needed, use authenticated encryption (AEAD) or an encryption transform combined with suitable integrity protection. Encryption without authentication is dangerous: with some malleable ciphers, changing ciphertext can cause a predictable change in part of the plaintext.

In the book's tunnel-mode example, an attacker alters ESP ciphertext. After decryption, the IHL (*Internet Header Length*) field in the inner IPv4 header may have a different value; the parser processes the malformed header and produces an ICMP response. If the attacker can observe that response, it may become a side channel that reveals something about the data. This does not mean every bit flip produces that exact result; the lesson is that the receiver must verify integrity/authentication before passing plaintext to a parser. Choose modern transforms and appropriate policy rather than relying on ciphertext secrecy. RFC 8221 gives ESP/AH algorithm requirement levels; RFC 9395 updates the list by deprecating IKEv1 and algorithms that should no longer be used. Check the IANA registry and peer compatibility during deployment ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303.html), [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221.html), [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395.html), [RFC 9333](https://www.rfc-editor.org/rfc/rfc9333.html)).

Transport mode keeps the existing outer IP header for the endpoints and protects the payload. Tunnel mode wraps the entire original IP packet in a new packet, which suits gateway-to-gateway or remote-access links.

ESP carries an SPI and sequence number; the receiver uses an anti-replay window to reject duplicates or packets that arrive too late under policy. Integrity/authentication protects the sequence number from arbitrary modification. Tunnel mode hides the inner IP contents and header, but the outer header, packet size, and timing can still reveal metadata ([RFC 9333](https://www.rfc-editor.org/rfc/rfc9333.html)).

Tunnel mode adds a header and lowers the usable MTU; account for the overhead and check path MTU to avoid black holes caused by fragmentation or oversized packets.

## NAT traversal and replay

ESP has no TCP/UDP port for ordinary NAT demultiplexing. IKE NAT detection can wrap IKE and ESP in UDP, commonly using port 4500. Traffic selectors, routes, and policies still need to match the addresses after the gateway; NAT-T does not make every topology compatible. ESP sequence numbers and the configured anti-replay window protect against replay. Tunnel headers also add overhead, so check the path MTU.

## Summary

- IKEv2 negotiates and authenticates; ESP carries protected traffic.
- AH authenticates selected IP-header fields and payload but does not encrypt; NAT may make AH fail.
- An SA has direction, state, lifetime, algorithms, and keys.
- Transport mode protects the payload; tunnel mode wraps the original packet.
- NAT-T encapsulates ESP in UDP when needed.
- Check tunnel MTU, routes, policy, and rekey behavior together.

## Check your understanding

**Does an established IKE tunnel mean every route is protected?** No. Policy, selectors, or routes may not match.

**Does ESP always encrypt?** Its service depends on the selected configuration.

**Does an IPsec tunnel have no effect on MTU?** It does; headers add overhead.

**Why is encrypting the inner IP packet not enough by itself?** If the ciphertext is not authenticated, tampering may affect plaintext after decryption. The receiver must check integrity/authentication before its parser processes the inner packet.

## Read next

802.1X/EAP controls link access; IPsec protects packets along a path.

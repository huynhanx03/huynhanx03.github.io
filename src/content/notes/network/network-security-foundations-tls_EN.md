---
title: "Network security foundations and TLS"
category: "Network"
tags: ["network", "security", "tls", "cryptography"]
description: "Distinguish confidentiality, integrity, and authentication, and follow how TLS protects an application connection."
sources:
  - title: "DNS Queries over HTTPS (RFC 8484)"
    url: "https://www.rfc-editor.org/rfc/rfc8484.html"
  - title: "TLS Encrypted Client Hello (RFC 9849)"
    url: "https://www.rfc-editor.org/rfc/rfc9849.html"
  - title: "The Transport Layer Security (TLS) Protocol Version 1.3 (RFC 9846)"
    url: "https://www.rfc-editor.org/rfc/rfc9846.html"
  - title: "New Protocols Using TLS Must Require TLS 1.3 (RFC 9852)"
    url: "https://www.rfc-editor.org/rfc/rfc9852.html"
  - title: "Prohibiting SSL 2.0 (RFC 6176)"
    url: "https://www.rfc-editor.org/rfc/rfc6176.html"
  - title: "Deprecating TLS 1.0 and TLS 1.1 (RFC 8996)"
    url: "https://www.rfc-editor.org/rfc/rfc8996.html"
  - title: "TLS Renegotiation Indication Extension (RFC 5746)"
    url: "https://www.rfc-editor.org/rfc/rfc5746.html"
  - title: "Encrypt-then-MAC for TLS and DTLS (RFC 7366)"
    url: "https://www.rfc-editor.org/rfc/rfc7366.html"
  - title: "Secure Use of TLS and DTLS (RFC 9325)"
    url: "https://www.rfc-editor.org/rfc/rfc9325.html"
  - title: "Network Ingress Filtering (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "Enhanced Feasible-Path uRPF (BCP 84 / RFC 8704)"
    url: "https://www.rfc-editor.org/rfc/rfc8704.html"
  - title: "stunnel Manual and Authentication Guide"
    url: "https://www.stunnel.org/manual.html"
  - title: "stunnel Authentication"
    url: "https://www.stunnel.org/auth.html"
updated: 2026-10-29
translationKey: "network/network-security-foundations-tls"
---

Network security is not a single property. A protocol may encrypt data but fail to authenticate the correct peer, or authenticate a peer without protecting data after the session ends. Before choosing a technology, identify the attacker, assets to protect, and trust boundaries.

## Three basic goals

- **Confidentiality:** outsiders cannot read the content.
- **Integrity:** unauthorized changes are detected.
- **Authentication:** identify a peer, key, or data source under a policy.

The classic CIA triad means confidentiality, integrity, and availability. Authentication, authorization, non-repudiation, and auditability are related properties but are not the same as CIA. Encryption, for example, can keep content secret without proving that the recipient is authorized to use it; a signature can bind a message to a key without keeping a service available.

When analyzing a threat model, distinguish passive and active attacks. Eavesdropping can reveal unencrypted content. Even with correctly encrypted payloads, traffic analysis can still reveal correspondents, timing, or sizes. Modifying, deleting, reordering, or replaying messages are active attacks; DoS targets availability. Encryption reduces some risks, but does not hide all metadata, prevent every replay if the protocol lacks freshness, or stop flooding.

## Security at different layers

Link-layer protection covers one hop; network-layer protection such as IPsec can protect between hosts or gateways; TLS protects a connection between processes/TLS endpoints; DNSSEC authenticates DNS data through a hierarchy; DKIM signs selected email content for a sending domain. Choose a layer based on the trust boundary: when a proxy or VPN gateway decrypts/terminates protection and forwards traffic, the next segment may need separate protection.

Symmetric encryption uses the same secret to encrypt and decrypt; public-key cryptography supports key agreement and signatures but has greater cost. A hash detects changes but does not authenticate if an attacker can replace the hash too; a MAC uses a shared secret; a digital signature ties data to a private key trusted by the verifier.

## Reduce the exposed service surface

Every listener adds a program, configuration, and authentication path that needs protection. Disable services you do not use; restrict the remaining ones by interface, source, and firewall; use least-privilege accounts; keep the operating system and public-facing packages within their security-support period; and monitor logs and alerts. A firewall reduces reachability, but it does not patch a vulnerability in a service that it permits.

Incidents can lead to compromise, denial of service, or malware; each needs different controls. Telnet and rlogin send sessions without encryption; ordinary FTP logins can also expose credentials. Do not use a protocol that sends passwords in cleartext over an untrusted network; use SSH/SFTP or a correctly configured option that encrypts traffic and authenticates the endpoint. SSH protects an administrative session when the client verifies the correct host key; TLS protects a connection to the intended endpoint when the certificate is validated. Encryption does not prevent application exploits, compromised endpoints, or floods that exhaust resources. Linux can run malware too: install packages from trusted sources and update them through a controlled process.

Port checks with Nmap are appropriate only within a scope you own or are authorized to assess. Results describe what the scan source can see through routes and firewalls at that time; they do not prove an application is vulnerability-free. See [packet-capture troubleshooting](../network-diagnostics-packet-capture/) and [Linux network services](../linux-network-services-and-sockets/) to identify listeners and the policies protecting them.

## TLS handshake at a high level

In TLS 1.3, the peers negotiate a key share and algorithms; the certificate and `CertificateVerify` authenticate the server, while `Finished` confirms the handshake transcript. After deriving traffic keys, the record protocol protects application data. Resumption can use a PSK; 0-RTT permits early data but brings replay risk and does not provide full forward secrecy. The current specification is [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html); [RFC 9852](https://www.rfc-editor.org/rfc/rfc9852.html) requires new protocols using TLS to require TLS 1.3. TLS does not hide the destination IP, packet sizes, or timing. DoH encrypts DNS exchanges between a client and resolver; ECH can hide the true SNI hostname from on-path observers when deployed correctly, but still exposes the destination IP and some metadata ([RFC 8484](https://www.rfc-editor.org/rfc/rfc8484.html), [RFC 9849](https://www.rfc-editor.org/rfc/rfc9849.html)).

### When negotiation and error handling create a side channel

An attacker does not always need to break the encryption algorithm. Sometimes it is enough to make both endpoints choose a weaker option than expected or to observe a small difference in how an endpoint reports an error.

| Attack pattern | What the attacker changes or observes | Lesson and current boundary |
| --- | --- | --- |
| Version/cipher downgrade | An attacker between the peers interferes with negotiation so both peers believe the other supports only a weaker option. The book illustrates this with SSL 2.0; that is a historical example. | SSL 2.0 must not be negotiated; RFC 9846 also forbids versions below TLS 1.2. TLS 1.3 has a downgrade sentinel in `ServerHello.random`; clients need to check the marker as specified by RFC 9846. Do not turn the old behavior into advice to enable a weak fallback. |
| CBC padding oracle | If endpoint processing of decryption, padding, and MAC leaks a difference through alerts or timing, an attacker can alter ciphertext and query repeatedly. Each response may reveal little, but a sequence can help recover plaintext. | TLS 1.3 uses AEAD. Current guidance prefers AEAD for TLS 1.2; CBC should not be negotiated unless both peers negotiate Encrypt-then-MAC under RFC 7366. Endpoints should not expose a distinguishable oracle through their responses. |
| Prefix injection through renegotiation | An attacker sends data on its own TLS connection, then splices a renegotiation handshake started by a real client onto the same connection. If the server does not bind the handshakes together, it can mistake the attacker's prefix for client data. | RFC 5746 binds renegotiation to the preceding connection with `renegotiation_info`; TLS 1.3 removes renegotiation. TLS 1.2 implementations must support secure renegotiation under RFC 9325. |

These examples show that a protocol must protect algorithm selection, handshake state, and error handling. A sound cipher does not help if an attacker can force a weaker suite, if ciphertext is used before authentication, or if two sessions are joined under the wrong identity.

Section 18.12 broadens the meaning of an attack beyond a code bug: an attacker may exploit a weak algorithm, a key that is too short or guessable, an unsafe combination of components, or a side channel that leaks information. The book mentions VENONA as a historical example of cryptanalysis. When reading a case, trace four questions: what can the attacker observe or change; what condition makes the system leak; which security property is lost; and what mechanism actually blocks that path? This keeps us from treating “uses a strong algorithm” as equivalent to “the whole protocol is secure.”

The source address in an IP header does not prove who sent a packet. It helps the network route a reply, but a host can put another host's address in the header. A service that trusts an IP address without authenticating its peer can therefore confuse a forged address with a real identity.

### Follow a spoofed packet across an ISP boundary

Assume an ISP assigns `198.51.100.0/24` to customer network A. A compromised host in A sends a TCP SYN to server `203.0.113.80`, but puts `192.0.2.9` in the IP source field. These addresses are reserved for documentation; they show the prefix and path relationships only.

| Observation point | What the router sees | Result |
| --- | --- | --- |
| Packet from A enters the ISP | The packet claims `source = 192.0.2.9`, `destination = 203.0.113.80` | The source address is a claim in the header; by itself, it does not prove which host created the packet. |
| ISP customer-facing interface | This interface is permitted to receive sources from `198.51.100.0/24` only | The ingress filter compares the source prefix with the valid range on this interface. Since `192.0.2.9` is outside it, the ISP drops the packet before forwarding it. |
| If the network edge does not filter | The server receives a SYN with the forged source | The server may send a SYN-ACK to the forged address and hold resources while waiting for a reply; on a real routed path, the third party may also receive unwanted traffic. The attacker obscures the source, but the packet does not prove it came from the address owner. |

This is the goal of **source-address validation** at a network edge. BCP 38 describes permitting only source prefixes that are valid for the network connected to that interface. It blocks spoofing *outside* the permitted prefixes; it does not authenticate every device, stop a compromised host from using a valid address in its prefix, or stop floods that use valid sources.

uRPF is one way to validate a source against routing information and the interface on which a packet arrived. Strict uRPF may drop legitimate packets when the best return route uses a different interface; asymmetric or multihomed networks need to account for this. Feasible-path variants are more flexible. RFC 8704 describes enhanced feasible-path uRPF, which can accept a broader set of valid paths when prefixes with the same origin AS are learned on multiple interfaces. The result still depends on topology, vetted routing data, and deployment policy; no single uRPF mode fits every network.

### Prefix filtering does not authenticate identity

If an attacker puts an address *inside* `198.51.100.0/24` in the packet, the ISP's filter may allow it because the source is valid for network A. The filter validates whether a prefix is plausible at a network boundary; it does not identify the user, process, or device that sent the packet. TLS answers a different question: the client authenticates an endpoint under certificate policy and protects data on a TLS connection. Using both layers can reduce different risks, but neither replaces the other.

A certificate binds a public key to an identity through a CA chain and hostname. The client must validate the chain, validity period, hostname, and policy. Accepting every certificate or disabling verification defeats protection against man-in-the-middle attacks.

## Keys, nonces, and forward secrecy

Ephemeral Diffie–Hellman can provide forward secrecy in a suitable design: later exposure of a long-term key does not necessarily decrypt previously recorded sessions. Nonces must be unique as required by the cipher; weak random numbers can break security. Do not design your own cipher or protocol.

## Where does TLS stop?

TLS protects one hop from the client to the TLS endpoint. If a proxy or terminator decrypts and forwards plaintext, the next hop needs protection too. TLS does not solve application authorization, injection, compromised endpoints, or insecurely stored secrets.

Figure 5-8 in *Designing Distributed Systems* gives a concrete example: the browser opens HTTPS to Nginx; Nginx terminates TLS and sends HTTP to Varnish and the app. The figure also shows a separate HTTP path from the client to Varnish; that parallel entry point sits outside the TLS hop at Nginx. The edge certificate neither encrypts the later hops nor protects that direct path. If internal infrastructure also needs in-transit protection, each hop needs its own authenticated TLS channel or an equivalent tunnel contract; do not confuse “HTTPS in the browser” with “every internal request is encrypted.” The book’s example reflects its publication-era architecture and configuration. See [service identity, certificates, and protecting data between services](/en/notes/system-design/service-security-identity-and-secrets/) for trust boundaries and certificate management.

A TLS wrapper such as stunnel can add TLS in front of a service that only understands a plaintext protocol. The wrapper becomes the TLS endpoint: the outside segment is encrypted, while the segment from the wrapper to the internal service may still be plaintext. Client mode must validate the server certificate and hostname; encryption without peer authentication can still allow a man-in-the-middle. A wrapper also does not provide user authorization or protect the application from logic bugs.

## Summary

- Confidentiality, integrity, and authentication are distinct goals.
- Hashes, MACs, signatures, and encryption have different semantics.
- TLS authenticates peers under certificate policy and protects data on the connection.
- Disabling certificate validation defeats server authentication.
- TLS protects up to its termination endpoint; it does not replace authorization or application security.

## Check your understanding

**Does HTTPS mean data remains safe after the server decrypts it?** No. TLS protects data in transit; the application must protect it afterward.

**Does a file hash prove authorship?** Not without a trusted MAC or signature and trust anchor.

**Does TLS prevent every man-in-the-middle attack if the client skips verification?** No.

**Can TLS 1.3 connect to a server that supports only TLS 1.2? If so, why check a downgrade marker?** It can connect to a server that only supports TLS 1.2; the marker helps a client detect some cases where a TLS 1.3 server was forced to negotiate a lower version. The client still needs to check the handshake result and its version policy.

**If a TLS 1.2 CBC endpoint reports a padding error faster than a MAC error, is that harmless because the ciphertext was encrypted?** No. An observable difference can become an oracle; use AEAD or negotiated Encrypt-then-MAC, and do not reveal which check failed.

**Can strict uRPF drop a packet that arrives on a backup route even when its source address is valid?** Yes. If the best return route to that source points to a different interface, a strict direction check can produce a false positive. Source-validation policy needs to represent the network's legitimate paths; feasible-path uRPF is one option to configure and evaluate against the topology.

## Read next

IPsec protects traffic at the IP layer; EAP/802.1X controls access to a LAN.

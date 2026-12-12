---
title: "IPsec, EAP, and Network Access Protection"
category: "Network"
tags: ["network", "ipsec", "eap", "vpn", "security"]
description: "Compare Layer 2, Layer 3, and transport protection and understand the roles of IKE, ESP, and 802.1X/EAP."
updated: 2026-10-28
translationKey: "network/ipsec-eap-network-access"
---

TLS commonly protects an application connection; IPsec can protect IP packets according to policy; 802.1X/EAP authenticates a device or user before it joins a LAN. Choose the layer based on where the trust boundary belongs and which systems need to interoperate.

## IPsec and ESP

IPsec uses Security Associations to define algorithms, keys, direction, and protection parameters. IKEv2 authenticates peers, negotiates parameters, and derives keys; ESP protects packets with authenticated encryption under policy. Transport mode keeps the outer IP header; tunnel mode wraps the original IP packet in a new one. NAT traversal can encapsulate IKE/ESP in UDP when a topology requires it.

Transport mode protects the IP payload while retaining the outer header; tunnel mode encapsulates an IP packet in a new one, commonly for a VPN gateway. Tunnel overhead affects MTU and must be considered when configuring the path.

## EAP/802.1X

802.1X controls access to a wired or wireless port; a supplicant (client), authenticator (switch/AP), and authentication server (commonly RADIUS) coordinate. EAP is a framework for authentication methods; EAP-TLS is one method that uses certificates.

An authenticator may simply relay EAP between the supplicant and an AAA backend (pass-through), so it does not need to implement every authentication method itself. EAP messages have request/response and success/failure codes; the EAP method determines credentials, mutual authentication, and whether keys are generated. If a method exports keys, the MSK can provide keying material for the authenticator and link layer. The EMSK must remain at the EAP peer/server and must not be sent to the authenticator ([RFC 5247](https://www.rfc-editor.org/rfc/rfc5247.html#section-1.4)). VLAN, role, or ACL assignment is a separate authorization decision, not just the result of a correct password.

In enterprise Wi-Fi, 802.1X uses EAP to authenticate a device before granting network access. EAP-TLS provides mutual certificate-based authentication; the client must validate the authentication server's certificate and name, while AAA returns the authentication result, keying material, and access policy. EAP-TLS 1.3 improves forward secrecy and peer-identity protection; see [RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html).

After authentication, policy may assign a VLAN or role. On Ethernet, MACsec (IEEE 802.1AE) can encrypt and authenticate frames between peers that establish keys with MKA; 802.1X alone does not encrypt frames. MACsec protects the link, while TLS/IPsec can protect farther trust boundaries ([IEEE 802.1AE](https://1.ieee802.org/security/802-1ae/)).

## VPNs and trust

A VPN creates a tunnel but does not automatically make every internal resource safe. Routing, DNS, authorization, split/full-tunnel policy, key rotation, and trusted endpoint devices are still required. Split tunneling reduces traffic through the gateway but complicates policy and the threat model.

## Summary

- TLS, IPsec, and EAP provide protection at different layers and for different roles.
- IKEv2 negotiates Security Associations; ESP protects IP traffic according to mode.
- 802.1X/EAP controls access to a link or network; it does not replace application TLS.
- VPNs need routing, DNS, and authorization policy in addition to a tunnel.
- Protocol choice depends on NAT, endpoints, key management, and interoperability.

## Check your understanding

**Does a successful VPN connection mean a user may access every subnet?** No; routes, firewalls, and authorization still decide.

**Is EAP a single encryption algorithm?** No; it is a framework with multiple methods.

**Does an IPsec tunnel make TLS unnecessary in every application?** No; end-to-end protection and endpoint trust are different concerns.

## Further reading

DNSSEC and DKIM authenticate DNS and email data at the application or service layer.

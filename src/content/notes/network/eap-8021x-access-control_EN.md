---
title: "802.1X, EAP-TLS, and MACsec: Authenticate and Protect the Link"
category: "Network"
tags: ["network", "802.1x", "eap", "authentication"]
description: "Follow 802.1X/EAP-TLS 1.3 and see when MACsec protects frames on a link."
sources:
  - title: "Extensible Authentication Protocol (RFC 3748)"
    url: "https://www.rfc-editor.org/rfc/rfc3748.html"
  - title: "RADIUS Support for EAP (RFC 3579)"
    url: "https://www.rfc-editor.org/rfc/rfc3579.html"
  - title: "EAP-TLS 1.3 (RFC 9190)"
    url: "https://www.rfc-editor.org/rfc/rfc9190.html"
  - title: "TLS-Based EAP Types for Use with TLS 1.3 (RFC 9427)"
    url: "https://www.rfc-editor.org/rfc/rfc9427.html"
  - title: "EAP Key Management Framework (RFC 5247)"
    url: "https://www.rfc-editor.org/rfc/rfc5247.html"
  - title: "Port-Based Network Access Control (IEEE 802.1X)"
    url: "https://1.ieee802.org/security/802-1x/"
  - title: "MAC Security (IEEE 802.1AE)"
    url: "https://1.ieee802.org/security/802-1ae/"
updated: 2026-10-29
translationKey: "network/eap-8021x-access-control"
---

802.1X controls access to an Ethernet or Wi-Fi port before a device can join the regular network. Keep three roles separate: the **supplicant** runs on the device asking to join; the **authenticator** is the switch or access point that controls the port; and the **authentication server** checks the method and returns a result. The authentication server is often a separate RADIUS host, but some authenticators can run an authentication method locally.

## The EAP framework

EAP is a framework for exchanging an authentication method; EAP itself is neither a cipher nor the final access decision. In EAP-TLS 1.3, a TLS handshake runs inside EAP packets: the server authenticates with a certificate and should require a client certificate. The client must verify both the trust chain and the server name in the certificate's SAN. A valid certificate alone is not enough if it belongs to a different server.

The authenticator can run the EAP method on the switch or access point, or act as a **pass-through**: it carries EAP over EAPOL on the access link and wraps those packets in RADIUS toward a backend server. This lets a switch support EAP methods without implementing each one itself. The book's diagram has three distinct paths: peer ↔ authenticator for EAPOL, authenticator ↔ RADIUS server for backend exchange, and user traffic that is opened only after policy allows it.

### Follow one authentication

| Step | Message or decision | What actually happens |
|---|---|---|
| 1. Start | The authenticator sends `EAP-Request/Identity` or begins directly with a method | The device may return an identity used to route it to a policy or server. This identity has not yet been authenticated by EAP-TLS; do not use it alone to grant access or record a verified identity. |
| 2. Select a method | `Request` and `Response` packets carry the EAP type and method data | `Request` has Code 1 and `Response` has Code 2. The Identifier pairs a response with its outstanding request. If a request is retransmitted after a timeout, it keeps the same Identifier; the peer resends its earlier response instead of processing the request twice. |
| 3. Reach the server | The authenticator processes the method locally or forwards packets to a RADIUS backend | In pass-through mode, EAP-Message attributes in Access-Request/Access-Challenge packets carry EAP between the authenticator and RADIUS. The backend authenticates; the authenticator still controls the port. |
| 4. Authenticate and derive keys | EAP-TLS completes a TLS handshake | Both sides check certificates as required by their roles and derive fresh keying material. TLS 1.3 encrypts most of the handshake after ServerHello; EAP-TLS does not use 0-RTT. Large certificates may need fragmentation across multiple EAP packets. |
| 5. Deliver keys | The EAP method exports keying material to the key-management layer | The method creates MSK/EMSK material for the peer and EAP server. The backend securely transports the material allowed for the lower layer to the authenticator over AAA; EMSK is not delivered to a lower layer. A Secure Association Protocol between peer and authenticator derives or establishes transient session keys to protect the link. |
| 6. Grant access | The method succeeds, then policy decides how to open the port | `EAP-Success` reports method success; it does not grant every permission. The authenticator applies a VLAN, role, ACL, or other policy from configuration/AAA. On Wi-Fi, association/key handshakes also finish installing link keys; on Ethernet, frame encryption requires MACsec to be configured separately. |

EAP proceeds in request–response steps. A retransmitted Request uses the same Identifier; a Response is not retransmitted on its own timer, but the peer resends its previous Response when it receives a duplicate Request. Core EAP does not fragment every method; a method defines its own behavior. EAP-TLS can split a large TLS message across EAP packets, so a long certificate chain may add round trips or hit packet limits in network equipment ([RFC 3748](https://www.rfc-editor.org/rfc/rfc3748.html), [RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html)).

In EAP-TLS 1.3, the initial identity may be used for routing but is not authenticated. An anonymous identity can reduce username exposure; client and server certificates are inside the encrypted TLS portion, though certificate size can still reveal some information. The server sends a protected success indication inside TLS before completing EAP successfully. Do not treat an outer identity or a standalone Success packet as sufficient evidence for every trust decision ([RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html)).

### Each EAP method has its own security limits

EAP is a framework; it does not make every method inside it as strong as EAP-TLS. Some password-based methods may expose authentication data that lets an attacker try dictionary guesses; the exact risk depends on how the method creates challenges, protects the channel, and verifies the server.

For a tunneled method, outer TLS helps only if the peer validates the right certificate and server name. The inner authentication result also needs to be bound to the outer session according to that method's rules. If the peer accepts a fake server or the tunnel does not bind the two authentication layers, an attacker between the peers may relay the exchange and confuse which party was authenticated. This is a threat model to check against a method, not a claim that every current EAP tunnel is vulnerable. EAP-TLS uses certificates on both sides instead of relying on a user password, but still needs trust-chain validation, server-name validation, and an access policy.

## Port state and guest access

Before authentication, a port may allow only EAP and control traffic; after authentication, policy grants access. A guest VLAN or quarantine network handles devices that cannot authenticate. Fail-open versus fail-closed policy affects availability when RADIUS is unavailable.

## Encryption differs from authentication

WPA2/3 link encryption protects radio frames using the association key; in enterprise mode, 802.1X/EAP authenticates the device and supplies keying material. On Ethernet, MACsec (IEEE 802.1AE) can use keys distributed by MKA to encrypt and authenticate frames between authenticated peers. Wired 802.1X alone controls port access; it does not encrypt frames. MACsec protects only the configured link and does not replace end-to-end TLS. Both endpoints must support and enable MACsec ([IEEE 802.1X](https://1.ieee802.org/security/802-1x/), [IEEE 802.1AE](https://1.ieee802.org/security/802-1ae/)).

## Summary

- The supplicant participates in the method; the authenticator controls the port; the EAP server checks identity and method.
- EAP-TLS 1.3 uses certificates; the client must validate both the chain and the server name.
- MSK is carried through AAA to the authenticator; the lower layer uses a secure association to establish traffic keys.
- The initial identity may be unauthenticated; successful authentication still needs policy to decide access.
- Port authentication and link- or application-layer encryption provide different guarantees.

## Check your understanding

**Is EAP a cipher suite?** No.

**Does wired 802.1X always encrypt frames?** No.

**Does a successful EAP exchange grant every user permission?** No; authorization policy determines access.

**Must the authenticator run EAP-TLS itself?** No. It can relay EAP packets to a backend server.

**Can `EAP-Response/Identity` be treated as a verified identity?** No. It may only be used for routing and has not yet been authenticated by the method.

**Does EAP guarantee that a password-based method cannot be dictionary-attacked or exposed to a MITM?** No. EAP is only the framework; check the method, authenticate the tunnel server, and see how the inner authentication is bound to the outer session.

## Further reading

Combine EAP with firewall segmentation and TLS in a zero-trust architecture with multiple policy layers.

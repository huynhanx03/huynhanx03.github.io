---
title: "The TLS 1.3 Handshake and Record Protocol"
category: "Network"
tags: ["network", "tls", "handshake", "https"]
description: "Follow the TLS 1.3 handshake, record protection, and how DTLS 1.3 handles datagram networks."
sources:
  - title: "The Transport Layer Security (TLS) Protocol Version 1.2 (RFC 5246)"
    url: "https://www.rfc-editor.org/rfc/rfc5246.html"
  - title: "The Transport Layer Security (TLS) Protocol Version 1.3 (RFC 9846)"
    url: "https://www.rfc-editor.org/rfc/rfc9846.html"
  - title: "The Datagram Transport Layer Security (DTLS) Protocol Version 1.3 (RFC 9147)"
    url: "https://www.rfc-editor.org/rfc/rfc9147.html"
  - title: "Datagram Transport Layer Security over the Datagram Congestion Control Protocol (RFC 5238)"
    url: "https://www.rfc-editor.org/rfc/rfc5238.html"
  - title: "Recommendations for Secure Use of TLS and DTLS (RFC 9325)"
    url: "https://www.rfc-editor.org/rfc/rfc9325.html"
  - title: "New Protocols Using TLS Must Require TLS 1.3 (RFC 9852)"
    url: "https://www.rfc-editor.org/rfc/rfc9852.html"
  - title: "TLS Certificate Compression (RFC 8879)"
    url: "https://www.rfc-editor.org/rfc/rfc8879.html"
updated: 2026-10-29
translationKey: "network/tls-handshake-record-protocol"
---

TLS 1.3 authenticates a peer, agrees on keys and algorithms, and protects application data in records. The current specification is [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html); RFC 9852 requires new protocols using TLS to require TLS 1.3 ([RFC 9852](https://www.rfc-editor.org/rfc/rfc9852.html)).

## How does a full handshake work?

Follow a certificate-based handshake with a fresh key share. Some messages are optional, so this sequence explains the roles rather than requiring every message in every connection.

| Step | Message | What it does |
|---|---|---|
| 1 | `ClientHello` | The client offers supported versions, AEAD/hash choices, a key share or PSK identity, and extensions such as SNI/ALPN. |
| 2 | `ServerHello` | The server selects parameters and sends a key share or selects a PSK. If no offered key share is suitable, `HelloRetryRequest` asks the client for a new `ClientHello`. |
| 3 | Messages after `ServerHello` | Both sides now have handshake keys, so subsequent messages are encrypted: `EncryptedExtensions`, possibly `CertificateRequest`, then certificate and authentication data. |
| 4 | `Certificate` and `CertificateVerify` | The certificate carries a public key and chain; `CertificateVerify` proves possession of the corresponding private key and signs the handshake transcript. The client still checks the chain, server name, and policy. |
| 5 | `Finished` | A MAC over the transcript confirms that the sender has completed its side of the handshake and holds the right keys. The client processes protected application data from the server only after verifying the server's `Finished`; client authentication, if used, is a separate boundary. |

Certificate-based client authentication appears only when requested by the server. In a PSK handshake, the PSK authenticates the peer in its own way, so `Certificate` and `CertificateVerify` may be absent. Combining a PSK with a fresh key share can provide forward secrecy; PSK-only does not. The TLS 1.3 core also allows extensions to define KEM-based key exchange; the available groups depend on the profile and support at both endpoints ([RFC 9846, Section 2](https://www.rfc-editor.org/rfc/rfc9846.html#section-2)).

When using a key share for asymmetric key establishment, clients and servers must not reuse that share in another connection. This separates “session resumption” from “reusing an ephemeral key”: a ticket PSK may be used to resume under its own rules, while a fresh key share can be combined with a PSK to add forward secrecy ([RFC 9846, Section 4.3.8](https://www.rfc-editor.org/rfc/rfc9846.html#section-4.3.8)).

After sending its own `Finished`, a server may send application data before it receives the client's `Certificate`, `CertificateVerify`, or `Finished`. The client has authenticated the server, but the server has not authenticated the client. That data therefore proves neither the client's identity nor its authorization; the server application must wait for client authentication to complete before granting certificate-based privileges. A client sends normal 1-RTT application data only after its own `Finished`; 0-RTT is the separate exception described below ([RFC 9846, Section 2](https://www.rfc-editor.org/rfc/rfc9846.html#section-2)).

## Reading TLS 1.2 traces in a packet capture

The handshake figure in *TCP/IP Illustrated* describes TLS 1.2. It remains useful when reading captures, but its message order differs from TLS 1.3. In a certificate-based full handshake, the client sends `ClientHello`; the server commonly replies with `ServerHello`, `Certificate`, an optional `ServerKeyExchange` depending on the cipher suite, an optional `CertificateRequest`, and then `ServerHelloDone`. The client sends a certificate if requested, then `ClientKeyExchange`, may prove possession of its private key with `CertificateVerify`, and sends `ChangeCipherSpec` followed by `Finished`. The server also sends `ChangeCipherSpec` and `Finished`; application data can begin after both sides verify Finished.

Figures 18-31–18-35 show a specific TLS 1.2 trace, not a cipher configuration to copy. TLS 1.2 `ClientHello.random` contains a 32-bit Unix-time field plus 28 random bytes; that timestamp belongs to the TLS 1.2 structure, not the TLS 1.3 description of `Random`, and should not be treated as a trustworthy clock. `CertificateRequest` can list certificate types, signature-algorithm pairs, and acceptable CAs to help the client select a certificate; the request itself does not authenticate the client. `CertificateVerify` proves that the client holds the private key and signs the handshake messages exchanged from `ClientHello` up to, but not including, that message, binding the proof to this handshake. The CA signature on the certificate establishes a different binding: the CA signed the association between a public key and an identity under its policy ([RFC 5246, Sections 7.4.1.2, 7.4.4, and 7.4.8](https://www.rfc-editor.org/rfc/rfc5246.html)).

In TLS 1.2, `ChangeCipherSpec` is a separate message, not a message in the Handshake protocol: it switches the record layer to the negotiated keys and algorithms. `Finished` is the first handshake message protected with those new parameters and verifies the transcript. They answer different questions: “which keys apply from here?” and “did both peers complete the same handshake?” The `ServerKeyExchange`/`ClientKeyExchange` pair also belongs to TLS 1.2's key-exchange model; exact names and contents depend on the cipher suite.

TLS 1.2 can resume a stored session with an abbreviated handshake: the peers exchange `ClientHello`/`ServerHello`, then proceed directly to `ChangeCipherSpec` and `Finished` in each direction without repeating the full certificate/key exchange. This differs from TLS 1.3 resumption with a PSK ticket; a missing message alone is not enough to identify the negotiated version in a capture.

To distinguish the versions, TLS 1.3 does not use `ServerHelloDone` or `ClientKeyExchange`; with (EC)DHE, key shares appear in `ClientHello`/`ServerHello`, while PSK-only handshakes may have no fresh key share. TLS 1.3 encrypts handshake messages after `ServerHello`. A compatibility `ChangeCipherSpec` may appear in a TLS 1.3 capture, but it does not switch cipher state as it does in TLS 1.2. Read version negotiation with the whole exchange rather than identifying the version from one message name. TLS 1.2 is included here for protocol-trace literacy; new configurations should follow current security guidance in [RFC 9325](https://www.rfc-editor.org/rfc/rfc9325.html).

## Resumption and 0-RTT

After a handshake, the server may send a `NewSessionTicket`. The client uses a ticket-derived PSK on a later connection to reduce handshake work; it still verifies `Finished` in the new connection. If the PSK is combined with a fresh key share, the resumed connection gains forward secrecy.

0-RTT lets a client send some application data in the first flight of a resumed connection. That data is encrypted with a PSK-derived key before the server participates in the new handshake, so it has no forward secrecy and can be replayed across connections. Enable it only when the application protocol defines how to handle replay safely; a TLS library cannot know whether repeating an operation is safe. A server may reject early data, and the application must decide whether to send it again after the handshake ([RFC 9846, Section 2.3](https://www.rfc-editor.org/rfc/rfc9846.html#section-2.3), [Section 8](https://www.rfc-editor.org/rfc/rfc9846.html#section-8)).

## Records turn bytes into protected data

The record layer splits or coalesces handshake messages and application data into records; each alert must fit in exactly one record and cannot be split or coalesced with another alert. The basic plaintext-fragment limit is 16 KiB. Before protection is enabled, a record's type and content are visible on the wire. In TLS 1.3 after protection starts, the outer header still exposes `application_data`, the compatibility version, and the length; the AEAD-protected portion has the form `content || inner_content_type || padding`. The content may be an encrypted handshake message such as `Certificate` or `Finished`, an alert, or application data—not only application bytes. The receiver decrypts the record and reads `inner_content_type` to decide how to parse the content; the outer header is authenticated as AEAD associated data. A capture therefore still reveals record sizes and timing, but not the inner message type or protected content. Padding can obscure some size information under policy, but does not hide IP addresses, ports, or all traffic analysis ([RFC 9846, Sections 5.1–5.2](https://www.rfc-editor.org/rfc/rfc9846.html#section-5)).

Figure 18-29 in *TCP/IP Illustrated* shows `TLSPlaintext → TLSCompressed → TLSCiphertext`, with compression as an optional step. Read this as the TLS 1.2 structure described by the book, not the current pipeline: TLS 1.2 security guidance is to disable record-layer compression because of CRIME-style risk; TLS 1.3 removed this compression mechanism. TLS 1.3 certificate compression is a separate extension, not compression of records or application data, and can reduce the size of a certificate flight ([RFC 9325, Section 3.3](https://www.rfc-editor.org/rfc/rfc9325.html#section-3.3), [RFC 8879](https://www.rfc-editor.org/rfc/rfc8879.html)).

TLS uses a reliable stream, usually TCP, but record boundaries do not align with application-message boundaries. One application message can span multiple records; conversely, TLS can coalesce adjacent application bytes into one record. An application must not infer its own protocol's message boundaries from TLS record boundaries.

`KeyUpdate` changes traffic keys only in the sending direction of the endpoint that sends the message. For example, the client sends `KeyUpdate` under its current key; subsequent client records use the next key generation. When the server receives `KeyUpdate`, it changes the corresponding read key; the server-to-client sending key stays the same until the server updates it itself. That direction's sequence number starts again at zero with the new key. If the message requests an update in the opposite direction, the peer must send its own `KeyUpdate` before its next application record. Both peers need to observe the update boundary protected under the old key before accepting traffic under the new key; otherwise, a missing message could be mistaken for the end of the stream. Current TLS rules require an implementation to update or close the connection before the cipher-specific safe key-usage limit, and the sending key-update counter must not exceed `2^48 − 1` ([RFC 9846, Sections 4.7.3, 5.3, and 5.5](https://www.rfc-editor.org/rfc/rfc9846.html)).

A TLS-terminating proxy decrypts the traffic, so the proxy-to-backend connection is a separate trust boundary.

## DTLS 1.3 over datagrams

UDP does not provide ordering, deduplication, or retransmission. DTLS 1.3 uses dedicated mechanisms to carry TLS 1.3 over datagrams:

- **Epoch and sequence number:** select the right traffic key and check records against their sequence order. When anti-replay is enabled, the receiver uses a sequence window to discard records already seen or too old; DTLS 1.3 makes this feature optional. Records may still arrive out of order, and DTLS does not turn UDP into an ordered byte stream.
- **Handshake fragmentation and retransmission:** large handshake messages are fragmented; ACKs and timers allow lost messages to be sent again. A handshake message keeps its sequence number when retransmitted, while the new record has its own sequence number.
- **Cookie in `HelloRetryRequest`:** the server can ask the client to resend `ClientHello` with a cookie. This verifies that the client can receive packets at its source address before the server spends substantial resources, reducing reflection/amplification from spoofed addresses. It does not stop floods from real clients.
- **Replay protection:** record-layer anti-replay is optional; 0-RTT replay is a separate problem. Applications still need request IDs, deduplication, or idempotent operations when repeated processing could cause harm.

DTLS 1.3 can also negotiate a Connection ID so an association can continue to be identified when an address or port changes, depending on the application and implementation. It does not replace authentication or authorization ([RFC 9147, Sections 4–5 and 11](https://www.rfc-editor.org/rfc/rfc9147.html)).

The book also names DCCP as a transport that can be used with DTLS. This is a separate profile specified in [RFC 5238](https://www.rfc-editor.org/rfc/rfc5238.html), not something implied by a library that supports DTLS over UDP. When choosing DCCP, check the stack and how it coordinates the handshake, retransmissions, congestion control, and path MTU; this note uses UDP for its DTLS 1.3 walkthrough.

## Closing TLS safely: `close_notify` and error alerts

Ending a TLS connection also needs a protocol signal. `close_notify` is a `warning`-level alert that tells the peer the sender will send no more TLS messages on its sending side. It does not automatically close the peer's read side: each endpoint can close its write side independently. After receiving `close_notify`, the receiver must ignore later TLS data. Each endpoint must send `close_notify` before closing its write side, unless it has already sent an error alert ([RFC 9846, Section 6.1](https://www.rfc-editor.org/rfc/rfc9846.html#section-6.1)).

A TCP FIN only says that the TCP byte stream has ended; it does not replace `close_notify`. If TCP closes before that alert arrives, the receiver cannot know whether the sender intentionally completed its data or the path was cut in the middle. TLS records already received can still authenticate correctly, while the application must treat the ending as abnormal and use its own protocol rules to decide whether the data is complete. For an application protocol that may continue using the transport after TLS closes, the TLS implementation must receive `close_notify` before reporting end-of-data to the application.

Error alerts follow a different path: all defined error alerts and unknown alerts are fatal in TLS 1.3; when a fatal alert is sent or received, both peers must close the connection immediately. `user_canceled` reports a handshake cancellation unrelated to a protocol failure, but it does not replace an orderly close: it must be followed by `close_notify`, and the receiver should keep reading until the closure alert arrives. This differs from the broader warning/fatal description of TLS 1.2 alerts in the book ([RFC 9846, Section 6](https://www.rfc-editor.org/rfc/rfc9846.html#section-6)).

## Summary

- The TLS 1.3 handshake authenticates a peer, binds key exchange to the transcript, and derives traffic keys.
- `Finished` confirms the transcript; certificate-chain and hostname validation remain the client's responsibility.
- 0-RTT reduces a round trip but can be replayed and has no forward secrecy.
- Records use AEAD to protect bytes; size, timing, and IP addresses remain visible.
- DTLS 1.3 adds mechanisms for loss, reordering, fragmentation, retransmission, and return routability.

## Check your understanding

**Why must an application protocol explicitly allow 0-RTT?** Because data can be replayed, and TLS cannot know which operations are safe to repeat.

**Does DTLS 1.3 guarantee messages arrive once and in order like TCP?** No. Applications must handle ordering, loss, and duplicates when their semantics require it.

**After `ServerHello`, does an outer record type of `application_data` prove that the record contains application data?** No. In TLS 1.3, encrypted handshake messages and alerts can also be carried inside; the receiver must decrypt the record and inspect its inner content type.

**Does a TCP FIN prove that the peer ended the TLS stream normally?** No. `close_notify` signals that the peer intentionally ended its TLS sending side; EOF before that alert may mean the connection was cut, so the application must check completeness according to its own protocol.

**Does a client `KeyUpdate` immediately change the server-to-client sending key too?** No. It changes the client's sending key and the matching server read key; the server-to-client direction has its own secret and sequence state.

**Does TLS 1.3 certificate compression mean that the record layer compresses application data?** No. Certificate compression is an extension for handshake certificates; TLS 1.3 has no TLS-level record compression.

**If a CA signed the client certificate, has the client proved it currently holds the private key in this handshake?** Not yet. The CA signature binds the public key to an identity; `CertificateVerify` proves private-key possession and binds it to the current handshake transcript.

**The server has sent `Finished` and application data, but has not received the client's `Finished` in mutual TLS. Has the server authenticated the client?** No. It must verify the client's certificate path, `CertificateVerify`, and `Finished` before granting privileges based on that identity.

**Does TLS protect data after a proxy terminates it?** Not on the next hop unless it is encrypted again.

## Further reading

Certificate lifecycle and CA chains determine whether a server identity can be trusted.

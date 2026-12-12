---
title: "NAT Traversal: STUN Checks, ICE Selection, and TURN Relaying"
category: "Network"
tags: ["network", "nat", "stun", "turn", "ice", "webrtc"]
description: "Follow a NAT traversal session from candidate addresses, STUN checks, and TURN allocations to the selected ICE pair; understand its state, authentication, and failure points."
updated: 2026-10-29
translationKey: "network/nat-traversal-stun-turn-ice"
---

Two applications behind NATs need to send data to each other. Each side usually knows only its local address; NATs and firewalls in between may create mappings, restrict which sources can send back, or behave differently for different destinations. So learning which address an outside server sees is not enough to conclude that a peer can send to that address.

**ICE** solves this by creating multiple candidate addresses, testing pairs of paths, and selecting a pair that has been checked. **STUN** helps discover the observed address and carries connectivity checks. **TURN** allocates a relay address as a fallback when two endpoints cannot communicate directly. The application's signaling channel exchanges candidates and credentials between peers; it does not open the firewall and usually does not carry media.

## Four candidate address types

A candidate describes a transport address (IP, port, and transport) along with metadata such as type, priority, foundation, and component. An endpoint can use a candidate to receive data. In the ICE protocol described by RFC 8445, connectivity checks use UDP.

| Candidate | How it is obtained | What to remember |
| --- | --- | --- |
| **Host** | The endpoint's local interface or socket | It may be private or another interface address; a peer on the Internet may not be able to route to it. |
| **Server-reflexive** | A STUN server replies with the address/port it observed | This is a mapping on the path to the STUN server. The NAT may create a different mapping when the destination is a peer. |
| **Relayed** | A TURN server allocates an address that receives on its behalf | The peer sends to the relay; the server forwards packets to the endpoint that owns the allocation. This adds bandwidth and one or more hops. |
| **Peer-reflexive** | ICE infers it from a mapped address that did not match a known candidate during a check | This candidate is discovered while checking connectivity and may not appear in the initial exchange. |

A candidate also has a **priority** for ordering and a **foundation** for identifying candidates that share a path origin. Priority does not guarantee that a path will work; only a connectivity check confirms the path and response at that time.

## What does STUN tell an endpoint?

A STUN message has a 20-byte binary header: message type, length, magic cookie, and a 96-bit transaction ID. The type encodes a method and class such as request, success response, error response, or indication. The rest contains Type-Length-Value attributes; the transaction ID associates a request and response with one transaction.

### Reading attribute structure and extension compatibility

Each attribute has a 16-bit `Type`, a 16-bit `Length`, and a `Value`. `Length` counts the value bytes but excludes padding. The next attribute must start on a 4-byte boundary: if a value is 5 bytes long, the sender adds 3 padding bytes so the value region occupies 8 bytes; the sender sets padding to zero and the receiver ignores it. If a type appears more than once, a receiver only needs to process the first occurrence; it may ignore later duplicates unless that attribute's definition says otherwise.

The type range tells an agent whether it can skip an extension it does not know:

| Type range | Meaning | If the agent does not understand the attribute |
| --- | --- | --- |
| `0x0000–0x7FFF` | Comprehension-required | The message cannot be processed successfully while ignoring this attribute. |
| `0x8000–0xFFFF` | Comprehension-optional | The unknown attribute must be ignored and processing continues. |

The exact action also depends on the message class:

| Message containing an unknown required attribute | Action under RFC 8489 |
| --- | --- |
| Request | The server returns `420 Unknown Attribute`; `UNKNOWN-ATTRIBUTES` lists the unsupported type. |
| Indication | The agent discards the indication; there is no response to report an error. |
| Success response | The client discards the response and considers the transaction failed. |
| Error response | The client also considers the transaction failed; it does not guess what the error means. |

For example, suppose an agent sends a request with type `0x1234`, which the server has not implemented. Its high bit is zero, so it is comprehension-required; the server returns 420 and lists `0x1234` in `UNKNOWN-ATTRIBUTES`. If a request contains an unknown type `0x9234`, its high bit is one, so the server ignores that attribute and still checks the rest of the message. A 420 in a packet capture does not by itself prove that the NAT is broken: it may mean the two agents do not understand the same extension.

### Reading attributes and error responses

Several important attributes appear in messages, rather than in IP packets:

| Attribute | What it does | What to distinguish |
| --- | --- | --- |
| `MAPPED-ADDRESS` | Carries the observed address/port directly in binary. | RFC 8489 retains it for compatibility with classic STUN clients; `XOR-MAPPED-ADDRESS` is the form commonly used today. |
| `ERROR-CODE` and `UNKNOWN-ATTRIBUTES` | Report an error class/code and list required attributes the server does not understand. | An unknown comprehension-required attribute causes `420 Unknown Attribute`; an unknown optional attribute is ignored. |
| `REALM` and `NONCE` | Participate in a long-term credential challenge. | The client uses the realm to select credentials and the nonce to form a new request; the password is not sent in the clear. |
| `ALTERNATE-SERVER` | Provides another server address when the usage supports a `300 Try Alternate` redirect. | The STUN usage controls this behavior; it does not mean the new server will create a path through the NAT. |
| `MESSAGE-INTEGRITY` / `MESSAGE-INTEGRITY-SHA256` | Carry an HMAC to verify message integrity using the relevant credentials. | They protect the message; they do not encrypt application payloads. |
| `FINGERPRINT` | A CRC-32 transformed with a magic constant; when present, it appears last. | It helps distinguish STUN from some other protocols; a CRC is not a MAC and does not authenticate the sender. |
| `SOFTWARE` | Identifies the software that sent the message. | Useful for diagnostics, but it can reveal a product version. |

Seeing `FINGERPRINT` therefore does not mean a message is protected. Authentication and a `MESSAGE-INTEGRITY` mechanism appropriate to the STUN usage are separate; content confidentiality still belongs to the application encryption layer.

### Transport determines how a lost response is handled

Depending on its usage, STUN can run over UDP, TCP, TLS-over-TCP, or DTLS-over-UDP. Over UDP and DTLS-over-UDP, the client retransmits a request on a timer if the response is lost; RFC 8489 recommends an initial `RTO` of at least 500 ms unless the usage defines another timing mechanism or the environment has known characteristics. The wait then doubles after each attempt. An indication does not ask for a response, so it is not retransmitted by this mechanism. Over TCP/TLS-over-TCP, TCP handles retransmission; STUN marks a transaction as failed if the connection or response times out. Thus, “no response observed” does not prove the server never received the request. The specific usage determines which transports are allowed, message limits, and required keepalives.

An endpoint sends a STUN Binding Request to a server. The response commonly contains `XOR-MAPPED-ADDRESS`, which reports the source IP and port observed by the server. The value is XORed with the magic cookie; for IPv6, the transaction ID also participates. This only encodes the address field in the message; it is **not security encryption**.

For example, a socket sends from `10.0.0.8:5000`, but the STUN server sees `203.0.113.10:62000`. The endpoint can create a server-reflexive candidate from that observed address. But a NAT may use endpoint-dependent mapping or strict filtering: the mapping to the STUN server may differ from the mapping to a peer, and a response from a peer that has not been allowed may be dropped.

The observed address also depends on where the server sits relative to multiple NATs. In Figure 7-7 of *TCP/IP Illustrated*, client B crosses two NATs: server S1 on the Internet side sees `203.0.113.100`, while server S2 between the NATs sees `10.0.1.1`. Both addresses are correct from their respective servers' viewpoints; there is no single “public” address that every server sees. If the NATs use endpoint-independent mappings, exchanging the observed addresses may be enough for the peers to try hole punching. If mapping or filtering depends on the destination, the address seen by S1 may not work toward a peer. A candidate therefore describes the path where it was measured; ICE still has to check the actual pair.

RFC 5780 describes an experimental extension that tries another server address/port to probe whether a NAT changes mappings or filters by endpoint. Attributes such as `RESPONSE-ORIGIN` and `OTHER-ADDRESS` help identify which server received the request and which alternate server can be tried. This diagnostic depends on server/NAT support; a result observed at one time and along one path does not guarantee the result toward a peer. ICE still has to check the actual candidate pair.

STUN therefore answers **“what source address does this server see?”**, not **“can the other peer exchange packets with me?”** STUN does not create a relay or issue a command to open a NAT port.

ICE connectivity checks also use STUN Binding Requests, but they differ from a simple Binding query: the two peers have exchanged username fragments and credentials through signaling. If A checks B, `USERNAME` concatenates B's `ufrag` before A's, separated by `:`; message integrity uses the credential B supplied to A. B uses that information to select the right credential and verify the message's HMAC. Short-term credentials and ICE roles help protect checks from forged requests outside the session; because credentials travel through signaling, signaling also needs protection. STUN/ICE checks do not encrypt application payloads; the application or media layer must provide content protection when needed.

## TURN allocates a stateful relay path

When a relay is needed, an endpoint sends an `Allocate` request to a TURN server. The server creates an allocation tied to the client–server path and relayed address, then tracks its lifetime and related state. A new allocation starts with empty permission and channel-binding lists; the client creates each permission or binding separately afterward. A success response returns an `XOR-RELAYED-ADDRESS`; this is a candidate that the peer can send to.

One allocation usually proceeds as follows:

1. The client sends an Allocate Request. If the server requires authentication and the request has no valid credentials, the server sends a `401` challenge with a `REALM` and `NONCE`.
2. The client resends the request with credentials and message integrity. The server verifies it, allocates a relay address, and returns the allocation lifetime.
3. The client creates a permission for the peer address it needs to contact. The permission limits which sources may send into the relay.
4. The client sends data through TURN using a `Send Indication`; after setting up `ChannelBind`, it can use `ChannelData` with less overhead.
5. The client periodically sends `Refresh` to keep the allocation. Sending application data does not refresh the allocation by itself.

### Distinguish a `401` challenge from a stale `438` nonce

These responses do not mean the same thing. With long-term credentials, `401` can be the initial challenge: the server sends a `REALM` and `NONCE` so the client can build a new request with credentials and `MESSAGE-INTEGRITY`. If the server returns `401` again for a signed request, check the username, password, realm, or algorithm; resending the identical request with the same credentials will not fix an authentication failure.

`438 Stale Nonce` means the nonce in the request is no longer valid—the server may have expired it or deliberately revoked it. The server returns a new nonce; the client creates a new transaction, inserts the new nonce, and recalculates message integrity. This response by itself does not prove that the password is wrong.

| Response | Meaning | Client's next step |
| --- | --- | --- |
| `401` with `REALM`/`NONCE` | The server needs an authentication challenge or rejected the credentials it received. | Create a new transaction with suitable credentials and integrity computed over the updated message; if `401` continues, check credentials/realm/algorithm instead of retrying indefinitely. |
| `438` with a new nonce | The old nonce expired or was revoked. | Retry using the nonce in the response, preserving the appropriate realm/username and recalculating message integrity. |

Example flow: unauthenticated `Allocate` → `401(REALM, NONCE)` → credential-bearing `Allocate` → possibly `438(new NONCE)` if that nonce expired → a new `Allocate` authenticated with the new nonce. RFC 8489 defines retry behavior for STUN long-term authentication; TURN uses this mechanism for control requests that require authentication.

TURN separates three kinds of state that are often conflated:

| State | Main identifier | Default expiration in RFC 8656 | Purpose |
| --- | --- | ---: | --- |
| **Allocation** | Client–server path and relay transport address | 600 seconds | Keeps the relay address and the client's forwarding state. |
| **Permission** | Peer IP address within an allocation | 300 seconds | Allows packets from that IP to be relayed to the client. The port is not the permission key. |
| **Channel binding** | A channel number associated with a peer transport address | 600 seconds; refreshed with `ChannelBind` | Allows the more compact `ChannelData` message instead of a Send/Data Indication pair. |

These are RFC defaults; a server can apply lifetime policy within the protocol's limits. When a permission expires, the allocation may still exist, but the server will not relay packets from that peer IP. `ChannelBind` also refreshes the corresponding permission; because a permission lasts 300 seconds while a channel binding lasts 600 seconds, the client must refresh the permission more often. After a binding expires, the client waits another five minutes before assigning its channel number or peer address to a different binding, avoiding confusion with late-arriving data. When an allocation expires, the relay address is no longer held. These are distinct reasons for an active session to suddenly go quiet.

An allocation is identified by a 5-tuple involving the client endpoint, server address/port, and transport between them; changing the source port or interface may mean a request no longer matches the old allocation. One allocation can serve multiple peers, but each peer still needs an applicable permission; a channel binding associates a channel with a particular peer transport address.

A `Send Indication` carries the peer address and application data to the TURN server; the server sends a datagram to the peer. In the reverse direction, the server relays a peer's packet only if the allocation has a matching permission. `ChannelBind` associates a channel number with the peer's transport address; `ChannelData` then reduces repeated-data overhead. A permission remains the source-control layer—it does not make the relay an unrestricted path.

### The transport to the TURN server differs from the relay transport to the peer

The two legs can use different transports. Base TURN uses `REQUESTED-TRANSPORT` to select the transport from the relay server to the peer; RFC 8656 defines UDP for this leg. Meanwhile, the client can communicate with the TURN server over UDP or TCP, and can protect the client–server leg with TLS-over-TCP or DTLS-over-UDP. TLS on this leg protects only the connection to the relay; it does not replace end-to-end encryption between the applications.

| Extension | What changes? | When does it matter? |
| --- | --- | --- |
| RFC 6062, TCP allocations | Allows a TCP stream to be relayed to a peer. The client creates the allocation over TCP/TLS; the server opens a connection to the peer, and the client uses `ConnectionBind` to associate the data stream. | An application can only use TCP; this is TCP on the relay–peer leg, not merely TURN control carried over TCP. |
| RFC 6156 and RFC 8656, IPv4/IPv6 addresses | Let a client choose an IPv4 or IPv6 relay address; RFC 8656 also defines a dual allocation that requests both families in one allocation. | The client needs candidates that fit different peers' networks or wants to keep both IPv4 and IPv6 paths available. |

### Requesting an IPv4 relay, an IPv6 relay, or both

The address the client uses to talk to the TURN server and the relayed address visible to peers are separate choices. `REQUESTED-ADDRESS-FAMILY` selects the family of the relayed address; it does not change the client–server connection's family. Its value is `0x01` for IPv4 or `0x02` for IPv6. If the attribute is absent, the server allocates an IPv4 relayed address by default; if it does not support IPv4, the request fails with `440 Address Family not Supported`. The client must not interpret the missing attribute as permission for the server to choose IPv6 automatically.

| Goal | Attribute in Allocate | Expected result |
| --- | --- | --- |
| Get only an IPv4 relay | Omit `REQUESTED-ADDRESS-FAMILY` (IPv4 is the default), or request `0x01` | One IPv4 `XOR-RELAYED-ADDRESS`. |
| Get only an IPv6 relay | `REQUESTED-ADDRESS-FAMILY=0x02` | One IPv6 `XOR-RELAYED-ADDRESS`; the server returns `440` if that family is unsupported. |
| Get both IPv4 and IPv6 | `ADDITIONAL-ADDRESS-FAMILY=0x02` | The server creates a dual allocation and returns two `XOR-RELAYED-ADDRESS` attributes, one for each family. |

`ADDITIONAL-ADDRESS-FAMILY` accepts only the IPv6 value (`0x02`): it means “allocate IPv6 in addition to the default IPv4,” not “choose any one family.” Do not send it together with `REQUESTED-ADDRESS-FAMILY`. If the server can allocate only half of a dual allocation, it may return Allocate success with one relayed address and an `ADDRESS-ERROR-CODE` for the missing family: `440` means the server or its policy does not support that family, while `508` means it lacks capacity. If it cannot create any allocation, the server can return `508` for the whole request. After a `440`, the client must not retry that address family with the same server; after a `508` for one family, it should wait at least one minute before requesting more allocations of that family.

The two relayed addresses in a dual allocation belong to the same allocation and client–server control path, but each address has its own lifetime, permissions, and channel bindings. The client can therefore Refresh one family by including `REQUESTED-ADDRESS-FAMILY`; the family must have been allocated and not yet deleted, or the server returns `443 Peer Address Family Mismatch`. A Refresh without that attribute applies to all families that remain. Setting `LIFETIME=0` with the relevant family removes that relayed address without requiring the other one to be deleted.

Some request combinations are prohibited so the server does not have to guess what the client means: do not include `REQUESTED-ADDRESS-FAMILY` with `ADDITIONAL-ADDRESS-FAMILY`; do not combine `RESERVATION-TOKEN` with either family-selection attribute; and do not combine `ADDITIONAL-ADDRESS-FAMILY` with `EVEN-PORT` when its `R` bit is `1`. These options are related allocation requirements, not independent switches.

### TCP allocations: separate control from each data stream

RFC 6062 extends TURN to relay TCP. Each allocated relayed transport address has one **control connection** to the TURN server, which carries TURN messages for managing the allocation and opening streams. Each peer connection has its own pair of **data connections**: one TCP connection from the client to the server and one from the server to the peer. Figure 1 of the RFC shows one control connection managing two data-connection pairs to two peers; the peers are not combined into one TCP stream. After `ConnectionBind`, the server relays application bytes as-is between the two ends of that pair. A client cannot request a TCP allocation over UDP: it opens the control connection over TCP or TLS, then sends Allocate with `REQUESTED-TRANSPORT=TCP` (protocol number 6). `DONT-FRAGMENT`, `EVEN-PORT`, and `RESERVATION-TOKEN` do not apply to this allocation.

Suppose A wants to open TCP to B through TURN. A and B have exchanged candidates through signaling. A needs a permission for B's IP if B will initiate a connection back to the relay; that permission governs the peer-initiated direction, while `Connect` is the separate procedure that asks the server to open an outgoing connection to B.

| Step | Message or connection | State after this step |
| --- | --- | --- |
| 1 | A sends `Connect` on the control connection with `XOR-PEER-ADDRESS=B`. | The server checks the allocation, address, policy, and whether a Connect for this peer address is already pending or open. Permission is checked when a peer initiates a connection to the relay. |
| 2 | The TURN server opens TCP from the relayed transport address to B. | If the attempt fails or times out, the server returns `447 Connection Timeout or Failure`; its attempt timeout is at least 30 seconds. A connection to the same peer address cannot be opened concurrently or repeated while an earlier one is pending/active (`446`). |
| 3 | The server returns `Connect Success` with a unique `CONNECTION-ID`. | The server-to-B connection waits for the client to bind; the server may buffer data and must close it if no bind arrives within 30 seconds. |
| 4 | A opens a new TCP connection to the same TURN server address from a different local transport address, then sends `ConnectionBind` with the returned ID. | The server pairs A's new connection with the TCP stream to B. Authentication uses the same method and credentials as the control connection. |
| 5 | The two sides exchange bytes over the data connection. | The server relays the stream as-is, without wrapping it in additional TURN messages. TCP flow control propagates backpressure when a receiver reads slowly. |

Errors identify which state is missing:

| Result | Cause under RFC 6062 | What happens next |
| --- | --- | --- |
| `437 Allocation Mismatch` | `Connect` arrived on a control connection with no corresponding allocation | There is no relay allocation from which to open the connection. |
| `400 Bad Request` | The peer address is missing/invalid, or `ConnectionBind` has no ID or an ID that no longer refers to a pending connection | Correct the request or state before retrying. |
| `403 Forbidden` | Local server policy disallows the connection | This is a policy decision, not proof that NAT blocked TCP. |
| `446 Connection Already Exists` | This allocation already has a Connect to that peer address in progress, pending, or active | Do not create another stream to the same address concurrently. |
| `447 Connection Timeout or Failure` | The server cannot open TCP to the peer or the attempt times out | The server waits at least 30 seconds; a client retry to the same peer address must wait at least 10 seconds. |

An allocation can have at most one connection to the same peer transport address at a time. After `Connect` succeeds, its ID must refer to a pending connection that still exists; if `ConnectionBind` does not arrive within 30 seconds, the server closes the peer data connection.

Before step 4, the server may receive bytes from B without having A's data connection available for forwarding. It buffers these bytes and adjusts its receive window to reflect remaining buffer space; local policy may limit memory and drop the connection as the buffer nears its limit. This is real state, not an unbounded queue.

The reverse direction starts when B connects to the relayed address. The server first accepts TCP; if no permission exists for B's IP, it closes the connection immediately. If permission exists, the server sends `ConnectionAttempt` over the control connection with `XOR-PEER-ADDRESS` and `CONNECTION-ID`. A can accept by opening a separate TCP connection to the server and sending `ConnectionBind` with that ID. If A does not bind within 30 seconds, the server closes the pending connection. After a successful bind, bytes are relayed as-is in both directions.

When the client or peer closes its data connection, the server closes the corresponding connection at the other end. If the allocation expires, its data connections close too; A sends `Refresh` over the control connection to keep the allocation alive. RFC 6062 does not define a separate mechanism to keep every NAT binding for data streams alive; an application that needs liveness must use a suitable higher-layer mechanism. TLS on the A–TURN leg protects only that leg; end-to-end content still needs separate protection.

A TCP allocation is useful when the peer supports only TCP, but it consumes additional sockets and state for each peer. It remains an application-requested relay, not a general TCP proxy: permissions, server policy, and allocation state limit which peers can connect.

A TURN server can be configured directly or discovered through URI/DNS service discovery. Finding the relay tells the client which server and transport to use; application signaling still has to deliver the candidate to the peer. If the server does not support the requested family or transport, allocation fails instead of automatically becoming a compatible path.

Some allocation attributes serve narrower cases:

- `EVEN-PORT` can request an even relay port and reserve the next port with a `RESERVATION-TOKEN`, which can help a protocol that needs adjacent ports such as RTP/RTCP in some designs. The allocation request happens in two stages:

| Step | Request/response | Port state |
| --- | --- | --- |
| 1 | The client sends `Allocate` with `EVEN-PORT` and the `R=1` bit. | The server assigns even port `N` to the current allocation and reserves port `N+1` on the same relayed IP for a later request. |
| 2 | The success response returns an 8-byte `RESERVATION-TOKEN`. | The token identifies the transport address being held. The server must hold it for at least 30 seconds and may hold it longer. Thirty seconds is a minimum guarantee, not a fixed expiry time for every server. |
| 3 | The client sends another `Allocate` with the token to request the reserved port. | The token is not tied to the previous allocation; the next request may use a different permitted 5-tuple at the serving server. However, it must not include `EVEN-PORT`, `REQUESTED-ADDRESS-FAMILY`, or `ADDITIONAL-ADDRESS-FAMILY`; `REQUESTED-TRANSPORT` is still required. |
| 4 | The server accepts the token if the address is still reserved and available. | The second allocation receives `N+1`. If the reservation expired or the address is no longer available, the server may return `508 Insufficient Capacity`; the client cannot assume it will always get the pair. |

The token identifies one reserved address; it is not a general request to “allocate the next port.” If the second request fails, the first request still guarantees only allocation `N` from its response. Record the port and lifetime the server actually returns instead of inferring them from the client's requested port pair.

### `DONT-FRAGMENT` asks the server to preserve one datagram to the peer

This attribute has no value part. It appears at two different times, with two different meanings:

| When | What the client is asking | If the server does not support it |
| --- | --- | --- |
| `Allocate` | Check whether the server supports `DONT-FRAGMENT` for later `Send` indications. This probes a capability; it does not set the flag on every packet in the allocation. | The server returns `420 Unknown Attribute` and lists the type in `UNKNOWN-ATTRIBUTES`. The client may retry `Allocate` without the attribute. |
| One `Send` indication | Ask the server not to fragment the UDP datagram it creates for the peer. The request applies to this datagram only. | If it cannot set the required flag, the server treats the attribute as an unknown comprehension-required attribute and discards the `Send`. An indication has no TURN response that reports this error separately. |

`DONT-FRAGMENT` must be carried in `Send` because `ChannelData` does not carry STUN attributes. After binding a channel, a client may still choose `Send` for a packet that needs this request and use `ChannelData` for ordinary data to reduce overhead. The maximum application payload must account for TURN, IP/UDP, and attribute overhead; the same PMTU does not give every message format the same application-data budget.

Keep the client-to-TURN transport separate from the relay transport from TURN to the peer. RFC 8656 defines different behavior for these two legs:

| Relay path | `DONT-FRAGMENT` behavior |
| --- | --- |
| UDP to TURN, UDP to peer; no address-family translation and the peer-facing packet is IPv4 | A `Send` with the attribute asks the server to set DF on the IPv4 datagram sent to the peer. Without the attribute, the preferred behavior copies DF from the incoming application-data packet; the alternate behavior assumes DF is 0. This controls only the TURN-to-peer leg. |
| UDP-to-UDP relay with an address-family translation involving IPv6 | RFC 8656 §13 requires the attribute to be ignored; the server handles fragments under the address-translation rules. Do not generalize the reason as “the output has no DF flag”: the IPv6-to-IPv4 case still creates an IPv4 header. |
| Client-to-TURN uses TCP/TLS, while TURN-to-peer uses UDP | This is still TCP-to-UDP relay, not a TCP allocation. Under §15, for an IPv4 peer-facing packet a `Send` with the attribute sets DF, while the case without the attribute sets DF to 0. The RFC also covers TCP-to-TURN traffic arriving over IPv6 and uses the attribute to request a nonfragmenting peer-side UDP datagram. |
| The allocation requests TCP as the peer transport (`REQUESTED-TRANSPORT=TCP`, RFC 6062) | The attribute does not apply: the server relays a TCP stream to the peer and creates no peer-facing UDP datagram whose DF flag it could set. |

Therefore, a successful `Allocate` only says the server accepted the capability probe; it does not measure PMTU or prove that a particular path will carry a probe. Routers may drop a DF packet or the ICMP message that reports an MTU. To find a safe payload size, the application must observe a response at the application layer and account for the actual transport and message overhead; see [Path MTU Discovery](/en/notes/network/path-mtu-discovery-black-hole/). See [RFC 8656 §§3.7, 11.1–11.2, 13–15, and 18.9](https://www.rfc-editor.org/rfc/rfc8656.html) for the distinction between capability probing, a per-`Send` request, and packet-translation paths.

- `BANDWIDTH` appears in examples from an earlier document version, but it is no longer an active attribute in RFC 8656. Do not use it to plan current TURN quotas.

### TURN reports selected ICMP errors to the application

TURN does not forward the original ICMP packet received by a UDP relay to the client. For selected errors, the server can convert the information into a **Data Indication** containing `XOR-PEER-ADDRESS` and an `ICMP` attribute. The client reads the peer address and error code, then signals the application; this is control feedback, not a payload carried in `DATA`.

The server handles only a defined subset: ICMPv4 Destination Unreachable (type 3) and Time Exceeded (type 11); ICMPv6 Destination Unreachable (type 1), Packet Too Big (type 2), and Time Exceeded (type 3). It checks whether the IP packet quoted inside ICMP contains a UDP header. If that header is absent or the error type is outside the supported set, the packet is dropped.

The subtle point is that permission is checked against the **destination address in the quoted UDP packet**, not the source address of the outer ICMP packet. That IP address becomes the IP address in `XOR-PEER-ADDRESS`; the destination port is included if the operating system lets the server read it, and otherwise the port is `0`. The `ICMP` attribute carries the type and code. For IPv4 Fragmentation Needed or IPv6 Packet Too Big, its `Error Data` field carries the next-hop MTU; for other errors, that field is `0`. The client should also check that the peer still has permission before notifying the application.

For example, the relay sends UDP to a peer but receives IPv4 Destination Unreachable with the quoted UDP header. TURN finds the allocation using the relay address in the original packet, checks permission for the peer's destination IP, and sends a Data Indication with `type=3` and the corresponding code. The application learns that the path to the peer has a problem; it does not receive an unchanged copy of the ICMP packet.

Long-term authentication protects control requests such as Allocate/Refresh, but `Send` and `Data Indication` messages are indications and are not authenticated by that mechanism. A permission limits the peer source by IP; the application still needs end-to-end authentication and encryption. TURN is an application-layer relay, not a transparent IP router: do not assume that the original path's TTL/Hop Limit, DS field, or ICMP control behavior is passed through unchanged.

TURN relays data; it does not automatically provide payload confidentiality. A server must authenticate clients and limit allocations/bandwidth because a public TURN service could be abused as a relay or exhausted. In WebRTC, media protection is commonly provided by DTLS-SRTP; protecting content is separate from ICE's path discovery.

## ICE pairs candidates and tests paths

Each endpoint gathers host, server-reflexive, and, when needed, relayed candidates. The peers exchange them with username fragments and credentials through signaling. Each pair consists of one local candidate and one remote candidate; ICE orders pairs by pair priority and organizes them into a checklist. Related pairs are grouped by foundation so that the agent does not send many redundant checks at once.

A pair can have these states:

| Pair state | Meaning |
| --- | --- |
| Frozen | It cannot start because another pair with the same foundation has not progressed far enough. |
| Waiting | Ready to wait for its turn to be checked. |
| In-Progress | A STUN Binding Request was sent and its transaction is pending. |
| Succeeded | The check was valid; the pair may be added to the valid list. |
| Failed | The check timed out or produced a non-recoverable error. |

A checklist has a separate state for a data stream, such as Running, Completed, or Failed. So a pair reaching `Succeeded` does not mean the whole ICE session is complete: the controlling agent still has to select and nominate a pair for data.

Let `G` be the candidate priority from the controlling agent and `D` the priority from the controlled agent. RFC 8445 computes pair priority as:

```text
pair priority = 2^32 × min(G, D) + 2 × max(G, D) + (G > D ? 1 : 0)
```

ICE uses priority to order checks, but it does not blindly select the pair with the highest score. That pair still has to pass a check. Checks are paced to avoid a burst; a check received from the peer can trigger a reverse **triggered check**.

A connectivity check is a STUN Binding Request sent from the base of the local candidate to the remote candidate. It contains the session username/credentials, message integrity, ICE role, and priority. A check succeeds when it gets a valid response and the request/response source and destination addresses are symmetric as required by the protocol. If the mapped address in the response differs from known candidates, ICE can add a peer-reflexive candidate and continue.

### What if both peers take the controlling role?

Controlling and controlled are distinct roles: the controlling agent is responsible for nominating the selected path. The two agents therefore cannot keep the same role after resolving a conflict. A Binding Request states the sender's role with `ICE-CONTROLLING` or `ICE-CONTROLLED` and includes a 64-bit tiebreaker. If an incoming request claims the same role as the receiver, the receiver compares the two tiebreakers. It can change roles so the agents become complementary, or return STUN error `487 Role Conflict` while keeping its role.

When an agent receives `487`, it switches from the role it asserted in that request: `ICE-CONTROLLING` becomes controlled, or `ICE-CONTROLLED` becomes controlling. It also changes its tiebreaker, puts the candidate pair that produced the error back into the triggered-check queue, and retries with its new role. A role change can alter pair priorities and which agent is responsible for nomination.

For example, A and B both send `ICE-CONTROLLING`. A's tiebreaker is `100`; B's is `300`. When B receives A's request, B keeps the controlling role and returns `487`; A switches to controlled, changes its tiebreaker, and retries the same pair. Here `487` is ICE's role-repair mechanism, not evidence that a NAT blocked the path or TURN rejected authentication.

A session has one **controlling agent** and one **controlled agent**. For each component, the controlling agent sends a nomination check with the `USE-CANDIDATE` attribute; the controlled agent checks and marks the pair as nominated. When the checklist has a nominated pair for every component and reaches Completed, those pairs become the **selected pairs**. Before selected pairs exist, an agent may still send data on a valid pair; afterward, it sends only on the selected pairs. If an address, interface, or network path changes, an ICE restart can create new credentials/candidates and run the process again.

Trickle ICE allows candidates to be sent as soon as they are gathered instead of waiting until all have been collected. Connectivity checks can start while other candidates are still being created, reducing setup time; this is an extension to the basic ICE flow.

In RFC 8445, **ICE-lite** is a reduced mode for an endpoint that always has a public address and can receive packets directly. Lite uses only host candidates, does not maintain the state machines, and does not initiate connectivity checks; it relies on a full-ICE peer to perform those checks. Lite is not a way to simplify ICE for a client behind NAT. If a lite host is behind NAT or cannot receive packets from its peer, ICE may fail to establish connectivity.

RFC 8445 uses **regular nomination**: the controlling agent lets connectivity checks find valid pairs, chooses one, and sends a nomination check. **Aggressive nomination** from RFC 5245 is no longer needed because ICE allows data to be sent on valid pairs before nomination completes. Once selected pairs are produced for the data stream, the agent sends only on those pairs. Keep “a valid path exists,” “data is being sent on a valid pair,” and “ICE has selected a path” as three distinct states.

## Follow one session from start to a working path

Suppose A and B sit behind different NATs. A has host candidate `10.0.0.8:5000`, a STUN-observed address `203.0.113.10:62000`, and a TURN allocation at `198.51.100.10:7000`. B has host candidate `192.168.1.5:6000`, a STUN-observed address `203.0.113.20:64000`, and a TURN allocation at `198.51.100.20:8000`.

1. A and B exchange the six candidates and ICE credentials through signaling.
2. ICE pairs host, server-reflexive, and relayed candidates, orders the pairs by priority, and sends Binding checks in turn.
3. The host–host pair cannot be used over the Internet in this topology because the private addresses are not routed to the peer.
4. The server-reflexive–server-reflexive pair also fails in this example: each NAT only permits packets that match a mapping/filtering rule for a previously contacted destination, so the address observed when contacting the STUN server does not open a path from the peer.
5. Each endpoint has created a TURN allocation and a permission for the peer's relay address. The relay–relay pair responds to the checks and becomes valid.
6. The controlling agent nominates the valid pair with `USE-CANDIDATE`. Once the peer accepts it, the application sends data through the two TURN allocations.

The result is not “STUN found a port and opened the NAT.” STUN only provides a server-reflexive candidate; ICE tests the real path; TURN provides a stateful relay path when direct connectivity fails. Another topology may select a host or server-reflexive pair immediately without using a relay.

On a relay–relay path, a packet goes through the sending endpoint's TURN server, to the receiving endpoint's relay address, and then through the receiving server's allocation to its client. This adds hops, latency, and bandwidth cost. A successful relay also proves only that the path worked at check time; it does not prove application health or that the network will not change later.

### Estimate STUN and TURN load separately

STUN mainly carries control transactions and connectivity checks; TURN must also receive and forward application payloads. A user count alone is therefore not enough to estimate relay load. Estimate concurrent sessions, the share that needs TURN, each stream's bitrate and direction, the number of peers in a multiparty call, and packet overhead. ICE pacing limits how quickly checks are sent, but candidate gathering and path checks still create meaningful traffic; RFC 8445 describes this phase's traffic as roughly comparable to the data traffic expected after ICE completes. Treat that as a design target, not a constant for every application.

Consider a one-way media stream of `2 Mbit/s` through one TURN server: the server receives about `2 Mbit/s` from the client and sends about `2 Mbit/s` toward the relay peer, or nearly `4 Mbit/s` of combined interface traffic before headers and packet rate are counted. Add a reverse stream separately. If ICE selects a direct path, the payload does not pass through TURN; with a relay–relay path, account for both relays. Capacity planning should therefore use measured relay ratios and concurrency instead of treating account count or one fixed NAT percentage as a proxy.

## Separate signaling, connectivity, and data

| Layer of work | Main component | Question it answers |
| --- | --- | --- |
| Exchanging session descriptions | Application signaling | How do the two peers learn each other's candidates and credentials? |
| Testing two-way reachability | ICE checks with STUN | Which address/port pair can currently exchange packets? |
| Providing a fallback path | TURN | Which server can relay when there is no direct path? |
| Application or media content | Application protocol | How are data authenticated, encrypted, ordered, and recovered from loss? |

Signaling can work while no data path exists; exchanging candidates does not mean a connectivity check succeeded. Likewise, a successful ICE pair says nothing about application authorization, media quality, or service health behind the socket.

## Troubleshoot a session that will not connect

- **No candidates:** check interfaces, host-address gathering policy, STUN/TURN URIs, DNS, outbound firewall rules, and TURN credentials.
- **A server-reflexive candidate exists but no pair succeeds:** do not check only the STUN address; inspect candidate pairs, request/response direction, UDP filtering, and per-destination NAT mappings.
- **TURN Allocate fails:** inspect the error code, credentials, `REALM`, `NONCE`, quota, transport address, and whether an old allocation is still tied to that 5-tuple.
- **An allocation exists but the relay does not work:** inspect CreatePermission/ChannelBind, peer IP, refresh deadline, channel number, and whether the relay port is permitted through the firewall.
- **A pair worked and then stopped:** distinguish allocation expiry, permission expiry, NAT binding timeout, network/interface change, and application inactivity.
- **You do not know which path was selected:** inspect the application's ICE statistics for local/remote candidate type, nominated/selected pair, requests/responses, and byte counters. Do not write credentials or passwords to diagnostic logs.

## Check your understanding

**1. STUN returns `203.0.113.10:62000`. Does that prove the peer can reach the address?**

No. It is the mapping the STUN server observed on the path to itself. ICE must check a pair with the peer; the NAT may create a different mapping or filter by destination.

**2. A TURN allocation is alive, but the peer cannot send data into the relay. Which state should you check first?**

Check the permission for the peer's IP and its 300-second refresh deadline under the RFC. Allocation and permission are separate states; a live allocation does not allow every peer to send.

**3. An ICE pair reaches Succeeded. Is the application already using it?**

It may. RFC 8445 allows an agent to send data on a valid pair before selected pairs are produced. Once the stream has selected pairs, the agent sends only on those pairs. So `Succeeded` means the pair's check was valid; it does not mean the checklist is complete.

**4. How does a relayed candidate differ from a server-reflexive candidate?**

A server-reflexive candidate is the NAT address seen by a STUN server; packets still need to travel directly between the endpoints. A relayed candidate is allocated by a TURN server, which forwards the packets.

**5. Does Trickle ICE open another port in the user's firewall?**

No. It only allows candidates to be exchanged earlier and checks to run while candidate gathering continues. The firewall and NAT still decide which packets pass.

**6. Has a STUN message with `FINGERPRINT` been authenticated?**

No. `FINGERPRINT` is a CRC used to help identify a message, not a MAC. Only an authentication/message-integrity mechanism appropriate to the usage checks credentials and message contents; it still does not encrypt application payloads.

**7. The TURN client uses TLS to the relay. Is the payload certainly encrypted end to end for the peer?**

No. TLS protects the client–TURN-server leg. The relay–peer leg and content security between the applications are separate concerns; the application/media layer needs end-to-end protection such as DTLS-SRTP when appropriate.

**8. If the TURN control connection to the server uses TCP, is the relay to the peer also TCP?**

No. Those are different transports. Base RFC 8656 uses UDP between the relay and peer; TCP on the peer leg requires a TCP allocation from RFC 6062.

**9. With a TCP allocation, why does the client open a separate `ConnectionBind` after `Connect` succeeds?**

`Connect` asks the TURN server to open TCP to the peer and returns a connection ID; it still travels over the control connection. The client opens a separate data connection and binds that ID so the server can pair the two streams. After binding, the data leg is a plain byte stream with no STUN/TURN messages on it.

**10. A peer connects to the relay address over TCP, but no permission exists. Does the server notify the client and let it decide?**

No. The server closes the connection when the peer IP has no permission. With permission, it sends `ConnectionAttempt`; the client must bind the connection ID within 30 seconds to receive the stream.

**11. A parser receives a STUN request with an unknown type `0x1234`. Can it ignore it just like `0x9234`?**

No. `0x1234` is in the comprehension-required range, so the server returns 420 and lists the type; `0x9234` is in the comprehension-optional range, so it can be ignored. If an unknown required attribute appears in an indication or response, the agent discards that message according to its class instead of continuing to process it.

**12. The server returns a token reserving port `N+1`. The client waits 40 seconds and sends `Allocate` with the token; is that port guaranteed to remain available to it?**

No. The server is only required to hold the reservation for at least 30 seconds; it may hold it longer, but the client cannot rely on extra time. The second request must use the token without `EVEN-PORT` or an address-family selection attribute. If the reservation expired or the port is no longer available, the server may return `508`.

**13. TURN returns `438 Stale Nonce`. Should you immediately change the password?**

Not based on `438` alone. The client should use the new nonce from the response and rebuild message integrity. This code says the old nonce is no longer valid; it differs from a repeated `401` caused by credentials or integrity that the server does not accept.

**14. An ICE connectivity check returns `487 Role Conflict`. Did the NAT block the packet?**

No. If this response matches the check transaction, the request reached the peer and the response returned; `487` reports a role conflict. The agent receiving the error switches to the opposite role, updates its tiebreaker, and retries that pair. This confirms only that the current check worked over that path; it does not guarantee that application payloads will always pass.

**15. A one-way `2 Mbit/s` media stream passes through one TURN server. How much traffic must the server forward?**

About `2 Mbit/s` inbound and `2 Mbit/s` outbound, or nearly `4 Mbit/s` of combined interface traffic before overhead. Count a reverse stream separately; if a direct path is selected, its payload does not pass through TURN.

**16. A client has bound a channel and uses `ChannelData` for a large probe. Can it ask TURN to set DF for that datagram?**

No. `ChannelData` carries no STUN attributes. The client must send the probe in a `Send` indication with `DONT-FRAGMENT`; the allocation should first probe support by including the attribute in `Allocate`. Even then, the probe needs an application-layer response to infer PMTU and does not prove every later packet will arrive.

**17. The client connects to TURN over TCP but requests a UDP relay. Can you conclude that `DONT-FRAGMENT` is always ignored because the first leg is TCP?**

No. TCP to TURN followed by UDP to the peer is TCP-to-UDP relay; RFC 8656 §15 defines how the attribute applies to the peer-facing datagram. Distinguish this from a TCP-to-TCP allocation under RFC 6062, where `DONT-FRAGMENT` does not apply. For UDP-to-UDP relaying with IPv6 address translation, §13 instead requires the attribute to be ignored.

## Further reading

- [Firewalls, NAT, and connection tracking](/en/notes/network/firewalls-nat-conntrack/) to place ICE/TURN within policy, mapping, and filtering.
- [TCP, UDP, and transport protocol choices](/en/notes/network/udp-datagrams-and-design/) to distinguish datagrams, reliability, and application responsibilities.

## Standards

- [RFC 8445 — Interactive Connectivity Establishment](https://www.rfc-editor.org/rfc/rfc8445.html)
- [RFC 8489 — Session Traversal Utilities for NAT](https://www.rfc-editor.org/rfc/rfc8489.html)
- [RFC 8656 — Traversal Using Relays around NAT](https://www.rfc-editor.org/rfc/rfc8656.html)
- [RFC 6062 — TURN TCP allocations](https://www.rfc-editor.org/rfc/rfc6062.html), [RFC 6156 — TURN between IPv4 and IPv6](https://www.rfc-editor.org/rfc/rfc6156.html)
- [RFC 7350 — DTLS for TURN](https://www.rfc-editor.org/rfc/rfc7350.html), [RFC 8155 — TURN discovery and provisioning](https://www.rfc-editor.org/rfc/rfc8155.html), [RFC 7065 — TURN URI](https://www.rfc-editor.org/rfc/rfc7065.html)
- [RFC 5780 — NAT behavior discovery using STUN](https://www.rfc-editor.org/rfc/rfc5780.html)
- [RFC 8838 — Trickle ICE](https://www.rfc-editor.org/rfc/rfc8838.html)
- [RFC 8835 — Transports for WebRTC](https://www.rfc-editor.org/rfc/rfc8835.html)
- [RFC 8827 — WebRTC Security Architecture](https://www.rfc-editor.org/rfc/rfc8827.html)

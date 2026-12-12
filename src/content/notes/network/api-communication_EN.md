---
title: "Service Communication: HTTP APIs, RPC, and Network Failures"
category: "Network"
tags: ["grpc", "rest", "http2", "network", "performance"]
description: "Compare schemas, transport, browsers, caching, deadlines, and guarantees instead of assuming one API style is always faster."
updated: 2026-11-27
translationKey: "network/api-communication"
---

One service needs an order from another. It could expose an HTTP resource such as `GET /orders/42` or a contract-defined call such as `GetOrder`. Either can support the business operation; the choice concerns contracts, client tooling, interaction patterns, and operations.

This article compares conventional gRPC with resource-oriented HTTP APIs using JSON. REST is an architectural style, not another name for HTTP/1.1 or JSON. Separating these layers avoids claiming gRPC is always faster without defining the comparison.

This article connects the [HTTP messages, semantics, and connections overview](/en/notes/network/http-messages-semantics-and-connections/) to the wire-level detail in [HTTP/2 frames, streams, and flow control](/en/notes/network/http2-framing-streams-and-flow-control/). Those notes explain HTTP; this one focuses on API contracts and what a client can actually know when a remote call fails.

## One request, two contract styles

```text
GET /orders/42
Accept: application/json

200 OK
{"id":"42","status":"paid"}
```

In an HTTP API, the path identifies a resource, while methods and status codes express operations/results according to the API contract. JSON is a common representation. Such APIs can use HTTP/2 or HTTP/3; REST does not require HTTP/1.1.

With gRPC, services and messages are commonly described in Protocol Buffers and used to generate client/server code:

```protobuf
syntax = "proto3";

service OrderService {
  rpc GetOrder(GetOrderRequest) returns (Order);
}
message GetOrderRequest { string id = 1; }
message Order {
  string id = 1;
  string status = 2;
}
```

This illustrative schema still needs project-specific packages, code-generation options, and build setup. Clients use generated stubs rather than manually assembling JSON and URLs for each call. A schema helps with types, but does not define what “paid” means, authorization, or retry policy; those remain documented contracts.

In Protobuf, a field number is part of how data is identified on the wire; do not change or reuse a number already in use just to make a schema look tidier. When deleting a field, reserve its number so a future version cannot accidentally assign new meaning to the same bytes. Code generation gives both sides client/server code from a schema, but only proves that the code was generated from one schema version; it does not make deployments compatible in meaning while they roll out at different times. The [official proto3 guide](https://protobuf.dev/programming-guides/proto3/) describes field-number and safe-deletion rules.

Choose streaming when data needs to arrive in a sequence; internal communication alone is not a reason to stream. The four forms—unary, server streaming, client streaming, and bidirectional streaming—differ in direction and message count; they do not create a separate connection for every message. Message order is preserved within each RPC, while the two directions of a bidirectional stream can progress independently. [gRPC core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/) describes these shapes. Stream framing and transport windows belong to HTTP/2 and are covered in the [separate HTTP/2 note](/en/notes/network/http2-framing-streams-and-flow-control/).

## Which Layers Does an RPC Call Cross?

A function call on one machine can pass a pointer and return a result inside the same process. Calling code on another machine requires turning data into a message, sending it over a network, and waiting for a reply. RPC (remote procedure call) hides some of these steps behind client and server stubs. It makes the syntax familiar; it does not turn the network into a local function call.

```text
Client application
  → client stub: encode procedure name + arguments
  → RPC runtime / transport: send request
  → server stub: decode and invoke handler
  → handler runs; server stub encodes result
  → reply returns to the client stub and is decoded
```

A schema can generate the stubs. The client stub converts arguments into an agreed byte representation (marshalling); the server stub validates and decodes them (unmarshalling). A pointer such as `char *` cannot be sent as its raw address because that address is meaningful only in the sender's process. The API must describe data using explicit types and sizes. The wire format must also agree on byte order and numeric representation.

### A schema describes data; an address only locates local data

Consider `write(fd, p, n)` in a C process: `fd` is that process's file descriptor, `p` is an address in its local address space, and `n` is the number of bytes to write. If an RPC request merely copies those three values, the server receives a `p` that does not point to the client's buffer and an `fd` that does not identify a file opened by the server. A stub cannot infer what either value means.

The remote contract must say which resource and data cross the network, for example `WriteChunk(file_id, offset, bytes)`. The client sends a handle or file ID understood by the server's contract, the write offset, and the bytes themselves with their length. The server must still authenticate the caller and authorize access to `file_id`; encoding a handle as bytes does not grant permission. For nested structures or variable-length arrays, the schema must describe their types, lengths, and decoding rules. If relationships between elements matter, the protocol must encode IDs or references by convention; heap addresses, aliases, and cycles are not reconstructed automatically.

Service names are resolved at a different layer from procedure names. For example, a resolver might map the logical name `orders` to an endpoint such as `orders-7.example:443`; after connecting to that endpoint, RPC selects the program/service version and procedure, such as `GetOrder`. A useful path is:

```text
service name → resolver / service directory → host:port → connection → RPC program/version/procedure
```

DNS or a service directory helps locate an endpoint; it does not authenticate the server, authorize a call, or choose a compatible protocol version. RFC 5531 leaves binding a client to a service and transport parameters to higher-level software, separate from the RPC message format.

After connecting, the request must still identify the **RPC program, the program's version, the procedure, and the transaction ID**. These belong to the RPC contract, not the hostname or port. Also distinguish the ONC RPC wire-protocol version from the service API version: a server may support the RPC protocol but not the service version requested by the client. If a procedure is unknown, a version is unsupported, or arguments have the wrong shape, the runtime can reject the call before invoking the handler. A transaction ID correlates a reply with its request; it prevents duplicate execution only if the server deliberately uses it to recognize retries. [RFC 5531 §§8.1, 9](https://www.rfc-editor.org/rfc/rfc5531.html#section-8.1) specifies procedure identification and mismatch cases.

For example, XDR encodes the unsigned 32-bit integer `0x01020304` as four bytes, `01 02 03 04`, in big-endian order. A little-endian machine may keep the same value in memory as `04 03 02 01`; the encoder converts it to the agreed wire representation, and the decoder converts it to the receiver's local representation. The machines therefore need not store numbers the same way in RAM. This is one reason not to send a C struct by copying its memory: byte order, padding, and type widths can all differ. [RFC 4506](https://www.rfc-editor.org/rfc/rfc4506.html) specifies four-byte XDR units and big-endian order.

The same rule shapes variable-length data. An XDR `string` starts with its byte count as a 32-bit unsigned integer, followed by ASCII bytes. If the data is not a multiple of four bytes, the encoder adds 0–3 `00` bytes as padding. Thus `cat` is encoded as `00 00 00 03 63 61 74 00`: its length is **3**; the final byte is padding, not a C-style terminator. `opaque` uses the same count-and-padding layout but can contain arbitrary bytes. If an application needs Unicode text, its contract must specify how text becomes bytes; XDR `string` does not by itself define a Unicode encoding.

A variable-length array is encoded as its element count followed by each element in order. A schema can set limits such as `string<255>`, `opaque<8192>`, or `Item items<100>`; RFC 4506 says a value above the declared bound is an error. With no declared bound, the representable default reaches `2^32−1`, far too large for a service to allocate just because a sender requests it. A decoder should therefore validate lengths, cap message size, and check size arithmetic before allocating memory. An element-count limit alone is also insufficient when each element has a variable size. [RFC 4506 §§3, 4.10–4.13](https://www.rfc-editor.org/rfc/rfc4506.html#section-4.10) specifies padding, strings, opaque data, and counted arrays.

### The Boundary Between an RPC Message, TCP Segments, and IP Packets

The application sees one RPC call as a logical message, but that message does not have to match one network packet. TCP sends a byte stream: one write may be split across multiple TCP segments, while multiple writes may be returned together by one read. TCP preserves byte order and reassembles the stream; the RPC layer needs framing, such as a length header, to know where a call ends. A server must therefore not assume that one `read()` returns one complete request. [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.7) says segment boundaries are not guaranteed to match application read/write boundaries.

A large RPC argument is one logical value, not necessarily one packet. TCP segments and reassembles the byte stream, but RPC framing must still mark the end of a message, and the runtime must limit the size it accepts. With a datagram transport, a lower layer may fragment and reassemble; if the transport limit does not allow it, the RPC runtime must split and reassemble the argument. RPC-level chunking is different from IP fragmentation: chunks can carry a message ID, offset, and length so the runtime can detect missing pieces, but it must then retain state, set timeouts, bound memory, and define retry behavior. “Can send many bytes” does not mean “can safely receive an unlimited amount.”

With UDP, each send creates a datagram. A large datagram may require IP fragmentation; losing one fragment can lose the original packet, and some NATs or firewalls drop fragments. Applications should therefore avoid datagrams that exceed the path MTU. If an application splits a large message across UDP datagrams, it should design each datagram so it can be received and retransmitted independently. If the operation still requires every piece, the application must identify the message and its pieces, detect missing pieces, set timeouts, handle ordering, and retransmit; it must also control its sending rate. There is no maximum payload threshold that works for every network path. [RFC 8085 §3.2](https://www.rfc-editor.org/rfc/rfc8085.html#section-3.2) explains these limits.

### Asynchronous RPC: Send, Then Do Other Work

With a synchronous call, the client's control flow waits for the RPC to finish before continuing. With an asynchronous RPC, the library sends the request and returns control immediately; the client can compute something else or issue more RPCs. When it needs the result, the client waits for outstanding calls to complete and then reads their return data. A simple flow is:

```text
1. Send RPC A → receive a handle/future, but no result yet
2. Do other computation or send RPC B
3. RPC A completes; the library stores its result
4. await(handle A) → retrieve A's result
```

This overlaps network waiting with useful work; it does not make the server process the request faster, guarantee the work survives a server crash, or eliminate timeouts and ambiguous outcomes. If a long-running task must be tracked after the original request ends, the “accepted” response plus operation ID described later in the deadline section is a different API contract from waiting for an asynchronous RPC. [OSTEP, Chapter 48.5](https://pages.cs.wisc.edu/~remzi/OSTEP/dist-intro.pdf) describes the client doing other work and later waiting for the result.

A server that handles one request at a time can let a slow I/O operation block all later requests. A thread pool lets multiple handlers run concurrently, but shared state then needs synchronization. Worker counts and queues also need limits so overload does not accumulate without bound.

### DSM: when a page fault becomes a network request

One approach studied historically was distributed shared memory (DSM): a page fault could make the OS fetch a memory page from another machine, making several machines appear to share one address space. But “reads like RAM” does not mean every read is cheap. Imagine a linked list whose nodes each live on a different machine. To learn where the next node is, the program must read the current node's next pointer; it cannot know the next address until the current page arrives. Remote page faults can therefore form a sequence, with each step waiting for another network transfer. This example follows from the remote-page-fault mechanism; it is not a performance measurement.

For DSM to work well, the programmer must organize data and computation so most accesses stay on pages local to the machine. The more the program must plan around communication, the less it resembles a transparent multithreaded program over shared RAM. If a machine holding a page fails, its data — and pointers into it — may become inaccessible. OSTEP says DSM inspired substantial research but had limited practical impact in the context of that edition; this is the book's historical assessment, not a claim that every form of distributed shared memory is useless today. The design lesson is to expose data-transfer costs and failure boundaries in an API when the application needs to handle them.

## Packet Loss, Timeouts, and Retries

A network may drop packets because a link fails, a device runs out of buffers, or a receiver is overloaded. UDP provides datagrams but does not itself guarantee delivery, ordering, or retransmission. Its checksum can detect some forms of corruption; it does not tell the sender whether the application processed a message.

A reliable protocol can combine **ACK + timer + retry**: the sender keeps the request and starts a timer; if no ACK arrives before it expires, the sender sends again. But silence has several possible explanations:

| What happened | What the client sees | What the server may have done |
| --- | --- | --- |
| The request was dropped | No reply | It never received the request |
| The server processed the request, but the reply was dropped | No reply | It may have completed the side effect |
| The server is slower than the timeout | The client reports a timeout | The handler may still be running |

A timeout therefore says only that the client did not receive a response in time. It does not prove the request never reached the server or undo work already performed. Retrying can repeat a side effect.

A sequence number or request ID lets the server recognize a retransmission. If it remembers a processed request and returns its previous result instead of running the handler again, the client can get an **at-most-once effect while that deduplication state is retained**. The guarantee has limits if the server crashes, discards the record too soon, or does not persist the record atomically with the side effect. “Exactly once” does not follow from an ACK, TCP, or an ID alone; the application still needs an idempotency contract, a retention policy for IDs, and a way to query the result.

When many clients retry a service that is already overloaded, retries can increase the load. Exponential backoff increases the wait after each failure; bound the total duration and number of attempts so requests do not live forever. Retry only operations whose contract makes repetition safe, or use a request ID/idempotency key that the server actually checks.

For gRPC, “supports retries” does not mean every failure is retried automatically. The runtime can retry transparently in some cases where it knows the request never reached application logic; policy-based retries require bounded attempts, retryable status codes, and suitable backoff. A retry attempt is a new call at the transport layer. Once response headers arrive, gRPC considers the RPC committed for retry purposes and will not retry it again; “committed” here describes gRPC retry state, not a business transaction commit. A write still needs application-defined idempotency even when a retry policy allows another attempt. The [gRPC retry guide](https://grpc.io/docs/guides/retry/) explains these boundaries.

### Trace a sequence counter when an ACK is lost

A simple model permits **only one unacknowledged request at a time**. The client sends sequence number 41 and retains the request until it gets an ACK. The server expects 41; after processing that request, it advances to 42. A timeout retry therefore does not automatically invoke the handler again:

| Step | Client | Server | Business effect |
| --- | --- | --- | --- |
| 1 | Sends request `seq=41`; the request is lost | Still expects 41 | Not run |
| 2 | Times out and resends `seq=41` | Receives the expected number, dispatches the handler, then advances its expected value to 42 | Runs once in this model |
| 3 | Has no ACK and retains request 41 | Sends ACK 41, but the ACK is lost | No change |
| 4 | Times out and resends 41 | Sees 41 is older than expected 42; does not invoke the handler again and resends the ACK | Does not run a second time |
| 5 | Receives ACK 41, discards its retained copy; the next request uses 42 | Continues waiting for 42 | Request 41 is acknowledged |

This is a stop-and-wait trace: there are no concurrent requests, the sequence has not wrapped, and the server retains its state. An RPC that returns a result usually needs to cache the result by request ID or let the client query operation status; resending only an ACK can confirm receipt without returning the result. If a server restarts and loses its counter/deduplication record, request 41 may look new and run again. Real systems therefore need session/epoch identity, an ID-retention period, and state that remains consistent with the side effect. A sequence counter does not by itself provide “exactly once” after state loss.

### A finite counter can mistake an old packet after wraparound

The `41` trace deliberately excludes wraparound. A counter that is `w` bits wide has only `2^w` values; after its largest value, it returns to 0. Stop-and-wait limits how many new requests are unacknowledged, but it does not prove that every old retry has disappeared from the network.

Shrink the counter to two bits to make the problem visible: its values are `0, 1, 2, 3`, then it returns to `0`. Suppose the client retransmits request `A` before it receives an ACK: the server receives one copy, while the second retry is delayed. After the client receives the ACK for `A`, it can send new requests.

| Step | Event | Server's expected counter | Result |
| --- | --- | --- | --- |
| 1 | The server receives `A, seq=0`; its second retry is still delayed | `1` | Runs `A` once and ACKs `0` |
| 2 | New requests `seq=1`, `2`, and `3` are processed; the client receives their ACKs | Wraps from `3` to `0` | The counter has reused its first value |
| 3 | The delayed old retry of `A, seq=0` arrives | `0` | It is indistinguishable from a new request; accepting it runs `A` a second time |
| 4 | The new request `E, seq=0` arrives afterward | `1` | It may be treated as a duplicate and not run |

The same sequence value does not identify whether two messages belong to the same **generation** or to different cycles. A 32- or 64-bit counter only postpones reuse; it does not make an identifier that can never repeat. A protocol must bound how many sequence numbers can remain “live” and how long an old copy can arrive, or pair the counter with a session/epoch that is not reused during that period. RFC 1982 defines modulo addition and comparison limits for DNS serial numbers: if a protocol needs to decide which serial is older, values exactly half a sequence space apart have no defined ordering, so values being compared must stay within a window smaller than half the space. This illustrates finite sequence arithmetic but is not an RPC duplicate-detection specification. If the server must retain at-most-once effects across restart, its deduplication state must remain consistent with the side effect, and a record must not be discarded while an old request can still arrive.

### One call crosses several identity scopes

“Same request” can mean different things at different layers. These values are not interchangeable:

| Identity | Scope | What question does it answer? | What does it not prove? |
| --- | --- | --- | --- |
| TCP sequence number | One direction of one TCP connection | Which bytes were sent or acknowledged in this byte stream? | That a handler ran or a business transaction committed |
| HTTP/2 stream ID | One stream on one connection | Which HEADERS/DATA belong to this transport exchange? | That a retry on a new stream is the same business operation |
| RPC method, such as `PaymentService/Charge` | Service contract | Which kind of operation did the client ask for? | Which attempt this is, or whether it can be deduplicated |
| Operation ID/idempotency key | Application contract | Do these attempts represent the same business effect? | Anything unless the server stores and checks the key with the result/side effect |
| Trace ID | Observability trace | Which logs/spans across services belong to this path? | That the request ran once or the data is durable |

In gRPC, metadata can carry tracing or custom values in HTTP/2 headers, but metadata is only a key/value channel; it does not assign idempotency semantics to a `request-id`. For a key that must remain stable across retries, the contract must define who creates it, how long it is retained, how concurrent duplicates are handled, and how the result is stored consistently with the side effect. The [gRPC metadata guide](https://grpc.io/docs/guides/metadata/) distinguishes metadata used for tracing/authentication from call semantics.

## Why a Remote Call Is Not a Local Function

A local call usually returns a result or an error inside the same process. An RPC may fail before sending, after the server has processed the request, or while the server is replying. It also has to locate the service by name or address, encode data into a wire format, define message boundaries over the transport, and choose synchronous or asynchronous behavior. One message may span multiple TCP segments; large UDP messages have different limits.

TCP gives one live connection an ordered byte stream and retransmits lost data. A TCP ACK confirms bytes at the transport layer; it does not confirm that the handler committed a business operation. If a connection drops after a payment handler ran, the client may still not know the outcome. Do not read the book's example of “extra ACKs” as a fixed packet count: transport ACKs can be combined or piggybacked. The design boundary that matters is the difference between confirming delivery and confirming a business effect.

When reading logs, distinguish each kind of confirmation: a **TCP ACK** says the peer's TCP accepted a byte range; an **RPC receipt ACK** may only say the runtime received or queued a request; an **RPC response** carries the procedure result; whether that result is durable belongs to the application and storage contract. If RPC runs over UDP, the RPC/application layer must choose timeout, retransmission, and duplicate-detection policies. Over TCP, the transport usually handles byte retransmission, but a broken connection can still leave the business outcome ambiguous. OSTEP's warning about redundant ACKs is a trade-off when multiple layers acknowledge message delivery; it does not mean the result-bearing response can be removed or that a TCP ACK proves a commit. [RFC 5531 §§5–6](https://www.rfc-editor.org/rfc/rfc5531.html#section-5) separates transport semantics from service binding and describes the retry/duplicate-detection responsibility for UDP.

Choosing UDP or TCP is therefore a protocol decision. With UDP, the application builds whatever delivery behavior it needs; TCP provides a reliable byte stream within a connection; the RPC still needs deadlines, error codes, retry rules, and handling for ambiguous outcomes. The ONC RPC specification leaves timeouts, retransmission, and duplicate detection to the RPC or application layer rather than providing them as universal guarantees for every remote procedure ([RFC 5531](https://www.rfc-editor.org/rfc/rfc5531.html)).

### Read Figure 1.1 as a call graph

Figure 1.1 in the book places five business capabilities around an e-commerce flow: **Product** searches and reads products, **Cart** holds basket items, **Checkout** reads the basket and coordinates the order, **Payment** calls a payment gateway, and **Shipping** connects to a carrier. Checkout calls the services it needs through clients generated from their contracts; an API gateway sits at the public boundary. CI/CD, the container runtime, and observability support building, running, and tracing those calls.

This is one example for seeing several kinds of boundary at once, not a formula that every product should split into exactly five services. Ask which capabilities need separate ownership, data, and change lifecycles; each network call adds failure modes and operating cost. The next trace follows only the Checkout → Payment edge to show how a lost response can leave the business outcome unknown.

### Trace: a TCP ACK does not confirm that a payment completed

Figure 1.1 in the book follows a Checkout service calling Payment in an e-commerce product. Trace the same call when its response is delayed or lost:

| Step | What happens | What can Checkout conclude? |
| --- | --- | --- |
| 1 | Checkout calls `PaymentService/Charge` with a 2-second deadline, `operation_key=pay-731`, and trace context. | There is an RPC attempt for operation `pay-731`; the method name selects an operation. |
| 2 | Payment’s TCP acknowledges the bytes; Payment receives the request, checks the key, charges successfully, and stores the result for that key. | The TCP ACK confirms transport bytes only; it does not confirm the handler or transaction. |
| 3 | The response does not arrive before the deadline. The client receives `DEADLINE_EXCEEDED`. | It cannot conclude the payment did not run: gRPC can return this status even when a state-changing operation completed successfully. |
| 4 | The application looks up `pay-731` or retries with the same key; Payment finds the stored result instead of charging again. | The previous result can be returned if the server actually enforces the idempotency contract. |

If a retry carries a different key, or the server does not store the deduplication result consistently with the charge, the retry may create a second charge. A new key defines a new operation under this contract. A `trace_id` helps find logs but cannot replace an idempotency key. `DEADLINE_EXCEEDED` is an RPC status; it does not say whether a transaction rolled back. The [gRPC status-code guide](https://grpc.io/docs/guides/status-codes/) explicitly notes that the deadline can expire after a state-changing operation succeeded.

## Verify the Result End to End

Checksums in UDP, TCP, or a link layer can detect some transmission errors within each layer's scope. They do not prove that the source file was correct, that a buffer was not changed before sending, or that the destination wrote the data correctly to disk. If the requirement is “does the destination file contain the source file's exact contents?”, both endpoints need a check after transfer and storage: compute a digest over the source, read the destination back, and compare it with a trusted expected value.

This is the end-to-end argument: lower layers can improve performance and reduce errors, but only the application at both endpoints can verify the complete property it actually needs. An ordinary checksum helps detect accidental errors; to resist deliberate modification, the expected value must be authenticated or protected with an appropriate MAC or signature.

## Which layer contributes the cost?

Conventional gRPC runs over HTTP/2, allowing multiple streams on a connection instead of requiring a separate connection per RPC. HTTP/1.1 also supports connection reuse; it does not inherently reopen TCP for every request. HTTP/2 multiplexing does not remove all blocking: TCP packet loss can affect multiple streams sharing the connection.

Protocol Buffers encodes fields with numeric identifiers, wire types, and values instead of repeating JSON field names. This can reduce payload size and serialization costs for some workloads, but neither smaller messages nor faster calls are universal guarantees. HTTP/2's HPACK compresses headers, separately from message-body compression.

If a database query takes most of a request's 200 ms, reducing some serialization work does not automatically make the request fast. Compare equivalent data, TLS, connection reuse, concurrency, compression, and server work. Examine throughput and latency percentiles, not just a mean.

## Browsers, caches, and tooling affect the choice

| Need | What to examine |
| --- | --- |
| Browser clients | Native gRPC is not used like ordinary fetch; gRPC-Web with a proxy/adapter is one option with its own feature limits |
| Partner API | Can clients use schemas, code generation, and gRPC tools? HTTP/JSON is often easier to start with using common HTTP tooling |
| A very small system | With only a few services, maintaining `.proto` files, code generation, and client distribution may cost more than the benefit; evaluate a concrete need before adding the framework |
| Polyglot services or several SDKs | Schemas and generated stubs reduce hand-written glue, but every consumer still needs a clear update and schema-compatibility process |
| CDN/proxy caching | HTTP GET can use cache semantics when responses permit it; authorization, headers, and privacy still matter |
| gRPC caching | RPCs commonly use POST, without ordinary GET-cache behavior, but application or RPC-aware caching remains possible |
| Payload inspection | JSON is readable directly; protobuf needs schema-aware decoding tools, rather than being meaningless bytes |
| Bridging | gRPC-Gateway maps HTTP/JSON to RPC; mappings, errors, and operations still need design |

These are decision factors, not a rule assigning REST outside and gRPC inside. Public gRPC and internal HTTP APIs can both be appropriate. Choose for consumers and required capabilities. For external consumers, publish a schema/client SDK or clear calling documentation; a gateway also needs deliberate error and semantic mapping rather than an assumption that the two APIs are identical. Authentication, authorization, and rate limits are separate policies; choosing gRPC does not configure them.

For a public resource-oriented API, stable and consistent resource and endpoint names help consumers understand the documentation and find the right path. An SDK can package request construction and response handling so consumers do not have to assemble every detail themselves, but it is also an artifact that must be released, versioned, and supported alongside the API contract. An SDK does not replace endpoint documentation, compatibility rules, or the meaning of errors.

## A deadline is not a rollback

Without a deadline, callers can wait beyond the useful lifetime of a request. A Go client can pass a context with a deadline:

```go
ctx, cancel := context.WithTimeout(parent, 2*time.Second)
defer cancel()

response, err := client.GetOrder(ctx, request)
if err != nil {
    return err
}
_ = response
```

The fragment assumes a parent context, generated client, and correctly typed request, inside a function returning error; import context/time. The client may receive `DEADLINE_EXCEEDED` when the deadline expires; the server runtime signals cancellation, but the application must check the context and stop work that can still be stopped. A committed side effect is not automatically undone. A deadline is an absolute point in time; a timeout is a duration from the start. The gRPC guide says deadline propagation is enabled by default in Go: when Checkout calls Payment with that context, the downstream call uses the remaining time instead of receiving a fresh two seconds. Propagating the budget as a timeout also avoids requiring the machines’ clocks to match exactly. The [gRPC deadline guide](https://grpc.io/docs/guides/deadlines/) explains propagation and server cancellation.

For work expected to outlast a short caller deadline, an API can record the request under an operation ID and return an “accepted” status; the client then queries that ID for progress or the result. This is an **acceptance acknowledgment**, not proof of completion. Retrying the original request with the same idempotency key should refer to the same operation rather than create another job. The contract still needs to define terminal states, result-retention time, and what happens if the server stops mid-operation.

If a payment RPC times out, that error alone does not establish that no charge occurred. Before retrying, consider idempotency keys, status lookup, and the RPC contract. A circuit breaker can reduce repeated calls to a failing dependency, but does not replace deadlines or reverse side effects.

## Long-lived connections, security, and balancing

One HTTP/2 connection can carry many RPCs. Connection-level balancing can concentrate traffic on a backend; gRPC-aware L7 proxies or client-side balancing are options depending on topology, not a universal requirement to deploy Istio/Envoy.

Configure TLS and client identity for the environment. gRPC supports secure transports and insecure configurations; using gRPC does not prove TLS is enabled. Interceptors can implement authentication, authorization, logging, or call policies, but must cover relevant unary/stream paths. The [authentication documentation](https://grpc.io/docs/guides/auth/) distinguishes channel and call credentials.

Document schema evolution, deadlines, errors, retries, and observability alongside message types. These determine operability beyond the JSON-versus-protobuf choice.

## Check the decision

**Does an HTTP API become gRPC by using HTTP/2?** No. The HTTP version is a transport choice; gRPC also defines RPC, message, status, and tooling conventions.

**Does resolving the name `orders` tell the client which procedure to call?** No. The resolver finds an endpoint; the RPC contract must still select the right service/program, version, and procedure.

**Can the client send `char *` or a file descriptor unchanged for the server to use?** No. The address and descriptor belong to the client process; the protocol must carry data or a handle meaningful to the server, along with the required length and access rules.

**For an XDR `string "cat"`, is the length 3 or 4? Does the final `00` count?** The length is 3 ASCII bytes. The fourth `00` is padding to make the encoded data a multiple of four; it is neither content nor a terminating NUL.

**Must a gRPC backend be abandoned for browser support?** No. A bridge or separate HTTP API is possible, with implementation costs and feature constraints.

**Does a transport ACK confirm a business result?** No. It acknowledges transport bytes. The RPC response and application contract describe the operation result; after a timeout or lost response, look up a stable operation key/status instead of inferring rollback.

**Are a TCP sequence number, HTTP/2 stream ID, RPC method, idempotency key, and trace ID all the same request ID?** No. They identify byte positions, one transport stream, an operation type, one business operation across attempts, and a diagnostic trace respectively. Only an application-defined key can carry deduplication meaning, and only when the server enforces it.

**Why is an old `seq=0` dangerous after a two-bit counter wraps?** When the server expects `0`, the counter alone gives the old copy and the new request the same identity. The protocol needs a generation or a lifetime/window rule that prevents ID reuse while an old copy can still arrive.

## Sources

- [gRPC Microservices in Go, Chapter 1: Introduction to Go gRPC microservices](https://www.manning.com/books/grpc-microservices-in-go), physical PDF pp.20–30; includes Figure 1.1 and the Checkout-to-Payment example. The book introduces use cases; protocol/implementation guarantees below are checked against official documentation.
- [gRPC core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/): service definitions, generated stubs, four RPC shapes, and message-order scope.
- [gRPC deadlines](https://grpc.io/docs/guides/deadlines/), [retry](https://grpc.io/docs/guides/retry/), [status codes](https://grpc.io/docs/guides/status-codes/), and [metadata](https://grpc.io/docs/guides/metadata/): deadline/cancellation propagation, retry commitment, operation status, and metadata scope.
- [Protocol Buffers proto3 language guide](https://protobuf.dev/programming-guides/proto3/): message schemas, field identifiers, generated code, and compatibility constraints.
- [HTTP/2 RFC 9113](https://www.rfc-editor.org/rfc/rfc9113.html) and the official [gRPC HTTP/2 mapping](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md): underlying framing and transport mapping; see also the [HTTP/2 note](/en/notes/network/http2-framing-streams-and-flow-control/).

## Further reading

Further reading: [OSTEP, “Distributed Systems”](https://pages.cs.wisc.edu/~remzi/OSTEP/dist-intro.pdf), §§48.3–48.5 in online v1.10 (the supplied v0.91 PDF calls it Chapter 47, §§47.3–47.5); [ONC RPC RFC 5531 §§5–6](https://www.rfc-editor.org/rfc/rfc5531.html#section-5); [XDR RFC 4506](https://www.rfc-editor.org/rfc/rfc4506.html); and [RFC 1982, §§2–5 on serial-number arithmetic](https://www.rfc-editor.org/rfc/rfc1982.html). RFC 1982 is a DNS serial-number example, not an RPC specification. For API implementations, see [gRPC-Web](https://github.com/grpc/grpc-web), [gRPC-Gateway](https://github.com/grpc-ecosystem/grpc-gateway), and [HTTP/2 RFC 9113](https://www.rfc-editor.org/rfc/rfc9113).

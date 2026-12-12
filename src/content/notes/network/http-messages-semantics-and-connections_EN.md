---
title: "HTTP Messages, Semantics, and Connections"
category: "Network"
tags: ["network", "http", "protocol", "connections", "request-response"]
description: "Follow a request from application meaning to its wire representation; distinguish HTTP/1.1, HTTP/2, HTTP/3, connection reuse, retries, and transactions."
updated: 2026-11-01
translationKey: "network/http-messages-semantics-and-connections"
sources:
  - title: "The Design of Web APIs, Second Edition, Chapter 4: Representing operations with HTTP"
    url: "https://www.manning.com/books/the-design-of-web-apis-second-edition"
  - title: "Transmission Control Protocol (TCP) RFC 9293"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "HTTP Semantics (RFC 9110)"
    url: "https://www.rfc-editor.org/rfc/rfc9110.html"
  - title: "HTTP/1.1 (RFC 9112)"
    url: "https://www.rfc-editor.org/rfc/rfc9112.html"
  - title: "HTTP/2 (RFC 9113)"
    url: "https://www.rfc-editor.org/rfc/rfc9113.html"
  - title: "HTTP/3 (RFC 9114)"
    url: "https://www.rfc-editor.org/rfc/rfc9114.html"
  - title: "QUIC Transport Protocol (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
  - title: "Using TLS to Secure QUIC (RFC 9001)"
    url: "https://www.rfc-editor.org/rfc/rfc9001.html"
  - title: "QUIC Loss Detection and Congestion Control (RFC 9002)"
    url: "https://www.rfc-editor.org/rfc/rfc9002.html"
  - title: "Fielding Dissertation, Chapter 5: Representational State Transfer"
    url: "https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm"
---

When an application calls an API, we often say, “The client sends an HTTP request.” That phrase bundles together several different jobs: what the application intends to send, what meaning HTTP assigns to the request, how an HTTP version represents the message, and how the transport moves the data across the network. Keeping these layers separate helps explain why one connection can carry many requests, why a timed-out request may already have been processed, and why HTTP/1.1, HTTP/2, and HTTP/3 do not use the same message framing.

## 1. Separate meaning, message, and connection

Imagine a client creating an order. At the application level, the operation is “create an order.” HTTP expresses it through a method, target, fields, and possibly content. The HTTP version frames that information according to its own rules. TCP or QUIC then transports it between connection endpoints.

```text
Application intent
        ↓
HTTP semantics: method, target, status, representation
        ↓
HTTP message / stream for the selected version
        ↓
Transport: TCP or QUIC
        ↓
IP network and any intermediaries
```

Each layer answers a different question. A method describes the request’s semantics; message framing lets the receiver identify which bytes belong to a request or response; a connection is the communication path currently in use; and the transport has its own delivery contract. A reliable TCP connection still does not know where one HTTP request ends and the next begins. Conversely, an HTTP `201` status reports the result of creating a resource according to HTTP semantics; it does not say how many TCP segments carried the bytes.

This connects to [the TCP/IP model and encapsulation](/en/notes/network/tcpip-layers-and-encapsulation/) and [TCP as a reliable byte stream](/en/notes/network/tcp-service-byte-stream/). The companion note on [designing HTTP operations for a Go API](/en/notes/go/api-http-operations-and-representations/) goes deeper into choosing methods, statuses, and representations for an API.

## 2. An operation becomes a request and a response

A client does not directly send “the server’s function.” It creates an HTTP request that states the operation and the data needed to perform it. A server or intermediary receives the request, interprets it using HTTP semantics, and sends a response. A response has a status and metadata, and it may also contain content.

In the example in *The Design of Web APIs*, a shopping application searches for Blu-ray products with `GET /products?type=BD`. `GET` expresses a read; `/products` identifies the collection; and `type=BD` filters the result. A `200 OK` response carries the matching product list in its body. The example illustrates an important design sequence: begin with the capability and data needed by the operation, then decide how HTTP should represent them.

A request/response exchange is one logical HTTP interaction. It does not necessarily require a new connection. A connection may already exist, carry this exchange, and then be reused for another one.

## 3. Requests and responses have their own structure

In HTTP/1.1, a request has a request line, header fields, a blank line, and optional content. A response has a status line, fields, a blank line, and optional content. In simplified form:

```http
GET /products?type=BD HTTP/1.1
Host: shop.example
Accept: application/json

```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: 36

[{"id":"731","name":"Cowboy Bebop"}]
```

These examples are deliberately compact; check the content length before using a raw message as actual transmitted data. A request line contains the method, request target, and HTTP version. A status line contains the version, status code, and reason phrase. Header fields add metadata such as media type, authentication, caching, and framing.

HTTP/2 and HTTP/3 still carry HTTP semantics, but on the wire they use frames and streams instead of an ASCII request line followed by headers as in HTTP/1.1. Opening an HTTPS/2 packet capture therefore may not show a readable `GET /...` line. The application still has a request and response even though their wire representation is different.

## 4. A target identifies a resource, not a database table

A request target usually contains a path and may also contain a query. For example, `/products/731` can identify one product, while `/products` identifies a collection. A path can express a parent-child relationship: `/merchants/42/products/731` suggests which catalog contains the product.

An API path is not a database schema. `/products/731` does not have to be a filename, directory, or primary key in a table. A resource is a concept exposed by the API; its representation might come from one table, several tables, a cache, or a calculation. The URI identifies the resource through the API contract, while the provider keeps its implementation behind the interface.

The book recommends meaningful paths, avoiding cryptic abbreviations, including an identifier when needed to distinguish an element, and expressing collection/element relationships with a clear pattern such as `/products` and `/products/{productId}`. These patterns help consumers understand the relationship. They are useful design choices, but they are not by themselves proof that an entire API is RESTful.

## 5. Put request data in the right place

The book divides input into three kinds because each answers a different question:

- A **resource identifier** identifies the resource being acted on. When it participates in identifying the resource, put it in the path, as in `/products/731`.
- A **resource modifier** changes how results are selected or transformed without changing the main resource, such as the filter `type=BD`; it usually belongs in the query.
- A **resource representation** is the content used to create or update state; it usually belongs in the body.

Header fields carry metadata under defined contracts: `Authorization` carries authentication information, `Content-Type` describes the content’s media type, and `Accept` states which representations the client can handle. Do not put every value in the query just because it is easy to concatenate. Queries can appear in logs or browser history, have practical size limits, and are not the right place for a large representation.

A category ID can be an identifier when reading a category (`/categories/17`) and a modifier when searching for products (`/products?category=17`). Its location depends on its role in the operation, not its data type. Before creating a separate endpoint for every filter, check which capability the consumer actually needs; a distinct screen in the user interface does not automatically require a distinct API operation.

## 6. A representation is an exchange format, not a stored record

A body can carry JSON, XML, text, an image, or other bytes. A representation describes how a resource is exchanged; the server does not have to store the body exactly as received. An API might accept JSON, validate it, map it to an internal model, and write it across several tables. The consumer does not need to know that physical schema.

`Content-Type` describes the representation in a body. `Accept` tells the server which representations the client can accept. This is part of content negotiation: the two sides choose a suitable representation without creating a new URI for every format. When a resource is created, the response commonly contains its representation or enough information to retrieve it; a `Location` field can identify the created resource’s URI.

An HTTP response has two places for data: fields and body. Standard metadata such as `Location` fits in a field; a representation of an order, a result list, an empty list, or error details usually belongs in the body. Do not make consumers infer the entire error from the status code alone.

## 7. A method carries semantics; it is not a decorative verb

The method is part of the request’s semantics. The same path with different methods can represent different operations. The book summarizes common mappings:

| Intent | Common method | What must remain true |
|---|---|---|
| Read or search a collection | `GET` | The client is not requesting a business-state change |
| Create a child resource or process according to the target resource’s meaning | `POST` | It may create a resource or perform an action; do not assume retry is safe |
| Replace a representation at the target | `PUT` | Send replacement state according to the resource contract |
| Apply a partial change | `PATCH` | Exact meaning depends on the patch format and contract |
| Remove a resource under the API’s semantics | `DELETE` | “Delete” need not mean physical database erasure |

Do not choose a method only because an endpoint has a verb in its URL. Start with the capability, resource, and effect the client is requesting. For example, “cancel an order” might change the order’s state with `PATCH`, or be modeled as an action resource; `DELETE` fits only if the API wants to expose deletion semantics for that resource.

`POST` has a broad meaning: ask the target resource to process content according to that resource’s semantics. It can therefore represent operations that do not fit CRUD. `PUT` can create a resource at a client-chosen URI or replace the resource at that URI; `POST /products` is often more appropriate when the server generates a new identifier. See [the HTTP operation design note](/en/notes/go/api-http-operations-and-representations/) for deeper API design examples.

## 8. Safe and idempotent answer different questions

**Safe** asks whether the client is requesting a change to business state. RFC 9110 defines `GET`, `HEAD`, `OPTIONS`, and `TRACE` as safe methods. The server may still write access logs or perform internal side effects; those are not state changes requested by the client.

**Idempotent** asks whether one or more identical requests have the same intended effect on the server. `PUT`, `DELETE`, and safe methods are idempotent under the standard. A second `DELETE` might receive a different response from the first, while its intended effect—the resource is absent—remains the same. Idempotence does not prevent the server from recording each request in an audit log.

| Property | What does it ask? | Example |
|---|---|---|
| Safe | Is the client asking for a business-state change? | `GET /products/731` |
| Idempotent | Do repeated identical requests preserve the intended effect? | `PUT /products/731` with the same representation |

Do not infer that “every request can be retried” just because a connection closed. If the client has not received a response to `PUT`, retrying usually preserves the intended effect. Retrying `POST` might create a second resource. A client should automatically retry a non-idempotent request only when it knows that the specific operation is actually idempotent or can determine that the first attempt was never applied. This distinction matters in the trace below.

## 9. A status describes the HTTP outcome, not everything about the system

A status code has three digits. Its class helps interpretation when the client does not recognize a specific code:

- `1xx`: information about the progress of the exchange.
- `2xx`: the request succeeded according to the relevant semantics.
- `3xx`: a redirect is needed or available.
- `4xx`: the request cannot be processed as sent, often because of input, authorization, or the target resource.
- `5xx`: a server or gateway could not complete the request because of a service-side failure.

A few choices need careful interpretation:

- `200 OK`: the operation completed and the response may contain a representation. A search with no matches can still return `200` with an empty list.
- `201 Created`: the request created one or more resources. If supplied, `Location` identifies the primary created resource; if absent, the target URI can identify it.
- `202 Accepted`: the request was accepted for processing, but processing has not finished. It does not promise that the work will eventually succeed; the API often needs a way to check its status.
- `204 No Content`: the operation succeeded, but the response has no content.
- `404 Not Found`: the target resource was not found. It is not the same as an existing collection that currently has no elements matching a filter.

For each operation, check three error groups: missing or invalid query/body input needs an error path such as `400`; a path containing an identifier needs a not-found case (`404`); and every operation needs a way to handle unexpected server failures (`500`). Choose a status after listing the outputs and failure cases. “The product does not exist” and “the search returned an empty result” are different situations. The API should also describe an error body well enough for the consumer to choose what to do next.

## 10. How HTTP/1.1 frames a body

HTTP/1.1 uses textual request/status lines and header fields over a TCP byte stream; the message body can contain binary data. Lines end with CRLF, and a blank line separates fields from the body. The receiver must know exactly when the current message ends, especially because another request may follow on the same connection.

`Content-Length` states the number of content bytes. With `Transfer-Encoding: chunked`, chunks and a terminating marker define the end. An HTTP/1.1 request without content ends immediately after its header section; its body length is not determined by waiting for the client to close the connection.

For some responses, when no other framing rule applies, closing the connection can delimit the body. The recipient can read the response to completion, but that connection cannot be reused because it has closed. Some responses have no body by semantics, such as a response to `HEAD` or a `204` status; therefore, use both the method/status and framing fields to find the boundary.

Length is measured in **bytes**, not in the number of characters a reader sees. UTF-8, spaces, or newlines can make the byte count differ from a visual guess. If `Content-Length` and `Transfer-Encoding` conflict, a proxy and server might parse different message boundaries; RFC 9112 treats this as an error with request-smuggling risk. Framing needs one clear interpretation, not “best effort” that varies by hop.

A `GET` or `DELETE` request can contain content at the framing level, but HTTP does not define general semantics for content on those methods. Clients should avoid sending it unless the origin and intermediaries have agreed how to handle it. A server might reject such a message. Thus the simple advice “GET has no body” is a useful convention for most APIs, not a claim that an HTTP parser cannot encounter body bytes.

## 11. Persistent connections let a client reuse one TCP path

HTTP/1.1 defaults to persistent connections. After receiving a complete response, a client can send another request on the same connection instead of opening another TCP connection for every request. Reuse saves another transport setup and can reduce latency.

Reuse works only while each message has its own framing and both sides keep the connection open. `Connection: close` indicates that the connection will not persist after the current response. A server or intermediary may also close a connection because of an idle timeout, resource limit, or error. “Persistent” therefore means reusable, not that a socket lives forever.

A client connection pool often keeps several connections ready for one origin. A pool reduces repeated setup, but it does not turn requests on that pool into a stateful conversation or a transaction. Each request still needs to carry the information required to understand it.

## 12. HTTP/1.1 can pipeline, but it does not multiplex like HTTP/2

An HTTP/1.1 client can send multiple requests without waiting for their responses; this is pipelining. If all requests are safe, the server may process them in parallel but must send their responses in receive order. After a non-idempotent method, a client should wait for that method’s final response before pipelining the next request, unless it can detect and recover from partial failures. If the connection breaks, the client might not know whether the earlier operation changed state; response ordering does not make that operation safe to retry.

In common usage, a client waits for the response before sending another request on that connection, or it uses multiple TCP connections. Pipelining does not provide an independent stream ID for every request. This is an important difference from HTTP/2: reusing one connection does not mean every version multiplexes exchanges in the same way.

## 13. HTTP/2 combines multiple streams on one TCP connection

HTTP/2 represents requests and responses with binary frames. `HEADERS` frames carry message metadata, `DATA` frames carry content, and a stream ID tells the receiver which exchange owns a frame. One HTTP/2 connection can have multiple concurrent streams and interleave their frames.

```text
One TCP connection
  ├─ stream 1: request A  ↔ response A
  ├─ stream 3: request B  ↔ response B
  └─ stream 5: request C  ↔ response C
```

Streams let a client combine multiple exchanges without opening a separate TCP connection for every request. Flow control limits how much DATA a sender may transmit based on the window advertised by the receiver. It regulates data in transit; it does not automatically bound every queue or all work remaining inside the application. But all streams still use the same TCP byte stream. If a TCP segment is lost, TCP waits for retransmission to deliver bytes in order; later frames in the same connection can be held back even if they belong to a different stream. HTTP/2 multiplexing therefore reduces some kinds of waiting, but does not eliminate every effect of packet loss. The note on [HTTP/2 framing, streams, and flow control](/en/notes/network/http2-framing-streams-and-flow-control/) examines frame structure, per-stream windows, and the shared connection window in more detail.

HTTP/2 changes framing and how requests are combined; it does not change the meaning of `GET`, `POST`, `201`, or `Content-Type`. The application can still think in request/response terms while a packet capture shows binary frames.

## 14. HTTP/3 preserves HTTP semantics and changes the transport

HTTP/3 maps HTTP semantics over QUIC. QUIC runs over UDP and provides reliable streams and flow control; RFC 9001 specifies how TLS 1.3 is used to secure QUIC, while RFC 9002 describes loss detection and congestion control. “Uses UDP” therefore does not mean that the application must accept lost requests: HTTP/3 relies on QUIC to provide ordered delivery within each stream.

Each request/response pair uses a QUIC stream. If one stream has to wait for retransmission, data on another stream can continue; this differs from HTTP/2 streams that may all be held behind a missing byte in TCP. Congestion control regulates sending over the shared connection/network path; it does not provide a separate budget for each HTTP stream. A large transfer can therefore compete with other streams for sending capacity. HTTP/3 does not make network congestion disappear.

HTTP/3 is not HTTP/1.1 moved onto UDP. Application-level semantics are preserved, but frame format, stream model, connection establishment, and error handling follow HTTP/3 and QUIC rules. Identify the version before reading packets or inferring message boundaries.

## 15. An intermediary can create several connections along the path

A client may connect to a forward proxy, CDN, load balancer, or reverse proxy before its request reaches the origin. A proxy commonly terminates the client-side connection and opens another upstream connection. Connections A and B are separate transport connections even though they take part in the same logical request.

```text
client ── connection A ── proxy/load balancer ── connection B ── origin
```

An intermediary might receive HTTP/2 from the client and send HTTP/1.1 to the server. The client and server therefore do not necessarily use the same HTTP version or share one physical connection. An intermediary may route, cache, authenticate, compress, or transform a representation under its permissions and configuration; some fields have meaning on only one hop. Observing one hop does not by itself show whether the origin applied the request.

This is a useful consequence of a layered architecture: each participant works with the adjacent layer it understands. It also adds latency and additional places where a timeout, connection close, or gateway error can happen. When diagnosing a failure, draw the individual hops instead of assuming there is always one socket from browser to application.

## 16. Trace two requests over one HTTP/1.1 connection

An order is created and then read. Assume the client already has an open HTTP/1.1 connection to the server:

| Order | Client sends | Server returns | Meaning |
|---|---|---|---|
| 1 | `POST /orders` with a body describing the order | `201 Created`, `Location: /orders/731`, and a body describing the new order | An operation creates a resource |
| 2 | `GET /orders/731` | `200 OK` with the order’s current representation | An operation reads the resource just created |

The server frames every message independently. After it has read the full body and response for step 1, it can read request 2 on the **same TCP connection**. If a client uses a proxy, the request may be forwarded through a different upstream connection. The two requests are still two exchanges: each has its own method, target, input, and response.

The trace also shows why status and body need to agree. If the first response is `201`, the consumer needs a way to identify the new resource—commonly `Location`—and can use the response body to learn its initial representation.

## 17. A timeout does not tell the client whether a request ran

Suppose the server receives `POST /orders`, writes the order to the database, and sends `201`. But the connection breaks before the response reaches the client. The client sees a timeout; the server has completed the operation. From the client’s perspective, “no response received” does not mean “the server did not receive the request.”

```text
client sends POST
       ↓
server processes it and creates the order
       ↓
server sends 201 ── response is lost on the way back
       ↓
client sees only a timeout
```

If the client sends the same `POST` again, the server might create a second order. This is why RFC 9110 distinguishes idempotent methods and advises against automatically retrying a non-idempotent method when its actual semantics are unknown. For a create-order operation that needs safe retries, an API can define an idempotency key: the server stores a result associated with the key, returns that result when it receives the same operation again, and rejects reuse of the key with a different payload. That mechanism must be implemented at the application layer; adding a header named `Idempotency-Key` without correct storage and checks does not create the guarantee.

`PUT` and `DELETE` have idempotent semantics, but that does not automatically eliminate every internal side effect. A server may write an audit log for every received request; the intended effect requested by the client is what must remain stable. Retries still need appropriate timeouts, limits, and policy.

## 18. A connection is not a transaction

Two requests on the same connection do not automatically form one transaction. HTTP does not promise that multiple messages on one socket commit or roll back as a unit. If the first POST succeeds and the second GET fails, the resource can still exist. If both requests change state, each operation follows its own API and storage contract.

A single HTTP request might invoke a handler that opens a database transaction to protect several internal writes. But that transaction comes from the application and database, not the HTTP connection. Likewise, a `200` response only reports the status the server sent; it does not prove that every related service is consistent.

When a business process needs multiple steps to stay coordinated, design an operation or workflow that makes that requirement explicit: for example, a checkout resource, a way to track its status, or an appropriate transaction/saga mechanism. Do not rely on “sending requests one after another on the same socket” for atomicity.

## 19. HTTP and REST are related, but not interchangeable

HTTP is a protocol with semantics, messages, and versions. REST is an architectural style for distributed systems. Using HTTP does not automatically make an API RESTful; putting resources in paths and using standard methods are only part of the story.

Fielding describes REST through client/server separation, stateless interaction, caching, a layered system, a uniform interface, and optional code-on-demand. The uniform interface also includes identifying resources, manipulating resources through representations, self-descriptive messages, and hypermedia that guides application state. “Stateless” means each request carries enough information to be understood without relying on server-stored conversation context; it does not mean a server stores no orders, users, or business data.

Chapter 4 of the book focuses on turning an operation into a resource path, method, input location, status, and output. It also offers three ways to represent a non-CRUD operation such as “check out”: use an action resource (`POST /check-out`), turn the action into a business concept (`POST /checkouts`), or focus on the result (`POST /orders`). There is no single path that is correct for every domain; start from the capability and business concept. An action resource does not automatically make an API “non-RESTful”; semantics and architectural constraints matter more than debates over plural or singular nouns.

## 20. Three HTTP versions, three views of the wire

| Version | Framing | Common transport | How multiple exchanges work | What to remember |
|---|---|---|---|---|
| HTTP/1.1 | Text lines and fields; body framed by length or transfer coding | TCP; TLS can be used | Reuse a connection; pipelining keeps response order | TCP is a byte stream; framing errors can shift boundaries |
| HTTP/2 | Binary frames associated with stream IDs | TCP, commonly over TLS | Multiple streams multiplexed over one connection | Streams share TCP ordering and can be held up by packet loss |
| HTTP/3 | Binary frames on QUIC streams | QUIC over UDP, with TLS 1.3 | Each exchange uses a QUIC stream | Streams make delivery more independent, but still share connection congestion |

These versions share HTTP semantics at the level of methods, statuses, field semantics, and resources. They differ in wire representation and transport mapping. A server supporting all three is not exposing three different APIs; conversely, one cannot read HTTP/1.1 bytes and apply its line-based framing rules to HTTP/2 or HTTP/3.

## 21. When a request fails, follow the right layer

When a client sees a timeout, unexpected status, or truncated response, ask in order:

1. **What was the application trying to do?** Were the operation, resource, and input correct?
2. **Are the HTTP semantics consistent?** Does the method fit the intent, and do status and body report the same outcome?
3. **Was the message framed correctly?** Does HTTP/1.1 have valid `Content-Length` or transfer coding; is the HTTP/2 or HTTP/3 stream/frame complete?
4. **Which connection or stream had a problem?** Client-to-proxy or proxy-to-origin? Was a TCP connection closed or an HTTP/2/3 stream reset?
5. **How far did the transport deliver?** A TCP ACK or QUIC acknowledgement says that transport data was acknowledged; it does not prove a business transaction committed.
6. **Who has evidence about processing?** Correlation IDs, idempotency keys, server logs, and resource status can distinguish “not run” from “ran but the response was lost.”

With HTTPS, a packet capture normally cannot reveal plaintext requests without TLS keys or endpoint logs. Client instrumentation and proxy/origin logs then provide the evidence to compare. Each tool sees a particular layer; state clearly where an observation came from.

## 22. Practice: does sharing a connection create a transaction?

**Question:** A client sends `POST /orders` and then `GET /orders/731` over the same connection. Does the server treat them as one transaction?

**Answer:** No. In HTTP/1.1, they are two separate request messages on a persistent connection; each has its own message boundary and its response is associated in order. In HTTP/2/3, exchanges also have separate stream IDs and may be multiplexed. The connection is a reused delivery path; it does not combine the two operations’ input, status, or commit/rollback behavior.

**What changes the answer?** The POST might create an order even if the client times out before seeing its response. If the client retries, duplication depends on the endpoint’s semantics and the application’s idempotency mechanism. Reusing the connection does not change that risk.

Check yourself:

- How does an empty search differ from reading a nonexistent resource? The first can be `200` with an empty list; the second is `404` if the target resource does not exist.
- Why can HTTP/2 multiplexing still be affected by the loss of one TCP segment? TCP delivers the byte stream in order, so frames from another stream can sit behind the missing bytes.
- What transport does HTTP/3 use instead of HTTP/2’s TCP mapping? HTTP/3 maps its semantics over QUIC, which runs over UDP.
- Does `202 Accepted` prove the work is finished? No; it says the request was accepted for processing.
- Does an API become wrong for REST merely because it uses `POST /do`? Not from the path alone. Consider the semantics, resource model, and architectural constraints.

## Summary

An HTTP request carries an operation through a method, target, fields, and content; a response reports an outcome through its status, fields, and content. The HTTP version determines how messages are framed. HTTP/1.1 reuses persistent TCP connections and frames messages by bytes; HTTP/2 multiplexes streams over TCP; HTTP/3 maps HTTP over QUIC. A connection can be reused or split into multiple hops by an intermediary, but it does not create a transaction or guarantee that a request runs only once. After a response is lost, check method idempotence and application-level evidence before retrying.

## Sources

- Arnaud Lauret, *The Design of Web APIs*, 2nd ed., Ch. 4 “Representing operations with HTTP,” PDF pp. 107–136; the Chapter 4 Exercise 4.3 solution in the appendix, PDF p. 527, supports the distinction between an empty search, a missing resource, an accepted request, and a completed operation. The full chapter was read, including Figures 4.1–4.18, tables, notes, and exercises; the Go HTTP-operation note covers API design in greater depth.
- [RFC 9293: Transmission Control Protocol (TCP)](https://www.rfc-editor.org/rfc/rfc9293.html): §2.2 on TCP’s reliable, ordered byte stream and the use of segments.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html): §§ 3.1–3.2, 7, 9.2–9.3, 10, 12, and 15. These are common semantics, not HTTP/1.1-specific framing rules.
- [RFC 9112: HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html): §§ 2, 3–6, 8–9, and 11.2 on message syntax, framing, incomplete messages, persistence, pipelining, and request smuggling.
- [RFC 9113: HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html): §§ 2 and 4–5 on frames, streams, multiplexing, and flow control.
- [RFC 9114: HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html): §§ 1.2, 2, 4, and 6–7 on the QUIC mapping, message framing, and streams.
- [RFC 9000: QUIC Transport Protocol](https://www.rfc-editor.org/rfc/rfc9000.html): streams, flow control, and connection management.
- [RFC 9001: Using TLS to Secure QUIC](https://www.rfc-editor.org/rfc/rfc9001.html): TLS integration for QUIC, including negotiation and packet protection.
- [RFC 9002: QUIC Loss Detection and Congestion Control](https://www.rfc-editor.org/rfc/rfc9002.html): transport loss detection and congestion control.
- Roy T. Fielding, [dissertation Ch. 5: Representational State Transfer](https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm), §§ 5.1–5.2.

## Continue learning

- [The TCP/IP model and encapsulation](/en/notes/network/tcpip-layers-and-encapsulation/) — place HTTP in relation to IP, TCP, and the other layers.
- [TCP as a reliable byte stream](/en/notes/network/tcp-service-byte-stream/) — understand why TCP does not preserve HTTP message boundaries.
- [HTTP operations and representations in a Go API](/en/notes/go/api-http-operations-and-representations/) — go deeper into resource paths, methods, inputs, statuses, and outputs when designing an API.

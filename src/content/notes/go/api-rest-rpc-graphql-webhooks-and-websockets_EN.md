---
title: "Choosing REST, RPC, GraphQL, Webhooks, and WebSockets"
category: "Go"
tags: ["golang", "api-design", "rest", "rpc", "graphql", "webhook", "websocket"]
description: "Compare API interaction styles through client needs, message direction, contracts, failures, and operational costs."
updated: 2026-11-06
translationKey: "go/api-rest-rpc-graphql-webhooks-and-websockets"
---

An order screen needs to read an order and receive status updates. A partner needs to be told when an order changes, while an internal service needs to request a typed operation. The same business capability can be exposed through different interaction styles. The choice starts with how consumers exchange information; the protocol name comes later.

This note follows the same need through request–response, REST, RPC, GraphQL, and event-delivery options such as webhooks, Server-Sent Events (SSE), and WebSockets. We will compare what a client can do, what the contract must specify, how failures are handled, and what each option costs to operate. No option wins in every situation.

This note assumes you know [how HTTP represents an operation](/en/notes/go/api-http-operations-and-representations/). The earlier note explains methods, resources, representations, and status codes in detail; here we use them to compare interaction models.

## 1. Start with the exchange a consumer needs

Describe the requirement without naming a technology: “The screen needs to read an order’s status and reflect a change within a few seconds.” That still does not tell us who initiates each message, whether the server sends one result or many, whether the client must send while it receives updates, or what should happen when connectivity is lost.

An **interaction paradigm** defines the shape of an exchange between a consumer and a provider. It answers questions such as who sends first, how many exchanges occur, which direction messages travel, and how a client expresses its data needs. A **transport**, such as HTTP/1.1, HTTP/2, or TCP, moves messages across a network. A **library** or framework helps an application work with the transport and contract. These layers are related but not interchangeable: RPC can run over HTTP; GraphQL is a query language and execution model commonly transported over HTTP; REST is an architectural style, not another name for JSON.

So the question “Should we use REST or WebSockets?” lacks important facts. Ask who needs to send the next message, whether the client must send in the same session, whether an answer must arrive immediately, and how the system should recover after a disconnection.

## 2. Compare the same need in each example

In the examples that follow, a store has order <code>o-482</code>. A buyer’s screen needs the total and status; an operations screen also needs the fulfillment warehouse, history, and refund reason. A delivery partner needs a notice when the order is ready. An internal payment service needs to request a refund and learn the result.

We have not yet assumed that a particular client must use a particular technology. We only know that the clients have different needs: a screen wants just the fields it needs; a partner wants to know when an order changes; a payment service invokes a business operation with side effects. Forcing all three consumers into one message shape can move costs from provider to client without making that tradeoff visible.

## 3. Choose by constraints that apply across protocols

Before selecting an option, write down at least these conditions:

| What to learn | Question that informs the choice |
| --- | --- |
| Who sends first? | Does the client call the provider, does the provider call the client’s callback, or have the parties opened a session? |
| Message direction | Does only the server send back, or do both parties send during the exchange? |
| Number of results | One answer per request, multiple messages, or events that arise independently? |
| Latency and update rate | Is read-on-demand enough, is polling acceptable, or should clients hear about changes as they occur? |
| Client and network | Browser, mobile device, internal service, or partner behind a firewall? |
| Contract | Does the consumer select fields, invoke a named operation, or subscribe to event types? |
| Failure and recovery | How can callers retry, handle duplicates, or resume from their last position? |
| Operations | Who must expose an endpoint, keep connections open, manage schemas, limit load, and support consumers? |

This is not a scoring sheet that produces a winning protocol. It reveals missing conditions. If we do not know who will receive callbacks or whether clients can keep long-lived connections, a design that looks “simplest” may change after integration begins.

## 4. Request–response is an exchange pattern, not a protocol by itself

In request–response, a client sends a request and waits for the provider to return a response for that exchange. HTTP is a common way to organize this pattern. A client can send a later request after the response, or reuse an underlying connection; reusing a connection does not turn the interaction into streaming.

This pattern fits operations with input and a result the caller needs now: reading an order, changing an address, or requesting a refund. For a long-running task, <code>202 Accepted</code> says the request was accepted for processing, not that the work is complete. The client needs a way to follow up, such as a status resource or a notification mechanism. Keeping one request open forever is not a sound way to disguise background work as an immediate operation.

Polling is a way for the client to ask repeatedly, “Has the order changed yet?” It is simple and works through many networks, but it creates requests even when nothing has changed. A long interval delays updates; a short interval increases load and can produce synchronized bursts. Cache behavior, backoff, jitter, quotas, and a stopping condition are part of a polling design, not details to ignore.

## 5. REST and resources help when consumers need shared resource semantics

A resource-oriented API represents concepts a consumer can recognize: <code>/orders/o-482</code> is an order, while <code>/orders/o-482/refunds</code> might represent refund requests. The client operates on a target using known HTTP semantics. This can help proxies, caches, HTTP tools, and different clients understand how to read or change a resource.

In our example, reading a status might use <code>GET /orders/o-482</code>; creating a refund request might use <code>POST /orders/o-482/refunds</code>. However, noun-shaped paths and JSON do not prove that an API follows all REST constraints. Designs like these are often called REST-style or resource-oriented APIs. The note on [HTTP operations and representations](/en/notes/go/api-http-operations-and-representations/) distinguishes method mapping from a stricter definition of REST.

The book's GitHub example places issues under a repository path: <code>/repos/:owner/:repo/issues</code> is a collection, and adding an issue number identifies one item. This tells consumers which repository an issue belongs to; it describes a relationship in the API contract and does not require the server to store data in the same shape. The book then shows actions that are harder to express as CRUD; the note on [HTTP operations and representations](/en/notes/go/api-http-operations-and-representations/) analyzes its archive, lock, and search examples.

The book's table and sample requests use Stripe to illustrate <code>GET</code> retrieving a charge and <code>POST</code> creating one. The URLs and payload are examples from the 2018 edition; the more general point is that methods provide shared semantics while the target and content identify which charge is being read or created.

HTTP also defines semantics for safety, idempotency, caching, and conditional requests. These semantics help intermediaries make correct decisions when the contract follows them. For example, <code>GET</code> is defined as safe and idempotent; that does not mean every response can be cached forever. Caching depends on directives, validators, privacy, and client or intermediary policy. Similarly, a server must not interpret a <code>GET</code> request as a business command that changes data just because its URL contains <code>?action=delete</code>.

## 6. RPC expresses an operation instead of emphasizing a resource

With RPC (Remote Procedure Call), a client invokes a named operation with input data, similar to calling a function across processes:

    RefundOrder(order_id, amount, reason) -> RefundResult

This shape makes sense when the business action is explicit and has defined input rules, side effects, and a result—especially when the action is more complex than CRUD, affects resources that are not directly related, or is difficult to express with a compact resource model. RPC is not an in-memory function call: the network can lose a response after the server performed the action, a deadline can expire while the server is still working, and the two sides may not agree on the final outcome. The contract needs to explain timeouts, cancellation, retry, and how to check an uncertain result.

RPC has several implementations. An API can send JSON to HTTP endpoints; gRPC defines services and methods in a schema, generates client and server code, and commonly uses Protocol Buffers. gRPC supports unary (one request, one response), server-streaming, client-streaming, and bidirectional-streaming calls. Generated code makes data types clearer and reduces compile-time mismatches, but the schema still needs compatibility rules, toolchain versions, multi-language rollout, and cross-service error observability.

Do not choose RPC only because the call looks like a function or because it is said to be fast. Performance depends on message size, round trips, serialization, server load, network conditions, and measurement. Streaming may avoid repeated requests, but it keeps connection state longer and can complicate load balancing, restarts, and debugging. If you choose gRPC, set explicit deadlines, propagate cancellation deliberately, and treat <code>DEADLINE_EXCEEDED</code> as an outcome that does not prove the server did nothing.

The book's RPC example is Slack's Conversations API: the client sends <code>POST /api/conversations.archive</code> with a channel ID. Operations such as <code>archive</code>, <code>join</code>, <code>kick</code>, <code>leave</code>, and <code>history</code> each have a name; the URL states the action while the argument identifies the conversation. This expresses business operations directly, but the method inventory grows with the number of operations and needs consistent naming, documentation, and governance. The book also mentions Thrift and gRPC as RPC options beyond HTTP, using structured interfaces and serialized data. These are examples from the 2018 edition, not a current performance comparison.

## 7. GraphQL lets clients describe the fields they need to read

GraphQL lets a client send a query describing the fields and relationships it wants. If a buyer’s screen needs only the order ID, status, and total, it does not necessarily need the full operations history. A staff screen can request the fulfillment warehouse and timestamps as well.

For example, the buyer’s screen might ask for:

    query BuyerOrder($id: ID!) {
      order(id: $id) {
        id
        status
        total
      }
    }

This query says which fields the client needs; it does not say that the server reads one database row or that every resolver takes one operation. If we add a list of products and each line item triggers a separate backend call, one query may amplify into many internal reads. Query contracts therefore need cost limits and performance observability.

The book illustrates the same idea with a GitHub query: look up a user by login and request fields such as <code>id</code>, <code>name</code>, <code>company</code>, and <code>createdAt</code>. In the book's deployment example, queries use one <code>/graphql</code> endpoint; a POST request puts the query in a JSON body, and the book also describes GET and POST for GraphQL calls. This is the HTTP binding in that example, not a requirement that every GraphQL API use one URL or accept both methods. The query language and schema describe the requested data; the deployment contract must specify how to send it.

A query can traverse relationships such as order → line item → product. This can reduce multiple calls and unnecessary data when screens have different needs. In return, the server must execute a tree of selections, authorize access to appropriate fields or relationships, limit depth and complexity, and avoid resolvers that trigger excessive backend queries. A short query string can still create substantial work if it expands into many branches or repeatedly calls a backend.

### The selection tree shapes the response

A chat screen might need a list of channels, the 50 newest messages in each channel, each sender, and the content of the message being replied to:

~~~graphql
query ChatChannels {
  channels {
    name
    recentMessages(latest: 50) {
      timestamp
      content
      sender {
        fullName
        imageUrl
      }
      replyTo {
        content
        sender {
          fullName
        }
      }
    }
  }
}
~~~

The response JSON follows the selected field tree: channel objects contain `name` and a list of messages; each message contains only the timestamp, content, sender, and reply that the client requested. If one person sent several messages, their name and image may be repeated in each message object. The replied-to message’s content may also be nested again under `replyTo`. This denormalized response is larger, but it gives the client enough data to render the screen without another endpoint call to fetch an ID and then make another request.

GraphQL still needs a schema that declares which relationships clients may traverse. A server can store normalized tables and have resolvers join rows exposed by that schema; GraphQL does not require a graph database and can sit over relational, document, or graph storage. Clients can change the fields they select from the schema without requiring a separate API endpoint for each screen. If a field or relationship is not in the schema, the server still needs to add the contract and a way to resolve it.

Queries need limits because the server accepts requests from untrusted clients. GraphQL deliberately does not provide recursive queries or arbitrary search conditions like some database query languages; if a product needs such search, the service must design that capability and its resource budget explicitly. Depth and complexity limits still matter because a valid query can expand into many expensive branches.

Do not interpret a GraphQL result as “the server always returns one object exactly matching the query, without errors.” A response can contain <code>data</code>, <code>errors</code>, or both when only part of an execution path succeeds. Clients need to know which fields can be null, what errors may occur, and when remaining data is still useful. Queries and mutations have different semantics; a mutation expresses a requested change but does not by itself provide idempotency, a transaction across services, or exactly-once execution.

A schema can evolve by adding fields or marking old fields deprecated, but GraphQL does not remove compatibility costs. Clients still need to know when old fields will be removed; servers still need to account for consumers that have not upgraded. Do not assume that every GraphQL API uses the same transport, one endpoint, or the same subscription behavior: those deployment conventions belong in the contract.

The book groups these mechanisms into several benefits: fewer round trips when nested queries cross resources, smaller payloads when clients select fields, predictable response shapes, and easier field addition or deprecation when logs show which clients still use an old field. The type system lets a query be checked against the schema before resolvers run: fields, arguments, and data types must be valid. Introspection lets tools discover the types and fields published by a schema; GraphiQL is a browser IDE for writing, checking, and trying queries. These checks validate the contract's shape; they do not establish business correctness, authorization, or resolver execution cost. Client flexibility still needs resource limits and operational observability.

The expert advice on the next page explains the cost behind that flexibility with “payload creep”: GitHub kept adding fields to repository representations, so clients could receive more and more data by default. Extra endpoints, field-selection parameters, and caching can reduce the excess, but they give the provider more query forms to maintain. GraphQL moves some decisions to clients and also moves complexity to the server: external clients can send less predictable query shapes than a known set of internal clients, so parsing, resolver work, optimization, and infrastructure cost can vary by request. Limits and workload measurements still matter; GraphQL moves where complexity is managed rather than removing it.

## 8. Keep paradigm, transport, and data encoding separate

We may encounter phrases such as “REST API,” “GraphQL over HTTP,” “gRPC over HTTP/2,” and “WebSocket API.” They name different layers:

| Phrase | Usually describes |
| --- | --- |
| REST | Architectural constraints for resource-oriented interfaces and interactions |
| RPC | An interface of named operations with input and output data |
| GraphQL | A query language, schema, and execution model for an API |
| HTTP | An application protocol for exchanging requests and responses |
| WebSocket | A protocol for two-way communication over an established session |
| JSON, XML, Protocol Buffers | Data encodings that do not determine the business interaction model |

For example, RPC can use HTTP while retaining “invoke an operation” semantics; GraphQL can be transported over HTTP without its queries becoming REST resources. If we ignore these boundaries, a team may think that changing a serializer changes the paradigm, or that putting JSON behind an endpoint creates a good contract.

The book's request–response examples use JSON or XML for exchanged data. It presents JSON as common because it is simple and familiar in JavaScript, while XML may remain necessary for existing consumers. Format is a representation and ecosystem decision; it does not turn RPC into REST or make GraphQL an encoding.

### Trade-offs among request–response interfaces

| Interface style | Strength when it fits | Cost or limit |
| --- | --- | --- |
| Resource-oriented HTTP | Uses familiar HTTP methods, statuses, and media types; common tools make it easy to inspect and it fits when resources and CRUD operations are central | A screen may need several requests; a fixed representation may send unused fields or fail to match every client exactly |
| RPC | A named operation makes its action and arguments clear; the book presents compact payloads and high performance as possible advantages | Discovery and standardization depend on the RPC system; each business operation can add a method. Actual payload size and speed depend on encoding, framework, and backend work |
| GraphQL | A typed schema and introspection help clients discover fields; selecting fields and relationships can reduce round trips, payloads, and the need for endpoint-version changes | The server must parse, execute, and optimize queries; schema compatibility still needs governance, and a simple API may not justify the added complexity |

These strengths are reasons to consider an option, not guaranteed outcomes. A REST-style API does not automatically make payloads small; RPC is not faster if the backend does the same work; GraphQL does not automatically avoid versioning or make resolvers cheap. Measure real workloads and consider the contract consumers must maintain.

## 9. Event-driven interaction shifts the focus to events that occur after a request

In request–response, a client asks about something it knows it needs. In an event-driven model, a producer emits an event when something has happened; consumers subscribe or listen for changes. An event should describe a past fact such as <code>OrderReadyForShipment</code>, unlike a command such as <code>ShipOrder</code>, which asks someone to do something.

Moving to events can reduce polling and separate the sender’s timing from the receiver’s processing. But it adds questions: can events be lost or repeated, how should they be ordered, does the payload provide enough context, how does the subscriber authenticate the source, and what happens while the consumer is unavailable? “Push” describes who initiates a send; it does not promise exactly-once delivery, ordering, or zero delay.

Polling at a long interval tells the client about changes late; polling frequently asks again even when nothing changed. *Designing Web APIs* cites a Zapier study in its 2018 context in which about 1.5% of its polling calls returned new data. That figure describes the study’s workload, not every API; it illustrates why teams should measure empty polls before deciding to replace them with event delivery.

From the same case study, the book estimates that supporting webhooks could reduce server load by about 66 times compared with polling. This estimate depends on that workload's update and caller patterns; adding webhooks does not guarantee the same reduction. Webhooks also move some cost to receiving, authenticating, retrying, deduplicating, and holding capacity for bursts.

For a web client, a server can stream status through SSE or WebSockets. For a partner service with a reachable endpoint, a provider can send a webhook. For two services using a message broker, messages may pass through an intermediary. This note focuses on HTTP/browser interfaces and real-time connections; brokers and data pipelines have their own notes.

Examples in *Designing Web APIs* show how the pattern should follow the update cadence and the amount of data a caller needs. Twitter moved continuous updates from repeated REST polling to a stream subscribed by keyword or user; a long-lived connection avoids empty polls but must be maintained. For GitHub, when REST responses grew large or omitted data that clients had to assemble across calls, GraphQL let a client select several pieces of data in one query. That can reduce round trips and unused fields, but it does not remove server-side query cost; see the GraphQL section above.

Slack is a third example: RTM over WebSocket sent every event, so apps received data they did not need and Slack had to maintain many long-lived connections. The book describes an Events API that let an app subscribe to selected events and receive HTTP callbacks. This is a historical illustration of a more selective choice, not a description of Slack's current API. The lesson is not simply to replace polling with push; balance freshness, event selection, connection count, data volume, and recovery when a caller is absent.

## 10. A webhook is an HTTP callback initiated by the provider

Webhooks reverse the sender compared with an ordinary request–response call. A consumer registers a callback URL; when an event occurs, the provider sends an HTTP request, usually a <code>POST</code>, to that URL. The consumer need not poll every few seconds, but it must expose an endpoint the provider can reach.

This distinction matters for browsers and phones. A client behind NAT or a firewall usually cannot provide an inbound endpoint for a provider. Webhooks fit better with a server or platform that has a stable callback URL and suitable network access. If the provider cannot connect, an important event may be delayed or not delivered according to that provider’s own policy.

A webhook contract needs to answer at least these questions: which event types are sent; what is the payload schema and version; how is the request authenticated; how soon must the receiver respond; under what conditions does the provider retry; can events be duplicated or reordered; and how are deliveries tracked or replayed? Do not infer “automatic retry” or “at least once” for every service. GitHub, for example, documents its own delivery policies; those policies do not describe every provider.

Consumers commonly compute a signature over the exact received body bytes using a shared secret, then compare it in constant time after checking the format and length required by the provider. In Go, <code>crypto/subtle.ConstantTimeCompare</code> is independent of contents when the byte slices have equal length; it returns immediately when their lengths differ. If the provider specifies a timestamp, check freshness and replay according to its rules. After validation, it is often safer to durably record or enqueue the event before acknowledging it, so work is not lost between sending an ACK and processing. An idempotency key or event ID helps make reprocessing safe. Detailed signature, replay, and retry behavior is its own contract; “it is HTTP” does not replace it.

GitHub’s documentation is a specific example, not a general rule: GitHub asks endpoints to return 2XX within 10 seconds; failed deliveries are not automatically redelivered. It recommends a secret, HTTPS, background processing, and <code>X-GitHub-Delivery</code> to identify a delivery. For another provider, read that provider’s own policy.

The book gives a historical Slack example: it retried a failed webhook immediately, after one minute, and after five minutes. If the endpoint continued returning errors for 95% of requests, Slack stopped sending events to it and notified the developer. This is Slack’s policy as described in the 2018 edition, not a general promise. The GitHub configuration figure shows that a provider may let consumers choose a URL, content type, secret, and event types. Selecting only relevant events reduces noise, but a burst of thousands of events can still create many requests; providers and receivers need explicit capacity, retry, and delivery-monitoring policies.

MyFiles’ second scenario turns the webhook choice into a reviewable contract. A developer supplies a URL they control; MyFiles sends a JSON <code>POST</code> when a file changes, using OAuth 2.0 and the <code>read</code> scope already installed for the REST API. Table 5-7 distinguishes <code>file_added</code>, <code>file_changed</code>, and <code>file_removed</code>; its payload includes an ID, resource type, event name, file metadata, permalink, and URI. For a removed file, some values such as size, permalink, notes, and URI are set to <code>null</code>. This is the example’s representation choice, not a rule that every webhook must send a full payload. The team still needs to decide how specifically to name events and whether to send all metadata or only a URI that lets the consumer fetch details. Signature verification, retries, replay, and deduplication belong in the [dedicated webhook-delivery note](/en/notes/go/api-webhook-delivery-signatures-and-replay/).

### Operation callbacks and independent webhooks

Chapter 14 of *The Design of Web APIs* uses “callback” for a provider request sent after a consumer-initiated operation; “webhook” commonly means a provider event that occurs independently of an operation the consumer just called. This distinction helps choose the contract: a callback returns a result or completion notice for a particular request, while a webhook reports an event the consumer subscribed to. Real-world terminology sometimes overlaps, so state which operation ID an event belongs to, whether it can occur independently, and which resource is authoritative. OpenAPI places a callback under its initiating operation and an independent webhook in the document-level `webhooks` map; see the [OpenAPI example](/en/notes/go/api-openapi-design-and-reusable-schemas/). In Chapter 14’s banking-simulation example, the `com.banking.simulation.end` event refers to result resources so the consumer can fetch what it needs; it does not embed the full large result. Portal-provided URLs and mutual TLS are choices in that example, not universal webhook requirements.

### Offer webhooks as a way to receive information, not as a requirement

A webhook fits when a consumer wants notice close to the time of a change and can operate an endpoint that the provider can reach. It should be an option when an ordinary read API can still meet the use case. A consumer that cannot expose an inbound endpoint — for example, an application behind a firewall — can use `GET /transactions` or an equivalent query. Pulling may be less timely and create empty requests; webhooks improve timeliness but add endpoint operations and delivery recovery. Compare both options against update frequency, acceptable delay, consumer connectivity, and recovery cost. Do not force every consumer to use webhooks.

### Standardize the event envelope, but still define domain meaning

When several consumers and providers need a consistent way to read event metadata, CloudEvents standardizes the event envelope. In structured JSON mode, a request uses `Content-Type: application/cloudevents+json`; `specversion` identifies the format version, `id` identifies an event, `source` describes its origin context, `type` describes the event kind, and `data` carries domain-specific content.

```json
{
  "specversion": "1.0",
  "id": "evt-7842",
  "source": "https://api.example.com/accounts/17/transactions",
  "type": "com.example.transaction.settled",
  "data": {"transactionId": "txn-202", "amount": 42.50, "currency": "USD"}
}
```

The producer must keep the `source` + `id` pair unique for each distinct event; the same pair can help a consumer recognize a redelivery. `type` should use a stable namespace; changes to the `data` schema still need their own evolution or versioning rules. CloudEvents helps systems recognize a common shape. It does not define what “transaction settled” means, replace the business-data schema, or guarantee exactly-once or ordered delivery.

### Choose a thin or full payload based on stability and sensitivity

A thin payload may send only a resource ID or URI. It reduces bytes and exposed sensitive data, but the consumer must call a read API for details; that read returns the latest state, not necessarily a snapshot from when the event occurred. A full payload can contain a usable representation and avoid a follow-up call; in exchange, data may become stale quickly, information may be repeated, the message grows, and more data is exposed. For a settled transaction, the book chooses a full event equivalent to `GET /transactions/{id}` because the record is small and relatively static. For a changing balance, consider describing the change (for example, the old and new balances) instead of sending a value that may differ by the time the consumer processes it.

The book gives 64 KB as a recommended ceiling for the entire event. Treat it as design guidance cited by the book, not a universal CloudEvents or HTTP-provider limit; check the actual gateway, transport, and receiver limits. Whichever payload you choose, send only fields the consumer needs.

### Acknowledge receipt quickly; make redelivery policy explicit

A `2xx` response confirms that the endpoint successfully received the request; a body or `Location` is usually unnecessary. The receiver should validate the format and source, durably store or enqueue the event, and return an ACK before running lengthy business work. If it completes all processing before the ACK, a timeout may cause the provider to retry after the first attempt already created side effects. If it ACKs before the data is durable, a process crash can lose the event. “Durably received” and “business work completed” are different states.

The contract should state whether the provider retries on timeouts or non-`2xx` responses, how many attempts it makes, the delay between them, how long it retains events, and whether the consumer can request redelivery. The book’s example bounds a retry set to 24 hours and illustrates a `Retry` header; that is one example’s approach, not a webhook standard. After retries stop, recovery may require querying a list of changes, a notification-list resource, or a manual redelivery tool. A redelivery can duplicate an event already processed; deduplication must use stable provider/event identity and protect side effects. CloudEvents `source` + `id` is useful if the provider actually preserves the pair; a provider’s delivery ID may be a different identifier. See the [detailed note on signatures, replay, and delivery identity](/en/notes/go/api-webhook-delivery-signatures-and-replay/).

### Protect the endpoint and limit data to what the consumer is allowed to receive

The consumer endpoint needs protection from forged requests. Depending on risk and infrastructure, the contract may combine a shared-secret signature, IP allowlisting, mTLS, or OAuth; transport authentication and payload signatures protect different boundaries. Include sensitive data in a webhook only when the consumer is authorized and needs it. Document authentication, retry limits, response timeout, schema/version, and redelivery in the contract instead of leaving the parties to guess.

## 11. SSE fits a one-way stream of updates from server to client

Server-Sent Events uses an HTTP response with an event-stream format so the server can send multiple events to a client over a connection that the client opened. In a browser, <code>EventSource</code> reads <code>text/event-stream</code>; the server sends an event type and data and may attach an ID. A browser can reconnect and send <code>Last-Event-ID</code> after an interruption.

An ID only tells the server where the client left off if the server implements the corresponding replay behavior. It does not store events by itself, guarantee that every old event is retained, or prove that the application finished processing an event. Design the cursor, retention, replay, gap detection, and the way to fetch a new snapshot when a cursor has expired. Also distinguish “the browser received bytes” from “the application durably applied the change.”

Because data mainly travels server → client, the client sends actions in separate requests. For example, a screen may receive <code>OrderStatusChanged</code> over SSE but send a cancellation request using <code>POST /orders/o-482/cancellation-requests</code>. SSE is useful for a web interface that needs one-way updates; there is no need to keep a WebSocket when the client does not send messages continuously through the same session.

SSE is an event format over HTTP, not the same thing as HTTP/1.1 chunked transfer encoding. HTTP/1.1 can use chunking to frame transmitted data, whereas HTTP/2 uses DATA frames and does not use <code>Transfer-Encoding: chunked</code>. Framing does not change the event format or recovery behavior.

**HTTP Streaming** is the broader pattern: the client opens a request, and the server keeps its response open while sending more data. The application must choose how to frame the content; one long response does not provide event IDs, replay, or reconnection by itself. The book’s Twitter example used one long-lived HTTP connection to push tweets instead of making developers poll repeatedly. A stream is easy to read and uses familiar HTTP, but a client or proxy may buffer data until a threshold before delivering it to the application; frequently changing subscribed event types may also require a reconnect. SSE is a standardized event format for one-way browser updates, not another name for every form of HTTP Streaming.

## 12. WebSockets open a long-lived two-way channel

WebSockets start with a handshake and then create a session that can carry messages in both directions. This is a good fit when the client and server need to exchange messages continuously through one session, such as a multi-user operations board where people edit state while receiving changes, or a collaborative interface that sends actions and receives updates.

A two-way connection does not tell the server which messages are valid. The contract still needs message types, schemas, ordering, permissions, acknowledgements, size limits, errors, and versions. The application also needs to handle token expiry, Origin, disconnection, reconnection, heartbeats, backpressure, connection limits, and state recovery after a client returns. WebSockets do not provide application event history by default.

The traditional WebSocket protocol is standardized as a handshake and framing over TCP; RFC 8441 adds a way to bootstrap WebSockets on a stream of an HTTP/2 connection. Support for particular modes depends on the infrastructure. Do not promise that “WebSockets bypass firewalls” just because the initial handshake uses HTTP: proxies, idle timeouts, outbound policies, load balancers, and client platforms can still block or close a connection.

Within an open connection, protocol message ordering does not replace business ordering across reconnects. If the application handles messages concurrently, handlers can also finish in a different order from receipt. When ordering affects the result, include an application-defined version or sequence and let clients detect gaps before applying new state.

The book uses Slack to illustrate the cost of long-lived connections: if each workspace needs one open WebSocket, 10,000 workspaces imply roughly 10,000 connections to keep and manage. This is a scale illustration, not a sizing formula; actual connection counts depend on active clients, connection sharing, and infrastructure limits.

## 13. Compare the event-driven options

| Interaction | Who initiates each send? | Main data direction | Useful when | Costs to accept |
| --- | --- | --- | --- | --- |
| HTTP polling | Client asks again | Client ↔ server, one request at a time | Delayed updates are acceptable and a simple fallback is useful | Empty requests, interval-based latency, backoff, and quotas |

| HTTP Streaming | Client opens a request; server keeps the response open | Server → client, through one long response | A simple one-way stream over HTTP is enough and the client can handle application framing | Long-lived connections, intermediary buffering, harder two-way communication, possible reconnects when changing event subscriptions, and no built-in event IDs or replay |
| Webhook | Provider calls consumer’s callback | Provider → consumer server | The consumer has an inbound endpoint the provider can reach to send events | Unsuitable for a browser or a network that blocks inbound traffic; failures, retries, and security need an explicit contract |
| SSE | Client opens a response; server keeps sending | Server → client | Browser needs a one-way update stream | Long-lived connections, cursor/replay, proxy timeouts, snapshots, and client limits |
| WebSocket | Client opens a session; both parties keep sending | Client ↔ server | Continuous two-way communication between client and server is needed | Requires a long-lived connection; after the handshake, messages use WebSocket framing rather than individual HTTP requests; reconnect, resync, backpressure, quotas, and scaling remain application concerns |
| gRPC streaming | Client starts an RPC; one or both sides stream by contract | Depends on RPC form | Services need typed schemas and streaming | Deadlines, flow control, compatibility, load balancing, and stream debugging |

No row promises specific latency, reliability, or cost. Those outcomes depend on timeouts, topology, implementation, intermediaries, load, and retry policy.

The MyFiles scenario in *Designing Web APIs* shows why the choice must fit the workload. Partner developers need to know when a file is added, changed, or removed; **webhooks** are selected because the provider can send events to a developer’s server endpoint. If files change very frequently, however, the sender may need dedicated infrastructure to deduplicate events and avoid a burst of requests overwhelming the receiver. **WebSockets** are not selected because this use case does not need a long-lived two-way connection to a UI client. **HTTP Streaming** is also unnecessary when each file changes infrequently; it becomes more relevant when updates need to be pushed often. One system can use REST to read current state and webhooks to announce changes instead of forcing one interaction style to do everything.

No single paradigm fits every use case. Consumers have different needs and constraints, and one API can combine interaction styles. The book uses Slack as an example: its API uses RPC-style operations, WebSockets, and WebHooks. Choose according to what consumers need, the business goal, and the environment; there is no need to force every use case into one pattern.

### Check the transport the client can actually use

A GraphQL subscription describes a long-lived operation that emits a sequence of results, but the GraphQL specification does not mandate one transport; the API still needs to publish how clients open the stream, authenticate, reconnect, and replay. In a browser, gRPC does not mean that only native gRPC is possible: gRPC-Web provides a separate protocol, commonly through a proxy, but does not have every bidirectional streaming capability of all native gRPC clients. Check runtime and proxy limits before choosing it. SSE may fit one-way browser updates; WebSockets may fit continuous two-way exchange. Event-driven messaging through a broker fits service-to-service flows that need queues/topics and independent consumers, rather than simply another HTTP endpoint style.

## 14. Contracts must describe what happens when an exchange is interrupted

A lost connection does not tell the client what the server did. A client sends a refund command; the server completes it, but the response is lost. From the client’s point of view, a timeout might mean the request never arrived, is still running, completed, or returned too late. Retrying a side-effecting command could issue a second refund if the contract has no idempotency mechanism.

The same issue appears on a stream: receiving an event does not prove the application durably processed it; reconnecting does not prove there were no duplicates or gaps. Each interaction needs recovery that matches its semantics:

- Request–response: timeout, retry policy, idempotency key, or a resource for checking the result.
- RPC/gRPC: deadline, cancellation, status, retry policy, and an uncertain result after disconnect.
- GraphQL: errors by path, partial data, query limits, and field-level authorization.
- Webhook: source validation, ACK, provider-defined retries, deduplication, and ordering if provided.
- SSE: event ID, replay implemented by the server, gap detection, and a snapshot fetch.
- WebSocket: acknowledgements if needed, sequence/cursor, reconnect, and resynchronization.

Do not collapse “timeout,” “request failed,” and “the operation did not happen” into the same conclusion. The contract should help a consumer know when it may retry, when it must look up the result, and when a person must intervene.

## 15. Security and resource limits vary by interaction style

Request–response APIs often check identity, permissions on a resource, request size, and per-request quotas. GraphQL also needs depth or cost limits and authorization along traversable relationships; a syntactically valid query may still be expensive or reach a field the caller cannot access.

A webhook is an inbound request to the consumer: validate a signature over the received content, prevent replay according to the contract, limit body size, and avoid SSRF while users configure callback URLs. A WebSocket needs Origin and identity checks, an expiry or reauthentication path, message and connection limits, and validation for each message after the handshake. SSE also needs stream authentication, authorization for pushed data, and connection limits. With persistent connections, a quota per individual request is not enough; measure connection duration, messages, and memory retained per client.

These are design boundaries, not a complete security implementation guide. For webhooks, use the specialist note to examine signatures, timestamps, replay, redelivery, deduplication, and durable processing.

## 16. Set up the store scenario before choosing

A buyer’s screen needs to load order <code>o-482</code>, show its total and status, and then reflect a status change within a few seconds. The buyer does not need to send continuous messages. An internal payment service needs to request a refund with a reason and receive an outcome. A delivery partner has a stable server and wants to be notified when the order is ready.

Assumptions:

1. The screen runs in a browser and can make outbound HTTPS requests; it cannot receive an inbound callback.
2. The screen may read an order owned by the buyer; it must not see internal notes.
3. The backend already has an API for a snapshot; events have IDs, but the server must implement retention and replay.
4. A refund has side effects, and a timeout can leave the outcome uncertain; the operation uses an idempotency key.
5. The delivery partner has a reachable callback endpoint, but delivery policy is provider-specific and must be written as a concrete contract.

These assumptions matter. If the browser cannot keep a reliable stream open, we need a polling fallback. If the partner cannot receive inbound traffic, a webhook is not usable.

## 17. Choose a path for each kind of exchange

### Buyer reads a snapshot

The client calls <code>GET /orders/o-482</code>. The provider checks ownership and returns a representation containing only permitted fields: order ID, total, and current status. This is a straightforward request–response; a REST-style resource API makes the target and method clear.

If several screens need different fields and one shared representation keeps sending unused data, GraphQL can let each screen select what it reads. In return, the backend must limit query cost, prevent access to unauthorized fields, and measure resolver load. For a few screens with similar needs, adding a query language may create more operational work than value.

### The screen receives status updates

Because data needs to flow one way from the server to the browser, try SSE first. The browser opens a stream for the relevant order; each event has an ID and a version or sequence sufficient to detect gaps. On reconnect, the browser sends a cursor; the server replays events if they are retained. If the cursor is too old or invalid, the server tells the client to fetch a fresh snapshot before continuing.

A separate <code>GET</code> does not turn a command into an event. When the buyer asks to cancel, the browser still sends a command request under its contract. If the product later needs continuous two-way interaction—for example, an operator sends actions in the same session while the server updates a shared board—we reconsider WebSockets instead of keeping SSE by default.

### The payment service requests a refund

This is a command with input, side effects, and an outcome to track. RPC/gRPC can express a typed operation; an HTTP resource API can also create a refund-request resource. Choose based on the client ecosystem, contract tooling, compatibility rules, and existing operational support. Either way, the caller needs a deadline, an idempotency key, and a way to look up the result if the response is lost.

### The delivery partner receives a notice

If the partner provides a reachable callback URL, a webhook fits the provider → consumer direction. The provider sends an event when the order is ready; the consumer validates it, durably records or enqueues it, then acknowledges within the agreed delivery deadline. The two parties define retries, event IDs, duplicate handling, ordering, and replay. If the provider does not promise retries, the consumer may need a reconciliation API or polling to detect missing events.

### Chapter 14 Exercise 14.2: shipment reads are overloading the service

Suppose repeated GET requests for shipment lists and details overload the shipping service. Before replacing polling with push, measure where the cost lies: source queries, provider fan-out, representation generation, or response bytes. One improvement might be a paginated summary resource, caching with an appropriate freshness window, and validators such as `ETag`/`If-None-Match`; `304 Not Modified` reduces payload but still makes a request, and the server must still check the validator cheaply. Do not cache state for too long when consumers need immediate updates unless the accepted delay is part of the contract.

If some consumers need near-real-time changes, a webhook, SSE, or event stream can add notifications. None replaces a snapshot and catch-up path: a consumer can disconnect, event retention can expire, or delivery can fail. Keep a read API for resynchronization, then choose notification based on whether a consumer can receive inbound requests, keep a stream open, and process a cursor. This is a reasoned analysis of the exercise, not the publisher’s official answer.

The Appendix 18 answer on p.547 offers one concrete choice: the provider sends a webhook when the status of a followed shipment changes, instead of making the consumer call repeatedly just to ask for status. This is the book’s design proposal; the contract still needs to define retries, event identity, and how to resynchronize after a missed notification. Keep a read API so the consumer can verify or catch up on changes when needed.

## 18. Changing one condition can change the choice

Suppose a proxy at the buyer’s company regularly closes SSE after 30 seconds, and the browser is only allowed to make short HTTPS requests under local policy. Before switching to WebSockets, check timeouts, heartbeats, streaming buffers, proxy behavior, and client support. WebSockets are also long-lived connections, so they may encounter the same network policy.

If a long-lived connection is not viable, polling with increasing delays may be a more reliable fallback even though it adds latency. When the client can connect outbound but cannot receive inbound callbacks, a webhook is still unsuitable for that browser. If the backend can act as an intermediary, it may hold the stream or receive a webhook and then serve the browser through a mechanism the infrastructure supports.

Conversely, if users need continuous two-way collaboration with immediate acknowledgements, SSE plus separate requests may create repeated round trips and synchronization complexity. WebSockets then have a clear reason, but the decision is not complete until reconnect, authorization, backpressure, and resynchronization are designed.

## 19. Answer the transfer question

**Which interaction requires the client to keep a connection open, and which uses a secure callback?**

The client keeps a connection open when it initiates an outbound session and needs a long-lived stream. SSE fits when data mainly travels from server to client; WebSockets fit when both sides send continuously; gRPC streaming fits typed service RPCs that need streaming under a contract. The client needs reconnect, a cursor, or resynchronization according to application semantics; the protocol does not restore all state by itself.

A callback fits when the provider initiates an event send to an endpoint owned by the consumer that the provider can reach. That is a webhook. It needs source authentication, acknowledgements, and an agreed delivery policy; do not assume every webhook retries, delivers once, or preserves order. “Secure” comes from the contract, authentication, replay protection, duplicate handling, and durable processing—not from the fact that the callback uses HTTP.

## 20. Self-check: why is changing polling to push not enough?

A system replaces one-second polling with SSE. The browser receives an <code>order.status=shipped</code> event, but the tab closes before the application saves its state. When it opens again, the server only sends events created after reconnection.

The client may display stale state because the old event was not replayed. The design needs to define event IDs or cursors, event retention, replay, and a fallback to a fresh snapshot after history expires. If events can be received more than once, the client needs idempotent processing or deduplication by ID. SSE reduces requests made while nothing changes; it does not make the event stream a durable source of state by itself.

- Brenda Jin, Saurabh Sahni, and Amir Shevat, *Designing Web APIs*, first edition, Chapter 5, PDF pp. 86–90, Tables 5-6 and 5-7: choosing among webhooks, WebSockets, and HTTP Streaming; the MyFiles event contract and payload.

- *The Design of Web APIs, Second Edition*, Chapter 14 §§14.6–14.6.8, physical PDF pp.385–389: webhooks as an optional provider-initiated event path; CloudEvents; thin versus full payloads; sensitive-data control; quick 2xx acknowledgement; retries, catch-up polling, and redelivery. Retry schedules in the book are examples, not universal policy.
- [CloudEvents core specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), [JSON event format](https://github.com/cloudevents/spec/blob/main/cloudevents/formats/json-format.md), and [HTTP protocol binding](https://github.com/cloudevents/spec/blob/main/cloudevents/bindings/http-protocol-binding.md): required context attributes, uniqueness of `source` + `id`, structured JSON media type, and HTTP content mode. CloudEvents standardizes the envelope, not business semantics or delivery guarantees.

- *The Design of Web APIs, Second Edition*, Chapter 14 §§14.7.2–14.8.2, physical PDF pp.392–396: operation callbacks, OpenAPI callbacks, Prefer, and choosing REST, event-driven APIs, SSE, WebSockets, GraphQL, or gRPC for a context.
- *The Design of Web APIs, Second Edition*, Exercise 14.2, physical PDF p.397: repeated shipment list/detail GETs cause overload; the section above is a reasoned proposal, not the publisher’s official solution.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509): the answer to Exercise 14.2 proposes a webhook for shipment-status changes to reduce repeated polling; this is a design choice, not a delivery guarantee.
- [GraphQL Specification, September 2026](https://spec.graphql.org/September2026/): subscription operations and the boundary between execution and transport.
- [gRPC-Web documentation](https://grpc.io/docs/platforms/web/basics/) and [gRPC-Web protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-WEB.md): browser protocol/proxy and limits relative to native gRPC.
## Sources and scope

- Primary source: *Designing Web APIs* (Brenda Jin, Saurabh Sahni, and Amir Shevat, 2018), Chapter 2, “API Paradigms,” PDF pp. 23–40. GitHub, Slack, single-endpoint GraphQL, GET/POST, and GraphiQL examples are kept in the context of that edition. The body and its REST/RPC/GraphQL and Webhooks/WebSockets/HTTP Streaming comparison tables were read. Source claims about caching and “bypassing firewalls” are qualified against protocol scope.
- Primary source: *Designing Web APIs, Second Edition*, Chapter 2, “API Paradigms,” PDF pp. 23–40. The interaction styles and trade-offs are checked against the modern treatment; service examples in the book are not presented as descriptions of current APIs.
- *Designing Web APIs*, Chapter 6, PDF pp.104–108: Twitter streaming, GitHub GraphQL, and Slack RTM/Events API examples compare polling, response selection, event data, and connection cost. These describe examples from the book's publication period, not guarantees about the companies' current APIs.
- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 3, PDF pp. 122–125: GraphQL as a client/API query language, nested field and relationship selection, restrictions on queries from untrusted sources, JSON responses that mirror the selection, servers resolving normalized data through schema-declared relationships, and the payload/duplication versus extra-round-trip trade-off.
- [HTTP Semantics — RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html): HTTP method and request/response semantics.
- [GraphQL Specification, October 2021](https://spec.graphql.org/October2021/): queries, execution results, and errors.
- [gRPC Core Concepts](https://grpc.io/docs/what-is-grpc/core-concepts/): four RPC forms, deadlines, cancellation, and outcomes when the peers disagree.
- [The WebSocket Protocol — RFC 6455](https://www.rfc-editor.org/rfc/rfc6455.html) and [Bootstrapping WebSockets with HTTP/2 — RFC 8441](https://www.rfc-editor.org/rfc/rfc8441.html): handshake, two-way sessions, and HTTP/2 bootstrapping.
- [HTTP/2 — RFC 9113](https://www.rfc-editor.org/rfc/rfc9113.html): HTTP/2 framing; HTTP/1.1 chunked transfer coding is not used in HTTP/2.
- [Server-Sent Events — WHATWG HTML Standard](https://html.spec.whatwg.org/multipage/server-sent-events.html): EventSource, reconnection, and Last-Event-ID.
- [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) and [failed deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries): examples of GitHub-specific policies, not universal promises for all providers.
- [Go crypto/subtle.ConstantTimeCompare](https://pkg.go.dev/crypto/subtle#ConstantTimeCompare): timing behavior of byte comparison; this function does not replace a complete webhook authentication design.

This note also explains webhook selection, CloudEvents, payload size, acknowledgement, and recovery. The [webhook-delivery note](/en/notes/go/api-webhook-delivery-signatures-and-replay/) covers signature algorithms, replay windows, inboxes, delivery identity, and deduplication; the [OpenAPI note](/en/notes/go/api-openapi-design-and-reusable-schemas/) shows how to describe webhooks in a specification.

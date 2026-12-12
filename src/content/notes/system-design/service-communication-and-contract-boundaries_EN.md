---
title: "Service Communication and Contracts"
category: "System Design"
tags: ["system-design", "microservices", "service-communication", "api-contracts", "sync-async"]
description: "Follow one Checkout flow through synchronous calls and asynchronous messages to understand contracts, coupling, failure propagation, and where responsibility moves."
updated: 2026-11-28
translationKey: "system-design/service-communication-and-contract-boundaries"
draft: false
---

Checkout receives an order with one product. It must ask Inventory whether stock is available and Payment whether it can authorize the charge. If both services answer quickly, calling another service can look much like calling a function. But a service can be slow, unavailable, or may have processed a request whose response was lost. The communication choice determines who waits, who knows the outcome, and who is responsible for moving the order to a final state.

We will follow the same Checkout flow through synchronous request/response and asynchronous messaging. Before choosing a protocol, separate three questions: the contract says what the two sides understand; the interaction style says whether the caller waits for a result; and the transport says how bytes move across the network. Using a broker does not automatically make an operation asynchronous if the caller still waits for its response. Using gRPC does not remove partial failure.

You should know [how clients communicate with APIs](/en/notes/network/api-communication/), [ACID and transactions](/en/notes/database/acid/), and [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/). This note focuses on choosing contracts between services. The details of HTTP, gRPC, sagas, and message reliability belong in their specialized notes.

## A contract is the part both sides rely on

A service boundary needs more than a URL and a JSON type. The contract must tell a consumer:

- Which operation can be called, or which event may be published.
- What each field means, its unit, whether it can be absent, and how a change affects consumers.
- Which outcomes can be returned; whether an error means business rejection, temporary failure, or an unknown outcome.
- Whether the consumer may retry a request and whether repeating it causes another effect.
- At what point in time the represented data was true, or where to look up its current state.
- For how long old and new versions may coexist.

For example, the field <code>available: true</code> might mean only that the most recent read found stock. It does not necessarily mean Inventory has reserved a product for this order. If Checkout interprets the field as a promise to hold stock while Inventory means it as a snapshot, both sides can read the same JSON without sharing a contract.

This is semantic coupling. Two services do not need to import shared code or use the same database to depend heavily on each other. A dependency can exist because one side relies on an unstated meaning the other side never promised. A service API may include operations called by clients or collaborating services, as well as events the service publishes. API-first design helps surface disagreements before implementation: sketch the interface or IDL, review it with consumer developers, then agree on the operation, event, payload, state transition, and failure behavior before building both sides. OpenAPI can describe an HTTP interface; a Protobuf IDL can describe a gRPC service and its messages. Because two services are not compiled as one program, an incompatible change may appear only during runtime or integration rather than as a compiler error. Machine-readable descriptions help generate clients, servers, or structural checks, but a schema alone does not explain the full business meaning.

The payload format is also part of the contract. JSON and XML are text, so they are easy to inspect while debugging and can represent optional fields; JSON Schema can describe and validate a structure. In return, JSON/XML are often more verbose than binary formats, and producers and consumers still need shared rules for types, absent fields, null values, and validation. Protocol Buffers and Avro both use schemas/IDLs to describe messages and can generate codecs; binary formats often reduce payload size and parsing work but are harder to inspect directly in logs. In the book’s comparison, Protobuf tags fields so readers can identify them on the wire, while Avro needs a suitable schema to interpret data; the author describes Protobuf schema evolution as easier than Avro’s. This is a comparison made in the book’s context, not a claim that every Protobuf change is compatible or that every Avro system is hard to evolve. Both require teams to track compatibility rules, the schema in use, and how producers and consumers obtain it. Binary encoding does not make an API fast by itself: encoding is only one part of the cost compared with network round trips, server work, and the actual amount of data.

## Two axes help choose an interaction style

Describe the interaction before choosing REST, gRPC, or a broker. There are two separate questions:

1. Is a request handled by one participant or possibly many?
2. Does the caller need the result within this interaction?

| Interaction style | One or many recipients? | Synchronous or asynchronous? | What happens to the response? |
| --- | --- | --- | --- |
| Request/response | One service handles the request | Synchronous | The caller waits for one response soon enough to complete the interaction |
| Asynchronous request/response | One service handles the request | Asynchronous | The caller sends the request and continues; a later response must be correlated with it |
| One-way notification | One recipient | Asynchronous | The sender does not wait for a response; a notification reports something that happened but does not prove the consumer finished |
| Publish/subscribe | Zero or more consumers | Asynchronous | The message is delivered to interested subscribers; the publisher does not wait for a particular consumer |
| Publish/asynchronous responses | Many recipients may respond | Asynchronous | The publisher sends a request to several recipients, then gathers responses for a period |
| Synchronous one-to-many | Several recipients must respond within one interaction | No corresponding style in the book’s matrix | Synchronous fan-out can combine several calls, but the interaction then depends on every recipient it waits for |

Interaction style is independent of transport. Request/response can use REST/HTTP or a message broker; if the caller blocks for a reply, the business flow is still synchronous. Conversely, using HTTP does not mean every interaction must be synchronous. Richardson recommends asynchronous messaging for service-to-service communication and synchronous REST mainly for external applications such as mobile/web clients; this is the author’s architectural choice, not a rule for every system. If Checkout sends a command through a broker but keeps the HTTP request open until Payment replies, the user is still waiting for Payment. The broker may buffer messages and hide service locations, but it has not removed the synchronous dependency from the request path.

An event describes something that happened, such as <code>InventoryReserved</code>. A command asks the recipient to do something, such as <code>ReserveInventory</code>. Naming a command like an event can make a consumer assume that the decision already succeeded. Naming an event like an instruction ties the publisher to what a consumer must do.

A message contract also needs an envelope that makes the flow operable: the channel or topic, message type and schema version, a stable <code>message_id</code> that identifies the logical message across redeliveries, a <code>correlation_id</code> to connect the workflow, and, when useful, a <code>causation_id</code> to identify the message that triggered this one. A broker may have a separate delivery tag for each attempt; do not confuse it with the message ID. The payload holds business data; metadata helps with routing, tracing, and duplicate handling. These fields do not replace business rules or duplicate-processing safeguards.

## Synchronous calls make the outcome visible, but failures follow the call path

In the *remote procedure invocation* (RPI) pattern, a client sends a request to a service, the service processes an operation, and then returns a response. The client may block a thread or use a nonblocking/reactive API, but semantically it still expects a result within a finite time. How the client is written does not remove its dependency on the service at the other end: networks add latency, responses can be lost, and the caller may not know whether the operation ran.

These failures are not equivalent from the caller’s point of view. A connection failure or lost response can leave the outcome unknown; an invalid request needs corrected input; a domain rejection reflects business state; and a server error may be temporary or persistent. A slow response must be judged against a deadline, but a timeout alone does not prove the operation did not run. The contract should help the caller distinguish these outcomes, because retrying every failure in the same way can repeat a side effect. [Timeouts, retries, and backpressure](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) develops waiting and retry policies in more detail.

In the first version, Checkout keeps the customer’s request open until it knows the result from Inventory and Payment:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant CO as Checkout
    participant I as Inventory
    participant P as Payment
    C->>CO: POST checkout
    CO->>I: Reserve SKU-7, quantity 1
    I-->>CO: Reservation R-42
    CO->>P: Authorize 80 USD
    P-->>CO: Authorization A-91
    CO->>CO: Save order CONFIRMED
    CO-->>C: Order confirmed
    CO-)C: Publish CheckoutConfirmed
~~~

Suppose the client submits Checkout request <code>O-42</code> for one SKU-7 item with a total of 80 USD. Checkout reserves stock first, then asks Payment to authorize the charge. If both dependencies answer before the deadline, Checkout can confirm the order and publish <code>CheckoutConfirmed</code>. Other consumers, such as email or analytics, can react to this fact without Checkout having to know their identities in advance.

If Payment is slow, Checkout must hold the request and reservation until it receives a result or the deadline expires. If the call times out, Checkout cannot conclude that Payment never received the request: Payment may have authorized it while the response was delayed or lost. Retrying a transaction-creating command with a new identity could authorize the same charge twice. A timeout therefore means “the outcome is not known,” not “the operation failed.” The contract needs a way to identify an attempt, look up its state, or reconcile it; retry and idempotency mechanics belong in a specialized note.

Every call also holds resources at the caller. If Checkout serves requests that are waiting for Payment, the number of concurrent requests may grow and exhaust connections or workers. A deadline limits how long the caller waits; a cap on in-flight requests protects the caller; and a circuit breaker may fail fast when a dependency keeps failing. These mechanisms do not decide the business outcome for us: should the order fail, stay pending, or use older data?

If the operation succeeds only when Checkout, Inventory, and Payment are all available, and we assume their availability is independent and each is 99.5%, the path is available about 0.995³ = 98.5% of the time. This is an illustration for a chain of required dependencies, not a production forecast: failures may be correlated, fallbacks may exist, and not every dependency is equally important. The point is that the more services must answer within the same request, the more places can prevent the request from completing.

## Asynchronous communication moves the wait; it does not erase the work

Now change the contract for the same flow. Checkout validates what it can locally, saves the order as <code>PENDING</code>, records the command to send, and returns the order ID and its in-progress state. The workflow then requests a reservation and only asks for payment authorization after it receives a suitable result.

~~~mermaid
sequenceDiagram
    participant C as Client
    participant CO as Checkout
    participant I as Inventory
    participant P as Payment
    C->>CO: Create checkout O-42
    CO->>CO: Save O-42 = PENDING
    CO-->>C: Request accepted; check O-42
    CO-)I: ReserveInventory(O-42, SKU-7, 1)
    I-)CO: InventoryReserved(O-42, R-42)
    CO-)P: AuthorizePayment(O-42, 80 USD)
    P-)CO: PaymentAuthorized(O-42, A-91)
    CO->>CO: Change O-42 = CONFIRMED
    CO-)C: CheckoutConfirmed(O-42)
~~~

The client no longer receives a promise that the order has already completed during the initial POST. It receives a narrower promise: “Checkout accepted the request and gave you an ID to look up the result.” The client may open a status page, poll an API, or receive a callback or event if the contract supports it. The backend must persist enough state to continue after a process restart; keeping the ID only in memory and hoping the worker never stops is not enough.

Responsibility changes too. Before, the caller waited for responses and decided whether it could use them. Now Checkout owns the <code>PENDING</code>-to-final-result lifecycle; consumers must handle messages that arrive late or more than once; and operations must make queue backlog, failed messages, and processing time visible. If stock was reserved but Payment declines, another business action must release the reservation or allow it to expire. That compensating step does not happen merely because we use messages. A saga note will examine state machines and compensation in more depth.

A broker can hold a message while a consumer is temporarily unavailable if its durability is configured for that purpose, but it does not guarantee that every message eventually succeeds. A worker may crash after processing but before acknowledging a message, causing redelivery. Handlers need to be idempotent or track processed IDs; retries need bounds; and a poison message that repeatedly crashes workers needs to be quarantined for investigation. A correlation ID links the Checkout request to commands and results across processes. The transactional outbox handles the boundary between a database write and publishing a message; a dedicated note will explain that mechanism.

A queue also needs a path for a message that keeps crashing workers. In the book’s pricing-system example, a failing request was returned to the queue after its lock expired, so another worker picked up the same request and crashed too. Without a retry limit, the queue becomes a loop that kills workers instead of making progress. Set a maximum number of attempts, move failures to a dead-letter queue or “message hospital,” and let an operator inspect the cause before replaying after the defect is fixed. A deliberate replay still needs an idempotent handler. Keep a <code>correlation_id</code> to trace the whole workflow, not just one delivery attempt.

A broker is not the only way to tell consumers that data changed. A service can publish an ATOM/HTTP feed; consumers poll it and track where they last read. This reuses HTTP and feed tooling, but latency depends on the polling schedule, and each consumer must manage its cursor, duplicate observations, and its own progress. A broker often manages subscriptions and delivery state better, but adds another system to run, test, and operate. When using a broker, keep middleware mostly in the transport role; if business rules move into an overly smart integration bus, workflow and change ownership become harder to see again.

The MusicCorp example in the book makes the two approaches concrete. When a new customer registers, the system must create a loyalty record, send a welcome pack by post, and send an email. With orchestration, one service issues each request, receives the result, and decides what happens next. The workflow state is visible in one place, but if the coordinator takes on too many business rules, it can become a “god service” while downstream services shrink into thin CRUD wrappers.

With choreography, the registration service publishes <code>CustomerCreated</code>; Loyalty, Postal, and Email subscribe to the event and perform their own work. The publisher need not know how many consumers exist, so a new consumer can be added with fewer changes to registration. The trade-off is that the workflow no longer lives in one state machine: “loyalty was created, but email has not been sent” must be inferred from events and several handlers. End-to-end monitoring must therefore track the expected business steps and detect a step that is missing or failed. The book favors choreography for its flexibility as the system changes, but that is the author’s judgment; a coordinator can be easier to control when the workflow has explicit branches and compensation. The Checkout example above shows the same trade-off; the saga note explains state machines and compensation in depth.

### Use a local replica to avoid synchronous reads

Sometimes an external API still needs to respond immediately, but a service wants to avoid calling several other services synchronously for every request. One option is to keep a local copy of the data it needs: the owning service publishes events when that data changes, and the reading service subscribes and updates its projection. For example, the Order Service could maintain copies of data from the Consumer and Restaurant services so it can validate an order without calling both during the request.

This moves part of the dependency out of the request path; it does not remove the data dependency. The reading service needs to know how current its copy is, how much delay the business decision can tolerate, and how to handle duplicate or out-of-order events. It may also need to replicate more data than is reasonable; keeping a copy of every customer for a very large customer base can be expensive. A replica also does not solve how to update data owned by another service: it helps with local reads but does not grant write ownership over the source data. Use this approach when the required data can be copied selectively and its freshness fits the decision. If the decision requires the absolutely latest value, a lagging copy can produce the wrong answer.

### Return before finishing the rest of the work

If an external API still needs to respond during the current request, a service can finish its local work, record the intent to send messages in the same transaction, and respond without waiting for other services. The book illustrates this with `CreateOrder`: the Order Service validates what it can from local data, creates an order in `PENDING`, writes validation commands to the outbox, and returns the order ID. A relay publishes the commands afterward; the [outbox](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) protects the database write and message intent in one local transaction.

Consumer and Restaurant receive two separate requests: `ValidateConsumerInfo` and `ValidateOrderDetails`. Consumer checks whether the customer may place an order; Restaurant checks the menu item and delivery address. The two results can reach Order Service in either order. The service records the first result in the order state, then moves to `VALIDATED` only after receiving both `ConsumerValidated` and `OrderDetailsValidated`:

| First result | Intermediate state | When the other result arrives |
| --- | --- | --- |
| `ConsumerValidated` | `CONSUMER_VALIDATED` | Move the order to `VALIDATED` |
| `OrderDetailsValidated` | `ORDER_DETAILS_VALIDATED` | Move the order to `VALIDATED` |

Because Order Service commits the order before sending commands, it can accept and respond to a request while Consumer Service is temporarily down. When the broker/relay and service recover, queued messages can continue to be processed. But the initial response confirms only that the order was created in `PENDING`; it does not confirm that the customer passed validation, the menu is valid, or the card was authorized. The client must look up the status or receive a notification/callback, and the service must persist progress so it can continue after a restart.

The trade-off is that both the client and the system must understand a result that is not final yet. Work after the response still needs progress tracking, handling for late/duplicate messages, and a state for failed validation. The book connects this approach to the Saga pattern; compensation and coordination belong in the [Saga note](/en/notes/system-design/sagas-compensation-and-business-invariants/), while this section traces only the two validation responses and the `PENDING` state.

## A message has an envelope, and a channel defines its delivery

A message has a **header** and a **body**. The header contains name/value metadata; it commonly has an ID that identifies the message and may include a return address when the sender expects a result later. The body carries data as text or binary. They answer different questions: the body says what data or intent is being sent, while the header helps route it, correlate a result, and describe how it should be handled.

Three common message types are **document**, **command**, and **event**:

| Type | What does the message express? | Example |
| --- | --- | --- |
| Document | Data for the receiver to interpret | The result of a command |
| Command | A request to perform an operation with parameters | `ReserveInventory(orderID, items)` |
| Event | A notable fact that occurred, often a domain change | `OrderPlaced` |

A command is addressed to a service responsible for carrying it out; an event announces a fact so interested consumers can subscribe. Do not choose a channel from the message name alone: decide whether one consumer or every subscriber should receive it, and who owns its contract.

In the messaging model, a **channel** is an abstraction through which a sender writes and a receiver reads; it is not the same thing as a particular broker product. A path across an application boundary can be: business logic → sending port → message-sender adapter → channel → message-handler adapter → receiving port → business logic. The ports keep application interfaces in place, while adapters connect those interfaces to the transport. Business rules therefore do not need to call a broker library directly.

Two channel types have different semantics. **Point-to-point** delivers each message to exactly one consumer in the group reading the channel; several consumers may compete to handle different messages. **Publish/subscribe** delivers each message to every registered subscriber. A worker queue that shares command processing often fits point-to-point, while an event intended for independent services often fits publish/subscribe. Multiple subscribers receiving the same event does not mean each subscriber receives it exactly once; delivery and duplicate processing need their own contract.

When a client needs a result but should not force the workflow to wait immediately, asynchronous request/response uses two messages. The request carries a message ID and a reply-channel address; the service sends a reply to that channel and sets its correlation ID to the request’s message ID. The client uses the correlation ID to match the reply to the work in progress. Messaging lets code deliberately block until a reply arrives, but then the wait is still part of a synchronous flow; the queue’s ability to accept a message does not change the caller’s expectation by itself.

## An asynchronous API must specify its channels and message types

An asynchronous API is still a contract that another service must understand before it sends a message. Name each channel, the message types exchanged through it, their formats, and which service consumes or publishes them. A payload may use JSON, XML, or Protobuf; choosing a format does not define what a command, event, or reply means.

A service can expose operations in two ways. A **request/async response** API needs the command channel, the commands the service accepts, and the replies it may publish. A **one-way notification** typically uses a point-to-point command channel and specifies the command but promises no reply. Events are documented separately by naming the event channel and the event types and formats the service publishes. One channel may accept both commands that expect a reply and one-way notifications, provided the contract tells senders which message types require them to wait for a result.

When writing the specification, separate at least three parts: commands the service accepts, replies it may send, and events it publishes. For request/async response, state the reply channel and correlation ID so the consumer can match a result to its request; for a one-way notification, do not let the client interpret silence as proof that the business operation completed. Detailed fields such as schema version, retryable errors, access control, and result retention are contract decisions to add for the use case.

Richardson notes that, when the book was written, no broadly adopted standard documented channels and message types in the way OpenAPI documented REST, so he recommends a separate specification. That is an observation about the book’s publication context, not a claim that event API tooling is unavailable today. The lasting principle is that consumers need a versioned contract with clear message types and semantics before integration.

## A broker adds an intermediary and a buffer

A channel is a communication model; a broker is one way to implement it. In a broker-based architecture, a sender writes to intermediary infrastructure and the broker forwards the message to its receiver. The sender needs to know the channel, not every instance address. A broker can retain a message while a consumer is temporarily unable to process it, so both sides do not have to stay online for the entire exchange.

Without a broker, the sender communicates directly with the receiver. This removes a network hop, may reduce latency, and avoids operating a broker. In return, services must discover each other, sender and receiver must be available at the same time, and durable storage and safe redelivery become harder to provide. This is a trade-off in failure modes and operations, not just a speed comparison.

| Architecture | When it can help | Costs the design must account for |
| --- | --- | --- |
| Brokerless | A direct flow needs few components, low latency, and can tolerate both ends being online | Service discovery, no broker buffer, and harder guaranteed delivery |
| Broker-based | Sender and receiver locations should be decoupled, work should be buffered, or consumers should process later | The broker must scale and remain available; it can become a bottleneck, a failure point, and another system to operate |

Products implement the two channel semantics with different primitives. The book’s edition compares them as follows:

| Broker in the book’s table | Point-to-point | Publish/subscribe |
| --- | --- | --- |
| JMS | Queue | Topic |
| Apache Kafka | Topic | Topic |
| AMQP, such as RabbitMQ | Exchange + queue | Fanout exchange + one queue per consumer |
| AWS Kinesis | Stream | Stream |
| AWS SQS | Queue | Not listed for this edition |

These are examples of how the abstraction was mapped when the book was published; do not use the table as a current feature comparison of those products. Broker-based messaging also supports several interaction styles through the same channel model, reduces dependence on instance addresses, and makes the process boundary more explicit than RPC that tries to make a network call look local.

Choose a broker against concrete requirements: client languages and protocols; required ordering; delivery guarantees; whether messages must survive a broker restart; whether an offline consumer must receive earlier messages; scalability, latency, and competing consumers. Requirements may differ among flows in the same system. A broker optimized for latency might keep data only in memory, preserve no ordering, or promise no redelivery; durable and failure-tolerant writes usually cost more latency and operations. There is no best choice without a workload.

A broker or channel does not make a business effect happen exactly once. Define ordering by partition/key in [the note on ordering and partition keys](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/), checkpoint and delivery in [the note on message processing](/en/notes/messaging/message-delivery-ordering-and-processing/), redelivery handling in [the note on inbox and idempotency](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), and the database-to-publish boundary in [the transactional outbox note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/).

## Choose the contract for the consumer and the result it needs

REST, RPC, and GraphQL are ways to shape request/response interfaces; they do not answer whether the business flow waits for a result.

| Interface style | What the client expresses | A good fit when | Cost or boundary |
| --- | --- | --- | --- |
| REST over HTTP | A resource and the semantics of a method and status code | The resource has familiar operations and should use HTTP infrastructure | A screen may require several round trips; non-CRUD business actions need clear expression |
| RPC, including gRPC | An operation and a typed request/response | The API is a set of business actions or needs code generation and streaming | Unary RPC is still a remote network call; deadlines, transport failures, and message compatibility remain |
| GraphQL | The response shape the client wants | Consumers need flexible queries across resources | The server must constrain and optimize queries; a small payload does not imply little server work |

Richardson uses a **maturity model** to describe how much an HTTP API makes use of the protocol: level 0 sends calls through one URI; level 1 gives resources separate URIs; level 2 uses HTTP methods and status codes for their intended semantics; and level 3 places links or controls in representations so clients can discover the next action. This is a way to describe an API’s design, not an automatic quality score or a requirement that every system advance through the levels in order. At level 2, `GET /orders/42` and `POST /orders` already use HTTP more meaningfully than a single endpoint that accepts every command. Level 3 lets the server advertise the next action, but it helps only when clients actually follow those relations.

Resource APIs also have a cost when a screen needs to combine data: a client may need to fetch an Order and then its Consumer, or ask for an expanded representation. An `expand` option can reduce round trips for one case while making responses larger and harder to keep stable; GraphQL and Falcor are other approaches to querying across resources. Updates do not always map neatly to CRUD either: cancelling or revising an order can be expressed as a subresource or a distinct operation, but then the API should explain its semantics instead of pretending every action is an ordinary `PUT`. The book also uses Swagger to describe a REST interface and generate scaffolding; generated code can speed up a start, but it cannot stop two services from implementing incompatible contracts.

gRPC combines a typed RPC interface with HTTP/2 and Protocol Buffers: an IDL declares services, methods, requests, and responses, and a compiler generates client stubs and server skeletons for multiple languages. Protobuf messages use a binary encoding with field-number and type tags; a reader can skip fields it does not know, so some compatible changes can be deployed at different times when schema rules are followed. This does not make every change safe. gRPC can reduce large payloads, support unary calls and bidirectional streaming, but browser clients often need an extra compatibility layer, and older proxies or firewalls may not handle HTTP/2 as expected. More importantly, unary gRPC remains synchronous request/response: the caller and service can still be unavailable at the same time, and a network failure can still leave the outcome uncertain.

HTTP provides standardized semantics, but using HTTP does not by itself make an API RESTful. In a fuller REST design, a representation can provide hypermedia links or affordances (links or action controls a client can follow) that tell a client which action is available next; a set of JSON endpoints does not have that property automatically. For an internal API, a team may choose a pragmatic level of REST, but it should state whether clients rely on URLs, schemas, or links instead of using the REST label as a substitute for a contract. Under HTTP, GET is safe and idempotent; PUT is idempotent but not safe; POST is not guaranteed to be idempotent. “Idempotent” describes the intended effect of repeating an operation, not necessarily identical responses. If a POST that creates a transaction must be retried safely, the contract usually needs an idempotency key or a way to look up the outcome. RPC expresses an operation directly, but should not hide a remote call as a local call with no timeout. GraphQL lets a client select fields, but does not remove resolver cost or authorization work. gRPC supports unary and streaming RPC; a bidirectional stream is a long-lived communication channel, not automatically a durable queue or a complete business workflow. Reactive Extensions represent and compose asynchronous results as sequences on the caller side; they do not change network-call semantics: timeout, partial failure, and cancellation still need design.

Reactive Extensions (Rx) are useful when a caller wants to combine results from several calls into an observable flow and apply operations as results arrive. An Rx library may present blocking and non-blocking calls in a more consistent way, making composition or concurrent downstream calls easier to express. It changes how a program coordinates results; it does not turn network calls into local calls or solve timeouts, partial failure, or cancellation.

RPC can generate a client stub from an interface, giving callers a typed and convenient way to invoke operations. In return, the stub becomes part of the deployment contract. In the Java RMI example from the book, adding a method may require regenerating stubs; consumers that need it must upgrade, while older consumers may also need an upgrade even when they do not use the new method. Once a binary object crosses the wire, a field that looked internal may have become something clients depend on. Removing or reshaping it can break an older deserializer and force lock-step releases. Some newer protocols support safer schema evolution when compatibility rules are followed, but they do not make every change safe. Do not treat a local interface or domain object as a stable wire contract.

Hypermedia lets a client discover the next action from links in a representation. In MusicCorp’s *Give Blood* album example, the representation includes an <code>artist</code> relation for finding the band and an <code>instantPurchase</code> control for buying the album. The client follows the relation instead of constructing the purchase URI itself. The server can change a path or move the operation to another service without requiring a client update, as long as the relation’s meaning stays stable and clients actually follow the links. This reduces dependence on endpoint locations, but may add navigation steps and round trips; start with the link contract and measure which optimization is needed.

The representation format affects how clients understand those controls. XML has long-standing conventions and tools for expressing links and selecting parts of a document; JSON is often easier to read, smaller, and convenient, but JSON itself does not define a common link format. A JSON API can use a convention such as HAL or its own contract to describe relations. JSON does not make an API RESTful by itself, and XML does not guarantee a good design. The book reflects the technology context at its publication when it compares JSON’s popularity with XML’s tooling; choose based on client capabilities, tooling, and current compatibility needs.

For continuously changing data, a WebHook calls a registered consumer endpoint; a WebSocket keeps a two-way connection; HTTP streaming or Server-Sent Events push data one-way over a long-lived connection. They differ in direction, connection lifetime, retries, firewall behavior, and recovery after a disconnect. An HTTP callback is not automatically a durable message broker; a disconnected WebSocket also needs a way to reconnect and determine which events were missed.

To keep an API from exposing an implementation, do not serialize a database row or internal domain object and treat it as the public schema. A framework may make an API quick to build by exposing persistence entities, but the storage shape then becomes an implicit contract: a table or representation change can force consumers to change too. Use a consumer-facing representation that keeps its meaning when storage changes. While learning the domain, a temporary persistence layer may help avoid committing to a schema too early; temporary storage is only a short experiment, not a replacement for production durability. A shared client library can also make an API easier to call, but if it forces consumers to share a model, release schedule, or language, coupling has simply moved into a package.

REST over HTTP often benefits from available client libraries, proxies, caches, load balancers, and observability tools. It does not automatically generate a client stub as many RPC toolchains do, and frameworks may support HTTP methods unevenly. If a team builds a shared library to hide every difference, check whether it is recreating an RPC contract and a coupled release schedule. Choose based on the consumer, the operational ecosystem, and the contract to preserve; early convenience does not prove the protocol fits every API.

REST over HTTP can carry compact JSON or binary payloads, but encoding/decoding and protocol overhead still contribute to latency. For service-to-service communication with a very low latency target or tiny messages, another transport may fit better; some RPC frameworks support protocols such as UDP. This is a trade-off, not a rule that REST is always slow or RPC always fast: measure end to end while still designing the contract and network-failure handling.

## Sharing code and client libraries across service boundaries

DRY is useful when it reminds us not to repeat the same business rule across paths inside one service. But two services with similar models do not necessarily need one shared domain library: different contexts can give the same field name different meanings. If a library contains a model or behavior that every consumer must upgrade together, a small change forces several services to release again. The book describes services sharing a common-domain library; changing one entity required every service to update, and the queue also had to be drained so old messages would not break new consumers. That is deployment coupling packaged as a dependency.

Separate service bootstrapping from shared runtime code. A team can copy a template or service-creation workflow to standardize logging and configuration; each resulting service then owns its code. A shared library can still help when it contains transport concerns and does not force consumers to share a business model or release cadence.

Client libraries also have two sides. An AWS-style SDK can call an API through a dedicated client layer, while leaving upgrade timing to each consumer so the server can still release independently. A Netflix-style client library can centralize discovery, failure handling, and logging so calls work at large scale; that is a real operational capability, not just code deduplication. But if the library contains business assumptions, mandates one language, or must be updated by every client at once, the service boundary weakens. Decide who owns the library, whether consumers must use it, which parts are transport plumbing, and whether consumers control when they upgrade.

## A snapshot and a reference answer different questions

A message may carry a snapshot—such as a name and email as they were when an event was published—or only a reference such as <code>customer_id</code> that lets a consumer look up the latest state. A snapshot helps a consumer know what was true when the event occurred; a reference avoids sending a whole object and fits when current state is needed. But a reference makes the consumer depend on the data-owning service and can fail if that service is unavailable.

A snapshot can also age. An email queued an hour ago might use an old name or address if the customer changed it in the meantime. Conversely, if an event must record “who owned the order when it was confirmed,” looking up the current customer later may rewrite history. The contract should state when the data was true, how stale it can be, and when a consumer should use a reference. HTTP caching or a projection can reduce load but adds freshness rules.

Consider an email sent after an order ships. The event could carry a snapshot of the name and email at shipment time; the worker then avoids calling Customer Service, but the address may be stale if it changed before the email is sent. Or the event could carry a URI or ID for Customer and Order so the email service fetches current data at send time; that is fresher but adds a network call, load, and dependency on the source services. The event can include both the fact that occurred and a reference to the current resource when a consumer needs both kinds of truth. Choose based on freshness and historical meaning; do not make every consumer fetch a whole object when it needs only a few fields.

## Versioning is a plan for the time before both sides upgrade

Two services rarely release at exactly the same time. A consumer written to ignore fields it does not know is often called a *tolerant reader*; this is safe only when the new field does not change a business decision that consumer must make. A server should handle a missing request field with a default only when that default has a safe business meaning. “Optional” in a schema does not automatically mean safe in the business. Adding an enum value can also break an old client that assumes a fixed list of values.

Newman connects this approach to the **Robustness Principle**, also known as **Postel’s Law**: be conservative in what you send and liberal in what you accept. In the XML example, a consumer can break if its code assumes <code>firstname</code> is always directly beneath <code>customer</code>. The producer keeps the same name but moves it under <code>naming</code>. Instead of reading one fixed path, the consumer can use XPath to find the fields it needs at their new location; this tolerates a structural change as long as the field names and meanings remain the same. This is not permission to guess the meaning of missing data or accept every value: contract tests still need to catch a change that breaks a decision a consumer must make.

When a change breaks an existing meaning, do not force every consumer to upgrade in one step. One option is to expand the contract by supporting old and new forms at the same time, migrate consumers, and then remove the old form after measuring that no one uses it. Consumer-driven contracts or contract checks in a pipeline help discover which fields and behaviors consumers actually depend on; a version number alone does not prove compatibility.

Semantic versioning can help a team communicate the expected kind of change, but only when producers and consumers agree on its meaning and follow it. Creating a new endpoint version or running multiple service versions in parallel can support a migration when needed; the cost is maintaining several contracts, routing traffic to the right version, and deciding when the old one can stop. Delay multiplying versions when a compatible change will meet the need, but do not keep an old contract forever simply because its usage has not been measured.

In semantic versioning, the three parts communicate different intentions:

| Version part | Message the producer intends to send | What the consumer still needs to check |
| --- | --- | --- |
| `MAJOR` | A change is incompatible with the old contract | Which consumers must upgrade and when the old contract can stop |
| `MINOR` | A capability was added that old clients can still ignore | Whether the new feature is truly optional for old clients |
| `PATCH` | A fix was made without changing the published contract | Whether the fix changes behavior a consumer relied on |

For example, an application built against contract `1.2.0` may continue to call service `1.3.0` if the newer release only adds a capability and preserves the meaning of existing fields. But an application that needs a capability introduced in `1.3.0` cannot assume that service `1.2.0` has it. If a provider changes or removes behavior an old client relies on, the change needs a major version or another compatibility plan. This is a promise about the intended kind of contract change; the version number does not test the implementation or every consumer assumption.

For a real breaking change, a provider can temporarily serve both old and new endpoints. An older mobile app might keep calling `/v1/orders` while a newer app moves to `/v2/orders`; the team observes use of the old version and removes `/v1` only when no consumer still needs it. A URI version is visible in logs and route configuration. Another option is content negotiation through a media type, such as `Accept: application/vnd.example.order+json; version=1`; the path stays shorter, but operators and tools must inspect the header to know which contract was called. An adapter in a service or API gateway can accept several contract versions and translate them into an internal model; that translation needs tests for each version and still needs a plan for retiring the old one. Choose consistently, document routing, and test both contracts.

The book illustrates a staged migration from experience: at one point the team had to keep three endpoint versions running, which Newman does not recommend because the retained code and tests become a burden. They translated v1 requests into v2, then v2 requests into the v3 endpoint so it was clear which compatibility code could be removed after consumers moved. This is an example of *expand and contract*: first support old and new forms, migrate consumers, and then remove the old form. For RPC, operations can be separated into namespaces such as <code>v1.createCustomer</code> and <code>v2.createCustomer</code>; once both calls and message types have several versions, the number of wire formats to maintain grows quickly. Newman does not conclude that a URI or a header is always better: a URI is easy to see, but clients that assemble URLs themselves can become hard-coded to that path.

One service deployment can serve endpoints v1 and v2, perhaps translating both into one internal model. Running two independent service executables side by side is a different choice: it may be necessary when old devices cannot be upgraded, but it also requires routing, testing, and bug fixes across versions. Do not treat endpoint versions and service versions as the same thing; the [service boundaries and independent deployment note](/en/notes/system-design/service-boundaries-and-independent-deployment/) examines the operating cost of multiple service versions.

Versioning has to preserve semantics as well as syntax. Renaming a field while keeping the same JSON structure does not help a client understand a new currency unit. Conversely, adding a new field while changing the meaning of an old one is still a breaking change. In Protobuf, field numbers are part of the binary contract; when deleting a field, reserve both the old number and name so later schemas cannot reuse them. Reserving the name also protects JSON and TextFormat representations. The gRPC note covers Protobuf compatibility in depth.

## Same flow, different responsibilities

| Situation | Synchronous request/response | Asynchronous messaging |
| --- | --- | --- |
| A dependency is slow | The request holds resources until its deadline; the caller needs an error or unknown-outcome behavior | A queue may buffer if the broker and retention settings allow it; business state waits for a consumer |
| A dependency is unavailable | The request may fail immediately; a fallback is safe only if it preserves business meaning | A message may wait, but the backlog grows and the result is delayed; consumers still need retries, idempotency, and error handling |
| The client needs a final result immediately | A fit when all dependencies must respond within the time budget | A poor fit if the contract returns only “accepted”; the user experience must change or the required confirmation must remain synchronous |
| Main responsibility | The caller manages deadlines, retry safety, and how to show errors | The service/workflow manages state, consumers manage repeated processing, clients track status, and operators monitor queues |

There is no universally better choice. Synchronous communication makes immediate outcomes easier to follow and suits actions that need a decision now, but coupling in availability and latency grows along the call graph. Asynchronous communication helps when delayed results are acceptable or when load needs to be absorbed, but it requires a status contract, observability, retries, idempotency, and a way to report the result to the user.

**Question:** If Payment slows down and Checkout changes from a synchronous call to publishing a command, which responsibility leaves the client and which responsibilities appear?

**Answer:** The client no longer holds the request open for Payment and cannot treat the first response as payment confirmation; it must accept <code>PENDING</code> and then poll or receive a result notification. Checkout must own the state and move it to <code>CONFIRMED</code> or <code>FAILED</code>, while the Payment consumer must handle the command safely if it is redelivered. Operators must monitor backlog and failed messages. If the business cannot accept a pending order or a delayed result, switching to asynchronous messaging alone violates the product contract; the required confirmation must remain synchronous or the user experience must be redesigned.

## Check your understanding

Suppose Inventory successfully reserves stock, but its response is lost. Checkout reaches its deadline before it learns the result. Can it conclude that no reservation exists?

**Answer:** No. A timeout only means Checkout did not receive a response in time; Inventory may already have recorded the reservation. Sending the command again with a new identity might reserve stock twice. The contract needs an idempotency key that remains stable for the same operation, a way to look up the reservation by request ID, or a reconciliation process. With asynchronous messaging, the result may arrive as a message instead of a response; correlation and duplicate handling are still required.

## Read next

- [API communication](/en/notes/network/api-communication/) — HTTP semantics and client-side interface design.
- [Service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/) — ownership and compatibility when schemas change.
- [Bounded contexts and data ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) — identify who owns business invariants and state.

## Sources and scope

- Sam Newman, *Building Microservices*, Ch.4, PDF pp.59–98: integration goals, shared databases, sync/async, request/response and event-based collaboration, orchestration/choreography, RPC/REST, brokers, asynchronous failure, state machines, client libraries, snapshots/references, tolerant readers, versioning, UI composition, COTS, and the strangler pattern. UI aggregation belongs in the API gateway/BFF note; shared database design is expanded in the data-ownership note; transactional messaging and retry mechanics have dedicated notes.
- Arnaud Lauret, *Designing Web APIs*, Ch.2, PDF pp.23–40: REST, RPC, GraphQL, WebHooks, WebSockets, and HTTP Streaming, including tradeoffs in client experience, connections, retries, firewalls, noise, and server-side complexity.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Ch.3, PDF pp.95–139: interaction styles, API-first design, format and version evolution, REST/gRPC, partial failure, discovery, message/channel model, brokers, ordering/duplicates, transactional messaging, and reducing synchronous dependencies. Section 3.4.2 (pp.135–138) adds the limits of replicated data and the `CreateOrder` flow, which returns an order ID while the order is still `PENDING`, then receives two validation results in either order. Circuit breakers, service discovery, transactional outbox, deduplication, and sagas have dedicated notes.
- Standards and documentation consulted: [RFC 9110, HTTP Semantics](https://datatracker.ietf.org/doc/html/rfc9110), [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [gRPC core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/), and [Protocol Buffers: deleting fields safely](https://protobuf.dev/programming-guides/proto3/#deleting). These references qualify claims about HTTP methods, API descriptions, deadlines/streaming, and message-schema evolution; Go/gRPC implementation belongs in specialized notes.

The Checkout scenario is a teaching model; it was not run against a real broker, payment gateway, or database. Publishing an event must be connected to the database change through a reliable mechanism; this note does not claim that simply calling <code>publish</code> after a commit is safe.
- R0119, PDF pp.119–126, adds the asynchronous API specification, broker/brokerless trade-offs, and broker-selection dimensions. Ordering and duplicate handling route to the specialist notes linked above; PDF p127 only opens transactional messaging, so outbox mechanics are reserved for the next work order.

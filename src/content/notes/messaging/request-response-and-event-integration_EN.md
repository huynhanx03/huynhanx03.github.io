---
title: "Connecting Synchronous APIs to Event Systems"
category: "Messaging"
tags: ["messaging", "event-driven", "request-response", "microservices", "read-model"]
description: "Follow a request from an API through events, processing state, and the user interface to distinguish acceptance from completion, choose how to read progress, and handle data that may still be stale."
updated: 2026-11-07
translationKey: "messaging/request-response-and-event-integration"
draft: false
---

A customer clicks “Create report.” An API can check permissions, accept the request, and reply immediately. But collecting the data, building the file, and storing it may take several minutes. If the API waits until the work is done, the connection may time out. If it reports “success” as soon as it receives the request, the customer may believe the report is already available.

We need to connect two communication styles with different timing. **Request-response** replies directly to a call. **Event-driven** records facts for one or more components to process later. Choosing only one style for an entire system often gives up useful properties of the other. This note follows a request through an API, an event stream, a read model, and a user interface. It also shows when synchronous processing is still the right choice.

The note on [messages, commands, and events](/en/notes/messaging/messages-commands-events-and-contracts/) distinguishes an intention from a fact that has happened. The note on [CQRS projections and query consistency](/en/notes/system-design/cqrs-projections-and-query-consistency/) explains in more depth how a read model is updated.

## 1. Synchronous APIs and event streams solve different needs

A synchronous API is useful when the caller needs an immediate answer: whether the data has been saved, what identifier was assigned, or why the operation was rejected. The call and response form a direct exchange. If the receiver has not replied, the caller must wait or handle a timeout.

An event stream is useful when work should continue independently of the original connection, when several consumers may need the result, or when the system needs to retain a history from which different data models can be built. A producer publishes a fact; consumers read it and decide how to use it.

Both styles can exist in the same bounded context. The API accepts a request, while events tell later steps that work was requested or completed. Using events does not make every query asynchronous. An API is still a suitable choice for many short reads with a clear result.

The communication shape is different too. REST/RPC is usually a two-way call: the caller sends a request and waits for a response. Dataflow built from streams usually passes changes one way and asynchronously; a processor reads input, transforms it, and emits output for another step. This can coordinate several stages without calling services one by one, but the result may not be ready in the initial request, and ordering and freshness become part of the contract.

## 2. External events can be autonomous or reactive

Two kinds of activity commonly enter a system through an API.

Exposing the broker and its streams directly to every external device often creates difficult access and security concerns. An API receiver provides a clear ingress point: it authenticates the request, validates its schema, and routes the event to the appropriate stream. Most systems keep the broker internal and use request-response at the external boundary.

An **autonomous event** is sent by an external product based on its own activity. A phone application might report that a user started a video, or a sensor might send a temperature reading. Many devices may send these events in batches or as they occur.

A **reactive event** exists because a service sent a request to another system. The service builds a request, calls an endpoint, and waits for a result. That result may only acknowledge receipt, or it may contain a business fact that a later step needs.

Not every request should be retained as an event. A call to fetch the next 60 seconds of a video may only support the interface. Ask whether the system needs to keep this fact for business processing, share it with another consumer, or analyze it later.

## 3. Analytical data from devices needs a schema before it is sent

A receiver can accept analytical events and route them by type. For example, video-view events and button-click events may go to separate streams because they serve different consumers and purposes.

If a device sends an unstructured string, the backend has to guess its meaning and split it into fields. Instead, the producer should create events according to a known schema. Checking data at the point of production detects errors closer to the producer, while consumers know which fields they can use and what the data means.

Users do not upgrade their phones at the same time. For a while, old and new application versions may send different schemas. The backend needs to support those versions deliberately, define routing and schema evolution, and avoid forcing users to upgrade for every small change. A schema guarantees structure under the chosen contract; it does not by itself prove that the producer recorded the correct business fact.

Figure 13-2 shows both V1 and V2 applications sending click events through a receiver into the click stream. This is a deliberate choice at the ingestion boundary: the system needs to know which schema each payload follows and which consumers can read it. It should not silently interpret an old payload as if it already had the new shape.

## 4. Should a third-party response become an event?

Consider two calls. An email provider replies that a send request was accepted. If the business only needs to know that the request was sent, retaining the full response may add little value. A payment service, on the other hand, may return whether the payment succeeded, an error, and a traceable reference. Accounting or ordering needs those facts to decide what happens next and reconcile the payment, so the response should be represented as an event with a clear contract. The provider’s reference is not automatically the request’s idempotency key: the two identifiers may serve different purposes and scopes.

The difference is the response’s business meaning, not whether the endpoint uses HTTP. Keep a result when it changes a business decision, is needed for reconciliation, or should be observed by another consumer. If it is only diagnostic information, a log may be more appropriate than a business event.

## 5. Place a request-response call inside event processing

A consumer can read an input event, apply logic to create a request, call an external API, validate the response, continue the logic, and publish an output event. The API result becomes another input to the processing flow.

~~~text
Read OrderSubmitted
        ↓
Build a shipping-rate request
        ↓
Call the carrier API and wait for the result
        ↓
Validate the contract, result code, and response body
        ↓
Create DeliveryQuoteReceived or DeliveryQuoteRejected
        ↓
Publish the output event, then commit suitable read progress
~~~

The book’s example uses a blocking call and commits offsets only when the processing result is satisfactory. This is a logical sequence for explanation, not an atomic guarantee across the broker, external API, and database. If the request caused an external effect but the consumer failed before recording the result, the event may be processed again and the call may be repeated. See [consumer idempotency and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for operation identity and safe handling of redelivery.

The book’s pseudocode uses HTTP 200 as its success branch. A real integration must interpret status codes according to that API’s contract; 200 should not become the only success condition for every endpoint.

## 6. Parallel calls can lose ordering when the stream requires it

A consumer can send several nonblocking requests, wait for their results, and then continue. This uses waiting time more effectively when the external endpoint is slow. However, calls may finish in a different order from the input events.

The author limits this parallel pattern to queue-style streams, where ordering is not preserved. If order within a partition or entity matters, preserve it by processing sequentially per key, limiting concurrent work, or ordering results before applying them. The order in which requests were sent does not establish their completion order.

## 7. Replaying an external call can produce a different result

An event processed today may call an API using today’s price, weather, or external status. Replaying the same event next week may produce a different answer. A retry can also repeat an effect, such as sending another email or creating another transaction.

Replay does not make an integration deterministic. If an external result must become a historical fact, store the accepted response as an event and let downstream consumers process that fact. If the system must call the API again, use a stable operation identity and the external provider’s idempotency policy when available. A timeout is not proof that the request was never carried out.

A third-party API may also change its schema or the meaning of a response. The consumer needs to validate the contract, contain failures, and decide explicitly when to retry, pause, quarantine, or finish with a business outcome.

## 8. Replay needs throttling and quotas

Event-driven consumers often run as fast as they can. Rewinding part of a stream after a failure can create a burst of requests to an external API. The provider may reject or block traffic, or charge much more for usage above a baseline.

The consumer needs rate limits, must avoid tight retry loops, and should respect the provider’s quota. It can slow consumption during replay, limit concurrency, pause in a controlled way when overloaded, and resume after a suitable delay. A quota limits traffic; it does not solve duplicate effects or differences between the original result and a later call.

## 9. An event-driven service can expose a read API

A service can consume events to update state while also exposing an API for queries. It builds state from input streams; the API lets clients read the state owned by that bounded context.

Figure 13-4 makes the path concrete: one instance consumes streams A and B, a processing topology updates materialized table P0, and a REST API reads that table. The local state has a changelog backed by the event broker to support recovery. The API therefore answers from state already materialized by the processor; it does not wait for a synchronous query to run back through the stream. The companion note on [event-processing frameworks](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/) explains changelog-based state restoration in more depth.

DDIA calls the transformation and update of data the **write path**. The **read path** reads the derived data and constructs a response. A read model or materialized view is where these paths meet. We do more work when data arrives so that a later query can be faster and shaped for the screen.

A read API does not mean exposing the broker to every client. The service can still own authentication, authorization, selecting which data to return, and the freshness contract of its response.

## 10. Internal state split by partition must be routed

With one instance, it may build all the state needed to serve requests. When the state or load grows, several instances commonly split it by key. A key maps to one partition, and each partition is handled by one consumer instance in the group, so a read request must reach the instance that currently owns the key.

An instance can apply the partitioner to the key in the request, find the partition, and compare it with the current assignment. If the load balancer sends the request elsewhere, that instance may forward or redirect it. Figures 13-4 through 13-6 in the book show this routing path.

If a state store has hot replicas, a secondary instance may serve reads to reduce load. The trade-off is that a replica may lag behind the primary by its replication delay. The API needs to say when that level of staleness is acceptable; different screens may have different freshness requirements.

## 11. A smart load balancer reduces forwarding but cannot remove races

If a load balancer distributes requests randomly across instances, a request may reach an instance that does not have the key. With uniform distribution across n instances, the chance of an initial hit is about 1/n; real behavior depends on key distribution and routing. As the instance count grows, misses followed by forwarding can increase latency and load.

A smart load balancer can know the partitioner and assignment table, then send the request directly to the right instance. It can infer assignments from metadata in repartition or changelog streams for the state store. But assignments change during a consumer-group rebalance, and a request may arrive while the routing table is stale. The service still needs to handle a misrouted request, for example by redirecting it or asking the client to retry safely.

This routing also couples the load balancer to topology and state-store names. If topology changes without a matching routing change, requests may go to the wrong place. The book recommends keeping routing inside the service’s deployment and testing scope. Smart routing is a latency optimization, not a correctness guarantee.

## 12. An external state store lets every instance serve the same data

When state is in an external store, every instance can read any key without forwarding a request to the instance that owns a partition. Adding or removing consumers also does not require a new instance to rebuild all internal state before serving requests. The service can scale stream processing separately from its API capacity. The number of request-serving instances may even exceed the partition count: an instance with no partition assignment can still read the store or wait as a standby, depending on the implementation. The book presents this as enabling smoother scaling and deployment options with less downtime than internal state; it is an architectural possibility, not a guarantee that every rollout has zero downtime.

Clients should still access the data through the service API, rather than querying another service’s external store directly. If two bounded contexts depend on the same database schema, the shared store becomes an implicit contract: changing a table or write permission can break another consumer without going through the data owner’s API.

## 13. One bounded context can use one or two executables

The simpler option is one executable that consumes events and serves requests from the external store. There are fewer deployment components, and adding instances can increase both processing and read-serving capacity. An instance beyond the partition count can still receive requests even if it is not assigned a partition to process.

Another option is to separate the event processor and API server into two executables. They can use different languages, libraries, and scaling policies. A failure in event-processing code is less likely to stop the API, although the API’s data may become stale. The book treats them as a composite service in one bounded context, code repository, and coordinated test, build, and deployment process.

The trade-off is that a topology or state-structure change may require changes in both components. Separate executables do not automatically create independent ownership; integration tests and a deployment plan are still needed. If one side changes its schema before the other is compatible, the system can fail even while both processes are running.

Another boundary separates application code from durable state. A web service can run in several instances, handle a request, and discard that request’s temporary state after replying; a database keeps state that must be shared while providing durability and concurrency control. This separation makes it possible to add, remove, or upgrade servers without moving state that lives inside a process. It does not mean every piece of state belongs in a database: local state can be appropriate when losing it on restart is acceptable.

Modern applications also need dependency/package management, version control, rolling upgrades, metrics, and calls to external services. A database is primarily designed to store and query data; using it as a general runtime for every kind of application code can make these deployment needs harder. Deployment and cluster-management platforms are built to run applications. This is a reason to separate code from state when it helps, not a rule that triggers or stored procedures are never appropriate.

A database often behaves like a mutable shared variable, but a passive one: applications query it periodically to find out whether its value changed. A subscription or change stream replaces some polling with reactions to changes, much like the observer pattern. When a change in one place triggers code elsewhere to update an index, cache, or read model, we can view the application as dataflow rather than only code operating on a database variable.

The book’s phrase “separation of Church and state” is a pun on Alonzo Church and lambda calculus: pure functional computation does not need mutable state. The technical point is that processing logic can be separated from durable state, but the boundary still needs a safe way to apply and observe changes.

## 14. A request can be handled immediately, converted to an event, or combined

The direct approach performs the operation and returns the result. The event-first approach converts the request to an event, writes it to a stream, and lets a consumer update data. A combined approach keeps short, immediate requests synchronous and turns only business facts that need sharing or long-term processing into events.

Event-first provides a durable record of the request and lets multiple consumers build state. The trade-off is that a read model may not be updated when the client reads immediately after the command. This is **eventual consistency** on the read-after-write path: the source has recorded the command, but the projection needs time to receive and apply the event.

The book suggests keeping the value just written in memory for application-side operations where appropriate. That does not replace materializing it into a database when the next operation needs a join or a durable query.

## 15. The interface must show when work is still in progress

In a synchronous system, users often expect a response almost immediately. Event processing may take longer because of queues, processing, and external dependencies. If the API says “accepted” but the interface displays “completed,” the interface has collapsed two distinct states into one.

The interface can show “accepted,” “processing,” “completed,” or “unable to complete.” It may disable a later action if the user cannot safely continue yet, but it should not disable the whole page when the user can do other work. If a projection is bootstrapping from history while new events keep arriving, the service also needs to decide when it has caught up enough for the interface to rely on that state. Decide when to update based on two questions: how a stale view could affect the user’s decision, and whether frequent updates improve or disrupt the experience.

When a connection fails, the client may resend its request. If the server recorded it before the response was lost, the server may receive a duplicate. Operation identity or idempotency is needed so that a repeated request does not create another job or unwanted side effect. Do not conflate a client retry with broker redelivery: if a consumer processes the same event again, its side effects need a separate mechanism; see [consumer idempotency and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

## 16. Polling is simple; push reduces delay but still needs resynchronization

With **polling**, the client calls the API on an interval to ask whether the job changed state. It is easy to implement and recovers when a client returns, but a long interval makes the displayed state stale, while a short interval increases requests even when nothing changes.

With server push, the server sends updates through Server-Sent Events (SSE) or WebSocket when state changes. Think of the application model as a local copy of server state and the screen as a materialized view rendered from that model. A stream of changes extends the write path from where a change originates, through logs and processors, to the device. Durable on-device state can let users keep viewing or editing some data offline, then synchronize when the connection returns. A client still needs an initial read; while offline it misses notifications, so it must catch up from a retained cursor/history or read the state again after reconnecting.

SSE supports reconnection and the Last-Event-ID field, which reports the last event received by the client ([WHATWG HTML Living Standard, §9.2.4](https://html.spec.whatwg.org/multipage/server-sent-events.html#last-event-id)). The protocol does not store application events or guarantee unlimited server-side replay; the server still needs retention, cursor, and recovery policies. An end-to-end write path from a device interaction through an event log and processor back to the interface can have low delay; “real time” here describes desired latency, not a response-time guarantee. Push notifies the client of a change, while the read API can remain the place to fetch the full representation and check current status. WebSocket does not provide replay or durable delivery by itself either.

## 17. Represent long-running work with a status resource

When an API cannot finish work during the request, it can accept a job and return an identifier for a resource that tracks it. HTTP **202 Accepted** means that the request was accepted for processing but has not completed. [RFC 9110 §15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3) says that the work might still be disallowed later; the status does not promise that it will finish. The response ought to describe the current status and point to a status monitor when one is available.

An illustrative contract:

~~~http
POST /exports
Content-Type: application/json

{
  "clientActionId": "client-action-73",
  "range": "2026-10"
}
~~~

The API responds:

~~~http
HTTP/1.1 202 Accepted
Location: /exports/EX-73
Content-Type: application/json

{
  "exportId": "EX-73",
  "correlationId": "REQ-919",
  "status": "accepted",
  "acceptedAt": "2026-11-02T10:15:00Z"
}
~~~

Assume the job and event-publishing intent are committed together, the worker uses a stable job ID to tolerate reprocessing, the version increases per job, and the completion notification and projection are updated separately. Follow the illustrative state of EX-73. The versions and IDs below are teaching data; no system was run:

| Step | Job owner and event | Projection used by GET | What the client knows |
| --- | --- | --- | --- |
| 1. Accept | The API records job EX-73 as accepted, version 1, with an ExportRequested publishing intent in one local transaction | EX-73 is not present yet | The client receives 202 and /exports/EX-73; it reports accepted, not completed |
| 2. Start processing | The worker reads ExportRequested and changes the owner state to running, version 2 | It may still be at version 1 | Polling may still return accepted although the worker has started |
| 3. Complete | The worker stores the artifact, changes the owner to completed, version 3, and publishes ExportCompleted | The completion event has not been applied to the projection yet | SSE may report completion at version 3 before the GET view catches up |
| 4. Read again | The owner is still completed at version 3 | GET currently returns running at version 2 | 200 says the GET succeeded; it does not prove the view reached version 3 |

At step 1, the job write and event intent need a reliable boundary; an outbox is one option discussed in the related note below. After that, the worker and projector update separate state in separate steps. The completion notification and the read model can therefore arrive at slightly different times.

Here, clientActionId is an application-contract field that lets the server recognize a repeated intent; it is not a field defined by RFC 9110. If the same clientActionId is sent again with the same content, the server can return EX-73 instead of creating another job; if the content differs, the contract needs to define rejection or conflict handling. Location is an API design choice that tells the client where to read progress; it is not evidence that the report has been produced. A later GET of the status resource can return accepted, running, completed, or failed according to the business contract.

## 18. Correlation, job identity, and idempotency answer different questions

In the example, exportId identifies the job the client can query. correlationId links logs, events, and processing steps belonging to the same incoming request. eventId identifies one event. An idempotency key helps the server recognize that a client is resending the same intent to create a job.

These values can be linked, but they do not replace one another. A correlationId is useful for tracing but does not prevent a repeated side effect. An eventId shows that two deliveries refer to the same event; it does not necessarily identify the same business operation. Carrying related identities from the input event through the worker to the completion event helps trace the flow, while deduplication rules remain tied to the action that can repeat.

## 19. A read model needs to publish its own freshness

Suppose a POST was accepted at job version 1, but the projection has not seen the event yet. A GET may find the job but still show version 0 or an old state. HTTP 200 says that the GET succeeded and returned a representation of the resource the endpoint exposes ([RFC 9110 §6.4.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-6.4.1)); it does not define how far behind that projection may be relative to another data source.

The API should state how far the view has progressed, for example with a version, sequence, or as-of time, and whether the read may be eventually consistent. If the client needs to see at least version 1, the API can wait for a bounded time, return a contract-defined “projection not caught up” state, or let the client read the job owner’s state. Do not make the client infer freshness from a 200 status code.

A materialized view is a trade-off: we do more work on the write path to make read queries lighter. Caches, indexes, and projections all move the boundary between the two paths. They shift cost to another time; they do not eliminate it.

## 20. A read request can be an event, but that is not always worthwhile

DDIA describes a deeper model: send both read requests and write events through the same stream processor. The processor handles a request as a one-time join with a table or state, then emits the result to an output stream. A one-off query passes through the join and disappears; a subscription is a persistent join with future changes.

A join may also depend on time. If a purchase event joins against the current exchange rate, replaying the calculation later may use a different rate and produce a different result. To reconstruct the original purchase result, the system needs the reference data from that time. Similarly, a local cache replaces a synchronous call only while it stays fresh enough; polling or subscribing to a stream of rate changes are both ways to keep it updated.

Recording read events can help explain what a user saw before making a decision. In a shop, the predicted delivery date and displayed inventory can influence a purchase; a query log can reconstruct what was presented and trace causal dependencies between data and decisions. The trade-off is extra I/O, storage, and processing for every read. If an application already records queries for operations, using that log as a processing source may require less change; otherwise, this is a new cost.

A query on one shard often gains little by being sent through a stream and collecting one response. The same model can combine state from several shards: for example, a fraud check may join reputation scores for an IP address, email, billing address, and shipping address when those datasets are partitioned differently. A database with a distributed join engine may be simpler; a stream processor is an option when the application needs scale beyond what an available database solution provides. The processor keeps state for aggregations or joins, and some frameworks let clients query that state, making the processor act like a small database. Each choice must weigh routing, read-event storage, and complexity against an ordinary database query.

## 21. Example: a newspaper moves through design and approval

A design team arranges articles and advertisements in a newspaper template. When the layout is ready, the team exports a PDF to file storage and publishes a PopulatedNewspaper event with a newspaper identifier, version, PDF URI, and per-page metadata. Each metadata item has a page number, content type (advertisement or article), and content ID. The event carries the description consumers need; the large file stays outside the stream.

The designer’s interface does not need to turn every drag-and-drop action into an event. The design bounded context only needs to publish a business fact when a newspaper is ready for review. Inside that context, the team can use familiar synchronous interfaces and workflows. However, if the newspaper database records state but its event is not published, the stream and service state diverge. The note on [the outbox and publication boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) analyzes this dual-write failure.

## 22. Approval events preserve history and keep decisions with the right context

The editor publishes an event saying that a newspaper is awaiting approval, approved, or rejected, together with its version, reviewer, and comments. A rejection can identify the advertisements that need changes. Once the editor approves, the service publishes the newspaper to the advertiser-review stream. The payload can keep the shape of PopulatedNewspaper, but its meaning has changed: this version has passed the editorial gate and may be sent for advertiser approval. “Layout populated” and “editor approved” are therefore not interchangeable events.

The advertiser service decides which advertisers need to respond, creates a PDF slice containing only the material each one may see, and records a separate result for each advertisement. A result event can carry the newspaper identifier and version, the PDF-slice URI, page number, advertisement ID, advertiser ID, approval decision, and comments. Sending the URI of a slice instead of the full PDF helps prevent one advertiser from seeing unrelated advertisements or content. The interface may also be publicly accessible, so branding and security belong to the advertiser context.

Several advertisers may publish events with the same newspaper identifier. These are separate decisions, not duplicate copies of one entity. The service may ask only advertisers whose contracts or revenue make their approval significant. It aggregates results per advertisement; the workflow advances only after every requested advertiser has responded or timed out. A summary returned to the editor can preserve history and current states such as waiting, approved, rejected, or timed out, along with the relevant page, advertisement, advertiser, and comments. In this example, the streams contain enough information to rebuild approval state, so a separate external state store is not required. If a projection is added, the team should treat it as state derived from the event history.

The editor still owns layout, article flow, and the final editorial decision. It can reject a newspaper before, during, or after advertiser review. Separating the services lets the editor consume an aggregate result instead of managing the advertiser list and every response; advertisers do not gain authority over the whole publication.

The event sequence provides an auditable trail: which version was submitted, who rejected it, which advertisement needs a change, what comments were recorded, and which version passed each gate. The newspaper identifier and version connect events for one publication; each event still needs its own identity. Do not collapse “candidate created,” “editor approved,” and “all advertiser responses completed” into one status: they describe different decisions and owners.

## 23. Microfrontends change how frontend teams and products are composed

Three organizational approaches are common:

| Approach | How are frontend and backend composed? | Consequence |
| --- | --- | --- |
| Monolithic backend | A large backend team and a separate frontend team communicate through APIs | Familiar, but one feature may require coordination across teams |
| Microservice backend with aggregation | Independent services provide APIs and events to a shared frontend | The backend is more separated, but the aggregation layer can become a place where everyone puts business logic |
| Microfrontend | The interface is split by business function, with a supporting backend for each part | A team can own a slice from interface to processing, while the overall experience still has to be composed |

Microfrontends align frontend ownership with a bounded context and product needs. They do not require all components to use one framework or release on the same schedule; a team can choose a codebase, language, and deployment approach that fit its work. The composition layer combines interfaces; search rules remain with Search, and review rules remain with Reviews.

## 24. Composition by business context makes products easier to add or remove

A microfrontend can be added to an existing experience without making a monolithic interface larger. Its backend consumes the needed streams, builds suitable state, and applies logic for that product. Because the scope follows a business requirement, a team can try a new feature, observe the result, and remove it without pushing its logic into every other service.

This benefit depends on real responsibility boundaries. If the aggregation layer starts to contain rules for Search, Reviews, and Profile, it becomes a logical monolith even if the code is split across services. When every team uses this layer but none owns it, small changes can accumulate into a shared bottleneck. Calling something a microfrontend does not create ownership; clear contracts and responsible teams do.

## 25. Microfrontends have consistency and operational costs

Independent teams may produce inconsistent colors or interactions. A style guide and shared component library can keep the experience consistent, but both need ownership, a contribution process, and coordination for changes. Shared components should avoid business logic from one bounded context; otherwise, other teams depend on rules outside their responsibility.

A sweeping UI-library change may require several frontends to rebuild, test, and deploy again. Microfrontends may also duplicate some code and inherit the operational, observability, and deployment costs of microservices. They may load at different speeds or fail to load. The composite interface needs to show which part is waiting, which part failed, and which parts still work. One slow widget should not make the entire page appear unresponsive. Team independence reduces some coordination while adding operational surfaces to observe and manage.

## 26. Example: separating experience search from reviews

The first version of an application serves experiences and reviews through one service and interface. A key/value store supports basic reads but cannot find locations near the user. When the product needs location-based search, Search needs a more suitable storage and query model. Reviews has distinct responsibilities and can become its own context as well.

Figure 13-16 shows the interface after the split. A product shell contains Search and Reviews and holds the logic needed to stitch the two services into one page; it does not contain their domain rules. The user enters an address, Search turns it into latitude and longitude, then calculates distances to nearby experiences. Reviews keeps its review responsibilities but is no longer coupled to Search.

Figure 13-17 shows the backend change. Version 1 has one service for experience search and reviews with a key/value store. Version 2 separates Search and Reviews into two services with separate stores; Search uses a geo-document store that supports both full-text and location queries. Both versions still consume the same experience, user-profile, and review streams. Reviews are first published as events, which each service then ingests into its own store. This lets the team split Reviews into a microservice without synchronizing review data from the old internal store to the new one. If review data existed only inside version 1’s store, extracting the service would require a plan to export it and move it into a long-term event stream.

The event streams keep core business data outside each service’s implementation. As long as the streams provide enough data, a team can rebuild state into a more suitable store without migrating state between implementations. Search can also consume the profile stream to personalize results; looking at the inputs shows which bounded context uses which data. This is harder to make explicit in a monolith where the database also acts as the communication layer between components. The stream still supports only the use cases allowed by its schema and level of detail. The example separates three responsibilities: Search owns location-based queries, Reviews owns reviews, and the product shell combines them into a user experience.

## 27. Check your understanding: the API returns 200 but the projection is stale

A client has just requested a job. A GET of its status returns 200, but the read-model version has not reached the version accepted by the command. What can we conclude?

We cannot conclude from 200 alone that the job failed or completed. First, the contract must say whether the status resource reflects the owner or a projection, its current version or as-of point, and what freshness the client needs. If the client only needs to know that the job was accepted, the accepted state is enough. If the screen needs read-your-writes through the new version, the API can wait for a bounded time and return a representation at that version, report that the projection is behind under its own contract, or route the read to the owner. Any choice needs a timeout and must not promise a system-wide snapshot that the system does not provide.

## In summary: synchronous calls at the edge, events connect the work behind them

External systems commonly start with request-response, whether a person or a machine sends the request. When a machine’s input structure is known ahead of time, a service can receive it through an API and publish the data as events for later processing. With a third-party API, the service must parse the response and convert it to its own schema, so partner changes can make the integration brittle. Events then connect later processing steps. If a user action continues asynchronously, the interface needs to show whether the work was accepted, is still in progress, or has completed.

Microfrontends extend capability boundaries to the interface: backends build state from the events and entities needed by the business, while the frontend composes UI pieces for a product experience. When streams preserve sufficiently detailed business data, a service can change its store or split apart without forcing components back through one shared internal database. The trade-off is that the team must manage event contracts, component ownership, visual consistency, performance, and failures across independently delivered parts.

Not every request needs to become an event, not every stream should become an API, and not every microfrontend makes a system simpler. Choose boundaries based on what response the caller needs, which facts must be shared, who owns each decision, whether the streams contain enough data to rebuild state, and which operational costs the team can support.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 13, PDF pp.229–256: external events, third-party API integration, state serving, requests in workflows, asynchronous interfaces, approval workflows, and microfrontends.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, PDF pp.576–584 and the summary on p.603: stream services versus request-response, write/read paths, client-side state, pushed updates, read requests as events, and multi-shard queries. Replay and correctness sections are routed to W186 and W198.
- [RFC 9110, §§6.4.1 and 15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3): representation content and the meaning of 202 Accepted. Only relevant sections were read; this is not a full HTTP audit.
- [WHATWG HTML Living Standard, §§9.2 and 9.2.4](https://html.spec.whatwg.org/multipage/server-sent-events.html#last-event-id): SSE and Last-Event-ID during reconnection; the server still defines event retention and replay.


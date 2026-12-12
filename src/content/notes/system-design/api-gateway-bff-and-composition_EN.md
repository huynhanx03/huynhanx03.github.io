---
title: "API Gateways, BFFs, and API Composition"
category: "System Design"
tags: ["system-design", "microservices", "api-gateway", "bff", "api-composition", "graphql"]
description: "Follow an order details page to understand how an API gateway hides service topology, a BFF serves a client type, and API composition combines data with clear limits."
updated: 2026-11-28
translationKey: "system-design/api-gateway-bff-and-composition"
draft: false
---

An order details page may need the order status, restaurant progress, delivery location, and payment status. In a monolith, one endpoint often returns that whole view. Once the data lives in different services, a mobile app may have to call several APIs over a mobile network before it can render the screen.

We will use this order page to answer three questions: which service should a client call, who should combine the data, and what happens when one service is slow or unavailable? The answers lead to API gateways, BFFs (*Backends for Frontends*), and API composition. They all deal with the boundary between clients and multiple services, but each pattern addresses a different problem.

You should know [how services communicate over APIs](/en/notes/network/api-communication/), [service boundaries and data ownership](/en/notes/system-design/service-boundaries-and-independent-deployment/), and [contracts between services](/en/notes/system-design/service-communication-and-contract-boundaries/). This note focuses on organizing the external API and composing read data. Business rules and transaction decisions remain with the services that own them; see also [ACID and transactions](/en/notes/database/acid/).

## When each client calls every service, internal structure leaks outward

Suppose the order page needs four pieces of data:

| Data | Owning service |
| --- | --- |
| Order ID, items, and order status | Order Service |
| Whether the restaurant accepted the order or is preparing it | Kitchen Service |
| Courier, location, and estimated delivery time | Delivery Service |
| Payment status | Accounting Service |

If the mobile app calls all four services directly, it must know each service address and contract. An internal change such as splitting a service, changing its protocol, or revising its API can force an external app to change too. Releasing a mobile app is also slower than deploying a server: users may delay an upgrade or keep using an older version.

Four calls also mean four network trips from the client. Mobile networks usually have higher latency than a LAN; each round trip contributes to wait time and battery use. If the four services are independent, the client can call them concurrently so the wait is closer to the slowest call. If one request depends on another, the delays accumulate. In either case, the app still owns the composition logic, error handling, and the resources used by each request.

Different clients do not face the same situation. A web server on a trusted LAN, operated by the same organization, may call internal APIs directly if that is simpler. Browsers, phones, and partner applications often need fewer requests, protocols that work well over the internet, and more stable contracts. A partner API may need to remain compatible for a long time because an organization cannot require all partners to upgrade together.

| Client type | Common conditions | API implication |
| --- | --- | --- |
| Server-rendered web app | Runs inside the organization’s network, with low latency and close backend collaboration | Can call services directly when composition is simple |
| JavaScript in a browser | Runs over the internet and often renders a data-rich interface | Reduce round trips; it may need a richer response than a mobile screen |
| Mobile app | Variable network, limited battery, users may delay installing an update | Avoid many small calls and do not require every client to upgrade together |
| Partner app | Built and released by another team | Needs a stable public contract; backend teams should not own every historical partner version |

A server-rendered web app explains why not every client needs the same call pattern. It usually runs inside the organization’s network, communicates with the backend over a LAN, and is developed within the same organization; it may call services directly when composition is simple. Browser JavaScript is easier to update than a mobile app, but it still pays internet latency, and a data-rich desktop interface may need to combine more services. Partner apps have a different constraint: their contract may need to remain stable for years. A public API therefore often has its own owner and release pace, with a separate team maintaining that contract instead of asking every service team to support every old version. A gateway is one way to keep the public API separate from the internal service map.

Internal services may use gRPC or AMQP when appropriate, while browsers or phones outside the firewall may not be able to use those protocols conveniently. The issue is not only whether a client has a library to send a request: internal protocols, service addresses, and response-composition rules can all expose implementation details through an external contract.

Some needs can be served by a focused operation on a shared API instead of creating a BFF. *Designing Web APIs* describes Slack adding `rtm.connect` so a client could obtain only a WebSocket URL, while `rtm.start` returned a large workspace state. That story is a historical example of reducing a payload for a common need; it does not make the operation a BFF. A BFF fits when client types need different contracts, release cadences, or composition logic and a team clearly owns each one. Each BFF adds code, deployments, policies, and operational surface, so use one when the client-specific differences justify that cost.

Chapter 13 of *The Design of Web APIs* adds a useful sequence: optimize the model, returned fields, operation flow, caching, and conditional requests before creating a mobile-specific API. Add a separate optimized API layer only when those changes still cannot meet a client’s distinct flow or contract. That layer can call reusable operations underneath, but it needs clear ownership, a fan-out budget, data limits, and a release cadence. If it merely hides many sequential calls, the client still waits for their latency and the system still performs the same amount of work.


## An API gateway creates an external boundary for the application

An API gateway is the entry point for external API clients. A client sends a request to the gateway; the gateway forwards it to the owning service or calls several services and combines their responses.

```mermaid
flowchart LR
  C["Mobile / browser / partner app"] --> G["API gateway or BFF"]
  G --> O["Order Service"]
  G --> K["Kitchen Service"]
  G --> D["Delivery Service"]
  G --> A["Accounting Service"]
```

A gateway commonly handles some of the following:

| Responsibility | What it does | Question to keep clear |
| --- | --- | --- |
| Routing | Maps a method, path, header, or request attribute to a destination service | Which API belongs to which service? If commands and queries are split, does routing distinguish methods? |
| API composition | Calls multiple services and builds one client-facing response | Which fields are required? Which may be absent when a provider fails? |
| Protocol translation | Accepts a client-friendly protocol and calls the internal protocol | Does the translation preserve meaning, errors, and user identity? |
| Edge functions | May authenticate, authorize, cache, rate-limit, log, or collect metrics | Should a shared policy live in the gateway, an edge service, or the owning service? |

For an endpoint owned by one service, the gateway can act as a **reverse proxy**: it receives the request, chooses a backend, and forwards the request and response. For example, a routing map might send `GET /orders/O-42` to the Order Service URL. That is routing; it does not combine data or execute order rules. For an endpoint that needs data from several places, the gateway can run API composition: call services over the internal network and combine their responses into one external operation. It can also translate external HTTP to internal gRPC when the two sides use different protocols. Figure 8.4 shows a mobile client making one request to an API gateway while the gateway still calls the providers behind it. This reduces the round trips the client must manage; it does not remove fan-out between services.

A gateway keeps clients from needing the full service map. It also adds a component that must stay available, remain observable, and handle all external requests. If a central team has to approve and deploy every API change, the gateway can become a queue for product teams.

The gateway may authenticate a caller and enforce some permissions at the edge. Services still need to check permissions that depend on data and rules known only to those services. For example, a gateway can confirm that a client is signed in while Order Service confirms that the user may view order O-42. Moving every business decision into the gateway obscures where the rule belongs.

Edge functions can live in backend services, a separate edge service, or the gateway. Caching and metrics may sometimes fit a backend; authenticating centrally before a request reaches a service is often safer. A separate edge service isolates shared policy from data composition, but adds a network hop. Putting shared processing in the gateway removes that hop and an operating component; in return, the gateway needs boundaries so it does not become a place where every team adds logic.

## API composition combines responses through each service’s API

API composition is a way to implement a query by calling the APIs of the services that own the data and aggregating the results. It has two roles:

- A **provider** returns data owned by its service.
- An **API composer** decides which providers to call and combines their responses into the result a client needs.

Before choosing where to compose, look at the interface constraints. A desktop website may show more detail on a wide screen; a phone is usually touch-driven, has less space, and may use a slow or expensive mobile connection. Each request and response also uses battery. An interface in a low-bandwidth setting—the book uses SMS in some regions as an example—may need a much smaller interaction and payload. Core business capabilities may stay the same, but fields, navigation, and the number of round trips should fit the device and connection. The SMS example reflects the book's context; it is not a requirement for every product.

If services already expose XML or JSON over HTTP, browser JavaScript can send requests to retrieve or update data. The client must then render interface components, synchronize state, and manage those calls. Calling a binary RPC protocol directly from a browser may be harder; a native mobile application may use that protocol more easily. Regardless of whether the client can make the calls, many small requests still create many network round trips. A gateway or BFF can aggregate them, but it does not remove the downstream work or dependencies.

The book’s example is `findOrder(orderId)`: a query that returns `OrderDetails` for one specific order. The composer calls Order Service for basic order information, Kitchen Service for preparation progress, Delivery Service for delivery status/location/ETA, and Accounting Service for payment status.

| Provider | Lookup key in the example | Data returned for `OrderDetails` |
| --- | --- | --- |
| Order Service | `orderId` is the Order primary key | Basic order information and status |
| Kitchen Service | `orderId` references the Ticket | Preparation status from the restaurant’s perspective and estimated ready time |
| Delivery Service | `orderId` references the Delivery | Delivery status, current location, and estimated delivery time |
| Accounting Service | `orderId` references the Charge/Bill | Payment status |

Each provider queries its own data and returns it through its API; the composer combines the small results using the same `orderId`. This is close to a simple key-based equijoin for one order. It is not a SQL join across the services’ databases. If a query must scan many orders and filter or sort by fields owned by several services, the composer may have to pull too many records into memory; that is a reason to consider a read view shaped for the query.

The composer can live in three places:

| Location | A good fit when | Costs to consider |
| --- | --- | --- |
| Client | The client is on a trusted network, is easy to update, and needs to combine a small number of APIs | The client knows internal topology, handles multiple failures, and may become chatty |
| API gateway or BFF | An external client needs one compact response and one request | The gateway gains composition logic, fan-out, and provider dependencies |
| Standalone composer service | A complex query serves several clients or needs an independent release cycle | Adds another service, API, and operational cost |

Choose based on who uses the query, which protocols the client can call, how many round trips are acceptable, and who can release changes. There is no requirement to put every query in the gateway. If a query only combines two simple results, the gateway may be enough; if the composer starts owning business rules, review the boundary.

## Parallel fan-out reduces waiting, but still uses every provider’s resources

If one call needs the result of another, the composer must run them sequentially. If four services are independent, the composer can send all four requests at once. With sequential calls, waiting is close to the sum of the service times. With concurrent calls, waiting is closer to the slowest call plus response assembly and network overhead.

For example, four providers respond after 100 ms, 140 ms, 220 ms, and 300 ms. Sequential calls take about 760 ms before gateway processing is included. Concurrent calls may wait about 300 ms and then assemble the result. This comparison applies to independent calls; if Kitchen can only be called after Order returns a status, that dependent step still follows the first result.

Fan-out is when one request creates multiple downstream calls. Running them in parallel does not reduce the number of requests. Each external request may still create four internal calls, so the gateway and services still do that work. If each endpoint fans out again, one request can multiply into many downstream requests. Limit the overall deadline, each provider’s time budget, concurrent calls, and response size. Detailed timeout, retry, and rate-limit behavior belongs in the specialist notes.

Asynchronous code can make independent work and dependent steps explicit. The book’s examples use CompletableFuture, Reactor Mono, RxJava, Scala Futures, and JavaScript Promise. These abstractions help avoid deeply nested manual callbacks, but the code still needs to define which errors remain failures, which become unavailable data, and when to complete the response.

NIO handles I/O without waiting on a dedicated thread for each connection; an event loop dispatches I/O operations to handlers. This can help I/O-heavy workloads and reduce connection-related thread count. It does not make CPU-heavy work faster by itself, and callbacks/event loops make code harder to follow if a handler blocks. The book records a workload-specific Zuul result: an I/O-intensive cluster increased throughput by 25% and reduced CPU utilization by 25%; a CPU-intensive cluster saw no improvement. Do not transfer those figures to a different workload without measurement.

## A partial response is correct only when the contract distinguishes missing data from a failed read

When a provider fails, the composer needs to know whether that data is required to answer the query. “No restaurant has accepted the order” and “Kitchen Service could not be reached” are different facts. If both become `null`, the client cannot know which state to display.

Classify response sections before implementing the endpoint:

| Dependency type | What failure means | What the response should say |
| --- | --- | --- |
| Required to identify the resource, such as the order itself | The query cannot be answered correctly | Return an appropriate error; do not construct an unidentified order |
| Useful but not essential to the result’s meaning, such as courier location | Other sections may be returned if the UI supports partial data | Mark this section unavailable instead of saying “no courier yet” |
| Not created yet in the business process, such as delivery before a courier is assigned | This is a normal business state | Return “not started” or an equivalent business value |

Listing 8.4 in the book treats Order as required data and Ticket, Delivery, and Bill as optional sections; errors from the three optional providers become `Optional.empty()` so the rest of the response can still be assembled. This favors availability, but `Optional.empty()` does not by itself distinguish “no data yet” from “the provider could not be reached.” If the client needs that distinction, the response must preserve a separate failure state instead of dropping the value. A required provider such as Order can still fail the whole operation.

An API can return partial data if the client can see each section’s state. For example, `delivery.state = "unavailable"` means the gateway could not retrieve an answer; `delivery.state = "not_started"` means the owning service confirmed that delivery has not begun. Avoid exposing internal details such as stack traces or sensitive service information in client-visible failure reasons.

Fan-out also lowers the chance that a whole response is available when every provider is required. Availability here means the probability that a component can serve a request during the measurement window. If the gateway and four independent providers each have 99.5% availability, a simple estimate for an endpoint that requires all five components is `0.995⁵ ≈ 97.5%`. This is only a simplified model: outages can be correlated, availability windows may differ, and an optional provider does not necessarily need to fail the endpoint.

A gateway must also protect itself from both instance failure and dependency failure. Multiple instances behind a load balancer let traffic continue when one gateway instance fails. For a slow or unavailable service, a circuit breaker can stop sending more requests while the dependency is failing, so gateway resources are not held for too long. The breaker protects the call path; it does not decide which data may be omitted. The contract still needs to distinguish an unavailable optional section from a legitimate empty business result. See [circuit breakers, bulkheads, and fallbacks](/en/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/).

A gateway can use a cache to return previous data while a provider is unavailable, but that response is old data. Include an observation time or data age in the contract when the client needs freshness information. Do not use cached data to decide payment, authorization, or an operation that needs current state. For a cache shared across requests, its key and policy must preserve tenant, user, and access scope; a per-execution GraphQL cache has a different scope from a shared HTTP cache. See [API caching](/en/notes/go/api-caching-conditional-requests-and-negotiation/).

The Slack Flannel example in *Designing Web APIs* shows another way to reduce client cost: instead of sending the entire workspace at application startup, an edge cache provides a query API so clients can fetch data on demand and update local state with later requests. This arrangement reduces the startup payload, but it does not turn several reads into one shared snapshot. If a composer combines data from several providers, it still needs to define which providers are required, what it returns when a section is unavailable, and how fresh cached data must be.

Even when every provider responds successfully, the composer does not create a shared transactional snapshot. Order may have moved to `CANCELLED` while Kitchen still returns `PREPARING`, because the two reads happened at different times. If a client needs a consistent business decision, let the service that owns the rule make it; combining responses does not create a transaction across services.

## Use API composition while the query can still be assembled efficiently

API composition fits a simple query: the composer fetches one record or a few pieces of data through provider APIs and combines them. It becomes expensive when a query must filter, sort, or join large datasets using fields owned by different services. The composer may have to load too many records into memory before filtering them.

For example, “orders for customer A from the last three months that contain an item from restaurant B, sorted by delivery time” may require data and indexes owned by several services. Calling each API and filtering at the gateway costs network capacity and makes the gateway understand too much internal structure. If this query is important and repeated often, a read view designed for it may be appropriate.

CQRS (*Command Query Responsibility Segregation*) is one option for such a read view: a query service keeps data organized for the query and is updated from changes published by data-owning services. The query can be more efficient, but the system must accept and manage the delay between a write and the updated view. A read view needs a schema, event handlers, safe update behavior, and a rebuild strategy. This note uses CQRS only as a decision boundary; a separate CQRS note will cover projection design, event handling, idempotency, read-your-writes (a caller can observe a change it just made), and rebuilding the view.

Do not create CQRS only because data is spread across services. First measure whether API composition is actually too slow, loads too much data, or cannot express the query. This is also Chapter 7’s closing rule: prefer composition while it still answers the query well; choose CQRS when a query needs a dedicated view and that benefit pays for storage, synchronization, duplicate/concurrent event handling, and eventual consistency at the client. The [CQRS note](/en/notes/system-design/cqrs-projections-and-query-consistency/) explains those mechanisms in depth.

## Compose the interface from fragments a service owns

API composition and UI fragment composition operate at different layers. With API composition, a composer fetches data through service APIs and combines it into a response; the client still renders the interface. With UI fragment composition, each service or capability-owning team supplies a rendered interface fragment, and an assembly layer combines the fragments into a page or screen. For example, a commerce page might assemble product details, inventory, and recommendations owned by different teams.

A fragment should be large enough to follow a capability with a clear owner—for example, an order-management page—rather than split into tiny widgets that require another team for every change. This model reduces waiting only when the capability-owning team can also change its corresponding interface. If a central team builds the UI while other teams own the services, even a small change still crosses team boundaries and may recreate a layered architecture: services provide capabilities while a central UI layer decides how all of them are presented.

On the web, an implementation might use server-side templates that call services for fragments, or route URIs to components and assemble them at the presentation layer. The tradeoff is that independently built fragments can produce an inconsistent experience or design language; an interaction that crosses fragments is also harder to coordinate. A native app cannot simply embed a server-rendered component as a web page, so it will usually call APIs and render the interface itself.

The two approaches can coexist. A web page may assemble a few presentation fragments while each fragment uses API composition to fetch its data. If fragments need to share substantial state or interact frequently, revisit the boundaries: the interface may have been split more finely than the capability users actually work with.

*Building Microservices* discusses UI fragment composition in Chapter 4, physical PDF pp.87–93. Treat it as an option for organizing interface ownership and assembly, not as an automatic reason to turn every widget into a service.

## Client-specific APIs and BFFs: each interface may need its own contract

A one-size-fits-all API often sends the same amount of data to a phone, a browser, and a partner. A phone may need order status and ETA; an admin page may need history and operational details; a partner needs a stable contract. A client-specific API shapes operations and responses around the needs of a client type.

One gateway can contain separate API modules for mobile, browser, and public clients. A common layer can provide reusable capabilities such as authentication and configuration. A module can use configured rules for an operation that only forwards to one service; an operation that composes several services usually needs a custom handler. Module separation enables independent work only when ownership is separated too: client teams own their modules, while the gateway team maintains shared capabilities and operates the platform. Automated pipelines let teams release changes without waiting on a central team. If every module still queues for central approval and deployment, splitting the code has not removed the ownership bottleneck. Figure 8.5 illustrates a gateway layered into client-specific APIs and common functionality.

A BFF separates the API for each client type into its own gateway, developed and operated by that client’s team. This lets the team change the API alongside the interface, isolates failures and load between client types, and allows each gateway to scale independently. An automated deployment pipeline lets a team release its BFF without waiting in a gateway team’s queue. In return, every BFF must be deployed, observed, secured, and operated; shared edge code may be duplicated or moved into a library that several teams must upgrade together. Figures 8.6–8.7 contrast two ownership models: client teams owning separate modules in one gateway, or each team owning a separate gateway/BFF; a common layer can still be shared.

Figure 4-10 in *Building Microservices* places a dedicated backend behind the mobile app, customer website, and helpdesk website. The distinction is not just the number of gateways: each backend is owned by the team responsible for that interface and contains the aggregation needed for its experience. If everything is pushed into one large layer, it can become thick and a change to one interface may wait on another team. Even with separate BFFs, rules such as pricing, customer permissions, or order state belong to the service that owns the capability; a BFF should contain only interface-specific behavior.

The composition styles can also be combined. A website can assemble service UI fragments, while a mobile app uses a BFF to call the APIs it needs through its own backend. Choose per channel and keep capability boundaries coherent: if order behavior is copied into a fragment, a BFF, and a service, a later change must be made in several places. A shared authentication/authorization layer can sit in front of BFFs, but its placement needs to match the system’s identity and policy boundaries.

Section 13.8 (PDF p.363) describes three API perspectives an organization may use: a **System API** integrates with a particular source system; a **Business API** expresses business concepts or workflows without making consumers depend on which source system stores the data; an **Experience API** shapes operations and responses around a client group or experience. These are boundaries of responsibility that can be layered, not three mandatory hops for every request. Each new layer adds coordination, a contract, telemetry, deployment, and a failure boundary. Create one only with a clear owner and reason, such as hiding a vendor-specific schema or giving mobile a distinct flow. A BFF often serves as the Experience API for one client type.

The Chapter 13 summary (PDF p.365) adds one reason to put experience-specific optimization at the right boundary: when a consumer group needs substantial optimization, an Experience API can sit over a Business API and preserve a reusable business contract. This is conditional, not a rule to add another layer. Add one only when a consumer really needs a different flow or representation; otherwise the new orchestration layer adds contracts, hops, and failure points.

Figure 13.5 in *The Design of Web APIs* illustrates a use-case-specific dashboard operation: it returns about 20 KB in 100 ms and uses 1% of the trace’s infrastructure load, compared with an initial flow that can take 400–11,400 ms, transfer about 630 KB, and use 99% of the load. The design point is to return the ready-to-use data the dashboard needs instead of making the consumer fetch every transaction and implement business logic. If a specialized operation serves only one screen, or its implementation still reads every transaction, it may trade flexibility for a performance promise it cannot meet. Make ownership, data, flow, and budgets explicit; a BFF is one boundary to consider, not a prerequisite for optimization.

| Choose | A good fit when | The cost |
| --- | --- | --- |
| One shared gateway with client-specific modules | Shared infrastructure matters and teams can release modules independently | Requires clear ownership boundaries, automated pipelines, and control of a central bottleneck |
| One BFF per client team | Clients have significantly different needs, release pace, or load | More processes and deployments; shared capabilities need deliberate management |

The book uses Netflix as a historical example: device teams once wrote thousands of Groovy scripts to route and compose APIs. According to the book, the gateway at that time handled billions of requests each day, with an API call fanning out to six or seven services on average. The approach worked but became cumbersome, so Netflix moved toward independent NodeJS modules in containers and an API layer using Falcor. The useful lesson is about ownership, fan-out, and isolation. The technology, scale, and figures in the case study reflect the time the book was written; they are not benchmarks for comparison with a current system.

## GraphQL lets a client select fields; resolvers still have to call services

When several clients need different combinations of fields, fixed REST endpoints can force the server to create many endpoints or add field-selection parameters. GraphQL lets a client write a query that names the objects and fields it needs. The server publishes a schema of types, fields, and relationships; clients can ask only for what the schema allows.

A schema can define `Query` with fields such as `order(id)` or `consumer(id)`. An `Order` can have scalar fields such as `status`, an enum for a finite set of values, a list of objects, or reference fields such as `restaurant` and `deliveryInfo`. A field can take arguments and return another type. The client selects the fields it wants:

```graphql
query {
  order(orderId: "O-42") {
    status
    restaurant {
      name
    }
    deliveryInfo {
      estimatedDeliveryTime
    }
  }
}
```

The client might request only `status` on a phone and add restaurant and delivery details in a browser. Aliases let it request several results of the same type in one query and distinguish them in the response. A query can include several root fields; variables pass IDs or filters separately from the query shape. GraphQL also has mutations for creating or updating data. A query normally permits independent fields to run in parallel; a mutation’s top-level fields run serially in textual order. Serial execution does not create a database transaction: an earlier mutation can succeed even if a later field fails. Every mutation still needs to follow the invariants and ownership of the business services.

Figure 8.9 shows how a GraphQL schema can connect an object graph to several services: the client still sends one query to the gateway, while the gateway calls the corresponding data sources. One external round trip does not mean one internal call or a cross-service join performed automatically by GraphQL.

Each schema field can be connected to a resolver. Listing 8.8 shows three resolver inputs: the parent object, the field arguments from the query, and the `context` shared by that execution. For a root field such as `Query.orders`, the first object is usually only a placeholder; the resolver reads `consumerId` from the arguments and calls `OrderHistoryService` through a proxy in the context. For a nested field such as `Order.restaurant`, the parent object is the Order returned by the previous resolver; the resolver reads that Order’s `restaurantId` and calls `RestaurantService`. A resolver can return a Promise; GraphQL waits for its value and uses the returned object as input to the next fields. (Microservices Patterns, printed pp.286–287; physical PDF pp.316–317.)

| Input | Root-field resolver | Nested-field resolver |
| --- | --- | --- |
| Parent object | The execution’s root value, often unused | The object returned by the parent resolver, such as an Order |
| Arguments | Values supplied by the client for that field, such as `consumerId` | Arguments supplied for the nested field, if the schema defines any |
| `context` | State and dependencies shared by the query, such as service proxies | The same execution context, used to call the right service |

Figure 8.11 traces a nested query through the engine: first `Query.consumer` retrieves a Consumer; then `Consumer.orders` retrieves the list from Order History Service; next, the engine walks each Order and invokes the resolvers for the selected `restaurant` and `deliveryInfo` fields. The result is a Consumer–Orders tree composed from the services that own each part of the data. This is API composition in the resolvers, not a cross-service join performed by the schema. (Figure 8.11, printed p.287; physical PDF p.317.)

With N orders, the `Order.restaurant` resolver can produce N calls to Restaurant Service. GraphQL permits an executor to resolve independent fields in normal mode—commonly in parallel—but the actual scheduling depends on the implementation. This can reduce waiting time; the round trips and backend work still remain. Parallel execution therefore does not remove N+1: it changes how calls wait, not whether they are grouped.





Batching and caching address two different kinds of round trips. The book presents them as separate server-side optimizations:

| Technique | What it reduces | Restaurant example |
| --- | --- | --- |
| Batching | Many object loads become one batch call | `DataLoader` collects `restaurantId` values and calls `batchFindRestaurants(ids)` |
| Caching within a request | Repeated loads of the same object reuse the earlier result | If several Orders refer to one restaurant, do not fetch that restaurant again during the same query |

Listing 8.9 uses `DataLoader` for both: `findRestaurant(id)` calls `load(id)`; the loader collects keys requested during the same processing turn and invokes an application-provided batch function. The loader and `RestaurantServiceProxy` are created per request, so one query’s cache cannot mix data with another user’s request. Batching helps when a service has an API that accepts many IDs; caching helps when the same key is requested repeatedly. If all N keys are different, caching does not remove N reads; without a batch API, batching cannot turn them into one request.

These techniques reduce duplicate or groupable calls, but they do not shrink the response, bypass authorization, or impose query-depth or query-cost limits automatically. This part of the book analyzes resolver-generated round trips; it does not present a formal query depth/complexity budgeting mechanism.

Because the client chooses the fields and relationships to query, the server needs limits for queries that are too deep or expensive and must check access to the data returned by each resolver. A schema defines the shape of data that can be requested; it does not prove that the client may see every record. Detailed resource protection and authentication belong in specialist API/security notes.

GraphQL and BFF can be combined: a BFF can publish GraphQL for one client, or a GraphQL gateway can serve several clients. GraphQL provides flexible field selection; BFF defines an API boundary and ownership by client. Choose based on actual needs: if each client needs only a few stable operations, a REST BFF may be easier to manage.

The GraphQL server needs a web framework to receive requests. In Listing 8.10, the Apollo–Express example combines the schema and resolvers into an executable schema; Express creates a handler that executes queries against it and routes both GET and POST `/graphql` requests to that handler. A context factory receives the request, creates service proxies/repositories, and makes them available to resolvers. This is the library integration shown by the book’s edition, not a requirement of GraphQL itself.

The example does not implement security. The book suggests authenticating at the gateway, for example with Passport, then placing user information in the context and passing it through repositories to downstream services. Having a user in context only gives resolvers identity data; the system still has to enforce access where the operation or data is owned.

A client can call the HTTP API directly and format the query itself, but the book recommends a GraphQL client library to format requests and provide conveniences such as client-side caching. Listing 8.11 shows a client method sending a query with a `consumerId` variable; the method requests exactly the fields it needs. Client-side caching is a separate layer from server-side batching/caching and does not change data ownership.

Figure 8.10 summarizes the gateway path: Express receives the request, the GraphQL engine reads the schema, a resolver selects a service proxy, and the proxy calls the service that owns the data. The book’s Listing 8.4 contains a code/API mismatch: it assigns `Mono.when(...)` to `Mono<Tuple4<...>>`. The Reactor 3.1 documentation from the example’s era says `Mono.when` returns `Mono<Void>` to wait for publishers to complete; `Mono.zip` combines their values and has an overload returning `Tuple4`. Therefore an implementation of the idea must use `Mono.zip` (or an equivalent combiner), not copy the `when` call. The [Reactor 3.1 Mono API](https://projectreactor.io/docs/core/3.1.0.RELEASE/api/reactor/core/publisher/Mono.html) documents both operators. The schema-to-resolver and batching steps are expanded above under R0315.

GraphQL is a schema and query specification with implementations in multiple languages. The book also introduces Netflix Falcor as a separate technology that models data as a virtual JSON object graph. A client can read or update graph properties; the server maps those properties to sources such as REST services. Apollo is described as a popular GraphQL platform at the time the book was written. Those products and extensions change over time; retain the schema/resolver idea and the cost of dynamic composition rather than assumptions about a particular library. The book mentions Apollo subscriptions for pushing changes to clients; a long-lived update stream still needs clear access rules, connection state, and a way for clients to catch up.

## Choose a gateway implementation by what it actually supports

There are three common implementation paths:

| Path | A good fit when | What to verify |
| --- | --- | --- |
| Managed gateway service or existing proxy | You want routing and edge functions to be operated for you | Does it support composition, required protocols, authentication, discovery, and the needed extension points? |
| Gateway framework | You need configured routing plus custom handlers for composition or translation | How does the framework handle proxy behavior, headers, methods, bodies, timeouts, and streaming? |
| Custom web application | You need flexibility and the team is ready to own proxy behavior | Can the team verify HTTP proxy semantics and operate everything it builds? |

The label “API gateway” does not guarantee that a product supports API composition. Some proxies only forward requests according to rules. If an endpoint must call multiple backends, it needs a custom handler or a query framework. When building routing, keep the rules explicit and externalize destinations so development, testing, and production environments can use different addresses.

The book illustrates its discussion with AWS products, Kong, Traefik, Netflix Zuul, and Spring Cloud Gateway; capabilities and product status change by version. In the edition it analyzes, AWS API Gateway supported routing, request/response transformation, and authentication but not API composition; AWS Application Load Balancer provided basic routing, while the book’s listed limitations included method-based routing, composition, and authentication. Kong and Traefik supported rules based on method/header/path, but required the team to operate them; Kong supplied plugins for edge functions, while Traefik could integrate with some service registries. Zuul used filter chains for routing and edge functions, while routing in that version was primarily path-based; Spring Cloud Gateway could route by method/header/path and send a request either to a proxy or to a custom reactive handler.

Use those descriptions as examples of questions to evaluate; do not treat the book’s feature matrix as current. A routing rule should consider method as well as path when two operations share a URL; a reverse proxy must preserve HTTP behavior and headers; a composition handler needs deadlines, failure handling, and identity context. In a gateway implementation, keep route declarations separate from composition handlers, externalize service addresses, and use a framework when writing the proxy would force the team to reimplement many HTTP details.

### Example: separate proxy routes from composition handlers

The book’s Spring Cloud Gateway example shows how one application can keep two endpoint types separate without mixing routing with data orchestration. Figure 8.8 divides the application into a startup program, a capability-specific API package, route configuration, handlers for custom operations, and proxies that call services. The framework provides a WebFlux/Reactor base so handlers can compose asynchronous results.

```mermaid
flowchart LR
  C["GET /orders/O-42"] --> R{"Match route by method and path"}
  R -->|"Forwarding route /orders/**"| P["Proxy to Order Service"]
  R -->|"Specific route GET /orders/{id}"| H["OrderHandlers.getOrderDetails()"]
  H --> X["Remote service proxies"]
  X --> S["Order · Kitchen · Delivery · Accounting"]
```

| Part | Responsibility in the example |
| --- | --- |
| `OrderConfiguration` | Declares ordinary forwarding rules and routes to custom handlers |
| `orderProxyRouting` | Forwards requests under `/orders/**` to the Order Service URL |
| `orderHandlerRouting` | Matches the specific `GET /orders/{orderId}` operation and calls `OrderHandlers.getOrderDetails()` |
| `OrderHandlers` | Orchestrates service calls and builds the external response |
| Remote proxies | Wrap network calls to the services that own the data |
| `OrderDestinations` | Reads backend URLs from external configuration such as properties or environment variables |

The specific `GET /orders/{orderId}` route takes precedence over the general `/orders/**` forwarding rule; otherwise, an operation that needs composition could simply be forwarded to Order Service. Match both method and path because one path can represent different operations. Keeping backend URLs outside the code lets environments change destinations without changing the handler. A handler composes response data; order-state rules, record-level authorization, and invariants still belong to the services that own them.

Listing 8.4 starts at the end of p306, but its continuation is on p307, the R0299 boundary. This example therefore does not infer the listing’s detailed handling for each failed provider.

The gateway also has to participate in the application’s operating model: discover service locations, emit useful metrics/logs/traces, and protect resources when a service is slow. These responsibilities are shared with the platform and service owners; receiving a request at the edge alone cannot make a downstream call chain safe.

## Trace one request, then change one condition

Suppose the app sends `GET /orders/O-42` to display an order page. The contract requires the Order data; restaurant progress, delivery, and payment may each report their own state. The request has an 800 ms deadline. The gateway allows at most 250 ms for each optional provider so it has time left to complete the response. The parallel schedule below assumes the caller is already authorized to view O-42. If Order Service must confirm that the order exists or check record-level access before other reads begin, wait for that check before fanning out; this adds a sequential wait but avoids unnecessary calls for an invalid or unauthorized ID. Each service must still enforce access to the data it owns.

| Time since request | Provider | Result | Gateway action |
| --- | --- | --- | --- |
| 0 ms | Order Service | Starts reading the source order | Keep this as a required dependency |
| 0 ms | Kitchen Service | Starts reading progress | Run concurrently because it does not depend on Order’s response |
| 0 ms | Delivery Service | Starts reading delivery | Run concurrently |
| 0 ms | Accounting Service | Starts reading payment status | Run concurrently |
| 90 ms | Accounting Service | Returns a temporary error | Mark payment `unavailable`; do not turn it into `unpaid` |
| 120 ms | Order Service | Returns `CONFIRMED` | The essential order identity is available |
| 180 ms | Delivery Service | Returns location and ETA | Include the data and its observation time |
| 250 ms | Kitchen Service | Has not answered within its provider budget | Mark restaurant progress `unavailable` and stop waiting for this section |

The gateway can return the order and delivery along with the unavailable states for Kitchen and Accounting, provided the UI understands partial responses. The response does not mean that all four services read one shared snapshot. If the contract requires payment status before the user can perform a financial operation, that provider becomes required; an Accounting failure means the endpoint lacks enough information and must return an appropriate error. If the user is only viewing the page, the UI may show available sections and state which information could not be fetched.

**Transfer question:** If Delivery Service does not respond, should the app display “no courier assigned”?

**Answer:** No. Those states mean different things. “No courier assigned” is a fact confirmed by the owning service; a timeout only tells the gateway that it does not know the state. The response should mark delivery `unavailable` or fail the whole request if that data is required. If the use changes from viewing a page to an operation that needs the current delivery location, Delivery becomes a required dependency and the response decision changes too.

## Check your reasoning before choosing a pattern

1. An endpoint only forwards `GET /orders/O-42` to Order Service. Does it need API composition? Why?
2. Four independent providers can be called concurrently. Which costs still grow with the number of providers?
3. A query must filter and sort millions of records by fields owned by three services. Why might calling each API and joining in the gateway stop being a good fit?
4. Two clients need different responses but share authentication policy. Would you choose one gateway with modules or several BFFs? What condition would change the decision?

**Suggested answers:**

1. No. The gateway only needs to route the request to the service that owns the operation. Composition is needed when one response needs data from multiple providers.
2. The number of internal requests, total downstream work, and risk of failure still depend on the number of providers. Parallelism can reduce sequential waiting; it does not reduce the call volume.
3. The gateway may need to load a large amount of data to filter and sort it, and it must understand service internals. If the query is important and repeated, a dedicated read view may organize it more efficiently; the tradeoff is operating update lag and rebuilds.
4. One module in a shared gateway fits when modules can ship independently and shared rules are valuable. Separate BFFs fit when client teams need their own release pace, scale, or failure isolation; the cost is more processes and avoiding duplicated shared behavior.

## Read next

- [Service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/) for semantics, timeouts, and responsibility between services.
- [API pagination, filtering, and sorting](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for designing list queries at the API surface.
- [API caching and conditional requests](/en/notes/go/api-caching-conditional-requests-and-negotiation/) to distinguish cached data from current state.
- [Bulk endpoints and asynchronous jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) when long-running work does not fit a synchronous waiting request.
- A separate CQRS note will cover read projections, event handlers, lag, and rebuilding a view.

## Sources and scope

- *Microservices Patterns: With Examples in Java*, Chapter 7, physical PDF pp.250–282. R0250 checks the opening and §§7.1–7.1.5, Figures 7.1–7.6: the `findOrder(orderId)` query, composer/provider roles, placement choices, fan-out, overhead, and availability. Page 257 opens the cache strategy for preserving availability when a provider fails; its continuation, the partial-response option, and the transactional-consistency discussion begin on p258 and belong to R0258. The book points to CQRS for queries that are difficult to compose efficiently; read-view implementation is reserved for the separate CQRS note. R0266 further explains CQRS drawbacks and replication lag as costs in that choice. R0282 (p282) closes with the selection rule: API composition is the simplest choice when it can answer the query; CQRS can serve more complex queries but adds view operations and requires clients to account for eventual consistency. Projection implementation belongs in the CQRS note.
- *Microservices Patterns: With Examples in Java*, Chapter 8, physical PDF pp.283–321: client-specific API needs, API gateway, BFF, ownership, implementation, nonblocking I/O, partial failure, and GraphQL. R0283 checks the opening and §§8.1–8.2.1, including Figure 8.2’s single monolith request versus multiple mobile requests, differences among web-server/browser/partner clients, and Figure 8.3’s gateway as the external entry point that routes through the firewall to services.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0291, physical PDF pp.291–298: Figure 8.4, protocol translation, edge-function placement and the modular gateway in Figure 8.5; API-module routing/composition and ownership, the BFF alternatives in Figures 8.6–8.7, §8.2.2 gateway trade-offs, the Netflix case study, and the opening of §8.2.4 on gateway design/performance. R0291 treats p299 only as the next-block boundary; the I/O-performance continuation and later partial-failure material remain with R0299 and subsequent blocks.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0299, physical PDF pp.299–306: Listing 8.1 and sequential/concurrent composition; callback/Future limitations and reactive abstractions; gateway instance availability and circuit-breaker protection for slow/failing services; service discovery and observability as architecture-wide obligations; §8.3 implementation choices, the edition-era AWS/Kong/Traefik/Zuul comparison, Figure 8.8, Listings 8.2–8.4’s route/handler/proxy/config separation, method/path matching, and externalized backend URLs. P307 is boundary-only and continues Listing 8.4’s partial-provider handling; it receives no credit in R0299.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0307, physical PDF pp.307–314: Listing 8.4’s required Order/optional provider strategy and reactive parallel composition; Listings 8.5–8.6’s service proxy and gateway startup; §8.3.3’s REST-client customization trade-offs, Figures 8.9–8.10, GraphQL/Falcor distinction, schema-driven API structure, Listing 8.7’s Query/object/field/enum types, and client selection/aliases. P315 was the next-block boundary for R0307; R0315 below audits the resolver implementation. The source Listing 8.4 binds `Mono.when` to `Mono<Tuple4>`; the note flags this as inconsistent with the official Reactor 3.1 API (`when` yields `Mono<Void>`, `zip` combines values).
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, section 3.2.3, PDF pp.109–110: the API Composition example calls Order, Kitchen, and Delivery; the caller must decide which data is essential and which can be cached or omitted when a service fails.
- Sam Newman, *Building Microservices*, 1st edition, Chapter 4, “Integration,” physical PDF pp.87–93: API composition, UI fragment composition, BFFs, and a hybrid approach. This note distinguishes combining data through APIs from assembling rendered interface fragments; this material complements the BFF section above.
- *Designing Web APIs*, Chapter 6, physical PDF pp.95–109: context on scaling and data-access patterns, including Slack Flannel’s lazy loading and `rtm.connect` as a narrower alternative to `rtm.start`; pp.95–130 are also routed to specialist notes on bottlenecks, indexes, caching, bulk/async work, evolution, filters, pagination, rate limits, SDKs, gzip, and retries. This note uses only material relevant to client-specific APIs, fan-out, partial responses, and the limits of combining separate reads.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.1.3 and 13.3, PDF pp.343–347, Figures 13.3–13.4: a banking-screen trace illustrates sequential calls and the trade-off between fewer round trips and payload volume; this is a use-case optimization example, not a definition or requirement to use a BFF.
- *The Design of Web APIs, Second Edition*, Chapter 13 §13.3.4, PDF p.348, Figure 13.5: a dashboard-specific operation reduces the coordination and calculation left to the client; its latency, byte, and infrastructure numbers are book-trace values, not current benchmarks.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: when substantial client-specific optimization is needed, an Experience API may sit above a reusable Business API; the additional layer remains conditional.

Product names and feature descriptions in the book’s examples reflect the versions available when it was published. This note retains the mechanisms and evaluation criteria without presenting those descriptions as a current feature matrix.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0315, physical PDF pp.315–321 (printed pp.285–291): Listing 8.8’s resolver parent/argument/context inputs and Promise result; Figure 8.11’s recursive field execution; N+1 service fan-out; the separate roles of batching and request-scoped caching in Listing 8.9; Apollo–Express integration, request context, the security boundary, client variables/cache in Listings 8.10–8.11; and the chapter summary. P322 begins Chapter 9 and belongs to R0322. The source discusses round-trip reduction, not formal query-depth/complexity budgeting.
- Official reference: GraphQL Specification, September 2026, §§6.2.1–6.2.2 and §6.3.4. Query field execution normally permits parallelism; top-level mutation fields execute serially, which does not provide database transaction semantics. This is a targeted check of those rules, not a full specification audit: [GraphQL execution rules](https://spec.graphql.org/September2026/#sec-Normal-and-Serial-Execution).

---
title: "Bounded Contexts and Data Ownership"
category: "System Design"
tags: ["system-design", "domain-driven-design", "bounded-context", "data-ownership"]
description: "Find business boundaries from language and rules, define contracts between separate models, and make clear who may change each piece of data."
updated: 2026-11-18
translationKey: "system-design/bounded-contexts-and-domain-ownership"
draft: false
---

One person can be both the customer who receives an invoice and the person who contacts support. If we create one Customer type and use it everywhere, both teams must agree on one set of fields and one shared meaning. Billing needs to know who is legally responsible for an invoice; Support needs to know whom to contact and what requests that person has made. Someone can be an individual in Support but a company’s purchasing contact in Billing.

Domain boundaries let us preserve different models when the work calls for them, while making their interactions explicit. We will use Customer to identify a bounded context, assign data ownership, define a contract between contexts, and decide where rules execute. We will also distinguish a business boundary from a deployment boundary: a context can be a module in one application; it does not automatically have to become a microservice.

Newman opens the chapter with MusicCorp, a fictional music retailer shifting its focus from physical stores to online business. The company is a recurring setting for trying out ways to divide a domain; it lets us follow one problem across chapters rather than describing current music technology.

## One word can name two different concepts

In Support, Customer may mean the person talking with an agent. Useful information includes a display name, contact channel, language, and request history. In Billing, Customer may mean the person or organization responsible for payment. The relevant information is instead a legal name, tax identifier, billing address, and account status.

The teams use the same word while doing different work. If Support changes a display name, Billing does not necessarily need to change. If Billing adds a rule for a tax jurisdiction, Support should not have to understand or store the entire policy. The reverse also happens: two teams may use different words for the same thing. A name is a reason to ask questions; it is not proof that both teams mean the same concept.

Ask more: who uses this data, for which operation, under which rule, and who is responsible when the data is wrong? The answers define what a term means in each business context.

## A domain model gives a team language with a scope

A **domain model** describes the concepts and rules needed to solve part of a problem. The team uses a **ubiquitous language**, a shared business vocabulary, to name those concepts. That shared language is useful only when its scope is clear: Customer in Billing may mean something different from Customer in Support.

The scope in which a model has a consistent meaning is called a **bounded context**. Within that scope, names, data, and rules serve one business responsibility. The boundary tells us where the model remains meaningful. Across it, another team should not assume that the same name implies the same structure or rule.

In Newman's Music Corp example, a bounded context is also an organizational boundary with explicit responsibility: Warehouse handles packaging and shipping, while Finance may manage payroll or shipping costs. A detail such as which forklifts the warehouse uses belongs to the people operating it; Finance does not need to depend on that detail. A context can contain multiple aggregates and expose some through a contract while keeping others internal. Only when contexts are deployed as services do their relationships become inter-service dependencies.

Think of a domain as a set of areas with their own models. A bounded context is an area whose rules and vocabulary belong to one consistent understanding; information crosses its edge through a defined interface. The book compares this edge to a cell membrane: it does not prevent all exchange, but makes clear what may enter or leave, and how.

A bounded context is a modeling concept, not another name for a process or database. A package or module can protect it inside one application. If the organization needs independent deployment, a context may become one service or a group of related services. Deployment is a decision made after the boundary is understood.

## Find boundaries from work, not from tables

Start with work the organization must do: issue invoices, collect payment, answer support requests, coordinate delivery. These are **business capabilities**—abilities the organization provides to create value. How a capability is carried out may change over time; its underlying responsibility is often more stable than a particular workflow or database table.

Then identify areas of expertise in the problem domain, called **subdomains**. A commerce system, for example, may include order taking, kitchen management, delivery, and finance. Capabilities and subdomains can be similar, but they describe the problem from different angles: a capability describes what the organization does; a subdomain divides the knowledge the software must model.

At the start of the decomposition chapter, Richardson emphasizes organizing services around **business concerns**, not only technical concerns such as the user interface or database. Mary realizes that “moving to microservices” does not yet say how to divide business functionality. One sign that a model lacks useful boundaries is a **god class**: a class that accumulates responsibilities and cross-dependencies, making parts hard to separate. A class is not a god class merely because many callers use it; the problem is responsibilities and dependencies tangled together.

There is no fixed capability level that must become a service. In the FTGO example, the team groups accounting responsibilities into one service but separates order taking, kitchen management, and delivery; it keeps courier availability and delivery together because they are closely intertwined. This is an initial decomposition to evaluate, not an automatic conversion from an organization chart into a service topology.

Finally, examine operations and the reasons they change. Which states must always be correct together? Which team changes a rule? Who needs data to complete a step? At the module level, SRP encourages one clear responsibility; the Common Closure Principle encourages keeping parts that change for the same reason together. Applied to services, the aim is to reduce how many services must change and be released for one requirement. These are lenses for evaluating a boundary, not rules for splitting a system by size.

This approach avoids splitting the system by CRUD tables: a Customer table does not prove that every team using it belongs to the same domain. If one operation must check information in several contexts or requires too many round trips, reconsider the boundary and which capabilities truly need to collaborate.

Ask two questions in this order: **what work does this context do for the domain?** Then ask **what data does it need to do that work?** Starting from a list of data often leads to CRUD services, where every table has an endpoint but nobody owns a complete business capability. Contexts may exchange data; the important point is that the exchange serves a capability and the contract makes its meaning clear.

### From a business-capability hierarchy to service candidates

A capability describes **what work the organization needs to do**, and is often more stable than the way that work is performed. The book illustrates this with accepting deposits: work once done by a teller may move to an ATM or phone while the business responsibility remains. An insurer may have underwriting, claims management, billing, and compliance; an online store may have order management, inventory management, and shipping. Capabilities can be identified by examining purpose, structure, processes, inputs, outputs, and service-level agreements. A capability can itself contain sub-capabilities, such as claims information, review, and payment within claims management.

The FTGO hierarchy places Supplier Management, Consumer Management, Order Taking and Fulfillment, and Accounting at the top level. Figure 2.8 tries mapping several branches to services:

| Capability or sub-capability | Candidate service | Reason in the example |
| --- | --- | --- |
| Courier Management | Courier | Couriers and restaurants are very different kinds of supplier |
| Restaurant Information Management | Restaurant | Manages restaurant menus, locations, and opening hours |
| Consumer Management | Consumer | Holds consumer information for ordering |
| Order Management | Order | Accepts and manages orders |
| Restaurant Order Ticket Management | Kitchen | Manages order preparation at a restaurant |
| Courier Availability + Delivery Management | Delivery | The two logistics responsibilities are closely related |
| Consumer, Restaurant, and Courier Accounting | Accounting | Groups accounting work that is similar in this example |

The diagram also splits Order Taking and Fulfillment into three services for three phases of the work. Payments for restaurants/couriers and billing for consumers remain together in the initial decomposition; they may be separated later if their business differences become clear.

Do not read this figure as a standard architecture to copy. It is an initial hypothesis. Follow collaboration after assigning operations: if services call each other excessively, consider merging them; if one service accumulates responsibilities and becomes difficult to change, consider splitting it. A capability hierarchy helps reveal the relatively stable structure of work; subdomains help reveal different models and vocabulary; both need to be checked against real change flows and communication costs.

## Move from requirements to operations, boundaries, and APIs

In *Microservices Patterns*, one starting point is to turn requirements into **system operations**—the work the system must support—before choosing REST, RPC, or messaging. From user stories and concrete scenarios, sketch a high-level domain model as shared vocabulary: nouns suggest concepts; verbs suggest operations. This is only an initial discovery step. The model is not yet a schema or the final internal model of each service.

| Step | Question | Order example |
| --- | --- | --- |
| 1. Identify operations | What does a user or another system need to do? | `createOrder` changes data; `findAvailableRestaurants` reads data |
| 2. Describe behavior | What inputs are needed, what must be true beforehand, and what result must hold afterward? | Before creating an order, the restaurant must serve the address; afterward, the order has an ID and defined status |
| 3. Try boundaries | Which capability or subdomain owns the related rules and state? | Order handles order placement; Restaurant confirms menu and delivery area |
| 4. Assign operations and collaboration | Which service handles the operation? What contract does it need from another service? | Order calls the capabilities it needs from Restaurant, Kitchen, or Accounting |

A command changes data; a query reads it. When modeling a command, state its preconditions, postconditions, and who is responsible for enforcing them. Table 2.1 illustrates this with `createOrder` and `acceptOrder` below. These conditions help identify the invariant owner and the scope of a local transaction; they do not guarantee that another service will respond or that external data is still valid when the command runs.

The three steps—“identify system operations → choose service boundaries → define APIs and collaboration”—form an iterative loop, not a mechanical recipe. When assigning an operation to a service, trace the data and business conditions it needs; if another service is required, add a collaboration contract and reassess the cost. Too many round trips increase latency; synchronous calls make completion depend on another service; updates in several places make consistency harder; and a god class used everywhere can pull parts that should be separate into one boundary. If those costs are unacceptable, reconsider the decomposition, exchanged data, or collaboration style before choosing a specific protocol.

### Specify operations through their preconditions and outcomes

The book's specification table makes two state-changing commands concrete. `createOrder` takes a consumer, payment method, delivery address and time, restaurant, and line items. Its preconditions are that the consumer may place an order, each line item belongs to the restaurant's menu, and the address/time are serviceable. On success, the command returns `orderId`, the card is authorized for the order total, and a new order is created in `PENDING_ACCEPTANCE`. `acceptOrder(restaurantId, orderId, readyByTime)` is valid only when the order is awaiting restaurant acceptance and a courier is available; the command has no return value; its postconditions are that the order becomes `ACCEPTED`, its ready time is recorded, and a courier is assigned.

This specification connects the scenario to the place that must protect each invariant. It does not imply that every precondition must be checked in one database transaction: restaurant, payment, and courier information may belong to different owners. Service boundaries determine who coordinates, which data crosses a contract, and how to handle a condition that is no longer true when the command runs.

Queries also come from the user's next step: the user enters a delivery address and time, the system finds suitable restaurants, the user selects one, views its menu, and then chooses items. `findAvailableRestaurants(deliveryAddress, deliveryTime)` must find nearby restaurants and exclude those that cannot accept the order in time to prepare, package, and deliver it; `findRestaurantMenu(restaurantId)` returns restaurant information and its menu items. Finding a delivery-capable restaurant needs geospatial search and time filtering, so it may be performance-critical when a consumer runs it for each order. If a flow forces the client through many sequential API calls, consider a batch API or reconsider the boundary; do not add network round trips merely to keep every capability as a separate service.

## Subdomains, bounded contexts, and services answer different questions

A subdomain belongs to how we analyze the problem space. A bounded context is the scope in which a model and language have consistent meaning. A service is an implementation component with a concrete interface and operating model. They can align, but they do not have to map one-to-one.

In DDD, the **domain** is the application’s whole problem space; each **subdomain** is an area of business knowledge within it. A domain model records knowledge used to solve the problem, while the **ubiquitous language** is the shared vocabulary the team uses in design and code. An enterprise system does not need to force every team into one `Order` or `Customer` model: a single model can be difficult for many parts of an organization to agree on, while also being too broad or wrong for one part’s needs. Each subdomain can keep its own model and vocabulary. For FTGO, the book names subdomains such as order taking, order management, kitchen management, delivery, and financials. They resemble business capabilities but are not the same classification: a capability says what the organization does; a subdomain says which part of the problem needs its own business knowledge.

An application can keep Billing and Support as separate modules in a modular monolith. Their code boundaries, internal APIs, and write ownership can remain clear even when both modules run in one process. Conversely, splitting a service into smaller services does not create good business boundaries if they still change one shared model and depend on each other.

For a new domain, a cautious starting point is to model contexts as modules in one codebase, keep a small public interface, and hide the rest. As the team learns the work, a module can become a candidate for an independent service. A team that already understands the domain and has a real operating need may choose services earlier; the point is not “always use a monolith,” but to avoid paying network and coordination costs before the boundary can create value.

Do not turn every noun in a diagram into a service. Choose a scope broad enough to keep rules and changes that commonly move together, yet clear enough that one model does not have to serve teams with conflicting needs.

Chapter 5 of *Microservices Patterns* connects scoped models to code organization: each service keeps its domain model, while entities, value objects, factories, repositories, and services are roles inside that model. This is a separate design decision from finding a bounded context: it does not require one context to map to exactly one service, or turn the domain model into a schema shared by the whole application.

## A larger context can contain smaller boundaries

Imagine a Warehouse context with three areas: order fulfillment, goods receiving, and inventory. They may have their own language, rules, and internal models. But if one team owns all three, they rarely need to communicate through network APIs, and external consumers only need the Warehouse capability, they can remain inside one larger boundary.

If one area develops different consumers, a different rate of change, or a different owning team, we can raise it to a top-level boundary. Nested boundaries describe internal structure without requiring every small area to become a service. Team boundaries are one input, not the only reason: also examine coordination, test isolation, and the contracts the teams actually need.

There is no single diagram that is always right. Figures 3-2 and 3-3 set two options side by side: order fulfillment, inventory, and goods receiving can stay under Warehouse or be raised to top-level contexts. If different teams own them, the second option may reflect real responsibility; if one team owns the warehouse, nesting may be simpler. It can also let another consumer test through one broad Warehouse API instead of stubbing every internal service; for an end-to-end test, the internal parts can run together while external collaborators are isolated.

## Each context keeps the model that fits its work

We can give the two meanings of Customer explicit names:

| Context | Internal model | Question it must answer | Authoritative owner |
| --- | --- | --- | --- |
| Billing | BillingCustomer, Invoice, BillingAccount | Which invoice may be issued for this legal customer? | Billing |
| Support | SupportProfile, SupportCase | Whom should we contact, and what help do they need? | Support |

Billing does not need conversation history to validate an invoice. Support does not need a tax identifier or raw payment details to record a call. Each context can use a different storage structure when that fits how it reads and updates data. The business model, database model, and API representation can also differ; see [API data models](../../go/api-data-models-json-and-schemas/) and [database data models](../../database/data-models-relational-document-key-value-and-graph/).

We can trace the representations from the business domain to the application, from the application to an API contract, and then to a database model and bytes on storage. Each layer answers a different question. When the database changes how it organizes rows for faster reads, that does not by itself change what Customer means in Billing or Support. DDIA Chapter 3 explains relational, document, and graph models and their query languages in more depth; those choices are covered in the database notes.

This does not mean copying every field or forbidding every shared library. The problem appears when one schema or type becomes an implicit contract that forces every team to change together, even though they do not own the same rules or business responsibility.

The example in *Building Microservices* clarifies what can be shared and what should remain hidden. Figure 3-1 shows Finance needing stock quantities for a stock report and company valuation, without needing to understand the warehouse’s full operation. A minimal `StockItem` model can be shared; pickers, trolleys, shelf locations, and the general ledger remain inside their own contexts. Only the model needed for collaboration crosses the boundary.

The same word can also carry different meanings. A customer `Return` may involve a return label, a shipped package, and a refund; in the warehouse, a return may mean an incoming package and a request to restock an item. Both contexts can use the same term while needing different states, data, and internal workflows.

## A context map records what the two sides exchange

A **context map** records how contexts relate: who owns the data, what the other side needs, how terms are translated, and which contract enables the exchange. It is more than a service diagram. If we draw two boxes and connect them without recording meaning and ownership, readers still do not know which side may change the underlying fact.

For example, Support needs to answer a question about an invoice but must not change it. Billing publishes a minimal read contract; Support translates the result into a representation suitable for a SupportCase.

| Contract concern | Decision in this example |
| --- | --- |
| Owner of the fact | Billing owns the invoice and its issued status |
| Consumer | Support needs part of the information to handle a request |
| Exchanged data | Invoice ID, status, amount, currency, and when the status was recorded |
| Meaning in Support | The status helps explain the request; it does not grant permission to update the invoice |
| Freshness | A local projection records when it was updated; if the answer must be current, ask Billing |

```mermaid
flowchart LR
  subgraph B[Billing context]
    BC[BillingCustomer]
    I[Invoice]
    BC --> I
  end
  subgraph C[Support context]
    SP[SupportProfile]
    SC[SupportCase]
    SP --> SC
  end
  I -->|InvoiceSummary contract| SC
```

The contract can be a synchronous API, a message or event, or an in-process adapter. The choice depends on data freshness, availability, latency, and coordination cost. Whatever the transport, the contract must preserve meaning and ownership. Transport is only one part of [communication between components](../../network/api-communication/).

Communication should use the business concepts the two sides actually need and reflect them in the interface. Finance does not need an operation such as `read_warehouse_table`; it needs a meaningful result such as “stock level for an item” to produce a report. A business-facing interface lets the provider change its storage without teaching consumers its internal structure, and makes the collaborating capability visible.

## Translate models at the boundary instead of forcing one schema

When Support receives a BillingInvoiceStatus, it can turn that status into information useful to a support agent. Support does not need to copy Billing’s entire Invoice object into its own model. Translation at the boundary lets one context consume the other’s contract without pulling every external detail into its internal model.

Before publishing a field, ask what the consumer will do with it. If Support only needs to know whether an invoice is open or paid, sending a tax identifier, payment details, or the complete accounting history adds data and a new protection obligation. A small contract reduces coupling and limits what the receiving context can understand and depend on.

The map should also record what happens when a contract changes: who is notified, which consumers are affected, whether there is a compatibility period, and when an old field may be removed. This matters even when two modules do not communicate over a network; a shared interface can still spread changes.

## A business rule needs one accountable owner

Suppose Billing may issue an invoice only when an account has the required legal information and is permitted to trade. That rule decides whether Billing creates an invoice. Support can display a status, but it should not keep a competing copy of the rule and override Billing’s decision.

Each important operation should have inputs, preconditions, and postconditions. For IssueInvoice, inputs might include a Billing customer ID, line items, quantities, and currency. Preconditions include an eligible account, billable items, and an amount that satisfies policy. The postcondition is an invoice created in a defined state, or no invoice if the conditions are not met.

Preconditions and postconditions help identify the owner and transaction scope. If account status and invoice creation must be checked and updated atomically, Billing must control that operation with a transaction and suitable concurrency mechanism. A bounded context does not create a transaction or guarantee correctness by itself; it tells us who is responsible for building and preserving that guarantee. See [transactions and ACID](../../database/acid/).

## How one global Customer model grows into a god object

Figure 2.10 in *Microservices Patterns* makes the problem concrete: `Order` holds the total, delivery time, status, pickup time, and transaction ID; it also has groups of operations for taking an order, restaurant acceptance/rejection, courier assignment, and pickup/delivery updates. It references Address, Courier, Consumer, Restaurant, PaymentInfo, and OrderLineItem. These concerns all relate to one order, but they serve different work and change for different reasons. Putting them in one class forces each group to understand and coordinate with state owned by the others.

Decomposing by context reveals that teams need different views. In the food-delivery example in *Microservices Patterns*, Delivery needs pickup and drop-off times and locations plus the courier; Kitchen uses a Ticket with preparation times and items to prepare; Order keeps acceptance state, totals, and the information relevant to taking an order. They refer to the same real-world order, but they do not need the same internal class.

| FTGO context | Its model and relevant data | Main responsibility |
| --- | --- | --- |
| Delivery Service | `Delivery`: status, scheduled pickup/delivery times, pickup/drop-off addresses, and courier | Schedule, track, and confirm delivery; it does not need all payment or restaurant details |
| Kitchen Service | `Ticket`: status, requested delivery time, preparation deadline, and `TicketLineItem` values with quantity/item | Tell the restaurant what to prepare; it does not manage the consumer, payment, or delivery |
| Order Service | `Order`: acceptance state, total, delivery time, and needed references to address, payment, consumer, restaurant, and line items | Protect the rules for accepting and processing an order |

Figures 2.11–2.13 emphasize that these are separate business models for Delivery, Kitchen, and Order, not three tables whose every field must be synchronized. We still need contracts to exchange meaningful information and a process that keeps related state consistent.

Both shortcuts carry costs. A shared Order database lets every service read one schema but makes teams coordinate when that schema changes. An Order Service that only offers CRUD for other services' data can become a **data service** with an impoverished domain model that does not truly own business rules. Context-specific models keep responsibilities clearer but require deliberate contracts and synchronization.

Inside one service, we still need to decide which data must remain consistent together. An aggregate gives us a boundary narrower than the service: changes go through its root, and an invariant that needs one transaction belongs within that aggregate's scope. Other aggregates refer to it by identity instead of pulling in an object graph. This is not a reason to put everything in a service into one aggregate; an oversized aggregate makes unrelated operations contend on the same root. The note on [plain data models and service-owned rules](/en/notes/go/plain-models-and-service-rules/) explains root rules, transaction scope, and the order example in more detail.

*Monolith to Microservices* gives a short example of the same principle: Payment can request that Invoice transition to `Paid`, or emit an event for the Invoice aggregate to make the transition itself. The aggregate owns its lifecycle; an outside call cannot force it to accept an invalid state. One Customer may be associated with many Orders while remaining a separate aggregate. Keep the concepts separate when each has its own lifecycle and rules, rather than grouping them only because they are related.

## Separate models do not synchronize state by themselves

In FTGO, after the Order Service authorizes payment, the workflow must cause a Ticket to appear in the Kitchen Service. If the restaurant rejects the order through Kitchen, Order must cancel it and Billing must credit the customer. State belongs to several owners, so a local database transaction cannot update all of it. The book leaves coordination of these local transactions to its later Saga chapter. When showing order status to a customer, the application must also translate Order's internal model into a client-facing representation; the book notes that an API Gateway often performs this translation.

If Support stores a projection of invoice status, it may be older than Billing. That is a real trade-off, not an invisible implementation detail. When an agent only needs the latest known status, a projection can reduce direct dependency. When the agent must answer whether an invoice is paid right now, Support must ask the owner of the fact or report that it cannot confirm.

Synchronization has timing and failure cases: a request timeout does not prove that an invoice does not exist; a delayed event must not overwrite newer state; a consumer must distinguish “not updated yet” from “there is no invoice.” Retry, idempotency, event ordering, and saga mechanics have their own notes. For this lesson, keep the ownership rule: separate ownership does not remove synchronization; it makes clear who emits the fact, who receives a copy, and what limits that copy has.

The traditional solution is a two-phase commit distributed transaction (2PC), but the book notes that it is not a good choice for many modern applications. A Saga replaces it with a sequence of local transactions coordinated through messaging; the trade-off is eventual consistency and more complex workflows than one ACID transaction. If the business cannot tolerate a period when related state disagrees, revisit the boundary and keep the data and invariant within one service/consistency boundary instead of assuming a Saga provides global atomicity.

## Event storming can help reveal language and boundaries

Event storming is a working session where people who understand the business and people building the system walk through events that have happened: an invoice was issued, a support request was opened, an order was accepted by a restaurant. From that sequence, the group asks who can trigger each event, what data must exist first, and which rule determines the next state.

*Microservices Patterns* describes an event-storming workshop in three passes. First, people who understand the business brainstorm domain events that have happened and arrange them on a rough timeline. Next, the group identifies each event’s trigger: a user action, an external system, another event, or the passage of time. Finally, the group asks which aggregate consumes each command and emits the corresponding event. The questions move from “what happened?” to “what caused it?” and then “which part owns the rule?”.

Figure 5.10 illustrates the workshop with sticky notes: orange for events, blue for commands, yellow for aggregates, and pink for policies. These are the colors used in the book’s example, not a required standard. What matters is seeing the relationship between an event, its trigger, and the responsible aggregate; the book reports that a workshop lasting a couple of hours can reveal many concepts and provide a first step toward a domain model. The team still needs to validate boundaries and ownership against real workflows afterward.

Newman also emphasizes inviting non-developer colleagues into domain discovery. Event storming is not only for engineers to sketch events or services; business practitioners help check whether the vocabulary, event sequence, and responsibilities reflect the real work.

The discussion can also reveal a term with several meanings, a workflow requiring multiple teams, or a step for which nobody owns the decision. The group can then cluster responsibilities, identify model owners, and draw a context map. Event storming helps discover boundaries; it does not prove that every cluster of events needs its own service.

## Boundaries that are too small create coupling too

If two services must call each other several times for every operation, a boundary that looked independent may add latency and reduce completion when the other side fails. If one business operation must write several databases at once, a local transaction cannot make every change atomic. If a query needs an immediately consistent view across several contexts, a distributed model may not satisfy that assumption.

These are reasons to revisit a boundary or accept an explicit coordination design; they are not an automatic reason to return to one global model. Measure real change patterns, calls, rules that must hold together, and which teams must release together. Two contexts can remain in one application to avoid network costs while keeping separate code, interfaces, and write ownership.

## A technical seam can cut across business work

A split by technical tier can separate presentation from data access without separating a complete capability. Figure 3-4 in *Building Microservices* describes a user-facing web application divided into a stateless frontend and a data-access service in front of the database. After the team expanded development to Brazil, a split along geography and organization seemed convenient; however, both parts still had to change whenever product behavior changed. Chatty RPC between them caused performance problems and forced the team to add batching. The author calls this many-layer arrangement an “onion architecture.”

Splitting at a technical seam can make sense when the goal is performance, team structure, or geography, but it should follow the decision about capabilities and business changes that belong together. Ask how many boundaries a product change must cross, whether the interface describes business work or exposes a repository/database, and whether the number of calls turns one operation into a dependency chain. If two services must keep changing and deploying together, we have added processes without creating a useful boundary. See [module and service boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/).

## Business rules belong in the service or use case; structs hold data

In DDD, a domain model can contain both data and business behavior. When applying the idea to this repository’s Go code, preserve the agreed convention: model/entity/DTO structs are plain data; validation, invariants, state transitions, and calculations belong in a service or use case; a handler receives the request and passes it to the use case, while calls to other services belong in the appropriate coordinating layer.

For example, BillingCustomer can hold an ID, legal name, tax country, and account status. BillingService.IssueInvoice is responsible for loading the customer, checking the conditions, creating an invoice record, and calling a repository inside a transaction. SupportProfile holds a display name, contact channels, and support preferences; SupportService.OpenCase applies the case-opening policy. A struct’s name does not determine ownership; the module or service and its contract make clear who may change the data.

This is how the books’ boundary ideas are adapted to this repository’s Go conventions. It is not a claim that every DDD project must use the same implementation. The note on [modular monoliths and business boundaries](../modular-monolith-and-business-boundaries/) explains how to protect modules that run in one process.

## Trace one change: add an invoice rule by tax country

Suppose Billing must store a tax country and may issue an invoice only when that country is valid. Support needs to display invoice status to an agent but does not calculate tax.

1. Billing changes BillingCustomer or Billing-owned configuration, updates the IssueInvoice rule, and uses a transaction to protect the check and invoice creation.
2. Billing changes its contract only if a consumer needs the new result. The contract should return a meaningful status such as “tax information missing,” rather than making Support infer it from an internal field.
3. Support changes its translation or agent-facing explanation only if the updated contract affects support work. It does not need to change Billing’s tax storage schema.
4. The team checks contract consumers before removing or changing a field. If Support does not need the new data, it does not need to change.

A good boundary does not guarantee that one requirement affects only one team. It helps us distinguish changes required by the business from changes that spread only because teams share an overly broad model.

## Move from requirements to service APIs in three passes

Richardson describes a three-step process for defining a microservice architecture. Use it as a repeatable line of reasoning, not a mechanical checklist:

| Pass | Start from | Decision to make |
| --- | --- | --- |
| 1. Identify system operations | Requirements, user stories, and user scenarios | Express each request as a business operation such as `createOrder` or `findOrderById`; do not choose a REST URL or message yet. A command changes data; a query reads it. |
| 2. Find candidate services | The operations and the business work | Group responsibilities around business capabilities or DDD subdomains instead of technical layers such as controllers, services, and databases. |
| 3. Assign operations and define APIs | The operations and candidate services | Choose which service performs each operation. If it needs another service, define the collaboration operation and API; then choose how they communicate, such as REST, RPC, or messaging. |

At the first pass, a *system operation* is an abstract request the application must handle, not an endpoint or a method from a particular framework. Keeping it at the business level lets us ask “who owns creating an order?” before debating “POST or message?” In the third pass, the API describes the contract between a service and its clients. The [service boundary](/en/notes/system-design/service-boundaries-and-independent-deployment/) note explains commands, queries, and events in that API.

### Use scenario nouns to sketch the model, then find the verbs

A user story says what a person wants to accomplish; a concrete scenario gives conditions and observable results. Nouns in the story suggest an initial business vocabulary. Verbs help us identify candidate operations. Those nouns point to concepts worth modeling; they do not require every word to become a database table or a shared class used by every service.

| Scenario | Nouns that suggest vocabulary | Verb becomes an operation | Business change to describe |
| --- | --- | --- | --- |
| A consumer places an order with a restaurant that can serve the requested address and time; the total meets its minimum | Consumer, Restaurant, Order, CreditCard, Address | `createOrder` | Authorize the card; create the order in `PENDING_ACCEPTANCE`; associate it with the consumer and restaurant |
| A restaurant accepts a pending order while a courier is available | Order, Restaurant, Courier, DeliveryInfo | `acceptOrder` | Change the order to `ACCEPTED`; record the ready time; assign the courier to the order |

Figure 2.7 expands the initial vocabulary into concepts with different responsibilities:

| Concept | What it represents in FTGO |
| --- | --- |
| `Consumer` | A person who places an order |
| `Order` | The placed order and its processing state |
| `OrderLineItem` | One menu item within an order |
| `PaymentInfo` | Information used to pay for the order |
| `DeliveryInfo` | The time and place for delivery |
| `Restaurant` | The restaurant preparing orders and providing a menu |
| `MenuItem` | A menu entry, including its name and price |
| `Courier` | A delivery person and their availability |
| `Address` | The address of a consumer or restaurant |
| `Location` | A courier’s current position, represented by latitude and longitude |

The first model only needs enough vocabulary to describe each operation’s outcome. Another story may reveal that we need a MenuItem or a delivery relationship; that is why this model is refined as we learn, rather than treated as a complete schema on the first pass. The class sketch describes vocabulary and relationships; it is not a service diagram, a database schema, or the full input, precondition/postcondition contract, and network protocol. The source’s detailed operation specification continues in the next reading block.

Figure 2.5 shows that we may return to service selection when assigning operations reveals an awkward collaboration. Test the boundary against four obstacles from the book: too many round trips can make latency impractical; synchronous call chains reduce the chance of completing work when a service is unavailable; cross-service consistency may require a Saga; and god classes or tangled dependencies may show that responsibilities were not separated well. These are conditions for revisiting a design, not a ban on synchronous calls or a requirement that every system split into services.

## Assign operations to services, then define collaboration APIs

Table 2.2 first assigns each business operation to the service with the information and responsibility to handle it. When the contracts are made explicit, Table 2.3 distinguishes operations started by a client from internal operations used by collaborating services:

| Service | Main FTGO operations | Collaboration or role |
| --- | --- | --- |
| Consumer | `createConsumer`, `verifyConsumerDetails` | `verifyConsumerDetails` lets Order check consumer details needed to place an order |
| Order | `createOrder` | Coordinates consumer verification, Restaurant checks for line items/address/time, Ticket creation in Kitchen, and card authorization in Accounting |
| Restaurant | `findAvailableRestaurants`, `verifyOrderDetails` | Finds restaurants that can serve; validates items, address, time, and price for an order |
| Kitchen | `createTicket`, `acceptOrder`, `noteOrderReadyForPickup` | Calls `Delivery.scheduleDelivery` when an order is accepted |
| Delivery | `scheduleDelivery`, `noteUpdatedLocation`, `noteDeliveryPickedUp`, `noteDeliveryDelivered` | Owns delivery scheduling, tracking, and completion operations |
| Accounting | `authorizeCard` | Owns payment authorization |

This is a responsibility map for the example, not a required endpoint list. `createOrder` is the system operation a user wants to complete; `verifyConsumerDetails`, `createTicket`, and `authorizeCard` are collaboration operations called through their owners' APIs. Define each collaboration clearly enough to check preconditions, establish postconditions, and send only the required data. Assigning an operation to the service that owns the relevant information is often better than assigning it by noun alone: in the book, courier-location updates belong to Delivery because Delivery needs that information to complete deliveries.

Services can publish events for collaboration. The book points to messaging for Sagas and CQRS views; events can also notify external clients, for example through WebSockets. A query that combines data on demand can live at the API Gateway through API Composition, instead of pretending that one service owns all of the data. Whether communication is synchronous or asynchronous, how much delay or failure the workflow can tolerate, and what an event means belong in the dedicated communication, Saga, and CQRS notes.

## Draw a context map in a design session

1. Choose a user-visible workflow, such as issuing an invoice and handling a support request.
2. List the operations, participants, and conditions for success. Make inputs, before-and-after results, and states that must hold together explicit.
3. Ask what each important term means in each area of work; record cases where the same word has different meanings or different words have the same meaning.
4. Group rules and states that tend to change together into candidate contexts. Mark who owns the fact and who uses a translation or projection.
5. Draw contracts between contexts: who calls whom, what data crosses the boundary, who updates it, how fresh it is, and which failures the consumer must recognize.
6. Try a new change and a failure: add a legal field in Billing; make Billing unavailable while Support looks up an invoice. If either case forces another team to read an internal table or guess the result, the map is not clear enough.
7. Choose modules or services after understanding communication, deployment, and transaction costs. We can start with separate modules and change deployment later.

## Check yourself: how does one Customer model spread a change?

Suppose every module imports the same Customer package and uses the same table. Billing adds a required TaxCountry field. If Support must update its DTO, validator, test fixture, and migration despite not handling invoices, the change has spread through a shared contract. If Support drops the field or fills in a fake value to pass validation, the two areas are beginning to interpret the same model differently.

Identify that Billing owns the tax rule and TaxCountry; Support needs only an identifier and contact details. Replace the shared contract with minimal information for Support, including status and update time if it is a projection. Billing remains responsible for confirming eligibility; Support must not infer legal identity from a display name.

If Support needs data that is accurate at the moment of the answer, it must ask Billing and handle the possibility that no answer arrives. If a recently updated status is enough, it can use a projection and make its freshness limit clear. This decision exposes the actual coupling and consistency requirement instead of hiding them inside one shared class.

## Related notes

- [Modular monoliths and business boundaries](../modular-monolith-and-business-boundaries/): protect module boundaries before deciding to split processes.
- [API data models](../../go/api-data-models-json-and-schemas/): keep exchanged representations separate from storage and internal structures.
- [Transactions and ACID](../../database/acid/): guarantees when a rule must read and update data in one transaction.

## Sources and scope

- Sam Newman, *Building Microservices*, Chapter 3, PDF pp.49–58: loose coupling and high cohesion; bounded contexts; shared and hidden models; modules and services; avoiding premature decomposition; business capabilities; nested contexts; communication in business concepts; and limits of technical boundaries.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 1, PDF pp.42–49: the `Pick Instruction` payload, API and event alternatives for Order–Warehouse, aggregates as lifecycle/invariant boundaries, bounded contexts, and the gradual move from a service around a whole context to splitting by aggregates. The book keeps its DDD discussion introductory; this note uses it to connect with the deeper analysis above, not as a complete treatment of DDD.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.63–94: the iterative path from system operations to service boundaries and APIs; operations and pre/postconditions; business capabilities and subdomains; SRP/CCP and change scope; obstacles from latency, synchronous calls, consistency, and god classes; multiple models for one order; service API assignment and collaboration.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, PDF pp.176–212: aggregates and invariants, business-logic organization, and event storming to identify events, triggers, and aggregates. R0192 audits its three passes and Figure 5.10; transaction, event semantics, and publication remain in their specialist notes.
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd edition, Chapter 3, PDF pp.89–138: layers of modeling and the relation between domain, application models, databases, and storage. Relational/document/graph models, query languages, analytical schemas, and CQRS are routed to the corresponding Database, API, and event-sourcing notes.

The Billing–Support example is a teaching scenario showing how one person can have different models for different work. The Order–Delivery–Kitchen example is inspired by FTGO in *Microservices Patterns*. The DDD terms are scoped to the material read; this note does not treat a bounded context as a mandatory service, require a separate physical database per context, or claim that a context map supplies transactions, security, or synchronization by itself.

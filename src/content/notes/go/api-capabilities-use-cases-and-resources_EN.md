---
title: "From User Needs to API Capabilities"
category: "Go"
tags: ["golang", "api-design", "use-cases", "resources", "backend"]
description: "Move from a user's problem through use cases, inputs, outcomes, and failure paths to capabilities, operations, and resource boundaries that can remain stable."
updated: 2026-11-27
translationKey: "go/api-capabilities-use-cases-and-resources"
---

A store wants customers to place orders and track them. If the team starts by asking “which endpoints do we need?”, it can easily turn database table names, application screens, or service boundaries into the API. Customers do not care how many tables the store uses. They want to order something that is available, know whether the store received the order, and cancel it when cancellation is still possible.

API design starts with the gap between what people need to do and what the system currently lets them do. Identify who will use the API, trace each use case from beginning to end, find its inputs and outcomes, and only then group its steps into meaningful operations. From there, choose business concepts as resources and decide how much of the domain the API should cover.

In this note, an API is an interface that another program calls over a network. A mobile app, website, partner, and internal service can all be consumers; the person placing an order is the end user. These roles are related, but they are not the same.

A **capability** is something the API lets a consumer do to reach a goal. A **use case** describes that goal in a situation; an **operation** is a specific action the consumer calls; a **resource** is a business concept those actions work with. One capability may require several operations, while one operation may support several related use cases.

An API can also become a building block in another product: a consumer combines capabilities from several providers without copying their code or knowing how each system is implemented. The contract therefore needs to express capabilities in terms integrators can understand and compose. That is another reason to start from the consumer’s work instead of turning internal structure directly into an API.

### Which applications does a web API connect?

A provider uses an API to expose operations that another application can call remotely over a network. The consumer sends a request describing what it needs done and the required data; the provider processes it and returns a response with the outcome. One API can serve several applications, and an application can both expose an API and call APIs from other systems. A consumer does not always have an end user: a monitoring service can call an API on a schedule to check that a system is working.

An API is the visible boundary; behind it, a provider may use services, databases, and an entirely different organization. Integrators need to understand the contract, not how the kitchen works. REST, SOAP, GraphQL, and gRPC can all use HTTP, but they use it in different ways. This book chooses REST for a detailed example. Design principles about needs, usability, security, and change can carry over to other API styles, while each style's representation must follow its own semantics.

### From shared libraries to web APIs

The Preface sketches a short history to explain why interoperability became an API goal:

- **Libraries within a program:** a program could call standard functions without knowing their implementation. APIs supported reuse before the interface crossed a network.
- **Remote procedure calls:** as computers became networked, an RPC let one program call functionality on another machine. Middleware registered and orchestrated remote services. The call could look like a local function call, but the network still added latency and failure modes; a similar interface did not make the cost or behavior local.
- **Attempts to standardize:** CORBA and DCOM sought to let different systems call services over a network. The book describes integrations of that era as difficult to manage because of language differences, client-side stubs, and deployment configuration. A standard alone did not make two systems interoperable.
- **More open web APIs:** SOAP with XML, followed by REST commonly using JSON, made service access over the web more standardized and less tied to a particular client language. The book cites the Amazon Affiliate API (2002), Flickr (2004), Google Maps API (2005), and Yahoo! Pipes (2007) as historical examples of services being combined into other products.

This is the Preface’s historical sketch in a 2018 edition, not a complete protocol history or a current protocol-selection guide. A remote call still crosses a network, and interoperability still depends on a contract and semantics both sides understand.

### Who can call an API, and where is it exposed?

“Private,” “partner,” and “public” describe who an API is open to: a private API is generally for the provider's organization; a partner API is for selected partners; a public API is for anyone who meets its terms of use. Public does not mean unauthenticated or that every operation is unrestricted. Even an API a team creates for itself has other consumers: new teammates, people who did not design it, or the same team a few months later.

“Internal” and “external” are sometimes used for the people who call an API and sometimes for whether it is exposed on a local network or the internet. Do not infer one from the other. When agreeing on a design, record separately who may call, what they may do, and where the API is exposed. This distinction helps the team define access and security boundaries instead of assuming that an “internal” API needs little scrutiny.

### Poor design spreads to both sides of the contract

Imagine a microwave with only a “MAG.” button: to heat food, users must know what a magnetron is and time how long to hold and release the button. That interface reflects the internal mechanism instead of the task people want to complete. APIs have the same problem when field names are cryptic, data is inconsistent, or an operation makes consumers call several internal steps to perform one familiar task.

The effect goes beyond difficult client code. Missing operations or vague errors waste developer time and force consumers to assemble extra logic; each client may do so differently, making the architecture brittle and contract changes risky. Unclear access boundaries can expose sensitive data. For example, if B can read A’s direct messages simply because B is signed in, the system has not defined or enforced who may see which record; [Authentication, authorization, and tenant boundaries](/en/notes/go/api-authentication-authorization-and-tenants/) explains how operation permission differs from object access. An operation that returns a huge dataset instead of paginating can be slow, exhaust memory, increase data-transfer costs, and harm end users. Over time, bugs, delayed features, technical debt, and partners leaving can affect the organization too. API design therefore shapes experience, safety, and operating cost, not just endpoint names.

End users usually experience an API through an application. A timeline response that returns too much data can exhaust the app’s memory; “Invalid request” gives no repair guidance; and a messaging flow with too many calls makes the interface cumbersome. Renaming `sts` to `status` can break older clients. Changing a meaning or unit while keeping the response valid can be worse: a $10 amount may be interpreted as $1,000. Partners may also abandon an integration when an API is slow, unpredictable, or unreliable. Contract quality reaches people through the applications and integrations that depend on it.

### API design needs several perspectives and starts before coding

Design every new API—private, partner, or public—and deliberately assess each change to an existing API. Do this after deciding what problem the API should solve, but before embedding its contract in code. Private APIs often become the foundation for partner and public APIs; when the internal contract is messy, an outer API layer can hide the problem without removing it. A partner-facing surface can be built on sound internal capabilities. The book describes Amazon’s strategy of designing service interfaces for external use from the beginning, while treating it as an ambitious choice with architectural and organizational consequences, not a universal formula.

For an existing API, assess the scope of a change before starting. A team does not need to rebuild every API in one effort; when the cost exceeds the value, address weaknesses as useful changes arise and stop design debt from growing. A small rename can break older clients, while a meaning change that leaves the response apparently valid can create a harder-to-detect failure. Check consumers, compatibility, and the migration path before release.

Three roles should be represented: an API designer, a subject matter expert (SME), and an IT system expert. These are three perspectives, not necessarily three people. The designer turns unclear needs into a usable HTTP contract; the SME clarifies domain language and business processes; the system expert explains the real constraints of the system that will provide the API. A designer need not know every domain in advance—they can interview SMEs and system experts. For example, identifying a ten-second video may take more than a minute while a consumer needs an answer within about 100 ms. One synchronous request cannot promise both; the contract could start a job, let the client check its status, and then provide the result. [Bulk operations and async jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) and [Workflows and progress](/en/notes/go/api-hypermedia-workflows-and-progress/) explain job design and progress tracking.

People who define the need, consumers, security experts, and peers also influence the design. Use their feedback to check whether the contract meets expectations and protects the right data; consider requests instead of automatically accepting them all. Clarify domain language too: if stakeholders use “sharing a status” and “sending a message” interchangeably, ask what a status is, whether it is a private message, and who may see it. The process is iterative: new information may send the team back to clarify the need, adjust the design, and only then continue building and testing.

### The overview: the API lifecycle and design layers

The book presents the lifecycle in this order: **Define → Design → Develop → Test → Deploy → Provide/Consume**. Design begins after a need has been identified and before the API is implemented. The diagram is a guide, not a one-way assembly line: development, testing, and early use can reveal questions that send the team back to design or to clarify the need. The book focuses on Design; business/technology strategy, source code, architecture, testing, deployment, and developer-portal resources belong to other stages. Those stages reuse the artifacts created during design.

Within Design, the team identifies the capabilities consumers need, designs the programming interface, describes it in a standard format, and enriches the design artifacts. Together, a capability list and an API blueprint form a reference kit for checking how needs connect to operations and data. The team can add a mock or more detail as its understanding improves; the blueprint can also support code generation during Develop. The figure can be read as four questions that complement one another:

1. Does the API do the job its consumers need?
2. Can consumers understand, use, and integrate it with other systems?
3. Does the design account for context, security, efficiency, backward compatibility, and extensibility?
4. Does the team reason about its choices, gather feedback, and improve the design?

These are lenses for reviewing one design, not four independent phases or a score. This note begins with the first question; the notes on HTTP, data models, security, efficiency, compatibility, and design artifacts examine the other layers in more depth.

Usability and interoperability also depend on whether operations speak the same language. If “List friends” returns a username but “Send message” requires an internal numeric ID, a developer must make another API call and translate the identifier; the two capabilities are difficult to combine even if each works on its own. Consistent names, identifiers, data types, and errors help consumers understand the contract and compose operations safely.

The preface also clarifies the scope of the examples: the book focuses on REST so it can explain API design in depth; it does not claim every API should be REST. Questions about user needs, usability, security, efficiency, and change remain useful for other API styles, while their representations must follow each protocol's semantics. We can carry the design reasoning into gRPC or GraphQL, for example, but should not copy REST's HTTP and resource rules into them.

The second edition ties its chapters to a design process, emphasizes communication with stakeholders, and treats interoperability as part of the user experience. A separate note explains its expanded guidance and automated review practices; together, these ideas help teams keep many APIs coherent as more people contribute.

### A design toolbox and AI assistance

Decisions such as naming, data types, and pagination parameters recur across APIs. A clear decision process, guidelines, reusable components, and automated rules form a design toolbox; teams can add them to the reference kit instead of having to remember or reinvent every convention. This makes it easier to find a rationale, agree on choices, and apply guidelines consistently.

AI can assist with this work, but the book warns that a model may produce incorrect, inaccurate, or incomplete material. Understand the design principles first, provide the domain context and problem, then check suggestions against capabilities, usability, interoperability, security, efficiency, compatibility, and change constraints. AI output is material for the team to evaluate; the design team still owns the contract and its effect on consumers. [API guidelines and reviews](/en/notes/go/api-guidelines-linting-and-design-reviews/) explains how to turn recurring decisions into rules people can apply.

### Choose an API strategy around its users and business goal

An API creates value when it helps a group of people do work they need to do and fits the organization’s goals. Some companies charge by usage or subscription. Others use an API to let partners integrate a service, extend a platform, reach more customers, or encourage outside developers to build additional features. A public API also creates ongoing costs for maintaining the contract, documentation, support, and compatibility. “Expose an API” is therefore not a business case by itself: if it does not help the product or its intended customers, the team may end up maintaining a platform nobody needs.

One related decision is **who should use the API first**. This chapter describes three ways to sequence audiences. Each validates one set of needs first and creates a different trade-off.

| Approach | Example in the book | What it can teach | Trade-off to consider |
| --- | --- | --- | --- |
| Serve internal developers first, then open the API externally | Slack used its web API internally before launching its Developer Platform. | The team can validate an API with a client it understands; the API can also let third-party apps integrate with Slack. | Internal and external needs can drift apart. Internal clients need to change quickly, while partners need a stable, backward-compatible contract. Serving both on one release cadence can slow product development. |
| Serve external developers first, then use the API internally | GitHub began with an API for outside developers; GitHub clients later used APIs too. | The design must explain data and capabilities to people who do not know the provider’s internals. GitHub’s API also helped some small businesses build developer tools for GitHub customers. | External and internal workflows may still differ. With GraphQL, a client can flexibly select the data it needs, but predicting performance and diagnosing slow queries become harder when many query shapes are in use. |
| Treat the API as the product | The book names Stripe for payment processing and Twilio for SMS, voice, and messaging. | The developer experience, contract, and business all serve the same customer group; the product’s value is delivered directly through the API. | When the API is the product, its contract, documentation, reliability, and support are part of what customers buy, not optional extras to add later. |

These are strategies for reasoning, not mutually exclusive labels. An organization may have internal APIs as well as an API product, or open an API to partners over time. Before choosing, write down which group should be served first, where their work differs, how much stability they need, who bears the cost of compatibility, and how the API contributes to the product. When groups change at different speeds, do not assume one contract and release cadence will fit both.

### A good API solves the right problem and works in practice

An API is not “good” merely because an endpoint returns the right data. First ask whether it solves a problem worth the user’s effort to integrate. Developers may tolerate a difficult interface when an API provides unique data or functionality, but that does not make poor usability a benefit. When alternatives exist, they need to understand what the API does, predict how to use it, find enough capabilities for their use case, and try it quickly before investing in an integration.

The experts interviewed in the book group these qualities into several lenses:

- **Clarity:** its purpose, design, and context are expressed well enough for consumers to predict how to use it.
- **Flexibility:** the same contract supports real use cases without forcing users to follow one screen’s exact flow.
- **Power and completeness:** the API provides the operations and outcomes needed to deliver what it promises; a missing essential step may force clients to assemble extra logic.
- **Hackability:** developers can get started, experiment, and learn the API quickly before building a full integration.
- **Useful documentation and support:** consumers have a way to understand the contract, resolve obstacles, and keep using the API as it evolves.

Usability, the ability to serve increasing load, and performance also shape whether an API is practical to use. A team cannot optimize every quality for every consumer at once. For example, allowing many query shapes can help a client request exactly the data it needs while making load harder to predict. The design team needs to know which use cases matter most and explain the trade-offs; the notes on HTTP, performance, and the developer ecosystem explore those concerns further.

An API also has to live through change. A startup that has not found product–market fit may change quickly; a large enterprise often changes more slowly, yet it may depend on a startup’s service. Once consumers build products on a contract, a change can force them to modify and redeploy their clients. This chapter introduces the problem; the note on API lifecycle and compatibility explains how to manage change. No single release cadence fits every API.

The positive feedback in the book shows how benefits can build on one another: consumers find the operations and data they need; developers can infer how to use the API, reuse code across APIs, and assemble integrations faster; product teams can improve a user interface or replace a provider-side service without forcing every client to change its contract. Systems become easier to compose and less tightly coupled, time to value falls, end-user experience improves, and the organization has a better chance of attracting and retaining customers and developers. These outcomes depend on an API that solves a real need and has a usable contract; exposing an endpoint alone does not create them.

### Check your understanding: do both groups need the same change cadence?

Suppose an internal team needs to change an API every week to try a new feature, while a partner uses the contract in a paid product and redeploys only monthly. Should both groups depend on the same contract changing on the internal team’s schedule?

**Do not assume they should.** First compare their use cases and capabilities: which needs actually overlap, and which serve only one group? Then find out how much stability and migration time external consumers need. If both groups use the same capability, the team may preserve a contract boundary and compatibility rules for partners while moving faster internally. If their goals or change cadences are very different, consider a separate API surface or release cadence. This choice needs to be checked with consumers and against operating costs; Slack’s example in the book shows that tension can arise, not that every company must split its APIs.

## 1. Start with the problem to solve

Before naming an operation or resource, make clear why the API should exist. A useful problem statement usually answers three questions:

1. Who has the problem?
2. What outcome do they need?
3. What will improve if the API supports them?

For example: “Customers ordering through the mobile app often do not know whether the store has received their order. The app needs to create an order and read its latest status so customers can track it.” This describes a need and an outcome. It does not assume a particular path, framework, or database table.

You can frame the need as a user story:

> As a customer, I want to order products that are for sale so the store can process my order.

> As a customer, I want to see an order's status so I know where it is in the delivery process.

These stories start a discussion; they are not a complete specification. The team still needs to agree on what “place an order” means, when an order counts as created, and what the consumer needs to know to continue. If the parties understand these things differently, a nicely named endpoint can still do the wrong job.

Define-stage input may be very broad—such as “social network”—or more specific, such as “track order status in the customer app.” A partner or public API proposal may also include user research, personas, or use cases. Treat this as evidence to investigate, not as proof that the input is complete: find out who will use the API, what they need to achieve, and which capabilities are still missing before choosing operations.

Chapter 5 of *Designing Web APIs* uses a file-archiving startup called MyFiles to illustrate this step. The team does not begin by asking “REST or GraphQL?” It first states the business problem and the intended impact. That brings the discussion back to a shared question: what must customers be able to do with their stored files, and how would the API help them or the business? Until the answer is clear, technology debates often reflect individual preferences more than user needs.

After MyFiles releases its REST API, another need emerges: partner developers have to keep asking the API whether a file changed. The story starts with an observed outcome—polling adds requests and makes integration less user-friendly—and turns it into a new goal: notify developers when a file is added, changed, or removed. Record this as a separate use case; do not conclude immediately that a webhook is right just because it removes polling. [Choosing REST, RPC, GraphQL, Webhooks, and WebSockets](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) compares ways to meet this kind of need.

> As a developer, I want to receive an update when a file has been added, changed, or removed so that I do not have to continuously poll the REST API.

## 2. Identify consumers and their goals

An API may serve several kinds of consumer. The store might have a customer app, a delivery partner's system, and a support tool for employees. They do not necessarily have the same permissions, data, or use cases.

List consumers by their goals, not by team names or screens:

| Consumer | Goal | What they need to know |
| --- | --- | --- |
| Customer app | Place an order, view it, request cancellation | Order ID, status, ordered products, and operation outcome |
| Delivery system | Receive orders eligible for delivery and send delivery updates | Necessary delivery details and an order ID to correlate events |
| Support tool | Find an order and help the customer | Information needed for support, within the granted permissions |

Distinguish the person who funds an API from the people who call it. In the MyFiles example, the business, customers, and developers or integration partners see different parts of the problem; asking only the API sponsor can miss the consumer experience. Before designing more, inventory existing APIs and conventions, find which capabilities are used, talk with affected teams, and seek early feedback from partners. The goal is not to preserve everything old at any cost. It is to understand what a change would affect and who would bear that impact.

Do not rush to design for every imaginable capability. Prioritize needs tied to the agreed goals, but do not ignore an infrequent consumer whose use case is important, such as an employee who needs to resolve a stuck order. The 80/20 ratio is a prioritization heuristic; it is not a reason to omit important flows.

In the book's online-shopping example, shoppers using the website or mobile app are the key users; catalog administrators and corporate users may be considered in a later pass. End users may not call the API directly, but their needs still shape the capabilities the app requires. Use 80/20 to prioritize valuable use cases, not as an exact quota; an SME can help the group choose a familiar starting scenario.

An API does not only support business actions. A system may need a technical API for a health check or service-status check; the monitoring system is then a consumer with its own goal. Even when an endpoint is called “technical,” the team should clarify who calls it, what they need to know, and which data may be exposed. Capability-design principles apply to this kind of API as they do to customer-facing APIs.

A request such as “create a social network API” does not say whether content moderation is included. A request to “return all user data, posts, and private messages” combines unrelated data and may create performance problems. Ask about the goal, data, and constraints before treating the input as sufficiently clear.

## 3. Trace one use case from beginning to end

A use case describes a consumer's goal in a particular situation. An operation is an action the API lets a consumer call; a resource is a business concept the API represents. These ideas relate to one another, but they are not three names for the same thing.

Break the “customer places an order” use case into steps before deciding on the API:

| Step in the story | Who needs to do it? | Meaningful data or outcome |
| --- | --- | --- |
| Choose products and quantities | Customer through the app | Product IDs and quantities; the app needs to know whether a product can be ordered |
| Submit an order request | Customer app | Product list, quantities, and the information needed to process the order |
| Store checks and records the order | Store system | Business outcome; on success, the order has an ID and an initial status |
| Show confirmation | Customer app | Order ID and enough status information to tell the customer the request was received |

This table does not say which service implements a check, how many tables are queried, or how many machines run the system. It clarifies the work and outcome that matter to the consumer. The business team can then add specific conditions: when the price is fixed, what happens when a product is out of stock, and at what point an order counts as created.

A use case may require several internal steps but only one operation from the consumer's perspective. The app should not have to call separate operations to read inventory, recalculate prices, create a database record, and join the results if those steps form a business rule that the store must preserve consistently. The API should let the consumer complete a goal; the system remains responsible for coordinating its own work.

The book's shopping Canvas starts with the **Buy products** use case: a shopper adds a product to a cart and checks out. A separate use case such as **Manage delivery preferences** is recorded on its own. In the first pass, keep steps in the language participants use; do not rename every step as a generic operation before the full flow is understood.

At this stage, describe a capability in language the SME and consumer understand, then discuss whether it becomes `POST /orders` or another interface shape. A microwave may use dials or a touchscreen and still heat food; likewise, a capability should not be confused with one particular API representation.

### Record use cases with the API Capabilities Canvas

The API Capabilities Canvas gives the team a shared view of a flow before choosing how to represent it with HTTP. Start with the needs established during Define, then fill its seven columns by answering these questions:

| Column | Question to answer |
| --- | --- |
| **USER** | Who uses the API in this flow: an end user, an application, a developer, or another system? |
| **USE CASE** | What does that user want to accomplish? |
| **STEP** | Which steps make up the flow toward that goal? |
| **INPUT** | What data does each step need, and where does it come from? |
| **SUCCESS** | When a step or use case succeeds, what outcome does the consumer need? |
| **FAILURE** | What might prevent the step from completing, and how does the flow continue? |
| **OPERATION** | Which capability must the consumer call? Fill this after understanding the steps; do not copy every step into an operation. |

Work in **two passes**. In the first, map only the ordinary path: list users and use cases, break each use case into steps, and record inputs and successful outcomes. Trace input sources and outcome usage to find missing steps. Only after this path is clear should the second pass add alternatives, failure causes, remedies, and secondary users or use cases. This order keeps exceptions from obscuring the main goal while still making the team examine them before fixing scope.

Brainstorming “what ifs” can widen the discussion, but trying to solve every hypothetical before testing one concrete flow can pull the design away from its goal. Pick an important workflow, check whether a developer can complete it through the API, and then expand based on feedback and confirmed branches. The aim is to make the API do one valuable thing well and state its scope clearly.

Use a physical or virtual whiteboard when the group needs to shape the Canvas together. A spreadsheet can filter by user or use case; a pivot table can group operations and show who uses them. A flow diagram makes branches, loops, and converging steps easier to see. For complex workflows, diagram-as-code tools such as PlantUML or Mermaid make flows easier to edit. Tools support the reasoning; they do not decide which steps are operations. When comparing steps, look at their descriptions, inputs, and successful outcomes. If they express the same intent with different data, they may form one versatile operation; if their business rules differ, keep them distinct. The Canvas can support a new API or a change to an existing one; changes require care because they may affect current consumers.

## 4. Trace where inputs come from and where outcomes go

For each step, ask where its data comes from and who will use its outcome. These questions help find missing parts of a use case.

Suppose the “submit an order” step needs a product ID. Does it come from a product list the app read earlier, or does the customer type it? After the system returns an order ID, does the app save it to track the order, or does another service need it to continue processing? If the data source or outcome's destination is unclear, the use case may be missing a capability such as “view products” or “find an order.”

This is a way to check scope, not an invitation to add an operation for every piece of data discovered. If no consumer uses an outcome, ask why the API needs to return it. If a step needs data that no flow provides, ask whether a capability is missing or an initial assumption is wrong. Confirm new findings with people who understand the process before expanding the scope.

The book's example shows why both input sources and outcome usage matter. “Add a product to the cart” needs a product and a cart; the product comes from the catalog managed by the API, while the outcome “product added to cart” is used by checkout. Tracing the source reveals a missing **Buy products** step: search for products. Following checkout outcomes reveals another area to investigate: **Manage orders**. Tracing the search step also exposes a new consumer: catalog administrators need to **Fill the catalog** so shoppers can find products.

## 5. Walk through success and alternative paths

First, trace the ordinary path to completion: the consumer has valid data, the system can process the request, and it returns the expected outcome. Then return to each step and ask what could prevent completion.

For the order use case, alternatives might include a product that is no longer for sale, an invalid quantity, a customer who is not allowed to order on someone else's behalf, or a system that cannot confirm the order immediately. Some paths require the consumer to fix its input; some report that a business condition was not met; others may need an employee or another system to continue. This note identifies paths that need design. Error representation, retries, asynchronous work, and access rules are covered in dedicated API notes.

Do not record only “error.” For each step, note the cause, who can correct it, and how the flow continues. For example, the customer can choose a different product when an item is out of stock; a cancellation request may have a different outcome once delivery has begun. These differences affect which capabilities the API needs.

In the shopping flow, a search may find no products because filters do not match or the catalog is empty: the shopper can try different filters, or an administrator can fill the catalog. If product details cannot be found, search again; if checkout finds an empty cart, add a product; if an item is unavailable, remove it from the cart. By contrast, trying to remove an item that is not in the cart may have no automatic fix. Recording causes and remedies helps distinguish a retryable failure from a situation that needs a new business step.

Also check secondary consumers and infrequent but important use cases: a support employee looking up a failed order, a delivery system reporting a failed delivery, or a customer requesting cancellation. If you only follow the primary app's story, the design may omit the actors who keep the process working beyond the customer's screen.

“What if?” questions uncover alternative branches, such as a shopper changing their mind at checkout and removing a product; that action needs the current cart contents. Questions such as a missing delivery address or a changed price also need stakeholder confirmation. In a later pass, revisit catalog administrators and corporate users, along with use cases such as updating delivery preferences or receiving notice when an order has a problem. The first pass stays focused on the common flow so it is easier to validate; that does not mean less frequent groups can be ignored.

## 6. A business step is not necessarily an operation

“Find the product,” “read its price,” “check its quantity,” and “write the order” may be steps in the store's process. Do not make each step an operation just because it appears in a diagram.

An operation should describe a capability the consumer needs in the language of the business domain. Group steps when they belong to the same goal and the consumer does not need to control them individually. Separate them when the consumer can truly perform them independently, their outcomes have separate value, or their permissions differ.

For the order use case, “create an order” is a capability the app needs. Inventory checks and price calculations may remain internal store steps. In contrast, “view an order's status” has its own goal and may be an independent capability after the order is created.

This does not mean an operation should be huge or that everything should be combined into one generic command. Try to describe each operation with a clear verb and object, then ask: which consumer needs it, which use case needs it, what input makes sense, and how will its outcome be used? If the answer mentions only an internal query, table, or service call, the design may reflect the provider instead of the consumer.

In the book's Canvas example, a shopper has the step “search for products to buy,” while a catalog administrator has the step “look for similar products.” The two steps differ but can use the same general operation, **Search for products**. By contrast, an operation as narrow as “send a message to friends at the Paris Olympics Games” serves only one scenario; **Send a message** with an appropriate recipient choice is more versatile. The goal is to find capabilities that serve multiple real use cases, rather than turning an operation into an internal step or a single script.

During refinement, compare similar steps by their description, inputs, and outcomes. “Remove an unwanted product” and “remove an unavailable product” may share **Remove product from cart**; “search for products to buy” should become **Search for products**, without being tied to one use case. A genuinely different step such as checkout still needs its own operation. First distinguish steps from operations; then check whether one operation can serve several use cases without changing its meaning.

Figures 2.14–2.15 offer a repeatable review: compare steps by description, input, and successful outcome; find their true intent; then fill in an operation independently of each step. For example, **Search for products** serves both shoppers and catalog administrators looking for similar products; **Get product details** serves checking a product and verifying information while adding it to the catalog. “Verify cart content” has no similar step, but its outcome shows why **List products in cart** is needed. Checkout and adding a product to the cart remain distinct operations. One operation may appear in many steps and across users and use cases.

## 7. Choose the right scope without framing it around one app

An API needs enough capabilities for confirmed use cases, but it should not copy one client's screen or exact workflow. Screens can change with interface design; capabilities often last longer because they relate to a business need.

For example, instead of creating an operation called “submit order from checkout screen version 3,” identify the business capability “create an order.” The current app may call it after several screens; another client may call it from a different flow. The API does not need to mirror how one interface arranges its buttons.

However, “do not bind the API to one UI” does not mean ignoring how clients work. A mobile app may need a compact flow because of network limits, or a partner may need data in a particular standard. Those are constraints to consider in the API and integration. They should not silently turn all of one client's business logic into a shared contract.

An API also needs capabilities at the right level. If it exposes only low-level operations for reading internal pieces of data, every client must assemble the steps and reproduce business rules. If it exposes only the exact workflow of the current application, other consumers cannot combine those capabilities in new ways. Provide primitives with meaning in the business domain so consumers can compose workflows, then validate that level of abstraction with a real flow or early partner feedback. This leaves room for new needs without trying to design for every hypothetical in advance.

Ask “why?” when someone requests extra data or an operation. Which goal does it serve? Who uses it? Is it needed now, or only convenient for one implementation? These questions help keep the API focused without losing real needs.

Stay within the needs agreed during Define. If analysis reveals a new area—such as catalog administration—take it back to stakeholders for confirmation instead of automatically adding everything. Likewise, if a step creates an outcome nobody uses and that outcome is not an input to another step, consider removing it. This iterative approach validates the common flow before expanding it.

The “right perspective” also means balancing several consumers. Expertise in one client, business logic, or existing architecture can tempt the team to put client-specific detail into a shared API. If a use case lists tiny steps matching screens—“save email,” “save name,” “save address”—look for a more general business capability such as **Create new user**. An API that mirrors one UI flow becomes harder to reuse when the UI changes or another application arrives. Similarly, a client asking the API to return a weather forecast based on a user's address may be asking it to own that client's business logic. Identify the shared data or capability, and let a consumer handle its specific behavior if other consumers do not need it.

## 8. Find resources in durable business concepts

A resource is a concept the consumer can recognize and discuss in the business domain. It often has an identity and a meaningful state or lifecycle. “Order” is a good candidate because it is created, has an ID and status, and can be tracked or considered for cancellation. “A row in the orders_v2 table” is a storage detail, not a concept the buyer needs to understand.

To check a resource boundary, ask:

- Do users or consumers talk about this concept as a distinct thing?
- Does it have an identity that needs to be reused across operations?
- Do its states or relationships matter to use cases?
- Does the concept remain meaningful in the business language if storage changes?

For the store, an “order” usually has a stable identity; “the products in an order” matter in relation to the order; a join-table record is usually not an independent resource just because the database has a table for it. “Cancel an order” is a capability that affects the order's lifecycle; representing it as an HTTP method, path, or particular state belongs to the next network-interface design step.

A resource is not a snapshot of an object in code or a row in a database. It is how the contract helps a consumer understand a business object and related capabilities. A resource can be assembled from several internal sources; a table can also contain data from multiple concepts that consumers need to see separately.

## 9. Keep provider details behind the boundary

An API that mirrors how the provider organizes data makes consumers depend on internal structure. If renaming a table, splitting a service, or adding a cache forces every client to change, the contract may be exposing too much.

| Internal detail | Better design question |
| --- | --- |
| Database table or column | Which business concepts and data does the consumer need? |
| Microservice or module name | Which use case is the consumer trying to complete? |
| Internal coordination steps | Does the consumer really need to control each step? |
| One screen's structure | Which capabilities help across multiple user flows? |

Avoid making consumers call one operation per product just because the provider stores data that way; that can turn one use case into unnecessary calls. Avoid asking clients to update several internal states if the provider must protect a business rule across those changes. The party responsible for the data and business rules should handle that work.

For example, **Read CUSD** and **Read CUSA** expose how the database separates customer data from customer addresses; even renaming them **Read customer data** and **Read customer address** still leaves consumers to combine the results. A capability such as **Read customer information** can return the cohesive customer concept while the implementation aggregates its data. Similarly, do not ask a client to list addresses, mark the old one inactive, then add a new one. A failure between calls can leave partial state or damage data integrity. **Update customer's address** lets the provider own that business rule.

The same boundary applies to architecture. If one provider microservice finds products and another returns prices, do not make consumers search and then fetch each product's price. The API can coordinate those services internally and return **Search for products with prices** as one capability that fits the need. How teams communicate can also leave a mark on system and API structure—the point of Conway's law in the book. Do not let team or microservice boundaries automatically become contract boundaries; begin with business concepts and consumer work.

As an API grows, do not split it into multiple APIs only because the organization has multiple services. Consider whether groups of operations serve independent goals and flows, which consumers need them, and whether sub-APIs must share identities or concepts. APIs can have distinct purposes and still be related; a single API can also support several closely related use cases. An API name should identify its domain or purpose so consumers know what they are using, not merely name an internal project or team.

## 10. Bring constraints into the design after understanding the need

The initial design should do the required job. Then consider the conditions imposed by consumers, providers, domain standards, data, infrastructure, and the organization. A constraint may change how an API is presented or how a flow works, but first confirm that it is real and understand its impact.

For example, an older client may not be able to call certain HTTP methods; an API that handles large files must account for upload and partial download; or an operation may take longer than a typical connection. These cases have dedicated solutions and are discussed in later notes about HTTP, files, asynchronous jobs, and API styles. At the capability stage, record the constraint, who it affects, feasible options, and tradeoffs.

Do not assume a constraint must be followed without question, and do not dismiss it because “the API should be clean.” Trace its source: a device, existing system, regulation, load limit, or untested assumption? If there are several options, compare their consequences against the original need and record why one was chosen. API design involves discussion and revision; an early draft helps developers, domain experts, and stakeholders find disagreements before the contract is embedded in code.

MyFiles shows how a decision depends on the current use case. Archived files are resources with create, read, and update operations, so the team chooses REST for its first release. RPC can express specialized actions beyond CRUD, but the current problem does not need them; GraphQL is flexible when each client needs to select its own data, yet that flexibility does not justify its added complexity without a matching need. These are reasons for one example, not a protocol ranking: the team should reassess when its goals or consumers change.

Access decisions also start with data risk. Because files may be sensitive, the example uses OAuth with short-lived access tokens and refresh tokens. The team considers broad permissions, read/write permissions, and a separate permission for each operation; it chooses read/write to balance usability with limited authority, and leaves DELETE out of the first release because few use cases need it while accidental deletion has a high cost. The contract can expand when demand and a suitable recovery process exist. This demonstrates how to weigh scope and risk; it is not an OAuth configuration for every API. Token lifecycles are covered in [Sessions, tokens, and OAuth boundaries](/en/notes/go/api-sessions-tokens-and-oauth-boundaries/).

Once capabilities are clear, record consumers, goals, expected operations, inputs, outcomes, failure paths, security, and constraints in a specification. OpenAPI is one way to describe an HTTP contract so people and tools can discover an API's capabilities without reading its source code; operation and schema modeling are covered in later notes.

In the MyFiles specification, the team also records why it chose REST and OAuth, while stating that webhooks are deferred to a later phase and deletion is excluded from the first release. Recording what is out of scope and why lets reviewers test whether a limit follows from a real need or an unexamined assumption. Use a collaborative document with version history and comments so the business, consumers, and developers can review it before agreement; after agreement, the specification becomes a contract that lets teams implement in parallel. [OpenAPI and a testable contract](/en/notes/go/api-openapi-design-and-reusable-schemas/) explains how to describe and check that contract with OpenAPI.

Do not wait for a perfect specification before asking for feedback. Each draft is a chance to ask people who understand the business and developers who may build the integration whether the use case is right, what remains unclear, and what behavior they expect. A specific question such as “What problems did you run into implementing this webhook?” is more useful than “Does this API look good?” The goal is not to collect sign-off or accept every suggestion. Understand the concern behind the feedback, invite constructive disagreement, and choose an answer that solves the underlying problem. Short feedback cycles before code can expose usability problems early and prevent rework after the contract has become implementation. Keep the process light enough to repeat quickly, spend time on what users need, and adapt the template to the organization instead of following it as ceremony.

### Review the full context instead of asking only “can the client use it?”

Figure 14.1 places **context** beside security and efficiency in the API-design constraints layer, within a lifecycle that runs from needs through capabilities and interface to design artifacts, implementation, testing, deployment, and provision. A constraint can surface late, so revisit the questions as the use case becomes clearer and the design turns into a concrete contract.

| Factor | Questions that help uncover the real constraint |
| --- | --- |
| Consumer limitations | Which clients cannot use a method, format, payload size, or connection pattern? Is this one client or several groups? |
| Domain and standards | Which industry rules, regulations, processes, or message standards apply? Do they constrain data, operations, or the whole flow? |
| Communication | Is synchronous request/response enough, or does the use case require events, polling, or another API style? |
| Nature of the data | Are files involved? Do identifiers contain special characters or sensitive data? Could a list or query make the URL too long? |
| Nature of the operation | How long does the work take? Does a person need to review it, or are there maintenance windows or business hours when it cannot run? |
| Implementation limitations | Does “we cannot implement this” come from the language, library, platform, skill, or only the current implementation? |
| Infrastructure, organization, and business | Which systems, domains, or teams own the capability? Does the system run continuously, and who is responsible when one part is unavailable? |

Keep asking throughout design: *who is affected, where have we observed the limit, what breaks if we ignore it, and what evidence confirms that it is a constraint?* The book’s banking example brings several factors together: an old client that only sends POST/XML; ISO 20022 shaping messages; supporting documents that must be uploaded; automated checks that may take time or require staff; and a money-transfer system with batch windows and holidays when interbank networks close. These are examples for practicing the review, not a claim that every bank has the same limitations.

### Verify the cause before changing the design

A reported constraint is not necessarily an immovable limit. Ask whether it comes from a technical contract, regulation, infrastructure, operational policy, or an old assumption. If a client is said to be unable to send PATCH, check the actual library, proxy, and version. If a developer says Java cannot distinguish an absent field from `null`, verify that against the runtime or JSON library in use. The book notes that older banking systems can evolve too; do not turn “this client only uses POST/XML” into a permanent fact before checking.

That does not mean removing every difference. A manual business process can be a real constraint: if an employee must review an application, changing the endpoint cannot make the outcome immediate. Look for bottlenecks that can be removed, but retain genuine conditions and describe their effects in the contract.

### Make the trade-off only after confirming the constraint

Suppose one capability crosses several teams. A single shared API may look tidy on a diagram yet create unclear ownership and frequent coordination dependencies. If the groups need to release and operate independently, separate APIs may be better even when the overall design looks less “ideal.” Conway’s law reminds us that an organization’s communication structure can appear in its system structure; consider consumers, business flows, and operational ownership together.

When the same constraint recurs, a team can standardize a response so APIs behave consistently. For example, `POST /search` may be used when sensitive filters should not appear in a URL, but the pattern needs shared scope and guidance. One local exception does not automatically become a convention.

### Common constraints that change an API contract

- **A client cannot send an HTTP method:** if only one system is restricted, a client-side adapter or BFF can keep the shared API simple. If several consumers are truly limited, the team may consider `X-HTTP-Method-Override`, such as sending `POST` with a header asking the server to apply `PATCH` or `DELETE`. The book presents this as a de facto convention, not a new HTTP method. Verify that gateways, proxies, and servers preserve the header, document the behavior, and do not let it turn `PUT` into a patch or change the operation’s semantics. The [HTTP operations note](/en/notes/go/api-http-operations-and-representations/) explains method selection and update meaning.
- **Consumers use different data formats:** Figure 14.2 places custom JSON beside an ISO 20022 financial XML message. If both representations express the same operation and data meaning, the contract can support both: `Content-Type` identifies the request-body format, while `Accept` identifies the response format the consumer wants. If a domain standard really restricts capabilities or only fits one market, consider separate APIs or a market-specific format, then confirm the goal with stakeholders. Do not merely change the media type if the two sides no longer share the same semantics.
- **The provider has planned downtime:** if a transfer cannot run during a batch window or holiday, return `503 Service Unavailable` with `Retry-After` to describe when to try again. If the provider can validate and accept the request for later work, it may return `202 Accepted` with a status such as `DELAYED` and an expected processing date. `202` means the request was accepted, not that it completed. Before accepting it, define which checks have run, how to inspect status, and the remaining business risks—for example, the balance may change before execution. See [HTTP status and outcomes](/en/notes/go/api-http-operations-and-representations/) and [errors, Retry-After, and safe retry](/en/notes/go/api-errors-and-problem-details/).
- **Identifiers and queries travel through URLs:** `/` can be interpreted as a path boundary, while `?` begins a query. Prefer stable public IDs that are easy to carry in a URI over exposing awkward internal IDs; if encoding is needed, define consistent encoding and decoding so consumers and proxies do not handle the value differently. HTTP does not set one universal URL-length ceiling, but browsers, servers, and proxies have their own limits; the book warns that URLs longer than about 2,000 characters can be problematic in some implementations. A long ID list or sensitive filter can move to `POST /search`, be split across requests, or use another flow. This is a choice based on implementation limits and security, not a general HTTP maximum. The [pagination and request-limits note](/en/notes/go/api-pagination-filtering-sorting-and-limits/) discusses query budgets in more detail.
- **Partial update is said to be impossible to implement:** do not switch from `PATCH` to `PUT` merely because current code does not distinguish an absent field from `null`. The book argues that languages and JSON libraries can preserve this distinction. With JSON Merge Patch, an omitted field is unchanged and `null` means deletion; JSON Patch describes a different list of operations; `PUT` usually replaces a representation according to its contract. Choose the format for the data and consumers, then explain each field’s semantics. The [JSON models and patch note](/en/notes/go/api-data-models-json-and-schemas/) examines these cases.
- **A workflow contains files:** a file can be uploaded directly to a business resource, such as `PUT /account-applications/{id}/documents/{type}`, then checked with `GET` or removed with `DELETE`. If multiple use cases need a shared file object, create a file resource with `POST /files`, return an ID, and attach that ID to the application; replace a document by uploading a new file and updating the reference. Both designs need explicit ownership, replace/delete behavior, orphan cleanup, size, and media type. They also assume the application can be updated in stages; if a consumer can only send one request or the system cannot retain an intermediate state, a one-shot upload flow is needed—the next section of the book examines those options. File uploads must be scanned for viruses and malware under the organization’s standard process; if no such process exists, work with the security team before opening uploads. See [OpenAPI and schemas](/en/notes/go/api-openapi-design-and-reusable-schemas/) and [input and resource limits](/en/notes/go/api-validation-security-and-resource-budgets/) when documenting the contract and bounding resource use.

### Efficiency starts with the use case, not only server configuration

Figure 13.2 in *The Design of Web APIs* places efficiency in the full design lifecycle: identify capabilities from user needs, design the REST/OpenAPI interface, enrich the design artifacts, and then develop, test, and deploy. If a product-search screen needs many sequential operations only because its list omits a useful summary, reconsider the data model, operation purpose, and flow before merely adding CPU or an index. A sound design aims to satisfy the use case with fewer sequential calls and only the data needed. See [the pagination and request-cost trace](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for the book’s banking example with concrete figures.

## 11. Review the design before moving on to HTTP

Before choosing a method or path, work through this list:

- Are the problem, consumer, and intended outcome clear?
- Does each use case include its success path, important alternatives, and failures?
- For every input, do we know its source; for every outcome, do we know who will use it?
- Have we separated internal steps from operations the consumer actually needs?
- Do operation and resource names use business language instead of table, service, or screen names?
- Does the API make the client coordinate work the provider needs to keep consistent?
- Does the scope omit an important consumer or include work without a clear reason?
- Have we checked the constraints and recorded the tradeoffs?

### Review each operation from the consumer’s perspective

Once the capabilities and operations have taken shape, make another review pass before finalizing the interface. The first pass identifies what users need to do; this pass checks whether they can understand the operation, provide its inputs, and use its result. Review the operation name, inputs, result, and errors together so consumers can understand the entire flow and find the operation.

- **The capability name describes the user’s goal.** “Rent a car” is closer to what a consumer wants than “Implement a new deal,” which describes how the system might work internally.
- **The operation’s scope matches the use case.** A consumer searching across all shops may need a global search operation. If the consumer is working inside one selected shop, make that scope clear, for example `/shops/{shopId}/cars`.
- **Inputs and results help the consumer continue.** A car-search operation needs the rental dates the consumer knows; its result should contain enough information to compare options. If `startDate` or `endDate` is missing, the error should identify the missing field instead of returning only a generic “400” message.
- **Operations follow conventions that are easy to learn.** Resource names, data shapes, HTTP behavior, and similar errors should be consistent across the API and with standards consumers already know.

Run this pass after the main workflow is clear to refine the operation around the consumer’s needs. Compare it with the original goal, inputs, and outcomes; record real constraints such as security or performance limits when they require a different contract. Then decide how to represent it with HTTP in the next note.

### Practice the method with five scenarios

The chapter's five exercises check whether we follow users, inputs, and outcomes all the way to the API boundary instead of merely renaming steps as endpoints. The solution directions below follow the book; a real design still needs its assumptions checked with stakeholders.

1. **Requesting time off:** potential users include employees who submit requests; managers who approve or deny them; HR administrators who manage policies and track usage; the time-off application and its developers; and payroll staff and systems that need leave data for accurate salary calculations. Start with the employee use case because it is the core function and the one used most often. But that flow cannot be considered validated until it also supports manager approval; do not forget HR policies or payroll data either.
2. **CRM synchronization:** “verify data synchronization processes” is probably not a sales representative's need. A CRM system administrator may need that capability to check an integration. Ask stakeholders whether it is a real need and whether the API being designed should cover it; do not include a use case merely because the underlying system has a synchronization step.
3. **Food delivery:** tracing each input reveals the missing step: **Search restaurants** takes user-selected filters and returns restaurants; **Read menu** takes a restaurant selected from those results and returns its menu; **Add dish to order** takes a dish selected from the menu and returns the dish in the order; **Pay order** takes the order and returns a validated order. Without the menu step, where does the selected dish come from? Also ask whether the delivery address is already known; if not, the flow may need an address-selection step.
4. **Event management:** compare descriptions, inputs, and outcomes to derive four reusable operations: **Search for events** checks whether an event already exists and searches for available events; **Create an event** creates the event; **Add tickets to an order** adds tickets and puts them in the order; **Pay order** pays the order and validates the gift. Buying tickets and offering tickets as gifts have similar steps, but their outcomes differ: an organizer may apply a coupon code when offering tickets. Talk with subject-matter experts to confirm the actual intent, then ask who manages coupon codes; do not turn that assumption into an API capability without validation.
5. **Returning a library book:** for the “return a borrowed book” use case, the book proposes finding the borrowing record by book ID and then updating that record to show the book was returned. Both the borrowing record and the reader's account need updating, but the library system handles the second change internally. If the client must separately “update the borrowing record” and “remove the reference from the account,” the contract exposes provider data and logic, and one successful call followed by one failed call could leave them inconsistent. The consumer needs one operation to update the borrowing record; the provider is responsible for updating both related pieces of data.

### Design the first steps and how developers learn the API

A valid use case is not enough if developers need days to send their first request. Help them understand what the API enables, create an app or credential through a short process, and try a common flow with a quick start. A specification describes the contract; a tutorial teaches one concrete task; a guide helps consumers move to a new version or capability. A sandbox or interactive documentation can let them try requests and inspect responses before integration. Figure 4-1 shows the Stripe interactive documentation from the book’s publication era, where developers could run an example without signing up; it illustrates reducing setup friction, not a guarantee that today’s interface is unchanged. If the API requires OAuth or registration, make the steps clear and provide a safe way to experiment in the appropriate environment; do not skip authentication just to make a demo convenient.

An SDK can reduce repeated setup and network plumbing, but it should not be the only place where consumers can understand the contract. Resource names, parameters, data types, responses, and errors should be consistent enough that developers can predict how to use one endpoint from another. The book gives two examples of drift: calling the same concept `users` in one place and `members` in another, and returning a `user` field as an ID in one response but as an object in another. Clients then need special branches, and SDKs have to hide differences the API introduced. When changing a term or shape that is already widely used, consider compatibility and the migration path instead of choosing a name only because it seems more correct.

Start from a real workflow, let developers or partners try it, and use their feedback to find confusing parts before scaling the design. We do not need to solve every hypothetical case up front, but we should state which use cases the API supports and what is outside its scope. Consistency, documentation, a way to experiment, SDKs, and onboarding all affect whether developers can use the capabilities we designed.

If an answer is still unclear, return to the use case instead of trying to fix the design by adding an endpoint. Once scope and concepts are solid, the next note on representing operations with HTTP will continue from capabilities to operations, resources, and HTTP semantics.

## 12. Check your understanding: does a database schema change force an API resource to change?

Not automatically. If only storage changes—for example, a table is split, a column is renamed, or data moves to another storage system—but consumers still need the same order concept and business meaning, the API can remain unchanged. The provider adjusts its internal mapping.

Review the API when a change affects the meaning consumers rely on: an order no longer has a status as before, returned data loses information that was part of the promise, or an operation no longer produces the described result. The question is not just what the new schema looks like. Identify which use cases are affected, which consumers depend on them, and how to evolve the contract safely.

Change the condition: suppose the system moves delivery information into a separate delivery service. That alone does not require consumers to know about the new service. If the goal “view delivery progress for an order” remains the same, the API can continue to present a consistent concept and assemble data on the provider side. If delivery has an independent lifecycle that a partner needs to control, a separate resource or capability may be useful. The decision follows the use case and domain meaning, not the service diagram.

## 13. Give each operation a clear data scope and purpose

Choose a response from the data consumers need for the job the operation promises to perform; let its size follow that scope. If a consumer reads an account to see its balance, `GET /accounts/{accountId}` does not automatically need to return every transaction, the account holder’s address, and information about every related customer. Those data have relationships to the account, but they can have separate purposes and lifecycles.

When consumers need to search, filter, or paginate history, expose that history as a collection they can request separately, such as `GET /accounts/{accountId}/transactions`. A dashboard that truly needs a balance and a few recent transactions may justify an aggregate operation such as `GET /account-overviews/{accountId}`. Its contract should say that this is a bounded overview, so consumers do not mistake it for the complete transaction history. Data boundaries come from consumer tasks and how they use the result; the number of database tables is a provider detail.

Purpose also separates a data update from an action with its own lifecycle. Changing a display name may update a customer property; closing an account may require checking the balance, preventing new transfers, and recording an event. If consumers can only send `status: "closed"` through a generic update operation, the API may hide rules and outcomes they need to understand. Closure could be represented as an action operation or a closure-request resource; `DELETE` could also fit if its real meaning is deletion. The right path depends on the domain lifecycle and outcome; choose a representation that describes both.

Consistency lets consumers learn a rule once and apply it to operations of the same kind. Use the same identifier for the same customer concept; use the same query names and types for similar collections; return the same kind of pagination metadata and error structure when the semantics are alike. A summary, a detail view, and a history serve different needs, so their fields can differ; keep the same rules wherever the semantics match. Tie each difference to a concrete use case or domain boundary, and confirm that operations being standardized really share a purpose.

## 14. Choose API boundaries after understanding the operations

Do not decide how many APIs to expose from a service diagram, department chart, or application name alone. First clarify the resources, operations, and user flows; then ask which operations form groups with distinct purposes. When the flows are still unclear, splitting too early can separate operations that consumers need to coordinate or group together things they experience as different jobs.

A useful method is to map operation flows with a subject-matter expert and look for sets that consumers can use independently. In the banking example, **Account Information** can read or search for accounts, account holders, and transactions; **Money Transfer** can manage beneficiaries and valid source and destination accounts, then create, modify, or cancel a transfer; **Account Application** can initiate, update, and validate an application to open an account. These groups emerge from user goals and flows, not because they happen to live in three services or teams.

“Independent” does not mean that APIs cannot be related. A transfer flow can still accept an IBAN or account identifier provided by the account API. The consumer keeps that identifier and uses it with another API; the transfer API need not know whether the account was found in a screen, another API, or another system. Shared identifiers create a stable connection between contracts without requiring them to share one endpoint, one internal schema, or one release cadence. When similar concepts appear in different domains, align the meaning and rules of their identifiers; do not assume every field must have the same shape just because it has the same name.

This is also why a domain may contain bounded contexts with smaller models suited to different purposes. Two contexts may both refer to an “account” but use it for different work; the contract should expose the meaning and connection consumers need, rather than the entire internal organization model. Industry models such as ACORD for insurance, BIAN for banking, or ARTS for retail can help a team find established language and concepts. A model that is accurate for a large organization is not automatically the clearest design for a public API or a particular consumer. Use it as a reference, then validate it against use cases, users, and domain experts.

If the right split is not yet clear, starting with one API whose name and purpose are broad enough is reasonable; it can be split after operation flows and user needs become clearer. The usual cost is that consumers may need to change configuration, base paths, or some calling code, so treat this as a trade-off to plan for rather than a free change. Conversely, a single implementation can serve several APIs with different boundaries, names, and access policies. The number of public APIs does not have to match the number of programs running inside.

Before deciding, write one sentence describing what each API helps consumers accomplish, list its main flows, and mark the identifiers or concepts that must connect it to another API. If two groups have different purposes but one use case often crosses both, explain the connection and how much coordination consumers should perform. If an API name promises more than its operations deliver—for example, “Banking API” that only reads account information—narrow the name or revisit the scope. The next discussion of names, base paths, and runtime discovery is in the [documentation and developer-experience note](/en/notes/go/api-documentation-sdk-and-developer-experience/).

### Practice: find boundaries in a university system

Exercise 11.1 lists operations for courses, enrollment, students, exams, grades, and employee time off. Do not group the entire list into one API just because every operation belongs to the same university. One starting point for discussion with a domain expert is:

- **Course management:** search for, create, read, update, and cancel courses.
- **Enrollment:** enroll or withdraw a student from a course, then look up enrollment status. This set uses student and course identifiers published by other APIs.
- **Student records:** add, find, update, and delete student records.
- **Exams and grades:** schedule exam dates, list exams, and record or update a student’s grade for an exam.
- **Employee and leave management:** read employee records, create or update leave requests, and list employee time off.

This is not a required endpoint set or the only valid answer. The university could keep one implementation while exposing APIs with separate names and access policies. Ask who needs to enroll students, who owns student records, and whether grades have an independent enough lifecycle to justify a separate API. Shared identifiers connect these flows; they do not decide that the flows must share one boundary.

The Appendix 18 answer starts with a coarser split: employee management, course and student management, then enrollment and academic records. Time-off management could be separated from the employee API if it grows into its own capability. This is a boundary to discuss with domain experts, not a required service topology; the five groups above are another analysis option.

### Practice: name and scope the PAX API

Exercise 11.2 describes PAX, a printing company rebuilding its internal applications, with four capabilities: calculate shipping costs, generate labels, ship an order, and track a shipment. Before choosing a name, ask whether the four operations serve one shipping flow and whether the API includes broader logistics such as warehousing or dispatch.

<code>Zeus API</code> is only a code name; a new consumer cannot tell what the API does. <code>Logistics API</code> names a domain that may be broader than shipping. <code>ReGenesis Shipment API</code> contains the useful word <code>Shipment</code> but still ties the contract to an initiative name. The Appendix 18 answer chooses <code>Shipment API</code> because it describes the shipping operations without retaining a project name. If the operations also cover warehousing, routing, or other logistics capabilities, a broader name may fit after the boundary is confirmed. A name is an orientation aid for consumers; test it against the actual operations and flows before settling on it.

## 15. Choose an upload flow from client capabilities and file lifecycle

Suppose an account application needs a name, address, identity document, and proof of residence. The first design question is not “Base64 or multipart?” Ask whether the client can send data in several steps, whether the file needs an independent lifecycle, and whether a validation failure should force the client to transmit all the bytes again.

| Pattern | What the client does | When it fits | Costs to account for |
| --- | --- | --- | --- |
| Attach the file directly to a business resource | Send the file bytes to `PUT /account-applications/12345/documents/residence`; use `GET` to read and `DELETE` to remove it | The file only has meaning in this application and should be replaced through a stable identifier such as `residence` | The file follows the application’s lifecycle; a repeated `PUT` replaces the file, so document that replacement semantics |
| Create a separate file resource and attach its ID | `POST /files` returns a `fileId`; the client updates the application to reference it | The file is reused, has its own review workflow, or is managed by a file service | An unattached state exists; decide access, deletion, and orphan cleanup |
| Send data and file in one request | One `POST` carries both metadata and file contents | The client can only make one call or the system cannot store an incomplete application | Invalid metadata may force the client to retransmit the file; combined bodies reach gateway or server limits sooner |

The first two patterns assume that a client can preserve intermediate state. With a separate file flow, a successful upload does not mean that the application uses the file yet. If the client exits between `POST /files` and attaching the `fileId`, the system needs to know who owns the temporary file, how long it lives, whether attaching it may be retried, and when to delete it if nothing references it. A reusable file resource is useful when the same recording must be processed by multiple use cases; a change in processing goal need not require another upload.

When only one request is possible, JSON with Base64 and `multipart/form-data` meet the same need through different contracts. Base64 turns bytes into a string that can appear in JSON; the encoding step alone adds about one third to the data size before JSON overhead. `multipart/form-data` sends metadata and file bytes in separate parts, delimited by the boundary in `Content-Type`. A part can contain JSON; parts with the same name, such as several `documents` parts, represent a group of files. Choose stable part names and a stable way to associate metadata items with files rather than relying on incidental part order.

Multipart is often a better fit when one bounded request needs structured metadata and a few files. But “more standard” does not mean every gateway, older client, or SDK supports it well. Before choosing, try the contract with actual clients, check the request limits at every hop, and define error handling. If the server discovers missing metadata after it has read the file, the API cannot assume the client still has the file ready to resend; the response must identify the problem and the client needs a retry strategy.

Retrieval requires a related decision. If `GET /accounts/123` embeds an avatar as Base64 alongside account data, every profile read transfers the image bytes. If many transactions use the same category icon, responses repeat that content too. It is usually easier to manage metadata plus a separate file URI: the client fetches bytes only when needed, can request a suitable size or format, and can use caching. If an API chooses JSON or file bytes according to `Accept`, document the available representations and the default behavior; an absent `Accept` only means the client expressed no preference, not that the server must return raw bytes.

Finally, file transfer can be delegated to a storage service so the API gateway does not read and forward a large file. The business API still decides which file belongs to which application; storage receives a bounded transfer request or URL. A signed URL is a credential that carries access, so keep its scope narrow, its lifetime short, and out of logs or permanent public links. Section 16 follows the pattern in which the API issues an upload request for an external storage system; this section covers only its download-redirect example.

### Check your reasoning: the client cannot save intermediate state

The client must send application metadata and two files in one request. It already supports `multipart/form-data`, while the JSON endpoint has a low body-size limit. Choose the representation and predict what happens if one file is valid but the metadata lacks a required field.

**Answer.** Use multipart with one JSON metadata part and two file parts that have stable names or document-type identifiers. The API validates both metadata and files, but if it detects a missing field after receiving the body, the files may already have been transferred without being accepted. The response should identify the field; the client must resend the complete request unless a staged-upload protocol exists. If retransmission is expensive or the files are large, that is evidence to revisit the “one call” constraint or design a separate upload resource, not an automatic reason to embed Base64.

## 16. Issue an upload request so the client can send bytes directly to storage

Some gateways cannot accept large bodies, or a business API should not forward every file byte through its own servers. Instead of making storage a public API that clients can call arbitrarily, the client first asks the business API for instructions for one file and one application. The API returns the method, destination URL, and required headers; the client then uses those exact instructions to upload the bytes directly to storage.

```http
POST /account-applications/12345/documents/residence/upload-requests
Content-Type: application/json

{"mediaType":"application/pdf","size":482731}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "method": "PUT",
  "url": "https://storage.example/upload?signature=...",
  "headers": {"Content-Type": "application/pdf"},
  "expiresAt": "2026-11-16T15:30:00Z"
}
```

The client sends `PUT` to the issued URL and preserves the signed headers. The URL alone may not be enough to form the request: a signature can bind the method and headers. For example, S3's upload instructions require the upload `Content-Type` to match the value used when the signed URL was created; a wrong method, modified URL, wrong header, or expired URL can cause storage to reject the request. The API therefore returns complete instructions instead of making the client guess `PUT`, a media type, or a header.

The business API still decides who may upload which file, which application it belongs to, and where the object is stored. A signed URL is a bearer credential: anyone who has it can use the granted capability within its scope and lifetime, unless access is revoked or the provider's policy rejects the request. An S3 presigned URL can be used more than once before expiry; uploading again to the same object key can replace the existing object. If the business rule requires “one upload only,” the application must enforce that state itself, for example by tracking an upload session and a completion step; a signed URL is not a single-use token by default. Constrain the object key, method, and lifetime, protect the URL like a credential, and decide how to handle an issued upload request that is never used.

This pattern separates the byte path from business decisions. It reduces the gateway's need to hold or forward a file, but adds a request for instructions, depends on the client being able to send a second request directly, and creates state to clean up if an upload is abandoned. If the client cannot perform that second step or cannot reach storage from its network, the single-request upload in Section 15 may fit better.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §14.5.2, physical PDF p.384, Figure 14.6: create an upload request through the ordinary API, then send bytes to another system; the response describes the method, URL, and required headers. Check provider-specific details against [AWS S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) and [uploading with presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html). URL reuse and replacement at an object key are identified here as S3 behavior, not a rule for every storage system.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.3.1–14.5.1, physical PDF pp.376–383; Figures 14.3–14.5. Multipart was checked against [RFC 7578](https://www.rfc-editor.org/rfc/rfc7578.html), and redirects and request semantics against [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html). The book’s “single-use” signed-URL example for downloads is not a default property of AWS S3 presigned URLs; see the [AWS S3 presigned URL documentation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). The upload-through-an-external-system pattern on physical PDF p.384 is developed in Section 16.

**Sources:** *Designing Web APIs* (Brenda Jin, Saurabh Sahni, and Amir Shevat, first edition, 2018), Preface PDF pp. 9–11; chapters 1, 4, and 5, pp. 15–22, 47–51, and 75–94, especially the MyFiles example and Tables 5-1–5-3 on pp. 76–82, the polling problem and user story on pp. 86–87, and specification feedback on pp. 91–93; Appendix A, pp. 215–219. *The Design of Web APIs, Second Edition*, the lifecycle and design-layers figure on PDF p. 2; the preface on the book's scope and second-edition changes on PDF pp. 29–30; chapters 1–2, 9, 11, and 14 on PDF pp. 39–86, 265–269, 291–306, and 368–398; Chapter 2 exercise solutions, PDF pp. 523–525. Chapter 14 material about files, webhooks, long-running operations, and other API types is recorded for dedicated notes rather than fully developed here. The HTTP contract description was checked against the [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), accessed November 27, 2026.

**Additional source:** *The Design of Web APIs, Second Edition*, Chapter 13 §§13.1–13.1.3 and §13.3.4, PDF pp. 340–343 and 348, Figures 13.1–13.2 and 13.5: evaluate efficiency through its effect on consumers and place optimization in the full API design lifecycle; a use-case-specific operation is a design option, not an automatic requirement for a BFF.

**Additional source:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.1–14.3.1, physical PDF pp.368–375 (printed pp.330–337), Figure 14.1 on PDF p.369 and Figure 14.2 on PDF p.373: classify consumer/domain/communication/data/operation/implementation/infrastructure constraints; verify and challenge assumptions; weigh trade-offs by ownership; and consider method/format compatibility, maintenance, URLs, partial updates, and two file-attachment flows. The file flows on pp.376–384 are now developed in §§15–16. Webhooks on pp.385–390 and the opening of long-running operations on p.391 are routed to the protocol, OpenAPI, and job/workflow notes; the continuation of long-running work belongs to the next task.

**Additional normative source:** [RFC 9110 §§8.3, 12.5.1, 10.2.3, 15.3.3, and 15.6.4](https://www.rfc-editor.org/rfc/rfc9110.html): `Content-Type` describes the media type of the representation in a message, while `Accept` expresses which response media types a consumer accepts; `202` means accepted for processing but unfinished; `503` can describe temporary unavailability or maintenance and can use `Retry-After` to suggest a wait. The book’s example is kept distinct from the protocol semantics.

**Patch-format standards:** [RFC 7396](https://www.rfc-editor.org/rfc/rfc7396.html) defines JSON Merge Patch, where `null` removes an object member; [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html) defines JSON Patch as a sequence of operations on a JSON document. These are different contracts, so an API must state which media type and semantics it supports.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.542–543 (printed pp.504–505), solutions to Exercises 11.1–11.2: group operations by related capability/domain and choose “Shipment API” because the name communicates its business scope.

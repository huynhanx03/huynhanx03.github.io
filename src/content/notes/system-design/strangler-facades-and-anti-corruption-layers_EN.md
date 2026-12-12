---
title: "Extracting a Monolith in Steps: Strangler, Facade, and Anti-Corruption Layer"
category: "System Design"
tags: ["system-design", "microservices", "migration", "strangler", "anti-corruption-layer", "existing-system"]
description: "Find an extractable seam, move traffic gradually, preserve the contract current callers use, handle data and transactions, and verify the new path before removing the old one."
updated: 2026-11-23
translationKey: "system-design/strangler-facades-and-anti-corruption-layers"
draft: false
---

The delivery team in a food-ordering system wants to replace its delivery-scheduling algorithm. Today, the algorithm sits inside a monolith: it reads orders, restaurant state, and courier plans, while other functions update many of the same objects. Building a new service sounds tidy, but moving everything at once and deleting the old code would change too much at the same time and make failures hard to diagnose.

This note follows an extraction that can be reversed one step at a time. We find a place to intercept calls, preserve the contract current callers rely on, build a new path, move part of the work, observe the result, and only then remove the old path. Data, transactions, ownership, and domain language must also be separated deliberately. A proxy that only changes a URL does not solve those problems.

For background on service communication and data boundaries, see [service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/), [service data ownership](/en/notes/system-design/service-data-ownership-and-shared-databases/), and [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/). [Rollouts and rollback boundaries](/en/notes/system-design/deployment-rollouts-and-rollback-boundaries/) examines release control in more depth.

## 1. Split the system to change a concrete outcome

The number of services is not a benefit by itself. A team may consider a split when the monolith makes part of the work slow to deliver, releases prone to defects, one workload difficult to scale independently, failures hard to isolate, or several teams coordinate changes that do not need to move together.

The MusicCorp example gives four concrete reasons to look for a seam. **Pace of change:** inventory management is about to change substantially, so extracting Warehouse might let that area move faster. **Team structure:** the delivery team works in London and Hawaii; moving the code the Hawaii team works on most into an area it owns can reduce handoffs. **Security:** after an audit, MusicCorp wants sensitive data to be monitored separately and protected both in transit and at rest; isolating Finance-related code may make those controls possible. **Technology:** the Recommendation team is experimenting with a logic-programming library in Clojure; a separate service would let it compare another implementation. These are benefits to verify in context, not automatic reasons to turn every code group into a service.

Those symptoms can also come from manual testing, centralized deployment permissions, missing operational ownership, or unclear code boundaries. Automated tests or dividing the monolith into modules may address most of the problem without creating another process and database. Treat “extract a service” as a hypothesis for reaching a goal, and compare it with less expensive options.

## 2. Decide whether the monolith can change and what code to move

The first question is whether the team can and should change the existing monolith. Source code may be unavailable, the product may belong to a vendor, or nobody may know the old technology. These are hard constraints. Softer reasons include a codebase so difficult to change that the cost is not worthwhile, many teams changing it at once so an edit may disrupt their work, or concern about the size of the impact. Separate evidence from fears that have not been tested; seams such as Branch by Abstraction can sometimes reduce contention.

The book describes a computationally heavy system that depended on a C library the team did not own. The library leaked memory and had an inefficient API; the team repeatedly asked for source code so they could fix it but was refused. Years later, the sponsor admitted that the source had been lost and they were embarrassed to say so. A practical lesson is to verify source access, ownership, and changeability before making the migration plan depend on them.

If changes are possible, choose how to move behavior based on the code and the size of the step. Moving well-organized code can save time. Copying code lets both implementations coexist for comparison or rollback, but they will diverge if fixes reach only one copy. If a rewrite is necessary, split it into small slices that can reach customers regularly. A slice that takes days or weeks may be reasonable; if it is expected to take months, revisit its scope or approach before the migration turns into one large rewrite. Keep the old functionality until the new one is verified; remove it only when it is safe to do so.

Microservices do not have to be the destination. Organizing code around business domains as a modular monolith can let teams own and develop modules separately while keeping one deployable unit. For some organizations, that solves most problems with less operational cost than a distributed system.

## 3. A seam is a place where behavior can change without rewriting the whole system

A seam is a boundary where one behavior can be replaced without editing every caller. It might be an HTTP endpoint, an interface in code, a queue consumer, or an API between modules. A bounded context helps identify where a term and its business rules have one consistent meaning; a technical seam makes it possible to replace behavior. They support each other, but they are not the same thing.

This follows Michael Feathers’s description of a seam: a place in a program where behavior can be changed without editing that place. In a system split, we use that replacement point to introduce a new implementation and move callers in stages. A useful seam therefore enables a code change and lets the team observe and control the migration path; naming packages after business areas alone does not create that ability.

In the MusicCorp example, grouping code and repositories around Catalog, Finance, Warehouse, and Recommendation reveals which parts depend on one another. Package graphs, ORM mappings, database constraints, and call paths provide evidence for finding a seam. Model dependencies as a directed acyclic graph to see which areas many others rely on; a seam with fewer dependents is often a safer place to start because fewer callers are affected. Package names alone are insufficient: a foreign key or stored procedure can still connect areas that appear separate.

Start with packages for bounded contexts, then move code incrementally with IDE refactorings and tests that catch behavior changes. This is especially useful in a dynamic language, where an IDE may have a harder time proving that a rename or move is safe. Organizing the packages can take an afternoon or several months; the team does not have to finish the whole codebase before extracting its first service. Code left over after grouping is also evidence: a context may be missing or a piece may be classified incorrectly. A dependency graph can reveal a package dependency that does not match how the organization’s teams work; investigate the mismatch instead of forcing the architecture to follow the current code diagram.

## 4. Choose a slice that is valuable but can still move in steps

A vertical slice crosses the request, business logic, data adapter, and state needed by a capability. If Inventory Management is self-contained as in Figure 3-2, moving the whole flow can be relatively straightforward; in return, the team must move more code and deal with data. A larger slice may reduce integration steps but increases the work and risk of each step.

A shallow slice such as Payroll in Figure 3-3 is smaller but still needs User Notifications in the monolith. The monolith must expose an API or seam for the new service. Figure 3-4 shows the limit: if the calls to intercept are deep inside the monolith—Inventory, Invoicing, and Payroll all call User Notifications—redirecting only external inbound traffic cannot change those internal calls. Create a seam in the code, for example with Branch by Abstraction, and migrate consumers one at a time.

Choose slice size based on value, dependencies, data ownership, and control over rollout. A “clean” boundary on a diagram can still be difficult when data or internal calls cross several areas.

## 5. Strangler: the new system grows around the old one

A strangler application borrows the image of a vine growing around a tree: the new system gradually surrounds each capability while the monolith keeps serving what has not moved. The old tree temporarily supports the new system; eventually it may shrink, but it does not have to be removed if what remains no longer blocks the work.

Figure 3-1 summarizes three steps: (1) identify a capability to move, (2) add code or a new implementation to a service, and (3) redirect calls so traffic reaches the new location. Before redirection, the new service may already be deployed but not released to users. This gives the team time to check deployment and operations, and to run implementations in parallel or compare them when useful. Once the new functionality is equivalent and trusted, move traffic; if something goes wrong, the old route provides a rollback point. Removing the monolith implementation after a successful migration is a separate step and need not happen at the same time. Because each slice moves separately, the team can pause or change direction after a step while retaining the value of the parts already migrated successfully.

*Microservices Patterns* describes three ways to shrink a monolith: build new features as services, split the presentation tier from the backend, or gradually extract business capabilities. In the second approach, the browser continues to call a presentation application, which calls a relatively coarse-grained API exposed by the backend. The two applications can be developed and deployed independently, so the UI team can iterate or run A/B tests without redeploying the backend. That API can also become a seam for services extracted later. But if the backend still contains the monolith’s business logic and data access, the result is two independently deployable applications, not separated internal capabilities; it is a transition step, not the destination.

A migration may take months or years. Choose a capability valuable enough to produce an early return, improve delivery speed, and keep the business engaged. If the remaining monolith no longer blocks important work, it can be reasonable to stop there; the goal is to remove the constraint that justified the migration, not to make the monolith disappear at any cost.

Keep the initial deployment infrastructure proportionate. The book treats an automated testing pipeline as essential; with only a few services, simple static service-discovery configuration may be enough. Wait for operational experience before investing in a more elaborate platform. This is a starting point, not a ceiling when routing, availability, or scale requirements call for more.

A new feature does not automatically need to become a service. If it is small or tightly coupled to existing code, extracting it can create many interprocess calls, add latency, and make consistency harder. It may be better to build it inside the monolith first, keep the code boundary clear, and extract it with related capabilities once the value is clearer. This slows monolith growth but does not extract existing features. Once a new service exists, an API Gateway can route new requests to it while old requests stay on the monolith; integration glue consists of adapters in both applications that let the service use behavior or data the monolith still owns. The book’s example reads customer-contract data over REST and receives Order domain events asynchronously. The gateway chooses a request destination; the glue lets the two sides collaborate. These roles are related but not interchangeable.

This approach fits when inbound calls can be intercepted and redirected, while other teams still change the monolith, or when the monolith is a vendor/COTS/SaaS product that cannot be changed deeply. Protocol matters: HTTP is often straightforward for a reverse proxy to understand and redirect; some RPC protocols are harder because a proxy must parse or transform calls. The more deeply the proxy must understand a protocol, the less attractive that option becomes.

Not every capability has a clear inbound seam. If functionality is called from inside the monolith, change those internal calls or use Branch by Abstraction. If it depends on state, plan data movement and rollback separately. Strangler is often useful because it makes limited changes to the old system and supports gradual migration, but data ownership, the call graph, and integration cost still matter.


The book also makes clear that strangler is not limited to a move to microservices. It can incrementally replatform or restructure an existing system. Examples the author recounts include a trading blotter, airline booking, rail ticketing, and a classified-ad portal; these are use cases, not proof that the pattern fits every system.

## 6. Separate deployment from the point when users begin using the feature

Deploy means the software has reached an environment. Release means traffic or users have begun using the feature. Those moments do not have to be the same. The new service can reach production so the team can check configuration, logging, access, and operational behavior while every call still goes to the monolith.

This period reduces risk because the team can validate the service in the real environment before handing work to it. It also creates a chance to test route and rollback configuration before they are needed. Returning 501 Not Implemented is only suitable when no production path sends real user requests to that service; it is not a response strategy for live user traffic.

## 7. Move an HTTP endpoint through a reverse proxy in three steps

Suppose the monolith receives Payroll requests over HTTP. First, put a proxy in front of the monolith but pass every request through unchanged. The proxy adds a network hop and a process to the path of every call, so let it run in pass-through mode for a while, add monitoring, establish a latency baseline, and confirm that the tool can route requests as expected. The author estimates that a good proxy and network may add only a few milliseconds; treat this as an expectation to verify, not a guarantee. If measurements are higher, stop and investigate before routing traffic through it. If a proxy already exists, try the routing rule early instead of discovering a limitation just before cutover.

Next, build the Payroll service and deploy it without sending traffic to it. Complete its behavior, data handling, and operational checks. Once the team has enough evidence, change the proxy to send Payroll calls to the service; other endpoints remain on the monolith. If the new path has a problem, the proxy rule or feature flag can send calls back to the old implementation. After the new path is stable and related data has been handled, remove the replaced code from the monolith.


Figures 3-5 through 3-8 make the order concrete. At first, the upstream caller reaches Payroll in the monolith (Figure 3-5); then a proxy is inserted but only passes requests through, without changing behavior (Figure 3-6). This checkpoint lets the team measure the added network hop, establish monitoring, and test redirection before the migration becomes urgent.

Figure 3-7 shows that the service can be deployed to production before its functionality is ready, returning `501 Not Implemented` for the corresponding requests. This is deployment, not release: the proxy has not sent real traffic to the service. Move the functionality over several releases; redirect only after the needed behavior works and has been verified. Figure 3-8 keeps the old Payroll implementation in the monolith as a way back. A proxy can also control a canary or support a parallel run, but neither technique resolves data ownership or side effects by itself.

## 8. Route according to the request contract; do not turn the proxy into a third application

Routing by a path such as /invoices is usually easier to identify than routing by a parameter hidden in a POST body. If the proxy must read and interpret a complicated payload, it can become harder to understand and test, and add latency. The author favors a dedicated proxy such as NGINX, which already supports widely used redirection mechanisms. He recounts that two proxies he wrote himself, in Java and Python, were inefficient and added significant lag; this is an experience-based warning about implementation and operating costs, not proof that every custom proxy will be slow. If custom behavior is needed, it can be added to a dedicated proxy—for example, with Lua in NGINX—instead of building an entire proxy from scratch.

For a SOAP-to-gRPC migration, a proxy can translate protocols, but a shared proxy may accumulate logic specific to many services and become a coordination point between teams. Another option is for the new service to temporarily expose both old and new endpoints, translating requests internally. A service mesh places a local proxy next to each service and uses a control plane to manage configuration, but it is still infrastructure to operate; do not add one just because a single service is being extracted.


Figure 3-9 demonstrates routing by resource: `/invoice/` continues to the monolith while `/payroll/` moves to the service. This is usually simpler than inspecting a POST-body parameter to identify the destination; the more payload a proxy must understand, the harder its routing rules are to verify.

Figures 3-10 and 3-11 emphasize that migration can be divided into smaller slices if moving all of Payroll is still too large, routing each part to the implementation that owns it. Architectural slices can accompany ordinary feature work; development does not have to stop for a large replatforming effort. Put architectural and feature changes in the same backlog so both can be delivered incrementally. The trade-off is that if both the new implementation and the monolith still need the same payroll data, they may have to share a database, preserving coupling and making data ownership harder. An HTTP proxy changes the request path; it does not split the data.

Figure 3-12 shows a proxy translating SOAP to gRPC for the new service while preserving SOAP calls to the monolith. This is possible, but it gives the proxy another protocol-translation responsibility.

## 9. Strangler is not limited to HTTP

In the Homegate example, the team detects a new file through the FTP server log and sends it through an adapter that calls a new REST API. Customers continue to upload files the old way during the transition. For queues, a content-based router can classify messages, but it adds a component to the request path and more “intelligence” to the network.

Another approach is to let the monolith and service read the same queue but process only selected message types. This requires simple filtering rules and a coordinated handover; overlapping selectors can process a message twice, while gaps can leave nobody processing it. For asynchronous request-response, the reply must also get back to the correct client. Strangler can work with batch files and other protocols, but each needs a suitable interception and routing method instead of assuming an HTTP proxy will always apply.


HTTP is often convenient because requests can be intercepted and transparently redirected at a proxy. Some RPC protocols are harder: if the proxy cannot recognize the operation, it must understand or transform the protocol before routing. Do not assume all protocols are equally redirectable.


A service mesh places proxies beside service instances instead of routing everything through one shared, smart proxy. Each instance communicates through its own local proxy, while a control plane configures and observes those proxies. Square used a mesh during its move from homegrown RPC to gRPC to reduce changes in individual services. Because its architecture was specific, Square had to build a mesh suited to its needs and used Envoy as the proxy rather than simply adopting an off-the-shelf solution. This avoids one shared proxy point but adds infrastructure to deploy and operate. At the time of writing, the author considered mesh tooling still in flux and advised waiting if possible; that is a publication-era observation, not an assessment of products today.

In the Homegate example, customers continued to upload listings through FTP while the monolith imported files in batches. The team watched the FTP server log for new files, sent them through an adapter that converted them into requests to a new REST Listings service, and kept the old FTP path operating during the transition. Customers did not need to change how they uploaded; the new service could publish data faster. Both upload mechanisms remained available for a time so the team could verify that they worked, similar to a parallel run.

For a queue, a **content-based router** can receive all messages, classify them, and send the type being extracted to a service. This limits monolith changes, but may add a queue, latency, and an operating component; it also moves business-aware routing into a “smart pipe.” As the number of consumer types grows, a router may be easier to manage than many separate selector rules, but it still adds complexity.

Alternatively, the monolith and service can read the same queue and use selectors to process their own message types. This avoids a separate router, but requires broker support for shared subscriptions. Cutover requires two coordinated changes: stop the monolith from reading the messages being moved, then have the service consume them; rollback also requires a coordinated pair of changes. Overlapping selectors can process messages twice, while gaps can leave nobody processing them. Coordination becomes harder as consumer count and rule complexity grow, so the book favors this option when there are few consumers and simple filters.

For asynchronous request-response, filtering the request is not enough: the reply must return to the original client. With batch files, the team can intercept a file, extract the records to move, remove them, then pass the remainder to the old system; this is possible but more complex than redirecting HTTP. Each protocol needs its own interception, routing, and reply strategy.

## 10. The old and new interfaces can be composed by page or by widget

UI composition uses the interface as a rollout boundary. **Page composition** moves a whole page or channel to a new system; **widget composition** inserts only part of a new interface into an old page. Both let a team migrate the experience in stages instead of replacing an entire website at once, but they need a way to combine content and clear ownership for each part.

In the *Guardian* example, the team moved from an old CMS to a custom Java platform while introducing a new visual design. It rolled out by vertical: Travel went first, followed by other areas; within each vertical the work was split into smaller chunks. Readers could see the old or new design depending on the page they opened, so the team also redirected old links when URLs changed. When the Guardian later changed technology again, it used its Fastly CDN to implement routing rules, effectively using the CDN as an edge proxy. Footnote 3 says the original Java platform lasted almost ten years before it was fully replaced; one regular reader did not even notice the transitions. This illustrates how gradual migration can be unobtrusive to users, not a promise that every platform change will be invisible or take that long.

Page composition fits REA Group, where Commercial and Residential teams owned their listing channels end to end. Each team controlled its own experience and could use different branding. In this case, moving pages or channels aligned with team ownership instead of splitting the interface into arbitrary widgets.

Widget composition makes the migration step smaller. The Guardian started with a low-risk Travel widget that showed the top 10 destinations from the new system and inserted it into old Travel pages. Figure 3-19 uses Edge-Side Includes (ESI): the old CMS returns a template with an include directive, Apache fetches the widget from the new CMS, then assembles the complete page. This lets a team release one new part early without necessarily breaking the whole site when that part fails.

ESI composes on the server; today, browsers can load independent widgets using several techniques. If one widget or its backing service fails, the other parts can still render, providing partial degradation instead of taking down the whole page. The trade-off is that the client must handle multiple requests, loading state, and data sharing between parts.

Orbiz shows why ownership matters. Initially, one large Content Orchestration service served Search, Editorial, Booking, and other UI modules; teams had to coordinate changes in the same system, delaying releases. They migrated one module at a time to a backing service. Because the UI was already divided into visible modules with clear ownership, the orchestration service could keep serving parts that had not moved and delegate migrated parts to their new services (Figures 3-20 and 3-21). Not every interface has boundaries this clear.

Mobile adds release constraints. Android and iOS allow the UI to be divided into components, but native changes usually need a new build, app-store review, and a user update. Changes configured or rendered on the server—such as an embedded web view or a declarative UI model—can reach devices sooner. The book describes Spotify as an example of component-oriented UI and server-defined layout; this is the book’s architecture example, not a claim that every app can bypass native release processes.

Micro frontends are one way to divide a web UI into independently developed parts, but composing a single-page application that combines frameworks such as Vue and React still requires dependency, contract, and data-sharing decisions. Web Components aimed to provide a common component standard; at the time the book was written, browser support remained an obstacle. UI composition is useful for replatforming verticals when new parts can be inserted safely; traditional websites are often simpler than SPAs, where composition adds complexity.

## 11. The existing contract includes the behavior and data current callers rely on

A contract is more than a URL. Callers may depend on status codes, response schemas, processing order, currency rules, event timing, permissions, or side effects such as sending email. When routing to the new implementation, preserve observable behavior if the goal is to replace the implementation without changing the experience.

If migration and behavior changes happen together, rollback may reintroduce an old bug or remove a new feature. The team can delay behavior changes until migration is complete, or prepare corresponding changes in both paths and accept a more complicated rollback. Smaller migration steps reduce the pressure to add features before the move is finished.


Rollback is straightforward only while the old and new implementations remain behaviorally equivalent. If the new service has a bug fix that the monolith lacks, routing back can restore the old defect. If the service has a feature the monolith does not, rollback can remove that feature. Changing behavior while moving a capability therefore makes the rollback point harder to use.

A team can defer features and bug fixes until migration is complete, or update both implementations and accept the extra work of testing and keeping them aligned. But a long migration makes a feature freeze difficult to sustain because requests for change do not stop. Smaller migration steps shorten the period of risk and reduce pressure to slip new behavior into a step that has not finished.

## 12. Use Branch by Abstraction when the call cannot be intercepted at the system edge

If many modules call Notifications from inside the monolith, an external proxy cannot see each call. Branch by Abstraction places an interface or facade around the behavior to be replaced. Callers move to the abstraction one at a time but initially keep using the old implementation, so the first change does not alter behavior.

This lets the team integrate on the mainline instead of keeping a long-lived source branch and merging one large batch later. The author cites the 2017 State of DevOps report, which associates trunk-based development and short-lived branches with higher IT-team performance; it supports frequent integration as an argument, not a guarantee that one branching style alone creates high performance. The first three steps are: (1) create an abstraction—use Extract Interface if the code structure permits it, otherwise trace the call sites; (2) move callers to the abstraction incrementally without changing behavior; and (3) add a new implementation that calls the service but leave it inactive. Figure 3-22 shows the abstraction; Figures 3-23–3-24 show callers moving to it and the service-calling implementation being added while still inactive. Because the new implementation is not selected yet, the team can deploy an unfinished service to production and check it in situ without routing user traffic through its incomplete functionality. Integrating the work on the mainline early also helps the team find problems while the change is small. The book gives GoCD as an example: it moved its persistence layer from iBatis to Hibernate over several months while the application continued to ship twice a week. A long migration did not require the team to stop integrating and releasing.

Once the new implementation works correctly, switch the abstraction to use it. A configuration switch or feature flag makes it possible to restore the old implementation quickly if a problem appears; Figures 3-25–3-26 show how the implementation can be changed without editing code. During clean-up, remove the old implementation when no callers need it and delete feature flags that are no longer useful. Figure 3-28 shows that the abstraction itself can also be removed, but this is optional: if the interface makes the code easier to understand and costs little to keep, it can remain. The book presents this as the clean-up phase and labels the illustrations as steps 6–7 (Figures 3-27–3-28).

Branch by Abstraction fits changes that take time when a team wants to keep integrating continuously and disrupt colleagues less than a long-lived branch would. The author considers it preferable to long-lived branches in most situations. For a microservices migration, he would usually try the simpler Strangler Fig pattern first; but if the call to change is deep inside the monolith—as with Notifications—intercepting it at the system edge is not enough. This pattern requires the ability to change the old code; if that is impossible, choose another approach.

## 13. Automatic fallback can hide failures and leave data inconsistent

A variation that calls the new implementation first and falls back to the old one on failure seems to recover quickly. But if both implementations have state, both may be active; one request may reach the new service and the next may fall back to the monolith after a failure. If one path has written data, the other path must see the corresponding state. The team therefore has to keep both implementations consistent and account for side effects that could be repeated. Figure 3-29 shows the new implementation as primary and the old implementation as the fallback only when the primary fails.

Automatic fallback therefore does not replace ownership, idempotency, and reconciliation design. A clear routing flag is often easier to reason about during migration. If fallback occurs on each request, the team must know exactly which request committed, which timed out with an unknown result, and whether retrying on the other implementation could perform the side effect twice.

## 14. Parallel run calls both implementations, but only one may decide the result

Parallel run sends the same input to the old and new implementations for comparison. At first, usually only the old implementation remains the system of record; the new result is recorded for verification and does not update business state on its own. Because both run, checks should cover more than matching answers: inspect latency, timeouts, and failure rate. A network boundary can also delay or lose requests during timeouts or partitions, so verify that the new service completes within an acceptable time and failure rate. Operationally, this is safest for calculations or flows whose side effects can be controlled; if both implementations send email, create orders, or charge money, prevent those actions from happening twice.

The credit-derivative pricing example shows how to proceed when an incorrect result could cause serious harm. The bank sent each pricing request to both systems; the old system remained authoritative while a daily batch compared the two result sets outside the request path (Figure 3-30). The results were presented in a spreadsheet so experts could examine each difference. Some discrepancies came from defects in the old system, so the team had to work from first principles rather than assume the old answer was always correct. After a month, the team switched the system of record to the new system; it kept the old system for several more months to audit earlier calculations.

Homegate used the pattern to migrate listing imports. One customer FTP upload triggered both the new importer and the monolith; the team compared the new listings with the old results. Once the two behaved equivalently, it disabled the monolith’s importer. This illustrates how one side can remain authoritative during comparison and the old path can be removed after evidence supports the change.

## 15. A Spy protects side effects; N-version programming has a different goal

Comparing two results does not mean repeating a side effect. If both implementations send an email, a customer may receive it twice. In the Notifications example, place a Spy at the low-level code that actually sends email: the new service is still called over the network, but the Spy records which email would have been sent instead of sending it (Figure 3-31). The team can compare behavior without duplicating the side effect.

Do not replace the entire call to the new service with a Spy. That would stop testing real network latency, timeouts, and connection failures. If a Spy runs in a separate process, verifying it inside the original request can require extra APIs and work; it may be better to record interactions and compare them out of band, perhaps in a daily batch. The more functionality a Spy replaces, the less real behavior is tested.

The book describes Scientist as a Ruby library that runs two code paths and captures information about the new implementation; the author says he had not used it himself. At the time, he also mentions ports for Java, .NET, Python, and Node.js. This reflects the book’s publication period, not a claim about the library’s current state.

N-version programming keeps multiple implementations alive to improve fault tolerance: the same signal goes to several versions and a quorum selects a result. The distinct implementations remain in service; the goal is to reduce the impact of a defect in one version, not to migrate to a microservice and then remove the monolith. Footnote 7 cites Limin Chen and Algirdas Avizienis, “N-Version Programming: A Fault-Tolerance Approach to Reliability of Software Operation,” presented at the Twenty-Fifth International Symposium on Fault-Tolerant Computing (1995).

## 16. Distinguish parallel run, dark launch, and canary

All three techniques help verify a change under controlled exposure, but they route requests differently. A parallel run calls both old and new implementations with the same input and compares results. A canary sends a subset of real requests or users to the new implementation; if a problem occurs, fewer users are affected. A dark launch deploys new functionality while keeping it invisible to users; a parallel run can implement a dark launch because the new output is observed rather than shown.

They are forms of progressive delivery: control how a change reaches users so the team can learn from production while limiting the impact of failure. A parallel run is rarely trivial and adds execution and comparison costs, so reserve it for high-risk changes. The author says he used it only once or twice, but found it very useful in those cases; this is his experience, not a requirement for every migration.

## 17. A decorating collaborator reacts after a call without changing the monolith

If the monolith cannot be changed but a team wants behavior triggered by its result, a proxy can let the existing call complete and then call another service. MusicCorp uses loyalty points as an example: after the proxy sees a successful order response, it calls Loyalty and forwards the response to the caller (Figure 3-32). The proxy now knows part of the business behavior and becomes “smarter”; if more logic accumulates there, it can turn into another technical monolith.

This works best when the request and response already contain the needed information. If points depend on the order value but neither message includes it, Loyalty has to call back to the monolith to look it up (Figure 3-33). That adds load and a circular dependency. If possible, change the monolith to return the needed data when the order completes; otherwise, consider another technique instead of making the proxy increasingly complex.

Kept simple, a Decorating Collaborator can be less coupled than CDC because it uses the request and response already passing through the proxy. The more data it has to infer or fetch from other systems, the more tangled it becomes. If the messages do not carry enough information, the author recommends thinking carefully before choosing this pattern.

## 18. CDC captures database changes when business calls cannot be intercepted

Change Data Capture reacts to changes written to a datastore instead of trying to intercept calls into the application. The capture mechanism is therefore coupled to the monolith’s datastore—an unavoidable coupling for this pattern. It can help when the application code cannot be changed or when behavior must follow a committed data change.

MusicCorp wants to print a loyalty card when a customer enrolls. The monolith’s response only confirms enrollment and does not include enough information to print the card. CDC can detect the new LoyaltyAccount record and ask a printing service to create the card; because printing fits batch processing, requests can be collected in a message broker (Figures 3-34–3-35).

A database trigger is one implementation: it runs on an INSERT into LoyaltyAccount and calls the card-printing service (Figure 3-36). A trigger lives inside the database like a stored procedure; some systems also allow calls to web services or Java. In return, logic is hidden inside the database and must be installed and change-managed with it. One or two triggers may be acceptable, but a system built on many of them becomes hard to trace and can turn into a baroque structure. Use triggers sparingly.

Another option is a transaction-log poller. The database records changes in a transaction log; a separate process reads the log instead of querying the primary database. Only committed transactions appear, so changes from rolled-back transactions are not emitted. Tooling must understand the database-specific log format, so availability depends on the database and its ecosystem. Some tools support replication; others map changes to broker messages, which is useful for asynchronous services. Running the poller from a replica of the transaction log can reduce contention and coupling with the primary database (Figure 3-37).

A batch delta copier is simpler: on a schedule, perhaps using cron, it scans the database for changed data and copies it to a destination. The hard part is identifying exactly which rows changed since the last run. Database metadata may show that a table changed without identifying its rows; adding timestamps to every row also takes work. Transaction-log-based CDC often identifies changes more cleanly, but requires deeper database knowledge and tooling.

CDC is a useful general-purpose pattern when data must be replicated. For migration, it fits when a team must react to a change but cannot intercept calls at the perimeter with a strangler/decorator and cannot change the monolith’s code. Still, the author recommends minimizing its use: triggers can grow into hard-to-manage logic, while transaction-log tooling can add significant complexity. Choose the simplest method that meets the required latency, reliability, and operating needs.

## 19. Map database constraints as well as packages

Figure 5-1 starts by placing the Catalog, Warehouse, Finance, and Recommendation repositories in separate packages even though they still access one database. Keeping ORM mappings close to each context’s code helps trace behavior to the tables it uses. A package diagram does not show every database relationship: a foreign key may join tables from different packages. Inspect ORM mappings and schema diagrams; a tool such as SchemaSpy can help find those constraints. The goal is not to split every table immediately, but to understand what will change when areas become separate services. The same kind of coupling can exist in NoSQL: the absence of foreign keys does not make two data areas independent if their code still relies on shared structure, lifecycle, or update behavior.

A new service can query an API owned by the data’s service, keep a replica for reads, or temporarily share a database. Each choice changes latency, availability when a dependency fails, consistency, and coupling. Choose boundaries based on those real trade-offs, not only on a deployment diagram.

## 20. Removing a foreign key moves the invariant somewhere else

In MusicCorp, Catalog owns line items while Finance owns the ledger. In Figure 5-2, a Finance report needs to combine ledger data with an item’s name and price, but the database also has a foreign key joining the tables. If Finance reads the line-item table directly, the two contexts depend on each other’s schema. First, the Catalog package can expose an internal API that Finance calls; when they become separate services, the same boundary becomes a network call. The report may then read the ledger and call Catalog separately instead of performing one database join, as Figure 5-3 shows.

Once the foreign key is removed, the database no longer prevents a record from referring to a missing SKU. That invariant must move into a business rule or the data owner's API. There is also a product question: if Catalog deletes an item while an old order still refers to its ID, what should the interface show and how should history be reported? The system might retain a name-and-price snapshot from the sale, prohibit physical deletion, mark the item as discontinued, or apply another policy; technology cannot choose this behavior for the business. Replacing a join with two reads may also increase latency, so measure the load and agree on the requirement before choosing an approach.

## 21. Shared static data does not always need a service

Country codes are small, relatively stable, and needed by many contexts. The team can copy the table into each package, but then needs a way to update the copies consistently. If one copy gains the imaginary country Newmantopia while another has not been updated, the system can return different results. Another option is to put the list in a configuration file, property, or enum so changes are released with the application rather than through a shared database; this still needs a clear update process.

A dedicated service is worth considering only in the rarer case where the data's volume, complexity, rules, or ownership needs justify a separate API and operating cost. For a small static country-code list, configuration or code is usually simpler. There is no single default choice for all shared data; choose storage based on its actual change rate and responsibility.

## 22. A shared Customer table may hide a bounded context

In the book’s example, Finance records customer payments and refunds; Warehouse records whether an order has been dispatched or received; the website wants to show all of this on one customer account page. MusicCorp stores those details in a generic Customer table. The fact that both contexts write to one table does not prove they share one Customer concept: the table may combine different attributes simply because the code originally lived together. Separate the meaning and fields each context uses, then determine who actually owns the Customer concept.

Figure 5-5 shows Finance and Warehouse sharing the Customer table; Figure 5-6 makes the hidden concept a Customer package that the other packages call through an API. This can be an intermediate step before Customer becomes its own service. First verify that Customer has its own rules and owner rather than being only a convenient place to collect data for the website.

A generic Item table can mix the name and price owned by Catalog with stock levels owned by Warehouse. Figure 5-7 shows both contexts using the table; Figure 5-8 separates it into CatalogEntry and StockList so each piece of data has a clearer owner.

## 23. A schema can be split before the process

Figure 5-9 suggests three steps: one shared schema; separate schemas while the code remains in one monolith; then separate services and schemas. Taking the middle step first lets the team test data access and adjust the schemas while it can still change or reverse the move without affecting other service consumers.

Moving tables into separate schemas exposes queries that cross the new boundary. An operation that was one SELECT or local transaction may require several reads and an in-memory join. Latency may increase, and the transaction boundary has changed; measure and address both effects before splitting the process.

Once the code areas use separate schemas through clear interfaces, moving them into separate processes has fewer surprises. A useful order is to find code areas, inspect their schemas, separate data access, and then move the process. The order may differ, but the team should know which risk is moving where.


Figure 3-11 is a transitional example: both the Payroll service and the Payroll code remaining in the monolith need the same data. Splitting the process first may require both sides to keep seeing shared data, preserving coupling to its schema and write paths. Separate the work of moving an endpoint, transferring data ownership, and changing transactions; completing one does not complete the others.

## 24. A service boundary is also a transaction boundary

Transactions group changes into one unit: either all changes commit, or none do. In the MusicCorp example, creating an order and recording a picking instruction for Warehouse are initially inside one transaction in one database (Figure 5-10). Once the order and picking data move to separate schemas, the operation spans two local transactions (Figure 5-11); if the order insert succeeds but the picking insert fails, an order exists without instructions for preparing it.

Transactions are commonly discussed with databases, but some message brokers also support transactional message sends and receives. Even so, when an operation changes multiple datastores, the old transaction boundary does not automatically extend across them. Splitting a service forces the team to state the business invariant and choose a way to preserve it instead of relying implicitly on one shared transaction.

## 25. Accept retries only when the operation is safe to repeat

One option is to commit the order, place the picking write in a queue or log, and retry it later. When the system eventually converges, this is eventual consistency: a period of inconsistent data is accepted in exchange for avoiding one transaction across services. This fits only if retry can complete the operation and the pending state is monitored.

A retry is not automatically safe. The team must know whether a duplicate request creates two picking records or charges a card twice; idempotency and operation state must have specific meanings. If users must observe the operation as entirely successful or entirely failed, another policy may be needed.

## 26. Compensate when a later step must undo an earlier committed action

If the order has committed but the picking write cannot finish, the system can reject the whole request with a compensation, for example by deleting or canceling the order and reporting failure to the UI. The exact action depends on the business. Compensation is a new transaction with its own logic; it is not a physical rollback of an already committed transaction.

Compensation can fail too. The system may need to retry it or let an automated task or operator find and repair an order without a picking record. Identify which service owns operation state, which status users can see, and who repairs incomplete work. When an operation has many steps, compensation cases grow quickly; include them in the design and operating process.

## 27. Distributed transactions preserve atomicity through coordination, at a cost

Two-phase commit (2PC) uses a coordinator to manage several participants. In the prepare/voting phase, each participant says whether its local transaction can commit. If all vote yes, the coordinator issues commit; a single no is enough to request abort. A participant that voted yes must retain its state and related resources until it receives the next decision. If the coordinator fails or a participant becomes unreachable at the wrong moment, the transaction can block; held locks and waiting time reduce throughput. The protocol also assumes a participant that voted yes will eventually be able to commit, so it does not remove every failure.

2PC can fit when cross-database atomicity is a real requirement and the platform provides a supported implementation. The book names Java’s Transaction API as one stack-specific way for a database and message queue to participate in a transaction; that is not a guarantee available in every technology. But 2PC does not make distributed transactions cheap, always available, or easy to scale; waiting participants retain resources and locks. Avoid writing your own protocol because handling every crash and recovery order is difficult; research it carefully and prefer an existing implementation. First ask whether the business really needs one transaction across the boundary. If strong consistency is essential, try to keep the related data inside one boundary. If the workflow must span boundaries, model the business transaction explicitly—for example, an InProcessOrder can own monitoring, exception handling, retries, recovery, and compensation—instead of scattering decisions across callers. Every option adds complexity: eventual consistency can be harder to reason about and may need repair behavior, so weigh that against its simpler build and scaling characteristics.

## 28. Reporting can use replicas, APIs, or a data pipeline

Reporting users are users of the system too. When the architecture changes, do not assume they must abandon their current process; first find a way to meet the need they have today, then change it in stages. Finance, for example, may need to enrich a ledger with Catalog descriptions; an analyst may need to combine purchase history with profiles of high-value customers.

When the data is still in one relational database, SQL joins make it easy to combine these areas. Figure 5-12 shows the application reading and writing to the primary while a reporting system reads from a replica to reduce query load on the primary; the diagram shows periodic synchronization, so the team must decide whether that lag is acceptable for its reports. The replica still has the same schema: that schema becomes an API shared by the application and reports, so changes need coordination. A layout suited to everyday transactions may not suit large aggregate queries. Some databases let the reporting replica use a different backend—for example, the book mentions a MySQL engine without transaction-management overhead—but the team still cannot freely redesign the data only for reports if that change would affect the running application. The result can be a schema that is good for one side and poor for the other, or a compromise that serves neither well.

Being tied to one database also limits technology choices. The book’s examples include Neo4j for graph data, MongoDB for documents, and a column-oriented database such as Cassandra for high-volume reporting. These illustrate workloads to evaluate; they are not instructions to switch products. If source data already lives in several systems, it need not all be forced into one shared relational schema. Choose based on report queries, data volume, freshness, and the tools reporting users operate; later sections explain service calls and pipelines separately.

## 29. A data pump should be versioned and operated with the data it reads

A data pump reads a service database and pushes the required subset into a reporting database on a schedule or in a batch. A separate program reading a database usually creates coupling, so this is a controlled exception for reporting; it does not mean every consumer should access an internal schema. The service-owning team should build and operate the pump because it understands the source schema and owns the mapping to the reporting schema. The book recommends version-controlling the pump with the service, building it as an additional artifact in the service build, and deploying both together. That lets the team coordinate source-schema changes with the reader while keeping schema access under the service owner's control.

In the book’s example, the reporting database has a schema for each service and uses materialized views to form an aggregate shape for reporting tools. This can work well, but it moves more integration logic into the database and depends on the engine; the reporting schema still needs contract management. Another project pushed JSON to S3 and planned to move to a cube that could work with tools such as Excel or Tableau. Choose the destination based on queries, freshness, and consumer tools; one shared relational reporting schema is not always the right fit.

## 30. An event pump trades freshness for event and mapping requirements

If a service already emits suitable state-change events, a subscriber can update the reporting store from deltas. This avoids direct dependence on internal tables, and data may arrive earlier than with a batch. The subscriber can also be managed by another team as long as the event contract does not force the source service to change every time the reporting schema changes.

An event pump only works when events contain enough information and the volume is appropriate. With a checkpoint for processed events, a consumer can apply new deltas instead of reloading the full data set; it must still coordinate the initial snapshot with the starting event position so changes are neither missed nor applied twice. This reduces coupling to internal tables and can deliver updates sooner than a batch, but is often less suitable than a data pump for very large volumes. A large historical load may fit a snapshot or backup dump better than emitting billions of events as if every change had just happened.

## 31. Choose extraction order by benefit, dependency, and reversibility

Spend a few weeks sketching a destination architecture and possible services, but treat it as a direction that can change as the team learns from real extractions. Another option is to freeze monolith development and extract services only when needs arise. That forces migration forward, but short-term requests can lead to expensive work on stable areas with little long-term benefit.

With a planned approach, rank modules by expected benefit. A service may deserve priority if it accelerates an area that will change substantially, addresses an evidenced performance/scaling/reliability problem, or enables another extraction. Put refactoring work in the backlog by expected benefit, then reconsider feature work versus extraction during each sprint. This keeps decisions aligned with business needs and new evidence instead of treating the initial architecture diagram as fixed.

Extracting a service also splits one ACID transaction into several local transactions. Sagas use a sequence of local transactions, compensation, and countermeasures; the monolith may need states such as APPROVAL_PENDING or rollback logic. If extraction requires changing dozens of existing code paths to support a saga, change the order: make a monolith transaction the pivot, move compensatable or retriable work to the new service, or move the boundary.

## 32. An API facade keeps callers from knowing which IPC mechanism is used

Integration glue is code in both the monolith and the service: inbound/outbound adapters, REST clients, controllers, publishers, or subscribers. Domain logic should invoke an API in its business language, such as `CustomerContactInfoRepository` for a read or `DeliveryService.schedule` for an operation. The adapter decides whether the call uses REST, gRPC, or a message.

In the FTGO example, `Delayed Delivery Service` only needs a way to retrieve customer contact information, so its repository invokes a REST API provided by the monolith. For scheduling, rescheduling, or canceling a delivery, an interface such as `DeliveryService` expresses the operation better than a repository: it is a business command, not a data query. Domain logic therefore does not need to know whether the request uses synchronous REST/gRPC or becomes a message.

A facade simplifies the interface between a caller and a set of behaviors; an API gateway routes requests to the appropriate system; a proxy forwards or transforms traffic; an ACL translates semantics between domains. They may all appear together but do not replace one another. A clean-looking endpoint still does not solve ownership or transaction concerns if both sides keep writing the same state.

Extracting a capability can split one monolith ACID transaction into multiple local transactions. The service and monolith still need to preserve consistency for the business process; a saga may be necessary, and that complexity can change the extraction order. The two sides can collaborate through REST, messaging, or multiple IPC mechanisms suited to each flow. Integration glue hides the transport from domain logic, but does not itself guarantee consistency or data ownership.

## 33. Choose reads and writes based on volume and consistency needs

A query API is simple but synchronous: the caller waits for the provider, request count grows with the records, and availability depends on the network path. For a small, infrequent query such as contact information, calling an API is usually reasonable. For all open Orders or courier state, repeatedly fetching the data may be too costly; a local replica updated from events can make queries efficient but adds synchronization work.

Figure 13.10 in *Microservices Patterns* shows another option: a service keeps a local projection and updates it when it receives domain events from the monolith. `CustomerContactInfoRepository` reads from this replica instead of calling the API for every query. This avoids repeated synchronous calls and lets the team shape data for its queries, but it must maintain the subscriber, mapping, and replica; the monolith also needs a way to publish changes. A replica is a read model; it does not transfer authority over the data to the new service.

Distinguish a small dashboard from a large historical report. A dashboard that counts orders from the last 15 minutes may be fine with direct API calls. A 24-month customer-behavior report, however, may need large volumes from Customer and Finance; historical records can still change, so an unsynchronized local copy can make the report inaccurate. If a service only looks up one customer ID at a time, looping over every customer is both slow and a source of load on that service. Caching may help less than expected because reports often touch the long tail of rarely requested data, producing many cache misses. Reporting tools may also expect SQL for straightforward integration.

Batch APIs can reduce the call count by accepting a list of IDs or allowing pagination through the full data set. The book also describes an asynchronous batch-export example: the caller POSTs to create a BatchCustomerExport resource; the service returns 202 Accepted when it has accepted the request, and the caller polls that resource until it sees 201 Created, then fetches a CSV from a shared location. These status codes describe the book’s example, not a mandatory HTTP contract. The author also cautions that this approach may be less attractive for reporting when a simpler, more scalable pipeline can meet the need.

For updates, transactional messaging helps coordinate the requestor’s database commit with a message in the scenarios described in the book; a more complex workflow may need a saga. Choose based on the consistency requirement and the failures that can occur. Do not replicate data merely to avoid a small API call, and do not call the API continuously as if replication had no cost.

## 34. An ACL translates models in every direction, including incoming messages

The existing system may call a concept Order when the new service only needs Delivery. An anti-corruption layer maps names, fields, enums, states, units, and meanings between the two ubiquitous languages. It prevents the new service from adopting the old model simply because of an integration.

An ACL does not have to be a large framework. It can be an adapter and mapper at the REST or message boundary, as long as the translation is visible, testable, and near the side it protects. Both the monolith calling a service and a service event handler may need an ACL. In the FTGO example, an adapter in `Delayed Delivery Service` translates the customer-information response and the monolith's `Order` event into the service's model; in the other direction, an adapter in the monolith maps delivery-operation parameters into a call or message the service understands. Translation may include state values, not only class or field names. Renaming JSON fields without checking whether the states mean the same thing translates syntax, not the domain.

## 35. To publish business events from a monolith, choose a point with enough meaning

Adding publish calls at every place that updates an entity can produce rich events, but it may be hard to find every code path; stored procedures may be outside that path. Tailing a transaction log or polling the database reduces changes to application code, but often reveals a changed row or table rather than the business event that occurred. A change to an `Order` row, for example, may not tell a consumer whether the order was accepted, canceled, or merely had an unrelated field changed; the consumer needs business meaning to update its own state correctly.

If the monolith has no suitable broker client, a helper process can consume events and update the database through an adapter; the monolith can also register handlers for events published by a service. Whatever the approach, coordinate the event with the source change's commit, and handle duplicates, ordering/version, and initial replica load. A consumer should not assume exactly-once delivery or ordering merely because a diagram shows events in sequence.

## 36. Data bridges and sagas can change the migration order

Before Kitchen Service is extracted, the FTGO monolith performs order creation in one ACID transaction: it validates the details, verifies that the consumer may order, authorizes the card, and creates the Order. Once the workflow crosses owners, the steps become a sequence of local transactions:

1. The monolith creates an Order in `APPROVAL_PENDING` and verifies that the consumer may order.
2. Kitchen Service validates the details and creates a Ticket in `CREATE_PENDING`.
3. The monolith authorizes the card and changes the Order to `APPROVED`.
4. Kitchen Service changes the Ticket to `AWAITING_ACCEPTANCE`.

If Ticket creation fails after the Order has committed, the first step needs compensation to bring the Order to an acceptable business state. `APPROVAL_PENDING` is a semantic lock: it shows that the workflow is still in progress so other code does not treat the Order as approved. Adding this state may require changes to many monolith commands and code paths that read or update Order, increasing cost and testing risk.

The extraction order can change the saga. If a monolith transaction is made the pivot—the point of no return after which the workflow must complete—later steps can be designed to retry until they succeed; complex compensation can then live in the new services instead of forcing the monolith to support rollback for every step. As Consumer Service and Kitchen Service are extracted, the transaction sequence changes again. This is a workflow-specific decision: identify which steps can fail, which can be compensated, and which transaction can safely serve as the pivot. There is no extraction order that fits every business process.

Pages 482–483 make this concrete by extracting Order Service, then Consumer Service, then Kitchen Service. When Order Service creates an Order in `APPROVAL_PENDING`, the monolith can keep the consumer check, order validation, Ticket creation, and card authorization in its pivot transaction; Order Service then changes the Order to `APPROVED`. Extracting Consumer Service moves the eligibility check into that service. When Kitchen Service is extracted, it validates the order and creates a Ticket in `PENDING`; the monolith still authorizes the card as the pivot, while Order Service and Kitchen Service own the compensatable transactions. This ordering avoids broad compensation support in the monolith, but the saga remains: the workflow still crosses local transactions and owners. The book continues by extracting Accounting Service to authorize the card; `createOrder` then creates a pending Order, checks consumer eligibility, creates a pending Ticket, authorizes the card in Accounting, approves the Ticket in Kitchen, and finally approves the Order. Each extraction moves responsibility and changes which transaction can be compensated. The lesson is to sequence seams around the workflow so the monolith needs fewer disruptive changes, not to follow one fixed extraction order in every system.

## 37. Old identity and new tokens can coexist during a transition

The monolith passes identity through an in-process session, while new services usually expect a JWT in the `Authorization` header. Replacing the login flow and every consumer at once would make the migration too broad. In Figure 13.13, FTGO keeps the old session and adds a transition path:

1. The browser sends credentials through the API Gateway to the monolith.
2. The login handler authenticates the user, keeps the old session, and returns two cookies: `JSESSIONID` for the monolith and `USERINFO`, which contains a JWT with the user ID and roles.
3. The browser sends both cookies on later requests. The gateway still routes old requests to the monolith; when calling a service, it validates `USERINFO`, maps the identity into an `Authorization` header, and forwards the request.
4. The service validates the token and reads the user ID/roles needed for the operation.

A small login-handler change therefore lets services receive identity without extracting all login/user-management functionality first. The `USERINFO` cookie is part of this migration example, not a complete security design.

This is a transition pattern for a specific architecture, not a general security recommendation. A real design must validate signature, issuer, audience, expiry, and permissions, and protect the cookie; data sent by the client must not be trusted. See [service identity and security](/en/notes/system-design/service-security-identity-and-secrets/) for a fuller policy design.

## 38. Example: build a Delayed Delivery Service for a new capability

FTGO needs to handle orders that arrive late or cannot be delivered. Its current delivery schedule uses a primitive algorithm; a better scheduler will not be ready for several months. In the meantime, the system can apologize proactively and sometimes compensate the customer before they complain. The new capability has four responsibilities:

1. Notify a customer when an order is unlikely to arrive on time.
2. Notify a customer when the restaurant will close before a courier can pick up the order.
3. Notify customer support so they can act proactively, for example by offering compensation.
4. Track delivery statistics.

Adding this code to the monolith would force the team to develop and test in the same codebase that is already slowing them down, while making the monolith larger. The book implements the new capability in Delayed Order Service, separate from the monolith codebase to speed development, testing, and deployment while allowing a suitable technology stack. This stops the monolith from growing, but it does not make existing delivery features inside the monolith easier to change.

The gateway and integration glue have different jobs. The gateway routes new requests to the service and old requests to the monolith. Integration glue lets the two sides call behavior or read data that the other still owns; it does not have to be a separate service in the middle. In Figure 13.14, the API Gateway routes the `GetDelayedOrders()` query to Delayed Order Service; the query returns orders that are late or may not be delivered. Integration glue connects the service to data still owned by the monolith through adapters on both sides; it does not have to be a separate intermediary service. Communication can be synchronous through REST or asynchronous through domain events; choose based on whether the caller needs an immediate answer or can react to a change later.

Figure 13.15 shows two different read paths. Customer contact information is needed rarely, so `CustomerContactInfoRepository`, through `CustomerContactInfoProxy`, calls the monolith’s `getCustomerContactInfo()` REST endpoint when needed; the low volume and frequency make this a good fit. By contrast, the service frequently filters all open Orders and Restaurant opening hours, so the monolith publishes Order/Restaurant events and a subscriber updates a local projection. The projection stores only the fields needed for those queries; the service does not become the write owner of Order or Restaurant.

In Figure 13.14, Delayed Order Service’s model includes `DelayedOrderNotification`, `Order`, `Restaurant`, and `OpeningHours`. A timer invokes the core `DelayedDeliveryService` to find orders that may be late; the service owns the notification records it creates, while Order and Restaurant are replicated read data from the monolith. When it detects a delay, it asks Notification Service to send an apology and creates a CRM case for follow-up.

The monolith can add domain-event publication to the application paths that update Order/Restaurant, or use transaction-log tailing to send changes to the service database. The book notes that either approach works for this example because the goal is to synchronize two databases; domain events are more useful when a consumer needs the business decision, while log records may reveal only a row or table change. The service’s event handler translates each change into its bounded context and updates the replica. The copy makes local queries more efficient and avoids repeatedly transferring large datasets, but requires a change-capture path, initial loading, subscriber operations, and lag monitoring.

A feature that is too small or tightly coupled to old code may cross the process boundary too often, hurting performance and making consistency harder to maintain. In that case, the book suggests implementing it in the monolith first; when enough related capabilities form a meaningful boundary, extract them together. Building new functionality as a service stops the monolith from growing, but it does not replace extracting existing parts when the goal is to reduce dependence on the monolith.

## 39. Example: decide which part of Delivery management actually moves

In FTGO, delivery management lives inside `OrderService` and the `Order` entity. It builds pickup/dropoff plans for Couriers when a restaurant accepts an order, a customer cancels it, or a courier changes location or availability. Queries also read this data: the courier app fetches a courier’s plan, while order-status and history views need the assigned courier and expected delivery time. There is no explicit `Delivery` class, so the team must trace commands, queries, fields, and callers instead of choosing a class based on its name.

The call paths reveal the capability’s actual scope. `acceptOrder()` schedules delivery when the restaurant accepts an order; `cancelOrder()` cancels it when necessary; `noteCourierLocationUpdated()` and `noteCourierAvailabilityChanged()` trigger rescheduling. `getCourierPlan()` returns a plan to the courier app; `getOrderStatus()` and `getOrderHistory()` return delivery information to people tracking an order. Since these commands and queries still belong to the monolith’s API, moving the algorithm does not mean every caller or external contract has moved too.

A vertical slice carries enough parts for the capability to work: inbound adapters expose endpoints, domain logic applies business rules, outbound adapters call databases or other systems, and the corresponding data schema. When extracting it, the API gateway routes the right requests to the service; adapters on both sides keep the service and monolith able to collaborate. Extraction therefore involves more than moving a class into another repository.

The first slice might move only the core algorithm and plan; Courier commands and the public API remain in the monolith to reduce the work. Delivery Service gets its own domain model and database but does not need a public API initially. Three related decisions remain: which behavior and data move, which API the service exposes to the monolith, and which API the monolith still needs to expose to the service. The goal is a useful boundary that can grow, not moving everything at once.

The hard part is separating the domain model itself. `Order` initially references `Restaurant`, but an object reference cannot cross a process boundary; the service can keep `restaurantId` instead. If an entity carries several responsibilities, moving the whole class does not create a separate model. References, callers, and related tables may all need changes, so choose a capability with clear value and divide the work into small steps.

At the end of §13.4, the book connects this new feature with extracting delivery functionality that already exists: the new service stops the monolith from growing, but if OrderService still contains the old delivery algorithm and flows, the team has not removed the bottleneck slowing those changes. To accelerate work on that existing capability, it must keep finding seams and gradually move delivery management into its own service. That is the next migration step, not an automatic result of creating Delayed Delivery Service.

## 40. Split entities and choose an owner for each field

A new service cannot keep an object reference to an entity living in another process. `Order`’s reference to `Restaurant` can become `restaurantId`. But an `Order` class often has several responsibilities; if delivery fields are mixed into the order lifecycle, extract `Delivery` instead of moving the entire entity.

List the fields the algorithm reads and writes, and identify who else still needs each one. In Figure 13.18, delivery management reads `Order.state`, `deliveryAddress`, `promisedDeliveryTime`, and `preparedByTime`; it also reads the Courier’s location, availability, and current plan. The service writes `scheduledPickupTime` and `scheduledDeliveryTime`, which the monolith still reads. The book therefore proposes that Delivery Service manage courier plans and the two scheduled times, while `Courier.location` and `Courier.availability` initially remain written and owned by the monolith.

Figure 13.19 turns that boundary into a separate model: the service has a `Delivery` entity, a `Courier` entity, and a `Plan` value object. The team can copy the needed code from the monolith and remove fields unrelated to delivery; `Order` is split so the delivery part moves instead of carrying a multi-responsibility entity across. In Java, static types help tools find dependencies, but do not remove the work of tracing callers, references, and related tables. Keeping the first slice narrow reduces initial changes; in return, the service still needs an explicit integration path for the Courier fields it reads.

## 41. Choose a notification API to keep the service focused on its capability

Delivery Service needs to schedule, revise, and cancel deliveries. There are two ways to organize the contract. The service can subscribe to Order events and decide which changes create, revise, or cancel a `Delivery`; this avoids direct calls from the monolith, but requires Delivery Service to understand which Order lifecycle events matter to it. Alternatively, the monolith can send `ScheduleDelivery`, `ReviseDelivery`, and `CancelDelivery` notifications over a message channel with the needed pickup/dropoff times and locations. Notifications make the monolith’s requested operation explicit and let the service focus on delivery rather than the whole Order lifecycle.

Figure 13.20 places APIs and events in integration glue on both sides. Delivery Service also publishes Delivery and Courier events; the monolith publishes Courier events. Thus, a notification API and event subscription do not eliminate the need to synchronize data: an API expresses a requested action, while an event tells the other side that state changed. Choose based on where the business knowledge lives: if the monolith knows when delivery must be scheduled, it can send a notification; if the service must react to a domain change it tracks, an event may fit better. Message names, payloads, and their interpretation are contracts between independently deployed sides.

## 42. Synchronize in both directions for compatibility, then shrink the replicas

The field boundary above creates two synchronization directions with different purposes. The monolith remains the writer and owner of Courier location and availability, so it publishes `CourierLocationUpdated` and `CourierAvailabilityUpdated`; Delivery Service consumes them to update its local Courier read copy and may reschedule deliveries. In the other direction, Delivery Service manages plans and schedules, but existing monolith callers still read the old schema. The service publishes `CourierPlanUpdated` and `DeliveryScheduleUpdate` so the monolith can update a compatibility copy.

This is a compatibility bridge, not two sides writing the same source of truth. The monolith decides Courier location and availability; Delivery Service decides plans and delivery schedules, while read copies keep old callers working. Track which consumer still reads each field; remove a copy after its callers have moved, not merely because the new service has been deployed.

To begin changing the monolith, the book proposes gathering delivery operations behind a coarse-grained `DeliveryService` interface for scheduling, rescheduling, and canceling. The team then finds every call site that invokes the old logic and changes it to use the interface. This is difficult because callers may be scattered; static types such as Java help tools locate dependencies, and automated tests with suitable coverage protect the code paths being changed. The interface creates a seam so the next integration step can change how an operation is executed without searching for each caller again.

In the final step, the old `DeliveryServiceImpl` is replaced by a proxy that sends notification messages to the standalone Delivery Service. The book does not discard the old implementation immediately: a wrapper such as `FeatureToggleBasedDeliveryServiceImpl` keeps both the local call and the proxy, then selects one with a feature flag. The team can deploy the service and new code, verify the service first, and then enable the flag to route calls to it. If the service does not behave as expected, the flag can route back to the old implementation. A feature toggle lets code be deployed before its new behavior is enabled for users and allows behavior to be changed dynamically.

Once Delivery Service works as expected, the team can remove the old delivery-management logic from the monolith. This is a code-cleanup milestone, not automatically the point to delete compatibility read fields: old callers may still rely on the old schema and its data copy. Those two lifecycles differ; W159 §§12–13 cover the data migration side.

## 43. Worked example: move one delivery and test rollback

Assume Order O-42 is accepted by a restaurant, with pickup planned for 17:50 and delivery promised by 18:30. The monolith currently calls an internal scheduling function and stores the times on Order. The team creates a DeliveryService facade with schedule, revise, and cancel; at first the facade still invokes the old implementation. After callers use the facade, the team adds a proxy that sends notifications to Delivery Service and a feature-flagged wrapper that selects between the two implementations.

The new service owns Delivery and Courier plans. The monolith continues to own Order and Courier location/availability; Courier events update the service’s replica. When the service changes a delivery time, it emits DeliveryScheduleUpdate so the monolith updates the old columns that screens still read. The team deploys and verifies the service while the flag still selects the old implementation, then enables the flag to route traffic; if the service is not right, they can route back to the old path. But changing the route only changes where calls are handled; it does not undo writes already accepted by the new service. Before the old implementation accepts writes again, the team must account for the state already created; the compatibility read copy should remain until old callers stop using it. Cohorts, monitoring signals, and times in this example are teaching assumptions, not configurations recommended by the book.

## 44. Change the condition: if the event is delayed, flipping the flag may not be a safe rollback

Suppose Delivery Service has saved a new plan but the event that updates the monolith is still in the queue. A user reads Order from the old database and sees the previous delivery time. If the team simply switches the flag back, the monolith may schedule using stale Courier availability or Order data; the two paths can overwrite one another or create inconsistent plans.

Before routing back, the team must know which events committed, what the consumer has not applied, which requests are in flight, and which data is authoritative. It can pause new commands, wait for or reconcile events, confirm owner/version, and only then switch to the old path. If state cannot be brought to a form the old implementation understands, keep the service as the active path, fix forward, and retain the old code for now. A flag changes routing quickly; it does not reverse database writes or completed side effects.

## 45. Transfer question: where must the old and new paths behave the same?

If the old and new endpoints both receive CancelDelivery, list what callers observe: returned status, when the plan is canceled, emitted messages, permissions, what happens if the Courier has already started, and what subsequent queries return. Then ask which differences are business invariants and which are implementation details.

The answer is not “compare JSON and stop.” Use the same input and initial conditions, and compare the business decision; also inspect failures, latency, and side effects. If a difference is intentional, update the contract and assess rollback rather than calling the paths equivalent. When state may already have committed, identify the source of truth and reconciliation procedure before automatically switching implementations.

## 46. Estimate the cost of changing your mind before touching the hard-to-reverse parts

Moving code within one codebase is usually easier to undo than splitting a database, changing an API with many consumers, or removing an integration between services. A migrated schema and data written under a new owner may be harder to reverse than a proxy route. Mistakes can still happen; the goal is to try the design where the impact is low so the team can find problems early and reduce the cost of fixing them, not to demand a perfect design before starting. Sketch use cases, trace calls and data reads/writes, and check whether boundaries call each other in circles or so chattily that they may belong together.

CRC cards (class-responsibility-collaborator) can be adapted as a thinking tool for services: record the capability a service provides and the collaborators it needs for each use case. For MusicCorp, trace the flows for searching for an album, registering an account, and buying an album; note which services are called, which data crosses each boundary, and which collaborators are needed. If a flow creates a circular reference or two services talk excessively, reconsider the boundary or whether they should be one service. A diagram cannot prove a design is right, but it can reveal dependencies and questions to investigate before an expensive migration.

## 47. A backup pump and near-real-time reporting serve different needs

Netflix reused its Cassandra backup system to store SSTables in S3, then ran Hadoop jobs over those copies; Aegisthus open-sourced part of this pipeline. A backup pump can fit historical or high-volume loads that are unsuitable for event-by-event processing. In return, the mapping still has to transform data into the reporting schema and is usually coupled to the source’s backup format.

Dashboards, alerts, financial reports, and user analytics do not have the same freshness and accuracy needs. An event stream can update deltas quickly; a batch pump can suit a large snapshot; some workloads need a different store or data shape. Do not force every need into one reporting database simply to have one central location.

## 48. Lower the cost of creating a service without denying the cost of operating it

Services growing larger is acceptable; architecture can evolve as needs change. The problem arises when a team knows a split is needed but provisioning a stack, creating machines, and setting up configuration are so expensive that it is delayed until the boundary is difficult to untangle. Carefully chosen libraries, a lightweight service framework, self-service virtual machines, or a platform as a service can lower the startup cost and help a team try a boundary sooner.

Those tools do not remove network calls, on-call responsibility, schema migration, or new data ownership. They only make creating a service less difficult. The goal is to reduce enough friction to keep learning through small steps, not to create a new technical monolith in a shared platform.

## Integrating COTS and SaaS while keeping control

Not every piece of software an organization uses should be built in-house. COTS means packaged commercial software; SaaS is software operated by a provider as a service. Even companies that write a great deal of software still use external products, both commercial and open source, such as operating systems, office tools, email, and specialist products. Demand usually exceeds the capacity to build everything internally, and a common capability may not create enough advantage to justify its development cost.

A useful starting point is: **build capabilities that are distinctive and strategic; buy tools whose use is not special to the organization**. Payroll is usually a common capability, so it is unlikely to be a competitive advantage. Content management systems are also often bought, but that is not a rule: for The Guardian, managing and publishing content was central to a newspaper’s business, so a bespoke CMS could be a strategic asset. Consider differentiation, total cost of ownership, operational capacity, and the need for control; do not compare only the purchase price with the cost of writing a first version.

### Buying a product also delegates some decisions

With a vendor product, the provider often determines the integration protocol, extension language, whether configuration can live in version control, and whether an environment can be rebuilt from scratch for continuous integration. A team can include development and operational fit in its selection criteria, but some control still sits outside the organization. The goal is to bring necessary integration and customization back onto a stack the team controls.

Do not treat “highly customizable” as a free benefit. A restricted toolchain can make customization more expensive than building a bespoke solution. If a product’s capabilities are common, changing an internal process can sometimes be cheaper and safer than bending the product around every organizational exception. The book describes CMS products with weak APIs, poor support for continuous integration, and customizations that can break after a minor upgrade. This is a reason to evaluate the development workflow before purchase, not a claim that every current CMS behaves this way. The book also uses Force.com and Apex as an example of extensions tied to one vendor ecosystem.

Separate integrations can become “integration spaghetti”: one product uses a proprietary binary protocol, another a flavor of SOAP, and another XML-RPC; some tools even let applications read their underlying datastore directly. The latter couples consumers to internal schema and storage choices, making both vendor change and product replacement harder. Limit the number of consumers that know a vendor API, normalize them through an adapter or facade that you own, and do not treat database access as a stable contract.

### Let the CMS do content management; keep the website and integration on your stack

A CMS is best suited to authoring, managing, and serving content. A business website may also need dynamic data from other services, its own rendering choices, independent scaling, and integrations. A CMS drag-and-drop page builder may not be flexible enough; tuning templates can still require someone who understands HTML and CSS. Putting custom code into the CMS means developing in an environment the team may not fully control, with limits imposed by templates, APIs, extension languages, or deployment options.

One way to separate responsibilities is to have your website call the CMS as a service: the website owns its interface, templates, presentation logic, and connections to internal services; the CMS owns creating, managing, and returning content. If the vendor API does not fit the internal model, an owned facade can provide a more stable contract. Figure 4-11 shows a separately owned website in front of the CMS.

The book’s example shows the value even before a vendor is selected. A team wanted to launch a website while its CMS purchase decision was still pending. It built the website first and used a web service returning static content as a temporary source in production, then launched the site. Once a CMS was selected, the team replaced the adapter behind the facade; the website application did not need to change. “Fake content” here is a deliberate transition step, not a recommendation to serve fake data indefinitely. Define who can author real content, how it is synchronized, and what happens when the CMS is unavailable.

### Use business-concept facades to unwind a CRM gradually

A CRM may start as a customer-relationship tool and gradually become involved in many processes. When multiple systems depend on a difficult CRM API, it can become both a central failure point and an adhesive service with too many responsibilities. If platform costs rise without corresponding value, direct vendor dependencies make product, API, or provider changes even more disruptive across the organization.

In the book’s example, the team identified business concepts currently held by the CRM. `Project` was needed by several systems; instead of letting each consumer call the CRM, they created a Project service, exposed projects as REST resources, and used the service as a facade over the CRM API. Figure 4-12 illustrates both Project and Employee facades: internal systems use a standard integration such as HTTP/REST while each facade hides vendor-specific protocols such as SOAP, proprietary binary, or XML-RPC. The narrative describes Project as the first service; other concepts can follow. The team can then assess each facade later: keep the CRM as its implementation, replace it with internal software, or choose another product.

A facade does not automatically make a vendor API good. Your service must express the concepts and rules its consumers need, with clear schema translation, authorization, errors, and ownership. As more concepts are fronted, avoid turning the facade into a second, giant CRM; the aim is to create seams that can be replaced independently. This is a design inference from the example, not a single configuration prescribed by the book.

When removing the old product, this can work with the strangler pattern in §5: intercept calls, route unreplaced functionality to the CRM, and route migrated functionality to a new implementation. Replacing one concept at a time avoids a big-bang rewrite. If several services participate in interception, routing and proxying can become more complex; track which consumers have moved and continue handling calls that have not.

### Check your understanding: does a difficult CRM API mean you must rewrite the CRM?

Not necessarily. First ask which capabilities are distinctive to the organization and which are common tools. For a concept with many consumers or a need for API control, create an owned business facade, migrate consumers incrementally, and measure the operating cost. Replace a CRM capability only after understanding its data, workflow, integrations, failure behavior, and migration cost. Keeping the vendor for capabilities that still fit is also a valid outcome.

## 49. Further reading and source scope

### R0091 — COTS/SaaS, CMS and CRM facades, and strangler, PDF pp.91–98

Chapter 4 review: p91 continues the limits of UI fragments and begins BFFs; the BFF discussion, Figure 4-10, and the hybrid approach belong to W135. W158 owns the integration material for software outside the team’s control on pp.93–98: build-versus-buy, vendor control, customization and integration-spaghetti costs, a website in front of a CMS (Figure 4-11, p96), Project and Employee facades in front of a CRM (Figure 4-12, p97), and gradual replacement with strangler. Locator 0239 on p98 is the chapter summary and was compared with W134. P99 opens Chapter 5 and was inspected only to confirm the boundary; its content belongs to R0099.

### R0099 — seams, database dependencies, and the first MusicCorp split, PDF pp.99–106

Chapter 5 review: p99 opens the search for seams in a monolith; pp.100–102 use the Catalog, Finance, Warehouse, and Recommendation bounded contexts to trace packages, reasons to split, dependency graphs, and repositories that still share a database (W158 §§1–3,19). Figure 5-1 on p103 shows repositories grouped by context while sharing one database. Figures 5-2–5-3 on pp.104–105 cover the foreign key between Ledger and Line Item, routing reads through the Catalog API, the cost of two reads for a report, and the invariant that must move into a business rule (W158 §20). Figure 5-4 on p106 compares duplicated country-code data, configuration/code, and a dedicated service (W158 §21). P106 begins the shared-Customer example; its continuation and Figures 5-5–5-6 are on p107, inspected only as the R0107 boundary and not included in R0099. No body-only locators were found on pp.99–106.

### R0107 — shared tables, staged schema split, transactions, and reporting, PDF pp.107–114

Chapter 5 continuation: Figures 5-5–5-6 (p107) make the hidden Customer concept explicit through a package/API before a possible service; Figures 5-7–5-8 (p108) separate Catalog item data from Warehouse stock data. The Refactoring Databases section points readers to Scott J. Ambler and Pramod J. Sadalage’s *Refactoring Databases* for more detail. Figure 5-9 (p109) stages the move from one schema, to separate schemas in one monolith, to separate services. Figures 5-10–5-11 (pp.110–111) trace the order/picking transaction boundary and a failure after one local commit; pp.111–113 compare retry/eventual consistency, compensation and repair, 2PC and its blocking/lock costs, and the book’s Java Transaction API example (W158 §§22–27). Figure 5-12 (p114) shows reporting from a periodically synchronized read replica; the prose explains report-user needs, the shared-schema API and coordination cost, workload-specific optimization limits, and graph/document/column-oriented database examples (W158 §28). The top of p115 continues §28 with examples of those database types; locator 0262 remains assigned to R0107, while the page continuation is recorded in the R0115 block read. Only after that does p115 open Data Retrieval via Service Calls. Thus p115 is in R0115’s physical-page block but is not entirely boundary-only. No body-only locators were found on pp.107–114.

### R0115 — service calls and reporting pipelines, PDF pp.115–122

Chapter 5 review: the top of p115 completes §28 with graph/document/column-oriented database examples; locator 0262 remains assigned to R0107, while its physical continuation is recorded in the R0115 block. P115–116 then explain why service calls can suit a small dashboard but become inefficient for large historical reports; per-ID lookup APIs create many requests, long-tail data can defeat caching, and batch, pagination, or a `BatchCustomerExport` resource can group the export (W158 §33). Figures 5-13–5-14 (pp.117–118) show a scheduled data pump and per-service schemas combined through a materialized view. Direct database reads remain a controlled exception owned by the service team, versioned, built, and deployed with the service; the reporting schema is still a difficult-to-change contract (W158 §29). Figure 5-15 (p119) shows an event pump: state-change events reduce dependence on internal tables and can deliver deltas sooner when they contain the required information; a large historical load may fit a pump or backup better (W158 §30). Page 118 also describes JSON in S3 and a planned move to a cube; pp.119–120 describe Netflix running Hadoop jobs over Cassandra SSTable backups in S3 through Aegisthus (W158 §§29,47). “Toward Real Time,” “Cost of Change,” and “Understanding Root Causes” explain that dashboards, alerts, financial reports, and analytics have different freshness/accuracy tolerances; splitting a database, changing a shared API, or untangling integration is harder to reverse than code; and CRC cards can help test responsibilities and collaborators across use cases (W158 §§46–48). Page 122 summarizes finding seams and extracting incrementally. P123 begins Chapter 6 on Deployment and was inspected only to confirm the boundary; it is outside R0115. No body-only locators were found on pp.115–122.

### R0092 — Chapter 3 source review, PDF pp.92–99

The Chapter 3 opening emphasizes that the goal is not a big-bang rewrite: teams must keep developing, operating, and serving customers while changing the system. Pages 93–95 add the conditions for and against changing the monolith, the lost-source C library example, cut/copy/reimplement choices, domain-oriented refactoring, seams, modular monoliths, and a time limit for small rewrites. Figures 3-1–3-4 explain the three strangler steps, an end-to-end Inventory slice, shallow Payroll that still calls User Notifications, and the limit when calls to change are deep inside the monolith. P100 begins the HTTP reverse-proxy example assigned to R0100; it was inspected only as the boundary.

### R0100 — HTTP reverse-proxy source review, PDF pp.100–107

Figures 3-5 through 3-12 trace the move from an HTTP monolith through a pass-through proxy, incremental Payroll implementation and routing, resource-based routing, shared payroll data, and a SOAP-to-gRPC proxy. The note now includes latency and monitoring checks, deployment before release, retaining old code as a fallback, URI versus POST-body routing, and the cost of shared proxy logic. Figure 3-11 makes clear that splitting a process does not settle data ownership. Only Figure 3-13 on p108 was inspected because p107 refers to it; no p108 prose or page credit is included.

### R0108 — queue, rollback, and UI composition source review, PDF pp.108–115

Figures 3-13 through 3-18 add service meshes with local proxies and a control plane, Homegate's FTP-to-REST adapter, and content-based routing versus selective queue consumption. Pages 114–115 extend strangler to batch files and systems beyond microservices, then explain why changing behavior during migration makes rollback harder. UI composition begins with the Guardian moving its platform and interface by vertical in small increments. P116 begins the next concrete example and was inspected only as the boundary.

### R0116 — page/widget composition and Branch by Abstraction source review, PDF pp.116–123

Figures 3-19–3-21 compare the Guardian’s page rollout, an ESI widget, and Orbiz’s migration of modules out of its Content Orchestration service. The note now covers ownership trade-offs, URL routing, partial degradation, native mobile releases, server-defined UI, and the limits of composing multiple SPA frameworks. Figure 3-22 begins Branch by Abstraction: avoid long-lived branches by creating an abstraction, then move callers incrementally and begin a service implementation that remains inactive. The Guardian, Orbiz, and Spotify footnotes were reviewed. Figures 3-23–3-24 and in-situ deployment of the service are on p124, assigned to R0124; the page was inspected only as the boundary.

### R0124 — Branch by Abstraction and parallel-run source review, PDF pp.124–131

Figures 3-23–3-24 complete the caller migration and add the still-inactive service implementation. Figures 3-25–3-28 show a reversible switch, removal of the old implementation and feature flags, and the option to keep or remove the abstraction. The fallback section describes calling the new service first and using the old implementation if the call fails; this adds complexity and requires both paths to see consistent data. Parallel run is different: it invokes both implementations to compare results, usually keeping the old system authoritative at first. Figure 3-30 uses credit-derivative pricing as a high-risk example: both systems receive the same requests and their results are compared offline. The financial-context footnote was also checked. P132 was inspected only to locate the continuation; its prose and page credit are not assigned to R0124.

### R0132 — parallel run, verification, and two subsequent patterns, PDF pp.132–139

The pricing example concludes with spreadsheet reconciliation, discovery of old-system defects, a system-of-record switch after a month, and retention of the old system for several more months of audit. Homegate’s example confirms the two FTP importers behave equivalently before disabling the old path. Figures 3-31–3-33 add a Spy at the email-sending seam, the limits of out-of-process verification, and a proxy that awards loyalty points after an order; Figures 3-34–3-36 move from CDC to a card-printing trigger, with a warning to use triggers sparingly. The note also distinguishes N-version programming from migration, dark launch from canary, and selective high-risk use of parallel runs. The N-version footnote was reviewed. P140 begins Transaction Log Pollers and was inspected only as the boundary.

### R0140 — CDC implementation options and Chapter 3 summary, PDF pp.140–141

Figure 3-37 shows a transaction-log poller running outside the database and observing only committed transactions; log formats and tooling vary by database. A replica can reduce contention, and log changes can be mapped to messages for asynchronous services. A batch delta copier is easier to start but must determine which rows changed since its last run; adding timestamps also has a cost. CDC fits when a team must react to changes but cannot intercept at the perimeter or change the code, though the author recommends using it sparingly because triggers and log-based tooling carry operational costs. The chapter summary emphasizes that no single pattern handles every situation; data is the next major challenge, addressed in Chapter 4. P142 opens the next chapter and was inspected only as the boundary.

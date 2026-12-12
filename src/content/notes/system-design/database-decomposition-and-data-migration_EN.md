---
title: "Decomposing a Database: Ownership, Synchronization, and Safe Migration"
category: "System Design"
tags: ["system-design", "database", "data-migration", "microservices", "transactions"]
description: "Understand why a shared database obstructs service boundaries, choose how to separate schemas and data, then backfill, synchronize, cut over, and reconcile without accidentally creating two sources of truth."
updated: 2026-11-24
translationKey: "system-design/database-decomposition-and-data-migration"
draft: false
---

A team has extracted Billing into a service but still lets the new service read and write tables in the old database. The process is separate on the architecture diagram; when someone wants to change `Invoice.Status`, the team still has to find every application that reads it, who updates the state, and which query joins to another table. The process boundary has moved, but data ownership has not.

This note follows a data migration from identifying hidden database coupling to transferring ownership while the system remains available. We will distinguish a logical schema from a physical database engine, consider ways to put an interface around old data, and then work through backfill, change synchronization, cutover, and rollback. The goal is not “one database machine per service.” It is to know which data belongs to whom and which guarantees we are trading away.

For the foundations of ACID and a single transaction, read [ACID and transaction limits](/en/notes/database/acid/). [Service data ownership](/en/notes/system-design/service-data-ownership-and-shared-databases/) introduces boundaries and shared-database coupling; [strangler, facade, and anti-corruption layer](/en/notes/system-design/strangler-facades-and-anti-corruption-layers/) goes deeper into gradually moving behavior and traffic. This note focuses on the data that moves with that change.

## 1. Extracting a service does not mean it owns the data

A service is more than a process with an endpoint. It should control both valid behavior and the state that behavior changes. If `BillingService` runs separately but another application can still update `Invoice.Status` directly, the transition rules remain scattered. We have separated where code runs without creating one place responsible for preserving the invariant.

That is why data migration often determines whether a boundary is real or just a new wrapper. A service can temporarily use the old database to migrate gradually, but the team must state which data the monolith still manages, which data is being copied, and when the new service becomes authoritative.

## 2. A shared database creates coupling that is hard to see

Multiple applications accessing one database may depend on table names, column types, keys, stored procedures, and interpretations of the data. If an outside client changes, the database-owning team may not know which clients are affected. The problem gets worse when multiple applications use the same login: logs show one account, not which caller read or wrote the data.

Coupling also lives in behavior. If three services can update `Order`, they may apply three different rules to the same state transition. Business rules become distributed, so there is no longer one clear owner of the state machine. When a team changes a rule, it must find and coordinate every writer.

A shared schema can also expose too much. Views, separate database credentials per client, or an API can limit what is visible; they do not automatically bring business behavior under one owner.

## 3. When can shared database access be acceptable?

The long-term goal is usually for each capability to control its own data. The book considers direct access to one database appropriate for multiple services in only two cases:

1. Static, read-only reference data that changes rarely and is usually updated through an administrative task, such as currency or postal codes.
2. A database deliberately designed and operated as a defined endpoint for multiple consumers, such as a read-only reporting schema.

In the second case, the schema, permissions, version, and update cadence are part of the contract; a clear owner must manage them as it would an API. This is not a reason to let multiple services write business data arbitrarily.

For an existing system, separate schemas remain the preferred direction, but separation may not be feasible yet if it would take too long or touch a sensitive part of the system. A view or database-wrapping service can then be a stepping stone that prevents more coupling and makes later separation possible. Record an exit condition for the temporary arrangement; if each new consumer connects directly to the schema, the cost of separation keeps growing.

## 4. “Database” may mean a logical schema or a physical engine

In a conversation, *database* may refer to an isolated group of tables or to the database engine that runs them. A relational engine can host multiple schemas; separate schemas help limit access and reduce accidental table sharing, but they still share an engine, capacity, maintenance windows, and possibly a failure point.

Logical and physical separation serve different goals. Logical separation helps each team change a clearly bounded structure. Separate engines can reduce resource contention and limit the scope of failures, but add operational, backup, failover, and upgrade costs. There is no need to create a dedicated cluster simply to prove two teams have a boundary.

Some managed databases do not have a schema concept like a relational database. Isolation may depend on tables, namespaces, or role-based access. Define “isolated” according to the actual capabilities of the engine you use.

## 5. A view can preserve an old contract while the schema underneath changes

If an old application must continue reading a structure that has become a contract, a schema or view can preserve that interface. The client still sees familiar columns; the team owning the source can change its structure underneath as long as the view continues to honor the promised contract.

The book’s example comes from an investment bank’s credit-derivative pricing system. The team needed more write throughput so traders could get faster feedback; analysis identified database writes as the bottleneck, and restructuring the schema could improve performance. But the team could only estimate that more than 20 external applications were reading the database; some could also write to it. They shared one username and password, so the team could not identify exactly which actors were connecting. The estimate came from incoming network traffic—the author warns that needing network analysis to discover database consumers is itself a sign of poor visibility.

Give each actor its own credentials. If every application uses the same username and password, it is hard to revoke the right access, identify callers, or rotate credentials without breaking unrelated clients.

Managing many credentials can be painful, especially when each service needs several of them. The author recommends a dedicated secrets store and names HashiCorp Vault as an example that can issue per-actor database credentials with limited scope and a short lifetime.

The team still could not identify exactly which systems shared the account. They contacted the consumers and eventually disabled the shared account, waiting for users to report failures so they could identify themselves. The author is clear that this was not a good solution; it worked “mostly.” The team then realized that most external applications were no longer actively maintained, so they could not be expected to change with the schema. The old schema had effectively become a public contract that was hard to change.

To preserve reads, the team first resolved the external systems that wrote data; in this case, those were relatively easy to handle. For read-only consumers, they created a separate schema of views with the old shape and redirected clients to it. The internal schema could now change as long as the views kept honoring the contract; in return, the team had to maintain many views and stored procedures. Footnote 2 repeats the rumor that one consumer was a Python neural network nobody understood but that “just worked”—a reminder that hidden consumers can outlive the people who built them.

A view can also expose only a projection. In the Loyalty example, the service needs a mapping from `CustomerId` to the loyalty-card number; the view hides the customer’s address, password, and other internal tables. The projection keeps the contract small and limits what information is shared.

## 6. Views have limits, and someone must own them

A view is usually the result of a query and therefore read-only. Some relational and mature NoSQL databases support views, but not every engine does. In some cases, the source schema and view must live on the same engine. Even if consumers see only the view, both areas can then share a physical failure and form one failure point.

A materialized view stores a precomputed result. Reads can be faster because they do not rerun the query against the source schema, but the view must be refreshed. Between refreshes, consumers may see older data; freshness is part of the contract, not an implementation detail to leave unstated.

A source-schema change can break a view or change the meaning of its output. Treat a published view as an interface: the team that owns the source schema must maintain it, version it, and communicate changes. If a consumer needs to write data, manage state transitions, or use a complex projection, a simple view may not be enough.

A view can be a useful bridge when schema separation is not yet practical. Do not mistake hiding the tables from a client for giving the data an independent owner.

## 7. A database-wrapping service puts an API in front of a hard-to-extract schema

Sometimes an old schema is too tangled or sensitive to split immediately. A database-wrapping service sits in front of it, accepts requests through an API, and translates them into operations supported by the database. Clients move from direct table access to an interface managed by its owner.

The wrapper can present data in a model that does not map directly to tables and can accept writes, so it is more flexible than a view. In return, each consumer must move to the API, and a team must own, test, version, and operate the wrapper. If the wrapper merely forwards individual queries without a business boundary, it has moved coupling from SQL to endpoints.

This pattern is useful for preventing the schema from growing further while the team gradually untangles the parts that are easier to separate. It is a stepping stone; it does not fix the database structure underneath by itself.

Figure 4-5 shows three stages: first, several applications call the database directly; next, a thin service is added in front while the applications have not all moved yet; finally, the applications call the service instead of the database. The database dependency becomes a service dependency—the new boundary matters only after consumers give up direct database access.

The author describes a consulting engagement at a large Australian bank. Its business-banking system had existed for about 30 years and was considered one of the organization’s most valuable assets. On the first day, the database administrator (DBA) responsible for that area asked the team to prevent more functionality from being added to the database. The story frames the problem a wrapper must address: many applications already depend on one important database, so direct changes can have broad effects.

One important part of that database was **entitlements**: rules that determine which employees may access which accounts and what they may do. For example, a bookkeeper might be allowed to view accounts for companies A, B, and C; transfer up to $500 between company B’s accounts; and make unlimited transfers between company C’s accounts while being limited to $250 in withdrawals. Most entitlement rules were stored and applied through database stored procedures, and all data access went through that logic.

As users, state, and rules grew, the database began to buckle under load. The bank had spent heavily on Oracle and hardware, yet the team worried that projected growth could exceed the database’s capacity. Splitting some tables seemed like a way to reduce load, but the entitlements system was tangled through the schema. A mistake could block an authorized person from an account or grant access to someone who should not control the money. Since the sensitive area could not be separated immediately, the short-term plan was to stop making it worse: add no more data or behavior to entitlements, then extract only easier parts if doing so would reduce load.

The team proposed a new Entitlements service with very little logic at first, because stored procedures still carried most of the behavior. The immediate goal was to have applications call this interface instead of continuing to add data to the central schema; each application was also encouraged to store its own data in its own database. Figure 4-6 keeps entitlements in the old database while App A, App B, and App C own their application data. The wrapper therefore creates an access boundary and slows further growth of the central database, even though it has not yet transferred entitlement ownership.

This pattern fits when the underlying schema is too hard to split right away. The boundary is more useful if one team owns both the schema and service, manages the API as an explicit interface, and moves consumers off direct access. The API also makes consumer use easier to understand and gives tests a point where a stub can be used. In return, applications must change to call the wrapper. Compared with a view, the wrapper can present a richer projection and accept writes; it is still only a stepping stone if ownership below it remains unresolved.

## 8. A database-as-a-service interface is a read endpoint for data consumers

In this chapter, a *database-as-a-service interface* does not mean renting a managed cloud database. It is a separate, read-only database that a service publishes as an endpoint for consumers. It is useful when outside users need SQL, tools such as Tableau, ad hoc queries, or joins across large amounts of data; calling a business API once per row may be slow and create too much work for the source service.

Figure 4-7 uses the Orders Service as an example: its API continues to accept business reads and writes, while a mapping engine updates a separate, read-only external database. The internal database is not exposed directly. Martin Fowler had described a common use of this idea as a *reporting database*; Newman chose the database-as-a-service interface name to emphasize that reporting is not the only reason to publish an SQL endpoint.

A mapping engine is an abstraction between the internal database and the public endpoint. It can ignore a change, pass it through almost unchanged, or transform the data in between. When the internal schema changes, the mapping engine may also need to change so that the external database continues honoring its contract. The endpoint usually lags behind writes to the source; consumers need to know how old the data may be, and the service can publish when the external database was last updated.

This projection is not where business writes happen. Every command that changes state must still go through the service that owns that state.

## 9. A mapping engine trades flexibility for freshness and operating work

The endpoint can be updated in three ways: use change data capture (CDC) from the transaction log, run a batch copy, or listen to events published by the service. Based on the experience described in the book, CDC often gives a fresher and more robust view; batch jobs may run slowly or stop without being noticed, and it can be hard to identify exactly which data should be copied. The author names Debezium as an example of CDC. He places this preference in a context where consumers want fresher data and batch is giving way to near-real-time updates; this is the author’s experience, not a rule that batch is always wrong.

Events can carry better business meaning because a producer states what happened; however, building an event system just to update a projection can be expensive. Batch is easier to start, but produces a longer delay and requires a way to find the changes that need copying. Whichever approach is chosen, the mapping engine must track its processing and update the public database after the source.

A projection is almost always behind the source at some point. Consumers should know when it was last updated and what to do when it is too stale. The mapping is also integration code: it must be versioned, compatibility-tested, and owned by a team.

When one business operation must update a database and publish an event for a consumer to update its projection, the two actions must be coordinated. The book names Eventuate Tram as an example framework for transactional messaging between the monolith and the service; a simple case may send a notification so the other side can update, while a multi-step workflow may need a saga. An event published after commit without a reliable mechanism can still be lost if the process stops between the two actions.

Compared with a view, a separate database endpoint can use a different technology from its source. For example, a service could store data internally in Cassandra but publish a SQL database for familiar tools; views are usually tied to the same stack as the source schema. A separate endpoint is more flexible but requires more infrastructure and synchronization work. If a view meets the current need, starting with a view is usually less work, and the team can move to a reporting database later.

The published database is for read-only consumers. It fits reporting that needs joins across large datasets, and it can be imported into a data warehouse to analyze data from several services. Do not underestimate the work to keep the projection correct and current; depending on the existing service, syncing an external database can become complex.

## 10. Distinguish data that a service needs to read from data it should own

A new service may need information owned by another capability. It can call an API, consume an event, or read a projection; that does not make the new service the owner of that data. The question is who decides which state is valid and who accepts a change.

Conversely, data that the new capability is responsible for changing should gradually move with it. If Invoice Service controls an invoice’s lifecycle but the monolith remains the only place that can write invoice state, the new service does not truly own it. Separate “needs to know” from “has the authority to decide.”

Reference data, historical snapshots, query projections, and business state have different lifecycles. They should not all follow one synchronization rule.

In the Delivery Service example, the service needs Courier location and availability to schedule deliveries. Reading those fields does not make it their owner: the monolith still updates them, while the service receives changes through events or another suitable read path. At the same time, Courier plans and delivery schedules belong to the new service even though the monolith still needs a copy for old callers to read.

## 11. The monolith can expose an aggregate it still owns

If a new service needs to read or request a state transition for an aggregate that remains in the monolith, the monolith can provide an API or event with the necessary information and operation. In the book’s example, Invoice Service needs Employee data for its approval workflow. The monolith can expose an Employee API or event instead of letting Invoice read the employee table directly; the interface makes clear which information the consumer actually needs. Expose only the state it needs and the transitions that consumer is allowed to request.

The interface should express valid state transitions, not simply expose CRUD operations for each table. The monolith remains responsible for deciding whether a requested change is allowed. As more consumers depend on the Employee API, the needs and boundary of a future Employee Service may become clearer.

Figure 4-8 keeps the Employee state machine and database in the monolith but places an Employee API beside them so Invoice Service can request the information needed for its approval workflow. The API exposes both readable information and the state-transition operations a consumer may request; the monolith still applies the rules and can reject an invalid request.

This can also reveal the next service boundary. Once Invoice Service uses the Employee API, the team can see more clearly which data and operations a future Employee Service would need to provide. Figure 4-9 shows a later step: after Employee is extracted, both the monolith and Catalog may consume the new endpoint. If the monolith still needs Employee data, it too must change to call Employee Service instead of accessing the old database.

In the Delivery example, the existing function lives in `OrderService` and the `Order` entity; there is no separate `Delivery` entity. Order commands, Courier commands, and status/history queries currently go through the monolith, so the team must find which fields and callers still depend on it before drawing the service boundary. The monolith continues to own data that has not moved; the new service needs the specific data it reads and must not write state that the monolith still decides.

This works when the data genuinely still belongs to the monolith. At first, having the new service call back may take little more effort than opening direct database access, but it creates a clear interface, makes consumers easier to track, and provides a place to stub in tests. If the monolith cannot be changed to expose an endpoint, a database view, CDC, or a wrapping service are alternatives; consider a view only when constraints prevent a service endpoint. If the new capability should own the data, calling back to the monolith only to keep writing it delays the needed transfer.

## 12. Changing data ownership also changes where state is managed

When data moves to a new service, that service must become the place that defines which changes are valid. Old callers gradually move from direct queries to an API or projection; writes go through the new owner. Schema, transactions, consumers, and reports all need review because they may depend on the old structure.

It is not always necessary to move an entire entity with one name. An `Order` may contain information used by several capabilities. Splitting fields or tables according to behavior, reads, writes, and invariants often reveals the right owner better than moving a whole class according to its package.

Ownership is established by the write path and business decisions, not the service name or the fact that a new database exists.

Unlike exposing an aggregate that the monolith still owns, changing data ownership means moving invoice data that belongs to the new service into the Invoice Service schema and making that service authoritative. The monolith must change so that when it needs to read invoice data or request a change, it calls the new owner’s endpoint. This changes where state is managed; it is not just copying a table to another database.

Figure 13.18 makes the boundary explicit at the field level. Delivery Service reads `Order.state`, the delivery address, promised delivery time, and preparation time; it also reads the Courier’s location, availability, and plan. It writes `scheduledPickupTime` and `scheduledDeliveryTime`, while the monolith continues to read those two fields. Initially, the monolith still writes Courier location/availability; the new service receives the read copy it needs to calculate schedules. In the separated domain model, Delivery Service has `Delivery`, `Courier`, and `Plan`; the multi-responsibility `Order` entity does not move intact.

Thus, code and schema decomposition need the same ownership decision. `Delivery` has its own database, and plan/schedule state belongs to the service; Courier location/availability and other Order fields remain in the monolith. Some schedules are synchronized back into the old schema to keep existing callers working, but that copy must not become a second writer.

Figures 13.20–13.21 show the two synchronization directions passing through integration glue. The monolith publishes `CourierLocationUpdated` and `CourierAvailabilityUpdated`; Delivery Service consumes them to update its local Courier read copy and may reschedule deliveries. In the other direction, Delivery Service publishes `CourierPlanUpdated` and `DeliveryScheduleUpdate`; the monolith consumes them to update its old schema for existing callers. The directions serve different purposes: the monolith decides location/availability, while Delivery Service decides plans and delivery schedules. These copies preserve compatible read paths; they do not make both services writers for the same state.

Figures 13.2 and 13.4 in *Microservices Patterns* show a new service with its own database that still needs integration glue to use data and behavior left in the monolith. A vertical slice can include an entity, adapters, business logic, and a schema; when Delivery is extracted from `Order`, the `ORDERS` table can be split so the service gets its own `DELIVERY` table. Code and data therefore have to move together.

The team does not have to change every caller in one step. Figure 13.7 shows the new service keeping authoritative Delivery data while copying the fields needed by readers back to the old `Order`/database during the transition. The old fields are read-only; existing clients continue to work while callers move to the service one by one. This is a compatibility projection, not two writable sources. The team needs to know how current the copy is and when it can be removed.

These figures describe a collaboration pattern and a possible migration path; they do not prove that ownership has moved by themselves. Before cutover, identify the authoritative writer for each piece of data and how divergence between copies will be detected.

The Delayed Delivery example in §§13.4.1–13.4.2 shows how a new service can need data without owning its source. It queries customer contact information through an API because that need is infrequent; open Orders and Restaurant hours live in a small projection for frequent timer queries. The monolith publishes Order/Restaurant events, and a subscriber translates them into the service model. The service owns the `DelayedOrderNotification` records it creates, but its local Order/Restaurant rows are replicated read data, not a new write source. Choose the change-capture mechanism deliberately, keep state authority clear, load the initial projection, and account for both lag and the work of operating the replica.

The DeliveryService feature toggle in the integration step selects either the old implementation or a proxy to the new service; it controls the code path, not which data is authoritative, and it does not undo writes already accepted by the new service. Keep the two decisions separate: when to stop the old logic after cutover, and when to stop copying fields back to the old schema. The latter should wait until old callers have moved away from those fields. The book also describes a possible sequence: after extracting Order History Service, Delivery Service may no longer need to replicate data back to the monolith. That outcome can follow from changing the consumers; it is not an automatic effect of the feature flag.

Figure 4-10 shows the transition: before the move, Invoice Service accesses the invoice table in the Monolith DB. Afterward, the table lives in the Invoice DB owned by Invoice Service; the monolith must call the new service endpoint to read data or request a change. Untangling invoice data from the old database may affect foreign-key constraints and transaction boundaries, so those dependencies need to be understood before moving the data.

If the monolith only needs to read invoices, Figure 4-11 suggests projecting data from the Invoice DB into a view in the old database so existing callers can continue working. The view still has the limits described in §6; the author prefers having the monolith call Invoice Service directly instead of maintaining this detour.

## 13. Two copies of data make rollback harder than it sounds

If a new service holds its own state, routing back to the old implementation does not restore the data to its previous state. The old path may be missing writes accepted by the new path; if both continue to accept writes, they may diverge. Software rollback and data rollback are separate operations.

Figure 13.7 in *Microservices Patterns* shows a controlled case: Delivery Service owns the authoritative data, while old Delivery fields in `Order` are copied back so callers that have not moved can still read them. The old copy is read-only, so this is not dual-writing to two sources. After callers move gradually, the team can stop the replication and remove the compatibility fields if nobody still uses them.

Before switching, decide how consistent the copies must be. If every reader must see the same value immediately, keeping one place as the sole read/write source is often easier to reason about. A shared database or view may be a short-term bridge, but needs an exit plan because its coupling remains.

If the business can tolerate a delay, the data can be synchronized gradually. The team then needs to measure the delay, detect missing records, and know what to do if the systems fail to converge.

The Chapter 13 DeliveryService example uses a toggle to route between the monolith implementation and a proxy to the service. That can change the execution path, but it cannot restore data written by the new path. If traffic must return to the old implementation, identify which operations committed at the service and account for that state before the old path resumes writes; code rollback and data rollback remain separate. Likewise, removing the old delivery-management logic does not mean the compatibility fields can be deleted immediately: the replica may still serve old readers until those consumers move and the copy has no remaining purpose.

Figure 4-12 places invoice data in both the monolith and Invoice Service while a strangler migration switches traffic. If traffic returns to the old path, the old database must contain changes already written to the new service; changing the route does not restore state by itself. The book warns against moving all the code and data in one big step: if the new service has accepted writes and we switch back to the monolith without synchronizing them, those changes may be lost.

## 14. Move the database through explicit states

A safe migration is not one copy command followed by changing a connection string. It has distinct states: copy initial data, catch up with changes made during the copy, verify both sides, change the read source, change the write source, keep a rollback window, and then remove the old copy.

Each state needs an authoritative writer and a condition for moving to the next one. Recording the current state helps on-call staff know which side is authoritative, which commands are still running, and whether switching back is safe.

If no one can answer “Which side is the source of truth right now?” in one sentence, the cutover is not clear enough to start.

The chapter illustrates these states with a consolidated medical-record system for Danish citizens. It initially used MySQL, then chose Riak in the hope of scaling the load and improving resilience. Because these are important medical records, the system could not simply be taken offline or risk losing data. The application handled synchronization: MySQL remained authoritative at first; after the new path was verified, Riak became authoritative and MySQL was retired.

## 15. Backfill needs a snapshot and a starting point for catch-up

Suppose the old database keeps accepting writes while the team copies millions of invoices to a new database. If rows are copied without recording when the copy began, a row may change after it has already been copied; the new database will hold stale data without knowing it.

Tie the backfill to a snapshot or identifiable watermark, such as a transaction-log position. After loading the snapshot, apply changes made after that watermark. CDC is one common way to catch up; another batch method still needs a way to identify which changes have not been transferred.

Records should have stable keys, and reloading them should tolerate retries. If the same change is processed twice, the result must not create another invoice or overwrite a newer version.

For the initial load, the team bulk-exported data from MySQL and imported it into Riak while the old system kept running (Figure 4-13). New writes could occur during the copy; after the import, a CDC stream applied changes made since the snapshot so Riak could catch up before the new application version was deployed. Footnote 3 points to Kresten Krab Thorup’s talk, “Riak on Drugs (and the Other Way Around),” for more detail about this migration.

## 16. Start writing to both places while still reading the old source

After backfill and catch-up, the application can write to the old and new databases while continuing to read from the old one. The goal is to validate the new write path, mapping, performance, and recovery without letting new results affect users yet.

If a write succeeds in the old database and fails in the new one, the system must not silently report that the entire operation succeeded. Record what is missing, retry safely, and alert when the delay exceeds the agreed limit. An outbox or CDC can make the change path more reliable than independent writes from multiple callers.

At this stage, the old database remains authoritative; the new database is being verified. Writing to two places does not make the operation atomic.

In Step 2, the new application version writes each change to both MySQL and Riak but continues reading from MySQL (Figure 4-14). The goal is to verify dual writes and see whether Riak meets the requirements before its data affects users. MySQL remains authoritative; if Riak fails, the application can still read from the old system.

## 17. Move reads first and keep a controlled recovery path

Once checks show that the new copy is caught up and its queries are correct, move a group of readers or a cohort to the new database. Keep a reverse copy for a defined period if it is needed for recovery.

Be explicit about write direction. After cutover, the new database may be authoritative, while the old one receives only a projection for the rollback path. If both applications can independently write to both places, they are no longer a primary and a replica under a simple rule; conflict resolution has become a bidirectional synchronization problem.

A rollback window with an end date prevents the old mirror from lasting indefinitely and attracting new consumers.

In Step 3, after reads from Riak have been verified, the application switches its reads and authority to Riak while continuing to write to both databases during a recovery period (Figure 4-15). Once the team has enough confidence, it can remove the old MySQL schema. Keeping both destinations written is a migration-window choice; it does not mean both are authoritative.

## 18. A tracer write transfers ownership one small slice at a time

The team does not always need to move every field in a domain at once. A tracer write allows one slice of data and its consumers to move gradually; the team observes it and expands the next slice. For example, Invoice Service can receive basic invoice data first, then contact information, then payment data as contracts and consumers become ready.

Two copies may exist during this transition. In return, each release is smaller and the team can verify one part at a time. A consumer should switch to the new source only when the data and behavior it needs are available; if it still needs a field that exists only in the monolith, the migration is not complete for that consumer.

For each slice, identify the current owner, writers, readers, copies, metrics, and stop conditions.

Figure 4-18 calls this a *tracer write*: the existing system keeps its record and current source of truth, but each change is also written through the new service interface. During the move, the book accepts two sources of truth temporarily; in return, the team can migrate in small steps instead of one large cutover. Synchronization between the two sides must be designed carefully.

Figure 4-19 divides the invoice data into slices: synchronize basic invoice data first, then contact details, and finally payment information. A consumer moves to the new source only after the data and behavior it needs have moved; if it still needs a field available only in the monolith, it stays on the old source. The goal is to move both the monolith and external consumers to Invoice Service. Figure 4-20 shows how the old source can be retired one slice at a time; stop synchronization only after the last consumer has left it.

## 19. Three synchronization approaches have different risks

The team can send every write to one source and synchronize the other; send the same write to both; or allow callers to write to either source and synchronize in both directions. The first keeps one clear decision point but needs a reliable change stream. In the second, callers may have to deal with partial success if the two independent requests do not both succeed. The third must resolve conflicts, update order, and synchronization loops.

When possible, avoid letting each caller choose which database to write. Choose one authority per phase, one traceable write path, and an ownership-transfer rule. If dual writes are used, define what happens when one branch fails and how a retry avoids duplicate effects.

Two databases containing the same data at one moment does not prove the synchronization process is always correct.

The “Where to Use” discussion distinguishes one application from two systems writing together. Application-level synchronization fits better when the schema should be split before the code and one active functional path can be controlled at a time. Figure 4-16 shows the monolith retaining invoice functionality, reading and writing its old database, and copying changes to Invoice DB. If both the monolith and microservice can accept invoice writes, each must keep synchronization correct; a failure on either side can leave the data inconsistent. This becomes especially difficult when a canary sends requests to both implementations at the same time. Use the pattern only when the system can make clear which side handles writes at each stage.

The book distinguishes three approaches: (1) send every write to one source and synchronize the other; (2) have the client or an intermediary send the same request to both; or (3) let clients write to either side and synchronize in both directions. Avoid the third because conflicts and “which copy wins” are difficult to control. All three have a window in which the copies are inconsistent: a nightly batch may leave data up to 24 hours out of date, while continuous CDC may reduce the window to seconds or less. Choose a delay that meets the business need, not simply what the current system already provides.

Success cannot be inferred just because a synchronization job is still running. The book calls for reconciliation—sometimes only a few SQL queries across both databases—and recommends running the new source in production for a while before consumers depend on it. Move callers only after the data is trusted.

Figure 4-17 makes the harder case explicit: both the monolith and Invoice Microservice read and write invoice data across the two databases. When either can change the same state, synchronization must handle both directions and failures between writes; this is no longer a simple primary-and-replica setup.

The “Where to Use It” discussion emphasizes that building and operating synchronization is often the hardest part. Avoid bidirectional synchronization where possible; an existing CDC pipeline or event system provides some of the needed building blocks. The acceptable inconsistency window is a business decision: requiring an almost immediate copy makes synchronization and failure handling harder.

## 20. Reconciliation tells you whether the copies really converge

A lag metric shows how far behind the pipeline is, but not whether a record was lost or mapped incorrectly. Reconciliation can compare counts by partition, checksums, versions, or meaningful business queries. Choose a method suited to the data that does not overload the primary.

When a difference appears, the team must classify it: an event has not arrived, a consumer failed, a source record changed outside the expected path, or a mapping is wrong. Then it needs a repair procedure that can run safely more than once and leaves an audit trail. Do not automatically overwrite one side with the other before deciding which source is authoritative.

Running the new service without real traffic for an observation period is useful, but it does not replace reconciliation.

In Newman’s account, reconciliation can start with a few SQL queries against both sides to detect synchronization problems. Running the new source in production without real consumers gives the team time to observe synchronization before shifting traffic; it does not replace comparison checks. The observation period should be long enough to reveal errors that occur only under a particular load or update type.

The book recommends reconciliation to confirm that synchronization is actually working; sometimes a few SQL queries across both databases are enough to find differences. One check is to run the new source in production without consumers depending on it, observe it long enough, and only then move traffic. This observation complements reconciliation; it does not replace it.

## 21. The Square case shows why a tracer write should follow the domain

The Square example starts with one Order concept that covers a customer’s purchase, restaurant preparation, and courier delivery. Fulfillments Service takes the data needed for restaurant and delivery workflows. A background worker creates the new data through the service API instead of inserting directly into its database; a feature flag can stop the worker if problems occur.

After that, fulfillment-related changes are synchronized to both systems. Not every Order change needs to be copied: only fields needed by restaurant or delivery consumers. Once the replica is reliable, consumers move to the new service in stages. Square kept some duplicate data so that delivery information would remain visible if Fulfillments was unavailable, which means the synchronization also had to remain in place.

The lesson is not “always write twice.” It is to move the right slice of data, know which consumers need it, and account for the cost of keeping a copy.

In the Square case, one `Order` concept bundles three different workflows: the customer places and pays for food, the restaurant prepares it, and a courier picks it up and delivers it. These stakeholders need different meanings and change at different rates; making changes through the same Order concept created *delivery contention*. Fulfillments Service took the Order data needed for restaurant and delivery work so the team could develop and scale that part independently.

Figure 4-21 shows the first step: Fulfillments exposed only an API for creating the required records. A background worker read the relevant data from the old system and called the API instead of inserting directly into the new database. A feature flag could stop the worker if synchronization caused problems; the team ran it in production long enough to build confidence before removing the flag. Only Order changes needed by restaurant or delivery consumers had to move, not every Order change.

Figure 4-22 shows how later changes were synchronized: upstream code called both the existing system and Fulfillments APIs. The two requests were not atomic: one side could receive the change before the other, creating a period of eventual inconsistency. In this case synchronization was fast enough not to affect users. Figure 4-23 shows one event broadcast to both the existing system and Fulfillments. If the system already published Order events, both sides could consume the same event instead of making each client call two APIs; adding event infrastructure only for this migration would take substantial work, and the two consumers would still not process at the same time. Footnote 4 says Sangeeta Handa discussed Netflix using tracer write for data migration at QCon SF, and Daniel Bryant later wrote it up. This is a further reading reference, not proof that the pattern always fits.

Once Fulfillments held enough data, consumers moved to the new service gradually; the team could add functionality as needs became clear during each consumer move. The author says they could have split further into a restaurant service and a delivery-driver service, but the migration succeeded without splitting Fulfillments. Square also kept relevant Order data in the old system so it remained visible if Fulfillments was unavailable; that meant keeping synchronization in place. After confidence in the new service’s availability, the team could remove the background worker and dual update calls to simplify the system.

## 22. Separate logical data before deciding to separate database engines

Two services can have separate schemas on the same engine. Their permissions and structures are logically separated, while the engine remains a shared physical resource. If the engine fails or becomes overloaded, both schemas may be affected.

Separate engines can reduce contention and limit some failures, but also multiply backups, monitoring, capacity planning, failover, and cost. A highly available cluster does not remove every risk, but it may make additional clusters unnecessary.

Separate schemas logically before moving them physically so the team knows which data belongs to each owner. A dedicated engine cannot fix a schema that every service still treats as a shared contract.

Figure 4-24 shows two logically separate schemas on one database engine; Figure 4-25 moves each schema to its own physical engine. Logical and physical separation solve different problems. Separate logical schemas help teams change independently and hide data details; separate engines can reduce resource contention, improve throughput/latency, and isolate some failures. But schemas on one engine can still fail together when that engine goes down. HA, multi-primary, or warm failover can reduce risk, while more clusters add time, operational work, and license costs. If views must cross schemas, the source database and the schema hosting the view may need the same engine; logical separation therefore comes before physical separation.

## 23. Split the database before the code

Separating schemas while the code still runs together can reveal cross-boundary queries, joins moved into the application, and transactions that used to be local but no longer are. If performance or consistency is a major concern, discovering these effects before separating processes may be valuable.

In return, the code is still deployed together, so short-term deployment benefits may be small. If the monolith is a black box that cannot be changed, this approach may not be possible. Choose this order when learning about data paths matters more than getting a separate service early.

After the experiment, if the new schema makes an important use case too slow or breaks a difficult invariant, the team can revise the boundary before introducing another network hop.

Figure 4-26 shows an initial schema split while the monolith code is still deployed together. After the split, one action may need calls to multiple databases and an in-memory join instead of one `SELECT`; a transaction that was atomic within one schema no longer guarantees integrity across two schemas. In return, the team can revert or adjust the data split without changing service consumers. The author considers this when performance or consistency is a particular concern; it gives little short-term deployment benefit and is unavailable if the monolith is a black box that cannot be changed.

## 24. Split the code first for early progress, but do not let the shared schema become the destination

Splitting the application tier first gives the team an independently deployable service and a clearer view of the data that service actually needs. Figure 4-29 shows this initial step: the monolith and the new service both access one schema containing all the data. The team has made early progress, but data ownership has not yet moved.

The risk is stopping halfway. When code moves to another service but the schema remains shared, a join that used to run in SQL may become several calls or application-tier composition. The team may discover the performance cost and coupling only after investing in the application boundary. Newman describes JustSocial using this approach successfully during its microservices migration, but the important point is that it continued to separate the data rather than treating the shared database as the end state.

Before choosing this order, ask whether the team will actually complete the data split for the new service. Record the next step and who owns it; otherwise, an independently deployed service may remain dependent on the shared schema for a long time.

There is no single correct order for every system. If the monolith can be changed and performance or data consistency is a major concern, splitting the schema first exposes query and transaction effects early. Otherwise, splitting the code first may help reveal which data the new service needs. Choose based on domain maturity, how much of the system can be changed, and the risks in each data path.

## 25. Avoid splitting the code and database in one large step

Splitting the process, API, and schema together is a larger change; the team must wait longer to learn whether the decomposition decision was sound. Figure 4-33 shows code and data moving in one step. Newman recommends avoiding this approach and splitting the application tier or schema first so the effect of each decision can be assessed.

If the monolith can be changed and the main risk is data performance or consistency, starting with the schema can expose affected queries and transactions early. If an independently deployable service is needed sooner, starting with the code can reveal its data-access paths—but the team still needs a step that completes data ownership. This is a choice for the situation, not a universal rule.

## 26. Version schema changes like code changes

A database has state, so changing its schema is not like changing a pure function. Record each change as an ordered migration script in version control. Development, test, and production environments may be at different versions; migration tooling helps track which script has run on which schema.

Prefer changes that can be applied in stages: add a new column or structure, switch the code, backfill, then remove the old structure after no consumers remain. A script that runs locally but cannot tell what state production is in is not enough to operate safely.

Tooling helps apply a controlled history of changes. It cannot decide which invariants a new schema must preserve or how the rollout should be sequenced.

The book uses DBDeploy as an example of a migration tool: each schema change is a deterministic SQL script, and a table in each schema records which scripts have been applied. The author notes DBDeploy was already defunct when writing and points to FlywayDB or a similar tool. The durable lesson is broader than a product name: keep every delta script in version control so it can be applied in order in development, test, and production.

## 27. Repositories by bounded context reveal which code reads which tables

If every query lives in one shared repository, it is hard to tell which part of the code uses which table. Splitting repositories or mapping layers by domain context connects code to schema: which album table Catalog reads, how Finance writes the ledger, and where Warehouse updates stock.

This is a useful map, but it does not show every dependency. Foreign keys, triggers, views, stored procedures, and background jobs may connect tables even when the application code does not call them directly. A schema diagram generated by a tool such as SchemaSpy can reveal some of the database structure that remains hidden.

Combine the code map with the schema map before choosing which tables to move. If you look only at packages, you may miss a constraint the engine is enforcing for you.

Figure 4-27 splits repository/mapping layers by bounded context; with Hibernate, each context’s mapping file helps identify which code uses which tables. This does not reveal every relationship enforced by the database: Finance may use a ledger table and Catalog a line-item table while a foreign key connects them invisibly to the repository map. The book names SchemaSpy as an example tool for drawing table relationships. Combining the code map with a schema diagram helps expose seams and coupling before choosing tables to move.

## 28. A database per bounded context does not require a microservice per context

An application can be organized into bounded contexts with separate schemas even while it is deployed as a modular monolith. For example, a small team may deploy one Revenue service but keep schemas for three contexts, avoiding shared tables while preserving the option to separate them later.

This adds schema-management work, but can let more people work in the same application without accidentally accessing one another’s data. It also preserves a choice while the boundary is still being validated.

If the system remains one process several years later but has clear code and data boundaries, that is not a failed migration. Do not split into processes just to complete an architecture diagram.

The ThoughtWorks example uses one Revenue service for three bounded contexts supporting revenue calculation and forecasting. The team had only three people, so splitting into three microservices did not justify the extra operational work; they deployed one Revenue service while keeping three isolated data/schema areas (Figure 4-28). Years later, the system was still a modular monolith with multiple associated databases/schemas and had never needed process separation. Clear data boundaries can help even when separate service boundaries are unnecessary.

The author also says he nearly always recommends schema separation for a brand-new system: domain boundaries are often not stable enough to begin with microservices, while separate schemas provide a middle step that reduces coupling and preserves the option to split processes later. This is a deliberate starting point, not a recommendation to keep a shared schema forever.


## 29. The monolith can remain the data-access layer for data it still manages

If the Employee state is still managed by the monolith, Invoice Service should call the Employee API instead of accessing the Employee table directly. The monolith can return a projection or accept a valid state-transition request; the interface helps the new service avoid depending on the internal schema.

This may take little more work than opening database access, while reducing implementation coupling and creating a clearer path to testing. It also helps the team understand what consumers need before deciding whether to extract Employee into a service. The book says the pattern is especially useful if the new service is effectively stateless; it can also work when the service has state but the monolith still manages that data’s transitions.

Use this pattern when the monolith truly remains the owner. If Invoice Service should own invoice state, calling back to the monolith just to keep writing invoices delays the needed transfer.

Figure 4-30 shows Invoice Service calling an Employee API hosted by the monolith instead of accessing the Employee table directly. If Employee later becomes its own service, Figure 4-31 shows the API, state-transition logic, and data moving across the new boundary together. This is especially useful when the new service mostly needs to read data or the monolith still owns its state changes; it isolates the consumer from the internal schema without requiring ownership to move immediately.


## 30. Store new data in a new schema from the start

During a long migration, the new service may need old data it does not yet own; it may also create a new kind of data the monolith never had. Do not put new tables into the shared database simply because some old queries still need to read it.

For example, Invoice Service may temporarily read old invoices from the monolith while storing new reviews in its own schema. A reviewer table maps employees to Invoice IDs; this is new Invoice Service data and does not need to enlarge the shared database. As old data is separated, move it table by table or capability by capability.

If a foreign key in the new table points into the old database, record that relationship and how it will be replaced; do not pretend the engine still enforces integrity across two physical databases.

Figure 4-32 shows Invoice Service reading old invoices directly from the monolith schema while writing new review data to its own Invoice schema. This lets the team move old data table by table while keeping new functionality from enlarging the shared database. If a relationship such as `review.invoice_id` points to data that remains in the monolith, it crosses the boundary; after the schemas move to separate engines, an ordinary foreign key cannot be enforced by both databases.


## 31. Split a table along ownership boundaries when it mixes contexts

Most examples in the chapter use relational databases. Some NoSQL databases have different schema and constraint behavior; adapt the parts that depend on foreign keys, while keeping the broader principles of ownership and business meaning.

Figure 4-34 starts with an `Item` table shared by Catalog and Warehouse: one row contains both item information and stock level. It can be split into `CatalogItem`, owned by Catalog, and `StockItem`, owned by Warehouse. An incremental migration can split the tables inside the existing schema first, then separate the schemas. While both tables share a schema, the database can still enforce a foreign key from `StockItem`’s SKU to `CatalogItem`; after they move to separate databases, no single engine can enforce that relationship. Do not confuse a reference checked only in code with a database-enforced constraint.

A harder case is one column updated by several workflows. In Figure 4-35, Customer Management changes `Customer.Status` from `NOT_VERIFIED` to `VERIFIED` when a customer confirms an email; Finance changes it from `VERIFIED` to `SUSPENDED` when a bill is unpaid. Finance may initiate the suspension, but `Status` remains part of the customer model. The Customer service should own the state machine and validate transitions; Finance sends a request through the API instead of writing the column itself.

When choosing an owner, follow the meaning of the data and its valid business rules, not only the package currently updating the table. If two states actually represent separate concepts—such as identity verification and credit status—one `Status` column may be combining them and should be redesigned. Inspect both the data relationships and update paths before moving the table.

Figure 4-36 shows Finance sending a suspension request through Customer Management instead of updating the table directly. Once the relationship and state machine cross a service boundary, the database no longer protects the whole change as one former transaction did; the later part of the chapter examines the consequences in more depth.


## 32. Removing a foreign key moves relationship enforcement out of the database

The book opens this example on physical PDF p.190: Catalog stores albums in `Albums`, while `Ledger` records the amount received for each CD and an SKU identifying the item sold. Figure 4-37 on the next page shows the `Catalog ID` column in `Ledger` referring to an album SKU. R0190 includes this setup; the join and referential-integrity consequences continue in §§32–33.

In a monolith, `Ledger.CatalogID` may refer to an album in the `Albums` table. A foreign key does more than reject a nonexistent album ID; it tells the database how the tables relate so the engine can preserve referential integrity and optimize joins. Once Catalog and Finance move to separate databases, no engine can check the relationship for both sides.

One approach that sounds safe is to ask Finance whether the Ledger still refers to an album before Catalog deletes it. But after Finance replies “no,” a new transaction can write that `CatalogID` before Catalog deletes the row. Closing this race requires every path that creates a reference to coordinate with deletion—often through locks or cross-service coordination. Catalog must also know every consumer to ask, creating reverse dependencies and new failure modes. The author advises against using this check as a general guarantee.

The business relationship does not disappear when the foreign key is removed; only the enforcement location changes. The system can retain historical data, mark a record as unavailable, let consumers handle a missing reference, or keep both sides in one boundary when the invariant requires it. Decide from the meaning of the relationship and how users need to retrieve old data.

## 33. A database join can become a more expensive query across services

Figure 4-37 shows a month-end report for the best-selling CDs. The book’s example replaces “SKU 123 sold 400 copies and made $1,596” with the readable title *Born to Run* by Bruce Springsteen. While `Ledger` and `Albums` are in one database, Finance can run one `SELECT` joining the tables; the database enforces the foreign key from `Catalog ID` to the album SKU and performs the join internally.

After service extraction, Finance queries `Ledger` for `CatalogID`, price, and sale date for the month, then asks Catalog for the corresponding album details (Figure 4-38). The logical join is still needed, but it is no longer a local join: Finance runs one query, makes a network call, and receives results from Catalog. One database operation becomes multiple steps with their own latency, timeout, and failure behavior. A service boundary may be worthwhile, but the join is not free.

If the report runs only at month-end, its result may be bulk-loaded or aggressively cached. On a frequent read path, one request per SKU can become expensive; a bulk endpoint or local lookup can reduce round trips but changes freshness and operations. The book cites Jaeger as an example of tracing the duration of an operation across services. Measure real latency and compare it with the value of Catalog owning its data instead of assuming service calls will be fast enough.

## 34. Treat missing and deleted data as ordinary cases

When Finance asks Catalog for an album that Catalog no longer has, do not automatically treat it as an error that must fail the whole report. Finance can show “album information unavailable” for that SKU. With HTTP, `404 Not Found` says the resource cannot currently be found; `410 Gone` can indicate that it existed and was later removed. The distinction can help investigate inconsistency and deletion history.

If a consumer needs a local copy, Catalog could publish a deletion event so Finance updates it; however, a distributed state machine for cascading deletion can become overly complex. Another option is not to physically delete the record: mark the album unavailable with a status or move it to an archival “graveyard” table. Finance can still retrieve historical metadata.

The author suggests considering both retaining the album and making Finance resilient to a missing record—for example, if Catalog is restored to an earlier state after corruption. If the system must programmatically reconstruct past entity versions, footnote 5 says historical data in a relational database can become complicated and suggests exploring event sourcing; that is an avenue for substantial history requirements, not a requirement for every application.

A foreign-key relationship must also be evaluated against aggregate boundaries. `Album` and `LedgerEntry` may have different lifecycles, so a ledger entry can remain after an album stops being sold. By contrast, an `Order` and its `OrderLine` records are often one aggregate: moving the lines to a separate owner can break order invariants. If both sides must change together, consider moving them together instead of assuming an API call replaces a transaction.

## 35. Static reference data has several ownership options

Country codes are an example of data that is small, used in several places, and changes infrequently. Figure 4-39 shows Warehouse and Finance both reading a country-code table in the monolith. Before turning this into a service or shared schema, ask what each consumer does with the code and whether a missing or stale copy can break business behavior.

Each service can keep its own copy, services can read a shared schema, the data can be packaged as a library/configuration, or a reference-data service can own it. These options differ in update frequency, size, join patterns, authority, and coupling cost. The book emphasizes looking at usage: two places having a table with the same name does not mean they must depend on one shared source.

## 36. A local copy is reasonable when divergence cannot break the business

Figure 4-40 shows Warehouse and Finance keeping separate `Country Code` copies. The book’s example shows why the copies can differ without necessarily causing a problem: Warehouse uses the code to record where a product was made; if it does not stock CDs made in South Sudan, not knowing that code does not affect its work. Finance needs the code to record sales to customers in South Sudan, so a missing value can block Finance’s business. The same value is used for different purposes in different bounded contexts.

If data is used only inside each service and is not part of a shared rule, accepting a divergence window may cost less than adding a runtime dependency. A background job can shorten the window, but frequent synchronization does not guarantee that every copy is identical at every moment. When services need the same code to communicate or preserve a shared invariant, unmanaged copies become a risk.

The author says to use this approach rarely, for example with a large dataset where services do not all need to see exactly the same value; UK postal-code mapping is given as large data updated periodically. If a difference could violate a legal obligation or a contract between services, do not choose duplication only because local reads are faster. At the time the book was written, the author also uses South Sudan’s recognition in 2011 to illustrate how infrequently country-code data changes; that is a historical example in the book, not a guarantee that country-code data never changes today.

## 37. A shared reference schema is a versioned contract

If services need one authoritative source for country codes, the data can live in a separate reference schema instead of a dedicated service. Figure 4-41 shows Warehouse and Finance reading one `Country Code` table while keeping their business schemas separate. This avoids divergent copies and can fit a large dataset or consumers that need direct joins.

To join a business schema with the reference schema, they usually need to live on the same physical database engine. That preserves a shared operational dependency and failure domain; the logical boundary is clearer, but the engines are not independent.

Because multiple services depend on the structure, treat the schema as an interface: give it an owner, permissions, a version, and a change process. If renaming a column breaks queries across services, the schema is already a public contract even without an HTTP endpoint. Choose this only when the value of one shared read source or joins is worth the physical coupling.

## 38. A library or configuration file fits small, rarely changing data

The book uses country codes as an example: at the time of writing, the ISO 3166-1 list contained 249 entries. Figure 4-42 shows each service using a shared Java library with a `Country` enum. For a small set that changes rarely, the library provides local reads without a network request; Kief Morris is cited on the fit: data should be small, change rarely, or come with enough advance notice. Clothing sizes and inseam measurements are similar examples. This also assumes the services can share the library; a mix of technology stacks may make one common library impractical.

The difficulty appears when every service must receive the same change immediately. If a new country code requires all services to use the new version, the team must redeploy them together—a lock-step release that conflicts with independent deployment. Randy Shoup described a Stitch Fix dataset gaining a new color: every service using that datatype needed an update, but substantial lead time let teams roll it out gradually. South Sudan became independent in July 2011, six months after its referendum; the book uses that notice period to illustrate a coordinated country-code update. Figure 4-43 shows Warehouse still using `CountryCodes-v1.jar`, which lacks South Sudan, while Finance has deployed v2, so production can run different versions. Even with advance notice, the team cannot guarantee every consumer has updated to the same version.

A simple variation is to store the data in a properties or JSON file instead of code. Both libraries and configuration need a visible version or data-update time so the team can tell which service has which copy. Footnote 6 identifies ISO 3166-1 as the country-code standard; footnote 7 cites Kief Morris on when shared libraries fit.

## 39. Create a reference-data service only when it has a real responsibility

Figure 4-44 puts country codes behind a service. This fits when an owner manages the data lifecycle and update endpoint; the service can hold 249 entries in memory and may not need a datastore. It can also publish an event when a mapping changes so consumers refresh caches (Figure 4-45). For slowly changing data, a client cache and TTL may be enough; not every read needs a live service request.

Weigh the benefit against the cost: a network dependency, latency, deployment, alerts, and provisioning effort. The author describes a project at a large UK bank that took nearly a year and more than ten teams to approve the first release; in that environment, a service just for country codes may not be worthwhile. If a service template or serverless platform can put a simple API into production in a day, the cost is very different. Footnote 7 cites Kief Morris, *Infrastructure as Code: Managing Servers in the Cloud* (2016), in the account of provisioning and approval effort.

A reference-data service has a clearer reason when its code truly owns the state machine and update rules, provides an update API, publishes change events, or gives tests a convenient endpoint to stub. Azure Cloud Functions and AWS Lambda are cited as Function-as-a-Service examples for a simple API; these are examples from the book, not a requirement to use those products. Before creating a service, ask whether local copies, a library, or a schema solve the need with less coupling.

## 40. Choose a reference-data pattern from the actual need

These choices do not form one fixed hierarchy. Start by asking how consistent the data must be and how consumers use it:

| Primary need | Possible starting point | What to accept |
| --- | --- | --- |
| Small set, rare changes, temporary version skew is harmless | Library or configuration | Services may run different versions; make versions visible |
| Large or complex dataset, each service needs local reads/joins | Separate copy in each service schema | An update process; some copies may temporarily diverge |
| Several services need one shared structure or SQL joins | Shared reference schema | The schema is a contract and often shares one database engine |
| Data lifecycle, update rules, API, or events belong to one owner | Reference-data service | Added network and operations; do not create it if the benefit is too small |

In “What would I do?”, the author chooses a library for simple, small data that need not be identical across all services at every moment; for a more complex or larger dataset, he leans toward a local database for each service. If services must remain consistent with one another, he leans toward a data-owning service. A shared schema can still be an option when a dedicated service is too costly to justify. Let business consistency and delivery cost decide, rather than letting a desire to avoid duplicate data decide by itself.

## 41. ACID transactions remain, but cross-service atomicity does not

Database transactions make data changes easier to reason about: operations within a transaction complete together or are rolled back together, so state does not remain halfway through a change. ACID describes four properties:

- **Atomicity:** all operations succeed together or none is applied.
- **Consistency:** a transaction moves data from one valid state to another under the chosen constraints and application rules.
- **Isolation:** concurrent transactions do not see each other’s uncommitted intermediate changes, according to the selected isolation level.
- **Durability:** after a successful commit, the data survives the system failures the database promises to handle.

Databases do not all provide the same ACID scope. The book describes its publication-era context: the author says the relational databases he had used provided ACID transactions, while some NoSQL systems at the time limited atomicity to one document. Footnote 8 says MongoDB 4.0 had just added multi-document transactions; this is a time-of-publication detail, not a current database-capability comparison. Footnote 9 recommends *Designing Data-Intensive Applications* for a deeper treatment; that book covers transactions in its own dedicated material.

The onboarding example on p205 changes `Customer.Status` from `PENDING` to `VERIFIED` and removes the matching row from `PendingEnrollments`. Figure 4-46 puts both changes inside one transactional boundary: either both commit or neither change is applied. Figure 4-47 splits Customer and Enrollment into two boundaries with two transactions; one side can now commit while the other fails. The Figure 4-47 caption says Invoice/Order, but the diagram and surrounding text show Customer/PendingEnrollments; that is the example being illustrated. The first property lost across the boundary is atomicity; consistency, isolation, and durability inside each database do not simply disappear.

Identify which intermediate states can occur and how the workflow handles them. The transaction boundary is part of the data boundary: if two changes must always commit together, they may not belong to independent owners yet.

## 42. Two-phase commit votes first and decides afterward

2PC has two phases. Figure 4-48 illustrates the voting phase: the coordinator asks each participant whether it can carry out the change. A participant does not write the change immediately; it promises that it will still be able to perform it later. To keep that promise, Worker A may need to lock the specific Customer record so another operation cannot delete it or invalidate the condition. If any participant votes no, the coordinator sends abort so participants can clean up locally and release locks. If everyone agrees, the coordinator moves to the commit phase and sends its decision for participants to apply the changes; Figure 4-49 shows this phase.

A “yes” in the first phase is not the final result. The participant must remain able to fulfill its promise when the later commit arrives. Because the coordinator sends commit to participants separately, changes do not become visible at the same instant: an observer outside the coordinator may see Customer updated while PendingEnrollments has not yet been deleted. That window loses the isolation normally expected from one transaction. A participant that votes yes but does not respond to the later commit request also creates a difficult state; some failures recover automatically, while others require manual unpicking.

This is a coordination algorithm with concrete assumptions and failure modes, not a wrapper that makes local transactions automatically span services.

## 43. 2PC keeps its promise by holding resources and time

A participant may lock a row to ensure that no one changes a condition that would invalidate the later commit. At its core, 2PC coordinates distributed locks among multiple participants. Deadlocks are difficult in one process; with locks held in different places, the coordinator and participants must also communicate over the network. More participants, higher latency, a larger write scope, or a longer operation make the transaction slower and keep resources locked longer. That is why 2PC is typically limited to very short operations; an unresponsive participant after voting can also require manual recovery.

Figure 4-49 makes the staggered commit visible: commit messages can arrive at different times, so do not assume outside readers never see an intermediate state. This is not just an extra round trip: it affects isolation and how long locks are held.

In this chapter, the author recommends avoiding distributed transactions such as 2PC to coordinate state changes across microservices. If a group of state and invariants can only be preserved with an ACID transaction, keep that data and the function that manages it in one database and one service (or in the monolith); separate another area first and return to the difficult boundary later. This is the chapter’s recommendation for microservice decomposition, not a claim that every system or protocol must never use 2PC.

## 44. A saga splits a long process into local transactions

Sagas were first proposed for long-lived transactions (LLTs): processes lasting minutes, hours, or days that still need to update a database. Footnote 10 cites the original paper by Hector Garcia-Molina and Kenneth Salem, “Sagas,” *ACM SIGMOD Record* 16(3), 1987, pp.249–259. If one database transaction spans the full lifecycle, many rows or entire tables may remain locked for a long time. Breaking the process into short, independent transactions reduces lock scope and duration, and therefore contention. The same model can coordinate changes across services.

A saga models the business process as an explicit sequence of steps. Each service changes its state in a local transaction, then the process moves to the next step. This avoids holding locks across several services or for hours, but a saga is not one large ACID transaction: each subtransaction can have local atomicity, while the saga as a whole does not. A saga gives us enough information to know where the process is and reason about that state; the team still has to decide the business meaning of the next action.

In Figure 4-50, order fulfillment checks and reserves stock in Warehouse, takes payment through Payment Gateway, awards points in Loyalty, and then packages and ships through Warehouse. Each operation is a separate business step; each service’s change can be committed in a local ACID transaction. Figure 4-51 shows packaging fail because the item cannot be found, after the reservation, payment, and loyalty points have succeeded. The system now has committed effects and cannot pretend the whole process never ran.

When a step fails after earlier transactions have committed, those effects are still real state that the process must handle. [The Saga note on compensation and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) explains how to model and recover from such workflows.

A saga makes the business process explicit. In return, the team must persist its progress, handle errors, and know how to recover each state. The next section distinguishes backward recovery with compensation from forward recovery with retries; a workflow can combine both according to its business rules.

The FTGO example in *Microservices Patterns* starts with one `createOrder()` transaction in the monolith and then splits it into local transactions: the monolith creates an Order in `APPROVAL_PENDING` and verifies the consumer; Kitchen Service validates the order and creates a Ticket in `CREATE_PENDING`; the monolith authorizes the card and changes the Order to `APPROVED`; finally, Kitchen Service changes the Ticket to `AWAITING_ACCEPTANCE`. Each step commits separately, so intermediate states are part of the real model rather than hidden inside one global transaction.

The terminology helps describe failure precisely: a *compensatable transaction* may need a compensating transaction; the *pivot transaction* is the decision point before which the saga can be canceled and after which the workflow must proceed to completion; following *retriable transactions* are designed to retry until they succeed. A *countermeasure* handles the lack of full isolation between sagas; a *semantic lock* is a flag on a record indicating that a saga is updating it. These terms describe roles in a workflow; they do not create failure guarantees by themselves.

## 45. Compensation is a semantic rollback, not a way to erase history

### Saga recovery can go backward, forward, or combine both

When a step fails, **backward recovery** uses compensating transactions to address changes that already committed. **Forward recovery** resumes from the failure by retrying the unfinished step; to retry after a process stops, the system must persist enough information to know where to resume and with what data. A business process may choose one approach or combine them. In the fulfillment example, a packaging failure could lead to canceling the order or placing the item on back order; that is a business decision, not something the Saga infers by itself.

Compensation is a new transaction intended to bring the system to an acceptable business state after earlier steps have committed. It cannot unsend an email or make a payment appear never to have happened; the system may need to send a correction or create a separate refund transaction. The record of an aborted saga may still be needed for audit and customer support.

In the order example, if Ticket creation fails after the Order has been written, the saga may need to compensate for that first Order step. `APPROVAL_PENDING` is not the compensation: it is a semantic lock showing that the Order is not yet approved and helping other code avoid treating it as complete. Adding this state to the monolith may require changes to many commands and places that read Order. Reordering extraction so a monolith transaction is the pivot can move the compensation requirement to the new service; decide based on failure ordering and business rules, not solely to avoid changing old code.

In Newman’s Figure 4-52, after packaging fails, Warehouse releases reserved stock, Payment Gateway refunds the payment, and Loyalty removes the points. These are new transactions that may remain in the history; an email that has been sent cannot be recalled, so the system may need to send a correction. The aborted order record may still help with audit and customer support.

Figure 4-53 reorders fulfillment so points are awarded only after the package has been dispatched. If packaging or dispatch fails, no points have been awarded and Loyalty needs no compensation. When business rules allow, moving a likely-to-fail step earlier can stop the process before it creates more effects to compensate; conversely, if a compensation is difficult to implement, consider moving its step later so some failures happen before that step runs. Any reordering must preserve the business meaning of the workflow.

Some failures should move forward instead of canceling: if the carrier has no space today, retry dispatch and send the case to a person if retry does not resolve it. A Saga can therefore combine backward and forward recovery for different failures.

Call compensation a rollback only after stating what can be compensated, what cannot be undone, and who follows up when compensation itself fails.

## 46. Orchestration and choreography place process knowledge in different places

Newman’s two figures show the same order-fulfillment process with its knowledge organized differently. Figure 4-54 puts the sequence in `Order Processor`; Figure 4-55 lets each service react to an event from the preceding step.

With **orchestration**, `Order Processor` calls Warehouse, Payment Gateway, and Loyalty through request/response, selects the next step, and decides what to do when a call fails — including whether to run compensation. Looking at the orchestrator makes the process easier to understand, but it must know about the participating services and therefore creates domain coupling. If business rules move into the orchestrator, the data-owning services become passive executors. Each service still needs its local state machine and behavior; separate orchestrators for orders, returns, or goods receiving can reuse Warehouse capabilities without putting every workflow in one place.

The book is cautious about BPM tools: the assumption that nondevelopers will define the flow often did not match the author’s experience; some tools use GUIs and make version control or testing difficult. If developers implement the process, the author recommends managing it as code and projecting a diagram from that code when the team needs one for onboarding or operations. The book says feedback on more developer-friendly BPM tools is mixed, although some teams have used them successfully. Camunda and Zeebe are open-source frameworks for microservice developers named in the book at publication time, not default choices.

With **choreography**, services receive events they care about and perform their own work. Figure 4-55 follows `Order Placed` → `Stock reserved` → `Payment taken` → `Points awarded` → `Order shipped`, published by Warehouse, Payment Gateway, Loyalty, and then Warehouse. If stock is insufficient, Warehouse can publish an `Insufficient Stock` event that moves the order toward cancellation. Events are broadcast rather than addressed to one predetermined service. A topic lets multiple consumers receive the same event type; Recommendation can listen to `Order Placed` and build a database of music suggestions without fulfillment knowing that service exists. Participants have fewer direct dependencies, but the flow and Saga state are distributed, making it harder to see where work is stuck or compensation is needed.

Put the same correlation ID on every Saga event and build a state projection by consuming the event history. This view helps an operator or an automated process see where each order stands, and may trigger a resolution action when a participant cannot resolve a problem itself. In the book’s model, a message broker manages reliable broadcast and durable delivery to subscribers; a topic lets interested parties receive events without knowing where they came from. The projection is the component that interprets event history as queryable business state.

The two styles can be combined in one Saga: for example, a larger fulfillment flow can use choreography between services while Warehouse orchestrates its own packaging and dispatch subflow. When mixing them, keep a clear way to reconstruct what happened and recover from failure. Newman leans toward choreography because, in his experience, the reduced coupling is usually worth the extra tracking complexity; that is the author’s view, not a rule for every team.

Newman also considers team boundaries: when one team owns the whole Saga, he is relaxed about orchestration because that coupling stays within one team’s remit. When several teams implement the workflow, he prefers a more decomposed choreography to distribute responsibility and let teams work more independently. This is the author’s experience, not a pattern-selection rule for every organization.

Footnote 12 points to nested Sagas as a way to model more complex processes, but Newman says the topic is outside the book’s scope: Hector Garcia-Molina et al., “Modeling Long-Running Activities as Nested Sagas,” *Data Engineering* 14, no. 1 (March 1991), pp.14–18. This note records it as further reading without extrapolating a nested-Saga mechanism from the brief reference.

## 47. Worked example: move the Billing table without creating two primaries

Suppose the monolith owns an `Invoice` table with `invoice_id`, `customer_id`, `amount`, `status`, and `updated_at`. We want to move invoices to Billing Service while keeping transactions safe. Add versions or a change watermark to distinguish old and new data; the process below is a design example, not a measurement from a book.

1. **Backfill:** take a snapshot at watermark `W0` and load invoices into the new database. The monolith continues accepting writes and remains authoritative.
2. **Catch up:** apply CDC/events after `W0`, deduplicate by event ID, and ignore versions older than the current row. Measure lag, mapping errors, and unreconciled records.
3. **Mirror writes:** the monolith remains the authoritative writer; an outbox or CDC updates the new copy. The service reads in shadow to compare results, but users do not depend on it yet.
4. **Cut over:** after catch-up reaches zero or an agreed threshold, move one cohort of reads to the new service. Then transfer write authority through a step with clear fencing/versioning. The new database becomes authoritative; the old database receives only a mirror during the rollback window.
5. **Retire:** once consumers, reports, and reconciliation show that no old callers remain, stop mirroring, revoke credentials, and remove the old table on a recoverable schedule.

At each stage, only one side may decide which write is effective. Two copies can exist, but two independent writers should not both believe they are authoritative.

## 48. Change the condition: if lag rises, do not cut over just because the backfill finished

Suppose the snapshot has copied all rows, but CDC is 20 minutes behind while invoices continue to change. Equal row counts do not prove equal state; the backfill can be complete while recent changes have not arrived.

Stop expanding the cohort, keep the monolith authoritative, investigate consumer lag and mapping failures, then catch up and reconcile again. If Billing’s freshness threshold is shorter than 20 minutes, the cutover does not meet its requirement. If the new database is already authoritative, rollback must stop new writes, drain or reconcile the mirror, identify the highest version, and switch the writer only when the data is safe.

Transfer question: what prevents both databases from becoming the source of truth? One write owner in each phase, fenced writer permissions, verifiable versions/idempotency, explicit ownership-transfer conditions, and reconciliation. A feature flag alone does not provide these guarantees.

## 49. Further reading and source scope

From the data perspective, the Chapter 13 summary reinforces that extracting behavior also requires an explicit data decision: which service may write each field, which service needs a read copy, and how long the monolith must preserve its old schema. Delivery Service can own delivery schedules while copying them to the old schema for callers that have not moved. Track those readers and stop replication when they leave the old schema; removing the old write logic alone does not prove that the replica can be retired. Extracting Order History Service later may eliminate the need for this reverse copy. Extraction order also affects sagas and compensation when a cross-boundary operation still requires the monolith; see §§12–13 and §§41–46.

The end of Chapter 4 returns to incremental change: find seams, divide the work into manageable steps, and handle the new problems that appear at service boundaries. Decomposition can be painstaking and introduces coordination problems, but staged changes let a team control the work instead of treating migration as one large cutover. Connect this with §§12–25 on ownership and decomposition order and §§41–46 on transactions and Sagas.

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 4, PDF pp.142–223: shared databases, views, wrapping services, database-as-a-service interfaces, ownership, synchronization, tracer writes, decomposition order, schema patterns, foreign keys, static reference data, transactions, and Sagas. P.222 discusses team boundaries as a factor in orchestration/choreography and the trade-off between Sagas and distributed transactions; pp.222–223 summarize seam-based, incremental decomposition.
- Chris Richardson, *Microservices Patterns*, Chapter 13, PDF pp.458–502: service/monolith collaboration, replicas and query APIs, entity/table splitting, sagas, Delivery Service, and integration glue. W158 explains strangler, facade, ACL, and behavior migration in more depth.

The Danish medical-record, Square, MusicCorp, and fulfillment stories remain examples from the books. The Billing example in §§47–48 is a teaching scenario; its watermark, event ID, version, and lag threshold must be chosen for the real system.

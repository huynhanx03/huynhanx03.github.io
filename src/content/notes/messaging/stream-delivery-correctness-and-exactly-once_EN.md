---
title: "Pipeline Correctness and Exactly-Once Processing"
category: "Messaging"
tags: ["stream-processing", "exactly-once", "idempotency", "database", "integrity", "transactions"]
description: "Trace an event from Kafka through a transformation, database, and notification to identify exactly-once boundaries, handle retries, and verify end-to-end integrity."
updated: 2026-11-15
translationKey: "messaging/stream-delivery-correctness-and-exactly-once"
draft: false
---

A pipeline consumes an event from Kafka, updates a database, and sends a notification. On a diagram, that looks like three steps. But if the worker dies just after the database commits, Kafka may not know the work is done. If an email provider sends the message but its response is lost, the worker cannot tell whether it should retry or stop. A retry may rescue unfinished work—or create another copy of an effect that already happened.

So the useful question is not “Does this engine support exactly-once?” Ask instead: **which business outcome must remain correct, which pieces of state must change together, and what state remains after each possible crash?** Once the boundaries are concrete, exactly-once becomes a contract we can inspect instead of a marketing label.

## 1. Measure correctness by the business fact that must stay true

A message may be delivered twice while the business operation still has only one result. Conversely, a record may appear once in a topic while the application writes the wrong amount. The number of function calls or deliveries does not tell us by itself whether the data is correct.

Start with business invariants. For example: each payment ID creates at most one ledger entry; debits and credits balance; a notification is sent only for a recorded payment; a retry returns the same outcome as the original request. An invariant says what must remain true when a worker restarts, a request times out, or an event is delivered again.

From each invariant, work backward. Ask which step owns the relevant state, where it can commit independently, and how to detect drift. Starting this way prevents us from turning on a mode called “exactly-once” and assuming every other concern has been solved.

A bug in a stateless service often disappears after we fix the code and restart it; a bug written to a database or log can remain long after the faulty process is replaced. Stateful systems therefore need more careful design: we need a way to identify, verify, and repair incorrect changes after they become durable. Transactions are an important tool for controlling changes, but their protection depends on the actual isolation level and configuration. The word “consistency” without a concrete invariant does not tell us which application is safe.

Serializable transactions and atomic commit can provide strong semantics, but they often require coordination among participants and come with limits on scale, fault tolerance, or deployment across datacenters. DDIA also refers to Jepsen experiments that have shown advertised safety guarantees can differ from real behavior under network failures or crashes. Before relying on a guarantee, check the configuration, failure model, and evidence relevant to how the application uses the system; a feature name is not a substitute.

## 2. A pipeline has a source, a transformation, and a sink

A stream-processing path can be understood as three parts:

- **Source:** where an event is created or read, such as a Kafka topic.
- **Transformation:** code that validates, enriches, filters, aggregates, or decides what to do.
- **Sink:** where the result takes effect, such as another topic, a state store, a database, an API, email, or a file.

These parts may run inside one framework, but their data may belong to different services. A processor can call a remote system while handling a record and then write output to Kafka or a database. Calling all of it “one job” does not turn every storage system into one transaction.

Distinguish the **data path** from the **commit boundary**. An event may travel through `Kafka → transform → PostgreSQL → notification provider`, while Kafka, PostgreSQL, and the notification provider each have their own coordinator, durable state, and commit point.

## 3. At-most-once, at-least-once, and exactly-once describe different outcomes

Delivery terms describe what can happen when a failure interrupts processing:

| Processing mode | What it prioritizes | Possible outcome |
| --- | --- | --- |
| At-most-once | Do not process again after advancing the checkpoint | An effect may be lost if the checkpoint advances before the sink finishes writing |
| At-least-once | Advance the checkpoint only after the effect is accepted | Processing may repeat and create duplicate records or effects |
| Exactly-once within a boundary | A committed result is equivalent to applying the effect once inside the stated boundary | Code may run again, while the committed result is not duplicated within the protected scope |

Exactly-once does not mean the processor's code executes on the CPU only once. A system may rerun code after a crash, while transactions, checkpoints, and deduplication ensure that committed effects are equivalent to one application.

The book uses **effectively once** for the goal of consistently applying an update to a single source of truth despite producer, consumer, or broker failures. In its use cases, the phrase is sometimes used almost interchangeably with exactly once; in a design, still name the actual boundary and effect instead of treating either label as a universal guarantee. A processor may execute again because its offset or stream-time position was not committed. If each execution calls HTTP, sends email, or writes to a sink outside the transaction, that side effect can repeat.

Figure 7-8 illustrates the issue with an inventory table. An `order` adds 100 units to product `1`, a `return` adds 1 to product `2`, and a `sale` subtracts 2 from product `1`; after applying each event once, the table contains `product 1 = 98` and `product 2 = 1`. If a consumer applies `sale` twice after a retry, the total becomes 96 even though all three events remain in the log. A filter may emit a notification when stock is low; in that case, inventory state and output need protection by the same boundary, or the output needs its own identity/idempotency contract. A Kafka transaction does not automatically include an external email provider.

Do not combine delivery, execution, and business effects into one promise. Name the event, consumer, state, sink, retry horizon, and failures covered by the guarantee.

## 4. A retry creates an unknown outcome, not just an error

Suppose a client sends a database write. The database commits, but the response packet is lost. The client times out. From the client's perspective, two different situations look the same:

1. The database did not commit, so a retry is necessary.
2. The database did commit, so a retry may write the effect again.

A timeout does not tell us which case occurred. Closing the connection, relying on TCP retransmission, or opening a new connection cannot tell the application whether the previous transaction committed. TCP handles duplicates within its own connection scope; a request sent again after reconnecting is a new request at the application layer.

That is why the system needs a way to recognize one business request across multiple attempts. If the retry creates a new identity, the sink has no basis for recognizing it as a retry of the first request.

## 5. Keep one identity stable from end to end


When a user or service creates an operation, attach a stable ID such as `paymentId`, `requestId`, or `operationId`. Carry it through the producer, topic, processor, database, and downstream API. Each service may add an attempt ID, but it must not replace the business identity needed for deduplication.

An ID is useful only if it is stored with the result and checked in the same transaction as the effect. The pattern “SELECT to see whether the ID exists, then INSERT and update the balance if it does not” is vulnerable to a race: two workers can both observe no row and both write. A database unique constraint can act as an atomic decision point for one key; an application-only check-then-act usually cannot.

The same ID with the same payload usually means a retry. The same ID with a different payload is a conflict or producer bug, not a valid retry. Keep a payload hash or enough business data to detect when an identity has been reused incorrectly.

TCP suppresses duplicate packets only within one connection. It cannot tell whether two HTTP requests on separate connections represent the same user action. Suppose an account has $22 and a browser asks to transfer $11. The database commits, but the response is lost; the user sees a timeout and sends the POST again on a new connection. From the database's perspective, the retry is a different transaction. Without a stable request ID, both transactions may subtract $11, leaving $0 when one transfer should leave $11.

Assign a request ID before the first attempt, reuse it across retries, and store it under a unique constraint in the same transaction as the balance change. The first insert and business effect commit together; a retry encounters the existing ID and cannot apply the effect again. The application can look up the stored outcome and answer the retry. This protects an effect in that database; email, messages, and other services still need their own boundary. A request table can also serve as event history for downstream consumers to derive data, provided they deduplicate by the same identity.

**Idempotence** is a property of an effect: repeating the operation has the same result as performing it once. Deleting a key twice is usually idempotent; incrementing a counter twice is not. If an external sink receives Kafka updates, it can store the last applied `(topic, partition, offset)` tuple alongside the value and ignore a replayed position that is not newer. An offset alone is insufficient when several partitions write the same key. This approach assumes replay preserves order, processing is deterministic, and no other writer changes the value outside the protocol; failover may also require fencing so an old worker cannot keep writing.

Producer duplicates need a separate distinction. The broker may have stored an event but lost the acknowledgment, so the producer sends it again; both records may have the same payload but different offsets. A producer can also crash after publishing but before storing its input offset, then regenerate the event after restart. Assign the business `eventId` before the first publication and preserve it across retries. An idempotent producer can suppress a protocol retry, but it cannot fix business logic that creates the same event twice. Kafka 4.4 also scopes producer idempotence to a producer session; an application-level resend of the same operation still needs an identity and consumer-side guard.

## 6. An inbox deduplicates one local database effect

With at-least-once delivery, a consumer may receive the same `eventId` again. An inbox or processed-events table records that identity in the same transaction as the business update:

~~~text
BEGIN;

Write (consumer_name, event_id, payload_hash) to the inbox.
If the identity is new:
    write ledger_entries
    write notification_outbox
If the identity already exists:
    verify the payload_hash and load the stored outcome.

COMMIT;
~~~

This is transaction pseudocode, not SQL that can be copied unchanged into every database. A real application needs a unique constraint for the inbox identity and must handle conflicts according to its database contract. If the marker, ledger entry, and outbox row commit together, the database cannot commit the marker while losing the ledger entry, or commit the ledger entry without recording that the event was applied.

When the event is delivered again, the consumer sees the existing identity and does not apply the ledger update again. It can still acknowledge the input offset after confirming that the earlier database transaction exists. An inbox does not make messages stop duplicating; it bounds one effect at one database, for a stated identity, transaction, and marker-retention period.

See [Consumer inboxes, idempotency, and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for more detail on deduplication schemas, retention, and effects outside the database.

Without a database inbox, a processor can keep a deduplication store keyed by `eventId` and check it before business logic. Prefer an existing ID such as `orderId` or an ID created by the producer; hashing key/value/time is useful only if logical copies produce the same data. If an ID is new, record it and update state in one transaction; if it is already present, do not apply the effect again. Keep deduplication within one stream partition: keyed events tend to reach the same partition, while unkeyed events do not guarantee locality. Looking up duplicates across partitions is expensive and difficult to scale.

Keeping every deduplication ID forever does not have a fixed cost. In practice, systems use a TTL, size limit, or rolling time/offset window; the shorter the window, the more likely an older duplicate can pass through. Choose retention from the retry/replay horizon and business impact. Figure 7-12 uses 8,000 seconds only as an example, not a default. A deduplication store is durable state: back it up or rebuild it before the processor resumes, or an already-applied event may be processed again.

## 7. A database transaction protects only what the database commits together

A local transaction can make changes inside one database succeed or fail together. In the example above, the inbox, ledger entry, and notification intent can share one PostgreSQL transaction. If it rolls back, a redelivered event can be retried; if it commits, the unique key lets the consumer recognize a later delivery.

But the Kafka offset is not automatically part of that PostgreSQL transaction. If the application commits PostgreSQL first and Kafka second, a crash between them causes the event to be delivered again. This is the at-least-once direction: retry is possible, and the inbox makes it safe for the database effect.

If the application commits the Kafka offset before the database transaction succeeds, a crash between them can make Kafka skip an event that never reached the database. The result can be missing data. For a separate database sink, it is common to prefer durable, idempotent sink writes before advancing the offset, then accept redelivery and handle it safely.

[Transactions and ACID](/en/notes/database/acid/) explains atomicity within a database. Connecting Kafka and a database still needs a protocol across those boundaries—or retries with deduplication.

When client-broker transactions are unavailable, a service can move the authoritative offset from the broker into its database. Each processing transaction updates business state and that offset together; if commit fails, roll back to the last good state, stop consuming while the data store is unavailable, then read again from the offset committed there. This provides effectively-once **processing inside the service**, but a producer usually still publishes output at least once. An outbox or CDC can carry committed changes to a stream, but downstream consumers still need an output-duplicate contract. [State stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) explains how to align state with input position in more depth.

Figures 7-13 and 7-14 trace how the input offset is stored with state in the database and how a transaction rolls back when failure occurs before commit. Figure 7-15 shows the processor restarting from the stored offset with its corresponding state. Restoring this pair preserves processing progress in the database; it does not put broker output in the same transaction, so output can still be published again without an outbox/CDC path and downstream duplicate handling.

## 8. Put notification intent in a transaction with an outbox

Do not send an email inside an event-processing transaction and then commit the database. If the email succeeds but the database rolls back, the recipient hears about a change that was never recorded as official state. If the database commits and the worker dies before sending, the email may never be sent.

A transactional outbox changes the order. In the same database transaction, save the business change and a row describing the notification to send. A separate dispatcher reads the outbox, sends the notification, and records the result. When the database transaction commits, both the business change and the **intent to notify** exist; if it rolls back, there is no orphaned intent.

The outbox does not make the email provider part of the database transaction. It gives the application a durable queue for retries. If the provider supports idempotency keys, use `notificationId` as the key when retrying the same request. If it does not, the system must choose between accepting possible duplicates, adding another reconciliation mechanism, or making no exactly-once promise for the notification.

See [Outbox, CDC, and event publication](/en/notes/messaging/outbox-cdc-and-event-publication/) for how to publish a database change without losing an event between separate writes.

## 9. Kafka Streams exactly-once has a specific boundary


Kafka Streams integrates source records, its managed state stores, and Kafka output with Kafka's transaction protocol. With `processing.guarantee=exactly_once_v2` and the required broker/configuration conditions, the framework can commit input offsets, update state stores, and write output topics as one atomic result. A consumer using `read_committed` treats only committed transactional output as complete.

The Processing Guarantees section of *Kafka: The Definitive Guide* uses configuration names from its publication period: `exactly_once` and `exactly_once_beta`. The book says EOS v2 needs Kafka Streams 2.6 or later and brokers 2.5 or later. In Kafka 4.4, the current value is `exactly_once_v2`; `exactly_once_beta` is the earlier name for EOS v2, while `exactly_once` refers to EOS v1. `at_least_once` remains the default. Do not copy a book-era setting directly into a current application; check the broker version and cluster transaction configuration.

Figure 7-9 shows the client-broker transaction boundary: one transaction writes the input offset, a changelog update that backs state, and an output event. These three parts can commit as a unit only when they participate in the broker’s transaction store. If the producer has a permanent failure, the transaction does not commit any part; a transaction-aware consumer does not treat uncommitted records as complete output and must preserve offset order. In Kafka, `read_committed` stops at the last stable offset while an earlier transaction is still open, so a long-running transaction can hold up later records on that partition.

Figures 7-10 and 7-11 trace a producer failure: the incomplete transaction is aborted; a replacement instance restores state from the changelog and resets input offsets to the last known-good position, then starts a new transaction. The broker cleans up incomplete transactions. A transient commit error may be retried, but abort and recovery details vary by broker; check the implementation you run instead of assuming all brokers behave the same way.

At the time the book was published, the authors described Kafka as having full transaction support while Pulsar's support was still developing. That is a historical snapshot, not the current state: Kafka 4.4 documentation describes transactions between output topics and input offsets for Kafka-to-Kafka processing; Pulsar 5.0 now has a transaction API for producing and acknowledging messages, as well as separate producer deduplication. Pulsar transactions require enabling and configuring a coordinator; Kafka idempotent production and transactions have their own conditions and boundaries. Do not infer that the two systems provide identical guarantees for every sink. Name the data included in a transaction and check the deployed version.

That scope is useful: if a task fails mid-processing, the framework can recover and process again without exposing a partial combination of output, offsets, and state inside its managed boundary. But a direct SQL write to PostgreSQL, an HTTP call, an email, or a manual producer write outside the topology does not automatically join that transaction. Kafka 4.4 documentation also warns that manual writes create side effects that the Kafka Streams runtime does not manage under the Streams API guarantee.

A configuration setting does not replace reading the guarantees of the source, processor, connector, and sink. Do not infer that “this job uses Kafka Streams” means “every side effect in the job is exactly-once.”

In the book’s **atomic commit** model, all outputs and effects of one processing transaction—messages to downstream operators, operator state, database writes, and input acknowledgments/offsets—become visible together only if processing succeeds; otherwise none is considered committed. A framework can batch several input messages in one transaction to amortize protocol cost. This is a transaction inside the framework protocol shared by its participants, not XA across arbitrary databases or an email provider. Once an effect leaves that boundary, it needs idempotency, a sink-integrated transaction, or reconciliation/compensation.

## 10. Draw every commit boundary before calling a system exactly-once

Draw the state stores and label who decides to commit:

~~~text
Kafka input offset ──┐
Kafka output topic ───┼── Kafka transaction (when all participate)
Kafka Streams state ─┘

PostgreSQL ledger + inbox + outbox ── PostgreSQL transaction
Notification provider ────────────── provider API / idempotency contract
~~~

Calls between boundaries can lose their responses, or the process can die. A transaction groups only the changes that truly participate in its protocol. If PostgreSQL is not part of the Kafka transaction, Kafka cannot roll back a PostgreSQL commit; if an email has been sent, a database transaction cannot recall it.

[Kafka transactions and exactly-once boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) explains Kafka transactions, producer IDs, offsets, and consumer isolation in depth. Here we use it to keep the boundary visible: a Kafka guarantee can be strong inside Kafka without becoming one transaction for the whole business.

## 11. A checkpoint must align state with input position

A stateful processor needs to restore two things together: where it has read in the input and the state corresponding to that position. For example, if a checkpoint says the processor has passed offset 105 but its counter only includes events through 104, event 104 may be lost. If the counter already includes event 105 while the offset still points to 105, restoration may add that event again.

*Building Event-Driven Microservices* describes operator state as partition/offset pairs and keyed state as key/state pairs; both need to be recorded together so that they match. Still, a framework's consistent checkpoint handles input and state only within its scope. An external sink still needs a compatible transaction, idempotency, or a way to repair an output that is resent.

[State stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) explains checkpoint consistency, restore, and why a sink may receive output again. This note focuses on what a checkpoint does **not** extend to: every side effect beyond its boundary.

## 12. A crash trace reveals the missing guarantee before deployment

For a consumer that writes to a database and then commits its Kafka offset, trace the failure points:

| Failure point | What is known | On retry | Required mechanism |
| --- | --- | --- | --- |
| Before the database transaction starts | No durable database effect yet | Kafka can deliver the event again | No deduplication is needed if no side effect has occurred |
| During the database transaction, before commit | The database rolled back or the commit result is unknown | The event may return | Retry with the same event ID; verify the result if the commit is ambiguous |
| Database committed, offset not committed | Inbox, ledger, and outbox exist | Kafka delivers the event again | Inbox unique key prevents reapplying the database effect |
| Offset committed before database | Kafka may skip the event after a crash | No guaranteed retry | Do not commit the offset before the sink is durable |
| Provider sent, response lost | Email may have reached the recipient | Dispatcher may send again | Provider idempotency key or accepted/reconciled duplicate |
| Outbox marked sent, request never reached provider | Database believes it was sent; provider did not receive it | There is no retry | Mark completion only from a response/contract that can be trusted |

“I do not know whether the request succeeded” is a state that needs handling. It is not proof of either success or failure. A retry design must preserve the original identity and know how to query or deduplicate the result.

## 13. Do not let separate writes masquerade as one transaction

A common shortcut is to update the database and then commit the offset. It can cause reprocessing, but may be safe if the database operation is idempotent. The opposite shortcut—commit the offset and then write the database—can lose an event.

Likewise, “write an event, then update a read model” consists of two writes. If one succeeds and the other does not, the system needs replay, an outbox/CDC mechanism, or a way to detect and repair the missing part. No ordering of function calls turns independent systems into one atomic transaction.

If atomic commit across multiple resource managers is truly required, a distributed transaction/2PC can be an option, but it adds coordination cost, in-doubt states, and dependencies on every participant's support. For many pipelines, a local transaction with an event log, stable identities, retries, and reconciliation is a better fit. The invariant and acceptable intermediate states determine the choice.

Serializable transactions and atomic commit also have operational limits. They most often coordinate effectively within one datacenter; deployment across datacenters may rule out geographically distributed architectures or constrain scale and fault tolerance. Transactions across heterogeneous storage systems are often expensive. Dropping transactions does not remove the correctness problem: the application now has to implement more failure handling, where subtle errors are easy to introduce. Choose based on the invariant and failure scope you need to handle, not a feature name.

## 14. Classify constraints that cross asynchronous data boundaries

Not every constraint needs the same treatment. A unique username or “apply a payment ID only once” needs a decision about which of two conflicting concurrent operations wins. “Do not sell more inventory than we have” may be a hard invariant, or a softer policy if the business accepts back-ordering and apologizing to the customer.

A database unique constraint can decide between requests within its data scope. In a distributed system, if two independent nodes accept the same username and replicate asynchronously, each may accept a different user before learning about the conflict. To reject conflicts immediately, the system needs synchronous coordination or routing all potentially conflicting operations to one place that orders the decisions.

This is a consensus decision: if two concurrent requests claim the same username, the system must agree which one wins. A common approach is one leader that decides in sequence; a consensus protocol such as Raft helps elect a replacement after failure and prevents two leaders from deciding during a split brain. The system can partition by the value that must be unique—such as hash(username)—so each shard decides independently for its group of usernames. Asynchronous multi-leader replication cannot immediately reject every conflict. If the caller must know that the constraint holds before receiving success, synchronous coordination is required.

State whether a constraint is hard or soft, who owns the decision, when the outcome must be known, and whether a violation can be compensated. If the requirement is only to detect an oversell and resolve it, a global lock may cost more than the value it provides.

## 15. Use conflict keys to serialize only the work that must be serialized

A shared log lets consumers see messages in the log's order. If all operations that may conflict over one resource are routed to the same shard, a processor can read them sequentially and decide based on updated state.

For example, every request to claim username `linh` goes to the shard for `hash("linh")`. A processor reads the requests in order, records the claimed username, and emits an accepted or rejected result. Other usernames can go to other shards and be processed in parallel. We coordinate only the potentially conflicting part instead of placing a global lock over the entire system.

Partitioning by the conflict key works only if every writer follows the same routing and the shard's state is recovered correctly. If another write path updates the username directly, the log order no longer covers every change. Local order is not a global order across all shards.

A concrete flow has three steps: the client appends a request containing the username and request ID to the chosen shard; a processor reads the log in order, checks local state, and writes an accepted or rejected result to an output stream; the client watches for the result with its request ID. Each shard owns its state and can process independently, so throughput can grow by adding shards. The same principle can enforce constraints more complex than uniqueness, as long as conflicting writes use the same shard and validation runs in that order.

## 16. A multi-shard payment can make progress with events and deduplication

Suppose a transfer affects a source account, a destination account, and a fee account. The three accounts may live on different shards. A traditional transaction needs atomic commit across all three, forcing them to coordinate and reducing their ability to process independently. Another design splits the operation into per-account events, carries one request ID throughout, and lets each shard update its own state.

Figure 13-2 in DDIA illustrates this design. The client creates a request ID and appends the transfer to a log partitioned by source account. A processor reads that log sequentially and keeps local state derived from it: the account balance and the request IDs it has processed. If it has seen the ID, this is a redelivery and must not reserve the money again. For a new ID, it checks the balance; if there is not enough money, it emits a declined event so the client can learn the outcome. If there is enough, it reserves the amount locally and emits events with the same request ID:

| Event | Destination shard | Change when the consumer applies it |
| --- | --- | --- |
| Outgoing payment | Source account | Confirms the reserved amount and records the transfer request |
| Incoming payment | Recipient account | Adds the amount to the recipient's balance |
| Fee | Fee account | Records the fee in its own state |

Each account processor reads its own log in order and updates its local state. It records the request ID it has applied so a redelivered event does not add money or record the fee twice. The sender can watch the source account log for an outgoing-payment or declined event; the client need not assume all accounts change at the same instant.

If the source processor crashes after emitting some outputs, the request may be replayed because input is processed at least once. With consistent recovery of state and input position, a deterministic processor makes the same decision and emits the same kind of event with the same request ID. Each account consumer removes duplicates by ID. An exactly-once processor can keep its local state aligned with the messages it has processed; it does not turn the three account logs into one global transaction.

Atomicity begins when the request is appended to one shard; the remaining effects reach other shards over time and may temporarily disagree. This design preserves the invariant when routing uses account IDs, request IDs remain stable, processors are deterministic, logs are durable, and every consumer deduplicates. The trade-off is visible intermediate state. If the business requires every shard to change together or an immediate decision on a cross-shard constraint, a distributed transaction or synchronous coordination may still be necessary.

## 17. Timeliness and integrity are separate questions

**Timeliness** asks whether users see state that is fresh enough. **Integrity** asks whether data has been lost, misapplied, duplicated, or made contradictory. These questions are often conflated under the word “consistency.” In ACID, consistency usually refers to the business invariants a transaction must preserve; in CAP, consistency usually means *linearizability*: readers can treat operations as if they happened in one global order. State whether a requirement concerns how fresh a read must be or which business fact must remain true.

A read model may lag by a few seconds yet still be correct for the log position it has processed and converge after its consumer catches up. That is a freshness/timeliness issue. A ledger entry applied twice, a missing event, or an incorrect balance at the same log position is an integrity issue; waiting does not repair it. On a card statement, a recent transaction may not appear immediately during the day, but the balance must still equal the prior balance plus the transactions actually recorded. A duplicated or missing charge is an integrity failure, not ordinary delay.

A traditional transaction may provide both integrity for a set of changes and visibility rules within the isolation and commit scope the database actually offers. An asynchronous dataflow separates those properties: a producer can finish before a consumer has produced its output. If a user must know the result before the request returns, the application has to wait for the corresponding output; waiting only reports the result and does not make the computation or data correct.

A pipeline can preserve integrity without waiting for every consumer. Represent one write operation as a message that can be appended atomically, derive views through deterministic transformations, carry a stable request ID across steps, and keep messages immutable so they can be replayed. These mechanisms appeared earlier in the transaction, inbox, and replay sections; they protect against lost or repeated effects within their stated boundaries, but they do not promise that every view is always fresh.

## 18. Soft constraints can use compensation, but the invariant must stay clear

Some constraints can be checked after a write when the business accepts the consequence and has a way to compensate. That does not mean the data may remain wrong indefinitely. The system must state which invariant is temporarily relaxed, who owns the response, and what signal says the correction is complete.

| Situation | Potentially acceptable violation | Follow-up |
| --- | --- | --- |
| A warehouse receives more orders than current stock | An order may be delayed | Reorder stock, apologize, and discount when appropriate |
| An airline sells more tickets than seats | Some passengers may not board | Refund, upgrade, or arrange a hotel |
| An account permits overdrafts up to a limit | Some withdrawals exceed the current balance | Cap total daily withdrawals and charge an overdraft fee |
| Two organizations settle payments asynchronously | Their records may temporarily disagree | Reconcile and resolve the difference through an owned process |

A compensating transaction does not erase what happened. If a card was charged twice, a refund is a new effect; it does not make the second charge never have occurred. Keep the original transaction identity, the change history, the person or system responsible for resolution, and the compensation status. The cost may include money, support time, reputation, or legal obligations.

If recovery would be very expensive or impossible, still validate before the risky action. With a soft constraint, a system may write optimistically, check afterward, and handle discrepancies; not every write needs to wait for one global decision. With a hard constraint such as never recording a payment twice, “fix it later” may not be sufficient.

This is the basis for avoiding coordination where it is unnecessary. Regions that accept writes and replicate asynchronously across datacenters may still preserve integrity when each operation has a clear owner, derived data is updated correctly, and cross-region constraints are not assumed to be immediate. The trade-off is weaker global linearizability: users may see stale state while changes propagate. Serializable transactions remain useful in the smaller scope where they enforce a real invariant; not every operation needs to pay for cross-region coordination. The choice balances the number of compensations against performance and the ability to keep serving when a region cannot communicate.

## 19. Verify independently instead of trusting one guarantee

Transactions, replication, and network protections all rely on a fault model. We may assume that a process can crash, a network can delay or drop a message, data that has been synced to disk will not disappear, memory will not silently change bits, and CPU multiplication returns the correct result. These assumptions make a design practical, but they describe what usually happens rather than an absolute promise. At large scale, a failure that is rare on one device can happen often enough for operators to encounter it.

Software bugs add another failure path. A database may have a bug in constraint enforcement; an application may misuse a foreign key, transaction, or isolation level. ACID does not prove that the application transaction expresses the right business rule. A database can atomically commit a value that faulty code calculated incorrectly.

Mature systems therefore do more than trust that “the disk is fine” or “the backup job ran.” They reread and compare stored copies to detect silent corruption; operators also need to restore backups periodically, before an incident reveals that a copy is unusable. Detection time matters: the farther incorrect data travels through consumers, the harder and more expensive it is to isolate and repair.

For derived data, verify from source to the place where it is used: compare event and effect counts over a range and at the same watermark; compare totals by currency and account; trace sample records back to source events; or recompute a projection in a separate generation. Checksums and hashes help locate different bytes or ranges, but a valid hash does not prove that a business value is correct. Where possible, compare against an invariant or independent calculation instead of rerunning logic that may itself be wrong.

Auditability also depends on whether we retained why a change happened. A transaction log often shows which rows were inserted, updated, or deleted, but may not preserve the user's intent or the application branch that caused the change. An immutable event can represent the original business action; later state is derived through deterministic transformations. Replaying the log with the same code version should reproduce the same result, which helps trace provenance, compare two calculations, or reproduce a bug. That establishes reproducibility, not correctness: a deterministic bug can reproduce the same wrong result.

End-to-end checks also apply to security. Ethernet and TCP use checksums or error detection within their transport scopes; TLS provides integrity and authentication for an established connection. These mechanisms do not detect an application sending the wrong value or a disk changing data after receipt. TLS also does not hide data from a compromised server. If only the intended sender and recipient should read the content, encryption and authentication must run from the sending application to the receiving application. Lower-level protections remain useful, but their scope does not replace end-to-end checks.

Some systems use signed logs, blockchains, or Merkle structures to make changes more detectable and prove whether a record appears in a dataset. They do not prove that the original record was true, or that every transaction that should have been recorded made it into the log: if an application writes a false value or omits an operation and then signs the data it has, the signature can still be valid. Some blockchains use Byzantine fault-tolerant consensus so nodes agree on the same event order even when some nodes are faulty, but the consensus and operating costs are substantial and do not fit most applications. Certificate Transparency is a narrower example: append-only logs and Merkle trees help verify that TLS certificates were recorded; each log has its own leader, so adding a record does not require global consensus. These tools add audit evidence; they do not replace business invariants or reconciliation.

Periodic end-to-end checks shorten the time incorrect data goes undetected and give teams a stronger basis for changing code or storage. Record the invariant, scope, watermark, check frequency, owner, and repair path. Append-only history helps investigate or recover, but faulty code can still add a false fact; no logging design removes the need to verify.

## 20. Lag signals freshness, not integrity

Consumer lag describes how far the consumer is behind a log according to a particular metric. Rising lag can make a read model stale and signal a timeliness SLO problem. Zero lag does not prove every event was transferred correctly, every calculation was correct, or duplicates were absent.

Monitor several layers: offset lag and event age; retry, duplicate, and conflict rates; pending inbox/outbox rows; provider outcomes that remain unknown; reconciliation results; and time from drift detection to repair. Each metric answers a different question.

If alerts watch lag alone, the system may look healthy while a logic error rapidly produces incorrect data. If audits run only periodically, users may see stale data for too long. Combine freshness monitoring with integrity checks and an owner for repair.

## 21. Repair needs a generation, provenance, and a controlled switch

When reconciliation finds a projection mismatch, first identify the source of record, the affected event range, the code/configuration that produced the projection, and which sinks have already received side effects. Do not blindly delete state before knowing which events need replay or which emails/payments cannot be recalled.

One lower-risk approach is to rebuild the projection into a new generation: pin the input range and transformation version, replay the events, compare invariants and results, then move readers to the new generation. Keep the old generation long enough for investigation or rollback. This repairs derived data; external side effects need their own process, which may involve a refund, correction notice, or manual reconciliation.

[Replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) explains how to isolate a backfill. [Determinism and reprocessing](/en/notes/messaging/deterministic-processing-ordering-and-reprocessing/) explains why the code, reference data, time, and ordering rules must be fixed—not only the event log.

## 22. Trace one payment event through Kafka, a database, and email

Suppose input `evt-91` is payment `pay-91` for order `order-17`, worth `1,200 VND`. The goals are at most one ledger entry for that payment, an auditable history, and a notification telling the customer the payment was recorded. The consumer reads the event, checks currency and amount, writes inbox + ledger + outbox in one database transaction, then commits the Kafka offset. A dispatcher sends the notification from the outbox.

| Step | State afterward | If the process dies |
| --- | --- | --- |
| Read `evt-91` from Kafka | No durable change yet | Kafka may deliver it again; safe to start over |
| Begin DB transaction; write inbox and ledger | Not committed yet | Database rolls back; retry with the same ID |
| Commit inbox + ledger + outbox | Ledger and notification intent both exist | If offset is uncommitted, Kafka redelivers; inbox recognizes the retry |
| Commit Kafka offset | Consumer advances to the next event | Safe only after the database has committed |
| Dispatcher sends `notify-pay-91` | Provider may have sent it | If the response is lost, retry with the same provider key if supported |
| Record notification as sent | Outbox is closed | Must rely on the response/provider contract, not guess from a timeout |

When `evt-91` is processed again after the database commit, a unique event/payment ID prevents another ledger entry. When the notification is retried, `notify-pay-91` prevents duplicates only if the provider supports the key and retains it for the required period. Kafka exactly-once may protect Kafka Streams output/state; it does not automatically protect the database/API effects above.

This is a reasoned trace, not a benchmark or executed program. A concrete database, schema, and provider must be checked against their actual APIs and versions before implementation.

## 23. Change one condition: the provider does not accept idempotency keys

Suppose the email provider has no deduplication key. The dispatcher sends successfully, but the response is lost; a retry may create a second email. An outbox helps avoid forgetting to send, but it cannot know for sure whether the first request reached the recipient.

We can make the content safe to receive twice, link to one payment status rather than create two business requests, record the status `UNKNOWN` for reconciliation, or stop automatic retries after a threshold and hand the case to operations. None of these supports the claim “the email is guaranteed to be sent exactly once” unless the provider contract or an equivalent verification mechanism allows it.

The changed condition exposes the guarantee boundary: the database ledger may still be applied once in its local transaction; the notification has only the guarantee that the provider and dispatcher can jointly provide.

## 24. Answer the transfer question: what does an exactly-once engine not cover?

List every effect that does not participate in the engine's transaction/checkpoint: writes to an external PostgreSQL/MySQL database; HTTP or payment API calls; email/SMS; files or object storage; operations on a different broker; users resubmitting requests; and any state the code writes outside the managed state store.

For each effect, ask: which identity follows it through retry; do the effect and marker commit together; what ambiguous result can a timeout create; is retry idempotent; how long is the key retained; and, if duplicates cannot be suppressed, can they be detected and compensated? If those questions have no answer, the guarantee ends before that effect.

A precise statement is: “Kafka Streams protects input offsets, managed state, and Kafka outputs within its transaction boundary; PostgreSQL uses an inbox/unique constraint inside its database transaction; email is sent at-least-once through an outbox and a provider idempotency key if the provider supports one.” This is longer than “the system is exactly-once,” but it says who protects what.

## 25. Design checklist before operating the pipeline

- Write business invariants as conditions that can be checked.
- Draw sources, transformations, state stores, every sink, and their owners.
- Mark each transaction/checkpoint boundary and each point with an ambiguous commit result.
- Create a stable business/request/event identity; detect duplicate IDs with different payloads.
- Put a unique constraint or deduplication marker in the same transaction as the database effect.
- Use an outbox for event/notification intent; verify the receiver's idempotency contract.
- Choose side-effect/offset order to avoid data loss, then handle duplicates safely.
- Trace crashes before and after each commit, timeout, retry, rebalance, and restore.
- Classify hard/soft constraints; choose where coordination is required and where compensation is acceptable.
- Measure timeliness and integrity separately; assign owners for reconciliation, audit, and repair.
- State retention for input, deduplication markers, idempotency keys, state, and generations.

## 26. Task failover keeps processing available; it does not create exactly-once

Kafka Streams can reassign a task after a failure, restore its state from a changelog, and continue from committed input progress. That describes whether processing can resume and how fresh the result is; it does not say whether an event can be applied again. If recovery replays input under at-least-once processing, a handler or sink may still see the same event more than once.

Kafka Streams exactly-once requires the matching processing guarantee and a commit boundary that covers input offsets, state updates, and Kafka output. Kafka 4.4 currently uses `exactly_once_v2`; that differs from historical example names and APIs in the book. A Kafka transaction does not automatically include an external database, email, or HTTP provider. External side effects still need idempotency, an inbox/outbox, or an appropriate coordination protocol.

The book mentions static group membership, cooperative rebalancing, and exactly-once improvements as separate ways to improve failure handling. They solve different parts of the problem: rebalancing affects how quickly and widely tasks move; exactly-once defines atomicity for progress, state, and output within its supported boundary. Do not infer a business guarantee merely because the consumer group can recover automatically.

## In summary: a guarantee matters only when its effect and boundary are named

A pipeline may execute code multiple times yet commit an effect once at one sink when the boundary has a suitable transaction or deduplication mechanism. When it crosses into a database, provider, or other service, each boundary needs its own treatment of retries and unknown outcomes. Event IDs, unique constraints, inbox/outbox, deterministic processing, reconciliation, and repair combine into an end-to-end contract we can verify.

Do not ask “Is the system exactly-once?” in the abstract. Ask **which effect**, **where it is protected**, **which identity recognizes a retry**, **which failures remain outside the boundary**, and **how we know the data is still intact**.

## Sources and scope

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems,” PDF pp.579–602. Figure 13-1 (p.580) and Figure 13-2 (p.593) were checked. Topics used include correctness, the end-to-end argument, idempotency, constraint enforcement, multi-shard event processing, timeliness/integrity, and auditing. PDF pages 603 onward are outside this article's assigned block.
- *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 11, “Heavyweight Framework Microservices,” PDF pp.195–216. This article uses the topology/worker diagrams, partition/task relationship, and checkpoint association between operator offsets and keyed state (pp.198–205). Framework selection, deployment, and session-window details are covered in [Stream-processing frameworks and deployment choices](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/). PDF p.216 is blank.
- *Building Event-Driven Microservices*, Chapter 7, “Stream Processing,” PDF pp.143–151, effectively-once processing, client-broker transactions, producer duplicates, consumer deduplication, and state-store transactions; Figures 7-8–7-15 were checked. *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, “Processing Guarantees,” PDF pp.613–614, and “Surviving Failures,” p.649. These sections distinguish framework guarantees from effects at a separate sink; Kafka client transactions are covered in more depth by the related specialist note.
- [Apache Kafka 4.4: Core Concepts — Processing Guarantees](https://kafka.apache.org/44/streams/core-concepts/): Kafka Streams' atomic boundary across input offsets, state stores, and Kafka output topics.
- [Apache Kafka 4.4: Configuring a Streams Application](https://kafka.apache.org/44/streams/developer-guide/config-streams/): `processing.guarantee`, its requirements and related configuration; manual writes and their boundary outside runtime-managed side effects.
- [Apache Kafka 4.4: Design — Message Delivery Semantics and Transactions](https://kafka.apache.org/44/design/design/): atomic commit of Kafka output records and consumer offsets, isolation levels, and the need for external-sink cooperation; checked on 2026-11-07.
- [Apache Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/): idempotent writes, retry/configuration conditions, and `transactional.id`; checked on 2026-11-07.
- [Apache Kafka 4.4 KafkaProducer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html): producer-idempotence limits, application-level resends, and transactional producer setup; checked on 2026-11-07.
- [Apache Pulsar 5.0 Transactions API](https://pulsar.apache.org/docs/5.0.x/transactions-api/): transactional produce/ack behavior and coordinator configuration; checked on 2026-11-07.
- [Apache Pulsar 5.0 Messaging Concepts](https://pulsar.apache.org/docs/5.0.x/concepts-messaging/): broker-side producer deduplication and its relationship to effectively-once processing; checked on 2026-11-07.
- [Kafka transactions and exactly-once boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/), [Consumer inboxes, idempotency, and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [Outbox, CDC, and event publication](/en/notes/messaging/outbox-cdc-and-event-publication/), [State stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/), and [Determinism and reprocessing](/en/notes/messaging/deterministic-processing-ordering-and-reprocessing/) explain the connected mechanisms in greater depth.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.613–614 (R0612): processing guarantees, book-era exactly_once/exactly_once_beta names, and their version boundary. Kafka Streams 4.4 configuration was checked for current exactly_once_v2 and broker requirements.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF p.649: consumer-group/task failure recovery and separate improvements to exactly-once semantics; failover alone does not define an application’s external side-effect guarantee.
- [Kafka Streams 4.4 Core Concepts](https://kafka.apache.org/44/streams/core-concepts/) and [configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): exactly-once v2 atomic scope and current processing.guarantee configuration; checked on 2026-11-15.

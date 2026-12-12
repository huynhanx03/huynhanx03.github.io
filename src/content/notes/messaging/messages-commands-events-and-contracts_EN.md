---
title: "Messages, Commands, and Events: Giving Data the Right Meaning"
category: "Messaging"
tags: ["messaging", "event-driven", "data-contract", "schema", "distributed-systems"]
description: "Distinguish commands, events, and envelopes; define meaningful data contracts, evolve schemas, and keep consumers safe as business rules change."
updated: 2026-11-07
translationKey: "messaging/messages-commands-events-and-contracts"
draft: false
---

A service receives `PlaceOrder`, stores an order, and publishes `OrderPlaced`. On the wire, both are messages with fields and data types. Their meanings are different: a command asks for something that may happen; an event records something that did happen. If a consumer confuses the two, it may treat an unaccepted request as a completed outcome.

This note starts with meaning before choosing a broker or encoding. We will separate business payload from transport metadata, define an event contract through both its schema and the condition that triggers it, and follow a contract from creation through change. The order examples are synthetic teaching data, not a mandatory standard.

For a refresher on why a network call differs from a local function, read [Service communication: HTTP APIs, RPC, and network failures](/en/notes/network/api-communication/). To understand why publishing an event alongside a data change needs a clear transaction boundary, see [ACID and transactions](/en/notes/database/acid/) and [outbox and the publication boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). The [backend design case study across three load levels](/en/notes/system-design/backend-design-case-study/) connects these ideas in one system.

## 1. Correct communication carries meaning as well as data

A message can arrive intact and still be misunderstood. The producer means `created_at` as a UTC instant in ISO 8601; the consumer reads it as local time. The producer uses `status=2` for “paid”; the consumer interprets it as “shipped.” Identical bytes do not prove that two teams are describing the same fact.

In an event-driven system, messages let components communicate even when they do not deploy together, use the same language, or know every consumer. A contract should let a consumer understand the content, why it was created, and its limits without relying on informal conversations between teams.

## 2. A command asks; an event records

A **command** expresses an intention for an owner to carry out: `PlaceOrder`, `ReserveStock`, or `CancelOrder`. It may be accepted, rejected, processed later, or fail. Command names usually use imperative verbs because the sender requests an action.

An **event** expresses a fact that has occurred: `OrderPlaced`, `StockReserved`, or `OrderCancelled`. A producer should publish an event only when its corresponding business condition is truly satisfied and the outcome has been recorded according to its process. Past-tense names suggest that something happened, but the name alone is not enough; the contract must state the triggering condition.

A consumer can handle a command and then publish an event, but a command does not become an event just because both travel through the same broker. A message named `OrderPlaced` that really means “try to place this order” uses event language for an intention that has not yet become a fact.

## 3. Business payload is different from the transport envelope

An event usually travels with metadata that infrastructure and consumers need. Separating the layers keeps business meaning apart from broker details:

| Part | Example | Question it answers |
|---|---|---|
| Business payload | `orderId`, products, quantity, currency, outcome | What business event occurred, and which data matters? |
| Contract/schema | Field names, types, meaning, trigger, evolution rules | How may producers and consumers interpret the data? |
| Envelope/metadata | `eventId`, `eventType`, `schemaVersion`, `occurredAt`, `correlationId` | Which message is this, which format applies, and which flow is it part of? |
| Transport | Topic/stream, partition key, offset, delivery headers | How does the system move and retain the message? |

Systems do not always put the same fields in the same layer. The important part is to document them consistently. `schemaVersion` does not replace the event’s meaning; `correlationId` is not an event identifier; and a topic name is not the whole business contract.

## 4. Do not merge four kinds of identity

In an order flow, several IDs answer different questions:

- `commandId` identifies a `PlaceOrder` request. A client retrying the same request keeps the ID so the service can find the existing result.
- `eventId` identifies one occurrence of a fact such as `OrderPlaced`; a consumer can use it to recognize a repeated delivery.
- `orderId` identifies the order entity across multiple state changes.
- `correlationId` connects messages and logs that belong to the same processing journey.

If `orderId` is used as `eventId`, two valid events such as `OrderPlaced` and `OrderCancelled` collide. If every retry of the same publication gets a new event ID, deduplication cannot recognize the duplicate. Choose identity rules based on which occurrence must be distinguished, and document what happens during replay or event reconstruction.

## 5. A data contract includes structure and the reason for publication

An event contract has at least two parts. The **data definition** describes fields, types, structure, and null/required rules. The **triggering logic** explains which business condition causes the producer to create the event.

For example, `OrderPlaced` might be published after the Order Service records a valid order and confirms its reservation. If a team changes the condition to “the request was received, but stock is not yet known,” the schema stays the same while `OrderPlaced` now describes a different fact. A shipping consumer could start delivery too early. Changing trigger logic therefore changes the contract even when no field is added or removed.

## 6. Put meaning close to the schema

The schema should say why the event was created and what each field means. An event-level comment describes the business trigger; a field-level comment explains units, timezone, null rules, or scope.

For example, is `occurredAt` the time the order was confirmed, the time the producer published the message, or the time the broker received it? Does `amount` use the smallest currency unit or a decimal? In which timezone is `deliveryDate` expressed? If a consumer must ask the producer’s team, the contract is missing information.

Keeping knowledge near the schema helps code authors, generated documentation, and consumers see the same description. Comments do not replace tests or compatibility checks, but they can prevent two interpretations from passing type checks unchanged.

## 7. An implicit schema makes each consumer guess

If a producer sends an arbitrary key/value map without a published schema, consumers still form assumptions: which fields appear, what types they have, whether they can be absent, and what each value means. That is an **implicit schema**. It exists in code, tests, a wiki, or team memory; it simply is not a contract that can be checked in one place.

When the producer changes a type or forgets a field, its own unit tests may still pass. The failure appears only when a particular consumer reads the new data. Each consumer may infer a different meaning, so several reports built from one stream can tell different stories.

A shared library that makes every consumer guess the same schema does not solve the root problem. Different languages, versions, and release schedules turn that library into another dependency that teams must coordinate. Use an explicit schema and publish the rules for change at the boundary.

## 8. An explicit schema makes assumptions checkable

The producer publishes a schema for each event type; a consumer knows which fields it can read and which versions are compatible. Every message must let the consumer identify the schema it uses—through a version or ID carried with the message, or a lookup in a schema registry.

Storing the entire schema in every message makes each message larger. A registry avoids that repetition by storing schemas separately and looking them up by identity. A registry does not decide whether an event has the right business meaning or whether a migration is safe. The organization still needs schema ownership, trigger review, and compatibility rules.

An explicit schema can use Avro, Thrift, Protobuf, or another format with suitable support. Choosing a format is only one part; the contract also includes semantics, a compatibility policy, documentation, and how consumers handle data they do not recognize.

## 9. Compatibility asks, “Which schema can read which data?”

The words “forward” and “backward” are easy to confuse because people may reason from the producer’s side, the consumer’s side, or the direction of time. This note follows the definitions used in the book’s chapter: ask whether old or new schemas can read data written under the other schema.

| Rule | Meaning used here | Useful situation |
|---|---|---|
| Forward compatibility | Data written with a new schema can be read using an old schema | The producer publishes first; an old consumer still reads what it understands |
| Backward compatibility | Data written with an old schema can be read using a new schema | A consumer upgrades first or must replay historical messages |
| Full compatibility | Both forward and backward compatibility | Producers and consumers can change independently in several orders |

Some registries define these terms from a different viewpoint, so check the tool’s exact meaning when configuring it. Do not see the word `BACKWARD` and guess the rollout direction; write a testable sentence such as “schema A must decode data written with schema B.”

## 10. Forward compatibility: an old consumer reads new data

Suppose a producer adds `discountAmount` to `OrderPlaced`, while an old consumer knows only `orderId`, `total`, and `currency`. If the schema format and policy allow unknown fields to be ignored, the old consumer can continue doing its job. A consumer that needs the discount can upgrade its schema and code later.

This does not mean the old consumer understands the new field or calculates every new report correctly. It only means it can continue reading the data under the contract. If the producer changes `total` from a pre-discount amount to a post-discount amount while keeping the same name and type, parse compatibility does not protect the meaning.

## 11. Backward compatibility: a new schema reads old data

Suppose a consumer upgrades its schema to read old messages that do not contain `discountAmount`. The new schema needs a rule for the missing field: use a default, represent it as optional/null when the business meaning allows, or reject old data if the missing value makes a decision unsafe.

Backward compatibility is useful when a consumer wants to release before the producer, when an application on customer hardware updates slowly, or when a consumer must replay historical data. “There is a default” does not make the contract correct by itself: `0` might mean “no discount,” but it might also hide the fact that old data never recorded discounts.

## 12. Full compatibility and field evolution

Full compatibility is the union of forward and backward compatibility under the definitions used here. The book recommends starting with the stronger requirement when an ecosystem needs producers and consumers to upgrade independently; loosening it later is often easier than tightening a policy after consumers depend on it.

For every new field, ask: can an old consumer ignore it? What will a new consumer do with an old message? Is the field required or optional? Does the default have the right business meaning? For a field that will be removed, stop writing it first, observe consumers, and remove it only when nobody needs it.

Expanding a field’s range can also break semantics. Perhaps `status` used to contain only `PAID` and `DECLINED`; adding `PENDING_REVIEW` may make a consumer treat every unknown enum as an error or as declined. Schema checks need a rule for new values as well.

## 13. Code generation keeps types aligned with the schema

On the producer side, a code generator turns a schema into a class or struct in a programming language. Business logic creates a typed object; the compiler, serializer, or runtime can detect the wrong type or a missing required value before a message leaves the service.

```text
business result
  → schema-generated object
  → serializer validates/encodes
  → bytes + schema identity
  → event stream
```

This is the point of Figure 3-1: generated code helps a producer avoid assembling an arbitrary map every time it publishes. But code generation does not prove that the triggering logic is correct, nor does it guarantee that every running producer uses the same schema version.

## 14. A consumer decodes an event using its recorded schema

A consumer usually maintains a schema version that fits its own code. It reads the message, identifies the producer’s schema, decodes the message under that schema, applies evolution rules, and converts it to the type the consumer supports.

```text
event bytes + schema identity
  → deserialize with the source schema
  → apply defaults/drop unused fields under policy
  → convert to the consumer-supported schema
  → business logic
```

Figure 3-2 shows a producer publishing v2 while a consumer uses v1. A consumer should not guess the structure by reading bytes or interpreting a map by intuition. If a registry is temporarily unavailable, the service needs a deliberate cache, retry, and stop policy; it must not silently decode the wrong schema.

## 15. Treat a breaking change as a contract change

A breaking change can arise because the domain truly changed, the original model had the wrong boundary, or a schema was designed incorrectly. Changing the schema is only half the problem; consumers may keep old assumptions even when they can still decode the message.

The producer should communicate early, explain why the business meaning changed, identify who consumes the stream, and determine whether all parties need to agree on the migration. A change to a long-lived entity is often harder than a short-lived event because many consumers may need to reread the full history.

Before publishing a new schema, check producer validation, consumer compatibility, triggering conditions, replay behavior, retention, metrics, ownership, and rollback. If the only check is whether JSON or Protobuf can be parsed, you checked structure, not meaning.

## 16. For a breaking entity change, the producer must resolve divergence

An entity represents a long-lived object that may be updated repeatedly. When its definition changes beyond a compatible extension, consumers could live with two entity formats for a long time—but that pushes the burden of understanding and reconciling the meanings throughout the system.

The producer is usually in a better position to resolve the difference because it owns the business rules and source data that created the entity. It may reprocess the source data to rebuild old entities under the new model, then write the new version to a new stream. Keep old entities in the old stream for replay validation and investigation; do not overwrite history and lose the ability to compare.

Rebuild only after evaluating source availability, transformation logic, consistency, and replay cost. If exact reconstruction is impossible, keeping both schemas and clearly documenting each version’s meaning may be more practical.

## 17. For a breaking event change, separate the stream and migrate consumers

For a non-entity event, a clear migration can create a new stream and event definition. The producer stops publishing new events to the old stream and publishes under the new contract to the new one. Notify consumers, help them subscribe to the new stream, and let them account for the difference in business logic.

After the old stream stops receiving new messages, consumers may still have a backlog. Remove subscriptions or delete the stream only after consumers have caught up and the retention policy has expired the history that must be retained. Low traffic on the old stream does not prove that every consumer has moved.

Do not mix incompatible event types into one stream just to reduce the number of topics. Separate streams make schema, trigger, owner, access, and lifecycle easier to explain. Infrastructure may have other reasons to multiplex, but the logical contract must still be unambiguous.

## 18. Choosing an encoding does not choose the contract

Avro, Thrift, and Protobuf are examples of formats with explicit schemas and type-generation tools. JSON is easy to inspect, but a JSON string alone does not declare full types, required fields, or compatibility rules. The book’s author does not recommend JSON for event contracts because it does not provide full-compatible schema evolution in the way he describes.

That does not mean every system using JSON lacks a contract. If you choose JSON, the organization still needs a schema, validator, compatibility policy, semantic documentation, and producer/consumer checks. Nor should a format be assumed safe by default: each tool has versioning, defaults, unknown-enum, and code-generation rules to understand before rollout.

## 19. An event should tell the business truth that occurred

A good event describes the result of input after business logic has been applied; it does not merely say “something happened.” If a consumer needs to know how many items `OrderPlaced` contains, which total was applied, and which currency it uses, include the data relevant to that fact instead of making the consumer query another database to guess.

An event is an immutable fact in history: once published, do not edit the old record to change the story. If the truth changes later, publish a new event such as `OrderCancelled` or `RefundIssued` to represent the next occurrence. “Complete” means sufficient to understand the fact within its defined business scope, not a snapshot of the entire database.

## 20. Each stream should have one clear event definition

If a stream contains `OrderPlaced`, `PaymentFailed`, and `CustomerUpdated` with different schemas and triggers, consumers must inspect a type and maintain multiple branches and schemas in one place. Validation and documentation become harder; the stream boundary no longer says what it represents.

The book recommends one logical event definition per stream. Here, “stream” means the logical event stream; it should not be confused with every physical detail of a broker or topic. Infrastructure might group storage for operational reasons, but consumers must still identify, validate, and process each contract without guessing.

This is a design guideline, not an unbreakable law. If the business problem gives a reason to combine event definitions, make clear which events may appear, how consumers distinguish their contracts and triggering conditions, and which costs the system accepts. Do not combine them merely to reduce the number of streams.

## 21. Use the narrowest data type that carries the meaning

Clear types help code generation, compilers, and serializers catch errors earlier:

| Avoid | Why it is error-prone | Describe instead |
|---|---|---|
| A number stored as a string | Consumers must parse it and handle empty/null strings and formatting errors | A numeric type with a clear range/unit |
| A boolean stored as an integer | `0` and `1` seem clear, but `2` or `-1` have no agreed meaning | A boolean or a specific enum |
| A pseudo-enum expressed as an arbitrary string | Typos and new values are hard to detect | An enum/schema rule plus an unknown-value policy |
| A timestamp without a timezone | The same string may mean UTC or local time | A defined format, timezone, and time meaning |

Consumers still need a policy for an unknown enum: use a meaningful fallback or stop for investigation. Ignoring a new value may be safe for a noncritical metric and dangerous if it causes an order to be treated as paid.

## 22. Single-purpose events avoid putting several businesses into one type

An event named `ProductEngagement` might initially record a user opening a product. When the business wants to track a movie trailer and a bookmarked book page, a producer might add `productType`, `actionType`, nullable `watchedPreview`, and nullable `pageId` to the same schema.

The schema then becomes a union of different business purposes: `watchedPreview` applies only to movies; `pageId` applies only to a book bookmark. Consumers must know which field combinations are valid and ignore data outside their branch. A `type` field does not remove complexity; it moves separate schemas into a larger union.

## 23. ProductEngagement: business change reveals the boundary

At first, `ProductEngagement` may be enough for a click event: `productId`, product type, and action. When new requirements arrive, the events have distinct meanings:

```text
MovieClick(movieId, watchedPreview)
BookClick(bookId)
BookBookmark(bookId, pageId)
```

There are more definitions, but each schema is closer to one business action. This does not mean the original event was wrongly designed; the business did not initially need to distinguish these details. When new needs turn an event into several purposes, the owner should revisit the boundary instead of adding nullable fields without limit.

Splitting events does not guarantee compatibility by itself. Decide which consumers will move, how long the old stream stays, and whether historical events must be replayed to create the new ones.

## 24. Keep the payload small enough and directly related

Small, clearly defined events are often easier to serialize, transmit, retain, and process. Before adding a field “just in case,” ask which consumer uses it, which decision depends on it, and whether it truly belongs to the event.

A very large payload can signal that a service is doing too much or that the event combines several truths. Still, some measurements or artifacts are unavoidably large. Define the scope and size limits instead of allowing messages to grow without bounds.

Choose between an ID-only event and one enriched with the data a consumer needs by asking what question the consumer must answer. If it needs the current state, an ID lets it read from the authoritative owner; in return, processing depends on that source's API, access rules, and availability. Replaying an old event may then return a newer state rather than the state that existed when the event was published. If the consumer needs to understand the fact as it happened and build its own projection, a richer payload avoids a read and reduces runtime coupling. The costs are copied data, a larger contract, and the risk of exposing or retaining stale information. Choose according to the meaning that must be preserved: an ID is not automatically a complete event, and a large payload is not automatically a trustworthy snapshot.

## 25. A pointer to large data creates another source that must stay correct

Instead of putting a large image or file in an event, a producer can send a pointer to object storage. This reduces message size, but the event now depends on data outside the stream: consumers need access, the object must exist, its content must not change, and the two retention policies must agree.

If the pointer targets a mutable object, replaying the same event today may return different content than yesterday. If the object has been deleted, the immutable event remains but its fact cannot be reconstructed completely. Use pointers deliberately—for example, to an immutable object version or content hash—and document who owns its lifecycle.

## 26. Involve consumers before the contract hardens

The producer knows how it creates data; a consumer knows which decision it must make. Reviewing an event sample, schema, trigger logic, null/enum values, replay, and failure behavior together can reveal misunderstandings before many services depend on the contract.

A consumer should not turn an event into an API for every special request; the producer still needs a meaningful domain boundary. But asking prospective consumers can expose missing fields, unnecessary payload, an event that is not single-purpose, or a timestamp that cannot be used. Record the decision and owner after the review so the contract does not live only in a meeting.

## 27. A signal-only event may not be a usable fact

A message such as `JobFinished(jobId)` says work ended but does not contain its result. A consumer must call another service to find the data; the stream is no longer sufficient as a source of truth for replay, and the two locations can diverge.

If the message is intentionally just a notification that wakes a consumer allowed to fetch the result, call it a signal and document where the result lives, access rights, freshness, and lookup failures. Do not present it as a complete business event. A fact event should contain the result a consumer needs to understand what happened.

## 28. Worked example: PlaceOrder leads to OrderPlaced

Assume an API receives `PlaceOrder` with `commandId=C-81`, customer `U-9`, one `SKU-RED`, quantity 1, and `correlationId=T-9`. The command is an intention; at this point we cannot claim that a valid order exists or that stock has been reserved.

```json
{
  "commandId": "C-81",
  "commandType": "PlaceOrder",
  "orderId": "O-81",
  "customerId": "U-9",
  "items": [{ "sku": "SKU-RED", "quantity": 1 }]
}
```

The Order owner checks its rules, records the necessary state, and coordinates reservation. In this example, `OrderPlaced` means the order was accepted and stock was reserved; payment may still be pending, so the event does not mean “paid” or “shipped.” The producer publishes the event only after that condition is met. If no stock remains, it publishes a separate event such as `OrderRejected` with a clear business reason; it does not publish `OrderPlaced` first and hope consumers check elsewhere.

```json
{
  "eventId": "E-901",
  "eventType": "OrderPlaced",
  "schemaVersion": 1,
  "occurredAt": "2026-11-02T10:30:00Z",
  "producer": "order-service",
  "correlationId": "T-9",
  "causationId": "C-81",
  "payload": {
    "orderId": "O-81",
    "customerId": "U-9",
    "items": [{ "sku": "SKU-RED", "quantity": 1 }],
    "currency": "VND",
    "totalAmountVnd": 12500000
  }
}
```

`totalAmountVnd` uses whole Vietnamese dong in this example; the contract must define the unit and rounding rule for every money representation. `eventId` identifies the fact; `orderId` identifies the order; `causationId` connects the event to the command. If the broker redelivers the same event, the consumer keeps `E-901` to recognize the duplicate; duplicate handling also depends on how the consumer records processed state.

## 29. The same schema with a different trigger can still break consumers

Initially, `OrderPlaced` is published only after an inventory reservation succeeds. Later, the producer keeps the schema but changes the trigger: it publishes as soon as the request is recorded, before stock is checked. A shipping consumer can still parse the message, but it may begin delivery for an order that is rejected seconds later.

A schema compatibility check cannot detect this semantic change. A new version or event definition may be needed; review its name, contract documentation, consumer tests, and migration plan. The transfer answer is **yes**: the same data shape does not imply the same fact.

## 30. Checklist before publishing an event

Before adding a consumer, producers and consumers should be able to answer:

- Which fact does the event record? Which business condition triggers it?
- Who owns its schema, trigger logic, and stream lifecycle?
- Are field types, units, timezone, nullability, and comments clear?
- Does the event have one purpose? Does each stream have one understandable definition?
- Are `eventId`, entity ID, `commandId`, and correlation ID distinct?
- Can old consumers read new data? Can new consumers read old history?
- For a breaking change, should entities be rebuilt or a new stream be created? Who moves consumers, and when is the old stream deleted?
- Does the event carry enough information to understand its fact without querying another source? Is the payload unexpectedly large or does it point to mutable data?
- How will retries, duplicates, replay, and unknown fields/enums be handled?

## 31. Remember it in one sentence

A command says “try to do this”; an event says “this happened”; an envelope says “this message has this identity, interpretation, and place in a flow.” A sound contract preserves both its structure and its triggering condition, so consumers can implement business meaning instead of guessing from field names.

When the domain changes, change the contract deliberately: publish a schema, run compatibility checks, coordinate consumers, and use a new stream or version when the old meaning is no longer true. When a message is only a signal, say so; when it is a fact, include the relevant outcome. This distinction lets services understand the same history while still deploying independently.

## 32. Further reading

- *Building Event-Driven Microservices*, Chapter 3, PDF pp. 57–70: data contracts, explicit schemas, compatibility, code generation, breaking changes, and event-design principles.
- *Microservices Patterns*, Chapter 5, section 5.3.3, PDF pp. 191–192: enriching events with data so consumers can act without querying the publishing service.
- Queue, pub/sub, and durable-log behavior is covered in a later note in the Messaging topic.
- Schema registry and long-term event-contract evolution are expanded in a later note in the same topic.
- [Outbox and the publication boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) connects a state-changing transaction with message publication.

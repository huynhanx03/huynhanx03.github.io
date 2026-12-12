---
title: "Event encoding and schema evolution"
category: "Messaging"
tags: ["messaging", "event-driven", "schema-evolution", "serialization", "privacy"]
description: "Follow an event from an in-memory object to bytes stored for years, then decode and replay it across producer, consumer, and schema versions."
updated: 2026-11-26
translationKey: "messaging/event-contracts-schemas-and-meaning"
draft: false
---

A producer writes `OrderPriced` to an event log. When the event is first published, `totalAmount` means the amount **before tax**. Months later, the product team changes it to mean the amount **after tax** without changing its name, type, or schema. An old consumer still decodes the message; dashboards keep running; replay reports no errors. The reported numbers are simply wrong.

This exposes several distinct layers: an in-memory value, its byte encoding, a schema describing structure, validation rules, and business meaning. A schema helps two sides agree on structure; it does not prove that they are describing the same fact. This note follows encoding through replay and explains how to evolve an event that has become long-lived history.

The note [Messages, commands, and events: giving data the right meaning](/en/notes/messaging/messages-commands-events-and-contracts/) explains that an event contract includes data and its publication condition. [API evolution and versioning](/en/notes/go/api-evolution-versioning-and-deprecation/) focuses on client/server APIs; this note reuses compatibility ideas from the perspective of an event log, where old data may be read years later.

A contract question appears when a consumer needs data beyond what the event carries. On page 191 of *Microservices Patterns*, `OrderCreated` may tell a consumer only the `orderId`; a consumer that needs order details must call the Order Service, adding a round trip and a runtime dependency on the data owner. On page 192, the book illustrates **event enrichment**: the event can carry details consumers commonly need, such as line items, delivery/payment information, and restaurant details. Consumers avoid another read, but the event class must change as requirements change; a change to a shared event can affect several parts of the application, and trying to satisfy every special request can make the payload grow without a clear limit. Listing 5.15 on physical p208 gives a concrete variant: `OrderCreatedEvent` carries the consumer ID, restaurant ID, line items, total amount, and restaurant name. Choose data based on the fact the producer owns and real consumer needs; the event need not contain the entire aggregate or database. The note on [event-driven topologies and data ownership](/en/notes/messaging/event-driven-topologies-and-data-ownership/) explains how a consumer builds a replica it owns.

## 1. An event can outlive the code that created it

While a service runs, it holds structs or objects in memory. When it writes an event to a broker, file, or database, it must turn those values into a byte sequence that can be transmitted and stored. A later consumer reads the bytes and reconstructs data its own program understands.

Code changes with deployments; the bytes already written often remain. A new consumer may need to read events produced by several generations of software. A rebuilt projection may process billions of records using today’s parser and business logic. An event contract is therefore more than an agreement between two processes running at the same time. It is also an agreement between today’s code and yesterday’s data.

## 2. Separate five layers often called “the schema”

Distinguish these layers:

| Layer | Question | Example |
|---|---|---|
| Value | What fact does the event record? | Is the amount before or after tax? |
| In-memory type | How does the program represent it? | `int64`, decimal, enum, or struct? |
| Encoding | How do values become bytes? | JSON text, Protocol Buffers, Avro |
| Schema | Which fields and types may appear? | `order_id` is required; `currency` is a string |
| Semantics | What do the fields and publication condition mean? | When is the event emitted; which taxes are included? |

An encoding can change while the schema stays the same; a schema can change while the meaning stays the same; and meaning can change without changing any of the first three layers. When someone says “compatible,” ask whether the parser can read the bytes, the validator accepts the structure, or the application still makes the right decision.

## 3. Decoding requires an interpretation that matches the bytes

Suppose a producer serializes `{ "orderId": "O-81", "total": 120 }`. A consumer needs to know that this is a JSON object, what type `total` has, what unit it uses, and what to do when the field is missing. The key name supplies only part of that information.

With an encoding that uses an external schema, the bytes may not contain field names or complete type information. The consumer needs the writer schema that created them before applying the read rules of its current version. If it selects the wrong schema, the same byte sequence can become a different value without an obvious syntax error. A schema ID or version must therefore travel with the record or be reliably discoverable, and the read path needs a defined response when the schema is unavailable.

Kafka makes this boundary visible: the broker stores payloads as byte sequences and does not know their schema or business meaning. Producers and consumers can share a schema to interpret the payload; a common schema repository helps both sides find the right description without embedding the full schema in every record. This reduces direct coordination between teams, but adds a service and compatibility policy to operate. A schema repository cannot confirm that two versions still describe the same business fact. See the [Kafka producer schema note](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/) for the serialization/deserialization path and the registry’s role.

## 4. JSON is observable, but syntax is not a complete contract

JSON makes payloads easy for people to inspect, log, and try with common tools. Keys remain in the text, so a consumer can often ignore a key it does not know. But producer and consumer still need agreement about types, required fields, `null`, numeric units, time formats, and behavior when a value is absent.

A JSON number does not say whether it is money, a large integer, a percentage, or a precise measurement. A consumer using an IEEE-754 runtime may not preserve every large integer exactly. If exact decimal arithmetic matters, define the representation and precision explicitly, such as an integer in the smallest unit or a decimal with a documented rule. Do not rely on a library’s incidental parsing behavior.

## 5. JSON Schema validates structure; it does not define all evolution policy

JSON Schema can constrain types, required fields, ranges, and object structure. A schema can also allow unknown keys or close an object so that extra keys are rejected. `additionalProperties` is part of that decision. The current JSON Schema specification is 2020-12; it separates Core and Validation, so validation keywords are not a complete compatibility policy ([JSON Schema specifications](https://json-schema.org/specification)).

A valid schema can still be incompatible with deployed consumers. Conversely, a change can pass a schema-diff tool while changing how a field is understood. Ask separately: which schema validates the payload, which rule compares writer and reader schemas, and which rule protects business meaning. The same pipeline may implement all three, but they answer different questions.

## 6. Binary does not automatically mean schema-aware or meaningful

“Binary” describes how bytes are laid out; it does not guarantee a small, fast, self-describing payload. A format such as MessagePack can still include key names alongside values. Another format may omit names and depend on an external schema.

Some formats are tied to a language-specific object model and runtime, making cross-language producers and consumers harder to connect; deserializing arbitrary objects from untrusted input can also introduce risks beyond reading data. When a field changes from a string to a number, JSON can represent both, but consumer code may still fail. With a binary encoding, changing field order or type representation can cause bytes to be interpreted incorrectly. Read the wire rules and evolution policy for the actual format; do not infer safety from the word “binary” or from the fact that some parser accepts the bytes.

## 7. Protocol Buffers uses field numbers on the wire

In Protocol Buffers, a field number identifies a field in a binary message; the field name primarily helps people and generated code. The number is therefore a durable part of the contract: additions need unused numbers; deleted fields should have their numbers and names reserved; a deleted number must not be reused because historical bytes could then be misinterpreted.

Proto3 preserves unknown fields when it reads and reserializes a binary message, but that information can be lost when converting through JSON or copying fields one by one into a new object. A new field can be wire-compatible and still break application code if a consumer has an enum `switch` with no branch for the new value. These limits and unknown-field behavior are documented in the [Proto3 language guide](https://protobuf.dev/programming-guides/proto3/); the [Protobuf best practices](https://protobuf.dev/programming-guides/dos-donts/) advise against changing field types.

“Wire-compatible” describes reading and writing under a particular format. It does not promise that every language, generated type, JSON gateway, relay, and business rule will handle the change safely.

## 8. Avro uses a writer schema and a reader schema

With Avro, a consumer needs the **writer schema** that created the bytes. It can then apply the **reader schema** expected by the current code. Resolution matches fields by name; writer fields unknown to the reader can be ignored; a required reader field absent from the writer may receive a default if the reader schema declares one.

A default is used during reading/resolution to fill a missing field; it does not mean the producer wrote that value into an old record. If the default is `"USD"`, missing currency in historical data does not prove that the original order used USD. Alias and resolution rules depend on the writer/reader schema pair; see the [Avro specification](https://avro.apache.org/docs/current/specification/). Avro is useful for schema-managed data flows, but it also makes schema identity and the registry part of the read path.

## 9. Choose a format for the data lifecycle and its readers

No format is best for every system. Consider producer and consumer languages, human readability, size, code generation, schema resolution, compatibility tooling, historical storage, and handling of unknown fields. JSON supports broad interoperability; Protocol Buffers uses field numbers in its wire contract; Avro supports resolution between writer and reader schemas.

This is a system choice, not a single benchmark contest. A compact format can require more schema operations; readable JSON can introduce ambiguity about numbers and `null`; generated code can catch shape errors but cannot understand business semantics. Choose a boundary the team can operate and replay reliably.

Kafka Guide contrasts JSON and XML as easy-to-use, readable formats that do not provide robust type handling or schema-version compatibility on their own. It presents Avro, originally developed for Hadoop, as a compact, strongly typed encoding whose schema is kept outside the payload. In the workflow described by the book, a schema change need not require regenerating code each time; writer/reader schema resolution can support backward and forward compatibility when the rules allow it. These are capabilities that depend on the chosen schema policy and tooling, not a promise that every change is compatible.

## 10. Compatibility always has a writer and a reader side

Do not say “the new schema is compatible” without naming who writes and who reads. For an event log with history, consider at least these paths:

| Situation | Question to answer |
|---|---|
| New producer → old consumer | Can the deployed consumer read the event and act correctly? |
| Old producer → new consumer | Can the new code read historical events and absent values? |
| New producer → new replay reader | Can a rebuilt projection interpret both old and new bytes? |
| Event through a relay | Does the intermediary preserve unknown fields and enum values? |

Names such as forward and backward compatibility are defined from different viewpoints by different tools and vendors. The least ambiguous approach is to name the writer and reader versions and check that specific pair. [API evolution and versioning](/en/notes/go/api-evolution-versioning-and-deprecation/) explores this matrix at the API boundary.

## 11. A rolling deployment makes old and new code coexist

During a gradual rollout, old and new producers or consumers may run at the same time. The system may also roll back, run a slow background worker, or keep a consumer offline for weeks. A safe change must account for versions that actually read and write, not just the newest version on the main branch.

For example, adding `taxAmount` may be safe if old producers do not send it, new readers behave predictably when it is absent, old readers ignore it, and intermediate code preserves it. But if an old consumer rejects unknown keys or relies on the old meaning of `totalAmount`, adding a field does not make rollout safe.

## 12. Data can outlive the code that produced it

Event logs, archives, backups, dead-letter topics, and snapshots can retain payloads longer than the service lifecycle. Removing a schema version from a repository does not remove bytes already written; removing a schema from a registry may even remove information needed to decode old payloads.

Before retiring a schema, format, or decoder, inventory where data lives, retention periods, backups, archived consumers, and replay requirements. Keep enough information to interpret history for the promised lifetime. If old events can no longer be read, state which historical range can no longer rebuild a projection or support an investigation.

## 13. Replay changes both data age and logic version

Replay often uses current code to process historical events. This can be useful when fixing a bug, but the new projection may not match the one produced earlier: the decoder may change, a new default may apply, business rules may be updated, and an external lookup may return a different result.

Reliable replay needs the original schema, the logic version or an explicit way to identify the change, the relevant event order, and a policy for suppressing or re-identifying side effects. For a rebuildable projection, writing to a new output and comparing it is often safer than overwriting in place. For a workflow that calls external services, replay must not resend payment or email commands as if they were new. See [Workflows and saga recovery](/en/notes/system-design/saga-concurrency-and-recovery/) for long-running state.

## 14. A relay can lose data it does not understand

An old gateway that reads a new message, constructs an object containing only familiar fields, and serializes it again may drop unknown fields. The initial processing can appear successful; the loss may surface later when the message is forwarded, stored, or sent to another service.

If a component only routes events, consider preserving the original bytes and schema metadata instead of deserializing and reserializing. If it must modify the payload, use a runtime and format that preserve unknown fields and verify the actual path, especially when crossing a binary-to-JSON gateway. “The parser ignores an unknown field” and “the relay preserves an unknown field” are different capabilities.

## 15. A new enum value is a separate case

An object may preserve unknown fields but still not know what to do with an unknown enum. `status=RECONCILING` may parse as a number or string, yet a consumer must decide whether to preserve it and defer, quarantine it, or reject processing. Mapping every unknown value to `FAILED` turns a new state into a false fact.

An enum default must be safe and meaningful. `UNKNOWN` is useful only if the consumer can distinguish “the producer explicitly sent UNKNOWN” from “the decoder does not recognize this new value.” For Protocol Buffers, generated enum and JSON behavior depends on the language and format; check the runtime and transport path in use.

The book recommends choosing a format with a way to handle unknown enum values, such as Protocol Buffers or Avro, rather than making every consumer guess. This is not a promise that every runtime will preserve and process the value in the same way: verify the actual path through generated code, JSON bridges, and consumers, then define whether to preserve, defer, quarantine, or reject it.

## 16. Renaming, deleting, and changing types cast a long shadow

A field rename can amount to deleting the old field and adding a new one when the encoding identifies fields by name; Avro aliases can help reader resolution. In Protocol Buffers, renaming a field while keeping its number can preserve binary wire bytes but affect source code, schema, JSON names, and other tools. Deleting a field leaves historical data behind; reusing its tag can make readers interpret old bytes as a different field.

Changing `int32` to `int64` is not automatically safe just because current values fit in the smaller range. Future data can exceed it; generated code can change type; JSON or an intermediary can round values. Evaluate the wire format, range, languages, JSON APIs, old consumers, and replay before changing a type.

## 17. Missing, null, and default can tell three different stories

A field can be absent because an old producer did not know it, present as `null` because there is no value, or present with a default because the producer confirmed that value. These states are not always equivalent.

In a business event, “tax not known,” “tax does not apply,” and “tax equals zero” can differ. If a consumer fills every missing field with zero, a report may merge unknown data with tax-exempt transactions. Document the meaning of missing, null, and default, and choose a representation that preserves distinctions that matter.

## 18. A schema registry manages metadata; it does not determine truth

A registry can store schemas by ID/version, check changes against a compatibility policy, and help producers and consumers use the same metadata source. It reduces the chance that each team invents a schema independently, but it does not fix semantics, ensure every consumer has upgraded, or prove that replaying old data produces correct results.

Decide who can publish, which policy applies, how schema rollback works, what deletion means, how the registry is recovered, and what consumers do when schema lookup fails. The registry is a dependency in the read path; observe lookup latency and errors, caching, and fallback. A successful schema registration does not prove an event is right for the business.

## 19. Code generation catches shape errors, not business errors

Generated types help producers and consumers use fields and enums consistently; a compiler can catch a changed generated type or API. But code generation does not know whether `totalAmount` includes tax, whether an event is emitted before or after inventory reservation, or which values are valid for the domain.

Use several checks for separate purposes: schema validation for payloads, a compatibility checker for writer/reader schema pairs, contract tests for producer/consumer behavior, and business invariants for meaning. For example, a test can assert that an after-tax `OrderPriced` event satisfies `total = subtotal + tax` when the tax rule is known. Automation should catch mechanical errors; domain owners define what is correct.

## 20. Meaning can change even when the schema does not

Suppose `totalAmount` is an integer in VND. Its name, type, requiredness, and encoding remain unchanged. The producer used to add up the pre-tax item amounts; it now adds VAT before writing the event. Every schema checker can report “no change.” Consumers still parse the integer exactly.

Yet a consumer that sums revenue, calculates VAT again, or reconciles against accounting will produce a wrong result. Structure answers “which values can be carried”; semantics answers “what does the producer assert?” The contract needs the unit, calculation, price-finalization time, included taxes/discounts, and event trigger.

## 21. Worked example: total changes from pre-tax to after-tax

The values below are synthetic. Originally, `OrderPriced.v1` records `totalAmount=100000`, meaning the pre-tax VND total. The Analytics consumer stores it in a `net_sales` column. After the change, the producer emits the same event schema but writes `110000`, including 10,000 in tax.

| Producer version | Bytes/schema | Producer meaning | Old consumer result |
|---|---|---|---|
| Before the change | `totalAmount: 100000` | Before tax | Writes `net_sales=100000` |
| After the change | `totalAmount: 110000` | After tax | Writes `net_sales=110000`, silently wrong by 10,000 |

When replaying the entire log with the current consumer, it cannot tell which records use the old definition if the event contains no version or distinguishing field. If it treats all records as after-tax, it misreads pre-change history; if it treats all as pre-tax, it misreads new data. No decode error appears.

## 22. A safe change preserves historical truth

Before publishing a new event, find out which old records are stored, which consumers use `totalAmount`, and which projections will replay them. Then choose a representation that distinguishes the meaning. Options include explicit fields such as `subtotalAmount` and `taxAmount`, a new field with a new meaning in a versioned contract, or a new event type/stream when the fact truly differs. No single versioning strategy fits every log.

Do not change the old definition and pretend historical events have the new meaning. If a projection must migrate, use a trustworthy timestamp or contract version, perform a clear backfill, compare results, and then move consumers. If the boundary cannot be determined, acknowledge that the data is ambiguous and handle that subset separately instead of inventing precision.

## 23. A version field helps only with a read policy

A `schemaVersion=2` can help select a decoder, but consumers still need to know which versions they support, what to do with an unknown version, and whether they can pass it through. A version written to metadata but lost when the event is archived or replayed is useless.

Versioning may use a schema ID, event type, stream, or payload; each choice has trade-offs. Avoid incrementing a version number whenever a schema changes without defining compatibility and semantics. With immutable events, the version should help interpret the original record; it should not make that record change meaning according to the “latest” schema.

## 24. Events spread sensitive data farther than a request

A field added to an event can be copied into many consumers, topics, data lakes, backups, and analytics environments, each with its own retention and access rules. Adding an email address, home address, or token is therefore a decision about data lifetime and reach, not just consumer convenience.

Include only fields needed for a defined purpose. For data that can change or requires separate access control, a controlled reference may be preferable; however, it adds a dependency, and replay may no longer reproduce the result if the object changes or disappears. Choose among a payload snapshot, immutable pointer, and authoritative-source lookup according to the event’s purpose.

## 25. Retention and deletion must account for every copy

Immutable events help reconstruction and audit, but they can conflict with requests to correct or delete data or with storage limits when payloads contain personal information. A tombstone in a stream does not automatically erase a copy in a consumer database, backup, export, or analytics warehouse.

Create a data map: which fields are processed, through which components, who owns them, what actions are performed, and how long each copy survives. The NIST Privacy Framework includes objectives such as manageability and disassociability; applying those objectives to event architecture is a **design inference**, not a legal conclusion about deletion periods. Risk-reduction options include keeping sensitive data out of logs, using revocable references or tokens, separating identity from event facts, and designing a deletion workflow that can find every copy. See the [NIST Privacy Framework](https://www.nist.gov/system/files/documents/2020/01/16/NIST%20Privacy%20Framework_V1.0.pdf).

## 26. Put four data paths side by side

The same schema may cross several boundaries with different requirements:

| Path | Main concern |
|---|---|
| Event log | Old data, replay, retention, and offline consumers |
| Database | Old rows meeting new code; migration and rollback |
| HTTP/RPC | Client/server versions deploy at different times; request/response direction |
| Durable workflow | Replayed logic and external side effects |

This note specializes in encoding and schema evolution. Continue with [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) for logs and retention, [Message delivery, ordering, and processing](/en/notes/messaging/message-delivery-ordering-and-processing/) for checkpoints and retries, and [Messages, commands, and events](/en/notes/messaging/messages-commands-events-and-contracts/) for how triggers belong to the contract. API details belong in the versioning note; durability and migration belong in the database topic.

## 27. A review checklist before publishing an event

Before changing a schema or producer behavior, ask:

- Who writes and reads the new record? Which offline consumers, relays, and analytics tools still exist?
- Can new consumers read all historical data? Can old consumers handle new records without changing meaning?
- Does the encoding preserve unknown fields and enum values through every intermediary, including JSON gateways?
- How are missing, `null`, defaults, unknown enums, units, and numeric precision interpreted?
- Which code and schema does replay use? Are side effects suppressed or assigned new identities?
- Did the trigger, unit, tax, time, or business definition change even though the schema did not?
- Which personal fields exist in the log, archive, backup, and consumer copies, and what are their access and retention rules?
- Does the event state one fact, have one clear stream definition, and use narrow types that fit the domain?
- Does the payload include only relevant information, and have prospective consumers reviewed the contract?
- Is this a business fact or only a signal? If it is a signal, do consumers know where to obtain the authoritative result?
- Which questions do compatibility tooling, contract tests, and business invariants each verify?

If you cannot point to an answer or owner for an item, treat it as work to resolve before rollout rather than assuming a tool will detect it.

## 28. Check your understanding: does schema compatibility preserve semantics?

No. Schema compatibility checks a structural or encoding relationship under a particular policy and writer/reader pair. It does not prove the trigger is still correct, that a field keeps the same unit, or that consumers calculate the right result. `totalAmount` can keep its name and type while changing from pre-tax to after-tax; every parser still runs, but reports now combine two definitions.

When meaning changes, the boundary must be represented: a new event, field, or version, or trustworthy metadata; a consumer and replay plan; and a way to reconcile data. If the system cannot identify which definition a record uses, state that limitation and handle the ambiguous records separately. This matters more than incrementing a schema version for appearance.

## 29. Further reading and source scope

- *Building Event-Driven Microservices*, Chapter 3, PDF pp.57–70: data contracts, schemas, triggers, compatibility, and event design. The companion note [Foundations of event contracts](/en/notes/messaging/messages-commands-events-and-contracts/) already presents that introduction in full.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 5, PDF pp.185–216: encoding, JSON and binary, Protocol Buffers, Avro, schema evolution, and dataflow between versions. General API analysis is in [API evolution and versioning](/en/notes/go/api-evolution-versioning-and-deprecation/); this note focuses on historical events, replay, and privacy.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 1, PDF p.28: the broker treats payloads as bytes; a schema and shared schema repository help producers and consumers agree on interpretation. This illustrates the role of a contract outside the broker; it does not guarantee every schema change is compatible.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, physical PDF p.191: the opening of event enrichment notes that a consumer needing order details beyond `orderId` may call the Order Service to query them. The comparison of options continues from p.192 and is audited separately in R0192.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, physical PDF p.192, R0192: Listing 5.2 shows an `OrderCreated` event enriched with details consumers commonly need; the book weighs fewer queries against event-class stability and the risk of trying to satisfy too many consumer needs.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, physical PDF p.208, R0208: Listing 5.15 illustrates `OrderCreatedEvent` with `OrderDetails` containing a consumer ID, restaurant ID, line items, total amount, and restaurant name. This is the chapter’s example payload, not a claim that every consumer needs every field.
- Official format references used to check format behavior: [Proto3 guide](https://protobuf.dev/programming-guides/proto3/), [Protobuf best practices](https://protobuf.dev/programming-guides/dos-donts/), [Avro specification](https://avro.apache.org/docs/current/specification/), and [JSON Schema 2020-12](https://json-schema.org/specification).

The `OrderPriced` examples, amounts, versions, and retention choices are synthetic teaching data. Compatibility terminology can differ between tools; check the tool’s convention and name the actual writer/reader pair. This note does not treat an encoding or schema registry as a guarantee of business correctness.

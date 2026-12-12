---
title: "Streaming Data Products: From Need to Data Contract"
category: "Messaging"
tags: ["data-product", "streaming", "asyncapi", "cdc", "data-contract"]
description: "Follow how a consumer need becomes a data product with clear meaning, schema, interface, access rules, and freshness targets."
updated: 2026-11-22
translationKey: "messaging/streaming-data-products-and-asyncapi"
---

An operations team wants to know how much of each product remains at every store so it can decide when to replenish stock. If the Inventory team publishes a topic called inventory, consumers still do not know whether a record describes the latest stock or a quantity change, which store it belongs to, how late it may be, or who will fix the data when it is wrong.

A **streaming data product** addresses both the interface and the responsibility around it. It tells consumers what the data means, how it is produced, how to use it, who owns it, and where to find its operational promises. A Kafka topic can be part of the product; a topic name alone does not make it one.

This note follows one example: the Inventory team publishes stock changes for each store and SKU. We will trace the path from a consumer question through source capture, transformation, schema, contract, access, and detecting late data.

## 1. Start with the consumer’s decision

Suppose the Replenishment team needs the sellable quantity at each store. It wants changes within one minute so it can create replenishment suggestions. Before choosing Kafka, a format, or a tool, the Inventory team needs to clarify:

- The data unit is one SKU at one store.
- The consumer needs the quantity confirmed after the inventory operation commits.
- Each change must identify its business time and record revision.
- The consumer needs to rebuild current state after an interruption; analytics also wants history.
- The Inventory team owns the data; readers must receive access through their identities.
- This example uses an assumed target: 99% of committed changes should be visible in the topic within 60 seconds. The target must be measured and agreed with consumers; Kafka does not provide it by itself.

These answers define the product before they define the infrastructure. If a consumer only needs current stock, a periodic snapshot might be enough. If it needs to know that an item sold out and was replenished between two reads, it needs the intermediate changes. If it needs a five-year chart, the hot stream’s retention might not be enough, so history may need another store.

A data product starts from use because the same source table can support different decisions. An inventory operator needs the latest value; an auditor needs history; a forecasting model needs both time and measurement semantics. A single interface that combines all these needs without stating its purpose often forces consumers to guess.

## 2. What promises does the product need?

A useful contract answers more than “which fields are in the record?” The following requirements are related, but none replaces the others:

| Contract area | Consumer question |
| --- | --- |
| Meaning | Does “stock” mean sellable units, physical units, or units after reservations? |
| Quality | Which values are valid? Are invalid records rejected, quarantined, or corrected? |
| Freshness | How long may it take from source commit to consumer visibility? |
| Continuity | If a consumer is offline, can it resume, or must it load a new snapshot? |
| Interoperability | Which schema, data types, key, and evolution rules apply? |
| Throughput | What write/read rate can the product serve under measured conditions? |
| Security | Who may read it? Which fields may leave the domain? |
| Discovery and support | Who owns it, where is the documentation, and whom should consumers contact? |

Not every property belongs in one AsyncAPI file. A schema describes message structure; a catalog or product page can hold the owner, definitions, freshness SLO, retention, lineage, access instructions, and support channel. Consumers need one discoverable entry point and must be able to tell which promises are measured.

The book turns its requirements into seven implementation questions: has data been standardized and is there a policy for bad records; are PII/PHI protected by tokenization or encryption and access defined through ACL/RBAC; does the schema describe the final product in formats the consumers’ languages can read; is the read path convenient and optimized with choices such as partitioning, indexing, bucketing, or compaction; can lineage be followed recursively through upstream-product metadata; can consumers find and understand the product from a sufficiently descriptive catalog entry; and can the product serve required history rather than only the latest value? Storage optimizations depend on the system; these are choices to measure, not switches that must all be enabled. The ingestion mode also affects the consumer experience: a synchronous call can make the consumer wait on the source path, while asynchronous processing decouples the two sides but needs clear freshness, lag, and recovery expectations.

Do not wait until many consumers arrive to think about lineage: if metadata does not retain references to inputs and transformations, retrofitting lineage may require reconstructing the pipeline history. Master data is a separate concern too. A data product may provide reconciled employee records, but then the domain needs suitable master-data-management capabilities; not every product needs a golden record.

Quality needs an error policy. For example, availableUnits cannot be negative. The pipeline might quarantine an invalid record with a reason for investigation; silently dropping it would leave consumers with stale data and no explanation. If the system fails fast, it also needs an alert and recovery path so one bad row does not block the stream indefinitely.

The product also needs enough data to explain and recover results. Keeping only the latest state can serve an application quickly, but it cannot rebuild history. Keeping every change forever increases storage, security, and deletion costs. Retention is part of the contract, not merely an operational setting.

## 3. A product can be derived from several sources

A data derivative is data produced by combining or transforming one or more upstream products. The inventory product might take quantity changes from the Inventory system, SKU descriptions from the Product domain, and store mappings from the Store system. Consumers should not have to join those three sources and decide for themselves which record wins.

An input might be at rest in a table or file; ingestion moves it into a stream so other domains can receive ongoing changes. But moving data from “at rest” to “in motion” changes only how it is transported. The product still needs clear schema, semantics, access, freshness, and lineage.

The transformation flow should publish lineage: which inputs it used, which transformations ran, and which products depend on the result. If an upstream schema changes or becomes delayed, lineage helps identify affected consumers. Metadata needs to evolve with the data; an old catalog snapshot will eventually misdescribe the running pipeline.

When a product uses data from another domain, its producer needs a durable reference to the upstream product and its descriptive metadata. A derivative chain can cross several domains, so lineage must follow those relationships rather than stop at the nearest source. A one-time lineage snapshot can become inaccurate when schemas, quality, or structure later change.

Each domain may consume other products and publish new ones. Ownership belongs with the team that understands the meaning and is accountable for the product contract. It does not require every domain to own a broker, registry, or processor; a self-service platform can provide shared capabilities.



See [data mesh and domain ownership](/en/notes/messaging/data-mesh-domains-and-data-products/) for how products fit within team boundaries, and [lineage and freshness](/en/notes/messaging/data-observability-freshness-and-lineage/) for tracking origin and recency.

## 4. Snapshots and CDC answer different questions

A new consumer often needs an initial state before it can follow changes. One approach is to load a snapshot and then continue with Change Data Capture (CDC), which captures committed changes from a database log.

The book calls a client request that returns a snapshot synchronous or batch consumption. For example, a client may use ODBC/JDBC to query a batch from the source service. This is simple when the consumer needs only the state at read time. But if the client requests another snapshot, subtracting the two results can show the current difference; overwriting the old snapshot loses the history of changes. Neither approach recovers every write that happened in between.

Suppose a customer’s name changes from Robert to Bob at 12:01 and back to Robert at 12:03. Snapshots at 12:00 and 12:05 are identical. The consumer cannot know that two events occurred; comparing only the snapshots suggests nothing changed. A snapshot API can still be useful, but it is not a complete event stream. If snapshots are used to emulate a stream from a source without CDC, the contract should state its granularity, latency, and possibility of missing intermediate states.

CDC reads a transaction log or an equivalent mechanism to emit committed inserts, updates, and deletes. Instead of asking the source only “what is the current value?”, the consumer subscribes to new entries in the change log. A connector may take an initial snapshot, record a log position, and continue from there; the exact consistency mechanism depends on the connector and database. Current Debezium PostgreSQL documentation describes snapshotting and continuing from the captured position; actual behavior still depends on the connector, database, permissions, log retention, offsets, and recovery configuration. If a connector is stopped until the required WAL is no longer available, it might need to take another snapshot. CDC reduces the blind interval between polls, but it does not create business semantics or guarantee unlimited replay; log and stream retention determine how far back a rebuild is possible.

CDC does not supply business meaning by itself. A record saying UPDATE inventory SET quantity = 12 means a row changed; it does not necessarily mean “the warehouse team confirmed 12 sellable units.” The change may have come from a repair, synchronization, or technical operation. If a consumer needs a business event such as StockReserved or StockReleased, the domain must define and emit it at the appropriate point in its workflow.

| Record type | What it tells us |
| --- | --- |
| Snapshot | A state observed at a particular read time |
| CDC | How a database row changed |
| Domain event | Which business fact occurred according to the domain contract |

These records can coexist in one system, but CDC should not be called a business event unless its contents and emission point carry those semantics. A platform with a commit log and suitable retention usually supports replay and Kappa-style rebuilding better; sending data to another broker does not recreate history that the source or destination has already discarded.

## 5. A connector moves data; it does not own the product

Kafka Connect provides a runtime for source connectors that move data into Kafka and sink connectors that move it out. In distributed mode, several workers can run a connector’s tasks; a task is a unit of work the connector can divide. tasks.max sets the requested upper limit, but a connector may create fewer tasks when its source or implementation cannot split the work further.

Connect is useful when an available connector already understands the source or destination protocol, retries, offsets, and basic operations. Connectors for popular databases and cloud stores may be maintained by their vendors, sometimes with support plans; if one is missing, the central platform team can build and share it instead of having every domain reinvent it. Simple Message Transformations (SMTs) can rename a field, remove a field, add small amounts of metadata, or perform a simple type conversion. Joins, aggregates, stateful processing, and multi-step business rules belong in a suitable stream processor or application; hiding them inside a short transform chain makes them difficult to test and explain.

A connector does not turn data into a product on its own. The Inventory team still has to identify the authoritative source, tables to capture, meaning of each column, invalid-record policy, partition key, access rules, and freshness target. The platform team can maintain shared connectors; the domain owner remains accountable for semantics and consumer promises.

In distributed Connect, workers coordinate to run tasks and can reassign them when membership changes. Connect's REST API creates, updates, and reports the state of connectors and tasks; a platform team can put connector configuration through CI/CD so it is reviewed and deployed consistently. This is Kafka Connect's operational interface, not a universal interface for every data product. Existing connectors reduce initial effort, but teams still need to know who maintains the plugin, how it is upgraded, what source permissions it uses, and how it is supported when it fails.

The book illustrates four Spark wrappers aimed at different groups: Big Data Integrator uses drag-and-drop for integration engineers and business analysts; Sparknado lets Airflow engineers build DAGs; Apache Envelope describes a DAG in YAML without requiring Python or Scala; Splunk SPL to Spark lets security hunters use familiar SPL syntax against log data. These names are examples from the book’s publication period. The design lesson still applies: an interface should lower the barrier for the users’ actual work and help them react faster; an easier abstraction does not guarantee a correct, recoverable pipeline with lineage.

Snapshot polling can work with a source that has no CDC log, but its interval introduces latency and query load. Polling too often increases load; polling too rarely can miss intermediate states. Choose the mechanism based on what the consumer needs to know and what the source can support.

The book lists Debezium connectors for MySQL, MongoDB, PostgreSQL, Oracle, SQL Server, IBM Db2, Cassandra, and Vitess. This list reflects the book’s publication period; it does not promise that every connector is equally supported today. Check the exact database and connector version. The book illustrates Debezium running in Kafka Connect and draws Debezium Server sending data to Redpanda or Pulsar as an alternative runtime for some targets. These are examples from the book’s publication period, not a current support matrix. A different runtime does not change the semantics of the source data. The connector, runtime, and sink must be compatible, and delivery/error behavior can differ between the two deployment paths. Do not infer from an older diagram that every current connector supports every target platform.

When a transformation runs in a stream processor, the pipeline’s DAG can make its steps visible and help produce lineage. A transformation hidden inside a connector is often harder to observe and trace. Put stateful or explainability-sensitive logic where its state can be managed, its behavior tested, and input-to-output relationships recorded.

## 6. Transformations must preserve meaning and security boundaries

Before publication, a product might standardize units, filter irrelevant data, enrich store names, remove internal fields, or tokenize sensitive values. Each transformation can change how a consumer interprets a record, so the flow should identify its inputs, rules, and logic version.

Standardization is more than making data look tidy. If domains use different conventions for phone numbers, dates, or units, each consumer must build another converter and may interpret values incorrectly. A domain should apply agreed standards before publishing, while retaining enough lineage to explain how the output was produced. The book’s example standardizes phone numbers into a form such as `1-234-567-8900`; this illustrates an internal standard, not a valid format for every country.

For example, changing quantity from “physical units” to “sellable units after reservations” while keeping the same field name breaks the contract even though the schema is unchanged. Changing the unit from boxes to individual products also changes meaning and usually needs to be represented clearly in the schema or event version.

Access should be enforced through identities, ACLs, or the platform’s policy system. Do not put real credentials in AsyncAPI documents or payloads. Minimize each record to what the consumer needs; an email address or identifier in a log can be copied into topics, a lake, backups, and many projections.

Schema validation catches shape errors. It does not prove that stock is correct according to the business rules or that a consumer is allowed to process every field. Structure, business invariants, authorization, and data flow need separate checks.

Different ways to handle sensitive data preserve different capabilities:

| Method | What does the consumer receive? | What needs management? |
| --- | --- | --- |
| Tokenization | Replaces a value with a token; a separate service may resolve it if the caller is authorized. A token can preserve the original format, or part of it, when existing consumers depend on that format. | Who may resolve it? Is the mapping service protected and audited? |
| Encryption | Replaces a value with ciphertext that can be decrypted with the right key. The original format is usually not preserved. | Who holds, grants access to, rotates, and backs up the key? |
| Filtering | Removes the sensitive field from the product entirely. | Does the consumer truly not need the field for its stated purpose? |

Do not collapse these methods into one label such as “secured.” They differ in reversibility, representation, and risk. The book suggests SQL UDFs as one way to implement obfuscation; that code should be reviewed as security logic, not just a convenience function. If you use FILTERED, TOKENIZED, or ENCRYPTED tags, define what each means and link to the policy being applied.

The book uses HIPAA and GDPR as examples of data-protection obligations, not as a complete compliance guide. The HIPAA Privacy Rule applies to PHI within the scope of covered entities and business associates; the GDPR defines personal data around an identified or directly or indirectly identifiable person. A topic field name or tag cannot determine legal scope by itself. Product owners and privacy/legal teams need to assess the applicable law, purpose, dataset, access, and retention. See the [HHS Summary of the HIPAA Privacy Rule](https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html) and the official [GDPR text on EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).

Processors such as Flink or ksqlDB can transform, join, and enrich streams. SQL can make a pipeline easier for more engineers to read, but it does not make a stateful join free: the processor still has to manage state, time, errors, checkpoints, and recovery. A user-defined function (UDF) helps when built-in expressions are not enough, but custom code adds testing, deployment, compatibility, and security work. The product names and examples in the book reflect its publication period; treat them as examples of tool categories, then check documentation for the version you plan to run.

The chapter’s SaaS stream-processor model hides the engine behind an SQL interface. Connectors read sources or write sinks; streams represent data flows; SQL pipelines join and aggregate them into new streams. With Flink, the book shows a domain combining derivatives from several domains, then publishing the result for others or replicating a copy closer to consumers. Self-service can reduce the need for every domain to provision infrastructure and write specialized code, but it does not remove responsibility for state, permissions, cost, and failures.

The book contrasts Flink’s event processing with Spark Structured Streaming’s low-latency micro-batches. This is an architecture description from the book’s publication period, not a conclusion that applies to every current version. The book’s diagrams include Kafka, Redpanda, and Pulsar, and mention RabbitMQ and Kinesis as possible inputs through a processor. A processor may connect several platforms when connectors support them, but reading from a broker without a commit log does not mean it can replay complete history like a retained log. Evaluate connector coverage, semantics, recovery, and support before calling a system “platform-agnostic.”

This chapter describes Flink joining multiple platforms and ksqlDB building SQL pipelines on Kafka. Check this product boundary against the version you use: current Confluent documentation still describes ksqlDB as a processing layer built on Kafka Streams, not as an engine that is neutral across brokers.

A SQL interface can help a domain create source/sink connectors, declare streams or tables, and save pipeline statements in files that can be promoted from development to staging and then production. This helps with workflow and review; SQL does not make a pipeline portable across engines by itself. The book’s example extends expressions with Java UDFs; keep them small, name their input and output types clearly, and deploy them with the processor version that supports them.

In the book’s ksqlDB example, `CREATE SOURCE CONNECTOR` connects Debezium to MySQL; `CREATE SINK CONNECTOR` can write a topic to S3. Building a pipeline through one CLI reduces tool switching, but the configuration still needs to specify permissions, hosts, tasks, and destination format. The examples show database user/password and AWS key fields as placeholders; never commit real secrets in SQL files or repositories. Connector configuration still needs review and an appropriate secret store.

The ksqlDB example uses `EMIT CHANGES` to push new query results continuously to a consumer. This is an unbounded push query; a pull query returns a finite result when requested. Consumers need to know whether they subscribed to an update stream or asked for a snapshot so they do not treat snapshot results as an event sequence.

The book presents ksqlDB as a SQL layer on Kafka Streams, creating stream/table-like structures from topics and supporting joins, aggregates, and source/sink connector provisioning through one interface. Its example limits deployment to one Kafka cluster, unlike a processor designed to connect multiple platforms. This is a book-era product description; general SQL does not imply that a query runs on every broker or engine. When domain engineers lack Java skills, a platform team can build and maintain shared UDFs instead of asking each domain to implement custom code.

## 7. A schema describes shape; serialization describes bytes on the wire

A schema describes field names, types, required values, and sometimes structural constraints. The book’s JSON Schema example lists each field and type, then a `required` list; that checks presence and shape, not whether a measurement has the correct business meaning. Serialization converts a record into bytes for sending and reading. The two are related but not interchangeable.

JSON is often easy to inspect and broadly supported. Avro and Protocol Buffers use schemas to represent data compactly and support generated code; they require clearer schema-management and compatibility processes. Parquet and ORC are commonly suited to columnar storage and analytical queries over batches. It is too broad to say they “cannot be used for streaming”; the question is whether a consumer receives individual messages or files/batches, and which read pattern the storage system serves.

The book’s COVID data table illustrates that a schema describes both entities and measurements: country, country code, date, record ID, and counts for new cases, deaths, recoveries, and totals. If a producer calls a field NewDeaths while a consumer interprets it as a cumulative total, both sides may parse the data without sharing interoperable semantics. Agree on names, types, and meaning before choosing JSON, Avro, or Protocol Buffers.

Schema compatibility also has a defined scope. For example, Confluent Schema Registry provides backward, forward, full, and transitive modes, with rules that depend on schema format and configuration. “Backward-compatible” needs to identify which readers and writers are supported. A compatibility checker cannot tell whether availableUnits changed from physical stock to sellable stock.

In AsyncAPI, `messages` describes a message envelope, while `schemas` describes the structure of the payload inside that envelope. `headers` can carry metadata such as a correlation ID; `payload` can define a schema inline in YAML or reference another definition with `$ref`. The book separates the `covidapi` message from its `covidapi` schema, then uses `schemaFormat` to identify Avro serialization. A `$ref` to Schema Registry helps a consumer find a schema and version; the registry may enforce a compatibility policy, but a reference URL does not grant read access, guarantee registry availability, or validate business meaning.

Choose a key and time semantics alongside the payload. The inventory example might use storeId + sku as its key so updates for the same pair usually reach the same partition and a consumer can update the same entity. This is a grouping and per-key ordering choice, not a promise of global ordering. If one hot key carries much of the traffic, its partition can become overloaded.

## 8. AsyncAPI makes an asynchronous interface visible

AsyncAPI describes parts of asynchronous communication such as servers, channels, messages, and operations. The book uses AsyncAPI 2.2.0; the shortened example below uses AsyncAPI 3.0.0 to reflect the specification we checked. In v3, channels and messages are declared separately from operations; an operation points to a channel and uses action send or receive.

AsyncAPI is an open-source interface definition language (IDL) for describing asynchronous APIs independently of a programming language. A YAML document can help producers and consumers agree on connection points, messages, and interaction; a domain registers it in a catalog so users can find and subscribe to the product. Tools can read the contract to generate clients or HTML documentation for the catalog. Automation such as connector creation still needs an application or service to call an API; writing YAML alone does not create a topic, connection, or access grant.

Figure 4-13 places this structure beside OpenAPI: the author borrows the machine-readable contract and self-service catalog approach, but the two documents describe different interaction models. The figure labels OpenAPI 3.0 and AsyncAPI 2.0; the YAML examples that follow use AsyncAPI 2.2.0, while this note’s example uses 3.0.0. Treat the figure as a conceptual comparison, not as a reason to copy structure across versions.

Here is a shortened example for the Inventory application publishing stock records:

~~~yaml
asyncapi: 3.0.0
info:
  title: Inventory stock-level events
  version: 1.0.0
  description: >
    Owner: Inventory domain. Reports the latest sellable quantity after a
    committed stock change. Target freshness: 60 seconds.
defaultContentType: application/json
servers:
  production:
    host: kafka.example.com:9092
    protocol: kafka
channels:
  stockLevel:
    address: inventory.stock-level.v1
    messages:
      StockLevelChanged:
        name: StockLevelChanged
        title: Sellable stock level changed
        payload:
          type: object
          required:
            - eventId
            - storeId
            - sku
            - availableUnits
            - sourceRevision
            - occurredAt
          properties:
            eventId:
              type: string
            storeId:
              type: string
            sku:
              type: string
            availableUnits:
              type: integer
              minimum: 0
            sourceRevision:
              type: integer
              minimum: 1
            occurredAt:
              type: string
              format: date-time
operations:
  publishStockLevel:
    action: send
    channel:
      $ref: '#/channels/stockLevel'
    messages:
      - $ref: '#/channels/stockLevel/messages/StockLevelChanged'
    summary: Publish a committed sellable-stock change
~~~

send is read from the perspective of the described application: the Inventory application sends a message to the channel. If we describe the Replenishment application instead, its consuming operation is receive. Check the specification and generator versions used by the project; v2 places publish/subscribe inside a channel item, so an older example cannot be copied unchanged into a v3 document.

This document helps reviewers see the topic address, message, payload, and operation direction. It does not create the topic, grant ACLs, verify registry compatibility, enforce the freshness SLO, or prove that availableUnits has the same meaning for producer and consumer. The owner, retention, key strategy, lineage, access procedure, and operational dashboard need to be linked or published in the corresponding catalog or system.

### A channel describes where a consumer receives messages

In the book’s example, the `covid` channel matches the Kafka topic name. Its `subscribe` operation says the described application reads from that topic; the example documents only the consumer side, so it omits `publish`. A producer contract would describe the sending direction. In AsyncAPI 3, those directions are expressed as `receive` and `send` actions from the application’s perspective. The example’s `x-confluent-cloud-security` extension is specific to Confluent, not a shared security field for every Kafka cluster. A channel description can reference a schema/message and a security scheme; each reference must resolve to an actual definition.

One distinction matters in the example: `correlationId` points to a message field used to connect or trace messages in a flow. The book uses `CountryCode` and suggests it may also be the Kafka key. The concepts are not interchangeable: a correlation ID supports tracing; a Kafka record key affects partition selection through the partitioner. A system can deliberately use the same value for both, but the contract must say so and the producer must actually set the Kafka key. The [AsyncAPI correlation ID definition](https://www.asyncapi.com/docs/reference/specification/v3.0.0#correlationidObject) is separate from the [Kafka ProducerRecord key](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), which is an input to partition selection when no partition is set directly.

A complete document commonly uses sections according to their roles: info introduces the API; servers describe environments and protocols; channels define addresses and messages; operations describe whether the application sends or receives; components hold reusable structures; bindings add Kafka-specific details. externalDocs can point to a catalog, dashboard, lineage, or access guide. A schema can be referenced externally, for example from a schema registry, but that reference only helps locate a schema; it does not guarantee the registry is available or that a consumer has permission to read it.

In the book’s examples, `info` gives the product name and version, description, license, and support contact; `externalDocs` points to an explanation or URL consumers can open for more information. `tags` can group related data products; the author presents this as groundwork for connecting metadata into semantic relationships in a later chapter. These fields make a contract easier to find and understand, but they help only if the catalog actually ingests and indexes them.

A message can have headers and a payload. Headers carry protocol or application metadata; the payload carries the main data. A correlationId can connect messages in one processing flow, while a Kafka binding can declare a key used to route or group records. Components/messages and components/schemas allow definitions to be reused through $ref; a code generator can create types or client scaffolding from the contract. Generated code still does not know business rules or prove that the producer emits a message at the right time.

In `components`, the book separates reusable objects into `messages`, `schemas`, `securitySchemes`, `messageTraits`, and `operationTraits`. They do not become API behavior merely because they appear in YAML: a channel, operation, or message must reference them through `$ref` or a trait. A message wraps the payload; a schema defines the data an application parses. Kafka `bindings` add protocol-specific fields such as a key and `bindingVersion`, while the channel identifies the topic being described. A binding does not create a topic or configure a broker; it gives tools and readers more contract information.

Security schemes describe how an application authenticates or connects; they are not a place to store real usernames, passwords, API keys, or secrets. The pages list username/password, certificates, API keys, OAuth 2, and OpenID as options; the chapter implements only username/password for its example. `securitySchemes` declares an authentication type, while the example’s `description` contains configuration text for the client to read. Free-form description text is not a validator or broker-enforced configuration. The example uses variables instead of real credentials; a public note should likewise contain only variable names or placeholders. A consumer requests access, the owner approves it, and the system grants an identity/secret through a protected path. Putting real keys or secrets in YAML, a catalog, or generated documentation can expose access. Where possible, automate credential provisioning through identities, ACLs, and a secret manager instead of sending secret strings manually.

Tags such as QUALITY_VERIFIED or TOKENIZED can help discovery, but they are only metadata supplied by the author. A quality or freshness claim needs a definition, threshold, measurement, observation period, and place to inspect the result; a label does not replace validation or monitoring.

The book’s Kafka example describes a server with an address, protocol, and security scheme, then sets `defaultContentType` to JSON; Avro and Protocol Buffers are mentioned as alternatives. Its security example names `SASL_SSL` with the `PLAIN` mechanism: read this as SASL authentication over an SSL/TLS connection; `PLAIN` does not encrypt the password by itself. Current Kafka documentation recommends using SASL/PLAIN only over TLS. AsyncAPI records the configuration an application intends to use; the broker listener and client must be configured consistently, and credentials must come from a secret manager. The [Kafka security overview](https://kafka.apache.org/44/security/security-overview/) and [SASL authentication guide](https://kafka.apache.org/44/security/authentication-using-sasl/) confirm this boundary.

`messageTraits` and `operationTraits` collect reusable metadata for a generator to apply when creating a client. For example, traits can add common message headers/correlation IDs or Kafka `groupId` and `clientId` settings to an operation. AsyncAPI Generator can produce client code for a declared language and platform. Generated code is a starting point: verify group IDs, permissions, retries, offset commits, and failure behavior before production; a trait does not guarantee a correct runtime configuration.

This page introduces data tags because quality and security are difficult to reduce to one score. Consumers may need either a raw product or a standardized/enriched product from the same source; tags help them identify the product and the access they need. The table of concrete tags and definitions starts on the next page, in block R0097.

### Quality and security tags help consumers choose a product

The following tags are vocabulary suggested by the book, not a taxonomy required by AsyncAPI. They help consumers understand how data was processed and what to consider when consuming it:

| Group | Tag | Meaning in the book’s example |
|---|---|---|
| Quality | `RAW` | Raw data from the source. |
| Quality | `STANDARD` | Transformed to meet format standards. |
| Quality | `ENRICHED` | Standardized and enriched with additional information. |
| Security | `FILTERED` | Sensitive information was removed, or the payload contains no sensitive data. |
| Security | `TOKENIZED` | A sensitive value was replaced with a token and can be recovered through a protected lookup mechanism. |
| Security | `ENCRYPTED` | The original value can be recovered with the required key. |

The same source can produce `RAW` and `ENRICHED` products; a consuming domain chooses the one it needs and requests access. `STANDARD` says only that data meets the stated format standards; it does not mean “business-correct” or “high quality” for every use case. A tag is declared metadata, not proof that a transformation or protection control ran correctly. Define it where consumers can inspect it and verify the policy, token lookup, encryption, key management, and actual data. If `FILTERED` means fields were removed, name those fields and why; if it means no sensitive data existed in the first place, say so. Do not let domains assign different meanings to the same tag.

### Throughput helps consumers estimate service capacity

Throughput tells a consumer how quickly data arrives and how close the topic is to its capacity. The book measures it in megabytes per second (MB/s), contrasts slowly changing dimensions with fast clickstream data, and shows a `throughput` tag with a value of `10/mbps` and a URL describing topic configuration such as partition count. The example’s `10/mbps` notation can be confused with megabits; a real contract should state the exact unit, measurement window, measurement point (producer, broker, or consumer), and whether the figure is average or peak. The URL should lead to the current method and configuration. A number describes a defined observation or capacity; it is not an indefinite promise without an SLO, workload test, and operating conditions.

### Register the product, lineage, and version

After defining the interface, the domain needs to register the product in a catalog or another place consumers actually use to discover data. Link the AsyncAPI document, schema registry, source, semantic documentation, owner, lineage, access guide, and dashboard. If a product is built from outputs owned by several domains, record each input relationship and transformation so a consumer can trace the result recursively to its origins; recording only the immediate topic can hide the dependency chain. The book suggests placing upstream links in tags or URLs so the catalog can navigate to the source product’s metadata.

A schema version and a data-product version answer different questions. A schema version identifies structure; a product version can also include semantics, key, retention, freshness, access, and consumer bootstrap behavior. The book’s example labels the product `0.0.1`, describes it as a preview, and warns that breaking changes may still occur, so it should not be used in production. That is a status signal in the example, not a universal semantic-versioning rule. When the contract or pipeline changes, a change log should mention schema, ETL, and source changes so consumers can assess impact; if a change breaks the contract, communicate it, give consumers time to upgrade, and preserve the history they need to read. Changing a number in a URL or topic does not make an evolution safe by itself.

### Measure the freshness promise

Freshness needs clear start and end points. For this example, we can measure from source commit until the record is available in the topic; if the promise is that “the consumer can see it,” we must also measure when the consumer actually processes it. Source/connector delay, broker delay, and consumer lag are different components, so one metric cannot identify every bottleneck.

Suppose a change commits at 10:00:00 and the consumer reads it at 10:00:38: this instance meets the 60-second target. If a worker loses its source connection and the record reaches the topic after 95 seconds, the product has missed its SLO even though its schema is valid. A dashboard should separate source/connector lag, publish time, consumer lag, invalid-record count, and quarantine rate; an alert needs an owner and a response path. A pipeline is not “real time” merely because it uses streams.

Consumers also need to know how many domains use the product, current errors/SLA state, whether the product is active, how long an outage has lasted, and when service is expected to recover. Consumer count indicates popularity and dependency, not quality. Throughput/bandwidth helps show whether the topic is near maximum capacity. Put a monitoring link in the catalog or AsyncAPI metadata that leads to live measurements, with clear metric and SLO definitions. If a consumer needs 99.999% uptime but the product provides 99.9%, that gap may require a separate product or service level; a tag cannot raise the guarantee by itself. Consumers need to be able to subscribe to alerts and receive issues early enough to respond. Programmatic metric and alert access lets domains coordinate incidents without manually checking each dashboard.

### Chapter 4 joins the steps into a data-product lifecycle

In summary, a domain defines requirements, connects/ingests sources, transforms data, and publishes an AsyncAPI contract. The contract can feed a catalog, generate documentation/clients, and help consumers self-serve; integration and connector provisioning still require platform tooling. Metadata about version, tags, lineage, throughput, and monitoring tells consumers what the product can actually provide. This is the chapter’s design workflow, not a guarantee that exporting one YAML file creates a complete data mesh.

## 9. Consumers need a way to start, resume, and recover

A new consumer often needs to construct local state before it follows new changes. It might receive a snapshot through a separate API or table and then read a change stream. In that case, the contract must explain how to synchronize the snapshot with the log position where reading begins. If the consumer starts the stream before the snapshot without a merge rule, an older snapshot can overwrite newer state.

A consumer that has processed part of the stream needs to checkpoint its position. If it writes to a database and crashes before committing its offset, it may process the same message again. The consumer should make updates idempotent or use a transaction/inbox approach appropriate to the system boundary. See [consumer idempotency and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for retry behavior in more detail.

The product must state retention and replay expectations. If the log keeps seven days but a consumer is offline for ten, that consumer might need a new snapshot. Complete history may live in a lake or another analytics store, but that is a separate interface with its own SLO. A compacted topic that keeps only the latest value per key is not equivalent to a complete log for every audit use case.

Read access is also part of the consumption flow. Consumers need to know how to request access, which identity to use, which topic is granted, and who approves it. A public contract should not contain secrets; real access belongs in authentication and policy systems.

## 10. Partition count and keys affect how the product serves traffic

Partitions let a topic split read and write load so members of a consumer group can process in parallel. Adding partitions does not automatically make every consumer faster: throughput depends on producers, brokers, active consumers, processing work, I/O, and key distribution.

In the example, the key storeId + sku keeps changes for the same item at the same store in one partition, allowing a consumer to update its state in partition order. Using only sku may concentrate a nationally popular SKU on one key; omitting a key can let updates to the same entity be processed concurrently in different places.

Choose partitions by measuring throughput on a production-like setup and checking skew, replication, consumer count, and cost. The book’s sizing formula is a heuristic based on observed throughput, not a universal rule. Adding partitions after data exists can also affect key-to-partition mapping and relative ordering when producers and consumers deploy at different times.

That heuristic takes the larger of target throughput divided by measured producer throughput per partition and target throughput divided by measured consumer throughput per partition: max(t/p, t/c). Here t is the target rate, and p and c should be measured on a workload close to production. The book’s example targets 3 MB/s, assumes a producer can write 1 MB/s per partition, and has three consumers that each process 1 MB/s: max(3/1, 3/3) = 3 partitions. The authors suggest that five or six might leave room for expected growth; that is an explicit capacity choice, not a result required by the formula. Use the calculation as a starting point and benchmark; skew, record size, replication, processors, and hardware can make the division inaccurate.

In the book’s simplified model, a key is hashed or mapped to a partition; key % p is shorthand, since the configured partitioner determines the actual mapping. Many distinct, evenly distributed keys usually help avoid concentration, but high cardinality alone does not guarantee balance. Measure the real key distribution and look for hot keys: a few overloaded partitions can slow the downstream pipeline.

## 11. Streams, warehouses, and analytical models serve different roles

Online transaction processing (OLTP) systems handle small, fast updates; an operational database usually keeps current state for day-to-day work. A warehouse or OLAP system consolidates history for reads, joins, aggregation, and reporting. Separating workloads helps analytical queries avoid competing directly with the resources used to serve customers. A warehouse also supports ad hoc questions and scheduled reports without interrupting operational systems.

In traditional ETL, data is extracted from several sources, placed in a staging area—often a data lake—for batch jobs or massively parallel processing (MPP), and then loaded into a warehouse. ETL may standardize and denormalize data for analytical query speed. A data mesh does not require removing these steps: consumers use a stable data-product interface; the domain owns internal ETL work and need not expose it to consumers.

One way to organize a warehouse is a star schema: a central fact table records transactions or measurements and references dimensions; dimension tables describe entities such as time, products, stores, or customers. Both need an explicit grain: does one fact row represent a stock change, a payment, or an hourly snapshot? Separating dimensions from facts lets a descriptive attribute change without rewriting every transaction. A denormalized model can make queries faster, but ETL must keep duplicated attributes consistent.

Facts and dimensions do not change at the same rate. A shopping cart may change constantly; product data often changes more slowly; customer information may rarely change or be enriched from an external source. Do not assume every dimension is static.

When a dimension changes, a historical report needs to know whether to use the current value or the value that applied when the fact occurred. Suppose a store moves from the North region to the Central region. Assigning all old sales to its current region changes historical reports. This is why a use case may need “as of” semantics and a policy for keeping dimension changes (a slowly changing dimension).

CDC on a dimension can help reconstruct history only if the log is sufficiently complete, order and time are handled correctly, and transformations retain the required versions. A materialized view stores precomputed results for faster reads but must be refreshed or updated; a regular view is commonly computed when queried. The choice depends on freshness, write cost, and read workload.

An event log can be replayed to build a new dimension projection, as in a Kappa-style approach, if enough history remains and the rebuild understands the published versions and definitions. In a streaming mesh, a dimension can also be published as a product; consumers can look up its attributes at the fact’s event time using its change history rather than only a scheduled snapshot. This chapter mentions SCD Type 6 as a way to combine historical perspectives in a warehouse; the type name does not replace the more important decision: for each fact, should the reader see the current dimension value, its value when the fact occurred, or both? If the source only keeps its latest state, it cannot reveal old values that have been overwritten.

A materialized view stores query results ahead of time and is updated continuously, making reads faster; a regular view usually runs its query when requested and does not store its result. A regular view tends toward synchronous response, while a materialized view has asynchronous refresh. A related implementation copies changes from a primary database to a read-serving database through its WAL; the read copy can act as a standby replica and receive updates before failover. It is updated asynchronously and may lag behind the source. This trades lower query load on the source for a different freshness level; the copies are not immediately identical just because they share a schema.

Figures 4-10 through 4-12 distinguish two ways to use the same change source. In active/passive replication, transactions are written to the active database’s WAL and applied to a passive database; that copy can serve reads or take over after an active failure, but asynchronous replication means it can lag behind. With CDC, Debezium reads the WAL but publishes changes to Kafka instead of applying them directly to the passive database. Multiple consumers can build their own projections from that topic—for example, a ksqlDB table/materialized view and a passive database updated by Flink. These are independent projections; each branch needs its own monitoring for lag, checkpoints, and rebuild behavior. “Read from a precomputed copy” does not mean “every copy is always immediately consistent.”

The chapter frames this model through Domain-Driven Design: interactions between entities, bound to time and state, are facts; create, update, and delete events for entities and their relationships are dimensions. A fact stream is therefore often append-only, while a dimension stream often carries CDC changes. The ETL pipeline joins the appropriate dimension into each fact to create analytical data. For example, analyzing a customer’s click may require the profile as it was when the click occurred; joining every click to the latest profile makes history appear as if the customer always had today’s attributes. For model training, preserving dimension state alongside the event can retain the context that was used. “Append-only facts” is the model proposed for this pipeline, not a claim that every system can never publish a correction.

The book also moves point-in-time lookup responsibility into the dimension product: instead of prebuilding SCD Type 6 snapshots at intervals and making each consumer write lookup logic, the product can expose a standardized interface that accepts the time being queried. This centralizes shared logic with the owner, but it works only if the stream retains enough history, ordering, and versions to answer past queries.

A product can provide a stream for fast processing, a snapshot table for consumer bootstrap, and columnar files for historical analytics. Those interfaces need a shared owner and lineage so consumers understand how their freshness and semantics differ. In the book’s example, the analytical domain is responsible for serving large historical datasets through its published interface; consumers do not need to know how its ETL jobs or staging area are arranged.

The streaming ETL model in this chapter publishes facts and dimensions as two kinds of products: a fact stream is often append-only to preserve transactions or events, while a dimension stream often originates from CDC to reflect entity changes. A consumer can combine them to enrich facts. This model helps with some pipelines; it is not a rule that every fact is immutable or every dimension changes slowly.

A report may need both the current dimension attributes and those that were effective when a fact occurred. Model the two views explicitly; replay or a storage change cannot restore history that has been deleted or overwritten.

## 12. Self-check: does a topic with a schema make a data product?

Not by itself. A topic and schema provide an address and data shape, but consumers still need meaning, an authoritative source, a key, freshness, retention, startup and recovery procedures, read access, an owner, lineage, and an error policy.

Suppose a consumer sees availableUnits equal to 12. If the contract does not say whether this is physical or sellable stock, the consumer can make a replenishment decision using a correctly typed but semantically wrong value. Without retention or a snapshot, an offline consumer might not be able to rebuild state. Without an owner, nobody knows whom to contact when freshness misses the target.

A topic is one delivery component. The product exists when someone is accountable, consumers can find and understand the interface, access and support are available, and promises about quality, freshness, and retention are clear enough to check.

## 13. Sources and limits

The product, connector, snapshot/CDC, serialization, warehouse, partition, and AsyncAPI material is re-explained from *Streaming Data Mesh*, Chapter 4, PDF pp.57–101. PDF p.102 is blank. Store examples and all values in this note are illustrative; they are not benchmarks.

- [AsyncAPI 3.0.0 specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0) and [migration guide from v2 to v3](https://www.asyncapi.com/docs/migration/migrating-to-v3): checked channel, message, operation, and action structure.
- [AsyncAPI document structure](https://www.asyncapi.com/docs/concepts/asyncapi-document/structure): checked the roles of info, servers, channels, operations, and reusable components.
- [Apache Kafka 4.4 security overview](https://kafka.apache.org/44/security/security-overview/) and [SASL authentication](https://kafka.apache.org/44/security/authentication-using-sasl/): checked the distinction between SSL/TLS transport encryption and SASL authentication, including the secure scope of PLAIN.
- [AsyncAPI Kafka bindings](https://www.asyncapi.com/docs/reference/bindings/kafka): checked the separate Kafka message-key binding and protocol-specific channel/server details.
- [Kafka ProducerRecord API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html): checked the key/partition selection boundary.
- [AsyncAPI 3.0.0 specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0): checked the message correlation ID location and scope.
- [Apache Kafka 4.4 Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/): checked tasks, tasks.max, and the scope of SMTs.
- [Debezium PostgreSQL Connector, stable docs](https://debezium.io/documentation/reference/stable/connectors/postgresql.html): checked snapshots, logical decoding, WAL, and offsets; these mechanics are not generalized to every database or connector.
- [Confluent ksqlDB architecture](https://docs.confluent.io/platform/current/ksqldb/operate-and-deploy/how-it-works.html): checked ksqlDB's relationship to Kafka Streams; this is Confluent product documentation, not a general limit on all stream processors.
- [Confluent Schema Registry: schema evolution](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html): clarified that compatibility is specific to Confluent’s tool and configuration and depends on format.
- [HHS: Summary of the HIPAA Privacy Rule](https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html): checked PHI scope and covered entities/business associates; this is a summary, not the whole rule.
- [EUR-Lex: Regulation (EU) 2016/679 (GDPR)](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng): checked the Article 4 definition of personal data; actual applicability depends on context.

This note does not treat AsyncAPI, a schema registry, or Kafka Connect as proof of business meaning, access rights, quality, or operational guarantees. Those concerns need their own design, enforcement, and monitoring.

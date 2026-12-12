---
title: "Testing Event-Driven Systems Through Behavior"
category: "Messaging"
tags: ["event-driven", "testing", "integration-testing", "failure-injection", "go"]
description: "Design tests from a processing function through brokers, state stores, and production-like environments; use deliberate data, failures, and crashes to verify business behavior."
updated: 2026-11-12
translationKey: "messaging/event-testing-failure-injection-and-contracts"
draft: false
---

An event-driven service may read from a topic, change database state, and publish output to another topic. A test that calls only a transformation function can show that the transformation is correct. It cannot tell us whether the offset is acknowledged before the database write, whether state recovers after the instance count changes, or whether a new schema can still read old events.

To know what the system preserves, we need to test the right boundary. This note moves from a small function to a topology, then to brokers, state stores, and production-like environments. Each layer answers a different question; none proves that the entire service is correct by itself.

## 1. Each testing layer answers a different question

A unit test asks whether a small rule transforms its input into the expected output. A topology test asks whether the connected operations—filter, map, group, join, or window—produce the right result for a particular event sequence. An integration test asks whether real components cooperate correctly through a broker, registry, database, runtime, or API.

A remote test can also answer questions about throughput, latency, scaling, and recovery under production-like conditions. If we use a unit test to answer a rebalance question, we are asking a test that is too small to do a job it cannot do. If every rule is tested only through a large integration environment, feedback becomes slower and failures harder to locate than necessary.

## 2. Start with the outcome that must be protected

Before writing a test, state what must be true. It might be “each `OrderPaid` event changes the balance once,” “an event with an incompatible schema is rejected in a controlled way,” “state is restored before the service answers after an instance dies,” or “p99 stays below the target when the workload and key distribution resemble production.”

Then choose where that outcome can be observed. Checking that a function was called does not prove the database committed. Checking that an offset advanced does not prove the business effect is durable. A useful oracle reads the state or output promised to users, then compares it with the given input and conditions. Drive the scenario through the highest layer that owns that behavior, usually the service or use-case entry point. Add a lower-level helper test only when its logic is hard to reach from above or it has many edge cases that need separate coverage.

## 3. Separate functional and nonfunctional checks

Functional tests ask whether the service does what it should and avoids what it must not do. Unit, integration, system, and regression tests can all be functional tests; their main difference is how many components take part.

Nonfunctional tests ask how the system behaves under operating conditions: performance, load, stress, recovery, scaling, network loss, or resource limits. A functional test may prove that a calculation is correct for ten events. It does not prove that throughput holds when billions of events have a skewed key distribution.

## 4. Test transformation functions at data boundaries

A topology often contains functions that transform, aggregate, map, and reduce events. They are good candidates for focused tests because their inputs and outputs are usually easy to describe.

Do not provide only a “happy” input. Try null when the schema permits it, the largest valid value, empty strings, missing fields, boundary timestamps, and malformed data. For each case, write down the expected output or error. A test that checks only “does not panic” may miss incorrect calculations or lost data.

## 5. Stateless functions are easy to test independently

A stateless function does not need results from a previous call. For example, `normalizeEmail` might accept an email address and return a normalized value, while `isValidOrder` returns true or false based on one order.

For the same input, we expect the same result; there is no need to start a broker, clock, or database if the function does not depend on them. Simple, fast tests let us cover many edge cases while keeping the rule under test visible.

## 6. Stateful functions need a sequence of operations

An aggregation function needs to know the value already stored. Suppose `account-7` currently has a total of `12` and receives an event with value `5`; its next state should be `17`. The test must prepare the initial state, send the event, and then read the state after processing.

For stateful code, cover a missing key, an existing value, a repeated event, an invalid update, read failures, and write failures. If state changes with time, control the timestamp or clock rather than waiting for real time to pass. State clearly whether the test uses in-memory state, a fake store, or a real database: those choices do not provide the same guarantees.

A gating workflow shows why we should test a sequence of events. For each ISBN, emit `ReadyToPublish` only after the manuscript, cover, and price are present; try different arrival orders and assert that no output appears while a prerequisite is missing. Once all are present, send a duplicate or late update and check the explicit rule. If the workflow needs an editor's approval, verify that output still waits for that decision. An in-memory state test checks the function's logic; durability after restart needs the real store or an adapter with an equivalent guarantee.

## 7. A mock store is useful, but it is not the real database

A mock lets a test run quickly and precisely control reads, writes, and failures. A temporary local store can verify more behavior from the real adapter, but it costs more to set up and is closer to an integration test.

A mock proves that the service reacts correctly to the contract represented by the mock. It does not prove that the SQL is correct, that a real transaction rolls back, that the deployed schema matches, or that the driver handles a timeout like the mock. Test business rules at the highest suitable layer with a fake or mock when that is enough; reserve integration tests for behavior that genuinely depends on a real database or broker.

## 8. A topology test checks the processing graph as a whole

A unit test can prove that `mapFunction` and `reduceFunction` are correct on their own. It cannot easily prove that the framework connected `map`, `groupByKey`, and `reduce` into the intended topology, because the framework executes those operators.

A topology test sends events to the topology’s input and observes output topics or state stores. It can expose a stream connected to the wrong branch, grouping by the wrong key, a filter that drops a record, or an incorrect join. A topology test has a wider scope than a unit test but is usually smaller than starting a full cluster.

At the time the book was published, examples included Spark’s `StreamingSuiteBase`, `spark-fast-tests`, and `MemoryStream` helper for controlled input; Flink and Beam also had topology-testing options; Kafka Streams provided `TopologyTestDriver` to run tests without a full broker. These illustrate the support a framework can provide, not a current tool ranking. Check the testing capabilities and limits of the version in use.

## 9. Control timestamps and ordering to expose time-related bugs

With an event-time window or aggregation, the time an event was created may differ from the time it was processed. Tests should deliberately send events out of order, old timestamps, invalid timestamps, events exactly at a window boundary, and events that arrive after the system has emitted a result.

If a test sends records only in increasing timestamp order, it does not check how the topology handles late events. A framework may let the test set record timestamps or control a clock; Kafka Streams 4.4, for example, lets a test feed records into `TopologyTestDriver`, trigger event-time punctuation from record timestamps, and advance wall-clock time in a controlled way. Specific behavior must be tied to the framework version in use.

Replay should also be reproducible: keep the input, timestamps, ordering, and seed fixed so the same logic version produces the same result. If code reads the real clock, uses uncontrolled randomness, or calls an external API whose data changes, a later replay may produce different output even when the input log has not changed. In that case, control the dependency in the test or state clearly which part is allowed to change.

## 10. Schema compatibility is a contract that can be checked early

A new consumer often needs to read old events that remain in the log. A new producer must also emit schemas that consumers currently deployed can handle. If a registry enforces evolution rules, CI can fetch the new schema and check compatibility before release.

Some systems generate schemas from structs or classes. Successful generation proves only that the tool produced a schema; it does not prove that an older consumer understands the new field’s meaning. Distinguish syntax compatibility from semantic compatibility, and test the schema versions that the system will actually read and write.

## 11. Integration tests measure how components work together

An integration test can run against a local copy of production, a remote environment, or a combination of local and remote components. Its purpose is to test the service with the dependencies relevant to the behavior being checked: a broker, schema registry, store, runtime, or another API.

We do not need to start the entire platform for every test. Choose enough components to answer the question. If we need to test whether a consumer reconnects to a real broker, a mocked consumer is insufficient. If we only need to verify how a service responds when a repository returns a timeout, a fake repository may give a clearer signal.

## 12. Define the goal before building an environment

Answer a few questions first: does the test only need to prove that the service starts, or must it validate a long workflow? Must the service replay from the start of a log after data loss or a bug fix? Is hand-written data enough, or do we need production events? Are there throughput, latency, load, or scaling requirements? Who ensures that every service does not need to build its own testing solution?

The answers determine the necessary data, runtime, and isolation. If we are testing reprocessing, we need to know whether retention permits replay. If we are testing scale, the test’s partition count should reflect the limits the service will face.

## 13. A local integration test needs the relevant dependencies

A local environment may include a broker, schema registry, service-specific store, the application, and a processing runtime if the workload uses FaaS or a cluster framework. Add containers, a logging stack, or a container management system only when they are part of the condition the test must verify.

The main benefit of a controllable local environment is the ability to reproduce specific conditions: intermittent failures, out-of-order events, lost connections, a stopped broker, or several running instances. Controlling each component helps locate the cause instead of guessing from a shared staging environment.

## 14. Treat the broker as a controllable source of failure

A local integration test can create and delete topics, send events in a chosen order, change the partition count, and make a broker or topic temporarily unavailable before restoring it. These scenarios check whether the consumer retries correctly, retains or advances progress correctly, and produces stable results when the input arrives in a different order.

For a join or keyed aggregation, the data must contain related keys so the intended branch actually runs. Increasing the partition count can also change key distribution and topology execution; a test with one partition does not prove behavior with many partitions.

## 15. Test the registry, store, and framework against their contracts

With a schema registry, try publishing compatible and incompatible schemas, as well as a temporary registry failure. With a database, change a table schema or stored procedure when the service depends on them, rebuild internal state when the instance count changes, and test the service while the store is unavailable.

If a framework has its own shuffle, checkpoint, or recovery mechanism, test that behavior with the corresponding environment or test harness. A mocked function call cannot prove that the framework distributed events by key, persisted a checkpoint, or recovered the right state.

## 16. Scaling the instance count must test state and availability

When changing the number of instances, observe rebalancing, partition assignment, restoration from a checkpoint or changelog, data locality, and access to external stores. If an API reads stateful data, send requests while scaling to verify that the endpoint returns correct results rather than temporarily returning incomplete data.

A scale test needs assertions about results and recovery time, not just a count of running processes. If an instance dies, we want to know which events were processed, which state was durable, which partitions were reassigned, and when the service can be considered ready.

## 17. Include the API path when it interacts with the event flow

A service may handle events while also serving request-response calls. Local integration tests can inject events into a stream and send requests before, during, or after processing. This checks when the API sees a new projection and how it responds while that projection is stale.

We can treat a request as another input to the workflow, provided the test still states its contract clearly. If callers need to know that the work completed, do not assert only that the request was accepted; check the status or completion event the API promises.

## 18. Start dependencies inside the test process

Some frameworks let a test launch a broker, registry, and topology inside the same process or executable. A test can load events, stop one instance, read output, and close every dependency. Starting with clean resources on each run reduces interference between tests.

This is convenient when the components can be controlled from the same language and runtime. But it depends on framework and language support; the book’s example relies heavily on the JVM, so we should not assume that a Go application can initialize and directly control every JVM service in the same way.

## 19. Do not sleep and guess when processing has finished

The book’s pseudocode uses `Thread.sleep` and explicitly notes that it is not a good approach. A fixed wait may be too short on a slow machine and make the test flaky, or too long on a fast machine and waste time without improving confidence.

Instead, wait for an observable condition within a bounded deadline: the expected output appears, a state store reaches a known value, or the consumer processes a marker. When the deadline expires, report which condition did not occur. The wait must not hide a deadlock, and test resources still need to be closed.

## 20. Starting dependencies outside the test process supports shared environments

Another option is to install dependencies locally or run them in containers, while the test process connects through addresses and configuration. A container can package a broker, registry, required topics, and a suitable runtime so team members can use the same setup.

A shared environment reduces the chance that every machine has a different version and can be reused across services. In return, the team must maintain images, configuration, control APIs, initial data, and cleanup. In Go, `testing.T.TempDir` can provide a per-test directory, while `testing.T.Cleanup` can close processes or connections that were started; these clean up local resources but do not isolate a shared broker or network. If the container simulates only part of production, state which tests rely on it and what remains unverified.

Figures 15-1 and 15-2 illustrate two ways to package dependencies. With a lightweight framework, the broker, registry, and topics run in a container while the service runs outside it and reads dependency addresses from configuration. With a heavyweight framework, the container also runs the master and workers; a driver submits the processing job, and a worker executes the application task alongside the broker and registry. The second approach packages dependencies for a team, but requires the test environment to support that runtime.

## 21. An emulator or mock is not a complete copy of a hosted service

For a hosted broker or runtime, we may be able to use an emulator, test library, or compatible open-source service. It makes local tests possible but may not support every feature, authentication mechanism, quota, retry, or failure mode of the real service.

A matching product name does not imply matching behavior. Keep a list of required capabilities, compare the emulator with the real service, and run remote contract tests for important differences. Product examples such as Pub/Sub, Kinesis, and Event Hubs in the book reflect its publication era; current emulator support must be checked in the provider’s documentation.

In the book's examples, Pub/Sub has an emulator for part of local testing; LocalStack provides an open-source option for Kinesis and some AWS services; Event Hubs then had no equivalent emulator or open-source implementation. Some Azure clients allow Kafka protocol to run part of a test against Kafka, but do not support every Event Hubs feature. These descriptions reflect the book's publication era and do not assert current product status.

For FaaS applications, a provider's local library may help with testing; the book also names OpenWhisk, OpenFaaS, and Kubeless as open-source platforms that can provide a production-like local environment. With a heavyweight framework, install and configure the framework, master/workers, broker, and dependencies; submit the job and inspect output as in Figure 15-2.

Chapter 5 of *Kafka: The Definitive Guide* illustrates a different boundary: use `MockAdminClient` with Mockito to test that a `TopicCreator` calls `createTopics` only for topic names that start with `test.`. For a name that does not meet the condition, the test verifies that the application sends no create request. This protects the application’s Admin API decision; it does not send a request to the controller or prove that a broker will create the topic as expected. The book example uses the `kafka-clients` test JAR at version 2.5.0; that is the example’s dependency, not a recommendation to choose that version for a current project.

The mock in the example supports only part of the Admin API. When a test needs a method that it does not implement, the book uses Mockito to replace that method’s result. This keeps the test focused on application control flow, but it also ties the test to details of the test double. Apache Kafka records that `MockAdminClient` is not part of the public API and lives in test code, so check the dependency version before relying on it. Even if the test double reports success, it does not verify metadata convergence, ACLs, elections, replication, or controller failures. Use an integration test with a real broker for those contracts.

## 22. When there is no local option, design a remote testing path

Some dependencies may have no suitable emulator. The team may need to provision a remote environment for each developer or maintain a shared testing environment. Both options require coordination with infrastructure teams on access, provisioning, networking, secrets, and cleanup.

Connecting a local machine to remote resources can expose a broader access path than intended. A shared environment can let one team’s test affect another. Before selecting a hosted service, account for the development and integration-testing environment, not only production runtime cost.

When a service has no local option, teams may need a remote environment for each developer plus an integration environment for the application. This requires coordination with infrastructure for provisioning, access controls, and network policy; connecting local staging to remote resources increases the access surface, while allocating and cleaning up resources can become a burden. Testability should be a factor when selecting a service, alongside production features.

## 23. Full remote tests approximate production conditions

A full remote integration test runs the application in an environment whose broker, schema, event volume, and request pattern are close to production. It is suitable for evaluating throughput, request latency, scaling, recovery, and SLOs—areas a local harness may not represent.

“Close to production” must be specific. State the service version, partition configuration, event volume, key distribution, schema, request rate, dependencies, and isolation level. A remote test with a tiny dataset, one partition, and no recovery mechanism still cannot answer a question about real load or recovery.

## 24. A temporary environment isolates each test run

We can create a dedicated broker and compute resources, create streams with the right partition count, load data, run the test, and remove the environment. This reduces interference between the service under test and other tests; it also exercises the provisioning automation itself and can reveal errors in those scripts.

Creating brokers, compute, and configuration for every run also exposes provisioning-script bugs on the next test. Topics need the same partition count as production when we want to test scaling, copartitioning, or repartitioning. After creating streams, choose whether to load production events, use a curated dataset, or generate schema-based events; each fits different questions and constraints.

The tradeoff is investment in tools for environment creation, data loading, permissions, and teardown. If a team creates a temporary cluster but forgets to clean it up, that cluster becomes another shared environment with abandoned resources.

## 25. Production data is realistic but comes with cost and risk

Copying some events from production preserves realistic data distributions and relationships. We can select the volume needed and test services against entities with long histories.

But copying data can add production load, requires quotas, may include sensitive information, and consumes storage when entities have long histories. Decide who can access it, how it is filtered or anonymized, how long it is retained, and when it is deleted. “Real data” does not automatically mean safe test data.

Selected production streams can be replicated to an isolated test cluster, accurately preserving real relationships and distributions while copying only the needed volume. In return, control quotas and read access; long-lived entities may produce a large event history, and sensitive data can still leak even when the test never writes to production.

## 26. A curated dataset makes results reproducible

A prepared dataset can be small, stable, and contain the relationships a test needs. We can deliberately create matching keys for a join, a late event sequence, an old schema, or values at a boundary.

Someone must keep that dataset current. When schemas, topics, or business rules change, old data may no longer represent the system. If a rarely used stream is forgotten, tests may pass while the real service still receives data absent from the fixture.

A small, stable, securely stored dataset can describe the exact values and relationships to test without affecting production. It takes effort to maintain; new schemas or streams, especially rarely used ones, may be missed, and fixtures become stale unless updated with real changes.

## 27. Generate events from schemas and add controlled random cases

We can read a registry schema to generate valid events, then include events from older schema versions. Fuzzing can discover strings, numbers, timestamps, or structures that reveal bugs the hand-written examples did not anticipate. Go’s `testing` package supports a seed corpus for fuzz targets; an input that reveals a bug can be retained as a regression case.

Generated data must preserve the relationships between events. If a service joins `Order` with `Payment`, create matching keys so the join actually runs. Also create skewed key distributions, missing fields, malformed values, and rare cases. Fuzzing does not automatically reproduce production distributions; a schema-valid event does not prove that its business meaning is valid.

Generating events from old and new schemas and fuzzing require no production data; they help create boundary and malformed inputs deliberately. Third-party libraries such as the Avro tools named in the book can generate records. The trade-off is that synthetic data may not reflect real key skew, volume, or how business code interprets a field; a test can pass on generated records and still fail on another production distribution.

## 28. A shared test environment is cheap to start but can decay

A shared broker with test topics helps teams get started quickly, requires only one infrastructure environment, and avoids production access. Over time, however, old topics, leftover outputs, outdated schemas, and unclear ownership make it hard to know which streams are still reliable.

Tests can also interfere with each other: one team’s load test distorts another team’s measurements, or one producer writes incompatible events to another service’s input stream. Naming conventions, write permissions, ownership, TTLs, and cleanup procedures reduce the problem, but they do not remove the need for isolation when results must be trusted.

A shared environment is easy to start, requires one infrastructure stack, and stays separate from production workloads. However, streams and data grow stale; old outputs can be mistaken for valid inputs; concurrent tests interfere; and a producer can write incompatible events to another service’s stream. Without ownership and cleanup, the shared broker becomes a dumping ground for events of unclear purpose.

## 29. Test in production only for a controlled purpose

Production has real data and security controls, so it can be suitable for some smoke tests. The service under test needs its own output stream and state store so it does not overwrite results from the version serving traffic. Its resources must be clearly identified in deployment and monitoring tools.

This approach can still consume capacity, trigger unsafe side effects, or leave behind consumer groups, permissions, topics, and stores. Limit load, suppress unsafe external effects, clean up resources after the test, and do not benchmark load in production when that could degrade the service.

The service under test needs dedicated output streams and state stores so it cannot overwrite the version serving traffic. Tooling must distinguish test resources from production resources and clean them up. This supports smoke tests with real events and permissions, but not load or performance testing because it can consume production capacity.

## 30. Combine test types according to the question

We do not need one environment for every test. We can check pure logic with unit tests, connect operators with a topology harness, exercise a broker and database in local integration tests, then check SLOs and real data with remote tests.

| Question | Suitable environment | What it does not prove by itself |
| --- | --- | --- |
| Does the function return the right result at input boundaries? | Unit test | That a broker, schema registry, or real transaction works correctly |
| Does the complete filter-map-join topology produce the right output? | Topology test | That the production cluster distributes and recovers exactly as configured |
| How do the consumer, broker, and database cooperate during failures? | Local integration test with relevant dependencies | Production-scale load and skewed data |
| Do p99, throughput, scaling, and recovery meet their targets? | Production-like full remote test | Every possible state or failure |
| Does a smoke check work with real permissions? | Isolated, low-load production test | That load or stress testing is safe or invisible to users |

Supporting tools determine which environments we can choose at a reasonable cost. If we only have a shared broker, the test must state its isolation and dataset limits; convenience should not turn a test into evidence for a guarantee it cannot observe.

With little tooling, one shared test broker may be practical, but avoid arbitrary topic names, stale data, and knowledge that exists only informally. Investing in temporary cluster creation and event copying lets each service test in an isolated, production-like environment and remove it afterward; the same tooling can help exercise disaster-recovery procedures. The higher investment buys stronger isolation and repeatability.

Building environments and populating event streams is shared work across developers, infrastructure engineers, and platform users. A common testing platform and automated setup can reduce repeated configuration. The book describes a shared environment as common when tooling investment is low; when several services need more trustworthy results, disposable environments can justify their initial cost because resources and data are isolated and can be removed after each run.

## 31. Trace three crash points around the database and offset

Suppose a consumer receives `OrderPaid(orderId=o-17, eventId=e-91)`. The handler must write the order state to a database, then acknowledge the offset. We want the durable result to apply once even if the process can die and the broker can redeliver the event.

| Crash point | Database | Offset | What happens after restart | Result to verify |
| --- | --- | --- | --- | --- |
| Before the database transaction commits | Transaction rolls back; `e-91` is not in the inbox | Not acknowledged | Broker sends the event again | The order is updated once after the retry |
| After database commit, before offset acknowledgement | Order is updated; inbox contains `e-91` | Not acknowledged | Broker sends the same event again | Inbox/idempotency recognizes `e-91`; no second update occurs |
| Offset acknowledged before database state is durable | No certain update exists | Acknowledged | Broker does not send the event again | The test must expose a missing business result |

These three cases are distinguishable only if the test controls the stop point and reads database state after restart. A fake store can verify call order and error handling; it cannot prove real database durability. To test commit, rollback, and recovery, use an integration test with the relevant database and broker or a verified equivalent adapter.

If one database transaction writes both the business change and inbox marker, a redelivery after a crash can be recognized in that same transaction. That still does not make the broker offset and database commit one atomic transaction. If the system uses a protocol or connector to coordinate both sides, the test must use that exact connector and configuration; do not infer a guarantee from the phrase “exactly once.”

## 32. A click-stream test needs data chosen for a reason

Suppose a service reads two streams: `AdViewed(user, ad, time)` and `AdClicked(user, ad, time)`. It counts clicks by advertisement, joins advertisement metadata, and creates session totals. The test suite can start with an event-normalization function, then feed a small sequence into the topology and verify keys, windows, and output.

In a local integration test, create two partitions, a registry, and a state store; send out-of-order events, change the partition count, stop one instance, and check state restoration. For a remote test, use a dataset with key skew and an event rate close to production to measure throughput, p99, and scaling time. Each layer adds a condition the previous layer did not have; record the version, configuration, and data with the result.

## 33. When the condition changes, change the evidence too

If the question is only “are two events joined by `adId`?”, a topology test with a small input and output is usually enough. If the requirement changes to “p99 stays below 200 ms when one advertisement receives 40% of traffic and instances are rebalancing,” a local test with one evenly distributed key does not provide enough evidence.

Use a remote environment or a benchmark designed around realistic load, partitioning, key distribution, and scaling behavior. Ask: what are we testing, what result must the test observe, and what changed condition means we need a different environment? Answering all three checks the service contract instead of merely checking that a command ran.

## 34. TopologyTestDriver checks a dataflow without a broker

`TopologyTestDriver` runs a topology inside the test process: provide the topology and configuration, pipe key/value/timestamp records into mock input topics, then read output records and state stores. Because the input and time are controlled, a small topology can be checked for key changes, filtering, joins, or state updates without starting a Kafka broker. This is evidence about the logic and connections among processors in the topology.

The driver does not replace an integration test. It does not verify how a real broker distributes partitions, rebalances instances, applies ACLs, creates internal topics, or restores changelog state under the deployment configuration. The book also notes that the driver does not simulate Kafka Streams caching; a test may therefore miss a problem that depends on cache coalescing or delaying records. Do not use driver results to draw conclusions about timing, networking, durability, or cluster load.

When the question concerns broker interaction, run an integration test with a temporary broker or another suitable isolated environment, such as a container in CI. Give each layer a precise question: does the topology produce the right output; do the broker and topology cooperate during startup, rebalance, or restart; is state restored under the real configuration? Use the driver for the first question, then add integration coverage only for behavior the driver cannot observe.

## Self-check

A consumer writes `eventId` to an inbox and updates an order in the same database transaction; after the database commit, it commits the offset. The process dies after the database commit but before the offset commit. What result must remain unchanged when the event is redelivered? If the consumer instead commits the offset before the database, which test should expose the risk, and why?

**Answer:** In the first case, the database already contains the update and inbox marker; the replay must recognize that the event was applied, so the order must not change a second time. To test it, call the processing entry point, inject a crash immediately after the database commit, restart the consumer, replay the same event, and read the final database state. If the offset is committed before the database, a crash in between makes the broker skip an event whose business effect is not durable; the test must assert the order state, not merely that the offset advanced.

## 35. An integration test can run a broker in-process or in a container

TopologyTestDriver answers dataflow questions without starting Kafka. When broker interaction matters, the book contrasts two integration-test approaches. `EmbeddedKafkaCluster` runs brokers inside the JVM that runs the tests; Testcontainers starts Docker containers for Kafka and any other dependencies the test needs. Containers create a clearer resource boundary between the application and broker, but require Docker and add startup time.

Choose according to what must be observed: an in-process test starts lightly and is convenient for a smaller coordination scope; a broker in a container checks protocols and configuration closer to deployment while isolating dependencies. Both still require cleanup of topics, state stores, and containers; a broker test does not automatically become a production-load benchmark. The book’s concrete classes and examples are from the Kafka Streams 2.8 era, so verify which test libraries the framework version in use supports.

## Sources and version notes

Foundation: *Building Event-Driven Microservices*, Chapter 15, PDF pp.273–290 (printed book pp.255–271). The gating example in section 6 is an application of Figure 10-3 in Chapter 10, PDF p.190; the book uses it to explain a stateful workflow, not a database-to-offset crash protocol. Section 21 also checks the `MockAdminClient` example in *Kafka: The Definitive Guide*, second edition, Chapter 5, PDF pp.216–220. Product and emulator examples in the book reflect its publication era; verify them before choosing a current service.

Official documentation used to check the Kafka Streams 4.4 topology test driver, the `MockAdminClient` public-API boundary, and the Go 1.27.3 `testing` API:

- [Testing a Streams Application — Apache Kafka 4.4](https://kafka.apache.org/44/streams/developer-guide/testing/)
- [KAFKA-15258: Consider moving MockAdminClient to the public API — Apache Kafka Jira](https://issues.apache.org/jira/browse/KAFKA-15258)
- [Admin Java API — Apache Kafka 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html)
- [Package testing — Go 1.27.3](https://pkg.go.dev/testing)
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.642–643: `TopologyTestDriver`, mock input/output topics, and its caching limitation; p644 contrasts EmbeddedKafkaCluster in the test JVM with Testcontainers running brokers in Docker containers.

## Read next

- [Consumer polling and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/)
- [The boundaries of exactly-once guarantees](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/)
- [Replay, backfill, and rebuilding projections](/en/notes/messaging/replay-backfill-and-projection-rebuilds/)
- [Choosing how to run event processing](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/)
- [Top-down tests around observable behavior](/en/notes/go/testing-behavior-boundaries-and-top-down/)

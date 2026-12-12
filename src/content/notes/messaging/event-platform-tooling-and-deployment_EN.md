---
title: "Tooling and Deployment for Event-Driven Systems"
category: "Messaging"
tags: ["event-driven", "kafka", "schema-evolution", "deployment", "platform-engineering"]
description: "Design self-service tools for an event platform and choose rollout strategies for producers, consumers, and stateful services while preserving ownership, recovery, and data contracts."
updated: 2026-11-07
translationKey: "messaging/event-platform-tooling-and-deployment"
draft: false
---

A team has added a `currency` field to the `PaymentCaptured` event. The new producer writes it, but some consumers still run an older version. At the same time, operators need to know who owns the topic, who may write to it, which consumers are falling behind, and what state can be restored if the deployment fails.

These are two sides of the same system. Tooling lets many teams create and operate data streams without manually requesting every action. Deployment moves a new application version into a topology that already contains data, state, and other running services. Automating a deploy command without managing ownership, schemas, replay, and rollback only makes a risky change happen faster.

This note connects those questions: build a controlled self-service platform, make the topology visible, then roll out a change from producer to consumer in a safe order. Product commands and examples in the book reflect its publication era. When applying them to current Kafka or managed services, verify behavior for the actual version and provider.

## 1. Tooling turns repeated procedures into a controlled path

In a small platform, engineers can create topics, grant permissions, and run services themselves. With dozens of teams, this produces inconsistent processes: topic names vary, owners are missing, permissions are broad, or nobody knows whether a stream can be deleted.

Supportive tooling packages repeated actions into a usable, auditable path: create a stream according to standards, register a schema, request access, configure quotas, deploy a workload, and remove resources. The goal is not to add a central approval gate for everything. The goal is to let a team work independently within known boundaries while someone accountable reviews exceptions.

A convenient interface is useful only when the procedure behind it preserves invariants. A “create topic” action needs to know the owner, partitions, retention, replication, and write permissions. If it only runs a topic-creation command, it has not solved the operational problem.

The book notes that freely available open-source tooling for managing event-driven microservices was scarce when it was written; many platforms had been built in-house. These are capabilities to provide, not a required product list. An organization should choose tools that fit its operating model, prefer open solutions when they meet the need, and contribute back when possible.

## 2. Ownership must connect services, streams, and teams

A service may read several streams and write several others. Each stream needs an owner who is responsible for its data meaning, schema, retention, consumers, and deprecation. The topic owner need not operate the brokers; it is the team that can explain what the data represents and how it may change.

Tooling can record mappings such as `service → team`, `service → input/output stream`, and a contact. These help with incidents, access reviews, and data discovery. They also reveal orphaned services or streams when an owner leaves or a workload stops running.

An ownership record is not the same as exclusive technical ownership. ACLs may show which principals can read or write, but they do not prove that those grants still match the architecture. Keep both owner-declared metadata and observed activity, then investigate when they disagree.

## 3. Creating a stream is a decision about capacity and data history

A topic is more than a name. The partition count affects parallelism and key distribution; the replication factor affects replica redundancy; retention determines how long consumers can reread history. Changing any of these may affect many consumers at once.

A self-service workflow should ask for purpose, owner, key, expected volume or rate, retention, and recovery needs. The platform can then apply safe defaults, flag requests above a threshold, and record changes. Defaults reduce mistakes, but they do not replace review of unusual requirements such as legal retention, long-term storage, or bursty traffic.

Settings should reflect the value and risk of the data. A stream with sensitive information that must never be lost may need very long retention and high replication. A high-volume stream of individually unimportant updates may instead need many partitions, short retention, and a lower replication factor. These are contrasting design choices, not profiles to apply blindly to every topic.

Increasing partitions may change key-to-partition assignment, depending on the partitioner and partition count. A consumer group may also need more instances to use the added parallelism. “Add partitions” is therefore an operational contract change, not a harmless adjustment after a topic already has data and consumers.

## 4. Metadata helps readers understand data before using it

A catalog should record at least a human-readable name, description, owner, team, namespace, sensitivity classification, purpose, retention period, and lifecycle state. Labels such as `contains-pii` or `financial` help teams find streams requiring special handling; the labels do not encrypt the data or restrict access by themselves. A namespace can also limit discovery to streams inside a bounded context the user is allowed to browse.

Metadata can be attached at topic creation and updated when the contract changes; often only the team with write ownership should change its tags so another team cannot redefine ownership. If a sensitive field is added but its classification is not updated, the catalog creates a false sense of safety. A schema change can therefore trigger a metadata check and ask the owner to review the classification. When a stream is replaced, a `deprecated` label can allow existing consumers to continue while directing new consumers to the replacement. When no registered consumers remain, the owner can be notified to consider deletion or archival.

A good catalog distinguishes information confirmed by the owner from information inferred by the system. For example, ACLs may show that `billing-v2` can read `payment-captured`; that does not tell us whether the service reads it in every environment or merely retains an old permission.

## 5. Quotas protect the platform, but steady load differs from bursts

A faulty producer may send too quickly, or a team may run a large replay and consume broker capacity needed by other workloads. Quotas limit a principal, client, or configured scope so one tenant cannot use a disproportionate share of a shared platform.

A limit that is too low can throttle a valid workflow. We need to know the steady-state minimum, expected burst, burst duration, backlog to catch up, and what happens when a quota is reached. A replay may be allowed to run more slowly; a transaction update stream may need a higher steady rate. Pair quotas with dashboards or alerts so a team can see throttling instead of only seeing latency rise.

A quota does not create capacity and does not replace application backpressure. It limits one client's effect on the platform; the service still needs to handle retries, timeouts, internal queues, and slow output. The book gives an example that limits one producer or consumer group to 20% of broker CPU time. This illustrates a way to protect a cluster; it is not a default quota to copy into every system. Kafka 4.4 documents producer, consumer, and request quotas scoped by principal or client ID, but check syntax and scope for the version in use.

More granular quotas can preserve a minimum resource share for steady consumers while allowing bounded bursts. A producer receiving data from an external API needs separate consideration: if throttling is lower than the incoming rate, the service may drop data or fail instead of merely slowing down. Depending on buffering and load behavior, the platform may give such sources a different quota or exempt them from broker quotas.

## 6. A schema registry connects wire bytes to named structure

A producer serializes an event into bytes before sending it through a broker. A consumer needs to know how to interpret those bytes. With a schema registry, the producer registers or looks up a schema and often includes a schema ID in the encoded representation; the consumer reads the ID, retrieves the matching schema, and deserializes the payload.

Figure 14-1 shows both sides. Before sending, the producer ensures the schema is registered, obtains its ID, attaches the ID to each event, and caches the schema information for reuse. The consumer reads the ID, retrieves the schema from its cache or registry, replaces the ID with the schema, deserializes the record, and gives the decoded data to business logic. When it encounters a new schema, it caches it after the first lookup. The ID keeps each record from carrying the full schema definition; the registry remains the place to retrieve schemas and apply evolution rules.

Consumers therefore do not need to guess structure from field names; the event carries an ID instead of repeating the entire schema, reducing transmitted data. The registry is a shared lookup point and can often support discovery by schema name or description. Producers and consumers commonly cache schemas already in use so they do not query the registry for every record. But the registry does not know what `amount` means: changing the unit from cents to dollars may preserve the data type while breaking the business meaning.

A registry is one part of data governance, not the whole contract. Producers, serializers, consumers, compatibility policy, registration permissions, and rollout procedures must agree. Some implementations keep schema history in a dedicated broker stream; the book describes this as a Confluent Schema Registry design choice at the time of publication, not as a requirement of every registry. Successful registration proves only that the schema passed the policy currently enforced by that registry.

## 7. Compatibility must say whose reader consumes whose data

Suppose old records were written with schema `S1`, while a new consumer uses `S2`. Backward compatibility asks whether the new reader can read old data. Forward compatibility asks whether the old reader can read new data. Full compatibility requires both directions under the selected policy. A transitive mode checks earlier versions rather than only the most recent one.

These names describe read direction; they do not make a rollout safe by themselves. Exact rules also depend on schema format, defaults, optionality, and registry configuration. For example, adding a field may be compatible if old readers ignore unknown fields and new readers know how to handle records that lack the field. Verify this for the actual format and system.

The current Confluent Schema Registry documentation describes `BACKWARD` as its default mode. That is behavior of that product, not a default shared by Apache Kafka. Syntactic compatibility also does not prove semantic compatibility: the same integer can mean cents in one version and dollars in another, causing every consumer to calculate incorrectly.

## 8. Schema-change notifications belong in the workflow

When a schema is added or changed, affected owners need to know before the producer emits data. A system can send a notification, open a review, or run a compatibility check in CI. Recipients should include the owners of consumers reading the stream, not only the schema author.

A machine-compatible change can still surprise a service that depends on an old assumption. A consumer may interpret a missing field as “not paid,” while a new producer uses the same field to mean “unknown.” A registry cannot detect that semantic difference; a contract review and examples of new records must make it clear. In the book's design, notifications can follow the registry's schema stream, connect changes to event streams through ACLs, and find service owners through the team-assignment system.

Notifications do not replace validation. The pipeline should test the new schema with the consumer versions currently deployed and with old data still inside retention. The result should identify tested versions, the policy used, and any service that still needs coordination.

## 9. Resetting offsets is replay with side effects

Moving a consumer group's offset to the start of a log may rebuild a projection after a bug fix. Moving it close to the present may skip a backlog; setting a specific offset may replay a selected range. Each operation changes which records will be read again, so it may create a large load or repeat side effects.

Before resetting, identify the owner, group, topic, partition, and target offset; check whether retention still contains the needed data; determine whether output is idempotent or should go to a separate stream or state; and notify downstream owners. During cross-cluster recovery, one strategy is to reread from a few minutes before the crash so replication delay does not leave a gap, then use idempotency to handle the overlap. Use a preview mode when available and ensure the group is not processing concurrently. Do not reset to the present merely because lag is high: that can turn backlog into lost business data.

Resetting a regular Kafka consumer offset is not the same as resetting an entire stateful application. Kafka Streams has its own reset tool and rules for input offsets, internal topics, local state, and output; stop instances and read the documentation for the exact version before using it. An offset is a read pointer; state stores and external side effects live elsewhere.

## 10. ACLs grant permissions to a principal and resource

Authentication answers “who is connecting?” Authorization decides what that principal may do to a cluster or resource. Permissions may include reading, writing, creating, deleting, altering configuration, or describing resources, depending on the security mechanism. A service usually needs access to input, permission to write output, and access to framework-internal resources; it does not need cluster-wide administration.

An access matrix might start like this:

| Resource | Common permissions | Reason |
| --- | --- | --- |
| Input stream | `READ` | The service receives upstream data |
| Output stream | `CREATE`, `WRITE`; sometimes `READ` | The service owns publication and may read its own output |
| Internal/changelog stream | `CREATE`, `WRITE`, `READ` | The framework stores and restores state |

Actual permissions depend on the broker and framework; this matrix is a starting point for review, not a configuration to apply to every service. Recording grants and revocations as an immutable audit stream helps explain who opened or closed a data path.

Tooling should create permissions from service and topic declarations, tie them to owners, record grants and revocations, and help review stale access. In the book's model, the producer-owning team grants access to its output; consumer teams can request permissions for a specific service, while sensitive data may require a centralized security review. Broad permissions granted “just to make it work” make it harder to investigate when a service reads the wrong data or writes to the wrong stream. Identity should be stable from the start; if every application shares one principal, logs cannot identify which workload performed an action.

ACLs are one security layer. They do not replace transport encryption, secret management, network boundaries, or application-level authorization. Kafka separates authentication and authorization in its security model; verify defaults, authorizer, and principal mapping for the actual deployment. Comparing granted principals with existing topics and services can reveal streams with no consumers or producers whose output is no longer used. These are candidates for owner review and deprecation, not resources to delete automatically when a graph has no edge.

## 11. The single-writer principle reduces conflicts in meaning

A stream should have one authoritative source for its event type. Multiple producers writing the same topic can make ordering and update rules unclear: who may emit `CustomerAddressChanged`, which producer is accountable for correctness, and how should consumers handle two definitions with the same name?

Single writer does not mean one process or one replica. Several instances may run the same producer version while following one contract and representing one authoritative source. A service that owns internal or changelog streams should also be the only service creating, reading, writing, and altering them; other services should not couple themselves to its internal topics. Output streams may be public to all consumers or restricted when they contain sensitive data or belong to a nested bounded context. When another source needs to add information, it is often clearer to publish a separate event or merge data in a consumer rather than writing into the owner's topic.

A platform can use write permissions to support the principle, but technical access does not prove data meaning. Ownership, schemas, and topology must also be reviewed.

## 12. Stateful application state lives in several places

A stream application may keep state in a local store, a changelog topic, input offsets, and emitted output. Changing state structure or internal topology may require recreating the internal or changelog stream in the new format. If we delete only local disk, a framework may rebuild state from the changelog. If we reset offsets but keep old output, replay may create duplicates or a divergent projection. If we accidentally delete a changelog, recovery may no longer be possible.

Before “resetting state,” map each part: input position, local state, changelog or internal topic, output topic, and external side effects. Decide whether the goal is recovery, rebuilding a projection, or removing test data. If the platform supports an external state store, resetting may also require deleting its materialized state; unsupported external services may need manual handling. Choose actions for that goal, back up or isolate output when needed, then verify the result after restart.

The reset tool described in the book makes three actions explicit: delete the application's internal and changelog streams, delete materialized data from an external state store if present, and reset consumer-group offsets to the beginning of each input stream so state can be rebuilt. Not every application needs all three actions, but leaving one behind can mix old state with the new replay. This should be self-service for the service owner or an administrator; another service must not delete streams or state owned by that team.

There is no universal, safe reset command for every framework. Tooling can standardize the operation but must show the data scope being removed and the affected consumers. For Kafka Streams, use its application reset tool and check its stop requirement, dry run, and topic effects before execution.

## 13. Lag shows how far a consumer is behind the log

For one partition, we can compare a group's current offset with the end of the log to estimate how many records remain. A steadily increasing lag often means consumers process more slowly than producers write, but one total does not explain why: there may be too few instances, a hot partition, a slow dependency, quota throttling, rebalances, or repeated errors.

Monitoring should separate lag by partition, growth and drain rates, throughput, processing time, failures, rebalances, and broker health. The metric's position—current or committed offset—also matters; these are not always the same. Kafka 4.4 documents client and consumer-group signals for these cases, but one metric is not a guarantee that a workload will finish by a deadline.

Autoscaling from lag needs a threshold, observation interval, instance bounds, and hysteresis. Scaling up as soon as lag crosses a threshold and down as soon as it dips can cause oscillation and repeated rebalances. Useful consumer parallelism is also bounded by partition count and downstream capacity.

One illustrative policy is to double the processor count only after lag exceeds N events for M continuous minutes, then scale down after lag clears if capacity remains above the minimum. For a bursty stream, lag history can be more useful than a single sample: some streams reach zero lag only briefly between data bursts, so periodic snapshots may make a consumer appear permanently behind. Compare the trend with normal behavior to tell whether the workload is falling further behind or catching up.

## 14. Service onboarding should automate the lifecycle

A new service team may need a repository, configuration template, CI, principal, input permissions, output topic, schema, dashboard, and owner registration. Doing each step manually makes it easy to miss one. A template can create the service scaffold and identify which decisions the team still needs to make.

A service-onboarding path can create a repository, connect CI, configure webhooks or dependencies, assign an owner, request access to input streams, create output streams and their ownership grants, then apply the latest template or code generator. Tooling can perform these steps from a service declaration and register the result in a catalog. Some actions may be fully automated; sensitive data, unusual retention, or broad permissions need review by someone accountable.

Templates and code generation should produce configuration that teams can inspect, change, and validate. The automated path can inject the latest supported template and code generator so a new service starts from current tooling instead of copying an older project that has drifted from the supported baseline. If generated code hides the contract or creates services that teams do not understand, startup becomes faster but debugging becomes harder. The service team remains responsible for operating its workload.

## 15. Management interfaces should expose operational choices

A developer-facing control plane may let a team choose an environment, cluster, CPU, memory, disk, instance count, or autoscaling policy. These values should not be mere form fields: each needs bounds, defaults, an explanation of its effect, and links to relevant quotas or SLAs.

For example, adding instances does not help if the partition count prevents more consumers from doing work; adding CPU does not fix a database bottleneck; replaying a backlog may overload a downstream service. A useful interface exposes these relationships and warns when settings conflict.

The platform team should choose how much self-service to expose based on the organization's DevOps culture. Some organizations want application teams to change resources and scale workloads themselves; others place more operations with a dedicated team. Either way, the interface should make boundaries and responsibilities clear so a request for resources is not mistaken for permission to bypass quotas or controls.

The control plane should record who changed what, when, and the rollout status. If the interface says “saved” while a worker has not started or a permission has not taken effect, users need to see the intermediate state and how to investigate.

## 16. A cluster is a boundary for resources, law, and failure

A small or medium-sized organization can often serve its needs with one cluster. As it grows, technical or legal requirements may call for several: the total data may exceed what one cluster can practically handle, business units may need load isolation, or regulations may require data to stay in a country. Redundancy against a complete cluster outage may also call for copies in multiple regions. Separate clusters reduce some forms of interference but add work for replication, tooling, identity, monitoring, and upgrades.

The decision is not only “one cluster or many.” Ask where data must reside, which workloads must not compete, what outage is acceptable, which team operates the brokers and apps, and which consumers need cross-region access. A separate cluster does not create disaster recovery unless data, configuration, and failover procedures have been tested.

The technical and legal requirements that apply to brokers also apply to compute. Processing can be distributed across data centers to avoid one regional failure stopping the whole system; if data cannot leave a country, keep processing local; for compute-heavy workloads, moving compute to a cheaper provider may be viable when regulation and latency permit. Compute can be placed near brokers to reduce network hops and cost, but locality must be balanced against failure isolation. Putting brokers and apps in one failure domain can lower normal-case latency while allowing one regional problem to affect both.

## 17. Code-based broker provisioning must preserve desired state

Creating clusters or topics through an API makes the process repeatable and reviewable. The team responsible for broker operations often provides the tools for creating and managing clusters. Cloud providers may provision clusters on demand, but the level of support varies by broker technology; evaluate the required expertise and which steps the tool actually automates. The goal is a shared interface that lets teams create and scale clusters easily.

A desired-state declaration might specify brokers, regions, configuration, topics, partition counts, replication, retention, and owners. A controller or pipeline compares the current state with that declaration, then applies changes in a controlled way. The book's example of creating Kafka clusters on demand in AWS reflects its November 2018 context, not a claim about current services.

A creation command that creates a new resource each time it runs is a script, not safe provisioning. Destructive changes such as deleting a topic, reducing access, or removing a cluster need stronger confirmation and a history for audit.

Configuration also needs secret management and drift checks. Do not store credentials in ordinary config files; do not treat a successful API response as proof that the topic has the right ISR, permissions, retention, or connectivity.

## 18. Compute provisioning must match service behavior

A stateless workload can often replace an instance easily. A stateful stream processor needs startup time, state restoration, task assignment, and may be limited by partition count. CPU and memory requests, and the number of instances, therefore cannot be separated from topology and recovery time.

Plan for two dimensions of scale separately: vertical scaling changes CPU, memory, or disk available to each instance; horizontal scaling adds or removes instances. Each microservice should have a deployable unit that its team can release, roll back, and manage as one. A simple program may fit in one container; a more complex service may need several cooperating containers and external data stores. A deployment mechanism must represent which components change together while giving external state and data stores their own lifecycle.

CI/CD can provision compute much like it provisions brokers, but it needs a mechanism for choosing where each service runs. The events a workload needs should be available near the compute, usually in the same region or availability zone; cross-region access is possible but tends to be slow and expensive. The platform can choose an appropriate machine or container pool, set resource limits, and connect them to scaling. Compute-heavy workloads may move to a lower-cost provider if data requirements and latency allow it. Monitor CPU, memory, disk, network, restore time, and throughput. Average CPU alone will not reveal a hot partition or a full disk that makes the service late.

Extra compute provides headroom but costs more. Tight limits save money but make bursts and recovery harder. Set bounds from measured load, acceptable burst behavior, and the time available to catch up on a backlog.

## 19. Cross-cluster replication is its own contract

Replicating a stream to another cluster may support disaster recovery, analytics, or users in another region. Before choosing a tool, decide which topics are replicated, how destination topics are created or deleted, the partitioning and retention, access, latency, and who owns a replication delay.

When choosing a replication tool, check whether new topics are created automatically, how source topic deletion or modification is reflected, whether partitions, offsets, and timestamps are preserved exactly or approximately, whether latency meets requirements, and whether throughput scales. Do not assume destination offsets match source offsets. Replication tools may need offset mapping; ordering and duplicate handling also depend on the tool and configuration. If an application moves clusters during an incident, its consumer group needs to know where to continue and output must not be duplicated unexpectedly.

Replication also costs bandwidth and storage and affects the source cluster. Check the direction of replication, loops, data filtering, and schema and ACL handling at the destination. “There is a copy” does not mean “failover works.”

## 20. Platform tooling must be present on every managed cluster

A tool that creates topics, tracks schemas, or manages ACLs is useful only if it can reach every cluster in its management scope. When creating a new cluster, provisioning should install or register the supporting components, configure identity, and validate permissions before making the cluster available. If tooling can be deployed with a cluster and depend only on that broker, it is easier to exercise on new clusters and tear down when the cluster is removed; frequent use can also expose tooling defects earlier.

Automation also needs versioning and upgrades. If two clusters run different agent versions, a dashboard may interpret metadata differently or a reset operation may behave differently. Roll out administrative tooling with canaries, compatibility checks, and rollback paths like any other workload.

## 21. A topology is a graph of services and data flows

We can represent the system as a graph: nodes are services or streams; edges show reads, writes, calls, or dependencies. It helps us see which services a schema change may affect, which topics are central, and which changes require several teams to coordinate.

ACLs can provide part of this graph automatically: read and write access suggest relationships between principals and topics. Unlike voluntary reporting, a service cannot read or write a stream without permission; when permissions change, the graph can change too. But stale permissions may no longer be used, and a service may depend on a database or API that ACLs cannot see.

Keeping a log of permission changes makes it possible to reconstruct an older topology for lineage checks or data audits. A full graph can trace an event back through ancestor services and streams, reveal data sources, show owners, and connect a service to business requirements in metadata or a README. Overlaying team ownership makes responsibility visible; a prospective data user can discover streams and their producers or consumers, then contact a producer for more detail.

The graph can also measure internal and cross-team connections and help link business requirements to the services and teams implementing them. A business owner can use that view to ask whether the service structure still matches team goals. It informs discussion; business goals, expertise, and context still need human judgment. Combine permissions and telemetry with owner-declared dependencies, and show the confidence of each edge. ACLs cannot see every external database or API, so the graph is a discovery tool, not proof that every dependency has been found.

## 22. Counting cross-team edges can reveal coordination cost

In the book's example, the topology contains 25 microservices across four teams. Team 2 owns services 2 and 7 even though they are outside its main bounded context, and those services depend on several other teams. The book suggests considering service 7 for team 1 or 3, and service 2 for team 4; its figure assigns service 7 to team 1 and service 2 to team 4. A table of incoming and outgoing streams and team connections shows where dependencies cluster. The illustrated arrangement reduces cross-team connections by a net of three, but the measurement reveals an organizational choice to investigate; it does not choose the new owner for us.

This metric is not a goal to minimize at any cost. Splitting services or streams just to reduce edges may increase components and latency. Read it alongside team size, expertise, implementation complexity, business boundaries, owners, and business goals. A team responsible for sourcing and organizing data may naturally have many connections; that is not automatically a design failure.

If a central topic makes six teams depend on one schema, that is a signal to review ownership, versioning, or contract boundaries. It does not automatically mean we need six new topics; first find out whether the teams need the same concept and stability level.

The chapter closes with a scaling principle: as the number of services grows, no single person can keep the whole system in their head. Record ownership, schemas, and metadata to reduce tribal knowledge; ambiguity in a service or stream property is multiplied across every instance. Teams still need autonomy, together with tools for resetting consumer-group offsets and state stores during recovery. Schemas and a registry support a shared understanding of events and help notify affected parties when a contract changes.

## 23. Deployment should preserve the ability to change independently

An independently deployable service can change versions without requiring every producer and consumer to change at the same time. This needs stable contracts, schemas compatible in the upgrade order, clear permissions, telemetry, and a recovery plan.

Before rollout, consider replay, downstream load, side effects, SLAs, and schema. A new consumer may reread years of data; a small performance regression can grow a backlog, emit a large volume of output, or repeat side effects such as promotional emails. A new producer may emit a record that sends an old consumer into an error path even if the schema validator accepts it. Standard processes and tooling should let teams deploy independently while making these impacts visible.

Teams choose their deployment timing within shared boundaries, but breaking changes need coordination with affected owners. If one service regularly forces several other services to deploy at the same time, review the bounded-context boundary or the contracts between them. Autonomy does not mean ignoring dependencies; it means reducing the number of dependencies that must change together through better contracts and processes.

The book reduces the principles to four questions before a release: can the team deploy through a standard process; does tooling support repeated operational actions; could replay delay results, increase downstream load, or repeat side effects; and could the change affect an SLA or force another service to change at the same time? Tooling may need to check or create streams, verify permissions, check schemas, reset offsets, and clean state or internal streams when the plan requires it. Negotiate breaking changes with affected consumers before deployment.

## 24. A pipeline makes building, checking, and release repeatable

A pipeline usually takes source code, runs builds, linting, and unit or integration checks, validates schemas, packages an artifact, and deploys it to an environment. Identify artifacts by version or digest so we know exactly which binary is running where.

A temporary environment can test startup, access, configuration, and migration before production. But a pipeline cannot prove every behavior on production data. It provides evidence only for the cases, dependencies, and configurations that it actually checked.

Environment configuration, secrets, and deployment permissions should be managed separately but traceable to the same release. Promote an artifact after testing it; rebuilding at every environment can produce a different binary from the one that was checked.

Deployment architecture has two parts that must work together: the system that builds and releases code, and the compute resources where services run. The pipeline supplies an artifact; the container management system assigns it to suitable resources. For automated integration checks, give each service its own integration environment when it needs isolation from other services’ workloads.

## 25. CI, continuous delivery, and continuous deployment differ at release

Continuous integration (CI) frequently integrates changes and runs automated checks to find problems early. Continuous delivery automatically prepares a releasable artifact, but a person or separate decision may still choose when to deploy to production. Continuous deployment automatically releases changes that pass the defined gates.

These terms do not say whether the tests are sufficient or the rollout is safe. An automatic pipeline can quickly deploy a breaking schema and quickly break consumers. Know which gates check schemas, permissions, migrations, readiness, lag, and post-rollout health.

For event-driven systems, CI should check both code and data contracts. It can run a new consumer against old-schema data and a new producer against the consumer versions currently running. Building each service separately misses interactions between versions.

Figure 16-1 shows a typical path: commit code, run unit/integration tests, perform pre-deployment validation, deploy, then run post-deployment validation. Before deployment, verify that input/output streams exist or can be created, the principal has the required read/write access, and input/output schemas follow evolution rules. After rollout, check that the service operates, logs show no errors, consumer lag returns to its expected range, and endpoints respond correctly. Continuous delivery stops before the production release decision; continuous deployment performs that step automatically after its gates pass.

## 26. Container orchestration does not remove state requirements

Containers package applications and run them on standardized infrastructure. An orchestrator can replace failed instances, allocate resources, and coordinate rollouts. It does not make a stateful service stateless or know which business transaction completed when a process stopped.

Containers share the host kernel while isolating an application’s environment, libraries, and dependencies. This usually gives faster startup and lower resource overhead than a full virtual machine, but the security boundary still depends on the shared kernel: a kernel vulnerability can affect multiple containers on the host. An application that requires a specialized operating system may need a dedicated host. A virtual machine gives each instance a guest OS and virtual hardware, often providing a clearer isolation boundary at the cost of a larger footprint, slower startup, and more resources. The book names gVisor, Firecracker, and Kata Containers as efforts to narrow that gap; these are examples from the book’s publication era, not a current product ranking.

A container management system (CMS) coordinates deployment, resource allocation, and connections to compute. The book lists Kubernetes, Docker Engine, Mesos Marathon, Amazon ECS, and Nomad as examples in that edition; support for a workload and runtime depends on version and configuration. In the book’s publication-era examples, Kubernetes and Docker Engine support some VM runtimes such as gVisor/Kata, while AWS has Firecracker; verify that integration for the CMS in use. When a service needs several cooperating containers, a Kubernetes Pod illustrates a unit that can be deployed or rolled back together. Grouping components into one unit does not make a database migration or state change automatically safe: plan compatibility, readiness after state restoration, graceful handoff at shutdown, and clear volume/changelog lifecycles.

A stateful workload needs readiness that reflects restored state, shutdown that completes or safely yields work, and clear lifecycles for volumes and changelogs. If an orchestrator marks a container healthy as soon as it opens a port while restoration is still running, it may assign traffic or tasks too early.

A deployable unit may be one executable in one container, or a group of dependent containers that must be deployed and rolled back together. A Kubernetes Pod is one example of grouping several containers into a single operation; a database migration during deployment also needs to be planned as part of that release unit. External data stores still have their own lifecycle, and schema changes must remain compatible with versions that are still running.

Commodity hardware and container pools reduce dependence on specialized machines, but we still need to measure disk latency, network, page cache, CPU throttling, and I/O limits. Low-level resource problems appear as lag or rebalances at the application layer.

Commodity machines make it possible to add or remove compute from a pool and are sufficient for many services. Specialized workloads can use separate pools, such as memory-heavy machines for caching or CPU-heavy machines for intensive processing. Being able to redeploy a failed instance onto another machine is part of deployment design, not only an orchestrator setting.

## 27. A full-stop deployment changes versions in a clear outage window

The full-stop pattern stops the current service, deploys a new version, checks readiness, and only then resumes traffic or processing. The pipeline can validate the artifact, schema, access, and resources first; stop instances; decide whether to keep or remove state; deploy; then check logs, lag, output, and APIs.

Read the sequence as five stages: a commit triggers CI; automated checks run; pre-release validation checks streams, permissions, and schemas; the old version stops for any needed cleanup or reset before the new version deploys; finally, readiness, lag, logs, and endpoints are checked. If rebuilding state is expensive, retaining the old state, consumer group, and internal topics and running the new version as a separate service can speed rollback. The tradeoff is that the two versions’ outputs and state must not overlap unsafely.

The advantage is that two versions do not process simultaneously. The cost is downtime or backlog while the service is stopped. If state is removed for a rebuild, estimate replay time and load on brokers and downstream systems. If state is retained, ensure the new version can read the old state format.

Make rollback specific: where is the previous artifact, can it read the new state, what output has already been emitted, and can old code interpret new data? If rebuilding state is expensive, one option is to retain the old state, group, and internal topics and deploy the new version as a separate service for a faster fallback. That requires managing two instances, groups, and outputs without letting them overwrite each other. “Roll back if deployment fails” is insufficient when schemas or side effects have changed irreversibly.

## 28. A rolling update needs compatibility while versions overlap

A rolling update replaces instances one at a time while other instances continue serving. This reduces downtime but creates a mixed-version period: old and new producers, old and new consumers, or tasks processing state under different versions.

Use it only when versions can coexist with the schema, state store, topology, and internal protocol. A new consumer may start reading records an old consumer does not understand; a version that writes a new state format may prevent an old version from recovering during rollback.

Before rollout, confirm the order: which consumers must upgrade first, which producers may change later, what schema can be emitted, and what condition stops the rollout. Health checks should observe readiness, deserialization errors, lag, rebalances, and business output—not only whether the process is alive.

The baseline requirements are no breaking changes to state stores, internal topology, or internal event schemas. Rolling updates often fit when adding a compatible input field, starting to consume a new input stream, or fixing a bug that needs no replay. Instances stop, update, and restart one at a time while others continue; old and new code therefore run together temporarily. Automate release-compatibility checks before rollout, because a manual review is easy to get wrong.

## 29. A breaking schema change is a data migration

If current consumers cannot read the new schema, or new consumers cannot process old data, the change is no longer a routine rollout. Creating a new stream is often easier than agreeing on the new contract meaning, notifying affected parties, and coordinating the cutover. Determine where events can be rebuilt from, which consumers need history, how long old data remains in retention, and whether old outputs must be preserved.

For entity streams, consumers often materialize durable state and may need to reread the entity from its source. When the entity definition changes, the new stream must be rebuilt with the new schema and business logic. The existing producer can do this, keeping logic in one service but potentially affecting current operations, or a new producer can run alongside it so the old producer continues serving downstream while the new stream is created. For historical non-entity events such as `PaymentCaptured`, consumers can often handle old and new definitions in parallel without rebuilding the entire history, then remove the old logic after its data expires from retention. Do not treat the two event types as interchangeable.

Choose a migration from data semantics, not merely from the ability to create a topic. Test it with representative data and verify counts, order, keys, timestamps, duplicates, and projection results before moving consumers.

## 30. Two streams allow gradual migration but can coexist for a long time

One migration is to create a new stream with the new schema and let the producer write to both old and new streams for a period. This is appropriate only when the producer has enough data to create both formats and a sufficiently correct one-to-one mapping between them; consumers must also tolerate the period when both definitions exist. Consumers can move one at a time, but the source of truth and old-stream retirement date must be explicit.

If events are written to both streams, handle the case where a write succeeds on one and fails on the other. A broker transaction can cover only the resources within its supported scope; if publishing to both systems is not atomic, an outbox, idempotent retry, or another specific mechanism may be needed. Do not assume dual writes always match.

Figure 16-2 shows two ways to organize this period: one producer writes both old and new formats, or the old producer remains while a new producer runs with its own consumer group. The second keeps the old path available to current consumers while the new stream is built, but both consumer groups need separate monitoring and the two write paths must not create duplicate business outcomes.

The plan needs a deadline and evidence of completion: which consumers have moved, who still uses the old stream, whether the new stream can be replayed, and how rollback works. Without an owner responsible for the end date, the old stream often remains indefinitely with unclear cost and risk.

Check two assumptions before choosing this strategy: the producer can create both formats with a sufficiently accurate mapping, and consumers can process both definitions in parallel without producing inconsistent downstream results. Mark the old stream as deprecated with metadata, record its owner and expected retirement date, and verify that new consumers subscribe to the intended stream. Otherwise migration can continue indefinitely or a new consumer can accidentally use the old path.

## 31. A synchronized migration shortens the lifetime of two contracts

Another choice is to coordinate a cutover window: stop the producer at a safe checkpoint—or ensure input is durably buffered—let consumers reach a defined boundary, deploy consumers that read the new stream, switch the producer, verify data, then resume. Exact steps depend on pause, snapshot, transaction, and source capabilities.

This reduces the period with two streams but requires several owners to coordinate and may create downtime or backlog. Before starting, rehearse with comparable data, measure the cutover time, define a checkpoint, and name who can abort. If a consumer is not ready, continuing to write the new schema may make rollback harder.

Rollback is not just reversing a configuration. If a producer has already emitted records that the old consumer cannot read, or state has been written in the new format, we need to know whether an adapter, replay, or another source can restore service.

A synchronized migration fits when the domain meaning has changed so much that the old format is no longer usable and keeping both streams would create business inconsistency. It is rare because several owners must move in the same window, and a failed consumer may not be able to fall back to the old source gracefully. Before production, use tooling to create a test environment, load comparable source data, register the producer and consumers together, and exercise the full migration.

## 32. Blue-green fits when two isolated environments can run in parallel

Blue-green creates a new environment alongside the old one. The new environment usually has an isolated state store, its own consumer group, and its own address; it reads input until monitoring shows it has caught up. A router can send part of the request traffic to the new environment, increase the share as checks pass, then keep the old environment on standby for a cooldown period so traffic can move back quickly if needed. Figure 16-3 illustrates 10% of traffic on the new version and 90% on the old one; that ratio is an example, while the switching pace depends on risk and monitoring signals.

This can fit a service that reads an event stream to build isolated state and serve requests, or a service that emits events only as a direct result of a synchronous request. The two environments need isolated state and outputs, and traffic must be switched deliberately. For a stream processor that reads input and emits output events, running both blue and green may produce two outputs for the same input or run a side effect twice. A separate consumer group alone does not prevent duplicates downstream.

Specify whether the new environment may publish real output, whether output is isolated, how state catches up, and when write ownership changes. Blue-green is a rollout strategy, not a guarantee of correctness.

Traffic switching needs monitoring and alerting for resource usage, consumer-group lag, autoscaling triggers, and system alerts. Blue-green fits a service that builds state for requests or emits events only as a direct result of a synchronous request. If the service reads an input stream and emits output in response, both colors may overwrite state/output or produce duplicate events; a full-stop or rolling update is a better fit.

## 33. Trace a schema change from registry to running consumer

Suppose `payment-captured-v1` is written by `payments-v1`. Three consumers—`ledger-v1`, `fraud-v1`, and `analytics-v1`—read it. We want to add `currency` and gradually move to `payment-captured-v2`.

| Step | Action | Evidence needed | What we still cannot conclude |
| --- | --- | --- | --- |
| 1 | Record owners, sensitive data, retention, inputs/outputs, and principals | Catalog and topology identify affected teams | Old ACLs do not prove a consumer is still active |
| 2 | Define `currency`, the unit for `amount`, the schema, and compatibility policy | Registry check and review of old/new examples | A compatibility pass does not prove correct semantics |
| 3 | Deploy a consumer that can read old and new data | Tests with both schemas and expected outputs | Each service building successfully does not prove the topology |
| 4 | Create required topics and access; run the new consumer in a test environment | Minimal ACLs, lag, deserialization, business output | A “healthy” consumer may still produce a wrong result |
| 5 | Switch the producer using the selected strategy | Write rate, duplicates, errors, and event ordering | Parallel writes are not automatically atomic |
| 6 | Monitor consumers, replay, and downstream systems | Lag falls, errors remain stable, ledger totals match | One metric does not prove that no event was lost |
| 7 | Retire v1 after confirming no readers remain and rollback has expired | Owner approves deprecation and retention is correct | Deleting early can remove replay capability |

In this example, if the field is optional and every old reader ignores unknown fields, a compatibility rollout may work in a verified order. If the meaning of `amount` changes or the structure becomes unreadable to old consumers, treat it as a migration. The decision depends on the actual schema, serializer, semantics, and deployed readers—not just a version suffix.

## 34. When a condition changes, change the deployment strategy

Suppose `currency` is only an added field, has a clear default, and old consumers ignore unknown fields. After checking the schema formats and consumer versions, a rolling update may fit: deploy consumers that understand both forms first, then let the producer emit the new field.

Now change the condition: `amount` used to mean cents and now means dollars. The schema may still use an integer, but its meaning changed. A rolling update would let old and new versions calculate different totals from the same data. Use a versioned event or separate stream, migrate consumers in a controlled order, and compare business results before retiring the old path.

Self-check: is checking each service in CI enough to conclude that the rollout is safe? No. We need to know which producer and consumer versions overlap, the compatibility direction, old data in retention, owners, access, state, output side effects, lag, and rollback. CI provides evidence only for the combinations and behavior it actually checks.

In short, the chapter’s patterns are starting points for choosing a release approach, not an exhaustive list. Service-owning teams need deployment autonomy; the platform needs to support a standard process, build/test, compute provisioning, observation, and recovery. Choose full-stop, rolling, migration, or blue-green according to the SLA, state, schemas, and tolerance for running two versions at once.

## Self-check

A new consumer can read both `PaymentCaptured-v1` and `PaymentCaptured-v2`. The new producer will add `currency`, while the old producer may keep running for several hours. If the change only adds an optional field, what must we check before rollout? If `amount` also changes units, what makes a rolling update unsafe?

**Answer:** First check how old readers handle unknown fields, how the new reader handles old data, whether the schema policy applies to the actual format and subject, which producer and consumer versions will overlap, and whether business outputs still match. An optional field is safe only when its meaning and missing-value behavior are clear. Changing units gives the same value a different meaning; old and new versions may calculate different results during overlap. That requires a version or separate stream, a migration with result reconciliation, and a rollback plan based on data already emitted.

## Sources and version notes

Deployment and cost foundations: *Building Event-Driven Microservices*, Chapter 2, PDF pp.52–54; Chapter 14, “Supportive Tooling,” PDF pp.257–272 (printed pp.239–254); and Chapter 16, “Deploying Event-Driven Microservices,” PDF pp.291–302 (printed pp.273–284). Container, registry, hosted test environment, and deployment examples in the book reflect its publication era; do not treat specific product names or behavior as current recommendations.

Official documentation used to check current scope:

- [Basic Kafka Operations — Apache Kafka 4.4](https://kafka.apache.org/44/operations/basic-kafka-operations/) — topic management, quotas, consumer groups, and offsets in the sections reviewed.
- [Monitoring — Apache Kafka 4.4](https://kafka.apache.org/44/operations/monitoring/) — broker/client metrics and consumer-lag signals; interpret each metric according to its semantics.
- [Security Model — Apache Kafka 4.4](https://kafka.apache.org/44/security/security-model/) — authentication, principals, and authorization/ACLs.
- [Application Reset Tool — Apache Kafka 4.4](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/) — Kafka Streams-specific reset; check stop requirements and effects before use.
- [Schema Evolution — Confluent Schema Registry](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html) — compatibility modes are identified as Confluent Schema Registry behavior, not a general property of every registry.

## Read next

- [Testing Event-Driven Systems Through Behavior](/en/notes/messaging/event-testing-failure-injection-and-contracts/)
- [Choosing an Event-Processing Framework and Deployment Model](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/)
- [Event-Driven Topologies and Data Ownership](/en/notes/messaging/event-driven-topologies-and-data-ownership/)
- [Schemas and the Meaning of Event Contracts](/en/notes/messaging/event-contracts-schemas-and-meaning/)
- [Kafka Cross-Cluster Mirroring and Failover](/en/notes/messaging/kafka-cross-cluster-mirroring-and-failover/)

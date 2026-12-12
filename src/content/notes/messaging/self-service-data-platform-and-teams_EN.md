---
title: "Self-Service Platforms and Data-Owning Teams"
category: "Messaging"
tags: ["data-mesh", "self-service", "platform-engineering", "team-ownership", "governance", "data-products"]
description: "Follow a data product from a domain request through provisioning, policy, data protection, lineage, and the teams that operate it."
updated: 2026-11-22
translationKey: "messaging/self-service-data-platform-and-teams"
draft: false
---

Fulfillment wants to publish a stream that tells Customer Support when an order is late. The team knows which order states matter and when someone should be notified, but it may not know how many brokers to create, which ACLs to set, how to connect a connector, or where to record lineage. Giving the team Kafka administrator access would make it faster to create a topic, but it would not answer which schema to use, who may read the data, how long to retain it, who pays for it, or who responds when the pipeline stops.

*Streaming Data Mesh* calls the tools that help a domain do this work **self-service infrastructure**: a user states an intent through a simple interface, and the platform handles complex infrastructure and guardrails behind it. The book illustrates the interface with a CLI, but the broader problem is to build a workflow that provisions resources, enforces policy, and hands off a product while keeping the domain accountable for its meaning and data promises.

We will follow the request from Fulfillment choosing a platform size to Customer Support receiving access to the late-order.v1 product. Along the way, we will see why creating a topic is not yet creating a data product, what each team must do, and what happens when capacity or identity is not sufficient to let a request proceed.

## 1. Self-service hides complexity; it does not remove responsibility

A domain needs to create, connect, transform, publish, and support data products. Each operation touches multiple systems: a streaming platform, connector runtime, schema registry, catalog, identity provider, policy engine, lineage service, and monitoring. If users configure each system through a different interface, they must understand a great deal of infrastructure before they can solve the business problem.

Self-service places a stable interface between the domain and those services. The domain asks for “a product that can serve two consuming domains, meet an agreed freshness target, and be readable only by the relevant group”; the platform translates that request into a cluster profile, topic, connector, contract, ACL, lineage, and dashboard. The details are hidden behind a clear contract, not made to disappear.

The domain knows what the product means, whether the data is correct, who needs it, and which purposes are acceptable. The platform team understands cluster types, connectors, policies, and operating limits. The tooling joins those two sides; it cannot decide what “late” means or determine by itself whether a consumer should see a sensitive field.

## 2. Ask about outcomes and expected load, not the number of brokers

A domain usually cannot choose a reasonable broker count, partition count, or retention configuration without understanding workload and operational trade-offs. Putting every infrastructure knob into a form makes self-service depend on the very expertise the interface is supposed to reduce.

Chapter 6 suggests asking questions closer to the need: small or large scale, how many data products the domain expects to publish, how many domains may consume them, and what kind of capacity is required. The platform combines those answers with measured limits such as throughput, consumer traffic, retention, connection counts, and budget. A label such as “small” is useful only when the organization defines it through concrete configuration, limits, and service expectations.

A profile should not disguise a guessed number. If expected workload falls outside tested profiles, the workflow should request more information or route the request to a capacity owner. Provisioning too little causes lag and breaks promises; provisioning too much increases cost and operational burden. Good self-service offers choices that domains can understand while keeping the limits the platform can support.

## 3. A CLI is only one shape for the interface

The book uses an illustrative program called sdm.py and its help command to show which operations, parameters, and results a user sees. A CLI works well for the example because the command tree is easy to describe on a printed page. The same contract could be delivered through a REST API or web UI; a CLI is not a defining property of a data mesh.

The interface needs to accept intent and return an understandable state. A request may need a domain, product or resource, purpose, profile, owner, deadline, and the attributes that policy needs to evaluate. Its result should say whether the request was authenticated, is waiting for capacity, needs owner approval, has been provisioned, or failed at a particular step. If it only says “command succeeded” while an ACL or monitor is still missing, the user cannot tell what state the product is in.

The book’s CLI separates operations into commands such as cluster, connect, streaming, access, users, login, and logout; domain commands list and describe domains and request access to another domain’s product. Users can ask for help at each level to discover subcommands, arguments, and options. This makes the workflow discoverable; it is not a list of commands every implementation must copy verbatim.

The example’s help output has a structure: command syntax, description, options, commands, and a description of each subcommand. The `version` command only prints the CLI version; it does not confirm compatibility with the server API or service. A purpose-built CLI should tell users which inputs are required, which step will change a resource, and which permission is needed before it runs.

The commands and help output in the chapter are design examples, not a production CLI that can be installed and run verbatim. A real system also needs versioning, input validation, role-based permissions, retry behavior, idempotency, audit, and errors that help users correct the parts they control.

## 4. Establish the domain and identity before changing resources

The book’s example begins with a login operation. The command creates security credentials and domain configuration, then stores them in a hidden folder on the operating system for later commands to reuse. This avoids re-entering identity in every command, but storing long-lived credentials in a hidden folder on a personal machine is only a simplified example.

In a real system, identity should be tied to an issuer, a person or workload, a domain, an environment, and an expiry. Short-lived tokens from SSO or workload identity are usually easier to revoke and audit than long-lived secrets copied into a configuration file. If a connector or service needs a secret, the workflow should retrieve it from a secret manager, restrict who can read it, and support rotation or revocation. Do not put private keys, passwords, or tokens into SQL, AsyncAPI, Git, or logs.

Identity establishes **who sent the request**; it does not decide **what the request is allowed to do**. After authenticating a principal, policy evaluates the principal, action, resource, purpose, environment, and scope. Being logged in does not mean being allowed to publish every topic.

## 5. Separate resource operations from governance services

Chapter 6 groups self-service into two branches. Resource operations manage what a domain needs to build and run a product. Governance services help domains collaborate and enforce shared rules.

| Branch | Examples in the book’s model | Question the operation must answer |
| --- | --- | --- |
| Resources | Cluster, topic, Connect cluster, connector, stream processor, SQL, and UDF | Which resource should be created or changed, for which domain and environment? |
| Governance | Login, users, access grants, schemas/standards, security, and lineage | Who may do what, which standards apply, and where is the change recorded? |

The branches meet in a workflow, but they are not the same decision. Creating a topic changes a resource. Letting another domain read it is an access decision. Registering a schema publishes a contract; validating records against it is another step. A single “publish” button can simplify the interface, but the underlying state still needs to show which steps completed.

In Chapter 6’s command grouping, cluster, connect, and streaming manage resources; access, users, login, and logout support governance. The domain command sits at the collaboration boundary: it describes a domain and starts cross-domain requests. Keeping the commands distinct makes it easier to see which actions create or run resources, establish identity or permissions, and connect domains.

## 6. Provision clusters with guardrails and appropriate approval

A cluster represents the streaming platform a domain uses. The book’s model allows users to list and describe clusters but deliberately omits direct create/delete operations because clusters are expensive and a bad choice can affect many products. The domain presents its reason, workload, and architecture; the central team checks security, governance, and capacity before provisioning.

This is an example of a **human gate**, not a requirement that every change go through a ticket. A standard cluster, namespace, or approved profile can be provisioned automatically within known quotas. Requests that exceed a quota, choose a different topology, or have a large blast radius may need approval. If every small topic waits for the central team, self-service has only renamed the queue. If domains can create any cluster with root permissions, guardrails no longer work.

Infrastructure as code helps create the same profile consistently and makes planned changes reviewable. With Terraform, for example, a plan shows the intended changes and apply performs them; that is Terraform’s workflow, not a promise that every self-service action is automatically safe. The service still needs to define workspace, permissions, state, approval boundaries, and drift handling. Terraform, Ansible, Chef, Puppet, and cloud CLIs are tools the book lists, not required architectural choices.

“Serverless” here describes the user experience: the domain does not operate brokers and nodes itself. Servers, capacity, upgrades, incidents, and bills still exist; the platform or SaaS provider handles some work according to a service boundary. Hiding infrastructure from users does not mean the organization can ignore it.

The book’s example automatically provisions a base streaming platform, stream processor, and Connect cluster when a domain is created; UDFs and connectors are added when needed. This reduces repetitive setup, but is safe only when the default profile has clear quotas, identity, and operational ownership. It does not mean every connector or UDF in a repository is deployed automatically.

## 7. A topic has a lifecycle; publishing is a separate step

In the illustrative CLI, a topic is a resource inside a cluster. A domain can list, create, delete, produce to, consume from, and describe a topic. Wrapping broker commands in a separate interface makes it easier to provide safe defaults and reduce repetitive configuration.

But creating a topic only creates a place to hold records. It does not say what the records mean, which producer owns them, which consumers may use them, which fields are sensitive, how long the data is retained, or who responds if the pipeline stops. The book’s publish command is the start of a larger workflow that collects metadata, schema, lineage, AsyncAPI, permissions, monitoring, and catalog registration.

Topic names also need namespace management. When data is replicated to a consuming domain, prefixing the producer domain can avoid name collisions in the consumer’s cluster. A prefix solves naming conflicts; it does not replace an owner, contract, access policy, or lineage.

In the example CLI, topic commands include list, create, delete, publish, consume, produce, and describe. Having publish under the topic command does not merge the concepts: create makes a resource; publish starts the process for metadata, contract, access, and monitoring.

The book’s topic-creation example passes both a topic name and the destination cluster ID. A broker CLI wrapper can supply reviewed defaults so domains do not have to choose every infrastructure parameter themselves; those defaults still need to be checked against the organization’s workload and policies.

## 8. Cross-domain requests must check capacity at both ends

When one domain asks to use another domain’s data product, the request should not immediately become an ACL. Chapter 6 describes a workflow with dependent steps:

1. Identify the producer, product, consumer, and authenticated identity.
2. Check whether the producer has enough capacity to serve another consumer.
3. Check whether the consumer has enough capacity to receive the data.
4. If either side is short, notify the relevant domain and keep the request pending.
5. Send the request to the producer’s product owner for approval or denial.
6. After approval, provision read-only access and any required replication process.

The book’s model creates replication from the producer platform to the consumer platform and prefixes the product with the producer’s identity to avoid collisions. Replication can reduce cross-domain queries and create a clearer operating boundary. In return, it creates another copy, network and storage cost, latency, retention considerations, and deletion responsibilities. The producer and consumer should understand these effects before choosing a delivery method.

A capacity check cannot rely on a static number alone. It needs expected workload, consumer count, throughput, partitions, retention, headroom, and a response when a limit is reached. If a request pushes the system close to an agreed limit, the workflow should notify the teams or request a different profile; it should not grant an ACL and let the consumer discover the problem through an outage.

In the illustrative CLI, a consumer runs `domain request` with two required arguments: the producer domain ID and the data product ID. The request first checks whether the producer can serve another domain and whether the consumer can receive the product. If both conditions hold, the producer’s owner decides whether to grant access; the grant starts read-only access and replication. The workflow should retain clear waiting-for-capacity, waiting-for-owner, provisioning, complete, or failed states so a retry does not create duplicate grants.

## 9. Connectors and SQL need the same lifecycle as the product

A **connector** moves data into or out of the streaming platform. The book describes a centrally managed repository of connector artifacts; domains select an available connector, provide configuration, then start, stop, restart, or update it through a workflow. This avoids asking every domain to find and install arbitrary binaries. The repository still needs to review provenance, version, dependencies, permissions, and update policy.

Connector configuration may contain endpoints, credentials, and data-selection rules, so it must be validated before execution. Secrets should be referenced from a secret manager rather than written directly into YAML or command history. An update can also change output, so schema, lineage, and compatibility should be reviewed with the connector state.

In the book’s CLI, connector commands include add, deployed, describe, drop, list, restart, start, stop, and update; UDF commands include add, describe, drop, list, and update. Artifacts are fetched from a central repository and configured in a Connect cluster or UDF library. This is an execution lifecycle, so track versions and deployment state instead of merely recording which file was selected.

A stream processor reads one or more inputs and produces an output. The book lists add, explain, list, ps, start, stop, restart, update, and drop operations for SQL. On SQL add, a parser can identify sources and destinations; if a complex query prevents that, the user can declare sources and destination. A join may read multiple sources, so metadata should not assume one input per job.

The book’s `sql add` example takes a SQL file and a description; the `--sources` and `--destination` options let the user declare lineage explicitly when the parser cannot identify it. `sources` is plural because one statement may join several streams and write to one destination. These flags belong to the illustrative CLI, not to every stream processor.

To record lineage, the workflow needs to know the job/run, inputs, outputs, schemas, and transformation. Each SQL change needs to synchronize lineage around deployment with observable state. If the parser cannot identify sources or destinations, the author should declare them instead of letting the catalog guess.

Updating SQL means more than changing the job. The target schema, policy, lineage, and monitoring need to reflect the same deployment version. If a new job runs while the graph still points to the old query, consumers and auditors are looking at an outdated system model.

## 10. Publishing is a multi-step workflow

In the book’s example, publish receives a cluster, topic, name, and description. The self-service collects the rest from connected systems: schema, full lineage including upstream products, an AsyncAPI document, catalog registration, access controls, and monitoring agents.

The publish command’s help lists four required inputs: cluster ID, topic, product name, and description. The workflow then gathers the schema and an example if available, the full lineage graph including upstream products, creates and registers AsyncAPI YAML, applies access controls, and installs monitoring agents. A business may add more steps; even this minimum shows why publishing one product coordinates several services.

A clear workflow might move through states such as draft, validated, provisioning, published, failed, and retiring. Each state records what ran, its output, configuration version, and owner. If catalog registration succeeds but ACL setup fails, the product should not appear ready for consumers. Retries should be idempotent; if a step cannot be rolled back, the workflow should make the partial state and recovery path visible.

Publication is also where policy is enforced: check the owner, field classifications, schema, naming standards, purpose, default access, and SLO measurement boundary. These metadata must match enforcement at the broker or service; appearing on a product page is not enough. This is how the “easy button” brings business rules into the everyday deployment path.

## 11. Governance services often need security, standards, and lineage

The book divides governance services into three groups:

| Group | Responsibility | Example visible to a domain |
| --- | --- | --- |
| Security | Authenticate domains, authorize actions, and protect product contents | Register identity, request a grant, encrypt fields, inspect existing access |
| Standards | Validate data patterns and contract changes | Schema registry, validation rule, compatibility check |
| Lineage | Record how data is created, transformed, joined, and published | Send job/run/input/output metadata to build a graph |

Domains call these interfaces while developing and publishing. The central/platform team operates the underlying services, shared policies, and integrations. “The domain does not configure KMS itself” does not mean security happens automatically: inputs, purposes, principals, grants, keys, and enforcement still have to be defined, checked, and observed.

## 12. Encryption, tokenization, and sensitive-data detection solve different problems

**Encryption** turns data into ciphertext that only a party with the right key can decrypt. The book’s example has the consumer create a public/private key pair, send a verified public key to the producer, and keep the private key for decryption. Never send the private key to the producer. The public key’s distribution channel must also authenticate its owner; if an attacker substitutes a key, the producer may encrypt the data for the attacker.

Encrypting a record does not replace ACLs or TLS. The producer still needs to control who can read ciphertext; TLS protects a transport channel; message-level encryption protects fields across some intermediate systems. After a consumer decrypts, the data is plaintext again. Many workloads use envelope encryption: a data key encrypts the data, while a key-management service protects the data key. Implementation depends on the provider; no generic service automatically distributes private keys among every domain.

Chapter 6 also treats KMS as a place to manage and audit key exchanges between domains and to schedule rotation, reducing the period in which a compromised key can be abused. The book’s public/private key pair is an explanatory model; production must follow the capabilities and process of the KMS actually used. Automatic rotation is not available in the same way for every key type; know how old data will be re-encrypted or read after a key changes.

In the illustrative flow, the consumer creates a key pair, keeps the private key, and sends an authenticated public key to the producer. An access-grant operation can connect the business decision to that public-key exchange; the KMS records the exchange for audit and supports rotation. A grant should identify the product and consuming domain, be approved and logged, and be revocable. The private key never goes to the producer.

The book uses UDFs to show where protection runs in a stream processor:

| Flow | Illustrative transformation | Result |
| --- | --- | --- |
| Producer encrypts a field | `encrypt(SSN, consumer_public_key)` | The product contains ciphertext; the consumer needs its locally held private key to decrypt it. |
| Consumer decrypts | `decrypt(SSN, consumer_private_key)` | The value becomes plaintext in the consumer domain; run this only when purpose and access allow it. |
| Producer tokenizes | `tokenize(SSN)` | The product contains a token that can be looked up; no key pair is needed to recover the original value. |
| Consumer detokenizes | `detokenize(token)` | A service holding the mapping is called; access to the vault needs sensitive-data controls. |

These are UDFs in the book’s model; do not assume that their names exist in any SQL engine by default. For example, ksqlDB has built-in functions and extends them with custom Java UDFs; packaging, loading, type handling, and protection are engine-specific. UDFs must be provisioned, versioned, and given the correct key or service; tokenization adds a dependency on the token vault.

**Tokenization** replaces an original value with a token and resolves that token through a service holding the mapping. A consumer does not decrypt a token; it needs permission to call a detokenization service. In return, the token vault becomes a dependency whose access, availability, audit, and retention must be managed. Tokenization does not remove linkability if tokens are stable or can be joined with other data.

The book also suggests using ML services to detect fields that may contain sensitive content, such as free-form comments. This is a discovery aid, not proof that data is clean: a classifier can miss content or label it incorrectly. Domains still need classification, validation, owner review, and an explicit decision about which fields can be published.

## 13. Authentication creates a principal; authorization decides what it may do

The book mentions mTLS, Kerberos, secrets/keys mapped to identities, and OAuth. They are not interchangeable names for one operation; they differ in how credentials are issued, checked, and rotated. mTLS proves both sides hold appropriate certificates/private keys during a TLS session; OAuth uses tokens for access; a static secret can be simpler but needs rotation and protection from disclosure.

In Kafka, authentication establishes a KafkaPrincipal; authorization checks which operations that principal may perform on a topic, group, or other resource. ACLs can restrict principals, operations, and resource patterns. Successful login does not imply permission to read every topic; configuring identity without an authorizer also does not create the access limits an operator might expect.

Evaluate each method against the workload, revocation, rotation, audit, and required scope. Consumer permissions should be narrow by product, topic, group, operation, and environment. A credential used to read data should not also publish or administer a cluster unless the job requires it.

Think of a streaming platform as the input and output ports of a product: producers write through an output port, consumers read through an input port, and each port needs protection. The business chooses a suitable mechanism such as mTLS, Kerberos, secret/key mapping, or OAuth. Self-service can hide configuration from domains, but it must still apply authentication and authorization at the port in use. Its access interface should also let an owner inspect which products have grants and which domains consume them, so revocation is based on actual state.

## 14. An audit log belongs in the access decision

When an owner grants access, the workflow should record who requested it, which principal and issuer authenticated, which product/version was requested, the action and scope, who approved it, why, when, its expiry, and which ACL or policy version changed. A correlation ID connects the request, resource change, and audit event so an operator can follow a grant from start to finish.

Auditing has two parts: recording events and enabling responsible people to query them. A product owner needs to know who reads the data to identify old consumers, revoke access when a product ends, and answer audit questions. Logs should not contain secrets or full sensitive payloads; retention and access to audit records also need policy.

A request may be approved while ACL provisioning fails. Those are different states and should be shown differently. Do not record “approved” and forget that the actual permission was never provisioned.

The chapter’s access CLI has three easy-to-distinguish operations: `describe` inspects one product’s access controls, `grant` gives a consuming domain access, and `list` shows access across products and domains. This is an interface to real policy and state. When access is revoked or a product reaches end of life, its owner needs to find consumers that still depend on it before making the change.

## 15. A schema registry helps share, validate, and evolve contracts

A schema registry lets producers register schemas and consumers retrieve them to interpret records. Some brokers or serializers can validate records before accepting them. A registry can also compare a new schema with an earlier version under a configured compatibility policy.

Chapter 6 names Karapace and Apicurio as schema registry examples and mentions Avro, Protocol Buffers, and JSON formats. Producers register a schema associated with a product so consumers can understand its records. A registry can participate in producer- or consumer-side validation when the serializer and platform are configured to call it; having a registry does not prove that every record was checked or that the data has the right business meaning.

| Policy | Question | Common rollout direction |
| --- | --- | --- |
| Backward | Can a new consumer read data written with the old schema? | Upgrade consumers before producers |
| Forward | Can an old consumer read data written with the new schema? | Upgrade producers first; consider whether old data is still present before upgrading consumers |
| Full | Are both directions compatible? | Producer and consumer rollouts may be separated within the versions checked |
| Transitive | Is the new version checked against the latest version or all registered versions? | Useful when old consumers or data may remain across multiple changes |

These are mental models; names, rules, and defaults depend on format, serializer, registry, and configuration. Confluent documentation, for example, distinguishes FULL from FULL_TRANSITIVE. Do not apply one add/remove-field table to every Avro, Protobuf, JSON Schema, or registry implementation.

A valid schema does not guarantee that consumers interpret the business meaning correctly. If the meaning of status changes while its type remains a string, a compatibility checker may not notice. Versioning, purpose, rollout, deprecation, and consumer communication need to accompany schema changes. A registry accepting a schema does not mean an owner has approved every use.

A schema may declare a pattern for a field such as a phone number, but a regular expression checks only some string shapes; it does not prove the number exists or follows the correct country’s rules. Custom logical types or validation extensions run only when the serializer, registry, and validator support them; test both valid and invalid data.

The book’s Avro example attaches a custom logical type to a phone-number pattern. Keep two things separate: `logicalType` adds meaning to an underlying type, while pattern validation needs a component that actually understands and enforces the rule. Under the Avro specification, a reader may ignore a logical type it does not recognize and read the underlying type instead. A contract should therefore name the validator that enforces the rule. Tests need to exercise the intended serializer, registry, and consumer path, not only inspect a sample JSON record.

## 16. Lineage must match the version of the running job and data

When SQL or a connector is added, updated, restarted, or dropped, the self-service should send the corresponding change to the lineage service. To connect edges, the workflow needs job/run identity, input and output datasets, schemas, and the time the change took effect. Parsing SQL once during publication is not enough if the job changes but the graph does not.

Chapter 6 illustrates OpenLineage with events for a job starting and completing. That shows how to record a job, run, input, and output; it does not mean every streaming job has a natural completion point. See [federated governance and cross-domain lineage](/en/notes/messaging/federated-governance-metadata-and-policies/) for the relationship between graphs, metadata, and policy.

The two examples on the page send `START` and `COMPLETE` with the same `runId` to connect events from one execution. `job.namespace` and `job.name` identify the task; the `START` event declares inputs, while `COMPLETE` declares outputs. An output can carry a schema facet with its format, schema URL, and field/type list so the lineage service can connect the result to the next job. Retain these identifiers so the graph reflects the data that was actually processed, not just the name of a statement.

A long-running service or stream processor typically emits periodic running-state events rather than a natural completion event like a batch job. Lineage therefore needs to distinguish job type and event lifecycle; do not leave a run open forever just because the system continuously processes data.

If lineage emission fails after SQL is deployed, the workflow should mark metadata as unsynchronized and retry or notify the owner. Do not delete the job merely to make the graph look consistent; the real data still exists and its metadata needs to be repaired against history.

## 17. SaaS and infrastructure as code shift operations; they do not remove responsibility

SaaS may provide an operated cluster, processor, KMS, registry, or catalog. Terraform, Ansible, Chef, Puppet, and cloud CLIs can make provisioning repeatable. The platform still needs to combine those services into a workflow domains can understand: identity, resource requests, access, schemas, lineage, monitoring, support, and policy have to agree.

A provider operating servers does not decide who can read a product, which policy applies, how long data is retained, or who handles an SLO breach. Understand how much the service manages, who configures networking and identity, who monitors alerts, and who responds to an outage. “Serverless” is an abstraction for users; it does not remove capacity, quotas, failures, costs, or support.

With infrastructure as code, reviewing a plan reveals intended changes before apply. Policy can automate low-risk changes and require people to approve changes with a large blast radius. After applying, monitoring and reconciliation still need to detect drift, bad configuration, or leftover resources.

The book emphasizes that a central team should provision and maintain governance services so domains do not have to write code or configure each tool themselves. SaaS can reduce that operational work, but the platform still has to connect the registry, lineage, KMS, and other services into usable self-service APIs and workflows. Infrastructure as code and cloud-provider CLIs can be part of build and provisioning workflows to create resources consistently and repeatedly; they are implementation tools, not replacements for policy, ownership, or support.

Destroying a resource is also a consequential change: before a destroy operation or cluster deletion, the workflow should verify the owner, active consumers, retention/deletion policy, and recovery plan. “Self-service can create it” does not mean “anyone can delete everything.”

## 18. Why a centralized warehouse can lose business context

Figure 8-1 puts operations and data-plane teams under a central management branch. Its roles include an operational manager, application engineer, and DBA on the operations side, and an analytical-plane manager, data engineer, data scientist, actuarial scientist, business analyst, and DBA on the analytics side. Data engineers often move operational data into a warehouse and design tables for multiple groups. If pipeline builders do not understand the transaction source and consumers are not involved early, cardinality, distribution, or field meaning can change without anyone noticing.

The book says that data science and machine learning increase demand for specialized skills while the label “data engineer” has come to cover too many jobs. Technology can automate some work but cannot fill every skills gap. Teams need to grow existing capabilities and put people who understand the data near each domain; hiring alone may be too slow or infeasible.

Teams then cannot find a structure or permission that fits their daily work. They create separate feeds, ETL jobs, or shadow copies. The result is multiple sources of truth, harder security control, and fragmented quality. This is the causal chain described in the chapter, not a claim that every warehouse fails.

While the warehouse project is still underway, the business must keep producing reports from transactional systems. Data scientists may already have their own pipelines and data engineers to obtain the data they need. After the project finishes, cardinality, distribution, or permissions may have changed: someone who queried a source table may now be blocked from the warehouse for security reasons, and the new format may not fit a familiar workflow. Teams build alternate feeds to keep working; copies of transactional data that each team operates add quality and security risk. The lesson is not “warehouses are always wrong,” but that business context, consumers, and access must remain part of the migration design.

The author cites a study claiming that about 80% of warehouses fail to meet their objectives, but the passage does not provide enough sample or methodology to use that number as a current general rate. This note keeps the organizational mechanisms the chapter describes and does not present that percentage as a verified statistic.

## 19. Domain ownership brings business context closer to the product

In Figure 8-2, domain teams are responsible for creating, ingesting, standardizing, transforming, and publishing products in their domain. A team can bring business experts and engineers together to preserve original context, talk directly with consumers, and adjust products to real needs.

The figure brings data, business, and infrastructure expertise into connected capability groups instead of putting every decision in the warehouse team. Domain managers, product owners, and engineers stay close to sources and consumers; control-plane managers, data engineers, mesh reliability engineers, and application engineers build shared capabilities; an analytical team retains data-science, feature, and business-analysis skills. This helps separate product meaning from mesh operations without requiring a company to fill every box or assign one person to each role.

Ownership does not mean every domain must operate every cluster. The platform provides a standard path, data-plane teams connect sources, mesh reliability teams watch stability, and self-service runs repeatable operations. The domain decides what its product means and owns its promises; the platform applies technical limits consistently.

A product is the coordination unit between producers and consumers. A domain may have multiple products; a product may be built from a source system or combine other products. Ingestion, modeling, and ETL are hidden behind the interface, but lineage, owner, schema, service level, and support must remain visible to people who need them.

A product may stay close to operational source data, combine other products to create new output, or be designed for a business need such as behavioral reporting. Its contract should say whom it serves and what value it provides; abstraction hides implementation details, not semantics or the domain’s decision rights.

## 20. Four capabilities help decentralized teams work

Chapter 8 connects four organizational changes:

- **Empowerment:** product owners can prioritize the roadmap and speak directly with consumers; if every decision still waits for a central project manager, ownership exists only on the organization chart.
- **Working processes:** prototype with consumers early and gather feedback; teams use a shared vocabulary and sufficiently consistent processes to coordinate across teams and geographies. Measurable goals track satisfaction and process improvement; fast experimentation still needs production safeguards.
- **Collaboration:** owners bring together people who understand sales, operations, IT, analytics, and delivery. Leaders need to model the culture change, remove behavior that blocks collaboration, and help teams work across old boundaries.
- **Data-driven automation:** tools can shorten the route from operational data to a product, analytics, or a model. The book’s examples include aggregating data from several systems with RPA and deploying/updating models in real time. Automation should solve a problem with an owner; do not add ML to every step by default.

These capabilities improve responsiveness but do not automate business conversations. Team members need clear roles and may flex their skills across projects; performance should be measured by product value and consumer outcomes, not only tickets closed. Owners need to understand consumer needs, engineers need to understand contracts, and the platform needs to observe the mesh. Buying more tools without changing decision rights or feedback loops leaves the old structure intact.

## 21. Domain managers, product owners, and data engineers share outcomes

A **domain manager** connects domain goals to business outcomes. A **data product owner** sets the product vision and roadmap, keeps consumers central, and is accountable for utility, availability, quality, traceability, and service levels. The owner does more than accept tickets; they need authority to resolve trade-offs about scope, priority, support, and when to change a contract.

A **streaming data engineer** understands domain sources and transformations and creates a product with a clear schema, version, interface, and lineage. They work with consumers on keys, grain, freshness, and semantics. The book names the KStream API with Kotlin and ksqlDB as technology examples from its publication period; these are implementation choices, not requirements for the role. The core job is to make a product consumers can rely on.

If an owner lacks authority or time to support the product, consumers go find another engineer. If engineers decide without business context, a field may have the right type but the wrong meaning. The team needs both capabilities around the same product.

## 22. Control-plane and data-plane teams have different jobs

Chapter 8 divides platform roles by their work, though names differ across organizations. A **control-plane manager** prioritizes platform capabilities; an **application engineer** builds the CLI, APIs, workflows, and tools for domains or the control plane. A **data-plane data engineer** connects operational sources, connectors, input interfaces, and data delivered to products.

A **mesh reliability engineer** watches performance, utilization, capacity, and deployment stability. As consumers grow, this role identifies resources to scale, tiered storage to change, or pipelines that affect reliability. Usage metrics help owners understand cost and bottlenecks when they include a time range, unit, and workload.

Data-plane data engineers also create reliable connections from transactional sources with connectors and standard input/output interfaces so domains can consume usable streams or APIs. Application engineers build interfaces, CLI, pipeline tools, and transformation tests for domains; they also maintain technology underneath analytical applications such as notebooks or model libraries. These roles should not turn the central team into a group that does everything for each domain. The goal is trusted self-service assets, clear boundaries for high-impact changes, and an explicit support boundary.

## 23. Analytics, feature, and MLOps roles need consistent pipelines

A data scientist chooses the question and analytical method; a data science engineer or ML engineer implements transformations and integrations for the model. A **feature process engineer** turns preprocessing requirements into runnable transformations. An **MLOps engineer** brings the model and related artifacts through deployment, inference, monitoring, and updates. A **BI engineer** connects source knowledge to analytical products and how the business uses them.

Preparing model inputs is not a black box: a data scientist needs enough end-to-end understanding to consolidate the right data, put it into a useful form, choose and apply preprocessing, select a prediction method, and understand where the model will run. They do not have to be the strongest specialist at every step. A feature process engineer takes requirements about variables and transformations from the data scientist and turns them into repeatable technical work; in a small team, a data science engineer or ML engineer may take on that work too.

Preprocessing affects model output: category encoding, numeric scaling, unseen values, and label meaning all need to be recorded. One-hot encoding creates a binary column for each category; with high cardinality, dimensionality and training/inference cost can grow sharply. The book lists target encoding, learned embeddings, and PCA as other approaches, but they are not direct substitutes: PCA needs a numeric representation first, while target encoding must avoid target leakage. Each approach has trade-offs in explainability and operational requirements; PCA and embeddings do not automatically make features easy for the business to interpret.

For continuous values, standardization and normalization are different transformations, even though libraries sometimes use the terms inconsistently. Choose based on the algorithm, fit statistics on training data, and apply that exact transformation at inference; geographic coordinates also need an appropriate distance model. A target may need transformation for a particular objective or metric, but there is no universal rule that every model’s target must have a Gaussian distribution.

If training and production inference use different transformations, the model sees inputs unlike the ones it learned from. Bundling and versioning transformations, handling unseen categories, and recording lineage help locate the mismatch instead of guessing from a bad prediction. Detailed machine-learning algorithms are outside this note’s scope.

Keep the **data-transformation pipeline** distinct from the **model-deployment pipeline**: the first prepares inputs for training or inference; the second releases and operates the model. Artifacts need the transformation version and fit parameters from training so inference applies the same ordered steps with the same meaning. Agree with the data scientist on what happens to a new category instead of letting each environment decide independently. Recording the transformations in lineage and showing consumers how a result was produced makes it possible to investigate why a prediction changed.

A BI engineer combines knowledge of operational sources with how the analytics team creates and uses data products. The chapter notes that this can be a dedicated role when someone is needed to connect the two sides; if the control plane builds tools that automate some of that integration, an organization may need less specialist work. This is a capability arrangement, not a required job title.

## 24. The role table is a capability map, not a required organization chart

Table 8-1 lists a domain manager, data product owner, streaming data engineer, control-plane manager, data engineer, mesh reliability engineer, application engineer, analytical domain manager, analytical product owner, business analyst, ML engineer, and feature engineer. The prose also discusses data scientists, data science engineers, MLOps, and BI engineers.

In the table, the **domain** area includes a domain manager, data product owner, and streaming data engineer; the **control plane** includes a control-plane manager, data engineer, mesh reliability engineer, and application engineer; **analytics** includes an analytical domain manager, analytical product owner, business analyst, and ML engineer. The table places a feature engineer in the feature-engineering area and maps that capability to a streaming data engineer. The book presents this alignment as a suggestion that organizations can customize; the capability matters more than the label.

Do not infer that an organization needs one person for each box. A small company may have one engineer handle ingestion, transformation, and support for a product; a larger organization may need specialists because systems and compliance are more complex. Ask which capabilities are missing, which decisions have no owner, and which handoffs slow consumers instead of counting job titles.

The intended result is a domain team that can develop, deploy, and maintain its products together, with technology specialists and people who understand the business context working toward the same outcome. Executives still set business objectives, while more day-to-day decisions and problem solving move closer to the autonomous team. Autonomy does not remove shared objectives, policy, or support boundaries.

“Data engineer” can also be ambiguous unless it is clear whether the role concerns a domain product, data-plane connectivity, analytics, or a feature pipeline. When assigning work, state the inputs, product, decision rights, and support boundary instead of relying on the title.

## 25. Cost and support belong to the self-service promise

A small or large profile affects cost; replication increases storage and network use; retention accumulates cost; connectors and processors consume compute. These measures need to reach the right domain and owner so they can weigh product value, capacity, and SLA.

Chargeback is an organizational choice, not a technical requirement. An organization can start with showback so teams can see their resource use; if it assigns a bill, it needs to explain how shared overhead is split, how usage is measured, and what happens when consumption grows. The [data-mesh note on cost allocation](/en/notes/messaging/data-mesh-domains-and-data-products/) explains the models and trade-offs; here, self-service uses the same usage data to offer a justified profile.

Support needs design too: who responds when freshness falls, a connector fails, a schema migration needs approval, or a cluster is overloaded? Without an owner/contact in the catalog or a visible request state, domains return to messaging individual engineers.

## 26. Follow the late-order.v1 product from request to consumer

Fulfillment wants to publish events for late orders. The product needs only orderId, customerId, promisedAt, detectedAt, and delay minutes; the team leaves out email and address because consumers do not yet need those fields. This is a reasoned workflow example, not a Kafka configuration that has been run.

| Step | Operation and data | State users should see |
| --- | --- | --- |
| Define the need | Fulfillment provides the domain, purpose, one product, two consumer domains, and a platform profile. | The request has an owner and workload for capacity estimation. |
| Provision inputs | The platform authenticates the workload, checks quotas, and provisions Connect and processing from a template. | The connector/job has an identity, version, secret reference, and support owner. |
| Build the product | A connector reads order status; a stream job emits a record when the late condition holds; schema and orderId key are checked. | The product has semantics, source-to-output lineage, and a freshness monitor. |
| Publish | A workflow generates AsyncAPI, registers catalog metadata, applies default access, updates lineage, and installs monitoring. | It becomes published only when required steps finish, or a failure remains visible. |
| Request use | Customer Support supplies its purpose, workload identity, and field scope. Both sides check capacity; the owner approves the narrow scope. | The decision records owner, scope, expiry, and audit ID. |
| Grant and observe | The platform grants read-only access and, if the architecture calls for it, replicates to the consumer cluster. | The consumer sees a clear product name; the owner can observe use, errors, and expiry. |

If the source status remains PENDING after promisedAt, the transformation creates a record for O-104 and C-8 with promisedAt 10:05, detectedAt 10:12, and delay of 7 minutes. Customer Support knows which order needs attention without receiving the customer’s address. Each decision about key, fields, purpose, permission, and replication has a reason that can be reviewed.

## 27. When capacity or policy fails, stop at the right boundary

Suppose a measured capacity model shows that a new replication would push the producer cluster beyond its committed headroom. The system should not create the ACL and only then report insufficient capacity. The request moves to awaiting-capacity, notifies the owner and consumer, and resumes only after they reduce load, choose another profile, or the platform expands capacity through approval.

If an identity mapping cannot identify the service making the request, the result should be pending or denied rather than trusting a name supplied by the client. If the consumer only needs a callback token, the owner can deny contact fields and offer a narrower derivative. If the registry rejects a schema, publication is not complete even if the topic exists.

Self-service does not mean every request is granted; it means every request follows a path with visible state, reasons, and accountable people. A failure explained near where it occurs is easier to fix than a command that partly succeeds.

## 28. Self-check: is creating a topic enough for a team to self-serve?

A domain has a topic but no owner, contract, access decision, lineage, or support path. The platform team says, “Creating the topic is enough,” while consumers do not know which purpose the records support. What needs to be added before the product is ready?

**Reasoning:** a topic is a resource; a product is a usable contract between producer and consumer. It needs semantics/grain, an owner, schema and compatibility policy, purpose/classification, access enforcement, lineage, retention/recovery, monitoring, and support. Self-service should connect these steps or state who is responsible for completing each one.

## 29. Sources and scope

The self-service interfaces, CLI, resource provisioning, access request, connector, SQL, governance services, data protection, registry, lineage, and SaaS material is re-explained from *Streaming Data Mesh*, Chapter 6, PDF pp.119–140. The warehouse organization, domain teams, empowerment/process/collaboration/automation, role map, and data-science/ML roles come from Chapter 8, PDF pp.163–174. Figures 8-1 and 8-2 and Table 8-1 were inspected on the page; sdm.py and its workflows are design examples, not a complete application.

Chapter 6 lists backward, forward, and full compatibility at a high level. This note limits detailed behavior to Confluent documentation and labels it as product-specific, not a universal rule for every registry. AWS is used as an example for KMS; key-rotation capability depends on the key type. The book’s “80% of warehouses fail to meet objectives” claim is cited without enough research methodology on the page, so this note does not present it as a verified general rate.

- [Apache Kafka 4.4 security model](https://kafka.apache.org/44/security/security-model/): distinguishes authentication, which establishes a principal, from authorization, which evaluates ACLs; scope is Kafka 4.4.
- [ksqlDB functions and UDF concepts](https://docs.confluent.io/platform/current/ksqldb/concepts/functions.html) and [UDF reference](https://docs.confluent.io/platform/current/ksqldb/reference/user-defined-functions.html): checked the distinction between built-in and custom Java functions and their engine-specific behavior on 2026-11-22.
- [Apache Kafka 4.4 security overview](https://kafka.apache.org/44/security/security-overview/): checked the separate roles of client authentication, transport encryption, and authorization in Kafka 4.4.
- [Schema evolution in Confluent Schema Registry](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html): checked backward/forward/full, transitive, format behavior, and rollout; these are product examples.
- [Terraform workflow](https://developer.hashicorp.com/terraform/cli/run): checked plan/apply/destroy; other workflows may use different approval mechanisms.
- [AWS KMS automatic key rotation](https://docs.aws.amazon.com/kms/latest/developerguide/rotating-keys-enable.html): checked key-type and key-material limits; behavior is specific to AWS.
- [OAuth 2.0 Authorization Framework (RFC 6749)](https://www.rfc-editor.org/rfc/rfc6749.html) and [OAuth 2.0 Mutual-TLS Client Authentication (RFC 8705)](https://www.rfc-editor.org/rfc/rfc8705.html): checked token and client-certificate roles; these standards do not define a data product’s ACL.
- [OpenLineage run cycle](https://openlineage.io/docs/1.53.0/spec/run-cycle/): checked batch versus long-running streaming job events.
- [Apache Avro 1.12 specification](https://avro.apache.org/docs/1.12.0/specification/): checked that logical types use an underlying type and readers ignore unrecognized logical types; a custom type declaration alone does not imply custom validation.
- [Federated governance and cross-domain lineage](/en/notes/messaging/federated-governance-metadata-and-policies/) and [data mesh, products, and domain ownership](/en/notes/messaging/data-mesh-domains-and-data-products/): background for governance/lineage and cost allocation.

Documentation was checked on 2026-11-03, with the UDF, Kafka security, schema evolution, OpenLineage, and Avro sources rechecked on 2026-11-22. API versions, schema formats, cloud services, and business policies may differ; consult the documentation for the versions actually deployed. This note explains boundaries and mechanisms; it does not claim that a particular CLI or architecture has been implemented.

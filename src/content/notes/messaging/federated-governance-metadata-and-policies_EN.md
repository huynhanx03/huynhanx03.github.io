---
title: "Federated Governance: Metadata, Lineage, and Enforceable Policies"
category: "Messaging"
tags: ["data-mesh", "governance", "metadata", "lineage", "privacy", "catalog"]
description: "Follow a cross-domain data request through policy, metadata, lineage, a catalog, and domain autonomy."
updated: 2026-11-22
translationKey: "messaging/federated-governance-metadata-and-policies"
draft: false
---

Two domains want to share data, but they use different identity systems. Fulfillment authenticates its service as `svc-fulfillment-prod`; Customer Support grants access through a group called `customer-care`. The shared data also contains customer email addresses. Creating a topic, registering a schema, and assuming that anyone who finds the topic may read it would leave several important questions unanswered.

For the domains to work together, they need rules that make the data understandable, identify who owns it, expose where it came from, explain how to request access, and show how it is protected. At the same time, each domain needs authority over the business meaning of the data it produces. **Federated governance** works at that boundary: domains agree on the rules required for collaboration, while those rules are automated so that ordinary tasks do not wait in a central team’s queue.

We will follow one request throughout the note: Fulfillment wants to use customer contact information to notify a customer about a delayed order. By the end, we will know what the domains need to agree on, which domain owns each decision, and what to do when identities from the two systems cannot be mapped reliably.

## 1. What problem does governance solve when data crosses a domain?

While data stays inside one system, the owning team often knows why it was created, what each field means, and who may access it. Those assumptions do not travel automatically when the data moves to another domain. A consumer might receive an `email` field without knowing which purpose is allowed, how often it changes, or who must respond if a record is wrong.

Data governance is the collection of policies, standards, processes, roles, and responsibilities that makes an organization accountable for its data. These parts work together:

| Part | Question it must answer |
| --- | --- |
| Policy | Which actions are allowed, prohibited, or require approval? |
| Standard | Which terms, schemas, and compatibility rules help domains understand one another? |
| Process | How does someone request access, report an incident, or change a contract? |
| Role | Who creates the data, approves use, operates the product, and checks its behavior? |
| Responsibility | Who handles incorrect data, exposure, or a missed product promise? |

Policies can come from business goals or from regulations that apply to a particular type of information and processing activity. Seeing a field named `email`, `SSN`, or `healthStatus` is not enough to determine which legal rule applies. The organization must establish the context, purpose, data subjects, processing roles, and regulatory scope. The GDPR sets principles for personal-data processing, including transparency, purpose limitation, and accountability. The HIPAA Privacy Rule applies to the covered entities and information within its scope. These regulations illustrate why policy belongs in the design; a catalog tag cannot certify compliance by itself.

When domains share streams, they need explicit coordination: consumers must know which contract they use, what access was granted, which fields were filtered or transformed, and who owns each step. If every domain invents incompatible schemas and labels, consumers cannot combine them safely. If every decision waits for one central team, the central queue returns under a new name.

## 2. Federated governance keeps shared rules and local authority together

In federated governance, each domain manages data and operations inside its boundary, while shared policies define the conditions under which domains can collaborate safely. The book compares this relationship to local and federal government: local government handles the matters within its region; federal policy sets constraints that allow regions to work together.

For example, a cross-domain baseline might require every product to declare an owner, classification, schema, access instructions, and lineage. Customer Support still defines what `customerId` means and which team owns the product. Fulfillment may use a different internal identity, as long as the platform can authenticate it and shared policy can evaluate the request.

Federated does not mean every domain must use the same identity database, catalog tool, or implementation team. It requires the domains to agree on the **boundary contract**: which attributes drive a decision, what they mean, what evidence is retained, and how exceptions work. A domain can use a different tool behind the boundary if it still provides the metadata and evidence the mesh needs.

Both extremes create problems:

| Organization style | Consequence |
| --- | --- |
| The center owns every schema, field, and consumer decision | The central team becomes a queue, and the people who understand the business no longer own product meaning directly. |
| Every domain invents identities, classifications, and policies without compatibility rules | Consumers need one-off adapters, may misunderstand sensitivity, or cannot find a suitable product. |
| Shared policies have clear scope, include domain input, and have enforcement | Domains retain business authority while consumers encounter rules they can understand and check. |

Federated rules also need a change process. When a shared policy changes, affected domains need to know which version changed, when it applies, how to check compliance, and how to request an exception. If a policy exists only in an unowned document with no check or change history, readers cannot tell which requirement is current.

## 3. Turn policies into controls that can run

The book calls governance *computational* when policies and rules are implemented as self-service or automation. A platform team builds tools that let domains create, register, validate, and publish data products through a repeatable process.

Consider registering a schema. If an engineer emails a file to a central team, waits for a manual review, and receives an unlogged response, compatibility rules exist but the workflow is not self-service. If the workflow checks structure, evaluates compatibility, verifies an owner and data classification, records the result, and blocks publication on a violation, the policy has an identifiable enforcement point.

Automation does not decide which policy is reasonable. People still agree on its intent, scope, exceptions, and accountable owner. Code helps enforce a decision consistently. At a cross-domain boundary, Chapter 5 names five foundational capabilities: controls for regulated data in motion; interoperable schemas and standards; role- or group-based access; practical tools for tokenization, encryption, and authorized decryption; and lineage that crosses domains. These are capabilities that must work together, not labels that prove compliance by themselves.

A control should answer four questions:

1. **What condition is checked?** For example, a restricted product must have an owner, a stated purpose, and an access-request route.
2. **When is it checked?** At schema registration, version release, access grant, or read time.
3. **What happens on a violation?** Publication may be blocked, access denied, a record quarantined, or a time-limited exception issued.
4. **Where is the evidence?** The policy version, result, requesting identity, and approver must be recorded somewhere an audit can query.

A registration-time check does not replace enforcement at read time. Removing a broker permission cannot retrieve a copy that a consumer already downloaded into another storage system. Each step needs a control at the place where the action actually occurs.

## 4. Lineage turns the data path into a graph people can inspect

Lineage is the path from a source, through the steps that process the data, to a product and its consumers. A lineage graph can show which system produced the data, who published it, which step standardized or filtered a field, which upstream products were combined, and who is responsible for each result.

Figure 5-1 in the book shows two paths. EMEA data is standardized, filtered under a GDPR policy, and published as a dimension product. Americas data is standardized into a fact product, then enriched by another domain into a new product. Callouts name the domain and engineer that published or assembled the data. The point is not the particular diagram; each edge should explain which data was used and what transformation produced the output.

~~~mermaid
flowchart LR
  A["EMEA source"] --> B["Standardize"]
  B --> C["Filter fields under policy"]
  C --> D["Dimension product<br/>Owner: EMEA domain"]
  E["Americas source"] --> F["Standardize"]
  F --> G["Fact product<br/>Owner: Americas domain"]
  G --> H["Enrich with another product"]
  D --> H
  H --> I["Enriched product<br/>Owner: consuming domain"]
~~~

When a consumer finds an incorrect value, lineage helps trace it to a source or rule instead of looking only at the final record. When a source schema changes, the owner can find downstream products that may be affected. If a sensitive field was removed before publication, the graph should show where it was removed and which policy required the transformation.

Lineage improves explanation and investigation; it does not prove that a transformation is correct or a policy lawful. An incomplete graph, stale metadata, or incorrect event can still point readers to the wrong conclusion. Check completeness, update time, ownership, and event source. For sensitive data, do not put secrets or raw personal information into metadata just to make the graph appear complete.

## 5. A catalog helps consumers find products, but it needs more than topic names

A streaming data catalog is an application that organizes data-product inventories and metadata so domains can find, understand, and start using products. A useful product page can answer:

- Which entity or event does the product describe, and what does one record represent?
- What are its sources and its standardization, enrichment, and filtering steps?
- Who owns it, who supports consumers, and where should an incident go?
- What are the schema, key, partitions, retention, freshness, and serving limits?
- How is the data classified, which policies apply, and how is access requested?
- Which consumers and dependencies exist, and which dashboards monitor the product?

A catalog is a discovery and metadata view; it does not need to store all the data itself. Its information may come from a registry, lineage service, policy engine, broker, observability tool, and domain owner. Users need a coherent view, but a “one-stop shop” does not mean every backend system must be replaced with one central database.

The catalog should also show serving limits. If a product is near the throughput its owner measured, a consumer should know before connecting a large workload. Throughput, partition count, consumer count, and recent incidents help users ask better questions. Include measurement time, scope, and workload assumptions; otherwise an old number can be mistaken for a promise.

## 6. Metadata also has consumers and a lifecycle

Metadata is often shortened to “data about data,” but that phrase is too broad to design a product. On a data platform, metadata may include table and column definitions, descriptions, relationships, validation rules, types, owners, origins, and transformations.

Metadata consumers include people searching for a product, applications checking a schema, pipelines building derivatives, security teams tracing sensitive fields, and owners investigating incidents. Metadata must therefore make it clear where data came from, how it was combined, how it is protected, and which uses it supports. A table named `customer_data` without a grain, owner, or purpose still forces every consumer to guess.

In an organization with many data copies, shared metadata helps readers find the authoritative source for a concept instead of joining similar-looking tables themselves. But “single source” means a source with a clear owner and contract; it does not forbid every replica. Replicas and derivatives may be needed. The catalog should show how they differ from the source.

The book suggests treating metadata as slowly changing data: definitions, owners, and policies can change over time, and products should publish those changes. One option is a metadata data product that describes the products in a domain, for people and other products to consume. When consumers need metadata to update quickly, a stream of metadata events can keep catalog views synchronized. If they only look up metadata daily, a batch refresh may be enough. Choose freshness based on the decision it supports, not just because the architecture already uses Kafka.

A metadata product has its own owner, schema, and version. If a domain changes a field’s classification from “internal” to “restricted,” consumers need to know which policy version applies and which downstream products need review. Propagating metadata quickly without a version or effective time can make consumers apply different policies to the same record.

## 7. A schema clarifies structure; it does not replace policy

A domain model helps business experts and engineers identify meaningful entities or events. A schema describes their structure and data conditions so producers, consumers, and tools can check them. For example, an Employee entity might have an employee ID, SSN, first name, last name, and address. Example 5-1 represents that entity as JSON Schema:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.com/product.schema.json",
  "title": "Employee",
  "description": "An employee in your company",
  "type": "object",
  "properties": {
    "empid": {
      "description": "Identifier that is not a SSN",
      "type": "integer"
    },
    "SSN": { "description": "SSN", "type": "string" },
    "fname": { "description": "First name", "type": "string" },
    "lname": { "description": "Last name", "type": "string" },
    "address": { "description": "Address", "type": "string" }
  },
  "required": ["empid", "SSN", "fname", "lname", "address"]
}
```

`empid` is explicitly described as a separate identifier, not an SSN; the SSN is kept as a string. `required` asks for all five keys to be present in the object, while `type` checks each value’s type. It does not require a string to be non-empty, and it does not decide who may read the SSN. The example contains PII to illustrate the entity; a real product should consider whether each field is necessary, how it is classified and protected, and which uses are allowed.

But a schema answers only part of a governance question. It can say that `SSN` is a string; it cannot decide who may read the field, whether it should be in the product at all, how long to retain it, or whether a particular use is allowed. Correctly typed data can still be used for the wrong purpose. For PII or PHI, a schema can help identify a field and route it into classification, but policy still needs enforcement at the access and transformation points.

| Information | Example | Can a schema guarantee it by itself? |
| --- | --- | --- |
| Structure | `employeeId` is an integer; `address` is a string | It can validate part of the shape. |
| Meaning | `employeeId` is an internal identifier, not an SSN | It needs a business definition and owner confirmation. |
| Classification | `address` is restricted | It needs a taxonomy and policy to interpret it. |
| Access | Only a consumer with an allowed purpose and identity may read it | It needs identity, a policy decision, and enforcement. |
| Origin | The field was tokenized from an HR table | It needs lineage and transformation metadata. |

An entity schema and a message schema are related but need not be identical. An Employee entity may contain many properties, while an `EmployeeAddressChanged` event may need only an ID, the new address, and an effective time. Publishing only the fields needed for a use case often reduces risk and coupling while preserving consumer value.

## 8. Capture lineage from the jobs that actually run

Lineage must combine metadata from systems that may not share a format, including schedulers, processors, brokers, and warehouses. OpenLineage is an open metadata standard for describing jobs, runs, input/output datasets, and extensible metadata through facets. In this model, a **job** is a process definition, a **run** is one particular execution, and a **dataset** is data the job reads or creates. Events connect these objects to describe activity and data movement.

The book uses OpenLineage with Marquez to store and display lineage, and suggests calling the API at pipeline steps. At the time of writing, many streaming engines did not provide built-in integration; the authors recommend sending START and COMPLETE through CI/CD. That describes the book’s tool landscape, not a rule for all current streaming pipelines. The current specification distinguishes BATCH, STREAMING, and SERVICE jobs. A batch job has a natural start and finish; a streaming job runs continuously, so it may need periodic RUNNING events or time-window snapshots rather than one final COMPLETE event under normal operation. Actual support depends on the integration and version.

Figure 5-3 shows a collection and query path: integrations for Airflow, Spark, or dbt send metadata to the OpenLineage API; Marquez receives and stores lineage; users inspect the graph in its UI or query it through an API. This is the architecture the book illustrates at publication time; it does not mean every integration automatically captures every field or transformation.

~~~mermaid
flowchart LR
  A[Airflow + OpenLineage integration] --> B[OpenLineage metadata API]
  C[Spark + OpenLineage integration] --> B
  D[dbt + OpenLineage integration] --> B
  B --> E[Marquez lineage repository]
  E --> F[Marquez UI]
  E --> G[Query API]
~~~

The current standard also separates execution events from design-time metadata: a `RunEvent` records one execution; a `JobEvent` can describe static job metadata; and a `DatasetEvent` describes dataset metadata changes such as schema, owner, or documentation. The latter two are not tied to a run. Marquez currently publishes an HTTP API and UI; its project README marks GraphQL as beta, so check the status and endpoint for the deployed version.

Each run should provide enough information for consumers and investigators to connect the steps:

- a stable job namespace and name, run ID, and state;
- input/output datasets and relevant schemas or versions;
- transformations, enrichments, filters, and reasons fields were removed;
- which fields were tokenized or encrypted and a controlled reference to the method;
- upstream products from other domains so the graph can cross boundaries;
- a contact or owner who can explain an implementation.

Do not place secrets, access tokens, or raw personal values in a facet. Store a policy name, version, key reference, or link to access-controlled evidence instead. If an integration does not emit lineage, instrumentation may be added to the application or pipeline. Check that it is complete and understand its failure modes; do not assume one CI/CD event describes every runtime change.

## 9. Security metadata must connect classification, identity, and enforcement

Security metadata is often incomplete because related information is spread across broker ACLs, identity providers, schema registries, and processing code. A consumer or auditor needs to know which fields are protected, which policy applies, which step handled the data, and which access is currently effective. Lineage can connect those pieces of evidence into a path people can inspect.

To audit a sensitive field, trace it from where it first appears through every derived product: where the field is stored, which job reads and transforms it, which protection is applied, and which user or service may read the result. A lineage graph shows what has been declared and connected; it does not prove that a filter, tokenization step, or ACL actually ran correctly. A conclusion requires comparing lineage with policy decisions, enforcement configuration, and audit logs at each boundary. If a step emits no metadata or has no enforcement evidence, that is a gap to resolve—not a step to assume is safe.

As data crosses domains, policy must remain attached to its path. If a source product has a restricted email field and a derivative removes it, lineage should record that. If a derivative tokenizes the email, consumers need to know the protection level, who can resolve the token, and under which conditions. Tokenization is not automatically anonymization; linkability and reversibility depend on the design and who controls the lookup.

The GDPR and HIPAA are two examples with different scopes. The GDPR concerns processing personal data within its regulatory scope. The HIPAA Privacy Rule defines protected health information and applies to the covered entities and business associates it names. Do not turn a tag such as `GDPR` or `PHI` into evidence that the organization correctly determined applicability or handling. Work with privacy/compliance specialists; a catalog page should link to the policies and evidence approved by the organization.

Two common access-control models are:

| Model | Question | Example |
| --- | --- | --- |
| RBAC | Which role belongs to this user or service, and what can that role do? | `customer-support-agent` can read a customer-support product. |
| ABAC | Do attributes of the subject, resource, action, and context satisfy the policy? | A Fulfillment consumer requests the email field for purpose `late-order-notice` in production before the grant expires. |

ABAC does not mean “field-level access” by definition. A policy may authorize a product, row, field, or action depending on the enforcement mechanism. NIST SP 800-162 describes ABAC decisions in terms of subject, object/resource, action, and potentially environmental attributes. With RBAC, ABAC, or a combination, identity must be authenticated before its attributes are evaluated. If the mapping between two identity systems is untrusted, the policy engine should not guess.

## 10. Capacity metadata makes “usable” something that can be checked

A product can have a valid schema and still be unable to serve more consumers. The catalog should show measured throughput, partition count, serving limits, current consumers, and availability or incidents over a stated period. A consumer can then decide whether the product meets its workload or needs to discuss capacity with the owner.

Each metric needs context:

| Metric | Record alongside it | What goes wrong without context |
| --- | --- | --- |
| Throughput in MB/s | Measurement window, record size, producer/consumer workload | A benchmark result is treated like a fixed limit. |
| Partition count | Key strategy, skew, replication, and change time | The count hides hot keys and ordering risks. |
| Consumer count | Consumer groups and their usage | An idle group may look like a large workload, or the reverse. |
| Availability/outages | Time window, calculation, maintenance, and dependencies | An incident count does not prove an SLO or SLA. |
| Serving limit | Tested threshold, alert, and owner escalation | Consumers discover overload only after the pipeline is late. |

The data product owner provides or approves the promise; the platform may collect metrics; the catalog shows them with a timestamp. A consumer count, partition count, or “scalable” tag is not a guarantee without a threshold and measurement method.

Capacity must also be considered across a derivative chain. If the source product has little headroom left, a transformed product cannot promise greater throughput without measurement or additional resources. Tracking current consumers, tested limits, and near-capacity signals helps a consumer talk to the owner before deployment; the owner may add capacity or suggest another product. An outage count over one year describes one historical window; it does not become an uptime guarantee by itself.

## 11. Generate a product page from AsyncAPI, and keep the boundary clear

AsyncAPI describes an asynchronous interface. Once a document declares servers, channels, messages, operations, and related metadata, a Generator can use it with a template to produce HTML or another document. A publication pipeline can take a reviewed spec, run a pinned CLI and template version, then place the output in a catalog or internal site.

The generated page can show the contract and link to an owner, schema, lineage graph, dashboard, or access workflow. If the spec changes, a pipeline can regenerate the page to reduce drift between contract and documentation. Pinning the generator/template version and reviewing output diffs helps identify whether a change came from a schema or the documentation tool.

In the book’s example, one AsyncAPI file can describe multiple products so the generated page can bring them together. An organization can also customize the HTML for its catalog or use a plugin to render information from the specification when someone opens the page. These are two presentation choices: publish static pages through a pipeline or render pages dynamically from the contract. Either approach still needs links to ownership metadata and a service that handles access requests; the generator does not create those services. The book’s `ag` CLI example and the current AsyncAPI CLI syntax belong to different tool/version contexts, so do not copy the book command into a current pipeline without checking it.

This example follows the currently documented AsyncAPI CLI form; select and pin the CLI/template version used by the repository before relying on it:

~~~sh
asyncapi generate fromTemplate asyncapi.yaml @asyncapi/html-template@3.5.4 -o ./generated
~~~

This command only generates documentation. It does not create a topic, grant an ACL, validate every claim in the contract, issue credentials, or run an access-request workflow. The Request Access, Create Connector, and Create Spring Client buttons in the book are interfaces an organization could connect to its own services. An HTML button becomes a real process only when it calls a service that records state, checks policy, audits the decision, and supports rollback or revocation.

## 12. A registry may store a contract; a catalog must help with discovery and use

An API or schema registry solves part of the problem: it stores artifacts, manages versions, checks compatibility, and lets producers and consumers refer to the same contract. Apicurio Registry, for example, supports AsyncAPI artifacts alongside several schema formats and provides APIs to add, update, or remove an artifact. That can be useful for publishing the specification.

In the book’s Apicurio example, users search for a product by name, group, description, label, global ID, or content ID, then use the artifact’s contact information to reach the domain. That is the demo’s discovery flow; the available search fields depend on the Registry version and configuration in use. A product page and artifact help people find a contract, but data access still depends on separate identity, policy, and enforcement mechanisms.

A catalog often needs additional product semantics, ownership, lineage, classification, SLOs, limits, consumers, access instructions, and workflow. A registry that can search and render documentation still does not know who may use a field, who approves a request, or who handles an incident. Check the capabilities of the deployed version and decide which part of the catalog the registry serves.

The book describes Apicurio as a temporary registry for AsyncAPI and suggests extending it into a catalog with a workflow. It also says that, at the time of writing, there were no open-source catalogs supporting AsyncAPI. Current Apicurio documentation describes an API Registry that can register and browse/search API designs and show documentation, so that historical ecosystem claim should not be repeated as a current fact. The registry still does not automatically provide every organization’s ownership decisions, policies, or access workflow.

Table 5-1 also assigns different roles to different tools. This is the book’s example list, not a ranking or a recommendation to use all of them together:

| Tool named in the book | Role assigned there | What to keep separate |
| --- | --- | --- |
| Apicurio Registry | A temporary AsyncAPI registry used as a catalog; the authors suggest extending it with workflow support. | A registry stores and finds artifacts; workflow support needs its own implementation. |
| Confluent Schema Registry | Registers schemas and checks compatibility, with JSON, Avro, and Protobuf in the book’s table. | Schema compatibility does not decide data semantics or access rights. |
| Karapace | An open-source alternative similar to the Schema Registry named in the book. | Check compatibility, version, and operational fit before choosing it. |
| OpenLineage/Marquez | Tracks lineage that can span multiple domains. | Completeness depends on integrations and the metadata emitted by jobs. |
| Datadog, AppDynamics, New Relic, Prometheus, Grafana | Collects and observes application health/metrics; the book names Prometheus and Grafana as open-source tools. | Application observability complements a catalog; it does not replace a catalog or policy engine. |

The chapter summary gives a minimum of three catalog capabilities for this workflow: views suited to data product engineers, owners, and consumers; the ability to consume AsyncAPI YAML when a product is registered or updated; and access-request support. When choosing a solution, check these along with where contracts, lineage, permissions, decisions, and audit records will live.

## 13. An access workflow must record state, decisions, and revocation

A request can start from a catalog page, but it must be implemented by services that control access:

1. The consumer finds the product and reads its semantics, classification, owner, lineage, retention, and instructions.
2. The consumer states its purpose, service identity, environment, requested fields or topic, expiry, and expected workload.
3. The policy system authenticates the identity and checks the cross-domain baseline, purpose, and classification.
4. The domain owner or delegate evaluates the business/regulatory context and grants, denies, or suggests a filtered alternative.
5. Provisioning grants only the required broker/schema/API access; credentials are created and delivered through the organization’s approved identity or secrets mechanism, not embedded in AsyncAPI YAML or a public page.
6. The decision, policy version, approver, scope, and expiry are recorded. When access expires, ownership changes, the purpose ends, or an incident occurs, it can be reviewed or revoked.

In Figure 5-7, a consumer finds a product and sends a request. The owner may grant access so the consumer can create a connector/client, or deny access and suggest an alternative. This is one workflow, not a mandatory sequence of buttons. An organization may need privacy review, a data-use agreement, or workload confirmation. The important thing is that each state has an owner, deadline, decision reason, and a way to return to a safe state if provisioning fails.

The two branches in the figure make the outcomes visible to the consumer: after approval, the consumer receives credentials and ingests the product into its domain through a connector or client; after denial, it receives a message and may be offered another product. Credentials should follow an audited decision and correctly scoped provisioning; the button on an HTML page is not the enforcement point.

## 14. Assign decision rights to the things each team owns

The book assigns central engineers to build self-service and manage metadata/security, while domain engineers define their models, schemas, and access. This is an implementation model to consider. If it is interpreted to mean that the center owns all metadata, schemas, and security decisions, domains lose authority over their own data meaning and the central team becomes a bottleneck.

Decision rights can be separated this way:

| Responsibility | Platform/federation | Domain |
| --- | --- | --- |
| Shared vocabulary, minimum classification, mandatory compatibility rules | Propose, coordinate, encode the baseline, and retain policy versions | Help agree on the rules and classify its products accurately |
| Meaning, grain, source of truth, and event semantics | Provide tooling and validation | Producer domain decides and remains accountable |
| Schema registry and compatibility checks | Operate the registry and enforce agreed compatibility modes/change processes | Design semantics, plan release timing, and handle consumer migration |
| Identity federation and policy enforcement points | Provide integration, policy engine, audit, and provisioning primitives | Map local identities reliably, provide context, and approve use within the domain |
| Lineage platform and metadata contract | Collect, store, connect the graph, and standardize the API | Emit accurate source, transformation, schema, owner, and contact information |
| Product access | Broker/registry enforces policy and records changes | Owner evaluates purpose, grants/denies access, or suggests a suitable derivative |
| Incidents and exceptions | Coordinate cross-domain escalation and time-bound exceptions | Handle source, quality, and meaning issues; notify consumers |

In the book’s concrete division of work, the central team operates the streaming catalog, schema registry, and services that connect lineage graphs; integrates authentication such as LDAP/SSO; and enables encryption between domains. Domain engineers are typically application engineers who understand the business process. They need low-code tools to build and publish products, define schemas from the domain model, declare authorization, and choose how to handle sensitive data. The book assigns schema-evolution control to the central team to protect existing consumers, while ACLs or role-based ACLs on the streaming platform enforce access. The exact team boundary can differ, but three links must remain: the domain owns meaning and permitted use, the platform provides shared mechanisms, and the enforcement point actually denies or allows access.

In Chapter 5, the book treats a **data steward** as having responsibilities close to a **data product owner**: ensuring product quality, accessibility, security, and metadata. Titles may differ, and an organization may split the work across people. If roles are split, identify who maintains metadata/lineage, who answers consumers, and who is accountable when a product misses its promise; responsibility should not disappear at the handoff.

The book suggests that a central team control schema evolution to protect existing consumers. The compatibility **mechanism** can be centralized in a registry without centralizing semantic ownership. The domain still owns product meaning and plans changes; federation enforces agreed version and compatibility constraints. Similarly, the platform can provision access through an API, while the data owner decides which use is appropriate under policy.

## 15. Trace one request across two different identity standards

Suppose Customer Support publishes a `customer-contact.v1` product. Fulfillment wants to use email to notify a customer about a delayed order. Customer Support receives principals in a group called `customer-care`; Fulfillment runs a service with identity `svc-fulfillment-prod`. We cannot assume those two strings mean the same thing just because they both appear in an access request.

| Step | Input and decision | State after the step |
| --- | --- | --- |
| Find the product | Fulfillment reads the catalog: Customer Support owns it, email is restricted, the allowed purpose is order-delay notification, and freshness/retention/lineage are published. | The consumer knows what it must request and from whom. |
| Submit a request | The service identity `svc-fulfillment-prod` requests the email field for purpose `late-order-notice`, production, relevant Fulfillment orders, and 30 days. | The request has a principal, purpose, scope, and expiry; access has not yet been granted. |
| Map the identity | The identity layer verifies the issuer/service account and maps it to Fulfillment domain and production-workload attributes. | The platform does not grant access based on a user-supplied string alone. |
| Evaluate policy | The cross-domain baseline requires an authenticated principal, purpose, classification, owner, audit, and expiry. The domain checks whether email is needed. | Only an eligible request proceeds to the owner; a missing attribute stops the flow. |
| Owner decides | Customer Support grants only the requested field/purpose, or denies it and suggests a `customer-contact-limited` product with a callback token. | The decision records a reason, approver, and expiry. |
| Provision access | The platform creates the minimum ACL/scope and delivers credentials through the approved secrets mechanism. | The consumer reads only the approved scope; access is audited. |
| Review or revoke | When the purpose ends or the contract changes, access expires or is revoked, and the catalog shows the current product/version and contact. | The consumer does not keep an old permission indefinitely. |

If Fulfillment’s identity provider has no trustworthy mapping to the attributes required by federation policy, the request must remain pending or be denied until an approved mapping exists. Do not fall back to granting access just because the service name looks familiar. If email is not needed for the delivery purpose, the owner can deny that field and offer a less sensitive derivative. Shared rules then preserve interoperability while each domain keeps authority over its product meaning, classification, and sharing decision.

## 16. Self-check: what should domains agree on without taking away domain authority?

Try answering before reading the reasoning: two domains use different identity providers and want a product with restricted fields. Does forcing both to migrate to one user database create federation? What happens if each domain can simply declare “the user is authorized” by itself?

**Reasoning:** the consumer identity must be authenticated and mapped to attributes that policy can evaluate; the product needs an owner, classification, lineage, and allowed use; the domain owner needs a way to approve or deny according to its responsibilities; and the platform must enforce and audit the decision. The shared agreement belongs at the boundary—in the claims, purpose, decision, and evidence—not necessarily in each domain’s internal identity vendor or database.

A topic and schema are not enough. A catalog and a tag are not enough either. Governance supports safe sharing only when users can find the contract and understand metadata, request access through a known path, have policy enforced at the actual access point, trace transformations through lineage, and identify an accountable decision maker.

## 17. Sources and scope

The federated-governance, metadata, lineage, catalog, access-workflow, and role material is re-explained from *Streaming Data Mesh*, Chapter 5, PDF pp.103–117; PDF p.118 is blank. The Customer Support–Fulfillment example and all identities, policies, and measurements are teaching models, not a running system.

- [AsyncAPI Generator: CLI and template usage](https://www.asyncapi.com/docs/tools/generator/usage): checked how to generate HTML from an AsyncAPI document; pin and verify CLI/template versions in the project.
- [AsyncAPI CLI usage](https://www.asyncapi.com/docs/tools/cli/usage): checked the current `generate fromTemplate` syntax; the book’s `ag` command is an example from its tool/version context.
- [Apicurio Registry](https://www.apicur.io/registry/), [REST API artifact search](https://www.apicur.io/registry/docs/apicurio-registry/3.4.x/getting-started/assembly-managing-registry-artifacts-api.html), and [content/structure search](https://www.apicur.io/registry/docs/apicurio-registry/3.4.x/getting-started/assembly-configuring-content-search.html): checked current API-design/AsyncAPI support and search by metadata, content, or structure; Registry is not treated as a complete governance workflow.
- [OpenLineage: Job Type facet](https://openlineage.io/docs/spec/facets/job-facets/job-type/): checked BATCH/STREAMING/SERVICE and metadata emission patterns for long-running jobs on 2026-11-22.
- [OpenLineage: Object Model](https://openlineage.io/docs/spec/object-model/) and [Run Cycle](https://openlineage.io/docs/spec/run-cycle/): checked `RunEvent` against design-time `JobEvent`/`DatasetEvent` and job lifecycles on 2026-11-22.
- [Marquez project README](https://github.com/MarquezProject/marquez): checked the OpenLineage collection path, HTTP API, UI, and GraphQL beta status on 2026-11-22.
- [NIST SP 800-162 on ABAC](https://nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.800-162.pdf): checked subject, resource, action, and context attributes; ABAC is not equated with field-level authorization.
- [GDPR on EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/) and [the HIPAA Privacy Rule on HHS](https://www.hhs.gov/hipaa/for-professionals/privacy/index.html): confirmed that these are different regulatory scopes; this note does not replace applicability analysis, policy work, or legal advice.

Product names, APIs, integrations, and workflows in the book may differ from the deployed versions. Check the documentation for the repository’s versions; do not treat a tag, schema, or catalog page alone as proof that data is protected or a policy has been followed.

---
title: "Workflows Through Resources and Actions"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "workflow"]
description: "Design multi-step API workflows with resources, actions, progress state, and clear retry, cancellation, and compensation boundaries."
updated: 2026-11-22
translationKey: "go/api-hypermedia-workflows-and-progress"
---

In [Hypermedia Clients and Runtime Validation](/en/notes/go/api-hypermedia-clients-and-runtime-validation/), we followed a client as it discovered an action published on a resource. This article widens the view: what happens when a use case crosses several resources, services, and minutes of waiting?

We will follow an order that must reserve inventory before requesting payment. This workflow helps us distinguish business data, a user-editable draft, accepted background work, and the resource that reports its progress. Once those roles are clear, a client can resume after losing its connection without pretending that a cancel action reversed every side effect.

Chapter 7 of the Cookbook moves from common interaction patterns — navigation, work in progress, and forms — to composing steps into a workflow, then to optimization and management. Read it as four complementary layers: patterns for individual operations, a description of the overall flow, ways to keep work moving, and ways to observe and coordinate work across services.

## 1. Design the whole use case, not just each endpoint

An endpoint can have a clear request and response while the overall journey still forces the client to repeat calls, join data, or guess what comes next. Start with what the user wants to complete, then map the exchanges: where they begin, what data they already have, when they must wait, whether they may return later, and which errors must be fixed before proceeding.

Design the flow after understanding its operations and data. Remove repeated reads and avoid making the client reproduce rules only the server understands, but do not combine unrelated concepts into one oversized endpoint. A good flow helps the caller complete the right task with fewer unnecessary steps while keeping every operation’s purpose explainable.

If the interface needs to let a user choose a flexible order, the API can provide valid choices at each step instead of forcing one fixed path. Conversely, when order is required to protect the business rule, the contract must express it and the server must check the current state again when it receives an action.

Recipe 5.4 in *RESTful Web API Patterns and Practices Cookbook* gives another example: onboarding may need to exchange data with a user service, customer relations, and sales. The consumer can perform one meaningful action such as <code>sendOnboardingData</code>; the API coordinates the internal operations instead of making the client call every dependency. This is why a workflow should be designed from the use case down to its implementation steps. An external action need not match one internal function; see [designing hypermedia actions](/en/notes/go/api-hypermedia-vocabularies-and-affordances/).

The next part of Recipe 5.4 shows how an action such as <code>declineContract</code> can record a decline log, update the customer, contract, sales representative, and reviewer, then send information to an external credit agency. These are six coordinated effects behind one public intent; that does not make them one transaction. The book explicitly says the example does not handle errors or failed updates and points to the workflow discussion in Chapter 7. If a third service fails after two places were updated, the contract needs to say what was accepted, how to check status, when a retry is safe, and whether a compensating action is available. Do not return success as if every system had converged unless that is actually guaranteed.

For a longer data-entry journey, the book suggests Recipe 7.10: keep the in-progress information in a WIP and submit it when complete. A draft can be edited before submission; an accepted workflow needs its own progress and recovery rules. This is an interaction-lifecycle choice, not a solution to cross-service atomicity.

Putting several steps behind one action does not create a distributed transaction or guarantee that every step succeeds. If the flow can take time or an individual service can fail, publish its state, continuation options, and recovery rules in the contract.

## 2. Five resources answer five different questions

In a long-running workflow, one object is often forced to carry too many meanings. Separate the roles by the question a client or service needs to answer:

| Resource | What it describes | Order example |
| --- | --- | --- |
| **Order** | The business data being created | Items, customer, delivery address |
| **WIP / draft** | What the user has entered and what remains before confirmation | Checkout awaiting submission |
| **Job / workflow** | Which work was requested and where its execution stands | An accepted checkout workflow |
| **Shared state** | Business data tasks must read or update under a common contract | Reservation and payment attempt references |
| **Progress** | A snapshot of the job and task states | Inventory is reserved; payment is being reconciled |

Shared state and progress are not two names for the same JSON. Shared state carries the data the workflow needs; progress tells an observer where it is. A WIP is not yet work accepted for execution. The final order is also distinct from the job coordinating its creation or update.

## 3. Begin with one concrete order

Suppose a customer confirms order `ORD-247` with two items. The API must reserve inventory, authorize payment with a provider, and then confirm the order. Each step may take time, fail independently, or have an unknown outcome when a connection breaks.

The flow’s minimum input is the order identity and the intent to check out. After accepting the request, the server creates an identity for the workflow and for each side-effecting operation. For example:

| Identity | Role | Why it must be stable |
| --- | --- | --- |
| `ORD-247` | The business resource | The client and workflow steps can refer to the same order |
| `job-8f2` | One checkout workflow run | The client can read progress or address the workflow |
| `reserve-247-a1` | One inventory reservation request | Use it to look up the request; duplicate prevention requires an idempotency guarantee in the contract |
| `pay-247-a1` | One payment authorization attempt | Use it to look up the result; replay is safe only if the provider contract allows it |

These are example identities, not required header names or resource shapes. The API must define their uniqueness scopes, retention, what request payload belongs to an identity, and what happens if the same identity is reused with different content.

## 4. Let the client follow current actions instead of inventing the path

Hypermedia lets a representation publish the links and actions that make sense in its current state. The client reads a resource and decides which actions it understands; after sending a request, it reads the new representation and discovers the next step. A draft order might expose `submit-checkout`; after a job is created, its representation might expose `progress`, `cancel`, or `refresh`.

The names and media types in this article are API-specific contracts. They are not vocabulary or actions standardized by HTTP. A client should automatically run only actions whose meaning its application understands, and the server must still validate authorization, state, version, and input when the request arrives. A published link is a discovery hint, not a promise that business conditions will remain unchanged.

Link relations should have consistent meanings; an action should describe its method, input format, and required fields. Do not construct a URL from an ID when the API already supplies a target. At the same time, validate origins, TLS, redirects, and credentials under the client’s security policy. See [Vocabularies and Affordances](/en/notes/go/api-hypermedia-vocabularies-and-affordances/) and [how clients safely read actions](/en/notes/go/api-hypermedia-clients-and-runtime-validation/).

## 5. A job, its tasks, and progress are not an event history

A job represents a request to run a workflow; a task is a meaningful step in that job; progress is a representation of its current state. For example, `job-8f2` may have `reserve-inventory`, `authorize-payment`, and `confirm-order` tasks.

Progress should contain an identity, overall state, current or most recent task, update time, permitted next links, and enough information for the caller to act. Do not turn this response into a trace dump or an unbounded log store. Logs, traces, and audit trails have different purposes, retention, and access rules; link to a controlled observability mechanism if they are needed.

Progress can change between reads. Clients need to know how stale it may be, when to read again, whether caching is allowed, and when the identity expires. The aggregate state should not hide the differences between a failed task, a retrying task, and a side effect whose outcome is unknown.

Recipe 7.1 also proposes a request-correlation convention: `correlation-id` identifies the job, while `request-id` identifies a task within it. If you adopt headers like these, include the relevant identity on both requests and responses so logs and downstream services can associate them with the same run. These are names from the Cookbook pattern, not standard HTTP headers; an organization must agree on their names, uniqueness scope, generation, and retention.

## 6. Describe a workflow with code, a DSL, or a declarative document?

No workflow description style fits every team. The Cookbook presents three approaches; these are the author’s architectural choices, not API standards:

| Description style | Fits when | Trade-off |
| --- | --- | --- |
| Orchestrator service code | There are few stable flows with rich logic | Real language is expressive, but flow changes often require a release; copied flows can drift |
| Constrained DSL | Many flows repeat or vary by customer configuration | Separates description from the engine and can limit capabilities; adds a language to design, validate, version, and support |
| Declarative document | Services follow a shared task protocol and workflows mainly compose steps | Separates description from code; arbitrary branches can turn the document into a hard-to-control programming language |

Choose based on who owns the flow, how often it changes, how much customization it needs, and how it can be validated before execution. Do not build a DSL merely because “workflows should be flexible”; a small set of use cases is often easier to understand as versioned, tested code.

### For a simple flow: orchestrate with source code

Recipe 7.3 in the Cookbook puts orchestration code behind a stable interface. Its employee-onboarding example collects input once, then calls independent services for personal-data verification, a background check, insurance, and salary. Those calls can run in parallel when they do not depend on one another; if step B needs step A’s result, represent them as ordered tasks instead of putting the entire group in `Promise.all`.

The client still works with one contract: read the jobs collection to get a form, submit it, receive `202 Accepted` with a `pending` job and a link to refresh/check its status. The internal code can replace a service or algorithm without changing that contract. The trade-off is that a workflow change may require design, code, tests, and a deployment; separately coded flows can become one-off solutions that are hard to reuse. Some tasks may already have succeeded when another fails, so record each step and define compensation; a rejected promise does not reverse completed calls.

### For many configurable flows: use a constrained DSL

Recipe 7.4 turns to a DSL when workflows multiply, need customization, or changing code and deploying for every variation becomes slow. The Cookbook’s Hyper-CLI example loads job configuration, reads shared state, invokes each service’s form, and writes the state back after the tasks run. Since the DSL knows how to send HTTP/forms and map properties, a workflow author does not have to rebuild those transport details in every script. The flow can vary by configuration while service contracts remain stable.

A constrained DSL can be safer and easier to validate than a full programming language because it permits only defined actions; developers accustomed to general-purpose languages may find that restrictive. Shell scripts and tools such as `curl` or `jq` are more flexible, but authors must handle more HTTP and parsing details themselves and can accidentally create a powerful, harder-to-control program. Choose based on workflow count, customization, operational skill, and the speed needed to try, test, and deploy changes; a DSL has costs and does not remove inter-service failure handling.

Ordinary code usually describes **how** to proceed: call this step, check that condition, then move to the next step. A declarative document can describe **what must be achieved** and which tasks may participate, leaving the engine to choose how to execute them. Each service can keep its internal language and code structure private. But when the document starts to contain arbitrary branches and expressions, it is becoming a programming language; it then needs limits and versioning like a DSL.

### A declarative document carries the job and task contract

Recipe 7.5 uses HTML to illustrate a workflow document, but the important part is the information it carries, not the HTML tags. A job has an identity, status, creation/update times, a time limit, a description, and links to shared state, progress, and actions. Each task has its own identity, status, timestamps, limit, description, and links to its resource and actions.

| Document part | Typical data and actions | Question it answers |
| --- | --- | --- |
| Job | `jobID`, `jobStatus`, creation/update times, `jobMaxTTL`, description; links to shared state/progress, success/failure, continue/restart/cancel | Which workflow is running, what state is it in, and what can the caller do to the whole job? |
| Task | `taskID`, `taskStatus`, timestamps, `taskMaxTTL`, description; links to start/re-run/compensate/cancel and task data | Which step is running, what happened to it, and which action applies to that step? |

The book’s example has a `working` job with a 300-second maximum and a `Compute Taxes` task marked `completed`, while `Schedule Shipping` is still `pending`; each task can have a 60-second limit. The client does not have to infer state from link order or queue names: it reads the published metadata and actions. The declarative document describes work and available capabilities; it is neither an event-by-event log nor a script with an arbitrary execution sequence.

The Cookbook says the document can be exchanged as an HTTP resource or as a queue message. A message may fit when jobs are numerous, arrive in bursts, hit bottlenecks, or wait for long periods. That is a transport/implementation choice; it does not change the meaning of a job or task. The fields, relations, action names, and HTML representation are the author’s proposed contract, not HTTP-mandated vocabulary or format.

### RESTful JCL manages job records and task execution actions

Recipe 7.6 gathers these conventions into a RESTful Job Control Language (JCL): a vocabulary for creating, observing, and controlling jobs through resources and actions. In the figure, actions such as `doJobContinue`, `doJobRestart`, `doJobCancel`, `doTaskStart`, `doTaskRerun`, and `doTaskRollback` point to their own targets; the sample marks these actions idempotent. “Idempotent” here is a promise of the illustrated pattern. A real API still has to define repeat safety, authorization, state preconditions, and each action’s outcome.

The recipe assumes that tasks in one job can run in parallel. If the business requires step B to wait for A, do not hide that order in a declarative document that only describes the work; split the process into successive job documents or use code/a DSL that can state dependencies explicitly. Splitting jobs clarifies the boundary, but the engine must then carry identity/state and handle failures between jobs.

When it receives a job document, the example workflow engine returns `202 Accepted` while tasks run, then a `200` result or a `4xx/5xx` error. A completed job may be archived, and the applicable `jobSuccessURL` or `jobFailedURL` link is activated. The engine needs to handle job and task status/actions, monitor `jobMaxTTL` and `taskMaxTTL`, and request cancellation when a limit is exceeded. These rules must preserve outcomes that are unknown or have side effects already; a cancel action does not itself guarantee that an external effect was reversed.

JCL also separates execution actions from record-management actions: `jobList` lists jobs, `jobFilter` searches, `jobRead` reads one record, `jobCreate` creates, `jobUpdate` changes, and `jobRemove` deletes. In the book’s model, `jobItem` is usually the smallest resource that needs management. Add CRUD actions for individual tasks only when users truly need to edit them separately; each action adds permissions, state transitions, and failure cases to operate.

This is not a platform every system must build. The author notes that a general job-control engine is complex; existing tooling may be better when services run on one platform. The workflow-authoring service can also be separate from the execution engine so each evolves independently. Before adopting JCL, participating services still need the shared vocabulary and task contract; an orchestration layer cannot make incompatible services safe by itself.

Recipe 7.1 names five specific actions and assigns them to the right scope: each **task** has `Execute`, `Repeat`, and `Revert`; the whole **job** has `Continue` and `Rerun`. `Execute` performs the task; `Repeat` resubmits it idempotently; `Revert` requests reversal of its effects; `Continue` resumes a job where it stopped; and `Rerun` starts its tasks from the beginning. In this pattern, each action has a URL and a FORM describing its input. The Cookbook also recommends that services support the shared vocabulary even when an action changes nothing; for example, `Revert` on a task that never ran may complete as a no-op. These are workflow-contract semantics, not standard HTTP methods.

Recipe 7.7 starts from the same principle: each job can be associated with a progress resource for clients and operators to monitor the job and its tasks. The Cookbook often uses `jobID` as the resource identity and also as the `correlation-id`. This is a convention in the pattern, not an HTTP requirement; [Bulk Operations and Async Jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) explains status, polling, and callbacks in more detail.

Other parts of the chapter also use `Cancel`, `Restart`, or `success` in particular flows. Do not merge them into one mandatory action set or infer that `Cancel` reverses side effects. Define valid actions for each state, replay outcomes, authorization, and response state. `Repeat` is safe only when its effects are idempotent; `Revert` may fail or compensate only partially; `Continue` needs sufficient state; and `Rerun` risks sending every side effect again. The author warns that a general-purpose workflow engine is difficult to get right, so consider an existing engine if you need many branches or complex coordination instead of turning this small vocabulary into a custom runtime.

`Continue` is useful when a job stops midway — for example, while waiting for a person — so it can resume at the unfinished point instead of running everything again. `Rerun` solves a different case: the data/state was corrected and the tasks should run again from the beginning to produce a new result. If many jobs use the same task list but different data, the Cookbook suggests a job template populated from shared-state configuration. A template reduces repeated definitions, but its version and input/state still need validation before execution.

At the service-coordination level, distinguish three viewpoints. **Orchestration** puts the flow definition and execution in a coordinator; the path is often easier to inspect and monitor, but the coordinator becomes an important dependency and the flow can become tightly coupled to its engine. **Choreography** lets services react to their own interactions or events; steps need less knowledge of the whole flow, but aggregate state is harder to observe and a failed branch can be harder to trace. **Hypermedia workflow** describes jobs, tasks, data, and actions as documents/resources clients can inspect at runtime; this is the Cookbook author’s pattern for combining service autonomy with a visible process, not an HTTP standard or the right choice for every system.

Whether the implementation uses a coordinator, choreography, or an engine, the public API should expose only the job, progress, and actions a consumer needs to continue, wait, or handle the result. It does not need to reveal queues, worker names, or internal steps unless they are part of the contract. A workflow still needs a shared vocabulary and clear rules for ordering, tasks that may run in parallel, retries, cancellation, and compensation.

The Cookbook’s checkout example connects actions that calculate totals, apply tax, arrange payment, schedule shipping, and send confirmation. A step that depends on an earlier result must wait for it; independent steps should run in parallel only when their ordering and conditions are defined. This is a business dependency graph, not a fixed HTTP sequence every client must guess.

Each service remains an independent process and may use different storage, data models, or programming languages. They do not need to share one database schema; they need an agreed vocabulary and meaning for the exchanged contracts so each step knows what it receives, returns, and may do. The author’s hypermedia workflow expresses that process with job/task resources and actions available at runtime. The aim is to make the flow describable and observable while each service retains ownership of its data.

In the Cookbook example, the checkout job reads shared state from a URL, runs the shopping-cart checkout form, then calls the tax service; if tax calculation fails, the job calls `revertCheckout` to compensate for checkout. The results are written back to the same shared state. The author recommends a way to revert each write action and making Revert handle cases where the effect never happened — deleting an already-absent resource, for example, need not be an error. If a task fails or times out, the “Revert Them All” pattern marks the job invalid and invokes compensation for its tasks. This is the book’s pattern proposal; real compensation can fail, require reconciliation, or need human intervention, so record each outcome instead of treating one Revert call as an ACID rollback.

### Five challenges for a distributed workflow

The five challenges listed by the author are parts of one workflow contract. A system does not have to use one engine, but participating services need a shared understanding of state, actions, and outcomes:

| Challenge | What must be agreed | Why it matters |
| --- | --- | --- |
| Share state without imposing a shared data model | Which properties move between tasks, what they mean, and where they are updated | Services can keep different storage, internal models, and programming languages while still exchanging data |
| Constrain the workflow | The meaning and outcome of Execute, Repeat, Revert, Continue, or Rerun in each state | Actions with the same name but different replay behavior, permissions, or side effects make the flow unpredictable |
| Observe the workflow | Which job/task is running, what state is known, and which step needs attention | Operators need to find a stuck point and act on the right job instead of guessing from disconnected logs |
| Treat time as part of the flow | Expected duration, deadlines, or age limits for a job/task | A workflow may take minutes or hours; overruns need a clear decision to stop, continue, or reconcile |
| Handle workflow errors | Network and local error categories, which cases can be automated, and when a person must decide | A timeout can leave an unknown outcome; an automatic retry is not always safe |

The Cookbook uses `maxTTL` for the maximum time allocated to work and proposes canceling when the limit is exceeded. This is a design proposal in the book, not an HTTP rule or a guarantee that a cancellation command immediately stops every side effect. If a task has already sent a request to a provider, exceeding the deadline only tells us that the workflow exceeded its time budget; the external outcome may still be unknown. The system needs to retain an identity for reconciliation before deciding to retry, continue, or compensate.

A workflow also needs to be observable while it runs, not only after a failure. A dashboard can show the job, current task, most recent state, update time, and actions available to an operator. Continue, Restart, or Cancel should check authorization and record who acted; restart must not assume that every side effect can safely run again. When the system cannot infer a safe response, it should give a person enough context to decide instead of turning every error into an unbounded retry.

### Check your reasoning: a job expires during a payment timeout

Suppose the job sent attempt `pay-247-a1`, exceeded its deadline before receiving a response, and the provider may already have authorized the payment. Should the job be marked failed and rerun from the beginning?

**Answer.** Not yet. A deadline shows that the workflow exceeded its allowed duration; it does not prove the provider did not process the attempt. Keep the outcome unknown, look it up using `pay-247-a1`, and then decide whether to continue, cancel the remaining work, or compensate. The dashboard should expose that reconciliation is pending; if no reliable lookup exists, route the decision to an authorized person. Do not create a new payment attempt merely to make the unknown state disappear.

## 7. Shared state carries data into later steps

Tasks often need to pass data along: the reservation step returns a reservation ID, the payment step needs it, and the confirmation step needs both results. A workflow can pass output directly between tasks or store it in a shared-state resource that authorized steps can access.

Shared state should be a resource with a clear owner, schema, and update rules. Include only the values the workflow needs; do not copy an entire payment profile or secret token into a place every task can read. If updates may conflict, use an appropriate version, precondition, or compare-and-set mechanism. Idempotent writes must be designed; naming an action `update` does not make replay safe.

Services do not need to share one Go struct or read the same SQL tables to pass data. They can exchange a document using an agreed media type, with properties defined ahead of time by a shared profile or vocabulary. For example, the inventory step can return a `reservationId` and expiry time; the payment step needs to understand which reservation the ID refers to, when it becomes invalid, and how to check its state. The document format carries data; it does not explain the domain meaning by itself. See [how vocabularies and profiles give a representation shared meaning](/en/notes/go/api-hypermedia-vocabularies-and-affordances/).

That document can be submitted through a FORM affordance, or steps can read/write a shared addressable resource. If they use a shared resource, define its owner, who may read or update it, how to handle stale versions, and how to prevent tasks from overwriting each other’s state. The goal is to share the properties and exchange rules the workflow needs, not to make services use the same storage model.

Recipe 7.2 makes this a **separate HTTP resource** with a stable URL, often based on the job ID. The job gives that URL to its tasks so each service knows where to read and write state. The Cookbook shows publishing it through a `sharedState` link relation in the job representation or through an HTTP `Link` header; the document can also be preloaded with data before a job starts. That relation name belongs to the API vocabulary; the contract still has to define which document properties can be read or changed, who may do so, and how idempotent updates make retries safe.

In the book’s example, the checkout job reads state from the URL, passes the document to the shopping-cart and tax forms, then stores the changed document back at the same URL. Forms may use different representations or media types, but the services still need to agree on which properties are shared and what they mean. Since several tasks exchange data through this resource, include only what they need; authorize and validate fields by ownership instead of making it a JSON bag anyone can write.

The Cookbook calls the two shared operations `ReadState` and `WriteState`: a task reads the relevant properties from the resource before it runs, then writes back the properties a later task in the same job needs. An adapter can map document properties into a service’s FORM, so the service can add its own fields without requiring every consumer to know its internal model. These are workflow actions on the state resource; they do not replace business actions such as reserving inventory or calculating tax.

The pricing example in Recipe 7.2 preloads product IDs and current prices into shared state. A job iterates over each item, submits an absolute `updatedPrice` rather than a relative instruction such as “increase by 10%,” then saves the document with an idempotent PUT. A field that describes the desired result makes Repeat/Revert easier to define; a relative mutation can be applied more than once if a request is replayed. The Cookbook also stores `status` and `text` beside each item so a workflow can show whether it is pending, complete, or has a note. This metadata helps report progress, but the contract should still distinguish per-item state from overall job progress.

A simple name/value document may be enough for a small example, but when a workflow needs item identity, links, status, notes, or other metadata, represent shared state as a full HTTP resource rather than a blob with no semantics. Property names need agreed meanings; otherwise services can pass strings without knowing what they describe.

Shared state is not the progress resource. State holds business values tasks need to run; progress reports how far the job/tasks have gone and which actions still make sense. A job often needs both. When a job finishes, the state resource can be archived for reference or reconciliation under a defined retention policy; do not retain it forever merely because tasks used it. Keep a separate audit history if you need a change log. If a task needs a provider result after a timeout, store the reconciliation identity and verified result; do not mark success just because shared state exists.

```text
Checkout job
  READ sharedState FROM stateUrl
  EXECUTE shoppingCartService.checkOutForm WITH sharedState
  IF NOT OK: EXIT
  EXECUTE salesTaxService.applyTaxesForm WITH sharedState
  IF NOT OK: REVERT shoppingCartService.revertCheckoutForm WITH sharedState
  STORE sharedState TO stateUrl
  EXIT
```

This is an illustrative rendering of the Cookbook’s DSL, not standard syntax. The important ideas are that each step uses a service contract/action, state is passed explicitly through a URL, and a later failure may trigger compensation. In a real implementation, record each task outcome and treat Revert as compensation that can fail, not an atomic rollback.

### Separate request-acceptance time from work-execution time

An operation that takes minutes or hours should not keep an HTTP connection open until it finishes. A client, proxy, or server timeout can end the connection or request context; the caller then does not know whether the work completed. If it retries only because it did not receive a response, the server may repeat expensive work or a side effect. Create an operation/job resource so the HTTP call’s lifetime is separate from the work’s lifetime.

```http
POST /simulations
Content-Type: application/json

{"scenarioId":"winter-demand-17"}
```

```http
HTTP/1.1 202 Accepted
Location: /simulations/12345
Content-Type: application/json

{"id":"12345","status":"queued","statusUrl":"/simulations/12345"}
```

The caller then uses `GET /simulations/12345` to read the status and result. The book’s example uses `202 Accepted` with a `Location` pointing to a status resource. Under RFC 9110, `202` only says that the request has been accepted for processing; it does not say that the work will eventually succeed. The representation ought to describe the current status and point to a status monitor. `Location` is the contract choice in this example, not the only required header for every `202` response.

Polling lets the caller choose when to read and works when it cannot receive callbacks, but polling too often creates unnecessary requests and each read is only a snapshot at that time. The book suggests expressing the wait with `Retry-After`; if an API sends this header on a `200` response, document it as an application convention because RFC 9110 defines the field’s standard semantics for `503` responses and redirections. A callback can notify the caller when state changes; a preference such as `respond-async` can express a desire for asynchronous handling. Whichever approach is used, the operation resource remains the place to read status and results; a callback does not replace it.

### A callback is a notification, not a second status record

After receiving a callback, the consumer should authenticate the sender, durably record or inbox the notification, and acknowledge it quickly under the contract. The payload can carry a job ID, event ID, and link to results instead of repeating the full output; the consumer reads the operation resource to confirm the latest state. A callback can arrive late, be duplicated, or fail, so its contract needs an identity for deduplication, timeout/retry rules, and a recovery path. A lost notification must not make the job impossible to find.

The book distinguishes a callback tied to a consumer-initiated operation from a webhook reporting a provider event independent of a particular operation. Real-world documentation sometimes uses the terms interchangeably; state who initiates the request, which operation it belongs to, and whether the event can occur independently. OpenAPI places a callback inside its initiating operation and an independent webhook in the document-level `webhooks` map. See the [OpenAPI example](/en/notes/go/api-openapi-design-and-reusable-schemas/).

In the book’s banking-simulation example, the consumer registers a URL through a developer portal and the parties use mutual TLS; the callback carries a `com.banking.simulation.end` event with references to result resources instead of embedding the large result. These are choices in the example, not requirements that every callback use mTLS or CloudEvents. Whichever mechanism is chosen, restrict provider calls to an authenticated/authorized destination and do not treat an event notification as the complete result record.

## 8. Work-in-progress is a draft the user can still edit

A WIP is useful when someone needs to fill several steps, return later, share the work, or wait for information before final submission. It can hold entered data, missing fields, an expiry time, and actions such as continue, edit, share, cancel, or submit.

Do not equate WIP with a background job. Before submission, the user is still completing an intention; after a job is accepted, the server is responsible for executing under its contract. Separating the lifecycles prevents an API from running a side effect merely because a user saved one form step.

A WIP contract should define who may read or edit it, what happens when multiple people update it, when the draft expires, which data must be deleted, and what happens if it is submitted twice. Partial storage is allowed, but each field must still satisfy its own validity rules. “Incomplete” differs from “invalid.” See [bulk and async jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) for a deeper discussion of drafts, partial saves, and jobs.


Recipe 6.3 applies the same idea to a form with related entities: a person can save person/address data gradually in a WIP resource, then submit once the required information is ready. A large flat payload may work well for machine-to-machine use; a long form can be hard for a person to follow, so split it into steps that can be saved and resumed. Whether data arrives in one request or several, a draft is still work in progress; separate submission from the point where the service starts side effects. See *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.3, PDF pp.282–284.


### A WIP document can span many interactions

Recipe 7.10 treats WIP as a persistent work document: create it once, collect data over multiple requests, make it readable again, and submit it for processing only after the responsible person says the input is ready. This fits onboarding, application review, or work waiting on several parties. A person can have several WIP documents in flight at once.

The example’s actions are grouped by the user’s job: `listWIP`/`filterWIP` find documents; `createWIP` creates one; `readWIP`/`updateWIP` retrieve and change it; `cancelWIP` cancels it; `shareWIP` hands it to another person or system; `submitWIP` sends a completed document for review. Figure 7-6 also includes `doStatusWIP` as a status change separate from data updates. These are recipe vocabulary, not required endpoint names. Name operations and states for the API’s actual domain.

The onboarding example starts at `/onboarding/`, follows a link to the WIP list, and creates a document for an employee. That document links to steps such as employee, interviews, background, and contract; each step is a resource that updates the shared work document. The client need not be trapped in a linear wizard: it can enter the information already available, return later, or wait for a third party.

`shareWIP` is a decision about authority and responsibility, not merely another link. A system might change the owner, email the next person a link, or create a ticket/resource for another system and connect its result back to the WIP. The contract should say who may read or edit it, which data is shared, and when a transfer of responsibility takes effect. Linked work documents can form a human-led, multi-stage workflow; each stage still needs its own identity and state.

In Figure 7-6, the author labels write actions such as create/update/share/submit/cancel as idempotent and read/list actions as safe. Those labels belong to the proposed design; they do not create implementation guarantees. In particular, repeating `createWIP` is safe only if the contract has an identity or another way to recognize the earlier creation; repeating `submitWIP` should return the same outcome or a queryable state rather than start unintended duplicate processing. See the retry section below for stable-identity requirements.

Avoid making the form unpredictable through too many dependent fields. The recipe recommends accepting one or more inputs per update. Each supplied field must be valid, while `submitWIP` signals that the user has finished entering data and needs a review step. The system can queue processing afterward under a separate contract. Cancelling a WIP cancels the draft work; it does not compensate for a side effect that has already started.

### Keep WIP work manageable when several items remain open

A WIP may remain useful after completion or abandonment: the system can archive it rather than delete it immediately, then allow a new work item to start from earlier work if the product needs that. Archive, cancel, delete, and reuse are different transitions. Define which records remain visible, how long their data is kept, who may reopen them, and whether old data is copied. Recipe 7.14 returns to possible WIP reuse, but reuse is still a contract choice rather than default behavior.

A WIP list can be filtered by assignee, due date, or status to create a work inbox without downloading every record and classifying it in the client. Fields such as `assignedTo` and `dueDate` need consistent meanings and workload-aware indexing/limits. The list must also respect the caller’s permissions; knowing an identifier or link does not replace authorization on each read, update, share, or submit.

Figure 7-7 shows a multi-tab form: each tab presents a group of fields while saving changes to the same WIP. A machine client may prefer one document containing all data, while a human-facing interface may divide it into tabs or steps. These are two presentations of one lifecycle; the backend does not need a new resource for every tab. Split resources only when the data needs an independent identity, access policy, update contract, or lifecycle. For a long WIP list, navigation links should reflect the current page and state; see [pagination and list navigation](/en/notes/go/api-pagination-filtering-sorting-and-limits/).

## 9. Shared state, WIP, and progress have three lifecycles in one flow

Return to the order:

1. The customer edits WIP `checkout-draft-247`; no inventory has been reserved and no payment request has been sent.
2. The customer submits. The server validates the data, records the request, and responds under the API’s synchronous or asynchronous contract.
3. Job `job-8f2` is created; progress starts at `queued`.
4. The inventory task runs and writes `reservationId` to shared state `checkout-state-247`.
5. The payment task uses that reservation and attempt identity `pay-247-a1`.
6. When its conditions are met, the final task updates order `ORD-247`; progress reaches a terminal state.

WIP answers “what does the user still need to enter?” A job answers “which work did the server accept?” Shared state answers “what data do the steps need?” Progress answers “where is the work now?” If one response contains all four, ensure every field has a clear owner, access policy, and retention. Otherwise, separate resources make the contract easier to preserve.

## 10. Partial submission serves a shorter data-entry flow

Imagine a profile with three parts: personal details, an address, and a payment method. A user can save the address and move to another screen without submitting the entire unfinished profile. The API keeps what it has received, says what is still missing, and lets the user return later. This is **partial form submission**: collecting one business resource in pieces during a relatively short flow.

Saving a piece of data does not mean that final business processing has started. Each response should distinguish at least three cases: valid fields were saved; the draft is still incomplete; and a submitted value is invalid. `incomplete` is not invalid data. When the client sends the last part, the server must still check rules that only make sense across multiple fields, then perform an explicit transition from draft to confirmed resource.

Recipe 7.12 illustrates a set of actions for the form lifecycle:

| Action in the example | Role | Contract question to answer |
| --- | --- | --- |
| `partialSubmit` | Send and save the fields the user has entered | Does an omitted field mean unchanged, unknown, or cleared? |
| `refreshSubmit` | Retrieve the values currently stored | Does the response show missing fields and correctable errors? |
| `resetSubmit` | Clear the collected input and start again | Is previously saved data deleted immediately? |
| `cancelSubmit` | Stop the form and discard unfinished input | Does cancel only discard the draft, or undo any side effect too? |
| `finalSubmit` | Tell the client it is done and request final processing | What resource follows a successful transition, and which errors allow correction and resubmission? |

These are action names from the book’s pattern, not standardized HTTP methods or link relations. An API should describe which fields are updated, how clearing a value is represented, the draft state after each submission, and which errors can be corrected. If it uses `PATCH`, the patch format and error handling still need their own contract. Do not treat “safe” or “idempotent” labels in an illustration as automatic guarantees: evaluate each action’s semantics. HTTP defines `GET` as safe and primarily for retrieval; a search form may use it, while saving, resetting, or submitting data needs a write operation that fits the contract.

A machine client can send one field at a time and inspect validation after each request. This is manageable when fields are independent, but dependent fields — for example, a later choice that is valid only after an earlier one — make it hard for automation to know what to send next. Avoid unnecessary dependencies. The server must still validate the final submission; if `finalSubmit` finds a correctable error, the response should identify the field and reason so the client can fix it and continue.

Partial forms, WIP, and jobs address different moments: a form saves parts of one resource; a WIP holds a longer input process that may span several steps or people; a job exists only after the server accepts processing work. If processing after `finalSubmit` runs in the background, create or link a separate job instead of renaming the draft as a job.

## 11. Begin retry decisions with one question: might the previous request have succeeded?

A timeout does not prove the server never received a request. The client may lose the response after a provider reserved inventory or charged a payment. Before resending, distinguish a failure before the request left the client, a failure known to precede the side effect, a transient failure, and an unknown outcome.

Design each side-effecting operation with a stable identity, idempotency rules, and a retention period. If the result is unknown, look it up or reconcile using that identity; resend only under a safe policy. Retries need bounded attempts and time, jittered backoff, deadlines, and error classification. Do not retry a validation failure with the same input, or retry a struggling dependency forever.

`Prefer: wait` and `Prefer: respond-async` are preferences defined by RFC 7240; a server may ignore them. `202 Accepted` says only that a request was accepted while processing remains incomplete. It does not promise eventual execution. The API contract must define durable-acceptance conditions, a status resource, retention, and behavior for resubmitted requests. See also [idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) and [async jobs](/en/notes/go/api-bulk-operations-and-async-jobs/).

The Cookbook treats queued replay as one fallback after a dependency continues to fail despite retries or changing targets. But if the workflow has already reserved inventory or written data to another service, returning `202` can make the caller think one part is finished while the rest is waiting. The API must say whether the job was durably stored, where the caller can track it, whether completed side effects remain or are compensated, and whether a resubmission reuses the same identity.

## 12. Cancel, undo, and compensation have different scopes

- **Cancel** asks the system to stop work that has not crossed its execution or commit boundary. It does not erase completed changes.
- **Local undo** restores a state still controlled by one system, often requiring saved prior data and possibly a time limit.
- **Compensation** is a new business action intended to reduce or reverse the consequence of an earlier action. It can fail, be rejected, require retries, or create a different state instead of turning back time.

If inventory was reserved, the system may issue a release action. If a payment gateway authorized a charge, the system may void or refund it depending on the provider’s state and contract. These actions do not create an atomic transaction across services. Persist the outcome of each compensation, continue reconciliation while anything remains unknown, and report the actual state.

A client’s local undo changes only local client state. It cannot undo a side effect already performed by the server. Even a server action named `undo` only does what its contract and implementation promise; an action link’s name cannot create distributed rollback.

## 13. Follow the workflow through a payment timeout

Assume the API creates the job durably before returning `202`, the caller can GET progress, each side effect has a stable attempt identity, and the payment step supports lookup by attempt ID. These are this example’s contract, not guarantees supplied by the RFC.

| Time | Task / state | Known data | Safe next action |
| --- | --- | --- | --- |
| T0 | Job `queued` | `ORD-247`; no reservation | Read progress or wait for the next action |
| T1 | `reserve-inventory: succeeded` | `reservationId=res-991` | Store/read shared state and continue |
| T2 | `authorize-payment: unknown` | Request `pay-247-a1` was sent, then timed out | Look up the attempt; do not create another attempt yet |
| T3a | Provider confirms authorization | `paymentId=pay-801` | Do not charge again; continue order confirmation |
| T3b | Provider confirms no request was accepted | No payment exists | Retry with the same identity under the contract, or choose another safe action |
| T4 | Customer cancels after authorization | Payment side effect exists | Stop future work; attempt void/refund if allowed and track the compensation result |

If the client closes its page at T2, the job still needs an owner and lifecycle independent of the original HTTP request. When the client returns, it GETs progress and reads current state; it does not infer “failed” from having missed a response. If the API cannot safely look up or deduplicate the operation, it needs a reconciliation path and a visible `unknown` state.

## 14. State-watch is a client choice, not a server-defined job

Imagine a building service that knows the temperature, humidity, light state, and other data. A lighting app only needs light state; an environmental display needs temperature and humidity. If every response always includes the full state, clients receive unnecessary data and the service has a harder time serving callers with different needs.

**State-watch** lets the client choose which parts of state it wants to see in later interactions. The service publishes the fields that can be watched; the client selects a subset; subsequent responses can present those values. Here, “watch” describes a data choice in a workflow. It does not by itself create push notifications, a webhook, or an always-open subscription; notifications when state changes are a separate contract.

Recipe 7.13 presents four places to carry the selection:

| Carrier | Useful when | Trade-off to consider |
| --- | --- | --- |
| Query string | The selection is short and easy to share in a URL | URLs grow when many fields are selected; the selection may need repeating on several requests |
| `Prefer` header | The client wants to express a preference through a header mechanism | RFC 7240 defines a general mechanism; it does not define the meaning “watch these fields” by itself. A custom token needs documentation and behavior for unsupported preferences |
| Watch resource | The selection must persist across several requests | Avoids resending the list each time, but adds a resource, state, access control, and lifecycle to manage |
| Request body | The selection is complex or long | Easier to describe structurally than a query, but the method and semantics must fit; a body does not make a request safe, cacheable, or retryable by itself |

The author recommends a watch resource when the client needs to retain its choice across several steps. A minimal model has two parts:

| Component | Role |
| --- | --- |
| `watchListResource` | The catalog of fields or states the service lets clients watch |
| `watchResource` | The current selection for one client or workflow |
| Each watch element | May carry `watchElementID`, a URL, name, value, and tag under the API contract |
| Example actions | `doWatchCreate`, `doWatchUpdate`, `doWatchClear`, `goWatchList`, `goWatchResource` |

A typical interaction is: the client follows a `watch` link to read the catalog; chooses some fields; creates or updates a watch resource; then uses that selection while continuing to call the service. The client can change or clear the selection when it no longer needs it. These relations and actions belong to the book’s example vocabulary; they do not become HTTP standards automatically.

Recipe 7.13’s HTTP/Siren example makes the multi-request flow concrete:

1. `GET /building` returns the building representation with two links: `watchList` for available elements and `watchSelected` for this client’s current selection. The book shows these links in both a `Link` header and the response body.
2. The client `GET`s the `watchList`. Each element can provide an ID, URL, type, name, and location, such as a temperature sensor or thermostat on the third floor.
3. The client invokes `select-elements` on its `watchSelected` resource with `PUT`, sending the chosen IDs. A later `GET /building` can include the current state of those elements.
4. The client can read the selected resource directly, replace its list through `updateWatchList`, or clear it with `clearWatchList`. The book’s example sends a comma-separated string; another API can choose a different format as long as clients know how to produce and read it.

In this pattern, each API consumer has its own selection resource. The book’s example has the client generate an identity/URI for it, remember it, and send it back when needed; the service should return that URI in later responses so the client does not have to guess. This design has a cost: both sides must agree on ID and URI generation, resource lifetime, update behavior, and ownership. A hard-to-guess URI is not a credential; authorization for each selected field is still required.

A watch resource avoids repeating the selection but adds server-side state. The contract should define who owns and can read it, whether each field is sensitive, whether the selection expires, how many fields are allowed, and what happens when a field is no longer available. Authorization must apply to each returned value, not only to the resource containing the list. If a response only needs a few fields once, ordinary field selection may be enough; state-watch is more useful when the selection must persist across requests or workflow steps.

Do not confuse state-watch with a job. A job is work the server has accepted and tracks through its own progress; state-watch is the client’s choice of data to observe. Do not assume it is real-time either: polling, callbacks, or subscriptions need separate designs when a use case requires proactive updates.

## 15. A workflow proxy does not make an existing service safe

A workflow proxy can sit in front of a service that does not follow a task protocol and expose convenient actions. But the proxy cannot infer whether an existing operation is safe to repeat, reversible, or in a known state after a timeout.

Wrap an operation only when its owner confirms its semantics and there is a way to verify the result. Read-only operations are often easier to proxy; side-effecting operations need identity, reconciliation, retry policy, and designed compensation. A proxy adds a failure hop and another component to secure. Where possible, improve the original service contract or keep orchestration in a domain-aware use-case layer instead of pretending an adapter can supply missing guarantees.

### A proxy must define `Execute`, `Repeat`, and `Revert`

A workflow proxy wraps an old API with a task interface the workflow engine understands. In the Cookbook pattern, it needs actions corresponding to execution (`Execute`), safe repetition (`Repeat`), and undo (`Revert`), plus the ability to read/write shared state and forward correlation identifiers. This is an application contract; the action names do not create HTTP guarantees or make the target operation idempotent.

First ask whether the target service changes server-side data:

- For a read-only operation or a pure calculation, `Repeat` can often run again; `Revert` may have no meaning because there is no side effect to reverse.
- If the target writes data, the proxy must know exactly what happened and how to repeat it safely. `Revert` must reverse only the change created by that action, not erase a newer update from someone else.
- If the target already has actions with clear repeat/undo semantics, the proxy can delegate to them. Otherwise, implement that logic only when your team controls the target and understands its dependent side effects.

The danger is seeing one endpoint and assuming it reveals every change. The target may also update a ticket, business log, or other resource; a newer change or another service may appear later. Without control of the target, the proxy cannot prove that `Revert` restores the right state. The Cookbook therefore recommends proxying read-only services unless you control the state-changing target and have verified both `Repeat` and `Revert`.

#### Example: wrapping a VAT calculator

Assume `computeVAT` is an old service that only calculates a value. A `workflowVAT` proxy can read shared state, populate an `inputVATData` form, call `executeVATComputation`, and write the result back to shared state. `repeatVATComputation` reads the same data and recalculates; `RevertVATComputation` removes the result created by that calculation and writes shared state back to its pre-action state. For a pure calculator, “revert” only removes an intermediate result; do not describe it as reversing a tax entry already committed to a ledger.

Each request/response through the proxy should carry the job’s correlation ID and the task’s request ID so traces can be connected across the workflow engine, proxy, and target. Still, the proxy adds a service and network hop: it must now handle timeouts, disconnects, failures at either proxy or target, and an unknown outcome after one side has applied a side effect.

If the old service can be changed or replaced to follow the same workflow contract, that is often simpler than maintaining a heavy adapter. When replacement is not yet possible, a proxy can be a useful transition step for adopting workflow practices; treat it as an intentional migration path and define when it should be removed.

## 16. Related actions and common links need context

When a resource has many actions, related operations can be grouped into a separate resource. A list of common actions can also be optimized with a dedicated link. The Cookbook describes patterns such as related actions and most-recently-used links; these are ways to organize affordances, not mandatory hypermedia rules.

If recent actions are personalized, scope them to identity and authorization. A stale link must never bypass the server’s checks; every action still requires validation when called. For large lists or replayable queries, see [pagination, filtering, and sorting](/en/notes/go/api-pagination-filtering-sorting-and-limits/) and [caching and conditional requests](/en/notes/go/api-caching-conditional-requests-and-negotiation/).


### Move long action lists to a `related` resource

When a state has dozens of valid actions or forms, putting every link in every response grows the payload and makes the service rebuild the choices on each call. Recipe 7.8 proposes keeping essential links in the main response and adding a `rel="related"` link for a resource containing the remaining actions. The extra request is made only when a client needs the full list.

In the Collection+JSON example, the related resource can list `list`, `filter`, `create`, filters such as `needs-approval`, and a link back to `home`. Its contents may depend on available data, maintenance mode, client-application state, or caller identity; another read may return a different set. Clients should discover the target through the relation rather than construct its URL. The server still checks authorization, data, and state when an action is invoked.

A client can first look for `checkout` in the initial response; if it is absent, it follows `related` and looks again. Put this lookup in a helper so business screens do not need to know when another request is required. If the action is still absent, the interface follows its business rule instead of assuming a target will appear.

`related` is a registered link relation with the general meaning “identifies a related resource.” Using its target as an action list is application-contract semantics; the relation name alone defines no collection shape, pagination, or authorization. See the [IANA Link Relations registry](https://www.iana.org/assignments/link-relations/) and [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html).

### A WIP list also needs state-aware links

`listWIP` and `filterWIP` help a caller find records; the collection representation should show where the client can go next from its current page and state. Do not make the client guess that every page has `previous`, `next`, `submit`, or `cancel`. The [pagination note](/en/notes/go/api-pagination-filtering-sorting-and-limits/) explains `first`/`previous`/`next`/`last`, selecting an item, leaving a traversal, and returning to the root resource, together with their query-cost trade-offs.

### MRU: put a few recent links in the right context

`MRU` (*most recently used*) is a shortcut to resources or actions a consumer commonly opens in sequence. The point is not to put every option in each response: keep essential actions in the main representation, then include a few recent links so a client does not need to fetch `related` just to rediscover a familiar path. MRU links are a navigation aid, not a complete list or reliable evidence of the caller’s intent.

A service can keep a short URL history globally or per user. When a resource is used, record its link (optionally with a use count), cap the list, and discard older entries when it grows past the limit. The Cookbook suggests that three to five common links are often enough; this is an example, not a standard limit. Do not infer intent by retaining unrelated request headers or metadata. If tracking history is unnecessary, the response can still expose stable, useful links such as `home` or a collection.

A per-user list can fit callers with different roles, but filter it against current access rights and context before returning it. A link that was once valid can become unavailable when service state changes, and its presence grants no permission: the server still authenticates, authorizes, and checks state when the caller dereferences it or invokes an action. Minimize retained history and consider letting consumers turn MRU off or choose how many links to receive; a previously used link is not necessarily valid now.

If only a few links are returned, put them in the representation body using the API’s format. For a long list, the response can include one link to a separate MRU resource that the client fetches on demand; avoid putting the whole list into an HTTP header. The Cookbook uses the `mru` token in its example to illustrate this relation, but the current IANA registry does not list `mru` as a registered relation (checked on 22 November 2026). Do not present it as a standard relation. If used in a body format, define it in the API/profile contract. For an HTTP `Link` header under RFC 8288, an extension relation needs an absolute URI controlled by its definer, for example `rel="https://api.example.org/rels/mru"`. See [IANA Link Relations](https://www.iana.org/assignments/link-relations/) and [RFC 8288 §2.1.2](https://www.rfc-editor.org/rfc/rfc8288.html#section-2.1.2).

MRU should help clients find familiar actions without making them ignore current state. Use ordinary links in the response and let the client choose their presentation if needed; a recent list does not replace `related` when the full action set is needed, nor does it replace pagination or filtering contracts.

## 17. When a person needs to help, retain context while limiting data

A useful support report includes job/task identity, the last known step, any unknown outcome, a timestamp, and an actionable error. Support staff need to find progress, relevant shared state, and internal observability links under the right access policy.

Do not send every header, payment payload, token, or personal detail through email or chat alerts. Separate diagnostics from secrets, redact sensitive data, limit retention, and protect administrative links. A call-for-help path is an operational escape hatch; it does not replace clear state or reconciliation.

### Package an incident so the on-call person can act

A stalled workflow should not send only “job failed.” The recipient needs to know which workflow is running, which job/task has a problem, its current state, completed steps, relevant errors or traces, and links to progress and shared state. The Cookbook illustrates storing this information in a machine-readable incident record; the same record can also be rendered as a page for support staff.

```json
{
  "workflow": "checkout",
  "jobId": "job_8f31",
  "status": "blocked",
  "tasks": ["reserve-inventory: succeeded", "charge-payment: outcome-unknown"],
  "links": {
    "progress": "/jobs/job_8f31/progress",
    "sharedState": "/jobs/job_8f31/state",
    "errorReport": "/incidents/inc_24a"
  }
}
```

This is an application example, not a standard schema. When a problem cannot be handled automatically, the system can contact the responsible person through email, SMS, or another suitable channel; the workflow description should provide at least one reachable contact. The alert can attach a diagnostic package or link to the incident record. A link is often easier to revoke and protect than copies sent through multiple systems.

The incident page should let the on-call person inspect the current state before choosing to continue, restart, or cancel. Before restarting, check whether an earlier side effect has an unknown outcome; continuation must follow the workflow’s existing identity and deduplication rules. A code-defined workflow may also need to attach source locations or generated trace information so the person can find the relevant processing step.

Incident records are also material for improving the system: review recurring failures, steps that often need human intervention, and whether their causes were fixed. If the organization already has incident management, connect alerts and routing to it. A custom dashboard or operational toolkit can help, but it also makes the team responsible for maintaining a workflow-support platform.

## 18. The server can scale internally without changing the public contract

Queues and clusters can distribute tasks, but callers need not know a queue name, partition, or worker unless that is part of the contract. The API must say when a job is accepted, who owns its lifecycle, where progress can be read, what retry/cancel means, and how long results are retained.

Concurrency limits, quotas, timeouts, WIP size, and the number of open jobs matter when a service cannot process unlimited work. OWASP API4:2023 also identifies execution timeouts, upload size, operations per request, and third-party provider spending as limits that need appropriate bounds. Do not promise immediate progress if state is updated periodically; document freshness or a reasonable polling interval. A queue does not remove the need for idempotency, unknown-outcome tracking, or clear compensation boundaries.

The Cookbook treats queues and clusters as internal implementation choices: the public API can keep a stable address and job-follow-up contract. That lets a service change its worker count without requiring callers to know which machine owns a job. More workers do not automatically create more end-to-end capacity if the database or a downstream service has already reached its limit; scale for the capacity of the whole path and watch backlog age, not only machine count.

## 19. Answer the transfer question

**Can a client’s local undo reverse a server-side effect?** No. Undo in the client only changes local data, such as a form or current selection. It does not release inventory, cancel a payment authorization, or erase a request already processed by the server.

To change server state, the client must invoke an action published by the contract. That action may request cancellation of work not yet executed; compensating for a committed effect requires a separate domain action such as releasing a reservation or issuing a refund. Compensation may fail and needs its own tracked state. The client must GET the resource or progress to learn the result; it cannot infer successful rollback because a button disappeared from the interface.

### Chapter 14 Exercise 14.1: orders that need human review during business hours

Suppose Wood as a Service can validate an order only through human review during business hours. The API must distinguish “the request was received” from “the order was approved.” If the system durably stores requests immediately, one design is to return `202 Accepted` with a status resource in `awaiting_review`; then document states such as `approved`, `rejected`, or `needs_information`, and start fulfillment only after approval. The user can poll the resource or receive a callback if their server is reachable; the status resource remains the place to confirm the outcome.

If the product is not allowed to receive requests outside business hours—not merely unable to review them yet—do not return `202` and leave the request ambiguous. Publish intake hours, the next opening time, and retry behavior; if the server has not stored the work, do not imply it was queued. This is a reasoned proposal from the exercise, not the publisher’s official answer.

The Appendix 18 answer adds a check before building a human-review workflow: is a person actually needed? If the service already knows the wood type, dimensions, stock, and workload, it may be able to validate the order automatically. Keep an `awaiting_review` state only when a decision remains that the system cannot make under published rules. Therefore, `202` fits only when the request is accepted and durably stored; `503` should not be used to avoid validation the service can perform itself. This is a design point from the exercise, not a status-code rule for every API.

### Appendix 18 answer to Exercise 14.2: notify instead of polling continuously

The exercise describes a client repeatedly checking shipment status even though the service has rate limits. A rate limit protects provider resources, but it does not remove unnecessary requests or integration cost for the consumer. The answer suggests a webhook that notifies the consumer when shipment status changes. The consumer should still read the status resource to confirm the result and reconcile callbacks that may be delayed or repeated; a webhook should not become the sole source of state.

## 20. Review a workflow design

- Does every resource have an explainable role and owner?
- Can a WIP be edited before submission, with a job starting only when the request is accepted under its contract?
- Is progress a snapshot with clear freshness and retention, separate from shared business state and audit history?
- Do side-effecting tasks have identities for reconciliation and safe retry after timeouts?
- Can the client discover the actions available in the current state while the server still rechecks authorization and conditions?
- Where does cancellation take effect, and how are completed side effects retained and reported?
- Is compensation a new operation that can fail and has a trackable result?
- Can a client resume from a durable resource after reconnecting without repeating a side effect?
- Are status, retry, retention, access, quota, and support behavior documented?

## 21. Sources and scope

- RESTful Web API Patterns and Practices Cookbook, Chapter 7 §7.10 continuation, physical PDF pp.379–381 (R0379): WIP archival, assignee/due-date filtering, and the multi-tab form; these are design choices whose authorization, retention, and reuse rules need an explicit contract.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7 §7.11, physical PDF pp.382–386 (R0379): WIP list navigation is covered in detail in the [pagination note](/en/notes/go/api-pagination-filtering-sorting-and-limits/).
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipes 7.12–7.13, physical PDF pp.387–394 (R0387): partial form submission and client-selected state-watch; action/resource names are pattern vocabulary, not HTTP standards. Page 395 opens the detailed HTTP example and belongs to R0395.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.13, physical PDF pp.395–398 (R0395): the HTTP/Siren exchange, `watchList` and `watchSelected`, element catalog, select/update/clear actions, per-consumer URI, and the pattern’s fit for a small set of values a client must evaluate.

- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.9 and §7.10, physical PDF pp.371–378 (printed pp.347–354; R0371): bounded MRU links, service/user history, context and authorization filtering, in-body links or a separate MRU resource; a persistent WIP document, list/filter/create/read/update/cancel/share/submit actions, linked data-entry steps, handoff, and submission for review. `mru` is the book’s example token and was absent from the IANA registry on 22 November 2026; its use in an HTTP `Link` header must follow RFC 8288’s extension-relation rules.

- RESTful Web API Patterns and Practices Cookbook, Chapter 2, “Empowering Extensibility with Hypermedia Workflow,” physical PDF pp.70–76: checkout dependencies, independent service boundaries, orchestration/choreography, declarative workflow documents, shared state, agreed action semantics, runtime observation, time limits, and human escalation. The book’s `maxTTL` and workflow actions are proposals, not HTTP standards.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, *Hypermedia Workflow*, physical PDF pp.339–346 (R0339): the chapter’s pattern groups; task/job action scopes; `correlation-id`/`request-id`; checkout compensation; and the shared-state HTTP resource, URL/link, and distinction from progress.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipes 7.2–7.4, physical PDF pp.347–354 (R0347): preloading state, replayable item updates, mapping state into forms, simple source-code orchestration with a `202` job resource, parallel-call/error-handling limits, and Hyper-CLI DSL versus shell-script trade-offs. The Cookbook’s links/actions/vocabulary are author proposals and patterns, not HTTP standards.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipes 7.5–7.7, physical PDF pp.355–362 (printed pp.331–338; R0355): the declarative job/task document, actions and record management in RESTful JCL, the recipe’s parallel-execution assumption, TTL/archive, and the opening of its progress-resource pattern. The progress details are developed in [Bulk Operations and Async Jobs](/en/notes/go/api-bulk-operations-and-async-jobs/). This vocabulary is the author’s pattern, not an HTTP standard.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.8 and opening of Recipe 7.9, physical PDF pp.366–370 (printed pp.342–346; R0363): move related actions to a separate resource, vary actions with state/context, let clients discover an action through a fallback link, and balance compact responses against a complete set of choices. The registered `related` relation has a general meaning; an action-list representation still needs an API contract.
- [IANA Link Relations](https://www.iana.org/assignments/link-relations/) and [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): the link-relation registry and framework.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.3, physical PDF pp.282–284: an incremental WIP form can collect related entity data before a final submit; a large flattened payload may suit M2M better than human-facing forms.
- RESTful Web API Patterns and Practices Cookbook, Chapter 5, Recipe 5.16, PDF pp.256–261: queued replay is a client-coordinated fallback, especially when the request is part of a workflow with other side effects.
- RESTful Web API Patterns and Practices Cookbook, Chapter 5, Recipe 5.4, physical PDF pp.200–204: public action names and inputs can form a use-case boundary around internal functions; onboarding and `declineContract` can coordinate multiple services. The latter example does not specify error or partial-update handling and is not a distributed-transaction guarantee. Recipe 7.10 is the source pointer for a longer WIP flow.
- The Design of Web APIs, second edition, Chapter 10, *Designing user-friendly, interoperable operation flows*: evaluating the complete flow, removing repeated steps, and reducing client-side rules while preserving domain boundaries. Details on long-running work and 202 are developed in [Bulk Operations and Async Jobs](/en/notes/go/api-bulk-operations-and-async-jobs/).
- *The Design of Web APIs, Second Edition*, Chapter 14 §§14.7–14.7.4, physical PDF pp.391–394: the status resource, polling and progress, callbacks, the OpenAPI callback contract, and choosing a synchronous/asynchronous preference. Pages 392–394 were audited in R0392 and routed to W076, W080, W085, and W087.
- [RFC 9110 §15.3.3 — 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted): a request has been accepted but processing is incomplete; the initial response cannot report the final status of asynchronous work.
- [RFC 9110 §9.2.1 — Safe Methods](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.1): `GET` is defined as safe; state-changing operations need suitable write semantics.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html): `respond-async` and `wait` are preferences that a server may ignore.
- [RFC 8288 — Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): the HTTP link model; domain relations and actions still require an API vocabulary and contract.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/): execution timeouts, upload size, operations per request, and provider costs need appropriate limits.
- [Go package context](https://pkg.go.dev/context) and [net/http Request.Context](https://pkg.go.dev/net/http#Request.Context): request context lifecycle; background workers need a separately managed lifecycle.
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts): pass contexts explicitly and clarify goroutine lifetimes.
- [Idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) and [bulk, partial results, and async jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) go deeper into adjacent contracts.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.546 (printed p.508), Exercise 14.1: if the service can validate wood type, dimensions, inventory, and workload itself, reconsider whether mandatory human review is needed. Exercise 14.2 only begins on p.546; its solution belongs to the next block.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509), Exercise 14.2: replace repeated polls with a webhook for shipment changes; keep the status resource as the place to confirm the result.

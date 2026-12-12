---
title: "Serverless, FaaS, and Event Handlers"
category: "System Design"
tags: ["system-design", "serverless", "faas", "event-driven", "functions"]
description: "Follow an event from publication to an external side effect to understand FaaS, serverless, durable state, timeouts, retries, cold starts, and deployment boundaries."
updated: 2026-11-28
translationKey: "system-design/serverless-event-handlers-and-boundaries"
draft: false
---

A person has just created an account. The system needs to send a welcome email, may subscribe the person to a newsletter, and sometimes must wait for an employee to approve a permission before enabling it. If the signup request performs all of this work inline, its slowest action keeps the user waiting. If we split each action into a function, we must handle a different set of problems: an event may be delivered again, a function may time out after the mail provider accepted the request, and the system needs a durable way to know which work actually finished.

This note uses that signup flow to explain function-as-a-service (FaaS) and event-driven processing. We will separate the execution model from the operating model, choose useful function boundaries, and follow a timeout through a retry to see why the system still needs durable state and explicit retry rules.

You should know [API communication](/en/notes/network/api-communication/), [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/), and the [transactional outbox](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). When work involves queues, batches, or fan-in, the note on [work queues and batch DAGs](/en/notes/system-design/work-queues-batch-dags-and-coordination/) explains scheduling and coordination in more depth.

## 1. Running a function for an event does not make servers disappear

An application does not need to stay active to perform every task. A function can start when it receives a request, a new file, an event, or a scheduled trigger. A provider creates an execution environment, passes input to a handler, collects the result, and manages the environment’s lifecycle.

“Serverless” describes what the development team does not have to provision and manage at a low level. Computers, operating systems, and networks still run somewhere; a provider or another platform operates them. Serverless is therefore an operating model for a service, not a claim that the system has no compute.

## 2. Serverless and FaaS describe different things

**FaaS** (function-as-a-service) is a deployment model in which a handler is invoked to process one request or event. **Serverless** is broader: users consume a service without directly managing the servers beneath it. A managed database or container platform can have serverless characteristics without using an event-driven function model.

The reverse can also happen. A team can install an open-source FaaS platform on a cluster it operates itself. The execution model is still event-driven, but that team remains responsible for machines, patches, capacity, and availability. Evaluate the two questions separately: “How is this code invoked?” and “Who operates the compute and its capacity?”

## 3. What happens across one invocation

An invocation usually crosses these steps:

1. A trigger receives a request or event and decides to invoke the handler.
2. The runtime creates or selects a suitable execution environment.
3. The handler reads its input, calls the services it needs, and produces a result.
4. The platform or invoker receives a result, error, or timeout according to that trigger’s contract.
5. The environment may be reused, closed, or replaced with a new one.

With synchronous HTTP, the caller usually waits for a response. With an asynchronous event, the publisher may receive confirmation that an event entered a queue without knowing whether the handler completed the business operation. “The request was accepted,” “the function returned,” and “the business change was confirmed” are three different milestones. The design must say which milestone allows the next step to begin.

## 4. What FaaS removes from the development team’s work

A small function gives a team a focused operation to deploy without managing the entire web server or worker pool itself. The platform may create more environments as load grows, replace a failed one, and stop environments that are no longer needed. This reduces the infrastructure and capacity-planning work the application team handles directly.

A small unit also gives the team an easy-to-understand scaling point: “when a new image arrives, create a thumbnail.” The team can add a handler for one event type without changing every component that serves the main request. These are benefits to deployment speed and change boundaries. They do not prove that an event is processed once, state is durable, or functions run in the right order.

Some platforms still require a package or image, configuration, permissions, and a deployment pipeline. The model reduces how much infrastructure the team operates; it does not remove application build, release, security, and operations work.

## 5. Decoupling makes the whole system harder to observe

Independent functions often communicate only over the network. That makes them easier to deploy separately, but spreads one business flow across handlers, triggers, queues, and data stores. Seeing one function succeed is not enough to know whether a signup resulted in a delivered email; we need to correlate the calls that form the workflow.

For example, A calls B, B calls C, and C publishes an event that invokes A again. If the stopping condition never becomes true, one request can create an invocation loop. A per-invocation time limit does not necessarily stop a system-wide loop: short calls may continue to create new invocations and cost.

Each event should carry a stable workflow or correlation ID. A trace should show which function published an event, which function received it, which invocation retried, and which step completed. For workflows defined in configuration, validate for cycles before deployment. For valid feedback loops, use a stopping condition, an iteration limit, or a time/cost budget. Monitoring individual invocations does not replace end-to-end observability.

## 6. When a function is a useful unit

FaaS often fits work with clear input, a bounded runtime, scaling needs driven by requests or events, and no requirement to keep a process continuously running. Examples include normalizing a request, processing metadata for a new image, publishing a notification after a committed change, or running a small scheduled check.

Inspect the work around the handler as well. If every function calls a database, broker, email provider, and three other functions, network, connections, permissions, retries, and tracing may cost more than the computation. A small handler is useful when it has a clear responsibility and the failure boundary is valuable; splitting every few lines into a separate function does not automatically improve the design.

## 7. Long-running work needs a durable worker

Video transcoding, compressing gigabytes of logs, or processing a large batch may take longer than one invocation permits. Scheduling a function does not turn long computation into a durable worker; it only creates executions with time limits. If each execution cannot finish the work arriving before the next run, the backlog still grows. If the job must hold a process, memory, or local files for a long time, a short-lived function may be the wrong unit.

Limits vary by provider and trigger. Current AWS Lambda timeout configuration gives Event Functions a range of 1–1,800 seconds (30 minutes), with a 3-second default. Lambda Managed Instances have a separate exception: asynchronous invocations and event source mappings can be configured up to 5,400 seconds, except for Amazon MQ and Amazon DocumentDB. These are limits for AWS compute modes and triggers, not a universal FaaS contract. AWS also offers Durable Functions: a workflow execution can span multiple invocations, checkpoint between steps, pause and resume, and be configured for up to one year. This is a stateful AWS workflow capability, not one invocation running continuously for a year or a default property of FaaS. For work beyond the appropriate limit, use a longer-running worker or batch job, or a durable workflow that can split work and store checkpoints. The [batch DAG note](/en/notes/system-design/work-queues-batch-dags-and-coordination/) explains how to choose that boundary; the [Lambda programming model](https://docs.aws.amazon.com/lambda/latest/dg/foundation-progmodel.html) describes Durable Functions.

A scheduled trigger is still useful for time-based events, such as sending a reminder at 9 a.m. But polling a large list every few minutes to discover new items can repeat work, add load, and detect changes later than an event trigger would. Compare event triggers, queues, and schedules by latency, backlog, retry behavior, and how the system knows that all data has been processed.

## 8. Large datasets and initialization time

Suppose an API must query a large search index. A new function may need to load libraries, open connections, and load the index before it can answer its first request. If this initialization takes longer than the latency target, on-demand startup makes the delay visible to the user.

An initialized environment may be retained and reused for a later invocation. AWS calls the first invocation that requires environment preparation a cold start and a later reuse a warm start; initialization time can be billed as part of duration. A warm start is an optimization opportunity, not a durable storage location. The function may be moved to another environment or shut down at any time.

A large index might be partitioned, stored externally, and accessed as needed; or it might be served by a long-running process that keeps frequently used data in RAM. The right choice depends on latency, data size, requests per initialization, memory cost, and how the index is updated.

## 9. Scale-to-zero and the actual bill

Request-and-duration pricing is attractive when the service has little or no work most of the time. With sparse traffic, the team avoids paying for CPU that is always waiting. Under steady load, however, invocation count and runtime may grow with request volume; a continuously running service or container may be cheaper under the actual prices—or it may not. Measure a real workload instead of inferring the answer from the word “serverless.”

Compute for the handler is only one part of the cost. Count requests, duration, memory/CPU, initialization, network/data transfer, queues, databases, logs, retries, reserved/provisioned capacity, and operating effort. Scale-to-zero can reduce idle compute under a particular billing model, but it does not make databases, storage, queues, logs, or reserved capacity free; the next request may also pay cold-start latency.

AWS pricing depends on the Lambda compute mode. Event Functions are billed by requests and execution duration, with separate charges for options such as provisioned concurrency. Managed Instances add request charges, EC2 instance pricing, and a management fee; they still run Lambda Event Functions but use a different compute-billing model. Lambda Web Functions charge for requests, active CPU time, and execution-environment memory. Durable Functions also charge for durable operations and data written and retained; on-demand compute pauses during waits, but state/operation charges and resumed invocations still count. These are product-specific models: compare the current mode, region, configuration, and workload before deciding.

## 10. Choose a deployment boundary

A function may be a tiny handler or a processor with several branches. The question is not “as small as possible,” but which unit can be changed, tested, authorized, observed, and recovered independently at a reasonable cost.

| Packaging choice | Often fits when | Costs to include |
| --- | --- | --- |
| Event-triggered function | Work is short, the trigger is clear, and traffic varies | Cold starts, invocation limits, trigger-specific retries, network hops |
| Long-running service/container | A process must stay ready, keep a working set in RAM, or handle steady traffic | Idle capacity, scaling, patching, and process operations |
| Worker/batch job | Work is long, data is large, or checkpoints and queues are needed | Scheduler, intermediate storage, backpressure, and retries |
| Durable workflow orchestrator | Steps branch, wait, use different failure policies, or must resume | Workflow state, retry/timeout/compensation policies, end-to-end tracing |

These choices can coexist. A function can receive an event and submit a long job to a worker; a service can publish an event for a secondary function; an orchestrator can coordinate multiple steps. There is no need to force every operation into the same runtime.

## 11. A decorator transforms a request or response

A function can sit between a caller and an existing API to add or transform data without changing the main handler. The book places a function before a REST API: it receives a request, adds defaults, and sends the normalized request to the API.

```mermaid
flowchart LR
  C[Caller] -->|request| D[Decorator function]
  D -->|normalized request| A[Main API]
  A -->|response| D
  D -->|possibly transformed response| C
```

This is a request/response transformation layer. Because it usually does not keep state, the function can be added later and scaled separately from the API. But each network hop adds latency, a timeout, and a failure point. If the transformation is tightly coupled to business logic or must always be released with the API, middleware in the same service may be easier to operate.

## 12. Add defaults without hiding the contract

The book’s defaulting example receives a JSON object. If `name` has no value, it generates a random name; if `color` has no value, it sets it to `blue`; then it calls the API. The useful model is to separate three steps: read the request, normalize fields, and call the main service.

The book implements the example with Kubeless on Kubernetes and Python 2.7. The code still illustrates a decorator boundary, but the official Kubeless repository is now archived and read-only; its commands are historical, not current deployment instructions. Keep the design idea and translate it to a supported platform and runtime.

In a real API, “field omitted,” `null`, and `false` may have three meanings. The book’s example treats both an omitted field and `null` as needing a default. For example, `marketingConsent` must remain `false` when a person explicitly declines; the function must not turn it into `true` because it confused a default with an absent value.

A random value also needs the right boundary. If the function generates a random name and times out before returning, a retry may generate a different one. If downstream work must use the same value across attempts, put it in durable input or derive it from a stable identity. A default is not just syntactic convenience; it can change the contract and the business result.

## 13. A request expects a response; an event can be handled later

A request is often part of an interactive session: a user chooses an action and waits for a response before continuing. An event often records something that has happened, such as an account being created, a file uploaded, or a machine about to reboot. The system can handle the event after the original request has ended.

This is a difference in timing and meaning, not just protocol. A webhook can carry an event over HTTP; a queue can also carry a command. Ask whether the message requests an action or reports a fact, who owns the retry, and what the caller knows when it receives an acknowledgment.

An event should have a stable identity, a type/schema version, and enough data for the handler to decide what to do. If it contains only a link for the handler to fetch later, the source data may change before the handler runs. When correctness depends on a snapshot, include a version or the needed payload rather than silently treating a reference as immutable.

## 14. A two-factor event handler

The book separates sending an SMS code from the login request. After a password is accepted, the service emits a request to create a challenge. A handler generates or retrieves a code, records the challenge in the login service, and calls an SMS provider. The interface can display the code-entry page immediately instead of waiting for a slow SMS call. The user is still not fully logged in until the challenge is verified.

Splitting out the handler does not remove state. The authentication system must know which user and session own the challenge, which code is valid, whether it has been used, how many attempts have failed, and whether a retry is creating a new challenge. The book’s `random.randint` call illustrates the flow; it is not a production recipe for generating an authentication secret. A real code needs a suitable cryptographic random generator, must be tied to its challenge, expire, be accepted only once, limit attempts, avoid logging codes or sensitive data, and keep provider secrets outside the code. For out-of-band authentication, NIST requires completion within 10 minutes, accepts a secret only once, and requires rate limiting for short secrets; issuing a new secret must not reset the failed-attempt count.

SMS is a clear example of a slow external task, not a recommendation that SMS is the strongest authentication option. NIST SP 800-63B-4 says out-of-band authentication is not phishing-resistant; PSTN/SMS use is restricted in that guidance, alternatives should be available, and risk signals should be considered. Specific requirements depend on the system’s legal scope and assurance level.

## 15. An event pipeline differs from long-running services

An **event pipeline** can be pictured as a directed graph: nodes are functions or webhooks, and edges are HTTP or other network calls. The nodes do not share in-process memory; they can pass context or a reference used to look up durable data elsewhere. This separates runtime lifetimes and implementation languages, but the context is still a data contract: without the right version, identity, or access rights, a later node may read the wrong data or fail to read it.

The nodes can perform very different work: build code, analyze the result, wait for a person to approve a ticket, and then deploy. The final function does not need to run or keep memory while waiting for a reviewer; a new event triggers the next step when the ticket changes state.

```mermaid
flowchart LR
  S[Code pushed] --> B[Build]
  B -->|success| A[Analyze build]
  B -->|failure| X[Create bug and stop]
  A --> T[Create approval ticket]
  T -->|reviewer closes ticket| R[Deploy]
```

Microservices are usually long-running services that remain available for requests. An event pipeline focuses on discrete events that may arrive far apart and may include a human action. The approaches can coexist: a service can handle requests continuously while a function processes one event. Avoid making a multi-branch workflow with long waits manage its own state through a chain of calls if a durable orchestrator fits better.

In the book’s build example, a source-control push starts a build. A successful build creates a ticket for human approval; closing the ticket triggers deployment. A failed build creates a bug and ends the pipeline. Each state change triggers the next step, so no process needs to stay alive while the reviewer waits.

## 16. A signup flow must distinguish required actions

The book’s signup example gives the user-creation function a list of **required** actions, such as sending a welcome email, and **optional** actions, such as subscribing to a mailing list. The user-creation function need not know how to send mail or update the mailing list; each task sits behind its own webhook/function. When a user is created, the function calls each required handler; it calls an optional handler only if the input requests it.

```mermaid
flowchart LR
  U[Create account] --> C[User-creation function]
  C -->|required webhook| W[Welcome email handler]
  C -->|optional, if requested| M[Newsletter handler]
```

This separation lets a team add actions without placing every detail in the user-creation server. But “required” and “optional” need concrete outcomes. If email is required before the signup response succeeds, does an email failure roll back the user? Usually the user has already committed, and a business rollback does not happen automatically. If an optional handler fails, is its event dropped or retried? Who tracks incomplete work?

Each handler in the example performs one small task. FaaS makes it easier to host these small pieces without operating three always-running services just to send email, subscribe to a mailing list, and accept future actions. But a separate function still adds a network hop, access policy, logs, and deployment path. If those boundaries do not enable independent change, modules inside one service may be simpler. Pass only the data a handler needs, especially when the context contains email addresses or other personal information.

In the example code, required handlers are called in sequence; an optional handler runs only when the corresponding value in `context.json` is not `None`. So an absent field, `null`, and `false` need not mean the same thing. For example, `newsletterConsent: false` should mean that the user declined and must never trigger a subscription. The input contract must say which fields may be omitted and which require an explicit presence check.

The code only shows webhooks being called; it does not define a queue, durable retries, rollback, or how to track completion. Calling the pattern an “event pipeline” does not prove that each handler runs asynchronously. Check whether an invocation waits for a response or only publishes an event, and identify which component owns retries and unfinished work.

Record the user creation and its event in one local transaction with an outbox, then let consumers handle it using the event identity. A required action can be tracked as `pending` until the completion condition is met; an optional action can run independently but still needs retry or dead-letter handling if it is not safe to discard. “The function returned HTTP 200” does not answer which business actions finished.

## 17. “Stateless” does not mean the system has no state

A function can hold variables in memory while one invocation runs. What it should not do is treat that local memory as durable state from an earlier invocation. An environment may be destroyed after the function returns, or reused with a global variable or `/tmp` file still present. Both behaviors depend on the platform lifecycle.

Use a reused environment to cache immutable libraries or reuse a connection when the product permits it. Do not use it as the source of truth for a login challenge, payment status, a newly created user, or a list of processed events. Put important state in a database, object store, queue, or workflow store and associate it with the necessary identity and retention period.

So “stateless function” means that an invocation can run in a fresh environment without relying on old memory for correctness; it does not mean that the whole system has no state. Moving durable state out makes handlers easier to replace and retry, but adds network latency, dependency failures, storage cost, and a consistency boundary to design.

## 18. A timeout after a side effect leaves an unknown result

Follow one welcome-email attempt. The service creates user `u-42` and event `evt-2048`. The handler has a five-second timeout; that number is an assumption for this example. Suppose the mail service accepts and sends the email at second four, but its response returns more than a second later:

| Time | What happens | What the handler knows |
| --- | --- | --- |
| 0s | Handler receives `evt-2048`, invocation `inv-A` | The email has not been sent |
| 3.8s | Provider accepts the send request and queues the email | Provider knows the request was accepted |
| 5s | Handler times out before receiving an acknowledgment | Handler does not know whether the email was sent |
| Later | An asynchronous trigger may retry the same event as invocation `inv-B` | The new invocation cannot read `inv-A`’s memory |

This is an unknown result. It does not mean “the provider did nothing” or “the email definitely arrived.” A timeout in the middle of a network call tells the caller only that no response arrived before its deadline.

## 19. A retry needs identity and an idempotency boundary

`evt-2048` is the business event identity; `inv-A` and `inv-B` identify separate attempts. A retry should process the same event identity with a new invocation. If the platform request ID is used as the idempotency key, a retry may receive a new key and evade deduplication.

The handler can call the provider with a key such as `evt-2048:welcome`. If the provider truly supports that key for the full retry window, a repeated request can return the same logical send result instead of sending a second email. The handler can then persist the result and acknowledge the event as complete.

If the provider has no deduplication support, a local `sent` record cannot close the gap by itself:

- Write `sent=true` before calling the provider: a crash between the write and call can lose the email while state says it was sent.
- Call the provider and then write `sent=true`: the provider may have sent the email, but a crash before the write can make a retry send it again.

This is why **exactly once** does not appear just because retries are enabled or a table is added. It requires an idempotency boundary at the system performing the side effect, a real shared transaction, or an explicitly weaker guarantee that allows repeats or loss. If an event originates in a database, an outbox keeps the intent to publish with the transaction; the outbox still does not put the email provider in that transaction. AWS Lambda Durable Functions makes this boundary explicit: an execution name can prevent duplicate execution starts, but steps still have at-least-once semantics and may run again if interrupted before a checkpoint completes. Business logic inside a step therefore still needs idempotency; event source mappings do not make the start idempotent by default. See the [Durable Functions idempotency documentation](https://docs.aws.amazon.com/lambda/latest/dg/durable-execution-idempotency.html), [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/), and the [outbox note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/).

For AWS Lambda asynchronous invocation, a timeout counts as a function error and may produce two additional retries by default; the documentation also warns that the same event may sometimes be delivered more than once even when the function returns no error. Synchronous triggers and event source mappings have their own retry, acknowledgment, and visibility rules. Check the actual trigger contract instead of applying one Lambda retry number to every function.

## 20. Follow one flow across many functions

At minimum, observe these identities and times:

| Data | What it helps answer |
| --- | --- |
| `workflow_id` or correlation ID | Which steps belong to one user operation? |
| `event_id` and type/schema version | Which logical event is being processed, and under which contract? |
| `invocation_id` / `attempt` | Which execution attempt is this for the same work? |
| Function name/version and trigger | Which code, configuration, and source invoked the handler? |
| Duration, timeout, retry, queue age | Is the flow slow at the function, dependency, or backlog? |
| External side-effect state | What durable evidence shows that an email, SMS, or update was accepted? |

Do not put an OTP, access token, secret, or sensitive content in logs just to make debugging easier. Alerts should detect stuck flows as well as errors: old events, increasing retries, required branches still pending, or an invocation loop. A dashboard that counts successful invocations can still miss that the user never received the final result.

## 21. Compare FaaS, services, batch workers, and orchestrators

| Question | Often points toward | Why |
| --- | --- | --- |
| Is one independent event doing a small transformation with variable traffic? | FaaS | Short handler and capacity that follows the trigger |
| Must a process remain ready or keep a working set in RAM? | Service/container | No need to restart a function for each idle period; stable process/capacity is available |
| Does a file/job take a long time, need partitioning, and need checkpoints? | Worker/batch | Room for longer execution, queues, retries, and intermediate output |
| Do steps branch, wait for a person, use different timeouts, or need to resume? | Durable workflow orchestrator | Workflow state and failure policy are explicit instead of hidden in a webhook chain |

This is a starting point, not a platform-selection law. Measure end-to-end latency, idle fraction, startup, concurrency, dependency cost, state volume, and the team’s operating model. A flow can start as a function and move one branch to a worker or service when real limits appear.

## 22. Check yourself: where does state live when the runtime is removed?

A customer signs up with event `evt-2048`. The handler sends a welcome email; the provider has accepted the request, but the function times out before its acknowledgment. The trigger delivers the same event to a new invocation. The provider does not support idempotency keys. What can we conclude?

**Answer:** A timeout alone cannot prove that the email was not sent. The new invocation has no memory of the old runtime, but it can read the event identity and any state stored durably. However, without provider deduplication, writing to the database before or after the call leaves a window for a lost or repeated side effect. The system must clarify the delivery contract, consider a provider that supports idempotency, record reconcilable state, and state an explicit guarantee if the uncertainty cannot be removed. “Stateless” does not remove state; it makes us place state at the right boundary.

## 23. Summary

- FaaS describes how a handler runs; serverless describes how much infrastructure its users manage. They are related but not synonymous.
- Functions fit small, triggered, time-bounded work. Long jobs, large in-memory datasets, or continuously active processes may fit workers or services better.
- Independent functions are easy to add and scale separately, but introduce network hops, external state, and harder end-to-end observation.
- A runtime may be reused, but it is not durable storage. Keep identity, progress, and business results in durable systems.
- A timeout after a side effect leaves an unknown result. Event retries can repeat the effect; exactly-once requires an appropriate idempotency boundary or transaction.
- Scale-to-zero reduces idle compute under a particular pricing model; it does not make cold starts, supporting services, or workflows free.

## 24. Further reading

- Tim Boring, *Designing Distributed Systems*, Chapter 8, “Functions and Event-Driven Processing,” print pp.81–91; physical PDF pp.96–106. Figure 8-1 is on physical PDF p.100. R0096 audits pp.96–103; R0104 audits pp.104–106; p.107 is blank and p.108 opens Chapter 9. The Kubeless and Python 2.7 commands are historical examples, not current deployment instructions.
- [Kubeless official repository](https://github.com/vmware-archive/kubeless) — checked 2026-11-07; archived read-only.
- [AWS Lambda: asynchronous invocation error and retry handling](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html) — checked 2026-11-28. Scope: asynchronous function invocation, not every trigger.
- [AWS Lambda: timeout configuration](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html) — checked 2026-11-28; limits vary by compute mode and invocation type.
- [AWS Lambda: execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html) — checked 2026-11-28; initialization, cold starts, warm reuse, and `/tmp`.
- [AWS Lambda: application design](https://docs.aws.amazon.com/lambda/latest/dg/concepts-application-design.html) — checked 2026-11-28; external state, idempotency, and workflow orchestration.
- [AWS Lambda pricing](https://aws.amazon.com/lambda/pricing/) and [Lambda Managed Instances](https://docs.aws.amazon.com/lambda/latest/dg/lambda-managed-instances.html) — checked 2026-11-28; pricing/options depend on compute mode, region, and configuration.
- [AWS Lambda: programming model and Durable Functions](https://docs.aws.amazon.com/lambda/latest/dg/foundation-progmodel.html) — checked 2026-11-28; checkpoint, wait/resume, and execution duration differ from an ordinary invocation.
- [AWS Lambda Durable Functions: idempotency](https://docs.aws.amazon.com/lambda/latest/dg/durable-execution-idempotency.html) — checked 2026-11-28; execution starts can be deduplicated by name, while steps still have at-least-once semantics by default.
- [NIST SP 800-63B-4: authenticator requirements](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/) — checked 2026-11-28; random generation, the 10-minute limit, one-time use, rate limiting, phishing resistance, and PSTN within NIST’s digital identity guidance scope.
- Related notes: [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/), the [outbox note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/), and [work queues and batch DAGs](/en/notes/system-design/work-queues-batch-dags-and-coordination/).

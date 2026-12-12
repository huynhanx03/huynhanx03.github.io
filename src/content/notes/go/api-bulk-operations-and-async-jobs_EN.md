---
title: "Bulk Operations and Asynchronous Jobs"
category: "Go"
tags: ["golang", "api-design", "bulk-operations", "async-jobs", "http"]
description: "Design APIs that process many items: partial outcomes, background jobs, progress, retries, and cancellation with clear semantics."
updated: 2026-11-27
translationKey: "go/api-bulk-operations-and-async-jobs"
---

A store needs to import several thousand products from a CSV file. Sending one request per row creates thousands of network round trips. Sending the whole file in one request and keeping the connection open until every row is processed can leave the client waiting for a long time or stranded after a disconnect. Returning “accepted” before the file or job has been stored durably can make the work disappear after a server restart.

A sound design answers two separate questions: **how many units of data does one request contain**, and **does the result finish within that request’s lifetime**? A bulk operation processes many items in one request. Asynchronous processing separates acceptance from completion. These choices often appear together, but they are not the same thing.

## 1. Bulk and async solve different problems

Bulk reduces the number of calls by grouping items into one operation: import 500 products, update a set of accounts, or delete several selected records. Async lets the API respond early when work takes a long time, needs retries, or must remain observable after the original connection is gone.

A small bulk request can be processed synchronously. A single expensive computation may need to run asynchronously even though it is not a bulk operation. A large file can also be accepted as an async job and processed internally in batches. Choose each dimension based on load, duration, and caller experience instead of assuming that “many rows always means 202.”

*Designing Web APIs* illustrates why these are separate dimensions with indexing an uploaded file: the request that accepts the file can finish while analysis and indexing run later. The same chapter describes a bulk endpoint as a way to combine like operations and reduce HTTP round trips. Its Slack example replaces separate invitations with one request containing a `channel` and a list of `users`. Fewer requests may let the server group work, but they do not guarantee fewer database operations, atomicity for the whole batch, or zero per-item cost. Batch limits, item-level failure rules, authorization for each object, and retry policy still matter, as the sections below explain.

At the time of publication, the authors name Amazon SQS, Google's task-queue service, and Celery as examples of tools for moving work out of the request. These are historical illustrations; choose based on durability, ordering, retries, operations, and the system's existing capabilities, then check the documentation for the version in use.

## 2. Choose the contract for item-level failures

In a batch, one invalid item does not automatically determine the outcome of the whole batch. Two common contracts are:

| Contract | What happens when one item is invalid | Suitable when |
| --- | --- | --- |
| All or nothing | No item is applied; the entire batch is rejected | Every item must be valid within a real transaction boundary |
| Per-item outcomes | Valid items are applied and invalid ones receive item-specific errors | Items are mostly independent and callers need to fix failures selectively |

Do not call a batch “atomic” just because it uses one endpoint. A transaction in one database can protect a local group of writes; it does not automatically include an object store, email, payment provider, or another service. When items are independent, partial outcomes often describe reality better than an unachievable rollback promise.

Consider a batch of 100 applications: 99 are valid, and one is missing required data. All-or-nothing rejects all 100; that makes sense if the group shares a business invariant or must commit as one unit. If each application is independent, rolling back 99 items because the 100th is invalid may force the caller to repeat most of the work. In that case, partial outcomes and an error attached to the relevant item are often easier to recover from. This is a business-contract choice, not an automatic consequence of combining requests.

Figure 13.12 in *The Design of Web APIs* illustrates grouping similar operations: a body can carry a list of items to create, ID/data pairs to update, or a set of IDs/filter for deletion. These are request shapes to choose by use case, not one universal bulk schema. For filter-based deletion, bound the scope and count before running it; an unexpectedly broad filter can turn a convenient operation into a mass deletion. Even if the result preserves input order, the client should match each outcome by a stable ID rather than treating an array index as identity.

For partial outcomes, a response can preserve request order and return a separate status, headers, and body for each item. If every item succeeds or fails together, one aggregate status and a result list may be simpler. `207 Multi-Status` belongs to WebDAV, whose standard format uses a WebDAV `multistatus` structure; it does not define a JSON schema for an ordinary bulk API. If an API returns item-level JSON, document its shape, statuses, and retry behavior in the contract instead of assuming that clients can infer its meaning from `207` alone.

For all-or-nothing behavior, the server can return one simple success result or an aggregate list of errors when the caller does not need each item's status and headers. But one HTTP request does not make multiple side effects a transaction. Promise rollback only when the system has the necessary transaction boundary; when other services or external side effects are involved, describe each outcome and the recovery path.

A successful response can also let the caller choose how much data it needs: no model, a minimal model, or a summary. `Prefer: return=minimal` is a preference registered by RFC 7240; tokens such as `model=none` or `model=summarized` should be treated as API-specific conventions unless standardized. The server can return `Preference-Applied` to say which preference it used. Do not remove error details needed to repair an item just because the caller requested a minimal success response.

## 3. Give each item a stable identity

An array position is not a reliable identity. A client may reorder a file or resubmit only part of it. Each item should carry a stable business key, such as a partner-managed SKU, or receive a server item ID when the job is accepted.

Results should identify which items were created, updated, skipped, or rejected. If the same product appears twice in a file, define the outcome: reject duplicates, let the later item replace the earlier one, or use the newest version. Do not let incidental worker scheduling decide the final data.

A request-level error—unreadable JSON or a file above the configured limit—is different from an error on a row that was parsed successfully. The first can reject the request before creating a job; the second may be recorded as the outcome for that item.

## 4. Separate shape validation from business validation

A schema can state that every item needs an SKU and that quantity must be a positive integer. Whether that SKU belongs to the current tenant or the product is still eligible for import depends on business state at processing time. These checks do not replace one another.

An API can validate the file and overall structure before accepting a job, then check business conditions per item in the worker. Or, when each row is independent, it can retain partial validation outcomes and continue with the others. The contract must say which errors reject the request, which become item outcomes, and when side effects begin.

## 5. Choose synchronous processing or a job

Synchronous processing fits when batch size is bounded, duration is predictable, and the client can receive the result within the timeouts of the network layers in use. If duration varies widely, external systems are involved, or the work must be monitored or resumed after the client leaves, a job resource is often easier to operate.

There is no universal row-count threshold. Choose limits based on body size, per-item cost, timeouts, memory, downstream capacity, and the service-level objective. A 500-item batch may be fine for small records but too large if each item calls three other systems.

## 6. The precise meaning of 202 Accepted

**202 Accepted** means the request has been accepted for processing, but processing is not complete. RFC 9110 says the work might not have started yet and might ultimately never be acted upon; HTTP has no facility to send the final status code of an asynchronous operation back in the original response.

So 202 does not, by itself, say that the file is processed, that the job will succeed, or that the server will definitely finish it. It is the status of the acceptance request. The API needs a separate contract for the job’s state and a URL or mechanism for the caller to read it.

## 7. Represent the work as a readable resource

After accepting a job, return an identifier and a way to inspect it, along with its initial state. For example:

~~~http
HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "jobId": "imp-8f2",
  "status": "queued",
  "statusUrl": "/v1/import-jobs/imp-8f2"
}
~~~

These field names and this format are an API-specific contract, not a required HTTP response body. The client follows **GET /v1/import-jobs/imp-8f2** to read the status. The job resource can report current state, item counts, last update time, and a link to results. It is a monitoring resource; the internal queue does not need to be exposed to clients.

Chapter 7 §7.7 of the Cookbook associates each job with a progress resource; `jobID` is often also the `correlation-id`, and the resource collects job and task metadata as they run. This is the recipe’s convention. The resource answers “where is the job now?”; it does not replace logs, traces, or an audit history. See [Workflow Through Resources and Actions](/en/notes/go/api-hypermedia-workflows-and-progress/) for how it connects to job actions.

The client can **poll** this URL at a reasonable interval; that is simple, but adds requests and may return a state that has already changed between reads. A callback lets the server notify the client without being asked repeatedly, but delivery can be delayed, duplicated, or fail. Keep the job resource as the authoritative place to read state, and use a callback to wake the client so it can read again. Authenticate callbacks and handle duplicates safely.

RFC 7240 also defines `Prefer: respond-async`, which lets the client express a preference for asynchronous processing, and `Prefer: wait=10`, which states how long the client expects to wait before the server may consider async processing. These are **preferences** the server may choose not to honor; they do not replace the operation contract or the meaning of 202. If the response does not make it obvious whether a preference was applied, `Preference-Applied` can identify the preferences used. OpenAPI can describe a callback associated with an operation, but that description does not itself provide reliable delivery.

## 8. Separate job state from item state

An overall job might move through **queued**, **running**, **succeeded**, **completed_with_errors**, **failed**, **cancel_requested**, and **canceled**. Define the valid transitions. For example, a job should move to **canceled** only after the worker has stopped accepting new items and recorded the outcomes already completed.

Each item has its own state, such as **pending**, **processing**, **succeeded**, **rejected**, **retrying**, or **failed**. A job may finish normally with a few rejected items; that differs from a worker crash that leaves the result of an external operation unknown. Keep that distinction in the aggregate state.

## 9. “Accepted” needs a durable boundary

Define what must be true before the API returns 202. If the server only starts an in-memory goroutine and responds, a process restart can lose the job. For work that must survive a restart, write a recoverable record—or send the work to a durable queue—before treating it as accepted under the API’s contract.

If the job record and queue message are written to separate places, one may succeed while the other fails. A transactional outbox, a queue as the source of truth, or a recoverable dispatch mechanism are options to consider. The Cookbook illustrates a queue between the HTTP interface and the service; a queue does not make writes across multiple systems atomic on its own.

The 202 response can also be lost after the job record commits. The caller cannot tell whether the server accepted it. Use the same request-identity/idempotency contract on a retry so it finds the existing job instead of creating a duplicate import. Publish the identity’s scope, payload fingerprint, and retention period; see the note on idempotency and concurrent updates.

### Queues and clusters distribute work; they do not replace durable acceptance

In the Cookbook model, the HTTP interface records a request and puts a message on a queue; a worker reads the backlog and performs the task later. The queue lets the handler respond before the work finishes. The book’s example uses `202 Accepted`, but that status says the request was accepted for processing, not that its task has completed. For an “accepted” promise to survive a restart, the job record or message must be stored durably before the API responds.

Make a message carry enough identity and information for another worker to continue, instead of pointing to state that exists only in one process’s memory. Shared state should have its own address and lifecycle; multiple workers can read what they need from that resource. This permits task distribution across a cluster, but redelivery can still repeat a message. Handlers and side effects therefore still need stable identity, duplicate detection, and a way to handle unknown outcomes.

The queue also adds waiting time. If a job reaches `jobMaxTTL` or a task reaches `taskMaxTTL` before a worker claims it, add processing capacity or adjust the limits to fit the contract and actual wait. Increasing TTL alone may only make callers wait longer; monitor the backlog and define what state the API publishes when a job waits too long.

A cluster can receive requests through one stable address or load balancer and distribute them to multiple processing engines. The Cookbook’s figure uses about 250 requests per second for one engine and 750 for three. These are example values showing scale-out, not a promise that adding machines always increases throughput linearly. Workers can read from the same queue and process independently when messages and shared state are designed for that model.

Cloud autoscaling can add machines during a spike, but setup and cost are not trivial. A local file queue such as a `/requests` directory can illustrate the idea, but each machine sees only its own files without shared storage and coordination; that does not by itself make a queue for a cluster. In production, measure backlog age and size, processing rate, worker errors, and the limits of dependent databases/services before deciding to scale.

## 10. The original request is not the worker’s lifetime

In Go, an incoming HTTP request’s context is canceled when the client’s connection closes, the request is canceled, or the handler returns. If a background worker keeps using that context, its work may be canceled as soon as the handler returns 202.

The request context is appropriate for reading the body and recording the job before responding. Once the work has been handed off durably, the worker needs a context tied to the worker or process lifecycle and its own per-step deadlines. A job cancellation endpoint persists a cancellation request; it cannot reach backward and change the context of a request that has already ended.

## 11. Put responsibilities in the right Go layer

The handler decodes HTTP, limits the body, calls a use case, and maps its result to a status and body. The use case owns batch rules, identity, job state, and the point at which the request counts as accepted. A repository stores the job, items, and outcomes. A worker coordinates processing, retries, and safe stopping points.

Request, item, and job structs hold data only. Do not put business validation, state transitions, queue lookups, or calls to other services on DTO or model methods. An interface should describe the operation the use case needs; avoid a generic framework when one small dependency states the requirement.

~~~go
import "context"

type ImportItem struct {
    ExternalID string
    Name       string
    PriceCents int64
}

type ImportRequest struct {
    Items []ImportItem
}

type JobAccepted struct {
    JobID     string
    Status    string
    StatusURL string
}

type ImportStarter interface {
    Start(ctx context.Context, requestKey string, input ImportRequest) (JobAccepted, error)
}
~~~

The structs above do not execute rules on their own. The handler reads the request key from the published contract and passes it, with the context, to the use case. The use case returns JobAccepted only after completing the write or handoff that the API defines as sufficient to accept the work. Serialization tags are omitted to keep this snippet focused on layer boundaries.

## 12. Process each item at a recoverable boundary

A worker should not hold thousands of items inside one long transaction unless that is necessary. Persist each group or item outcome before moving on. If the process stops, the system needs to know which items committed, which are pending, and which have an uncertain result.

A high-level sequence is:

1. Claim a job or batch through a recoverable mechanism.
2. Read unprocessed items in the order defined by the contract.
3. Check for a cancellation request before starting each new item.
4. Validate business rules and perform side effects using a stable identity.
5. Persist each item outcome and checkpoint; update job counts.
6. When no items remain, finish with the appropriate success, partial-error, or failure state.

A checkpoint does not prove that every external side effect succeeded. If the worker loses its connection after a provider performs an action but before the outcome is stored, that boundary needs idempotency or reconciliation.

## 13. Bound concurrency and define ordering

More workers can reduce latency, but they also increase pressure on databases, object storage, and external services. Set system-wide and, when needed, per-tenant or per-partner concurrency limits. If items depend on one another, parallel processing can change the result; ordering must be part of the contract or eliminated through data design.

Make goroutine exit points clear. When a worker is canceled or reaches a deadline, child operations must honor the context; a stop signal cannot interrupt I/O by itself. Run only independent items in bounded parallelism instead of creating one goroutine per file row.

## 14. Retry based on side effects, not only error codes

A network error or timeout does not prove that a downstream request had no side effect. Safe retries require an idempotent operation or a request identity that the downstream service understands. A job-level retry can run an already successful item again, so track item state and deduplicate using a stable key.

Retry only transient failures, with a bounded attempt count and time budget, delays between attempts, and a recorded final attempt. Invalid data usually needs the caller to fix it, not another try with the same input. Once the limit is reached, store the final error and move the item or job into a defined manual or dead-letter path.

Do not confuse “number of attempts” with “number of items.” One item may be attempted several times but should count as successful only once. Request-level idempotency prevents duplicate jobs; item-level idempotency prevents a worker from repeating an effect. Those are different boundaries.

### Recipe 7.16: choose bounded retries that fit the operation

A dropped connection tells the client that it did not receive a response; it does not tell the client whether the server created a side effect. So the first question is not “which status should we retry?” but “if the original request succeeded, will sending the same intent again cause the effect twice?” HTTP defines GET, PUT, and DELETE as idempotent by intended effect; POST does not have that guarantee by default. An endpoint can still implement a method incorrectly, so inspect what it actually changes. For a non-idempotent operation, use an identity/deduplication contract such as an idempotency key, or reliable evidence that the original request was never applied.

The recipe describes retry schedules with different trade-offs:

| Retry strategy | Delay pattern | When it can fit | Risk to control |
| --- | --- | --- | --- |
| Exponential backoff (EBO) | Increase the wait after each failure; the book illustrates a 2-second start, then 4 and 16 seconds. | Machine-to-machine work can wait longer to reduce pressure on a dependency. | Set a maximum total wait and attempt count. |
| Incremental backoff (IBO) | Increase the wait by configured values; the example uses 4, 8, then 16 seconds. | A schedule that operators can configure and predict. | The name and example do not fully specify every implementation’s formula; document the actual recurrence. |
| Regular interval retry (RIR) | Retry at a fixed interval, such as every 3 seconds. | A simple policy when traffic and worker counts are controlled. | Many instances on the same schedule can create synchronized load. |
| Immediate retry (IR) | Retry immediately, but only a few times. | A very brief interruption at a gateway or in a multi-node cluster. | Too many immediate attempts leave little time for the dependency to recover. |
| Randomized retry (RR) | Choose a random delay within a bounded range; the book’s example caps it at 15 seconds. | Break synchronization among clients or instances. | A request may wait longer than a failure that lasts only a few seconds. |

The book treats the initial response as one signal: a 4xx often means the request needs to change, while some 5xx responses or a lost connection may be temporary. That is the recipe’s heuristic, not a rule that “every 5xx should be retried”: 501, for example, means the functionality is not supported, while 503 describes temporary unavailability and can include `Retry-After`. Build an allowlist from the operation, error, and side-effect state; for a 429 or rate-limit signal, retry only according to the dependency’s contract. Do not resend an unchanged invalid payload just because the policy has attempts left.

Configure retries per service interface or workflow instead of applying an aggressive global policy. The recipe names fields such as `Method`, `Max-Retries`, `Max-Wait-Seconds`, `Starting-Value-Seconds`, and `Increment-Value-Seconds`. Define whether `Max-Retries` counts retries after the first request or total attempts; bound the wait, each attempt timeout, and the operation’s overall deadline. If a dependency returns `Retry-After`, include that delay in the budget instead of exceeding the deadline promised to the caller.

Sequential retries add their delays. In the book’s illustration, three sequential requests through a failing gateway, each with three attempts and up to 10 seconds of waiting per attempt, can add about 90 seconds of waiting alone; request execution time is additional. Parallel branches are usually bounded by the slowest branch, but they can still overload the dependency at the same time; the book’s example shows the maximum delay can still reach 30 seconds. For a human-facing interface, EBO may make the perceived wait too long; the Cookbook suggests IR to try quickly and stop sooner, but only a few times. A workflow-compliant service can use `JobMaxTTL`/`taskMaxTTL` for the overall budget; a timeout on each individual request is not a substitute for a job deadline.

When the retry budget is exhausted, report the final HTTP status and necessary request details according to the contract; expose only safe details, never tokens or sensitive data. Record enough attempt, status, and destination data in internal logs for diagnosis; do not put authorization headers, sensitive bodies, or internal logs into a consumer-facing progress resource. If logs show a dependency repeatedly triggering retries, repair the connection or replace the dependency instead of hiding the fault behind more attempts. A dense retry stream can also look like overload or denial-of-service behavior to the target.

HTTP defines when repeating a method is safe; the recipe’s EBO/IBO/RIR/IR/RR schedules are application or workflow policy. RFC 9110 also advises against automatically repeating a non-idempotent method without evidence that its semantics are safe or that the original request was not applied, and cautions against automatically retrying a retry that has already failed. Do not let the browser, SDK, gateway, worker, and job runner each retry without bounds: choose one owner for the policy and cap the total.

## 15. Cancellation requests stopping; it is not rollback

The client can request that a job stop through a dedicated action. The API can persist **cancel_requested** and return a URL or state for monitoring. The worker checks the signal at safe boundaries—such as before claiming the next batch—and moves the job to **canceled** after it has stopped.

If 400 items committed before cancellation was processed, cancellation does not delete those 400 changes. An item may already have succeeded at a payment provider even though the client saw a timeout. Report the completed count, remaining count, errors, and any result awaiting reconciliation. Offer undo or compensation only when the business domain defines a separate compensating operation; do not call it an atomic rollback.

Define the race with completion: if the job already finished, report that cancellation was too late and return the final result; if it is still running, cancellation remains pending. Repeated cancellation requests should have consistent results, but those semantics are part of the application contract.

### Recipe 7.17: reverse directly or delay the write?

Undo is a new operation that counteracts an earlier effect; it does not rewind a committed transaction. For simple CRUD in one service, the Cookbook suggests recording an action in durable storage, associating it with a `contextId`, and publishing an undo action that accepts that identity. Retain enough history to restore the prior state, define how long it remains valid, and require the caller to have permission for the underlying operation. Restoring a record after DELETE also requires retaining its old data; if the resource has since changed, a validator such as ETag/If-Match can prevent undo from erasing a newer update.

A second option is to postpone the write: schedule the operation for a short time in the future, then expose an action that cancels the schedule before the side effect is committed. The book’s example updates customer, order, and product records after five seconds; `cancelUpdate` clears the pending timeout. This is “stop it before it runs,” not rollback after commit. In production, persist the scheduled operation so a process restart cannot lose it or run it twice; an in-memory timer is only suitable for a small illustration.

A delay can help when several services must change or no safe reverse operation exists, because the caller has a short window to change course. The cost is that every write eligible for undo gains latency, so use it only when the business flow and SLO allow that delay. The undo request must check authority over every affected resource or service; an undo button does not grant extra permission, and one service without a reverse operation can leave the workflow only partly undone. Side effects already committed across systems need a separate, stateful compensation workflow and error path.

Delay also compounds across a chain of services. The Cookbook estimates that a multi-step dependency example can take roughly 15–30 seconds when each service adds a few seconds before writing; this is an estimate for the example, not a measurement or general guarantee. That wait is often unsuitable when a user expects an immediate update, but may fit an overnight batch. Calculate the wait across the whole workflow instead of looking only at each request’s individual timeout.

The book’s HTML example returns `202 Accepted` when it schedules the command, but `202` is not required for this delayed-undo pattern. An API can choose a status that matches its contract and represents the scheduled work. The Cookbook’s actions, fields, and delay are application choices, not HTTP standards.

## 16. Progress should help without claiming false precision

A progress resource should tell the caller where the job is, when it was last updated, how many items are complete, and how to retrieve results. If it reports a percentage, define the denominator. A processing rate or estimated completion time is useful only when its calculation and uncertainty are clear; do not imply a precise ETA when item costs vary or the system lacks enough data. The proportion of rows processed does not by itself predict time remaining; do not report 80% merely because eight of ten internal steps ran if the steps have very different workloads.

Separate job status from debug logs. Return only enough information for the caller to correct an issue or choose the next action. Do not expose queries, tokens, personal data, stack traces, or internal-service request bodies. The Cookbook recommends a separate progress resource and warns against using it as a trace log.


### Keep the progress resource focused on monitoring

Recipe 7.7 illustrates job metadata such as `jobID`, job URL, description, status (`pending`, `working`, `completed`, `failed`), UTC creation/update times, and `jobMaxTTL`. Task metadata includes `taskID`, task URL, description, status, start/stop times, `taskMaxTTL`, and `taskMessage`. A progress resource can show callers which tasks finished, which are still running, and when state was last updated; after a job finishes, the book recommends archiving progress records when later review is needed.

`taskMessage` can contain progress lines and attempts. The book also mentions storing HTTP URLs, headers, and bodies alongside response status/headers/body, but that material can contain tokens, personal data, or internal logic. A consumer-facing response should keep the summary needed to choose a next step; protected observability systems should hold diagnostic detail and grant access only to authorized people. Choose a suitable representation, include a refresh link, and communicate freshness/cache guidance. The book’s `Cache-Control: max-age=10000, public` is an example choice; use public caching only when the representation is safe and does not depend on caller identity.

In this workflow model, a task is a step such as a credit check; a bulk item is an input record being processed. Both levels can exist in one job, so define job, workflow-task, and per-item state separately instead of combining them into one counter.

The Cookbook recommends keeping the progress resource focused on state and useful feedback, rather than using it for internal trace/debug data. Consider carefully before putting restart, rollback, or other management links in the progress resource: when code or a DSL controls the workflow, extra links can create two inconsistent control paths.

Polling also needs a sensible cadence. If a job usually takes minutes, checking its status every second creates load with little added value. Use a reasonable delay with backoff and jitter, and show when the status was last updated. The book suggests using `Retry-After` on a progress response to tell the client to wait longer. RFC 9110 §10.2.3 defines this field for `503` responses and redirections; if an API uses it as its own hint on `200 OK`, document that extension and verify that clients understand it.

### The Cookbook trace: 202 plus a progress resource

Recipe 7.15 illustrates a delayed response through a resource the client can read again. The initial request starts or queues work and returns `202 Accepted`, with a link to the status document and, when available, a cancellation action. In the example, `PUT /services/compute-results` returns `202` with a `Link` to `/services/compute-results/{id}`, a 60,000 ms refresh hint, and a `cancel` link. This is the example’s contract; in a real API, choose `POST` to create a job or `PUT` to a known URI according to create/replace semantics, and make retries incapable of duplicating work.

The status document may contain an `identifier`, `acceptedURL`, `completedURL`, `failedURL`, `description`, a `refresh` interval in milliseconds, `percentCompleted`, `status`, and `dateCreated`, `dateUpdated`, and `dateEstimated` timestamps in UTC. These are recipe fields, not an HTTP schema or standard headers. A percentage is a progress signal; an estimated date remains an estimate. The API must define valid state transitions and avoid false precision.

The client uses `GET` at the advertised refresh interval to read a new representation. When `status` changes from `working` to `completed` or `failed`, the response can publish a link to the corresponding result or failure resource; the status read can still return `200 OK` because that GET succeeded. Action names in the diagram such as `goAccepted`, `goCompleted`, `goFailed`, `goHome`, and `doCancel` are affordances in the example, not HTTP methods, status codes, or registered relations. Publish only actions valid for the current state and caller’s permissions.

Cancellation is simpler for a computation that can stop safely. If a worker has already written side effects, cancellation does not reverse them; distinguish a cancel request, work that has actually stopped, and compensation. Keep frequently changing metadata such as `status`, `percentCompleted`, and `dateUpdated` in the representation instead of putting it into headers: dynamic headers complicate caching. Use `Link` for stable links when the contract needs them, and choose suitable freshness or revalidation for poll responses.

### Choosing polling and synchronous or asynchronous handling

`Prefer` lets a client express a desired handling mode; it does not turn that preference into a promise. RFC 7240 registers `respond-async` and `wait`; a server may ignore a preference, while `Preference-Applied` tells the client which one was applied. `Prefer: respond-async` fits when the client wants the server to return promptly instead of holding the request open. `wait=n` asks the server to wait for up to the stated number of seconds, but does not guarantee the job will finish in that time. Either way, the client still needs a way to read status and results.

The book’s example uses `Prefer: response=synchronous` and `Prefer: response=asynchronous` to choose between a completed response with `201 Created` and a running job with `202 Accepted`. Those are application-specific tokens, not preferences registered by IANA. If an API chooses them, it must publish their exact meaning, which clients may use them, and the fallback when synchronous handling is unavailable. If the intent is to request asynchronous handling, prefer the registered `respond-async` token when its semantics fit.

## 17. Results must remain readable after the worker finishes

A completed job should retain total, successful, rejected, failed, and skipped item counts; start and end times; and a link for reading error details. If thousands of failed rows would make one response too large, paginate them or create a time-limited result file.

GET on the job resource can return HTTP 200 because the status lookup succeeded, while its state field says the business job failed. Do not turn the result of a background operation into an error for the GET that checks progress. Keep the HTTP status of the current request separate from the state represented by the resource.

Define result retention, access permissions, download behavior, and how callers learn that results have expired. Deleting an expired result must not make the caller think the work never ran.

## 18. Resource limits belong in the contract

Large batches cost both the API and its downstream systems. Define limits for file or body size, items per request, field lengths, concurrent jobs, concurrency, stored result size, execution time, and request rate. Choose limits based on workload and cost; a general rate limit may be insufficient when one item calls several providers.

In Go, **http.MaxBytesReader** helps cap a request body while it is being read. A handler-level limit does not replace item-count validation, parser memory bounds, tenant quotas, or worker limits. OWASP API Security lists upload size, operations per request, and returned record count among limits to consider when reducing resource exhaustion.

Sometimes the best request is no request. If the server owns a lifecycle rule, such as expiring an abandoned draft after a published interval, do not make the client run a scheduled task just to tell the server something it can determine itself. This is appropriate only when expiry is truly a product rule, can be audited, and can be communicated to users; it does not replace a deletion action the user must control or complete immediately.

## 19. Accept large files without keeping every byte in memory

For large files, upload can be a separate staging step: the client uploads the file to bounded storage; the API checks metadata and checksum; then a job-creation request references that upload. Only authorized workers can read the file. Expire temporary files and define what happens if upload succeeds but job submission fails.

This is one possible design, not an HTTP requirement. A small file can be sent directly in the request, but the parser must stop at the configured limit and the API must define encoding, format, headers, duplicate-row behavior, and schema version. If job creation fails after upload, tell the client whether the file is still available or must be uploaded again.

## 20. Example: importing 1,000 products

Assume the file contains 1,000 rows. The API allows at most 10,000 rows and 20 MB; each item has a stable ExternalID. The default contract is per-item outcomes. Before creating a job, the server validates the caller, upload ownership, checksum, format, and size. The job belongs to the authenticated tenant, not to a tenant claimed in the body.

~~~http
POST /v1/import-jobs
Idempotency-Key: "catalog-import-2026-11-01-a7"
Content-Type: application/json

{
  "uploadId": "upl-4c9",
  "sha256": "…",
  "mode": "partial"
}
~~~

The server persists the job and a durable dispatch record. Once the acceptance contract is satisfied, it returns:

~~~http
HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "jobId": "imp-8f2",
  "status": "queued",
  "statusUrl": "/v1/import-jobs/imp-8f2",
  "acceptedItems": 1000
}
~~~

## 21. Follow the request through to its final outcome

The worker reads the file in bounded groups, such as 200 rows. It validates each item, updates eligible products, and stores outcomes keyed by ExternalID. After processing, the job might contain 994 successful items and 6 rejected items. Its status resource reports **completed_with_errors**; a results endpoint returns the six correctable reasons, so the caller does not have to submit the 994 completed items again.

| Stage | State | Meaning |
| --- | --- | --- |
| API durably records the job | queued | Accepted under the contract; does not mean a worker has started |
| Worker claims the job | running | Items are being processed; progress is a point-in-time observation |
| File is exhausted with invalid items | completed_with_errors | Work has ended; the caller still has items to fix |
| Client reads the status URL | HTTP 200 | The status read succeeded; job state is in the representation |

If the 202 response is lost, the caller retries with the same idempotency key and payload within the published retention window. The API returns imp-8f2 or its current state instead of creating a second import. If the key is reused with a different payload, the API applies its published reuse rule and does not silently run different work under the old identity.

## 22. Change the condition: the client cancels partway through

Assume 620 products have been written when the worker receives a cancellation request just before starting the next group. It does not schedule another group and records the 620 successes, existing errors, and rows not yet processed. The job ends in a cancellation state with partial results, as defined by the API contract.

If a provider call was sent but its response has not arrived, the item’s state may be unknown. The worker should not mark it “not run” merely because its context was canceled. Look up the outcome by identity, retry according to the idempotency contract, or send it to reconciliation. Cancellation stops future work at supported boundaries; it does not erase committed side effects.

## 23. Document success and failure paths in OpenAPI

OpenAPI describes the responses an operation can return. Document **202** for job acceptance: body schema, status URL, when the job is durably recorded, whether retries can create duplicates, and synchronous errors such as an invalid file or an exceeded limit.

Document **GET job** separately, including queued/running/succeeded/completed_with_errors/failed/canceled states and the result schema. Explain whether the cancellation endpoint merely records a request or confirms that processing has stopped. JSON Schema describes payload structure and shape constraints; it does not replace business validation or define job-state transitions.

## 24. Design the whole flow, not just each endpoint

An operation can be easy to call while the sequence of operations still burdens the client. Look at the complete use case: which steps must the caller perform, is the same data fetched more than once, must one response be transformed into a difficult input for the next call, and could the server prevent an avoidable error earlier?

DWA recommends optimizing the flow after clarifying its data and operations. A good flow tends to use few steps, let the caller enter at an appropriate point, provide useful data for the next action, and use consistent patterns across similar use cases. Optimization does not mean putting everything behind one endpoint: each operation still needs a name, input, output, and business boundary that a developer can understand.

To review a flow, place its user tasks beside the API calls and ask:

| Signal in the flow | Question to ask | A possible improvement |
| --- | --- | --- |
| The same data is read more than once | Do two steps return the same set of data? | Reuse the existing result or remove the duplicate read. |
| The caller turns one response into the next request's input | Must the caller filter, merge, or recalculate something the server already knows? | Return data useful to the use case or create a use-case-focused operation. |
| A later step often fails because of facts known earlier | Could the API filter choices or return a relevant limit sooner? | Include the relevant condition in search so the caller can avoid trial and error. |
| The UI forces users through one order | Do these steps actually depend on each other? | Make steps optional and let the client start at a suitable point. |
| Similar flows use different conventions | Can callers predict how similar operations work? | Standardize patterns for pagination, uploads, security, and responses. |
| A generic operation contains rules from several use cases | Do its filters and returned data still belong to the resource's domain concept? | Keep the generic operation within its domain or add a clearly named specialized operation. |

The rental example in chapter 10 starts with six steps: create a rental request, search for shops, add a shop to the request, search for cars at that shop, add a car, and validate the request. This makes callers perform preparation that is not always needed and forces the UI into one order. The flow can be shortened to searching for suitable cars across shops and then renting one; a caller that already knows the shop or car can skip search. The search operation should provide the maximum rental duration and a way to filter cars available during the requested dates. The later rental call can then avoid a predictable error, and the caller does not need to calculate availability from several results.

This optimizes the rental use case; it does not mean every car search must serve rentals only. If the API also supports buying cars, mixing rental cars and cars for sale in one operation can make its name, results, and choices harder to understand. The goal is to remove round trips, duplicate processing, and preventable errors while keeping every remaining step true to the user's task.

## 25. A money-transfer example: reduce client work without losing scope

The banking example’s initial flow lists source accounts, lists beneficiaries, lists accounts again to choose a destination, and then transfers money. The client must filter blocked accounts, merge lists, infer which source/destination pairs are valid, and calculate allowed amount ranges. Fetching the same account list twice adds work without adding information.

Look at the data each step needs. An API might provide `GET /transfer-sources` for eligible sources and `GET /transfer-sources/{accountId}/destinations` for destinations valid for one source. `accountId` is a stable, reusable identity; the client need not fetch a source-detail endpoint when that call adds no information needed to choose a destination. A destination can be an account or a beneficiary, but the response should contain only choices valid for the selected source. Returning every account and beneficiary in one combined list would put the business matching logic back in the caller.

A specialized operation can also return data calculated for its use case. For example, the allowed transfer amount depends on the source balance, destination account type, user profile, and the amount transferred in the last 30 days. The server can return the valid range for each source/destination combination instead of asking the client to download balances, limits, and other sensitive values and calculate it. This guides the transfer step; it does not promise that account state cannot change before the write.

Keep each operation within the right domain scope. Adding a transfer-specific filter to a generic account operation may blur its contract; a dedicated operation for transfer sources may be clearer. Conversely, avoid a giant operation that returns everything about accounts, users, beneficiaries, and transfers when those concepts do not belong to one task. Aggregation is useful when it removes unnecessary steps while leaving the contract explainable.

Balance two goals. Separate operations can express each step clearly while forcing the UI to select a source, then a destination, and only then an amount. An aggregated operation can return valid source/destination choices and amount ranges so the application lets users choose in a suitable order. This helps when the data serves one use case and prevents invalid combinations; it is not a reason to combine every account, beneficiary, and transfer into one response. Fewer calls do not make a flow good if operations become hard to predict or force every consumer into the same rigid sequence.

## 26. Saving data gradually is not running a background job

DWA’s account-opening example initially forces the client to enter services, branch, card, and account-holder information in a fixed order. If the user leaves before the last step, the bank may not yet have an email address for follow-up. A more flexible flow creates a draft with the minimum vital information, then lets the client update the remaining parts in whichever order fits its interface.

The initial step should collect vital data the system needs to continue the flow, such as an email address for contacting someone who leaves midway. After the application is created and has an ID, the client can add services, a branch, a card, and account-holder information in an order that suits the UI. Flexibility still respects real business dependencies: if one field cannot be interpreted without another, the API must document that condition. Avoid imposing a sequence that exists only because the implementation happens to process steps one after another.

Partial saving still validates each field. **INCOMPLETE** means required data is missing for completion; it does not allow a malformed address or unsupported card type. These are separate questions: “Is the supplied value valid?” and “Is there enough data to finish?” The application representation can return its state and missing data so the client can display that immediately instead of calling a `Validate` operation after every update.

Choose methods according to representation and contract. `POST` can initiate an application; `PUT` replaces the complete application representation at a known URI; `PATCH` applies a partial change according to an agreed patch format. Do not send a body containing only a few fields with `PUT` and silently expect absent fields to remain unchanged—that is closer to `PATCH` semantics, not full replacement. The method does not determine whether the application has all the data it needs.

Combine data-saving operations when they manage the same business subject. A set of `Initiate`, `Update`, `Read`, and `Validate` operations around an account application can let the client add or change services, a branch, a card, and holder data without a separate endpoint for every fragment. Service, branch, and card catalogs can remain separate operations because they are independent catalogs; combining them in one response does not make the flow easier to understand and can complicate filtering.

Separate saving, completeness checks, and final confirmation. A user may need to review the whole application before submission. If the representation already reports state and missing fields, the client need not call `Validate` after every save; the final confirmation can still recheck business conditions because state may have changed. A missing field is normal for a draft; an invalid value is still rejected.

Support one-shot and multi-step paths when consumers need both. A client with complete data can create the full application in one request; a longer UI can start a partial application and save incrementally. The contract might use one resource with a `completion` flag, or separate draft and canonical resources. If it uses a flag, document the default, required data, and outcome for each mode. If it uses two resources, finalization can create the canonical application and return `201 Created` with `Location`; another contract can return `303 See Other` to direct the client to retrieve the target resource. Choose a clear transition so the client always knows which identity to use next.

These are API design options, not a requirement to use two resources or a query flag. `201` confirms that a new resource was created and `Location` identifies it; `303` directs the client to retrieve another resource for an indirect result. The response content for a 3xx depends on the contract; do not assume every redirect must be empty.

Draft saving solves how input is collected. An async job solves how accepted work is executed after its input is ready. A draft being filled in is not a running job, and a running job is not a draft form that the user can continue editing.

## 27. Do not confuse three kinds of multi-step work

| Pattern | Question it answers | Time scale |
| --- | --- | --- |
| Bulk operation | How can many items be sent in one operation? | Short or long |
| Async job | How can the API accept work now and expose results later? | Usually longer than a request |
| Work in progress / partial form | How can data be collected gradually before final submission? | May span a user workflow |

The Cookbook distinguishes a form that saves partial input from a WIP resource that continues across multiple steps or people; both differ from a job accepted for worker processing. DWA also asks us to design the whole flow: remove repeated calls, avoid unnecessary client-side data processing, and do not combine operations whose business scopes differ. The companion note on workflows through resources and actions goes deeper into shared state, workflow descriptions, progress, and compensation.

Cookbook Recipe 7.10 makes this pattern concrete as a persistent WIP document with create, read, update, share, cancel, and submit actions; each step can be a resource that updates the same work document. Several people entering data or waiting on a third party still belong to input collection. Only after `submitWIP` does the system move to review/processing; if that stage runs in the background, it creates a separate job. WIP is therefore a useful boundary example, not a variation of a bulk job.

The continuation shows that a WIP can be archived after completion or abandonment, filtered by assignee/due date, and presented as one document to a machine client or as several tabs to a person. Archive does not itself mean the data has been deleted; the API must define retention, reopening permissions, and reuse. These details extend the draft lifecycle without turning it into a job.

Recipe 7.12 adds a shorter flow: the client saves a form in parts, then sends `finalSubmit` when it has finished. The form is still input being collected, not background work already accepted. If final submission starts long processing, the API should expose a separate job/progress resource after that transition; repeated form saves alone do not imply a job.

## 28. Answer the transfer question

**What did 202 Accepted promise to complete?** It only says the API accepted the request for processing while that processing was still incomplete. HTTP does not guarantee that the request will ultimately be acted upon. The API must separately publish the durable-acceptance condition, how to read the final state, retry behavior, result retention, and cancellation semantics.

In the example design, 202 is returned only after the job and its dispatch mechanism have been durably recorded. The caller can then monitor the job URL. That is a promise made by this specific API contract—not a guarantee supplied by the RFC. If the client times out before reading the response, it still needs a stable identity to find the same job.

## 29. Review the design

- Does the contract say whether the batch is all-or-nothing or returns per-item outcomes?
- Does each item have a stable identity for selective repair and retry?
- Has the server durably recorded the work before returning 202?
- Can a retried request create a duplicate job or side effect?
- Can the caller read status, results, errors, and expiration time?
- Is the request context accidentally being used as the worker’s lifetime?
- At what boundary does cancellation take effect, and how are committed items reported?
- Are bytes, item count, duration, concurrency, quotas, and downstream load bounded?

### Exercise 10.1: scheduling a doctor’s appointment

The exercise’s flow lists every doctor with `GET /doctors`, reads both occupied and free slots with `GET /doctors/{doctorId}/slots`, then `PATCH`es the chosen slot with patient details. Review it as one use case: does the caller need every doctor and every slot, can it filter by specialty/time/location, and must the UI make a patient choose a doctor before seeing the schedule?

One design could search doctors by criteria, return only free slots in the requested date range, and create an appointment with an operation that expresses booking. At write time the server must check the slot again because search results describe the state when they were read; someone else might have just reserved it. If the slot is no longer valid, the API should return an outcome the client can act on. This is one analysis of the exercise, not a universal URI design. A system that treats slots as independently managed resources may choose another contract; the final operation still needs to protect the invariant that each slot is booked according to the allowed rules.

### Exercise 10.2: renovation quotes

The exercise flow creates an empty quote, declares the room count, then handles each room in sequence: add a room, set its size, current condition, accessibility, and required services. The next room cannot be added until the previous one is complete. Only after that can the client describe the project; the estimate operation then fails if no description has been supplied.

The problem is not just the number of requests. The flow forces an order that a real screen may not use: a user might know which services are needed before measuring every room, or might want to revisit one room after adding another. An incomplete room blocks creation of the next room. The declared room count also has to stay in sync with the actual collection. As a result, failures tend to appear late: the room limit is reached during room creation, missing data prevents the next room from being added, an insufficient room list or incomplete descriptions block the project description, and the estimate finally reports a missing project description.

Operations that “set this field once” also make retries after a timeout and corrections hard to understand. The exercise illustrates size, condition, and accessibility with `PUT`, but says a request fails if the value has already been set. HTTP defines `PUT` with the intent of replacing a resource representation; idempotence means that repeating the same request does not leave a different final state, not that every attempt must return the same status code. A later error therefore does not by itself prove that the API violates idempotence, but it makes it hard for a caller to distinguish “the previous write succeeded but its response was lost” from “the value truly conflicts.” If the business forbids changes after finalization, publish the locked state and transition condition explicitly. If the value remains editable, define safe replacement behavior and how a client can determine the result after a retry.

One redesign is to treat a quote as a draft resource that can be read and edited:

1. `POST /quotes` creates a draft and returns a `quoteId`.
2. `POST /quotes/{quoteId}/rooms` adds a room with the information the user already knows. If the UI needs to create a room before its details are available, the room resource can begin in an incomplete state.
3. `PATCH /quotes/{quoteId}/rooms/{roomId}` adds part of a room’s information using a published patch format. If the client has the complete room representation, `PUT` can replace that representation.
4. `PATCH /quotes/{quoteId}` updates the description or expected room count when the user has that information. Keep an expected-count field only if it has its own meaning; if it merely repeats the number of room items, the count can be derived from the collection.
5. `GET /quotes/{quoteId}` returns the draft state and the paths that are still missing, such as the room that lacks a size or the missing project description. Every supplied value must still be valid; an incomplete state is not a reason to accept invalid data.
6. `POST /quotes/{quoteId}/estimate` checks the information required for an estimate and returns either the estimate or an actionable list of missing data. If calculation is quick, this remains a regular request. Make it a background job only when actual processing time needs an asynchronous lifecycle; a draft that a user is still filling in is not a job.

Dependencies should reflect the business: a service must belong to an existing room, but that does not automatically mean room one must be complete before room two can be created. The project description may be entered before or after the room list unless a real rule prevents that. Estimation requires enough input, but the client should not have to discover what is missing through errors scattered across endpoints. The exercise does not prescribe one URI design; keep real constraints and remove sequential gates that do not protect them.

To finish the analysis, ask: which parts of the current order are business dependencies, and which are only implementation sequence? Can a user correct an answer and resubmit after a timeout? Does the quote representation identify exactly which room or field is missing? Is estimation truly long enough to require job tracking? The answers determine how the API should save a draft instead of merely collapsing many endpoints into one large endpoint.

## 30. Chapter 14 Exercise 14.3: multi-stage media analysis

The exercise describes an API that accepts audio or video, runs one or more analysis passes, lets the caller choose several task types, and returns a result for each task. A pass may take from one second to one minute for each minute of media. One synchronous operation that accepts a Base64 file and task list can time out, hold large requests and responses in memory, require the same file to be sent again for every pass, and make partial results hard to represent when one task fails while another succeeds. Base64 also increases the encoded data by roughly one third before JSON overhead.

One design proposal separates three lifecycles. The client uploads media once to an upload resource or authorized storage location; the API checks metadata, size, permissions, and checksum. The client then creates an analysis job that refers to the upload and selected tasks. The server returns `202 Accepted` and a job URL after it durably records the request and dispatch state; retrying job creation needs a stable identity or idempotency key to find the same request. The job has an overall state and a state for each task, so the caller can tell which task is running, complete, failed, or eligible for retry.

Each task keeps a result with a suitable schema; large artifacts are exposed through a separate resource or file instead of being embedded as Base64 in the status response. A later pass can refer to the still-valid upload instead of retransmitting the bytes. A callback or event only signals that state may have changed; `GET` on the job remains the source of truth for status and results. The contract must define media retention/deletion, size limits, output access, and result expiry.

This is a reasoned proposal from the exercise requirements, not the publisher’s official answer.

### Appendix 18 answer: separate the file from the analysis job

The Exercise 14.3 answer proposes uploading the file once as a file resource (`POST /files`), then creating a separate processing task with `POST /processing-tasks` and a `fileId` plus the selected analyses. The service notifies the consumer through a callback; the consumer reads results from `/processing-tasks/{processingId}/results` and retrieves generated files from `/files/{fileId}`. Upload, processing, completion notification, result retrieval, and file download are separate capabilities that can be retried or extended independently. If analysis types are genuinely distinct capabilities, a generic operation can be replaced by operations named for the work. A callback is only a notification; the result resource remains the place to retrieve status and representation.

## 31. Sources and scope

- *RESTful Web API Patterns and Practices Cookbook*, Chapter 7, Recipes 7.16–7.17, physical PDF pp.411–418 (R0411): retry safety and bounded strategies, per-service retry settings, retry logs versus consumer progress, compounded time budgets, and direct/delayed undo. Strategy names/examples and the delayed `202` response are application patterns, not HTTP requirements.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 10.2.3, 15.6.1–15.6.5: method idempotency and retry boundaries, `Retry-After`, and distinctions among server-error responses.


- RESTful Web API Patterns and Practices Cookbook, Chapter 7 §7.10, physical PDF pp.374–378 (printed pp.350–354; R0371): WIP is a persistent input-collection document spanning requests and contributors; share/cancel/submit actions and child resources are distinct from a job that starts after submission.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7 §7.10 continuation, physical PDF pp.379–381 (R0379): archive, assignedTo/dueDate filtering, and a multi-tab form extend the WIP lifecycle/presentation; this note uses them only to clarify the boundary from a background job.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.12, physical PDF pp.387–390 (R0387): a form that saves partial input and later uses `finalSubmit` remains an input-collection lifecycle; a job/progress resource is needed only if later processing is accepted to run in the background.

- *The Design of Web APIs, Second Edition*, Chapter 14 §§14.7.1–14.7.4, physical PDF pp.391–394: polling/progress, callbacks to avoid polling, callbacks in OpenAPI, and choosing a handling mode with `Prefer`; `response=synchronous/asynchronous` are application-specific examples.
- *The Design of Web APIs, Second Edition*, Chapter 14 §§14.8–14.8.2 and summary, physical PDF pp.394–397: choose REST, event-driven APIs, SSE, WebSockets, GraphQL, or gRPC against information flow, consumers, environment, and trade-offs.
- *The Design of Web APIs, Second Edition*, Exercise 14.3, physical PDF pp.397–398: a media analyzer with several task types and passes; the proposal above is not the publisher’s official solution.
- [IANA HTTP Preferences Registry](https://www.iana.org/assignments/http-parameters): check `respond-async`, `wait`, and registered tokens; rechecked on 2026-11-27.
- [RFC 9110 §10.2.3 — Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3): semantics for `503` responses and redirections; use on `200` needs to be documented as an API convention.

- RESTful Web API Patterns and Practices Cookbook, Chapter 7: workflows, shared state, progress resources, WIP, partial form submission, 202 Accepted, retries, undo, queues/clusters, and workflow proxies. The recipes are design patterns; headers, vocabularies, and states in their examples are not automatically HTTP standards.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, opening of Recipe 7.7, physical PDF p.362 (printed p.338; read in R0355): each job can link to a progress resource keyed by job ID, often the same value as its correlation ID; this page only opens the pattern, while the note’s polling/progress/callback discussion draws on the later assigned pages.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.7, physical PDF pp.363–366 (printed pp.339–342; R0363): job/task metadata, task messages and security boundaries, representation/cache/freshness, progress archival, and limits on putting internal logs or management actions in this resource.
- RESTful Web API Patterns and Practices Cookbook, Chapter 7, Recipe 7.15, physical PDF pp.405–410 (R0403): 202 for incomplete work, the progress document, refresh interval, percent/status/timestamps, completed/failed/cancel links, polling trace, and cancellation/cache limits; the example’s action/field names are vocabulary, not HTTP standards.
- The Design of Web APIs, Second Edition, Chapter 10: concise, flexible, error-limiting operation flows and partial data-saving. Its banking and car-rental examples show how to balance operation scope with caller needs.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.7.1–13.7.7, PDF pp.359–363, Figures 13.12–13.14: bulk request shapes, avoiding unnecessary client calls, partial versus all-or-nothing outcomes, per-item response data, response selection, and capability scopes. Response and token examples are API design patterns unless a standard explicitly defines them.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: recap of `207 Multi-Status` and scoping bulk behavior; see RFC 4918 below for the narrower WebDAV meaning of 207.
- [RFC 4918 §11.1 — Multi-Status](https://www.rfc-editor.org/rfc/rfc4918.html#section-11.1): WebDAV's `207 Multi-Status` and its XML-oriented `multistatus` response semantics; it does not define a generic JSON bulk-result format.
- *The Design of Web APIs, Second Edition*, §14.7: ways to start and monitor long operations, including polling, callbacks, and a preference for asynchronous responses. This locator was read under W069 and routed to this note.
- *Designing Web APIs*, Second Edition, Chapter 6, PDF pp.103 and 109: uploaded-file indexing as an example of expensive work outside the request, and Slack's bulk invitation endpoint as a way to reduce round trips. These are the book's examples, not a guarantee that bulk always reduces database load.
- [RFC 9110 §15.3.3: 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted): the request is accepted but incomplete; HTTP does not deliver the asynchronous operation’s final status through the original response.
- [RFC 9110 §§9.2.2, 9.3.3–9.3.4, 15.3.2, 15.4.4](https://www.rfc-editor.org/rfc/rfc9110.html): method idempotence, POST/PUT semantics, created resources with `201 Created`, and `303 See Other` for retrieving an indirect result from another resource.
- [RFC 5789 §§2–2.2: PATCH Method for HTTP](https://www.rfc-editor.org/rfc/rfc5789.html): PATCH applies a partial modification; the patch format and error handling need an explicit contract.
- [RFC 7240: Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html): `respond-async`, `wait`, and `Preference-Applied`; a preference does not require the server to honor it.
- [Go 1.27.4 context package](https://pkg.go.dev/context@go1.27.4), [net/http Request.Context](https://pkg.go.dev/net/http@go1.27.4#Request.Context), and [http.MaxBytesReader](https://pkg.go.dev/net/http@go1.27.4#MaxBytesReader): context cancellation lifetimes and request-body size limits; checked on 2026-11-27.
- [Go Code Review Comments: Contexts and Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments#contexts): pass contexts explicitly and make goroutine exit conditions clear.
- [OpenAPI Responses Object, version 3.2.1](https://spec.openapis.org/oas/v3.2.1.html#responses-object): describe the success and known error response codes for an operation; current version checked on 2026-11-27.
- [OpenAPI Callback Object, version 3.2.1](https://spec.openapis.org/oas/v3.2.1.html#callback-object): describe provider-initiated callback requests; an interface description does not itself guarantee delivery or retries; current version checked on 2026-11-27.
- [JSON Schema Validation](https://json-schema.org/draft/2020-12/json-schema-validation): JSON structure and validation vocabularies; it does not define business validity for a job.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/): limits for uploads, operations per request, and returned record counts.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.541–542 (printed pp.503–504), Exercises 10.1–10.2: search appointment availability by doctor/specialty and date range before booking; let a quote be created, retrieved, and incrementally updated as the work proceeds.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509), Exercises 14.2–14.3: a webhook can replace repeated status polling; the 14.3 answer separates the file resource, processing task, callback, results, and generated file.

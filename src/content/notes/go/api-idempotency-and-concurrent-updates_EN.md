---
title: "Idempotency and Concurrent Updates in APIs"
category: "Go"
tags: ["golang", "api-design", "http", "idempotency", "concurrency", "database"]
description: "Distinguish safe retries, idempotency keys, and conditional writes by tracing duplicate requests, lost responses, and competing updates."
updated: 2026-11-27
translationKey: "go/api-idempotency-and-concurrent-updates"
---

An application sends a request to create an order. The server records the order and reserves inventory, but the response is lost on its way back. The screen shows only a timeout. Retrying might create a second order; giving up might leave the user believing that the first order never existed.

This is not just a question of whether to retry. We need to answer two different questions: can a repeated request cause another side effect, and which update should win when two people edit the same version of some data? Idempotency recognizes the same intent arriving again. A conditional update detects a different intent trying to change the same data. These mechanisms are related, but neither replaces the other.

This note builds on [API errors and their representations](../api-errors-and-problem-details/), uses the [handler, service, and repository boundaries](../architecture-ports-adapters-and-data-boundaries/), and follows the rule that [models remain plain data](../plain-models-and-service-rules/).

## 1. A lost response does not tell you whether the operation ran

Suppose a client requests a transfer of $500. The server receives the request, checks the balance, records the transfer, and sends a response. If the connection breaks before the client receives it, the client only knows that no answer arrived. It cannot infer that the server did nothing.

A timeout can occur before the server receives a request, while it is processing, after the database commits, or while the response is on its way back. Several of those states look identical to the client. “I did not see a response” therefore means “the outcome is unknown,” not “the operation failed.”

If every button press creates a new request, the server has no reliable way to tell whether two requests represent the same intent. A retry mechanism needs to preserve the identity of the original intent.

## 2. Idempotency is about effects, not identical responses

An idempotent operation has the same intended effect on a resource whether it runs once or repeatedly. HTTP defines this property in terms of the request’s intended effect. It does not promise that two responses have the same status, body, timing, or log entries.

Setting a shipping address to “10 Main Street” replaces a value. Repeating the operation still leaves the address at “10 Main Street.” By contrast, “increase the quantity by one” run twice increases it by two, so that operation is not idempotent by itself.

The server might still write one log entry each time it receives a request. That does not automatically change the operation’s idempotent meaning for the resource, but side effects such as charging a card, sending email, or publishing an event must also be designed to avoid unintended duplicates.

## 3. The same intent needs a stable request identity

Three identities are often confused:

| Identity | What question does it answer? | Example |
| --- | --- | --- |
| Resource ID | Which resource is being created or changed? | /orders/O-730 |
| Idempotency key | Is this a retry of the same operation? | K-91 |
| ETag/version | Which version of the resource did the client see? | order-v7 |

A resource ID points to an address. An idempotency key identifies a repeated attempt at the same intent. An ETag detects that the client is editing an old version. A system may use a client-generated ID for PUT-create, but it should not assume every resource ID is also an idempotency key.

A key is not a credential either. Knowing it does not grant permission to read the result or perform the operation; the server still authenticates and authorizes every request.

## 4. HTTP methods provide one layer of the guarantee

RFC 9110 defines GET, HEAD, OPTIONS, PUT, and DELETE as idempotent methods. Repeating one does not increase its intended effect on the resource after the first application. POST is not defined as idempotent by default, but an API can publish and implement its own idempotency contract for a POST operation.

PUT is often appropriate when the client knows the target resource URI and wants to set its state to a specific representation. POST is often appropriate when the server accepts a command or chooses a new resource on the client’s behalf. Choose the method for the operation’s meaning; do not convert every POST to PUT solely to make retries possible.

PATCH does not fall automatically on either side. A patch that sets a field to a specific value may be repeatable; one that means “add one” usually is not. The contract must describe the effect, not just the method name.

Keep **HTTP-level idempotence** separate from **operation-level idempotence**. PUT lets a client resend the same representation to set a resource to the same state, but a PUT body interpreted as “increase every price by 5%” can still add again if the handler performs that calculation on each request. Conversely, a POST can be designed for safe repetition when its body expresses target values and the server publishes the right contract. The method provides one layer of semantics; the business effect provides another.

JSON Patch makes this distinction concrete. Repeating `replace /profile/city` with the same value usually leaves the resource state unchanged, while repeating `add /addresses/-` may append the same address again. Array indexes can also shift after `remove`, so a sequence built from an old representation should not be applied blindly to a newer version. If the client builds a patch from data it just read, send a validator such as `If-Match` so the server applies it only while the representation still matches; `If-Match` does not replace authorization or per-path validation. The [JSON models and schema note](/en/notes/go/api-data-models-json-and-schemas/) explains JSON Patch formats, JSON Pointer, and its operations.

### Rescheduling exercise: does PATCH update state or record a transition?

Consider `PATCH /events/12345` with a new date and a rescheduling reason. Ask what happens if the same request is sent again. If it only sets `date` to one fixed value, the final resource state may be the same after repeated application. But the application may also append a “rescheduled” event, send a notification, or increment a counter; those effects may repeat even when the field does not change. Judge PATCH idempotence from the business effect after one application and after repetition, including side effects.

The contract must state the meaning of a repeated call and its side effects. If a change depends on the representation the caller just read, send an `ETag` with `If-Match` so the server rejects an update based on an older version; a failed precondition is `412 Precondition Failed`. A PATCH document must be applied atomically: when one part cannot be applied, do not leave half of the change behind. RFC 5789 says PATCH is not safe or idempotent by default, though a particular patch can be designed to be idempotent. Use that result to choose the precondition needed to avoid applying a change to a stale version.

### Example: updating prices across a catalog

Suppose a catalog has 55 products and the service receives a request such as `updatePercent=.05`. If the request stops partway through the list, the client cannot tell which products changed; replaying it may increase prices again for products already processed. The fact that the method is PUT does not make “add 5%” naturally repeatable.

One design sends each row with `productId`, `currentPrice`, and `newPrice`. The service applies the row only when the current price still equals `currentPrice`; if it has changed, the service skips that row and continues. The client can resend the same values without adding another increase, while the comparison prevents overwriting a price someone just changed. Another design sends `productId` and `newPrice`; rerunning it sets each product to the same target price. Either way, define what a conflicting row means and how the response reports partial success.

Designing the input representation and processing rules takes more work before an API ships. In return, if the service or network fails during a bulk update, the client can resend the same intent without changing completed rows again.

## 5. Client-generated IDs make the address available early

The REST Cookbook describes clients generating IDs and sending the resource address to the server. An API may accept the ID in the target URI or in the request body, as its published contract specifies. When each resource has a stable URI from the start, the client does not have to wait for a server-generated ID after every step before it can refer to that resource.

Knowing the IDs early can remove some waits from a workflow: the client can prepare URIs and references before sending requests, so some steps may run in parallel rather than waiting for the server to return an ID after each write. This removes the wait for an ID only; if the database or a business rule requires one resource to exist before another, that dependency still determines the order. The client must understand which steps are truly independent before running them in parallel.

Recipe 5.14 illustrates three creates for a customer, account, and sales record. Because the client already knows the IDs, it can send the writes together if the API and database allow references before the parent resource commits. If one step fails, the example calls `rollbackAll` with the chosen IDs. These are compensating operations after separate writes, not one transaction spanning multiple services. Created resources may already have been visible, and cleanup can fail too; a real workflow needs to record its state so it can continue or be repaired.

A random ID can still collide. The database needs a `UNIQUE` constraint, and the server must validate the format and confirm that another resource does not already own the ID. If the contract treats a body-supplied ID as a unique business key and it is already taken, the API can return `409 Conflict`; if a PUT `If-None-Match` condition fails, the appropriate status is `412 Precondition Failed`. A malformed value should follow the API's validation contract. The book's `Math.random()` example only illustrates how to make a short string; it is not a production ID generator. If you use UUIDs, use a maintained library; the current standard is RFC 9562, which obsoletes the RFC 4122 cited by the book.

If the client supplies no ID, the API can still generate one on the server as a compatibility option, provided the contract makes clear who chooses the URI. This can help when the API is a thin proxy for a backend that already has its own ID-generation rule.

An unpredictable ID is not an authorization mechanism either. The server must not treat “hard to guess” as permission to access a resource. If a URL is intentionally a secret capability, that is a separate security contract that must be designed and protected explicitly.

Random IDs are often nonsequential and hard to read. If people need to recognize a record, the interface can show a separate friendly code and map it to the resource ID. Keep the ID stable for machines and let the presentation layer choose a memorable label.

## 6. PUT-create and the condition that a resource is absent

When the client has chosen a URI, it can create a resource with PUT and the **If-None-Match: *** precondition. The condition says to create only if there is no current representation at that URI. Repeating the request does not create a copy at a different address.

In Recipe 5.15, a successful create returns `201 Created` with a `Location` pointing to the new URI. If a resource already exists there, the server must not silently replace it when the client asked for create-only behavior. A POST whose response is lost also leaves the outcome unknown; do not retry automatically just because no result arrived. Use an identity and precondition the API can check, or look up the operation's state.

This is the **PUT-create** pattern: the client knows the target URI and sends the representation it wants at that URI. If the server must choose the URI, or the request means “perform this command,” POST is often a better fit; do not change the method merely to make retries possible. The `If-None-Match: *` condition must be checked as part of the write. A separate GET followed by an unconditional PUT still has a race: two clients can both observe “absent,” after which one may overwrite the other.

The retry response still needs careful interpretation. If the URI exists because the earlier request created it, the server can verify the content and return an appropriate result under its contract. If it exists because another resource was created there, the request must report the conflict or failed precondition; the server must not silently overwrite it.

The Cookbook prints “209 Conflict” in its example on PDF page 254. That label does not match HTTP semantics: 209 is in the 2xx class, while an unsatisfied If-None-Match condition is a **failed precondition**, for which RFC 9110 specifies 412 Precondition Failed. Do not copy the source error into a new API.

## 7. 409 and 412 answer different questions

**412 Precondition Failed** says that a request condition such as If-Match or If-None-Match was false when the server evaluated it. The client can read the current version and decide what to change.

**409 Conflict** describes a conflict with current state under the application’s rules, such as an idempotency key that another request is still processing, if that is the API’s published contract. It is not an interchangeable status for every ETag mismatch.

On p255, the Cookbook calls an ETag mismatch `409 Conflict`. When `If-Match` is false, the request precondition failed, so `412 Precondition Failed` is more precise; reserve `409` for an application-defined conflict with current state.

A request can violate both an HTTP precondition and an application rule. The server must evaluate HTTP semantics in the defined order and then return a consistent error contract. The [API error design note](../api-errors-and-problem-details/) explains how to help the client choose its next step.

## 8. ETag and If-Match prevent overwriting a newer version

Clients A and B read order O-730 while its ETag is “v7.” A changes the address and succeeds; the server produces ETag “v8.” If B still submits the old representation with If-Match “v7,” the server must not apply it as if it were current. The condition is false because the selected representation no longer matches.

Recipe 6.2 applies this mechanism to two writes that may be repeated. When the client already knows the URI, `PUT` with `If-None-Match: *` asks to create the resource only if there is no current representation at that URI. To replace an existing resource, the client reads its representation and ETag, then sends `PUT` with `If-Match` set to the ETag it read. The server must check the condition as part of the write; a GET followed by an unconditional PUT still has a race window.

If the first PUT was applied but its response was lost, retrying with the old `If-Match` can produce `412` because the current ETag has changed. That does not prove the first request failed. The client needs to read the current state and determine whether the earlier request produced the intended result or another update intervened. RFC 9110 permits the server to return `2xx` when it can determine that the requested change already succeeded; otherwise, `412` is appropriate when the precondition is false. The response returns the new `ETag` for a later update.

PUT is idempotent with respect to the intended effect on the resource; it does not promise identical responses or remove every handler side effect. The book recommends using only PUT for writes because it is easier to repeat than PATCH or POST, but that is the author’s design advice, not a universal HTTP rule. PATCH can be designed to be idempotent when its patch document and operation side effects have that property. Choose the method for the operation’s meaning, then define retries and preconditions explicitly.

One database implementation is to update using both the ID and version:

~~~sql
UPDATE orders
SET shipping_address = $1, version = version + 1
WHERE id = $2 AND version = $3;
~~~

If no row is updated, the repository knows that the condition no longer holds or the resource is absent. Depending on the API contract, the service may need to read again to distinguish those cases before returning 412 or 404.

This condition protects one selected resource or representation. It does not create a transaction across multiple databases or services.

An HTML form cannot freely send HTTP headers such as `If-Match`. The book's example carries the validator in a hidden field and lets the server translate it into a checked write condition. That field is still client-supplied data: the server must validate it and apply the precondition atomically with the update. Carrying the value through a form does not make `POST` idempotent under HTTP semantics.


### ETags separate stale updates, lost responses, and deleted resources

Recipe 6.2 continues the PUT example with the ETag returned after creation or update. An ETag is an opaque validator managed by the server for a representation; the client sends back the exact value it read rather than deriving a version number from the string. Different representations of one resource can have different ETags. For `If-Match`, the server uses strong comparison and evaluates the condition before applying the change.

If another client wrote first, the old ETag no longer matches. The server returns `412 Precondition Failed`; the client GETs the current representation, examines what changed, and only then decides whether to merge and resubmit. This is not a reason to blindly repeat the old payload, which could erase another client’s valid change. The book’s sample labels the response “412 Conflict”; the standard status phrase is `412 Precondition Failed`.

If the connection fails after the client sends PUT but before it receives a response, the client cannot tell whether the request reached the server. It can resend PUT because HTTP defines the method’s intended effect as idempotent. Retries still need bounds; if attempts continue to fail, stop, record the operation for reconciliation, and avoid continuing to load the target. Resource-level idempotency does not make email, payment, or other handler side effects safe to repeat.

The book also describes a resource that has been deleted: a service may return `410 Gone` when it knows the unavailability is likely permanent, then log the condition for an operator to review. If the server does not know whether the absence is permanent, RFC 9110 uses `404 Not Found`. Do not treat `410` as mandatory for every PUT to a missing resource.

The author recommends that data services require a validator for every state change: `If-None-Match: *` when creating and `If-Match` when updating or deleting. This is a useful contract policy for limiting lost updates, but HTTP does not require every API to apply one rule to every write. `If-Unmodified-Since` is a time-based alternative with coarser resolution; ETags usually distinguish versions more precisely. Whichever policy is chosen, the server must evaluate the precondition within the update boundary and publish what happens when a conflict cannot be reconciled automatically.


A related Cookbook example uses `If-Match` when an intermediary reads an address record from another service, changes only the email address, and sends the **complete** record back. The validator for the representation it read lets the provider reject a stale PUT; after fetching the current version, the intermediary can decide whether to merge or ask for resolution. This matters when the record contains unfamiliar fields the client must preserve: sending an unconditional old snapshot could both erase new fields and overwrite a concurrent change. `If-Match` prevents a stale write through its precondition; it does not merge data or resolve a business conflict by itself.

## 9. An idempotency key is not a version key

An idempotency key asks, “Has this request identity already been accepted as the same operation?” An ETag asks, “Am I changing the version I previously read?”

If A and B submit different requests with the same ETag, a conditional write lets only one succeed. If one client retries the same request after a timeout, an idempotency record lets the server recognize the original attempt. An application often needs both: request identity for retries and a precondition for data races.

Using an idempotency key instead of If-Match can let two people overwrite each other. Using If-Match instead of a key may prevent some repeated writes, but it does not always tell the client whether an earlier request committed.

## 10. Idempotency-Key is an application-level contract

A client can send an Idempotency-Key header so the server can recognize a retry of a POST or PATCH operation. As of November 27, 2026, the current HTTPAPI version is [draft -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09), published on November 21, 2026, and scheduled to expire on May 25, 2027. It is still an active Internet-Draft, not an RFC or a finalized standard.

The draft defines the header value using Structured Fields; its example uses a quoted string. More important than the syntax is the API contract: which operations accept a key, how it is scoped, how long the server retains it, what a retry receives, and how a duplicate is handled while the original request is still running.

Do not infer that a server implements idempotency merely because the header is named. A client should retry only according to the guarantee the resource owner documents and provides.

### Detecting a business duplicate is a different check

An idempotency key recognizes **the same request being sent again**. It does not necessarily recognize two new requests, each with its own key, that may represent a transaction the user just submitted twice. The book illustrates comparing the amount, source account, destination account, and a short time window such as one minute. If a new transfer appears to duplicate a recent one, the API can return `409 Conflict` and ask the caller to confirm.

This is a business heuristic, not a universal definition of a duplicate: two transfers for the same amount between the same accounts can be intentional. The contract should state what triggers the warning and how the caller proceeds. The book’s example uses `Confirm-Duplicate` to express an explicit confirmation; if adopted, require an actor authorized to make the additional transfer and audit that decision.

| Question | Appropriate mechanism |
| --- | --- |
| Is the same call being retried after a timeout? | The same `Idempotency-Key` and fingerprint; return the recorded result instead of applying it again |
| Did the caller create a new request that resembles a recent transaction? | A business duplicate rule; the contract can require explicit confirmation |
| Are two people updating the same resource version? | `ETag`/`If-Match` to reject a change based on a stale version |

## 11. Scope the key to avoid collisions and data leaks

A key can be scoped to a tenant, principal, operation, and resource. For example, K-91 for tenant A’s order creation must not accidentally mean the same thing as K-91 for tenant B or for a refund operation.

The database often needs a unique constraint over a combination such as tenant_id, operation, and idempotency_key. The exact structure depends on the system, but uniqueness must be decided where concurrent requests can be arbitrated, not only in a process-local map.

When finding an existing record, the server still checks authorization. An idempotency token must not become a shortcut for reading another tenant’s response.

## 12. A fingerprint separates a real retry from key misuse

The key answers “have we seen this identity?” A fingerprint helps determine whether the current request has the same meaning as the one already recorded. It can be based on normalized business fields, the operation, resource, API version, and metadata that actually affects the result.

Draft -09 allows a resource to use a fingerprint but does not require one. If it uses fingerprints, the resource SHOULD document how it computes and handles them. Without a fingerprint, the server cannot detect that a previously used key arrived with a different payload; the draft treats that request as a duplicate. An API should therefore document the guarantee it actually provides instead of letting clients assume that every server compares payloads.

Hashing raw JSON bytes is usually too sensitive to meaningless differences such as whitespace or key order. On the other hand, omitting a meaningful field can make two different operations appear identical. Validate the request, create a stable representation of its meaning, and then define exactly which fields participate in the fingerprint.

Do not store a sensitive raw body just to compare it. A digest may be stored with the minimum required information; a digest is not encryption when its input comes from a small, guessable value space.

## 13. A key needs a clear lifecycle

An idempotency record usually moves through states such as these:

| State | Meaning | How a duplicate is handled |
| --- | --- | --- |
| Absent | The server has not accepted this identity | One request is selected as the first attempt |
| Processing | A request has claimed the identity | Wait, return an in-progress error, or use a documented polling mechanism |
| Completed | The result has been stored | Return the result associated with the original request |
| Definitive failure | The server knows the operation was not applied | Return the recorded error or allow a retry under the published policy |
| Unknown outcome | An effect may have occurred but the conclusion was not stored | Reconcile; do not delete the record and pretend nothing ran |

Not every API needs to persist every state. It does need to define when the key is retained, what a client receives on retry, and how recovery works if a process dies in the middle.

## 14. Two simultaneous requests with the same key

A client sends an order request, times out, and retries before the first request completes. If both handlers separately check “key absent” and then proceed, both may create an order. A SELECT followed by an INSERT does not remove this race.

A unique constraint on the idempotency record lets the database decide which request owns the identity. The first request claims the key; the second reads the same record’s state. If it is complete, the server returns the stored result. If it is still PROCESSING, the API can wait for a bounded time, return 409 with retry guidance, or provide an operation-status resource.

If PROCESSING is committed separately before the business transaction, a process can die and leave a claim that never clears by itself. That design needs an ownership deadline or lease, a rule for taking over work, and a recoverable path; adding a status column alone does not provide recovery. If the claim, order, and completed result share one transaction, a crash before commit rolls them all back, but a long transaction also holds locks and a connection longer.

PostgreSQL 18 describes INSERT ... ON CONFLICT DO UPDATE as an atomic INSERT-or-UPDATE outcome under concurrency. That is PostgreSQL-specific behavior; other databases and transaction layers must be checked separately.

## 15. A completed retry should return a useful result

When an operation committed but its response was lost, a retry with the same key and fingerprint should tell the client the result of the original operation. A common contract stores the status code, stable body, and an allowlist of useful headers such as Location or ETag.

Do not replay every header verbatim. A cookie, credential, hop-by-hop field, or value that changes on every transmission may not be suitable to store and replay. The server can construct a new response from the stored result as long as the resource ID and business meaning remain consistent.

Response replay does not mean “run the operation again and hope it is idempotent.” It means read the recorded result for that request identity.

## 16. The same key with a different payload is a different request

The client submits K-91 with a two-item order and later reuses K-91 with four items. If the server looks only at the key and replays the first result, the client might believe the four-item order was created. If the server runs the new request, the key no longer represents the same intent.

Under draft -09, when a resource detects that a previously used key arrived with a different payload, it SHOULD return `422 Unprocessable Content`. Detection requires a fingerprint or an equivalent comparison; without fingerprint checking, the draft treats the request as a duplicate. When a duplicate arrives while the original request is still being processed, the resource SHOULD return `409 Conflict`. These are Internet-Draft recommendations, not universal requirements established by an RFC. The API must publish its errors and recovery guidance.

In all cases, do not silently replace the fingerprint or execute the new request under the old identity.

## 17. Commit the key and business effect within one atomic boundary

If the order and idempotency record live in the same database, a service can open a transaction, write the order, store the completed state and replayable result, and commit once. If the transaction rolls back, neither the order nor a completed result should be treated as committed. If the commit succeeds but the response is lost, a retry can find the stored result.

A simplified sequence is:

~~~text
BEGIN
  claim unique idempotency identity
  validate fingerprint and current business state
  insert order O-730
  store completed status and replayable result
COMMIT
send HTTP response
~~~

Do not send a success response before the transaction has decided. If the response is sent first and the transaction later rolls back, the client was told about a result that does not exist.

This is the atomicity boundary of one database transaction. It does not automatically include a payment service or a broker outside that transaction.

## 18. A database key does not make the whole system “exactly once”

Suppose the database commits an order and then the service calls a payment provider. The process dies after the provider charges the card but before the local payment result is recorded. After restart, the server cannot know from its own idempotency row alone how far the external system got. Keeping the database transaction open during the network call does not make the two systems commit atomically; it holds locks and a connection longer while the external outcome can still be unknown.

Coordinating those boundaries requires a separate contract with the dependency. An outbox is an intent-to-send record committed with the business change in one transaction; a worker sends it after commit and may send it again. An inbox/deduplication record stores a message or callback identity **in the same transaction as the consumer’s local effect**, so redelivery does not repeat that effect. Reconciliation means asking the system that owns the resource for its current state, then repairing or reporting a discrepancy under an explicit policy. These techniques support recovery across boundaries, but they do not make several systems commit as one atomic transaction. Compensation, when needed, is a new operation that can fail.

State the scope of a guarantee precisely. “Create an order once in this database for this key during 24 hours” is verifiable; “the system runs exactly once” usually hides important boundaries and failure modes.

## 19. Expiry limits deduplication in time

Idempotency records consume storage and usually need cleanup. An API may therefore publish a retention window, such as keeping a result for 24 hours. After expiry, the server can no longer promise to recognize a very late retry.

If a client resends an expired key, the operation might run again. Expiry is therefore part of the API contract, not a minor operational detail. The client needs to know the retry window, and high-value operations might require longer identity retention or a separate status lookup by order/reference.

Cleanup must not delete a PROCESSING record whose side effects have not been reconciled. Expiration policy must account for maximum workflow duration, recovery, and retention of sensitive data.

## 20. Failures before and after a side effect are different

A request-validation error detected before the operation starts can usually be returned without recording a completed result. After data has been written or a dependency has been called, a timeout no longer proves that no effect occurred.

The API must decide which failures are final results for the key, which permit another attempt, and how an unknown state is reconciled. Do not delete a key whenever a 5xx occurs: the error may have happened after commit. Also do not replay a transient error forever if the operation never actually finished.

A 4xx or 5xx status is only part of the evidence. Retry policy depends on the operation’s semantics and side-effect state, as explained in the [API error design note](../api-errors-and-problem-details/).

### Recipe 7.16: a retry does not reveal the outcome

The Cookbook’s Recipe 7.16 first checks the initial response before deciding to retry. An error caused by caller input usually needs a correction; a 5xx or lost connection may be temporary, but can still leave the outcome unknown. This is a starting heuristic: do not retry every 5xx, and do not infer “nothing committed” from a timeout. If the operation is POST or has a non-idempotent side effect, a retry needs a key/fingerprint or a way to inspect the earlier result. Put the retry budget in one layer, because retries in an SDK, proxy, worker, and job runner can multiply calls. The delay schedules and deadline design are covered in the [bulk and async note](../api-bulk-operations-and-async-jobs/).

## 21. Implementation boundaries in Go

The handler reads the header, checks syntax, validates the request, and builds plain input data. The service coordinates key claiming, fingerprint comparison, authorization, and the use-case transaction. The repository handles database constraints, transactions, and statements. A model or DTO holds data; it does not open transactions or call services.

~~~go
type CreateOrderInput struct {
    CustomerID string
    Items      []OrderItemInput
}

type IdempotencyScope struct {
    TenantID  string
    Operation string
    Key       string
}

type CreateOrderResult struct {
    OrderID  string
    Replayed bool
}
~~~

These are data shapes only. The service/use case owns the rule that the same key must have the same fingerprint and owns the state transitions; the repository performs the atomic storage operations. The handler maps domain errors to HTTP responses without turning the DTO into a policy object.

Pass the request context into database operations so cancellation and deadlines can reach the driver. But a client disconnect does not undo a side effect that has already committed; the service still needs to record enough state for a later retry to look up.

## 22. Trace an order request after its response is lost

The client sends:

~~~http
POST /orders
Idempotency-Key: "K-91"
Content-Type: application/json

{"customer_id":"c-42","items":[{"sku":"P-7","quantity":2}]}
~~~

Assume the server validates the scope, claims K-91, creates O-730, and stores the 201 result in the same transaction. The database commits, but the response is lost. A retry with the same scope, key, and fingerprint finds the completed record and returns the result for O-730; it does not reserve inventory again.

If the retry arrives before the first request completes, it sees PROCESSING. The server waits for a bounded interval or returns an in-progress response according to the contract; it does not create O-731. If the first transaction rolls back before any side effect occurs, the storage design may allow another request to claim the key.

If the client changes quantity from 2 to 4 but keeps K-91, the fingerprint differs. The server reports key misuse; the client should look up O-730 before deciding whether to submit a new intent with a new key.

## 23. Answer: what if the client reuses a key with a different payload?

Do not run the new payload under the old key, and do not replay the old result as if it represented the new payload. Compare fingerprints before changing data. Under draft -09, when a resource detects a different payload under the same key, it SHOULD return `422`; while the original request is still running, it SHOULD return `409`. Without a fingerprint, the resource cannot detect the changed payload and the draft treats it as a duplicate. Because the document is still an Internet-Draft, the API must publish its specific contract.

The client needs a new key for a new intent, but should first look up the old intent if its outcome is still unknown. Creating a new key immediately after a timeout can create two orders if the first request committed.

## 24. Reversible is not the same as idempotent

Repeating an idempotent operation aims to produce the same intended state; rollback aims to restore a previous state. Writing the old address again might compensate for an update, but if someone changed the address afterward, a blind rollback would erase that newer change.

ETag/If-Match can make compensation conditional for one resource. When an operation affects several services or records, reversal needs coordination and can fail partially. Model it as a separate workflow/compensation concern; do not fold it into the promise of an idempotency key.

For one record, the book proposes a second HTTP request that sets a property back to its previous value. This is safe only if the client still knows that value and the resource has not been changed by someone else in a way that must be preserved. Use a version validator such as ETag/If-Match so the server applies compensation only while the resource is still at the expected version. This is a new conditional HTTP write, not a way to “rewind time.”

To restore a resource after DELETE, HTTP has no standard `UNDELETE` method. The service must retain enough data and publish a separate recovery operation, perhaps `undoDelete`, that accepts the old URI and a validator so it restores only the intended version. If the record was permanently removed or external effects already occurred, the API cannot promise recovery by replaying a request.

The Cookbook's two-PUT example shows the validator changing with each version: the client GETs a resource and receives `ETag: E1`, then replaces a value with PUT and `If-Match: E1`. After the server updates it and returns version `E2`, the compensating request sends the old value with `If-Match: E2`. If the resource has changed again, the undo is rejected instead of erasing a newer edit. The printed example has a header error: it shows `If-Match` in the first response; HTTP uses `ETag` to return the validator, while `If-Match` is a condition on the next request.

For DELETE, the book shows a conditional delete with `If-Match`, followed by a separate recovery command using PUT; a `201 Created` response with `Location` says the resource was created again at its former URI. The command may live under the old resource URI or under a path such as `/rollbacks/users/{id}`; that is an API-contract choice. This spares clients from retaining every detail needed to rebuild the resource, but the service must keep a history long enough to restore it. If one action changed several resources, every dependent service needs its own undo/rollback support; coordinating that is harder and may require an operator or manual help when automated recovery is insufficient.

## 25. Choose a mechanism for the problem you have

Before designing the operation, ask:

1. Does the client know the target resource URI? If so, PUT with a defined representation and a precondition might fit.
2. Does the server choose the ID, or is the operation a command? POST may be right, but retries need an additional idempotency contract.
3. Are two people editing the same resource? Use ETag/If-Match or a version check to detect a stale write.
4. Are the two requests retries of the same intent? Use a key with a scope, fingerprint, lifecycle, replay policy, and expiry.
5. Are all side effects in the same transaction? If not, document how each boundary deduplicates and reconciles.
6. If the outcome is unknown, how can the client look it up? Do not force a new identity while the previous result is unresolved.

## 26. Sources and scope

- *RESTful Web API Patterns and Practices Cookbook*, Chapter 7, Recipe 7.16, physical PDF pp.411–415 (R0411): repeat safety, unknown outcomes after a lost response, the initial-response heuristic, bounded retry configuration, and the internal-log boundary; wait schedules and deadline budgets are explained in the bulk/async note.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 15.6.1–15.6.5: idempotent method effects and the fact that not every server-error status represents a temporary condition.


- *RESTful Web API Patterns and Practices Cookbook*, Chapter 3, recipes 3.6/3.8/3.9, PDF pp.100–115: PUT-create, If-None-Match/If-Match, repeatable writes, and conditional rollback by another HTTP request or a dedicated command; the p113 example puts `If-Match` in a response where RFC 9110 requires `ETag`. Chapter 5, recipes 5.14–5.15, PDF pp.248–255: client-supplied IDs, limits on parallel workflows, create-only PUT, lost responses, ETags, and form clients; pp.248–250 were read in R0243 and pp.251–255 in R0251. The recommendations to use PUT for every write and the p255 `409` status for an ETag mismatch are source-era advice/example errors, not current HTTP semantics.
- [RFC 9562 — Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562.html): the current UUID specification, which replaces RFC 4122 cited by the Cookbook.
- *The Design of Web APIs, Second Edition*, Chapter 9, Exercise 9.3, PDF p.271: a PATCH rescheduling operation must be evaluated according to its update semantics and repeatability.
- *The Design of Web APIs, Second Edition*, Chapter 13 §13.5.6, PDF p.356, Figure 13.11: Merge Patch array replacement compared with changing an individual item through JSON Patch; compare retry and atomicity semantics with [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html) and [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html).
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.2 “Making All Changes Idempotent,” physical PDF pp.275–276: conditional PUT-create with `If-None-Match: *`, conditional replacement with the ETag read by the client, and the author’s recommendation to use PUT for writes. The method recommendation is not a universal HTTP requirement; design the operation’s effect and retry contract explicitly.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.2, physical PDF pp.277–280: refreshed ETags, stale validators and 412, retry after a lost response, 410 Gone, and the author’s proposal to require validators on state-changing writes.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.8, physical PDF pp.306–307: full address-record GET/PUT through an intermediary, with the ETag returned by GET sent in If-Match for the full-resource update.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 13.1.1, 13.1.2, 13.2.2, 15.5.10, 15.5.13, and 15.5.21: idempotent semantics, If-Match/If-None-Match, precondition evaluation, 409, 412, and 422. RFC 9110 permits 2xx for some conditional retries only when the server can determine that the earlier change already succeeded.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§8.8.3, 9.2.2, 13.1.1–13.2, and 15.5.11–15.5.13: ETags as opaque representation validators, strong comparison for If-Match, retry semantics for idempotent methods, and 410/412/404.
- [The Idempotency-Key HTTP Header Field, draft -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09), §§1–2.7, version dated November 21, 2026: keys, optional fingerprints, expiry, in-progress requests, and error guidance. This is an active Internet-Draft, not an RFC or finalized standard.
- [RFC 9651 — Structured Field Values for HTTP](https://www.rfc-editor.org/rfc/rfc9651.html), §3.3.3: structured string syntax referenced by draft -09; RFC 9651 obsoletes RFC 8941.
- [PostgreSQL 18 — INSERT](https://www.postgresql.org/docs/18/sql-insert.html): unique conflicts and the atomic INSERT/UPDATE outcome of ON CONFLICT DO UPDATE; this is PostgreSQL-specific behavior and should not be generalized unchanged to every database.
- [PostgreSQL 18 — Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): a transaction defines atomicity/snapshot scope within a database; it does not include an external service.
- [Go package database/sql](https://pkg.go.dev/database/sql): transactions and database operations accept context; examples here illustrate design and require validation against the actual driver.

- *The Design of Web APIs, Second Edition*, Chapter 9 Exercise 9.3, PDF p.271: repeated effects and concurrency for a PATCH rescheduling operation; compared with [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html), §§2–2.2, and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2 and 13.1.1.

*The Design of Web APIs, Second Edition*, Chapter 12 §§12.5.1–12.5.4, PDF pp.319–321: lost updates, method semantics, business-duplicate detection, and conditional updates with ETag/If-Match.

### Related notes

- [API errors and Problem Details](../api-errors-and-problem-details/)
- [Handler, service, and repository boundaries](../architecture-ports-adapters-and-data-boundaries/)
- [Plain data models and rules in services](../plain-models-and-service-rules/)

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.539 (printed p.501), Exercise 9.3: assess the business meaning of rescheduling, the effect of repeating the request, and protection against concurrent updates; the operation-modeling distinction is covered in the HTTP note.

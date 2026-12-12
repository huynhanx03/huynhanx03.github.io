---
title: "Webhooks: signatures, retries, and duplicate handling"
category: "Go"
tags: ["golang", "api", "webhook", "security", "idempotency"]
description: "Follow a payment webhook from raw payload to durable acceptance; distinguish signatures, replay, retries, delivery IDs, and business effects."
updated: 2026-11-06
translationKey: "go/api-webhook-delivery-signatures-and-replay"
---

The store marks order `ord-482` as paid after receiving an event from its provider. The backend commits the transaction, but the HTTP response is lost on the way back. The provider cannot know how far the application got, so it sends the webhook again. If the endpoint repeats the operation for every request, one event may trigger fulfillment twice.

A valid signature does not solve that situation. A signature helps check whether the payload matches data signed with a secret we trust. It does not tell us whether the event was processed, whether the request is old, or whether the provider will redeliver it. We will follow three layers—verification, delivery acceptance, and applying the effect—using the same event.

The note [Webhooks as a provider-initiated interaction](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) explains the call direction. This note goes deeper into verification, replay, retries, and duplicate handling. For URL fetching and thin payloads, see [input limits and SSRF](/en/notes/go/api-validation-security-and-resource-budgets/).

## 1. One event can produce multiple deliveries

An **event** is something that happened in the source system, such as payment `pay-77` succeeding. A **delivery** is one attempt by the source system to send that event to an endpoint. A retry is another delivery for the same event; an operator-requested redelivery may also send the same identity again.

This distinction helps us choose a deduplication key. If the provider sends the same event again, we want one business record. But two different events about the same payment may be two real changes; we cannot assume the same `object_id` means a duplicate.

## 2. Each layer proves something different

When receiving `POST /webhooks/payments`, the backend may check:

| Layer | Question it answers | What it does not prove |
| --- | --- | --- |
| TLS server | Does the connection reach the hostname with a valid certificate? | That the payload is correct or the event was processed |
| Signature/HMAC | Does the request match the signed data and secret? | Absence of retries/replays; that only one machine holds the secret |
| Protocol timestamp or nonce | Is the signature within its time window, or has the nonce been used? | That the request was not processed if its identity is not stored |
| Durable delivery/event ID | Has this identity already been accepted? | That an external side effect definitely completed |
| Business rule | Does the current state allow this change? | That the provider will not send an older event |

These layers complement one another. None should replace another as proof.

## 3. Verify the exact bytes before trusting JSON

Suppose the provider signs these exact payload bytes:

~~~text
{"id":"evt-77","amount":420000,"currency":"VND"}
~~~

We parse and serialize them again as:

~~~text
{"amount":420000,"currency":"VND","id":"evt-77"}
~~~

A JSON parser sees equivalent data, but the bytes differ because the field order changed. Whitespace, newlines, encoding, or normalization can also change the bytes. The signature must therefore be verified against the exact raw body under the provider’s rules, before parsing or transforming it.

Middleware that parses and rebuilds the body, decompresses it, or normalizes the request can break verification. If there is a reverse proxy, find out whether it changes the body. Keep raw bytes within a size limit, verify them first, and only then decode JSON into data used by the handler or use case.

## 4. HMAC is a shared-secret MAC, not encryption

HMAC uses a secret and a hash function to create a message authentication code (MAC). Sender and receiver compute the HMAC over agreed data; the receiver compares its result with the received signature. In GitHub’s example, `X-Hub-Signature-256` contains an HMAC-SHA256 of the payload and starts with `sha256=`.

HMAC does not hide the body. If TLS terminates at an intermediary, that component can still read the contents. HMAC also does not prove that only one machine signed the request: every service holding the shared secret can create a valid signature. It shows that a party holding the shared secret created a MAC matching these bytes, within the secret’s and protocol’s scope.

Do not invent a header or concatenation format and assume providers use the same one. Use the official SDK when available. If you verify a published format yourself, follow its exact algorithm, encoding, signed bytes, timestamp, multiple signatures during key rotation, and comparison rules.

A **static verification token** is different. A provider may require a token when configuring an endpoint, or specify a shared value in each request. Comparing a static value proves only that the sender knows the shared secret; it does not bind a signature to each body or provide freshness. If the token leaks, someone may replay it. Do not put tokens in URLs or query strings, where they can appear in access logs and telemetry; use the header or challenge step specified by the provider. A signature over the raw body protects a different property: it binds request data to the computed MAC.

In Slack’s example in *Designing Web APIs* (first edition, 2018), each application has its own verification token, and the receiver compares the incoming value with the one it stored. The book calls it a token sent in “plain text”; the key point is that the request carries a reusable static secret, not a MAC computed over each body. HTTPS still encrypts data in transit, but it does not protect a token from logs, a compromised endpoint, or someone who has already obtained it. A static token can therefore be replayed; if it leaks, replace or revoke it through the provider’s mechanism.

## 5. Compare signatures with a MAC-safe operation

If code compares bytes and stops at the first mismatch, execution time may reveal the length of the matching prefix in some environments. This signal is usually hard to measure over a network, but a MAC is authentication data; use a MAC comparison operation instead of writing your own loop or using `==`.

The following example describes only GitHub’s HMAC-SHA256 format; it is not a general validator for Stripe or all webhooks:

~~~go
func verifyGitHubSignature(body []byte, header string, secret []byte) bool {
    const prefix = "sha256="

    if len(secret) == 0 || !strings.HasPrefix(header, prefix) {
        return false
    }

    got, err := hex.DecodeString(strings.TrimPrefix(header, prefix))
    if err != nil || len(got) != sha256.Size {
        return false
    }

    mac := hmac.New(sha256.New, secret)
    _, _ = mac.Write(body)
    return hmac.Equal(got, mac.Sum(nil))
}
~~~

`hmac.Equal` compares MACs without revealing the position of the differing byte. SHA-256 has a known length, so rejecting a header with the wrong length first does not expose the secret. A real handler must also limit the body, select the secret by endpoint/environment, and follow the provider’s error contract. Never log the secret, full signature, or sensitive payload.

## 6. A timestamp narrows the replay window, but does not create idempotency

Some protocols sign a timestamp together with the body. In Example 3-4, the `Stripe-Signature` header contains a timestamp `t` and signature fields such as `v1` and `v0`; this is Stripe’s format, not a generic webhook syntax. Stripe’s library checks the timestamp against a tolerance window. An old request may be rejected once it exceeds the configured window. The server needs a synchronized clock and should not silently disable freshness checks on its online receive path.

But a captured request can still be sent multiple times inside that window. If the signature and timestamp are valid, each independent verification may succeed. Freshness rejects requests that are old enough; storing a delivery identity prevents the same delivery from being processed again.

A **nonce** is useful when the protocol actually issues and signs one and requires it to be accepted once. The server must store used nonces long enough. Without a place to store and check it, “nonce” is only a random string in the payload. Asynchronous webhooks typically rely on a provider-issued delivery/event ID; do not invent a nonce header and expect the sender to follow it.

## 7. Key rotation needs an overlap period

Changing a secret at the sender and receiver at the same instant can reject requests already in flight. A safer transition is usually to install the new secret at the receiver, temporarily accept old and new secrets under the provider’s process, ask the provider to use the new secret, monitor which secret verifies, then remove the old one after the overlap window.

Details vary by provider. Stripe allows a secret roll with a period when two secrets are active; GitHub has a separate secret-update procedure. Application secrets should be scoped by endpoint, test/live environment, and tenant/account where needed. The request must not choose its own secret; the server controls the accepted set. Do not put secrets in source, URLs, logs, metric labels, or caller-visible errors.

## 8. TLS, mTLS, and IP allowlists protect different boundaries

HTTPS protects transport and lets the sender verify the endpoint. HMAC signs the payload under the webhook protocol. **mTLS** adds client-certificate authentication at the connection layer; it does not sign each payload or replace deduplication. It can fit some B2B integrations that need both ends authenticated, but it requires a process for issuing, renewing, distributing trust chains, and revoking certificates. If a load balancer terminates TLS, the backend should trust forwarded certificate headers only when the proxy is in the trust boundary, strips forged external headers, and sets its own trusted header.

An IP allowlist can reduce spoofed requests, but a provider’s address list may change and does not replace signatures. Use it as an additional layer when it can be maintained. Still verify signatures from allowlisted IPs; a `User-Agent` or event name is not proof of origin.

## 9. A delivery ID is different from an event ID

A provider may send a delivery ID for an attempt, an event ID for an event, and an object ID for the business object. Each has a different scope. GitHub says `X-GitHub-Delivery` remains unchanged on redelivery. Stripe recommends storing event IDs to ignore a repeated event; in some cases, separate Event objects can refer to the same object and event type.

CloudEvents defines `source` + `id` as an event identity within the producer’s scope. A producer ensures the pair is unique for distinct events; consumers may treat the same pair as a duplicate. This is the CloudEvents contract and does not automatically apply to providers that do not use CloudEvents.

Choose a key according to the provider’s actual identity and scope, for example `(provider, account, endpoint, delivery_id)` or `(provider, account, event_id)`. Do not use a body hash as a universal identity: valid events may have identical bodies, while the same event may be serialized differently if the provider changes its format.

## 10. Let the database arbitrate concurrent duplicates

Suppose two identical deliveries arrive together. Each request runs `SELECT`, sees no row, and then both update the payment. A separate read does not lock the whole flow. The database must enforce uniqueness at the write, such as a unique key over provider/account/event ID.

The acceptance transaction can insert an inbox row in state `accepted`. Only the request that wins the unique constraint creates processing work; a duplicate learns the identity already exists and does not create another effect. In a race, the uniqueness constraint is the arbitration point; code does not rely on “usually only one request.”

The inbox can retain identity, event type, receive time, state, attempt count, and recovery data. Store raw bodies only when operational/legal needs justify it and encryption, retention, and access controls are defined; payloads can include personal data. Do not store secrets or signatures as business keys.

## 11. An ACK accepts durable responsibility; it does not promise business completion

When a handler returns `2xx`, the provider usually understands that the delivery was accepted. If the handler returns `2xx` before the body/inbox is durably stored, the process can crash and the event disappears: the sender thinks it is delivered, while the receiver has no copy to process.

If inbox persistence commits but the response is lost, the sender may retry. The next request sees the unique key and can ACK again without repeating the side effect. If the provider allows asynchronous processing, place the ACK after durable acceptance and before long-running work.

If the database/queue is failing and the event is not durable, return a temporary failure under the provider’s policy to request a retry. But read the policy first: some services do not retry automatically and require manual redelivery or separate operations. The same HTTP status does not have the same consequence at every provider.

## 12. A timeout leaves the sender’s outcome unknown

Follow this timeline:

1. The provider sends delivery `evt-77`.
2. The backend verifies the signature, inserts the inbox row, and commits.
3. A worker marks order `ord-482` as paid.
4. The backend sends `204`; the connection drops before the provider receives it.
5. The provider does not know whether steps 2–4 succeeded and sends the event again.
6. The receiver sees unique key `evt-77`, creates no second job, and returns `2xx`.

The timeout at step 4 does not prove the receiver rolled back; it only means the sender received no confirmation. This is the same “outcome unknown” boundary in [API requests and retries](/en/notes/go/api-errors-and-problem-details/): clients need stable identity, and servers need idempotent handling.

If `markPaid(orderID)` runs before the event ID is stored, step 5 may repeat the side effect. If we record `processed` before the side effect and the process crashes, the event looks complete although the order did not change. Coordinate the inbox with the business transaction or a recovery mechanism.

## 13. Retry is part of each provider’s contract

Do not infer that “all webhooks retry with exponential backoff” or “all 4xx responses stop retries.” Stripe currently describes automatic retries up to three days in live mode; sandbox and manual redelivery have separate windows. GitHub recommends returning `2xx` within 10 seconds and requires operators to redeliver missed deliveries; its documentation says failed deliveries are not automatically redelivered. These product policies can change.

Operations should record which status counts as ACK, retry schedule, manual redelivery, disabled endpoints, event retention, and how to detect pending deliveries. Recheck the policy when changing provider or environment. Do not use Stripe’s schedule as an assumption for GitHub or vice versa.

## 14. Respond quickly with asynchronous processing

Webhook handling may involve database queries, calling fulfillment, sending email, and updating reports. Doing all of this before responding risks the provider deadline; a retry may arrive while the first request is still running.

A common flow is: read a size-limited body → verify → parse the minimum envelope → durably write an inbox/outbox row → ACK → let a worker process it. The worker retries internal work under its own policy. But an in-memory queue is not durable acceptance: a crash loses the job. Use a database/outbox or persistent broker and state which commit guarantees the work survives restart.

## 15. An inbox does not make an external side effect “exactly once”

If updating a payment and marking the event processed share one database transaction, both can commit or roll back together within that database. Calling an external fulfillment service is outside that transaction. The process may fulfill successfully and crash before storing `processed`.

Risk-reduction options include:

- Send the same business idempotency key to a downstream API if it supports one.
- Write an outbox intent in the same transaction as the internal update, then relay it from a worker.
- Use a state machine such as `accepted → processing → completed/failed`, with leases or recovery jobs.
- Reconcile against authoritative state if it is unknown whether the external effect occurred.

Do not mark `processed` before the effect, and do not assume marking afterward closes the crash window. “Exactly once” must name its scope and the component providing it; across HTTP, a database, and an external service, retry, idempotency, and reconciliation usually work together.

## 16. Events can arrive out of order

Suppose the provider sends `payment.succeeded` and then `payment.refunded`. If the refund arrives first because of network delay or parallel workers, a naive handler could set state to `paid` after the money was refunded.

A `created` timestamp may not be enough to order events: different events can share its resolution, semantics depend on the provider, and an old event can be redelivered late. If the contract has an aggregate sequence/version, use it to reject stale updates. Otherwise use valid business transitions or retrieve current provider state through a trusted API base.

Do not discard an event only because its timestamp is old if it is an audit fact; store it without moving the current state backward. Event history and current-state projection are different concerns.

## 17. Thin payloads reduce data; an arbitrary URL can create SSRF

A webhook can simply say “resource `pay-77` changed,” then the receiver retrieves details through an authenticated API. A thin payload reduces sensitive callback data but adds a request and does not authenticate the delivery or prevent replay.

The book illustrates this with Gmail: a notification carries a mailbox address and `historyId`, then the client calls `history.list` to retrieve changes. In the current Gmail API documentation, push notifications go through Cloud Pub/Sub; `message.data` is base64url-encoded JSON containing `emailAddress` and `historyId`. This is a synchronization cursor, not the full email. The application still needs to authenticate its Pub/Sub ingress, call Gmail with suitable OAuth authorization, persist the cursor after processing, and keep a fallback sync path: notifications can be delayed or dropped, and an expired `startHistoryId` can require a full sync.

If a payload carries a URL, fetching arbitrary URLs can let an attacker target `127.0.0.1`, private networks, IPv6 link-local, cloud metadata, or an internal endpoint. A valid signature only proves the provider signed the payload; it does not make the URL safe, especially if an upstream account can cause the provider to emit user-controlled content.

Prefer receiving a resource ID and constructing the URL from a fixed provider API base. If a URL is unavoidable: allowlist scheme/host; validate IPv4/IPv6 after DNS resolution; ensure the client connects to the checked IP to prevent DNS rebinding; disable redirects or reapply policy on each redirect; block private/link-local/loopback/metadata; limit timeout, body, and egress; never forward cookies/API credentials to another host. See the [SSRF note](/en/notes/go/api-validation-security-and-resource-budgets/).

## 18. Limit body size and process only supported events

A valid signature does not make the body small or schema-correct. The endpoint still needs a byte limit before reading into memory, a request time limit, only the needed event subscriptions, appropriate schema parsing, and event type/action checks before calling a use case.

A new JSON field is not necessarily a security error; the provider may extend its schema. But code should not default to “processing” an unknown event. A verified but unsupported event can be stored/quarantined and ACKed to avoid infinite retries if policy permits. Malformed JSON, a missing/invalid signature, or an unidentifiable envelope should fail closed and be logged safely. Status depends on the provider: one retries `4xx`, another may ignore it.

## 19. Separate the Go handler boundary from service decisions

The handler owns HTTP method, raw-body limits, provider signature verification, envelope decoding, and passing a verified delivery to the use case. The use case/service owns state rules, unique keys, payment updates, and repository/outbox coordination. A `VerifiedDelivery` struct carries data; it does not decide transitions.

This is an order-of-operations outline, not an adapter for all providers. `verifyGitHubSignature` in section 5 illustrates GitHub HMAC; for Stripe, use the official Stripe Go library because header, timestamp, tolerance, and multiple signatures during secret rolling belong to that protocol. Read the body with a limit before verification:

~~~go
r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
raw, err := io.ReadAll(r.Body)
if err != nil {
    var tooLarge *http.MaxBytesError
    if errors.As(err, &tooLarge) {
        http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
        return
    }
    http.Error(w, "cannot read payload", http.StatusBadRequest)
    return
}

if !verifyGitHubSignature(raw, r.Header.Get("X-Hub-Signature-256"), secret) {
    http.Error(w, "invalid signature", http.StatusBadRequest)
    return
}

var event ProviderEvent
if err := json.Unmarshal(raw, &event); err != nil {
    http.Error(w, "invalid event", http.StatusBadRequest)
    return
}

delivery := VerifiedDelivery{
    Provider:   "github",
    DeliveryID: r.Header.Get("X-GitHub-Delivery"),
    EventType:  r.Header.Get("X-GitHub-Event"),
    EventID:    event.ID,
    RawBody:    raw,
}
if err := receiver.Accept(r.Context(), delivery); err != nil {
    http.Error(w, "temporarily unavailable", http.StatusServiceUnavailable)
    return
}
w.WriteHeader(http.StatusNoContent)
~~~

This shortened example makes ordering visible; import `errors` to distinguish `*http.MaxBytesError` from other body-read errors. A real system must validate missing/malformed identity headers, map oversized-body errors to `413`, scope secrets by endpoint/environment, persist raw bodies only if needed, and have `Accept` create the inbox row under a unique constraint. If `Accept` fails before durable storage, return a temporary error under provider policy. If the delivery exists, it should report a duplicate so the handler can ACK without repeating the side effect.

## 20. Follow the order example end to end

Suppose the store receives event `evt-77`, delivery ID `del-913`, account `merchant-4`, reporting that `pay-77` succeeded. The invariant is that each stored event identity creates at most one internal payment transition; an out-of-order event cannot move state from `refunded` back to `paid`.

| Time | Request or state | Action |
| --- | --- | --- |
| 10:00:00 | Provider sends `evt-77` | Backend reads bytes, limits size, verifies signature |
| 10:00:00.020 | Signature is valid; `(stripe, merchant-4, evt-77)` is absent | Transaction inserts `accepted` inbox row and records worker work |
| 10:00:00.050 | Commit succeeds | Handler returns `204`; worker runs later |
| 10:00:00.051 | Response is lost | Provider does not know the backend durably accepted it |
| 10:00:03 | Same event arrives again | Signature is valid; unique key exists; no second job; return `204` |
| 10:00:04 | Worker handles first event | Use case checks state and updates payment in the appropriate transaction |

Both signature verifications succeed. Only the first creates the inbox row. The second is not a bad request; it is a normal retry after the sender’s outcome became unknown. The receiver completes the exchange by ACKing the stored duplicate.

## 21. Change one condition to test the model

An attacker replays the same signed request before its timestamp tolerance expires, but the receiver has not stored its delivery ID. Signature and freshness may pass; if the receiver verifies only the signature and immediately processes, the event still runs. Once the ID is stored under a unique constraint, the replay with the same identity becomes a duplicate.

Now change the delivery ID but keep the body/event ID. If the provider guarantees a stable event ID across retries, event-ID deduplication still blocks it. If we deduplicate only by delivery ID and the provider assigns a new delivery ID on redelivery, the business duplicate can slip through. We must know each identifier’s semantics. CloudEvents uses `(source,id)`; Stripe uses event ID; GitHub keeps its delivery header on redelivery. Do not copy one provider’s rule to another.

Finally, a new event `evt-78` says a refund happened but arrives before `evt-77`. A uniqueness constraint cannot order business events. The use case needs valid state transitions or reconciliation with the provider; deduplication and ordering are separate problems.

## 22. Observe deliveries without exposing data

Log enough metadata to investigate: provider, internal endpoint ID, delivery/event ID, event type, verification status, attempt count, receive time, queue time, and result. Do not log signing secrets, full authorization headers, signatures, tokens, or payloads containing personal data. If payload retention is needed, encrypt it, restrict access, and set a retention period.

Metrics should show signature failures, duplicates, inbox insert failures, backlog age, internal retries, unsupported event types, processing latency, and effects awaiting reconciliation. An alert on a growing backlog or old event is more useful than watching only `2xx` rates: an endpoint can ACK quickly while its worker is dead.

Define recovery: find failed provider deliveries; determine whether the provider retries automatically; redeliver after the receiver is ready; know whether redelivery keeps the ID; then reconcile against authoritative payment state. Limit access to redelivery tools because they can trigger real business processing.

## 23. Check your understanding: does a valid signature stop an event from running twice?

No. A signature checks integrity and evidence of the secret under the protocol; it does not record that the request ran. A timestamp only narrows acceptance if the provider signs it and the receiver checks freshness; a request can still be replayed in that window.

To avoid applying an event twice, the receiver needs a stable identity under the provider contract, must store it with a unique constraint before ACKing, and must make the side effect idempotent or recoverable. For effects outside the database, use a downstream idempotency key, an outbox, or reconciliation; an inbox alone does not make an external call “exactly once.”

## 24. Sources and scope

Sources from *Designing Web APIs* (first edition, 2018), Chapter 3, “WebHooks Security,” “Verification Tokens,” “Request Signing and WebHook Signatures,” “Mutual Transport Layer Security,” “Thin Payloads and API Retrieval,” and “WebHook Security Best Practices” (PDF pp.56–59), and *Designing Web APIs, Second Edition*: Chapter 2, “Event-Driven APIs” and “WebHooks” (PDF pp.23–40); Chapter 3, the corresponding webhook security sections (PDF pp.41–60); and *The Design of Web APIs, Second Edition*, Chapter 14 §§14.6.6–14.6.8 (PDF pp.388–390) on sensitive data, authentication choices, acknowledgements, and redelivery. REST, OAuth, and streaming remain in their specialist notes; this note covers only webhook authentication and delivery.

Current implementation details were checked against [Stripe Webhooks](https://docs.stripe.com/webhooks), the [official stripe-go webhook library](https://github.com/stripe/stripe-go/blob/master/webhook/client.go), [GitHub signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks), [Gmail push notifications](https://developers.google.com/workspace/gmail/api/guides/push), [Gmail history.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list), the [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), Go [`crypto/hmac`](https://pkg.go.dev/crypto/hmac) and [`net/http`](https://pkg.go.dev/net/http), and [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html). Retry policy, headers, tolerance, redelivery, and event identity are provider-specific contracts; verify them again when an integration changes.

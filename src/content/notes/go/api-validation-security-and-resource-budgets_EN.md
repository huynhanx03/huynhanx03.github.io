---
title: "Validation, Security, and Resource Budgets for Go APIs"
category: "Go"
tags: ["golang", "api-security", "validation", "ssrf", "resource-limits"]
description: "Follow untrusted input from an HTTP request to costly work and outbound calls, then place limits at the boundaries that can enforce them."
updated: 2026-11-27
translationKey: "go/api-validation-security-and-resource-budgets"
---

An API lets a customer register a webhook by sending a URL. The server stores that URL and later calls it to report an event. One day, a request changes the URL to an address that only the server can reach. The URL may still be syntactically valid. The danger is that the server is using its own network access to follow a destination chosen by a customer.

This is one form of **SSRF** (*Server-Side Request Forgery*). The weakness begins earlier, though: the API has not decided what input it will accept, how much CPU, memory, time, or connection capacity each request may consume, or where the server is allowed to connect. We will follow those boundaries from request parsing through an outbound call. This note builds on [HTTP operations and representations](/en/notes/go/api-http-operations-and-representations/) and uses [context](/en/notes/go/context/) to propagate deadlines.

## 1. Valid syntax does not mean safe input

Suppose an endpoint accepts a batch of invoices, decodes JSON, writes them to a database, and calls a tax service. The request can be valid JSON and still contain 200,000 invoices. A URL can be parseable and still point to an internal address. An email address can have the right shape while the caller has no permission to change the corresponding account.

Those are different decisions. If we gather them under one function named `Validate` and assume that anything passing it is safe, we miss the most useful question: **valid for which purpose, within what limits, and for which action?**

## 2. Four checks answer four different questions

Separating the decisions makes it clearer what each check must establish:

| Layer | Question | Example |
| --- | --- | --- |
| Syntax | Can the data be parsed into the expected shape? | JSON has an `items` field; a URL has a scheme and host |
| Data bounds | Are size and count within the resource budget? | Body stays below a limit; a batch has at most N elements |
| Business meaning | Is the value valid in this workflow? | The end date does not precede the start date |
| Permission and destination | May this actor perform the action on this object or destination? | The user owns the order; a webhook calls an approved partner |

An earlier layer does not replace a later one. `url.Parse` can split a URL into components; it does not establish that the host is allowed. JSON Schema can describe `maxItems`; it does not make the server reject a request unless the implementation runs a validator. A well-formed email address can still belong to a different account.

## 3. Put each rule where enough context exists

The handler receives data from outside the application. At that boundary, check protocol limits such as body bytes, content type, and basic structure so a request cannot make the decoder consume unbounded resources. A DTO holds fields and JSON tags; under the [plain-data model convention](/en/notes/go/plain-models-and-service-rules/), it does not contain business logic or a validation flow.

The use case or service owns business rules: for example, the maximum order size, permitted date range, whether an actor may create a webhook, and which account may configure it. The outbound adapter creates connections under the network policy: host, port, DNS, timeout, redirect, and response size. Each layer makes an explicit decision instead of assuming another layer already protects everything.

A protocol bound can be reused, but a business rule belongs beside the action it protects. For example, `maxItems=100` for an import endpoint is part of that endpoint's contract; it is not a reason to add a `Validate()` method to an invoice model.

## 4. Reject early, before work becomes expensive

Consider a request's processing order:

1. Read headers and body from the network.
2. Decode JSON and allocate strings, slices, and objects.
3. Check permissions and business rules.
4. Write to a database or call another service.
5. Build the response.

If we discover a 100,000-item batch only at step 3, the server has already read and may have allocated memory for the entire body. If we wait until step 4 to notice that the request will cause 10,000 tax-service calls, the upstream resources have already been consumed.

Place inexpensive checks before costly steps: bound body bytes before decoding; bound element counts while reading or immediately after reading a bounded structure; check permissions before side effects; set a deadline before waiting for another system. A final limit is a backstop, not a reason to omit limits at earlier layers.

## 5. Bound the body before decoding JSON

`http.MaxBytesReader` wraps a request body and returns an error if a read exceeds the limit. It limits bytes actually read, so it is still useful when `Content-Length` is absent or cannot be trusted. `Server.MaxHeaderBytes` limits headers and the request line; it does **not** limit the body.

The following example shows where the body limit belongs. The 64 KiB value is only an illustrative limit for a small webhook configuration; a real endpoint needs a bound based on the valid data it must accept.

~~~go
const maxWebhookConfigBytes = 64 << 10 // example: 64 KiB

func decodeWebhookConfig(w http.ResponseWriter, r *http.Request) (CreateWebhookRequest, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxWebhookConfigBytes)
	defer r.Body.Close()

	var input CreateWebhookRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&input); err != nil {
		return CreateWebhookRequest{}, err
	}
	return input, nil
}
~~~

In a complete handler, distinguish `*http.MaxBytesError` from malformed JSON so the response is appropriate; a body-limit failure will usually map to `413 Content Too Large`. Also reject trailing garbage or a second JSON value after the first object. `DisallowUnknownFields` is a choice that makes the contract stricter, not a size limit. Every body-reading path must use the limit, and the body must be closed when processing is done.

## 6. Bound the structure inside the body

A small body can still request substantial work if it contains many small elements, many arbitrary properties, or deeply nested structures. The contract should limit dimensions that can increase cost: string length, property count, array length, nested-list length, operations per batch, and nesting depth when the format or parser exposes a way to control it.

JSON Schema 2020-12 has keywords such as `maxLength`, `maxItems`, `maxProperties`, `minimum`, and `maximum` to describe some of these bounds. They make a contract easier to read and can help generate clients, but the runtime must actually validate the request. Validators may also configure `format` differently; a schema does not replace business validation or authorization.

For a large array, decoding the entire value into a slice and counting afterward may already use most of the memory we wanted to save. If the item count is the main risk, decode as a stream and stop at the limit, or use a sufficiently small body cap to bound total work before decoding. If compressed input is accepted, limit both the transmitted bytes and the bytes after decompression; a limit on compressed data does not bound how much it expands.

## 7. Bound queries, uploads, and multiplied work

The body is not the only source of cost. A `page_size=1000000`, thousands of IDs, a query with many combined filters, a huge upload, or a batch endpoint can make the database, CPU, or memory do more than the caller expects.

Set caps on page size, ID count, batch elements, file size, and operations per request. When a read can grow with the number of records, use pagination or another bounded continuation mechanism. For file content, enforce the actual size while reading; do not rely only on a size header supplied by the client.

If one request creates N queries or N SMS messages, reason about its cost as a function of N. A single HTTP request can create thousands of downstream jobs. A request-count rate limit will not stop every form of fan-out; a batch-size or per-operation budget may still be needed.

## 8. A request budget must include time spent waiting

A byte limit does not help if a handler waits forever for an upstream service. An overall deadline can bound the time the request is allowed to spend, while individual downstream calls can have shorter child deadlines so the request retains time to finish its remaining work.
In Go, `context.WithTimeout` creates a context that can be canceled when its deadline expires. Database calls or HTTP clients must accept and propagate that context; merely creating a context does not stop work in an adapter that ignores it. Call the cancel function to release the timer and context resources when the operation finishes. `http.Client.Timeout` can also bound an entire outbound request, including connection setup, redirects, and reading the response body; a value of zero means no timeout. The response-byte limit is a separate budget whichever approach we use.

~~~go
func (s *WebhookService) SendTest(ctx context.Context, target Target) error {
	callCtx, cancel := context.WithTimeout(ctx, 2*time.Second) // example based on an SLO
	defer cancel()
	return s.sender.Send(callCtx, target)
}
~~~

Two seconds is not the right default for every service. Choose deadlines from the service-level objective, observed processing time, and remaining hops. A timeout limits waiting, but CPU work or a library that does not observe context cancellation may continue; keep work finite and propagate cancellation to the places that can honor it.

## 9. Limit concurrency and rate according to cost

A rate limit bounds how often requests arrive; a concurrency limit bounds how many tasks run at once; a quota bounds total consumption over a period. They address different ways requests compete for resources.

An email endpoint may use little CPU but incur a charge for each call. A reporting endpoint may use no paid provider but hold CPU and connections for several seconds. Depending on the behavior, we may combine limits by actor or tenant, limits on sensitive operations, a worker pool, a semaphore, a bounded queue, or a provider spending cap.

When a queue is full, the system must reject or defer work according to the contract; an unbounded queue merely turns immediate overload into steadily growing memory use. A `429 Too Many Requests` response can include `Retry-After` to tell a client when to wait; the status code does not implement rate limiting on its own.

### Quotas need a client-facing explanation

*The Design of Web APIs* illustrates a money-transfer service that limits the number of requests per consumer in a minute. The gateway returns `429 Too Many Requests` after a client reaches its limit; `Retry-After` helps the client decide when to try again. Limits may differ by service tier and change with load, cost, or infrastructure. Describe a quota as the current operational policy, not a promise that a particular request will be accepted; coordinate API teams and the gateway operators so limits do not conflict.

The book’s `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` examples are provider-defined conventions, not a universal standard header set. RFC 6648 does not recommend the `X-` prefix for new extensions. As of 27 November 2026, the IETF HTTPAPI working group has Internet-Draft `draft-ietf-httpapi-ratelimit-headers-12`, published on 20 November, which proposes `RateLimit-Policy` and `RateLimit`. It remains a work in progress, not a completed RFC or standard. If implementing the draft, pin the version, track changes, and make clients tolerate absent fields. When a response contains both `Retry-After` and `RateLimit`, draft-12 requires `Retry-After` to take precedence; the `RateLimit` effective window may be ignored.

The Chapter 13 API-efficiency summary returns to the same principle: a limit helps both client and provider only when the contract explains what happens after the quota is exceeded. Treat `429`, `Retry-After`, and quota fields as an agreement among the API, gateway, and client; a header does not enforce load shedding on its own.

Rate limiting also does not replace bounds on payload size, page size, concurrency, or cost. One reporting request may cost more than many simple reads; a policy may need to account for the operation, actor/tenant, or consumed resource rather than counting requests alone. See [query budgets and page size](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for the distinction between those controls.

## 10. Combine limits into an operable budget

An endpoint may need several simultaneous bounds: header bytes, body bytes, field lengths, item count, page size, elapsed time, open connections, upstream-call count, and per-tenant usage. Tie each limit to a resource cost and a clear configuration owner.

`http.Server.ReadHeaderTimeout` protects the time spent reading headers; `ReadTimeout` covers reading the whole request; `WriteTimeout` bounds response writes; and `IdleTimeout` bounds how long a keep-alive connection waits for its next request. Each field has a different scope. For example, `MaxHeaderBytes` alone does not stop a large body, and a server timeout does not set a bound on an outbound service call.

If limits are too high, they have little effect; if they are too low, valid data is rejected and users see errors. Start from the product contract and the largest input the endpoint needs, then observe distributions of size, duration, fan-out, and cost. Use measurements to tune the limits, but do not log sensitive payloads just to measure them.

## 11. Decide which data and operations need to exist

*The Design of Web APIs* encourages us to ask first whether sensitive data or operations need to appear in the API at all. Sensitive data is not limited to card numbers or passwords: names, phone numbers, addresses, locations, and combinations of fields that identify someone can cause harm if disclosed. Sensitivity depends on context and should be confirmed with people responsible for security, privacy, or legal review.

If a mobile client does not need a phone number to display a profile, the response should not include it. If there is no use case for reading a profile, there is no need to create that operation just because the database has a profile field. Removing a field or operation reduces the places where data can be read, cached, logged, or sent to another system.

A workout response may need the date, activity type, and duration to show a training history, but it does not necessarily need to return every GPS coordinate with its timestamp. A coordinate sequence can reveal a route, daily routines, and where someone tends to start or finish. If a feature only needs a summary, return the summary; if another feature truly needs the map, design permissions and an operation for that detailed data.

Minimization does not mean removing data until the product stops working. First identify the actor, purpose, and data needed for that purpose; then reduce detail or choose a different operation if it still meets the need.

### Exercise 12.1: GPS can be sensitive and still serve a real purpose

In the Appendix 18 solution, a patient’s name, phone number, email, and birthday are identifying data whose inclusion should be questioned. GPS depends on the purpose: a coordinate trail can reveal where someone went, but it may also be needed to calculate route distance or difficulty. If consumers only need the result, the API can return the calculated distance and indicators instead of the full trail; if a use case truly needs a map, detailed data needs an appropriate access boundary. Ask who uses each field and why before removing it. For a shared operation, one option is to limit what users who do not own the profile can receive; this is a decision about purpose and access, not a rule to remove GPS from every product.

## 12. Reduce sensitivity and separate actions with different risks

The book gives examples of reducing data: replace a full card number with its last four digits; keep the cardholder's name but remove their phone number and address; replace merchant names with categories such as “restaurant”; or group exact amounts into ranges such as “low,” “medium,” and “high.” Each reduction changes how the data can be used. When a partner needs to compute on amounts without seeing them, homomorphic encryption is a specialized option: it allows computation on encrypted data but brings complexity and is not the default for every API.

If one operation both changes ordinary information and approves a sensitive transaction, separating it into distinct operations can clarify permissions, auditing, and workflow. The book illustrates separating **review of an unusual transfer** from **executing the money transfer**: a consumer may be allowed to initiate a transfer without being allowed to approve a high-risk case. The two operations need their own input rules, permissions, and side effects.

A system may also reserve a dedicated money-transfer administration API for staff handling exceptions while a regular transfer API serves other consumers. Separate APIs can help limit the consumer set and the scopes granted, but separation does not itself protect data or guarantee correct implementation. Each API still needs to support the relevant actor’s complete use case; splitting can reveal a missing workflow step, such as who approves an exception and how the initiator learns its outcome. A separate endpoint is not authorization: the implementation still has to choose the response properties and check permission before each side effect.

Bulk is a separate capability that should be granted deliberately. Section 13.7.7 of *The Design of Web APIs* gives the example of a partner allowed to create multiple applications in one request while a mobile app may create only one at a time. Do not infer bulk permission from permission to create one item: a scope such as `application:create:bulk` can restrict the actor and operation, but the server still has to check each item's tenant, ownership, state, and business rules before writing. If policy requires all-or-nothing behavior, validate the whole batch before side effects or use a real transaction within the boundary it protects.

## 13. HTTPS protects one hop; it does not erase every copy

HTTPS encrypts data between the two TLS endpoints of one hop: the places where that connection begins and is decrypted. The URL and body may still be recorded by a client application, reverse proxy, API gateway, access log, trace, or support system. When TLS terminates at a proxy, that proxy can see the plaintext before forwarding the request over the next hop.

For each sensitive field, ask whether it appears in a URL, body, response, exception, log, metric, or trace. Redact or omit it from logs, restrict who can see telemetry, and keep secrets out of error messages. HTTPS remains necessary for credentials and data in transit; it does not replace controls at the endpoint or storage locations.

If an intermediary such as a gateway must not read some fields, application-layer encryption can protect content until it reaches the intended component that holds the key, but the endpoints still see plaintext. A signature can help detect a changed payload or verify its source under a chosen key model; it does not hide the content, grant business permission, or prevent replay by itself. Distinguish the goal, key lifecycle, and verification point; use reviewed mechanisms instead of designing cryptographic algorithms yourself.

Figure 12.6 traces a request from the consumer’s application, across the Internet and gateway, to the provider’s API. HTTPS protects each hop between its TLS endpoints; it does not stop an application, gateway, access log, or support system from recording the URL or body. Consider components outside the provider’s control as well as the consumer’s, then trace where data is decrypted, stored, or written to telemetry.

Exercise 12.2 presents a public lookup endpoint such as <code>GET /identifiers?id=…&amp;country=BRA</code>. If the identifier format is predictable, a caller can try many values and use the response to confirm whether an ID exists. Query data can also appear in browser history, access logs, proxies, and telemetry. Moving sensitive criteria into a body, such as <code>POST /identifier-searches</code>, can reduce URL exposure but does not stop enumeration: the endpoint still needs a clear access purpose, appropriate authorization, rate/cost limits, and a response that does not reveal extra data. If the body is sensitive, the logging policy must still redact or omit it.

Before adding encryption or signatures, agree with the security owner on whether to protect the whole request/response or selected fields, whether to apply it to every consumer or only a specific risk, which components are encrypted or signed, and how consumers obtain, exchange, rotate, or revoke keys. Document those choices at the operation, request, response, or property level so integrators know how to produce and process the data. With an HTTP message signature, the signer must explicitly choose the components it covers; the verifier can rely only on what is actually protected. Replay prevention needs a separate rule, such as a single-use nonce or an expiry checked by the receiver. If a design needs both confidentiality and tamper detection, encryption and signatures can be combined through a defined protocol; document who encrypts, signs, decrypts, or verifies, and which keys they use.

## 14. POST does not make data secret by itself

Query strings often appear in access logs, browser history, and telemetry. Do not put a bearer token in a URI query; RFC 6750 discourages this transport because URLs are likely to be recorded. If search filters contain sensitive data, they can move out of the URL and into a body, for example `POST /holders/search`. Do not reuse `POST /holders` if that route means creating a holder; a separate search path makes the query operation clear. If the product’s resource model is easier to explain with a search resource, a name such as `/holder-searches` is another option. The path does not decide privacy: bodies can also be logged, so changing GET to POST does not replace log policy, storage encryption, or access control. Credentials in an `Authorization` header must also be redacted from logs.

An identifier issued by another system, such as a personal identity number, may be widely known and should not appear in a path merely because it is unique. Use an internal holder ID for resource operations, then provide a controlled search operation that maps the external identifier to that internal ID. An internal ID avoids placing a direct identifier in the URL; it may still appear in logs and does not prove the caller may read the object.

An ID that is hard to guess is not proof of ownership. A body is still untrusted input and still has to be checked against the principal, tenant, and operation, as covered in [authentication, authorization, and tenant isolation](/en/notes/go/api-authentication-authorization-and-tenants/). This note focuses on where data can leak and how to bound the cost of processing it.

## 15. Errors and telemetry should help without creating another leak

Clients usually need to know what is wrong with a request and how to fix it; they do not need a stack trace, internal hostname, IP address, SQL query, or credential. Internal logs need enough detail to investigate but should not store access tokens, full webhook URLs with secret query values, personal bodies, or unfiltered upstream responses.

Instead of recording a full URL, log an integration ID, a normalized host if policy allows it, elapsed time, byte count, and a categorized error. Instead of returning an endpoint's response body verbatim, return a stable result such as “webhook destination did not respond in time” and a reference ID. Even response timing or length can help a caller probe an internal service, so avoid making the API a response proxy for the target.

## 16. SSRF makes the server call on the client's behalf

Server-Side Request Forgery happens when server functionality uses caller-controlled data to create a request to a destination that is not properly controlled. Common examples include fetching an image from a URL, link previews, webhook configuration, callback integrations, and customizable SSO.

The caller does not need direct access to the internal network. They only need to make a server with broader network permissions send the request for them. The destination might be localhost, a service in a VPC, an admin page, or a cloud infrastructure metadata service. If the API returns the fetched content, the flaw can expose data; if it returns only timing or error codes, it may still reveal whether a port or service exists.

## 17. Why is checking the URL once not enough?

A URL has several parts: scheme, userinfo, host, port, path, query, and fragment. A parser separates those parts according to its rules. It does not decide whether the host belongs to a trusted partner, which IP DNS will return when the connection is made, whether that IP is internal, or whether the request will be redirected to another host.

`net/url.Parse` is for parsing URLs; the Go documentation says a URL can be relative or absolute, and a hostname without a scheme may be ambiguous. A successful parse is not a security policy. Comparing raw URL strings with a prefix is not an allowlist either: userinfo, dots, ports, or alternate representations can make a string misleading. The parser itself also needs updates: Go published GO-2026-4601 for insufficient validation of the `net/url` host/authority component. The advisory lists releases before Go 1.25.8 and Go 1.26.0 prereleases before 1.26.1 as affected. A parser patch fixes that specific defect; it still does not replace destination policy.

DNS adds a time boundary: if code checks one address and the HTTP client resolves the host again, it may connect to a different address than the one checked. Redirects can also change the destination after the first check. Apply the policy to the actual destination of every hop, not only to the original URL.

## 18. Design outbound calls for the actual use case

If the application calls only a known set of partners, prefer receiving an `integrationID` instead of an arbitrary URL. The server looks up configuration it controls and builds the scheme, host, port, and path for the required operation. Match a normalized host against an exact allowlist; define redirect, DNS, port, and accepted content policies as well.

If the product truly must call user-selected URLs on the public internet, the risk surface is larger. Use a maintained parser and explicit scheme/port policy; reject loopback, private, link-local, multicast, and metadata destinations; check both IPv4 and IPv6; bind the connection to the IP that was checked so DNS rebinding cannot change the destination between validation and dialing. Disable automatic redirects or revalidate every redirect target. Add an egress firewall or network isolation so a code mistake still cannot reach sensitive networks.

Every outbound request needs a deadline, an actual response-read limit, a retry limit, and a concurrency bound. `http.Client.Timeout` also covers response-body reading; when reading a stream directly, stop at the actual byte threshold instead of trusting only a `Content-Length` supplied by the destination. For example, read at most one byte beyond the limit so an oversized response can be detected without buffering it all:

~~~go
const maxResponseBytes int64 = 256 << 10

defer resp.Body.Close()
body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
if err != nil {
	return err
}
if int64(len(body)) > maxResponseBytes {
	return ErrResponseTooLarge // an internal error defined by the use case/adapter
}
~~~

Do not send arbitrary credential headers, do not forward returned bodies or headers unchanged, and close the response body. These controls complement each other: the application allowlist describes a valid destination; network egress limits the impact if the application policy is wrong.

## 19. A safer Go webhook data flow

One request path can divide responsibilities like this:

| Step | Layer | Decision |
| --- | --- | --- |
| Receive request | Handler | Bound the body before decoding; check content type, name length, count, and structure |
| Create configuration | Use case | Confirm the actor can configure a webhook for the tenant; accept only supported integrations |
| Build request | Outbound adapter | Get the host from trusted configuration; use a defined scheme/port/path; set a deadline and response cap |
| Connect | Egress/network | Allow only necessary network routes; block metadata, loopback, and unneeded internal networks |
| Log/return result | Telemetry/handler | Record an integration ID and categorized error; do not return a raw body or URL containing secrets |

The handler can use `MaxBytesReader` before `json.Decoder`; the use case still checks permission and configuration meaning; and the adapter must not accept any URL and treat successful parsing as enough. Model/config structs contain only the required fields; they do not connect to the network or decide policy themselves.

## 20. Trace the example: a parseable URL is not an allowed destination

Suppose tenant **north** registers a webhook for `invoice.paid`. The endpoint accepts a URL from the client, stores it, and sends a test request. The API process can connect inside its VPC and can reach the cloud metadata service. For this example, the contract sets illustrative limits: a 64 KiB body, at most 20 event names, rules nested no more than 3 levels; one outbound test call has a 2-second deadline and a 256 KiB response cap. The product chooses these values; they are not universal recommendations.

| Request under review | Decision in order | What is allowed to run? |
| --- | --- | --- |
| 8 KiB configuration, 3 events, 2-level rule, approved integration | Read body, decode, check tenant and policy; only then test the partner | The call proceeds with a timeout and response cap; the event contains only an ID and event type, not customer profile data |
| 400 KiB body containing hundreds of events | `MaxBytesReader` reports the limit while reading; the handler rejects it before the use case starts | Do not decode the remainder, store the configuration, or call downstream |
| 8 KiB body with 80 events or a rule deeper than the contract allows | The body cap bounds what the parser reads; structural validation rejects the count/depth before side effects. If arbitrary recursive structure is accepted, enforce depth in the parser where possible | Do not store the configuration or call the partner |
| Small body with a valid schema but URL `http://169.254.169.254/latest/meta-data/` | The syntax may parse; destination policy rejects the metadata IP before dialing | Do not open a network connection |
| Permitted destination responds slowly or sends a 10 MiB response | The 2-second deadline stops waiting; the response cap stops reading past 256 KiB | Do not wait indefinitely or buffer the whole response |

The safer flow replaces an arbitrary URL with `integrationID=partner-webhooks`. The use case confirms tenant north may use the integration; the adapter looks up a server-managed host; network egress blocks metadata and unnecessary internal networks. If the partner response contains internal details, the API records a categorized status such as `unreachable` or `rejected`; it does not return that body to the registrant.

The order matters: size and structure limits stop excessive input; tenant permission stops an unauthorized configuration; destination policy stops an unsafe server-side call; and the deadline and response cap bound the cost of a permitted call. An allowlist does not replace authorization, and a body cap does not replace SSRF defenses.

## 21. Change one condition: the allowed partner returns a redirect

Suppose `hooks.partner.example` is allowlisted but responds with `302 Location: http://127.0.0.1:8080/admin`. If the HTTP client follows that redirect automatically, checking the original host does not control the second request.

Go's `http.Client` follows redirects by default and stops after a limited number of consecutive hops; `CheckRedirect` lets the application set another policy. A client can be configured not to follow redirects, but `http.ErrUseLastResponse` returns the most recent response with its body still open, so the caller must inspect the status and close the body. DNS/address policy at connection time and egress controls are still required.

If the business requires redirects, apply the full destination policy before every hop, bound the hop count, and do not carry sensitive credentials forward. Change just one condition—from “do not redirect” to “follow automatically”—and a valid initial URL now opens a path to a different destination.

## 22. Transfer question: is validating URL syntax enough?

An endpoint accepts a callback URL, calls `url.Parse`, sees no error, and sends an HTTP request. The team says the URL has been validated. Could the request still reach an internal service? Trace at least three ways the final destination could differ from the original URL.

**Answer:** Yes. `url.Parse` checks structure; it does not establish that the host is permitted. The host may resolve to an internal IP; DNS may return a different result between checking and connecting; or the server may follow a redirect to another host or IP. An outbound proxy may also change where the request goes. Define the destination policy for the feature, apply it to the address actually connected to, disable or revalidate redirects, and restrict network egress. Then add body, time, concurrency, and response limits so even an allowed destination cannot hold resources indefinitely.

## 23. A review before putting an endpoint into service

For each new or changed endpoint, trace these questions:

1. Where does the input come from, which parser reads it, and which byte or structure bounds apply before large allocations?
2. Are there explicit caps on fields, lists, batches, result pages, uploads, elapsed time, and downstream calls?
3. Are syntax, business rules, object permissions, and destination policy distinct and placed in the right layer?
4. Which sensitive data can appear in a URL, body, response, error, log, trace, or cache?
5. If the server calls a user-chosen destination, how are DNS, the actual IP, port, scheme, proxy, redirects, and response body controlled?
6. When a timeout, quota, or full queue stops work, which side effects have happened, and what does the client learn?
7. Do the limits reflect product needs and observed costs, or are they unexplained numbers chosen for convenience?

If all we have is a regular expression, schema, or `url.Parse`, we have checked only part of the input. A safe API also limits what it can make the system do, what data it can expose, and where the server is allowed to connect.

## 24. Validate file uploads before the body and after receiving the bytes

With large files, detecting a request that must be rejected can avoid transmitting hundreds of megabytes for nothing. Before the body arrives, the server can check the token, authorization for the target resource, route, declared media type, and request limits. If it already knows the size exceeds its limit, it can return `413 Content Too Large`; if access is denied, it can return the appropriate authorization response before the client sends the body.

HTTP `Expect: 100-continue` gives the client a checkpoint before sending the body:

1. The client sends the method, URI, headers, and `Expect: 100-continue`, without the file.
2. The server or an intermediary can check what is available in the headers.
3. If it wants the body, the server sends `100 Continue`; if it already knows the request cannot proceed, it can send a final response such as `401`, `403`, `404`, `413`, or `415`.
4. After receiving `100`, the client sends the body; after reading and checking the bytes, the server sends a final status.

`100 Continue` only says the request has not yet been rejected based on its initial part; it does not prove the content is safe or guarantee that the upload will succeed. Client or server timeouts and proxies can affect the handshake, and a client that does not wait for `100` may still send the body. Therefore, still cap bytes at the proxy and application, read under a budget, cancel work when the client disconnects, and inspect content after receipt.

Do not trust `Content-Type` or a filename as proof. Allow only needed types; compare declared metadata with the actual signature/content and an appropriate parser. A file signature alone does not prove safety either; for complex formats, parse in an environment with CPU and memory limits, keep libraries current, and consider scanning or quarantine before release. Use a storage key generated by the system instead of a path derived from the filename; set limits for size, file count, total quota, expanded size, processing time, and download authorization.

### A signed URL is not one-use access

A signed URL usually lets its holder perform a storage operation for a signed method, object, and lifetime. Treat it as a bearer secret: constrain permissions, lifetime, object, required headers, and where the URL is sent. AWS states that an S3 presigned URL can be used multiple times until it expires; a short-lived URL is not single-use. If the business requires exactly one use, enforce state at the API/gateway or use another mechanism that records and rejects subsequent attempts.

### Check your reasoning: a small `Content-Length`, large decompressed data

An uploaded ZIP is 8 MB compressed but expands to 4 GB. Does checking only `Content-Length` protect an image/document processing service?

**Answer.** No. A request-body limit caps transferred bytes, not the cost after decompression or parsing. Set limits for both compressed input and expanded output, entry count, nesting depth, processing time, and memory; run parsers within resource bounds. If a file type is not required, reject it instead of trying to parse every format.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.4.3–14.5.1, physical PDF pp.382–383; [RFC 9110 §§10.1.1, 15.2.1, 15.4.4, and 15.5.14](https://www.rfc-editor.org/rfc/rfc9110.html); [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html); [AWS S3 presigned URL documentation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) and the [AWS Prescriptive Guidance FAQ](https://docs.aws.amazon.com/prescriptive-guidance/latest/presigned-url-best-practices/faq.html).

## Sources and scope

The discussion of minimizing data and operations and separating sensitive actions is adapted from *The Design of Web APIs, Second Edition*, Chapter 12, PDF pp. 313–316; HTTPS limitations and sensitive identifiers are in §§12.6.1–12.6.4, PDF pp. 322–324, including Figure 12.6 on p. 323; the profile/workout and URL-identifier exercises are on PDF pp. 337–338. The webhook discussion uses only the recommendations to keep payloads thin and avoid sending sensitive data from *Designing Web APIs*, Chapter 3, PDF pp. 58–59; signature verification, replay, and secret lifecycle belong to the separate webhook note. The books provide the foundation for thinking about exposure surfaces and data; detailed SSRF, HTTP budgets, and Go configuration are added from official OWASP and Go references because the assigned chapters do not detail those controls.

The 64 KiB and 2-second values are examples, not product defaults. The Go fragments explain where to put a bound or deadline; they were not executed in a complete application. `url.Parse` is described according to its role as a parser; a successful parse does not prove a destination is safe. Check the Go Vulnerability Database and update to a release patched for GO-2026-4601 if using an affected version.

- [OWASP API4:2023 — Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/)
- [OWASP API7:2023 — Server-Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/)
- [OWASP Server-Side Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
- [Go 1.27.4 `net/http`: `MaxBytesReader`, `Server`, `Client`, and `Transport`](https://pkg.go.dev/net/http@go1.27.4)
- [Go 1.27.4 `net/url`: URL parsing](https://pkg.go.dev/net/url@go1.27.4)
- [Go 1.27.4 `encoding/json`: decoder and validation behavior](https://pkg.go.dev/encoding/json@go1.27.4)
- [Go 1.27.4 `context`: deadlines and cancellation](https://pkg.go.dev/context@go1.27.4)
- [Go Vulnerability Database: GO-2026-4601 (`net/url` host validation)](https://pkg.go.dev/vuln/GO-2026-4601)
- [JSON Schema 2020-12 Validation](https://json-schema.org/draft/2020-12/json-schema-validation)
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.2.2–13.2.4, PDF pp. 344–345: request quotas, `429`, `Retry-After`, provider-defined quota headers, and policy choices based on cost and consumer tiers.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: recap that quota limits and their client-facing response belong in the API contract.
- [RFC 6585 §4 — 429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4), [RFC 9110 §10.2.3 — Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3), and [RFC 6648 — Deprecating the X- Prefix](https://www.rfc-editor.org/rfc/rfc6648.html).
- [IETF HTTPAPI RateLimit Fields draft-12](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-ratelimit-headers-12): a work-in-progress draft, consulted on 27 November 2026; it is not a completed RFC.
- [RFC 6585: Additional HTTP Status Codes (`429 Too Many Requests`)](https://www.rfc-editor.org/rfc/rfc6585.html#section-4)
- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 7515: JSON Web Signature (JWS)](https://www.rfc-editor.org/rfc/rfc7515.html)
- [RFC 7516: JSON Web Encryption (JWE)](https://www.rfc-editor.org/rfc/rfc7516.html)
- [RFC 9421: HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421.html)
- [RFC 9110: HTTP Semantics — `413 Content Too Large`](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.14)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.544–546 (printed pp.506–508), Exercises 12.1–12.2 and the opening of 14.2: assess personal and GPS data in light of purpose/consumer; moving search criteria out of a URL can reduce log exposure but does not prevent enumeration. Page 546 only opens Exercise 14.2; its solution continues on p.547.

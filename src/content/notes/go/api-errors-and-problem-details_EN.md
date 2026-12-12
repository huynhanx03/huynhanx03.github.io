---
title: "Design API errors so callers know what to do next"
category: "Go"
tags: ["golang", "api-design", "http", "errors"]
description: "Separate internal Go errors from the public HTTP contract, use Problem Details deliberately, map failures safely, and choose retries based on what is known."
updated: 2026-11-27
translationKey: "go/api-errors-and-problem-details"
---

A request can fail because its input is invalid, the caller lacks permission, business state has changed, or a dependency did not respond in time. If the API only says “something went wrong,” the caller cannot tell whether to fix the input, sign in again, wait, retry, or contact support. If it returns a database error or stack trace verbatim, it may expose internal structure.

A good error design protects both sides: callers receive a stable contract they can act on; operators retain evidence to investigate; private details stay behind the public boundary. We will trace a failure from Go to an HTTP response and apply the same reasoning to common cases.

## 1. An error is still an operation result

Imagine a client asks to reserve three products. These are three different outcomes:

- The request has an invalid format: the client can fix it.
- Only two products remain: the client can change the quantity or choose another product.
- The API cannot reach the inventory service: the client may wait, but it may not know whether the request was already processed.

All three are errors in the sense that the operation did not return the desired success result, but the next action differs. A response should communicate the **kind of problem**, **what the caller can fix**, and **how certain the outcome is**. A status code and structured data give the caller something to decide from; free-form prose alone is not a reliable machine contract.

## 2. Trace where the failure originates

A request often crosses HTTP decoding, authorization, a use case, a database or external service, and then the handler. Each boundary can discover a different problem:

- **Request format:** a required field is missing, syntax is invalid, or parameters cannot be used together.
- **Authentication:** credentials are absent, invalid, or expired.
- **Authorization:** the caller is authenticated but cannot perform this operation.
- **Business state:** the request is syntactically valid but conflicts with current state, such as insufficient stock.
- **Infrastructure or dependency:** a database or another service failed, is overloaded, or did not respond in time.

These groups help diagnose a failure; they do not determine the status code automatically. “Database error” is not one HTTP answer. The handler needs to know the API’s role and how far the operation got. Authentication also differs from authorization, even though both block a request.

## 3. Keep Go errors separate from the HTTP contract

In Go, an error is an internal value that program layers use to carry causes and context. An HTTP response is an external contract that clients may store, test, and rely on across versions. The two are related, but should not share one representation.

An internal error may contain an adapter name, SQL statement, service address, timeout, or wrapped cause. That information can help code and logs, but is not automatically suitable for API consumers. Conversely, a public error type such as “not enough stock to reserve” needs a stable identifier even if the implementation changes from PostgreSQL to a separate inventory service.

Choose the public error at the transport boundary: the handler or mapper that converts an error to HTTP knows the status, headers, and response schema. A service returns a business or dependency error under its internal contract; it does not need to know what Problem Details JSON looks like.

## 4. A status code gives general meaning

The status code describes a general HTTP condition. The body adds a stable error type and more specific guidance.

| Situation | Commonly suitable HTTP meaning |
| --- | --- |
| Credentials are missing or invalid | **401 Unauthorized**; the response must describe an authentication scheme with **WWW-Authenticate** |
| The caller is authenticated but not allowed | **403 Forbidden** |
| A resource was not found, or the API deliberately hides whether it exists | **404 Not Found** |
| The request conflicts with current state | **409 Conflict** |
| Request syntax or structure is invalid | **400 Bad Request** |
| Content is syntactically valid but cannot be processed according to the operation’s semantics | **422 Unprocessable Content** |
| No response representation is acceptable to the caller and the server will not choose a default | **406 Not Acceptable** |
| The request body uses a format the operation does not support | **415 Unsupported Media Type** |
| The caller sends too many requests in a period of time | **429 Too Many Requests**; may include **Retry-After** |
| The server encountered an unexpected condition | **500 Internal Server Error** |
| A gateway received an invalid upstream response | **502 Bad Gateway** |
| The API is temporarily overloaded or under maintenance | **503 Service Unavailable** |
| A gateway or proxy did not receive an upstream response in time | **504 Gateway Timeout** |

Two easy-to-confuse pairs are **401 versus 403** and **503 versus 504**. A 401 asks the caller to provide or correct authentication credentials; a 403 says the caller was identified but lacks permission. A 503 says this server is temporarily unable to serve; a 504 says a gateway or proxy waited too long for an upstream server. If the API is not acting as a gateway, do not assign 504 to every timeout.

Recipe 5.16 uses `500 Internal Server Error` in its example for stopping when a dependency is unavailable. That is the example's choice, not the status for every temporary outage. If the service temporarily cannot process a request because a dependency is unavailable, `503 Service Unavailable` is usually a closer fit and may include `Retry-After`; reserve `500` for an unexpected server condition.

These are protocol semantics, not rigid rules for every API. Using 404 to hide a resource’s existence is a security choice. Using 409 for out-of-stock here is also a reasonable choice because the reservation conflicts with current inventory, not a universal rule for every shop.

`Accept` and `Content-Type` distinguish two easy-to-confuse format failures. `Accept` says which response the caller wants; if no format is suitable and the API will not return a default, the server can use 406. `Content-Type` describes the request body; if the operation does not accept that media type, 415 is a better fit. For a 415 caused by a media type, the response can use `Accept` to list accepted request formats. If the request uses an unsupported content coding such as gzip, RFC 9110 uses `Accept-Encoding` in the response to identify acceptable codings.

Place the target URI next to the invalid data before choosing 404. For `POST /transfers`, the target is the transfer-creation operation; if `source` in the body refers to an unusable account, 400 or 422 usually describes the input better than saying that `/transfers` does not exist. If the caller targets `GET /accounts/12345` and that account is absent, 404 can be correct. The decision depends on the requested resource, the input semantics, and any policy against disclosing existence; it does not depend only on whether an identifier in the body was found.

The MyFiles error table in Chapter 5 of *Designing Web APIs* is a compact starting point for reviewing an error contract: <code>400</code> for missing/invalid parameters or an oversized file, <code>401</code> for an invalid token, <code>403</code> for insufficient permission, <code>404</code> when a file does not exist, <code>429</code> for too many requests, and <code>500</code> for a server failure. These are illustrative choices, not a status set to copy into every API. The table says “invalid token” for <code>401</code>; HTTP also requires a <code>WWW-Authenticate</code> challenge in a <code>401</code> response. The note on [HTTP operations and status codes](/en/notes/go/api-http-operations-and-representations/) also records the book’s inconsistent <code>200 Created</code>/<code>202 Accepted</code> example.

## 5. Problem Details adds a structured body

A status code is often too broad to distinguish cases an application needs to handle differently. RFC 9457 defines **Problem Details for HTTP APIs**, a format for describing problems with structured fields. It supersedes RFC 7807, which older REST books may reference.

The standard media type is **application/problem+json**:

```json
{
  "type": "https://api.example.com/problems/inventory-unavailable",
  "title": "Not enough stock to reserve",
  "status": 409,
  "detail": "Reduce the quantity or choose another product.",
  "instance": "https://api.example.com/problem-occurrences/req_7f3a",
  "code": "inventory_unavailable"
}
```

The format helps when a client needs to distinguish a stable problem type, show relevant guidance, or connect a response to a particular occurrence. There is no need for a long body if the status is sufficient and the API has nothing useful to add.

## 6. Distinguish stable fields from one occurrence

- **type** identifies the problem type. Its URI should be stable; if omitted, it defaults to **about:blank**, meaning the client relies on the status alone. A client should not automatically fetch this URI; it is an identity to match against the contract.
- **title** is a short label for the problem type, generally stable for that type and suitable for localization.
- **status** may repeat the HTTP status in the body for convenience. If the server includes it, it must match the actual status; the status line remains authoritative on the wire.
- **detail** explains this occurrence in language a person can understand. The RFC advises consumers not to parse this prose for program logic.
- **instance** identifies a particular occurrence. It may connect to a support reference or internal trace, but should not reveal identity or internal resources.

If changing the wording of detail breaks a client, that client may be relying on an unstable part of the contract. Machine logic should use type, a documented error code, or a well-defined extension—not the English sentence.

Recipe 5.12 shows two occurrences of the same kind of problem: <code>type</code>, <code>title</code>, and HTTP <code>status</code> remain the same, while <code>detail</code>, <code>instance</code>, and occurrence data such as a balance or account list change. When reusing a problem type, keep its identity and meaning stable; the body status must match the actual HTTP response.

## 7. Use extensions for data a client must process

Problem Details permits extension fields. For example, a validation failure can include invalid fields:

```json
{
  "type": "https://api.example.com/problems/validation",
  "title": "The request is not valid",
  "status": 422,
  "code": "validation_failed",
  "invalidParams": [
    {
      "pointer": "/quantity",
      "code": "must_be_positive",
      "detail": "Quantity must be greater than zero."
    }
  ]
}
```

**invalidParams**, **pointer**, and **code** are conventions for this API, not fields standardized by RFC 9457. The schema should define what clients may expect, how pointers work, and whether one response may contain multiple failures. A UI can display detail, but should use code and pointer to attach the error to the right field.

The Cookbook notes that the format does not define every extension in advance. If you add fields, keep the change backward-compatible and publish their use and meaning in human-readable documentation. The URI in <code>type</code> can point to a page explaining the problem type and its extensions; it identifies the problem type but does not make clients fetch that page for every response.

An error can be in the body, query, path, or a header; a `pointer` is suitable only when the location is inside a JSON body. An extension can record the location, input name, and valid choices so the caller can correct the request:

~~~json
{
  "type": "https://api.example.com/problems/invalid-transfer",
  "title": "Transfer input is not valid",
  "status": 400,
  "detail": "Correct the listed inputs and submit again.",
  "errors": [
    {
      "type": "MISSING_REQUIRED_VALUE",
      "source": { "location": "body", "name": "source", "pointer": "/source" },
      "detail": "A source account is required."
    },
    {
      "type": "INVALID_VALUE",
      "source": { "location": "body", "name": "currency", "pointer": "/amount/currency" },
      "values": ["EUR", "USD"],
      "detail": "Use EUR or USD."
    }
  ]
}
~~~

`errors`, `source`, `location`, `name`, and `values` here are API-defined extensions, not standard Problem Details members. A general code such as `INVALID_VALUE` can be reused across operations; `values` and `detail` explain what the caller needs to choose in this case. For a 415 response, use the correct format status and list accepted media types; do not return 400 merely to reuse the validation example.

Clients must also ignore extensions they do not know instead of failing when the server adds a field. Do not use extensions to send an entire business object, debugging data, or arbitrary framework objects.

An error code should be specific enough to explain the cause to an API user, yet stable and documented. For example, **token_revoked** distinguishes a revoked credential more clearly than **invalid_auth**; **name_too_long** tells the caller what to fix more clearly than **invalid_name**. Do not encode secrets or personal data in an error code.

Tables 4-1 through 4-3 in *Designing Web APIs* give concrete examples: `rate_limit_exceeded` with 429 and `Retry-After`, and `missing_required_parameter` with 400; the book also illustrates 401 with `invalid_request`. Code names are choices made by each contract, not a mandatory HTTP list. Read the last example alongside current protocol semantics: RFC 9110 requires `WWW-Authenticate` on 401, while OAuth 2.0 specifies that an `invalid_request` token-endpoint error normally uses 400. Keep the status code faithful to its meaning, then use a stable code to identify the cause the client needs to handle.

When a schema can describe required fields or formats, a library can validate a request early and produce consistent validation details; API documentation should also list error codes, their conditions, and recovery steps. Automation can reduce differences between operations, but generated messages still need review so they do not expose internal details or mislead callers.

## 8. Respect the media type contract

Older books and examples sometimes recommend one format for every error. Consistency is useful, but that does not mean forcing every response into one schema regardless of what its media type defines. If a representation’s media type defines its own error format, honor that contract. When an API needs an independent error representation, **application/problem+json** is a useful standard choice.

Do not return Problem Details merely because a status is in the 4xx or 5xx range. Some errors need no body; some APIs have their own representation; some responses, such as a 404, should avoid confirming that a resource exists. Clients need to understand the choice from the contract, and the server should not unpredictably mix body formats for the same case.

## 9. A Go error is a contract with Go callers

Within a Go package, callers should usually distinguish errors with **errors.Is** or **errors.As**, not by comparing strings. Use a sentinel for a fixed condition, or a typed error when callers need structured data:

```go
import "errors"

var ErrInventoryUnavailable = errors.New("inventory unavailable")

type GatewayUpstreamTimeout struct {
    Cause error
}

func (e *GatewayUpstreamTimeout) Error() string {
    return "required upstream timed out"
}

func (e *GatewayUpstreamTimeout) Unwrap() error {
    return e.Cause
}
```

A sentinel is suitable when a caller only needs to recognize a condition. A typed error is useful when the caller needs structured information, such as the dependency involved or a violated limit. There is no need for one error type per message.

These values and types belong to the internal Go contract, not to a response DTO. A DTO holds data and JSON tags; the rule that chooses the public status and body belongs in the handler or transport mapper.

## 10. Wrap deliberately because it exposes a cause

**fmt.Errorf** with the **%w** directive keeps the inner error in the error chain so callers above can find it. This is a decision about the internal API: the package lets callers depend on that cause. If the cause is an implementation detail we want to change, exposing it through wrapping can bind callers to it.

Conversely, if callers must recognize **ErrInventoryUnavailable**, wrap it so the information remains available. Context such as “reserve inventory” helps an operator follow the path, but callers should not parse the sentence. An error message is for reading; it is not a protocol between packages.

When crossing into HTTP, do not automatically return **err.Error()**. The mapper selects a designed public error; the error chain can be logged internally under the security policy.

## 11. Use errors.Is and errors.As, never string matching

**errors.Is** searches an error tree for a sentinel; **errors.As** searches for a type the caller needs. Both continue to work after intermediate layers wrap an error:

```go
switch {
case errors.Is(err, ErrInventoryUnavailable):
    // Choose the inventory-unavailable problem type.
default:
    var timeout *GatewayUpstreamTimeout
    if errors.As(err, &timeout) {
        // Choose the recognized timeout branch.
    }
}
```

Do not compare **err.Error()** with a string or search for “timeout.” Wording can change, be translated, or gain context while program behavior should stay stable. Typed classification also avoids mistaking any database error for an upstream timeout because the messages happen to look alike.

## 12. Map errors at the HTTP boundary

A transport mapper converts the internal contract into Problem Details. This shortened example illustrates responsibility; it has not been run as a complete server:

```go
import "errors"

type Problem struct {
    Type     string `json:"type"`
    Title    string `json:"title"`
    Status   int    `json:"status"`
    Detail   string `json:"detail,omitempty"`
    Instance string `json:"instance,omitempty"`
    Code     string `json:"code,omitempty"`
}

var ErrForbidden = errors.New("forbidden")

func publicProblem(err error, requestID string) Problem {
    switch {
    case errors.Is(err, ErrInventoryUnavailable):
        return Problem{
            Type: "https://api.example.com/problems/inventory-unavailable",
            Title: "Not enough stock to reserve",
            Status: 409,
            Detail: "Reduce the quantity or choose another product.",
            Instance: "https://api.example.com/problem-occurrences/" + requestID,
            Code: "inventory_unavailable",
        }
    case errors.Is(err, ErrForbidden):
        return Problem{
            Type: "https://api.example.com/problems/forbidden",
            Title: "You are not allowed to perform this operation",
            Status: 403,
            Code: "forbidden",
        }
    default:
        var timeout *GatewayUpstreamTimeout
        if errors.As(err, &timeout) {
            return Problem{
                Type: "https://api.example.com/problems/upstream-timeout",
                Title: "The service could not complete the request",
                Status: 504,
                Detail: "Use the support reference to check the outcome before submitting another request.",
                Instance: "https://api.example.com/problem-occurrences/" + requestID,
                Code: "upstream_timeout",
            }
        }
        return Problem{
            Type: "https://api.example.com/problems/internal",
            Title: "The request could not be completed",
            Status: 500,
            Code: "internal_error",
        }
    }
}
```

Create GatewayUpstreamTimeout only when the request is acting as a gateway and the upstream deadline expires; a local context deadline or cancellation alone does not establish a 504. In real code, the handler must write the matching HTTP status, set **Content-Type: application/problem+json**, preserve required headers such as **WWW-Authenticate** for 401, and avoid writing the body before it has chosen the response. The Problem struct is data only; classification belongs in transport. Every branch should reflect a chosen contract, not an ad hoc mapping.

## 13. Validation errors should identify what the caller can fix

Validation fails when a request does not satisfy the published input shape or rules. Return a meaningful location and stable code, such as **/quantity** with **must_be_positive**, instead of only saying “bad request.”

Distinguish invalid syntax from content that cannot be processed. Malformed JSON or missing required structure is commonly 400. Valid JSON whose value does not meet the operation’s semantics may be 422 under the API contract. Choose and document a consistent policy; do not let each handler decide differently.

Input validation does not replace business checks. A positive integer quantity can still be rejected because only two products remain. The first failure says the client’s data is invalid; the second says valid data conflicts with current state and may use 409 under this design.

The book revisits Postel’s robustness principle: be liberal in what a consumer sends and conservative in what the server returns. Do not turn that phrase into a license to accept ambiguous invalid data. An API can accept documented forms, optional fields, or equivalent variants it understands; it should reject malformed JSON, ambiguous duplicate parameters, and unsupported values. Different parsers guessing differently can create failures or vulnerabilities. With `PATCH`, validate only fields the caller may change and the final invariants; do not require the caller to resend fields outside the partial update.

When several problems can be determined independently, an API can return them in one response so the caller does not have to fix one issue and resubmit repeatedly. Before writing a transfer, a use case can detect a missing `destination` and an unsupported currency, then return both locations. The handler remains responsible for reading HTTP and checking syntax; business rules belong in the use case/service under the application contract.

“Return every error” does not mean ignoring business order or guessing state. Combine only errors that can be checked safely before a side effect. If a balance is meaningful only after a consistent read, check it in the same transaction or return the error discovered at that point; do not claim an “exhaustive” list based on stale state. Likewise, avoid reporting a specific account error if doing so would expose existence to an unauthorized caller.

Exercise 9.4 shows a syntactically valid JSON request with `lastNam` instead of the required `lastName`, and a role of `administrator` that is not in the API’s allowed set. A response such as “432 Missing And Invalid Data” does not tell the consumer which fields to fix. Status 432 is currently unassigned in the IANA HTTP Status Code Registry; use a status with suitable defined meaning and let Problem Details extensions describe the specific failures.

If the contract chooses `422 Unprocessable Content` for parseable JSON that violates the schema or input rules, one response can aggregate the two independent errors:

```json
{
  "type": "https://api.example.com/problems/validation-error",
  "title": "Request validation failed",
  "status": 422,
  "errors": [
    {
      "code": "missing_required_field",
      "source": { "pointer": "/lastName" },
      "detail": "Provide the required lastName field."
    },
    {
      "code": "unsupported_value",
      "source": { "pointer": "/permissions/0/role" },
      "detail": "Choose a supported role.",
      "values": ["member", "admin"]
    }
  ]
}
```

Malformed JSON is usually `400 Bad Request`; `422` fits when the server understands the content type and syntax but cannot process the instructions in the body. If the API chooses another policy, document it and apply it consistently. Return only allowed values the caller is authorized to know, and validate independent errors before side effects so the user is not partly created before the invalid role is discovered.

## 14. Useful detail does not mean exposing internals

Detail should help the caller know what to do, not explain the implementation. “Reduce the quantity or choose another product” is more useful than “query warehouse.stock_v3 returned 2.” An unexpected failure should have a generic public message; the actual cause belongs in controlled logs.

Do not put these in a response:

- stack traces, SQL, table names, file paths, or package names;
- internal addresses, hosts, topology, or configuration details;
- tokens, credentials, sensitive headers, or unnecessary personal data;
- raw provider responses or unreviewed library messages.

Too much information can also expose data. For an access error, an API may return 404 instead of 403 to avoid confirming that a resource exists. For validation, return only what the caller needs to fix. Treat a response as public data that may be retained on the client side.

## 15. Connect a response to diagnosis without making the API a debug page

A safe response can still help operators find a request. **instance** or a public request ID identifies an occurrence; internal logs use the same ID to connect the handler, use case, and dependency. Record the error category, operation, status, duration, and permitted identifiers. Do not log raw input or credentials just to make logs look complete.

Separating expected failures from system failures also makes dashboards useful. Out of stock may be a normal business outcome, not an outage. A dependency timeout or internal error needs different metrics and alerts. A health endpoint should expose only basic operational status, not debugging detail; health checks and reconciliation belong in a separate note.

Operators can track error counts by status, type, and time to find trends, while API users can look up an error code in public documentation. Logs of original requests must redact PII and secrets; a dashboard should not become a verbatim copy of every payload.

Structured logs can also answer concrete operational questions: which operations are used most, which parameters rarely appear, which error categories repeat, and which success measures are getting worse? A time-based view can show trends by hour or day, and a correlation ID can lead from an aggregate to one request for investigation. Figure 4-2 in the book is a publication-era Stripe dashboard, not a description of today's interface. When retaining request or response details for diagnosis, collect only necessary fields, redact PII, credentials, and secrets, and limit access and retention. Low usage is a signal to ask consumers more, not proof by itself that a capability or parameter can be removed safely.

## 16. A retry is an operation decision, not a reflex to 5xx

There is no rule that says “see a 5xx, retry.” The caller needs to know whether the operation can safely repeat, whether the server may already have applied a change, and whether the contract gives timing guidance.

GET and other safe/idempotent methods can often be retried after certain connection failures under their semantics. With a POST that creates a reservation, a timeout does not prove the server never received it: the first call may have committed successfully and then lost its response. Sending it again could create a second reservation. A write needs an idempotency key, a status lookup, or another suitable operation contract before this retry is safe.

A 503 may include **Retry-After** to say how long to wait. The header gives timing guidance; it does not prove an earlier side effect did not happen. A 504 says the gateway did not receive a timely response; the upstream may still be processing. A 500, 502, 503, and 504 do not automatically share a retry policy. [The timers and time budgets note](/en/notes/go/timers-tickers-and-time-budgets/) explains overall and per-attempt deadlines; the full HTTP retry mechanics are assigned to W096.

On p260, the Cookbook suggests that when an API gives up, it should return a 5xx response with the information a caller needs to handle earlier steps in a sequence of requests. This is workflow-contract advice; it does not mean every dependency failure must use the same status or expose internal details. A gateway should distinguish an invalid upstream response (`502`), temporary unavailability (`503`), and an upstream response that arrived too late (`504`); reserve `500` for an unexpected server failure. If compensation is needed, the caller still needs to know which steps completed, and the compensating action itself may fail. A response cannot guarantee rollback like a transaction.

A 429 may also include Retry-After, but it says the caller exceeded a request limit; clients should respect the wait and bound their attempts. RFC 6585 does not define whether a server counts by user, token, resource, or across the whole service, so the API must document its own policy. A 429 response must not be stored by a cache. A fallback should replace an answer only when the alternate data remains fresh enough and has the meaning the caller needs. If the request becomes background work, return 202 only after accepting responsibility to persist and track the operation; asynchronous jobs and workflows have their own specialist note.

## 17. Trace three responses and the condition that changes the decision

Suppose a client calls **POST /reservations** with productId **p-17** and quantity **3**. The API authenticated the client, but only two products remain.

**Business outcome:** return 409 with type **inventory-unavailable**, code **inventory_unavailable**, and guidance to reduce the quantity. The caller can change it. This conflicts with current inventory; blindly retrying the same request has no reason to help.

**Access:** if valid credentials do not permit the caller to create a reservation, return 403 with a stable code. If credentials are missing or invalid, return 401 with **WWW-Authenticate**. If resource existence is secret, policy may deliberately return 404 instead of 403.

**Dependency timeout:** the API acts as a gateway for the inventory service but receives no response in time. A 504 with code **upstream_timeout** says the gateway has no timely answer; **instance** connects it to a support log. Detail does not claim that inventory failed to create the reservation. If upstream may have processed the POST, the caller must not send it again with a new key. For an inventory GET, retry may be reasonable under a read policy but still needs a deadline and limit.

Change one condition: the inventory service clearly responds “not enough stock” before creating a reservation, so the business outcome is known and we return 409. If it stays silent until the deadline, the outcome may be unknown; a timeout does not become “out of stock” or “not created.” The difference is the evidence received, not the exception’s name.

## 18. Check your model: which failures may a caller retry?

No status code answers this alone. Combine:

1. **Operation:** read or write, and does its contract make repetition safe?
2. **Certainty:** did the failure happen before sending, did the server explicitly reject it, or was the response lost after a side effect may have occurred?
3. **Guidance and budget:** is there Retry-After, an overall deadline, an attempt limit, and backoff?
4. **Deduplication:** does the write have an idempotency key or status lookup endpoint?

A caller may retry a transiently failed GET within defined limits. It should not blindly repeat a payment or reservation POST after a timeout without side-effect protection. When the result is unknown, say it is unknown and use the designed lookup or reconciliation process.

Public detail should contain only what the caller needs to recover. Stack traces, SQL, internal hosts, tokens, and unnecessary personal data belong in controlled logs, not Problem Details.

## 19. References and scope

- *Designing Web APIs*, Chapter 4, PDF pp.61–74: consistent error representations, API error categories, status and headers, operational support, extensibility, and versioning. Detailed versioning is routed to a separate note.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.12, PDF pp.240–244: standardizing error reporting; R0235 covered pp.240–242 on alternate responses, Problem Details fields, extensions, and JSON/XML, while R0243 covered p.243 on when a body helps, avoiding debug responses, documenting type/title/status, and the `Retry-After` hint. Recipe 5.16 uses 500 in its give-up example on p257; R0251 compares it with current status semantics, and R0259 reads p260 on what a caller needs when a workflow has already partly run. Detailed retry/fallback behavior is in W096.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6): §§15.6.1–15.6.5 define 500, 502, 503, and 504; choose a status that matches the API’s role and the actual failure.
- [RFC 9457 — Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): current structure, problem types, instances, extensions, and security limits; supersedes RFC 7807.
- *The Design of Web APIs, Second Edition*, Chapter 9 §§9.8.1–9.8.6, PDF pp.261–265, including the standardized Figure 9.15 example on p.265 read in R-api-design-2-0265; pp.261–264 were read in the preceding block. Exercise 9.4, PDF pp.271–272, illustrates field-level feedback and why an unassigned status should not be used.
- *Designing Web APIs*, Chapter 5, PDF pp. 85–86, Table 5-5, used as an example of separating resource-specific from API-wide errors; sample bodies are checked against current HTTP requirements.

- [RFC 6585 — Additional HTTP Status Codes](https://www.rfc-editor.org/rfc/rfc6585.html), §4: 429 Too Many Requests, explanatory response details, and Retry-After; the RFC does not define how a server identifies a caller or counts requests.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 10.2.3, 11.3, 11.6.1, 15.5, and 15.6: method semantics, Retry-After, authentication, and status codes.
- [IANA — HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes): check that status codes are registered; an API should use an existing code with suitable semantics rather than inventing an unassigned one.
- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749.html), §5.2: token-endpoint error responses normally use HTTP 400 unless otherwise specified.
- [Go package errors](https://pkg.go.dev/errors) and [Go 1.13 errors](https://go.dev/blog/go1.13-errors): error trees, Is, As, %w, and wrapping as an API decision.
- [OWASP Error Handling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html): keep public responses safe and put internal detail in controlled logs.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.540 (printed p.502), Exercise 9.4: replace the unassigned `432` status with a registered HTTP status whose semantics fit, then return actionable validation errors in a consistent structure.

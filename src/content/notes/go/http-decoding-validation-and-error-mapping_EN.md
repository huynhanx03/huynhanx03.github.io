---
title: "Go HTTP Request Decoding, Validation, and Error Mapping"
category: "Go"
tags: ["golang", "net-http", "json", "validation", "api-errors"]
description: "Follow JSON from a bounded body to a use case; distinguish representation failures from business failures and map them to safe responses."
updated: 2026-11-01
translationKey: "go/http-decoding-validation-and-error-mapping"
---

A request can be syntactically valid JSON and still be impossible to process. The <code>quantity</code> field might be a string instead of a number; that number might be zero; or the client might request three products when the warehouse has only two. These situations call for different reasoning. If they are all collapsed into “bad JSON,” it becomes hard to tell the client how to fix the request and easy to put business rules in the wrong place.

This note follows a <code>POST /orders</code> from its headers through its body, DTO, use case, and response. We will bound the input before decoding, distinguish media-type, syntax, shape, and business failures, then see why a worker must enforce the same business rules as the handler.

This note follows [API data models and JSON behavior in Go](/en/notes/go/api-data-models-json-and-schemas/), [API input limits](/en/notes/go/api-validation-security-and-resource-budgets/), [Go HTTP servers and middleware](/en/notes/go/http-server-routing-and-middleware/), and [API error representations](/en/notes/go/api-errors-and-problem-details/). W071 remains the detailed guide to JSON behavior; here we apply it at the request boundary.

## 1. Valid JSON can still fail at different stages

Suppose a client sends:

~~~http
POST /orders HTTP/1.1
Content-Type: application/json

{"sku":"SKU-41","quantity":3}
~~~

The body is a JSON object. But to create an order, the server must answer more questions: does this endpoint accept this media type? Does the object have the shape the API published? Is the quantity valid for an order? May this account order this product? Is there enough stock to commit the change?

These questions arise at different moments. The decoder knows whether JSON can be read into a Go type. It does not know whether the warehouse has stock or what permissions an account has. The use case knows business rules; the database or an appropriate conditional-write/locking mechanism must protect state at the moment of the update.

## 2. Put each check where enough information exists

An input flow can be divided into these boundaries:

| Boundary | Question | Example |
| --- | --- | --- |
| Protocol and representation | Does the server accept this content type, and is the body exactly one JSON object under the contract? | Content-Type, malformed JSON, unknown field, wrong type |
| Resource budget | Is the request within the server’s allowed limits? | Body larger than 1 MiB |
| Operation input rules | Which fields and formats does this operation require? | SKU and quantity must be present |
| Business rules and permission | Is the action valid for this actor and current state? | Account may order the SKU; enough stock remains |
| Response mapping | Which outcome may the client see, and in what form? | 400, 413, 415, 409/422, or 500 |

No step automatically performs the next one. Successful JSON decoding does not prove the request is valid; a small body does not prove that it cannot create too much work; and a DTO should not decide permissions or update state. The note on [API limits and trust boundaries](/en/notes/go/api-validation-security-and-resource-budgets/) covers byte, item-count, and downstream budgets in more depth.

## 3. Content-Type selects how the server interprets the body

If an operation accepts JSON, the server should check <code>Content-Type</code> before decoding. One endpoint may require exactly <code>application/json</code>; another may accept a published set of <code>+json</code> media types. Do not assume that a body that looks like JSON means the client sent a representation supported by the endpoint.

~~~go
mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
if err != nil || !strings.EqualFold(mediaType, "application/json") {
    // Map according to the contract, commonly 415 Unsupported Media Type.
    return
}
~~~

This example accepts <code>application/json</code> and does not decide that every <code>+json</code> type is valid. Parameters such as charset also need a contract. If the endpoint accepts a content coding such as gzip, that is separate from the media type; if the application decompresses the body, limit the bytes after decompression too because a small compressed input can expand greatly.

## 4. Limit bytes before parsing

Set the limit before any decoder reads the body. <code>Content-Length</code> can help reject a request early when it declares an oversized body, but it is not the only guard: the length might be unknown, and data must still be limited as it is actually read.

~~~go
const maxCreateOrderBody = 1 << 20 // illustrative: 1 MiB

r.Body = http.MaxBytesReader(w, r.Body, maxCreateOrderBody)
payload, err := io.ReadAll(r.Body)
if err != nil {
    var tooLarge *http.MaxBytesError
    if errors.As(err, &tooLarge) {
        // The body exceeded the limit; do not pass payload to the use case.
        return
    }
    // Classify other body-read failures separately.
    return
}
~~~

<code>MaxBytesReader</code> limits bytes read through the wrapper and provides a <code>*http.MaxBytesError</code> when a read crosses the limit. It does not limit item counts, individual string lengths, or downstream calls; those need separate contract and budget rules. If the server decompresses the body before this code, also limit the post-decompression data. The note on [body and request-shape limits](/en/notes/go/api-validation-security-and-resource-budgets/#bound-the-body-before-decoding-json) has a fuller example.

## 5. Parsing JSON does not prove that the input is one request

A body can have invalid syntax: an unclosed brace, an extra comma, or trailing garbage. It can also be valid JSON with the wrong shape: an array when the operation expects an object, or a string in <code>quantity</code> when the request type requires an integer.

Do not mistake one call to <code>Decoder.Decode</code> for proof that the whole stream contains only one JSON value. A stream decoder may return the first value and leave more input unread. If you use streaming decoding, try reading the next value and require the final result to be <code>io.EOF</code>, allowing trailing whitespace. If the body is bounded and read into bytes first, <code>jsonv2.Unmarshal</code> accepts one complete JSON value and reports non-whitespace trailing data as an error.

The endpoint should also define its top-level shape. For this create-order example, only an object is valid; an empty body or top-level <code>null</code> is not an “empty order” unless the contract says so.

## 6. Decode into an operation-specific request type

The type that receives JSON should hold only the data this operation needs. It should not open a connection, look up a product, or decide whether an order can be placed.

~~~go
type createOrderBody struct {
    SKU      *string `json:"sku"`
    Quantity *int64  `json:"quantity"`
}
~~~

Pointers here help detect a required field that did not produce a value after decoding, including a number that is syntactically valid but zero. An absent field and a JSON <code>null</code> may both become nil; for create order we choose to reject both. If an operation must distinguish absent, null, and value, a pointer alone is not enough. Use an explicit presence type as explained in [JSON and absent/null/zero](/en/notes/go/api-data-models-json-and-schemas/#three-easily-confused-states-absent-null-and-zero).

## 7. Unknown-field policy affects both safety and compatibility

If a client sends <code>{"quanity":3}</code>, it may have meant to send <code>quantity</code> but misspelled the name. A decoder that ignores unknown fields may create a request with no quantity; a strict decoder catches the typo near the input boundary. However, a strict server may also reject a newer client that sends a field an older server does not know. This is an API compatibility choice, not just a parser flag.

Go 1.27 introduced <code>encoding/json/v2</code>. By default, v2 rejects duplicate field names and invalid UTF-8, but it still ignores unknown members unless <code>RejectUnknownMembers</code> is enabled. The v1 <code>encoding/json</code> API remains supported with v1-compatible behavior; with v1, <code>Decoder.DisallowUnknownFields</code> enables rejecting names that do not match the struct. Do not infer that “v2 is always strict” just because it has some stricter defaults. The note on [JSON behavior and wire contracts](/en/notes/go/api-data-models-json-and-schemas/) explains embedding, numbers, null, and the broader format boundary.

## 8. Decode a bounded body with Go 1.27+

The example first caps the body, checks Content-Type, uses an operation-specific type, and asks v2 to reject unknown fields. Sentinel errors and imports are omitted to keep the path clear:

~~~go
type createOrderBody struct {
    SKU      *string `json:"sku"`
    Quantity *int64  `json:"quantity"`
}

func decodeCreateOrder(w http.ResponseWriter, r *http.Request) (*createOrderBody, error) {
    mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
    if err != nil || !strings.EqualFold(mediaType, "application/json") {
        return nil, errUnsupportedMediaType
    }

    r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
    payload, err := io.ReadAll(r.Body)
    if err != nil {
        return nil, err
    }

    var body *createOrderBody
    if err := jsonv2.Unmarshal(payload, &body, jsonv2.RejectUnknownMembers(true)); err != nil {
        return nil, err
    }
    if body == nil || body.SKU == nil || body.Quantity == nil {
        return nil, errRequiredField
    }
    return body, nil
}
~~~

Decoding only creates a request representation. A body such as <code>{"sku":"SKU-41","quantity":0}</code> may pass parsing and presence checks, but the use case can still reject the quantity under the order contract. If a project uses Go before 1.27, the same sequence can use <code>encoding/json.Decoder</code>, enable <code>DisallowUnknownFields</code>, and verify that the entire input contains only one JSON value. Read the v1/v2 behavioral differences before changing a running system’s semantics.

## 9. Separate body-read errors from decode errors

A body may not be fully read because it exceeded the limit, the client disconnected, or another I/O failure occurred. The JSON parser may reject syntax or a value that cannot be represented by a Go type. These cases should not be collapsed into “invalid JSON.”

Preserve the error type or wrap it in an internal error type with a clear stage: media-type check, byte read, representation parse, required-field check, and only then the use case. <code>errors.As</code> can recognize <code>*http.MaxBytesError</code>; <code>errors.Is</code> can recognize an adapter-defined sentinel. Do not compare error strings because wording may change with a library version and is not a contract.

If <code>r.Context()</code> has been canceled because the client disconnected, there may be no client to receive a JSON error. Record suitable telemetry and return. If the client is still connected and the body exceeded the limit, 413 may be appropriate. If the input is invalid JSON, map it according to the contract. A storage failure or panic in the use case must not be disguised as a client JSON error.

## 10. Required fields differ from valid business values

A field required in the representation can be marked required in the schema and checked after decoding. That only answers “did the client send a value that can be read into this type?” It does not answer whether the value is valid for placing an order in the current state.

In this example, the SKU can be a valid string but may not exist. Quantity can be an integer but equal zero, exceed the order limit, or exceed remaining stock. If every business condition is embedded in one handler validation chain, a worker or administrative command may bypass them by calling the service directly. The handler validates representation; the use case protects the action.

## 11. The use case decides rules and protects transitions

The handler converts decoded data into a plain-data input and calls the use case. A DTO should hold fields and tags; rules such as “may this account buy this SKU?”, “from which state may an order be created?”, and “is enough stock available?” belong in the service/use case or a persistence boundary that can enforce them.

Checking inventory and then writing the order as two unprotected operations is unsafe under concurrency. Two requests may both read that two items remain and both create an order for two. The use case needs an appropriate atomic operation—such as a conditional update, lock/transaction, or reservation mechanism—to make the check and state change one consistent decision. Storage details belong in the transaction note, but a handler cannot solve the race by parsing more carefully.

## 12. Representation validation is not a transaction

Some input problems can be detected before the use case: malformed JSON, an unknown field, a missing required field, a number that cannot fit in int64, or a string longer than the API permits. These checks bring errors close to the input boundary and avoid invoking a service when the request cannot be understood.

Current state may change just after it is checked. Price, ownership, quota, and stock need to be confirmed where the action is applied. If the use case returns <code>ErrInsufficientInventory</code>, that error comes from domain/persistence state, not the decoder. The same command called through HTTP or a worker should pass through the same policy.

## 13. Map errors by type, not by wording

The adapter needs to turn internal errors into a public response. A decision table keeps the boundaries clear:

| Condition | Detected at | Example mapping |
| --- | --- | --- |
| Content-Type is not accepted by the operation | HTTP adapter | 415 |
| Body exceeds the byte limit | Reader/decoder boundary | 413 |
| Malformed JSON, wrong type, or wrong top-level shape | Representation decoder | 400 |
| Required field missing or unknown field under strict policy | Contract adapter | 400 by this example’s choice |
| Representation is valid but quantity violates a rule | Use case/domain | 422 by contract |
| Stock changes and is no longer sufficient at write time | Use case/transaction | 409 by contract |
| Unexpected internal failure | Service boundary | 500, without exposing details |

RFC 9110 defines 413 for content that is too large, 415 for an unsupported representation, and 422 for content whose syntax is correct but whose instructions cannot be processed. It does not force every API to map every business failure to one identical table. Publish a consistent policy; whether 400 handles a bad field or 422 handles an unmet rule belongs in the API’s own contract.

## 14. A status code does not replace the API error contract

A handler can use <code>errors.Is</code> or <code>errors.As</code> to recognize a known domain error and produce a public error code. Avoid comparing text such as <code>err.Error() == "not enough stock"</code>; wording is unstable and may contain internal details.

A code such as <code>insufficient_inventory</code> tells the client it might reduce the quantity or choose another product. A code such as <code>invalid_json</code> says the representation could not be read. The HTTP status classifies the protocol-level result; the response body explains the contract-level code and which field to fix. Use one shared project format such as [Problem Details](/en/notes/go/api-errors-and-problem-details/) instead of letting each handler invent a different envelope.

## 15. Keep public errors useful without exposing internals

The client needs to know what to change and whether it can retry. It does not need a stack trace, SQL, table names, tokens, or the raw body it submitted. Log internal detail with a request ID and an appropriate stage; put only safe public codes, status, field/path, and guidance in Problem Details.

Do not copy the entire decoder error into the response. A parser may include a location, member name, or part of the input; echoing its raw message both couples clients to library wording and can expose data. If clients need an error location, map it to a documented pointer or field name and limit the displayed value.

## 16. Worked example: an order through the decoder and use case

Input:

~~~json
{"sku":"SKU-41","quantity":3}
~~~

Assumptions: the endpoint accepts up to 1 MiB of JSON; account acc-7 is authenticated; SKU-41 exists and is active; stock is currently 2; the use case writes the order and decrements stock as one consistent operation. The body has valid syntax, both fields have the expected types, and there are no unknown members.

Expected result: decoding succeeds, the handler creates input for the use case, and the use case checks state then rejects because only two items remain. The API creates no order and returns the public code for an inventory conflict.

## 17. Trace the request from headers to a domain error

1. The handler checks the media type. <code>application/json</code> is accepted; another type is rejected before parsing.
2. The handler wraps the body with <code>MaxBytesReader</code> and reads within the limit.
3. The v2 decoder checks JSON syntax, object shape, member names, and numeric type. This body produces SKU-41 and quantity 3.
4. Required-field checks confirm that SKU and quantity are present. They do not ask how many items remain.
5. The handler passes acc-7, SKU-41, and quantity 3 to the use case. Identity comes from authentication, not a client-supplied field.
6. The use case checks permissions/product state and tries to update state at the appropriate boundary. The stock condition fails, so no order is created.
7. The adapter maps the domain error to 409 and <code>insufficient_inventory</code>; the response contains no SQL or internal inventory snapshot.

This flow keeps one source of business decisions for HTTP and other callers. The JSON decoder does not know about stock; the handler does not replace a transaction; the response only describes the result the contract permits the client to see.

## 18. Change the error type and the rejecting boundary changes

| Changed input or state | Result before the use case | Response under the example contract |
| --- | --- | --- |
| Add an extra comma to the JSON | Parser rejects the representation | 400 |
| Change <code>quantity</code> from 3 to the string <code>"three"</code> | JSON type does not match int64 | 400 |
| Add unknown member <code>price</code> with strict mode enabled | Decoder rejects the unknown name | 400 |
| Send a body larger than 1 MiB | <code>MaxBytesReader</code> reports the limit | 413 |
| Send <code>Content-Type: text/plain</code> | Adapter rejects the media type | 415 |
| Send quantity zero in valid JSON | Decode succeeds; use case rejects the quantity rule | 422 |
| Request 3 items while only 2 remain | Use case/transaction rejects the update | 409 |

The status choices for representation and domain errors are public policy in this example, not codes Go automatically assigns to every error. The important point is to identify the right boundary and avoid turning an internal failure into a client error.

## 19. Change available stock; the same body can succeed

Keep the body at quantity 3, but change the stock from 2 to 5 before the use case’s transaction runs. Parsing and representation validation do not change. The use case can now create an order and decrement three items, leaving two; the response succeeds under the contract, for example with 201 Created and the new order’s Location.

If only the handler checks that “enough stock remains” and the use case writes without protecting state, two concurrent requests can both pass the check. Safe success comes from making the decision and update consistent at the business/persistence boundary, not from the handler having seen the number 5.

## 20. Sending work to a worker does not carry the handler’s protection

Suppose the handler decodes the body, sees a valid quantity, and puts a job on a queue. The worker receives it seconds later. Stock or permissions may have changed in the meantime. The worker might also be called from a scheduler, an older queue, or an administrative command; none of these paths pass through the HTTP handler.

So the handler should validate representation and may reject obvious problems early to save resources. The worker still needs to call a use case that applies the same business rules, and the use case/persistence must protect state-sensitive operations. Do not copy the rule into three handlers and hope every caller remembers to keep them in sync.

## 21. Read a DTO as data, not a mini-service

A request type may contain SKU, quantity, or presence fields. It should not have methods that query a database, call the network, infer actor permissions, or change order state. Keeping DTOs as plain data gives the decoder a clear target and prevents parsing errors from triggering hidden side effects.

The handler may create a different use-case input to drop transport-only fields, attach authenticated identity, or normalize a representation after parsing. The use case then decides whether the action is valid. This follows the same principle as [plain data models with rules in services/use cases](/en/notes/go/plain-models-and-service-rules/).

## 22. Use links to keep responsibilities separate

- [API models, absent/null/zero, and JSON Schema](/en/notes/go/api-data-models-json-and-schemas/) explains wire models, field semantics, and JSON behavior.
- [Validation, security, and resource budgets](/en/notes/go/api-validation-security-and-resource-budgets/) covers size/count limits, downstream cost, sensitive data, and SSRF.
- [Go HTTP servers, routing, and middleware](/en/notes/go/http-server-routing-and-middleware/) follows a request to the handler, context, and connection timeouts.
- [API errors and Problem Details](/en/notes/go/api-errors-and-problem-details/) defines the shared public error representation.
- [Use cases, repositories, and transactions](/en/notes/go/service-usecases-transactions-and-repositories/) keeps business rules and protects state changes.

This note connects those boundaries in one decoder and one use-case call. It does not redefine the resource schema, SSRF policy, full Problem Details contract, or transaction implementation.

## 23. Answer the transfer question

**Does putting a rule in the handler protect a worker call?** No. The handler protects only requests that pass through that handler. A worker receives a job directly, and state may change between the handler’s check and the worker’s execution. Put the business decision in a use case called by both the HTTP handler and worker; protect state-dependent updates with a transaction, conditional write, or suitable atomic mechanism. The handler should still check media type, body limits, and representation shape before accepting the work.

## 24. Sources and version scope

This note reuses the four previously recorded Chapter 10 body-read blocks from **100 Go Mistakes**. W093 uses the #77 JSON-handling material as context for the request boundary; [JSON and Schema](/en/notes/go/api-data-models-json-and-schemas/) remains the full explanation of absent/null/zero, unknown fields, numbers, embedding, and monotonic time. The chapter’s SQL, resource-ownership, handler-return, and HTTP-server material remains in its specialist notes.

Current references: [net/http Go 1.27.3: MaxBytesReader](https://pkg.go.dev/net/http@go1.27.3#MaxBytesReader), [encoding/json/v2 Go 1.27.3](https://pkg.go.dev/encoding/json/v2@go1.27.3), [Go 1.27 release notes](https://go.dev/doc/go1.27), [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), and [RFC 9457: Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html). The example uses Go 1.27+ <code>encoding/json/v2</code>; for API v1 or an older toolchain, check the unknown-field policy and JSON differences separately.


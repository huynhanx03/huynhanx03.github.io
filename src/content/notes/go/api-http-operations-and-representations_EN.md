---
title: "HTTP Operations and Representations"
category: "Go"
tags: ["golang", "api-design", "http", "rest"]
description: "Move from operations and resources to HTTP methods, targets, headers, representations, and statuses while tracing order creation, retrieval, and cancellation requests."
updated: 2026-11-27
translationKey: "go/api-http-operations-and-representations"
---

In the previous note, we started with a consumer's need and identified the operations and resources an API should provide. Now we will represent an operation with HTTP so that clients, servers, and intermediaries can interpret the request consistently.

We will follow a store that creates an order, reads it, and receives a cancellation request. Assume the store keeps cancelled orders so they remain available for history. Under that assumption, cancelling an order is not the same as deleting it from the system.

This note assumes you are familiar with Go [functions](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). The focus is the contract over the network, not how to write an HTTP handler or organize a Go service.

## 1. An operation becomes an HTTP exchange

A capability such as “create an order” is a business-level goal. HTTP asks us to describe how a consumer requests that goal and how the provider reports the result.

A request has a method, a target, headers, and may have content. A response has a status code, headers, and may have content. These parts work together: the method says what the client wants to do to the target; the target identifies the resource the request applies to; headers describe protocol information or representation preferences; content carries the necessary data; and the status summarizes the processing result.

```http
POST /orders HTTP/1.1
Content-Type: application/json
Accept: application/json

{"customerId":"c-17","items":[{"sku":"book-42","quantity":2}]}
```

The client sends a request to create an order to the <code>/orders</code> collection. <code>POST</code> asks the target resource to process the content according to its semantics. <code>Content-Type</code> says the request content is JSON. <code>Accept</code> says the client can receive JSON in the response.

When reading a request, do not look at only the URL or body. Combine the method, target, headers, and content to answer: what is the client asking for, which resource is it acting on, and with what data? When reading the response, combine the status, headers, and content to determine what actually happened.

## 2. The target identifies a resource, not a database table

The request URI identifies the target to which the operation applies. In an ordering API, <code>/orders</code> might represent the collection of orders; <code>/orders/o-482</code> might identify one particular order. This is how a consumer identifies a business concept. It does not promise that the provider has a table named orders or a file at the same path.

A provider can assemble an order representation from several tables, services, or systems while presenting one stable resource to the consumer. Conversely, one database table can contain information about several business concepts that the consumer needs to see separately. Do not generate URLs directly from a database schema.

To find the target, start with an operation described by a verb and a business object: “create an order,” “read an order,” or “search orders.” Inspect its inputs and the outcome the consumer needs. If the target is unclear, refine the operation before choosing a path. “Create,” “search,” and “list” often target a collection; “read,” “update,” and “delete” often target an element. This is a starting heuristic, not a law: a business operation can create a different resource or affect multiple resources.

Also keep a business action separate from an HTTP method. In “cancel an order,” the action is cancellation and the business target may be the order; only then decide whether the contract should update the order, create a cancellation-request resource, or use another representation. Inputs such as a cancellation reason and outcomes such as “pending,” “cancelled,” or “not allowed” help check whether the target represents the full flow.

| Request part | Common role | Example |
| --- | --- | --- |
| Path | Identifies a resource or hierarchy | <code>/orders/o-482</code> |
| Query | Filters, searches, sorts, or modifies a read | <code>/orders?status=ready&limit=20</code> |
| Header | Protocol metadata or representation preference | <code>Accept</code>: <code>application/json</code> |
| Content | Data the operation needs to process | <code>{"reason":"changed_mind"}</code> |

<code>/orders/o-482</code> targets one order. <code>/orders?status=ready</code> targets the collection with a filter. The number of matching items does not make the collection cease to exist. Distinguishing the target helps us choose an appropriate status and interpret the response correctly.

Paths do not have to mirror every relationship in the database. A nested path can express a relationship that matters to consumers, such as <code>/orders/o-482/items</code>; if the relationship has no consumer-facing meaning, nesting the path merely exposes internal structure.

An HTTP request has one target URI, but business processing can still create or update related resources. The primary target says what the consumer asked to interact with; it is not a list of every internal change. Include secondary resources in the contract when consumers need to identify or track them, as with the cancellation-request resource in this example. The provider can manage side effects that consumers do not need to observe.

## 3. A method is the primary source of request semantics

An endpoint name does not determine what a request does. The HTTP method is the primary source of its purpose and of what result the client expects. Standard methods have shared semantics across resources; each resource can allow or disallow a method.

| Method | Meaning to design around | Important standardized property |
| --- | --- | --- |
| <code>GET</code> | Retrieves the current representation of the target | Safe and idempotent |
| <code>HEAD</code> | Like <code>GET</code>, but does not transfer response content | Safe and idempotent |
| <code>POST</code> | Asks the target to process content according to resource-specific semantics | Not inherently idempotent |
| <code>PUT</code> | Replaces the target's current representation with the supplied representation; can create it when the target is known | Idempotent |
| <code>PATCH</code> | Applies a set of changes described by a patch document | Not inherently safe or idempotent |
| <code>DELETE</code> | Removes the target's current representations from the resource interface | Idempotent |
| <code>OPTIONS</code> | Asks which communication options are supported for the target | Safe and idempotent |

<code>POST</code> does not simply mean “create.” It asks the target to process content according to its own rules; creating a resource is only one common case. <code>DELETE</code> also does not require the database to physically remove a row. HTTP describes semantics as observed through the resource interface. The provider may retain audit records or internal history as long as the contract and observable result are correct.

If a method is recognized but the resource does not support it, the server commonly returns <code>405 Method Not Allowed</code> and lists the allowed methods in the <code>Allow</code> header. An endpoint named <code>/orders/search</code> does not turn <code>GET</code> into a state-changing method; a path name cannot override method semantics.

## 4. Safe and idempotent answer different questions

A **safe** method has essentially read-only semantics: the client does not request or expect the request to change resource state. The server can still write an access log or update ancillary metrics; that does not turn the client's read request into a business command. RFC 9110 defines <code>GET</code>, <code>HEAD</code>, <code>OPTIONS</code>, and <code>TRACE</code> as safe.

An **idempotent** method has the same intended effect on the server when the client sends the request once or repeats it. This does not require byte-for-byte identical responses. After the first <code>DELETE</code>, a later request might return <code>404</code>; the requested effect—the target no longer has a current representation—can still be the same. Logs and audit history may also record each request separately.

<code>PUT</code>, <code>DELETE</code>, and safe methods are defined by RFC 9110 as idempotent. <code>POST</code> does not carry this property by default, although an API can design a <code>POST</code> operation to be idempotent if the contract and processing ensure that repeating the requested effect does not duplicate it. Conversely, an endpoint containing “retry” or “create” in its path does not become idempotent by its name.

This distinction matters when a response is lost. A client sends <code>POST</code> <code>/orders</code>; the server may have created the order, but the connection breaks before the client reads the response. Blindly sending the request again could create a second order. The client has grounds to retry safely only if it knows the operation is idempotent or the contract defines a way to recognize duplicate submissions. A dedicated note on idempotency will examine this case in depth.

## 5. Choose a method from the business effect, not the URL's shape

Once you know the resource and outcome consumers should observe, ask which method semantics best match the request:

- **Create a resource in a collection:** commonly use <code>POST</code> on the collection because the server selects the identifier or processes the representation according to the collection's rules.
- **Write a complete representation to a known resource:** use <code>PUT</code> on the resource URI when the client is requesting replacement of its represented state; this is more than “change a few fields.”
- **Change part of a resource:** use <code>PATCH</code> when the content is a patch document with an agreed media type and processing rules.
- **Read a resource or search a collection:** use <code>GET</code>; filters and pagination usually go in the query.
- **Remove a resource from its current interface:** use <code>DELETE</code> if that is the effect the consumer requests and the resource allows it.
- **Process a target-specific operation:** <code>POST</code> can be suitable even when the goal is not to create a simple record.

### Map common operations, then check for conflicts

| Operation | Resource and action | Common method | Example path |
| --- | --- | --- | --- |
| Add a Product to the catalog | Catalog / Add | <code>POST</code> | <code>/products</code> |
| Search products | Catalog / Search | <code>GET</code> | <code>/products</code> |
| Get Product details | Product / Get | <code>GET</code> | <code>/products/{productId}</code> |
| Modify a Product | Product / Modify | <code>PUT</code> or <code>PATCH</code> | <code>/products/{productId}</code> |
| Remove a Product | Product / Remove | <code>DELETE</code> | <code>/products/{productId}</code> |

These are starting recipes, not laws for translating operation names into verbs. In the book’s example, “Search for products” and “Look for similar products” initially look like separate operations. But both are searches on Catalog and both would use <code>GET</code>; the repeated method helps reveal that both steps may share one Search operation. If two operations on the same resource demand the same method but have incompatible meaning or outcomes, return to the Capabilities Canvas, compare their inputs and outcomes, and ask a domain expert whether the operation or resource was split incorrectly. Each method on a resource needs a consistent meaning.

When creating a Product, <code>POST /products</code> is the common choice because the server creates an identifier and returns a reference the client can use to read the Product. If the consumer already has a unique identifier, such as a preassigned ISBN, <code>PUT /products/{productId}</code> can create a representation at the known URI. If the identifier is randomly generated, <code>POST</code> avoids making the client choose a value that could collide with another resource. Do not use <code>PUT /products</code> to add one Product: that URI targets the collection and implies replacing the collection’s representation.

At the recipe level, the book illustrates either <code>PUT</code> or <code>PATCH</code> for “Modify a product” and provisionally chooses <code>PUT</code> because the example is simpler. For a real contract, distinguish them by what is sent: <code>PUT</code> replaces the representation at the target, while <code>PATCH</code> applies a patch document as section 6 explains. The methods look interchangeable only while the exercise has not specified representation details.

This is a starting point for design, not a mechanical conversion from a verb to a method. “Update” might mean replacing a full representation with <code>PUT</code>, partially changing one with <code>PATCH</code>, or invoking a business-specific <code>POST</code> operation. Choose based on what the consumer means, what data is sent, what state follows, and which retry behavior the system may rely on.

## 6. Distinguish PUT from PATCH by what the request carries

<code>PUT</code> and <code>PATCH</code> are not interchangeable names for “update.” With <code>PUT</code>, the request content is the representation used to replace the target's current representation. If the server transforms the content or applies URI-specific constraints, the result still has to fit the resource contract; do not assume every column omitted from the request is preserved.

With <code>PATCH</code>, the request content is a set of instructions for turning the current state into a new state. Client and server must agree on the patch document's media type and rules. Sending a JSON object with a few fields does not, by itself, explain whether omitted fields are kept, deleted, or set to defaults. RFC 5789 requires a server to apply the complete patch atomically: either all direct changes in that patch are applied or none of them are.

<code>PATCH</code> is not idempotent by default. For example, an instruction to “increase quantity by 1” can increase it twice if sent twice. A patch that “sets quantity to 3” can be designed to have the same effect when repeated. If the patch depends on an earlier version of the resource, a condition such as <code>If-Match</code> and an <code>ETag</code> can help reject applying it to a resource that has since changed; that topic belongs in the concurrent-updates note.

Before choosing <code>PATCH</code>, define what the patch document means, how conflicts are handled, and whether it can be retried. If the client is sending the complete desired state of the resource, <code>PUT</code> often expresses that intent more clearly.

## 7. Put each input where it helps the consumer understand it

APIs commonly receive identifiers, modifiers, protocol metadata, and representations. Their locations make clear how the data relates to the target:

| Input role | Question it answers | Common location |
| --- | --- | --- |
| **Resource identifier** | Which resource or element does the consumer target? | Path; a query can also identify it but is often less clear |
| **Resource representation** | What data will create or replace resource state? | The body of <code>POST</code>, <code>PUT</code>, or <code>PATCH</code> |
| **Resource modifier** | What condition filters or adjusts the result without changing the main resource? | Query; use a header if a suitable standard header exists |


- **Path** is suitable for an identifier needed to select a target, such as <code>GET</code> <code>/orders/o-482</code>.
- **Query** is suitable for a filter or modifier for a read, such as <code>GET</code> <code>/orders?status=ready&limit=20</code>. A query starts with <code>?</code>; multiple parameters are joined with <code>&amp;</code>. API contracts usually treat parameter order as insignificant unless they define otherwise; values are represented as strings in the URI.
- **Header** is suitable for protocol information or representation preferences, such as <code>Accept</code>, <code>If-Match</code>, or Authorization.
- **Request content** is suitable for a representation or set of instructions the method must process, such as order-creation details or a patch document.

Not every value belongs in a JSON body. If the order identifier is in the path, the method and path together show which order the client targets. If limit modifies how a collection is listed, the query keeps the request readable as a collection read with a specific condition. If the body carries a representation, <code>Content-Type</code> should describe its actual format.

<code>GET</code> is a case that needs precise wording. HTTP framing can technically carry content, but RFC 9110 says content in a <code>GET</code> has no generally defined semantics; a client should not generate a <code>GET</code> body unless a clear direct agreement exists, and a server should not rely on such a private agreement across intermediaries. Use the path and query for identifiers and read conditions instead of putting them in a <code>GET</code> body. The book also avoids a body for <code>DELETE</code>; RFC 9110 defines no general semantics for <code>DELETE</code> request content, so clients and servers should not rely on a private agreement when intermediaries must interoperate.

The same data can play different roles in different operations. <code>GET /categories/17</code> uses 17 to identify the Category being read, so it is a **Resource identifier** in the path. <code>GET /products?category=17</code> still reads the Product collection; Category only filters that list, so it is a **Resource modifier** in the query. If the API has a distinct capability to retrieve the Products in a Category, a hierarchical path such as <code>/categories/17/products</code> may be appropriate. But a separate screen or a new filter is not enough to create a separate operation: confirm which capability consumers actually need.

Put a representation that creates or replaces a resource in the body; do not move it into a path or header just to shorten the JSON. Headers carry metadata with defined semantics — such as <code>Content-Type</code>, <code>Accept</code>, and <code>If-Match</code> — rather than arbitrary business data. The query fits nonhierarchical modifiers such as product type or description; putting a filter in the path can make it mandatory and create several URIs for the same collection. For an uncommon field, check the [IANA HTTP Field Name Registry](https://www.iana.org/assignments/http-fields) and the specification it references. Registration statuses differ, so verify a field’s status and semantics instead of treating its appearance in the registry as blanket permission to use it.

### Example: a transfer request puts business data in the body

Suppose a consumer creates a new transfer. A request can use `POST /transfers` with a body containing the source account, destination account, and amount:

```http
POST /transfers HTTP/1.1
Content-Type: application/json

{"sourceAccountId":"a-17","destinationAccountId":"a-42","amount":{"value":"25.00","currency":"USD"}}
```

These three values describe the data used to create a Transfer, so the body groups them into one understandable input. The path identifies the Transfer collection targeted by the request; the `Content-Type` header tells the receiver how to interpret the body. Putting an arbitrary amount in a header, or scattering the source and destination accounts across locations with no shared convention, makes it harder for consumers to see which data forms the transfer.

Choose a location according to the input’s role in the operation, not merely because a value can be encoded somewhere. An identifier that selects the target usually belongs in the path, a search condition usually belongs in the query, protocol metadata belongs in headers, and a representation used to create or replace state belongs in the body. For `GET` and `DELETE`, do not invent request-body behavior based on a private assumption: [RFC 9110 §9.3.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.1) and [§9.3.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.5) define no general semantics for request content on these methods.

### Use the path for scope and the query for filters

Suppose a consumer needs to view the transactions belonging to one account over a date range and within an expense category:

```http
GET /accounts/a-17/transactions?from=2026-10-01&to=2026-10-31&category=travel
```

The path says that the transaction collection is being viewed within account `a-17`; the query selects which transactions to return. The parent–child relationship in the path makes the scope visible even when the same transaction identifier could appear in more than one context. Shorten the path to `/transactions` only if transaction identifiers are genuinely unique across the API and the operation does not need account scope. Conversely, do not turn every filter into another path level: a date or category is usually a condition on a collection read, not a new parent resource.

## 8. A representation is not a copy of a database row

A resource is a concept identified through the interface; a **representation** is a way of expressing its state or result in a message. An order can be returned as JSON to one client and in another format to another. A representation can include only the fields useful to a use case; it does not have to expose every internal column.

<code>Content-Type</code> describes the media type of the content in a message. <code>Accept</code> is one way for a client to state the media types it would like in the response. If the server has no representation acceptable under the client's preferences and is unwilling to provide a default, <code>406 Not Acceptable</code> can describe the situation.

Headers and body have different roles. <code>Content-Type</code> is metadata about how to interpret the body; <code>Location</code> can identify a newly created resource; the status belongs in the response start line. Do not put an HTTP status in JSON and make the client infer the actual status from the body. Do not use headers as an arbitrary store for business data that belongs in a representation.

### Put operation outputs in headers or the body

Start with the Success and Error outputs identified during business analysis, then decide where each one belongs. A response has a status that signals the outcome, headers for protocol metadata or a standard URI, and a body for a representation or details. An error status helps the client classify a situation, but usually does not explain enough for a user to know what to fix; put that explanation in the body.

| Output to return | Common location | Example |
| --- | --- | --- |
| Success, error, or accepted-for-processing outcome | Status | <code>200 OK</code>, <code>400 Bad Request</code>, <code>202 Accepted</code> |
| URI of a newly created resource | Standard <code>Location</code> header | <code>/products/p-81</code> |
| Representation, matching list, empty list, or error details | Body | JSON describing a resource, <code>[]</code>, or error information |

Standard headers usually cover common needs. Put business data in the body; add a custom header only when the contract has a clear reason and consumers need it. The body can carry data in the negotiated format; <code>204 No Content</code> is the deliberate success response with no body.

JSON does not determine whether an API is REST, and it does not make a resource identical to a Go object. The contract describes data a consumer can rely on; the provider chooses how to translate it to internal models and storage. API fields, nullability, enums, and schema design are developed further in the note on API data models and JSON Schema.

## 9. A status must describe the operation's actual outcome

The response status tells the client the outcome of the request. In an HTTP/1.x status line, a three-digit code appears with a short reason phrase, such as <code>404 Not Found</code>; clients should classify by the code rather than parse the phrase text. Choose the status after determining what the server actually did:

| Status | Meaning in an API contract |
| --- | --- |
| <code>200 OK</code> | The request succeeded; the response commonly carries a resource representation or processing result. |
| <code>201 Created</code> | The request created one or more resources. The primary resource is identified by <code>Location</code>, or by the target URI if that header is absent. |
| <code>202 Accepted</code> | The request has been accepted but processing is incomplete; this does not promise that the task will eventually be performed. |
| <code>204 No Content</code> | The request succeeded and the response has no content. |
| <code>400 Bad Request</code> | The server cannot or will not process a request that appears malformed, incomplete, or otherwise invalid at the request/input level. |
| <code>404 Not Found</code> | There is no current representation for the target, or the server is unwilling to disclose it. |
| <code>405 Method Not Allowed</code> | The method is recognized but unsupported by the resource; the response must include <code>Allow</code>. |
| <code>409 Conflict</code> | The request conflicts with the target's current state; the content should help identify the conflict. |
| <code>415 Unsupported Media Type</code> | The server refuses the content because it does not support that media type. |
| <code>422 Unprocessable Content</code> | The content is well-formed but its instructions cannot be processed. |
| <code>5xx</code> | The server knows it has failed or cannot perform the method in this situation. |

Status codes from <code>100</code> to <code>599</code> belong to one of five classes. A class gives the broad outcome; the specific code communicates the exact meaning chosen by the API contract.

For an uncommon status, check the [IANA HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes) to confirm that the code is registered and to review its standard meaning. If an operation uses an uncommon method, also check the [IANA HTTP Method Registry](https://www.iana.org/assignments/http-methods) and the specification it references. The registries help prevent invented codes and confirm method semantics; the appropriate status still depends on the operation outcome, its cause, and the method.

| Class | General meaning | Common example or role |
| --- | --- | --- |
| <code>1xx</code> | Interim information; the request continues | Uncommon in basic API operations |
| <code>2xx</code> | The server processed the request successfully | <code>200 OK</code>, <code>201 Created</code>, <code>204 No Content</code> |
| <code>3xx</code> | The client must redirect or take another protocol step | Redirects; may appear in long-running or upload flows |
| <code>4xx</code> | A request/consumer-side problem means the server cannot or will not process it | <code>400 Bad Request</code>, <code>404 Not Found</code> |
| <code>5xx</code> | The provider failed or cannot complete the request | <code>500 Internal Server Error</code> |

Typical APIs use <code>2xx</code>, <code>4xx</code>, and <code>5xx</code> most often. If a client does not know a specific code, the class still helps it classify the result. Choose the code from the outcome, its cause, and the method's semantics. Do not invent a code outside the standard registry to create a private convention; unfamiliar codes are harder for clients and intermediaries to interpret. When no specialized meaning is needed, start with a familiar code in the class and document the contract.

### Map outcomes to statuses and response data

The table is a starting recipe for the store's five operations; it also helps expose missing response data. A status does not determine the body: two <code>200 OK</code> responses can have different data, such as a Product for a read and an empty list for a search with no matches.

| Successful operation | Common status | Response data |
| --- | --- | --- |
| Search | <code>200 OK</code> with or without matches | Matching Products or an empty list in the body |
| Read | <code>200 OK</code> | Resource representation in the body |
| Create with <code>POST</code>, or create at a known URI with <code>PUT</code> | <code>201 Created</code> | Created representation or minimal information for later retrieval; resource URI in <code>Location</code> |
| Update | <code>200 OK</code> when returning the modified representation; <code>204 No Content</code> when there is no response data | Updated resource in the body for <code>200</code> |
| Delete | <code>204 No Content</code> when only confirming removal; <code>200 OK</code> when returning status information | No body with <code>204</code>; status data with <code>200</code> |
| Error | <code>4xx</code> or <code>5xx</code>, according to cause | Error information in the body |

Do not return <code>404</code> just because a collection has no matching items. <code>GET</code> <code>/orders?status=ready&limit=20</code> can return <code>200 OK</code> with an empty representation []: the collection exists, but this search did not match an order. <code>404</code> is more appropriate when a specific target such as <code>/orders/o-482</code> has no current representation or is hidden.

<code>202</code> does not mean “successfully completed.” It confirms only that the request was accepted for processing and remains incomplete; a later decision can still reject it. If the client needs to track the work, the response should describe its current status or where to check. Conversely, <code>201</code> says a new resource was created; it does not prove that some other business step has completed if the created resource is only a request.

### Make a transfer response ready for the consumer's next step

If the operation creates a new Transfer resource, the response can use `201 Created`, put the transfer URI in `Location`, and return a representation sufficient for the application to display the result or continue its workflow — for example, the transfer ID, source and destination accounts, amount with currency, and current status. Returning only an ID and forcing the client to make another call for fields it immediately needs adds an avoidable round trip. “Sufficient” still has a boundary: return data relevant to the transfer and the caller's access, not every detail about the account owners.

If the transfer has only been accepted for processing and its business outcome is not yet known, represent the pending state with `202 Accepted` and a way to check progress; do not use `201` to imply that the funds have moved. The status depends on the operation's actual outcome and on which resource was created.

## 10. Trace the complete create, read, and cancellation-request flow

Assume the store identifies an order using an identifier generated by the server. The client wants to create a new order, read its current status, and then send a cancellation request. Each request is a separate message; a response from one step supplies data for the next.

### Create the order

```http
POST /orders HTTP/1.1
Content-Type: application/json
Accept: application/json

{"customerId":"c-17","items":[{"sku":"book-42","quantity":2}]}
```

The <code>/orders</code> collection receives a representation to process the order-creation request. The server checks the data and business rules. If a new order resource is created, one possible response is:

```http
HTTP/1.1 201 Created
Location: /orders/o-482
Content-Type: application/json

{"id":"o-482","customerId":"c-17","status":"awaiting_payment"}
```

<code>201</code> says a resource was created. <code>Location</code> identifies the order; the body immediately returns a useful representation to the client. RFC 9110 recommends a <code>201</code> response with <code>Location</code> and a representation describing the result when a <code>POST</code> creates a resource; the target URI can still identify the primary resource if <code>Location</code> is absent.

When reviewing the MyFiles example in Chapter 5 of *Designing Web APIs*, notice that its tables contradict each other: Table 5-4 says <code>200 Created</code> for a create operation, while Table 5-5 says <code>201 Created</code>. RFC 9110 defines <code>200</code> as OK and <code>201</code> as indicating that one or more new resources were created. The same example calls <code>202 Accepted</code> “updated successfully,” but <code>202</code> only confirms that a request was accepted for processing; it does not say the update is complete. Once a side effect is finished, choose a status that reflects the completed result; use <code>202</code> while processing is still pending.

### Read its status

```http
GET /orders/o-482 HTTP/1.1
Accept: application/json
```

If the order has a current representation:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"id":"o-482","status":"awaiting_payment","total":480000}
```

<code>GET</code> targets the order through its path. The body is the representation selected for this request, not necessarily a dump of the database row. If the order does not exist or the server does not disclose it, the response can be <code>404</code>.

### Send a cancellation request

Under this note's assumptions, the store keeps the order for history and cancellation has its own lifecycle. We model the cancellation request as a resource that can be tracked:

```http
POST /orders/o-482/cancellations HTTP/1.1
Content-Type: application/json
Accept: application/json

{"reason":"changed_mind"}
```

If the server creates a cancellation-request resource:

```http
HTTP/1.1 201 Created
Location: /orders/o-482/cancellations/c-91
Content-Type: application/json

{"id":"c-91","orderId":"o-482","status":"pending"}
```

This response says that the cancellation-request resource was created. It does not say that the order has already been cancelled: its status is pending. The client can read the cancellation request or read the order again to learn the eventual outcome. If the business decision is immediate, the new resource can represent the completed outcome; if work is still waiting, the resource's status must say so.
## 11. Change a condition to distinguish failure, conflict, and pending work

Now assume the order has been handed to a carrier. The cancellation request has the right target and valid JSON, but the current business rule does not allow cancellation. This is not a syntax error; it conflicts with the resource's current state. The API can return <code>409 Conflict</code> with a representation explaining that the order has entered delivery. If nothing was created, the response should not pretend a cancellation resource exists.

If the request content is invalid JSON, <code>400 Bad Request</code> may fit. If the JSON is valid but violates a business rule tied to the submitted content, the API might use <code>422 Unprocessable Content</code>, depending on its contract. If the target order does not exist or cannot be disclosed, it might return <code>404</code>. A status should describe the specific failure instead of using one code for every branch.

Another design is to process cancellation asynchronously. If the server accepts the request but has not finished processing it, <code>202 Accepted</code> says exactly what is known: the request was received, the final outcome is not yet known, and it may never be acted upon. The response should provide the current status or a place to monitor it. If the server actually creates a resource that tracks cancellation in that response, <code>201 Created</code> can describe creation of that resource. The statuses answer different questions: “which resource was created?” and “has the work completed?”

If the client sends a cancellation request and the response is lost, it cannot know whether the server never received it, created a cancellation resource, or already processed it. Because <code>POST</code> is not idempotent by default, a retry can create duplicate cancellation requests unless the contract provides a deduplication mechanism. Do not infer retry safety from an endpoint named “cancel”; define the semantics and duplicate-request mechanism in the idempotency note.

### Use the output table to find missing errors

Assigning statuses to each outcome often reveals errors that were not recorded during needs analysis. Trace each operation's input and target and check at least three branches:

| What to check | Common error to represent | Why |
| --- | --- | --- |
| Required query or body data is missing or invalid | <code>400 Bad Request</code> | The consumer can correct the data or request |
| A path contains an identifier but the target has no current representation | <code>404 Not Found</code> | The request targets a resource that does not exist or is not disclosed |
| An unexpected implementation or infrastructure failure occurs | <code>500 Internal Server Error</code> | The provider cannot complete the request, and the consumer cannot fix its input |

This is a starting point for finding errors, not a final list. Add business branches such as conflicts, access rules, unsupported media types, or pending work when they matter to the contract. Put the cause and outcome in the body so the client can tell whether to correct the request, retry later, or alert an operator.

## 12. Not every business operation is CRUD

The word “cancel” does not force us to use <code>DELETE</code>. <code>DELETE</code> <code>/orders/o-482</code> means the provider removes the target's current representation according to the contract; it does not by itself express a workflow with a reason, processing status, and history. If the consumer needs to track a cancellation request, a cancellations resource has its own meaning. If cancellation only changes the order's status and has no independent business concept, a <code>PATCH</code> with a clear patch format might be reasonable. If the target is defined to process a business command, <code>POST</code> may also fit.

Three common approaches for operations that do not fit ordinary CRUD are:

1. **Create a resource for the action or request.** For example, <code>POST</code> <code>/orders/o-482/cancellations</code> creates a cancellation request with an identifier and lifecycle.
2. **Use a business concept with its own lifecycle.** For example, a cancellation record that staff can inspect, process, or reject.
3. **Focus on the result.** If the real goal is to create a new resource, represent that resource instead of mimicking internal steps.

“Check out a cart” shows why a business verb cannot be translated automatically into one of the five CRUD recipes. First identify which target makes sense to consumers: an action resource that starts processing, a business concept named from the action, or the resulting resource. Only then choose a method and path; the word “checkout” alone does not determine the contract.

### Three ways to represent the same “do” operation

**Use an action resource.** The <code>POST</code> method means the server processes a request according to the target resource's meaning, so an action can appear in a path such as <code>POST /do</code> or <code>POST /carts/{cartId}/check-out</code>. The body can carry inputs; the response body can carry the result. If checkout creates an Order, the response can be <code>201 Created</code>, with order details in the body and <code>Location: /orders/123456</code>. If the action is a temporary calculation such as <code>POST /sum</code>, the request can send two numbers in the body and a <code>200 OK</code> response can carry their sum; not every action needs to create a lasting resource.

**Turn the verb into a business concept.** “Check out” can become a **Checkout** resource with a collection at <code>/checkouts</code>; a request creates a checkout, which the consumer can later read or search. Turning a verb into a noun may require a suffix such as <code>-ing</code>, <code>-ance</code>, <code>-ence</code>, <code>-ment</code>, <code>-tion</code>, or <code>-sion</code> — for example, “do” becomes “doings” and “execute” becomes “executions.” This is useful when a process takes time or has a lifecycle worth tracking.

**Focus on the resulting resource.** If the consumer cares about the new order, represent the **Order** directly with <code>POST /orders</code> and return its representation and URI in <code>Location</code>. The consumer need not understand every internal checkout step if the contract's purpose is simply to create an order.

All three can fit; choose according to what consumers need to identify and track. The book generally prefers a business concept or the result over an action resource because they make it clearer how a contract can be read, updated, and extended. An action resource remains valid when the action itself is the right target.

Three GitHub examples in *Designing Web APIs* make the choice concrete. To archive a repository, the request uses <code>PATCH /repos/saurabhsahni/Hacks</code> with <code>{"archived": true}</code>: archiving is represented as repository state. To lock an issue, the example uses <code>PUT /repos/:owner/:repo/issues/:number/Lock</code>, treating the lock operation as an action attached to the issue. Code search is shown as <code>GET /search/code?q=:query</code>, because the client is requesting a read result constrained by a search query. These are GitHub examples from the book's 2018 publication context; the lesson is how a contract represents state, action, or query, not that current APIs should copy an old URL.

These are design options, not a rule that every API must use nouns in its paths. The deciding questions are: what does the consumer need to do, what does the target represent, what result exists after the request, and which method semantics can all participants rely on?

### Exercise 9.3: do not hide rescheduling inside a general update

The Appendix 18 solution points out an important distinction: changing one event field looks like a data update, but changing the event date is really **rescheduling**. If consumers need to request and follow that action, an operation explicitly named for rescheduling communicates its purpose better than `PATCH /events/{eventId}` with a `date` field whose business meaning is hidden. Conversely, if a user is only editing a date in a draft and there is no separate business workflow, `PATCH` can still fit. Choose according to the action’s meaning and lifecycle; changing a date does not automatically require a new endpoint.

## 13. HTTP APIs, REST, and other paradigms

HTTP is a protocol with its own semantics. REST is a broader architectural style; an API with JSON, noun-like paths, and familiar methods does not automatically satisfy REST in full.

REST has these constraints; each changes how clients and servers work together:

| Constraint | Meaning in the interaction | Tradeoff to understand |
| --- | --- | --- |
| Client–server | Separates the client's interface and experience from the server's resource management, business rules, and storage. | The two sides can evolve more independently, but they need a clear contract. |
| Statelessness | Each request carries enough context to be understood; the server does not need to remember a client's previous request sequence to process the current request. Resource business state can still live on the server. | Scaling and request recovery become more predictable, but clients often repeat necessary metadata on each request. |
| Cache | Responses state when a representation may be stored and reused. | This can reduce requests and latency; incorrect or missing cache rules can expose stale data. |
| Uniform interface | Clients manipulate resources through consistent semantics instead of learning a separate protocol for each endpoint. | Intermediaries can understand shared methods and metadata; some domain actions need careful representation. |
| Layered system | A client can pass through a proxy, gateway, or other intermediary without knowing the system behind it. | This creates places for security, caching, and routing; extra hops can add latency and make the request path harder to observe. |
| Code-on-demand (optional) | A server can send executable code to extend a client's capabilities. | This can reduce what a client needs to ship in advance, but adds trust and execution concerns; many APIs do not use this optional constraint. |

The uniform interface has four related ideas. A URI identifies a resource; a representation lets a client request a resource change without knowing how it is stored; messages describe themselves through methods, statuses, headers, and media types; and hypermedia provides links or next actions so clients can follow application state instead of guessing every URL. An API that uses HTTP, JSON, and noun-like paths does not necessarily satisfy all these ideas.

An API that uses HTTP semantics consistently can benefit from a shared interface. A claim of strict REST, however, requires considering the architectural constraints, not just URL shapes. In practice, a design can choose another style if it serves consumers more clearly; it should then use the right name for that style.

### REST is not decided by arguments about path names

The book points out two debates that can become circular: whether an action resource such as <code>POST /do</code> is “RESTful,” and whether a collection must use a plural or singular noun. HTTP does not limit a resource to a physical object; a resource can be a business concept, process, or action. An action resource is therefore not automatically non-REST. Likewise, singular versus plural is a naming convention, not an architectural constraint. Evaluate method semantics, representations, messages, and system constraints; do not decide RESTfulness from one URL.

REST aims to support distributed systems that are efficient, scalable, reliable, simple, portable, and modifiable. Its constraints help achieve those qualities, but their tradeoffs should be judged in the actual context rather than used as a label to win an argument.

| Paradigm | How the consumer expresses a request | Tradeoff to consider |
| --- | --- | --- |
| REST over HTTP | Identifies a resource, then uses shared methods and representations | Fits resources and operations with clear semantics |
| RPC | Calls a named operation with arguments | Useful when the API revolves around actions; each operation needs clear conventions |
| GraphQL | Sends a query or mutation and selects the response shape | Flexible for clients, but query analysis, limits, and optimization become more complex |
| Event-driven | Sends or receives events through webhooks, WebSockets, or streaming | Fits proactive updates or long-lived exchanges; adds delivery and connection-lifecycle concerns |

These paradigms can coexist when each serves a clear need. This note focuses on mapping request–response operations to HTTP; a separate note compares REST, RPC, GraphQL, and WebSockets in more detail.

## 14. Self-check: how should a business operation be represented?

**Question:** A store wants customers to cancel an existing order. The order must remain available for history, and a staff member may need to approve the cancellation. Should the API use <code>DELETE</code> <code>/orders/{id}</code> or another operation?

**Reasoning:** The order remains a resource that consumers need to read, so representing “cancel” as deleting its current representation would misstate the goal. The request may also remain incomplete and need its own status. If the domain treats a cancellation request as a concept with an identifier and lifecycle, <code>POST</code> <code>/orders/{id}/cancellations</code> can create that resource. <code>201</code> fits when that resource has been created; the body should say whether it is pending or complete. If the server merely accepts work to process later and has not created a trackable resource, <code>202</code> may fit, with a status or monitoring location. If the order has shipped and current state prevents cancellation, <code>409</code> describes the conflict.

**Answer:** Choose an operation from the meaning and lifecycle the consumer needs, then check that the method, target, input, status, and representation tell the same story. Use <code>DELETE</code> only when the requested semantics really are to remove the resource from its current interface; do not use it just because the everyday word is “delete” or “cancel.”

## 15. Observe operations from the REST angle before choosing their HTTP representation

### Keep capability discovery separate from interface design

The design process has several connected layers. We start with needs, identify capabilities and operations in natural language, and then design the programming interface — the book assumes a REST API here. Next we describe the interface, enrich its design artifacts, and move on to development, testing, deployment, and operation. Quality lenses such as doing the right job, being usable and interoperable, meeting security/performance/efficiency/backward-compatibility/extensibility constraints, and following a reasoned design process still matter throughout.

Keeping these concerns separate prevents a conversation with a domain expert from drifting into <code>GET</code>, URLs, or JSON too early. Subject-matter experts help identify meaningful business concepts and data; they do not need to decide in advance which HTTP method represents an API action. Once a capability is clear, observe it from the REST angle to identify resources, relations, actions, inputs, and outcomes. Then represent the operation with a method, path, status, and data location. Only after that do we refine data names, types, and organization.

A library example shows why this order matters. If we start with CRUD, we might quickly choose <code>GET /books</code> to search for books and <code>GET /books/{bookId}</code> to read one. But does <code>DELETE /books/{bookId}</code> really describe deleting a book from the catalog? Does it remove physical copies, handle an open loan, and update the borrower? “Lend a book” is a business action; it does not automatically become a CRUD operation on a <code>Book</code> resource. Ask what the library needs its consumers to accomplish before choosing resources and HTTP representations.

### HTTP lets applications built with different technologies communicate

HTTP is a synchronous request–response protocol: a client sends a request to a server, which returns a response to that request. Standard methods such as <code>GET</code> and <code>POST</code> give both sides shared vocabulary; a request also has a target identifying a resource, a status reporting the result, and optional content carrying a representation.

A browser and the <code>curl</code> command can both send <code>GET /blog</code> to a web server. The browser parses the returned HTML and fetches referenced JavaScript, CSS, or images; <code>curl</code> prints the received HTML. Likewise, a mobile app, terminal, Go application, or Python script can send <code>GET /products</code> to a REST API. The server does not need to use the client's language or technology; it can return structured data instead of HTML without changing the nature of the HTTP exchange. JSON is one representation choice; a later chapter examines JSON, XML, and CSV.

### REST requires HTTP semantics to be respected

In the book's examples, a REST API is a web API that uses HTTP extensively and respects its semantics. Merely using HTTP as a transport does not make an API behave like REST.

Compare two ways to delete a product that does not exist. A contract that respects HTTP could send <code>DELETE /products/123</code> and return <code>404 Not Found</code> because the target has no current representation. An API that only “looks REST-like” might send <code>GET /deleteProduct/123</code>, perform a change through a read method, and then return <code>200 OK</code> with a body such as <code>{"error":"Not found"}</code>. An intermediary sees a read method and a success status even though the operation attempted a change and failed. The method and status must report the actual outcome so clients, caches, and intermediaries can rely on the shared contract.

An API can choose another interaction style when its consumers and context call for it, but it should use the right name and understand which interoperability rules must be agreed on separately. In an HTTP ecosystem, following standard semantics usually makes an API easier to use with common tools.

### Use the Capabilities Canvas to find resources, relations, and actions

Use the previous note's capability analysis as input instead of starting with URL names. In the online-shopping example, the use cases are customers buying products and catalog administrators adding products. When the Capabilities Canvas is pivoted around operations, steps such as searching for products can appear in both use cases; comparing inputs, outcomes, and failures helps distinguish reusable operations from administration-specific capabilities.

| Business operation | Related resource or concept | Action | Input to trace | Outcome to record |
| --- | --- | --- | --- | --- |
| Search for products | Catalog | Search | Search filters or characteristics | Matching products, or no results |
| Get product details | Product | Get details | Product selected by the user | Product information, or product not found |
| Add a product to the catalog | Product and Catalog | Add | Product and target catalog | Product is in the catalog, or the request is rejected |
| Modify a product | Product | Modify | Selected product and changed information | Product is updated, or it does not exist |
| Remove a product from the catalog | Product in a Catalog | Remove | Selected product | Product is removed, or it does not exist |

The operations reveal Catalog and Product as concepts to represent; their relation is that a catalog contains many products. “Search,” “get details,” “add,” “modify,” and “remove” describe actions grounded in the discovered needs, but they do not yet choose a method or path. Keeping inputs and failure outcomes next to each operation also helps distinguish “no product matched” from “the catalog resource does not exist.”

A spreadsheet pivot table can reorganize the Canvas so <code>OPERATION</code> comes before input, success, failure, step, use case, and user. Filter by operation to compare similar steps, but preserve the step order within each use case; arbitrary sorting can erase the business sequence. In this pivot table, turn off total calculations because these are descriptions to group, not numbers to add. After identifying unique operation names, move the findings into Operations and Resources tables for the next design steps. Choosing methods, paths, and data shapes is subsequent work, not an automatic result of pivoting the table.

## 16. Derive resources, actions, inputs, and outputs from operations

### A resource is a business concept, not a table or class

In HTTP, a resource can be anything that can be identified and represented, such as the <code>/blog</code> page or an image. When observing a REST API, we look for a business concept meaningful to the API and its subject-matter experts: usually a domain noun or noun phrase that can be named independently and acted on. In the store example, **Product** is a resource; a product name is usually one of its properties. Price could also be a resource if the API needs to track its own lifecycle or history.

The resource-and-method model can feel familiar to object-oriented programmers: a resource resembles an object or class, and an HTTP method resembles a method acting on it. This is only a limited analogy. A class can have its own method set, named by its author; HTTP relies on standardized methods such as <code>GET</code> and <code>POST</code> whose semantics are shared. Each resource supports the methods that make sense for it, while clients can still interpret them through the same conventions.

Do not infer resources from code or database diagrams. A resource is not a Go class or a database row; the physical model can change while the consumer-facing concept remains stable. An operation usually manipulates one resource, while several operations can act on Product: retrieving details, modifying it, and removing it all involve Product.

### Use the description, inputs, and outcomes to identify the resource

Start with the main noun the operation's verb acts on, then check that choice against its input, success, and failure. “Get product details” and “Modify a product” both point to **Product**: the returned information, selected product, or modified information all center on it. If the resource is still unclear, try shortening or expanding the operation description to expose its real target.

“Add a product to the catalog” might suggest that the operation acts on Product, but the shorter phrase “Add to the catalog” makes **Catalog** stand out as the destination receiving the product. By contrast, “Remove a product from the catalog” can be shortened to “Remove a product”; its input and outcome both concern **Product**, so Product is the resource. For “Search for products,” we can expand the phrase to “Search for products matching filters in the catalog,” then shorten it to “Search in the catalog”: Catalog is the resource being searched.

Rephrasing is a way to test a hypothesis, not a naming law. If this is “a merchant's catalog,” the actual resource may be that merchant's catalog; shortening it to a generic catalog would lose a relationship level. Confirm the meaning with domain experts. A catalog can contain many Products, and a Product belongs to a Catalog. Some resources have no relationships; do not invent one just to fill every row in a table.

### Record the action as a verb before mapping it to HTTP

Once the resource is clear, take the main verb in the operation description as the action: **Add** acts on Catalog; **Search** acts on Catalog; **Get**, **Modify**, and **Remove** act on Product. These are business verbs describing what the consumer needs to do.

Do not replace these verbs with CRUD or HTTP methods too early. “Add” does not automatically mean <code>POST</code>; “Remove” does not automatically mean <code>DELETE</code>. First establish the action, resource, inputs, and outcome. Mapping to a standard method comes later and must respect that method's semantics.

### Merge inputs from steps that share an operation

In “Check a product detailed info” and “Verify if product is different,” the consumer might supply “Selected product” in one step or receive a “Found product” from a previous search. These names refer to the same kind of data: a **Product reference**. Merge them into one context-agnostic input. “Modify a product” needs a Product reference and the modified information; “Remove a product” needs a Product reference.

The resource an action operates on usually does not need to be repeated as one of its action inputs. For “Add a product to the catalog,” Product is the data being added, while Catalog is the target resource already known in the single-catalog example; therefore, we do not need a separate catalog input. If the system has multiple catalogs, the input may need a Catalog reference. That is a reason to ask subject-matter experts about another use case such as “Manage catalogs,” not to assume every API either has or does not have this input.

Likewise, “Search for products” can appear with “filters” in the buying flow and “characteristics” in the catalog-administration flow. After asking subject-matter experts, we can merge them into **Filters**: criteria used to find products. If the two names might mean different things, keep them separate and reconsider them when designing the data model. Details such as pagination or each field's exact shape can be refined later; at this stage, do not lose an important input.

### Merge outputs by operation and classify them as success or error

Each operation needs one output list that covers every step using it. For each output, record its description, whether it is **Success** or **Error**, and its data if any. Two steps — “Check a product detailed info” and “Verify if product is different” — use “Get product details”; their outcomes can be merged into **Product information** on success, with Product data, and **Product not found** on error, with no data. This creates a contract for the operation rather than separate outputs for each use case name.

Catalog-administration operations follow the same approach: **Add** can succeed with “Product added to the catalog” or fail with “Wrong product information”; **Modify** can return “Product modified” or “Product not found”; **Remove** can return “Product removed” or “Product not found.” A single-step operation may not need output merging, but its outcome and type should still be recorded.

Check that outputs have the same meaning. A list that mixes unrelated concepts such as Books and Toothbrushes may indicate that we grouped different resources together; by contrast, Product details with a provider summary can be a reasonable representation when consumers need both. Do not force unrelated concepts into one output merely to make the table shorter. An operation may, however, intentionally combine several kinds of data into one concept useful to its consumer — such as a dashboard — so judge what the result means instead of mechanically applying a “one data type per response” rule.

### Keep output classification stable across use cases

When the same operation appears in several flows, success or error should describe the result of that operation, not whether the next step in a particular use case is convenient. For example, **Search products** can complete successfully even when no matching products are found. We can record **No products matching filters** as **Success**, with no product data. In a buying flow, the consumer interprets that result as being unable to buy the item; in a catalog-addition flow, the same empty result may indicate that the product is not yet present and can be added. “No search results” does not mean “the search operation failed” or “the Catalog resource does not exist.”

Likewise, **Get product details** can return information about a Product that is out of stock. The operation still succeeded because it found and returned Product information; stock quantity is part of that data. A buying flow may stop because the item cannot be purchased now, while an administrator still receives the information needed for an inventory check. Consumers may want different business outcomes, but that does not change the meaning of the operation that reads a Product.

The book example of reading a book applies the same principle. The success output of **Read a book** is a **Book**; whether it has been borrowed is information about that book. A reader may interpret “already borrowed” as being unable to read it, while a librarian checking its loan status receives a useful answer. Do not make the same Book a success in one use case and an error in another. If the book itself does not exist, that is a different error outcome.

### Practice: derive resources, actions, inputs, and outputs from the exercises

The four end-of-chapter exercises test this analysis. Record the resource and action first; then separate the target resource from its inputs and classify outputs by what the operation means. The results below summarize the author's solutions; they are not mandatory templates for every API.

1. **Online-course API:** a teacher sets up a course with a syllabus, difficulty, and topics; a student searches by topic or difficulty and views course information, while course modification changes those properties. The **Courses** resource is used for **Set up** and **Search** actions; the **Course** resource is used for **Verify** and **Modify**. The relation is that Courses contains many Course resources. A collection and an element in that collection can be different operation targets; an action name alone does not determine an HTTP method.
2. **Air-travel API:** **Search flights** operates on the **Flights** resource with inputs such as departure airport, destination, departure date, and airline. **Book a flight** still concerns Flights, but it needs a reference to a particular flight (possibly its flight number), a date, and a passenger; the passenger may be a reference or information such as a name and passport number. The resource under discussion does not automatically become an input — the consumer still has to identify which flight to book.
3. **Fitness and wellness API:** a list that combines meal-plan logs with sleep logs, or workout history with nutrition-advice logs, may group different concepts and should probably be split into more suitable outputs. But **Get today’s dashboard** can combine today’s workouts and meals with a summary of last night’s sleep: here, “today’s dashboard” is a meaningful aggregate result. Data variety alone does not prove a design is wrong; ask whether consumers see the data as one coherent result.
4. **Library API:** the success output of **Read a book** is a Book. Borrowed status is interpreted according to the consumer and purpose: a reader needs to know whether the book is available to borrow or read; a librarian may only need to confirm that it has been borrowed. Keep the operation's output stable and let consumers interpret the status in their use cases.

The exercises do not ask us to map operations immediately to <code>GET</code>, <code>POST</code>, or a URL. They check whether we have identified the concept an operation acts on, the data the consumer needs to provide, and the outcome the operation actually returns.
## 17. Represent operations with meaningful paths and resource relationships

Chapter 3 helps us identify resources, actions, inputs, and outputs from user needs. Chapter 4 continues by choosing how HTTP represents what we have learned. Work in this order so each decision answers one question.

### Turn a Capabilities Canvas operation into an HTTP exchange

The **Search for products** operation has a **Catalog** resource, a **Search** action, **Filters** as input, **Products matching filters found** as an output, and **Product information** as its data. When we map it to HTTP, we can record each decision:

| What we know about the operation | HTTP decision | Product-search example |
| --- | --- | --- |
| The resource is a Catalog containing Products | Choose a path that identifies it | <code>/products</code> |
| The action is Search | Choose a method that expresses the effect | <code>GET</code> |
| The input is Filters | Choose where to send the input | Query, such as <code>?type=BD</code> |
| The search has no protocol or processing error | Choose a status for the outcome | <code>200 OK</code>, even when no products match |
| The output needs Product information | Choose where to return the data | Response body |

A compact exchange could look like this.

Request:

```http
GET /products?type=BD HTTP/1.1
Host: shop.example
Accept: application/json
```

Response:

```http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: 50

[{"id":"12345","name":"Cowboy Bebop","type":"BD"}]
```

These decisions connect the operation to HTTP: the path identifies the resource, the method carries the action’s semantics, the query carries the filter, the status reports the outcome, and the body carries Product information. Finding zero products can still be a successful Search; the consumer uses the empty result to choose what to do next. At this point we do not need to model every Product field. First decide where data belongs; design its fields and types later.

This is a way to organize design work, not a runtime sequence inside the server. A provider may query several tables, call a cache, or perform a calculation; the HTTP contract still describes the resource and result visible to the consumer. For the distinction between an HTTP message and the connection and transport carrying it, see the companion [note on HTTP messages and connections](/en/notes/network/http-messages-semantics-and-connections/).

### Choose paths that are meaningful to consumers and identify resources

A path is the part of a target URI that points to a resource; it is not a directory path or database schema. Within one API contract, do not use the same path to identify two unrelated resources; a resource may sometimes be reachable through more than one path. An API may have a prefix such as its name or version — for example, <code>/shopping/v1</code> — before the resource path <code>/products</code>. Slashes separate path segments. A path parameter is often written as a placeholder in documentation, such as <code>/products/{productId}</code>; in a request, the consumer replaces the placeholder with a real value, such as <code>/products/12345</code>. Parameters can appear in several segments or be combined with fixed text.

A path can be unique without being understandable. <code>/xyz</code> might distinguish a resource but does not tell users what it is; <code>/cat</code> might be an abbreviation they forget; <code>/catalog</code> communicates a clearer concept. If the API treats the Product list as the collection consumers use, <code>/products</code> may express the resource better. Choose names from the domain language, not from table names, packages, or storage structure. Avoid cryptic abbreviations and use a consistent trailing-slash convention; a router or intermediary may handle <code>/path</code> and <code>/path/</code> differently.

### Use identifiers for elements and hierarchy for relationships

A Product usually needs an identifier because its name may not distinguish two products. A path that contains only <code>/product</code> does not select an element; <code>/12345</code> lacks context; and a generic parameter such as <code>/{reference}</code> may become ambiguous if the API later adds Suppliers. Pairing the resource type with its identifier helps consumers understand the target: <code>/products/12345</code>. A name such as <code>{productId}</code> in documentation is a placeholder explaining the parameter’s role, not a final decision about a schema field’s type.

If a Catalog contains Products, a path can show both the collection and an element: <code>/products</code> for the collection and <code>/products/{productId}</code> for one Product. When a consumer must identify a Product within a particular Catalog, a hierarchy can make that relationship clear: <code>/catalogs/{catalogId}/products/{productId}</code>. Put the parent before its child; <code>/products/{productId}/catalogs/{catalogId}</code> is harder to read because it reverses the relationship. Collection names are commonly plural, with an element identifier after them, though a singular collection is also valid in some APIs. A consumer can append an identifier to the collection path to form an element path, as in <code>/products</code> → <code>/products/12345</code>; this pattern is familiar across many APIs.

A hierarchy should express a relationship consumers need to understand, not one that happens to exist in the database. If there is one global Catalog, the flat path <code>/products/{productId}</code> may be enough; if there are several Catalogs and an identifier is unique only within one of them, the parent path helps identify the right resource. Deep nesting makes paths long and harder to interpret, so add a level only when it carries useful information.

Path conventions make an API easier to read, but a noun-based path or parent-child structure alone does not prove that the entire API follows REST. Check uniqueness, meaning to consumers, domain relationships, and whether the method and status tell the same story about the operation.

### Make paths guessable, short, and still unambiguous

Consumers can predict operations more easily when an API follows consistent conventions: resource names communicate concepts, collections and elements follow a recognizable pattern, parent-child relationships appear only when they matter to the use case, and HTTP methods keep the semantics explained in the earlier sections. Once a reader understands `/accounts/{accountId}/transactions`, they have a basis for predicting how to list transactions for another account. An action-named path such as `/add-customer` usually forces consumers to learn a separate rule instead of applying the collection-and-method convention.

A path should be short without losing information needed to identify the resource. If `transactionId` is unique across the API and consumers can act on a transaction directly, `/transactions/{transactionId}` may be enough; there is no need to repeat `accountId` only because the transaction was created from that account. If the ID is unique only within an account, or the operation truly targets that account’s set of transactions, retaining a relationship such as `/accounts/{accountId}/transactions/{transactionId}` helps identify the correct scope. Shortening is a decision about identity and use case, not a rule to remove every parent segment.

Check two things before settling on a path: can consumers infer how to use it from the conventions they already know, and does the path still identify the right resource in every valid case? A short but ambiguous path increases integration work; a long path with levels that add no useful meaning does too.

## 18. End-of-chapter practice: paths, inputs, statuses, and responses

The chapter’s five final exercises combine the decisions we have learned: which resource is targeted, where inputs belong, which status reports the outcome, and what data the response returns. The answers below were cross-checked against the book’s solutions appendix, PDF pp.526–527. They are reasoned solutions, not the only URLs that can work for every domain.

### Library API: distinguish identifiers from filters

| Need | Representation | Reason |
| --- | --- | --- |
| Read review 678 for book 12345 | <code>GET /books/12345/reviews/678</code> | Review 678 is a specific resource, so its identifier belongs in the path; <code>?reviewId=678</code> is less clear. |
| List borrower 7890’s books | <code>GET /borrowers/7890/books</code> | The path shows the borrower → books relationship. |
| Find available books written in English | <code>GET /books?available=true&amp;language=en</code> | Availability and language filter the collection, so they are query modifiers. |
| Read book 12345 | <code>GET /books/12345</code> | The collection is <code>/books</code>; add an identifier for one element. |
| Find science-fiction authors | <code>GET /authors?genre=science-fiction</code> | Genre filters the search; it does not identify the resource. Add filters such as language if consumers need them. |

A collection can be named <code>/books</code> or <code>/book</code> if the contract is consistent; singular versus plural does not determine whether an API is REST.

### Ticket-booking API: put each input in the right role

| Operation | Method and target | Input location |
| --- | --- | --- |
| Search events | <code>GET /events</code> | Event type and date range in the query. |
| Book a ticket | <code>POST /bookings</code> | Event reference, seat count, and attendee information in the body that creates the booking. |
| Modify a booking | <code>PUT</code> or <code>PATCH /bookings/{bookingId}</code> | Booking identifier in the path; new seat count and changed information in the body. Choose PUT/PATCH according to whether the client sends the full representation or a patch. |
| Cancel a booking | <code>DELETE /bookings/{bookingId}</code> | Booking identifier in the path. This is the exercise’s recipe; if cancellation needs a history or separate processing, model it as a capability/resource. |
| Fetch a user’s bookings | <code>GET /users/{userId}/bookings</code> | User identifier in the path; event type and date range in the query. If the target is the bookings collection and user is only a filter, <code>GET /bookings?userId=...</code> can also make sense. |

### Restaurant reservations: correct a status to match the outcome

| Situation | Suitable status | Reason |
| --- | --- | --- |
| Search for a table but none matches | <code>200 OK</code> with an empty list | The search succeeded; no matching element does not mean the collection resource is missing. |
| Create a reservation successfully | <code>201 Created</code>, or <code>202 Accepted</code> if processing is pending | Use 201 when the resource has been created; 202 only says the request was accepted and is incomplete. |
| Update a reservation with a nonexistent identifier | <code>404 Not Found</code> | The target has no representation; <code>500</code> is for an unexpected provider failure. |
| Cancel a reservation successfully | <code>204 No Content</code> with no data; <code>200 OK</code> with a body; <code>202 Accepted</code> if pending | Choose according to completion and the response output. |
| Submit an impossible date or negative party size | <code>400 Bad Request</code> for this chapter’s recipe | <code>455</code> is currently unassigned in the IANA HTTP Status Code Registry. RFC 9110 allows status-code extensions, but a client that does not recognize this code treats it as <code>400</code>. Use a registered code that fits unless the API has a clear reason to manage a private extension. |

### Create a subscription: identify the new resource

If <code>POST /subscriptions</code> creates a subscription immediately and returns its data, use <code>201 Created</code> with a <code>Location</code> header pointing to the new resource. <code>200 OK</code> does not clearly say that a resource was created. If the server has only accepted work for later processing, consider <code>202 Accepted</code> instead of claiming that a subscription already exists.

### Translate text: choose a resource, action, or result

For source text, a source language, and a target language, the book recommends turning the verb “translate” into the business concept **Translation** and using <code>POST /translations</code>. The request body carries the inputs; the response carries the translation result or resource information defined by the contract. An action resource such as <code>POST /translate</code> can also work. A result-focused path such as <code>/translated-texts</code> can feel awkward because it centers a technical output instead of the translation capability. The status depends on whether the API creates a Translation resource or only processes a synchronous request; the path name does not decide it.

When working through these exercises, explain why an identifier belongs in a path while a filter belongs in a query, why an empty search can still be successful, and which response needs <code>Location</code>. Those reasons matter more than memorizing a sample URL.

## 19. Consistency lets consumers use many operations as one API

An API usually contains many operations of the same kind. If each endpoint uses a different status, body shape, and error rule for the same outcome, consumers need custom branches and cannot predict what will happen. Standardize behavior that has the same meaning, and document the differences required by distinct resources or use cases.

| Outcome | A predictable contract |
| --- | --- |
| Create a new resource | Return `201 Created`; the `Location` header identifies the new resource. The body can contain a representation ready for the consumer’s next step. |
| Search and find no matches | Return `200 OK` with an empty collection and suitable metadata. The collection exists; it simply has no matching members. |
| Succeed without a representation to return | Use `204 No Content` when the operation succeeds without a representation to return; if the client needs a result, return a structured representation. |
| The directly targeted resource does not exist | Return `404 Not Found` for a target such as `GET /accounts/{id}` when that account is absent. This differs from an empty search collection. |

Apply a consistent input policy across operations: malformed JSON is usually a request error; valid JSON that violates documented content or business rules may use `422 Unprocessable Content`; a conflict with current state may need `409 Conflict`. Choose a status that matches the situation; operations with the same outcome should follow the same convention. Likewise, use the same Problem Details shape for errors so clients can process `type`, an error code, a field location, and recovery guidance in one way.

Compare both similar operations and steps in one workflow. A `POST` that creates a resource should tell the client where it is; a collection `GET` should use the same filter and pagination semantics; an update should state whether its body is a complete representation or a patch. Make the boundary between an action with side effects and a property update clear so consumers can understand each operation’s purpose and outcome. Good consistency reduces the number of special rules consumers must remember while preserving business purpose.


## 20. Range retrieves part of a representation; it does not define an upload protocol

Large files expose costs that small JSON responses often hide. If the connection drops after a client receives 10 MB of an 80 MB file, restarting from zero retransmits bytes the client already has. With `GET`, a client can request a byte range:

```http
GET /files/statements-2024.zip HTTP/1.1
Range: bytes=0-1048575
If-Range: "statement-v7"
```

If the `If-Range` validator still matches, the server can return `206 Partial Content` with the selected bytes and `Content-Range: bytes 0-1048575/83886080`. The client knows where this segment belongs in the 83,886,080-byte representation. If the validator changed, the server returns the full representation rather than letting the client combine an old segment with a new one. If the requested range cannot be satisfied, the server can return `416 Range Not Satisfiable`; `Content-Range: bytes */83886080` reports the current complete length. A server can also ignore Range and send the full representation with `200 OK`, so clients must handle both outcomes.

An important boundary is that RFC 9110 defines `Range` for `GET`. It is not a resumable-upload standard. The book illustrates `Content-Range` on a `POST`, followed by the remaining part in a `PUT`; that is a protocol defined by that particular API. RFC 9110 §14.5 describes partial `PUT` at some servers, with inconsistent support based on a private agreement between client and server; if unsupported, it could be interpreted as replacing the entire resource. Do not assume that every server agrees on offsets, total length, upload IDs, checksums, retries, or duplicate-part handling. A resumable-upload contract must define those rules or use a selected storage service protocol.

### Delegate file transfer with a `303` redirect

If a gateway must read an entire response before forwarding it, streaming a large PDF through that gateway can consume memory and increase latency. One option is for the API to return `303 See Other` with a `Location` pointing to a download URL issued by storage. The client follows the redirect and retrieves the representation from storage; the API still controls whether to issue the redirect but does not forward the bytes. A `303` sends the client to another URI to retrieve a representation with `GET`; it does not mean the API returned the file in the original response.

Treat a signed URL in `Location` as a bearer credential: anyone who has it can attempt to use it within its scope and lifetime. Keep it out of public telemetry and logs, do not treat it as a permanent link, and do not assume that a redirect secures the file by itself. Expiry, scope, downloader identity, cache policy, and revocation depend on the storage system and API contract. An AWS S3 presigned URL can be used multiple times until it expires; a “one use only” requirement needs another mechanism.

### Check your reasoning: the client has an old prefix

A client has the first 4 MB of a file and ETag `"v7"`. It requests the remaining bytes with `If-Range: "v7"`. If the server now holds ETag `"v8"`, should the client append the new response to its old prefix?

**Answer.** No. When the validator does not match, the server returns the full new representation rather than a partial response; the client must replace the old data. Combining the `v7` prefix with the `v8` suffix would create a file that never existed. Only a `206` response with its `Content-Range` and confirmed validator lets the client place bytes into the correct position.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.4.2 and 14.5.1, physical PDF pp.381–383, Figure 14.5. Checked against [RFC 9110 §§14.2, 14.4–14.5, 15.3.7, 15.4.4, and 15.5.17](https://www.rfc-editor.org/rfc/rfc9110.html).
**Go backend connection:** This note defines what the client sends and what outcome the API can report. To follow an operation into a Go backend, continue with [Go use cases, transactions, and repositories](/en/notes/go/service-usecases-transactions-and-repositories/), which traces how business rules, repositories, and a local database transaction fit together. The examples differ; what carries over is the boundary between the public contract and the invariant the service must preserve.



**Sources:** *Designing Web APIs*, Chapter 2, PDF pages 23–40 and Chapter 5, pages 83–86 (Tables 5-4 and 5-5); *The Design of Web APIs, Second Edition*, Chapter 3, PDF pages 87–106, the Chapter 3 exercise solutions in the appendix on PDF pages 525–526, and Chapter 4, PDF pages 107–136, plus the Chapter 4 exercise solutions in the appendix on PDF pages 526–527 (cross-checked without additional page credit); Appendix 18 solutions to Exercises 6.4–6.5, physical PDF p531, on response content type/status, request bodies, and <code>Location</code> (audited in R0531); Chapter 9, §§9.4.1 and 9.5.1, PDF pp.249 and 252, for input placement and created-resource responses; §§9.9–9.10.2, PDF pp.265–268, for data granularity, operation purpose, and consistent behavior. Method, status, header, and representation semantics were checked against [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), including sections 8.3, 9.1–9.3, 10.2.2, 12, and 15; <code>PATCH</code> semantics were checked against [RFC 5789](https://www.rfc-editor.org/rfc/rfc5789.html). The [IANA HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes) is the current registry of registered status codes; the [IANA HTTP Method Registry](https://www.iana.org/assignments/http-methods) lists registered methods and their standardized safe/idempotent properties. The [IANA HTTP Field Name Registry](https://www.iana.org/assignments/http-fields) records field names, registration status, and defining specifications. The RFCs are normative sources; the books provide the API-analysis method and design examples. Webhook delivery, GraphQL, and detailed schema rules are reserved for specialist notes.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.539 (printed p.501), Exercise 9.3: rescheduling may deserve a distinct operation when it has its own business meaning; an ordinary state edit can still fit `PATCH`.

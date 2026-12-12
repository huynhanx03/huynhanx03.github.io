---
title: "API Pagination: Filtering, Sorting, and Limits"
category: "Go"
tags: ["golang", "api-design", "pagination", "http", "database"]
description: "Design collection APIs with stable ordering, clear filters, offset or cursor pagination, and limits that reflect query cost."
updated: 2026-11-27
translationKey: "go/api-pagination-filtering-sorting-and-limits"
---

An administration page needs to show the newest orders first. Today there may be tens of thousands of orders; a few months from now there may be millions. Returning the entire dataset in one response makes it large and slow. Returning an arbitrary first ten rows leaves the caller unable to control the result, and a later request may return different rows.

A collection API must answer four questions together: what the caller may filter by, how results are ordered, where the caller can continue, and how much resource a query may consume. Pagination is only one part of that contract.

If you need to review where query parameters belong in HTTP, read [HTTP operations and representations](../api-http-operations-and-representations/). This article reuses the resource and data-type modeling from [API data models and schemas](../api-data-models-json-and-schemas/); parameter errors are covered in [API error design](../api-errors-and-problem-details/).

## 1. A list is not the entire dataset

Suppose a store has 300,000 orders. A screen needs only the 25 newest orders for one customer that are being shipped. The useful answer is not “here is the entire orders table.” It is “here is a well-defined slice of the orders that match these conditions.”

~~~http
GET /orders?customer_id=c-42&status=shipping&sort=-created_at&page_size=25
~~~

The server first applies the caller’s access scope, selects matching orders, sorts them according to a published rule, and only then takes a page. The order of these steps matters. If the server takes 25 rows and filters afterward, valid orders farther down may be omitted. If it sorts only a small arbitrary page, “newest orders” means newest among those arbitrary rows.

Query parameters form a small language that the API promises to support. They are not a place to send raw SQL or let clients control how the database executes a query.

## 2. Define the collection contract before writing a handler

A clear collection contract should answer:

- Which resource is being listed, and what is the caller’s scope?
- Which filters are supported, what does each one mean, and do filters combine with AND or OR?
- What is the default order, and which sort choices are available?
- How does pagination work, and what are the default and maximum page sizes?
- How does a client know that another page exists, and what does the metadata mean?
- What bounds apply to query complexity and execution time?

These are the promises clients depend on. PostgreSQL might use a B-tree today, and the service might move to a different database or add a search index tomorrow. The contract “filter by status and show the newest orders first” should remain useful if the user’s need has not changed.

Design pagination into collection endpoints from the start. Adding a page size or token after clients depend on an unpaginated response can change how they read the data and can be a contract change even when the JSON remains valid.

## 3. A filter should answer a user question

A useful filter has a business meaning and applies to data the response represents. status=shipping is easier to understand than an ambiguous condition such as field7=3. created_after also makes clear which field is constrained and by what boundary.

### Links and forms can publish bounded business queries

Recipe 6.1 of the Cookbook gives two ways to ask for overdue invoices: publish separate affordances such as `unpaid30`, `unpaid60`, and `unpaid90`, or publish one `unpaid` affordance that accepts a number of days. The first makes supported choices visible; the second is more flexible but needs defined value ranges, authorization, and cost. If the number of days is required, a change to how the service calculates due periods may force a contract change. Allowing it to be omitted with a default can preserve a simpler input, but the default needs clear meaning and extra provider logic.

Choose according to the product’s actual question: use a link for a common choice, a parameter when the consumer should decide, and do not turn a filter into SQL syntax or an unbounded query engine. The [API data models and JSON Schema note](/en/notes/go/api-data-models-json-and-schemas/) explains why a public query should stay independent of the storage language.

Filters commonly do one of these things:

- Select one value: status=shipping.
- Select a bounded set of values: status=paid&status=shipping, if the API documents repeated parameters and their OR semantics.
- Select a range: created_after=...&created_before=....
- Search text according to a defined rule: q=....

Do not expose every expression the database can run. Each new operator raises questions about data types, nulls, locale, authorization, indexes, cost limits, and compatibility. A filter is worth exposing when clients need it and the server can execute it within an understood budget.

Filter names and semantics must be stable. If created_before includes the exact supplied instant, say that the boundary is less than or equal to it; otherwise it is a strict less-than boundary. For timestamps, define the timezone and format. Ambiguity at a time boundary can make two clients believe they asked for the same set while receiving different rows.

Separate three questions that are often all called “filtering”: **search** selects rows matching a search rule; **sort** determines their order; **field selection** determines which properties each row contains. A field mask such as `fields=id,name,status` can reduce payload size and avoid computing expensive fields the caller will not use, but it makes the representation vary by request. The API should publish allowed fields, the default when none are supplied, how unknown field names are handled, and permission limits; do not turn field selection into an arbitrary query language. The book illustrates these choices with search/timelines, date filters, product ordering, and trimming user objects in social APIs; these product examples are from the book's publication period.

For an account history, filters such as `from`, `to`, `category`, and `amount.gte` are useful only if the response actually represents transaction dates, categories, and amounts. When a resource field changes name, review its filters as part of the same contract change; if an older filter remains, explain which data it now refers to. The filter set should reflect common user questions, not every column currently present in the database.


### A query string does not choose filter semantics for you

Recipe 6.4 opens with a tiny IRQL: each name/value pair uses `=`, while `&` joins conditions with AND. The book chooses to interpret `=` as “contains” rather than exact equality: `?ID=e3` can match both `q1w2e3` and `e3r4t5`; adding `&NAME=Mi` narrows the result to the record named Mick. This is API-defined behavior, not search semantics supplied by URI syntax. Most business filters should start with exact matching; if substring search is needed, publish its rules, limits, and execution cost.

RFC 3986 treats URI components other than scheme and host as case-sensitive unless the scheme says otherwise. An API can still choose case-insensitive value matching, as the book’s example does, but it must document that behavior and apply it consistently. Parse query strings with a URL parser that handles percent-encoding and delimiters; do not concatenate them into a database condition.

### Forms and hypermedia must preserve the meaning of a query

An HTML form using `GET` turns its inputs into name/value pairs in the URL. If the form has `ID=e3`, `NAME=`, and `CITY=Mo`, the request may become `GET /persons?ID=e3&NAME=&CITY=Mo`. An empty field can still be present. The provider must decide whether an empty value means “search for an empty string,” “omit this condition,” or “invalid input”; do not pass it to the search service before knowing how that service treats empty values.

Hypermedia representations can publish the same query too. Collection+JSON represents names and values as query items; HAL can provide a URI template such as `/persons{?ID,NAME,CITY}` for the consumer to fill in. That template names parameters but does not carry the form’s values itself. Whether a query is produced by HTML, JSON, or a link template, it must follow the same contract and URL-encoding rules.

A query parameter name may appear more than once, for example `?city=northville&city=southland`. Repetition alone does not say whether values mean OR, AND, or have some priority; the API must define that. In Go, `url.Values` preserves repeated values, while `Values.Get` returns only the first one—see section 17 on parsing queries so input is not accidentally discarded.

Keep the grammar small when it answers the consumer’s questions. It is possible to invent `LIKE`, `BETWEEN`, or more complex operators, but a URI does not provide a universal query grammar for them. If advanced search is genuinely needed, publish a bounded query language and its execution rules. Do not put raw SQL in `?query=...`: long URLs can be truncated by a browser, proxy, or gateway; reserved characters and percent-encoding can corrupt the syntax; SQL can create a security opening, reveal the storage model, and couple clients to the backend. A query that is valid at the URI layer still needs parsing, authorization, and cost limits at the API layer.

## 4. Combining filters, unusual values, and expensive expressions

If an endpoint accepts multiple filters, both callers and the server need to understand how they combine. A common rule is that differently named filters combine with AND: status must match and the date must fall within the range. Repeated values for one filter may combine with OR, but the contract should say so instead of making the client guess.

~~~http
GET /orders?status=paid&status=shipping&created_after=2026-10-01T00:00:00Z
~~~

This request might mean “orders that are paid or shipping, and were created after this instant.” If the API does not support repeated status values, it should reject them or define another behavior. Silently taking only the first value can make the client believe the wrong query ran.

Keep the set of filters and operators predictable. Allowing arbitrary fields, infinitely nested expressions, unbounded regular expressions, or client-chosen column names turns a business API into a query engine. If advanced search is needed, design it as a distinct capability with a documented syntax, authorization, timeouts, result limits, and error contract.

A `q` parameter can group free-text search or more complex logic, but only if the API defines syntax consumers can learn and the server can bound. If it uses quotation marks, commas, or reserved characters, document how to URL-encode them. Do not let `q` silently become SQL, a column name, or an internal search expression; the provider must parse it into an allowlisted set of operations.

An invalid value is not the same as an empty result. status=shippng may be a misspelled enum value; returning an empty list makes the caller think there are no matching orders. Distinguish input the API cannot understand from valid input that happens to match no data. The API errors article explains how to choose a status and response body.

## 5. Sorting must produce a stable order

ORDER BY created_at DESC may not define a unique order. Two orders can share a timestamp, and the database does not promise an order between them unless the query supplies another criterion. A row can appear on page one in one request and page two in the next even when the business data has not changed.

Create a total order by adding a unique tie-breaker:

~~~sql
ORDER BY created_at DESC, id DESC
~~~

created_at expresses the meaning of “newest order”; id distinguishes orders with the same time. If the API supports sorting by total amount, it still needs a final unique key:

~~~sql
ORDER BY total_amount ASC, id ASC
~~~

Use the same order for the first page, subsequent pages, and cursor boundary. If a column can be null, define whether nulls come first or last, and make the cursor reproduce that rule. Collation and string comparison also affect order; the client and database should not silently use different interpretations.

A useful default sort makes the endpoint readable even when the client sends no sort parameter. Supported sort choices should be documented and bounded, with a defined default when no choice is supplied.

For account history, `createdAt DESC` is often a useful default because the newest transactions appear first. If other sorts are supported, accept only documented fields such as `createdAt` or `amount` and directions such as `asc` or `desc`; always append a unique identifier as the final key so paginated results do not move arbitrarily. There is no need to support every sort combination if consumers do not need them or if they make queries too expensive.

## 6. Filter, sort, then take a page

Collection reads have three logical steps:

1. Narrow the dataset by the caller’s access scope and valid filters.
2. Order the entire matching set by a defined rule.
3. Select a slice of that order.

“The 25 newest shipping orders for customer c-42” means filter by customer and status, sort by created_at DESC, id DESC, and then take 25 rows. The database should receive the intended order and limit so Go does not have to load the entire dataset before doing the work.

Do not make the iteration order of a Go map, the original insertion order, or the order observed in one run part of the contract. A database does not guarantee those orders.

## 7. Offset pagination addresses a position

Offset pagination can request page four by skipping 75 rows and taking 25:

~~~sql
SELECT id, status, created_at
FROM orders
WHERE customer_id = $1
ORDER BY created_at DESC, id DESC
LIMIT 25 OFFSET 75;
~~~

Its benefit is that the rule is easy to understand: a client can jump to an arbitrary page number, and a UI can show “page 4.” It can be a good choice for a small or relatively stable result set, or for a product that truly needs random access to a position.

But an offset describes a position, not a record. OFFSET 75 means “skip 75 rows in the current result.” If that result changes, position 75 may now point to a different row.

## 8. Offset shifts when the dataset changes

Suppose page one returns O-105 and O-104. The client asks for page two with OFFSET 2. Before that request arrives, a new order O-106 is inserted at the start of the list.

The order is now O-106, O-105, O-104, O-103, ... Skipping two rows returns O-104 again. The client sees a duplicate. If a row before the offset is deleted instead, the next page may skip a row the client has never seen.

This is not an arithmetic bug. It is the consequence of addressing a moving set by position. A stable ORDER BY defines an order for each query, but it does not freeze the dataset between HTTP requests.

Deep offsets also cost work. With OFFSET 500000, the database generally still has to find or compute the skipped rows before returning the next slice. A small page size does not make skipping half a million rows cheap.

## 9. Cursor pagination addresses a data boundary

Cursor pagination does not say “skip N rows.” It says “continue after the last row I received.” With the order created_at DESC, id DESC, the cursor must retain both values from the last row because together they identify a position in that order.

If the first page ends at (created_at=10:02, id=O-104), a later PostgreSQL query could be:

~~~sql
SELECT id, status, created_at
FROM orders
WHERE customer_id = $1
  AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT $4;
~~~

This tuple comparison assumes both columns are non-null, both sort in descending order, and their comparison rules match ORDER BY. For mixed ascending and descending columns, nulls, or custom collations, the predicate must match those rules; the less-than operator cannot be copied mechanically.

The cursor must contain all sort keys needed to define the boundary. If it stores only a timestamp and several orders share that timestamp, the next page can skip or repeat the remaining orders depending on its predicate. A unique final key resolves the tie.

## 10. A cursor is not an encoded page number

A cursor token commonly contains a format version, the last sort-key values, an optional expiration time, and a fingerprint of the query scope. Conceptually:

~~~json
{
  "v": 1,
  "after": ["2026-10-17T10:02:00Z", "O-104"],
  "scope": "hash-of-tenant-filter-sort"
}
~~~

The client does not need to understand this structure. Treat the token as opaque: the client sends it back unchanged and does not create or edit its parts. Base64 is encoding, not secret encryption. Avoid putting sensitive data in a token; use a random handle to server-side state or appropriate encryption if confidentiality is required. If a token can be modified, the server needs to verify integrity, for example with an authentication signature.

Bind the cursor to the right query scope. A token created for tenant A, status=shipping, and a time sort must not be reused for tenant B, another filter, or a different order. The token can include a scope fingerprint for the server to compare with the next request. Do not treat a token as proof of authorization: recheck identity, permissions, and tenant scope on every request.

Tokens may also need a size bound, malformed-token behavior, and an expiry if they retain expensive state. Do not expose secrets, personal data, or internal structure just because the client has been told not to inspect a token.

An opaque cursor can represent several identifiers, or one key plus continuation information for a shard the server must read next. The client does not need to know how the token is encoded. Opacity hides details from the contract; it does not encrypt or protect secrets, so keep sensitive information out of the token.

## 11. A cursor does not create a snapshot

A cursor defines where to continue in an order. It does not promise that every page sees the same version of the data. These are different properties.

If a new order is created after page one:

- A new row **before** the cursor boundary will usually not appear in the ongoing traversal.
- A new row **after** the boundary may appear on a later page even though it did not exist when page one was read.

If an order already read changes its sort key, it can move from before the cursor to after it or the other way around. The client may encounter it again or miss it. If an order is deleted before its turn, it will no longer appear. The token cannot correct these changes because it is not a data snapshot.

To make every page represent one snapshot, the system needs a separate mechanism: keep a database snapshot, use a snapshot/version that can be reopened, or materialize the result list. Each option has costs and limits. For example, PostgreSQL Repeatable Read keeps the same snapshot across statements within **one transaction**; it does not turn multiple HTTP requests into the same transaction automatically. Keeping a transaction open while someone browses pages occupies a connection, and old row versions that transaction can still see may have to wait longer before VACUUM can reclaim them. Other databases have different mechanisms and costs. Do not promise snapshot semantics unless the architecture actually provides them.

The product question is therefore: does the user need to “continue browsing the current set approximately,” or “read exactly the set as of time T”? Choosing a cursor does not answer that question.

## 12. Page size is part of the contract

Define a default page size so clients do not have to choose one on every request, and a maximum to bound response size. For example, the default might be 25 and the maximum 100. The right values depend on record size, latency, database behavior, and the interface; do not copy these numbers as universal constants.

In §13.6.1, the book considers a maximum of 10 items too small for the use case, raises the maximum to 100, sets the default to 10, and allows a minimum of 1 so a client can request only the newest transaction. This is how the author adjusts one contract, not a recommendation that every API use 10/100/1. A larger page can reduce calls but increases payload size, client memory, serialization time, and server work; use workload measurements to choose the balance.

Specify boundary behavior: if omitted, use the default; if zero, reject it or use the default; reject negative values; and either reject or clamp values above the maximum. Whichever behavior the API chooses, it should be consistent and document the effective result. Google AIP-158 is one particular pagination convention with defaults, a maximum, and a next token; it is not an HTTP rule every API must copy exactly.

If a response may contain fewer rows than requested before reaching the end, the next token is the reliable signal to continue. Do not require clients to infer “no more data” just because one page is shorter than the previous page.

### Exercise: bound the timeline page size and describe how to continue

A `GET /threads` contract has `q`, `next`, and `limit`, but sets `limit=10000` by default and allows up to `1000000`, then describes the response only as “Found threads.” Such a large default and maximum can turn one timeline read into a huge response with costly queries, memory use, and serialization. A maximum is useful only when based on a real budget; there is no universally correct number for every system.

Choose finite defaults and maximums from the size of a thread, acceptable latency, query cost, and the screen’s needs. The response contract should also say where items appear and how a client continues, for example an object with `items` and `next`. If `next` is a cursor, treat it as an opaque token: it should preserve the `q` filter and stable order, must not be editable in a way that bypasses access scope, and requires authorization checks on the next request. A cursor continues from a data boundary; it does not create a snapshot by itself.

This is a proposed contract repair based on the exercise. The shown specification does not define the response shape, exact `next` semantics, or a snapshot-consistency requirement; the API must decide and document those points in OpenAPI.

## 13. Page size is not the whole query budget

A cap of 100 returned rows only bounds response length. It does not guarantee a cheap query. A filter without a useful index may scan millions of rows before finding 100 matches; a complex regular expression may consume CPU; an exact count may process more data than the page itself.

A budget should consider at least:

- The maximum number of response records and the size of their fields.
- Supported filters/sorts and whether the database can execute them efficiently.
- Query time, timeouts, connection limits, and shared load.
- Request volume, under API rate-limiting policies.

Collection-size limits and rate limits are separate controls. A request can be within its rate allowance and still be expensive; a cheap request can still be called too frequently. Measure before optimizing, set sensible time and result bounds, and inspect query plans on data close to the expected scale.

### A result ceiling does not create pagination

An API may need to ensure that one call never returns too many rows, even when the client omits a limit or requests an excessive value. Set a finite default, publish a maximum, and cap client input at that maximum. The effective value must reach the backend query; do not rely on clients to limit themselves.

This is a per-operation result ceiling, while page size is the number of items in each step of a pagination contract. If a request asks for 500 and the server allows at most 100, the API can apply `limit=100`; if consumers need to continue, the response also needs a continuation mechanism such as a cursor or `next` link. Returning only the first 100 rows does not tell a client where to find the next 100.

The Cookbook calls the two approaches `DirectLimit` and `TruncatedLimit`. With `DirectLimit`, the API puts the limit in the query sent to the engine, such as SQL `LIMIT`, OData `$top`/maximum page size, GraphQL `first`, or Solr `rows`. Their names and semantics depend on the backend; these are examples from the book, not one syntax shared by every API. With `TruncatedLimit`, the service fetches the collection and cuts it at the API boundary when the backend has no limit feature. This only reduces the outbound payload: the backend may already have read, computed, transferred, and held the entire result in memory. When the goal is to protect the database or a dependency, apply the bound at a layer that can prevent the expensive work.

The response should say which policy was applied and whether results were truncated. For example, `limit.applied: 100` and `truncated: true` help a consumer distinguish a complete result that happens to contain 100 rows from one capped at 100. If a total is returned, say whether it is exact or estimated; knowing that more results exist does not mean the API provides a way to fetch the next page. The Cookbook illustrates `Q-Status`, `Q-Returned`, and `Q-Count` metadata; those `Q-*` names are examples from the book, not standard HTTP headers or conventions. Public metadata should describe the API contract without exposing internal query names or engine details.

### One slow screen can be a chain of small requests

Figure 13.3 in *The Design of Web APIs* traces a banking app’s home screen. The API lists owners, reads each owner and account, then fetches transaction pages and reads individual transactions. The early rows are relatively small; reading 100 transactions individually is the heaviest stage in the book’s example, at 400–11,400 ms and about 630 KB for that group of reads alone. Because later steps depend on earlier ones, network wait also accumulates across the flow. Treat these values as an illustrative trace from the book, not as a benchmark for another system.

Figure 13.4 changes the operation shapes: owner and account lists carry the summaries the screen needs, and transactions are fetched in a larger page instead of one detail request per record. In the trace, the lists return about 20 KB of owner data, 55 KB of account data, and 560 KB of transactions. Round trips fall sharply, but the payload is still about 0.6 MB; replacing many calls with one large response does not make the data free.

The page size of 100 and the book’s average of 33 transactions per month belong to this workload; neither is a default to copy. Choose limits from the screen’s needs, data distribution, response size, and the client’s ability to process the result.

### Choose the representation before only increasing page size

Chapter 13 continues reducing response volume by choosing a summary or complete model, returning only fields the client is allowed to need, omitting a create/update body when the consumer will not use it, or moving repeated labels into a cacheable lookup operation. The book uses transaction code <code>123</code> and the label “Restaurant” as an example: a generic endpoint such as <code>GET /codes/transaction-category/values</code> can return labels by code, while a specific <code>GET /transaction-categories</code> endpoint can also return icons and short or long labels for different UI spaces. Separating the lookup avoids repeating the same label in every transaction response and lets clients reuse or cache it. The trade-off is that one transaction is less ready to display on its own: the client makes another call and joins the code to its label. Consider this when many responses repeat the data and the saved payload/work outweighs the extra round trip. Each choice changes part of the contract: another representation, query parameter, or call. Start with the data the screen actually uses; if the client must fetch every item separately just to build a list, a summary model in the list can reduce both network round trips and data. The [API data-model and schema note](/en/notes/go/api-data-models-json-and-schemas/) covers models, field allowlists, and response selection in more detail.

Choose page size from user needs and the actual size of each item. The book uses an average of 33 monthly transactions to explain its example maximum of 100; that is not a universal default. If the user needs fewer, allow a smaller page. For a longer list, keep bounds and measure elapsed time, bytes, database work, and concurrency together. This note’s query limits address those costs; [designing an API around a use case](/en/notes/go/api-capabilities-use-cases-and-resources/) explains why a list response should carry only the data the interface needs.

## 14. Do not treat a total count as free metadata

Many screens want to show “1–25 of 83,412 orders.” Returning total_count often makes the database count every row matching the filter even though the response needs only 25. With a selective indexed filter, that count might be cheap; with a large or distributed query, it can approach another full query.

If the user only needs a “Load more” button, an exact total is unnecessary. Fetch page_size + 1 rows: return at most page_size, retain one extra row to determine whether there is another page, and create the cursor from the last row **actually returned**. For a request of 25, fetch 26; if the extra row exists, another page is available. Do not use row 26 as the cursor or the next request will skip it.

If the product requires a total, document whether it is exact or estimated, when it was measured, and whether it can be slow or omitted in some modes. Useful metadata need not be exact to the last row if the contract says what precision it has.

## 15. Metadata should help the client continue, not expose internals

A response can keep data and page controls separate:

~~~json
{
  "data": [
    { "id": "O-105", "status": "shipping" },
    { "id": "O-104", "status": "paid" }
  ],
  "page": {
    "size": 2,
    "has_more": true,
    "next_cursor": "eyJ2IjoxLC..."
  },
  "sort": ["created_at:desc", "id:desc"],
  "filters": {
    "customer_id": "c-42",
    "status": "shipping"
  }
}
~~~

These fields are conventions for this API. One option is to use next_cursor as the only signal: no token means there is no next page. If the response includes both has_more and a token, they must agree. Reporting the effective page size and default sort helps callers understand what the server applied.

### Query metadata can answer different questions

Recipe 6.5 distinguishes metadata about a query run from the records it returns. The `q-*` fields below are the author’s examples, not required HTTP headers or a standard metadata vocabulary:

| Example field | What it tells the consumer | Limit to keep clear |
| --- | --- | --- |
| `q-status` | Whether the query completed, stopped, timed out, or needs its conditions changed. | This is not an HTTP error status. An HTTP error response still has its own status code and error body. |
| `q-sent` | The query the client submitted, so a person can inspect it and the service can confirm it parsed the intended input. | It may contain sensitive data; do not echo or store it verbatim without a reason and a protection policy. |
| `q-executed` | The query the service actually sent to storage after translation. | SQL, table names, and internal expressions can create security risks and couple consumers to backend technology. |
| `q-returned` | The number of records in the current response. | This may be one page, not the total number of rows matching the query. |
| `q-count` | An estimate of the number of records matching the full result set. | State whether it is estimated or exact and its scope; an exact count may cost almost as much as a separate query. |
| `q-seconds` | How long the service spent executing the query, which can help with diagnostics. | Do not treat it as a latency guarantee; publish it only if the consumer can use it. |
| `q-datetime` | When the query ran, which is useful when results are cached or reviewed later. | Distinguish execution time from cache creation and response time if they differ. |
| `q-score` | Search-engine relevance for returned results. | Include it only when it matters to the consumer; explain its scope or how to interpret it. |
| `q-source` | The data sources that contributed to the result. | It can reveal internal systems or couple clients to topology; expose it only when the source is deliberately part of the contract. |
| `q-suggest` | Suggestions to add/remove fields or narrow a range when a query returns too many or no records. | Suggestions must respect caller permissions and the query grammar the API supports. |
| `q-location` | A link to a stored query for reviewing results or running the same parameters again. | A link is not authorization; define ownership, retention, and whether replay uses new data or the old result. |

Not every response needs every field. Choose metadata according to the consumer’s next decision: continue a page, adjust a filter, assess result quality, or reopen a stored query. A response can put a few small values in headers or its body, while larger metadata can live in a separate resource linked from the response. These approaches can be combined. If a consumer needs to store or replay a query, design a query resource with a clear identity, permission model, and lifecycle as described in section 20.

The `q-*` names are application conventions; the Cookbook notes they are not widely registered header or link-relation names. Define them in the API documentation and expose only what consumers need. The service must still bound record count, execution time, and cost even when its response explains the query. Do not turn metadata into a channel for executed SQL, internal debug statistics, hostnames, or shard addresses.

An HTTP alternative is to send the next-page link in a Link header with relation rel="next". Whether the API uses body metadata or a link header, the link or token must preserve the required filters, sort, and scope. Do not return actual_query_executed, table names, database hosts, shard addresses, or internal expressions just to make metadata look “complete.” Such details may reveal implementation and couple clients to the backend.

A next-page URL lets the server change its pagination strategy underneath without asking clients to calculate a `page`, `offset`, or cursor. Clients simply follow the link as part of the contract. An empty or absent link can signal the end of the list. If an API returns a whole collection today but needs pagination later, add continuation compatibly; do not silently truncate a response and leave existing clients to mistake it for complete data.

### Metadata records the list policy that was applied

Suppose the default transaction list has 40 items per page and sorts dates in descending order. A caller adds `amount >= 100`, `amount < 400`, the date `2024-03-06`, and the `restaurant` category. The response can describe both the data and the conditions actually applied:

~~~json
{
  "data": [{ "id": "T-817", "amount": 145, "currency": "EUR" }],
  "metadata": {
    "pagination": { "page": 1, "size": 40, "last": 10, "elements": 398 },
    "sort": [{ "name": "date", "direction": "desc" }],
    "filters": [
      { "name": "amount", "range": { "min": 100, "exclusiveMax": 400 } },
      { "name": "date", "value": "2024-03-06" },
      { "name": "category", "enum": ["restaurant"] }
    ]
  }
}
~~~

`data`, `metadata`, `last`, and `elements` are names in this example contract; HTTP does not require this JSON structure. If `page` starts at 1, `last: 10` means page 10 is the last page; `elements: 398` means the active filters currently match 398 transactions. If the caller omits `page` or `sort`, metadata can still report the defaults that were applied. The client knows it is seeing the first 40 transactions, newest date first, instead of having to guess.

A total count can require an expensive query. Return `elements` only when the product needs that number and the backend can provide it with defined accuracy, timing, and cost. Otherwise, omit the total or label it as an estimate; do not report `last` if it depends on a total the API does not calculate. Metadata records filters and sort but does not freeze the dataset into a snapshot: new transactions can still change a later page.

### Similar collection operations should share a query grammar

When several operations return collections used in similar ways, give consumers the same rules: a filter name has the same meaning, sort syntax is interpreted consistently, page size uses the same unit and limit, and metadata identifies the values that were applied. An exercise search might accept `exerciseType`, `fromDate`, `toDate`, `page`, and `pageSize`. If exercises, transactions, and orders all support pagination, do not make clients learn `pageSize`, `limit`, and `count` as three concepts when they perform the same job.

Each collection only needs filters that make sense for that resource. A filter is useful only when it answers a valid question about that resource; report an unsupported filter instead of silently ignoring it. Keep ordering stable with a unique tie-breaker, cap page size, and return `200` with an empty collection when there are no matches. Metadata should record the effective sort, filters, and page size so consumers know which policy produced the response.

The Chapter 9 exercise shows a search for exercises using `POST /fitness/tracking/summary/exercises?user=5678`, a date range, and an optional exercise type. If this is a read-only operation with compact filters, consider a collection `GET`, with the user scope in the path and search criteria in the query, such as `GET /users/5678/exercises?type=walking&fromDate=2024-12-20&toDate=2024-12-23`. When criteria are large, must be stored for replay, or exceed ordinary query limits, use a query resource or another documented query mechanism; choose the method to reflect how consumers use the operation. Whichever form you choose, keep pagination semantics consistent across similar collections and define the timezone and date boundaries for date-only values.

The Appendix 18 answer asks us to compare the request with its response, but the source contradicts itself. Listing A.18 on p.538 puts `userId` in the path `/users/5678/exercises`; the p.539 explanation calls `userId` a required query parameter and suggests moving it to the path if an SME confirms that it defines the resource scope. The listing sends `fromStartTime` and `toEndTime` with date-only values, while the explanation names `fromStartDate` and `endDate`, proposes `fromStartDate`/`toEndDate`, and then describes a request using a `Date` suffix and UNIX timestamps while the response uses `startTime`/`endTime` in ISO 8601. These are not one consistent contract: the field names, location of `userId`, and time representations disagree.

For a real API, first decide whether the filter represents **calendar dates** or **instants**. For calendar dates, names such as `fromDate`/`toDate` need published timezone, inclusive/exclusive boundary, and default rules. For instants, use a matching pair such as `fromTime`/`toTime` and a timezone-aware format consistent with `startTime`/`endTime` in the response. Put `userId` in the path when the operation reads a collection belonging to that user; leave it in the query when it is only a filter on a broader collection. Dates may be required or have a documented default, such as the last ten days or the current week. If the response includes duration and distance, avoid ambiguous strings such as `45 minutes` or `3 kilometers`: use an ISO 8601 duration such as `PT45M` and a value with a unit, such as `{ "value": 3, "unit": "km"}`. The answer also calls for pagination, possibly sorting, and response metadata that describes the choices applied; include only capabilities the product needs.

## 16. An empty collection is different from a missing resource

A valid collection can contain no matching entries:

~~~http
HTTP/1.1 200 OK
Content-Type: application/json
~~~

~~~json
{"data":[],"page":{"size":25,"has_more":false}}
~~~

The endpoint is saying “this collection exists, but no row currently matches the filter.” 404 Not Found is usually more suitable when an individual resource does not exist, such as /orders/O-999. Using 404 for an empty list can make a client misunderstand the scope of the failure.

Malformed parameters or an unsupported filter are request problems, not empty results. A syntax error is commonly represented as 400; when syntax is valid but the query content cannot be processed under the contract, an API may choose 422. Return an error under the documented contract and explain which parameter or value to fix without exposing SQL or internal details. Reaching the end of a cursor is not an error either: return the final page with no next cursor.

Recipe 6.6 checks the same boundary with four cases. A valid collection query with no matching rows still returns `200 OK` with an empty collection; metadata can report success and a result count of zero. If the URI targets a missing individual resource, such as `/persons/p-42`, `404 Not Found` is appropriate. An invalid filter, such as a property the API does not support, is a client error; the book’s example returns `400`, while an API may choose `422` if its contract distinguishes syntax from semantics. If a valid service request cannot retrieve data because an upstream failed or timed out, that is a server-side failure; `504` is suitable only when the API is acting as a gateway or proxy waiting on an upstream. An error body can use Problem Details and selected diagnostic metadata, but must not reveal topology, SQL, or storage internals. If a backend returns `404` for a collection with no rows, the API adapter should map it back to the public collection contract instead of letting a backend convention change the endpoint’s meaning.

These are examples from one book, not a replacement for the [API errors note](/en/notes/go/api-errors-and-problem-details/). Keep an invalid HTTP request, a valid query with no results, a missing individual resource, and a temporarily unavailable service distinct.

## 17. Parse query parameters deliberately in Go

HTTP query values come from the caller. Before querying the database, the handler should parse syntax, check how many times each parameter appears, parse its type, and validate limits. url.ParseQuery reports malformed query input. Values.Get returns only the first value when a key occurs more than once, so using Get alone can hide ambiguous input.

~~~go
values, err := url.ParseQuery(r.URL.RawQuery)
if err != nil {
    writeBadQuery(w, "The query string is invalid.")
    return
}

sizes := values["page_size"]
if len(sizes) > 1 {
    writeBadQuery(w, "page_size may appear only once.")
    return
}

pageSize := 25 // default documented by the contract
if len(sizes) == 1 {
    n, err := strconv.Atoi(sizes[0])
    if err != nil || n < 1 {
        writeBadQuery(w, "page_size must be a positive integer.")
        return
    }
    if n > 100 {
        n = 100
    }
    pageSize = n // maximum documented by the contract
}
~~~

This illustrates boundary parsing; it is not a complete function for every API. Repeated filters may be valid when the contract defines their meaning. A repeated page_size should usually be rejected because there is no obvious way to choose one. If a query needs sensitive information or a large expression, consider a separate interface instead of adding more content to the URL.

The handler validates request syntax; the service/use case applies business rules and authorization; the repository turns validated filters into safe queries. A response DTO contains data only. Do not put query-building and authorization logic on a model.

## 18. Bind values and allowlist column names

SQL placeholders protect **values** in a filter; they do not substitute for column names or sort keywords. Therefore, never concatenate a request’s sort field directly into SQL:

~~~go
sortColumns := map[string]string{
    "created_at": "o.created_at",
    "total":      "o.total_amount",
}

column, ok := sortColumns[requestedSort]
if !ok {
    return ErrUnsupportedSort
}

direction := "DESC"
if requestedDirection == "asc" {
    direction = "ASC"
} else if requestedDirection != "" && requestedDirection != "desc" {
    return ErrUnsupportedSort
}

// column and direction come only from an allowlist/validated branch.
query := "SELECT o.id, o.created_at, o.total_amount FROM orders o " +
    "WHERE o.tenant_id = $1 ORDER BY " + column + " " + direction + ", o.id DESC LIMIT $2"
rows, err := db.QueryContext(ctx, query, tenantID, pageSize+1)
~~~

For a subsequent cursor page, add a boundary condition to WHERE that matches the same ordering; keep every cursor value as a SQL argument rather than concatenating it into text. Each database driver has its own placeholder syntax, so $1 here is PostgreSQL style, not a universal convention.

QueryContext accepts a context so request deadlines and cancellation can be propagated to the database driver. That helps control work when a client disconnects. It does not replace a statement timeout, connection budget, or an application-specific guarantee about how quickly the query can be cancelled.

## 19. The cursor and index must describe the same order

If an API filters by tenant and status, then sorts by created_at DESC, id DESC, a suitable index may start with commonly filtered columns and continue with the sort columns. The right order depends on selectivity, query shape, database, and data; no single index serves every filter.

For PostgreSQL, an index on (tenant_id, status, created_at DESC, id DESC) might be worth evaluating if the main queries always filter by tenant and status that way. If status is optional, the planner may need another index. Check query plans and workload before adding indexes: every index costs storage and memory and makes inserts, updates, and deletes more expensive.

Cursor pagination can often use an index to continue from the last sort key, especially for deeper pages. That does not guarantee that every cursor query is fast: complex filters, skewed data, joins, collations, or a mismatched index may still make the database process many rows. A deep offset may cost work for skipped rows; keyset avoids counting positions but may not support arbitrary jumps to page 100.

## 20. GET, query bodies, and HTTP QUERY

For a moderate filter, sort, and page request, GET with query parameters is simple: the URL can be bookmarked, shared, and handled by ordinary HTTP caches. But browser, proxy, and server URI limits exist in practice. Sensitive query values may also appear in access logs, browser history, or telemetry. Do not put secrets in a URL.

Do not switch to POST /orders/search and assume intermediaries will understand it as a read-only query that can be retried or cached like GET. In 2026, [RFC 10008 defines the HTTP QUERY method](https://www.rfc-editor.org/rfc/rfc10008.html): it carries a query in the request body and is defined as safe and idempotent; a media type identifies the query format. The RFC also specifies cache behavior and the Accept-Query field. Real support in proxies, gateways, frameworks, and browsers still needs to be checked; a cross-origin browser request requires a CORS preflight because QUERY is not a CORS-safelisted method.

QUERY is a better fit when a query is genuinely large or structured in a way that is awkward to represent in a URI, and the server explicitly publishes the content formats it understands. It is not a reason to expose arbitrary SQL to every client. Apply authorization and syntax and cost limits, keep the API independent of the database, and avoid logging sensitive query bodies. A body is less likely than a URI to be logged, but it is not automatically secret.

### A media type names query syntax; the method keeps its own semantics

`Content-Type` tells the server which format the request body uses; `Accept` tells it which result representation the client wants. They describe different directions. For example, a client can send an SQL query with `Content-Type: application/sql` while asking for JSON results with `Accept: application/json`. The media type helps select a parser and interpret the body; it does not grant permission, limit the query, or make SQL safe.

Recipe 6.7 uses media types to accept existing query languages instead of building a complete query language from scratch. The author illustrates `application/sql` and the strings `application/prs.*+json` for Solr, OData, and GraphQL. Those `prs.*` strings are examples from this edition, not universal standards; when designing a real API, check the registry and client support before choosing a media type. IANA currently lists `application/sql` and points to RFC 6922. That RFC is Informational rather than an Internet Standard, and it warns that SQL content can expose account/database-structure information and can vary across implementations. Do not expose a raw-SQL execution endpoint to untrusted callers just because its body has a `Content-Type`.

The Cookbook illustrates sending a query with `POST` or `PUT` and optionally storing it as a resource; that is an operation/resource design, not HTTP `QUERY`. HTTP `QUERY` above is a separate method for a query body with safe/idempotent semantics. If `PUT` creates a named query resource, define its precondition, owner, permissions, retention, response, and relationship to the result resource. A query resource and a result resource can be distinct resources: one stores the query, and the other returns the produced result or runs it again. Clients should follow the `Location`/link and media type published by the API instead of inferring which backend language will execute.

Whether the provider accepts a standard language or a custom one, it still needs an allowlist of capabilities, tenant/resource authorization, row and time limits, cost checks, and a rule against returning executed queries or storage errors to callers who should not see them. Syntactically valid SQL can still be too expensive or exceed permissions. For common filters, GET with a small set of business query parameters is often easier to understand and better supported by infrastructure.

### A query adapter keeps the contract stable as the backend changes

The same query resource is shown with several syntaxes: Solr selects `id`, `name`, and `city`, then filters on `city:ville`; OData uses `$select` and `$filter`; GraphQL sends a document with a selection set naming the fields to return. These are different representations. The client and server therefore need an explicit agreement on media type, syntax version, schema, error behavior, and the operations a query is allowed to perform. The `application/prs.*` names in this edition are the author’s examples; do not assume they are registered or widely supported.

The Cookbook says that OData “4.1” changed substantially from its 4.0 example. OASIS adds an important nuance: the standard version is called 4.01 and is described as a highly compatible, incremental release; a compliant 4.01 service still supports 4.0 clients. Version 4.01 adds query features and simplified syntax, so clients should still check the capabilities and version the service advertises. As of 2026-11-27, the OASIS page lists OData 4.02 at the Committee Specification 01 stage, published on 2026-10-20; it is not an OASIS Standard. Do not infer from the book that 4.0 and 4.01 are incompatible. The design lesson is to make an adapter aware of the exact syntax the API accepts and the current engine supports.

One useful way to picture the path is: read `Content-Type` → parse the published language/version → validate the schema, permissions, and limits → translate through an adapter → run the query → produce a representation negotiated through `Accept`. GraphQL defines documents, schemas, and selections; OData defines a model and query options; transport, method, permissions, and limits remain part of the service contract. `Content-Type` does not make a query safe by itself.

Separating the query layer from storage lets an API keep its contract when storage changes: for example, a contract that accepts SQL could still be implemented over file-based data if the service has a suitable adapter. Conversely, using a database or engine’s syntax directly can be reasonable when that dependency is intentionally public and clients accept its upgrade constraints. An adapter has real costs: media types, an endpoint, parsers, translation, compatibility tests, and support for multiple versions. Weigh those costs against keeping the contract stable or supporting several languages over one data source. The book uses SPARQL as an example of a language designed for HTTP. Avoid inventing another query language unless the product has a clear reason and the team can maintain it. Whichever syntax you choose, still allowlist capabilities, bound time/results, and authorize access; a typed syntax does not make a query safe by itself.

### A query resource fits when a query must be stored and replayed

Another option is to store a query as a resource with a stable identity: the client creates or updates `/queries/{id}` with the query, then sends `GET` to that URI to run the query again and receive its results. The API may use different URIs to manage the resource (read, edit, delete, or share it) and execute it; the client should follow the links and permissions the server publishes. This is a resource-and-GET pattern, not a feature HTTP automatically provides for every query body.

The pattern fits long queries, complex structured queries, or queries that need to be reused later. Unlike HTTP `QUERY`, a query resource has a lifecycle, owner, retention, and management actions. Treat the query as untrusted input: validate its syntax, limit its cost, check permissions on every execution, and do not treat a hard-to-guess ID as authorization. If the result varies by user or source data, the cache policy must account for identity, data state, and freshness; see [the note on caching and conditional requests](/en/notes/go/api-caching-conditional-requests-and-negotiation/).

A resource can record its identifier/URL, original query, description, tags, owner, creation/update/last-run times, and result-cache policy. The query collection also needs actions to list, filter, update, remove, and optionally share queries; publish both execution and management URIs if they differ. An expired or deleted temporary query can no longer be executed. Define its expiry response, retention period, and owner permissions instead of exposing it or keeping it forever.

Recipe 7.14 shows why the two steps are separate. The client sends a long query in the body of a request that creates or updates the resource; in the example, `PUT` stores the query and the service both stores and runs it, then returns results with metadata such as the received query, timestamp, status, execution time, and row count. Later, `GET` to the execution URI reruns the stored configuration and returns current results. Since source data can change, this need not be the same snapshot as the first run; the contract should say whether “replay” means rerun the query or reread stored results.

The Cookbook’s metadata includes an `identifier`, URI, `resourceQuery`, `cacheTTL`, `cachingDirectives`, description, owner, tags, creation/update times, and last-run time. These are pattern properties, not required HTTP fields. `cacheTTL` expresses an intent for client-side result retention; the actual response still needs valid cache headers. The [caching and conditional requests note](/en/notes/go/api-caching-conditional-requests-and-negotiation/) covers that distinction.

### Manage the query collection and authorize each action

The rest of Recipe 7.14 gives the collection `list`, `filter`, `update`, and `remove` actions, with optional `share`. Links can appear in the representation or in HTTP `Link` headers. The example response exposes only `share` to a caller allowed to share a query but not to list, edit, or remove queries. This is permission-aware affordance discovery, not a replacement for authorization on every request. The server still checks read/run/edit/remove/share rights for each resource; knowing a URI or receiving a link grants no access by itself.

The URI that executes a query can differ from the URI that manages it. The Cookbook illustrates either attaching actions to the query resource URI or splitting them—for example, a `/queries/list` collection and a `/queries/{id}` execution URI. This is an application-contract choice; clients should follow returned links instead of constructing action URLs. If a service does not need to retain, list, edit, or share a query, it can create a temporary execution URI and delete it soon after use; the book’s example returns `410 Gone` when that temporary URI is no longer available. Use 410 when the service knows the resource is permanently gone; if it cannot determine that, HTTP uses 404.

Sharing makes a query reusable, but it does not mean recipients may edit the source query. When they need to customize it, a copy action can create an independent resource without changing the query other users rely on. Define read, run, edit, remove, share, and copy rights separately. Exposing a `share` link does not make the query or its results public or safe for shared caching; response caching must still account for the data and caller, as discussed in the caching note.

## 21. Trace one traversal of the order list

Suppose orders use created_at DESC, id DESC, with a page size of two. Several orders share a timestamp:

| Order | created_at | id |
| --- | --- | --- |
| O-105 | 10:02 | O-105 |
| O-104 | 10:02 | O-104 |
| O-103 | 10:02 | O-103 |
| O-102 | 10:01 | O-102 |
| O-101 | 10:00 | O-101 |

The first page returns O-105 and O-104. The token stores (10:02, O-104). Before page two is requested, O-106 is created at 10:03:

| Step | Offset OFFSET 2 | Cursor after (10:02, O-104) |
| --- | --- | --- |
| Before the new order | O-103, O-102 | O-103, O-102 |
| After O-106 enters the front | O-104, O-103 | O-103, O-102 |

Offset repeats O-104 because a new row was inserted before the position it counted. The cursor continues with rows ordered below the last boundary, so it does not repeat that row. O-106 is before the cursor, which means this traversal may not see the new order. That is fine for a UI that is continuing through a list; it is not fine if the business operation requires a precise snapshot.

If id is removed from both the sort and token, the three orders with the same timestamp have no defined order. The server might return O-105 and O-104 first, then a query for timestamps earlier than 10:02 would skip O-103. This is why a cursor needs every sort key and a final key that uniquely identifies each row.

## 22. Choose pagination for the actual need

Choose **offset** when the client needs arbitrary page jumps, the result set is small or stable, and depth is bounded. Accept that the dataset can shift between pages and measure deep offsets.

Choose **cursor/keyset** when users mainly move forward or backward sequentially, the dataset is large, the query has a stable order, and the database can seek from the boundary. Explain that a cursor may not support arbitrary jumps or a snapshot. If the main use case is fetching the newest items, sorting newest first can let a client stop after it has passed the time range it cares about instead of scanning the entire collection. Use that order only when it matches the collection’s meaning.

In a hypermedia interface, a collection can start a traversal and publish `first`, `previous`, `next`, `last`, `select`, `exit`, and `home` links. This is Recipe 7.11’s action set, not a required set of HTTP relation names or endpoint names. The server publishes only the action valid in the current state: the first page has no `previous`, the last has no `next`, and `last` can be omitted when finding it would require scanning a large collection. `select` can choose an item from the list even when that item has no separate read URL. `exit` ends the traversal—possibly confirming that pending selections will be discarded or preserving the selections—while `home` returns to the root resource; they do not mean the same thing.

Let the client follow `next` and `previous` as opaque links instead of constructing `page=2` or guessing a `page1` URI. If the server lets a client request a page size, it still needs a finite default and maximum based on query budget; the Cookbook’s example of 50 is illustrative, not universal. Return enough summary fields to recognize each item plus a link to its details rather than embedding every full resource. Computing only the requested page can avoid building a large result before the client asks to continue.

Do not promise arbitrary jumps to deep pages if the backend must compute or store the whole list just to create that link. A filtered snapshot can keep ordering stable for one traversal, but it costs work and storage to build and retain the result set; a live list can shift between requests. This application-level traversal snapshot is not an HTTP cache. If the product truly needs arbitrary page jumps or a fixed snapshot, include that mechanism’s cost and lifecycle in the contract.

Before deciding, answer:

1. What order is meaningful to the user, and which key makes it unique?
2. Does the filter and cursor share the same query scope, permissions, and tenant?
3. Are the page size and every query operator within budget?
4. Does the client need a next-page signal, an exact total, or a snapshot?
5. What result is acceptable when the data changes between requests?

## 23. Check your model: what does a cursor guarantee?

**It does not guarantee a snapshot.** A cursor carries a continuation boundary within a defined order and query scope. It does not automatically preserve the data version from the previous read. Inserts, deletes, or changes to sort keys between requests can produce results that differ from one fixed snapshot. A snapshot requires an additional mechanism and its associated cost.

At minimum, a trustworthy cursor must be tied to a stable order with a unique tie-breaker and the correct filter/scope; callers must not be able to alter it in a way that leaks data or bypasses permissions; and the server must recheck permissions on the next request. It still does not prove that every page was read from the same state.

## 24. References and scope

- *The Design of Web APIs, Second Edition*, §§9.6.1–9.6.7, PDF pp.254–258: filters, sorting, pagination choices, and metadata that reports active filters, sort, defaults, and page. `elements` and `last` are example fields, not required or free metadata; see the count-cost limit in §14. Chapter 13 §§13.6–13.6.2, PDF pp.357–358: workload-specific page-size examples and the trade-off between page-number/offset and cursor pagination. The 10/100/1 values are decisions in that example, not universal defaults. Rate limits, caching, field selection, and bulk operations are routed to their specialist notes.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.364, and Exercise 13.3, PDF pp.366–367: the summary compares cursor and offset pagination, while the timeline exercise shows an excessive page-size default/maximum and an underdescribed response/continuation contract. The replacement values and response shape in this note are proposals, not numbers specified by the book.
- *Designing Web APIs*, Chapter 6, PDF pp.109–110: search, time-based filters, ordering, and include/exclude field selection as ways to reduce a result set or payload. Twitter, Facebook, Slack, and Amazon are publication-era illustrations; each API must publish its own query semantics.
- *Designing Web APIs*, Chapter 6, physical PDF pp.111–116: offset/cursor trade-offs, Figure 6-7, cursor ID/timestamp/opaque-token choices, default/maximum page size, next-page links, compatibility, newest-first use cases, and the warning not to put sensitive information in a cursor. Product examples are edition-specific.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, §§6.4–6.7, PDF pp.284–303: filters and queries, metadata, empty results, and query media types; §6.12, PDF pp.326–330: response limits and the difference between a query limit and page size. Caching, idempotency, model evolution, remote stores, and proxies are routed to separate notes.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: use links/forms for business queries such as overdue-date ranges, weigh required versus defaulted parameters, and keep the query contract separate from storage/query engines.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 7 §7.11, physical PDF pp.382–386 (R0379): traversal links and first/previous/next/last/select/exit/home actions, opaque links, summary-versus-detail responses, the example default page size, lazy page calculation, and filtered-snapshot costs. Recipe 7.14, pp.399–402 (R0395), covers stored-query creation/replay; pp.403–404 (R0403) add list/filter/update/remove/share, action-level permissions, execution versus management URIs, and temporary query URIs. These recipe actions are not mandatory HTTP semantics.
- [RFC 10008 — The HTTP QUERY Method](https://www.rfc-editor.org/rfc/rfc10008.html), §§1–4: safe/idempotent query bodies, media types, cache keys, Accept-Query, and security considerations.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2, 9.3, and 15: method and response semantics; GET request content has no generally defined semantics.
- IETF, [RFC 3986 — URI Generic Syntax](https://www.rfc-editor.org/rfc/rfc3986.html), §§3.4 and 6.2.2.1: query component syntax and default case-sensitive comparison outside scheme/host normalization.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.4 opening, physical PDF p.284: the example assigns `=` to contains and `&` to AND; these are API-defined rules, not universal URI or database search semantics.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.4 continuation, physical PDF pp.285–288: repeated parameters, HTML GET forms, Collection+JSON and HAL query templates, case handling, and why putting a raw database query in a URL creates length, encoding, security, and coupling problems.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.5, physical PDF pp.288–292: query status, sent/executed query, returned and estimated counts, elapsed time, execution time, relevance, sources, suggestions, replay locations, metadata placement, and the security/coupling cost of exposing service internals. The `q-*` names are the author’s examples, not standardized HTTP metadata.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipes 6.5–6.7, physical PDF pp.293–303: metadata discussion; when an empty collection uses 200 versus a missing single resource uses 404, with 4xx/5xx for query/service failures; and media types for data-query bodies, including separate query/result resources and Solr, OData, and GraphQL examples of keeping the service interface stable across query engines. The book’s response examples are patterns to evaluate against the API’s own contract.
- [RFC 6922 — The application/sql Media Type](https://www.rfc-editor.org/rfc/rfc6922.html) and the [IANA Media Types registry](https://www.iana.org/assignments/media-types): `application/sql` is registered; RFC 6922 is Informational and documents SQL security and implementation-variation concerns.
- [OData Version 4.01, Part 1: Protocol](https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html) and [What’s New in OData 4.01](https://docs.oasis-open.org/odata/new-in-odata/v4.01/new-in-odata-v4.01.html): version/capability rules and OASIS’s compatibility description.
- [OData Version 4.02, Part 1: Protocol, Committee Specification 01](https://docs.oasis-open.org/odata/odata/v4.02/cs01/part1-protocol/odata-v4.02-cs01-part1-protocol.html): published 2026-10-20 and checked 2026-11-27; the OASIS page identifies it as Committee Specification 01, not an OASIS Standard.
- [GraphQL Specification, September 2026](https://spec.graphql.org/September2026/): query documents, selection sets, and schema validation; the service still defines its HTTP method, media type, and authorization rules.
- [RFC 8288 — Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): link relationships and the Link header; rel="next" is one way to represent a next-page link.
- [PostgreSQL 18: LIMIT and OFFSET](https://www.postgresql.org/docs/18/queries-limit.html): a non-unique order makes a selected subset unstable; OFFSET rows still need to be computed.
- [Google AIP-158 — Pagination](https://google.aip.dev/158): one pagination convention for default/maximum page sizes, opaque page tokens, and the fact that a token is not authorization.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), §13.2.2, and [Routine Vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html), §24.1.2: PostgreSQL-specific examples of Repeatable Read snapshot scope within a transaction and reclaiming old row versions; these claims do not apply identically to every database.
- [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), §4.12: describing HTTP parameter location, type, and meaning in an API contract.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/): missing or incorrect limits can exhaust resources and increase cost.
- [Go package net/url](https://pkg.go.dev/net/url@go1.27.4) and [Go package database/sql](https://pkg.go.dev/database/sql@go1.27.4): ParseQuery, Values, and QueryContext; API references do not replace checking actual driver/database behavior.

- *The Design of Web APIs, Second Edition*, Chapter 9 §9.10.3 and summary, PDF pp.268–270; Exercise 9.1, PDF pp.270–271, and Appendix 18 solution, physical PDF pp.538–539 (audited across R0531 and R0539): keeping filter, sort, pagination, time fields, units, and search-result conventions aligned with the response contract.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.1.3 and 13.3, PDF pp.343–347, Figures 13.3–13.4: reduce sequential calls and return only the data a screen needs; the banking trace shows the trade-off between many individual reads and fewer, larger list responses.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.3.4 and 13.5.1–13.5.4, PDF pp. 348 and 353–355: a user-focused dashboard operation, summary/complete models, optional mutation responses, field selection, and centralized repeated labels. These choices change the API contract and may trade payload for another call.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.545–546, Exercises 13.1 and 13.3: filtering/sorting/pagination for a searchable course collection and why an excessive default/max page size needs a workload-based cap, meaningful continuation, and audience-specific limits.

### Related notes

- [HTTP operations and representations](../api-http-operations-and-representations/)
- [API data models, JSON, and schemas](../api-data-models-json-and-schemas/)
- [API errors and Problem Details](../api-errors-and-problem-details/)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.545–546 (printed pp.507–508), Exercises 13.1 and 13.3: define the fields course search needs and keep default/maximum page sizes within ordinary consumer use and the service resource budget.

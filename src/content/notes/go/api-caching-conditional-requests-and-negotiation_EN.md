---
title: "Caching, Conditional Requests, and Content Negotiation"
category: "Go"
tags: ["golang", "api-design", "http", "caching", "etag", "content-negotiation"]
description: "Understand which response a cache may reuse, who may use it, and when the server must send or validate it again."
updated: 2026-11-27
translationKey: "go/api-caching-conditional-requests-and-negotiation"
---

An API serves a product catalog to millions of requests. Many callers read the same data, yet the server still queries the database, builds JSON, and sends the whole response over the network. A cache can keep one response so a later request can reuse it. That is correct only when the stored response is still fresh and belongs to the request asking for it.

Two questions therefore belong together: which stored response may a cache reuse, and how can the server know it is still valid? The cache key and `Vary` select the right variant. Freshness and validators decide whether it can be used immediately or must be checked with the origin. These ideas work as a system; adding an `ETag` alone does not make caching safe.

## 1. A cache is a copy with a lifetime and a scope

A cache keeps a result so a later read does not have to repeat all the work. The copy can reduce latency, database load, and bytes sent over the network. In exchange, there may be a gap between when the source data changes and when the cache learns about it; during that gap, a reader may see an older version.

So the question is not only “can we cache this?” We need to know who creates the copy, who may use it, which representation it contains, how long it stays fresh, and when it must be checked again. Serving the wrong user’s data is much worse than a cache miss.

## 2. Caches can sit at several layers

A browser can keep a response for the same user’s next visit. A CDN or reverse proxy can serve a public response near the client. An application can keep query results in memory or Redis; a database can also cache its own pages and indexes.

These layers address different costs. An HTTP cache understands URI, method, headers, freshness, and validators. An application cache understands business keys such as `team_id` or `product_id`, while a database cache is tied to how the engine reads data. They are all called caches, but their keys, owners, and invalidation rules differ.

In “Scaling APIs,” *Designing Web APIs* describes how Slack moved from loading a large amount of workspace state at startup to letting clients fetch the parts they needed on demand. That is a change to the access pattern and to application-level caching. The example shows why a CDN or `Cache-Control` cannot solve every performance problem by itself.

## 3. Identify the representation before deciding how to cache it

One resource can be returned as several responses. The same product catalog might be JSON or another media type, in English or Vietnamese, compressed with gzip or uncompressed. A response can also change with the tenant, the caller’s permissions, or the login state.

A cache stores a particular representation, not the abstract idea of “the catalog.” Before choosing a policy, write down which inputs can change the response. If the cache key does not distinguish those variants, it can reuse one variant for a different request.

## 4. The cache key answers “which stored response can this request use?”

An HTTP cache uses the target URI as the primary part of its key, so a query string can produce a different URI. Method semantics matter too. When a response contains `Vary`, the cache also compares the nominated request headers with those from the request that produced the stored response.

We can picture an HTTP response key like this:

~~~text
method + target URI + request headers named by Vary
~~~

This is a mental model for an HTTP cache, not a rule that every application cache should copy. An application cache may need tenant, locale, permission, or data-version fields in its key. The key must reflect every input that changes the value being stored.

## 5. `Vary` declares variants selected by request headers

If the server selects a representation using `Accept-Language`, the response should identify that dimension with `Vary: Accept-Language`. If content changes with `Accept-Encoding`, `Vary` must account for that header too. When a later request has a different value, the cache must not use the old response as if both requests were the same.

For example, if the server returns JSON for `Accept: application/json` and XML for `Accept: application/xml`, the cache must know that `Accept` affects the choice. Without `Vary: Accept`, a client can receive the format selected by an earlier request.

`Vary: *` does not match another request in the ordinary way. Listing headers also has a cost: many distinct values create many variants and reduce cache hits. Include only request headers that actually change the representation.

## 6. Negotiation selects a representation; `Content-Type` describes the result

`Accept` tells the server which response media types the client can handle. `Accept-Language` expresses a language preference. `Accept-Encoding` lists content codings the client accepts, such as gzip. The values can include preference weights; the server chooses a representation based on its capabilities and the client’s request.

`Content-Type` answers a different question: what media type does this response body actually have? If the client sends `Accept: application/json`, that is an input preference; the server returns `Content-Type: application/json` to describe the body it sent. `Content-Encoding: gzip` describes how the body is coded for transfer; it does not replace `Content-Type`.

An origin server is not required to return `406 Not Acceptable` every time it cannot follow an `Accept` preference; HTTP semantics allow some servers to disregard preferences. If an API chooses to return 406 when no option is acceptable, document that rule in its contract. `415 Unsupported Media Type` usually concerns a request format the server does not accept, rather than a response format the client does not like.

Chapter 13 of *The Design of Web APIs* gives “up to 75%” as an illustrative estimate for compressing textual or JSON bodies, not a guarantee for every payload. A body may already be compressed, contain mostly high-entropy data, or be too small to shrink much; compression and decompression also use CPU. Measure with real data and distinguish body content coding from HTTP/2 header-field compression. Do not stack compression just because an example gives a percentage.

`Prefer` is not another form of content negotiation. RFC 7240 defines it as a request for an optional server behavior; the server is not required to honor it. For example, `Prefer: return=minimal` asks for a minimal response. A server can send `Preference-Applied` to confirm that it honored a preference when that is not otherwise clear from the response. Do not use `Prefer` to select a media type. If a cacheable response can change based on `Prefer`, identify that variation with `Vary: Prefer`.

`OPTIONS /orders/42` asks about communication options for that resource. A successful response should publish headers that indicate applicable optional features, such as `Allow: GET, PATCH`; the methods allowed for a resource can change with the resource and over time. `OPTIONS *` asks at server scope and does not describe the contract of `/orders/42` specifically. Even when a response includes `Allow`, the client still does not know the request body shape, business conditions, or whether a particular request will succeed. Use the API description for semantics and schemas; treat `OPTIONS` as a capability signal only within what it actually publishes.

### Advertising supported client choices

Recipe 5.5 in *RESTful Web API Patterns and Practices Cookbook* asks a practical question: how can a client learn which media types, languages, encodings, forms, or profiles a service supports? The book suggests discoverable metadata through `OPTIONS` or a separate resource linked from the API home resource. Its preference list can include `Allow`, form encodings such as `enctype`, charset, content coding, language, profile, and byte ranges; these are different kinds of metadata, not one uniform set of HTTP headers.

| What the client wants to learn | Example publication mechanism | Boundary to preserve |
| --- | --- | --- |
| Methods applicable to a resource | HTTP `Allow` in an `OPTIONS` response | It does not describe each action's schema or business conditions. |
| Representations the server can return | An application metadata list; the client still sends HTTP `Accept` to state a preference | An application-defined body property named `accept` does not automatically have the semantics of the HTTP `Accept` field. |
| Supported languages or content codings | Metadata describing supported values; the client can send `Accept-Language` or `Accept-Encoding` | The server still selects the actual response and describes it with the appropriate response metadata. |
| Forms, profiles, or byte-range support | Affordance metadata, a profile link, and `Accept-Ranges` where applicable | Form `enctype`, a profile URI, and an HTTP field have different scopes. |

The book suggests exposing metadata through `OPTIONS` or an application-defined `meta` link, for example from a `home` resource. Publishing a value even when only one choice is currently supported lets clients inspect runtime capabilities instead of guessing. `OPTIONS` can describe resource capabilities but is not full business documentation. When metadata needs a stable link or needs to be stored or cached, a separate `GET` resource is often easier to work with.

One point needs correction against current HTTP semantics. The book's example attaches `Cache-Control: max-age=604800` to an `OPTIONS` response, but RFC 9110 says `OPTIONS` responses are not cacheable; adding `max-age` does not change that rule. RFC 9205 also notes the extra request and recommends considering a separate, linkable metadata resource where appropriate. A separate `GET` resource can be cached according to its own policy.

Likewise, do not read the sample body's `accept` list or an `Accept` response field as a general way for a server to advertise every supported response format. Under RFC 9110, the request `Accept` field expresses the client's response media-type preference; when a server sends `Accept` in a response, it indicates media types preferred for the content of the next request to the same resource. A JSON property named `accept` has only the meaning assigned by the application schema. The sample also lists `Accept-Charset`, but that field is deprecated; most clients use UTF-8 directly. State the meaning of application metadata and check each HTTP field in the correct request/response direction.

### Proactive: the client states preferences and the server selects a representation

With proactive content negotiation, the request lists response formats the client can use; the server selects one it supports and identifies the result with `Content-Type`. This is often the simplest approach: one request can return a suitable representation immediately. For example:

~~~http
GET /search
Accept: application/vnd/siren+json, application/vnd.hal+json, application/json

HTTP/1.1 200 OK
Content-Type: application/json
~~~

`Accept` is a preference for the server to consider, not a command that guarantees a matching response. A `q` weight expresses relative preference; for example, `Accept: application/vnd.hal+json;q=0.8, application/json;q=0.4` ranks HAL before JSON. In the book's example, the server still selects JSON even though the client prefers HAL. RFC 9110 also lets an origin server return `406 Not Acceptable` when no representation is acceptable and it is unwilling to provide a default, or disregard the preference and send a different representation. The client must therefore handle the actual `Content-Type`, and the contract should state its fallback policy. If the same URI returns different responses according to `Accept`, send `Vary: Accept` so caches distinguish them.

### Reactive: the server offers choices and the client selects one

With reactive (agent-driven) negotiation, the first response provides a list of alternative representations; the client or user chooses a URI and sends a follow-up GET. Recipe 5.6 shows `300 Multiple Choices` with `rel="alternate"` links, an HTML page of options, and a `Location` pointing to the server's preferred choice:

~~~http
GET /search

HTTP/1.1 300 Multiple Choices
Link: <https://api.example.test/html/search>; rel="alternate"; type="text/html"
Link: <https://api.example.test/api/search>; rel="alternate"; type="application/json"
Location: https://api.example.test/html/search
~~~

`300` means that the resource has multiple representations with distinct identifiers for the user agent to choose among. RFC 9110 recommends that the response provide metadata and URIs for the choices; `Location` can identify a preferred choice, but a client should follow it automatically only when that behavior fits its contract. HTTP does not define a universal format for every machine to rank and select such a list. Reactive negotiation therefore fits a UI where a person chooses; use it between machines only when both sides agree on the list format, selection algorithm, retry behavior, and follow-up request. It usually adds a request and latency, though it can help when there are many choice dimensions.

Another option is to give each format its own URI, such as `/siren/search`, `/hal/search`, and `/json/search`. This makes the URI explicit but increases the paths and policies that must be maintained. Recipe 5.6 recommends that authors document formats at design time, advertise runtime preferences through Recipe 5.5's mechanism, and usually use proactive negotiation. This is the author's design advice, not an HTTP rule; either approach needs a consistent convention across similar endpoints.

### A request and response can use different formats

The request's `Content-Type` describes the body the client sends; `Accept` describes response formats the client can read. These choices are independent. A client can send XML to create a transfer while asking for a JSON response:

~~~http
POST /transfers
Content-Type: application/xml
Accept: application/json
~~~

The server can return `201 Created` with `Content-Type: application/json`; it does not need to mirror the input format. For a read, the same `/accounts/12345/transactions` resource might return JSON by default or CSV when the client sends `Accept: text/csv`. The response identifies the actual representation with `Content-Type`. If CSV does not have structured metadata like JSON, the contract must say where a client can get that metadata or that the CSV variant omits it. Support only formats an operation needs: each added format needs its own schema, error behavior, and compatibility policy.

If a request omits `Accept`, an API can choose JSON by default and document that choice. When the client accepts only a format the server does not provide, `406 Not Acceptable` fits if the server refuses to return a default representation; the response should help the client discover available choices. A request body using a media type the operation does not accept gets `415 Unsupported Media Type`; the response can list accepted media types with `Accept`. If the problem is an unsupported content coding such as gzip, RFC 9110 uses `Accept-Encoding` in the response to identify acceptable codings. These statuses describe different directions of the exchange.

### Display language does not replace data codes

`Accept-Language: fr-CA, fr;q=0.8, en;q=0.5` tells the client to prefer Canadian French, then French more generally, and finally English. The API can choose its closest supported locale and identify the response language with `Content-Language`. If no requested choice is available, the contract can fall back to English instead of requiring every locale to be implemented.

Translate only human-facing values, such as the category label “Travel agency.” Keep the machine code `travel_agency`, the JSON property name `category`, and identifiers stable; if these are translated, API clients must handle a value set that changes with the language. When the body varies by locale, include `Accept-Language` in `Vary` so a cache does not send one locale's labels to a request for another. A `q` weight expresses preference order; it does not guarantee that the server has a translation.

**Source example correction.** In Recipe 5.3’s CSV example, the request sends <code>Accept: text/csv</code>, but the response printed on the next page says <code>Content-Type: application/json</code> while the body continues as CSV columns. That header does not match the illustrated representation and appears to be an editorial or printing error. When designing an API, set <code>Content-Type</code> according to the actual body; do not copy this incorrect header.

### A query can adjust how a value is represented

`GET /accounts/12345?currency=EUR` can request a balance represented in EUR rather than USD. It is another view of the same resource, not a transfer instruction or a new resource. The API needs to publish the exchange-rate source, effective time, rounding rule, and exactly what changes. Do not use a query to silently change the response's overall structure or switch to another resource set; design a separate representation or resource when needed. A query is also a cache-key dimension, so the selected currency must appear in the URI that the cache compares.

### Keep format conventions consistent across similar operations

An API can select a response format through `Accept`, a query such as `?format=csv`, or a path suffix such as `.json`. Each approach can work, but mixing all three without a precedence rule makes it difficult for callers to know which representation will be selected and for caches to tell whether two responses are the same resource or different URIs. For a request with a body, `Content-Type` describes the format being sent; `Accept` describes the response representation the caller wants. These directions are independent.

Exercise 9.2 puts representations in both the path (`/games/{name}/classes.json`, `.xml`, `.csv`) and query (`/games/{name}/spells?format={format}`). When one resource is available in several media types, prefer one consistent convention such as `Accept` for response selection; keep `Content-Type` for the request body. If the API retains format in the URI for compatibility or routing, apply that policy consistently within the endpoint family and document the cache and URI variants.

Choose one convention for similar operations and document its scope. If `Accept` selects a representation, a response that varies by this header needs `Vary: Accept` so a cache does not serve JSON to a caller asking for XML. If a query or path selects the format, the URI itself is different; if both the URI and `Accept` are accepted, document how conflicts are resolved. Enable XML, CSV, or localized output for confirmed needs; similar endpoints should follow one convention and document its scope.

## 7. Freshness tells a cache whether it can use a copy immediately

A response can set its freshness lifetime with `Cache-Control: max-age=60`, which lets a cache treat it as fresh for the specified period. `Expires` expresses freshness as an absolute time; when another applicable freshness directive is present, the cache follows the precedence rules in the RFC.

`Age` reports an estimate of how long a response has been in a cache. When a response travels through several proxies, a client should not read `max-age=60` as “every user gets data no more than 60 seconds old from the start of their request.” The stored response accumulates age across its trip through caches.

A fresh response can be reused without asking the origin. When freshness ends, the response becomes stale; the cache generally has to check it before reuse, unless policy and applicable conditions permit a specific stale-serving behavior. Freshness is an explicit trade-off between lower load and delayed updates.

## 8. `max-age` and `s-maxage` can set policy for two layers

`max-age` sets a general freshness lifetime. `s-maxage` is for shared caches such as CDNs or proxies and takes precedence over `max-age` in a shared cache. This lets a browser and a CDN keep the same response for different lengths of time.

~~~http
Cache-Control: public, max-age=60, s-maxage=300
~~~

In this example, a private cache is given a 60-second freshness lifetime; a shared cache can use 300 seconds. The word `public` does not make a response safe for everyone automatically: the API team still has to ensure the representation is not personalized by cookie, account, or tenant.

Do not choose a long lifetime just because data “usually changes rarely.” Consider the acceptable update delay, how a change is detected, and the cost of a caller temporarily seeing stale data. A product price, access permission, and account balance may need different policies.

## 9. `no-cache`, `no-store`, and `private` do not mean the same thing

`no-cache` does not forbid storage. It says a cache cannot use the response to satisfy another request until it forwards the request for validation and receives a successful validation result. So `private, no-cache` can keep a copy in a private cache but must contact the origin before reusing it.

`no-store` tells caches not to store any part of the request or response and not to use the response for another request. It is useful for sensitive data, but it is not a complete privacy guarantee: logs, malicious extensions, compromised devices, or systems outside the cache may still retain data.

`private` prevents shared caches from storing a response; a browser’s private cache may still store it if the other conditions allow. This directive does not replace authentication, authorization, or isolation in an application cache. If a response must not leave the origin as a reusable copy, choose a stricter policy and do not rely on users “probably not sharing a device.”

## 10. Responses to requests with `Authorization` have shared-cache rules

Under RFC 9111, a shared cache cannot use a response to a request with `Authorization` to satisfy a later request unless the response includes a directive that permits shared caching and the cache follows that directive. Explicit exceptions in the contract matter more than an assumption that a CDN “probably will not cache it.”

A response containing account-specific data will usually use `private` or `no-store`, depending on whether it may be kept in a private cache. Do not use `Vary: Authorization` as an access-control mechanism. It does not authenticate the recipient, can create a cache key for each token, and still allows leaks if the cache is misconfigured.

Even when a shared cache is blocked, an in-process application cache must include the needed identity in its key or avoid caching that data. HTTP directives do not fix a Go map keyed by `user_id` that omits the tenant.

## 11. A validator describes a selected representation’s version

An `ETag` is a validator attached to a representation. An origin can create a strong tag, such as `"catalog-v42"`, to identify content at the byte level. A weak tag looks like `W/"catalog-v42"` and says that representations may be considered semantically equivalent even though the transmitted bytes differ.

`Last-Modified` uses a modification time as a validator. It is simple and useful when the source has a reliable timestamp, but its one-second resolution may not distinguish updates that happen close together. An `ETag` may be a better choice when an explicit version is needed or when locale and encoding produce different representations.

A validator only helps compare against the selected representation. Generate or choose the ETag after determining the language, media type, and content coding. Do not reuse one version when two representations can change independently.

## 12. A conditional GET lets a cache ask “is this copy still current?”

A cache with a stale response and an old ETag can send another request with `If-None-Match`:

~~~http
GET /v1/catalog/items/sku-17 HTTP/1.1
If-None-Match: "catalog-v42-vi-json-gzip"
Accept-Language: vi
Accept: application/json
Accept-Encoding: gzip
~~~

The origin first selects the correct representation for the current request, then compares validators. RFC 9110 requires weak comparison for `If-None-Match`; its value can be `*` or a list of entity tags. So comparing the raw header string with one ETag is not a correct production parser.

If the tag matches, a GET can receive `304 Not Modified`. If the representation has changed, the server returns `200 OK`, a new ETag, and a new body. `If-Modified-Since` offers a time-based option when appropriate; HTTP semantics define precedence when both kinds of condition are present.

## 13. A `304` does not carry the body in place of the stored response

`304 Not Modified` says that a conditional GET or HEAD would have received 200, but the stored representation does not need to be replaced. A 304 response has no representation body. The cache combines suitable metadata from the validation response with its stored body to produce a response for the client.

Therefore, the server should return 304 only when a suitable validator matches the representation selected for this request. If the client or cache has no corresponding stored body, a 304 does not provide the data needed to construct a complete response. When the data changes, return 200 with the new representation rather than 304 merely because the resource URL is unchanged.

| Origin result | Body in the response | Meaning for the cache |
| --- | --- | --- |
| `200 OK` | New representation included | Store or replace the response for this key/variant |
| `304 Not Modified` | No representation body | Reuse the stored body and update metadata under HTTP rules |

## 14. Invalidation after a write does not understand business relationships

HTTP caches have basic invalidation rules around unsafe methods. But a `PUT /orders/O-730` does not tell every cache that `/customers/C-42/orders`, a search page, a dashboard aggregate, or a CDN tag must also be purged.

Identify which representations depend on the changed data and design a purge, tag, versioned key, or lifetime for them. If the application cannot list every dependency, a short lifetime or validation can be safer than manual invalidation that only seems complete. W146 in the curriculum will expand on invalidation for application and shared caches.

## 15. An application data cache is not an HTTP cache

The Slack Flannel example in *Designing Web APIs* shows how a cache can address **the way a client fetches data**, rather than simply keeping an HTTP response for longer. When Slack teams were still small, each client loaded nearly the entire workspace state at startup: channels, users, and bots. That made it convenient to build the interface immediately, but as teams grew, connections took longer to start, clients retained too much data in memory, reconnects became more expensive, and many clients reconnecting at once could create a resource storm.

Slack changed the flow with Flannel, an edge cache service that provided a query API and lazy loading. Instead of loading all state at once, clients requested the pieces needed to build the UI and then made subsequent requests to update local state. The book reports that startup data fell by seven times for a medium-sized team and 44 times for a large team. These are results from Slack’s design and workload at the time the story was written, not benchmarks that transfer to every API. The story illustrates changing the access pattern and reducing the initial payload; it does not prove that a shared HTTP cache can share responses across teams without correct keys and authorization, nor does it guarantee that separate state pieces form one consistent snapshot.

The shopping example in Chapter 13 gives a smaller case: a mobile app can keep a product representation while a user navigates between screens, then use a conditional request when it needs to check whether the data changed. Choose validators for the selected representation and keep cache keys distinct for locale, encoding, identity, or permissions that change the response. Caching can avoid downloading an unchanged body; it cannot fix an endpoint that returns too many fields or runs an expensive query.

For an application cache, write down:

- which tenant, user, permission, locale, or version belongs in the key;
- whether the value is domain data or an HTTP representation;
- which event expires or invalidates an entry;
- how long stale data may be served;
- how multiple instances update the same key.

These decisions differ from `Vary` and `Cache-Control`. Both layers can coexist, but their boundary should be easy to inspect.

## 16. Choose policy from the data and its context

Arnaud Lauret’s second edition of *The Design of Web APIs* emphasizes that the server should set cache policy based on the data and its use, instead of leaving each consumer to guess. The REST Cookbook illustrates publishing cache directives over HTTP. Together, these perspectives suggest that the API owner understands access and change patterns, while clients and intermediaries follow the contract the server returns.

A public catalog that rarely changes may allow a CDN to cache for longer and revalidate with an ETag. A frequently changing order status may need a much shorter freshness period. A private account page should not be served from a shared cache. There is no single directive that fits every GET endpoint.

The Chapter 13 banking example shows why policy must follow the data. A card’s price might stay stable until a known monthly update; an account balance changes as transactions arrive. A batch-processing system might accept a cached balance until a defined cutoff, while a real-time system needs to validate it before reuse. A transaction-category chart might tolerate data that is hours or a day old if the response states its calculation time. Do not leave each consumer to invent a TTL. The API owner should agree on risk, freshness, and validation with business, security, and legal stakeholders, then publish the policy in the response and OpenAPI.

### Exercise: a book-search result combines stable and changing data

The library adds books at 00:00 on the 12th of each month, but availability can change at any time. A search at 11:00 on the 11th is 13 hours before the next catalog addition. If the response combines book details and availability, setting `max-age=13 hours` only because of that scheduled addition can make availability stale after the first read. A scheduled update does not describe the lifetime of every field in the response.

If clients must see current availability, a cache can store the response but revalidate it before every reuse, for example with `Cache-Control: no-cache` and an ETag for the **entire selected result**. If the representation is unchanged, the origin can return `304 Not Modified` and let the cache reuse its body; if availability or the result set changed, the origin returns a new representation. The ETag must change when any response data changes. A tag based on the book list that ignores availability would incorrectly validate a stale response.

Another design is to separate the slowly changing catalog from the rapidly changing availability state. The catalog can use a longer freshness lifetime, with expiration or revalidation before the next monthly addition; availability can use very short freshness or frequent revalidation. If results depend on an account, permitted branch, or user permission, keep cache scope private and prevent a shared cache from exposing another user’s data. These are design options inferred from the exercise constraints; an appropriate TTL still depends on how stale the business can tolerate.

## 17. In Go, separate data selection from writing HTTP metadata

The service selects data and a representation based on authorization, locale, media type, and supported content coding. The handler validates the request, calls the service, sets the corresponding headers, and writes the status and body. A DTO should hold data; it should not contain cache policy, call the database, or decide permissions.

The response-writing portion might look like this:

~~~go
import "net/http"

type CatalogRepresentation struct {
	Body            []byte
	ETag            string
	MediaType       string
	Language        string
	ContentEncoding string
}

func writeCatalog(w http.ResponseWriter, rep CatalogRepresentation) {
	h := w.Header()
	h.Set("Cache-Control", "public, max-age=60, s-maxage=300")
	h.Set("ETag", rep.ETag)
	h.Set("Vary", "Accept, Accept-Language, Accept-Encoding")
	h.Set("Content-Type", rep.MediaType)
	h.Set("Content-Language", rep.Language)
	if rep.ContentEncoding != "" {
		h.Set("Content-Encoding", rep.ContentEncoding)
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(rep.Body)
}
~~~

This assumes `rep` has already been selected by the service and really is public. It only illustrates setting headers before writing the status and body. A real handler must process conditional requests before writing the body, set `Content-Encoding` only when the bytes have actually been encoded, and never apply `public` to a personalized response. `net/http` supplies basic request, response, and header types; the snippet does not turn it into a full RFC-compliant shared cache.

## 18. Trace a response for a public catalog

Assume `sku-17` currently has a Vietnamese, JSON, gzip representation with ETag `"catalog-v42-vi-json-gzip"`. The API chooses a short freshness lifetime because prices and inventory may change. The initial response is:

~~~http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Language: vi
Content-Encoding: gzip
Vary: Accept, Accept-Language, Accept-Encoding
Cache-Control: public, max-age=60, s-maxage=300
ETag: "catalog-v42-vi-json-gzip"
~~~

Assume the response contains no user-specific price or inventory tied to a login session. The body has been compressed before writing; the ETag belongs to the variant being sent. The browser and shared cache store the response according to its key and `Vary` dimensions.

## 19. The request stays the same until policy or time changes

After 40 seconds, a request arrives with the same method, URI, `Accept`, `Accept-Language`, and `Accept-Encoding`. If the cache still considers the response fresh, it returns the stored body without asking the origin. `Age` indicates how long the stored response has existed; the server does not repeat the query merely to confirm what the freshness contract already permits.

After the shared cache passes 300 seconds, the response is stale. It can ask the origin with `If-None-Match`. If the ETag still matches, the origin returns 304 and the cache serves the old body with updated metadata. If the catalog has advanced to version 43, the origin returns 200 and a new body.

### A query resource and its replayed result have separate lifetimes

For a read-only stored query, the query URI identifies the configuration to run; `GET` can rerun it and return current results when the operation satisfies GET’s safe semantics. Do not use GET to request a state change; also bound query cost and frequency because requests may be repeated or cached automatically. **The query resource still exists** and **the result response is still fresh** are different questions. An API may retain a query so its owner can run it again while allowing each result to stay cached only briefly. When query retention ends, the query URI may no longer work; when a cached response becomes stale, the cache only needs to ask the origin again.

When caching results, the key must distinguish query identity and representation dimensions; tenant- or user-specific responses must be isolated or use private caching. An ETag validates the selected response version; it does not authenticate the query caller or prove that the query was authorized. Check permissions on each execution, manage who may edit or share a query, and set freshness according to how quickly the source data changes. The Cookbook lists `cacheTTL` and caching directives as optional metadata; the TTL still needs to follow the contract and data freshness.


The Cookbook’s replay example returns `Cache-Control: public, max-age=3600` and an `ETag`. This is policy for that `GET` result response; it is not the lifetime of the query resource. `public` allows a shared cache to store the response under HTTP’s caching rules, so use it only when results are truly shareable. If a query is tied to a user, tenant, access rights, or private data, choose a suitable policy such as `private` or `no-store` and ensure the cache key does not mix identities. The ETag validates the result representation; it does not replace authorization or grant access to the query.

The Cookbook also shows an owner granting `share` while withholding list, edit, or remove permission; sharing the query does not make its results public. Grant run rights separately from edit/share rights, check permissions on every execution, and choose a cache policy for the representation that caller may read. Recipe 7.15 warns that frequently changing progress fields in headers complicate caching; keep `status`/`percentCompleted` in the representation and choose suitable freshness or revalidation for each poll. See the [stored-query management section](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for the query resource lifecycle and actions.

## 20. A different language or encoding is a different variant

A new request sends `Accept-Language: en`. Because the response declares `Vary: Accept-Language`, the cache does not use the Vietnamese body as the English body. The origin selects the English representation and returns `Content-Language: en` with a suitable validator.

Likewise, a client that does not accept gzip gets a variant distinct from `Accept-Encoding: gzip`. `Vary` lets the cache keep the correct request/response pair. If the server changes a representation based on a header but forgets to declare that header, the cache can serve the wrong variant even when each body has an accurate ETag.

## 21. A response with user data needs a different contract

Assume `/v1/me/settings` contains the logged-in account’s email and private preferences. Although the URL is unchanged, the body depends on identity and permissions in the request. Do not place that response in a shared cache with `public` just to reduce load.

For sensitive data, the server can return `Cache-Control: private, no-store`. If the product allows private caching with validation, define the risk clearly, use a policy such as `private, no-cache` to require revalidation before reuse, and authenticate the identity at the origin during validation. `private` does not protect a mis-keyed application cache; `no-store` does not replace other security controls.

## 22. A correct ETag cannot repair a cache key that omits identity

No. An ETag checks whether a stored representation still corresponds to the representation selected by the origin. A fresh cache can return a response before contacting the origin, so the ETag may not even be compared on that hit. If the tenant or user is missing from the key and shared caching is not blocked, a cache can give the previous caller’s response to the next caller.

Set the correct boundary first: a truly public response should use only its public representation dimensions in the key; an identity-dependent response should avoid shared caching or use an explicitly designed identity-isolation mechanism. A validator addresses the version of a copy. It does not authenticate the recipient or grant permission.

## 23. Design mistakes that are easy to miss

- Using `no-cache` under the impression that it prevents storage; a cache may still store the response but must validate it before reuse.
- Switching to `no-store` while an application cache still stores user data under a key that omits the tenant.
- Reusing one ETag for several locales and assuming it will make the CDN distinguish them; without `Vary`, the cache key still lacks that dimension.
- Returning 304 when the client or cache has no corresponding representation to reuse.
- Sending `Content-Encoding: gzip` with an uncompressed body or a `Content-Type` that does not describe the body.
- Caching user-specific data because an endpoint uses GET, without checking Authorization, cookies, and shared-cache policy.
- Choosing a long TTL for data with a short acceptable staleness window without considering the effect of stale content.

## 24. A review pass before enabling a cache

Before releasing a policy for an endpoint, answer these questions in order:

1. Which state does the response represent, and is it personalized by identity?
2. Where is the cache: browser, CDN/proxy, or application?
3. Are the URI and every header that changes the representation represented in the key/`Vary`?
4. Who may store and reuse this response?
5. How much freshness is acceptable; when stale, should the cache revalidate or call the origin?
6. Which exact representation does the ETag or Last-Modified validate?
7. Are `200` with a new body and `304` with reuse of an old body handled correctly?
8. When data changes, which dependent responses expire or get purged?

If questions 3 or 4 have no clear answer, do not enable a shared cache for that response. W146 in the curriculum will explore cache keys and lifecycle at the system level.

## 25. Cache a file representation by its version and selected variant

Files are often large but change less often than transaction metadata. A separate file endpoint lets clients keep downloaded bytes and ask whether the representation is still current. Its `ETag` must identify the representation version actually returned; a later `If-None-Match` can receive `304 Not Modified`, letting the client reuse cached bytes instead of downloading them again.

A range download must also refer to the right version. The client sends `Range` with `If-Range` containing the validator for the bytes it already has. If it still matches, the server can return `206` for the missing segment; otherwise, the client needs the complete new representation. Never combine segments from different ETags. This is conditional transfer, while cache policy still depends on `Cache-Control`, data privacy, and usage.

A size- or format-specific variant is another representation. If the same URI selects PNG or WebP based on `Accept`, an intermediary cache needs to know that `Accept` affects the response, usually through `Vary: Accept`, or the API can use explicit URIs for each variant. If width and height appear in the query, they already produce different URIs, but the API still needs to bound allowed dimensions to avoid unbounded variants and fragmented caches. Do not use shared-cache policy for private file content just because the bytes change infrequently.

Embedding Base64 in every JSON response couples the cache lifecycle of the JSON and file: changing any profile field can make the client receive the repeated file bytes again. Separate resources let metadata change frequently while file bytes remain cached until the content or selected variant changes.

### Check your reasoning: two formats at one URI

`GET /avatars/amy` returns WebP for `Accept: image/webp` and PNG for `Accept: image/png`. Could a shared cache keyed only by the URI return the wrong representation?

**Answer.** Yes. One URI has multiple representations, but the key contains only the URI; the cache might return WebP to a client that only accepts PNG. Use separate URIs by format or configure the cache to honor `Vary: Accept`, and check the policy for authenticated responses. A size provided in the query usually creates a distinct URI, but input still needs bounds and values may need normalization.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.3.3–14.4.2, physical PDF pp.378–382; [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) and [RFC 9110 §§12.5, 13.1.2–13.2, 14.2–14.4](https://www.rfc-editor.org/rfc/rfc9110.html).

## 26. Provider and consumer share the cache policy

A cache can sit inside the provider's process, on a reverse proxy or CDN, or on the consumer's device. The closer it is to the reader, the more it can reduce latency and calls to remote services. In exchange, each layer may hold an older copy under a different policy. The provider therefore needs to publish where and for how long a response may be kept, and the consumer needs to follow that metadata instead of assuming every response is safe to store or every read fetches current data.

For a lookup list that changes rarely, a provider can return `Cache-Control: max-age=600`; a cache may reuse the response while it is fresh for that lifetime. There is no need to add `public` merely to make an otherwise cacheable GET response storable. If a response depends on a user, tenant, or permission, choose `private` or `no-store` according to whether a private cache may keep a copy. Do not apply one policy to a public catalog, a personal profile, and a transaction state.

For a resource that may change while a client still has an older copy, the provider can attach an `ETag` and choose a policy that requires revalidation. For example, `Cache-Control: private, no-cache` lets a private cache retain the response but requires it to check before reuse; if the representation has not changed, the origin can return `304` and the cache can reuse its body. `must-revalidate` has a stronger meaning once a response is stale: the cache cannot serve it without successful validation. RFC 9111 recommends it when failing to validate could make the application operate incorrectly, so do not add it by habit.

Distinguish two uses of the same validator. A cache commonly sends `If-None-Match` to ask whether its stored body is still usable; for a write such as PUT or DELETE, a client can send `If-Match` to ask the server to modify the resource only if it still has the version the client read. If that version changed, the server does not apply the write and commonly returns `412 Precondition Failed`. This protects against a lost update; it does not merge the two changes. See [Idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) for the full write flow.

A client can also send request directives. `max-age=600` says the client prefers a response no older than 600 seconds; `min-fresh=300` asks the cache to have at least 300 seconds of freshness remaining. These are preferences a cache may support, not commands that guarantee the origin was just contacted. `no-cache` asks for validation before reuse, but successful validation can still be a `304`, not necessarily a newly transferred body. `max-stale` signals that the client is willing to accept a stale response; a stricter response directive can still prohibit that.

The `stale-while-revalidate` and `stale-if-error` extensions change the trade-off in two different ways: the first can return a stale copy for a short window while validation runs in the background; the second can allow a stale copy when a server error occurs, within the stated staleness limit. They can reduce latency or preserve reads during a temporary dependency failure, but they mean the consumer accepts older data. A cache must understand the extension and apply its limits. If stale-on-error behavior is desired, do not also set a `must-revalidate` policy without checking how the target cache interprets both directives; choose the intended outcome and verify it on the CDN, proxy, or browser actually deployed.

A composed API may need a different policy for each source. For example, a customer-orders page could revalidate the customer record so a recent address change takes effect soon, while accepting an older orders list to reduce load. That is a business trade-off; it does not create a transaction snapshot shared by both services. If the response combines data from different times, do not describe it as one exact simultaneous state. When the business requires consistency at the same point in time, it needs a separate snapshot or version mechanism. A service's response should also avoid claiming a freshness lifetime longer than the upstream data it depends on.

Caching stable responses on a client can behave like a low-fidelity local replica: reads are faster and transfers are reduced, but the copy is not the source of truth, does not synchronize every change by itself, and is not suitable for every decision. Choose TTL from the data's change rate and the impact of a stale read; use a validator when the client needs to check without downloading the whole body again. For a file whose URL contains a version or content hash, `immutable` can say that the representation will not change during its freshness lifetime; once stale, the cache still revalidates normally.

## 27. Sources and scope

- *The Design of Web APIs, Second Edition*, Chapter 9 §9.10.3, PDF pp.268–269, and Exercise 9.2, PDF p.271: shared representation-format conventions and avoiding redundant format selectors.

- ***Designing Web APIs*, Ch. 6, “Scaling APIs,” physical PDF pp. 101–103 (printed pp. 87–89):** application caching, edge caching, and the Slack Flannel example, including the problems with loading the entire workspace and the reported 7×/44× reduction in startup data for two teams described in the book; pp. 128–130: local caching and SDK behavior. Pagination, rate limiting, bulk operations, and other scaling topics are routed to their specialist notes.
- ***RESTful Web API Patterns and Practices Cookbook*, Ch. 6, §6.9, PDF pp. 309–316:** cache directives; the body was read in W073 and its cache locators were audited again for this note.
- ***RESTful Web API Patterns and Practices Cookbook*, Ch. 5, §5.6, PDF pp. 210–214:** selecting a representation through content negotiation.
- ***RESTful Web API Patterns and Practices Cookbook*, Ch. 5, Recipe 5.3, PDF pp. 195–199:** the request `Accept` header, selecting a representation according to preferences, and the CSV example; the printed example’s `Content-Type` does not match its body.
- ***RESTful Web API Patterns and Practices Cookbook*, Ch. 5, Recipe 5.5, PDF pp. 205–210:** how a service advertises supported response preferences and what `OPTIONS` communicates.
- [RFC 9205 — Building Protocols with HTTP](https://www.rfc-editor.org/rfc/rfc9205.html), §4.5.2: limitations of `OPTIONS` and the linked metadata-resource alternative.
- ***RESTful Web API Patterns and Practices Cookbook*, Ch. 7, §7.14, PDF pp. 400, 402 (R0395):** cache metadata and replay `Cache-Control`/`ETag`; pp.403–404 (R0403): query sharing/owner permissions; p410 (R0403): dynamic progress fields complicate caching.
- ***The Design of Web APIs, Second Edition*, Ch. 13, §§13.1–13.5, PDF pp. 340–352:** API efficiency, cache policy based on data and context, directives, conditional reads, and reducing response volume.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.1.3, 13.2.1, and 13.3, PDF pp. 343–347: the mobile-app cache/conditional-read example, an estimate for compressing text bodies, and a trace that reduces calls on a banking screen. The book’s “up to 75%” figure is an example, not a guarantee.
- *The Design of Web APIs, Second Edition*, Chapter 13 §§13.4.1–13.4.5, PDF pp. 349–352: stale data can affect financial decisions; choose policy from durability, volatility, use, and data time; publish directives; validate with ETags/conditional reads; document cache behavior in OpenAPI.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p. 364, and Exercise 13.2, PDF p. 366: freshness for a search result containing monthly catalog additions and availability that can change at any time. The revalidation and split-representation options are design answers to the exercise, not universal TTL rules.
- Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.246–248: client/proxy/server cache placement; `Cache-Control`, `Expires`, ETags, and conditional GET with `If-None-Match`/`304 Not Modified`; write-behind and the choice to serve stale responses during dependency failure. This is an introduction; the HTTP rules are checked against the RFCs below.
- [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html), §§2, 3.2, 3.5, 4.1–4.4, 5.2.2, 7.1, and 7.3.
- [RFC 5861 — HTTP Cache-Control Extensions for Stale Content](https://www.rfc-editor.org/rfc/rfc5861.html), §§3–4: bounded stale-while-revalidate and stale-if-error behavior; cache support and the accepted stale window matter.
- [RFC 8246 — HTTP Immutable Responses](https://www.rfc-editor.org/rfc/rfc8246.html), §2: `immutable` applies during freshness; stale responses are revalidated normally.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§8.3–8.4, 9.3.7, 10.2.1, 12.5.1–12.5.4, 13.1.2–13.1.3, 13.2, and 15.4.5: `OPTIONS` scope/cacheability, negotiation fields, and charset deprecation.
- *The Design of Web APIs, Second Edition*, Chapter 9 §§9.7.1–9.7.3, PDF pp.258–260, and §9.8.2 p.262: response-format negotiation, independent request/response formats, locale, response-value adjustments, and statuses for unsupported formats.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§12.1–12.5, 15.4.1, 15.5.7, and 15.5.16: proactive/reactive negotiation, `300`, `406`, and `415`.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html), §§2–3: optional server preferences and the `Preference-Applied` response field.
- [Go 1.27.4 `net/http`](https://pkg.go.dev/net/http@go1.27.4), checked November 27, 2026: request/response API; it is not a general HTTP cache implementation.

PDF page references use the physical page numbers of each file. Reading the assigned pages does not mean the whole books or the entire HTTP standard were read.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.539 and 545 (printed pp.501 and 507), Exercises 9.2 and 13.2: choose one clear convention for consumer format selection, then set freshness around the different change rates of data in the same result.

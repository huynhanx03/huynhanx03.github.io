---
title: "Go HTTP Servers, Routing, and Middleware"
category: "Go"
tags: ["golang", "net-http", "server", "routing", "middleware", "timeouts"]
description: "Follow a request from connection to handler and response; understand ServeMux routes, middleware order, request lifetime, and server-side timeouts."
updated: 2026-11-27
translationKey: "go/http-server-routing-and-middleware"
---

An HTTP request does not jump straight into business logic. The server accepts a connection, reads a request, selects a route, runs middleware, calls a handler, and sends a response. Each stage has its own contract. If a handler writes an error but forgets to return, business code can still run; if a server timeout is mistaken for automatic use-case cancellation, work may continue after the client has given up.

This note follows **GET /orders/42** and **POST /orders** through Go’s **net/http** server. We will use the standard library to see which decisions belong to transport, which belong to a handler, and which belong to a use case. You should know Go [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

## 1. A request crosses several boundaries

Suppose a client sends:

~~~http
GET /orders/42 HTTP/1.1
Host: shop.example
Authorization: Bearer token-abc
X-Request-ID: req-81
~~~

The Go server accepts the connection and parses the bytes into an **http.Request**. It selects a handler from the mux; middleware may add a request ID, log, authenticate, or rate-limit. The handler reads ID 42, calls a use case to find the order, converts the result into an HTTP status/header/body, and returns.

Transport handles HTTP reads/writes and connection management. A handler converts the protocol into an application call. A service/use case enforces business rules. Keeping these responsibilities distinct makes failures easier to locate: no matching route is a dispatch problem; an invalid token is an authentication failure; a missing order is a business result that may map to 404.

## 2. A handler is a synchronous call with a clear end

The central net/http contract is:

~~~go
type Handler interface {
    ServeHTTP(ResponseWriter, *Request)
}
~~~

**http.HandlerFunc** adapts a function with the right signature into a Handler. A handler writes the response through **ResponseWriter**, reads the request, and then returns. Returning tells the server that this handler call has finished. Afterward, the handler must not use ResponseWriter or continue reading Request.Body; a background goroutine must not keep either value to write later.

The server may call the same handler concurrently for multiple requests. Do not write to a shared map without synchronization or keep per-request state in a global variable. A handler commonly holds concurrency-safe dependencies such as a service, logger, and client; data for each request belongs in parameters or local variables.

## 3. Create an explicit mux instead of relying on globals

**http.NewServeMux** creates a mux that the application can configure and pass through **http.Server.Handler**:

~~~go
mux := http.NewServeMux()
mux.HandleFunc("GET /orders/{id}", getOrder)
mux.HandleFunc("POST /orders", createOrder)

server := &http.Server{
    Addr:    ":8080",
    Handler: mux,
}
~~~

You can use **http.DefaultServeMux**, but it is shared package state. A registration function in another package can silently change the default server. An explicit mux shows which routes belong to the application and avoids depending on global initialization order.

The mux only selects a handler based on the request. It does not authenticate a user, check access to an individual order, validate a payload, or run a transaction. Those responsibilities belong to middleware or to the use case called after a route matches.

## 4. A route can describe a method and a path variable

Starting with Go 1.22, the standard ServeMux accepts patterns with methods and wildcards:

~~~go
mux.HandleFunc("GET /orders/{id}", getOrder)
mux.HandleFunc("POST /orders", createOrder)
mux.HandleFunc("GET /files/{path...}", downloadFile)
mux.HandleFunc("GET /{$}", home)
~~~

**GET /orders/{id}** matches a GET request with one segment after /orders/. Read the captured segment with **r.PathValue("id")**. A wildcard ending in **...** captures the remaining path segments; **{$}** matches the exact end of the path. A pattern ending in a slash usually means a prefix, not necessarily one exact path.

A method-specific pattern makes the route contract explicit: a handler registered only for GET does not need to check for GET again. GET also matches HEAD under ServeMux’s HTTP rule. If a path exists but no handler supports the method, the server may return 405 Method Not Allowed with an Allow header.

## 5. More specific routes win; ambiguous routes are rejected

ServeMux selects the most specific pattern according to the set of requests that it matches. For example:

~~~go
mux.HandleFunc("GET /orders/{id}", orderByID)
mux.HandleFunc("GET /orders/recent", recentOrders)
~~~

For **GET /orders/recent**, the literal pattern matches a smaller set, so it wins over the ID wildcard. The result does not depend on registration order.

If two patterns overlap but neither is more specific, they conflict. For example, **GET /{resource}/latest** and **GET /orders/{id}** can both match **GET /orders/latest**. ServeMux reports a panic when registering the conflict, usually during application startup. This is a configuration error to detect before serving traffic, not a request failure for a handler to resolve arbitrarily.

## 6. Routing behavior depends on the Go version

Method/wildcard patterns are a Go 1.22 change. Before that, many routes used prefix strings such as **/orders/** and checked the method and extracted IDs themselves. Go 1.22 continues to support older patterns, but changes how braces are interpreted and how each path segment is unescaped; **GODEBUG=httpmuxgo121=1** restores the old mux behavior.

When a route behaves differently from what you expect, record the toolchain, the **go** directive in **go.mod**, and GODEBUG. Do not assume the same-looking pattern has the same semantics in every binary. The Go 1.22 and current runtime documentation describe the compatibility setting; see the [official reference](https://go.dev/doc/godebug#httpmuxgo121).

## 7. PathValue gives route data, not validated data

The handler reads the captured ID:

~~~go
func getOrder(w http.ResponseWriter, r *http.Request) {
    idText := r.PathValue("id")
    id, err := strconv.ParseInt(idText, 10, 64)
    if err != nil || id <= 0 {
        http.Error(w, "invalid order id", http.StatusBadRequest)
        return
    }
    // Call the use case only after parsing succeeds.
}
~~~

PathValue says which segment the mux captured. It does not prove that the ID exists, that the caller may view it, or that the value is valid in the business domain. The handler parses syntax and creates input. The use case still needs to check order access against identity/tenant and state.

Do not take a path string and assume encoded slashes or URL decoding behave identically in every router. The standard ServeMux unescapes path segments while matching; an adapter or reverse proxy may have its own rules. If an ID is numeric, a UUID, or a slug, validate it after routing instead of splitting URL strings in multiple places.

## 8. Follow a request from socket to response

A simple request proceeds like this:

1. The server listener accepts a connection; net/http reads the request line and headers and creates a Request.
2. The server selects the configured handler. With a mux, method, host, and path participate in matching.
3. Outer middleware runs first and may attach metadata or reject the request.
4. The mux selects a pattern; wildcard values become PathValue data.
5. The handler performs necessary input checks and calls a use case with the request context.
6. The handler writes status, headers, and body through ResponseWriter.
7. The handler returns; the server completes the request and may retain the connection for another request if the protocol/keep-alive policy allows it.

This is a reading model; connection details differ among HTTP/1.1, HTTP/2, TLS, and proxies. Do not infer that “one connection equals one request” or “one request always has its own goroutine.” A handler must assume each ServeHTTP call has one request/response and that other requests may run concurrently.

## 9. A handler converts the protocol into use-case input

An HTTP request model does not have to be a business model. The handler may decode JSON, parse **PathValue**, and create plain-data input:

~~~go
type CreateOrderInput struct {
    AccountID string
    SKU       string
    Quantity  int
}
~~~

The handler passes the authenticated identity, SKU, and quantity to the use case. The use case decides whether the account may order this SKU, whether the quantity is valid, whether stock is available, and what transaction is needed. Do not hide business calculations/state transitions in a DTO or let the mux decide ownership of an order.

The handler often maps use-case results to HTTP: not found to 404, invalid input to 400/422 under the API contract, and internal failures to 500. Keep the security boundary intact: log detailed errors on the server, but do not return a stack trace or SQL to the client.

## 10. Writing an error response does not stop the function

A subtle HTTP handler mistake is assuming **http.Error** ends control flow. It writes a status/body and returns to its caller; it does not return from the handler.

~~~go
if err := authorize(r.Context(), user, orderID); err != nil {
    http.Error(w, "forbidden", http.StatusForbidden)
    return
}

if err := orders.Cancel(r.Context(), orderID); err != nil {
    // Map the error, then return.
}
~~~

If the **return** is missing, Cancel still runs after the handler has written 403. ResponseWriter usually cannot change a status that has already been sent; the business side effect may still commit. The client sees “forbidden” while the order has been canceled. Writing a response changes the response; it does not replace Go’s return, break, or other control-flow statements.

## 11. Trace a missing return with concrete state

Initially, order **ord-42** is **open**; the caller’s token is not allowed to cancel it. The handler detects the authorization failure:

| Moment | Status written | Control flow | Order state |
| --- | --- | --- | --- |
| Start | None | Enter handler | open |
| authorize returns an error | None | Enter error branch | open |
| http.Error writes 403 | 403 Forbidden | Handler continues if there is no return | open |
| orders.Cancel is called | 403 already selected | Side effect is still attempted | canceled if the use case does not independently check permission |

The last row assumes the use case relies on the handler for authorization. If the use case checks permission too, it may reject the call; however, the handler still made an unnecessary call that could log, charge, notify, or race incorrectly. Return immediately after writing the error, and keep important rules in the service/use case so other callers are protected too.

## 12. Middleware wraps another handler

net/http does not prescribe one middleware framework. A common middleware contract accepts the next handler and returns a new handler:

~~~go
type Middleware func(http.Handler) http.Handler
~~~

Request IDs, access logs, authentication, recovery, and rate limits can form a wrapper chain. Each layer decides what to do before calling **next.ServeHTTP**, whether to call next at all, and what to do after next returns. A middleware may short-circuit by writing a response and returning; calling next twice may run business logic twice.

Keep wrappers focused on cross-cutting concerns. The decision “may this order be canceled?” belongs to policy/domain rules; middleware authenticates identity/permission, while the use case still protects important transitions.

## 13. Middleware order is observable

Suppose the server is wrapped in this order: **requestID → accessLog → ServeMux**, while the GET `/orders/{id}` route wraps its handler with **authenticate**. A request travels from outside in; the response/unwind travels back outward:

1. requestID attaches **req-81** to the context and response header.
2. accessLog records the start time.
3. ServeMux selects a route that matches the method and path.
4. authenticate reads the credential; if valid, it calls that route’s handler.
5. The handler calls the use case and writes a response.
6. accessLog sees the final status and duration, then writes its log.
7. The requestID wrapper returns to the server.

If no route exists, the mux creates an error response without calling a route handler; the outer accessLog still sees it. If authenticate rejects the request, the handler/use case does not run; accessLog still records 401/403 because it is waiting for the mux to return. Put server-wide middleware outside the mux when it must observe every route; put auth on a route handler when that route needs the policy.

## 14. Wrapper order in code

A small chain function can keep server-wide middleware order readable:

~~~go
type Middleware func(http.Handler) http.Handler

func chain(final http.Handler, layers ...Middleware) http.Handler {
    for i := len(layers) - 1; i >= 0; i-- {
        final = layers[i](final)
    }
    return final
}

mux := http.NewServeMux()
mux.Handle("GET /orders/{id}", authenticate(http.HandlerFunc(getOrder)))
handler := chain(mux, requestID, accessLog)
~~~

The loop runs backward so the first middleware argument becomes the outermost layer. The request executes **requestID → accessLog → mux → authenticate → getOrder**. The mux selects a route before that route’s handler and authentication middleware run. Reversing the loop changes the result; trace a concrete request instead of guessing from the list.

For a small system, direct wrapper composition is also fine. You do not need a middleware framework just to wrap three functions. Whichever approach you choose, make the request and response order explicit.

## 15. Wrapping ResponseWriter can hide capabilities

Middleware that records status/bytes often wraps ResponseWriter. But **ResponseWriter** may be extended at runtime with optional capabilities such as **Flusher** or **Hijacker**; HTTP streaming, WebSockets, and some protocol upgrades depend on them. A wrapper that preserves only the basic methods can hide those capabilities from inner handlers.

If a wrapper needs compatibility, implement the capabilities it needs or provide **Unwrap** so **http.NewResponseController** can reach the original ResponseWriter. Do not claim a wrapper supports flush/hijack merely because the underlying writer does; correctly forward the method and handle **ErrNotSupported**. Middleware for a simple JSON API may not need every capability, but its boundary should be clear.

## 16. The request context has the handler’s lifetime

For an incoming server request, **r.Context()** is canceled when the client connection closes, the request is canceled (HTTP/2), or ServeHTTP returns. Pass the context into the use case and database so dependencies can stop when the request no longer needs a result.

Do not launch a goroutine that keeps using the request/context after the handler returns without defining who owns that work. If a task must survive the response, persist a job in a queue/database and give the worker its own lifecycle. Do not return 202 and expect an anonymous goroutine to live until completion.

Context cancellation is cooperative. A function must observe **ctx.Done()** or call a dependency that supports context. It does not forcibly stop CPU-bound code that ignores cancellation.

## 17. Four server timeouts protect different intervals

The **http.Server** timeout fields do not form one general “request deadline”:

| Field | Interval it limits | Note |
| --- | --- | --- |
| ReadHeaderTimeout | Reading request headers | Reduces the risk of clients sending headers too slowly |
| ReadTimeout | Reading the whole request, including the body | One shared value may be too strict for slow uploads |
| WriteTimeout | Response-write deadline; reset when a new request header is read | Does not cancel the handler/use case with a per-request context |
| IdleTimeout | Waiting for the next request on a keep-alive connection | If zero, follows the Server’s ReadTimeout fallback rule |

**`http.TimeoutHandler` is a separate limit, not a fifth `http.Server` field.** The wrapper gives a handler a time budget: if the handler has not responded in time, it sends 503 with the configured message and cancels the context passed to that handler. The handler and its dependencies must observe the context to stop their work; the wrapper cannot forcibly end code that ignores cancellation. A write through ResponseWriter after the timeout returns `http.ErrHandlerTimeout`.

TimeoutHandler does not support the **Flusher** or **Hijacker** capabilities, so it is unsuitable for wrapping a handler that streams/SSEs or upgrades a connection such as WebSocket. Use it to bound handler response time only when the endpoint semantics fit; keep `ReadHeaderTimeout`, `ReadTimeout`, and `WriteTimeout` for their separate connection intervals.

Zero commonly means no deadline for that field, or a documented fallback. Do not treat zero as a safe production default. **MaxHeaderBytes** limits headers; it does not limit the body size.

`http.ListenAndServe` is a convenience function; it does not set safe read, write, or idle timeouts for the service, so the Server timeout fields it creates remain zero. If those intervals need limits, configure an `http.Server` yourself and call `ListenAndServe` on it.

## 18. A server timeout is not business execution time

Suppose a client sends headers in 2 seconds, a body in 8 seconds, the use case needs 12 seconds for a database call, and the response takes 1 second to write. ReadHeaderTimeout cares about the first stage; ReadTimeout may cover the whole body; WriteTimeout applies a connection write deadline, not a context cancellation for the use case. If the handler is doing CPU work or the database call does not receive a context, a connection timeout does not guarantee that work stops.

Conversely, a use-case context deadline can stop a dependency but does not configure the server to defend against slow headers or connections kept idle too long. Set each deadline according to its responsibility: the server protects sockets; the request context/use case bounds work; the client has its own deadline.

For large uploads, streaming, SSE, or long polling, a short WriteTimeout may cut off a valid response. For small JSON APIs, shorter timeouts and a body-size cap are often more suitable. Values depend on payload size, network, dependencies, and actual SLOs; no one set fits every endpoint.

## 19. Configure a server for a small JSON API

The following example assumes the API does not accept large uploads or stream responses:

~~~go
server := &http.Server{
    Addr:              ":8080",
    Handler:           router,
    ReadHeaderTimeout: 5 * time.Second,
    ReadTimeout:       15 * time.Second,
    WriteTimeout:      30 * time.Second,
    IdleTimeout:       60 * time.Second,
    MaxHeaderBytes:    1 << 20,
}
~~~

These values only illustrate a policy for the assumed workload. ReadTimeout of 15 seconds includes the request body; WriteTimeout of 30 seconds does not replace a use-case context deadline. If the API accepts files, holds connections for a long time, or streams, it needs a suitable body/response policy instead of copying this configuration.

Server timeouts also do not cap the body by bytes. A handler needs **http.MaxBytesReader** or another policy to limit payload size; that belongs to API decoding/validation and is not solved by ReadTimeout or MaxHeaderBytes.

A Go advisory shows that a byte limit is not the whole runtime story: [GO-2026-6859](https://pkg.go.dev/vuln/GO-2026-6859) describes a `net/http` bug on HTTP/1 when `MaxBytesReader` exceeds its limit while a handler reads the request body and writes response headers; the `Connection: close` update can race with another header write and panic the server. The advisory affects releases before Go 1.26.11 and Go 1.27 before 1.27.4. Run a patched Go release; `MaxBytesReader` is still useful for bounding payloads, but it cannot replace a runtime fix.

## 20. Trace GET /orders/42 from request to response

The input is GET /orders/42, a valid token, and an order ord-42 owned by account acc-7:

| Step | Component | Data/result |
| --- | --- | --- |
| 1 | net/http server | Reads the request; header/connection deadlines follow configuration |
| 2 | requestID middleware | Attaches req-81 to context and response header |
| 3 | accessLog middleware | Starts measuring duration |
| 4 | ServeMux | Selects GET /orders/{id}; PathValue("id") returns 42 |
| 5 | Route authentication | Authenticates the token as account acc-7 |
| 6 | Handler/use case | Parses ID 42; calls GetOrder with context and account ID |
| 7 | ResponseWriter | Writes 200 and the order representation; handler returns |
| 8 | Middleware unwind | Access log records status/duration; requestID wrapper returns |

Assume the service returns the order owned by acc-7. If the ID cannot be parsed, the handler returns 400 before calling the use case. If the order does not exist, the use case returns not found and the adapter returns 404. If the token belongs to a different account, ownership must be checked in the application/domain path; a route ID does not protect the data by itself.

## 21. Change the method or upload time and the path changes

**Change the request to DELETE /orders/42:** if only the GET route exists, the GET handler does not run. The server returns 405 if it recognizes the path but no handler supports that method. A new DELETE route should call the cancellation use case and perform its own state/permission checks.

**Change the payload to an upload that takes 25 seconds:** ReadTimeout of 15 seconds may expire before the body finishes. Increasing it may be suitable but holds the socket longer; if only headers are slow, ReadHeaderTimeout remains a separate control. If the use case takes 40 seconds, WriteTimeout of 30 seconds may expire before the response even though it did not cancel that dependency.

**Change the handler to write 400 and not return:** the response status remains the first committed error while later code still runs. The answer is unchanged by routing or middleware; this is Go control flow.

## 22. Once a response is committed, it cannot be replaced by a new error

The first **WriteHeader** call selects the final status; if the handler writes a body first, ResponseWriter implicitly uses 200 OK. A second **WriteHeader** does not replace the selected status, and `net/http` logs `http: superfluous response.WriteHeader call`. The handler may still append bytes to the body, but it cannot undo or replace the response already sent.

So perform work that can fail before starting the response: parse input, check permission, call the use case, and choose a status. With a stream, the response may already be partially sent; an error halfway through cannot turn it into a new JSON error. Log/measure the failure and end according to the protocol.

## 23. Answer the transfer question

**Can writing a response and then continuing the code cause side effects?** Yes. Writing a response only sends or buffers a status/body; it does not return from the handler. In mistake #80’s example, if a handler writes 403 after authorization fails but omits return, the Cancel call below it may still update the database. The client sees Forbidden while the order has been canceled. Return immediately after the response branch, and keep the rule in the use case so other callers cannot bypass it.

Keep timeouts separate: WriteTimeout may make response transmission fail, but it does not automatically cancel application logic. A context deadline must be passed to the use case/dependency and observed there. Each boundary addresses a different failure mode; none replaces control flow or business validation.

## 24. Sources and version scope

The main source ideas are mistake #80, “Forgetting the return statement after replying to an HTTP request,” and the HTTP server part of #81, “Using the default HTTP client and server,” chapter 10 of **100 Go Mistakes** (PDF pp.279–280). The client part of #81 is routed to a separate HTTP client note; W092 owns the server and handler part.

Current references: [net/http ServeMux and Server (Go 1.27.4)](https://pkg.go.dev/net/http@go1.27.4), [Go 1.22 release notes — enhanced routing](https://go.dev/doc/go1.22), [Routing Enhancements for Go 1.22](https://go.dev/blog/routing-enhancements), and [Go GODEBUG compatibility](https://go.dev/doc/godebug#httpmuxgo121). Route semantics should be checked against the toolchain and compatibility settings used by the binary.

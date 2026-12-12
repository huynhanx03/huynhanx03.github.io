---
title: "A gRPC Call Lifecycle: From Stub to Status"
category: "Network"
tags: ["grpc", "protobuf", "http2", "metadata", "status", "network"]
description: "Follow a unary RPC from its generated client method through HTTP/2 and the server handler to headers, trailers, and the business outcome."
updated: 2026-11-27
translationKey: "network/grpc-call-lifecycle-metadata-and-status"
sources:
  - title: "gRPC Microservices in Go, Chapter 1, physical PDF pp.20–30; Chapter 2, physical PDF pp.44–45; Chapter 3, physical PDF pp.48–63"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Core Concepts: RPC lifecycle"
    url: "https://grpc.io/docs/what-is-grpc/core-concepts/"
  - title: "gRPC over HTTP/2 protocol"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
  - title: "gRPC Metadata guide"
    url: "https://grpc.io/docs/guides/metadata/"
  - title: "gRPC Status Codes"
    url: "https://grpc.io/docs/guides/status-codes/"
  - title: "gRPC-Go metadata package"
    url: "https://pkg.go.dev/google.golang.org/grpc/metadata"
  - title: "gRPC-Go API"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC-Go status package"
    url: "https://pkg.go.dev/google.golang.org/grpc/status"
  - title: "gRPC Authentication guide"
    url: "https://grpc.io/docs/guides/auth/"
---

In a Go application, a call can look like an ordinary function call:

~~~go
reply, err := client.ConfirmOrder(ctx, request)
~~~

But the client and server may be on different machines. Between those two lines is a network call: the client selects a method, encodes a request, sends metadata and a message; the server receives it, finds a handler, runs application logic, and sends a response with a status. To read logs or handle errors correctly, follow each layer instead of treating this call like a function in the same process.

This article follows one unary RPC from the generated stub to the handler and trailers. It connects [TCP as a byte stream](/en/notes/network/tcp-service-byte-stream/), [HTTP/2 frames and streams](/en/notes/network/http2-framing-streams-and-flow-control/), [the boundary between HTTP APIs and RPC](/en/notes/network/api-communication/), and [Protobuf schemas and generated Go code](/en/notes/network/grpc-protobuf-schema-and-evolution/). The previous note explains why a timeout does not prove that a business operation never ran; here we locate status and metadata within the call lifecycle.

## A method looks local, but the call crosses several boundaries

Suppose Checkout calls Order to confirm order `ord-741`. Inside the Checkout process, Go code calls a method on a client stub. The stub gives the program a familiar method name and typed data; it does not turn the operation into a local call. The request still passes through the gRPC runtime, an HTTP/2 stream, the network, and a server-side handler.

The path looks like this:

~~~text
client application
  → generated client stub
  → gRPC client runtime
  → HTTP/2 stream
  → gRPC server runtime
  → method dispatcher
  → application handler
  → gRPC server runtime
  → HTTP/2 response and trailers
  → client runtime
  → client application
~~~

A call can fail at different points: the client cannot connect, a deadline expires, the server does not implement the method, authentication is rejected, the handler returns an error, or the response never reaches the client. Each layer knows only what it observed. The error returned to the client describes the client-side RPC result; it does not always tell us whether the database committed.

## The contract selects the server method

A `.proto` file defines services and methods. Here is a small example:

~~~protobuf
syntax = "proto3";

package shop.order.v1;

service OrderService {
  rpc ConfirmOrder(ConfirmOrderRequest) returns (ConfirmOrderResponse);
}

message ConfirmOrderRequest {
  string order_id = 1;
}

message ConfirmOrderResponse {
  bool confirmed = 1;
}
~~~

When Go code is generated, the plugin creates a client API for invoking the method and a server API for the application to implement. The gRPC runtime uses the fully qualified service and method names to route the call. With this contract, the HTTP/2 path is typically:

~~~text
/shop.order.v1.OrderService/ConfirmOrder
~~~

The client does not send SQL or call a Go function directly on the server machine. It sends a request for a method defined by the contract. The server must register an implementation of that service; the runtime reads the path and dispatches the request to the corresponding method. If the service or method is absent on the receiving server, the call may end with a status such as `UNIMPLEMENTED`. A generated Go method therefore still depends on the contract and server runtime at the other end.

## Follow a unary RPC over HTTP/2

A unary RPC has one request message and at most one response message. “One message” at the gRPC layer does not mean “one HTTP/2 `DATA` frame”: a message may span several frames, or a frame may carry multiple parts of the data. gRPC creates message boundaries; HTTP/2 supplies frames and streams for moving bytes.

| Step | What happens | Which layer makes the decision? |
| --- | --- | --- |
| 1. Call the stub | The application calls `ConfirmOrder(ctx, request)` and may supply a deadline, metadata, interceptors, and call options. | The client API starts an RPC with a specific name and data. |
| 2. Prepare the request | The stub/runtime encodes the Protobuf message and attaches call information to HTTP/2 headers. | Protobuf formats the payload; the gRPC runtime packages the call. |
| 3. Send the request | The client opens or reuses a connection, creates a stream, and sends `HEADERS` followed by `DATA`. | HTTP/2 manages streams and frames; TCP moves ordered bytes over a connection. |
| 4. Dispatch | The server runtime reads the path, creates a context for the handler, decodes the request, and invokes the registered implementation. | The gRPC runtime selects the method; the handler decides the business outcome. |
| 5. Run application logic | The handler authenticates the caller, checks the order state, and calls the needed service or database. | The application decides whether to confirm the order and which side effects to record. |
| 6. Finish the RPC | The server sends a response message if there is one, then the status and trailing metadata; an immediate error may use trailers-only. | The gRPC status describes the call result at the RPC boundary. |
| 7. Return to the client | The client runtime reads the response and trailers, then converts the status into a Go result or error. | The client application interprets the status and chooses what to do next. |

An HTTP/2 request commonly carries `:method` = `POST`, the method path, a gRPC content type, and possibly `grpc-timeout`. `DATA` frames then carry a length-prefixed message: one compression-flag byte, four big-endian length bytes, and the payload. A zero compression flag means the message is not compressed; if it is compressed, the runtime uses the declared encoding. This is the gRPC envelope; the payload inside it still uses the Protobuf wire format. See the [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md) and the note on [HTTP/2 frames, streams, and flow control](/en/notes/network/http2-framing-streams-and-flow-control/).

HTTP/2 frame boundaries do not have to match gRPC message boundaries. The receiver joins bytes from the stream until it has a complete envelope and can determine where the message ends. This is the same lesson as TCP: an application receives a byte stream and must not assume that one read corresponds to one request. The gRPC runtime handles frame and message reassembly; the handler receives a decoded Go value.

## Headers, messages, and trailers carry different information

In a typical response, the server sends initial headers, may send a response message in `DATA`, and finishes with HTTP/2 `HEADERS` containing gRPC trailers. A trailers-only response is also possible when the server rejects or ends a call before sending response headers or a message.

~~~text
Client                                      Server
  |--- HEADERS: method, timeout, metadata --->|
  |--- DATA: request message ---------------->|
  |                                           | runtime dispatches method
  |                                           | handler runs
  |<-- HEADERS: initial response metadata ----|
  |<-- DATA: response message ----------------|
  |<-- HEADERS: grpc-status + trailers -------|
~~~

These parts are not interchangeable:

| Part | When it is usually sent | Example information |
| --- | --- | --- |
| Request headers | Before the client’s first message | Method path, deadline, credentials, trace context |
| Response headers | Before the first response message | A server-generated request ID, processing version |
| Response message | After the handler creates a result and the runtime encodes it | Order status and data the caller needs |
| Trailers | When the server finishes the RPC | `grpc-status`, an error description, final metadata such as processing region |

Under the gRPC over HTTP/2 binding, the server must send the final status in trailers, including when the code is `OK`; an early error may use a trailers-only response. HTTP/2 field `:status` is typically 200 even if the RPC failed; the application must read `grpc-status` in the trailers to determine whether the call succeeded. `:status` = 200 does not mean that the handler accepted the request. The `grpc-status` value on the wire is a decimal number: 0 means `OK`, and 5 corresponds to `NOT_FOUND`. Other codes such as `UNAUTHENTICATED` or `UNAVAILABLE` describe different RPC outcomes.

If the connection resets before the client reads the trailers, the client has no final status sent by the server to rely on. The runtime may produce a status from the transport failure, but the application still cannot know for certain whether the handler started or committed a side effect. A response that is not a valid gRPC response may also make the runtime synthesize an error instead of receiving a gRPC status. Read status through the gRPC API; do not infer it from a normally closed socket or from an HTTP code alone.

## Metadata is a side channel for a call

Metadata is associated with an RPC but lives outside the Protobuf request and response messages. It commonly carries control or diagnostic information such as credentials, trace context, request IDs, or small policy values. gRPC transmits metadata through HTTP/2 headers and trailers.

Metadata keys are case-insensitive ASCII strings and must not begin with grpc-, which is reserved for gRPC. Values are usually text; binary metadata uses a key ending in `-bin`. A call can contain multiple values for the same key. Servers and clients may limit metadata size, so do not use it to carry a large payload that belongs in a message.

Metadata carries information across the RPC boundary, but it does not authenticate that information. A client can send `x-user-id: admin`; the server must not treat that value as a proven identity. Verify credentials, then derive the principal from the verification result. A trace ID helps connect logs and spans, but does not prove that a request is trusted, ran exactly once, or committed. For credentials, use TLS and an appropriate credential/interceptor mechanism; never write raw tokens to logs.

## Send and read metadata in Go

The client can add outgoing metadata with `google.golang.org/grpc/metadata`; the server reads incoming metadata from its handler context. These are two sides of one RPC, not sequential operations on a single `ctx`. Imports and surrounding declarations are omitted:

~~~go
// Client side.
clientCtx = metadata.AppendToOutgoingContext(
    clientCtx,
    "x-trace-id", traceID,
    "authorization", "Bearer "+token,
)

// Server side: the handler receives serverCtx from the incoming RPC.
incoming, hasMetadata := metadata.FromIncomingContext(serverCtx)
if !hasMetadata {
    // If metadata is optional, continue with an empty metadata map.
}
traceIDs := incoming.Get("x-trace-id")
if len(traceIDs) == 0 {
    // Whether the key may be absent depends on the application contract.
}
if len(traceIDs) > 1 {
    // Reject or select a value according to the application contract.
}
~~~

This server fragment shows how to retrieve metadata and inspect an input. Token authentication must actually verify the credential; checking only whether an `authorization` key exists is not enough. In production code, do not report a missing trace ID as `UNAUTHENTICATED` if the trace ID is not a credential. Choose the status according to the meaning of the error and the API contract. The example separates two tasks: inspect metadata according to its contract, and verify identity through an authentication mechanism. The bearer token in the snippet only illustrates call metadata; in a real application, send credentials over TLS with an appropriate credentials mechanism instead of managing tokens casually in application code.

`metadata.FromIncomingContext` returns metadata and a boolean that reports whether any metadata is attached to the context; it does not say whether the `x-trace-id` key exists. `Get` returns a slice, which may be empty when the key is absent. Check both metadata presence and each value according to the application contract.

In gRPC-Go, `metadata.AppendToOutgoingContext` adds key/value pairs to the outgoing context, and `metadata.FromIncomingContext` retrieves metadata on the server. For a unary RPC, the client can use `grpc.Header(&headers)` and `grpc.Trailer(&trailers)` to receive the two response metadata groups. The server uses `grpc.SetHeader` to set initial response headers and `grpc.SetTrailer` to add final metadata. Headers are usually sent when the runtime sends its first response or when the server flushes them explicitly; trailers are sent when the RPC ends. If the client needs a header before the first message, the server can send it explicitly. These APIs provide a side channel; they do not change business data in the Protobuf message.

Do not split a required piece of data between Protobuf and metadata if the handler cannot interpret the contract clearly. For example, `order_id`, which identifies the order, belongs in the request message; a trace ID fits better in metadata. This keeps the schema understandable and lets logging or interceptors carry call-wide information without changing every message.

## Status describes the call, not the business record

gRPC returns a status for every RPC. The server application may choose a status for a business error; the library may also create some statuses for gRPC or transport errors. Thus an error returned by a Go client usually carries a status code, but not every code has the same cause or retry behavior.

In Go, `status.Code(err)` extracts the gRPC code so the client can branch according to its contract. It returns UNKNOWN when an error does not carry a recognized gRPC status; do not turn every error into the same retry. Assume log is imported and err came from the client stub. This fragment logs only the code for classification and avoids logging a message that may contain sensitive data:

~~~go
if err != nil {
    code := status.Code(err)
    log.Printf("ConfirmOrder RPC failed: %v", code)
}
~~~

| Some common statuses | A useful interpretation | Ask before retrying |
| --- | --- | --- |
| `INVALID_ARGUMENT` | The request does not satisfy the input contract | Has the client corrected the data? |
| `NOT_FOUND` | The requested entity does not exist or is intentionally hidden | Is the ID and tenant correct? |
| `UNAUTHENTICATED` | Credentials are missing or invalid | Which valid credentials should the client obtain? |
| `PERMISSION_DENIED` | The caller is known but not allowed to perform the action | Has the caller’s `authorization` changed? |
| `FAILED_PRECONDITION` | The current state does not allow the operation | Has the condition been corrected? |
| `UNAVAILABLE` | The service or dependency is currently unavailable | Is this call safe to retry, and with what backoff? |
| `DEADLINE_EXCEEDED` | The time allowed for the RPC has expired | Could the side effect have happened before the deadline? |
| `INTERNAL` | An unexpected internal failure occurred | Should we inspect logs/correlation and the operation’s state? |

Do not select a status merely because its name sounds close. For example, a resource shortage should not be reported as `PERMISSION_DENIED`; `UNAVAILABLE` may suggest retrying later, but it does not make retrying a write safe. The [official status table](https://grpc.io/docs/guides/status-codes/) distinguishes `FAILED_PRECONDITION`, `ABORTED`, and `UNAVAILABLE` according to the condition and the level at which a caller should retry. If retry is needed, combine status with a deadline, backoff, and an idempotency contract. The note on [API and RPC communication](/en/notes/network/api-communication/) goes deeper into attempts, operations, and committed outcomes.

## Trace one ConfirmOrder call through its trailers

Suppose a client wants to confirm order `ord-741`. It sets an 800 ms deadline and sends metadata containing trace ID `trace-91`. The server treats `authorization` as an identity only after verifying the credential. The handler checks that the order is pending.

| Time | Event | What the client/server knows |
| --- | --- | --- |
| 0 ms | The client calls the generated `ConfirmOrder` method with a request containing `ord-741`. | The client knows it started an RPC; the method name alone does not say whether an operation will commit. |
| 10 ms | The runtime creates an HTTP/2 stream and sends `HEADERS` with the path /shop.order.v1.`OrderService`/`ConfirmOrder`, deadline, and metadata; `DATA` carries the Protobuf request. | HTTP/2 identifies the stream; metadata and the message are separate parts. |
| 35 ms | The server runtime receives headers and the request, looks up the path among registered services, decodes the message, and calls the handler. | The runtime dispatched the method; the handler has just started business checks. |
| 120 ms | The handler authenticates the caller, checks that the order is pending, writes confirmed in a transaction, and commits. | Under this example’s database and transaction assumptions, the business effect is durable. |
| 150 ms | The handler creates a confirmed=true response. The runtime sends response headers, `DATA`, and trailers with `grpc-status=0`. | The server has finished successfully; the client can receive the result when the stream completes. |
| 180 ms | The client reads the response and trailers; the Go method returns a response with `err=nil`. | The client knows the RPC succeeded according to its status and has the response. |

This is the success path. Steps 150–180 do not perform the commit; it happened at step 120. If the client reads `grpc-status=0`, it knows the RPC completed successfully under its contract. To learn the order’s state later, the system still needs to read the business data source or provide an appropriate query API.

### Change one condition: the response arrives after the deadline

Keep the request, permissions, handler, and transaction the same; change only the network condition: after the server commits at 120 ms, the response is delayed beyond the client’s 800 ms deadline. The server and client may reach different conclusions: the server completes the handler and sends `OK`, while the client deadline expires before it receives the response/trailers and returns `DEADLINE_EXCEEDED`. If the trailers never reach the client, it does not observe the `grpc-status=0` the server sent or intended to send.

| What is observed | Result |
| --- | --- |
| Database/server | The order has been committed as confirmed. |
| Server-side RPC | The handler may complete successfully and the runtime may send status `OK`. |
| Client-side call | Its local deadline has expired; the application receives `DEADLINE_EXCEEDED`. |
| Safe conclusion | The client cannot infer that the order was not confirmed from its error alone. |

gRPC lets the client and server make local determinations at each end; those conclusions can differ when a response is delayed. Cancelling an RPC stops further work only where the application/runtime can still stop it; it does not roll back data already committed. Nor does every handler stop immediately when its context is cancelled: application code must check `ctx.Done()` and pass the context to dependencies that support cancellation. If a write must be retried, use an operation ID/idempotency key defined by the contract; do not create a new key just to retry. The note on [gRPC and the boundary between transport ACKs and business outcomes](/en/notes/network/api-communication/) has a longer trace of retrying after an uncertain outcome.

## Metadata is not a place to hide the business result

Metadata can carry a request ID, trace context, credentials, or small operational details. It is not the right place for the main result, such as confirmed=true, the number of rows written, or a list of rejected items. Put those values in the response message so they are explicit, typed, present in the schema, and available for compatibility checks.

Trailers can add diagnostics such as the processing region or a correlation value. But the client may not receive them if the connection breaks; do not put a required business condition in a trailer and interpret its absence as “it did not happen.” Metadata can also come from an untrusted client. Authentication and `authorization` must rely on verified credentials and server policy, not an arbitrary header.

Metadata also consumes HTTP/2 header-list space. A client, proxy, or server may limit large or numerous values. Avoid sending long bearer tokens, large JSON, or arbitrary binary data through metadata. Binary metadata uses a `-bin` suffix; the runtime handles the necessary HTTP/2 representation. Business payloads belong in messages; metadata should contain only call attributes that are actually needed.

## Can a normally completed transport carry an error status?

Yes. A server can complete an HTTP/2 response with HTTP status 200 and then place `grpc-status=5`, corresponding to the application code `NOT_FOUND` in the trailers. The HTTP/2 stream ends according to the protocol, but the gRPC application receives a failed RPC. The HTTP layer describes the HTTP response; `grpc-status` describes the RPC result.

| Observation | What it establishes | What it does not establish |
| --- | --- | --- |
| HTTP/2 response has `:status` 200 | The HTTP response uses status 200 | The RPC succeeded |
| Trailers have `grpc-status=0` and the client receives the response | The RPC ended `OK` at the client | Every effect outside the RPC will remain durable forever |
| Trailers have a nonzero `grpc-status` | The RPC ended with the corresponding error | No side effect happened before the status |
| The connection closes before trailers reach the client | The client did not receive the server’s final status | The handler definitely never ran |

In short, **the transport can end normally while the RPC status reports an error**. Conversely, the connection can fail before the final status arrives, leaving the outcome unknown. Keep `:status`, gRPC trailers, Go error, and business state distinct.

## Check the call and its outcome

A client calls a unary RPC and reads HTTP/2 `:status=200`. In the trailers it receives `grpc-status=7` (`PERMISSION_DENIED`). The handler wrote an audit record before discovering that the caller was not allowed to confirm the order.

1. Did the RPC succeed or fail according to gRPC?
2. Can we conclude that the audit record does not exist?
3. Can the client treat metadata `x-user-id: admin` as proof of permission?

**Answer.** The RPC failed according to gRPC because `grpc-status=7`, even though the HTTP status is 200 and the stream ended normally. We cannot conclude that the audit record is absent: the handler wrote it before returning the error, and a status does not roll back side effects. The caller-provided `x-user-id` header does not prove identity; the server must verify credentials, then decide authorization and the order of writes. If the side effect depends on permission, check permissions before committing that change.

## Further reading

- [gRPC Core Concepts: unary and streaming RPC lifecycle](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)
- [Metadata guide](https://grpc.io/docs/guides/metadata/)
- [Status codes](https://grpc.io/docs/guides/status-codes/)
- [Go metadata package](https://pkg.go.dev/google.golang.org/grpc/metadata)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status)
- [Authentication guide](https://grpc.io/docs/guides/auth/)


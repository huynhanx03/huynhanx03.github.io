---
title: "Observability and debugging for gRPC"
category: "Network"
tags: ["grpc", "observability", "tracing", "metrics", "performance"]
description: "Read latency, traces, metrics, and payloads at the right boundaries to find slow RPCs; distinguish client, server, and handler time, then measure performance under a real workload."
updated: 2026-11-28
translationKey: "network/grpc-observability-debugging-and-performance"
---

A service calls `GetOrder` on the Order service. The user waits 530 ms and receives a result. That number tells us the operation is slow, but it does not show how much time was spent in the client, a proxy, the server queue, the handler, or the database.

We need to connect three views. A **metric** tells us how many requests show a behavior and how their latency is distributed. A **trace** follows one request across services and dependencies. A **log** records events that the code deliberately emits. With gRPC, we also need to ask where each measurement begins and ends. A client RPC, server transport call, and handler function do not measure the same interval.

This note focuses on observation and diagnosis specific to gRPC RPCs. General Go concepts for [logs, traces, and metrics](/en/notes/go/logging-tracing-metrics-in-go/) have their own note; here we use them to find a slow RPC, inspect message size, and understand what a gRPC benchmark actually measures.

## An RPC latency is a symptom, not a diagnosis

Suppose a dashboard shows p95 for `orders.v1.OrderService/GetOrder` rising from 90 ms to 520 ms. We know that most requests in the selected group are slower than before. We do not yet know where one particular request spent its time, and we do not know that the handler ran for 520 ms.

The time visible to an application can contain several intervals: the client waits for a subchannel to be selected, sends the request, the network and proxy forward it, the server receives and decodes the message, waits to be scheduled, runs the handler and its dependencies, then encodes and sends the response. For a sequential unary RPC, we can roughly think of these intervals as adding up. With streaming, steps can overlap message by message, so we cannot add every interval as if the whole stream were one sequential call.

Start by identifying which measurement is rising: client latency, server call duration, handler duration, queue wait, or a dependency span. Only then form a hypothesis about the cause.

## Identify the boundary of each measurement

A **span** has a start time, an end time, and an operation it represents. A client span usually describes an outgoing call from the client application until the call completes according to that instrumentation. A server span describes the RPC on the server side according to the library’s boundaries. If the application measures its own handler, that span wraps business code after the handler starts.

These boundaries differ. A client span may include path selection, connection waiting, proxy time, and the response returning to the client. A server call span may start before the handler runs and end after the response is sent. A handler span usually excludes time before the application enters the handler. Therefore, a gap between two spans does not prove that the gap is “network latency.” It can include queuing, proxying, decoding, instrumentation, encoding, or different measurement boundaries.

Before comparing two values, write down the operation, measurement side, start and end events, and whether retries are included. Otherwise, we may compare a broad measurement with a narrow one and misidentify where time was spent.

## A trace connects one call across the client, server, and dependencies

A trace lets us follow one RPC through related spans. The application must pass the request context into the gRPC client; client instrumentation records an outgoing-call span and propagates trace context through metadata; server instrumentation reads that context and creates the server-side span. If the server calls a database or another service with the same context, those spans continue the tree.

Figure 9.2 in the book illustrates RPC tags but uses older names and presents `span.kind` as a key/value pair. Under the current gRPC semantic conventions, a span uses `rpc.system.name = "grpc"`, the method name is in `rpc.method`, and `CLIENT` or `SERVER` is the span’s **kind**, not an ordinary attribute. Instrumentation commonly adds `rpc.status_code` to classify the result. When reading traces from systems on different versions, check the convention and instrumentation version instead of assuming the figure’s names are still current. The [OpenTelemetry gRPC semantic conventions](https://opentelemetry.io/docs/specs/semconv/rpc/grpc/) list these fields and span kinds.

```text
Order API request
└─ gRPC client: GetOrder
   └─ gRPC server: GetOrder
      ├─ Order handler
      └─ Database query
```

This tree shows relationships recorded by instrumentation. It does not guarantee that every line of code has a span. An uninstrumented block will not appear; replacing the context with a new one can break parent-child relationships; an exporter or collector failure can also keep spans from reaching the backend. A missing span does not prove that the request never ran.

When adding a manual span, put it around an operation an operator needs to distinguish: waiting for a slot, calling a provider, querying a database, or transforming a large payload. Do not create a span for every line of code unless it answers a useful question. The Go tracing note explains sampling and context propagation; this note applies them at RPC boundaries.

## Client duration and server duration answer different questions

gRPC defines measurements with different boundaries. In the gRPC-Go OpenTelemetry metrics set, `grpc.client.call.duration` aims to measure the time gRPC takes to complete a call from the application’s perspective; `grpc.client.attempt.duration` measures an individual attempt and includes subchannel-picking time; `grpc.server.call.duration` measures a call from the server transport’s perspective. Metric names and availability depend on the instrumentation package and version, so verify the documentation for the pinned version.

| Measurement | Viewpoint | Useful question |
| --- | --- | --- |
| Client call duration | The complete call observed by the client application | How long did the caller wait for the call to finish? |
| Client attempt duration | One specific attempt, including subchannel selection | How long did one attempt take, and were there other attempts? |
| Server call duration | Server transport | How long did the server take to receive the call and finish its response? |
| Handler span | Application code after the handler starts | How long did the measured business logic take? |

If the client takes 530 ms and the server call takes 420 ms, the remaining 110 ms is not automatically network latency. It might include time before the server received the request, proxy queueing, time after server completion, or different instrumentation boundaries. Use traces and spans at the relevant points to break down the question.

## A queue can form before the handler

gRPC runs over HTTP/2, where one connection carries multiple streams but has a concurrency limit. When active streams reach that limit, a new call may wait on the client before it is sent. After the server receives an RPC, it may also wait for an admission limit, semaphore, worker, goroutine scheduling, or a database connection before the handler can proceed.

A long server span with a short handler span is a useful clue, but it does not distinguish scheduler delay from an admission queue or decode time. Add narrower measurements at the application boundary: semaphore wait duration, number of waiting requests, database connection wait, busy worker count, and queue depth. Each metric must measure the right operation; active requests and waiting requests are not the same quantity.

Do not create many `ClientConn` objects as soon as latency rises. First confirm whether the wait occurs on the client, server, or dependency; channel pooling costs memory, connections, and configuration, and the right fix depends on the workload and library limits. A long-lived stream can hold a slot and remains attached to one backend until it finishes; see [streaming and backpressure](/en/notes/network/grpc-streaming-and-backpressure/) and [channels, resolution, and load balancing](/en/notes/network/grpc-channels-resolution-and-load-balancing/).

## Metrics show how broad the behavior is

A trace follows one request; a histogram shows a distribution across many requests. For each RPC method, track call count, latency histogram, status code, and message size on the client and server when the instrumentation supports it. From the appropriate histograms, we can derive request rate, error rate, and percentiles over a time window.

A **mean** can hide a group of very slow requests. If 99 requests take 20 ms and one request takes 2 seconds, the mean rises but does not clearly describe either the nearly always-fast experience or the very slow tail. p50 describes the midpoint; p95 and p99 describe the tail. Record the window, method, status, and traffic group being aggregated.

Use metrics to detect scope, not to find one particular order. Useful attributes are often declared methods, a bounded set of targets/services, and status codes. Do not add `order_id`, `user_id`, trace IDs, or arbitrary values as labels: each new value can create another time series and raise memory, storage, and query costs. Use a trace or a log with an appropriate data policy to find an individual operation.

## Distinguish one call from multiple attempts

One logical call can contain multiple attempts when a retry policy allows them. A per-call metric answers how long the caller waited for the whole operation; a per-attempt metric shows how long each send took. If we inspect only the successful final attempt, we can miss earlier failures and backoff. If we inspect only call duration, we do not know how many attempts it contained.

For example, a call starts at 0 ms, the first attempt fails at 100 ms, the client waits through an 80 ms backoff, and the second attempt succeeds after 250 ms. Call duration is about 430 ms; the successful attempt takes 250 ms. The difference of 180 ms comes from the earlier attempt and the interval between attempts. Exact boundaries depend on instrumentation, but per-call and per-attempt remain different questions.

Compare these measurements with [gRPC deadlines, cancellation, and retries](/en/notes/network/grpc-deadlines-cancellation-and-retries/). Retries can increase load on a server and make a call look slow even when its final attempt is fast; track statuses, attempt count, and deadline together. Do not treat retries as free or infer that a write did not commit from a client timeout.

## Attach instrumentation at the Go gRPC boundary

Install instrumentation where the client and server are created, alongside the service’s providers and exporters. The following is a configuration fragment: providers, TLS credentials, and the propagator are created at the composition root; imports and shutdown are omitted to focus on where the handlers are attached.

```go
clientHandler := otelgrpc.NewClientHandler(
    otelgrpc.WithTracerProvider(tracerProvider),
    otelgrpc.WithMeterProvider(meterProvider),
    otelgrpc.WithPropagators(propagators),
)

conn, err := grpc.NewClient(
    target,
    grpc.WithTransportCredentials(credentials),
    grpc.WithStatsHandler(clientHandler),
)
if err != nil {
    return err
}

serverHandler := otelgrpc.NewServerHandler(
    otelgrpc.WithTracerProvider(tracerProvider),
    otelgrpc.WithMeterProvider(meterProvider),
    otelgrpc.WithPropagators(propagators),
)
server := grpc.NewServer(grpc.StatsHandler(serverHandler))
```

The client handler creates telemetry around outgoing RPCs; the server handler does the same for incoming calls. The propagator connects trace context across process boundaries. `google.golang.org/grpc/stats/opentelemetry` is the metrics instrumentation provided by gRPC-Go; it does not by itself replace span creation and trace-context propagation. The OpenTelemetry contrib `otelgrpc` handler can instrument traces and metrics. Choose clearly which component emits each signal; if both metrics paths are enabled, check for overlapping instruments so they are not recorded or counted twice. Supported APIs and metrics still depend on the pinned versions.

Attaching a handler is not enough if the `MeterProvider` or `TracerProvider` is not connected to an SDK/exporter. The API may run while no data is exported to the place where you need to inspect it. Initialize once at startup, attach resources such as service name/version/environment, flush with a bounded shutdown period, and verify that both client and server emit signals. The provider on pp.180–181 of the book also attaches a service, environment, and `ID`; a resource should describe a stable service or instance, while an ID for an individual request belongs on a span or log under the data policy. The [Go observability note](/en/notes/go/logging-tracing-metrics-in-go/) explains this boundary and the current OpenTelemetry attribute names; the note on [configuration, startup, and dependency wiring](/en/notes/go/config-startup-wiring-and-cleanup/) covers component lifetimes at the composition root.

## Choose attributes that aggregate safely

A `grpc.client.call.duration` metric can carry a method, target, and status. These fields help compare `GetOrder` with `CreateOrder`, but the target must remain bounded and the method should not be replaced with arbitrary caller-provided text. gRPC-Go warns that allowing too many arbitrary method names can raise cardinality and hurt memory or performance.

A trace may carry more attributes than a metric because it is often sampled and queried for an operation, but it still passes through exporters, collectors, and storage. Record only fields needed for diagnosis; do not put tokens, personal data, or sensitive request content in a span. Metrics, traces, and logs all need data policies, but cardinality has different consequences for each signal.

## Payload size affects transport and processing

Protocol Buffers encode a message as bytes; gRPC frames the message and sends it over HTTP/2. A large payload consumes CPU to serialize and deserialize, may consume CPU to compress and decompress, requires memory to hold request and response data, and uses bandwidth. If the client sends many messages on a stream, inspect total bytes and send rate, not just the size of one message.

In gRPC-Go stats, `Length` is the uncompressed payload size and excludes framing; `CompressedLength` is the compressed payload size and still excludes framing; `WireLength` includes the compressed payload and gRPC framing but not HTTP/2 framing. These values answer different questions: application data volume, compression effectiveness, or bytes at the gRPC framing boundary. They do not necessarily equal bytes on the network because HTTP/2 frames/headers, TLS records, and TCP/IP add overhead.

Compression can reduce bytes but use more CPU, and already-compressed data may shrink little. Measure a representative workload before enabling compression for every method. If users need a very large result set, pagination or bounded streaming chunks may fit better than one enormous message; consider memory, stream lifetime, ordering, backpressure, and recovery after stream failure.

## Message limits and flow control protect different resources

A message-size limit is a threshold for accepting one message. HTTP/2 flow control limits data in flight on a connection or stream according to receiver credit. A message limit does not regulate the rate of an entire stream; flow control does not make one large message smaller or guarantee that the handler has enough memory to retain many messages.

In current gRPC-Go documentation, the default receive-message limit is 4 MiB on both client and server; the default send limit is much larger, commonly up to `math.MaxInt32`. The API allows separate configuration with `MaxCallRecvMsgSize`, `MaxCallSendMsgSize`, `MaxRecvMsgSize`, and `MaxSendMsgSize`. These are version-specific implementation details, not a general gRPC protocol limit or a limit shared by every language.

Raising a receive limit lets a peer ask the service to decode and retain a larger message. Base limits on the contract, memory budget, concurrent call count, and caller permissions. Set explicit thresholds on both sides of the exchange, observe oversize errors, and measure message-size distributions. With streaming, flow control, an application queue, and the message limit are still separate things to inspect; see [flow control and backpressure](/en/notes/network/grpc-streaming-and-backpressure/).

## A benchmark is meaningful only for its measured workload

A benchmark number answers a question about the configuration that produced it. Results change with payload, unary versus streaming RPCs, client count, channel count, concurrent requests, TLS, compression, hardware, network, gRPC/Protobuf version, and whether the client or server becomes saturated first.

Before comparing two versions, fix the traffic generator and document these conditions. Warm up connections and the runtime; measure median and tail latency, throughput, and errors; inspect CPU, memory, network, and queues to see what limits the benchmark. Run long enough to reach steady state and repeat the measurement. Do not use a tiny-payload benchmark to predict large-message performance or a single-client test to claim scalability.

The official gRPC benchmark separates scenarios such as latency when one client sends sequentially, QPS with multiple channels and concurrent requests, and throughput per server core. That separation shows why “how fast is gRPC?” is not specific enough. Measure your system’s workload before choosing streaming, channel pools, compression, or a larger message limit.

## Trace one RPC slowed by a server queue

Suppose the client calls `GetOrder(ord-742)` and records 530 ms. The timeline below is new illustrative data used to follow the mechanism; it is not a benchmark or a default gRPC measurement.

| Time | Observation | Duration |
| --- | --- | ---: |
| 0 ms | Client starts the call | — |
| 80 ms | Server transport receives the request; server call span starts | 80 ms from client start |
| 220 ms | Handler begins after an admission queue | 140 ms from server receipt |
| 300 ms | Database query completes | 80 ms in the handler |
| 420 ms | Handler completes | 200 ms total |
| 500 ms | Server call ends after encoding/sending | 420 ms from server receipt |
| 530 ms | Client receives the result and the call ends | 530 ms total |

The trace shows a 200 ms handler span, including an 80 ms database span. The server call lasts 420 ms. The 140 ms between server receipt and handler start suggests a wait before the handler, but does not reveal whether it is a semaphore, worker, scheduler, or middleware. A queue-wait metric placed at the admission boundary shows 125 ms inside that queue; investigate the remaining time at the right measurement point.

The client call is 110 ms longer than the server call. That interval can include client path selection/send, the proxy, response travel, and measurement-boundary differences. We do not label all of it network latency. If the admission wait is reduced and other intervals stay the same, the call may fall by about the removed queue time; confirm with the next trace and histogram instead of inferring from one request.

## Change one condition: remove the admission queue

Keep the client, payload, database, and handler the same. Change one condition: the service previously waited 125 ms for an admission slot, but after a concurrency/worker-limit change the measured wait is close to zero.

If the other intervals stay unchanged, server call and client call should fall by roughly 125 ms. The database query still takes 80 ms; the handler still needs the remaining time; an error remains if the real bottleneck is the database. If latency does not fall after queue wait falls, inspect other spans, CPU, locks, retries, payload decoding, or proxy time. Changing one condition tests a causal hypothesis better than adding channels or threads and watching one aggregate number.

Higher concurrency does not always mean lower latency. More simultaneous requests can increase contention for CPU, locks, or database connections. Measure queue wait together with active request count, dependency resources, and tail latency before and after the change.

## Check your understanding: is client latency the handler duration?

The client measures a call at 480 ms. The server call metric reports 360 ms, the handler span is 190 ms, and a database span accounts for 150 ms. Can we say the handler ran for 480 ms?

**Answer:** No. The 480 ms is the full call observed by the client according to its instrumentation boundary. The 360 ms is the call on the server transport; 190 ms is the measured handler code; and 150 ms is the database child span. The gaps between these measurements may occur during client selection, proxying, waiting before the handler, the response, encoding/decoding, or instrumentation boundaries. Add spans or metrics at the queue and point of interest; do not attribute the whole gap to the network or handler.

## Book source and scope

Chapter 9 of *gRPC Microservices in Go*, PDF pp.170–191, presents traces/spans across services, metrics and percentiles, node/cluster logs, OpenTelemetry instrumentation, monitoring interfaces, trace waterfalls, and ways to query logs by Trace ID. This note retains the RPC-specific mechanisms: client/server boundaries, client call versus attempt, Go instrumentation, payload measurement, message limits, queueing, and benchmarking.

General explanations of trace, metric, and log semantics, sampling, context propagation, cardinality, log collection pipelines, and sensitive data are covered in the [Go observability note](/en/notes/go/logging-tracing-metrics-in-go/), so this note only connects them to gRPC. The book’s `logrus` examples, OpenCensus APIs, Jaeger/Prometheus/Elasticsearch/Kibana versions, ports, Helm charts, and Kubernetes setup are snapshots from its publication period. This note keeps the roles of those layers and checks current APIs instead of copying old deployment commands.

## References

- [gRPC OpenTelemetry Metrics](https://grpc.io/docs/guides/opentelemetry-metrics/)
- [gRPC Performance Best Practices](https://grpc.io/docs/guides/performance/)
- [gRPC Compression](https://grpc.io/docs/guides/compression/)
- [gRPC Flow Control](https://grpc.io/docs/guides/flow-control/)
- [gRPC Benchmarking](https://grpc.io/docs/guides/benchmarking/)
- [gRPC-Go OpenTelemetry instrumentation](https://pkg.go.dev/google.golang.org/grpc/stats/opentelemetry)
- [gRPC-Go stats package](https://pkg.go.dev/google.golang.org/grpc/stats)
- [OpenTelemetry gRPC instrumentation for Go](https://pkg.go.dev/go.opentelemetry.io/contrib/instrumentation/google.golang.org/grpc/otelgrpc)
- [OpenTelemetry Collector architecture](https://opentelemetry.io/docs/collector/architecture/)
- [OpenTelemetry Resource model](https://opentelemetry.io/docs/specs/otel/resource/)
- [gRPC-Go message-size options](https://pkg.go.dev/google.golang.org/grpc)
- [OpenTelemetry RPC metric conventions](https://opentelemetry.io/docs/specs/semconv/rpc/rpc-metrics/)
- [OpenTelemetry gRPC semantic conventions](https://opentelemetry.io/docs/specs/semconv/rpc/grpc/)
- [Protobuf Encoding](https://protobuf.dev/programming-guides/encoding/)
- [gRPC HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)

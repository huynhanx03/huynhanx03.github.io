---
title: "Connecting logs, traces, and metrics to Go behavior"
category: "Go"
tags: ["golang", "observability", "logging", "tracing", "metrics"]
description: "Follow one request through logs, traces, and metrics to see what each signal can answer, how context connects them, and why cardinality and sensitive data need limits."
updated: 2026-11-09
translationKey: "go/logging-tracing-metrics-in-go"
---

A request that creates an order passes through a Go handler, queries a database, and calls a payment provider. The customer says the request was slow, but the number “158 ms” alone does not show where the time went. A single error log also cannot tell us whether this was an isolated request or part of a wider problem.

We need evidence from different views of the work. A log records an event; a trace shows how operations relate; a metric shows how a measurement changes across many requests. Each carries different information, so none can replace the other two.

The Go snippets below are illustrative fragments, not standalone files. Components such as `tracer`, providers, clients, instruments, and imports are assumed to be initialized at the composition root.

## One incident needs three kinds of answers

Suppose a customer reports that checkout is slow. We can ask three separate questions:

| Question | Useful signal | What the signal does not prove by itself |
| --- | --- | --- |
| Did the error rate or latency rise in the last five minutes? | A time-aggregated metric | Which steps one particular request took |
| Where did request `ord-742` spend its time? | Its trace and spans | Why the business logic rejected a payment |
| What result did the application receive from the payment provider? | A suitably contextualized event log | Whether the whole service is slow or only one request |

We often call the ability to answer questions we did not know to ask in advance **observability**. That does not mean emitting all three signal types automatically explains every failure. An answer is only as reliable as the events the code records, the boundaries we instrument, and the pipeline that stores the data. Missing evidence must not be mistaken for evidence that nothing happened.

A log, trace, or metric also does not replace authoritative business data. If we need to know whether a payment was accepted and recorded, we must check the provider result or the business record under the system’s contract. Telemetry helps us find the path to that evidence; it is not the transaction ledger.

## A trace connects spans into one request journey

A **trace** represents the journey of an operation, often a request, across components. Each unit of work is recorded as a **span**: an operation name, start and end times, parent–child relationships, status, and relevant attributes. The Trace ID identifies a trace; a Span ID identifies a span within it.

For example, `POST /orders/{id}` may create a handler span. When the handler calls the database, database instrumentation can create a child span. When it calls a payment service, the client span records that call. If the other service receives the trace context, its server span becomes a descendant in the same trace. The parent–child graph shows the causal relationships that instrumentation recorded.

A span’s duration is the elapsed interval measured around an operation, not the sum of CPU time used by every goroutine inside it. Child spans can overlap when work runs concurrently. A parent span often contains its children’s intervals, but we should not add all child durations as if they happened sequentially; that can count the same waiting time more than once.

A trace is not an automatic record of every function. If a code path or library has no instrumentation, the trace may show a gap. Choose instrumentation at useful boundaries: a handler, database query, RPC, or business operation that needs diagnosis. Creating a span for every tiny function can make a trace larger without answering another question.

OpenTelemetry defines a span as an operation with timing, a parent, attributes, events, and status; instrumentation libraries can create spans for common frameworks and clients. See the [OpenTelemetry Go instrumentation guide](https://opentelemetry.io/docs/languages/go/instrumentation/) for the current API.

## Context carries trace relationships through calls

Within a Go process, the current span is attached to `context.Context`. `tracer.Start(ctx, ...)` returns a new context containing the child span. Code below it must receive that context and pass it to the next operation:

~~~go
ctx, span := tracer.Start(ctx, "payment.authorize")
defer span.End()

err := paymentClient.Authorize(ctx, request)
if err != nil {
	span.RecordError(err)
	span.SetStatus(codes.Error, "payment authorization failed")
	return fmt.Errorf("authorize payment: %w", err)
}
~~~

This snippet assumes `tracer` has been configured and `paymentClient` accepts a context. `RecordError` records an error on the span but does not automatically change its status to `Error`; if the error means the operation failed, the code must set status according to its policy. If a payment rejection is an expected business outcome rather than an operation failure, record the appropriate outcome instead of automatically marking the span as failed. The client instrumentation API depends on the library in use.

Context connects a trace only inside a process. When a request crosses the network, a propagator encodes the necessary context into a carrier such as RPC metadata or an HTTP header; instrumentation on the receiving side reads the carrier to restore the parent context. If middleware or a client does not inject or extract it, the other service may create an independent trace instead of a child span. The [Go context note](/en/notes/go/context/) explains context lifetime; [OpenTelemetry context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) explains the process boundary.

Passing `ctx` also preserves an operation’s deadline and cancellation. Creating `context.Background()` in the middle of a call chain merely to get a “new context” can cut both the trace relationship and the operation’s lifetime signals. If work truly has a different lifetime, create that boundary intentionally and make it explicit.

## Span names and attributes should answer a question

A span name should describe a stable, meaningful operation, such as `payment.authorize` or `orders.load`. A name like `authorize-order-742` mixes request-specific data into the operation name and makes it harder to group requests of the same kind.

Span attributes add context for filtering or understanding an operation: service, operation, outcome category, database type, or an appropriate status code. Prefer names from semantic conventions supported across the instrumentation in use. Add only details that help diagnosis; a complete SQL query containing user values can expose data and increase storage costs.

An event is useful for a timestamped milestone during a span, such as “started waiting for lock” or “received cancellation.” An attribute is useful for a property describing the operation, such as payment method category or a normalized endpoint. Repeating a dense sequence of data as span events can bloat traces; choose milestones that help distinguish causes.

## Metrics summarize many requests

A metric is a typed measurement aggregated over time and attributes. A counter can count requests or errors. A histogram records the distribution of a value such as processing duration. Unlike a trace, a typical metric does not retain the identity and order of every request; it helps reveal a trend across a population.

~~~go
requestCount.Add(ctx, 1, metric.WithAttributes(
	attribute.String("http.route", "POST /orders/{id}"),
	attribute.String("outcome", "success"),
))

requestDuration.Record(ctx, elapsed.Seconds(), metric.WithAttributes(
	attribute.String("http.route", "POST /orders/{id}"),
	attribute.String("outcome", "success"),
))
~~~

Here `requestCount` is a counter and `requestDuration` is an initialized histogram; the example omits SDK setup and imports to focus on recording measurements. Each request should be counted exactly once with one final outcome; the failure branch records a finite group such as `error` instead of skipping the measurement or recording twice. If middleware already measures the same operation, do not record a duplicate metric with the same meaning unless that is intentional.

Duration metrics should retain enough of the distribution to show the tail. An average can hide a group of very slow requests: 99 requests take 1 ms and one takes 4,000 ms, for an average close to 41 ms, although one customer still waited four seconds. A percentile such as p95 or p99 asks for a value below which most observations fall; the exact calculation or estimate depends on how the histogram is stored and on the backend.

The example on p.156 of *gRPC Microservices in Go* contains an arithmetic error worth catching: 1,000 requests at 1 ms and 10 requests at 4,000 ms add up to 41,000 ms; divided by 1,010 requests, the mean is about 40.6 ms, not the printed 5 ms. The point about tail latency still stands: the mean does not tell us that one request waited four seconds.

The same chapter uses the small sample `10, 22, 2, 3, 9, 1, 87, 11, 7, 4` to illustrate p80. Under the nearest-rank method, sorting gives `1, 2, 3, 4, 7, 9, 10, 11, 22, 87`; position `ceil(0.8 × 10) = 8` yields 11 ms. Another interpolation convention can produce a different value, so state the method. Ten observations teach the calculation but cannot establish a stable tail latency. With a Prometheus histogram, calculate the percentile from buckets aggregated over the same window; do not average each replica’s p95 to derive the service-wide p95. See [Prometheus histogram guidance](https://prometheus.io/docs/practices/histograms/).

An **SLI** is a measurement that represents a quality users care about, such as the proportion of eligible requests completed within 500 ms. An **SLO** is a target for that SLI over a chosen time window; an **SLA** may be a customer-facing commitment with consequences for missing it. One p95 value on a dashboard is not automatically an SLO. Specify the request population, success condition, threshold, time window, and any excluded traffic.

## Cardinality limits metric attributes

Each distinct combination of attribute values can create its own time series. If a metric has 6 routes, 4 methods, and 5 outcome groups, those three attributes can create at most `6 × 4 × 5 = 120` combinations. Add a `user_id` with millions of values, and the number of possible series can grow with the user population.

That is **cardinality**: the number of distinct attribute combinations a metric must track. It affects SDK memory, storage, queries, and operations. Use a route template such as `/orders/{id}` instead of an actual path such as `/orders/742`; use a finite status or outcome group instead of a user, request, trace, or order ID. If we need to find one order, a log or trace is usually a better place than a metric.

The current OpenTelemetry documentation gives a default cardinality limit of 2,000 combinations per metric stream in the Metrics SDK; after the limit is reached, measurements may be folded into an overflow point with the attribute `otel.metric.overflow=true`. The total measurements can still be preserved, but a query filtering on an attribute that was folded away can miss results. This is an SDK protection limit documented for the current version, not a reason to design metrics with unbounded IDs; see [OpenTelemetry’s cardinality explanation](https://opentelemetry.io/docs/concepts/signals/metrics/#cardinality-limits).

Metric cardinality is not the same as the cost of logs or traces. An order ID in a log can help locate a transaction, but it must be allowed by the data policy and can increase indexing costs. A trace attribute also needs a purpose and a retention limit; it does not by itself create a metric time series for every value.

## Logs record structured events

A log entry should tell a reader and a system what happened, when, at what severity, which service emitted it, and which safe attributes are useful. Instead of concatenating everything into prose that is hard to filter, record a stable message with key–value pairs.

~~~go
logger.InfoContext(ctx, "payment authorization completed",
	"provider", "acme-pay",
	"outcome", "approved",
	"duration_ms", 87,
)
~~~

With `slog.JSONHandler`, these attributes can be written as a JSON record that a log backend can filter by field. `InfoContext` passes the context to the handler; that call alone does not require the handler to write JSON or automatically create a trace ID. The handler decides the format and how to process fields. The [`log/slog` documentation](https://pkg.go.dev/log/slog) describes records, handlers, JSON output, and context-aware methods.

Logs should add what a trace does not say: a business decision, a provider’s result code, which retry attempt is in progress, or how an error was classified. Avoid a generic message like “failed” when an operator needs to know which operation, which result, and whether it can continue. On the other hand, do not turn every small step into an Info log; too many events raise costs and hide what matters.

## `slog.InfoContext` does not add a Trace ID by itself

`InfoContext` passes `ctx` to a `Handler` so the handler can read context values. But the default handler does not necessarily know about OpenTelemetry; calling `logger.InfoContext(ctx, ...)` does not guarantee the JSON contains `trace_id` or `span_id`.

To make logs and traces searchable together, the system needs a deliberate handler or bridge: it reads the current span from the context, checks that the span context is valid, and writes the trace ID and span ID using consistent fields. Use the context returned from `tracer.Start`, not the old parent context, when the log should belong to the child span. OpenTelemetry also defines TraceId and SpanId fields in a log record; the way `slog` connects to a particular logging pipeline depends on the bridge or handler the application selects.

If no span was created, the context was replaced with a new root, or the handler does not read span context, the correlation fields may be absent. Do not emit an empty ID string as though it confirmed “there is no trace.” Handle an invalid span context separately so dashboards and queries do not confuse missing data with a real identifier.

## Do not put secrets in telemetry

Log entries, span attributes, events, metric labels, and baggage can all leave the process, pass through a collector, be stored in a backend, or be displayed to different groups. Do not record access tokens, passwords, session cookies, encryption keys, connection strings, payment card data, or sensitive personal content in these fields.

Give each event type an allow-listed schema: which fields may be emitted, their types, length limits, and purpose. Validate or sanitize untrusted values so a newline or delimiter cannot forge a new record. Restrict who can read the backend, how data is transported, how long it is retained, and how copies or exports are handled. The [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) points out that logs are data that need protection too.

Do not assume that hashing a value makes it safe: a value from a small domain may be recovered by trying candidates. If we need to search by an identifier, decide which identifier may be retained, in what form, for how long, and who may access it. Putting a user ID, email address, or raw path in a metric adds the separate risk of high cardinality; evaluate the two constraints independently.

Trace context or baggage can also reach an external service. Propagate only headers and attributes allowed at that boundary; do not put tokens or PII in baggage. [OpenTelemetry’s context propagation guide](https://opentelemetry.io/docs/concepts/context-propagation/#baggage) notes that this data may be logged or sent to an untrusted downstream service.

## The API, SDK, collector, and backend have different jobs

The **API** is where code asks to create a span or record a metric. The **SDK** chooses how to create, aggregate, sample, and export data. An **exporter** formats or sends the data to a destination; a **collector** may receive, process, filter, or forward it; a **backend** stores it and provides query interfaces. Separating the roles helps avoid coupling every handler in an application to one vendor.

In Go, tracer and meter providers should be initialized for the service’s lifetime. If code calls the API without an SDK or suitable provider being installed, the API may act as a no-op and produce no data. Configure exporters, processors, propagators, and resource metadata at the composition root; when the service stops, give providers a bounded deadline to flush and shut down. The [current OpenTelemetry Go example](https://opentelemetry.io/docs/languages/go/getting-started/) illustrates provider setup and shutdown. The note on [configuration, startup, and dependency wiring](/en/notes/go/config-startup-wiring-and-cleanup/) explains where to place startup responsibilities.

A **Collector pipeline** commonly follows `receiver → processor → exporter`: a receiver accepts telemetry; processors attached to the pipeline can batch, filter, enrich, or transform it; and an exporter sends it to a backend. Each pipeline handles a signal such as traces, metrics, or logs, and a Collector can run multiple pipelines. An SDK can also send directly to a backend when that fits the system; a Collector is an optional hop for centralized routing, processing, or changing export destinations. Because a Collector sits on the data path, its queues and buffers need limits, and its export errors and delivery health need monitoring. On pp.178–179, the book uses a Collector in a Helm chart to receive telemetry and connect it with Jaeger and Prometheus; its ports, chart, and configuration are version-specific examples, not current defaults. The [Collector architecture](https://opentelemetry.io/docs/collector/architecture/) describes pipelines and components; the [configuration guide](https://opentelemetry.io/docs/collector/configuration/) notes that a processor must be attached to a pipeline to run.

## A resource identifies the service that produced telemetry

Every OpenTelemetry signal is associated with a **Resource**: a set of attributes describing the service or instance being observed. These attributes accompany telemetry emitted by the SDK, so they should remain stable for the lifetime of a service instance. Use `service.name` for the logical service name (the same across replicas), `service.version` for the running version, and `deployment.environment.name` for an environment such as `staging` or `production`. Set `service.instance.id` only when you need to identify a particular instance; its value must actually distinguish instances of the same service. These are the current conventions, rather than generic custom fields such as `environment` or `ID`. See the [Resource model](https://opentelemetry.io/docs/specs/otel/resource/), [service conventions](https://opentelemetry.io/docs/specs/semconv/resource/service/), and [deployment environment conventions](https://opentelemetry.io/docs/specs/semconv/resource/deployment-environment/).

On pp.180–181, the book creates a provider with a service name, environment, and an `ID` used in the dashboard. Attaching identifying information to telemetry is sound; the important point is that this `ID` must identify a stable service instance, not a new order or request on every call. If we need to link one request, put a correlation ID allowed by the data policy on a span or log; do not turn it into a Resource or a metric label. A Resource answers “which service or instance produced this telemetry?”, while a span or log attribute answers “what should we know about this particular operation?”.

Do not collapse trace storage and metric storage into one role. Jaeger receives, stores, and queries traces; its Service Performance Monitoring (SPM) feature can aggregate spans into RED (request, error, duration) metrics. With a Prometheus backend, a `spanmetrics` connector bridges the trace pipeline into the metrics pipeline; Prometheus stores the time series, and Jaeger’s UI queries that metric backend. Cassandra can be used as Jaeger trace storage; that does not make it the metric store described on p.160. SPM configuration and available backends depend on the Jaeger version. See [Jaeger architecture](https://www.jaegertracing.io/docs/latest/architecture/), [Jaeger SPM](https://www.jaegertracing.io/docs/latest/architecture/spm/), and [Jaeger Cassandra storage](https://www.jaegertracing.io/docs/latest/storage/cassandra/).

The log path can differ from the trace and metric paths. An application may write JSON to stdout, then a node agent collects container logs and forwards them to a central search system. If the application writes files directly, their size must be bounded and they must be rotated; the collector also has to read the new files after rotation. A cluster-level design often runs one agent per node to forward logs to a shared backend. Traces and metrics often use separate exporters or collectors. The book’s diagrams distinguish node-level logs from cluster-level collection; they also show that adding a JSON field only helps if the collector and backend preserve it for search.

The prose on PDF p.158 calls Elasticsearch/Graylog a “central agent,” but the collector and backend have different jobs. Kubernetes does not provide one built-in cluster-level logging system: a common option is a node agent, often deployed as a DaemonSet, that reads container logs and forwards them to central storage. In the ELK stack, Elasticsearch is typically the search/storage backend; Logstash or Fluent Bit performs collection/processing, and Kibana provides the query UI. Identify each component by its pipeline role, not just by product name. [Kubernetes logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/) describes node agents, sidecars, and direct application delivery as separate options.

### Follow one log from stdout to the search box

A common Kubernetes path is: the application writes to `stdout`/`stderr` → the container runtime passes log lines to kubelet → kubelet manages node log files and rotates them → a node agent reads the logs → a filter or parser preserves, enriches, or removes fields → a backend stores searchable documents → Kibana displays the results. Exact paths depend on node and agent configuration. Kubernetes defaults to storing Linux Pod logs under `/var/log/pods`, while some agents use mounted paths such as `/var/log/containers`. When an agent cannot read logs, check its actual mounted path and permissions instead of assuming that every cluster uses the same path. Kubelet retains current log files according to its rotation policy; logs from a Pod removed from the node or old files replaced by rotation do not automatically become long-term storage. [Kubernetes logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/) describes the runtime, kubelet, node-agent roles, and these architecture choices.

The book writes `trace_id` and `span_id` into logs and then filters by Trace ID in Kibana. The screenshots show nested fields such as `Context.TraceID`/`Context.SpanID`, while the formatter listing also creates fields shaped as `trace_id`/`span_id`. This reflects how a formatter and backend represent the data; it is not a license for an application to mix field names. Inspect the actual JSON after the agent parses it and the backend indexes it, then choose one stable schema, such as the string fields `trace_id` and `span_id`. The parser must preserve their types and paths for queries to work. If casing changes, fields become nested, or a pipeline removes them, Kibana will not find them at the expected field path.

A Trace ID links telemetry events. A propagator carries trace context in RPC metadata so the receiving service can continue the trace; it does not automatically insert the ID into the gRPC response payload. Returning a request ID to the caller is a separate API decision. Even when logs from two services share a Trace ID, they still show only events that the code recorded and the pipeline delivered to the backend; they do not prove that the full business operation committed.

### Retry, buffers, and security on the log delivery path

The Fluent Bit listing in the book sets `Retry_Limit False`, enables TLS but sets `tls.verify Off`, and puts Elasticsearch credentials in the configuration. These are publication-time examples, not a secure production default to copy unchanged. Disabling `tls.verify` means the client does not validate the server certificate; TLS still encrypts traffic, but the client no longer verifies the peer’s identity, so it can be impersonated in transit. When TLS is enabled, current Fluent Bit documentation defaults certificate verification to on and says to keep it enabled in production. Trust the appropriate CA, use a hostname that matches the certificate, and supply credentials through the environment’s secret-management mechanism with only the log-writing permissions needed; do not copy passwords into a ConfigMap or repository.

Unlimited retries do not mean durable log storage. They only ask Fluent Bit to retry when an output reports that a retry is possible. Pending records still live in a buffer: memory-only buffering is easier to lose when a process or node stops; filesystem buffering reduces that risk but needs a storage path, capacity limits, and free disk. If the backend remains unavailable, the queue can grow to its limit; if retries are bounded, exhausted chunks may be discarded according to configuration. Choose backoff, retry, buffer, and dead-letter policies according to the importance of the logs, then monitor backlog, dropped-record counts, and output errors. Best-effort operational logs should not replace a durable channel when audit records require guaranteed retention. See Fluent Bit’s documentation on [retries](https://docs.fluentbit.io/manual/administration/scheduling-and-retries), [buffering](https://docs.fluentbit.io/manual/data-pipeline/buffering), and [TLS](https://docs.fluentbit.io/manual/administration/transport-security).

## Follow a request from the handler to the database and payment service

Suppose `POST /orders/{id}` arrives at `t=0 ms`. All numbers below are illustrative data for tracing measurement boundaries, not a benchmark. The request takes 158 ms in the order service.

| Interval | Operation | What the trace shows |
| --- | --- | --- |
| 0–158 ms | `orders-api` receives and handles the request | Root span for `POST /orders/{id}` |
| 12–20 ms | Read or write order data | 8 ms database span |
| 32–137 ms | Call the payment client | 105 ms client span |
| 41–129 ms | Payment service handles the RPC | 88 ms server span |
| 78–108 ms | Payment service writes to its database | 30 ms child span |

The trace shows that a large part of the time was around the payment call, while the server-side span and database span explain only part of the client span. We cannot attribute the 17 ms difference between client and server spans entirely to the network: it may also include queuing, instrumentation, work before or after the handler, or different measurement boundaries. Use the trace to narrow the next question, then check metrics, logs, and provider data.

For the same endpoint over a five-minute window, the illustrative metrics show 12,000 requests, 120 errors, p95 near 220 ms, and p99 near 850 ms. This indicates a wider issue than request `ord-742`; it does not identify which request failed. A structured log could record `payment.authorization` with `outcome=approved`, `duration_ms=87`, and the trace/span IDs for the current operation. The order ID appears in the log only if policy permits; it is not used as a metric label.

Measurements also depend on where they start and stop. If a histogram starts in the handler, it may include middleware waiting but exclude some work after the response is sent. If the client and server spans come from different instrumentation, their boundaries may differ too. Record the operation and measurement boundary before comparing the numbers.

## Read the three signals without mixing their questions

When a dashboard reports that p95 has risen, the metric first shows the scope and time: which service, route, outcome, and measurement window look worse. A representative request trace can then follow the spans to locate a database, downstream call, or queue that consumed time. Logs provide the return code, business decision, and error detail that the code deliberately recorded.

Do not use one slow trace to conclude that every request is slow. Do not use an aggregate error rate to infer which order failed. Do not treat a log saying “provider accepted” as proof that the entire application transaction committed. Each signal is a limited projection of real activity; correlate them with time, route, and context, then check authoritative records when the conclusion concerns business state.

## Change one condition: context is dropped before the payment call

Keep every step the same but replace `paymentClient.Authorize(ctx, request)` with a call that uses `context.Background()`. The request may still reach the payment service and be accepted; this change does not cancel the network call. But the order request’s trace context no longer enters that call.

If client instrumentation creates a span from the new context, the payment span may become a root or belong to another trace. If the client call is not instrumented, the order trace may have no client span. The payment server may still handle the request successfully and write its own log. The order database span remains connected because it used the original context.

The result can be two pieces of evidence: the order trace has no payment descendant, while the payment log says the request was received. These do not contradict each other. They show that the link was lost or instrumentation was incomplete. Pass the current context to the client, enable suitable propagator/instrumentation, and compare the RPC result and authoritative business state instead of concluding that payment never ran.

## A missing span has several possible causes

A payment span missing from the UI may mean the code path was not instrumented, context was not passed or injected/extracted, the exporter or collector failed to deliver data, the query filters the wrong service/attribute, or sampling discarded the trace. Specific clues help distinguish them: a downstream service creating a new Trace ID suggests a propagation boundary; a downstream log without a span suggests instrumentation or export; an entire trace missing from the backend may also involve sampling or the pipeline.

These are hypotheses to check, not conclusions from one screen. Confirm that the operation was called using its RPC result, safe logs, metrics, and authoritative data. Only after understanding SDK sampling, propagation, the collector, and the query can we narrow the cause.

## Sampling lowers cost but does not make traces a complete sample

Sampling selects some traces to export or retain to limit CPU, network, and storage use. Head sampling decides early, before it can know whether the full trace will contain an error or high latency. Tail sampling can wait to see many spans and then select based on errors or latency, but it needs a processor that can hold state and enough resources.

If a head sampler keeps 5% of traces under a consistent policy, the UI represents only the retained portion. “No trace found” does not mean that no request happened. If the backend estimates request volume by counting sampled traces, the result is valid only under assumptions about the sampling policy; counters and histograms usually state aggregate counts more directly. OpenTelemetry’s [sampling guide](https://opentelemetry.io/docs/concepts/sampling/) describes the trade-offs between head and tail sampling.

Consistent trace sampling usually chooses a trace before inspecting child spans; a single missing span inside a retained trace often calls for checking instrumentation, propagation, or export as well. Do not attribute every “missing span” to sampling. Conversely, a trace that appears complete does not prove every function, log, or request in the service was instrumented.

## The telemetry pipeline can also lose or delay data

The application may create a record that the handler never writes, a buffer may fill, an exporter may fail, the network may be interrupted, the collector may be overloaded, or the backend may not store data because of policy or retention. In Kubernetes, stdout logs may be written to files by the runtime and collected by an agent; that is a multi-stage pipeline, not a direct durable write to the backend. Trace and metric batch exporters may also need a shutdown deadline to send data still in their queues.

Monitor the pipeline itself: dropped-record counts, exporter errors, queue/buffer state, collector health, storage capacity, retention, and ingest delay. If a telemetry backend fails, most applications should not block business requests indefinitely just to write logs; at the same time, mandatory audit events may need a separate durable mechanism instead of best-effort debug logs. The [Go context note](/en/notes/go/context/) and [database connection management note](/en/notes/go/sql-connections-context-and-resource-ownership/) explain how to bound operation deadlines; telemetry budgets also need deliberate choices.

## Design instrumentation around what you need to know

Before adding a field or span, write the diagnostic question in one concrete sentence. If the question is “which route has a rising error rate?”, the metric needs a route template and a finite outcome group. If it is “how long did this request wait for the provider?”, we need a client span with propagated context. If it is “which code did the provider return?”, a clear event log with reviewed fields is appropriate.

Each signal should have a stable name and unit, an owner, size/cardinality limits, a retention period, and a way to detect export failures. Configure it at the startup boundary; pass context along the call chain; use library instrumentation when it records the right operation; add a manual span when a business boundary is missing. This keeps telemetry useful without turning code into a list of fields added merely to satisfy a dashboard.

## Check your reasoning: the order trace has no payment span

The order trace contains a 158 ms HTTP span and an 8 ms database span but no payment span. A log from the payment service says request `ord-742` was accepted. What can we conclude?

**Answer:** We cannot conclude that payment was never called. The log indicates the payment service observed an event, but if the log is unauthenticated or has no matching correlation ID, we need more evidence. The missing span may result from a dropped context, a propagator that did not inject or extract, an uninstrumented client, or data lost in the pipeline. Check the RPC result, trace IDs in both services’ logs, instrumentation configuration, and authoritative payment state. If the payment log belongs to another Trace ID, that is evidence of a broken link, not evidence that the request did not run.

## Sources and scope

The example foundation comes from *gRPC Microservices in Go*, Chapter 9, PDF pp. 170–191: trace and span modeling for PlaceOrder; metrics, SLI/SLO, and percentiles; structured log events; Trace ID/Span ID correlation; node and cluster log collection; and the Jaeger, Prometheus, Elasticsearch, and Kibana interfaces. The numbers in this note are new illustrative data, not benchmarks from the book. On p.184, the prose says the request rate is 6 per second, while Figure 9.14 shows about 0.15 requests per second in its table. The values do not agree, so this note does not repeat the book’s specific number.

The book uses `logrus` and specific versions of OpenTelemetry, Jaeger, Fluent Bit, Elasticsearch, Kibana, and Kubernetes configuration from the time it was published. Its diagrams suggest separate trace, metric, and log layers, but some prose blurs their roles: Jaeger is a trace platform that can provide SPM by aggregating spans; a Prometheus-compatible backend stores metrics; Elasticsearch commonly stores logs, which Kibana queries. Likewise, a node log collector is distinct from the backend that receives and stores logs. Cassandra can be used for Jaeger trace storage, but that does not make it the metric store described on p.160. This note keeps those roles clear without presenting one product stack as mandatory or treating exporter names, ports, Helm charts, and old APIs as current setup instructions. Additional references checked were [Go `log/slog`](https://pkg.go.dev/log/slog), [OpenTelemetry Go](https://opentelemetry.io/docs/languages/go/), the [trace signal](https://opentelemetry.io/docs/concepts/signals/traces/), the [metrics signal](https://opentelemetry.io/docs/concepts/signals/metrics/), [context propagation](https://opentelemetry.io/docs/concepts/context-propagation/), [Prometheus histograms](https://prometheus.io/docs/practices/histograms/), [Google SRE service objectives](https://sre.google/sre-book/service-level-objectives/), [Kubernetes logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/), [Fluent Bit Elasticsearch output](https://docs.fluentbit.io/manual/data-pipeline/outputs/elasticsearch), [Fluent Bit retries](https://docs.fluentbit.io/manual/administration/scheduling-and-retries), [Fluent Bit buffering](https://docs.fluentbit.io/manual/data-pipeline/buffering), [Fluent Bit TLS](https://docs.fluentbit.io/manual/administration/transport-security), [Elasticsearch TLS verification](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/security-settings), [Jaeger architecture](https://www.jaegertracing.io/docs/latest/architecture/), [Jaeger SPM](https://www.jaegertracing.io/docs/latest/architecture/spm/), [Jaeger Cassandra storage](https://www.jaegertracing.io/docs/latest/storage/cassandra/), and the [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). These sources were checked for the cited APIs, component roles, and limitations; this is not a complete OpenTelemetry audit or a claim that every backend has the same policy.

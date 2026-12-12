---
title: "Observability, SLOs, and Incident Reasoning"
category: "System Design"
tags: ["system-design", "observability", "monitoring", "sli", "slo", "incident-response"]
description: "Trace a slow request from user experience through services, metrics, logs, and traces; define meaningful SLIs and SLOs, then use error budgets to decide when to act."
updated: 2026-11-28
translationKey: "system-design/observability-slos-and-incident-reasoning"
draft: false
---

A customer says checkout is slow. The dashboard shows p99 rising from 230 ms to 1.2 seconds, while HTTP 5xx remains at only 0.02%. If we look only at the error rate, we might conclude that the system is fine. If we look only at p99, we know the experience has worsened but not which stage made the request slow. A service's CPU rising does not prove CPU is the cause either: it could be a consequence of retries or a growing backlog.

This note uses that incident to connect three questions: what the user experiences, which service or stage contributes to the symptom, and whether the measured behavior exceeds an objective the team has set. We will move from SLIs and SLOs to metrics, logs, and traces, then use one slow request to form and test a hypothesis. Tool names in the books reflect their publication dates; the note preserves the mechanisms and uses current references when discussing OpenTelemetry or SRE.

You should know [latency, load, and queues](/en/notes/system-design/capacity-latency-and-queueing/) and [how clients communicate with APIs](/en/notes/network/api-communication/). [Setting backend requirements](/en/notes/system-design/backend-requirements-and-quality-attributes/) introduced SLOs and percentiles; here we use them to measure behavior, investigate incidents, and decide when to act. When a problem crosses retries or several services, also read [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) and [service communication and contract boundaries](/en/notes/system-design/service-communication-and-contract-boundaries/).

## 1. Start with the symptom the user experiences

“Checkout is slow” is a symptom: it describes what is happening from the outside. “The PostgreSQL connection pool is exhausted” is a hypothesis about a cause. The two statements are not interchangeable. A dashboard can show that p99 has risen; it cannot prove by itself that the pool is exhausted, a query is slow, or a new service version caused the behavior.

This distinction helps us choose where to begin. If users cannot complete an action, first confirm the behavior from their perspective with an SLI or an external check. Then inspect internal data to find where the delay or failure appears. If we start with a host whose CPU is high, we might spend an afternoon fixing a machine unrelated to the failing requests.

In a system with several services, the same observation may be a symptom at one layer and an intermediate cause at another. Slow database responses are a symptom for the database team; they may be one cause of a slow checkout page. When describing an incident, separate what was measured, the hypothesis under test, and the evidence that strengthens or weakens that hypothesis. [Google SRE also separates “what is broken?” from “why is it broken?”](https://sre.google/sre-book/monitoring-distributed-systems/).

## 2. Monitoring and observability answer different questions

Monitoring collects, processes, aggregates, and displays data to alert on problems we anticipated. For example: “If the request failure rate exceeds a threshold for long enough, notify the on-call engineer.” A useful dashboard also summarizes the measurements a team needs to inspect regularly.

Observability is the ability to use the signals a system emits to ask new questions that were not already written as a chart. When p99 rises only for <code>POST /checkout</code>, we can filter by version, region, and service instance, then open a trace of a slow request to see its internal steps.

No backend makes an application easy to understand if its code emits insufficiently useful data. OpenTelemetry provides APIs, SDKs, and components for creating, collecting, processing, or exporting telemetry; it is not itself a place to store and query all data. Observability comes from the questions we need to answer, the instrumentation, the context retained, and the tools that let people connect those pieces. [OpenTelemetry describes observability in these terms](https://opentelemetry.io/docs/concepts/observability-primer/).

## 3. Look at the system at several levels

A service runs on a host. A user request may pass through a gateway, several services, a database, and a broker. We need both an aggregated view and the ability to drill into the affected group or instance.

CPU rising on every Pricing instance may point to load or a change common to the application. High CPU on one instance may be related to a process, host, or traffic distribution. The system-wide request failure rate may look normal while one region, version, or route is failing badly. Telemetry therefore needs enough attributes to break down data by service, route template, region, version, and instance where appropriate.

Aggregation reveals trends and the breadth of a problem; drill-down helps find its scope. A system that only shows a cluster-wide total cannot distinguish one unhealthy instance. A system that only has separate log files forces the on-call engineer to stitch together thousands of lines. Both views matter.

Start with a simple setup: one service on one host. Monitor the host’s CPU and memory against known healthy ranges, inspect the service logs, and measure response time and error rate. When replicas sit behind a load balancer, keep both views: service-wide metrics and drill-down by host. Measure the load balancer too; if it fails, metrics behind it may look healthy while users cannot reach the service. Health signals must also be clear enough to remove an unhealthy instance without accidentally removing all capacity.

With a few hosts, logging in and searching files or using logrotate may be enough for a while. As services and hosts multiply, terminals and SSH sessions stop being a way to assemble the full picture. Collect signals centrally so an on-call engineer does not need to remember which machine might contain the failure.

## 4. Metrics show how behavior changes across a set of requests

A metric is a numeric measurement recorded over time. It fits questions with a broad scope: when request rate changed, how p99 moved, how many orders were rejected, how long a queue became, or how much CPU or memory is in use.

Figure 11.14 in *Microservices Patterns* places a metrics library alongside a service's application, framework, and runtime layers; samples are sent to a Metrics Service for storage, aggregation, visualization, and alerting. Each sample has a measurement name, numeric value, and timestamp. Some systems also attach dimensions: key-value pairs such as <code>machine=node1</code> or <code>service=Order</code>. Dimensions let the same CPU metric be grouped by host or service. When values are aggregated system-wide, preserve a way to inspect smaller groups because an average can hide one unhealthy instance.

Common measurement types include:

| Measurement | Useful question | Example |
| --- | --- | --- |
| Counter | How many events have accumulated? | Number of requests or rejected orders |
| Gauge | What is the current value? | Requests in flight or queue length |
| Histogram | How are values distributed? | Request duration or payload size |

A counter usually increases; a monitoring system calculates its rate of change to estimate requests per second. A gauge may rise or fall, so simply adding its readings is usually meaningless. A histogram aggregates samples into buckets or a distribution structure so we can estimate percentiles and the fraction of requests above a threshold. OpenTelemetry describes its instruments and aggregation in [Metrics documentation](https://opentelemetry.io/docs/concepts/signals/metrics/).

In a distributed system, retain enough metadata to group metrics by system, service, or instance and keep data over time. High resolution helps reveal short bursts but increases storage cost; lowering the resolution of older data helps preserve long-term trends but loses some short-lived details. Sampling intervals and retention should fit the question: detecting an incident in minutes is different from forecasting capacity over several months.

A metric stack is useful only if new instances can send data easily and operators can move from the system total to a service and then an instance. Preserve access to raw samples or queries so teams can build their own views; an aggregate chart can hide an unusual subset.

The book’s Graphite example reduces resolution as data ages: one sample every 10 seconds for the latest 10 minutes, every minute for a day, then every 30 minutes for several years. This trades short-lived detail for lower storage cost; it is an example, not a required schedule. The same history reveals seasonal usage and helps estimate when more hosts will be needed. In on-demand infrastructure, fast capacity changes help only when usage trends are understood.

## 5. Choose metrics from the behavior you need to protect

Infrastructure metrics show what a machine or runtime is doing. Application metrics show what kind of work a service handles and what business outcomes it produces. CPU and memory alone cannot tell us whether a customer can place an order.

For a web service, we can start with latency, request traffic, and errors, then add metrics for its own behavior, such as orders created, rejected, or waiting for payment. For a data pipeline, throughput and end-to-end time from receipt to processing may matter more than the latency of one HTTP request. For storage, availability and durability have distinct meanings.

An application metric needs a stable meaning. “Number of handler invocations” does not mean “number of payments completed”: a retry can invoke the handler twice. If we want to measure completed payments, the metric should increase when the business state is confirmed according to its contract. Also define whether a metric represents a request, transaction, or event so teams do not compare different quantities just because their names look alike.

Application metrics can also answer what users actually do. A service might count customers viewing past orders; a shop might track revenue for the day. If genre searches rise sharply after a deployment, the number shows that behavior changed; it does not by itself say whether the change is good or bad. The book repeats the claim that “80% of features are never used” as an anecdote whose accuracy the author does not endorse, so do not turn it into a planning constant.

A metrics library can provide counters, timers, and gauges, including time-windowed values such as orders in the last five minutes, then send them to a central system. The book uses Codahale Metrics for the JVM and Graphite as publication-era examples. Keep the principle: the application emits metrics with useful semantics, while a backend receives and aggregates them. The old library names are not recommendations for a new dependency.

Listing 11.1 illustrates three business counters in Order Service: orders placed, approved, and rejected. Increment a counter when the corresponding state is actually confirmed; if it sits at the start of a handler, a retried request may make invocation count look like the number of orders created. The event definition and the point at which the counter changes matter more than the library name.

On p405, the book distinguishes two ways to deliver metrics to a Metrics Service. With push, an instance calls an API to send samples; with pull, the Metrics Service or an agent calls a service endpoint to retrieve them. The book's examples are CloudWatch for push and Prometheus with a <code>/actuator/prometheus</code> endpoint for pull, then Grafana for dashboards and alerts. These are publication-era examples; the concept to retain is who initiates data transfer and which measurements the service must instrument or expose.

Newman observes that teams often learn which data is useful only after seeing how people use a system, so he leans toward instrumenting early rather than waiting for a question to arise. But “measure enough to learn” does not mean attaching every value to a metric: each unique attribute combination creates another time series. Avoid near-unbounded values such as email addresses or user IDs as metric labels. Prefer meaningful metrics with bounded dimensions such as route template, service, version, or outcome; use logs or traces when an investigation needs an individual identifier. [Prometheus explains label-cardinality costs and risks](https://prometheus.io/docs/practices/naming/#labels).

## 6. Choose metric dimensions deliberately to control cardinality

Each metric attribute creates another group of data for an SDK or backend to aggregate. If every request carries a user ID, order ID, or raw URL path, the number of combinations can grow with the number of users and objects. The system pays in memory, storage, and query work; a cardinality limit may also force telemetry to aggregate data and discard some attributes.

Prefer dimensions with a finite or controlled number of values: service, method, a route template such as <code>/orders/{order_id}</code>, status class, region, or version. To identify one request, use its trace ID in traces or logs instead of turning it into a metric label. Do not put sensitive information such as tokens, email addresses, or personal data in labels, spans, or logs.

The OpenTelemetry Metrics SDK limits how many attribute combinations it keeps per metric stream; the default is 2,000 and can be configured. Once the limit is reached, new combinations are folded into an overflow data point marked `otel.metric.overflow=true`: measurement totals are preserved, but the full set of measurement attributes is dropped. This means a query filtered by a low-cardinality label such as `success=false` can also miss failures folded into overflow, causing an alert to undercount; the risk is not limited to filtering on a raw URL. Resource and instrumentation-scope attributes are outside this limit, but do not move measurement attributes merely to evade cardinality: place each attribute according to whether it describes the resource, instrumentation library, or measurement. Configuration and asynchronous-instrument behavior have separate scope, so check the SDK in use.

## 7. Logs retain events and details from one execution

A log is a time-stamped record of an event: a request was denied for insufficient permission, a database connection wait expired, or a business operation was confirmed. In a microservice system, send logs to a searchable central location; logging into every host one by one stops being practical as the number of instances grows.

Structured logs are easier to filter than free-form strings. A useful record may include a timestamp, severity, service, environment, version, operation, outcome, and trace ID. Record enough to explain the event, but do not log an entire request, secret, token, or personal data merely because it is convenient for debugging. Retaining useful context and keeping it safe are parts of the same design.

A log tells us that a point or event occurred; one log line does not by itself tell us where it was called from in the full request. Where possible, attach <code>trace_id</code> and <code>span_id</code> so we can open the trace for that operation. OpenTelemetry describes logs as time-stamped events and explains how to associate them with traces in its [Logs documentation](https://opentelemetry.io/docs/concepts/signals/logs/).

Section 11.3.2 of *Microservices Patterns* shows why aggregation matters: the <code>getOrderDetails()</code> query passes through the API Gateway, Order Service, and Kitchen Service, so useful entries are scattered across multiple service logs. A log-aggregation pipeline sends logs from instances to a central logging server. There, a team can view, search, analyze, and configure alerts for matching log conditions. A central pipeline makes data searchable; it does not make each entry meaningful by itself. The application still needs to record enough service, operation, and outcome context for an on-call engineer to follow what happened.

When logs live on each host, a small group may use an SSH multiplexer to run the same command across several machines and filter error lines. At larger service counts, collect logs in a searchable central system. The chapter uses Logstash to parse different file formats and forward records, and Kibana over Elasticsearch to filter time ranges, query strings or regular expressions, and graph error counts over time. These are tools from the book’s edition; the durable principle is to make logs centralized, searchable, and useful for finding the relevant host or service.

## 8. Traces connect operations within a request

A trace describes a request's path through the system. Each operation is a span; a span has a start time, duration, operation name, and attributes. A span can contain child spans, such as a gateway request containing a call to Checkout, which then calls Pricing and Inventory.

A trace waterfall shows which step took most of the time and which steps overlapped. If two downstream calls run in parallel, the request's total duration is not the sum of both spans. For the same reason, do not blindly add latency from every service to estimate user latency; read the parent-child relationships and actual intervals.

Traces are often sampled because retaining every span for every request can be costly. A trace is a diagnostic tool for some requests; if we need the fraction of all requests that meet an SLO, use a measurement that covers the intended population and denominator. One trace that looks healthy does not prove that every request is healthy. OpenTelemetry defines traces and their parent-child spans in [Traces documentation](https://opentelemetry.io/docs/concepts/signals/traces/).

Figure 11.12 in the book shows a <code>getOrderDetails()</code> request as a trace waterfall: the API Gateway span is the outer operation and the Order Service span is a child; the timeline shows when each part starts and ends. A trace describes one request path, not the average of all requests. The log example continues on p402 with an application name, trace ID, span ID, and a flag showing whether the span was exported. Searching by trace ID can still find request logs when a span was not sent to the tracing server; when the flag is <code>false</code>, the log does not guarantee that a complete trace is available to open.

Figure 11.13 explains how the connection is built: instrumentation libraries in each service create/update a span tree, propagate trace and parent-span IDs to the next call in headers such as B3, and report spans to a tracing server for stitching and visualization. Calling tracing APIs directly from business code can spread telemetry logic across a service; interceptors or AOP centralize integration, but still require checking call paths the framework does not capture. B3 and Spring Cloud Sleuth are examples from the book's edition, not defaults for a new system.

## 9. Signals are stronger when they share context

Metrics, logs, and traces do not compete to do the same job. Metrics show prevalence and trends; traces show the structure and timing of one journey through the system; logs show concrete events and facts at each step.

An investigation often proceeds like this: an alert points to a failing route or SLI; metrics broken down by route, region, or version establish scope; a trace for a representative slow request shows the dependencies it called; logs carrying the trace ID explain a response code or internal error. The investigation may reveal that we need a metric for queue wait or pool wait, but add it only after we know which question it must answer.

OpenTelemetry is one option for standardizing instrumentation and telemetry propagation; every system does not have to use the same backend. Whichever stack we use, standardize service names, routes, status, and context so the on-call engineer can move between signals without guessing how each team names them.

Once a trace ID is available, centralized logs can be searched by that ID to collect events from the Gateway, Order, and Kitchen for the same request. This joins two sources with a shared key; it does not turn logs into traces, and it does not replace timestamps or spans when we need the order or duration of each operation.

## 10. A correlation ID links a flow; it does not prove a cause

An incoming request can trigger several synchronous calls, events, and asynchronous jobs. A correlation ID is an application identifier meaning “these records belong to the same activity.” A trace ID identifies a particular trace, while a span ID identifies one operation. Depending on how a long-running workflow is split, it may consist of several related traces, so a business correlation ID can remain useful alongside trace context.

Context propagation must happen at each boundary: the gateway passes context to a service; a producer places suitable metadata in a message; a consumer reads that metadata and puts it into a new trace/log or connects it with a link when the flow is no longer a nested call. If one service forgets to pass context, part of the trace may be disconnected. If each hop creates a new ID, we can no longer find the full activity.

Matching IDs help us query facts from the same flow; they do not prove that a service carrying the ID caused a failure. Nor should we treat a correlation ID as access authorization or put secrets into a context field. [OpenTelemetry explains context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) and how signals can share context.

A correlation ID (a unique identifier; the book’s example is a GUID) is created at the initiating call, passed through every downstream service, and written to each structured log. We can then gather the records for one customer registration even if the payment service is the only one reporting an error. Figure 8-5 shows the same ID across the web frontend, registration, postal, email, and payment services. Every service must forward it using the same convention to reconstruct the call chain; one omission can hide a critical segment. Retrofitting after an incident is difficult, so design propagation early, especially when the system uses event-driven flows.

A very thin shared client library can add an HTTP correlation header automatically while keeping callers independent of a particular provider. The book names Zipkin, based on ideas from Google’s Dapper, as an example of cross-service tracing; in that edition it required custom clients and a separate collection system, so the author preferred existing aggregated logs when they were sufficient. That is a publication-era trade-off, not a claim that distributed tracing is unnecessary today: add a tracing backend when investigation needs spans, timing, or topology that log correlation cannot answer.

## 11. Synthetic monitoring asks whether the system can still do meaningful work

A CPU reading in the “normal” range does not prove that a customer can complete checkout. A synthetic transaction performs a representative action, such as logging in with a test account, searching for a product, and placing a fake order, then checks the observable result. It tests semantics from a perspective closer to the user than a resource metric does.

A synthetic check complements internal metrics; it does not replace them. If it fails, metrics and traces help find the reason. Test data must tolerate repeated runs: use dedicated accounts or products and avoid sending real email, charging a real card, or creating transactions that are difficult to remove. One run may time out after its side effect has happened, so the next run must distinguish an old test request from a new one.

When real traffic is low or absent, an external check can detect some failures that cannot be seen in the real-request rate. But synthetic checks should be reported separately or included in an SLI according to an explicit rule. Do not silently add them to the user-request population; they might make its measured reliability look either better or worse than reality.

The book’s synthetic-monitoring example comes from an investment bank: market events had to be priced in under ten seconds across about five services, one of which used a compute grid borrowing idle CPU from roughly 250 desktop machines. Low-level CPU and latency signals were too noisy to answer whether the business flow had completed. Every minute, a Nagios job inserted a fake market event into a queue; the system processed it like a real event but wrote the result to a “junk book” reserved for testing. If the result did not appear within the deadline, the check reported a problem.

The strength of this test is that it traverses work meaningful to the system instead of merely checking whether a process is alive. The author also warns with a story about an ecommerce company that accidentally ran tests against its production ordering system and had many washing machines delivered to its office. Keep synthetic-test data, accounts, and side effects separate; a useful check must not become a real transaction.

## 12. A health check reports whether an instance can receive traffic; it is not the whole SLO

A health-check API tells infrastructure whether an instance is ready to serve or has a problem that should keep it from receiving traffic. A newly started instance may still be opening its connection pool or loading configuration; the process is running but not ready. Conversely, a running process that has lost access to a required dependency may be unable to handle requests.

Checking a database or broker connection detects one kind of failure. A synthetic transaction checks more deeply, but takes longer and may cause side effects. A detailed health endpoint can help operators but may reveal topology or sensitive information if exposed publicly. Limit its audience and level of detail.

Do not turn every dependency error into a liveness failure if that would restart all instances while the dependency is down. Mass restarts can reduce capacity further and create a failure loop. Readiness, liveness, and user-visible SLIs answer different questions; [replicas and health checks](/en/notes/system-design/replicated-services-load-balancing-and-sessions/) explain routing decisions in more detail.

A health endpoint is useful only when deployment infrastructure actually calls it periodically and uses the result to route traffic or replace an instance. One check may open a database connection and run a test query; a deeper synthetic transaction can simulate part of the API, but takes more time and effort. Check only dependencies required for receiving traffic; an optional dependency should not make every replica unavailable. Detailed endpoint output may help debugging but expose topology or internal state, so limit who can access it and how much it reveals.

## 13. Monitor dependencies to see where failures may spread

A request may fail only when it calls another service, even though each process is still running. For every important dependency, track latency, call volume, results, timeouts, and relevant resource use. Aggregating by dependency helps reveal whether a problem is system-wide or limited to one consumer or instance.

For example, Checkout reports a timeout when calling Pricing. This is a symptom at Checkout and evidence about a dependency. Pricing may be slow because its connection pool is exhausted; Checkout may also be sending larger requests, a network path may be losing packets, or a new version may have added a call. Look at both caller-side and callee-side measurements before deciding where the failure is.

When a dependency slows down, the caller may hold workers or connections while waiting, retry, and increase the load further. A circuit breaker or concurrency limit may protect part of the system, but neither identifies the cause. Read [timeouts, retries, and limits on network calls](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) to understand these mitigation mechanisms.

## 14. Standardize enough to connect data without eliminating choice

If one service logs <code>response_time_ms</code> and another logs <code>RspTimeSecs</code>, a shared dashboard must know how to convert them and whether they mean the same thing. Agreeing on basic fields such as service name, environment, version, operation, time unit, outcome, and trace context makes aggregation and comparison meaningful.

Standardization does not mean every domain must emit the same business metric. “Order created” means something different from “job completed.” A thin shared library, default configuration, or collector makes the right thing easier; an overly heavy abstraction can hide meaning and make upgrades difficult. A service mesh can observe some network hops, but it cannot know for certain whether a response means that a business operation has completed.

*Microservices Patterns* separates the developer's responsibility to instrument a service from operations' responsibility to collect, store, and alert on the data. That boundary remains useful: the application team emits meaningful signals; the platform team owns the telemetry pipeline, retention, and availability; the two groups agree on schemas, SLOs, and on-call procedures.

Monitoring is a place where shared conventions matter: use a searchable log format, metric names and units with consistent meanings, and one collection path for new instances. If one service reports `ResponseTime` and another `RspTimeSecs`, a dashboard cannot safely compare them based on their names alone. A preconfigured image with a collector/log pipeline and a thin metrics library can make the right behavior easier. The book uses Logstash, collectd, and Graphite as examples from its publication period; keep the lesson about defaults and naming without assuming those are the tools to choose today.

## 15. SLI, SLO, SLA, and error budget are different concepts

An SLI (*service-level indicator*) is a defined measurement representing an aspect of service behavior that users care about. An SLO (*service-level objective*) sets a target for that SLI over a period. An error budget is the allowed amount of missed objective. An SLA (*service-level agreement*) is an agreement with customers that may attach consequences to missing a target.

For example, <em>“p99 latency is 240 ms”</em> is a metric observation. <em>“Over 30 days, at least 99% of valid requests to Checkout return the correct result within 300 ms”</em> is an SLO if its measurement is specified. If a contract promises a refund when the target is missed, there is also an SLA with a concrete consequence.

Do not choose a target only because the system currently meets that number. An SLO should reflect required user behavior, be verifiable, and help people make decisions. [Google SRE defines SLIs, SLOs, and SLAs and recommends choosing objectives from user needs](https://sre.google/sre-book/service-level-objectives/).

## 16. Define an SLI so two people measure it the same way

To measure an SLI, someone else must know which requests belong in the sample, what “good” means, where the measurement starts and ends, and how it is aggregated. For latency, “99% below 300 ms” is incomplete without a route, region, client/server boundary, request class, and a rule for timeouts.

A latency specification might say: “In every 30-day window, at least 99% of valid <code>POST /checkout</code> requests, measured from the gateway's receipt until it returns a correct response, complete within 300 ms; health checks are excluded.” If timeouts count as bad events, say so. If we want browser experience, add client-side measurement; backend time does not include JavaScript loading or page rendering.

For an event-based SLI, the numerator is the number of good events and the denominator is all eligible events. With no requests, the ratio does not naturally become 100%: its denominator is zero, so the ratio is undefined. Use a synthetic SLI, an availability-by-time SLI, or another explicit policy to represent “the service received no traffic”; do not divide 0 by 0 and call the service healthy.

## 17. Choose a few representative signals instead of making every metric an objective

A user-facing service often needs latency, traffic, errors, and saturation. These are useful starting perspectives, not a mandatory SLO set for every system:

| Signal | What it tells us | Incident question |
| --- | --- | --- |
| Latency | Time to serve a request | How long are users waiting? Which route's tail changed? |
| Traffic | Incoming demand | How did load or its composition change? |
| Errors | Requests that did not meet the required outcome | Where did protocol errors, business failures, or incorrect responses increase? |
| Saturation | A resource that is full or approaching a limit | Is a pool, queue, CPU, memory, or file descriptor near capacity? |

Saturation often rises before a process crashes. A pool with a limit of 100 connections may have all 100 busy and 400 requests waiting, creating high latency while the error rate remains low. Also measure impending limits such as disk-filling rate if a failure may occur before the next inspection. Google SRE calls latency, traffic, errors, and saturation the “four golden signals,” but metrics and SLOs still need to fit the kind of service.

For storage, add durability; for a job queue, add the age of the oldest message and end-to-end completion time; for a business operation, add correctness. Do not set an SLO for every CPU gauge. Choose a small set of SLIs that represent behavior important to users or an internal contract.

## 18. Percentiles reveal the slow tail, but data must be aggregated correctly

An average can stay the same while a group of requests becomes much slower. p50 describes the median experience; p99 is the threshold below which about 99% of samples fall in the selected window and population. Both require sample volume, grouping, and a measurement interval to interpret.

Percentiles from two instances cannot simply be added or averaged to get the percentile for a cluster. If one instance handled 100 requests and another handled 100,000, their p99 values have very different sample weights. Merge the distributions using histograms/buckets or an appropriate statistical structure, then calculate the percentile over the population being measured. Do not average the p99 values of child services to estimate user p99.

Defining a “bad latency” event by a threshold tied to user needs often makes an SLI easier to explain than a standalone percentile: count the fraction of requests that completed correctly within X ms. A percentile remains useful for understanding distribution shape and finding the tail; both measurements can coexist, but they answer different questions. Google SRE explains why percentiles reveal tail latency and why aggregation must be defined in its [SLO chapter](https://sre.google/sre-book/service-level-objectives/).

## 19. Example: p99 worsens while the error rate stays low

Suppose Checkout has two illustrative objectives: 99% of valid requests return the correct result within 300 ms over a 30-day window, and a separate server-error rate target. These are different SLIs; do not combine them into a single “healthy” number. In one five-minute slice with 10,000 requests:

| Outcome during the five minutes | Requests |
| --- | ---: |
| Successful within 300 ms | 9,800 |
| Successful but slower than 300 ms | 198 |
| Timeout or HTTP 5xx | 2 |
| Total | 10,000 |

The status-based error rate is 2/10,000 = 0.02%. That is low. But if the latency SLI requires a request to both succeed and finish within 300 ms, only 9,800/10,000 = 98% are good in this slice. We can see p99 rise to 1.1 seconds while most requests remain fast. A five-minute window is not enough to conclude that the 30-day SLO budget is exhausted; it shows a violation rate that must be evaluated over the correct SLO window.

For the illustrative 99% target, the allowed budget is 1% of bad events. The 2% bad-event rate in this slice is consuming budget at twice the target rate, if the population and calculation match. If the behavior continues with similar traffic and sample composition, the budget will run out sooner; only the full-window data shows how much has already been spent. Do not infer incident severity from p99 or the error rate alone.

## 20. From the symptom to the slow stage

We move from the aggregate dashboard to a trace of a slow request. The spans below are illustrative; nested span durations must not be added twice:

~~~mermaid
sequenceDiagram
    participant U as User
    participant G as API Gateway
    participant C as Checkout
    participant P as Pricing
    participant DB as PostgreSQL
    U->>G: POST /checkout
    G->>C: validate + create
    C->>P: calculate price
    P->>DB: query price rules
    DB-->>P: 45 ms
    P-->>C: Pricing completes after 1.08 s
    C-->>G: response
    G-->>U: response after 1.2 s
~~~

The slow sample shows about 1.2 seconds at the gateway and 1.08 seconds in Pricing, but the database query in that sample takes only 45 ms. This is a clue, not a conclusion. The remaining time may be a pool wait before the query, a lock in Pricing, price calculation, a dependency that is not instrumented, or an incomplete span.

Next, break metrics down by operation and instance: connection-acquire wait, active connections, pool waiters, request rate, CPU, queue, and binary/configuration version. If pool wait rises at the same time that query duration stays stable, the “waiting for a connection” hypothesis gains support. Logs carrying the trace ID may show a retry or a pool timeout. If those measurements do not change, return to other explanations instead of forcing the first hypothesis onto the data.

Once we have narrowed the problem to a service or operation, a profiler answers a narrower question than a trace: which code path is consuming CPU or memory? A flame graph can show an expensive call path; database profiling and slow-query logs can help locate slow queries. *Designing Web APIs* notes that a development profile may not reproduce a production problem, especially when data or traffic patterns differ. If needed, sample a limited portion of production traffic, then compare the profile with latency, call frequency, and request telemetry. The Stackdriver flame graph in the book is a publication-era illustration, not a recommendation to choose a current product. OpenTelemetry also has a [Profiles signal](https://opentelemetry.io/docs/concepts/signals/profiles/), currently at Alpha status: sampled stacks/resource usage can be correlated with a trace or span to move from a slow request to code consuming CPU or memory. Available profile types depend on the runtime and profiler; profiles complement traces and metrics but do not replace an SLI measured across the intended request population.

When improving API throughput, use the same sequence: measure the bottleneck, check a load near expected peak, and then change only the limit the measurements reveal. One issue that can be hidden by service-level traces is a handler querying the database once for every item in a loop; each query may look fast in isolation while a large request multiplies the total number of accesses. Comparing queries per operation with batch size and concurrent load can expose this growth; index and query-plan details belong in the [index design note](/en/notes/database/index-design-and-query-performance/). Optimizing by intuition or benchmarking only one small request can hide the actual bottleneck.

The SLO dashboard shows that user-facing latency is worse; the detailed dashboard reveals the dependency; a trace shows one request's stages; logs explain an event at a stage. These are successive levels of magnification, not three interchangeable charts.

## 21. Reason about causes with falsifiable hypotheses

A trace records the observed order and duration of work. It does not prove that the longest span is the root cause; that span may be a consequence of a slow downstream service, high load, or a mispropagated deadline. A deployment occurring at the same time as the incident is also only a clue. A marketing campaign may have increased traffic at the same time.

Write a hypothesis as a prediction: “If pool wait is the cause, affected instances should have active connections at the limit, more waiters, and stable SQL execution time; unaffected instances should not show those three signs.” Then compare cohorts, check the change timeline, inspect logs and spans, and, if safe, run a canary or controlled rollback.

If the predicted evidence does not appear, reject or revise the hypothesis. If a rollback reduces latency and pool wait under comparable traffic, that is stronger evidence, but still check for side effects and differences in the test conditions. During a real incident, first reduce user impact; investigate the deeper cause once the system is stable.

## 22. An error budget turns an SLO into an operational decision

For a ratio-based SLI, if the SLO requires at least 99.9% good events in a 30-day window, the error budget is at most 0.1% bad events from that same population and window. If 1,000,000 requests are eligible, the budget corresponds to 1,000 bad requests. The budget is not a quota of errors to spend deliberately; it measures how much reliability risk has been used.

Burn rate describes the speed at which the budget is being consumed relative to the rate that would use it all by the end of the window. With a 99.9% target, a 0.2% error ratio corresponds to a burn rate of 2 if the SLI definition is the same; sustained at that rate, the budget would be exhausted in about half the window. The calculation must use the SLO's population, window, and aggregation. Do not mix a request count with uptime if the objective does not use the same unit.

An alert on one short window can catch a large outage quickly but may be noisy. A very long window delays detection and can keep the alert firing after recovery. Multi-window, multi-burn-rate alerts look at both rapid budget consumption and smaller sustained errors; which level pages and which creates a ticket depends on the service, traffic volume, and on-call capacity. Google SRE publishes starting points for particular budget-consumption levels, but they are not defaults for every system; see [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/).

## 23. Alerts request action; dashboards support investigation

An alert should tell the recipient what exceeded its threshold, who is affected, how urgent it is, and where to start. Paging is appropriate when an on-call engineer must respond now to protect users or the budget. A ticket is appropriate for a trend that allows time to act. An email or dashboard update does not automatically need to wake someone.

Evaluate an alert with four questions: how often does it detect a significant event (precision), does it miss important events (recall), how long does detection take, and how long does the alert remain active after recovery (reset time)? A threshold on an internal metric can help warn of approaching saturation; paging because one host's CPU moved slightly usually does not reduce user impact.

A dashboard should not be a wall of graphs. The first view should show SLI against objective, traffic, and saturation; next show recent changes, affected regions/routes/versions, and dependencies; then link to traces and logs for detail. On-call engineers need what matters now; capacity planners need long-term trends; product managers may need behavior metrics. One dashboard for every audience often makes all three harder to use.

The book’s examples make the audience concrete: a failed synthetic transaction may need an immediate support alert; a 2% CPU increase over a week may matter only for capacity planning; a 25% revenue drop after a release may need a product owner’s attention; a 5% rise in searches for “Justin Bieber” over one hour usually should not wake the whole team. Ask what each audience needs now, what can wait for later investigation, and how it wants to consume the information. A page, ticket, dashboard, and periodic report serve different purposes. Newman recommends Stephen Few’s *Information Dashboard Design: Displaying Data for At-a-Glance Monitoring* for further reading on presenting quantitative information clearly. (*Building Microservices*, Chapter 8, p.165.)

## 24. Ask the right people and make responsibilities clear

Developers are responsible for instrumenting services to emit meaningful metrics, logs, traces, health checks, and business data. Operations or platform teams are responsible for collection pipelines, storage, dashboards, and infrastructure alerting. Product teams, on-call engineers, and operators need to agree on what “good” means, which SLOs matter, and which alerts require action.

A microservice chassis or shared library can standardize service names, trace-context propagation, log formats, and baseline metrics. A service mesh can add information about network hops or control traffic. Neither can know for certain whether a business operation succeeded in the product's sense; business metrics, SLI rules, and some spans still belong in the application. Keep abstractions thin and retain access to raw signals when investigation requires them.

Figure 11.17 on p411 places the service mesh in a separate layer above deployment infrastructure: service traffic passes through it so the layer can observe or control network hops. A mesh can therefore help us inspect latency and failures in service-to-service calls, but it cannot determine by itself that an order has been confirmed or a business workflow has completed. Application code still needs to emit metrics and spans that carry business meaning.

Modern meshes do not all use the same proxy layout. [Istio ambient mode](https://istio.io/latest/docs/ambient/overview/) uses a per-node Layer 4 proxy and can add waypoint proxies for Layer 7 features; [Istio traffic management](https://istio.io/latest/docs/concepts/traffic-management/) describes how proxies participate in request flows. These are current implementation examples, not an assumption that every mesh puts an identical sidecar beside each service.

Figure 11.9 shows signal-producing parts around a service: a health-check API, logging adapter, trace exporter, metrics exporter, and exception reporter, alongside the infrastructure that collects them. Its point is not that every team must use the frameworks in the drawing. Developers own an endpoint and telemetry that accurately reflect service behavior; operations or platform teams own health-check invocation, log aggregation, storage, dashboards, and alerts. Audit logging appears as a separate pattern with different goals and access controls; the security note covers that boundary.

Figure 11.16 on p409 puts these concerns into a microservice chassis: services use a shared framework for configuration, health checks, application metrics, service discovery, circuit breakers, tracing, and logging so teams can focus on business logic. The trade-off is that the framework must fit each language/platform and becomes a shared dependency to maintain and operate. When responsibility moves to the networking layer, a service mesh is another direction that the chapter introduces on the next page; its details belong to a later block.

The audience also determines which data should trigger action now. A failed synthetic test may need to alert on-call support; CPU rising by 2% over a week may matter only for capacity planning; revenue down 25% after a release may need a product owner’s attention immediately; searches for “Justin Bieber” rising 5% in an hour usually do not justify waking the whole team. Ask what each audience needs now, what it may look up later, and how it wants to consume the information. A page, ticket, dashboard, and scheduled report are not interchangeable for every reader.

## 25. Exception tracking and audit logs have their own purposes

Exception tracking groups repeated technical failures, deduplicates similar stack traces, notifies developers, and tracks resolution. An exception does not always mean a user incident; it might be an expected rejected input or an error that was caught and handled with a successful fallback. Combine it with SLIs and severity instead of paging on every stack trace.

Section 11.3.5 gives three problems with relying on log files alone: a multi-line stack trace does not fit a one-line log entry, there is no lifecycle for tracking whether an exception has been resolved, and duplicate exceptions may become duplicate manual tickets. An exception-tracking service accepts reports through an API or client library, deduplicates them, alerts a team, and provides a UI for viewing and managing resolution. A client library can catch some exceptions at a framework boundary, but the application still needs to decide which failures should be sent and exclude tokens or personal data from the payload.

An audit log records who performed which action on which business object. It supports security investigations, customer support, and compliance, so it often needs durability, access control, and retention different from debug logs. Request logs and trace IDs help diagnose behavior, but do not replace a correctly defined audit record. Audit data should not become a high-cardinality metric label either.

## 26. A repeatable incident-reasoning process

When an investigation begins, use this sequence to keep observations separate from hypotheses:

1. **Confirm the symptom:** Which user-visible behavior is worse, when did it begin, and which regions, routes, or user groups are affected?
2. **Measure scope:** What do the SLI, denominator, window, traffic sample, and error budget show? Could we be looking at the wrong route or percentile?
3. **Narrow the area:** Which traffic, version, region, dependency, or saturation signal changed at the same time?
4. **Follow a request:** Open a representative slow trace; read parent-child spans, wait intervals, and logs with the same trace context.
5. **State a hypothesis:** Write which metrics, logs, or traces should change if it is correct.
6. **Test safely:** Compare cohorts, releases, configuration, or a reversible change.
7. **Reduce impact and learn:** Restore the user path first; afterwards improve instrumentation, dashboards, SLOs, or procedures if the investigation could not answer an important question.

Learning from an incident means examining system conditions: which design allowed failure to spread, which signal arrived late, which decision lacked evidence, and which coordination boundary was unclear. A blameless approach does not remove accountability; it helps the team find a change that can prevent recurrence, then assign an owner and track the work to completion. Newman uses Google's and Netflix's failure exercises to illustrate bringing engineers closer to operations and learning from outcomes. Those are examples from the book's context, not a requirement for every organization to copy their on-call model or toolset.

These steps do not require a cause to live in one service. An incident can combine a traffic change, insufficient capacity, and retries that add load. Consistent identity, time, and boundaries help evaluate co-occurring factors without overstating what the data proves.

Use the chapter’s final checklist to review the system. For each service, at minimum measure inbound response time; add error rates and application metrics; monitor response time and errors for every downstream dependency; collect metrics using shared conventions; send logs to a queryable central store; and monitor the operating system to find rogue processes and plan capacity. At the system level, combine host and application metrics; inspect metrics for the whole system, a service, and a host; retain enough history to see trends; centralize logs; propagate correlation IDs; and shape alerts and dashboards for the people expected to act.

The chapter’s closing proposal is to consider gathering operational and business events through a shared event-processing system. Details of batch/stream data and event routing are assigned to [the data-integration note](/en/notes/messaging/batch-stream-models-and-data-integration/); here the architectural question is simply which events must be available quickly enough to guide a decision after a release.

## 27. Check your understanding: which request stages should a dashboard distinguish?

Checkout p99 rises, but 5xx does not change. Which stages should a dashboard distinguish so the on-call engineer can separate the gateway, business processing, and dependencies?

**Answer:** At the top level, show end-to-end SLI from its chosen boundary, traffic, and error rate by route, region, and version. For investigation, break the trace into time received at the edge/gateway, waiting or processing within Checkout, each downstream call such as Pricing or Inventory, database/broker operations if instrumented, and the response time. Provide links to corresponding saturation, queue, and pool metrics and logs indexed by trace ID. If downstream operations ran in parallel, show overlap rather than summing span durations. One trace only says that this request passed through these stages; compare multiple requests/cohorts and test a hypothesis before naming a stage as the cause.

## 28. Read next

- [Setting backend requirements](/en/notes/system-design/backend-requirements-and-quality-attributes/) — quality attributes, basic SLIs/SLOs, and percentiles.
- [Latency, load, and queues](/en/notes/system-design/capacity-latency-and-queueing/) — latency, throughput, queueing, and saturation.
- [Replicas, load balancing, and sessions](/en/notes/system-design/replicated-services-load-balancing-and-sessions/) — health checks and routing among instances.
- [Timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) — deadlines, retries, and their effects on dependencies.
- [Service communication and contract boundaries](/en/notes/system-design/service-communication-and-contract-boundaries/) — correlation, events, and communication boundaries.
- [Serverless, FaaS, and event handlers](/en/notes/system-design/serverless-event-handlers-and-boundaries/) — telemetry across invocations.
- *Information Dashboard Design: Displaying Data for At-a-Glance Monitoring*, by Stephen Few — Newman’s recommendation for further reading on dashboard presentation.
- *Lightweight Systems for Realtime Monitoring*, by Sam Newman — Newman’s end-of-chapter recommendation for more on real-time monitoring event processing and routing.

## Sources and scope

- Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Finding the Bottlenecks,” physical PDF pp.96–98 (printed pp.82–84): four bottleneck families—disk I/O, network I/O, CPU, and memory; tracking frequently called/slow API methods; code profiling and database profiling/slow-query logs; Figure 6-1 illustrates a flame graph. Load testing and capacity discovery are covered in the capacity note; cloud-monitoring product names reflect the book’s publication period, not a current product list.
- Arnaud Lauret, *Designing Web APIs*, Chapter 6, PDF pp.103–104: check bottlenecks and load near expected peak before optimizing; avoid querying the database once per item in a request loop. The other throughput checklist items are routed to the capacity, index, cache, replica, and async-job notes.

- Sam Newman, *Building Microservices*, Chapter 8, “Monitoring,” physical PDF pp.175–188: collection and drill-down at host/service/system levels, application metrics, synthetic/semantic monitoring, correlation IDs, dependency cascades, standardization, and audience.
- Sam Newman, *Building Microservices*, Chapter 11, “Resilience,” physical PDF pp.230–231: failure exercises and organizational learning. DiRT/Netflix examples are kept in their publication context; they do not imply that one tool or operating model fits every team.
- Chris Richardson, *Microservices Patterns*, Chapter 11, physical PDF pp.378–412. R0394 reads pp.394–401: p394 Figure 11.8 pull configuration belongs to W154; pp.395–401 and Figures 11.9–11.12 belong to W153. R0402 reads pp.402–409: Figures 11.13–11.16 and Listing 11.1 cover trace instrumentation, metrics, exception tracking, and the chassis. R0410 reads pp.410–412: Figure 11.17 moves network hops and some telemetry into a service mesh; p412 version-based routing connects to W156 for deployment/release. R0413 begins Chapter 12. Nagios, Graphite, ELK, Spring/Zipkin, Micrometer/Prometheus, and mesh products are publication-era examples, not current tool recommendations.
- OpenTelemetry — [Observability primer](https://opentelemetry.io/docs/concepts/observability-primer/), [Metrics](https://opentelemetry.io/docs/concepts/signals/metrics/), [Logs](https://opentelemetry.io/docs/concepts/signals/logs/), [Traces](https://opentelemetry.io/docs/concepts/signals/traces/), [Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/), and [Profiles](https://opentelemetry.io/docs/concepts/signals/profiles/) — signal distinctions, spans/traces, aggregation/cardinality, context propagation, and code-level profiling; checked 2026-11-28.
- [Prometheus: Metric and label naming](https://prometheus.io/docs/practices/naming/#labels) — each unique label set creates a time series; avoid high-cardinality or unbounded labels such as user IDs and email addresses; accessed 2026-11-28.
- [Google SRE: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) — symptoms versus causes, black-box versus white-box monitoring, and the four golden signals; [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) — SLI/SLO/SLA definitions, user-centered indicator selection, percentiles, and error budgets; and [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) — burn rate, multiple windows, and alert trade-offs; [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) — how slow dependencies can amplify load and failures; accessed 2026-11-28.
- [Istio Ambient Mesh Overview](https://istio.io/latest/docs/ambient/overview/) and [Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — current examples of Layer 4/Layer 7 data planes, telemetry, proxies, and routing; accessed 2026-11-28. These distinguish current architecture from the book-era examples.
- Scope split for *Microservices Patterns* Chapter 11: security on pp.379–390 and externalized configuration on pp.390–394 are assigned to W154 alongside identity and secrets. R0394 reads p394 as the continuation of pull configuration, then moves to observability on p395; R0402 covers traces, metrics, exception tracking, and chassis; R0410 covers mesh network telemetry and the chassis boundary, while TLS-based IPC belongs to W154. Version-based routing on p412 belongs to W156. This note explains mesh observability without assigning business meaning to network telemetry.

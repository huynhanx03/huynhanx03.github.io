---
title: "Channels, Name Resolution, and Load Balancing in gRPC"
category: "Network"
tags: ["grpc", "channel", "service-discovery", "load-balancing", "health-check", "network"]
description: "Follow an RPC from its target URI through a resolver and policy to a backend; distinguish channels, connections, connectivity, application health, and keepalive."
updated: 2026-11-28
translationKey: "network/grpc-channels-resolution-and-load-balancing"
sources:
  - title: "gRPC Microservices in Go, Chapter 5, physical PDF pp.82–91 and 97"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Microservices in Go, Chapter 2, physical PDF pp.39–45"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Core Concepts"
    url: "https://grpc.io/docs/what-is-grpc/core-concepts/"
  - title: "gRPC Custom Name Resolution"
    url: "https://grpc.io/docs/guides/custom-name-resolution/"
  - title: "gRPC Custom Load Balancing Policies"
    url: "https://grpc.io/docs/guides/custom-load-balancing/"
  - title: "gRPC Service Config"
    url: "https://grpc.io/docs/guides/service-config/"
  - title: "gRPC Health Checking"
    url: "https://grpc.io/docs/guides/health-checking/"
  - title: "gRPC Keepalive"
    url: "https://grpc.io/docs/guides/keepalive/"
  - title: "gRPC Performance Best Practices"
    url: "https://grpc.io/docs/guides/performance/"
  - title: "gRPC-Go API"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC-Go: Anti-Patterns of Client Creation"
    url: "https://github.com/grpc/grpc-go/blob/master/Documentation/anti-patterns.md"
  - title: "gRPC-Go resolver package"
    url: "https://pkg.go.dev/google.golang.org/grpc/resolver"
  - title: "HTTP/2, RFC 9113"
    url: "https://www.rfc-editor.org/rfc/rfc9113.html"
---

An `Order` service needs to call `Payment`. Today there is one Payment server; as traffic grows, the system runs three replicas; tomorrow one replica may change its IP or leave the cluster. We want the application to keep calling the same logical destination without choosing an IP for every request.

In gRPC-Go, the application creates a **channel** represented by `grpc.ClientConn`. A channel is not one fixed TCP socket. It represents a call target and coordinates name resolution, underlying connections, a backend-selection policy, and connection state. This note follows those steps, then distinguishes load balancing from health checking and keepalive. It connects [TCP as a byte stream](/en/notes/network/tcp-service-byte-stream/) with [the lifecycle of a gRPC call](/en/notes/network/grpc-call-lifecycle-metadata-and-status/).

## Separate the application boundary from the RPC

The book begins with an Order-to-Payment call: the application uses a port, an adapter wraps the generated Protobuf client, and the adapter makes a remote RPC. The stub encodes the request and decodes the response; it does not turn the network call into a local function or make retries safe. The generated stub lifecycle, ports/adapters, and dependency injection are covered in [the note on ports and data boundaries](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) and [the note on consumer interfaces, wiring, and dependencies](/en/notes/go/consumer-interfaces-and-dependency-wiring/); serialization/status details are in [the gRPC call lifecycle note](/en/notes/network/grpc-call-lifecycle-metadata-and-status/). Here we follow the channel after the application creates its client. The book also recommends pinning a module version instead of relying on an unbounded “latest”; see [the Go modules and dependencies note](/en/notes/go/modules-dependencies-and-workspaces/).

Read and validate the target during startup, then construct the adapter and inject it into the Order service. In the two-service example, Order may be public while Payment resolves only inside the service network. An internal DNS name limits where traffic can be routed; it does not replace caller authentication or encryption. TLS and identity are covered in [the gRPC security note](/en/notes/network/grpc-security-and-interceptors/).

## One logical target can refer to several machines

A client can configure a target such as `dns:///payment.internal:8443`. The name `payment.internal` is a logical destination; the application does not need to hard-code every replica address into each call. A resolver interprets the target, finds current addresses, and supplies endpoints to gRPC. A custom resolver can also fetch endpoints from a service-discovery system and return service config.

Separating the service name from machine addresses lets the system add, replace, or remove replicas without reconfiguring every client at once. But DNS or service discovery answers only “where can I call?” It does not decide which RPC goes to which backend. That belongs to the load-balancing policy and the state of the underlying connections.

## A channel is a logical interface; a connection is a real path

A channel may have no connection while idle, one connection to one backend, or multiple connections when a policy connects to several backends. Keep these objects distinct:

| Object | Role | It is not |
| --- | --- | --- |
| Target | Describes where the client wants to call, such as `dns:///payment.internal:8443`. | One fixed IP or an open socket. |
| Resolver | Finds addresses from the target and may provide config; it updates when discovery changes. | The component that chooses a backend for each request. |
| Channel / `ClientConn` | A long-lived interface coordinating the resolver, policy, and connections. | One TCP connection. |
| Subchannel / connection | A path to a specific backend, usually carrying HTTP/2 streams. | The policy that balances all RPCs. |

An IP change therefore does not necessarily require the application to create a new stub. A resolver can provide new addresses to the policy; the policy creates or reuses a suitable subchannel; a picker selects a path for a later RPC. An old connection may remain while the update takes effect. The exact timing and connection lifecycle depend on the resolver, policy, and runtime.

## Follow an RPC from target to backend

Suppose the resolver returns three Payment endpoints: A, B, and C. The channel uses `round_robin`, and all three subchannels are `READY`. The resolver only provides addresses; the policy selects an eligible subchannel when a new RPC needs to be sent.

~~~text
ClientConn
  ├─ resolver(target) → [A, B, C]
  ├─ policy(round_robin) → picker
  └─ subchannels → A: READY, B: READY, C: READY

RPC 1 → A
RPC 2 → B
RPC 3 → C
RPC 4 → A
RPC 5 → B
RPC 6 → C
~~~

The six new unary RPCs in this example rotate among the backends. That divides the number of selections, not CPU, processing time, or bytes. If A handles each request in 5 ms while B takes 500 ms, round-robin can still result in very different actual loads.

A stream that has started remains attached to the backend carrying it. If that backend dies mid-stream, gRPC cannot move the remaining portion to another machine as if the stream had never begun. The application must handle the error and decide whether it can open a new RPC; an operation with side effects does not automatically become safe to retry.

## A resolver turns a name into connectable addresses

A target has a scheme and an endpoint, for example `dns:///payment.internal:8443`. The `dns` scheme selects the built-in DNS resolver. It resolves the hostname and reports addresses to gRPC. A custom resolver could fetch a replica list from a service registry. That list can change over time.

~~~text
target URI
  → resolver selected by scheme
  → [10.0.4.11:8443, 10.0.4.12:8443, 10.0.4.13:8443]
  → load-balancing policy
  → subchannels and picker
  → a new RPC is sent
~~~

When a replica is added, removed, or assigned a new address, the resolver can publish a new result. The policy adjusts its subchannels and picker; old connections may be retained or closed according to state. A client should not cache IP addresses forever when the resolver is responsible for refreshing discovery. A resolver can also publish new service config with an address update. Clients may receive changes at different times, so policy rollout need not be simultaneous; old connections may remain while the new configuration takes effect. The roles remain separate: the resolver supplies endpoints/configuration, while the policy uses them to select backends. If configuration seems ineffective, check the resolver, the config actually received, and the registered policy.

## pick_first and round_robin behave differently

`pick_first` tries addresses in order and uses the first backend it can connect to. If that backend remains usable, many RPCs may continue through it. Multiple DNS addresses do not mean requests will be split evenly.

`round_robin` connects to eligible backends and rotates among ready subchannels for new RPCs. With three replicas all `READY`, new unary calls may go A, B, C, A, B, C. Calls already in progress and open streams are not moved mid-flight.

| Question | `pick_first` | `round_robin` |
| --- | --- | --- |
| How are multiple addresses used? | Selects the first address it can connect to. | Selects among eligible backends. |
| Several new unary RPCs | They may all go to one backend. | They rotate among ready backends. |
| What it does not know by itself | The backend's business-processing capacity. | Queue depth, RPC cost, and duration. |

Round-robin is useful when new RPCs should be distributed across equivalent endpoints. If selection must account for queue length, region, or capacity, the system needs a policy or proxy with access to those signals; this policy does not infer CPU load or business latency.

## Configure a policy for a target

A service config can select a policy for a target. This JSON illustrates round-robin:

~~~json
{
  "loadBalancingConfig": [
    {
      "round_robin": {}
    }
  ]
}
~~~

The gRPC-Go example below assumes the application has prepared trusted TLS credentials and generated client/request types. Imports are omitted. It shows channel creation and reuse; it has not been run as a standalone program.

~~~go
func newPaymentClient(
    credentials credentials.TransportCredentials,
) (*grpc.ClientConn, paymentv1.PaymentServiceClient, error) {
    conn, err := grpc.NewClient(
        "dns:///payment.internal:8443",
        grpc.WithTransportCredentials(credentials),
        grpc.WithDefaultServiceConfig("{\"loadBalancingConfig\":[{\"round_robin\":{}}]}"),
    )
    if err != nil {
        return nil, nil, err
    }

    return conn, paymentv1.NewPaymentServiceClient(conn), nil
}
~~~

`grpc.NewClient` creates a channel lazily: calling it does not prove that a socket has opened or that the server is reachable. The first RPC triggers connection work. Create a channel once at the application startup boundary, reuse its stub for requests, and close the channel when the application shuts down. Creating a new `ClientConn` for every RPC loses reuse and increases connection churn.

**Check the version when reading the book's code:** Listing 2.2 uses `grpc.Dial`. In current gRPC-Go, `grpc.Dial` is deprecated; `grpc.NewClient` is the recommended API. Both return a logical `ClientConn`, but `grpc.Dial` starts connecting immediately while `grpc.NewClient` performs no I/O during construction. Their default resolvers also differ (`passthrough` versus `dns`). Therefore, successfully constructing a client does not prove that a backend is ready; set a deadline on the RPC and handle that call's status/error.

The client factory returns the connection so the composition root can own its lifetime. Close it once when the process stops, not after each RPC:

~~~go
func run(credentials credentials.TransportCredentials) error {
    conn, paymentClient, err := newPaymentClient(credentials)
    if err != nil {
        return err
    }
    defer conn.Close()

    return serve(paymentClient)
}
~~~

Here, `serve` represents the application's serving lifetime; when it returns, `defer` closes the connection and the channel's underlying connections.

Service config can come from the application or resolver. The exact configuration also depends on registered policies and the gRPC-Go version; confirm what the real client receives instead of assuming every language interprets the same string identically.

In the Order/Payment example, Payment is Order's private dependency, not a public address for a frontend to call directly. Reading the target from configuration lets environments change without changing business logic; the adapter still translates application requests into RPCs. The Go notes linked above cover wiring details.

## Client-side and proxy load balancing

With client-side balancing, the resolver returns several endpoints and a policy in each client chooses a backend for a new RPC. A client can use the connection state it observes, but every client needs suitable endpoints/configuration.

A proxy gives clients one destination and manages backends centrally. In return, it adds a hop and becomes another component to scale, observe, and recover. Ask which layer the proxy balances at:

| Balancing method | Selects a backend for | Consequence |
| --- | --- | --- |
| L4 by connection | One TCP connection. | Multiple HTTP/2 RPCs can share a connection and be pinned to one backend. |
| L7 with gRPC/HTTP/2 awareness | It may select an upstream at RPC boundaries. | The proxy must handle streams, deadlines, and retry semantics correctly. |
| Client-side policy | A new RPC in a channel. | An open stream stays on its original backend; each client needs suitable resolution/configuration. |

Table 5.1 adds an operational comparison: server-side balancing is often easier to configure at the client and hides the backend list, but it adds a hop and can become a bottleneck if proxy capacity does not keep up. Client-side balancing avoids a central proxy on the data path and avoids depending on one load balancer, but each client implementation needs a suitable resolver, health/load signals, and policy. These are topology-dependent trade-offs, not guarantees: a proxy can run as multiple replicas, while clients may share a library or still depend on a control plane for addresses.

Not every server-side load balancer selects a backend for each RPC. If L4 selects a machine once per TCP connection, a long-lived HTTP/2 connection may carry many RPCs to the same server. Per-RPC distribution requires a proxy that understands gRPC/HTTP/2 or client-side endpoint selection.

A long stream carrying thousands of messages is still one RPC attached to its selected backend. Distributing RPC counts does not distribute message counts or duration; this affects the choice between client round-robin, an L7 proxy, and key-based sharding.

## Connection state is not application health

gRPC tracks connection states such as `IDLE`, `CONNECTING`, `READY`, `TRANSIENT_FAILURE`, and `SHUTDOWN`. They describe what the runtime observes about the connection path, not whether the service has enough workers, database connections, or business quota to handle a request.

| State | Meaning from the client side |
| --- | --- |
| `IDLE` | No connection is currently serving; the runtime may start connecting when needed. |
| `CONNECTING` | A connection to an endpoint is being established. |
| `READY` | A connection path is currently available for RPCs. |
| `TRANSIENT_FAILURE` | The last connection attempt failed; the runtime may retry after backoff. |
| `SHUTDOWN` | The channel/connection has been shut down and accepts no new RPCs. |

These states describe a moving process, not a service health score. A connection can be `READY` while a handler returns errors because the database is overloaded. Conversely, the application can be healthy while the client is reconnecting after a network interruption. `READY` is a snapshot; the state can change immediately after a picker selects the backend.

`WaitForReady` can let an RPC wait for a channel to recover, but the call still needs a deadline. Waiting forever turns a failure into a queue consuming goroutines and memory. If a request has a short deadline or is no longer useful, failing early may be more appropriate.

## Health checks report service readiness

The gRPC health service lets a server report `SERVING` or `NOT_SERVING` for the whole service or a named service. The application server must update the state when serving conditions change; the library cannot know whether a database, queue, or business quota is healthy.

A client can call `Check` once or open `Watch` for updates. If health checking is configured and the policy supports it, the picker may exclude a backend not reporting `SERVING` from new RPCs. The gRPC guide notes that some policies, such as `pick_first`, may disable client-side health checking when it does not fit the policy. The health endpoint, client configuration, and compatible policy must all be present; an endpoint alone does not remove a server from traffic.

Readiness conditions also need to match the service's promise. Checking only that the process is alive misses a failed required dependency. Depending on every optional downstream service can remove all replicas because a secondary dependency is slow. Choose signals that reflect the requests the service actually promises to handle.

## Keepalive PING tests the connection path, not the business operation

HTTP/2 keepalive sends PING frames to check whether the peer/connection path still responds. A PING ACK does not prove that a handler can run, a database write succeeded, or health status is `SERVING`.

| Mechanism | What it observes | What it does not prove |
| --- | --- | --- |
| HTTP/2 PING | The peer responds within the timeout. | The handler and business dependencies are ready. |
| gRPC health `Watch` | The server reports serving status. | A particular RPC will succeed. |
| A real RPC with a deadline | One operation's result/status. | Later calls will have the same outcome. |

The gRPC guide recommends avoiding keepalive without active calls and avoiding client intervals much below one minute unless the service owner agrees. For illustration, suppose a client sends a PING every 30 seconds and waits at most 10 seconds for an ACK, while the server requires at least 60 seconds between PINGs when no RPC is active. The client violates the policy, so the server may send GOAWAY `too_many_pings`. These values show why the configurations must agree; they are not recommended defaults. `Time` is the sending interval; `Timeout` is how long to wait for an ACK; server policy also controls whether PINGs are allowed without an active stream.



## Trace an address change and a replica that stops serving

Initially, the resolver returns A, B, and C; the policy is `round_robin`; health watching is active; servers report `SERVING` and subchannels are `READY`. Six new unary RPCs go A, B, C, A, B, C.

Then B runs out of database connections and updates health to `NOT_SERVING`. When the client receives the `Watch` event, the policy may stop selecting B for new RPCs. Calls already running on B do not move to A or C. If B only stops answering PINGs, keepalive may detect a dead connection; if PINGs are acknowledged while the database hangs, the connection can look alive while RPCs fail.

Service discovery then replaces B with D. The resolver updates the list to A, C, and D; the policy creates or reuses a subchannel and updates its picker. The application still uses the same target and stub. When D appears depends on refresh, connection establishment, and policy; clients need not switch at the same time.

## Check your understanding: does a stable connection distribute load evenly?

No. A stable TCP connection can carry all HTTP/2 RPCs to one backend, especially with L4 connection balancing or `pick_first`. Client-side `round_robin` can distribute new unary RPCs among ready subchannels, but it does not evenly distribute processing time, CPU, or messages in a stream.

To trace a call, identify the target; endpoints returned by the resolver; service config and policy; eligible subchannels; RPC type; whether health checking is active; and whether load balancing happens at the client, L4, or L7. Then conclude which backend receives the request and which signal can change the selection.

## Place configuration at the operations boundary

Use a long-lived channel for a target/policy and create/close it at the composition root. `pick_first` fits when there is one logical endpoint or a proxy already balances it. Client-side `round_robin` fits when the resolver exposes replicas directly and clients are allowed to choose. If selection needs load, priority, or locality signals, verify that the policy/proxy has those signals.

Record how the resolver updates endpoints, who provides service config, how the server updates health, which keepalive policy applies, and how long streams are handled when a backend leaves. These mechanisms do not replace deadlines, retries, or idempotency: if the connection breaks after the server writes data, the client may still not know whether the operation committed. See also [deadlines, cancellation, and retries in gRPC](/en/notes/network/grpc-deadlines-cancellation-and-retries/).

## Source notes

The service-discovery introduction in Chapter 2, physical PDF pp.39–45, and the channel, resolver, policy, service-config, health-checking, and keepalive material in Chapter 5, pp.82–91 and 97, of *gRPC Microservices in Go* are checked against current gRPC/gRPC-Go documentation. Older API behavior in the book is not presented as the default for new applications.

## References

- [gRPC Core Concepts](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [Custom Name Resolution](https://grpc.io/docs/guides/custom-name-resolution/)
- [Custom Load Balancing Policies](https://grpc.io/docs/guides/custom-load-balancing/)
- [Service Config](https://grpc.io/docs/guides/service-config/)
- [Health Checking](https://grpc.io/docs/guides/health-checking/)
- [Keepalive](https://grpc.io/docs/guides/keepalive/)
- [Performance Best Practices](https://grpc.io/docs/guides/performance/)
- [gRPC-Go ClientConn API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go resolver package](https://pkg.go.dev/google.golang.org/grpc/resolver)
- [HTTP/2 PING and GOAWAY frames, RFC 9113](https://www.rfc-editor.org/rfc/rfc9113.html)

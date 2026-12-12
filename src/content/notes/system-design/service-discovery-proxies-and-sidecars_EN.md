---
title: "Service Discovery, Proxies, and Sidecars"
category: "System Design"
tags: ["system-design", "service-discovery", "proxy", "sidecar", "ambassador", "adapter"]
description: "Follow a changing service address to understand endpoint discovery, proxy routing, sidecars that add capabilities, and adapters that translate interfaces."
updated: 2026-11-28
translationKey: "system-design/service-discovery-proxies-and-sidecars"
draft: false
---

A process may know a service’s IP address at startup, but that address does not have to last for the lifetime of the application. A Pod can be replaced, a host can leave the cluster, or an operations team can move a database to another environment. If every application embeds its own address list, each topology change forces many consumers to update and redeploy.

We will follow a request to a service whose replica has just changed address. Along the way, we will separate four activities often grouped under “discovery”: publishing a service and its endpoints, finding an endpoint, choosing a destination for a request, and handling a connection when an old endpoint can no longer serve. Then we will compare three patterns that run beside an application: a **sidecar** adds a capability, an **ambassador** mediates outbound calls, and an **adapter** translates an interface.

You should know [how a request travels over a network](/en/notes/network/api-communication/) and [how services own data, contracts, and lifecycles](/en/notes/system-design/service-communication-and-contract-boundaries/). This note focuses on topology, proxies, and failure boundaries; it does not replace [API gateways and BFFs](/en/notes/system-design/api-gateway-bff-and-composition/), which address client-facing APIs and response composition.

At the end of Chapter 4, the book stresses that patterns let teams reuse experience and share solutions, not only code. Part II then moves from containers on one machine that share local resources to services on multiple nodes communicating over a network; calls can run in parallel and synchronization is looser. This note examines helpers placed beside an application. The wider trade-offs between monoliths and microservices are in the [backend architecture case study](/en/notes/system-design/backend-design-case-study/).

## An IP address is not a service’s durable identity

Suppose `Catalog Service` has three running replicas. At first, the application calls `10.2.0.7:8080`. When that replica is replaced, its new address might be `10.2.1.12:8080`. If the application remembers only the old IP, its next request still goes to a place that no longer serves it.

A system needs a stable **logical name** such as `catalog`, then a way to associate that name with the addresses currently considered members of the service. It helps to name four steps separately:

| Step | Question | Example |
| --- | --- | --- |
| Registration or membership publication | Which endpoints belong to `catalog`? | A controller selects Pods with matching labels |
| Lookup or discovery | Where does a client get the current endpoints? | Resolve DNS, query a control plane, or receive a registry list |
| Destination selection | Which endpoint receives this request? | A proxy chooses one address from the set it knows |
| Request forwarding | Who opens the connection and sends the request? | The client, a nearby proxy, or a shared proxy |

Systems may combine these steps in one component, but combining them does not make them the same responsibility. DNS may tell a client which name resolves; it does not necessarily decide which replica receives each request. A service broker may select or connect to an environment-specific way of providing a database; that is broader than looking up a current IP address.

DNS also has its own update delay. The book illustrates environment-specific names in the form `<service>-<environment>.musiccorp.com`, such as the Accounts service in production. Separate DNS environments can make the same logical name resolve to different machines in staging and production, but the team must manage additional zones, resolvers, and per-environment configuration. If a service has only one host, its name can point directly to that host; when multiple instances change frequently, a stable name will usually point to a load balancer so a server-side layer can update the backend set.

TTL and resolver/client caches determine when a client sees a new answer; some runtimes also keep their own DNS results. Round-robin DNS only rotates addresses in a lookup answer. It does not observe the outcome of each request or guarantee that every client stops using a failed host as soon as it becomes unavailable. With client-side discovery, the application receives membership and chooses a destination; with a load balancer, the client calls a stable address and a server-side layer chooses the backend. The approaches differ in where the list lives, where health is applied, and who owns updates. See also [DNS, caching, and TTL](/en/notes/network/dns-resolution-and-caching/) and [DNS and service discovery](/en/notes/network/local-name-resolution-and-service-discovery/).

## Kubernetes keeps the logical name while the Pod list changes

In Kubernetes, a `Service` describes a logical endpoint and a set of backends, usually selected by a selector. Pods can be created or deleted while the Service name and ClusterIP stay the same. A controller watches matching Pods and updates `EndpointSlices`; in-cluster proxies use endpoint information to route traffic. The application does not need to keep a list of Pod IPs.

A client can use DNS to resolve a Service name, or an application/proxy can read `EndpointSlices` when it wants to choose a backend itself. These are two ways to obtain information, not the same load-balancing behavior. With a headless Service, DNS can return individual Pod addresses; the client then has to choose an endpoint and handle changes to the address set. Kubernetes documentation describes a Service as a stable endpoint and an EndpointSlice as the current membership information for that service.

A resolvable name does not mean that every connection will be distributed evenly, or that one request always reaches the same Pod. The result depends on Service type, network proxy, DNS cache, client, and distribution policy. If an application queries the API server for endpoints itself, it also needs access rights, an update strategy, and a bound on stale data.

## A registry can let a service register itself at startup

A runtime service registry (RSR) stores published service instances so consumers can look them up at runtime. In a self-registration model, each instance registers at startup, sends periodic heartbeats, and asks to be removed during a controlled shutdown. A registration may include a URL, service name, version, media types, profile, API-definition links, and searchable tags. If a process crashes before it can unregister, the registry needs to expire the record or mark the instance down after its heartbeat deadline.

The registry stores each running instance or cluster, not just one row for a service name. The same service can have instances in different regions, appear in more than one registry, or run several versions at once. A consumer must choose an instance compatible with the required version and policy; finding an address does not decide which version to call.

A registry can also help a service find its own dependencies. For example, `computeInterest` can query the registry for the versions of `taxTable` and `federalRates` it needs. If the registry is reachable over a network, authenticate registration; tags, profiles, and API-definition links help find the right service but do not replace contract checks or authorization to call it.

Distinguish this model from membership maintained by a control plane. In Kubernetes, an application usually does not self-register its `Pod` in an RSR as in the Cookbook recipe: a controller tracks Pods matching a Service and updates `EndpointSlice`. DNS, a registry, and EndpointSlice may all help locate endpoints, but their lifecycles and owners differ. Do not implement both self-registration and control-plane registration until you have named the source of truth.

A heartbeat is not a promise that a request will succeed. The registry knows only that a signal arrived within a chosen timeout; an endpoint can fail immediately after the ping. Unregistering during shutdown tries to reduce how long a stale endpoint remains advertised, but it is not guaranteed because a process can crash or lose network access. Callers still need deadlines, stale-endpoint handling, retries that respect operation semantics, and authorization checks.

### Application-level and platform-provided discovery place responsibility differently

| Model | Who updates the registry? | How does a client find and select an instance? | Main benefit and cost |
| --- | --- | --- | --- |
| Application-level | An instance registers itself; it may send heartbeats or publish a health-check URL | A client library queries the registry, may cache the list, and selects an instance using round-robin or random choice | Can connect services across deployment platforms; requires a suitable library per language/framework and an operated registry |
| Platform-provided | A platform registrar registers the instance | The client calls a stable service name or VIP; a platform router queries the registry and balances requests | Services and clients need little discovery code and can use different languages; it covers only workloads managed by that platform |

The two models assign ownership differently. With application-level discovery, a client receives endpoint membership and must decide how long to cache it, how to select an instance, and how to handle stale addresses. With server-side discovery, the client sends to a router; the platform selects a backend and owns registry updates. Richardson recommends platform-provided discovery when it fits because services and clients do not need separate discovery libraries. The “when it fits” condition matters: if some workloads run outside that platform, its internal mechanism may not see them. Netflix Eureka, Ribbon, and Spring Cloud in the book are examples from its publication context, not a current recommendation list.

An RSR is for **runtime, machine-to-machine discovery**; an API catalog or portal usually helps people or tools find APIs during design, integration, or operations. The two layers can connect metadata and API definitions to running instances, but a catalog does not replace a registry that updates health and addresses, and a registry does not replace contract documentation. See [API descriptions and catalogs](/en/notes/go/api-openapi-design-and-reusable-schemas/).

The book’s examples show that a registry is not one protocol. The details below describe how the chapter presents them at publication time; use them to understand architecture choices, not as a ranking or current product recommendation.

| Book example | Illustrated mechanism | What the application team still needs to understand |
| --- | --- | --- |
| ZooKeeper | An ensemble of at least three nodes stores a hierarchical tree; clients can write, read, and watch for changes. As a general-purpose coordination service, it can underpin a registry or configuration. | The application still needs a shared representation for services and membership, a client response to watches, and behavior when quorum is unavailable. Leader election and distributed coordination are difficult to implement correctly; the book’s example is not a reason to build a consensus algorithm yourself. |
| Consul | It can be queried through an HTTP API or DNS, including SRV records; the chapter also describes health checks. Serf provides cluster membership and detects members leaving, while Consul uses that information for discovery and configuration. | Endpoint discovery depends on registration, health checks, and membership being updated; lookup data can still be stale when clients or networks receive changes slowly. |
| Eureka | The registry is accessed through REST; Netflix’s Java client can query instances and distribute requests, for example with round robin. | Client-side discovery moves instance selection into a client library. A Java system may share a library, while a polyglot system needs compatible clients and must keep their behavior aligned. |

The book also illustrates custom discovery using AWS virtual-machine metadata: tag instances with values such as service, environment, and version, then query the cloud API for matching instances. A CLI, dashboard, health endpoint, and alerts about dependency changes help the team see the system it operates. This reuses an available metadata source, but makes tag conventions, query permissions, data freshness, change notification, and failed-endpoint reporting the team’s responsibility. If metadata is refreshed periodically, clients may keep using an old list; if no one owns dependency updates, a dashboard will not correct the data by itself.

So ask who updates membership, whether clients learn about changes through watches or polling, how long stale cache entries live, and who owns the gap when the source has not yet reflected a failed instance. Coordination, lease, and fencing guarantees belong in [ownership, leases, and fencing](/en/notes/system-design/ownership-leases-election-and-fencing/).

*Source: Mike Amundsen, **RESTful Web API Patterns and Practices Cookbook**, Chapter 5, Recipe 5.13, PDF pp.244–247. Recipe 5.16 p257 also names a registry as a way to find a fallback instance; retry and fallback are explained in [the HTTP-client note](/en/notes/go/http-clients-deadlines-and-retry-safety/). This is the book’s proposed self-registration pattern; the Kubernetes section above describes the current control-plane mechanism.*

## A discovered endpoint can still stop serving

Discovery answers “which addresses are being published?” It cannot guarantee that an endpoint will remain healthy between lookup and request arrival. This is a normal race in a distributed system.

Suppose a proxy beside `Catalog Service` has just received a set containing `10.2.0.7` and `10.2.0.9`. Pod `.7` then becomes unready; Kubernetes updates the `EndpointSlice` so the proxy should stop choosing it for new requests. But the proxy may not have received the update yet, or an existing TCP connection may still point to `.7`. A request can fail before the proxy sees `.12` as a replacement.

| State | What Kubernetes does | What it means to the caller |
| --- | --- | --- |
| Startup has not completed | A startup probe delays liveness/readiness probes until the application starts | Do not conclude that the process is broken just because it is not ready immediately |
| The container runs but temporarily should not receive traffic | A failed readiness probe marks the Pod unready and removes it from matching Service endpoints | Stop sending new requests to the Pod; it does not necessarily need a restart |
| The process is deadlocked or cannot recover by itself | After enough failed liveness probes, kubelet restarts the probed container | This is a restart decision, not a cure for a slow or unavailable external dependency |

An in-flight request on an old connection does not move to a new connection when endpoint membership changes. A proxy or client must detect the failure, refresh its targets according to its update mechanism, create a connection, and retry only within the remaining deadline. Safe retries depend on the operation; a read `GET` is usually easier to repeat than a write without an idempotency key. See [HTTP client deadlines and retry safety](/en/notes/go/http-clients-deadlines-and-retry-safety/).

Readiness also does not prove that every downstream business dependency is working. If readiness depends on every database, cache, and other service, an external outage can remove an entire set of Pods from traffic and overload what remains. Liveness should target a process that cannot recover by itself, such as a deadlock; do not restart an application only because a dependency is temporarily slow. This is why discovery, readiness, and liveness need different contracts.

## A sidecar adds a capability beside an application

A **sidecar pattern** pairs two containers: the application container owns the core logic, while the sidecar adds or improves a capability, sometimes without the application knowing that the helper exists. They are scheduled and deployed as one atomic group, such as a Kubernetes Pod. The app and sidecar live on the same machine and can share a hostname/network namespace and any resources explicitly configured for sharing. Without the application container the workload has no primary function; without the sidecar the app may still run but lose the capability the helper provides.

The book describes containers in a Pod as sharing some resources. For current Kubernetes, be specific: containers in the same Pod share a network namespace; files are shared only through mounted volumes; observing another container’s processes requires suitable PID namespace configuration. “Same Pod” does not automatically make every file or namespace shared.

Kubernetes also has a **native sidecar** with its own lifecycle: declare the helper in `initContainers` and set `restartPolicy: Always`. It keeps running after initialization; Kubernetes preserves init-container startup ordering, stops the main application first, and then stops the sidecar. Native sidecars have been stable since Kubernetes v1.33 and do not prevent a `Job` from completing once its work container has finished. This is Kubernetes-specific behavior, not a requirement for every sidecar pattern.

The book’s HTTPS example starts with an old web service that speaks only HTTP, while the build system used to compile it no longer works. The existing binary and old Linux user space can be kept in a container on a newer kernel, but porting the application to serve HTTPS would take more effort. An nginx sidecar uses the same network namespace: it accepts HTTPS at the Pod’s external address, terminates TLS, then proxies HTTP to the service listening on `127.0.0.1`. This avoids modifying or rebuilding the application; the HTTP segment still stays on the container group’s internal loopback, so its trust boundary must be understood.

A sidecar can also bring API-managed configuration to an application that only reads a file. The configuration manager compares the API’s configuration with the file on a shared volume, writes the new version, then tells the app to apply it. The application may watch the file or receive `SIGHUP`. If it only reads the file at startup, the book also describes sending `SIGKILL` so the orchestrator restarts the application and loads the new configuration; that choice interrupts service and is not a graceful reload. A configuration API makes automated pushes and rollback easier than logging in to each machine, but the sidecar still needs to validate bad configuration and define how to return to a known-good version.

| Need | Sidecar example from the book | Boundary to understand |
| --- | --- | --- |
| Add HTTPS | A proxy such as nginx terminates TLS and sends traffic to an HTTP server on loopback | Plaintext on the internal path still needs a suitable trust boundary; ingress TLS does not protect every other path |
| Synchronize configuration | A configuration manager updates a shared file and triggers reload | The app must support that reload mechanism; define write ordering, validation, and recovery from bad configuration |
| Inspect processes | `topz` uses a shared PID namespace to report processes and resource use, then exposes a `/topz` interface | Process visibility expands the trust boundary; the helper still uses workload CPU and memory |
| Synchronize code | The PaaS illustration uses a Node.js app with `nodemon`; its sidecar shares files, runs `git pull`, waits 10 seconds, and repeats | This demonstrates shared files and automatic reload; runtime code fetching is not a safe release pipeline by itself |

The `topz` example solves an operations problem in a reusable way: instead of asking every team to write a `/topz` endpoint or a plugin for each language, one container can inspect the app’s PID namespace and provide a consistent interface. An orchestrator can also add that helper to workloads automatically. The cost is another container and an API that is less tailored to each application; a handwritten solution can be smaller or faster when a workload has extreme performance needs.

The book’s command attaches the `topz` container to the application’s PID namespace and exposes its interface on port 8080. This is a Docker example from the book’s publication era; the image tag below illustrates configuration, not a recommendation to run an old image:

```sh
docker run --pid=container:${APP_ID} \
  -p 8080:8080 brendanburns/topz:db0fa58 \
  /server --addr=0.0.0.0:8080
```

Then open `http://localhost:8080/topz`; choose another helper port if the application already uses 8080. The important detail is that sharing the PID namespace must be requested explicitly; running two containers beside each other does not by itself grant process visibility.

The PaaS example shows a different flow: a Node.js app uses `nodemon` to reload when files change, while the sidecar synchronizes a repository through a shared volume. The book’s sample loop runs `git pull` and then `sleep 10`; it could be changed to pull a specific branch instead of the branch tracked by `HEAD`. The code is intentionally short for readability. It explains the path from Git to the filesystem to the app, not a safe modern release process:

```sh
while true; do
  git pull
  sleep 10
done
```

A sidecar fits when the added capability belongs close to one application instance: configuration, certificates, local proxying, logs/metrics, or an operations helper. If many clients need the same external API, or one place needs to compose business responses, compare with [an API gateway or BFF](/en/notes/system-design/api-gateway-bff-and-composition/) instead of calling everything a sidecar.

## A reusable container still needs a clear contract

The book treats a container like a function: the image is the implementation, while environment variables or command-line arguments are its inputs. An HTTPS sidecar needs the certificate path and the application server’s port; a configuration manager needs a synchronization interval. Both environment variables and command-line arguments work, but the book prefers environment variables; an entrypoint can use them to create `nginx.conf` or configure the program inside. Without the necessary inputs, the same image is hard to reuse across applications.

A container’s contract is broader than its parameter list. It includes which ports are open, which files are read or written, which APIs the container calls, which APIs it exposes, which formats are accepted, which reload signal is sent, and the unit of each value. Renaming `UPDATE_FREQUENCY` to `UPDATE_PERIOD` can stop existing users from starting the helper. Changing the input from a number of seconds to a string with units such as `10 m` can also break existing configuration. Even if unitless numbers are still accepted, changing `10` from 10 seconds to 10 milliseconds can multiply calls to the configuration service without producing a parse error. That is still an API and behavior change users need to know about.

A Dockerfile can describe part of how an image works. `EXPOSE 8080` is optional, but it is a useful way to show which port the image uses; a comment should explain which service listens there. `ENV PROXY_PORT 8000` sets a default and can be documented in the Dockerfile itself. `LABEL` records metadata such as the maintainer, website, and image version. The book’s example uses `org.label-schema.vendor`, `org.label.url`, and `org.label-schema.version` from the **Label Schema** convention of its publication era; values from a shared label set let multiple tools read the same metadata to display, monitor, or use an image. Teams can add labels of their own when needed. These instructions help operators discover how to use an image; they do not replace documentation for inputs, required permissions, external service interactions, upgrades, and failure behavior. The image owner and compatibility responsibility should also be clear.

A shared sidecar can give applications in different languages one operations interface and avoid each team implementing a different version. In exchange, a general container may fit a special application less closely, consume resources, increase image size, and require its own upgrade process. In-process code can be smaller and faster for one application; a separate helper can be reused and released independently. Choose by long-term operating cost, not only by lines of code.

In current Kubernetes, a restartable sidecar is declared as an init container with `restartPolicy: Always`; the feature has been stable since v1.33 and was first available in v1.28. This is a specific Kubernetes implementation, not a universal definition of the pattern in the earlier-published book. A sidecar still shares Pod scheduling and resource allocation; its probe/readiness can affect the Pod’s ready state.

In summary, a sidecar pairs a helper with an application on one machine to add a capability. It is especially useful when changing an old application would be too costly, but it can also package a shared utility as an independent container. Reusing that utility across applications makes behavior more consistent and reduces the effort of building a separate implementation each time; the team still has to maintain the helper’s contract, permissions, and lifecycle. Later chapters extend the idea of reusable containers with other roles, such as ambassadors.

## An ambassador mediates outbound requests

An **ambassador** is a local proxy that the application calls as if it were the target service. The proxy receives the request, applies connection or routing logic, and sends it to the external service. The application can keep speaking through a stable local interface while the ambassador is responsible for knowing the current target.

In the Redis example, the application always connects to `localhost:6379`. Twemproxy receives each command, uses configured hashing and shard membership to decide which Redis instance gets the key. In the service-broker example, the application always connects to a local MySQL address; the ambassador finds a database appropriate for the environment, such as a SaaS database in a public cloud or an instance created by the organization in a private cloud.

A request follows this path: **application → stable local address → ambassador → external target → ambassador returns the result**. The app and proxy are closely coupled and usually run on one machine or in one Pod. Because the proxy sits on the request path, the app still depends on it for outbound calls; if the proxy stops, the app process may remain alive while calls through it fail. In return, the application does not need to contain all destination-selection logic, and the proxy can be reused by several applications.

A service broker is broader than DNS lookup: it can choose or connect to a service based on the environment. Kubernetes Service, in contrast, creates a logical name and endpoints for workloads in the cluster; it does not provision a managed database or implement the whole service-provisioning workflow.

In the book’s diagram, the application always opens a connection to `localhost:3306`; the ambassador consults the service broker for the current environment, obtains the appropriate MySQL service information, and connects to that instance. The same application can therefore keep a stable local configuration when moving between a public cloud and a private cloud. The book calls the lookup step *service discovery*, but the broker example can also involve selecting or creating a service; it does not define a specific broker protocol.

There are two places to put shard routing logic. A distributed service on the server side can receive requests and route to a shard; this reduces client logic but makes the central service more complex. A client-side ambassador puts the proxy beside each application; this complicates client deployment but simplifies the shard service. The choice depends on which team owns the logic, whether the application is easy to change, and whether the organization prefers one shared proxy or multiple local proxies.

### HTTP/2 and HTTP/3 reduce transport overhead, not API work

HTTP/2 keeps a connection persistent and multiplexes multiple request/response streams on it; HTTP/3 maps HTTP semantics over QUIC with stream multiplexing. A proxy that terminates two connections can negotiate different protocol versions on each hop, so “the client uses HTTP/2” does not prove that the proxy-to-service hop does too. These versions can reduce connection and stream-wait overhead, but they do not remove sequential dependencies, excess payloads, expensive queries, or authorization checks in a service. Optimize the contract and measure the whole flow; see [HTTP layers and connections](/en/notes/network/http-messages-semantics-and-connections/), [HTTP/2 multiplexing and streams](/en/notes/network/http2-framing-streams-and-flow-control/), [designing APIs around use cases](/en/notes/go/api-capabilities-use-cases-and-resources/), and [query budgets](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for reducing calls and data at the right layer.

## A shard proxy chooses where a key lives; it does not manage the data

Sharding splits data into disjoint pieces on several machines. A proxy can compute a shard from a key; the book’s example configures a hash function, consistent-hash distribution, and host ejection after a failure threshold. The client still sends commands to one local address, while the proxy sends each key to the configured shard.

The book’s Redis example makes that contract concrete. A `StatefulSet` creates three Redis replicas with ordinal names; a headless Service (`clusterIP: None`) provides per-replica DNS names such as `sharded-redis-0.redis`. Twemproxy listens on `127.0.0.1:6379`, while its configuration specifies how to hash keys, how to distribute them with consistent hashing, and which three shards to use:

```yaml
redis:
  listen: 127.0.0.1:6379
  hash: fnv1a_64
  distribution: ketama
  auto_eject_hosts: true
  redis: true
  timeout: 400
  server_retry_timeout: 2000
  server_failure_limit: 1
  servers:
    - sharded-redis-0.redis:6379:1
    - sharded-redis-1.redis:6379:1
    - sharded-redis-2.redis:6379:1
```

The important boundary is that the application knows only the local endpoint; the proxy holds the configuration that maps keys to shards. Timeout, hash, distribution, and host-ejection values are operational policies that must be understood for the proxy version in use; they do not guarantee that every request succeeds. In the example, a Kubernetes `ConfigMap` supplies the configuration to a Pod, where the application container sits beside Twemproxy and shares its network namespace. The book’s manifest uses an old Kubernetes API such as `apps/v1beta1`; read it to understand the topology, not as a current deployment manifest.

That solves **routing** only. The proxy does not copy data, decide how to recover a shard, or guarantee that data has moved when the shard set changes. If the hosts or distribution algorithm change, keys may map elsewhere; the system needs a migration plan or a read strategy during the transition. See [distributed transactions and partitioning](/en/notes/database/distributed-transactions-and-partitioning/).

A proxy may eject a host after repeated failures and try it again after a configured interval, but a request already sent to that host can still fail. “The proxy has a host list” does not mean “every key is always available.” Understand behavior for an in-flight command, open connection, returning host, and existing key location before treating the proxy as a complete database cluster.

## Request splitting tests a new version without changing the client

An ambassador can also send part of the traffic to an experimental version. The book’s example directs 90% of requests to the existing service and 10% to a candidate. IP hashing helps a stable IP usually stay with one branch, rather than a user switching back and forth between versions.

An IP address is not always a user identity: many people may share NAT, and a phone may change networks. If a user needs stable experiment assignment, choose a key that fits the assignment goal and privacy policy.

Another form is **shadow traffic**: send a request to production and to the candidate, but only return the production response to the caller. This lets a new version process near-real load without exposing its response to users. The request still consumes resources, may carry sensitive data, and may cause side effects if the handler writes. Shadowing is appropriate only when requests are filtered, data is protected, and writes are blocked or isolated.

Traffic splitting can run in each Pod or in a separate service in front of the application. A separate service is easier to share when experimentation is frequent, but it adds another component to scale, observe, and operate. A local ambassador may fit a short experiment or a hard-to-change client; in return, configuration exists on many Pods.

The book’s Nginx configuration shows two key parts of a 90/10 experiment:

```nginx
upstream backend {
    ip_hash;
    server web weight=9;
    server experiment;
}

server {
    listen localhost:80;
    location / {
        proxy_pass http://backend;
    }
}
```

`web` is production with weight 9; `experiment` has the default weight of 1. `ip_hash` bases the choice on a client IP so that a client usually does not switch back and forth between the branches. This is the book’s configuration example, not a promise that every small cohort will show an exact 90/10 split: observed distribution depends on the client set and how Nginx hashes addresses. If stable assignment by user matters, a cookie or controlled experiment key usually expresses the intent more clearly than an IP address.

The two experiment modes return different results:

| Mode | Where does the request go? | Which response is returned? | Question to answer |
| --- | --- | --- | --- |
| Weighted traffic split | Each request goes to either production or the candidate | The response from the selected branch | Are we willing for one group of users to receive candidate behavior? |
| Shadow/tee | A copy goes to production and the candidate | Only production; the candidate response is discarded | Can the request be replayed safely without side effects or data exposure? |

In the hands-on example, Nginx reads configuration from a `ConfigMap` and proxies to two Kubernetes Services named `web` and `experiment`. Both Services must exist when Nginx starts; otherwise Nginx may reject the configuration because it cannot resolve an upstream. The next page completes the `experiment-example` Pod: the application is placed in the same Pod as the Nginx ambassador, and the `config-volume` volume mounts the `experiment-config` ConfigMap at `/etc/nginx`.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: experiment-example
spec:
  containers:
    # Put the application container here so it can call Nginx at localhost:80.
    - name: nginx
      image: nginx
      volumeMounts:
        - name: config-volume
          mountPath: /etc/nginx
  volumes:
    - name: config-volume
      configMap:
        name: experiment-config
```

The container list can include the application and other helpers; the book leaves the application container as a placeholder for the deployer to add. Because the app and Nginx share a Pod, the app can call the proxy’s local listener. This is an illustrative configuration slice, not a complete production manifest.

## An adapter translates an interface into the contract a consumer expects

An **adapter** takes an application’s existing interface and translates it into one a shared consumer can use. Unlike a sidecar that adds a capability beside the app, or an ambassador that mainly mediates outbound requests, an adapter makes the translation explicit: which format comes in, which format comes out, and which semantics must remain true.

Figure 4-1 shows an external consumer calling through a common interface; the adapter translates that request into the interface the existing application understands. The monitoring and logging examples also use adapters, but their data flows in the other direction: an app or service produces data in its own way, and the adapter normalizes it for a collector. In either direction, the adapter changes the communication boundary; it should not silently change the business meaning of the data.

If a team owns the application and can safely change it, implementing the standard interface in the app may be simpler. An adapter is more valuable when the image comes from a vendor or another project: forking it and repeatedly rebasing on new releases can be expensive, while a separate adapter keeps the original image intact and can be reused with several applications. The trade-off is another container to operate and a compatibility contract between the two interfaces.

| Existing source | Consumer expects | What the adapter does |
| --- | --- | --- |
| Redis exposes its own metrics | A collector such as Prometheus reads one metrics endpoint | Reads Redis metrics and translates names/values into the collector’s format |
| An application writes logs to files or its own format | A container platform collects stdout and a shared structured log shape | Reads or transforms logs, adds required structure, and writes to the standard stream |
| A database image lacks a workload-specific health endpoint | An orchestrator calls an HTTP health contract | Runs a representative query and returns the result through the endpoint used by the probe |

In its monitoring example, the book mentions interfaces such as syslog, Windows ETW, and JMX. They differ not only in format but also in communication style: some systems push metrics out, while others let a collector pull them. A general collector cannot easily understand every variant. An adapter beside the application converts its native interface into an endpoint the collector supports; the application and adapter can be upgraded independently, and the same adapter can serve several images.

The Redis example does not expose metrics in a Prometheus-compatible interface. Add a Redis exporter beside the Redis container: the exporter reads metrics from Redis at a local address and exposes a Prometheus-format endpoint; Prometheus collects from that endpoint. The Redis image does not need to be modified or rebuilt. Separate containers also let the platform team maintain the exporter independently from application updates to Redis. CPU and memory budgets can be assigned separately to limit contention from a faulty exporter, although both containers still share a Pod and node capacity.

Logging has the same normalization problem. One application writes files, another writes `stdout`/`stderr`, and another sends `debug`, `info`, `warning`, and `error` levels to different destinations; logging libraries may also encode timestamps and structured fields differently. An adapter can redirect a file to `stdout`, or read records and convert them into a shared schema for a log aggregator. During conversion, it must preserve timestamps and field meaning; turning every line into the same string does not make the records equivalent.

The book uses Redis `SLOWLOG` as an example. The command reports recent queries that exceeded a time threshold, but if someone must connect to the server and run it only after a problem occurs, the information may no longer be available when it is needed. A Fluentd plugin can read the slow-query list and add it to a queryable log stream:

```xml
<source>
  type redis_slowlog
  host localhost
  port 6379
  tag redis.slowlog
</source>
```

Because Fluentd and Redis run in the same container group, the plugin connects to `localhost:6379`. A second example reads Apache Storm’s REST API at `localhost:8080` and turns the data into queryable log records. The book illustrates the Fluentd plugin with `window 600` and `sys 0`; those fields are specific to that plugin and version, so check its matching documentation before using them.

These examples show how an adapter can put **metrics**, **logs**, and **health signals** behind a shared interface without requiring every application to modify the same image. The cost is another process to allocate resources to, update, and monitor; if an adapter only supports observation, its failure should not automatically become a request-serving failure.

An adapter does not improve data merely by changing its format. If the source lacks timestamps or has different meaning, the adapter must handle that or keep the difference explicit. Frequent polling can load a database; metrics with unbounded labels can grow an observability system. A health query should represent the capability the application needs, but remain inexpensive, time-bounded, and read-only.

A check that only confirms a process is running or a port is open can miss an error the application encounters when querying its database. If the team does not own the MySQL image, an adapter can run a diagnostic query and expose an HTTP endpoint for the orchestrator. The book’s Go example receives the username, password, database name, query, and listen address at startup; its handler runs the query, returns `200 OK` when it succeeds, and `500` when it fails. The MySQL container stays unchanged, and the adapter can be shared and reused.

That example teaches the pattern; it is not a complete production health server. Keep the query fixed and read-only, representative but light, and never accept arbitrary SQL from an external request. Protect credentials, avoid exposing secrets in process arguments, set connection/query deadlines, and restrict access to the health endpoint to the appropriate network boundary. If a query error only reflects a temporary database slowdown, readiness may stop routing new requests; liveness should not restart the database container solely because a dependency is temporarily unhealthy. The wrong probe can turn a diagnostic signal into a restart loop.

A health check must serve the right goal. Readiness asks, “Should this Pod receive new requests?” Liveness asks, “Should this container be restarted to recover?” A startup probe gives an application time to initialize. If only a metrics adapter fails, the app may still serve requests; if readiness depends on adapter health, the Pod may be removed from traffic. Choose the failure scope deliberately. Kubernetes warns that an incorrect liveness probe can cause many restarts under high load.

## A semantic proxy wraps a service that cannot be changed

Sometimes we need a capability from an existing service but cannot modify it — for example, a third-party service, an old protocol, or a system that cannot yet be upgraded. The service may lack hypermedia, use a different media type, or name the same concept with its own vocabulary. A **semantic proxy** gives consumers a suitable interface and translates requests into forms the old service understands; it also translates responses into representations consumers can use.

Start with the contract consumers need, then decide how each action maps to the original service. The proxy should expose only capabilities the underlying system can actually perform. If a state or operation cannot be mapped clearly, report the limit instead of returning a response that looks equivalent but means something different.

The Cookbook distinguishes three approaches:

| Model | What it translates | When it fits | Cost to consider |
| --- | --- | --- | --- |
| **Enterprise-level proxy (ELP)** | A large set of related services into a shared interface; for example, a long-established accounting system exposed through a REST-oriented service layer | The organization has invested heavily in a business domain and wants a standard access surface | Many actions and rules must be modeled; effort, time, and resources can be substantial. If the source system is about to be replaced, the proxy may have a short useful life |
| **Custom one-off proxy (COP)** | A small, specific set of capabilities; for example, turning an FTP file upload into a REST endpoint | Only a few actions need wrapping and the team wants an incremental solution | The new endpoint must remain compatible with the original service’s behavior; the proxy still needs operation and monitoring |
| **Semantic profile proxy (SPP)** | A media type or domain vocabulary; for example, translating XML into SIREN/Collection+JSON, or mapping `firstName` to `givenName` | The service understands the data but consumers use a different vocabulary or representation | Format conversion may be simple; vocabulary conversion requires domain knowledge. Ambiguous or lossy mappings are hard to design and verify; a narrower vocabulary is easier to understand and handle |

The Cookbook’s COP example wraps an FTP file-upload service: a consumer sends an HTTP/REST request to the new interface; the proxy calls the matching FTP operation and maps the result back to the published response. An ELP might translate an established set of accounting APIs. For an SPP, converting XML structure to JSON solves the format problem; adding hypermedia forms or renaming fields to match a domain vocabulary requires understanding each concept, not just replacing strings.

Whichever model is chosen, the team must define the vocabulary/domain the new API supports, publish the API contract, and implement its external actions using functions provided by the original service. A proxy is therefore more than a byte converter: it is a new interface in front of an existing implementation. It differs from service discovery: discovery answers “which instance should be called?”, while a semantic proxy answers “which contract does the consumer call, and how are its requests and responses translated?”.

A proxy fits best when changing the original service is infeasible or the cost of forking, upgrading, and maintaining it is too high. If the team owns the service and can add the interface directly without blurring semantics, direct integration avoids a hop and a mapping layer to maintain. The Cookbook also warns that proxies translating several vocabularies or protocols can become string-manipulation work that is hard to scale, latency-sensitive, and difficult to estimate — especially when domain data must be interpreted. Keep the scope small, document mappings and untranslatable errors, and measure real load before putting a proxy on a high-throughput request path.

The Cookbook describes two proxy situations seen in practice. The first works “just well enough” until a better, more stable product replaces it; the author says the sooner it is replaced, the better. The second has run for years, but its original designers and programmers are gone and almost nobody understands or dares to change it. That is a description of a proxy that survived, not a recommendation to create an opaque component. When building a proxy, decide whether it is a temporary bridge with an exit path or a long-term interface with an owner, documented mappings, tests, and enough context for the next team to change it.

## Choose the pattern by what it changes and what it can break

| Pattern | Main change | Fits when | If the helper fails |
| --- | --- | --- | --- |
| Sidecar | Adds behavior beside one app instance | The app needs local config, proxying, logs/metrics, or a helper | It may only lose the helper, or lose request capability if the helper is on the required path |
| Ambassador | Mediates and selects a target for outbound requests | The app must keep a local interface while a target, shard, or version changes | Calls that depend on the proxy can stop although the app process still runs |
| Adapter | Translates a format or interface | A shared consumer needs to understand different applications | Telemetry/health may disappear; if the app depends on the adapter, that feature fails too |

These patterns do not create a completely independent failure boundary. Containers in one Pod are scheduled together, share a network namespace, and use the Pod’s resource budget. A proxy on every request is part of the request path; a dead adapter may make an application invisible to monitoring. State which helpers are required to serve traffic, which only support observation, and who is alerted when they stop.

Before adding a container, ask: “Which contract needs to change, who calls it, and what happens if the helper stops?” If those three questions do not have clear answers, the pattern may have been added only because it has a familiar name.

## Follow a replica as it is replaced

Suppose `Catalog API` calls through a local ambassador. The ambassador’s endpoint set for the Service contains `10.2.0.7` and `10.2.0.9`; each read request is routed to one endpoint.

| Time | Event | What the application/proxy knows |
| --- | --- | --- |
| T0 | A product read starts on a connection to `10.2.0.7` | The address is in the proxy’s list; the request has been sent |
| T1 | Pod `.7` becomes unready and is replaced by `.12` | Readiness does not transfer an existing connection to another Pod |
| T2 | The control plane updates the EndpointSlice; the ambassador has not received it yet | A request may still try `.7` and see a reset or timeout |
| T3 | The ambassador reads the new list and opens a connection to `.12` | The read may be retried if its deadline remains and the operation is safe to repeat |

At T2, the Service name has not changed, but the proxy can still hold old information for a while. Discovery avoids hand-configuring every IP; it does not remove timeouts, connection resets, or update propagation. A new endpoint only means it is published by the current policy; it does not promise that the next request will succeed.

If the request creates an order, do not resend it only because a connection reset: the server may have stored the order even though the response did not arrive. Use an idempotency key or check the operation’s status before repeating it. A product read may be easier to retry, but it still needs a deadline, a retry limit, and visibility into stale-target failures.

**Transfer question:** If a container’s `/healthz` endpoint fails once because the database is slow, which probe should respond, and why?

**Answer:** If the container still runs but should temporarily receive no traffic, readiness can mark the Pod unready; kubelet keeps the container running and probes again. Liveness should restart only when the process is stuck under the chosen criteria. Restarting every replica because the database is slow can reduce remaining capacity and spread the incident. If the process is still initializing, a startup probe can delay the other two kinds of checks.

## Check your understanding

1. The app and its sidecar share one Pod. Can the app read a file written by the sidecar without mounting a volume?
2. A Kubernetes Service DNS name stays stable. Does that prove an endpoint behind it is healthy?
3. A shard proxy ejects a failed Redis host. Does that prove its keys have moved to another shard?
4. When is an adapter better than changing the application image? What could change that decision?

**Suggested answers:**

1. No. They share a network namespace, but files are shared only when a volume or an equivalent sharing mechanism is configured.
2. No. A stable name helps locate a service; readiness, endpoint state, live connections, and failure handling are separate concerns.
3. No. A proxy may stop sending new requests to the host, but routing does not copy or migrate data. The migration policy and actual key location still matter.
4. An adapter fits when the team does not own the original image or wants to reuse a translation across applications. If the team owns the app and direct integration is simpler, cheaper, and preserves semantics more clearly, changing the app may be better.

## Read next

- [Service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/) to distinguish discovery, request failure, retries, and caller/provider responsibility.
- [API gateways, BFFs, and API composition](/en/notes/system-design/api-gateway-bff-and-composition/) to compare client-facing proxies with helpers for service-to-service traffic.
- [HTTP client deadlines and retry safety](/en/notes/go/http-clients-deadlines-and-retry-safety/) to handle connection failures without repeating unintended side effects.
- [Distributed transactions and partitioning](/en/notes/database/distributed-transactions-and-partitioning/) to understand shard placement beyond request routing.

## Sources and scope

- *Designing Distributed Systems*, Chapter 2, physical PDF pp.26–35: sidecar topology, HTTPS, config synchronization, monitoring, Git synchronization example, reuse, container parameters, API stability, and documentation.
- *Designing Distributed Systems*, Chapter 3, physical PDF pp.36–45: ambassadors, sharded Redis, service brokers, request splitting, and shadow traffic.
- *Designing Distributed Systems*, Chapter 4, physical PDF pp.46–54, and the Part II introduction on pp.56–58: interface adapters, monitoring, log normalization, database health, and the transition from single-machine patterns to multi-node systems. W136 uses the microservices material only as context; the broader benefits and costs are covered in the architecture case study. Pp.55 and 59 are blank; p.60 opens Chapter 5.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.17, physical PDF pp.262–267: why to wrap a service that does not implement the desired interface; ELP, COP, and SPP; request/response translation, vocabulary, the FTP-upload-via-REST example, vocabulary scope, latency/throughput costs, and two proxy lifecycle cases. R0259 read pp.262–266; R0267 read p267; p268 is blank.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, section 3.2.4, PDF pp.110–115: p.110 states the changing-instance-address problem; pp.111–115 describe the registry, self-registration/client-side discovery, and third-party registration/server-side discovery, including library, registry-operations, and platform-scope trade-offs. Product examples reflect the book’s publication context.
- Huseyin Babal, *gRPC Microservices in Go*, Chapter 2, PDF pp.39–40: compares client-side discovery through a registry with server-side discovery through a load balancer; a Kubernetes Service name is one resolution example, not evidence of health.
- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.257–263: DNS and caching, dynamic service registries, the ZooKeeper/Consul/Eureka examples, custom registries, a human-facing service catalog, and API documentation. Product comparisons remain in the book’s publication context.
- *The Design of Web APIs, Second Edition*, Chapter 13 §13.2.1, PDF pp.343–344: persistence and multiplexing differ between HTTP/1.1 and newer versions; transport improvements do not remove API operations, data volume, or server-side work.
- [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html) and [RFC 9114 — HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html): stream semantics, multiplexing, and the limits of optimizing a single hop.
- [Kubernetes Sidecar Containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/), [Service](https://kubernetes.io/docs/concepts/services-networking/service/), [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/), and [startup, liveness, and readiness probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), checked on 2026-11-28. Native sidecars have been stable since v1.33; the book’s broader pattern remains distinct from Kubernetes-specific lifecycle semantics.

Twemproxy, Fluentd, `topz`, and the book’s manifests are examples from its publication period. This note uses them to explain pattern boundaries, not as a current tool list or production-ready configuration.

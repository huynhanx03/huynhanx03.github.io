---
title: "Multiple Replicas: Load Balancing, Health, and Sessions"
category: "System Design"
tags: ["system-design", "replicas", "load-balancing", "sessions", "availability", "kubernetes"]
description: "Trace requests across instances, distinguish application replicas from data replicas, see what health checks decide, and understand why sticky sessions cannot preserve state when an instance fails."
updated: 2026-11-28
translationKey: "system-design/replicated-services-load-balancing-and-sessions"
draft: false
---

An online store runs three instances of the same application: A, B, and C. A user signs in through A. The application keeps a temporary cart and login state in A’s memory, so the next request appears to work when the load balancer sends it back to A. Then A becomes stuck. The load balancer stops sending new requests to A and routes the user to B. B runs the same code, but its memory does not contain the session A was holding.

The application cluster may still accept requests; the user’s session may not survive. We need to separate three questions: is any instance serving, which instance receives a request, and where the request’s state lives. Adding instances addresses the first question. It does not answer the other two.

## 1. Why run multiple instances?

An instance has finite CPU, memory, connections, and processing time. As traffic grows, we can run more copies of the same application and distribute requests among them. An **application replica** is a process or container that can serve the same kinds of requests as its peers.

Replicas can process more requests concurrently, retain some capacity when one instance fails, and let operators replace instances during upgrades. These benefits depend on traffic being divisible and downstream dependencies being able to handle the added load.

*Designing Distributed Systems* uses availability arithmetic to show why a single instance is a poor fit for frequent version replacements: 99.9% availability allows about 1.44 minutes of interruption in a day. If every hourly deployment causes downtime, the average interruption budget is only 3.6 seconds per hour under the same measurement assumption. Two replicas behind a load balancer can keep a serving path open while each copy is replaced, but replica count alone does not guarantee that target: both copies may still fail with a shared host, dependency, or bad configuration.

Another option is to **scale up**: move the service to a machine with more CPU or I/O capacity. This can quickly increase throughput or reduce latency when the software can use the new resources, but larger machines can cost more, and code that does not parallelize well may not use its extra cores. One large machine is still one failure domain; scaling up does not replace replicas. **Scaling out** adds instances to divide traffic and tolerate a host failure, but it helps only when requests can be divided, dependencies have enough capacity, and replicas do not share a machine or rack failure.

Three instances on one machine may all disappear when that machine fails. Three web servers do not increase throughput if every request waits on an overloaded database. If a session exists only in one replica’s memory, the same user may see different behavior depending on where a request lands.

Running three copies creates room to distribute work. We still need to define the request path, the location of state, and which failures the replicas are actually independent from.

## 2. “Replica” can mean two different copies

For an application, replica usually means multiple instances running the same code. For a database, replica usually means a machine holding a copy of data synchronized with another machine. The ideas are related, but one does not provide the other.

| Copy | What is copied? | What may remain when an instance fails? |
| --- | --- | --- |
| Application replica | Code, configuration, and request-processing capacity | Other instances may accept new requests |
| Data replica | A database copy or its change log | Another copy may serve according to the configured replication topology |
| Shared session copy | State that multiple instances can access | The session survives if the store and recovery contract support it |
| Backup | A snapshot or history for restoring an earlier state | Accidentally deleted data may be restored; it need not serve requests immediately |

Three containers using the same image do not create three data copies. A database read replica does not make three web servers stateless. When saying “the system has replicas,” specify whether you mean application, session, or data replicas.

## 3. Requests need a stable address

Clients should not need to remember the IP address of every replica. Instances may be created, replaced, or moved while the system is running. Instead, a client calls a stable service address; DNS, a proxy, or a load balancer routes the request through one or more layers to a backend eligible to receive traffic.

~~~text
Browser
   │ HTTPS
   ▼
DNS → public address → load balancer / ingress
                            │
                            ▼
                       Service endpoint
                            │
                ┌───────────┼───────────┐
                ▼           ▼           ▼
             App A        App B        App C
                │           │           │
                └──── session store ────┘
                            │
                       database owner
~~~

A real path may have fewer or more layers. A public load balancer may send traffic to a proxy inside a cluster, and an internal Service may choose a Pod. Each layer can have its own backend list and policy. When debugging, identify which layer returned the error, which one may still send traffic to an old instance, and which connection the client is using.

A service address separates the name a client calls from the physical location of an instance. It does not make every layer update its backend list at the same instant. DNS results may be cached, keep-alive connections may remain open, and a control plane may need time to update endpoints. As a result, a few requests may fail after an instance starts failing.

## 4. A load balancer chooses a backend

A **load balancer** selects a backend for each connection or request, depending on whether it operates at the network or application layer. Common policies include:

- **Round robin:** select A, B, C in turn. It is easy to understand, but equal request counts do not mean equal load when requests have different costs.
- **Least connections or fewest in-flight requests:** this can work better when processing time varies, but the load balancer needs sufficiently fresh information about current work.
- **Weighted routing:** give an instance or region with greater capacity a larger traffic share; a poor weight can overload one group.
- **Key-based hashing:** choose a backend using a client, tenant, or other key. The mapping must change when a backend disappears.

A Layer 4 load balancer typically sees IP addresses and connection ports. A Layer 7 proxy can also inspect HTTP hosts, paths, headers, or cookies. Understanding more of a request enables more specific policies, but adds configuration, processing cost, and another component to monitor.

Figure 5-8 in *Designing Distributed Systems* shows a multi-tier path: the client opens HTTPS to Nginx; Nginx terminates TLS and forwards the request over HTTP to Varnish; a cache miss then travels through a Service to application replicas. The figure also draws a separate HTTP path from the client directly to Varnish, bypassing the Nginx TLS edge. HTTPS is therefore not the only entry path in this sample topology; a real design must decide explicitly whether to allow that HTTP path. The book’s Nginx configuration forwards `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Real-IP`; its `X-Forwarded-For` value uses `$proxy_add_x_forwarded_for`. Current NGINX documentation defines that variable as the incoming `X-Forwarded-For` field with the peer address Nginx actually sees appended at the end. Because the existing header may have come from the caller, do not treat an arbitrary address in the chain as identity: process forwarded headers only from configured trusted proxies and use the real-IP settings that match the topology. These headers are proxy assertions; they do not prove a client’s identity by themselves. This is the book’s publication-era topology and manifest, not current deployment guidance. See the current NGINX [proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) and [real-IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html).

The Chapter 11 scale-out example in *Building Microservices* puts a load balancer in front of several customer-service instances. The client calls one stable endpoint; the balancer distributes requests, removes unhealthy instances, and can add them back after recovery. Figures 11-4 and 11-5 on pp.239–240 show this arrangement with TLS termination and a VLAN. The book also warns that a hardware load balancer can become a single point of failure; its configuration should be version-controlled and applied automatically. One deployment option the author suggests is placing software load balancers behind the hardware appliance so application teams can change routing more easily. The outer hardware layer is still a dependency that needs its own failure and operations plan. Adding application instances does not replicate the database: if every instance still depends on one database host, the data tier remains a single point of failure.

A load balancer may also terminate HTTPS: it decrypts a request before forwarding it to a backend. The proxy-to-backend hop is then a separate trust boundary; if it uses HTTP, access to that network must be restricted, while re-encrypting with TLS protects the next hop. A VLAN can limit who can reach the backend, but it does not encrypt traffic. Manage load-balancer configuration like service configuration and apply it automatically; a single load-balancer appliance can itself become a single point of failure. See [TLS trust boundaries](/en/notes/network/tls-handshake-record-protocol/).

No algorithm makes a system faster when the bottleneck is a database, a dependency API, or a connection limit. The goal is to distribute requests within measured capacity while keeping headroom for a failed instance. Request cost and processing time matter more than making request counts exactly equal.

## 5. “Running” and “ready to receive requests” are different

A process can exist without being able to serve traffic. It may still be loading configuration, warming a cache, opening database connections, or recovering local data. If an endpoint starts sending requests as soon as a container is created, users may see errors while the application is still starting normally.

| Probe | Question | Typical action after a failure |
| --- | --- | --- |
| Startup | Has the application completed its startup phase? | Restart according to policy if it exceeds the allowed threshold |
| Readiness | Can this instance accept the relevant request now? | Temporarily remove it from serving endpoints |
| Liveness | Is the process stuck in a way that a restart may help? | Restart the container according to restart policy |

Readiness does not have to mean the same thing as liveness. If a dependency API is temporarily unavailable, an instance may be unable to serve a particular request; restarting the process will not make that API available. A deadlocked process may need a restart even when external dependencies are healthy.

Without a readiness probe, a platform may consider a Pod eligible for traffic before the application has finished initializing. If liveness checks every network dependency, a dependency outage may cause the whole application fleet to restart repeatedly. Liveness should represent an internal failure that a restart may fix; readiness should represent the application’s current ability to accept traffic under its contract.

The book’s example is a dictionary server that opens its HTTP port before finishing an approximately 8 MB dictionary download. The process is running, but `GET /ready` reports ready only after the data has loaded. This probe helps a load balancer avoid sending requests to a replica that is alive but not yet ready to serve them.

## 6. A health check cannot see the truth instantly

A probe runs periodically and may need a configured number of failures before taking action. After that, the Pod state still has to propagate to EndpointSlices, proxies, and relevant load balancers. During this interval, a request may still reach the failing instance.

An overly sensitive probe may remove a healthy but briefly slow instance. If several instances are removed at once, the remaining ones inherit more load. A poorly designed liveness check can create a loop: high load slows the health endpoint, probes fail, processes restart, capacity falls further, and more processes become overloaded.

A probe observes only the condition its endpoint checks. It does not prove that every business request will succeed. Its result is also delayed by the probe interval, failure threshold, and backend-update time. Keep probes cheap and stable; a probe that performs expensive queries or calls many dependencies can add load when the system is already struggling.

Readiness means “do not assign new requests to me for now.” It does not mean “move my memory to another machine.” Routing and state recovery are separate jobs.

## 7. A session is not a network connection

A browser may open several TCP connections, close a tab, change networks, or reload a page. An application session is a higher-level concept: the server recognizes a signed-in user, a temporary cart, or an unfinished workflow.

A cookie often carries only a session identifier or token for the client to send back. If the cookie contains an identifier such as session_id=K7, the server still has to find the corresponding state somewhere. The cookie does not prove the state exists on every replica. HTTP keep-alive also does not guarantee that a later request reaches the same process; a proxy may open a new connection or distribute connections differently.

Be clear about which state is being kept:

- Login and authorization state.
- A cart that has not become an order.
- Progress through a multi-step form.
- Temporary results for a long-running request.
- Committed business data such as an order or payment.

These kinds of state have different requirements for lifetime, recovery, privacy, and acceptable data loss. Treating all of them as “the session” can lead to the wrong storage choice.

## 8. Sticky sessions pin routing; they do not replicate state

A **sticky session**, or **session affinity**, tries to send requests from the same client to the same backend for some period. If A holds a session in memory, affinity may help the next request return to A.

Routing may use the source IP, a cookie created by a proxy, or a hash of a key. These choices behave differently:

- IP affinity is easy to configure in some load balancers and Kubernetes Services, but it uses the IP address visible at that routing layer. Many users behind one NAT may look like one client; a user’s address may also change when they switch networks.
- Cookie affinity can preserve a backend choice across connections more reliably when the client address changes. The proxy must issue, read, and update the cookie; the cookie still does not contain or back up the server’s memory.
- Consistent hashing limits how many clients change backends when membership changes. It reduces remapping, but cannot recover memory from a failed instance.

A proxy between the client and application changes the source address seen by the routing layer behind it. In the book’s cache-proxy topology, the load balancer in front of the web replicas sees the cache proxy’s IP; source-IP affinity may therefore send many users behind that proxy to one web replica. Use a cookie or an HTTP header forwarded across a trusted proxy boundary to preserve request identity; do not treat the proxy’s IP as each user’s address.

Affinity can reduce state transfer or make better use of a local cache. In exchange, one hot backend may receive more users than expected; when a backend leaves, users move but its local state does not. Sticky sessions decide **where requests go**, not **where state is durably kept**.

## 9. Trace a session through an instance failure

Suppose a user is entering a shipping address. The temporary cart cart-41 and the current form step exist only in A’s memory. A cookie-affinity rule routes the request to A. A is processing POST /checkout when its process stops.

| Time | Event | What the client or system knows |
| --- | --- | --- |
| t0 | A receives the request and reads cart-41 from memory | A has the state; B and C do not |
| t1 | A starts writing the order to the database | It is not yet known whether the operation committed |
| t2 | A stops before or after commit; the response never reaches the browser | The client only knows the request timed out |
| t3 | Probes fail enough times; A’s endpoint becomes unready | The control plane starts removing A from new traffic |
| t4 | The next request is routed to B | B has the code and configuration, but not A’s in-memory session |
| t5 | B looks up cart-41 | Without shared state, B cannot reconstruct the cart |

There are two independent outcomes. The session in A’s memory may be lost. At the same time, order creation may have committed even though the client received no response. If the browser immediately resends the POST, the server needs a way to recognize the same operation rather than create another one. [Distributed failures, clocks, and system guarantees](/en/notes/system-design/distributed-failures-clocks-and-guarantees/) explains why a timeout does not reveal whether a commit happened.

We can make the next request continue by storing state outside the process or by designing the API to query committed data. That changes where state lives and the contract around it; merely replacing A in the backend list does not do this work.

## 10. Choose state storage based on what must survive

| Storage choice | What happens when the process fails? | Trade-offs to check |
| --- | --- | --- |
| One instance’s RAM | Lost when the instance or machine disappears; affinity only helps return while that instance is alive | Fast and cheap; failover, deployment, and scaling can lose state |
| Shared session store | Another instance can look up the same session identifier | Adds a network dependency; requires TTL, access control, capacity, and an outage plan |
| Self-contained signed token | Another server can verify claims without reading the instance’s memory | Early revocation is harder and tokens grow; poor fit for frequently changing state |
| Business database | Committed state may survive instance replacement under the storage contract | Requires transaction, schema, and deletion rules; reads may come from a stale replica |
| Durable storage attached to one replica | May survive a process restart, depending on storage and mounting | Other replicas may not see it; placement becomes more constrained |

A “shared session store” means several application instances can access one place. Session durability still depends on how that store persists, replicates, fails over, and recovers. If it is a single node, it becomes a new shared dependency. If it replicates asynchronously, failover may omit the latest updates. Do not call state “protected” until the failure model and storage guarantees are clear.

Also distinguish temporary session state from data the user believes was saved. If a cart must survive sign-out or a device change, it may belong to the user’s account data in a database, not only to a session. Once an order is confirmed, the order-owning service should own its state. [Data ownership and shared databases](/en/notes/system-design/service-data-ownership-and-shared-databases/) explains who decides business data.

## 11. A session contract must answer concrete questions

A design can start with a random, hard-to-guess session identifier created by the server. The browser sends it back in a cookie with appropriate security attributes. The server looks up the session in a shared store, checks expiry and authorization, and then handles the request. When a user signs in or their privileges change, the server may rotate the identifier so that an old value is not valid longer than needed.

Decide:

- **Lifetime:** how long does the session last while idle? Is there an absolute limit from creation?
- **Revocation:** does sign-out delete the server-side session? How long can a stolen cookie remain usable?
- **Concurrency:** if two requests update a session at once, are their changes merged, overwritten, or synchronized?
- **Size:** can one client create an unbounded session?
- **Security:** do the cookie’s Secure, HttpOnly, and SameSite settings fit the login flow? If browsers attach cookies to state-changing requests automatically, what prevents CSRF?
- **Store failure:** if the session store is unreachable, does the application reject the request, require sign-in again, or serve a limited mode?
- **Privacy:** can sensitive data remain stored too long or leak into logs?

Cookie attributes solve different problems: Secure limits cookie transmission to HTTPS; HttpOnly prevents JavaScript from reading the cookie but does not stop scripts from making requests in the browser; SameSite controls when browsers attach cookies to cross-site requests. SameSite is a defense-in-depth layer, not a universal replacement for CSRF tokens. Configuration must fit the login flow and supported browsers. OWASP also recommends that a session ID remain an opaque identifier, with meaning and state held server-side; rotate the ID when privileges change and enforce expiration on the server.

A signed token can reduce session lookups, but it does not encrypt its claims or make immediate revocation easy if the server keeps no revocation state. A cookie is a transport mechanism, not state protection. Avoid placing a large cart or business workflow in a cookie just because that approach sounds stateless. See the [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [Cross-Site Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) when checking an application’s cookie and CSRF design.

## 12. Application replicas do not define database replication

When three web instances call one database, the database’s replica count is a separate configuration. In a leader–follower setup, the leader accepts writes and sends change logs to followers. With asynchronous replication, a follower may return old data; with synchronous replication, a write may wait for one or more followers to acknowledge it. Each choice changes latency, the durability of acknowledged writes, and the ability to proceed when another node is disconnected.

Service availability and data durability are separate questions. A durable copy or standby can keep data safe while the database is unavailable; requests resume only after recovery or replica promotion. Conversely, a database answering requests does not prove every acknowledged write will survive a failure: that depends on the acknowledgment point, replication, and failover procedure.

This affects sessions: a user updates a profile through instance A, then the next request is routed to B, but B reads from a follower that has not received the write. The user may see stale data even though both application replicas are healthy. Read-your-writes needs an explicit contract—for example, reading from the leader for a period, waiting until a replica reaches a required log position, or keeping the read path suitable. Routing to the same application instance does not fix database replication lag.

Keep three goals separate:

- **Application replicas** increase processing capacity and allow another backend to receive requests when an instance is unavailable.
- **Database replicas** hold data copies for reads or recovery under a configured topology.
- **Backups** restore older data; replication usually copies accidental deletes too, so it is not a backup.

Leader models, replication logs, failover, and lag have more conditions than this overview can cover. See [Replication topologies and log formats](/en/notes/database/replication-topologies-and-log-formats/), [Replication lag, session guarantees, and failover](/en/notes/database/replication-lag-session-guarantees-and-failover/), and [Quorum replication and anti-entropy](/en/notes/database/distributed-replication-quorums-and-anti-entropy/). W144 uses only one consequence: application routing cannot replace the data store’s replication contract.

## 13. Service discovery updates backends, but does not remove delay

A client needs to find a stable service address. DNS may map a name to a load balancer. A registry may track registered services. A container platform may manage endpoints for replicas and their status. These approaches differ in where updates happen, how results are cached, how health is handled, and who owns the backend list.

DNS lets a client call a name instead of an instance IP, but results may be cached at multiple layers and may not change together with a Pod’s status. A dynamic registry may reflect membership faster, but it adds a control-plane dependency and requires proxies or applications to understand it. A stable address does not mean every client immediately sees the same backend list.

In Kubernetes, a Service provides a stable address; the control plane creates EndpointSlices containing suitable backend addresses. Readiness affects whether a Pod is considered a ready endpoint. There is some delay between a probe, an EndpointSlice update, and a proxy applying that update; a healthy endpoint can also disappear immediately afterward. [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) describe ready, serving, and terminating states; [Service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/) explain Service routing.

For a small system, DNS and a managed load balancer may be enough. A system with many services may benefit from a registry. Before adding one, identify who updates backends, who removes dead endpoints, how long caches live, and what happens when the registry is temporarily unavailable.

## 14. Kubernetes affinity has a specific scope

A Kubernetes Service does not pin a client IP to a Pod by default. If sessionAffinity is set to ClientIP, the Service tries to send connections from the same client address to the same Pod for the affinity period. The timeoutSeconds field can be configured; the current API reference gives 10,800 seconds as the default and 86,400 seconds as the maximum.

This uses the IP address visible to the Service, not an application session cookie. If traffic passes through NAT, a proxy, or an ingress, the Service may see the intermediary’s address. A new connection also does not necessarily mean a new application session; affinity is a policy at one routing layer.

An HTTP proxy may use cookie affinity, which Service IP affinity does not provide. But cookie affinity still does not back up a Pod’s state. When a Pod disappears, the next request must choose another backend; a session that existed only in the old Pod’s memory needs its own recovery mechanism.

See [Virtual IPs and Service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/) and the [Service API](https://kubernetes.io/docs/reference/kubernetes-api/core/service-v1/).

## 15. Replica placement defines the failure boundary

Three processes on one machine can tolerate some process failures but not a machine failure. Three machines in one rack may still share power or network risks. To survive a zone outage, replicas and critical dependencies must actually be spread across zones.

Check:

- Is the load balancer or ingress a single failure point?
- Do replicas share a node, zone, subnet, credentials, or storage?
- Are the session store, database, DNS, and registry in the same failure domain?
- Can the remaining zones handle the load after one zone is lost?
- Which dependencies must a request reach before it can succeed?

An application in zone B still depends on the database in zone A if that is the only database location. Replicated data does not help a client if all traffic must enter through one load balancer in one zone. Drawing the serving path and the data path separately helps show what remains alive in each failure.

A provider SLA is a bounded contract, not evidence that our system meets its service objective. Compare the maximum outage the product can tolerate with the contract’s commitment, exclusions, and measurement rules; if a single provider failure has too much impact, consider an independent recovery path. Availability figures in an older book describe its publication context, not a current provider SLA.

*Building Microservices* illustrates a mismatch with a service that can tolerate at most four hours of downtime per quarter while the example hosting contract commits to at most eight hours per quarter. That contract cannot by itself demonstrate that the service requirement is met; the team would need to change the target, add an independent recovery path, or choose a different arrangement. These are the book’s example values, not current provider terms.

The book also gives AWS as a publication-era example: a 99.95% uptime figure is described for a whole region over a month, not as a guarantee that every node or Availability Zone stays available. Converting 99.95% of a 30-day month into a simple downtime budget yields about 21.6 minutes; an actual contract also depends on its service definition, measurement, exclusions, and remedies. Treat these values as an example of comparing an SLA’s scope with failure domains, not as a current AWS commitment.

## 16. Plan capacity after a replica leaves

If one replica handles 100 requests per second at an acceptable load, three replicas do not mean the system can safely take 300 requests per second. If one fails, the other two inherit the traffic; if they were already near their limits, they may overload and then fail their own probes.

There are two ways to add capacity at the application layer. **Scale up** by increasing CPU, RAM, or storage on the current machine; this may be simpler, but the machine still has a limit and remains one failure domain. **Scale out** by adding instances and distributing requests through a load balancer; it increases capacity only when the application can use multiple instances and session/state does not force every request back to one machine. *Designing Web APIs* illustrates a load balancer → web-server pool → distributed data cache → shared database path, along with pairs of database replicas. Scaling web servers therefore does not scale the database, cache, or external dependency by itself. Data placement and replication are covered in the specialist notes on [sharding](/en/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) and [database replication](/en/notes/database/replication-topologies-and-log-formats/).

Capacity planning should include peak load, N−1 capacity, uneven distribution, the startup time for a new replica, and downstream limits such as connection pools, API quotas, database CPU, or lock contention. Adding application instances may only increase database connections. If the database is the bottleneck, extra Pods can make queues and latency worse.

Measure latency percentiles, error rate, queue depth, CPU and memory, and downstream load. A replica count alone does not tell us how many requests users can send or how much headroom remains after a zone is lost. Autoscaling also needs time to detect load, create capacity, and wait for an application to become ready; it cannot absorb an immediate spike without initial headroom.

A **reactive** policy adds capacity after a metric crosses a threshold; a predictive or scheduled policy can prepare for a recurring surge before it arrives. If detecting load takes 2 minutes and a new instance needs 6 minutes to become ready, the system needs enough headroom for that 8-minute interval or a defined way to shed load. These numbers only illustrate provisioning delay; measure the real timings and load-test the policy with representative workloads. Scale down after demand has fallen steadily, and slowly enough to preserve N−1 headroom.

Separate replacing a failed instance to restore a minimum replica count from serving peak traffic. Recreating a failed instance restores redundancy; it does not prove the remaining replicas can handle a traffic spike. Check both cases alongside downstream limits and cost.

The book separates two kinds of autoscaling. When a daily peak is predictable, we can start extra instances before it begins and scale down after demand has remained low; if we wait for a metric threshold, an unexpected spike such as a major news story may arrive faster than new machines can start. Newman notes that provisioning can take at least 10 minutes, so keep headroom, load-test each policy, and consider combining schedules with reactive scaling. He also observes that many teams use autoscaling mainly to replace failed instances; a rule that maintains at least five instances can conflict with manual maintenance and repeatedly launch machines that an operator just stopped. His advice is to automate failed-instance replacement first, collect workload data, then add load-based scaling carefully; scaling down too quickly can remove capacity that is still needed.

## 17. When not everything can be served, choose what remains

A failure does not mean every request should wait indefinitely. A service may preserve core behavior while temporarily reducing optional functions. A product page might show cached product details while hiding personalized recommendations. Checkout should not pretend an order exists before the database confirms it.

A fallback needs clear semantics. If the session store is unavailable, a public page may still work; an authenticated endpoint may require sign-in again or return a retryable error. If a request changed data but its response was lost, the client does not know the result. Retries need limits and duplicate protection; timeout, retry, circuit breaker, and bulkhead are separate mechanisms covered in other lessons.

A fallback also has a cost: cached data may be stale, deferred work needs later processing, or a feature temporarily disappears. Say what the user will see instead of implying that every feature remains available. Fault tolerance is a deliberate choice about which functions continue, which pause, and which data must be protected.

## 18. Remove a backend from traffic before stopping it

An instance can stop receiving new requests while existing requests are still running. During a deployment or maintenance, the process usually marks itself unready, waits for routing updates, allows in-flight requests to finish within a limit, and then stops.

Killing it immediately can reset a connection or time out a request mid-operation. Waiting forever can leave a deployment stuck behind a hung request. Shutdown should be bounded, stop accepting new work, and let current work finish or cancel it correctly. A write interrupted mid-request still depends on transactions and idempotency; draining does not turn an unfinished operation into a committed one.

Kubernetes updates EndpointSlices when a Pod is deleted; proxies may stop using a terminating endpoint for regular traffic. A load balancer outside the cluster may have its own update delay. See the [Pod termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).

## 19. A current Kubernetes example

The following example illustrates three replicas, probes, and an internal Service. Probe values are starting points; the image and health endpoints are placeholders. Do not apply this manifest as-is.

~~~yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
spec:
  replicas: 3
  selector:
    matchLabels:
      app: checkout
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 1
      maxSurge: 1
  template:
    metadata:
      labels:
        app: checkout
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: checkout
          image: example.invalid/checkout:replace-me
          ports:
            - name: http
              containerPort: 8080
          startupProbe:
            httpGet:
              path: /health/startup
              port: http
            periodSeconds: 5
            failureThreshold: 24
          readinessProbe:
            httpGet:
              path: /health/ready
              port: http
            periodSeconds: 5
            failureThreshold: 2
          livenessProbe:
            httpGet:
              path: /health/live
              port: http
            periodSeconds: 10
            failureThreshold: 3
---
apiVersion: v1
kind: Service
metadata:
  name: checkout
spec:
  type: ClusterIP
  selector:
    app: checkout
  sessionAffinity: None
  ports:
    - name: http
      port: 80
      targetPort: http
~~~

The Deployment maintains the desired replica count and manages rollouts. The Service routes to endpoints matching its selector and state. Startup allows time for initialization; readiness decides whether to receive traffic; liveness determines when the kubelet should restart the container.

**maxUnavailable: 1** permits one Pod to be unavailable at a time; **maxSurge: 1** permits one temporary Pod above the desired count. These settings do not guarantee an interruption-free rollout: capacity must be available, the new Pod must become ready, and the application must handle shutdown and compatible migrations. See [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/).

To try IP affinity, replace the Service setting with:

~~~yaml
  sessionAffinity: ClientIP
  sessionAffinityConfig:
    clientIP:
      timeoutSeconds: 1800
~~~

This routes using the IP address visible to the Service. It is not an HTTP cookie and does not copy state out of a Pod. Do not enable it only because the session is in memory; first decide what happens when the Pod or machine disappears.

Kubernetes probes can use HTTP, TCP, exec, or a gRPC health check. An open TCP port only proves that a connection was accepted; it does not prove the application can handle the business operation. See [Liveness, Readiness, and Startup Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/).

## 20. Choose the design through state and failure contracts

Before enabling affinity or adding replicas, answer:

1. Are we replicating code, session state, or data?
2. Which requests must reach the same instance, and why?
3. If an instance disappears after receiving a request, what does the client know about the result?
4. Must state survive a process restart, machine failure, zone outage, or only the next request?
5. What persistence, replication, failover, and lag contract does its store provide?
6. Which probe removes traffic, and which probe may restart a process?
7. How long do endpoint and load-balancer updates take?
8. How much capacity remains after losing one replica or failure domain?
9. Does the user see an error, a stale read, or a fallback when a feature is unavailable?
10. Have we tested recovery from that failure?

If state does not need to stay local, stateless requests usually make it easier to move work among instances. If local state reduces latency, treat it as a reconstructable cache unless it has an explicit persistence and recovery mechanism. If state must survive, put it in a store with a suitable contract and design separately for failures of that store.

## Check yourself

### 1. Three application replicas run on one machine. What can still stop all three?

**Answer:** The machine, power, kernel, network interface, or shared system process can be a common failure domain. Multiple processes do not create physical independence.

### 2. Cookie affinity remains, but the Pod holding the session is deleted. Can the cookie restore the session?

**Answer:** No. The cookie only routes or carries an identifier/token. If state existed only in the deleted Pod’s memory, another Pod does not have it.

### 3. Does a Service using ClientIP guarantee a separate Pod for every Internet user?

**Answer:** No. The Service uses the address it observes; a proxy or NAT can make many users share one address. This mechanism also does not read an application cookie.

### 4. Can a request still reach a Pod after its readiness check has failed?

**Answer:** Yes. Probes, EndpointSlices, proxies, and open connections update at different times. Readiness affects new requests after the change propagates; it cannot withdraw a request already sent.

### 5. Process A disappears after POST /orders and the client times out. Should the client immediately retry?

**Answer:** The client does not know whether the order committed. The API needs an idempotency key or a status query so the same operation does not create a second order.

### 6. Do three application replicas and two database read replicas guarantee that a new write is immediately visible?

**Answer:** No. An asynchronously replicated read replica may lag. The application needs an appropriate freshness or read-your-writes contract.

### 7. One replica handles 100 requests per second. Is it safe to routinely send 300 requests per second to three replicas?

**Answer:** Only if measured capacity and headroom support it. After one fails, two replicas would receive the full load; uneven distribution and downstream limits also matter.

### 8. Should readiness restart the application when the database is temporarily unreachable?

**Answer:** Not by default. Readiness may stop traffic; liveness should restart only an internal failure a restart may fix. Restarting the fleet during a shared database outage can make recovery worse.

### 9. Can consistent hashing recover a session from a failed replica’s memory?

**Answer:** No. It limits how many keys move when membership changes. Lost state returns only if there is a stored copy or a way to reconstruct it.

### 10. The application spans three zones, but the session store exists only in zone A. Can the system survive losing A?

**Answer:** Application processes may remain alive, but session-dependent functions may not work. Evaluate the full dependency path and data, not just container placement.

## Sources and scope

- Sam Newman, *Building Microservices*, Chapter 11, PDF pp. 225–264. This lesson focuses on failure domains, capacity, load balancing, controlled degradation, service availability versus data durability, replication lag, and service discovery. W144 also explains that autoscaling needs headroom for detection and instance-startup delay, and separates replica recovery from traffic capacity. Timeouts, circuit breakers, bulkheads, idempotency, chaos testing, work queues, database scaling, CQRS, caching, CAP semantics, and service documentation are routed to their specialist lessons.
- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.242–243: database availability is not the same as durability of its data; read replicas can expand read capacity but return stale data until replication catches up. Database-specific promotion and failover are covered in the Database lessons.
- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.236–240: scale-up versus scale-out, capacity and failure domains, separating workloads with different criticality, SLA limits, load balancing, TLS termination, VLANs, and configuration management. Book-era examples and products remain in their publication context, not as current configuration guidance.
- Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Adding Computing Resources,” physical PDF pp.99–100 (printed pp.85–86): scaling up by adding CPU/RAM/storage to an existing server; scaling out by adding server instances and distributing load; Figure 6-2 shows a load balancer, web servers, distributed cache, and shared/replicated databases. This is an illustrative architecture; consistency, replication, and sharding details belong to the specialist Database notes.
- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.250–251: the author distinguishes scheduled scaling ahead of a predictable peak from reactive scaling for an unexpected surge; the example takes at least ten minutes to provision a machine; he recommends load-testing policies, separating failed-instance replacement from load-driven scaling, notes that a five-instance floor can conflict with manual maintenance, and warns against scaling down too quickly. These are the book’s examples and recommendations; actual metrics, sizing, and policy depend on the workload.
- Brendan Burns, *Designing Distributed Systems*, Chapter 5, PDF pp. 60–73. Pp.60–64 support stateless services, readiness, affinity, and session tracking; pp.64–68 on the cache proxy are routed to W146, while p.66 clarifies the limit of IP affinity when a proxy sits between clients and applications. Figure 5-8 on pp.70–71 adds the Nginx HTTPS edge → Varnish → application-replica request path and its proxy headers. Rate limiting on p.69 is routed to W150; certificate lifecycle and trust boundaries are covered in W154 and the Network/TLS note. P.73 is blank and p.74 begins Chapter 6. The book’s old Kubernetes manifests are not copied; the current example above uses supported APIs.
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd ed., Chapter 6, PDF pp. 221–274. This lesson distinguishes application replicas from database replicas and explains basic synchronous/asynchronous replication and lag consequences. Replication algorithms, conflict resolution, and detailed failover belong to the linked Database notes.
- Current Kubernetes documentation, checked November 28, 2026: [probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/), [Service proxies and session affinity](https://kubernetes.io/docs/reference/networking/virtual-ips/), the [Service API](https://kubernetes.io/docs/reference/kubernetes-api/core/service-v1/), [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), and [Pod termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).
- Current NGINX documentation, checked November 28, 2026: the [proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) defines `$proxy_add_x_forwarded_for` as the incoming header plus the appended peer address; the [real-IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html) accepts replacement addresses from configured trusted sources.
- OWASP, [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [Cross-Site Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), checked November 28, 2026.

This lesson focuses on routing, health, application replicas, and session state. It does not claim that one note is enough to configure every load balancer or database; use the contracts and questions above to trace failure domains in a real system.


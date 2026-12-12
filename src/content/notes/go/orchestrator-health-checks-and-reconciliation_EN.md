---
title: "Health Checks, Failure Detection, and Task Reconciliation"
category: "Go"
tags: ["golang", "orchestrator", "health-check", "reconciliation", "reliability"]
description: "Separate container state, application health, and worker reachability; follow how a manager probes tasks, attempts recovery, and handles uncertain outcomes."
updated: 2026-11-27
translationKey: "go/orchestrator-health-checks-and-reconciliation"
---

In [The Manager and Task Dispatch](/en/notes/go/orchestrator-manager-and-dispatch/), the manager receives a request, chooses a worker, and asks again to learn what happened to the task. This note continues at the point where that follow-up check encounters trouble: a task has been running for a while, but its API begins returning errors or the manager can no longer get a response from the worker.

We will use a small echo service as our example. It accepts JSON and returns the same content. When everything works, users get a response. When the task stops, the worker loses connectivity, or a database the service depends on becomes unavailable, the observations can look similar even though the causes are different. Before restarting anything, we need to know what we are checking and what we still do not know.

## 1. A task marked “running” may not be serving requests

The manager may record a task as <code>Running</code> after the worker reports that it created a container. That tells us the worker observed a runtime milestone; it does not prove the application inside is ready to accept requests. The container may still be running while the application is deadlocked, has not opened its port, or returns an error for every request.

Conversely, the manager not receiving a response from the worker does not prove the container stopped. The worker API may be broken while Docker and the container continue to run. A timeout is an observation about the manager’s network call, not a direct result from checking every process on the worker.

That is why Chapter 9 separates the worker’s container inspection from the manager’s call to an application health endpoint. These checks look at different layers.

## 2. A failure can begin at several layers

Chapter 9 changes the example from a static web server to an echo API, then lists the places where things can fail. This table groups them by what the manager or user may observe:

| Layer | Example | What may fail | What we cannot conclude yet |
| --- | --- | --- | --- |
| Application | Startup error or a bug triggered after a request | The API returns errors or the process exits | The orchestrator does not know whether the cause is a bug or a dependency |
| Task/runtime | Not enough disk space to pull an image; container exits | The task may not start or may stop | CPU/RAM can be available while disk is full |
| Docker daemon | Daemon crashes or restarts | A container may stop under the default behavior | Behavior changes with live restore or another policy |
| Worker component | The worker process exits | The manager cannot send commands or read task state | Existing containers may still run |
| Worker machine | Machine shuts down, reboots, or loses network | The worker API and possibly the task are unreachable | A connection failure does not tell us whether the machine is off or the route is broken |
| Manager | Manager or its machine fails | Users cannot submit new administrative commands | Existing workers and tasks may continue |

The same screen showing “no response” can have different causes. If we collapse all of them into “the task is dead,” the system may restart the wrong thing or create a second running copy.

## 3. The application cannot reach a dependency during startup

Suppose we add a database dependency to the echo service. During startup, the process tries to connect while the database is under maintenance. The application may exit immediately; it could also stay alive, retry, and return <code>503 Service Unavailable</code> until it is ready.

Exponential backoff spaces retries farther apart, which helps avoid sending a burst of requests to a dependency that is already overloaded. But retries do not fix a misconfigured dependency or a database that remains unavailable. If the orchestrator repeatedly restarts the application without changing the underlying cause, it only creates more logs, load, and tasks.

For a temporary error, the application can keep starting in a controlled way and become ready when the dependency recovers. For a configuration error or invalid data, the system should stop and report enough information for an operator to fix it. Not every startup failure should use the same restart loop.

## 4. A bug can appear after the application has started

A process may start successfully and later encounter a bug when a request reaches new code. A health endpoint reports the result of its current check; it does not identify the faulty line and cannot repair the bug.

A restart may temporarily help a stuck process, but if the next request triggers the same bug, the task will fail again. If several replicas use the same image and data, restarting all of them can spread the failure or reduce capacity during high load.

Recovery therefore needs limits and diagnostic information. Tests, small rollouts, contextual logs, and a way to roll back address causes that restarting alone cannot resolve.

## 5. Resources, the Docker daemon, and the worker machine fail differently

A task may not start because the worker is short on memory, CPU, or disk. Disk is often harder to predict: container images, logs, and data from other tasks all consume space. A scheduler may check reservations before placing a task, but actual free space can still change afterward.

The Docker daemon is another component. Under the default behavior described in the chapter, stopping or restarting the daemon can stop containers. Docker documents that live restore can keep containers running while the daemon is unavailable; for daemon upgrades, it is supported only across patch releases, not major upgrades, and networking or user input may still be interrupted. Rebooting the worker machine is a wider failure: the daemon and tasks stop and then need recovery.

When asking “is the task dead?”, identify whether we mean the application process, the container, Docker daemon, or the whole machine. The word “running” without a layer and observation time can lead readers to assume too much.

## 6. A worker component failure is not the same as a container failure

The worker in this system contains at least two things: the Go process that serves the worker API and the machine/runtime where containers run. If only the worker process crashes, Docker may continue running existing containers. Users cannot reach the worker API; the manager cannot read task state, place new tasks, or stop running tasks. The application inside the container may still serve requests.

If the worker machine is shut down or becomes unreachable, the situation is different. The manager may lose both the worker API and the task’s port. Yet a broken router or network partition can look the same from the manager’s side even when the machine remains operational.

Keep these questions separate: “Can I reach the worker API?”, “What state does the runtime report for the container?”, and “Does the application answer its health check?” Each needs a different observation source.

## 7. A manager failure often interrupts control before execution

The manager receives user requests and coordinates tasks. If the manager process stops while workers and their runtime remain independent, running tasks may continue serving. Users cannot create tasks or issue stop commands until the manager is available again.

The book’s example runs a single manager. Whether the manager process or its host fails, independent workers and tasks may continue running while administration is interrupted. Recovery can restart the manager through a host-level process manager, such as systemd or supervisord, and restore its datastore from backup if needed. But the sample manager keeps state in in-memory maps, so restarting its process loses tasks and events unless they were persisted elsewhere.

Running multiple managers removes one failure point but requires the instances to agree on tasks, assignments, and who may issue commands. Choosing a leader, synchronizing state, and transferring authority when a leader fails lead to consensus and protocols such as Raft. Chapter 9 only introduces this boundary; it does not implement a replicated manager system.

## 8. Choose one owner for restart decisions

Docker has restart policies for containers; an orchestrator can also monitor tasks and send a command to recreate them. If both the runtime and manager restart without coordination, each may observe a different state and create competing recovery loops.

That does not mean Docker restart policies are always wrong. Current Docker documentation recommends restart policies for container lifecycle and distinguishes them from <code>--live-restore</code>. The four main choices have different scopes:

| Policy | When the container exits | What to remember |
| --- | --- | --- |
| <code>no</code> | Do not restart automatically; this is the default | The daemon performs no automatic recovery |
| <code>on-failure[:max-retries]</code> | Restart after a non-zero exit code; optionally limit attempts | It does not restart a container only because the daemon restarted |
| <code>always</code> | Restart when the container stops | After a manual stop, it waits for a daemon restart or a manual start command |
| <code>unless-stopped</code> | Similar to <code>always</code> | If an operator stopped the container, it remains stopped after a daemon restart |

The book’s example runs <code>timboring/echo-server:bad-exit</code> with <code>--restart=on-failure:1</code>, asking Docker to try at most one restart after a non-zero exit. This demonstrates Docker’s retry loop; it is not a recovery decision by the manager.

The book also notes that Docker commonly runs as a systemd unit on Linux; systemd can bring the daemon back after a machine reboot. That supervises the daemon lifecycle, which is separate from a per-container restart policy. If Docker is already restarting a container inside an orchestrator, the manager needs to know so that it does not issue a competing recovery decision.

Current Docker documentation also waits until a container has started successfully and has been monitored for at least 10 seconds before applying the policy. This avoids a restart loop for a container that cannot start at all. This is Docker Engine policy behavior; it does not by itself tell the manager what task status to report to users.

For a standalone container, the daemon may be the right owner. For an orchestrator that manages desired state, the manager may own recovery while the runtime only carries out the operation. The important decision is who is the source of truth for each state, which component issues a restart, and how the other records the result. If both are allowed to decide, define a coordination rule instead of assuming they understand one another.

## 9. A missed heartbeat does not prove the worker is dead

Suppose the manager calls the worker but receives no response before its deadline. At least three things may have happened: the worker crashed, it is still running but overloaded, or packets/routes between the machines failed. A timeout cannot distinguish these cases.

In an asynchronous network model, message delay may have no known upper bound. A failure detector can suspect that a process stopped, but in some situations it will incorrectly suspect a process that is still alive. Failure-detector theory describes goals such as eventually detecting processes that really failed and accuracy, meaning avoiding suspicions about correct processes; real detectors balance these properties under their assumptions and timeouts.

A ping checks only one communication path. A worker may ignore ICMP but accept TCP, or the reverse. The API should therefore represent the confidence level: <code>Unknown</code> or <code>Suspected</code> is different from <code>Failed</code> confirmed by a runtime observation.

## 10. Ask “healthy at which layer?”

A health check is meaningful only when it says which component it represents. We can check:

| Signal | What it answers | What it does not prove |
| --- | --- | --- |
| Process alive | The process has not exited | It can still handle requests |
| Container state | The runtime reports the container running or stopped | The application behaves correctly |
| Worker API | The manager can send commands/read tasks through the worker | The container is healthy |
| Application liveness | The app appears to make progress and is not deadlocked according to this check | The app is ready to receive traffic |
| Readiness | The app can accept the type of request the system plans to route to it | The process must be restarted if it is not ready |
| Dependency check | A particular dependency responds to a particular call | Every endpoint of the service is broken when that dependency fails |

Chapter 9 uses both worker-side container inspection and a manager-side application endpoint. Combining the results into one boolean would hide which component needs action.

Docker also provides the <code>HEALTHCHECK</code> instruction. The Engine records <code>starting</code>, <code>healthy</code>, or <code>unhealthy</code> alongside the container's normal state, using an interval, timeout, and consecutive-failure count. Docker emits a health event when the status changes. Treat that as a signal for a controller to read and apply policy; do not assume that <code>unhealthy</code> by itself recreates the container. Docker's restart policy handles a container that exits; reacting to a health event requires a separate management mechanism.

## 11. The worker inspects the container through the runtime

This section places two checks in different components. The worker periodically asks Docker about each container, then updates the task state and assigned ports. The manager periodically calls the application endpoint; if it does not return HTTP 200, the manager sends an event to the worker to try starting the task again. A healthy application endpoint does not prove that the worker process is healthy, and vice versa. Operations need separate signals for those concerns.

The worker calls Docker <code>ContainerInspect</code>. Its response carries an error and a <code>ContainerJSON</code>; the <code>State</code> field is Docker’s view at that moment. The book’s note distinguishes labels shown by <code>docker ps</code>, such as <code>created</code> or <code>exited</code>, from the flags inside <code>State</code>, including <code>Running</code>, <code>Paused</code>, <code>Restarting</code>, <code>OOMKilled</code>, and <code>Dead</code>. <code>StateString</code> derives the displayed label from those flags, so a UI label should not be treated as a separate state field by default.

The Go package path can change between SDK versions. Docker's current documentation directs Go users to <code>github.com/moby/moby/client</code>; when writing new code, follow the documentation for the SDK version you pin instead of copying the book's import path unchanged.

The book’s <code>UpdateTasks</code> loop scans tasks the worker currently records as <code>Running</code>, inspects each one, then synchronizes its state and <code>HostPorts</code>. The wrapper sleeps for 15 seconds after a pass, so the actual interval is processing time plus 15 seconds, not an exact fixed 15-second schedule. This is closer to runtime observation than the manager inferring from a timeout, but it is still only a snapshot.

The <code>Inspect</code> listing creates a new Docker client on every call even though the <code>Docker</code> struct also has a <code>Client</code> field; the listing does not use that field. It ignores the client-construction error and calls the API with <code>context.Background()</code>, so there is no deadline. In production code, configure and reuse the client, check construction errors, and give each inspect call a time budget so a slow Docker daemon cannot hold the worker indefinitely.

<code>DockerInspectResponse</code> preserves both the error and the container. That distinction matters: if the Docker API call fails, the worker has no trustworthy observation of the container. A runtime-read error does not by itself prove that the task stopped.

## 12. Read an inspect error as “not known,” not “dead”

The prose before Listing 9.5 says a task should become <code>Failed</code> whenever its container is not <code>running</code>, but the printed code compares only the string <code>Status == "exited"</code> and separately handles a missing container. Other states such as <code>paused</code>, <code>restarting</code>, or <code>dead</code> do not enter that branch even though they are not <code>running</code>. This is a difference between the stated intent and what the listing actually does.

The <code>updateTasks</code> listing logs an error when <code>Inspect</code> fails, then continues processing the response. If <code>Container</code> is nil, it marks the task <code>Failed</code> but does not leave the branch; the next code still reads <code>resp.Container.State</code> and later reads the container’s port information. When a Docker error leaves the container response nil, the next access can panic. An inspect error only means the worker could not read the runtime; keep the outcome unknown and try another observation rather than treating a connection failure as proof that the container died.

A failed inspection because the daemon did not respond differs from a successful inspection that shows the container exited. A sound design classifies the result: a confirmed stopped task, a temporary runtime read error, or invalid/missing container data. Each case needs its own state, error, and policy.

The code also checks the specific status string <code>exited</code>, although the preceding prose says “not running.” A runtime can report other states such as <code>restarting</code>, <code>paused</code>, or <code>dead</code>. Policy should define which states are active, transitioning, or failed rather than relying on one string branch.

This loop both reads and mutates <code>Worker.Db</code>. If a handler or another loop accesses the map and task pointers without a shared mutex or a single state owner, the race detector can report a data race; Go maps are not safe for concurrent writes. Choose one owner for state, or take a snapshot under a lock and do network work after releasing it.

## 13. The application defines its own health check

The task in the book adds a <code>HealthCheck</code> field, usually containing a path such as <code>/health</code>; the user supplies that endpoint when submitting the task. The path may have another name as long as its contract is well defined and stable. The echo service returns <code>200</code> for the endpoint; <code>/healthfail</code> returns an error so we can observe the manager restarting the task.

This gives the application a say in what check represents its health. One service may only confirm that the process is accepting requests; another may need to read configuration, inspect its connection pool, or confirm that a queue has capacity. But if every dependency is folded into one result, a dependency outage may make the entire task restart even while the process is running and able to recover.

Define exactly what the endpoint checks, which errors it reports, how long the probe waits, and who can see detailed output. The endpoint does not become a universal definition just because it is named <code>/health</code>.

## 14. The manager must find the right worker and application port

To call a task, the manager looks up its worker in <code>TaskWorkerMap</code>, finds the host port Docker assigned, then combines the worker address, port, and health path. The worker API and task application listen on different ports; the manager cannot send the application probe to the worker API port and infer app health.

The book’s <code>getHostPort</code> helper returns the first binding it finds in a map. If a task has several ports, map iteration is not a contract for choosing the application port. If the map is empty or a binding has no entries, the helper may return nil or index out of range. <code>strings.Split(worker, ":")</code> also does not parse every IPv6 address correctly.

A more durable design makes the task declare its port/protocol/path, stores the resolved endpoint as structured data, and validates missing or malformed values before the loop uses them. Do not let a task provide an arbitrary URL that makes the manager call an internal address outside the assigned worker.

## 15. Probe tasks only after they reach the right state

The manager in the book calls an application health check only for tasks in <code>Running</code> or <code>Failed</code>. A task in <code>Pending</code> or <code>Scheduled</code> is still being dispatched or started, so it may not have an endpoint yet. <code>Completed</code> is a normal terminal state and does not need to be restarted.

This ordering avoids treating “the port is not created yet” as an application health failure. However, the simple state table in the earlier note does not clearly separate intent from observation. If the manager sets <code>Running</code> before the application is ready, the probe may run too early; if it waits too long to probe, it detects failures more slowly.

A state machine should distinguish at least the requested state, dispatch state, container state, and application readiness. The controller can then tell which checks are valid, and users can see what each status describes.

## 16. One probe round produces a result and a decision

The manager’s health-check loop walks a task snapshot. If a task is <code>Running</code>, the manager calls its application URL. In the book’s code, only HTTP 200 passes; a connection error or any other status becomes an error and the manager restarts. A task already in <code>Failed</code> goes directly to the restart branch.

Keep the **probe result** separate from the **recovery decision**. “The HTTP request timed out” describes what the manager observed; “restart the task” is the manager’s policy. A system might instead wait, mark the task unknown, stop routing traffic to it, or restart after several consecutive failures. One status code should not choose the action for every system.

If an endpoint uses <code>204 No Content</code> to report health, the listing’s <code>StatusCode == 200</code> condition treats it as a failure even though it is a valid 2xx response under a different contract. The health check must define which status and body both producer and consumer understand.

## 17. Three restart attempts are an example limit, not a complete retry policy

<code>doHealthChecks</code> only restarts while <code>RestartCount &lt; 3</code>. One failed check may trigger a restart immediately; the code does not wait for several consecutive failures to filter a brief delay. The loop runs every 60 seconds, so detection time depends on its phase and how long the endpoint call takes.

The number 3 in the book is an example limit, not a universal rule. Distinguish three things: how many consecutive probes must fail before acting, the maximum number of restarts, and the pause between restarts. A slow-starting service needs warm-up time; a transient error needs backoff; a persistent configuration error should stop early and provide a useful message.

The code also increments <code>RestartCount</code> before the worker confirms a restart. If the POST never reaches the worker, the count may still increase. The <code>DoHealthChecks</code> loop sleeps for 60 seconds after each pass, so processing and endpoint-call time add to the interval between passes. If the manager restarts and loses its in-memory state, the count disappears too. A meaningful policy records each attempt, confirmed result, time, and cause in storage with durability appropriate to the system’s promise.

## 18. Restarting a task is a sequence that can be interrupted

When it decides to restart, <code>restartTask</code> looks up the old worker in <code>TaskWorkerMap</code>, changes the task to <code>Scheduled</code>, increments the count, and updates Task DB before sending a TaskEvent over POST. Only then does the manager marshal the event and send it to the worker API; the worker queues the command before calling the runtime. So <code>Scheduled</code> is the manager’s expected state, not proof that the worker received the command. The listing also sets <code>TaskEvent.State</code> to <code>Running</code> while the embedded <code>Task</code> already has <code>State=Scheduled</code>; those fields disagree in the same payload.

If marshaling fails, the listing returns after changing state and incrementing the count. If POST fails, it logs the error and puts the task back in the <code>Pending</code> queue; that attempt has still consumed restart budget without confirmation that the worker received it. When the worker returns a status other than <code>201 Created</code>, the error branch has <code>return</code> statements before its intended log/print calls, so that diagnostic never runs. On success, it decodes the response into <code>newTask</code> but ultimately logs <code>t</code> and does not use the decoded value to update Task DB. These are behaviors of the book’s listing, not a complete state-synchronization contract.

We can separate this sequence into milestones:

1. The manager decides to try a restart.
2. The manager records the expected state and increments the attempt count.
3. The worker receives the event, or the manager times out while sending.
4. The worker performs the runtime operation.
5. The worker observes the container and reports back.

If the manager times out at step 3, it does not know whether the event failed to arrive or arrived while the response was lost. If it sends a new event ID on retry, the worker may create another task. If state is written before dispatch, it may say <code>Scheduled</code> even though the worker received no command. The earlier note on [the manager and dispatch](/en/notes/go/orchestrator-manager-and-dispatch/) explains request identity and uncertain HTTP outcomes in more detail.

The book restarts on the old worker. It does not automatically choose another worker when the old one is unreachable. Moving a task requires a separate decision because the old container may still exist and produce side effects.

## 19. Follow one task through healthy, unhealthy, and the restart limit

Initially, both the manager’s and worker’s <code>/tasks</code> APIs return empty lists. Listing 9.13 stores a task in <code>task1.json</code> and submits that file as the body of <code>POST /tasks</code> to the manager. The payload has an outer event ID and state plus an embedded task with its own ID and state; these are distinct layers of data, as in the earlier dispatch discussion.

After the worker creates a container, the manager’s <code>GET /tasks</code> returns the task as <code>Running</code>, with a <code>ContainerID</code>, <code>HealthCheck=/health</code>, and <code>RestartCount=0</code>. Although the request names container port <code>7777/tcp</code>, the output shows different host ports can be assigned: for example, 49155 over IPv4 and 49154 over IPv6. The manager calls the health endpoint through a bound host port; the sample log receives HTTP 200 and completes the check round. This trace follows submission → worker container creation → manager probe → API observation.

Listing 9.7 builds the endpoint from the worker address, the application’s host port, and the task path. <code>getHostPort</code> returns the first binding in a map rather than selecting by a declared application port; it returns nil when no binding exists, and the caller dereferences it. The example therefore does not prove every port configuration is safe; the port needs to be declared and validated before probing.

In the smoke test, the book runs the echo service separately on port 7777. The prose says the <code>/health</code> and <code>/healthfail</code> responses have empty bodies, but curl output shows <code>OK</code> and <code>Internal server error</code>. The manager checks only the status, so the mismatch does not change the listing’s decision. The startup example on p267 only confirms the goroutines and empty APIs are running; task submission and the end-to-end trace begin on p268.

The second task uses similar echo-service settings but sets its health path to <code>/healthfail</code>, which returns a non-200 response. The log says the check did not return 200 and the manager tries to add the task again. The prose says the manager stops after three restarts, but it calls the counter <code>RetryCount</code> while the illustrated API JSON uses <code>RestartCount: 3</code>. That is a source field-name discrepancy. More importantly, after the limit the returned object still has <code>State=Running</code> even though every health check fails. The container and process may be running while the service is unhealthy; “Running” alone should not be treated as readiness. A real system should preserve health status separately, stop retries according to policy, and tell an operator when the budget is exhausted.

The book also manually stops the first container with <code>docker stop</code>. The next check cannot connect to its health endpoint, the manager logs that it adds the task again, the worker creates a container with a new ID, and the next GET shows <code>RestartCount=1</code>. The trace shows an observed recovery after an application request fails; it does not directly show a ContainerInspect result for this stop. Treat it as an example of recovery behavior, not proof that one probe alone always distinguishes a dead container from every network failure.

## 20. When the worker disappears, keep the outcome unknown

Suppose task <code>T42</code> is on Worker A. The manager’s health request and Worker API call both time out. A network partition may prevent the manager from reaching A while the task continues to serve requests elsewhere. The worker process may also fail while the container keeps running; only a machine or Docker daemon failure necessarily stops the runtime.

An observation table can preserve the distinction:

| Time | What the manager asks | What it receives | Safe conclusion |
| --- | --- | --- | --- |
| 10:00:00 | GET health and GET worker tasks | HTTP 200; task T42 Running | The application answered at this observation |
| 10:01:00 | GET health and GET worker tasks | Both calls time out | The worker/task cannot currently be observed from the manager |
| 10:01:15 | Restart task on Worker B | No confirmation that A stopped | There is a risk both copies will act |
| 10:03:00 | Worker A reconnects | Same task ID and old container still Running | Reconcile before placing another task |

If the controller treats the 10:01 timeout as proof the task died, it may create a second instance on B while A is still working. When A returns, two processes may execute a job that should have only one owner.

## 21. Reconciliation compares desired state with observed state

In a controller design, **desired state** is what the user requested, such as “T42 should have one running instance”; **observed state** is what the manager has confirmed from the worker, runtime, or application, with an observation time and source. Reconciliation repeats three steps: read both sides, calculate an action that reduces the difference, and apply an action that is safe to repeat.

| Desired | Latest observation | Possible action |
| --- | --- | --- |
| T42 should run | Worker A reports T42 healthy | Keep it; update the observation time |
| T42 should run | Runtime confirms the container exited | Try a restart under the retry policy |
| T42 should run | Worker A cannot be reached | Mark suspect/unknown and try to observe again |
| T42 should stop | Worker still reports running | Send a stop command for the same task identity |
| T42 should run on B | A has not been confirmed stopped | Require fencing or another way to prevent two owners before creating a replacement |

Reconciliation does not mean running the same command until it “works.” Each action needs a stable identity and a condition for applying it; if the previous result is unknown, the next pass should look up the old operation before creating another one. When a task performs external side effects, the application needs idempotency or a generation/token that prevents an old worker from acting.

The book’s manager does not have durable storage, a generation, or a fencing token. These are design extensions, not evidence that polling every 60 seconds provides exactly-once execution.

## 22. Startup, liveness, and readiness answer different questions

A single <code>/health</code> endpoint is often asked to do too much. Kubernetes separates three probe types so the designer must identify the decision being made:

| Type | Question | Common action after a failure threshold |
| --- | --- | --- |
| Startup | Has the application finished starting? | Allow more initialization time; restart if it exceeds the threshold |
| Liveness | Is the process making progress, or could it be deadlocked? | Restart after enough failed checks |
| Readiness | Should new traffic be sent to this instance? | Remove it from the traffic path; a restart is not necessarily required |

If the database is temporarily unavailable while the process can recover, liveness may pass while readiness fails. If a readiness failure also restarts the process, several instances can restart at once while the database is already overloaded. Kubernetes warns that a bad liveness configuration can cause cascading failures; a startup probe gives initialization its own window.

This is a current distinction for learning, not a claim that the book implements all three probes. Chapter 9 uses one health endpoint and connects failure directly to a restart.

## 23. A health endpoint is a contract for its consumer

A service can be running and still fail to do useful work when its database or a service it calls is unavailable. The REST Cookbook opens Recipe 5.11 by observing that each additional dependency adds another path that can leave a service unavailable. Before defining an endpoint, decide which question it answers: is the process alive, is the service ready for traffic, or is a particular dependency working? Collapsing every answer into one “healthy” state can make a controller restart the wrong component or lead an operator to infer too much.

A health response can use only an HTTP status if the manager and application share that contract. The Cookbook presents a JSON body from an older draft; its fields help only when the consumer knows how to interpret them:

| Field | Meaning in the book's example |
| --- | --- |
| <code>status</code> | Overall state: <code>pass</code>, <code>fail</code>, or <code>warn</code>. The draft suggests 2xx–3xx for pass, 4xx–5xx for fail, and a successful response with a warning for warn. |
| <code>version</code>, <code>releaseId</code> | The public API/service version and the running release; they identify the contract and deployment being checked. |
| <code>notes</code>, <code>output</code> | Short health notes and output/error information. Output can be sensitive, so its detail should depend on the caller's permissions. |
| <code>checks</code> | A collection of checks for downstream services. The example includes <code>componentId</code>, <code>componentType</code>, <code>observedValue</code>, <code>observedUnit</code>, <code>status</code>, <code>affectedEndpoints</code>, <code>time</code>, and <code>output</code>. |
| <code>links</code>, <code>serviceId</code>, <code>description</code> | Links to additional health information, a service identifier, and a human-readable description for operators. |

In the example, one check reports a datastore's response time in milliseconds and which endpoints are affected. This is a timestamped observation, not proof that the whole system will remain available or that every failure originates in the datastore.

The book recommends a health resource that can be requested with GET and suggests the <code>/health</code> path, but the draft does not require that path. Figure 5-6 shows a Home resource linking to the health resource through a safe affordance, with a link back to Home. Clients should follow the relations defined by the contract rather than assemble URLs from field names.

The standard’s history matters: the cookbook recipe was based on an Internet-Draft called <em>Health Check Response Format for HTTP APIs</em>. The current IETF Datatracker marks that draft expired, not approved by the IETF, and without an RFC stream; IANA also has no <code>application/health+json</code> in its media type registry and no <code>health-check</code> in its current link-relation registry. So describe it as a format/draft used by some systems, not as an approved RFC standard. If you adopt it, treat it as a contract you publish and make sure both the probe consumer and service support it.

The Cookbook also shows advertising the endpoint with a <code>health-check</code> relation in an <code>OPTIONS</code> response and with a <code>Health</code> property in service metadata. <code>Health</code> is an extension value in the APIs.json example, not a standard property that every parser must understand. The <code>health-check</code> relation is not currently in the IANA registry; a client understands it only if both sides have agreed to it, or if they use a namespaced relation URI controlled by the organization. Under RFC 9110, an <code>OPTIONS</code> response is not cacheable; it can help discover a link, but it should not be treated as a cacheable metadata store. The note on [OpenAPI and checkable contracts](/en/notes/go/api-openapi-design-and-reusable-schemas/) explains API catalogs and descriptions in more detail; here, the key point is that metadata helps a client discover the health resource but is not the health response itself.

The endpoint should return only what the caller needs to make a decision. Details such as database addresses, exceptions, configuration, tokens, or internal names should be available only to callers with the right permissions. A public response may say only pass/fail; detailed diagnosis belongs in access-controlled logs and telemetry.

## 24. Caching can reduce load but make the state stale

If every manager polls many tasks continuously, health requests consume connections and application resources too. Caching can reduce repeated calculation or dependency queries. But a response with <code>max-age=3600</code> may still be considered fresh for an hour, while the controller expects to notice a failure within one minute.

Choose the cache policy for the goal: a liveness probe that needs a current answer may use <code>no-store</code> or a short lifetime; an informational endpoint may allow a longer cache when readers accept delay. If the service uses <code>ETag</code> and conditional GET, the consumer must handle “not modified” together with the old representation it already holds; it must not treat 304 as a fresh health body when it has no cached representation.

A health check should not become a debug endpoint either. The Cookbook says <code>pass</code>, <code>fail</code>, or <code>warn</code> is often enough for a consumer. It discourages a callback endpoint that pushes responses to every subscriber: the number of subscribers can grow into the thousands and turn the probe into load against the service. A GET resource with an appropriate cache is easier to bound.

Responses may vary by caller: an anonymous request might receive only a basic state, while an authenticated operator can see detailed component information. If a service adds fields beyond the defined format, the Cookbook recommends doing so compatibly and publishing human-readable documentation. A probe called too frequently, one that queries every dependency deeply, or one that returns raw exceptions can still add load and expose information.

## 25. Timeouts, retries, and permissions need clear limits

The manager should bound the time it spends on each probe and worker command. Listing 9.7 calls <code>http.Get</code> directly, sets no timeout, and does not close <code>resp.Body</code>; Listing 9.10 also sends POST without a deadline and leaves the response body open. Go’s <code>http.Client</code> can set an overall timeout; a request context can set a deadline or cancel a specific call. After receiving a response, the client must close <code>Body</code>. Cancellation releases waiting time and resources for the caller, but it does not undo a side effect the worker already performed.

Calling a health URL from a task-supplied field is a network action. Validate that it is an allowed path on the task’s assigned endpoint, reject arbitrary hosts, limit redirects and response bodies, and apply suitable authentication or network policy. If the manager sends a user-controlled URL through its own client, a caller may try to make the manager access an internal service outside the assigned worker.

The checking goroutines in the book run infinite loops with <code>time.Sleep</code>. A real service needs cancellation/lifecycle handling so those loops stop during process shutdown; do not hold a mutex while making HTTP calls, and make clear which loop owns each piece of state. If probes can overlap, limit their concurrency or let one controller loop process each task.

Retries need backoff, jitter, a budget, and error classification. A 500 probe result, timeout, invalid response, and unavailable runtime API are different observations. Record <code>lastCheckAt</code>, the result, the error class, count, and action attempted so the operator does not have to infer everything from one RestartCount.

## 26. Check yourself: does a missing heartbeat prove the process died?

Worker A has not answered the manager for 30 seconds. Task T42 may have stopped, the worker process may have crashed while the container is still running, or the network between A and the manager may be partitioned. The manager is about to start T42 on B.

**What should it do before creating a second instance?** Keep T42 in an unobserved state; try to obtain a new observation with a bounded deadline; use the stable T42 identity to query the worker/runtime when connectivity returns; and if it decides to move the task, use a way to prove or fence the old A instance, or make the application safe to process duplicates. One timed-out GET is not enough evidence that the old instance can no longer create side effects.

**When can we call the task failed?** When an authoritative source for the relevant layer confirms failure, such as an accessible worker reporting that the runtime container exited, or an application policy observing enough consecutive probe failures. State the scope of the conclusion: “the container exited” differs from “the worker is unreachable” and “the service is not ready.”

## 27. What Chapter 9 handles and what it leaves open

The chapter groups failure domains from the application, task, and Docker through the worker, worker machine, and manager, then follows a real task path: submit JSON to the manager, create a container, probe its health endpoint, and attempt recovery after an unhealthy response or a stopped container. The trace shows two limits worth keeping in mind: after three restarts, the API can still report <code>Running</code> while health checks fail; and a probe that cannot connect is an observation from the manager, not an explanation of the cause.

The book’s summary says automatic recovery handles only a small set of failure scenarios. Beyond that, the system should provide useful debugging information; this example does not implement task logging. Part 4 introduces two refactorings: Chapter 10 abstracts scheduling behind an interface so RoundRobin can be replaced or E-PVM used, then makes Manager depend on that interface; Chapter 11 does the same for storage, with in-memory and persistent implementations, and refactors both worker and manager. These are later chapter scopes, not capabilities of Chapter 9’s health loop.

## Sources and scope

The main mechanism is adapted from <em>Build an Orchestrator in Go</em>, Chapter 9, PDF pp.236–274. All five blocks were read, Listings 9.1–9.14 and the curl/Docker trace were inspected; the chapter has no separate figures or tables. Listing defects are distinguished from behavior proposed by this note; examples are reasoned from the book and were not executed.

Health status and caching are also informed by Recipe 5.11 in <em>RESTful Web API Patterns and Practices Cookbook</em>, PDF pp.234–240: R0227 read the p234 opening; R0235 read the fields, response example, cache/link discovery, callback fan-out, and extension limits on pp.235–240. The recipe relies on an expired Internet-Draft; its current status was checked separately.

- [Docker restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/), [live restore](https://docs.docker.com/engine/daemon/live-restore/), and [Dockerfile HEALTHCHECK](https://docs.docker.com/reference/dockerfile/#healthcheck) — container restart policies, keeping containers alive while the daemon is unavailable, and Docker’s recorded health state.
- [Docker Engine Go SDK](https://docs.docker.com/reference/api/engine/sdk/) — the current Go client package documented by Docker; calls may differ from the book's code.
- [Kubernetes startup, liveness, and readiness probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) — the difference between initialization, process restart, and traffic eligibility.
- [Go net/http](https://pkg.go.dev/net/http) and [context](https://pkg.go.dev/context) — timeouts, response bodies, and request cancellation.
- [Unreliable Failure Detectors for Reliable Distributed Systems](https://ecommons.cornell.edu/entities/publication/7948ff49-7263-49f8-a29b-d062e7cbb240) — completeness and accuracy of failure detectors in distributed systems.
- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) — freshness, `no-store`, validation, and reuse of a stored representation after a 304 response.
- [The health-check response Internet-Draft](https://datatracker.ietf.org/doc/draft-inadarei-api-health-check/) — an expired draft; [IANA Media Types](https://www.iana.org/assignments/media-types) and [IANA Link Relations](https://www.iana.org/assignments/link-relations) — current registration status for its media type and link relation.
- <em>RESTful Web API Patterns and Practices Cookbook</em>, Recipe 5.11, PDF pp.234–240 — health-status fields, downstream checks, link discovery, caching, callback fan-out, caller-dependent details, and extension compatibility.

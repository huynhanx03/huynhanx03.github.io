---
title: "Worker APIs and Metrics: Communicate, Observe, Then Decide"
category: "Go"
tags: ["golang", "orchestrator", "http-api", "metrics", "linux", "scheduling"]
description: "Follow a request through the worker API, then read CPU, memory, and disk values with their scope, age, and limits."
updated: 2026-11-27
translationKey: "go/orchestrator-worker-api-and-metrics"
---

A manager needs to send a task to a worker, ask what the worker knows about it, and decide which worker should receive the next task. An HTTP response can tell us that a request was received; it does not necessarily prove that a container has started. In the same way, a CPU number read just now describes the machine at some point in time; it does not necessarily tell us how much CPU the worker can promise to a new task.

This note connects two worker responsibilities. The API lets a manager send commands and read state; metrics provide evidence that helps the manager consider placement. We will follow a request from its route to the queue, then read Linux measurements with their units, timing, and scope. Along the way, we will audit the book’s examples: some HTTP status handling, task ID validation, and resource percentage calculations need correction.

## 1. The manager needs a way to call a worker

In [Worker and the container runtime](/en/notes/go/orchestrator-worker-and-container-runtime/), the worker already has a queue, task storage, and a runtime that can create or stop containers. Those pieces alone do not let a manager on another machine call the worker. Chapter 5 wraps those operations in an HTTP API.

The book’s API supports three main operations:

| Request | What the manager wants to do |
| --- | --- |
| <code>GET /tasks</code> | Ask which tasks the worker knows about. |
| <code>POST /tasks</code> | Send a task for the worker to process. |
| <code>DELETE /tasks/{taskID}</code> | Ask the worker to stop a known task. |

The API does not do the worker’s job. It receives and checks a request at the protocol boundary, then calls the appropriate application behavior or puts a command on a queue. This separation lets us change the HTTP contract without rewriting task lifecycle rules. It also lets a worker process a task without holding the manager’s connection open for the entire runtime operation.

The manager is an API client; the worker is an API server. Figure 5.1 shows the manager calling the worker, which then calls the runtime. Figure 5.2 separates the HTTP server, router, routes, handlers, and worker. Both figures emphasize the same boundary: HTTP is the entry point, not the place where all task execution logic belongs.

In Chapter 5, the API exposes these three operations over the network so a manager on another machine can call the worker. “The request succeeded” in the diagram means the API handled the request according to its contract; it does not by itself prove that a container is running and healthy.

## 2. A request passes through the router, handler, and worker

A request follows these steps:

1. The HTTP server receives bytes and creates an <code>http.Request</code>.
2. The router selects a handler by method and path.
3. The handler reads the data, checks its structure, and converts it into input the application understands.
4. The handler calls a service or worker, or adds a command to a queue.
5. The server writes the status, headers, and response body.

The router finds a handler; the handler translates the protocol; the service decides which operation is valid; the worker changes task or runtime state. A handler should have a narrow coordination role, but it is still responsible for ending the request once, returning one response, and stopping when it has found an invalid request.

The book uses <code>chi</code> for parameterized routes such as <code>/tasks/{taskID}</code>. This choice reflects Go’s HTTP API when the book was written: <code>http.ServeMux</code> did not yet have wildcards for individual path segments. Since Go 1.22, the standard ServeMux supports method-aware patterns and wildcards such as <code>GET /tasks/{taskID}</code>; the handler reads the value with <code>r.PathValue("taskID")</code>. A path parameter alone is therefore no longer a reason to add a third-party router. <code>chi</code> remains useful for middleware, nested routers, and other routing capabilities.

Listing 5.3 groups configuration and dependencies in <code>Api</code>: <code>Address string</code>, <code>Port int</code>, <code>Worker *worker</code>, and <code>Router *chi.Mux</code>. This object composes the server parts: address/port for the listener, worker for the operation, and mux for dispatching requests. Handlers still use the standard <code>http.ResponseWriter</code> and <code>*http.Request</code> types; however, the concrete <code>*chi.Mux</code> field directly couples this composition struct to chi. To change routers without changing the core, keep the boundary at <code>http.Handler</code> or register routes only at the composition root.


Listing 5.3 defines `Router *chi.Mux`. *Mux* is short for *multiplexer*, or request router: it receives requests and forwards them to the matching handler. It routes control flow; it does not own task rules.

## 3. A route is a contract with a method, input, and output

Table 5.1 on p.152 lists three routes and their purposes; Table 5.2 on p.155 adds the request body, response body, and status. <code>GET /stats</code> appears later in the Chapter 6 metrics section, so it is shown separately below to make the source scope clear:

| Method and route | Request body | Response body | Example status | Source |
| --- | --- | --- | --- |
| <code>GET /tasks</code> | None | Task list | <code>200</code> | Table 5.2, p.155 |
| <code>POST /tasks</code> | JSON <code>TaskEvent</code> | None in Table 5.2 | <code>201</code> | Table p.155; prose on p.152 says JSON body |
| <code>DELETE /tasks/{taskID}</code> | None | None | <code>204</code> | Table 5.2, p.155 |
| <code>GET /stats</code> | None | JSON metrics | <code>200</code> | Metrics API in Chapter 6, absent from Table 5.2 |

This is the contract for a teaching example. A real API should also settle details the short table leaves open: the JSON schema, required fields, units, caller permissions, possible errors, pagination, and which requests may be retried. The client and server need the same understanding of what each response claims.

A status code does not replace a resource body. A <code>200</code> response can contain an empty list; <code>204</code> has no response body; <code>201</code> and <code>202</code> describe different completion points. RFC 9110 defines these distinctions.


On pp.157–160, the code connects the three routes to concrete handlers:

| Handler | Input | What the listing does | Response in the listing |
| --- | --- | --- | --- |
| `StartTaskHandler` | JSON `TaskEvent` | Decode it and add the nested `Task` to the queue | `201`, then encode the task as JSON |
| `GetTasksHandler` | No body | Call `Worker.GetTasks()` | `200`, `application/json`, task list |
| `StopTaskHandler` | `taskID` in the path | Parse UUID, look up and copy the task, set `Completed`, enqueue it | `204` |

A handler accepts or reads data and coordinates the next step. The worker loop performs container operations. Listing 5.4 actually writes a POST body, so the conflict with Table 5.2 remains; code alone does not settle the inconsistent contract.

## 4. 201, 202, and 204 say how far the request has progressed

In Chapter 5, the handler adds a task to the queue and then returns <code>201 Created</code>. The worker processes the queue in another goroutine and may not call the runtime until its next polling iteration. We therefore need to distinguish three moments: the worker received the request, the worker accepted the task for processing, and the runtime actually created or started the container.

Under RFC 9110, <code>201 Created</code> applies when the request has been fulfilled and a new resource has been created. The response typically identifies that resource, for example with a <code>Location</code> header. <code>202 Accepted</code> fits a request that has been accepted but is not finished; its response should point to a way to check the work’s status. Choose based on the resource the API has actually created: if the server has durably created a pending task resource, <code>201</code> may be appropriate; if it has only queued a command, <code>202</code> is a more honest description.

Similarly, the book’s handler queues a stop command and returns <code>204 No Content</code>. But <code>204</code> says the action has been applied. If the container is still running and the worker has only accepted a stop command, return <code>202</code> or create an operation resource to track it. A <code>204</code> is appropriate after the stop has completed when the contract promises that outcome.

The meaning of <code>DELETE /tasks/{id}</code> also needs a decision: does it delete the task resource, or request that the process stop while retaining its history? If the task and history should remain, a command-shaped route such as <code>POST /tasks/{id}/stop</code> may be clearer. This is a contract decision; a status code cannot resolve an ambiguous meaning by itself.

## 5. JSON is a public protocol, not a dump of a Go struct

The book’s <code>POST /tasks</code> request carries a <code>TaskEvent</code> containing an event ID, state, and task. The handler decodes JSON, extracts the task, and puts it on the queue. The book’s <code>GET /tasks</code> response serializes the worker’s task values directly.

Listing 5.1 shows two nested data layers. The outer event has <code>ID</code> and <code>State</code>; the inner <code>Task</code> also has <code>ID</code>, <code>State</code>, <code>Name</code>, and <code>Image</code>. The two fields named <code>State</code> belong to different objects, and the sample JSON represents them as numbers. A client should not have to guess what a number means: the wire contract should give each enum a stable, documented representation and distinguish event state from task state.

JSON is a contract between programs. If an API serializes its internal model directly, renaming a field, changing an enum, or adding worker-only data can accidentally change the wire protocol. Use separate request and response DTOs containing only data clients may send or read. Keep the model as plain data; let a service validate values and apply rules. State values need stable, documented representations rather than integers the client must guess.

The book has a mismatch in the contract description itself: the prose after Listing 5.1 on p.152 says <code>POST</code> returns <code>201</code> with a JSON representation of the task, while the POST row in Table 5.2 on p.155 says the response body is <code>None</code>. Listing 5.4 in the next block calls an encoder to write the task to the response, while the <code>curl</code> trace on p.165 again says the body is empty. These descriptions cannot all describe the same behavior; the note preserves the source disagreement instead of silently choosing one. When designing an API, settle a checked schema and behavior, then keep the code, contract table, and examples aligned.

## 6. Decode, then validate, then call application behavior

Listing 5.4 uses <code>json.Decoder</code> and <code>DisallowUnknownFields</code>. This is useful: if a client sends a field that does not exist in the target struct, the decoder returns an error instead of silently ignoring that field. But successful decoding only proves that the JSON can be mapped into a Go type. It does not prove that the task ID is valid, the image is allowed, CPU is nonnegative, or required values are present.

An input boundary should limit the body size, read exactly one JSON document, check the schema, and validate the input before calling a service. This example shows the flow; <code>validateStartTask</code> holds application rules and does not belong on a data struct:

~~~go
func decodeStartTask(w http.ResponseWriter, r *http.Request) (StartTaskRequest, error) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	defer r.Body.Close()

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	var req StartTaskRequest
	if err := dec.Decode(&req); err != nil {
		return StartTaskRequest{}, err
	}

	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return StartTaskRequest{}, errors.New("request must contain one JSON value")
	}
	if err := validateStartTask(req); err != nil {
		return StartTaskRequest{}, err
	}
	return req, nil
}
~~~

The second decode distinguishes one valid document from a valid object followed by another JSON value. The body limit prevents unexpectedly large client input. The service must still check application conditions such as an image allowlist and permitted resource levels.

If an API must allow new fields that older clients do not know, rejecting unknown fields can make upgrades harder. Strict versus permissive decoding is a compatibility policy; choose deliberately and describe it in the contract.


Listing 5.4 gives the exact order: create a decoder from `r.Body`, enable `DisallowUnknownFields`, decode a `TaskEvent`, then call `AddTask(te.Task)`. On a decode error, the code logs, writes status `400`, encodes `ErrResponse`, and returns; it does not set `Content-Type` before writing the error status. On success, it queues the task, logs, writes `201`, and encodes `te.Task`. The code therefore sends a JSON body while Table 5.2 says `None`; the p165 curl trace in the next block says the body is empty again.

## 7. An error handler must stop at the right point

Listing 5.6 shows why each error must end the handler immediately. It reads the path parameter, parses the UUID, and looks up the map, but the printed code does not stop in any error branch. The effects of each branch are traced below.

A request with an invalid ID therefore does not necessarily stop at the status just written. It can continue to a bad lookup, keep the already-sent status, or panic while dereferencing a missing task. Once <code>ResponseWriter.WriteHeader</code> has been called, a later call cannot change the response status.

A safe flow is parse → check the error → look up → check existence → ask the service to stop → return one response. Return <code>400 Bad Request</code> for a malformed path ID; return <code>404 Not Found</code> when a valid ID is unknown to this worker; return success only if the stop command was accepted according to the contract. Do not expose a panic or stack trace to the caller.

An API can use a machine-readable error format such as <code>application/problem+json</code> from RFC 9457. The status conveys the error class; the body can identify the problem, give relevant details, and include a trace identifier. Do not return internal errors or secrets to the client.


In Listing 5.6, the handler gets the `taskID` string from `chi.URLParam`, parses it as `uuid.UUID` because `Db` uses UUID map keys, and checks the map. The error paths are unsafe: an empty ID only writes `400` and continues; the error from `uuid.Parse` is discarded; an ID absent from the map only writes `404` and then still reads the pointer. If that pointer is nil, the next log statement can panic. The handler still calls `WriteHeader(204)` at the end, but a status already written cannot be replaced. The prose says the 400/404 cases “return,” while the listing lacks those `return` statements.

The book also explains why the task is copied. `Db` holds the currently known state through a pointer; the queue holds desired state. If the handler changed `taskToStop.State` directly, the map would already show `Completed` before the worker processed the command, and `RunTask` could see an invalid transition. The listing copies the task, changes the copy, and enqueues it. This avoids mutating the current object accidentally, but does not synchronize the map against concurrent requests.

## 8. Define a data boundary before returning task details

The book’s <code>GET /tasks</code> returns task ID, container ID, name, state, image, resources, ports, and timestamps. Some fields have zero values when they have never been updated. A client may not be able to tell whether a field means “unknown,” “has not happened,” or a real point in time.

Listing 5.2 makes the returned task concrete: it includes <code>ContainerID</code>, <code>Memory</code>, <code>Disk</code>, <code>ExposedPorts</code>, <code>PortBindings</code>, <code>RestartPolicy</code>, <code>StartTime</code>, and <code>FinishTime</code>. The two port collections are <code>null</code> in the example, while timestamps without values are encoded as <code>0001-01-01T00:00:00Z</code>. That is the encoding of an internal zero value, not a clear way to tell a client “this has not happened.” A DTO should decide which fields are absent, which are nullable, and which states have stable names.

A response DTO should define each task state; which timestamps may be absent; when a container ID appears; and the units for CPU and memory. A large list also needs a row limit and a way to fetch the next page.

Task data can be sensitive: commands, environment values, paths, error details, or internal labels may contain secrets. Return only the fields the manager needs, and tie access to the caller’s identity instead of treating a private network as authentication. Separating public fields from the internal model also makes implementation changes less likely to break clients.

## 9. The HTTP server has a lifecycle and resource limits

The book calls <code>http.ListenAndServe</code> directly with an address from the environment. This is short enough to teach routing, but it leaves out server error handling, timeouts, and shutdown. A long-running service should configure <code>http.Server</code> and stop it gracefully when the process receives a shutdown signal.

Timeouts serve different purposes. <code>ReadHeaderTimeout</code> limits how long headers may take to arrive; body-size limits need separate handling; <code>ReadTimeout</code> can bound the full request read, including the body; and <code>IdleTimeout</code> limits an idle keep-alive connection. <code>MaxHeaderBytes</code> limits headers, not the body. Go provides <code>Server.Shutdown(ctx)</code> to close listeners and wait for active requests until the context expires; long-running handlers still need to honor their own contexts and deadlines.

The book’s learning model has a single manager caller, but a worker listening on a network can receive requests from others too. Bind to the intended interface, authenticate callers, use TLS or mTLS where appropriate, and check authorization for each operation. These are responsibilities of the API boundary, not the router.


In Listings 5.7–5.8, `initRouter()` creates a router and maps `POST /tasks/`, `GET /tasks/`, and `DELETE /tasks/{taskID}/` to their handlers. `Api.Start()` initializes the routes, then calls `http.ListenAndServe(fmt.Sprintf("%s:%d", Address, Port), Router)`. The prose points to Listing 5.4 for `initRouter`, but that method is in Listing 5.7. Listing 5.8 discards the error returned by `ListenAndServe`, and `Start()` returns no error for `main` to handle.

## 10. Read tasks while the worker is updating them

An API handler can run at the same time as the goroutine processing the queue. <code>GET /tasks</code> reads the task map while the worker may update the map or a task referenced by it. Reading and writing the same data without synchronization can cause a data race or return a state assembled from different moments.

One option is to take a snapshot under an <code>RWMutex</code>: lock, copy the fields needed for the DTO, unlock, and then encode JSON. Do not hold the lock while calling Docker or writing to the network; slow I/O under a lock can block the worker and other requests. For a complex snapshot, publish an immutable value and replace it with an appropriate synchronization mechanism.

Does the contract need the list to represent one consistent instant? An approximate snapshot may be enough for a dashboard. For a placement decision, the manager also needs reservations and the latest state.


Listing 5.9 reads `CUBE_HOST` and `CUBE_PORT`, initializes the worker with its queue and map, creates `Api`, launches `runTasks` in a goroutine, and then starts the server. It discards errors from converting `CUBE_PORT` with `strconv.Atoi`. Listing 5.10 is an infinite loop: check `Queue.Len()`, call `RunTask()` when work exists, log only if the result contains an error, and always sleep for ten seconds. The sleep makes the demo easier to follow, but adds polling latency of nearly one interval; it is not a signal-based wait, retry, or backoff. The code does not show how to cancel the goroutine, stop accepting requests, or wait for running tasks when the process shuts down.

## 11. Metrics help a manager place work; they do not prove capacity

The manager needs to select a worker that can meet a task’s CPU, memory, and disk needs. Metrics help estimate the current situation. Chapter 6 uses a restaurant server analogy: before accepting another customer, the host needs to know how busy each section is, not just count tables.

Figure 6.1 places the API, task database, task queue, runtime, and metrics inside one worker. The API receives tasks and puts commands on the queue; the worker updates state and calls the runtime to start or stop containers; Metrics reads host and running-task information and exposes it through the API to the manager. Metrics is the worker’s observation branch, not the component that decides placement for the manager.

The Task fields <code>CPU</code>, <code>Memory</code>, and <code>Disk</code> are requirements supplied by the task submitter. They are not measurements of current usage and do not, by themselves, enforce container limits. If a large image must be downloaded during startup, the submitter may account for extra space for that step. The book proposes collecting CPU usage, total/available memory, and total/available disk so the manager can compare observations with task requests.

A CPU, memory, or disk reading is an observation at sampling time. It differs from the task’s resource request, the limit enforced by the runtime, and resources the manager has promised to other tasks. If the manager sees low usage and accepts two new tasks at once, both may be placed on the same worker using the same old snapshot.

The manager needs a capacity model: resources it may allocate, reservations it has already made, runtime limits, and a safety margin. Metrics help detect actual load or a gap between expectation and reality; they are not a reservation lock and do not replace allocation decisions.

## 12. Every metric should say what it observes

| Metric | Approximate meaning | Source in the book’s example |
| --- | --- | --- |
| Total memory | RAM the kernel reports as usable | <code>/proc/meminfo</code> |
| Available memory | Estimate of RAM usable without swapping | <code>/proc/meminfo</code> |
| CPU counters | Accumulated time in CPU states | <code>/proc/stat</code> |
| Load average | Runnable tasks (R) or tasks waiting for disk I/O (D), averaged over time | <code>/proc/loadavg</code> |
| Disk total/free/used | Capacity of the filesystem containing a path | Filesystem syscall |
| Task count | Number of tasks the worker counts | Worker state |

There is no single “CPU percent” or “free memory” that answers every question. Host CPU differs from a task’s CPU; machine-wide RAM differs from a container’s cgroup limit; the root filesystem differs from the filesystem holding Docker data. Name, unit, scope, time, and sampling method must accompany each number.

## 13. <code>/proc</code> is a window into Linux kernel state

<code>/proc</code> is a pseudo-filesystem: we read files to observe system state, rather than ordinary data stored on disk. The book uses <code>goprocinfo</code> to parse selected formats:

- <code>/proc/meminfo</code> for total and available memory.
- <code>/proc/stat</code> for cumulative CPU counters.
- <code>/proc/loadavg</code> for load averages and runnable/existing task counts.
- Disk is read through a filesystem syscall, not from those three files.

These files are kernel interfaces with their own structure and units, not one shared DTO for every source. For example, memory in the listing uses kB, CPU values are cumulative counters, and load averages use time windows. <code>/proc</code> also contains <code>/proc/sys</code> controls for changing some kernel parameters, but the collector in this chapter only reads measurements.

The collector therefore depends on Linux and on the proc/filesystem view visible to the process. If it runs in a container or under cgroup limits, determine whether the values represent the host, process, or container. Being able to parse a file does not mean its scope matches what the scheduler needs.

## 14. <code>MemAvailable</code> is not <code>MemFree</code>

The kernel defines <code>MemTotal</code> as total usable RAM after subtracting a few reserved areas and the kernel binary. <code>MemFree</code> is the RAM currently unused. <code>MemAvailable</code> estimates memory that can be used to start new applications without swapping. The estimate accounts for free pages, page cache, and reclaimable slab while keeping a safety margin for kernel allocations. That makes <code>MemAvailable</code> more useful when asking how much memory can likely be allocated in the near term; it remains a host-wide estimate, not a promise to a task or cgroup.

The book calculates:

~~~text
MemUsedKb = MemTotal - MemAvailable
MemUsedPercent = MemAvailable / MemTotal
~~~

The second line is not the percentage of memory used: it is the available-to-total ratio, and it is not multiplied by 100. A closer formula for the used ratio is:

~~~text
usedBytes = totalBytes - availableBytes
usedPercent = 100 × usedBytes / totalBytes
~~~

For example, if total is 32 GiB and available is 8 GiB, then 24 GiB is used, or 75%. The listing’s formula returns 0.25, the available fraction, not 75%. The book uses kB for memory; an API may convert to bytes, but it must say so in a field name or schema.

The set of fields can vary by architecture and kernel. Some counters overlap, so do not add every row in <code>/proc/meminfo</code> to derive total usage.

Do not divide by zero or accept invalid readings. If a collector fails and returns a zero-value struct, do not interpret “zero memory used” as a real measurement.

## 15. CPU usage needs two reads, not one cumulative value

The fields on the <code>cpu</code> line in <code>/proc/stat</code> count time since boot, in USER_HZ units (typically hundredths of a second). One read gives the accumulated history. To estimate CPU work during a recent interval, take the difference between two reads.

For clarity, suppose we ignore some states:

| Time | user | system | idle | Total |
| --- | ---: | ---: | ---: | ---: |
| <code>t₁</code> | 1,200 | 300 | 8,500 | 10,000 |
| <code>t₂</code> | 1,500 | 350 | 9,150 | 11,000 |
| Delta <code>t₂ - t₁</code> | 300 | 50 | 650 | 1,000 |

The first <code>cpu</code> row aggregates the per-core <code>cpuN</code> rows. Its cumulative columns commonly include <code>user</code>, <code>nice</code>, <code>system</code>, <code>idle</code>, <code>iowait</code>, <code>irq</code>, <code>softirq</code>, <code>steal</code>, <code>guest</code>, and <code>guest_nice</code>. A CPU sample is not a percentage by itself; its meaning depends on which deltas and state groups the calculation uses.

During the interval, 350 of 1,000 units were user or system time, so the approximate usage is 35%. Using the counters directly at <code>t₂</code> gives 1,850/11,000 ≈ 16.8%, an average since boot rather than the load during the latest interval.

Listing 6.9 reads one snapshot and returns <code>(total-idle)/total</code>. It has two problems: it is a cumulative ratio since boot rather than a two-sample delta, and a method named “Percent” does not multiply by 100, so its result is near 0–1. A real collector also needs to handle counter resets or offline CPUs and decide how to treat <code>iowait</code>. The kernel warns that <code>iowait</code> may decrease and is unreliable in some conditions.

Listing 6.9 adds <code>Idle</code> and <code>IOWait</code> to the idle group. The other group is <code>User</code>, <code>Nice</code>, <code>System</code>, <code>IRQ</code>, <code>SoftIRQ</code>, and <code>Steal</code>. It calculates from one current <code>CPUStat</code>; it does not keep a previous sample to compute a delta. The result therefore reflects a cumulative ratio since boot, not the last 15-second window. The method is named <code>CpuUsage</code> but returns a 0–1 ratio, not a 0–100 percentage.

<code>CPUStatAll</code> uses the aggregate <code>cpu</code> row, which sums CPU time across cores; the calculation does not report each core separately. Linux accounts guest time within <code>user</code>/<code>nice</code>; adding <code>guest</code> again would double-count it. For a container CPU limit, host-wide counters are not a substitute for cgroup counters.

## 16. Load average is not a CPU percentage

<code>/proc/loadavg</code> provides 1-, 5-, and 15-minute averages. They estimate the number of tasks in the run queue (state R) or waiting for disk I/O in uninterruptible state (state D), not the percentage of busy CPU time. Two machines with a load average of 4 but different CPU counts may be under very different pressure.

The next two values, such as <code>2/180</code>, are the current runnable task count and total task count; the last value is the most recent PID. These values add context, but do not identify which container task caused the load.

Load average adds a view of CPU and I/O queues; CPU usage measures time in CPU states over a sampling interval. Choose the metric that answers the question instead of treating them as interchangeable.

## 17. Free disk space belongs to the filesystem being queried

The book calls <code>ReadDisk("/")</code> and returns <code>All</code>, <code>Free</code>, and <code>Used</code>. These values describe the filesystem containing the path <code>/</code>. The capacity reading comes from a filesystem call, not <code>/proc/diskstats</code>. It does not measure read/write speed, latency, IOPS, or the capacity of another filesystem.

Container images, writable layers, logs, and volumes may live on a mount other than the worker’s root filesystem. Therefore, “the worker has 100 GB free” is useful only when we know which filesystem task data will use and whether the measurement accounts for a quota or runtime limit.

CPU/memory caps and disk capacity are different kinds of control. Disk-space limits depend on task storage, filesystems, quotas, or the runtime/storage driver. A <code>Disk</code> field on a Task does not create a quota, and measuring free space does not enforce one.

## 18. A container may see host metrics while being limited by cgroups

Figure 6.1 says the worker exposes host and task metrics, but it does not identify which counters the code reads or say that each reading is scoped to a container. The diagram alone therefore does not show that the reported metrics are per-container.

With cgroup v2, <code>memory.current</code> describes memory used by a cgroup and its descendants; <code>memory.max</code> is the primary hard limit. <code>cpu.stat</code> contains usage counters and throttling statistics; <code>cpu.max</code> describes the maximum bandwidth over a period.

If the worker itself runs inside a container, <code>/proc/meminfo</code> or the host CPU total may not describe the resources the worker is allowed to use. The collector then needs to identify the cgroup scope and combine quota with usage. If a worker manages several containers on a host, the manager may need both host capacity and per-task cgroup state.

The metrics API should expose a <code>scope</code> such as <code>host</code> or <code>worker-container</code>, along with timestamps and units. A correct number attached to the wrong scope can still lead to a wrong decision.

## 19. Periodic collection produces an aging snapshot

The book calls <code>GetStats</code> every 15 seconds, updates <code>Worker.Stats</code>, and lets <code>GET /stats</code> encode that value. It also copies <code>TaskCount</code> from the worker into the snapshot. A task count does not replace usage or reservations: two workers can have the same task count while their tasks need very different amounts of resources. A response may therefore be nearly 15 seconds old, plus the time needed to read and process the sources.

The sampling interval is a trade-off. Sampling too often adds I/O and overhead; sampling too slowly makes the manager decide using old data. Include <code>sampledAt</code> so a client can calculate age. If collection stalls, the old timestamp reveals that the snapshot is stale instead of making it look current.

Listing 6.12 runs an infinite loop: it calls <code>GetStats</code>, copies <code>TaskCount</code> into the snapshot, and sleeps for 15 seconds. That interval is an illustrative choice; the book says a production system with a steady flow of tasks may need to collect more often. The sample log on p.184 instead says “Sleeping for 10 seconds,” which disagrees with <code>time.Sleep(15 * time.Second)</code> in the listing. Treat 15 seconds as the code’s intended interval and record the printed output as inconsistent.

In the book’s code, the collector goroutine writes <code>Stats</code> while a handler may read it. Synchronize access: create an immutable snapshot value, update it under a mutex or suitable atomic pointer, and let the handler read a consistent copy. A cancellable ticker is preferable to an infinite <code>time.Sleep</code> loop; stop the collector when the process shuts down.

## 20. A failed measurement is not zero usage

Listing 6.11 shows four helpers for memory, disk, CPU, and load average. If a read of <code>/proc/meminfo</code>, the <code>/</code> filesystem, <code>/proc/stat</code>, or <code>/proc/loadavg</code> fails, the helper only logs the error and returns the corresponding zero-value struct. <code>GetStats</code> still combines those values into a <code>Stats</code>; the error does not travel with the response as an error or per-metric status.

The API may consequently report <code>0 CPU</code>, <code>0 memory</code>, or an empty disk value even though collection failed. The manager could mistake the worker for idle and place more tasks there. Some zero values could also be valid readings; without preserving read status, the two cases cannot be distinguished.

A snapshot should carry measurement status: <code>sampledAt</code>, a validity flag or categorized error, and per-metric validity when sources fail independently. If memory was read successfully but disk failed, retain the valid memory reading and mark disk unavailable instead of describing the whole worker as “idle.”

Metrics may also be missing because of permissions, absent files, another platform, an unrecognized cgroup layout, or a read that coincides with a changing state. Represent these cases as unknown, not zero.

## 21. A metrics snapshot needs a clear response contract

Listing 6.13 sets <code>Content-Type: application/json</code>, returns <code>200</code>, and encodes the current <code>Stats</code> snapshot. Listing 6.14 registers only <code>GET /stats</code>; Table 6.1 updates the worker route table and shows a JSON <code>Stats</code> response with no request body. This is the latest value produced by the collector, not a fresh <code>/proc</code> read for each request. The book’s response has no sample timestamp, snapshot age, CPU window, or per-group success state.

A more durable response might describe:

~~~json
{
  "scope": "host",
  "sampledAt": "2026-11-01T10:15:00Z",
  "memory": {
    "totalBytes": 34359738368,
    "availableBytes": 8589934592,
    "usedPercent": 75
  },
  "cpu": {
    "usagePercent": 35,
    "windowMillis": 15000
  },
  "disk": {
    "mount": "/",
    "totalBytes": 1000000000000,
    "availableBytes": 800000000000
  }
}
~~~

This is a design example, not output that was run. Field names state the units; <code>scope</code> identifies what was measured; <code>sampledAt</code> and <code>windowMillis</code> say how fresh the snapshot is and the interval used for CPU percentage. If a metric group is unavailable, the response should say unknown/error instead of pretending it is zero.

If a worker has multiple filesystems or cgroups, the relevant values may need to be arrays with identities. Do not put several counters into one field called “usage” and make clients guess.

## 22. Example: the manager chooses using a snapshot and reservations

Suppose a task needs 2 vCPUs and 6 GiB of memory. The manager sees three workers:

| Worker | CPU capacity / promised | Allocatable memory / promised | Measured MemAvailable | Snapshot age |
| --- | ---: | ---: | ---: | ---: |
| A | 8 / 6 vCPUs | 16 / 7 GiB | 9 GiB | 2 seconds |
| B | 8 / 5 vCPUs | 16 / 6 GiB | 10 GiB | 18 seconds |
| C | 4 / 1 vCPU | 8 / 5 GiB | 5 GiB | 1 second |

A has exactly 2 vCPUs and 9 GiB of allocatable memory not yet promised; the <code>MemAvailable</code> reading also says 9 GiB. B has enough reservation capacity, but its snapshot is 18 seconds old. C has only 3 GiB of allocatable memory and a <code>MemAvailable</code> reading of 5 GiB. The manager can rule out C, refresh B’s stale reading, and consider A if the quota, safety margin, and overcommit policy allow it. Reservations say what has been promised; metrics describe actual pressure, so do not add or subtract the same capacity twice.

The manager must then record a reservation or placement claim through a consistent mechanism. If two managers read A’s snapshot and both choose it before either records a reservation, both may believe the same 2 vCPUs are free. Observation alone does not make allocation atomic.

## 23. Follow the request and response through one run

The trace on pp.164–168 shows that the request and runtime action do not happen at the same time:

| Step | What the example shows | What we can conclude |
| --- | --- | --- |
| Initial <code>GET /tasks</code> | The API returns <code>200</code> with JSON <code>[]</code>; the worker logs “No tasks” and sleeps for 10 seconds before checking again | The HTTP server can serve requests while the task-processing loop is waiting. |
| <code>POST /tasks</code> | The manager sends a <code>TaskEvent</code> containing a nested task. The trace returns <code>201 Created</code> with no response body | The request was recorded; the observed trace does not return a task representation. |
| Worker processes the task | The API logs that it added the task; the worker takes it from the queue, pulls the image, and continues its polling loop | The handler does not start the container itself; the worker performs the side effect later. |
| Next <code>GET /tasks</code> | The task appears with <code>State: 2</code> and a <code>ContainerID</code>; <code>docker ps</code> also shows a running container | Evidence comes from two places—the API state and the runtime—and they are not updated by one atomic operation. |
| <code>DELETE /tasks/{id}</code> | The client receives <code>204 No Content</code>; only afterward does the worker receive the queued command, stop the container, and remove it | The response is sent before the side effect finishes. |
| <code>GET /tasks</code> after stopping | The task remains in the list with <code>State: 3</code> and a populated <code>FinishTime</code> | Stopping the container does not remove the task from the API; in this example the list also serves as history. |

Two source details need to stay visible. First, the POST response on p.165 has an empty body, although the prose on p.152 and Listing 5.4 describe returning task JSON; Table 5.2 on p.155 also says the body is <code>None</code>. The execution trace therefore confirms part of the disagreement instead of making the contract consistent. Second, the GET response while the container is running still shows a zero-value <code>StartTime</code>, along with some empty resource and port fields. Do not treat that illustrative JSON as a complete runtime snapshot.

The trace also shows <code>204</code> being sent as soon as the stop command is queued, before the logs say the container was stopped and removed. Under HTTP semantics, if the server has only accepted asynchronous processing, <code>202 Accepted</code> is more accurate; using <code>204</code> calls for waiting until the promised operation has completed. The design must also state how long a task remains readable and whether each endpoint expects a task ID or a container ID.

Chapter 5 closes on this boundary: the API wraps worker functionality, connects routes to handlers, and places commands on the queue; it does not itself run the container lifecycle. This is a one-worker teaching trace, not evidence of durability, crash recovery, or safe concurrent processing.

Chapter 6 adds periodic collection and a <code>/stats</code> endpoint. Listing 6.15 starts the task loop and collector in separate goroutines, then starts the API; the handler reads the latest snapshot written by the collector. The demo calls <code>GET /stats</code> and returns <code>MemStats</code>, <code>DiskStats</code>, <code>CpuStats</code>, and <code>LoadStats</code>, along with <code>TaskCount</code>. The sample log says the loop sleeps for 10 seconds although Listing 6.12 sets it to 15.

The manager can call the same worker API to inspect tasks and machine readings. Those sources still have different freshness: task state changes as the queue is processed; metrics change on their sampling interval. The endpoint exposes the latest sample, but this example includes no timestamp for a client to calculate its exact age.
## 24. Change a condition to check how to read metrics

In the example above, worker B’s metrics are already 18 seconds old. Suppose its collector fails to read <code>/proc/meminfo</code> and the old code returns a zero-value struct. If the manager sees <code>available memory = 0</code>, it may reject B as if it had run out of memory. If the error is hidden and an old value is returned without a timestamp, the manager may treat stale data as new.

A better contract marks memory as unavailable, records the failure in worker telemetry, and lets the manager’s policy decide: skip B, request a fresh snapshot, or rely on reservations with lower confidence. Do not translate an error into zero or use an old snapshot without knowing its age.

**Check yourself:** a new task needs 2 CPUs and 4 GiB. A worker has 2 CPUs according to the reservation ledger, but its metric snapshot shows low CPU usage and is 30 seconds old. Can we conclude that the worker has enough room?

**Answer:** not yet. The reservation ledger says which resources have already been promised; the old snapshot only describes a previous measurement. Check enforceable capacity and quota, and obtain data that is fresh enough for the policy. Even if utilization is low, a task that has already been promised 2 CPUs prevents allocating those same CPUs again based on utilization alone. Before reporting placement as successful, the manager must update its reservation consistently.

## 25. Four boundaries to keep in mind

- Does accepting a task through the API mean the container is running? No, not if the handler has only queued the command.
- Is <code>204</code> appropriate when the worker has only received a stop command? No; it says the action has been applied.
- Does one read of <code>/proc/stat</code> give CPU percentage for the last 15 seconds? No; use the delta between two snapshots.
- Does <code>availableBytes</code> equal to zero always mean the worker is out of memory? No; check validity, scope, and timestamp.

Carry this model forward: the API describes request state; the worker changes task state over time; metrics are snapshots with a scope and age; and the scheduler combines snapshots with reservations and runtime limits. Keeping these boundaries visible prevents a response or number from becoming a promise the system has not fulfilled.

## Sources and scope

The foundations are paraphrased from <em>Build an Orchestrator in Go</em>, Chapters 5–6, PDF pp.148–186. Page 186 begins the Manager part and is retained as the transition into W105. The book uses <code>chi</code>, <code>goprocinfo</code>, and Go/Docker APIs from its publication period; points that need updating for current semantics are called out in the note.

For Chapter 5, source coverage is pp.148–169: R0148 covered pp.148–155, R0156 covered pp.156–163, and R0164 covered pp.164–169. Together, the three blocks cover Figures 5.1–5.2, Tables 5.1–5.2, Listings 5.1–5.10, the Listing 5.3 struct that continues across p.156, and the execution trace. R0156 had three bookmarks and eight body-only locators; R0164 read the Summary bookmark 0075 and registered five body-only locators for the idle/GET trace, POST, worker/runtime/GET, DELETE/stop, and the post-stop GET. The p.165 trace confirms that the POST response has no body; p.167 shows 204 returned before the stop/remove log; p.168 shows that the stopped task remains in the list. R0156/R0164 contain no figures, tables, or footnotes.

Chapter 6 was audited in two blocks: R0170 covered pp.170–177; R0178 covered pp.178–185; p.186 opens the Manager part and belongs to R0186. R0170 covered Figure 6.1, Task resource requests, CPU/memory/disk measurement goals, the /proc files, and Listings 6.1–6.8. Four bookmarks (0076–0079) and seven body-only locators were reconciled; the block had no tables or footnotes. Listing 6.7 uses MemAvailable / MemTotal for MemUsedPercent, which is the wrong quantity and lacks the factor of 100; the note corrects it to the used-memory ratio.

R0178 covered Listings 6.9–6.15, Table 6.1, Figure 6.2, the run log, and the /stats JSON output. Three bookmarks (0080–0082) and the unbookmarked listings, figure, table, and execution trace were classified. The note records that the book’s CPU formula uses one cumulative counter sample, returns a 0–1 ratio, and groups iowait with idle; helper read failures become zero-value structs; the collector sleeps 15 seconds in code while the log says 10; and the API returns a 200 JSON snapshot without a timestamp or per-metric error state. Figure 6.2 shows the worker API connected to goprocinfo and /proc. Cgroup v2 remains an extension from Linux documentation, not a mechanism shown in the book’s figures.

- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — semantics for 201, 202, and 204.
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html) — a machine-readable error format.
- [Go net/http](https://pkg.go.dev/net/http) and [Go encoding/json](https://pkg.go.dev/encoding/json) — handlers, server timeouts/shutdown, body limits, and decoding.
- [Go 1.22 release notes](https://go.dev/doc/go1.22) and [Routing Enhancements for Go 1.22](https://go.dev/blog/routing-enhancements) — method patterns, path wildcards, and <code>Request.PathValue</code> in <code>net/http</code>.
- [go-chi/chi](https://github.com/go-chi/chi) — route parameters and compatibility with <code>net/http</code>.
- [Linux /proc documentation](https://docs.kernel.org/filesystems/proc.html) — current kernel documentation for <code>/proc/stat</code>, <code>/proc/meminfo</code>, CPU counters, <code>MemAvailable</code>, and the limits of interpreting <code>iowait</code> (checked November 27, 2026).
- [Linux man-pages: <code>proc_loadavg(5)</code>](https://man7.org/linux/man-pages/man5/proc_loadavg.5.html) — the R/D task states included in load averages and the meaning of the remaining fields.
- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) — memory/current/max and CPU usage/quota.


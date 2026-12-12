---
title: "The Manager and Task Dispatch: From Request to Worker, Then Follow the Result"
category: "Go"
tags: ["golang", "orchestrator", "scheduler", "dispatch", "http-api", "reliability"]
description: "Follow a task through the manager queue, worker selection, an ambiguous dispatch, and the state-reconciliation loop between manager and worker."
updated: 2026-11-27
translationKey: "go/orchestrator-manager-and-dispatch"
---

In [Worker APIs and Metrics](/en/notes/go/orchestrator-worker-api-and-metrics/), a worker can receive a task over HTTP and process it in another goroutine. Now let’s step back one layer: where does a user send a task, who chooses a worker, and how does the manager learn when the task is actually running?

The manager receives a user request, records what it knows, selects a worker, sends a command, and asks the worker about the task later. Every step creates a boundary that can be delayed or fail. If the manager trusts one status code too much, it may mistake “accepted” for “running.” If it retries immediately after a timeout, it may create a duplicate task. We will trace each step and examine the limits of the book’s manager example.

## 1. The manager stands between users and workers

The opening of Part 3 draws a scope boundary: a worker runs individual tasks on one node; the manager manages the whole system across nodes. The book lists four manager duties: respond to user requests, schedule tasks on workers, periodically collect task and worker state, and check task health and try to recover when something goes wrong. This is a responsibility map for the next chapters, not evidence that the current implementation already handles each duty.

If users had to choose a worker themselves, they would need to know which machines exist, which ones have capacity, and where each task is running. That turns operational details into every user’s responsibility. The manager centralizes that administrative work: users submit tasks to the manager; the manager chooses a worker and follows the task after dispatch.

The book divides implementation into three steps: Chapter 7 builds the manager and a simple scheduler; Chapter 8 adds the API users call; Chapter 9 examines failures and handling failed tasks. These chapter titles describe a development path, not a guarantee that the system already has an optimal scheduler, complete API, or production recovery mechanism.

Cube has one manager and may have multiple workers in the book’s design. The author chooses a single manager to reduce the number of problems the implementation must address. This is a limit of the model being built, not a failover mechanism: this section does not introduce manager replication, leader election, or failover.

Chapter 7 turns that role into three concrete requirements: accept task start/stop requests, schedule tasks onto workers, and track each task, its state, and the worker running it. These are three parts of the manager contract: receive intent, choose where it runs, and maintain a view of its progress.

Chapter 7 uses a restaurant host as an analogy. The host knows the sections and assigns customers; servers do the serving. In an orchestrator, the manager coordinates, while workers perform the operations that create, run, or stop containers.

This separation lets users say “run this task” without calling a specific machine. It also adds another hop: the result returned to the user by the manager may arrive before the worker’s final result.

## 2. The control plane decides; the data plane performs the work

Another way to look at this separation is **control plane** versus **data plane**. In networking, the control plane builds routing information—using protocols such as BGP or OSPF—while the data plane forwards packets using that information. In the book’s example, the manager resembles the control plane: it accepts requests, chooses workers, records state, and checks back. The worker resembles the data plane: it receives commands and performs operations on the runtime.

This is an analogy for understanding responsibilities. It does not mean every system needs exactly two programs or processes. A product can split those responsibilities across several services, or combine them for a small deployment. The important boundary is that deciding what should happen differs from changing the resource itself.

The manager calls the worker’s <code>/tasks</code> and <code>/stats</code> APIs from the previous note. Users call the manager’s API. That creates two calls and two failure opportunities: user ↔ manager, then manager ↔ worker.

## 3. Look at the components the manager owns

Figure 7.2 divides the manager into an API, task queue, worker list, Task DB, and Event DB. The manager’s Task DB holds tasks across the system; a worker’s Task DB reflects only the tasks that worker manages. In the initial implementation, the “DBs” are in-memory maps in one process, not durable databases.

| Component | What it holds or does | Question to answer |
| --- | --- | --- |
| API | Receives user commands | Who may create, view, or stop a task? |
| Pending queue | Tasks waiting for dispatch | Who owns the queue and processes each item once within this process? |
| Workers | Worker API addresses in <code>&lt;hostname&gt;:&lt;port&gt;</code> form | Is this list configured, discovered, or updated? |
| Task DB | Task state recorded by the manager | Is this desired state or a worker-reported state? |
| Event DB | Events associated with tasks | Is this a durable history or only an in-memory map? |
| WorkerTaskMap / TaskWorkerMap | Two directions for looking up task placement | Are both indexes updated consistently? |

Listing 7.1 turns this diagram into fields on <code>Manager</code>; Listing 7.2 names three methods that are still stubs: <code>SelectWorker</code>, <code>SendWork</code>, and <code>UpdateTasks</code>. Their names preview responsibilities implemented later; they do not mean those behaviors already work in this section.

In the example, a worker reads <code>CUBE_HOST</code> and <code>CUBE_PORT</code>; the book sets them to <code>localhost</code> and <code>5555</code>. The corresponding <code>Workers</code> entry is <code>localhost:5555</code>, the address where that worker API listens.

The book’s <code>New(workers)</code> function initializes the maps, queue, and an empty task list for each worker. It gives the Manager a usable shape, but does not validate the worker list, persist state, or copy the slice passed in. If the caller changes that slice after <code>New</code>, the manager may observe an unexpected change; the initialization boundary can copy and validate its input.

Listing 7.9 shows that <code>AddTask</code> only enqueues a <code>TaskEvent</code> in <code>Pending</code>. It does not select a worker, send HTTP, or create a Task DB record by itself. “The manager accepted the event into its queue” is therefore a separate milestone; the task may not yet appear in the manager’s view until the processing loop takes the event.

Listing 7.10 shows <code>New</code> receiving worker addresses and initializing the queue and four maps: Task DB by task ID, Event DB by event ID, tasks by worker, and worker by task. It starts with an empty task list for each worker. This constructs the data structures; it does not start the API or the manager’s goroutines.

The book stores events and tasks separately to distinguish request metadata from task-specific data. That distinction is useful. The name “DB” should not make us assume the data survives process exit, machine restart, or a kill: an in-memory map disappears when its process stops.

## 4. Events, tasks, and states answer different questions

A <code>TaskEvent</code> carries an event ID, a state, and a task. Chapter 7’s summary makes the two data sources explicit: the Event DB stores events, including the Task, and expresses the state the user wants; the Task DB stores the “state of the world,” meaning the actual state reported by a worker. The task is the object to run; the event expresses intent; the Task DB is the worker’s observed view.

Keep these three questions separate:

- **What does the user want?** For example, task <code>T42</code> should be running.
- **What has the manager done?** For example, event <code>E9</code> entered the queue and worker <code>W2</code> was selected.
- **Where is the worker/runtime?** For example, the worker received the command but has no <code>ContainerID</code> yet, or the container is running.

Listing 7.13 initializes the Task as <code>Scheduled</code> but sets the event state to <code>Running</code>. Read alongside the summary, this suggests the event requests a transition toward Running while the Task DB is updated later from what the worker observes. This is the initial teaching model; a clearer design should not mix intent, dispatch status, and execution state in one field. The note [Tasks, State, and Manager Ownership](/en/notes/go/orchestrator-model-tasks-and-state/) discusses the distinction in more depth.

## 5. Round-robin distributes turns; it does not measure the “best worker”

The book implements a round-robin scheduler using an index named <code>LastWorker</code>. Each selection moves to the next worker; after the last one, it wraps to the beginning. With three workers A, B, and C and an initial index of 0, the code as written selects B, C, A, then B again.

Round-robin is useful for demonstrating an even distribution of **assignment counts**. It does not check CPU, memory, queue length, health, task type, or execution time. A worker receiving a tiny task and one already running several heavy tasks can be chosen in the same way.

In W104, metrics were distinguished from reservations and capacity. A scheduler may use those facts to place tasks based on load, but it must record reservations consistently; changing the selection algorithm alone does not solve two managers choosing the same apparent free space.

## 6. Check round-robin’s boundaries before using it

The sample has an initialization bug that is easy to miss: <code>LastWorker</code> defaults to 0, but the algorithm selects <code>LastWorker + 1</code> when another item exists. With several workers, the first selection is therefore index 1, not index 0. The sequence still cycles through the workers, but the explanation that it starts with the first worker does not match the code.

A simple variant stores the **next worker to select** and computes <code>index = next % len(workers)</code>, or initializes “the previous worker” to -1. Whichever variant we choose, the index’s meaning must be explicit and it should advance only after a successful selection.

Two other boundaries matter. An empty list makes the code access <code>Workers[0]</code> and panic. If the worker list changes while a goroutine is selecting or reading it, the slice and <code>LastWorker</code> need synchronization. A function named <code>SelectWorker</code> should not silently assume valid input or that every worker is ready.

## 7. A queue needs a clear owner

In Chapter 7, <code>AddTask</code> adds an event to the queue and <code>SendWork</code> removes one. In Chapter 8, an HTTP handler calls <code>AddTask</code> while <code>ProcessTasks</code> loops in a separate goroutine. Both paths touch the queue.

We need to know who serializes those operations. One goroutine can own the queue and receive commands through a channel; we can protect a queue with a mutex; or we can use a queue whose concurrency contract is explicit. Methods named <code>Enqueue</code>/<code>Dequeue</code> do not by themselves mean multiple goroutines can call them safely.

The queue also stores <code>interface{}</code> and then uses <code>e.(task.TaskEvent)</code>. A value of the wrong type can make that assertion panic. A concretely typed queue, or a checked conversion that returns an error, makes the contract easier to read.

## 8. Follow one event through SendWork

When <code>Pending</code> has an event, <code>SendWork</code> follows eight steps:

1. Check that the queue has work.
2. Call <code>SelectWorker</code> to choose a worker.
3. Dequeue an event and convert it from <code>interface{}</code> to <code>task.TaskEvent</code>.
4. Record the event in <code>EventDb</code> and update both task-to-worker maps.
5. Set the task to <code>Scheduled</code> and store it in <code>TaskDb</code>.
6. Encode the event as JSON.
7. Send the event to the selected worker’s <code>POST /tasks</code> endpoint.
8. Check the status and decode the worker response.

In Listing 7.6, the manager calls the selected worker’s <code>host:port</code> address. It expects <code>201 Created</code>; for another status, it decodes <code>worker.ErrResponse</code> and stops that dispatch attempt. For status 201, it decodes the body as a task and logs it. These steps interpret the response under the worker’s contract; they do not confirm that a container is running.

Notice exactly when the state changes. The manager marks the task scheduled and records the worker before it knows whether the worker received the request. This is an **intended dispatch**, not proof that the worker accepted it and certainly not proof that a container is running.

Side-effect ordering matters when an error occurs. If JSON encoding fails, the code logs the error but continues to send the invalid body. If the request fails, the code puts the event back on the queue without removing the mappings, restoring the state, or checking whether the worker might already have received it. An error after dequeue does not undo the preceding changes.

## 9. Two routing maps must tell the same story

The manager keeps <code>WorkerTaskMap</code> to find tasks by worker and <code>TaskWorkerMap</code> to find a worker by task. They are two indexes for the same relationship.

If the manager adds a task to one map but fails before updating the other, the two lookup directions disagree. If it retries the same task and appends to the slice again, the worker may appear twice. When a task stops or moves, all related indexes must be changed or removed as one transition.

A design that is often easier to keep consistent has one placement record as the source of truth: task ID, worker ID, placement state, and version. If fast lookup in both directions is needed, create secondary indexes and update them in the same transaction or critical section. In a single process, a mutex synchronizes only that process; multiple manager replicas need shared storage or another shared claim mechanism.

## 10. An HTTP error can happen before or after the side effect

When <code>http.Post</code> returns an error, the manager knows it did not receive a normal response. It does **not** know for certain that the worker never received the request. The worker may have accepted the task into its queue, then the connection may have failed before the response reached the manager.

This is the difference between “the request definitely was not sent” and “the outcome is unknown.” If the manager treats both as “failed” and resends as a new task, it can create two containers for one user request.

Even when a response arrives, the manager must read the right body, check the status, and close <code>Response.Body</code>. A non-2xx status does not by itself make <code>Client.Do</code> return an error. A body-decode error does not mean the worker performed no side effect; the response is a separate observation to interpret according to the contract.

## 11. A successful POST does not say the container is running

The worker API receives a task and puts a command on its queue; the worker processes that queue later. A response from the worker proves only what its response contract promises—for example, that the task was accepted—not that the runtime created a container or that the application is ready. The book gives three reasons a task may fail to start: its Docker image does not exist, the worker disk is full and cannot download the image, or the application in the container fails, for example because a required environment variable is missing.

The manager needs a second process after dispatch: ask the worker about the task and update its own view. Chapter 7 makes the reason clear: a task can fail because an image does not exist, disk is full, or the application in the container does not start. Looking only at the POST response is not enough to conclude that a task is running.

Keep state names close to the fact they prove: <code>Queued</code>, <code>Dispatched</code>/<code>Accepted</code>, <code>Starting</code>, <code>Running</code>, and <code>Failed</code> may represent different milestones if the system needs them. Do not jump from “the manager’s HTTP call succeeded” straight to “the application is healthy.”

## 12. Retry needs stable identity and duplicate protection

RFC 9110 distinguishes idempotent methods from non-idempotent ones. A client should not automatically retry a non-idempotent request just because a connection failed, unless it can tell the request was not applied or the application defines repeated operations to have the same effect. A POST that creates a task usually needs additional protection.

Use a stable task/event ID for the same request. The worker can store that key and return the known result when it receives the same event again; the manager can query by ID after an ambiguous result before deciding to send again. If the system has a database, a unique constraint or insert-if-absent operation can help make “create task” idempotent at the storage boundary.

Do not change the ID when retrying the same request. A new ID tells the worker it is a different task. Do not claim “exactly once” just because an ID exists either: we need to know where the ID is stored, whether it survives restarts, and how the runtime side effect is coordinated.

## 13. UpdateTasks is a reconciliation loop, but the sample is fragile

<code>UpdateTasks</code> queries each worker’s <code>GET /tasks</code> endpoint, reads its task list, then copies state, start/finish times, and container ID into the manager’s Task DB. In the book’s model, the manager treats worker-reported state as the “state of the world” and as authoritative when updating its own state. That is the sample’s assumption; a snapshot can still be old while its response is in flight, as the next section explains.

The sample has dangerous error paths. If <code>http.Get</code> returns an error, it logs and still reads <code>resp.StatusCode</code>, even though <code>resp</code> may be nil. If the status is not 200, it logs the <code>err</code> variable instead of the status code, then continues to decode the body. A decode error is also only logged before the loop continues. It does not close the response body. If the worker reports a task missing from the manager’s Task DB, the code <code>return</code>s from the entire method, so remaining tasks and workers are skipped in that polling round.

A reconciliation pass should handle errors per worker and per task, close bodies, apply time limits, and continue where safe. “Worker unreachable” is different from “worker has no tasks” or “task has stopped.”

## 14. Worker data may be older than the manager’s latest decision

A worker returns a snapshot from when it processed the request. While that response is in flight, the task may have stopped or another request may have changed its state. If several polls run concurrently, an older response that arrives later can overwrite newer state.

To tell which snapshot is newer, a contract can carry a generation/version, <code>observedAt</code>, or per-task sequence. The manager applies an update only if it belongs to the same task assignment and is not older than the version already stored. The right mechanism depends on the system; a timestamp alone can have clock error and is not always a trustworthy ordering.

In the book, the update loop sleeps for 15 seconds so readers can observe changes. That interval creates roughly up to one cycle of delay under normal conditions, plus the API call time. It is not a real-time guarantee; timeouts, retry, and backoff need separate policies when a worker fails.

## 15. In-memory queues and event maps are not durable systems

Chapter 7 presents the manager as a foundation for a declarative system, but the current implementation stores the queue, Event DB, and Task DB in memory. When the process stops, pending requests and manager-held state disappear. The chapter also explicitly does not retry failed tasks yet; later chapters revisit recovery.

Section 7.4 states the limit directly: the manager can select a worker and send a task, but it does not yet handle failures; it merely records the state in its Task DB. The longer-term direction is a declarative system: the user states the desired state and the manager makes a reasonable effort to move the system toward it. In the version being built here, “reasonable effort” means one attempt; the book returns to resiliency in Chapter 9. Enqueueing an event, recording manager state, and having a worker accept a command do not mean the system can recover automatically when one step fails.

The summary on pp.214–215 fixes the meaning of the two maps: Event DB holds the desired request (the TaskEvent includes the Task), while Task DB holds the actual state from the worker’s perspective. The first implementation does not retry failed tasks; it records the state and leaves recovery for Chapter 9. Since both maps are in memory, desired and observed state have distinct roles but are not durably stored.

The example therefore teaches responsibilities; it does not provide durability or production recovery. To survive restarts, the system must persist the request and its processing state, then restore or reconcile with workers after restart. To run multiple managers, it also needs leader/lease coordination or a shared task-claim mechanism, not just another replica.

The Event DB here is a map keyed by ID, not an append-only event log. A variable’s name does not determine its semantics. Describe how long data is kept, whether it is durable, and where state can be reconstructed from.

## 16. The manager API is the user boundary

Chapter 8 puts the manager API between developers and the system. The worker API mainly talks to the manager; the manager API is where users submit commands, view tasks, and request that a task stop.

The chapter opens by explaining this boundary: the manager already has a queue, scheduler, and polling, but developers still need a direct way to interact with it. Here, users are developers who want to run applications without managing the underlying physical or virtual infrastructure themselves. The API wraps manager functionality and offers three basic operations: submit a task, list tasks, and stop a task; its structure still uses handlers, routes, and a mux like the worker API.

Figure 8.1 makes the call path visible: a developer talks to the manager’s API server; the Manager both handles user requests and acts as an HTTP client to one or more worker API servers; the worker performs the runtime operation. The Manager API is therefore the user entry point, while the Worker API is an internal command boundary. The manager coordinates over HTTP; it does not run the container itself.

The book’s API struct holds an address, port, router, and pointer to the Manager. It is an adapter: it owns HTTP configuration and calls the manager, while queueing, scheduling, and task state belong to the manager. Keeping these roles separate makes it possible to change the router/server without turning the API struct into the task scheduler.

Listing 8.1 gives the exact fields: <code>Address string</code>, <code>Port int</code>, <code>Manager *Manager</code>, and <code>Router *chi.Mux</code>. Compared with the worker API, the main responsibility change is replacing the <code>Worker</code> pointer with a <code>Manager</code> pointer; address, port, and router keep similar roles.

The book defines three routes:

| Method | Route | Intent |
| --- | --- | --- |
| <code>GET</code> | <code>/tasks</code> | View tasks known to the manager. |
| <code>POST</code> | <code>/tasks</code> | Request task creation/start. |
| <code>DELETE</code> | <code>/tasks/{taskID}</code> | Request task stop. |

The book compares the manager to a reverse proxy because the manager receives a request and distributes the task to workers. The analogy helps visualize the path, but the manager does more than forward an unchanged request: it validates, records an event, selects a worker, and follows the outcome. It is a control-plane API.

The manager and worker both use JSON so requests and responses do not need unnecessary format translation. Table 8.2 specifies that GET <code>/tasks</code> has no request body, returns a task list, and uses status 200; POST <code>/tasks</code> accepts a JSON <code>TaskEvent</code>, with the table listing 201 and no response body; DELETE has no body and the table lists 204. The implementation must also be compared with Figure 8.2 and the handler, because both show a POST response body.

## 17. Manager API callers need different permissions

The manager receives requests from developers or external systems; a worker receives commands from the manager. These boundaries have different callers, permissions, and data. A private network or IP address should not be treated as sufficient identity to authorize task creation.

The manager API needs caller authentication, authorization over the relevant task/tenant, limits on allowed images and resources, and an audit identity for state-changing operations. The worker API should also authenticate the manager, but it does not need to expose the same contract to end users.

The worker list is configuration or a registry managed by the system. Do not let clients submit arbitrary worker addresses for the manager to call; that could turn the manager into a proxy to internal systems it should not reach. Authentication, authorization, and quotas belong in the API/service boundary, not in the round-robin algorithm.

## 18. Choose 201 or 202 based on what the manager did

Table 8.2 says POST returns 201 with no body. Handler 8.2 encodes a Task in its response, and the trace on page 232 shows a JSON body with an empty <code>ContainerID</code>. The table, code, and trace therefore do not describe one consistent contract.

The curl trace on p232 also shows a JSON body with <code>Content-Type: text/plain; charset=utf-8</code>. The handler uses a JSON encoder but does not set the POST response content type, so the client receives JSON bytes with a header that does not describe the format. Check status, body, and headers when defining the contract.

Figure 8.2 already shows the mismatch in the overview: the POST request carries a JSON <code>TaskEvent</code>, while the illustrated 201 response contains a JSON <code>Task</code>, followed by GET returning a task list. Handler 8.2 also decodes into <code>TaskEvent</code>, calls <code>DisallowUnknownFields</code>, returns a JSON 400 error if decoding fails, then calls <code>AddTask</code>, writes 201, and encodes the Task. That accepts and queues an event; it does not prove that a worker accepted the task or that it ran. The example decodes once and does not show checking for trailing JSON values or validating the meaning of the fields.

Also, the handler only calls <code>AddTask</code> to put the event on a queue and then returns; <code>TaskDb</code> is updated after the dispatch loop processes it. No container has been confirmed by the worker at that point. Under RFC 9110, <code>201 Created</code> may fit if the server has created a task resource and can identify it. If it has only accepted asynchronous processing, <code>202 Accepted</code> is more accurate and should include a way to check the status.

The decision is not which status “sounds better”; it is what the manager has done before it responds. Durability across restarts is a separate promise: if the queue exists only in RAM, say that the task can be lost when the process stops. Whichever status is chosen, the body must not make the client think the task is running when it is still pending.

## 19. The DELETE handler is really an asynchronous stop command

The manager handler receives DELETE, looks up a task, creates a new TaskEvent with state <code>Completed</code>, adds the event to the queue, and returns <code>204</code>. The manager has not called worker stop in that request; the queue-processing goroutine will send the stop command later. If the same <code>State</code> field also means observed reality, assigning <code>Completed</code> here reports completion earlier than the actual effect.

Listing 8.5 shows the path: read <code>taskID</code> from the URL, look it up in <code>TaskDb</code>, copy the task, set the copy’s state to <code>Completed</code>, wrap it in a new <code>TaskEvent</code>, and call <code>AddTask</code>. The handler does not change the original task directly; the manager handles the event after the request ends. So the <code>204</code> here follows queue insertion, not a worker confirmation that the task has stopped.

Semantically, the request means “stop this task,” not necessarily “delete the task resource or history.” A route such as <code>POST /tasks/{id}/stop</code> or an update to desired state may be clearer if the resource and its history should remain. If DELETE is retained, define which resource is deleted and what information remains.

<code>204 No Content</code> says that the action has been applied. If the manager has only accepted the command and stop is still waiting on a queue or worker, <code>202</code> or an operation resource fits better. DELETE is idempotent in its intended effect, but the sample creates a new event UUID on each call; a retry can still add multiple stop events and log entries. A successful response from the manager layer should not claim that the container has stopped when the manager does not yet know that.

The p234 trace shows DELETE returning 204 before the log reports that the event was taken from the queue, state moved from 2 to 3, and the container was stopped and removed. This demonstrates that the response acknowledges receipt of the command while the side effect happens later. In the output, the GET ContainerID begins with <code>428115c14a41</code>, but the stop log shows <code>442a439de</code>; <code>docker ps</code> is empty afterward, yet the book does not explain why the IDs differ. Do not join them as one verified container ID.

## 20. A handler must stop after an error, not keep writing a response

The manager’s Chapter 8 stop handler repeats the worker-handler errors from W104: it writes 400 for an empty ID but does not return; it ignores the UUID parse error; if the task does not exist it writes 404 but still dereferences the pointer; then it attempts to write 204. The code can panic and can produce an inconsistent status/body.

Listing 8.5 confirms that both the empty-ID branch and the not-found branch lack <code>return</code>. After the first branch, the code still parses an empty string and looks up the resulting UUID; after the second, <code>taskToStop</code> remains nil but is dereferenced when making a copy. Once a 400 or 404 has been committed, a later <code>WriteHeader</code> cannot change the status already sent; execution may panic instead of returning 204. The code also ignores <code>uuid.Parse</code> errors, so it should distinguish malformed IDs from valid IDs that do not exist.

A safe flow is: read the path ID → parse it and return if invalid → check task existence and caller ownership → create the stop command → write exactly one response. If the event was queued but the stop is not complete, return the asynchronous contract. If enqueueing fails, do not say the request was accepted.

The handler also needs to limit and validate JSON input so a malformed event or invalid resource request does not reach the queue. The worker API note explains body limits and decoding; the manager adds external caller identity, permissions, quotas, and idempotency checks.

## 21. GET /tasks needs a stable snapshot, not internal pointers

The book’s <code>GetTasks</code> loops over a map and returns a slice of pointers to internal task values. Map iteration order is not stable; another goroutine can also update those objects while the handler encodes JSON.

Listing 8.3 creates an empty slice, ranges over <code>TaskDb</code>, appends each task pointer, and returns the slice; Listing 8.4 sets <code>Content-Type: application/json</code>, writes status 200, and encodes the result. Creating a new slice does not create an independent snapshot of the tasks: its elements still point to objects owned by the manager.

In the chapter’s final check, <code>GET /tasks</code> to the manager returns <code>200 OK</code>, <code>application/json</code>, and <code>[]</code>. Because the slice starts empty, JSON encodes an empty array rather than <code>null</code>. This only says that the manager’s <code>TaskDb</code> has no task at that moment; the handler does not inspect the queue or a worker directly. Listing 8.4 also writes the status before encoding and ignores any encode error, so the example does not handle a failed response write.

Create response DTOs, copy the fields needed into a consistent snapshot, then encode after releasing the lock. Sort by a stable key or provide a cursor for a large list. Return only fields the user is allowed to see; runtime errors, commands, or internal metadata may be sensitive.

GET should show what the manager currently knows, with clear state and an observation time when useful. It should not pretend to be a simultaneous, consistent snapshot of every worker if the data is updated by polling.

## 22. A manager-to-worker client needs timeouts, context, and body closure

The book uses the convenience functions <code>http.Post</code>/<code>http.Get</code>. It sets no per-request timeout, has no context for cancellation, and does not close some response bodies. An unresponsive worker can hold up a dispatch or polling loop too long; an unclosed body can prevent connection reuse.

In current Go, reuse an <code>http.Client</code>, bound the call with a client timeout or request context, construct requests with <code>NewRequestWithContext</code>, check errors before reading the response, and always close the body. A client returns a response for non-2xx statuses too; the application must check the status and apply its own policy.

A timeout only limits how long the caller waits. It does not roll back a POST the worker has already accepted. Context limits resource use and cancels the call; idempotency and reconciliation handle an ambiguous dispatch result.

## 23. Goroutines need lifetimes and state ownership

Chapters 7 and 8 run the worker, API, collector, <code>ProcessTasks</code>, <code>UpdateTasks</code>, and a task-printing loop in separate goroutines. The demo uses infinite loops and <code>time.Sleep</code> so readers can observe the changes. A real service needs an owner for stopping each goroutine, handling server errors, and waiting for work to finish.

Listing 7.11 starts <code>runTasks</code>, <code>CollectStats</code>, and <code>api.Start</code> in three goroutines; <code>main</code> then creates the manager and sends three tasks in a loop. On page 210, the book adds an infinite goroutine that calls <code>UpdateTasks</code> and then sleeps for 15 seconds so readers can observe the changes. That delay is for demonstration, not a freshness guarantee or retry mechanism. The example also does not show how to cancel and join these goroutines or handle an error returned when the API server fails to start.

An API handler may write the queue or task maps while a dispatch or polling loop reads or changes them. If two goroutines access the same variable concurrently and one access is a write, with no synchronization, that is a data race. Use one owner loop, a mutex, or an appropriate snapshot; do not return internal pointers and keep mutating them after unlocking.

In this Chapter 7 example, <code>UpdateTasks</code> can update the Task DB while a handler or observation loop reads the maps. Multiple goroutines may read a map concurrently when there are no writes; if one goroutine writes while another reads or writes, all overlapping access must be synchronized. <code>time.Sleep</code> only slows the demo; it does not establish synchronization. Choose one state owner, or protect access with locks/channels and expose a consistent snapshot.

Listing 7.14 shows two separate infinite loops: the goroutine logs the worker count, calls <code>UpdateTasks</code>, then sleeps for 15 seconds; the main loop ranges over <code>TaskDb</code>, prints each ID/state, and sleeps 15 seconds inside the per-task loop. The pause is therefore between task lines, not after printing the whole list; if the map is empty, that loop has no sleep. This slows the program for observation; it is not a scheduler or service shutdown mechanism.

Do not hold a lock while making an HTTP call to a worker. Networks can be slow; holding the lock across I/O can block the user API and other updates. Copy what the request needs under the lock, call the network outside it, then apply the result only if the assignment/version is still valid.

Chapter 8 groups background loops into named methods: the worker has <code>RunTasks</code>; the manager has <code>ProcessTasks</code>, which calls <code>SendWork</code>, and <code>UpdateTasks</code>, which calls the state-update helper and sleeps for 15 seconds. Listings 8.8–8.10 use endless loops with 10-second sleeps for worker/dispatch work and a 15-second sleep for polling. The actual time between iterations also includes processing time, so these are not precise schedules. Moving internal functions onto the objects groups behavior with its owner, but it does not add a way to cancel the loops.

Listing 8.7 calls <code>http.ListenAndServe</code> and discards its returned error; if binding fails, the API goroutine can exit without informing <code>main</code>. Listing 8.11 also discards errors from <code>strconv.Atoi</code> while reading the four host/port environment variables. An invalid port can silently become zero, so the worker address registered with the manager may not match the listener’s actual port. The example has no cancellation context, graceful shutdown, configured server timeouts, or startup validation.

## 24. Trace a task and see what changes the conclusion

Listing 7.12 creates a worker list containing one <code>host:port</code> address, then calls <code>manager.New</code>. Listing 7.13 creates three tasks named <code>test-container-0</code> through <code>test-container-2</code>, all using image <code>strm/helloworld-http</code>. Each Task starts in <code>Scheduled</code>, while its event carries state <code>Running</code>: the event expresses the requested operation, and the task is the object the manager tracks. The loop calls <code>AddTask</code> and then <code>SendWork</code> for each task. With only one worker, this example does not actually test distribution across workers.

The flow has distinct milestones: <code>AddTask</code> enqueues the event; <code>SendWork</code> selects a worker and sends the request; the worker API accepts it into the worker’s queue; another goroutine later takes the task and calls the runtime; a subsequent <code>UpdateTasks</code> fetches worker state back to the manager. HTTP 201 at that boundary confirms that the worker accepted the request into its queue, not that the container is running. Execution can still fail, for example because the image does not exist or the machine lacks disk space.

The manager and worker therefore have two views. The manager may consider its work complete when the worker API reports no request error; the worker is only beginning or performing the actual operation. The manager must ask again to reconcile the views instead of “sending and forgetting.” The example calls <code>UpdateTasks</code> every 15 seconds to make the change observable; this does not turn a failed send into a safe retry.

The book runs the program with <code>CUBE_HOST=localhost</code> and <code>CUBE_PORT=5555</code>. The initial log shows the manager taking an event from its queue, the worker API adding the task to its own queue, and the loops reporting state. A subsequent worker <code>GET /tasks</code> may not show all three tasks if queried too early; once the system settles, the example returns three tasks with state <code>2</code> and a <code>ContainerID</code>. <code>docker ps</code> then confirms three containers named <code>test-container-0</code> through <code>test-container-2</code> in an <code>Up</code> state. This is evidence that the containers were running at observation time, not a guarantee that the applications were healthy.

At the end of Chapter 8, the program starts the worker API at <code>localhost:5555</code> and the manager API at <code>localhost:5556</code> from four variables: <code>CUBE_WORKER_HOST</code>, <code>CUBE_WORKER_PORT</code>, <code>CUBE_MANAGER_HOST</code>, and <code>CUBE_MANAGER_PORT</code>. <code>main</code> creates the worker, starts <code>RunTasks</code>/<code>CollectStats</code>, creates a manager with the worker address, then starts <code>ProcessTasks</code>, <code>UpdateTasks</code>, and the manager API. The goroutines start independently, so logs can interleave; their printed order is not a guaranteed ordering across components. A curl GET to the manager before any task is submitted returns <code>200</code> and <code>[]</code>, showing that the route responds and the manager’s list is empty at that time.

The UUIDs in the polling logs on pp.212–213 do not match the IDs in the JSON returned by the shown <code>GET /tasks</code>, and the book does not explain the difference. Read these outputs as separate illustrative observations, not as one joined UUID-level trace. Task names, state, ContainerID, and container names are the useful fields for understanding the runtime check.

**Changed condition:** the worker actually receives POST, but its response is lost. The manager sees a timeout. If it creates a new event ID and sends again, the worker may create a second task. If it retains the same ID, checks known state, or retries under a deduplication contract and reconciles with the worker before confirming, it has a path toward one task.

This is a reasoned trace from the code and its boundaries, not a program run. It shows four different moments: POST to manager, POST to worker, container start, and manager polling.

Chapter 8’s separate trace clarifies identity: the JSON sent on pp.231–232 has one UUID for the <code>TaskEvent</code> (<code>6be4cb6b-…</code>) and another for the embedded <code>Task</code> (<code>21b23589-…</code>). The POST response returns the Task object with the second ID, not the event ID. The initial Task has State 1 while the event has State 2; after polling, GET shows the same Task ID at State 2 with a ContainerID. The Task ID identifies the resource; the Event ID identifies the requested change. Do not use those keys interchangeably for retries or deduplication.

The example has another unexplained difference: the POST body and response use the name <code>test-chapter-5</code>, while the later GET returns <code>test-chapter-8</code> for the same Task ID. The GET ContainerID prefix matches the <code>docker ps</code> row, which is evidence that the container was Up when observed; the task name in the two JSON responses is still inconsistent.

## 25. Check yourself: is HTTP 201 enough to report a running task?

The manager returns <code>201</code> for POST. The response has a task ID but no ContainerID. The user sends GET immediately and receives an empty list because <code>ProcessTasks</code> has not moved the task from the queue into Task DB yet.

We can say the API received the request as this code currently works; we cannot say the worker accepted it, a container was created, or the application is ready. A sound contract can create a task/operation resource with an ID and pending state before responding, or return <code>202</code> with a status link. The next GET should distinguish “not yet present in this snapshot,” “waiting for dispatch,” and “worker has not responded,” rather than forcing the user to guess.

**Transfer question:** the manager times out while posting to a worker. Should it create a new task and try again?

**Answer:** no. The timeout says only that the manager did not receive a result in time; the worker may have accepted the request. Keep the request identity, query manager/worker state if possible, then retry under a duplicate-protection contract or let reconciliation establish the outcome. Confirm success only when the manager has evidence that matches the API promise.

## 26. What the book builds and what remains ahead

The two chapters build an observable slice: the manager initializes its queue and maps, accepts events through <code>AddTask</code>, uses round-robin, sends tasks through the worker API, polls state, and exposes routes to users. Chapter 7 assembles a worker and manager in one program, then uses logs, <code>GET /tasks</code>, and <code>docker ps</code> to observe the milestones from event to container. The manager remains administrative: it accepts requests, records desired state, selects a worker, forwards the task, and asks the worker for state; it does not run the task itself.

This is not yet a smart scheduler, durable database, safe retry protocol, leader election, or self-healing mechanism. The book chooses a very naive algorithm to build a working implementation with little code; Chapter 9 returns to failure/resiliency and Chapter 10 revisits scheduling. This note does not assign features to the current implementation that have not been built.

Carry this model forward: **an event expresses a request; the manager coordinates; the worker performs; a response may confirm only one milestone; reconciliation compares views; retry needs identity and duplicate protection.** When each milestone is recorded and reported clearly, users can tell whether the system received a command, assigned it, or actually ran the task.

## Sources and scope

The foundations are paraphrased from <em>Build an Orchestrator in Go</em>, Chapters 7–8, PDF pp.187–235. Figures 7.1–7.2 and 8.1–8.2, Tables 8.1–8.2, Listings 7.9–7.14 and 8.1–8.14, dual-API startup output, manager GET/POST/DELETE responses, task JSON, and <code>docker ps</code> output were visually inspected. The code examples are analyzed as educational implementations; this note does not claim they were run.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — semantics of 201/202/204, DELETE, and retries of non-idempotent requests.
- [RFC 9457: Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html) — machine-readable HTTP error contracts.
- [Go net/http](https://pkg.go.dev/net/http), [context](https://pkg.go.dev/context) — HTTP clients, timeouts, response bodies, request contexts, and cancellation.
- [Go Memory Model](https://go.dev/ref/mem), [Go FAQ: map concurrency](https://go.dev/doc/faq#atomic_maps), [Go maps in action](https://go.dev/blog/maps), and [Data Race Detector](https://go.dev/doc/articles/race_detector) — goroutine synchronization, concurrent map access, and data races.

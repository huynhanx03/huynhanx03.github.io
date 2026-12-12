---
title: "Workers and container runtimes: from a request to a real process"
category: "Go"
tags: ["golang", "orchestrator", "worker", "docker", "runtime", "state-machine"]
description: "Follow a task through a worker and Docker: configuration, pull, create, start, stop, cleanup, and the states that cannot be inferred from a single API call."
updated: 2026-11-27
translationKey: "go/orchestrator-worker-and-container-runtime"
---

A worker receives a request to run <code>catalog-api</code>. It pulls an image, creates a container, and asks the runtime to start it. If that last call times out, do we know whether the container is running? If stopping succeeds but removal fails, is the task finished?

To answer, trace each operation and the evidence it produces. A task is a logical request; a container is a concrete runtime resource. The worker coordinates the steps, while Docker Engine performs them. A failure midway can leave a resource that still needs inspection or cleanup.

## 1. A worker turns a task into work on a machine

A task describes one unit of work, such as a web server or data-processing process. A worker receives the task from the manager and asks a runtime to execute it. In Cube, that runtime is Docker Engine; another system might run an operating-system process or use a different runtime.

An orchestrator coordinates starting and managing multiple instances across workers. This separates application configuration from any one machine, but it does not automatically ensure that every machine is healthy, every network request reaches the right instance, or an application is ready.

Figure 3.1 revisits placement: a user sends a task to the Manager, which considers workers and assigns the task to one of them. The figure labels both the middle and right boxes Worker2, while its caption calls the unselected workers Worker1 and Worker3. The right-hand label appears duplicated; read it as Worker3. The dotted lines indicate rejected candidates, not requests or traffic sent to them.


Chapter 3’s summary makes the <em>task</em> the core unit of work: the worker, manager, and scheduler exist to start, stop, or inspect tasks. Docker provides an API for calling in code the operations also available through its CLI. Container configuration falls into identity, resource allocation, networking, and error handling. Docker hides some operating-system differences; if the orchestrator launched processes directly, it would need to understand process behavior on Linux, macOS, and Windows. A cluster is a set of machines, not proof that this chapter has implemented multiworker management or traffic routing. Part 2 moves to the Worker: Chapter 4 builds its core around starting and stopping tasks; Chapter 5 creates an API for the Manager; Chapter 6 adds metrics to that API for the Manager and Scheduler to use later.

## 2. A worker has several parts with different responsibilities

Chapter 4 describes five worker components:

| Component | Responsibility |
| --- | --- |
| API | Accepts requests from the manager and returns worker information. |
| Runtime | Creates, starts, stops, and inspects tasks on the machine. |
| Queue | Temporarily holds tasks waiting to be processed. |
| Task database | Stores task state the worker has observed. |
| Metrics | Supplies measurements for the manager to monitor the worker. |

This chapter focuses on the runtime, queue, and task database. The API and metrics are developed in later chapters. Keeping this scope makes the execution flow easier to understand before adding a control protocol and monitoring.

The manager sees the cluster; a worker is responsible for tasks on its machine. The worker therefore needs to know which container belongs to which task, while the manager needs to know what the worker accepted or observed. Two copies of the same task ID do not synchronize themselves.


Figure 4.3 shows the path inside a worker: its API receives a task from the manager; the task enters a queue while waiting; the runtime calls Docker to start/stop it; a task database stores state; and metrics describe the machine and running tasks, then reach the manager through the API. This chapter implements only the runtime, queue, and database. The figure is a responsibility map, not evidence that all five components are fully implemented in the current code.

Listing 4.3 turns this map into a `Worker` with four fields. They show that temporary state and runtime operations belong to the worker, not to the `Task` model:

| Field | Type in the book | Role |
| --- | --- | --- |
| `Name` | `string` | The worker's name. |
| `Queue` | `queue.Queue` | The queue of tasks waiting to be processed. |
| `Db` | `map[uuid.UUID]*task.Task` | A map from UUID to task pointers. |
| `TaskCount` | `int` | The number of tasks assigned to the worker. |

`TaskCount` is only a simple counter here; the book does not use it until the next chapter. Do not read it as the number of healthy containers or tasks that are certainly still running.

## 3. A task config describes the work; it does not execute it

The book’s task configuration includes fields such as a name, image, command, environment variables, ports, CPU, memory, disk, and restart policy. A task also carries its ID, container ID, state, and start/finish times.

Listing 3.6 declares the concrete configuration below. These are fields from the SDK version used in the book; having a field in the struct does not prove that the later code passes it to Docker.

| Field | Type in the book | Described role |
| --- | --- | --- |
| `Name` | `string` | Task name, also used as the container name. |
| `AttachStdin`, `AttachStdout`, `AttachStderr` | `bool` | Flags for attaching the container's input/output streams. |
| `ExposedPorts` | `nat.PortSet` | Ports declared by the container. |
| `Cmd` | `[]string` | Command and arguments to run from the image. |
| `Image` | `string` | Image containing the program to run. |
| `Cpu` | `float64` | CPU request used by the scheduler and runtime configuration. |
| `Memory`, `Disk` | `int64` | Memory and disk-space requests. |
| `Env` | `[]string` | Environment variables passed into the container. |
| `RestartPolicy` | `string` | Policy Docker Engine uses when the container stops. |

The book illustrates <code>Image</code> with both <code>postgres</code> and <code>postgres:13</code>. The two values show that an image name may omit a tag or specify one; section 5 explains why a tag still does not pin immutable content.

These fields belong to different groups:

- **Identity:** stable task ID, display name, and image reference.
- **Command:** command, arguments, and environment variables.
- **Resources:** CPU, memory, disk capacity, or other constraints.
- **Networking:** container ports and their host bindings.
- **Lifecycle:** restart policy and information about an execution attempt.

Listing 3.11 shows why declaring a field does not prove Docker received it. For example, the code copies <code>Image</code>, <code>Env</code>, and <code>ExposedPorts</code> into <code>container.Config</code>, sets <code>Tty</code> to <code>false</code>, and passes <code>Name</code> separately to <code>ContainerCreate</code>. The book’s struct also declares <code>Cmd</code> and <code>AttachStdin/Stdout/Stderr</code>, but this implementation does not copy them into the Docker configuration. Trace each field to the runtime call to see where it actually takes effect.

The book accepts an empty restart-policy value, <code>always</code>, <code>unless-stopped</code>, or <code>on-failure</code>. Current Docker defaults to <code>no</code>, which means no automatic restart. A policy takes effect only after the container has started successfully and run for at least ten seconds. <code>always</code> asks the Engine to restart a container when it stops; after a manual stop, the policy takes effect again only when the Engine restarts or the container is manually started. <code>unless-stopped</code> is similar but keeps a manually stopped container stopped across an Engine restart. <code>on-failure</code> restarts only after a nonzero process exit, not merely because the Engine restarted; the current CLI also allows a retry limit. This is a Docker policy for the same container; it does not replace the scheduler deciding whether to create a new attempt, recording observed state, or checking application readiness. The empty value listed by the book must also be checked against the default of the Engine version in use. See Docker’s [restart policy documentation](https://docs.docker.com/engine/containers/start-containers-automatically/).

The model stores this data. A service decides whether an image is allowed, chooses a worker, transitions state, and responds to failures. A runtime adapter translates a valid configuration into a request Docker understands. Those decisions do not belong as business methods on a data struct.


Listing 4.1 revisits the `Task` declared in Chapter 2. It models work and its state, unlike the Chapter 3 `Config` used to build a Docker request:

| Field | Type in the book | Meaning |
| --- | --- | --- |
| `ID` | `uuid.UUID` | Logical task identity. |
| `ContainerID` | `string` | Runtime ID stored for the execution. |
| `Name` | `string` | Task name. |
| `State` | `State` | State recorded for the task. |
| `Image` | `string` | Image used to run the task. |
| `Memory`, `Disk` | `int64` | Memory and disk-space requests. |
| `ExposedPorts` | `nat.PortSet` | Ports declared by the task. |
| `PortBindings` | `map[string]string` | Port mapping stored on the task. |
| `RestartPolicy` | `string` | Configured restart policy. |
| `StartTime`, `FinishTime` | `time.Time` | Start/finish timestamps in the book’s model. |

In this chapter’s simple model, one `Task` runs in one container. With retries, task identity must be separated from each attempt’s history; a single `ContainerID` field cannot preserve multiple executions.

## 4. A task ID and a container ID identify different objects

A <em>task ID</em> identifies the user’s logical request. A <em>container ID</em> identifies one concrete container on a Docker Engine. A task might not have a container yet while it is waiting to be scheduled. After retries, the same task may have created several containers across multiple attempts.

The book models one task as one running container, which is easy to learn but cannot fully describe retries, cleanup of an old resource, or moving a task between workers. Keep the task ID stable across attempts; record the container ID, attempt, worker, time, and state for each execution.

The next two listings show the book's runtime object holding <code>Client *client.Client</code> and <code>Config Config</code>. The prose says the object will also contain <code>ContainerId</code>, but Listing 3.7 prints only those two fields. Listing 3.8 wraps outcomes in <code>DockerResult</code> with <code>Error error</code>, <code>Action string</code>, <code>ContainerId string</code>, and <code>Result string</code>. This wrapper is convenient for the example; a string result is not a substitute for a structured result type, and the ID still needs durable storage if the worker must recover after a restart.

If the system stores only a readable container name, a worker may not distinguish an old leftover from a new attempt. A label containing the task ID and attempt makes it easier to find related resources after a runtime response is lost.


Chapter 4’s Listing 4.2 reuses a `Docker` struct with two fields: `Client *client.Client` and `Config Config`. It confirms that the worker sends tasks through an object holding the runtime client/config; task state remains in `Task`, so a Docker client does not belong in the task model.

## 5. An image reference affects reproducibility

An image packages a filesystem and instructions for starting a program. A name such as <code>postgres:13</code> uses a readable tag; that tag can point to a different digest over time. Pinning an image reference by digest identifies more specific content and helps workers run the same input.

Pinning a digest does not handle security updates for you. When the team wants a patched image, it must deliberately select a new digest and deploy it. With a mutable tag, two workers starting at different times could pull different image content even though their displayed configuration has the same name.

Pulling an image may also require registry credentials. Do not place real passwords in the image, logs, or public configuration. Choose a secret-delivery method suited to the deployment environment and restrict who can read it.

## 6. Resource requests and runtime limits must connect

The scheduler uses CPU, memory, and other constraints to choose a worker with enough capacity. The runtime needs a corresponding configuration to keep a container within the intended limits. These steps answer different questions:

1. **Placement:** Which machine has enough capacity for this task?
2. **Enforcement:** Which resource controls will the runtime actually apply?

In the book’s listing, the configuration has <code>Cpu</code>, <code>Memory</code>, and <code>Disk</code>, but the code constructing Docker’s host configuration only assigns memory and CPU. The <code>Disk</code> field is not translated into a disk limit in that example. The scheduler may account for disk as a request, but the code shown does not prove that Docker enforces a disk quota.

If the scheduler reserves capacity based on a request but the runtime does not apply a corresponding limit, one task can still affect another. If the runtime enforces a lower limit than the request, the program may slow down or stop. Make units, allocation policy, and the component that enforces each limit explicit; one data field must not create the impression that enforcement happened automatically.


Listing 3.11 shows the concrete translation: `Memory` is assigned to `HostConfig.Resources.Memory`; `Cpu` is multiplied by one billion and converted to `int64` for `NanoCPUs` (`int64(Cpu × 10^9)`). For example, `0.5` CPU becomes `500_000_000` nano-CPUs. `Disk` does not appear in this host configuration. The conversion is meaningful only if the scheduler's CPU unit matches the runtime value; it does not create a disk-capacity limit.

## 7. A container port is not a host port

A task may declare a port that its application listens on inside the container, such as TCP 8080. For a client outside the host to connect, Docker must publish that port to the host or connect the container to an appropriate network. The container port and host port can differ.

The book publishes every exposed port to a randomly selected host port. That is convenient for a demonstration, but a CLI/API must read the actual mapping after the container is created. Listing 3.1 instead maps host port 5432 to container port 5432 without specifying a host IP. Current Docker documentation says this kind of publication defaults to all host interfaces; for a database used only from the development machine, bind explicitly to <code>127.0.0.1</code> to limit access to the Docker host. However, on Docker Engine releases older than 28.0.0, hosts on the same Layer 2 segment can still reach ports published to localhost. See [Docker's port-publishing documentation](https://docs.docker.com/engine/network/port-publishing/). This choice has security consequences; it is not a harmless default.

Publishing a port does not create service discovery or load balancing. With multiple task instances, the system still needs a way to find endpoints, check health, and distribute traffic. See [local name resolution and service discovery](/en/notes/network/local-name-resolution-and-service-discovery/).


In Listing 3.11, `ExposedPorts` is placed in `container.Config`, while `HostConfig.PublishAllPorts: true` asks the Engine to publish every declared port on a randomly selected host port. These are separate operations: declaring a container port does not itself create a host mapping. After create, the worker must read `NetworkSettings.Ports` or the equivalent API result to discover the actual endpoint; it cannot assume that the host port matches the container port.

## 8. A runtime adapter hides the protocol, not the responsibility

At Listing 3.5, the book uses <code>curl</code> through the Unix socket <code>/var/run/docker.sock</code> to call <code>/containers/{id}/json</code> and read information like <code>docker inspect</code>. The daemon can also be configured to listen over TCP. This is the protocol and connection boundary that a runtime adapter should hide from the service.

The socket is a privilege boundary: a process with access to Docker Engine can ask it to create and manage containers on the host. Grant access only to trusted components. For a remote daemon, protect access with SSH or TLS as described in [Docker's daemon-access guide](https://docs.docker.com/engine/security/protect-access/); do not expose unauthenticated TCP access.

A worker should not depend directly on every HTTP detail of Docker Engine. It needs a small runtime boundary for creating, starting, stopping, inspecting, and removing resources. In Go, an interface in the consuming package can describe the capabilities a service needs:

~~~go
package orchestration

import (
	"context"
	"time"
)

type TaskSpec struct {
	TaskID      string
	Image       string
	CPUCores    float64
	MemoryBytes int64
}

type ContainerID string

type RuntimeObservation struct {
	State      string
	ExitCode   *int
	ObservedAt time.Time
}

type RemovalPolicy struct {
	RemoveAnonymousVolumes bool
}

type Runtime interface {
	PullImage(context.Context, string) error
	Create(context.Context, TaskSpec) (ContainerID, error)
	Start(context.Context, ContainerID) error
	Inspect(context.Context, ContainerID) (RuntimeObservation, error)
	Stop(context.Context, ContainerID, time.Duration) error
	Remove(context.Context, ContainerID, RemovalPolicy) error
}
~~~

This is an illustrative contract, not a Docker standard API. The interface states what the service needs; the adapter owns the Docker client, API version, type conversion, deadlines, and daemon errors. Defining an interface in the package that consumes it is Go design guidance, not a language requirement.

Starting with Docker Engine v29, the book's Go module <code>github.com/docker/docker</code> is deprecated and will not be updated. The supported public modules are <code>github.com/moby/moby/client</code> and <code>github.com/moby/moby/api</code>, versioned independently. The current client negotiates the highest API version shared by client and daemon by default. Setting <code>DOCKER_API_VERSION</code> disables negotiation and pins a version. Keep the book's conceptual flow, but check the project SDK's signatures/configuration; API negotiation does not make create/start/stop a transaction.

On p98, the book lists six SDK operations: <code>NewClientWithOpts</code> creates the client; <code>ImagePull</code> downloads an image; <code>ContainerCreate</code> creates a container; <code>ContainerStart</code> and <code>ContainerStop</code> send start/stop requests; and <code>ContainerRemove</code> removes the container. Figure 3.2 shows both <code>docker run</code> and a custom <code>Run</code> method going through the Docker SDK. The SDK saves us from constructing HTTP requests and responses, but not from managing daemon access, version compatibility, per-operation errors, or cleanup. The constructor in current Docker documentation has changed: the current Go client uses <code>client.New(...)</code>. See [Docker's SDK guide](https://docs.docker.com/reference/api/engine/sdk/) and [API versioning documentation](https://docs.docker.com/reference/api/engine/) rather than copying the older book API unchanged.

Behind that API, Docker Engine uses containerd to manage container lifecycle and defaults to runc as the container runtime; other runtimes can be integrated through a containerd shim. Cube's worker calls the Docker Engine API. It does not control containerd or runc directly. This describes the current Docker boundary, not a component built by the book.


Listing 3.10 calls `ContainerCreate` with a context, `container.Config`, `container.HostConfig`, `network.NetworkingConfig`, `specs.Platform`, and a container name. The example passes `nil` for network and platform configuration, leaving those choices to Engine defaults; these arguments can matter when selecting a network, network connections/addresses, or a particular operating-system/CPU architecture. Using an SDK does not remove those decisions: the adapter still translates task configuration into the SDK's types and handles create errors.

## 9. Starting a task means pull, create, then start

A CLI command looks like a single action, but starting a container involves several operations:

~~~text
Validated TaskSpec
       │
       ▼
Pull image ──► Create container ──► Persist ContainerID ──► Start
                                                              │
                                                              ▼
                                                      Inspect / Health
                                                              │
                                                              ▼
                                                    Record observed state
~~~

Each step can succeed while the next one fails. A successful image pull only means the image was available. A successful create means the daemon made a container object. A successful start means the start operation completed; it does not prove that the application finished initializing or can receive requests.

The book's CLI demo uses a PostgreSQL image to show a server process running in a container. The command publishes a port, sets the database user and password, then uses <code>psql</code> through <code>localhost:5432</code> to create a table. <code>docker inspect</code> reports <code>State.Status: running</code>; after <code>docker stop</code>, inspection reports <code>exited</code>, <code>Running: false</code>, and a finish time. These are runtime observations after individual operations, not an orchestrator state such as <code>Completed</code> and not proof that PostgreSQL is ready.

Separate two details in that example from its main point: the command sets the container name to <code>cube-book</code>, while the prose calls it <code>postgres</code>; and the book describes <code>-it</code> as what runs it in the foreground and shows logs. In fact, <code>-i</code> keeps stdin open and <code>-t</code> allocates a pseudo-terminal; the command remains attached because it does not use <code>-d</code>. The [Docker <code>run</code> reference](https://docs.docker.com/reference/cli/docker/container/run/) documents these flags separately. Listing 3.2 also shows a psql 9.6 client connecting to a 13.2 server with a warning that some features may not work. Those are versions in a 2021 example, not a current compatibility recommendation.

Lifecycle code should keep the container ID as soon as create returns it. If it waits until the entire sequence succeeds before saving the ID, an error after create may leave a container the worker does not know how to clean up.

Listings 3.15–3.18 form a container-lifecycle demo. Listing 3.15 creates a Docker client from environment variables but discards the constructor error with `_`, builds `task.Docker`, and calls `Run`. Even after fixing the compile-time name/field mismatches, if `Run` returns an error the helper prints it and returns `(nil, nil)`; `main` then reads `createResult.Error` through a nil pointer before reaching its intended `os.Exit(1)` branch. That path will panic instead of handling the error. On success, the helper prints the container ID and the full configuration; its `Env` includes `POSTGRES_PASSWORD=secret`, so formatting the config with `%v` exposes environment values on stdout. Real code should not log a configuration that may contain secrets. `main` then waits five seconds before calling the stop helper. The p116 output shows a `postgres:13` pull, its digest, the container ID/configuration, and then stop/remove. Its first two caption markers identify `go run` and output inherited from Chapter 2; the “I will …” lines are placeholder methods, while the later markers trace the newly added Docker path. The output confirms the sample trace, not application readiness; `Sleep(5s)` is not a health check. The printed code also has mismatches: Listing 3.16 calls <code>d.Docker.Stop</code> although the earlier `task.Docker` declares only `Client` and `Config`, and Listing 3.17 calls <code>stop_container</code> while the defined function is <code>stopContainer</code>. As printed, the snippets have structural/name inconsistencies, so the output does not prove that they compile unchanged; check the matching repository/version before using them.

## 10. Image pulling has a response stream and its own errors

The current Go SDK returns a response with a data stream for an image pull. The stream can carry progress, while the operation itself can fail if the registry rejects authentication, the image does not exist, or the connection drops.

The worker must consume the response according to the SDK contract, wait for the pull to complete, close the stream, and handle relevant read/close errors. Checking only whether the request was initially accepted and then discarding the response may leave the worker unaware that the pull failed partway through. Do not write arbitrary raw output to logs if it may contain sensitive information.

The book copies pull progress to stdout so learners can see what happened. Production code would usually send progress to structured logs or metrics, limit its size, and avoid treating a log string as the only evidence of runtime state.

Page 105 only introduces the upcoming <code>Run</code> implementation; Listing 3.9 begins on p106 and belongs to the next block. It creates a context with <code>context.Background()</code>, calls <code>ImagePull</code>, receives a reader and an error, returns a <code>DockerResult</code> if the call fails, then uses <code>io.Copy</code> to write the pull stream to <code>os.Stdout</code>. The printed code does not check the error returned by <code>io.Copy</code> or explicitly close the reader. Progress output therefore demonstrates stream consumption, not complete resource-lifecycle handling. Real code should pass a caller's context so deadlines/cancellation reach the SDK, close the reader, and handle read errors; consider the pull complete only after consuming the stream according to the SDK contract.


## 11. A successful create does not mean the container is running

Docker create prepares a container from an image and configuration, then returns a container ID. A newly created container is in the created state; it is not yet a running process. That is why the Engine API separates create and start.

As soon as it receives the ID, the worker should record the relationship <code>task ID → attempt → worker ID → container ID</code>. If the create request times out before a response arrives, the result may be unknown: the daemon may have created nothing, or it may have created a container whose response was lost. Use a stable name or label to find the related resource and inspect it before sending another create request; a blind retry may create a duplicate.

If start fails after create, the worker still has a container to inspect. It may remove it after confirming it is not running; if its state is uncertain, inspect before choosing a cleanup action.


Listing 3.12 calls `ContainerCreate(ctx, &cc, &hc, nil, nil, d.Config.Name)`: network and platform configuration are omitted, while the container name is passed separately. On success, it uses `resp.ID` and `types.ContainerStartOptions{}` to start the container. Both create and start error branches return only `DockerResult{Error: err}`. If create succeeds but start fails, a container may exist in Engine even though the caller did not receive its ID in the return value; the worker should persist the ID as soon as create succeeds or rediscover the resource by a stable name/label before retrying or cleaning it up.

## 12. A successful start does not mean the application is ready

A container can be running while its application is still starting, has not opened a socket, cannot reach its database, or is loading data. Runtime state answers, “What state is the process/container in?” Health or readiness answers, “Can the application receive work?”

A worker can inspect runtime state after start. If the system will send traffic to the task, it needs a separate health check or readiness signal. Do not update service discovery just because a container ID exists, and do not use “start request succeeded” to promise that an endpoint can already handle requests.

A process can also exit soon after the first inspection. Every observation should therefore have a timestamp; to present the current state, the worker must keep observing and report exit events.

## 13. StartTask must preserve the outcome of each step

Listing 4.7 gives the exact order for <code>StartTask</code>: record <code>StartTime</code> in UTC; build the Docker configuration and object; call <code>Run</code>; then save the outcome in <code>Db</code>. On error, the code logs it, sets the state to <code>Failed</code>, stores the task in the map, and returns the error result. On success, it copies <code>result.ContainerId</code> into the task, sets the state to <code>Running</code>, updates the map, and returns the result. The timestamps are intended for CLI output later in the book.

The worker calls a method on the <code>Docker</code> object; that object is the part that directly talks to the SDK. This boundary keeps task coordination from depending on Docker client details.

That flow makes the worker’s responsibility visible, but its error handling loses intermediate state. <code>Run</code> may create a container and then fail while starting it or fetching logs. If the adapter returns only an error and drops the container ID, the worker records <code>Failed</code> but no longer knows which resource to inspect or clean up.

Keep the milestones separate:

| Milestone | Information to record |
| --- | --- |
| Worker begins an attempt | Attempt ID, worker ID, request time. |
| Image pull completes | Image digest or pull result and any error. |
| Container is created | Container ID, submitted configuration, and create time. |
| Start is confirmed | Runtime response and the next inspection result. |
| Application is ready | Health/readiness signal and its timestamp. |

Give <code>StartedAt</code> a precise meaning. If it is written before calling the runtime, it marks when the request began, not necessarily when the process started. You may need separate <code>StartRequestedAt</code> and <code>RuntimeStartedAt</code> fields to report runtime accurately.


Listing 3.13 makes another result boundary visible: after start succeeds, the code assigns `resp.ID` to `d.Config.Runtime.ContainerID`, calls `ContainerLogs` with both `ShowStdout` and `ShowStderr`, then sends the multiplexed stream through `stdcopy.StdCopy(os.Stdout, os.Stderr, out)`. The success result contains the ID, `Action: "start"`, and `Result: "success"`. If fetching logs fails, the returned value contains only `Error`; if start fails in Listing 3.12, `DockerResult` also omits the ID. An error result should preserve both the error and any resource already created, or the worker may be unable to reconcile a side effect the daemon performed.

## 14. Stop and remove are separate operations

Stopping a container usually sends a termination signal so the process can clean up. If it does not exit within the grace period, the daemon forcibly stops it with a stronger signal. The stop operation needs a suitable timeout, then the caller must wait for or inspect the result.

Removing the container is a separate decision after it stops. Remove deletes the container from the runtime; it does not mean the task completed successfully. The book calls stop and then remove, but a product may want to retain stopped containers for inspection or logs before cleaning them up under a retention policy.

Listing 4.5 calls <code>Docker.Stop</code>, logs an error if the result contains one, then continues: it records <code>FinishTime</code> in UTC, sets the state to <code>Completed</code>, and saves the task in <code>Db</code>. It also prints that the container was stopped and removed. Do not copy this behavior: after a stop error, the worker has no evidence that the task stopped. Keep the observed state unknown or failed, record the error, and inspect again before reporting a terminal result.


Listing 3.14 calls `ContainerStop(ctx, id, nil)`, so it does not pass an explicit timeout, then calls `ContainerRemove` with `RemoveVolumes: true`, `RemoveLinks: false`, and `Force: false`. If stop succeeds but remove fails, the container is stopped but still exists in Engine; record the two outcomes separately so a later cleanup can resume at the right step. On success, the listing returns `Action: "stop"`, `Result: "success"`, and `Error: nil`, but omits the container ID even though the method received it.

## 15. Removing a container can remove temporary data

A container has its own writable filesystem layer. Removing the container removes that layer. Data that must survive a run belongs in a volume or another storage system with an independent lifecycle.

The book’s stop example asks Docker to remove anonymous volumes as well. That may fit temporary data created for an attempt, but it is dangerous if the team expects data to remain after removal. A named volume is not removed in the same way; deletion policy must be explicit rather than hidden inside a generic <code>Stop</code> method.

Represent these intents as separate actions: stop the process, remove the container, and remove temporary volumes. Method names and results should tell the caller exactly what data remains.


The listing's `RemoveVolumes: true` option asks Docker to remove anonymous volumes attached to the container. It does not mean every volume is removed: named volumes have an independent lifecycle and remain after container removal. Distinguish attempt-local temporary data from data that must survive; a combined `Stop` method should not silently choose the storage-retention policy.

## 16. A queue keeps arrival order; a local database keeps what the worker knows

The worker uses a queue as temporary holding space. In the book, it processes tasks FIFO: the task enqueued first is dequeued first. FIFO describes order within that queue; it does not create priority among tasks, fairness across workers, or safe parallel execution.

The worker's `Queue` is a struct with `Enqueue`, `Dequeue`, and `Len` operations; it illustrates composition in Go. The book uses the external package `github.com/golang-collections/collections/queue`, not a queue from the standard library. `AddTask` only calls `Enqueue` to place a task in the waiting area. This API alone does not prove that the queue survives a restart or is safe under every concurrent access pattern.

Listing 4.4 first leaves `RunTask`, `StartTask`, and `StopTask` as stubs. The book implements `StopTask` and then `StartTask` before `RunTask`, because `RunTask` will call both methods to carry out the task lifecycle. Listing 4.8 adds `AddTask` to place a task in the queue.

The worker's `Db` field has type `map[uuid.UUID]*task.Task`: a UUID is the key and the value points to a task the worker has seen. The in-memory map is used as a task database for tasks the worker has seen. The tradeoff is that a worker restart loses the map. The book accepts this at the start, then plans to replace it with persistent storage later.

`StartTask` and `StopTask` receive `task.Task` by value. Each method changes its local `t` and assigns `&t` to `Db`, so the map keeps the worker's updated copy; the caller's value does not change automatically. This storage distinction helps separate a command dequeued for processing from the state the worker has recorded, but it does not by itself provide goroutine synchronization or an atomic operation.

If a worker restarts, it may lose a container ID from the map even while Docker still has the container. Persistence and a way to rediscover containers by task ID are therefore part of recovery, not just replacing a map with a database. Storage and crash recovery are expanded in a later note.

## 17. Check a state transition before calling the runtime

Chapter 4 names the states <code>Pending</code>, <code>Scheduled</code>, <code>Running</code>, <code>Completed</code>, and <code>Failed</code>. The state table associates each event with a possible next state:

| Current state | Event | Target state |
| --- | --- | --- |
| <code>Pending</code> | Scheduling succeeds | <code>Scheduled</code> |
| <code>Pending</code> | No worker can satisfy the request | <code>Failed</code> in the minimal model |
| <code>Scheduled</code> | Runtime start succeeds | <code>Running</code> |
| <code>Scheduled</code> | Start fails | <code>Failed</code> |
| <code>Running</code> | Normal stop | <code>Completed</code> |
| <code>Running</code> | Stop fails in Figure 4.4 | <code>Failed</code> |

The table above groups operational outcomes for readability. The book’s Table 4.1 lists five specific <code>CurrentState</code>, <code>Event</code>, <code>NextState</code> triples:

| CurrentState | Event | NextState |
| --- | --- | --- |
| <code>Pending</code> | <code>ScheduleEvent</code> | <code>Scheduled</code> |
| <code>Pending</code> | <code>ScheduleEvent</code> | <code>Failed</code> |
| <code>Scheduled</code> | <code>StartTask</code> | <code>Running</code> |
| <code>Scheduled</code> | <code>StartTask</code> | <code>Failed</code> |
| <code>Running</code> | <code>StopTask</code> | <code>Completed</code> |

Figure 4.4 also draws a <code>Running → Failed</code> branch when stopping fails, but Table 4.1 has no matching row. The two representations therefore do not fully agree. The table also uses <code>ScheduleEvent</code> for both Scheduled and Failed outcomes; knowing which branch applies requires the scheduler result, not just the event name.

Listing 4.10 turns the rules into a map keyed by the current state:

| Current state | Destination states accepted by the map |
| --- | --- |
| <code>Pending</code> | <code>Scheduled</code> |
| <code>Scheduled</code> | <code>Scheduled</code>, <code>Running</code>, <code>Failed</code> |
| <code>Running</code> | <code>Running</code>, <code>Completed</code>, <code>Failed</code> |
| <code>Completed</code> | None |
| <code>Failed</code> | None |

The prose immediately before Listing 4.10 says <code>Scheduled</code> can transition to <code>Running</code>, <code>Completed</code>, or <code>Failed</code>. The actual map allows <code>Scheduled</code> to stay unchanged, move to <code>Running</code>, or move to <code>Failed</code>; it does not allow <code>Scheduled → Completed</code>. Because <code>RunTask</code> checks the map, use the listing to determine executable behavior and treat the prose sentence as a source discrepancy.

The map accepts two same-state transitions (<code>Scheduled → Scheduled</code> and <code>Running → Running</code>) that Table 4.1 does not list. Listing 4.11 uses <code>Contains</code> to check whether a slice contains a destination state; <code>ValidStateTransition</code> wraps that check by looking up destinations for the source state. This is a simple allowlist: it does not consider the event, state version, or whether a side effect has already run.

The book’s map does not allow further transitions from terminal states. To retry from <code>Failed</code>, the system needs an attempt model or an explicit policy; it should not silently treat a failed task as a new task.

There is a difference between the event table and the transition map: the map permits <code>Scheduled → Scheduled</code> and <code>Running → Running</code>, while the table lists only events that produce a new result. A same-state transition can help when duplicate reports arrive, but only if handling is idempotent. If every repeated <code>Scheduled</code> update calls start again, the worker may create duplicate containers.

## 18. The book’s RunTask is a minimal coordinator

The worker’s <code>RunTask</code> coordinates one queued request with the runtime. Listing 4.12 follows this order:

1. Dequeue the next item; if the queue is empty, log a message and return a <code>DockerResult</code> with <code>Error: nil</code>.
2. Assert that the interface value is a <code>task.Task</code>.
3. Look up the same task ID in <code>Db</code>; if it is absent, store the received task in the map before checking the transition.
4. Validate <code>taskPersisted.State → taskQueued.State</code> with <code>ValidStateTransition</code>.
5. If valid and the desired state is <code>Scheduled</code>, call <code>StartTask</code>; if it is <code>Completed</code>, call <code>StopTask</code>.
6. For an invalid transition, return an error containing the source and destination states. If the map accepts the transition but the target is not one of the two handled states, return “We should not get here”.

In the explanation on pp.134–135, the state on the dequeued task is the desired target; the record in <code>Db</code> is the current state known by the worker. For a new task, the code stores the received value before comparing states. Therefore, a first <code>Scheduled</code> submission becomes a <code>Scheduled → Scheduled</code> check; the map allows it, then the worker calls <code>StartTask</code>.

Listing 4.9 declares five states: <code>Pending</code>, <code>Scheduled</code>, <code>Running</code>, <code>Completed</code>, and <code>Failed</code>. Page 135 only lists their names; their meanings and the transition diagram continue on p136, assigned to R0136.

The example highlights an important principle: check whether the requested transition is valid before calling the runtime. It also relies on simplifying assumptions:

- The queue returns the expected task type; a failed type assertion can panic.
- The worker processes tasks in the order supplied by the queue.
- State in the queue represents the desired target.
- The map reflects tasks the worker has already processed.
- A task ID is not submitted again in a way that creates a duplicate container.

The implementation also exposes several concrete limits. The value returned by <code>Dequeue</code> is asserted directly, so a wrong type panics. When the queue is empty, <code>Error: nil</code> does not distinguish “no work” from an operation that ran successfully; a caller needs a separate result state. The map allows <code>Running → Running</code>, but <code>RunTask</code> has no branch for a Running target and returns its default error. Conversely, <code>Scheduled → Scheduled</code> is accepted and calls <code>StartTask</code>; that does not make repeated starts safe by itself.

In a real system, a service/use case should validate task ID, attempt, state version, and worker ownership before calling Docker. Repeated commands need an identity so they do not apply a side effect twice. Checking only whether two enum values appear in a transition map does not solve retries, duplicate requests, or out-of-order responses.

## 19. A mid-operation error can leave an unknown result

For each error, ask two questions: what may the runtime already have done, and who owns the next cleanup step?

| Failure point | What may have happened | Safe response |
| --- | --- | --- |
| Pull fails | The image may be missing, the registry may reject the request, or the stream may break partway through. | Record the pull error, close the stream, and retry under a bounded policy. |
| Create returns a clear error | The Engine rejected the configuration or the image was missing. | Do not record a created container; return a contextual error. |
| Create times out | The Engine may not have created anything, or it may have created a container whose response was lost. | Search by a stable label/name and inspect before retrying create. |
| Start fails after create | The container may still be in created state, or may have started while the response was lost. | Keep the container ID, inspect it, then continue, stop, or remove according to its actual state. |
| Start succeeds but the app is unhealthy | The process is running but not ready for requests. | Keep runtime state separate and wait for health/readiness or a deadline. |
| Stop times out | The container may have stopped without the response arriving, or it may still be terminating. | Inspect before concluding; do not mark Completed from a timeout. |
| Stop succeeds but remove fails | The container has stopped but still exists in the daemon. | Record the stopped state and a separate cleanup-pending result; retry removal by policy. |
| Container runs but state persistence fails | The runtime may be running while the worker cannot write its database. | Find it later by task ID/attempt label and reconcile after storage recovers. |

A timeout differs from a clear rejection. A timeout means the caller did not receive a result in time; it does not prove the daemon took no action. Once an external side effect has begun, inspection/reconciliation is often safer than creating another container for the same request.

## 20. A context must belong to the right lifecycle

Docker calls accept a context so they can have a deadline or be canceled. That does not mean an HTTP request’s context is always right for the task’s entire lifecycle. The API may return <code>202 Accepted</code>, end the request, and let the worker continue.

If the worker uses the request context and the client disconnects, a pull/start operation may be canceled even though the task has already been stored. If it uses <code>context.Background()</code> for every call, an operation may wait indefinitely. The service needs a deadline for each runtime call and a context owner matching the work’s lifecycle.

Canceling the API call does not roll back the side effect. If the context times out after create, a container may already exist. Keep enough identity to inspect it and finish cleanup instead of assuming cancellation removed it.

## 21. Multiple workers do not distribute traffic by themselves

Chapter 4 shows multiple web-server instances on multiple workers to reduce dependence on one machine. If one worker fails, the others may still serve requests. That helps users only if another layer knows which workers are healthy and routes requests to their active endpoints.

An orchestrator chooses a machine on which to run a task. A load balancer/service-discovery layer chooses an endpoint for traffic. Health/readiness decides which endpoint should be advertised. These concerns are related, but none replaces the others. The book’s first chapter says Cube does not implement service discovery, high availability, or load balancing; a diagram with multiple workers is not a complete traffic-routing system.


Figure 4.1 separates two flows: the manager places a task on a worker, while a load balancer outside the orchestration-system boundary sends user requests to web instances. In the book’s example, placing three instances on three machines/workers spreads resource demand; if Worker1 fails, Figure 4.2 crosses out Worker1 and its caption says the other nodes can still answer requests. The prose after Figure 4.1 instead says the failure of Worker1 takes the W3 instance with it, while the diagram places W1 inside Worker1; the prose likely has a W3/W1 typo. Resilience depends on the load balancer stopping traffic to a failed instance and enough capacity remaining on the others.

## 22. From the book's demo to one start

The end-of-chapter demo connects the components built so far. The program creates a worker with a fresh queue and an in-memory `Db` map, then creates task `test-container-1` in `Scheduled` state using the `strm/helloworld-http` image. The first `AddTask` enqueues the task; `RunTask` dequeues it and takes the start branch. The program receives a `DockerResult`, stops immediately with `panic` on an error, and copies `ContainerId` into the task so a later pass knows which container to stop.

After waiting 30 seconds, the program sets the task to `Completed`, enqueues the same task again, and calls `RunTask` a second time. This is a sequential, single-process demo: the worker keeps state in its queue and local map, with no manager API, durable store, or readiness checker. The fixed delay merely gives the container time to run while the reader observes it; it does not prove the application is healthy. `panic` keeps the listing short but terminates the entire program when a runtime operation fails.

In another terminal, `docker ps` shows the published port, for example `0.0.0.0:49161->80/tcp`; the runtime assigns the host port, so another run may use a different value. Open `localhost:<host-port>` to send a request to the image's static web server. A “Hello from …” page proves that this request reached the container during that trial; it is not a general health check or a lasting readiness guarantee.

The book's summary draws out three useful ideas: this simple model maps one task to one container; the worker owns task start/stop and state transitions; and composing a queue, task, local database, and `Docker` wrapper keeps runtime methods small and readable. Creating more workers, as the exercise suggests, only adds places where tasks could run; placement, health tracking, and traffic routing remain separate responsibilities.

The following example transfers those ideas to a workload with explicit operational requirements: task <code>catalog-api-7</code> needs 0.5 CPU, 512 MiB of memory, a pinned image digest, and internal port 8080. The scheduler selects worker B.

Suppose task <code>catalog-api-7</code> needs 0.5 CPU, 512 MiB of memory, a pinned image digest, and internal port 8080. The scheduler selects worker B.

| Milestone | What the worker knows | Possible runtime state | What to record |
| --- | --- | --- | --- |
| Task enters queue | It received the request and desired target. | No container yet. | Task ID, attempt, desired state. |
| Pull completes | The image is available. | No container yet. | Image reference/digest and pull result. |
| Create returns an ID | It has a container ID. | Created, but possibly not running. | Save the ID with task, attempt, and worker. |
| Start returns success | Engine accepted the start operation. | Container/process was started. | Save time and runtime result. |
| Inspect/readiness succeeds | There is a fresh runtime observation. | Runtime reports running; health may have passed. | Save observed state, source, and timestamp. |

**Changed condition:** the start call reaches its deadline immediately after the daemon accepts the request. The worker does not know whether start succeeded. If inspection by container ID shows that the container is running, do not create a second one; continue checking health. If it is still in created state, the worker may retry start under policy. If the Engine cannot be reached, the current state is still unknown.

## 23. Check your understanding

The worker received a task and called create. The create response timed out, so the function returned no container ID. Can the API say, “No container was created”?

**Not yet.** The worker only knows it did not receive a response in time; the daemon may have created the container and lost the response. If the task ID is attached as a label or stable name, the worker can query the Engine for a related resource. Only after discovering the actual state should it decide to continue, stop, or remove it. Retrying create without checking could create a duplicate.

## 24. Sources and scope

- *Build an Orchestrator in Go*, Chapter 3, PDF pp.90–97: tasks run in container contexts; Figure 3.1 placement (the right Worker2 label is duplicated relative to the caption's Worker3); the PostgreSQL CLI example, port mapping, inspect state before and after stop, and a curl request through Docker's Unix socket to the inspect endpoint. The example sets <code>--name cube-book</code> while the prose says <code>postgres</code>, attributes foreground behavior to <code>-it</code>, and prints historical psql 9.6/server 13.2 versions. P98 continues the socket explanation and introduces the Docker SDK, but belongs to block R0098.
- The book's p93 TIP recommends *Docker in Action*, Chapter 2, for more on Docker containers and commands.
- *Build an Orchestrator in Go*, Chapter 3, PDF pp.98–105: six SDK operations and Figure 3.2; the Config fields/types; Docker/DockerResult structures; and the prose/listing mismatch where the prose says Docker has a ContainerId although Listing 3.7 does not print that field. P105 only introduces `Run`; Listing 3.9 begins on p106 and belongs to R0106.
- The book's p99 NOTE points readers to the older <code>github.com/docker/docker</code> Go package and its client documentation; this note preserves those book-era method names while pointing new code to current Docker/Moby references above.
- *Build an Orchestrator in Go*, Chapter 3, PDF pp.106–113: Listing 3.9 in full, including context, `ImagePull`, its reader and output; the `ContainerCreate` signature; Config/HostConfig mapping, including `NanoCPUs`, `PublishAllPorts`, and restart/removal flags; and pull/create/start/logs/stop/remove in Listings 3.10–3.14. These listings do not form one atomic API: start can fail after create, and log/remove operations can fail after a side effect. P114 begins Listing 3.15 and belongs to R0114.
- *Build an Orchestrator in Go*, Chapter 3, PDF pp.114–119: Listings 3.15–3.18, container create/stop helpers, sample run and output, the task/Docker/cluster summary, and the Part 2 Worker introduction. The printed field/function mismatches are recorded; p120 opens Chapter 4 and belongs to R0120.
- *Build an Orchestrator in Go*, Chapter 4, PDF pp.120–127: chapter goals; the worker as both machine and component; Figure 4.1 placement/load balancer, Figure 4.2 node failure, Figure 4.3 five worker components; `Task` and `Docker` structs; queue introduction. Records the prose mismatch that says Worker1 failure removes W3 while the diagram marks W1. P128 completes Listing 4.3 and opens the task DB discussion; assigned to R0128.
- *Build an Orchestrator in Go*, Chapter 4, PDF pp.128–135: completed Listing 4.3 and recorded exact `Worker` fields/types; FIFO queue with `Enqueue`/`Dequeue`/`Len`, in-memory `Db` map, unused `TaskCount`, and Listings 4.4–4.9 for stubs, StopTask, StartTask, AddTask, and state names. Recorded that StopTask sets `Completed` even when stop returns an error, plus the queue/map assumption used to infer desired state. P136 explains the states and opens the transition diagram; it belongs to R0136.
- *Build an Orchestrator in Go*, Chapter 4, PDF pp.136–143: Figure 4.4, Table 4.1, `stateTransitionMap`, and Listings 4.10–4.12. Records the mismatch between the diagram, table, and map; explains the RunTask steps, empty-queue result, type assertion, storing a new task before validation, and Scheduled/Completed dispatch branches. P144 begins the end-to-end demo and belongs to R0144.
- Chapter 4, PDF pp.144–147: end-to-end worker output, cleanup caveats, and summary; assigned to R0144.
- [Docker Engine SDK](https://docs.docker.com/reference/api/engine/sdk/) — Go SDK and running containers through the Engine API.
- [Moby Go client](https://pkg.go.dev/github.com/moby/moby/client) — current operations for pull/create/start/inspect/stop/remove and API client lifecycle.
- [Docker Engine API](https://docs.docker.com/reference/api/engine/) — API versioning and client/daemon compatibility.
- [Docker: Running containers](https://docs.docker.com/engine/containers/run/) — image references, resources, published ports, and health.
- [Docker CLI: <code>docker run</code>](https://docs.docker.com/reference/cli/docker/container/run/) — interactive, TTY, detached, and container creation/run options.
- [Docker: Protect the daemon socket](https://docs.docker.com/engine/security/protect-access/) — local socket access and protection for remote daemon connections.
- [Docker: Stop a container](https://docs.docker.com/reference/cli/docker/container/stop/) — termination signal and grace period.
- [Docker: Remove a container](https://docs.docker.com/reference/cli/docker/container/rm/) — containers and associated volumes.
- [Docker: Volumes](https://docs.docker.com/engine/storage/volumes/) — named and anonymous volume lifecycles.
- [Docker alternative container runtimes](https://docs.docker.com/engine/daemon/alternative-runtimes/) — Docker Engine/containerd/runc and integration of alternative runtimes through a containerd shim.
- [Moby module documentation](https://pkg.go.dev/github.com/moby/moby/v2) — the module deprecated with Docker Engine v29, current client/API modules, and migration guidance.
- [Docker: Restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) — responsibility for automatic container restarts.
- [Go context](https://go.dev/blog/context) — deadlines and cancellation across API boundaries.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) — interface ownership as design guidance, not language semantics.

This note uses Cube to teach the worker/runtime boundary. It does not build a production scheduler, manager high availability, service discovery, a load balancer, a registry-secret manager, or persistence; later chapters and focused notes cover those topics.


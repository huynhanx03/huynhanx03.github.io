---
title: "Tasks in an Orchestrator: Intent, State, and Ownership"
category: "Go"
tags: ["golang", "orchestrator", "state-machine", "containers", "system-design"]
description: "Follow a task from submission until a worker confirms its container is running, then separate data, intent, observations, and component ownership."
updated: 2026-11-27
translationKey: "go/orchestrator-model-tasks-and-state"
---

You submit a request to run an API named <code>report-api</code>. The screen immediately says “accepted,” but a few seconds later the task has not started: the manager still has to choose a worker, the worker has to call Docker, and the container may fail to start. If we put every milestone into one <code>State</code> field and treat the API response as the final outcome, the interface will report something the system has not confirmed.

This note follows one task through an orchestrator’s components. We will keep three questions separate: what the user wants, what the manager has requested, and what the worker/runtime has observed. That separation gives the state machine a clear meaning while keeping models as plain data.

## 1. Accepting a request does not mean the task is running

An API can accept and store a request before work begins. In HTTP, <code>202 Accepted</code> means the request was accepted for processing but processing has not finished; the response should tell the caller how to check its status. So if the manager returns <code>202</code> after storing a task, it cannot yet display the container as running.

We need to separate at least four milestones:

1. The manager validates and stores the request.
2. The scheduler chooses a suitable worker.
3. The worker receives the command and asks the runtime to create and start a container.
4. The worker observes the container in the required state and reports back.

A response at one milestone does not prove that the next ones happened. The note on [asynchronous APIs and background jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) explores progress-monitoring contracts; here we use the same boundary to read the state of a system with multiple components.

In Go, <code>http.Handler.ServeHTTP</code> writes the response and returns; after it returns, the handler must not keep using <code>ResponseWriter</code>. If a task continues in the background, store its ID/status so a component with its own lifecycle can continue the work, then let the client query status through an API. Do not keep a request’s <code>ResponseWriter</code> in a goroutine that outlives the handler.

## 2. A task, a job, and a cluster are different levels

An orchestrator addresses an operational problem that changed over time. Applications were once tied to physical machines and operating systems, and each team could also use its own deployment process. Virtual machines made it possible to pack several guest operating systems onto one physical machine, improving utilization and cost at the machine/OS layers. But applications remained tied to the guest OS inside each VM; running several copies of an application still generally required several VMs. Containers helped standardize how processes run on a host; an orchestrator added a shared place to deploy, scale, and manage them. Figure 1.1 shows applications tied directly to their own machines and operating systems; the chapter’s account then follows the move through virtualization and containers.

Figure 1.1 makes that fragmentation concrete: CRM runs on Dell/SUSE, a custom application on Compaq/Debian, financial software on IBM/Unix, and a DBMS on Supermicro/Red Hat. Each application has its own hardware needs, operating system, and deployment process. The database team receives updates on CD and uses custom scripts to install them on servers; Michelle downloads and updates the financial system herself. This is the book’s example of coordination and maintenance costs in a heterogeneous fleet, not a typical deployment process today.

In the timeline told by this chapter, virtualization grew during the early to mid-2000s. By the mid-2010s, Docker had brought containers to a wider audience; Docker did not invent the idea of containers. The book cites a container history that traces the concept back to 1979; that is the cited historical origin, not a claim that Docker existed then. Kubernetes appeared in the same period as a container orchestration system. This is the historical context presented in the book; the model’s central point is the shift from separate deployments on individual machines to managing workloads across a fleet.

Table 1.1 condenses the benefit of a standardized fleet into three changes: from many hardware vendors to one vendor or cloud provider, from many operating systems to one shared OS, and from runtime requirements imposed by each vendor to applications built to container/orchestration standards. The chapter’s example says Michelle’s financial system was certified by its vendor only for AIX, so the company needed IBM RISC machines; Debian was unsupported. Standardization reduces differences among fleets and deployment processes, while application support contracts still matter.

In this chapter, an <em>orchestrator</em> is a system that automates container deployment, scaling, and lifecycle management. The book compares its scheduler to a CPU scheduler, but their targets differ: an operating-system scheduler allocates CPU time to processes, while an orchestrator scheduler chooses a machine for a task/container. Containers are a common workload, not the only one; the book’s Nomad example also includes Java, command, and QEMU VM runner workloads alongside Docker. These are workload types in the book’s example, not a promise that every version or orchestrator supports them.

The preface gives one historical example: Ganeti managed virtual-machine clusters before Google’s internal systems moved toward Borg. This is the author’s account of one environment, not a required path for every organization. It reminds us that an orchestrator manages workload lifecycles across a pool of machines; depending on the system, a workload may be a VM or a container.

In the book’s model, a <em>task</em> is the smallest unit of work and typically runs in a container. A task might be one instance of a reverse proxy, an API server, or a long-running process. It needs an ID, an image, and requirements such as CPU, memory, disk space, and a policy for handling process exits.

A <em>job</em> groups tasks into a larger unit of work. A job could combine an API server and reverse proxy, specify replica counts and deployment regions, and say whether the work continues or completes. The book uses this general meaning; it is not limited to Kubernetes’ <code>Job</code> resource, a workload type that runs to completion. The chapter also relates its broad job concept to Kubernetes resources such as <code>Deployment</code>, <code>ReplicaSet</code>, <code>StatefulSet</code>, <code>DaemonSet</code>, and <code>Job</code> as concrete ways to represent workloads. Read this as the book’s conceptual comparison, not a claim that those resources share one API or semantics. The book’s implementation deliberately narrows its scope to individual tasks.

A <em>cluster</em> groups the machines and manager/worker components that operate tasks. The book notes that a cluster can run on one physical or virtual machine; multi-machine systems commonly start with a few machines and may grow from around five to thousands or more. This is the book’s description of scale, not a required threshold for calling a group of machines a cluster. Whatever its size, the word “cluster” alone does not promise manager redundancy or tolerance of every failure; high availability and scalability depend on the design of its components.

## 3. Follow a request from the user to the runtime

The main path looks like this:

~~~text
User
  │ submits a request and asks for status
  ▼
Manager API ──► Manager service ──► Scheduler
                    │                   │ selects a worker
                    ▼                   ▼
               Manager store      Worker API × N
                                   ├──► Local store × N
                                   ├──► Docker Engine ──► container/task
                                   └──► Manager reports observed state
~~~

Users may go through a CLI, web UI, or another client; those interfaces send requests to the Manager API. In Cube, the CLI starts the manager/worker, sends task start/stop commands, queries task status, and shows worker information. The manager is the primary entry point: it accepts requests, stores tasks, calls the scheduler, directs commands to workers, and returns status. It also collects task count, CPU load, and available memory/disk from workers for scheduling decisions. A worker has an internal API through which the manager assigns tasks and collects metrics. The worker is responsible for tasks on its machine; a runtime such as Docker creates and runs containers. Both manager and worker may store task information: the manager keeps the cluster-level view, while a worker keeps data for its own scope. The two storage boxes in the diagram should not be read as replicas that are always synchronized.

Figure 1.4 draws the chapter’s minimal mental model: the manager connects to a scheduler and manager storage, then sends requests through APIs to workers; each worker has local storage and manages the tasks on its machine. The diagram shows roles and coordination paths; it does not specify network protocols, consistency guarantees between the stores, or a complete production architecture.

Figure 2.1 redraws this flow as the code skeleton begins: users call the Manager API; the manager stores system-wide tasks, maintains the worker list and metrics, then uses the scheduler’s <em>feasibility</em>, <em>scoring</em>, and <em>picking</em> phases to choose placement. The manager sends tasks through the Worker API and retrieves metrics; each worker keeps data for tasks on its own machine. The figure connects responsibilities to the packages about to be created, but the two stores remain separate scopes, not replicas guaranteed to stay synchronized.

The systems in the book use similar responsibilities but name and combine their components differently. The table summarizes the chapter’s diagrams; it describes the book’s edition, not a guarantee about each product’s current architecture.

| System | Role names in the book | What its diagram emphasizes |
| --- | --- | --- |
| Google Borg | Manager: <code>BorgMaster</code>; worker: <code>Borglet</code>. | Figure 1.5 shows a cell with multiple BorgMasters, a separate scheduler, a Paxos-backed persistent store, read/UI and link shards. Operators enter through a config file/ <code>borgcfg</code> or command-line tools; browsers use the read/UI path. Borglets run tasks in containers. This is Borg’s reference architecture, not a list of components Cube needs. |
| Apache Mesos | Manager: <code>master</code>; worker: <code>agent</code>. | Figure 1.6 shows frameworks such as Hadoop and MPI with their own schedulers. A scheduler registers with the master, receives resource offers, and uses an executor on an agent to run tasks. The diagram also shows an active master, standby masters, and a ZooKeeper quorum; an agent can run executors for multiple frameworks. |
| Kubernetes | Manager equivalent: the <code>control plane</code>; worker on a node: <code>kubelet</code>. | Figure 1.7 separates the control plane from worker nodes. The book describes jobs/tasks through Kubernetes API objects; its diagram labels the API server, controller manager, scheduler, etcd, optional cloud controller manager, plus kubelet and kube-proxy on each node. These names help identify responsibilities; they are not the same as Cube’s API or state machine. |
| HashiCorp Nomad | Manager: <code>server</code>; worker: <code>client</code>. | Figure 1.8 shows leader/follower servers, replication and forwarding between servers, and clients in data centers calling servers over RPC. The book also uses scheduler, job, task, and cluster. |

Cube borrows the manager, worker, scheduler, and CLI outline, but the book explicitly says its design is simpler and less resilient than Borg, Kubernetes, or Nomad. Figure 1.9 is an image-only page at p50; its caption is on p51 and its explanation continues on p52 before the tools section begins. The manager API accepts requests to submit or stop jobs and query job/worker status; the manager stores jobs, maintains worker inventory and metrics, then uses the scheduler to choose placement. The manager sends tasks through a worker API and retrieves measurements; the worker keeps local tasks, calls its runtime, and exposes metrics. The <em>feasibility</em>, <em>scoring</em>, and <em>picking</em> boxes are the three scheduler phases explained in §9. The figure uses “job” in API/storage labels, while the book’s Cube implementation focuses on tasks as the managed unit; this is a difference between the mental model and code scope, not two names for one object. Figure 1.9 clarifies the diagram, but does not make Cube redundant or production-ready; §16 explains those limits.

## 4. A task is a request; a container is one execution

A task describes work the user wants the system to maintain. A container is a specific runtime object on a worker. A task may have no container yet because it is waiting to be scheduled; after a failure and retry, the same logical task may have several container IDs across attempts.

A container is not a virtual machine either. Figure 1.2 shows that each VM has its own guest OS, kernel, network stack, and virtualized resources above the hypervisor and physical machine. Figure 1.3 shows a different stack: applications and libraries sit inside containers, above the container engine, host operating system, and physical machine. A container does not bring a second guest OS/kernel: its processes still rely on the host kernel, while namespaces provide isolated views and cgroups can limit or account for resources. Figure 1.3 describes an application as having the “impression” that it is alone and can see the operating system’s resources; this is an isolated view, not a promise of unlimited access to the host. What a container can see and use still depends on namespaces, cgroups, and runtime configuration. Depending on its configuration, a container can have its own network namespace and CPU/memory constraints. Sharing a kernel does not mean there is no network isolation or resource control. Because a network namespace also isolates sockets and port numbers, several containers can listen on TCP port 80 inside their own namespaces. To reach a service from the host or outside it, publish an explicit mapping such as <code>-p 8080:80</code> (host port 8080 to container port 80). When publishing several containers, choose suitable host ports or addresses. If access should stay local to the host, bind to <code>127.0.0.1</code>; Docker may publish on all host addresses when no address is specified. Docker also warns that Engine releases older than 28.0.0 may allow hosts on the same Layer 2 segment to reach ports published to localhost, so check the runtime version and actual configuration. See the notes on [namespaces and cgroups](/en/notes/operating-system/container-namespaces-cgroups/), [runtime limits in containers](/en/notes/go/runtime-limits-in-containers/), [Linux network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html), and [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/).

Because the two objects have different lifecycles, store the task ID and container ID separately. If we store only the image or a readable name, the manager cannot reliably distinguish the user’s request from the current execution on a particular worker.

## 5. The book’s five-state task machine

The book sketches the task lifecycle with five states. This is a shared vocabulary for the components, not a requirement that every production API expose exactly these states.

| State | Meaning in the model | Suitable evidence |
| --- | --- | --- |
| <code>Pending</code> | The request is in the system and waiting to be scheduled. | The manager stored the task; no worker is confirmed. |
| <code>Scheduled</code> | The manager chose a worker and is sending work to it, or the worker is starting it. | A worker is assigned; this does not yet prove a process is running. |
| <code>Running</code> | The worker/runtime successfully started the task. | The worker or runtime reports a container running at the observation time. |
| <code>Completed</code> | The task finished successfully or the user requested a stop, which the book combines. | There is a completion result or a stop confirmation. |
| <code>Failed</code> | Scheduling is impossible in the minimal model, or the task stopped unexpectedly. | There is a failure reason and a component that observed it. |

Figure 2.2 makes the branches explicit: <code>Pending</code> is checked for schedulability; if it cannot be scheduled, it moves to <code>Failed</code>, otherwise to <code>Scheduled</code>. The system then checks whether the task starts successfully; failure leads to <code>Failed</code>, success to <code>Running</code>. Finally, a successful stop leads to <code>Completed</code>; an unsuccessful stop leads to <code>Failed</code>. The diagram shows no retry loop and defines no restart policy; it is a minimal lifecycle vocabulary, not a production state-machine contract.

The typical path is <code>Pending → Scheduled → Running → Completed</code>. If the task cannot run or the process fails, it may end in <code>Failed</code>. In Chapter 1’s responsibility list, the worker must attempt to restart a failed task; that statement alone does not define the attempt limit, backoff, or stopping condition. A task still needs an explicit restart policy. If we need to inspect individual attempts, one terminal state alone is not enough: we also need to record attempts and retry outcomes.
There is a small difference between the two chapters worth keeping visible: Chapter 2 combines normal completion and a user-requested stop under <code>Completed</code>, while Chapter 4 describes <code>Completed</code> as normal completion. The book’s enum is therefore a learning model, not yet a consistent product contract. A real API should distinguish <code>Succeeded</code> from <code>Stopped</code>/<code>Cancelled</code> when users need to know why a task ended.

An actual API may distinguish <code>Succeeded</code>, <code>Stopped</code>, <code>Cancelled</code>, <code>Starting</code>, <code>Stopping</code>, <code>Unschedulable</code>, or <code>Unknown</code>. Add a state only when it helps users or services distinguish a meaningful outcome; each new state creates more transitions, storage, and compatibility to manage.

## 6. Desired and observed state answer different questions

<em>Desired state</em> answers, “What state does the user or controller want the task to be in?” <em>Observed state</em> answers, “What did the worker/runtime report most recently?” These values can differ for a period of time during normal operation.

For example, the user has just asked to stop a task. The manager stores the desired state as <code>Stopped</code> and sends a command to the worker. While the network is slow or the container is handling its termination signal, the container may still be running. The manager should report <code>Stopping</code> or “awaiting confirmation,” not say it has stopped.

Conversely, the user wants the task to keep running but the worker observes that its container exited. Desired state remains <code>Running</code>; observed state is <code>Failed</code> or <code>Exited</code>; a controller may apply a restart policy. The manager’s status should therefore include an observation time and source. A stale <code>Running</code> value does not prove that the runtime is still running after the worker loses contact.

Separating these dimensions does not require starting with a complex distributed system. It simply prevents one variable from carrying several meanings at once.

## 7. Models hold data; a service decides transitions

### A skeleton is a frame for thinking, not a final design

Part 1 follows a deliberate sequence: Chapter 1 builds a mental model from the components; Chapter 2 turns that model into a code skeleton; Chapter 3 expands <code>Task</code> into data concrete enough for the exercise. Each step adds detail after the previous responsibilities are clear. The author uses the work on <code>Task</code> to illustrate the process the book will follow for the rest of Cube.

Chapter 2 starts by turning the Chapter 1 diagram into skeleton code. The book compares this to framing a house: the major components and boundaries come first, while details are added later. The frame can change as we learn more about the implementation; it makes the design concrete without requiring every decision up front.

The book’s initial example puts <code>main.go</code> at the root, then creates <code>manager</code>, <code>node</code>, <code>scheduler</code>, <code>task</code>, and <code>worker</code> packages, each with a Go file. Manager, worker, and scheduler are the obvious components in the diagram, but task is the data foundation all three process. That is why the chapter starts with task. This is the Cube exercise’s file layout, not a required directory structure for every Go application.

### The book’s Task holds both the request and runtime details

Across Chapter 2’s listings, the book gradually builds a <code>Task</code> struct. The first version has an ID, a readable name, and state; later versions add the fields a worker needs to run a Docker container, its resource needs, network ports, restart policy, and execution times.

| Field group in the book’s struct | Fields and types in the final listing | Meaning |
| --- | --- | --- |
| Identity and lifecycle | <code>ID uuid.UUID</code>, <code>Name string</code>, <code>State State</code> | UUID identifies the task; Name is easier for operators to read in logs/CLI; State uses the book-defined <code>State</code> type. Listing 2.1 uses <code>type State int</code> and <code>iota</code> to name the five values instead of scattering integers through the code. |
| Image and runtime object | <code>Image string</code>, <code>ContainerID string</code> | Image is the Docker image requested by the user; ContainerID identifies the specific container created by the runtime. A task can outlive an old container or be retried, so the two IDs are not interchangeable. |
| Resources | <code>CPU float64</code>, <code>Memory int64</code>, <code>Disk int64</code> | Describe the resource needs the scheduler should consider. Listing 2.3 uses <code>int</code> for memory/disk; the final listing changes them to <code>int64</code> and adds CPU. |
| Networking and restart | <code>ExposedPorts nat.PortSet</code>, <code>PortBindings map[string]string</code>, <code>RestartPolicy string</code> | These fields are Docker-specific in the exercise. The book says they help the machine allocate the right ports and make the task available on the network; the restart policy says what to do after an unexpected stop. In an implementation, preserve the distinction in §4: declaring a port alone does not publish it on the host; external access needs port publishing/binding. |
| Time | <code>StartTime time.Time</code>, <code>FinishTime time.Time</code> | Record when a task starts/finishes; the book says they are not required to run a task but help display it in the CLI. |

A UUID is 128 bits long. The book says the chance of a duplicate is extremely low in practice, but not impossible; it is a probabilistically unique identifier, not mathematical proof that collisions cannot occur. A task record should keep its stable ID, while <code>ContainerID</code> describes a particular runtime object.

The book puts all these fields in one struct. The table records the scope of its listing; the <code>TaskSpec</code>/<code>TaskStatus</code> example below is split into two groups to clarify request versus observation and is not the book’s verbatim struct.

~~~go
package task

import "time"

type DesiredState string
type ObservedState string

type TaskSpec struct {
	ID            string
	Name          string
	Image         string
	CPUCores      float64
	MemoryBytes   int64
	DiskBytes     int64
	ExposedPorts  []string
	PortBindings  map[string]string
	RestartPolicy string
}

type TaskStatus struct {
	Desired       DesiredState
	Observed      ObservedState
	WorkerID      string
	ContainerID   string
	Attempt       int
	StartedAt     time.Time
	FinishedAt    time.Time
	ObservedAt    time.Time
	LastError     string
}
~~~

This is a data sketch that makes the boundary visible, not a complete storage or API contract. <code>TaskSpec</code> describes the request; <code>TaskStatus</code> records intent and observation. These structs do not validate an image, select a worker, or change state. Those rules belong in the orchestrator service/use case; a worker adapter calls Docker and translates its result into a form the service understands.

For the book’s minimal model, one <code>State</code> field on a task may be enough. But then the documentation and API must state whether it means desired state, manager-recorded state, or an observed runtime state. The more components share a value, the more costly that ambiguity becomes.

## 8. A command requesting a transition differs from an event that occurred

Chapter 2 introduces <code>TaskEvent</code> with an ID, target state, timestamp, and task; the system uses it to trigger a transition. In the book’s skeleton, the timestamp records when the event was requested. It does not prove that a worker received the command or the runtime changed state. The event is an internal Cube object; users do not interact with it directly.

Listing 2.5 uses these four fields:

| Field | Type in the book | Meaning in the skeleton |
| --- | --- | --- |
| <code>ID</code> | <code>uuid.UUID</code> | Identifies the event. |
| <code>State</code> | <code>State</code> | The state the task is requested to enter. |
| <code>Timestamp</code> | <code>time.Time</code> | When the transition request was created. |
| <code>Task</code> | <code>Task</code> | The task affected by the event. |

The name <code>TaskEvent</code> does not make its timestamp a completion time. To record an outcome, the worker/runtime must send separate evidence; otherwise the event tells us only that a transition was requested.

When designing a clear API, distinguish a <em>command</em> from an <em>event</em>. <code>StopTask</code> is a command: the user requests a stop. <code>ContainerStopped</code> is an event: the worker/runtime confirms that the process stopped. A command can be rejected or time out; we should not record it as if stopping had succeeded.

We do not need to implement event sourcing just because the book uses a <code>TaskEvent</code> struct. A current status plus a bounded event log is often enough to answer “who requested what, when, what did the worker report, and which attempt failed?” Choose the data structure to answer the operational questions and retention policy we actually have.

## 9. The scheduler filters workers, scores them, then picks

The book compares an orchestrator scheduler to a CPU scheduler: both choose where execution happens, but one chooses a machine for a task/container while the other allocates CPU time to a process. The chapter names Borg’s E-PVM scheduler as an example that scores nodes using several variables and selects the best-scoring one; this illustrates one decision approach, not the only algorithm.

Cube’s scheduler has three phases in this order:

1. **Feasibility:** remove workers that fail hard requirements, such as not having enough memory or disk.
2. **Scoring:** score the remaining workers according to a policy, such as spreading load or packing tasks onto fewer machines.
3. **Picking:** select the candidate whose score best matches the defined rule.

The book uses a car-buying example to make the phases concrete: feasibility removes cars over a $10,000 budget; scoring compares the remaining cars on fuel efficiency, color, or safety; picking then selects the highest or lowest score, depending on the scoring convention. A score is meaningful only when the policy defines its criteria and direction.

The book places these three phases behind a <code>Scheduler</code> interface. Listing 2.10 on p83 declares three methods: <code>SelectCandidateNodes</code>, <code>Score</code>, and <code>Pick</code>, but accepts no input and returns no result. This sketch names the behaviors; it does not show how candidates, scores, or the selected worker get back to the Manager. The “Interfaces in Go” callout on p81 describes an interface as a behavior contract: any type that provides the required methods can be used where that interface is expected. Go satisfaction is implicit; see the [note on interfaces](/en/notes/go/interfaces/). The manager can use the same contract whether the policy is round-robin or resource-based scoring. An interface allows the policy to change without changing the manager’s orchestration flow; it does not make the scheduler smarter, guarantee a policy is correct, or validate its choice.

Round-robin only rotates through workers; without a resource check, it can assign a task to a machine that cannot meet its requirements. Conversely, a more sophisticated scheduler cannot choose correctly if its worker metrics are stale. The manager needs to know when a measurement was collected and should reserve the resources it just assigned. If two requests read the same snapshot and both allocate all of the same apparent free capacity, total tasks can exceed capacity even though each separate choice looked valid.

The book also contrasts two placement goals that can call for different policies: fill one worker with tasks instead of spreading a task to each of several workers, or distribute tasks across the pool to reduce the risk that part of the available resources becomes scarce. Neither choice is always best; the scoring criteria should reflect the workload’s goal and capacity limits.

Having no feasible worker does not always mean the task configuration is invalid. Load may be temporary; the user may have requested more memory than any node has; or the image or placement constraint may be invalid. An API should preserve the reason so operators can distinguish “waiting for resources” from “request cannot be satisfied.”

## 10. A worker runs tasks; a node describes a machine

A worker is software that receives commands from the manager, calls a runtime to run tasks, keeps local status, and provides metrics. Listing 2.6 shows its data scope:

| Field | Type in the book | Role |
| --- | --- | --- |
| <code>Name</code> | <code>string</code> | Worker name. |
| <code>Queue</code> | <code>queue.Queue</code> | Work received from the manager; the book uses a FIFO queue from <code>golang-collections</code>. |
| <code>Db</code> | <code>map[uuid.UUID]*task.Task</code> | Tasks managed locally by this worker, keyed by UUID. This is an in-memory map in the skeleton, not durable storage. |
| <code>TaskCount</code> | <code>int</code> | A convenient count of tasks held by the worker. |

In Chapter 1’s mental model, the manager accepts start/stop requests, chooses a worker, dispatches work, and tracks tasks; a worker runs Docker containers, receives manager work, keeps local task status, and exposes health/resource metrics for periodic manager polling. If a task fails, the worker attempts to restart it; the book does not set a retry count, backoff, or stopping condition, so that statement is not a complete restart policy. Cube’s implementation is even more limited here: Listing 2.7 sketches methods but does not yet perform those actions.

The queue in the skeleton lets a worker process commands in FIFO order; ordering inside one queue does not define cluster-wide order or priority among tasks. The methods <code>RunTask</code>, <code>StartTask</code>, <code>StopTask</code>, and <code>CollectStats</code> sketch, respectively, state-based start/stop orchestration, starting, stopping, and periodic metric collection. Listing 2.7 only prints reminders, however; it does not call a runtime, update the map, or collect metrics. A node describes a machine in the cluster: name, address, core count, total and allocated memory/disk, role, and task count. In Cube, the manager host can also be represented as a node; a node is machine capacity, while Manager/Worker are software roles.

Separating the two concepts answers different questions: “Which component executes the task?” and “What capacity does the machine have?” A machine may run several worker processes in the book’s learning setup; another environment may package the worker differently. The manager schedules against nodes and resources, while the worker operates on local tasks/containers.

Listing 2.11 represents a <code>Node</code> with these fields:

| Field | Type in the book | Meaning |
| --- | --- | --- |
| <code>Name</code> | <code>string</code> | Node identifier. |
| <code>Ip</code> | <code>string</code> | Address the manager uses to send tasks to the node. |
| <code>Cores</code> | <code>int</code> | Machine core count; the listing has no allocated-core field. |
| <code>Memory</code> / <code>Disk</code> | <code>int</code> | Maximum capacity available for tasks on the machine. |
| <code>MemoryAllocated</code> / <code>DiskAllocated</code> | <code>int</code> | Memory/disk already assigned to tasks. |
| <code>Role</code> | <code>string</code> | Node role, such as <code>worker</code>. |
| <code>TaskCount</code> | <code>int</code> | Number of tasks associated with the node. |

These fields give the manager data for capacity checks; by themselves they do not explain how actual use is measured, allocations are updated atomically, or two scheduling decisions are prevented from consuming the same capacity.

A worker knows about tasks it manages but need not know the whole cluster. The manager has the wider view: worker inventory, resource measurements, and task assignments. This separation explains why a worker can keep running its assigned tasks while the manager is unavailable, even though the cluster cannot accept new requests at that time.

## 11. The manager stores a plan and evidence of observations

The manager needs to store tasks so it can answer queries, choose workers, and coordinate starts/stops. A worker also keeps task data for local execution and reporting. In the book’s model, the two sides have their own stores; its implementation chooses BoltDB, an embedded key/value store, to avoid running a database server or sending each local read/write over the network. In the skeleton, the author also uses in-memory maps and queues to outline the structure before adding behavior. The fields in Listing 2.8 show the manager’s cluster-wide view:

| Field | Type in the book | Role |
| --- | --- | --- |
| <code>Pending</code> | <code>queue.Queue</code> | FIFO queue of newly submitted tasks waiting for processing. |
| <code>TaskDb</code> | <code>map[string][]*task.Task</code> | In-memory map containing tasks. The listing uses slices as values; the skeleton does not define key or persistence policy. |
| <code>EventDb</code> | <code>map[string][]*task.TaskEvent</code> | In-memory map containing task events, also with slices as values. |
| <code>Workers</code> | <code>[]string</code> | Names of workers in the cluster. |
| <code>WorkerTaskMap</code> | <code>map[string][]uuid.UUID</code> | Maps a worker to the UUIDs of tasks assigned to it. |
| <code>TaskWorkerMap</code> | <code>map[uuid.UUID]string</code> | Reverse mapping from task UUID to worker name. |

The names <code>TaskDb</code> and <code>EventDb</code> do not mean the data is on disk: these are Go maps in memory. Nor do they define consistency with a worker’s local map. When a task is assigned, the manager must coordinate updates to both mappings; a failure in between may leave one side recording an assignment while the other does not.

The manager may keep a queue of pending tasks, known tasks/events, a worker list, tasks grouped by worker, and a task-to-worker mapping; its skeleton methods <code>SelectWorker</code>, <code>UpdateTasks</code>, and <code>SendWork</code> point to those responsibilities. <code>SelectWorker</code> compares task requirements with worker resources; <code>UpdateTasks</code> will eventually call <code>CollectStats</code>; and <code>SendWork</code> sends work to a worker. The worker keeps its queue and records for local tasks. The two records do not synchronize themselves just because they contain the same task ID. The manager may store “assigned to worker B” while the worker has not received the command. The worker may have created a container while its response was lost on the network. Each update therefore needs a time, version/attempt, or correlation ID that lets us compare records; the worker needs a way to check runtime status instead of repeating an old cache value.

The skeleton leaves manager/worker methods printing reminders instead of performing the real work. In Listings 2.12–2.15, the sample installs the queue, UUID, and Docker networking packages, initializes Task, TaskEvent, Worker, Manager, and Node, prints them, and calls each method. Its output shows that the structs can be wired into a program and that the placeholder methods are called; state remains at its zero value, maps are empty, TaskCount is 0, and the methods only print messages. This is a wiring smoke test, not a check of state transitions, scheduling, Docker, persistence, or synchronization.

There is a mismatch to preserve when reading the claim that the program “compiles and runs.” Listing 2.8 declares <code>TaskDb</code> as <code>map[string][]*task.Task</code> and <code>EventDb</code> as <code>map[string][]*task.TaskEvent</code>, but Listing 2.14 initializes <code>map[string][]task.Task</code> and <code>map[string][]task.TaskEvent</code>—slices of values rather than pointers. These are different Go types, so the two map values in Listing 2.14 cannot be assigned to fields declared as in Listing 2.8. The program as printed in the PDF would not compile if those declarations are exact. The PDF and accompanying source code may differ by version, or the listing may contain an error; check the source before assuming Listing 2.15’s output can be reproduced. This note does not run the example.

## 12. Follow report-api-42 through one run

Suppose the task needs one CPU core and 2 GiB of memory, using image <code>registry.example/report-api@sha256:abc…</code>. Worker A has 0.5 core and 1 GiB free; Worker B has 2 cores and 3 GiB free; Worker C has 2 cores but only 1 GiB free. We want the task to run continuously and restart after a failure.

| Milestone | Desired | Observed | What happened and the evidence |
| --- | --- | --- | --- |
| User submits request | <code>Running</code> | <code>Pending</code> | The manager validates input, creates ID <code>report-api-42</code>, and stores the request; the API can return the task ID and a progress URL. |
| Scheduler filters candidates | <code>Running</code> | <code>Pending</code> | A lacks CPU/RAM, C lacks RAM; B is feasible. |
| Manager assigns worker B | <code>Running</code> | <code>Scheduled</code> | The manager records the assignment/reservation and sends a command with task ID and attempt. |
| Worker calls Docker | <code>Running</code> | <code>Starting</code> or <code>Scheduled</code> | The runtime creates a container ID; successful creation does not prove that the process has started. |
| Worker confirms runtime | <code>Running</code> | <code>Running</code> | The worker inspects the runtime or receives enough runtime confirmation to record that the container is running at that time. |
| Process exits with code 1 | <code>Running</code> | <code>Failed</code> for this attempt | The worker records the exit/error. If the restart policy allows it, a new attempt starts; the logical task is still desired to run. |
| New attempt is confirmed | <code>Running</code> | <code>Running</code> | The worker records the next attempt and a new container ID. |

If the manager returns <code>202 Accepted</code> in the first row, that response only describes a request accepted for processing. If the worker responds “task received” in the third row, that still does not prove the runtime is running. Each row needs its own observation source.

## 13. A retry is a new attempt within the same logical request

A retry policy answers, “If this execution fails, when and how often should we try again, and under which conditions?” It does not erase the original failure. Record the error, attempt, time, container ID, and result of each attempt so operators can see how often the task restarted.

We must also distinguish the orchestrator’s retry policy from Docker’s restart policy. If both the manager/worker and Docker daemon retry independently, they may restart processes in a way the team did not intend. Decide which controller owns retries, or document precisely how the two mechanisms cooperate. See [Docker’s restart-policy documentation](https://docs.docker.com/engine/containers/start-containers-automatically/).

These policies have different scopes: Docker controls container restarts on the daemon; the orchestrator may also decide to reassign a task after a worker is lost. Docker advises against combining its restart policy with another process manager because two restart mechanisms can compete. Choose an owner for each failure class and document what happens when the worker, daemon, or manager restarts.

Once the retry limit is exhausted, observed state may be <code>Failed</code> while desired state is still <code>Running</code>. The service must decide whether to keep trying, ask for operator intervention, or mark the task terminal. It should not silently erase desired state because one attempt failed.

## 14. A stop request is not confirmation that a task stopped

The user sends a stop command for <code>report-api-42</code>. The manager records desired state as <code>Stopped</code> and sends a command to worker B. The worker asks Docker to stop the container; the runtime may signal the process, wait for a period, and only then force it to stop. During that period, the task may still be running.

The book combines “finished successfully” and “stopped by the user” under <code>Completed</code>. A product often needs to distinguish <code>Succeeded</code> from <code>Stopped</code>/<code>Cancelled</code>, because a user-requested stop differs from work that completed by itself. Whichever names we choose, update the terminal status only after the worker confirms it. If the request to the worker times out, the result is unknown; inspect/query again before reporting “stopped.”

Stopping should also be idempotent: sending the same request again should not create another task or move state backward. The API needs a stable task identity and a clear policy for repeated commands.

## 15. Restarting the manager does not prove the container stopped

In the book’s Cube model, there is one manager but there may be many workers. If the manager stops, workers continue the tasks already assigned to them; the cluster temporarily cannot accept new tasks. Workers have a narrow scope, while the manager owns cluster-wide state. Multiple managers introduce questions outside the book’s scope: which one is the leader, how is state replicated, and how are conflicting copies resolved?

When the manager restarts, a stored <code>Running</code> value is the last state it knew, not a new measurement. The manager needs to ask the worker or Docker about the stored container ID and compare desired state with the runtime’s new observation. If the worker does not respond, state should be unknown/stale, not inferred as “stopped” or “still running.”

That is why the question “Does saved state prove the container is running?” has the answer **no**. It proves that the manager once stored that belief. To claim the current state, we need a fresh observation from an authoritative source and its observation time.

## 16. Cube is a learning model, not a production guarantee

The book deliberately keeps the project small so readers can learn by building a focused orchestrator instead of tracing millions of lines of Kubernetes, Mesos, or Nomad code. At the time of writing, the author estimates Kubernetes at more than 2 million lines and Mesos and Nomad at just over 700,000; these are edition-era figures, not current repository measurements. The goal is a system of fewer than 3,000 lines that can start, stop, and interact with tasks; the author describes it as functional but not production-ready, and not a replacement for those systems. Within that model, tasks run with Docker, there is one manager, and there can be multiple workers. It does not implement manager consensus/distributed coordination, service discovery, high availability, load balancing, or complete security. Those are boundaries of the exercise so readers can learn the core components; they are not advice to ignore these topics in a production system. The book also notes that design and implementation choices affect whether a deployment can meet its high-availability and scalability needs. The name Cube refers to the Borg’s cube-shaped spaceship in <em>Star Trek: The Next Generation</em>; this is a naming anecdote, not a technical component.

### Intended readers and the book’s path

The book is aimed at DevOps and SRE practitioners, operators, and software engineers who deploy or manage applications. Its goal is to show what happens inside an orchestrator so readers can understand component responsibilities and diagnose workloads that do not run as expected, instead of treating the system as a “black box.”

The path moves from a mental model to a runnable program: first, the book builds the mental model, skeleton, and task; next, it adds the worker, worker API, and metrics; the third part adds the manager, API, and failure recovery; the fourth completes the scheduler and refactors storage; and the final part builds a CLI. The path spans 13 chapters. It is the book’s teaching sequence, not a checklist of everything a production orchestrator needs.

Availability is the amount of time a system is ready for its intended users. The book names three ways to increase high availability (HA): remove single points of failure through redundancy, detect and recover from failures automatically, and isolate failures so one incident does not take down the whole system. With multiple instances of an API, an orchestrator can detect a failed instance and attempt recovery while other instances continue serving; the book qualifies this with exceptions. Replicas spread across multiple workers help distribute a workload across machines, but replica count alone does not guarantee HA if shared dependencies remain a single point of failure.

Application HA and high availability of the orchestrator itself are separate questions. The book says production orchestrators commonly have multiple worker nodes; it uses Borg’s tens of thousands of workers as an example of scale. Cube makes it easy to run multiple workers but has only one manager. This follows from their different scopes: a worker tracks the tasks assigned to its own machine; if worker 2 fails, worker 1 does not know worker 2 exists. The manager has the cluster-wide view: the worker inventory, capacity and resource use, and the state of user-submitted tasks.

So when Cube’s manager stops, workers continue their assigned tasks, but the cluster cannot accept new tasks or schedule more until the manager returns. Multiple managers force three questions: who coordinates (one leader or any manager), how state changes are replicated, and what to do when copies diverge. These lead to consensus in distributed systems. The book leaves consensus outside the exercise because understanding a basic orchestrator does not require implementing it; that does not mean a production system can ignore it.

Load balancing distributes requests to help an application stay available, reliable, and responsive. The book names NGINX, HAProxy, and AWS load balancers as examples, including Classic Load Balancer, Network Load Balancer, and Application Load Balancer. These are examples listed in the book, not current product recommendations. A request path can have two layers: a public-facing load balancer chooses a node to receive the request; then, in the book’s example, a load balancer on that node works with service discovery to find a task that can handle it. This is an illustrative arrangement, not a required topology for every system.

Node selection can be as simple as round robin: the load balancer keeps a node list and a pointer, then advances to the next node for each request. Or it can choose according to a condition such as available resources or current connection count. Because these layers and policies can be combined in different ways, load balancing can become complex quickly. It is an important tool for highly available production systems, but not a foundational component every orchestrator must contain. A scheduler decides which worker runs a task; a load balancer decides where a request goes.

The book does not implement complete security. Instead, it leaves questions that must be answered before production: who can authenticate to submit manager commands, what they are authorized to do, how workers verify the manager, whether manager–worker traffic needs encryption, and how the system audits who performed each action. Adding login to an API does not by itself provide authorization, mutual authentication, or an audit trail.

The preface describes the core flow in a few steps: accept a request to run an application, choose a machine in the node pool, ask that machine to start the application, and manage its lifecycle. Service discovery, DNS, consensus, and load balancing still matter in real systems, but the book treats them as supporting concerns outside this small learning model.

For more on service discovery, see [local name resolution and service discovery](/en/notes/network/local-name-resolution-and-service-discovery/). The note on [authentication, authorization, and tenant boundaries in Go APIs](/en/notes/go/api-authentication-authorization-and-tenants/) covers one part of the security boundary; it is not a complete threat model for an orchestrator. This note records what Cube leaves out without implying that those mechanisms have been implemented.

### Tools chosen to keep the exercise small

The book limits its libraries so readers can focus on how an orchestrator works. Each tool has a specific role; this list describes the book’s implementation, not a required stack for every project.

| Tool | Role in the exercise | Why the book chooses it |
| --- | --- | --- |
| Go | Implements the manager, workers, and the other components. | Kubernetes and Nomad are also written in Go; the book considers Go relatively lightweight and quick to learn. The author says the listings compile and run, and does not require a particular IDE. |
| chi | Routes HTTP requests to handlers. | It is a lightweight router; handlers remain plain Go, without a large web framework. |
| Docker SDK | Lets a worker ask Docker to run a container. | The learning version supports Docker containers even though a general orchestrator could run executables or Java JARs. This narrower scope makes the exercise easier to complete. |
| BoltDB | Stores key/value data for the manager and workers. | It is an embedded database, so each process does not need a database server or network calls to read and write its local data. The book chooses it for simple, fast access in a small model. |
| goprocinfo | Collects worker metrics. | The library abstracts some of the details of reading system information from Linux’s <code>/proc</code> filesystem. |
| Linux | The environment where the program is compiled and run. | You can write the code on another operating system, but the program in the book must run on Linux. A laptop, desktop, or Raspberry Pi with enough memory and disk for the source and compilation is enough to begin. |

The book assumes readers have written non-trivial software in a language such as C/C++, Java, Rust, Python, or Ruby; that background should make it possible to follow the Go used in the exercise. Readers who want a deeper Go reference are pointed to *The Go Programming Language* or *Get Programming with Go*. These are recommended resources, not prerequisites beyond being able to follow the listings.

The book’s setup uses Go Modules, says Go 1.14 or later, and reports testing the code with Go 1.20, 1.19, and 1.16. These are requirements from the book’s edition; do not treat those numbers as current-version recommendations. The Docker API is versioned too, so the client SDK must be compatible with the daemon. Docker’s documentation describes API negotiation and separate operations such as create, start, inspect, and stop. When running the code, check the runtime version in use instead of blindly copying a command or field from an old example.

For Go, the author sticks to basic language features and goroutines; the book does not rely on channels or generics. This keeps the explanation focused on the orchestrator and limits how many new ideas readers must learn at once. It describes the book’s teaching scope, not a claim that channels or generics are unnecessary in Go programs generally.

### Reading the book’s code

Listings use monospaced blocks. To fit the page, long lines may be reflowed and indentation may change; modified code is often bold, while the occasional <code>➥</code> marks a line that continues below. The author may also omit comments when the surrounding prose explains them and add annotations to guide the reader. A printed listing is therefore shaped for learning and readability, rather than always being a verbatim runnable copy. Some examples can be run in [LiveBook](https://livebook.manning.com/book/build-an-orchestrator-in-go-from-scratch); when checking the complete source, compare it with [the book’s source-code repository](https://github.com/buildorchestratoringo/code).

### Run multiple workers without multiple machines

One worker on one machine is enough to run the program, but the scheduler then has only one destination for a task. To see worker selection, the book suggests opening several terminals and running one worker in each; tmux does the same and lets you detach while the processes keep running. Figure 1.10 shows three Raspberry Pis running workers. The author says that while preparing the book, he used eight Raspberry Pis as workers and a laptop as the manager.

Worker processes on one host are useful for learning assignment flow, but they do not create independent failure domains. If the host loses power or its kernel fails, all workers on that host are affected. To study behavior across machines, use real nodes or separate virtualized/containerized environments; opening terminals only demonstrates scheduling, not cluster fault tolerance.

### Two topics left outside the implementation

The book defines distributed computing as an architecture in which components run on different computers, communicate over a network, and coordinate actions and state. This can scale workloads beyond one computer and can improve resilience to a component failure. An orchestrator spanning multiple nodes is therefore part of the distributed-systems world. Cube does not teach the theory, however; the book points readers to *Designing Data-Intensive Applications* and *Designing Distributed Systems* for deeper study.

Service discovery answers a question that appears after the scheduler has chosen where to run a task: how does a client or another service know which address to contact? In a three-worker cluster, a task could be placed on any worker, so a caller cannot assume its location in advance. A discovery system such as Consul provides a way to look up how to reach a service. The book considers this necessary in larger orchestration systems, but unnecessary for the Cube exercise. It complements scheduling: the scheduler chooses where the workload runs; discovery helps find the service after placement.

This section explains why the two topics matter and why the book does not implement them; it does not design a complete discovery protocol or distributed system. The note on [local name resolution and service discovery](/en/notes/network/local-name-resolution-and-service-discovery/) goes deeper into finding service addresses.

For further reading on service discovery, the book suggests *Service Discovery in a Microservices Architecture*, *Service Discovery in Nomad*, and *Service Discovery in Kubernetes*. These are follow-up resources, not libraries used by Cube.

“Container is running” also does not necessarily mean the application is ready to receive traffic. Runtime state and application health/readiness are different signals. Traffic orchestration or endpoint checks need an additional health contract; process state does not replace that check.

## 17. Check your understanding

The manager stores a task as <code>Running</code>. Worker B loses contact, but the manager has received no stop event. A user asks the API, “Is the container running?” Which answer is supported by evidence?

**We do not know the current state.** The manager only knows its last observation was <code>Running</code>; the worker has lost contact, so there is no fresh evidence. The API should include the observation timestamp or mark the state unknown, then retry inspection according to policy. It should not turn an old record into a current claim. If the manager has also received a stop request, desired state may be <code>Stopped</code> while runtime state remains unconfirmed.

## 18. Sources and scope

- *Build an Orchestrator in Go*, preface, PDF pp.17–19: the core purpose and why service discovery, DNS, consensus, and load balancing are outside the small model.
- *Build an Orchestrator in Go*, About this book/About the code, PDF pp.21–24: intended readers, the goal of helping them look inside and diagnose the system, the five-part/13-chapter roadmap, the choice to use basic Go and goroutines, and the code-listing conventions. Long lines may be reflowed, changed code may be bolded, rare continuation markers may appear, and comments may be omitted when explained in prose. Some examples can run in [LiveBook](https://livebook.manning.com/book/build-an-orchestrator-in-go-from-scratch); compare with [the book’s source-code repository](https://github.com/buildorchestratoringo/code) for the complete source.
- *Build an Orchestrator in Go*, Part 1 Introduction, p.27: move from the mental model to a skeleton before implementing the detailed Task model.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.28–35: chapter outcomes, the reason for learning by building, the under-3,000-line scope, Figure 1.1’s heterogeneous physical fleet, and Figure 1.2’s applications on VMs; Figure 1.3 continues in the next reading block.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.36–43: the orchestrator definition; Figure 1.3’s application/container-engine/host-OS/physical-machine layers; Table 1.1’s standardized-fleet comparison; Figure 1.4’s manager, scheduler, storage, worker, and task roles; the task/job/cluster model, scheduler phases, manager/worker/node responsibilities, and Cube’s limits. P44 begins the CLI discussion and belongs to the next reading block.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.44–51: five CLI operations; Figures 1.5–1.9 for Borg, Mesos, Kubernetes, Nomad, and Cube; differences in role names, client paths, schedulers, storage, and resilience across the diagrams. Figure 1.9 is image-only on p50, with its caption on p51; the explanation continues on p52 before the tools section, so p52 was checked as the boundary.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.28–66: tasks/jobs and component roles, deployment history, scheduler, Cube mental model, scope choices, and production topics intentionally excluded.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.52–59: the Go/chi/Docker SDK/BoltDB/goprocinfo/Linux choices and their rationale; expected Go background and suggested Go books; Go Modules and edition-era Go versions; running multiple workers on one host; Figure 1.10 (p57, caption p58) showing three Raspberry Pi workers; the definitions of distributed computing/service discovery and further-reading suggestions. P60 begins the high-availability discussion assigned to the next reading block.
- *Build an Orchestrator in Go*, Chapter 1, PDF pp.60–66: the availability/HA definition, worker redundancy and single-manager limit, consensus questions, layered load balancing and round robin, open security questions, and the chapter summary.
- The book’s Chapter 1 further-reading suggestions are *Designing Data-Intensive Applications* and *Designing Distributed Systems* (distributed systems); *An Introduction to High Availability Computing: Concepts and Theory* and *Learn Amazon Web Services in a Month of Lunches* (HA); “Consensus: Reaching Agreement,” *Paxos Made Simple*, and *The Raft Consensus Algorithm* (consensus); “Quick Introduction to Load Balancing and Load Balancers” and “Types of Load Balancing Algorithms” (load balancing); and *API Security in Action*, *Security by Design*, and *Web Application Security* (security). These are suggested resources, not features Cube implements.
- *Build an Orchestrator in Go*, Chapter 2, PDF pp.67–89: task, worker, manager, scheduler, and node skeletons; five states; <code>TaskEvent</code>; and the purpose of skeleton code.
- *Build an Orchestrator in Go*, Chapter 2, PDF pp.67–74: why the skeleton follows the mental model, Cube’s initial directory tree, Figures 2.1/2.2, the five states, the growth of <code>Task</code> across Listings 2.1–2.4, UUIDs, and the meaning of its resource/runtime fields.
- *Build an Orchestrator in Go*, Chapter 2, PDF pp.75–89: <code>TaskEvent</code>; worker/manager/node fields and types; in-memory maps/queues; skeleton methods; scheduler phases and round-robin; Go interfaces; and the wiring smoke test. The note records that Listing 2.8 uses pointer slices while Listing 2.14 initializes value slices, which are incompatible Go types as printed in the PDF. P90 opens Chapter 3 and is the boundary.
- *Build an Orchestrator in Go*, Chapter 2, PDF pp.75–82: <code>TaskEvent</code> and request time, worker/manager fields and in-memory maps/queues, methods that are still placeholders, the three scheduler phases, round-robin and its resource limits, and the Go interface callout. P82 names the three scheduler methods; the code for Listing 2.10 begins on p83 and belongs to block R0083.
- [RFC 4122](https://www.rfc-editor.org/rfc/rfc4122) — the UUID specification the book cites for further reading; collisions are extremely rare in practice but not impossible.
- [Linux network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html) — isolated networking resources, including sockets and port numbers.
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) — mapping container ports to host addresses/ports and the default binding scope.
- [Docker Engine API](https://docs.docker.com/reference/api/engine/) — interacting with the Docker daemon, API versions, and client/daemon compatibility.
- [Docker: Running containers](https://docs.docker.com/engine/containers/run/) — containers, images, runtime constraints, identity, and health checks.
- [Docker: Restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) — automatic container restart behavior.
- [Moby Go client](https://pkg.go.dev/github.com/moby/moby/client) — the current client for the Docker Engine API; the book uses an older package.
- [RFC 9110, Section 15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3) — the semantics of <code>202 Accepted</code>.
- [Go net/http](https://pkg.go.dev/net/http#Handler) — a handler returns after writing a response; it cannot use <code>ResponseWriter</code> after the handler has finished.
- [Effective Go: Interfaces](https://go.dev/doc/effective_go#interfaces) — an interface describes behavior a type can provide.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) — interfaces usually belong to the package that uses them and should be introduced when there is a real need.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — clarity and simplicity used as editorial guidance, not language semantics.


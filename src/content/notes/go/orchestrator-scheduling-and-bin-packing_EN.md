---
title: "Schedulers: filtering workers, scoring, and placing tasks"
category: "Go"
tags: ["golang", "orchestrator", "scheduler", "bin-packing", "resource-allocation"]
description: "Learn how a scheduler turns task requirements and worker observations into a placement; compare round-robin with E-PVM, resource vectors, constraints, fairness, and heuristic limits."
updated: 2026-11-27
translationKey: "go/orchestrator-scheduling-and-bin-packing"
---

In [Health checks and reconciliation](/en/notes/go/orchestrator-health-checks-and-reconciliation/), the manager learned how to ask workers about their tasks. Now three workers are waiting for work. A new task needs CPU, memory, and space to download its image. Picking the next worker in a circle is quick, but it does not guarantee that the worker has enough RAM or is not already overloaded.

A scheduler answers **where should this task run, according to which goal, and based on which data?** Chapter 10 builds a three-stage interface, adapts round-robin to it, fixes a bug involving existing tasks, and then demonstrates E-PVM using the marginal cost of CPU and memory. We will follow both the idea and the listings: a heuristic can be easy to understand while its actual code is still incorrect or missing information needed for a sound decision.

## 1. Scheduling is more than picking the next worker

The book begins by asking how one, two, or several people might divide household chores, then returns to the restaurant example from Chapter 6. The restaurant has six servers. A new group is a family of four, while John’s section already has three tables of four guests, Jill’s has six tables with one guest each, and Willie is serving one table of three. Customers also have different needs: some want only drinks, some want a full meal, and some require plant-based food. Counting tables or customers alone does not tell us who can serve the new group best.

The book also compares scheduling with work on a team: writing documentation for a feature, fixing a critical bug reported over the weekend, or preparing goals for the next quarter. These jobs differ in urgency and kind, just as tasks differ in resource needs and requirements. In a cluster, a task may run on several workers, but each worker differs in resources, current load, data location, and role. “Choose the least-loaded node” sounds simple, but CPU and RAM do not share a unit. Add disk, ports, affinity, or availability and a single number becomes harder to interpret unless we state what it represents.

A scheduler is therefore not one formula that is best for every system. It is the place where operating goals become filters, scores, and a policy for choosing one candidate.

## 2. State the goal before writing the score

The book gives three restaurant goals: seat customers quickly to reduce the queue, distribute customers evenly across servers for better service, or turn tables over quickly to serve more customers. Mapped to a cluster, the questions become whether a task can start quickly, whether a worker can meet its specific needs, and whether load should be spread evenly. These goals can conflict. A scheduler might prioritize:

| Goal | What it tries to improve | A possible tradeoff |
| --- | --- | --- |
| Start a task quickly | Reduce time spent waiting | It may choose a node that has room but is already hot |
| Match the task’s needs | Choose a node with suitable CPU, RAM, disk, or capability | Some nodes may remain idle longer |
| Increase throughput | Complete more tasks in a given period | It may favor short tasks and leave large ones waiting |
| Use infrastructure efficiently | Pack tasks onto fewer nodes and increase density | This can create hotspots and correlated failure risk |
| Balance load/failure domains | Spread replicas across nodes, racks, or zones | More machines may stay active and resources may fragment |
| Be fair across workloads | Prevent one tenant/workload from taking every opportunity | Fairness by task count differs from fairness by CPU, time, or priority |

The first three goals correspond to the questions in Chapter 10. Packing, failure-domain placement, and fairness extend the discussion to other operating policies; they do not imply that one objective fits every cluster.

These goals cannot all be maximized at once. **Bin packing** usually prefers placing tasks on already-used nodes so other nodes can stay empty. **Spread** distributes tasks across nodes or zones to reduce concentration and correlated failures. Real systems may combine both through constraints, anti-affinity, weights, or different profiles.

Round-robin mainly distributes *placement turns*. If one task uses 100 MB of RAM and the next uses 20 GB, equal task counts do not mean equal resource use. A score based on current usage, on the other hand, does not automatically make waiting time fair to each workload.

## 3. Represent tasks and workers as resource vectors

Describe task needs as a vector: CPU, RAM, disk, ports, accelerators, or required node types. A worker also has a capacity vector and an observation of what is used or reserved. Compare each dimension in the same unit:

| Worker | Available CPU | Available RAM | Available disk |
| --- | ---: | ---: | ---: |
| A | 4 vCPU | 1 GiB | 20 GiB |
| B | 6 vCPU | 4 GiB | 2 GiB |
| C | 5 vCPU | 8 GiB | 8 GiB |

If a task needs 3 vCPU, 2 GiB of RAM, and 1 GiB of disk, A is infeasible even though it has enough CPU and disk: only 1 GiB of RAM remains. B and C pass all three checks. If the image needs 3 GiB of disk, B is filtered out too, leaving only C.

This is why a resource vector is more useful than a single “load score” when determining whether a task can run. Enough CPU cannot compensate for missing RAM if the application requires 2 GiB. A weighted score should not soften a hard requirement unless the system has an explicit overcommit policy.

## 4. Separate hard constraints from preferences

A **constraint** answers, “Can this node run the task?” Examples include enough memory for the request, disk for the image, the correct architecture, an allowed node pool, an available port, or a matching node selector. If a required constraint fails, the node should be filtered out before scoring.

A **preference** answers, “Among nodes that can run it, which one is more suitable?” Examples include more remaining RAM, a cached image, a closer data location, or fewer replicas of the same group. Preferences usually become scores.

If a hard RAM requirement is placed into a soft score, the scheduler may select a node with insufficient RAM merely because its CPU score is attractive. If every preference becomes a hard constraint, the scheduler may reject a workable placement. State which requirements are mandatory and which accept tradeoffs.

## 5. The three phases in the chapter’s diagrams

Figure 10.1 divides the process into three phases. Figure 10.2, on the following page, places those phases in the request flow:

1. **Select candidate nodes:** filter the worker list using the task’s requirements.
2. **Score candidates:** assign a score to each remaining worker according to the algorithm.
3. **Pick:** choose one node from the scores and candidate list.

The manager then sends the task to the chosen worker. Filtering answers feasibility; scoring ranks candidates; picking applies a convention such as highest or lowest score and a tie-breaking rule. If all three are mixed into one function, it becomes hard to tell whether a task was rejected for lack of resources or merely received a low score.

In Figure 10.1, several nodes enter filtering, the remaining candidates are scored, and the last phase chooses one node—the illustration selects Node2. The figure gives no measurements or universal definition of “best”; that rule belongs to a particular implementation. The filtering example on page 281 uses a task that needs 1 GB of disk to download its Docker image: only workers with at least 1 GB free enter the candidate list. Passing this filter confirms only that disk condition; it does not prove the task will start successfully.

This is a compact teaching framework. A modern scheduler may have queue sorting, pre-filtering, post-filtering, score normalization, reserve/unreserve, permit, bind, and feedback when a plan is rejected. Do not treat Cube’s three methods as a complete list of every scheduler phase.

## 6. The Scheduler interface in Go

Listing 10.1 ultimately defines this contract:

<code>SelectCandidateNodes(t task.Task, nodes []*node.Node) []*node.Node</code><br>
<code>Score(t task.Task, nodes []*node.Node) map[string]float64</code><br>
<code>Pick(scores map[string]float64, candidates []*node.Node) *node.Node</code>

The manager can call the same interface without knowing the specific policy. `SelectCandidateNodes` receives the task and workers; `Score` creates a map from node name to score; `Pick` returns a node. RoundRobin and Epvm are two implementations of that contract.

The interface also creates responsibilities: node names used as keys must be unique; every candidate needs a valid score; the caller and implementation must agree on whether higher or lower is better; and `Pick` must define what happens when there are no candidates. The listed methods accept no context and return no errors, so the scheduler cannot clearly report a metrics lookup failure or be canceled when a request deadline expires.

The `Task` and `Node` structs are data. Rules such as “is this node eligible?” or “which score is better?” belong in the scheduler/policy layer, not in an entity as a workflow.

## 7. The manager holds the interface; the constructor chooses an implementation

After the refactor, `Manager` has `WorkerNodes []*node.Node` and `Scheduler scheduler.Scheduler`. In `New`, the book’s code iterates over the workers, initializes an empty task list for each, builds an API address such as `http://<worker-address>`, creates a Node with the worker name and role `"worker"`, and appends it to `WorkerNodes`. The function receives `schedulerType`; the switch creates `RoundRobin` for `"roundrobin"`, while an empty or unknown value falls through to the default and also creates `RoundRobin`.

Depending on an interface reduces coupling between manager and algorithm: the manager follows the same flow for either policy. But silently selecting a default for an arbitrary string can hide a typo. A production service should validate the policy at startup, reject unknown names or log an explicit fallback, and verify scheduler initialization before the first request.

Figure 10.2 shows a developer submitting a task to the manager; the manager calls Filter/Score/Pick through the scheduler and then POSTs the task to a worker. The worker returns HTTP 201 in the diagram: that is an API response, not proof that the container is already running. The scheduler proposes placement; manager state updates, worker acceptance, and runtime container creation are separate milestones, as discussed in [Manager and task dispatch](/en/notes/go/orchestrator-manager-and-dispatch/).

## 8. Round-robin is adapted into filter–score–pick

`RoundRobin` stores a descriptive `Name` and its rotation state in `LastWorker`; the book moves this counter from `Manager` into the scheduler implementation. `SelectCandidateNodes` in Listing 10.3 returns the node list unchanged. This method fulfills the interface contract; it does not perform a resource check. `Score` selects the next index using `LastWorker`, gives that node `0.1`, and gives other nodes `1.0`. `Pick` finds the lowest score, so the node with `0.1` wins.

For three nodes N1, N2, and N3, suppose this round produces `{N1:1.0, N2:0.1, N3:1.0}`. Pick chooses N2. In the next round, Score advances the marker. One shared interface can therefore support a simple turn-counting policy.

Round-robin is inexpensive and does not need metrics. But it does not know whether N2 is short on RAM, which node has a cached image, how heavy the task is, or whether a worker just became unreachable. It is fair only according to call order and the counter state of one scheduler instance.

## 9. Putting the counter in Score creates a state boundary

In the source, `LastWorker` starts at zero. `Score` increments it before selecting the next index, so with at least two candidates, the first call selects index 1 rather than index 0. This detail is easy to miss if we read only the name “round robin.” Check the initial state, first call, end of the list, and behavior when the worker count changes.

There is another design issue: the method named `Score` both computes scores and advances a counter. If the manager calls Score but later fails to dispatch the task, the counter has advanced even though no placement was confirmed. Calling Score again for the same task may produce a different answer. If scoring is meant to be repeatable, keep the rotation state in Pick or in a policy with a commit step after placement is confirmed.

Even turns do not mean even resource use. Round-robin can send a heavy task after another heavy task to the same node if the worker list changes, or make different workloads consume most capacity despite balanced task counts.

## 10. Handle empty candidates, missing scores, and ties

The manager in the book returns an error when `candidates == nil`. But an empty slice can be non-nil: `len(candidates)==0` may continue through Score, and Pick then returns `nil`. `SelectWorker` still returns `(selectedNode, nil)`, so the caller thinks placement succeeded. Later reading `w.Name` can panic.

The score map can also omit a key, contain NaN, or use the opposite direction from what Pick expects. In Go, a missing map key reads as zero; if the lowest score wins, a node with no score might win. The book’s Pick keeps the first node on ties because it only replaces the current choice when a strictly smaller score appears.

A sounder contract checks that at least one candidate exists, ensures every node has a valid score, defines score direction, and handles ties deliberately. If scoring fails because metrics could not be fetched, return an error or unknown result rather than inventing a score.

## 11. Fix the bug where an existing task is sent to the wrong worker

Listings 10.9–10.12 connect `Scheduler` to task dispatch. `SelectWorker(t)` calls `SelectCandidateNodes`, `Score`, and `Pick` in order. The selected value is now a `*node.Node`, so `SendWork` uses `w.Name` in `WorkerTaskMap` and `TaskWorkerMap` and builds the worker URL from the node name. Because the policy needs the task, `SendWork` must dequeue the event first, store it in `EventDb`, and only then call `SelectWorker(t)`.

The error branch in Listing 10.11 only logs a failed selection; it does not return or put the event back in the queue. If `SelectWorker` returns `nil, err`, execution continues to a later `w.Name` access, which can panic. The event has already left the queue and `EventDb` has already changed, so the listing shows no rollback or safe retry.

Earlier chapters used one worker, so the routing bug in `SendWork` was hard to see. For an event that stops a running task, selecting a new worker before checking where the existing task runs can send the stop command to a worker that does not own the container.

With three equally likely workers, the book calculates a 2/3 chance of choosing incorrectly: only one of the three choices is the original worker. That probability depends on the assumption that all three workers are selected equally; it is not a universal property of every scheduler.

Listing 10.14 checks `TaskWorkerMap`, loads the task stored in `TaskDb`, and proceeds only when the event requests `Completed` and the transition from the current state is valid. The manager then calls `stopTask` with the recorded worker. An operation on an existing task must follow its existing identity and owner rather than run new placement logic as if it were a new task.

## 12. Read the stopTask branch, not only its intention

`stopTask` sends HTTP DELETE to the original worker’s `/tasks/{taskID}` endpoint. The listing uses a default `http.Client{}` and sets no timeout or request context. HTTP 204 is treated as the API signal that the stop has been scheduled; it does not prove the container has finished stopping. Wait for a later poll/runtime update to confirm the state.

The listing has defects that should remain separate from its intent: if the status is not 204, it logs `err` even though the request succeeded, so `err` may be nil; it does not close the response body. The `SendWork` branch also writes to EventDb before rejecting an invalid event, then looks up `persistedTask` after finding `TaskWorkerMap` without separately confirming that the TaskDb entry exists. This update order can leave partial state behind.

The chapter focuses on scheduling, but this example shows that placement does not replace validation or state transitions. The manager must preserve the same task identity, recorded worker owner, confirmed state, and stop outcome.

## 13. What do three workers in one process demonstrate?

Listings 10.15–10.16 initialize three workers and APIs on consecutive ports (`wport`, `wport + 1`, and `wport + 2`); the later example uses 5556–5558. The program collects their `host:port` addresses and calls `manager.New(workers, "roundrobin")`. This setup shows how the manager receives multiple endpoints and selects a policy in its constructor.

In the trace on pages 299–301, `curl` sends a task to the manager; the initial JSON response still has an empty `ContainerID`. The manager dequeues the event, runs filter–score–pick, and the selected worker receives the task; the manager later asks workers for task updates. When two more tasks are submitted, RoundRobin selects the other two workers in turn. An accepted task response does not prove that its container is already running; runtime details arrive through the later update path. This run illustrates placement order and updates, but does not measure concurrent load or reliability across machines.

This example lets us observe the filter–score–pick flow and worker assignment. But three APIs running inside one program/local environment do not reproduce three independent machines: there is no real network partition, host CPU scheduling boundary, kernel failure, or independent fault domain. Do not infer that “three different ports” proves distributed operation or fault tolerance.

## 14. E-PVM minimizes marginal cost, not simply task count

RoundRobin distributes turns. E-PVM means **Enhanced PVM**, where PVM stands for *Parallel Virtual Machine*. The book frames its goal as spreading tasks across the cluster to lower each machine’s CPU load while leaving room for bursts. Its concrete choice goes beyond counting tasks: choose the machine where adding the task increases total resource cost the least. If we look only at CPU, node A may appear attractive but be close to its memory limit; node B may have slightly more CPU load and plenty of RAM. E-PVM tries to put CPU and memory on a comparable cost scale.

The original paper models CPU and memory as resources with different units, then gives their cost a rapidly increasing function of utilization. **Marginal cost** is the increase in total cost caused by placing the new job on one machine. The scheduler computes that increase for every eligible machine and chooses the smallest value.

This is an online heuristic based on current observations. It cannot see the future, does not guarantee global optimality for every operational objective, and the book’s implementation simplifies the paper’s model. The paper’s mathematical guarantees apply only under its assumptions; they cannot be assigned to the book’s Go listing.

## 15. Turn resource utilization into a comparable cost

Let `u_cpu` be normalized CPU load and `u_mem` be the fraction of memory used. One intuitive model is a convex increasing cost `g(u) = α^u`, then calculate:

`ΔC(node) = [g(u_cpu + task_cpu) − g(u_cpu)] + [g(u_mem + task_mem) − g(u_mem)]`

The first term is the extra CPU cost; the second is the extra memory cost. At low utilization, adding a task causes a small increase. Near a limit, the same resource increment can cause a larger increase. The scheduler therefore asks not only “which node is lightest now?” but “which node gets worse least if I add this task?”

This formula is an explanatory model, not a claim that the listing computes it correctly. The paper’s cost is tied to its own capacity normalization and assumptions; the book adds a task-count term and implementation-specific adjustments. Keep the marginal-cost idea separate from the executable formula.

## 16. The exponent base and maximum load are modeling decisions

The paper uses an exponential function of utilization to penalize rising load and needs an assumption about capacity/maximum load. The book’s listing sets `LIEB = 1.53960071783900203869` (the square-ice constant), uses `maxJobs := 4.0`, and uses `2^0.8` as a CPU normalization point. The author says 4 was an initial estimate from a small Raspberry Pi cluster, not a universal limit; a production value should be tuned from observed workloads.

If the assumed capacity is too small, a node is penalized too early; if it is too large, the score may fail to warn about a hotspot. For different CPU and RAM sizes, utilization must be divided by the relevant capacity instead of comparing absolute counts. A steeper exponent makes scores more sensitive at high loads, but also more sensitive to noisy metrics.

The paper pseudocode adjusts `maxJobs` when job count crosses a threshold. The Go listing fixes it at 4.0. So the implementation does not fully include the pseudocode’s adaptation to cluster size, even though both use the E-PVM name.

## 17. The book’s E-PVM filter checks disk only

`SelectCandidateNodes` for Epvm calculates `node.Disk - node.DiskAllocated` and keeps a worker if that amount covers `task.Disk`. The goal is to have enough space to download the image. RoundRobin returns every worker without filtering.

This is useful but narrow. It does not reject a worker short on CPU or memory requests; it does not check ports, architecture, labels, or node health. A task can pass the disk filter and still be sent to a worker without enough RAM. If disk values are negative or units differ, `task.Disk <= diskAvailable` is not reliable either.

A real scheduler usually evaluates all feasibility constraints first: resource requests, capabilities, quota, acceptable node health, and placement constraints. It scores only the workers that remain.

## 18. Read the E-PVM listing as concrete source code

Epvm’s `Score` receives a task and its candidate nodes. We can trace Listing 10.19 in eight steps:

1. Create a score map keyed by node name and set `maxJobs` to `4.0`.
2. Iterate through each candidate node.
3. Measure CPU usage and normalize it to CPU load with `calculateLoad` and the capacity chosen by the program.
4. Add memory used in stats to reserved memory, then divide by `node.Memory` to get the current fraction.
5. Add the task’s memory request and calculate the fraction after placement.
6. Calculate `memCost` from the increase in the exponential memory and task-count terms.
7. Calculate `cpuCost` in the same form for CPU and task count.
8. Store a score under `node.Name`, then return the map for `Pick` to select the lowest-scoring node.

That is what the code appears to do, not a claim that every calculation is correct. The listing has defects that should remain separate from the idea:

- Listing 10.20 begins on page 307. The first `calculateCpuUsage` version returns `*float64`, while the Score call needs a numeric value to pass to `calculateLoad`; the printed listings do not align at this point. In §10.9, the book changes the function to return `(*float64, error)` and updates the sampling path to propagate errors. This block does not show a complete re-check of the Score call, so read the listings as successive edits, not as a guaranteed-to-compile snapshot.
- Listing 10.19 builds `cpuCost` with the same `math.Pow(LIEB, cpuLoad)` term on both the positive and negative side; these cancel. The task’s `t.Cpu` request is also not used in the printed score calculation.
- After assigning `nodeScores[node.Name] = memCost + cpuCost`, the code assigns `nodeScores[node.Name] = marginalCost` again, but `marginalCost` is not declared in the listing.
- `memoryAllocated`, `Memory`, `MemUsedKb()`, and `t.Memory/1000` must use consistent units; field names alone do not establish that.
- `float64(t.Memory/1000)` converts to `float64` after division. The model uses `int64` for `Memory`, so the fractional part is truncated before conversion; converting before division preserves it.
- Listing 10.22 picks the node with the lowest score: the first candidate establishes the initial minimum, and it is replaced only by a **strictly lower** score. Equal scores therefore keep whichever candidate appears first in the slice. An empty slice returns `nil`. If a node has no score entry, Go’s map lookup yields the zero value; with “lower is better,” an unscored candidate can appear to be the best choice.

Learn the marginal-cost principle from the explanation and paper, then audit the code as an example. Do not treat the printed listings as a compiled implementation or a complete scheduler.

## 19. CPU usage is the difference between two samples

Listing 10.20 reads one set of counters, waits three seconds, then reads a second set. It adds `Idle` and `IOWait` to idle time; it adds `User`, `Nice`, `System`, `IRQ`, `SoftIRQ`, and `Steal` to non-idle time. It then compares the deltas:

`cpuBusyFraction = (Δtotal − Δidle) / Δtotal`

If both `Δtotal` and `Δidle` equal zero, the listing sets usage to zero. This guard handles identical snapshots; it does not separately protect every case where `Δtotal = 0`, so inconsistent counters could still make the division invalid. With valid cumulative counters, the total delta must include the idle delta.

The §10.9 refactor moves snapshot collection to `node.GetStats()`. The sampling function checks errors from both calls, keeps the three-second pause, and returns an error to its caller instead of calculating from failed stats. The final value is the busy fraction over the observed interval; it is not the new task’s CPU request. A reset/reboot between samples, invalid stats, or counters that do not advance must be treated as untrustworthy input.

## 20. Fetching metrics inside Score makes scheduling slow and network-dependent

`getNodeStats` calls each worker’s `/stats` endpoint. Score visits nodes one at a time; each node requires two stats requests separated by three seconds. With `N` candidates, the pauses alone add about `3N` seconds to sequential scoring, before network latency. A later node may therefore be scored using fresher observations than an earlier one.

The older listing uses `http.Get` without an overall timeout. On error, it only logs and still reads `resp.StatusCode`; if the response is `nil`, it can panic. A non-200 status is also only logged: the code continues to read and decode the body. When a response exists, it defers closing the body; both body-read and JSON-decoding errors are ignored. Because the scheduler must ask each worker for metrics to score it, that endpoint becomes a direct placement dependency.

In a later refactor, the endpoint call moves from the scheduler to a `Node.GetStats` method, and the worker exposes a `/stats` route. `HTTPWithRetry` calls `http.Get` up to 10 times after transport errors and sleeps five seconds after each error; if all 10 attempts fail, the listing still sleeps after the last one before returning the final response/error. Once it receives an HTTP response, the helper stops retrying even when the status is not 200; the caller checks the status afterward. Thus, an HTTP 500 is not retried by this logic.

The refactor introduces another response-lifecycle defect: `Node.GetStats` returns on a non-200 status **before** the `defer resp.Body.Close()` line, so the error response body is not closed in the listing. That error branch formats the `err` variable, which is normally `nil` when `http.Get` received an HTTP error status; it does not include the status code. For status 200, the body is deferred closed, but `ioutil.ReadAll` errors are still ignored; JSON decoding errors are returned. After successful decoding, the method updates `Node.Memory` from total RAM, `Node.Disk` from total disk, stores `Stats`, and returns a pointer to the stats.

These are successive versions in the book. Both lack a request deadline/context; transport retries do not impose a total time limit, add jitter, or treat HTTP status as retryable. A slow request can still prolong scoring.

## 21. An observation is not a reservation

Suppose two manager threads both read that worker B has 2 GiB of RAM free; each task needs 1.5 GiB. Each independent calculation sees enough space, then both choose B. After both are sent, total requested memory exceeds capacity. This is a race between **reading state** and **committing placement**.

`Node.Stats`, `MemoryAllocated`, and `DiskAllocated` are observations/reservations held by the sample; they do not automatically lock resources across the cluster. Calculating a placement is not the same as reserving it. A system needs a reservation/plan step with conflict checking, or an optimistic commit that accepts/rejects the plan and lets the scheduler try another candidate. Current Nomad documentation describes a plan queue for concurrent scheduling workers, which can partially or fully reject a plan after a conflict.

Metrics also have an age. If an observation is 30 seconds old, another task may have been placed since then. A score should record its timestamp and source; the scheduler must define the maximum staleness accepted for each resource.

## 22. Bin packing, spread, and fairness answer different questions

Bin packing places workloads to increase density, often gathering tasks onto fewer nodes. This may help scale down unused infrastructure, but it can put many replicas in one node or failure domain. Spread distributes tasks to reduce the chance that one node or rack failure removes too many copies; the tradeoff may be more active machines and fragmented resources.

Fairness asks whether tenants/workloads receive opportunities or resources according to a policy. Round-robin distributes turns; E-PVM lowers marginal cost under a resource model; neither defines quotas, priorities, preemption, or fairness by waiting time. Anti-affinity and spread can reduce concentration but also shrink the candidate set and increase scheduling time.

No heuristic optimizes every global metric for every workload. Choose a goal, measure the result, set limits, and watch hotspots and fragmentation instead of labeling one algorithm “best fit” for every case.

## 23. Worked example: filter first, then score

Suppose task T7 needs an additional `0.10` of CPU capacity, `0.15` of memory capacity, and `0.5 GiB` of disk for its image. The three workers currently have:

| Worker | CPU utilization | Memory utilization | Free disk |
| --- | ---: | ---: | ---: |
| A | 0.35 | 0.80 | 1.0 GiB |
| B | 0.70 | 0.30 | 0.75 GiB |
| C | 0.45 | 0.50 | 2.0 GiB |

All three pass the disk constraint. To illustrate exponential marginal cost, consider CPU and RAM alone with `g(u)=1.5396^u`; this simplified illustration leaves out the task-count term in the book’s code:

| Worker | `ΔCPU cost` | `ΔRAM cost` | Illustrative total |
| --- | ---: | ---: | ---: |
| A | 0.051286 | 0.094439 | 0.145725 |
| B | 0.059648 | 0.076111 | 0.135759 |
| C | 0.053548 | 0.082972 | 0.136519 |

Components and totals are rounded to six decimal places; totals are computed from unrounded values. Under this illustration, B has the lowest cost by a small amount and is selected. A has lower CPU load but higher RAM utilization; its memory cost makes the total larger. These values come from the simplified formula in section 15, not from the faulty listing in the book.

## 24. Change one condition: B runs out of disk

Keep CPU/RAM loads unchanged, but suppose B has only `0.25 GiB` of disk left while the image needs `0.5 GiB`. B is no longer a candidate, even though it had the lowest marginal cost. Filtering removes B before scoring; C is then chosen from the remaining workers because its illustrative cost is lower than A’s.

The order matters: a score must not rescue a node that violates a hard condition. If the task’s memory request increases and A no longer has enough RAM, filter A before comparing CPU. If worker metrics are stale or a placement has not been committed, both the candidate set and score may be wrong; the scheduler needs validation at commit time.

## 25. From a toy scheduler to an operable policy

Before using a policy, answer these questions:

- Do task requests and node capacities have consistent units, clear sources, and observation times?
- Which constraints are hard and which preferences are soft? Where are unhealthy or cordoned nodes excluded?
- Is a high or low score better? Do the score scales align and do weights have a clear meaning?
- When no feasible node exists, does the task wait, fail, preempt, or trigger cluster expansion?
- When scores tie, is selection deliberate or randomized so list order does not make one node win forever?
- Is there a reservation/commit step? What happens when the commit is rejected?
- Does the scheduler optimize utilization, fairness, latency, failure-domain spread, or a weighted combination?
- Do metrics retries have timeouts, backoff, jitter, concurrency limits, and cancellation?

In Kubernetes, an attempt to place a Pod has a scheduling cycle to select a node and a binding cycle to apply that choice; scheduling cycles run serially while binding cycles may run concurrently. The framework exposes extension points such as QueueSort, PreFilter, Filter, PostFilter (when no node is feasible), PreScore, Score, NormalizeScore, Reserve, Permit, PreBind, Bind, and PostBind. If Reserve or a later phase fails, Unreserve rolls back reserved state. PreEnqueue runs before a Pod enters the active queue; PodGroup scheduling also has placement-specific extension points. A scheduling attempt does not necessarily invoke every extension point. Nomad describes feasibility followed by ranking and then an allocation plan; its plan queue handles conflicts among concurrent scheduler workers. These systems show that the chapter’s three-method interface is a starting point for learning, not the whole lifecycle.

## 26. Check yourself: does enough CPU mean a worker is suitable?

No. If a task needs 3 vCPU and 2 GiB RAM, a worker with 4 vCPU but only 1 GiB RAM must be filtered out when the RAM requirement is hard. CPU and RAM are independent vector dimensions; surplus in one does not offset a shortage in another.

Next, suppose two workers are both feasible, but A has low CPU usage and nearly full memory while B has higher CPU use and plenty of RAM. The answer depends on the goal and score. E-PVM tries to convert utilization into a shared cost and choose the smaller increase; round-robin does not inspect load. If RAM metrics are stale, the score can cause overcommit because a node selection has not reserved the resource.

## 27. What this chapter solves and what remains open

Chapter 10 explains why scheduling needs a policy, puts filtering–scoring–picking into an interface, adapts RoundRobin to the manager, fixes placement of tasks that already run on a worker, runs a three-worker example, and builds E-PVM around marginal CPU/RAM cost. At the end, `Manager.New` selects E-PVM when it receives the string `"epvm"`; `"roundrobin"` and any unrecognized value fall back to RoundRobin. This chooses a policy while constructing the manager; it does not switch algorithms per task. The chapter also moves stats collection into Node, adds transport retries, and uses metrics in scoring.

The sample is not a production planner: disk is the main hard constraint in the E-PVM example; the score/listings contain contradictions and code defects; retry has no deadline; observations do not reserve resources; fairness, anti-affinity, and global optimization remain simplified. Three workers in one process help show task assignment, but they are not equivalent to a system running across multiple physical or virtual machines. The chapter’s summary reiterates why no single policy fits every workload: RoundRobin is simple, while scoring can use CPU/RAM at the cost of collecting and computing metrics.

`Manager.New(workers, "epvm")` is the concrete policy switch in the code. If a different, unrecognized name is passed, the default branch still constructs RoundRobin; the chapter does not turn that configuration mistake into a startup error. The next storage section raises a related question: what task state must the manager retain to keep coordinating after a process restart?

## Sources and scope

The main mechanism is adapted from <em>Build an Orchestrator in Go</em>, Chapter 10, PDF pp.275–317. All six blocks and Listings 10.1–10.26 were read; Figures 10.1 (three scheduling phases) and 10.2 (manager–scheduler–worker sequence) were inspected. The chapter has no data tables. Listings were checked against the source as printed; defects and limits remain explicit, and are not rewritten as if the code had been run.

The E-PVM idea was checked against the original paper by Amir, Awerbuch, Barak, Borgstrom, and Keren, “An Opportunity Cost Approach for Job Assignment in a Scalable Computing Cluster” (2000). The paper studies CPU/RAM under its own assumptions; this note does not transfer its theoretical guarantees to the book’s code.

- [Kubernetes Scheduling Framework](https://kubernetes.io/docs/concepts/scheduling-eviction/scheduling-framework/) and [Scheduler Configuration](https://kubernetes.io/docs/reference/scheduling/config/) — extension points, score plugins, multiple profiles, reserve/unreserve, and bind.
- [Nomad: How scheduling works](https://developer.hashicorp.com/nomad/docs/concepts/scheduling/how-scheduling-works) and [Advanced job scheduling](https://developer.hashicorp.com/nomad/docs/job-scheduling) — feasibility/ranking, bin packing, affinity/spread, plan queue, and scheduling performance.
- [Original E-PVM paper](https://www.mosix.cs.huji.ac.il/pub/ocja.pdf) — marginal cost, CPU/RAM utilization, model, and guarantee scope.
- [Go math](https://pkg.go.dev/math), [net/http](https://pkg.go.dev/net/http), and [context](https://pkg.go.dev/context) — exponent functions, response lifecycle, deadlines, and cancellation.

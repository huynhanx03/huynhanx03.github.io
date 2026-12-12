---
title: "Mediator and Component Coordination"
category: "Go"
tags: ["golang", "design-patterns", "mediator", "coordination", "resource-lifecycle"]
description: "Follow a job waiting for capacity to understand who owns sequencing and permit lifetime, how failures flow, and when a coordinator becomes a bottleneck."
updated: 2026-11-27
translationKey: "go/mediator-and-component-coordination"
---

A worker wants to run a job, but the tenant has used all of its allocated slots. The worker needs to wait for capacity; the component managing those slots should not need to know how to generate a report or import data. If the two components call each other directly, each one has to know more about the other. When timeouts, retries, or new worker types arrive, coordination rules can spread across several places.

A Mediator gathers related communication and coordination in one place. It decides which component to call first and what to do with the result; each component still owns its own area of work. This article follows a job through a capacity gate and a worker, from waiting until its slot is returned, then examines how errors, cancellation, and load change that lifecycle.

You should know [functions](/en/notes/go/functions/), [interfaces](/en/notes/go/interfaces/), [context](/en/notes/go/context/), and [error handling](/en/notes/go/errors/). The example belongs in a use case or application service: `Job` contains data only, coordination lives in `Coordinator`, capacity limits belong to `CapacityGate`, and the work belongs to `JobWorker`.

## When each component knows too much about the others

*Head First Design Patterns* tells the story of Bob’s automated home. When Bob stops pressing the snooze button, the alarm clock tells the coffee maker to start. Customers then ask for more rules: no coffee on weekends, turn off the sprinkler before shower time, or set the alarm early on trash days.

Page 646 shows each appliance gradually learning how to call or check another appliance. `Alarm.onEvent` checks the calendar and sprinkler before starting coffee; `Calendar.onEvent` may call the sprinkler, coffee pot, and alarm; `Sprinkler.onEvent` in turn asks about the calendar, shower time, temperature, and weather. As rules accumulate, we have to find which object contains each rule and how those objects relate. One change can require edits in several places, and an appliance is harder to reuse outside a home with the same hidden dependencies.

Putting a **Mediator** in the middle changes the direction of communication. An appliance tells the Mediator when its state changes and responds to requests from the Mediator; it does not keep a list of other appliances to call directly. The Mediator centralizes the coordination rules. When an existing appliance needs another rule or a new appliance is added, the related coordination logic can be added to the Mediator instead of being spread among the other appliances. Page 647 says this can reduce the variety of messages, make supported objects easier to reuse, and simplify maintenance. The book also names graphical user interfaces as a common place for a Mediator: several UI components may need to react to one another’s changes.

The trade-off is that the Mediator can become overly complex if every rule is moved into it. The book deliberately centralizes control logic, but that does not mean a Mediator should also own every component’s data, quota, validation, authorization, retry, and business logic. To use this pattern safely, first draw the boundary: which relationship does the Mediator coordinate, and which responsibilities remain with each component?

## Put a coordinator between the worker and the capacity gate

Suppose a system generates reports for tenants. `JobWorker` knows how to run a job. `CapacityGate` tracks how many slots a tenant is using and grants one when space is available. If the system is at capacity, the gate waits until a slot is returned or the context is canceled. Neither component needs to call the other: the coordinator calls the gate, then calls the worker only after a slot is granted.

```mermaid
sequenceDiagram
    participant C as Coordinator (use case)
    participant G as CapacityGate
    participant W as JobWorker
    C->>G: Acquire(ctx, tenant)
    Note over C,G: If full, the gate waits for a slot or context cancellation
    G-->>C: release(), nil
    C->>W: Run(ctx, job)
    W-->>C: nil or error
    Note over C,G: When Run returns, the Coordinator calls release()
```

The arrows show call order, not a transaction. The gate owns slot accounting and allocation rules; the worker owns job processing; the coordinator owns the sequence Acquire → Run → Release. When each responsibility stays in the right place, changing the quota algorithm does not require the worker to understand quotas, and changing the renderer does not require the gate to know about report formats.

The book shows appliances notifying the Mediator when their state changes and then responding to its requests; that is the communication model in the smart-home example. The Go code here is an adaptation that makes synchronous function calls from a use case through interfaces. It does not build an event bus or send asynchronous messages. What carries over is that coordination sits between the components and they do not need direct knowledge of one another.

## Follow a job that has to wait

Suppose tenant `north` has a limit of two running jobs. Two other jobs already use both slots. The queue has accepted the valid job `report-42`; authorization to configure it and validation of its data happen before the coordinator is called.

| Step | State | What is each component doing? |
| --- | --- | --- |
| 1 | Gate has 2/2 slots in use | The coordinator calls `Acquire(ctx, "north")`; the gate has not granted a permit yet. |
| 2 | Job has not started | The gate waits for a slot or a cancellation signal from `ctx`; the worker has not been called. |
| 3 | An earlier job finishes | The gate returns a permit and a `release` function; the coordinator will not run the worker if the context is already canceled. |
| 4 | Context is still active | The coordinator calls `JobWorker.Run(ctx, report-42)`. |
| 5 | Worker returns | The deferred `release()` returns the slot before the coordinator’s `Run` function finishes. |

`Acquire` has a specific contract in this example: if it returns an error, no slot was granted; if it succeeds, it always returns a non-nil `release` function, which the coordinator calls exactly once. This is an in-process capacity gate, so returning the slot is synchronous and does not return an error. A real implementation must keep its slot count correct when multiple goroutines acquire and release concurrently; it also needs a clear rule for context cancellation while a request is waiting. The example does not promise FIFO ordering or fairness because the gate contract does not define them.

The `Job` struct contains only `ID` and `TenantID`; it does not check authorization or change state. The constructor wires the two dependencies into the coordinator. Input and authorization checks remain at the appropriate use case or handler boundary; the code below illustrates coordination only.

~~~go
package jobs

import (
	"context"
	"errors"
	"fmt"
)

// Job carries identifiers needed by the coordinator and worker.
type Job struct {
	ID       string
	TenantID string
}

// CapacityGate owns capacity accounting and waits for a tenant slot.
// A successful Acquire returns a non-nil release function; an error means
// that no slot was acquired.
type CapacityGate interface {
	Acquire(ctx context.Context, tenantID string) (release func(), err error)
}

// JobWorker owns the actual work performed for a job.
type JobWorker interface {
	Run(ctx context.Context, job Job) error
}

// Coordinator owns the order and lifetime of capacity-gated job execution.
type Coordinator struct {
	capacity CapacityGate
	worker   JobWorker
}

// NewCoordinator wires the two components used by a job workflow.
func NewCoordinator(capacity CapacityGate, worker JobWorker) (Coordinator, error) {
	if capacity == nil || worker == nil {
		return Coordinator{}, errors.New("coordinator dependencies are required")
	}
	return Coordinator{capacity: capacity, worker: worker}, nil
}

// Run waits for capacity, runs one job, and returns the acquired slot.
func (c Coordinator) Run(ctx context.Context, job Job) error {
	if ctx == nil {
		return errors.New("context is required")
	}

	release, err := c.capacity.Acquire(ctx, job.TenantID)
	if err != nil {
		return fmt.Errorf("wait for capacity for job %q: %w", job.ID, err)
	}
	defer release()

	if err := ctx.Err(); err != nil {
		return fmt.Errorf("job %q canceled before worker start: %w", job.ID, err)
	}
	if err := c.worker.Run(ctx, job); err != nil {
		return fmt.Errorf("run job %q: %w", job.ID, err)
	}
	return nil
}
~~~

Both components are passed through interfaces required by the caller, and neither the `Job` data nor the call sequence requires the interface-owning package to import a concrete implementation. The coordinator does not hold the slot count, and `Job` has no method that executes rules. When wiring a real application, provide usable implementations; an interface containing a typed nil value is still not equal to `nil`, so do not pass typed nil through the constructor.

## Errors and cancellation follow the right lifecycle

If the gate remains full until the request is canceled, it must receive `ctx` and return a cancellation or deadline error; the coordinator does not call the worker because it never acquired a slot. If the gate grants a slot but the context has already been canceled, the `ctx.Err()` check runs before the work starts and `defer` still returns the slot. This is a best-effort boundary check, not an atomic lock between cancellation and `Run`: the context can be canceled immediately after the check. That is why the worker also receives the same `ctx` and must honor cancellation throughout its operation.

If the worker returns an error, the coordinator wraps it with `%w` and returns it. The release function has already been deferred, so the slot is returned even when the worker fails; the caller can still use `errors.Is` to identify the original error. Releasing the slot does not undo side effects the worker already performed, and the coordinator does not retry automatically. If the worker panics while Go unwinds the stack, the deferred release still runs and then the panic continues; this code does not recover the panic. The gate must ensure that release does not panic and is called once under the contract.

If cancellation happens after the worker has started, cancellation only signals that the work should stop. The worker may already have written data or created a file; the system needs to know whether the operation can be canceled safely, needs idempotency on retry, or must report an uncertain result. A Mediator does not create a transaction, reverse side effects, or turn a call into “exactly once.”

## A coordinator is not automatically a bottleneck

`Coordinator.Run` in this example does not hold a lock and has no shared mutable per-job state. Multiple calls can therefore wait on the gate or run the worker concurrently; calling through a Mediator does not require every job to queue behind the others. Concurrency still depends on `CapacityGate` and `JobWorker`: their implementations must be safe when several goroutines call them. If the coordinator is changed into one goroutine or holds a global mutex while the worker runs, it serializes the flow and can become a bottleneck.

Even without serialization, a Mediator has design costs. Every new cross-component rule can make the central method longer, more aware of component details, and harder to review. A per-tenant quota belongs to `CapacityGate`; report processing belongs to the worker; authorization and input validation belong at the use case boundary; the coordinator only chooses the order and handles exits when acquisition or execution fails.

The number of waiting goroutines is also a resource. If ingress starts one goroutine per job and lets all of them wait forever at the gate, the gate may keep its counter correct while the service still consumes memory and becomes hard to shut down. The queue in front needs a length bound and backpressure or rejection when full; the gate needs context/deadline support. Fairness can be promised only if the gate algorithm actually provides it.

This example assumes the slot is inside the same process. If the gate returns a lease from a remote service, the process could die before `defer release()` runs. Then the design needs lease expiry or renewal, reclamation or reconciliation, duplicate handling, and retry rules. A local closure is not a safe distributed lease. If the system has several unrelated workflows, split coordinators by business boundary instead of turning one object into a home for every rule.

### Check your understanding

A team adds three new conditions to `Coordinator.Run`: which report types a tenant may use, which language the report may use, and the report’s maximum row count. Should all three live in the coordinator? Distinguish the conditions that require orchestration from the component that could own each rule.

**Answer:** They should not all move there just because the coordinator exists. Authorization to use a report belongs to authorization or the use case; row limits and rendering belong to the report service or worker; the coordinator only arranges slot acquisition and worker execution. If report type determines which worker or resource is needed, the coordinator may choose a component under an explicit policy, but authorization and limit details should still be checked by the component that owns them. If every cross-cutting condition keeps being added to one method, the Mediator is taking on too much responsibility.

## Choose Mediator when the communication graph is hard to follow

Mediator is useful when several components need to coordinate and references or direct calls between them would create a dependency graph that is hard to change. It brings the flow into a boundary that can be observed and lets each component focus on its own work. This is especially useful for related UI components, as the book’s example notes.

If two functions have only one simple sequential call between them, a separate interface and coordinator may make the code more roundabout. When you use Mediator, write down which sequence and lifecycle it owns; where mutable data lives; which component decides its own rules; and what happens while waiting, when canceled, or after failure. Compared with [Chain of Responsibility](/en/notes/go/chain-of-responsibility-and-request-policy/), a chain gives handlers successive chances to handle one request; a Mediator coordinates related components within a workflow and does not assume a “first handler that accepts the request.”

For where a coordinator belongs in a Go system, see [Ports and Adapters](/en/notes/go/architecture-ports-adapters-and-data-boundaries/). Next: [Memento and state snapshots](/en/notes/go/memento-and-state-snapshots/).

## Sources

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns,” Mediator, PDF pp.646–647.
- [Go context package](https://pkg.go.dev/context) — deadlines, cancellation, and passing context through a call chain.
- [Go language specification](https://go.dev/ref/spec#Defer_statements) — when deferred calls run on function return or panic unwinding.
- [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — `%w` retains the original error in the error chain.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — context propagation, clarity, and simplicity guidance.

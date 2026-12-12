---
title: "Builder, Prototype, and Complex Configuration"
category: "Go"
tags: ["golang", "design-patterns", "builder", "prototype", "configuration"]
description: "Build configuration in stages, choose who validates it, and understand why a shallow copy does not create an independent snapshot in Go."
updated: 2026-11-27
translationKey: "go/builder-and-prototype-data-construction"
---

A background job needs data sources, labels, a retry schedule, and some metadata. Its configuration may start from system defaults, inherit an organization template, and then receive changes from a request. We need to combine those steps into one coherent value, then have the service check whether the caller may use those sources.

If we put the entire process into one long constructor call, the order and relationships between parameters are hard to see. If we copy a template with a struct assignment and then edit a map or slice, the original and new values may still share the same data. Builder and Prototype solve different problems: **Builder assembles a product in steps; Prototype starts from an existing example.**

You should know [Go structs](/en/notes/go/structs/), [slices](/en/notes/go/slices/), [maps](/en/notes/go/maps/), and [error handling](/en/notes/go/errors/). The earlier note on [object construction and constructor choices](/en/notes/go/factories-and-resource-construction/) explains when Config structs, Builders, and functional options fit; this note focuses on staged construction and copy depth.

## Builder in the book separates construction from the product

In *Head First Design Patterns, Second Edition*, a vacation planner may contain several days, and each day can have different hotels, tickets, meals, or events. Not every guest needs the same structure. Instead of letting the client edit a complex object tree directly, the book uses a Builder that accepts steps such as creating a day, adding a hotel, booking tickets, and finally retrieving a `VacationPlanner`.

The roles answer different questions:

- **Client** knows which planner it wants and issues the steps.
- **Builder contract** lists the steps the client may request.
- **Concrete Builder** knows how to create the real parts and holds the structure under construction.
- **Product** is the completed planner returned when construction ends.

Unlike a factory that often creates a product in one step, Builder separates multistep construction from the product’s representation. The client talks to an abstract builder contract; swapping the concrete builder can produce a different representation without exposing its internal structure, as long as the new builder satisfies that contract. The book also names a trade-off: compared with Factory, the client needs more knowledge of the construction steps and the domain choices behind them. Builder is often useful when the product is complex or a composite structure.

In Go, a Builder does not need to mimic Java’s inheritance tree. A type in an application/service package can hold configuration as it is formed, offer meaningful operations, and then return a plain-data `JobConfig` when `Build` succeeds. Domain rules that depend on system state still belong to the service/use case, not the configuration struct.

## Build configuration in an explicit order

Suppose the system creates a job from three sources, in order of increasing specificity: system defaults, an organization template, and request changes that are allowed. “Later values overwrite earlier ones” is only true for fields whose policy allows overriding; some fields need lists to be merged, while others must report a conflict. Decide the merge rule before constructing the object.

The Builder below checks structural conditions it can know immediately: the name must be present, at least one source is required, and the retry count must be positive. `JobConfig` and `RetryPolicy` contain data only. Builder methods live in the construction flow, while source permissions, current quota, or system state are checked later by `JobService`.

~~~go
package jobs

import (
	"errors"
	"strings"
	"time"
)

var ErrIncompleteJobConfig = errors.New("incomplete job configuration")

type RetryPolicy struct {
	MaxAttempts int
	Delays      []time.Duration
}

type JobConfig struct {
	Name      string
	SourceIDs []string
	Labels    map[string]string
	Metadata  map[string][]string
	Retry     RetryPolicy
}

type JobConfigBuilder struct {
	config JobConfig
}

func NewJobConfigBuilder(name string) *JobConfigBuilder {
	return &JobConfigBuilder{config: JobConfig{
		Name:     name,
		Labels:   make(map[string]string),
		Metadata: make(map[string][]string),
		Retry: RetryPolicy{
			MaxAttempts: 3,
			Delays:      []time.Duration{time.Second, 5 * time.Second},
		},
	}}
}

func NewJobConfigBuilderFrom(template JobConfig) *JobConfigBuilder {
	return &JobConfigBuilder{config: cloneJobConfig(template)}
}

func (b *JobConfigBuilder) AddSource(id string) *JobConfigBuilder {
	b.config.SourceIDs = append(b.config.SourceIDs, id)
	return b
}

func (b *JobConfigBuilder) SetLabel(key, value string) *JobConfigBuilder {
	if b.config.Labels == nil {
		b.config.Labels = make(map[string]string)
	}
	b.config.Labels[key] = value
	return b
}

func (b *JobConfigBuilder) AddMetadata(key string, values ...string) *JobConfigBuilder {
	if b.config.Metadata == nil {
		b.config.Metadata = make(map[string][]string)
	}
	b.config.Metadata[key] = append(b.config.Metadata[key], values...)
	return b
}

func (b *JobConfigBuilder) SetRetry(policy RetryPolicy) *JobConfigBuilder {
	policy.Delays = cloneDurations(policy.Delays)
	b.config.Retry = policy
	return b
}

func (b *JobConfigBuilder) Build() (JobConfig, error) {
	if strings.TrimSpace(b.config.Name) == "" ||
		len(b.config.SourceIDs) == 0 ||
		b.config.Retry.MaxAttempts <= 0 {
		return JobConfig{}, ErrIncompleteJobConfig
	}
	return cloneJobConfig(b.config), nil
}

func cloneJobConfig(src JobConfig) JobConfig {
	dst := src
	dst.SourceIDs = cloneStrings(src.SourceIDs)
	dst.Labels = cloneLabels(src.Labels)
	dst.Metadata = cloneMetadata(src.Metadata)
	dst.Retry.Delays = cloneDurations(src.Retry.Delays)
	return dst
}

func cloneStrings(src []string) []string {
	if src == nil {
		return nil
	}
	dst := make([]string, len(src))
	copy(dst, src)
	return dst
}

func cloneDurations(src []time.Duration) []time.Duration {
	if src == nil {
		return nil
	}
	dst := make([]time.Duration, len(src))
	copy(dst, src)
	return dst
}

func cloneLabels(src map[string]string) map[string]string {
	if src == nil {
		return nil
	}
	dst := make(map[string]string, len(src))
	for key, value := range src {
		dst[key] = value
	}
	return dst
}

func cloneMetadata(src map[string][]string) map[string][]string {
	if src == nil {
		return nil
	}
	dst := make(map[string][]string, len(src))
	for key, values := range src {
		dst[key] = cloneStrings(values)
	}
	return dst
}
~~~

The clone helpers stay with the service/Builder package so copying responsibility is not attached to the model. `Build` returns a value detached from the Builder’s current state; calling `Build` again and then editing the Builder does not change the earlier result. `NewJobConfigBuilderFrom` also separates the template before editing it.

This is not an immutable object in the sense of “impossible to change.” A caller who receives a struct containing maps and slices can still modify them. `Build` only guarantees that its result no longer shares the data regions handled by the clone with the Builder/template at that moment. If a service retains the configuration for background work, the service needs a clear ownership contract—usually cloning at the input boundary—or must require the caller not to modify it after transfer. Do not clone while another goroutine is modifying the map or slice.

## Separate configuration validation from domain rules

In the construction flow above, Builder can detect a missing name, no source, or an invalid retry count. Those are internal conditions of the product being assembled. But Builder cannot decide whether the caller may use `sales/private-ledger` or whether the organization still has quota when the request arrives.

A complete flow might look like this:

1. The composition root loads permitted defaults and a template.
2. Builder applies request changes according to the precedence policy, then checks basic structure.
3. If `Build` fails, `JobService` is not called and no record is created.
4. If `Build` succeeds, the handler passes `JobConfig` to the service/use case.
5. The service checks permissions, source status, and current quota; a domain error stops before storing or enqueuing the job.
6. Only a valid configuration is stored or passed to a worker.

Validation may appear at more than one boundary when each protects a different invariant. Do not repeat the same check just because both Builder and Service have a method named `Validate`. One confirms the assembled structure; the other confirms whether an action is allowed in the current business state. `JobConfig` remains plain data; it does not query sources or call services itself.

## Prototype starts from a sample close to the desired result

Builder helps when we need to assemble a product through several steps. Prototype solves a different problem: we already have a suitable object, and creating a new instance from scratch is complicated or expensive. In the appendix, the game creates a dynamic world: monster characteristics need to change with the landscape and the player’s progress. A bird-like monster may fit an open sky but make little sense when the party descends into underground lairs. Constructors that know every initialization detail and variant would quickly become hard to manage; the book also wants advanced players to create their own monsters. The next page uses a registry to select the fitting prototype and make a copy, so the client does not need to know which concrete class it will receive. The book suggests considering Prototype when a system must create many object types within a complex class hierarchy; copying an object can sometimes be more efficient than creating one. The trade-off is that copying can be complicated: Java uses `clone()`, or deserialization when a deep copy is needed.

Java can use `clone()` or serialization in the book’s example. Go has no general clone operation for every struct. Assignment `dst := src` copies the struct value, but the copy depth depends on its fields. Numeric and string fields are copied as values; arrays copy their element values (but pointer-bearing elements still point to the original objects); pointers still refer to the same object; maps still refer to the same data; a new slice value still refers to the same underlying array. Therefore, “copy the struct” does not mean “copy the entire object graph.”

When adapting Prototype to Go, separate **choosing a sample** from **copying the sample**. If terrain determines the monster type, an application package can look up a suitable template in a registry, call a clone function that knows that data type, and then apply changes for the specific encounter. The template and result remain plain data; lookup, copying, and rule application stay in the application/service layer. There is no need to add business methods to a model or use reflection to pretend Go has a general deep-copy operation.

~~~text
encounter context
        ↓
registry selects a suitable prototype
        ↓
type-specific clone separates fields that need independent ownership
        ↓
service applies changes for this encounter
        ↓
plain-data MonsterConfig
~~~

`NewJobConfigBuilderFrom` below demonstrates a different half of the idea: the caller has already selected a template, and the Builder creates an independent configuration according to its ownership contract. It does not include a registry that chooses among monster types. Add a registry only when the system really needs to select among multiple samples based on context.

`cloneJobConfig` above copies maps, slices, and the slice nested inside `Metadata`. If `JobConfig` later adds `map[string]*Rule`, making a new map still leaves the pointers in both maps referring to the same `Rule`. If `Rule` contains another slice or pointer, the required clone depth extends another level. Cloning must follow the ownership contract of the particular data type; there is no safe universal “deep copy everything” choice.

## Trace a Prototype: change the template without changing the original

Suppose an organization template contains the source `sales/orders`, the label `region=apac`, metadata for the on-call team, and a default retry policy. We call `NewJobConfigBuilderFrom(template)`, add `inventory/items`, and change the label for the new job. The Builder clones the template before editing; `Build` returns a separate configuration.

If we only write `copied := template` and then assign `copied.Labels["region"] = "eu"`, the template’s map also changes. If we make a new outer map but leave `Metadata` as a struct-assigned field, the outer map is separate while the slices in each value may still share backing arrays. With the clone shown here, changing `Labels`, `Metadata[key][i]`, `SourceIDs`, or `Retry.Delays` in the new copy does not touch the original template.

That result applies only to fields that `cloneJobConfig` knows about. Adding a new reference field requires an ownership decision and an update to the clone function. If data is intentionally shared and immutable, sharing it can be correct and save memory; if callers may edit independently or the configuration is a background-job snapshot, clone the mutable regions. Cloning a map does not synchronize access: the caller still has to ensure there is no concurrent write during the copy.

## When should you choose Builder, Prototype, Config, or a regular constructor?

| Choice | Use it when | Cost or decision to make |
| --- | --- | --- |
| Regular constructor | There are a few required parameters and not many state combinations | A long signature or ambiguous zero values can become hard to call |
| Config struct | There is a small group of options and callers can understand each field | Decide defaults, omitted fields, and fields intentionally set to zero |
| Builder | Several related steps produce a variable structure, or construction starts from a template and changes it | Adds state, methods, and call order; the caller still needs to know what the steps mean |
| Prototype | A similar sample exists and creation from scratch is expensive/complex; callers select a sample without knowing its concrete type | Cloning can copy to the wrong depth, preserve unwanted aliases, or cost as much as creation |
| Functional options | An API has a few independent options and wants to keep the default call short | Options may apply in an unclear order or permit ambiguous overrides; they do not replace a multistep process |

Builder and Prototype can be combined: clone a template, then use Builder to apply changes. But if there are only a few simple fields, a clear constructor or Config struct is usually easier to read. A pattern is a choice when it helps control the process or data ownership, not a requirement to make every configuration look “enterprise.”

## Check your understanding: does copying a config with a map make it independent?

No. `copied := config` copies the struct value, but the map field in the copy still refers to the same data as the original. A slice is also a descriptor pointing to an underlying array; changing an element may be visible through both values. With a map containing slices, manually copying the map separates its entries but still requires cloning each slice value. With pointers or objects several levels deep, follow the ownership policy to the required depth. If the snapshot must be independent, clone each mutable region that needs separation; if sharing immutable data is intentional, state that clearly.

## Continue learning

- [Object construction and constructor choices](/en/notes/go/factories-and-resource-construction/)
- [Bridge and Two Independent Axes of Change](/en/notes/go/bridge-and-implementation-variation/)
- [Structs in Go](/en/notes/go/structs/)
- [Slices in Go](/en/notes/go/slices/)
- [Maps in Go](/en/notes/go/maps/)

### Sources

- *Head First Design Patterns, Second Edition*, Appendix: “Builder,” PDF pp. 638–639, and “Prototype,” PDF pp. 650–651.
- [Go language specification](https://go.dev/ref/spec): struct/array assignment copies fields/elements by value but does not recursively clone pointed-to objects; slices contain length/capacity and a reference to an underlying array; map/channel values contain references to data structures; the built-in `copy` copies slice elements up to the shorter length. As of 27 Nov 2026, the specification identifies Go 1.27 as its language version.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, released on 10 Nov 2026, was the current stable release when checked on 27 Nov 2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): handle or return errors explicitly.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): prefer clarity, simplicity, and avoiding unnecessary abstraction; this is style guidance, not a language rule.

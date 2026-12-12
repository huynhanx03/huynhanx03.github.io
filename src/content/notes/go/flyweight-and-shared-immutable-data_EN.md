---
title: "Flyweight and Shared Immutable Data"
category: "Go"
tags: ["golang", "design-patterns", "flyweight", "memory", "concurrency"]
description: "Separate stable data that can be shared from each job’s own state, then reason about memory, ownership, and concurrency."
updated: 2026-11-27
translationKey: "go/flyweight-and-shared-immutable-data"
---

A system running thousands of jobs may use the same large report template: its column list, formatting rules, and output structure. If every job keeps a copy of the whole template, memory grows with the job count even though most of the data does not change. But if TenantID, input values, or progress are placed in the same object and that object is shared, one tenant’s job may observe another tenant’s state.

Flyweight reduces duplicated data by letting many logical objects share some stable data. For that to be safe, we must identify which data is truly shared, which data belongs to each job, who may change it, and how long the shared object lives.

## One object can represent many logical objects

*Head First Design Patterns* sets the scenario in a landscape-design application. Users may place many trees on a large map; each original Tree object stores its coordinates and age, then draws itself using those values. When a customer designs a large residential community, the number of trees slows the application down.

The book proposes keeping a single Tree with no per-tree state. TreeManager stores the state for each virtual tree in a two-dimensional array, then calls Tree to draw each position using the coordinates and age passed in. Thousands of logical trees therefore do not need thousands of identical Tree objects. A good fit assumes they share the same drawing behavior and do not need separate Tree objects to behave differently. The stated benefit is fewer instances and state centralized in one place; the trade-off is that the logical trees no longer carry independent behavior/state inside that Tree object.

In the common Flyweight vocabulary, stable data that can be shared is often called intrinsic state; data that changes for each use is extrinsic state. The book’s Tree example goes further by moving all per-tree state to TreeManager, so Tree is actually stateless. For a backend application, we could keep a template’s schema in a shared object while keeping tenant, runtime values, and results on each job. This is an application of the principle, not a required implementation detail from the book.

## Choose the state before sharing it

Suppose 4,000 jobs need the same template with column names, number formats, and layout. The template does not depend on input data. Each job has its own tenant, report values, row limit, and execution state.

| Data | Example | Suitable location |
| --- | --- | --- |
| Stable schema | Shared column names and formats | Shared template |
| Per-run identity | TenantID, JobID | The job or its execution context |
| Per-run input | The job’s value map | The job; not the Template |
| Progress/result | Rows read, errors, output path | Each job’s own state |
| Permissions and credentials | Who may read which data | Authorization/use case and credential boundary |

A Template should be shared only when jobs really need the same schema version. If a tenant has its own template, do not look it up only by a common name and mix tenant configuration into the same object. The catalog can hold immutable snapshots keyed by tenant/version; the service/use case still makes the authorization decision.

A useful contract is: “the template is fully built before it enters the catalog; once workers can read it, none of its internal fields are changed.” A Job may reference that template, but it must not share the map containing its own values. In Go, assigning a pointer or struct does not make the pointed-to data immutable. The API and ownership flow must leave no write path after the object is shared.

## The catalog holds shared templates; each job holds its own data

The example keeps the column slice inside Template. The constructor copies the input slice so a caller cannot later change its elements by editing the original slice. Internal fields are not exposed; accessors return values. The catalog copies its lookup map once at construction and is then used as read-only data. A Job points to the shared template but has its own runtime map.

~~~go
package reports

type ColumnSpec struct {
	Name   string
	Format string
}

type Template struct {
	id      string
	columns []ColumnSpec
}

func NewTemplate(id string, columns []ColumnSpec) *Template {
	copied := append([]ColumnSpec(nil), columns...)
	return &Template{id: id, columns: copied}
}

func (t *Template) ID() string {
	return t.id
}

func (t *Template) ColumnCount() int {
	return len(t.columns)
}

func (t *Template) ColumnAt(index int) ColumnSpec {
	return t.columns[index]
}

type TemplateCatalog struct {
	templates map[string]*Template
}

func NewTemplateCatalog(templates map[string]*Template) *TemplateCatalog {
	copied := make(map[string]*Template, len(templates))
	for id, template := range templates {
		copied[id] = template
	}
	return &TemplateCatalog{templates: copied}
}

func (c *TemplateCatalog) Lookup(id string) (*Template, bool) {
	template, ok := c.templates[id]
	return template, ok
}

type Job struct {
	TenantID      string
	Template      *Template
	RuntimeValues map[string]string
	RowLimit      int
}
~~~

ColumnSpec currently contains only strings, so copying each struct element is enough to separate the data in this slice; strings are immutable. If ColumnSpec later contains a slice, map, or pointer, the constructor must define ownership for those fields too. Copying the outer slice does not imply that every nested value has been deeply cloned.

The catalog is safe as shown only when it is built completely and then read. A Go map is not safe when one goroutine writes while another goroutine accesses it. If the service needs to update templates while running, build a new version and publish it through a mutex or atomic operation, or protect reads and writes with one clear synchronization rule. An atomic pointer publishes a new pointer; it does not make the old object safe if someone continues to mutate it.

A Job owns its own state. Create a new RuntimeValues map for each job; if a request continues in another goroutine, define who owns the map after enqueue or copy it at the ownership boundary. Do not put RuntimeValues, TenantID, or execution progress in Template and change them before each run.

## Estimate the savings and what remains

Suppose the schema that can actually be shared occupies about 80 KB and 4,000 jobs need it. Keeping one copy per job would use about 320 MB for that schema alone, before accounting for object, map, allocator, and garbage-collector overhead. A shared template keeps one schema copy plus references, while data that is truly per-job, such as input and output, still needs memory for each job.

This is illustrative arithmetic from an assumed size, not a Go benchmark. Real costs also depend on data structure and lifetime: a catalog may keep a template on the heap longer than any job; a pointer adds access cost; lookup maps need maintenance; copies of per-job state still consume memory. If there are only a few jobs or the template is small, the catalog’s management cost can outweigh the savings.

Flyweight is worth considering when many instances repeat a large piece of state, can share behavior, the shared part changes rarely, and sharing does not force each instance to behave independently. If each job edits a template’s column, format, or internal state, we must clone or version it; the benefit then shrinks and aliasing risk grows.

## Sharing immutable data does not solve concurrency by itself

Multiple goroutines can read the same object after it has been fully initialized and published through a synchronization boundary. The important condition is that no writes happen to the shared data afterward. If one goroutine changes a slice, map, or Template field while another reads it, the program has a data race; calling the object a Flyweight does not change that rule.

Two common update choices are:

- **Keep immutable versions:** create a new Template, validate it, then publish the new version. A job already using the old version keeps seeing that snapshot; new jobs can look up the new version.
- **Allow in-place changes:** use a mutex or suitable synchronization around every conflicting access. Measure lock cost and throughput impact under the workload.

Do not lock only the catalog map and then assume the returned Templates are safe. A lock protects the accesses made while it is held; it does not automatically protect other object fields after the pointer leaves Lookup. A race detector can find races in executed paths, but one run cannot prove every path safe.

## When should you use a shared object?

| Situation | Choice |
| --- | --- |
| Many jobs use the same large schema and only read it | Keep one immutable Template in a Catalog; each job owns its input |
| Each tenant has a different schema | Use a tenant-scoped key/version and check authorization |
| A job must edit template configuration | Clone to the needed depth or create a separate version before editing |
| State is small, instances are few, or memory pressure is unmeasured | Keep data with each job; Flyweight is not yet needed |
| Templates are updated frequently | Design publication/versioning or synchronization first |

The useful measurements are not only the number of objects. Look at heap size, allocations, garbage-collection frequency, catalog lifetime, and lookup count under a representative workload. If sharing makes state harder to understand, increases lock contention, or requires cloning on every request, the design may no longer meet its original goal.

## Check your understanding: which fields could mix tenants?

Do not put TenantID, customer details, credentials, RuntimeValues, progress, or a per-run output path in a shared Template. If tenant A’s job writes its TenantID or RuntimeValues into the Template and tenant B’s job reads it later, B can use A’s data by mistake. If the jobs do this concurrently, the shared read/write can also create a data race. The fix is not to add a mutex around every per-job field: keep that state on Job and let Template contain only the structure that is truly immutable. If the schema itself depends on tenant, select it with a tenant/version-scoped key and check authorization in the service.

## Continue learning

- [Builder, Prototype, and complex configuration](/en/notes/go/builder-and-prototype-data-construction/)
- [Slices in Go](/en/notes/go/slices/)
- [Maps in Go](/en/notes/go/maps/)
- [Mutexes, RWMutex, and shared state](/en/notes/go/mutexes-rwmutex-and-shared-state/)
- [Goroutines and task lifecycles](/en/notes/go/goroutines/)

### References

- *Head First Design Patterns, Second Edition*, Appendix: “Flyweight,” PDF pp. 642–643. This note keeps the Tree/TreeManager example, virtual-tree state, reduced instance count, and loss of independence; the Go template example is a separate application.
- [Go Memory Model](https://go.dev/ref/mem): data accessed concurrently by goroutines must be synchronized; data-race-free Go programs have sequentially consistent behavior under the model.
- [Data Race Detector](https://go.dev/doc/articles/race_detector): the detector only observes races in executed code paths.
- [sync/atomic package](https://pkg.go.dev/sync/atomic): Go 1.27.4 documentation for atomic pointer operations; loading/storing a pointer does not make the pointed-to object immutable.
- [Go language specification](https://go.dev/ref/spec): a slice is a descriptor for an underlying array; copying fields is not the same as recursively cloning them. As of 27 Nov 2026, the specification identifies Go 1.27 as its language version.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, released on 10 Nov 2026, was the current stable release when checked on 27 Nov 2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): pass Context explicitly, handle errors, and choose a clear/simple representation.


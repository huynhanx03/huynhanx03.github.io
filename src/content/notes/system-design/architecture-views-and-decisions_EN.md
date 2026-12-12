---
title: "Architecture Views and Decision Records"
category: "System Design"
tags: ["system-design", "architecture", "architecture-views", "tradeoffs", "decision-record"]
description: "Use runtime, data, and deployment views to reason about a backend, then compare options through constraints, evidence, and consequences."
updated: 2026-11-07
translationKey: "system-design/architecture-views-and-decisions"
draft: false
---

A team is building a revenue-report service. A user submits a request, the API accepts the work, data is read, a worker creates a file, and the user downloads the result later. The team has drawn three boxes—“API,” “database,” and “worker”—with a few arrows. That diagram shows some parts, but it does not explain who owns the report state, whether the request waits for the worker, what happens if the worker dies, or where the API and worker run.

That is why we need multiple views of the same system. Each view keeps the details needed to answer a question, while the other views help us check whether the decisions fit together. A diagram does not prove that a system is safe or fault-tolerant; that also depends on constraints, deployment, and behavior when a component fails.

## Each view answers a specific question

This note uses three main views. A **runtime view** tells the story of what happens as a request moves through the system. A **data view** shows what is stored, who may change it, and which location is the source of truth. A **deployment view** places processes and dependencies onto specific machines, deployment zones, or infrastructure services.

We can add a **context and ownership view** to show users, external systems, team boundaries, and who operates each part. This is not one universal taxonomy that every book or organization uses in the same way. The name matters less than the question a view must answer.

All three views use a shared vocabulary—such as API, job, queue, database, and object storage—but they do not repeat the same diagram. Runtime focuses on calls and waiting; data focuses on ownership and changes; deployment focuses on location, replica count, and failure boundaries. When a choice appears in more than one view, we can trace its consequences.

### The 4+1 model looks at architecture from five directions

*Microservices Patterns* introduces the 4+1 model: four views describe structure, while scenarios show how parts within a view collaborate to handle a request.

| View | What it describes | Example in the report service |
| --- | --- | --- |
| Logical | The parts developers create and their relationships | `ReportService`, `ReportJob`, and relationships among classes or packages |
| Implementation | Build outputs: modules and components that can be deployed | Modules containing the API, worker, and shared code; the components released |
| Process | Components while running and how they communicate | The API sends work through a queue for a worker to process |
| Deployment | Which machines host processes and how those machines connect | Which machines or deployment zones run the API and worker |
| Scenarios (+1) | A scenario that shows parts within a view collaborating to meet a requirement | One report request travels from the API to the worker, then returns a status and file to the user |

The model reminds us that architecture is more than a diagram of a program while it runs. In this note, the runtime view is close to the process view; the deployment view partly corresponds to the deployment view; and the data view adds questions about ownership and data lifetime. This is a goal-oriented teaching breakdown, not a one-to-one renaming of 4+1. One scenario can also cross several views: the same request can be described through code elements, processes, and deployment machines.

At a high level, architecture is the system’s constituent parts and the relationships between them. *Clean Code* makes that “shape” concrete as the system’s division into components, their arrangement, and their communication. Its purpose is to support the development, deployment, operation, and maintenance of the product. The book also distinguishes behavioral value—doing what users need—from structural value—how easily that behavior can change. The author argues that structure keeps software “soft”; here, we use that as a design lens, not as a reason to discount correct behavior.

A system may still work with poor architecture, but changing, deploying, and maintaining it can cost more; architecture supports correct behavior but does not create or guarantee that behavior by itself. That is why architecture quality also concerns lifecycle cost and developer productivity.

How we divide those parts and how they interact affect **quality attributes**: scalability, reliability, and security while the system runs; maintainability, testability, and deployability as teams change, verify, and release software. Functional requirements say what the system does; architecture views help us reason about how its structure supports the required qualities. No diagram guarantees those qualities by itself; we need concrete constraints and evidence from deployment.

## Start with users, goals, and constraints

Before choosing components, write down what the user needs to observe. For example, a user requests a report for a month; the source data consists of settled transactions; generating the report can take tens of seconds; and the user accepts receiving a job ID and downloading the result later. This is a product requirement, not proof that we need a queue, worker, or microservice.

Separate three kinds of information:

| Kind | Example in the report service | How to use it |
| --- | --- | --- |
| Goal | The user knows the request was accepted and can check its status | Defines the behavior to deliver |
| Constraint | The report must use settled transactions; only the finance team may download it | Limits valid options |
| Assumption to verify | A report usually takes 20 seconds; demand may rise at month end | Measure or confirm it before treating it as fact |

A constraint can come from the business, data, organization, or operations: response-time targets, regulation, team skills, existing infrastructure, or data ownership. Record its source and confidence. An unmeasured assumption should not be presented as a system commitment.

The note on [backend requirements and quality attributes](/en/notes/system-design/backend-requirements-and-quality-attributes/) goes deeper into turning goals into criteria. This note uses those criteria as inputs to architecture views and decisions.

## Runtime view: follow a request from arrival to result

Follow a request to create report job-42. The client sends a request to the API. The API checks authorization and parameters, writes a pending job to the database, and returns the job ID. A dispatcher sends the job to a queue; a worker receives it, reads matching transactions, creates a file, and marks the job as successful. The client checks the job status by ID and downloads the file when it is ready.

The diagram below follows one report-creation request. The arrow to the queue marks a needed work handoff; the diagram does not select the protocol or durable mechanism that guarantees this handoff.

```mermaid
sequenceDiagram
    actor U as User
    participant API as Report API
    participant J as Job database
    participant D as Dispatcher
    participant Q as Queue
    participant W as Worker
    participant T as Transaction DB
    participant O as Object storage
    U->>API: Request report
    API->>J: Write queued job
    API-->>U: 202 + status URL
    D->>J: Find queued work
    J-->>D: Job-42 details
    D->>Q: Hand off work
    Q-->>W: Deliver job
    W->>T: Read settled transactions
    T-->>W: Rows in scope
    W->>O: Save report file
    W->>J: Mark succeeded + artifact key
    U->>API: Check status / download file
    API->>J: Read status and authorization
    API-->>U: Status or file
```

The runtime view must say which steps are synchronous and which are asynchronous. Does the client wait until the API stores the job or until the file is ready? Does the API return the final result or only acknowledge receipt? Which other services can the worker call? What timeout, retry, or deadline applies to each call? If the queue temporarily cannot accept work, can the API still truthfully say “accepted”?

HTTP `202 Accepted` means the request has been accepted for processing; it does not mean a worker has received the job or the report is complete. In this example, the API responds only after writing the job durably. A dispatcher must find the job again and retry the handoff if the queue is temporarily unavailable; claim, retry, and duplicate-job behavior remain undecided design choices. The `202` status code guarantees none of those things by itself.

An arrow also carries meaning. It might represent a call waiting for a response, a durably published event, a best-effort signal, or only a data-read relationship. If every arrow looks the same, the diagram hides waiting time and delivery guarantees. Label the operation, direction of data, wait point, and important response.

A runtime view usually varies by use case. Creating a report, checking its status, downloading the file, and cancelling a job may travel through different components. One diagram for one flow does not represent every product behavior.

## Data view: identify data and ownership

In this example, the transaction database remains the source of truth for settled transactions. A job database stores job-42’s status, requester, time range, start time, and result. The report file is derived data that can be recreated from the transaction data and the version of the report logic—if the organization actually retains enough input and rules to rebuild it.

A useful data view distinguishes:

| Data | Where it lives | Who may change it? | Can it be rebuilt? |
| --- | --- | --- | --- |
| Settled transactions | Business database | The service that owns transactions | A report must not be treated as their replacement |
| Job status | Job database | API and worker according to defined transitions | Recovery depends on the log and policy |
| Report file | Object storage | Worker creates it; download access is checked | It can be recreated if data and rule versions remain available |

The diagram must distinguish **who may write** from **who keeps a read copy**. If the API and worker can freely edit every status field, ownership is not clear. State which transitions are valid and who can move a job from queued to running, succeeded, or failed. Also record when the data is captured: does the report read current state, a consistent snapshot, or data that may change while generation is in progress?

Do not call a copy the source of truth just because it lives in a database. A cache, index, projection, or file often serves a different read pattern and needs known provenance, update rules, and recovery behavior. The note on [backend requirements and data architecture](/en/notes/system-design/backend-requirements-and-quality-attributes/) introduces system-of-record and derived-data roles; the database notes go deeper into transactions and consistency.

## Deployment view: place processes where they run

A deployment view might show three API replicas across two zones, two worker replicas, a shared managed queue, a separately managed business database, and report files in object storage. Yet the replica count or zone count does not by itself show that the system tolerates failure. We must ask whether replicas truly occupy independent failure domains, what redundancy exists for the queue and database, how access works between zones, and who is on call.

Distinguish the two meanings of “zone” here. Architectural zoning groups functions or services into logical boundaries. A deployment zone is an infrastructure failure domain where processes are placed, such as an availability zone or network region. Two services in separate logical zones may still run on one machine; two replicas in separate deployment zones may still depend on the same database or control plane.

| Component | Illustrative deployment location | Question to record |
| --- | --- | --- |
| API | Three instances in two zones | Does the load balancer remove a failed instance? |
| Worker | Two instances in a separate machine group | Is concurrency bounded, and can a job be received again? |
| Queue | Managed service outside the application cluster | How long are messages retained? What is guaranteed during a zone failure? |
| Job database | Managed database service | How are replicas, backups, recovery, and ownership configured? |
| Object storage | Separate file-storage service | What are the expiration, access, and recovery policies? |

Ownership and reads can be sketched as follows. Arrows labeled read show reads from a source; the other arrows label state creation or updates; the dashed arrow represents a derived file. This is a conceptual data view, not a claim that transactions or synchronization are guaranteed.

```mermaid
flowchart LR
    TX[Settled transactions<br/>Business system of record] -->|read| W[Report worker]
    J[(Job state<br/>Job database)] -->|status and ownership| API[Report API]
    API -->|create queued job| J
    W -->|update state| J
    W -. creates .-> F[(Report artifact<br/>Object storage)]
    API -->|authorize and return| U[Client]
    F -->|download after authorization| U
```

Running workers on different machines can limit CPU contention and allow independent scaling. It also adds a queue, credentials, deployables, and waiting state. If the API and worker run in one container or machine group, deployment may be simpler, but one resource failure can affect both. This choice needs evidence about workload, failure domains, and operational ability; “always separate them” is not a rule.

The deployment view states the intended locations and topology. To claim fault tolerance, we need additional failure assumptions, fallback behavior, exercises, and operational evidence. The note on [capacity, latency, and queues](/en/notes/system-design/capacity-latency-and-queueing/) explains why adding workers does not remove a queue when a dependency still limits throughput.

A deployment view can be drawn by machine or zone as below. Placing two workers in two illustrative domains does not prove that the queue, database, access paths, or control plane are independent too.

```mermaid
flowchart TB
    U[Client] --> LB[Load balancer]
    subgraph ZA[Deployment zone A]
        A1[API replica 1]
        W1[Worker replica 1]
    end
    subgraph ZB[Deployment zone B]
        A2[API replica 2]
        W2[Worker replica 2]
    end
    LB --> A1
    LB --> A2
    A1 --> JD[(Job database)]
    A2 --> JD
    A1 --> Q[(Queue)]
    A2 --> Q
    Q --> W1
    Q --> W2
    W1 --> TD[(Transaction database)]
    W2 --> TD
    W1 --> OS[(Object storage)]
    W2 --> OS
```

## The three views must agree

Suppose the runtime view says that the API confirms a job immediately after writing it to the database, but the deployment view places a non-durable queue as a required step before the API responds. The two diagrams describe different contracts. If the queue or dispatcher fails after the API returns, the job may remain in the database but never reach a worker.

Likewise, the runtime view may show the worker marking a job succeeded after creating its file. The data view must say in what order the file and status are written and what the user sees if the worker stops between the two operations. The deployment view must show where the worker can restart and which data survives the failure. One view reveals what another has left unexplained.

Check the relationships with concrete questions:

- Runtime: who calls whom, which request waits, what data is sent, and what result is returned?
- Data: who owns each fact, who may write it, which version is read, and which copy can be rebuilt?
- Deployment: which processes run together, which failure domains they share, and what data remains after a node stops?
- Ownership: which team operates each part and responds when a boundary fails?

A boxes-and-arrows diagram is only a summary. It cannot answer these questions unless its labels and accompanying explanation record them.

## Connect goals to principles, practices, and constraints

*Building Microservices* distinguishes three levels that connect an organization’s direction to technical decisions. A **strategic goal** states what the organization wants to achieve; an **architectural principle** is a rule that keeps decisions aligned with that goal; a **practice** describes a concrete way to work. For example, the goal is for the finance team to receive trustworthy reports at the start of the day; the principle is that every report must be traceable to its source data and rule version; the practice is to store the job’s time range, snapshot/version, and idempotency key.

The boundary between a principle and a practice can change with scale. A small team may use one shared set of guidance. A large organization may keep a shared principle while allowing teams to use different tools to implement it. The author suggests keeping the number of principles small—fewer than ten is guidance from the book, not a universal standard—and avoiding overlap or contradiction.

Distinguish a principle from a **constraint**. “Every job must have an owner and an observability path” is a reasoned architecture choice. “Deployment is only allowed on platform X” may be an existing constraint; record who set it, why, and whether it can change. Constraints are hard to change, but they can sometimes be challenged. Do not turn a temporary preference into an immutable rule.

Figure 2-1 places three layers side by side to show the path from “why” to “how”:

| Layer | Examples in the figure | Question to answer |
| --- | --- | --- |
| Strategic goal | Scale the business; enter new markets; innovate products or ways of working | What should change for the organization? |
| Principle | Reduce friction and inertia; avoid accidental complexity; keep interfaces and data flows consistent; recognize that there is no “silver bullet” | Which technical choices help reach the goal while keeping the system coherent? |
| Practice | Use HTTP/REST consistently; put a boundary in front of existing systems; avoid direct integration through shared databases; cleanse and standardize data; publish an integration model; deploy small services independently; practice continuous deployment; limit customization of COTS/SaaS products | What will teams do regularly to turn the principle into behavior? |

These are examples in a directional diagram, not one-to-one cause-and-effect pairs or a set of principles that fits every company. One goal may need several principles, and one principle may be implemented in different ways. For example, a published integration interface gives consumers fewer things to guess, while independent deployment reduces waiting between teams. If a practice no longer serves the goal or costs more than it helps, revisit the principle instead of defending it only because it has become a rule.

The “no silver bullets” principle in the figure reminds us that an off-the-shelf solution can provide value early while also creating inertia or accidental complexity. This is not a ban on COTS, SaaS, or frameworks. Compare the time to initial value with later costs in customization, upgrades, and dependency.

COTS means commercial off-the-shelf software; SaaS is software delivered as a service operated by its provider. Limiting deep customization of either can prevent a private fork that is difficult to upgrade, support, and coordinate with the rest of the system.

## Architecture evolves around the boundaries between parts

Software continues to be used and changed after production; requirements, technology, and organizations change too. The architectural role is therefore better understood as maintaining direction and enabling the system to evolve, rather than writing a detailed design in advance and treating implementation differences as team failure.

“Inaccurate Comparisons” explains why we should be careful when borrowing the images of building architects or engineers. Software and its profession are young; requirements can change after release, and the product can be modified to adapt. Buildings face physical laws that code does not face in the same way, so a perfect plan written before work begins cannot predict everything that will happen. The role still matters because architectural decisions affect system quality, working conditions, and an organization’s ability to adapt. The lesson is not that architecture matters less, but that the person guiding it must help teams choose well with incomplete information and keep changing direction as they learn.

Newman compares the role to town planning: planning establishes zones and connections, but does not determine every brick. In a microservice system, the “zones” are services or coarse groups of services. The author recommends particular attention to what happens between boundaries—protocols, contracts, monitoring—while the freedom inside a zone depends on team size, skills, and needs. This is guidance, not a reason to ignore internal quality.

Freedom to choose many technology stacks can help teams select suitable tools, but it raises hiring, operations, and integration costs. Too many communication styles force each consumer to understand too many protocols. A few shared contracts help the whole system fit together; forcing every team into the same framework can remove choice without solving the real problem.

People making architecture decisions need to stay close to the work. Newman recommends that architects spend time with teams and join normal coding work or pair on a regular story. The goal is to understand the costs and obstacles created by a rule, not to approve every line or impose a design remotely. Organizational context and team count determine how often this is needed. This also helps reveal when a constraint reflects one team’s habit rather than a need shared across the system.

The “Coding Architect” box gives one possible cadence: with four teams, an architect might spend half a day with each team every four weeks. This is an illustration of regular involvement, not a schedule for every organization. The goal is to understand normal work by doing it together, rather than relying only on status reports or meetings.

## Services need a shared baseline so the whole system can work together

Service autonomy does not mean every service invents every contract. A “good citizen” has behavior that lets the whole system observe and protect itself:

| Shared area | Example | Why it matters |
| --- | --- | --- |
| Monitoring and health | Metrics with names/labels usable on shared dashboards | Shows health across services |
| Logging | Structured, centralized logs | Helps trace request flows and investigate incidents |
| Communication | A small set of protocols and pagination/version rules | New consumers need not support dozens of variants |
| Integration safety | A separate pool for a downstream and a breaker where needed | A failing dependency does not consume every worker |
| Result semantics | Distinguish success, invalid request, and unknown outcome | The client does not retry incorrectly or mistake failure for success |

The book treats push and scrape as valid metric collection choices; what matters more is that the whole system can use a shared collection method without knowing the internals of each service. For HTTP/REST, “choose HTTP” is not enough: resource, method, pagination, and version conventions also matter.

Likewise, a response needs to distinguish three outcomes: the operation completed; the request was invalid and had no effect; or the service cannot tell whether the operation succeeded because a failure happened mid-flight. If we label the last case “definitely failed,” a client might repeat an operation that already happened. If we call it “successful,” the data may not exist. Contract semantics protect clients and fault-handling mechanisms; API details are covered in [API communication](/en/notes/network/api-communication/).

Status codes must match those outcomes. In the book’s example, a circuit breaker that relies on HTTP status codes can stop working as intended if a service returns `2xx` for a processing error or mixes up `4xx` and `5xx`. Define what each response class means in the contract: work accepted or completed, a request rejected because of its input, and a server-side failure. A `5xx` or timeout still does not prove that an operation was rolled back; if the failure happened after a write, the caller may need to look up the operation or retry with an idempotency key. A circuit breaker cannot repair a misleading contract: it can only act on the signal the service emits.

## Make the right path easy to follow

Documentation helps explain a principle, but a runnable example often shows a team how it applies. *Building Microservices* recommends that an exemplar be a real service in use that gets important parts right, rather than a perfect sample application that no team operates. An exemplar is also a practical test: if no team can use it, the principle or implementation may not fit.

A service template can set up health endpoints, metrics, log configuration, safe HTTP clients, or instrumentation so teams do not repeat the work. But a template creates defaults and may constrain technology choices. If it supports only one language, teams choosing another stack must carry extra cost. A sidecar can move some operational capabilities outside a language library, but it adds a process and communication path.

A central platform group can maintain the default path, but a mandatory framework that grows too large couples services to its release cycle, reduces team control, and adds abstraction. Maintain templates with the teams using them, update them as needs change, and state which parts are required for system risk and which are convenient defaults.

A template should be easy enough to use that teams do not have to fight it; the book warns that a mandatory, cumbersome framework can damage productivity and morale. An organization with several languages may need a template for each stack, but supporting only one stack can quietly narrow teams’ choices. The book’s Netflix example invested in JVM client libraries to standardize fault-tolerance behavior; a sidecar is one way to share that capability across a process boundary, at the cost of another process and communication path to operate. The teams using a template should help own and update it. Shared code reduces repetition but can create version coupling between services; copying template code makes updates slower but avoids that kind of coupling. There is no universally correct reuse strategy.

Dropwizard, Karyon, Hystrix, and Graphite are technologies named in the book’s publication context. Keep the role of a runnable default—health, metrics, logging, and client behavior—in view; evaluate libraries against the system and versions being built today.

## Record a decision with options, evidence, and consequences

A decision is easier to understand when readers can see the question, the real alternatives, why one was chosen, and which costs were accepted. Recording the outcome without the rejected options leaves future readers unsure what was considered.

For the report service, two options are to generate the report within the request or store a job and process it in the background. A decision record can capture:

1. **Context and goal:** a report can take tens of seconds; the user accepts tracking a job.
2. **Constraints:** only settled transactions; download access must be checked; demand has a peak period.
3. **Options:** keep the request open until complete; or return a job ID and finish later.
4. **Evidence and assumptions:** measure report duration, timeouts at each layer, worker capacity, and queue support; label anything not measured.
5. **Choice and reason:** choose a background job because processing exceeds the request budget and users accept a pending state.
6. **Consequences:** the system needs job state, a queue, retries, file cleanup, and a status page; the API cannot promise that the file is ready immediately.
7. **Revisit signal:** report generation stays below the agreed threshold, or queue operations cost more than the benefit.

This is a synthesized record structure for making reasoning visible; the assigned books do not jointly name it as a standard ADR format. The Chapter 1 summary of *Designing Data-Intensive Applications* emphasizes that many architecture questions have several possible answers, each with pros and cons. The structure above helps preserve how we weigh those options; it is not an ADR template supplied by that book. We can also record an owner, review date, and links to dashboards or experiments. Keep the record short enough to update, but do not hide assumptions or important consequences.

## Worked example: move a report job through three views

Illustrative input: a client requests a revenue report for October for account org-7. The API authenticates the caller, checks finance permissions and the date range, then writes job-42 with status queued. The API returns 202 with a status URL. A worker reads settled transactions, creates the file, and records succeeded with a file key. The client queries job-42 and downloads the file if access is still allowed.

### Runtime view

**Client → API: POST report request → job database: create queued job → queue: deliver job → worker: read committed transactions and render file → object storage: save artifact → job database: mark succeeded → client: poll status and download**

The API responds after the job has been durably written under the design assumption; if it only enqueues the work in memory and returns 202, a process restart may lose the job. A worker may receive a job again, so processing it twice must not create two different business states or expose the wrong file. Reliable database-to-queue handoff and idempotency are separate topics; here they are recorded as decisions that cannot be skipped.

### Data view

The transaction database is the source of truth for settled transactions. The job database owns request state. Object storage holds a derived file. The job stores its owner, date range, snapshot or data boundary, status, timestamps, expiration, and artifact key. The file does not replace source transactions. If the report must be reproducible exactly, retain the logic version and enough input to rebuild it.

### Deployment view

The API runs as multiple instances behind a load balancer; workers run separately so they can scale and bound concurrency independently; the queue, databases, and object storage are dependencies outside the application processes. The deployment view must add failure zones, backup/restore policy, service-account permissions, health signals, and alert ownership. If the API and worker share a connection pool or both run out of memory together, separate containers may not provide the isolation we need.

### Decision and limits

Choose background processing because of report duration and user acceptance of waiting; do not choose it merely because “microservices scale easily.” Keep unresolved questions visible: is the queue durable across a zone failure, how many times does the worker retry, when does the file expire, and when is the data read? The diagrams help expose those questions; they do not answer them.

## Change one condition and the choice may change

If reports shrink to below 300 ms at p99, traffic is low, and users need the result immediately on the same screen, synchronous processing may be simpler: remove the queue and job state and reduce dependencies. But the request holds a worker and connection while the report is generated; if data volume or traffic grows, latency may exceed client or proxy timeouts. The 300 ms here is an example assumption, not a universal threshold.

If a later change makes reports take 20 seconds and users still accept checking status, background work becomes more suitable. We must accept eventual completion, failure states, and queue operations. The answer follows requirements and workload evidence, not whichever diagram is fashionable.

## A component diagram is not enough to choose fault tolerance

To decide what failures the system can tolerate, we need at least:

- **Failure model:** which process, node, zone, network, or dependency may fail? Losing a connection differs from a slow response or an unknown outcome.
- **Failure domains:** do replicas share power, zones, credentials, quotas, or a control plane?
- **State and durability:** which data is durable? When does the queue acknowledge a message? To what point can backups recover?
- **Recovery behavior:** how do timeout, retry, redelivery, deduplication, failover, and rollback work?
- **User-visible target:** how many requests may be lost, how long may users wait, and what does the product return while degraded?
- **Evidence:** how will we measure or test whether assumptions hold? Who receives alerts and performs recovery?

A component diagram shows parts and connections; it does not necessarily show failure boundaries, durable state, recovery, or service targets. Transfer question: a diagram contains an API, queue, worker, database, and object storage. What else is needed to choose fault tolerance? Describe the failure and failure domain, what state survives restart, how retries and duplicate jobs are handled, the user target, and recovery evidence. Without those facts, we cannot compare fallback options or know whether extra replicas help in the scenario that matters.

## Keep policy stable while allowing details to change

*Clean Code, 2nd Edition* distinguishes software’s behavioral value—doing what users need—from its structural value, the ability to change the system without breaking its purpose. The author argues that structural value is greater because it keeps software “soft”: behavior can change quickly when component arrangement and connections do not lock the system to one detail. The business policy is “a report contains only settled transactions”; the database, protocol, web framework, and file store are details that let the policy work. Good architecture tries not to make the policy depend unnecessarily on those details.

This does not mean postponing every choice forever or building an interface for every dependency. The book names the database, web server, REST interface, and framework as details that may not need an early decision if high-level policy does not depend on them. If an outside constraint has already fixed a choice, we can still place a boundary so business policy is not locked to that implementation. But if one database meets current requirements and replacing it is outside the material risk, another abstraction can increase the number of concepts the team must understand. Preserve flexibility where a change is plausible or costly, and record evidence for that boundary.

The book's list also asks whether the product needs web delivery at all, how dependencies are resolved, and whether REST, microservices, SOA, or a UI framework must be chosen early. The question is not “which technologies can always be delayed?” Ask whether the business policy truly needs to know the choice. In a backend, consistency, latency, data model, security, or operational requirements can affect outcomes directly; state them as requirements and explicit contracts instead of calling them harmless details.

Deferral helps when it creates time to gather evidence. If the policy already runs behind a small boundary, we can try several databases or web systems to check applicability and performance before deciding. If the organization has selected a database or framework, record that constraint, then ask whether policy can still avoid depending deeply on the integration. The book's goal can be summarized as reducing the number of decisions locked in too early, but only for choices that remain valuable to change; there is no need to preserve an option that requirements have ruled out.

The same book’s “Continuous Design” chapter describes design from analyzing goals, sketching a change, breaking work into pieces, through writing and reshaping code in response to feedback. Its example starts with in-memory storage and separates business logic from storage details when the need changes. We can apply the same thinking at architecture scale: draw the current state, sketch what a change would require, and use estimates and feedback to find boundaries that do not fit; then change the system in verified steps. Go refactoring details are in [safe refactoring](/en/notes/go/refactoring-behavior-and-change-safety/).

The author uses four criteria to examine design continuously: **clarity** (can a reader understand the intent?), **conciseness** (does needless structure add concepts the team must learn?), **confirmability** (can behavior and assumptions be checked?), and **cohesion** (do the elements in a module serve a common purpose?). These are lenses that can pull in different directions, not a score that selects one architecture. For a diagram, ask whether boundary names are clear, whether too many intermediate layers add work, whether failure paths can be exercised, and whether one component combines responsibilities that change for unrelated reasons.

The chapter also follows an example from a Czech-learning application: it first stores words in an in-memory object, then separates word management from storage through a small interface so the implementation can move to another structure or database. The point is not to predict every future database. It is to notice a concrete change and place a boundary where business logic need not know how data is stored. In the work itself, the author moves from a large capability to smaller behaviors, uses tests as live examples of how clients interact, and then improves clarity, conciseness, and cohesion before moving to the next behavior. This is a design feedback loop; detailed TDD and refactoring belong in separate notes.

## Patterns and containers are learning aids, not formulas

*Designing Distributed Systems* introduces a pattern as a general blueprint: it shares a solution and structure without requiring a specific application, technology, or deployment command. Patterns help us learn from others’ decisions, share a vocabulary for discussion, and create reusable components. A pattern still needs to be checked against its context; its name does not prove that it fits.

The introduction places patterns in the history of knowledge reuse: from formalized algorithms, through objects and libraries (including shared vocabularies for object-oriented patterns), to open-source communities. Each step helps later practitioners avoid solving every problem from scratch, but only when they understand the conditions behind the solution. A pattern is a starting point for conversation—it suggests structure, intent, and shared vocabulary—not a replacement for requirements analysis.

Chapter 1 connects this evolution of patterns with changes in systems. Computers moved from special-purpose machines to general-purpose programmable machines; operating systems let programs share one machine; networking led to client–server organization. As the Internet and datacenters connected thousands of commodity machines, applications could consist of different services or replicas working together. Always-on services and rapid traffic growth mean that nearly every application must consider availability, reliability, and scale.

Distribution can help meet those goals when a system is structured well. The cost is greater difficulty in design, implementation, and debugging, along with a higher level of engineering skill than a single-machine application requires. Patterns, practices, and reusable components reduce the work teams must invent themselves, but they do not remove the coordination costs between components.

The book uses Donald Knuth’s *The Art of Computer Programming* to illustrate algorithms presented as knowledge that can be learned and applied beyond one specific machine. As programs and teams grew, algorithms alone no longer described how to organize software. Object-oriented programming brought data, reuse, and extensibility to the foreground; the Gang of Four’s *Design Patterns* named recurring structures and gave teams a shared language for discussing them. When patterns rely on interfaces, teams can implement them as general-purpose libraries used by many programs.

Open-source communities helped spread the practice of developing and sharing those components. Operating systems, drivers, databases, container runtimes, and orchestrators all rely on many shared libraries or components. For distributed-system patterns, the book proposes packaging components as container images with HTTP interfaces so programs written in different languages can reuse them. Broader use helps expose weaknesses; component quality improves when people have the attention and responsibility to fix them.

A pattern also saves time by giving people a shared name for an idea. For example, once a team agrees that a “sidecar” is a supporting container that runs beside the main application, it can discuss responsibilities, communication, and deployment directly. When people use different names for the same structure, the conversation first has to establish whether they mean the same thing. A pattern’s name is useful when people share its meaning and conditions.

The Preface adds why this approach matters: many systems repeat similar capabilities and logic, yet teams often rebuild them from scratch. Reusable components leave more effort for an application’s distinct needs. The book frames those components around containers and orchestration, and assumes readers already know that foundation. Read it as a practical pattern library for containerized systems, not as a complete textbook on distributed-systems foundations.

Today, nearly every application runs on multiple machines and serves users in many places. Developers encounter distributed systems when they build services or integrate cloud services through APIs. Even a simple mobile app may call a cloud API so data appears across a user’s devices. Reusable patterns and components help teams avoid rebuilding similar foundations and spend more time on a product’s distinct needs. Reuse makes practices easier to repeat and share; it does not guarantee a sound design.

The book’s map also shows the scope of its patterns: Chapter 1 introduces the basic ideas; Part I (Chapters 2–4) covers single-node patterns; Part II (Chapters 5–9) focuses on serving patterns; and Part III (Chapters 10–12) covers batch processing. The last two parts can be read fairly independently, while the single-node patterns have broader usefulness. This is a guide to finding chapters, not a complete taxonomy of distributed systems.

The book describes a container as a building block that packages an application and its dependencies; tightly coupled groups of containers on one node form a single-node building block that can be composed into a larger distributed system. The single-node patterns assume their containers are tightly dependent and that the orchestrator can reliably schedule them together on one machine. A group may share volumes, parts of a filesystem, network namespaces, or shared memory depending on the environment. Kubernetes calls a group scheduled together a Pod; similar grouping exists in other orchestrators, though support differs. These are deployment conditions to check before using a pattern, not guarantees that every container is automatically isolated or shares resources.

### Why separate components that still run on the same node?

A container boundary can serve three different needs. Before splitting a component, identify which need the system actually has:

| Need | Example | What the boundary can help with |
| --- | --- | --- |
| Resource allocation | A request-serving API needs low latency; a background configuration synchronizer can wait | Assign separate budgets and priorities. The background process may use idle CPU cycles; under memory pressure, the system can stop the lower-priority work first. |
| Ownership and reuse | A Git synchronization tool may be reused in different web-runtime environments | A small team can own a focused component, expose an interface, and let multiple applications use it without requiring the same programming language. |
| Responsibility and release | An application server and synchronization tool change on different schedules | Each part can be tested, updated, or released with a smaller scope; changing the synchronizer need not require another application release. |

These are capabilities that require concrete configuration and operating practice. A separate image alone does not create separate ownership, resource limits, or independent releases; the API, shared data, scheduling policy, and deployment process must support them. Each boundary also adds configuration, networking, health checks, and debugging work. When containers are tightly grouped for co-scheduling as a Pod, they share a node and may share volumes, a filesystem, a network namespace, or memory when the environment allows; this grouping does not create an independent failure domain.

Choose boundaries from ownership, resource needs, dependencies, and change cadence. Separating parts that can be tested, upgraded, or rolled back independently can make a rollout smaller and easier to control; splitting parts that change together can increase the configuration and coordination a team must maintain.

## Technical debt and exceptions need an owner

Sometimes a team must deliver a feature urgently and cannot follow a principle; sometimes the architectural direction changes and an older design no longer fits. Newman treats both shortcuts and divergence from a new vision as sources of technical debt with ongoing cost. Record the debt, reason for accepting it, risk being carried, and condition for addressing it. Repeated exceptions may indicate that the principle or template does not fit reality.

Governance need not turn into a central group approving every change. The book proposes that representatives from delivery teams look at shared technical risks and choices; an architect may facilitate, but people who operate the systems need a voice. A group can accept a decision even when one person disagrees. Strong intervention should be reserved for serious system risk because overriding a team reduces autonomy and trust. This is a balance between consistency and ownership, not veto power over every difference.

The book adapts a COBIT 5 definition of governance: understand stakeholder needs and conditions, set priorities and direction, then monitor progress, performance, and compliance. In technical governance, that means checking whether the system being built still serves the technical vision—and changing the vision when evidence changes. The group should be led by a technologist, while most members should be people doing the work being governed; together they track risks and revise principles. Architects need to explain decisions, listen to their impact on teams, keep up with technology, and sometimes join the work directly to understand its effects.

Newman also emphasizes building teams: owning a service can help a team member understand its full lifecycle and grow professionally. If every decision and risk response is pulled into a central architecture group, delivery teams lose the opportunity to learn and the reason to take responsibility for their systems. Conversely, granting autonomy without guidance, observability, or operational support leaves teams to carry risk alone. Governance is useful when it shares experience and clarifies responsibility, rather than merely checking compliance.

The chapter’s summary groups this role into six connected responsibilities: keep a clear technical vision aligned with customer and organizational needs; understand how decisions affect users and colleagues; collaborate so peers help shape and carry out the vision; adapt it when needs change; balance shared standards with team autonomy; and help ensure the implemented system follows the agreed direction. This is a continuing balancing act, not a fixed set of rules that can be written once and left alone.

## Check your model by changing one assumption

A deployment diagram shows two workers in two zones. Does that prove that jobs will continue if one zone loses connectivity?

**Answer:** No. We need to know whether the queue is durable and reachable from the remaining zone, when the job was acknowledged, whether the job database can still accept writes, whether the surviving worker has capacity and credentials, and how an in-progress job is retried. Two workers show process count and intended location; they do not prove that dependencies, data, and control planes are independent. To support a decision, define a failure scenario, set a user target, and check recovery through an exercise or operating evidence.

## Books and scope

This note paraphrases sections read directly:

- Sam Newman, *Building Microservices*, Chapter 2, PDF pp.33–48: the evolving architect, zoning, goals/principles/practices, service baseline, integration safety, exemplars/templates, technical debt, and governance.
- Brendan Burns, *Designing Distributed Systems*, Table of Contents, PDF pp.6–9; Preface, PDF pp.10–14; Chapter 1, PDF pp.16–25: the book’s section map; the scope and motivation for reusable patterns in containerized systems; the history and value of patterns, shared vocabulary, reusable components, containers, and groups of containers on one node.
- Martin, *Clean Code, 2nd Edition*, Chapter 21, PDF pp.433–469: continuous design, feedback from examples/tests, and reshaping around needs; Part III opening, PDF p.489, and Chapter 23, PDF pp.490–492: architecture as system shape and lifecycle support; structural value, policy/details, and keeping options open.
- Martin Kleppmann et al., *Designing Data-Intensive Applications, 2nd Edition*, Chapter 1, PDF pp.25–56: used as context for requirements and trade-offs; the main explanation is in [backend requirements](/en/notes/system-design/backend-requirements-and-quality-attributes/), so the chapter is not repeated here.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.64–67: the definition of software architecture, the 4+1 view model, and the role of quality attributes. The 4+1 table is adapted to the report service; runtime/data/deployment is a teaching breakdown, not a taxonomy attributed to the author.

The report-job example and decision-record structure are synthesized teaching material, not an architecture or ADR template supplied by the books. The 300 ms and 20-second values are example assumptions. This note does not claim there is one universal set of architecture views, a default fault-tolerant topology, or that every system needs a queue, container, or microservice.

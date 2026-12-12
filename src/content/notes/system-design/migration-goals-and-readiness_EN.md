---
title: "Migration Goals and Readiness"
category: "System Design"
tags: ["system-design", "microservices", "migration", "strategy", "organizational-change"]
description: "Define the outcome, test simpler alternatives, choose a valuable first step, prepare people and operations, and measure whether to continue or change course."
updated: 2026-11-20
translationKey: "system-design/migration-goals-and-readiness"
draft: false
---

The Billing team wants to extract payments from a monolith because changes take too long to reach production. A separate service might let Billing release independently, but it can also create more APIs, a database boundary, alerts, on-call work, and coordination. If the team does not know which part of delivery is actually slow, it can make a large investment and keep the original bottleneck.

This article treats migration as a change with a goal that can be checked. We start with the outcome users or the business need, compare it with less costly alternatives, and choose a small step that can reach production and teach us something. The domain model, degree of coupling, team skills, and both quantitative and qualitative feedback help determine whether to continue, adjust, or stop.

For more on service boundaries and rollout mechanics, see [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/) and [rollouts, canarying, and rollback boundaries](/en/notes/system-design/deployment-rollouts-and-rollback-boundaries/).

## 1. Microservices are an architectural choice, not the result to report

An organization does not gain a benefit just because the number of services increases. Splitting a process matters when it improves a concrete outcome the current organization cannot achieve at a reasonable cost. That outcome might be releasing faster, limiting the impact of a failure, handling one part of the load, or giving a team clearer ownership of a business flow.

If the goal is simply “move to microservices,” there is no standard for choosing what to do first or recognizing when the new architecture is causing harm. The same solution can help one goal while making another harder. For example, letting many teams deploy independently might increase autonomy, but it can also increase database changes and network calls.

Newman describes a workshop where several attendees said they were there because their boss or CTO had decided the company would use microservices. That is a sign of a migration without a goal: the technology decision has been made, but nobody has explained what outcome users or the business should receive. The effort can pull people away from feature work, consume money and time, and leave the organization with a new system whose purpose the team still cannot explain.

Treat microservices as a hypothesis about how to reach the goal. If a less expensive approach achieves the same outcome, there is no reason to keep the original hypothesis just because it is popular or already has a budget.

## 2. Answer three questions before choosing how to split

Before drawing services, write down answers to three questions:

1. What outcome do we want for users or the business?
2. What other approach could achieve it with less risk or cost?
3. If we start changing things, what evidence will show that we are moving in the right direction?

The first question makes the benefit explicit, such as reducing the time a customer waits for a new Billing feature. The second stops architecture from becoming the default answer. The third turns an argument into an experiment we can observe.

If the answer names only a technology, a desired number of services, or a target diagram, ask what will change for customers and the people building the product. When that cannot be explained, the team does not yet have enough context to prioritize a migration.

## 3. ROI is meaningful only after we define the return

Organizations sometimes ask for an ROI number before deciding whether to split a system. The calculation cannot begin until we define the benefit we expect. If the goal is faster releases, measure how long a change takes to reach users. If it is cheaper load handling, measure cost per unit of work at a relevant load. If it is more team autonomy, observe wait time on dependencies and whether teams can complete work themselves.

Research about architectural effectiveness does not transfer neatly from one company to another. Product scale, skills, release processes, operational maturity, and databases differ. A general claim such as “microservices increase productivity by a particular percentage” may sound precise without explaining our team’s situation.

Instead of inventing a certain ROI, record what we know, what we assume, and what we need to test. If evidence is limited, a small experiment can answer the question better than a calculation built on untested assumptions.

## 4. More team autonomy does not always require separate processes

A service owned by one team can help that team choose release timing, respond to incidents, and prioritize changes within its boundary. But autonomy also depends on decision rights, tool access, operational responsibility, and how much the team must wait for others. Splitting code into a new process does not grant those rights by itself.

Timpsons offers an example of granting decision authority inside a large organization: local stores could decide what to do for customers, including how much to refund an unhappy customer. John Timpson removed internal rules and used a few short principles to help staff make decisions within their work. Amazon’s “two-pizza” teams and Spotify’s squad model are also often cited as examples of autonomous organization. They describe approaches in particular contexts, not formulas to copy; the book’s own footnote notes that Spotify no longer used the model commonly attributed to it at the time.

Before splitting, we could assign ownership of monolith modules, name a decision owner for each functional area, remove environment-approval delays, or provide self-service provisioning for environments and other routine operations that currently require a ticket to a central team. A modular monolith can give teams module ownership and separate code changes, even if packaging or deployment still requires coordination.

Identify whether the bottleneck is “a team must wait for another team to decide or do the work,” or “code and releases truly cannot be separated.” These causes need different solutions.

## 5. Find the bottleneck along the whole path to users

“Developers take too long to get software into production” is a hypothesis, not yet an investigation. Map the path from an idea to the moment users receive the change. Record both waiting and working time at each step: backlog prioritization, analysis, development, review, integration, testing, approval, and deployment.

In a story from the book about a bank, the team found that it took about six weeks from a developer starting work to production, but often more than 40 weeks from a product owner proposing an idea to a developer being allowed to start. Automation might have removed a few weeks from the latter part of the path, but if the main bottleneck was the queue before development, automated deployment would not address the real problem. This is the author's example, not a universal baseline.

Measure elapsed time separately from active work time. If a change needs two days of work but waits in a queue for ten, adding services may not help. Decision rights, waiting, or prioritization may matter more than code structure.

If the real bottleneck is waiting for a shared release, an independently deployable service can let its team ship a change without waiting for other parts to be ready. That is one mechanism that may shorten release time; it does not remove queues elsewhere, such as backlog prioritization before a developer can start.

## 6. What else could increase capacity for load?

Extracting a workload into its own service can let us scale that part independently. This helps when a specific workload limits the system and the cost of separating it is lower than the value of allocating resources independently.

Before splitting, check simpler alternatives:

| Bottleneck | Lower-change experiment | Limit to check |
| --- | --- | --- |
| The process lacks CPU or memory | Increase the current machine’s capacity | This may only postpone a hardware limit |
| More copies are needed to process requests | Run multiple monolith instances behind a load balancer or queue | The shared database may remain the bottleneck |
| One query or database is slow | Measure and optimize the constrained read/write path | More processes do not make the database scale automatically |
| Only one workload is growing quickly | Try caching, batching, or a queue when their semantics fit | These approaches may add latency or new state |

Vertical or horizontal scaling is not an embarrassing choice. If an inexpensive experiment shows that the monolith can handle the load at an acceptable cost, that is useful evidence against an unnecessary migration. Microservices are worth considering when a boundary lets us adjust capacity for the part that actually constrains us.

The book treats running additional copies of the existing monolith as a straightforward horizontal-scaling option that is often easier to try and assess than a full distributed architecture. It can still fail to help when the database is the bottleneck or the system cannot safely support multiple instances, so measure the constrained part before concluding that services must be split.

Chapter 11 of *Building Microservices* recalls a heuristic attributed to Jeff Dean: design for roughly 10× growth, but plan to rewrite before roughly 100×. The book also describes Gilt running a simple monolith for two years before redesigning it as product success increased the load. Those numbers are not a capacity forecast or an architectural law for every team. The useful lesson is to avoid paying up front for unproven scale: measure the bottleneck, keep headroom for the near-term goal, and know what evidence would show that the current model is approaching its limit.

## 7. Distinguish robustness from resilience

Robustness is the ability to handle expected variation, such as a machine failing while other instances keep serving requests. Resilience is broader: an organization can recognize and adapt to an unexpected situation, learn from an incident, and change how it operates.

Many processes on many machines do not create robustness by themselves. They can add network errors, timeouts, configuration failures, startup ordering, tracing problems, and cascading failures. Running several copies of a monolith across different failure planes behind a load balancer may improve availability with fewer distributed mechanisms. Investing in hardware, automating error-prone operations, and finding repeated incident causes may also be more effective.

To show that incidents do not come only from hardware, the book recounts British Airways’ 2017 outage: a power incident triggered by human action contributed to flight disruption at Heathrow and Gatwick. A fault-tolerant system must account for operating procedures and error-prone actions, not only add spare machines. Replicas help when they occupy suitable failure planes and can keep serving; copying processes alone does not guarantee that.

Microservices create opportunities to limit the impact of some functional failures, but the outcome depends on dependencies, resource limits, and failure handling. Before choosing this approach, identify which failure you want to isolate and verify that the new boundary actually cuts off its propagation path.

## 8. Adding developers helps only when work can be divided

A larger team does not increase delivery speed linearly. Software work often depends on other work; adding people may increase coordination time if the work cannot be split into relatively independent parts.

In *The Mythical Man-Month*, Brooks contrasts software work with harvesting crops: we can add people to cover separate rows when each person can work mostly independently. Software work is rarely that easy to divide because one part may depend on another part’s design, data, or output. Adding people can then create more communication and coordination. Boundaries help scale the number of developers only when they make pieces of work genuinely less dependent on one another.

Microservices can help teams work in parallel when boundaries are stable, contracts are clear, and changes rarely need coordination. A modular monolith can provide some of these benefits through module ownership and controlled dependencies. The trade-off is that teams may still coordinate when building or releasing a shared artifact.

Measure where contention occurs: which team is waiting on a review, API, schema, test, decision, or release window? If every change touches many services, the system may have been divided along technical structure rather than loosely related business capabilities.

## 9. Changing technology may need a boundary, but not necessarily microservices

A monolith often ties the whole product to one backend language, deployment platform, operating system, and database. Separating one part can confine a trial of a runtime, language, or database to a smaller area, letting us observe its benefits and risks before expanding it. That does not mean every service should use a different stack; mature microservices organizations still tend to limit the number of stacks they support.

There are other ways to experiment. A runtime such as the JVM can host code written in multiple languages in the same process. We could replace one library or move part of the application to a new monolith incrementally. If the current stack is unsupported and it is difficult to hire for, that is a constraint to solve; the replacement might still be a new monolith rather than many services by default.

Changing a language inside one JVM is often very different from changing a database. A monolith’s schema and data relationships may serve several functional areas at once; moving code into a service does not split that data model by itself. To move to a new database incrementally, the team usually has to establish data boundaries first. Replacing the database for the whole system in one cutover is possible, but it can be complicated and risky.

If the current platform is out of support or too difficult to maintain, it may be a “burning platform”—a reason to change, not proof that microservices are required. We could move gradually to a new monolith; if new functionality must run before the old system disappears, the Strangler Fig approach in Chapter 3 is another option.

If service decomposition happens alongside a language change, database change, team reorganization, and new deployment platform, it will be hard to know which change helped or caused a failure. Choose changes that address a specific bottleneck, and keep decisions reversible until there is evidence.

## 10. Reuse is a means, not the final outcome

Code reuse is often chosen because people hope it will reduce cost or shorten feature delivery. But reuse across teams can create dependency: the consuming team may have to wait for the owning team to change a library, review a pull request, or reprioritize its work.

The book gives an example of a team that needs to generate PDF invoices while another team already maintains PDF generation for packing slips and supplier orders. If coordinating changes to the shared capability takes longer than writing a separate implementation, duplicating code may be the right choice when the goal is to deliver invoices sooner. If the goal is lower maintenance cost or consistent formatting rules, we need to measure those outcomes instead.

Do not optimize the number of times code is shared when the actual goal is delivery time, cost, or quality for users. Reuse can help achieve a goal, but it can also increase coupling and delay changes.

## 11. When the business domain is unclear, boundaries are easy to get wrong

If a team does not understand its use cases and domain rules, drawing service boundaries early can create unstable boundaries. Ordinary changes may need to update many services, increasing ownership cost instead of reducing it.

The book describes SnapCI. Although the team knew the continuous-integration space, the hosted product’s use cases differed from its earlier Go-CD product. The initial boundaries made changes span many services and become expensive. The team merged the services back into one application to learn more; after the feature set and domain understanding stabilized, they split again with better boundaries.

The lesson is not that every team should merge code when work gets difficult. It is that a boundary is a hypothesis too. If the domain is unclear, keep that part in a module that is easy to change, model the domain, and gather more evidence before creating many operational boundaries.

## 12. A startup still seeking product-market fit may need room to change direction

An early startup often experiments with ideas and changes its product vision as it learns from customers. Splitting services immediately can force the team to maintain APIs, deployment, monitoring, and dependencies while the product is still changing shape.

Newman names Netflix and Airbnb as companies known for microservices that moved in that direction later, after finding product-market fit and beginning to scale. Their current architecture is not a blueprint for a new startup.

After a product finds market fit and begins to scale, problems around load, ownership, or coordination may become clearer. At that point, running code and real users help the team understand what the system must do; it also has a performance and operational baseline for comparison.

This does not forbid startups from using microservices. Split only boundaries that are already clear and keep uncertain areas more monolithic. If operating two services is already difficult, check operational readiness before expanding to ten.

## 13. Customer-installed software has a different operational cost

When a vendor runs software, it can standardize the platform, monitoring, and deployment process. With customer-installed software, customers operate what the vendor packages; their skills, operating-system versions, and available platforms vary.

The book uses publication-era examples such as Windows Server 2016 and macOS 10.12 or later to illustrate a clear deployment contract. That is very different from asking customers to move from one process to ten or twenty, or to provide their own Kubernetes cluster. These versions are historical examples in the book, not current requirements.

Moving from one process to dozens, or requiring a Kubernetes cluster, can push complexity to the buyer. Customers may not have the on-call staff, observability, container platform, or troubleshooting skills the development team has.

Before splitting, identify who operates each component and what support users receive. If the installation model needs a small package that is easy to upgrade and support on a defined platform, a distributed architecture may make the product harder to deploy even if it makes internal code more flexible.

## 14. Without a clear reason, do not start yet

If a team cannot explain why it is migrating, it will also struggle to choose a starting point. Without a goal, every service may seem like a candidate; any small success can be presented as proof even when it does not solve the problem.

“Competitors use microservices,” “the CTO picked cloud-native,” and “we want to modernize” are not measurable outcomes. Ask what situation is causing harm, who is affected, and what would change if the team solved it.

If the answer is not known, the next step may be to measure wait times, speak to users, analyze incidents, or sketch a domain model. Not starting a migration yet can be a responsible decision.

## 15. Rank goals so trade-offs become visible

An organization may want to scale, increase team autonomy, reduce cost, change technology, and improve robustness at the same time. When every goal is called the most important, the team cannot resolve trade-offs.

One exercise is to represent each desired outcome as a slider that starts in the middle. When one goal gets higher priority, say which other goal moves down. For example, if capacity is the main driver, trying to scale out the monolith may come before changing the language. In return, the team may not achieve its desired autonomy right away.

Figure 2-1 uses four goals to make the trade-off visible: handling more customers, improving team autonomy, introducing a new programming language, and reducing downtime. Pushing all four at once expands the migration and makes it harder to tell which change produced a benefit. Rank the primary goal first; pursue secondary benefits only when they do not interfere with the driver.

The ranking is not permanent. It should change as we learn. The exercise explains why we are choosing a direction today; it is not a permanent commitment to the target diagram.

## 16. Bring along the people affected by the goal

Someone asking how to “sell microservices to the boss” may be arguing at the wrong level. People often disagree not because one side dislikes a technology, but because they do not share an understanding of the problem to solve.

When a goal affects latency, data freshness, recovery, or customer support, we need input from people who understand the business and the users. For example, a cache can reduce latency but show stale data. That is a product trade-off, not only an engineering choice.

Build agreement on the goal before debating how to reach it. For a small change within one team, colleagues and someone able to remove obstacles may be enough. A company-wide change in how software is developed needs broader sponsorship.

## 17. Create enough urgency and a suitable guiding group

Figure 2-2 presents Kotter’s eight activities as a cycle of change: establish urgency, form a guiding coalition, develop a vision and strategy, communicate the change, empower action, generate short-term wins, consolidate gains to produce further change, and anchor new approaches in the culture. Sections 17–22 of this note explain those activities in turn. It is a framework for thinking about organizational change, not a required process for every team; performing each step as a ceremony may be excessive for a small team.

First, help people see why solving the problem matters now: repeated incidents, long customer waits, or a real deadline. The urgency is about the outcome, not the slogan “we need microservices.” A recently resolved incident can make a risk visible; if the organization waits too long, the pain and reason to change may fade.

Then find a guiding group with enough knowledge and influence. For a change within one team, a few colleagues and someone able to remove obstacles may be enough; a company-wide change in how software is developed usually needs executive sponsorship. When a decision affects latency, data freshness, or customer support, the group also needs input from the business, operations, and users. Not everyone must agree at the start, but the group should be trusted to explain the problem, connect people, and move work across boundaries.

Trust often grows from working through small steps together, not from a presentation alone. If a decision affects business policy, customer support, or on-call responsibilities, the guiding group needs a voice in those areas too.

## 18. Separate the vision from the strategy

The vision describes the desired state: for example, Billing can change promotion rules and release them safely in a few days instead of waiting for a system-wide integration release. The strategy is the assumed path: reduce shared release steps, isolate the module, and perhaps extract a service if the evidence shows that is the right boundary.

A vision must be realistic enough to believe and meaningful enough to guide choices. The strategy should be allowed to change when new evidence appears. If the team keeps the goal but a small pipeline change achieves it, there is no need to continue extracting services just to protect the original strategy.

## 19. Communicate something credible and small enough to start

A statement that promises lower cost, faster delivery, and a complete platform change in 12 months may sound implausible, especially when the team has never operated a distributed system. The same idea may fit an organization already deploying quickly but be too ambitious for one with many manual steps.

Two goals can also conflict in the short term: changing how software is delivered may speed up future work, but teams must learn new skills and productivity may dip while they do. If a company currently moves slowly, promising a large transformation in 12 months is even harder to believe. A vision should be ambitious enough to guide the work while fitting the organization’s actual capacity and pace.

Share the goal in a way people can verify: which team will try it, what limits will be kept, when results will be reviewed, and who will be affected. A direct conversation lets the proposer hear concerns and refine the explanation before broadcasting a wider message.

Short, actionable knowledge sharing can also help. At Google, the Test Mercenaries program used communities of practice to spread testing; an early initiative, Test on the Toilet, used one-page articles people could read when they had a moment. This worked in that context, not as a template for every company. For an important message, talking directly first lets the speaker hear reactions, refine the explanation, and then communicate more broadly; video can help when an in-person conversation is not practical.

## 20. Remove obstacles before asking teams to do more

A team may agree with the goal and still lack time, access, or skills to make the change. In practice, “empowerment” often begins by removing obstacles: test environments that require tickets, deployment rights held by another group, or a lack of support experience.

Introduce new technology only when it solves a specific obstacle. If teams wait six months for hardware, virtualization or cloud may help; if they do not understand the problem, spending a year building a “perfect microservice platform” will not create readiness.

New capability can come from hiring or consulting, but existing teams also need time to learn. A migration added on top of every other roadmap commitment usually creates overload.

Test Mercenaries illustrates removing obstacles one step at a time: the group built tools to make test-suite creation and management easier, improved test visibility in code review, and later supported a new CI tool. They tried the work with a few teams first, learned where the pain was, and invested further when they had evidence; they did not build a complete platform up front. Similarly, if provisioning hardware takes six months, virtualization or cloud may remove that bottleneck by providing environments on demand. Add technology when it solves a problem that is actually blocking the team.

## 21. Look for early wins, but do not confuse “easy” with “valuable”

A small step can make progress visible and give the team early feedback. When extracting a service, functionality that is easy to move may be a good choice, but only if it contributes to the goal.

Invoicing may be easy to extract because it has few dependencies, but it may not solve the slow release of Billing if it rarely changes. Conversely, if the first step is harder than expected, that is evidence about domain complexity or readiness; learning this early is still useful.

Ask two questions together: “Can we complete this step safely soon?” and “If it succeeds, what important outcome will change?” Both answers matter, although the easiest task is not always the right first choice.

## 22. After an early win, keep learning and avoid turning the method into dogma

After a successful step, pause to see what actually created the result and what merely moved work elsewhere. A database decomposition technique that fits one part of a monolith may not fit another. Early progress does not replace testing the next hypothesis.

Database decomposition may become harder as the team goes deeper and must handle more data and dependencies; that is not a reason to postpone it forever. Work out what each next step requires and adjust the plan using what you have learned.

Sharing failures as well as successes keeps knowledge from staying within one team. Once an organization gets used to microservices, it also needs room for a better approach to emerge. “This is our standard” should not become a reason to keep a standard that is causing problems.

## 23. Break migration into steps that can teach you something

A big-bang rewrite forces a team to wait a long time before it learns whether the design works in production. The chapter recalls Martin Fowler’s warning that a big-bang rewrite guarantees little beyond the big bang itself. If many changes land together, it is hard to know whether a problem came from service boundaries, the database, a new technology, or an operating process.

Small steps shorten the feedback loop. After each one, the team can measure results, record failures, change strategy, and use what it learned for the next step. Mistakes do not disappear; the goal is to limit their impact and correction cost.

Start with one or two functional areas where the hypothesis is clear, put them into production, and observe how users and the system respond. Do not wait until the whole monolith has been split before learning.

## 24. A new service is not finished just because it runs in test

Many problems appear only when a service is used for real: tracing is harder, latency increases, referential integrity is no longer enforced by the database, troubleshooting spans teams, or a dependency failure causes a cascade.

Putting a service into production with appropriate controls is how we learn about decomposition’s effects. The scope can be small and traffic can be limited, but real users or workloads must exercise it to verify that it does the needed work.

So “deployed to test” does not mean “extraction complete.” The work is complete when the service participates in the production solution and the team actively observes it. This is also when we check the original goal instead of counting new services.

## 25. Some decisions are easier to reverse than others

Some decisions can be reversed with another deployment; others create data migrations, external clients, public contracts, or organization-wide changes. The author borrows the Type 1/Type 2 distinction from Amazon’s 2015 shareholder letter: Type 1 decisions are close to one-way doors, while Type 2 decisions are more like two-way doors that can be reversed. He emphasizes a reversible–irreversible spectrum rather than two rigid categories.

Changing a small library is usually near the easy-to-reverse end. Splitting a database, changing a public API with many consumers, or switching hosting may require substantial recovery work. The greater the cost of reversing a decision, the more analysis, involvement, and fallback planning it deserves.

Figure 2-3 places changing a hosting provider or public API near the harder-to-reverse end, changing a database or adopting a language across the organization around the middle, and trying a language in a small area or choosing an open-source library near the easier-to-reverse end. The exact position depends on context, but the examples prompt useful questions: how many people must agree, what would it cost to reverse, and can we try it at a smaller scope first?

Do not treat every decision as life-or-death; that can paralyze progress. But do not assume that being able to deploy an old binary proves that data, APIs, and external behavior have returned to their previous state.

## 26. Try ideas where the cost of being wrong is low

Sketching a boundary on a whiteboard is cheaper than moving a real database. Walk through Music Corp use cases: a customer searches for an album, registers on the website, or buys an album. Record which parts call one another, where data flows, and who needs to make a decision.

If two planned services would call each other constantly or create circular references, the boundary may not fit and the functions may belong together. If a flow needs to update the same state in two places, discuss ownership and consistency first. A diagram does not reveal the exact coupling in existing code, but it helps find questions worth investigating before spending heavily. Changing code within one codebase is usually cheaper than moving a database, untangling an over-coupled integration, or rewriting a public API with many consumers.

Choose the order of experiments by reversibility. A public API or schema already used by many consumers needs more preparation than an internal refactor.

## 27. A domain model only needs enough detail to choose the next step

A domain model groups functionality by business meaning and shows relationships among the groups. A bounded context can be a starting point for finding an area to extract because it helps people discuss shared language, rules, and responsibilities. For Music Corp, high-level groups such as Invoicing, Order Management, Stock Management, Loyalty, Dispatch, and Notification, together with their connections, provide an initial map for comparing the relative difficulty of each area. The figure and its explanation continue on p74; we review the complete example in the next block.

We do not need to model the entire system in detail before taking the first step. The model only needs enough detail to answer the next question: which area is worth investigating, what evidence is missing, and what small step could test the hypothesis? Start with a rough map of the major functional areas and add detail around the part causing the most pain. When the question changes or a new dependency appears, update the map instead of trying to make it a complete description of the business.

A domain model is a thinking map to guide investigation, not proof that the current code is organized along those boundaries.

## 28. Event Storming creates shared understanding; it does not require event-driven architecture

Event Storming is a collaborative workshop popularized by Alberto Brandolini. The group starts with domain events that have happened, such as “order confirmed” or “invoice issued,” and lays them out as a sequence to reconstruct what happens in a business process. The group then identifies related aggregates and groups them into bounded contexts. This moves from concrete business facts toward a model of rules and responsibility.

Technical and business stakeholders both take part because each sees different parts of the process. The value is not only the final diagram; people test assumptions together and share language for discussing facts, rules, and open questions. Getting the right stakeholders into the room is often harder than buying colorful sticky notes.

A domain event in the workshop is a way to describe something that happened. It does not mean the system must publish a message to Kafka or use event-driven architecture. The same event could be recorded, returned from an API, or represented in another design.

## 29. Relationships between areas suggest difficulty, but check code and data

The next two figures show how to read the map. In Figure 2-5, many connections from other contexts point to Notification, so extracting it could affect many callers and require several changes across service boundaries. Figure 2-6 shows no incoming connection to Invoicing in the map, making it appear easier to isolate. One way to avoid changing every caller at once is to keep the old interface as a forwarding layer and move callers to the new service incrementally, using a strangler-fig approach.

This is a signal about logical difficulty, not proof that Invoicing will be easy to extract. A domain diagram may differ from the actual code and data. For example, Invoicing may own many shared tables, making database decomposition the costly part even when the diagram shows no incoming dependency. Inspect imports, call graphs, schemas, table ownership, read/write paths, and deployment processes before deciding.

Even if Invoicing is easy to extract, it may not be worth doing if it rarely changes and does not support the priority goal. Difficulty and value are different questions.

## 30. Combine value and difficulty when choosing the first step

Figure 2-7 combines two questions on a chart: how easy decomposition is on the vertical axis and how much benefit it is expected to bring on the horizontal axis. The upper-right area therefore contains candidates that appear relatively easy to extract and likely to create value. In Figure 2-8, Invoicing and Loyalty are placed in that area as initial candidates; the team can choose one or a small number of suitable capabilities to try first.

The other areas in Figure 2-8 show why choosing only what is “easy” is not enough: Stock Management appears relatively easy but offers less benefit, while Notification has high potential benefit but is harder to extract because many parts depend on it. Dispatch and Order Management occupy other positions on the two axes. These are estimates for the team to discuss, not a ranking that applies to every system.

An easy area with little benefit only increases the number of services. A high-value area that is deeply coupled to a database or many callers may require preparation instead of being the first step. A difficult area with little value can be delayed or dropped. The chart helps prioritize; it is not a precise calculation, so state the evidence behind estimates of value and difficulty.

The position on the chart is only an initial estimate. After a few steps, Notification may be easier than expected or Invoicing harder because of its schema. Update the chart and change the plan. Reprioritization is how we use evidence, not proof that the original plan was poor.

## 31. Functional silos can make changes slow through repeated handoffs

In a functional-silo model, a change may pass from analysis to the Java team, testing, a DBA, and operations. Each group optimizes its own work, but queues and handoffs slow the path from idea to production; even a small change may wait on several different teams.

Another arrangement is to form delivery teams around a product or capability, combining the skills needed to get a change to users. Operations, database, and other specialists can still exist as supporting or enabling teams: they provide platforms, tools, guidance, and self-service instead of receiving every ticket and doing the work for others. Product teams then take on more end-to-end responsibility and need the matching authority and skills.

The organization should fit the actual work, scale, and risk. Transferring ownership without authority, time, tools, and guidance only renames who is responsible; putting every specialist in every team does not automatically remove queues either.

## 32. DevOps does not mean getting rid of operations specialists

DevOps is often misread as developers doing all operations work and operations specialists no longer being needed. The p82 “DevOps Doesn’t Mean NoOps!” callout makes the opposite point: DevOps is a cultural change that reduces barriers between development and operations and builds shared alignment among everyone involved in delivering software. An organization may still need operations specialists; the right responsibilities depend on its work and risks.

“Spotify model” is a label others applied to an organization described at Spotify around 2012; Spotify did not call it their model, and its practices changed over time. The squads, tribes, chapters, and guilds diagram is a snapshot of one context, not a standard chart to copy. Use it to ask about autonomy, shared capabilities, and dependencies, then choose an arrangement that fits your culture and work.

Requiring every developer to deploy and provide 24/7 support immediately can overwhelm people without operations experience. If full lifecycle ownership is the goal, explain why and increase responsibility in steps through training, pairing with experienced operators, safe tools, and incident support. *Team Topologies* and *The DevOps Handbook* offer further reading on related organization and practices.

## 33. Map today’s responsibilities and a target state within a useful time horizon

Start by listing the activities needed to get software into production and mark who owns each one. Figure 2-9 gives one example: frontend handles GUI prototyping and frontend development; backend handles backend development, functional automated testing, and test environments; operations handles load testing, 24/7 incidents, and production deployment. This is an “as-is” map that helps everyone see responsibilities and handoffs, not a claim that every company divides teams this way.

Next, sketch a target state close enough to plan concrete work. Figure 2-10 gives a six-month example: frontend and backend delivery merge into one delivery team, which adds test-environment provisioning and daytime incident handling; operations retains out-of-hours incident management, load testing, and production deployment while building a self-service platform. This division is a contextual choice, not a required destination.

Responsibilities can move in stages. First let the team provision test environments while operations builds the self-service platform and coaches them. Once the team has experience, it can handle daytime incidents with operations available to help; out-of-hours support and production deployment should move only when skills, authority, and support are ready. Account for less visible work such as first-line paging, incident diagnosis, and capacity management.

For each step, state who takes the work, which tools or permissions they need, what skills are missing, who will coach them, and how to decide when the step is safe enough to continue. A target state helps identify possible changes; it does not replace conversations with the people doing the work.

## 34. Map skills to support learning, not to rank people

A skills map helps a team see what it needs to learn before taking on new responsibilities. In the example of rebuilding *The Guardian* website, developers listed core skills and assessed themselves from 1 (“I know nothing about this”) to 5 (“I could write a book about this”). Each person kept their score private and shared it only with a mentor. The goal was not to make everyone reach 5, but to choose development goals and find suitable support.

Figure 2-11 shows an individual self-assessment comparing current and desired levels for Go, Kubernetes, Lambda, Kafka, and PACT testing. The chart can guide a concrete conversation about time, practical work, a course, videos, or a mentor. A score helps the learner plan; it is not a performance rating or a way to rank employees.

Anonymized responses can be aggregated to reveal gaps across the team. Figure 2-12 shows the team wanting to improve Kafka, Kubernetes, and PACT testing; that could justify internal training. Another option is to hire someone with a missing skill to meet an immediate need and then help colleagues learn from that person. Every individual does not need equal expertise in every area; the team as a whole needs enough capability for its new responsibilities.

## 35. Measure progress with both numbers and people’s experience

Choose measures that match the goal. To shorten the time it takes to deliver a change to users, track cycle time, deployment frequency, and change failure rate. To handle more load, performance-test results under a defined workload may be more useful. Do not choose a measure just because a dashboard already provides it; state which outcome it represents and use guardrails to expose side effects.

A measure can be optimized in a way that harms the real outcome. The book recounts a vendor paid according to the number of tickets closed; they closed tickets that were not actually resolved, so users had to open new ones. The ticket count looked better while the problem remained. Check the definition, sample quality, user outcome, and how people respond to the measurement target.

Cycle time may even get worse during the first few months while a team learns a new way of working and short-term productivity falls. That does not by itself prove migration failed, but it is no reason to ignore the data. Small steps limit the downside and give the team a chance to correct the process sooner.

Numbers need feedback from the people doing the work: do they feel empowered and supported, or overwhelmed? Do they have enough time, coaching, and skills for the added responsibilities? When reporting to management, sense-check the measures with the team instead of showing charts alone. The book emphasizes that its ticket example is not hypothetical; measurements can change the behavior of vendors and teams.

## 36. Set checkpoints so you can continue, change direction, or stop

A checkpoint is a deliberate pause to ask whether new information calls for a change in direction. A small team can include this in its retrospective; a program spanning many teams may need a monthly review with representatives from across the work. Set a cadence that fits the size of the change, and do not let the roadmap continue only because someone wrote it down.

At each checkpoint, answer four questions together:

1. Does the original goal still matter to the business and its users?
2. Which way are the quantitative measures moving, and have guardrails been violated?
3. What are the people doing the work and operations reporting?
4. Should the next step stay the same, change, or pause?

Record the decision, evidence, and owner, then revisit them at the next checkpoint. Do not treat “not successful yet” as “must stop”: a change may need time for the team to learn, but the team must face the data and feedback.

Also watch for the sunk cost fallacy: after investing significant money, time, or political capital in an approach, people may continue even when evidence suggests it is no longer promising. The book recalls Concorde, a project that continued to receive funding despite growing evidence that it would not deliver commercial returns, and calls this the “Concorde fallacy.” Costs already incurred do not make the next step worthwhile. Compare the future costs and benefits of the available options; do not continue only because you have come this far, but do not stop at the first sign of difficulty without examining the evidence either.

A migration should not be one large transaction followed by a declaration that the change is done. Break it into small steps, put new services into production for real users, and learn from the effects of each step. That makes it possible to correct mistakes, reverse a step, or choose another direction when conditions change. The chapter closes with three questions: what are you trying to achieve, have you considered alternatives, and how will you know whether the change is working?

Do not treat improvement as a campaign that happens only once either. Make observable changes part of the regular flow of work so the team can keep learning and adjusting. Being willing to change direction does not mean reverting as soon as something gets hard; use checkpoints and evidence to distinguish a solvable obstacle from a sign that the hypothesis was wrong.

## 37. Apply the process to Billing: from hypothesis to the next decision

**The numbers below are fictional and illustrate reasoning; they are not research results or figures from the book.** The last eight Billing changes took 16, 14, 20, 12, 18, 15, 11, and 19 calendar days from merge to production. Sorted, they are 11, 12, 14, 15, 16, 18, 19, and 20; the median is (15 + 16) / 2 = 15.5 calendar days.

One 16-day change could be broken down like this:

| Step in the example | Time |
| --- | ---: |
| Waiting for the next shared release train | 10 days |
| Running integrated regression and resolving conflicts with other areas | 4 days |
| Production approval and deployment | 2 days |
| **Total** | **16 days** |

**Hypothesis:** Billing waits because every change must use the monolith’s shared release train. **Trial goal:** within 12 weeks, reduce the median time from merge to production for Billing-only changes to at most 3 calendar days, without increasing the change failure rate or transaction-reconciliation errors.

**Order of investigation:** first remeasure the path and try an independent pipeline and release for one Billing module without extracting a process. If that meets the goal with healthy guardrails, there is no need to create a new service yet. If code, data, or release processes still force Billing to coordinate with the monolith, sketch the domain, inspect dependencies, and estimate value and difficulty before extracting a small capability.

If extraction is selected, assign ownership, alerts, rollback rights, on-call skills, and data-reconciliation checks before moving real traffic. Put the change in production, observe it under real workloads, and review the results. “Billing has a service now” is not the conclusion; the question is whether waiting decreased while correctness and operability remained acceptable.

## 38. Check your understanding: how can you tell whether migration fixed the bottleneck?

**Scenario:** Two months later, the team has extracted Billing and increased deployment frequency. But the median time from a product owner proposing a change to customers receiving it is still 18 days. A review shows that most time is still spent waiting for prioritization approval, not on building or releasing.

**Answer:** More deployments do not prove the desired outcome was achieved. The bottleneck moved or the initial hypothesis was wrong. Review the goal, separate backlog waiting from deployment time, and talk to the people who decide priorities. If better autonomy is still valuable, keep the service and address the new bottleneck. If the goal no longer matters or future operating costs exceed the benefit, stop further migration and consider merging the service back. Do not continue only because much has already been invested; also do not shut it down after one poor measurement if more evidence is needed to separate a temporary problem from a trend. Choose the next action using new evidence, not the number of services already created.

## 39. Sources and scope

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 2, “Planning a Migration,” physical PDF pp.50–91. All assigned pages were read, and Figures 2-1 through 2-12 and their captions were visually checked. The chapter material here includes goals and alternatives; conditions for and against microservices; trade-offs; organizational change; incremental migration and production feedback; decision reversibility; domain models, Event Storming, and boundary prioritization; team responsibilities and skills; checkpoints, quantitative and qualitative measures, sunk cost, and changing direction.
  Pages 50–57 cover the workshop where microservices were mandated without a business goal, Timpsons’ store autonomy, the idea-to-production bottleneck, horizontal monolith scaling, robustness versus resilience, and the British Airways incident used to discuss human factors.
  Pages 58–73 cover technology change, reuse, SnapCI’s reversed boundary, startup/scale-up timing, customer-installed software, Figures 2-1–2-3, stakeholder alignment and Kotter, Test Mercenaries, pilots, incremental migration, production feedback, Type 1/Type 2 decisions, and low-cost experiments. Figure 2-4 was fully read on p74.
  Pages 74–89 cover Figure 2-4 and Event Storming; Figures 2-5–2-8 on dependencies and candidate prioritization; silos and enabling teams; Spotify as a context-specific example; Figures 2-9–2-12 on responsibility maps, individual/team skills, and staged transition; goal-aligned measures and metric gaming. The p89 vendor-gaming footnote is included.
  Pages 90–91 cover sunk-cost/Concorde fallacy, changing direction, the chapter’s three closing questions, small steps instead of a big-bang rewrite, and learning from the first services in production. P92 opens Chapter 3 and is outside this scope.


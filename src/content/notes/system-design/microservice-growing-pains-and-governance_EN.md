---
title: "When Microservices Grow: Ownership, Contracts, and Operations"
category: "System Design"
tags: ["system-design", "microservices", "governance", "observability", "testing"]
description: "Recognize the pressures that often appear as services and teams grow; choose ownership, contract, reporting, testing, platform, and operational practices from real signals."
updated: 2026-11-24
translationKey: "system-design/microservice-growing-pains-and-governance"
draft: false
---

When a monolith is split into services, a team can deploy part of the code more independently. In return, one user request may cross several processes, data may live in several places, and each team sees only part of the system. A change that once needed one build can now affect APIs, reports, test pipelines, local environments, and on-call schedules.

This chapter treats microservices as a dial rather than a switch. More services can give teams more autonomy and more independent releases, but they also create more contracts, data flows, processes, and opportunities for partial failure. We will learn to recognize these “growing pains” and choose practices that fit the problem in front of us. The chapter is a map of warning signs and when they may appear, not a complete solution to every problem; the author notes that many topics receive deeper treatment in *Building Microservices*.

For foundations on service boundaries and independent deployment, read [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/). [Communication contracts between services](/en/notes/system-design/service-communication-and-contract-boundaries/) explains contracts in more depth; [distributed testing](/en/notes/system-design/distributed-testing-and-contract-confidence/), [deployment and rollback](/en/notes/system-design/deployment-rollouts-and-rollback-boundaries/), and [observability, SLOs, and incident reasoning](/en/notes/system-design/observability-slos-and-incident-reasoning/) cover the individual mechanisms.

## 1. Adding services is like turning a dial, not flipping a switch

A microservice architecture does not arrive in one day. As the number of services grows, a team may gain autonomy or release parts independently; at the same time, it has more points that need coordination. A change can affect another consumer, a new call adds a place that can time out, and every new process must be configured, observed, authorized, and operated.

So the question is not only “Should we use microservices?” We must also ask what stage the system is at, which difficulties have actually appeared, and whether the team can handle the added cost. More services do not create benefits by themselves if processes, ownership, and tools still assume the whole system is one application.

## 2. Service count is a rough signal, not a maturity milestone

Figure 5-1 in the book places some problems in bands of roughly 2–10, 10–50, and more than 50 services. The author explicitly calls this an experience-based sketch, not a precise statistical forecast. “Number of services” mostly means logical services; one service may run as several instances.

More specifically, the figure places **breaking changes** and **reporting** in the 2–10-service band, typically owned by one or a few teams; **ownership at scale**, **developer experience**, and running too many things in the 10–50 band; and global-versus-local optimization and orphaned services above 50 services, with more teams or developers. Robustness/resiliency and monitoring/troubleshooting span several growth levels rather than waiting for one fixed count.

Timing also depends on interaction complexity, organizational size, technology choices, latency, and uptime requirements. Coupling can make a problem arrive earlier: two services that call each other heavily can be harder to test and trace than many services with clear boundaries. Treat the bands as prompts to look for signals, not thresholds that require Kubernetes, a platform team, or an organizational redesign.

## 3. Ownership here means responsibility for changing code

This chapter focuses mainly on code ownership: who may change a service and who decides whether that change fits. It is not the same as deployment rights, first-line support, or on-call responsibility. Those operational responsibilities also need owners, but they are separate questions.

If a service has dozens of consumers and nobody reviews changes, a seemingly local line of code can break a business flow. A clear owner provides a place to review changes, answer questions, preserve the service’s direction, and maintain its contracts.

## 4. Three approaches to code ownership

Three models give us a vocabulary for how teams work:

| Model | Who can change the code? | Common coordination |
|---|---|---|
| Strong ownership | The owner decides; outsiders submit a change for review | Pull requests or an owner-led review process |
| Weak ownership | Many people may change it; contributors are expected to talk with the owner | Prior discussion and review by team agreement |
| Collective ownership | There is no individual owner; anyone may change any part | Requires a strong shared understanding |

The label does not tell us which model is best. The important question is whether it fits the number of people, their distribution, the rate of change, and their ability to share an architectural understanding.

## 5. Collective ownership breaks down when shared understanding cannot keep up

A small, co-located team that talks often may sustain collective ownership because people know what is changing and why. The author says the model may still work for a co-located group of around 20 developers; this is his experience, not a hard limit. As the number of people grows or teams spread out, it becomes harder to agree on what a good change looks like. Newcomers may not know which service calls are allowed, which data should stay private, or which technical direction has been agreed.

The book describes a fintech company that grew from about 30–40 developers to more than 100 without assigning responsibility for parts of the system. Teams exposed data and added point-to-point calls ad hoc, leaving a tangled distributed monolith. One developer called it a **colander architecture**: a colander is a perforated bowl used to drain pasta, and each change “punched another hole” by exposing data or adding direct calls. The author stresses that this kind of tangle is often harder to undo in a distributed system because disentangling its connections costs more than in a monolith. This is a reported story, not a universal headcount threshold.

## 6. Strong ownership can coexist with team autonomy

In a multi-team organization, each team can own a clear group of services and a domain. Team members may still change code collectively within that boundary; strong ownership mainly gives changes from outside the team a place to be reviewed and someone to preserve the service’s direction. The author observes strong ownership at large multi-team organizations with more than 100 developers; this is an observation, not a required threshold.

A team that owns a capability close to a product area can build domain knowledge and focus on that part of the business. Product owners or domain experts working with the team help technical choices stay connected to customer outcomes. Clear ownership does not mean only one person may change the code; it means responsibility does not disappear between teams. Chapter 11 of *Building Microservices* connects this to isolation: when one service can fail with fewer effects on others, the technical boundary reduces the coordination that service owners need to do together. Autonomy still needs clear contracts, real operational ownership, and deliberate dependency handling; splitting services while leaving them in one large shared failure domain does not provide the expected isolation.

## 7. Every service has a contract, even when it is not written down

A service consumes functionality from another service or publishes functionality for consumers. That relationship creates a contract: payloads and call methods, but also expected behavior. Consumers may depend on result ordering, error handling, pagination, or the meaning of a status even when the provider team has never documented it.

Signs that a contract is being broken include production outages immediately after a deployment and teams frequently coordinating lock-step releases so a provider and consumer change together. An outage after release suggests the incompatibility was not caught early enough; without a fast rollback mechanism, the impact can be severe. These failures usually appear soon after release unless the changed part of the contract is rarely used. An occasional coordinated release within one team may be reasonable; if several teams always have to wait for one another, independent deployability has weakened. The book warns that if an organization has no deliberate way to manage contracts as its consumers grow, the cost of breakage can make microservices unsustainable.

## 8. A breaking change can be structural or semantic

Changing a field from an integer to a string is an obvious structural break. Keeping the type but changing its meaning from “amount before tax” to “amount after tax” also breaks the contract, even though the schema remains valid. Likewise, an API that still returns HTTP 200 but moves an order into the wrong state has changed behavior.

Schema checks can detect structural changes. The book illustrates this with a `calculate` method that used to accept two integers and now accepts only one: the contract changed even if the business purpose might not have. A semantic break is harder to see: the method still accepts two integers, but the new version multiplies them instead of adding them. Consumers can receive the right data type and still get the wrong result. Semantic changes therefore need behavior tests against consumer expectations; checking only that a payload still contains certain fields is not enough.

## 9. Make contract changes visible before deployment

An explicit schema helps developers see that they are changing an external interface. For example, if a developer has to edit the schema file by hand, the contract change becomes a visible review step and may prompt them to check consumers. A formal schema can also be checked automatically; the book names `protolock` as a period example of blocking incompatible Protocol Buffers changes. The author warns that serialization or schemas generated “magically” from code can sometimes hide when an external contract changes, so writing an interface explicitly may be worth considering.

The book was published in 2020 and records that JSON Schema was theoretically possible but not widely used in practice at the time. That is a source-era observation, not a claim about adoption today. The author also notes that some schema-based serialization formats can deserialize faster because their types are explicit. Whatever format we choose, a schema catches only some structural changes; it does not protect business meaning, so behavior tests are still needed.

## 10. Expand a contract before removing the old path

When possible, add a method, resource, field, or topic for the new behavior while continuing to support the old call. Consumers can migrate gradually; after confirming that no one still uses the old path, the team can remove the compatibility code.

The provider has to carry the old code longer and know when it can be removed. But maintaining two call paths temporarily is often cheaper than deploying several services at once or causing an outage because a consumer was not ready.

## 11. A deliberate breaking change still needs a migration window

Sometimes backward-compatible changes make an API too complex or cannot express the new business behavior. In that case, notify consumers, give them time to migrate, track who still uses the old contract, and define when the old version can end.

The cost grows with the number of consumers and their independence. A provider used by one team is easier to coordinate than an interface published to external partners. Treat service consumers like customers: explain what they need to change and by when, and ask whether the schedule works for them.

## 12. Running two builds keeps separate contracts but adds operating cost

Figure 5-2 shows two builds of Notifications running at the same time: each exposes an incompatible endpoint, and consumers choose the version they need. Both builds share a database so their data remains consistent across service instances. This approach requires more infrastructure, compatible data across versions, and possibly bug fixes on multiple code branches.

This is more reasonable when the overlap is short and has an end date. If versions run for a long time, the team must remember to patch, observe, back up, and support each one. Two service versions are more than two URLs.

## 13. One build can serve two contracts by moving complexity into code

Figure 5-3 shows the author’s preferred approach: run one build of the service but support both old and new contracts, for example by exposing two APIs on separate ports. The team avoids duplicate infrastructure and branches; in return, the implementation must retain and test both behaviors.

The author has encountered teams supporting three or more old contracts in one service for years because external consumers could not change. This is not an easy situation, but when consumers truly cannot migrate, he still considers one build serving multiple contracts better than keeping multiple builds running indefinitely. To keep this from becoming an ownerless burden, track who still uses an old contract, why they have not migrated, and what would allow support to end.

## 14. Frequent lock-step releases are an architectural signal

When a consumer and provider belong to one team, deploying them together can be easier because the team controls both sides; the author still says not to make lock-step a habit. The wider a service is used, the more expensive a change becomes. A team may be more relaxed about changing an internal contract, but breaking a public API used by an external organization is likely to be painful. Communicate with the people who manage consuming services and treat them like customers of your service.

In “Get This Sorted—Fast!”, the author warns that a microservice organization needs to eliminate most accidental breaking changes and establish a managed process for deliberate ones. Otherwise, their cumulative impact can make the architecture untenable. This underscores the seriousness of contract management; it does not promise that every compatibility bug can be eliminated.

Find the cause: is the contract changing implicitly, can the provider preserve compatibility, are some consumers unknown, or do tests catch the break too late? Do not just coordinate the release more carefully and call that the solution.

## 15. Splitting the schema makes reporting harder

In a monolith, stakeholders can run SQL queries—often large joins—directly against the database or a read replica because the data shares one schema. When that schema is split across services, the reporting need remains but the old access path no longer works. This can become an early growing pain: a team may realize halfway through database decomposition that its architecture has disrupted stakeholder reports. Because reporting sits outside everyday application development and maintenance, it is easy to overlook.

Figure 5-4 shows reporting tools reading a replica with the same schema as the primary database; data is replicated asynchronously. This keeps reporting queries off the primary, but the replica may not yet show the latest updates. If the organization already has a separate data warehouse or data lake, the team may extend that pipeline. If stakeholders are used to direct SQL, an existing toolchain, and the old schema, the team may need to preserve a reporting interface close to the pre-decomposition shape. Ask what data they need, how fresh it must be, and who will operate reporting. Do not treat it as secondary just because it sits outside the application release path.

## 16. A reporting store separates analytical workloads from transactions

Figure 5-5 shows a separate reporting database receiving data from services. It lets consumers query aggregated data without directly depending on each service’s internal schema, while separating analytical workloads from application transactions. The reporting schema can retain a shape close to the old one if existing users depend on it; it can also be designed around reporting needs.

This database is a read-oriented projection; it should not become a place where services modify business data. If reports start informing immediate transactional decisions, reassess the projection’s freshness and ownership.

Another Chapter 11 example in *Building Microservices* uses an Accounts service that both manages financial accounts and exposes reporting queries. Those queries create significant load but are less critical than recording financial transactions. Moving the reporting capability to an Accounts Reporting service can reduce contention on the transactional service and allow each workload to have a resilience and capacity level appropriate to its importance. The trade-off is a new decision about where reporting data comes from, acceptable lag, interface ownership, and what happens when reporting is unavailable. This illustrates workload criticality; it is not a rule to split every query into its own service.

## 17. Feed reporting data through an explicit contract

There is no single way to feed the data. The book names CDC, views that project a combined schema across service databases, service code that copies data, or an intermediary component that listens to upstream events. Each option differs in freshness, dependence on source schemas, ability to transform data, and operating effort. CDC follows transaction logs; events can express business meaning; views reduce copying but may keep coupling to source databases. The author points to Chapter 5 of *Building Microservices* for a deeper treatment of reporting.

Publish the reporting schema as an interface: who owns it, what its fields mean, how often it updates, and how stale the data may be before it no longer serves consumers. A combined report does not mean an always-current replica.

## 18. “The application is up or down” monitoring is not enough for a distributed system

A monolith has few processes, so “up/down” may reflect much of the application. With many services, one instance may fail while others work; one service type may be slow; or a user journey may fail while every health check stays green.

It is hard to predict exactly when the old monitoring approach will fall short. The problem may appear during the first production failure, or earlier when developers and testers cannot determine what went wrong. A team with only a couple of services may hit it; another may not until it has 20 or more. Warning signs include unexplained production issues, alerts while the system appears healthy, and an inability to answer confidently, “Is everything OK?” Because the timing is uncertain, the author recommends putting basic improvements in place ahead of time.

The operational question shifts from “Is the process alive?” to “Which behavior is broken, who is affected, and should someone be paged?” CPU at 100% on one instance is not necessarily as urgent as every payment timing out. Alerts should relate to impact and to whether someone can act.

## 19. Centralized logs help search across processes

When processes are short-lived and spread across machines, SSHing into each machine to find logs is no longer enough. Log aggregation collects them in a central place where they can be searched, turned into alerts, or joined with events from the same flow. ELK and Humio are examples named in the book at the time it was published; they illustrate a tool category, not current product recommendations.

The author recommends setting up log aggregation early, even before starting a microservice architecture. In his view, it is useful when there are still few processes and tests whether the organization can change how it operates; if even this is too hard, the team should reconsider whether it is ready for microservice costs. ELK (Elasticsearch, Logstash or Fluentd, and Kibana) and Humio are examples from the book’s publication period; Humio was the author’s personal favorite, not a current recommendation. This is experience-based advice, not a universal threshold.

## 20. A correlation ID connects logs for one request across services

Create a correlation ID when a request enters the system—at an API gateway or service mesh, for example—and propagate it through each service, such as in an HTTP header or message payload. Every service should write the ID to a consistent field in its logs. When a user reports a problem, the team can search for logs with that ID instead of reading each service in isolation. Figure 5-6 shows the ID moving from an API gateway to Invoicing and then Notification.

The ID needs a consistent creation and propagation rule; if one service drops or changes it, the trace is broken. An ID helps group events from one flow, but it does not show how much time each service took and should not contain sensitive user data.

The author also notes that correlation IDs can help manage Sagas, as discussed earlier in the book. In that case, the ID links logs and events from one process; by itself, it does not coordinate the business steps.

## 21. Distributed tracing answers questions about time

Log aggregation often receives logs in batches. A correlation ID helps collect them, but it is not enough to measure each part of a call chain precisely. Distributed tracing—illustrated by Jaeger in Figure 5-7—represents related operations as spans, showing which call began and ended, how long it took, and which branch delayed the flow. The author recommends considering tracing sooner for latency-sensitive applications. A service mesh may handle some tracing for inbound and outbound calls, but it does not necessarily know what happens inside a service.

If a system already propagates correlation IDs consistently, later instrumentation can more easily send trace data from points in its service stack to a tracing tool. The team may still need code instrumentation to see the steps inside a request.

## 22. Synthetic transactions check production flows with a fake user

Automated tests before deployment do not prove that a flow still works after another service or the environment changes. A synthetic transaction performs an expected user action on a schedule: create a test account, authorize an integration, create a test record, and alert if the expected result does not appear.

One book example is Atomist using company-controlled GitHub and Slack accounts to exercise its onboarding flow; issues such as rate limits could be found before affecting real users. The account and data must be controlled by the team, have a cleanup path, and avoid real side effects. The book also tells of a company that accidentally ordered 200 washing machines to its office because test orders went through real fulfillment. If the side effect cannot be isolated, do not use that behavior as a production synthetic test.

## 23. Observability helps ask questions we did not know to ask

Traditional monitoring starts by predicting failures: a full disk, a dead instance, or higher latency. In a complex system, we cannot list every way it might fail. After an incident, we may need to ask a question we did not think to include in our logs when we designed them.

Logs, metrics, and traces should therefore be searchable in context. The goal is not only to alert on known failures but also to limit impact, ask questions we did not predict, and use evidence to improve the system. The author recommends Cindy Sridharan’s *Distributed Systems Observability* as further reading (footnote 2). Observability does not mean collecting unlimited data; keep the dimensions that can actually be queried and investigated.

## 24. Local developer experience has resource limits

As the number of services or their resource footprint grows, local builds and execution can slow down. Developers may ask for larger machines; that can help in the short term, but only buys time if the estate keeps growing. The author notes that teams using Go, Node, or Python may run more services locally before hitting resource limits than teams using the JVM. From his own experience, he estimates his laptop could run four or five separate JVM services, but doubts it could run ten or twenty. This reflects his environment, not a universal hardware limit.

If a team must switch across services to complete a change, it may need to run more of them. A team that owns a few services has an incentive to stub services outside its scope, while broad collective ownership may make people want to run more of the system to test their changes.

## 25. Stubs, remote environments, and hybrid workflows

A stub replaces an out-of-scope service with a controlled response, allowing a team to run its own flow without starting the entire system. Stubs should represent meaningful cases such as timeouts and errors; otherwise, tests can create false confidence.

We can replace a service we do not want to run with a stub, or point calls at an instance running elsewhere. A fully remote environment can use stronger infrastructure, but depends on connectivity—which can be difficult for remote workers or frequent travelers—and may slow feedback because a remote deployment is needed before a change can be seen. It can also drive up the resource footprint and cost of developer environments. Telepresence is the book’s example of a hybrid Kubernetes workflow: run the service being changed locally and proxy calls to other services in a remote cluster. Azure Functions is cited as an example of running functions locally while connecting to remote cloud resources. These are examples from the book’s publication period, not a current product assessment. Whichever approach a team chooses, it needs feedback mechanisms and continued investment to keep developers productive as the service count grows.

## 26. Desired state matters when the fleet outgrows manual management

Each service instance needs to know where it should run, how many copies should exist, which configuration to use, and how to be replaced after a crash. Desired-state management lets an operator declare the intended state and a platform continuously bring the fleet back to it.

For a few processes, runbooks or existing configuration tools may suffice. But when an organization has tens or hundreds of services, each with different desired instance counts and locations, manual work becomes hard to scale. A growing share of time goes to deployments and troubleshooting; mistakes in a distributed system can also have hard-to-predict effects. As the fleet grows, teams may need more operations staff or spend an increasing share of delivery time on operations. Chef and Puppet are examples of traditional configuration-management tools that the author says may stop fitting at this scale. Automation and self-service should address a real operational burden, not become goals by themselves.

## 27. Kubernetes solves one class of problem; it is not a prerequisite

At the time the book was published, Kubernetes had emerged as a leading choice for automating microservice deployment and maintaining desired state. It requires containerization; in return, it can manage instances across multiple machines to improve scale, robustness, and load handling—assuming there is enough hardware. Vanilla Kubernetes is not necessarily developer-friendly. The book names Red Hat OpenShift as a packaged distribution that adds enterprise tools such as identity and access management, along with simpler abstractions for developers. Managed Kubernetes services on public clouds are another option. The author still warns against treating Kubernetes as a prerequisite for microservices.

If a team has only five services and its current tools still work, container orchestration may add complexity without enough benefit. Adopt it when deployment, configuration, and maintaining the fleet start slowing the team down or causing repeated errors, not simply because many other organizations use Kubernetes.

## 28. FaaS may reduce operations but brings its own limits

Function-as-a-Service (FaaS) is a form of serverless: teams focus on code while the platform manages much of the runtime and scaling. For organizations already using a public cloud, the author suggests a serverless-first approach: try serverless technology first, then look elsewhere when the workload does not fit its limits.

This is the author’s position, not an architectural law or a current product evaluation for every provider. AWS and Azure are cited as examples of public clouds with several deployment options. Consider runtime and execution limits, networking, observability, cold starts, cost, and control. Do not replace Kubernetes complexity with the assumption that serverless has no operating cost.

## 29. End-to-end tests across many services add confidence and cost

A test that exercises more functionality can demonstrate more parts working together. But a broad scope makes tests slower, environments harder to configure, and failures harder to diagnose. End-to-end tests still matter because they verify a user journey; do not delete them simply because they are difficult.

In a microservice architecture, an end-to-end test often has to deploy and configure several services, so it depends on more instances, network calls, and deployment steps outside the test authors’ control than a monolithic application does. It may fail because an instance died, a network call timed out, or the test environment was deployed incorrectly rather than because the code is wrong. This is a false negative: the test reports a failure that is not caused by the code behavior it was meant to check. As suites take longer, teams may add scenarios “just in case” because they do not know what is already covered; unrelated failures increase, and developers start rerunning tests until they pass. The suite then costs more while providing less reliable feedback, and can create pressure to add testers or a separate test team.

## 30. Keep cross-service tests within a team’s ownership where possible

A team can keep some tests that cross services it owns. Members know which scenarios are covered, can run and debug them, and are responsible for fixing failures. When tests cross team boundaries, it becomes harder to decide who maintains them, which environment must run them, and where a failure originated.

This does not mean every test must live within one team or that the system needs no end-to-end tests. Keep a small number of important flows to verify real behavior, and avoid creating many large “just in case” tests with no clear owner.

## 31. Consumer-driven contracts test expectations between providers and consumers

Consumer-driven contracts (CDCs) let a consumer describe its expectations as an executable test. When a provider changes, the test helps detect whether the service still supports the way that consumer uses it. Different consumers can express different needs; the provider sees real requirements instead of guessing.

CDCs are especially useful for catching accidental contract breaks and showing providers the different needs of their consumers. Pact is a prominent tooling example in the book. The author reports that some teams adopted the approach successfully while others struggled; he sees a sound idea that remained underused for a difficult problem. A CDC does not prove that an entire user journey works with production deployment, databases, and networks. Use it to reduce cross-team integration tests, not to claim that all end-to-end testing is unnecessary.

## 32. Progressive delivery limits impact before expanding a rollout

Instead of releasing a new version to everyone at once, progressive delivery increases the group of users who receive it gradually. A canary is one example: if selected measures stay within bounds, continue; if an error rate or p95 latency crosses a threshold, stop or roll back.

The book uses Netflix and Spinnaker as examples of automated release remediation. A team can set limits for p95 latency and error rate, then continue the rollout only while measurements stay within bounds; otherwise, automation can roll back so the team can investigate. Thresholds should reflect important behavior and avoid reacting to brief noise. Progressive delivery complements testing: it reduces the blast radius if a defect reaches production; it does not prove the code was correct before deployment. Even when rollback is not automated, manually controlled rollout is safer than releasing to everyone at once.

## 33. Quality feedback loops need continuous adjustment

There is no perfect test suite that can be designed once and kept forever. When production defects appear at an untested boundary, a test may improve safety. When several tests cover the same behavior and slow feedback, removing or replacing one may help the team respond faster without losing needed protection.

People who understand the whole development process should use production defects, execution time, flaky rate, and diagnosis cost to adjust where testing occurs. More tests do not automatically mean better feedback.

## 34. A decision that makes sense for one team may be costly at scale

Each team may choose a database, deployment method, or logging setup that fits its skills and workload. But when each team uses a different system, the organization must train people in more technologies, pay more licenses, and build more toolchains. A beneficial local decision can create shared costs that no individual team sees.

The book describes REA, an Australian real-estate company where, after years of building microservices, teams had developed different ways to deploy services. People moving between teams had to relearn the process, and the organization duplicated platform work. A different database per team can also multiply skills and license costs; the book illustrates this with Oracle, MongoDB, and PostgreSQL. Such duplication often surfaces accidentally through an incident or passing conversation. A community of practice or technical forum can reveal shared problems earlier.

## 35. Standardize what benefits multiple teams; do not make every choice uniform

A shared standard helps when it reduces repeated effort, lets people keep working after changing teams, improves support, or reduces system-wide risk. Standards for correlation IDs, service metadata, log fields, and contract changes can benefit several teams while leaving them free to choose internal implementations.

If a standard merely turns one team’s preference into a rule without reducing shared cost, it weakens autonomy without improving the system. Consistency becomes more important as an organization grows and information no longer spreads informally. In particular, collective ownership scales only when people solve problems with some consistency; otherwise, someone taking work from another service must relearn each team’s operating approach. State which problem the standard solves, who maintains it, and when a team may request an exception.

## 36. The harder a decision is to reverse, the broader the input should be

Figure 5-8 places decisions along a spectrum of reversibility: changing a hosting provider, public API, or database sits toward the hard-to-reverse end; adopting a new language across the organization sits around the middle; experimenting with a language locally or choosing an open-source library sits toward the easy-to-reverse end. The harder a decision is to undo, and the wider its impact, the more it needs broad buy-in and careful thought; an easily reversible choice can stay with the local team. For example, a library inside one service is usually easier to change than a shared public API, platform, or data migration affecting many teams.

A cross-team technical group helps move hard-to-reverse decisions beyond one team. The book suggests that at least one technical leader from each team take part; a CTO, chief architect, or person responsible for the overall technical vision may chair it. The group works in both directions: teams can raise local issues for a wider view, and members can notice when several teams are solving the same problem differently. A formal process is not always necessary. At Monzo, people submit free-form proposals to a shared space, and Slack notifies the company; the documents are expected to remain open for discussion and refinement rather than represent finished decisions. The author says this works partly because of Monzo’s culture of communication and shared responsibility. Each organization must balance local autonomy with consistency: pushing more decisions to teams increases autonomy but may reduce consistency; central control needs consensus and can slow decisions. Teams need information to adjust that balance over time.

## 37. Resiliency starts with asking what can happen to each call

In a distributed system, packets can be lost, calls can time out, and machines can die or stop responding. As the number of services and calls grows, failures that are rare for an individual call become more likely across a user journey; tightly connected services raise the risk of cascading failures and backpressure. These problems tend to surface in production: development and test cycles recreate production conditions only briefly, so rare failures may not appear or may be dismissed when they do.

For each dependency, ask two questions: how can this call fail, and what should this service do when it does? If the team cannot answer, adding a circuit breaker from a template is not enough to make the system resilient.

## 38. Timeouts, isolation, and asynchronous calls must fit business behavior

Service isolation helps contain failures. Asynchronous communication reduces temporal coupling when a consumer does not need an immediate response. Sensible timeouts keep slow calls from holding resources indefinitely, while a circuit breaker can stop calls to a failing dependency to avoid resource contention and backpressure. Multiple instances and a desired-state platform can replace a failed instance if there is enough capacity and the application can tolerate losing one.

These techniques change how failures appear; they do not remove failure. An open circuit may cause a request to fail quickly; an asynchronous queue may increase processing delay; excessive retries can overload a dependency. Define fallbacks, backpressure, timeout budgets, and how the user sees the state.

## 39. Resiliency is also how an organization learns from incidents

Resiliency is not just a few patterns; an organization needs to prepare for unforeseen incidents and change its practices as it learns. After recovery, record what happened, how the team noticed, what allowed the impact to spread, and which information was missing. If the team only applies a workaround and forgets the lesson, the same failure mode may return months later. Technical mechanisms must work with operating practices: who detects the issue, who limits impact, which logs or traces help, and what the team will change.

The author says this chapter only scratches the surface: its list is not exhaustive, there is no hard rule for when problems will appear, and teams must balance preparing for every possible failure against investing in problems they may never encounter. For deeper coverage, he recommends Chapter 11 of *Building Microservices* and Michael Nygard’s *Release It!* (Pragmatic Bookshelf, 2018).

## 40. A service can keep running after it loses its owner

An orphaned service still runs, but nobody in the organization accepts responsibility for it. A service may run for weeks, months, or years without a change; that is normally a benefit of independent deployability because stable parts can remain untouched. The problem often emerges after an organization has used microservices for a long time, as shared memory fades: people who worked on the service may forget its history or leave the company. Stability then turns into lost knowledge: nobody remembers what the service does, where its source code is, or who can change it. The author recalls stories—possibly apocryphal—of old servers walled up in offices; people were afraid to turn them off because they did not know whether they still mattered. A microservice can reach the same state.

The danger is uncertainty. If production depends on a service with no known source code, owner, or recovery process, the team cannot change it safely and may be afraid to turn off an outdated service.

## 41. A registry connects a service to its owner, repository, and operability

A service registry can record its name, description, owner, repository, dependencies, operating documentation, and lifecycle state. The author offers an explicitly untested hypothesis that collective ownership may reduce orphaned services. This model tends to require shared tools for developers to move between services, fewer language/technology choices, and consistent ways to change, test, and deploy. But if practices have changed since a service was last updated, old mechanisms may no longer be enough. Some organizations crawl repositories for service metadata and combine the results with service-discovery data such as Consul or etcd. This lets them compare declared code with running services and identify whom to contact. A registry does not replace service discovery: one helps find and call a running instance; the other helps people understand services and responsibilities.

The Financial Times had hundreds of services built by teams around the world. It built Biz Ops on a graph database to look up services and infrastructure such as networks and file servers; Figure 5-9 shows a service profile with technical, ownership, and stakeholder information. The System Operability Score in Figure 5-10 groups work that helps make a service operable: for example, providing required registry metadata and health checks. The figure shows one service at 92% with a table of issues, statuses, and remediation actions; the score makes gaps visible at a glance but is not a comprehensive guarantee of service quality. When an orphan is found, bring it into the normal management process: assign an existing team as owner under strong ownership, or create work items for the team to bring it into line under collective ownership. Biz Ops is a book example, not a requirement to build the same registry or score.

A self-describing registry can connect human-facing metadata—owner, repository, operating guidance—with live information such as endpoints, health, correlation IDs, and API links. There is no need to deploy the whole system at once: a team can start with a catalog or wiki that has clear ownership, then add runtime data when there is a need and a reliable update mechanism. A dashboard helps when on-call staff can see status and responsibility; automated data still needs a process for correcting stale or wrong entries.

## 42. Worked example: a system with 24 services and five teams

**Assumed data:** An online retail platform has 24 logical services owned by five teams. Creating an invoice crosses Checkout, Billing, and Notification. The Billing team’s laptop runs only four JVM services reliably at once; its end-to-end suite has to start seven services and often fails because the environment is not ready. When notifications slow down, on-call staff search logs in three places without a shared ID. Reporting stakeholders need to join data from Billing, Catalog, and Fulfillment.

We do not solve everything by adding a new platform. First, identify the Billing owner, its contracts with Checkout and Notification, and the person responsible for the reporting schema. Add log aggregation and a correlation ID to connect a request; instrument distributed traces if the team needs to know which part consumes time. Billing develops locally with stubs for success, timeout, and failure; keep a few important end-to-end flows and use CDCs to check provider-consumer compatibility. Reporting receives a separate projection through a pipeline with a defined freshness expectation.

Then measure the remaining friction. If the current process can deploy 24 services, Kubernetes may not be needed yet. If manual deployment, configuration, and desired-state management keep causing errors or consuming time, trial an automation platform. Register each service with its owner, repository, dependencies, and runbook so the system does not quietly accumulate orphans. The numbers and symptoms are teaching assumptions, not benchmarks.

## 43. Change the condition: an external consumer cannot migrate in one release

Suppose Checkout is owned by another team, while an external partner consumes the Notification API. Removing the old endpoint after internal users have migrated would break the partner; a lock-step release is not possible.

Keep the old contract and expose the new one in the same service if possible; publish a migration schedule, track calls to the old contract, and remove it only when there is evidence that consumers have moved. If two builds are required, limit their lifetime and check data compatibility and bug fixes across them. The transfer answer is: standardizing contract changes and tracking consumers benefits multiple teams; it does not require every service to use the same language or database.

## 44. Further reading and source scope

- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.235–237: isolation can reduce both failure impact and coordination between service owners; splitting reporting workloads requires attention to data and criticality.
- Sam Newman, *Building Microservices*, Chapter 11, PDF pp.261–263: a registry can support both runtime discovery and human lookup of service owners, operational metadata, and documentation; the needs can be linked but do not replace one another.
- Cindy Sridharan, *Distributed Systems Observability* (Sebastopol: O’Reilly Media, Inc., 2018), cited as further reading in footnote 2 on p.239.

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 5, PDF pp. 224–253. Blocks pp.224–231 were read for the chapter opening, Figure 5-1, ownership, contracts, schema examples, and Figures 5-2–5-3; pp.232–239 for reporting, monitoring/troubleshooting, logs, tracing, synthetic transactions, and observability; pp.240–247 for local developer experience, fleet operations, end-to-end testing, global/local optimization, and Figure 5-8; and pp.248–253 for local/global decision balance, resiliency, orphaned services, Biz Ops, the operability score, and the chapter summary. P254 begins Chapter 6 and is the boundary of the Chapter 5 reading.
- Cindy Sridharan, *Distributed Systems Observability* (2018), cited in footnote 2 on p239 as further reading about observability.
- Recommendations such as service-count bands, early log aggregation, serverless-first, and governance through a technical group are presented as the author’s experience or opinion; they are not universal thresholds.
- The linked notes at the beginning go deeper into contract testing, progressive delivery, observability, team topology, and service boundaries. This note focuses on how those capabilities come under pressure as the number of services and teams grows.

The 24-service platform in §§42–43 is a teaching assumption. Tools and organizations named in the book remain examples from the source; check current official documentation before choosing a specific product.

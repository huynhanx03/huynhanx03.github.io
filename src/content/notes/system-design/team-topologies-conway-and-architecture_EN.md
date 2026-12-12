---
title: "Teams, Ownership, and Architecture"
category: "System Design"
tags: ["system-design", "conways-law", "team-ownership", "microservices"]
description: "Trace how communication paths, ownership, and operational capability shape system boundaries; apply Conway’s law as a contextual signal rather than a formula for splitting services."
updated: 2026-11-02
translationKey: "system-design/team-topologies-conway-and-architecture"
draft: false
---

Three teams can all change the same Catalog service and share its on-call rota. Web needs to display a track’s genre; Mobile wants to sell ringtones; Platform manages the schema and pipeline. One change touches code, data, and alerts across all three. Each group understands its part, but no one can decide the full contract, release order, and incident response. Even though the service is one deployable, the work has to travel across several communication paths and wait for several people.

This is the kind of situation where Conway’s law helps us ask a useful question: how does the current design reflect the way people coordinate? The law does not say “three teams need three services.” It reminds us that the communication structure of an organization often leaves its mark on the dependencies in the software. To change the architecture, we also need to examine who owns the system, who may change its contracts, and who is accountable when a change reaches production.

Here, governance means who can decide which changes, whom they need to consult, and what they remain responsible for; it is more than placing a team on an organization chart.

You should be familiar with [bounded contexts and data ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/), [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/), and the [modular monolith and business boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/). This note focuses on the connection between organization, ownership, and design. It does not replace business analysis when finding a boundary.

## Conway’s law describes an influence, not a formula for splitting services

Conway’s law says that the structure of a system often reflects the communication structure of the organization that creates it. If a decision must pass through several management layers or teams, the software often carries those coordination points too: an API between groups, code that needs several people to approve it, or components that change in the same release. A small team that can talk frequently may be able to change related details in one part of the code with less negotiation.

This is an observable influence, not a simple causal relationship or a partitioning algorithm. An organization chart cannot predict a module diagram exactly; system history, product requirements, skills, and technical dependencies also matter. Conway’s law is useful as a hypothesis to test: if two parts always change together, are team ownership or communication paths forcing them to coordinate? If two teams rarely need to communicate, could they own their work through a clearer contract?

Newman opens the chapter with Conway’s example: if four groups are assigned to build a compiler, their coordination structure may leave its mark as a compiler with four passes. The example helps us picture how communication paths influence architecture; it is not a rule that four groups always need exactly four modules or services.

A more concrete piece of evidence is a 2012 study by Alan MacCormack, Carliss Baldwin, and John Rusnak. They compared matched pairs of software products with the same function, developed by organizations with different coordination patterns: tightly coupled commercial firms and more loosely coupled open-source communities. In every pair they examined, the product from the looser organization had a more modular design. The study measured modularity through coupling between components; in some comparisons, the potential for a design change to propagate to another component differed by as much as a factor of six. This is a result from a specific matched-pair sample, not a prediction for every company.

Newman also discusses Microsoft’s internal Windows Vista study, where organizational-structure metrics were more statistically relevant to component error-proneness than the common code metrics considered.

Amazon wanted teams to own and operate their services through the whole lifecycle, while also believing that small teams work faster; the “two-pizza team” idea expresses that size limit. To make those teams self-sufficient, Amazon needed to create tooling for them, which became one driver behind AWS. The Preface also repeats the claim that Amazon was reportedly deploying a production change every 11.6 seconds. This is a figure Richardson reports in the context of the book, not a current benchmark or an outcome guaranteed by small teams. Netflix learned from this approach and organized small, independent teams so the system could support faster change. These are organizational choices in the book’s examples, not a team-size recipe for every company.

Those findings make the hypothesis worth investigating, but they do not prove that team structure alone caused every difference. The studies have their own scope, and company stories describe choices made in particular organizations. Do not turn them into a promise that reorganizing teams will automatically make software modular. The author’s Vista footnote is a side joke, not a study result.

## Communication paths often become change boundaries

Imagine one co-located team owns the Catalog service. People can talk frequently, change functions, and refactor a shared model without scheduling a formal meeting for every change. Small calls inside the service fit that way of working.

Now place two groups in the UK and India on the same service. Time-zone and distance make detailed communication harder; a simple refactoring may wait for the next email, call, or review. Over time, the groups may specialize in separate areas and coordinate through a coarser API. A technical boundary can help because it reduces the number of changes that require direct negotiation.

But geography does not decide the architecture by itself. Teams in different cities can coordinate well when contracts, ownership, and tools support them; one office can still contain several silos. The practical question is whether the cost of coordinating changes is rising or falling. When a feature requires several teams to change internal code together, two outcomes are common: the organization finds ways to lower communication costs, or people gradually stop making changes. The latter leaves a large, hard-to-maintain codebase even if the diagram shows many services.

Use communication paths as one signal when evolving a boundary: which changes tend to travel together, who must agree before a release, and what information does each side actually need? Boundaries that are too small turn in-process conversations into network calls and cross-team process. Boundaries that are too broad leave several groups changing the same code. Consider these signals alongside business and runtime evidence in the note on [bounded contexts](/en/notes/system-design/bounded-contexts-and-domain-ownership/).

## Ownership includes the right to change and responsibility for the lifecycle

Owning a service first means that a team is responsible for changes to it. The team can reorganize its internal code as long as it does not break the contracts used by consumers. In a fuller model, the same team participates from requirements, building, and testing through deployment, operation, maintenance, and eventual retirement. When the group that creates a service also sees the consequences when it fails, it has a clear incentive to make the service easier to deploy and support.

### Delivery speed depends on architecture, working practices, and release capability

Do not attribute fast, reliable delivery to architecture alone. Richardson’s closing figure places microservice architecture, DevOps (including continuous delivery/deployment), and small, autonomous, cross-functional teams in a mutually enabling relationship. In the FTGO example, teams organized around business capabilities have a repository and automated deployment pipeline for each service; they can build, test, and deploy their services independently. The figure presents the author’s model; it does not guarantee that copying those three boxes will make every organization deliver faster. If ownership is still shared, pipelines are unreliable, or teams lack operational skills, a new service boundary may only move the queue elsewhere.

| Right or responsibility | Question that needs an answer |
| --- | --- |
| Change | Who can change the implementation, and who maintains the contract with consumers? |
| Release | Who decides migrations, rollout order, rollback, and compatibility with old versions? |
| Operation | Who receives alerts, investigates failures, and restores the service? |
| Data | Who decides the meaning and invariants of the data, and how do other services request a change? |
| Contribution | How can another team submit a change, who reviews it, and which standards apply? |

A service can accept code from many people and still have a clear owner. The problem is scattered write access with no one accountable for the contract, release, or incident. Autonomy is not freedom from accountability: a team has authority over its choices and responsibility for their consequences.

## Shared services often appear under real pressure

Several teams changing one service does not necessarily mean that they want a messy architecture. Perhaps the service is hard to split, the organization is organized by technical layers, or a backlog makes the owning team a bottleneck. Understanding the cause helps us choose a response instead of applying a blanket rule such as “one team per service.”

### A service is hard to split, or a feature crosses layers

In a large monolith, the service and team boundaries may not yet be clear enough to assign one owner. If coordination between technical groups is the main difficulty, it may help to clarify modules first or combine teams so ownership matches the code they change. Changing the organization without understanding current coupling may simply move the queue elsewhere.

Feature teams have a sensible goal: a small team can deliver an end-to-end feature across UI, logic, and data instead of waiting for three specialist groups. But if every feature is handled by letting any team change any service, the services become shared property. Custodians may lose clear authority, and each small change may require finding someone who understands the whole system. Teams organized around business domains can usually deliver across the necessary technical layers while retaining stable ownership.

### Relieve a bottleneck without splitting too early

The book illustrates a Catalog service with two requests: the website wants to display a track’s genre; the mobile app wants to add a new stock type, ringtones. Both require Catalog changes, but half the team is off sick and the rest is diagnosing a production incident. Splitting ownership into a shared service might reduce the immediate wait, but it also sends more changes into the same area.

| Response | When it may fit | What to consider |
| --- | --- | --- |
| Wait for the current owner | The feature can tolerate a delay and the queue is short | Avoid adding a permanent boundary to solve a temporary busy period |
| Add contributors temporarily | Suitable people are available, the stack and idioms are familiar, and the owner can guide them | Extra people do not automatically speed things up if onboarding, time zones, or incidents consume the team |
| Split a capability | Changes recur, the backlog is meaningful, the business area is reasonably distinct, and a team can take ownership | One small request or an untested opportunity may not justify a new service |
| Allow controlled contributions | Several teams need to extend the service, but one group must preserve consistency | Review, build, release, and custodian decision rights become real work |

If ringtones are a small change that may not grow, splitting a service can be premature decomposition. If ten weeks of ringtone features are queued and Mobile can own that capability through its lifecycle, separating a general music catalog from a ringtone catalog may reduce repeated coordination. Change the boundary based on recurring change patterns and an actual owner, not just the name of the team that wants a feature.

## Internal open source lets teams contribute without erasing ownership

Sometimes a service should remain shared, but its core team cannot implement every change. An internal open-source model lets other groups submit patches or request a review while a core group of committers retains responsibility for the code. This does not mean removing all gates: a contributor may pair with an owner or send a pull request for the core team to evaluate.

Custodians check whether a change fits the service’s organization, standards, and direction. They need to communicate clearly and help contributors understand how to work with the code. Review takes time; if reviewers use their authority to impose arbitrary technical arguments, they become a bottleneck. Before adopting this model, ask whether the time spent reviewing contributions is worth their benefit.

The service’s maturity matters too. When the core of the first version is still changing and the team does not yet know what good looks like, outside contributors cannot easily follow stable standards. A mature service that changes rarely, such as the book’s Cart example, may be a better candidate for wider contributions. At any stage, contributors need tooling: distributed version control, pull requests that support inline discussion, easy-to-run build and deployment pipelines, and a shared artifact repository.

## Aligning teams around bounded contexts keeps language and responsibility close

If service boundaries follow bounded contexts, teams should also understand and own the corresponding business area. Related concepts stay close; services within a context are more likely to communicate with one another; and a team can build stable relationships with the domain stakeholders. This is a useful tendency, not a rule that “one bounded context equals one service or one team.”

This organization also helps with services that change infrequently. Cart may not need a change for months, but if it belongs to the web-sales context, that context’s team is its default owner when a feature or bug fix arrives. If an organization chose many different technology stacks and the team no longer has anyone who knows an older one, an orphaned service may have an orphaned skill set too. The service inventory and on-call roster should show an owner even when releases are rare.

## REA shows how governance can sit between business lines

Realestate.com.au (REA) organizes work into lines of business, such as residential property in Australia, commercial real estate, and international markets. A line may have one squad; the largest in the example has four. People may rotate, but tend to stay within a line long enough to understand its domain and stakeholders. Each squad owns the lifecycle of the services it creates: build, test, release, support, and eventual decommissioning. A Delivery Services group provides tooling and advice so squads can do this work themselves.

Within a line of business, squads choose how their services communicate. Across lines, a small architecture group applies a different rule: integration must use asynchronous batch. This coarse communication boundary matches how parts of the business coordinate and gives each line more operational autonomy; in the book’s example, one line can take its services down as long as it fulfills the batch contract and its responsibilities to stakeholders.

```mermaid
flowchart LR
  subgraph L1[Line of business A]
    A1[Squad A] --> A1S[Service A1]
    A2[Squad B] --> A2S[Service A2]
    A1S <-->|Communication chosen by owners| A2S
  end
  subgraph L2[Line of business B]
    B1[Squad C] --> B1S[Service B1]
    B2[Squad D] --> B2S[Service B2]
    B1S <-->|Communication chosen by owners| B2S
  end
  A2S -.->|Shared asynchronous batch rule| B1S
  D[Delivery Services: tools and advice] -. supports .-> A1
  D -. supports .-> B2
```

Figure 10-1 in the book depicts lines of business, squads, services, and a shared Delivery Services layer. REA is one case, not a template to copy. When an organization has hundreds of services and more services than people, the ability to keep evolving both team structure and architecture matters more than treating today’s diagram as the destination.

## Architecture can also influence the organization in reverse

The commonly discussed direction is organization shaping architecture. The chapter also describes the reverse: a printing company shifted its focus toward online business, but its existing system had been divided into input, core, and output. Over time, IT channels and teams grew around those three parts. The original architecture did not only reflect the organization; it helped shape the organization that followed.

The author says evidence for this reverse direction is weaker and mostly anecdotal. So when team boundaries seem “natural” around an old technical diagram, ask whether the current system still serves the business’s direction. A change in how the business operates may require changing both the system and ownership; changing only one side while the other stays fixed can prolong the transition.

## Governance must account for people’s capability and readiness

In microservices, a developer cannot look only at the function being written. A network call can time out, fail partially, and create operational questions that do not exist for an in-process call. Teams that previously handed code to QA, deployment, or support may not be used to receiving alerts and remaining accountable after release. Existing contracts or processes may even limit who can carry an on-call pager.

If people have previously needed only one language and rarely considered operations, moving to multiple stacks and network boundaries also requires time to learn and support the work; changing the team chart does not create skills.

Autonomy therefore needs capability, decision authority, and preparation. Before assigning the full lifecycle to a team, identify skill gaps, changed responsibilities, the reason for the change, and the support required. A separate deployment or support group can help during a transition; that only works when final accountability and a handover plan are explicit, rather than creating another permanent wall.

No organization structure fits every company. Listen to how ready people are to change and move in steps that let them learn the new responsibilities. Without people who understand the reason and can help, a team diagram that looks right on paper can still fail in practice.

When the system and the organization no longer fit, do not change a service diagram or a team chart once and call the work done. Track where changes regularly wait, where decision rights are unclear, and where operational responsibility is passed around. Adjust ownership, communication paths, and boundaries together, then observe whether coordination costs actually fall. Architecture and organization will keep changing as the domain, product, and team capabilities change.

## Check your understanding: split the service, keep the same ownership

Web, Mobile, and Platform all change the Catalog service and share its on-call rota. The organization splits the ringtone part into a new process but keeps the same review rights, shared schema, release train, and on-call schedule. Which bottleneck has gone away, and which one remains?

**Answer:** If the new process can truly be built and deployed separately, part of the runtime or pipeline may be isolated. But ownership has not changed: all three teams still need to agree on the schema, review, rollout, and incidents; the shared release train keeps them in one coordination unit. The split may even add network and observability costs without reducing wait time. Decide which team owns the ringtone capability and its data, which contract connects it to Catalog, who reviews outside contributions, and who deploys and operates it. If the workload is too small to justify a separate owner and process, a module in one deployable with clear change authority may be more reasonable.

**Transfer question:** If the ringtone backlog is one small feature rather than ten weeks of expected changes, what should change in the decision to split?

**Answer:** Be more cautious about changing the boundary. One small feature does not prove that there is a separate business capability worth giving a new API, data store, pipeline, on-call rotation, and owner. Catalog can implement the change, Mobile can contribute through an owner-reviewed process, or the team can wait for more evidence about the change rate. If repeated work builds into a substantial backlog and Mobile can own the full lifecycle, a split has a stronger case. Conway’s law helps inspect coordination paths; it does not choose the boundary in place of evidence about the domain and its work.

## Read next

- [Bounded contexts and data ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) — identify language, invariants, and relationships between contexts.
- [Service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/) — check whether services can truly release and own data independently.
- [Modular monolith and business boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/) — weigh the cost of adding another process/network boundary.

## Sources and scope

- Sam Newman, *Building Microservices*, Chapter 10, physical PDF pp.211–224: Conway’s law and the evidence cited by the author; loosely/tightly coupled organizations; Windows Vista, Amazon, and Netflix; communication pathways; service ownership; shared-service pressures, feature teams, bottlenecks, and internal open source; custodians, maturity, and tooling; bounded-context teams and orphaned services; the REA case; Conway’s law in reverse; people; and the summary. The Vista footnote on p.212 and Figure 10-1 on p.220 were inspected directly; physical p.224 is blank.
- Alan MacCormack, Carliss Baldwin, and John Rusnak, “Exploring the Duality Between Product and Organizational Architectures: A Test of the ‘Mirroring’ Hypothesis” (2012), [record and abstract at Harvard DASH](https://dash.harvard.edu/entities/publication/73120379-3450-6bd4-e053-0100007fdf3b). Cited for the matched-pair sample and the limits of its result, not as a deterministic law.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Preface, physical PDF p.20: Amazon’s rationale for small teams owning services. Treat the two-pizza idea as an attributed, period-specific example, not a universal team-size rule or a current deployment-frequency benchmark.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, closing figure, physical PDF p.521: microservice architecture, DevOps/continuous delivery, and small autonomous teams are shown as mutually enabling; the example assigns business-capability teams separate repositories and deployment pipelines. This is the author’s model, not a guaranteed outcome for every organization.

The three-team and Catalog situations are teaching examples based on the work-order brief and the chapter’s cases; they are not real case studies of REA or Amazon. Team, API, and release choices need to be adapted to the actual workload, domain, skills, and coordination costs of a particular organization.

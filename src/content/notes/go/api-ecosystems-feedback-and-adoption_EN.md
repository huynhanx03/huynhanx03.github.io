---
title: "API Lifecycles and Developer Ecosystems"
category: "Go"
tags: ["golang", "api-design", "developer-ecosystem", "adoption", "api-governance"]
description: "Understand API users, follow their path from discovery to success, choose useful developer programs, and turn feedback into contract improvements."
updated: 2026-11-07
translationKey: "go/api-ecosystems-feedback-and-adoption"
---

Releasing an API is only the beginning. After the endpoints and documentation are available, other people still need to discover the API, decide whether it can help with their work, learn how to use it, integrate it into a product, and operate it reliably. When they get stuck, the API team needs a way to hear what happened and improve the contract, documentation, or tools.

Imagine that your team is about to retire an API version. Some customers have moved to the replacement; another integration calls the old version every night; and a group of users only knows about the API through a partner and does not follow the announcement page. A total request count cannot tell you who still depends on the old version, where they are stuck, or whether the replacement is easier to use. A responsible decision requires us to understand the developer ecosystem, define a goal, gather feedback, and connect that evidence to contract changes.

This note moves from understanding API users to measuring adoption, choosing developer-relations programs, supporting a community, and governing contract changes. “Community” includes every person and organization integrating the API; it does not have to mean a forum or social group.

## 1. Releasing an API does not finish the design work

An API can help other people extend your product, use your service as part of theirs, or create value that one team could not build alone. In return, the API forms an ecosystem: clients, partners, tools, documentation, and support all depend on a shared contract.

That ecosystem needs care after release. Integrators need documentation and a support path; the API team needs to learn about new use cases, friction, and changes in how the API is used. This is not limited to public APIs. An internal API also has clients, owners, release schedules, and upgrade costs.

Treat the API as a product with users and a lifecycle. An endpoint working in the team’s own environment does not prove that other people can find, understand, and use it successfully.

Chapter 8 of *Designing Web APIs* treats developer relations as part of continuing API work. Its strategy follows a sequence: identify audience groups and their attributes; clarify why each group would use the API; map the journey from first awareness to success; compare the ecosystem today with the desired state; then choose tactics, resources, and measures that fit. This helps the team start from user needs instead of organizing an event first and looking for a metric afterward.

An API can create value in several ways: outside developers can extend a product, customers can use the API service directly, or applications can help a platform attract more users. In the book’s examples, the API is also central to the business models of Stripe and Cloudinary. Before growing an ecosystem, the team needs to know whether the API should extend a product, increase platform use, or earn revenue directly; each goal points to different developer groups and measures.

In the Expert Advice box on p.157, Romain Huet of Stripe argues that releasing an API is no longer enough: a company must provide a great developer experience and keep pace with developers’ needs. This is the book’s attributed perspective, but it clarifies the practical meaning of developer relations: helping people discover, integrate, give feedback on, and continue building with the API.


## 2. “All developers” is not a useful audience segment

“All developers” sounds like a large market, but it does not help us choose documentation, tools, or support. A person experimenting with an API to learn is different from a partner integrating it into a payment flow. An internal integration may be built by someone who needs familiar tools more than an official SDK. A mobile team may have a different client release schedule from a backend service.

Segment by differences that can change a design decision:

- whether users are individuals, businesses, partners, or internal teams;
- how much they know about the API and how far they can investigate on their own;
- which platforms, languages, frameworks, and tools they use;
- which use case or concrete task they are trying to complete;
- where they receive updates and which markets or regions they work in;
- how quickly they can redeploy a client, or whether they depend on a long release cycle.

These are hypotheses to validate, not permanent labels for people. One organization may have several integration teams with different needs. Do not infer the needs of every customer from the loudest enthusiast or the largest partner.

## 3. Use segments to understand work, not to label people

The personas in the book show why the same API may need different approaches:

- **The hobbyist** enjoys trying an API, creating examples, and finding its limits. They often give quick feedback, but may test a fun use case the product is not meant to serve—for example, using facial recognition on cats and dogs. The discovered issue can still be useful; prioritize it based on its impact on the target use cases.
- **The hacker**, in the book’s terminology, is an early-adopter professional or entrepreneur exploring how an API could support a product or generate revenue. In the book’s source-era examples, they discover technology through Twitter, Medium, and Product Hunt; they may experiment out of curiosity but put it to practical use. They can often handle the learning curve and may not need a polished SDK or toolset at first. They still focus on a concrete use case and judge the API by whether it solves that problem.
- **The business-focused, tech-savvy user** may be a finance worker calling a stock-price API from Excel, an IT worker automating a workflow with a script, or a business user building a company website. They may not call themselves developers and usually want to finish a task rather than explore an API. Because API work is not their main job, a breaking change can be costly; accessible tools, instructions, and notices matter.
- **The professional developer** compares the API’s fit and maturity with alternatives. As the API matures, this audience may become its core customer group and may pay to solve a real problem. They want new features but value stability because changing many integrations has a cost; SDKs, debugging tools, and support help them work faster.

Other audiences include enterprise teams building internal systems, software vendors embedding the API in products, contractors implementing a specification, and specialized groups. As an API matures, the team needs to learn its actual segments instead of treating this list as a fixed taxonomy.

Table 8-1 uses Slack to show dimensions worth investigating. Its descriptions and figures are from the book, not a report of Slack today:

| Segmentation dimension | Example from the Slack analysis | Decision it can inform |
| --- | --- | --- |
| Identity and role | Slack app builders and enterprise teams building internal integrations are distinct groups. | Whether documentation should prioritize external apps, internal workflows, or both. |
| Proficiency and platform | Enterprise developers may be good at automating business processes without knowing the Slack platform; others use web development, Windows/Linux scripts, SharePoint, or Confluence. | How much background to explain and which examples to use. |
| Languages, frameworks, and tools | The table lists Java, .NET, AWS, and Node.js; knowing IDE/framework use can inform SDK or plug-in investment. | Which client libraries, samples, and integrations fit developers’ daily tools. |
| Common tasks | Approvals, leave, expenses, reports, CRM customer lookup, and ticketing; users described existing SharePoint workflows as cumbersome. | Which repeated tasks to improve instead of promoting generic API capabilities. |
| Communication | In the example, enterprise teams preferred email for important changes, read the API blog, and heard about tools at vendor events rather than following Twitter. | Which channels to use for routine and urgent notices. |
| Market and geography | As of May 2018, the book reports over 200,000 weekly active developers and clusters in San Francisco, New York, Tokyo, Berlin, London, Seattle, and Bangalore. | Market sizing, localization, and event locations; record the date and source. |

Some of this information is hard to collect. A reasoned estimate may be more useful at first than waiting for a perfect survey; write down assumptions and update them as evidence improves. If “developer” means anyone with the technical ability to use the API, full-time programmers are not the only users to design for.

Record evidence for each segment: what they want to do, where they get stuck, how they solve it today, and what would make them adopt or avoid the API. If every segment gives the same answers, the segmentation may be too fine. If the answers differ but the groups are treated as one, a shared solution may make the API harder for at least one group to use.

## 4. An API’s value must matter in a real use case

A value proposition answers: “Why should this person use this API to do that job?” The answer should connect to a practical benefit, such as avoiding custom work, enabling something they could not do before, making a task safer or cheaper, or making it fast enough for a specific use case.

A performance claim does not matter equally to everyone. If an operation is already fast enough, saving a few dozen milliseconds may not justify migration costs. But if that latency prevents a use case from working, the improvement may unlock substantial value. Ask users whether the benefit matters in their context, what it would cost them to switch, and how a competitor or an in-house solution addresses the problem.

A value proposition is also different from brand positioning. A name or slogan may help people remember an API, but it is not evidence that the API solves an important problem. If the value is unclear, learn about the use case before spending more on promotion.

*Designing Web APIs* gives several kinds of value to investigate: Android may emphasize access to a large user base, while iOS may emphasize monetization; Cloudinary helps create thumbnails and resize images, and Google Vision opens access to complex image recognition. Stripe makes online payments more standard, YouTube lets developers embed players or search videos, and SoundCloud lets apps share music. AWS may offer different value to a startup prototyping quickly and to a large enterprise driving technical change. These are examples in the book, not claims about the services today.

Separate real value from a brand-positioning statement. A claim that an API runs under 10 ms needs to be checked against the use case and alternatives: if 30 ms is already fast enough, the benefit may not justify migration; if only 10 ms enables the use case, it could be a major advantage. The Expert Advice box on p.166 attributes to Uber’s Chris Messina the idea that the value should be significant but need not directly generate revenue: the API should help developers do something better, faster, or more cheaply than building it themselves.

## 5. Follow a journey from awareness to success

A developer funnel is a way to ask where users are and what could help them move forward. The book gives four example stages: **aware → proficient → building → successful**. The actual labels and milestones need to be defined for each API.

- **Aware:** a relevant developer has heard about the API and can find where to begin.
- **Proficient:** the developer completes an initial task, such as making a sample call and understanding the recommended approach.
- **Building:** the developer is integrating the API into an application or preparing it for production, rather than only reading documentation.
- **Successful:** the API helps the developer achieve an agreed goal, such as completing real transactions, operating reliably, or serving end users.

An API might need its own milestones, such as registration, accepting terms, verifying an account, creating an environment, or moving to production. Figure 8-1 draws a narrowing funnel because not everyone who becomes aware of an API will become proficient, build an application, and succeed. Creating an API key is a usage step, not proof that the user achieved a goal. “Success” also differs by developer: it might mean generating revenue, reaching a usage threshold, moving transactions to production, or integrating the API with another system. Define a meaningful outcome for each use case and audience.

## 6. Choose signals that describe each stage accurately

Each milestone needs an observable signal that can be explained. A visit to the API site might indicate awareness; finishing a lab or running a sample might indicate that someone tried the API; creating and using a key in a test environment might signal an integration in progress; production traffic, completed transactions, or a maintained integration might be part of a success definition.

These are examples, not standard metrics. Creating an API key might indicate proficiency in one product but only registration in another. “Calls the API every day” might mean that a system is working well, or that a client is stuck in a tight retry loop. Name a metric after the event actually measured, then state what it does and does not prove. Table 8-2 pairs examples with each stage: awareness might be reaching the API website, subscribing to updates, or attending a meetup; proficiency might be finishing a lab, creating a sample, or completing a hackathon project; usage might be creating and using a key, deploying a sample, or running a preproduction integration; success might be revenue, production, end users, a business outcome, or a usage level such as 150 requests a day. Figure 8-1 calls the third stage “Building,” while the table calls it “Usage.” Names can vary, so define milestones through your own product’s observable behavior.

Not every user follows a straight funnel. Someone may return to a tutorial after a production issue, change use cases, or succeed with a single request. The funnel helps expose friction between stages; it is not a rule that every client must follow the same path.

## 7. Measure the current state, short-term targets, and market potential

Before choosing a campaign, record the current level for each signal. This might include the number of people reaching a milestone each month and the total number who have reached it. Add short-term targets and, when the evidence allows, an estimate of the long-term market potential.

Not every metric counts people directly. “Developers who finished the guide” is a people signal; “images processed” is API activity that may rise because existing users do more work, not because more developers adopted the API. Distinguish accounts, organizations, integrations, people, and requests before comparing numbers.

Table 8-3 illustrates an image-processing API: each month it has 500 unique visitors, 200 developers complete the getting-started stage, and 50 move to the Pro tier; meanwhile, 500,000 images processed by new developers is activity generated by users. The cumulative totals are 10,000 developers who reached awareness, 5,000 who reached proficiency, 1,500 paying developers, and 250 million images processed. Table 8-4 adds Q2 targets (700, 400, and 70 developers at the corresponding stages, plus 700,000 images) and estimated market potential (500,000, 250,000, 150,000 developers, and 50,000 developers at success). These figures illustrate a report; they are not standard forecasts.

The key distinction is between people and the activity they generate. A team might increase images processed by helping current developers expand their use cases, even without adding new people. Market potential often needs to be estimated from research, communities, comparable companies, and audience-segmentation data; record assumptions and uncertainty. A short-term target such as the Q2 column helps choose current actions; it does not prove the long-term market estimate is accurate.

## 8. Separate goals, activities, and outcomes

A program can generate many inputs, but only some inputs fit the goal. The book recommends connecting each activity to the metric it should affect and then measuring the target outcome. Keep three questions separate:

| Layer | Question | Example |
| --- | --- | --- |
| Goal | What change do we want to see? | More relevant teams complete a successful integration |
| Activity and inputs | What are we doing, for whom, and with which resources? | Run a hands-on lab for 80 target teams |
| Observed outcomes | What happened afterward? | 50 teams ran the sample; 12 tried the sandbox; 4 reached production |

Attendance is an input, not necessarily adoption. A hackathon may increase awareness, proficiency, or feedback. Judging it by immediate paying customers measures the wrong expected outcome. On the other hand, if an expensive event attracts the wrong audience and yields no useful feedback, it should not be called successful just because many people attended.

### The book’s example: connect quarterly goals to activities

The book’s sample plan sets a goal for each stage and pairs it with activities. It is a planning example, not a required KPI set for every API.

| Desired quarterly outcome | Selected activities |
| --- | --- |
| Make 5,000 more developers aware of the API | Run a developer-marketing campaign and publish two articles in major news outlets |
| Make 1,000 more developers proficient | Run two workshops at developer events, with about 300 people at each; improve the developer-site landing page and call to action; write five tutorials for common use cases |
| Get 40 more developers to use API keys in production | Work with sales to identify 20 candidates for design sprints; beta a thumbnail feature with 20 launch partners |
| Grow image-processing API calls to 150,000 | Work with the top five developers to expand their usage; write an article with two developers who are succeeding with the API |

The book mentions OKRs as a way many organizations prioritize goals and activities each quarter. When an API is new, the first priorities may be straightforward: documentation, basic samples, and a developer landing page that makes it clear where to start. Once those table stakes are in place, ask what developers need to become proficient and successful with the API.

### Measure the effect of each activity

After running an activity, measure the signal it was meant to affect. The book recommends keeping the measurement consistent so results can be compared over time. A design sprint might be evaluated by whether a partner actually implements the recommendation and expands API usage; an event might be evaluated by how many attendees complete a hands-on lab and move to the next stage.

Table 8-5 illustrates a measurement report: a talk at SXSW is expected to bring 5,000 new developers to the API, while actual website entries rise by 7,000; a technical webcast is expected to produce 5,000 new tokens but actually produces 3,000. One activity exceeds its expected impact while the other falls short. The table alone does not prove an activity was the only cause: use consistent metric definitions, time windows, and cohorts to interpret changes.

| Measurement | Current | Goal | Activity | Expected impact | Actual |
| --- | ---: | ---: | --- | ---: | ---: |
| Developer awareness: website entry | 10,000 | 100,000 | Speak at SXSW | 5,000 new developers | 7,000 |
| Proficiency: token created | 5,000 | 10,000 | Run a technical webcast | 5,000 new tokens | 3,000 |

The Pro Tip on p.175 compares growing a developer ecosystem to gardening: there is no certainty that an activity will succeed in every circumstance. Measure, learn from the result, adjust, and try again. The closing advice and Ido Green’s Expert Advice (Google) emphasize three ongoing jobs: understand users and their needs/use cases, keep communication channels open to receive feedback, and invest in nurturing the ecosystem. The goal is not to collect metrics for their own sake, but to use evidence to improve the API and the support around it.

### The book’s example: report program inputs and outcomes

Table 10-3 asks a practical question about each program: what are we doing, what inputs does it require, and what evidence would show that it met its goal? The figures below are planning examples from the 2018 book, not general benchmarks:

| Program | Example input | Outcome to measure |
| --- | --- | --- |
| Top-partner program | Map 15 partners and work with 10 during the quarter | Five top partners actively use the API during the quarter |
| Beta | Work with seven partners on one new feature | Capture 10 feature requests and 10 bugs; launch the feature with five partners using it on day one |
| Hackathons | Run five hackathons during the quarter | 1,000 developers create API tokens at the events |
| Developer events | Speak at seven major events during the quarter | Reach 15,000 developers through events or recordings, and bring 5,000 new visitors to the developer site |

Inputs and outcomes are not interchangeable. “Run five hackathons” shows that the team carried out an activity; “1,000 tokens” shows that some attendees started trying the API, but not that they completed a use case. If the goal is awareness, reach matters; if it is proficiency, measure completion of a lab or sample; if it is successful usage, observe an integration meeting production conditions. One program may affect several stages, but the report should say which stage is its primary goal.

## 9. Match programs to the current bottleneck

The book’s tactics follow the funnel. Content, events, and articles may help relevant people discover an API. Tutorials, labs, samples, SDKs, certification, or webinars may build proficiency. Beta programs, design sprints, registration tools, and feedback programs may help integrations reach production. Case studies and optimization workshops can help current users achieve better results.

This is not a list to implement in full. Getting-started material, a reference, and a way to register are usually foundational; a separate community, large hackathon, or ambassador program may not justify the cost for every API. Choose a few experiments that fit the current problem, define the resources and measures, and decide when to review them.

If many people know about an API but few finish the first step, more advertising may only send more people to the same bottleneck. Improve onboarding first. If users become proficient but never reach production, investigate security, reliability, limits, cost, or a missing use case instead of producing more beginner tutorials.

The book groups tactics by funnel stage so the activity matches the signal the team wants to change:

- **Awareness:** maintain an API documentation site, run ads, create swag, exhibit at events, contribute relevant content to open source, publish industry articles, launch on Product Hunt, or speak at events.
- **Proficiency:** write tutorials, run hands-on labs, build samples/templates/SDKs, hold hackathons, create certifications, publish white papers, or host webinars.
- **Usage:** help developers manage API usage, offer a free tier or coupon, run a design sprint with a partner, beta new features, or collect feedback.
- **Success:** co-market with successful developers, co-write content, publish best practices, hold API-optimization workshops, or recognize top developers.

Do not confuse an activity with an outcome. A hackathon may improve proficiency and expose edge cases; if the target metric is revenue or production use, it may not be a direct tactic. The book’s Pro Tip warns that choosing the wrong action can frustrate a team and waste time. Getting-started docs, a reference, and a way to create keys are often foundational; the other programs are choices based on the bottleneck, resources, and metric. The next part of the chapter gives a quarterly-plan example and shows how to measure each activity’s results.

## 10. Choose between deep partnerships and broad reach

Developer programs can be viewed along two axes. **Depth** means spending direct time with a small number of major partners, each with the potential for a significant use case or impact. **Breadth** means supporting many smaller teams through scalable documentation, tools, events, and community channels.

These approaches can work together. Deep support may reveal where the contract fails in a real integration. A broad program can show whether a resulting fix helps other teams. One large partner does not automatically represent every developer; thousands of requests from one integration are not the same as thousands of independent customers.

Choose based on use case, impact, funnel stage, support capacity, and ongoing cost. If the API serves a small set of managed partners, a huge community program may not be worth the effort. If the API is self-service, supporting each partner only through private meetings will not scale.

Figure 10-1 groups developers by the amount of support a program can provide—top, midsize, or all developers—while Figure 10-2 separates two program axes: depth tends to involve one-to-one or one-to-few work; breadth uses one-to-many activities. These are ways to allocate effort, not rankings of people’s worth. Partner engineers/developer-relations teams work closely with selected large clients to help them create influential integrations; broader programs rely on documentation, tools, and activities that can serve many developers at once.

## 11. Select top partners by use case or industry

A top-partner program starts by listing important use cases, then identifying partners who can validate each one. If an API serves too many use cases, it may be easier to analyze industries instead. Add whether each partner already uses the API, where it is in the funnel, its expected impact, and the kind of support it needs.

After selecting partners, coordinate with business-development or sales teams where appropriate, while keeping the user and technical problem central. “White glove” support might mean an on-site architecture session for one partner or simply answering a design question. The point is to tailor meaningful support—not to let commercial priority justify ignoring a defect that affects many consumers.

Table 10-1 shows how to connect use cases to fitting partners: thumbnails/resizing with eBay, Amazon, and CNN; watermarks with Getty Images, Shutterstock, and iStock; and mobile image optimization with Snapchat, Instagram, and Lightroom. If there are too many use cases, Table 10-2 groups by industry instead: automobile images (Ford, Honda, Tesla), advertising (WPP Group, Omnicom Group, Dentsu), and social networks (Facebook, Twitter, Snapchat). These lists illustrate the book’s edition; they are not current customer or partner recommendations. A partner map may also track whether each partner already uses the API, its funnel stage, expected impact, and required support.

After selection, support can be “white glove”: anything from an on-site architecture session to answering a design question. The level of attention is tailored for each partner in a small group, which may fit a high-impact relationship but does not scale linearly. Coordinate with sales or business development where needed while keeping technical goals and end-user needs in view.

## 12. A good beta both tests the product and limits dependency risk

Chapter 10 describes a beta program for a new feature as a sequence: **ideation → recruit partners → onboard → build together → prepare the release → launch**. Product, engineering, content, developer-relations, and partner teams need to agree on the use case, schedule, expectations, and output at each stage.

Partners should receive the specification and draft documentation early enough to comment on the contract, not only to promote a feature after its design is fixed. During joint building, the API team tracks problems, fixes defects, and checks whether the integration reaches its goal. Before announcing the feature, both sides prepare launch materials; the launch itself needs an owner to coordinate the work.

The book’s Slack example gives the process six clearer stages: **ideation** about two months before release, when teams identify partners and use cases; **recruitment** with an invitation, mock-ups, a pitch, and a timeline; **onboarding** with a specification and draft docs for feedback; **joint building** through regular work to solve issues and produce a few strong integrations; **launch preparation** with coordinated blog, logo, quote, and press materials; and **launch day**, when the API team and partners coordinate timing. This is an operating example from the book’s publication period, not the only valid process.

A Pro Tip recommends using top developers’ launches as social proof that they find a feature useful. Still, do not make one partner the only evidence. A partner may deprioritize the feature, an integration may be abandoned, or the partner may not represent the market. Agree on mutual goals, provide practical support, and involve several partners when feasible. Uber’s Chris Messina argues that an API should be supported, maintained, and improved like a product; if a team thinks users are “locked in” because they cannot leave, that is a sign the team has already started losing. This keeps a beta from turning into a short-lived promotion. A partner’s feature may lose priority, an integration may be abandoned, or a partner may not represent the wider market. When risk permits, recruit multiple partners, agree on goals that work for both sides, record feedback as decisions about the contract or documentation, and do not present an unvalidated case study as universal evidence.

Chapter 5 of *Designing Web APIs* gives a related example: after making some decisions and beginning to build a public-facing API, the team invites developer partners to try it before the official release. Beta feedback can reveal changes needed for real use cases; it should feed back into the design process, not serve only to promote the feature.

## 13. A design sprint finds the problem before locking in a solution

A design sprint is a focused session with partners and stakeholders to answer product questions through design, prototyping, and testing. A round can include:

1. **Understand:** have the developer explain the API’s capabilities and learn about the partner’s technology; invite business stakeholders to explain shared goals, end users to describe their pain points, and design, product, and engineering representatives.
2. **Define:** state the problem or need clearly. Do not lock the answer into an endpoint or schema yet.
3. **Diverge:** let each participant quietly propose several options—the book’s exercise suggests six to eight ideas—then put each idea on a note for the group to review.
4. **Decide:** vote or compare risk and benefit: how difficult each solution is versus its value to end users.
5. **Prototype:** create a mock-up or working prototype, but only enough for users to test the assumptions.
6. **Validate:** have end users and internal stakeholders try it, record feedback, learn, and iterate as needed.

A design sprint can take a few hours or several days and costs meaningful partner and internal time, but its outcomes are often useful because they start from a real problem. It can also consolidate several partner meetings into one focused cycle. Include people who understand the business problem and the end users; do not let the API team answer for them. The outcome need not be a new feature. It might be removing an unreasonable required field or clarifying an existing flow in the documentation.

## 14. A community should help people help one another

Meetups and communities can help developers teach and support one another. The provider may contribute technical content, community rules, resources, and volunteer leaders without running every event itself. The book says Facebook for Developers had about six million members when the 2018 edition was written. That is a historical figure, not a current count or a measure of community quality.

This model needs care, but not necessarily one employee for each local group. The book describes one to three community managers supporting hundreds of meetups: finding volunteer leaders, setting community principles, creating shared websites and training materials, keeping in touch, monitoring each group’s health, and providing help when needed. A self-sustaining community still needs clear, trustworthy content; the less the provider’s staff attends each meetup, the easier self-service must be.

Not every API needs its own community. If its users already gather around a language, framework, or industry, contributing tutorials, speakers, or examples there may be more useful. Set clear expectations for moderation, conduct, answering questions, and handling inaccurate information. Member count measures the group’s size; it does not prove that users get correct answers or can put the API to work.

## 15. Hackathons, events, and content have different jobs

A hackathon often lasts 24–48 hours. Organizers should state its topic, schedule, way to form teams, and expected output; an idea spreadsheet can help participants find teammates and choose a project quickly. Without samples, documentation, and engineers to help, participants may spend more time coordinating than trying the API. Hackathons also consume resources: invite the right audience, track sign-ups, collect feedback, and decide in advance whether the goal is awareness, proficiency, or learning about use cases.

The book describes a Slack-sponsored hackathon with Lyft, Stripe, Google, Amazon, and Microsoft for about 2,000 developers. The companies provided training materials, engineers to support participants, and prizes for strong projects. This is an example of several API providers collaborating in the book’s context, not a required event size. A weekend prototype can show how an API might be used; it does not automatically become a production product or prove sustained demand.

Talks, conferences, and sponsorships can reach many people; recordings can extend that reach after an event. You can speak at a third-party event instead of organizing one. Before paying for sponsorship to get a speaking slot, check whether the audience contains the right developers and is large enough; many community events are happy to host speakers without sponsorship. Measure both event reach and recording views, then connect them to a next step such as visiting the developer site or completing a guide.

Videos, livestreams, and recurring tutorials can explain a task or make questions easier to ask. The book describes Google’s TL;DR, a weekly show for developers following Google technologies. A small team can use YouTube or Twitch for a monthly stream: demonstrate how to build on the API, answer live questions, and preserve the video for later viewing. The book’s example has Stripe’s developer-relations team discussing its payments API and engaging developers in live chat. Choose topics from real questions, state prerequisites, preserve useful answers, and link to the authoritative documentation. Video does not replace a searchable reference that is maintained with the contract.

## 16. Ambassadors extend reach without becoming a single point of failure

A train-the-trainer or ambassador program gives capable community members content, knowledge, and a communication channel so they can help others. Microsoft MVP and Google Developer Experts are two program names in the book. The Google story describes a lean starting point: identify five of the strongest developers in a region, bring them together, connect them with product teams, share talks, labs, and materials, then ask them to present or train others. The experts meet monthly to discuss progress; at the time of the story, the Google Developer Experts program had more than 300 members worldwide. These are historical details, not current program counts.

Explain which information is official, how to report outdated material, what participants can promise, and when a question must go back to the API team. The contract’s central documentation still needs an accountable owner. If an ambassador leaves, important knowledge should not disappear with them.

## 17. Support turns points of friction into reusable knowledge

When a developer is stuck, they need to know where to ask, how long a response may take, and what information to include. Support can use company-managed tickets, a forum, a community question-and-answer site such as Stack Overflow, or a combination. The book gives three examples: Slack receives developer email, creates Zendesk tickets, and routes them to a developer-support team; Twitch uses a forum where employees and community members answer questions; Stack Overflow relies on community moderation to create a searchable knowledge base. Each model has different costs: tickets provide an owner, forums create public history, and community answers can be quick but need moderation.

An Android developer-support program in the book also used the Stack Overflow API to find new Android-development questions and answer each relevant one. Support teams can go to the places where developers already ask questions instead of waiting only for tickets; automated discovery does not replace an accurate, contextual, maintained answer.

Good support does more than close tickets. Classify questions, look for repeated patterns, and update the FAQ, tutorial, error response, SDK, or contract when the root cause lies in the product. A repeated question may reveal hard-to-find documentation, but it may also expose unclear semantics or a missing action. Public answers should be checked against the applicable API version and have an owner.

Do not ask users to post tokens, sensitive payloads, or personal data in a public forum. Provide redacted examples, request IDs, and instructions for sharing necessary details through a controlled channel.

## 18. Credits help only when cost is a real barrier

If using the API costs money, credits may help developers experiment or build an initial use case. The book names Microsoft, Amazon, and Google as providers that had API credit programs at the time; startup incubators can also be a way to reach companies with growth potential. If the API is already free, credits do not solve that barrier. Define who qualifies, limits, expiration, abuse detection, and what the program should teach you.

Credits are closer to money than to swag. Giving them to users who cannot move to real usage may increase test traffic without producing value. Conversely, distributing them only by company size can miss small teams with strong use cases. Track the cost, qualifying usage, and feedback; the total number of credits distributed does not prove that the program worked. The chapter closes by treating a developer community as a delicate ecosystem that needs care: map its current and desired state, try a few programs to learn what works for developers and the business, then keep listening and adapt the API, resources, and support.

## 19. Turn feedback into API decisions

Beta programs, support, events, analytics, and interviews provide different kinds of evidence. Do not combine all feedback into a feature-request list and implement items by vote count. Record who experienced the problem, the use case, impact, workaround, frequency, support cost, and observable evidence.

Then distinguish at least four categories: an execution defect; a missing capability; a confusing contract or documentation description; and a request that serves only one consumer. Similar issues can be grouped while preserving meaningful differences between segments. Prioritize by user value and total cost, not only by request volume or the biggest partner.

When the contract changes, record the decision and its rationale: which problem is being solved, who is affected, whether compatibility is preserved, how to validate the release, and what to measure afterward. If the decision is not to change the API yet, state the workaround or the conditions for revisiting it. A feedback loop is complete when contributors learn what happened, even when the proposal was not adopted.

## 20. Govern versions with evidence and actionable notices

Retiring a version is more than adding a “deprecated” label. First, identify the consumers who still depend on it and group them by their ability to deploy: a slowly updated mobile app, a partner with its own release cycle, an internal batch job, or a client owned by your team. The data may be incomplete; an API key, user-agent, or request count may not reliably identify the organization behind a request. State these blind spots and provide a contact path rather than treating “no observed traffic” as proof that “no consumer remains.”

A migration plan should identify a replacement if one exists, contract differences, migration guidance, announcement dates, support channels, review milestones, and shutdown conditions. Use version- or consumer-level telemetry only for an appropriate retention period and under the published data policy. Set a shutdown date only when there is an owner, a feasible plan, and a response for consumers who have not migrated; if availability through that date cannot be guaranteed, do not present it as a promise.

OpenAPI has a <code>deprecated</code> field to describe an element users should transition away from. RFC 9745 defines the <code>Deprecation</code> header and <code>deprecation</code> link relation to help clients find information; the signal does not change the resource’s behavior by itself. RFC 8594 defines <code>Sunset</code> to indicate that a resource is expected to become unresponsive at a specific time; it is an expectation, not a guarantee that the resource will be available until or after that time. Combine interface/protocol metadata with migration documentation and communication channels that each segment actually follows. [API Changes: Compatibility, Migration, and Versioning](/en/notes/go/api-evolution-versioning-and-deprecation/) examines compatibility, rollout, and retirement in more depth.

Do not use request growth or decline as the only judgment about experience or shutdown timing. Traffic may rise because more users are succeeding, one large consumer increased its workload, clients poll too frequently, or clients retry failures. Read it with consumer cohorts, use-case outcomes, errors, completion time, support volume, and migration to the replacement version.

## 21. Example: gather feedback while retiring an older API version

Suppose an invoicing API has v1 and v2. Both serve the same use case, but v2 changes the status structure and pagination. The goal is not “move every client to v2 before a chosen date.” The goal is to help relevant consumers migrate safely and to retire v1 once the risks are understood and managed.

### Step 1: Map consumers and use cases

Group consumers by integration type, owner, and release ability. A dashboard with total requests does not identify which consumers still call v1. Use existing identities such as API credentials or accounts when permitted. For clients that cannot be identified confidently, record that uncertainty and create a way to confirm ownership.

### Step 2: Define an outcome for each stage

An awareness outcome might be that every known owner received the announcement and opened the guide. A proficiency outcome might be passing the sandbox flow. A building outcome might be a v2 client running in a test environment. Success might mean that the invoicing use case works in production without increased errors or incorrect reconciliation.

These are different outcomes. An email sent is an input; delivery or opening is a notification signal; passing a migration test is integration evidence; correct production invoices are a business result. Do not combine them into one “adoption score” without explaining what it means.

### Step 3: Listen before setting a deadline

Send a migration guide, release notes, and support information through the channels each segment uses. Invite a few consumers from different integration types to try v2. Collect questions and observe which fields are confusing, which operations return unexpected results, and which tools lack support.

If one large partner objects, do not assume the entire ecosystem needs a delay. If independent teams encounter the same confusion around the new status semantics, that may indicate a contract problem rather than a missing tutorial. Record evidence both for and against the proposed change.

### Step 4: Change the contract or support according to the cause

If clients do not know how to handle a new invoice status, determine whether this is a breaking contract change or a missing mapping explanation. If the documentation is correct but the test tool cannot simulate the state, improve the sandbox or sample. If v2 lacks behavior needed by an existing use case, the product team must decide whether to add it, provide an alternative, or accept the limitation; an email campaign cannot fix a product gap.

### Step 5: Announce deprecation and track the gates

Add appropriate interface metadata or response signals, link the policy and migration guide, and send direct notices through suitable channels. Track consumers who have confirmed, passed the sandbox, migrated production, encountered v2 errors, still use v1, opened support cases, or remain unidentified. Give each measure a definition and time window.

Proceed toward shutdown only after the announced conditions are met and owners understand the remaining risk. If a consumer is still unknown, decide whether to continue outreach, provide support, or extend the schedule; do not infer a decision from an aggregate chart. A <code>Sunset</code> date should reflect an owned plan and be worded as a signal about when a resource is expected to become unresponsive.

### Outcome and changed condition

In this hypothetical example, beta feedback reveals that the mapping for “reconciliation in progress” is unclear. The team adds a mapping and example to the contract reference, updates the sample, and reruns migration tests with several consumers. One consumer has a slower mobile release cycle, so the migration plan is adjusted for that segment instead of forcing one process on everyone.

If telemetry cannot distinguish clients, the team cannot claim that no one uses v1 merely because traffic declined. When that condition changes, the responsible response is to lower confidence in the decision, improve identification or outreach within policy, and review the shutdown milestone—not to hide unknown consumers behind an average percentage.

## 22. Answer the transfer question

**Does a higher request count prove that an API is easier to use?** No. It only means more requests were recorded under the current measurement method. The cause could be more developers succeeding, a large integration increasing its workload, aggressive polling, retries after errors, or a change to the counting method.

To assess the experience, connect requests to segments and use cases: can users find the guide, complete onboarding, run the sandbox flow, reach production, achieve their goal, and need less support? Compare cohorts over time and state the denominator and data limits. “The API is easier to use” is a hypothesis that needs several kinds of evidence; it is not another name for increased traffic.

## 23. Review an adoption strategy

- Do we know which use case each group is trying to complete and who is affected when the contract changes?
- Does the funnel and its success milestone fit this API, or was it copied from a different product?
- Does every metric define its unit, cohort, time window, source, and limitations?
- Does every activity have a goal, inputs, expected outcome, and evaluation method?
- Did we choose programs for the current bottleneck and available capacity rather than running every tactic at once?
- Does the beta include enough perspectives to test the change, with feedback recorded as a decision?
- Does support identify recurring issues, improve the docs or contract, and keep sensitive data out of public channels?
- For deprecation, have we identified consumers, published a replacement and migration path, provided support, and set milestones and gates?
- Do we distinguish descriptive metadata and HTTP notices from runtime enforcement and availability commitments?
- Do contributors learn what changed, what did not, or what evidence is still needed?

- *Designing Web APIs*, Chapter 8, PDF pp.165–172 (printed pp.151–158): API value propositions and validation, Chris Messina’s Expert Advice, Figure 8-1, the Table 8-2 funnel indicators, the current-state/market-potential reports in Tables 8-3–8-4, and tactics matched to funnel stages. P.173 opens a concrete quarterly goal/tactics plan and is only the R0173 boundary.

## 24. Sources and scope

- *Designing Web APIs* (Brenda Jin, Saurabh Sahni, and Amir Shevat, first edition, 2018), Preface, PDF pp. 9–11: APIs are building blocks consumers combine across providers; designing the interface is only the first step, and developer resources and ecosystem support continue after release. This is framing; the detailed program choices below use the dedicated chapters.
- *Designing Web APIs*, Chapter 8, PDF pp. 157–164 (printed pp. 143–150): the developer ecosystem, common audience personas, the strategy sequence, and segmentation by role, proficiency, platform, tools/languages, use case, communication channel, market size, and geography. Table 8-1 is a source-era Slack snapshot from 2018. P.165 begins value proposition and is assigned to R0165.
- *Designing Web APIs*, Chapter 8, “Building a Developer Ecosystem Strategy,” PDF pp. 157–176 (printed pp. 143–162): audience segmentation, value proposition, funnel, indicators, current state/targets/market potential, tactics, measurement, and iteration.
- *Designing Web APIs*, Chapter 10, “Developer Programs,” PDF pp. 199–212 (printed pp. 185–198): breadth/depth analysis, top partners, beta programs, design sprints, communities, hackathons, events, ambassadors, video, support, credits, outcomes, and program measurement.
- *Designing Web APIs*, Chapter 5, “Design in Practice,” PDF pp. 91–93: external developer partners act as beta testers after work on a public API has begun, providing feedback before release.
- [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), §§2.1, 4.10, 4.12, and 4.27.1: describes the meaning of <code>deprecated</code> metadata in relevant objects; this is interface-description information, not a migration process or runtime shutdown command.
- [RFC 9745 — The Deprecation HTTP Response Header Field](https://www.rfc-editor.org/rfc/rfc9745.html), §§2–5: the Deprecation signal, <code>deprecation</code> link relation, and the fact that deprecation alone does not change resource behavior.
- [RFC 8594 — The Sunset HTTP Header Field](https://www.rfc-editor.org/rfc/rfc8594.html), §§1, 3–5: a signal that a resource is expected to become unresponsive; the date is a hint, not a guarantee that the resource will remain available until or after that time.
- [API Changes: Compatibility, Migration, and Versioning](/en/notes/go/api-evolution-versioning-and-deprecation/) goes deeper into compatibility, rollout, and retirement.
- The programs, measurement tables, company examples, and audience categories in the book are the authors’ experience and proposals, not a standard metric set for every API. Funnel milestones, privacy, retention, deadlines, and support choices must fit the API contract, applicable rules, and real operating context.

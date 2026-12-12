---
title: "API Documentation, SDKs, and Integration Experience"
category: "Go"
tags: ["golang", "api-design", "documentation", "sdk", "developer-experience"]
description: "Design the path from discovering an API to making the first request, understanding failures, and completing an integration flow."
updated: 2026-11-23
translationKey: "go/api-documentation-sdk-and-developer-experience"
---

An API can return the right data and still be difficult to use. Developers may have to guess where to get a token, which operation to call first, how to shape a request, which errors they can fix, and when a request is safe to retry. When each answer lives on a different page, the developer has to assemble those fragments into a process.

Imagine a ticketing company that exposes an order-creation API. A new developer wants to create a test order, but first has to find the getting-started guide, request access, configure an environment, build a request, interpret the response, and work out how to retrieve the order. The integration experience depends on that entire path, not just on an endpoint or an SDK.

This note follows that path from beginning to end. We will distinguish documentation types, code samples, snippets, SDKs, and frameworks; see how an OpenAPI reference kit supports design, implementation, and checks; and write a small Go client to understand what the documentation needs to explain. The goal is to help readers design an integration experience and prepare to consume an API safely and operationally. It builds on [API capabilities and use cases](/en/notes/go/api-capabilities-use-cases-and-resources/), [the OpenAPI contract](/en/notes/go/api-openapi-design-and-reusable-schemas/), and [guidelines and linting](/en/notes/go/api-guidelines-linting-and-design-reviews/).

## 1. The first success should be measurable

A good Getting Started guide takes a reader from knowing nothing about the API to an observable outcome: making the first request, receiving the first event, or receiving a sample webhook. The time from the beginning to that outcome is often called *Time to Hello World* (TTHW).

TTHW measures more than reading speed. It reveals how many hidden steps block a developer: manually requesting an account, waiting for access, finding a token, installing tools, guessing a base URL, or creating test data. Reducing TTHW means removing unnecessary searches and asking for only what the first flow needs.

Suppose the first request requires an API key, an <code>accountId</code>, a <code>productId</code>, and a callback URL. If the guide makes readers find all four values across unrelated pages, it is not really a quick start. Provide a sandbox, sample data, and explicit credential steps. If the callback is only needed for an advanced flow, do not make it a prerequisite for the first one.

“Hello World” does not have to print those exact words. For a synchronous API, the first success might be a successful request; for a WebSocket, connecting and receiving the first event; for a webhook, receiving a sample POST. Choose a small but meaningful first result and measure the time to reach it. A long TTHW often points to a permission request, missing configuration, or test data that the provider could make clearer.

## 2. A Getting Started guide follows the happy path

The first path should assume that everything works, while still helping the reader when it does not. A clear guide usually:

1. States prerequisites, such as a sandbox account and a minimum Go version.
2. Shows where to get the base URL and credentials, and identifies credentials that are sandbox-only.
3. Gives a command or code sample that can be run.
4. Shows the expected response and explains its important values.
5. Links to the relevant troubleshooting page or next step.

Do not assume that readers already know every term. If they need to understand a bearer token or JSON, explain it briefly in place and link to a deeper explanation. If the API supports several integration flows, one general quick start can lead to focused guides for creating an order, authenticating a user, or receiving a webhook.

End with a concrete next action: open the operation reference to handle more order states, try a payment flow in the sandbox, or move on to production authentication. “Learn more” without naming the next page sends the navigation work back to the reader.

If an API has several methods, request shapes, or responses, examples should show the important variants and their matching inputs and outputs. There is no need to enumerate an infinite number of combinations; identify the branches real users must choose, explain which data changes, and show the expected result. Keep the happy path direct: link rare failures to troubleshooting pages instead of making everyone read them before the first request.

## 3. Reference answers questions about one operation

Developers often reach a reference page from search or a code link. They may read only that page, not the preceding chapter. Each operation should therefore provide enough information to be used on its own:

- purpose and conditions for calling it;
- method, path, path/query/header parameters;
- required permissions or scopes;
- request body, required fields, and data limits;
- successful responses, status codes, and meaningful headers;
- possible errors, their causes, and ways to resolve them;
- request/response examples and links to related flows.

If two operations can return <code>401</code>, explain the error on both reference pages when a reader needs to know how to handle it there. Reference documentation is for lookup, not sequential reading; users should not have to open ten other pages to interpret a basic error.

If an API limits by user, key, or endpoint, the reference should say which limit applies to the operation, how to tell when it has been reached, and what to do next. When quotas vary by account or time, do not publish one fixed number as if it always applies; link to a quota lookup API or endpoint when the service provides one, then explain the request-increase process. Document 429 responses and rate-limit headers according to the contract actually in use; a provider-specific header name does not become an HTTP standard by itself. The [rate limits and admission note](/en/notes/system-design/rate-limits-admission-and-backpressure/) covers policy and algorithm choices in more detail.

An operation page can be detailed and still easy to find. A separate page per operation, or a sensible grouping, can take a search result straight to actionable information. Tags and group names should use words developers are likely to search for, not only internal team terminology.

Figure 9-1 uses Twitch’s reference as an example: it groups resources, endpoints, descriptions, parameters, and responses so a reader can look up one method. Because references are often opened directly from search, each page needs to stand on its own. Repeating common error details on related operations can be better than making developers follow several links; when safe and practical, an embedded API tester lets them try a call from the documentation. Examples and testers must still reflect the live contract.

In the Expert Advice box, Stripe’s Romain Huet treats documentation, code samples, libraries, consistent endpoints/parameters/models/errors, and responsive support as touchpoints in one integration experience. He contrasts older online-payment setup—which could involve many documents, merchant accounts, and custom systems—with connecting through an API. This is an edition-era perspective and example, not a claim about current products or support commitments.

## 4. Tutorials, FAQs, and the landing page do different jobs

A tutorial teaches a task across several operations: authenticate, create a resource, check its state, and handle the result. It explains the order and why that order matters. Prioritize complex areas or those that generate many support requests; the support team often knows where developers get stuck.

Start with tutorials for difficult topics such as authentication, security, or rate limits, then add simpler flows as capacity allows. Metadata such as programming language can help developers filter for the right guide. Keep tutorials synchronized with the API; outdated instructions can make onboarding worse than having no tutorial.

An FAQ makes recurring questions easy to find. Gather them in regular conversations with support, from highly voted Stack Overflow questions, from sales and partner teams, and through a form where developers can submit questions. Remove identifying details, combine duplicates, and write answers with enough context for others to use. If a question keeps returning, adding it to the FAQ may not be enough: the tutorial or API behavior itself may be confusing.

The landing page helps readers understand what the API does, whether it fits their needs, and where to start. A useful page briefly describes use cases, makes the getting-started path prominent, and links to references, SDKs, samples, the changelog, testing tools, and support. It serves new and returning developers, so it should be more than marketing copy. Work with marketing or design and iterate based on user research: developers scan this page to decide whether the API fits and may leave quickly if they cannot find the value they need. Keep it discoverable through search engines and use content that matches what developers search for.

## 5. Documentation evolves with the API

Tutorials and code samples can become wrong when an API changes. If a request field has changed but an old snippet remains on the most visited page, the documentation creates errors instead of preventing them.

A changelog should explain what has shipped, which changes might break existing clients, what service or security changes developers need to know about, and when they take effect. An RSS/feed or notification channel can help users who need to hear about changes without checking the page every day.

A dedicated changelog lets returning users see what changed since their last integration update; email or social posts can announce changes but do not replace a searchable history. The book cites GitHub Releases API as one way to automate release notes. Figure 9-5 shows a source-era Slack example with both recent and scheduled changes. Choose notification channels for the preferences of each developer segment instead of assuming one channel works for everyone.

Terms of service are not merely a checkbox before account creation. They should state what use is permitted or prohibited and define boundaries that clients must design around: rate limits, data-retention periods, how personal data may be processed or shared, prohibited use cases—such as adult content, gambling, or some commercial activities when the service terms disallow them—and the rights to license, resell, or use the API as part of another API. If using the service requires an extra condition, such as acknowledging a privacy requirement, the terms should make that condition clear enough for an integrator to act on it.

Terms may need to change as the API, product, or ecosystem changes. When a use violates them, the provider should point to the relevant clause and help the user move toward compliance; vague terms are difficult for either side to apply. Keep the terms short, direct, and readable instead of turning them into a long ritual that users simply click through. Because they have legal effect, the appropriate legal owner should draft or review them; technical documentation can explain usage boundaries but does not replace legal advice.

Assign ownership for keeping docs current with the API. A release checklist can ask someone to review references, tutorials, SDKs, samples, and the changelog when the contract changes. If material still applies to an older version, label that version instead of making readers guess.

## 6. Samples, snippets, and sample applications are different

A **code sample** shows how to complete a use case. A small sample might show a basic request; a sample application might combine several operations into a business flow. Choose languages that the target developer audience already uses. One clear, consistent sample with comments explaining the API calls can be more useful than many disconnected examples that each follow a different convention. The book uses PHP and Node.js for simple web request–response examples; those are choices in the book’s publication context, not a required list of languages today.

A sample can demonstrate one core capability or combine several operations to show an integration. For an application, choose a real business use case—the book mentions Google I/O and a Twitch chat application—and keep the code clear enough for readers to adapt. If it is optimized too tightly for one scenario, it is hard to reuse. Whether short or long, examples should demonstrate appropriate security and performance practices and be updated when the API contract changes.

A **snippet** is a short piece of code attached to a page, tutorial, or FAQ. It shows only the part a reader should add to an existing program, often in fewer than ten lines; it is not a complete application. A brief explanation should say what step it solves. If imports, variable declarations, or setup are intentionally omitted to focus on one operation, make that context clear. Otherwise, readers may mistake a fragment for a program they can run independently.

The same snippet can be shown in several languages, with a language switcher so readers can change the presentation without leaving the page. This is useful when different developer groups need to follow the same integration step in a language they already know.

An **example in a reference** explains a particular request or value. It should match the schema and documented behavior. A useful example contains enough realistic data to make its meaning clear, without credentials, real personal information, or secrets.

Samples should demonstrate safe defaults: authenticate correctly, handle errors, never log tokens, and close response bodies in Go. A short example that omits a safeguard can be copied into a real application as-is.

## 7. SDKs and frameworks solve different levels of the problem

An SDK (*software development kit*) is a thin layer for calling an API from a language and platform its developers use. Instead of constructing each HTTP request themselves, users call library functions; the SDK handles repeated details such as serialization, attaching credentials, reading responses, and representing errors. A readable, documented public interface helps users understand what they are calling even if the SDK’s internals are optimized or hide implementation details.

No single SDK fits every audience. Base its language, platform, and programming-style choices on the actual developer community, while thinking ahead to rare edge cases that could have significant consequences. In the Expert Advice box, Ron Reiter of Oracle emphasizes preparing bindings across languages, platforms, and styles of use. An SDK can also help less experienced developers use an API and package safe practices. This is a direction for deciding support scope, not a requirement for a small team to release an SDK for every combination immediately.

An SDK can also be split into modules so an application takes only the parts it uses. *Designing Web APIs* uses Facebook's Android SDK as an example of avoiding a dependency on the whole SDK when an application needs only a subset of its capabilities. This is a library-design principle, not a recommendation to create many packages: modules help only when feature boundaries are clear, dependencies are genuinely reduced, and each part can still be tested, versioned, and supported consistently.

A framework goes beyond an SDK: it shapes a use-case-level flow and may hide much of the API structure. An SDK may let an application send a message; a bot framework such as Slack’s Botkit also organizes event handling, conversation state, waiting for a reply, and sending a response through a built-in lifecycle. This layer helps when applications repeatedly coordinate those steps. For a simple API or developers who are comfortable controlling each request, a framework may be unnecessary; consider user proficiency and the cost of learning, integrating, and updating it.

The book’s Cloudinary example shows a REST API serving as the main customer-facing route to upload, manage, transform, and deliver media, alongside an administration console; the company supported that API with SDKs in multiple languages. This illustrates the organization described in the book’s edition, not a claim about the current product.

Not every API needs a framework. If the API is already concise and intuitive, an SDK and samples may be enough. Each additional library needs builds, releases, version support, bug handling, API updates, and usage measurement. When the abstraction is strong enough and stays aligned with the API, an SDK or framework can absorb some client-side changes in a new version: an application can move to the newer library instead of rewriting every call site, and new capabilities can arrive in an updated SDK. This helps upgrades, but it does not guarantee that every change is transparent to the application; compatibility still needs to be checked. Hosting source where developers can discover it, such as GitHub, also makes it easier to report bugs and contribute. Choose languages based on real demand and include maintenance cost before expanding the SDK list.

An SDK can encourage safer API use by providing good defaults and understandable errors. But it does not change the server-side contract. If the server adds a capability before the SDK is updated, library users may not be able to call it even though the API supports it. Keep SDKs aligned with the contract, release updates in a timely way, and state which capability is available in which version. The book also describes generating SDKs from Swagger and API metadata: generation can reduce repeated work, but the output still needs review for interface quality, documentation, and fit with the language.

Measure SDK use separately from direct API calls when the telemetry allows it. This helps the team understand which languages are used and whether the maintenance cost of each SDK is justified by its value. Call volume is only one signal; consider it alongside support requests and developer feedback.

*Designing Web APIs* also treats an SDK as part of how an API scales when many applications call it. A useful SDK removes repeated work from clients, but it should also help them call at a suitable pace, avoid creating unnecessary load, and preserve the limits published by the provider.

### An SDK should respect quotas

If a response includes quota headers, an SDK can read them to adjust its request pace. When it receives <code>429 Too Many Requests</code>, it should return a useful error and retry only after the time indicated by <code>Retry-After</code> or the provider's documented contract. Do not turn an error into an unbounded retry loop: each attempt is a new request and may worsen the overload. An API may use provider-specific headers, so the SDK should interpret only documented fields.

### Pagination helpers should have a bound

An SDK can make paginated APIs easier to traverse through an iterator or clear helper. But a “fetch everything” call can quietly issue hundreds of requests. Let callers cap pages or results, stop when the context is cancelled, and retain page metadata or a cursor so the application can continue deliberately. See [pagination, filtering, and sorting](/en/notes/go/api-pagination-filtering-sorting-and-limits/) for the page-size, cursor, and result-limit contract.

### Compression reduces bandwidth but consumes CPU

JSON responses can use many bytes on the wire. Gzip can reduce the amount transferred per call, especially for large responses over slow networks. The trade-off is CPU time for compression or decompression on the client and server; on mobile devices, CPU also competes with battery and thermal budgets. Measure compression with real payloads and devices. An SDK should not assume every endpoint or environment benefits equally. See [HTTP operations and representations](/en/notes/go/api-http-operations-and-representations/) for representation and content-negotiation rules.

### A client cache reduces requests but creates a freshness boundary

An SDK can temporarily store responses or frequently used data to avoid duplicate API calls. The book gives a few hours as one example when policy permits; this is not a universal default TTL. Expiration should reflect the freshness the use case accepts, HTTP cache guidance, and deletion requirements. Scope caches by user or tenant when data must not be shared; when credentials, user identity, or permissions change, do not return old data because the cache key omitted that identity.

An SDK cache is client-local state; an HTTP cache may add intermediaries and different directives. Do not conflate the two or claim that a local TTL replaces <code>Cache-Control</code>, validators, or security rules. See [caching and conditional requests](/en/notes/go/api-caching-conditional-requests-and-negotiation/) for freshness, revalidation, and cache scope.

### Errors should guide the next action; retries need bounds

An SDK can check obvious conditions such as a missing required parameter before sending a request that is certain to fail. The server must still validate because a client can be old, modified, or untrusted. When an error occurs, preserve its status, error code, and request ID so a developer can decide whether to fix input, request permission, wait for a quota, or investigate the server. Repeating the same request does not fix an authorization error.

Exponential backoff increases the delay between attempts so clients do not keep hitting an API while it is failing. An SDK should bound both attempt count and total time, honor <code>Retry-After</code>, and retry only when the failure type and operation semantics permit it. The book's suggestion that other errors may be retried automatically must be read in context; it is not permission to retry every error. After a timed-out <code>POST</code>, the client may not know whether the server committed the operation. Follow the API's idempotency contract instead of assuming that a missing response means a retry is safe; see [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) and [API error responses](/en/notes/go/api-errors-and-problem-details/).

### SDK reliability depends on release practices and the target platform

Many applications embed an SDK, so a small bug can force several teams to upgrade. Test security, stability, and compatibility before release; state which API/SDK versions are involved and document changes that affect users. For mobile SDKs, track package size, memory, CPU, network calls, and battery rather than measuring only on a development machine.

If OAuth or another complex authentication flow makes onboarding difficult, an SDK can package repeated steps while still letting the application control scopes, consent, and credential storage. Bound concurrent calls so a client does not accidentally create a large burst. Allow useful diagnostic logging, but never log tokens, secrets, or sensitive data. Finally, distribute through the ecosystem developers expect: the book's npm, CocoaPods, RubyGems, and pip examples reflect the ecosystems at publication time; a Go SDK today is commonly distributed as a Go module.

### To scale, check whether clients need to make so many calls

Adding servers is not the only way to serve more users. Ask whether a use case can finish with fewer calls, whether the API can return a more useful representation, or whether clients can use cursors or caching more effectively. SDK behavior and developer feedback can reveal endpoints that are hard to combine, confusing examples, or operations that force clients to poll too often. Use that evidence to improve the contract and guidance; fewer requests can improve both the client experience and service load.

## 8. Debugging tools, sandboxes, and API testers help users investigate

Clear errors are necessary, but they may not show exactly where a request failed. A page for looking up request logs by request ID, a tool for inspecting the response, or step-by-step debugging instructions can help developers resolve issues without opening a support ticket.

A sandbox is isolated from production data. It lets users create, modify, and delete test data without changing real records. Explain how the sandbox differs from production: data, credentials, callbacks, limits, or available behavior. If an API tester can send requests against real data, make the target environment clear before the user submits a request.

An API tester is useful when a developer wants to check one operation before writing code. The user enters parameters, sends the request, and inspects the response. This helps explore the contract and catch configuration errors, but it does not replace an application's integration tests: one manually tested request does not prove that the complete flow works in production code.

A debugging tool does not have to be an elaborate debugger. A web page that looks up logs by request ID may be enough to start; a debugger integrated with the development environment can step through a harder problem. The book notes that, in many cases, a simple log lookup is enough to troubleshoot most issues.

A sandbox can expose a mock object that developers may modify or delete—the book uses a list of images as an example—without touching product data. An API tester, by contrast, may only need valid parameters to call an operation; some testers can use live data. Figure 9-8 shows Google APIs Explorer, where users fill in parameters and issue a request without writing code. This is an example from the book’s edition; an actual tester must make its environment and request impact clear.

## 9. A community extends the docs, but does not replace the essentials

A community can contribute tutorials, videos, samples, answers, and SDKs. These resources provide examples close to how developers actually use the API. The API team can also offer short videos, webinars, online training, or office hours to demonstrate a difficult flow and answer questions from several people at once. These formats require preparation and do not replace searchable references; choose them when watching a demonstration or asking questions live improves learning. A live session can be recorded for developers who join later.

When the community is small, the provider still needs to write the core guides: Getting Started, reference, authentication, errors, policies, and support paths.

Identify who wrote community material, which API version it applies to, and when it was last checked. When the contract changes, maintainers should update the material or label it for its older version. Otherwise, search results can show several conflicting instructions at once.

Videos suit people who want to watch rather than only read, but production costs matter. They can introduce new technology, present general practices, or explore a topic in depth. A live presentation can be recorded to reach later viewers; high-quality video still needs equipment, rehearsal, and presentation skill. The book’s Pro Tip recommends short videos because viewership tends to drop sharply after two minutes. Amir Shevat recounts that after presenting the same material in more than twelve countries, Google found its recordings had more views than the total live audience and invested in a video-production team. This book-era story illustrates the reach of recorded content.

**Office hours** set aside a recurring time for developer questions. The book says the Slack Developer Platform team was too small to meet everyone in person at launch, so it held weekly online sessions; developers and partners attended and learned from one another’s questions. **Webinars** create an online learning session with a presentation, optional screen sharing or video, and questions during or after the event. Amir Shevat’s Expert Advice describes a monthly two-hour web-training session with hands-on exercises for about 50 participants. Those numbers are the author’s experience in the book, not a format every team must copy.

The chapter closes with an important limit: community resources can become tutorials, videos, samples, answers, SDKs, and courses, but the provider must still maintain the foundational guides. Examples in the book’s edition include Google Developer Experts creating content; Slack open-sourcing SDKs and receiving bug fixes/code patches; the volunteer-run Android Academy in Tel Aviv; and Twitch forums used for peer support and feedback to the developer-experience team. Credit authors, state which API version their material applies to, and coordinate updates when the contract changes. A community area on the developer site helps share contributions once enough material exists, but keeping it accurate becomes ongoing work. The chapter’s closing advice is to stay in touch with developers and listen to their needs while building a self-sustaining ecosystem.

## 10. An API design reference kit supports multiple stages

An API design reference kit is a set of artifacts that describes the contract and helps API designers, implementers, testers, operators, and consumers. It is more than an OpenAPI file. It should connect needs, users, use cases, operations, flows, concepts, HTTP representations, security, and known implementation details. A basic kit may include:

| Artifact | Question it helps answer |
| --- | --- |
| Needs, users, use cases, and capability canvas | Who needs to do what, and under which conditions? |
| OpenAPI and schemas | Which operations exist, what data do they exchange, and what behavior and security apply? |
| Guidelines, component library, and linter | Which conventions should the organization's APIs follow? |
| Implementation notes | How do existing systems or limits affect this specific implementation? |
| Mocks, prototypes, or functional checks | Can the design be tried, and can selected expectations be checked? |

The kit starts when needs are identified and can evolve through design, development, testing, and deployment. For a public or partner API, it is input to a more polished portal; technical writers can turn it into guides, references, and a playground. For a private API, the kit itself may be what developers use every day.

Not every project needs every artifact. Invest according to the problem: a complicated pricing rule may benefit from examples or checks; a simple flow in a cohesive team does not need a complex simulator just to complete a checklist. OpenAPI and schemas can support parts of implementation, testing, or a gateway. However, if a gateway rejects a request before it reaches the application, the caller may receive less detail than the application's business error could provide. Decide whether to validate at the gateway and keep error information consistent across layers.


### Let the reference kit accompany the API through its lifecycle

Figure 19.2 places the artifacts side by side to show how each contributes a different part of the picture: initial needs; an API Capabilities Canvas for users, use cases, operations, and flows; OpenAPI for concepts/resources, operations, input/output data, success/error behavior, and security; other documents for implementation context; guidelines, an OpenAPI library, and a linter for the organization's expected API style and behavior; and, when useful, a mock/prototype and functional tests. Bringing them together as a reference kit lets a reader move from purpose to contract and then to the implementation context that matters.

During design, these artifacts give stakeholders a shared surface for checking whether the API meets the need and is usable, interoperable, evolvable, and performant enough. A mock with static data can test early understanding; a more realistic prototype can expose gaps and let consumers try the design before the implementation is complete. This is a design loop: what the team learns may change the Canvas, OpenAPI document, or guideline.

During development, the Canvas and OpenAPI give implementers a view of operations, data, behavior, and security; implementation notes record known constraints in the systems behind the API. OpenAPI can feed code generation or validation, but generated code does not supply all business logic, and basic schema validation does not replace the exhaustive, user-friendly error handling the application must provide.

During testing, machine-readable artifacts can support some automated checks, but they cannot cover every case. Functional tests prepared by someone who understands the design expectations can give developers quick feedback; the implementation team still needs more detailed tests to verify the complete behavior. At deployment, schema and security information may help a gateway validate requests or authorize operations. If the gateway rejects a request before it reaches the application, it may return a generic validation error instead of a more useful business error. Choose where validation runs with that failure experience in mind.

When the API is provided and consumed, present the same kit for its audience. A public or partner API usually needs a friendly portal: operation references, guides for behavior and goals, and a playground or demo when useful. Technical writers can turn the source material into those outward-facing resources. For a private API, the raw kit may be the only documentation internal developers have; a portal generated from OpenAPI, linked to the Canvas and guidelines, plus a static mock can still help even if it is less polished than a public portal. Match the level of finish to the audience and available effort, then keep the artifacts aligned as the contract changes.
## 11. Make OpenAPI a map, not a replacement for every document

OpenAPI can describe names, summaries, explanations, servers, operations, schemas, responses, security, and documentation links. Its overview can point to the original needs, capability canvas, and guidelines. When those links should live elsewhere, <code>externalDocs</code> can lead to a central page containing related materials. If an API primarily exchanges asynchronous messages, AsyncAPI may fit that description better; if a workflow spans several operations or APIs, Arazzo can describe its steps; check that the toolchain supports it. A Postman Collection is a practical way to give consumers requests, responses, and call sequences.

A flat operation list makes readers infer which domain and use cases an API serves. Tags can group operations by concept or use case; a root-level tag list can set the group order in tools that support it. A clear, unique <code>operationId</code> can support references, code generation, and links between artifacts.

Tags describe how to group operations for browsing; they do not necessarily describe execution order. If a flow has steps—such as listing payment sources, listing recipients, and then creating a transfer—describe the sequence in a tutorial, capability canvas, or another flow-appropriate artifact. The operation groups alone do not reveal dependencies, state transitions, or retry behavior.

For example, an API Explorer can put <code>GET /authors</code> in the Author group and <code>GET /authors/{authorId}/books</code> in the Book group, then list Book before Author in the root tags list. Tags describe the kind of data readers will find; they do not turn a reference page into a tutorial.


### Build an overview from a concise description and deliberate links

A useful OpenAPI landing view orients readers before they inspect individual operations. In the book's example, <code>info.summary</code> says in one sentence what the API does; <code>info.description</code> gives more context and supports Markdown, so it can include a “Related material” section. If OpenAPI is not the hub for every artifact, root-level <code>externalDocs</code> can point to a central page. A link can sit closer to a concept in an operation or tag when it applies only to that part. These fields connect documentation; they do not create the missing content.

Figure 19.3 uses OpenAPI 3.1.0. That version's official specification also defines <code>info.summary</code>, Markdown in <code>description</code>, and <code>externalDocs</code> on the root and Tag Object. The fields in the figure are not features that only appeared in a newer release. When editing a real document, still check its declared OpenAPI version and the renderer used by the project.

A small example can put the API's purpose at the top of the file and link to its Canvas and guidelines. Replace these illustrative URLs with the actual documentation addresses:

~~~yaml
openapi: 3.1.0
info:
  title: Transfer API
  version: "1.0"
  summary: Manage transfers between accounts.
  description: |
    Create and track account transfers.

    ## Related design material
    - [API Capabilities Canvas](https://docs.example.com/canvas)
    - [API guidelines](https://docs.example.com/guidelines)
externalDocs:
  description: Full API design reference kit
  url: https://docs.example.com/transfer-api
paths:
  /transfers:
    get:
      summary: List transfers
      tags: [Concept - transfer]
      responses:
        '200':
          description: Transfers returned
~~~

OpenAPI should be a useful entry point, but it need not contain every document in one long description. A summary makes the purpose quick to recognize, a description supplies context, and an external link takes readers to the right artifact. When an operation or tag has its own supporting material, linking at that level saves readers from searching a shared link list.

### Tags group operations by meaning; use-case material preserves sequence

A long operation list in declaration order does not immediately show which operations serve the same concept. Multiple tags on one operation can express two views: which resource it belongs to and how it contributes to a use case. Declaring tags at the root provides their names and descriptions; renderers may use the root tag-list order to order groups. OpenAPI only says tools may use that order, so do not assume every renderer behaves identically. An undeclared tag may also be organized by the tool.

~~~yaml
tags:
  - name: Concept - transfer
    description: Operations that create and inspect transfers.
  - name: Use case - transfer money
    description: Find a source, choose a destination, then create a transfer.
paths:
  /transfers:
    get:
      summary: List transfers
      tags: [Concept - transfer]
      responses:
        '200':
          description: Transfers returned
    post:
      summary: Create a transfer
      tags: [Concept - transfer, Use case - transfer money]
      responses:
        '201':
          description: Transfer created
~~~

The root list can order the “Concept” and “Use case” groups, but it cannot reorder operations inside a group into business steps. A tag is navigation metadata, not a dependency, state transition, or executable call. If readers need to know that they should list sources, choose a destination, and then create a transfer, describe that sequence where order can be preserved.

There are several ways to represent a use case. A tag's <code>externalDocs</code> can link to the exact line in the Canvas, keeping the Canvas as the source of truth. Markdown in a description can provide a numbered list, embed a sequence-diagram image, or show a table; it is easy to start, but the team must keep the summary aligned with the Canvas and OpenAPI document. If consumers need runnable request/response examples and call sequences once the API is available, a Postman Collection may fit better. If the workflow needs a machine-readable structure, consider Arazzo and confirm that the toolchain supports it. Do not ask tags to carry a flow they cannot express.
## 12. Precise schemas give tools more useful information

First identify the data to model and explain what it means; add detailed constraints in a second pass if the team is not yet comfortable with JSON Schema. A sentence saying “quantity must be greater than zero” is understandable to a person, but many tools cannot validate prose. JSON Schema 2020-12 can express machine-checkable constraints with <code>minimum</code>, <code>maximum</code>, <code>exclusiveMinimum</code>, <code>exclusiveMaximum</code>, <code>minItems</code>, <code>maxItems</code>, <code>minLength</code>, <code>maxLength</code>, <code>pattern</code>, and <code>enum</code>. <code>default</code> is a different kind of keyword: an annotation that documents a default value, not a validation rule, and a validator does not insert a missing field. For example, a page size can be capped at 100, or a currency field can use a fixed set of values. An <code>enum</code> can contain any JSON value, not just strings; use it only when the contract's allowed set is genuinely stable.

An exercise in Chapter 19 combines these keywords in a speed schema. The YAML below uses the numeric <code>exclusiveMinimum</code> form from JSON Schema 2020-12; older schema dialects may express the exclusive bound differently:

~~~yaml
components:
  schemas:
    Speed:
      type: object
      properties:
        id:
          type: string
          pattern: "^sp-[a-z]{3}-[0-9]+$"
          examples: ["sp-abc-12345"]
        date:
          type: string
          format: date-time
        value:
          type: number
          exclusiveMinimum: 0
          default: 0
        unit:
          type: string
          enum: [kph, mph]
          default: kph
        direction:
          type: integer
          minimum: 0
          exclusiveMaximum: 360
          description: |
            ##### Implementation details
            Source direction from the SPD23 column in the ZSPD table.
    Speeds:
      type: array
      minItems: 1
      maxItems: 100
      items:
        $ref: "#/components/schemas/Speed"
~~~

This is the <code>components.schemas</code> part of an OpenAPI document; <code>Speeds</code> correctly references the <code>Speed</code> schema. The pattern follows the exercise: the <code>sp-</code> prefix, three lowercase letters, a second hyphen, then at least one digit. The <code>date</code> property uses a date-time format. The level-five Markdown heading marks the note about the <code>SPD23</code> column as implementation guidance; remove internal details from any partner-facing or public version.

<code>minimum</code>/<code>maximum</code> include their boundaries, while <code>exclusiveMinimum</code>/<code>exclusiveMaximum</code> exclude them. Thus <code>exclusiveMinimum: 0</code> requires a value greater than zero; the direction in this example ranges from 0 up to, but not including, 360. <code>minItems</code>/<code>maxItems</code> limit an array's item count, while <code>minLength</code>/<code>maxLength</code> limit a string's length. <code>pattern</code> checks whether a string matches a regular expression; JSON Schema does not add start and end anchors automatically, so a pattern usually needs <code>^</code> and <code>$</code> when the entire string must have the ID shape. If existing IDs follow an external standard, do not add a private prefix that changes their format just to make the pattern easier to recognize; the contract should preserve interoperability with systems using that standard. If the schema includes an implementation note such as the source of <code>direction</code>, mark it for implementers so it is not confused with the public contract.

Here, <code>default: kph</code> records the value the server is expected to use when a request omits <code>unit</code>; the schema does not fill it in. If the API needs that default behavior, the implementation must apply it and the documentation must say so, allowing clients to predict the result.

The book's exercise solution sets <code>default: 0</code> alongside <code>exclusiveMinimum: 0</code>, so the default does not satisfy the constraint on <code>value</code>. This is worth catching when turning an exercise into a real contract. In JSON Schema, <code>default</code> is an annotation: a validator does not insert a missing value. The official guide also says that a default should validate against its schema, although validators are not required to enforce that guidance. If the API actually applies zero as its default, it conflicts with the “greater than zero” rule. Clarify the intent: allow zero, choose a positive default, or omit the default and require the server/client to provide a value.

A limit that depends on an account, configuration, or time cannot be calculated by a static schema. A transaction limit, for example, may vary by account and time; a fixed number or enum would describe some callers incorrectly. If every merchant has a different set of currencies, the contract should explain how to retrieve the allowed values or provide an operation that returns them. A schema should describe what a machine can validate; prose still needs to explain the business meaning, how to discover dynamic values, and the contextual cases.

### When one field changes another field's rules

Some constraints depend on relationships between conditions. <code>allOf</code> requires data to satisfy every subschema; <code>anyOf</code> requires at least one; <code>oneOf</code> requires exactly one; and <code>not</code> rejects data that matches the named schema. Use <code>oneOf</code> when “exactly one choice is valid” is genuinely part of the contract, because a validator may need to check several branches.

With <code>if</code>, <code>then</code>, and <code>else</code>, the schema selects constraints based on the data. For example, if <code>paymentMethod</code> is <code>card</code>, require <code>cardToken</code>; otherwise require <code>bankReference</code>. <code>dependentRequired</code> expresses “if this property is present, another property must also be present”; the reverse dependency is not implied, so declare both directions when both are required. <code>dependentSchemas</code> applies another schema when a property is present. The schemas apply independently; this does not merge or overwrite the original schema.

Keyword names and support depend on the dialect. From Draft 2019-09 onward, the two dependency forms are split into <code>dependentRequired</code> and <code>dependentSchemas</code>; earlier drafts used <code>dependencies</code> for both. Identify the dialect used by the OpenAPI document or validator, then try the actual validator and code generator before relying on these rules.

Overly strict or inaccurate constraints also break clients and code generators. Add a format, pattern, minimum, or maximum only when it is genuinely part of the contract. If a tool does not support a schema keyword, verify its version and capabilities; then decide whether another representation can preserve the meaning without weakening the contract.

## 13. Examples must match the schema and illustrate the intended case

Examples turn abstract types into data a person can picture. Generated docs sometimes show only <code>"string"</code> or <code>"lorem ipsum"</code>; they reveal the primitive type but not what a realistic value looks like. Replace them with plausible synthetic values while removing personal data and secrets. In a <code>Schema Object</code>, JSON Schema 2020-12 stores samples in an <code>examples</code> array; OpenAPI 3.1.0 deprecated the singular <code>example</code> in a Schema Object, and OpenAPI 3.2.1 retains it only for backward compatibility. For a <code>Parameter</code>, <code>Header</code>, or <code>Media Type</code>, OpenAPI uses a named <code>examples</code> map. An <code>Example Object</code> can use <code>dataValue</code> for a schema-shaped value, <code>serializedValue</code> for its serialized wire form, or <code>externalValue</code> to point to external data; <code>value</code> suits backward compatibility when the data is naturally represented in JSON/YAML.

Use an example to answer a specific question. <code>label: "string"</code> does not show what a label looks like; <code>"Monthly saving"</code> does. A <code>200</code> response with <code>data: []</code> can also teach that “no results” is represented by an empty list rather than <code>404</code>—provided that this is actually the API's contract.

An example must satisfy the schema, but passing schema validation does not guarantee that it conveys the right business meaning. A request or response <code>examples</code> map can use keys such as <code>NoTransaction</code> and <code>Transactions</code>: each key identifies a scenario, and its <code>summary</code> tells readers which case they are seeing. The excerpt below shows an empty response and a response containing transactions. Both use HTTP 200 under this illustrative contract; another API may choose a different convention.

~~~yaml
responses:
  '200':
    description: Transactions matching the filter
    content:
      application/json:
        schema:
          type: object
          required: [data]
          properties:
            data:
              type: array
              items:
                type: object
                required: [id, amount]
                properties:
                  id: { type: string }
                  amount: { type: number, minimum: 0 }
        examples:
          NoTransaction:
            summary: No transactions match the filter
            value: { data: [] }
          Transactions:
            summary: Matching transactions
            value:
              data:
                - id: txn-101
                  amount: 250
~~~

A renderer may show examples as tabs or a list, but the presentation depends on the tool. A linter or validator checks structure; a reviewer checks meaning, privacy, state, and relationships between examples. AI-generated examples need the same review as any other data. In OpenAPI 3.1, a value in a <code>Schema Object</code> is a JSON Schema example stored with the schema; an <code>examples</code> map on a Parameter/Header/Media Type contains Example Objects and can reference <code>components.examples</code>. Do not confuse the JSON Schema <code>examples</code> array with OpenAPI's named example map. OpenAPI 3.2.1 also distinguishes data values from serialized values; check the specification version and the tools the project uses.

## 14. Reuse examples and connect them into a flow

When several operations need the same conceptual example, OpenAPI supports defining a reusable example under <code>components.examples</code> and referencing it. This reduces duplication when a pattern needs to appear in multiple operations. A lint rule can remind the team to use the shared example for operations that follow the same pattern. The book illustrates Spectral with <code>oas3-valid-media-example</code> for Media Type examples and <code>oas3-valid-schema-example</code> for Schema Object examples. These rules check whether examples match their schemas; confirm their names and behavior against the ruleset/version of Spectral the project actually runs.

To help readers connect a request with its response, use the same key and summary—such as <code>Success</code>—on both sides. However, request and response examples live in separate parts of OpenAPI, so complete interactions can become awkward to maintain. A Postman Collection or similar format is more appropriate when an example needs to preserve the full request, response, status, and call sequence for testing or simulation.

Do not create every possible data combination during design. The reference kit needs enough examples to explain decisions and help implementers. A larger sample dataset for a portal or demo can be completed after a real implementation exists.

## 15. Put implementation notes in the right place for the right audience

Some details apply only to implementation—for example, which column in an older database supplies an API field, or how the existing system sorts a list. If implementers need that detail to code correctly, put a note in the <code>description</code> next to the schema or operation; Markdown can add a subheading such as <code>Implementation notes</code> to make the intended audience visible. A custom extension such as <code>x-implementation-notes</code> is another option when the toolchain knows how to process and display it.

Shared practices—for example, a cursor-pagination guideline or a convention used by all SDKs—belong in guidelines or shared libraries, so each operation does not repeat the same explanation.

Internal notes may reveal tables, system names, access controls, or architectural limits. Before using the same file for partner or public documentation, remove those details or publish a clean contract. Documentation should not turn an implementation note into a public promise the API does not make.

## 16. Prepare OpenAPI for code generation without distorting the contract

A code generator may use tags to group functions or modules, and <code>operationId</code> to create stable function names. Depending on the tool, tags can also select operations to generate or exclude tags used only for documentation. Names inferred from methods and paths may be long or inconsistent across generators; a clear, unique operation ID is more stable. A linter can check that IDs exist and do not collide. An OpenAPI document can also feed test generation or consuming applications, but generated output still needs review with the generator and configuration the project actually uses.

The chapter exercise makes tags a checkable decision: group operations that return Books first, followed by those returning Authors. Tag an operation by the resource in its returned data, even when the path starts with a different resource. For example, <code>GET /books/{bookId}/authors</code> belongs in the Author group; its tag need not repeat the URL's first segment.

~~~yaml
tags:
  - name: Book
  - name: Author
paths:
  /authors:
    get:
      tags: [Author]
      operationId: listAuthors
  /authors/{authorId}/books:
    get:
      tags: [Book]
      operationId: listBooksByAuthor
  /books:
    get:
      tags: [Book]
      operationId: listBooks
  /books/{bookId}/authors:
    get:
      tags: [Author]
      operationId: listAuthorsByBook
~~~

This is a fragment focused on grouping; a working OpenAPI document also needs parameters for <code>authorId</code>/<code>bookId</code> and responses for each operation. The root tag list places Book before Author for tools that honor that order. A generator may use tags to group generated code and <code>operationId</code> for method names, but the resulting package or class layout depends on the generator and its configuration.

The answer to Exercise 19.1 in Appendix 18 confirms the procedure: declare document-level tags in the order in which groups should appear, then attach the matching tag to each operation. Add a description when it helps distinguish a group; tags support navigation and classification, but do not describe the sequence of a workflow.

Generators do not support every JSON Schema keyword equally. A schema using <code>allOf</code> or polymorphism may produce awkward Go types or make a generator fail. Do not silently simplify the schema until the contract is inaccurate just to suit one tool. First try the actual generator and version the project plans to use. Check whether its output still expresses the contract, then consider a different schema, generator, or handwritten client.

Code generation is a starting point, not proof that an SDK is pleasant to use. Review the generated method names, types, error model, retry behavior, context propagation, credential handling, and documentation. A library that removes boilerplate but leaves users guessing is still a poor experience.

## 17. Mocks, prototypes, and tests answer different questions

A **mock** simulates responses so designers and consumers can try a contract. A static mock can generate data from schemas or examples; some tools can use templates, request inputs, or state that persists between requests to simulate richer behavior. It helps people explore request/response shapes and lets another application begin development in parallel.

An OpenAPI mock is usually more useful when schemas and examples are specific: a tool can generate data with the right shape and, if supported, validate incoming requests. Its generated error responses may still differ from the real API's behavior. The book names Microcks and Postman as example tools; check their current capabilities, versions, and configuration before choosing one.

A **prototype** is an early implementation with the logic needed for the scenario being explored. A mock can use templates to vary IDs or dates, scripts to select immediate versus delayed transfer based on an input date, and saved state so later requests can read earlier results. For example, it can accept <code>POST /transfers</code>, save the transfer under a generated ID, and return that same record to <code>GET /transfers/{id}</code>. If a few flows require extensive mock configuration and scripting, a small prototype with real behavior may provide earlier feedback. Developers can begin with a skeleton that returns static data, add logic as the design becomes clearer, and continue the prototype into the implementation; a complete mock can be built from the real implementation later if it is still useful.

Neither a design-time mock nor a prototype proves that the production API is secure, performs well, or covers every edge case. A mock may return only valid examples; a prototype may implement only the behavior being explored. State clearly which behaviors are simulated so users do not mistake the environment's guarantees.

A functional check can pin down an expectation that might otherwise be interpreted differently: for example, a successful order creation must return an ID, and the same ID must retrieve that order. A Postman Collection can keep requests together and use a post-request script to check that a response matches expectations. Implementation-independent tests are useful when design and development belong to different teams or a third party implements the contract; a portable format can run even when the teams use different languages. A few contract checks cover only part of the behavior and do not replace complete implementation testing for data, behavior, security, performance, and errors.

Testing across the lifecycle can also check data correctness, behavior, performance, and security; roles such as developers, QA engineers, and security specialists may own different aspects at different times. Design-time functional checks clarify selected expectations, but they do not stand in for the whole testing stage.

When several teams in one organization implement a shared API—for example, file upload or health checks—ready-made tests and a reference implementation can prevent incompatible variants. For an industry-wide standard implemented by independent organizations, comprehensive conformance tests are needed to check whether implementations match the standard; the full test suite can be completed later in the standard's lifecycle. These are different scopes: early design tests reduce drift among teams, while a complete compliance suite is an artifact of a mature standard.

## 18. A clear API boundary helps new developers choose the right API

An API that covers every operation in an organization can make it hard to know where to begin. Once resources, operations, and flows are understood, group related operations and look for independent sets that serve a clearer purpose. For example, account information and money transfers may be separate operation sets even though both use an IBAN.

Do not split APIs too early: at the beginning, we may not understand all the use cases or relationships. Do not group everything just because it runs in one application, either. One implementation can expose multiple APIs; separate APIs can still be connected through shared identifiers.

An API name helps readers understand its boundary. Use a name describing a domain, business concept, or capability, such as <code>Money Transfer</code>. Avoid generic names such as <code>API</code>, temporary project names, or internal architecture names that do not tell users what they can do. Choose the name after clarifying operations and purpose because the boundary may change during design. If it fits the routing convention, the name can appear in the base path declared by OpenAPI's <code>servers.url</code>, such as a <code>/money-transfer</code> base for child paths. Use this to help users and gateways distinguish APIs, not because every API must put its name in the URL.

Consider three names for a shipping API: <code>Zeus API</code> says only that this is the API of a project with a code name; <code>Logistics API</code> is more domain-oriented but may be broader than operations that only cover shipping; <code>ReGenesis Shipment API</code> includes the useful capability name “Shipment” but “ReGenesis” will soon become outdated. If the operations focus on shipment, <code>Shipment API</code> describes the boundary more precisely. If the operation set also mixes warehouse management and pricing, revisit the boundary before settling on a name.

Likewise, a university system may separate employee time-off operations from student and course administration. Course and student operations may become smaller APIs when they have independent purposes; sharing course/student IDs for enrollment or exam scheduling does not by itself force them into one API. Check the actual flows and confirm the domain with a subject-matter expert before splitting.

Timing matters when choosing granularity: clarify resources, operations, and flows first, then decide whether they belong in one API or several. If the right split is uncertain, start with a broader boundary and split after the way consumers use the operation groups is clearer. This avoids speculative boundaries, but it can require consumers to change configuration, base paths, or some calling code later. Treat that as a manageable trade-off, not a promise that boundary changes are always transparent.

A name should describe a capability, not tie it to a current application or channel. For example, <code>Online Money Transfer</code> may make readers think the API only supports the web, even though the same business capability can be called from mobile or processed in batches. <code>Money Transfer</code> keeps the focus on what the operations actually provide. Likewise, a broad name such as <code>Banking API</code> sets the wrong expectation if the API only reads account information.

Listing 11.1 shows two path layers: OpenAPI's <code>servers.url: /account</code> is the base path, and <code>/accounts</code> is the resource path beneath it. A gateway can use the prefix for routing, while readers use it to distinguish APIs. A suffix such as <code>API</code> is usually unnecessary in a base path; practical conventions also depend on versioning and routing. A base path is therefore an interface and routing choice; it does not create a sound business boundary by itself.

## 19. Runtime API discovery can help, but needs a reason

HTTP and hypermedia can help a consumer discover how resources are related or which actions are currently available. <code>OPTIONS</code> asks about communication options for its target; a successful response may include <code>Allow</code> to list methods the resource currently supports. A server must include <code>Allow</code> in a <code>405 Method Not Allowed</code> response, and the set of methods can change over time. The <code>Link</code> header can point to a next page, an alternate format, or a related resource. Formats such as HAL, Siren, JSON:API, and JSON-LD standardize some link representations; Siren can also represent actions.

### Use OPTIONS to ask what the target supports

<code>OPTIONS</code> asks a server about communication options for a target without requesting an action on the resource. In the book’s example, the client sends <code>OPTIONS /transfers/123</code>; the server responds with <code>200 OK</code> and <code>Allow: GET, DELETE</code> when that transfer can still be read or canceled. Another resource or state may advertise a different set of methods. RFC 9110 recommends that a successful <code>OPTIONS</code> response send headers describing features that apply to the target, such as <code>Allow</code>; the response may also contain a body that describes those options.

Read <code>Allow</code> within its scope: it lists HTTP methods advertised as supported by the resource at request time, and the server must include it in a <code>405</code> response. It is not a complete list of a user’s permissions, business preconditions, or every possible state transition. For example, <code>DELETE</code> in <code>Allow</code> does not guarantee that the current caller is authorized to delete; authorization and business conditions still belong in the contract. Runtime discovery can supplement documentation, but cannot replace it.

### Use Link to describe relationships without adding coupling

Each link in the <code>Link</code> header identifies a target URI and a relationship through the <code>rel</code> parameter; the <code>type</code> parameter can hint at the representation type. For example, these links point to the next page and an alternate CSV representation:

~~~http
Link: </accounts/123/transactions?page=2>; rel="next"
Link: </accounts/123/transactions.csv>; rel="alternate"; type="text/csv"
~~~

A consumer can follow <code>next</code> instead of constructing pagination rules, or follow <code>alternate</code> to request another format. A link can also connect a transfer to a related source account or beneficiary. But <code>type</code> is only a media-type hint; the client should still read the actual response’s <code>Content-Type</code>. Keep the account or beneficiary identifier in the data when it is a business fact consumers need, even when a corresponding navigation link is available.

A server-provided link does not guarantee that its URI is safe or appropriate for automatic requests. Generic clients should restrict schemes and trusted destinations, avoid sending credentials to an unexpected origin, and apply a policy before following links. This is especially important for server-side programs that fetch URLs automatically, because an untrusted URL can create a path into an internal network. RFC 8288 also notes that link metadata does not itself provide confidentiality, integrity, or trust guarantees.


Standard media types differ in where they place controls. HAL keeps business fields in JSON and adds a <code>_links</code> map for relations such as <code>self</code>, <code>source</code>, and <code>destination</code>. Siren keeps data in <code>properties</code>, publishes links in a <code>links</code> array, and can describe operations in an <code>actions</code> array with a name, method, and target. JSON:API, JSON-LD, and other formats have their own grammars and vocabularies; a JSON object that happens to add a <code>links</code> field is not automatically an interoperable hypermedia contract.

Choose a format only when both the provider and its clients can use it. For details on relations, actions, vocabularies, and how clients parse each media type, see the [hypermedia vocabulary and affordances note](/en/notes/go/api-hypermedia-vocabularies-and-affordances/). For workflows across several resources, see the [hypermedia workflows note](/en/notes/go/api-hypermedia-workflows-and-progress/).



A hypermedia consumer does not need to construct a path from an ID when the response already provides a usable link. This can help when locations or capabilities change, when clients need dynamic discovery, or when a generic client needs metadata to choose its next step. The book also mentions automated or AI clients as possible beneficiaries, provided they understand the media type and vocabulary the provider publishes. Through content negotiation, a provider can let clients request a hypermedia media type in <code>Accept</code> while still serving plain JSON when navigation metadata is not needed. For example, a request could send <code>Accept: application/hal+json</code> or <code>Accept: application/vnd.siren+json</code>; the response should identify the representation actually returned through <code>Content-Type</code>. A provider can also advertise an alternate representation through a <code>Link</code> header with the <code>alternate</code> relation and a <code>type</code> hint. The client still needs to inspect the actual response because this metadata does not replace representation negotiation.

Discovery metadata should not become the only place where business truth lives. If whether a transfer can be canceled is important, the response data should still expose that fact, perhaps through a meaningful state or flag. A link to the source account can add navigation, but should not remove the account identifier if consumers need that data.

Hypermedia adds complexity for providers, clients, and library ecosystems. If developers need a stable, well-documented API and clients already know its operations, it may not be necessary. Choose it when runtime navigation or discovery solves a real need; if the design permits, it can be added later through content negotiation.

Interactive API documentation and hypermedia answer different questions. In Newman’s publication-era example, a service can expose an API-description file beside the program; a library can generate the file from code, and Swagger uses it to create an interface for inspecting endpoints, filling in requests, and trying operations. Generation reduces documentation that must be copied by hand, but the result is trustworthy only when it is generated and reviewed with the deployed version. HAL Browser does something different: it starts from a HAL response and follows links the service actually returns instead of guessing every URL from a list of operations.

Swagger UI therefore helps explore a described contract, while HAL Browser explores paths between resources at runtime. Both depend on the provider exposing a description or links and consumers understanding that format; the interface does not prove that the implementation matches the specification. If the current API does not return HAL links, the browser cannot discover them. Adding a hypermedia representation or links to an API already in use can change responses that current clients depend on, so compatibility and rollout need design; it is not merely a documentation edit.

### Checklist before adding browsing capabilities

- Each API has a purpose, boundary, and name that help consumers understand what it offers.
- Split only when operation sets serve sufficiently independent goals; use shared identifiers to connect related APIs.
- Use <code>OPTIONS</code> and <code>Allow</code> when consumers have a reason to discover a target’s methods at runtime.
- Use <code>Link</code> or an agreed hypermedia media type to publish the next page, alternate formats, related resources, and actions.
- Keep essential business information in the representation, including when a client ignores browsing metadata.
- Check that clients and servers have compatible libraries, versioning, and support; invest in dynamic browsing only when consumers benefit from it.

Chapter 11 closes with the opening of Part 3: even a user-friendly API must fit data and operation access requirements; it should not overload infrastructure or drain a phone battery beyond an acceptable level. Design must also account for the nature of the data, systems, and business: files are not ordinary data, and a system or business may not be available 24/7. Careless changes to an existing API can prevent consumers from using the service.

Part 3 divides these constraints into four stages. Chapter 12 covers security through data sensitivity, safe operation behavior, data integrity, and access. Chapter 13 covers efficient APIs, including design optimization, caching, and processing multiple elements. Chapter 14 examines constraints from data, architecture, and business. Chapter 15 focuses on changing an API while protecting consumers, including versioning and extensibility. This is a roadmap, not evidence that the later chapters’ mechanisms were audited in this block. Continue with the specialist notes on [security and resource budgets](/en/notes/go/api-validation-security-and-resource-budgets/), [authentication and authorization](/en/notes/go/api-authentication-authorization-and-tenants/), [efficiency and caching](/en/notes/go/api-caching-conditional-requests-and-negotiation/), [contextual design review](/en/notes/go/api-guidelines-linting-and-design-reviews/), and [API evolution, versioning, and deprecation](/en/notes/go/api-evolution-versioning-and-deprecation/).


## 20. Put the first request in a Go client

Now connect the documentation to one operation. Suppose the sandbox exposes <code>POST /v1/orders</code>, accepts a product ID and quantity, and returns <code>201 Created</code> with an order ID. The docs must provide the sandbox URL, how to obtain a token, the order-creation scope, a request example, a response example, and possible errors. Here is a small client using the Go standard library:

~~~go
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type CreateOrderRequest struct {
	ProductID string `json:"productId"` 
	Quantity  int    `json:"quantity"`
}

type CreateOrderResponse struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

func createOrder(
	ctx context.Context,
	client *http.Client,
	baseURL string,
	token string,
	input CreateOrderRequest,
) (*CreateOrderResponse, error) {
	body, err := json.Marshal(input)
	if err != nil {
		return nil, fmt.Errorf("encode create-order request: %w", err)
	}

	requestCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(
		requestCtx,
		http.MethodPost,
		baseURL+"/v1/orders",
		bytes.NewReader(body),
	)
	if err != nil {
		return nil, fmt.Errorf("build create-order request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("send create-order request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated {
		errorBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		return nil, fmt.Errorf(
			"create order: %s: %s",
			resp.Status,
			strings.TrimSpace(string(errorBody)),
		)
	}

	var result CreateOrderResponse
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode create-order response: %w", err)
	}
	return &result, nil
}

func main() {
	client := &http.Client{Timeout: 5 * time.Second}
	_ = client // Reuse this client for requests; do not construct one per call.
}
~~~

The code maps to details the documentation needs to explain:

1. <code>json.Marshal</code> turns the Go input into a body that follows the contract.
2. <code>NewRequestWithContext</code> attaches a deadline and cancellation to the request. The client can stop waiting when its caller abandons the operation or the deadline expires.
3. The token goes in the authorization header; do not log it or put it in the URL.
4. <code>client.Do</code> returns transport errors separately from HTTP responses. If the server returns <code>401</code> or <code>422</code>, that is still a response to read and handle, not a transport error.
5. The response body is always closed. Otherwise, the transport may not be able to reuse the connection as intended.
6. The code checks the contract's <code>201</code> status. It does not assume every 2xx response has the same body.

In a real application, reuse the client; Go's <code>http.Client</code> supports concurrent use and maintains connection state. Set timeouts to fit the service-level objective, response size, and caller deadline. The example limits an error body to 64 KiB rather than reading unbounded server data; production code should decode the documented error schema when one exists.

The example does not retry. With a <code>POST</code>, a connection loss after sending the request may leave the client unsure whether the server created the order. Sending it again could create a duplicate. Retry only when the contract allows it and there is a way to identify the attempt—such as an idempotency key supported by the API—or when the client knows the request was never applied. <code>Retry-After</code> suggests when to wait after some responses, such as <code>503</code>; it does not make a non-idempotent request safe to repeat.

## 21. A successful integration goes beyond status 201

After creating an order and receiving <code>ord_4821</code>, the guide should show how to retrieve it, which statuses it may reach, and which event or webhook signals completion if the flow must wait. If the guide ends at <code>201</code>, the reader knows that one call succeeded but not how to complete the task.

In this example, the integrator can call <code>GET /v1/orders/ord_4821</code>, see <code>status: pending</code>, then wait for a webhook or poll according to the instructions. The docs should explain what changes the state, how often to poll, which errors can be fixed, and when to contact support. Where possible, keep the request, response, and matching identifiers together so readers can follow one transaction across steps.

If a response provides a <code>next</code> link or a link to a related resource, an SDK can make it convenient to follow. Users still need reference documentation explaining the state and business effect, not just a URL.

## 22. A changed condition can change the answer

Keep order creation the same but change one condition: the token can read orders but lacks the order-creation scope. The request reaches the server, but the API may return <code>403 Forbidden</code>. The guide should help readers distinguish:

- <code>401</code>: credentials are missing or not accepted;
- <code>403</code>: the caller is identified but lacks permission;
- validation error: the request does not satisfy the contract;
- network error or timeout: no trustworthy response was received;
- <code>429</code> or <code>503</code>: waiting may be appropriate, but retries must respect the contract and request state.

A status code alone does not fully explain the cause. An error schema should provide a stable code, information needed to correct the request, and a request or correlation ID for log lookup. The guide should not encourage blind repetition, especially after a body has been sent and an operation creates data.

## 23. Why a complete endpoint reference can still fail

A reference explains exactly how one operation works. A successful integration must also connect that operation to credentials, environment, call order, data, state, errors, and the consumer's business goal. That is why a complete endpoint page may still leave these questions unanswered:

- Do I have the right permission and am I using the right environment?
- Which operation comes first, and where does its response data go?
- Can I use this request example unchanged in the sandbox?
- After a timeout, how can I tell whether the resource was created?
- Which error requires changing input, requesting permission, or waiting?
- Where do I find the next guide or get help?

To improve the experience, follow one use case as a new developer would: find the landing page, install an SDK or prepare a request, obtain access, call the API, understand the response, handle common errors, and complete the goal. Every step that stops because information is missing points to a place to improve documentation, the SDK, or the API design.

## 24. Check your understanding

A team has a reference page for <code>POST /payments</code> and a generated Go SDK, but new users cannot find a sandbox token, the response example does not match its schema, and a <code>503</code> example says to resend the request immediately even though the request uses <code>POST</code>. Identify three things to fix before adding a framework.

### Suggested answer

1. Add a short Getting Started guide with the sandbox URL, credential and scope instructions, a runnable request, and the expected response to reduce TTHW.
2. Correct or recreate the response example so it passes schema validation and represents the contract. Conflicting examples leave readers unsure whether to trust the schema or the sample.
3. Remove the blind retry instruction. For a <code>POST</code>, the client must know whether the operation was applied or use an idempotency mechanism supported by the API. <code>Retry-After</code> only indicates when to wait; it does not guarantee that repeating the request is safe.

A framework does not solve missing credentials, invalid examples, or unclear retry semantics. First make the contract, happy path, and failure path understandable; then decide which abstraction can help with a recurring use case.

## 25. Remember the model

Think of integration experience as a sequence that can be inspected:

<code>discover the API → understand its purpose → obtain access → try a request → understand the response → complete the use case → operate through failures</code>

The landing page and tags help users discover; Getting Started shortens the first step; references explain operations; SDKs and snippets reduce boilerplate; sandboxes, testers, and mocks enable exploration; schemas, examples, and functional checks clarify the contract; changelogs and ownership keep documentation accurate as the API changes. No single artifact replaces the sequence.

When a developer gets stuck, identify the specific step that lacks information. The fix might be documentation, a sample, a clearer error, a new scope, or an API change. This diagnosis avoids reflexively adding an SDK or framework before understanding the cause.

## Sources

- Arnaud Lauret, *Designing Web APIs*, Chapter 9, “Developer Resources,” pp. 163–184.
- *Designing Web APIs*, Chapter 6, PDF p.110: modular SDK components as a way to avoid requiring an application to include capabilities it does not use. Facebook Android SDK is a publication-era example, not a current dependency recommendation.
- Arnaud Lauret, *Designing Web APIs*, Chapter 6, physical PDF pp.127–130 (printed pp.113–116): rate-limit rollout, SDK support for rate limits and pagination, compression, client-side caching, error handling/backoff, SDK practices, and reducing unnecessary calls. Provider and package examples are edition-era examples.
- Arnaud Lauret, *The Design of Web APIs*, Second Edition, Chapter 11, “Designing user-friendly, interoperable APIs,” pp. 253–264; Chapter 19, “Enriching API design artifacts,” pp. 463–484. Solutions to Exercises 11.1–11.2 and 19.1–19.2 are in the appendix, pp. 504–505 and 520–521. These are the printed page numbers; physical PDF pages differ because of front matter.
- Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.261–263: Swagger and HAL Browser illustrate different ways for developers to explore a described contract and runtime hypermedia links.
- [OpenAPI Specification v3.1.0](https://spec.openapis.org/oas/v3.1.0.html): §§4.8.1–4.8.2, 4.8.10.1, 4.8.11, and 4.8.22 define `info.summary`, Markdown descriptions, `externalDocs`, tag ordering, unique `operationId` values, and the fields in Figures 19.3–19.6.
- [OpenAPI Specification v3.2.1](https://spec.openapis.org/oas/v3.2.1.html): operation IDs, tag ordering, schema dialects, examples, and external documentation.
- [JSON Schema Draft 2020-12: Validation](https://json-schema.org/draft/2020-12/json-schema-validation): type, bound, pattern, and enum assertions.
- [JSON Schema: Conditional schema validation](https://json-schema.org/understanding-json-schema/reference/conditionals): <code>if</code>/<code>then</code>/<code>else</code>, <code>dependentRequired</code>, and <code>dependentSchemas</code>.
- [JSON Schema: Boolean schema combination](https://json-schema.org/understanding-json-schema/reference/combining): <code>allOf</code>, <code>anyOf</code>, <code>oneOf</code>, and <code>not</code>.
- [JSON Schema: Annotations](https://json-schema.org/understanding-json-schema/reference/annotations): <code>default</code> is an annotation and does not fill missing data.
- [Arazzo Specification v1.1.0](https://spec.openapis.org/arazzo/latest.html): workflows made of API-call steps and dependencies.
- [AsyncAPI Initiative](https://www.asyncapi.com/docs): descriptions for asynchronous message-driven APIs.
- [Postman Collections](https://learning.postman.com/docs/use/use-collections/create-collections) and [running collections](https://learning.postman.com/docs/collections/running-collections/running-collections-overview): saving requests and executing a sequence in order.
- [Postman mock servers](https://learning.postman.com/latest-v-12/docs/design-apis/mock-apis/mock-servers/from-a-collection): a mock returns a saved example that matches a request; check current capabilities and configuration before choosing this specific tool.
- [Spectral built-in OpenAPI rules](https://github.com/stoplightio/spectral/blob/develop/docs/reference/openapi-rules.md): the ruleset includes checks for `operationId` and uniqueness; confirm rule names, severity, and configuration against the project's pinned version.
- [Go package net/http](https://pkg.go.dev/net/http): request contexts, clients, response bodies, and HTTP client behavior.
- [Go Modules Reference](https://go.dev/ref/mod): a module is a collection of packages released, versioned, and distributed together; cited for Go's SDK distribution ecosystem.
- [Go: Canceling in-progress operations](https://go.dev/doc/database/cancel-operations): passing deadlines and cancellation through a call chain.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html): §§8.3 and 12.5.1 on <code>Content-Type</code> and <code>Accept</code>; §§9.3.7, 10.2.1, and 15.5.6 on <code>OPTIONS</code>, <code>Allow</code>, and <code>405</code>; §9.2.2 on idempotency and retry.
- [RFC 8288, Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): §§3 and 5 on <code>Link</code> syntax, link relations, and security considerations.

The examples use a hypothetical contract. In a real project, use the host, schema, scopes, status codes, and retry behavior published by that API.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.542–543 (printed pp.504–505), Exercises 11.1–11.2: use API grouping and meaningful naming as examples of design rationale worth making explicit in API documentation.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.558–559 (printed pp.520–521), Exercises 19.1–19.2: order operation groups with the root tag list, assign tags to operations, and enrich the speed schema with formats, bounds, defaults, enums, array limits, references, and an implementation-facing Markdown subsection.

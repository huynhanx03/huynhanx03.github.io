---
title: "API Guidelines, Linting, and Design Decisions"
category: "Go"
tags: ["golang", "api-design", "guidelines", "lint", "openapi", "review"]
description: "Turn reasoned design decisions into useful guidance, automate the parts a linter can check, and review what a tool cannot understand."
updated: 2026-11-25
translationKey: "go/api-guidelines-linting-and-design-reviews"
---

Imagine a team with three APIs for finding accounts. The first uses <code>/account</code>, the second uses <code>/accounts</code>, and the third has both patterns because it has evolved over many years. Each choice may once have made sense in its context. But if every API designer has to guess which one to choose, the team will repeat the same debate and clients will have to relearn how each API works.

We need a way to record good decisions, turn shared decisions into usable guidance, and automate checks for the parts that can be expressed precisely. A tool cannot know what real users need, nor can it infer every business rule. This note connects three activities: making reasoned decisions, building useful guidelines, and combining linting with human review.

This note follows [designing APIs from capabilities and use cases](/en/notes/go/api-capabilities-use-cases-and-resources), [operations over HTTP](/en/notes/go/api-http-operations-and-representations), and [OpenAPI contracts](/en/notes/go/api-openapi-design-and-reusable-schemas). We will follow one path-naming question throughout the note, then change its context to see when a rule applies and when we need a documented exception.

## 1. Not every decision needs an immediate answer

While designing, a team may ask whether a resource should use a singular or plural noun, whether it needs pagination, which error status is appropriate, or whether an ID should be a number or a string. Trying to settle every question in the first round can pull the discussion away from the main problem.

Suppose we only know that users need to see their accounts. We do not yet have to debate the name of every parameter. First identify who calls the API, what they need to do, what data they need, and which constraints matter. Once those points are clearer, we have a stronger basis for choosing paths and queries.

Deferring a secondary decision does not mean ignoring it. Record the question, the current assumption, and the missing information so the team can return to it at the right time. For example, the team could draft <code>/accounts</code> and flag the naming convention for review. This keeps the conversation focused instead of locking in the design too early.

## 2. Define the scope before turning a choice into a shared rule

A decision may affect one operation, the API being designed, or every API in an organization. The wider the scope, the greater the effect of getting it wrong and the more carefully we should examine it.

For example, choosing how to represent a savings account may be local to a banking API. A convention that every collection resource uses a plural noun affects many APIs and clients. We should not make an organization-wide rule from a local example alone.

Before adding a guideline, ask: where does this decision solve a recurring problem? Which systems would it affect? Who needs to coordinate a change? If the answer concerns one endpoint, it may belong in that API's design. If it cuts across APIs, we have a reason to investigate a shared rule.

## 3. Do not treat one running API as sufficient evidence

An existing API is something to learn from, but not every choice in it is a standard. A team may find <code>/account</code> in one working API and assume that is the convention; other APIs may use <code>/accounts</code>. The older pattern may be common simply because it came first, not because anyone evaluated whether it is easier to use.

Look for current guidelines first. If none exist, inspect several APIs, review their change history if available, ask their owners, and check whether the convention still fits today's clients. Counting occurrences is evidence, but it is not proof by itself.

The same applies when looking for an answer with an AI assistant. Open the sources it cites, check the reasoning, and see whether the solution is used in similar contexts. A fluent answer is not evidence by itself.

One useful review lens, similar to a Go style guide, is to consider the reader and maintainer: is the purpose clear, is the design no more complicated than needed, and is it consistent at the right scope? These are review criteria, not language rules or a reason to force every API into the same shape. The [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) puts clarity and simplicity ahead of consistency; consistency does not remove the need to explain why we chose a design.

## 4. Research possible solutions, then test them against your context

When we do not know what to choose, start with internal sources: existing guidelines, APIs owned by the team, the frameworks and libraries in use, or recorded decisions. Then look at standards, other organizations' guidelines, public APIs, books, and articles.

Each source answers a different kind of question. An HTTP RFC describes protocol semantics; another company's API shows one real implementation; an internal guideline records what the organization has agreed to do. They are not interchangeable. A popular API does not prove that a choice fits our domain, security requirements, or clients.

Compare alternatives using the same criteria: user needs, compatibility, security, implementation cost, and ability to evolve. If a search engine or AI summarizes the options, reopen the original sources and check the claims. Search results help create hypotheses; a decision needs verifiable information.

Check the version and implementation context too. A framework may provide pagination or error-format defaults, but if APIs use different stacks, treating each framework default as the standard can create inconsistent contracts. For AI answers, prefer tools that show their sources so you can verify that the sources exist, the information is current, and the solution is common in a comparable context. “A large company does this” is not enough by itself: understand why it fits that company's use case and whether it fits your consumers.

## 5. Record a decision so others can see both the reasoning and the cost

An Architectural Decision Record (ADR) captures an important question, the alternatives considered, the decision, its reasoning, and its positive and negative consequences. It can live in Markdown, a wiki, or the team's documentation system. The purpose is not to add ceremony to every detail; it is to keep consequential decisions from disappearing with their authors.

For a path convention, an ADR might record:

- **Context:** several new APIs are being designed, and clients often have to relearn how to call a collection.
- **Options:** singular nouns, plural nouns, or leaving each choice local.
- **Decision:** new APIs use plural nouns for collections.
- **Reasoning:** the team chose this convention to make the surface more predictable.
- **Consequences:** existing APIs keep their paths; the rule applies to new operations, while a migration is assessed separately when there is a reason.
- **Sources:** guidelines, examples in the system, client feedback, and relevant standards.

Include drawbacks too. If the ADR only says “use plural because it is better,” it does not tell a future reader about the scope, evidence, or conditions that could change the decision.

For a consequential decision, an ADR can separate the **context and problem**, **options considered**, **decision and positive or negative consequences**, **pros and cons of each option**, and **further information and sources**. A project may keep multiple ADRs as a decision log. Not every question needs extensive research: if a term is unambiguous in the domain and use case, record enough reasoning without adding process that creates no understanding.

### Record a constraint as a hypothesis to verify

When a decision follows from a consumer or provider limitation, an ADR should say who confirmed it, where it was observed, which use cases it affects, and what has been tried to verify it. Then record the available options, operating cost, change owner, and the conditions that would prompt the team to reassess.

For example, “the partner system only supports POST/XML” is not enough to become a rule for every API. Confirm the client, its version, and the path through any proxy; ask whether the partner can upgrade or add an adapter; then compare a local adapter, a shared convention, or APIs organized by format or market. If several teams encounter the same situation, an ADR explains the reasoning and a guideline gives a consistent way to apply it. If the capability crosses teams with different ownership, also consider whether one shared API would create release or operational dependencies.

A sound decision does not merely say “we chose X.” It preserves the evidence, scope, cost, and assumptions to monitor so reviewers can tell whether the choice still fits. This turns a verified trade-off into reusable knowledge without making one local limitation a rule for the whole organization.

## 6. An ADR records the reasoning; a guideline helps people work each day

An ADR often explains the full context and tradeoffs. When designing one operation, people should not have to search through ten ADRs to determine how paths, pagination, responses, and errors fit together. A guideline brings accepted decisions together as practical instructions and points to ADRs when the deeper reasoning is needed.

The two documents complement each other. An ADR lets us revisit why we chose a direction; a guideline helps the team apply that choice consistently to common situations. A guideline does not need to reproduce the whole debate, but it should be concrete enough to help someone design an operation and recognize when the guidance does not apply.

Guidelines also help an individual who designs many APIs. They make earlier decisions easier to remember and reduce accidental variation. In a team, they help a newcomer understand conventions instead of guessing from old code.

Guidelines are more than guardrails that make APIs look alike. They can guide a designer across several layers of one operation: paths, statuses, representations, pagination, filters, and errors. A complete recipe keeps a team from assembling an answer from scattered ADRs; automated rules can catch repeated structural mistakes, while a person still needs to judge whether a choice fits the use case and context.

## 7. Governance should help API designers, not just catch them breaking rules

API governance can provide guidelines, tools, advice, training, and a process for handling changes. If governance consists only of a long rulebook and violation notices, designers may see it as policing consistency while client needs are pushed aside.

A supportive system explains how to apply a rule, points to more information, and makes it possible to discuss an unusual situation. A reviewer asks why a design was chosen, explains its impact, and helps find a solution; they do not merely grade it by its name.

Guidelines help even when one person designs an API: they make decisions easier to remember and keep the work consistent over time. When several people or APIs belong to the same organization, a shared guide helps newcomers contribute sooner and reduces reinvention. Governance should enable the whole lifecycle through advice, tools, training, and advocacy; guidelines can also exist without a formal governance program.

This does not make every rule optional. A safety requirement or technical contract may be mandatory. Even then, the requirement needs a source, a scope, and a way to handle a valid exception.

## 8. Use MUST, SHOULD, and MAY with their intended meaning

The words <code>MUST</code>, <code>SHOULD</code>, and <code>MAY</code> distinguish requirement levels in a standard or guideline. [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119.html), as updated by [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174.html), gives them a special meaning when they are uppercase and the document says it adopts that interpretation. <code>MUST</code> is an absolute requirement within the document's scope; <code>SHOULD</code> still permits an exception when its implications have been carefully weighed; and <code>MAY</code> makes a choice optional.

Capital letters do not turn an opinion into a standard. A document should explain which RFC defines these words and what the requirement applies to. If an internal guideline says “an API MUST use UUIDs,” that is an organizational policy once accepted; it is not a rule of HTTP or OpenAPI.

Do not raise every suggestion to <code>MUST</code>. An overly strict rule turns valid differences into violations; a vague rule leaves both readers and linters unsure how to respond. State the conditions, scope, and reasons an exception may be acceptable.

## 9. Useful guidelines combine principles with actionable recipes

A list of isolated rules may not help someone complete a design task. When designing a search operation, they need to consider its path, query, pagination, success response, errors, and returned data together. A recipe such as “Design a search operation” can lead them through those pieces and explain when filters or limits do not apply.

One rule can appear in several recipes. For example, a shared error-response rule may apply to create, update, and search operations. A recipe, in turn, helps the reader see how the rules work together and when they do not apply. The goal is to help complete a design task, not to make everyone memorize a huge rule set.

State conditions and limits in the recipe itself. Searching sensitive data may require a different query design to avoid disclosure. If an endpoint must remain compatible with an older client, a recipe for updating data cannot be applied mechanically as if the API had not shipped.

## 10. Guidelines can contain documents, examples, and tools

Guidelines may include principles and rules, recipes, OpenAPI or JSON Schema examples, templates, a shared component library, process checklists, an ADR template, trusted references, and implementation notes when useful. A linter can automatically check rules that can be expressed in OpenAPI.

A practical guide can combine five kinds of content: (1) principles and rules; (2) actionable recipes; (3) ready-to-use artifacts such as OpenAPI templates, examples, and component libraries; (4) process information such as expected inputs and outputs, roles, when people coordinate, research sources, and an ADR template; and (5) implementation or architecture notes when they clarify a trade-off. Not every kind needs to live in one document.

A shared component is useful when the same definition appears in multiple places. If all APIs must use a common error response, an OpenAPI library can define it once and other documents can reference it. This both reduces repetition and allows a linter to check whether the shared component is being used.

Implementation notes may help designers understand a tradeoff, such as what state a cursor-based pagination approach requires. But do not pack all operations or architecture guidance into the design guide. When implementation detail grows, create a separate document and link it so each guide has a clear purpose.

OpenAPI templates and shared components should be ready to reference instead of copying the same definition into each operation. Reuse reduces the places that need changes and lets a linter check consistent use; in return, references and versions need clear ownership so they do not create ambiguous dependencies. A linter checks what can be stated precisely, while recipes, reviews, and explanations support the parts that require judgment.

## 11. Start with common operations

Do not try to write guidelines for every possible situation before designing the first API. Start with common recipes such as create, read, search/list, update, and delete. They force the team to resolve recurring questions about HTTP methods and statuses, paths, models, errors, pagination, and headers.

For example, a recipe for searching accounts might specify the endpoint, inputs, response, how an empty result is represented, and pagination parameters. From that complete example, the team can derive shared principles and record an ADR for decisions with broader impact. If we write isolated rules without seeing how they work together in an operation, they may conflict.

A search recipe can start from the goal “list transactions” and cover the method and path; the name, location, and required status of filters, pagination, and sorting; data representation; success status, body, and headers; plus possible errors and the no-results case. The team may reuse a Problem Details rule or cursor convention in several recipes, but each recipe should state when it does not apply. Sensitive searches may need a different design because a filter can itself disclose information.

Less common work, such as large file uploads, bulk operations, or multi-step workflows, can wait until there is a real need. Without knowing the infrastructure, security, and client constraints, an early recipe may prescribe the wrong solution and become a hard-to-remove rule.

## 12. Add a rule only when it creates value

Every rule should contribute concretely to usability, compatibility, security, efficiency, or consistency. A rule that every ID must be numeric needs to explain why numbers suit every domain. Without a strong reason, do not apply it to every resource automatically.

Before adding a rule, answer three questions: which problem will it reduce; what is its real scope; and what costs arise when an API cannot follow it? If the only answer is “it makes linting easier,” the rule may help the tool while making the API worse.

A large guideline is not automatically valuable because it is long. Hundreds of disconnected rules can overwhelm people and still miss how rules interact. Prefer well-founded rules and group them into recipes that help solve concrete tasks.

## 13. Evolve a shared guideline as carefully as a shared contract

Guidelines affect existing APIs, integrated clients, documentation, and lint pipelines. If we change a plural-name convention to singular and require every API to change immediately, we may create a breaking change without enough benefit.

A safer evolution path is to use the new convention for new APIs, apply it to new operations when that does not break clients, and design migrations for older APIs only when the benefit is measurable. Before changing a rule, identify who is affected, whether it can roll out gradually, and which version of the guideline or ruleset each project uses.

Do not change pagination behavior or error semantics for a running API merely to make its surface look “cleaner.” Changing the pagination default or switching from <code>400</code> to <code>422</code> can change client behavior even when a designer sees it as an improvement. Avoid a separate guideline version for every edit if the resulting variants are hard to maintain; define how new APIs conform and how older systems can evolve without unexpectedly breaking current consumers.

Guideline versions can preserve history, but many versions make it harder to know which API follows which standard. Versioning helps when a change is intentional; it does not replace planning a migration. A specific list of exceptions is often easier to manage than inventing a separate rule for every old API.

## 14. An exception needs context, not an ambiguous escape hatch

A shared guideline cannot predict every API. An endpoint may be used only by an older system, an already public convention may be impossible to change immediately, or a client group may have a special constraint. An exception can be reasonable if it is clearly recorded and narrowly scoped.

A good exception names the rule, API or operation, reason, owner, and condition that should trigger a review. If an exception exists only in configuration with no explanation, a future maintainer cannot tell whether it is a design decision, an unresolved bug, or a temporary shortcut.

With Spectral, a finding can be customized or ignored for a file and location. Syntax varies by version, so check the documentation for the pinned version. The stable principle is to make an exception as narrow as possible and leave its reasoning easy to find. Disabling a whole rule because one endpoint is valid hides other violations.

## 15. A linter checks API documents; it does not design the API

API linting analyzes a document such as OpenAPI to find authoring problems or violations of guidelines that can be expressed precisely. It can catch a property name outside the agreed convention, an incorrectly required parameter, a missing shared response, or a search operation without required pagination.

A linter can run in an editor, a CLI, or CI. Running it early in design helps the team fix problems before clients depend on the contract. Running it in CI helps keep a shared standard across changes. But the linter only analyzes the inputs configured for it; if the pipeline does not lint every required document, we cannot conclude that all APIs were checked.

Because a linter checks the resulting document, it can be used whether OpenAPI was written by hand, created in an IDE, or exported from an API editor. The way the file was created does not change what the ruleset can or cannot infer from the document itself.

Linting keeps designers from having to memorize every detail. It should give the team more attention for the question of whether the API meets user needs, not answer that question on their behalf. Figure 18.2 shows findings beside the locations in the document: a property name outside the convention, a search operation without pagination parameters, a parameter at the wrong level, or an undeclared security scope. Seeing a problem while the team is still designing lets them fix it before clients depend on the contract; after release, a naming change may require backward compatibility.

Linting is an approach that can apply to different API descriptions, but each tool understands only the formats and rules it supports. The book uses Spectral with OpenAPI, AsyncAPI, and JSON Schema, and notes that the ecosystem also has linters for gRPC and GraphQL. The process of writing guidelines and automating checkable parts can be shared; rules about paths, operations, or HTTP status codes cannot be transferred unchanged to another protocol. Check the formats supported by your pinned tool before choosing a ruleset.

## 16. Separate document errors, design errors, and runtime behavior

There are at least three layers to review:

1. **Is the document valid?** For example, does an OpenAPI key have the right shape and value for the selected format?
2. **Does the design follow an agreed guideline?** For example, is pagination missing from a search operation where the team requires it?
3. **Does the real API behave correctly and safely?** For example, can a client read only accounts belonging to its tenant?

A linter can check the first layer well and some of the second. It may see that a security scheme is declared in the document, but it cannot prove that the handler validates the token correctly, that the query is tenant-scoped, or that the user can read the object identified in the request. The [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x11-t10/) emphasizes object-level authorization checks in each function that accesses data through an ID supplied by the user. That behavior needs architectural review and runtime verification.

Therefore, “lint passed” means only that the document produced no findings from the ruleset that ran. It does not prove that the operation fits user needs, authorization is correct, or the implementation follows the contract.

## 17. Derive rules from guidelines, not arbitrary preferences

Every lint rule needs a basis: an accepted guideline, a technical requirement, a standard, or an ADR. Link from the rule to the relevant explanation. If no reason can be found, reconsider whether the rule is necessary instead of writing the lint code first.

Rules can target two kinds of problems. One checks OpenAPI authoring: is the document structured correctly, are references named correctly, and are reusable components used? The other checks a design guideline: does a collection path follow the convention, does an error response use the shared definition, or does a search include pagination as agreed?

Separating the two helps people understand findings. “Invalid OpenAPI syntax” differs from “the organizational guideline recommends plural names.” The first is a format or contract problem; the second depends on policy and may have an exception.

Each design rule should point to a reason that someone can verify. Spectral can attach a <code>documentationUrl</code> so a finding links to the relevant guideline; if the decision has not become a guideline, the link can point to its ADR. If no valid basis can be found, consider writing a guideline when the rule will help multiple APIs, or remove the rule. Do not turn a personal preference into a mandatory rule just because a linter can check it.

## 18. A rule should solve one problem at a useful size

Do not create one rule called “the API must follow the guidelines.” It is too broad to implement and does not tell someone what to fix. A single rule checking every part of a search operation is also too broad if pagination is mandatory but filters are optional.

Separate the checks into conditions that are easy to understand: a <code>limit</code> parameter exists, its schema has the right type, a <code>cursor</code> parameter exists, and the response has the expected pagination shape. Several rules can then support the search recipe. A precise finding lets a designer fix the right part without rereading the entire guide.

Rule names should be short but identify what is checked. Its description should point to the guidance or state the expectation. If a name is too general, users cannot tell what went wrong; if the description lists ten conditions, the rule is taking on too many responsibilities.

Read the rule through its name and description: readers should be able to tell exactly what it checks. <code>api-guidelines</code> is too vague; one rule combining pagination, filters, and both success and error responses is too broad. A rule such as <code>standard-pagination-parameters</code> can check one clear requirement: a search operation references the shared pagination component. Several small rules can still cover one recipe together, and they do not all need the same severity when one condition is mandatory and another is only recommended.

## 19. Use shared components to reduce what must be checked

Suppose every API must return the same <code>500</code> response. We could lint many details in every response: media type, description, schema, and properties. Or we could define a shared response in an OpenAPI library, require operations to reference it, and lint a single condition: was the reference used?

Shared components reduce duplication in both contracts and rules. When the shared definition changes, every API that references it gets the same change; this is useful, but the wider effect also needs review. Use a shared component for a definition that is truly common, not to merge responses with different meanings just to reduce lint rules.

For example, if an organization requires every operation to return the same <code>503</code> response with a standard schema, that response can live in a shared OpenAPI library. A rule can then check whether each operation points to the expected component instead of checking the entire schema at every endpoint. This works only when the component is trusted and the document being linted still contains the reference to inspect.

Breaking guideline statements into smaller pieces and using common components makes rules easier to implement. If a check still needs to compare several relationships, decide whether that is one justified rule or several smaller ones.

## 20. A rule finds a target, checks it, and returns feedback

A typical rule has three steps. First, it finds the part of the document to inspect. Second, it applies a condition to the value found. Finally, if the condition fails, it reports the problem at the right location with a useful next step.

In Spectral, <code>given</code> selects data, often with JSONPath; <code>then</code> selects the check. A rule for query parameter names can find parameters whose <code>in</code> value is <code>query</code>, then check their <code>name</code> against the agreed convention.

Figure 18.3 reduces that process to a rule that checks query parameter names for camel case:

```yaml
query-name-camel:
  given: '$..parameters[?(@.in == "query")].name'
  then:
    function: casing
    functionOptions:
      type: camel
```

This is an illustrative rule fragment, not a complete ruleset: a working configuration also needs a description, message, severity, and details appropriate to the tool version. The selector finds names for parameters whose <code>in</code> value is <code>query</code>, then the function checks their casing. Before adding it to CI, try the selector with path-level parameters, operation-level parameters, shared components, and references; the right function applied to the wrong elements still produces the wrong result.

Do not start with a long JSONPath expression and assume it is correct. Try it against a valid OpenAPI document that contains the variations the rule should find and the cases it should ignore. A temporary rule can display the selected elements before we add the actual check. If the target is wrong, a correct check and message cannot rescue the rule.

In the book’s Spectral example, one quick way to inspect a target is to temporarily use the <code>undefined</code> function so the rule shows which elements it selected. This is a debugging technique, not the final rule; confirm the syntax against the Spectral version you have pinned.

The book’s example uses <code>$.info.version</code> to target the version in the root document’s <code>info</code> object. A temporary <code>undefined</code> function shows which field the linter selected; then replace it with the real check. This is a debugging step, not the final rule.

## 21. Select the intended elements in OpenAPI

A parameter can live at the path level, operation level, or in components. A rule that searches only <code>paths.*.*.parameters</code> will miss a reusable parameter in <code>components.parameters</code>. Conversely, a broad expression such as <code>$..parameters</code> may select non-OpenAPI parameters if the same key appears in a schema.

JSONPath can use a root path, wildcard, recursive lookup, a choice of keys, and filters. Prefer several readable paths if one complex expression is hard to review. Reusable aliases reduce copy-and-paste and let readers see an intention such as “search operations” instead of decoding an expression.

JSONPath is standardized in RFC 9535, but the Spectral edition used by the book relies on JSONPath Plus, an implementation with features beyond the standard. The same expression may therefore be supported differently by different engines. Check the implementation and version you have pinned instead of assuming every tool labeled “JSONPath” understands the same selectors.

If JSONPath participates in access control or another security mechanism, differences between implementations can lead to unexpected and exploitable behavior. Pin the engine, validate expressions and input data, and test boundary cases before relying on the result to protect data.

The official JSONPath Plus README says the project is not currently being actively maintained. The repository’s releases page still lists v10.4.1, dated June 25, 2026 (checked November 25, 2026). These signals describe different things: the project has published a recent release, but one release does not prove that the maintainers provide ongoing support. When choosing a dependency, consider the maintainer statement alongside release history, issue responses, and the security policy. This status concerns the JSONPath Plus implementation, not the JSONPath standard in RFC 9535, and it does not show which dependency a pinned Spectral version uses internally. If you use JSONPath Plus directly, assess its maintenance; with Spectral, inspect the exact version and dependency separately.

Collection and item resources can be recognized by path shape, then combined with the HTTP method to identify an operation. But that is a heuristic for a particular guideline, not a universal OpenAPI rule. Always test the target against real documents, including nested resources or special patterns.

A few JSONPath fragments show how selection can be combined: <code>$.paths.*[post,put].responses</code> gets responses for POST and PUT operations; <code>$..parameters</code> searches parameter lists at multiple levels; and a filter such as <code>[?(@.in === "query" || @.in === "path")]</code> keeps query and path parameters. <code>@</code> is the element currently being checked. When using a regex filter with recursive lookup, first check that the <code>in</code> field exists, because the filter may also run on elements that are not parameters.

Parameters commonly appear at the path level, operation level, or under <code>components.parameters</code>. We can write three separate selectors: <code>$.paths.*.parameters</code> for the path level, <code>$.paths.*.*.parameters</code> for operations, and <code>$.components.parameters</code> for reusable components. A recursive path such as <code>$..parameters</code> is shorter but can capture unrelated structures.

Aliases give reusable selectors names under <code>aliases</code> and can be extended with a relative JSONPath. In the book’s example, a collection path is identified by the convention that it does not end in <code>}</code>, while a unit path has a path parameter and does end with that character; combining the collection alias with GET creates an alias for search operations. Generic aliases such as <code>#AllParameters</code> can group parameters at the three levels, and <code>#AllQueryParameters</code> filters that group to query parameters. These are conventions from the example guideline, not required OpenAPI meanings; check them against the API’s actual paths. Quote an alias reference in YAML so <code>#</code> is not interpreted as a comment.

## 22. Lint a resolved reference or the original reference?

An OpenAPI element may be inline or use <code>$ref</code> to a local component or shared document. A rule must decide whether it needs the value after resolving the reference or the reference itself.

If the goal is to verify that the resolved parameter has the right name and schema, lint the resolved document. If the goal is to require a shared component instead of copied inline content, lint the raw document so the rule can still see <code>$ref</code>. The wrong mode may prevent a rule from finding the element or make it look as if content had been written inline.

Reference resolution also depends on the base URI and document location. Use tooling compatible with the pinned OpenAPI version and check external references against the team's policy. Do not let a rule use untrusted references to execute code or fetch external sources without review.

In the Spectral version used by the book, a rule runs against a resolved document by default: a selector for <code>parameters.*.name</code> still sees a parameter’s name when its definition came from <code>$ref</code>. Set <code>resolved: false</code> to inspect the raw document and target <code>parameters.*.$ref</code> itself. These modes answer different questions: is the value after resolution correct, or does the contract use the required reference? Try both selectors on the same sample document to confirm that neither mode was inverted.

## 23. Common kinds of checks

For a scalar value such as a field name, pattern, or <code>required</code> flag, apply a small check to the right field. To check property names in an object, inspect its keys rather than its values. To require an object property, target the object and confirm the field exists; if the target is the missing field itself, the rule may never run and therefore report nothing.

The <code>then</code> part can contain one or more checks. Use <code>field</code> to move from the selected element to a child field; for example, check <code>name</code> for its casing and whether <code>required</code> was incorrectly enabled. For an object key, such as a schema property name, use the special field <code>@key</code>, because a key is not the property’s value. Checks such as <code>casing</code> or <code>pattern</code> can receive <code>functionOptions</code>. Combine multiple checks in one rule only when they describe one problem and lead to a coherent fix.

To require a field, target the object that contains it and use <code>field</code> with the <code>defined</code> function. If the selector targets only that field, a missing value produces no element to check, so no finding appears. For a schema’s <code>required</code> list, the book’s example makes the field explicit even when the list is empty: use <code>[]</code> when no property is required. Similarly, to require status <code>500</code>, target the <code>responses</code> object and then check its <code>500</code> field.

For an array, check for a specific item with a condition that states what the array must contain. This can verify that a parameter list includes a <code>Correlation-Id</code> header or that a responses object includes status <code>500</code>. Checking an item in a list differs from checking a property in an object.

For example, to require a <code>Correlation-Id</code> header at the path level, target each path and use <code>field: parameters</code> so the rule still runs when the <code>parameters</code> list is absent. The <code>schema</code> function can check that the list is an array containing an object whose <code>in</code> is <code>header</code> and whose <code>name</code> is <code>Correlation-Id</code>. In JSON Schema, <code>contains</code> finds a matching item and <code>const</code> requires an exact value.

To forbid an element, target the location where it could appear and require that it remain undefined. For example, a path without a path parameter should not have a <code>404</code> response if that is the team's agreed convention. Check the path condition and the response location; do not infer them from an endpoint name.

A guideline may also require the correlation header at the path level and forbid repeating it on every operation. In that case, target operation-level parameters and use the <code>undefined</code> function for items named <code>Correlation-Id</code>. The “must exist at the path” and “must not be repeated on operations” rules check different locations.

One easy-to-miss case is <code>POST /resources/search</code>, which may be used when filters are too sensitive or too large to put in a query string. If the guideline says that this operation must have no query parameters, the rule must inspect parameters at both the path and operation levels; checking only one level leaves another syntactically valid but policy-breaking declaration undetected.

## 24. Check references, schemas, and relationships

To verify a shared response, a rule can check that <code>$ref</code> points to the expected component. For an exact shared header, target path objects, inspect their <code>parameters</code> field, and require an array containing the expected <code>$ref</code> object. The book uses JSON Schema <code>const</code> for the exact reference and <code>resolved: false</code> so the rule can see it. The same pattern can require a response such as <code>500</code> to reference the shared error response. To require a response body to reference a schema rather than define it inline, check that the <code>$ref</code> field exists.

To verify that a model has a required shape, a rule can use JSON Schema. When the value being checked is itself a JSON Schema, the condition must be a schema describing the structure of that schema — a “schema of a schema.”

Do not compare an entire schema sample if each response is allowed to define its own model. Instead, describe the required structure, such as a response with an object named <code>data</code> that contains an array while each operation defines its own item. Partial checks preserve needed flexibility.

For example, a guideline might require every <code>201</code> response schema to define an <code>id</code> property whose type is string or integer, while allowing additional properties. The rule is checking a JSON Schema, not a data instance, so it needs a schema that describes the target schema’s <code>required</code> and <code>properties</code> keys. Using <code>const</code> to compare a whole sample schema would accidentally forbid extra properties.

Another rule could select the schemas of all successful responses for search operations and check their common shape: the response is an object, <code>data</code> is required, <code>data</code> is an array, and each item has <code>properties</code>. Each operation can still define its own array-item schema. Because the selected value is a JSON Schema, the <code>schema</code> function’s condition is a “schema of a JSON Schema”: it describes required keys in the schema document rather than checking an actual response value.

Some requirements compare distant parts, such as requiring a creation request and response to use corresponding read/write model references or matching search filters to the response. Core functions cannot compare data in two distant locations, so Spectral allows a JavaScript custom function to be registered in the ruleset and used like a built-in function. It receives three arguments: the element selected by <code>given</code>, the <code>then</code> options, and <code>context</code>, which includes the path and OpenAPI document. The book’s example selects POST/PUT operations as input and compares the request and response <code>$ref</code> values.

A custom function returns a list of problems; an empty list means no issue was found. A problem can include a message and a precise path. Combining <code>context.path</code> with a branch such as <code>requestBody</code> or <code>responses</code> points the finding to the right field; if no path is supplied, Spectral uses the input location. This code runs in the pipeline and can inspect the whole document, so review correctness, performance, and security as you would production code, and do not load functions from untrusted sources.

In the book’s example, the custom function is registered in the ruleset’s root <code>functions</code> list. Spectral loads its JavaScript file from a <code>functions/</code> directory beside the ruleset (for example, <code>functions/consistentReferences.js</code>); the exported function name may differ from the name used in the rule, but it must be the default export. The selected POST/PUT operation supplies the request reference and the first successful response’s schema reference. If they differ, return two problems, one at each <code>$ref</code>, with paths built from <code>context.path</code>. This gives the author a location for both sides of a broken relationship. Current Spectral documentation also describes <code>functionsDir</code>, so treat the folder shown in the book as its edition’s default and check the option supported by the version you pin.

## 25. A good finding says where the problem is and what to do

A useful finding identifies a meaningful problem, its location, its severity, and a way to fix it. <code>wrong-api</code> or “guideline violation” is too vague. A name and message such as “parameter <code>pageSize</code> must use an integer schema” gives the reader a more concrete next step.

Results should also include every finding that the ruleset can detect. Spectral can report the document line and column along with a dotted path such as <code>components.schemas.Product.properties.buyPrice</code>. If a faulty component is referenced by several operations, report the problem once at the component so the author does not think there are several copies to edit.

When a rule name is not enough to explain a fix, give it a message. Spectral’s message priority is: the rule’s <code>message</code>, then its <code>description</code>, then the message returned by the function. A message can use <code>{{description}}</code>, <code>{{error}}</code> (the function message), <code>{{path}}</code>, <code>{{property}}</code> (the last path segment), and <code>{{value}}</code> (the selected value). Quote a YAML message that contains placeholders so the braces are read as text. For example, <code>"{{property}} must be camelCased"</code> says exactly which property failed; a <code>204</code> response message can offer the concrete choices “remove the body or use a status that permits one.”

The CLI can report a location and severity so the author can find the right line to change; when a terminal is integrated with an editor, that location may open the document directly. In a pipeline, JSON or JUnit output lets other systems consume the findings. The output format does not decide which findings fail the build: severity and the exit-code threshold are separate configuration. With Spectral, check <code>fail-severity</code> and the formatter for the pinned version instead of assuming that every warning blocks CI or that every warning is ignored.

If the convention requires an API version with three dot-separated numbers, a rule can check <code>info.version</code> and show the expected shape in its message. But a pattern that checks three numeric parts implements only the team's chosen convention; do not call it full Semantic Versioning validation unless it also handles parts such as prereleases and build metadata.

Severity should reflect impact rather than being assigned uniformly. A team might use error for something that must be fixed, warning for a recommendation that should be fixed when it is an actual problem, info for an optional improvement, and hint for something to investigate. This organizes feedback; it does not decide whether the underlying rule is correct. The team must define the levels so people respond consistently.

In the book’s interpretation, <code>error</code> is a MUST fix; <code>warn</code> is SHOULD fix if it is a real problem; <code>info</code> is a MAY improvement; and <code>hint</code> calls for further investigation. Spectral defaults to <code>warn</code>, but each rule should state its severity so reviewers know how the team expects them to respond.


Keep a rule small enough to report one kind of problem with one useful severity and repair message. If the presence of a search query parameter is a recommendation, but its schema is mandatory when present, separate the checks: a missing-parameter rule can be <code>info</code>, while an invalid-schema rule can be <code>error</code>. A single rule that checks many unrelated fields cannot explain which failure matters or how to fix it. Spectral also does not let one <code>message</code> vary separately for each <code>then</code> check, so split checks when a shared message would be confusing. This is a diagnostic as well as a maintenance signal: a rule that is hard to explain may be too broad.

## 26. Organize rulesets and roll them out carefully

As rules grow, group them by areas such as OpenAPI authoring, error responses, or security. A main ruleset can extend smaller rulesets. Each rule should include a documentation URL to its source guideline or ADR so someone receiving a finding can understand the reason.

Sharing a ruleset from one source prevents APIs from copying it and drifting apart. Projects can customize which rules apply, add API-specific rules, or try out new rules. Pin a reviewed version; an unexpectedly changing ruleset link can alter CI behavior across projects.

When adding a new rule to many older APIs, start with a report or warning, sort the findings, and then decide where to block builds. If CI suddenly reports hundreds of problems nobody has seen, developers may turn linting off instead of improving the API. Raise severity once there is a fix, an owner, and a practical rollout path.

### Compose shared rules with API-specific rules

Use <code>extends</code> to combine rulesets for distinct concerns, such as OpenAPI authoring, errors, and security. A ruleset may import another by a relative or absolute path or by URL; the merged ruleset can disable an imported rule or change its severity. The book’s example disables the bundled OpenAPI set, then explicitly turns on the syntax/schema check and the path-key rule it wants. Check the syntax against the pinned Spectral version because the configuration format can change.

An API repository can keep a local <code>.spectral.yaml</code> beside its OpenAPI document. It extends the organization’s shared ruleset, adjusts a rule only when the API has a reason, and adds rules that belong to that API. In the book’s example, an experimental rule is marked <code>recommended: false</code> so it is not enabled by default; an API can opt in by setting that rule to <code>true</code>. The local ruleset can also change an imported rule’s severity. Keep the shared rule as the default so the exception remains visible.

Use <code>overrides</code> when one finding is valid or cannot be fixed at a specific location. An override scopes the affected files and rule, then identifies the location with a JSON Pointer. In the book’s example, <code>#/paths/~1accounts/get/parameters</code> points to the parameters on <code>GET /accounts</code>: the slash inside the path key is encoded as <code>~1</code> (and a literal tilde as <code>~0</code>). A narrow override for that rule and location preserves the check elsewhere. Avoid disabling a rule for every file because of one exceptional operation.

Version the shared ruleset with the guideline and keep older versions available while APIs migrate. If a shared rule changes, each API can move deliberately instead of having its CI behavior change because a URL now serves different content. A versioned ruleset is part of the API-design contract between the organization and its API teams.

This fragment shows the relationships: the local file imports shared rules, chooses which built-in rules to use, sets local severity and API-specific rules, then scopes one exception to a file location. The exact syntax is edition- and version-dependent:

```yaml
extends:
  - [spectral:oas, off]
  - https://guidelines.intra/guidelines.spectral.yaml
rules:
  oas3-schema: true
  path-keys-no-trailing-slash: error
  pagination: info
  vocabulary-experimental: true
  bank-http-signature:
    description: Use the bank's HTTP signature convention.
overrides:
  - files:
      - "**/openapi.yaml#/paths/~1accounts/get/parameters"
    rules:
      search-filter-q-defined: "off"
```

### Choose a linter with one representative rule

Before settling on a tool, take a real guideline through the entire path: can the tool read the document format, target the intended elements, return a clear finding, run in the team’s workflow, and reuse a shared rule while allowing a narrow API-specific exception? Try a valid document, one that violates the rule, and a similar case that should not be flagged. This evaluates practical behavior instead of counting features.

The book illustrates Spectral with a YAML ruleset and says JSON, JavaScript, and TypeScript are also possible in its edition. YAML is readable and supports comments; JSON does not support comments; rulesets written in a programming language are more flexible but can become complex, harder to maintain, and less interoperable. Current Spectral documentation lists JSON, YAML, and JavaScript; TypeScript support depends on the version and integration. Start with YAML if it can express the rule, then verify the format against the pinned CLI before adding executable code.

The book predicts that future linters may use AI to suggest or automatically apply fixes and provide guidance from broader context. That is the author’s forecast, not a guarantee that a suggestion matches the domain. Review a suggestion as a design change: compare it with the guideline, consumers, and intended behavior before accepting it.

### Five exercises: apply the rule mechanics

**18.1 — Require a Semantic Version.** Select <code>info.version</code> and apply a pattern with an anchored SemVer 2.0.0 expression. The specification’s JavaScript-compatible pattern accepts the <code>MAJOR.MINOR.PATCH</code> core, optional prerelease, and optional build metadata while rejecting leading zeroes in numeric core and prerelease identifiers. A message should show the expected shape. Try <code>1.0.0</code> and <code>1.2.3-rc.1+build.7</code> as valid examples, and <code>01.2.3</code>, <code>1.2</code>, and <code>1.2.3-01</code> as invalid ones. A simpler three-number regex is a narrower house convention, not full SemVer. Even a full syntax check cannot prove that the major/minor/patch change matches the actual API change.

The full pattern is long because SemVer has rules for prerelease and build identifiers, including leading-zero restrictions. This is the JavaScript-compatible pattern published by the specification; keep it anchored at both ends so a valid substring inside an invalid value does not pass:

```yaml
semver-api-version:
  given: $.info.version
  severity: error
  message: '"{{value}}" must be a valid Semantic Version.'
  then:
    function: pattern
    functionOptions:
      match: '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$'
```

**18.2 — Forbid query parameters on a POST search.** A query parameter can be declared on the path item and inherited by its operations, or declared directly on the POST operation. Check both locations for paths ending in <code>/search</code>; checking only one leaves a valid OpenAPI declaration that violates the guideline. A temporary rule can select query parameters at each level and use <code>undefined</code> to make every match visible as a finding. Test a document with a query parameter at the path level, one at the operation level, a non-query header, and a path parameter. The first two should be reported; the other two should not.

```yaml
post-search-no-query-parameters:
  given:
    - '$.paths[?(@property.match(/\/search$/))].parameters[?(@.in === "query")]'
    - '$.paths[?(@property.match(/\/search$/))].post.parameters[?(@.in === "query")]'
  severity: error
  message: 'POST search operations must not define query parameters.'
  then:
    function: undefined
```

**18.3 — Require a shared 503 response.** Define one reusable response whose JSON body is an object with required string <code>message</code> and optional string <code>endTime</code> using the agreed date-time format. Keep <code>endTime</code> out of the schema’s <code>required</code> array. Then lint every operation’s <code>responses</code> object: use <code>field: "503"</code> with <code>defined</code>, and check that the raw response contains the exact reference to the shared component. A single component carries the body contract; the rule ensures every operation uses it. Validate that the shared component itself still has the required body shape.

ISO 8601 includes more representations than one wire format. In JSON Schema 2020-12, the built-in <code>date-time</code> format follows RFC 3339, a defined subset of ISO 8601. If the API needs that profile, state it in the contract; if it needs a broader ISO 8601 form, define and validate that choice explicitly. Also check whether the validator asserts <code>format</code> or records it only as an annotation: declaring <code>format: date-time</code> alone does not guarantee that an invalid value will be rejected.

Define the reusable response in the OpenAPI document:

```yaml
components:
  responses:
    ServiceUnavailable:
      description: The service is temporarily unavailable.
      content:
        application/json:
          schema:
            type: object
            required: [message]
            properties:
              message:
                type: string
              endTime:
                type: string
                format: date-time
```

Then use a ruleset rule to require the reference on every operation:

```yaml
standard-503-response:
  resolved: false
  given: $.paths.*.*.responses
  severity: error
  message: 'Every operation must use the shared 503 response.'
  then:
    - field: "503"
      function: defined
    - field: "503"
      function: schema
      functionOptions:
        schema:
          type: object
          required: ["$ref"]
          properties:
            "$ref":
              const: '#/components/responses/ServiceUnavailable'
```

**18.4 — Require a string-or-integer ID in every 201 schema.** Target each <code>201</code> response’s <code>application/json</code> schema, then use the <code>schema</code> function with a partial schema of that schema. The condition should require the schema document’s <code>required</code> array to contain <code>id</code>, and its <code>properties.id.type</code> to be either <code>string</code> or <code>integer</code>. Do not compare the entire schema with <code>const</code>; other properties are allowed. This checks the contract’s schema, not a sample response value.

```yaml
created-response-id:
  given: '$.paths.*.*.responses["201"].content["application/json"].schema'
  severity: error
  message: 'A 201 response schema must require an id of type string or integer.'
  then:
    function: schema
    functionOptions:
      schema:
        type: object
        required: [required, properties]
        properties:
          required:
            type: array
            contains:
              const: id
          properties:
            type: object
            required: [id]
            properties:
              id:
                type: object
                required: [type]
                properties:
                  type:
                    enum: [string, integer]
```

**18.5 — Inspect a JSONPath target before trusting it.** The selector in the exercise chooses operations under path keys ending in a slash, then responses whose status starts with <code>4</code> or <code>5</code>. Put it in a temporary rule with <code>undefined</code>; the findings reveal which values matched. Test paths with and without a trailing slash and responses from the 2xx, 4xx, and 5xx ranges in a valid OpenAPI document. After confirming the target set, replace the debugging function with the intended check. A selector that runs without an error may still be selecting the wrong parts of the document.

```yaml
inspect-trailing-slash-error-responses:
  given: '$.paths[?(@property.match(/\/$/))].*.responses[?(@property.match(/^(4|5)/))]'
  then:
    function: undefined
```

## 27. Human review covers what the linter cannot know

Reviewers connect the document to use cases, domain rules, clients, data, access control, operations, and compatibility. They can ask: does this operation help a user finish the intended task? Does the response expose information? Would a rule used across the organization break older clients?

Feedback should describe an observation, its impact, and a question or next step. “This name is wrong” is less useful than “clients already use this path; which integrations would break if we renamed it, and can we apply a new convention without changing the existing endpoint?” If a designer has a valid reason to depart from the guideline, reviewers should consider the evidence and record an exception instead of turning review into a dispute over personal preference.

### Review threats while designing each operation

Security review starts by asking who may use the API, which data and operations they need, and whether one user can affect another user's data. Identify consumers, end users, sensitive data, important operations, and trust boundaries; then trace concrete misuse cases instead of only reading scope names in an OpenAPI document.

Chapter 12 of *The Design of Web APIs* groups design-related failures into six areas. Use them as a map for investigation; one operation can fit more than one row.

| Design signal | What could happen | Where to study the mechanism |
| --- | --- | --- |
| The API exposes more data or operations than needed | A product response includes wholesale pricing even though the interface hides it; an error response reveals infrastructure details | [Validation, sensitive data, and API boundaries](/en/notes/go/api-validation-security-and-resource-budgets/) |
| Business logic is delegated to the consumer | A client must call “deactivate the old address” and then “add the new address”; a failure between calls can leave no active address or two | [Capabilities and use-case boundaries](/en/notes/go/api-capabilities-use-cases-and-resources/) |
| Concurrent updates or request replay corrupt data | A later write overwrites another change; a client retries an order after a timeout and creates a duplicate | [Idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) |
| A protocol or architecture creates a leak | A card number in a query string appears in logs; an error exposes internal details | [Validation and resource budgets](/en/notes/go/api-validation-security-and-resource-budgets/) |
| A consumer receives an overly broad scope | A shopping application only needs to read products, but its token can also update the catalog | [Authentication, authorization, and tenants](/en/notes/go/api-authentication-authorization-and-tenants/) |
| The implementation lacks a check at the right boundary | A caller has a token and knows an `orderId`, but does not own the order; the endpoint still returns it | [Authentication, authorization, and tenants](/en/notes/go/api-authentication-authorization-and-tenants/) |

Figure 12.2 places security across the design process: identify capabilities, represent operations with REST/HTTP, model data, describe the contract in OpenAPI, and enrich the material implementers need. The question changes with each layer: who needs the operation, does the URI or response carry sensitive data, which fields need protection, and what must the implementation check? Security continues through build, test, and operation; changing an operation, representation, or model means revisiting the related assumptions. OpenAPI records what the implementation must do, but the document does not enforce access control.

Designers should not decide alone whether a field is sensitive. Consult the CISO, Data Protection Officer (DPO), legal team, or another qualified expert; review the complete OpenAPI contract with them before settling the representation and operations. Sensitivity also depends on purpose, who can see the data, and the context in which it is used.

A valid bearer token may establish a caller identity or permission to call an API, but the implementation still has to check whether the operation is allowed and whether the resource belongs to the right user or tenant. For example, `orders:read` does not grant access to every `/orders/{id}`: the handler must check that the order belongs to the user in the principal. Similarly, putting a card number in a query string can expose it in proxy logs and telemetry even when the connection uses HTTPS. For each operation, review data exposure, authorization, side effects, replay/concurrency, sensitive-data placement, and the information returned on errors.

The opening checklist in *Designing Web APIs*' security chapter names input and media-type validation, TLS, audit logs, CSRF, and XSS. Treat these as different questions in a threat review, not as a single “secure” switch: W078 explains limits and data checks at the request-ingress boundary; W088 covers browser sessions, CSRF, and XSS; W077 traces identity to operation- and object-level authorization. For a sensitive operation, decide whether an audit trail is needed for later investigation; recording an action does not prevent an unauthorized request.

Record security requirements and expected errors clearly enough in the contract for implementers to know what to check; test both authorized access and cross-user/tenant attempts. API designers cannot solve every infrastructure, token-storage, or DDoS problem, so bring in security experts for questions beyond the design's scope and revisit the design when operations or data change. A checklist and linter help keep questions visible, but they do not prove that runtime access is restricted to the right resource or that the implementation is safe.

Settle a security mechanism before clients depend on it: changing authentication after release usually requires migration and can interrupt integrations. Prefer open standards with broad use and review; if a new mechanism is necessary, involve the right experts to design, test, and challenge it before release. This reduces risk; it does not guarantee that a standard or implementation has no vulnerabilities.

API conventions and documentation should also be checked with API users. Gather developer feedback, explain changes, publish policies and rate limits, and keep documentation and examples easy to find. A good API includes both a contract and the way people learn and get support for using it.

Appendix A of *Designing Web APIs* turns design work into worksheets that can accompany the fictional MyFiles example from Chapter 5 or be reused for another API. Follow the sequence: understand the problem and desired result first, then choose an architecture and write the specification. The worksheets record decisions for stakeholders to review; they do not replace domain analysis or produce a runnable contract by themselves.

| Step | Worksheet fields | Questions to answer |
| --- | --- | --- |
| Goals and users | Problem; impact; up to five user stories using “As a [user type], I want [action] so that [outcome].” | Who has the problem? What will success change for customers and the business? |
| Choose technology | Pattern, paradigm, or protocol considered; pros; cons; selected? | Why does this architecture fit the user stories? Which alternatives were rejected, and at what cost? |
| Record the specification | Title, authors, problem, solution, high-level implementation plan, authentication, other options considered | Can reviewers trace the solution back to the goal and see which decisions remain open? |
| Describe the contract | REST/RPC: URI, inputs, outputs. Event-driven: events, payloads, and useful metadata such as OAuth scope. Errors: HTTP status, error code, verbose error, and description. | What does a consumer send and receive, and how can it understand status or failure? Fill in the table for the chosen paradigm; do not describe an event as request-response when its semantics differ. |
| Validate and implement | Feedback/beta plan; checklist from a specific problem, internal specification and review, through build, docs, partner beta, changes, communication, and release | Who reviews before implementation? Who will try it? How will feedback become an owned, communicated change? |

The book’s implementation checklist separates authentication, authorization, error handling, rate limiting, pagination, and monitoring/logging as tasks within API construction. The team then documents the API, runs a partner beta, collects feedback and revises, prepares change communications, and releases the changes. This is a useful sequence, not a substitute for project-specific checks of data, security, compatibility, and operations.

Describe REST/RPC contracts with [HTTP semantics and representations](/en/notes/go/api-http-operations-and-representations/), [API errors](/en/notes/go/api-errors-and-problem-details/), and [REST/RPC/GraphQL/event paradigms](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/). Authentication decisions connect to [authentication and authorization](/en/notes/go/api-authentication-authorization-and-tenants/); partner feedback and change communication connect to [API feedback and ecosystems](/en/notes/go/api-ecosystems-feedback-and-adoption/). The worksheet is a starting point for questions we might otherwise miss; it does not replace domain analysis or security review.

### The book’s closing checklist: 13 qualities to review together

The conclusion of *Designing Web APIs* connects its chapters in a quality checklist. Each item suggests something to verify; not every item can become a lint rule, and no single item proves that an API is good:

| Quality in the book | Review question | Read next |
| --- | --- | --- |
| Solves a real developer need (ch. 1, 8) | Who has which problem, and how does this API help them do the work better than their current option? | [Use cases and capabilities](/en/notes/go/api-capabilities-use-cases-and-resources/), [ecosystem and adoption](/en/notes/go/api-ecosystems-feedback-and-adoption/) |
| Is consistent (ch. 7) | Do names, representations, and behavior follow conventions clients have learned? | [Guidelines and design review](/en/notes/go/api-guidelines-linting-and-design-reviews/), [API evolution](/en/notes/go/api-evolution-versioning-and-deprecation/) |
| Is stable (ch. 6) | As traffic and usage change, are behavior, limits, and next steps predictable enough for clients? | [Pagination and limits](/en/notes/go/api-pagination-filtering-sorting-and-limits/), [rate limits and backpressure](/en/notes/system-design/rate-limits-admission-and-backpressure/) |
| Is thoroughly documented (ch. 9) | Can a new user find a starting point, understand each operation, and resolve common errors? | [Documentation, SDKs, and developer experience](/en/notes/go/api-documentation-sdk-and-developer-experience/) |
| Avoids unnecessary breaking changes (ch. 7) | Which consumers are affected, what remains compatible, and what migration is needed? | [Compatibility, migration, and versioning](/en/notes/go/api-evolution-versioning-and-deprecation/) |
| Has reasonable rate limits (ch. 6) | Do limits fit the use case, help clients adapt, and avoid retries that add more load? | [API limits](/en/notes/go/api-pagination-filtering-sorting-and-limits/), [rate limits and backpressure](/en/notes/system-design/rate-limits-admission-and-backpressure/) |
| Follows relevant standards (ch. 2) | Do the protocol and representation use shared semantics instead of inventing a private interpretation? | [HTTP and representations](/en/notes/go/api-http-operations-and-representations/), [REST, RPC, and GraphQL](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) |
| Is reliable and secure (ch. 3) | Does the API validate data, permissions, and resource use, and explain what happens when something fails? | [Validation and resource budgets](/en/notes/go/api-validation-security-and-resource-budgets/), [authentication and authorization](/en/notes/go/api-authentication-authorization-and-tenants/) |
| Has a helpful community and support (ch. 10) | Do developers know where to ask for help, and are the answers maintained? | [Ecosystem and adoption](/en/notes/go/api-ecosystems-feedback-and-adoption/) |
| Includes sample code (ch. 9) | Are samples complete, safe, runnable with the API version in use, and tied to real use cases? | [Documentation, SDKs, and developer experience](/en/notes/go/api-documentation-sdk-and-developer-experience/) |
| Is easy to understand and use (ch. 4) | Can a client infer the next step from names, inputs/outputs, and errors without guessing at semantics? | [Use cases and capabilities](/en/notes/go/api-capabilities-use-cases-and-resources/), [documentation and onboarding](/en/notes/go/api-documentation-sdk-and-developer-experience/) |
| Has SDKs for relevant languages (ch. 6) | Do SDKs help target groups, and does an owner keep them synchronized with the contract? | [SDK design and maintenance](/en/notes/go/api-documentation-sdk-and-developer-experience/) |
| Is easy to test (ch. 9) | Can developers try the happy path, errors, and boundary data in a suitable environment without unintended side effects? | [Getting Started and API testing tools](/en/notes/go/api-documentation-sdk-and-developer-experience/) |

This is the book’s summary, not a standard that an API meets by checking every box. Use it to frame review questions, then read the specialist notes in the last column to understand mechanisms, limits, and trade-offs for the API at hand.

## 28. Improve existing APIs in measured steps

If an existing API does not follow a new guideline, begin with a measurable problem, such as clients often sending invalid queries or making many extra requests because of the response. Choose the smallest change that could improve it, assess its effect on consumers, and then measure the result.

Clients and servers are two ends of the same interaction. Designing only one side can create rules the other side cannot use. When transforming an older system, a thin proxy may add a new interface without rewriting a service; however, a proxy has costs, can hide problems, and adds another layer to maintain. Do not use one when a smaller direct change is simpler.

The book's recipes are not a checklist that every API must follow. Some are advice, some require producer and consumer cooperation, and some need runtime behavior on both sides. Choose them for the situation and start with a small improvement whose effect can be measured.

### Choose recipes by expected value and coordination cost

The chapter order helps readers find a subject; it is not a required implementation plan. Some recipes are mostly advice, some are detailed implementation guides, some require producers and consumers to agree on behavior, and others can be applied independently. Start from a real problem, then weigh its expected value against the time, resources, and number of parties that must coordinate.

| Context | Where to start | Keep in view |
| --- | --- | --- |
| Building a new service or API | Begin with the interface design and a few basic conventions the team can apply consistently. | Runtime capabilities such as safe repetition, reversal, extension, or modification often require both sides to understand the same semantics; do not add them just because they sound useful. |
| An organization has a long-lived data model | Use APIs to pass the properties and results services need; choose separate recipes for queries, responses, storage hiding, or caching. | Existing data models are valuable, but letting many services read and write the same tables can couple them to storage structure. This is an architectural choice to evaluate in context, not a ban on every form of data sharing. See [data models and data design](/en/notes/database/data-models-relational-document-key-value-and-graph/). |
| A workflow crosses several services | Start with one common flow, then add recipes for problems observed in that flow. | The workflow chapter has both foundational recipes and patterns for common interactions. Begin simply; skip or adapt a recipe that does not fit. W085 covers [workflow, progress, and hypermedia](/en/notes/go/api-hypermedia-workflows-and-progress/) in depth. |
| Modernizing an existing service | Split the work into independent changes, each aimed at a measurable problem. | A proxy can help as a transition when replacement is not yet possible, but it adds failure modes and maintenance cost; use one only when the operation semantics are understood and safe. |

Recipe names also give teams shared language for recognizing the same pattern across APIs. But calling an endpoint “reversible” does not make it reversible; the contract and implementation must provide that behavior. For changes that need organizational agreement, involve the relevant consumers and service owners.

## 29. Follow a decision from guideline to CI

Return to the two APIs from the opening example. The first has published <code>GET /account</code> and clients depend on it. The second API is new. The team checks current guidance, looks at other APIs, asks clients, compares the impact, and records an ADR: new APIs use a plural collection; the old API keeps its path because changing it would break consumers. These are decisions for different scopes, not contradictory answers.

The guideline turns the ADR into a recipe for new APIs. A linter rule finds collection paths and reports when a convention is violated. In the new API's CI pipeline, the team makes that rule an error so new documents do not drift from the guide. For the older API, the team retains a baseline or a narrowly documented exception. A human reviewer still asks whether the endpoint represents the use case correctly.

Now change one condition: the new endpoint is <code>GET /accounts/{accountId}/statements</code>, the OpenAPI document declares authentication, and linting passes. That does not prove users can read statements only for accounts they own. The handler or use case still needs to check authorization against the actual identity and account; that check must be verified by an appropriate runtime method. Linting cannot infer correct access control from a path name or security scheme.

## 30. Turn design questions into reusable decisions

Part 4 frames API quality as a continuous process: a design should do the right job, be user-friendly and interoperable, and fit constraints such as security, efficiency, backward compatibility, and extensibility. Figure 16.1 connects an initial need to identifying capabilities, designing and describing the interface, enriching the artifacts, and bringing them together as an API design reference kit. Those artifacts support development, testing, deployment, and API provision; feedback from users helps the team improve the design. The part proceeds through guidelines, optimizing OpenAPI documents, automating rule checks, and building a reference kit. It also reminds designers to clarify what implementers need to know: for example, is BALX or BALY the authoritative source table for account balances? The [note on the reference kit](/en/notes/go/api-documentation-sdk-and-developer-experience/) explains these artifacts and how they support API consumers. This is a model for connecting design to later work, not a promise that documentation alone makes an API good.

Pagination is an example of a recurring choice: once a team has chosen a pagination style and understands why it fits, a guideline helps apply it consistently across APIs. Each new operation then avoids reopening the same debate; revisit it only when the use case or evidence changes.

When a question comes up, use a repeatable loop:

1. **Check whether it is time to decide.** If the data model is still unclear, record the options and assumptions, then revisit them when consumer needs, usability, and extensibility are clearer. Deferring a secondary choice is not the same as forgetting it; do not casually leave security decisions or published contract commitments open.
2. **Set the scope.** A choice may apply to one operation, one API, or many APIs across an organization. The more consumers and teams it affects, the more evidence and coordination it needs.
3. **Look for what the team already knows.** Existing guidelines and ADRs may answer the question; a running API helps explain history but does not prove that its choice is still right.
4. **Research further when needed.** Check standards, frameworks, other APIs, and specialist sources; verify versions and compare approaches against your needs, security, efficiency, interoperability, and stack. AI or a well-known product can suggest where to look; read the original sources and the reasoning behind a solution.
5. **Record a consequential decision.** State the question, context, options, decision, positive and negative consequences, and sources. Explain it aloud to a teammate or to yourself; anything hard to explain may reveal an assumption or cost that is still unclear.
6. **Turn recurring choices into guidance.** An ADR preserves the reasoning; guidelines and recipes help people apply it each day. A linter checks what can be expressed as a rule, while human review judges fit to the use case and context.

This loop avoids two extremes: debating every detail before enough information is available, and copying a popular choice without knowing what problem it solves. When design and evidence stay in the reference kit, implementers can understand the contract and its rationale; implementation behavior still needs its own checks.

## 31. Check your understanding

The team wants a rule requiring every resource ID to be a UUID for consistency. An older API uses account numbers supplied by an external system, while a new API has an internal ID. Should the team make this an error for every API immediately?

**Answer:** Not yet. First define the problem UUIDs are meant to solve, the true scope of the rule, its compatibility with existing IDs, and the requirements of integrated systems. Compare the choices using trusted sources, record the ADR with benefits and costs, and decide whether a shared convention makes sense or whether the choice should vary by resource. If the guideline adopts a mandatory rule, a linter can find cases it can represent; older APIs still need a migration plan. A rule being easy to lint is not evidence that it is the right rule.

## 32. Practice applying guidelines to five decisions

The answers below are reasoned applications of the chapter's process, not the publisher's official answer key. Check each situation against real consumers, the domain, current guidelines, and system constraints.

| Situation | Reasoning |
| --- | --- |
| Should a company's first API use <code>GET /contracts</code> or <code>GET /contract</code>? | Another organization's API can provide evidence, but it cannot choose your convention. First establish whether this is a collection or one contract, then check internal conventions and how clients find one or many contracts. Choose a clear convention at an agreed scope, and record the reasoning if it affects several APIs. |
| Should upload and download recipes be written when guidelines are first started? | Only when there is a real use case or a verified pattern. File transfer also depends on size, storage, timeouts, content checks, authorization, retries, and infrastructure. A narrow recipe can cover an active flow and link to specialist notes; an early example should not become a universal rule. |
| Should a fleet API require every vehicle to use the <code>/vehicles</code> resource? | This may help if consumers work with one set of vehicles that shares identity and operations. But check workflows such as assignment, maintenance, and delivery: some may need distinct resources or operations. Do not make a resource name a domain rule before reviewing capabilities and data boundaries. |
| What is wrong with guidelines containing 789 sequential rules, from the base URL to the <code>Location</code> header? | A long list does not tell designers which task to start with, which rules fit together, where the reasons are, or how to handle exceptions. Group principles into recipes, link consequential decisions to ADRs, and automate conditions that can be checked. Improve rules with unclear value or scope instead of only accumulating more. |
| Should every resource ID be a UUID? | No single ID type suits every resource. Compare identity needs, domain standards, source systems, integrated clients, and migration impact for each resource. Standardize on UUIDs only where there is a reason; do not choose the rule merely because it is easy to lint or makes identifiers look alike. |

These are reasoned answers in this note, not the publisher's appendix solutions. The five situations show that guidelines should come from evidence, scope, and cost; a recipe provides a starting point, while the final decision must fit the API and its real consumers.

## 33. Check Exercises 16.1–16.5 against Appendix 18

All five Appendix 18 answers start with the real context and need, then decide whether a rule should be shared:

- **16.1 — Naming resources:** ask the architecture team or guideline owner whether the organization uses singular or plural names, then compare that with the existing API portfolio. One new API is not enough evidence for an organization-wide convention.
- **16.2 — File upload/download:** there is no need to write a recipe before a real use case exists. Wait until file size, lifecycle, access, retry, and client capabilities are known.
- **16.3 — Plural resource names:** when a convention affects multiple APIs, stakeholders need to agree; when it is local, do not turn it into a company-wide rule.
- **16.4 — Hundreds of rules:** rules without explanations and recipes are easy to misapply and can conflict. Organize guidance around tasks, with validated examples and reasons.
- **16.5 — UUIDs for every ID:** global uniqueness is one benefit, not the only criterion. UUIDs can reduce interoperability when external systems already provide suitable identifiers. Compare costs and benefits per resource type and record the decision in an ADR instead of imposing one format everywhere.

These answers do not turn the book's examples into default policy. A useful guideline states scope, rationale, an applicable recipe, and how to handle existing APIs or exceptions.

## References and scope

- Arnaud Lauret, *The Design of Web APIs, Second Edition*, Kin Lane's foreword (PDF pp. 27–28), Chapter 16 (physical PDF pp. 433–448), Chapter 18, and exercise solutions for chapters 16 and 18. The foreword frames consistency and governance across teams; Chapter 16 explains the decision and guideline practices. Spectral examples in the book illustrate mechanisms; check syntax against the version used before adding it to CI.
- Arnaud Lauret, *The Design of Web APIs, Second Edition*, Chapter 12, “Designing a secure API” (physical PDF pp. 307–339; printed pp. 269–301): security across the design process, API-surface minimization, consumer/user permissions, data integrity, protocol leaks, and describing requirements for implementers. This adds review questions; a checklist does not replace experts or implementation checks.
- Arnaud Lauret, *The Design of Web APIs, Second Edition*, Chapter 14 §§14.1.1–14.1.4, physical PDF pp.370–372 (printed pp.332–334): contextual constraint categories, questions for finding limits, challenging assumptions, and recording necessary trade-offs, including team ownership and repeatable patterns. The banking situations are examples from the source, not universal rules.
- Brenda Jin, Saurabh Sahni, and Amir Shevat, *Designing Web APIs* (first edition, 2018), Chapter 3, PDF pp.41 and 60: the security checklist names input/media-type checks, TLS, audit logs, CSRF, and XSS; the conclusion notes that mechanisms become hard to change once clients depend on them, favors broadly reviewed standards, and recommends expert review for new mechanisms. Detailed mechanisms are routed to W077/W078/W088/W089.
- “About the code” (PDF pp. 35–36) says the book's examples use Node.js and Spectral 6. This is the edition's tool snapshot, not an automatic recommendation for a current project; pin your tools and check syntax against the matching documentation.
- Brenda Jin, Saurabh Sahni, and Amir Shevat, *Designing Web APIs*, chapter 11 and Appendix A worksheets. The conclusion summarizes 13 API qualities, calls for validation with real developers, continuous feedback, transparent changes/policies/rate limits, and continued care for the ecosystem after product-market fit.
- *RESTful Web API Patterns and Practices Cookbook*, chapter 8. Select recipes for the context; improve existing systems through small, measurable steps.
- [RFC 2119: requirement levels](https://www.rfc-editor.org/rfc/rfc2119.html) and [RFC 8174: uppercase interpretation](https://www.rfc-editor.org/rfc/rfc8174.html), [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [JSON Schema Validation 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation), [OWASP API Security Top 10 2023](https://owasp.org/projects/api-security-project). The OWASP project still lists its 2023 edition as the latest when checked on November 15, 2026; it is a risk-awareness document, not a substitute for threat modeling or implementation review.
- Spectral changes across versions. The [rules](https://github.com/stoplightio/spectral/blob/develop/docs/guides/4a-rules.md), [custom rulesets](https://github.com/stoplightio/spectral/blob/develop/docs/guides/4-custom-rulesets.md), [custom functions](https://github.com/stoplightio/spectral/blob/develop/docs/guides/5-custom-functions.md), and [CLI formatters and failure severity](https://github.com/stoplightio/spectral/blob/develop/docs/guides/2-cli.md) documentation was checked on November 25, 2026. This was a targeted review, not a complete toolchain audit.
- [RFC 9535: JSONPath](https://www.rfc-editor.org/rfc/rfc9535.html), the [official JSONPath Plus README](https://github.com/JSONPath-Plus/JSONPath), and [JSONPath Plus releases](https://github.com/JSONPath-Plus/JSONPath/releases) were checked on November 25, 2026. The RFC defines the JSONPath standard; the README says the project is not actively maintained, while the releases page lists v10.4.1 dated June 25, 2026. A release alone does not establish ongoing support; also check issue activity and the security policy.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.551–552 (printed pp.513–514), Exercises 16.1–16.5: choose guidance based on the API portfolio, demonstrated needs, shared scope, applicability, and each rule’s rationale.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.555–558 (printed pp.517–520), Exercises 18.1–18.5: validate SemVer, inspect query parameters at both Path Item and operation levels, require a shared 503 response, constrain 201 schemas, and inspect the actual elements selected by a JSONPath expression.

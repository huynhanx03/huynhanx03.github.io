---
title: "Hypermedia Clients and Runtime Validation"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "validation"]
description: "Follow how a client discovers an action, reads the actual representation, validates data, and responds safely when controls or state change."
updated: 2026-11-21
translationKey: "go/api-hypermedia-clients-and-runtime-validation"
---

In [Hypermedia, Vocabularies, and Published Actions](/en/notes/go/api-hypermedia-vocabularies-and-affordances/), we saw how a server can include links and actions in a resource representation. This note moves to the client side: how a program discovers those controls, decides whether it understands them, checks data, and responds when a representation is stale.

We will follow an order-management client whose goal is to cancel an order that is awaiting payment. The client needs to understand HTTP, the response format, and the order vocabulary. It must also defend itself against invalid or unexpected data. Finding an action tells the client how it might attempt an operation; the server must still authenticate the caller and decide whether the operation is allowed when the request arrives.

## 1. A client needs both a goal and an understanding of the exchange

A client does not become “generic” just because it can read JSON. It needs to know the application goal—such as canceling an order—and the mechanics of the exchange: how to select a representation, parse a response, find an action, build a request, and interpret the result.

We can separate those responsibilities into two layers:

- The **protocol and format layer** sends HTTP, reads status and headers, parses supported media types, and finds links or actions according to each format’s grammar.
- The **application layer** understands what “cancel the order” means, which vocabulary action represents it, what the user is trying to accomplish, and what data the client may send.

This separation lets us reuse parsers and HTTP transport without pretending that a machine client understands every domain. A generic parser may display an unfamiliar action to an operator; an application should not execute it until it understands the meaning, policy, and destination.

## 2. Reduce hard-coded URLs one step at a time

When URLs are scattered throughout code, a path change requires us to find and update many call sites. Several approaches can reduce that dependency, each leaving a different kind of work:

| Approach | What the client must know | Remaining cost |
| --- | --- | --- |
| Named URL variables | URLs remain fixed but live in one place | A service change still requires a client or configuration update |
| External configuration | Deployment addresses stay out of code | Configuration must be distributed, secured, and kept in sync with the server |
| A stable entry point | The client knows where to start and discovers later targets | It still needs to understand the media type and relation/action vocabulary |
| Links from the current response | Targets arrive with current context and state | The client must handle dynamic data and decide whether a target is trusted |

Named URL variables keep addresses such as `.../list`, `.../filter`, `.../read`, or `.../update` from being scattered across call sites. They only centralize edits: if the server changes its host or routes, the client still needs updated configuration or a new release. A configuration file separates deployment addresses from source code, but that file must also be distributed and updated. Depending on the platform, changing configuration may still require restarting or redeploying the client.

When a server supports hypermedia, a client often needs only the starting URL; it can follow a relation such as `list` to get the current target from a response instead of storing every path itself. If the server cannot publish links, a service-provided configuration file is an intermediate option. URLs with variables such as `/orders/{id}` should be expanded with an agreed URI Template syntax; do not concatenate strings or invent encoding rules. Choose a library that implements the shared template syntax and validate the destination before calling it.

A static configuration can also lag behind a URL change made by the service team. Teams need a communication path and update plan; client-side monitoring may detect a change sooner, but adds operational work and cannot prevent an unexpected URL change. If URLs must remain in code, treat that as a deliberate fallback and centralize it rather than constructing paths independently at every call site.

A stable entry point is useful when the server publishes follow-up links in responses. It is not a requirement for every hypermedia API; a client can receive a resource URL from configuration or another workflow.

An API may publish a URI Template when a target contains input variables. If both sides use templates, agree on syntax and expansion rules using [RFC 6570, URI Template](https://www.rfc-editor.org/rfc/rfc6570.html). Do not substitute strings into a URL and assume path or query encoding will be correct. Values supplied by a user or a response also need context-appropriate encoding and a destination policy before the client sends a request.

## 3. An SDK should make HTTP easier without hiding its consequences

An SDK makes API calls convenient by providing familiar types and functions. But a convenience method can hide important behavior: how many requests it sends, whether they run concurrently, whether it retries, which redirects it follows, what headers it sends, and how it exposes the response.

Clients do not have to choose between “SDK” and “raw HTTP.” They can use an SDK for common operations and call HTTP directly when a new capability or workflow is not yet supported. A shared HTTP helper should make requests and responses easier to handle while leaving the URL, method, headers, query, body, status, and actual request count visible. If a helper changes one call into several requests, runs them concurrently, or retries automatically, that behavior should be clear in its API and result.

This also creates a feedback loop between clients and services: providers can observe which operations and request sequences clients use to find workflows that are unnecessarily hard. Access logs may help prioritize a safer action or service improvement, but sensitive data must be controlled and logs do not replace conversations with consumers. A client still needs enough HTTP awareness to diagnose behavior when an SDK falls behind the contract.

A useful client boundary preserves both properties: most API calls can use convenient functions, and callers can still inspect HTTP requests and responses when diagnosing behavior or handling an SDK gap. Calling HTTP directly is not automatically safer: the caller still owns deadlines, authentication, status handling, data limits, and response-body cleanup.

In Go, <code>net/http</code> does not treat a non-2xx response status as a transport error. <code>Client.Do</code> may return <code>resp</code> with <code>err == nil</code> for a response such as <code>404</code> or <code>409</code>; the program must check the status according to the API contract. The caller must close <code>resp.Body</code> after using it. A request context can bound the request and response-read lifetime. These are HTTP client responsibilities; this note uses them only to explain the runtime flow. See the [Go net/http package documentation](https://pkg.go.dev/net/http).

### A client is more resilient when it follows messages rather than each business operation

A domain-oriented client may define separate functions such as `refreshList`, `searchList`, `addToList`, and `removeItem`. That is easy to follow while each operation remains stable. But when the service adds a `dueDate` field, changes a method from `POST` to `PUT`, or publishes a new action, the client code must change too. This directly couples the client version to the service’s operation list.

A message-oriented client organizes code around sending a request, reading the response message, displaying its data, and rendering the controls described in that message. Instead of writing separate logic for each action, a renderer can read server-provided forms, fields, and links and build the interface from them. The client can adapt to a new action without a code change when the media type provides enough structure and the renderer already knows how to present those control types.

| Operation-oriented client | Message-oriented client |
| --- | --- |
| Code knows actions such as add, remove, and search | Code handles requests, responses, and controls expressed in the representation |
| A new action usually requires changing and releasing the client | An action may appear in a response without adding a domain-specific function |
| Useful when behavior is domain-specific and the experience needs tight control | Useful when services share a vocabulary and a structured representation |

“No new code is needed” has conditions: the client still needs to understand the media type, vocabulary, and control types; a renderer cannot infer the meaning of an unfamiliar action. If a response is only unstructured JSON/XML, the client may not know which fields are data and which describe actions. HTML can preserve an interaction model through multiple browser implementation changes; for machine-to-machine APIs, structured formats such as HAL, SIREN, or Collection+JSON can provide a similar communication layer when both sides agree on their use.

## 4. Choose a parser from the representation the server actually returned

A client can send <code>Accept</code> to state which media types it understands. The server selects a response and sends <code>Content-Type</code> to identify the representation it actually returned. The parser must be chosen from the response header, not just from what the client requested.

<code>Accept</code> is a content-negotiation preference, not a promise that the server will return exactly one type. Under [RFC 9110 §§12.5.1 and 15.5.7](https://www.rfc-editor.org/rfc/rfc9110.html), when no available representation matches <code>Accept</code>, the server can return <code>406 Not Acceptable</code>; it can also disregard some negotiation fields and return its default representation. A client must therefore know what it can process and how to report an unsupported format.

Parse <code>Content-Type</code> as a media type with parameters rather than comparing the entire raw string. For example, <code>application/example+json; charset=utf-8</code> has a parameter that the client may need to ignore or handle according to that media type’s rules. Type and subtype names are case-insensitive; parameter semantics depend on their definition.

| Result | Client response |
| --- | --- |
| Supported media type | Select its parser, then check the structure the client needs |
| Supported media type with a new parameter | Apply known media-type rules; do not switch parsers just because the raw string differs |
| Unsupported media type | Stop domain processing, report a compatibility error, and limit how the body is displayed |
| Error response | Interpret status and error representation according to the contract; do not parse it as success just because the body is JSON |

### A client can select a parser by media type at runtime

When a client calls multiple services, they may return different representations. The client sends <code>Accept</code> to state which formats it understands; when a response arrives, it checks <code>Content-Type</code> and routes the body to the matching parser. For example, an application might register separate parsers for Collection+JSON, SIREN, and HAL. This is “media type first”: choose how to read a response from its declared format instead of treating every JSON payload as the same structure.

After parsing, a client can convert the wire representation into an internal model through a **Message Translator**. Each translator understands one format’s grammar; later processing works with a more stable model. If the target is HTML for display, a generic translator may be reused across domains. If the client needs a deeper domain model, it needs a vocabulary/profile or schema as additional metadata.

If the response uses an unsupported media type, stop domain processing and report an error suitable for the kind of client: a user interface may show a message; a machine-to-machine client may return an error to its caller or write a bounded log entry. Do not send an unvalidated body directly to HTML or log the entire payload. When a service returns JSON/XML without reliable structure, a profile, or a schema, an adapter that infers field meaning from human-oriented documentation is fragile: a small document or payload change can break the translator.

## 5. A reusable parser is not a reusable business client

A parser for SIREN, HAL, or HTML can extract elements according to a media type’s grammar. A translator can map them into an internal structure for rendering. This lets multiple applications share format-reading code.

But a parser cannot know what <code>cancel-order</code> means, whether a reason is required, or whether the action matches the current goal. The business client must recognize a vocabulary it understands before deciding what to do. It can ignore, record, or safely display unfamiliar controls; it should not execute arbitrary URLs, methods, or content received from a response.

This also limits the claim that “the server can add an action and the client will use it for free.” A generic renderer may display a new control if the format provides enough labels and fields. An automated program should execute only actions whose semantics and policy it already understands. Parsing a structure is not the same as safely performing every business operation.

## 6. Profiles help clients recognize shared vocabulary

A profile is semantic metadata that supplements a representation: it identifies conventions or vocabulary in use. The <code>profile</code> relation in [RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html) identifies a profile that a representation follows; it does not replace the underlying media type or define every API operation.

A client is usually programmed to understand selected profiles. If a response advertises a known profile, the client can use the corresponding domain terms to find properties, relations, or actions. If it encounters an unknown profile, it may still process the parts defined by a media type it understands, but it should not guess the meaning of profile-specific fields.

The book’s examples use <code>Accept-Profile</code> and <code>Content-Profile</code> for negotiation. RFC 6906 defines the <code>profile</code> link relation, not this header pair. A [2021 IETF Internet-Draft](https://datatracker.ietf.org/doc/html/draft-svensson-profiled-representations-00) proposed <code>Accept-Profile</code>, but that draft expired; its response used <code>Link rel="profile"</code>. Treat such headers as service-specific unless an adopted specification says otherwise. The contract must define profile selection, the profile actually used in the response, unsupported cases, and fallback; if the representation changes based on a request header, caches need the corresponding <code>Vary</code> information. A profile URI is usually an identifier; RFC 6906 advises clients not to automatically fetch every such URI as an ordinary link.

In the book’s pattern, the client sends <code>Accept-Profile</code> with the desired profile; the service responds with <code>Content-Profile</code> to identify the vocabulary used to produce the representation. If the profile is unsupported, the service may return <code>406 Not Acceptable</code> with <code>rel="profile"</code> links listing suitable profiles — in the body or an HTTP <code>Link</code> header — so the client can choose again. Both parties must agree on this behavior; HTTP does not require every 406 response to include a list of alternatives. If a response advertises several profiles, the client looks for an identifier it understands before using those domain terms.

A profile URI does not need a new version for every small change. Keep compatible additions in the same vocabulary while old clients still behave correctly; for a breaking change, publish a new identifier and maintain the old profile through a transition period. Compare the profile identifier actually used by the response with the set the client supports instead of inferring compatibility from a version-like string alone.

Profiles, schemas, and OpenAPI address different questions:

| Description | Main question |
| --- | --- |
| Media type | What grammar does the response use, and how should its parser read it? |
| Profile/vocabulary | What do the domain terms in the representation mean? |
| JSON Schema | What structure and constraints apply under a selected dialect? |
| OpenAPI | Which operations, parameters, requests, responses, and security requirements does the API describe? |

They can be used together. A profile does not replace a schema; a schema does not explain a business workflow; and OpenAPI does not automatically turn a response into a list of actions that changes with runtime state. See [OpenAPI contracts](/en/notes/go/api-openapi-design-and-reusable-schemas/).

### A profile document is a shared vocabulary between client and service

A profile is useful when it lets both sides use the same names for the same meanings, even if each service has a different implementation. In the book’s ToDo example, a profile document describes the application’s purpose, the `id` and `body` data, the `home`/`list` concepts, and actions such as `goHome`, `goList`, `doAdd`, and `doRemove`. It also connects actions to their required input: adding an item needs its content; removing one needs its identifier. The book classifies actions as `safe`, `unsafe`, or `idempotent`; a client must understand how the chosen profile and media type define those labels rather than treating them as new HTTP rules.

The service and client can publish or consume the same vocabulary document, for example a profile written in ALPS. Once configured with a starting URL, profile, and media type, a client can read affordances in the response and send requests using action/relation names the two sides agreed on. The profile helps the client understand *names and meaning*; runtime links/forms still provide the target and concrete data for a particular interaction.

Separating a vocabulary profile from documentation for one service can reduce the client’s dependence on that service’s implementation details. If a service has no stable vocabulary, an integration team can create a profile from existing API documentation, assign ownership and versioning, and share it with the client code. This remains a static contract that must be updated when the vocabulary changes; OpenAPI can be a useful source describing operations, but a profile and OpenAPI answer different questions. The greatest benefit comes when the service returns hypermedia that matches the profile. Otherwise, a client can use the vocabulary as if it were receiving runtime controls, but must connect those names to static configuration or an adapter itself.

Recipe 4.5 poses the next question: if a client accepts only selected known profiles, how can it confirm at runtime that a service supports the vocabulary it needs? The negotiation mechanism begins on the next page and is recorded in the next reading block.

## 7. Keep resource identifiers distinct from identifiers inside a response

A response can contain names that look similar but have different scopes. The book groups identifiers within a document into four kinds, then distinguishes the target URI:

| Label in the book’s model | Scope | Example role |
| --- | --- | --- |
| <code>ID</code> | Unique within one document | Select an element in the current list |
| <code>NAME</code> | Unique within an application convention | Find a named form or element |
| <code>REL</code> | Shared relation name | Recognize <code>self</code> or <code>next</code> |
| <code>TAG</code> | Solution-specific classification | Filter by a class or tag |
| <code>href</code> | Target URI | Access the linked resource |

Do not require an internal <code>id</code> to equal a public URL. A URL may change when a host is moved, a proxy is added, or routing changes, while a business identifier stays stable. Also, do not treat every string as interchangeable: a relation describes a link relationship, whereas an action name identifies a capability in an application vocabulary.

ID/NAME/REL/TAG are the book’s classification model, not a requirement that every media type expose all five fields. Each format defines its own structure and scope; the client must follow the actual format specification it receives.

The book’s example follows a client that updates a user from one starting URL. It finds the `nickSearch` form in the response, submits the query `mingles`, reads the returned user data, and then finds the `userUpdate` form to change the email; it can follow `emailSearch` to check the result. The script needs to know the form/action names and the data to submit, but only needs the configured starting URL; the server supplies the later action URLs in its responses. This reduces hard-coded routes and separates business flow from whether a representation uses HTML, MASH, or SIREN.

The example record carries different metadata: `id` uniquely identifies it within the document; `href` is a system-wide URI for access; `name` is an application-vocabulary name; `rel` is a shared relationship; and `tags` are solution-specific filters. A record’s `id` need not equal its `href` URL. Keeping them separate lets the host, proxy, or service location change without changing the client’s internal identifier.

## 8. Hypermedia formats expose different kinds of controls

The book uses nine “H-Factors” to compare what formats can express. This is the author’s framework, not a registered HTTP taxonomy:

| Factor in the book | What can the client discover? | Example used in the book |
| --- | --- | --- |
| <code>LE</code> — embedded link | Content embedded in the current view | HTML <code>img</code> |
| <code>LO</code> — outbound link | Target for another view/resource | HTML <code>a</code> |
| <code>LT</code> — link template | Inputs to expand before calling | URI Template |
| <code>LN</code> — non-idempotent action | An operation that may create an additional effect when repeated | HTML <code>POST</code> form |
| <code>LI</code> — idempotent action | An operation designed to have the same requested effect when repeated | <code>PUT</code> action in the example |
| <code>CR</code> — read request control | Details about read preferences | <code>Accept</code> header |
| <code>CU</code> — update request control | Encoding for submitted data | Form <code>enctype</code> |
| <code>CM</code> — HTTP method control | Method to use for an action | Form <code>method</code> |
| <code>CL</code> — link-relation control | Relation attached to a link/action | <code>rel="create-form"</code> |

The examples describe factors a format can expose; they do not replace HTTP semantics. A <code>POST</code> form does not become idempotent by itself. A client can ask whether a format exposes navigation links, templates, methods and request content, and relations that help explain purpose, or whether the client must rely on external knowledge.

An HTML form describes a target, method, and fields according to HTML grammar. Base HAL focuses on links and embedded resources; it does not define general forms. SIREN has actions and fields. HAL-FORMS is an extension to HAL described by a [project specification](https://rwcbook.com/hal-forms/), not part of base HAL forms. Registered media types can be looked up in the [IANA Media Types Registry](https://www.iana.org/assignments/media-types), but registration does not prove a particular server or client supports them. Each format is useful only if the server emits it and the client has a matching parser; the H-Factor comparison does not show that one is best for every API.

### An H-Factor signature shows how much the client must know on its own

Each media type has an **H-Factor signature**: the set of hypermedia factors that the format can express. Figure 4-2 compares SVG, Atom, and HTML; the book points out that SVG supports <code>LE</code> and <code>LO</code>: it can embed content such as an image and link to another target. The book also says that SIREN supports the full range of H-Factors, while base HAL supports only a few.

This signature helps estimate how much a client must hard-code. If a response describes an action's method, target, input data, and relation, the client can obtain those details from the response instead of guessing them from a URL. The more of the factors a client needs that a format can express, the more chance the client has to survive changes to hypermedia details. But “more factors” does not mean the client understands every business operation: it still needs to know what an action means, select a media type with a matching parser, and apply application policy. A plain JSON body also does not gain link/action semantics just because it contains strings that look like URLs.

The book's HyperCLI example configures only a starting URL. From a SIREN response, the script reads the first entity's <code>href</code> and properties, changes its <code>tags</code>, and submits the data through the <code>taskFormEdit</code> action published by the service. It then reads the entity again to confirm the result. The script does not supply the update action's URL, method, or encoding itself. It still invokes an action named by the task vocabulary; hypermedia helps it discover how to call the action, while the business profile tells it whether that action fits the goal of editing the record.

## 9. When responses have no links or forms, static metadata is a fallback

If a server does not publish affordances in responses, a client can obtain information from OpenAPI, API documentation, or its own configuration: paths, methods, request shapes, fields, and client-side relation names. This lets multiple applications share an adapter instead of copying metadata into every caller.

That metadata is a snapshot managed by a client or integration team. If an API changes a method, field, role-specific permission, or allowed state transition, the snapshot can become stale. The team needs a way to release, version, and compare it. OpenAPI is a useful static contract for code generation, documentation, and tooling; an operation in OpenAPI does not prove that the current user may perform it now.

Do not call static metadata a hypermedia control sent by the server. It is a client-side adapter built from documentation. Recording who owns it and what generated it makes later contract updates easier to locate.

Recipe 4.10 illustrates local metadata as a table of actions grouped by context, such as <code>users</code> and <code>tasks</code>. An entry can store a target, HTTP function, method, display prompt, and parameter descriptions such as nickname, email, or password; constraints such as <code>required</code> and <code>pattern</code> can also be translated into machine-readable configuration. An integration team can place this table in a shared module or a separate configuration file so that several clients do not copy the same rules.

In that example, the UI layer iterates over the action list, creates links from <code>href</code>, uses <code>rel</code> to classify them, and displays each <code>prompt</code>; the action handler determines how to make the HTTP call. When a hypermedia response is unavailable, the same UI can read a local metadata table. The rows below summarize some entries from the book's table; they illustrate a representation, not endpoint conventions for other APIs:

| Example action | Method and target | Notable input metadata |
| --- | --- | --- |
| <code>byNick</code> | <code>GET /user</code> | required nickname to find a user |
| <code>add</code> | <code>POST /user/</code> | nickname/password patterns; required full name |
| <code>edit</code> | <code>PUT /user/{id}</code> | read-only nickname; required full name |
| <code>changepw</code> | <code>POST /task/pass/{id}</code> | read-only nickname; patterns for old/new/confirmation passwords |

The action names, methods, targets, and validation patterns here belong to the book's example. A real client should use them only when its own API contract publishes those details.

Sharing the table solves only its distribution. The API can still change an action or field, and permissions may differ between a guest and an administrator. Metadata therefore needs an owner and version; an application may also need separate action sets by role or context. If a change requires only a configuration update, the client can avoid changing its core logic, but stale configuration can still cause an invalid request. The server must check the caller's permission and current state when the request arrives rather than trusting the action list held by the client.

## 10. Runtime hints help with input but do not decide business rules

A response may describe required fields, data types, limits, patterns, placeholders, or a list of choices. These descriptions can help a client render a form and report errors before sending. HTML, HAL-FORMS, and SIREN use different structures for input hints.

In HAL-FORMS, properties such as <code>required</code>, <code>readOnly</code>, <code>regex</code>, and <code>templated</code> describe core controls in that project specification. Fields such as <code>min</code>, <code>max</code>, <code>minLength</code>, <code>maxLength</code>, <code>type</code>, a placeholder, or <code>options</code> can add limits, display hints, or a set of choices. Not every client supports every property; a client must follow the support level the format declares.

Recipe 4.11 calls these rich descriptions **Rich Input Descriptions (RIDs)**. In HAL-FORMS, the book groups them into three sets:

| Group | What it describes | Examples |
| --- | --- | --- |
| Core | Controls a client should support | <code>required</code>, <code>readOnly</code>, <code>regex</code>, <code>templated</code> |
| Additional | Extra limits or hints for a field | <code>cols</code>, <code>rows</code>, <code>min</code>, <code>max</code>, <code>minLength</code>, <code>maxLength</code>, <code>placeholder</code>, <code>step</code>, <code>type</code> |
| Options | A list of allowed choices | <code>small</code>, <code>medium</code>, <code>large</code> |

In the shipping-method example, <code>shipping</code> is a radio field. Each choice has a display prompt such as “Federal Express” and a submitted value such as <code>FedEx</code>; <code>selectedValues</code> identifies the current choice. Labels and values need not be identical: the interface presents a human-readable label, while the request sends the value defined by the contract. SIREN can refer to HTML input types, whereas HAL-FORMS describes them using the extension's own structure.

The client still needs to distinguish contract requirements from presentation hints. A regular expression or <code>type=date</code> does not establish business meaning: a syntactically valid date can still violate policy, and a correctly typed amount can exceed a limit. Input hints do not grant permission to execute an action. The book recommends that clients use the checks exposed by the message format; because support may differ, a contract should say which RIDs each client is expected to understand.

If an action is absent from the current response, the client should not construct it merely because it appears in static documentation. If the user still requests that goal, report that there is no suitable affordance or refresh the resource through an explicit flow.

Input metadata can also vary with identity and state: an ordinary user may see only fields they can submit, while an administrator may receive additional fields. Parse the current response instead of assuming that a saved form remains valid. A parser can apply structural constraints without understanding a field's domain meaning; the business client still needs to know which data serves its goal, and the server still rechecks authorization and business rules when the request arrives.

A RID can also help a client choose how to **render** an input, such as a radio group, dropdown, or date field. A human-facing client can use these hints to build its interface; a machine-to-machine client usually does not need to render a UI, but it still needs to understand the contract constraints it supports. If a response does not include RIDs at runtime, client authors must read the API documentation and translate the relevant rules into code or configuration. That can work, but those rules then become static metadata that must be updated along with the contract.

## 11. Validate outgoing requests to catch errors close to where data is created

A client should check the request body it builds: whether it parses, required fields are present, types and ranges match the contract, and the media type describes the actual encoding. Early checks can show an error at the UI or use-case boundary before spending a round trip.

### Separate “parseable” from “valid under the contract”

A **well-formed** message has syntax and structure that a parser can read. A **valid** message also has the elements, data types, and values permitted by the contract. For example, `"pending"` can be a valid JSON string, but it is accepted for `status` only if the vocabulary and schema allow that value. A client should check the requests it creates to reduce avoidable rejections; the server remains responsible for processing requests that are valid under the contract.

The Cookbook illustrates a FORMS+JSON company-search message with properties named <code>status</code>, <code>companyName</code>, <code>stateProvince</code>, and <code>country</code>. Its JSON Schema example uses Draft-04, declares those properties as strings, and restricts <code>status</code> to <code>pending</code>, <code>active</code>, or <code>closed</code>. The sample body contains <code>{"status":"pending","country":"CA"}</code>. The shown schema describes types and an enum for listed properties; do not infer that a property is required unless the schema declares the corresponding requirement. This is a version-specific example from the book; a current project should choose and state its dialect and validator, as in the JSON Schema 2020-12 discussion above.

The validator flow can separate two operations: compile a schema into a validator once, then check each message and return both a status and its error list. The interface can then identify invalid data without the application hand-writing every structural check. A schema may also live at an external source; the client needs to know which contract owns it and how it is updated.

For XML, the book uses XSD to describe the same fields. Its example uses <code>xs:all</code>, so child elements may occur in different orders; each element is a string and is declared as optional with at most one occurrence. An XML validator loads the schema and checks the message. This is a different structural description from JSON Schema, not a reason to serialize XML as JSON and hope its semantics survive.

The XSD snippet on p168 has an apparent bug as printed: the success branch of <code>parseFile</code> only sets <code>status = true</code>, while <code>schemaCheck.validate(message)</code> appears inside <code>catch</code>. The normal path therefore does not validate the message; if schema loading fails, <code>schemaCheck</code> may not exist when the catch branch calls it. Treat this as a conceptual example, not runnable code. A real validator should separate schema-load/parse failures from message-validation results and report success only after both steps succeed.

JSON Schema can describe request structure. State the dialect because keyword behavior and validator support depend on the version. In JSON Schema 2020-12, <code>format</code> is an annotation by default in the general-purpose meta-schema; validators are not required to treat every format as an assertion. To enforce date, email, or URI semantics, configure a validator and dialect that support it, or write an explicit check. The [JSON Schema 2020-12 specification](https://json-schema.org/specification) defines Core and Validation separately.

An <code>application/x-www-form-urlencoded</code> body can be parsed into simple name/value pairs and converted to a JSON object for reuse with JSON Schema. For example, <code>status=pending&amp;country=CA</code> becomes two flat properties. But names such as <code>user.familyName</code> or <code>user[0].name</code> imply nested structure only if the contract defines that convention; a mechanical conversion may create an object different from what the server means. For complex names, use a validator for the contract or check the serialized body directly.

A schema needs a reference the client can locate and version. The Cookbook illustrates a service attaching a schema link in the response header and a <code>schema</code> property in the message body; its example uses the <code>profile=schema</code> parameter. That is a convention in the example and does not automatically define standard semantics for every API. Agree on the reference location, relation/parameter, version, and behavior when the schema cannot be retrieved. Do not fetch arbitrary schemas from untrusted data.

Client-side validation catches errors and improves user experience. Requests may come from old clients, scripts, or malicious actors. The server still has to parse, validate, and enforce business rules independently. “The client validated the schema” does not prove that the caller is allowed to cancel an order.

Service-provided schemas must keep pace with the contract. If a service does not provide a usable schema, an integrator can write one from the API documentation, but must keep it aligned with the service version. The book notes that JSON Schema is more forgiving than XML Schema in its examples; converting XML to JSON at runtime is not always reliable either. If form field names begin to encode nested structure or the schema is no longer accurate, a code-based validator may express the contract more faithfully. Even when a service tries to keep new schemas backward-compatible, a client should handle changes it does not yet know safely.

## 12. Read a response at three levels: protocol, structure, and values

When a response arrives, first determine what the protocol says: status, media type, redirects, conditional headers, and whether content exists. Then parse the structure according to the format and validate the values the application will actually use.

| Level | Questions for an order response |
| --- | --- |
| Protocol | Is this a status the use case can handle? Is <code>Content-Type</code> supported? |
| Structure | Does the body have the SIREN entity/action/property structure the client expects? |
| Values | Is <code>orderNumber</code> the expected type? Is <code>status</code> recognized? Does the action have a method, href, and fields this client supports? |

Do not parse a body as a success model before examining the status. A <code>409</code> may carry a business error or updated representation; handle it according to the contract rather than confusing it with a success response. Likewise, a JSON body does not prove that it uses a media type the client understands.

### Follow an example that checks a message before using its data

Recipe 4.13 illustrates the three levels with a client processing tax data in Collection+JSON:

| Level | What the client checks in the example | Why it is a separate check |
| --- | --- | --- |
| Protocol | Status <code>200</code>, Collection+JSON media type, and profile <code>taxes.v1.alps</code> | Status, format, and vocabulary establish that the client received the expected kind of response. |
| Structure | JSON parses; <code>submit</code>/<code>reject</code> links and <code>countryCode</code>, <code>stateProvince</code>, and <code>salesTotal</code> properties are present | A parseable body can still omit a component the use case needs. |
| Value | Links have <code>href</code>, <code>method</code>, and <code>encoding</code>; properties have <code>value</code> fields and satisfy the application's tax rules | Finding a field is not enough: its type/range and calculation rules still matter. |

In the example, the client collects its checks first, computes taxes only after validation succeeds, and then prepares to submit the result. Keep these checks independent: a correct media type does not prove the body has the right structure, and a <code>submit</code> link does not prove the amount is valid. The book's JavaScript finds the media type and profile with substring searches in the headers; production code should parse each header according to its grammar instead of relying on substring matching. This is a simplified example for showing the order, not a validator library to reuse unchanged.

The next page completes that flow: when <code>validMessage</code> is true, the client computes the taxes and follows the <code>submit</code> action; otherwise, it takes the <code>reject</code> branch. The order matters more than the function names: do not calculate or send data downstream until the response has passed every check the calculation depends on.

## 13. A schema is a compatibility tool, not an absolute “validate everything” or “never validate” rule

The book warns that a strict client schema can reject a response containing an additional field that the client could otherwise safely process. That is a useful warning, but it should not become a blanket rule to “never validate incoming schemas.” Choose based on the contract and the data the application will use:

- Parse the expected format, check body size, and enforce resource limits.
- Validate fields the client logic depends on: types, numeric ranges, relationships between values, and state.
- Define whether unknown fields are allowed or rejected according to the API’s compatibility policy.
- Do not execute unfamiliar content or pass every unchecked field into the next operation.
- Use schemas when contract conformance matters; choose a dialect, strictness level, and extension-field policy explicitly.

JSON Schema can allow unknown properties or constrain them with keywords such as <code>additionalProperties</code> and <code>unevaluatedProperties</code>. This is a schema decision, not a guarantee that every validator will apply the same policy when configuration or dialects differ. A client can ignore a new field and continue reading data it understands; it does not follow that the client should copy that field into its next request.

The book suggests JSONPath for selecting fields from JSON and XPath for XML, but a query does not replace protocol or value checks. Its claim that JSONPath was still being standardized is now outdated: [RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html) standardized JSONPath syntax and semantics in 2024. Libraries still need compatibility checks; selecting a node does not prove that its type, value range, or business authorization is correct.

A query can narrow the representation the client needs to read so that later code receives only relevant fields. For JSON, choose a JSONPath implementation compatible with [RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html); for XML, [XPath 3.1](https://www.w3.org/TR/xpath-31/) is an expression language for selecting data from an XML tree. After selecting a field, the client still needs to check whether it exists, has the expected type, falls within the allowed range, and satisfies the business rule. A query result is not a validity certificate.

The book proposes schemas as extra metadata when a service returns JSON/XML without a sufficiently rich vocabulary or media type. If a response contains a schema identifier the client recognizes, the client can use it to choose how to map the message into an internal model. The book advises against rejecting every incoming response that does not match a schema exactly: a new field or a different element order may still be compatible. In contrast, a schema can validate an outgoing request created by the client and catch a mistake before sending it.

Treat this as a warning against an overly strict validator, not as a rule to “never validate responses.” A client still needs to check the minimum structure, fields and values its logic depends on, along with size/depth limits. Accept a difference only when the client can still process it safely; stop when an essential field is missing, a type is wrong, or the structure cannot be interpreted. A schema identifier tells the client which metadata to consult; it does not prove the body is valid. If a client needs to fetch a schema over the network, the schema source requires its own trust policy.

#### A schema identifier is a metadata key; do not assume a negotiation protocol

The book illustrates <code>Accept-Schema</code> and <code>Schema</code> headers from an expired W3C proposal so that both sides can state which schema editions they support. This is not an HTTP mechanism that can be assumed for every API. Use it only when the service and client define a clear contract for the selected identifier, unsupported responses, and fallback.

A schema identifier does not need to be a dereferenceable URL; it can be a URI or URN used only as a key. A human-readable URL may help a person, but a client should map allowed identifiers to managed parsers/schemas instead of fetching every URI supplied by a response. Likewise, a <code>schema=...</code> parameter after a semicolon in <code>Content-Type</code> is valid only when the media-type definition and contract permit it; not every media type accepts arbitrary parameters.

A schema ID can select a parser, for example distinguishing `task`, `task-v2`, `user`, and `user-v2`. But not every pair of editions is incompatible: the client must know which relationship it supports. Profiles usually describe a broader and more stable vocabulary; schemas are often domain-specific and may change more frequently. Without stable metadata, client code built from prose documentation must maintain its own mappings and can break when the document changes.

JSON objects can generally allow additional properties under an open schema; the presence of an unfamiliar property is not automatically a vulnerability. The risk is using unfamiliar data as a command, destination, or authority without checking it. XML schemas can depend on element order and reject new elements, so a strict validator may reject a response that remains usable. We still need to check essential fields, but compatibility policy belongs in the contract rather than a mechanical comparison of the entire response.

## 14. Treat data from an API as untrusted

Even an internal API can return invalid data because of a bug, an old version, or a compromised integration. A robust client extracts only the values its task needs, checks their type and allowed range, and converts them into a clearly bounded internal representation.

For example, a tax client may need only the country code, province, and total amount. It should verify that the country is supported, the amount is within a reasonable range, and the province is valid for that country. It does not need to pass the entire payload into its calculation code.

### Check syntax first, then check what the data means

Syntactic validation asks, “Can this value be parsed in the expected shape?” Semantic validation asks, “Is it valid in this domain and consistent with related values?” The two layers catch different failures:

| Data | Syntactic check | Semantic check |
| --- | --- | --- |
| The book's ZIP-code example | Five digits, optionally followed by a hyphen and four digits | Is the code usable for the address or service being handled? |
| A date range | Both values parse as dates | <code>startDate</code> must precede <code>stopDate</code> |
| A tax request | Country, province, and salesTotal have the expected types | Are the country/province supported by policy, and is the sales amount in an acceptable, safe range? |

A pattern can detect malformed syntax, but it does not prove that a value exists or is allowed. A relationship such as <code>startDate &lt; stopDate</code> needs its own check. For a known set of choices—such as supported countries or actions a client is allowed to understand—prefer an allowlist of valid values. A denylist of currently known bad values can miss new variants. Set appropriate minimums, maximums, and resource limits as well; a value should not enter a calculation merely because it parses.

### Use metadata as a hint, then build a narrow representation for the use case

Collection+JSON and some other formats can publish field types or input hints. These help a client choose how to parse or render an input, but they remain metadata: they do not prove that received data is valid and do not replace domain checks in the client or server. If runtime responses omit types and ranges, a client can take them from documentation or configuration, but then they are static metadata that must track the contract version to avoid drift.

The book's tax configuration example allows country values <code>CA</code>, <code>GL</code>, and <code>US</code>, constrains <code>stateProvince</code> to a list, and sets <code>salesTotal</code> to the range 0–1,000,000. These are the example's inputs, not universally correct values for tax systems. After validation, the client builds an internal representation containing only the data it needs; tax-calculation logic does not have to read arbitrary payload properties.

If the client must also pass the original document to another service, filter only the fields this client needs, validate them, do its work, and then update the original document according to the contract. A client cannot claim to have sanitized the entire document for every downstream consumer if it has not understood and validated every field. Its responsibility is to avoid using or damaging data outside the scope it understands.

If the client renders data in HTML, escape it for the output context; JSON parsing does not run scripts, but inserting content into a DOM is not automatically safe. If a client runs on a server and follows a URL supplied by a response, restrict scheme/origin, port, and redirects; do not forward credentials to an unapproved host. A backend client can create an SSRF path when untrusted content controls the request destination. Browser clients have different risks: navigation or sending credentials/cookies is also governed by browser policy. OWASP separates server-side request forgery and unsafe consumption of external APIs as [API7:2023](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/) and [API10:2023](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/).

## 15. Follow one order cancellation from discovery to response

Suppose the client has fetched order <code>ord_4821</code> and received this SIREN representation:

~~~json
{
  "class": ["order"],
  "properties": {
    "orderNumber": "ord_4821",
    "status": "awaiting_payment"
  },
  "actions": [
    {
      "name": "cancel-order",
      "method": "POST",
      "href": "https://api.example.test/operations/cancel/ord_4821",
      "type": "application/x-www-form-urlencoded",
      "fields": [
        { "name": "reason", "type": "text" }
      ]
    }
  ]
}
~~~

The client understands the <code>cancel-order</code> vocabulary, the parser confirms the SIREN action structure, and the application checks that the action matches the goal and contains a <code>reason</code> field the client knows how to send. If the action, field, method, or media type is unsupported, the client stops before sending. It does not construct the URL from the order ID; it uses the published target after applying an origin policy. The example contract assumes that success returns <code>200 OK</code> with an updated SIREN representation. The Go code checks the input, response media type, body limit, and order state; imports are omitted:

~~~go
type SirenField struct {
    Name string
    Type string
}

type SirenAction struct {
    Name   string
    Method string
    Href   string
    Type   string
    Fields []SirenField
}

func findAction(actions []SirenAction, wanted string) (SirenAction, bool) {
    for _, action := range actions {
        if action.Name == wanted {
            return action, true
        }
    }
    return SirenAction{}, false
}

func sendCancel(
    ctx context.Context,
    client *http.Client,
    baseURL *url.URL,
    allowedOrigin *url.URL,
    action SirenAction,
    reason string,
) error {
    if action.Name != "cancel-order" ||
        action.Method != http.MethodPost ||
        action.Type != "application/x-www-form-urlencoded" {
        return errors.New("unsupported cancellation action")
    }
    reasonFieldFound := false
    for _, field := range action.Fields {
        if field.Name == "reason" && field.Type == "text" {
            reasonFieldFound = true
            break
        }
    }
    if !reasonFieldFound || strings.TrimSpace(reason) == "" {
        return errors.New("the supported reason field needs a value")
    }

    ref, err := url.Parse(action.Href)
    if err != nil {
        return err
    }
    target := baseURL.ResolveReference(ref)
    if target.Scheme != "https" ||
        target.Host != allowedOrigin.Host ||
        target.User != nil {
        return errors.New("action target is outside the trusted API origin")
    }

    form := url.Values{"reason": {reason}}
    req, err := http.NewRequestWithContext(
        ctx, http.MethodPost, target.String(), strings.NewReader(form.Encode()),
    )
    if err != nil {
        return err
    }
    req.Header.Set("Accept", "application/vnd.siren+json")
    req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

    resp, err := client.Do(req)
    if err != nil {
        return err
    }
    defer resp.Body.Close()

    if resp.StatusCode != http.StatusOK {
        return fmt.Errorf("cancel request returned %s", resp.Status)
    }
    mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
    if err != nil || !strings.EqualFold(mediaType, "application/vnd.siren+json") {
        return errors.New("cancel response has an unsupported media type")
    }

    const maxResponseBytes int64 = 1 << 20
    body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
    if err != nil {
        return err
    }
    if int64(len(body)) > maxResponseBytes {
        return errors.New("cancel response exceeds the client limit")
    }
    var result struct {
        Properties struct {
            OrderNumber string `json:"orderNumber"`
            Status      string `json:"status"`
        } `json:"properties"`
    }
    if err := json.Unmarshal(body, &result); err != nil {
        return err
    }
    if result.Properties.OrderNumber != "ord_4821" || result.Properties.Status != "cancelled" {
        return errors.New("cancel response does not confirm the expected order state")
    }
    return nil
}
~~~

The structs hold data; the function in the client layer applies action policy. This example checks the initial destination but does not configure redirects: Go’s <code>http.Client</code> may follow them by default, so a real client must reject redirects or recheck each destination and avoid forwarding credentials to another origin. It also needs an appropriate timeout/transport; the caller should read a bounded response and interpret status and error format according to the contract. Success must be defined by that contract; not every operation treats every 2xx status as a final result.

The order may change after the client reads the representation but before it sends the POST. The action can still be structurally valid and the reason can still pass its schema, yet cancellation may no longer be valid because the order has shipped. The server checks authorization and current state, then rejects according to its contract (for example, with <code>409 Conflict</code>). The client should interpret the response, refresh state if useful, and not blindly retry the POST.

## 16. Keep enough state to continue without turning history into a secret store

A client may need to track the request URL, method, query, selected headers, and body, together with the response URL, status, <code>Content-Type</code>, and body. This history helps explain why the client chose an action, which response caused a transition, and when the data was refreshed. If a workflow needs a value to continue, store a parsed and validated value tied to the correct request/resource rather than trusting a global variable that a later response may overwrite.

### Associate each response with the request that produced it

In the HyperCLI example, a request record stores the URL, method, query, headers, and body; a response record stores the URL, status, content type, headers, and body, and points back to its request. The response URL may differ from the original request URL, for example when a relative target is resolved or a redirect occurs. Saving only the “current URL” may therefore be insufficient to reconstruct what happened.

The book models history as a stack: inspect the latest response, inspect its associated request, remove an entry, check the stack length, or clear the history. The <code>PATH</code> command applies JSONPath to the current response to extract a value for a later step. Names such as <code>SHOW</code>, <code>REQUEST</code>, <code>STATUS</code>, <code>HEADERS</code>, <code>PEEK</code>, <code>POP</code>, <code>LENGTH</code>, and <code>CLEAR</code> belong to the book's HyperCLI, not to a protocol or standard API. The transferable idea is to keep related exchanges paired and extract a validated value rather than searching through unrelated log lines.

Full history costs memory and implementation effort; a shared library can own that recording and lookup. For a small client, a few selected state variables may be simpler. If a browser client has no file storage but needs history across interactions, an external interaction service can save and return it; in exchange, the client depends on another HTTP service that may be slow or unavailable. Choose storage based on the lifetime and recovery needs of the use case.

There is no need to retain every exchange. Headers and bodies may contain bearer tokens, cookies, personal data, or payment details. Keep only what support requires, redact sensitive values, set retention limits, and restrict access. In Go, close each response body after reading and enforce a suitable size limit. Business workflow state belongs in the application/use-case layer, not a DTO or model. The note on [workflows across resources](/en/notes/go/api-hypermedia-workflows-and-progress/) covers checkpoints and recovery in more depth.

## 17. Bound the lifetime of a goal-oriented client

A program may repeat actions until a condition is met. The book describes the PAGE model—Percepts, Actions, Goals, Environment—to identify what a client needs to know:

| Element | Question the client must answer |
| --- | --- |
| Percepts | Which properties should it observe? |
| Actions | Which operations can it call to affect them? |
| Goals | What condition ends the process or describes the desired state? |
| Environment | Which services/resources provide data and receive actions? |

The client needs an evaluation rule and suitable actions defined or configured beforehand. This model does not provide machine learning or general-purpose planning. The book distinguishes two useful goal forms:

- A **defined exit goal** stops when it finds a terminal condition, such as an exit link.
- A **defined state goal** keeps a value in a target range, such as periodically reading a temperature and requesting heating or cooling.

### The two goals create different kinds of loops

With a **defined exit goal (DEG)**, the client continues through responses until it finds a predefined end signal. The book's maze example collects the current room's links, checks for an <code>exit</code> link, then chooses a <code>start</code> link or a direction according to known rules. Once it finds the exit, the client marks itself done and stops. This is navigation through affordances published in each response; the sample code is not a general-purpose maze solver and cannot infer a route when the vocabulary or room-transition rules have not been defined.

With a **defined state goal (DSG)**, the client observes a value over time, compares it with a target range, and chooses a corresponding action. The book's example reads a room temperature every 15 minutes and aims to keep it between 18°C and 22°C: below the threshold it uses the <code>heat</code> form, above it uses <code>cool</code>, and inside the range it sends no adjustment action. The thresholds and polling interval are inputs to the example. They must be chosen for the real system; 15 minutes is not a general recommendation for every controller.

The sample code uses <code>temp &lt; min</code> and <code>temp &gt; max</code>, so values exactly at either threshold remain inside the range and require no adjustment. If a system wants a different convention, change the comparison deliberately and document which boundary counts as reaching the goal.

### A client is autonomous only when it has enough information and authority

A goal-oriented client succeeds when four things are defined: the end goal; actions that can move the system toward it; a sufficiently accurate way to observe current state; and a rule for comparing that state with the goal. PAGE turns these into explicit questions instead of hiding them inside a loop. If a response lacks a needed percept, contains untrusted data, or does not publish a usable action, the client has no sound basis to continue.

Sometimes the evaluation is as simple as comparing temperature with two thresholds. A goal may also depend on time of day, occupancy, energy prices, or other percepts. That requires gathering more data and defining an evaluation policy. The book gives another option: a dedicated service can receive inputs and return a recommended action, which the client then executes. Delegating the calculation does not transfer safe execution responsibility to that service; the client still needs to check the recommendation and available affordance before calling it.

Keep the properties to monitor and the values used for evaluation in configuration with a clear owner instead of scattering them as code constants. Configuration may come from a file at startup or a remote configuration service. A remote source makes policy changes possible without rebuilding the client, but adds network failures, configuration versioning, and invalid-data risks; define the default and the behavior when a new configuration cannot be fetched.

### Always keep a client-controlled stop path

A DEG may loop forever if it never finds an exit link; a DSG may keep polling after its sensor service fails. Define stop conditions such as a deadline, maximum steps, consecutive read failures, and an alert path. If a sensor stops responding or returns a value far outside its expected range, stop automatic adjustment and alert rather than acting on an untrustworthy state.

The escape condition must remain under the client's control. If it asks only a remote service whether it is time to stop, that service may be unavailable or return bad data. The goal may remain unmet; the client still needs to end in a controlled way, preserve enough history for diagnosis, and allow an operator to intervene.

Before retrying an action with side effects, consider idempotency and current state. If several services participate in one goal, state should record which service responded and which step finished; the note on multi-resource workflows covers that in more depth.

## 18. Change one condition to check the model

Initially the order response includes a <code>cancel-order</code> action. Before the client sends the request, the order changes to <code>shipped</code>, but the client has not fetched a fresh representation.

1. The action schema is still valid. Does that require the server to cancel the order?
2. Should the client construct a cancellation URL if the action is absent from the latest response?
3. If the API returns <code>409</code>, should the client treat it as a network error and repeat the request?

**Answer.** No. A schema describes data shape and constraints; it does not grant permission or guarantee that a resource remains in the same state. The client should use affordances it understands, while the server checks permission and current state when executing the request. An absent action means the representation gives the client no basis for that operation. A received <code>409</code> is an HTTP response, not a transport failure; the client should interpret its status/body according to the contract, refresh state when useful, and retry only if the operation’s rules allow it.

We can summarize the client as: **choose a goal → choose a media type → parse the response → recognize vocabulary/action → validate data and policy → send HTTP → interpret the result → update state or stop**. Each step has a different failure mode. Keeping them separate makes a client easier to diagnose and prevents metadata from being mistaken for authorization.

## Sources and standards

- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 3, Recipe 3.5, physical PDF pp.97–100: publishing embedded forms/actions in responses, context-dependent metadata, changing targets or workflows at runtime, and the cost of selecting a media type/parser.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Figure 4-1 and Recipes 4.1–4.2, physical PDF pp.126–132: four goals for hypermedia clients; named URL variables and configuration, a single starting point with runtime URL discovery, RFC 6570 templates, full request metadata, SDKs that preserve HTTP awareness, and client observations that can inform service improvements.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipes 4.2–4.5 (portion read), physical PDF pp.133–140: making SDK request count/order/concurrency visible; comparing operation-bound clients with message-oriented clients; the ToDo ALPS vocabulary example; and the opening runtime profile-negotiation question. Recipe 4.5’s mechanism begins on p141.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipes 4.5–4.7 (portion read), physical PDF pp.141–148: profile negotiation and discovery of supported profiles; selecting parsers through <code>Accept</code>/<code>Content-Type</code>, translating representations through a Message Translator, and using schema identifiers as metadata without rejecting compatible data solely because a schema is too strict. Schema negotiation continues on p149.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipes 4.7–4.9 (portion read), physical PDF pp.149–156: schema negotiation/identifiers and versioning limits; discovering forms/actions/data by ID, NAME, REL, TAG, and <code>href</code> through a user-update example; and the opening classification of hypermedia factors.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipes 4.9–4.11, physical PDF pp.156–165: H-Factor signatures and a HyperCLI client following affordances; static link/form metadata when a service does not publish hypermedia; Rich Input Descriptions, HAL-FORMS Options, and documentation/configuration fallback when runtime RIDs are absent. P165 was read only to complete the discussion begun on p164; Recipe 4.12 belongs to the next block.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipe 4.12, physical PDF pp.165–170: well-formed versus valid; JSON Schema Draft-04 and XSD for outgoing messages; validation of flat form-urlencoded fields; schema references and maintenance; and when a code-based validator may be more reliable.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipe 4.13, physical PDF pp.171–173: checking a response at protocol, structure, and value levels; computing and submitting taxes only after the checks pass, with a rejection branch for invalid data.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipe 4.14, physical PDF pp.174–177: allowlists and value bounds; syntactic versus semantic validation; type/range metadata; a filtered representation for the client and updating the original document when forwarding is required.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipe 4.15, physical PDF pp.178–180: client-owned request/response history, associating each response with its request, the stack-oriented HyperCLI interface, selected state extraction, and local/external history costs and availability.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 4, Recipe 4.16, physical PDF pp.181–185: the PAGE model, a DEG navigating published links to an exit signal, a DSG using percepts/actions to maintain a target range, assumptions about goals/observation/evaluation, configurable policy, and a client-controlled escape path. P186 is blank; p187 opens Chapter 5.
- [HTTP Semantics — RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)
- [URI Template — RFC 6570](https://www.rfc-editor.org/rfc/rfc6570.html)
- [Web Linking — RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html)
- [The <code>profile</code> Link Relation Type — RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html)
- [JSON Schema 2020-12](https://json-schema.org/specification)
- [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html)
- [JSONPath — RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html)
- [XML Path Language (XPath) 3.1 — W3C Recommendation](https://www.w3.org/TR/xpath-31/)
- [Go <code>net/http</code> package](https://pkg.go.dev/net/http)
- [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)
- [OWASP API7:2023 — Server Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/)
- [OWASP API10:2023 — Unsafe Consumption of APIs](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/)


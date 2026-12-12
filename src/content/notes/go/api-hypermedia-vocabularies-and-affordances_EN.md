---
title: "Hypermedia, Vocabularies, and Published Actions"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "rest"]
description: "Understand how an HTTP representation can publish links, actions, and meaning so a client can discover its next step at runtime."
updated: 2026-11-21
translationKey: "go/api-hypermedia-vocabularies-and-affordances"
---

An ordering application often starts with a few fixed paths: fetch an order at <code>/v1/orders/ord_4821</code>, then call <code>/v1/orders/ord_4821/cancel</code> to cancel it. That can work for a small set of clients deployed together. But when the next step depends on the order's state, the caller's permissions, or how the API organizes its resources, the client must already know the path and transition rules. A readable path can still be a hard-coded contract.

Hypermedia puts some of the information about “what step makes sense here?” in the representation the server sends. The client still needs to understand the domain language and follow HTTP; it discovers the current address and available action from the response instead of assembling every URL from a fixed pattern. This note moves from links and media types to vocabularies, profiles, and runtime actions, then follows an order through both success and a state change.

## 1. The problem is not whether a URL looks good

Suppose a Go application knows that canceling an order always means sending <code>POST</code> to <code>/v1/orders/{id}/cancel</code>. That couples the client to three assumptions: the URL pattern never changes, that method is always how cancellation works, and every order can be canceled at any time. A readable URL can still be a fixed contract.

If the order has shipped, the cancel button should not be available. If the API moves the action to a separate URL, an older client still calls the old path. If enterprise customers need approval before cancellation, the client cannot discover that step unless it is updated.

Hypermedia removes some of this dependency: the current response can provide links and actions that make sense in its context. It does not make the client understand every business rule; the client and server still need to agree on vocabulary, representation structure, and request behavior.

### “RESTful web API” brings together three perspectives

In the book’s use of **RESTful web API**, REST does not mean readable URLs, JSON over HTTP, or a set of CRUD operations. The author brings together three perspectives to explain the kind of system the recipes aim to build:

- **Roy Fielding’s REST** is an architectural style for networked systems. Its constraints are applied together to encourage properties such as scalable interactions, general interfaces, and independent deployment of components.
- **Tim Berners-Lee’s World Wide Web** is an information system connected by links. Generality and portability make it easier for different parties to connect without arranging every pair of participants in advance. On the Web, an author can link one document to another and create a path of their own; this lowers the barrier to connection, but it does not mean an API can skip authentication or authorization.
- **Alan Kay’s extreme late binding** is the idea of delaying some decisions until a system is running. When a target or next step comes from the current representation, a provider can change the path without requiring every client to predict the same URL in advance.

Kay described his view of OOP through three parts: messaging; local retention, protection, and hiding of state and process; and extreme late binding. This chapter borrows the last as a design principle for services that must keep running while they change. That does not make REST and OOP the same style.

The book also invokes the **Rule of Least Power**: use the least powerful technology that still does the job. This is a principle for lowering the barrier to connection, not a requirement that every API use the same media type. Late binding does not remove the contract either; a client still needs to understand the media type, vocabulary, and interaction rules.

The chapter begins its history of hypermedia with Paul Otlet’s idea from the 1930s: a remote system could let a user select a blend of audio, images, and text. Figure 1-3 on p35 shows the version he imagined in 1940. This is context for the ambition to connect information, not a network design to implement unchanged.

### Architectural properties are aims, not guarantees

Fielding separates **architectural constraints** from the **system properties** that a design aims to encourage. This chapter names client-server, statelessness, and cacheability as examples of constraints; it does not turn each property below into a feature automatically supplied by HTTP:

| Property | Meaning in the chapter | Design question |
| --- | --- | --- |
| **Performance** | Bounded by network throughput, bandwidth, and overhead; users also experience latency and total task-completion time. | Can round trips be reduced or requests run in parallel without creating excessive load? |
| **Scalability** | The architecture continues to support many components or interactions in an active configuration. | Can a component join without forcing all parties to coordinate a release? |
| **Simplicity** | Allocate responsibilities clearly and use general interfaces instead of embedding client-specific dependencies everywhere. | Are component boundaries clear and understandable? |
| **Modifiability** | How easily the architecture can evolve, extend, customize, reconfigure, and reuse components. | Can internal locations or implementations change while the external contract keeps its meaning? |
| **Visibility or mediation** | Caches, proxies, and intermediaries can observe or mediate interactions; depending on the design, they can reduce latency, enforce security, or encapsulate existing systems. | Where does a mediator help caching, security, or integration with existing systems, and what latency or failure point does it add? |
| **Portability** | The same software can run in different environments; code or data can move between runtimes. | Does the client depend on one environment or vendor detail? |
| **Reliability** | How susceptible the system is to a single machine or service failure. | Can one failed component stop the entire interaction? |

REST does not guarantee these outcomes just because an API uses HTTP or contains links. Constraints, intermediaries, and how clients use them shape the result; each choice also depends on workload and operational limits. Hypermedia contributes a general interface and a degree of late binding, but it does not replace design, measurement, or failure handling.

That is why the author presents hypermedia as an approach that may improve service usability, lower the cost of creating and accessing APIs, and help services work together even when some dependencies are unreliable. These benefits must be checked in the design and operation of a real system; they are not a guaranteed effect of adding links. The questions in the last table column are prompts for applying the definitions, not a checklist that REST guarantees.

### From linked documents to affordances

The book traces several attempts to connect information: Vannevar Bush imagined a workstation for looking up documents; Douglas Engelbart demonstrated selecting text, following a link, and collaborating through a computer; Ted Nelson developed ideas around hypertext, hyperdata, and hypermedia. This is the history of a way of thinking, not a list of API technologies to adopt today.

Psychologist James J. Gibson used **affordance** for what an environment lets an animal do. Donald Norman brought the idea into human-computer interaction design. In a Web response, a link or form can make a step visible, such as searching for a document, submitting data, or changing state. But seeing a control does not mean that a user understands it, has permission to use it, or will succeed. The media type explains how to read the control; the vocabulary explains its domain meaning; the server still checks the request when it arrives.

### General messages separate network communication from local code

A function call inside one process can pass an object directly or invoke an internal method. Two machines across a network should not depend on shared memory, language, or implementation details; they exchange **messages** under an agreed protocol and format. The book’s argument is that general messages are easier to constrain, modify, and extend with new formats than a contract tied to a local object or function.

The book uses Java Applets, Flash, and XHTML as examples of formats that faded while HTTP continued to be used. The lesson is that a content format can have a different lifetime from the protocol carrying it. That does not guarantee compatibility: a client still needs to support the media type, or client and server need a suitable negotiation or migration path.

### A network needs a shared language, not a shared codebase

Donella Meadows reminds us that a system boundary depends on the question we are trying to answer. Inside one process, two pieces of code can share a language, data types, memory, and calling conventions. Across a network, each service has its own process and deployment life cycle; one side cannot directly inspect the other’s stack or objects. The peers therefore need a protocol and message rules they both understand, not the same programming language or internal structure.

Chapter 2 uses J.C.R. Licklider’s history to illustrate this choice. He posed a thought experiment: how could communication begin between intelligent beings that share no context? One option was to make every computer use the same language and tools. The other was to preserve local tools while agreeing on a network-level control language and shared messages at the boundary. The second option lets each computer specialize, but both sides must agree on how to begin and interpret messages. The book connects this idea with later network protocols; read that as a similarity in design reasoning, not proof that TCP/IP was directly designed from Licklider’s memo. A callout also mentions the Licklider Transmission Protocol (LTP), an interplanetary protocol described in RFCs 5325–5327. This is historical context, not a dependency for a Web API.

For an API, TCP/IP provides the networking foundation, while HTTP defines message exchange at the application layer. A media type tells a client how to parse a message; a vocabulary explains what its names mean; links and forms can describe the next step. Together, these let two services cooperate without sharing code. No layer replaces another: knowing HTTP does not mean understanding the domain, and parsing JSON does not reveal which action makes sense.

### The goals must be balanced together

Figure 2-1 places generality, late binding, scalability, independent deployment, and resilience around the idea of hypermedia. These goals support one another; they are not five implementation steps or automatic guarantees:

| Goal | What it helps with | Question to check |
| --- | --- | --- |
| **Generality of interface** | Multiple clients can use a shared boundary instead of requiring a separate interface for each one. | Which protocol and vocabulary does the client depend on? |
| **Late binding** | The client chooses a concrete link or action after it sees the current representation. | Does it discover the next step from the response or guess a fixed URL? |
| **Scalability** | Services and interactions can grow without turning every connection into a one-off integration. | Can a new participant join through a known contract? |
| **Independent deployment** | A service can change internally without requiring every client to release at the same time, as long as the contract remains compatible. | Does this change preserve the meaning consumers rely on? |
| **Client resilience** | A client can continue its task through some contract-compatible service changes. | Can it handle responses, unknown or missing controls, and real errors? |

Hyperlinks connect resources; the goals in the figure explain why that kind of connection can help. A link does not make a system scalable, safe, or fault tolerant by itself. The outcome depends on protocols, compatibility rules, implementation, and operating conditions.

### Design the shared parts early so the local parts can change

The author calls the act of agreeing on some foundations before applying the recipes **a priori design**: a design formed beforehand that gives different solutions a shared point of reference. A content management system and a CRM have different domains, but can still use common ways to describe resources, links, and actions at their boundaries.

This does not mean deciding every URL, workflow, or future feature in advance. Keep the protocol, media-type processing, and vocabulary meaning stable enough to share; let each client discover the links and forms that fit the current response. This combines a contract durable enough for two sides to meet with room to change locations and interaction sequences as needs change.

The chapter’s opening roadmap also points to two separate topics: data as evidence of actions and their remaining effects, and information retrieval across a network as distinct from queries inside a database. Later sections explain why the author prefers information retrieval query languages (IRQLs) over database query languages (DQLs) at the network boundary. Likewise, orchestration and choreography are two ways to coordinate multiservice workflows; their state, scope, observability, and runtime errors need separate treatment. Here the book is introducing the roadmap, not presenting links and forms as a complete solution for queries or workflow reliability.

## 2. Messages, actions, and vocabularies work together

The opening chapter frames hypermedia around three connected ideas: **messages**, **actions**, and **vocabularies**. A message carries a resource representation—such as an order number, status, and related links. An action is something the client can do from that context: follow a link to another resource or submit data through a form/action. A vocabulary names and explains the parts the client needs to recognize, such as the <code>order</code> class, the <code>payment</code> relation, or the <code>cancel-order</code> action.

The media type supplies syntax and processing rules so the client can find links, forms, or actions in a message. The vocabulary explains which domain concept each identifier represents. Without one of these, the client may be able to parse JSON and still not know which interaction it contains or which term identifies the action it needs.

Figure 3-1 connects profiles, hypermedia, data, and media types around an interaction. The table separates vocabulary as well to show that each concept answers a different question:

| Part | Question | Example for a person |
| --- | --- | --- |
| **Data** | Which facts are being exchanged? | The name is Martti Contardi; the email is `mcontardi@example.org`. |
| **Media type** | Which grammar organizes and processes the message? | HTML, CSV, or plain text can carry the same facts in different ways. |
| **Vocabulary** | What domain meaning do the property, relation, and action names carry? | `givenName` means a person's given name; `emailAddress` means an email address. |
| **Hypermedia control** | Which link can the client follow or action can it submit from the current response? | A link to a profile or a form for updating an email. |
| **Profile** | Which extra domain conventions have the parties agreed on? | A profile identifies the terms in use and how they map into each media type. |

Data is therefore not locked to one encoding. The book's FHIR example shows parties keeping a shared health-care vocabulary while exchanging information as XML, JSON, or RDF; it illustrates separating domain semantics from how data is represented in a message, not a claim that every pair of FHIR systems is automatically interoperable. Similarly, JSON-LD is a representation approach; Hydra is a vocabulary that can describe hypermedia controls inside that representation. Clients and servers still need to support the corresponding conventions to use them.

These layers are not one network protocol. IP forwards datagrams across networks; TCP provides an ordered byte stream for a connection; UDP sends datagrams without the same stream guarantees. HTTP defines application-level request/response semantics, while the lower layers do not interpret <code>order.status</code> or <code>cancel-order</code>. The FHIR dialogue on page 59 illustrates that these are separate choices; it does not require every FHIR API to use HTTP.

At a basic level, hypermedia connects **nodes**—or resources—through links. A node may be a document, image, service, or piece of information; a URI identifies a target, but does not guarantee that the resource is reachable or that the caller is authorized. A link expresses a relationship to follow, while a form or action can carry input data. When a response returns both data and controls, a client can choose a suitable control and move across resources to complete a task. It still needs the media type's rules and vocabulary to understand that control.

A JSON document with a <code>nextUrl</code> field is not automatically hypermedia. If every client must already know the field exists, understand its value, and guess the next request, the API still relies on a private contract that both sides have to infer.

## 3. A link and an action answer different questions

A link answers: “What relationship leads from this resource to another one?” For example, the <code>self</code> relation points to the current order; <code>payment</code> might point to payment information. In an HTTP header, [Web Linking (RFC 8288)](https://www.rfc-editor.org/rfc/rfc8288.html) represents a link with a target and a relation.

An action answers a richer question: “From this state, what operation can the client submit, where, how, and with which data?” A format such as SIREN can put the method, target, request-body media type, and fields into an action.

Do not confuse the names. In RFC 8288, <code>rel</code> describes a relationship between resources. In SIREN, <code>action.name</code> names an application action. The action name <code>cancel-order</code> does not automatically become a registered link relation. Choose a standard relation from the [IANA Link Relations Registry](https://www.iana.org/assignments/link-relations) when its meaning matches; for a domain-specific relationship, use an extension URI and publish its meaning.

## 4. The media type tells the client how to read controls

The request <code>Accept</code> header tells the server which representation the client would like. The response <code>Content-Type</code> identifies the kind of data actually returned; the client uses it to select the appropriate parser and processing rules. HTTP <code>Link</code> has a <code>type</code> attribute that hints at the target's media type, but it is only a hint and does not replace the actual response <code>Content-Type</code>.

In SIREN, an action's <code>type</code> field instead describes the request-body encoding required by that action. The same field name appears in different places with different jobs:

| Location | What it describes |
| --- | --- |
| Request <code>Accept</code> | The representation the client would like to receive |
| HTTP response <code>Content-Type</code> | The representation the server actually returned |
| SIREN action <code>type</code> | How to encode the body when submitting the action |
| HTTP Link <code>type</code> | A hint about the target resource's media type |

<code>application/json</code> says that the data uses JSON syntax. It does not define where links go, how forms work, or what an action means. For another program to discover controls, both sides need a media type with grammar for those controls or another format they both understand.

Every client relies on a shared **binding agent**: the part that the service and client must understand in the same way. If that binding is a concrete URL and a storage-object schema, a client generator can produce a working application quickly; but changing the URL or object structure may force the client to change, and another host with the same interface may not be reusable. Binding to a protocol and media type provides a more stable shared layer: a browser works with many websites because it understands HTTP and HTML, not each site’s storage schema. This changes the point of dependency; it does not remove the contract. The client still needs to support the published format, vocabulary, controls, and request rules.

This note focuses on controls and meaning in representations. The note on [HTTP operations and representations](/en/notes/go/api-http-operations-and-representations/) explains requests, methods, and responses in more detail; [API data models and JSON Schema](/en/notes/go/api-data-models-json-and-schemas/) covers payload structure and constraints.

The chapter opening also previews machine-to-machine communication across unreliable links: both sides need agreed message metadata and a response to network errors. Hypermedia does not guarantee that a request reached the server or tell the client whether a side effect completed if the connection drops mid-request. Deadlines, safe retries, idempotency, and reconciliation need their own contracts; see [HTTP clients, deadlines, and retry safety](/en/notes/go/http-clients-deadlines-and-retry-safety/) and [idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/).

## 5. An HTML form is a familiar example, not a general grammar for JSON APIs

A browser understands an HTML form: the form specifies a submission target, method, encoding, and fields. The user sees the fields and submits them; the browser builds a request according to HTML rules. This is a direct example of controls being published in a representation.

But HTML form attributes do not create a universal “JSON form” protocol for every API. A JSON client must understand the API's media type and its action structure. A format may support only a particular set of methods or field types; do not assume it supports every browser feature.

API documentation often fixes the details of an operation: which URL to call with <code>POST</code>, which fields and encoding to send, and which status and header to expect on success. When a client copies those details into code, they become another static binding. An HTML form can publish its target, method, encoding, and inputs—including required fields—at runtime. The client writes a parser for the format once, then reads the current metadata. JSON formats such as Collection+JSON, SIREN, and UBER can also carry interaction metadata, but a form does not automatically describe every response rule or the domain meaning of each field.

Client-side form checks can make input easier, but they do not replace server-side business validation. The server still checks permissions, data types, limits, and current state before changing data.

### One response can vary with the user and current state

The Cookbook's Person-creation example shows a form publishing its target, method, encoding, inputs, required fields, and a pattern for a telephone number. Collection+JSON expresses a similar idea through links such as `self`, `reset`, and `cancel`, together with a `template` containing field names and constraints. A browser or a client with a parser for the media type can build a request from the metadata it just received instead of maintaining custom code for every form.

A client does not need to understand the domain meaning of every value merely to enforce a display rule such as “this field is required” or “the value must match this pattern.” The application still needs vocabulary to know which values serve its business goal. These are different jobs: the parser applies the format's grammar and metadata; application logic decides which data it needs; and the server decides whether the request is valid.

Controls can depend on context. A response for an anonymous user might request only three fields, while an authenticated administrator sees additional fields; the server can also change inputs or the next step according to resource state. A form saved from an earlier response is therefore a snapshot, not a promise that every condition still holds. The client should read a current response when needed, and the server must recheck data, permission, and state when the request arrives.

### Change endpoints and workflow steps without making clients copy the workflow

The Cookbook gives two concrete runtime changes. A service can move an action target from an internal endpoint to an external one while a client continues to follow the new metadata. A workflow that initially has three steps can also be consolidated into two; the client follows the controls published by the service instead of preserving a fixed step list in code. This lets a service change the path while keeping the protocol and vocabulary the client understands.

This flexibility has a design cost. Both sides must select a structured media type, support a compatible parser, and translate domain state into valid forms and links. Emitting and consuming controls at runtime also takes code and skill. The book calls this the “price of entry” for hypermedia architecture; that is the author's design assessment, not a claim that hypermedia is always cheaper or automatically compatible.

## 6. Start from a stable URL, then discover what comes next

An API can publish a stable starting URL, such as <code>https://api.example.test/</code>. A client calls it with an <code>Accept</code> type it supports, reads the response according to its <code>Content-Type</code>, then follows links with relations it understands to find the next resource.

The starting URL is a useful entry point; it does not mean every client must know only that URL or that every other URL must change at once. A client may already have a resource URL from configuration or another workflow. What matters is that each link has a clear enough meaning and the server does not force the client to assemble private URL fragments.

“Late binding” means the client chooses the next target at runtime from the representation it receives. This reduces dependence on guessed locations; it does not remove the contract. Relations, media types, vocabularies, authorization rules, and action behavior still need to remain stable or be managed as they change.

The Cookbook treats a stable URL as a long-term promise: a service should maintain at least one address consumers can remember to find and begin using its API. That address might return API information, a default listing, service state, a login response, or another suitable representation; the exact URL matters less than providing a dependable entry point. Publish it in human-readable API documentation. When the representation supports links, the service may also include one in an HTTP <code>Link</code> header or the response body; the book’s example uses the <code>home</code> relation.

If the service moves, the old URL can return <code>301 Moved Permanently</code> and direct clients to the new location. Promising several stable URLs is also possible, but each address adds a long-term promise to maintain. Conversely, clients are not required to begin at the root URL: they may remember or receive another URL through a workflow. A link relation may use another name as long as both parties document it and use it consistently. With a binary body such as PNG or MP3, links cannot be embedded as they can in a structured representation; an HTTP <code>Link</code> header is one option.

The <code>/.well-known/</code> prefix is reserved for metadata resources with origin-wide meaning. RFC 8615 defines this URL space and how to register new names; RFC 7595 describes the related URI-scheme registration process. The Cookbook notes that registering a well-known URI is not a trivial step. Choose it when a service actually needs a broader discovery convention; for many APIs, a stable URL clearly published in the documentation is enough.

### A static catalog and runtime links solve different steps

A catalog such as APIs.json or the catalog at <code>/.well-known/api-catalog</code> helps a client find an API and its descriptions. After the client calls a service, links and affordances in a representation help it find the next resource or action for the current state. A catalog usually answers “which APIs exist, and where are their documents?”; a hypermedia response answers “given this state, which link or action can I follow now?” The mechanisms can point to one another, but they do not replace one another. A catalog does not say that an action is allowed for the current user; a runtime response need not list every API and policy. The [OpenAPI and reusable schema note](/en/notes/go/api-openapi-design-and-reusable-schemas/) explains API metadata/catalogs and how to publish them.

### Find a service, then bind to it

The Cookbook calls this self-service goal **find and bind**. Instead of having a person locate documentation, choose an API, copy its endpoint into configuration, and update the client whenever a dependency changes, systems can standardize service names and metadata so a client can find a suitable service (*find*) and connect to an interface it supports (*bind*) at runtime. A real client still needs to know what kind of service it seeks, which metadata it trusts, and which media types and vocabularies it understands.

The author relates this idea to DNS as a foundation for connecting machines across the Internet by name. This is an analogy about discovery and name resolution; it does not mean DNS describes business operations, JSON semantics, access rights, or how to compose APIs. DNS can resolve a network name; the API still needs an application-level contract and metadata. “Find and bind” can be automated only when the participants agree on names, provide useful descriptions, and have clients that know how to process them.

## 7. A vocabulary narrows the gap between two programs

A person can read a guide and infer that “an order awaiting payment can be canceled.” A machine-to-machine client should not have to guess from a URL name or English text. The two sides need shared identifiers such as <code>order</code>, <code>awaiting_payment</code>, and <code>cancel-order</code>, along with rules that say where those identifiers appear.

A complete vocabulary can name classes or properties, relations, actions, fields, and other identifiers a client must recognize. It should also explain each name's meaning and where it appears. The same concept may be encoded in more than one media type; in that case, the documentation should map the vocabulary term to the corresponding element in each format.

### Three perspectives help explain meaning

To explain vocabulary, the chapter borrows Dan Klyn’s model of **ontology**, **taxonomy**, and **choreography**. This is the author’s explanatory framework, not a data standard every API must follow:

| Perspective | Question to answer | API example |
| --- | --- | --- |
| **Ontology — meaning** | What domain fact does a property or resource represent? | What does <code>order.status = awaiting_payment</code> mean? |
| **Taxonomy — arrangement and relationships** | How are concepts classified or connected? | Which customer owns an order; which order is a payment related to? |
| **Choreography — interaction rules** | Which steps can a client follow, and how should it submit data? | Follow a payment link, then submit a form using the published media type. |

In the chapter’s mapping, hypermedia links and forms help describe choreography; the data passed between machines carries domain meaning; and connections among services arrange them into a distributed application. These perspectives relate to one another but do different jobs: a link does not define a property’s meaning, and a data schema does not by itself tell a client which step to take next.

That is part of **information architecture**: arranging patterns in data into a structure that helps a user understand where they are, what they found, what is nearby, and what to expect next. APIs need orientation too. An entry point, relations, vocabulary, and affordances help a client place the current response in a meaningful path; a list of endpoints alone does not explain how resources relate or which action fits the current state. For a machine client, these rules need to be explicit in the protocol, media type, and vocabulary rather than left for a person to infer.

A name such as <code>givenName</code>, <code>firstName</code>, or <code>cancel-order</code> is a **magic string** when a program sees characters but has no shared semantics to interpret. The distance between what a service means and what a client understands is a **semantic gap**. People still design, debug, and operate clients, so names need to be discoverable and consistent; a machine parsing a string does not prove that both sides understood the same thing.

### Reuse a published vocabulary, or publish your own

When organizations exchange the same concept, reusing a well-governed published vocabulary can reduce the number of names each side invents. Schema.org provides many terms used across the Web; Microformats and Dublin Core are other vocabulary sources. A narrower domain may need an industry vocabulary—the book gives PSD2 for payments, FHIR for health care, and ACORD for insurance as examples. These are examples from the book's edition; check their current version, scope, license, and governance before adopting them.

Do not choose a vocabulary just because its name looks familiar. Check whether its definitions fit your domain, whether all parties can access and use it under the same terms, and whether its mapping into each media type is documented. A public document or URI does not by itself prove that a vocabulary is open or independently governed; an initiative may also tie its vocabulary to a particular architecture, platform, or SDK. If no suitable vocabulary exists, publish your own terms with definitions, examples, where each term appears, and change rules. Keeping those definitions independent of one SDK or platform makes it easier for other parties to use the same meaning with their own tools.

The example on p.65 shows that changing the public vocabulary does not require renaming stored data. A collection starts with local names such as <code>fn</code>, <code>lname</code>, and <code>ph</code>; its public representation can use <code>givenName</code>, <code>familyName</code>, and <code>telephone</code> from Schema.org, then link to a profile that explains the mapping. An adapter at the boundary translates those public terms into the internal model. This gives the contract a wider audience without forcing every service to use the same column names or storage schema.

**Ubiquitous language** inside a bounded context helps a team use terms consistently within one domain scope. But every service or internal table need not use the same names: bounded contexts can have different models. Define vocabulary at integration boundaries, document its meaning, and translate deliberately between the public contract and internal models. Share a definition when both sides truly need the same meaning; when their meanings differ, do not hide the difference behind identical names.

Vocabulary governance should also state how to choose terms: which source to prefer, where to look when it lacks a suitable concept, and when an organization may create a new term. A data set can combine terms from more than one vocabulary, as the book’s p.67 example combines Schema.org and Microformats; too many synonyms for one concept still make it hard for clients to know which term to use. Choose a preferred term for external communication, document aliases when they must be supported, and keep one public place for definitions, examples, references, and change history.

Design the public vocabulary around the domain instead of copying an internal method, database table, or package name. An adapter at the API boundary can translate <code>cancel-order</code> into an internal use-case command while keeping the external contract stable.

## 8. A profile adds meaning without becoming another schema

A profile describes vocabulary and conventions added to a representation: which names are used, what they mean in the domain, and where they map into the media-type structure. The <code>profile</code> relation in [RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html) can associate a URI identifying the profile with a resource or media type.

A profile should not change the base meaning of its media type. A client that does not know the profile should still be able to process the representation according to the base media type; it simply cannot rely on the extra meaning the profile adds. A profile URI can be an identifier and does not necessarily mean every client must download a document at runtime.

### A semantic profile describes a problem space, not the entire API

The book calls this document a **Semantic Profile Document (SPD)**: a machine-readable description of the properties, aggregate objects, and actions in a problem space. Its goal is to help designers and clients understand what data the participants exchange, how those concepts relate, and which state transitions may appear. In the ALPS example, descriptors are tagged as <code>ontology</code>, <code>taxonomy</code>, or <code>choreography</code> to distinguish data meaning, conceptual relationships, and interaction paths.

The Person example in Figure 3-2 describes Home, List, and Item nodes with transitions such as <code>goHome</code>, <code>goList</code>, <code>doCreate</code>, <code>doUpdate</code>, and <code>doRemove</code>. ALPS represents data and transition descriptors; the example labels some transitions safe, unsafe, or idempotent. Those labels describe transition semantics; they do not prove that a server implemented the transition correctly or that a request is authorized now. The server still publishes the affordance that is currently available and checks state and permission when the request arrives.

An SPD is not a detailed implementation description. It is not where you list concrete endpoints, HTTP methods, HTTP resources, MQTT topics, or returned status codes. A profile describes meaning that can be reused across media types; an API definition such as OpenAPI describes the concrete interface a service implements. Do not turn a profile into a second copy of OpenAPI.

When the book was written, the author observed that semantic profiles were still relatively new and not widely used; although ALPS and DCAP had existed for years, written guidance was limited. That is a publication-time observation, not a current adoption measure. Before choosing a profile, check the ecosystem, libraries, and capabilities of the participants at implementation time.

A profile does not replace JSON Schema or OpenAPI either. A schema helps describe data structure and constraints; OpenAPI describes specific API operations, parameters, requests, responses, and security; a profile focuses on vocabulary semantics used in representations. These artifacts can complement each other. The note on the [OpenAPI contract](/en/notes/go/api-openapi-design-and-reusable-schemas/) goes deeper into describing operations and reusing schemas.

### A machine-readable profile lists terms and shows where they appear

Recipe 5.7 applies semantic profiles to machine-to-machine clients. Both sides need to understand the same terms, such as <code>person</code>, <code>givenName</code>, <code>home</code>, or <code>filter</code>; otherwise a client can parse JSON but still not know what its data or actions mean. At minimum, the profile should list each identifier and explain its domain meaning. A Person API, for example, can describe <code>id</code> as a record identifier, <code>givenName</code> as a person's given name, <code>familyName</code> as their family name, <code>person</code> as a Person record, and <code>home</code>, <code>list</code>, <code>read</code>, and <code>filter</code> as hypermedia controls.

A profile records identifiers and meanings, not the values of one message. In the book's HTML example, <code>familyName</code> is a domain field name; a value such as <code>Mock</code>, like a particular person's actual ID, is not part of the vocabulary list. Format-level structure names such as <code>name</code>, <code>action</code>, <code>method</code>, or <code>enctype</code> are not domain terms either. For a shared domain concept, the profile can cite an agreed source such as Schema.org so teams do not define the same term independently.

When an API supports multiple media types, knowing the semantic term alone is not enough: it can occupy different structural positions in each format. In the book's example, Collection+JSON places a field name such as <code>givenName</code> in a <code>name</code> property, while <code>person</code> and <code>collection</code> appear as relations; a <code>application/forms+json</code> representation maps some terms to a <code>KEY</code> element. The profile can include this mapping so a client knows where to find the same meaning:

| Domain identifier | Meaning | Collection+JSON | <code>application/forms+json</code> | XML |
| --- | --- | --- | --- | --- |
| <code>id</code> | Person record identifier | <code>name</code> | <code>KEY</code> | <code>ATTRIBUTE</code> on <code>person</code> |
| <code>givenName</code>, <code>familyName</code> | Given and family names | <code>name</code> | <code>KEY</code> | Same-named elements |
| <code>person</code> | Identifies a Person record | <code>rel</code> | <code>KEY</code> | The <code>&lt;person&gt;</code> element |
| <code>collection</code>, <code>item</code> | Relations to a collection or one record | <code>rel</code> | <code>rel</code> | The value of <code>rel</code> |
| <code>home</code>, <code>list</code> | Controls for navigating to the Home or List view | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | Same-named elements |
| <code>read</code> | Control for opening one Person | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | The value of <code>rel</code> |
| <code>filter</code> | Control for filtering the list | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | The <code>&lt;filter&gt;</code> element |

This is the mapping illustrated by Table 5-5, not a rule for every API. The same term can be encoded as a property name, relation, key, or XML element; a client needs both its meaning and the position used by each media type. In the XML example, <code>id</code> is an attribute, while <code>givenName</code> and <code>familyName</code> are elements. If internal structure directly determines public element or attribute names, a domain change can break the external message. Put a translation layer between the internal model and representation so the two contracts can evolve independently.

Keeping three questions separate makes debugging easier: the media type explains how to parse a message; the profile explains what each term means and where it appears; the schema or API contract specifies allowed structure and the validation that must run.
### A profile needs a stable URI and a governance process

Treat a profile URI as the stable name of a semantic contract. RFC 6906 defines the <code>profile</code> relation so a representation can identify which profile it follows; a profile adds conventions but must not change the media type’s base meaning. RFC 6906 allows a representation to link to more than one profile. The URI can serve only as an identifier; when clients may encounter unknown profiles, maintainers should consider making it dereferenceable to useful documentation. A registry such as the [IANA Profile URIs Registry](https://www.iana.org/assignments/profile-uris/) can help people find profiles, but every profile is not required to be registered.

The book recommends returning a profile URI with responses and keeping its documentation in a central place that people and machines can find. Once clients depend on a published profile, avoid silently changing its meaning in a way that breaks them. If you need an incompatible change, create a new profile URI and keep the old document available while existing users need it. A more general profile can be reused by more services; a highly specific one serves a smaller audience. This is a choice about contract reach and governance cost, not a rule that every API must use one shared profile.

For machine-to-machine clients, a profile also sets a boundary for the vocabulary the client must understand: the property and action names that may appear and what they mean. The media type explains how to read a form; the profile helps explain which field corresponds to domain data the client actually has. A person can read a new label and find a suitable value, but a program usually cannot make that inference for free. Adding a required field can therefore make an older client unable to send a valid request. The book also observes that reading data is usually easier to automate than writing it: for writes, the client must know where each value comes from, and the operation needs clear, safe behavior when submitted repeatedly. A profile narrows disagreement about names and meaning; it does not create missing data or make an action safe by itself.

A **semantic proxy** helps bring an existing or third-party service into an API ecosystem with a different contract. The client calls the interface published by the proxy; the proxy translates the request into an operation the original service understands, then maps its response into a media type, vocabulary, and affordances the client can use. For example, it might map `firstName` to `givenName` under an agreed profile, or turn CSV/XML into a structured representation. The proxy should publish only links and actions the underlying service actually supports; it does not make an upstream operation safe to retry or richer in business meaning by itself.

| Proxy scope | When it fits | Cost to make visible |
| --- | --- | --- |
| **Custom one-off proxy**: wraps one service or a few narrow operations | One capability, such as FTP upload, needs a stable API contract | Each operation still needs mapping and error handling; keep the scope small enough to replace when the underlying system is replaced |
| **Enterprise-level proxy**: translates a platform or related service set | An organization has a large investment in an existing platform it cannot yet change | Significant build, integration, and maintenance effort; do not create a broad translation layer without the people and replacement plan to sustain it |
| **Semantic profile proxy**: normalizes media types or vocabulary | A service exchanges the data but uses different names or formats for the same concepts | Semantic mapping is harder than syntax conversion; ambiguous vocabulary and knowledge trapped in old code make correctness difficult |

This is **semantic translation**, distinct from [service discovery and routing proxies](/en/notes/system-design/service-discovery-proxies-and-sidecars/): a routing proxy chooses where a request goes, while a semantic proxy changes the contract or representation at the boundary. The proxy's API description and profile document the gateway interface; they do not prove that every value behind it has the intended domain meaning. Translation also adds a hop and processing cost. The book warns that these proxies are usually a poor fit for paths requiring very high throughput or low latency, so give the bridge an owner and an exit condition.

## RDF describes data relationships; ALPS describes terms and transitions

Recipe 5.8 presents standard formats for sharing vocabularies. The book’s FOAF example uses RDF to describe entities and their relationships: a node represents a person, and edges represent properties such as a name or a `knows` relationship. RDF is a graph model made of subject–predicate–object triples; Turtle, RDF/XML, and JSON-LD are ways to encode that graph. Do not confuse RDF with one particular JSON syntax, or assume that using JSON-LD alone gives an API a hypermedia contract.

ALPS answers a different question: a profile can name descriptors for data and actions, then describe transitions such as `home`, `list`, `read`, or `filter`. The `safe`, `unsafe`, and `idempotent` attributes describe expected action behavior so a client can understand how to interact; they do not enforce authorization, validation, or idempotency on the server. An ALPS action relation is also not the same thing as an RDF data relationship: one describes which interaction a client may follow, while the other describes how entities relate.

Hydra can connect the two sides through an RDF vocabulary for hypermedia APIs: data remains expressible as a graph while the API can also describe collections, operations, and affordances for clients to discover. This bridge does not erase the boundaries among a schema, a profile, and a runtime contract; clients still need a supported media type, and the server must validate actual requests.

ALPS remains useful for understanding the profile idea in the book’s examples, but its standards status should be stated precisely: the latest revision in the IETF record is draft-07, which expired in 2021; it did not become an IETF standard. Check current implementation support before choosing it for a new API.

## 9. There are many hypermedia formats; none fits everywhere

Structured media types differ in which elements they describe. HTML has links and forms for browsers. HAL standardizes links and embedded resources, but base HAL does not define a shared set of forms or actions. SIREN has properties, entities, links, and actions. Collection+JSON organizes collections, items, links, queries, and templates. HAL-FORMS adds form controls to HAL.

The format names in the book reflect its examples and the state of the ecosystem when it was published. Check the [IANA Media Types Registry](https://www.iana.org/assignments/media-types), the specification you plan to use, and the current capabilities of client and server libraries. Registration does not mean every client supports a format; a JSON API with paths in its body does not therefore have a shared hypermedia grammar.

[SIREN](https://github.com/kevinswiber/siren) is a project specification for a JSON representation with links and actions; it is not an IETF standard. [ALPS](https://alps.io/spec/) describes semantic profiles; the latest IETF draft is draft-07, which expired in 2021. Hydra proposes an RDF vocabulary for hypermedia APIs. RDF and JSON-LD fit graph-linked data. Choose based on your needs and actual toolchain, not because one format has more features.

The book recommends documenting which registered media types a service supports, letting consumers discover the choices and state a preference when exchanging messages. The author often includes HTML as one supported format because a browser is useful for testing APIs and HTML has broad parser and tooling support; this is the author's experience, not a rule that every API should return HTML. The book also recommends checking whether a format has a grammar for hypermedia controls and a safe extension mechanism. A format can be registered and still have little library support; adoption, extension behavior, specifications, and client/server tooling all matter.

Recipe 5.3 also gives the author’s experience-based format advice: support at least two formats, try three or more when reasonable, and combine a hypermedia-rich format such as Collection+JSON or SIREN with common choices such as JSON, XML, or CSV; HTML may be useful when developers want to explore an API. This is the author’s recommendation, not a required minimum or universal configuration. Each format still needs mappings, parsers, compatibility checks, documentation, and consumers who can use it.

The recipe also compares how formats accommodate model changes: Collection+JSON places <code>name</code>/<code>value</code> pairs in a <code>data</code> collection, while HAL/SIREN in the author’s comparison bind more directly to object properties. That difference can affect how fields are added or changed, but no format guarantees compatibility by itself. Consider the grammar, extension rules, schema, deployed clients, and consumer data needs; the book’s comparison is a design assessment of the formats it discusses, not a universal rule for every version.

### Appendix C is an edition-dated inventory

The media-type list in this appendix reflects the time when the book was published. It is a map for understanding the examples, not a current registry or a recommendation that every service support every format. The author groups the examples this way:

| Appendix category | Listed formats |
| --- | --- |
| **Structured media types** | HTML, Collection+JSON, UBER, HAL, SIREN, HAL-FORMS, Atom |
| **Unstructured media types** | XML, JSON, CSV, JSON-LD |
| **Not registered at the time of writing** | YAML, “JSON API” |

“Structured” and “unstructured” are labels from the book’s list; do not read “unstructured” as saying that JSON or XML has no syntax or structure. When choosing a format today, check the [IANA Media Types Registry](https://www.iana.org/assignments/media-types), the specification you plan to use, and the libraries that both producer and consumer actually support.

The appendix also compares three parts of a message: links, forms/actions, and data bodies. In the author’s classification, HTML, Collection+JSON, and UBER standardize all three; HAL focuses on links; SIREN describes links and forms/actions but does not define a shared data-body structure in the same matrix. That last statement describes the book’s comparison of what each format standardizes; it does not deny that a SIREN representation can carry properties/entities. HAL-FORMS adds forms to HAL; Profile Object Description is named as an extension for SIREN. These additions bridge gaps but can make clients and servers more complex. Check the specification version before relying on a book’s matrix.

**An API definition format is a different artifact from a media type.** It describes a service contract—such as URIs, methods, statuses, bodies, and metadata—while a media type defines how to read one representation. Some definition formats focus on HTTP request/response exchanges; others describe asynchronous messages. Do not confuse an API description file with the body format a client receives. See [OpenAPI design and reusable schemas](/en/notes/go/api-openapi-design-and-reusable-schemas/).

| Artifact family in the book | Listed examples | Role |
| --- | --- | --- |
| **API definitions** | AsyncAPI, OpenAPI, Protocol Buffers, RAML, Schema Definition Language (tutorial), WSDL, WADL | Describe a specific interface contract: URIs, methods, statuses, bodies, metadata, and other details the format supports. Some focus on HTTP request/response; others describe asynchronous messages. |
| **Semantic Profile Documents** | Dublin Core Application Profiles (DCAP), Application-Level Profile Semantics (ALPS), XHTML Meta Data Profiles (XMDP) | Publish vocabulary and meaning for a problem space; they do not replace an endpoint description or implementation schema. |
| **Hypermedia supporting types** | Profiles for Object Description (POD), HAL-FORMS, Web Service Transition Language (WESTL) | Add capabilities that some media types do not express conveniently, or describe metadata at design/build time. |

This is the book edition’s list, not a popularity ranking or a claim that every format is still maintained. Check current versions, specifications, and library support. For example, a REST API and an API description format can complement each other; if a contract uses Protobuf over gRPC, see [Protobuf schemas and gRPC contract evolution](/en/notes/network/grpc-protobuf-schema-and-evolution/).

### A registered media type still needs a compatible contract

A media type names a representation format together with processing rules for its recipient. Registration gives participants a shared identifier and definition to reference; a registry does not certify that every client supports the format, guarantee that services share a vocabulary, or make different versions backward-compatible. HTTP lets a client send <code>Accept</code> to express which representations it would like; the server selects one that fits the request and contract; the response's <code>Content-Type</code> identifies what it actually sent. If a service supports multiple formats, it must maintain parsers, compatibility checks, documentation, and content mappings for each one. See [RFC 9110 §§8.3 and 12.5.1](https://www.rfc-editor.org/rfc/rfc9110.html) and [RFC 6838](https://www.rfc-editor.org/rfc/rfc6838.html); the current list is in the [IANA Media Types Registry](https://www.iana.org/assignments/media-types).

The book calls HTML, Collection+JSON, and UBER examples of **structured media types**: a format can provide a stable grammar for recognizing elements while the values or content change. Its example represents a person with a <code>&lt;ul name="Person"&gt;</code> containing <code>&lt;li name="..."&gt;</code> elements. Adding an <code>emailAddress</code> element can preserve the outer rule “one or more <code>li</code> elements inside a <code>ul</code>”; a parser can still recognize the message's general shape.

Do not read “structured” here as “HTML has structure but JSON/XML do not.” JSON has objects, arrays, strings, numbers, and syntax rules; XML also has an element structure. The book is contrasting the grammar and conventions a media type exposes to consumers, not denying that JSON/XML have syntax. In its example, if a consumer describes a message as a JSON object containing only <code>givenName</code> and <code>familyName</code>, adding <code>emailAddress</code> changes the property set its validator expects. The JSON parser can still parse the object; a strict schema may reject the new property, while an extensible consumer may ignore an unknown property. Both choices need to be specified.

So distinguish **well-formed** from **valid**. A well-formed message follows the media type's syntax and grammar; a valid message also satisfies the schema, profile, or business constraints applied in that situation. Added content may leave the grammar unchanged but still cause an old validator to reject the message; changing the grammar may instead leave a consumer unable to understand it. Stable grammar can help a parser last longer, but real compatibility also needs rules for unknown properties/elements, required fields, meaning, and old producers and consumers. The book recommends designing negotiated exchanges so that they remain well-formed as validity rules evolve; this is a design goal, not a built-in guarantee of HTML or any registered media type.

### Creating a media type is a maintenance commitment

A custom media type can make sense when the consumer set is small and controlled, when an organization is large enough to maintain its own tooling ecosystem, or when it leads a domain with specialized needs. Otherwise, a widely used format usually means fewer custom parsers and contracts to maintain. If you publish a new format, document its grammar, semantics, and extension rules; register it through the appropriate procedure; provide examples and parser/tooling support; and support its users over time. Other people may build services on your format, so the cost does not end with writing the initial encoder.

**Check your understanding.** An old client accepts a Person object with exactly two properties, and the server adds <code>emailAddress</code>. Can JSON still be parsed? Will the consumer accept it? The JSON parser can read the object; the next validation step depends on the schema or unknown-field policy. Similarly, the HTML grammar in the example may remain unchanged while an old application still rejects or ignores the new element. A safe change requires a contract that says how consumers handle extensions and when a field becomes required; see [API data models and JSON Schema](/en/notes/go/api-data-models-json-and-schemas/).


Figure 11.5 in *The Design of Web APIs, Second Edition* places the same transfer beside one another as plain JSON, HAL, and Siren. Plain JSON can contain a transfer ID, source account, beneficiary, and amount, but it does not use a shared grammar to say where those values link or which actions are available. HAL keeps the data and adds <code>_links</code>: the <code>self</code> relation points to the current transfer, while <code>source</code> and <code>destination</code> point to the related account and beneficiary. This adds navigation without reshaping business data into a new link structure.

Siren uses a different structure: <code>properties</code> contains data, <code>links</code> is a list of relations, and <code>actions</code> can describe an operation such as <code>cancel</code>, its <code>DELETE</code> method, and its target. Siren can use the same approach for pagination links. The formats are not interchangeable just because both use JSON; a consumer needs a parser and the semantics of the media type the server publishes. Choose HAL when links and embedded resources are enough; choose Siren when clients truly need actions and their submission details. If an application does not need dynamic navigation, plain JSON with good documentation may still be the better fit.

## 10. Follow an order through a real response

Suppose a client fetches a SIREN representation for order <code>ord_4821</code>. The example below illustrates the structure to read; the host and action are assumptions in this sample application:

~~~json
{
  "class": ["order"],
  "properties": {
    "orderNumber": "ord_4821",
    "status": "awaiting_payment"
  },
  "links": [
    {
      "rel": ["self"],
      "href": "https://api.example.test/orders/ord_4821"
    }
  ],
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

The client sends <code>GET</code> to the order resource with <code>Accept: application/vnd.siren+json</code>. After verifying that the actual response has <code>Content-Type: application/vnd.siren+json</code>, a parser reads its properties, links, and actions according to SIREN. If the client's business task calls for canceling the order, it looks for the action with vocabulary name <code>cancel-order</code>, takes the published method and target, and encodes <code>reason=duplicate</code> according to the action's <code>type</code>.

The <code>name</code> lets the application recognize a domain action it understands. The client should not guess the URL from the order number; the current response contains the action URL. The format describes how to submit a request. It does not explain cancellation policy or grant the caller permission.

## 11. The server should publish only actions that make sense in the current state

If the order is <code>awaiting_payment</code>, the service may include a cancel action in its representation. After the order is shipped, a later response may no longer contain that action. The client can then render its interface from the capabilities the server currently publishes instead of inferring them from a static button list.

This is an affordance: a signal in the current context about which interaction can be attempted. It is not a promise that the operation will still succeed when the client submits it. Another employee may ship the order between GET and POST; a permission may be revoked; the data may change.

The server must check object-level permissions and business conditions again when the request arrives; hiding a link alone does not protect a resource. If the order just moved to a state where it cannot be canceled, the server returns the API's documented result—perhaps a business error or <code>409 Conflict</code> if that is the API's convention. No hypermedia standard requires every application to use the same status for this case. [OWASP API1:2023](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) emphasizes that an API must check authorization for each accessed object.

## 12. An external action does not need to match an internal function

Exposing internal function names directly often makes an API harder to change. Internally, canceling an order may check payment state, release an inventory reservation, write an audit record, and publish an event. The client needs one consistent concept: <code>cancel-order</code>.

The handler can parse the action request, authenticate it, and call the cancellation use case. The use case coordinates business rules; repositories and adapters communicate with external systems. If the internal process changes, the adapter can keep the same external vocabulary and representation. Conversely, if clients need another approval step, the API can publish a new affordance without exposing an internal queue or method name.

In Go, keep model, entity, and DTO structs as plain data; place validation and state transitions in the handler/use-case/service layer chosen by the application. A wire structure is a way to move data over the network, not a place to hide business logic.

Recipe 5.4 shows that an API need not expose internal function or parameter names verbatim. An internal function might accept <code>fname</code>/<code>lname</code>, while the public action uses <code>givenName</code>/<code>familyName</code> from its chosen vocabulary; an adapter translates between them. The <code>approveUser</code> form illustrates an operation that maps fairly closely to one function, but that is not required. When a use case needs several internal steps, the API can publish one action that makes sense to its consumer and let the service coordinate its implementation. [Workflows through resources and actions](/en/notes/go/api-hypermedia-workflows-and-progress/) explains how to model the whole flow and its state boundaries.

The <code>declineContract</code> example makes that boundary concrete. The consumer submits a business intent with <code>reviewerName</code>, <code>reasonCode</code>, and <code>comments</code>. Behind that action, the system records a decline log, updates the customer, contract, sales representative, and reviewer, then contacts an external <code>nationalCredit</code> agency. Some changes are local to a service and others cross the network; the client does not need each service's function names or implementation order.

This groups the interface; it does not promise that all six effects commit or roll back together. The book explicitly says its example does not handle errors or failed updates. The implementation still needs domain-specific behavior for partial failure, retry, reconciliation, and compensation. If the client must provide data over several longer stages, the entry can be modeled as a WIP and submitted later; Recipe 7.10 and the workflow note explain that lifecycle.

On the same pages, the book uses a HAL-FORMS form to avoid exposing an internal boolean parameter as the public contract. <code>approveUser(bool)</code> can accept public choices such as <code>No</code>/<code>Yes</code>; an adapter maps them back to a boolean. If the domain later needs <code>Pending</code>, the API can add a meaningful choice without turning a true/false flag into a difficult-to-extend convention. Keeping name and value mapping in one deliberate place prevents each handler from interpreting the contract differently.

## 13. Transferring state by value differs from passing a reference

A service that needs to give state to another service has three main options in the Cookbook's example:

| Transfer | When it fits | What to consider |
| --- | --- | --- |
| **Send values through an existing form** | A small data set, such as an address sent to a postal-code validator | Fewer steps and fewer external dependencies, but the request grows with the payload. |
| **Add import/export actions** | A larger data set or a need to make the transfer step explicit | Both sides need to agree on how the operation is called, what it imports/exports, and what result it returns. |
| **Send a reference** | The data already lives in a resource the receiving service can access | Share a URI and agree in advance on format, access, version, and lifetime. |

Hypermedia forms can carry values directly in a request; this is often the most direct approach for a small set that does not require an existing stateful session. Import/export can be explicit operations or incorporated into an existing action when its meaning permits it. Do not force clients to use a general upload/import mechanism when a small form is sufficient.

For a larger data set, an API can return a link to a prepared resource and let the receiver fetch it. The two services then need to understand the same address and how the data is stored/read; a URI does not provide credentials, keep the resource available, or identify which version to read. Transfer by value is easy to observe but increases request size; transfer by reference avoids copying the payload but adds coordination around access, lifetime, and format. Choose according to the data size and the receiving service's ability to connect.

The shopping-cart example in Recipe 3.7 makes the three choices concrete. A form can send `cartId` and `cartName` directly when the data set is small. For a larger collection, a service can publish `doCartImport` and `doCartExport`; the two sides must agree on field names, contents, and the collection's shape before integration. A reference transfer uses a URL for stored state, together with the media type and vocabulary the receiver can read. It avoids copying the whole collection into the request, but works only if the receiver can actually reach that resource.

The book's upload example also shows the target service requiring authentication before accepting data: a `401 Unauthorized` response with `WWW-Authenticate` leads the client to resend the request with credentials. On success, the response publishes the representation's media type and a link to an ALPS profile. The profile helps the client identify the expected vocabulary; it does not replace permission checks or validation at the receiving service.

A file upload from a browser is also subject to the browser's cross-origin rules. CORS determines whether JavaScript at one origin may read a cross-origin response; some requests also require a preflight in which the browser asks the server before sending the actual request. CORS is not domain authorization and does not apply to service-to-service calls. If authentication or a response tied to the target service's identity is needed, the book suggests having the transfer step return a redirect to that target instead of making an intermediary orchestrate several calls.

Where possible, let the affordance transfer state in one direct interaction. An extra API hop adds coordination points and places where the flow can fail; add a step only when the domain actually needs it.

A service that can be used as part of a larger solution should also expose independent, stateless operations where the domain allows: accept the needed input, perform the work, and return a result without assuming that only one application “owns” the service. For example, a postal-code validator can accept an address in a request and return the matching code. If the work truly needs state across calls, describe that state as a resource and define its lifetime instead of relying on a hidden session.

## 14. Hypermedia can change the path; vocabulary still needs governance

The server can change an action URL and a client may continue to work if it receives the action from the new representation. But if the server renames <code>cancel-order</code> to a term the client does not know, the client still cannot understand what operation it means. Hypermedia reduces one dependency—hard-coded addresses—but not every semantic dependency.

For safe evolution, do not remove a control that clients use without a migration path; do not change the meaning of a published identifier; and do not require old clients to process a new field they cannot understand. Adding an optional control is often easier to make compatible, provided clients can ignore unknown controls and the server preserves old behavior during the transition.

A versioned vocabulary or profile URI helps define a semantic scope, but a URI does not replace review, support windows for older clients, a changelog, or compatibility checks. The detailed strategy for versioning and deprecation belongs in the [API evolution note](/en/notes/go/api-evolution-versioning-and-deprecation/).

## 15. Receiving a link does not grant permission to call it

A client should not treat a visible URL as a permission slip. The server must authenticate the principal and check its scope, resource-level permissions, and business state on every request. A response may filter affordances for the caller, but the result can still be stale or change before the action runs.

A link is also data received from the network. A client using credentials must control the target's origin before sending tokens or sensitive headers, and set a redirect policy. If a client accepts any URL from a response and automatically attaches a bearer token, an attacker may try to make that token leave the trusted API.

On the server, validate form values like any other untrusted input. Interface validation improves usability; it does not prove that a request is valid, authorized, or still applicable.

## 16. When is this approach useful?

Hypermedia helps when a client moves through resources whose state changes, when the server wants to change locations or offer the next step based on context, and when clients have libraries that understand the media type and domain vocabulary. It is especially useful for generic clients or independently released teams.

If there are only a few internal clients owned by the same team and released together, OpenAPI with generated clients may be easier to build, test, and operate. Hypermedia requires a format clients understand, stable identifiers, vocabulary governance, and rules for securing targets. Do not add dynamic affordances just to avoid documentation or make URLs look “RESTful.”

### Keep services stable while clients stay adaptable

A stable API keeps the promises consumers rely on; **evolvability** is the ability to add capabilities behind the interface while preserving those promises. A client has a different goal: finish a specific task while tolerating some compatible service changes. This does not require an immutable service or a client that can handle every possible change.

| Practice | What the client depends on | What it helps with | Limit |
| --- | --- | --- | --- |
| **Protocol and media type** | Message-exchange and parsing rules | Decouples the client from one URL or storage schema. | The client still needs protocol and format support; abstraction without tooling can be hard to use. |
| **Runtime links and forms** | Target, method, encoding, and inputs published in the response | Lets a service change the route or offer a different step based on state. | The client must understand the controls; a response may be stale, incomplete, or invalid by submission time. |
| **Shared vocabulary** | Relations, classes, and actions the client must recognize | Lets different implementations agree on meaning at the boundary. | An incompatible rename or meaning change can still confuse older clients. |
| **Machine-to-machine design** | Explicit messages, identifiers, and checkable rules | Supports interaction without a person interpreting every step through a visual interface. | A machine can parse the structure correctly and still misunderstand the domain if the vocabulary is vague. |

For example, a client retrieves an order and sees a <code>cancel-order</code> action. If the service moves its target but preserves the media type, vocabulary, and submission rules the client understands, the client can follow the new target. If the service changes what <code>cancel-order</code> means, removes the old format without a migration path, or changes a required field incompatibly, dynamic links cannot rescue the client. Resilience is conditional: the shared contract must remain understandable.

More abstraction can let the same client work with more services, but can also make it hard to use without standards, libraries, and supporting tools. A generated client tied to a concrete schema or URL can be convenient when an API is stable and teams coordinate releases; it becomes less adaptable when those generated dependencies change. Choose an abstraction level based on the number of consumers, release cadence, and the changes the client needs to tolerate rather than assuming one approach is always better.

### The client can follow a service-described workflow or own the choreography

A client that hard-codes <code>customer → contact → agreement → review</code> must change when the service inserts another step, such as a credit check. The book distinguishes two ways for a client to adapt to a multi-step workflow:

| Arrangement | Who chooses the next step? | What the client does | What to keep clear |
| --- | --- | --- | --- |
| **Service-described workflow** | The service handling the work | Reads a work-in-progress resource, gets the current actions, and submits each request using its metadata until no steps remain. | The service chooses the order and number of steps; the client still needs to understand the actions, vocabulary, and required data. |
| **Client-owned choreography** | The client or its workflow configuration | Combines independent services using their starting URLs and arguments; for each service, it reads runtime action metadata and executes it. The client decides when its work is complete. | The services do not know about one another; the client owns the sequence and shared goal. |

These are different: in the first, the service publishes the work to do now; in the second, the client combines services to reach its own goal. Metadata avoids hard-coding each URL or method, but it does not create an atomic transaction across services. For a deeper treatment of progress resources, long-running work, and mid-workflow failure, see [Workflows through resources and actions](/en/notes/go/api-hypermedia-workflows-and-progress/).

### Hypermedia creates safe zones for change, but not immunity to cascading changes

A long-lived service will change. If a client understands a media type and profile, controls can let the service change URLs, methods, formats, or parameters that the client supports while keeping shared rules stable. This is a conditional safe zone: changing vocabulary meaning, removing a required field incompatibly, or introducing a control the client cannot handle can still break the interaction.

Service dependencies create another path for change to travel: a change in a called service may force its caller to change its own interface. The book mentions registries and automated integration in closed environments such as Kubernetes as a way for authorized services to find one another’s metadata and coordinate changes. That is service discovery and automation around services, not a guarantee supplied by a hypermedia link; see [Service discovery, proxies, and sidecars](/en/notes/system-design/service-discovery-proxies-and-sidecars/).

Keeping an older version available long enough can let consumers upgrade on their own schedules; retiring it too soon forces many clients to update at once. When an application calls several APIs with different change schedules, keeping up with each version can become constant work. The next section of the book begins on page 59 and develops specific stability principles; this block ends with the problem raised on page 58: design for change at the public contract boundary.

The goals emphasized by the book—discovery, extension, composition, evolution, and longevity—are design directions for improving interaction between parties with limited coordination. They are not a promise that every API with dynamic links will automatically scale or remain compatible.

The opening chapter condenses its aim into using the Web’s reach to address needs the designer could not anticipate, for people or systems they have never encountered. This is a design direction; global connectivity does not solve authorization, vocabulary, compatibility, or reliability by itself.

### Three rules for keeping an API promise

At the start of this section, the Cookbook summarizes how to protect existing clients with three rules: **take nothing away that has been published**, **do not redefine what an existing element means**, and **add new capabilities in a way old clients can ignore**. This is a compatibility goal, not an automatic property of additive changes: a new field can still break a strict parser, so the contract should say how unknown properties are handled.

“Do not change the old action; add a new one” is one practical application. A list-filter action may have been used for years; when the service wants to let clients choose `page-size`, it can publish a new action while keeping the old one’s meaning. Do not assume that adding `page-size=100` to the old form preserves its behavior: consumers may rely on the results it returned before. The printed example says the old behavior has a maximum of 100 records, then says a client may depend on receiving more than 100; those details do not agree. The reliable lesson is to preserve the old action’s observable behavior, not to treat 100 in this example as a general rule.

The book recommends treating an API as a long-term promise that should rarely be broken. That does not require a service to exist forever. When a contract must be retired, providers need a clear notice, migration path, and upgrade window suited to their consumers instead of silently changing its behavior.

Recipe 3.11 applies this principle to a hypermedia interface: an action’s URL, method, and inputs are also observable to clients. Dynamic forms let clients discover current capabilities and reduce hard-coded parameter lists; they do not make a newly required input compatible with clients already using the old action. Preserve the old action’s meaning, add a new action when a required input changes the operation, or add an optional input whose default preserves prior behavior. Runtime discovery helps an API evolve, while a compatibility policy still protects the contract already published.

The `processOrder` and `ProcessSalesRepOrder` example shows the practical value: the server keeps the old form and adds a new form with a required `salesRep` field; an old client can ignore the new affordance while an upgraded client selects the action it understands. For an optional field such as `regions=all`, the server still applies the default when the field is omitted. Because a client may depend on any behavior it observes, do not expect documentation alone to update deployed applications; testing an old consumer against a new interface is a signal, not proof that every consumer is covered.

### Five principles in the appendix, and what they do not promise

Appendix A condenses the book’s direction into using the Web’s reach to solve needs the designer could not anticipate for people or systems they have never met. The author separates that direction into five principles. Treat them as questions for a service boundary and its contract, not as guarantees that appear when links are added.

| Principle | Design implication | Limit to remember |
| --- | --- | --- |
| **Discovery and reach** | Use messages, protocols, and vocabularies familiar enough for others to find, understand, use, or connect a solution. | Web connectivity does not make a service public, automatically discoverable, safe, or useful to every client. |
| **Extension** | Publish meaningful resources and affordances so others can solve uses the designer did not anticipate. | This does not require a “generic service” for every case or exposing every internal operation. |
| **Composition** | Let services and people who do not know one another coordinate safely on a shared problem. | Clear contracts, vocabularies, access rules, and failure behavior are still needed; statelessness or a hyperlink does not create them. |
| **Evolution** | Create boundaries that let components be deployed and changed independently over time. | Shared state, hidden dependencies, and incompatible contracts can still force several parties to change together. |
| **Longevity** | Expect data, features, and contracts to change; plan how to maintain them, migrate users, and end support. | Not every system needs to last for decades, and no design promises compatibility forever. |

The book notes that old components may remain in use after being considered obsolete, while new components may be used in ways their creators did not imagine. Designing for evolution can reduce surprise and change costs; it does not make change disappear.

## 17. What should a client do with an unknown or missing control?

A client needs to know which actions matter to its job. For a new response:

1. Choose a parser from <code>Content-Type</code>; do not guess from the URL.
2. Read relations, classes, and action names using a known vocabulary.
3. If the right action exists, use the method, target, encoding, and field metadata published by the media type.
4. If the required action is absent, keep the client state unchanged and present another suitable choice; do not assemble a URL that “looks right.”
5. Handle status, errors, and response bodies according to the HTTP/API contract.

A generic client may show every action to a user, but a business client should perform only the vocabulary it understands. Not understanding a new action is not a reason to execute it blindly.

## 18. HyperCLI in the book illustrates a media-type-aware client

HyperCLI is an HTTP client presented as a shell/REPL, with a command language for navigating hypermedia APIs. It understands representations such as Collection+JSON, SIREN, and HAL; commands can configure requests, inspect responses, extract links/actions, and connect steps into a script. So the example is not merely “send a GET”: the client parses the selected media type to know where links, forms, and data are represented.

| Task | Examples in the appendix | What the client does |
| --- | --- | --- |
| **Start an interaction** | `GOTO` and URL, relation, ID, name, or JSONPath choices | Starts from an entry point or a received control instead of guessing every path. |
| **Build a request** | Configure method, query, body, `Accept`, profile, form, encoding, and headers | Builds a request from action metadata and the media type; the server still checks permission and state when it receives the request. |
| **Authenticate** | Configure OAuth or Basic credentials, then select credentials for a request | Shows authentication as an HTTP-client concern; config files and scripts should not be treated as safe places to share secrets. |
| **Inspect a result** | Show request/response, status, URL, content type, metadata, and headers | Helps distinguish request construction, negotiation, and response-parsing problems. |
| **Read a typed representation** | Commands for Collection+JSON, HAL, SIREN, and other formats | Extracts links, items, queries, templates, actions, entities, or properties with a parser for the received media type. |
| **Organize a session** | A LIFO stack, local variables, command files, and plug-ins | Carries values across steps, automates an interaction, or adds parsers/commands; these are HyperCLI conveniences, not HTTP semantics. |

In “Hello, Hyper!”, a user starts from a URL, receives a response with a status and <code>Content-Type</code>, and can inspect the request, response, or metadata. A HyperLANG file makes a sequence of commands repeatable. The command table also shows how a client can choose a relation or form, fill data, send a request, push the response onto a stack, and query its structure with JSONPath/XPath. The useful lesson is the client architecture: HTTP transport, media-type-specific parsing, action control, local state, and the convenience command layer have separate roles.

The final command rows show PRAG accessors for an item list, nodes selected by ID/tag/relation/name, and path queries. These are HyperCLI adapters for the PRAG representation in the book’s version, not a vocabulary a client can apply to arbitrary JSON; parsing still depends on the response media type and structure.

The sample URLs, package names, installation commands, and command table describe the HyperCLI version at the time the book was written. Do not use them as current installation instructions. HyperCLI and some media types may have changed or may no longer be supported; check a repository, version, specification, and library capabilities before choosing a similar tool.

## 19. Check your understanding with a state change

The client fetches an order representation and sees a <code>cancel-order</code> action. Before it submits the request, a support employee ships the order. What should happen?

Do not merely hide the button and conclude that the request is safe. The client may show a slightly stale screen, but the server must check the state again when it receives the action and reject it according to the contract if the order cannot be canceled. The client can then fetch or use the new representation to refresh its interface. A published action describes a choice at the time the representation was read; it is not a lock on the state.

## 20. Check your understanding: how does an action URL differ from a hard-coded path?

An action URL comes from the current representation, with context and metadata defined by its media type. A client can keep working when the server changes the target URL if the vocabulary and action description remain understood. A hard-coded path is assembled from a code pattern, so the server usually has to preserve that structure or coordinate a new client release.

This does not make a response URL secret or remove the contract. The client still needs to understand the vocabulary, media type, request semantics, and security policy; the server still authorizes and validates each request.

## 21. The model to keep

- **Media type** tells the client the representation's structure and how to read it.
- **Vocabulary** gives domain meaning to property, relation, and action names.
- **Profile** publishes extra semantic conventions without replacing the media type's base meaning.
- **Affordance** tells the client which step it can try from the current context.
- **Server** still decides whether permissions and state allow the operation when the request arrives.

### Further reading

- *The Design of Web APIs, Second Edition*, §§11.4.3–11.4.6, physical PDF pp.299–301 (printed pp.261–263): Figure 11.5’s plain JSON/HAL/Siren comparison, media-type negotiation, preservation of subject data, browsing trade-offs, and client/server library compatibility.


- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapters 1–2, physical PDF pp.27–64: the hypermedia model, vocabulary and affordances; information architecture; URL/object versus protocol/media-type bindings; runtime metadata and semantic profiles; service-directed and client-owned workflows; find and bind; and the principles for keeping APIs stable as they change over time.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 3, Recipes 3.1–3.4, physical PDF pp.81–96: registered and structured media types, future compatibility, published vocabularies, semantic profiles, ALPS, and profile design and governance. Recipes 3.5 and 3.7, physical PDF pp.97–107, add runtime forms/actions, context changes, inter-service state transfer, import/export examples, pass-by-reference, and browser CORS limits. Recipe 3.11, physical PDF pp.119–122, applies compatibility rules to URLs, methods, inputs, new actions, and old clients during migration. Appendix D is the book edition's HyperCLI guide, not a current standard; other relevant sections include Chapters 1–2 and Recipes 5.1, 5.4, 5.7, and 5.8.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5 opening and Recipe 5.1, physical PDF pp.187–191: the stability/evolvability frame, publishing at least one stable URL, human-readable documentation, <code>Link</code> headers and body links, the <code>home</code> relation example, redirecting a moved service, and the maintenance cost of promising multiple stable URLs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipes 5.3–5.4, physical PDF pp.195–204: structured response formats and content selection; mapping external action names and enumerated form values to internal functions; and designing one public action for a use case that may have several local and remote effects. The `declineContract` example explicitly leaves error and failed-update handling out of scope; it does not establish atomicity.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipes 5.7–5.8, physical PDF pp.214–224: publishing a machine-readable vocabulary with semantic identifiers and descriptions, then mapping those identifiers to message elements for Collection+JSON and `application/forms+json`.
- [RFC 8615: Well-Known URIs](https://www.rfc-editor.org/rfc/rfc8615.html) and [RFC 7595: Guidelines and Registration Procedures for URI Schemes](https://www.rfc-editor.org/rfc/rfc7595.html): standards referenced by the Cookbook’s note that registering a well-known URI is not trivial.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipe 5.17, physical PDF pp.262–268: enterprise-level, custom one-off, and semantic profile proxies for noncompliant services.
- [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html) and the [IANA Link Relations Registry](https://www.iana.org/assignments/link-relations).
- [RFC 6906: The 'profile' Link Relation Type](https://www.rfc-editor.org/rfc/rfc6906.html).
- [RFC 7284: The Profile URI Registry](https://www.rfc-editor.org/rfc/rfc7284.html) and the [IANA Profile URIs Registry](https://www.iana.org/assignments/profile-uris/).
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), especially content negotiation and request/response semantics.
- [RFC 6838: Media Type Specifications and Registration Procedures](https://www.rfc-editor.org/rfc/rfc6838.html), which defines media-type registration procedures.
- [IANA Media Types Registry](https://www.iana.org/assignments/media-types); the [SIREN specification](https://github.com/kevinswiber/siren); the [ALPS draft-07 history](https://datatracker.ietf.org/doc/draft-amundsen-richardson-foster-alps/history/), expired in 2021; [RDF 1.2 Concepts](https://www.w3.org/TR/rdf12-concepts/) and [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/).
- [WHATWG HTML Living Standard: Forms](https://html.spec.whatwg.org/multipage/forms.html); [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html); [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core.html).
- [WHATWG Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#cors-protocol): browser cross-origin request and response rules. CORS does not replace API authentication or authorization.
- When implementing a Go client, also see [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) and the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) as Go coding guidance, not as REST or HTTP rules.

RFC 8288 replaced RFC 5988, which may be cited by older editions of the book. RFC 6906 and RFC 7284 are Informational RFCs; ALPS draft-07 expired in 2021 and is not an IETF standard; consult its IETF Datatracker history for current status. The book’s examples reflect its publication period. Check version, support, and actual adoption before choosing a profile for an API.

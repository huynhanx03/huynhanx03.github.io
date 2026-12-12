---
title: "OpenAPI and Contracts You Can Check"
category: "Go"
tags: ["golang", "api-design", "openapi", "json-schema", "contracts"]
description: "Describe an API with OpenAPI from operations to schemas, organize reusable references, and design checks that catch drift between the specification and implementation."
updated: 2026-11-28
translationKey: "go/api-openapi-design-and-reusable-schemas"
---

A team is building an order API. A buyer can create an order, read it later, and check its processing status. If each team describes the API differently, a client may misunderstand which fields to send, the server may return the wrong shape, and the guide may quickly drift away from the code.

OpenAPI records those details in a structured, machine-readable contract. But a valid document may still describe the wrong user need; a valid schema may not be enforced at runtime; and code generated from a schema may not contain all business rules. We will follow one order API, connect its operations to data models, and see how to reuse and check the contract.

This note follows [API data models, JSON, and schemas](/en/notes/go/api-data-models-json-and-schemas/) and [representing operations over HTTP](/en/notes/go/api-http-operations-and-representations/). The note on [API data models, JSON, and schemas](/en/notes/go/api-data-models-json-and-schemas/) explains how schemas describe data. Here, we put them in the right places in OpenAPI and follow how tools, code, and tests use them.

## 1. Start with what a user needs to do, not with YAML

Imagine a buyer wants to create an order from a cart containing several products. Before choosing an endpoint, we need to know what the buyer sends, what the system returns, which cases it rejects, and what the buyer may need to do next after creation succeeds.

OpenAPI helps describe the interface after we understand that need. It can expose questions we have not answered: what data creates an order, where its identifier comes from, which errors can occur, and how its processing state is returned. That is the value of a structured document: it guides our thinking and gives stakeholders a shared description.

If we begin with a list of YAML elements and try to squeeze the business problem into them, we can produce a tidy file for an API that solves the wrong problem. A sound process starts with capabilities and the consumer experience, moves through resources and HTTP operations to data models, and then consolidates repeated OpenAPI structures.

OpenAPI belongs when the team understands the need and is designing the programming interface. First identify what consumers need to do; then describe resources, operations, inputs, and outputs; finally use OpenAPI to record, discuss, and check the design. The description can help the team review usability, interoperability, and constraints, but it does not replace discovering the capability. Starting with paths and methods too early can make us focus on REST and HTTP before we know what problem the API must solve.

## 2. OpenAPI describes the contract; it does not enforce it

An OpenAPI Description (OAD) describes paths, HTTP operations, parameters, requests, responses, and schemas. Many tools can use the same document to render reference material, create a mock, generate a client, or configure checks.

An OAD can be written in a design editor, generated from an implementation, or inferred from observed traffic. These sources do not mean the same thing: traffic shows requests that have been seen, but may not cover every operation, error, or valid use. Whatever its origin, review the document as a contract that needs deliberate decisions.

That does not mean the server reads the document and automatically follows it. If the schema says a quantity must be greater than zero but the handler only decodes JSON, a negative quantity may still enter the program. If the specification promises a <code>Location</code> header, the server still has to send it.

Keep three questions separate:

1. Does the OpenAPI document have the right structure for its selected specification version?
2. Does a particular payload satisfy the schema?
3. Does the implementation actually validate and return what the contract says?

Each question needs a different kind of check. There is no single “validate OpenAPI” button that answers all three.

## 3. Design-first and specification-first are different choices

Design-first means understanding the problem, use case, consumer experience, and constraints before settling on an implementation. Specification-first means writing the OpenAPI document independently of the code and using it as a contract to compare against the implementation.

These choices are not synonymous. We can design the API first and then generate its document from code, or design the API and write an independent OpenAPI document. Conversely, writing a specification before the code does not make the process good design if we have not understood the user's needs.

Specification-first lets a team discuss the API before choosing a framework, check whether the implementation exposes unexpected operations, and create a mock before the server is ready. The tradeoff is that the document and code can drift unless we add checks that connect them.

A mock can be a small application that returns fixed responses described by the specification, or a lightweight interface routed through an existing web application. Developers and stakeholders can walk through a workflow before the real API is complete and spot missing data or confusing outcomes. *Designing Web APIs* describes Macy's in 2015: after agreeing on the JSON API specification, the frontend team built a Node.js mock application with fixed fake responses and developed and tested the checkout experience in parallel with the backend. Once the real API was ready, the frontend swapped the mocks for the new endpoints. This is one way to organize the work; a mock does not prove that the server will follow the contract.

Code-first puts annotations or configuration in code and generates OpenAPI from it. This keeps the document near the code and can work well for a team with a suitable framework. But the framework may not express every detail, internal code structure may shape the public document, and editing the specification may require building the application. The author of DWA2 generally recommends specification-first, while recognizing that the choice depends on tooling and how a team keeps both sides in sync.

Figure 6.6 compares the approaches across four practical questions:

| Concern | Specification-first | Code-first |
| --- | --- | --- |
| Are the document and code independent? | OpenAPI is a separate description; it can be used to check whether the implementation exposes operations outside the agreed contract. | The document is generated from the implementation and stays close to it, but API changes can appear silently if no one reviews them. |
| Who can edit it easily? | A separate document is easier for people who do not write the implementation to review. | Developers can edit code more naturally; non-developers may find it harder to change the description. |
| Design risk | It is easier to view the API from the consumer's perspective and describe it completely, but the specification can drift from the code. | It can reflect the provider's perspective or internal structure, and the document may omit descriptions, shared responses, or important detail. |
| Technology choice | The team can discuss the API before choosing a framework. | The team usually chooses a stack early because the document comes from that framework or code. |

These are tradeoffs, not guaranteed outcomes. Specification-first needs checks that detect drift between the description and server; code-first needs a framework that can express the contract consumers actually need. A team can switch approaches as its context changes. What matters is knowing where the document comes from and how it is checked.

For an existing API, adding an OpenAPI library to the implementation can quickly create an initial inventory. The generated document may be incomplete; at minimum, it often helps reveal operations and successful output data. Treat it as a starting point for finding gaps, then add inputs, errors, constraints, and business meaning by checking with consumers and the running server.

In a design-first process, draft the specification while decisions are still being discussed: record the problem, users, chosen solution and reasons, operations, inputs and outputs, errors, access rules, and unresolved questions. Use the draft to ask consumers, developers, and stakeholders for specific feedback before writing code; a mock with fixed responses can let them try the workflow early. Feedback may lead us to change an operation or revisit the original goal. Once the participants agree, the specification becomes a contract that enables parallel implementation, but we still need to check whether the running implementation matches it.

The MyFiles example in *Designing Web APIs* shows why a specification should preserve decisions and their reasons, not just list endpoints. The team records the problem, its proposed solution, why it chose REST and OAuth, and what is deferred from the first release, such as webhooks and deletion. A collaborative document with version history and comments helps participants review those decisions before they agree. OpenAPI describes the structured HTTP contract; goals, context, and rationale beyond that contract still need to be written clearly enough for reviewers to understand which problem the API solves.

## 4. An operation is an action viewed through HTTP

In an OpenAPI document, <code>paths</code> contains paths such as <code>/orders</code> and <code>/orders/{orderId}</code>. Under each path, a lowercase method such as <code>post</code>, <code>get</code>, or <code>delete</code> points to an Operation Object.

We do not need a separate path for every business verb. <code>POST /orders</code> can create an order, while <code>GET /orders/{orderId}</code> reads one. This is an HTTP representation of capabilities chosen during design. Methods and statuses must match the API's HTTP semantics; revisit the HTTP operations note when choosing between <code>PUT</code>, <code>PATCH</code>, <code>POST</code>, or particular status codes.

A path does not explain everything by itself. Its summary, description, operation ID, parameters, input data, and responses together make the operation understandable to a consumer.

### From the design spreadsheet to OpenAPI structures

Think of the API design spreadsheet as a record of decisions; OpenAPI organizes the same information into named standard structures. The table below is a map, while the next sections explain each structure and its limits.

| Information in the design spreadsheet | Corresponding OpenAPI location | Example |
| --- | --- | --- |
| Resource or collection | A path in <code>paths</code> | Catalog → <code>/products</code> |
| Operation on a resource | An HTTP method inside the path | Search products → <code>get</code> under <code>/products</code> |
| Path or query input | <code>parameters</code> with <code>path</code> or <code>query</code> location | <code>category</code> as a query filter |
| Body input | <code>requestBody</code>, media type, and schema | JSON for creating an order |
| Successful or error output | <code>responses</code>, status, headers, and content | <code>200</code> with a list schema |
| Data types and properties | Schema for a parameter, request, or response | <code>productReference</code>, <code>name</code> |

This maps already-designed meaning to document structures; it is not a reason to force a capability into a field merely because OpenAPI has one.

In the Online Shopping example, the design spreadsheet has Catalog and Product resources. They become two resource paths: <code>/products</code> for the collection and <code>/products/{productReference}</code> for one product. We then put each HTTP method under the appropriate path:

| Capability | OpenAPI operation | Representative outcome in the design spreadsheet |
| --- | --- | --- |
| Add a product to the catalog | <code>POST /products</code> | <code>201</code> with product data and its URL in the <code>Location</code> header; invalid product information can return <code>400</code>. |
| Search for products | <code>GET /products</code> | <code>200</code> with matching products or an empty list; invalid filters can return <code>400</code>. |
| Get product details | <code>GET /products/{productReference}</code> | <code>200</code> with the product or <code>404</code> when it is not found. |
| Modify a product | <code>PUT</code> or <code>PATCH /products/{productReference}</code> | Includes a body and path parameter; success returns <code>200</code>, while a missing product or invalid data can return <code>404</code> or <code>400</code>. |
| Remove a product from the catalog | <code>DELETE /products/{productReference}</code> | Success returns <code>204</code> with no body; a missing product returns <code>404</code>. |

The spreadsheet also groups unexpected server errors under <code>500</code> for these operations. In OpenAPI, we describe each case under <code>responses</code>; the sections below explain status codes and bodies in detail. The operation does not come from the document structure: it comes from a capability the team has discussed, then gets represented through a path, method, input, and output.

In YAML, the method name sits under the resource path and is written in lowercase. The resource and operation names can map directly to the API Capabilities Canvas:

```yaml
paths:
  /products:
    summary: Catalog
    post:
      summary: Add a product to the catalog
```

Here, the path summary helps readers understand the resource; the operation summary says what consumers can do with it. These descriptions help people read the contract; they do not replace a schema or business rules.

### Start with a small document

Listing 6.1 starts with three root-level pieces: the specification version, API metadata, and a place for resource paths. The book's example uses OAS 3.1.0:

```yaml
openapi: 3.1.0
info:
  title: Online Shopping
  version: "1.0"
paths: {}
```

Here, <code>info.version</code> is the version of the API description chosen by the team; it is not the value of <code>openapi</code>. The book uses <code>paths: {}</code> as a starting point and adds paths as they are designed. With a current document, check the rules of its OAS version and editor rather than treating this starter example as a universal requirement for every kind of description.

This starter is a convenient scaffold, not a complete template for every system. In OAS 3.2.1, the <code>paths</code> field is not marked as required; an empty Paths Object can also be useful when a document deliberately hides endpoints according to access control. Distinguish a listing's setup in the book from the rules of the specification version used by the project.

## 5. A path parameter must match its name and is always required

In <code>/orders/{orderId}</code>, the value in braces is data carried in the path. Its declared name must match the placeholder exactly: declare <code>orderId</code> for <code>{orderId}</code>, not <code>id</code> or <code>orderID</code>. OpenAPI requires a path parameter to have <code>required: true</code>; without it, the request cannot identify which resource to access.

Listing 6.3 puts the parameter on the Path Item so every operation under it can use the same value:

```yaml
/products/{productReference}:
  summary: Product
  parameters:
    - name: productReference
      in: path
      required: true
      schema: {}
```

The name must match the placeholder; <code>in: path</code> identifies the location, and <code>required: true</code> is mandatory. The book temporarily leaves the schema empty while the data model is still to come; in a real API, replace it with a schema for the identifier's type and constraints. If operations under one path do not all share the parameter, define it inside each applicable operation instead. A path parameter name can be provisional while designing and refined later, as long as every reference is updated consistently.

A parameter can be defined at the path level when every operation under that path uses it. If only one operation needs it, define it inside that operation. Path-level parameters reduce repetition, but do not force one there if another operation does not apply.

A query parameter such as <code>?status=paid</code> fits a filter or query option. A header parameter carries request metadata. For arrays or objects in a query, serialization also depends on <code>style</code> and <code>explode</code>. State them explicitly when the default is unclear, then try the actual URL with a client and server. A parameter's name does not make clients and servers agree on how to serialize an object into a string.

## 6. Names, summaries, and operation IDs orient both people and tools

A <code>summary</code> should name the action briefly, such as “Create an order.” A <code>description</code> explains what the name leaves unclear: conditions, limits, side effects, or the relation to a use case. A summary that merely repeats the method does not tell a consumer what they will receive.

An <code>operationId</code> identifies an operation and is often used as a generated client method name. Each operation ID in a document must be unique. Choose a stable, meaningful name such as <code>createOrder</code> or <code>getOrder</code>; changing it can change the generated client API even if the HTTP path stays the same.

Machine-readable names should follow the team's guidelines, but they do not replace descriptions for people. A polished identifier cannot compensate for an unclear response or input.

## 7. Parameters and body are two different input locations

OpenAPI places path, query, and header parameters in the <code>parameters</code> list. Each parameter has a name, an <code>in</code> location, a schema, a description, and serialization options. Path parameters are always required; query and header parameters are often optional.

Figure 6.11 separates HTTP input into four locations: path parameters, query parameters, headers, and the body. The first three are non-body parameters and go in <code>parameters</code>; the body is defined separately in <code>requestBody</code>. The location should reflect how consumers send the data, not the spec author's preference.

For product search, the design spreadsheet begins with a vague filter. As the data model becomes clearer, the team can split it into query parameters such as <code>keywords</code> and <code>category</code>:

```yaml
get:
  summary: Search for products
  parameters:
    - name: keywords
      in: query
      schema: {}
    - name: category
      in: query
      required: false
      schema: {}
```

When <code>required</code> is absent, the parameter is optional; setting it explicitly to <code>false</code> says the same thing. The empty schema is only a scaffold for showing the location and document shape before the data type is settled. Replace it with a concrete schema once the filter is understood. During discovery, a temporary name such as <code>filters</code> can help; later replace it with clear parameters and check how clients and servers serialize the query.

A request body belongs in <code>requestBody</code>, not in the parameter list. Inside <code>content</code>, a key such as <code>application/json</code> identifies the media type; its value describes the schema and examples for that content. If one endpoint accepts several representations, describe each media type separately.

For example, adding product input to <code>POST /products</code>:

```yaml
requestBody:
  description: Product info
  content:
    application/json:
      schema: {}
```

The <code>description</code> carries the human-readable name from the capability spreadsheet; <code>content</code> and its media type make the body visible in many documentation tools. The empty schema is still only a marker for the data model to be completed later, not enough detail to implement. In the book's example, adding and modifying a product use bodies, while searching uses query parameters.

Here, separate the book's explanation from the standard's requirement: the prose on p.178 calls <code>content</code> optional, but OpenAPI 3.1.0—the version used in this listing—marks <code>Request Body.content</code> as required. The content map should have a media type; its schema can still be refined later. Do not omit <code>content</code> from a valid request body.

Two meanings of “required” are easy to confuse: <code>requestBody.required: true</code> says whether the whole body may be absent; the schema's <code>required</code> list says which properties of an object must be present. A body can be required while one of its fields is optional, or the body can be optional while any body that is sent must contain particular fields.

In Listing 7.9, <code>productReference</code> is a parameter in <code>/products/{productReference}</code>. It has a <code>name</code>, <code>in: path</code>, <code>required: true</code>, and an inline <code>type: integer</code> schema copied from the Product property with the same name. A parameter can live at path level when all operations there use it, or at operation level when only one operation needs it. An inline schema makes the contract readable where it is used; multiple copies can drift if their source property changes. Once the model is stable, consider a reference or reusable parameter when it expresses the same concept.

A schema answers “what type and shape does this value have”; <code>style</code> and <code>explode</code> answer “how is that value written into the URI?” For example, <code>keywords</code> can have an array-of-strings schema, while the query string can repeat the parameter name or join the elements with commas. Both sides must use the same serialization.

| Query-array configuration | URL form with two keywords | Meaning |
| --- | --- | --- |
| <code>style: form</code>, <code>explode: true</code> | <code>?keywords=anime&amp;keywords=space</code> | Each element becomes a parameter with the same name; this is the current OpenAPI default for query <code>form</code>. |
| <code>style: form</code>, <code>explode: false</code> | <code>?keywords=anime,space</code> | One parameter contains comma-separated elements; Listing 7.10 chooses this explicitly. |

The schema does not choose the serializer. If the schema says array of strings but a client sends one CSV string while the server expects repeated keys, the two sides no longer interpret the same input. Values must be encoded according to URI rules; do not guess how to split them when an element could contain the delimiter. A more complex representation can use <code>content</code> with a suitable media type instead of mixing body syntax with query-parameter rules.

## 8. A response combines status, headers, and body

Each operation has a <code>responses</code> field whose keys are HTTP status codes written as strings, such as <code>"201"</code>, <code>"400"</code>, or <code>"404"</code>. Each response should have a <code>description</code> that explains the situation in business language rather than merely repeating the status name.

If the response has a body, use <code>content</code> to describe its media type and schema. If it has a header such as <code>Location</code>, declare it under <code>headers</code>. A bodyless <code>204 No Content</code> response should not have an empty <code>content</code> field just to make the file look uniform.

Listing 6.12 represents the URL of a newly created product in a response header:

```yaml
"201":
  description: Product added to the catalog
  headers:
    Location:
      description: Product URL
      required: true
      schema: {}
  content:
    application/json:
      schema:
        description: Product info.
```

The name <code>Location</code> is the key in the header map; its value follows a parameter-like structure but does not repeat <code>name</code> or <code>in</code>. The example marks it required because the create operation always returns the new URL. The empty schema is still a placeholder until the data model is defined.

The <code>Location</code> header is response-header data, not a property of the <code>Product</code> object. The example therefore gives the header its own schema instead of referencing the Product model:

```yaml
headers:
  Location:
    description: URL of the newly created product
    required: true
    schema:
      type: string
```

The header name is the <code>Location</code> key in the <code>headers</code> map; the Header Object does not repeat <code>name</code> or <code>in</code>. <code>required: true</code> is correct only when the contract guarantees that the operation always returns this header. Header structure is close to a parameter but serialization differs: a schema-based header uses <code>simple</code> style, while a query commonly uses <code>form</code>. The response body is separate; if it represents a Product resource, it can reference the Product schema while Location keeps its own string schema. If the same header appears in several responses, move the shared definition to <code>components.headers</code> when it represents the same concept.

An operation may have several different responses. For example, a successful creation returns <code>201</code>, invalid input returns a client error, and a server failure returns a server error. This list is part of the contract: a client needs to know the possible outcomes and their representations.

In YAML, quote status codes so the keys are strings as OpenAPI expects: <code>"201"</code>, <code>"400"</code>, and <code>"500"</code>. For product deletion, the <code>204</code> response has a description but no body; the <code>404</code> response has <code>content</code> because it returns error information. One operation can have both body-bearing and bodyless responses.

The MyFiles tables show how a specification can connect an endpoint to its inputs, successful outputs, possible errors, and OAuth scope:

| Endpoint | Main input | Successful output | Scope |
| --- | --- | --- | --- |
| <code>GET /files</code> | <code>include_deleted=false</code>; <code>limit=100</code> (maximum 1000); <code>cursor</code>; <code>last_updated_after</code> | <code>200 OK</code>; list of <code>$file</code> resources | <code>read</code> |
| <code>GET /files/:id</code> | File ID in the path | <code>200 OK</code>; one <code>$file</code> | <code>read</code> |
| <code>PATCH /files/:id</code> | Updatable fields <code>name</code> and <code>notes</code> | <code>202 Accepted</code>; <code>$file</code> | <code>write</code> |
| <code>POST /files/:id</code> | Required <code>name</code>; optional <code>notes</code> | The book says <code>200 Created</code>; <code>$file</code> | <code>write</code> |

The filters have explicit types, defaults, and limits. The <code>$file</code> representation contains <code>id</code>, <code>name</code>, <code>date_added</code>, <code>last_updated</code>, <code>size</code>, <code>permalink</code>, and <code>is_deleted</code>. The table makes required inputs, returned outputs, and the permission for each operation visible.

The error table uses <code>400</code> for missing/invalid input or an oversized file (<code>missing_parameter</code>, <code>file_size_too_large</code>), <code>401</code> for an invalid token, <code>403</code> for insufficient permission, <code>404</code> when a file is not found, <code>429</code> when rate-limited, and <code>500</code> when the server fails. Separate resource-specific errors from errors that apply across the API; do not expose stack traces or internal causes in public responses. Two status examples in the book need correction against current HTTP semantics: Table 5-4 labels a create operation <code>200 Created</code>, while Table 5-5 uses <code>201 Created</code>; and Table 5-5 describes <code>202 Accepted</code> as if the file update had finished. <code>201</code> means a new resource was created; <code>202</code> means the request was accepted for processing, not that processing has completed. Once creation is complete, choose a suitable status such as <code>201</code>; use <code>202</code> when work remains pending. See [HTTP status meaning and operation design](/en/notes/go/api-http-operations-and-representations/) and [safe API error bodies](/en/notes/go/api-errors-and-problem-details/).

A specification should also distinguish nullable fields from fields that may be absent, document the content type for file uploads, and leave room for endpoint-specific notes. Use a table or diagram when text makes a multi-dimensional contract hard to follow; if a table is too wide, use a landscape page or an editor with horizontal scrolling. Beyond requests and responses, a specification can record scaling, performance, logging, security, and an “open questions” section so unresolved decisions are not mistaken for commitments.

## 9. A status appears once; model multiple meanings deliberately

YAML and JSON cannot declare the same key twice and expect tools to merge it. The book uses <code>200</code> for both a search that finds products and one that returns an empty list. Because both results have the same data type—a list that may have no elements—define one <code>200</code> response with a list schema and describe both outcomes.

If a status needs to return completely different data shapes, do not create two <code>"200"</code> keys. Ask whether the outcomes have a sensible shared model, can be represented as a polymorphic schema with a discriminator, or are actually two different operations. Adding <code>oneOf</code> just to legitimize an unclear design shifts the burden to consumers.

A status code expresses the HTTP result category; a schema expresses the data shape. They are related, but one does not replace the other.

## 10. Distinguish the OpenAPI version from the API version

The root-level <code>openapi</code> field selects the OpenAPI document format version. <code>info.version</code> is the version of the API description according to the team's convention; it is not the OpenAPI version. One tells a parser how to interpret the document, while the other helps people track a contract revision.

Within the book, the author compares OpenAPI 2.0, 3.0, and 3.1: 2.0 is still widely used because it has been around longer; 3.1 is recommended for improvements in data modeling, more flexible JSON Schema use, and features such as webhooks; 3.0 is a practical choice when tools do not yet support 3.1. The book says document conversion from 2.0 to 3.x can be straightforward, but also says to check every tool in the ecosystem before upgrading.

As of 2026-11-28, the OpenAPI Initiative publishes version 3.2.1. The example near the end of this note pins <code>openapi: 3.2.1</code> and its corresponding dialect URI. That is an example based on the current specification; it does not mean every editor, generator, gateway, or validator in a project supports it. Separate two questions: “Which version is newest?” and “Which version can the whole toolchain understand?” Before upgrading, try the actual document with the editor, linter, generator, gateway, and validation libraries; record the chosen version in the repository.

OpenAPI 3.0, 3.1, and 3.2 do not have identical schema capabilities. Do not change the <code>openapi</code> number and assume every JSON Schema keyword will be interpreted the same way. The OAS 3.2.1 specification explicitly distinguishes <code>openapi</code> from <code>info.version</code> and describes the Schema Object version it uses.

## 11. OpenAPI contains JSON schemas, but the dialect must match

The OpenAPI 3.2.1 Schema Object is based on JSON Schema Draft 2020-12 and adds the OpenAPI vocabulary. It describes input and output data that may be an object, primitive, or array. An OpenAPI document can set <code>jsonSchemaDialect</code> as the default dialect; a <code>$schema</code> at a resource schema root can override that default.

This matters because the same keyword may not be handled the same way by every OAS version or validator. For example, JSON Schema's <code>format</code> may be treated only as an annotation if a validator does not enable assertion; tools also differ in which formats they support. The note on [API data models, JSON, and schemas](/en/notes/go/api-data-models-json-and-schemas/) covers <code>required</code>, <code>null</code>, <code>format</code>, and data constraints in more depth. Here, the key is to validate against the dialect the document actually declares.

The official specification also says its normative prose is authoritative if a hosted JSON Schema document for structural validation disagrees with it. A validator is a tool; it does not replace understanding the selected version and its rules.

## 12. An object schema describes fields and shape, not business flow

For an object, <code>properties</code> describes each field; <code>type</code> describes its kind; <code>items</code> describes array elements; constraints such as <code>minimum</code>, <code>minLength</code>, or <code>minItems</code> limit the data shape. An object-level <code>required</code> list names the fields that must be present.

A schema can say that <code>quantity</code> is an integer of at least 1. It cannot prove that the buyer's account is active, that a product belongs to the right store, that the current price was recalculated from a trusted source, or that inventory can cover the quantity. Those checks belong in a service or use case that can inspect system state.

A tighter schema can catch malformed data, but every additional constraint narrows the contract. For example, <code>additionalProperties: false</code> may cause an older client to reject a newly added field. Choose constraints based on consumer contracts and API evolution, not simply to “close the schema for safety.”

## 13. A missing field, <code>null</code>, and a default are different

If a field is not in the schema's <code>required</code> list, it may be absent from the object. That does not automatically mean the field may be <code>null</code>. In JSON Schema 2020-12, <code>null</code> is a separate type; the schema must allow it explicitly.

Those states may carry different meanings: an omitted field can mean “leave unchanged,” <code>null</code> can mean “clear,” and a value can mean “replace with this.” An update API needs to state which behavior applies. Looking only at <code>omitempty</code> on a Go struct is not enough to decide the contract.

Likewise, a schema default can be metadata for consumers; it does not guarantee that the server fills in a value when a field is missing. If the server applies a default, the handler or service must do that and a test must confirm it. This is the boundary between describing a contract and implementing behavior.

## 14. Request and response models do not have to be the same

A client should not choose <code>id</code>, <code>status</code>, or <code>createdAt</code> when creating an order if the server owns those values. So <code>CreateOrderRequest</code> and <code>Order</code> may share a line-item schema while remaining different models.

One read-write schema can be convenient when a consumer sends back a complete representation. The <code>readOnly</code> and <code>writeOnly</code> properties can describe direction, but tools do not always render or enforce them consistently. <code>writeOnly</code> also creates a model where a sent field does not appear in a response; if used, document and check that behavior explicitly.

Separate request and response models make field ownership clear, prevent clients from setting values the server should not trust, and reduce coupling to the shape of internal structs. Transport models stay plain data; business rules do not move into DTOs.

## 15. An example is a concrete case, not every valid input

A schema answers “what shapes are described”; an example helps a reader see a real payload. For an order-creation example, use fields, types, media type, and required relationships that agree with the schema:

<pre><code>{
  "customerId": "cus_82",
  "items": [
    { "productId": "book-17", "quantity": 2 }
  ]
}</code></pre>

If the schema requires <code>items</code> but the example includes only <code>customerId</code>, the document teaches an invalid request. Some tools can check this; still, validate examples explicitly because support varies by tool and example location.

OAS 3.2.1 distinguishes examples in a Schema Object from Example Objects attached to a media type or parameter. For a JSON schema, use its <code>examples</code> keyword for instance examples. An Example Object has <code>dataValue</code> for the schema-ready value, and <code>serializedValue</code> for an already serialized representation when serialization itself needs to be shown. For a JSON body, the data value is usually clearer; <code>serializedValue</code> is especially useful when encoding or wire format matters. Older example fields have version-specific behavior and limits, so do not copy syntax from an old OpenAPI document without checking the selected version.

Examples do not replace a schema, cover every valid value, or prove the server returns the right data. They are useful concrete cases for documentation, mocks, and test cases.

## 16. Describe operations clearly, then reuse

When designing an operation, defining its request, response, and schemas close to where they are used makes the flow readable from top to bottom. Some repetition may be acceptable at first: three operations may describe the same error, or several endpoints may use an <code>orderId</code>.

Once the meaning is stable, move structures that are truly shared into <code>components</code>. If we optimize too early, readers must jump through files or reference layers to understand a simple operation. DWA2 orders three steps: describe HTTP operations while designing the interface; describe the input and output data models; and then optimize the document by consolidating repeated schemas, parameters, and responses. The first two steps can proceed alongside API design. Do not introduce OpenAPI during needs analysis, before capabilities are known, and do not let YAML optimization replace discussion about consumers. With experience, we can use references earlier while still keeping the flow readable.

Reuse is useful only when it expresses the same concept. Two responses that happen to have a few fields in common do not necessarily belong to the same schema.

## 17. <code>$ref</code> connects a use to its definition

A <code>$ref</code> such as <code>#/components/schemas/Product</code> is a URI reference to a value in the OpenAPI description. The <code>#</code> starts a fragment; here it begins at the document root. The slash-separated tokens then move through the <code>components</code> object, the <code>schemas</code> object, and the <code>Product</code> key. On page 202, the book uses this same reference for the response body of both product creation and product retrieval. The two operations therefore describe one Product shape instead of maintaining two schemas that could drift apart.

<code>components.schemas</code> is where named schemas can be defined for reuse. Declaring a schema there does not make any operation accept or return that shape by itself. It becomes part of an operation's contract when a location such as <code>requestBody.content.application/json.schema</code> or <code>responses.&lt;status&gt;.content.application/json.schema</code> refers to it. A component name is a key in the description; it does not automatically become a JSON property on the wire.

An internal reference uses JSON Pointer to find a value. Slashes separate tokens in the path; if a key itself contains <code>/</code> or <code>~</code>, JSON Pointer encodes them as <code>~1</code> and <code>~0</code>, respectively. A path to a key named <code>price/usd</code> therefore uses the token <code>price~1usd</code>. This is JSON Pointer escaping, not arbitrary URL-string escaping. A reference to another document is a relative or absolute URI; tooling resolves it using the base URI and the document's schema dialect rules. Moving a file, renaming a component, or changing the base configuration can break a reference even when the target schema itself is unchanged.

Two places are often both called “refs,” but their rules differ. A <em>Reference Object</em> used in a position such as a response or parameter follows the OpenAPI Reference Object rules. Inside a <em>Schema Object</em>, <code>$ref</code> is a JSON Schema keyword. Do not apply Reference Object rules to a schema, or add a neighboring keyword and assume it will overwrite the referenced schema. When schemas need to combine constraints, use the composition logic explained in §19 and validate under the correct dialect.

A reference lets us change one definition in one place, but that change can affect every operation that uses it. Before changing a component, trace the requests, responses, and consumers that point to it. Also, do not confuse <code>$ref</code> with a YAML anchor: an anchor reuses YAML syntax, while <code>$ref</code> has URI meaning and is resolved by OpenAPI/JSON Schema tooling.

Chapter 17 takes reuse down to a property when several locations truly share one definition. If <code>Product.properties.id</code> is the canonical schema for a product identifier, we can reference that property from a summary and a path parameter instead of creating another <code>ProductId</code> component just to avoid a few repeated lines:

~~~yaml
components:
  schemas:
    Product:
      type: object
      properties:
        id:
          title: ProductId
          description: Unique product identifier
          type: string
    ProductSummary:
      type: object
      properties:
        id:
          $ref: '#/components/schemas/Product/properties/id'
paths:
  /products/{productId}:
    get:
      parameters:
        - name: productId
          in: path
          required: true
          schema:
            $ref: '#/components/schemas/Product/properties/id'
~~~

This is a deep reference: the fragment walks through <code>components.schemas.Product.properties.id</code> instead of stopping at a top-level schema. It avoids producing many tiny components such as <code>OrderId</code> or <code>ResourceId</code> when they merely repeat the same definition. Use it when the referenced property is genuinely the source of truth and means the same thing in every location. Keep a separate schema if an identifier has different rules, formats, or meaning. A deep reference also depends on the schema's internal structure: renaming or moving the property means updating every reference to it.

A description beside a <code>$ref</code> also depends on its location and version. Chapter 17 uses a description next to a reference to clarify that an amount means a “product price” or an “order total.” OpenAPI 3.0 does not support overriding the description that way in the book's example; tools may ignore it or report an error. In OAS 3.1 and later, the Schema Object is based on JSON Schema, so keywords beside <code>$ref</code> are processed according to the selected dialect; a description adds context rather than overriding constraints. A Reference Object is a different location and has its own <code>summary</code>/<code>description</code> rules. Pin the version, check the actual renderer and generator, and use a composition such as <code>allOf</code> only if the team accepts the added complexity.

## 18. Reusable schemas belong under <code>components.schemas</code>

A complete resource is often a starting point for seeing all of a product's data, not a payload that fits every operation. The book starts with <code>Product</code> as the resource model, then derives smaller shapes from what a consumer needs to do:

| Schema | Data it keeps | Operation that uses it |
| --- | --- | --- |
| <code>Product</code> | The complete resource, including system-managed <code>productReference</code> and <code>dateAdded</code> | A response that reads one product or returns it after creation |
| <code>ProductCreationOrReplacement</code> | Fields the consumer may send; omits <code>productReference</code>, <code>dateAdded</code>, and <code>supplier.name</code> | POST and PUT request bodies |
| <code>ProductSummary</code> | A small subset needed to list products, such as reference, name, category, and price | Each item in a product-search response |

When deriving <code>ProductCreationOrReplacement</code>, remove implementation-managed fields from both <code>properties</code> and <code>required</code>. The same rule applies inside nested objects: a submitted Supplier needs only <code>supplierCode</code>, so remove <code>name</code> from both the child schema and Supplier's own required list. Product's required list does not flow into Supplier; each object checks its direct properties.

The book's simple example copies the Product schema and removes fields that do not belong in the request. That keeps the work moving while the contract is still taking shape, but the copies can drift when Product changes. In a later optimization pass, we can consider a shared read/write model or an appropriate composition. Do not merge request and response models just to save a few lines: when the server owns an identifier or timestamp, a separate write schema expresses the consumer's authority more accurately. Also avoid turning every small object into a component before the design is clear; schemas should be reused when they have the same meaning and are stable enough.

The order matters: design capabilities and use cases first, describe resources/HTTP and data models next, and only then optimize how they are represented in OpenAPI. Figure 17.1 separates those passes so we do not decide what the API should do while also worrying about how to consolidate its YAML. While data shapes are still changing, temporary copies may be easier to read and discuss than a web of references or compositions. Once the operations and models are understood, make a separate pass to find repetition, choose canonical schemas, and consolidate them. A team familiar with these techniques can optimize while authoring, as long as it keeps API design decisions distinct from document organization.

An array can mix an inline schema with a referenced schema. In the product-search response, the outer “list of products” shape is inline with <code>type: array</code>; <code>items</code> points to <code>ProductSummary</code>. This reuses the item shape while keeping the fact that the operation returns a list visible beside the operation. An empty list remains a valid array unless the schema limits its size; add <code>minItems</code> if at least one item is required. A nested property such as <code>Product.supplier</code> can likewise point to a <code>SupplierSummary</code> component instead of repeating an inline object.

References reduce copying and the risk that identical-looking copies will be edited differently, but a shared change can also affect many locations. Choose a boundary by asking “is this the same concept in these operations?” before asking “does this save YAML?”

## 19. Composition has logic; <code>allOf</code> does not overwrite fields

JSON Schema <code>allOf</code> means an instance must be valid against every subschema. It is not a “later schema overwrites earlier fields” merge operation like some configuration formats. A document can use it to place shared fields alongside an extension, but validate the combined schema under the selected dialect.

<code>oneOf</code> requires an instance to match exactly one branch; <code>anyOf</code> allows it to match one or more. If a response has several shapes, a clear discriminator helps a consumer choose a branch. A list of schemas without an explanation of how to distinguish them is hard to use.

Composition reduces repetition but has a cost: tools may render it poorly, validation errors may be hard to locate, and constraints become harder to follow across layers. An inline schema that is small and used once is often clearer. A named structure with stable repeated use is often clearer as a component.

At the end of p457, the book makes a practical point: if we nest many layers of <code>allOf</code> only to eliminate every repeated line, the document may become harder to read and generate code from. A little duplication can be easier to maintain than an over-optimized structure. Keywords such as <code>anyOf</code> and <code>oneOf</code> add expressive power but can also make schemas more complex; try them with the project's actual validator, renderer, and generator before standardizing a pattern.

One Chapter 17 example builds a complete schema from an existing summary schema. Instead of copying the fields from <code>ProductSummary</code>, <code>Product</code> references it and declares the remaining data:

~~~yaml
components:
  schemas:
    ProductSummary:
      type: object
      required: [productReference, name]
      properties:
        productReference:
          type: string
        name:
          type: string
    Product:
      allOf:
        - $ref: '#/components/schemas/ProductSummary'
        - type: object
          required: [dateAdded]
          properties:
            dateAdded:
              type: string
              format: date-time
            description:
              type: string
~~~

Read <code>Product</code> as the intersection of two conditions: an instance must validate against <code>ProductSummary</code> and against the remaining inline schema. A change to a shared field therefore does not require editing copies in several places. But this is not inheritance or override behavior: if the branches impose conflicting constraints, the combined schema may accept no instance at all. Before adopting the pattern, check required fields, object constraints, and how the tool renders the result.

## 20. <code>readOnly</code>, <code>writeOnly</code>, and read-write models

A resource may have fields that appear only in responses, such as <code>id</code> or <code>createdAt</code>; <code>readOnly</code> describes that direction. A field supplied only by clients, such as a password at registration, may be marked <code>writeOnly</code>. These properties help tools understand a model, but do not replace authorization, secret handling, or validation logic.

A shared schema can reduce repetition when consumers really send back a full representation. But if a request is a create command and the response is a resource with server-managed state, separate schemas often express the contract more accurately. Before using a flag to “hide” a field, check the generated code and validator; do not assume every tool will omit it exactly as the server needs.

For example, the server creates <code>id</code>, while the consumer supplies <code>code</code> when creating or replacing a product:

~~~yaml
Product:
  type: object
  properties:
    id:
      type: string
      readOnly: true
    code:
      type: string
      writeOnly: true
    name:
      type: string
~~~

The intent is for <code>id</code> to belong to responses and <code>code</code> to requests. When the input and output differ by only a few fields, one model lets a client read a resource and send it back in a PUT after changing the parts it is allowed to change; <code>readOnly</code>/<code>writeOnly</code> mark fields with those directions. But these are schema metadata, not a security barrier or code that filters fields automatically. OAS 3.0 says required read-only fields take effect in responses and required write-only fields in requests. OAS 3.2 describes these as annotations and allows validators to consider the read/write direction; in particular, a server can ignore a read-only field in a PUT rather than require clients to remove it from the representation. Pin the OAS version and validator, then check the actual generator and server behavior. If input and output differ substantially, separate schemas are usually clearer than one model with many exceptions.

## 21. Reuse parameters, request bodies, responses, and headers

<code>components.parameters</code> is useful for parameters with the same name, location, serialization, and meaning. A path-level parameter applies to all operations under that path; a component parameter is useful when several paths share one definition.

Parameters placed on a Path Item apply only to operations under that exact path. They are not a place to declare one parameter that automatically applies to every path in an API; if every endpoint needs a version header, we still have to reference a shared parameter from the relevant paths or operations. An operation-level parameter can add to or override a same-name/same-location path parameter, but cannot remove an inherited parameter. This helps avoid accidentally omitting a shared condition from one method.

~~~yaml
components:
  parameters:
    ApiVersion:
      name: Version
      in: header
      required: true
      schema:
        type: string
        const: "2"
paths:
  /products/{productId}:
    parameters:
      - $ref: '#/components/parameters/ApiVersion'
    get: {responses: {"200": {description: Product returned}}}
    put: {responses: {"204": {description: Product replaced}}}
~~~

If every path needs the same header, the component keeps each declaration on the same schema, but it still has to be attached to the relevant paths. <code>const</code> describes the value the contract accepts; the server and validator must actually enforce it.

<code>components.requestBodies</code> and <code>components.responses</code> can standardize reused bodies or responses. <code>components.headers</code> describes repeated headers. Each operation still declares its status code under <code>responses</code>; a reusable response component describes a Response Object and does not replace the operation's status.

A group of query parameters can also be modeled as one object parameter instead of declaring <code>next</code> and <code>limit</code> separately at each endpoint:

~~~yaml
components:
  parameters:
    Pagination:
      name: pagination
      in: query
      description: Cursor and page-size group; pagination is not a query-string key.
      style: form
      explode: true
      schema:
        type: object
        properties:
          next:
            type: string
            description: Cursor for the next page
          limit:
            type: integer
            description: Maximum number of items in the page
paths:
  /products:
    get:
      parameters:
        - $ref: '#/components/parameters/Pagination'
      responses:
        "200": {description: Product page returned}
~~~

With <code>form</code> serialization and <code>explode: true</code>, the properties are sent as separate query parameters such as <code>?next=cursor123&amp;limit=10</code>; <code>pagination</code> is a name in the description, not a key wrapping the object. This groups related parameters behind one reference, but few tools display it clearly and not every API can use the same pagination style. Check the URL the client actually generates.

A shared request body belongs in <code>components.requestBodies</code>, and each operation references that component. For example, POST to create a product and PUT to replace it can share one Product request body. A description on the PUT reference can explain that consumers may send the full representation returned by GET and that fields outside the update are ignored under this contract. The description clarifies intent; the handler still has to implement the rule.

~~~yaml
components:
  requestBodies:
    ProductCreateOrReplace:
      description: Product information
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Product'
paths:
  /products:
    post:
      requestBody:
        $ref: '#/components/requestBodies/ProductCreateOrReplace'
  /products/{productId}:
    put:
      requestBody:
        description: Accept the full Product representation from GET; ignore fields outside the update.
        $ref: '#/components/requestBodies/ProductCreateOrReplace'
~~~

A reusable response header has its own component identifier, but the actual HTTP header name still appears at the operation. For example, a <code>ResourceLocation</code> component can be attached under the <code>Location</code> header on a 201 response. Do not place request headers under <code>components.headers</code>; a request header is a parameter with <code>in: header</code>, reusable under <code>components.parameters</code>. For response headers, the key under <code>headers</code> must be the real header name, not the component identifier.

A reusable response can reference a schema, a header, or another shared response. The HTTP status remains the operation's key, such as <code>responses.404</code>; the reusable response does not carry a status of its own. Combining a shared <code>ResourceNotFound</code> with a contextual <code>ProductNotFound</code> lets us reuse an error body while saying which resource was missing. Do this only when the status, body, and headers are truly compatible across operations.

Chapter 17 illustrates a shared OpenAPI library for a reusable <code>404</code> response and standard pagination parameters, so documents do not have to copy the same structures repeatedly. Share them only when the APIs mean the same thing: a common error response can reuse its status and body, while each operation should still describe the specific condition that produces it. Consistent pagination parameter names, types, serialization, and meaning also save consumers from learning a new convention at every endpoint.

A shared error needs to retain useful details. If every error is forced into a vague schema, a consumer cannot tell whether to fix the request, sign in again, or retry later. This connects to [API error models](/en/notes/go/api-errors-and-problem-details/): a shared component should retain one meaning, and each operation should state when that error can occur.

For security errors, the contract needs to distinguish the situation: a missing, expired, or invalid token commonly produces <code>401</code>; a valid token with a missing scope or a user without permission may produce <code>403</code>. If revealing that a resource exists is a risk, <code>404</code> can conceal that information. Figure 12.14 shows that the response description for <code>GET /accounts/{accountId}</code> should explain conditions implementers need to handle: 401 for a missing, expired, or wrong-type access token; 403 when the consumer lacks a scope or the user is an advisor not assigned to the account; 404 when the account does not exist or the caller is not allowed to know it exists. These descriptions guide implementers; they are not messages sent verbatim to callers. Writing only “Forbidden” is too vague and can lead to an implementation that handles the wrong condition.

A <code>500</code> response should use generic content and avoid revealing server names, IP addresses, database details, internal error codes, or stack traces. Figure 12.13 contrasts a PostgreSQL error that exposes an internal IP with a safer <code>application/problem+json</code> response. Its <code>instance</code> can be a relative URI such as <code>/unexpected-errors/12345</code> to identify one occurrence and connect it to logs; it does not need to be a public endpoint containing the error details. RFC 9457 also treats Problem Details as an error interface for clients, not an implementation-debugging tool; review <code>detail</code> especially carefully for system or privacy leaks.

An error-response schema makes the contract more precise. In Figure 12.15, the <code>UnexpectedError</code> schema uses <code>const</code> to fix status, type, and title; <code>pattern</code> constrains the shape of <code>detail</code> and <code>instance</code>, while <code>example</code> and <code>description</code> help implementers understand the regular expression and URI. Each operation references the schema with <code>$ref</code> under its 500 response so the same contract can be reused.

Here is a stricter version of that idea, with <code>required</code> and <code>additionalProperties: false</code> added to require the fields and reject unexpected ones. The figure does not declare those two constraints; a team must choose and document them when its contract needs them:

~~~yaml
paths:
  /accounts/{accountId}:
    get:
      responses:
        "500":
          description: Unexpected server error
          content:
            application/problem+json:
              schema:
                $ref: '#/components/schemas/UnexpectedError'
components:
  schemas:
    UnexpectedError:
      type: object
      required: [status, type, title, detail, instance]
      additionalProperties: false
      properties:
        status:
          type: integer
          const: 500
        type:
          type: string
          const: https://api.example.com/unexpected-error
        title:
          type: string
          const: An unexpected error occurred
        detail:
          type: string
          pattern: '^An unexpected error occurred \(reference [0-9]+\)$'
          example: An unexpected error occurred (reference 12345)
        instance:
          type: string
          description: Relative URI identifying this occurrence for support lookup.
          pattern: '^/unexpected-errors/[0-9]+$'
          example: /unexpected-errors/12345
~~~

JSON Schema defines <code>const</code> as the only accepted value; a <code>pattern</code> expression is not implicitly anchored, so <code>^</code> and <code>$</code> constrain the entire string. A schema only describes an allowed response; it does not make the server comply. We still need to compare real responses with the contract and ensure every error path uses a safe mapper. Whether extra fields are rejected must also match the pinned specification version and toolchain support.

## 22. Split components into files only with a reason and a plan

An OpenAPI library can contain <code>info</code> and <code>components</code> without declaring actual API operations. Chapter 17 puts shared error schemas, a pagination parameter, a response header, and a response in a <code>shared-components.yaml</code> file with no <code>paths</code> or webhooks. The library still needs to be a valid OpenAPI document that can be edited and checked independently. Its <code>info.version</code> versions the library; it does not change the version of an API that uses it. A standalone JSON Schema file can also be validated independently if it declares the right dialect.

An external reference resolves from the referencing document's location or its configured base URI. Moving a directory, URL, or filename can therefore break a <code>$ref</code> even when the schema itself has not changed. Some tools do not support split files end to end; a bundler can combine them, but check its output using the project's pinned toolchain.

A reference value contains a URI to the file and, when needed, a JSON Pointer to the component inside it:

```yaml
parameters:
  - $ref: ./shared-components.yaml#/components/parameters/Pagination
```

The <code>./shared-components.yaml</code> part locates the library; the fragment after <code>#</code> selects the parameter. A relative reference is not resolved from the terminal directory where a command runs. It uses a base URI determined by the applicable OpenAPI and schema-dialect rules. Moving a file can change its target URI; <code>$self</code> or <code>$id</code> can also affect a schema's base. Keep files at predictable locations, pin library versions, and confirm that the validator, bundler, and editor resolve a reference consistently. [OpenAPI 3.2.1 explains how the base URI is established](https://spec.openapis.org/oas/v3.2.1.html#establishing-the-base-uri).

A standalone JSON Schema can be referenced at the file root, such as <code>./schemas/error.json</code>, instead of at a component inside an OpenAPI document. The file must be a valid JSON Schema document in a dialect its consumers understand. The book recommends JSON files because many OpenAPI editors do not handle standalone JSON Schema files well; this is a tooling-compatibility note, not a rule that JSON Schema can only be written as JSON. YAML can work when the entire toolchain supports it, but a partial library file containing a few disconnected fields cannot be validated independently.

A component library helps keep several APIs consistent, but a breaking library change can affect every API that uses it. Version the library, review its impact graph, and pin the dependency. “Shared” increases the reach of a change; it does not remove that impact. The book notes that in OpenAPI 3.1, security schemes are connected by name in the Security Requirement rather than through the same <code>$ref</code> pattern as schemas or responses. OpenAPI 3.2.1 now allows a security scheme to be declared with a Reference Object and a Security Requirement may refer by name or URI. When upgrading, check tool support and reference-resolution rules before changing the library. This is one part of the book's guidance that depends on the specification version.

## 23. Put the specification in the development workflow without confusing tool roles

OpenAPI can feed several different steps:

- an editor helps authors check syntax;
- a validator checks the document against its selected version;
- a linter checks organizational conventions;
- a renderer creates documentation for readers;
- a mock lets consumers try a flow before the server is ready;
- a generator creates a client, server boilerplate, or types;
- tests compare real requests and responses with the contract.

Each tool answers a different question. A linter can reject an operation without an <code>operationId</code>, but cannot know whether the API meets a user's needs. A mock may use examples but does not perform real side effects. A code generator emits types from a schema but does not ensure every runtime response satisfies that schema.

Pin the OAS version, dialect, validator, linter, generator, plugins, and configuration. A command that uses <code>latest</code> can change its output between builds. If using remote <code>$ref</code>s, consider supply-chain and reproducibility risks; vendoring or checking a bundled input helps ensure the build uses the same sources.

When choosing an editor, prefer one that shows both the source and rendered documentation, checks syntax while you edit, and supports the exact OAS version used by the project. A GUI can help reviewers who do not want to read all the YAML; a side-by-side view lets them compare the structure with what an API consumer will see. Still, attractive rendering does not prove that the schema is correct, the API is easy to use, or the server follows the contract. Editor names and support levels in the book reflect its publication period; check the current release and try a representative project document before adopting one.

### Turn OpenAPI guidance into rules a team can apply

A useful rule should say **which library to use**, **where it belongs**, **when to use it**, and **why**. For example, a team might require every API to use a versioned shared component for pagination parameters; when referencing a resource-ID schema, it might prefer a deep reference to the canonical schema over many tiny schemas that merely wrap one field. This helps APIs share a definition, but only when the file can be found, the component remains compatible, and authors understand when the rule applies.

A linter can check facts visible in the document, such as whether a reference is in the right location, a component exists, or operations use consistent parameter names. A useful diagnostic points to the problem and suggests a correction; an exception should explain why the team chose to deviate. A linter cannot decide whether an API meets a user's needs or whether a shared schema erases a real distinction between two resources. Those decisions still need design review. The broader governance process for creating and evolving guidelines is covered in [Guidelines, linting, and design reviews](/en/notes/go/api-guidelines-linting-and-design-reviews/); this section focuses on rules tied to OpenAPI.

## 24. In Go, a generated DTO is not a domain model

Code generated from OpenAPI can reduce repetitive transport structs, router signatures, or client interfaces. It is still code for the HTTP boundary. In a handler, decode the request and check protocol-level conditions, then map the data into a service or use-case input.

A service or use case verifies business rules such as whether the product is sellable, the customer may order it, the price is current, and inventory is sufficient. Models carried over the network hold data and necessary tags; do not put status transitions or business validation on the DTO. If a generator creates a server wrapper, read its actual code to see whether it performs runtime schema validation or only parses JSON.

Generated code is output from a versioned, configured tool. Review the diff after changing a specification or generator; do not edit generated files and expect that change to survive the next generation. Protect behavior with meaningful tests: a handler rejects an invalid request contract, a service rejects a business condition, and a response does not expose internal fields.

## 25. Four layers of checks reveal four kinds of drift

Suppose the schema says <code>quantity</code> has <code>minimum: 1</code>, while the server accepts <code>0</code>. An OpenAPI parser may accept the document. A JSON Schema validator may reject a payload with quantity zero. But if the server does not call that validator and has no service check, it may still process the request.

Use checks that match each question:

| Layer | Question | Example finding |
| --- | --- | --- |
| Parse/validate OpenAPI | Is the document structurally valid for its version and references? | Missing path parameter, broken <code>$ref</code>, field in the wrong place |
| Validate instance/example | Does a payload satisfy the schema? | Quantity zero, missing <code>customerId</code>, invalid date format |
| Contract/integration test | Does the running server accept and return the promised representation? | Server returns <code>200</code> instead of <code>201</code>, or omits a promised field |
| Business test | Does the action respect domain state and rules? | An order is accepted when stock is unavailable |

A diff tool can also flag compatibility changes, but a diff does not know which behavior a consumer relies on. Human review is still needed for semantics, rollout, and client impact.

## 26. Follow an order contract from request to response

The shortened document below combines two operations and reusable schemas. It illustrates an OpenAPI 3.2.1 document with the dialect URI published at review time; before using it in a project, confirm that the toolchain supports this version.

```yaml
openapi: 3.2.1
jsonSchemaDialect: 'https://spec.openapis.org/oas/3.2/dialect/2026-02-26'
info:
  title: Order API
  version: 1.4.0
paths:
  /orders:
    post:
      operationId: createOrder
      summary: Create an order
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateOrderRequest'
            examples:
              twoItems:
                summary: An order with two products
                dataValue:
                  customerId: cus_82
                  items:
                    - productId: book-17
                      quantity: 2
                    - productId: pen-4
                      quantity: 1
      responses:
        "201":
          description: Order created
          headers:
            Location:
              description: URI of the created order
              required: true
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        "400":
          description: The request violates the documented input constraints
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ApiProblem'
  /orders/{orderId}:
    parameters:
      - $ref: '#/components/parameters/OrderId'
    get:
      operationId: getOrder
      summary: Read an order
      responses:
        "200":
          description: The order exists
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        "404":
          $ref: '#/components/responses/OrderNotFound'
components:
  parameters:
    OrderId:
      name: orderId
      in: path
      required: true
      schema:
        type: string
        minLength: 1
  schemas:
    CreateOrderRequest:
      type: object
      required: [customerId, items]
      properties:
        customerId:
          type: string
          minLength: 1
        items:
          type: array
          minItems: 1
          items:
            $ref: '#/components/schemas/OrderLine'
    OrderLine:
      type: object
      required: [productId, quantity]
      properties:
        productId:
          type: string
          minLength: 1
        quantity:
          type: integer
          minimum: 1
    Order:
      type: object
      required: [id, customerId, items, status]
      properties:
        id:
          type: string
        customerId:
          type: string
        items:
          type: array
          items:
            $ref: '#/components/schemas/OrderLine'
        status:
          type: string
          enum: [pending, paid, fulfilled, cancelled]
    ApiProblem:
      type: object
      required: [code, message]
      properties:
        code:
          type: string
        message:
          type: string
  responses:
    OrderNotFound:
      description: No order exists for this identifier
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/ApiProblem'
```

The request body is required, and its object requires both <code>customerId</code> and <code>items</code>. Each item requires a product and a positive integer quantity. The example meets those constraints. The <code>201</code> response describes the created resource and a required <code>Location</code> header; the GET response reuses the resource schema, while <code>404</code> references a shared response.

This document states the shape and protocol expectations. It does not prove that the order service recalculates product prices, checks authorization, or verifies inventory. Those checks belong in the application, and tests need to exercise handler/service behavior.

## 27. Compare the contract with the server after changing one condition

For the sample request with <code>quantity: 2</code>, the schema accepts the payload and the server can process it. Now change one condition: the client sends <code>quantity: 0</code>.

If the schema keeps <code>minimum: 1</code> but the handler only calls <code>json.Decoder.Decode</code>, a schema validator rejects the instance while the decoder does not apply JSON Schema constraints by itself. The server may create an order line with quantity zero. This is a gap between the description and runtime.

There are two ways to fix it, depending on the intended contract:

- If zero is always invalid, check the constraint at the request boundary or in the service, return the documented contract error, and add an integration test through the handler.
- If the system treats zero as a command to remove a line, represent that action clearly in the API; do not silently loosen <code>minimum</code> and leave consumers to guess the meaning.

In either case, validating the OpenAPI file is not enough. Send the invalid payload through the server's actual code path and check both the HTTP result and business state.

## 28. Review an OpenAPI document before sharing it

Before giving a document to consumers or a generator, follow an operation end to end:

1. Which capability is the user trying to complete? Does the operation and URL help them do it?
2. Do parameters, body, media type, status, headers, and response describe the right HTTP contract?
3. Is every path parameter declared, correctly named, and required?
4. Do <code>required</code>, <code>null</code>, defaults, formats, enums, and examples agree?
5. Do request and response models accidentally let a client set server-owned fields?
6. Does each <code>$ref</code> resolve under the right dialect, base URI, and toolchain?
7. Which check validates the file, examples, and running server?
8. Which consumers and APIs are affected if a shared schema or component changes?

### Five exercises: check the resource, inputs, and outputs

Exercises 6.1–6.5 apply the chapter’s rules to small API designs. The solutions in Appendix 18 explain why a definition is wrong, rather than giving YAML to copy without reasoning.

#### 6.1 — The path template and parameter must name the same thing

The exercise declares the path <code>/books/{bookReference}</code> but names its parameter <code>bookId</code>. OpenAPI matches the supplied value by the placeholder name, so these names do not line up. A path parameter is always required, so set <code>required: true</code>. Finally, <code>summary</code> and <code>parameters</code> belong to the Path Item, so they must be indented at the right level:

```yaml
paths:
  /books/{bookReference}:
    summary: A book
    parameters:
      - name: bookReference
        in: path
        required: true
        schema:
          type: string
```

You could instead rename the placeholder to <code>{bookId}</code>, as long as the parameter uses the same name. The <code>schema</code> here only illustrates the data type; a real contract should constrain it to the identifier format the API accepts.

#### 6.2 — Include both the course and instructor in the identifier

The exercise asks for one course taught by one specific instructor. Two path parameters express both parts of that identity:

```yaml
paths:
  /instructors/{instructorId}/courses/{courseId}:
    parameters:
      - name: instructorId
        in: path
        required: true
        schema: { type: string }
      - name: courseId
        in: path
        required: true
        schema: { type: string }
```

With only <code>/courses/{courseId}</code>, the path identifies a course. That may be appropriate when the course ID alone identifies the intended resource, but this exercise asks the path to place the course in the instructor’s context.

#### 6.3 — Use the path to select a trail and the query to filter segments

Use <code>GET</code> to retrieve a trail’s list of segments. The trail identifies the resource, so it belongs in the path; difficulty only narrows the result set, so it belongs in an optional query parameter:

```yaml
paths:
  /trails/{trailId}/segments:
    get:
      summary: List segments of a trail
      parameters:
        - name: trailId
          in: path
          required: true
          schema: { type: string }
        - name: difficulty
          in: query
          schema:
            type: string
```

When a consumer omits <code>difficulty</code>, the operation returns all segments according to the API’s default behavior. When the parameter is present, the server filters the list. The query does not change the trail or identify a segment; it selects which results to view.

#### 6.4 — A successful response also needs a complete representation

Listing 6.14 is missing three things: the <code>hotelId</code> path parameter, a quoted YAML status key <code>"200"</code>, and the response body’s media type. A minimal fix is:

```yaml
paths:
  /hotels/{hotelId}:
    parameters:
      - name: hotelId
        in: path
        required: true
        schema: { type: string }
    get:
      summary: Get hotel details
      responses:
        "200":
          description: Hotel details successfully retrieved
          content:
            application/json:
              schema: {}
```

<code>schema: {}</code> is an unconstrained placeholder. A real API should replace it with the hotel schema so consumers know which fields the response contains. Saying that the operation succeeded does not explain how the body is encoded; <code>content</code> and its media type do.

#### 6.5 — Creating a destination needs a request and a created result

A new destination belongs to a travel package, so the path takes <code>packageId</code>. The client sends destination data in the request body; the server returns <code>201 Created</code>, a <code>Location</code> header pointing to the new resource, and the destination representation in the body:

```yaml
paths:
  /packages/{packageId}/destinations:
    parameters:
      - name: packageId
        in: path
        required: true
        schema: { type: string }
    post:
      summary: Add a new destination to a travel package
      requestBody:
        content:
          application/json:
            schema: {}
      responses:
        "201":
          description: Destination added to the travel package
          headers:
            Location:
              description: URI of the added destination
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema: {}
```

The two empty schemas only mark where the data belongs; they are not domain models. Replace the request schema with fields the caller may provide and the response schema with the created destination, usually including an identifier assigned by the server. If the operation cannot proceed without a body, declare <code>required: true</code>; do not make readers guess. Do not let the client set fields that only the server should decide.

**Transfer question:** If the specification requires <code>quantity &gt;= 1</code> but the server accepts <code>0</code>, which check detects it?

**Answer:** A schema validator detects the invalid instance when it validates that payload; it does not guarantee that the server invokes a validator. A contract/integration test must send <code>quantity: 0</code> through the running handler to confirm that the server rejects it. A separate business test confirms that the service does not create or update an order with a meaningless quantity. These checks answer different questions.

### Chapter 7: connect schemas to operations and reuse them deliberately

The next three exercises follow the same sequence: identify the data shape, decide which properties are required, and connect the schema to an operation with <code>$ref</code>. The schemas below explain the solutions. They follow the book's structure; any added constraint or adjustment to an HTTP response is called out.

#### 7.1 — A 36 × 36 screen is a nested array, not a flat object

Each screen has an <code>id</code> and a pixel matrix. The matrix has 36 rows, and each row has 36 pixels. Each pixel has an RGB array, an on/off flag, and optional brightness. Separate <code>Screen</code>, <code>Pixels</code>, and <code>Pixel</code> schemas let us read each layer of the shape:

~~~yaml
components:
  schemas:
    Screen:
      type: object
      required: [id, pixels]
      properties:
        id:
          type: string
        pixels:
          $ref: '#/components/schemas/Pixels'

    Pixels:
      type: array
      minItems: 36
      maxItems: 36
      items:
        type: array
        minItems: 36
        maxItems: 36
        items:
          $ref: '#/components/schemas/Pixel'

    Pixel:
      type: object
      required: [rgb, on]
      properties:
        rgb:
          type: array
          minItems: 3
          maxItems: 3
          items:
            type: integer
            minimum: 0
            maximum: 255
        brightness:
          type: number
          minimum: 0
          maximum: 1
        on:
          type: boolean
~~~

We set <code>minItems</code> and <code>maxItems</code> on both the outer array and each row. If we constrain only one level, the other can still have any length. The RGB array also needs exactly three integers. The exercise gives an RGB example and a brightness range, while the appendix solution does not constrain RGB length or values. The 0–255 range here is a reasonable contract decision for each color channel; if the device uses another scale, set the bounds to match its actual representation. Brightness from 0 to 1 includes both endpoints.

Only <code>rgb</code> and <code>on</code> appear in <code>Pixel.required</code>, so a pixel may omit <code>brightness</code>. The example <code>{"rgb":[10,23,45],"on":true}</code> is valid; omitting <code>on</code> is not. A parent object does not make a child's properties required: <code>Screen</code> requires <code>pixels</code>, while Pixel has its own required list.

#### 7.2 — Album search combines a path, query, array, and nested object

The sample request is <code>GET /artists/pink-floyd/albums?releaseYear=1969</code>. The artist is in the path because it identifies the album collection being viewed; the release year narrows that collection, so it is a query parameter. The <code>200</code> response is an array of albums. Each album contains a nested artist summary:

~~~yaml
paths:
  /artists/{artistId}/albums:
    get:
      summary: Search an artist's albums
      parameters:
        - name: artistId
          in: path
          required: true
          schema:
            type: string
        - name: releaseYear
          in: query
          required: false
          schema:
            type: integer
      responses:
        "200":
          description: Albums found
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/AlbumSummary'

components:
  schemas:
    AlbumSummary:
      type: object
      required: [id, name, mainArtist, releaseYear]
      properties:
        id:
          type: string
        name:
          type: string
        mainArtist:
          $ref: '#/components/schemas/ArtistSummary'
        releaseYear:
          type: integer
        comment:
          type: string

    ArtistSummary:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
        name:
          type: string
~~~

The path parameter must be present; the <code>releaseYear</code> query parameter is optional. In the sample response, the <code>More</code> album has a <code>comment</code>, while <code>Ummagumma</code> does not. Therefore, <code>comment</code> is declared in <code>properties</code> but omitted from <code>required</code>. “May be absent” does not mean “may be <code>null</code>”: this schema rejects null unless we add the null type explicitly.

Because the response is an array, each item follows <code>AlbumSummary</code>; an artist with no matching albums can return <code>[]</code>. <code>mainArtist</code> could also be an inline object, as the appendix notes. The <code>ArtistSummary</code> component is useful when the same artist summary is used in several places or needs a stable name for references; if it appears once and stays small, an inline schema may be easier to read.

#### 7.3 — A job offer has a complete resource and a separate write model

The sample payload has <code>reference</code>, <code>created</code>, <code>title</code>, and <code>description</code>. The system manages the first two; the caller sends only title and description. We keep the complete resource for responses and accept only the consumer-owned fields in create or replace requests:

~~~yaml
components:
  schemas:
    JobOffer:
      type: object
      required: [reference, created, title, description]
      properties:
        reference:
          type: string
        created:
          type: string
          format: date
        title:
          type: string
        description:
          type: string

    JobOfferCreateOrReplace:
      type: object
      required: [title, description]
      properties:
        title:
          type: string
        description:
          type: string

paths:
  /job-offers:
    post:
      summary: Create a job offer
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/JobOfferCreateOrReplace'
      responses:
        "201":
          description: Job offer created
          headers:
            Location:
              description: URI of the new job offer
              schema:
                type: string
                format: uri-reference
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/JobOffer'

  /job-offers/{jobOfferReference}:
    parameters:
      - name: jobOfferReference
        in: path
        required: true
        schema:
          type: string
    put:
      summary: Replace a job offer
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/JobOfferCreateOrReplace'
      responses:
        "200":
          description: Job offer replaced
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/JobOffer'
~~~

Both requests use the same write schema, so the caller cannot set <code>reference</code> or <code>created</code>. For PUT, the path parameter identifies the resource; the body resends the complete set of fields that the API allows the caller to replace. Since <code>title</code> and <code>description</code> are required, omitting either makes the request invalid under this contract. If the API needs partial updates, design PATCH with explicit absent/null rules instead of silently weakening the PUT body.

The book's appendix also assigns <code>201</code> to PUT. That status is correct when PUT creates a target resource that did not exist. For a successful replacement of an existing resource, RFC 9110 specifies <code>200</code> when a representation is returned or <code>204</code> when there is no response body. This example uses <code>200</code>; if the API supports upsert, document the creation branch with <code>201</code> separately. A POST that creates a resource can include <code>Location</code> to identify the new resource.

**Transfer question:** If a pixel omits <code>brightness</code> but includes <code>rgb</code> and <code>on</code>, does the schema accept it? What if its RGB array has only two numbers?

**Answer:** The pixel is valid because brightness is optional. The two-value RGB array is rejected because the schema requires exactly three elements. The 0–255 range for each channel is an added contract decision; the book's solution only illustrates array/integer types, so verify that range against the device's real format before adopting it.

### Four Chapter 17 exercises: reuse without changing meaning

The book presents small OpenAPI documents to optimize and points readers to Appendix 18. This note explains the choices in answers 17.1–17.3 and distinguishes its further recommendations. The goal is not to turn every repeated line into a component; extract only pieces that truly mean the same thing.

#### 17.1 — Reuse only responses that mean the same thing

Listing 17.21 defines <code>GET /authors</code> and <code>GET /books</code>, repeating <code>401</code> and <code>500</code> error responses in each operation. Their successful <code>200</code> responses differ: one contains authors and the other books. They should not become one response just because the status codes match.

Even the listing's error descriptions differ: “Unauthorized” versus “Invalid token,” and “Server error” versus “Unexpected error.” If the bodies, headers, and guarantees are truly the same, a shared component can carry a general description; if each operation needs its own context, keep the responses separate or add a local description at the reference where the OAS version and tools support it. Do not remove information consumers need just to reduce line count.

Define <code>Unauthorized</code> and <code>UnexpectedError</code> under <code>components.responses</code>; the following snippet only shows how operations use them. Keep the content of each successful response separate:

```yaml
paths:
  /authors:
    get:
      responses:
        "200":
          description: Found authors
          # Keep the authors-list schema specific to this response.
        "401":
          $ref: '#/components/responses/Unauthorized'
        "500":
          $ref: '#/components/responses/UnexpectedError'
  /books:
    get:
      responses:
        "200":
          description: Found books
          # Keep the books-list schema specific to this response.
        "401":
          $ref: '#/components/responses/Unauthorized'
        "500":
          $ref: '#/components/responses/UnexpectedError'
```

If the bodies for both error cases also match, those can live in the shared responses. Reuse a <code>200</code> response only when its representation and description truly match; a repeated status code alone does not prove that two outcomes have the same meaning.

#### 17.2 — Put the shared parameter at the path level

In Listing 17.22, both <code>GET</code> and <code>DELETE</code> on <code>/authors/{authorId}</code> receive the same <code>authorId</code> parameter. Put it on the Path Item so it applies to every operation under that path, then move its definition to a library if other paths also need it:

This example assumes <code>AuthorId</code> has been declared under <code>components.parameters</code>:

```yaml
paths:
  /authors/{authorId}:
    parameters:
      - $ref: '#/components/parameters/AuthorId'
    get:
      responses:
        "200":
          description: An author
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: string }
    delete:
      responses:
        "204":
          description: Author deleted.
```

The reusable parameter must keep <code>name: authorId</code>, <code>in: path</code>, <code>required: true</code>, and the ID schema. <code>GET</code> still returns a representation; a <code>204</code> response to <code>DELETE</code> has no body. Do not place a path-specific parameter in a fictitious global list: OpenAPI has no global parameter declaration that automatically applies to every endpoint.

#### 17.3 — Separate the write model from the returned model

Listing 17.23 creates an author with <code>POST /authors</code>. The request contains a <code>name</code> field; the <code>201</code> response contains both the server-assigned <code>id</code> and the <code>name</code>. Put the two shapes under <code>components.schemas</code>:

```yaml
components:
  schemas:
    CreateAuthorRequest:
      type: object
      properties:
        name:
          type: string
    Author:
      type: object
      properties:
        id:
          type: string
          readOnly: true
        name:
          type: string
```

The operation references <code>CreateAuthorRequest</code> from <code>requestBody</code> and <code>Author</code> from its <code>201</code> response. This separation makes ownership clear: the consumer supplies a name; the server chooses the identifier. <code>readOnly</code> is directional metadata whose handling depends on the OAS version and tooling, so it does not replace a runtime check that rejects a client-supplied <code>id</code>.

#### 17.4 — Use <code>allOf</code> when an author extends a summary

Listing 17.24 defines <code>AuthorSummary</code> with <code>id</code> and <code>name</code>, while <code>Author</code> adds a <code>genres</code> array. The relationship can be expressed as the intersection of two schemas:

```yaml
components:
  schemas:
    AuthorSummary:
      type: object
      properties:
        id: { type: string }
        name: { type: string }
    Author:
      allOf:
        - $ref: '#/components/schemas/AuthorSummary'
        - type: object
          properties:
            id:
              type: string
              readOnly: true
            genres:
              type: array
              items: { type: string }
```

<code>allOf</code> means an instance must satisfy both subschemas. It does not overwrite the summary's <code>id</code>; here, both schemas still describe a string ID, while <code>readOnly</code> adds a directional annotation. The listing does not say which fields are required, so this example does not add <code>required</code>; a real API must decide that from its contract. If branches impose conflicting constraints, their intersection may accept no instance. If composition makes a schema hard to read or difficult for generators, some intentional duplication can be better than an over-abstracted structure.

**Transfer question:** If two APIs use the same response component, can we change the shared error schema to add arbitrary fields?

**Answer:** Only after checking every dependent API and consumer contract. A shared component creates one place to edit but also widens the impact of that change. If a new field makes an older client fail to parse, version the component or create a new one; a linter and diff can flag the change, while compatibility still needs human review.

## 29. An API description is different from a catalog that helps people find APIs

An API often needs several document types and discovery paths. They are related, but each answers a different question:

- An **interface description** explains which operations a client can call, where input goes, which responses it can receive, and which rules apply. OpenAPI fits HTTP APIs; AsyncAPI describes message-driven APIs; Protobuf can describe RPC services and messages; GraphQL SDL, OData, and WSDL describe other interface styles. CloudEvents solves a different layer: it standardizes an event envelope and metadata, rather than describing all of a service's channels, operations, and messages as AsyncAPI does. ALPS describes a hypermedia vocabulary/profile. Choose a format for the interface being described, not merely because a tool can generate docs or code from it.
- **API metadata and catalogs** help people or programs find an API and then find related descriptions, contacts, policies, and versions. A catalog can link to OpenAPI, but it does not replace OpenAPI's detailed operation descriptions.
- A **semantic profile** explains the vocabulary and meaning of data in a representation. It does not replace an operation list or act as a catalog.
- **Links and affordances in a response** help a client that is already connected discover the next resource or action under a hypermedia contract. This is runtime discovery; it differs from a static catalog of APIs and documents.

### APIs.json is an index, not an operation description

Recipe 5.10 in the REST Cookbook treats APIs.json as API-level metadata. Its example puts a catalog at `/apis.json` at the service root and advertises it with the `service-meta` link relation. This is the example's convention, not a requirement that every API use that path. RFC 8631 uses `service-meta` for general metadata, `service-doc` for documentation primarily intended for people, and `service-desc` for a service description primarily intended for machines. A `service-desc` link can point to OpenAPI. The relation tells a client what kind of document to expect; it does not prove the document is current, complete, or consistent with the running service.

The book's catalog example shows how metadata can be grouped: root fields such as name, type, description, image, tags, creation/update dates, URL, and format version; an `apis` list; and groups named `tools`, `specifications`, `resources`, `common`, `include`, and `maintainers`. Each API can have a `humanURL`, `baseURL`, and `properties` that point to documents such as guides or OpenAPI. `common` collects shared information such as signup and authentication. The book also lists reserved property names including `Signup`, `Login`, `TermsOfService`, `InterfaceLicense`, `PrivacyPolicy`, `Security`, `StatusPage`, `Pricing`, and `Rate Limits`; an organization can add its own properties when needed. In the Recipe 5.11 health example, the author explicitly calls the `Health` property an extension to the example, not part of the APIs.json specification used in the book.

These fields can support a browsable directory, validation, or an API discovery tool. They do not turn the catalog into a schema for request and response bodies. To learn which headers an operation accepts, which status codes it can return, or what its body contains, follow a link to the relevant interface description. The book mentions automating catalog uploads and validation; this is governance around metadata, not a guarantee provided by JSON itself.

The book uses `specificationVersion: 0.14` and describes APIs.json as a format still being refined. That is a snapshot from the time of publication. As of 28 November 2026, the official APIs.json site lists stable version v0.25. Preserve the old example's structure and purpose, but check the schema version used by an implementation.

### Catalog discovery today and limits in the book's example

RFC 9727 defines the well-known path `/.well-known/api-catalog` for an API catalog. A Linkset using `application/linkset+json` is required; a server may offer other representations through content negotiation. The RFC also lists APIs.json as an alternative format that can be offered. Thus, the RFC provides a standardized origin-level discovery point. Its catalog can still link to OpenAPI or another catalog, and it does not replace a detailed interface description.

The book shows a `service-desc` link in an `OPTIONS` response and adds `Cache-Control: max-age=604800`. Do not copy that caching example: RFC 9110 §9.3.7 says `OPTIONS` responses are not cacheable. If metadata needs caching, expose it as a separate `GET` resource with an appropriate cache policy; a cache header does not make an `OPTIONS` response cacheable under HTTP semantics.

The book also mentions JSON Home as an option for publishing service links. Its standardization status has changed over time: the IETF Datatracker record for `draft-nottingham-json-home-06` is expired and archived, and it is not an RFC. An author-hosted draft appeared in 2026, but it is not an approved IETF standard either. Distinguish a useful idea or draft from a current RFC.

For a service with several interfaces, publish a suitable description for each one: an OpenAPI document for HTTP endpoints does not describe a separate event stream or GraphQL endpoint. Include only details consumers need; unnecessary implementation information can expose more of the attack surface. Also provide a process that keeps catalogs and descriptions from drifting away from the running service.

**Transfer question:** A catalog links to an OpenAPI file. Which document tells a client which headers an operation accepts, what does the catalog help with, and when does a hypermedia response help the client?

**Answer:** OpenAPI describes the operation and HTTP contract; the catalog helps a client find APIs and related documents; response links and affordances help a client already interacting with the service choose its next runtime step. A profile adds meaning to a representation's vocabulary. These four things can point to one another, but they do not answer the same question.

## 30. YAML and JSON express the same contract with different syntax

An OpenAPI document can be written as JSON or YAML. Both can represent strings, numbers, Booleans, objects, and arrays; they differ in how the structure is written. The book uses YAML because nested levels can be easier to see without reading many braces and commas, but YAML still needs a parser and clear syntax rules.

| Idea | JSON | YAML |
| --- | --- | --- |
| Object | Braces, double-quoted keys, and comma-separated pairs | Keys and values on lines; indentation represents nested objects |
| Array | Square brackets and commas | Items begin with a dash |
| String | Usually enclosed in double quotes | Quotes may be omitted when the value is unambiguous and has no special characters |
| Comment | Standard JSON has no comments | Comments can begin with <code>#</code> |

Because indentation is structural in YAML, a wrong level can make an operation or response a child of the wrong object. An unquoted scalar can also be parsed as another type when its spelling is ambiguous. Converting YAML to JSON drops comments because they are not document data. If a comment contains the reason for a decision, keep that reason in a design document or a description meaningful to consumers; do not expect it to survive conversion.

The name also has a history: OpenAPI began as the Swagger Specification and was later developed under the OpenAPI Initiative. The book's milestones—donation in 2015, OpenAPI 3.0 in 2017, and 3.1 in 2021—are historical context, not a recommendation for a project version today. The author also mentions WADL, RAML, and API Blueprint as alternatives that had been used for REST APIs; other interface styles may use their own formats, such as WSDL, GraphQL Schema, Protocol Buffers, or AsyncAPI. Declare and check the OpenAPI version and schema dialect supported by the project's toolchain.

## 31. OpenAPI describes raw files, Base64, and multipart as different representations

In OpenAPI, the media type is part of the contract. `application/pdf: {}` means the body contains PDF bytes, not a JSON object with a `content` property. A response can publish multiple representations: `application/pdf` for file contents and `application/json` for metadata. A consumer selects through `Accept`; the request body is described by the media types the operation accepts.

The syntax depends on the OAS version. The book’s examples use OpenAPI 3.1. OpenAPI 3.0 commonly describes binary files with `type: string` and `format: binary`. Starting with 3.1, `format: binary` no longer specifies content encoding; JSON Schema uses `contentMediaType` and `contentEncoding` when bytes are embedded as a string, while raw binary can use an empty schema under its media type. OpenAPI 3.2.1 states explicitly that raw binary is outside JSON Schema `type`; a PNG can be described with `image/png: {}`. Declare the actual document version and check whether generators, validators, and gateways support that dialect.

For Base64 embedded in JSON, the schema describes a string and two different facts: the media type of the original data and the encoding that turns bytes into text.

```yaml
icon:
  type: string
  contentMediaType: image/png
  contentEncoding: base64
```

`contentEncoding: base64` here is not HTTP `Content-Encoding: gzip`. HTTP `Content-Encoding` describes compression applied to the message body after representation serialization; JSON Schema `contentEncoding` says how the string encodes its bytes. If the API only accepts raw files, do not describe an additional Base64 string that would lead generators to create a client for a different wire contract.

Multipart is a request-body media type. Each root-level property corresponds to a form part; `encoding` declares the media type for a part that needs a specific format. This example sends JSON metadata and multiple PDF/PNG files under the same part name:

```yaml
openapi: 3.2.1
paths:
  /account-applications:
    post:
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [data, documents]
              properties:
                data:
                  $ref: '#/components/schemas/AccountApplicationInput'
                documents:
                  type: array
                  items: {}
            encoding:
              data:
                contentType: application/json
              documents:
                contentType: application/pdf, image/png
```

In multipart, files for one field are sent as several parts with the same `name` in `Content-Disposition`; the schema array describes that group. `encoding.contentType` states the accepted part type; the server still has to inspect received content. Do not assume the schema validates file contents, size, malware, or access rights. Those policies must be documented separately and enforced by the server.

For a raw-file API, describe request and response bodies using the allowed media types. An arbitrary file can use `application/octet-stream`; if the API only accepts PDF and PNG, list those instead of promising every type. An `application/json` metadata response can coexist with a file response, but the contract must explain how consumers distinguish the purposes and negotiate. OpenAPI tells an SDK the wire shape; it does not decide whether uploads are staged, file lifecycle, validation, body limits, or orphan cleanup.

### Check your reasoning: a file array and a metadata part

A multipart request has a `data` object and a `documents` array. If OpenAPI only declares `documents` as an array of strings without defining byte content, what different contract might a generator produce?

**Answer.** The generator might treat each item as text rather than file bytes, because `string` alone does not specify the content media type or encoding. For raw files in OAS 3.2, use a schema suitable for raw binary (for example, an empty item schema) and `encoding.documents.contentType`; for OAS 3.0, use that version’s `string`/`binary` convention. Check the document with the project’s actual toolchain and compare a real request with RFC 7578.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.3.4–14.3.5, physical PDF pp.378–381, Listings 14.1–14.4; [OpenAPI 3.0.3 — File Uploads](https://spec.openapis.org/oas/v3.0.3.html#considerations-for-file-uploads), [OpenAPI 3.1.0 — Working with Binary Data](https://spec.openapis.org/oas/v3.1.0.html#working-with-binary-data), [OpenAPI 3.2.1 — Working with Binary Data and Encoding Object](https://spec.openapis.org/oas/v3.2.1.html#working-with-binary-data), [RFC 7578](https://www.rfc-editor.org/rfc/rfc7578.html).

## 32. Describe a webhook separately from an operation in OpenAPI

A webhook is a request initiated by the provider, not a response to an open request. OpenAPI 3.1 added the top-level `webhooks` field to describe requests that a consumer may receive and choose to implement. The name under `webhooks` identifies the webhook in the document; it is not the actual callback URL. Consumers usually configure that URL in a separate step, so a key name should not be mistaken for a registered endpoint.

```yaml
openapi: 3.1.0
info:
  title: Transaction API
  version: 1.0.0
webhooks:
  transactionSettled:
    post:
      summary: Provider notifies the consumer that a transaction settled
      requestBody:
        required: true
        content:
          application/cloudevents+json:
            schema:
              type: object
              required: [specversion, id, source, type, data]
              properties:
                specversion: { type: string, const: "1.0" }
                id: { type: string }
                source: { type: string, format: uri }
                type: { type: string }
                data: { type: object }
      responses:
        "2XX":
          description: Event was accepted for durable processing
```

The `post` operation uses familiar pieces: a request body, schema, security requirement, and response. `"2XX"` is OpenAPI’s way to describe the full status-code range from 200 through 299; if 202, 204, or a particular code has a distinct meaning, it can be described separately and takes precedence over the wildcard. The response describes what the consumer should return after receiving an event; it does not require the provider to wait for the business operation to finish.

Do not confuse `webhooks` with `callbacks`. A callback is tied to an operation initiated by the client and commonly obtains its URL from runtime data in the original request. A document-level webhook describes a provider request made outside one specific operation, such as after a consumer subscribes to an event. In either case, OpenAPI describes the contract; it does not configure an endpoint, send events, verify signatures, retry, guarantee ordering, or perform redelivery. Document those behaviors and operate according to the provider’s policy. See the [webhook note](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) for event and recovery mechanisms, and the [specialist note](/en/notes/go/api-webhook-delivery-signatures-and-replay/) for signatures and delivery.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §14.6.9, physical PDF p.390, Figure 14.10: describe a webhook request and response in OpenAPI. The book’s example uses OAS 3.1; the `webhooks` structure and response wildcard were checked against [OpenAPI 3.2.1 — OpenAPI Object](https://spec.openapis.org/oas/v3.2.1.html#openapi-object), [Responses Object](https://spec.openapis.org/oas/v3.2.1.html#responses-object), and [Callback Object](https://spec.openapis.org/oas/v3.2.1.html#callback-object).

## 33. Describe operation-specific callbacks in OpenAPI

OpenAPI has two similar-looking constructs tied to different moments. `callbacks` sits inside an operation initiated by the client; it describes a request the provider may send back while handling that operation. The document-level `webhooks` map describes provider requests that can occur independently of a particular consumer API call, such as an event after the consumer subscribes. A callback fits a flow where `POST /simulations` is followed by a provider request to the consumer’s URL when the job ends; the status resource remains the place to retrieve the result.

A callback map has a logical name and a runtime expression that obtains its target from the original request or response. A minimal example:

```yaml
openapi: 3.2.1
paths:
  /simulations:
    post:
      operationId: createSimulation
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [scenarioId, callbackUrl]
              properties:
                scenarioId: { type: string }
                callbackUrl: { type: string, format: uri }
      responses:
        '202':
          description: Simulation accepted; read its status at the returned resource
      callbacks:
        simulationEnded:
          '{$request.body#/callbackUrl}':
            post:
              requestBody:
                required: true
                content:
                  application/json:
                    schema:
                      $ref: '#/components/schemas/SimulationEnded'
              responses:
                '204':
                  description: Callback notification durably accepted
components:
  schemas:
    SimulationEnded:
      type: object
      required: [simulationId, statusUrl]
      properties:
        simulationId: { type: string }
        statusUrl: { type: string, format: uri }
```

`{$request.body#/callbackUrl}` is a runtime expression: OpenAPI evaluates it from the original request’s JSON body. In the book’s example, `{webhookUrl}` is a placeholder supplied by developer-portal configuration; if the URL comes from configuration outside the request, that placeholder does not automatically become a portable OpenAPI runtime expression. Describe out-of-band configuration in clear prose or an extension, or put the URL in a request location defined by the contract.

A callback declaration describes request and response shapes only. It does not validate the URL or consumer, prevent SSRF, deliver an event exactly once, order events, retry, or guarantee arrival before a job expires. Validate a client-supplied URL against the threat model; define callback authentication, timeouts, duplicate handling, and recovery. If a notification is lost, job status and results must remain readable from the published resource. See the [API interaction styles note](/en/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/).

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.7.2–14.7.3, physical PDF pp.392–393, including the callback API, Figure 14.11, and URL configuration. The syntax was checked against [OpenAPI 3.2.1 — Callback Object](https://spec.openapis.org/oas/v3.2.1.html#callback-object) and [Runtime Expressions](https://spec.openapis.org/oas/v3.2.1.html#runtime-expressions); OpenAPI describes a contract but does not guarantee delivery.

## 34. Compare Exercises 17.1–17.4 with Appendix 18

- **17.1 — Reusable responses:** the answer puts `401` and `500` responses with the same meaning under `components.responses`, then references them from each operation. The authors and books `200` responses remain separate because their representations differ; matching status codes alone do not justify reuse.
- **17.2 — Path-level parameter:** `authorId`, shared by `GET` and `DELETE` on `/authors/{authorId}`, is declared once on the Path Item. If other paths use the same definition, move it under `components.parameters` and reference it with `$ref`.
- **17.3 — Author request/response:** the answer uses one `Author` schema with `id` marked `readOnly: true`, then references the schema from both request and response. That fits this example. If request and response differ in ownership, requiredness, or lifecycle, separate schemas may express the contract more clearly; `readOnly` does not enforce runtime validation.
- **17.4 — Reuse AuthorSummary inside Author:** the `Author` schema composes `AuthorSummary` with `allOf` and adds `genres`. The solution moves `readOnly: true` to `id` in `AuthorSummary`; because `Author` includes that schema through `allOf`, the flag also applies to the complete model. Search responses can still include the ID, while a create request does not ask the client to provide a server-managed ID.

Appendix 18, physical PDF pp.552–555 (printed pp.514–517), covers Exercises 17.1–17.4. In Exercise 17.4, `allOf` combines constraints; it is not an object merge where a later field overwrites an earlier one. `readOnly` describes the contract's data direction and may guide request/response tooling, but the server still needs appropriate validation and behavior.

## Sources

- Arnaud Lauret, *The Design of Web APIs*, 2nd ed., Chapter 6 “Describing HTTP operations with OpenAPI” (PDF pp.160–185: lifecycle, specification-first/code-first tradeoffs, editor and version selection, YAML, spreadsheet mapping, resource paths, path parameters, HTTP operations, and Exercises 6.1–6.5), Chapter 7 “Describing data with JSON Schema in OpenAPI” (PDF pp.194–209: nested/array properties, requiredness, parameter serialization, response headers, reusable operation models, mixed inline/reference schemas, the chapter summary, and Exercises 7.1–7.3, and references), Chapter 12 §§12.9.2–12.10.5 “Using scopes” and “Erroring securely” (PDF pp.331–336: Figures 12.10–12.15, status choices, safe unexpected errors, implementation-facing response descriptions, and the reusable JSON Schema error contract), Chapter 17 “Optimizing an OpenAPI document,” and Appendix 18 “Solutions to the exercises” (physical PDF pp.529–535: pp.529–530 audited in R0523 and pp.531–535 in R0531; Chapter 6–7 solutions).
- Brenda Jin, Saurabh Sahni, and Amir Shevat, *Designing Web APIs*, Chapter 5 “Design in Practice,” especially its material on describing and validating a design.
- Brenda Jin, Saurabh Sahni, and Amir Shevat, *Designing Web APIs*, Chapter 5, pp. 83–86, Tables 5-4 and 5-5: operations, inputs/outputs, scopes, resource-specific and API-wide errors, and additional specification details; pp. 91–93: mock responses for early workflow testing, the Macy's parallel frontend/API example, and beta feedback.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipes 5.9–5.10, PDF pp. 226–233: service definition documents and API metadata/catalogs. PDF p.234 begins Recipe 5.11 on health monitoring.
- [OpenAPI Specification 3.1.2 — Parameter Object](https://spec.openapis.org/oas/v3.1.2.html#parameter-object): query style/explode values and serialization.
- [OpenAPI Specification 3.2.1 — Parameter Object and Header Object](https://spec.openapis.org/oas/v3.2.1.html#parameter-object): current parameter defaults, array serialization, response-header schema and header serialization.
- [OpenAPI 3.2.1 — Path Item Object and Parameter Object](https://spec.openapis.org/oas/v3.2.1.html#path-item-object): path-level parameter scope, operation overrides, object serialization, and the default <code>form</code>/<code>explode</code> behavior.
- [OpenAPI 3.2.1 — Components Object and Responses Object](https://spec.openapis.org/oas/v3.2.1.html#components-object): reusable request bodies, parameters, response headers, and responses; status remains the operation response key.
- [OpenAPI 3.1.2 — Security Requirement Object](https://spec.openapis.org/oas/v3.1.2.html#security-requirement-object) and [OpenAPI 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): version-specific links from a security requirement to reusable security schemes.
- [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), especially the [Components Object](https://spec.openapis.org/oas/v3.2.1.html#components-object), [Reference Object](https://spec.openapis.org/oas/v3.2.1.html#reference-object), and [Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object), plus the OpenAPI Object, Parameter, Request Body, Responses, and Example Object; [OpenAPI 3.1.0 §4.8.13](https://spec.openapis.org/oas/v3.1.0.html#request-body-object), used to check the Request Body.content requirement in the book's listing.
- [JSON Schema Draft 2020-12 Core §8.2.1](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2.1), [§8.2.3](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2.3), [§9.1.1](https://json-schema.org/draft/2020-12/json-schema-core#section-9.1.1), and [§9.2](https://json-schema.org/draft/2020-12/json-schema-core#section-9.2): the basis for <code>$id</code>, external schema references, the initial base URI, and JSON Pointer fragments.
- [OpenAPI 3.2.1 — Relative References in API Description URIs](https://spec.openapis.org/oas/v3.2.1.html#relative-references-in-api-description-uris), especially [Establishing the Base URI](https://spec.openapis.org/oas/v3.2.1.html#establishing-the-base-uri) and resolving URI fragments: the basis for external references, base URIs, and fragments.
- [JSON Schema Draft 2020-12 Core §8.2](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2) and [§9.2](https://json-schema.org/draft/2020-12/json-schema-core#section-9.2): the basis for resolving <code>$ref</code>, schema resources, and base URIs.
- [OpenAPI 3.0.3 — Schema Object](https://spec.openapis.org/oas/v3.0.3.html#schema-object) and [OpenAPI 3.2.1 — Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object): version-specific `readOnly`/`writeOnly` semantics; [Reference Object](https://spec.openapis.org/oas/v3.2.1.html#reference-object): summary and description behavior at a reference site.
- [OpenAPI 3.1.0 — Schema Object](https://spec.openapis.org/oas/v3.1.0.html#schema-object): the JSON Schema dialect for Schema Objects and the processing of keywords adjacent to `$ref`.
- [JSON Schema Draft 2020-12, Core §10.2.1.1](https://json-schema.org/draft/2020-12/json-schema-core#section-10.2.1.1): `allOf` requires an instance to satisfy every subschema.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §9.3.4 and §§15.3.1, 15.3.2, and 15.3.5: PUT replacement versus creation and the 200, 201, and 204 outcomes.
- [RFC 8631 — Link Relation Types for Web Services](https://www.rfc-editor.org/rfc/rfc8631.html), `service-doc`, `service-desc`, and `service-meta`; [RFC 9727 — api-catalog](https://www.rfc-editor.org/rfc/rfc9727.html), API catalogs and `/.well-known/api-catalog`; [RFC 9110 §9.3.7](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.7), OPTIONS semantics and cacheability.
- [APIs.json](https://apisjson.org/) and its [official schema](https://apisjson.org/schema/), a metadata catalog format that can link to service descriptions such as OpenAPI; check the schema version instead of relying on an older book example.
- [RFC 9727 Appendix A.3](https://www.rfc-editor.org/rfc/rfc9727.html#appendix-A.3), alternative catalog formats including APIs.json; the [IETF Datatracker record for draft-nottingham-json-home](https://datatracker.ietf.org/doc/draft-nottingham-json-home/), showing the archived/expired status of that draft record.
- [Author-hosted JSON Home draft](https://projects.mnot.net/I-D/draft-nottingham-json-home.html), an Internet-Draft published in 2026; it is not an IETF-approved RFC.
- [AsyncAPI 3.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0), a machine-readable description for message-driven/event-driven APIs; [CloudEvents Specification](https://github.com/cloudevents/spec), a common event format and context attributes, not a description of the entire API.
- [RFC 6901 — JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901.html), token separation and escaping for <code>/</code> and <code>~</code> in references.
- [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation): `const` and `pattern` validation semantics; see §§6.1.3 and 6.3.3. The schema still does not enforce server behavior.
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): response fields and error-disclosure considerations.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§15.5.2–15.5.5 and 15.6.1: the meaning of 401, 403, 404, and 500.
- [OpenAPI Specification 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): applying scopes to a security scheme and operation.
- [Former OpenAPI Initiative tooling site](https://tools.openapis.org/): it has been retired and points readers to [openapi.tools](https://openapi.tools/) as a tooling list; check each tool's version and capabilities against the project.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.552–555 (printed pp.514–517), Exercises 17.1–17.4: reuse responses with the same meaning, put a shared parameter at the path level, model `Author` with a read-only ID, and compose `AuthorSummary` into the full model with `allOf`.

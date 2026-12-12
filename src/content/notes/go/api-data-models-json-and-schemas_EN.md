---
title: "API Data Models and JSON Schema"
category: "Go"
tags: ["golang", "api-design", "json", "json-schema"]
description: "Model API data around consumer needs, distinguish omitted, null, and zero values, and describe and validate the contract with JSON Schema."
updated: 2026-11-27
translationKey: "go/api-data-models-json-and-schemas"
---

In the previous note, we moved from an operation to an HTTP request and response. Now we will look at the data inside those messages: what each field means, when it is required, how a client can omit or clear it, and how both sides can understand the same contract.

We will follow a user profile with a display name, biography, notification preference, and weekly spending limit. Assume the API lets a user clear their biography, a limit of zero means no spending is allowed, and the server assigns an immutable user ID. These assumptions are part of the contract; JSON itself does not determine their business meaning.

This note continues the notes on [capabilities and resources](/en/notes/go/api-capabilities-use-cases-and-resources/) and [HTTP operations](/en/notes/go/api-http-operations-and-representations/). Its focus is the API's data model, JSON, how to describe structure, and what a schema alone cannot decide.

## 1. The API contract is the data consumers are allowed to see

An application often has several representations of the same fact. In a database, a name and email might live in a user table, notification preferences in a settings table, and a spending limit might be calculated from a subscription plan. Consumers do not need to know how those tables are arranged. They need a clear answer to their question.

So keep three models distinct:

1. **The domain model** describes the concepts and rules the system must preserve.
2. **The storage model** organizes data so a database can write, read, update, and recover it efficiently.
3. **The API model** is the data sent across the boundary between consumer and provider.

The three models may share names or types, but they do not have to be identical. An API can combine data from several tables, rename a concept to make it clearer, omit internal fields, or add precomputed data so consumers do not have to derive it themselves. An <code>id</code> in JSON does not mean it must be a database primary key.

Here is one possible wire model, the data representation sent over the network:

```json
{
  "id": "u-482",
  "displayName": "An",
  "bio": "Enjoys hiking",
  "emailNotifications": true,
  "weeklyBudgetCents": 5000
}
```

The consumer sees a usable profile. The provider can still store the fields in several tables or calculate <code>weeklyBudgetCents</code> from subscription rules. If an API accidentally mirrors a table, every column rename, table split, or database change can force clients to change too. A good contract stays stable around consumer needs even when the storage underneath changes.

Recipe 5.2 in *RESTful Web API Patterns and Practices Cookbook* illustrates this boundary with a ToDo service. Internally, the service might keep an <code>items</code> collection with <code>id</code>, <code>text</code>, <code>status</code>, and <code>nick</code>, plus a <code>users</code> collection that maps a nickname to a full name. The example limits status to <code>active</code> or <code>closed</code>. This is one internal arrangement, not a schema that clients must receive.

The API could publish separate resources for items and users; it could split status into a third resource; or it could flatten the data so each ToDo also contains the nickname and full name. All three choices can work if they express what consumers need and the server preserves consistency. The table below records one design illustrated by the book. Its URLs and methods are choices in that example, not rules every API should copy.

| What the consumer needs | Request in the book’s example | Response data |
| --- | --- | --- |
| Read the list | <code>GET /todo/</code> | Items with <code>id</code>, <code>text</code>, <code>status</code>, <code>nick</code>, and <code>name</code> |
| Filter the list by text | <code>GET /todo/?text={text}</code> | The filtered list with the same shape |
| Create an item | <code>PATCH /todo/</code> with <code>{id,text,status,nick,name}</code> | The created item |
| Change text | <code>PATCH /todo/</code> with <code>{id,text}</code> | The item after the update |
| Change nickname and name | <code>PATCH /todo/</code> with <code>{id,nick,name}</code> | The item after the update |
| Change status | <code>PATCH /todo/</code> with <code>{id,status}</code> | The item after the update |

The lesson is not “always use PATCH to create” or “put every operation on one collection.” The book shows that API resources can be designed around the interactions consumers need instead of mirroring internal tables or a CRUD template. If the API flattens data, the server maps between the wire model and storage model. That mapping is ordinary work involved in keeping the contract stable as implementation changes; it must also preserve updates and avoid conflicts among related records.

The book’s table deliberately omits integrity headers such as <code>ETag</code>, <code>If-Match</code>, and <code>Last-Modified</code>. If a client updates from a representation that may be stale, design preconditions and conflict handling separately; see [idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/).

### One internal data model can produce several external message formats

Recipe 5.3 in *RESTful Web API Patterns and Practices Cookbook* continues the user example with data such as <code>id</code>, <code>givenName</code>, <code>familyName</code>, <code>nickName</code>, and a list of phone numbers with <code>type</code>/<code>value</code>. If an API merely serializes its internal object as JSON, it exposes how the service names and groups its data. When that model changes, clients may be forced to change even though the public meaning has not.

Design the transformation into a representation as part of the contract. The same information could become CSV columns such as <code>telephone_home</code> and <code>telephone_work</code>, or Collection+JSON with each value in a <code>name</code>/<code>value</code> pair, a readable <code>prompt</code>, and a link to a phone-number resource. Consumers then rely on the media type’s grammar and the published vocabulary, not on the internal object. A hand-written mapping or a media-type library costs effort at first, but can be reused when storage or internal models change.

Do not assume every operation must support every format just because several formats are possible. Each one needs transformation, documentation, and maintenance; the represented content may also need to differ. <code>Accept</code> selects a response type the client can read, while <code>Content-Type</code> must describe the body actually sent. The note on [content negotiation](/en/notes/go/api-caching-conditional-requests-and-negotiation/) explains HTTP variant selection; the note on [media types and hypermedia controls](/en/notes/go/api-hypermedia-vocabularies-and-affordances/) explains the grammar a client must understand.

## 2. Start with the consumer's question, then derive models for each operation

Do not begin with “what columns does this table have?” Ask what the consumer wants to do, what information it must send, and what it needs back. A complete model of the profile helps us list every relevant concept. Then each operation accepts only the data it needs.

For example, profile creation usually does not need a client-supplied <code>id</code> if the server assigns it. Nor should it accept internal fields such as a database write timestamp. Reading one profile may return complete data. A list can return summaries. A partial update can contain only fields the operation permits changing.

| Purpose | Data commonly needed | Data commonly excluded |
| --- | --- | --- |
| Create a profile | Display name, initial preferences | Server-assigned ID, server-managed creation time |
| Read a profile | ID and data the consumer may see | Internal columns or operational secrets |
| List profiles | ID and summary fields for browsing | Each profile's full, large history |
| Replace a complete representation | Fields forming the desired complete state under PUT semantics | Fields the client is not allowed to change |
| Make a partial update | Only permitted changes for that operation | An arbitrary copy of an internal object |

A property can be required in a response but absent from a create request. For example, <code>id</code> is required when the server returns a created profile, but is not part of the create input if the server assigns it. Always attach the word “required” to a particular message: required for creation, response, or a particular update?

This also avoids using one huge Go struct for every operation. With the same type for create, read, update, and database storage, read-only fields can accidentally be written back, clients can spoof server-managed fields, and a change on one side can affect the others. Separate models should be derived from the complete concept, not copied without a reason.

### Model the resource first, then derive each operation's data

Before deciding which fields belong in a request or response, sketch the resources and relationships that matter to the use cases in scope. This is a conceptual model for keeping the API consistent; it is not a database table diagram. For example, a catalog can be a collection of products, while each product is an object with a reference, name, category, price, supplier information, and the properties consumers need to understand it.

One illustrative product model might contain <code>productReference</code>, <code>name</code>, <code>category</code>, <code>price</code>, <code>dateAdded</code>, <code>description</code>, <code>keywords</code>, an availability state, and a <code>supplier</code> object. Not every operation needs every field. When creating a product, the server may assign <code>productReference</code>; a detail response may return the fields consumers need; a search request may contain only category or keyword filters.

Figure 5.9 makes the complete model concrete. A star in the Required column means that a field must exist in a complete Product; it does not yet say that a consumer must send it when creating a product. The table is a design model, not yet a schema for every request:

| Property | Type in the model | Required in the complete Product? | Meaning in the design table |
| --- | --- | --- | --- |
| <code>productReference</code> | integer | Yes | Unique identifier |
| <code>name</code> | string | Yes | Product name |
| <code>description</code> | string | No | Product description |
| <code>keywords</code> | array of strings | No | Search terms |
| <code>category</code> | string | Yes | Product group |
| <code>price</code> | number (float) | Yes | Price in USD |
| <code>dateAdded</code> | string | Yes | Date in <code>YYYY-MM-DD</code> form |
| <code>isProductUnavailable</code> | Boolean | Yes | Temporarily unavailable |
| <code>supplier</code> | object | Yes | Supplier nested inside Product |
| <code>supplier.supplierCode</code> | string | Yes within supplier | Unique supplier identifier |
| <code>supplier.name</code> | string | Yes within supplier | Supplier name |

When deriving a create request, the server may create <code>productReference</code> and <code>dateAdded</code>; they can remain required in a complete Product or response without being part of the input the client may send. Conversely, <code>supplierCode</code> can be an input that lets the server look up the supplier and fill in <code>supplier.name</code>. Do not copy the complete model’s Required list unchanged into every operation schema.

We can do this in three passes:

1. **List the concepts and data that may be needed within the use cases in scope.** Ask a subject-matter expert (SME) to confirm the resources, relationships, and meanings of the properties. Screens, current requests, or database tables can suggest questions, but should not decide the contract for consumers.
2. **Project the complete model onto each operation.** State which fields consumers send, which the provider creates or calculates, and which the response needs to return. A resource can have different representations for create, read, search, and update.
3. **Review completeness and focus.** Compare the models with the capabilities, actual inputs, and places where consumers use the results. If a consumer needs data that is missing, add the missing resource, relationship, or operation. If a field exists only for internal storage and supports no use case, do not expose it merely because it is in the database.

For a collection, a JSON array represents the list of resources. If the response also needs metadata such as a next-page cursor, the array can sit inside an object, for example <code>{"items":[...],"nextPageToken":"..."}</code>. The object gives the response a place for metadata without changing the array into a different structure; use it when the contract actually needs that metadata or extension point.

“Required” must also be evaluated for each message. A field can be required in a read response but absent from a create request; a <code>supplier</code> object can be required in the product model while <code>supplier.name</code> is optional and <code>supplier.supplierCode</code> is required to identify the supplier. Stating which object requires a field tells consumers exactly which payload must contain it.

### From the complete model to each operation's request and response

Once we have a complete <code>Product</code> model, we can derive smaller models for different jobs. These are names for data shapes; they do not require a program to have exactly seven Go structs:

| Model | Role | Common use |
| --- | --- | --- |
| Complete, or theoretical (<code>Product</code>) | Holds the in-scope business properties and acts as the source for derived models | Product details and complete output |
| Summarized (<code>ProductSummary</code>) | Keeps enough data to identify and compare a product quickly | Search lists: reference, name, keywords, category, and price |
| Minimal (<code>ProductMinimal</code>) | Contains only the resource identifier | A short create response or a relationship that only needs to point to a resource |
| Identifier (<code>ProductReference</code>) | Defines the type of the identifying value | A path parameter such as <code>/products/{productReference}</code> |
| Creation (<code>ProductCreation</code>) | Contains the data consumers may provide to create a resource | A <code>POST</code> body; excludes fields created or derived by the server |
| Replacement (<code>ProductReplacement</code>) | Contains the complete state a consumer may replace | A full <code>PUT</code> body; often close to the creation model |
| Modification (<code>ProductModification</code>) | Contains permitted changes after a resource exists | A <code>PATCH</code> body; fields that may be omitted are usually all optional |

These names help us check whether each message carries the right amount of data. For example, a product summary used in a list does not need a <code>description</code>, date added, or supplier object if those fields do not help a user choose a product. In this design, filters use properties included in the model for searching: the book uses <code>keywords</code> and <code>category</code>, while filtering by availability requires adding <code>isProductUnavailable</code> to the relevant model. If consumers need to filter by country of origin, the model needs an <code>origin</code> field in both Product and ProductSummary; without that data, the API cannot publish a meaningful filter. A database column alone does not make that a public capability; consumers need to know what the filter accepts and what output they can receive.

| Operation | Input | Successful output and why |
| --- | --- | --- |
| Read details: <code>GET /products/{productReference}</code> | Identifier in the path | A complete <code>Product</code>; fields marked required in the output are always returned by the implementation |
| Search: <code>GET /products?keywords=anime&category=BD</code> | Filters in the query | An array of <code>ProductSummary</code>; no matches can still be a successful search result with <code>[]</code> |
| Create: <code>POST /products</code> | A <code>ProductCreation</code> body | May return a complete <code>Product</code> or only <code>ProductMinimal</code>; a <code>Location</code> header can identify the new resource |
| Replace: <code>PUT /products/{productReference}</code> | Path identifier and a complete <code>ProductReplacement</code> body | The new <code>Product</code> state after replacement |
| Partially update: <code>PATCH /products/{productReference}</code> | Path identifier and a <code>ProductModification</code> body | The new <code>Product</code> state after applying the changes |
| Delete: <code>DELETE /products/{productReference}</code> | Identifier in the path | The operation may return no successful response body |

For creation, a consumer can send <code>supplierCode</code>; the server can use that code to find the supplier and fill in its name, while also generating <code>productReference</code> and <code>dateAdded</code>. So “Product information” in a create request is not necessarily the same as “Product information” in the response: the names may be similar, but their fields and who supplies them differ. Required in a conceptual model says whether a property is essential to a Product; required in an input says what the consumer must send; required in an output says what the server always returns. In a modification model, permitted fields are usually optional because the request carries only what changed.

The book uses an object such as <code>{"message":"A required product value is missing."}</code> as a temporary shared error model for 4xx/5xx outputs. This helps complete the input/output table during design; it is not yet a final error contract. The detailed error shape, codes, and consumer behavior are covered in the [API errors note](/en/notes/go/api-errors-and-problem-details/).

When choosing properties for each model, handle one concern at a time: first list concepts with temporary names or descriptions; group fields belonging to a sub-concept into an object; then choose each type, final name, and requiredness; repeat for nested objects; finally review and remove data without a reason. Separating these steps keeps us from debating names or types before we know what the resource needs to represent. Once the basic model exists, later design passes can balance consumer needs, usability, performance, and security more deliberately.

### Model selection, field selection, and omitting a body reduce different work

When a full response is too large, first ask whether consumers need a summary or complete model. An API can use a custom media type to identify stable representations, or accept a preference such as <code>Prefer: model=complete</code> and report the choice with <code>Preference-Applied</code>. The token <code>model=complete</code> is an API-defined convention; it does not carry universal meaning. <code>Accept</code> selects a representation, while <code>Content-Type</code> identifies what the server returned. Keep a predictable default when the consumer sends no preference.

If a consumer needs only a few properties, the API can publish field selection instead of creating a new model for every combination. For example, <code>fields[account]=balance</code> belongs to the JSON:API convention. A regular JSON API can define its own parameter, but it needs an allowlist, clear semantics, and query-cost limits. Field selection does not grant access: the server still authorizes each resource and sensitive field.

For POST or PATCH, a client may need to know that the operation succeeded and where the new resource lives without downloading its full representation. In §13.5.2, the book shows <code>POST /account-applications</code> with <code>Prefer: model=none</code> or <code>Prefer: return-no-content</code>; the response still has <code>201 Created</code> and a <code>Location</code> header but no body. The author keeps <code>201</code> rather than <code>204 No Content</code> so the response still clearly signals that a resource was created. The values <code>model=none</code>, <code>return-no-content</code>, <code>model=summarized</code>, and <code>model=minimal</code> are API-defined choices in the example, not standardized tokens. RFC 7240 defines the optional <code>return=minimal</code> and <code>return=representation</code> preferences; a server may ignore them. The contract should state supported preferences, the default model when the client sends none, and when <code>Preference-Applied</code> reports a preference that was honored. Even a bodyless creation response may still need <code>Location</code>.

## 3. JSON gives us data types; it does not define their meaning

JSON has objects, arrays, strings, numbers, booleans, and <code>null</code>. An object groups properties belonging to a concept. An array represents a sequence of elements with the same role. A string fits text and identifiers; a number fits values for which arithmetic is meaningful; a boolean has only true or false as its values.

JSON is a language-independent text exchange format; it is not the data model itself. JSON is common because consumers can read it and many environments support it, but an HTTP API is not required to use JSON. Depending on the data and operation, an API can exchange XML, CSV, images, or binary formats. Whichever format is chosen, both sides still need to agree on field names, types, meanings, and interpretation rules.

Choose a type based on how consumers interpret and use the data. An account number such as <code>"000482"</code> should be a string if its leading zeroes matter. A country code, product code, or external ID is usually a code, not a quantity to add or subtract. For money, avoid a preformatted string such as <code>"$50.00"</code>; you might send an integer in the smallest unit together with a currency code, such as <code>amountCents: 5000</code> and <code>currency: "USD"</code>, if that unit fits the domain.

Date and time values also need a clear contract. An ISO 8601 string with an offset or a UTC convention is often easier to exchange than a user-interface-formatted string. If you send an epoch number, state whether it is seconds or milliseconds. The value <code>2026-10-31T04:30:00Z</code> clearly identifies an instant in UTC; a calendar date such as <code>2026-10-31</code> is not a time-zone-aware instant.

JSON has no native date or currency type. A <code>dateAdded</code> field therefore needs to say whether it is a calendar date in a format such as <code>YYYY-MM-DD</code> or a time-zone-aware instant; a price field needs to specify its unit and currency. Property names should follow one consistent convention, such as using <code>productReference</code> throughout instead of switching between <code>product_reference</code> and other spellings. A syntactically valid type can still be confusing when its unit or naming rule is unclear.

In the book's Product figures, the model table declares <code>productReference</code> as an integer and <code>price</code> as a float, but some JSON sketches put those values in quotes. In JSON, quotation marks make them strings. A published contract must use the same types in its schema and payload; here we follow the model table and do not copy that mismatch.

Figure 5.9 also specifies <code>dateAdded</code> as <code>YYYY-MM-DD</code>, but the book's example is <code>1997-18-09</code>. Month 18 is invalid, so this value cannot represent a date in the stated format. The example below uses <code>1997-09-18</code>; this corrects the sample without changing the field’s meaning.

JSON does not give object members semantic ordering. If order matters, use an array and define its ordering. Choose an object to group fields by concept and an array when there are multiple elements of the same kind. Do not nest objects deeply just to imitate a screen layout or a table diagram.

## 4. An ID is part of the contract, not an implementation detail

An identifier tells a consumer which object it is referring to across requests. An identifier often needs to remain stable longer than a display name: a user can change their name and a product can be relabeled, while a consumer still needs to refer to the same old profile.

In this example, <code>u-482</code> is a public ID assigned by the server. The API does not promise that it is a database sequence number. If there is an external standard identifier, such as a country code, place it where consumers need it and keep a separate internal ID when there is a reason to do so. Do not turn a predictable sequential ID into permission to access a resource; authorization still has to check access to each resource.

ID names should be consistent across the API and make the object clear when context is insufficient, such as <code>userId</code> or <code>accountId</code>. If the same concept appears in a path, request body, and response, keep its format and comparison rules compatible. An ID is not a measurement: a client should not rely on incrementing it by one to find the next object.

## 5. Three states that are easy to confuse: absent, null, and zero

When a client sends a JSON object, a property can be absent, have the value <code>null</code>, or have a concrete value. For types such as booleans and numbers, a concrete value can be <code>false</code> or <code>0</code>. These are not different ways to say “send nothing.”

| Request data | Meaning in this update example | Profile state |
| --- | --- | --- |
| No <code>bio</code> property | Do not change the biography | Keep the old text |
| <code>"bio": null</code> | Clear the biography under the chosen patch convention | No biography remains |
| <code>"bio": "Enjoys running"</code> | Replace the biography text | Store the new text |
| No <code>emailNotifications</code> | Do not change the preference | Keep the old value |
| <code>"emailNotifications": false</code> | Turn email off | The value becomes false |
| No <code>weeklyBudgetCents</code> | Do not change the limit | Keep the old value |
| <code>"weeklyBudgetCents": 0</code> | Set the limit to zero cents | Spending is not allowed |

These meanings are contract and domain decisions, not default JSON rules. Another API might use <code>null</code> to store an explicit empty value or reject null entirely. The important thing is to define each field for each operation.

The word “optional” only says that a property may be absent from an object under the schema. It does not answer whether <code>null</code> is valid, and it does not mean <code>false</code> or <code>0</code> will be ignored. Read the <code>required</code> list, allowed types, and operation semantics together.

## 6. Update rules depend on both the HTTP method and the patch format

With <code>PUT</code>, the request commonly represents the complete state the client wants to put at the target. If a field is absent from the replacement model, the client cannot assume the server will keep its old value. The replacement rule must come from the HTTP contract for that operation.

<code>PATCH</code> does not define the meaning of every field by itself. It applies a patch document; the document's media type determines how that patch is interpreted. With standard JSON Merge Patch, an absent property remains unchanged, a property with a new value is added or replaced, and a property with <code>null</code> is removed from the target object. This works for many objects but is not a format for every data shape.

Suppose the server currently has the profile shown at the start of the note. If the client sends:

```http
PATCH /users/u-482 HTTP/1.1
Content-Type: application/merge-patch+json

{"emailNotifications":false,"weeklyBudgetCents":0}
```

then the server keeps <code>bio</code>, turns email notifications off, and sets the spending limit to zero. An omitted field is not reset to its zero value. If the client sends <code>{"bio":null}</code>, Merge Patch removes the <code>bio</code> property. If it sends <code>{"bio":"Enjoys running"}</code>, the value is replaced. The media type and API contract say this is an update request, not just an arbitrary JSON object.

Merge Patch has a limitation: null is reserved for removal, so the same format cannot set a property to an explicit JSON null value. A patch object also replaces an entire array instead of modifying one element inside the array. If an API needs those operations, choose a different patch format or design a specific operation, then describe its semantics. Do not assume every PATCH interprets absent and null the same way.

The data models also make the difference between these two inputs concrete. With <code>PUT</code>, the body needs to describe the entire portion of state the consumer may replace; if a field is missing from the replacement model, the client should not guess that the server will preserve its old value. With <code>PATCH</code>, the body can contain a small set of changes and each property it permits changing is usually optional. If a field cannot be changed after creation, leave it out of the replacement/modification model instead of relying only on the UI not to send it. For example, if the supplier is fixed when a Product is created, do not accept supplier in the update model; allow it to change only if the contract explicitly offers that capability.

One implementation strategy in the book accepts either the complete or modification model when handling <code>PUT</code>, then ignores extra properties to avoid unnecessary errors. That is a policy, not a general HTTP requirement: ignoring them can hide typos, while rejecting unknown fields helps catch a client sending the wrong data. Choose and document the API's behavior; do not make consumers infer it from the code.

Chapter 13 also considers PATCH from the request-size perspective: PUT usually sends the entire replaceable state, while PATCH can send only changed fields. That helps when resources are large, changes are small, and the pattern repeats often enough to reduce bytes, processing, or transfer cost; for a small object updated rarely, the savings may not justify another contract. Choose from the workload and keep the media type's semantics explicit—PATCH does not mean “arbitrary JSON.”

## 7. A Go struct can lose the difference between absent, null, and zero

A Go struct initializes a field that is missing from a request with its zero value: a string becomes <code>""</code>, a number <code>0</code>, and a boolean <code>false</code>. When decoding into a new struct, an omitted JSON field leaves that zero value behind. For a non-pointer field, <code>null</code> generally leaves the existing value unchanged and does not report an error; if the struct was just created, that value will usually still be zero. Looking only at the decoded field can therefore make a client-supplied <code>0</code> indistinguishable from an omitted property.

A pointer helps distinguish some cases but does not automatically preserve all three states. For a pointer, both absence and <code>null</code> can result in <code>nil</code>; a non-null value allocates a pointed-to value. If an operation needs to distinguish absent, null, and value, the decoder must record whether the key was present, for example with a field type that carries explicit state:

```go
type OptionalField[T any] struct {
    Present bool
    Null    bool
    Value   T
}
```

The type above only shows the state data. A custom decoder or a separate decoding step must set <code>Present</code> when the key actually appears and <code>Null</code> when its token is null. The request-handling layer can then apply the business rule: ignore, clear, or accept the new value. Create a fresh DTO for each request so state from an earlier decode is not retained.

Other Go behaviors also affect the wire contract:

- <code>omitempty</code> controls marshaling output; it does not help the decoder tell whether the client sent a field.
- By default, <code>encoding/json</code> ignores object keys that do not match a Go field. <code>Decoder.DisallowUnknownFields</code> can make decoding reject them, but a strict policy can break an older client when the server adds a property. Choose according to the compatibility direction you need to support.
- When JSON is decoded into <code>map[string]any</code>, numbers become <code>float64</code> by default. If you need to preserve a number's representation before choosing a type, <code>Decoder.UseNumber</code> lets you work with <code>json.Number</code>. For a message with a known structure, concrete Go types often make type errors clearer.
- With <code>encoding/json</code>, a JSON method promoted from an embedded field can change the representation of the entire outer struct. The sections below trace both encoding and decoding.
- JSON preserves only the calendar-time portion of <code>time.Time</code>, not the process's monotonic clock reading. The section below explains why <code>==</code> can be false for values representing the same instant.

### Embedding `time.Time` can replace the entire JSON object

Suppose an event needs to retain both an identifier and a timestamp:

```go
type Event struct {
    ID int `json:"id"`
    time.Time
}
```

Embedding promotes `time.Time` methods into `Event`'s method set. Because `time.Time` has a `MarshalJSON` method, `Event` also satisfies `json.Marshaler`. When `json.Marshal` sees that interface, it calls the promoted method before encoding the struct field by field. The result is a JSON string containing the timestamp; the `ID` field is not part of the object a reader might expect.

Decoding follows a separate method call. `*Event` can receive the `UnmarshalJSON` method promoted from `*time.Time`. In that case, `json.Unmarshal` passes the entire JSON value to `time.Time`'s method; an object containing both `id` and a timestamp is not automatically decoded into the two `Event` fields as intended.

If `time.Time` is just event data, give it a named field so its methods are not promoted to the outer object:

```go
type Event struct {
    ID   int       `json:"id"`
    Time time.Time `json:"time"`
}
```

If the struct must embed the type for another reason, define the representation of the whole object explicitly and handle both `MarshalJSON` and `UnmarshalJSON` when round-tripping is required. Go 1.27 made `encoding/json/v2` generally available; it has stricter defaults and its own embedding rules: a Go-embedded field is JSON-embedded unless it has an explicit JSON name, and an embedded struct must not implement JSON methods. The original `encoding/json` API remains supported under Go’s compatibility promise and, in Go 1.27, runs on the v2 implementation; its marshaling and unmarshaling behavior is preserved, although some error text may differ. This example describes the `encoding/json` API, so do not assume its behavior applies unchanged to `encoding/json/v2`.

### JSON preserves calendar time, not the monotonic reading

`time.Now()` normally returns a `time.Time` with both a wall-clock reading for “what time is it?” and a monotonic reading for measuring elapsed time inside the process. A monotonic reading has no meaning after the value leaves that process, so `MarshalJSON` does not write it into the timestamp string. Decoding the string creates a value with only a wall-clock reading.

```go
original := time.Now()
wire, _ := json.Marshal(original)

var restored time.Time
_ = json.Unmarshal(wire, &restored)

sameInstant := original.Equal(restored) // true if the wall time was preserved
sameValue := original == restored      // false: only original has a monotonic reading
```

`==` compares the instant, location, and monotonic reading. `Time.Equal` asks whether two values represent the same instant; if only one side has a monotonic reading, the comparison uses wall time. So use `Equal` to compare instants. If `time.Time` must be a map or database key, normalize both the location and monotonic reading first; do not use `==` as an instant comparison. The API contract should still state a time zone or UTC rule when consumers depend on how the time is displayed.

Keep two separate normalization details in mind:

- `t.Round(0)` is the approach recommended by the Go documentation for stripping a monotonic reading. The book also uses `t.Truncate(0)`; with a zero duration, it strips the monotonic reading without changing wall time.
- `Time.MarshalJSON` records the time's offset but not a location name such as `America/New_York` or its full DST rules. If a representation must stay consistent across machines, normalize to UTC before serialization. If consumers need local-calendar rules, send the IANA zone name as a separate field; the current offset is not enough to reconstruct future rules.

When a test needs to compare an entire struct with `==`, removing the monotonic reading may still be insufficient if the two `Time` values have different locations. Normalize to the same location, commonly UTC, and strip the monotonic reading; when the question is only “do these represent the same instant?”, use `Time.Equal`.

### Decoding JSON into `map[string]any`

A map is useful when the object shape is not known in advance, but it turns a typed contract into dynamic values. With `encoding/json`, every JSON number decoded into `any` becomes `float64` by default, including integers:

```go
var payload map[string]any
if err := json.Unmarshal([]byte(`{"id": 32}`), &payload); err != nil {
    return err
}

id, ok := payload["id"].(float64) // ok; the dynamic type is float64
if !ok {
    return fmt.Errorf("id is not a JSON number")
}
_ = id
```

An assertion such as `payload["id"].(int)` panics when the key exists but its dynamic type is `float64`. Converting a `float64` to an integer without checking its range and precision can also corrupt large values; `float64` cannot represent every integer greater than `2^53` exactly.

If the shape is known, decode into a struct with concrete field types. If the shape must remain flexible but integer precision matters, use `Decoder.UseNumber`; values become `json.Number`, which can then be parsed with `Int64` or `Float64` and checked for errors. `UseNumber` preserves the number's spelling so we can choose a type later, but it does not validate the value against business rules.

These rules apply at the decode/encode boundary. They do not replace business validation, and state or access rules do not belong in a DTO. A DTO holds data; a decoder interprets the wire format; a service or use case decides whether the request fits the current state.

## 8. JSON Schema describes structure; it does not define all business rules

JSON Schema describes which JSON instances fit a structure: object types, properties, item types, basic limits, and required fields. OpenAPI uses Schema Objects to describe the data types of operations and resources. This description can help readers, documentation tools, mocks, client generators, or validators understand structure; using a generator is a separate choice.

JSON Schema is not limited to OpenAPI. It can be used on its own to describe or validate JSON, and some systems use schemas to generate forms and input checks. In OpenAPI, we keep the API description in JSON or YAML; its Schema Objects still follow the dialect associated with the OpenAPI version. A data model can therefore support design, documentation, mocks, and validation without maintaining a spreadsheet with the same information in parallel.

Reusable resource models commonly live in <code>components.schemas</code>. A name such as <code>Product</code> is a key that lets the document refer to a schema; it does not become a wire field name and there is no mandated naming convention. PascalCase is common because these names appear in documentation. A component has no effect on an operation until a request, response, or another location references it.

We can start with an empty schema object and add <code>properties</code>; each property has a schema of its own. An empty schema is only a scaffold: it accepts any instance, so it does not yet describe a useful Product contract.

```yaml
components:
  schemas:
    Product:
      type: object
      required:
        - productReference
        - name
        - category
        - price
        - dateAdded
        - isProductUnavailable
        - supplier
      properties:
        productReference:
          type: integer
          description: Unique identifier
        name:
          type: string
        description:
          type: string
        keywords:
          type: array
          items:
            type: string
        category:
          type: string
        price:
          type: number
          description: Price in USD
        dateAdded:
          type: string
          format: date
        isProductUnavailable:
          type: boolean
          description: Temporarily unavailable
        supplier:
          type: object
          required: [supplierCode, name]
          properties:
            supplierCode:
              type: string
              description: Unique supplier identifier
            name:
              type: string
```

Here <code>properties</code> describes the fields, while <code>required</code> belongs to the correct object and lists which names must be present. Because <code>supplier</code> is a nested object, its required fields need a separate <code>required</code> list. JSON Schema uses <code>number</code> for fractional values; the book’s table calls <code>price</code> a float to explain its arithmetic meaning. A Product example matching the types above is:

```json
{
  "productReference": 12345,
  "name": "Cowboy Bebop",
  "description": "An amazing ...",
  "keywords": ["anime"],
  "category": "BD",
  "price": 49.99,
  "dateAdded": "1997-09-18",
  "isProductUnavailable": false,
  "supplier": {
    "supplierCode": "SUNR",
    "name": "Sunrise"
  }
}
```

This is a complete Product model, not the right body for every operation. A product creation schema must omit values assigned by the server; a list response may keep only a summary. Putting the model in one reusable component makes operations refer to a consistent definition, while each operation can still use a model that fits its input or output direction.

For example, a profile response and a patch body contain different fields. A response needs the server-assigned ID. A patch body must not be allowed to change the ID; each field can be absent because the client sends only the changes it wants. The patch schema must also allow null for <code>bio</code> if the API uses null to clear it.

```yaml
Profile:
  type: object
  properties:
    id:
      type: string
      description: Public ID assigned by the server
    displayName:
      type: string
      minLength: 1
    bio:
      type: string
    emailNotifications:
      type: boolean
    weeklyBudgetCents:
      type: integer
      minimum: 0
  required:
    - id
    - displayName
    - emailNotifications
    - weeklyBudgetCents
  additionalProperties: false

ProfileMergePatch:
  type: object
  properties:
    bio:
      type: [string, "null"]
    emailNotifications:
      type: boolean
    weeklyBudgetCents:
      type: integer
      minimum: 0
  additionalProperties: false
```

In <code>Profile</code>, <code>bio</code> may be absent, but if present it must be a string. In the patch, <code>bio</code> can be absent, a string, or null; the Merge Patch media type defines null as removal. <code>id</code> is absent from the patch schema, so this operation cannot change the ID. An outer object's <code>required</code> list only applies to that object; if a nested property is itself an object, it needs its own <code>required</code> list.

A schema can describe types and many local constraints, but it might not express every domain rule. For example, <code>weeklyBudgetCents</code> can be a non-negative integer according to the schema, but its maximum could still depend on the account plan, the caller's permissions, or the current state. Those conditions belong to business processing after decoding.

## 9. Read each schema keyword according to its role

A Schema Object can describe a large object or a property inside it. For an object, <code>type: object</code> states the value's type; <code>properties</code> is a map from field names to their own schemas. Each child schema can describe an atomic value, a nested object, or an array.

| Data shape | Schema description | How to read it |
| --- | --- | --- |
| Atomic property | <code>type: string</code>, <code>type: integer</code>, <code>type: number</code>, or <code>type: boolean</code> | The value must have the stated type; <code>description</code> explains it to readers but does not create a validation condition. |
| Nested object | <code>type: object</code> with <code>properties</code> | Each child field has its own schema and can be nested further when there is a reason. |
| Array | <code>type: array</code> with <code>items</code> | <code>items</code> describes each element, not the list as a whole. |

The <code>type</code>, <code>required</code>, and <code>properties</code> keywords may appear in any order; they are not steps that run from top to bottom. The book recommends writing <code>type</code>, then <code>required</code>, then <code>properties</code> so readers see the object type and presence rule before a long field list. This is a readability convention, not a change to the schema's meaning. A JSON object is an unordered collection of name/value pairs, so tools must interpret a keyword by its name, not its position.

In Product, <code>supplier</code> is an object with two child fields, while <code>keywords</code> is an array of strings. The two fields can be described in the <code>properties</code> map like this:

```yaml
properties:
  keywords:
    type: array
    items:
      type: string
  supplier:
    type: object
    required:
      - supplierCode
      - name
    properties:
      supplierCode:
        type: string
      name:
        type: string
```

The number of elements is a separate rule from the element type: if an array cannot be empty, add <code>minItems</code>; use <code>maxItems</code> when there is an upper limit. Do not infer a size limit from <code>type: array</code> or <code>items</code> alone.

<code>required</code> belongs to one object and lists the property names that must be present in that object. The root Product list can require <code>supplier</code>; the nested Supplier object then has its own list for <code>supplierCode</code> and <code>name</code>. A parent object's required list does not flow into its child. Direction matters too: a consumer must send required fields in an input, while the provider must return them in an output. Each operation needs a suitable schema because a complete Product, a create request, and a summary response may have different required lists.

Declaring a field under <code>properties</code> does not make it required. If the field name is absent from <code>required</code>, the object can omit it. This is separate from null: an optional field may be absent and still reject <code>null</code> unless the schema explicitly allows the null type.

JSON Schema uses <code>number</code> for integers and fractional numbers; it has no separate <code>float</code> or <code>double</code> type. <code>integer</code> is a numeric value with no fractional part under JSON Schema's mathematical definition. Product therefore uses <code>number</code> for price, while a countable quantity may use <code>integer</code>.

<code>format</code> adds an interpretation for strings such as <code>date</code>, <code>time</code>, <code>date-time</code>, or <code>duration</code>; it does not replace <code>type: string</code>. Figure 7.5 on p193 and Listing 7.5 on p194 both show <code>1997-18-09</code> even though the contract says the date is in <code>YYYY-MM-DD</code> form. Month 18 does not exist. A valid example is <code>1997-09-18</code>, with the corresponding instant <code>1997-09-18T13:08:23+00:00</code>. How <code>format</code> is used depends on the validator: some tools treat it as an annotation, while others check it only when assertion is enabled and the format is supported.

A basic object schema often uses these keywords:

- <code>type: object</code> says the instance is an object.
- <code>properties</code> describes each property's schema if that property is present.
- <code>required</code> on the current object lists property names that must be present.
- <code>items</code> describes the schema of each array element.
- <code>minimum</code>, <code>maxLength</code>, <code>pattern</code>, <code>minItems</code>, and similar keywords constrain values of the appropriate type.
- <code>additionalProperties</code> controls whether unlisted properties are allowed when the schema sets that policy.

Without <code>additionalProperties</code> or a related rule, JSON Schema does not reject a property merely because it was not listed. Choose an open or closed policy based on how the API must evolve; rejecting every unknown field can make it harder for old clients to remain compatible when a server adds data.

<code>null</code> is a separate JSON type. In JSON Schema 2020-12, a string-or-null value must be declared explicitly, for example with <code>type: [string, "null"]</code>. Setting <code>format: date-time</code> does not make an instance a string; declare <code>type: string</code> and add the format. A validator may treat <code>format</code> as an annotation or perform an additional check; do not assume every tool checks formats the same way.

### Constrain a nested matrix at each array level

The 36 × 36 screen exercise in W080 shows why a nested array needs constraints at more than one level. The outer array's <code>items</code> describes a row; the row's <code>items</code> describes one pixel. To require exactly 36 rows and 36 pixels per row, put both <code>minItems: 36</code> and <code>maxItems: 36</code> on each array schema. Adding only <code>items</code> constrains element types, not the number of elements. Likewise, RGB needs three integers, so constrain the array length on the RGB property itself; 0–255 is a contract decision for each channel, while brightness's <code>minimum</code>/<code>maximum</code> apply to a numeric value, not to an array.

In W080's album exercise, <code>comment</code> appears on one item and is absent on another, so it belongs in <code>properties</code> but not in <code>required</code>. That still does not allow a <code>null</code> value. The book's solution illustrates the shape and types correctly; it does not add size or RGB-domain constraints. See the complete example in [OpenAPI and contracts you can check](/en/notes/go/api-openapi-design-and-reusable-schemas/) §28, exercise 7.1. Before adopting the added bounds in a real API, confirm that the device format requires them.


## 10. Distinguish JSON Schema from OpenAPI versions and generators

JSON Schema is a set of keywords for describing and validating JSON. OpenAPI is a description of an HTTP API, where schemas can be placed on request bodies, responses, parameters, and headers. A schema inside an OpenAPI description must follow the dialect associated with the OpenAPI version and document configuration.

The examples in the book reflect the OpenAPI version used when it was written. OAS 3.0 defines its Schema Object as an extended subset of JSON Schema Wright Draft 00; <code>null</code> is commonly represented with <code>nullable: true</code>. Starting with OAS 3.1, the Schema Object is a superset of JSON Schema Draft 2020-12 plus the OpenAPI vocabulary; OAS 3.2.1 continues to use its own dialect. This is not a reason to change versions automatically: a toolchain may not support the same keywords or validation behavior. State the version and dialect, check the validator or generator in use, and confirm that the description matches the real contract.

In OpenAPI, <code>$ref: '#/components/schemas/Profile'</code> can point to a reusable schema instead of copying the same structure into several places. References reduce duplication, but forcing every operation to use one schema can incorrectly combine input and output shapes; component and reference organization will be covered separately in the OpenAPI note. A generator turns a schema into code or a convenient client; that does not prove requests are validated at runtime. Conversely, a runtime validator checks only the rules it supports and is configured to run. A schema also does not create cross-field validation, authorization, checks against current state, or a transaction. These are different layers:

1. **Parse:** Is the body valid JSON and within the size limit?
2. **Decode:** Can its types and structure be mapped to a DTO without losing information that must be preserved?
3. **Validate structure:** Do fields have the published types, required presence, format, and limits?
4. **Validate business rules:** May this caller change this field; does the value fit the plan and current state?
5. **Perform the change:** Is the update safe against concurrency and infrastructure failures?

An API can use both code generation and runtime validation. They serve different goals and should be checked independently in the delivery pipeline.

## 11. Schema compatibility is a relationship between producers and consumers

A schema change is not just a file edit. Several client versions may read the same response, and several servers may accept requests from different clients. Compatibility depends on which side changes and how each side handles unknown or missing fields.

Some changes are often less disruptive when all parties follow the same conventions:

- Adding an optional response property can work with a client that ignores unknown fields; a strict client or old generator can still fail.
- Adding a required request field can reject older clients that do not send it.
- Adding a response field that a new client treats as required can fail against an older server that does not send it.
- Changing a string to an array, or keeping a field name while changing its meaning, usually breaks existing consumer assumptions.
- Changing an enum can break a client whose code assumes the value set is closed.

A useful safety rule is **add new meaning with a new field; do not silently change published meaning**. A media type can identify the parser and vocabulary a message uses; a structured format gives parties a shared frame, while more flexible content requires consumers to understand its vocabulary. Either way, a media type does not guarantee every change is compatible. A server can reject the new property, a client can fail on an unknown property, and the new field can accidentally expose sensitive data. Determine compatibility in both request and response directions, then check the behavior of real clients and servers. A schema also does not determine whether replaying a request repeats a side effect; that belongs to operation semantics and retry policy.

When a breaking change is necessary, old and new contracts can be served together for a period, consumers can be migrated on a plan, usage can be monitored, and only then can the old contract be retired. Keep vocabulary and meaning stable, not only property names. A media type or API version helps when it lets consumers select the right contract; adding a version number to a URL does not make migration safe by itself.

The Cookbook illustrates this rule with a message that must serve several generations of consumers. Instead of changing or removing `name` as soon as a producer wants to split a full name, it can keep `name` and add `givenName` and `familyName`; a new consumer reads the new fields while an old one can still read the field it knows. A server that accepts old and new input can map both shapes into its internal model, provided it defines which value wins when both forms appear. Compatibility comes from the contract and parser working together, not from JSON itself.

The book also shows an extensible name/value collection that can carry scalar, array, or object values. That flexibility leaves room to add message data, but consumers still need a vocabulary, types, and meanings; a flexible object does not remove validation. An envelope such as `message` or `person` can provide a place for later additions such as `personv2`, metadata, or links. If an old client reads properties directly at the root, moving them under a new envelope is still a breaking change. Design the extension point early and define whether consumers ignore or reject unknown properties; a strict validator can make an “additive” field fail.

## 12. Choose a data shape that helps consumers do the right work

A response with too little data forces consumers to call more endpoints. A response that is too large on every read increases payloads, encourages mismatched joins, and makes the contract harder to change. Choose data for the operation: a list might use a summary, a detail page might return a complete model, and a relationship might need only an identifier, a summary, or a complete resource depending on the next action. A list result does not have to be a bare array. An enclosing object can place <code>items</code> next to metadata such as a cursor or total count, leaving room to add pagination information when needed.

For a small, bounded one-to-many relationship that is usually read with its parent, embedding may make one read sufficient. If a list can grow without bound, needs pagination, filtering, or sorting, or has its own lifecycle, consider a separate collection or resource. Many-to-many relationships often need clear identifiers instead of unsynchronized copies repeated in multiple responses.

That is an API contract decision, not an instruction that a database must store nested JSON or normalize into tables. In a relational database, normalization can reduce repetition and update errors but requires joins; denormalization can speed a particular read path but creates write synchronization costs. An API can return combined data while storage remains normalized. Choose based on how consumers read, how often data changes, size, and operating costs; do not infer one model from the other.

An account transaction list often needs more than an ID: a timestamp, payee or description, amount with currency, and status may let a consumer render its history immediately. If the response contains only IDs, the screen may need one more call per transaction; if every row embeds the entire account model, the response repeats unrelated data. Choose a summary or complete transaction model based on the consumer's next step, while keeping sensitive data within the right boundary.

### Exercise: the course list should support comparison without carrying every detail

An e-learning platform has thousands or tens of thousands of courses across hundreds of domains. Users want to search by domain, description, and star rating. A `GET /courses` that returns every course but includes only `id` and `name` does not meet that need: the client cannot filter on missing fields, may have to fetch every course detail, and receives an unbounded result set.

Separate **fields used to search** from **the amount of detail returned**. The contract might accept published filters such as `domain`, a keyword in `description`, and a `minStars` threshold; it should not let clients submit arbitrary database expressions. Paginate the collection and return a summary that supports comparison: an identifier, name, domain, and rating, with a short description excerpt if users need it to distinguish results. `GET /courses/{courseId}` can return the full description and lessons when a user opens one course.

This is a design proposal for the exercise, not the only filter set prescribed by the book. Add only product-relevant filters that fit the query budget. Searching a long description does not require sending the full description in every list item; conversely, hiding all comparison data in the detail page can force the client to make too many calls.

## 13. Make data easy to interpret and reuse

API consumers can include developers, other applications, analysts, and quality engineers; their experiences differ, but each depends on data that is findable and interpretable. A usable contract should not make consumers guess a unit, status code, or time zone. Use clear names and consistent casing. Limit provider-specific abbreviations. For an enum, keep values stable and explain their meaning; do not make consumers infer it from a UI label that might be translated.

Consistency also needs to hold across related operations. The book illustrates this with SOCNET: adding a friend requires a `userId`, while messaging that same person requires a `friendId`. If both fields identify the same person, consumers have to remember and translate two conventions. Keeping names and meanings stable across operations reduces that translation work and the chance of mistakes.

API design also affects the end-user experience. A message such as “Can’t create the account” is too vague to explain what happened. An error contract should help an application present useful, consistent information; the note on [API Errors and Problem Details](/en/notes/go/api-errors-and-problem-details/) explains the error structure in detail.

### API experience involves more than the caller

The direct caller is often a developer, but API experience also affects applications, data analysts, testers, and decision-makers evaluating whether an API fits their needs. A private API does not become easy to use merely because its consumers have few alternatives. Hard-to-find documentation, a multi-step flow, unclear pricing or terms, difficult credential setup, unsuitable security, or slow data can all reduce adoption and affect end users. Consider the whole journey: finding the API, understanding how to call it, obtaining credentials, making a request, and using the result in an application.

The book describes user experience as the overall perception and interaction a person has with a product or system. For an API, design is important but is not the entire experience: documentation, reliability, terms, and integration all matter. An endpoint can return correct data and still make consumers work harder if its names are obscure, a simple action requires six operations, or an error code and message do not say which data is missing. A clearly named operation and an error that identifies the missing `phone number`, for example, help an application explain the problem more specifically.

### User-friendly data meets a real need and reduces work

Before adding a property, ask what the consumer is trying to accomplish. The book uses a car-rental API: users need to find vehicles available for rent, so returning data about every vehicle at a shop can make the payload larger and blur its meaning. Consumers should also see concepts that fit the public domain; a name such as `shopLocation` is often easier to understand than an internal term such as `businessAreaReference` when both refer to the shop’s location.

Once you know which data is needed, make it easy to find and interpret. `la` or `lo` does not say what a value means. `latitude` and `longitude` are clearer; grouping them in a `location` object also tells readers that the values belong to one concept. Structure helps only when it represents a real domain relationship: do not group fields merely because they happen to be calculated together.

A contract can also provide ready-to-use data so consumers do not have to perform unnecessary transformations. For example, a full address may let an application find a place directly instead of converting coordinates to an address itself. But “add it for convenience” is not a universal rule: if consumers need only the address, coordinates may be unnecessary; if both forms are returned, they need clear meanings and consistent values. Balance consumer value against the provider’s work to maintain the data.

### Use consistent representations and choose standards deliberately

When the same location appears in multiple resources or operations, keep its field names, representation, and units consistent. One model might use `place` as an array of degrees, minutes, and seconds, while another uses `location` with decimal coordinates; consumers then have to remember two contracts for the same fact. A clearly named object helps people find the data, but the right object still depends on the API’s concepts and consumers.

Standardization lets systems exchange data without guessing its structure. The book uses ISO 3758 laundry-care symbols and GeoJSON as examples. A GeoJSON point can be represented as `{"type":"Point","coordinates":[-73.9857,40.7484]}`. Under [RFC 7946](https://www.rfc-editor.org/rfc/rfc7946.html), coordinates use decimal degrees and the first two elements are longitude followed by latitude; reversing them changes the location. A domain or widely adopted standard is usually preferable to inventing a new format, but a format familiar to software is not necessarily the easiest representation for every person. Choose according to the systems that must interoperate, and state the format and units in the contract.

### Treat user-friendliness as a review after the model does its job

Do not try to settle every representation choice at the first step. Start by identifying the resource and data needed for the API to do its job. Then review names, types, grouping, granularity, units, and standards so consumers can find, understand, and use the data more easily. When designing operations, revisit the other locations too: paths, headers, queries, request bodies, responses, and errors. A good model cannot make a difficult operation easy by itself.

This is a refinement pass, not a reason to ignore user experience. New information from consumers may require a model change, and constraints such as performance, security, or implementation can influence the choice. The goal is a deliberate balance: the API should do the right job, be easy to use, and work with other systems.

Add supporting data when it reduces duplicated logic but remains explainable. For example, if a consumer needs the remaining allowance, returning a calculated value with its unit or the source rule might be more useful than making every client reproduce subscription logic. But a precomputed field needs semantics: when was it calculated, how stale can it be, and can it be used to decide a new transaction?

Common standards such as currency codes or date/time formats can help two systems understand each other. Choose a standard for the domain and its users. A global standard identifier can sometimes be too complex or reveal information; an API can keep a stable internal ID alongside an external identifier if consumers genuinely need both.

### Choose data that is simple but still useful

A system may store several kinds of balance: a ledger balance, an available balance, one that accounts for pending transactions, or values for specialized use cases. Returning all of them does not automatically improve an API; each choice asks consumers to understand and select the right formula. Start from the need you identified. If most consumers need only the common balance, one clearly defined `balance` may be easier than a `balances` collection with several hard-to-distinguish calculations. If advanced users genuinely need variants, expose them with clear names and meanings. “Simple” does not mean removing essential data.

### Add context so consumers do not have to guess

The number `123` does not say whether it means 123 euros, dollars, or another unit. A currency code makes the value interpretable and verifiable:

```json
{
  "balance": {
    "amount": 1234.5,
    "currency": "EUR"
  }
}
```

[ISO 4217](https://www.iso.org/standard/64758.html) defines three-letter alphabetic currency codes; a code such as `EUR` or `USD` is clearer than the context-dependent `€` symbol. A default may help the most common group of users, but the contract still has to state which value applies and when a consumer must provide another choice.

### Return processed data when it reduces consumer work

A banking API might return `safeToSpend` instead of asking every application to add the balance to an overdraft limit. This field is useful only if its business meaning is defined: which limit is included, whether pending transactions have been deducted, and what time the value reflects. If the provider has not accounted for unprocessed transactions, an application may mistake the amount available to spend. A precomputed value reduces repeated consumer code but puts responsibility for explaining and maintaining the calculation on the provider.

### Choose identifiers for the users and systems that must connect

An internal UUID can be unique but difficult for people to read, remember, or find in another system. An account number may already be familiar to customers and the bank’s systems; an IBAN is a standard format used more broadly across institutions. Recognizable identifiers make data easier to connect, but security can be a reason to choose a different one. If consumers need several identifiers, represent them as separately named fields instead of making one value serve every purpose.

An identifier is not a quantity to calculate with. An account number may begin with zeroes, such as `0001234567`; its characters and length must be preserved, so a string is a better type than a number. A name such as `accountNumber` helps consumers avoid confusing it with money or a count.

### Use types and formats consumers can understand

Values used in calculations should remain data, while commas, decimal separators, and currency symbols belong to the application’s locale. `"€1,234.5"` is a formatted string; a consumer that needs to add or compare it must parse it again. An API can return a numeric `amount` and a separate `currency`, leaving each application to present them for its users’ locale.

Likewise, codes such as `1`, `7`, `xbt`, or `tvp` do not explain an account type by themselves. When possible, use descriptive words such as `checking` and `savings`. When short codes must remain because many systems exchange them, include a readable label or a way to look up the code; do not ask consumers to guess.

Date and time data also need a clear representation and unit. ISO 8601 supports a date such as `1982-12-20`, a date-time such as `1982-12-20T10:31:00Z`, and offsets such as `+01:00`; `Z` denotes UTC. A Unix timestamp may use seconds or milliseconds, so a bare number without a unit convention is easy to misread. Use UTC when there is no business requirement for local time; if local time matters for audit or regulation, document the offset or other necessary information. [ISO 8601-1](https://www.iso.org/standard/70907.html) also defines durations such as `P2Y3M5DT1H30M5S`—two years, three months, five days, one hour, thirty minutes, and five seconds.

### Defaults must not blur what the data means

The Chapter 9 exercise shows a blood-pressure record with no measurement time or unit while the response supplies a timestamp and `mmHg`. Before adding a value, identify which event the server-generated timestamp describes. `recordedAt` may mean when the server received and stored the record; it does not prove that the measurement happened then. If a caller sends an older measurement, accept a separate `measuredAt` or make the timestamp’s origin explicit.

A unit is part of meaning too. The numbers `120` and `80` are insufficient if consumers cannot tell whether they are `mmHg` or something else. Put one unit at the measurement level when every value shares it, or attach a unit to each quantity when they can differ. If the server normalizes a unit, document the conversion and return the normalized unit. If omission invokes a default, define its scope so the caller does not infer that the server knows something it was never sent.

The same rule applies to time and workout measurements. `2024-12-20` is a calendar date; it does not establish a timezone or day boundary. `1734669900` does not say seconds or milliseconds unless the field name and schema define it. `duration: "45 minutes"` and `distance: "3.5 kilometers"` are readable but awkward for machines to process. Choose explicit types, such as an RFC 3339 timestamp or an epoch with its unit declared, duration in seconds or another specified standard, and a quantity with a value and unit. If a date-only filter is used, define whether the start and end dates are inclusive and which timezone applies.

### Group data so readers can see how it relates

An object can make fields that describe one concept visible as a group. For example, `overdraftFacility` can contain the `active` state and `limit`, while `balance` can contain `amount` and `currency`. Grouping data with an object or another suitable structure helps readers find and browse it when that relationship is meaningful in the domain.

Ordering fields in documentation or examples helps readers scan the content, but JSON object key order is not contract meaning: [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html) defines an object as an unordered collection of name/value pairs. Consumers should not rely on field order to interpret data. Prefer clear names, relationships, and structure; display order is only a reading aid.

### Use an array when the data is genuinely a list

An array fits when several elements share the same role and the number of elements can vary. In the bank-account model, a value-date balance and an expected balance are both balances, but have different types and dates. Flattening them into properties such as <code>valueDateBalance</code> and <code>expectedBalance</code>, then adding <code>balance3</code> when a new kind appears, makes the model harder to browse and extend. A list makes the multiplicity explicit and gives each element a common shape:

    {
      "balances": [
        {
          "type": "value-date",
          "default": true,
          "balance": { "amount": 2501, "currency": "EUR" },
          "date": "2024-01-28"
        },
        {
          "type": "expected",
          "default": false,
          "balance": { "amount": 2600, "currency": "EUR" },
          "date": "2024-01-29"
        }
      ]
    }

The <code>type</code> property explains which kind of balance each element represents; <code>default</code> marks the default choice; the <code>balance</code> object keeps the amount beside its currency; and <code>date</code> gives the value its time context. These properties do not acquire business meaning just by appearing in JSON: the API must define the allowed types, how many elements can be the default, and what the date means.

JSON arrays are ordered, but a schema does not by itself tell consumers what that order means. If the API requires the default element first, ascending dates, or descending relevance, document the rule in the contract and keep it consistent across responses. If order conveys nothing, consumers should use <code>type</code>, <code>date</code>, or an identifier instead of an element’s position. Objects do not give property order that same meaning.

### Keep data that is relevant; do not optimize the field count

A model does not become user-friendly merely because it has fewer properties or less nesting. The useful question is whether each property helps a consumer complete an identified task. Figure 8.16 uses a Bank Account with about 30 properties and a maximum depth of three to show that size alone is not enough to call a model too large. We still need to ask what each value is for.

In that example, the IBAN, account number, account type, and name help describe the account; <code>safeToSpend</code> serves the need to know how much can be spent. Subject-matter experts found no clear use for the creation date in the initial need, so it can be removed. Do not delete fields randomly just to reduce payload size: first ask business users and consumers about current purposes, likely future needs, and the cost of maintaining the data. If a field helps no interpretation, operation, or decision within the API’s scope, it only distracts readers.

### Choose embedded lists by size and consumer access patterns

A small, bounded list that is usually read with its parent can live inside that resource. For example, an account may have only a few current balance types; returning them with the account avoids another call without making the response grow significantly.

Transaction history is different: its size can grow continuously, consumers often need filtering by date, sorting, or pagination, and transactions have their own business meaning. Putting the entire list in every account response makes the response larger over time and gives consumers no way to retrieve only the portion they need. Model history as a separate resource or collection with operations for filtering, sorting, and pagination. If one use case needs only a few recent transactions that affect the amount that can be spent, a clearly bounded summary may fit; do not present it as the complete transaction history.

These criteria are prompts for analysis, not mechanical thresholds. Even a short list may belong to a separate resource if it has an independent lifecycle or access rules; a nested group can still make sense when it is small and always used with its parent. Choose according to use cases, expected size, query needs, and domain relationships.

### Embed a related resource at the level needed for the next step

When a related resource appears in another model, it can be represented by an identifier, a summary, or a complete model. Ask what the consumer will do after receiving the response. If it only needs to know that a relationship exists or pass an identifier to another operation, an ID is enough. If a screen needs the account owner’s name immediately, a summary with <code>id</code> and <code>name</code> can avoid another call. If consumers almost always need another call to retrieve the information required, returning a complete model or a suitable summary may be more efficient.

Figure 8.18 illustrates two Bank Account relationships: the <code>owners</code> list and <code>overdraftFacility</code>. An overdraft-facility ID is enough when consumers only need to know which facility is linked; if they need the terms, limit, or status while viewing the account, an ID alone forces another call and data join. For account owners, a list of IDs may not tell a consumer who those people are; a banking-advisor screen may need a summary with names. Do not send the complete model by habit: every extra field still needs a reason, access rules, and update semantics.

Too little embedded information can slow the API and hurt end-user experience because the application must make more operations to get an answer. Too much increases payload size, repeats data, and creates more chances for stale values when the resource changes. Choose an ID, summary, or full model based on what the consumer does next, not only on how the resource is stored in the database.

### Finalize names after the concepts and structure are clear

During the first pass, temporary names can help a team identify a concept, such as “overdraft facility active.” Once the team agrees that it is a Boolean state, how it fits into an object, and which data will actually remain, choose the final name. Debating camelCase or abbreviations too early can slow down domain understanding; leaving temporary jargon in production makes consumers decode it.

Good names are simple, clearly organized, concise, and still meaningful. Order words from the broader concept to the specific detail: an <code>overdraftFacility</code> object can contain <code>active</code> and <code>limit</code>. There is no need for <code>activeBln</code> when the Boolean type already communicates the data kind, or to repeat the <code>overdraftFacility</code> prefix in every child property. Avoid hard-to-decipher abbreviations such as <code>ACTBLN...</code>; keep a shortened form only when domain users genuinely understand it. For multiple words, casing helps readers see boundaries; camelCase and snake_case can both work, but the API should follow one convention consistently.

Names should also have an understandable order. Put the parent concept or broad scope before the specific child, and remove words that add nothing because the object context already makes them clear. Do not shorten a name until it loses its domain meaning, and avoid provider-internal vocabulary that consumers do not know. When several properties repeat the same prefix, check whether they belong in an object named for their shared concept.

### Use standards when they fit the need

Consistency can be considered at several levels: within one API, across an organization’s APIs, within a domain or industry, and across a wider ecosystem. Look for an existing model or standard before inventing a format. The book names ISO 20022 as a possible source of banking models. But being standardized is not enough: the standard must meet consumer data needs, and its complexity must not make the data harder to understand. When no standard fits, reuse an established pattern in the API or domain instead of inventing a new one for every endpoint.

Identifiers need to remain consistent across models that refer to the same resource. If Bank Account uses an IBAN to identify an account in related cases, Money Transfer should not sometimes use the IBAN and sometimes a different account number without explaining the relationship. An IBAN may help exchange data across institutions; an internal ID may fit better within one system. Not every identifier needs a global standard, but the API must decide whether two values identify the same thing and keep that representation consistent.

An identifier property should also make clear which resource it identifies. In a resource’s own representation, <code>id</code> is usually easy to recognize; when referring to another resource, a name such as <code>ownerId</code> distinguishes it from <code>accountId</code>. Do not use <code>ownerRef</code> in one operation and <code>ownerId</code> in another when both carry the same identifier. A stable convention helps consumers find the right ID without guessing whether it is a reference code, an external key, or the current resource’s identifier.

Each decision sets a precedent for later models. If an account creation date uses an ISO 8601 string but a money-transfer execution date is a Unix timestamp with no unit, consumers must remember two representations for the same kind of fact. If an account number has leading zeroes, every place must preserve it as a string; if an amount is grouped with an ISO 4217 code in one object, transfer models should reuse that representation. Record agreed choices as design guidelines so others apply consistent names, types, formats, and structures instead of deciding again for each endpoint.

### Data received from elsewhere is still a copy

On the web, the same fact may exist in several services, caches, and indexes. Do not treat “single source of truth” as one global server that controls every copy; identify **which service owns and validates each fact**. The service holding the authoritative data decides its schema, validates writes, and may reject one. Another consumer cannot make it accept data just because a request was sent.

When a service owns data, ownership also brings responsibility for integrity. It should know who requested a read, who sent an update, and what happened to that update; logs of reads and writes help trace evidence during a dispute or failure. Every write path must enforce the domain rules where the data is owned. A client can send a JSON value with the expected shape and still be rejected because it violates a domain invariant.

A local cache makes reads faster and reduces network dependence, but it is still a copy. The contract should say which source updates the value, how fresh it needs to be, and which operation must confirm again with the owner. Reading the latest source on every request can add latency and spread an outage to consumers; a local copy can be stale. Choose based on the cost of stale data, and communicate freshness when a consumer needs it to make a decision. If freshness determines correctness, the consumer needs to consult the owner before acting; a cache fits better when the system accepts a stated delay.

Reads and writes across several sources have different failure boundaries. An aggregate read can be slow or incomplete when a source does not respond. A write to the customer service can succeed before the billing service rejects its write; the customer has changed while billing has not. No distributed transaction automatically reverses the first change. Record each outcome, then decide according to the business invariant: compensate the customer change if reversal is still safe, or retain the partial state and run reconciliation. The Cookbook also recommends making updates and deletes reversible for a limited period; this is a recovery policy that needs explicit retention and access rules, not a promise that every operation can be undone forever. See [Workflows, Progress, and Compensation](/en/notes/go/api-hypermedia-workflows-and-progress/).

### Data is evidence of an action, but retain the right amount

A create or update produces data; viewed in reverse, data is evidence left by those actions. A useful record keeps enough context to answer who requested what, whether the service accepted or rejected it, and which data changed. The Cookbook treats a complete HTTP exchange—request and response metadata plus bodies—as the most direct evidence of a web action. HAR groups exchanges in a document; `message/http` and `application/http` are two media types defined for HTTP messages.

The two media types are not interchangeable: `message/http` encloses one HTTP request or response; `application/http` encloses a pipeline of one or more requests or one or more responses, without mixing the two kinds in one pipeline. RFC 9112 still defines both, and IANA still lists them. RFC 9110 removed the normative requirement to use `message/http` for a `TRACE` response; it did not remove the media-type registration. See [RFC 9112 §§10.1–10.2](https://www.rfc-editor.org/rfc/rfc9112.html), [RFC 9110 §9.3.8](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.8), and the [IANA Media Types Registry](https://www.iana.org/assignments/media-types).

Raw exchanges preserve detail but are difficult to query efficiently. A derived table or index can make searches by actor, resource, or status faster, but normalization can discard headers, ordering, or the original data. Treat it as a query-optimized representation, not a perfect substitute for the evidence; when an investigation or controlled replay needs the original, retain a link to the exchange. Replay can repeat side effects, so do not assume it is safe merely because the request was recorded.

Preserving requests and responses can also retain tokens, personal information, or business secrets. Full-message logging needs a clear purpose, access control, redaction, encryption, and retention period. If the raw body is unnecessary, keep an operation ID, authenticated actor, resource/version, time, status, outcome, and references to downstream steps instead. Choose the detail level by balancing investigation needs, query performance, privacy, and storage cost.

### The outside contract is not the inside storage model

Consumers rely on the resources, properties, and outcomes an API publishes; they do not need to know which tables, collections, or storage system hold the data. A provider can assemble one resource from several tables, keep several properties in one collection, or change its database while preserving the meaning and behavior it promised. The read/write interface is what must remain stable for consumers. On p.67, the Cookbook illustrates this with `user`, `job-type`, and `job-status` resources: these are public representations, not a schema the provider must persist as-is. The provider can reorganize internal data as long as it preserves the contract consumers use.

Recipe 6.1 extends the same boundary to storage technology and query syntax. An interface should describe what the consumer needs to accomplish, such as `updateCustomer` or `findUnpaidInvoices`, rather than asking it to call `writeToDB` or submit SQL. If the provider moves from SQLite to a GraphQL-backed service, clients can continue when the operation keeps the same meaning and result. A stable public API does not mean the implementation stands still; it means the provider owns the mapping from the contract to each new implementation.


### One write can group related data without exposing the schema

Recipe 6.3 uses a person with multiple addresses. The client sends one flat representation containing the fields needed for both the person and the address; the API validates the relationship and maps that message to the appropriate storage operations. The response can return a link or form to “add another address,” so the client can continue without knowing which table stores an address. This is the shape of the public contract, not a requirement that the database store everything in one record.

For relationships among entities such as a company, contact, and sales representative, a request can carry all data for two new entities while sending only a reference ID for an existing sales representative. The owning service decides whether that is a foreign key in a relational database or whether it must read and embed the data in a document store. One HTTP request does not make its internal writes one transaction: if the company write succeeds and the contact write fails, use a local transaction when possible or define a clear failure and recovery contract. The example uses `Promise.all` to run two writes; concurrency does not create atomicity.

A form client might use a hint such as `class="company"` to group fields before submission, but the book calls this “leaky”: the hint reflects how the provider groups data and can become wrong when its storage model changes. Clients should depend on public relationship meaning, not table or collection names. Keeping the complete submitted request can help investigate a client cancellation, but sensitive values need redaction and an explicit retention period.

### Reads and writes may need different priorities

Reads and writes often face different risks. An aggregate read may wait for several services; each additional source adds latency and another point that can fail to respond. A cache near the consumer reduces waiting and network dependence, but its result may be stale. Decide based on the consequence of stale data, then communicate update time, freshness, or how to check again when consumers need that information.

For a large report or a slow query, the API can separate request acceptance from result generation: accept the request, return a status resource for the consumer to follow, and expose the result when it is ready. This is one option for a long-running operation, not a reason to make every read endpoint asynchronous; see [job resources and progress](/en/notes/go/api-hypermedia-workflows-and-progress/). A person may accept waiting briefly for a report, but in a machine-to-machine flow, one slow service can keep dependent steps waiting. The book’s latency figure is contextual, not a general service-level objective.

Writes must preserve invariants at the service that owns the fact. Sending a write does not guarantee that the owner will accept it; if one operation writes to several services, one may succeed while another rejects the change. Record each step’s outcome and handle the partial state with safe compensation or reconciliation. Reducing the number of write targets reduces failure boundaries, but does not replace a clear definition of the business outcome when a failure occurs.

### A public query is not the storage language

An API filter answers a bounded consumer question; it does not need to expose SQL or a search engine’s syntax. SQL commonly answers which stored rows satisfy data predicates. An information-retrieval query (IRQL) commonly searches documents through an index or a reference to a document store and may rank relevance, so the “top results” are not necessarily a complete set of facts. A service can translate one external contract into a database query or a search index internally. If the index updates later than the write source, communicate the freshness and limits of search results. The note on [API filtering, sorting, and pagination](/en/notes/go/api-pagination-filtering-sorting-and-limits/) develops the consumer query contract.

Publish the smallest query capability that still answers the consumer’s question. A named link or form such as `unpaid30` can lead to a clearly defined result set; a general `unpaid` query with a `days` input is more flexible, but the provider must define its valid range and what omission means. Making `days` required can force a contract change later; a documented default can keep the input smaller, but it adds provider logic and still needs clear semantics. A general query language is not free: it can couple clients to the data model its expressions expose.

### Distinguish a query language from an API specification

The Cookbook uses IRQL as a broad label for ways to query outside a database, but its examples on p.69 serve different purposes. **GraphQL** is an API query language and execution runtime; its schema and resolvers connect fields to code or existing data, so GraphQL is not a database. **SPARQL** queries RDF graphs. **OData** defines a protocol and URL conventions for REST-based data services, including query options a service supports. **JSON:API** specifies how clients request and servers return resources; it reserves the **filter** query-parameter family for filtering but leaves the strategy to each implementation. These are not four equivalent search engines or databases. See the official definitions: [GraphQL](https://graphql.org/learn/introduction/), [SPARQL 1.1](https://www.w3.org/TR/sparql11-query/), [OData 4.02 URL Conventions](https://docs.oasis-open.org/odata/odata/v4.02/odata-v4.02-part2-url-conventions.pdf), and [JSON:API 1.1](https://jsonapi.org/format/).

The page also describes MongoDB as a “SQL-based” option; that classification should not be retained. MongoDB’s current documentation describes it as a document database: [MongoDB Manual](https://www.mongodb.com/docs/manual/). The product examples reflect how the author illustrated the topic at the time of writing; the durable point is that a public contract can remain stable while a provider changes its internal storage, indexing, or search implementation.

### Let output data help predict valid input

An operation's request model should correspond to the data it creates or updates. For example, if account creation returns an `AccountModel`, properties users are allowed to provide will often use the same concepts and representation. That helps consumers predict what to send and helps the team notice missing fields. But output is not a list of fields that may all be written: IDs, server-managed status, calculated balances, and read-only data still have to be excluded from input. The operation's write permissions and business rules determine exactly which fields it accepts.

Filters should also reflect data consumers can understand from the resource. If users need to filter transactions by currency, the transaction model needs to represent currency clearly; otherwise, a consumer cannot tell which fact the filter applies to. A field appearing in a response does not automatically make it filterable or sortable — the API still needs to choose the supported query set and bound its cost.

### Reduce inputs with explainable defaults

Require the client to send a value only when the client knows and chooses that value. For a transfer, the source, destination, and amount usually require a user's choice; currency might be derived from the source account if the contract clearly says that the transfer uses that currency. If currency conversion is allowed, the server should not choose a currency on the user's behalf. Likewise, instead of requiring an enum `type` for “immediate,” “scheduled,” or “recurring,” the model can represent the execution date and frequency; require frequency only when the user selects a recurring schedule.

A default is safe only when it expresses an intentional choice whose effect the consumer understands. Defaulting a start date to today or omitting an end date for a recurring schedule can fit the contract if it clearly says that omission means “continue until the user stops it.” But do not default a transaction's execution time to the server's receipt time when processing could take minutes or hours: the server could change the user's time intent. Distinguish required, derivable, defaulted, and server-calculated values; document each meaning instead of treating all of them as the same kind of optional field.

## 14. Evolve a schema without making consumers guess

A long-lived schema needs room to change. Put evolving values in separate properties, keep names and types stable, and define how unknown values are handled. For optional data, decide whether missing means “unknown,” “let the server choose a default,” or “not applicable.” Do not reuse one empty value for several meanings.

When adding a field, use a compatibility-aware sequence: identify old and new consumers; update the server to accept or emit the optional field; update clients so they can ignore unknown fields; publish documentation and generated code; observe traffic; only then consider making the field required or retiring an old one. If data needs migration, you can read both fields for a while, write the new one, migrate consumers, and then remove the old field.

A validator strict with <code>additionalProperties: false</code> can catch typos, but can also prevent a client or server from extending a message by adding a field. Allowing unknown fields can help evolution, but do not silently accept unbounded data: request size, authorization, and sensitive fields still need controls. Choose a policy for the schema's role and threat model, document it in the contract, and verify the actual behavior.

## 15. One update from request to outcome

Suppose the initial state of <code>u-482</code> is:

```json
{
  "id": "u-482",
  "displayName": "An",
  "bio": "Enjoys hiking",
  "emailNotifications": true,
  "weeklyBudgetCents": 5000
}
```

The client wants to disable email and set the spending cap to zero. It sends this patch:

```json
{
  "emailNotifications": false,
  "weeklyBudgetCents": 0
}
```

The server first reads the media type and parses the JSON. Then the schema checks that the body is an object, the two fields have the right types, the number is non-negative, and the patch does not contain an ID in the set of fields that can be changed. The decoder preserves both <code>false</code> and <code>0</code> instead of treating them as missing. The service checks whether the caller may edit the profile and whether a zero limit is valid for the plan. If every condition passes, the server updates the two fields; <code>bio</code> and <code>displayName</code> remain unchanged.

Now the client wants to clear the biography. With Merge Patch, it sends:

```json
{"bio": null}
```

The patch format interprets null as removal. The server checks that this operation allows clearing the biography, applies the update, and returns a representation according to its published response convention. If we change the condition to <code>"emailNotifications": null</code>, the schema rejects it because that boolean is not nullable. If we instead send <code>{}</code>, no field changes; the API may accept a no-op or reject a request with no changes, but it must describe that choice.

This trace keeps each layer distinct: the media type defines patch semantics; the schema checks shape; the decoder preserves required distinctions; the service decides permissions and business rules; the response reflects the result through the wire model rather than a table structure.

### JSON Patch can target one array item when Merge Patch would replace the array

Merge Patch treats an array as one value: sending `addresses` replaces the old array. If the client only wants to change the city of the first address, it must send the whole list again. JSON Patch uses an ordered sequence of operations, each targeting a location with JSON Pointer:

An endpoint must publish which formats it accepts. The client sends the correct `Content-Type` for the document—for example, `application/merge-patch+json` or `application/json-patch+json`—because the media type determines the body's meaning. RFC 5789 defines `Accept-Patch` so a server can advertise supported patch formats; the format still has to be checked alongside resource and path permissions.

```http
PATCH /owners/123 HTTP/1.1
Content-Type: application/json-patch+json
If-Match: "etag-715"

[
  {"op": "replace", "path": "/addresses/0/city", "value": "Lyon"}
]
```

`/addresses/0/city` follows the `addresses` property, array index `0`, and then `city`. Array indexes start at zero; removing an item shifts the indexes after it. For an `add` to an array, the path `/-` means append after the final item. In JSON Pointer, `~` is written as `~0`, while `/` inside a property name becomes `~1`. JSON Patch defines `add`, `remove`, `replace`, `move`, `copy`, and `test`; operations run in order against the result of the preceding operation. For example, appending to an array and then testing the next index can produce a different result if the operations are reversed.

The server must publish and validate the media type, permitted paths, value types, and resource permissions; a syntactically valid path does not mean the caller may change that field. Under PATCH semantics, the entire patch document is applied atomically: if an operation fails, the server must not leave half of the patch applied. A patch can depend on the starting state; `If-Match` with a strong ETag can reject a change based on an old representation, but only if the server actually checks that validator. PATCH is not inherently idempotent: appending the same item twice can create two items. If the API needs only a few stable changes, named business operations are often easier to validate and explain than a general patch language.

JSON Patch is useful when changing a small part of a nested object or array and the caller needs to describe the exact operation. In return, the client must construct paths and indexes in the correct order, the server must validate several operation forms, and failures within a sequence are harder to handle than a simple object. Choose based on representation size, update frequency, concurrency, and the complexity both sides can operate.

## 16. Self-check: does optional mean nullable?

No. “Optional” usually means the property may be absent from an object. “Nullable” means the value null is accepted. These are separate conditions. In JSON Schema, a property can be optional but accept only a string when present; to accept both string and null, the schema must allow both types.

In an update request, absence can also mean “keep unchanged”; null can mean “clear”; false and zero can still be values to apply. The exact meaning depends on the operation and media type. Before writing a Go DTO, make a state table for each field that needs to be distinguished, then choose an appropriate decoder and validation approach.

## 17. Transfer question: what happens if a new client adds a field?

Suppose a new client sends <code>"timeZone": "Asia/Ho_Chi_Minh"</code>, while an old server does not know that field. There is no single right outcome for every API. If the old server ignores the field, the update may succeed without applying the time-zone choice. If the server rejects unknown fields, the client receives an error and may choose a fallback. If the field affects billing, silently ignoring it could produce the wrong result.

So choose the contract based on business impact: which fields can be ignored, which must be understood, and what should a client do when a capability is unavailable? If the client needs certainty, use version or capability negotiation, or an operation with a clear result, instead of guessing from a successful request. Before changing a schema, check strict clients, generators, and deployed servers too.

## 18. Review models against real use cases

A model is not complete merely because its JSON is valid or because it contains every database column. Trace a use case from the data a consumer knows, through the request, to the point where the response is used. Each review should answer three questions:

1. **Where can the consumer obtain every input?** If a create operation needs an ingredient ID, the use case must let the user select or search for that ID. Do not require a client to send a value the API has not made discoverable.
2. **Which parts of the output will consumers use?** Check the current screen, the next task, and other consumers with a sound reason to use the data. Add missing business facts; remove fields that only have internal meaning. A complete detail model may be too large for a list.
3. **Which business errors can occur?** Work with an SME to list errors for create and update, then make their causes clear enough for consumers to respond. “Invalid information” may need to be refined into a negative price, a value above a limit, or a specific business rule. The error shape, status, and consumer behavior are covered in the [API errors note](/en/notes/go/api-errors-and-problem-details/).

The review may reveal a missing field, relationship, workflow step, or operation. For example, adding a product to a catalog requires a category, but users cannot invent a value the system has not let them select. After consulting an SME, we may discover a “Select a category” step before “Fill the catalog,” and a product-search operation needed by people buying from the catalog. This checks a model against agreed capabilities; it is not a goal to expose the entire domain.

### A “do” operation can return a business result

An operation that performs an action does not have to be modeled as an endpoint named <code>/do</code>. If its result is a business concept, such as an execution, we can use <code>POST /executions</code> or <code>POST /results</code>. The complete result resource contains an ID and the inputs and outputs; the creation body contains only the data needed to perform the action. A consumer can use the ID to read or reference the result later.
An action resource such as <code>POST /do</code> can also accept input and return a result directly. Its output does not need a resource ID, but should retain the input and output needed for consumers to see which data produced the result. If the result has a lifecycle, is stored or queried, or needs further relationships, a clearly named business resource such as <code>Execution</code> or <code>Translation</code> often communicates more. Choose based on the concept and use case.

### The same name does not guarantee the same concept

A catalog <code>Product</code> and a product added to a cart are related, but they are not necessarily the same resource. A catalog product describes an item for sale; a cart line may also have a quantity, a selected price, and purchase state. Calling the second concept <code>CartItem</code> avoids implying that both data shapes have the same meaning just because they concern a product. They can still share part of their data, such as nesting a <code>CatalogProductSummary</code> in a <code>CartItem</code> response.

Before reusing a name or schema, ask an SME whether the concepts share meaning, change rules, and lifecycle. If they differ, use a distinct name or a clearly scoped nested model; reuse common data only where it helps consumers.

### Four use-case checks

| Use case | What to change or keep | Design lesson |
| --- | --- | --- |
| Read and search movies | A detail response lacks <code>stars</code> even though it is a primary movie property. The search summary lacks <code>id</code>, so consumers cannot open the resource; <code>music</code> may be secondary data that a list does not need. | Details and lists may need different models; each list item still needs an identifier for the next step. |
| Create a recipe | A <code>POST /recipes</code> body should not supply the server-managed <code>id</code> and <code>creationDate</code>. Users must be able to select ingredient IDs; if no step does that, the API needs an ingredient search or list operation. | Tracing inputs backward can reveal a missing use case or operation. Listing 5.3 prints keys such as <code>id</code> and <code>quantity</code> without double quotes; if used as literal JSON, those keys need valid JSON syntax. |
| Read a workout | Keep its ID, workout type, and duration. Distance and date can remain meaningful business data even when the current screen does not display them; another consumer may need them. <code>lastDbSync</code> looks like an internal synchronization detail and generally does not belong in a public model. | Do not derive a model from one UI alone, and do not leak implementation details into the API. |
| Rent and maintain cars | A rental customer chooses a car line or model, while a mechanic needs data about a specific vehicle such as mileage, condition, and inspection history. One <code>GET /cars/{id}</code> operation with one large model does not naturally serve both jobs. | Split the fitting resources and use cases—for example, <code>CarModel</code> for rental selection and <code>Car</code> for a physical vehicle—then reuse common data where it has the same meaning. |

These checks do not require every API to use exactly these fields or resources. They show how to find a missing identifier, undiscoverable input, a field serving only one screen, or two concepts forced into one model. For a product, for example, size may be important even if no current endpoint returns it; a description may still be essential business information even when a wireframe omits it. Conversely, wording such as “10% off Fridays from 4 to 7 p.m.” can expose the provider's promotional perspective, while grouping <code>description</code> and <code>keywords</code> into a summary just because the current UI groups them may not work for other consumers. After a change, recheck each affected operation and state the boundary between data consumers need and provider details kept private.

### Chapter 8 summary: review the data as one contract

The chapter summary brings the decisions together as a practical review:

- Users expect an API to be easy to understand and use. Names, data, and operations affect the work of developers and applications.
- First make sure the model has the right data for its use cases. Then take a second design pass to improve clarity and interoperability; apply that pass to paths, parameters, headers, requests, responses, and errors.
- Return data that is sufficient and useful. Supporting or precomputed values can help consumers, but their units, meanings, and limits must be clear.
- Use strings for identifiers whose characters must be preserved; do not turn numeric values used in calculations into formatted strings. Hard-to-read codes need labels or a lookup rule.
- Choose a consistent date/time format, and add precision, time zones, or offsets only when the business need requires them.
- Use objects for properties in one concept and arrays for elements with the same role. If array order has meaning, document the sorting rule; object-key order is only for presentation.
- Evaluate each field by relevance, not by counting properties or nesting depth.
- For an embedded resource, choose an identifier, summary, or complete model according to the consumer’s next step. Move large searchable or paginated lists to a separate collection or operation.
- Name concepts in a later pass, after their meaning, type, and structure are clear. Prefer familiar words and a broad-to-specific hierarchy; remove prefixes, type suffixes, and unnecessary words without losing meaning.
- Reuse a suitable model or standard at API, organizational, domain, or industry scope; check complexity as well as user needs. Internal consistency still helps when no broader standard fits.

### Exercise 8.1: make flight data easy to compare

The book asks us to use an actual flight comparator as a “virtual SME” to find the data travelers need to compare. The listing contains a flight number, numeric airport values, epoch times with no unit, an <code>endTime</code> field, a numeric cabin class, and a price where <code>taxes</code> is a string while <code>discount</code> is an unexplained decimal.

| Existing data | Question to resolve | How to make it clear |
| --- | --- | --- |
| Numeric <code>departureAirport</code> and <code>arrivalAirport</code> | Are these internal IDs or airport codes consumers know? | If they are IDs, name them <code>departureAirportId</code>; if they are cross-system codes, use a clearly named code and define its convention. Choose based on how the comparator finds and displays airports. |
| Numeric <code>departureTime</code> and <code>endTime</code> | Are the values seconds or milliseconds? Does <code>endTime</code> mean arrival or something else? | Use clear matching names such as <code>departureTime</code>/<code>arrivalTime</code> and the same time-zone-aware ISO 8601 format, or document the exact epoch unit. |
| <code>class: 56</code> | Can a user understand which cabin this code means? | Use a domain label such as <code>business</code> if that is the vocabulary consumers choose; if codes are required, publish the list and readable labels. |
| <code>base</code>, <code>taxes</code>, <code>discount</code> | Do the amounts use the same currency? Is the discount 10%, a monetary amount, or a factor? Does the price include tax? | Use consistent types and meaningful names, send the currency beside amounts, and define how the total is calculated. Do not make consumers infer meaning from <code>0.1</code> or <code>"50.00"</code>. |

There is no correct final model without asking flight-comparator users how they filter, rank, and choose tickets. The lesson is to use real needs to choose codes, units, times, currencies, and required fields; do not infer meaning from the current names alone.

The appendix solution makes the representation more concrete: pair each airport code with its name; use time-zone-aware ISO 8601 departure and arrival timestamps; rename <code>endTime</code> to <code>arrivalTime</code>; express duration in ISO 8601 form such as <code>PT2H35M</code>; use a readable cabin-class name; and send each amount with an ISO 4217 currency code. A precomputed total can help consumers compare flights, provided the contract explains which charges it includes. This is a useful comparison model, not a required field list for every flight API.

### Exercise 8.2: scope the artist model to its use cases

The book’s artist resource contains a name, biography, genres, albums, and tracks. Name, biography, and genres may suit an artist profile, but the two lists differ in size and relationship: an artist can have many albums, and each album can have many tracks. Embedding every track for every album in each artist response makes the payload large, repeats relationships, and makes searching or paginating difficult.

First ask whether consumers need albums while reading an artist profile, whether each album needs a complete model or only an <code>id</code>/<code>name</code> summary, and whether tracks are browsed by album or across the artist. The profile can return album summaries while album or track lists have separate operations; a track usually belongs to a particular album. If consumers need to paginate, filter, or sort albums or tracks, separate collections make those operations explicit. By contrast, a short, essential genre list can remain on the artist resource. If a list is small, bounded, and always used with its parent, embedding can still make sense. Do not remove <code>albums</code> or <code>tracks</code> merely because they are arrays: decide from the use case, size, relationships, and search needs.

### Exercise 8.3: repair names and relationships in a Book model

The Book listing mixes <code>bookReference</code>, <code>authorCode</code>, <code>name</code>, <code>published_year</code>, <code>authDob</code>, and <code>ctry</code>. The names use different conventions, some are abbreviated, and the model does not make clear which data belongs to the book or the author. Assuming <code>authorCode</code> identifies the author, <code>authDob</code> is the author’s date of birth, and <code>ctry</code> means publication country, a clearer representation could be:

    {
      "id": "B12345",
      "title": "The Eternal Champion",
      "author": {
        "id": "A123",
        "name": "Michael Moorcock",
        "dateOfBirth": "1939-12-18"
      },
      "publicationYear": 1970,
      "publicationCountryCode": "GBR",
      "genre": "Fantasy"
    }

Here <code>id</code> identifies the Book itself; <code>title</code> is not confused with the author’s name; author data is grouped in <code>author</code>; <code>publicationYear</code> follows one word convention; and <code>publicationCountryCode</code> says which country is encoded. If consumers do not need the date of birth to use the book, omit it; if the author is managed independently or has more data, choose an ID, summary, or separate resource based on consumer flow. If <code>ctry</code> actually means the author’s nationality, move it into <code>author</code> and name it accordingly. The sample is valid only under the stated assumptions; confirm the semantics with a librarian or SME before finalizing the contract.

### Exercise 9.5: one measurement should have one consistent model

The blood-pressure exercise shows why the request and response should not divide the same data in two ways that force consumers to guess. If `systolic` and `diastolic` form one measurement, group them in the same object in both request and response, and state a unit such as `mmHg`; use two separate numbers only if every API consumer has agreed on that convention. For a real-time measurement, `measuredAt` must identify when the device actually measured it. The server’s receipt time is `receivedAt`; it cannot stand in for the measurement time when the network may have delayed the data.

## 19. File content and metadata can have separate lifecycles

A file is more than a string of bytes. An application often needs to know its document type, who supplied it, which application references it, its inspection state, and where it can be retrieved. Keep business description in the JSON model; send bytes through a separate file representation when consumers do not need them in every response.

For example, an application can store a reference like this:

```json
{
  "id": "application-12345",
  "documents": [
    { "type": "residence", "fileId": "file-8b21" }
  ]
}
```

`type` states the business role; `fileId` identifies content managed separately. It does not assert that the file is valid, safe, or approved by a reviewer. Represent those states explicitly if operations depend on them. If a client needs a preview or download, the API can return a URI or a file-download operation; if all data must be sent in one request, the contract can use a `multipart/form-data` representation. That is a wire-format choice, not a reason to make a huge Base64 field the default business model.

Separating metadata and bytes lets them evolve independently: the content can be cached or moved to another storage system while `fileId` remains the reference; replacing the file can update `fileId` without changing the document type. But the separation raises lifecycle questions: which operation may attach a file, whether files can be reused, whether deleting a reference deletes the bytes, and who cleans up unreferenced files. If files are shared, one consumer deleting a file could break another use case; deletion authority should follow the real owner and lifecycle.

Do not use a client-supplied filename as a storage identifier or proof of file type. `filename`, `Content-Type`, and metadata all come from the client; the server must verify them under its own policy. A model can retain a sanitized display name if the business needs one, while storage uses a system-generated key and explicit access rules.

### Check your reasoning: replace proof of residence

An application currently points `residence` to `file-A`. The user uploads a replacement as `file-B`. After the update succeeds, can the system delete `file-A` immediately?

**Answer.** Only if the system knows no other resource or workflow references `file-A` and the retention policy permits deletion. A reusable generic file may need reference tracking or an orphan-cleanup process after a delay. If the file is attached directly to the application and `PUT` has replacement semantics, the API can manage the previous version as part of that lifecycle. Updating a JSON pointer alone does not prove that the old bytes are safe to delete.

**Additional sources:** *The Design of Web APIs, Second Edition*, Chapter 14 §§14.3.1–14.3.3, physical PDF pp.376–380, Figures 14.3–14.4; *OpenAPI Specification 3.2.1*, [Working with Binary Data](https://spec.openapis.org/oas/v3.2.1.html#working-with-binary-data). The wire contract is covered in [OpenAPI file and multipart contracts](../api-openapi-design-and-reusable-schemas/).

## 20. References and limits

This note combines data modeling from <em>Designing Data-Intensive Applications, Second Edition</em>, API data modeling from <em>The Design of Web APIs, Second Edition</em>, extensible messages and write patterns from <em>RESTful Web API Patterns and Practices Cookbook</em>, and practical JSON mistakes from <em>100 Go Mistakes and How to Avoid Them</em>. The schema dialect discussion is checked against current official documentation because the books predate newer OpenAPI releases.

- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 7, “Describing data with JSON Schema in OpenAPI,” PDF pp.186–201: JSON Schema’s role, spreadsheet mapping, Product object/array/nested properties, object-local requiredness, parameter and header schemas, query serialization, and resource-model references.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 8, “Designing user-friendly, interoperable data,” PDF pp.213–240: consumer-focused data, JSON models, arrays, resource granularity, naming, standardization, consistency, summary, and Exercises 8.1–8.3.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Appendix 18, “Solutions to the exercises,” physical PDF pp.535–537 (printed pp.497–499): worked answers for Exercises 8.1–8.3 on flight-comparison data, album/track resource granularity, and clearer Book naming and relationships.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 9, §§9.4.2–9.5.2, PDF pp.250–253: deriving request data from output models, standard identifiers and values, safe input minimization, ready-to-use responses, and choosing response detail for the consumer.
- *The Design of Web APIs, Second Edition*, Chapter 9 §9.9.1, PDF pp.265–266, and Exercise 9.5, PDF p.272: response granularity, meaningful measurement time, server-recorded time, and explicit units.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.364, and Exercise 13.1, PDF p.365: separate a searchable course collection from a detail representation; the exercise names domain, description, and star rating as search needs. Filters and summary/detail fields in this note are a proposed answer.
- [OpenAPI Specification 3.0.4 — Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object), subset of JSON Schema Wright Draft 00.
- [OpenAPI Specification 3.1.2 — Schema Object](https://spec.openapis.org/oas/v3.1.2.html#schema-object), JSON Schema Draft 2020-12 plus the OAS vocabulary.
- [OpenAPI Specification 3.2.1 — Schema Object](https://spec.openapis.org/oas/v3.2.1.html#schema-object) and [Components Object](https://spec.openapis.org/oas/v3.2.1.html#components-object).
- [JSON Schema 2020-12 — Validation vocabulary](https://json-schema.org/draft/2020-12/json-schema-validation), including <code>date</code> as an RFC 3339 full-date; see also [RFC 3339 §5.6](https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6).
- IETF, [RFC 8259 §4 — Objects](https://www.rfc-editor.org/rfc/rfc8259.html#section-4): JSON objects are unordered name/value collections; software should not depend on member order.
- [RFC 7396 — JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396.html)
- *The Design of Web APIs, Second Edition*, Chapter 13 §13.5.2 and §§13.5.4–13.5.6, PDF pp.354–356, Figure 13.11: minimal mutation responses, lookup operations for repeated data, workload-based partial updates, Merge Patch, and JSON Patch.
- [RFC 5789 — PATCH Method for HTTP](https://www.rfc-editor.org/rfc/rfc5789.html), §§2–3.1: PATCH applies a patch document atomically; conditional requests such as <code>If-Match</code> help protect a patch based on a known resource version, and <code>Accept-Patch</code> advertises supported patch media types.
- [RFC 6902 — JavaScript Object Notation (JSON) Patch](https://www.rfc-editor.org/rfc/rfc6902.html): sequential <code>add</code>, <code>remove</code>, <code>replace</code>, <code>move</code>, <code>copy</code>, and <code>test</code> operations.
- [RFC 6901 — JavaScript Object Notation (JSON) Pointer](https://www.rfc-editor.org/rfc/rfc6901.html): pointer path tokens, escaping, and array indexes.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html), §§2–3: preference tokens such as <code>return=minimal</code>, <code>return=representation</code>, and the <code>Preference-Applied</code> response field.
- Arnaud Lauret, <em>The Design of Web APIs, Second Edition</em>, Chapter 5, “Modeling data,” PDF pp.137–159; exercise solutions, Appendix, PDF pp.527–529 (printed pp.489–491): operation-specific models, action results, completeness checks, and the movie, recipe, workout, and car-rental examples.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 2, “Supporting Distributed Data,” PDF pp.64–66: remote copies, evidence of actions, HTTP message media types, and the start of the inside/outside boundary.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 2, “Outside Versus Inside,” “Read Versus Write,” and “Robust Data Languages,” physical PDF pp.67–70: external resource representations versus provider storage, read/write latency and integrity trade-offs, long-running report status, and the distinct roles of information-retrieval systems, GraphQL, SPARQL, OData, and JSON:API.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.2 “Preventing Internal Model Leaks,” physical PDF pp.191–194: keeping internal ToDo/user collections private, choosing separate or flattened public representations, mapping the public model as storage changes, a resource-design example that does not follow CRUD, and the integrity headers omitted from its table.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.3 “Converting Internal Models to External Messages,” physical PDF pp.195–200: separate representation design, mapping internal data to JSON/CSV/Collection+JSON, preserving stable public properties as internals change, adding fields without breaking consumers, and evaluating format-extension trade-offs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: express consumer jobs instead of storage operations, keep query technology behind a domain contract, prefer bounded links/forms over leaking a generic query language, and treat required query inputs as future compatibility costs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.3 “Hiding Data Relationships for External Actions,” physical PDF pp.280–284: flatten related entities into a public write model, split storage writes behind the API, return follow-up actions, keep client hints independent from storage, and choose WIP for long human forms.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 3, Recipe 3.10, “Designing for Extensible Messages,” physical PDF pp.115–118: retain old fields when adding new names, extensible name/value collections, mapping parallel message shapes, and using an existing envelope for versions/metadata/links without changing root properties old clients read.
- Official references used to correct the source page’s broad taxonomy: [GraphQL](https://graphql.org/learn/introduction/), [W3C SPARQL 1.1](https://www.w3.org/TR/sparql11-query/), [OASIS OData 4.02 Part 2](https://docs.oasis-open.org/odata/odata/v4.02/odata-v4.02-part2-url-conventions.pdf), [JSON:API 1.1](https://jsonapi.org/format/), and the [MongoDB Manual](https://www.mongodb.com/docs/manual/).
- IETF, [RFC 9112 §§10.1–10.2](https://www.rfc-editor.org/rfc/rfc9112.html), `message/http` and `application/http`.
- IETF, [RFC 9110 §9.3.8](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.8), TRACE semantics; the RFC notes that `message/http` is one possible response format.
- IANA, [Media Types Registry](https://www.iana.org/assignments/media-types), checked 2026-11-21; both media types remain registered.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chapter 10, #77.1–#77.3, PDF pp.258–263 (printed pp.238–243): promoted JSON methods, monotonic time and location, and numbers decoded into `map[string]any`.
- [Go <code>encoding/json</code> package, Go 1.27.4](https://pkg.go.dev/encoding/json@go1.27.4) — method dispatch, embedded fields, and v1-compatible behavior.
- [Go <code>encoding/json/v2</code> package, Go 1.27.4](https://pkg.go.dev/encoding/json/v2@go1.27.4) — explicit embed rules for structs that implement JSON methods.
- [Go 1.27 Release Notes](https://go.dev/doc/go1.27) — availability of <code>encoding/json/v2</code> and continued compatibility of <code>encoding/json</code>.
- [Go 1.27 <code>encoding/json/v2</code> migration guide](https://go.dev/doc/jsonv2-migration) — compatibility, behavioral differences, and gradual migration.
- [Go <code>time</code> package, Go 1.27.4](https://pkg.go.dev/time@go1.27.4) — monotonic readings, <code>Time.Equal</code>, equality, and JSON serialization.

GraphQL, graph databases, event sourcing, analytical data, hypermedia affordances, retry/idempotency, and wiring schemas into a complete OpenAPI document each have their own mechanisms. This note uses only the parts needed to set boundaries for wire models and schemas; read the corresponding specialist notes before applying those designs.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.541 (printed p.503), Exercise 9.5: request and response should use a consistent shape for the same measurement; define units and measurement time explicitly, and do not confuse `measuredAt` with the time the server received the data.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.545 (printed p.507), Exercise 13.1: a course-search response needs fields that help consumers choose a course; a summary and a detailed representation can serve different needs.

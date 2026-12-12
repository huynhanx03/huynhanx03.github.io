---
title: "API Changes: Compatibility, Migration, and Versioning"
category: "Go"
tags: ["golang", "api-design", "compatibility", "versioning", "deprecation"]
description: "Assess how API changes affect existing clients, plan a safe transition, distinguish contract versions from implementation releases, and retire interfaces with a clear migration path."
updated: 2026-11-16
translationKey: "go/api-evolution-versioning-and-deprecation"
---

Once an API is released, it no longer belongs only to the team that wrote the server. External clients may depend on it in web and mobile apps, partner integrations, or other services. Those clients do not all update with the server: an app may stay on a phone for months, a partner may have its own release calendar, and a rolling deployment may leave old and new server code running at the same time.

That is why changing one response field is more than a code edit. We need to know which clients receive the data, whether they can understand it, where older data still exists, and how long consumers have to move if a change must break compatibility. We will begin with a new status value in a transfer API, then follow the same reasoning through schemas, data migrations, versioning, and deprecation.

This note follows [API data models, JSON, and schemas](/en/notes/go/api-data-models-json-and-schemas/), [HTTP operations](/en/notes/go/api-http-operations-and-representations/), [idempotency](/en/notes/go/api-idempotency-and-concurrent-updates/), and [authentication, authorization, and tenants](/en/notes/go/api-authentication-authorization-and-tenants/). Those notes explain how to define a contract; this one looks at how it changes after consumers already depend on it.

## 1. An API accumulates history as soon as consumers use it

Suppose the first version of a transfer API returns one of three statuses: <code>scheduled</code>, <code>executed</code>, or <code>failed</code>. Clients have put those values into their user interfaces, reports, workflows, and sometimes even their own databases.

Later, a payment provider may respond slowly. The server cannot tell whether a transfer failed or is still awaiting confirmation, so the product team wants to add a <code>reconciling</code> status. On the server, this looks like adding a string to a list of allowed values. On a client, the new value may reach a switch that knows exactly the three old cases.

This is why an API should be treated as a contract shared by multiple parties. A sensible change for the server team can still break another application, alter a business outcome, or lose data when a representation is written back.

Chapter 15 of *The Design of Web APIs* uses a shopping API to make the trade-off concrete: changing `price` from a number to an object containing a value and currency changes every operation that accepts or returns a price. Clients that have not upgraded can no longer send or read the data. One compatible alternative is to keep the old `price` property and add `priceCurrency` with a clear default. This preserves the old path for existing consumers, but the default must have a sound meaning and the value and currency remain separate fields.

## 2. The contract is more than a list of fields

Consumers can observe more than field names and types. An API contract includes:

- the data a client may send and receive;
- the meaning of each value, including <code>null</code>, missing fields, and defaults;
- URLs, HTTP methods, status codes, and headers;
- the sequence of steps a consumer must follow to complete a use case;
- required permissions and scopes;
- observable behavior such as element ordering, errors, response time, and retry handling.

A schema can stay unchanged while the server changes <code>amount</code> from cents to dollars. The client still parses a number, but transfers the wrong amount. Conversely, adding a response field may be harmless to a client that reads only known fields, but break another client that rejects every unknown key.

Assess **what clients can actually observe and rely on**, not just whether two OpenAPI documents look similar.

### Every modification still goes through a design cycle

The book treats a change to a consumed API much like a new design cycle, with the added constraint of assessing consumer impact and deciding whether a trade-off is needed. Start from the new need, then list every change that will appear in the interface: input, output, paths, operations, HTTP methods, statuses, and workflow steps. Assess each change by data direction and by how consumers use the API; also check security, since a modification can accidentally broaden access or remove a permission a client needs.

If a change breaks compatibility, weigh its value against upgrade effort, end-user impact, and the ability to run versions in parallel. Keep the design compatible or choose another trade-off when the cost is too high. A version policy therefore needs to say what is versioned, which scheme identifies a version and where the request carries it, whether several versions can be served at once, how many old versions are supported, and for how long each remains available. Product owners and architects define the policy and architecture; designers contribute to the scheme because it directly affects the interface. Then update the API description, version, and change log so implementers and consumers share the same inventory of modifications. These decisions can constrain operation design; they are not just a number chosen at the end.

Figure 15.1 points out that an initial design can make later evolution easier or harder. Still, modifications need careful review whether the API is REST or another style, internal, partner-facing, or public, and whether the system is a microservice or a monolith.

## 3. A rollout has compatibility in both directions

The terms “backward compatibility” and “forward compatibility” are used differently across schemas, message formats, and APIs. Instead of memorizing a label, ask who sends the data, who reads it, and which version is running.

| Situation | Question to answer | What must remain true |
| --- | --- | --- |
| An old client calls a new server | Can the new server understand a request from the old contract? | The server continues to accept old input |
| A new server responds to an old client | Can the old client read and act on the new response? | The client does not fail or misinterpret new output |
| A new client calls an old server | Can the old server understand the request the new client sends? | The client does not send a new feature to a node that lacks it |
| Old code reads newly written data | Can the old reader decode a record written by the new writer? | Schema versions can coexist for the required deployment period |

A service often rolls out servers first, then lets clients begin using a new feature. That reduces risk, but does not cover every case: old mobile clients still call new servers, and a rolling deployment may send a new client to an old server node.

## 4. “Additive” does not mean “cannot break”

From a schema perspective, adding a response field is often called an additive change. It is safe only if consumers accept that extension. A strict parser may reject the new key. A user interface may rely on the field being absent. A client that reads an object, changes one property, and writes the whole object back can discard fields it does not know about.

Adding an enum value to a **response** is also different from allowing an additional value in a **request**. Old clients do not send the new value, so a new server that accepts more input will often continue to work with them. But once the server starts returning a new output value, old clients may hit an error branch.

“Additive” describes the shape of a change. “Backward-compatible” is an outcome we must determine from the contract and consumer behavior.

## 5. Follow a new enum value into old Go code

Suppose the old response is:

~~~json
{"transferId":"tr-208","status":"scheduled"}
~~~

A Go client uses a string-based status type, then decides which statuses it understands:

~~~go
type TransferStatus string

func statusLabel(status TransferStatus) (string, error) {
	switch status {
	case "scheduled":
		return "Scheduled", nil
	case "executed":
		return "Completed", nil
	case "failed":
		return "Unsuccessful", nil
	default:
		return "", fmt.Errorf("unsupported status: %q", status)
	}
}
~~~

Go does not create a closed enum or require the compiler to list every string the program might receive. When the JSON decoder writes a string into a field whose underlying type is <code>string</code>, it can store <code>reconciling</code>. The failure comes from the application’s own rule: the switch has no case for the new value and returns an error.

If the server changes its response to <code>{"transferId":"tr-208","status":"reconciling"}</code>, the HTTP request and JSON decoding can still succeed, but the client cannot display the status. Another client might parse it and then treat every unfamiliar value as “failed.” Both are real consequences even though the schema added only one value.

A client can provide a friendly <code>default</code> branch such as “New status; check again.” For a financial operation, that branch must not conclude that a transfer succeeded or failed; an unknown state does not establish the outcome. In particular, do not blindly resend the transfer-creation POST: the server may already have created the transfer. Use the status-lookup and idempotency behavior defined for that operation.

## 6. The direction of a change determines its compatibility

Separate input and output before reviewing an enum. The same structural change may be safe in one direction and break clients in the other. The rules below summarize Figures 15.3–15.6 in the book; they classify changes for consumers that still use the old contract and are not guarantees for every implementation.

### Changes to output

Output includes response bodies and headers, for both successful and error responses. The book classifies these changes as compatible for an unmodified consumer when the original assumptions remain true:

| Output change | Why an old client will often keep working |
| --- | --- |
| Add new data | The old client can ignore the extension if its parser allows it. The book’s example adds `merchantCity`. |
| Make optional data consistently present | The old consumer already had to handle the data when it was returned. |
| Remove data that was optional | A consumer following the old contract had to tolerate the field being absent. |
| Reduce a string’s maximum length | New values remain within the old limit declared by the consumer. |

These changes can still break real clients: a strict parser may reject a new field; a consumer database may not hold a longer string; or an application may rely on a field being absent, as in the `is_bot` case in §8. Verify parser behavior and actual consumer usage before calling a change compatible.

Output changes that commonly break clients include renaming or moving data, removing a required field, making a required field optional, changing its type, format, or meaning, adding an enum value that old clients cannot process, or increasing a maximum length beyond what an old client accepts. For example, renaming `amt` to `amount`, changing cents to dollars, changing a timestamp to an ISO 8601 date, or increasing `label` from 100 to 150 characters can break a parser, application logic, or consumer database.

Errors are part of the output contract too. Figure 15.5 changes the `items` key to `errors`, then replaces the specific `MISSING_SOURCE` and `MISSING_DESTINATION` values with a generic `REQUIRED` value. A client may no longer find its error list or map the codes it knows. Headers follow the same rule: if a client always reads `Location` from a `POST` response and the server stops returning it, the client can fail even though the request succeeded.

### Changes to input

Input includes the body, request headers, query parameters, paths, and path parameters. The book classifies these changes as compatible for an unmodified consumer because the new server can still understand its old request:

| Input change | Condition for an old request to remain valid |
| --- | --- |
| Add optional data | The server does not require an old consumer to send it; a new optional object may contain required child fields when the object is present. |
| Retire an old input | The new server still accepts or ignores old input during the transition. A client already using the field needs separate review. |
| Make a required field optional | An old request may still include the field; the server simply accepts more calls that omit it. |
| Expand numeric or string limits | The old range stays inside the new one: lower the minimum, raise the maximum, lower the minimum length, or raise the maximum length. |
| Add a value to a request enum | The new server continues accepting old values and only expands the allowed set. |

By contrast, adding a required field, making an optional field required, renaming or moving data, changing its type, format, or meaning, narrowing numeric or string limits, or removing an enum value can make the server reject an old request or misinterpret it. In the book’s example, removing `EUR` makes an old request invalid; lowering the maximum amount from 1,000,000 to 9,000 or changing a description limit from 10–300 to 20–150 rejects inputs that used to be accepted.

An optional object may still contain required child fields. For example, a `reason` object may be omitted altogether; when sent, it must include `code`. Old clients do not send `reason`, so they are unaffected. This is the difference between an optional object and every field inside that object being optional.

Compare the two enum directions: a new server can often accept another request value because old clients continue sending old values; a new response value may leave old clients without a valid action. Likewise, assess a new response field against parser behavior, while keeping a new request field optional so old requests remain valid.

When servers roll out node by node and clients upgrade in cohorts, map the version pairs that can actually communicate: an old client with a new server, a new client with an old server, and an old reader with new data. Compatibility in one direction does not prove that the whole rollout is safe.

Table 7-3 also offers a useful classification rule: adding a request parameter, response field, or method is usually treated as compatible; removing a response field, changing an operation's behavior or response type, or removing an endpoint is treated as breaking. “Usually” matters: a strict client may reject a new response field. The book says adding a response field is almost always backward-compatible when it is returned consistently; consider separately a field that used to be absent and a client that may rely on the missing key. If we cannot show that consumers tolerate the change, make the new capability opt-in through a separate operation or parameter. The tradeoff is that too many parameters create more combinations to document and test, and make schemas such as JSON Schema harder to describe and validate automatically. Consistently typed fields also help code generation and SDKs; in a query-based interface, adding a selectable field can be easier than removing one that existing queries already use.  A new endpoint may be clearer when it represents a distinct capability, provided resource identifiers, authentication, and response rules remain consistent and the namespace does not fill with duplicates.

### Figure 15.7 shows a schema expansion—and a numeric mismatch

In the compatible example in Figure 15.7, the server still accepts the existing `amt` field but expands its allowed numeric range, adds `JPY` to the currency enum, and removes `delayed` because the `date` field already carries the needed information. The allowed length of `destinationAccount` expands from 10–300 to 5–500 characters. An old client can still send its previous request, and the new server continues accepting the old field during the transition. The figure also adds an optional `reason` object: a client can omit the whole object, but if it sends one, it must include `code`. An optional object does not mean every child field is optional.

There is a source inconsistency to preserve: Figure 15.7 shows the old range as 100–1,000,000 and the new range as 1–1,500,000; the prose immediately below the figure instead says 100–10,000,000 and 1–15,000,000. Figure 15.6 on the previous page gives a separate breaking example that lowers the maximum from 1,000,000 to 9,000. Do not combine these numbers into one canonical value. The reliable lesson is directional: expanding accepted input while retaining old values often keeps old requests valid; narrowing the range can make the server reject requests it used to accept.

## 7. An unfamiliar field can have three different fates

When a consumer receives a field it has never seen, three things can happen:

1. **Reject the message.** For example, the consumer’s schema uses <code>additionalProperties: false</code>, or its Go decoder uses <code>DisallowUnknownFields</code>. The API adds a field, but the strict client cannot continue.
2. **Ignore the field.** The client uses the properties it knows and drops the unfamiliar one. That may be safe for a read-only consumer, provided the new field does not change the meaning of fields it does use.
3. **Preserve and forward the field.** If the client edits a complete record and sends it back, it needs to keep data it does not understand. If it decodes into a narrow type and marshals that type again, unknown fields can disappear and be deleted on the server.

The REST cookbook describes an intermediary service that changes only an email address but sends the entire address record back, including properties it does not understand. The important condition is that the service is handling a complete representation and updating it under matching semantics. “Ignore unknown fields” does not mean accepting arbitrary input: properties still need validation, authorization, and business rules. It is also not a reason to expose the internal storage model directly as a public API.

Read the “Must Ignore” rule within its scope. The W3C TAG document cited by the Cookbook is an editorial draft about extensible languages: a consumer that does not understand an extension does not interpret it, unless the contract marks that extension as mandatory to understand. This is a rule about **processing meaning**; it does not guarantee that a parser will retain an unfamiliar field when serializing the object again. The Cookbook adds a requirement for an intermediary replacing a complete representation: retain the parts it does not understand so it does not delete provider data. “Ignore it when deciding behavior” and “preserve it while forwarding” are related, but they are not the same. The W3C draft is not a universal requirement for every JSON API.

A different approach appears in OData 4.02 Committee Specification 01, an OASIS draft dated 2026-10-20 and checked on 2026-11-22: clients must be prepared to receive properties absent from metadata; when updating an entity, using `PATCH` lets omitted properties remain on the resource. This is guidance for one contract, and the document is still a draft—not a universal requirement or a conclusion that every API should use PATCH. Follow the update semantics the API publishes: preserve the complete representation for a full replacement; update only named fields for a partial mutation.

## 8. Absence can become behavior that clients rely on

An API may once have omitted <code>is_bot</code> from some responses and returned it in others. API users may rely on that difference even if the documentation never describes it as a signal. When Slack changed the API to always return the field for consistency, an application that depended on its absence broke; the change had to be rolled back and later reintroduced after advance notice.

The incident shows why field presence can be part of a contract even when documentation says little about it. In March 2016, Slack had no standard API metadata and was still growing quickly. Third-party bots could call <code>chat.postMessage</code> with the <code>as_user</code> parameter: when it was <code>false</code>, the response included <code>is_bot: true</code>; when it was <code>true</code>, <code>is_bot</code> was absent. Slack wanted to keep impersonation available while making clear that the message came from a bot. A popular application in the story checked whether the key existed, not its value. When Slack always set the field, whether true or false, the application broke and many users could not access it. Slack rolled the change back, giving developers three months to find a workaround; it published a blog post about the change on April 13 and enabled it again on April 30. This is the book's historical incident, not a universal notice schedule.

The lesson is not that servers must never fix missing data. It is that we cannot assume clients use only what we intended them to use. Before changing field presence, status, list order, or timing, consider it observable behavior that a consumer may rely on.

## 9. The same compatibility reasoning applies across the API

Here are changes that are easy to underestimate:

- **Requests:** rename a path, query, or body field; change a unit or date format; narrow a range; remove an input enum value clients already send; or make a field required.
- **Responses:** rename a field, move it into another object, change its type or meaning, shorten its maximum length, or remove an output enum value.
- **URLs and operations:** move a path, change the HTTP method, or remove an operation. A redirect may help some clients while others do not follow it.
- **Statuses and errors:** change <code>200</code> to <code>201</code>, add <code>202</code> with a different body or meaning, or change an error code or structure. A client may compare the status strictly.
- **Flows:** insert a required confirmation, OTP, or action between existing steps. A client may no longer complete its use case even though response parsing succeeds.
- **Authorization:** changing a security scheme or scope may remove a client’s access. Accidentally broadening a scope can be a security breach, not just a compatibility issue.
- **Timing:** added work may push response latency past a client-configured timeout. The schema is unchanged, but the service still appears broken to that client.

Adding an operation often affects fewer existing clients because they do not call it. Changing the behavior of an existing operation can break them without changing its name.

### Paths, methods, and request controls are part of the contract

Changing a route from `/accounts/{accountNumber}` to `/accounts/{iban}` can give an old client a `404`. A `308 Permanent Redirect` may help some clients move to the new route, but not every client follows redirects; it is not a migration plan by itself. A placeholder name such as `{accountNumber}` or `{iban}` is documentation and is not sent over HTTP. Compatibility depends on the actual path the client calls and the value shapes the server still accepts. If the old segment contains an account number and the new one requires an IBAN, the server may temporarily accept both forms in that position while clients migrate.

Some APIs accept special path values, such as `/accounts/{account}/transfers` where `{account}` accepts only `current` or `savings`. Adding another choice usually does not make an old client send an invalid request; removing or renaming a value an existing client uses can. Likewise, enabling pagination for the first time or lowering page size may return only part of a list that clients previously thought was complete. Requiring every `PUT` or `PATCH` to include `If-Match` also blocks clients that do not know to send that precondition.

### Keep the old interface when adding a new capability

Recipe 3.11 of the Cookbook treats an interface as what clients actually call: a URL, HTTP method, and the inputs an operation requires. When a change would stop old clients from working, a provider can create a new contract branch, serve the old and new interfaces during migration, and retire the old one only under an appropriate migration plan. The book’s three rules are to take nothing away that was published, not redefine what an existing element means, and add inputs only in ways old clients can ignore.

That affects action design directly. If an old form accepts input A, adding input B as optional with a default that preserves old behavior is usually easier to keep compatible. If B is required for a new meaning, publish a new action/form instead of silently requiring every old client to send B. Hypermedia can provide current inputs and affordances at runtime, reducing the need for clients to hard-code method or parameter names; however, clients may still depend on published URLs, methods, or behavior. Runtime metadata does not erase the promise of the old contract.

The book’s example extends a `findUsers` form with an optional `regions` field whose default is `all`. An old client omits the field; the server must treat that absence as if the default had been selected so the old result remains unchanged. A default is safe only when it preserves behavior consumers already observe, not simply because the new field is marked optional.

If a new feature requires an input such as a `salesRep` identifier to credit a referral, keep the existing `processOrder` action and add a separate `ProcessSalesRepOrder` action. An old client can ignore a form it does not understand; an upgraded client can choose the new form and send the required data. This lets consumers migrate at different speeds without redefining the old action.

Documentation and change history help consumers prepare, but do not ensure that everyone reads or upgrades. Running an old client test suite against the new service can reveal some breaking changes; it is useful evidence, not proof that every client is safe. Any observable behavior can become a dependency, including the vocabulary/profile used by a message, so check both actions and their published semantics.

### Status and workflow changes can break clients even when JSON still parses

If a server removes one HTTP method but keeps other operations on the same path, it may return `405 Method Not Allowed`; removing the whole path may produce `404 Not Found`. Replacing `PATCH` with `PUT` is therefore more than a naming change: clients that keep sending the old method cannot call the new operation. Clients may also check success statuses strictly. One that accepts only `200` may treat `201` as an error; `202 Accepted` may mean the work has only been queued and no final result is available yet. For errors, changing `400` to `422` or beginning to return `429` can break a closed switch over known statuses. Stopping a status that the operation can no longer produce may be less risky, but check real clients rather than infer safety from HTTP semantics alone.

Workflow changes can be harder to notice than status changes. If an API adds a required OTP verification step after a transfer, an old client may still call each endpoint and parse each response but fail to complete its use case. Compatibility checks must therefore follow the client's whole sequence: what state was created, which step is missing, and when the task is actually complete.

### Behavior outside the schema can still become a dependency

With enough API users, some clients may depend on behavior the documentation never promised—for example, the order of elements in an array. The book calls these dependencies an “invisible contract”: a change can leave the schema untouched while changing what a client observes. A gateway-generated `429` is still part of the API experience even if another team owns the gateway; added latency can also exceed a consumer's configured timeout. Internal ownership does not change what clients see.

### Security changes need their own migration path

Moving from API keys to mutual TLS can be a necessary breaking change. A time-bounded transition can temporarily accept both schemes, notify consumers, and remove API keys after affected callers have moved. Scope changes need similar treatment: moving an operation from `account:all` to `transfer:read` removes access from clients that hold only the old scope; during migration, both scopes can be accepted before the old one is retired under a published policy.

Do not solve every access failure by granting too much. Adding account-deletion permission to a broad owner scope can accidentally give clients a dangerous capability they do not need. Compatibility does not outrank least privilege: identify the operations and resources a client needs, then use the narrowest suitable scope. See also [authentication and authorization](/en/notes/go/api-authentication-authorization-and-tenants/).

### Leave room for representations to grow without making one endpoint do everything

The book’s extensible design still needs a uniform interface, data consumers can use directly, flexible input, and business flows that are not locked to the order of one screen. “Flexible” does not mean a generic API so broad that users must rebuild the whole process themselves. Splitting endpoints by appropriately sized business capabilities can keep each change’s impact smaller.

Use an object at the root of request and response bodies from the start instead of a bare array, string, or number. If <code>GET /accounts</code> returns an array directly, adding pagination metadata later may break clients that expect an array at the root; an object such as <code>{"accounts": [...], "next_page": "..."}</code> leaves room for pagination. Likewise, a bare string from <code>POST /transfers</code> is difficult to extend when the response later needs a status or warning.

When an element may need more attributes, prefer an array of objects to an array of primitive values. An owner list such as <code>[123, 456]</code> has no natural place to add a name or role; <code>[{"id": 123}, {"id": 456}]</code> is easier to extend. But do not wrap every value: a tag that is just a self-contained label can remain a string. Choose the structure based on information consumers may need, not by rote.

Prefer a self-describing format that can accommodate new cases over a closed set of values when the concept has its own structure. For example, an ISO 8601 duration such as <code>P1M</code> or <code>P3M</code> can also represent <code>P1W</code> without inventing a separate enum for each period. This helps only when consumers actually parse the format and understand its semantics; a standard format does not make every parser automatically compatible with every extension.

Group similar values in an array when clients only need to iterate over them. A list of dates or status events can gain a cancellation event without adding another fixed field. If a client interprets the items as a closed set, however, a new item can still break a switch or business rule. A boolean has only two states; an output enum can represent more states but can also break old clients when a new value appears. For a frequently changing list such as transaction categories, an operation that returns the available choices with labels or icons can be safer than requiring every client to update a static enum.

Accepting extensible input and ignoring an unused field is safe only when the ignored field does not imply that the server applied or stored it, and ignoring it does not change behavior incorrectly. For an account-application flow, allowing information to be collected in a different order keeps the API from depending on a particular form sequence. Record design problems discovered after deployment so they can inform guidelines and a future version. These patterns leave room to grow; they do not replace checking consumer needs or justify an over-generalized contract.

## 10. The storage model and API model are related, but they are not the same

A database may contain records written by many versions of the code. Code can be replaced in minutes; years-old data remains until it is migrated. This is why it helps to distinguish:

- **API model:** the representation consumers are allowed to rely on;
- **storage model:** how the service organizes data for reading, writing, migration, and recovery;
- **domain model:** the states and business rules the service must preserve.

Changing a table, adding a column, or storing flexible properties does not have to change the public response. Conversely, an API change may require transformations across several tables without exposing the database structure. The note on [API data models and JSON Schema](/en/notes/go/api-data-models-json-and-schemas/) discusses designing a representation for consumers in more detail.

### Use flexible property groups to leave room in the storage model

Recipe 6.10 suggests separating data into two groups. **Explicit fields** have stable names and types in the model, such as `givenName`, `familyName`, and `age`. **Flexible fields** live in a name-value collection attached to the record, for example:

~~~json
{
  "givenName": "John",
  "familyName": "Doe",
  "age": 23,
  "nvp": [
    { "name": "middleName", "value": "Seymore" }
  ]
}
~~~

When the service needs to store an additional property that is not yet important enough to stabilize, it can add a name-value pair without immediately adding a column or changing the entire storage schema. If a release later needs to be rolled back, the record can retain that pair for a subsequent version to use. This helps code and data from different versions coexist, but only if new readers understand the collection and old writers do not discard it when writing the complete record again.

A property bag does not make data automatically compatible, and it is not a good place to hide every field. Names, types, lengths, write permissions, deletion rules, and size limits still need control. A frequently filtered or business-critical property may need an explicit type so it can be queried, indexed, validated, and observed. If a flexible property becomes a stable contract, promote it to a named field, plan the data migration, and keep reading the old value during the transition. A JSON Schema with `additionalProperties: false` can close an object and reject new keys; allowing a stable field such as `nvp` does not mean allowing arbitrary top-level keys. The storage schema, API schema, and validator rules need to express exactly where extension is allowed.

Recipe 6.10 goes further with a **name-value bag that has its own schema**: each item has a `name` and `value`, and the schema limits `value` to the JSON types it declares. A shared accessor checks explicit properties first, then searches the bag. One application can therefore read several schema versions: `middleName` may start inside `nvp` and later become an explicit property in a new version. A rollback can represent it flexibly again so older code can read it. That transition still needs clear rules for which fields are explicit, duplicate names, `null` versus absent values, value types, and write permissions; a helper function does not define those rules by itself.

The book also shows a relational implementation: the main table holds stable fields, while a `NameValuePairs` table stores `link-id`, `name`, and `value`. This avoids adding a column for every experimental property, but makes it more involved to query, filter, and index any one flexible property. A generic JSON value also makes it harder to enforce constraints with the relational schema. A property bag is therefore a better fit for extension metadata that is not queried heavily; a field central to business behavior should become a typed structure with suitable constraints.

This flexibility has a security boundary. A service that writes the data must validate both the property name and its value; otherwise a client might create arbitrary keys to overwrite sensitive information, put oversized payloads into storage, or store values of an invalid type. The Cookbook notes that JSON and XML schemas do not have the same default behavior, and warns against assuming every client-side schema permits unfamiliar fields. The current JSON Schema behavior is more precise: when `additionalProperties` is omitted, additional properties are allowed for validation; when it is `false`, they make the instance invalid. Neither case deletes or preserves data in an object. A validator answers whether an instance conforms to a schema; the parser and round-trip logic determine whether a field is lost when data is read and written again. These are separate mechanisms and should not both be called “ignoring unknown fields.”

Finally, a name-value bag is an **internal storage model**, not a reason to publish `nvp` as part of the API. The Cookbook recommends a representation or media type designed for consumers. When a response combines properties from several sources, one schema can also become difficult to describe; when consumers need field selection or queries across those sources, keep the service contract distinct from implementation details.

## 11. Why old records and new code must coexist

During a rolling deployment, an old instance may read a record that a new instance just wrote. A new mobile client may also call an old API server while the rollout is in progress. In the opposite direction, new code may need to read data written under an earlier schema.

A database record may also outlive the process that created it. Deploying code for a new schema does not automatically rewrite every old record. Some migrations rewrite the dataset; others migrate a record when it is read; some storage engines defer format changes. The implementation differs, but the contract still needs to answer: how does the current reader handle a record missing the new field, and what new fields might an old reader encounter?

In Protobuf, a field tag identifies data on the wire; changing a tag already in use can make old bytes mean something else. A new field can use a new tag, and removed tags should be reserved so they are not accidentally reused. In Avro, a reader compares the writer schema with its own reader schema; defaults and resolution rules determine whether it can read the record. JSON is easier to inspect, but compatibility depends on the schema and on how each parser handles fields and values. Formats do not make migrations safe by themselves; they provide different rules for describing evolution.

For more detail on JSON types and their limits in Go, see [API data models, JSON, and schemas](/en/notes/go/api-data-models-json-and-schemas/). Here, the formats illustrate a broader point: both sides need a compatible interpretation while code and data from different versions coexist.

## 12. A migration needs a way back, not just a schema change command

Suppose we want to replace <code>category: string</code> with <code>categories: []string</code>. If we remove <code>category</code> and require every client to read <code>categories</code> at once, old clients fail immediately. If the old database column has already been dropped before a rollback, the old code may no longer be able to recover the data it needs.

An **expand → migrate → contract** sequence often reduces risk:

1. **Expand:** add the new representation while continuing to read or recognize the old one. The server can keep returning the old contract by default, or expose both under a documented policy.
2. **Migrate data:** backfill from <code>category</code> to <code>categories</code>, tracking missing records and conversion failures. If dual writes are needed, define which side is authoritative and how divergence is repaired.
3. **Move consumers:** provide clients, guidance, time, and usage observations. Do not confuse “new traffic exists” with “all consumers have left the old path.”
4. **Contract:** remove the old column, field, or operation only when policy, consumer evidence, and rollback planning allow it.

This is a way to reason about the transition, not a formula to apply unchanged. Dual writes can diverge; a backfill can increase database load; rollback is easy only if the new version has not written data the old version cannot understand or recover. The plan needs to include the API response, database writes, and the code versions that are running.

## 13. A schema can stay valid while the meaning becomes wrong

Suppose an old client sends <code>amount: 1250</code> in cents. A new server still accepts a number but interprets it as dollars. The JSON schema has not changed and the request still parses, but the transfer becomes $1,250 instead of $12.50.

The following changes should usually be treated as breaking because consumers observe a different meaning:

- change units, time zones, or rounding rules;
- change precedence when multiple values are present;
- change the default used when a field is absent;
- change the meaning of <code>false</code>, <code>null</code>, or an existing enum value;
- return a success status before the workflow is actually complete;
- change list order after clients have started relying on it.

Type-based versioning catches only part of this. A compatibility review needs before-and-after examples and behavior descriptions, not just a type diff.

## 14. Compatibility tests help, but schema diffs are not the whole contract

A response schema or OpenAPI diff can catch a removed field, changed type, narrowed enum, an optional parameter becoming required, or an operation being marked deprecated. Contract tests can also check whether a server keeps returning the shapes and statuses it promised.

But an OpenAPI file may not describe every production behavior. It may not reveal that a <code>200</code> response now causes a different side effect, that a response is no longer ordered even though clients relied on the order, that latency now exceeds client timeouts, that an API gateway changed a scope, or that a field kept its type but changed its meaning. DWA2 also emphasizes these “invisible contracts”: observable behavior and response time.

Use several kinds of evidence: schema diffs, consumer behavior tests, logs and metrics with clear scope and retention, partner conversations, and migration rehearsals. A tool that labels a change “non-breaking” reports only the rules it understands; it does not prove that every client is safe.

One step can be automated: compare the validated OpenAPI description of the currently deployed version with the proposed one using an API-specific diff tool, then block a deployment when it finds an unapproved breaking change. Compare against the deployed contract; do not assume the previous commit is what production runs. The tool can only see what OpenAPI describes. It may miss a changed flow, runtime behavior, list order, latency, or actual status if the specification is incomplete. Treat the diff as one CI/CD warning layer; contract and workflow tests still need to compare the implementation with what consumers were promised.

### Validate requests before running business logic

Example 7-5 calls the <code>repositories.fetch</code> endpoint in RSpec and compares the actual response with a JSON Schema. The test can run on demand or in CI; whenever the payload changes, update the schema too. The book then extends schemas from responses to requests. A request schema states which fields and types an operation accepts and can reuse types just like a response schema. The server can check input at the boundary, reject malformed requests, and return a useful error before spending effort assembling a bad response. This protects the server but does not update an external client. For a public API, clear input documentation and runtime validation complement each other: documentation guides callers toward valid requests, while the server must still handle invalid input safely. Request-description tools do not require an API to be RESTful; the benefit comes from a clear web contract connected to its documentation.

The book describes Slack building an API metadata system when it lacked a standard way to describe requests. The team first catalogued parameters from historical traffic. Metadata then became a proactive way to describe interfaces, generate documentation and an interactive API tester, feed a data warehouse for traffic analytics, and eventually form middleware between the web request and response creation. The middleware validated arguments and token types, and produced generic errors and warnings to catch request problems early instead of spending effort assembling a bad response. Historical traffic helps discover how people call an API, but it is not enough to define the contract: a rarely used path may not appear in the logs. Keep metadata reviewed and updated with the code, then check it against real behavior.

### Consistency should reduce the rules each client has to remember

API users need a stable mental model: operations for the same kind of resource should use consistent names, types, and ways of sending and receiving data. In the book’s Slack example, <code>channels.join</code> accepts a channel name, while <code>channels.invite</code> accepts a channel ID. A client that needs both operations has to keep both values and remember which endpoint needs which one. If the name changes while the ID does not, it must also keep its copy of the name up to date. Each endpoint may work on its own, yet together they create extra state and logic for every consumer to manage.

Consistency does not mean every operation must accept the same input when the goals differ. It means each difference should have a clear reason, rather than appearing because separate teams designed endpoints without comparing them. When two operations work with the same resource type, compare how they identify it, represent it, report errors, and paginate. The fewer conversions and guesses a client must make, the easier it is to use the API correctly.

The book’s repository example shows another kind of drift. At first, <code>repositories.fetch</code> returns at most 10 repositories. After the product allows an unlimited number, larger clients need multiple pages, but the endpoint has no pagination. Aggregating repositories across database shards makes requests slow and causes timeouts. The team adds <code>repositories.fetchSingle</code> to retrieve one repository. The new operation addresses a real need, but the old endpoint returns an object containing an array while the new endpoint uses a different shape keyed by ID. This is where we need to distinguish “a useful specialized operation” from “two operations that share a consistent model.” Document the limits, response shapes, and client transitions. For large result sets, use a bounded pagination contract instead of making clients depend on fetching everything at once.

### Put contract checks on the path to merge

A useful contract test checks the response the server actually produces: the expected status, structure, data types, and published behavior rules. When CI runs it before merge, accidental changes such as a removed field, a changed type, or a different response object can be caught while the change is still on a working branch. The book also suggests adding an approval step for changes that affect output, so reviewers can compare the new request and response with contracts that have already been released.

Figure 7-1 shows the loop: a developer edits a working copy, the CI server runs automated tests, a failure sends the change back for correction, and only a passing result proceeds to the main branch. Tests should give prompt feedback, avoid false alarms, and make the change understandable to API designers. If a team does not yet trust its suite, the book recommends running it frequently without blocking merges at first, then making it blocking as confidence grows. The book uses “0% false negatives” as a threshold. Treat that as a quality goal, not something a few green CI runs can prove: a test can miss a kind of change that has not yet been represented in its cases. Add tests for known failure modes and review output-affecting changes instead of treating a green suite as proof that every consumer remains compatible.

Tests also need to go beyond comparing types. A schema can still pass while array order changes, a status value takes on a different meaning, or latency exceeds a client’s timeout. Keep the behavioral and compatibility checks from §14: schemas catch structure, while use-case tests and review catch meaning that the schema does not express.

### Shared schemas expose response drift

A schema describes structure and can be used to generate documentation and validate responses in tests. On pp.137–138, the book defines the <code>repositories.fetch</code> response as an object with a required <code>repositories</code> field whose value is an array; each item refers to a reusable repository definition. That definition names fields such as <code>id</code>, <code>name</code>, <code>description</code>, and <code>created</code>, with their corresponding types. When several operations return the same repository type, a shared definition helps prevent them from drifting into different field names or types.

The book’s response schema uses <code>additionalProperties: false</code>: an object is valid only if it has no fields beyond those described. That is a deliberate closed-schema choice, not a safe rule for every API. If old clients also reject unfamiliar fields, adding a response field can break them; if the contract permits extensions, the schema or parser must express that policy. Separate the validation locations: a server may use a strict schema in CI to require review of every structural change, while the consumer-facing contract still needs to say whether clients should ignore, preserve, or reject unknown fields. Updating a schema until the test passes only confirms that the server matches the new description; it does not answer the compatibility question by itself.

The book names JSON Schema and Apache Avro alongside other API-description approaches, but they do not serve the same role: JSON Schema describes and validates JSON instance structure; OpenAPI describes an HTTP interface; Avro is a schema-based serialization system in which readers and writers need schemas to exchange data. Choose a tool for the API’s representation and toolchain rather than treating every item called a “schema” as interchangeable. The 2018 book illustrates JSON Schema Draft 4; the official JSON Schema site currently lists 2020-12. OpenAPI 3.2.1 describes HTTP interfaces and uses a Schema Object dialect based on JSON Schema 2020-12 plus OpenAPI vocabulary. When choosing a validator, check the dialect/version declared by the document and what the tool supports; do not copy the book’s Draft 4 <code>$schema</code> into a new schema without checking compatibility.

The assigned pages cover response validation. Request description and input validation begin on PDF p.139, outside this block, so they are not attributed to pp.131–138 here.

## 15. Identify affected consumers before choosing a versioning strategy

For a private API with one client in the same repository, releases may be coordinated. With many teams, partners, or mobile apps, we cannot require every consumer to update on the same day.

Before breaking the contract, find out:

- which consumers may call the operation, scope, or version being changed;
- whether they actually use the field or operation;
- whether logs miss seasonal traffic, expire too early, or omit request/response bodies for security or cost;
- whether there is a way to contact consumers and confirm their code;
- what value the change brings to consumers and the provider;
- whether keeping the old operation, extending the contract, or using an adapter can avoid a break.

Usage metrics are useful, but they do not prove that a client does not depend on a field. A consumer may use an operation only at year-end; six months of logs without activity in November do not mean the client has retired it. For a public API, we may not be able to inspect client code. Version and deprecation policies must account for what we cannot observe.

Observability also depends on the API style. A GraphQL request names the fields requested, so query logs can show which fields a client asked for; that does not prove the client code actually uses those fields. A client may also select every field. REST commonly returns a predefined representation for an operation; the provider knows the endpoint was called but cannot see which JSON properties the client read. Usage data can identify consumers to ask, but it cannot prove that a field is unused.

Choose communication channels according to the compatibility risk. Table 7-3 classifies adding a request parameter, response field, or operation as usually compatible; removing a response field, changing functionality or response type, and removing an endpoint as incompatible. For lower-risk changes, an RSS feed and API documentation may be enough. For a breaking change, the book proposes adding direct email to affected developers and an explanatory blog post; its example gives 18 months' notice, which is that organization's illustration, not a universal standard. Use an appropriate traffic window to identify consumers, then contact them directly instead of waiting for them to happen to read a feed. For the repository-fetch example, the book suggests treating clients that called the endpoint in the previous 12 months as candidates to contact. That window is a discovery filter, not proof that nobody else depends on it.

A scope shows which operations a token is allowed to call, not whether the application actually calls them. For a mobile app, one additional option is to check an API or static JSON file at startup for a mandatory-update signal; this can help when a store rollout happens gradually. It only works if the app still runs, checks the signal, and knows how to handle the required-update state. This can reduce rollout risk, but it is not proof that every other consumer is ready.

A response can also carry a signal about an upcoming change. Example 7-6 puts the effective date, severity, affected object, and details under <code>response_metadata.response_change</code>:

~~~json
{
  "response_metadata": {
    "response_change": {
      "date": "January 1, 2021",
      "severity": 1,
      "affected_object": "repository",
      "details": "Starting January 1, 2021, a new field date will be added to each repository object"
    }
  }
}
~~~

This is the book's example notice that a <code>date</code> field will be added to each repository. The metadata helps a client notice the change while calling the API, but it does not replace a changelog, migration guide, or proactive contact. When releases are frequent and communication spans several channels, manually preparing notices is easy to forget; the book suggests connecting change information to code releases to reduce delay and inconsistencies between code and announcements.

For a major change, selected partners or developers can try a new field or operation before it reaches everyone. Early feedback can show whether the design solves the intended problem and is practical to integrate, while there is still time to adjust it before many consumers depend on the contract. A beta does not prove that every client is compatible; define its scope, version, feedback path, and plan for a broader rollout.

## 16. An API version describes the contract

An API version should describe what consumers see: operations, input and output, statuses, and semantics. The implementation can move from Go 1.26 to 1.27, fix a bug, or change databases without changing the contract; that does not necessarily require a new API version.

Conversely, adding an operation may advance the contract even if the implementation has only one release. Keep three concepts separate: the <code>openapi</code> field identifies the OpenAPI Specification version; under OpenAPI Specification 3.2.1, <code>info.version</code> identifies the OpenAPI document version and is distinct from the version of the API being described; the API contract version is a separate policy consumers use to select a contract.

The value of <code>info.version</code> must be written as a string. In YAML, write <code>version: "1.2"</code>, not an unquoted number such as <code>version: 1.2</code>. Some generators populate the document with an implementation version; inspect what the generator does and configure it if that value is not the contract or document version the team intends to publish. An OpenAPI document can change without the API changing, so define the field’s convention instead of inferring its meaning from the name.

Figure 15.11 in the book uses `info.version` for two purposes: marking the contract from `1.1` to `1.2`, or marking a reorganized document from `1.1.0` to `1.1.1`. This is the book's illustration; OpenAPI Specification 3.2.1 now defines `info.version` as the document version and distinguishes it from the API version. Preserve that distinction in an implementation: select the API contract with a path/header or separately published metadata, and use `info.version` for the document version as specified. The figure leaves the three-part value unquoted because YAML reads it as a string; for a value that could be parsed as a number, such as `1.2`, quotes make the type explicit. The `openapi: 3.1.0` field still identifies the OpenAPI Specification version; it does not change for either of those reasons.

Keeping these markers separate helps release notes answer “what changed in the API?” rather than only “which server version was deployed?”

Figure 15.8 follows several implementation changes while advancing the API version only when the contract changes: the first implementation provides accounts as API v1; the next fixes a bug but remains API v1; adding transfers makes the contract v2; replacing internal architecture with a queue keeps it at v2; adding account applications makes it v3. A new build or deployment does not automatically require a new API version. Change the version when what consumers observe crosses the boundary of the published policy.

## 17. Choose a version scheme consumers can understand

With Semantic Versioning 2.0.0, <code>MAJOR.MINOR.PATCH</code> signals incompatible changes, backward-compatible functionality, and backward-compatible bug fixes for a declared public API. For an HTTP service, the product team needs to define how that version applies to the interface contract. Some organizations use <code>major.minor</code> for the contract and reserve PATCH for implementation releases; others identify API releases by date. That is their policy; there is no single scheme every API must use.

In DWA2's specific recommendation, the API contract advances MAJOR for a breaking change and MINOR for a compatible change; PATCH is for implementation bug fixes rather than a new API contract version. This is the author's design policy, not a rule that every HTTP API must apply to SemVer. If an organization chooses differently, it should say whether PATCH represents a code release or a contract change.
For a private API, the book describes one pragmatic exception: if reliable evidence shows that no consumer is affected by a breaking change, the team could treat it as MINOR instead of forcing clients to change a base path such as <code>/banking/v1</code>. This is not permission to silently violate a published MAJOR-for-breaking policy; consider it only when the API is genuinely internal, its consumer set is confirmed, and policy allows it. With a partner or public API, it is usually impossible to prove that no client is affected.

| Scheme | Benefit | Cost or limitation |
| --- | --- | --- |
| Semantic (<code>v1</code>, <code>v2</code>, or <code>1.2</code>) | Consumers can infer change groups and breaking boundaries from the policy | The policy must be consistent and say which changes may enter MINOR |
| Date-based (<code>2026-11-01</code>) | Easy to distinguish snapshots when releases happen frequently | A date alone does not explain how two snapshots differ |
| Keep each consumer on a configured default | New consumers can integrate simply; accounts can be pinned to a version | Requires a place to view/change the setting and a support schedule for old versions |

Figure 15.9 makes the difference explicit: `2.1.0` suggests a change class under SemVer if everyone follows the policy; `2026-11-01` identifies a snapshot date but does not say whether a change is breaking or compatible. DWA2 favors SemVer because it communicates compatibility meaning and many developers already know the scheme. A date-based version can fit a regular release cadence, such as quarterly snapshots, when consumers need to identify which snapshot they use. Either way, the changelog must explain the actual changes.

A version name is useful only alongside a changelog, migration guide, support start date, and published end-of-support milestone. “v2” without an explanation still makes the consumer guess.

Choose the numbering scheme and where the version is sent when publishing the consumer policy, and apply it consistently across the organization. This does not mean an API must advance its version: a contract can stay at <code>/v1</code> indefinitely if it only needs compatible changes. Deciding early tells consumers where to pin or change a version; advancing the number should still follow actual contract changes and the published policy.

If major breaking changes are likely, preparing version-management mechanisms early is often easier than adding them after many clients depend on the existing design. A stable API with few expected changes may instead keep one contract and evolve it through compatible additions. Early versioning is not a rule for every project; base the decision on the expected pace of change and the ability to support old versions.

Consumers' ability to upgrade matters as much as the provider's release schedule. An enterprise integration may be updated in planned batches; a hardware product may have no convenient software-update mechanism. An old version can therefore remain in use long after the server has moved on. Choose a support window from realistic consumer upgrade cycles and the maintenance capacity you have committed, rather than assuming every client updates immediately.

*Designing Web APIs* distinguishes an additive strategy from creating a new version. With the additive approach, the old API keeps its existing contract; the provider adds an option that consumers can adopt deliberately. Removing or renaming an operation or parameter, changing a response type, changing the behavior of the same request, or changing error reporting can break existing clients. Table 7-4 illustrates one option: `GET /users/1234?exclude_friends=1` omits the friends list only when the caller asks for it; without the parameter, the old response still includes it. An opt-in parameter lets consumers upgrade on their own schedule, but every choice adds contract, documentation, and test complexity.

When a new major version is released, the policy also needs to say what may change in a minor version. One organization may limit minor releases to new endpoints, parameters, or fields; another may allow the output for the same request to change. That is an organizational choice, not something SemVer decides for every HTTP API. A compatibility table should identify changes that require consumer code updates; documentation for supported old versions should remain accessible.

## 18. Where does the client select a version?

Common choices include a path (<code>/v2/transfers</code>), a header, a media type or content negotiation, a domain name, a query parameter, or configuration associated with a particular consumer. The selection mechanism should be a stable part of the policy, not something that changes from one operation to another without a reason.

Figure 15.10 maps those locations. The same version `2` can appear in a path such as `/v2/accounts`, a hostname such as `api-v2.example.com`, a query such as `/accounts?version=2`, a header such as `Version: 2`, a media type in `Accept` such as `application/vnd.example.v2+json` or `application/json;version=2`, or per-consumer configuration that is not sent with every request. Placement selects the contract to use; it does not determine whether a change is compatible.

A path version is visible, easy to try with curl, and straightforward to route on the server. A header avoids putting the version in the URI, but clients may forget to send it and caches must distinguish header variants. Media-type versioning uses content negotiation but can be more complex for tooling and alternative representations. A query parameter mixes version metadata with filters or resource query data, so DWA2 does not recommend it as the default. Out-of-band consumer configuration can pin a version, but there must be a place to inspect and change it.

DWA2 recommends path-level versioning by default because it is easy to use, while making clear that this is the author’s design recommendation. A real API should choose a consistent organizational policy that fits infrastructure, caching, client libraries, and consumer needs. Avoid versioning individual resources or operations when they must be combined: clients may not know which versions can participate in the same business flow.

For example, if a funding source is at <code>/v2/sources</code>, a destination at <code>/v1/destinations</code>, and the transfer operation at <code>/v3/transfers</code>, the client must know which combinations preserve the business meaning. Adding a version suffix to each RPC operation, such as <code>deleteTransferV1</code>, raises a similar question. It may be easier to manage an oversized API by splitting it into APIs with clear business capabilities than by versioning each piece independently.

The chapter gives examples that show how placement changes meaning: Uber puts a version in `/v1.2/requests`, while Twitter Ads uses `/2/accounts`; placing the version before the resource usually signals one contract for the whole API, while placing it after a resource may imply a version for that resource or operation. A URI version is visible and easy to bind to an SDK, but it becomes a long-lived address; moving a resource may require an appropriate redirect (the book mentions HTTP 300 as one option). For headers, Stripe uses `Stripe-Version`; a media type can also carry a version in `Accept`, such as `application/json; version=1` or a vendor media type. Headers are less visible when inspecting a URL and may be harder to inspect in a browser; caches must account for headers that change the representation. A query such as Google Maps `?v=3` is visible but makes routing depend on query parsing and can conflict with business query parameters. These are historical examples in the book, not descriptions of the providers’ current policies.

If a major version applies to the whole API, putting its marker before the resource helps every endpoint belong to the same contract. When policy guarantees that minor releases contain only compatible changes, a separate route is not needed for each minor version. The numbering is useful only when it matches the published change rules.

Media types also have limits: if the same account must be represented as both JSON and PDF, using the media type to select both format and version can make those two dimensions difficult to distinguish. A parameter such as <code>application/json;version=v2</code> can carry a version but is uncommon. Another option is to store a default version in consumer configuration—perhaps pinning an account to the latest version when it first integrates—and allow the setting to change or a request-level header to override it. Out-of-band selection supports gradual rollout by consumer, but requires a place to inspect and change the setting and track its support window.

## 19. Supporting several versions has real operational costs

We can run separate instances for each version, or let one service instance accept a version and adapt requests and responses. An adapter often transforms a v1 request into the current internal model, processes the domain operation once, then transforms the result back into the v1 response. But a transformation cannot recreate information that has been discarded, or hide a behavior change that has no equivalent mapping.

Supporting versions increases the number of code paths, documents, authorization rules, telemetry, security fixes, and migrations to maintain. Separate instances also cost resources and may share database-schema constraints. Before promising indefinite support, the product owner needs to choose how many major versions remain active and for how long. A deprecated version that still needs security fixes remains an operational responsibility.

DWA2 leans toward one service instance when the architecture allows it: separate instances consume more resources and may not run against the current data schema together. If v2 requires a schema that prevents v1 from working, keeping both versions is more than routing; the team must preserve compatible data or build an adapter. The book gives an illustrative policy of supporting the two most recent major versions, with a possible annual breaking release and quarterly compatible updates. This shows that a policy needs to set both the number of supported versions and the change cadence; it is not a schedule every product should adopt.

A translation layer can preserve an old representation while the internal model changes. For example, when a product moves from one user ID to a global ID plus a workspace-specific ID, an adapter can keep returning the ID that existing clients know. That preserves consumer compatibility but requires infrastructure and a maintained mapping; in the book's Slack Enterprise Grid example, it delayed launch by several months. Use such a layer when preserving the contract is worth the cost and the old meaning can be mapped accurately.

Figures 7-2 through 7-4 show three ways to organize compatibility code: keep version-specific functions, separate controllers by version, or use a translation layer that maps an old request to the current model and maps the result back to the old response. The first keeps old logic close to its contract but can duplicate business behavior; separate controllers isolate routes and policy but still require several code paths; an adapter centralizes domain processing but needs mappings in both directions. All three require contract tests for every supported version. If new data or semantics cannot be represented in the old shape, an adapter cannot create compatibility by assertion: constrain the migration, keep the old version working, or announce a breaking change.

An adapter also cannot solve every schema change. If the new model merges or discards data that the old response still needs, the translation layer cannot recover information that no longer exists. The team then has to preserve old data or logic longer, change the migration plan, or announce a breaking change. An adapter is useful only when a two-way mapping preserves the behavior promised by the old contract.

Stripe is a case study in account-level version pinning. In the book’s snapshot, an account’s first request pinned it to the latest version at that time; developers could change the version in a dashboard or override it for an individual request with `Stripe-Version`. The URL still used `/v1`, while the contract varied with the version attached to the account or request. This supports gradual rollout but requires a place to inspect and change versions, along with a support plan for each snapshot. The book also describes each API Resource version keeping its documentation, transformation functions, and related resource types; a changelog was generated automatically when services deployed. Automation reduces drift between code and announcements, but it is only reliable when release metadata accurately represents contract changes.

Table 7-5 gives one organization’s example policy: major changes include changing the output for the same request, removing an endpoint, stopping acceptance of a parameter, or deprecating a product; minor changes include new endpoints, parameters, and response fields. This is the example policy in the book, not a universal SemVer rule. A documentation banner can identify the latest endpoint version and prior versions; endpoint-specific release notes help developers see what they need to upgrade instead of only seeing a version number.

Versioning also creates operational work: documentation must explain the changelog and differences between APIs; the team must deploy the right code for each version or put an access-control layer in place to preserve old behavior. Upgrading an underlying library can also change API output unexpectedly. The team therefore has to decide how many versions to support at once, whether to prioritize security fixes for old versions or upgrade all consumers, and how developer support will handle issues across them. This is recurring work, not only the initial cost of writing an adapter.

Judge a breaking change by the value it delivers. Adding multiple currencies in response to consumer requests may justify a migration; renaming a dashboard operation merely to make the API look cleaner may not justify forcing many clients to change code. If the benefit is small, keeping the old behavior and adding a field or operation can cost less. In the other direction, preserving everything forever can pile up exceptions. An API can stay at v1 long enough to learn real needs and move to v2 only when the benefit pays for the transition. Frequent breaking changes tire consumers and may push external customers to a competitor; compatibility at all costs can make the contract increasingly hard to understand.

## 20. A breaking change can be worth it, but decide with evidence

Maintaining compatibility at all costs can accumulate awkward API shapes: an old boolean has to coexist with a new status, an obsolete operation can never be removed, or each endpoint needs exception parameters. Yet some products can barely tolerate a break. Cloudinary maintains very strong backward compatibility because image URLs built on its API are embedded everywhere; it cannot identify every website and application that calls them. It designed interfaces to be extensible, which makes educating customers about new features and additions the main challenge. Sometimes a breaking change still provides enough value: correcting the unit for money, closing an authorization flaw, enabling a feature consumers requested, or removing a design that makes the system too difficult to operate.

Compare the costs on both sides before deciding: who must change code, the complexity of adapters, how long old versions must be supported, data-loss risks, consumer benefits, and whether a more additive design is possible. If the benefit is small and migration expensive, keeping the old behavior and adding a field or operation may be better. If security is wrong, avoiding a client break is not more important than preventing data exposure; design a time-limited transition, such as temporarily supporting two security schemes, and publish a clear retirement date. See also [authentication and authorization](/en/notes/go/api-authentication-authorization-and-tenants/).

As an API evolves, avoid breaking changes that surprise existing consumers; use telemetry and access patterns to see what they actually call; speak directly with developers and partners to learn why; then try a new pattern with a small group before widening the release. These are the book’s four practical steps for API evolution, not a promise that telemetry or one beta proves every client is compatible. Logs show what is happening, but they do not explain why. *Designing Web APIs* describes Slack adding `rtm.connect` after `rtm.start` returned the application's full state even though most callers needed only a WebSocket URL. The story shows how a purpose-specific operation can reduce an unnecessary payload without forcing every client to receive the same new response.

Slack later brought channel, group, and direct-message lists into the Conversations API with a shared representation, conversation-type flags, and pagination. The book says `users.conversations` could return up to 1,000 conversations instead of the 1,001 calls in its earlier example; that is a figure from the described scenario, not a universal benchmark. Consolidation helps only when the data types share enough semantics, permissions, and lifecycle; a common response can otherwise hide distinctions consumers need.

Not every API needs versioning immediately. One interface avoids layers of dependencies and keeps code easier for internal teams to read; that maintainability matters too. If the team lacks documentation, rollout infrastructure, a way to prioritize security fixes, and capacity to support consumers, it may be reasonable to delay versioning until those are ready. The goal is to balance promised compatibility with the pace of product improvement: gather feedback, reduce friction for developers, and keep each change within what consumers can absorb.

## 21. Deprecation is a migration signal, not a shutdown

When we decide to remove a field, parameter, operation, or version, create a transition period:

1. Announce what will end, why, and what consumers should use instead.
2. Write a migration guide with before-and-after requests and responses.
3. Notify affected consumers through channels they actually follow.
4. Allow time appropriate to release cycles and the support policy.
5. Observe traffic and errors, and contact consumers if telemetry is incomplete.
6. Stop serving the old interface only after the announced date and support conditions are checked.

Deprecation notices can also reveal that consumers need more time to migrate. Listen to their feedback and revise the end date when policy, risk, and support capacity allow; in the book's Twitch example, the team extended the old API's end of life after developers reported that their integrations would break. Publish a revised schedule clearly rather than turning a projected date into a promise of indefinite support.

Give consumers a reason to move as well as a deadline. In the book's story, Slack's channel-retrieval methods became increasingly complex as features were added from 2015 to 2016. When Shared Channels launched in 2017, the team introduced a new suite of methods called the Conversations API, made migration easier, and made some data available only through those methods. Developers had a practical reason to migrate. A useful incentive is a new capability or easier use—sometimes bundled with an end-user feature—while still explaining what changes, who loses which access path, and how long the old contract remains supported. The book also quotes a 2016 GraphQL working-draft <code>@deprecated</code> directive. As with an OpenAPI deprecation marker, the annotation signals that clients should migrate; it does not itself remove a field or set a shutdown date.

Marking an OpenAPI element as deprecated tells consumers they should transition away from it. It does not remove the field, force clients to upgrade, or create a sunset schedule. Documentation still needs to show the replacement, and the implementation keeps the old behavior until policy permits its removal.

OpenAPI can set `deprecated: true` on an operation, parameter, response header, or schema property. The book treats this as compatible because the element remains available; under the MAJOR/MINOR policy proposed in this chapter, it is a MINOR change. Documentation shared with new consumers can omit deprecated elements so they do not start depending on them, while the runtime response keeps them for existing clients. This separates the documented choice the provider recommends from the contract that is actually running.

A deprecation marker helps readers but does not say exactly which element is about to disappear or which values are being narrowed. An OpenAPI diff can identify more specific changes, such as removing an enum value or making an optional parameter required. The two approaches complement each other: a marker communicates migration intent, while a diff describes the exact contract change. Both still need a migration path and consumer communication.

The support windows in the book are policy examples, not default recommendations: Salesforce at the time committed to supporting each API version for at least three years and giving at least one year’s notice before discontinuation. The 2016 GraphQL working draft made clear that deprecated fields remained queryable for existing clients while documentation and tooling marked them for migration. For Google+ Hangouts, a notice on January 10, 2017 said the API would be discontinued after April 25, 2017, with listed exceptions; developers saw warnings in documentation and responses. Figure 7-7 on the next page shows a documentation banner announcing that the API was no longer supported. These cases show why a retirement plan needs to state timing, exceptions, and where consumers will see notices; they describe the products at the historical point covered by the book.

## 22. Two HTTP headers communicate different signals

RFC 9745 defines the <code>Deprecation</code> response header to tell consumers that a resource is or will be deprecated. A <code>Link</code> header with the <code>deprecation</code> relation can point to a policy or migration documentation. Deprecation itself does not change how the resource behaves.

RFC 8594 defines <code>Sunset</code> to signal that a resource is expected to stop responding at a future time. Sunset does not merely say “this is no longer the recommended option,” and its timestamp is an expectation, not an absolute guarantee that the resource will work until that exact moment. RFC 9745 allows it to be used with <code>Deprecation</code> and requires the sunset date not to precede the deprecation date.

Illustrative example:

~~~http
Deprecation: @1793491200
Sunset: Wed, 31 Mar 2027 00:00:00 GMT
Link: <https://api.example.com/migrations/transfers-v1>; rel="deprecation"
~~~

The number in <code>Deprecation</code> is a Structured Field date; <code>Sunset</code> uses an HTTP date. A client that processes them automatically must understand both formats. Headers help a consumer discover policy while calling the resource, but the replacement, timeline, and migration instructions still belong in readable documentation.

The book’s runtime-deprecation pattern is to send <code>Sunset</code> on every response for an API version being retired. This signal helps only when the consumer, gateway, or SDK checks it; a provider SDK can log a warning, but a response header cannot make a client migrate. Keep the published retirement plan and migration instructions as well.

## 23. Follow one new status through a rollout

Return to transfer <code>tr-208</code>. The old client recognizes <code>scheduled</code>, <code>executed</code>, and <code>failed</code>. The new server wants to return <code>reconciling</code> when the payment gateway has accepted the request but has not confirmed the outcome.

| Stage | Change | Result for an old client |
| --- | --- | --- |
| Before rollout | The server returns only the three old values | The client switch always has a matching case |
| Server release A | The server can store/read the new state but does not return it to v1 | The old client does not see the change |
| New client release | The UI adds “Reconciling”; an unknown-value fallback does not label it success or failure | The new client can interpret the status when it receives it |
| Enable the feature | Only a response contract that supports the new status exposes it; old clients stay on the old contract or have a safe fallback | Avoid sending new output to consumers that are not ready |
| End the transition | If v1 cannot express the state safely, announce the new version, migration, and retirement date | Remove v1 only when policy and support permit |

In practice, old mobile clients may stay in use for a long time. We may need to keep the v1 endpoint returning a safe representation, or define how v1 represents an unknown state. Do not map <code>reconciling</code> to <code>failed</code> just to fit the old enum: a user may create a duplicate transfer. If the server cannot maintain a safe mapping, that is a reason for an explicit version transition, not a silent change in meaning.

## 24. What if only accepted input changes?

Suppose the new server **accepts** a new request value, <code>reconciling</code>, but does not return it in responses. Old clients still send <code>scheduled</code>, <code>executed</code>, or <code>failed</code>; those requests can continue to work as before. This kind of input expansion usually does not break old clients.

But a new client may begin sending <code>reconciling</code> while an old server instance still sits behind the load balancer. That request can fail. A safer rollout deploys server code that supports both old and new values first, confirms every instance is ready, and only then enables clients to send the new value. Removing the old input comes later, if the contract and policy allow it and consumers have moved.

The key difference is data direction: a new server accepting more input does not force an old client to send it, while a new server emitting an unfamiliar output requires the old client to handle it. Reasoning about direction prevents the vague conclusion “additive enums are safe.”

## 25. Check your model with a new question

An API has always returned <code>{"id":"u-482","name":"An"}</code>. We want to add <code>"timezone":"Asia/Ho_Chi_Minh"</code>. Can we conclude that this will not break clients just because the new field is optional?

**Answer:** There is not enough information yet. A client that reads only <code>id</code> and <code>name</code> and ignores unknown keys will usually continue to work. A client using a schema with <code>additionalProperties: false</code> or a strict decoder may reject the response. A client that reads the object and sends it back as a replacement may drop <code>timezone</code>. Another client may rely on the field being absent to choose a default time zone. Before deciding, learn about the parser, update semantics, how the response is used, and the compatibility policy promised to consumers.

A server-side CI test is updated for <code>timezone</code> and now passes. What does that prove? **Answer:** It proves the new response matches the new schema the team accepted. It does not prove that old clients accept the field. We still need to inspect their parsers, whether their schemas are open or closed, whether they write back the whole object, and whether the published contract allows extensions. Provider tests and consumer compatibility checks answer different questions.

## 26. Checklist before releasing an API change

- Are we changing input, output, a path, status, operation, flow, permission, or timing?
- How long may old clients, old servers, and old data coexist?
- Does the change alter meaning, presence, defaults, order, or error behavior?
- Is the new enum value sent by the client or returned by the server? Could an old node see it?
- How does the client parse an unfamiliar field? If it writes the object back, does it preserve fields it does not know?
- Do we have useful schema/API diffs, behavior tests, traffic evidence, and consumer contacts?
- Are the request schema, API metadata, generated documentation, and validation middleware updated together?
- Do related operations use a resource model clients can predict, and are their differences explained?
- Do response schemas, generated documentation, and CI validators agree on the declared schema dialect and compatibility policy?
- Can the migration be retried or rolled back? Could dual writes or backfill create divergence or excess load?
- What is the API version, where is it selected, and how long will old versions be supported?
- Do consumers have a replacement, migration guide, deprecation notice, and clear sunset date?
- Is the change going through the right channels? Do we need direct consumer contact, a response-level notice, or a notice wired into the release pipeline?
- Is the benefit of a breaking change worth the migration cost?

## 27. Keep the changelog next to the contract consumers read

Figure 15.13 uses the OpenAPI `info.description` as a general changelog and an operation's `description` to explain changes attached to a particular endpoint. Description fields support Markdown, so versions, additions, deprecated elements, and replacements can appear next to the contract consumers are reading. The book's example marks `GET /current-year-dashboard` as deprecated and points readers to `GET /dashboard`.

An OpenAPI UI can also group operations by tag. Giving every operation an `All` tag and adding a tag such as `Modified by v1.2` to changed operations lets consumers filter the release scope. A tag is navigation metadata; it does not change runtime behavior or prove a client has migrated.

A diff tool can list changes represented in OpenAPI and help draft the changelog. It cannot see every changed behavior: handling of a valid request, workflow ordering, error content, or gateway behavior can change while the schema stays identical. Add these behavioral changes manually and keep them in the same release record instead of assuming generated documentation tells the whole story.

## 28. Work through the contract-change exercises

The examples below turn the questions at the end of Chapter 15 into a step-by-step analysis and check them against Appendix 18. The compatibility explanations are an expanded technical interpretation for learners, not a verbatim copy of the answer key.

### Exercise 15.1: do the OpenAPI version fields mean the same thing?

The book's example declares `GET /v1/courses` for searching courses and adds `POST /v2/courses` for creating one. If both operations belong to one API contract, consumers need to know whether they may call them together; the two prefixes can accidentally create a half-v1, half-v2 API. Put operations under the published version boundary, or explain why the two APIs have independent lifecycles.

`info.version: athena-build.20250117.1830` looks like an implementation build label. If it changes on every deploy while the document and contract stay the same, it does not tell consumers what the API changed. Separate build/release metadata from both document and contract versions; `openapi: "3.1.0"` identifies the OpenAPI Specification version. OpenAPI Specification 3.2.1 says `info.version` is not the API version, so Figure 15.11 should be read as the author's example/convention, not the field's normative meaning in the current specification.

### Exercise 15.2: the workout request body

In the new schema, `duration` changes from an integer number of minutes to an ISO 8601 string; an old client sending a number must change. Each activity's `duration` also changes from a number to a string, and `repetitions` becomes required, so old clients that omit it can be rejected. The new `maxItems: 20` narrows valid requests: a client that previously sent more than 20 activities now fails. Adding `insane` to the enum widens the choices accepted by the server, but a client with a closed enum validator may still need an update if that value appears in a response or is echoed back.

Removing `difficulty` from the required list, by contrast, lets the server accept more requests; this is usually an input widening. It does not help a new client that omits the field when calling an old server that still requires it. When the two sides deploy on different schedules, preserve compatibility in the actual writer/reader direction or use a separate version/transition.

Appendix 18 identifies another independent change: renaming `activities[].dur` to `duration` makes an old request send the wrong property; changing that property type is a separate breaking change. Removing `difficulty` from `required` only widens the requests a server accepts. Adding `insane` widens the schema enum, but clients with closed enums still need to handle an unknown value. Adding `maxItems: 20` narrows valid requests. Reordering JSON object properties does not by itself change meaning, but it is different from renaming or changing a field type.

### Exercise 15.3: the machine-monitoring response

Renaming `machineIdentifier` to `machineId`, moving `conditionComment` and `conditionStatus` into a `condition` object, changing `date` from an integer to a `date-time` string, and changing the `id` pattern can all break clients that read the old schema. Changing `temperature` from Celsius to Fahrenheit is even more dangerous than a rename: the field and type may remain valid while the numeric meaning changes, causing a client to calculate the wrong result without an error.

Adding an optional `pressure` field is usually compatible if consumers ignore unknown fields, but it breaks parsers configured to reject them. State the unknown-field policy. A safer option may add a new `temperatureFahrenheit` field during a transition, retain the old field and unit long enough, and deprecate it after observing migration.

The Exercise 15.3 answer also notes that changing `date` from optional to required can break an old consumer that receives responses without a date. Adding `maintenance` to the `status` enum may be compatible if consumers only display values, but it can break clients with closed handling branches. Therefore, adding a field or enum value does not automatically guarantee backward compatibility; check how consumers parse and use the data.

### Exercise 15.4: paginate an event list

If `GET /events` previously returned all data but now returns at most 50 events by default, an old client that sends no `page` parameter silently receives only part of the result. Adding an optional `page` parameter does not save that client because the default behavior has already changed. Preserve the old result when pagination is not requested, let consumers opt in explicitly, or publish a new contract/version. When pagination is enabled, define stable ordering, a cursor/continuation point, and how to detect completion; otherwise, events added while reading can be duplicated or missed.

### Exercise 15.5: a generic file-upload endpoint

`POST /files` with `application/octet-stream` can be appropriate if the operation only accepts file bytes and metadata lives elsewhere. Before calling the design wrong, ask whether the contract explains the filename, media type, maximum size, access control, checksum, processing state, and how to download or delete the file. If consumers need that metadata but cannot send or retrieve it, the interface lacks information they need.

A JSON response containing one integer can be valid if that is the actual ID type, but a scalar is harder to extend than an object with named fields such as `id`, `contentType`, or `downloadUrl`. Changing a scalar to an object later can break clients. Choose a response shape with room for likely metadata up front; if the current contract is already published, add a compatible representation or operation instead of silently changing its type.

The Appendix 18 answer to Exercise 15.5 uses a response object with an `id` property instead of scalar `12345`, leaving room for future metadata without changing the representation type. If the operation creates a file, consider `201 Created` with `Location` pointing to the new resource. `Location` provides the resource address; it does not replace metadata such as filename, media type, size, or retrieval behavior.

## Sources and scope

- *Designing Data-Intensive Applications*, 2nd ed., Chapter 5, “Encoding and Evolution”: schema evolution, forward/backward compatibility, coexistence of old and new code/data, field preservation, and REST/RPC dataflow.
- *Designing Web APIs*, Chapter 4, “Design Best Practices,” PDF pp.70–73, and Chapter 7, “Managing Change”: API extensibility, feedback before broad release, early-versioning trade-offs, translation layers, compatibility, deprecation, and consumer-centered change management. The Chapter 4 Slack and Twitch stories are publication-era examples, not a universal versioning policy.
- *Designing Web APIs*, Chapter 6, PDF pp.104–109: observe actual consumer usage, talk with developers, and try a new pattern with a small group; Slack's `rtm.connect` and Conversations API illustrate adding a narrower operation or consolidating related lists. Product details and call counts are edition-specific examples, not current status or universal benchmarks.
- *Designing Web APIs*, Chapter 6, physical PDF p.111: the four-part API-evolution checklist—avoid surprising breaks, inspect usage, speak with developers/partners, and pilot a pattern with a small group. This block does not claim material from p.119 onward.
- *Designing Web APIs*, Chapter 7, physical PDF pp.131–138: consistency across similar operations, Slack’s different channel identifiers, repository-fetch response drift as usage grows, pre-merge CI and review, and reusable response schemas. Its JSON Schema example uses Draft 4.
- *Designing Web APIs*, Chapter 7, physical PDF pp.139–146: response-schema tests, request descriptions and validation, Slack API metadata and field-presence compatibility, usage-data limits, targeted communication, response-change metadata, additive-change trade-offs, and deprecation incentives.
- *Designing Web APIs*, Chapter 7, physical PDF pp.147–154: compatible and breaking-change boundaries; additive opt-in; URI, header, media-type, and query version selection; version-specific functions/controllers and translation layers; SemVer policy examples; Stripe’s source-era account/request pinning and generated version changelog; and historical Salesforce, GraphQL, and Google+ Hangouts deprecation notices. P.155 begins process management and is only the boundary to R0155.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.399–406 (printed pp.361–368): treating modifications as a full design cycle; initial extensibility; parallel API versions versus a compatible field addition; version policy and a complete change inventory; and the different compatibility rules for success/error output and request input, including bodies, headers, paths, and query parameters. PDF p.407 begins the next source block.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.407–414 (printed pp.369–376): Figure 15.7’s schema-change examples and numeric discrepancy; path, method, status, pagination, workflow, invisible-contract, and security changes; OpenAPI-diff automation and its limits; the separation between API contract and implementation versions; SemVer versus date-based versions; and the locations where a consumer can select an API version. PDF p.415 begins R0415.
- *Designing Web APIs*, Chapter 7, physical PDF pp.155–156: Figure 7-7’s historical Hangouts warning banner; documentation, deployment, security-update, staffing, and developer-support costs of multiple versions; when delaying versioning may be reasonable; and the chapter’s closing balance between backward compatibility and change velocity. P.157 begins Chapter 8 and is outside Chapter 7.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, especially Recipe 6.8 “Ignoring Unknown Data Fields,” physical PDF pp.304–308 (R0301) and Recipe 6.10 “Modifying Data Models in Production,” pp.315–320 (R0309–R0317). Recipe 6.10 concerns storage-model evolution; its author does not recommend exposing that internal model directly as an API.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 3, Recipe 3.11, “Designing for Modifiable Interfaces,” physical PDF pp.119–122: URLs, methods, and inputs are part of an interface; optional fields with defaults, new actions for required inputs, coexistence during migration, old-client tests, and the limits of relying on documentation.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.415–422 (printed pp.377–384): version-placement trade-offs and organization-wide policy; avoiding versions per resource or operation; consumer types, mobile-update signaling, and limits of usage evidence; deployment and adapter constraints for coexisting versions; breaking-change costs and benefits; extensible REST principles and representation patterns; runtime <code>Sunset</code> signals; and OpenAPI <code>info.version</code> guidance. PDF p.423 continues the OpenAPI discussion and is the boundary for R0423.
- *The Design of Web APIs*, 2nd ed., Chapter 15, PDF pp.423–430 (printed pp.385–392): distinguishing contract version from OpenAPI document version; OpenAPI `deprecated` markers, consumer documentation and diffs; Markdown changelogs and tags for modified operations; limits of generated changelogs; the chapter summary; and Exercises 15.1–15.5 on versioning, request/response schemas, pagination, and file-upload APIs. PDF p.431 is the boundary to the next section.
- *The Design of Web APIs*, 2nd ed., Chapter 15, “Modifying an API”: breaking changes across inputs, outputs, and operations; versioning, extensibility, deprecation, and OpenAPI descriptions.
- [W3C TAG, Extending and Versioning Languages Part 1](https://www.w3.org/2001/tag/doc/versioning-20060710.html): editorial draft on Must Ignore and Must Understand; explanatory background, not a universal JSON API requirement.
- [OData Version 4.02, Part 1: Protocol, Committee Specification 01](https://docs.oasis-open.org/odata/odata/v4.02/cs01/part1-protocol/odata-v4.02-cs01-part1-protocol.html), §11.4.1.4: as of this review, an OASIS draft says clients must handle unadvertised properties and notes that PATCH avoids losing omitted properties.
- [Go encoding/json/v2 package documentation](https://pkg.go.dev/encoding/json/v2): default behavior for unknown object names; see [RawMessage](https://pkg.go.dev/encoding/json#RawMessage) for holding raw JSON values.
- [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), [JSON Schema specification](https://json-schema.org/specification) (currently 2020-12; Core §10.3.2.3 and [Understanding JSON Schema: Additional Properties](https://json-schema.org/understanding-json-schema/reference/object#additional-properties) describe validation of keys not matched by `properties` or `patternProperties`), [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [RFC 9745](https://www.rfc-editor.org/rfc/rfc9745.html), [RFC 8594](https://www.rfc-editor.org/rfc/rfc8594.html), [Go 1.27 language specification](https://go.dev/ref/spec#Switch_statements), and [Go encoding/json package documentation, version 1.27.3](https://pkg.go.dev/encoding/json@go1.27.3). [Apache Avro specification](https://avro.apache.org/docs/current/specification/).

The examples are explanatory models and have not been run as a service. Support periods, version identifiers, parser behavior, and consumer capabilities depend on each API’s published contract; there is no additive-change or versioning rule that is safe for every client.

**Additional source:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.548–551 (printed pp.510–513), Exercises 15.1–15.5: distinguish OpenAPI/document/API versions; classify request/response changes; evaluate pagination behavior changes; and leave room to extend file responses.

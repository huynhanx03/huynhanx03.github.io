---
title: "Protobuf Schemas: Wire Format and Safe Contract Evolution"
category: "Network"
tags: ["grpc", "protobuf", "schema", "compatibility", "network"]
description: "Follow a message from a .proto file to wire bytes and generated Go code while clients and servers run different versions."
updated: 2026-11-27
translationKey: "network/grpc-protobuf-schema-and-evolution"
sources:
  - title: "gRPC Microservices in Go, Chapter 2, PDF pp.31–47; Chapter 3, PDF pp.48–63"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "Protocol Buffers: Language Guide (proto3)"
    url: "https://protobuf.dev/programming-guides/proto3/"
  - title: "Protocol Buffers: Encoding"
    url: "https://protobuf.dev/programming-guides/encoding/"
  - title: "Protocol Buffers: Field Presence"
    url: "https://protobuf.dev/programming-guides/field_presence/"
  - title: "Protocol Buffers: Proto Best Practices"
    url: "https://protobuf.dev/best-practices/dos-donts/"
  - title: "Protocol Buffers: ProtoJSON Format"
    url: "https://protobuf.dev/programming-guides/json/"
  - title: "Protocol Buffers: Go Generated Code Guide"
    url: "https://protobuf.dev/reference/go/go-generated/"
  - title: "Protocol Buffers: Style Guide"
    url: "https://protobuf.dev/programming-guides/style/"
  - title: "gRPC Go: Basics tutorial"
    url: "https://grpc.io/docs/languages/go/basics/"
  - title: "GitHub Actions workflow syntax"
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax"
  - title: "GitHub Actions GITHUB_TOKEN"
    url: "https://docs.github.com/en/actions/concepts/security/github_token"
  - title: "GitHub Actions Secure Use"
    url: "https://docs.github.com/en/actions/reference/security/secure-use"
  - title: "Go Modules Reference"
    url: "https://go.dev/ref/mod"
---

An API may have clients running an older version while its server has already been updated. They can still exchange data when they understand the same structure, but “the bytes parsed” does not necessarily mean both sides understood the business request the same way. We need to know what identifies a field, how an absent value differs from a default, and when a change is compatible at the wire level but alters application behavior.

This article follows an order update from a `.proto` file to the bytes decoded by a server. It connects [TCP as a byte stream](/en/notes/network/tcp-service-byte-stream/) to [how gRPC relates to HTTP APIs and RPCs](/en/notes/network/api-communication/), then focuses on Protobuf schemas, generated Go code, and compatibility across versions. HTTP/2 frames and streams are covered separately in [HTTP/2 framing, streams, and flow control](/en/notes/network/http2-framing-streams-and-flow-control/).

## A contract outlives a deployment

Suppose an Order service accepts requests to update an order. Today, clients send only an order ID; next month, the product needs to let them update a delivery note. Clients and servers are not upgraded at the same moment: an old client may still run after a new server is deployed, and an old server may still receive requests while a new client is rolling out.

A `.proto` file is a shared description used to generate data types and RPC interfaces. It is not the request currently in flight, it does not contain business validation, and it does not cause every consumer to upgrade at once. Separate these three responsibilities:

| Component | What it defines | What it does not guarantee on its own |
| --- | --- | --- |
| The `.proto` schema | Message names, field numbers, field types, presence, and RPC signatures | Every deployed version uses the same schema |
| Generated code | Go types, marshal/unmarshal functions, client stubs, and server interfaces | Valid business requests, access control, or a compatible rollout |
| The running application | How a request is interpreted, validated, and applied | A client has received new generated code just because the server changed |

In gRPC, the package, service, and method names also form the full RPC identity. A schema is therefore more than a list of message fields. This article follows fields and messages; changing the package, service, or method name also needs version management because a client may call a different RPC path.

The `v1` in a package name helps identify a contract generation, but it is not the answer to every schema change. A new field with sensible default behavior can often be added to v1; a change that breaks parsing or API meaning may need a v2 contract. In that case, a server often needs to serve both versions while clients migrate, track old consumers, and retire v1 only when there is evidence that nobody still calls it. Adding `v2` to a name without a compatibility path does not make an upgrade safe by itself.

## From .proto to Go types

Field names commonly use `lower_snake_case`, such as `user_id`. This is a consistency convention for schemas shared across languages, not a rule that the compiler accepts only that capitalization. Generated Go code converts the name to Go style, so `user_id` becomes `UserId`. Choose names that read clearly in `.proto`, then inspect the API each language generates.

A message contains fields with their own numbers:

```protobuf
syntax = "proto3";

package shop.order.v1;

option go_package = "example.com/shop/order/v1;orderv1";

message UpdateOrderRequest {
  string order_id = 1;
}

message UpdateOrderResponse {
  bool updated = 1;
}

service OrderService {
  rpc UpdateOrder(UpdateOrderRequest) returns (UpdateOrderResponse);
}
```

`package shop.order.v1` names the Protobuf namespace. `go_package` specifies the import path and Go package used by generated code. They are related but serve different purposes; changing one does not safely change the other for every client.

The `protoc` compiler reads the schema and invokes plugins to generate code for a language. In Go, `protoc-gen-go` generates message code, while `protoc-gen-go-grpc` generates the gRPC client/server interfaces. With `paths=source_relative`, the commands below write files relative to the input `.proto` file:

```sh
protoc -I . \
  --go_out=. --go_opt=paths=source_relative \
  --go-grpc_out=. --go-grpc_opt=paths=source_relative \
  order/v1/order.proto
```

The usual outputs are `order.pb.go` for Protobuf messages and `order_grpc.pb.go` for gRPC clients and servers. Change the `.proto` source and regenerate the code; hand-editing generated files will be overwritten next time and leaves the code out of sync with the contract.

This example assumes the Go module root is `example.com/shop` and the input file is `order/v1/order.proto`; the `go_package` import path therefore matches the directory where `source_relative` writes the generated files.

`.proto` → `protoc` and plugins → message types and client/server APIs → an application compiled against a contract version → messages marshaled and unmarshaled using the wire format.

Generated code helps both sides call and read messages consistently for one schema version. It does not know which version another client is running or verify that two services assign the same meaning to a new field.

## How one field becomes bytes

### Singular and repeated fields

A **singular** field holds at most one value. A **repeated** field holds zero or more values; their order is preserved when the message is serialized and parsed. Thus `repeated Item items = 2` describes an ordered list of products, including an empty list.

Do not call a default singular field “required.” Proto3 removed `required`: a scalar without `optional` may be absent on the wire and usually appears as its default value—`0`, `false`, or an empty string—when read. If the business rule must distinguish “not sent” from “sent with the default,” use explicit presence such as `optional` and define how the API handles it. `repeated` also has no separate state for “sent as an explicitly empty list.”

The Protobuf wire format does not send a field name such as `order_id`. Each present field is encoded as a tag followed by its data. The tag combines the field number and wire type:

```text
tag = (field_number << 3) | wire_type
```

The three low bits represent the wire type; the remaining bits identify the field number. For `string order_id = 1`, the wire type is `2` because strings use length-delimited encoding. The tag is `(1 << 3) | 2 = 10`, or hex byte `0A`.

If `order_id` is `"A7"`, the data contains the length `02` followed by the two UTF-8 bytes `41 37`. The complete field can be written as:

```text
0A 02 41 37
│  │  └──── the two bytes "A7"
│  └─────── data length
└────────── field 1, wire type 2
```

For `int32 number = 1` with value 150, the bytes are `08 96 01`: `08` is the tag for field 1 with varint wire type; `96 01` is the varint for 150. Each varint byte uses seven payload bits and its highest bit to indicate whether another byte follows. The seven-bit groups are read in little-endian order.

Figure 3.1 uses `int64 user_id = 1` with value `65`. The tag is `(1 << 3) | 0 = 8`, or `08`; 65 fits in one varint byte, `41`. The complete field is `08 41`. This shows the tag and value encoded consecutively, with no separate metadata block at the start of the message.

Figure 3.2 uses `user_id = 21567`, field number 2. First calculate the tag: `(2 << 3) | 0 = 16`, or hex `10`. Split `21567` into 7-bit groups from low to high: `0111111`, `0101000`, `0000001`. The first two groups have a following byte, so set their continuation bits; the varint becomes `BF A8 01`. The full field is `10 BF A8 01`. Reading it byte by byte separates three ideas: the tag identifies the field and wire type, the highest bit links varint bytes, and the lower seven bits carry data. Do not reverse the encoded bytes into big-endian order.

Common wire types tell a decoder how to find the end of the next value:

| Wire type | Name | Common examples |
| --- | --- | --- |
| `0` | Varint | `int32`, `int64`, `uint32`, `uint64`, `sint32`, `sint64`, `bool`, enums |
| `1` | 64-bit | `fixed64`, `sfixed64`, `double` |
| `2` | Length-delimited | `string`, `bytes`, nested messages, packed repeated scalars |
| `5` | 32-bit | `fixed32`, `sfixed32`, `float` |

A wire type tells a decoder how to skip or read a value, but it does not give the value its application meaning. `string`, nested messages, and packed numeric sequences all use wire type `2`; the schema supplies the type and meaning that the wire format does not carry.

Numeric type choices also affect size. Varints are usually compact for small values, but negative `int32`/`int64` values can take more bytes because of sign extension; `sint32`/`sint64` use ZigZag so small-magnitude negative values have shorter varints. `fixed32`, `fixed64`, `float`, and `double` have fixed widths. No choice is always smallest: consider the value range, how often the field appears, and measured costs.

Field numbers `1` through `15` usually need one byte for the tag; numbers `16` through `2047` need two. Smaller numbers save a little space each time a field is sent, so frequently used fields can be assigned to the first range. Protobuf does not reserve that range for us. The largest valid field number is `536,870,911`; `19,000–19,999` are reserved for the Protobuf implementation.

The book’s figure calls the tag “metadata.” A more precise model is that each field on the wire has its own tag and payload; the message does not start with one shared metadata block before all its data.

## Field numbers are wire identities

When a parser reads tag `0A`, it knows this is field number 1 with wire type 2. It does not see the text `order_id`. Field names help people, generated APIs, and JSON; field numbers let decoders identify binary values.

So do not change a field’s number just to “make the schema look tidier.” If `order_id = 1` becomes `order_id = 5`, an old client still sends the tag for field 1. A new server waiting for field 5 treats field 1 as unknown; after parsing, `order_id` has no value in the new message. The bytes may be ignored without a syntax error.

Changing a number replaces one wire identity with another. Old bytes may remain in a queue, log, cache, file, or consumer that has not upgraded. If the old number is reused for a new meaning, a decoder may accept old bytes as a valid value but assign them to the wrong concept. This is why a field number should be treated as a lasting identity.

## Absence is not the default value

A Protobuf value does not always tell us whether the client sent the field. For a proto3 scalar without `optional`, the API commonly exposes only a value: `0`, `false`, or an empty string. During marshaling, a default value may be omitted from the wire. After parsing, we cannot tell “the client intentionally sent 0” from “the client did not include this field.”

`optional` tracks presence for scalars:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
  optional string delivery_note = 2;
}
```

The compiler must support proto3 explicit presence: the current guide requires `protoc` 3.15 or later; version 3.12 needs an experimental flag. Pin the compiler/plugins and verify that the generated API actually exposes presence rather than relying on the `.proto` syntax alone.

The application defines these meanings for this contract:

- No `delivery_note`: leave the current note unchanged.
- `delivery_note = ""`: clear the current note.
- A nonempty string: replace the note with the new text.

On the wire, an absent field has no field 2. If an empty string is sent deliberately, the field is present with tag `12` and length `00`:

```text
No field 2:             ...previous fields...
Present empty field 2:  ... 12 00
```

This difference affects business behavior; it is not merely an API detail. If code reads a getter that returns `""` and clears the note in every case, an old client that omitted the field can accidentally delete data.

Nested messages track presence. Repeated fields and maps usually tell us whether the list or map has elements, not whether the client explicitly sent an empty collection. When designing an update or patch, decide for each field whether omission means “leave unchanged,” “set a default,” or “clear.” Do not infer all three actions from the same default value.

## Name the two directions of compatibility

In this article, “read” means parsing a message that was serialized earlier:

- **Backward compatibility:** a new reader can read a message produced by an old writer.
- **Forward compatibility:** an old reader can read a message produced by a new writer.
- **Wire compatibility:** the parser can recognize enough of the byte structure to parse it; this says nothing yet about business meaning or whether every field survives.
- **Application compatibility:** code still compiles and behaves according to the rules its consumers rely on.

Organizations sometimes use “backward” and “forward” for different deployment directions. This article names the writer and reader explicitly so the direction is clear.

Adding a field often lets an old parser skip an unknown tag and a new parser read an old message that lacks the field. But a parser that does not report an error has not necessarily understood the new request. The book’s pp.60–61 example adds `vat` to `CreatePaymentRequest`: a new server must handle an old client that omits the field; a new client calling an old server may parse normally while the server ignores `vat` and keeps its previous tax policy. So “it parsed” does not mean “the new feature took effect.”

The book writes `float64`, but `.proto` uses `double`. For a proto3 scalar without explicit presence, `req.Vat == 0` can mean the field was absent or that the client intentionally sent a zero rate. The condition `if req.Vat > 0` is valid only if the business domain guarantees tax is always positive; it is not a general way to detect absence. If the server must distinguish the cases, declare `optional double vat = 2` and check presence. If tax is a server-owned rule, it is safer for the server to calculate it than to trust a value sent by a new client.

For rollout, first update servers so they accept both old and new requests. Then enable clients to send the field. If several generations must coexist, define defaults, value validation, ownership of price/tax decisions, and rollback behavior as part of the API; the schema change alone does not settle them.

## Worked example: add a delivery note while old clients remain

Version 1 of the update contract contains only the order ID:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
}
```

The server stores the current note. We want to add a way to update it without requiring every client to ship on the same day. Version 2 adds field number 2:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
  optional string delivery_note = 2;
}
```

The new server handles the field based on its presence:

```text
If delivery_note is absent:
    keep the stored note
If delivery_note is present, including an empty string:
    replace the stored value with the value sent
```

In Go, the presence accessor depends on the generated API mode (Open or Opaque). Use the presence operation provided by generated code; do not call a getter and infer presence from `""` alone. The business meaning in this example does not depend on how the accessor is spelled.

| Writer | Reader | What happens to `delivery_note` | Result |
| --- | --- | --- | --- |
| Client v1 | Server v2 | The client cannot send field 2 | The server sees it as absent and, under the rule above, keeps the stored note |
| Client v2 | Server v1 | Field 2 is not in the server schema | The old server may skip the unknown field; the new note is not applied |
| Client v2 | Server v2 | Both understand field 2 | The note can be kept, replaced, or cleared depending on presence and value |

A safe rollout is to deploy servers that understand v2 first. They must preserve the old behavior when the field is absent. Then release clients that send field 2. If a client is rolled back, the new server still accepts v1 requests. If the server is rolled back before clients stop sending field 2, requests may still parse, but the note update temporarily has no effect.

### What changes if one condition changes?

Suppose the new server always writes `delivery_note` from the getter without checking presence. A v1 client omits the field, so the getter returns an empty string; the server clears the stored note even though the client intended to update another field. The wire message parses, but the application interprets it incorrectly.

We fix this with `optional` and the rule “absent means leave unchanged.” Then, when a new client sends an empty field deliberately, the server can distinguish that request from an old request with no field. The change depends on presence and update logic, not on changing transport bytes.

## Renaming a field differs from changing its number

Suppose `string order_id = 1` is renamed to `string id = 1`.

- **Binary wire:** number 1 and the wire type stay the same. A parser can read the same bytes because the name is not in the binary tag.
- **Go source:** the generated field name and accessor change; a consumer using `OrderId` may not compile against the new code.
- **ProtoJSON:** the default JSON name changes from `orderId` to `id`, so a JSON client may no longer match the contract.
- **Documentation and meaning:** a new name can lead users to interpret the field differently even though the bytes did not change.

By contrast, if `order_id` keeps its name but its number changes from `1` to `5`, source code may look unchanged while old bytes no longer populate the field. Renaming and renumbering solve different problems; one cannot substitute for the other.

## Which changes need separate review?

One compatibility label cannot answer every case. Ask what kind of parser reads old and new data, what the application does with the value, and whether consumers use JSON or generated code directly.

| Change | On the binary wire | Risk to review |
| --- | --- | --- |
| Add a field | Often readable in both directions | A new reader needs sensible behavior when the field is absent; an old reader will not apply the new field |
| Remove a field | A new parser often skips old bytes | Never reuse its number; account for stored data and old consumers |
| Rename while keeping the number | Binary bytes may parse as before | Generated Go names, ProtoJSON, docs, and source consumers change |
| Change a field number | Incompatible | The new reader does not see the old number; the old reader does not know the new one |
| Change a type | Sometimes still parseable, but not automatically safe | Range, sign, default, or wire type changes may lose or misread data |
| Add an enum value | Often wire-compatible | Consumer code may not handle the new value in a switch; include a default branch |
| Change repeated to scalar | Do not assume it is safe | Multiple values may be merged, dropped, or parsed differently than intended |
| Add or remove a `oneof` member | An old reader may not recognize the new choice | “No known branch” differs from “the client chose none”; membership changes can lose data |

A `oneof` represents mutually exclusive choices in the parsed API. If several tags from the group appear on the wire, the Protobuf parser uses its parsing rules: the last member in the byte stream becomes the active choice; embedded messages can merge according to their own rules. Do not rely on a fixed serialization order to preserve both values.

A `oneof` change must be evaluated in both deployment directions:

| Schema change | Mixed versions that may lose meaning | What the reader observes |
| --- | --- | --- |
| Add a member | New writer → old reader | The old reader may skip the unknown tag and report no known choice |
| Remove a member | Old writer → new reader | The new reader may skip the deleted tag and report no known choice |
| Move an ordinary field into a `oneof` | Old writer may send several fields → new reader | Only one choice remains active; parsing can clear another field |
| Move a field out of a `oneof` | New writer sends it with an old branch → old reader | The old reader still sees the field as a `oneof` member; only the last choice remains active |

“No known choice” can mean that the writer selected nothing, or that it sent a member the reader does not know. Protobuf does not attach a marker saying which `oneof` contains an unknown field. Parsing can finish successfully while the business choice is lost. Keep deleted field numbers reserved, deploy readers that understand the new version before new writers, and inspect messages stored by older versions. If membership must change, a new field, message, or RPC is often easier to roll out than moving a field already in use.

For example, changing `int32` to `int64` can use the same varint wire type, but an old client still holds only the `int32` range. If a server starts sending larger values before every consumer upgrades, an old reader can lose the high bits. “It parsed” does not mean “it read the right value.”

Likewise, `int32`, `bool`, and enums can all use varints while assigning different meanings. A parser may produce a value that is syntactically valid but wrong for the business operation. The safe practice is not to change the type of an in-use field without a rollout plan and concrete data checks.

## Delete fields without leaving a trap

When a field is no longer used, remove it and reserve its number and name:

```protobuf
message UpdateOrderRequest {
  reserved 3, 8 to 10;
  reserved "retired_delivery_code";

  string order_id = 1;
  optional string delivery_note = 2;
}
```

`reserved` does not erase bytes that were already written. It makes the compiler reject a future definition that accidentally reuses the old identity. Do not remove a number from the reserved list just because no consumer is visible today. Old messages may remain in a queue, log, file, backup, or an application that has not upgraded.

A parser may retain unknown fields when it reads and writes a message, but do not depend on that behavior without checking the runtime, API, and every intermediate step. Converting through JSON, rebuilding a message from an application type, or using a library that drops unknown fields can lose the data.

A field name does not replace its number on the binary wire, but reserving the name helps prevent someone from reusing it for a different concept and makes the schema easier to review. Reserve deleted enum numbers and names as well. Use small numbers for frequently sent fields, but do not trade schema history for a tidier order.

The book illustrates `protoc` and its two generated files; this article keeps that goal while correcting details that could make the examples fail to compile. On p.50, `reserved 3 to 7` includes the active field numbered 7. Make sure a reserved range does not overlap a field that still exists. Protobuf scalar types include `int32`/`int64`, `float`, and `double`; `int` and `float64` are Go type names, not Protobuf types. The service-method keyword is lowercase `rpc`.

Other listings are illustrative too: p.49 omits the semicolon after `syntax = "proto3"`; p.53 prints curly quotes around `proto3`, declares `int order_id`, and leaves a leading space in `go_package`. The Go import path in `go_package` must be a complete, valid module import path; do not copy a sample string with whitespace or an arbitrary path. Check `.proto` files against the Language Guide and Go Generated Code Guide before putting them in a build.

## Binary wire, JSON, and generated code are different surfaces

A change can be safe on the binary wire and still break another surface. Before changing the schema, list the places that use the message:

| Surface | What consumers depend on |
| --- | --- |
| Protobuf binary | Field numbers, wire types, presence, and how payloads are interpreted |
| Go or another language | Package names, field names, enums, interfaces, and generated API |
| ProtoJSON or an HTTP gateway | Field names, enum names, JSON rules, and unknown-field handling |
| Business behavior | Meaning, defaults, validation, update ordering, and permissions |
| Long-lived data | Messages already written to a queue, log, file, backup, or database |

ProtoJSON is not the binary wire format printed in a readable form. JSON uses field names and has distinct rules for enums, large numbers, defaults, and unknown fields. So renaming a field while keeping its number may still break JSON clients. If a schema is used in both binary and JSON forms, check them separately; do not infer JSON safety from successful binary parsing.

Likewise, generated Go code is a source API for one library version. A version upgrade may require consumer code changes even when old and new messages still parse on the wire. A module version says which generated package a consumer fetched; it does not prove schema compatibility.

## Generate and release a contract that can be reproduced

When each service needs an independent release, a repository can keep schemas together and place generated code in one module per language and service. Figure 3.3 in the book illustrates this split: `.proto` is the contract source; `.pb.go` contains generated messages; `_grpc.pb.go` contains the gRPC client/server surface; and each service may have its own `go.mod` and `go.sum`. A smaller version of the tree looks like this:

```text
proto-repo/
├── order/order.proto
├── payment/payment.proto
├── shipping/shipping.proto
└── golang/
    ├── order/
    │   ├── go.mod
    │   ├── go.sum
    │   ├── order.pb.go
    │   └── order_grpc.pb.go
    ├── payment/...
    └── shipping/...
```

`go.mod` defines each module and its dependencies; `go.sum` records checksums for downloaded module contents and `go.mod` files. For example, `order/order.proto` holds the contract, `golang/order/go.mod` defines its separate Go module with both generated files, and Java output can live in its own language directory.

If the Go module lives in `golang/order`, its `go.mod` declares its own import path. Go Modules uses that subdirectory as the prefix for version tags: a `v1.2.3` release may use the tag `golang/order/v1.2.3`. Starting at major version 2, the module path also needs a `/v2` suffix so clients can distinguish an incompatible API. This is part of module resolution, not just a tag naming preference. A monorepo can also use one shared module when services need the same release cadence; choose based on ownership and consumer lifecycles.

Chapter 3 of the book illustrates keeping `.proto` files in a separate repository, generating code for multiple languages, and releasing each service under a tag for consumers to import. That can help when services in several languages need one shared contract. A monorepo can also work when a team wants to update the schema and generated code atomically. Choose ownership based on teams, release cadence, and consumers; avoid several unsynchronized schema copies without a source of truth.

A pipeline should perform steps that can be repeated:

```text
Change the schema
  → check syntax, lint, and breaking-change rules
  → generate code with pinned compiler and plugin versions
  → inspect generated diffs and compile affected consumers
  → review the contract change
  → publish an immutable package/tag with release notes
  → roll out servers and clients in the chosen order
```

Figure 3.3, Listing 3.2, and the GitHub Actions workflow on p.59 show a flow: change `.proto` → use a matrix to generate each service → package Go modules → publish tags for other applications. The automation idea is useful; the commands are historical examples, not a safe release process to copy verbatim.

Listing 3.2 installs `protoc` and plugins without pinning versions, uses `go install ...@latest`, suppresses every `go mod init` error with `|| true`, and force-updates a tag with `git tag -f`. The GitHub Actions workflow on p.59 uses actions by old tags and does not declare token permissions, so actual access depends on repository/organization settings; pushing a tag requires `contents: write` for the release job. The workflow then pushes a commit and tag. Each has a different consequence: moving tools make generated diffs hard to reproduce; `|| true` can hide failures beyond the “module already exists” case; a force-updated tag makes one version name point to different contents; and an overly broad write token increases the impact of a compromised step.

Separate validation from release:

1. On a pull request, install pinned compiler/plugin versions, generate code, and check the diff or build. This job needs read access to repository contents.
2. After the contract is reviewed, a release job uses the exact reviewed commit to create an artifact or a new version tag with release notes. Only that job needs `contents: write`; pin third-party actions to full commit SHAs and grant the job only the permissions it needs.
3. Never change a published tag. If it is wrong, publish a new version and describe the correction so consumers can reproduce the dependency they received.

One operational detail is easy to miss: a push made with `GITHUB_TOKEN` normally does not start a second `push` workflow. This prevents workflow loops, but the pipeline also cannot assume the tag event it just created will launch the next job. If a release really needs another workflow, explicitly use `workflow_dispatch`/`repository_dispatch` or a least-privilege GitHub App identity; do not use a broad personal token just to bypass this behavior. CI validation does not need to commit generated files to `main`: it can check the generated diff in the job and leave commit/release for a separate reviewed step.

This flow separates three decisions: which schema is approved, which code is generated, and which version consumers receive. CI/CD automates the operations; it does not prove contract compatibility. Detailed workflow design belongs in the separate build-and-deployment note.

Do not hand-edit generated files. Do not use the `main` branch or a `latest` label as the production dependency version that must be reproduced exactly. Consumers should be able to identify the schema and generator versions behind a package, read its release notes, and run the same generation command.

## Checklist before accepting a schema change

Before merging a `.proto` change, ask:

1. Does a new field have sensible behavior when an old client does not send it?
2. Must the application distinguish absence from `0`, `false`, or an empty string? If so, does the schema track presence?
3. Does the change edit, delete, or reuse any field number or name? Have retired values been reserved?
4. What will an old reader do with a new field, enum value, or `oneof` branch it does not know?
5. What will a new reader do when an old message lacks a field or contains an old-range value?
6. Does the change affect Go source, ProtoJSON, a gateway, logs, queues, or stored data?
7. Can rollout and rollback keep both versions working at the same time?
8. Are the compiler, plugins, generated code, and released dependency pinned and reproducible?
9. What check proves the old/new reader-writer pairs and the business rules still behave correctly?

## Self-check: rename or renumber?

We change `string order_id = 1` to `string id = 1`. Then we keep the name `order_id` but change it to `string order_id = 5`. How are the changes different?

**Answer:** Renaming while keeping the number can preserve binary parsing because the tag still identifies field 1. However, the generated Go name changes, and ProtoJSON’s default name can change from `orderId` to `id`, so source and JSON consumers still need review. Changing the number from 1 to 5 changes the wire tag: an old request sends field 1, while the new server expects field 5 and does not populate `order_id` from the old value. A field name cannot compensate for a changed field number.

## Sources and further reading

- Huseyin Babal, *gRPC Microservices in Go*, Chapter 2, physical PDF pp.31–47 and Chapter 3, physical PDF pp.48–63. This article uses the sections on Protobuf contracts, code generation, repository layout, module releases, and mixed client/server versions; examples were checked against current documentation before inclusion.
- [Protobuf Language Guide (proto3)](https://protobuf.dev/programming-guides/proto3/): message definitions, field numbers, presence, and message updates.
- [Protobuf Encoding](https://protobuf.dev/programming-guides/encoding/): tags, wire types, varints, and length-delimited data.
- [Field Presence](https://protobuf.dev/programming-guides/field_presence/): implicit and explicit presence and their serialization behavior.
- [Proto Best Practices](https://protobuf.dev/best-practices/dos-donts/): reserving deleted fields and enum values, avoiding type changes, and planning for staggered deployments.
- [Protobuf Style Guide](https://protobuf.dev/programming-guides/style/): field, message, service, and enum naming conventions; style does not replace generated-API review.
- [GitHub Actions workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax): matrix jobs and least-privilege `GITHUB_TOKEN` permissions.
- [GitHub Actions `GITHUB_TOKEN`](https://docs.github.com/en/actions/concepts/security/github_token): token scope, lifetime, and why token-generated pushes do not start another push workflow.
- [Secure use reference for GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use): pinning third-party actions and reducing workflow risk.
- [Go Modules Reference](https://go.dev/ref/mod): submodules, version-tag prefixes, and module-path suffixes starting at major version 2.
- [ProtoJSON Format](https://protobuf.dev/programming-guides/json/): message-to-JSON mapping and compatibility differences.
- [Go Generated Code Guide](https://protobuf.dev/reference/go/go-generated/) and [gRPC Go Basics](https://grpc.io/docs/languages/go/basics/): plugins, generated output, and service interfaces.
- Continue with the transport layer in [HTTP/2 framing, streams, and flow control](/en/notes/network/http2-framing-streams-and-flow-control/) and the choice between [HTTP APIs and RPC](/en/notes/network/api-communication/).

Official documentation was rechecked on November 27, 2026. This article focuses on Protobuf binary wire compatibility and generated Go APIs; ProtoJSON changes, public API versioning policy, and multi-service pipeline design still need to be evaluated against their actual consumers.

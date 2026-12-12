---
title: "How Can Old and New Schemas Coexist?"
category: "Database"
tags: ["database", "schema-evolution", "protobuf", "avro", "compatibility", "migration"]
description: "Follow a new field through a rolling upgrade, Protobuf, and Avro to understand backward/forward compatibility, defaults, unknown fields, and reading old data years later."
updated: 2026-11-05
translationKey: "database/schema-compatibility-protobuf-and-avro"
---

An initial promotion record stores only a customer ID and a coupon code. Later, the application needs to store the discount amount too. We could change the code and schema in one step, but a running system rarely changes all at once: some machines have been updated while others still run old code, and old data remains in the database.

This is the problem of **schema evolution**. We will follow the new `discount_cents` field through two common binary formats, Protocol Buffers and Avro, then return to the central database question: which reader will open bytes created by which writer, today and years from now?

The chapter’s introduction contrasts two ways databases handle schemas. A relational database generally expects data to follow the current schema; a change is made through a migration such as `ALTER TABLE`. A schema-on-read database is more flexible: it can retain old and new records with different shapes and let the application interpret each shape when reading. Each approach moves the cost of change somewhere else: schema-on-write can catch mismatches earlier, while schema-on-read requires readers to recognize more generations of data.

## The writer and reader may use different versions

For an encoded and stored record, the **writer** is the code and schema that produced the bytes. The **reader** is the code and schema that reads them. A writer and reader may be two versions of the same application at different times, or two processes accessing the database at once.

We distinguish two directions of compatibility:

| Direction | Who writes? Who reads? | The question to answer |
| --- | --- | --- |
| **Backward compatibility** | Old writer → new reader | Can new code read old data? |
| **Forward compatibility** | New writer → old reader | Can old code read new data? |

The names can be confusing. Remember the direction of code evolution: new code reading old data is backward; old code reading new data is forward. A database often needs both during a rolling upgrade. Even after deployment finishes, the data can be older than all running code: a database does not forget how a record was written last year.

Compatibility does not simply mean “the parser did not fail.” A record may parse while losing a field, changing a default, truncating a number, or making code misunderstand a business state. Consider readability, meaning after decoding, and whether re-encoding preserves the same information as separate questions.

## Protobuf: the field number identifies a value on the binary wire

In Protocol Buffers, a schema declares field names, types, and a **field number**:

```proto
syntax = "proto3";

message Promotion {
  string customer_id = 1;
  string coupon_code = 2;
  optional int32 discount_cents = 3;
}
```

On the binary wire, a record does not repeat names such as `customer_id` and `coupon_code`. Each value carries a tag made from the field number and wire-type information, so a decoder knows how to read or skip the value. The tag is `(field_number << 3) | wire_type`: the low three bits identify the wire type, and the remaining bits hold the field number. For example, `discount_cents = 3` has type `int32`, whose wire type is VARINT (`0`); its tag is `24`, or byte `0x18`. The value `250` is encoded as varint `FA 01`, so the tag–value pair begins `18 FA 01`. The reader splits the tag, recognizes field 3 as a varint integer, and reads seven-bit payload groups until it reaches a byte whose continuation bit is clear.

Varints save space for small positive integers: each byte carries seven value bits, while the high bit says whether another byte follows. The example needs two bytes because `250` is greater than 127; small field numbers also make shorter tags, so numbers `1`–`15` usually use one byte for the tag. Do not generalize this positive-value example to every integer type: a negative `int32` can take 10 bytes due to sign extension, while `sint32` uses ZigZag encoding to keep small negative numbers compact.

A string field shows why the wire type matters too: `customer_id = 1` uses LEN (`2`), so its tag is `10`, byte `0x0A`; a varint length follows, then the UTF-8 bytes. A decoder can find the end of the payload and skip an unfamiliar field without knowing its name. A `repeated` field represents multiple values of the same field. They may appear as multiple occurrences of the same tag; numeric scalars may also be packed into one length-delimited payload to avoid repeating a tag for each element. So, reading the bytes correctly requires knowing the field type and encoding, not just the number of values.

Figure 5-3 encodes the book’s Person record in Protobuf in **33 bytes**. Instead of repeating names such as `userName`, each field carries a small tag that identifies its field number and wire type. This is the payload size of that example; it does not include a schema stored or transmitted separately. The full comparison with JSON and MessagePack appears in the encoding note. This number shows how a schema-based format can avoid field names, not that Protobuf is always the smallest.

### Why isn’t keeping the same name enough?

Suppose new code renames `coupon_code` to `promo_code` but keeps field number `2` and the same type. On the binary wire, the data is still identified by tag `2`; renaming does not change the tag. Conversely, keeping the name but changing its field number from `2` to `8` makes a binary reader treat it as a different field. The source-code name is not the field’s wire identity.

A field number that has been used must remain tied to that field’s meaning. When deleting a field, do not reuse its number for something else; reserve the deleted number in the schema. Reserve the field name too if you still use ProtoJSON or TextFormat, whose name-based representations follow different rules from the binary wire. So, do not conclude that “renaming is safe” without considering every encoding the data may pass through.

### Add a field and preserve unknown fields

Suppose schema v1 has only the first two fields. Schema v2 adds `discount_cents = 3`. A new reader can parse an old record: tag 3 is absent, so the reader receives a default or an absent state according to the presence rules. This is backward compatibility. In the book’s Person example, a missing string reads as an empty string and a missing number reads as `0`; if the application must distinguish “not sent” from “set to the default value,” the schema/API needs to track presence explicitly.

An old reader encountering a v2 record sees tag `3`, which its schema does not know. In binary Protobuf, the parser can recognize the wire type and retain the unrecognized bytes as an **unknown field**. Current proto3 runtimes preserve unknown fields when they parse and then serialize the same binary message. This allows an old process to pass a record along without understanding the new field.

But preservation has conditions. If the code constructs a new business object by copying only known fields, serializes to JSON and back, or converts through a model that does not retain unknown fields, `discount_cents` may disappear. “The parser ignores the unknown field” only says the code does not use it; it does not prove that a round trip preserves it. If the new field matters, check the exact transformations the application performs.

Figure 5-1 in the book illustrates this with a `photoURL` field: a new record contains the field, but an older program’s class does not know about it. The old program reads the record into its object and then writes that object back; because the object has no `photoURL`, the field disappears. The `discount_cents` example above follows the same failure step by step: successfully reading a record does not mean its data will survive a write-back.

### Follow one record through a round trip

Suppose v1 does not have field 3, while v2 has added it:

| Step | Visible value | What happens to field 3 |
| --- | --- | --- |
| v1 writer stores | `customer_id=C17`, `coupon_code=SPRING` | There is no tag 3 in the bytes. |
| v2 reader opens old record | Coupon `SPRING`; `discount_cents` absent | With `optional`, presence is false; the getter may return the default value `0`. |
| v2 writer stores a new record | `discount_cents=250` | The binary record contains tag 3 and value 250. |
| v1 reader parses binary | It interprets only fields 1 and 2 | Tag 3 is unknown; the binary runtime may retain its bytes. |
| v1 code builds a new object and writes it back | Only fields known to the old object | Tag 3 may be dropped even though the original parser did not fail. |

This is why we must test both the **read path** and the **rewrite path**. Checking only that “old code does not crash when reading” does not tell us whether the discount field survives an update.

### Defaults and presence are not always the same

In proto3, a scalar field without `optional` uses **implicit presence**: a value of `0` may mean “explicitly set to zero” or “not sent.” The generated API does not distinguish these cases through the ordinary getter value. With `optional`, the API tracks whether the field was set; the getter may still return `0` when absent, but a presence check tells the states apart. Message fields already have presence; repeated fields and maps do not distinguish “absent” from “empty” in the same way.

So if `discount_cents = 0` means something different from “discount amount unknown,” the schema needs explicit presence. Current Protobuf guidance recommends `optional` for proto3 scalar fields unless there is a specific reason to choose implicit presence. This is a rule of Protobuf’s API/wire mapping, not a general property of every binary format.

### A value can parse and still be lost

A type change may preserve wire compatibility in some cases and still be unsafe for values. For example, changing `int32` to `int64` may let an old reader parse the bytes, but if the new writer sends a value outside the `int32` range, the old reader may truncate high bits. Compatibility at the byte layer does not guarantee semantic compatibility.

You can stage such a change if you control all readers and writers: update readers first, keep writing values in the old range until no old reader remains, then start writing larger values. If you cannot control every consumer or long-lived data, that approach is riskier. Protobuf documentation distinguishes wire-safe changes from wire-compatible but potentially lossy changes; check the rules for the exact version, syntax, and encoding you use.

## Avro: a reader needs the schema used by the writer

Avro takes a different approach. A binary record is generally a sequence of values in the order given by the schema, with no field names or enough type information to decode itself. The reader needs the **writer schema**—the exact schema used to write the bytes—to divide them correctly. It can then apply a **reader schema** to produce the structure expected by the current code.

An Avro schema can be written in Avro IDL for people to author, or in a JSON representation that tools can process conveniently. It describes records, fields, types, and structures such as unions and arrays; it is not a general validation language like JSON Schema. Declaring a field as `long`, for example, does not state the business range its value must satisfy—the application still needs to validate that rule.

Figure 5-5 clarifies the different jobs of the two schemas:

| Format | During encoding | During decoding |
| --- | --- | --- |
| Protobuf | The writer uses a schema to encode each value with a field tag and wire type. | The reader uses its own schema; tags let it identify and skip fields it does not know. |
| Avro | The writer encodes values in writer-schema order, without repeating names or full type information for each field. | The decoder needs the exact writer schema to divide the bytes; a reader schema resolves fields and types into the application’s expected structure. |

An Avro payload therefore cannot describe its bytes by itself without the writer schema. In Protobuf, each field’s tag lets a decoder recognize an unfamiliar value without knowing the entire writer schema.

Figure 5-4 shows how the writer schema guides decoding at the byte level: a string starts with its length followed by UTF-8; a union records the selected branch before its value; an array records the number of values in a block, then the values and an end-of-block marker. Those bytes do not contain names such as `userName` or `interests`. The decoder follows field order and types from the writer schema; using the wrong schema can make it divide the bytes incorrectly from the first field.

For example, schema v1 is:

```json
{
  "type": "record",
  "name": "Promotion",
  "fields": [
    {"name": "customerId", "type": "string"},
    {"name": "couponCode", "type": ["null", "string"], "default": null}
  ]
}
```

Schema v2 adds a field with a default:

```json
{"name": "discountCents", "type": ["null", "int"], "default": null}
```

#### The same record in four sizes

The chapter’s figures encode the same Person record (name Martin, number 1337, and two interests) in several formats. Comparing only the payload length for that example gives:

| Representation in the book | Payload size |
| --- | ---: |
| JSON with unnecessary whitespace removed | 81 bytes |
| MessagePack | 66 bytes |
| Protobuf | 33 bytes |
| Avro | 32 bytes |

Avro is one byte shorter than Protobuf in this example, but that does not decide which format is better. MessagePack still carries field names; Protobuf carries tags; Avro relies on a schema and field order. These figures do not include a schema catalog, file/container header, or the operational cost of managing and finding schemas when a system stores or sends data. This is one example from the book, not a benchmark for every record.

When a reader uses schema v2 to read a record written with v1, the writer did not have `discountCents`; Avro uses `null` from the **reader schema** to fill the missing field. When a v1 reader reads a record written with v2, the writer’s extra field is omitted from the value it constructs. This is one way to add a field so new code can read old data and old code can read new data.

### Schema resolution matches fields by name

Avro compares the writer schema with the reader schema. Field declaration order can differ; fields with the same name are matched and their types are resolved. A field present in the writer but absent from the reader can be ignored. A field the reader expects but the writer did not encode can only be read if the reader schema supplies a default; otherwise resolution fails.

Figure 5-6 maps `userName` and `interests` even though they appear in different positions; `photoURL`, which exists only in the writer, may be ignored, while reader-only `userID` needs a default if the writer did not encode it. The figure also shows `favoriteNumber` as `long` in the writer and `int` in the reader. That is a narrowing change, not a promotion Avro guarantees; do not read the field-matching illustration as proof that every type pair can be resolved. Avro permits selected promotions such as `int` to `long`; the reverse can fail or lose a value.

Names matter in this matching step. If `couponCode` becomes `promoCode`, a new reader does not automatically know that it is the same field merely because the type and position are unchanged. An alias for the old name can help. The Avro 1.12 specification permits implementations to use aliases to map the writer schema to the reader schema, so verify that your library supports this rename path. An alias in a new reader can help it read a record written with the old name—backward compatibility. But an old reader does not automatically recognize a new name written by a new writer, so renaming alone does not guarantee forward compatibility.

Types must also be compatible. Some promotions are supported, such as Avro `int` to `long` or `float` to `double`; other changes may fail or lose values. Follow the specific resolution rules rather than comparing field names alone.

### Why doesn’t Avro assign field numbers?

In Avro, field names in the schema are enough to match writer and reader; an administrator does not have to assign a tag number to every column. This is convenient when generating a schema from a relational table for export: each column can become a field, and a new schema can be generated when the column list changes. With Protobuf, each field needs a stable number; a schema generator must remember used numbers and never reuse an old one. This is a trade-off in schema management, not evidence that one format is always better.

### Defaults, null, and optional fields

Avro names compatibility directions by schema version: a writer using a newer schema than the reader is **forward compatible**; a writer using an older schema than the reader is **backward compatible**. It is still the same writer–reader question, but we must identify which side has the newer schema.

A default is primarily used when **reading**: the writer schema has no field that the reader requires, so the reader supplies its default. A default does not let the writer omit the field while encoding. If a field can be null, its schema needs a union containing `null` and the value type; to use null as the default, `null` must be the first branch under Avro’s rules. This makes optionality visible in the schema, but its meaning still differs from an omitted JSON field or SQL `NULL` if the application maps them inconsistently.

The clearest rule is to look for a field the reader requires but the writer did not provide: the reader schema must have a default. When adding a field, a new reader uses its default to read an old record that lacks the field; without one, backward compatibility breaks. When removing a field from a new writer’s schema, an old reader may still require it; if the old reader schema has no default, forward compatibility breaks. Making a field nullable does not create a default by itself. Adding a branch to a union has a similar direction: a new reader may read data from an old writer, but an old reader may not understand a value from the new branch.

## The same change in two formats

| Change | Protobuf binary | Avro |
| --- | --- | --- |
| Add `discount_cents` | Assign a new field number. New readers read old data using default/presence; old readers encounter an unknown tag. | New readers need a default if old writers did not encode the field; old readers can ignore the extra field written by new writers. |
| Rename a field | Binary wire still uses the field number; the source API changes. ProtoJSON/TextFormat may depend on the name. | Resolution matches by name; a compatible rename needs an alias, and implementation support must be checked. |
| Change field number or order | Changing the field number changes binary wire identity; declaration order is not identity. | There are no field numbers; readers match by name, so declaration order can differ. |
| Remove a field | Remove the definition but reserve the number; reserve the name if using ProtoJSON/TextFormat. | If an old reader still expects it while the writer no longer emits it, the old reader needs a default to avoid an error. |
| Change a type | Some changes can parse but truncate or change semantics; roll them out carefully. | Reader/writer schema resolution permits some promotions; other cases may not match. |

This is why “keep the field name and it will be compatible” is not a sufficient rule. Protobuf binary identifies a field by number and wire type; Avro needs the writer schema, then matches fields by name and type. JSON representations, generated application code, database migrations, and business semantics add further conditions.

## How can a database keep multiple schema generations?

### Store enough information to decode old records

An Avro file may contain many records sharing one schema; its container header stores the writer schema once. A database may write individual records at different times, each encoded under a different schema. One approach is to store a `schema_id` or `schema_version` with the payload and look it up in an immutable schema catalog. Do not keep only “the latest schema”: a record written five years ago still needs its writer schema to decode it.

With Protobuf, tags help identify and skip unknown fields, but the reader still needs a suitable message definition to interpret fields it knows. If old schemas are deleted, interpreting old fields, converting them to a new model, or auditing history may fail. A schema catalog also documents stored data and enables compatibility checks before deployment.

Schemas also let tools generate types for statically typed languages and catch some errors at compile time. A Protobuf schema describes fields and types, but it does not replace arbitrary business rules: `discount_cents` can have the correct numeric type and still be negative or violate a coupon policy. The application must validate those conditions separately. Protobuf/Avro schema languages are generally more focused than general JSON/XML schema validation; the same schema can be used across multiple languages. Keep the number of simultaneously active schemas manageable: every concurrent version increases the writer/reader pairs that must be checked.

### Code deploys faster than data migrates

During a rolling upgrade, old writers, new writers, old readers, and new readers may coexist. Every database read or write sends data to a current reader or to your future self. So, confirming only that “new code reads old data” is not enough; find any old process that may read a new record and whether it writes that record back.

A database also contains records from many generations: one created a moment ago and another not updated for years. Replacing all code in minutes does not mean the data has been converted. Rewriting millions of records can be expensive, so systems often defer migration or run it in the background. An LSM tree may encounter a record during compaction and write it in a newer format; many relational databases can add a simple column with a null default without an immediate rewrite. When an old row is read, the engine may return `NULL` for a column that was never encoded, making the row appear to use the new schema even though its on-disk bytes still have the old shape. Exact behavior depends on the engine, version, and change.

If a single-valued attribute becomes a list, or data moves to another table, a backfill and application-level change are often required. That is a data migration, not just an edit to a schema file. For a backup or archive, an immutable copy can be re-encoded with the current schema for a consistent snapshot. Avro Object Container File can store the writer schema once in its header; if the dump is intended for analysis, a columnar format such as Parquet may be a better fit. A consistent copy is easier to read later but requires re-encoding; live records may still have several historical schemas.

## A controlled sequence for a change

For the new discount field, one possible sequence is:

1. **Expand readers first.** Make the new schema able to read old records: define a clear default/presence state, and keep the application working when no discount amount exists.
2. **Deploy compatible readers.** Wait until old processes no longer read/write records that may contain the new field, or prove that their round-trip path retains unknown fields.
3. **Start writing the new field.** Do so only when every active reader understands it or preserves it. For Protobuf, check unknown-field preservation in the actual binary path; for Avro, check writer/reader schema resolution.
4. **Backfill if the product needs old records populated.** Without a backfill, code must handle both records with and without the field, possibly for a long time.
5. **Stop relying on the old field before removing it.** Deletion comes last: reserve the number in Protobuf and reserve the name if using ProtoJSON/TextFormat, retain the schema/default needed in Avro, and keep the catalog long enough to decode old records.

This is not a mandatory recipe for every engine. The right condition depends on whether old readers rewrite records, whether binary or JSON passes between them, what the default means, and how long records live. Draw the writer/reader matrix and try the data paths before enabling the new writer.

## Check your understanding

1. **What is backward compatibility?** New code can read data written by old code. For a database, a new reader opens a record that has no `discount_cents` yet.
2. **What is forward compatibility?** Old code can read data written by new code. It does not mean the old code understands a new field or will preserve it when rewriting the record.
3. **Why not change a Protobuf field number when renaming it?** Binary wire uses the number as its tag; keeping it preserves field identity. When deleting it, reserve the number so a future field is not mistaken for old data.
4. **Without `optional`, can a proto3 scalar distinguish absent from zero?** The generated API generally does not track presence for an implicit scalar; use `optional` when the application must distinguish the states.
5. **Why does Avro need the writer schema?** The binary data does not contain enough names/types to divide the record by itself. The writer schema decodes the bytes; the reader schema then resolves them into the structure the application expects.
6. **When is an Avro default used?** When the reader expects a field missing from the writer schema. A default does not mean the writer may omit that field during encoding.
7. **Why is a registry that keeps only the latest schema insufficient?** Old payloads may have been written with another schema. Without the original writer schema, a reader no longer knows how to decode them correctly.
8. **Before deleting a stored field, what should you ask?** Does an old reader still need it, can old records be read again, which default/resolution applies, has the field number been reserved, and will the payload/schema catalog survive long enough?

## From encoding to schema evolution

Schema evolution succeeds when the writer and every live reader agree on how to interpret a record, including old records and records passed through an intermediary that does not know the new field. Parsing is the starting point; preserving the value, presence, and meaning after a round trip is what must be proven.

Chapter 5’s summary places this problem in the lifetime of data: a format affects both storage efficiency and how easily a system can change. For a database, the writing process encodes data and the reading process decodes it; during a gradual upgrade, both compatibility directions matter. That is why you must retain enough information to interpret old records instead of assuming that deploying new code also changes the data.

### References and scope

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chapter 5, PDF pp. 185–186, 193–204, and 216: coexistence of old/new code and schemas, Protobuf tags, Avro writer/reader schemas, schema lookup, long-lived data, database dataflow, and the compatibility summary. REST/RPC/workflow/event-driven sections are outside this note.
- [Protocol Buffers: proto3 language guide](https://protobuf.dev/programming-guides/proto3/), [wire encoding](https://protobuf.dev/programming-guides/encoding/), and [field presence](https://protobuf.dev/programming-guides/field_presence/): field numbers/tags, varints, defaults/presence, unknown fields, wire-safe changes, and round-trip preservation.
- [Apache Avro 1.12.0 specification](https://avro.apache.org/docs/1.12.0/specification/): writer/reader schemas, resolution, defaults, aliases, and type promotion.


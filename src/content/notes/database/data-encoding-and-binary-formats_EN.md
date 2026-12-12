---
title: "How Does Data in Memory Become Bytes?"
category: "Database"
tags: ["database", "encoding", "serialization", "binary-format", "json", "data-format"]
description: "Follow a value from memory to bytes on disk or on the wire, and learn how lengths, types, endianness, JSON, CSV, binary formats, and missing values affect meaning."
updated: 2026-11-05
translationKey: "database/data-encoding-and-binary-formats"
---

An application may see a customer as an object containing an ID, a name, an amount, and a discount status. A database needs a rule for turning that information into bytes: write it to disk, send it over a network, and read it back without mistaking a name for an amount.

We will follow the same record through memory, JSON, CSV, and a binary format. The goal is not to pick one universally “best” format. It is to understand what each format preserves, which contract a reader needs, and where precision or meaning can be lost.

## An in-memory object is not a byte sequence

In a program, a value may consist of objects connected by pointers, separately allocated memory, language-specific types, and runtime metadata. A pointer such as “address 0x…” is meaningful only inside the current process’s address space. Sending that address to another machine does not send the object it points to.

**Encoding** is the rule that turns a value into bytes. **Decoding** reads bytes by the corresponding rule and reconstructs a value. We also call these steps serialization and deserialization, or marshaling and unmarshaling. In transaction theory, “serializability” means that a transaction result is equivalent to some serial execution order; that is a different meaning of serialization.

```text
object in memory
  customer_id: 9007199254740993
  amount:      19.99 USD
  name:        "An"
  discount:    unknown
        │ encode according to a format and schema
        ▼
bytes:  [header][customer ID][amount][length + name][discount state]
        │ store or transmit
        ▼
bytes are read under the same contract
        │ decode
        ▼
object received by the program
```

Those arrows work only if the reader understands the byte layout. If the writer and reader use different rules, the bytes still exist, but their meaning may be completely wrong. A format therefore needs to say enough about which fields are present, their order or identifiers, their types, their boundaries, how missing values are represented, and which version of the rules applies.

## A variable-length field needs a boundary

If every field has a fixed size and order, a decoder can calculate each position with offsets. Names, addresses, arrays, and BLOBs often have variable lengths. After reading the bytes of a name, how does the decoder know where the next field begins?

One approach is to put the **length before the data**. For example, `02 41 6E` might mean: a one-byte length `02`, followed by two UTF-8 bytes, `41 6E`, for “An.” This example illustrates a rule; a real format must define the size and endianness of the length field, as well as its maximum value.

For text with accents, a length in **bytes** may differ from a length in characters. A Vietnamese character, for example, can take multiple bytes in UTF-8. If the writer counts characters but the reader slices by bytes, later fields can shift or the text can become invalid.

A format can use a delimiter, a terminator, or an offset–length pair instead of a prefix. A delimiter must be escaped when it appears in the value. A zero-terminated string is unsuitable if the content may contain that byte. An offset–length pair lets a reader jump directly to a variable-length field, at the cost of storing and validating more metadata. There is no free choice: each design trades simplicity, access patterns, overhead, and resilience to malformed data.

## Numeric types need byte-level rules

Suppose a field stores the integer `0x01020304` in four bytes. **Big-endian** writes the most significant byte first: `01 02 03 04`. **Little-endian** writes the least significant byte first: `04 03 02 01`. Both are valid. The decoder must know the format’s rule; it cannot infer it from the processor currently running.

Numeric types also need rules for byte width, signedness, and encoding. Some formats use fixed-width values; others use variable-length integers so small numbers take fewer bytes. IEEE 754 floating-point values pack a sign, exponent, and fraction into a finite bit pattern. Many decimal values have no finite binary representation, so arithmetic may produce an approximation. “Fits in a floating-point field” does not mean “preserves a money amount exactly.”

## Example: a large customer ID and an amount

Consider this hypothetical record:

| Field | Value to preserve | What the contract must specify |
| --- | --- | --- |
| `customer_id` | `9007199254740993` | This is larger than JavaScript `Number`’s consecutive safe integer range; do not assume every JSON consumer preserves it exactly when sent as a number. |
| `amount` | `19.99 USD` | Preserve exact decimal meaning and define the unit/scale. If storing integer cents, the contract must confirm a scale of 2 for this currency and define refunds. |
| `name` | `"An"` | Specify the character encoding and how the reader finds the end of the string. |
| `discount` | no known value | Distinguish “unknown,” “not applicable,” and “field not sent.” |
| `receipt_bytes` | an arbitrary BLOB | These are bytes; they are not automatically UTF-8 text. |

Different formats can preserve the same intended meaning in different ways:

| Format | Example representation | What to watch |
| --- | --- | --- |
| JSON | `{"customerId":"9007199254740993","amount":"19.99","name":"An","discount":null}` | JSON distinguishes strings from numbers but does not define a separate integer-versus-float type or a money scale. Using strings here is an intentional application contract; consumers must know how to validate and interpret them. |
| XML | `<record><customerId>9007199254740993</customerId><amount>19.99</amount></record>` | Element content is text. A schema or external contract must say whether it is an integer, decimal, or string and how to validate it. |
| CSV | `customer_id,amount,name,discount` followed by `9007199254740993,19.99,An,` | CSV is mainly tabular text. An empty cell does not by itself mean null, an empty string, or omission; quoting and embedded commas also need rules. |
| Schema-based binary | `field-id + type/length + value` under an agreed schema | It can avoid repeating field names and is often compact; reading it correctly requires the matching format/schema. The exact encoding varies by format. |

The table highlights an important point: **the outer format does not decide business semantics**. The JSON string `"19.99"` still needs a contract that says it means USD, a decimal with two places, or something else. If a database uses `DECIMAL`, the driver and application must also agree on conversion; do not assume a language receives an exact decimal if its library parses it as a binary float.

### A schema validates shape but does not decide evolution

JSON Schema and XML Schema can describe types, required fields, value limits, and deeper validation rules, such as requiring a string to match a pattern. They can help validate data at a boundary, but they do not protect an application from incompatible schema changes. Schemas can also become complex; JSON Schema has options for allowing or rejecting undeclared fields. If a reader rejects a new field, data written by a newer version may not pass validation. If the reader accepts it and then writes a record back while dropping unknown fields, information may be lost. Know whether the validator uses an open or closed schema and how it handles unknown fields.

For example, suppose we want a JSON object to behave like a map: every key is a string containing only digits, and every value is a string. In JSON, an object key is still text; the regular expression checks its shape but does not turn it into an integer.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "patternProperties": {
    "^[0-9]+$": { "type": "string" }
  },
  "additionalProperties": false
}
```

`patternProperties` applies the value schema to properties whose names match the pattern. With `additionalProperties: false`, a key that does not match is rejected; omitting this constraint or allowing additional properties creates an open model that can accept keys the schema does not know. An open model can make it easier for new data to pass through an old reader, while a closed model catches misspelled or out-of-contract fields earlier. JSON Schema also supports `if`/`then`/`else`, named types, and references to external schemas. These tools express richer rules, but they can make schemas harder to read, compatibility-check, and operate—especially when a schema must be fetched from elsewhere. XML Schema has similar trade-offs.

### Large integers and floating-point values

JSON has one general number syntax. Many consumers turn that token into IEEE-754 binary64; JavaScript `Number` can represent every consecutive integer exactly only through `2^53 - 1`. A larger identifier should remain a string, or use a large-integer type/schema that every consumer supports consistently. IDs are usually used for identity, not arithmetic; converting one to a floating-point value can make two different IDs become the same value.

Money usually needs an exact rule. You can use a decimal type supported end to end, or an integer in the smallest unit if the business domain and currency allow it. For example, `1999` cents means `19.99 USD` only when the currency and scale are stored or fixed explicitly. Do not choose `FLOAT` or `DOUBLE` as a shortcut just because the value appears to have two decimal places.

### Strings, bytes, and emptiness

JSON and XML represent Unicode strings; they do not provide a general arbitrary-byte value that can be placed directly in a string. To carry bytes in text, Base64 is one option, but it typically increases size by about one-third and requires another encoding/decoding step. For large BLOBs, storing binary directly in a format that supports it may be more suitable; the decision also depends on how the database stores, backs up, and queries the content.

Keep these three states distinct:

1. **Null value**: the field is explicitly present with no value, if the schema permits it.
2. **Absent field**: the writer did not send the field; this may mean a default, old data, or an intentional “leave unchanged.”
3. **Empty string**: a value is present, but its length is zero.

In JSON, `"discount": null`, a missing `discount` key, and `"discount": ""` are different data. A patch application might interpret an absent field as “keep the current value” and null as “clear it,” but that is an application contract; JSON does not impose those meanings. CSV needs an extra convention for empty cells. In a database, SQL `NULL` is a logical column state; mapping it to or from JSON null or an absent field must be defined explicitly.

## Text, schema-less binary, and schema-based binary

JSON, XML, and CSV are readable by people, widely supported, and often convenient for exchanging data between languages. In return, repeated field names add overhead; XML is verbose; CSV does not carry nested structure or a clear schema; and parsing still requires agreement on types, escaping, character encoding, and the meaning of missing values. CSV is also ambiguous about empty strings, delimiters, quotes, and a cell’s type; adding a column often requires coordinated updates to the writer, header, and reader. XML can express types through a schema, but without one, `19.99` is still just text.

Binary variants of JSON and XML come in many forms: MessagePack, CBOR, BSON, BJSON, UBJSON, BISON, Hessian, and Smile are examples on the JSON side; WBXML and Fast Infoset are examples on the XML side. They can reduce size or make parsing convenient in some settings, but they are not as widely adopted as textual JSON/XML. Some add types such as distinct integer and floating-point values or byte strings; many retain the JSON/XML data model and still encode field names because no external schema defines them. They are therefore not automatically as compact as formats that use a schema to omit names; nor can we conclude that “binary is always faster” without measuring the actual data, libraries, hardware, and workload.

The book’s MessagePack figure encodes the sample record `{ "userName": "Martin", "favoriteNumber": 1337, "interests": ["daydreaming", "hacking"] }` in 66 bytes. The same JSON takes 81 bytes after unnecessary whitespace is removed. This is a concrete comparison showing that binary can be smaller, not a benchmark representative of every record or library; the saving may not justify losing direct human readability. Other formats, such as Cap’n Proto and FlatBuffers, are designed to let a reader inspect fields directly from a buffer with less copying. That can help for suitable workloads, but it introduces format-specific layout and access rules; “zero-copy” is not a general property of all binary formats.

A schema-based binary format describes field names and types outside each record, then stores only what is needed to identify fields and values. This avoids repeating names and makes the schema useful documentation. In return, a reader needs to find the correct schema, and schema changes must follow compatibility rules. Protocol Buffers and Avro are two examples, but they identify fields and resolve schemas differently. The next note will cover reader/writer schemas, field numbers, defaults, and evolution in detail. For now, remember that compact binary data often relies on a stricter decoding contract.

### A database also encodes data on the connection

A similar boundary appears when an application talks to a database. Many databases have their own binary protocol for sending queries and returning results; the server encodes its response, and the database driver decodes those bytes into values in the application language. JDBC and ODBC provide shared APIs for applications, but that does not mean every database uses the same wire format. Keep separate the API called by the code, the protocol on the connection, and the schema of the data stored on disk.

## Why not serialize objects using one language’s format?

A serializer tied directly to classes and a runtime can be convenient: pass in an object, get bytes, and call the reverse function later. Java serialization, Python `pickle`, and Ruby `Marshal` are examples tied to language ecosystems. The data may then depend on class names, runtime versions, internal structures, or rules understood by only that language. Another language may not be able to read it; a code upgrade may change the structure; and data may outlive the serializer version.

A more serious risk is that some object-decoding mechanisms let the input choose which classes to instantiate. If the bytes are untrusted, deserialization can trigger dangerous behavior or code execution, depending on the library and configuration. Do not deserialize untrusted data just because it was “serialized.” Use a format with a constrained structure, validate inputs, and check versions.

## A format is also a storage contract

A database may store records using fields with lengths, offsets, slots, or pages. When many records share a fixed schema, a format can use field positions instead of repeating field names. A variable-length field can use an offset and length for direct access. At page level, a slotted page separates location metadata from cells; when a record moves inside a page, a slot can provide a stable reference within that page. This connects encoding one value to physical data organization; each engine has its own format.

An on-disk format must also consider versions and reopening old data years later. A file format can use a header, magic value, or version to identify how to decode it. That is a question about reading stored bytes. It is related to, but not the same as, an application schema or API version; the next note focuses on readers and writers using different schemas.

A database dump is often written once and then kept immutable, making a container format such as Avro Object Container File useful when many records share a writer schema stored in the header. If the dump will mainly support analytical queries, a columnar format such as Parquet may fit better because its layout is designed for reading columns. When copying data into an archive, we can encode the copy under the current schema to make the snapshot consistent even if live data still has historical schemas; weigh that benefit against the cost of re-encoding and how the archive will be read.

## Choose a format by asking concrete questions

Before choosing, ask:

- Where is the data written, and who will read it: the same process, multiple languages, a long-lived database, or an exchange file?
- Must people inspect it by eye, or have compactness and parse cost been measured as real constraints?
- Which types must remain exact: large IDs, decimals, time, enums, bytes, or missing values?
- Where does the schema live, how does a reader find it, and how will old data be read after the code changes?
- Is the input trusted, and how will the decoder limit size, nesting, and the object types it can construct?

For debug logs or simple exchange between different systems, JSON may be operationally easy. For flat tabular import/export, CSV can be convenient if null, quoting, and types have clear conventions. For many long-lived records, schema-based binary can reduce repetition and control types, provided schema/version management is disciplined. For a large binary payload, do not turn bytes into text unless there is a reason.

Do not choose only from one benchmark number or a file extension. Test a real record containing a large ID, money, Unicode, null/absent values, and a BLOB. Encode and decode it through the libraries you will actually use. Compare values before and after, including a round trip across languages and data written by an older version.

## Check your understanding

1. **Why can’t we write an in-memory object directly to disk?** Its pointers and internal layout depend on the process/runtime. A format with independent rules is needed so a reader can reconstruct values.
2. **What number is `01 02 03 04`?** That is unknown without width, signedness, and endianness. For the four-byte integer `0x01020304`, it is big-endian; the same number in little-endian is `04 03 02 01`.
3. **Why handle `9007199254740993` carefully in JSON?** A consumer such as JavaScript `Number` cannot exactly represent every integer above `2^53 - 1`. Use a string or a large-integer contract supported by every reader.
4. **Is `discount: null` the same as omitting `discount`?** No. Null is explicit; absence can have a different meaning defined by the schema or application.
5. **Is binary always faster and smaller than JSON?** No. Schema-less binary may still repeat field names; performance depends on the format, data, parser, and workload. Measure the actual case.
6. **Why can a language-specific object serializer be dangerous?** Data may depend on a runtime/class, and some decoders can instantiate objects from input; untrusted input needs a safe decoder and explicit limits.

## A format also determines how data survives change

The key idea is that a format determines how to read bytes, while the schema and contract determine what those bytes mean. A record is trustworthy only when writer and reader agree on types, boundaries, missing values, precision, and how changes are handled. As Chapter 5’s summary emphasizes, a format also affects data size and how safely a system can be upgraded.

Chapter 5’s summary groups the choices into a few families. This table is not a ranking; it is a reminder to ask who will read the data, how explicit the schema must be, and how long the data must survive change.

| Format family | Strength | Limitation to remember |
| --- | --- | --- |
| A serializer tied to one language | Often convenient within the same runtime. | Harder to share across languages and may become incompatible when code or the runtime changes. |
| Text formats such as JSON, XML, and CSV | Widespread, human-readable, and easy to exchange. | A schema may be absent or optional; numbers and binary strings can be ambiguous unless readers agree on their meaning. |
| Schema-driven binary such as Protobuf and Avro | Can be compact and efficient, with explicit writer/reader rules for changes. | Reading requires a decoder and the right schema; the bytes are not inherently human-readable. |

For a database, the same principle becomes a concrete path: the writing process encodes a value before storing it, and a later reading process must decode it. Because data may outlive the code version that wrote it, format choice always raises questions about schema and compatibility.


### References and scope

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chapter 5, PDF pp. 185–193, 201, 204, and 216: encoding/decoding, language-specific serialization, JSON/XML/CSV, precision, binary variants, schema trade-offs, the protocol/driver between an application and a database, and the summary’s point about evolvability. Protocol Buffers/Avro on pp. 194–200 were reviewed to define the boundary; schema resolution is covered in Note 11.
- Alex Petrov, *Database Internals*, Chapter 3, PDF pp. 86–95, 96–100, and 101–107: file formats, endianness, primitive/variable-length values, offset–length, page/cell/slot layouts, and format versioning.


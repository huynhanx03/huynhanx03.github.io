---
title: "Choose a Data Model Around Access Patterns"
category: "Database"
tags: ["database", "data-models", "relational", "document", "key-value", "graph"]
description: "Compare relational, document, key-value, and graph models through one customer profile; choose based on how data is read, connected, changed, and kept consistent."
updated: 2026-11-05
translationKey: "database/data-models-relational-document-key-value-and-graph"
---

A customer profile has a name, a home region, past jobs, and contact details. If the profile page always needs all of them at once, it may seem natural to store them together. But organizations, regions, and comments also appear on other screens. If every profile copies an organization’s name, changing that name means updating many copies.

That is a **data-model** decision: how an application represents entities, relationships, and common access paths. We will use the same profile example to compare relational, document, key-value, and graph models. The goal is not to find one model that wins every case. Each choice makes some operations more natural and makes others more expensive.

## A data model sits between the domain and bytes

We can look at a database in layers. At the application layer, we talk about people, organizations, and jobs. A logical data model represents them as tables, documents, or nodes and edges. The database then turns that logical model into pages, indexes, and bytes in memory, on disk, or over a network; hardware represents those bytes through physical states. Each layer hides some details of the one below it, so we can change an implementation without rewriting every query.

That is why knowing that a system uses a document model does not tell us how documents are encoded or written to disk. Two databases that both accept JSON may differ in how they build indexes, read a nested field, and write data when a document changes. We will keep the logical-model question separate from encoding and storage-engine details covered later.

A model is also different from a query language. With SQL, Cypher, or SPARQL, we describe **which result we want**: the conditions the data must meet and how the result should be sorted, grouped, or aggregated. We do not have to specify each step of **how** to retrieve it. The query optimizer can choose indexes, algorithms, and JOIN order, and may even parallelize the work across CPU cores or machines. An application that implements the algorithm itself has to organize those steps. Separating query intent from execution lets the database improve its engine without requiring query changes, but declarative does not mean every query is cheap. We will study how to read an execution plan in the query-processing note, and graph queries have their own article.

## Start with what the application reads and changes

Imagine a profile page that needs a name, avatar, current region, a few recent positions, and contact links. A search page needs everyone who has worked for one organization. Another page opens the newest comments about a person. These screens concern the same “profile,” but they do not necessarily need the same way of fetching data.

Describe the data before choosing how to store it:

- A person has one profile; the profile may have several job positions.
- Each position refers to an organization; an organization may appear in many profiles.
- A person may have several contact methods.
- A person may receive many comments; another person may have written each comment.
- An organization’s current name may change, while a name printed on an old contract may need to remain as it was when signed.

These rules reveal one-to-many and many-to-many relationships, shared data, and historical facts. They also help answer a more useful question than “tables or JSON”: which parts are usually read together, which change independently, and which must be searchable in the reverse direction?

**Cardinality** describes how many other objects one object may be related to: one-to-one, one-to-many, or many-to-many. The same business relationship can be represented in different ways, but the storage model must support the queries and rules the application needs to preserve.

## The relational model: separate facts by entity and connect them with keys

In the relational model, each **relation** (usually called a table in SQL) is a set of **tuples** (usually called rows) with the same structure. Tuples have no fixed order; a query must request sorting when order matters. Each table describes a kind of structured fact. A simple representation might contain:

| Table | One row represents |
| --- | --- |
| `users` | One person and their current attributes. |
| `organizations` | A shared organization. |
| `positions` | One period in which a person worked for an organization. |
| `comments` | One comment about a profile. |

A `positions` table might contain `user_id`, `organization_id`, `title`, `started_on`, and `ended_on`. The person–organization relationship is many-to-many: a person can work for several organizations, and an organization can have many people. Each `positions` row records one particular connection; `user_id` and `organization_id` are its two ends.

We can find everyone who has worked for organization O7 by filtering `positions` on `organization_id` and joining to `users`. To query efficiently in both directions, the system may need suitable indexes on both foreign-key columns. Indexes help reads along chosen paths, but they take space and must be maintained on writes; they are not free.

Needing a JOIN is not automatically evidence of a poor design. A JOIN reconnects facts that were placed where they belong: changing O7’s name updates one row in `organizations`, not every profile that mentions it. In return, a page that needs several parts of a profile may have to read several tables or run a more involved query. We balance that cost against correctness when data changes.

Regions illustrate another many-to-one relationship: many people may belong to region R4. Storing `region_id` that points to one canonical region record avoids multiple spellings for the same place, distinguishes places with the same name, and lets us rename a region in one place. The ID has meaning only within the database and can remain stable when the display name changes. A canonical list can also support localized names or searches for people in a geographic area such as the US East Coast; the string “Washington, DC” alone does not encode those relationships. If the application only accepts a free-form address and never needs to search by region, storing the text directly may be reasonable; the choice depends on how the data is used.

## Documents: group a data tree that is usually read together

If a profile page usually displays a person’s name, region, a few recent positions, and contact details together, we can group the parts that belong to that person into one document:

~~~json
{
  "user_id": "U17",
  "name": {"first": "Linh", "last": "Nguyễn"},
  "region_id": "R4",
  "positions": [
    {
      "organization_id": "O7",
      "title": "Engineer",
      "started_on": "2022-03"
    }
  ],
  "contact": {
    "website": "https://example.test",
    "public_email": "linh@example.test"
  }
}
~~~

One document read can retrieve several related fields without joining multiple tables. This is **locality**: data an application commonly uses together is placed near one another in the representation or storage layout. For tree-shaped data, such as a profile containing a few items that belong only to that profile, a document can fit the application’s shape naturally.

### Locality depends on the data the application actually reads

Many databases store a document as one continuous value encoded as JSON, XML, or a binary format such as BSON. If a page usually reads most of the document, one lookup may be cheaper than many index lookups and disk reads when the data is split across tables. But locality becomes wasteful when a page needs one field from a very large document. Many engines also rewrite much or all of a document when updating it; keep documents reasonably small and avoid frequent tiny updates. The details depend on the engine.

Grouping related data closely is not exclusive to document databases. Some relational systems can also place related rows together: Cloud Spanner has interleaved tables; Oracle has multi-table index cluster tables. Wide-column systems such as HBase or Accumulo group columns with a shared purpose into column families. These are product-specific storage-layout choices; do not assume every relational or document database has the same layout.

Locality helps only when the application really reads most of the document together. If a screen needs only a name but the system has to load and transfer a huge document containing tens of thousands of comments, keeping everything together makes that read heavier. If changing one small field requires the engine to rewrite a large document, that update may also cost more. Physical storage differs by product, so measure on the actual engine; do not assume every document database writes an entire JSON value the same way.

A small, bounded list that belongs to one profile—such as a few contact methods—is often easier to embed than an unbounded list. Comments have their own lifecycle, are paginated, and are often searched by time; that gives us reasons to store them as separate records with a `user_id` reference to the profile. A useful rule is to group data with the same lifecycle that is usually read together; separate data that grows without bound, is queried independently, or changes at a different rate.

### Document query languages vary by product

Some document databases only support primary-key lookup; others have secondary indexes for filtering fields inside documents or a richer query language. XML is commonly queried with XQuery/XPath. For JSON, JSON Pointer and JSONPath provide ways to address parts of a structure. MongoDB has an aggregation pipeline for filtering, grouping, and aggregating data. A syntax name alone does not tell us which indexes the engine has or how many reads a query will cost; check the product’s capabilities and execution plan.

For example, the question “how many sharks were observed each month?” can be written in SQL:

~~~sql
SELECT date_trunc('month', observation_timestamp) AS observation_month,
       SUM(num_animals) AS total_animals
FROM observations
WHERE family = 'Sharks'
GROUP BY observation_month;
~~~

In PostgreSQL, `date_trunc('month', ...)` rounds the timestamp down to the beginning of the month, so January in different years is not combined. A MongoDB aggregation pipeline can express the same filtering and grouping with JSON operators:

~~~js
db.observations.aggregate([
  { $match: { family: "Sharks" } },
  {
    $group: {
      _id: {
        year: { $year: "$observationTimestamp" },
        month: { $month: "$observationTimestamp" }
      },
      total_animals: { $sum: "$numAnimals" }
    }
  }
])
~~~

The syntax differs, but both describe the result to compute: the pipeline uses JSON stages such as `$match` and `$group`, while SQL uses `WHERE` and `GROUP BY`. Choosing a language does not replace understanding its semantics, indexes, and query cost.

### Nested items may need their own identity and order

A nested item cannot always be referenced independently. If a job needs its own URL, is edited on its own, or is linked from somewhere else, referring to “the second position in user U17’s list” is fragile: inserting or removing an item can make that position point somewhere else. A relational row with its own ID is more convenient when each item needs direct identity.

A JSON array represents order naturally. Relational rows, by contrast, have no default order; a query must request `ORDER BY`. For a list that users can drag to reorder, we might store an integer position, but inserting in the middle can require updating many positions; other options include a linked list of IDs or fractional indexing. Each has its own update cost, so choose based on how often order changes and how the application reads the list.

## Many-to-many relationships do not disappear in a document model

A job position connects a profile to an organization. If organization O7 appears in many profiles, we can store `organization_id` in each position. To find people by organization, the database needs to index that field; the application may still need to query many documents if the system does not provide a suitable query capability.

Not every document database supports JOINs. Some require the application to read an ID and issue another query for the referenced entity. MongoDB, for example, has `$lookup` in an aggregation pipeline to join `users.region_id` to the corresponding region:

~~~js
db.users.aggregate([
  { $match: { _id: 251 } },
  {
    $lookup: {
      from: "regions",
      localField: "region_id",
      foreignField: "_id",
      as: "region"
    }
  }
])
~~~

The joined result is placed in a `region` field as a list. This is a MongoDB-specific capability; storing JSON does not tell us that a database supports `$lookup`, JOINs, or the same transaction semantics.

We could embed the organization’s name in each position so a profile page can display it quickly. But if O7 changes its name, those documents do not automatically know they need an update. We then need a rule:

- Read the current name from the authoritative organization record whenever it is needed.
- Update all copies as a coordinated operation that can be checked.
- Keep the name as it was when the person worked there if it is a meaningful historical snapshot.
- Accept a bounded delay for copies if the screen can tolerate stale data for a defined period.

If queries need to follow a relationship in both directions, one option is to store organization IDs in profiles and related profile IDs in organization documents. That stores the same relationship twice; if only one side is updated, the lists disagree. A normalized model can store the relationship once and index both `user_id` and `organization_id`, so it can be read in either direction without creating two sources of truth.

This is a normalization/denormalization trade-off, not an absolute difference between database families. A relational model can store JSON; a document store can use references and normalized data. Duplicating a value takes more storage, code, and writes; if one copy is missed, the data can contradict itself. We need to identify the source of truth, say when copies are updated, and decide how to detect divergence. A transaction can make several updates atomic if the system supports the required scope; if a process stops halfway, we need to know what state remains.

As a general tendency, normalization writes one copy, reducing storage and write work, but reads may need JOINs. Denormalization often removes JOINs and can make a particular read faster, in return for writing more copies and keeping them in sync. This is a tendency, not a performance guarantee for every engine. For an OLTP workload, where both reads and updates need to respond well, normalization is often a reasonable starting point. An analytical warehouse commonly loads in batches and is dominated by read queries; there, flatter data may be worth the extra storage. JOINs are often acceptable at small to moderate scale; at very large scale their cost can become a problem, so measure with the actual queries and data.

The book’s timeline example shows that we do not have to copy every field just to avoid recomputing a JOIN. A timeline can store post IDs, author IDs, and a little metadata to distinguish replies or reposts. When rendering it, the system looks up those IDs to fetch the content, current like count, and author profile. Those values change frequently; embedding them in the timeline both increases storage and makes the copy stale quickly. The design materializes only the set of IDs and the order needed for reading, while frequently changing values continue to come from their authoritative records. Looking up the entries for one timeline page is tied to the number of entries being rendered and can be split across lookups; it is not proportional to the total number of followers across the network. This is a workload-specific choice, not a rule that every materialized view should store only IDs.

Looking up IDs to hydrate a timeline is a JOIN performed in the application. It can scale well because the needed posts and profiles can be fetched in parallel; the number of entries to hydrate is tied to the page being returned, not just to an author having many followers. This separates the cost of reading a timeline from the fan-out cost of writing a new post to timelines.

## Key-value: look up a known key

The key-value model has a simple conceptual interface: provide a key and retrieve its associated value. For example, `profile:U17` might point to the entire profile payload. This is convenient when the application already knows exactly which profile it needs.

A basic key-value interface does not automatically understand that the value contains `region_id`, `organization_id`, or `last_name`. If the question is “find everyone in region R4” or “who has worked at O7?”, the application needs another way to search: scan values, maintain a secondary index, or use a product with additional query capabilities. When a system offers field indexes, filtering, or JOINs, evaluate those features for that particular product; do not assume every key-value store can do them just because its value contains JSON.

Key-value fits access of the form “I know the key; return the value.” It is less natural when the application needs several search paths, joins between entities, reference constraints, or range queries. We can build additional structures for those queries, but each structure must be updated correctly when the source data changes. The question is whether that extra work remains simple and reliable.

## Graphs: when the paths between entities are what we need to explore

Consider a network of people, organizations, and regions. A profile connects to an organization; an organization is located in a region; two people may have participated in the same project. If the application often asks questions that cross several steps—“find people who worked with Linh at one organization, then follow them to their previous organizations”—the links between entities become central to the query.

A graph model represents **nodes** (such as people, organizations, and regions) and labeled **edges** (such as “worked at,” “located in,” and “shared project”). An edge can have properties such as start and end dates. A query often starts at one node and follows relationships to find a matching path.

A graph is not required for every many-to-many relationship. A fixed, predictable link such as “an order line belongs to an order” is often straightforward to represent with a foreign key and JOIN. A graph becomes worth considering when relationship types vary, queries span many steps, or path length is not known in advance. A separate graph article covers property graphs, RDF, traversal, and query languages; here, we only place graph models on the map.

## Compare models through cardinality and access

| Data | Common representation | Deciding question |
| --- | --- | --- |
| A profile has a few contact methods | Embed in a document or use a child table | Is the set bounded and usually read with the profile? |
| A profile has millions of comments | Separate table/collection, referenced by `user_id` | Does it need pagination, time filtering, and an independent lifecycle? |
| Many people work for many organizations | Join table or indexed references | Must queries often work in both directions? |
| Fetch a profile when `user_id` is known | Relational primary key, document key, or key-value | Does the application only look up by key, or also search attributes? |
| Follow several different relationships | Graph or a suitable recursive query | Must queries explore multi-step paths? |

This table shows common choices, not hard rules. The engine, indexes, data volume and skew, concurrent write rate, transactions, and query implementation all matter. A logical model also does not fully describe the physical layout: two systems that both offer documents can store, index, and update them differently.

## A schema still exists when a database is called “schemaless”

With **schema-on-write**, structure is checked when data is written—for example, columns, types, `NOT NULL`, keys, and constraints. This catches some invalid data near the point where it enters the system. In return, a structural change may require a migration, backfill, or a rollout that remains compatible with multiple application versions.

With **schema-on-read**, data can be written in a wider variety of shapes; the reading program decides how to interpret each one. This is useful when records truly differ or their shape changes quickly. But the schema has not disappeared: code still assumes which fields exist, what types they have, and what to do when a field is missing. A document without `last_name` can break a reader that has no fallback. “Schemaless” usually means the database does not enforce one explicit schema for every write; it does not mean the application has no data contract.

We can think of schema-on-read as similar to dynamic type checking at runtime, and schema-on-write as similar to static type checking at compile time. Each has benefits and costs; there is no universal winner. A flexible schema is especially useful when a collection holds genuinely different kinds of records or when its shape comes from an external system we do not control.

Suppose profiles have a `full_name` field today, and tomorrow we want separate `first_name` and `last_name` fields. If we simply start writing the new fields, older application versions may still require `full_name`; a newer version may encounter old documents with neither new field. We need to decide whether readers support both shapes during the transition, whether to backfill old data, and when it is safe to stop writing the old field. With schema-on-write, the database can enforce the new shape after a migration, but application versions still need a compatible rollout plan; with schema-on-read, more compatibility work often moves into reader code. Both approaches have operational costs.

Not all migrations have the same cost. In many relational databases, adding a column with a `NULL` default can be fast, but a backfill `UPDATE` has to rewrite each row and can be slow on a large table. Some type changes may require the database to copy the whole table. Online tools can reduce blocking, but large migrations still require an operational plan and monitoring. When a full backfill is not necessary up front, one alternative is to add a nullable column and fill it as records are read or updated.

A flexible schema helps when records differ for clear business reasons. If most profiles need the same fields and constraints, skipping an explicit schema may simply move errors to runtime. Choose where the contract is enforced based on who needs to protect the data and how many write paths the system has.

## An ORM does not completely remove the object-relational mismatch

In code, a profile may be an object containing other objects and lists. In a relational database, data is often split across rows in multiple tables and connected by keys. The distance between these representations is called the **object-relational impedance mismatch**. The term comes from electronics: two circuits transfer a signal more effectively when one circuit’s output matches the other’s input; a mismatch can cause signal reflections. In software, the “mismatch” means converting between different data shapes, not that a database behaves like an electrical circuit.

An ORM maps objects to tables and reduces repetitive code that moves data between the two sides. Some ORMs also help cache query results or manage schema migrations. But an ORM does not remove the gap between the models or change cardinality and read costs. Many ORMs are used mainly for OLTP applications; analytics teams still need to understand the relational schema underneath. ORMs often focus on relational databases, so support may be limited in organizations that use a mix of search engines, graph databases, and other NoSQL systems. An automatically generated schema or query may be awkward for people who access the database directly, inefficient, and difficult to customize enough to erase the ORM’s original benefit.

N+1 is one concrete example: fetch 100 comments with one query, then send one more query for each author, for 101 queries in total. A JOIN can retrieve comments and author names together; depending on the ORM and access pattern, eager loading or a batch query may also group the reads. Inspect the queries that are actually generated and their cost. An ORM is useful for repetitive mapping, but it does not make every query good automatically or decide whether a relational or document model is right.

## Choose from concrete questions

Before choosing, write down several queries the application really needs:

1. Which objects are looked up by a known identifier?
2. Must data be found by a non-key field, and does that require sorting or range filtering?
3. Which relationships must be traversed in both directions?
4. Which parts are always read together; which need pagination or can grow without bound?
5. Which value is the source of truth, and which is a read-optimized copy?
6. How stale can a copy be, and how will divergence be detected or repaired?
7. Which application versions must a schema change remain compatible with?
8. How much must the database protect constraints, transactions, and uniqueness?

Then measure with data close to the expected size, skew, and write rate. Compare reads, rows or bytes transferred, index maintenance cost, the complexity of synchronizing copies, and the ability to preserve invariants. “Fewer JOINs” is not enough to prove something will be faster: a JOIN on appropriate indexes may be efficient, while scanning large documents or synchronizing many copies may cost more.

### Data-model labels have their own history

Edgar Codd proposed the relational model in 1970. It began as a theoretical proposal, and people initially questioned whether it could be implemented efficiently. By the mid-1980s, relational database management systems and SQL had become common choices for fairly regular structured data, and they remain important in analytics. During the 1970s and early 1980s, the network and hierarchical models were major alternatives. Object databases appeared and later faded in the late 1980s and early 1990s; XML databases arrived in the early 2000s but remained useful mainly in some niches. “Object database” here means a data model, not cloud object storage for large files.

NoSQL emerged in the 2010s as a broad label for several ideas—new data models, more flexible schemas, scalability, and open-source licensing—not as one technology or one unified model. The document model, usually represented as JSON, became popular through products such as MongoDB and Couchbase; many relational databases later added JSON support too. NewSQL emphasized combining scalability commonly associated with NoSQL with the relational model and the transaction guarantees of traditional databases. These ideas influenced database design, while the labels became less common as their features spread across products.

The models also converge. Codd’s original relational model allowed a domain to contain nested structures, not only numbers or strings; SQL added widely used XML/JSON types and operators many decades later. Relational systems can store JSON, query nested fields, and index some paths. In the other direction, document databases such as MongoDB, Couchbase, and RethinkDB added JOIN/reference lookup, secondary indexes, and declarative queries. A hybrid can therefore combine flexible schemas with shared relationships. Ask what a specific product can represent, query, and protect; “NoSQL,” “NewSQL,” “relational,” and “document” do not guarantee performance or identical transaction semantics.

## Some problems need specialized data models

Relational, document, key-value, and graph models are important, but they do not cover every way to organize data. A genome database may be optimized for finding similar sequences; a financial ledger must preserve double-entry records so balances and history can be reconciled; a distributed ledger records ownership and transfers of value; full-text search organizes content by terms to find relevant documents. Each problem emphasizes a different query shape and invariant. DDIA names these as examples of specialized models; this section is not a substitute for learning how those systems work. See the note on [full-text search and inverted indexes](/en/notes/database/full-text-search-and-inverted-indexes/).

## Check your model choice

**A profile has three contact methods, the number is always small, and the profile page always shows all three. Should they be embedded or separate?** Embedding may fit because the set is bounded, belongs to one profile, and is usually read with it. If contacts must be searched independently, have their own identities or lifecycle, or can grow without bound, a separate table or collection may fit better.

**Why can copying an organization’s name into every profile cause errors?** When the name changes, some copies may not be updated at the same time. If the name should reflect the current value, keep an authoritative source and read/join it or update copies under a controlled process. If the name is needed as it was when a contract was signed, the copy is an intentional historical snapshot.

**Does JSON inside a document automatically support finding people by `region_id`?** We cannot tell from the JSON format alone. We need to know whether the database can query that field, whether an index supports the access path, and what maintaining that index costs.

**Does data called schemaless mean there is no schema?** No. Readers still assume a data shape; if records have several versions, code must know how to handle each one. The contract may live in the database, in reader code, or in both.

**When might a graph be preferable to a join table?** When queries often traverse several kinds of relationships over multiple steps and the path length is not known in advance. For a fixed relationship that foreign keys and JOINs express clearly, a graph may add concepts without enough benefit.

### Sources and scope

- *Designing Data-Intensive Applications*, 2nd ed., Chapter 3, PDF pp. 89–107 and Summary pp. 131–132: model layers, declarative queries, object-relational mismatch, relational/document models, locality, normalization/denormalization, JOINs, many-to-many relationships, schema-on-read/write, migrations, document query languages, model convergence, and model selection; the summary also names specialized models for genome-sequence search, financial ledgers, value transfer, and full-text search. The timeline and ID-hydration example is on pp. 98–99. The star/snowflake section on pp. 102–103 is reserved for the analytical-models note; event sourcing on pp. 125–128 and DataFrames on pp. 129–131 have separate articles.
- *Designing Data-Intensive Applications*, 2nd ed., Chapter 3, PDF pp. 108–112: the introduction to graphs, nodes/edges, property graphs, and Cypher. This note positions graph models; the detailed RDF, SPARQL, Datalog, and recursive-SQL material is in the dedicated graph article.
- The key-value description here is a conceptual comparison of lookup-by-key access; query and indexing capabilities must be checked for the specific database product.

The profile, organization, and query examples are illustrative, not a benchmark for a specific system. Choosing a model depends on access patterns, correctness, and the cost of changing data; no model is always the fastest or easiest to maintain.

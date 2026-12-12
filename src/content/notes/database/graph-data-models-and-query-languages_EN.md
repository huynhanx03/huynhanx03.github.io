---
title: "When Relationships Become the Main Part of the Data"
category: "Database"
tags: ["database", "graph", "property-graph", "rdf", "sparql", "datalog", "recursive-sql"]
description: "Follow a multi-step query through people and places to understand property graphs, RDF, variable-length traversal, Cypher, SPARQL, Datalog, and recursive SQL."
updated: 2026-11-05
translationKey: "database/graph-data-models-and-query-languages"
---

A join table can describe An working for company C1. But if an application must follow a path from An to her birthplace, move through several levels of geography to find a country, then move from where she lives to a continent, the number of joins is no longer fixed. We can still represent the data in tables, but the query must describe a path whose length can vary.

That is when **relationships** become the main part of the problem. This note uses a small people-and-places network to explain graph models, how links can be stored, and why there are several graph query languages. We will follow one question through Cypher, SPARQL, Datalog, and recursive SQL: find people born in Vietnam who currently live in Europe.

## Nodes, edges, and identity

A graph consists of **nodes** (also called vertices) and **edges** (also called relationships). A node represents an entity such as a person, city, or country. An edge represents a directed relationship from one node to another, such as `BORN_IN`, `LIVES_IN`, or `WITHIN`.

Here is the location data in our example:

~~~mermaid
graph LR
  An["Person: An"] -->|BORN_IN| DN["Location: Da Nang"]
  DN -->|WITHIN| VN["Location: Vietnam"]
  VN -->|WITHIN| AS["Location: Asia"]
  An -->|LIVES_IN| Lyon["Location: Lyon"]
  Lyon -->|WITHIN| France["Location: France"]
  France -->|WITHIN| Europe["Location: Europe"]
  Binh["Person: Binh"] -->|BORN_IN| Lyon
  Binh -->|LIVES_IN| DN
~~~

DDIA’s figure intentionally mixes levels of detail: Lucy was born in Idaho, represented at the state level; Alain was born in Saint-Lô, represented at the city level; both now live in London. The geographic paths include the United States and Idaho, while the French path includes a region, département, and city; London is within England, and England is within the UK. `WITHIN` edges connect the levels each place actually has; we do not need to force every place into a tree with the same fixed number of levels.

Each node needs a stable **identity** so relationships point to the intended entity. A display name is not enough: there may be several cities called “Paris,” a person may change their name, or two people may share a name. We might assign `person:17` to An and `location:42` to Da Nang; the `Person`/`Location` label describes the kind, while the `name` property is for display.

In a **property graph** (also called a labeled property graph), a node usually has an identity, one or more labels, and a set of key–value properties. An edge also has an identity, a start node (*tail*), an end node (*head*), a relationship label, and its own properties. For example, the edge “An worked for company C1 from March” could carry `started_on`, `ended_on`, and `role`. Those properties describe this particular connection, not necessarily An or the company on its own.

Labels let one graph hold several kinds of nodes and relationships in the same structure. This model can be more flexible than a fixed table schema when a new relationship type appears; that does not make every link valid for the business. The application still needs rules for which objects may connect, which properties are required, and whether an edge may be duplicated.

Direction matters. `An -[:BORN_IN]-> Da Nang` says An was born in Da Nang; it does not automatically imply a reverse edge. A system may support following incoming or outgoing edges, but the data and query must specify the direction. If each relationship must be found from both ends, the physical layout often needs to support access from both sides.

Not every node in a graph needs to have the same type. A social graph might contain people, places, events, check-ins, and comments; edges represent friendships, event locations, or which post a comment belongs to. A search engine may build a knowledge graph from entities and relationships extracted from web pages. These are examples of a heterogeneous graph: one graph holds several kinds of objects and links.

## Why does every relationship not require a graph?

The relational model handles familiar many-to-many relationships well through join tables. An `employees(employee_id, company_id, role)` table can represent people working at companies; add `started_on` and `ended_on` to record time. For queries with a known number of joins, this is a clear way to model the data and apply constraints.

Graphs help when questions often cross several kinds of relationships or the number of steps is not known in advance. For example, locations can be organized at different levels: one country may have states and counties, while another has regions and provinces. A person may live in a city, while their birthplace is known only at the province level. We can represent these levels in tables, but a question such as “where was this person born within country X?” may need a different number of joins depending on the branch.

Once relationships are represented as edges, graph algorithms can operate on them: for example, finding the shortest route between two points or ranking web pages from their link network. Here we focus on data modeling and queries; implementing those algorithms is a separate topic.

The important distinction is between the **number of relationships in the data** and the **number of steps in a query**. A simple many-to-many relationship does not by itself require a graph. Graphs are worth considering when we need to describe and execute walks along links that repeat, vary, or have unknown depth.

## A graph can still be stored in tables

A graph at the logical level does not force a database to use one physical representation. A general relational representation can use two tables:

| `vertices` | Meaning |
| --- | --- |
| `vertex_id` | Stable node identity. |
| `label` | Node type, such as `Person` or `Location`. |
| `name` | The name property exposed as a column in the query example below. |
| `properties` | Other attributes; an engine may store them in columns or JSON. |

| `edges` | Meaning |
| --- | --- |
| `edge_id` | Identity of one specific relationship. |
| `tail_vertex` | Node where the edge starts. |
| `head_vertex` | Node where the edge ends. |
| `label` | Relationship type, such as `BORN_IN` or `WITHIN`. |
| `properties` | Attributes of the relationship, if any. |

A simplified PostgreSQL example can store open-ended properties as `jsonb` while keeping the endpoint keys in relational columns:

~~~sql
CREATE TABLE vertices (
  vertex_id integer PRIMARY KEY,
  label text,
  name text,
  properties jsonb
);

CREATE TABLE edges (
  edge_id integer PRIMARY KEY,
  tail_vertex integer REFERENCES vertices(vertex_id),
  head_vertex integer REFERENCES vertices(vertex_id),
  label text,
  properties jsonb
);

CREATE INDEX edges_tails ON edges(tail_vertex);
CREATE INDEX edges_heads ON edges(head_vertex);
~~~

An edge table is like a join table, but it can contain many types of relationships. To find edges leaving a node, we filter on `tail_vertex`; to find edges entering it, we filter on `head_vertex`. The system can therefore create indexes on both columns. Indexes help follow the selected edge, but they do not guarantee that every traversal is cheap: **fan-out**, the number of edges examined at each node, can be very large—for example, a node with millions of edges.

A graph can also be represented by an **adjacency list**: each node stores or links to its neighboring nodes. This is convenient when traversing edges is common. An **adjacency matrix** uses a matrix whose rows and columns represent nodes; it can suit dense graphs or some matrix operations, but a fully stored matrix takes space proportional to the square of the number of nodes. These examples describe graph structures; they do not claim that a particular database product stores data on disk exactly as an array or matrix.

An edge connects only two nodes. A relationship with three participants—for example, a doctor, patient, and hospital involved in one encounter—is difficult to express as a single edge. We can create an `Encounter` node for the event and connect it to all three entities, keeping details such as time and role on the event node. A relational model can represent it directly as a row with three foreign keys; a graph often needs an event node or a hypergraph.

## A multi-step query: where graphs differ from fixed JOINs

In the sample data:

- An was born in Da Nang; Da Nang is within Vietnam, and Vietnam is within Asia.
- An now lives in Lyon; Lyon is within France, and France is within Europe.
- Binh was born in Lyon and now lives in Da Nang.

The question “who was born in Vietnam and lives in Europe?” must follow two paths from the same person:

1. `Person -BORN_IN-> Location -WITHIN*-> Vietnam`
2. `Person -LIVES_IN-> Location -WITHIN*-> Europe`

The `*` means we may follow zero, one, or more `WITHIN` edges. If a person lives directly at the Europe node, no `WITHIN` step may be needed; if they live in a city, the path may go city → country → continent. Its length depends on the data’s detail. With this sample, An meets both conditions; Binh does not meet either the birthplace-in-Vietnam or lives-in-Europe condition.

A declarative query does not prescribe the physical traversal order. An engine could start from every person and check the two paths, or first find the “Vietnam” and “Europe” nodes and walk backward along edges to identify related cities and people. If suitable indexes exist and the initial candidate set is small, the second direction may avoid work. A query planner chooses a strategy based on statistics and engine capabilities; concise graph syntax does not guarantee a fast query.

## Cypher: describe patterns between nodes

Cypher is a query language for property graphs. We write the shape of relationships to match using nodes, labeled edges, and properties. The example below illustrates the idea; exact syntax may vary by version and product:

To create part of the sample graph, `CREATE` can declare nodes and connect them with edges:

~~~cypher
CREATE
  (:Person {id: 17, name: 'An'})
  -[:BORN_IN]->(:Location {id: 42, name: 'Da Nang'})
  -[:WITHIN]->(:Location {id: 43, name: 'Vietnam'})
~~~

`CREATE` writes the structure; the `MATCH` example that follows describes a pattern to find in that structure.

This `CREATE` snippet inserts only the path from An to her birthplace and then Vietnam. The query below assumes the graph also contains the relevant `LIVES_IN` edge and remaining `WITHIN` links. The `id` property makes the snippet consistent with the `RETURN` clause; an application must ensure that edges point to the identity of an existing node rather than accidentally creating duplicate nodes with the same name.

~~~cypher
MATCH
  (person:Person)-[:BORN_IN]->(birth)-[:WITHIN*0..]->(country:Location),
  (person)-[:LIVES_IN]->(home)-[:WITHIN*0..]->(continent:Location)
WHERE country.name = 'Vietnam'
  AND continent.name = 'Europe'
RETURN DISTINCT person.id, person.name
~~~

Read from left to right: find a `Person` node; follow `BORN_IN` to a birthplace; then follow zero or more `WITHIN` edges to a location named Vietnam. The same `person` must also have a `LIVES_IN` path to a home location, followed by zero or more `WITHIN` edges to Europe.

Cypher makes multi-step patterns easy to see because variables and arrows appear directly in the query. Parentheses describe nodes; square brackets describe edges. Variable names only bind parts of the pattern in the query; the data contains the actual identities. If several paths match, the query may produce several rows; `DISTINCT` here requests one row per person identity. If we need to keep every path, we should not remove duplicates that way. Cypher is one of several graph query languages; Gremlin, GSQL, and PGQL are other examples, with syntax and execution details that depend on the product.

DDIA 2 notes GQL, a graph query language based on Cypher and published by ISO/IEC in 2024. At the time the book was published, the standard had not yet been widely adopted. A shared standard may help systems converge on syntax, but it does not prove that a particular database implements it fully; check the engine’s version and implementation scope.

## Three related representations with different emphases

### Property graphs

A property graph treats nodes and edges as separate kinds of components. An edge can have a label, direction, identity, and properties; a node has labels and properties. This makes it explicit that `LIVES_IN` connects two entities, while `name = "Lyon"` is a property of one entity.

### Triple stores and RDF

A triple store represents a statement as a **subject–predicate–object** tuple. Its expressive power is broadly similar to that of a property graph, but the components are named and written differently. The same information can be written as:

~~~text
(person:An, bornIn, place:DaNang)
(place:DaNang, within, location:VietNam)
(person:An, name, "An")
~~~

The subject is the entity being described. The predicate names a relationship or property. The object may be a value such as the string `"An"` or another entity such as `place:DaNang`. Triple stores therefore often use the same predicate structure for both a relationship between entities and an attribute with a simple value; property graphs make the distinction between edges and properties more explicit.

**Turtle** is a compact RDF notation that can group several predicates for the same subject:

~~~turtle
@prefix ex: <urn:example:> .

ex:An a ex:Person ;
  ex:name "An" ;
  ex:bornIn ex:DaNang ;
  ex:livesIn ex:Lyon .

ex:DaNang a ex:Location ;
  ex:name "Da Nang" ;
  ex:within ex:vietNam .

ex:vietNam a ex:Location ;
  ex:name "Vietnam" .

ex:Lyon a ex:Location ;
  ex:name "Lyon" ;
  ex:within ex:France .

ex:France a ex:Location ;
  ex:within ex:europe .

ex:europe a ex:Location ;
  ex:name "Europe" .
~~~

In Turtle, `a` abbreviates the `rdf:type` relationship, `;` keeps the same subject while adding another predicate, and `.` ends that subject’s statements. RDF can also be encoded as XML; this excerpt expresses part of the same data by nesting elements under `An`:

~~~xml
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
         xmlns:ex="urn:example:">
  <rdf:Description rdf:about="urn:example:An">
    <rdf:type rdf:resource="urn:example:Person"/>
    <ex:name>An</ex:name>
    <ex:bornIn rdf:resource="urn:example:DaNang"/>
    <ex:livesIn rdf:resource="urn:example:Lyon"/>
  </rdf:Description>
</rdf:RDF>
~~~

The graph data is the same, written in another format rather than a new model. Tools such as Apache Jena can convert between serializations.

RDF (*Resource Description Framework*) is a data model used for triples. URI (*Uniform Resource Identifier*) identifiers often help distinguish entities and predicates across datasets: `.../city/42` and `.../company/42` are not confused just because both have the number 42 as a name. A predicate may be a long URI such as `http://example.org/geo#within`, so a dataset’s `within` does not collide with a same-named term in another dataset. A URI used as an identifier does not have to open as a web page; in RDF, it may simply be a globally scoped name. A namespace lets us write the URI briefly while preserving its full identity. RDF can also use blank nodes for entities without a URI; their local labels should not be treated as global identities that remain stable across datasets.

RDF was partly motivated by the Semantic Web idea: publishing data in a form that machines can read and connect with other datasets. The original vision did not become one unified web as hoped, but related uses remain, such as JSON-LD, Facebook Open Graph, linked data, biomedical vocabularies, the Wikidata knowledge graph, and Schema.org vocabularies. This is context for the model, not a requirement that every application needs RDF.

A system called a triple store may keep metadata beyond the three components. DDIA gives AWS Neptune’s graph ID as a way to form a quad; Datomic may add a transaction ID and a Boolean deletion flag, making five values. These details are product-specific examples. “Triple” names the core statement structure, not necessarily the exact physical column count in every engine.

### SPARQL

SPARQL queries RDF data by matching graph patterns. Because RDF uses predicates for both properties and links between nodes, we can match a property with the same kind of pattern, for example `?place ex:name "Vietnam"`. A shortened query for our example might look like this:

~~~sparql
PREFIX ex: <urn:example:>
SELECT DISTINCT ?person WHERE {
  ?person ex:bornIn/ex:within* ex:vietNam .
  ?person ex:livesIn/ex:within* ex:europe .
}
~~~

Each line in the `WHERE` clause is a pattern that must match the data. `/` composes relationships in sequence; `*` permits repeating `within` zero or more times. SPARQL uses variables prefixed with `?`, while Cypher usually attaches variable names directly to node patterns. For example, the Cypher path `(person)-[:BORN_IN]->()-[:WITHIN*0..]->(place)` corresponds to the SPARQL pattern `?person ex:bornIn/ex:within* ?place`: one `bornIn` edge followed by zero or more `within` edges.

SPARQL expands to *SPARQL Protocol and RDF Query Language*. It follows RDF’s pattern-matching approach; a predicate can describe either a property or a link to another node. A query can therefore follow a path without requiring every relationship to use a separate syntax form. DDIA lists Amazon Neptune, AllegroGraph, Blazegraph, OpenLink Virtuoso, and Apache Jena as examples of systems supporting SPARQL; check each product’s version and support scope.

## Datalog: use recursive rules to derive relationships

Datalog predates Cypher and SPARQL; it emerged from academic research in the 1980s. DDIA describes it as a subset of Prolog: unlike a general-purpose programming language, it lets us state facts and rules that the engine uses to derive results. It is not widely supported by mainstream databases, but specialized systems such as Datomic, LogicBlox, CozoDB, and LinkedIn Liquid use it. Datalog does not require a graph database: its underlying model is relational, while recursive queries are one reason it is useful for traversing graph-like relationships.

Datalog’s base data consists of **facts**; each fact corresponds to a row in a relation. For example, `within(3, 2)` is a row in `within(child_id, parent_id)`, while `born_in(17, 3)` says that person 17 was born in location 3. We can write rules over those facts to derive new relations:

~~~text
location(2, "Vietnam", "country").
location(3, "Da Nang", "city").
location(4, "Asia", "continent").
location(40, "Europe", "continent").
location(41, "France", "country").
location(42, "Lyon", "city").
person(17, "An").
within(3, 2).
within(2, 4).
within(42, 41).
within(41, 40).
born_in(17, 3).
lives_in(17, 42).
~~~

Here, `within(child, parent)` preserves the edge direction: Da Nang is within Vietnam, not the reverse. IDs let facts refer to one another without using display names as identities.

~~~text
within_path(Place, Place) :- location(Place, PlaceName, Kind).
within_path(Place, Ancestor) :-
    within(Place, Parent),
    within_path(Parent, Ancestor).

born_in_area(Person, Area) :-
    born_in(Person, Place),
    within_path(Place, Area).

qualifies(Person) :-
    born_in_area(Person, 2),
    lives_in(Person, Home),
    within_path(Home, 40).
~~~

The left side of `:-` is the result to derive; the right side lists conditions that must match. The first two rules define `within_path`: a location is within itself; if it is within Parent and Parent has a path to Ancestor, the location also has a path to Ancestor. The rule calls itself recursively, so it can express a path of arbitrary depth.

With these facts, `location(2, "Vietnam", "country")` lets the base rule derive `within_path(2, 2)`. Then `within(3, 2)` derives `within_path(3, 2)`, and `within(2, 4)` derives `within_path(3, 4)`. Thus `born_in(17, 3)` proves that person 17 was born within Vietnam. Similarly, the facts for Lyon, France, and Europe derive `within_path(42, 40)`; together with `lives_in(17, 42)`, the final rule derives `qualifies(17)`. Person 17 is An in the `person` relation.

We can think of `within_path` as a derived relation, similar to a view inferred from base tables. Datalog builds a query from small, reusable rules; Cypher and SPARQL tend to describe the desired pattern more directly.

### Datalog derives relations one step at a time

A rule has the form `result :- conditions`. The part before `:-` names the relation and columns to derive; the part after it lists facts or other relations that must match. Variables receive values from matching rows on the right, and those values form a new row on the left. If any condition is missing, the rule cannot yet be applied. A derived relation behaves like a virtual table: it need not be stored as a base table, but other rules and queries can use it.

One derivation path through our sample graph looks like this:

| Step | Matching facts and rule | Derived relation |
| --- | --- | --- |
| 1 | Location `2` is Vietnam; the base rule says every location is within itself | `within_path(2, 2)` |
| 2 | `within(3, 2)` combines with `within_path(2, 2)` | `within_path(3, 2)` |
| 3 | `within(2, 4)` and `within_path(4, 4)` | `within_path(2, 4)` |
| 4 | `within(3, 2)` combines with `within_path(2, 4)` | `within_path(3, 4)` |
| 5 | Lyon `42` is within France `41`, and France is within Europe `40` | `within_path(42, 40)` |
| 6 | An was born at location `3`, lives at `42`, and both paths above are available | `born_in_area(17, 2)`, then `qualifies(17)` |

The two `within_path` rules call the relation they define. The same rule can therefore find a path through one level or many; changing the number of geographic levels does not require another rule for each depth. Querying the derived relation `qualifies` returns the same matching person as the earlier Cypher and SPARQL queries. One way to understand Datalog is to see its rules as small functions that can call one another; recursive rules make graph traversal possible. Datalog is a logic-language family, and the book describes it as a subset of Prolog. This trace illustrates one possible evaluation; it does not promise that an engine executes the rows in this table order. Syntax and rule evaluation depend on the implementation.

## Recursive SQL: the same idea over an edge table

If a graph is stored in two relational tables, SQL can still follow a variable number of steps using a **recursive common table expression** (CTE). The example below starts at Vietnam and Europe, then expands each set to find the locations underneath its root. Since a `WITHIN` edge points from child to parent, the query follows the edge backward to add cities, states, and regions.

~~~sql
WITH RECURSIVE
within_vietnam(vertex_id) AS (
  SELECT vertex_id
  FROM vertices
  WHERE label = 'Location' AND name = 'Vietnam'

  UNION

  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_vietnam AS parent
    ON edge.head_vertex = parent.vertex_id
  WHERE edge.label = 'WITHIN'
),
within_europe(vertex_id) AS (
  SELECT vertex_id
  FROM vertices
  WHERE label = 'Location' AND name = 'Europe'

  UNION

  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_europe AS parent
    ON edge.head_vertex = parent.vertex_id
  WHERE edge.label = 'WITHIN'
),
born_in_vietnam(person_id) AS (
  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_vietnam AS place
    ON edge.head_vertex = place.vertex_id
  WHERE edge.label = 'BORN_IN'
),
lives_in_europe(person_id) AS (
  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_europe AS place
    ON edge.head_vertex = place.vertex_id
  WHERE edge.label = 'LIVES_IN'
)
SELECT person.vertex_id, person.name
FROM vertices AS person
JOIN born_in_vietnam AS born ON born.person_id = person.vertex_id
JOIN lives_in_europe AS lives ON lives.person_id = person.vertex_id
WHERE person.label = 'Person';
~~~

The **anchor** of each location CTE starts at the root node, Vietnam or Europe. Because edges point from child to parent, the recursive part joins the current set to `head_vertex`, then adds `tail_vertex`, the child locations. Expansion stops when there are no new locations. The next two CTEs find people born within Vietnam and people living in Europe; the final JOIN keeps people that appear in both sets.

`UNION` gives each recursive result set semantics by removing duplicates. Each recursive iteration expands from the rows just found and stops when no new locations appear. Since these CTEs contain only location identities, a finite cycle cannot keep adding the same ID; if a query also retains each path in a column, distinct paths can still create distinct rows and need their own stopping condition. The SQL example is longer than the graph pattern: the book compares its four-line Cypher query with a 31-line SQL version. Brevity helps express the query, but does not prove that a graph query runs faster. Oracle `CONNECT BY` is another product-specific extension for hierarchical queries; it is not the same syntax as a recursive CTE. Recursive query syntax and behavior vary by engine, so this illustrates the relational structure and has not been run on a specific system.

## Cycles, repeated paths, and stopping conditions

In our geographic example, `WITHIN` should form an acyclic hierarchy. But a graph in general can contain valid cycles: friends can know one another in both directions; a road network can return to its starting point. A reachability query needs to decide whether it wants to:

- Find which nodes are reachable, visiting each node once.
- List every path, including several paths between the same two nodes.
- Find a shortest path by number of edges or by weight.
- Limit depth or forbid a path from visiting the same node again.

These questions do not have the same result. A CTE using `UNION` over identity pairs can deduplicate previously seen pairs when we only need reachability over a finite domain; `UNION ALL` or retaining entire paths can revisit nodes through cycles. When enumerating paths, we need to track visited nodes or set a suitable stopping condition. Engines may offer different syntax and strategies; check the specific behavior rather than assuming a query is safe because it is called “recursive.”

Engines also provide their own execution guards: PostgreSQL 18 has a `CYCLE` clause to mark cycles; MySQL 8.4 has a recursion-depth limit and query time limits. These limits help stop a query that exceeds a bound, but they do not replace deciding whether the query needs reachability or each individual path. With `UNION`, we must also choose the right identity columns for deduplication: if each row contains a different path, reaching the same node twice still produces two different rows.

For an unweighted shortest path, breadth-first search (BFS) usually expands one distance layer at a time; depth-first search (DFS) explores one branch first. A query language does not necessarily promise a particular visit order. Express the result you need, then check whether the database has suitable primitives, an optimizer, and resource limits.

## Choose a model and language from the shape of the question

Graphs are useful when different kinds of entities are connected by several relationship types, the structure varies across the domain, and questions must follow paths of unknown length. A relational model can still store the graph in `vertices`/`edges` tables and query recursively; graph query languages are often more direct and concise for describing such patterns. In return, a team must understand identity, edges, traversal, cycles, and the graph engine’s query behavior.

Not every multi-step query needs a separate graph store. If the number of relationships is fixed and queries are stable, ordinary JOINs may be easier to control. If recursion is needed but the rest of the data already lives in a relational database, a recursive CTE or rule language may be sufficient. Compare how many candidates are visited, the fan-out at each step, required indexes, duplicate paths, and how to keep the data consistent. A logical graph does not guarantee that the physical engine can follow its edges efficiently.

The name **GraphQL** can be confusing: DDIA discusses GraphQL right after graph query languages, but it is a language for clients to request a data shape through an API, not a graph database model or traversal language in this note. API design is outside the scope of this database lesson.

## Check your understanding

**Why does a `WITHIN` edge need a direction?** Because the data says a child location is inside a parent. Knowing that Da Nang is within Vietnam does not mean Vietnam is within Da Nang. A query that needs the reverse direction must find incoming edges or use a suitable index.

**Why does the location query need a variable-length path?** A place may be represented as a city, province, state, or country; the number of `WITHIN` levels to the target region is not fixed. One JOIN for each level would assume a specific depth.

**Is Datalog a graph database?** Not necessarily. Datalog represents facts as relations and uses rules, including recursive rules, to derive relations. We can use it to query graph-like relationships without changing the data model into a property graph.

**Why might output repeat if the same person has two paths to Europe?** Each path can match a different combination of rows. If the question needs each person once, deduplicate by the person’s identity; if it needs every path, retain path identity instead of applying `DISTINCT` to people.

**Why might an `edges` table have indexes on both `tail_vertex` and `head_vertex`?** A query may follow outgoing or incoming edges. An index in one direction does not automatically make the other direction efficient.

**When can a recursive query fail to stop?** If the data contains a cycle and the query keeps generating every path without removing visited states, limiting depth, or setting a stopping condition, it can loop or produce too many results. Define whether the goal is reachability or path enumeration, then check the engine’s limits.

### Sources and scope

- *Designing Data-Intensive Applications*, 2nd ed., Chapter 3, PDF pp. 108–122: graph-like data models, property graphs, node/edge identity and properties, two-way edge-table indexes, the two-endpoint limitation, Cypher, recursive SQL CTEs, triple stores/RDF, SPARQL, Datalog facts/rules, derived relations, and the recursive trace in Examples 3-12 and Figure 3-7.
- The same book, Chapter 3 Summary, PDF pp. 131–132: the recap of graph queries when path depth is unknown; detailed mechanics are explained on pp. 108–122.
- After Figure 3-7 on Datalog on p. 122, DDIA 2 PDF pp. 122–124 moves to GraphQL; that section was read only to establish the scope boundary. API/client-query material is not included in this Database note.
- For engine-specific recursive CTE behavior: [PostgreSQL 18 `WITH` queries](https://www.postgresql.org/docs/18/queries-with.html) documents `SEARCH`/`CYCLE`; [MySQL 8.4 `WITH` CTEs](https://dev.mysql.com/doc/refman/8.4/en/with.html) documents recursive members, `UNION DISTINCT` deduplication, and recursion limits.
- GQL standard: [ISO/IEC 39075:2024](https://www.iso.org/standard/76120.html). Actual support depends on the product and version.
- The queries are explanatory examples for the sample graph and have not been run on a database engine. Property-graph, RDF, Datalog, and recursive SQL syntax differs by product/version; adapt and verify it for the target engine before using it in a production system.

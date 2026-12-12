---
title: "From Business Rules to Tables, Keys, and Schema"
category: "Database"
description: "Follow an order from business rules to relations, keys, functional dependencies, normalization, and constraints that let the database reject invalid data."
updated: 2026-10-27
translationKey: "database/relational-model-and-data-design"
---

An order has a customer, a date, and several product lines. If we put everything in one table, the customer's name repeats on every line; the product name repeats in every order that contains it. Repetition is more than wasted space. It raises a harder question: when a customer changes their name, which rows must we update so the database no longer has two answers?

Schema design starts with that question. We identify the things in the business, determine which thing each fact depends on, and place the fact where it belongs. Keys identify and connect those things; constraints let the database reject some invalid states. We will follow one example: a store with customers, products, orders, and order items.

## From things to relations

In the relational model, a **relation** is a set of tuples that share a structure of attributes. We often picture a relation as a table: each row is a tuple, and each column is an attribute with a defined domain and data type. The theoretical model does not assign an order to rows. SQL query results are not guaranteed to have an order either unless the query asks for one with `ORDER BY`.

SQL inherits many ideas from the relational model, but it is not identical to set operations. An SQL table can contain two identical rows if no key or constraint prevents them; many SQL operations also preserve how many times a row appears. So when we say “the customers table,” we should also say what makes each row one distinct customer.

Before writing DDL, describe the store's rules in plain language:

- A customer may have no orders or many orders; each order belongs to exactly one customer.
- An order has at least one item according to the business rule; each item belongs to one order and one product.
- A product may never have been sold or may appear on many order items.
- The same product may appear on several lines of one order if the store permits separate batches, discounts, or delivery instructions.

The diagram shows the relationship counts we want to represent:

~~~mermaid
erDiagram
  CUSTOMERS ||--o{ ORDERS : places
  ORDERS ||--|{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : appears_in
~~~

`||` means exactly one; `o{` means zero or many; `|{` means one or many. These are business rules in the model. A foreign key on `order_items` can require each item to point to an order, but by itself it does not require every order to have at least one item. We will return to that distinction when choosing constraints.

Orders and products form a many-to-many relationship: an order may contain many products, and a product may appear on many orders. The `order_items` table turns that relationship into two one-to-many relationships. It is not an arbitrary technical detail; quantity, the agreed price, and the line number are facts about **a particular product being ordered on a particular order**.

### A follow relationship is a directed many-to-many relationship

Another example is a user-follow relationship. One user can follow many users, and one user can be followed by many others. This also needs a linking table, but the relationship is **directed**: `follower_id` is the user who follows; `followee_id` is the user being followed.

```sql
CREATE TABLE users (
    user_id BIGINT PRIMARY KEY
);

CREATE TABLE posts (
    post_id   BIGINT PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES users(user_id)
);

CREATE TABLE follows (
    follower_id BIGINT NOT NULL REFERENCES users(user_id),
    followee_id BIGINT NOT NULL REFERENCES users(user_id),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);
```

In this simplified example, `posts.sender_id` connects each post to its author; content and time columns are omitted to focus on the relationships. `(follower_id, followee_id)` is a composite key: it prevents storing the same follow relationship twice, while `A → B` and `B → A` remain two different relationships. The `CHECK` expresses the assumption that a user cannot follow themself; remove it if the product allows that. If we need to record several follow/unfollow periods over time, the user pair is no longer enough to identify each historical event; the model must retain a timestamp or event identifier.

## A wide table reveals repeated data

Assume each row represents one product on one order. We can start with this wide table:

| order_id | line_no | customer_id | customer_name | product_id | product_name | placed_on | quantity | unit_price_at_purchase |
| --- | ---: | --- | --- | --- | --- | --- | ---: | ---: |
| 5001 | 1 | C17 | An | P8 | Coffee | 2026-10-01 | 2 | 50.00 |
| 5001 | 2 | C17 | An | P3 | Tea | 2026-10-01 | 1 | 30.00 |
| 5002 | 1 | C17 | An | P8 | Coffee | 2026-10-03 | 1 | 45.00 |

This is sample data under several assumptions: one customer per order; each order numbers its lines uniquely; customer and product names in this table represent current information; and `unit_price_at_purchase` is the price agreed at the time of sale. Product P8 can have different prices on two orders because a selling price at one time does not have to equal the current catalog price.

To follow the decomposition below, assume the catalog currently lists P8 at 60.00. That price describes the current state; the two past sales still retain 50.00 and 45.00 respectively.

If the store renames customer C17 to “An Nguyen,” there are three places to update. Missing one leaves the same `customer_id` associated with two names. But that does not mean old names should always be erased: if an invoice must preserve the name printed at purchase time, that invoice name is a **historical snapshot** belonging to the order, while the current name is an attribute of the customer. The values may be identical today, but they answer different questions.

Three kinds of **anomaly** show why repetition makes a schema hard to keep correct:

- **Update anomaly:** renaming C17 requires several edits. If one row is missed, one customer ID now has multiple current names.
- **Insertion anomaly:** the store wants to add product P9 to its catalog, but no order has sold it yet. This table forces us to create a fake order row or leave columns that belong to the order-line key missing.
- **Deletion anomaly:** deleting P8's last sales line also deletes the only copy of its product name in this table. Removing transaction history accidentally removes catalog information.

These are not three unrelated bugs. They all come from a row representing facts about a customer, an order, a product, and a sale at the same time. When those facts have separate homes, we can add an unsold product and delete an order without deleting the product definition.

## Functional dependencies help us find where facts belong

A **functional dependency** `X → Y` says that in every valid state of the data, if two rows have the same values for columns `X`, they must also have the same values for columns `Y`. It is a rule about the meaning of the data, not a conclusion we can draw just because a few sample rows happen to match.

Under the store's assumptions, we can state:

| Functional dependency | Meaning |
| --- | --- |
| `order_id → customer_id, placed_on` | An order determines who placed it and on what date. |
| `customer_id → customer_name, email` | A customer ID determines the customer's current details. |
| `product_id → product_name, current_price` | A product ID determines its name and current catalog price. |
| `(order_id, line_no) → product_id, quantity, unit_price_at_purchase` | An order line determines its product, quantity, and agreed price. |

Because `customer_id` is the primary key, it determines the current email for that customer even if two customers are allowed to share an email address. Uniqueness is needed for the reverse dependency, `email → customer_id`, if email is also expected to identify a customer. Email can change over time or be unknown, so we should treat it as a candidate key only when the business rule requires it to be non-null and unique and the database enforces that rule.

## Which key identifies a row?

A **superkey** is a set of columns that can distinguish every valid row in a table. It may contain more columns than necessary. A **candidate key** is a minimal superkey: if we remove any column, it no longer identifies rows uniquely. We choose one candidate key as the **primary key**; the other candidate keys are **alternate keys**.

In the wide table above, if each order numbers its lines starting from 1 and never repeats a `line_no`, `(order_id, line_no)` is a candidate key. `order_id` alone is insufficient because an order can have many lines; `line_no` alone is insufficient because many orders have a line numbered 1.

A key may use one column or several. A composite key is a natural fit for a linking table when a row's meaning is a pair, but other tables may need a separate identifier so relationships do not have to carry several columns. This is a design choice; a separate ID does not make other business rules unique by itself.

We should also distinguish two ways to choose a key:

- A **natural key** comes from business data, such as a product code managed by the company. It has meaning to users, but it may change or be reused if the process allows that.
- A **surrogate key** is assigned by the system, such as `customer_id`. It carries little business meaning and is often more stable, but it does not replace constraints on business values that must truly be unique.

For example, `customer_id` can be the primary key while `email` is a second candidate key if email is required and unique. If we use `customer_id` but forget `UNIQUE(email)`, two accounts can still share an email even when the system does not allow it. Conversely, if a household may share an email, `UNIQUE(email)` would reject a valid state.

## Split tables according to their dependencies

Normalization arranges relations so that each fact is stored where its dependencies belong. Normal forms help us recognize some kinds of repetition and anomalies; they do not replace understanding the business.

### 1NF: one value from the chosen domain

An order line has one `product_id`, one `quantity`, and one `unit_price_at_purchase`. We do not store a list such as `P8,P3,P2` in a text column when we need to filter, join, validate, or update each product independently.

“Atomic” depends on how we treat and operate on a value. An address can be one string if the application only displays the whole address; if we need to filter by state, city, and postal code, separate attributes may be needed. A JSON or array column can be suitable when it is genuinely a document value; if its elements have their own relationships, keys, and lifecycles, packing them into one field makes constraints harder to express. So 1NF does not mean “ban all JSON” or “put every word in its own column.”

### 2NF: no dependency on only part of a composite key

More precisely, a table is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on every candidate key, not only on part of a composite key. In the wide table, the key is `(order_id, line_no)`, but `placed_on` and `customer_id` depend only on `order_id`. When an order has three lines, those two values repeat three times. A non-key attribute depends on only part of the composite key, so the design is not in 2NF.

We move order details to `orders`; the line table keeps the attributes that depend on the full `(order_id, line_no)` key. If every candidate key in a table has only one column, there is no “part of a composite key” that can create this type of dependency.

### 3NF: remove transitive dependencies through non-key attributes

In the wide table, `order_id → customer_id`, and then `customer_id → customer_name, email`. So the customer's name and email are not independent facts about the order ID; they depend on the customer. Likewise, `product_id → product_name, current_price`.

We move customer attributes to `customers` and catalog attributes to `products`. More precisely, for every non-trivial dependency `X → A`, 3NF requires either that `X` is a superkey or that `A` is a prime attribute. A useful rule of thumb is: attributes describing a customer should depend on the customer key; product attributes should depend on the product key; and sale attributes should depend on the order-line key. This helps us find the right direction, but with several candidate keys we must still reason about the actual functional dependencies.

### BCNF: every determinant must be a superkey

BCNF is stricter than 3NF. In a dependency `X → Y`, `X` is the **determinant**: it determines the value of `Y`. The dependency is **non-trivial** if `Y` includes an attribute not already in `X`; for example, `order_id → order_id` is trivial, while `order_id → customer_id` is not. For every non-trivial functional dependency, BCNF requires `X` to be a superkey. 3NF has an exception: if the right-hand side is a prime attribute (an attribute that appears in at least one candidate key), the dependency may still be allowed even when `X` is not a superkey. In short, 3NF permits that exception; BCNF does not.

A separate example makes the difference visible. In an assignment table `(student, section, instructor)`, suppose each section has only one instructor (`section → instructor`) and each instructor is responsible for only one section (`instructor → section`). Then `(student, section)` and `(student, instructor)` are both candidate keys. Every attribute is prime, so the dependencies between `section` and `instructor` satisfy 3NF through the exception, but not BCNF: `section` and `instructor` alone do not identify an enrollment row. BCNF can remove some repetition that 3NF permits; a decomposition must be checked for lossless joins and for whether dependencies remain enforceable.

For the store, the decomposed structure looks like this. This DDL assumes every account must have one unique email and the store uses a single currency with two fractional digits. It uses common data types and constraints; type limits and time behavior must be checked against the actual engine, version, and business rules.

Follow order 5001, line 1 again. Before decomposition, all its information lived in one row. After decomposition, each fact is stored with the object it describes:

| Table after decomposition | Corresponding data | Fact stored here |
| --- | --- | --- |
| `customers` | `C17, An, ...` | Customer C17's current name and email. |
| `products` | `P8, Coffee, 60.00` | P8's current name and catalog price. |
| `orders` | `5001, C17, 2026-10-01` | Order 5001 was placed by C17 on that date. |
| `order_items` | `5001, 1, P8, 2, 50.00` | Line 1 of order 5001 bought two P8 items at the agreed price of 50.00 each. |

The tables do not store four copies of the same fact. They connect through keys, while `order_items` keeps information that is true only for that particular purchase.

```sql
CREATE TABLE customers (
    customer_id BIGINT PRIMARY KEY,
    email       VARCHAR(320) NOT NULL UNIQUE,
    name        VARCHAR(200) NOT NULL
);

CREATE TABLE products (
    product_id    BIGINT PRIMARY KEY,
    name          VARCHAR(200) NOT NULL,
    current_price DECIMAL(12, 2) NOT NULL CHECK (current_price >= 0)
);

CREATE TABLE orders (
    order_id    BIGINT PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id),
    placed_on   DATE NOT NULL
);

CREATE TABLE order_items (
    order_id               BIGINT NOT NULL REFERENCES orders(order_id),
    line_no                INTEGER NOT NULL CHECK (line_no > 0),
    product_id             BIGINT NOT NULL REFERENCES products(product_id),
    quantity               INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_at_purchase DECIMAL(12, 2) NOT NULL CHECK (unit_price_at_purchase >= 0),
    PRIMARY KEY (order_id, line_no)
);
```

Each table has a primary key; `order_items` uses a composite key because a line number is meaningful only within one order. The product price is the current catalog price, while the order-item price preserves the historical agreement. If the catalog price changes from 50.00 to 60.00, an old order can still retain 50.00. If a buyer changes the quantity or the store issues a refund, those are different events that need their own business rules.

If the store forbids the same product from appearing on multiple lines in one order, we can add `UNIQUE (order_id, product_id)`. If the store allows it, we should not add that constraint. A key should express what the store actually promises, not just make an example shorter.

## Constraints protect different rules

Constraints in the schema make every write path follow the same rule: the main application, an import script, and an admin tool all face a constraint that is enabled and enforced. But each constraint protects only the part it expresses.

| Constraint | What it protects in the example |
| --- | --- |
| `PRIMARY KEY (order_id, line_no)` | Each line number within an order identifies at most one order item; key columns cannot be `NULL`. |
| `UNIQUE (email)` | No two non-null email values are equal under the engine's comparison and collation rules. |
| `FOREIGN KEY (customer_id) REFERENCES customers` | Every customer value present on an order matches an existing customer. |
| `NOT NULL` | A required value must be supplied; it does not prove the value is correct for the business. |
| `CHECK (quantity > 0)` | The quantity on a row being written must be greater than zero. |

`CHECK (quantity > 0)` does not replace `NOT NULL`: in PostgreSQL and MySQL 8.4, if `quantity` is `NULL`, the expression can evaluate to unknown, and `CHECK` does not treat unknown as false. That is why the example needs both: `quantity INTEGER NOT NULL CHECK (quantity > 0)`.

`UNIQUE` on a nullable column also does not mean “missing at most once.” PostgreSQL treats separate `NULL` values as distinct by default in a unique constraint; MySQL 8.4 permits multiple `NULL` values in a unique index. PostgreSQL has a `NULLS NOT DISTINCT` option. If the actual rule is “email is required and unique,” write `NOT NULL UNIQUE` so the design does not depend on how an engine handles missing values.

Do not only run a `SELECT` to ask whether an email exists and then `INSERT`. Two requests can both read that the email is absent and both try to create the account. The `UNIQUE` constraint is where the database arbitrates that race: at most one operation can create the unique value; the other must handle the duplicate-key error according to the business rule. An application check can provide an early message, but it does not replace the constraint.

A foreign key can contain multiple columns and protect a composite relationship, as long as the referenced values match an accepted key in the parent table. With an optional foreign key, `NULL` may allow a child row not to match a parent; add `NOT NULL` when the relationship is required. When deleting a customer, we might reject the delete (`RESTRICT`), delete dependent rows (`CASCADE`), or set the reference to `NULL` if the column allows it. Choose the action according to historical meaning: deleting a customer should not accidentally erase purchase history that must be kept.

Engine implementations differ. PostgreSQL does not automatically create an index on the referencing columns when we declare a foreign key; that index may be needed to make checks, deletes, or updates efficient. MySQL 8.4 with InnoDB requires a suitable index and may create one on the child table if none exists; corresponding parent and child columns must also be compatible in type, size, and sign for numeric types. Check the documentation for the target engine before relying on specific behavior.

The foreign key on `order_items` guarantees that an item has a parent order. It does not guarantee the reverse: that every order has an item. A normal `CHECK` is designed to examine the row being written, not count rows in another table. If this rule is mandatory, choose a mechanism that can protect the state across the related writes, such as a clearly defined transaction protocol, a suitable trigger, or a different state model; checking once in a request before writing can race with another operation. This is why we distinguish a valid individual row from a valid end-to-end business invariant.

Similarly, the database does not know that `orders.total_amount` must equal the sum of `quantity × unit_price_at_purchase`. We can omit the total and calculate it when reading, or store it for a known read path. If we store a copy, update it in the same transaction as the order items and provide a way to detect or rebuild it if it drifts. This is deliberate denormalization: we trade synchronization work for a specific read operation, rather than treating every denormalized design as simply “bad normalization.”

## Choose a data type for its value domain

A data type is the first limit on a value's domain, but a broad type does not express every business rule. `INTEGER` prevents arbitrary text but does not prevent `quantity = -3`; a `CHECK` adds that condition. Choose types from valid values, expected maximum range, and required operations, not from a tiny sample dataset.

For money, `DECIMAL`/`NUMERIC` stores exact decimal values at the selected precision and scale; `FLOAT`/`DOUBLE` are approximate floating-point values. The `DECIMAL(12,2)` unit price in the example is suitable only if its digit count and two fractional digits fit the currency, price limits, and rounding rules of the store. If multiple currencies or currencies with different fractional scales are involved, store a currency code and use an appropriate quantization rule instead of assuming every amount has the same scale.

For time, first ask whether the value is a **calendar date**, an **absolute instant**, or a **local wall-clock time**. They are different domains. `DATE` is reasonable for `placed_on` when the example needs only a date. For an instant, choose an explicit time-zone strategy. PostgreSQL distinguishes `timestamp without time zone` from `timestamp with time zone`; the latter normalizes an instant to UTC when stored but does not retain the original time-zone name. In MySQL 8.4, `TIMESTAMP` converts from the connection's time zone to UTC on storage and converts back on retrieval; `DATETIME` does not perform that conversion. The two systems therefore do not give the same semantics to a type named `TIMESTAMP`.

`NULL` also needs one consistent meaning: unknown, not yet supplied, or not applicable. If one column uses `NULL` for all three, queries and constraints cannot distinguish them. Do not replace `NULL` with `0`, an empty string, or a fake date if that value could be real data; model the business state explicitly when missing cases must be distinguished.

## A schema is a data contract

A schema defines which data may exist and how tables relate. It is a contract among the database, the application versions currently running, and the tools that write data. When we add a column or change a constraint, an old and a new application version may run at the same time during deployment. The change therefore needs a compatible transition: add the new structure, move reads and writes gradually, backfill old data if needed, and only then remove the old structure. A later migration note will follow this sequence in detail; for now, remember that a successful DDL statement does not prove every application version is compatible.

## “Schema” has two common meanings

In design, schema often means the shape and rules of the data: which tables exist, which types their columns use, and which keys and constraints apply. In PostgreSQL, `schema` also names a namespace inside a database, such as `public`, used to group objects and resolve names. In a name like `public.orders`, `public` is the namespace; it is not the whole data model of the store.

An ORM can map application objects to tables and reduce repetitive code. But an object graph may look like a tree in code while relational data is split across tables; an ORM does not remove decisions about keys, relationships, or transactions. If each object triggers its own query, we can create N+1 queries; if we embed an unbounded list in one field, updates and integrity checks also become harder. This is a mapping problem between two models, not evidence that the relational model is “inflexible.”

## Check the design

Suppose a store renames a product from “Roasted Coffee” to “Ground Coffee” and raises the catalog price to 60.00, while order 5001 was sold at 50.00. With the decomposed schema, we update `products.name` and `products.current_price`. `order_items.unit_price_at_purchase` for order 5001 remains 50.00 because it describes a past event. If an invoice must also preserve the product name as it was at sale time, store a name snapshot on the order item; do not use today's catalog name to reconstruct a historical document.

**Why can `order_id` not be the primary key of `order_items`?** Because an order can contain multiple lines. Under our assumption, `(order_id, line_no)` identifies one line; if line numbers are not a stable rule, we can use a separate `order_item_id` and add any required business constraints.

**If we only add `CHECK (quantity > 0)`, are we sure a quantity is present?** No. Under the `CHECK` rules of the systems discussed, `NULL` does not make the expression `FALSE`. A required column needs a separate `NOT NULL` constraint.

**Does a `FOREIGN KEY` require every order to have an item?** No. It protects the reference from an order item to its order; it does not require every parent order to have a child row. Enforcing “a created order has at least one line” requires a mechanism that checks the whole write process.

**Does normalization mean we must never store duplicate data?** No. We first place each fact where its dependencies belong; later, we may store a copy to improve a measured read path. A copy needs a source of truth, a synchronization method, and a reconciliation process.

**Can adding a column to the schema be as simple as running `ALTER TABLE`?** We cannot conclude that from the DDL alone. Check whether the old application ignores the new column, whether the new application works before it is populated, and when old rows will be backfilled. A schema change is a coordinated transition between data and application versions.

### Sources and scope

- *Designing Data-Intensive Applications*, 2nd ed., chapter 2, “Representing Users, Posts, and Follows,” PDF page 58: users/posts/follows and the directed follow relationship; chapter 3, PDF pages 91–101: relations and documents, object-relational mismatch, normalization/denormalization, joins, and one-to-many/many-to-many relationships; pages 104–107: how data models and schemas change with read/write needs.
- *High Performance MySQL*, chapter 4, PDF pages 145–160 and 163–168: types chosen for workloads, NULL, repeated data, and normalized/denormalized trade-offs. MySQL-specific details are checked against the 8.4 manual.
- *PostgreSQL 14 Internals*, Data Organization, PDF pages 24–28, and Consistency, page 46: database/schema namespaces, catalogs, and integrity constraints versus business consistency.
- [PostgreSQL 18: constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [data types](https://www.postgresql.org/docs/18/datatype.html), and [date/time types](https://www.postgresql.org/docs/18/datatype-datetime.html).
- [MySQL 8.4: constraints](https://dev.mysql.com/doc/refman/8.4/en/create-table.html), [foreign keys](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html), [CHECK](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html), [data types](https://dev.mysql.com/doc/refman/8.4/en/data-types.html), [exact DECIMAL](https://dev.mysql.com/doc/refman/8.4/en/fixed-point-types.html), [approximate floating-point](https://dev.mysql.com/doc/refman/8.4/en/floating-point-types.html), and [DATE/DATETIME/TIMESTAMP](https://dev.mysql.com/doc/refman/8.4/en/datetime.html).

The normal forms, candidate-key terminology, and `section`/`instructor` example are relational-design background added to make the model precise. DDIA provides context on normalized data, denormalization, joins, and relationships; it is not a full textbook on all normalization theory. This note keeps the discussion within database design; document/relational mapping and detailed JOIN behavior continue in separate notes.

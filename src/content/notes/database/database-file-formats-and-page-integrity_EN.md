---
title: "Database File Formats, Page Layout, and Integrity"
category: "Database"
description: "Follow bytes from fields to cells, pages, overflow storage, and recovery after an interrupted write."
updated: 2026-10-27
translationKey: "database/database-file-formats-and-page-integrity"
---

A database row is not stored as an object with process pointers, as it exists while a program is running. On disk it is a sequence of bytes. When the file is read again, the engine must know which byte is the employee ID, which bytes encode the name length, which format this page uses, and what to do if the previous write stopped halfway through.

We will follow one row from its bytes to a page, then see where a large value can live and how an incomplete page write can be detected. The note on [data encoding and binary formats](/en/notes/database/data-encoding-and-binary-formats/) explains the encoding foundations; the note on [pages and storage organization](/en/notes/database/storage-models-and-pages/) places file formats in the broader storage model.

## Read a record starting at its first byte

Assume this illustrative layout:

- <code>employee_id</code>: an unsigned 32-bit integer in little-endian order.
- <code>status</code>: one byte.
- <code>name_length</code>: an unsigned 16-bit integer in little-endian order.
- <code>name</code>: exactly <code>name_length</code> bytes of UTF-8.

A record for employee <code>0x12345678</code>, with status <code>1</code> and name “An,” is encoded as follows:

| Record offset | Field | Bytes | Interpretation |
| --- | --- | --- | --- |
| 0–3 | <code>employee_id</code> | <code>78 56 34 12</code> | Little-endian reconstructs <code>0x12345678</code> |
| 4 | <code>status</code> | <code>01</code> | Status number 1 |
| 5–6 | <code>name_length</code> | <code>02 00</code> | Length of 2 bytes |
| 7–8 | <code>name</code> | <code>41 6E</code> | UTF-8/ASCII for “An” |

The reader consumes offsets 0–3 for the ID, the next byte for status, then offsets 5–6 to learn the name length. Since the length is 2, the name begins at offset 7 and ends before offset 9. The record is <code>4 + 1 + 2 + 2 = 9</code> bytes long.

This is a layout chosen to teach offset arithmetic; it is not the format used by PostgreSQL, MySQL, or a universal standard. With a known fixed schema, field positions and types can be implicit instead of repeating column names in every row; a self-describing format needs tags or corresponding metadata. Every reader and writer must agree on field order, width, byte order, and length semantics. If the writer changes <code>name_length</code> to big-endian while the reader still expects little-endian, the bytes <code>02 00</code> become 512 instead of 2; the reader might run past the record's end.

String lengths usually count **bytes**, not characters. “An” takes two bytes in UTF-8, while an accented character or emoji can take more. For several variable-length fields, a format can put fixed-width fields first and concatenate the payloads in order, or store an <code>(offset, length)</code> pair for each payload so the reader can jump to a field without parsing all earlier fields. Another option is a sentinel such as a NUL byte at the end of the string; if that byte can appear in the payload, the format needs an escaping rule or a different representation.

### Fixed-width fields and varints

With fixed-width encoding, <code>uint32</code> always takes four bytes. A reader can calculate its offset directly, but a small number still uses all four bytes.

A varint trades easy addressing for compactness: each byte carries 7 data bits in its lower bits; the highest bit signals whether another byte follows. The number 300 splits into <code>44 + 2 × 128</code>. The first group, 44, is <code>0x2C</code>; because another group follows, its continuation bit makes it <code>0xAC</code>. The final group is <code>0x02</code>. Therefore <code>AC 02</code> represents 300. A small number such as 7 needs only one byte.

A format may place a tag or field number before a value so the reader knows which field follows and what kind it is. Protocol Buffers uses varints for some integer types and also uses a varint as the length of a length-delimited field. This is one concrete wire format; it does not mean every database page uses it. Negative numbers also do not all use one rule: Protobuf's <code>intN</code> and <code>sintN</code> types encode negative values differently.

Varints save bytes for small numbers but make later offsets depend on how many bytes were read. A parser must reject a varint that ends halfway through, exceeds its allowed width, overflows the target integer, or continues past its maximum byte count. For a length prefix, check that the length does not exceed the remaining bytes or the application's configured maximum **before allocating memory**. A prefix marks a boundary; it does not make input safe by itself.

### From fields to a file

A file with many records also needs a way to locate them: a fixed header, fixed-size pages, an offset table, or a separate index. A header can hold magic bytes, a version, and decoding metadata. A magic number helps identify a likely file-type mismatch; it does not prove that the following bytes are valid.

Integers commonly use fixed widths; floats often use IEEE 754 and may only approximate a decimal value such as 0.1. For money, use exact decimal or an integer scaled to the smallest chosen unit with explicit rounding rules, rather than assuming a float is exact. A boolean can use one byte or share packed bits with other booleans; an enum represents one choice from a set, while flags combine independent properties. For example, bit <code>0000_0100</code> might mean “cell has overflow”: use OR to set it, AND to test it, and AND with an inverted mask to clear it. A format must define bit order, reserved bits, and how readers handle unknown enum values.

Do not write a compiler's in-memory struct layout directly to disk and assume another compiler inserts the same padding. A file needs explicit byte-level rules so it remains readable across runs, builds, and machine architectures.

## From cells to pages

An internal B-tree cell can contain a separator key and a child page ID; a leaf cell can contain a key and row/value, or a pointer to a record elsewhere. An illustrative cell might be <code>[key_length][child_page_id][key_bytes]</code>; a leaf cell might be <code>[key_length][value_length][key_bytes][record_bytes]</code>. When the leading fields have known widths, the reader finds the key/value by adding the lengths it has read. If cells on a page share a type, the page header can specify it once instead of repeating it in every cell.

Keep **page IDs** distinct from **cell offsets**. A page ID identifies a page in a file or through a mapping table; a cell offset is relative to that page. An offset is not a RAM pointer and may not stay valid after a page is reorganized.

Databases commonly split files into fixed-size pages so the page ID and page size identify the region to read. If a file has a header of size <code>H</code>, page size <code>P</code>, and page ID <code>i</code>, its byte offset might be <code>H + i × P</code>; the actual mapping depends on the format and any lookup table. *Database Internals* notes that pages are often 4–16 KiB; that is a common range, not a rule for every engine. A file may have its own header or trailer, while each page has a header, slots, cells, and sometimes an index-specific area.

Rows and indexes may live in the same physical structure, or an index leaf may hold a locator to a row stored elsewhere. When the leaf does not contain the row, a query needs an additional lookup through that locator; clustered and secondary index layouts vary by engine. Separating files or indexes can aid management but creates more lifecycle and location relationships. When copying or restoring raw files, the related metadata and files must belong to a consistent state and match the engine's format/version.

## Slots let cells move without losing their logical location

Packing variable-length records together leaves a hole when one is deleted. A longer record may not fit that hole; a shorter one leaves a remainder. Dividing the page into fixed-size slots also wastes unused space. A slotted page adds indirection to handle both problems.

A common slotted layout puts the header and slot directory at one side, and cells at the opposite side; free space grows between them:

~~~text
page start                                                       page end
┌────────┬────────────────┬────────────────────┬──────────────────────┐
│ header │  slot directory│     free space     │ cells / payload      │
└────────┴────────────────┴────────────────────┴──────────────────────┘
           slot 0 ─────────────────────────────────► cell A
           slot 1 ─────────────────────────► cell B
~~~

A slot stores a cell offset and often its length or state. The payload need not follow key order. If the page uses binary search, it sorts the **slots** by key while cells can stay in insertion order. A deletion can mark a slot dead, then track the free region for reuse.

Suppose we append <code>Tom</code>, <code>Leslie</code>, then <code>Ron</code>. The payloads can remain in insertion order, while the slots point to them in key order <code>Leslie</code>, <code>Ron</code>, <code>Tom</code>. When <code>Ron</code> is inserted, the engine writes a cell and inserts a slot; it need not move every byte of <code>Tom</code> just to preserve search order.

Suppose a page has 200 free bytes in total, divided into holes of 60, 80, and 60 bytes. A 100-byte cell does not fit any hole. First-fit uses the first suitable hole and can leave a small fragment; best-fit chooses the closest-sized hole but must search for it. The page can be compacted by copying live cells together and updating their slots. If space is still short after compaction, the engine may split the page, reject the write, or store the large value separately; the choice depends on the structure.

PostgreSQL 14 is a concrete example: a page is usually 8 KiB, its header is 24 bytes, and each <code>ItemIdData</code> uses 4 bytes; item identifiers grow from the start while items grow from the end. A CTID combines a page number with an item-identifier index. An item can move within the page during compaction while its slot keeps the same index; once freed, that slot may be reused. If a system needs to keep slot references beyond a page's lifetime, it needs a way to detect stale references, such as a generation/version or a validity check. A CTID is therefore a physical location, not a permanent business key.

## Large rows and overflow storage

Suppose an 8 KiB page must hold an incompressible 9 KiB binary value. The payload is larger than the page even before its header, slot, and other row fields are counted. Overflow describes a family of solutions, not one shared layout.

An engine might split the payload across overflow pages and leave a pointer in the main cell; a read follows that pointer to assemble the pieces. This requires extra I/O and lifecycle management for the referenced pages. Another engine might compress the value, store it out of line in a separate structure, or limit the size stored directly. The pointer should be published only after the target data is written in a way that recovery can handle.

PostgreSQL 14 does not let one tuple span multiple pages. For supported variable-length types, PostgreSQL can compress a value and/or move it out of line into multiple physical rows in a TOAST table associated with the main table. The original tuple keeps an appropriate representation or pointer. Do not picture every database as using a chain of overflow pages; TOAST is PostgreSQL's specific mechanism.

~~~text
tuple in the main page ──pointer──► out-of-line chunks
          │                            ├── chunk 0
          │                            ├── chunk 1
          └── row metadata             └── final chunk
~~~

When a large value is updated or deleted, its pointer and chunks must remain consistent across the transaction, a crash, and space reclamation. A chunk written but not referenced by a valid pointer may become an orphan to clean up later. A pointer to an incomplete chunk can break a later read. WAL, copy-on-write, or another protocol must protect this boundary.

## Versions describe how to read; checksums only help detect damage

File formats change over time. A version may live in a filename prefix, in a separate file such as <code>PG_VERSION</code>, or in a file/index header. If it is in the file, the header must be stable enough for a reader to select the right decoding rules. Not every format has a magic number or version in the same place.

A **format version** answers “which rules encoded these bytes?”; a **schema version** identifies the logical data structure in use; an **MVCC row version** distinguishes record versions visible to transactions. They can work together, but they are not interchangeable. When a reader encounters an unsupported format, it should report a controlled error instead of guessing the layout. An upgrade may require readers for multiple formats, file rewrites, a rollback plan, and rules for the period when only some data has changed.

A checksum stores a short summary beside the bytes. When a page is read, the engine calculates a new summary and compares it. A mismatch is reason to treat the page as suspect and follow the recovery policy; the checksum does not contain enough information to reconstruct the correct bytes. CRCs detect some classes of accidental errors, including many burst errors; simple XOR or additive checksums can miss many patterns. No short check guarantees that every type of corruption is found.

CRCs and non-cryptographic hashes do not protect against someone deliberately changing data. A cryptographic hash alone also does not prove authenticity if an attacker can replace both data and hash; the digest must be protected, or the design needs an appropriate MAC/signature/authenticated encryption for its threat model. Some storage layers use ECC to correct certain device errors, but its limits depend on the hardware; do not confuse that with a database checksum repairing a page. Per-page checksums narrow down a problem more precisely than a whole-file checksum, but do not repair the page or validate every logical relationship across pages.

PostgreSQL 18 can store checksums for data pages when enabled; its documentation says they are checked when a page is read and do not cover every file or internal structure. A page with a valid checksum can still be logically wrong, for example when a main-table row points to a TOAST value with no corresponding row. <code>amcheck</code> verifies some structural and index/table invariants. It can find errors that checksums miss, but cannot prove that the whole database has no errors and has no general method for repairing every corruption.

## A partially written page and its recovery path

A page is changed in the buffer pool and later written to storage. If power is lost or a process exits during that write, the page on disk can mix old bytes with new ones. This is a **torn write**. A database page can be larger than the storage system's atomic write unit, so an entire page write cannot be assumed to be indivisible.

A checksum may detect that a page no longer matches its saved value, but “the bytes do not match” does not tell us what the correct contents should be. Recovery needs a sound source: a log to replay, a full-page image, a previous page copy in a doublewrite area, another replica, or a backup.

In PostgreSQL 18, when <code>full_page_writes</code> is enabled, WAL writes the entire page on its first modification after each checkpoint. This image helps recover a page if its write is torn; WAL must still be available and recovery must be able to read it. MySQL 8.4 InnoDB has a doublewrite buffer, depending on configuration: it writes a page to this area before its final location in the data file, and crash recovery can find a good copy to restore an incomplete write. These are specific mechanisms with their own conditions and costs.

| Mechanism | Which question does it help answer? | Does it restore the correct bytes by itself? |
| --- | --- | --- |
| Checksum | Does this page differ from the saved checksum? | No |
| Structural check such as <code>amcheck</code> | Are some logical relationships/invariants broken? | No |
| WAL full-page image or doublewrite copy | Is there a page source for recovery after a torn write? | It can, if the source is usable and the failure is within scope |
| Backup/replica | Is there another copy to compare or restore? | It can, depending on freshness and integrity |

## Publish a new page safely

With copy-on-write, the engine does not immediately edit the page that readers are using. It builds a new page and any required parent pages elsewhere, writes them, makes them durable, and only then switches the root or pointer that publishes the new version. Old pages are reclaimed only after no reader or recovery process needs them.

~~~text
1. old page is published ──► readers see the old version
2. write the new page in a separate location
3. make the new page durable
4. publish the new root/pointer atomically or with log protection
5. reclaim the old page later
~~~

| Crash after step | Safe state that must be preserved |
| --- | --- |
| New page was written but is not durable | The old pointer remains the published version |
| New page is durable but pointer has not changed | Old data remains valid; the unreferenced page may become an orphan |
| While switching the root/pointer | The publication itself must be atomic or recoverable through a log/backup metadata |
| New pointer is durable | The new page is published; retain the old one until readers/recovery no longer need it |

This does not mean every engine uses shadow paging. With in-place writes, WAL can protect a page through the write-ahead rule: the relevant log must be durable before the changed page may be written. Recovery must retain enough log to reconstruct the required state; checkpoints and log reclamation must coordinate with the point when a page is safe on disk. The note on [WAL and crash recovery](/en/notes/database/write-ahead-logging-and-recovery/) explains LSNs, checkpoints, undo, and redo in more depth.

Both approaches depend on explicit assumptions: the metadata publishing the version must be readable again; storage and the operating system must honor the flush/order requests on which the engine relies; and the checksum, log, or copy used for recovery must remain intact. Calling <code>fsync</code> or writing two copies does not eliminate every firmware, hardware, or protocol bug. A recovery design must state which failures it covers and which data is its trusted recovery source.

## Check your understanding

The record at the start uses little-endian <code>employee_id:uint32</code>, <code>status:uint8</code>, <code>name_length:uint16</code>, followed by a two-byte name. At which offset does the name begin, and how long is the record?

**Answer:** The ID occupies offsets 0–3, status is at offset 4, and length is at offsets 5–6. The name starts at offset 7 and ends at offset 8; the complete record is 9 bytes long.

If the reader reports a checksum mismatch, do we now know which bytes should be restored?

**Answer:** No. We only know the page differs from its saved checksum. We need another source such as a WAL image, doublewrite copy, replica, or backup. The checksum cannot reverse the damage and calculate the correct data.

### Further reading

- *Database Internals*, Chapter 3, PDF pp. 86–110: binary encoding, file/page layout, cells, slotted pages, versioning, and checksums; Chapter 5, PDF pp. 157–164: WAL, shadow paging, and recovery assumptions.
- [Protocol Buffers: Encoding](https://protobuf.dev/programming-guides/encoding/): concrete examples of varints and length-delimited wire types.
- [PostgreSQL 14: Database Page Layout](https://www.postgresql.org/docs/14/storage-page-layout.html) and [TOAST](https://www.postgresql.org/docs/14/storage-toast.html): PostgreSQL 14 page/tuple layout and large-value storage.
- [PostgreSQL 18: Data Checksums](https://www.postgresql.org/docs/18/checksums.html), [WAL Configuration](https://www.postgresql.org/docs/18/wal-configuration.html), and [amcheck](https://www.postgresql.org/docs/18/amcheck.html): checksums, full-page writes, and the limits of logical checks.
- [MySQL 8.4: InnoDB Doublewrite Buffer](https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html): an InnoDB example of recovering a partially written page.

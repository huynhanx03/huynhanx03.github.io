---
title: "How Does a Full-Text Index Find Words?"
category: "Database"
tags: ["database", "index", "full-text-search", "inverted-index"]
description: "Follow three product descriptions to understand terms, postings lists, AND/phrase queries, trigrams, typos, and how text indexes are maintained."
updated: 2026-10-27
translationKey: "database/full-text-search-and-inverted-indexes"
---

Looking up the exact order code A1024 is different from finding a product that contains both the words “red” and “apple.” The first question asks whether a key equals one value. The second asks whether a word appears somewhere in many passages, perhaps in a different word form, and possibly in a particular order as a phrase.

If the system scans every description again for every search, latency grows with the entire text collection. Full-text search preprocesses text, builds lists of which terms appear in which documents, then uses those lists to form candidate results. This note builds an index from three descriptions, works through list intersection, then distinguishes phrase search, substring search, typo tolerance, and ranking.

## A concatenated B-tree is not a multidimensional index

A B-tree sorts keys from left to right. With an index on (last_name, first_name), rows with the same last name sit near one another; we can search by last name or by both names. But if we only have first_name, those values do not form a contiguous range in the index order.

Imagine a phone book sorted by last name, then first name:

~~~text
Adams, Linh
Adams, Nam
Brown, An
Brown, Vy
Chen, An
Chen, Linh
~~~

Finding everyone named Brown is one continuous range. Finding everyone named An is scattered across last names. An index ordered by (first_name, last_name) may fit the reverse question, but it still does not serve every combination automatically. A composite B-tree is useful because of its order; it does not turn each column into an independent search axis.

A geographic query makes the point clearer. If a user opens a rectangle on a map, we need points that satisfy **both** a latitude range and a longitude range:

~~~sql
SELECT *
FROM restaurants
WHERE latitude  BETWEEN 51.4946 AND 51.5079
  AND longitude BETWEEN -0.1162 AND -0.1004;
~~~

A composite B-tree on (latitude, longitude) can seek into the latitude range, but it still has to examine longitude within that range; reversing the key order favors longitude instead. It does not divide the space into two-dimensional regions in the way a rectangular query wants.

A **multidimensional index** organizes space instead of concatenating values into one dictionary key. An R-tree can store each group of points or geometries with a bounding rectangle. If the query rectangle does not intersect a branch’s bound, that entire branch can be skipped. If it intersects, the search descends and returns points that may match. For complex geometries, bounding regions may produce false-positive candidates; the database checks the actual shape before returning it. A space-filling curve can also map several coordinates to one number for a one-dimensional structure, but the mapping must preserve enough locality for the query.

R-trees, BKD-trees, grids, and space-filling curves are options for different data and workloads. The key idea is that a spatial index understands several dimensions at once. Full-text search also has many “dimensions,” but each dimension is a term in the text.

## Prepare a document before searching it

A **document** is the unit a user wants to find: a page, email, note, or product description. It can be one column, or it can combine a title, labels, and content from several fields. The index stores associations between terms and document IDs; when displaying a result, the system retrieves the original text and metadata.

Before indexing, text commonly goes through these steps:

1. **Tokenization:** split the string into tokens and identify numbers, words, email addresses, or other token classes.
2. **Normalization:** normalize case, punctuation, or forms that should count as the same word.
3. **Stemming/lemmatization and dictionaries:** “apples” may become “apple,” synonyms may be mapped, or a language-specific form may be preserved.
4. **Stop words:** very common words such as “the” may be omitted if they do not help distinguish results.
5. **Positions/fields:** preserve word positions for phrase search or field origin for title weighting.

A token is a raw piece of text; a **term/lexeme** is a normalized form used by the index. Two words that look different may become the same term. This broadens matching, but a poor configuration can also be ambiguous: a word with several meanings, diacritics, a proper name, or a compound may be split incorrectly. In Vietnamese, spaces commonly separate syllables and do not always mark the boundary of a compound word; a whitespace-only tokenizer may not be enough. Changing the analyzer, stop-word list, or normalization rules can change the match set, so the index must be rebuilt or updated for the new configuration.

Full-text search is therefore not “find this substring anywhere.” It searches according to how the system interprets and normalizes words. Exact substring search, stemmed-word search, and fuzzy-word search are different questions.

## An inverted index goes from words to documents

If we scan documents row by row, the database asks “does this document contain red? what about apple?” An **inverted index** reverses the lookup: start with a term and go directly to the document IDs that contain it.

~~~text
Term dictionary
  apple  → postings: [D1, D2, D3]
  fresh  → postings: [D2, D3]
  red    → postings: [D1, D3]
~~~

A **postings list** is a list of document IDs that contain a term. Each entry can also store a word position, frequency, source field, or metadata for ranking. If IDs are increasing, the list is sorted, so two lists can be intersected by comparing them in order instead of rescanning the original text. With sequential IDs, a bitmap can also represent membership; bitwise AND/OR is another way to combine conditions.

~~~mermaid
flowchart LR
  T["Term dictionary"] --> A["apple → D1, D2, D3"]
  T --> R["red → D1, D3"]
  A --> I["Postings intersection: D1, D3"]
  R --> I
  I --> V["Check positions if this is a phrase"]
  V --> S["Rank the matching candidates"]
~~~

Index size grows with the number of terms, postings, positions, and fields retained. Omitting positions can save space but makes phrase queries difficult or impossible from the index. Keeping more metadata can improve search and ranking, at the cost of more bytes to write, compress, read, and maintain.

## Build an index from three product descriptions

Suppose we have three descriptions. To see word order, we retain lexeme positions; in this example, “apples” is normalized to “apple”:

| ID | Description | Normalized terms and positions |
| --- | --- | --- |
| D1 | Red apple box | red@1, apple@2, box@3 |
| D2 | Fresh green apples | fresh@1, green@2, apple@3 |
| D3 | Red, fresh apples | red@1, fresh@2, apple@3 |

The resulting inverted index is:

| Term | Postings list |
| --- | --- |
| apple | D1@2, D2@3, D3@3 |
| box | D1@3 |
| fresh | D2@1, D3@2 |
| green | D2@2 |
| red | D1@1, D3@1 |

These IDs and positions are example data. With a real language, the analyzer may split or normalize words differently; the table shows the index after that decision has been applied.

## AND and OR become list intersection and union

A **red AND apple** query asks which documents contain both terms. Take the two postings lists:

~~~text
red:   [D1, D3]
apple: [D1, D2, D3]
-------------------
AND:   [D1, D3]
~~~

Two sorted lists can be intersected by comparing their current IDs, advancing the pointer in the list with the smaller ID. When IDs match, add that ID to the result and advance both pointers. For lists of size m and n, this basic method takes at most about m+n steps; if one list is much shorter, another strategy can avoid reading unnecessary parts.

A **red OR fresh** query takes the union: D1 has red; D2 has fresh; D3 has both. The result IDs are D1, D2, and D3—each document appears once even if it matches multiple branches.

~~~text
red:   [D1, D3]
fresh: [D2, D3]
-------------------
OR:    [D1, D2, D3]
~~~

With bitmaps, AND/OR correspond to bitwise operations. The execution strategy depends on the index, predicted result size, compression, and query planner. A very common term may produce a huge postings list; the planner may start with a rarer term or choose another path.

The result so far is a document containing the requested terms after normalization. It is not yet a phrase, it is not necessarily an exact substring, and it does not say which document matters most.

## Phrase queries need positions, not only IDs

A **red AND apple** query only requires both words to appear somewhere. A phrase query for **“red apple”** also requires apple to appear immediately after red.

In D1, red@1 is next to apple@2, so the phrase matches. D3 contains both words, but fresh is between them: red@1, fresh@2, apple@3. D3 satisfies AND but not the phrase.

~~~text
D1: red@1, apple@2              → phrase “red apple”: yes
D2: fresh@1, green@2, apple@3  → no red
D3: red@1, fresh@2, apple@3    → both terms, but not adjacent
~~~

A positional index retains lexeme positions in the document. Positions one apart match the phrase in that order; a more general proximity operator may allow a specific gap. Stop words make this more subtle: if the analyzer removes a common word between two terms, the phrase query must preserve the corresponding positional gap instead of pretending the lexemes were adjacent. Function names and syntax vary by database, but the principle is the same: postings provide candidate IDs, and positions decide order and distance.

Positions increase index size and update work. If an application only needs to check whether a term appears anywhere, storing every position may not be worthwhile; if it needs phrase search or proximity ranking, document IDs alone cannot reveal word order.

## Substrings and typos use n-grams differently

A full-text index usually treats words as units. But LIKE '%apple%' asks whether the character sequence “apple” appears anywhere in a field, perhaps inside a longer word. A character-ordered B-tree can support some prefix searches such as LIKE 'app%' when the engine and collation allow it, because matching strings form an ordered range. With a leading wildcard such as %apple%, there is no single starting point for the B-tree to seek to; without another suitable index, many values usually have to be examined.

An **n-gram index** splits a string into consecutive pieces of n characters. With trigrams (n=3):

~~~text
hello → hel, ell, llo
~~~

This is the basic n-gram model without boundary padding. PostgreSQL pg_trgm is a concrete variation: it ignores non-word characters and pads each word with boundary spaces, so its actual trigram set differs from the three pieces shown here.

Each trigram has a postings list of the documents or values containing it. For a sufficiently long substring, intersect the lists to get candidates, then check the full string to remove results that do not match in the correct order or contiguously. In many cases the index avoids scanning all text, but it must store many trigrams. A pattern that is too short or produces no useful trigram cannot narrow the search much; some implementations may have to read almost the whole index. PostgreSQL 18 pg_trgm is an example that supports patterns without a left anchor, but its documentation also warns that a pattern with no extractable trigram can degrade to a full-index scan.

N-grams can also suggest spellings. If the user types “aple,” words sharing many trigrams may become candidates. But trigram similarity is not edit distance; it is one way to estimate closeness from shared character sequences.

Another approach uses **edit distance**: count how many insertions, deletions, or substitutions turn the query word into a dictionary term. Lucene describes searching terms within an edit-distance limit using an automaton. For “aple,” “apple” is one insertion away; the engine expands the query to nearby terms and looks up their postings. Each expansion increases the number of lists to check, and the results may be noisy. A strict limit returns fewer false matches but may miss useful variants; a wider limit finds more variants but produces more candidates.

## A match is not necessarily the most relevant result

An index first narrows the set of documents that may match. **Retrieval** answers “which documents satisfy the term or semantic conditions?” **Ranking** answers “which matching document should be shown first?” The steps are related but different.

A search engine may score by term frequency, distance between terms, whether a term appears in a title or body, document length, update time, or business rules. A short document with the key words in its title may be more useful than a long document that mentions them once. But “relevance” is not an objective truth: weights should reflect how users choose results. Scoring may also require reading each candidate’s vector or metadata even after the inverted index found its ID.

An approximate index can return **false positives**: a signature or region bitmap may only say “this could match.” The database fetches the original row and checks the actual condition before returning it. So “the index found it” can mean only “put it in the set to verify.”

Do not use full-text ranking as a replacement for exact key lookup. If we need the exact code A1024, equality on the key is the right question. If we need a suggestion for a similar code, fuzzy search can rank candidates, but the application must present them as suggestions rather than confirmation of an exact record.

## How is the index written and merged?

When a document is added, the database must analyze it into terms, positions, and new postings. When a document is edited, old terms may need to be removed and new ones added. A common term can require changes to many lists.

One log-structured implementation described by DDIA is Lucene: terms and postings are written to sorted, SSTable-like segments; a new segment is added without editing every old file; background merges combine several segments into fewer segments. A search checks the term in each relevant segment and combines the results. Merging costs I/O and CPU, but clears old data and avoids opening too many segments for each query.

~~~text
new document
    ↓ tokenize / normalize / create postings
new immutable segment
    ↓ query reads relevant segments and combines results
background merge / remove obsolete entries
    ↓
fewer segments, same term → postings mapping
~~~

This trades update work for compaction, temporary space, and queries across multiple segments. Not every full-text index uses the same implementation; PostgreSQL GIN also uses postings, but its structure and maintenance differ from Lucene. Do not infer “every search index is an LSM” from one segment-based example.

## One concrete implementation in PostgreSQL

PostgreSQL 18 illustrates these ideas with tsvector and tsquery. to_tsvector parses and normalizes a document into lexemes and retains positions; plainto_tsquery can turn a user string into an AND condition; phraseto_tsquery creates an ordered condition. This PostgreSQL example is not a universal database command. Because this is an expression index, the query needs to use the same expression and configuration for the planner to recognize the index:

~~~sql
CREATE INDEX products_search_idx
ON products USING GIN (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))
);
~~~

The search condition repeats that expression:

~~~sql
SELECT product_id, title
FROM products
WHERE to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))
      @@ plainto_tsquery('english', 'red apple');
~~~

A GIN index can be created on tsvector to speed up term lookups. PostgreSQL describes GIN as an inverted index: each lexeme has a compressed list of the row locations containing it. This list narrows candidates, but it is not a full copy of the document; conditions that need information omitted from the index, such as weight labels, require a check against the row. Word positions live in the tsvector, so phrase queries still have to check word order. A GiST text index uses a lossy signature and can also return false-positive candidates that need rechecking. pg_trgm adds indexes for trigram similarity and certain LIKE/regex patterns. These are implementation choices, not requirements that every database use GIN or GiST.

## Trace a query before choosing an index

Suppose a shopper searches for **“red apple”** in the three descriptions above:

1. The analyzer normalizes the query into terms; if “apples” is stemmed to “apple,” the document and query must use compatible settings.
2. The inverted index returns red postings [D1, D3] and apple postings [D1, D2, D3].
3. AND produces candidates [D1, D3].
4. Phrase positions remove D3 because fresh appears between the terms; the phrase result is D1.
5. Ranking orders matches using its own rules. A substring or typo query follows a different candidate-generation path through trigrams or edit distance.
6. If a document is edited, the index must update postings or publish new state and clean up old segments through maintenance.

Rebuild the postings yourself, then answer:

- What IDs does red OR fresh return? D1, D2, and D3.
- Why can D3 match red AND apple but fail the phrase “red apple”? The index shows both terms, while positions show that fresh sits between them.
- Does an exact lookup for order key A1024 need full-text search? No; equality on the key fits better.
- Why might a B-tree support the prefix app% but not solve %app% in the same way? A prefix can form a contiguous range in sort order; a leading wildcard does not provide the same starting point.
- When is an R-tree a better fit than a composite B-tree on (latitude, longitude)? When we need to narrow a region along several axes at once, rather than scan one lexicographic range and filter another axis.

---

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, PDF pp.169–171: concatenated and multidimensional indexes, R-tree, term/postings, bitmap intersection, Lucene segments, trigrams, and edit distance. The vector-embedding section starts on p.171 and is assigned to a separate note.
- The same book, Chapter 13, “Composing Data Storage Technologies,” PDF p.571: a full-text index as a database-integrated query structure.
- [PostgreSQL 18: Full Text Search Introduction](https://www.postgresql.org/docs/18/textsearch-intro.html): documents, tokens/lexemes, normalization, and matching.
- [PostgreSQL 18: Controlling Text Search](https://www.postgresql.org/docs/18/textsearch-controls.html): positions, phrase queries, weights, and ranking.
- [PostgreSQL 18: Preferred Index Types for Text Search](https://www.postgresql.org/docs/18/textsearch-indexes.html): GIN postings and lossy GiST signatures.
- [PostgreSQL 18: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html): trigram similarity, pattern search, and limits when no trigram can be extracted.


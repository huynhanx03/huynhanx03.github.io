---
title: "How Do Databases Find Nearby Vectors?"
category: "Database"
tags: ["database", "vector-search", "index", "approximate-nearest-neighbors"]
description: "From embeddings and distance metrics to exact search, IVF, HNSW, quantization, filtering, and recall measurement."
updated: 2026-11-05
translationKey: "database/vector-indexes-and-approximate-search"
---

Someone may ask “how do I close my account?” even though a help page is titled “cancel subscription.” A word-for-word search can miss two pieces of content that mean nearly the same thing. Semantic search tries to represent the question and the document as vectors, then find vectors that are close.

A database can store those vectors beside their source rows and build an index to find them faster. But “close” here has a mathematical meaning defined by a model and a metric; it does not prove that two sentences mean the same thing. This note moves from vector inputs to distance, exact search, IVF, HNSW, and quantization, then works through an example where an approximate index misses a true nearest neighbor.

## An embedding is a coordinate, not a definition of the document

An embedding model takes text, images, or other data and turns it into a sequence of numbers. For example, a teaching model might map “cancel subscription” to [0.82, 0.18, 0.73] and “close account” to [0.79, 0.22, 0.70]. The two sequences may be close because the model was trained to place similar content in nearby regions of a space.

The numbers are not three independently interpretable properties such as “price,” “color,” and “size.” They are coordinates in a space learned by the model. A real model often has hundreds or thousands of dimensions. Embedding models commonly use neural networks. The book names Word2Vec, BERT, and GPT as examples for text; later work extended embeddings to images, audio, and video, and multimodal models can place several kinds of content in one shared space. Model training is outside this note’s scope; the database receives vectors to store and search.

The book illustrates a three-dimensional space: an embedding for a Wikipedia page about agriculture might be `[0.38, 0.83, 0.41]`, while a page about vegetables might be nearby at `[0.36, 0.64, 0.67]`. A page about schemas might be farther away, for example `[0.85, 0.10, -0.52]`. These are model-generated coordinates, not three named properties that we can interpret separately.

Do not confuse an embedding vector with vectorized execution. A query engine’s vectorized processing handles a batch of values with optimized code; an embedding vector is an array of floating-point coordinates in a multidimensional space. The same word refers to different mechanisms.

The database does not understand the text and produce a vector by itself; an application or embedding model must create a vector for each document and query. A query may include context such as the user’s location if the product needs it. Document and query vectors need the same number of dimensions and a compatible coordinate space, usually from the same model/version.

~~~mermaid
flowchart LR
  D["Document text"] --> M["Embedding model v1"]
  Q["User question"] --> M
  M --> V["Document and query vectors"]
  V --> I["Exact scan or vector index"]
  I --> C["Candidate IDs and distances"]
  C --> R["Read rows, apply filters or rank"]
~~~

A vector is therefore derived data from the original content. It is useful to store the model/version identifier and to update the vector alongside the text, or through a process that can be checked. Do not compare vectors from two different models just because they have the same number of dimensions: each model may learn a different coordinate space.

## The metric decides what “near” means

A vector index needs a comparison rule. Euclidean distance measures the straight-line distance between two points; a smaller value means they are closer. Cosine similarity compares the angle between vectors; a larger value is usually treated as closer. Some databases order by cosine distance, which is one minus cosine similarity, so a smaller value is better there. Inner product is another option and also depends on vector lengths.

Take query q = (1, 0) and three points:

| Point | Coordinates | Euclidean distance to q | Cosine similarity to q |
| --- | --- | ---: | ---: |
| A | (2, 0) | 1.00 | 1.00 |
| B | (0.8, 0.8) | 0.82 | 0.71 |
| C | (0.1, 0) | 0.90 | 1.00 |

By Euclidean distance, B is nearest, then C, then A. By cosine, A and C point in the same direction as q, so both score 1.00, above B. The metrics answer different questions: Euclidean considers both position and length; cosine mainly considers direction. If every vector is normalized to length 1, cosine and inner product can produce equivalent rankings; without normalization, do not assume they are interchangeable.

Choose the metric based on how the model was trained and what the product needs. A small distance does not guarantee that content is correct, recent, safe, or useful. An embedding can place two sentences close together without knowing whether the user needs an exact answer or only a related topic.

## Exact search is the yardstick

The most direct approach computes the distance from the query to every vector in the dataset, then returns the best k. With N vectors of d dimensions, the work grows roughly with N × d. This is easy to understand and gives the exact top-k for the chosen metric, but becomes expensive when the vector set is large or queries are frequent.

Exact search still matters. It fits small datasets, requirements that do not allow misses, or cases where a filter leaves only a small set to inspect. It is also the reference answer for measuring approximate indexes. The pgvector 0.8.7 documentation describes exact nearest-neighbor search as the default; adding an ANN index can change results because it trades some recall for speed.

The example below uses PostgreSQL syntax with the pgvector extension. Three dimensions are only for illustration; a real model vector is usually longer and must match the declared dimension:

~~~sql
CREATE EXTENSION vector;

CREATE TABLE help_pages (
  id bigint PRIMARY KEY,
  model_version text NOT NULL,
  body text NOT NULL,
  embedding vector(3) NOT NULL
);

CREATE INDEX help_pages_embedding_idx
ON help_pages USING hnsw (embedding vector_l2_ops);

SELECT id, embedding <-> '[0.2,0.7,0.1]' AS distance
FROM help_pages
WHERE model_version = 'embed-v1'
ORDER BY embedding <-> '[0.2,0.7,0.1]'
LIMIT 5;
~~~

If no ANN index is selected, the database can compare every eligible vector and return the top five. With an ANN index, it usually reads only a set of candidates; the query uses the same metric but the search may not have seen every best neighbor.

## An approximate index creates a candidate set

An ANN index is not simply “a faster way to calculate distance.” It reduces the number of vectors to check by organizing the space or paths between points. A query finds some regions, lists, or nodes that may contain the answer, then ranks the candidates it found.

If the true answer is in a region that was not opened or at a node that was never visited, the index can miss it. Exploring more regions or nodes usually finds more true neighbors but costs more work. Keep two ideas separate:

- **Exact top-k:** the k true nearest results by the metric over the whole eligible dataset.
- **ANN top-k:** the best k among the candidates the index examined; they may differ from the exact top-k.

DDIA notes that R-trees do not work well for vectors with many dimensions, so systems use specialized vector indexes. IVF and HNSW generate candidates in different ways.

## IVF divides vectors into regions

An inverted file index (IVF) groups vectors around centroids. While building the index, the system learns a set of cluster centers and assigns each vector to the list of its nearest center. At query time, it finds centroids near the query and searches only some of their lists.

~~~text
Vectors ──assign by centroid──> list 1 | list 2 | list 3 | ...
Query   ──choose nearby centers──> search nprobe lists
                                 └──> measure vectors in those lists
~~~

If the query searches only one list while its true neighbor is in the next list, that vector may never be compared. Searching more lists usually raises recall and increases work; if every list is scanned and the original vectors are compared, the result can become exact, but the benefit of skipping data disappears.

IVF needs representative data to learn its regions. If the index is built before enough data exists, or new data is distributed very differently from the training data, the partitioning may fit poorly. The same idea has different parameter names: Faiss uses `nprobe`, while pgvector 0.8.7 uses `ivfflat.probes` for the number of lists to inspect. Increasing the probe count usually improves recall but also increases work and query time. The exact parameter name depends on the implementation.

## HNSW follows a graph from sparse to dense

A Hierarchical Navigable Small World (HNSW) index connects nearby vectors into a graph with multiple layers. The upper layers have fewer nodes and help move quickly across the space; lower layers are denser and help search near the query. A query starts at a node in an upper layer, moves toward a node closer to the query, then uses that node as the starting point in the next lower layer. The descent continues until the bottom layer; Figure 4-11 illustrates the sparse layers and this traversal path.

Each edge is a path to another candidate, not a claim that the other node is the answer. Search must limit how many nodes/candidates it expands to keep latency reasonable. If the path does not reach the true neighbor’s region before the search budget runs out, the result can miss it. Increasing the search budget can improve recall and latency rises. HNSW also stores graph edges; pgvector 0.8.7 notes that HNSW commonly uses more memory and build time than IVFFlat, while it can be built without training centroid lists.

The toy graph below is not the full HNSW algorithm. Suppose the search budget permits visiting only E, C, and A; it stops before expanding to B and D:

~~~mermaid
flowchart LR
  Q["Query q = (0, 0)"] -. "start" .-> E["E = (4, 0)"]
  E ==> C["C = (3, 0)"]
  C ==> A["A = (1, 0)"]
  A --- B["B = (0, 2)"]
  B --- D["D = (-1, 1), true neighbor"]
~~~

HNSW has implementation-specific nodes, parameters, and maintenance details; this figure only explains the idea of following edges with a finite budget. Deletion, updates, inserts, and index rebuilding depend on the implementation. Do not infer that every database manages this graph in the same way from a conceptual diagram.

## Quantization uses fewer bits by approximating numbers

If a d-dimensional vector is stored with 32-bit floating-point values, the coordinates alone take about 4d bytes, before IDs, graph edges, codebooks, or index overhead. At d=768, that is 3,072 bytes per vector. Quantization encodes the vector with fewer bits to reduce space and potentially keep more vectors in memory, at the cost of distances from the compressed code no longer being perfectly accurate.

| Encoding | Idea | Trade-off |
| --- | --- | --- |
| Scalar/half precision | Store each coordinate with fewer bits, such as 16 instead of 32 | Fewer bytes, but rounding can change the order of very close neighbors |
| Binary quantization | Replace each dimension with a bit according to a rule; compare with Hamming distance | Very compact, but loses much of each coordinate’s magnitude |
| Product quantization | Split a vector into small segments; replace each segment with a code for a codebook center | Short codes per vector, but requires learning/storing codebooks and approximates distances |

For example, if a 768-dimensional vector is split into 96 segments of 8 dimensions each and each segment uses an 8-bit code, the code takes about 96 bytes per vector instead of 3,072 bytes for the original 32-bit coordinates. This excludes codebooks, IDs, and index structures. A shorter code saves memory; it does not automatically preserve the exact order of every neighbor.

One way to reduce error is to retrieve more candidates using the compressed codes, then recalculate distances on the original vectors to rank them. Re-ranking corrects order within the retrieved set, but cannot recover a neighbor that never entered the candidate set. pgvector 0.8.7 includes binary quantization and re-ranking examples; Faiss describes scalar and product quantization. These are implementation choices, not a shared database format.

## Filters change how many results survive

A real query often combines metadata conditions: “find the five pages closest to the query in the billing category” or “within this tenant.” If an ANN index retrieves global candidates first and applies WHERE afterwards, many of the nearest candidates may belong to another category and be removed. The final result can contain fewer rows than LIMIT requested even though many eligible rows remain in the table.

The pgvector documentation gives an example with HNSW checking 40 candidates and a filter that keeps 10%: about 4 rows survive on average. This is an example using pgvector’s default parameter, not a rule for every index. Systems may support increasing the search budget, iterative scans, a separate index for selective values, or partitioning. When a filter is very selective, a B-tree can select a small set and exact search over that subset may be more suitable than ANN.

Test the real query with the real filter selectivity. If multiple tenants share one ANN index, candidates from another tenant can affect the amount of work and recall; tenant boundaries and partitions must fit the isolation requirement and the index’s filter behavior.

## A small graph shows how ANN can miss

Return to query q=(0,0). The true Euclidean distances are:

| ID | Coordinates | Distance to q |
| --- | --- | ---: |
| A | (1, 0) | 1.00 |
| D | (-1, 1) | 1.41 |
| B | (0, 2) | 2.00 |
| C | (3, 0) | 3.00 |
| E | (4, 0) | 4.00 |

The exact top-2 are A and D. In the toy graph, search starts at E, then visits C and A. If its budget stops there, the nearest candidates it saw are A and C; D is closer to the query than C but was never visited. ANN returns {A,C}, while exact search returns {A,D}.

Recall@k measures the share of exact results found in the ANN list:

~~~text
recall@2 = |{A, C} ∩ {A, D}| / 2
          = 1 / 2
          = 0.5
~~~

This score says ANN found one of the two true neighbors. It does not say that the two returned results are equally useful to a person; relevance still needs product evaluation. But recall gives a quantitative way to compare an index with the exact baseline while testing different search budgets.

## Measure quality and cost together

Do not choose an index just because its name is popular or one benchmark resembles your data. Compare exact search with each ANN configuration using representative queries and filters:

1. Compare the top-k sets to calculate recall@k; measure ranking too if ordering within top-k matters.
2. Measure p50/p95/p99 latency and throughput at real concurrency.
3. Record index memory, vector storage, build time, and insert/update/delete impact.
4. Repeat with different query groups, filter selectivity, and data distributions.
5. Increase IVF probes or the HNSW search budget to chart the recall–latency trade-off instead of reporting a single number.

Flat exact search fits small datasets or requirements that cannot tolerate misses. IVF is often a candidate when clustering can skip many vectors and the number of lists searched can be tuned. HNSW is often worth considering when query latency/recall matter and the extra memory and build cost are acceptable. Quantization fits when vector footprint is a limit, provided approximation error can be measured and candidates can be reranked. These are starting points for a benchmark, not fixed index-selection rules.

## Keep vectors tied to their rows and model

A vector is usually a derived representation; the original text is what the application needs to display or verify. When the text changes, an old embedding may no longer describe it. When the model changes, the same text may move to different coordinates. Store the model/version and dimension with the vector, then create a new vector/index set or keep two separate groups during a migration.

Do not combine a query vector from a new model with document vectors from an old model just because the data type accepts them. A database can check dimensions but does not know whether the vectors share a meaningful semantic coordinate space. For a major model change, the document vectors usually need to be rebuilt and the index updated under a plan before queries move to the new model.

## Check your understanding

- If a table has only a few hundred vectors and no nearest neighbor may be missed, where should you start? Exact search; it is simple and gives a baseline for later measurements.
- ANN returns {A,C}, while exact search returns {A,D}. What is recall@2? One half: only A appears in both top-2 sets.
- Why might WHERE category='billing' return fewer than LIMIT 5 even when many billing pages remain? ANN may retrieve candidates and apply the filter afterwards; candidates outside the category are removed.
- How can quantization save memory while keeping a useful ranking? Retrieve candidates with compressed codes, then recompute distances on original vectors; this cannot recover candidates already missed.
- Does the vector with the smallest distance have to be the most correct result? No. It is near under a metric in a model-created space; the application still needs to evaluate the content and relevance.
- Why should query and document vectors use the same model/version? Each model creates its own coordinate space; equal dimensions do not guarantee comparable coordinates.

---

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, PDF pp.171–173: semantic embeddings, cosine/Euclidean distance, the distinction from vectorized processing, exact vector search, IVF, HNSW, and Figure 4-11. Deeper implementation details are outside the book’s scope.
- [pgvector v0.8.7 README](https://github.com/pgvector/pgvector/blob/v0.8.7/README.md): exact/ANN behavior, HNSW/IVFFlat parameters, filtering, quantization, and recall checks.
- [Faiss indexes](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes): flat search, IVF, scalar quantization, and product quantization.
- [Faiss index selection guidelines](https://github.com/facebookresearch/faiss/wiki/Guidelines-to-choose-an-index): choosing based on exactness, memory, recall, and search budget.

---

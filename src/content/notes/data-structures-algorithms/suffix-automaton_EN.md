---
title: "Suffix automata: group substrings by ending positions"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/suffix-automaton"
series: "Advanced DSA"
seriesOrder: 33
tags: ["string", "suffix-automaton", "substring", "endpos"]
description: "Understand endpos classes, suffix links, cloning, distinct substring counts, and occurrence propagation."
draft: false
updated: 2026-10-29
---

The string ab has three distinct nonempty substrings: a,b,ab. A length-n string can have Θ(n²) substrings, yet we want membership queries or counts without storing each one. A suffix automaton groups substrings sharing the same ending-position set into a much smaller graph.

This lesson assumes automata, suffixes, and labeled edges. We focus on state meaning: memorizing clone instructions without understanding the class being split makes implementation errors hard to repair.

## Different strings can share an ending-position set

In ab, both b and ab end only at index 1. They can share state endpos={1}. A ends at 0 and belongs elsewhere. A state therefore represents an equivalence class, not necessarily one substring.

Starting at the root, follow a string's symbols; an existing path proves substring membership. To recognize **suffixes**, additionally mark suffix-terminal states. Reaching a state tests a substring without requiring that state to be terminal. Do not confuse these queries or treat SAM as a different spelling of suffix tree.

State v stores len[v], its class's maximum string length. link[v] identifies the longest suffix in a different class. Every length from len[link[v]]+1 through len[v] has exactly one string in the class, nested suffixes of its longest representative. Thus the distinct nonempty substring count is

`Σ_{v≠root}(len[v]−len[link[v]])`.

For ab, a's state contributes length 1, and the b/ab state contributes lengths 1..2: total 1+2=3. Classes are disjoint and each class has one string per length, so no duplicates arise without enumeration.

```note-visualization
{"id":"sam-substring-count","preset":"normal"}
```

## Extension updates every suffix just lengthened

Initially root has len=0,link=−1; last represents the entire processed prefix. Appending c creates cur with len=len[last]+1. Walk suffix links from last; wherever p lacks a c edge, add p —c→ cur. Those suffixes have gained a new extension.

At the first p already having c→q, there are three cases:

1. No such p before −1: link[cur]=root.
2. len[p]+1=len[q]: q has the appropriate length, so link[cur]=q.
3. len[p]+1<len[q]: the new route reaches q at a shorter length than its maximum, requiring a clone to split the class.

Copy q's transitions and suffix link to clone, but set len[clone]=len[p]+1. Redirect c edges from suffix ancestors still targeting q toward clone; set link[q]=link[cur]=clone. Finally last=cur. A transition map copy must be independent if later edits occur; assigning the same mutable map to both states breaks the split.

```note-visualization
{"id":"sam-extend","preset":"normal"}
```

## Why cloning matters: abb

After ab, b and ab share endpos={1} in q with len=2. Appending another b creates cur for abb. The ab state lacks b, so add an edge to cur. At root, b already leads to q, but len[root]+1=1<len[q]=2.

Now b ends at {1,2}, whereas ab still ends only at {1}. They no longer belong together. Clone with len=1 represents b; q retains ab. Root's b edge targets clone, and q and cur link to clone. Clone inherits q's continuation routes but does **not** create a new text ending position itself.

Cloning is therefore not merely a memory optimization. Omitting it breaks endpos classes and len/link intervals, hence counts and queries. Each appended symbol creates at most one cur and one clone, giving O(n) states. The standard 2n−1 bound applies for n≥2; n=1 has root plus one state, or 2, and the empty string has only root.

## Occurrence counts propagate along suffix links

Initialize each new cur with count 1 because it records one new ending position; initialize clones with 0. Process states in decreasing len, adding count[v] to count[link[v]]. Every ending of a longer string is also an ending of its suffix, so propagation recovers endpos counts.

After reading pattern p from root, the reached state's count is p's occurrence count even if p is not the longest class member. In abb, b has count 2 and ab count 1. Decreasing-length order matters: arbitrary creation order can pass incomplete counts to ancestors. Empty patterns have n+1 boundaries and need their own convention; do not mechanically return count[root].

## Find the first occurrence position

`count` gives the number of occurrences but not their positions. Store one additional `firstpos` value per state to find a pattern's earliest starting position without storing every `endpos` set:

- When creating `cur` while reading symbol index `i`, set `firstpos[cur]=i`.
- When cloning q, copy `firstpos[clone]=firstpos[q]`. A clone does not add another text-ending position.
- Follow pattern P from the root through transitions. If it reaches state v, its earliest starting position is `firstpos[v]-|P|+1`.

For `S=abb` with zero-based positions:

| Pattern P | Reached state | `firstpos` (ending index) | Starting position |
| --- | --- | ---: | ---: |
| `b` | clone (`len=1`) | 1 | 1 |
| `ab` | q (`len=2`) | 1 | 0 |
| `bb` | state (`len=3`) | 2 | 1 |

`b` also occurs at index 2, but `firstpos` returns its earliest occurrence at index 1. Use the length of P in the formula, not `len[v]`, because one state can represent several lengths. To list every position, build reverse suffix-link edges. Starting at v, the state reached by P, traverse its descendants and output `firstpos[x]-|P|+1` for each non-clone state. Skip clones because they copy a position already represented by an ordinary state. After building the reverse tree in O(n), a query takes O(|P|+k), where k is the number of positions returned. This is different from `count`: a number does not contain the list of positions.

## Scan the second string for the longest common substring

The longest common substring is a contiguous segment shared by both strings. Build a SAM for `abb`, then scan `bba`. Keep two values at each step: `v`, the current state, and `l`, the number of matched symbols. Keeping only `v` is not enough because one state can represent several lengths.

After building the SAM for `abb`, the edges needed here are: from the root, `b` reaches a clone with `len=1`; from that clone, `b` reaches a state with `len=3`; and from the root, `a` reaches a state with `len=1`. The `len=3` state's suffix link points to the clone, whose suffix link points to the root. The `len=3` state represents both `bb` and `abb`, because its length interval is `len[link]+1..len`, or 2..3. When we have just matched `bb`, the current `l=2` is shorter than the state's `len`.

| Symbol just read | What happens | State after the step | Matched length `l` | Best so far |
| --- | --- | --- | ---: | --- |
| `b` | The root has a `b` edge | clone (`len=1`) | 1 | `b`, length 1 |
| `b` | The clone has a `b` edge | state (`len=3`) | 2 | `bb`, length 2 |
| `a` | The current state has no `a` edge; follow links to the clone and root, then take the `a` edge | state for `a` | 1 | `bb`, length 2 |

At the last step, `a` cannot extend `bb` in the source string `abb`. We try the longest suffix that may still extend: follow the link from the `len=3` state to the clone and set `l=1`. The clone also has no `a` edge, so follow its link to the root and set `l=0`. The root has an `a` edge, so a new match starts with length 1. The best result over the whole scan remains `bb`, of length 2.

Why do repeated suffix-link fallbacks not make the scan O(m²)? When `v` is the root, `l=0`; at any other state, `l` lies in `len[link[v]]+1..len[v]`. Each new symbol increases `l` by at most one. Each link traversal resets `l` to the parent state's `len`, decreasing it by at least one. Since `l` never goes below zero, total decreases across the scan cannot exceed total increases, at most m. With O(1) transition lookup, scanning a second string of length m takes O(m); including SAM construction gives O(n+m) under the stated alphabet and transition assumptions.

To recover the substring itself, save the end position whenever a new `best` is reached. Its start in the second string is `bestEnd-best+1`, and its length is `best`. If the strings share no symbol, `best=0` and the answer is the empty string.

## Queries and their cost assumptions

A length-m pattern needs O(m) transitions when each edge lookup is O(1). The LCS scan above uses the same transition operation; with a slower transition structure, include its lookup cost in the time bound.

There are O(n) states/edges. Standard construction is linear for a fixed alphabet and appropriate transition operations. Merely creating at most two states per character does not bound every map-copy or edge-search implementation. Small transition arrays give stable constants but cost alphabet-sized storage per state; sparse maps suit larger alphabets with real lookup/memory costs and implementation-dependent average bounds.

For UTF-8, choose bytes or runes before construction: n, len, and endpos positions use that symbol unit. A byte SAM is valid for byte queries but does not automatically count displayed characters.

## Try these

1. What do ab's two nonroot states contribute to the substring count?
2. Why must b and ab split when a b is appended? What initial count does clone receive?
3. Why cannot two classes count the same substring in len−len[link]?
4. Keep the source string `abb` but scan `baab`. What is the longest common substring, and where does a suffix link let the scan continue?
5. For `S=abb`, where does the earliest occurrence of `b` start? If you need both positions of `b`, why must you skip clone states when outputting?

**Answers:** (1) 1 and 2, totaling a,b,ab. (2) B has endpos {1,2}, ab only {1}; clone starts at 0, the new cur at 1, and propagation produces correct totals. (3) A substring has one ending-position set and therefore one class; each length in that class identifies one suffix. Both facts are needed to prove no double counting. (4) The answer is `ab`, length 2. The first `b` reaches the clone; the next `a` cannot continue there, so follow the suffix link to the root and restart with its `a` edge. The final two symbols `ab` follow transitions, bringing the match length to 2. (5) `b` starts at index 1; its two occurrences start at 1 and 2. The clone copies q's `firstpos`, so it could repeat a position already recorded by an ordinary state. Traverse the reverse suffix-link tree but output only non-clone states.

## References

The `endpos` model, construction and cloning, occurrence counting, and longest-common-substring scan were checked against [*Algorithms: translations and community additions*, §13.2 “Suffix Automaton,” pp. 235–254](https://algmyr.se/upload/e-maxx.pdf) and [CP-Algorithms — Suffix Automaton](https://cp-algorithms.com/string/suffix-automaton.html). The [VNOI Suffix Automaton article](https://wiki.vnoi.info/algo/string/suffix-automaton) labels itself unfinished; its [Markdown source in the VNOI repository](https://github.com/VNOI-Admin/vnoi_wiki/blob/a5c147541a4f5b6b7164203662e489f71d0fb504/algo/string/suffix-automaton.md) only introduces the state graph and terminal states that accept suffixes, then points readers to CP-Algorithms. The note's terminal-state distinction is checked against VNOI; construction, cloning, and applications rely on the two fuller references.

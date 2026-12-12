---
title: "Three classic DP patterns: LIS, knapsack, and edit distance"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/dp-classics"
series: "Advanced DSA"
seriesOrder: 4
tags: ["dynamic-programming", "lis", "knapsack", "edit-distance"]
description: "Three different state definitions and how to avoid table-update errors."
draft: false
updated: 2026-10-28
---

These three problems ask different questions: where an increasing subsequence ends, what value fits a capacity, and how many operations transform two string prefixes. All use DP, but their states and update orders follow their own constraints. Read [Dynamic programming](/en/notes/data-structures-algorithms/dynamic-programming/) first if defining a table cell in words is unfamiliar.

## LIS: what matters about the final element?

A subsequence preserves index order without requiring adjacent elements. Let `dp[i]` be the longest strictly increasing subsequence ending **exactly at** `i`. If its preceding element is `j`, then `j<i` and `a[j]<a[i]`. Take `1+max(dp[j])` over valid `j`, or 1 for `a[i]` alone. The answer is `max dp[i]`, not necessarily the final cell; empty input has LIS length 0.

Explicitly, when there is no valid predecessor, take the maximum of the empty set as 0:

`dp[i] = 1 + max({dp[j] | 0≤j<i, a[j]<a[i]} ∪ {0})`.

Every increasing subsequence ending at `i` either contains only `a[i]` or has a penultimate element `a[j]` satisfying both conditions. Considering every such j gives the best answer. This is also an induction argument: when computing cell i, every sequence that can extend into it has already been solved at a smaller index.

For `[3,1,2,2,4]`, the table is `[1,1,2,2,3]`. The two 2s cannot extend one another under `<`; one solution is `[1,2,4]`. Each cell examines at most `i` predecessors, giving `O(n²)` time and `O(n)` memory. For nondecreasing subsequences, use `<=`; the example's answer becomes 4 with `[1,2,2,4]`.

The `O(n log n)` approach instead keeps `tails[len-1]`: the smallest possible ending value of an increasing subsequence of length `len` in the processed prefix. After each prefix, `tails` stores that minimum for every length; it need not itself be a subsequence of the input. For `x`, lower-bound the first position `>=x`, replacing it or appending if none exists. A smaller tail loses no continuation: anything that extends the old tail can extend the smaller one. The `tails` values are strictly increasing, permitting binary search.

For `[3,1,2,2,4]`, the states after each element are `[3]`, `[1]`, `[1,2]`, `[1,2]`, `[1,2,4]`. The second 2 finds the existing 2's position because lower bound means `>=x`; replacing it with an equal value does not grow the length. To recover a subsequence, retain the index represented by each tail and the predecessor index when accepting each element.

Input `[2,3,4,1]` ends with `tails=[1,3,4]`. This is not a subsequence of the input because 1 occurs after 3 and 4. Cells may represent different subsequences; only the table length is the answer. To recover an actual subsequence, retain ending indices by length and a predecessor index per element. For the nondecreasing variant, find the first value **greater than** `x` rather than `>=x`, allowing equal values to extend the sequence.

```note-visualization
{"id":"lis-dp","preset":"normal"}
```

## 0/1 knapsack: one round represents one item

Item `i` has nonnegative integer weight `w_i`, value `v_i`, and integer capacity `W>=0`. Each item may be taken at most once without exceeding capacity. `dp[i][c]` is the greatest value using the first `i` items with capacity at most `c`. Either skip the item or take it once if it fits:

`dp[i][c] = max(dp[i-1][c], dp[i-1][c-w_i]+v_i)`.

When choosing no items is permitted, row 0 is zero for every `c`. The recurrence covers both disjoint decisions about the current item. If the requirement is **exact** weight, initialize unreachable weights as infeasible rather than setting every cell to zero as in the at-most-capacity problem.

There are `n(W+1)` cells: `O(n(W+1))` time and memory, usually written `O(nW)` for `W>=1`. This is pseudo-polynomial: encoding `W` takes `O(log(W+1))` bits (at least one bit), so linear dependence on its numeric value is not polynomial in input encoding length.

Compressing to `dp[c]` requires descending `c`. With one item `(w,v)=(2,3)` and `W=4`, ascending iteration sets `dp[2]=3` and then uses that newly updated cell to set `dp[4]=6`, as though two copies existed. Descending iteration computes `dp[4]` from the preceding round's `dp[2]`, obtaining only 3. In unbounded knapsack, repeated use is intentional, so ascending iteration fits that model.

For at-most capacity, allowing the empty selection and starting from zero, the compressed loop is:

```text
dp[0..W] = 0
for each item (w, v):
    for c = W down to w:
        dp[c] = max(dp[c], dp[c - w] + v)
```

After each item, `dp[c]` remains the best value using items seen so far. Descending order keeps the right-hand side in the state before this item. For **exact** weight, initialize `dp[0]=0` and all other cells as unreachable `−∞`; add a value only to a reachable state. With `w=0`, each 0/1 item is still processed once per c; in an unbounded variant, a zero-weight positive-value item makes the optimum unbounded.

Zero-weight items need care: 0/1 allows adding the value only once per item; unbounded use with positive value makes the optimum unbounded. Identify the variant before reusing an update loop.

```note-visualization
{"id":"knapsack-dp","preset":"normal"}
```

## Edit distance: the final operation on two prefixes

`dp[i][j]` is the fewest operations transforming the first `i` characters of A into the first `j` of B. Insertion, deletion, and substitution each cost 1. An empty target requires deleting everything, so `dp[i][0]=i`; an empty source requires inserting everything, so `dp[0][j]=j`.

If final characters match, retain them and use `dp[i-1][j-1]`. Otherwise the final operation deletes A's character using `dp[i-1][j]`, inserts B's using `dp[i][j-1]`, or substitutes using `dp[i-1][j-1]`; add 1 to the minimum. For `cat→cut`, retain `c`, replace `a` with `u`, and retain `t`, giving distance 1. It cannot be 0 because the strings differ.

With 1-based prefix lengths, the recurrence is:

`dp[i][j] = dp[i−1][j−1]` if `A[i−1]=B[j−1]`; otherwise `1+min(dp[i−1][j], dp[i][j−1], dp[i−1][j−1])`.

The three cells represent deleting A's last character, inserting B's last character, or replacing A's last character with B's. This is unit-cost Levenshtein distance. With operation-specific costs, replace 1 with the corresponding cost; if adjacent transpositions are allowed, this recurrence alone does not cover every edit-distance definition, so specify and add the needed state/transition.

| A / B | empty | c | u | t |
| --- | ---: | ---: | ---: | ---: |
| empty | 0 | 1 | 2 | 3 |
| c | 1 | 0 | 1 | 2 |
| a | 2 | 1 | 1 | 2 |
| t | 3 | 2 | 2 | 1 |

Each cell uses the cell above, left, and diagonally above-left, so evaluate rows/columns in increasing order. Time is `O(mn)`, memory `O(mn)`; retaining two rows when only distance is needed uses `O(min(m,n))` by choosing the shorter dimension for a row. Retain enough decisions/table data to output the operation sequence.

For Vietnamese text, define “character”: UTF-8 bytes, runes, and graphemes yield different problems. Byte edits do not correspond to editing one displayed character. Choose the unit and normalize according to the contract before constructing the table.

```note-visualization
{"id":"edit-distance","preset":"normal"}
```

**Check yourself:** What are the strict LIS and nondecreasing lengths for `[3,1,2,2,4]`? When may one weight-2, value-3 item produce value 6 at `W=4`? What does the final `cat→cut` cell establish?

**Explanations:** The lengths are 3 and 4; only the nondecreasing variant joins both 2s. Value 6 is valid with two copies, but an error for one 0/1 item; iteration direction determines reuse within the current round. The final cell is 1 because the recurrence covers all final operations on the complete strings, and a concrete substitution attains that value.

## References

[MIT 6.006, Lecture 16: Dynamic Programming Subproblems](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/28461a74f81101874a13d9679a40584d_MIT6_006S20_lec16.pdf), LIS section, derives the endpoint state and `O(n²)` cost. [MIT 6.006, Lecture 21: Edit Distance and Knapsack](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/3484e876d81aba07911a1109f5b5e81e_MIT6_006F11_lec21.pdf), develops last-operation and capacity states with their evaluation order. [MIT 6.006, Recitation 19: 0/1 Knapsack](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/7232b0ff982f501556118a8552654762_MIT6_006S20_r19.pdf), explains why `O(nW)` is pseudo-polynomial. The `tails` method and one-row update are implementation optimizations derived from the invariants and dependencies above.

---
title: "Combinatorics and inclusion–exclusion: counting without enumeration"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/combinatorics-inclusion-exclusion"
series: "Math for Algorithms"
seriesOrder: 7
tags: ["combinatorics", "permutation", "combination", "inclusion-exclusion"]
description: "Derive ordered and unordered counts, then correct overlapping counts with alternating intersections."
draft: false
updated: 2026-10-28
---

Five people supply twenty ways to choose a leader and deputy, but only ten ways to choose an equal-role pair. Before choosing a formula, decide whether changing order creates a different outcome.

Combinatorics avoids enumerating millions of configurations, but formulas depend on the model. We move from ordered to unordered choices, then handle objects counted repeatedly.

## Add disjoint branches, multiply sequential choices

Add counts when choosing between disjoint alternatives. For two stages with exactly b continuations for every first-stage choice, multiply the first count by b. If continuation counts vary, add the respective counts instead.

Two distinct offices among five people give five choices then four, or twenty. The stages depend on not reusing a person, yet multiplication holds because every first choice has four continuations. The counting product rule does not require probabilistic independence.

## Why divide combinations by k!?

There are n! orders of n distinct objects. Ordered selections of k without repetition give `n!/(n−k)!`. Ignoring order makes each k-object group occur k! times, so

`C(n,k)=n!/(k!(n−k)!)`.

For two of five, (An,Bình) and (Bình,An) represent one group, giving twenty divided by two equals ten. Distinct offices instead make them genuinely different; division would lose outcomes.

```note-visualization
{"id":"permutations-count","preset":"normal"}
```

```note-visualization
{"id":"combinations-count","preset":"normal"}
```

With repeated types, define distinguishability too. Temporarily labeling A₁,A₂ in AAB gives six orders; dropping labels counts each value sequence twice, leaving AAB,ABA,BAA. Groups of sizes a₁,…,a_t generalize to `n!/(a₁!...a_t!)` distinct sequences.

Repeated/nonrepeated choices, distinguishable/indistinguishable objects, and labeled/unlabeled boxes are different models. For m distinct types and k selections, four common cases are:

| Is order counted? | Is repetition allowed? | Number of outcomes |
| --- | --- | --- |
| Yes | No | `m!/(m−k)!`, for k≤m |
| No | No | `C(m,k)`, for k≤m |
| Yes | Yes | `m^k` |
| No | Yes | `C(m+k−1,k)` |

The last row counts an unordered group of k items from m types, where items of the same type are indistinguishable. Let `x_i` be the count chosen from type i; we need nonnegative integer solutions to `x₁+...+x_m=k`. Write k stars and insert m−1 bars to split them into m groups. There are `k+m−1` positions, and choosing k for the stars gives `C(k+m−1,k)` outcomes. With three types and two items, the six groups are AA, AB, AC, BB, BC, CC. If every type must appear, set `y_i=x_i−1`; for k≥m the answer becomes `C(k−1,m−1)`, and it is zero for k<m.

To check a counting formula, list a tiny case and ask whether the formula identifies exactly the outcomes considered equivalent.

## Inclusion–exclusion repairs each object's multiplicity

In 1..100, fifty integers are divisible by two and thirty-three by three. Their sum eighty-three counts multiples of six twice; subtract sixteen to get sixty-seven divisible by at least one.

This is `|A∪B|=|A|+|B|−|A∩B|`. For k sets, add single sets, subtract pair intersections, add triple intersections, and continue:

`|∪A_i|=Σ_{∅≠S⊆[k]}(−1)^(|S|+1)|∩_{i∈S}A_i|`.

An element in exactly t sets receives coefficient `C(t,1)−C(t,2)+...=1` by (1−1)^t, so it is counted once regardless of overlap. This explains alternating signs instead of memorizing separate patterns.

```note-visualization
{"id":"inclusion-exclusion","preset":"normal"}
```

For divisibility sets “multiple of d_i,” their intersection contains multiples of `lcm(d_i)`, so it has `⌊N/lcm(d_i)⌋` members in 1..N. Distinct primes have product as their lcm, but four and six have lcm twelve rather than twenty-four.

Count the numbers in 1..30 divisible by none of 2, 3, or 5. Start with all 30, then correct the multiplicities by subset size:

`30−⌊30/2⌋−⌊30/3⌋−⌊30/5⌋+⌊30/6⌋+⌊30/10⌋+⌊30/15⌋−⌊30/30⌋=8`.

The survivors are 1,7,11,13,17,19,23,29. Each pair of primes intersects in multiples of their product; all three sets intersect at multiples of 30. This count is also `φ(30)`, linking subset counting to Euler's function.

With k conditions there are `2^k−1` nonempty intersections. Recomputing each product or lcm from scratch costs O(k·2^k), so direct enumeration suits small k or cases with structure to group intersections. If the conditions are divisibility by distinct primes, their product gives the lcm. Before `product *= p`, check `product > N/p`; if true, that intersection has no multiples in 1..N, and it can be skipped without overflowing.

## When a closed form is inconvenient, divide into two cases

To count C(n,k), consider the last element: selecting it leaves C(n−1,k−1); excluding it leaves C(n−1,k). Disjoint exhaustive cases give

`C(n,k)=C(n−1,k−1)+C(n−1,k)`.

Initialize C(n,0)=1 and C(n,k)=0 for k>n. DP through n,k costs O(nk); one row takes O(k) space if updated from larger k downward to avoid reusing this row's newly written values. Only addition is needed, so composite moduli work without factorial inverses, although sums may overflow before reduction.

The n=4 row is 1,4,6,4,1; n=5,k=2 becomes 4+6=10. This recounts five-choose-two through case splitting rather than factorial division.

## Try before reading

1. How many four-bit strings have at least one one?
2. Count 1..60 divisible by neither two nor three.
3. How many distinct arrangements does AABB have?
4. Choose four items from three types, ignoring order and allowing repetition, but require every type to appear. How many outcomes?

**Answers:** (1) Of 2⁴ strings, exclude only 0000, leaving fifteen; complement counting avoids separate one-count cases. (2) `60−30−20+10=20`, with multiples of six in the intersection. (3) `4!/(2!2!)=6`; swapping within either identical group creates no new sequence. Individually labeled objects would change the answer. (4) Let `x₁,x₂,x₃≥1`; after giving one item to each type, one item remains to distribute. Stars and two bars give `C(3,2)=3` outcomes.

## Continue reading

[MIT 6.042J — Mathematics for Computer Science](https://ocw.mit.edu/courses/6-042j-mathematics-for-computer-science-fall-2010/93cad640cf3ed0b23ef70688f452d4d5_MIT6_042JF10_notes.pdf), §§11.3, 11.6, 11.8 and 12.6.3, develops product rules, multinomial coefficients, inclusion–exclusion, and repeated selection. [VNOI — inclusion–exclusion](https://wiki.vnoi.info/algo/algebra/pie) has further counting applications; [VNOI — bitwise operators](https://wiki.vnoi.info/algo/basic/bitwise-operators) demonstrates subset enumeration and coprime counting. [Modular combinations, Lucas, and Wilson](/en/notes/data-structures-algorithms/binomial-lucas-wilson/) explains when factorial division fails modulo a number; [probability](/en/notes/data-structures-algorithms/probability-for-algorithms/) uses counts in equally likely distributions.

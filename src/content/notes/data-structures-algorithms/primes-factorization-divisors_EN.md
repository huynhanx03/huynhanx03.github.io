---
title: "Primes, factorization, and divisors"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/primes-factorization-divisors"
series: "Math for Algorithms"
seriesOrder: 2
tags: ["number-theory", "sieve", "primality", "factorization", "divisors"]
description: "Choose between sieving and factoring, then derive divisor counts and sums from prime exponents."
draft: false
updated: 2026-10-28
---

To count the divisors of 360, we could test 360 numbers. Writing `360=2³·3²·5` instead turns the problem into choosing three exponents: 0..3 for 2, 0..2 for 3, and 0..1 for 5. Factorization lets us count before generating any divisors.

The first step depends on the data: one large-number query and millions of bounded queries call for different preparation. This lesson connects sieving, factorization, and divisor formulas, assuming integer remainders and gcd are familiar.

## Detect a composite through a small factor

A prime is an integer p>1 with only positive divisors 1 and p. If n>1 is composite, n=ab with 1<a≤b, so a≤√n. If no divisor exists from 2 through √n, n is prime; there is no need to test through n−1. One is not prime; zero and negative numbers are outside this definition.

To factor n, try d=2,3,... and divide repeatedly whenever possible to count its exponent. Test d²≤n using the **remaining** n. Once the loop ends, any remainder greater than 1 is prime: a composite remainder would have an unremoved factor at most its square root, contradicting termination.

For 756, divide by 2 twice to get 189, then by 3 three times to get 7. The prime remainder gives `756=2²·3³·7`. There is no need to continue through the original square root.

```note-visualization
{"id":"trial-factorization","preset":"normal"}
```

Trial division takes O(√n) tests in the worst case. Write `d<=n/d` instead of d*d<=n to avoid product overflow. This works for moderate values, but the square root of a large 64-bit number can still be billions; testing only to the square root is not fast enough for every bound.

## Many queries: eliminate multiples together

The sieve of Eratosthenes prepares all primes through N. Mark 0 and 1 nonprime; each still-unmarked p is prime, and its multiples are crossed out starting at p². Earlier multiples kp with 2≤k<p already have a smaller prime factor and were handled before p.

```note-visualization
{"id":"eratosthenes","preset":"normal"}
```

Through 30, the survivors are `2,3,5,7,11,13,17,19,23,29`. Start marking only for p²≤N, since every composite has a factor at most its square root. An array sieve uses O(N) memory and O(N log log N) time; the total marking work is analyzed through reciprocals of primes, not N complete passes for every p. Handle N<2 before accessing prime[1].

For factorization queries x≤N, store the smallest prime factor spf[x]. Read p=spf[x], divide out all copies, and repeat on the remainder. For 756, the table supplies 2,3,7 instead of searching for each divisor.

Record the smallest prime factor the first time a composite is crossed out. Since p is processed in increasing order, the first value written in a cell is its smallest prime factor:

```text
SPFSieve(N):
    spf[0..N] ← 0
    for p from 2 to N:
        if spf[p] = 0:
            spf[p] ← p
            if p ≤ N/p:
                for x = p·p; x ≤ N; x ← x+p:
                    if spf[x] = 0: spf[x] ← p
    return spf
```

Then, while `x>1`, set `p=spf[x]`, count how many times x is divisible by p, and continue with the quotient. The table uses O(N) cells; the sieve still takes O(N log log N), while each factorization query needs at most O(log x) divisions.

```note-visualization
{"id":"spf-factorization","preset":"normal"}
```

After suitable preprocessing, query work is proportional to the prime factors with multiplicity, at most O(log x) divisions. The tradeoff is a table covering all N. One huge number does not make allocating an array through that number sensible.

## Large numbers: testing primality differs from finding a factor

Miller–Rabin is stronger than the simple Fermat test. For odd n, write `n−1=d·2^s` with odd d. For each base a, compute `a^d, a^(2d), ..., a^(2^s d)` modulo n. If n is prime and a is nonzero modulo n, the sequence starts at 1 or must reach n−1 before ending at 1. If it does not, a is a witness proving n composite. Passing one round only makes n a probable prime for that base.

```text
MillerRabin(n, bases):
    if n < 2: return COMPOSITE
    for p in [2,3,5,7,11,13,17,19,23,29,31,37]:
        if n = p: return PRIME
        if n is divisible by p: return COMPOSITE
    # At this point n is odd and greater than 37.
    # bases are random choices in [2,n−2] or a proven deterministic set.
    write n−1 = d·2^s with d odd
    tested ← 0
    for each base a:
        a ← a mod n
        if a < 2 or a > n−2: continue
        tested ← tested+1
        if gcd(a,n) > 1: return COMPOSITE
        x ← powmod(a,d,n)
        if x = 1 or x = n−1: continue to next base
        passed ← false
        repeat s−1 times:
            x ← x·x mod n
            if x = n−1: passed ← true; break
            if x = 1: return COMPOSITE
        if not passed: return COMPOSITE
    if tested = 0: return INCONCLUSIVE
    return PROBABLE_PRIME
```

For example, 341 fools Fermat with base 2 because `2^340≡1 (mod 341)`, but `340=85·4`: Miller–Rabin starts at `2^85≡32`, then squares to 1 without ever reaching 340. Thus base 2 is a witness and 341 is composite. With k independent random bases, a composite's chance of passing falls exponentially; the conservative bound in [MIT's notes](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/resources/mit18_781s12_lec6/) is `(3/4)^k` under its base-selection procedure. To return PRIME across the full 64-bit range rather than PROBABLE_PRIME, use a base set proved for that exact range and overflow-safe modular multiplication.

```note-visualization
{"id":"miller-rabin","preset":"normal"}
```

Pollard–Rho has a different job: find a nontrivial factor. If two sequence values collide modulo a factor p of n but not modulo n, their difference is divisible by p; a gcd with n can expose p. Floyd's version keeps one pointer moving once and another twice:

```text
PollardRho(n):
    if n is even: return 2
    repeat:
        choose random c in [1,n−1] and x in [0,n−1]
        y ← x; d ← 1
        while d = 1:
            x ← (x²+c) mod n
            y ← (y²+c) mod n
            y ← (y²+c) mod n
            d ← gcd(|x−y|, n)
        if d < n: return d
        # d=n: this cycle did not split a factor; try another seed.
```

For `n=91=7·13`, with `c=1` and `x=y=2`, one round gives x=5 and y=26, so `gcd(|5−26|,91)=7`. When d=1 there is no useful collision yet; d=n means both values collide modulo all of n, so restart. After finding d, test primality and factor d and n/d recursively. Under the random-mapping assumption, [Pollard](https://pages.cs.wisc.edu/~cs812-1/pollardrho.pdf) analyzes expected work proportional to the square root of the smallest prime factor; an individual run has no guaranteed runtime.

```note-visualization
{"id":"pollard-rho","preset":"normal"}
```

The pseudocode assumes exact modular multiplication. For `uint64`, Miller–Rabin and Pollard–Rho need safe `mulmod`; `x²+c` and the absolute difference `|x−y|` must also avoid overflow or underflow. Do not choose bases or multiplication methods from an algorithm name alone. For moderate data, sieving or trial division is easier to control; large ranges need implementations checked against their arithmetic limits.

## From factors to divisor counts and sums

Every n>1 has a unique factorization `n=∏p_i^a_i`. A divisor chooses each exponent b_i from 0..a_i independently. Unique factorization ensures different choices produce different divisors, so `d(n)=∏(a_i+1)`.

The divisor sum is `σ(n)=∏(1+p_i+...+p_i^a_i)`: expanding the product chooses exactly one term per prime, hence exactly one divisor. For 360, the count is 4·3·2=24 and the sum is `(1+2+4+8)(1+3+9)(1+5)=15·13·6=1170`.

```note-visualization
{"id":"divisor-count-sum","preset":"normal"}
```

For n=1, the empty product is 1: its sole divisor and divisor sum are both 1. Intermediate sums/products can overflow even when n fits the type. Use big integers or the required modulus. The geometric-series expression `(p^(a+1)−1)/(p−1)` requires a valid inverse when used modulo another number; summing powers avoids assuming modular division works.

## When the divisor list is actually required

Generate all exponent tuples b_i and their products. This takes at least Ω(d(n)) time because that many values must be output. Alternatively, test d through √n and add both d and n/d when divisible. Add the square-root pair only once for a perfect square. Sorted output needs additional organization or sorting; generating every divisor does not imply generating them in order.

## Try these

1. Factor 756 and compute its divisor count and sum.
2. Why may marking for prime 5 start at 25?
3. Can an algorithm explicitly output 10,000 divisors in less work than its output size?
4. Why does 341 pass Fermat with base 2 but fail Miller–Rabin? Which factor does the Pollard–Rho trace find for 91?

**Answers:** (1) `756=2²·3³·7`, with 3·4·2=24 divisors and sum `(1+2+4)(1+3+9+27)(1+7)=7·40·8=2240`. (2) The multiples 10,15,20 already have smaller prime factors 2 or 3. (3) No; one can avoid enumeration only when computing a property such as the count. (4) `2^340≡1`, but Miller–Rabin sees `2^85≡32` and then 1 without reaching 340; for 91, gcd(21,91)=7.

## Further reading

[MIT 18.781 — Euclidean Algorithm, Primes](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/resources/mit18_781s12_lec2/) provides the integer background. [Lecture 6 — Primality, Factoring, RSA, Hensel’s Lemma](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/resources/mit18_781s12_lec6/) covers Miller–Rabin and its error bound; [J. M. Pollard, A Monte Carlo Method for Factorization (1975)](https://pages.cs.wisc.edu/~cs812-1/pollardrho.pdf) analyzes polynomial iteration, gcd extraction and the random-mapping assumption. Divisor counts and sums return in [arithmetic functions](/en/notes/data-structures-algorithms/arithmetic-functions/).

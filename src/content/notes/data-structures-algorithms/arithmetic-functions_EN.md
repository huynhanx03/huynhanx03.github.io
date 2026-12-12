---
title: "Algorithmic number theory IV: Euler phi, Möbius, and multiplicative functions"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/arithmetic-functions"
series: "Math for Algorithms"
seriesOrder: 4
tags: ["number-theory", "euler-phi", "mobius", "multiplicative-function"]
description: "Use prime-factor structure to count coprime integers and invert sums over divisors."
draft: false
updated: 2026-10-28
---

Among integers one through twelve, which share no divisor with twelve except one? They are `1,5,7,11`: four integers. For large n or many queries, prime structure can replace a separate gcd computation for every candidate. Euler's phi counts them; Möbius goes further by undoing sums counted through common divisors.

This article assumes factorization and basic inclusion–exclusion. Those ideas explain the formulas rather than leaving φ and μ as tables to memorize.

## Multiplicativity uses independent prime factors

An arithmetic function assigns a value to each positive integer. f is multiplicative if `f(ab)=f(a)f(b)` when gcd(a,b)=1, conventionally with f(1)=1. Coprime factors share no primes, so values on prime powers determine f(n).

The gcd condition matters. The divisor-count function d has d(2)=2, but d(4)=3 rather than d(2)d(2)=4. Shared prime two means exponents must be combined first. Divisor count d and divisor sum σ are multiplicative, without being completely multiplicative for every pair. A **completely multiplicative** function requires `f(ab)=f(a)f(b)` for all a,b, including pairs with a common factor; for example, `f(n)=n^k` has this stronger property.

## Dirichlet convolution packages divisor sums

For arithmetic functions f and g, define their Dirichlet convolution by

`(f*g)(n)=Σ_{d|n} f(d)g(n/d)`.

Each divisor d is paired with the remaining factor `n/d`. For example,

`(f*g)(6)=f(1)g(6)+f(2)g(3)+f(3)g(2)+f(6)g(1)`.

Let `u(n)=1` be the constant-one function, `id(n)=n`, and let `ε(n)=1` for n=1 and 0 for n>1. Then:

| Relation | Why it holds |
| --- | --- |
| `d=u*u` | Every divisor contributes one, so the sum counts divisors. |
| `σ=id*u` | Each divisor d contributes its value d, so the sum is the divisor sum. |
| `ε*f=f` | Only divisor 1 contributes a nonzero term. |

For instance, `(u*u)(6)=1+1+1+1=4`, since 6 has divisors 1,2,3,6. Convolution is commutative by replacing d with n/d, and associative because either grouping enumerates the same factorizations `n=a·b·c`. If f and g are multiplicative, then `f*g` is multiplicative too: when the inputs are coprime, each divisor of their product splits uniquely into a divisor from each input. These properties let us view Möbius as the inverse of u under convolution.

## Euler phi removes integers sharing a prime with n

φ(n) counts x in [1,n] with gcd(x,n)=1. For n=12, exclude multiples of two or three. There are six and four respectively, but two multiples of six were counted twice, leaving `12−6−4+2=4`.

For `n=∏p_i^a_i`, each prime p_i divides n, so exactly n/p_i integers in 1..n are its multiples. Intersections are also counted exactly because products of distinct prime factors divide n. Inclusion–exclusion gives

`φ(n)=n·∏_{p|n}(1−1/p)`.

This is exact counting over a divisible interval, without a vague probabilistic-independence assumption. Use each **distinct** prime once. Integer calculation starts result=n and applies `result=result/p*(p−1)` per prime, avoiding floating point and reducing overflow risk versus multiplication first, while still needing an adequate type.

```note-visualization
{"id":"totient","preset":"normal"}
```

For thirty, factors 2,3,5 give `30·1/2·2/3·4/5=8`. For one, gcd(1,1)=1, so φ(1)=1. Prime powers give `φ(p^a)=p^a−p^(a−1)`; combining distinct primes establishes multiplicativity.

### Phi connects to powers under a necessary condition

For modulus n≥2, Euler's theorem states that gcd(a,n)=1 implies `a^φ(n)≡1 (mod n)`. Thus `a^(φ(n)−1)` is an inverse modulo n. Sharing a prime invalidates this argument: two modulo four has no inverse.

Computing phi of one number usually starts with factorization. For one inverse, extended Euclid commonly avoids that step. Use Euler when phi is already known or suits the problem, rather than assuming it is always the fastest inverse method.

## Möbius supplies inclusion–exclusion signs

Define μ(1)=1; μ(n)=0 if n has a squared prime factor; otherwise, for a product of k distinct primes, `μ(n)=(-1)^k`. Thus μ(6)=1, μ(12)=0, μ(30)=−1.

Sum μ over n's divisors. Squared-factor divisors contribute zero; each remaining divisor corresponds to a subset of n's distinct primes, signed by subset size. With k primes the sum is `(1−1)^k`: zero for n>1 and one for n=1. It acts as a switch recognizing a common divisor equal to one.

```note-visualization
{"id":"mobius","preset":"normal"}
```

For twelve, divisors 1,2,3,4,6,12 have μ values 1,−1,−1,0,1,0 and sum to zero. Squared-factor terms vanish while the four subsets of {2,3} cancel. In convolution notation this is `μ*u=ε`: the sum is one at n=1 and zero for every n>1. In other words, μ is the inverse of u under convolution.

## Invert a divisor sum

Suppose `F(n)=Σ_{d|n}f(d)`, or `F=f*u`. Associativity and commutativity of convolution, together with `μ*u=ε`, give

`f(n)=Σ_{d|n}μ(d)F(n/d)`.

In function notation, `μ*F=μ*(f*u)=(μ*u)*f=ε*f=f`. The identity ε keeps exactly the value at n; expanding the convolution gives the displayed formula. Replacing d by n/d yields the equivalent form `f(n)=Σ_{d|n}μ(n/d)F(d)`.

This Möbius inversion undoes summation over divisors. One important example is `φ*u=id`, or `Σ_{d|n}φ(d)=n`. To see why, group integers 1..n by their gcd with n. For a group with gcd g, write each member as `g·y`; the valid y values are counted by `φ(n/g)`. Since g ranges over every divisor of n, the group sizes sum to `Σ_{d|n}φ(d)=n`. At n=6, the groups have sizes 1,1,2,2 and sum to six. Inversion gives `φ(6)=Σ_{d|6}μ(d)(6/d)=6−3−2+1=2`.

The purpose is not faster isolated calculation of φ(6), but transforming divisor-based counts into forms suitable for preprocessing or grouping.

### Count coprime pairs

For `1≤a≤A,1≤b≤B`, a pair contributes `Σ_{d|gcd(a,b)}μ(d)`, one when gcd=1 and zero otherwise. Exchanging sums yields

`Σ_{d=1}^{min(A,B)} μ(d)⌊A/d⌋⌊B/d⌋`.

There are floor(A/d) choices divisible by d and similarly for b. For A=B=3, this gives `9−1−1=7`: only (2,2),(3,3) among nine pairs are not coprime. Once μ is available, no separate gcd per pair is needed.

## One number or an entire range?

For one φ(n), factor n and apply the formula. With many queries through N, a linear sieve can compute the least prime factor `lp`, φ, and μ together. Initialize `φ(1)=μ(1)=1`, then scan i from 2 through N. If `lp[i]=0`, i is a new prime: set `lp[i]=i`, `φ(i)=i−1`, `μ(i)=−1`, and append i to the prime list.

For each prime p in increasing order, generate `x=i·p` only while `p≤lp[i]` and `i≤N/p`. The second condition both keeps x in range and avoids overflow in the multiplication check. Then update:

```text
lp[x] = p
if p == lp[i]:       # p divides i; its exponent increases
    φ[x] = p * φ[i]
    μ[x] = 0
    break
else:                # p is below i's least prime, so gcd(i,p)=1
    φ[x] = (p - 1) * φ[i]
    μ[x] = -μ[i]
```

For example, `15=3·5` has `lp[15]=3`, `φ(15)=8`, and `μ(15)=1`. Choosing p=2, below `lp[15]`, creates 30: the new prime is coprime to 15, so `φ(30)=(2−1)·8=8` and `μ(30)=−1`. Choosing p=3 instead repeats a prime factor and creates 45: `φ(45)=3·8=24`, while `μ(45)=0` because 45 contains the square of 3.

Every composite x is generated exactly once: write `x=p·i` where p is its least prime factor. Then p is no greater than `lp[i]`, so the loop at i will generate x; the rule cannot generate x using another prime. Thus the number of composite-generation iterations is O(N), and the full sieve runs in O(N) time. The `lp`, φ, and μ arrays plus the prime list use O(N) memory. This trades more memory for the linear pass; if only primes are needed, the classic Eratosthenes sieve is often more compact.

## Try it yourself

1. Compute φ(30),μ(30), and explain d(4)≠d(2)².
2. Sum μ over twelve's divisors.
3. Why does a pair with gcd six contribute zero?

**Answers:** (1) Eight and −1; two factors of two are not coprime, so multiplicativity cannot separate them. (2) `1−1−1+0+1+0=0`. (3) Its contribution is μ(1)+μ(2)+μ(3)+μ(6)=1−1−1+1=0, correctly excluding it from coprime pairs.

## References

[MIT 18.781 — Arithmetic Functions, Lecture 13](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/78999710b03885ac22452548aaa2bceb_MIT18_781S12_lec13.pdf) develops multiplicative functions, convolution, divisor sums, and Möbius. [Lecture 14 — Möbius Inversion Formula](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/a97051320da973caebacda06c3a74eac_MIT18_781S12_lec14.pdf) derives inversion. The sieve implementation also draws on [Linear Sieve — CP-Algorithms](https://cp-algorithms.com/algebra/prime-sieve-linear.html).

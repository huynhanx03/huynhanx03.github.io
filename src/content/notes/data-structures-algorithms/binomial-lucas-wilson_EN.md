---
title: "Algorithmic number theory V: modular combinations, Lucas, and Wilson"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/binomial-lucas-wilson"
series: "Math for Algorithms"
seriesOrder: 5
tags: ["number-theory", "binomial", "factorial-modulo", "lucas", "wilson"]
description: "Compute binomial coefficients modulo primes and recognize when ordinary factorial inverses stop working."
draft: false
updated: 2026-10-28
---

Choosing two of seven gives twenty-one, or one modulo five. But a factorial table through seven contains 5!=0 modulo five, which has no inverse. The answer exists; the failed step is replacing integer division with modular division.

This article assumes combinations, binary exponentiation, and inverse-existence conditions. First establish when factorial tables work, then use Lucas when n reaches the prime modulus.

## When factorials remain invertible

The integer formula is `C(n,k)=n!/(k!(n−k)!)`. For prime p and 0≤n<p, every factor from one through n is nonzero modulo p, so factorials are invertible. Prepare `fact[i]=i! mod p` and `invFact[i]=(i!)⁻¹ mod p`, replacing division with multiplication by inverses:

```go
// Assume p is prime, 0 <= k <= n < p, and the tables cover n.
func Choose(n, k int, p int64, fact, invFact []int64) int64 {
    return fact[n] * invFact[k] % p * invFact[n-k] % p
}
```

This Go fragment uses caller-prepared tables and assumes 0≤k≤n<p with sufficient lengths. An API accepting k<0 or k>n should return zero **before** indexing. int64 multiplication can overflow before `%p`; restrict p to safe products or use suitable modular multiplication.

To prepare through N<p, fill fact upward. Compute `invFact[N]=PowMod(fact[N],p−2,p)` by Fermat, then descend using `invFact[i−1]=invFact[i]·i mod p`. Since `i!=(i−1)!·i`, multiplying inverse i! by i gives inverse (i−1)!.

Table filling takes O(N) time/space plus one O(log p) exponentiation; each query O(1). No separate exponentiation per inverse factorial is needed. State preprocessing as O(N+log p), or explicitly separate that initial inverse when saying O(N).

```note-visualization
{"id":"binomial-pascal","preset":"normal"}
```

## Lucas splits large inputs into digits

For n≥p, n! contains p and is zero modulo p. Some C(n,k) remain nonzero because p factors cancel during **integer division** before reduction. Inverting zero cannot model that cancellation.

Write `n=n₀+n₁p+...`, `k=k₀+k₁p+...`, digits in 0..p−1. Lucas gives

`C(n,k)≡∏ C(n_i,k_i) (mod p)`.

Any digit k_i>n_i makes the product zero. With p=5, seven is (12)₅ and two (02)₅; the product C(1,0)C(2,2)=1 agrees with twenty-one. Six is (11)₅, whose low digit is below two, so C(6,2)=0 modulo five, agreeing with fifteen.

```note-visualization
{"id":"lucas","preset":"normal"}
```

The polynomial congruence `(1+x)^p≡1+x^p` explains the digits: all intermediate binomial coefficients are divisible by p. Expanding n in base p writes `(1+x)^n` as a product of `(1+x^(p^i))^n_i`; selecting coefficient x^k produces the digit combinations. Lucas follows from this identity rather than a representation trick.

With tables for all digits below p, a query multiplies O(log_p n) terms. A huge p makes its p-sized table impractical; calculate individual small C(a,b) using min(b,a−b) factors and valid inverses, or choose according to limits. Reducing to digits does not make every digit computationally small.

Do not substitute composite m for p. Composite moduli usually require prime-power treatment tracking prime exponents, then CRT. That extends beyond basic Lucas.

## Wilson explains a full residue-block product

Wilson states p>1 is prime iff `(p−1)!≡−1 (mod p)`. For prime p, pair nonzero residues with inverses. Each pair contributes one; for odd p only one and p−1 are self-inverse because `(x−1)(x+1)=0` over a prime field. The remaining product is −1. p=2 also works since 1≡−1 modulo two.

Conversely, composite n has a divisor a with 1<a<n. Then a divides (n−1)!, which therefore cannot be congruent to −1 modulo n: −1 is not divisible by a. This valid primality criterion still needs roughly p multiplications if evaluated directly, making it unsuitable as a default large-number primality test.

```note-visualization
{"id":"wilson-factorial","preset":"normal"}
```

## Separate p's exponent from the rest of a factorial

The exponent of p in n! is `v_p(n!)=⌊n/p⌋+⌊n/p²⌋+...`: multiples of p contribute at least one p, multiples of p² contribute one more, and so on. For 100! and five, twenty plus four gives twenty-four.

For C(n,k), subtract the three factorial exponents to find how many p factors remain after cancellation. Specifically, let `e=v_p(n!)−v_p(k!)−v_p((n−k)!)`. Since C(n,k) is an integer, e is nonnegative. If e>0, then C(n,k)≡0 (mod p). If e=0, all p factors cancel and we must retain the products left after removing **every** factor p from each factorial.

Call the product left from n! `U_p(n)`: in each integer from 1 through n, divide out p as many times as it occurs, then multiply the remaining values modulo p. For example, `U_5(7)=1·2·3·4·1·6·7≡3 (mod 5)`. The original 3 becomes 1, as does 5; 6 and 7 are reduced modulo 5. We cannot discard p-divisible integers entirely, because their remaining factors still contribute.

Split 1..n into blocks of length p. In every complete block, the nonzero residues are 1..p−1, whose product is `(p−1)!≡−1 (mod p)` by Wilson. The multiples of p, after removing one p, recreate the sequence 1..⌊n/p⌋; the final partial block contributes `(n mod p)!`. Therefore

`U_p(n)≡(−1)^⌊n/p⌋·(n mod p)!·U_p(⌊n/p⌋) (mod p)`.

Set `smallFact[0]=1` and `smallFact[r]=smallFact[r−1]·r mod p` for `1≤r<p`. This table takes O(p) time and memory. Then evaluate the recurrence iteratively, dividing n by p at every step:

```text
unitFact(n, p):
    result = 1
    while n > 0:
        q = floor(n / p)
        r = n mod p
        if q is odd:
            result = (p - result) mod p
        result = result * smallFact[r] mod p
        n = q
    return result
```

Once `smallFact` is ready, each `U_p(n)` takes O(log_p n). Computing e also takes O(log_p n), while binary-exponentiation inversion takes O(log p), so each binomial query takes O(log_p n+log p) time and O(p) table memory. Products can still overflow before reduction; large p requires a sufficiently wide type or safe modular multiplication. When e=0, the binomial coefficient is

`C(n,k)≡U_p(n)·[U_p(k)U_p(n−k)]⁻¹ (mod p)`.

The denominator is nonzero modulo p because every p factor was removed, so its inverse exists. Fermat exponentiation can compute one inverse. If e>0, return zero immediately. For `C(7,2)` modulo five, e=1−0−1=0; `U_5(7)=3`, `U_5(2)=2`, and `U_5(5)=4`, so the result is `3·(2·4)⁻¹≡1`, matching `21 mod 5`.

This computes a binomial coefficient modulo a **prime p**; it does not directly extend to `p^b`. For a prime power, the p-free factorial must be computed modulo `p^b` and the exponent tracked up to b; an arbitrary modulus also requires factorization and CRT. A numerator n! containing p does not imply the combination is zero: the opening example already disproves that conclusion.

## Try it yourself

1. Compute C(6,2) modulo five from base-five digits.
2. Why does invFact[p] not exist modulo p?
3. How many factors of five remain in C(10,5) after integer cancellation?
4. Use p-free factorials to compute C(7,2) modulo five; why can the denominator be inverted?

**Answers:** (1) Choosing (02)₅ from (11)₅ has an insufficient low digit, yielding zero. (2) p! is zero modulo p and not coprime to p. (3) v₅(10!)=2 minus two copies of v₅(5!)=1 leaves zero; C(10,5)=252 is not divisible by five. Separately, v₅(100!)=24. (4) e=0; `U₅(7)=3`, `U₅(2)=2`, `U₅(5)=4`, so `3·(2·4)⁻¹≡1 (mod 5)`. The denominator is nonzero modulo five because all factors of five were removed.

## Further reading

[MIT 18.781 — Fermat, Euler, Wilson, Lecture 4](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/de23a8d881a615303f6d4fa665669dc9_MIT18_781S12_lec4.pdf) proves Fermat's little theorem, the freshman's dream congruence, and Wilson. [CP-Algorithms — Binomial Coefficients](https://cp-algorithms.com/combinatorics/binomial-coefficients.html) covers prime moduli and Lucas; [Factorial modulo p](https://cp-algorithms.com/algebra/factorial-modulo.html) develops p-free factorials and Legendre's formula. Read [inverses and CRT](/en/notes/data-structures-algorithms/modular-inverse-crt/) before combining moduli.

---
title: "Integers, Floating Point, and Money in Go"
category: "Go"
tags: ["golang", "numbers", "overflow", "floating-point", "money"]
description: "Understand integer ranges, overflow, floating-point error, and how to choose an explicit representation for money in Go."
updated: 2026-11-28
translationKey: "go/numbers-overflow-and-floating-point"
---

An order costs USD 12.50 per item, has a quantity of three, and adds USD 7.25 for shipping. We expect a total of USD 44.75. Storing everything as floating point can make the result differ by a tiny amount; storing it as an integer can still overflow during multiplication. To choose a representation, we need to know how large values can become, which unit must remain exact, and what the program should do when a result no longer fits.

This note moves from Go’s numeric representations to overflow, floating-point error, and money calculations. “Use integers for money” is safe only when the unit, range, and rounding policy are also defined. The snippets are examples for reasoning; they have not been run.

## What must a number preserve?

A type determines which values can be stored, what happens at the boundary, and whether approximation is acceptable.

| Data | Questions to settle | Common representation |
| --- | --- | --- |
| Counts, indexes, counters | What are the minimum and maximum values? Can it be negative? | <code>int</code>, or a fixed-width type when the contract needs one |
| Measurements, simulations, probabilities | What maximum error is acceptable? | <code>float64</code> or a suitable floating-point type |
| Money, scores, fixed-increment values | What is the smallest unit? Where is rounding applied? | An integer in the smallest unit or a decimal representation with an explicit policy |

There is no best numeric type for every problem. Choosing a type before defining the range and contract often moves the bug somewhere harder to see.

## Read numeric literal bases correctly

In Go, <code>010</code> is not the decimal number ten. An integer literal that starts with <code>0</code> is octal, so <code>010</code> equals 8; therefore <code>100 + 010</code> is 108.

Octal is useful when groups of bits have meaning, such as Unix file permissions. Make the base explicit:

```go
permission := 0o644 // explicit octal
decimalTen := 10
decimalEight := 0o10
```

The <code>0o</code> prefix means base 8, <code>0b</code> means base 2, and <code>0x</code> means base 16. Underscores group digits, as in <code>1_000_000</code>. These prefixes and digit separators have been supported since Go 1.13. The specification also allows <code>0O</code> with an uppercase O, but lowercase o is clearer because it cannot be mistaken for zero. Use decimal for ordinary values; use another base when its bit or protocol meaning improves readability.

Go also has complex literals such as <code>3i</code>. The <code>i</code> suffix supplies the imaginary part of a complex constant; it is not another integer base. The number before it still follows the corresponding literal rules.

## Width determines the value range

Fixed-width integer types have these ranges:

| Width | Signed | Unsigned |
| --- | --- | --- |
| 8 bits | <code>int8</code>: −128 through 127 | <code>uint8</code>: 0 through 255 |
| 16 bits | <code>int16</code>: −32,768 through 32,767 | <code>uint16</code>: 0 through 65,535 |
| 32 bits | <code>int32</code>: −2,147,483,648 through 2,147,483,647 | <code>uint32</code>: 0 through 4,294,967,295 |
| 64 bits | <code>int64</code>: −9,223,372,036,854,775,808 through 9,223,372,036,854,775,807 | <code>uint64</code>: 0 through 18,446,744,073,709,551,615 |

<code>int</code> and <code>uint</code> depend on the architecture: typically 32 bits on a 32-bit system and 64 bits on a 64-bit system. They fit indexes and sizes that Go APIs define as <code>int</code>. If data is written to a file format, sent over a protocol, or must have the same range on every architecture, choose a type whose width matches that contract, such as <code>int64</code> or <code>uint32</code>.

Do not choose <code>uint</code> just because a value “cannot be negative.” Subtraction, negative sentinels, and signed/unsigned conversions can make code harder to understand. Use unsigned types when their non-negative range helps the contract, often for bit operations and protocols.

## Constants stay exact until a concrete type is required

A numeric constant may not have a type when declared. An untyped constant stays exact until a context requires a concrete type. A value that does not fit in <code>int8</code> is therefore rejected at compile time:

```go
const tooLarge int8 = 128 // compile error
```

A runtime variable follows a different rule. Incrementing an <code>int8</code> variable whose value is 127 still runs and overflows according to the type’s representation. Compile-time checks do not replace input or runtime-result checks.

Conversions do not report lost data either. Converting an integer to a narrower type discards bits that do not fit. Converting a floating-point number to an integer discards the fractional part toward zero: <code>int(3.9)</code> becomes 3 and <code>int(-3.9)</code> becomes -3. If the result does not fit the destination type, the converted value can be implementation-dependent; Go does not return an overflow signal. Check the range, fractional part, and NaN/Inf values before converting.

## Runtime overflow does not stop the program

Overflow occurs when a mathematical result lies outside the type’s range. Go does not automatically panic on runtime integer overflow.

For an unsigned integer of width <code>n</code>, addition, subtraction, multiplication, and shifts are computed modulo <code>2ⁿ</code>; high bits are discarded. If a <code>uint8</code> variable is 255 and we increment it, it wraps to 0.

For signed integers, Go defines the result using the two’s-complement representation and operands. If an <code>int8</code> variable is 127 and we increment it, it becomes <code>-128</code>; the result exists and the program continues. We can see the wrap in its bits:

```text
 127  = 0111_1111
+  1  = 0000_0001
       -----------
-128  = 1000_0000
```

The runtime does not report that a total, counter, or size has exceeded its range.

Constants are evaluated exactly and rejected when they cannot be represented in the destination type. Distinguish <code>const n int8 = 127 + 1</code> (does not compile) from <code>n := int8(127); n++</code> (runs and overflows to -128).

## Check addition, subtraction, and increments first

Compare operands with the limits before adding or subtracting:

```go
package arithmetic

import "math"

func addInt64(a, b int64) (int64, bool) {
	if b > 0 && a > math.MaxInt64-b {
		return 0, false
	}
	if b < 0 && a < math.MinInt64-b {
		return 0, false
	}
	return a + b, true
}

func subtractInt64(a, b int64) (int64, bool) {
	if b < 0 && a > math.MaxInt64+b {
		return 0, false
	}
	if b > 0 && a < math.MinInt64+b {
		return 0, false
	}
	return a - b, true
}
```

Each branch computes a threshold only when that calculation remains within the <code>int64</code> range. Check an increment by calling checked addition with <code>b = 1</code>. When a result exceeds the range, the caller decides whether to return an error, reject a transaction, or handle it according to system policy. The condition <code>a+b &lt; a</code> does not cover every signed case; derive checks from the value range.

## Multiplication needs an input-range contract

If the domain restricts both inputs to non-negative values, such as a unit price and quantity, we can check with division before multiplying:

```go
func multiplyNonNegativeInt64(a, b int64) (int64, bool) {
	if a < 0 || b < 0 {
		return 0, false
	}
	if b != 0 && a > math.MaxInt64/b {
		return 0, false
	}
	return a * b, true
}
```

This condition only works for non-negative inputs; general signed multiplication must consider both signs and the minimum value, <code>math.MinInt64</code>. We can check each sign case, calculate an intermediate product with <code>math/big</code> and confirm it fits in <code>int64</code>, or limit the function to the domain range. For unsigned multiplication where the full product matters, <code>math/bits.Mul64</code> returns both halves of a 128-bit product; a nonzero high half means the product does not fit in <code>uint64</code>.

## Floating-point values are approximate

<code>float32</code> and <code>float64</code> follow IEEE 754 and use a finite number of bits for a sign, significand, and exponent. There are infinitely many real numbers, so many decimal fractions must be rounded to a nearby binary value.

Figure 3.1 in the book separates a <code>float32</code> value into 1 sign bit, 8 exponent bits, and 23 stored fraction bits. For normalized values, the leading 1 of the significand is implicit, giving 24 significant binary bits. In the example, the exponent field <code>01111111</code> is 127; subtracting the <code>float32</code> bias of 127 gives an actual exponent of 0, or a scale factor of <code>2⁰</code>. Thus <code>1.0001</code> is stored as the nearest value, about <code>1.000100016593933</code>, rather than the exact decimal value. The figure makes clear why printing more decimal digits cannot recover precision that was lost during representation.

<code>0.5</code> is exact because it equals <code>1/2</code>; <code>0.1</code> has no finite binary representation. The following sum can therefore be close to 0.3 without being exactly equal to that literal:

```go
sum := 0.1 + 0.2
fmt.Println(sum == 0.3) // false for these float64 values
```

Converting <code>float32</code> to <code>float64</code> usually increases precision and range, but does not make difficult decimal fractions exact. Printing fewer digits only changes the display.

## Error can accumulate and depend on operation order

Each conversion and floating-point operation can round. A long sequence can accumulate error; the order of operations can change which information remains:

```go
large := 1e16
first := (large + -large) + 1
second := large + (-large + 1)
```

<code>first</code> is 1. In <code>second</code>, <code>-large + 1</code> is too small compared with <code>large</code>; after rounding it can become <code>-large</code>, making the final result 0. The expressions are equal in real arithmetic but need not be equal in floating point.

The book illustrates the same effect by repeatedly adding <code>1.0001</code> to a starting value of <code>10,000</code>, then comparing it with a calculation that sums the small values first and adds <code>10,000</code> once at the end. In the x86 run printed in the book, the second order is closer to the exact result for 10, 1,000, and 1,000,000 iterations; both orders still accumulate error. Those exact decimal outputs belong to that run and are not guaranteed to match on every architecture and toolchain. The lesson is that repeatedly adding a small value to a large total can round away low-order bits.

Consider magnitude and operation order, as the book recommends, but “always multiply and divide first” is not a general law. Choose a formula based on error analysis, data range, and measurements. Go also permits some operations to be combined into a fused operation; if a rounding point matters, make it explicit through a conversion or suitable type.

Floating-point values include <code>+Inf</code>, <code>-Inf</code>, and <code>NaN</code>. <code>NaN</code> is not equal to itself: <code>x == x</code> is false when <code>x</code> is NaN. The Go specification leaves it to the implementation to decide whether floating-point division by zero causes a run-time panic. If the operation returns its IEEE 754 result, a nonzero value divided by zero produces signed infinity, while <code>0/0</code> produces <code>NaN</code>. Decide how to handle non-finite values before comparing or exporting measurements.

## Compare approximate values against an error budget

<code>==</code> is appropriate when we need the same represented value or the contract guarantees exact arithmetic. For measurements, the question is often whether results are close enough. We can combine absolute and relative tolerance:

```go
func nearlyEqual(a, b, absTol, relTol float64) bool {
	if math.IsNaN(a) || math.IsNaN(b) {
		return false
	}
	if a == b { // includes equal infinities and both forms of zero
		return true
	}
	if math.IsInf(a, 0) || math.IsInf(b, 0) {
		return false
	}
	difference := math.Abs(a - b)
	scale := math.Max(math.Abs(a), math.Abs(b))
	return difference <= math.Max(absTol, relTol*scale)
}
```

The function assumes <code>absTol</code> and <code>relTol</code> are non-negative. Absolute tolerance helps near zero; relative tolerance scales with the value. The caller must choose tolerances for the units and accepted domain error; no epsilon works at every scale. For money that must be exact to its smallest unit, do not use tolerance to hide representation error.

## The TDD example uses float64 to express a fraction

In *Learning Test-Driven Development*, the division <code>4002 KRW / 4 = 1000.5 KRW</code> exposes the limit of an <code>int</code> field: it cannot retain the fractional part. The Go example changes the <code>amount</code> field to <code>float64</code>, then converts the <code>int</code> multiplier and divisor to <code>float64</code> so the operands have matching types. Earlier tests that used the <code>%d</code> format also need to change because <code>amount</code> is now floating point.

This is a step in a TDD exercise for expressing a fractional result. It does not establish that real KRW transactions accept half-units, and it is not a recommendation to store all money as floats. The chapter’s assertion helper and redundant-test cleanup belong in the TDD and test-design notes.

## Rounding rules belong to the domain

Converting <code>float64</code> to an integer discards the fraction toward zero. Integer division also discards its remainder: <code>1001 / 3</code> gives quotient 333 and remainder 2. The operation does not know who should receive the remaining units.

When splitting money, choose whether to round up, down, to nearest, or allocate the remainder in a stable order. Also decide whether to round each line or the final total and what to do at a midpoint. These are domain rules, not implicit effects of the data type.

## Store money in the smallest unit

Amounts that must be exact to the smallest unit are often stored as integers instead of binary floats. For example, USD 12.50 becomes 1,250 cents. Do not assume every currency has two decimal places; the unit and scale must follow the currency rules supported by the application.

The model holds data; calculations belong in a business function:

```go
type Money struct {
	Currency   string
	MinorUnits int64
}

func orderTotal(unitPrice, shipping Money, quantity int64) (Money, bool) {
	if unitPrice.Currency != shipping.Currency ||
		unitPrice.MinorUnits < 0 ||
		shipping.MinorUnits < 0 ||
		quantity < 0 {
		return Money{}, false
	}
	items, ok := multiplyNonNegativeInt64(unitPrice.MinorUnits, quantity)
	if !ok {
		return Money{}, false
	}
	total, ok := addInt64(items, shipping.MinorUnits)
	if !ok {
		return Money{}, false
	}
	return Money{Currency: unitPrice.Currency, MinorUnits: total}, true
}
```

A price of 1,250 cents, quantity 3, and shipping of 725 cents produce 4,475 cents, or USD 44.75. The function rejects different currencies and reports failure if the quantity is negative or arithmetic exceeds <code>int64</code>. Production code should return a meaningful error so callers can distinguish invalid data from overflow.

If we change the quantity to <code>math.MaxInt64</code>, the product does not fit in <code>int64</code>; the function stops instead of producing a negative number that looks valid. Storing the smallest unit still requires overflow checks.

## At which unit is fixed-point exact?

Storing cents is fixed-point: keep the integer <code>1250</code> and interpret it with scale 2 as 12.50. Adding the smallest units has no binary-fraction error, but the scale must be clear, the <code>int64</code> range is finite, and intermediate products can still overflow.

Dividing 1,001 smallest units by 3 cannot produce three equal integers. Keep the quotient and remainder, then allocate them by policy. Percentage calculations also need a shared scale, an intermediate-overflow check, and a defined rounding step.

When exact fractions must survive several operations, <code>math/big.Rat</code> keeps arbitrary-precision integer numerator and denominator exactly, but the denominator can grow and the final value still needs rounding when converted to a money unit. <code>math/big.Float</code> has configurable precision but remains binary floating point; it does not automatically become decimal money arithmetic.

## Trace an order

1. Unit price: 1,250 USD cents.
2. Quantity 3 produces 3,750 cents; check overflow before multiplying.
3. Shipping: 725 USD cents.
4. The currency matches, so <code>addInt64</code> returns 4,475 cents.
5. For display, format using the USD scale as USD 44.75; do not convert stored data to <code>float64</code> just to print it.
6. If the product exceeds <code>math.MaxInt64</code>, stop and return an error.

If shipping is in EUR, the values cannot be added just because both are integers. We need an exchange rate, its effective time, its source, and a rounding policy; currency conversion is a separate business operation.

## Check your understanding

**Why can <code>sum == 0.3</code> fail after adding <code>0.1 + 0.2</code>?** Because <code>float64</code> stores finite binary values, while 0.1 and 0.2 have no finite binary representation. Their rounded sum can be close to 0.3 but differ from the <code>0.3</code> literal. For measurements, compare against a chosen error budget; for money, use the smallest unit or decimal arithmetic with an explicit rounding policy.

**When is <code>int64</code> in the smallest unit not enough?** When a total or intermediate product can exceed the range, when we must retain a fraction smaller than the money unit, or when rules require decimal precision through multiple operations. Define range and rounding first, then choose arbitrary-precision arithmetic or a suitable decimal type.

## References

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chapter 3, mistakes #17 “Creating confusion with octal literals,” #18 “Neglecting integer overflows,” and #19 “Not understanding floating points,” PDF pp. 76–84. This note preserves the core mechanisms and examples while checking current language guarantees.
- James W. Grenning, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chapter 2, “Multicurrency Money,” PDF pp. 61–74. The Go example uses <code>float64</code> for 1000.5 as a step in a TDD lesson; it is not a recommendation to store real money in floating point.
- [Go specification: numeric types](https://go.dev/ref/spec#Numeric_types), [integer literals](https://go.dev/ref/spec#Integer_literals), [integer overflow](https://go.dev/ref/spec#Integer_overflow), [floating-point operators](https://go.dev/ref/spec#Floating_point_operators), [numeric conversions](https://go.dev/ref/spec#Conversions).
- [Go <code>math</code> package](https://pkg.go.dev/math), [<code>math/bits</code>](https://pkg.go.dev/math/bits), [<code>math/big</code>](https://pkg.go.dev/math/big).

---
title: "Go slices: understanding shared data and append"
category: "Go"
tags: ["golang", "slices", "arrays", "fundamentals"]
description: "Track backing arrays, length, and capacity to understand shared data, where append writes, and when copying is needed."
updated: 2026-11-08
translationKey: "go/slices"
---

You take the first two scores from a list, assign them to another variable, and change one of them. Then you discover that the original list changed too. Why can two differently named variables affect each other?

With Go slices, variable names do not tell you whether the data is independent. To predict the result, track two things: the slice value and the array that stores its elements.

This article develops that distinction through mutation, append, copying, and memory retention. It assumes variables, functions, and loops; see [Pointers](/en/notes/go/pointers/) if addresses are unfamiliar. Code snippets are independent: place statements in `main`, function declarations outside `main`, and add the imports they use. Comments show expected results derived from the language rules.

## Two variables, one region of data

```go
scores := []int{10, 20, 30, 40}
firstTwo := scores[:2]
firstTwo[0] = 99

fmt.Println(firstTwo) // [99 20]
fmt.Println(scores)   // [99 20 30 40]
```

The expression `scores[:2]` selects the region from the start up to, but excluding, index 2: elements 0 and 1. It does not copy those elements into another array. `firstTwo[0]` and `scores[0]` access the same location, so a write through `firstTwo` is visible through `scores`.

The array storing these elements is called the **backing array**. A slice describes a region of that array; several slices can describe overlapping regions. Another slice variable does not imply another copy of the data.

To see why, first consider an array on its own.

## An array holds elements; a slice describes a region

```go
original := [3]int{10, 20, 30}
other := original
other[0] = 99

fmt.Println(original) // [10 20 30]
fmt.Println(other)    // [99 20 30]
```

`[3]int` is an array of three integers. Its length is part of its type, so `[3]int` and `[4]int` are different types. Array assignment copies the elements: `other[0]` is independent of `original[0]` in this example.

A slice type is written `[]int`, without a length in the brackets. A useful model of a slice value has three components:

| Component | Meaning |
| --- | --- |
| Pointer | Identifies the starting position in the backing array |
| `len` | The number of elements currently accessible through the slice |
| `cap` | The number of elements from that start to the array boundary the slice is allowed to extend to |

Slice assignment copies this descriptive value; the backing array can remain shared. The pointer–len–cap model is sufficient here; there is no need to construct a representation with `unsafe`.

Array assignment is not automatically a deep copy either. If its elements are slices, maps, or pointers, copied values can still reference shared inner data. This distinction will matter again when using `copy`.

## Reading len, cap, and bounds

```go
scores := []int{10, 20, 30, 40}
middle := scores[1:3]

fmt.Println(middle)           // [20 30]
fmt.Println(len(middle))      // 2
fmt.Println(cap(middle))      // 3
fmt.Println(middle[:3])       // [20 30 40]
// fmt.Println(middle[2])     // Would panic: index is outside len.
```

`scores[1:3]` starts at index 1 and stops before index 3. `middle` has two elements, but three positions remain from its start to the end of the array: 20, 30, and 40. Its length is therefore 2 and its capacity is 3.

The important distinction is that **indexing uses length**, not capacity. `middle[2]` is not valid yet, even though 40 exists in the backing array. `middle[:3]` creates a longer slice because the new bound fits within capacity; it does not update `len(middle)` unless the result is assigned back.

For slices, `s[low:high]` has length `high-low`, with valid bounds satisfying `0 ≤ low ≤ high ≤ cap(s)`. This allows reslicing beyond the current length. Element access `s[i]` still requires `0 ≤ i < len(s)`.

## make: available space is not current length

```go
scores := make([]int, 0, 4)
fmt.Println(len(scores), cap(scores)) // 0 4
// scores[0] = 10                    // Would panic.

scores = append(scores, 10, 20)
fmt.Println(scores) // [10 20]

zeros := make([]int, 2, 4)
fmt.Println(zeros) // [0 0]
```

`make([]int, 0, 4)` creates an empty slice with room for four elements before capacity must be exceeded. Its length is still zero, so `scores[0]` cannot be assigned. Here, `append` adds elements and returns a slice with the new length.

By contrast, `make([]int, 2, 4)` already has two accessible elements, initialized to the zero value of `int`: 0. Appending to it places new values after those two zeros rather than replacing them.

### Choose length or capacity based on how many elements you will write

The difference between `make([]T, n)` and `make([]T, 0, n)` is which positions already belong to the slice, not just the amount of memory anticipated. The first creates `n` accessible elements; the second creates an empty slice with room reserved for up to `n` elements. Choose based on whether every input is guaranteed to produce an output:

| Situation | Initialization | Write operation |
| --- | --- | --- |
| Every input produces exactly one output | `make([]T, len(input))` | Assign to `output[i]` |
| Some inputs may be skipped, but output cannot exceed input | `make([]T, 0, len(input))` | Use `append` when the condition passes |
| The output count is unknown or may exceed the estimate | An empty slice, or a justified capacity estimate | Use `append` and retain the returned slice |

```go
func doubleAll(values []int) []int {
	result := make([]int, len(values))
	for i, value := range values {
		result[i] = value * 2
	}
	return result
}

func keepPositive(values []int) []int {
	result := make([]int, 0, len(values))
	for _, value := range values {
		if value > 0 {
			result = append(result, value)
		}
	}
	return result
}

fmt.Println(doubleAll([]int{2, -1, 3})) // [4 -2 6]
fmt.Println(keepPositive([]int{2, -1, 3})) // [2 3]
```

`doubleAll` knows there will be exactly three results, so it assigns each index. `keepPositive` knows there will be at most three results; capacity three lets `append` reuse the reserved space when needed, while the final length reflects the number kept. If filtering starts with `make([]int, len(values))` and then appends, the initial zeros will appear before the real data. A fixed-length slice can instead use a write counter and return `result[:written]`, but when many values are skipped it still reserves space for every input.

The book compares three ways to convert one million elements: starting with an empty slice and appending takes `49,739,882 ns/op`; reserving capacity and appending takes `13,438,544 ns/op`; creating the full length and assigning by index takes `12,800,411 ns/op`. In the run printed in the book, the first approach is nearly four times slower; indexed assignment is about 4% faster than reserving capacity. These are measurements from one benchmark run, not guarantees for different machines, Go versions, or data. They show how reserving capacity can reduce backing-array allocation and copying; the smaller difference between `append` and indexed assignment must be weighed against readability.

A Pebble example makes that trade-off concrete: the function knows that each tombstone contributes up to two keys, but uses an estimated capacity with `append` because it is easier to follow than calculating indexes such as `i*2`. The function is not performance-sensitive, so the author favors the simpler code. When output count depends on conditions, or index arithmetic makes control flow harder to read, do not trade clarity for an improvement that has not been measured. If performance matters, benchmark with your own data and workload.

## Where does append write?

Return to the scores. Use an explicit capacity so the example does not depend on the runtime's growth choices.

```go
scores := make([]int, 3, 5)
copy(scores, []int{10, 20, 30})
firstTwo := scores[:2]

firstTwo = append(firstTwo, 99)
fmt.Println(firstTwo) // [10 20 99]
fmt.Println(scores)   // [10 20 99]
```

Initially, `firstTwo` has length 2 and capacity 5. Adding 99 fits, so `append` reuses the backing array. The new element occupies index 2 relative to the start of `firstTwo`, which is also the position containing 30 in `scores`. The value 30 is therefore overwritten.

| Moment | `scores` | `firstTwo` | Relevant data in the shared array |
| --- | --- | --- | --- |
| Before append | len 3, cap 5 | len 2, cap 5 | 10, 20, 30 |
| After append | len 3, cap 5 | len 3, cap 5 | 10, 20, 99 |

`append` does not know that we want to preserve the data visible through another slice. It operates on the supplied slice and its capacity.

Now change only the capacity limit, keeping the append operation:

```go
scores := []int{10, 20, 30}
firstTwo := scores[:2:2]
firstTwo = append(firstTwo, 99)

fmt.Println(scores)   // [10 20 30]
fmt.Println(firstTwo) // [10 20 99]
```

The three-index expression `s[low:high:max]` gives length `high-low` and capacity `max-low`. With `scores[:2:2]`, both are 2. Adding a third element exceeds capacity, so `append` needs another array and copies the existing two elements into it. Writing 99 now leaves the old array's 30 untouched.

However, limiting capacity **does not copy the data at slicing time**. Assigning `firstTwo[0] = 77` before appending would still change `scores[0]`. This technique forces an append exceeding capacity to move storage; it does not prevent writes to currently shared elements. Copy when independence is required immediately.

When a slice starts in the middle of its backing array, a new array receives only the elements in that slice, in their existing order:

```go
base := []int{10, 20, 30, 40}
middle := base[1:3:3] // [20 30], len 2, cap 2
grown := append(middle, 99)

fmt.Println(base)  // [10 20 30 40]
fmt.Println(grown) // [20 30 99]
```

`middle` starts at the element containing 20 and has exhausted its capacity. When `append` needs another array, it copies the two elements in `middle` to the start of the new array; the preceding 10 from `base` is not copied. The append therefore leaves `base` unchanged. Figure 3.9 in the book illustrates this boundary.

The same capacity boundary matters when goroutines append concurrently: exceeding capacity can give each append a separate array, while spare capacity in a shared array can let different slice headers write to the same slot. See [data races caused by append](/en/notes/fundamentals/concurrency_race/) for both the no-race and race cases.

## Why return a slice after appending inside a function?

```go
func addScore(scores []int, value int) []int {
    return append(scores, value)
}

scores := make([]int, 2, 3)
copy(scores, []int{10, 20})
longer := addScore(scores, 30)

fmt.Println(scores)       // [10 20]
fmt.Println(longer)       // [10 20 30]
fmt.Println(scores[:3])   // [10 20 30]
```

Go passes arguments by value. The function receives a copy of the slice value, including its length and capacity; that copy can still refer to the caller's array. Here it writes 30 into shared storage, but the caller's `scores` length remains 2. `longer` holds the returned slice and has length 3.

To update the current list, the usual call is `scores = addScore(scores, 30)`. Keeping the result also works when append allocates another array. Relying only on writes to old storage can appear to work with spare capacity and fail when that capacity runs out.

A function that only changes existing elements, such as `scores[0] = 99`, can make a change visible to the caller without returning another slice. Distinguish mutating backing data from replacing the slice value held by the caller.

### Passing a shorter slice can still expose its tail

A function can append into spare capacity beyond the `len` that its caller can see:

```go
func appendMarker(values []int) {
	_ = append(values, 99)
}

scores := []int{10, 20, 30}
appendMarker(scores[:2])
fmt.Println(scores) // [10 20 99]
```

`scores[:2]` has length 2, but its capacity still reaches the third element. The function receives a copied header that points to the same backing array, so `append` writes 99 where 30 used to be. The caller does not receive the new header, but it can still see the write through `scores` because the old array remains shared.

If the function may append only after the two supplied elements, cap the slice with `scores[:2:2]`. Appending then requires another array. This protects only the tail: if the function changes `values[0]`, the caller still sees that mutation. To avoid sharing any elements, copy the data before the call; this costs memory and copying work.

## Copying for independent data

```go
scores := []int{10, 20, 30}
independent := make([]int, 2)
copied := copy(independent, scores[:2])
independent[0] = 99

fmt.Println(copied)      // 2
fmt.Println(scores)      // [10 20 30]
fmt.Println(independent) // [99 20]
```

This time, `make` creates separate storage, and `copy` transfers the elements. Changing `independent` leaves `scores` unchanged because the slices no longer share an array.

`copy` returns the smaller of the source and destination lengths. It does not grow the destination or allocate more room: copying into a nil or zero-length slice copies zero elements, even if the destination has spare capacity.

The argument order is `copy(destination, source)`. When both slices have the same type, reversing them often still compiles but copies in the wrong direction. Another option is `append([]int(nil), source...)`, which creates separate storage when the source has elements. The book favors `copy` as easier to recognize when reading code, even though creating the destination takes another line.

For `[]int`, copying elements is enough to change numbers independently. For `[][]int` or `[]*User`, `copy` only copies the inner slices or pointers, which may still reference shared data. Choose the copying depth for the actual structure rather than assuming `copy` clones an entire object. [Structs](/en/notes/go/structs/) explains the same issue for slice fields.

## In-place filtering also mutates shared data

```go
func positiveInPlace(src []int) []int {
    n := 0
    for _, value := range src {
        if value > 0 {
            src[n] = value
            n++
        }
    }
    clear(src[n:])
    return src[:n]
}

values := []int{-1, 2, 0, 3}
alias := values
values = positiveInPlace(values)

fmt.Println(values) // [2 3]
fmt.Println(alias)  // [2 3 0 0]
```

The variable `n` is the next write position. Each positive number is moved to the front, then `n` is incremented. The write position never passes the current read position, so writes do not destroy unread elements. Positive values retain their relative order.

After the loop, the two retained numbers are at the front. `clear(src[n:])` resets the tail to zero values; the function returns a slice of length `n`. The caller assigns it to `values`, while `alias` keeps its old length and can still see both trailing zeros. An in-place filtering API must therefore document its mutation of shared storage.

`clear` was added in Go 1.21. For `[]int` it resets tail values; for pointer-containing elements, clearing the tail also removes unwanted references. It does not change length or capacity. When the input must remain unchanged, build a separate result slice instead.

Since Go 1.22, functions such as `slices.Delete` and `slices.Compact` also clear obsolete tail elements so they do not retain references that are no longer needed. They still return a slice with a new length, so assign the result, for example `values = slices.Delete(values, i, j)`. If you write your own delete or filter function, decide explicitly whether its tail needs to be cleared. The official article on [robust generic functions on slices](https://go.dev/blog/generic-slice-functions) explains this change.

## A short slice can retain a large array

Suppose a function reads a large packet and returns only its header:

```go
func header() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    return packet[:6]
}
```

The result has length 6 but still references the 8 MiB array. While the caller retains it, that array remains reachable rather than becoming garbage eligible for collection.

The book's example uses a 1,000,000-byte message whose first five bytes identify its type. **msg[:5]** has length 5, but its capacity is still 1,000,000 because it starts at the beginning of the array. Keeping the types of 1,000 messages can therefore retain about 1 GB of arrays to use about 5 KB of payload. This illustrates payload size; headers, allocator behavior, and RSS measurements depend on the runtime.

Restricting the slice to `packet[:6:6]` does not detach it. If the header must outlive the packet, return a copy:

```go
func headerCopy() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    result := make([]byte, 6)
    copy(result, packet[:6])
    return result
}
```

The result no longer retains the large array. This does not guarantee an immediate drop in process RSS: GC timing, allocation, and returning memory to the operating system also affect measurements. See [Garbage collection](/en/notes/go/garbage_collection/) for those distinctions.

Copying has a cost, so consider lifetime: retaining a few bytes long-term differs from consuming them immediately and discarding them.

### A shorter slice can still retain pointer-bearing elements

A slice of structs with reference fields creates another case. Changing **len** does not clear the tail slots in the backing array:

```go
type Foo struct {
    data []byte
}

foos := make([]Foo, 3)
for i := range foos {
    foos[i].data = make([]byte, 1<<10)
}

keep := 2
clear(foos[keep:]) // Clear the tail slice headers first.
foos = foos[:keep]
fmt.Println(len(foos), cap(foos)) // 2 3
```

If the code only did **foos = foos[:keep]**, the new slice header would have length 2, but slot 3 in the backing array would still contain a slice header pointing to **data**. The GC may continue tracing that reference and keep the discarded element's byte array alive. **clear** resets the trailing Foo values to their zero values and removes references that are no longer needed. It does not shorten the slice, reduce its capacity, or avoid mutating the array shared by aliases.

In the book's experiment, each of 1,000 elements retains a 1 MiB byte array. The printed **Alloc/1024** values are about 83 KB initially, 1,024,072 KB after allocating the payloads, and still 1,024,072 KB after keeping only two elements and running GC. These are readings from the book's environment, not fixed Go results or predictable RSS values. The point is that stale slice headers in the tail keep those payloads reachable.

To release the old **foos** array as well, copy the elements that must remain into a new array:

```go
kept := make([]Foo, keep)
copy(kept, foos[:keep])
foos = kept
```

The copy still retains the payloads of the two remaining Foo values; it only removes the 998 discarded values from the retained array. Copying allocates new storage and costs work proportional to the number kept. **clear** costs work proportional to the discarded tail but preserves capacity for reuse. Clear only when this code owns the tail and no other alias still needs its data.

## Nil and empty: similar iteration, different representation

```go
var missing []int
nilLiteral := []int(nil)
emptyLiteral := []int{}
emptyMake := make([]int, 0)

fmt.Println(len(missing), len(nilLiteral), len(emptyLiteral), len(emptyMake)) // 0 0 0 0
fmt.Println(missing == nil, nilLiteral == nil, emptyLiteral == nil, emptyMake == nil) // true true false false

missingJSON, _ := json.Marshal(missing)
emptyJSON, _ := json.Marshal(emptyLiteral)
fmt.Println(string(missingJSON)) // null
fmt.Println(string(emptyJSON))   // []
```

All four slices have length zero, can be ranged over with no iterations, and can be used with `append`. The first two forms produce nil slices; the last two produce empty but non-nil slices. Slices cannot be compared to one another with `==`; direct comparison with nil is permitted.

If a function has no elements to return and its contract does not need a separate empty state, nil is often the simplest result. It is the zero value of a slice and avoids constructing a non-nil empty slice just for “defensive” reasons. Use `[]T{}` or `make([]T, 0)` when the API needs to represent “a collection was provided, but it is currently empty.” Check the actual serializer before choosing: `encoding/json` and `encoding/json/v2` have different defaults in Go 1.27.

If you only need to know whether a slice contains elements, check `len`:

```go
func hasItems(values []int) bool {
    return len(values) > 0
}

fmt.Println(hasItems(nil))     // false
fmt.Println(hasItems([]int{})) // false
```

Both a nil slice and an empty slice have length zero, so `values != nil` does not answer “does this slice contain an element?” Check for nil only when the function contract distinguishes “not provided” from “provided but empty.”

A called function can deliberately return a non-nil empty slice when it finds no elements. A nil check then takes the wrong branch:

```go
operations := make([]float32, 0) // an API returning empty rather than nil
fmt.Println(operations != nil)   // true: only says the slice is non-nil
fmt.Println(len(operations) > 0) // false: there are no operations
```

When the returned value is outside your control, such as a value from an external library, `len` works for both nil and empty slices. The same rule applies to maps: use `len(m)` to check whether a map has entries, not `m != nil`.

Import `encoding/json` and `fmt`. The example calls `json.Marshal` directly on `[]int`, ignoring errors only for these specific inputs. General marshaling code must handle errors. In Go 1.27, `encoding/json.Marshal` keeps its v1-compatible defaults: a nil slice becomes `null`, while an empty slice becomes `[]`. The new `encoding/json/v2` package encodes both as an empty array by default; request `null` with `jsonv2.FormatNilSliceAsNull(true)`:

```go
import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"fmt"
)

var missing []int
empty := []int{}

compat, _ := json.Marshal(missing) // null: encoding/json compatibility behavior
modern, _ := jsonv2.Marshal(missing) // []: encoding/json/v2 default
explicitNull, _ := jsonv2.Marshal(missing, jsonv2.FormatNilSliceAsNull(true)) // null
emptyJSON, _ := jsonv2.Marshal(empty) // []

fmt.Printf("%s %s %s %s\n", compat, modern, explicitNull, emptyJSON)
```

The v2 comparison requires Go 1.27 or later. Struct fields with `omitempty`, custom marshalers, or package options can change the output. Follow the API contract and the encoder configuration in use, rather than relying on the internal address of an empty slice. A lint rule that changes `[]T{}` to nil can alter both `s != nil` checks and JSON output, so understand the contract before applying that suggestion automatically. See the [Marshal documentation](https://pkg.go.dev/encoding/json#Marshal), the [`encoding/json/v2` package](https://pkg.go.dev/encoding/json/v2), and the [Go 1.27 release notes](https://go.dev/doc/go1.27#standard_library).

## Compare slice contents according to the contract you need

A slice cannot be compared with another slice using `==`, but the standard `slices` package provides element-wise equality. `slices.Equal` requires comparable elements, checks that the slices have the same length, and then compares elements in index order. Under this function, a nil slice and an empty slice are equal:

```go
left := []string{"go", "db"}
right := []string{"go", "db"}

fmt.Println(slices.Equal(left, right)) // true
fmt.Println(slices.Equal([]int(nil), []int{})) // true
fmt.Println(slices.Equal([]string{"go", "db"}, []string{"db", "go"})) // false
```

This snippet imports `fmt` and `slices`; `slices.Equal` is available from Go 1.21. Two slices with the same elements in a different order are still unequal because comparison stops at the first unequal pair. Floating-point elements use `==`, so `NaN` is not equal to `NaN`. If the element type is not comparable or the application needs a different meaning of equality, provide a comparator with `slices.EqualFunc`:

```go
left := [][]int{{1, 2}}
right := [][]int{{1, 2}}
equalInts := func(a, b []int) bool { return slices.Equal(a, b) }
fmt.Println(slices.EqualFunc(left, right, equalInts)) // true
```

`reflect.DeepEqual` can also recurse through nested slices, but it distinguishes nil from empty and has identity shortcuts and cases such as `NaN`. [Structs](/en/notes/go/structs/) explains those limits. No comparison fits every API: if a slice represents an unordered set, or each element is equal only according to selected domain fields, express that rule with an explicit comparator. Comparing contents is different from checking whether two slices share the same backing array.

## Further detail: addresses, representation, and capacity growth

These details help when reading code or investigating performance; they are not prerequisites for understanding the shared-data examples above.

`&array` points to the entire array, whereas `&array[0]` points to the first element. Their types differ even if printed addresses coincide:

```go
array := [3]int{10, 20, 30}
fmt.Printf("%T %T\n", &array, &array[0]) // *[3]int *int
```

An empty array has no element zero whose address can be taken. On many 64-bit architectures a slice descriptor occupies three words; this representation is not an external storage contract or a reason to construct slices using `unsafe`.

When append exceeds capacity, do not predict the next capacity with an unconditional doubling rule. In the [runtime source checked on 2026-11-08](https://go.dev/src/runtime/slice.go), `nextslicecap` uses a threshold of 256 and transitions towards roughly 1.25× growth for large slices. The required new length and allocator rounding also affect actual capacity. These details can change with versions; application code should depend on sufficient capacity for the result rather than an exact sequence of capacities.

Preallocation can reduce backing-array allocations when an appropriate size is known. Reserving excessive space increases retained memory. Optimize after identifying the workload and the cost that needs reducing.

## Predict before reading the explanation

No concrete memory addresses are needed. For each question, identify shared arrays and the length/capacity that governs the next operation.

**1. Change one bound.** In the append example starting with `scores := make([]int, 3, 5)`, replace `firstTwo := scores[:2]` with `firstTwo := scores[:2:2]`. Is the 30 in `scores` overwritten? Why?

**2. Keep capacity, remove length.** How many elements does this copy?

```go
source := []int{10, 20}
destination := make([]int, 0, 2)
n := copy(destination, source)
```

**3. Reuse or preserve?** You need positive numbers, but must also log the original list afterwards. Should you pass it directly to `positiveInPlace`? Suggest a way to preserve it.

**4. Do two empty collections mean the same thing?** What does `slices.Equal([]int(nil), []int{})` return? Does that result have to be your API's contract?

**Explanations — read after trying:**

1. No. `firstTwo` has capacity 2, so adding a third element requires another array. Writing an existing element before appending would still affect the old array.
2. `n` is zero because the destination length is zero. To copy two elements, create a destination of length 2 or reslice it to length 2 before copying.
3. Not when the original must remain unchanged. Copy the `[]int` before filtering, or build a separate result slice. A good answer explains remaining sharing and additional allocation costs; several implementations are valid.
4. It returns `true`: `slices.Equal` treats nil and empty slices as equal. An API can choose a different contract; normalize the data or use a comparison that expresses it instead of relying on an operation whose meaning is unclear.

The transferable skill is tracking data: which slices hold separate descriptive values, which arrays remain shared, and which operation changes each. That model lets you derive results rather than memorize snippets.

## References

- [Go specification: slices](https://go.dev/ref/spec#Slice_types), [slice expressions](https://go.dev/ref/spec#Slice_expressions), [append and copy](https://go.dev/ref/spec#Appending_and_copying_slices) — language rules.
- *100 Go Mistakes*, Chapter 9, #69, PDF pp.236–238 — the no-spare-capacity case and the race caused by appending into shared spare capacity; read across R0229 and R0237.
- [Go Slices: usage and internals](https://go.dev/blog/slices-intro) — backing-array model and slice usage; its age makes it unsuitable as a promise about today's capacity-growth algorithm.
- [Robust generic functions on slices](https://go.dev/blog/generic-slice-functions) — the Go 1.22 change that clears obsolete tail elements in the `slices` package's delete and compact functions.
- [Go 1.21 release notes: clear](https://go.dev/doc/go1.21#language) — when `clear` was added to the language.
- [slices package: Equal and EqualFunc](https://pkg.go.dev/slices#Equal) — element comparison, ordering, and nil/empty behavior.
- [Runtime slice.go](https://go.dev/src/runtime/slice.go) — implementation details, checked on 2026-11-08.
- [encoding/json.Marshal](https://pkg.go.dev/encoding/json#Marshal) — nil and empty slice encoding.
- [Go 1.27 release notes: `encoding/json/v2`](https://go.dev/doc/go1.27#standard_library), [`encoding/json/v2` package](https://pkg.go.dev/encoding/json/v2) — default behavior and the `FormatNilSliceAsNull` option.
- [Go Code Review Comments: Declaring Empty Slices](https://go.dev/wiki/CodeReviewComments#declaring-empty-slices) — prefer the nil zero value when nil and empty do not need distinct meanings.

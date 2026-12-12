---
title: "Structs: data models, copying, and memory layout"
category: "Go"
tags: ["golang", "structs", "fundamentals"]
description: "A struct groups related values into a named type. A clear struct models data and valid states; the following note adds behavior through methods."
updated: 2026-11-28
translationKey: "go/structs"
---

A user record has an ID, a name, and an activation flag. Passing those values separately makes it easy to mix records or forget which values belong together. A struct gives the group a shape and, when declared with `type`, a name that functions can use.

Grouping data also raises a less visible question: when a record is copied, which changes are independent? This article follows that question from ordinary fields to slices, equality, and memory layout. It assumes variables and functions; [Slices](/en/notes/go/slices/) explains the shared arrays used later. Snippets are independent: put statements in `main`, type declarations at package scope when needed, and import `fmt` for printing. Output comments are expected results, not a record of execution.

## Give related values a shape

```go
type User struct {
    ID int
    Name string
    Active bool `json:"active"`
}

u := User{ID: 1, Name: "An", Active: true}
v := User{2, "Binh", false}
var empty User
fmt.Println(u.Name, v.Name) // An Binh
fmt.Println(empty)          // {0  false}
```

`User` declares three fields and their types. A composite literal supplies values for those fields. The keyed literal for `u` says what each value means; the positional literal for `v` relies on declaration order. If a field is added or reordered, positional construction needs particular care. Keyed literals make construction easier to review and can omit fields, which then receive their zero values.

`var empty User` initializes every field to its zero value: `ID` is 0, `Name` is the empty string, and `Active` is false. The two spaces in the printed record surround the empty string. A zero value is a language initialization rule; whether that record is a valid user is an application decision. A required positive ID, for example, still needs validation.

The text in backticks is a **struct tag**. It is metadata that a library may read. `json:"active"` tells `encoding/json` how to name that field; the tag does not itself execute code or validate a value. Fields starting with an uppercase letter are exported. Libraries in another package normally need exported fields to access this data; a tag on a private field does not make that field public. ORMs and other libraries have their own tag conventions.

A tag is not input validation. `json:"active"` can rename a key during encoding, but it does not guarantee that an ID is valid or a name is nonempty. In this system, models and DTOs hold data, tags, and simple accessors; validation, state transitions, and business rules belong in a service, use case, or handler. This is a project design rule, not a restriction imposed by Go.

## Copy the record or point at the same record

Start with `u := User{ID: 1, Name: "An", Active: true}` from above:

```go
copyUser := u
copyUser.Name = "Lan"
fmt.Println(u.Name) // An

p := &u
p.Name = "Mai"
fmt.Println(u.Name) // Mai
```

The first assignment copies the struct's fields. `copyUser.Name` is a separate field, so replacing its string leaves `u.Name` unchanged. The second assignment copies an address into `p`. Now `p.Name` selects the field of the original record. Go permits `p.Name` as shorthand for `(*p).Name`, so this write changes `u`.

This distinction applies when passing arguments and returning values too: Go copies values. A copied pointer still identifies the same object. A copied struct has separate fields, but those fields can themselves describe shared data.

## A slice field makes copying only partly independent

Suppose an order contains a list of item names:

```go
type Order struct {
    ID    int
    Items []string
}

original := Order{ID: 1, Items: []string{"tea", "cake"}}
copyOfOrder := original
copyOfOrder.ID = 2
copyOfOrder.Items[0] = "coffee"
fmt.Println(original.ID, original.Items) // 1 [coffee cake]

independent := original
independent.Items = append([]string(nil), original.Items...)
independent.Items[0] = "water"
fmt.Println(original.Items) // [coffee cake]
```

After `copyOfOrder := original`, the two `ID` fields hold independent integers. The two `Items` fields hold independent slice descriptors, but those descriptors refer to the same backing array. Writing element zero goes through a descriptor into that shared array. That is why the original ID stays 1 while its first item changes.

The later `append` copies the string elements into separate slice storage for this nonempty input. Replacing `independent.Items[0]` then leaves the original array untouched. This is enough for independent replacement of `[]string` elements. With `[]*Item` or `[][]byte`, the copied elements are pointers or inner slice descriptors; the objects or arrays they refer to may remain shared. A clone operation must decide which parts of the actual data structure need independent storage.

Some structs also have a copying restriction beyond ordinary data sharing. The [sync.Mutex documentation](https://pkg.go.dev/sync#Mutex) forbids copying a mutex after first use. A struct containing one inherits that practical restriction: use a pointer when passing around the existing object, including when choosing [method receivers](/en/notes/go/methods/).

## `==` requires comparable fields

If every field type is comparable, two structs of that type can be compared with `==`. For `User`, equality compares the ID, name, and activation flag. Arrays are comparable when their element type is comparable, so an array field can also participate. A slice, map, or function field makes the struct type non-comparable; `Order` above cannot be compared with `==`.

An interface field needs extra care. The struct type can be comparable, yet a particular comparison can panic because of the interface's contents:

```go
type Label struct { Value any }
a := Label{Value: []int{1}}
b := Label{Value: []int{1}}
// fmt.Println(a == b) // Would panic: the dynamic []int values are not comparable.
_, _ = a, b
```

Here the comparison reaches interface values with the same dynamic type, `[]int`, and that type has no equality operation. See [Interfaces](/en/notes/go/interfaces/) for the dynamic-type model. `any` requires Go 1.18 or later. Comparing pointers instead compares identity: two separately allocated records can have equal fields while their pointers are unequal. Choose whether you need identity, field equality, or a domain-specific comparison before writing the operation.

## `reflect.DeepEqual` compares deeply but does not define domain equality

When a struct contains a slice or map, `==` does not compile. `reflect.DeepEqual(a, b)` recursively walks fields, including unexported ones, so it can help compare structures in tests. But “deeply equal” is a specific technical contract; it does not automatically mean “the same customer” or “the same order” in a domain.

```go
type Customer struct {
    ID         string
    Operations []float64
}

a := Customer{ID: "c-1", Operations: []float64{1}}
b := Customer{ID: "c-1", Operations: []float64{1}}
fmt.Println(reflect.DeepEqual(a, b)) // true
fmt.Println(reflect.DeepEqual([]int(nil), []int{})) // false
```

This snippet imports `reflect` and `fmt`. The two values must have the same type for `DeepEqual` to consider them equal.

`DeepEqual` distinguishes nil slices or maps from non-nil empty ones. Functions are deeply equal only when both are nil. `NaN` is not equal to itself under floating-point comparison, so a value containing `NaN` may not be deeply equal to its own copy. There is also an identity shortcut: the same pointer, map, or slice can be considered equal without comparing all its contents again. These rules help the traversal handle cycles, but they may differ from the contract an API or domain needs.

If runtime equality must follow domain rules, write a comparison function alongside the service or use case and state which fields matter. One system may consider two customers the same record when their IDs match; another may need to compare the full operation history. For test assertions, a library such as [go-cmp](https://pkg.go.dev/github.com/google/go-cmp/cmp) can express expected differences. `DeepEqual` uses reflection and is usually slower than comparing fields directly; measure on real data if it sits on a hot path.

## Write a comparator when you need control over meaning and cost

In the section's final example, the book uses `Customer{ID string, Operations []float64}`. Because `Operations` is a slice, `a == b` does not compile. `reflect.DeepEqual(a, b)` can traverse the slice field and may return `true`, but when the comparison is on a hot path we can make the required comparison explicit:

```go
type Customer struct {
    ID         string
    Operations []float64
}

a := Customer{ID: "c-1", Operations: []float64{1}}
b := Customer{ID: "c-1", Operations: []float64{1}}

equalCustomer := func(a, b Customer) bool {
    if a.ID != b.ID || len(a.Operations) != len(b.Operations) {
        return false
    }
    for i := range a.Operations {
        if a.Operations[i] != b.Operations[i] {
            return false
        }
    }
    return true
}

fmt.Println(equalCustomer(a, b)) // true
```

This function compares IDs, lengths, and elements in order. Because it checks only length, it treats a nil slice and an empty slice as equal; add a nil check if the contract must distinguish them. A `NaN` element is also unequal to itself because the loop uses `==`. The function does not compare everything reflection can see: if `Customer` gains another field, the author must decide whether that field belongs to the equality contract. For slices of comparable elements, first consider [`slices.Equal`](https://pkg.go.dev/slices#Equal) or `slices.EqualFunc`; they already perform sequential comparison, and a custom comparator is needed only when the domain rule differs.

The book measured `reflect.DeepEqual` as about 100 times slower than `==` on its test structs; a custom comparator for a 100-element slice was about 96 times faster than `DeepEqual` in the next benchmark. Those results belong to the author's machine and data types, not a fixed ratio. They show that reflection can be costly, but do not prove that a custom comparator is always faster or more correct. For test assertions, libraries such as [`go-cmp`](https://github.com/google/go-cmp) or `testify` can express differences clearly; before implementing comparison yourself, check whether the standard library already provides the right contract.

## Different names and tags do not imply field mapping

Two defined struct types are distinct, but an explicit conversion can be allowed when their underlying structures match:

```go
type Public struct { Name string `json:"name"` }
type Internal struct { Name string `json:"display_name"` }

p := Public{Name: "An"}
i := Internal(p)
fmt.Println(i.Name) // An
```

For this conversion rule, Go ignores struct tags when comparing the underlying types. Field names, order, and types must still meet the rule; unexported field names also have package identity. Tags still matter to struct type identity in other contexts. Thus this conversion preserves the string as it is. It does not match differently named fields, convert units, apply JSON rules, or validate the result. Those operations need explicit code. The [conversion rules](https://go.dev/ref/spec#Conversions) define the precise conditions.

## Choose a named type when the model is shared

Some data only needs a shape at one location:

```go
done := make(chan struct{})
set := map[string]struct{}{"Go": {}}

report := struct {
    Title string
    Count int
}{Title: "Daily", Count: 3}

_, _, _ = done, set, report
```

The anonymous `report` struct is useful for a one-off DTO or a table of cases. When several functions share the same concept, a named type makes their relationship easier to express.

`struct{}` has no fields and size zero. A `chan struct{}` can express a signal with no payload; a `map[string]struct{}` can represent membership without a meaningful stored value. A defined type based on an empty struct can also provide methods without storing state. These uses do not make the channel or map memory-free: channel metadata, map storage, and keys still occupy memory.

## Layout matters when there are many records

The language model describes fields, while the compiler also has to place them in memory. Alignment constrains the offsets at which values can start. Padding fills gaps needed to satisfy those constraints and the alignment of successive struct values.

```go
type Scattered struct {
    A bool
    B int64
    C bool
}
type Grouped struct {
    B int64
    A bool
    C bool
}

fmt.Println(unsafe.Sizeof(Scattered{}), unsafe.Sizeof(Grouped{}))
fmt.Println(unsafe.Alignof(Scattered{}), unsafe.Offsetof(Scattered{}.B))
// Common targets: sizes 24 and 16; B starts at offset 8.
```

This snippet additionally imports `unsafe`. On a target where `int64` has 8-byte alignment, `Scattered` leaves a gap after the first boolean and more padding at the end; `B` is at offset 8 and the struct is 24 bytes. `Grouped` puts the integer first and keeps the booleans together, so it is commonly 16 bytes. `unsafe.Sizeof` includes padding but not memory referenced by a field; `unsafe.Alignof` reports the required alignment, and `unsafe.Offsetof` reports the byte distance from the start of the struct to a field.

We can follow each byte on that target:

| Struct | Field offsets | Added gaps | Total size |
| --- | --- | --- | --- |
| `Scattered` | `A` at 0, `B` at 8, `C` at 16 | 7 bytes before `B`, 7 bytes at the end | 24 bytes |
| `Grouped` | `B` at 0, `A` at 8, `C` at 9 | 6 bytes at the end | 16 bytes |

`B` needs to start at an address divisible by 8. After the one-byte `A`, the compiler inserts 7 bytes to reach offset 8. After `C`, it rounds the total size up to a multiple of the struct's alignment, which is 8 under this assumption.

The book uses the same calculation with `Foo`:

~~~go
type Foo struct {
	b1 byte
	i  int64
	b2 byte
}
~~~

On a target where `int64` requires 8-byte alignment, `b1` is at offset 0; the compiler inserts 7 bytes so `i` can start at offset 8; `b2` is at offset 16; then 7 trailing bytes make the struct size a multiple of its 8-byte alignment. The result is 24 bytes: 10 bytes of data and 14 bytes of padding. This layout applies to a target under that assumption; it is not a promise that every architecture aligns `int64` the same way. The book has a unit typo where it says `int32 (32 bytes)` and `int64 (64 bytes)`: those numbers are **bits**, corresponding to 4 and 8 bytes. The Go specification guarantees that `int32` is 4 bytes and `int64` is 8 bytes; exact alignment still depends on the implementation and target.

To keep **size** separate from **alignment**, here are the sizes Go guarantees for the numeric types in the book's list:

| Type | Guaranteed size |
| --- | ---: |
| `byte`, `int8`, `uint8` | 1 byte |
| `int16`, `uint16` | 2 bytes |
| `int32`, `uint32`, `float32` | 4 bytes |
| `int64`, `uint64`, `float64`, `complex64` | 8 bytes |
| `complex128` | 16 bytes |

Do not infer from this table that every type always has alignment equal to its size on every target. Exact type alignment can depend on the implementation; query `unsafe.Alignof` on each target you support.

With the current `gc` compiler, struct fields are laid out in declaration order and the compiler inserts padding between them. The specification defines the field order used by positional literals and guarantees some basic sizes and minimum alignment properties, but it does not fix identical physical offsets across every implementation and architecture. Treat layout as implementation- and target-specific, and measure with `unsafe` on each target you support.

Putting fields with larger alignment first is a useful hint for reducing padding, not a rule to apply mechanically. Before reordering fields, consider positional literals, conversions, and code that depends on layout. Smaller structs may help when many records are retained or when fields are traversed densely, but the book's benchmark numbers only describe the author's machine. Measure your workload before calling it an improvement. Runtime memory layout is not a stable serialization format; encode each field deliberately.

The next part of the `Foo` example shows what reordering the fields changes:

~~~go
type CompactFoo struct {
	i  int64
	b1 byte
	b2 byte
}
~~~

Under the same assumption that `int64` requires 8-byte alignment, `CompactFoo` occupies 16 bytes: 8 for `i`, 2 data bytes, and 6 trailing padding bytes. Compared with `Foo` at 24 bytes, each record saves 8 bytes, so an array of 10,000 records falls from about 240,000 to 160,000 bytes. Both types hold the same data, but changing field order can affect positional literals and code that depends on layout. The book's diagram fits four `i` values in a cache line instead of three; this is an illustration, while the actual count depends on cache-line size and the array's starting offset. In the book's benchmark, traversing a slice of 10,000 `Foo` values was about 15% faster after reordering. That result belongs to the author's machine and workload, not a guaranteed speedup. Under the stated assumption, the smaller record does reduce its footprint; measure again in your own program to learn whether it improves speed.

Layout also matters for cache lines when goroutines write nearby fields. Two goroutines may write separate variables without a data race, yet if those variables share a cache line, cache coherence traffic between cores can reduce performance (false sharing). Padding may help a measured case, but it increases the footprint and cache size; collecting local results and combining them later may be easier to reason about. [Concurrency](/en/notes/go/goroutines/) connects this topic to shared data and performance in more depth.

## Reason about a new record

**1.** After `copyOfOrder := original`, would assigning `copyOfOrder.Items = nil` make `original.Items` nil? How does that differ from assigning an element?

**2.** Can a struct containing `[2]int` be a map key? What changes if that field becomes `[]int`?

**3.** What does `reflect.DeepEqual([]int(nil), []int{})` return? Is that necessarily the right answer for your API?

**4.** In the conversion above, can you rename `Internal.Name` to `DisplayName` and expect `Internal(p)` to map the name automatically?

**Answers:**

1. No. The slice fields are separate values. Replacing one descriptor leaves the other descriptor unchanged; writing `Items[0]` instead reaches their shared backing array.
2. Yes, if its other fields are comparable. `[2]int` is comparable. A `[]int` field makes the struct non-comparable, so it cannot be a map key.
3. It returns `false`: a nil collection and a non-nil empty collection are distinct under `DeepEqual`'s contract. Whether an API should distinguish them depends on the meaning of its data; choose or write a comparison that follows that contract.
4. No. The field names would no longer match the illustrated conversion rule. Construct `Internal{DisplayName: p.Name}` explicitly and add any required validation.

The useful habit is to inspect field types before assuming what copying, equality, or conversion means. [Methods](/en/notes/go/methods/) applies the same reasoning to the value a receiver receives.

## References

- [Go specification: struct types](https://go.dev/ref/spec#Struct_types), [comparison operators](https://go.dev/ref/spec#Comparison_operators), [conversions](https://go.dev/ref/spec#Conversions), and [size and alignment guarantees](https://go.dev/ref/spec#Size_and_alignment_guarantees).
- [Go `gc` internal ABI: struct layout](https://go.dev/src/cmd/compile/abi-internal) — implementation-specific field sequence, not a portable layout contract.
- [`unsafe.Sizeof`, `unsafe.Alignof`, and `unsafe.Offsetof`](https://pkg.go.dev/unsafe).
- [`reflect.DeepEqual`](https://pkg.go.dev/reflect#DeepEqual) — deep equality rules, nil/empty values, functions, NaN, and identity shortcuts.
- [Effective Go](https://go.dev/doc/effective_go) — composite literals and data types.
- [sync.Mutex](https://pkg.go.dev/sync#Mutex) — restriction on copying after first use.

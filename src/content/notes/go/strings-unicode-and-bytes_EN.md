---
title: "Go Strings: Bytes, Runes, and Unicode"
category: "Go"
tags: ["golang", "strings", "unicode", "utf-8"]
description: "Trace bytes and runes in Vietnamese text to understand indexing, range, Unicode, substring boundaries, and string building."
updated: 2026-11-28
translationKey: "go/strings-unicode-and-bytes"
---

A name such as `Hân` has three parts we usually call letters: `H`, `â`, and `n`. In UTF-8, however, `â` takes two bytes. If we take the first two elements by slicing the string, we may get half of an encoded character instead of `Hâ`.

To predict the result, distinguish three layers: a **byte** is the data unit in a Go string; a **rune** is a Unicode code point decoded from UTF-8; and a **user-perceived character** can contain one or more code points. Each layer answers a different question.

The code fragments below are independent examples. Put statements inside `main` and add the relevant imports. Code outputs are reasoned from Go's rules; this note does not rerun benchmarks. The table in #39 records figures printed in the book, not measurements from this machine.

## A Vietnamese name can be cut in the middle of a character

Consider the name `Hân`:

```go
name := "Hân"

fmt.Println(len(name))                    // 4 bytes
fmt.Println(utf8.RuneCountInString(name)) // 3 runes

for offset, r := range name {
    fmt.Printf("%d: %U\n", offset, r)
}
// 0: U+0048
// 1: U+00E2
// 3: U+006E
```

Its bytes are:

| Byte offset | Byte | Decoded value |
| ---: | --- | --- |
| 0 | `48` | `H`, U+0048 |
| 1 | `c3 a2` | `â`, U+00E2 |
| 3 | `6e` | `n`, U+006E |

`len(name)` counts four bytes. `utf8.RuneCountInString` decodes them into three runes. In a string `range` loop, the first value is the **byte offset** where a rune begins. That is why the offset after `â` is 3 rather than 2.

Now replace iteration with the slice expression `name[:2]`:

```go
name := "Hân"
byBytes := name[:2]
byRunes := string([]rune(name)[:2])

fmt.Printf("%q, valid UTF-8: %v\n", byBytes, utf8.ValidString(byBytes))
fmt.Printf("%q\n", byRunes)
// "H\xc3", valid UTF-8: false
// "Hâ"
```

`name[:2]` selects byte offsets 0 and 1. The byte at offset 1 is only the start of the UTF-8 encoding for `â`; the next byte, `a2`, is left out. The result is still a valid Go string value, but its bytes are no longer valid UTF-8. By contrast, `[]rune(name)` first decodes the string into code points, so its second element is the complete rune `â`. This is useful when ordinal rune indexing is truly needed; it scans the string and creates a slice, taking O(len(name)) time and additional space proportional to the rune count. If only one rune is needed, `range` can scan to its offset without creating the whole slice.

If the data is guaranteed to be ASCII, each ASCII character occupies exactly one byte, so byte offsets also match ASCII positions; in that case, `s[i]` gives the byte containing the rune at position `i`. Do not extend that assumption to arbitrary UTF-8 text.

## A string is an immutable sequence of bytes

In Go, a `string` is a byte sequence whose length cannot be changed after it is created. We cannot assign to one byte inside a string as we can with `[]byte`. The string type does not validate that its bytes form valid UTF-8; it can also contain binary data or malformed byte sequences.

Common Go implementations model a string value with a pointer to byte storage and a length. This model helps explain why a substring can keep a large source allocation alive, but the layout is an implementation detail; programs should rely only on the language contract that a string is an immutable byte sequence.

Most programs use strings to represent UTF-8 text. That is a useful convention, but it is not a constraint enforced by the type. String literals written directly in source code are UTF-8 encoded; a byte escape such as `"\xff"` can still produce an invalid byte. When handling content from a file, socket, or other external input, check the encoding assumption at the system boundary if the application depends on valid UTF-8.

Three basic operations have precise meanings:

- `len(s)` returns the number of bytes.
- `s[i]` returns the byte at byte offset `i`; its type is `byte`.
- `s[low:high]` slices by byte offset, and `high` must not exceed `len(s)`.

None of these operations finds Unicode character boundaries for you.

## Unicode, UTF-8, bytes, and runes are different concepts

A **character set** identifies the repertoire of characters that can be represented; an **encoding** specifies how they become bytes. Unicode assigns a **code point** to each value in its code space. For example, `H` is U+0048 and `â` is U+00E2; UTF-8 is an encoding that maps code points to bytes. In valid UTF-8, one code point uses between one and four bytes.

In Go, `rune` is an alias for `int32`. When UTF-8 text is decoded, each rune holds a code point value. A rune is not a special character struct, and it does not retain the byte offset or original spelling of the text.

| Layer | Example | Question it answers |
| --- | --- | --- |
| Byte | `c3 a2` | Which bytes are stored in the string? |
| Rune / code point | U+00E2 | Which Unicode value does this UTF-8 sequence decode to? |
| Grapheme cluster | `e` + combining acute accent | Which span does a reader usually treat as one writing unit? |

These two spellings often look the same:

```go
composed := "é"         // U+00E9
decomposed := "e\u0301" // U+0065 followed by U+0301

fmt.Println(composed == decomposed) // false
fmt.Println(len(composed))          // 2 bytes
fmt.Println(len(decomposed))        // 3 bytes
fmt.Println(utf8.RuneCountInString(composed))   // 1 rune
fmt.Println(utf8.RuneCountInString(decomposed)) // 2 runes
```

String comparison checks byte sequences; it does not compare how two strings look on screen. If a system must treat canonically equivalent Unicode spellings as equal, normalize both to the same form before comparison, such as NFC:

```go
composed := "é"
decomposed := "e\u0301"
sameCanonicalText :=
    norm.NFC.String(composed) == norm.NFC.String(decomposed)
fmt.Println(sameCanonicalText) // true
```

`norm` is in the external `golang.org/x/text` module; the project must add that module before using this example.

Normalization handles only canonical Unicode equivalence. It does not automatically handle uppercase and lowercase, language-specific sorting, look-alike characters, or every search rule. Normalize only when the application’s rules require it, and apply that rule consistently where values are compared or used as keys.

## One rune is not always one user-perceived character

`[]rune(s)` and `utf8.RuneCountInString(s)` operate on decoded code points. They do not count grapheme clusters. For example, the letter `e` followed by a combining acute accent contains two runes but is usually read as one accented letter. The emoji `👩‍💻` contains code points for woman, a zero-width joiner, and laptop; many environments display the sequence as one emoji cluster.

Grapheme boundaries follow Unicode segmentation rules and can also depend on how an application uses text. Rune counts are appropriate for counting code points or iterating Unicode values. They are not enough to move a text cursor, enforce a user-visible character limit, or remove an emoji as a single displayed unit. Those operations need grapheme segmentation as defined by Unicode Text Segmentation.

## Iterate over bytes or use range?

Use an index loop when the task is byte-oriented, such as parsing an ASCII protocol or searching for a delimiter known to be ASCII:

```go
name := "Hân"
for i := 0; i < len(name); i++ {
    fmt.Printf("%d: %02x\n", i, name[i])
}
```

This loop runs four times for `Hân`. It does not decode UTF-8; when it reaches byte `c3`, it does not combine it with `a2` to form the rune `â`.

A subtler mistake is to range over the string but use the returned index to read one byte:

```go
name := "Hân"
for i := range name {
    fmt.Printf("%c", name[i])
}
// HÃn
```

`range` supplies only the starting byte offsets of the runes: `0`, `1`, and `3`. Reading `name[i]` gets the first byte at each offset; for `â`, byte `0xc3` prints as `Ã`, while the following byte `0xa2` is never read. Use the second value returned by string `range` when you want to print each rune.

Use `range` when you need each rune and its byte offset:

```go
name := "Hân"
for offset, r := range name {
    fmt.Printf("byte %d: %U\n", offset, r)
}
```

For `Hân`, it produces three iterations: `(0, 'H')`, `(1, 'â')`, and `(3, 'n')`. If only the rune matters, write `for _, r := range name`. If you need the **ordinal rune index**, maintain a separate counter; the index returned by `range` remains a byte offset.

If a string contains invalid UTF-8, `range` yields `utf8.RuneError` (`U+FFFD`) for an invalid sequence and advances by one byte. If the data contract says “must be valid UTF-8,” validate it instead of letting replacement characters hide the problem:

```go
raw := string([]byte{'A', 0xff, 'B'})
fmt.Println(utf8.ValidString(raw)) // false

for offset, r := range raw {
    fmt.Printf("%d: %U\n", offset, r)
}
// 0: U+0041
// 1: U+FFFD
// 2: U+0042
```

`utf8.RuneCountInString` also counts an invalid byte as a replacement rune; it is not a validity check. Use `utf8.ValidString` when validity matters.

## Byte slicing is safe only at UTF-8 boundaries

Byte offsets are useful for reading protocols or cutting a token at a known byte position. **If the source string is valid UTF-8**, both endpoints must be rune boundaries for a non-empty slice to remain valid. If the source already contains invalid bytes, choosing valid endpoints cannot repair the invalid bytes inside the slice. An arbitrary offset can fall between two bytes of the same encoding, as `name[:2]` did above. You can check the result with `utf8.ValidString`, but that does not tell you whether the cut makes sense for the text.

If you need the first several runes, iterate until the boundary after rune `n`, or convert to `[]rune` when the input is small and ordinal indexing is the clear goal. If you need a count of “visible characters,” use grapheme segmentation. These operations use different units and have different costs; do not substitute one for another.

## TrimRight takes a character set; TrimSuffix takes a suffix

Trim functions are easy to misuse because two similarly named functions give their second argument different meanings:

```go
s := "123oxo"

fmt.Println(strings.TrimRight(s, "xo"))  // "123"
fmt.Println(strings.TrimSuffix(s, "xo")) // "123o"
```

`TrimRight` treats `"xo"` as a **set of runes to remove**. It walks backward from the end, removes `o`, then `x`, then the preceding `o` because all three belong to the set. The remaining string is `"123"`.

`TrimSuffix` checks only whether the exact substring `"xo"` occurs at the end. `"123oxo"` ends with `"xo"`, so it removes those final two runes and leaves `"123o"`. Similarly, `TrimLeft` takes a cutset while `TrimPrefix` takes one exact prefix; `Trim` removes a cutset from both ends.

Choose `TrimSuffix` or `TrimPrefix` to remove a fixed delimiter or suffix. Choose `TrimRight`, `TrimLeft`, or `Trim` to remove any rune from a set or anything matching a predicate. Include repeated boundary characters in an example to confirm the behavior you intend.

## Build many fragments without copying every growing prefix

Strings are immutable, so concatenation produces a new string value in the language model. When fragments are appended one at a time to an increasingly long result in a loop, an implementation may copy the growing prefixes repeatedly; the total copied data can approach quadratic growth in the number of fragments. This differs from a few fixed concatenations, where `+` is clear and often the right choice.

For many fragments, `strings.Builder` collects writes in a growing buffer:

```go
parts := []string{"Hello", " ", "Hân"}

totalBytes := 0
for _, part := range parts {
    totalBytes += len(part)
}

var b strings.Builder
b.Grow(totalBytes)
for _, part := range parts {
    b.WriteString(part)
}

greeting := b.String()
fmt.Println(greeting) // Hello Hân
```

`len(part)` counts bytes, so the sum is the number of bytes to write. `Grow(n)` guarantees room for at least the next `n` bytes without growing the buffer during those writes. If the final size is unknown, Builder still works without `Grow`; it grows as needed.

Choose a write method based on the value being appended:

| Data | Method |
| --- | --- |
| `[]byte` | `Write(p)` |
| One byte | `WriteByte(c)` |
| One rune encoded as UTF-8 | `WriteRune(r)` |
| One string | `WriteString(s)` |

`Builder.WriteString` returns the number of bytes written and an `error` because it satisfies the `io.StringWriter` interface. `strings.Builder` itself always returns `len(part), nil`, so it can be called as a statement without discarding a possible error.

The zero value of Builder is ready to use. Do not copy a Builder after writing to it. Since it is mutable state, do not let multiple goroutines write to it concurrently without synchronization. For two or three fixed fragments, `a + b + c` is often easier to read. Choose Builder and Grow for repeated concatenation or when measurement shows allocation is a problem.

### The book’s benchmark is workload-specific

The author compares three ways to join a slice of 1,000 strings, each 1,000 bytes long: `+=` in a loop, Builder without `Grow`, and Builder preallocated for the total byte count. The middle column is the benchmark iteration count (`b.N`), not an allocation count.

| Method | Benchmark iterations | Time per operation |
| --- | ---: | ---: |
| `+=` in a loop | 16 | 72,291,485 ns/op |
| Builder, no `Grow` | 1,188 | 878,962 ns/op |
| Builder with `Grow` | 5,922 | 190,340 ns/op |

In the book’s run, the `Grow` version took about 99% less time than `+=` and 78% less than Builder without preallocation. These figures belong to one workload and environment; they do not promise the same speedup everywhere. The book offers “more than five strings” as a rule of thumb, not a language or library threshold. Use it as a prompt to benchmark; for a few fixed fragments, prefer the clearer expression.

## Keep data as bytes when the operation is byte-oriented

I/O commonly returns `[]byte`. If the goal is to trim whitespace or search for a substring, the `bytes` package has corresponding operations; there is no need to convert to a string and back merely to call an equivalent helper. Both approaches below produce the same contents, but the second keeps the data as bytes throughout trimming:

```go
raw := []byte("  query \n")
throughString := []byte(strings.TrimSpace(string(raw)))
asBytes := bytes.TrimSpace(raw)

fmt.Printf("%q\n", throughString) // "query"
fmt.Printf("%q\n", asBytes)       // "query"
```

The first path converts bytes to a string, trims into a result, and converts back to bytes. It can introduce extra copies and allocations. The compiler has optimizations for some conversions in specific contexts, so syntax alone does not determine an exact allocation count; staying in the byte domain makes the intent clear and avoids conversions that the program does not need.

The `bytes` package provides many operations parallel to `strings`, so a workflow can often stay in `[]byte`:

| Operation | With a string | With a byte slice |
| --- | --- | --- |
| Trim whitespace | `strings.TrimSpace` | `bytes.TrimSpace` |
| Search for a substring | `strings.Contains` | `bytes.Contains` |
| Find the first position | `strings.Index` | `bytes.Index` |
| Split on a delimiter | `strings.Split` | `bytes.Split` |
| Count occurrences | `strings.Count` | `bytes.Count` |

Changing types merely to call an equivalent operation adds work and obscures ownership. Convert to a string when the content must pass through a string-taking API; convert back when the result must be a byte slice.

Converting `[]byte` to string preserves the observable string value even if the slice is changed later:

```go
data := []byte{'a', 'b', 'c'}
snapshot := string(data)
data[1] = 'x'
fmt.Printf("%s / %s\n", snapshot, data)
// abc / axc
```

The string does not change to `axc`; the byte slice is the value that changed. The compiler may avoid some copies in specific contexts, but it must preserve the observable result.

```go
buffer := []byte(" Hân ")
trimmed := bytes.TrimSpace(buffer)

trimmed[0] = 'h'
fmt.Printf("%q\n", buffer) // " hân "
```

`bytes.TrimSpace` returns a subslice of `buffer`; it does not allocate independent storage for the trimmed result. Therefore, changing `trimmed[0]` also changes the corresponding byte in `buffer`. If the result must outlive the source buffer or have independent ownership, clone it:

```go
owned := bytes.Clone(bytes.TrimSpace(buffer))
```

Converting `[]byte` to string gives a string with the corresponding contents; later slice mutations cannot change the string’s value. Converting a string to `[]byte` gives a slice that can be modified independently under the language semantics. The compiler may avoid some copies in specific contexts, such as map lookup, but those are compiler optimizations rather than language guarantees. Choose the type based on ownership and the operation; optimize conversions only after measuring.

## A short substring can keep a large source string alive

A string slice selects a range by byte offset. In the current Go implementation, substrings commonly share the source string’s byte storage. Keeping a small substring can therefore keep a much larger source allocation reachable. That is an implementation choice, not a promise about string representation in the language specification.

Suppose a log line is several megabytes long, but the program keeps only a 36-byte ASCII UUID at the start. If the UUID must outlive the log line, make a small independent copy:

```go
func extractID(line string) string {
    // Assume the format guarantees a 36-byte ASCII UUID at the start.
    if len(line) < 36 {
        return ""
    }
    return strings.Clone(line[:36])
}
```

`strings.Clone`, added in Go 1.18, creates a fresh string copy; the package documentation names retaining a small substring of a much larger string as a use case. Before it existed, `string([]byte(sub))` was a common way to force a detached copy, but `strings.Clone` states that intent directly. For `[]byte`, `bytes.Clone` serves the analogous purpose. Cloning costs a copy and allocation; do not clone every short substring. Detach data when its lifetime allows the large string to be released and retention is measured or otherwise well established.

Because string slicing uses byte offsets, index 36 is safe in this example because the UUID is ASCII. If the format contains arbitrary UTF-8, 36 bytes may not end on a rune or character boundary.

## Chapter recap: choose the right unit and ownership

- A `rune` holds a Unicode code point; it is not always one user-visible grapheme.
- Ranging over a string returns byte offsets and runes. Use the rune value to read text; convert to `[]rune` only when ordinal indexing is needed and its extra storage is acceptable.
- `TrimRight`/`TrimLeft` take rune cutsets; `TrimSuffix`/`TrimPrefix` take exact suffixes or prefixes.
- Repeated concatenation in a loop may copy growing prefixes. Builder collects writes, and `Grow` takes a byte capacity.
- When data is already `[]byte`, prefer the corresponding `bytes` operation; remember that many results are subslices sharing the original storage.
- A substring can keep a large source string alive. Use `strings.Clone` when lifetimes need to be separated, not by default for every slice.

## Check yourself: choose the unit before operating on text

Given `s := "Hân"`:

1. What is `len(s)`? How many runes are there?
2. Is `s[:2]` equal to `"Hâ"`?
3. At which byte offset do the first two code points end?
4. Is `len` or `[]rune` sufficient for a limit on user-visible characters?

**Answer:** `len(s)` is 4 bytes, while `utf8.RuneCountInString(s)` is 3 runes. `s[:2]` selects the first two bytes: `H` and the leading byte `c3` of `â`, so the result is not valid UTF-8. The first two runes end at byte offset 3; use `string([]rune(s)[:2])` or iterate until offset 3. Neither byte count nor rune count always equals the number of graphemes a user sees, so a user-interface limit needs grapheme segmentation.

Before operating on a string, ask which layer the task concerns: protocol bytes, text runes/code points, or graphemes the reader perceives. Choosing the right layer gives you the right index, function, and validation.

## References

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 5, PDF pp. 133–145.
- [The Go language specification: strings, conversions, and range](https://go.dev/ref/spec).
- [Strings, bytes, runes and characters in Go](https://go.dev/blog/strings).
- The [unicode/utf8 package](https://pkg.go.dev/unicode/utf8), [strings package](https://pkg.go.dev/strings), and [bytes package](https://pkg.go.dev/bytes).
- The [io package](https://pkg.go.dev/io) and [io.StringWriter](https://pkg.go.dev/io#StringWriter) for the `WriteString` method contract.
- [Unicode Text Segmentation, UAX #29](https://unicode.org/reports/tr29/).
- The [golang.org/x/text/unicode/norm package](https://pkg.go.dev/golang.org/x/text/unicode/norm) for Unicode normalization.
- [Compiler optimizations for strings and []byte](https://go.dev/wiki/CompilerOptimizations).

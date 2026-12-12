---
title: "Dynamic memory APIs: malloc, free, realloc, and lifetime"
category: "Operating System"
tags: ["memory", "malloc", "heap", "allocation", "C"]
description: "Trace ownership and lifetime from malloc/free through overflows, use-after-free, realloc failure, and the boundary between an allocator and the kernel."
updated: 2026-10-29
translationKey: "operating-system/dynamic-memory-api"
---

A program often needs memory whose size or lifetime is known only at runtime. A dynamic-allocation API can provide such a region, but the caller must manage its **size, contents, ownership, and expiration time**. Most bugs do not occur at the `malloc` call; they occur when we make a wrong assumption about one of those four things.

## Stack and heap are two ways to manage lifetime

In the usual C teaching model, a local variable without `static` has **automatic storage duration**: its lifetime is tied to a function call or block. The compiler commonly places it in a stack frame and reclaims it when execution leaves the scope.

```c
int *dangling(void) {
    int value = 42;
    return &value;  // wrong: value's lifetime ends when the function returns
}
```

Returning a pointer does not extend `value`'s lifetime. Reading or writing through it after the function returns is an error, even if one run happens to show `42`.

With the heap, the program requests memory at runtime and decides when the region is no longer needed:

```c
int *make_value(void) {
    int *value = malloc(sizeof *value);
    if (value == NULL) return NULL;
    *value = 42;
    return value;  // the heap region remains alive after the function returns
}
```

The caller receives responsibility for managing this region and must eventually release it. “Stack” and “heap” are useful models for understanding lifetime; a compiler and runtime can implement them differently. In C, storage duration and the ownership contract matter more than guessing a physical address.

## `malloc`: request the right number of bytes and check the result

`malloc(size)` requests a region of `size` bytes. On success it returns a pointer to uninitialized storage; on failure it returns `NULL`. The region has alignment suitable for types with fundamental alignment under the allocator's contract; over-aligned types need an appropriate API. `malloc` does not fill the memory with zero and does not call an object's constructor. Zero-size behavior differs between standards and libraries, so handle it separately instead of treating the result as an accessible object.

For an array, multiply the number of elements by the size of an **element**, not by the size of a pointer:

```c
#include <stdint.h>
#include <stdlib.h>

int *make_items(size_t count) {
    if (count == 0 || count > SIZE_MAX / sizeof(int)) return NULL;
    int *items = malloc(count * sizeof *items);
    return items; // the caller checks NULL and initializes elements before reading
}
```

The caller still has to check the returned pointer before using it.
This helper chooses `NULL` when `count == 0`; another API may treat an empty array as success. If the application needs to distinguish an empty array from allocation failure or overflow, return a separate status instead of inferring everything from the pointer.

`sizeof *items` is the size of one `int`, even though `items` is a pointer. By contrast, `sizeof items` is only the size of the pointer—often 4 or 8 bytes on common ABIs—not the region that `malloc` allocated.

The size multiplication can overflow before `malloc` sees the result. If `count * sizeof *items` exceeds `SIZE_MAX`, the calculation may wrap to a small number; the allocator then gets too little memory while the loop still writes `count` elements. Check first:

The condition `count <= SIZE_MAX / sizeof *items` must hold before multiplication; the function above checks it before calling `malloc`.

If an array should be zero-initialized, `calloc(count, sizeof *items)` allocates space and sets its bytes to zero. Do not treat this as a substitute for initialization according to the application's logic: on every possible C representation, an all-zero bit pattern is not necessarily the value we want for every object type. For portable size calculations, still check multiplication explicitly; some libraries such as glibc also detect overflow in `calloc`.

A C string needs room for its terminating `\0` byte. If `s` contains the five characters `hello`, `strlen(s)` is 5, but `strcpy` writes six bytes:

```c
#include <stdlib.h>
#include <string.h>

char *copy_string(const char *s) { // assume s is a valid C string
    size_t bytes = strlen(s) + 1;
    char *copy = malloc(bytes);
    if (copy == NULL) return NULL;
    memcpy(copy, s, bytes);
    return copy;
}
```

Allocating `strlen(s)` bytes is one byte short. The error may not crash immediately; the program has written outside its allocated region, so its behavior is no longer guaranteed.

In C, a `void *` result from `malloc` converts automatically to a pointer to an object, so a cast such as `(int *)malloc(...)` is unnecessary. This rule differs in C++; this is C code, and the language rules should not be mixed.

## `free`: release a region according to ownership, not every pointer

When the region is no longer used, call `free` with the exact base pointer returned by a successful `malloc`, `calloc`, or `realloc`. If `realloc` fails, the old pointer remains valid to use or free. The allocator tracks the size and metadata; the caller does not pass a size to `free`.

`free(NULL)` does nothing. But freeing a pointer into the middle of a region, a pointer to a local variable, an unallocated pointer, or the same block a second time is an error. After a block is released, every alias to it is unsafe:

```text
owner ─┐
       ├──> region X
alias ─┘
   free(owner)
       ↓
alias still contains an address, but region X's lifetime has ended
```

Assigning `owner = NULL` can prevent that particular variable from being reused; it cannot find and clear other copies. A clear ownership design is better: one place is responsible for freeing the region, while other places borrow it for a defined period.

## Common errors and how to trace them

| Error | Example cause | Consequence |
| --- | --- | --- |
| Destination was never allocated | Call `strcpy(dst, src)` while `dst` does not point to writable storage | Write through an invalid address |
| Too little memory | Allocate `strlen(s)` instead of `strlen(s) + 1` | Write past the region when copying `\0` |
| Read before initialization | Call `malloc`, then read a field that was never assigned | An indeterminate value; its use can lead to undefined behavior |
| Memory leak | Lose the last pointer to a still-allocated region | The region cannot be released while the program continues |
| Use-after-free | Use an alias after the owner calls `free` | Read expired data or data already reused for something else |
| Double free / invalid free | Call `free` twice or pass the wrong pointer | Heap metadata may be corrupted; behavior is undefined |

A garbage collector reclaims objects that are unreachable under the runtime's rules; if the program accidentally keeps a reference it no longer uses, the region remains reachable and can still leak. For a short-lived process, the kernel reclaims its entire address space when the process exits. That does not replace clear ownership in a long-running program, and it does not fix use-after-free errors that happen before exit.

## `realloc`: resize without losing the old pointer

`realloc(p, new_size)` may grow a region in place or allocate a new region, copy the old contents, and return a new address. On success, use the returned pointer; the old pointer is no longer a handle for accessing the region. If a request for a positive size fails, the old region remains intact so the program can recover or try another approach.

`realloc` preserves the first `min(old_size, new_size)` bytes. If an allocation holding two integers grows to hold four, the first two elements remain, but the two added elements are **uninitialized**; write values to them before reading. If four elements shrink to two, the last two are no longer part of the allocation. Do not rely on whether the allocator can grow the region in place or must move it.

Store the result in a temporary pointer:

```c
#include <stdint.h>
#include <stdlib.h>

int resize_items(int **items, size_t *capacity, size_t new_capacity) {
    if (new_capacity == 0) {
        free(*items);
        *items = NULL;
        *capacity = 0;
        return 1;
    }
    if (new_capacity > SIZE_MAX / sizeof **items) return 0;

    int *tmp = realloc(*items, new_capacity * sizeof **items);
    if (tmp == NULL) return 0; // *items remains valid if allocation fails
    *items = tmp;
    *capacity = new_capacity;
    return 1;
}
```

The function assumes that `items` and `capacity` point to valid state. The zero-capacity branch frees explicitly instead of relying on `realloc(p, 0)`. Assigning directly to `*items = realloc(*items, ...)` loses the old pointer if allocation fails; the old region still exists, but the program no longer has a way to access or free it.

`realloc(NULL, n)` works as a new allocation. Do not use `realloc(p, 0)` as an implicit free because C23 defines this case as undefined behavior. To release memory, call `free(p)` explicitly and then set the owning variable to `NULL`.

## An allocator API is not a system call

`malloc`, `free`, `calloc`, and `realloc` are library functions. An allocator commonly keeps a larger region in the address space and divides it into smaller blocks; many `malloc` calls can be served without entering the kernel. So the path is more like:

```text
application → malloc/free → userspace allocator → when needed → kernel memory API
```

An allocator manages blocks in userspace and requests more space from the kernel when needed. On Linux, one common mechanism is `mmap`: the kernel creates a page-based mapping backed by a file or anonymous memory; `munmap` removes it. A small `malloc` usually gets a block from an allocator-managed arena rather than making a separate system call. The allocation threshold and when pages are returned depend on the allocator, libc, and kernel. Applications should use `malloc`/`free` and avoid changing mappings owned by the allocator.

Calling `free` does not guarantee that RSS falls immediately. The allocator may keep blocks or pages for later allocations; releasing an object, returning a page to the kernel, and reducing resident RAM are three different events. The note on [how allocators manage free space](/en/notes/operating-system/memory-allocation/) goes deeper into free lists, fragmentation, and why free space may not return to the OS.

## Debuggers and sanitizers help find bugs; they do not prove correctness

Successful compilation shows that the compiler accepted the syntax and types it checks. It does not prove that a pointer is valid, a region is large enough, or its lifetime is still active. A run without a crash does not make an out-of-bounds access safe.

- A **debugger** such as GDB can stop at a failure and inspect variables and the stack trace; it does not detect every lifetime error by itself.
- **AddressSanitizer** can detect many errors, including out-of-bounds access, use-after-free, double free, and invalid free, when running an instrumented build.
- **Valgrind/Memcheck** tracks memory accesses and uses of uninitialized values, usually by running the program under the tool.

Each tool has its own scope, cost, and limits. A clean report from one run does not prove the program correct; combine tools with ownership checks, boundary cases, and allocation-failure handling.

## Read errors with GDB and Memcheck

Chapter 14's exercises deliberately create bugs so you can learn to interpret signals and tool reports. Separate **what C guarantees** from what is commonly observed on Unix: an invalid access is undefined behavior, so a program may stop, print a value that looks plausible, or corrupt other data.

### A null pointer: where is the fault, and what do tools say?

```c
#include <stdio.h>

int main(void) {
    int *p = NULL;
    printf("%d\n", *p); // dereference NULL: undefined behavior
}
```

On common systems, running `./null` usually ends with a segmentation fault. Compile with `-g` to retain source information, then open GDB:

```sh
cc -g -O0 -Wall -Wextra null.c -o null
gdb ./null
(gdb) run
(gdb) bt
(gdb) frame 0
(gdb) list
(gdb) print p
```

GDB commonly stops on the `*p` line because the process received `SIGSEGV`; `bt` shows the call chain that led to the failing frame. Valgrind Memcheck commonly reports an invalid read at address `0x0`. Exact wording and signals depend on the compiler, architecture, and operating system; do not define a C bug by “it segfaulted this time.”

To see the Memcheck report as in the exercise, run `valgrind --leak-check=yes ./null`. The leak option does not make the dereference safe; it asks Valgrind to check for leaks when the program exits as well.

### A leak, out-of-bounds write, use-after-free, and invalid free

| Exercise | Program behavior | What Memcheck commonly detects | How to interpret it |
| --- | --- | --- | --- |
| Allocate without `free` | The program usually runs to exit; the OS reclaims the process address space when the process ends | A lost block may be reported as `definitely lost`; a block still pointed to may be `still reachable` | GDB does not automatically diagnose leaks. Check what owners/references remain and whether a long-running program can accumulate leaks |
| `data = malloc(100 * sizeof *data); data[100] = 0;` | Valid indices are `0..99`; element `100` is just beyond the region, so behavior is undefined | Commonly reports an `Invalid write` after the heap block | The fact that the write does not crash does not make the out-of-range index valid |
| Read `data[i]` after `free(data)` | The block's lifetime ended; the allocator may leave its bytes alone, reuse them, or change them | Commonly reports an `Invalid read` from a freed block | The old value may still print, but it is no longer a guaranteed program result |
| Call `free(data + 1)` | `free` received a pointer other than the base pointer returned by the allocator; behavior is undefined | Reports an invalid free, often with allocation and free locations | The allocator may abort or corrupt its state; Memcheck can help find the bug before it causes distant corruption |

For leaks, distinguish “the block is still reachable” from “all paths to the block were lost.” The exercise teaches ownership errors; it does not guarantee that a short-lived process prints exactly one leak line. For invalid accesses, Memcheck marks freed blocks unaddressable and can report illegal reads and writes; GDB helps inspect the state at a stop but does not replace heap checking.

### `realloc` and vectors: how should capacity grow?

If a vector grows by exactly one element per append, it may request a new region and copy around `1 + 2 + … + n` elements, or `O(n²)` total work when it must move frequently. An allocator may sometimes extend a region in place, but that is not a guarantee. Growing geometrically, for example by doubling capacity, gives `O(n)` total copying for `n` appends and amortized `O(1)` per append; in return, the vector keeps some unused capacity and occasional appends take `O(n)`.

```c
#include <stdint.h>
#include <stdlib.h>

if (size == capacity) {
    if (capacity > SIZE_MAX / 2) return 0;
    size_t next = capacity ? capacity * 2 : 4;
    if (next > SIZE_MAX / sizeof *data) return 0;

    int *tmp = realloc(data, next * sizeof *data);
    if (tmp == NULL) return 0; // data still owns the old region
    data = tmp;                // the region may have moved
    capacity = next;
}
data[size++] = value;
```

This example assumes `data`, `size`, and `capacity` are consistent and that `size < capacity` after growth. Recompute any pointers into vector elements after `realloc`, since the region may move. Check byte-count multiplication for overflow before calling the allocator.

| Structure | Indexed access | Append | Costs and trade-offs |
| --- | --- | --- | --- |
| Dynamic vector | `O(1)` | Amortized `O(1)` with geometric growth; occasional `O(n)` | Contiguous data and good locality; keeps spare capacity, and some growths copy elements |
| Linked list with a tail pointer | `O(n)` to reach index `i` | `O(1)` to link a new node | Avoids moving the whole sequence, but each node has pointers/metadata, traversal follows pointers, and locality is often poorer |

Compare performance with the same workload and measurement method: element count, append count, access pattern, allocator, cache state, and time. Valgrind helps find memory bugs; it is not a performance benchmark because instrumentation changes speed substantially. Growing a `realloc` region by one byte at a time is not a fair basis for concluding that every vector is slow; compare a suitable capacity strategy.

### Turn one debugging session into a reusable skill

Practice this loop: record an input that reproduces the bug → compile with symbols (`-g`) → run the debugger and inspect `bt`/variables in the current frame → run Memcheck to identify the invalid access → fix ownership or boundaries → repeat with edge cases. `--leak-check=yes` focuses on leak reporting; invalid-access reports commonly include the read/write type, size, stack trace, and related block. GDB shows the path to the stop; Memcheck tracks addressability and value definition. Neither tool proves correctness just because one run is clean.

## Check your understanding

**Why might `sizeof(items)` return 8 when an array contains ten `int` values?** `items` is a pointer; use `count * sizeof *items` for the requested region, after checking that multiplication does not overflow.

**Why is `malloc(strlen(s))` not enough for `strcpy`?** `strlen` does not count the `\0` byte; `strcpy` writes it too.

**`realloc` failed; was the old region freed?** For a positive new size, no. If the result is assigned directly to the owning pointer, the program loses the handle to a region that is still valid.

**Does `free(p)` set every alias to `NULL` or immediately return RAM to the OS?** Neither. Aliases still contain an invalid address, and the allocator may retain the region for reuse.

## Further reading and sources

Continue with [how allocators manage free space](/en/notes/operating-system/memory-allocation/) to connect the API contract to free lists, fragmentation, and block allocation. This note follows *Operating Systems: Three Easy Pieces*, chapter 14, §§14.1–14.7, supplied PDF pages 141–148; questions 1–9 on GDB, Valgrind, allocation bugs, and a `realloc` vector are mapped from PDF pages 150–151. Specific run results are not claimed because the sample programs were not compiled or executed.

Also consult the [Linux man-pages for `malloc(3)` and `realloc(3)`](https://man7.org/linux/man-pages/man3/realloc.3.html), [`mmap(2)`](https://man7.org/linux/man-pages/man2/munmap.2.html), [Clang AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html), the [GDB manual](https://sourceware.org/gdb/current/onlinedocs/gdb.html), and the [Valgrind Memcheck manual](https://valgrind.org/docs/manual/mc-manual.html). glibc/Linux-specific behavior is labeled as such; allocator thresholds and overcommit behavior are not universal OS rules.

---
title: "From Source to Executable: Compiler, Assembler, and Linker"
category: "Operating System"
tags: ["linux", "build", "compiler", "linker"]
description: "Trace preprocessing, compilation, assembly, and linking; identify symbols, object files, and errors at each stage."
updated: 2026-10-28
translationKey: "operating-system/compiler-assembler-linker-pipeline"
---

A build command often hides several stages. For C, a compiler driver such as `cc` commonly coordinates preprocessing, compilation, assembly, and linking. Depending on the options, the driver may combine or hide some steps; in conversation, “compiler” often refers to the whole toolchain.

```sh
cc -E hello.c -o hello.i   # stop after preprocessing
cc -S hello.c -o hello.s   # stop after producing assembly
cc -c hello.c -o hello.o   # create an object, but do not link an executable
cc hello.o -o hello        # link an executable
```

Suffixes such as `.c`, `.s`, and `.o` help the toolchain identify input types. `-E`, `-S`, and `-c` stop at different stages and help locate whether a failure is in preprocessing, compilation, assembly, or linking.

## Object files and symbols

An ELF object file contains machine code, sections such as `.text` and `.data`, a symbol table, and relocations for the linker to complete. Its header includes architecture, file type, and metadata. Use `file`, `readelf -h/-S/-s`, and `nm` to inspect it.

The preprocessor handles `#include`, `#define` macros, and `#if` conditionals before the compiler parses C syntax. `-I dir` adds a header search directory; `-DNAME=value` defines a macro from the command line. `#include <header.h>` commonly searches the compiler's include paths, while `#include "header.h"` usually searches beside the source file first and then other implementation-defined paths. A header declares an interface; it does not provide the implementation that must be linked.

A compiler may create a separate object for each source file. The linker resolves references among objects and libraries, places sections, and applies final relocations. An undefined reference commonly means a symbol is missing or the order/link flags are wrong; a duplicate symbol means conflicting definitions exist.

For example, split a small program into modules:

```sh
cc -c main.c -o main.o
cc -c aux.c -o aux.o
cc main.o aux.o -o myprog
```

Choose a library at link time with `-lfoo`; add a library search directory with `-L/path`. With static archives, input order commonly matters: put the object that needs a symbol before the archive that provides it, for example `cc main.o -lfoo -o app`. `-L` only changes where the linker searches during the build; it does not configure where the dynamic loader searches at runtime.

In a Makefile, a target describes an artifact or action; prerequisites identify inputs that must exist and can make a file target out of date. A recipe is the shell command that updates it. GNU make recognizes a tab at the start of a recipe by default, but `.RECIPEPREFIX` can change that character. Action targets such as `clean` should be marked phony so a same-named file does not suppress them. `make -n install` prints many commands without running ordinary recipes, but it is not a sandbox; do not treat it as a safety guarantee for an untrusted Makefile.

Common variables have different roles: `CPPFLAGS` for preprocessor/header options, `CFLAGS` for C compiler options, `LDFLAGS` for link options such as `-L`, and `LDLIBS` for library names such as `-lm`. Automatic variables such as `$@` mean the target, `$<` the first prerequisite, and `$^` the prerequisite list. `make` commonly uses timestamps to decide what to rebuild; if a header or generated file is missing from the dependency graph, an incremental build can be wrong.

## Static and dynamic linking

A static library is commonly an archive of objects from which the linker selects needed parts. A shared library is loaded at runtime by the dynamic loader. `-L` searches for libraries at link time; `-lfoo` selects a library name; the runtime loader path is a separate matter. Successful linking does not guarantee the executable will find its `.so` at runtime.

## Reproducibility

Compiler version, flags, environment, generated files, and dependencies affect the binary. Build systems such as make and ninja rerun steps according to the declared dependency graph; a missing dependency can produce an incorrect incremental build. A clean build helps check completeness, but is not a reason to delete user artifacts indiscriminately.

## Check your understanding

**Do an assembler and linker do the same job?** No.

**Does `-L` resolve a runtime shared library?** No; it primarily affects the build-time linker.

**Is an object file already a complete executable?** Usually not.

## Further reading

The dynamic loader reads executable metadata and loads shared libraries before transferring control to the program.

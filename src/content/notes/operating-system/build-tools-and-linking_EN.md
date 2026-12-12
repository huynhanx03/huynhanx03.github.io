---
title: "Building a program: compiler, object files, and linker"
category: "Operating System"
tags: ["linux", "compiler", "linker", "build"]
description: "Follow C source through preprocessing, compilation, assembly, linking, and library/runtime installation."
updated: 2026-10-28
translationKey: "operating-system/build-tools-and-linking"
---

The CPU does not execute source code directly. A toolchain converts source through several formats, resolves references between modules, and creates an executable.

## Main steps

```text
source → preprocess → compile → assemble → object files → link → executable
```

The C preprocessor handles includes and macros; the compiler produces assembly or an intermediate representation; the assembler creates object files with machine instructions and relocations; the linker combines objects, resolves symbols, and adds libraries. A compiler driver may combine or hide some steps.

## ABI and symbols

An Application Binary Interface (ABI) defines function calling, parameter passing, data layout, and binary interaction on a platform. Modules must use compatible ABIs to link safely. Changing a public struct or compiler flags can break ABI even when the source looks similar.

A symbol is a function/variable name resolved by the linker. An undefined reference often means a missing object/library or incorrect link order/options. A shared-library version mismatch may fail at load time or runtime.

## Make and dependency graphs

A build system describes a graph: a target is a file or action to produce, prerequisites are its inputs, and a recipe is the command that updates the target. GNU make commonly compares timestamps to decide whether to run a recipe. If a Makefile omits a header or generated file, an incremental build can leave an incorrect output even after source changes. A clean build can expose some dependency mistakes, but it does not repair an incomplete graph.

A small Makefile shows the common pieces:

```make
CC       ?= cc
CPPFLAGS += -Iinclude
CFLAGS   ?= -O2 -Wall -Wextra
LDFLAGS  ?=
LDLIBS   ?= -lm

.PHONY: all clean
all: app

app: main.o math.o
	$(CC) $(LDFLAGS) -o $@ $^ $(LDLIBS)

main.o: main.c include/math.h
	$(CC) $(CPPFLAGS) $(CFLAGS) -c -o $@ $<

math.o: math.c include/math.h
	$(CC) $(CPPFLAGS) $(CFLAGS) -c -o $@ $<

clean:
	rm -f app main.o math.o
```

GNU make expects a tab at the start of a recipe by default, although `.RECIPEPREFIX` can change it. `.PHONY` says that `all` and `clean` are actions rather than files to update. Conventional variables separate roles: `CPPFLAGS` for preprocessor/header options, `CFLAGS` for C compiler options, `LDFLAGS` for linker options such as `-L`, and `LDLIBS` for library names such as `-lm`. `$@` is the target, `$<` the first prerequisite, and `$^` all prerequisites. These are conventions that make toolchains work together; a project can choose different variable names.

`make -n` commonly prints a proposed build plan, but it is not a sandbox: a Makefile can invoke recursive commands or use constructs that cause side effects. Run only Makefiles from sources you trust. Code generators such as `flex`/`lex` and `bison`/`yacc` add a source-generation step for lexer/parser definitions; generated files must also appear in the dependency graph.

Reproducible builds pin compiler/tool versions, dependencies, flags, environment, and inputs. Build caches improve speed but must include every relevant input in the key; otherwise, an outdated artifact can be reused.

## Packages and installation

`make install` may place files under a system prefix; a package manager tracks files and dependencies more reliably. Manual source installation makes removal and upgrades harder to audit. On servers, prefer versioned artifacts and a rollback process.

Prefer a distribution package when it meets the need: distributions integrate dependencies and provide security updates through their process. Building from source is useful when a specific version, configuration, or prefix is needed, but operators must track updates, provenance, dependencies, and removal. Avoid casually replacing package-managed files; future updates may overwrite them or make system state hard to inspect.

`pkg-config` reads package-published `.pc` metadata and returns include paths, libraries, and required flags. For example, `pkg-config --cflags --libs libfoo` prints compile/link flags; `PKG_CONFIG_PATH=/opt/libfoo/lib/pkgconfig pkg-config --modversion libfoo` adds a separate metadata directory for that lookup. The `.pc` file is often shipped in a development package. Metadata avoids guessing `-I` and `-L`, but the executable must still be able to find its shared library at runtime.

For example, pass dependency locations to configuration like this:

```sh
CPPFLAGS="-I/opt/libfoo/include" \
LDFLAGS="-L/opt/libfoo/lib" \
./configure --prefix="$HOME/opt/app"
```

`CPPFLAGS` is for the preprocessor, commonly include directories and macros; `CFLAGS` is for C compiler options. Do not put `-I` into `CFLAGS` just because the compiler also receives it: `configure` may run preprocessor checks independently. `LDFLAGS=-L...` helps the linker find a library during the build, but does not configure the runtime loader. An embedded rpath such as `-Wl,-rpath,...` is a separate packaging choice that affects portability and security; use it only when you understand where the application will run and who can write to that directory.

A language-level environment such as Python `venv` isolates an application's interpreter and package directory, usually by changing `PATH` in the current shell. It does not create a kernel or isolate processes like a container, and it is not a hypervisor VM. Choose the right layer: venv for Python dependencies, a container for process/filesystem/network isolation with a shared kernel, and a VM when a separate guest OS/kernel is needed.

## Working from source archives

Before extracting a source archive, list its paths with `tar -tf package.tar.xz` or `tar -tzf package.tar.gz`. Archives may have a single top-level directory or may unpack directly into the current directory. Extract into a dedicated working directory, especially when the archive is untrusted. GNU tar rejects `..` path components and strips absolute prefixes by default, but other archive tools and options can behave differently. Review symlinks, unexpected executable files, and overwrite behavior; do not use options that preserve absolute paths unless the archive is trusted and that is intentional.

Read `README` first and then `INSTALL`. These files identify the project's build system, required tools, optional features, and package-specific steps. A source archive that unexpectedly contains object files or executables deserves a provenance check. If the project supports it, use a clean build directory so generated configuration and objects stay separate from the source tree.

An Autoconf project commonly provides `configure`, `Makefile.in`, and `config.h.in`. `configure` probes the machine for compilers, headers, libraries, and platform features, then generates Makefiles and configuration definitions; some projects also create `config.status` and a cache. A typical flow is:

```sh
./configure --prefix="$HOME/opt/tool-1.2"
make -j"$(nproc)"
make check       # only when the project provides this target
make install
```

A successful `configure` does not guarantee compilation will succeed. Read `config.log` around the first failed check; it can show the actual compiler command, flags, and an error hidden behind a generic result. Targets such as `make check`, `clean`, `distclean`, and `install-strip` are not present in every project and do not always behave identically. Check the documentation for the exact version before running them.

`--prefix` selects the installation root; Autoconf commonly defaults to `/usr/local`. Options such as `--bindir`, `--libdir`, `--disable-shared`, and `--with-...` depend on each package, so consult `./configure --help` and `INSTALL`. A private prefix can keep multiple versions side by side and limit the files an installation writes, but it does not register them with a package manager, create a rollback, or guarantee that a program uses the intended runtime libraries. Configure and build as an ordinary user; elevate privileges only when truly needed to install into a system-owned area, after reviewing the exact destinations.

Some Autoconf projects support out-of-tree builds: from a separate build directory, invoke the `configure` script in the source tree. CMake makes a similar separation explicit with a source directory and a build directory:

```sh
cmake -S /path/to/source -B build -DCMAKE_INSTALL_PREFIX="$HOME/opt/tool-1.2"
cmake --build build --parallel
cmake --install build
```

The first command configures and generates a native build system; the next builds through the selected generator; installation is a separate action. This is a CMake example, not a universal command for every source package. A build directory keeps generated files separate from source and allows multiple configurations; create a fresh build directory when changing generators or when the project does not support reusing its configuration cache. SCons and Linux kernel Kconfig/Kbuild have different configuration and build models, so do not assume Autoconf commands apply to them. Keep a known-good kernel and recovery path when experimenting with a self-built kernel.

## Installing and troubleshooting a build

`make install` commonly copies files directly and may not record enough information to remove or upgrade them later. Prefer the distribution package when it fits; when it does not, consider building a distribution-native package. Debian uses its source package metadata and tools such as `dpkg-buildpackage`; Fedora uses an RPM spec and RPM build workflow. Tools and conventions differ by distribution. The book's `checkinstall` example is not a universal current packaging process.

Before applying a patch, inspect its file paths and source version. `patch --dry-run -p1 < change.patch` or `git apply --check change.patch` can check whether it applies; `-p1` removes one leading path component, so choose the working directory and strip level from the patch itself. A `File to patch` prompt commonly means either the directory or source version is wrong. Do not force only some hunks onto mismatched source.

When a build fails, start with the first compiler or linker diagnostic; later `make[N]: ***` lines often summarize the same failure from parent directories. A missing header may mean a development package or `CPPFLAGS=-I...` is needed; a missing executable may mean a tool is absent or `PATH` is wrong. Run a program just built in the current directory as `./program`, rather than adding `.` to the general `PATH`. For a missing system/library declaration, use its manual page to identify the required header instead of guessing. If a command fails during configuration, inspect the exact test near the end of `config.log`.

## Other programs and runtimes

A script may begin with a shebang such as `#!/usr/bin/env python3`. When an executable file is invoked directly, the kernel reads that line to select an interpreter; `env` finds the program using the current environment's `PATH`. If you invoke `python3 script.py`, the command itself has already selected the interpreter, so the shebang does not choose it. The interpreter path must exist on the target machine; a shebang does not package a runtime or its dependencies.

Python, Perl, Ruby, PHP, JavaScript/Node, and Tcl commonly run through an interpreter or runtime. Emacs Lisp runs inside Emacs; R, Octave, and Mathematica are specialized computing environments; m4 is commonly used as a macro processor. The line between “compiled” and “interpreted” is not absolute: a runtime may produce bytecode or machine code while a program runs.

Java is commonly compiled with `javac` into bytecode stored in class files. A JVM loads and verifies classes, then may interpret or JIT-compile them into machine code. `java Main` launches a class using classpath/module configuration; `java -jar app.jar` launches the entry point declared in a JAR. `javac` is part of the JDK development tools. Runtime packaging varies by version and vendor, so do not assume every system has a separate JRE package. Modern JDKs can also run a simple single source file with `java Hello.java`; this is convenient for experiments but does not replace a project build for multiple modules.

Build scripts, `configure`, and Makefiles are executable programs, not passive settings. Read installation commands before running them and build as an ordinary user; do not use `sudo make` by habit. GNU make also allows a recipe failure to be marked as ignored, commonly with a leading `-`; distinguish a failure that stops the build from an `(ignored)` diagnostic.

## Summary

- A toolchain converts source to objects/executables in several stages.
- The linker resolves symbols and relocations; the loader handles executables/shared libraries at runtime.
- ABI determines binary compatibility beyond source syntax.
- Accurate build graphs and pinned dependencies support reliable builds.
- Package managers track installation and removal better than manual copying.

## Check your understanding

**Does a compiler always create a complete executable from one source file?** No. A linker usually combines objects and dependencies.

**Can a clean build fix a missing dependency declaration?** It may hide the issue temporarily, but the graph remains wrong.

**Will the same source always produce byte-identical binaries?** No. Compiler, flags, timestamps, environment, or dependencies may differ.

## Read next

Linux user space also has desktop sessions, D-Bus, and printing systems; these are coordinated services, not kernel components.

## Further reading

- [GNU make manual: rules and prerequisites](https://www.gnu.org/software/make/manual/html_node/Rule-Introduction.html)
- [GCC manual: overall options](https://gcc.gnu.org/onlinedocs/gcc/Overall-Options.html)
- [pkg-config guide](https://people.freedesktop.org/~dbn/pkg-config-guide.html)
- [Bison manual](https://www.gnu.org/software/bison/manual/)
- [Java launcher, JDK 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
- [GNU tar: archive names and safe extraction](https://www.gnu.org/software/tar/manual/tar.html)
- [Autoconf: basic installation](https://www.gnu.org/software/autoconf/manual/autoconf-2.72/html_node/Basic-Installation.html)
- [CMake: source and build directories](https://cmake.org/cmake/help/latest/guide/tutorial/Before%20You%20Begin.html)
- [Guide for Debian Maintainers](https://www.debian.org/doc/manuals/debmake-doc/index.en.html)
- [Fedora RPM packaging overview](https://developer.fedoraproject.org/deployment/rpm/about.html)
- [Linux kernel development HOWTO](https://docs.kernel.org/process/howto.html)

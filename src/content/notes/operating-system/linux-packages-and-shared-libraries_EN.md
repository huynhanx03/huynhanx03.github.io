---
title: "Package Managers, Shared Libraries, and Executables"
category: "Operating System"
tags: ["linux", "packages", "linker"]
description: "Distinguish a package from an executable, understand how the dynamic linker finds libraries, and diagnose missing dependencies."
updated: 2026-10-28
translationKey: "operating-system/linux-packages-and-shared-libraries"
---

A runnable program commonly depends on an executable, shared libraries, configuration, and data. A package manager handles how these files are installed, upgraded, and removed according to dependency metadata; it does more than download one binary file.

## Packages and dependencies

Distribution families use their own formats and tools, such as Debian packages with `apt`/`dpkg` and RPM packages with `dnf`/`rpm`. A package manager tracks versions, repository sources, dependency relationships, and which package owns each file. Mixing repositories or installing a package unsuitable for the distribution can make dependencies inconsistent.

Before installing, check which repository provides a package and what its installation scripts do. Configuration may be retained when a package is removed; actual behavior depends on the tool and options.

## Dynamic linker

An ELF executable may record dependencies such as `libfoo.so.1` in its dynamic section. The dynamic loader must find each library when the program starts; installing a package does not guarantee that the loader can find its files, and link-time `-L` does not configure runtime search paths.

On glibc, the search for a dependency name without a slash can be summarized as follows. Exact behavior depends on metadata type, execution mode, and system configuration:

1. If the dependency contains a slash, the loader uses that path directly.
2. `DT_RPATH` is considered when the executable has no `DT_RUNPATH`.
3. `LD_LIBRARY_PATH` is considered except in secure-execution mode.
4. `DT_RUNPATH` is considered for the direct dependencies of the object that declares it; it is not automatically inherited down the entire dependency tree.
5. The loader checks `/etc/ld.so.cache`, then architecture/system default directories if it has not found the library.

`RPATH` and `RUNPATH` are different metadata, not just two spellings for the same setting. In some cases, `$ORIGIN` lets an embedded path refer to the location of the executable or shared object; its use must account for security and packaging. Do not fix errors by adding broad untrusted directories to `LD_LIBRARY_PATH`, because the loader could load the wrong library.

For diagnosis, use `readelf -d ./app` or `objdump -p ./app` to inspect `NEEDED`, `RPATH`, and `RUNPATH`; `ldconfig -p` reads the current cache; `LD_DEBUG=libs ./app` prints the search process for a program you trust. `ldd ./app` is convenient for resolved dependencies, but do not casually run it on an untrusted executable: some implementation situations can execute code. `objdump -p` is safer for viewing direct `NEEDED` entries, but it does not build the complete recursive dependency tree.

## Static and dynamic linking

Static linking packages required components into the executable; it can make the file larger and reduce some runtime dependencies. Dynamic linking shares libraries among programs and allows shared libraries to be updated, but runtime needs the right loader and ABI. Updating a shared library requires considering application compatibility.

## Check your understanding

**Does a package manager only manage the main executable?** No; a package often contains many files and metadata.

**Is `LD_LIBRARY_PATH` the best permanent fix for every library error?** No; it can load the wrong version and make the environment hard to reproduce.

**Is a static binary always completely independent?** Not necessarily; it may still depend on the kernel, data, plugins, or configuration.

## Read next

Compilation and linking turn source code into an executable through several stages that can be inspected separately.

## Sources

- [`ld.so(8)`: dynamic linker/loader](https://man7.org/linux/man-pages/man8/ld.so.8.html)
- [`ldd(1)`: dependencies and safety limits](https://man7.org/linux/man-pages/man1/ldd.1.html)
- [`ldconfig(8)`: shared-library cache](https://man7.org/linux/man-pages/man8/ldconfig.8.html)
- [GCC: link options](https://gcc.gnu.org/onlinedocs/gcc/Link-Options.html)

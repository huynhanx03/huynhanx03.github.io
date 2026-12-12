---
title: "Từ source tới executable: compiler, assembler và linker"
category: "Operating System"
tags: ["linux", "build", "compiler", "linker"]
description: "Theo dõi preprocessing, compilation, assembly và linking; nhận diện symbol, object file và lỗi ở từng giai đoạn."
updated: 2026-10-28
translationKey: "operating-system/compiler-assembler-linker-pipeline"
---

Lệnh build thường che nhiều giai đoạn. Với chương trình C, compiler driver như `cc` thường điều phối preprocessing, compile, assemble và link. Tùy option, compiler có thể gộp hoặc ẩn một số bước; trong hội thoại, “compiler” cũng thường chỉ cả toolchain.

```sh
cc -E hello.c -o hello.i   # dừng sau preprocessing
cc -S hello.c -o hello.s   # dừng sau khi sinh assembly
cc -c hello.c -o hello.o   # tạo object, chưa link executable
cc hello.o -o hello        # link thành executable
```

Các hậu tố như `.c`, `.s` và `.o` giúp toolchain biết loại input. `-E`, `-S` và `-c` là các điểm dừng khác nhau, hữu ích để xác định lỗi thuộc preprocessing, compiler, assembler hay linker.

## Object file và symbol

Object file ELF chứa machine code, section như `.text`/`.data`, symbol table và relocation cần linker hoàn tất. Header có kiến trúc, loại file và metadata. `file`, `readelf -h/-S/-s` xem cấu trúc; `nm` liệt kê symbol.

Preprocessor xử lý `#include`, macro `#define` và nhánh điều kiện `#if` trước khi compiler hiểu cú pháp C. `-I dir` thêm đường dẫn tìm header; `-DNAME=value` định nghĩa macro từ command line. Dạng `#include <header.h>` thường tìm header theo đường dẫn include của compiler; dạng `#include "header.h"` thường ưu tiên tìm cạnh source file rồi mới tới các đường dẫn khác theo quy tắc implementation. Header chỉ khai báo giao diện, không tự cung cấp phần implementation cần link.

Compiler có thể tạo object riêng cho từng source file. Linker giải quyết symbol tham chiếu giữa object/library, đặt section và ghi relocation cuối. Undefined reference thường là symbol thiếu hoặc thứ tự/link flags sai; duplicate symbol nghĩa có nhiều định nghĩa xung đột.

Ví dụ tách module:

```sh
cc -c main.c -o main.o
cc -c aux.c -o aux.o
cc main.o aux.o -o myprog
```

Library được chọn lúc link bằng `-lfoo`; thư mục tìm library bổ sung bằng `-L/path`. Với static archive, thứ tự input thường quan trọng: object cần symbol nên đứng trước archive cung cấp symbol đó, ví dụ `cc main.o -lfoo -o app`. `-L` chỉ tác động việc linker tìm library lúc build; nó không tự cấu hình nơi dynamic loader tìm shared library khi chạy.

Trong Makefile, target mô tả artifact hoặc tác vụ; prerequisite chỉ ra input nào cần có và input nào khiến file đầu ra bị xem là cũ. Recipe là lệnh shell cập nhật target. GNU make mặc định nhận diện recipe bằng tab, nhưng có thể đổi ký tự đầu dòng qua `.RECIPEPREFIX`. Target tác vụ như `clean` nên được đánh dấu phony để không bị nhầm với file cùng tên. `make -n install` in nhiều lệnh mà không chạy recipe thông thường, nhưng không phải sandbox; đừng dùng nó như bảo đảm an toàn cho Makefile không đáng tin.

Các biến thông dụng có vai trò khác nhau: `CPPFLAGS` cho preprocessor/header, `CFLAGS` cho compiler C, `LDFLAGS` cho option lúc link như `-L`, còn `LDLIBS` thường chứa tên library như `-lm`. Biến tự động như `$@` là target, `$<` là prerequisite đầu tiên, còn `$^` là danh sách prerequisite. `make` thường dùng timestamp để quyết định phần nào cần dựng lại; nếu quên khai báo header hoặc file sinh tự động trong graph, kết quả build tăng dần có thể sai.

## Static và dynamic

Static library thường là archive object được linker lấy phần cần thiết. Shared library được nạp runtime qua dynamic loader. `-L` tìm thư viện lúc link; `-lfoo` chọn tên thư viện; runtime loader path là câu chuyện khác. Thành công khi link không đảm bảo executable tìm được `.so` lúc chạy.

## Reproducibility

Compiler version, flags, environment, generated files và dependency ảnh hưởng binary. Build system như make/ninja chỉ tái chạy các bước theo dependency graph đã khai báo; dependency thiếu có thể tạo build sai khi incremental. Clean build hữu ích để kiểm tra tính đầy đủ nhưng không phải lý do xóa artifacts người dùng tùy tiện.

## Tự kiểm tra

**Assembler và linker làm cùng một việc?** Không.

**`-L` giải quyết runtime shared library?** Không; nó chủ yếu ảnh hưởng linker lúc build.

**Object file đã là executable hoàn chỉnh?** Thường chưa.

## Đọc tiếp

Dynamic loader đọc metadata executable và nạp shared library trước khi chuyển quyền cho chương trình.

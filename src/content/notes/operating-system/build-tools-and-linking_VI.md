---
title: "Build chương trình: compiler, object file và linker"
category: "Operating System"
tags: ["linux", "compiler", "linker", "build"]
description: "Theo source C qua preprocessing, compilation, assembly, linking và cài đặt thư viện/runtime."
updated: 2026-10-28
translationKey: "operating-system/build-tools-and-linking"
---

Source code không được CPU thực thi trực tiếp. Toolchain chuyển source qua nhiều định dạng, giải quyết tham chiếu giữa module và tạo executable theo ABI/định dạng hệ thống.

## Các bước chính

```text
source → preprocess → compile → assemble → object files → link → executable
```

Preprocessor xử lý include/macro trong C; compiler tạo assembly hoặc biểu diễn trung gian; assembler tạo object file với lệnh máy và relocation; linker ghép object, giải quyết symbol và thư viện. Compiler có thể gộp/bỏ bước ở cách gọi thực tế.

Object file thường có code/data chưa biết địa chỉ cuối cùng. Relocation ghi vị trí cần linker/loader điều chỉnh. Static linking đưa phần thư viện vào executable; dynamic linking tham chiếu shared library được loader ánh xạ khi chạy.

## ABI và symbol

Application Binary Interface quy định gọi hàm, cách truyền tham số, layout dữ liệu và tương tác binary ở một nền tảng. Hai module phải tương thích ABI để ghép an toàn. Thay đổi struct public hoặc compiler flags có thể phá ABI dù source nhìn gần giống.

Symbol là tên hàm/biến mà linker giải quyết. Undefined reference thường nghĩa thiếu object/library hoặc thứ tự/link option sai. Shared library version mismatch có thể gây lỗi lúc load/runtime.

## Make và dependency graph

Build system mô tả một đồ thị: target là file hoặc tác vụ cần tạo, prerequisite là đầu vào, recipe là lệnh tạo target. GNU make thường so timestamp để quyết định có cần chạy recipe; nếu Makefile quên một header hoặc file sinh tự động, build tăng dần có thể giữ output sai dù source đã đổi. Build sạch giúp nhận ra một số lỗi dependency, nhưng không sửa được đồ thị khai báo thiếu.

Một Makefile nhỏ cho thấy các thành phần thường gặp:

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

GNU make mặc định yêu cầu recipe bắt đầu bằng tab; `.RECIPEPREFIX` có thể đổi ký tự này. `.PHONY` nói rằng `all` và `clean` là tên tác vụ, không phải file cần cập nhật. Các biến theo quy ước tách vai trò: `CPPFLAGS` cho preprocessor/header, `CFLAGS` cho compiler C, `LDFLAGS` cho option linker như `-L`, còn `LDLIBS` cho tên thư viện như `-lm`. `$@` là target, `$<` là prerequisite đầu tiên, `$^` là toàn bộ prerequisite. Quy ước giúp Makefile dễ ghép với toolchain, nhưng dự án vẫn có thể dùng tên biến khác.

`make -n` thường in recipe để xem kế hoạch build, song không phải sandbox: một Makefile có thể gọi lệnh đệ quy hoặc dùng cấu trúc khiến tác dụng phụ xảy ra. Chỉ chạy Makefile từ nguồn đáng tin. Các công cụ sinh mã như `flex`/`lex` và `bison`/`yacc` bổ sung bước tạo source từ mô tả lexer/parser; file được sinh cũng cần xuất hiện trong dependency graph.

Build tái lập cần cố định compiler/tool version, dependency, flags, environment và input. Build cache tăng tốc nhưng key phải tính đủ đầu vào; nếu không, artifact cũ có thể được tái dùng nhầm.

## Package và cài đặt

`make install` có thể ghi file vào prefix hệ thống; package manager theo dõi file và dependency tốt hơn. Cài source thủ công khiến việc gỡ/nâng cấp khó xác định. Trên server, ưu tiên artifact có version và quy trình rollback.

Ưu tiên gói của distribution khi nó đáp ứng nhu cầu: distro thường tích hợp dependency với hệ thống và phát hành bản vá bảo mật theo quy trình của họ. Tự build từ source hữu ích khi cần cấu hình, phiên bản hoặc prefix riêng, nhưng người vận hành phải tự theo dõi cập nhật, provenance, dependency và gỡ bỏ. Tránh thay file package-managed tùy tiện vì lần cập nhật sau có thể ghi đè thay đổi hoặc làm trạng thái hệ thống khó kiểm tra.

`pkg-config` tra các file metadata `.pc` do package phát hành để trả về include path, thư viện và flags cần thiết. Ví dụ, `pkg-config --cflags --libs libfoo` in cờ compile/link; `PKG_CONFIG_PATH=/opt/libfoo/lib/pkgconfig pkg-config --modversion libfoo` thêm thư mục metadata riêng vào lần tra cứu. File `.pc` thường nằm trong development package. Metadata giúp tránh tự đoán `-I`/`-L`, nhưng executable vẫn cần tìm được shared library lúc chạy.

Ví dụ chỉ đường dẫn dependency cho bước cấu hình:

```sh
CPPFLAGS="-I/opt/libfoo/include" \
LDFLAGS="-L/opt/libfoo/lib" \
./configure --prefix="$HOME/opt/app"
```

`CPPFLAGS` dùng cho preprocessor, thường là include directory và macro; `CFLAGS` dành cho cờ compiler C. Đừng nhét `-I` vào `CFLAGS` chỉ vì nó cũng được truyền tới compiler: `configure` có thể chạy kiểm tra preprocessor độc lập. `LDFLAGS=-L...` giúp linker tìm library lúc build, nhưng không tự cấu hình loader lúc chạy. Embedded rpath như `-Wl,-rpath,...` là quyết định đóng gói riêng, ảnh hưởng khả chuyển và bảo mật; chỉ dùng khi hiểu ứng dụng sẽ chạy ở đâu và ai có thể ghi vào thư mục đó.

Môi trường ảo cấp ngôn ngữ như Python `venv` giải quyết xung đột package của một ứng dụng bằng interpreter/package directory riêng và thường được kích hoạt bằng cách sửa `PATH` trong shell hiện tại. Nó không tạo kernel hay cô lập process như container, cũng không phải máy ảo hypervisor. Chọn lớp phù hợp: venv cho dependency Python, container cho môi trường process/filesystem/network dùng chung kernel, VM khi cần guest OS/kernel riêng.

## Làm việc với source archive

Khi tải source archive, trước hết xem tên file bên trong bằng `tar -tf package.tar.xz` hoặc `tar -tzf package.tar.gz`. Nhiều archive có một thư mục gốc chung; một số thì thả file thẳng vào thư mục hiện tại. Tạo thư mục làm việc riêng trước khi giải nén, nhất là với archive chưa tin cậy. GNU tar mặc định từ chối thành phần `..` và bỏ tiền tố đường dẫn tuyệt đối, nhưng công cụ giải nén khác hoặc option khác có thể xử lý khác. Xem symlink, file thực thi lạ và nguy cơ ghi đè; không bật tùy chọn giữ đường dẫn tuyệt đối nếu không chủ ý và chưa tin cậy nguồn archive. Sau đó đọc `README` rồi `INSTALL`, xem dự án dùng Autoconf, CMake hay hệ build nào, và kiểm tra các dependency cần cài. Nếu archive bất ngờ có object file hoặc executable dựng sẵn, hãy kiểm tra provenance. Nếu dự án hỗ trợ, dùng build directory riêng để tách file sinh ra khỏi source.

Autoconf thường cung cấp `configure`, `Makefile.in` và `config.h.in`. `configure` thử nhận diện compiler, header, thư viện và đặc điểm nền tảng trên máy, rồi sinh Makefile cùng các định nghĩa cấu hình phù hợp; một số dự án còn tạo `config.status` và cache kết quả. Quy trình thường là:

```sh
./configure --prefix="$HOME/opt/tool-1.2"
make -j"$(nproc)"
make check       # chỉ khi dự án cung cấp target này
make install
```

`configure` thành công chưa chứng minh compilation sẽ thành công. Đọc `config.log` quanh lần kiểm tra thất bại đầu tiên; log có thể ghi lệnh compiler thật, flags và thông báo bị ẩn sau kết quả tổng quát. Target `make check`, `clean`, `distclean`, `install-strip` không có mặt ở mọi dự án và không phải lúc nào cũng có cùng hành vi. Xem target được tài liệu của đúng phiên bản hỗ trợ trước khi chạy.

`--prefix` chọn gốc cài đặt; Autoconf thường mặc định `/usr/local`. Các option như `--bindir`, `--libdir`, `--disable-shared` và `--with-...` phụ thuộc từng package, nên tra `./configure --help` và `INSTALL`. Prefix riêng giúp đặt nhiều bản cạnh nhau và giới hạn các file do cài đặt tạo ra, nhưng không tự đăng ký chúng với package manager, không tự tạo rollback và cũng không bảo đảm chương trình dùng đúng thư viện khi chạy. Chạy configure/build bằng user thường; chỉ cấp quyền cao lúc thật sự cần cài vào vùng hệ thống, sau khi đã xem chính xác file đích.

Một số Autoconf project cho phép build ngoài source tree: từ thư mục build riêng gọi script `configure` trong source tree. Với CMake, mô hình tương tự thể hiện rõ qua hai thư mục và hai bước configure/build:

```sh
cmake -S /path/to/source -B build -DCMAKE_INSTALL_PREFIX="$HOME/opt/tool-1.2"
cmake --build build --parallel
cmake --install build
```

Lệnh đầu cấu hình project và sinh build system; lệnh sau build bằng generator đã chọn; cài đặt là bước riêng. Đây là ví dụ về CMake, không phải lệnh chung cho mọi source package. Build directory giữ file sinh ra tách khỏi source và cho phép nhiều cấu hình; thường nên tạo build directory mới nếu đổi generator hoặc cấu hình nền tảng không cho tái sử dụng cache.

SCons và Linux kernel có mô hình cấu hình/build riêng; Kconfig/Kbuild của kernel không dùng các lệnh Autoconf thông thường. Nếu thử kernel tự build, giữ kernel đang chạy và đường khôi phục để có thể boot lại.

## Cài đặt và xử lý lỗi build

`make install` thường chép file trực tiếp, nên việc gỡ sau đó không tự động. Nếu cần cập nhật/rollback có kiểm soát, hãy dùng quy trình tạo package của distro: ví dụ Guide for Debian Maintainers và `dpkg-buildpackage` ở Debian, hoặc spec/RPM build workflow của Fedora. Công cụ đóng gói có thể khác theo distro; `checkinstall` trong sách không phải quy trình chung hiện nay.

Khi nhận patch, xem tên file và các đường dẫn ở đầu patch để chọn đúng thư mục làm việc, kiểm tra patch áp dụng lên đúng phiên bản source, rồi thử trước bằng `patch --dry-run -p1 < change.patch` hoặc `git apply --check change.patch`. Số sau `-p` cho biết cần bỏ bao nhiêu thành phần đầu đường dẫn; sai thư mục hoặc sai mức strip có thể khiến chương trình hỏi `File to patch`. Đừng ép áp dụng một phần patch lên source không khớp: các file còn lại có thể không còn nhất quán.

Khi build lỗi, tìm thông báo compiler/linker đầu tiên; các dòng `make[N]: ***` phía sau thường chỉ tổng hợp lỗi từ thư mục con. Một lỗi compiler có thể là khai báo sai hoặc thiếu header; `pkg.h: No such file` thường cần development package hay include path trong `CPPFLAGS`; lỗi command not found có thể là build tool chưa cài hoặc `PATH` sai. Nếu build vừa sinh executable trong thư mục hiện tại, gọi rõ `./program` thay vì thêm `.` vào `PATH` hệ thống. Dùng `man 2 ...` hoặc `man 3 ...` để tìm header của system/library call; không sửa source theo phỏng đoán nếu API hay phiên bản không khớp.

## Chương trình và runtime khác

Script bắt đầu bằng một dòng shebang như `#!/usr/bin/env python3`. Khi file được gọi trực tiếp và có quyền thực thi, kernel đọc dòng đó để chọn interpreter; `env` tìm chương trình theo `PATH` của môi trường hiện tại. Nếu chạy `python3 script.py`, chính lệnh gọi đã chọn interpreter nên shebang không quyết định. Đường dẫn interpreter phải có trên máy đích; đừng xem shebang là cách đóng gói runtime hay dependency.

Python, Perl, Ruby, PHP, JavaScript/Node và Tcl thường chạy qua interpreter hoặc runtime tương ứng; Emacs Lisp chạy trong Emacs, R/Octave/Mathematica là môi trường tính toán chuyên dụng, còn m4 thường được dùng như macro processor. Ranh giới “compiled” và “interpreted” không tuyệt đối: runtime có thể biên dịch sang bytecode hoặc machine code ngay khi chạy.

Java thường biên dịch source bằng `javac` thành bytecode trong class file; JVM nạp class, kiểm tra và có thể diễn giải hoặc JIT-compile sang machine code. `java Main` chạy class theo classpath/module configuration, còn `java -jar app.jar` chạy entry point được khai báo trong JAR. `javac` thuộc bộ công cụ phát triển JDK; cách đóng gói runtime đã thay đổi theo phiên bản và nhà phân phối, nên đừng mặc định mọi hệ thống có một gói JRE riêng. Với JDK hiện đại, `java Hello.java` còn có thể chạy một file source đơn giản trực tiếp; cách này tiện thử nghiệm nhưng không thay quy trình build dự án nhiều module.

Build script, `configure` và Makefile là chương trình có thể thực thi lệnh, không phải cấu hình thụ động. Đọc lệnh cài đặt trước khi chạy và build bằng user thường; đừng dùng `sudo make` theo thói quen. GNU make cũng cho phép một recipe thất bại được đánh dấu bỏ qua, thường bằng dấu `-` đầu lệnh; vì thế hãy phân biệt lỗi làm build dừng với thông báo `(ignored)`.

## Tóm tắt

- Toolchain biến source thành object/executable qua nhiều bước.
- Linker giải quyết symbol và relocation; loader xử lý executable/shared library lúc chạy.
- ABI quyết định binary compatibility bên ngoài cú pháp source.
- Build graph chính xác và dependency pinning hỗ trợ build đáng tin cậy.
- Package manager giúp theo dõi cài đặt và gỡ bỏ hơn thao tác thủ công.

## Tự kiểm tra

**Compiler luôn tạo executable hoàn chỉnh từ một file source?** Không; thường cần linker ghép object/dependency.

**Build sạch sửa được dependency bị khai báo thiếu?** Nó có thể che lỗi tạm thời, nhưng graph vẫn sai.

**Cùng source luôn cho binary giống byte-by-byte?** Không nếu compiler, flags, timestamps, environment hoặc dependency khác.

## Đọc tiếp

Linux user space còn có desktop session, D-Bus và hệ thống in; chúng là các dịch vụ phối hợp chứ không nằm trong kernel.

## Tài liệu tham khảo

- [GNU make: rule và prerequisite](https://www.gnu.org/software/make/manual/html_node/Rule-Introduction.html)
- [GCC: các option tổng quát](https://gcc.gnu.org/onlinedocs/gcc/Overall-Options.html)
- [Hướng dẫn pkg-config](https://people.freedesktop.org/~dbn/pkg-config-guide.html)
- [Sổ tay Bison](https://www.gnu.org/software/bison/manual/)
- [Lệnh khởi chạy Java, JDK 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
- [GNU tar: tên archive và giải nén an toàn](https://www.gnu.org/software/tar/manual/tar.html)
- [Autoconf: quy trình cài đặt cơ bản](https://www.gnu.org/software/autoconf/manual/autoconf-2.72/html_node/Basic-Installation.html)
- [CMake: source directory và build directory](https://cmake.org/cmake/help/latest/guide/tutorial/Before%20You%20Begin.html)
- [Guide for Debian Maintainers](https://www.debian.org/doc/manuals/debmake-doc/index.en.html)
- [Fedora RPM packaging overview](https://developer.fedoraproject.org/deployment/rpm/about.html)
- [Linux kernel development HOWTO](https://docs.kernel.org/process/howto.html)

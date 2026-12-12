---
title: "Dynamic memory API: malloc, free, realloc và lifetime"
category: "Operating System"
tags: ["memory", "malloc", "heap", "allocation", "C"]
description: "Theo dõi ownership và lifetime từ malloc/free tới lỗi tràn, use-after-free, realloc thất bại và ranh giới giữa allocator với kernel."
updated: 2026-10-29
translationKey: "operating-system/dynamic-memory-api"
---

Một chương trình thường cần vùng nhớ mà kích thước hoặc thời gian sống chỉ biết khi chạy. API cấp phát động cho phép xin một vùng như vậy, nhưng người gọi phải quản lý **kích thước, nội dung, quyền sở hữu và thời điểm vùng đó hết hạn**. Phần lớn lỗi không xảy ra ở lệnh `malloc`; chúng xảy ra khi ta giả định sai về một trong bốn điều ấy.

## Stack và heap là hai cách quản lý lifetime

Trong mô hình C thường dùng để học, biến cục bộ không có `static` có **automatic storage duration**: vòng đời của nó gắn với lần gọi hàm hoặc block. Compiler thường đặt chúng trong stack frame và tự thu hồi khi rời scope.

```c
int *dangling(void) {
    int value = 42;
    return &value;  // sai: lifetime của value kết thúc khi hàm return
}
```

Con trỏ trả về không kéo dài lifetime của `value`. Đọc hoặc ghi qua nó sau khi hàm trả về là lỗi, dù một lần chạy tình cờ vẫn thấy `42`.

Với heap, chương trình yêu cầu vùng nhớ lúc chạy và tự quyết định khi nào vùng ấy hết dùng:

```c
int *make_value(void) {
    int *value = malloc(sizeof *value);
    if (value == NULL) return NULL;
    *value = 42;
    return value;  // vùng heap còn sống sau khi hàm return
}
```

Caller nhận quyền quản lý vùng này và phải giải phóng đúng lúc. “Stack” và “heap” là mô hình hữu ích để hiểu lifetime; cách compiler và runtime hiện thực chúng có thể khác nhau. Điều quan trọng trong C là storage duration và hợp đồng ownership, không phải đoán địa chỉ vật lý.

## `malloc`: xin đúng số byte rồi kiểm tra kết quả

`malloc(size)` xin một vùng `size` byte. Khi thành công, hàm trả pointer tới vùng chưa được khởi tạo; khi thất bại, nó trả `NULL`. Vùng nhớ có alignment phù hợp cho các kiểu có alignment cơ bản theo hợp đồng của allocator; kiểu over-aligned cần API phù hợp hơn. `malloc` không tự điền giá trị zero và không gọi constructor cho object. Kích thước bằng 0 có khác biệt giữa chuẩn và thư viện; hãy xử lý riêng thay vì coi kết quả đó là một object có thể truy cập.

Với mảng, nhân số phần tử với kích thước **phần tử**, không phải kích thước pointer:

```c
#include <stdint.h>
#include <stdlib.h>

int *make_items(size_t count) {
    if (count == 0 || count > SIZE_MAX / sizeof(int)) return NULL;
    int *items = malloc(count * sizeof *items);
    return items; // caller kiểm tra NULL và khởi tạo phần tử trước khi đọc
}
```

Helper này chọn trả `NULL` khi `count == 0`; một API khác có thể xem mảng rỗng là kết quả thành công. Nếu ứng dụng cần phân biệt mảng rỗng với lỗi cấp phát/overflow, hãy trả thêm trạng thái riêng thay vì suy luận chỉ từ pointer.

`sizeof *items` vẫn là kích thước của một `int`, dù `items` là pointer. Còn `sizeof items` chỉ là kích thước của pointer—thường 4 hoặc 8 byte trên ABI phổ biến—không phải vùng mà `malloc` đã cấp.

Phép nhân kích thước cũng có thể tràn trước khi `malloc` nhìn thấy kết quả. Ví dụ `count * sizeof *items` vượt `SIZE_MAX`, phép tính có thể quay về một số nhỏ; allocator cấp thiếu nhưng vòng lặp vẫn ghi `count` phần tử. Kiểm tra trước:

Điều kiện `count <= SIZE_MAX / sizeof *items` phải đúng trước khi nhân; hàm phía trên kiểm tra điều đó trước khi gọi `malloc`.

Nếu yêu cầu mảng zero-initialize, `calloc(count, sizeof *items)` cấp chỗ và đặt các byte về zero. Đừng coi điều đó là thay thế cho khởi tạo theo logic của ứng dụng: trên mọi representation C có thể có, dãy bit zero không nhất thiết là giá trị hợp lệ mà ta muốn cho mọi kiểu object. Khi cần tính portable với `count * size`, vẫn nên kiểm tra overflow rõ ràng; một số thư viện như glibc cũng phát hiện overflow trong `calloc`.

Với chuỗi C, cần chừa chỗ cho byte kết thúc `\0`. Nếu `s` chứa năm ký tự `hello`, `strlen(s)` là 5 nhưng `strcpy` ghi sáu byte:

```c
#include <stdlib.h>
#include <string.h>

char *copy_string(const char *s) { // giả sử s là chuỗi C hợp lệ
    size_t bytes = strlen(s) + 1;
    char *copy = malloc(bytes);
    if (copy == NULL) return NULL;
    memcpy(copy, s, bytes);
    return copy;
}
```

Cấp `strlen(s)` byte là thiếu một byte. Lỗi có thể không crash ngay; chương trình đã ghi ra ngoài vùng cấp phát nên hành vi không còn được bảo đảm.

Trong C, kết quả `void *` của `malloc` tự chuyển đổi sang pointer tới object, nên ép kiểu như `(int *)malloc(...)` không cần thiết. Quy tắc này khác C++; đây là ví dụ C, không nên trộn cú pháp và quy tắc của hai ngôn ngữ.

## `free`: trả vùng theo ownership, không xóa mọi pointer

Khi vùng không còn được dùng, gọi `free` với đúng base pointer được trả về bởi lần `malloc`, `calloc`, hoặc `realloc` thành công. Nếu `realloc` thất bại, pointer cũ vẫn là pointer hợp lệ để dùng hoặc giải phóng. Allocator theo dõi kích thước và metadata; caller không truyền kích thước vào `free`.

`free(NULL)` không làm gì. Nhưng `free` một pointer vào giữa vùng, pointer tới biến cục bộ, pointer chưa được cấp phát, hoặc cùng block lần thứ hai đều là lỗi. Sau khi giải phóng, mọi alias trỏ tới block đó đều không còn an toàn:

```text
owner ─┐
       ├──> vùng X
alias ─┘
   free(owner)
       ↓
alias vẫn giữ một con số địa chỉ, nhưng vùng X đã hết lifetime
```

Gán `owner = NULL` có thể giúp ngăn chính biến đó bị dùng lại; nó không tìm và xóa các bản sao khác. Thiết kế ownership rõ ràng hơn: có một nơi chịu trách nhiệm giải phóng, còn nơi khác chỉ mượn vùng trong một khoảng thời gian được định nghĩa.

## Những lỗi thường gặp và cách lần theo chúng

| Lỗi | Ví dụ nguyên nhân | Hậu quả |
| --- | --- | --- |
| Chưa cấp vùng đích | Gọi `strcpy(dst, src)` khi `dst` chưa trỏ tới vùng writable | Ghi qua địa chỉ không hợp lệ |
| Cấp thiếu | Cấp `strlen(s)` thay vì `strlen(s) + 1` | Ghi vượt cuối vùng khi chép `\0` |
| Đọc trước khi khởi tạo | Dùng `malloc`, rồi đọc field chưa được gán | Giá trị indeterminate; cách dùng có thể dẫn tới undefined behavior |
| Memory leak | Mất pointer cuối cùng tới vùng còn được cấp | Vùng không thể được giải phóng khi chương trình tiếp tục chạy |
| Use-after-free | Dùng alias sau khi owner gọi `free` | Đọc dữ liệu đã hết lifetime hoặc đã được tái sử dụng |
| Double free / invalid free | Gọi `free` hai lần hoặc truyền pointer sai | Heap metadata có thể bị hỏng; hành vi không xác định |

Garbage collector chỉ thu hồi object không còn reachable theo quy tắc runtime; nếu chương trình giữ một tham chiếu vô tình nhưng không còn dùng, vùng vẫn reachable và vẫn có thể gây leak. Với process ngắn hạn, kernel thu hồi toàn bộ address space khi process kết thúc. Điều đó không thay ownership rõ ràng cho chương trình chạy lâu, và cũng không cứu được lỗi use-after-free trước khi process thoát.

## `realloc`: đổi kích thước mà không làm mất pointer cũ

`realloc(p, new_size)` có thể mở rộng tại chỗ hoặc cấp vùng mới, chép dữ liệu cũ rồi trả địa chỉ mới. Nếu thành công, dùng pointer được trả về; pointer cũ không còn là handle để tiếp tục truy cập vùng. Nếu yêu cầu có kích thước dương thất bại, vùng cũ vẫn còn nguyên để chương trình xử lý hoặc thử cách khác.

`realloc` giữ nguyên phần đầu có độ dài bằng `min(kích_thước_cũ, kích_thước_mới)`. Nếu tăng từ chỗ chứa 2 số nguyên lên 4, hai phần tử đầu còn nguyên nhưng hai phần tử mới **chưa được khởi tạo**; hãy ghi giá trị vào chúng trước khi đọc. Nếu thu nhỏ từ 4 xuống 2, hai phần tử cuối không còn thuộc vùng được cấp. Không dựa vào việc vùng có được mở rộng tại chỗ hay chuyển sang địa chỉ khác.

Mẫu an toàn lưu kết quả tạm thời:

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
    if (tmp == NULL) return 0; // *items vẫn hợp lệ nếu cấp phát thất bại
    *items = tmp;
    *capacity = new_capacity;
    return 1;
}
```

Hàm giả định `items` và `capacity` trỏ tới state hợp lệ. Nhánh capacity bằng 0 giải phóng tường minh, không dựa vào `realloc(p, 0)`. Gán trực tiếp `*items = realloc(*items, ...)` sẽ làm mất pointer cũ nếu cấp phát thất bại; vùng cũ vẫn tồn tại nhưng chương trình không còn cách truy cập và giải phóng nó.

`realloc(NULL, n)` hoạt động như một lần cấp phát mới. Không dùng `realloc(p, 0)` để ngầm giải phóng vì C23 quy định trường hợp này có hành vi không xác định. Khi muốn giải phóng, gọi `free(p)` rõ ràng rồi đặt biến sở hữu về `NULL`.

## API của allocator không phải system call

`malloc`, `free`, `calloc` và `realloc` là hàm thư viện. Allocator thường giữ một vùng lớn trong address space rồi chia thành block nhỏ; nhiều lời gọi `malloc` có thể được phục vụ mà không vào kernel. Vì vậy:

```text
ứng dụng → malloc/free → allocator user space → khi cần → kernel memory API
```

Allocator quản lý block trong userspace và chỉ xin thêm vùng từ kernel khi cần. Trên Linux, một cơ chế phổ biến là `mmap`: kernel tạo mapping theo page, có thể gắn với file hoặc dùng anonymous memory; `munmap` bỏ mapping. Một lần `malloc` nhỏ thường lấy block từ arena allocator đang quản lý, không tạo syscall riêng. Ngưỡng chọn cách cấp phát và thời điểm trả page phụ thuộc allocator, libc và kernel; ứng dụng nên dùng `malloc`/`free`, không tự sửa mapping thuộc allocator.

Gọi `free` cũng không bảo đảm RSS giảm ngay. Allocator có thể giữ block hoặc page để phục vụ lần cấp phát sau; việc thu hồi object, trả page cho kernel và giảm RAM resident là ba sự kiện khác nhau. Bài [allocator quản lý vùng trống](/vi/notes/operating-system/memory-allocation/) đi sâu hơn vào free list, fragmentation và lý do vùng trống chưa chắc quay lại hệ điều hành.

## Debugger và sanitizer giúp tìm lỗi, không chứng minh chương trình đúng

Biên dịch thành công chỉ cho biết compiler chấp nhận cú pháp và kiểu theo những gì nó kiểm tra. Nó không chứng minh pointer hợp lệ, vùng đủ lớn, hoặc lifetime còn hiệu lực. Một lần chạy không crash cũng không làm lỗi truy cập ngoài biên trở nên an toàn.

- **Debugger** như GDB giúp dừng tại lỗi và xem biến/stack trace; nó không tự phát hiện mọi lỗi lifetime.
- **AddressSanitizer** có thể phát hiện nhiều lỗi như out-of-bounds, use-after-free, double free và invalid free khi chạy bản đã instrument.
- **Valgrind/Memcheck** theo dõi truy cập vùng nhớ và việc dùng giá trị chưa khởi tạo, thường cần chạy chương trình dưới công cụ.

Các công cụ có phạm vi, chi phí và giới hạn riêng. Không báo lỗi trong một lần chạy không chứng minh chương trình đúng; hãy kết hợp với kiểm tra ownership, điều kiện biên và nhánh xử lý allocation failure.

## Đọc lỗi bằng GDB và Memcheck

Các bài tập Chương 14 cố ý tạo lỗi để học cách đọc tín hiệu và báo cáo công cụ. Hãy phân biệt **điều C bảo đảm** với điều thường thấy trên một hệ Unix: truy cập sai vùng là undefined behavior, nên chương trình có thể dừng, in một giá trị có vẻ hợp lý hoặc làm hỏng dữ liệu khác.

### Con trỏ NULL: lỗi ở đâu và công cụ nói gì?

```c
#include <stdio.h>

int main(void) {
    int *p = NULL;
    printf("%d\n", *p); // dereference NULL: undefined behavior
}
```

Trên hệ thống phổ biến, chạy `./null` thường kết thúc bằng segmentation fault. Biên dịch với `-g` để giữ thông tin nguồn, rồi mở GDB:

```sh
cc -g -O0 -Wall -Wextra null.c -o null
gdb ./null
(gdb) run
(gdb) bt
(gdb) frame 0
(gdb) list
(gdb) print p
```

GDB thường dừng tại dòng đọc `*p` vì process nhận `SIGSEGV`; `bt` cho biết chuỗi lời gọi đã dẫn tới frame lỗi. Valgrind Memcheck thường báo một lần đọc không hợp lệ tại địa chỉ `0x0`. Câu chữ và tín hiệu chính xác phụ thuộc compiler, kiến trúc và hệ điều hành; không dùng việc “lần này bị SIGSEGV” làm định nghĩa của lỗi C.

Để xem báo cáo Memcheck theo bài tập, chạy `valgrind --leak-check=yes ./null`. Tùy chọn leak không làm dereference an toàn; nó yêu cầu Valgrind kiểm tra cả trạng thái leak khi chương trình kết thúc.

### Leak, ghi vượt biên, use-after-free và invalid free

| Bài tập | Hành vi trong chương trình | Điều Memcheck thường phát hiện | Cách hiểu đúng |
| --- | --- | --- | --- |
| Cấp phát nhưng không `free` | Chương trình thường vẫn chạy tới khi thoát; hệ điều hành thu hồi address space của process khi process kết thúc | Block bị mất có thể hiện là `definitely lost`; block còn con trỏ trỏ tới có thể được xếp là `still reachable` | GDB không tự chẩn đoán leak. Cần xem còn owner/reachability nào và chương trình có sống đủ lâu để leak tích lũy không |
| `data = malloc(100 * sizeof *data); data[100] = 0;` | Mảng hợp lệ có chỉ số `0..99`; phần tử `100` nằm ngay sau vùng, nên hành vi không xác định | Thường báo `Invalid write` nằm sau block heap | Việc lệnh ghi không crash không làm chỉ số vượt biên hợp lệ |
| Đọc `data[i]` sau `free(data)` | Block đã hết lifetime; allocator có thể giữ nguyên bytes, tái sử dụng hoặc thay đổi chúng | Thường báo `Invalid read` trên block đã được giải phóng | Giá trị cũ có thể vẫn in ra, nhưng không còn là kết quả chương trình được bảo đảm |
| Gọi `free(data + 1)` | `free` nhận pointer không phải base pointer được allocator trả về; hành vi không xác định | Báo invalid free, thường kèm vị trí cấp phát và vị trí free | Allocator có thể abort hoặc hỏng state; Memcheck giúp tìm lỗi trước khi nó gây hỏng dữ liệu xa hơn |

Với leak, hãy phân biệt “block còn được giữ reachable” với “mất mọi đường tới block”. Bài tập muốn tìm lỗi ownership, không bảo rằng process ngắn hạn nhất định sẽ in một dòng leak duy nhất. Với lỗi vùng nhớ, Memcheck đánh dấu block đã giải phóng thành unaddressable và có thể phát hiện đọc/ghi sai; GDB hữu ích để xem trạng thái lúc dừng nhưng tự nó không thay thế công cụ kiểm tra heap.

### `realloc` và vector: tăng dung lượng thế nào?

Nếu vector tăng capacity đúng một phần tử mỗi lần append, nó có thể phải xin vùng mới và chép khoảng `1 + 2 + … + n` phần tử, tức tổng công việc `O(n²)` trong tình huống phải di chuyển thường xuyên. Allocator đôi khi mở rộng tại chỗ, nhưng không nên dựa vào đó. Tăng theo cấp số nhân, chẳng hạn nhân đôi capacity, tạo tổng lượng chép `O(n)` cho `n` lần append và amortized `O(1)` mỗi lần; đổi lại vector giữ một phần dung lượng chưa dùng và thỉnh thoảng có lần append `O(n)`.

```c
#include <stdint.h>
#include <stdlib.h>

if (size == capacity) {
    if (capacity > SIZE_MAX / 2) return 0;
    size_t next = capacity ? capacity * 2 : 4;
    if (next > SIZE_MAX / sizeof *data) return 0;

    int *tmp = realloc(data, next * sizeof *data);
    if (tmp == NULL) return 0; // data cũ vẫn sở hữu vùng cũ
    data = tmp;                // vùng có thể đã chuyển địa chỉ
    capacity = next;
}
data[size++] = value;
```

Ví dụ giả định `data`, `size`, `capacity` đã nhất quán và `size < capacity` sau khi tăng. Mọi con trỏ phụ trỏ vào phần tử vector phải được tính lại sau `realloc`, vì vùng có thể chuyển chỗ. Phép nhân số byte cần kiểm tra overflow trước khi gọi allocator.

| Cấu trúc | Truy cập theo chỉ số | Thêm ở cuối | Chi phí và đánh đổi |
| --- | --- | --- | --- |
| Vector động | `O(1)` | `O(1)` amortized khi tăng hình học; đôi lúc `O(n)` | Dữ liệu liền nhau, locality tốt; cần capacity dự phòng và một số lần tăng phải chép |
| Linked list có tail pointer | `O(n)` để tới chỉ số `i` | `O(1)` để nối node mới | Không cần dời cả dãy, nhưng mỗi node có pointer/metadata, truy cập phải lần theo pointer và locality thường kém |

So sánh hiệu năng bằng cùng workload và cách đo: số phần tử, số lần append, thao tác truy cập, allocator, cache state và thời gian. Valgrind giúp tìm lỗi bộ nhớ; nó không thay benchmark vì instrumentation làm thay đổi tốc độ đáng kể. `realloc` tăng từng byte một không phải cấu hình công bằng để kết luận mọi vector đều chậm; hãy so chiến lược capacity phù hợp.

### Biến một lần debug thành kỹ năng dùng lại

Luồng thực hành là: ghi lại input tái hiện lỗi → biên dịch có symbol (`-g`) → chạy debugger và xem `bt`/biến tại frame hiện tại → chạy Memcheck để biết loại truy cập sai → sửa ownership hoặc biên → chạy lại các trường hợp biên. `--leak-check=yes` tập trung báo cáo leak; báo cáo lỗi truy cập sai thường nêu loại đọc/ghi, kích thước, stack trace và block liên quan. GDB cho biết chương trình đi tới điểm dừng bằng đường nào; Memcheck theo dõi tính hợp lệ của vùng và giá trị. Không công cụ nào chứng minh chương trình đúng chỉ vì một lần chạy sạch.

## Tự kiểm tra

**Vì sao `sizeof(items)` có thể chỉ cho ra 8 trong khi mảng có mười `int`?** Vì `items` là pointer; hãy dùng `count * sizeof *items` để xin vùng, sau khi kiểm tra phép nhân không tràn.

**Tại sao `malloc(strlen(s))` không đủ cho `strcpy`?** `strlen` không tính byte `\0`; `strcpy` ghi thêm byte đó.

**`realloc` thất bại; vùng cũ có bị giải phóng không?** Với kích thước mới dương, không. Nếu ghi thẳng kết quả vào pointer sở hữu, ta tự đánh mất handle tới vùng còn hợp lệ.

**`free(p)` làm mọi biến alias thành `NULL` hay trả RAM ngay về hệ điều hành?** Không cả hai. Alias vẫn chứa địa chỉ không còn hợp lệ; allocator có thể giữ vùng để tái sử dụng.

## Đọc tiếp và nguồn

Đọc bài [allocator quản lý vùng trống](/vi/notes/operating-system/memory-allocation/) để nối hợp đồng API với free list, fragmentation và cấp phát block. Bài này tổng hợp *Operating Systems: Three Easy Pieces*, chương 14, §§14.1–14.7, PDF trang 141–148; câu 1–9 về GDB, Valgrind, lỗi cấp phát và vector `realloc` được đối chiếu ở PDF trang 150–151. Kết quả chạy cụ thể không được khẳng định vì chương trình mẫu chưa được biên dịch hoặc chạy.

Đối chiếu thêm [`malloc(3)` và `realloc(3)` của Linux man-pages](https://man7.org/linux/man-pages/man3/realloc.3.html), [`mmap(2)`](https://man7.org/linux/man-pages/man2/munmap.2.html), [AddressSanitizer của Clang](https://clang.llvm.org/docs/AddressSanitizer.html), [GDB manual](https://sourceware.org/gdb/current/onlinedocs/gdb.html) và [Memcheck manual](https://valgrind.org/docs/manual/mc-manual.html). Hành vi riêng của glibc/Linux được ghi rõ theo hệ đó; không suy rộng ngưỡng allocator hay overcommit thành quy tắc cho mọi hệ điều hành.

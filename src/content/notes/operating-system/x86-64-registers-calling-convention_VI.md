---
title: "Register, stack và calling convention trên x86-64"
category: "Operating System"
tags: ["computer-architecture", "x86-64", "assembly", "abi"]
description: "Theo dấu một lời gọi hàm qua register và stack, so sánh System V với Windows x64, rồi tách ABI hàm khỏi ABI system call."
sources:
  - title: "System V AMD64 ABI"
    url: "https://gitlab.com/x86-psABIs/x86-64-ABI"
  - title: "Microsoft x64 calling convention"
    url: "https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention?view=msvc-170"
  - title: "Linux man-pages: syscall(2)"
    url: "https://man7.org/linux/man-pages/man2/syscall.2.html"
  - title: "Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 1"
    url: "https://cdrdv2.intel.com/v1/dl/getContent/671436"
updated: 2026-10-30
translationKey: "operating-system/x86-64-registers-calling-convention"
---

Khi một hàm gọi hàm khác, cả hai cần thống nhất: tham số đi đâu, kết quả quay về đâu, register nào được phép thay đổi, và ai chịu trách nhiệm giữ giá trị còn cần dùng. Thỏa thuận này gọi là **calling convention**. Cùng bộ lệnh x86-64 có thể chạy dưới các ABI khác nhau: Linux thường dùng System V AMD64 ABI, còn Windows dùng Microsoft x64 ABI.

CPU không biết một register “là tham số thứ nhất” hay “phải giữ sau lời gọi”. ISA chỉ cung cấp register và lệnh; ABI gán vai trò cho chúng để compiler, thư viện và mã viết tay có thể gọi lẫn nhau. Hai phía dùng sai ABI có thể đọc nhầm đối số, làm hỏng dữ liệu sống qua lời gọi hoặc quay về sai stack state, dù từng lệnh máy riêng lẻ đều hợp lệ.

## Theo dấu lời gọi qua register

Xét hàm minh họa có sáu số nguyên: sum(a, b, c, d, e, f). Trong System V, sáu đối số nguyên/pointer đầu đi lần lượt vào RDI, RSI, RDX, RCX, R8 và R9. Trong Windows x64, bốn vị trí đầu đi vào RCX, RDX, R8 và R9; đối số thứ năm và sau đó được đặt trên stack.

| Giá trị | System V AMD64 | Windows x64 |
| --- | --- | --- |
| a | RDI | RCX |
| b | RSI | RDX |
| c | RDX | R8 |
| d | RCX | R9 |
| e | R8 | Stack |
| f | R9 | Stack |
| Kết quả số nguyên | RAX | RAX |

Khác biệt dễ thấy: đối số thứ ba trong System V nằm ở RDX nhưng ở Windows nằm tại R8. Nếu một hàm dùng sai quy ước, nó vẫn có thể chạy mà đọc nhầm giá trị — lỗi này không nhất thiết làm chương trình crash ngay.

Với số thực, System V phân loại đối số theo loại dữ liệu và dùng dãy XMM riêng; ví dụ đơn giản, các đối số float truyền qua XMM0–XMM7. Windows gắn register XMM0–XMM3 theo **vị trí tham số** trong bốn vị trí đầu. Chẳng hạn với hàm f(int a, double b, int c, float d, int e), System V có thể đặt a vào RDI, b vào XMM0, c vào RSI, d vào XMM1 và e vào RDX; Windows đặt a ở RCX, b ở XMM1, c ở R8, d ở XMM3, còn e trên stack. Các struct, vector lớn và hàm variadic có luật phân loại bổ sung; bảng này không thay cho toàn bộ ABI.

## Stack giữ gì trong lúc gọi?

Trên x86-64, lệnh call lưu địa chỉ sẽ tiếp tục thực thi sau khi hàm được gọi, rồi chuyển điều khiển tới hàm đích. Lệnh ret dùng địa chỉ đó để quay về. Stack thường phát triển về địa chỉ thấp hơn; RSP trỏ đỉnh stack hiện tại. Hàm có thể dành chỗ cho local data, register cần lưu hoặc đối số nằm trên stack.

Không có một sơ đồ stack frame bắt buộc cho mọi hàm. Compiler có thể giữ biến trong register, bỏ frame pointer RBP, gộp hoặc loại bỏ biến khi tối ưu. Vì vậy, debug build và optimized build có thể có stack frame khác nhau dù cùng source code. ABI ràng buộc những điểm giao tiếp như alignment, vị trí đối số và register phải bảo toàn; nó không buộc mỗi biến source phải có một ô stack riêng.

Stack phải được căn chỉnh đúng tại ranh giới lời gọi để mã được gọi có thể dùng dữ liệu và lệnh vector theo giả định của ABI. Trong trường hợp x86-64 System V thông thường, trước lệnh call stack được căn 16 byte; call đẩy return address 8 byte nên khi vào hàm RSP thường lệch 8 byte so với ranh giới 16 byte. Windows cũng yêu cầu alignment 16 byte bên ngoài prologue/epilogue, nhưng có thêm vùng shadow space.

Windows x64 yêu cầu caller dành 32 byte shadow space cho bốn vị trí đối số register, kể cả khi callee không cần spill chúng xuống stack. System V không có vùng shadow space cố định này. Ngược lại, System V có **red zone** 128 byte ngay dưới RSP mà signal handler userspace phải giữ nguyên; hàm lá không gọi hàm khác có thể dùng vùng đó mà không giảm RSP. Windows x64 không cung cấp red zone tương đương. Mã kernel hoặc mã chạy trong môi trường không theo System V userspace ABI không được tự động dựa vào red zone.

## Ai phải giữ register?

Một lời gọi có thể ghi đè nhiều register. ABI chia trách nhiệm bảo toàn thành hai nhóm:

| ABI | Thường là caller-saved: callee có thể ghi đè | Callee-saved: hàm dùng thì phải khôi phục |
| --- | --- | --- |
| System V AMD64 | RAX, RCX, RDX, RSI, RDI, R8–R11; vector registers là volatile | RBX, RBP, R12–R15; RSP phải được phục hồi đúng |
| Windows x64 | RAX, RCX, RDX, R8–R11 và một số XMM registers | RBX, RBP, RDI, RSI, R12–R15; RSP phải được phục hồi đúng |

Ví dụ, nếu caller giữ một giá trị cần dùng sau lời gọi trong R10, nó phải tự lưu hoặc tính lại vì cả hai ABI cho phép callee ghi đè R10. Nếu hàm muốn dùng RBX, nó phải giữ giá trị cũ và khôi phục trước khi trả về. Quy tắc này cho phép caller giữ giá trị trong register callee-saved mà không phải lưu lại quanh từng lời gọi; đổi lại, hàm dùng register ấy phải trả chi phí bảo toàn.

Tên “caller-saved” không có nghĩa compiler luôn đẩy register xuống stack ngay trước mỗi call. Compiler có thể giữ giá trị ở nơi khác, chứng minh nó không còn cần, hoặc để thanh ghi khác đảm nhiệm. ABI chỉ xác định điều gì được bảo đảm tại ranh giới lời gọi.

## Return value và loại dữ liệu

Giá trị nguyên hoặc con trỏ đơn giản thường được trả qua RAX; kết quả số thực thường qua XMM0. Cấu trúc lớn có thể được trả theo nhiều register hoặc qua vùng nhớ do caller cấp và truyền thêm con trỏ ẩn. Quy tắc chính xác phụ thuộc ABI và cách phân loại kiểu dữ liệu, không thể suy chỉ từ kích thước source-level của một struct.

Điều này cũng lý giải vì sao hai hàm có cùng tên và source signature nhưng object code từ hai ABI khác nhau không nhất thiết tương thích nhị phân. Linker có thể nối các file object, nhưng nếu một bên kỳ vọng đối số trong RDI còn bên kia đặt nó ở RCX thì giao ước đã vỡ. Header, compiler target, ABI, cấu trúc dữ liệu và name mangling đều cần khớp ở ranh giới thư viện/FFI.

## System call là một giao ước khác

Calling convention của hàm userspace không phải quy ước truyền tham số cho kernel. Trên Linux x86-64, lệnh syscall dùng RAX cho số system call và RDI, RSI, RDX, R10, R8, R9 cho tối đa sáu đối số; kết quả trả qua RAX. Lệnh syscall ghi đè RCX và R11. Đáng chú ý, đối số thứ tư dùng R10, trong khi lời gọi hàm System V dùng RCX.

Thư viện C thường cung cấp wrapper cho system call, xử lý giao ước kiến trúc và chuyển kết quả lỗi sang errno. Nếu gọi instruction syscall trực tiếp hoặc viết assembly, chương trình phải tuân đúng Linux syscall ABI. Không thể thay một lệnh call bằng syscall rồi giữ nguyên register arguments và kỳ vọng cùng kết quả. Xem [system call và trap](../system-calls-and-traps/) để theo dõi thêm ranh giới user/kernel.

## Tự kiểm tra

Một hàm Linux System V có bốn đối số nguyên. Đối số thứ tư nằm ở register nào? Nếu gọi kernel bằng syscall trên Linux x86-64, đối số thứ tư nằm ở đâu?

**Lời giải:** Lời gọi hàm System V đặt đối số thứ tư ở RCX. Linux syscall đặt đối số thứ tư ở R10. Hai ABI phục vụ hai ranh giới khác nhau; dùng nhầm register sẽ khiến bên nhận đọc giá trị không đúng.

Một hàm Windows x64 muốn giữ giá trị cũ của RDI. Nó có thể ghi đè RDI rồi trả về mà không khôi phục không?

**Lời giải:** Không. RDI là nonvolatile trong Windows x64 ABI; hàm dùng register này phải khôi phục giá trị caller mong đợi trước khi trả về. Với System V, RDI là caller-saved nên trách nhiệm nằm ở caller nếu giá trị còn sống qua lời gọi.

## Nguồn đối chiếu

Inside the Machine, Chương 9, PDF pp. 210–214, giải thích bộ register x86-64 mở rộng và việc ABI quyết định cách chương trình dùng chúng. Register aliases và quy tắc ghi register 32-bit được đối chiếu với Intel SDM Vol. 1 §§3.4.1.1, 3.6.1. Các chi tiết System V lấy từ [AMD64 psABI](https://gitlab.com/x86-psABIs/x86-64-ABI); Windows-specific argument, shadow-space, save/restore và alignment rules lấy từ [Microsoft x64 calling convention](https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention?view=msvc-170). Linux syscall register layout được kiểm tra trong [syscall(2)](https://man7.org/linux/man-pages/man2/syscall.2.html). Các quy tắc được gắn đúng ABI; không xem một convention là chuẩn cho mọi hệ điều hành.

## Đọc tiếp

[ISA và các nhóm lệnh](../instruction-set-architecture/) giải thích tập lệnh và register ở mức kiến trúc. [Địa chỉ hóa assembly và lời gọi](../assembly-addressing-and-calls/) nối quy ước hàm với địa chỉ bộ nhớ và cách đọc lệnh cụ thể.

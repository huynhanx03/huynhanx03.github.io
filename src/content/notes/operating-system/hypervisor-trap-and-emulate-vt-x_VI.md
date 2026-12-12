---
title: "CPU virtualization: trap-and-emulate, VT-x và guest state"
category: "Operating System"
tags: ["virtualization", "cpu", "hypervisor"]
description: "Theo dõi cách hypervisor chia sẻ CPU, xử lý privileged operation và chuyển giữa host với guest."
updated: 2026-10-29
translationKey: "operating-system/hypervisor-trap-and-emulate-vt-x"
---

Virtual machine chạy hệ điều hành guest như thể sở hữu CPU, nhưng hypervisor phải giữ quyền kiểm soát thật. Guest cần thực thi phần lớn instruction trực tiếp để có hiệu năng tốt; thao tác nhạy cảm phải được kiểm soát hoặc mô phỏng.

## Trap-and-emulate

Trong virtualization cổ điển, hypervisor chạy guest ở mức quyền thấp hơn. Privileged instruction gây trap; hypervisor mô phỏng hiệu ứng an toàn trên trạng thái ảo rồi tiếp tục guest. Một số kiến trúc x86 cũ có instruction nhạy cảm không trap đúng khi chạy ở mức thấp, khiến binary translation hoặc paravirtualization cần thiết.

## Hardware assist

Intel VT-x/AMD-V cung cấp chế độ guest/host, cấu trúc lưu guest state và cơ chế VM exit khi sự kiện cần hypervisor xử lý. CPU có thể chạy guest trực tiếp trong nhiều tình huống, rồi thoát khi có I/O, interrupt hoặc thao tác cấu hình cần can thiệp. VM exit có chi phí nên hypervisor cố giảm số lần thoát không cần thiết.

Trên Intel VMX, hypervisor cấu hình VMCS để chọn guest state, host state và sự kiện nào gây VM exit; VM entry nạp trạng thái guest, còn VM exit trả quyền điều khiển về hypervisor kèm thông tin nguyên nhân. EPT thêm một lớp dịch: guest virtual address → guest physical address → host physical address. Trên AMD SVM, VMCB giữ cấu hình và trạng thái guest; Nested Paging cung cấp lớp dịch tương ứng. Hai tầng địa chỉ giúp nhiều VM dùng chung RAM mà vẫn giữ mỗi guest trong vùng được hypervisor cho phép.

### Theo một lần VM exit rồi quay lại guest

Hai chế độ VMX **root/non-root** là lớp virtualization, không phải vòng quyền CPL. Kernel guest vẫn có thể chạy ở CPL 0 nhưng ở VMX non-root; nó có quyền cao bên trong guest, không có quyền điều khiển máy thật như hypervisor ở VMX root.

Giả sử guest page table cho phép ghi từ virtual address `0x4000` tới guest physical address `0x2000`, nhưng EPT chưa có mapping ghi cho địa chỉ guest physical đó. Đây là một trace minh họa; địa chỉ và trạng thái không thuộc cấu hình phần cứng cụ thể:

| Bước | Điều gì xảy ra? | Trạng thái tiếp theo |
| --- | --- | --- |
| 1. Host chuẩn bị | Hypervisor ghi guest/host state và các điều kiện cần intercept vào VMCS; EPT mô tả vùng guest được phép dùng. | Host đang ở VMX root. |
| 2. VM entry | `VMLAUNCH` hoặc `VMRESUME` nạp guest state đã chuẩn bị. | CPU chạy guest trong VMX non-root. |
| 3. Guest thực thi | Lệnh tính toán thông thường chạy trực tiếp. Guest ghi `0x4000`; page table của guest dịch nó thành GPA `0x2000`. | Guest paging cho phép, nhưng còn phải qua EPT. |
| 4. EPT chặn quyền | EPT không có mapping phù hợp hoặc mapping không cho ghi. Theo đường xử lý exit trong mô hình này, CPU lưu thông tin nguyên nhân/địa chỉ và chuyển sang host state. | VM exit đưa CPU về hypervisor; đây chưa phải bằng chứng guest bị crash. |
| 5. Hypervisor quyết định | Hypervisor kiểm tra GPA và loại truy cập, rồi có thể cấp host-physical frame bắt đầu tại `0x12000` và thêm mapping EPT cho phép ghi. Nếu policy không cho phép, nó giữ mapping bị chặn và xử lý như lỗi của VM. | Quyết định dựa trên quyền của VM, không chỉ việc có frame trống. |
| 6. VM re-entry | Hypervisor chạy `VMRESUME` với guest state phù hợp. Lệnh guest chưa hoàn tất được thử lại. | Nếu mapping mới hợp lệ, ghi đi qua cả hai lớp; nếu không đổi điều kiện, guest có thể thoát tiếp. |

Phân biệt lỗi ở hai tầng: nếu page table của guest từ chối `0x4000`, guest kernel thường nhận page fault và tự xử lý. Nếu guest đã có mapping tới GPA nhưng lớp host EPT/Nested Paging không cho GPA đó đi tới RAM host, hypervisor xử lý lỗi ở tầng thứ hai. Một số cấu hình Intel có thể chuyển một số EPT violation thành virtualization exception `#VE` trong guest; vì vậy bảng trên mô tả đường VM exit thông thường trong mô hình đã nêu, không phải quy tắc cho mọi cấu hình. Trên AMD SVM, nested page fault có mã `VMEXIT_NPF` (`0x400`); trường `EXITINFO2` của VMCB chứa guest physical address gây lỗi.

Hai tầng dịch là hai bước logic, không có nghĩa mọi lần đọc/ghi đều phải đọc hai bộ page table từ RAM: processor có thể cache kết quả dịch kết hợp. VM exit cũng không đồng nghĩa một instruction đặc biệt luôn trap; cấu hình intercept quyết định nhiều thao tác nào cần chuyển quyền điều khiển.

## CPU scheduling cho VM

VCPU là luồng thực thi ảo được host scheduler đặt lên logical CPU thật. Guest có scheduler riêng bên trong VM; vì vậy hai lớp lập lịch tương tác. VCPU runnable nhưng host không cấp CPU vẫn làm task guest chậm. Oversubscription có thể tăng utilization nhưng làm latency/steal time tăng.

## Tự kiểm tra

**Hypervisor phải mô phỏng mọi instruction?** Không; phần lớn chạy trực tiếp trên CPU.

**Một vCPU luôn tương ứng một core vật lý riêng?** Không.

**Guest có thể lập lịch thread nếu vCPU không được host chạy?** Không; guest time bị ngừng khi host chưa cấp CPU.

**Guest cho phép một địa chỉ nhưng hypervisor chưa map GPA đó ra RAM host. Ai xử lý trước?** Tầng hypervisor: guest page table đã cho phép, nhưng EPT/Nested Paging chưa cho phép truy cập tới host memory.

## Đọc tiếp

Memory virtualization thêm các lớp page table để dịch guest virtual address tới host physical memory.

## Nguồn đối chiếu

- *Inside the Machine*, chương 12, “Virtualization Technology” (trang in 253; PDF được cung cấp trang 275). Sách chỉ tóm lược vai trò của virtual processor và VMM; trace VMCS/EPT dưới đây là phần giải thích bổ sung.
- [Intel SDM, Volume 3C](https://www.intel.com/content/www/us/en/content-details/812396/intel-64-and-ia-32-architectures-software-developer-s-manual-volume-3c-system-programming-guide-part-3.html), các chương về VMX operation, VM entries/exits và EPT; đối chiếu ngày 2026-10-29.
- [AMD64 Architecture Programmer’s Manual, Volume 2, revision 3.44](https://docs.amd.com/v/u/en-US/24593_3.44_APM_Vol2), các phần về SVM, VMCB, Nested Paging và `VMEXIT_NPF`; đối chiếu ngày 2026-10-29.

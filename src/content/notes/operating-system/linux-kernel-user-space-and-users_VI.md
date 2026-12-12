---
title: "Linux kernel, user space và danh tính người dùng"
category: "Operating System"
tags: ["linux", "kernel", "user-space", "permissions"]
description: "Ghép các lớp Linux từ hardware tới process, phân biệt kernel mode với root user và hiểu vai trò UID/GID."
updated: 2026-10-28
translationKey: "operating-system/linux-kernel-user-space-and-users"
---

Linux có nhiều thành phần chạy cùng lúc: trình duyệt gọi thư viện, service hỏi database, kernel phục vụ cả hai. Ta không cần hiểu mọi chi tiết cùng một lúc. Hãy bắt đầu bằng một bản đồ ba lớp — phần cứng, kernel và user space — rồi chỉ mở sâu lớp đang liên quan tới câu hỏi.

Đây là mô hình để suy luận, không phải ba hộp hoàn toàn tách biệt. Một yêu cầu thường đi từ chương trình qua system call, kernel và driver tới thiết bị, rồi kết quả quay lại. Một số dịch vụ userspace lại gọi dịch vụ userspace khác mà không đi qua một tầng cố định.

## Vì sao cần một bản đồ lớp

Giả sử ứng dụng không đọc được file. Ta có thể lần theo câu hỏi: ứng dụng mở đúng path chưa; kernel từ chối do danh tính hay quyền nào; filesystem đã mount chưa; thiết bị lưu trữ có trả lời không? Mỗi câu hỏi thuộc một ranh giới khác nhau. Mô hình lớp giúp khoanh vùng trước khi xem cấu trúc bên trong.

Phần cứng gồm CPU, RAM, bộ điều khiển và thiết bị như ổ lưu trữ hay card mạng. Kernel là chương trình đặc quyền nằm trong RAM, điều phối CPU, bộ nhớ, thiết bị và các yêu cầu từ process. User space là vùng chạy của shell, service và ứng dụng. Một process có thể gọi thư viện, gửi yêu cầu tới daemon khác hoặc yêu cầu kernel trực tiếp.

## Kernel mode và user mode

CPU có chế độ đặc quyền. Kernel mode cho phép kernel thực hiện các thao tác cần quyền cao; user mode giới hạn lệnh và vùng nhớ mà process được truy cập trực tiếp. Khi ứng dụng cần mở file, đọc socket hay tạo process, nó đi qua một system call. Kernel kiểm tra yêu cầu và trả kết quả hoặc lỗi về cho process.

Ranh giới này giảm hậu quả khi ứng dụng lỗi: một process bị lỗi thường chỉ kết thúc chính nó, thay vì ghi đè trực tiếp bộ nhớ kernel hay process khác. Đây không phải bảo đảm tuyệt đối. Process có quyền rộng vẫn có thể sửa dữ liệu mà nó được phép ghi; lỗi kernel hoặc driver vẫn có thể làm hỏng cả hệ thống.

Kernel cũng chạy kernel thread cho một số việc nền. Chúng có thể được scheduler quản lý như task, nhưng thực thi mã kernel và không phải process userspace thông thường. Đừng suy ra privilege mode chỉ từ việc một task có PID hoặc xuất hiện trong danh sách process.

## Bốn việc kernel phải phối hợp

**Process và CPU.** Nhiều process có vẻ chạy đồng thời. Trên một core, kernel cho mỗi task chạy một lúc rồi có thể chuyển sang task khác; trên nhiều core, nhiều task thực sự chạy song song. Khi timer interrupt hoặc một task phải chờ I/O, CPU vào kernel. Kernel lưu trạng thái cần thiết, xử lý sự kiện, chọn task có thể chạy tiếp, khôi phục trạng thái của nó rồi quay lại user mode. Việc chuyển này là context switch. “Time slice” là mô hình dễ hình dung cho một lượt CPU, nhưng không nên hiểu rằng mọi kernel luôn cấp một lát cố định như nhau.

**Bộ nhớ.** Mỗi process nhìn thấy một không gian địa chỉ ảo riêng. MMU dùng page table do kernel thiết lập để dịch địa chỉ ảo sang trang RAM vật lý và kiểm tra quyền truy cập. Nhờ vậy, cùng một địa chỉ ảo ở hai process có thể trỏ tới hai trang vật lý khác nhau; một số trang cũng có thể được chia sẻ có chủ đích. Kernel đổi ngữ cảnh địa chỉ khi chuyển giữa các không gian cần thiết. Swap hoặc backing store có thể giúp hệ thống giữ nhiều vùng nhớ hơn lượng RAM đang resident, nhưng chậm hơn RAM và không biến bộ nhớ đĩa thành RAM miễn phí.

**Thiết bị.** Giao diện của các ổ đĩa, card mạng và thiết bị khác không giống nhau. Driver che bớt khác biệt đó và nối các yêu cầu của kernel với phần cứng. Không phải thiết bị nào cũng được truy cập bằng một file trong `/dev`; mạng, chẳng hạn, chủ yếu dùng các API socket và giao diện network.

**System call và hỗ trợ.** Những thao tác như `open`, `read`, `write`, `fork` hoặc `execve` tạo ranh giới có kiểm soát giữa chương trình và kernel. Các thiết bị giả như `/dev/null` cũng được trình bày qua giao diện đặc biệt: ghi vào đó thì dữ liệu bị bỏ đi, còn đọc trả về EOF. Một giao diện trông giống file không có nghĩa nó lưu bytes như file thường.

## Một lệnh trở thành process như thế nào?

Khi nhập `ls` trong Bash, shell phân tích dòng lệnh và tìm lệnh theo quy tắc của nó. Một đường đi khái niệm phổ biến là shell tạo process con, đặt các stream/redirection cần thiết, rồi gọi một hàm trong họ `exec` để thay chương trình đang chạy trong process con bằng `ls`. Kernel nạp ảnh chương trình; `ls` gọi system call để đọc directory và ghi kết quả ra stdout; cuối cùng shell thu exit status và hiện prompt lại.

`fork()` tạo process con với trạng thái ban đầu gần giống process cha; việc triển khai thường trì hoãn sao chép trang nhớ cho tới khi cần ghi. `execve()` không tạo PID mới: khi thành công, nó thay chương trình và không quay về lệnh gọi cũ. Đây là mô hình giải thích tốt cách shell chạy lệnh; các thư viện và runtime có thể dùng `posix_spawn`, `clone` hoặc đường đi khác. Vì vậy, đừng xem cặp `fork`/`exec` là lời khẳng định mọi ứng dụng hiện đại luôn gọi đúng hai system call đó.

## Userspace là nhiều thành phần hợp tác

Một nhóm service có thể cung cấp DNS cache, log, cấu hình mạng, in ấn hoặc database; ứng dụng khác gọi chúng khi cần. Có thể vẽ thành các tầng để dễ thảo luận, nhưng Linux không áp một cây phân cấp duy nhất lên mọi process. Cách điều tra tốt hơn là hỏi thành phần nào gọi thành phần nào, qua API nào và yêu cầu đang dừng ở ranh giới nào.

## UID, GID và root

Kernel chủ yếu xét các UID/GID số gắn với process và đối tượng; tên như `nhan` được userspace phân giải từ cơ sở dữ liệu tài khoản. Group cho phép chia quyền giữa nhiều tài khoản. Thông tin danh tính của một process được thiết lập khi nó được tạo hoặc đổi identity; đổi file tài khoản không tự biến mọi process đang chạy thành một user khác.

Root thường là tài khoản có UID 0 và có quyền rất rộng theo nhiều phép kiểm tra truyền thống, nhưng process đó vẫn chạy ở user mode. Linux còn có capabilities, user namespace và policy như SELinux/AppArmor; vì vậy “UID 0” không phải lúc nào cũng đồng nghĩa toàn quyền trên mọi tài nguyên. Chạy service dưới danh tính riêng giúp giới hạn tác động nếu service bị lỗi hoặc bị khai thác.

## Tự kiểm tra

**Một core CPU có thể chạy hai process đồng thời không?** Không; kernel luân phiên chúng. Nhiều core có thể thật sự chạy nhiều task cùng lúc.

**Process A và B đọc cùng địa chỉ ảo thì có chắc đang đọc cùng ô RAM không?** Không. Mỗi process có thể có page table ánh xạ địa chỉ đó sang trang vật lý khác nhau; chia sẻ chỉ xảy ra khi được thiết lập.

**`execve()` có tạo process mới và đổi PID không?** Không. Nó thay ảnh chương trình trong process hiện tại; thường một bước tạo process đã xảy ra trước đó.

**Process root chạy trong kernel mode?** Không. UID 0 là danh tính userspace; privilege mode là trạng thái thực thi CPU.

## Đọc tiếp

Đi sâu vào [mô hình process](../process-model/), [địa chỉ ảo](../memory-address-space/), [system call](../system-calls-and-traps/) và [quyền người dùng](../linux-user-groups-sudo-authentication/). Từ cùng bản đồ này, có thể lần tiếp sang quản lý thiết bị và filesystem.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 1, tr. 1–10: abstraction, hardware/kernel/user space, process, memory, driver, system call, users và groups.
- [`fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html), [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html), [`credentials(7)`](https://man7.org/linux/man-pages/man7/credentials.7.html).

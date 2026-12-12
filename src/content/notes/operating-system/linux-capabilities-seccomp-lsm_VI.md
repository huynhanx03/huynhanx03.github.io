---
title: "Capabilities, seccomp và Linux security modules"
category: "Operating System"
tags: ["linux", "security", "capabilities", "seccomp"]
description: "Phân chia quyền quản trị, lọc syscall và đặt chính sách truy cập theo từng lớp của Linux."
updated: 2026-10-30
translationKey: "operating-system/linux-capabilities-seccomp-lsm"
---

Quyền bảo mật trên Linux không chỉ là câu hỏi “process có chạy bằng root không?”. Kernel kiểm tra credentials và capabilities; seccomp có thể giới hạn tập syscall; LSM như SELinux hoặc AppArmor có thể áp thêm policy truy cập. Mỗi lớp trả lời một câu hỏi khác nhau, nên ghép chúng lại thay vì mong một lớp làm hết mọi việc.

## Capabilities chia nhỏ một phần quyền của root

Trong kernel, capabilities là quyền đặc biệt gắn với từng thread. Chúng cho phép một số thao tác quản trị mà không cần trao toàn bộ quyền như UID 0. Ví dụ, CAP_NET_ADMIN cho phép một số thao tác quản trị mạng; CAP_NET_BIND_SERVICE cho phép bind cổng đặc quyền theo điều kiện của hệ thống.

Một thread có nhiều tập capability:

- **Permitted** là tập quyền thread có thể đưa vào effective set.
- **Effective** là tập quyền kernel dùng để cho phép các thao tác cần capability tại thời điểm kiểm tra.
- **Inheritable** tham gia phép tính quyền khi gọi execve cùng với capability của file.
- **Bounding** đặt trần các quyền có thể nhận qua exec; bỏ quyền khỏi bounding set thường không thể đảo lại trong thread đó.
- **Ambient** có thể truyền một số quyền qua exec của chương trình không có file capability, nếu các điều kiện liên quan được đáp ứng.

Các tập trên thuộc về credentials của thread. File capability lại là metadata trên executable, không phải bản sao các tập của thread. Khi gọi execve, kernel tính lại quyền dựa trên credentials hiện tại, file capability, trạng thái no_new_privs và các tập liên quan; không nên nghĩ rằng mọi child tự động giữ đúng quyền của cha.

Giảm quyền có ích khi service chỉ cần một năng lực hẹp, nhưng tên capability không nói hết mức rủi ro. CAP_SYS_ADMIN đặc biệt rộng và bao phủ nhiều thao tác. Root bên trong user namespace cũng không tự trở thành root có đầy đủ quyền trên host; capability bị giới hạn theo user namespace và quyền của các object ngoài namespace vẫn được kiểm tra.

getcap có thể xem file capability; capsh và /proc/PID/status giúp kiểm tra một số quyền của process. Kết quả là ảnh chụp tại thời điểm đọc, không thay cho việc xem cấu hình runtime đầy đủ.

## Seccomp giới hạn syscall mà process có thể gọi

Seccomp filter dùng chương trình BPF để xét số syscall và các giá trị đối số thô. Filter có thể cho phép syscall, trả lỗi, ghi log, trap, kill task hoặc chuyển một số yêu cầu qua cơ chế notification tùy policy và kernel.

Filter không được dereference con trỏ trong đối số. Nếu syscall nhận con trỏ tới pathname, seccomp nhìn thấy giá trị địa chỉ chứ không đọc chuỗi pathname phía sau. Vì vậy seccomp phù hợp để giới hạn bề mặt syscall, không phải policy “process chỉ được mở file /srv/report”.

Trước khi một process không đặc quyền cài filter, nó thường phải bật no_new_privs; trường hợp khác cần capability phù hợp trong user namespace. Filter đã cài có thể được kế thừa qua fork/clone và exec nếu policy vẫn cho phép các syscall đó. Filter quá hẹp có thể làm thư viện, chương trình con hoặc đường lỗi không hoạt động.

Seccomp tự nó không phải sandbox hoàn chỉnh. Nó không thay quyền file, namespace, giới hạn tài nguyên hay policy truy cập object ở LSM. Một filter cho phép openat cũng không chứng minh process được phép đọc mọi file; quyết định truy cập file vẫn qua các lớp khác.

## LSM thêm policy truy cập ở kernel

Linux Security Modules là framework các điểm kiểm tra bảo mật trong kernel. SELinux và AppArmor thường dùng framework này để áp policy mandatory access dựa trên label hoặc profile. Các module LSM khác có thể tập trung vào mục tiêu hẹp hơn; không nên coi tất cả LSM có cùng mô hình policy.

Unix owner/group/mode có thể cho phép thao tác nhưng LSM vẫn từ chối. Khi đó hãy kiểm tra audit log, SELinux AVC hoặc AppArmor denial để tìm policy và object liên quan, thay vì tắt LSM hay đặt profile quá rộng.

Có thể xem danh sách LSM đang hoạt động tại /sys/kernel/security/lsm nếu securityfs được mount và quyền cho phép. Danh sách module đang hoạt động không cho biết toàn bộ policy của từng module; cần xem công cụ và cấu hình của hệ thống.

## Ghép các lớp theo một ví dụ

Một dịch vụ web trong container có thể chạy bằng UID không đặc quyền; chỉ giữ capability thật sự cần; dùng seccomp để giảm syscall không dùng; dùng mount read-only cho hệ thống file không cần ghi; và áp AppArmor hoặc SELinux policy để giới hạn object có thể truy cập. Cgroup đặt quota CPU/bộ nhớ nhưng không quyết định quyền mở file. Namespace thay đổi cách nhìn một số tài nguyên nhưng không tự xóa mọi đường truy cập tới host.

Nếu process bị từ chối, chẩn đoán theo lớp:

1. Kiểm tra UID/GID, mode bits và ACL.
2. Kiểm tra capability trong effective set và giới hạn namespace.
3. Kiểm tra policy LSM và log audit.
4. Kiểm tra seccomp action nếu lỗi trùng với syscall bị lọc.
5. Kiểm tra mount flag, namespace và cgroup nếu tài nguyên hoặc đường dẫn bị giới hạn.

Không vội thêm quyền khi chưa biết lớp nào từ chối. Cấp thêm quyền có thể che lỗi cấu hình nhưng làm tăng hậu quả khi process bị khai thác.

## Tự kiểm tra

**Chạy bằng UID 0 có nghĩa process được mọi capability của host?** Không. User namespace, bounding set, runtime policy và LSM có thể giới hạn quyền.

**Seccomp có đọc pathname để cho phép một file nhưng chặn file khác?** Không. Filter không dereference con trỏ pathname; nó xét số syscall và các đối số thô.

**Unix mode bits cho phép đọc file thì chắc chắn process đọc được?** Không. LSM, mount policy, seccomp và namespace có thể ảnh hưởng đường truy cập.

**Cgroup CPU quota có cấp quyền truy cập file?** Không. Cgroup giới hạn tài nguyên; nó không thay cơ chế kiểm soát truy cập file.

+**Bài suy luận:** Một service mở được socket nhưng bind vào cổng đặc quyền bị từ chối. Policy seccomp cho phép syscall bind. Nếu capability được cấp thêm mà syscall vẫn bị seccomp từ chối thì capability có giải quyết được lỗi không?

**Lời giải:** Khi seccomp cho phép bind, hãy kiểm tra capability cần thiết như CAP_NET_BIND_SERVICE và phạm vi user/network namespace. Nếu filter thật sự từ chối bind, thêm capability không vượt qua được filter. Hai lớp kiểm tra độc lập; xác định lớp nào từ chối trước khi sửa quyền.

## Đọc tiếp

- [Vòng đời container và giới hạn bảo mật](../container-lifecycle-and-security/) kết hợp capabilities, seccomp, LSM, namespace và cgroup.
- [Namespace và cgroup trong container](../container-namespaces-cgroups/) phân biệt cách nhìn tài nguyên với cách giới hạn mức dùng.
- [Mount, mount namespace và ranh giới filesystem](../mount-options-and-filesystem-namespace/) giải thích ro, nodev, nosuid và noexec.

## Nguồn tham khảo

- [capabilities(7)](https://man7.org/linux/man-pages/man7/capabilities.7.html), tập capability và chuyển quyền qua exec.
- [Linux kernel: Seccomp BPF](https://docs.kernel.org/userspace-api/seccomp_filter.html), dữ liệu filter, hành động và giới hạn không đọc con trỏ.
- [Linux kernel: LSM usage](https://docs.kernel.org/admin-guide/LSM/index.html), framework LSM và module hoạt động.
- [no_new_privs](https://docs.kernel.org/userspace-api/no_new_privs.html), điều kiện và bảo đảm của cờ không nhận quyền mới.

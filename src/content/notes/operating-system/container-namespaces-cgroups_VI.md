---
title: "Container: namespaces, cgroups và filesystem image"
category: "Operating System"
tags: ["containers", "namespaces", "cgroups", "linux"]
description: "Hiểu container là nhóm process được cô lập bằng tính năng kernel, không phải máy ảo thu nhỏ."
updated: 2026-10-28
translationKey: "operating-system/container-namespaces-cgroups"
---

Container không phải một chế độ kernel đơn lẻ. Đó là một nhóm process chạy với root filesystem, góc nhìn tài nguyên và giới hạn được ghép từ nhiều cơ chế Linux. Container Linux thông thường dùng chung kernel với host; phần user space có thể đến từ distro khác. Runtime như Docker, Podman hoặc containerd dựng môi trường rồi khởi chạy process trong đó.

## Namespaces tạo góc nhìn riêng

Linux namespace tạo góc nhìn riêng về một số tài nguyên toàn cục. PID namespace cho process thấy cây PID khác; mount namespace cho cây mount riêng; network namespace có interface, route, socket và firewall state riêng; IPC namespace tách một số cơ chế giao tiếp liên process; UTS namespace cho hostname/domain name riêng; user namespace ánh xạ UID/GID; cgroup namespace thay đổi góc nhìn về đường dẫn cgroup. Namespace có thể lồng nhau, nên process ở namespace cha vẫn có thể nhìn thấy tiến trình con theo quy tắc PID namespace.

Namespace không biến kernel thành ranh giới bảo mật tuyệt đối. Process vẫn gọi cùng kernel; mount nhạy cảm, thiết bị, capability và quyền truy cập vẫn cần được kiểm soát. User namespace có thể ánh xạ UID 0 trong container sang UID không đặc quyền trên host; vì vậy “root trong container” không nhất thiết là root host, nhưng kết quả phụ thuộc mapping, runtime và cấu hình.

## Cgroups giới hạn và đo tài nguyên

Cgroup nhóm process theo cây phân cấp để theo dõi hoặc kiểm soát CPU, memory, I/O và số process. Controller nào dùng được phụ thuộc kernel và cấu hình hierarchy. Giới hạn CPU có thể throttling dù host còn CPU; memory limit có thể làm cgroup gặp OOM dù host còn RAM; `pids.max` giới hạn số process/thread trong cgroup. Cgroup cũng cung cấp counter và pressure signal để điều tra chứ không chỉ đặt trần.

Resource limit `rlimit` áp dụng cho một process và quan hệ process con theo từng loại limit; cgroup gom một workload để đo/đặt giới hạn ở cấp nhóm. Hai cách có phạm vi khác nhau.

Namespace trả lời “process nhìn thấy gì”; cgroup trả lời “nhóm process dùng bao nhiêu”. Chúng bổ sung nhau nhưng không tự tạo filesystem, giảm quyền hay cấu hình mạng hoàn chỉnh.

## Image, layer và writable layer

Container cần một root filesystem để process tra executable, thư viện, cấu hình và dữ liệu. `chroot` chỉ đổi thư mục gốc process nhìn thấy; tự nó không cô lập PID, mạng, mount, device hay system call, nên không phải một sandbox hoàn chỉnh. Runtime hiện đại kết hợp mount namespace, root filesystem riêng, user mapping, quyền và policy khác.

Image thường được lưu thành các lớp filesystem chỉ đọc. Runtime ghép các lớp dưới với lớp ghi riêng cho từng container; OverlayFS có thể dùng lower layer chung, upper layer ghi thay đổi và copy-up file khi lần đầu sửa. Cách này chia sẻ base data, nhưng file mới/đổi trong writable layer thuộc vòng đời container. Volume hoặc bind mount có vòng đời bên ngoài container và phù hợp hơn với dữ liệu phải giữ.

Image không tự là sandbox bảo mật. Runtime còn phải quyết định capability, syscall policy (ví dụ seccomp), LSM policy như SELinux/AppArmor, quyền user namespace, thiết bị được phép và mount. Giảm quyền theo nguyên tắc tối thiểu; chạy non-root và filesystem chỉ đọc khi ứng dụng cho phép; hạn chế host path, socket quản trị và secret. Tác động chính xác phụ thuộc runtime, kernel và distro.

### Mỗi lớp bảo vệ một ranh giới khác nhau

| Cơ chế | Nó kiểm soát điều gì? | Điều nó không tự bảo đảm |
|---|---|---|
| Namespace | Góc nhìn về PID, mount, network, IPC, user và một số tài nguyên khác | Không tạo kernel riêng; không tự giới hạn CPU/RAM và không chặn mọi truy cập tới host |
| Cgroup | Gom workload, đo và giới hạn CPU, memory, I/O hoặc số process theo controller bật | Không phải policy phân quyền cho file hay system call |
| Linux capabilities | Chia một số thao tác đặc quyền thành các quyền có thể cấp/bỏ riêng | Không phải system-call filter; từng thao tác vẫn có kiểm tra capability và namespace riêng |
| Seccomp | Cho phép, từ chối hoặc xử lý syscall theo số hiệu và đối số | Không thay filesystem/LSM policy; filter không hiểu ý nghĩa cấp cao của một syscall |
| LSM như SELinux/AppArmor | Áp dụng policy kiểm soát truy cập lên đối tượng kernel | Chỉ có tác dụng theo policy thật sự được nạp và gắn vào workload |
| Mount và device policy | Quyết định cây file, host path, thiết bị nào được đưa vào container | Một bind mount hoặc socket quản trị quá rộng có thể mở lại quyền mà namespace khác đã che |

Hãy đọc cấu hình như nhiều lớp chồng lên nhau. Ví dụ, namespace có thể khiến process thấy một root filesystem riêng, nhưng bind mount host `/` vào trong lại cho process đường truy cập tới file host; user namespace có thể đổi ý nghĩa UID 0, nhưng một capability mạnh, thiết bị được mở rộng hoặc syscall nhạy cảm vẫn cần được xét theo cấu hình cụ thể. Cgroup chủ yếu kiểm soát lượng tài nguyên; seccomp giảm tập syscall; LSM quyết định một số truy cập tới đối tượng. Không lớp nào thay thế các lớp còn lại. Khi workload không tin cậy, cần đánh giá cả kernel dùng chung và cân nhắc VM làm ranh giới kernel riêng.

## VM và container

| Thuộc tính | VM | Container Linux phổ biến |
| --- | --- | --- |
| Kernel | Guest kernel riêng | Chia sẻ kernel host |
| Khởi động | Khởi động guest OS | Khởi chạy process được cô lập |
| Cách ly | Qua hypervisor và thiết bị ảo | Qua namespace/cgroup/kernel policy |
| Tính tương thích | Có thể chạy OS khác trong giới hạn hypervisor | Phụ thuộc kernel tương thích host |

Đây là mô hình tổng quát; công nghệ như microVM/unikernel tạo biến thể. Chọn theo threat model, compatibility, startup, density và vận hành.

## Tóm tắt

- Container là process được cấu hình cách ly/giới hạn, thường chia sẻ kernel host.
- Namespace cô lập góc nhìn; cgroup nhóm và giới hạn tài nguyên.
- Image layer và writable layer có vòng đời khác volume dữ liệu.
- Container không phải sandbox tuyệt đối; kernel vẫn là shared attack surface.
- VM và container đánh đổi kernel isolation, chi phí và tương thích.

## Tự kiểm tra

**Container có kernel riêng như VM?** Container Linux phổ biến dùng kernel host.

**Namespace giới hạn CPU?** Không; cgroup quản lý tài nguyên CPU.

**Dữ liệu trong writable layer chắc chắn tồn tại sau khi xóa container?** Không; dữ liệu cần bền vững nên dùng volume/storage phù hợp.

## Đọc tiếp

Khi đưa container lên production, cần hiểu image provenance, network policy và resource limit; các phần đó nối sang topic Network.

## Tài liệu tham khảo

- [Linux namespaces(7)](https://man7.org/linux/man-pages/man7/namespaces.7.html)
- [Control Group v2, tài liệu kernel Linux](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [OverlayFS, tài liệu kernel Linux](https://docs.kernel.org/filesystems/overlayfs.html)
- [Seccomp BPF, tài liệu kernel Linux](https://docs.kernel.org/userspace-api/seccomp_filter.html)
- [Linux Security Modules, tài liệu kernel Linux](https://docs.kernel.org/security/lsm.html)
- [Capabilities trong Linux, man page](https://man7.org/linux/man-pages/man7/capabilities.7.html)
- [Linux kernel self-protection](https://docs.kernel.org/security/self-protection.html)
- [Giới thiệu LXC](https://linuxcontainers.org/lxc/)

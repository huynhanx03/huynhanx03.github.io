---
title: "Vòng đời container, image và giới hạn bảo mật"
category: "Operating System"
tags: ["containers", "security", "runtime", "deployment"]
description: "Theo container từ build image tới runtime, quản lý secret, privilege và dữ liệu bền vững."
updated: 2026-10-28
translationKey: "operating-system/container-lifecycle-and-security"
---

Container thường được tạo từ image, cấu hình command/environment/mount, rồi runtime khởi chạy process trong namespace và cgroup. Khi process chính kết thúc, container có thể chuyển trạng thái stopped; restart policy do runtime/orchestrator quyết định.

Image là các lớp filesystem và cấu hình dùng để tạo container; container là instance có process đang hoặc đã chạy cùng writable state riêng. Các lệnh liệt kê container đang chạy có thể không hiện container đã thoát; container/image cũ vẫn chiếm dung lượng cho tới khi được dọn. Writable layer không nên là nơi duy nhất giữ dữ liệu cần tồn tại qua lần recreate.

## Build image và tạo container

Dockerfile/Containerfile mô tả cách tạo image. `FROM` chọn image nền, `RUN` thực thi lệnh trong lúc build và ghi kết quả thành layer, còn `CMD` đặt lệnh mặc định khi tạo container. Chúng diễn ra ở hai thời điểm khác nhau: `RUN` không chạy lại mỗi lần khởi động container; `CMD` không chạy khi đang build image. Build context là tập file được gửi cho builder, nên cần loại bỏ source, secret và artifact local không cần thiết.

Quy trình khái niệm:

```sh
docker build -t app:1.0 .
docker run --rm --init --name app app:1.0
docker ps -a
docker image ls
```

Các lệnh trên giả định thư mục hiện tại có Dockerfile hợp lệ và runtime đã cài; không chạy chúng chỉ để xem nội dung. `docker run` tạo instance từ image rồi khởi chạy process. `--rm` tự xóa container sau khi process kết thúc; image vẫn còn. `docker ps` mặc định chỉ liệt kê container đang chạy, còn `docker ps -a` gồm cả container đã dừng. `docker image ls` giúp thấy image không còn tag; xóa nhầm image/container có thể làm mất trạng thái trong writable layer, nên kiểm tra ID và mount dữ liệu trước khi dọn.

Container image không phải một VM đã boot sẵn. Trong lúc build, builder có thể tạo container tạm để chạy `RUN`, rồi lưu filesystem result thành layer/image; những container tạm thường được dọn, còn layer/cache được giữ để tái sử dụng. `CMD`/`ENTRYPOINT` chỉ quyết định process khởi chạy lúc runtime. Ví dụ Dockerfile của sách chạy cài Bash bằng `RUN` lúc build, nhưng khởi chạy Bash từ `CMD` khi bắt đầu container.

## Image reproducible và provenance

Dockerfile/Containerfile mô tả các bước tạo image. Pin version/digest, dùng base image được cập nhật và giảm tool không cần thiết giúp giảm drift và bề mặt tấn công. Tag như `latest` có thể trỏ nội dung khác theo thời gian; deployment quan trọng nên nhận dạng artifact bất biến.

Build context cần loại secret và file local không cần khỏi image. Secret đưa vào layer build có thể còn trong lịch sử image dù bị xóa ở layer sau. Dùng secret mount/build feature phù hợp và scan artifact.

## Runtime privilege

Giảm Linux capabilities, chạy non-root trong container, bật seccomp/AppArmor/SELinux phù hợp và giới hạn syscall/mount. Không mount `/var/run/docker.sock` hoặc host root filesystem cho workload không tin cậy nếu chưa hiểu quyền tương đương host.

Flag security khác nhau giữa runtime và distro. Mặc định an toàn cần được xác nhận; không sao chép cấu hình production từ snippet không rõ nguồn.

Quyền điều khiển daemon cũng là ranh giới bảo mật: Docker daemon thường có quyền root, nên thành viên nhóm `docker` có thể giành quyền rất cao trên host. Rootless mode của Docker/Podman giảm một phần đặc quyền nhưng networking, storage driver và khả năng tương thích có thể khác; cần kiểm tra đúng runtime và mode đang chạy.

Docker thường cung cấp API qua daemon; Podman có CLI tương tự và thường chạy không cần daemon thường trực, kể cả ở rootless mode. “Rootless” giảm quyền trực tiếp của runtime trên host nhưng không biến container thành VM, và có thể thay đổi network, storage, UID mapping, thiết bị hoặc khả năng sử dụng. LXC cũng dựng container từ namespace, cgroup, capability, seccomp và LSM; cách quản lý của nó thường gần với một Linux system container cần thiết lập rõ root filesystem và mạng hơn luồng image ứng dụng của Docker. Đây là khác biệt về mô hình phổ biến, không phải giới hạn cứng của mọi công cụ.

## Secret và dữ liệu

Environment variable tiện nhưng có thể lộ qua process inspection/log/dump; volume secret có quyền truy cập rõ thường phù hợp hơn. Secret cần rotation và không ghi vào image.

Container filesystem layer có thể biến mất khi recreate. Database, upload và state cần volume hoặc service lưu trữ bên ngoài với backup/recovery. Local volume trên một host vẫn chịu lỗi host/storage đó.

## Health check và shutdown

Process nên bắt tín hiệu dừng, hoàn tất request đang xử lý trong grace period, flush state cần thiết và thoát. Health check cần phân biệt liveness (process còn tiến triển) với readiness (đã sẵn sàng nhận traffic); probe quá gắt có thể gây restart loop.

Process chính trong container thường có PID 1 trong PID namespace. PID 1 có semantics signal đặc biệt: các signal có hành động mặc định là kết thúc thường bị bỏ qua nếu process không cài handler, nên ứng dụng phải chủ động xử lý `SIGTERM` để graceful shutdown. PID 1 cũng cần thu dọn process con mồ côi; nếu ứng dụng không làm tốt hai việc này, dùng init nhỏ như Docker `--init` hoặc supervisor phù hợp. Xem [Docker container run](https://docs.docker.com/reference/cli/docker/container/run/). Khi container dừng vì process chính thoát, runtime xử lý các process còn lại và restart policy.

Một container có thể chạy nhiều process. Quy ước một service chính mỗi container giúp vòng đời và health check dễ hiểu, nhưng kernel không cấm nhiều process; điều quan trọng là process cha/PID 1 phải thu dọn process con và dừng các process còn lại đúng cách.

## Điều phối nhiều container

Docker hoặc Podman chạy container trên một máy; chúng không tự giải quyết placement, rollout hay phục hồi trên cả cụm. Kubernetes có control plane nhận trạng thái mong muốn qua API, scheduler chọn node, còn kubelet trên worker node phối hợp với runtime qua Container Runtime Interface (CRI) để chạy Pod. Controller liên tục so sánh trạng thái thật với trạng thái mong muốn và tạo/cập nhật Pod khi cần. Service/networking, health probe, rollout và storage đều cần cấu hình riêng.

Kubernetes là lớp điều phối; nó không phải image builder hay một cách khác gọi Docker daemon cho mọi cluster. Kubernetes hiện dùng runtime tích hợp qua CRI, chẳng hạn containerd hoặc CRI-O. Image tuân thủ OCI có thể được build bằng Docker/Podman rồi dùng ở runtime tương thích; deployment vẫn cần tag/digest, policy và provenance. Orchestrator giúp quản lý số lượng lớn instance nhưng thêm control plane, network, storage, permission và quy trình nâng cấp để vận hành.

## Chi phí và giới hạn thực tế

Container không bỏ đi máy nền, kernel, patching hay tài nguyên. Mỗi image vẫn cần user-space libraries; nhiều image có thể lặp dữ liệu dù layer chia sẻ được. CPU/memory limit chỉ phân bổ phần host có thật, và ghi dữ liệu/log vào writable layer khiến dung lượng tăng hoặc mất khi xóa/recreate. Log cần được chuyển tới nơi lưu trữ có vòng đời riêng. Tag có thể trỏ tới nội dung mới, nên `latest` không bảo đảm build lặp lại; pin version/digest và xác minh nguồn image. Một container không làm ứng dụng khởi động nhanh hơn nếu chính ứng dụng vốn khởi động chậm.

## Tóm tắt

- Image nên được nhận dạng bất biến và build từ nguồn có provenance.
- Secret không nên ghi vào build layer hoặc log.
- Giảm quyền runtime, capabilities, mounts và syscall surface.
- Dữ liệu cần bền vững phải nằm trên volume/storage có backup.
- Readiness, liveness và graceful shutdown có mục đích khác nhau.

## Tự kiểm tra

**Xóa secret ở layer sau làm nó biến mất khỏi image history?** Không đảm bảo; layer trước có thể vẫn chứa.

**Health check fail đồng nghĩa phải kill container ngay?** Chính sách tùy runtime; phân biệt readiness và liveness.

**Volume trên host là backup?** Không; cần bản sao độc lập và kiểm thử restore.

**Bài suy luận:** Container chạy một shell làm PID 1; shell khởi chạy server con nhưng không chuyển tiếp SIGTERM. Runtime gửi SIGTERM rồi hết thời gian chờ và buộc dừng container. Vì sao server không hoàn tất cleanup, và có thể sửa kiến trúc process thế nào?

**Lời giải:** PID 1 trong PID namespace có quy tắc nhận signal đặc biệt. Nếu nó không cài handler phù hợp hoặc không chuyển tiếp signal, server con có thể không nhận yêu cầu dừng để flush dữ liệu và đóng kết nối. Dùng ứng dụng làm process chính qua exec, hoặc dùng init nhỏ có khả năng chuyển tiếp signal và thu nhận child; sau đó vẫn kiểm tra graceful shutdown trong grace period thực tế.

## Đọc tiếp

Phần network giải thích container network namespace, bridge, NAT và service discovery.

## Tài liệu tham khảo

- [Dockerfile reference](https://docs.docker.com/reference/dockerfile/)
- [Docker: chạy container](https://docs.docker.com/reference/cli/docker/container/run/)
- [Podman: rootless mode](https://docs.podman.io/en/latest/markdown/podman.1.html)
- [Giới thiệu LXC](https://linuxcontainers.org/lxc/)
- [Kubernetes: các thành phần](https://kubernetes.io/docs/concepts/overview/components/)
- [Kubernetes: Container Runtime Interface](https://kubernetes.io/docs/concepts/containers/cri/)
- [pid_namespaces(7)](https://www.man7.org/linux/man-pages/man7/pid_namespaces.7.html), hành vi init process và signal trong PID namespace.

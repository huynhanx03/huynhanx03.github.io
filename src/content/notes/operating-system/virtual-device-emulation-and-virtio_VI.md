---
title: "Thiết bị ảo: emulation, paravirtualization và virtio"
category: "Operating System"
tags: ["virtualization", "device", "virtio"]
description: "So sánh thiết bị giả lập đầy đủ với paravirtualized device và theo dõi đường đi I/O qua host."
sources:
  - title: "Virtual I/O Device Specification, Version 1.3"
    url: "https://docs.oasis-open.org/virtio/virtio/v1.3/virtio-v1.3.html"
  - title: "Virtio on Linux: Linux kernel documentation"
    url: "https://www.kernel.org/doc/html/latest/driver-api/virtio/virtio.html"
updated: 2026-10-28
translationKey: "operating-system/virtual-device-emulation-and-virtio"
---

Guest cần disk, network card, console và nhiều thiết bị khác. Hypervisor có thể mô phỏng một phần cứng quen thuộc để guest dùng driver chuẩn, hoặc cung cấp giao diện paravirtualized để giảm chi phí mô phỏng.

## Emulation và device model

Device emulation trình bày register, interrupt và protocol giống một thiết bị thật. Guest driver giao tiếp như bình thường; hypervisor chuyển thao tác thành I/O host. Tính tương thích cao nhưng mỗi thao tác có thể gây VM exit hoặc xử lý phần mềm.

Paravirtualization công bố giao diện biết mình đang chạy trong VM. Virtio dùng frontend driver trong guest và backend ở host, trao đổi request qua shared virtqueue. Cách này giảm mô phỏng phần cứng cũ nhưng cần driver phù hợp.

### Theo một request trong virtqueue

Trong split virtqueue, guest frontend đặt buffer mô tả request vào descriptor table, ghi chỉ số descriptor vào available ring rồi cập nhật vị trí producer. Sau khi dữ liệu đã được công bố đúng thứ tự bộ nhớ, guest có thể gửi notification (kick) cho backend. Backend đọc request, xử lý I/O rồi ghi descriptor hoàn tất và số byte hợp lệ vào used ring; frontend đọc kết quả và có thể nhận interrupt hoặc notification. Descriptor có thể nối nhiều vùng buffer, chẳng hạn header và payload, nên một request không nhất thiết nằm trong một vùng RAM liên tục.

Notification không phải lúc nào cũng cần cho từng request. Guest và backend có thể gom nhiều request, tắt bớt notification hoặc poll theo ngưỡng để giảm interrupt và VM exit; đổi lại, batching/polling có thể làm tăng độ trễ hoặc tiêu thụ CPU. Split ring tách vùng guest ghi với vùng device ghi; packed ring dùng vòng descriptor gọn hơn với cờ trạng thái và bit wrap. Driver/backend phải thương lượng feature và định dạng tương thích trước khi dùng.

## I/O path và isolation

Một packet có thể đi từ guest socket qua guest network stack, virtio queue, vhost/backend, bridge hoặc virtual switch rồi tới NIC. Disk I/O đi qua guest filesystem/block layer, virtual controller, host file/block backend và thiết bị. Mỗi lớp có queue, cache, batching và giới hạn riêng.

Backend có thể chạy trong tiến trình userspace như QEMU hoặc dùng vhost để chuyển một phần datapath vào kernel. Vhost tránh một số lần chuyển user/kernel hoặc xử lý trong VMM, nhưng không bỏ guest network/block stack, queue, host policy hay thiết bị vật lý. Nhiều virtqueue có thể phân chia xử lý giữa CPU/vCPU; số queue, affinity và interrupt coalescing có thể đổi throughput lẫn tail latency. Vì vậy, “virtio nhanh hơn” là một đánh đổi theo workload và cấu hình, không phải bảo đảm không có overhead.

Device passthrough cho guest điều khiển thiết bị gần trực tiếp, thường qua IOMMU để giới hạn DMA. Passthrough giảm một số chi phí nhưng làm migration/chia sẻ khó hơn và tăng yêu cầu cấu hình isolation.

## Tự kiểm tra

**Virtio có phải mô phỏng y hệt card vật lý?** Không; đó là giao diện paravirtualized.

**Passthrough bỏ được IOMMU?** Không an toàn; DMA isolation là phần quan trọng.

**Tăng tốc guest chắc chắn giải quyết latency?** Không; còn host scheduling, queueing và thiết bị vật lý.

## Đọc tiếp

Container dùng kernel host chung nên network/device isolation được dựng bằng namespace, cgroup và policy khác VM.

## Tài liệu tham khảo

- [Virtio 1.3, phần virtqueue](https://docs.oasis-open.org/virtio/virtio/v1.3/virtio-v1.3.html)
- [Virtio trên Linux](https://www.kernel.org/doc/html/latest/driver-api/virtio/virtio.html)

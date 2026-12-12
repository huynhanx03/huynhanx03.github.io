---
title: "Virtual Devices: Emulation, Paravirtualization, and virtio"
category: "Operating System"
tags: ["virtualization", "device", "virtio"]
description: "Compare fully emulated devices with paravirtualized devices and trace the I/O path through the host."
sources:
  - title: "Virtual I/O Device Specification, Version 1.3"
    url: "https://docs.oasis-open.org/virtio/virtio/v1.3/virtio-v1.3.html"
  - title: "Virtio on Linux: Linux kernel documentation"
    url: "https://www.kernel.org/doc/html/latest/driver-api/virtio/virtio.html"
updated: 2026-10-28
translationKey: "operating-system/virtual-device-emulation-and-virtio"
---

A guest needs a disk, network card, console, and other devices. A hypervisor can emulate familiar hardware so the guest uses standard drivers, or provide a paravirtualized interface that reduces emulation overhead.

## Emulation and the device model

Device emulation presents registers, interrupts, and protocols like those of a real device. The guest driver communicates as usual; the hypervisor turns operations into host I/O. Compatibility is high, but each operation may cause a VM exit or software handling.

Paravirtualization exposes an interface that knows it is running in a VM. virtio uses a frontend driver in the guest and a backend on the host, exchanging requests through a shared virtqueue. This reduces emulation of older hardware but requires a suitable driver.

### Follow one request through a virtqueue

With a split virtqueue, the guest frontend places buffer descriptions in the descriptor table, writes a descriptor index to the available ring, and advances its producer position. After publishing the data in the required memory order, the guest may notify (kick) the backend. The backend reads the request, performs the I/O, then writes the completed descriptor and valid byte count to the used ring; the frontend reads the result and may receive an interrupt or notification. A descriptor chain can describe multiple buffers, such as a header and payload, so a request need not occupy one contiguous RAM region.

Notifications do not have to happen for every request. The guest and backend can batch requests, suppress some notifications, or poll at a threshold to reduce interrupts and VM exits; batching or polling can instead add latency or consume CPU. A split ring separates guest-written and device-written areas. A packed ring uses a denser descriptor ring with state flags and wrap bits. The driver and backend must negotiate compatible features and formats before using them.

## I/O path and isolation

A packet may travel from a guest socket through the guest network stack, a virtio queue, a vhost/backend, a bridge or virtual switch, and then the NIC. Disk I/O travels through the guest filesystem and block layer, a virtual controller, the host file or block backend, and the device. Each layer has its own queues, caches, batching, and limits.

The backend may run in a userspace process such as QEMU, or use vhost to move part of the datapath into the kernel. Vhost avoids some user/kernel transitions or VMM processing, but it does not remove the guest network/block stack, queues, host policy, or physical device. Multiple virtqueues can distribute work across CPUs/vCPUs; queue count, affinity, and interrupt coalescing can change both throughput and tail latency. “virtio is faster” is therefore a workload- and configuration-dependent trade-off, not a guarantee of zero overhead.

Device passthrough lets a guest control a device almost directly, usually using an IOMMU to restrict DMA. Passthrough reduces some overhead but makes migration and sharing harder and raises isolation-configuration requirements.

## Check your understanding

**Is virtio an exact emulation of a physical card?** No; it is a paravirtualized interface.

**Is it safe to use passthrough without an IOMMU?** No; DMA isolation is important.

**Does guest acceleration guarantee low latency?** No; host scheduling, queueing, and the physical device still matter.

## Further reading

Containers share the host kernel, so network and device isolation uses namespaces, cgroups, and different policies than a VM.

## Further reading

- [Virtio 1.3, virtqueue sections](https://docs.oasis-open.org/virtio/virtio/v1.3/virtio-v1.3.html)
- [Virtio on Linux](https://www.kernel.org/doc/html/latest/driver-api/virtio/virtio.html)

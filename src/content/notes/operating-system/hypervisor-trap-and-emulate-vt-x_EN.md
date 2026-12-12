---
title: "CPU Virtualization: Trap-and-Emulate, VT-x, and Guest State"
category: "Operating System"
tags: ["virtualization", "cpu", "hypervisor"]
description: "Trace how a hypervisor shares the CPU, handles privileged operations, and switches between host and guest."
updated: 2026-10-29
translationKey: "operating-system/hypervisor-trap-and-emulate-vt-x"
---

A virtual machine runs a guest operating system as if it owned the CPU, but the hypervisor must retain real control. Most guest instructions should execute directly for good performance; sensitive operations must be controlled or emulated.

## Trap-and-emulate

In classic virtualization, the hypervisor runs the guest at a lower privilege level. A privileged instruction traps; the hypervisor emulates its safe effect on virtual state and resumes the guest. Some older x86 architectures had sensitive instructions that did not trap correctly at a lower level, requiring binary translation or paravirtualization.

## Hardware assistance

Intel VT-x and AMD-V provide guest and host modes, structures for saving guest state, and VM exits for events that require hypervisor handling. The CPU can run the guest directly in many situations, then exit for I/O, interrupts, or configuration operations that need intervention. VM exits have a cost, so hypervisors try to reduce unnecessary ones.

With Intel VMX, the hypervisor configures a VMCS to select guest state, host state, and which events cause VM exits. VM entry loads guest state; VM exit returns control to the hypervisor with information about why it happened. EPT adds another translation layer: guest virtual address → guest physical address → host physical address. AMD SVM stores guest configuration and state in a VMCB; Nested Paging provides the corresponding translation layer. These two address-translation stages let multiple VMs share RAM while keeping each guest within the memory the hypervisor allows.

### Follow one VM exit and return to the guest

Intel VMX **root/non-root** modes are virtualization modes, not privilege rings. A guest kernel can run at CPL 0 while in VMX non-root: it has high privilege inside its guest, but it does not control the physical machine like a hypervisor in VMX root.

Suppose the guest page table allows a write from virtual address `0x4000` to guest physical address `0x2000`, but EPT has no writable mapping for that guest-physical address. This is an illustrative trace; the addresses and state are not tied to a particular hardware configuration:

| Step | What happens? | Resulting state |
| --- | --- | --- |
| 1. Host prepares | The hypervisor writes guest/host state and intercept conditions into the VMCS; EPT describes the guest memory it allows. | The host is in VMX root. |
| 2. VM entry | `VMLAUNCH` or `VMRESUME` loads the prepared guest state. | The CPU runs the guest in VMX non-root. |
| 3. Guest executes | Ordinary computation runs directly. The guest writes to `0x4000`; its page table translates that address to GPA `0x2000`. | Guest paging allows the access, but it must still pass EPT. |
| 4. EPT blocks access | EPT has no suitable mapping or does not allow writes. In the exit path modeled here, the CPU records exit/address information and switches to host state. | VM exit returns control to the hypervisor; it does not by itself mean the guest crashed. |
| 5. Hypervisor decides | The hypervisor checks the GPA and access type. It may allocate a host-physical frame beginning at `0x12000` and add a writable EPT mapping. If policy denies access, it keeps the mapping blocked and handles this as a VM fault. | The decision follows the VM's permission policy, not just whether a frame is free. |
| 6. VM re-entry | The hypervisor executes `VMRESUME` with suitable guest state. The guest instruction that did not complete is retried. | If the new mapping is valid, the write passes both layers; otherwise the guest may exit again. |

Separate faults at the two levels: if the guest page table rejects `0x4000`, the guest kernel normally receives a page fault and handles it. If the guest has a mapping to a GPA but host EPT/Nested Paging does not permit that GPA to reach host RAM, the hypervisor handles the second-stage fault. Some Intel configurations can deliver certain EPT violations as a guest virtualization exception (`#VE`); the table describes the ordinary VM-exit path in its stated model, not every configuration. On AMD SVM, a nested page fault has the `VMEXIT_NPF` code (`0x400`); the VMCB's `EXITINFO2` field contains the faulting guest-physical address.

Two translation stages are two logical steps; they do not mean every memory access reads both page tables from RAM, because processors can cache combined translations. A VM exit also is not a trap from every special instruction: intercept controls determine which operations need to return control to the hypervisor.

## CPU scheduling for VMs

A vCPU is a virtual execution thread that the host scheduler places on a real logical CPU. The guest has its own scheduler, so the two scheduling layers interact. A runnable vCPU still leaves guest tasks delayed if the host does not allocate CPU time. Oversubscription can improve utilization but increase latency and steal time.

## Check your understanding

**Must the hypervisor emulate every instruction?** No; most run directly on the CPU.

**Does one vCPU always correspond to one dedicated physical core?** No.

**Can the guest schedule a thread while the host is not running its vCPU?** No; guest time stops until the host schedules it.

**The guest allows an address, but the hypervisor has not mapped its GPA to host RAM. Which layer handles that first?** The hypervisor: the guest page table allowed the access, but EPT/Nested Paging has not allowed it to reach host memory.

## Further reading

Memory virtualization adds page-table layers to translate a guest virtual address to host physical memory.

## Sources

- *Inside the Machine*, Chapter 12, “Virtualization Technology” (print p. 253; supplied PDF p. 275). The book gives a brief summary of the virtual processor and VMM; the VMCS/EPT trace above is supplementary explanation.
- [Intel SDM, Volume 3C](https://www.intel.com/content/www/us/en/content-details/812396/intel-64-and-ia-32-architectures-software-developer-s-manual-volume-3c-system-programming-guide-part-3.html), chapters on VMX operation, VM entries/exits, and EPT; checked 2026-10-29.
- [AMD64 Architecture Programmer’s Manual, Volume 2, revision 3.44](https://docs.amd.com/v/u/en-US/24593_3.44_APM_Vol2), SVM, VMCB, Nested Paging, and `VMEXIT_NPF`; checked 2026-10-29.

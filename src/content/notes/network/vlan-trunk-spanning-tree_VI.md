---
title: "VLAN access/trunk và spanning tree"
category: "Network"
tags: ["network", "ethernet", "vlan", "switching"]
description: "Hiểu access port, trunk 802.1Q và spanning tree ngăn vòng lặp layer 2 trong topology có đường dư."
sources:
  - title: "IEEE 802.1Q-2022: Bridges and Bridged Networks"
    url: "https://standards.ieee.org/ieee/802.3/802.1Q/10323/"
  - title: "Cisco IOS XE: Configure VLAN Trunks"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/vlan/vlan-configuration-guide/configure-vlan-trunks.html"
  - title: "Cisco: VLAN 0 Priority Tagging Support"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/connectedgrid/cg-switch-sw-master/software/configuration/guide/vlan0/b_vlan_0.html"
  - title: "Linux kernel: Ethernet Bridging"
    url: "https://docs.kernel.org/networking/bridge.html"
  - title: "Linux man-pages: bridge(8)"
    url: "https://man7.org/linux/man-pages/man8/bridge.8.html"
updated: 2026-10-29
translationKey: "network/vlan-trunk-spanning-tree"
---

VLAN chia một switch fabric thành broadcast domain logic. Access port thường gắn thiết bị đầu cuối vào một VLAN; trunk mang nhiều VLAN giữa switch, router hoặc hypervisor. Cấu hình hai đầu không khớp có thể khiến frame đi sai VLAN hoặc bị drop.

## 802.1Q tag

Ethernet trunk thường gắn tag VLAN ID vào frame. Native VLAN/untagged traffic tùy cấu hình vendor; mismatch có thể tạo lỗ hổng hoặc kết nối khó chẩn đoán. VLAN ID chỉ có ý nghĩa trong phạm vi layer 2; muốn giao tiếp giữa VLAN cần routing/policy layer 3.

Tag 802.1Q thêm 4 byte giữa source MAC và EtherType: TPID nhận diện tag, còn Tag Control Information chứa PCP 3 bit để đánh dấu priority, DEI 1 bit cho chỉ dấu discard eligibility, và VID 12 bit. VID 0 dùng cho priority tag không gán VLAN thông thường; VID 4095 được dành riêng, nên dải VLAN thường dùng là 1–4094. Việc gắn priority không tự bảo đảm QoS: thiết bị trên đường đi phải ánh xạ và áp dụng policy tương ứng. Tag tăng kích thước frame layer 2 nhưng thường không làm đổi cấu hình IP MTU 1500 của payload.

PCP có tám giá trị mã hóa, từ 0 đến 7. Chúng biểu diễn mức ưu tiên để thiết bị có thể dùng trong chính sách xếp hàng; con số cao hơn không tự tạo băng thông hay bảo đảm độ trễ. VID 0 cho phép mang PCP mà không chỉ định một VLAN thông thường: cổng nhận vẫn phân loại frame theo cấu hình cổng, chẳng hạn PVID.

## Theo dấu frame qua access–trunk–access

Giả sử máy A và B cùng thuộc VLAN 10 nhưng nối vào hai switch. Cổng access của A gán frame đi vào VLAN 10; trunk giữa hai switch cho phép VLAN 10; cổng access phía B cũng thuộc VLAN 10. Ta giả sử MAC của B đã được học để tập trung theo dõi cách frame giữ VLAN của nó.

```text
Máy A ── frame không tag ── SW1 ══ frame VID 10 ══ SW2 ── frame không tag ── Máy B
          access VLAN 10       trunk: cho VLAN 10       access VLAN 10
```

| Chặng | Switch diễn giải VLAN ra sao? | Frame trên dây |
| --- | --- | --- |
| A → cổng access của SW1 | Cổng đưa frame không tag vào VLAN 10 theo cấu hình access/PVID. Switch học MAC nguồn trong ngữ cảnh VLAN 10. | Không tag từ A đến SW1. |
| SW1 → trunk | SW1 chỉ gửi frame VLAN 10 nếu trunk cho phép VLAN này và cổng đang ở trạng thái chuyển tiếp. Với native VLAN là 99, VLAN 10 được gửi kèm tag VID 10 theo cấu hình trunk thông thường. | Có tag 802.1Q VID 10. |
| Trunk → SW2 | SW2 đọc VID 10, kiểm tra membership/allowed list của trunk rồi học MAC nguồn dưới VLAN 10. | Vẫn có tag VID 10 ở liên kết trunk. |
| SW2 → B | Cổng access chọn VLAN 10; khi gửi tới thiết bị đầu cuối, switch thường bỏ tag. Máy B không cần tự biết VLAN ID. | Không tag từ SW2 đến B. |

Nếu VLAN 10 không có trong allowed list, frame dừng ở trunk dù SW1 đã học MAC của A lúc nhận frame. Nếu hai đầu trunk đặt native VLAN khác nhau, frame đi ra không tag trên một đầu có thể bị đầu kia gán vào VLAN khác. Cách phát tag cho native VLAN có thể cấu hình khác nhau theo thiết bị; vì vậy hãy kiểm tra cả VLAN membership, allowed list, native VLAN và trạng thái STP ở hai đầu thay vì chỉ nhìn link có đang up hay không.

Trong Linux bridge, VLAN filtering phải được bật thì bridge mới xét đồng thời VLAN ID và MAC khi forward; mặc định filtering có thể đang tắt. `bridge vlan show` hiển thị bảng VLAN theo port. Trên một entry, `pvid` gán frame ingress không tag vào VLAN đó, còn `untagged` yêu cầu gửi frame của VLAN ấy ra port mà không kèm tag. Đây là semantics của Linux bridge/iproute2; switch hãng khác có thể dùng tên lệnh và mặc định khác.

## Vòng lặp và spanning tree

Đường dự phòng giữa switch tạo vòng lặp layer 2: broadcast có thể quay vòng và nhân bản, MAC table flapping. Spanning Tree Protocol (STP) trao đổi BPDU rồi chọn topology không vòng, đưa một số port vào trạng thái blocking/discarding. Nếu root bridge hoặc port role thay đổi, topology hội tụ lại.

RSTP hội tụ nhanh hơn STP cổ điển trong nhiều trường hợp. PortFast/edge mode giúp host port lên nhanh, nhưng bật trên đường nối switch có thể gây loop; BPDU Guard thường bảo vệ edge port.

## Chẩn đoán

Kiểm tra VLAN membership, trunk allowed list, native VLAN, STP root/port state, MAC table và counters ở cả hai đầu. Packet capture trên host có thể không hiện tag do NIC offload; switch mirror/SPAN hoặc tắt offload tạm thời có thể cần thiết.

## Tự kiểm tra

**VLAN tự định tuyến giữa các subnet?** Không.

**Trunk luôn tag mọi frame?** Native/untagged behavior phụ thuộc cấu hình.

**Đường dư layer 2 luôn tăng độ tin cậy mà không tác dụng phụ?** Không; cần loop prevention.

**SW1 đã học MAC nguồn của A trong VLAN 10, nhưng B không thấy ARP qua trunk. Nếu allowed list của trunk chỉ có VLAN 20, frame bị dừng ở đâu?** Ở bước trunk không chuyển VLAN 10. Switch vẫn có thể học MAC khi nhận frame tại access port trước khi quyết định không gửi VLAN 10 qua trunk; hãy kiểm tra membership/allowed list trước khi chẩn đoán IP.

## Đọc tiếp

Routing layer 3 kết nối các VLAN và áp dụng route/policy giữa các prefix.

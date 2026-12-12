---
title: "VLAN, bridge và cách STP ngăn vòng lặp layer 2"
category: "Network"
tags: ["network", "vlan", "switching", "stp"]
description: "Tìm hiểu VLAN và bridge, rồi tự tính cách STP chọn root, đường chính và port dự phòng trong mạng switch có đường vòng."
updated: 2026-10-28
translationKey: "network/vlan-bridging-loop-prevention"
---

VLAN chia một switch vật lý thành các broadcast domain logic. Một port access thường nối thiết bị đầu cuối vào một VLAN; trunk mang nhiều VLAN giữa các switch bằng tag 802.1Q. VLAN giúp chia mạng ở layer 2, nhưng không tự mã hóa traffic và cũng không thay thế routing hay firewall.

## Vì sao bridge cần spanning tree?

Switch là một bridge nhiều cổng: nó học địa chỉ MAC nguồn để biết thiết bị nằm sau port nào, rồi chuyển frame đến port phù hợp. Nếu các switch có đường nối thành vòng, một broadcast có thể quay lại điểm cũ và bị nhân bản liên tục. Ethernet frame không có TTL để tự dừng. Cùng lúc đó, switch có thể học một MAC ở nhiều port liên tiếp; hiện tượng này gọi là MAC flapping.

STP không dò vòng bằng cách nhìn từng frame dữ liệu. Các bridge trao đổi BPDU để mô tả topology, cùng chọn một cây không có vòng để chuyển dữ liệu. Những port không cần cho cây vẫn có thể duy trì kết nối vật lý và nhận BPDU, nhưng không chuyển frame dữ liệu. Vì thế mạng vẫn giữ đường dự phòng để dùng khi topology đổi.

## BPDU giúp các switch thống nhất điều gì?

Configuration BPDU mang các thông tin như Bridge ID mà switch tin là root, cost từ switch gửi đến root, Bridge ID của switch gửi, Port ID của port gửi và các timer. Những thông tin này được so sánh để tất cả bridge trong cùng spanning-tree instance đi đến một topology nhất quán.

Bridge ID được tạo từ priority, system-ID extension khi được dùng, và địa chỉ MAC. Giá trị Bridge ID nhỏ hơn thắng. Vì vậy, priority số nhỏ hơn có ưu tiên cao hơn; nếu priority bằng nhau thì phần định danh còn lại, thường là MAC, quyết định.

STP chọn vai trò theo hai bước:

1. **Chọn root bridge.** Bridge có Bridge ID thấp nhất làm mốc để cả spanning tree tính đường đi.
2. **Chọn root port và designated port.** Mỗi switch không phải root chọn đúng một root port: port có tổng path cost nhỏ nhất đến root. Trên mỗi LAN segment, bridge có thông tin đường về root tốt nhất giữ designated port và gửi BPDU đại diện cho segment đó.

Path cost là chi phí STP gán cho đường truyền; nó không phải phép đo latency. Mặc định thường liên quan đến tốc độ interface, nhưng cách tính và giá trị cụ thể phụ thuộc protocol mode, cấu hình và thiết bị.

Khi các ứng viên có cùng cost, STP dùng thêm thông tin trong BPDU: Bridge ID của bridge gửi, Port ID của port gửi, rồi Port ID của port nhận để phá hòa cuối cùng. Do đó, cùng một cost không có nghĩa là protocol chọn ngẫu nhiên.

## Tự tính cây trên một topology nhỏ

Giả sử có bốn switch A, B, C và D. Bridge ID theo thứ tự `A < B < C < D`. Cost hai chiều trên các link được cho như sau; đây là số minh họa để tính, không phải bảng cost theo tốc độ chuẩn:

| Link | STP path cost |
| --- | ---: |
| A–B | 4 |
| A–C | 4 |
| B–C | 4 |
| B–D | 20 |
| C–D | 4 |

Trước hết, A có Bridge ID thấp nhất nên là root. B và C đều đi thẳng đến A với cost 4, vì vậy port nối về A là root port của mỗi switch. D có hai đường đến root:

- Qua C: `4 + 4 = 8`.
- Qua B: `4 + 20 = 24`.

D chọn port nối với C làm root port vì cost 8 thấp hơn 24.

Tiếp theo, xét từng segment. Trên A–B và A–C, port của A là designated; port đối diện là root port. Trên C–D, C có cost đến root là 4 còn D là 8, nên C giữ designated port và D giữ root port. Trên B–D, B có cost 4 còn D có cost 8, nên B giữ designated port; port của D là đường dự phòng.

Riêng trên B–C, cả hai bridge có cost đến root bằng 4. B có Bridge ID thấp hơn nên port B–C của B là designated port, còn port B–C của C là alternate port trong RSTP. Ở STP cổ điển, port phía C là non-designated và ở trạng thái blocking.

Cây đang chuyển dữ liệu gồm A–B, A–C và C–D. Trên các segment B–C và B–D, một đầu port không chuyển frame dữ liệu nên topology không còn vòng. Cần gọi đúng là **port phía đó** đang bị ngăn chuyển dữ liệu; cả sợi cáp vẫn kết nối và port dự phòng vẫn có thể nhận BPDU.

## Vai trò của port khác với trạng thái của port

**Vai trò** trả lời port làm nhiệm vụ gì trong cây. **Trạng thái** trả lời port có đang học địa chỉ MAC hoặc chuyển frame dữ liệu hay không.

| Vai trò trong RSTP | Ý nghĩa | Trạng thái ổn định thường gặp |
| --- | --- | --- |
| Root | Đường tốt nhất từ switch không phải root lên root | Forwarding |
| Designated | Port được chọn để đại diện segment | Forwarding |
| Alternate | Đường thay thế đến root qua một bridge khác | Discarding |
| Backup | Port dự phòng trong cấu hình cùng một segment trên một bridge | Discarding |

Trong STP cổ điển, một port được đưa vào cây thường đi qua các trạng thái **blocking → listening → learning → forwarding**. Blocking không chuyển frame dữ liệu nhưng vẫn xử lý BPDU. Listening tham gia trao đổi thông tin nhưng chưa học MAC. Learning bắt đầu học MAC nguồn nhưng vẫn chưa chuyển frame dữ liệu. Forwarding vừa học MAC vừa chuyển frame. Disabled không tham gia spanning tree.

RSTP giữ riêng vai trò và trạng thái, đồng thời gộp các trạng thái không chuyển dữ liệu vào **discarding**; **learning** và **forwarding** vẫn tồn tại. Đây là lý do tài liệu có thể gọi cùng một port là alternate role và discarding state: hai từ mô tả hai khía cạnh khác nhau.

## STP cổ điển và RSTP khác nhau ở hội tụ

Trong STP cổ điển, khi một port đã đủ điều kiện chuyển tiếp, nó lần lượt chờ ở listening rồi learning. Với Forward Delay mặc định 15 giây trong mô hình kinh điển, riêng hai bước này có thể mất khoảng 30 giây; việc phát hiện mất thông tin root còn có thể phải chờ Max Age. Vì thế không nên xem 30 giây là con số tổng cố định cho mọi sự cố.

RSTP có thể chuyển port nhanh hơn nhờ trao đổi **proposal/agreement** trên link point-to-point. Switch gửi proposal; switch nhận thông tin mới đồng bộ các port không phải edge để cắt vòng trước, rồi gửi agreement. Sau khi nhận agreement, hai phía có thể đưa port phù hợp vào forwarding mà không chờ hết hai khoảng Forward Delay. Nếu phía bên kia không hỗ trợ cơ chế này hoặc link không phù hợp, quá trình có thể chậm hơn.

Port nối đến một host thường được cấu hình là **edge port**, cho phép vào forwarding nhanh vì host không tạo bridge loop. Edge mode chỉ đúng khi đầu kia thực sự là thiết bị đầu cuối. BPDU Guard thường được bật cùng edge mode để port bị vô hiệu hóa nếu nhận BPDU bất ngờ, thay vì cho một switch lạ ảnh hưởng topology.

MSTP gom nhiều VLAN vào một spanning-tree instance để giảm số cây cần quản lý. Cách ánh xạ VLAN và các mode như PVST/Rapid PVST có khác biệt theo hệ sinh thái switch; khi vận hành phải kiểm tra đúng mode và instance ở các đầu trunk.

## Cách đọc sự cố trong mạng thật

Khi client mất kết nối sau khi thêm link dự phòng, kiểm tra theo thứ tự:

1. VLAN của port access và allowed/native VLAN trên trunk có khớp hai đầu không?
2. Root Bridge ID có đúng thiết bị dự kiến không?
3. Root path cost và root port của mỗi switch có hợp lý không?
4. Port nào là designated, alternate hoặc backup; trạng thái của nó là gì?
5. Có topology change, port flap hoặc BPDU Guard vừa tác động không?
6. Các thiết bị trên link đang chạy cùng STP/RSTP mode và cùng instance mapping không?

Một VLAN là ranh giới broadcast theo cấu hình switch; nó không phải ranh giới mã hóa. Muốn lưu lượng giữa VLAN được kiểm soát, cần routing và chính sách phù hợp.

## Tóm tắt

- Vòng layer 2 có thể nhân bản broadcast và làm MAC table flapping; frame Ethernet không có TTL.
- STP dùng BPDU để chọn root, root port và designated port; các port dư giữ vai trò dự phòng.
- STP quyết định trạng thái trên từng port, không “tắt cả sợi cáp”.
- RSTP có thể hội tụ nhanh bằng proposal/agreement trên link phù hợp; edge port chỉ dùng cho kết nối không tạo bridge loop.
- VLAN phân chia broadcast domain nhưng không mã hóa traffic.

## Tự kiểm tra

**1. Vì sao D chọn C–D dù có link trực tiếp đến B?**

Đường D–C–A có cost `4 + 4 = 8`; D–B–A có cost `20 + 4 = 24`. Root port được chọn theo tổng cost, không theo số hop hay việc link có nối trực tiếp hay không.

**2. Ai giữ designated port trên segment B–C trong ví dụ?**

B và C cùng có root path cost 4, nên so Bridge ID. B thấp hơn; port của B là designated, port của C là alternate/discarding trong RSTP.

**3. Trên B–D, cả link hay chỉ một port không chuyển dữ liệu?**

Chỉ port phía D ở trạng thái alternate/discarding. Port phía B vẫn là designated và có thể chuyển dữ liệu trên segment.

**4. Vì sao STP cổ điển không lập tức mở một port dự phòng?**

Port cần có đủ thông tin topology để tránh tạo vòng tạm thời; nó đi qua listening và learning trước forwarding. RSTP dùng handshake để xác nhận an toàn nhanh hơn trên link phù hợp.

**5. RSTP có luôn chuyển port ngay lập tức không?**

Không. Khả năng chuyển nhanh phụ thuộc loại link, peer, trạng thái các port và cách cấu hình. Nếu không hoàn tất proposal/agreement, port có thể phải hội tụ theo cách chậm hơn.

## Đọc tiếp

- [Cisco IOS XE: STP roles, BPDUs và port states](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/stp/stp-configuration-guide/m-stp.html)
- [Cisco: cách RSTP dùng proposal/agreement và edge port](https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html)
- [Linux kernel: Ethernet bridge và STP](https://docs.kernel.org/networking/bridge.html)

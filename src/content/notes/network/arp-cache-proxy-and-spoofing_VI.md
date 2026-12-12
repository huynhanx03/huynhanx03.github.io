---
title: "ARP cache, proxy ARP và spoofing trong LAN"
category: "Network"
tags: ["network", "arp", "security", "lan"]
description: "Phân tích ARP cache lifecycle, proxy ARP và cách giả mạo mapping làm traffic đi sai đường."
updated: 2026-10-28
sources:
  - title: "IPv4 Address Conflict Detection (RFC 5227)"
    url: "https://www.rfc-editor.org/rfc/rfc5227.html"
  - title: "Configuring Dynamic ARP Inspection (Cisco)"
    url: "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/sec-crypto/fhs-sisf/fhs-and-sisf-configuration-guide/dynamic-arp-inspection.html"
  - title: "ip-neighbour(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-neighbour.8.html"
translationKey: "network/arp-cache-proxy-and-spoofing"
---

ARP resolution không hỏi mọi lần gửi packet. Host cache IP-to-MAC mapping và làm mới theo state/timeout. Mapping sai có thể khiến frame tới nhầm thiết bị dù IP route đúng.

Cache thường phân biệt entry đã phân giải với entry đang chờ phản hồi. Nếu IP on-link không tồn tại hoặc đang tắt, host có thể gửi lại ARP request; trong lúc đó entry còn ở trạng thái incomplete/pending rồi hết hạn hoặc chuyển failed. Số lần thử, thời gian chờ và cách hiển thị phụ thuộc hệ điều hành; khi chẩn đoán, hãy kiểm tra cấu hình và bảng neighbor của chính máy đang chạy.

Mapping động là **soft state**: nó được giữ một thời gian rồi bỏ hoặc xác minh lại để thay đổi phần cứng/topology có thể được phản ánh. Một host cũng thường học IP/MAC của requester khi nhận ARP request hợp lệ, nên request có thể cập nhật cache mà không cần đợi một packet IP từ requester.

## Proxy ARP

Proxy ARP cho phép router trả lời ARP thay một host đích, khiến sender gửi frame tới MAC của router; router sau đó forward packet theo routing table. Cơ chế này làm host nhìn đích như nằm trên cùng link, dù router sẽ chuyển tiếp packet tới mạng khác. Khi bắt gói, reply cho IP đích nhưng có MAC của router là dấu hiệu cần kiểm tra proxy ARP hoặc cấu hình đặc biệt, chứ chưa tự chứng minh có tấn công. Nếu thiết kế dùng Proxy ARP, cần ghi rõ thiết bị trả lời thay và route nào chuyển tiếp traffic.

## Gratuitous ARP và phát hiện địa chỉ trùng

**Gratuitous ARP** thường là request trong đó sender IP và target IP giống địa chỉ host định dùng. Nó có thể giúp phát hiện xung đột và báo cho các peer cập nhật cache khi MAC thay đổi. Nhưng gratuitous ARP đơn lẻ không phải một quy trình phát hiện xung đột hoàn chỉnh.

IPv4 **Address Conflict Detection (ACD)** theo [RFC 5227](https://www.rfc-editor.org/rfc/rfc5227.html) phân biệt probe với announcement. Probe dùng sender IP `0.0.0.0` và target IP là địa chỉ đang kiểm tra, nhờ vậy peer không học nhầm candidate address từ probe. Quy trình chuẩn bắt đầu bằng độ trễ ngẫu nhiên 0–1 giây, gửi 3 probe cách nhau ngẫu nhiên 1–2 giây, rồi chờ thêm 2 giây sau probe cuối để kiểm tra xung đột. Nếu địa chỉ không bị ai dùng, host gửi 2 announcement cách nhau 2 giây; có thể bắt đầu dùng địa chỉ ngay sau announcement đầu tiên.

ACD tiếp tục theo dõi xung đột khi host đang dùng địa chỉ. Khi thấy thiết bị khác tuyên bố cùng sender IP, host có thể ngừng dùng địa chỉ ngay; nếu cần giữ địa chỉ, có thể gửi một announcement tự bảo vệ. Nếu lại có xung đột trong 10 giây, host không tiếp tục tự bảo vệ bằng broadcast liên tục mà báo lỗi/ngừng dùng địa chỉ theo policy. Sau 10 xung đột, RFC yêu cầu giới hạn thử địa chỉ mới còn tối đa một lần mỗi 60 giây. DHCP client phát hiện địa chỉ được cấp đã có người dùng cần báo cho DHCP server bằng DHCPDECLINE.

## ARP spoofing

ARP không có authentication mặc định và reply không nhất thiết phải trả lời một request vừa gửi. Attacker cùng broadcast domain có thể gửi unsolicited reply quảng bá MAC của mình cho gateway IP, khiến traffic đi qua attacker. Attacker có thể đọc traffic không được mã hóa, chuyển tiếp/sửa traffic hoặc gây DoS; HTTPS với certificate validation đúng bảo vệ nội dung và danh tính dịch vụ, nhưng không ngăn attacker drop packet hay quan sát metadata.

Với host nhiều interface, mapping neighbor gắn với interface và subnet tương ứng. Trên Linux, đối chiếu `ip neigh show dev eth0` với `ip route get 192.0.2.20` để xác nhận neighbor và route đang dùng cùng một đường; đừng áp mapping của interface này cho interface khác.

## Phòng vệ

Trên switch có hỗ trợ, Dynamic ARP Inspection có thể đối chiếu IP/MAC trong ARP request/reply với DHCP snooping binding database; thiết bị dùng IP tĩnh cần policy hoặc ARP ACL tương ứng. DAI chỉ bảo vệ VLAN/port nơi được cấu hình và tin cậy đúng cách. Kết hợp DHCP snooping, port controls và VLAN segmentation; TLS/IPsec xác thực hoặc bảo vệ dữ liệu ở đầu-cuối nhưng không ngăn DoS.

Static neighbor entry chỉ cố định mapping trên một host; nó không xác thực thiết bị hay ngăn switch chuyển frame sai. Chỉ dùng cho một số endpoint có kiểm soát chặt, vì triển khai toàn mạng làm tăng gánh nặng cập nhật và failover.

## Tóm tắt

- ARP cache tăng hiệu quả nhưng mapping có lifetime/state.
- Proxy ARP trả lời thay peer và có thể làm topology khó hiểu.
- ARP reply không xác thực nên cùng LAN có thể spoof mapping.
- Gratuitous ARP báo một mapping; ACD probe/announcement là quy trình phát hiện xung đột rõ ràng hơn.
- Switch protection/segmentation và end-to-end crypto bổ trợ nhau.

## Tự kiểm tra

**TLS ngăn attacker ARP spoof làm rớt traffic?** Không; TLS có thể bảo vệ nội dung/identity nhưng attacker vẫn gây DoS.

**Proxy ARP chứng minh subnet mask của host đúng?** Không.

**Static ARP là giải pháp quy mô lớn đơn giản?** Không; quản trị mapping và failover khó.

## Đọc tiếp

Với IPv6, Neighbor Discovery có thêm RA/NS/NA và security considerations riêng.

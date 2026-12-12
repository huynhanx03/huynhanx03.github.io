---
title: "Broadcast, multicast và IGMP/MLD"
category: "Network"
tags: ["network", "multicast", "broadcast", "igmp"]
description: "Phân biệt broadcast với multicast, đọc mapping IP-to-MAC và hiểu phạm vi chuyển tiếp trong LAN."
updated: 2026-10-28
sources:
  - title: "Host Extensions for IP Multicasting (RFC 1112)"
    url: "https://www.rfc-editor.org/rfc/rfc1112.html"
  - title: "IPv6 Addressing Architecture (RFC 4291)"
    url: "https://www.rfc-editor.org/rfc/rfc4291.html"
  - title: "IPv6 Multicast Address Scopes (RFC 7346)"
    url: "https://www.rfc-editor.org/rfc/rfc7346.html"
  - title: "Unicast-Prefix-based IPv6 Multicast Addresses (RFC 3306)"
    url: "https://www.rfc-editor.org/rfc/rfc3306.html"
  - title: "Embedding the Rendezvous Point (RP) Address in an IPv6 Multicast Address (RFC 3956)"
    url: "https://www.rfc-editor.org/rfc/rfc3956.html"
  - title: "Updates to the IPv6 Multicast Addressing Architecture (RFC 7371)"
    url: "https://www.rfc-editor.org/rfc/rfc7371.html"
  - title: "A Method for Generating Link-Scoped IPv6 Multicast Addresses (RFC 4489)"
    url: "https://www.rfc-editor.org/rfc/rfc4489.html"
  - title: "Internet Group Management Protocol, Version 3 (RFC 9776)"
    url: "https://www.rfc-editor.org/rfc/rfc9776.html"
  - title: "Multicast Listener Discovery Version 2 (RFC 9777)"
    url: "https://www.rfc-editor.org/rfc/rfc9777.html"
  - title: "IPv4 Multicast Guidelines (RFC 5771)"
    url: "https://www.rfc-editor.org/rfc/rfc5771.html"
  - title: "Changing the Default for Directed Broadcasts in Routers (RFC 2644)"
    url: "https://www.rfc-editor.org/rfc/rfc2644.html"
translationKey: "network/ip-multicast-broadcast"
---

Unicast, anycast, multicast và broadcast khác nhau ở cách mạng xác định nơi nhận. Unicast nhắm tới một interface; anycast dùng một địa chỉ được gán cho nhiều điểm nhưng định tuyến đưa packet tới một điểm phù hợp; multicast nhắm tới nhóm interface đã đăng ký quan tâm; broadcast IPv4 nhắm tới mọi node trong phạm vi broadcast. IPv6 không có broadcast.

Multicast hữu ích khi một luồng có nhiều receiver. Sender gửi tới group; mạng có thể nhân bản packet tại các nhánh cần thiết. Việc này không có nghĩa mọi mạng đều hỗ trợ chuyển multicast xuyên router: membership trên LAN và multicast routing là hai phần riêng.

## Multicast group

IPv4 multicast dùng `224.0.0.0/4`; IPv6 dùng `ff00::/8`. Địa chỉ nhóm không phải địa chỉ host thông thường. Membership gắn với interface: một process có thể join cùng group trên nhiều interface hoặc chọn nguồn được nhận/bị loại. Process cũng có thể gửi tới group mà không join group đó.

Một địa chỉ IPv6 multicast bắt đầu bằng `ff`; các bit kế tiếp mô tả cờ và **scope** — ví dụ `ff02` là link-local, `ff0e` là global scope. Phần còn lại thường mang group ID, nhưng một số scheme chia lại các bit để mang thêm thông tin phân bổ. Vì vậy không nên đọc mọi địa chỉ chỉ bằng một sơ đồ bit duy nhất. Các bit từng được để dành trong sơ đồ cũ đã được định nghĩa lại làm cờ chung trong RFC 7371.

Với định dạng multicast dựa trên prefix unicast, cách chia hiện hành có dạng:

```text
| ff (8) | ff1: flags (4) | scope (4) | ff2: flags (4) | reserved (4) |
| prefix length (8) | unicast prefix (64) | group ID (32) |
```

`prefix length` cho biết bao nhiêu bit trong trường prefix có ý nghĩa, tối đa 64. RFC 7371 định nghĩa `ff2` từ các bit trước đây để dành; bốn bit `reserved` còn lại vẫn phải được xử lý theo định dạng tương ứng. Embedded-RP dùng một số cờ/trường theo quy tắc riêng, nên chỉ giải mã sau khi đã nhận ra loại địa chỉ.

### Prefix và rendezvous point có thể được mã hóa trong địa chỉ nhóm

RFC 3306 cho phép tạo IPv6 multicast group dựa trên prefix unicast của tổ chức. Cờ **P=1** báo rằng prefix được nhúng; **T=1** đánh dấu dạng địa chỉ tạm thời theo quy tắc của định dạng. Một trường cho biết độ dài prefix, tiếp theo là prefix và group ID. Nhờ vậy, việc cấp prefix unicast cũng giúp tổ chức tạo không gian group multicast riêng. Với dạng SSM trong RFC 3306, `plen=0` và trường prefix bằng 0, tạo dải `ff3x::/32`; source address trong packet xác định nguồn gửi, còn `x` là scope. Đây là một định dạng được chuẩn hóa, không có nghĩa mọi group multicast đều mang prefix như vậy.

RFC 3956 định nghĩa **Embedded-RP** cho ASM/PIM-SM: cờ **R=1** báo rằng group address mã hóa cách tìm RP. Định dạng giữ prefix unicast và độ dài prefix; một trường **RIID** mang interface ID của RP, từ đó router dựng lại địa chỉ unicast của RP. Ví dụ trong RFC, `ff7x:y20:2001:db8::/64` ánh xạ tới RP `2001:db8::y`: `x` là scope, `y` là RIID, còn `0x20` là prefix length 32. RFC 7371 cập nhật cách đọc các cờ và những bit từng mang nhãn “reserved”; không nên chép sơ đồ RFC 3306/RFC 3956 đời đầu như thể mọi bit vẫn để dành. Thiết bị chỉ xử lý group theo Embedded-RP nếu các router liên quan hỗ trợ scheme đó; chuỗi địa chỉ tự nó không bảo đảm có đường multicast hay RP đang hoạt động.

RFC 4489 còn mô tả một định dạng chuyên biệt cho multicast chỉ trong phạm vi link:

```text
| ff (8) | flags=0011 (4) | scope=1 or 2 (4) | reserved=0 (8) | plen=255 (8) | link-local IID (64) | group ID (32) |
```

IID phải lấy từ địa chỉ link-local đã qua Duplicate Address Detection. Scheme này chỉ áp dụng cho scope link-local hoặc hẹp hơn; nó không phải cách tạo group cho phạm vi site/global. Khi đọc hình địa chỉ trong sách, hãy nhận ra ý tưởng “địa chỉ có thể mang thông tin cấp phát”, rồi đối chiếu RFC hiện hành trước khi giải mã bit.

Trên Ethernet, IP multicast được ánh xạ trực tiếp sang MAC multicast chứ không cần ARP cho từng thành viên. IPv4 dùng `01:00:5e` cộng 23 bit thấp của group address; do chỉ có 23 bit cho mapping, **32 địa chỉ IPv4 multicast khác nhau có thể rơi vào cùng một MAC**. IPv6 dùng `33:33` cộng 32 bit thấp; rất nhiều group IPv6 vì vậy cũng chia sẻ MAC. NIC có thể lọc MAC bằng bảng hữu hạn hoặc hash nên đôi khi frame không thuộc group IP vẫn được đưa lên stack để IP kiểm tra và loại. MAC multicast chỉ giúp nhận frame ở link layer; nó không chứng minh host đã join chính xác group IP.

IGMP cho IPv4 và MLD cho IPv6 giúp host/router trao đổi membership trên link. Switch snooping theo message để chỉ chuyển multicast tới cổng có receiver, nhưng behavior phụ thuộc thiết bị/cấu hình.

## Link-local và định tuyến multicast

Scope trả lời câu hỏi packet multicast được phép đi xa đến đâu. Với IPv6, trường scope nằm trong địa chỉ multicast: `ff02` là link-local và `ff0e` là global scope; router không được chuyển packet vượt quá scope được chỉ định. Với IPv4, `224.0.0.0/24` dành cho multicast trên link cục bộ, còn `239.0.0.0/8` là dải quản trị cục bộ thường dùng trong một miền được cấu hình. Các ví dụ này không tự bật routing hay mở rộng phạm vi.

Trong **any-source multicast (ASM)**, receiver join một group và có thể nhận luồng từ nhiều sender. Trong **source-specific multicast (SSM)**, receiver chọn cặp nguồn + group, giúp xác định rõ luồng mong muốn và giảm một số phức tạp của ASM. Đây là semantics của membership/forwarding; bản thân địa chỉ group không đảm bảo Internet có multicast routing hay mọi router hỗ trợ.

IPv4 có các dải multicast và hai dạng broadcast khác nhau. Limited broadcast `255.255.255.255` chỉ dùng trên link cục bộ. Subnet-directed broadcast có phần host toàn bit 1 và chỉ tới một subnet cụ thể; router mặc định phải chặn nhận/chuyển tiếp loại broadcast này trừ khi quản trị viên bật rõ ràng, nhằm giảm nguy cơ khuếch đại traffic. Địa chỉ nguồn của packet broadcast vẫn là địa chỉ unicast của sender.

Multicast phổ biến trong discovery, streaming nội bộ và control protocol, nhưng Internet routing multicast không phổ biến như unicast. Nhiều ứng dụng dùng CDN hoặc application-layer replication thay thế.

## Broadcast trong IPv4

IPv4 có **limited broadcast** (`255.255.255.255`) cho link cục bộ và **subnet-directed broadcast** với phần host toàn bit 1. Broadcast Ethernet tới MAC `ff:ff:ff:ff:ff:ff`; mọi NIC trong broadcast domain phải xem xét frame. Router không chuyển limited broadcast sang mạng khác; directed broadcast bị chặn mặc định theo RFC 2644, trừ khi người quản trị chủ động bật. Vì tất cả host nhận được cùng yêu cầu, nhiều host có thể cùng trả lời và tạo lượng phản hồi lớn. Một số socket API còn yêu cầu ứng dụng bật quyền gửi broadcast như `SO_BROADCAST` để giảm phát tán nhầm.

Broadcast đơn giản và tiện khi chưa biết địa chỉ receiver, nhưng ảnh hưởng mọi host trong phạm vi. Multicast phức tạp hơn vì cần quản membership và forwarding state, đổi lại traffic chủ yếu tới link/host có listener. TCP là kết nối giữa hai endpoint unicast; broadcast/multicast thường được dùng với UDP hoặc ICMP, không phải TCP.

## Ai nhận được frame multicast?

Việc nhận diễn ra qua nhiều lớp: switch quyết định port nào nhận frame (có thể dùng IGMP/MLD snooping); NIC lọc destination MAC (có thể có false positive do hash/capacity); driver/IP kiểm tra group address; cuối cùng transport lọc port và socket membership/source filters. Vì mapping IP-to-MAC không duy nhất, việc NIC nhận frame không đồng nghĩa ứng dụng nhận datagram.

## Broadcast có giới hạn

Broadcast có thể tạo nhiều xử lý không cần thiết và thường không được router forward. IPv6 không có broadcast; các chức năng tương ứng dùng multicast hoặc anycast theo protocol. Giảm broadcast domain qua VLAN có thể kiểm soát phạm vi nhưng không tự giải quyết mọi vấn đề hiệu năng.

## Tóm tắt

- Unicast nhắm một interface; anycast chọn một trong nhiều interface cùng địa chỉ; multicast nhắm group; broadcast IPv4 nhắm mọi node trong phạm vi.
- IGMP/MLD theo dõi membership cho IPv4/IPv6.
- Switch snooping và router multicast cần hỗ trợ/cấu hình.
- Join group trên LAN không đồng nghĩa multicast được route toàn mạng.
- IPv6 dùng multicast thay cho broadcast.
- Một số định dạng IPv6 multicast mã hóa prefix unicast hoặc thông tin RP; ý nghĩa các cờ đã được RFC 7371 cập nhật.
- IP multicast-to-MAC mapping không duy nhất; NIC/stack tiếp tục lọc ở các lớp trên.
- IPv4 mapping dùng 23 bit thấp; IPv6 dùng 32 bit thấp, nên MAC collision là bình thường.
- Broadcast dễ triển khai nhưng làm mọi host trong phạm vi xử lý traffic; multicast cần membership state.

## Tự kiểm tra

**Multicast packet luôn được gửi tới mọi host như broadcast?** Không; mạng có thể lọc theo membership.

**IPv6 có broadcast address?** Không; protocol dùng multicast cho các chức năng liên quan.

**IGMP làm nhiệm vụ định tuyến multicast toàn Internet?** Không; IGMP quản lý membership trên link; routing là chức năng khác.

**Anycast có giống multicast?** Không. Anycast chọn một đích theo quyết định định tuyến; multicast phân phối tới các thành viên của group.

**Nhìn thấy frame multicast ở NIC chứng minh ứng dụng đã join đúng group?** Không. Ánh xạ IP-to-MAC có thể trùng; IP stack và socket vẫn phải lọc tiếp.

## Đọc tiếp

Sau IP và control plane, topic Transport Layer chuyển sang UDP/TCP và giao tiếp giữa process.

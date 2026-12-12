---
title: "Subnet CIDR qua ví dụ tính địa chỉ"
category: "Network"
tags: ["network", "ip", "cidr", "subnetting"]
description: "Tính network prefix bằng từng bit, chia VLSM theo nhu cầu và nhận ra khi nào có thể gộp route."
updated: 2026-10-28
sources:
  - title: "Classless Inter-domain Routing (CIDR): The Internet Address Assignment and Aggregation Plan (RFC 4632)"
    url: "https://www.rfc-editor.org/rfc/rfc4632.html"
  - title: "Using 31-Bit Prefixes on IPv4 Point-to-Point Links (RFC 3021)"
    url: "https://www.rfc-editor.org/rfc/rfc3021.html"
translationKey: "network/cidr-subnetting-worked-examples"
---

CIDR viết prefix length sau địa chỉ, chẳng hạn `/24`: số bit đầu dành cho network prefix. Phần bit còn lại phân biệt địa chỉ trong prefix. Cách tính bằng mask giúp xác định một đích có trực tiếp trên link hay phải đi qua router.

## Ví dụ IPv4 `/26`

`192.0.2.70/26` có 26 bit network và 6 bit host. Mask `/26` là `255.255.255.192`. Ta có thể tìm network address bằng phép AND giữa địa chỉ và mask:

| Octet cuối | Nhị phân | Ý nghĩa |
| --- | --- | --- |
| Địa chỉ `.70` | `01000110` | Sáu bit cuối là phần host |
| Mask `.192` | `11000000` | Hai bit đầu thuộc prefix trong octet này |
| AND | `01000000` | Giá trị `64`, nên network address là `.64` |

Kích thước block ở octet cuối là `256 − 192 = 64`. Các mạng bắt đầu ở `.0`, `.64`, `.128`, `.192`, nên `.70` thuộc `192.0.2.64/26`.

Trong mạng broadcast IPv4 thông thường này, `.64` là network address, `.127` là broadcast, và `.65` đến `.126` là địa chỉ host thường dùng. Một số prefix point-to-point hoặc cấu hình đặc biệt có quy tắc sử dụng khác; đừng áp máy móc công thức usable-host cho mọi môi trường.

## Chia một prefix theo nhu cầu: VLSM

Giả sử ta được cấp `192.0.2.0/24` và cần ba mạng LAN: một mạng cho 100 host, một cho 50 host và một cho 20 host. Mỗi subnet thông thường cần thêm địa chỉ network và broadcast, nên ta chọn kích thước block đủ chứa nhu cầu rồi làm tròn lên lũy thừa của hai.

| Nhu cầu host | Số bit host cần | Prefix | Phạm vi subnet | Host thường dùng |
| --- | ---: | ---: | --- | --- |
| 100 | 7 (`2^7 − 2 = 126`) | `/25` | `192.0.2.0–192.0.2.127` | `192.0.2.1–192.0.2.126` |
| 50 | 6 (`2^6 − 2 = 62`) | `/26` | `192.0.2.128–192.0.2.191` | `192.0.2.129–192.0.2.190` |
| 20 | 5 (`2^5 − 2 = 30`) | `/27` | `192.0.2.192–192.0.2.223` | `192.0.2.193–192.0.2.222` |

Ta cấp mạng lớn trước để tránh đặt một block nhỏ vào vị trí làm phần còn lại khó căn hàng. `/25`, `/26` và `/27` bắt đầu đúng ranh giới của kích thước tương ứng; chúng không chồng lấn và còn lại `192.0.2.224/27` cho nhu cầu sau. Đây là **Variable Length Subnet Masking (VLSM)**: các mạng con trong cùng một khối được dùng prefix khác nhau.

Quy tắc “trừ hai” trong bảng chỉ dùng cho subnet IPv4 broadcast thông thường. Với liên kết point-to-point, `/31` có thể cấp hai địa chỉ cho hai đầu theo RFC 3021; `/32` biểu diễn một địa chỉ đơn lẻ, thường dùng làm host route. Vì vậy, hãy xác định loại link và quy ước triển khai trước khi tính số host.

## Gộp route chỉ khi các bit thật sự khớp

Hai mạng `192.0.2.0/26` và `192.0.2.64/26` phủ liên tiếp `.0–.127`. Chúng có cùng độ dài prefix và cùng 25 bit đầu; bit còn lại của hai subnet khác nhau. Vì vậy có thể quảng bá chung `192.0.2.0/25`. Hai subnet `/26` khác, chẳng hạn `.0/26` và `.128/26`, không ghép thành một `/25` vì chúng không liên tiếp.

Route aggregation làm bảng định tuyến gọn hơn, nhưng route gộp chỉ an toàn khi router quảng bá có thể chuyển tiếp toàn bộ phạm vi được route đó bao phủ. Nếu router quảng bá `192.0.2.0/25` nhưng không có đường tới một phần bên trong, gói tới phần thiếu có thể bị rơi tại router đó. Gộp route không tạo ra kết nối; nó chỉ tóm tắt thông tin về đường đi.

## Cùng subnet hay cần router?

Host dùng prefix và routing table để xác định đường đi. Khi route phù hợp chỉ ra đích on-link, host thường ARP trực tiếp cho peer trên IPv4. Khi route chỉ ra next hop, host gửi frame tới MAC của router đó; địa chỉ IP đích trong packet vẫn là host cuối. Route cụ thể hơn được ưu tiên theo longest-prefix match; metric và policy routing có thể ảnh hưởng lựa chọn giữa các route cạnh tranh.

Subnet mask của interface là một phần thông tin, không phải toàn bộ quyết định. Trên Linux, `ip route get ADDRESS` cho biết kernel chọn route và next hop nào cho một đích cụ thể.

## IPv6

IPv6 dùng cùng ý tưởng prefix length, ví dụ `2001:db8:1::/64`. IPv6 không dùng broadcast; Neighbor Discovery thực hiện phân giải link-layer và nhiều chức năng control. `/64` phổ biến ở LAN để hỗ trợ SLAAC, nhưng route giữa site có thể dùng độ dài prefix khác.

## Tự kiểm tra

**`10.1.2.130/25` thuộc prefix nào?** Block size là 128, nên thuộc `10.1.2.128/25`.

**Có thể gộp `10.4.8.0/24` và `10.4.9.0/24` thành một route không?** Có. Hai block liên tiếp, căn hàng và cùng độ dài nên phủ đúng `10.4.8.0/23`. Nhưng router chỉ nên quảng bá route đó nếu nó có thể chuyển tiếp tới cả hai `/24`.

**IPv6 có broadcast address?** Không.

## Đọc tiếp

Khi biết đích ngoài subnet, routing table và longest-prefix match chọn next hop.

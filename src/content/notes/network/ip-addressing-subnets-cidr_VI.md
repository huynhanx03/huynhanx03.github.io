---
title: "Địa chỉ IP, subnet và CIDR"
category: "Network"
tags: ["network", "ip", "subnet", "cidr"]
description: "Đọc prefix, xác định địa chỉ cùng mạng và hiểu địa chỉ interface khác địa chỉ network/broadcast."
updated: 2026-10-28
sources:
  - title: "Classless Inter-domain Routing (CIDR) (RFC 4632)"
    url: "https://www.rfc-editor.org/rfc/rfc4632.html"
  - title: "Address Allocation for Private Internets (RFC 1918)"
    url: "https://www.rfc-editor.org/rfc/rfc1918.html"
  - title: "IPv4 Special-Purpose Address Space (IANA Registry)"
    url: "https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml"
  - title: "IPv6 Special-Purpose Address Space (IANA Registry)"
    url: "https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml"
  - title: "Unique Local IPv6 Unicast Addresses (RFC 4193)"
    url: "https://www.rfc-editor.org/rfc/rfc4193.html"
  - title: "Deprecating Site Local Addresses (RFC 3879)"
    url: "https://www.rfc-editor.org/rfc/rfc3879.html"
translationKey: "network/ip-addressing-subnets-cidr"
---

Địa chỉ IP được gán cho interface và phải được đọc cùng prefix length. Một máy có thể có nhiều interface, nhiều địa chỉ trên cùng interface, hoặc địa chỉ ảo; vì vậy IP không tự nhận diện một máy hay một người dùng. Prefix cho biết bao nhiêu bit đầu xác định mạng, còn các bit sau phân biệt địa chỉ bên trong prefix. CIDR viết dạng `address/prefix`, chẳng hạn `192.0.2.17/24`.

## Lớp địa chỉ IPv4: cách chia cũ

Trước CIDR, IPv4 thường được chia theo **lớp địa chỉ**. Vài bit đầu của địa chỉ cho biết lớp; mỗi lớp unicast có ranh giới network/host cố định:

| Lớp | Bit đầu | Dải địa chỉ lịch sử | Ranh giới mặc định | Vai trò |
| --- | --- | --- | --- | --- |
| A | `0` | `0.0.0.0`–`127.255.255.255` | `/8` | Unicast; `0/8` và `127/8` có mục đích đặc biệt, không phải dải host thông thường |
| B | `10` | `128.0.0.0`–`191.255.255.255` | `/16` | Unicast |
| C | `110` | `192.0.0.0`–`223.255.255.255` | `/24` | Unicast |
| D | `1110` | `224.0.0.0`–`239.255.255.255` | Không chia network/host như A–C | IPv4 multicast |
| E | `1111` | `240.0.0.0`–`255.255.255.255` | Không dùng như subnet unicast thông thường | Phần lớn được dành riêng; `255.255.255.255` là limited broadcast |

Các lớp A, B, C cấp những khối quá lớn hoặc quá nhỏ cho nhiều tổ chức. CIDR thay cách suy ra ranh giới từ lớp bằng prefix ghi rõ như `/19` hay `/27`; vì vậy trong mạng hiện nay, hãy đọc prefix và route thay vì đoán lớp từ octet đầu. Bảng này giúp hiểu các sách cũ, cấu hình cũ và thuật ngữ “classful”, không phải cách thiết kế subnet mới.

## Prefix giúp router chọn đường như thế nào?

Prefix length là phần bắt buộc để hiểu phạm vi của địa chỉ. Chẳng hạn, `10.1.2.3/24` cho biết 24 bit đầu là prefix; chỉ nhìn `10.1.2.3` thì chưa thể kết luận địa chỉ nào cùng subnet. CIDR cho phép mạng dùng các block có kích thước khác nhau thay vì buộc mọi mạng theo một vài kích thước cố định.

Router so khớp địa chỉ đích với các prefix trong bảng định tuyến. Nếu nhiều route cùng khớp, longest-prefix match ưu tiên route cụ thể nhất; các prefix liền nhau chỉ gộp được khi bit của chúng căn hàng chính xác. Vì vậy prefix ảnh hưởng trực tiếp tới route được chọn, traffic đi qua next hop nào và số lượng route cần quảng bá.

## Tính prefix IPv4

IPv4 có 32 bit. Prefix `/24` giữ 24 bit network và còn 8 bit host. Subnet mask tương ứng `255.255.255.0`; network address của `192.0.2.17/24` là `192.0.2.0`, vì host bit được đặt về 0.

Prefix nhỏ hơn có nhiều bit host hơn và bao phủ phạm vi lớn hơn. Số địa chỉ host dùng được phụ thuộc prefix và quy ước; `/31` có thể dùng cho point-to-point theo RFC, `/32` biểu diễn một host route. Tránh quy tắc đơn giản “luôn trừ 2” cho mọi prefix.

## Địa chỉ cùng prefix sẽ đi theo đường nào?

Host dùng prefix và routing table để tìm route cho đích. Khi route phù hợp nói đích on-link, host tìm địa chỉ link-layer của peer rồi gửi frame trực tiếp. Khi route chỉ ra next hop, frame được gửi tới router; IP packet vẫn mang địa chỉ IP của host cuối. Longest-prefix match ưu tiên route có prefix dài nhất, còn metric và policy routing có thể quyết định giữa nhiều route cùng phù hợp.

Ví dụ, host `192.0.2.10/24` muốn tới `192.0.2.80`: route connected `/24` thường đánh dấu đích on-link, nên ARP tìm MAC của peer. Khi gửi tới `198.51.100.20`, host tra route; nếu không có route cụ thể hơn, default route chọn gateway và ARP tìm MAC gateway. Trên Linux, `ip route get ADDRESS` cho thấy route thực tế cho một đích.

## Private, shared và special-use

Một vài dải IPv4 thường gặp có mục đích khác nhau:

| Prefix | Mục đích | Điều cần nhớ |
| --- | --- | --- |
| `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Private-use theo RFC 1918 | Có thể được nhiều tổ chức dùng lại; không có định danh toàn cầu duy nhất |
| `127.0.0.0/8` | Loopback | Gói gửi tới đây quay về chính host |
| `169.254.0.0/16` | Link-local | Chỉ có ý nghĩa trên link cục bộ; router không chuyển tiếp như địa chỉ Internet |
| `100.64.0.0/10` | Shared address space | Thường dùng giữa khách hàng và nhà mạng; không phải một dải RFC 1918 |
| `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` | Documentation | Dành cho ví dụ và tài liệu; không dùng làm địa chỉ dịch vụ Internet thật |

Đây là các ví dụ phổ biến, không phải toàn bộ danh sách. IANA duy trì registry riêng cho IPv4 và IPv6 special-purpose, cùng registry cho multicast; từng mục ghi nó có thể dùng làm source/destination hay được forward, nên nhãn “special” không tự nói đủ về khả năng định tuyến. Dải private có thể được route bên trong một tổ chức, nhưng không có tính duy nhất toàn cầu. Một mạng thường dùng NAT để kết nối các địa chỉ đó ra Internet; NAT không thay thế firewall policy.

IPv6 cũng có các dải thường gặp: `::` là địa chỉ unspecified, `::1` là loopback, `fe80::/10` là link-local, `fc00::/7` là unique-local, `2001:db8::/32` dành cho tài liệu và `ff00::/8` là multicast. Trong unique-local, phần `fd00::/8` được dùng cho địa chỉ cấp phát cục bộ. Hãy tra registry IANA để kiểm tra thuộc tính định tuyến hiện tại của từng dải.

IPv6 có 128 bit và cũng dùng prefix notation. Link-local address chỉ có ý nghĩa trên link; global unicast có thể được định tuyến theo policy; multicast gửi tới nhóm. IPv6 không có broadcast. Cách viết rút gọn địa chỉ, địa chỉ nhiều scope và tự cấu hình có quy tắc riêng; xem [bài địa chỉ và tự cấu hình IPv6](/vi/notes/network/ipv6-addressing-autoconfiguration/).

## Subnetting theo bài toán

Để chia prefix, xác định số mạng cần, số host mỗi mạng, yêu cầu tăng trưởng và các subnet được phép. Variable Length Subnet Mask cho phép dùng prefix khác nhau trong một tổ chức. Route aggregation gom prefix liên tiếp để giảm số entry, nhưng chỉ đúng khi các block thỏa điều kiện bit alignment.

Các prefix được phân bổ theo tầng quản lý: cơ quan điều phối toàn cầu ủy quyền cho registry khu vực, rồi tới ISP/tổ chức và cuối cùng là các mạng/interface. **Provider-aggregatable (PA)** thường dễ gộp vào prefix của ISP, giúp giảm route toàn cục, nhưng đổi ISP có thể phải đổi prefix. **Provider-independent (PI)** linh hoạt hơn khi đổi ISP, nhưng quảng bá độc lập có thể làm tăng số route và cần nhà mạng hỗ trợ. Multihoming vì thế phải cân bằng tính dự phòng, khả năng chuyển nhà mạng và tác động lên routing table; nhiều địa chỉ không tự tạo ra failover nếu policy/định tuyến chưa cấu hình.

**Anycast** dùng cùng một địa chỉ unicast được quảng bá từ nhiều vị trí; routing đưa gói tới một điểm phù hợp theo topology/policy, thường là điểm gần theo metric chứ không nhất thiết gần địa lý. Nó khác multicast, vốn giao dữ liệu tới các thành viên của một nhóm.

Sai prefix gây lỗi khó nhìn: host có thể nghĩ peer on-link rồi ARP vô ích, hoặc nghĩ peer ở xa và gửi gateway. Khi debug, kiểm tra địa chỉ, prefix, route và neighbor table cùng nhau.

## Tóm tắt

- IP address luôn cần prefix để suy ra network phạm vi.
- Cùng prefix thì gửi trực tiếp trên link; khác prefix thì dùng router.
- MAC next-hop và IP destination là hai địa chỉ khác vai trò.
- Private address cần NAT để truy cập Internet phổ biến, nhưng không tự bảo vệ host.
- IPv6 dùng địa chỉ 128 bit với prefix length và neighbor/autoconfig semantics riêng.
- Các lớp A–E là lịch sử; mạng hiện đại dùng prefix CIDR tường minh.

## Tự kiểm tra

**`192.0.2.17/24` có network address nào?** `192.0.2.0/24`.

**Gửi tới host ngoài subnet thì Ethernet destination là MAC của host cuối?** Thường là MAC của next-hop gateway trên link hiện tại.

**Private IP đồng nghĩa máy an toàn khỏi Internet?** Không; cần policy firewall và kiến trúc mạng.

## Đọc tiếp

Trước khi packet IP đi tới router, link layer cần chuyển frame trong LAN bằng Ethernet/Wi-Fi.

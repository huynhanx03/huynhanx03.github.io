---
title: "ARP và IPv6 Neighbor Discovery"
category: "Network"
tags: ["network", "arp", "ipv6", "neighbor discovery"]
description: "Tìm MAC của next hop trên LAN, đọc cache neighbor và hiểu giới hạn an toàn của ARP/ND."
updated: 2026-10-30
sources:
  - title: "Address Resolution Protocol (RFC 826)"
    url: "https://www.rfc-editor.org/rfc/rfc826.html"
  - title: "IPv4 Address Conflict Detection (RFC 5227)"
    url: "https://www.rfc-editor.org/rfc/rfc5227.html"
  - title: "Neighbor Discovery for IP version 6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
  - title: "Default Router Preferences and More-Specific Routes (RFC 4191)"
    url: "https://www.rfc-editor.org/rfc/rfc4191.html"
  - title: "Mobility Support in IPv6 (RFC 6275)"
    url: "https://www.rfc-editor.org/rfc/rfc6275.html"
  - title: "Neighbor Discovery Proxies (RFC 4389, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc4389.html"
  - title: "IPv6 Router Advertisement Flags Option (RFC 5175)"
    url: "https://www.rfc-editor.org/rfc/rfc5175.html"
  - title: "Discovering Provisioning Domain Names and Data (RFC 8801)"
    url: "https://www.rfc-editor.org/rfc/rfc8801.html"
  - title: "Captive-Portal Identification in DHCP and Router Advertisements (RFC 8910)"
    url: "https://www.rfc-editor.org/rfc/rfc8910.html"
  - title: "Discovering PREF64 in Router Advertisements (RFC 8781)"
    url: "https://www.rfc-editor.org/rfc/rfc8781.html"
  - title: "Discovery of Network-designated Resolvers (RFC 9463)"
    url: "https://www.rfc-editor.org/rfc/rfc9463.html"
  - title: "IPv6 over Non-Broadcast Multiple Access (NBMA) Networks (RFC 2491)"
    url: "https://www.rfc-editor.org/rfc/rfc2491.html"
  - title: "Support for Multiple Hash Algorithms in Cryptographically Generated Addresses (CGAs, RFC 4982)"
    url: "https://www.rfc-editor.org/rfc/rfc4982.html"
  - title: "Extensions to IPv6 Neighbor Discovery for Inverse Discovery (RFC 3122)"
    url: "https://www.rfc-editor.org/rfc/rfc3122.html"
  - title: "Security Implications of IPv6 Fragmentation with Neighbor Discovery (RFC 6980)"
    url: "https://www.rfc-editor.org/rfc/rfc6980.html"
  - title: "Implementation Advice for IPv6 Router Advertisement Guard (RFC 7113)"
    url: "https://www.rfc-editor.org/rfc/rfc7113.html"
  - title: "First-Hop Router Selection by Hosts in a Multi-Prefix Network (RFC 8028)"
    url: "https://www.rfc-editor.org/rfc/rfc8028.html"
  - title: "IPv6 Router Advertisement Options for DNS Configuration (RFC 8106)"
    url: "https://www.rfc-editor.org/rfc/rfc8106.html"
  - title: "SEcure Neighbor Discovery (SEND, RFC 3971)"
    url: "https://www.rfc-editor.org/rfc/rfc3971.html"
  - title: "Cryptographically Generated Addresses (CGA, RFC 3972)"
    url: "https://www.rfc-editor.org/rfc/rfc3972.html"
  - title: "Operational Security Considerations for IPv6 Networks (RFC 9099)"
    url: "https://www.rfc-editor.org/rfc/rfc9099.html"
  - title: "Neighbor Discovery Considerations in IPv6 Deployments (RFC 9898)"
    url: "https://www.rfc-editor.org/rfc/rfc9898.html"
  - title: "ICMPv6 Parameters Registry"
    url: "https://www.iana.org/assignments/icmpv6-parameters"
  - title: "SNAC Router Flag in ICMPv6 Router Advertisement Messages (active Internet-Draft)"
    url: "https://datatracker.ietf.org/doc/draft-ietf-6man-snac-router-ra-flag/"
  - title: "CGA Message Type Name Space and CGA SEC Registry"
    url: "https://www.iana.org/assignments/cga-message-types"
  - title: "ip-neighbour(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-neighbour.8.html"
translationKey: "network/arp-and-neighbor-discovery"
---

IP routing chọn next hop, nhưng Ethernet cần MAC destination để phát frame. IPv4 thường dùng ARP để ánh xạ địa chỉ IPv4 on-link sang MAC; IPv6 dùng Neighbor Discovery (ND) dựa trên ICMPv6.

## ARP request/reply

Nếu host chưa biết MAC tương ứng `192.0.2.1`, nó broadcast ARP request trong LAN hỏi ai sở hữu IP đó. Owner thường trả ARP reply unicast chứa MAC. Host nhận request có thể học mapping của bên hỏi từ chính ARP request, vì request đã mang cả sender IP và sender MAC. [RFC 826](https://www.rfc-editor.org/rfc/rfc826.html) mô tả bước cập nhật mapping trước khi tạo reply. Host cache mapping trong thời gian nhất định để không broadcast mọi packet.

Ví dụ, `192.0.2.10/24` lần đầu gửi tới `192.0.2.20`. Route cho biết đích on-link, nên host phát ARP request hỏi MAC của `.20`. Request mang sender IP/MAC của `.10`, target IP `.20` và target MAC chưa biết; mọi thiết bị trong cùng VLAN nhận broadcast. `.20` trả reply unicast, rồi `.10` gửi IP packet với Ethernet destination là MAC của `.20`.

Nếu `.10` gửi tới `198.51.100.20` qua gateway `192.0.2.1`, host hỏi ARP MAC của `.1`, không hỏi `.20`. Khi packet được gửi, IP destination vẫn là `198.51.100.20`, còn Ethernet destination là MAC của gateway. Nếu mapping cần thiết đã có trong neighbor cache, không cần trao đổi ARP trước packet đó.

ARP chỉ phân giải **địa chỉ on-link** cho IPv4 trên môi trường multi-access có thể broadcast. Khi host gửi tới IP ngoài subnet, nó phân giải MAC của next hop (thường là gateway), không hỏi ARP về server ở xa. Point-to-point như PPP không cần ARP khi hai đầu đã biết nhau qua cấu hình link.

## Đọc ARP frame

Trên Ethernet không gắn tag, EtherType `0x0806` cho biết payload là ARP. Phần ARP mang loại địa chỉ phần cứng và địa chỉ giao thức, độ dài của mỗi loại, mã thao tác, rồi các cặp sender/target hardware address và protocol address. Với Ethernet/IPv4, đây thường là MAC 6 byte và IPv4 4 byte; request có opcode 1, reply opcode 2. Target hardware address trong request thường để 0 vì mục tiêu là hỏi địa chỉ đó.

Với Ethernet/IPv4, thông điệp ARP có 28 byte: 8 byte trường cố định và 20 byte địa chỉ. Thứ tự là `HTYPE | PTYPE | HLEN | PLEN | OPER | SHA | SPA | THA | TPA`. Ví dụ, `HTYPE=1` là Ethernet, `PTYPE=0x0800` là IPv4, `HLEN=6`, `PLEN=4`, `OPER=1` là request và `OPER=2` là reply; SHA/THA dài 6 byte, SPA/TPA dài 4 byte. ARP không nằm bên trong IP packet.

Thông điệp ARP 28 byte chưa phải toàn bộ Ethernet frame. Với frame Ethernet không gắn tag, header MAC dài 14 byte và payload phải đạt ít nhất 46 byte; vì vậy Ethernet thêm 18 byte padding sau ARP. Cộng thêm FCS 4 byte, frame tối thiểu dài `14 + 28 + 18 + 4 = 64` byte. Padding chỉ hoàn thành kích thước tối thiểu của frame, không phải dữ liệu ARP; con số 64 byte không tính preamble, start-frame delimiter hay khoảng nghỉ liên frame.

ARP request thường đi tới MAC broadcast `ff:ff:ff:ff:ff:ff` trong broadcast domain. Mọi thiết bị cùng VLAN có thể nhận frame đó, kể cả host không chạy IPv4; host không xử lý ARP sẽ bỏ qua payload. ARP reply bình thường gửi unicast về MAC của requester. Switch chuyển broadcast trong cùng VLAN; router không chuyển tiếp broadcast Ethernet sang VLAN khác. Vì vậy ARP không phải cơ chế tìm MAC xuyên Internet.

Khi đọc packet capture, để ý hai địa chỉ đích ở hai lớp: IP packet có thể hướng tới server từ xa, còn Ethernet destination là MAC của gateway. Với một server on-link, trước khi gửi IP packet lần đầu, host thường phải nhận được ARP reply hoặc đã có cache hợp lệ.

## Neighbor Discovery trong IPv6

IPv6 ND là một nhóm chức năng chạy trên ICMPv6, không chỉ là bản thay thế ARP. Nó phân giải địa chỉ on-link, khám phá router, quảng bá prefix/configuration, phát hiện địa chỉ trùng, kiểm tra neighbor còn reachable hay không và gửi Redirect trong một số trường hợp.

Redirect có thể chỉ host tới next hop tốt hơn hoặc cho biết một địa chỉ thật ra nằm on-link. Trường Target/Destination, điều kiện router được gửi Redirect và cách host kiểm tra message được giải thích trong [bài ICMP error và rate limiting](/vi/notes/network/icmp-errors-and-rate-limits/).

### Neighbor Solicitation và Advertisement

Hai message có phần cố định 24 byte rồi mới tới các option. **NS type 135** chứa địa chỉ đích đang được hỏi; **NA type 136** chứa địa chỉ của node được trả lời. Phần cố định của mỗi message gồm Type, Code, Checksum, 4 byte Reserved/flags và một địa chỉ IPv6 16 byte. Code bằng 0; các bit Reserved phải được xử lý theo RFC.

| NS/NA được dùng để | Địa chỉ đích IPv6 | Điều cần đọc trong message |
| --- | --- | --- |
| Tìm MAC khi đã biết IPv6 on-link | Nhóm solicited-node được tính từ 24 bit thấp của địa chỉ đích | NS có Target Address; trên link lớp 2, NS multicast phải có Source Link-Layer Address option, trừ DAD dùng source `::`. NA trả lời thường unicast về máy hỏi và có Target Link-Layer Address option. |
| Kiểm tra reachability của neighbor đã biết | Địa chỉ unicast của neighbor | NS unicast dùng để probe; NA có cờ Solicited cho biết đây là phản hồi yêu cầu và giúp xác nhận đường truyền hai chiều. |
| Báo mapping thay đổi mà không có solicitation trước | Thường là All Nodes multicast | NA không được xem tự động là bằng chứng neighbor reachable; cần phân biệt việc học mapping với việc xác nhận chiều truyền tới neighbor. |

NA có ba cờ cần đọc riêng: **Router (R)** cho biết sender có đang là router; **Solicited (S)** phân biệt phản hồi của solicitation; **Override (O)** quyết định có thay mapping cache đã có bằng thông tin mới hay không. Đây là ba câu hỏi khác nhau: sender có chuyển tiếp packet không, message có được yêu cầu không, và mapping có được ghi đè không.

Với NA unicast thông thường trả lời NS, `S=1` và thường `O=1`; O nên bằng 0 nếu target là anycast, NA là phản hồi proxy, hoặc không có Target Link-Layer Address option. Nếu NS dùng source `::` trong DAD, NA phải gửi tới All Nodes và `S=0`, vì không có địa chỉ nguồn để trả lời unicast. Các trường hợp này lý giải vì sao không nên đọc một cờ đơn lẻ mà bỏ qua loại NS/NA và địa chỉ đích.

#### Đọc một trace NS → NA

Giả sử máy A cần gửi IPv6 packet tới máy B cùng link. Địa chỉ `ff02::1:ff00:b` dưới đây là nhóm solicited-node của target `fe80::b`; phần ví dụ dùng địa chỉ/MAC minh họa, không phải capture nguyên văn.

| Bước | IPv6 source → destination | ICMPv6 và cách diễn giải |
| --- | --- | --- |
| 1 | `fe80::a` → `ff02::1:ff00:b` | NS type 135, Target=`fe80::b`, Source Link-Layer Address=`02:00:00:00:00:0a`, Hop Limit 255. A hỏi máy nào đang sở hữu địa chỉ B. |
| 2 | `fe80::b` → `fe80::a` | NA type 136, Target=`fe80::b`, Target Link-Layer Address=`02:00:00:00:00:0b`, S=1, O=1, R=0, Hop Limit 255. B trả lời trực tiếp cho A; R=0 cho biết B không tự nhận là router. |
| 3 | `fe80::a` → `fe80::b` | Sau khi biết MAC của B, A mới gửi packet dữ liệu unicast, chẳng hạn ICMPv6 Echo Request. |

Với Ethernet, nhóm multicast IPv6 ở bước 1 ánh xạ xuống MAC `33:33:ff:00:00:0b`; frame vì thế chỉ tới các cổng tham gia nhóm tương ứng, không phải Ethernet broadcast. Phần NS/NA vẫn có Hop Limit 255 như mọi message ND.

NS/NA cũng giúp phát hiện đường tới neighbor còn hoạt động hay không. Neighbor Unreachability Detection (NUD) theo dõi **đường đi từ máy này tới neighbor**; nó không phải phép ping toàn mạng và chỉ cần chạy cho neighbor mà máy đang gửi unicast traffic tới.

| Trạng thái | Ý nghĩa và bước tiếp theo |
| --- | --- |
| `INCOMPLETE` | Máy đang phân giải địa chỉ link-layer bằng NS nhưng chưa nhận NA tương ứng. Nếu hết số lần thử, entry bị xóa. |
| `REACHABLE` | Có xác nhận tích cực gần đây. Một NA phản hồi solicitation có cờ Solicited=1 hoặc bằng chứng tích cực từ tầng cao hơn có thể xác nhận đường đi. |
| `STALE` | Mapping đã biết nhưng xác nhận reachability đã cũ. Không gửi probe ngay; khi có packet cần gửi, hệ thống dùng mapping rồi chuyển sang `DELAY`. |
| `DELAY` | Packet đã được gửi, hệ thống chờ một khoảng để tầng cao hơn cung cấp bằng chứng. Nếu chưa có, nó chuyển sang `PROBE`. |
| `PROBE` | Hệ thống gửi NS unicast để kiểm tra neighbor. NA solicited hoặc bằng chứng tích cực xác nhận lại entry; hết retry thì xóa entry để tìm next hop khác hoặc báo lỗi. |

Một NA unsolicited có thể cập nhật mapping, nhưng tự nó chỉ cho biết message đã đi từ sender tới ta; nó không chứng minh packet theo chiều ngược lại tới được sender. Vì vậy mapping nhận từ quảng bá không đồng nghĩa state `REACHABLE`. Các mốc tham chiếu trong RFC 4861 là `DELAY_FIRST_PROBE_TIME = 5` giây, `RetransTimer` mặc định `1000` ms và `MAX_UNICAST_SOLICIT = 3` probe. Đây là hằng số mặc định của thuật toán trong RFC, không phải cam kết mọi hệ điều hành luôn có đúng các giá trị đó; RA và cấu hình node có thể cung cấp timer khác.

### Router Advertisement và địa chỉ IPv6

Host gửi **Router Solicitation (RS, type 133)** tới All Routers `ff02::2` để hỏi router trên link quảng bá sớm. Phần cố định của RS dài 8 byte; nếu source là địa chỉ link-local thì RS trên Ethernet có Source Link-Layer Address option, còn khi source là `::` (ví dụ lúc khởi tạo) thì option này bị bỏ. Router gửi **Router Advertisement (RA, type 134)** định kỳ tới All Nodes `ff02::1`, hoặc có thể unicast trả lời host đã gửi RS. RA có source link-local. RS và RA đều là ICMPv6 ND nên IPv6 Hop Limit phải là 255; receiver kiểm tra giá trị này để chắc message không bị forward từ link khác.

Phần cố định của RA dài 16 byte trước các option. Các trường bên dưới giải đáp từng câu hỏi vận hành; chúng không phải một “cấu hình IPv6” duy nhất:

| Trường RA | Ý nghĩa khi đọc |
| --- | --- |
| `Current Hop Limit` | Hop Limit mặc định host nên dùng cho packet IPv6 gửi đi. Giá trị 0 có nghĩa router không chỉ định giá trị này. |
| `M` / `O` | `M=1`: địa chỉ được quản lý qua cấu hình stateful như DHCPv6. `O=1`: có thông tin cấu hình khác qua DHCPv6. Hai cờ không tự tắt SLAAC; cờ `A` trong Prefix Information là riêng. |
| `H` | Router sẵn sàng làm Home Agent cho Mobile IPv6; đây là tín hiệu dành cho mobility, không phải cách chọn default router thông thường. Xem [note Mobile IP](/vi/notes/network/mobile-ip-home-and-care-of-address/). |
| `Prf` | Mức ưu tiên default router: `01` cao, `00` trung bình (mặc định), `11` thấp, `10` dành riêng. Đây là ba mức ưu tiên, không phải metric định tuyến; RFC 4191 cũng định nghĩa Route Information option cho route cụ thể hơn. |
| `P` | Cờ của cơ chế ND Proxy trong RFC 4389, một RFC Experimental; không nên hiểu là tính năng proxy phổ biến, mặc định của IPv6. |
| `Router Lifetime` | Thời gian, tính bằng giây, node được dùng làm default router. Giá trị 0 loại router này khỏi vai trò default router, nhưng không làm mất Prefix Information, MTU hay option khác trong cùng RA. |
| `Reachable Time` | Thời gian cơ sở, tính bằng mili giây, mà NUD dùng sau một xác nhận reachability. Giá trị 0 nghĩa router không chỉ định; nó không có nghĩa “neighbor luôn reachable”. |
| `Retrans Timer` | Khoảng mili giây giữa các lần gửi lại NS trong address resolution/NUD. Giá trị 0 nghĩa router không chỉ định. |

RA còn có thể chứa **Prefix Information**, MTU, Route Information và option DNS. Trong Prefix Information, cờ **L** cho biết prefix có thể dùng để xác định đích on-link; cờ **A** cho phép dùng prefix để SLAAC. Ba lifetime thường bị gộp nhầm: **preferred lifetime** hết trước thì địa chỉ trở thành deprecated, không còn được ưu tiên cho kết nối mới; **valid lifetime** hết thì địa chỉ không còn hợp lệ; **router lifetime** chỉ quyết định có dùng router làm default next hop hay không.

Đọc các phần này cạnh nhau sẽ tránh suy luận quá mức: `M/O` nói về DHCPv6, `A` và `L` nằm trong Prefix Information, còn router lifetime là một trường độc lập. Route Information có thể nêu route cụ thể hơn, nhưng router không tự gửi toàn bộ bảng định tuyến của mình; DNS thường đi qua RDNSS/DNSSL trong RA hoặc qua DHCPv6. Chính sách host vẫn quyết định cách kết hợp các nguồn cấu hình.

**Ví dụ đọc RA:** router `fe80::1` gửi RA tới `ff02::1` với Router Lifetime `1800 s`; một Prefix Information quảng bá `2001:db8:1::/64`, `L=1`, `A=1`, Preferred Lifetime `3600 s`, Valid Lifetime `7200 s`. Kết luận: host có thể dùng router làm default trong 30 phút; prefix được dùng cho on-link determination và SLAAC; địa chỉ tạo từ prefix được ưu tiên tối đa 1 giờ, rồi có thể tiếp tục dùng nhưng không còn được ưu tiên thêm tối đa 1 giờ nữa. Nếu host nhận RA mới, cấu hình thay đổi theo thông tin mới và policy của host. Router Lifetime không rút ngắn Valid Lifetime của địa chỉ.

IPv6 không mặc định rằng mọi địa chỉ có prefix giống nhau đều on-link; host cần thông tin xác nhận, chẳng hạn RA Prefix Information, cấu hình, hoặc Redirect phù hợp. Đây là khác biệt quan trọng khi debug “cùng subnet” theo suy nghĩ lấy từ IPv4.

### Đọc option bên trong message ND

`Type` của option là **mã riêng bên trong message**, không phải ICMPv6 Type ở đầu packet. Ví dụ: một RA có ICMPv6 Type `134` nhưng có thể chứa option Type `1` (địa chỉ link-layer của router), Type `3` (Prefix Information) và Type `5` (MTU). Một message có thể chứa nhiều option và nhiều option cùng loại, chẳng hạn nhiều prefix.

Mọi ND option đều bắt đầu bằng hai byte `Option Type | Length`. `Length` là số đơn vị 8 byte, tính cả hai byte đầu: giá trị `1` nghĩa option dài 8 byte; Ethernet MAC 6 byte vừa với một option Type 1/2 như vậy. Giá trị `0` không hợp lệ và receiver phải bỏ toàn bộ ND message có option độ dài 0; nhờ vậy parser không bị mắc trong vòng lặp khi đọc option. Trường 8-bit có thể biểu diễn tối đa 255 đơn vị (2040 byte), nhưng kích thước packet và link MTU vẫn giới hạn option thực tế. Type không được biết hoặc option đã biết nhưng không áp dụng cho message đó được bỏ qua theo RFC 4861; option bắt buộc theo loại message thì vẫn phải có.

| Option Type | Mục đích khi đọc packet | Ghi chú sử dụng |
| ---: | --- | --- |
| `1` / `2` | Source / Target Link-Layer Address: địa chỉ lớp liên kết của sender hoặc target. | Type 1 thường xuất hiện trong RS, NS, RA; Type 2 trong NA và Redirect. Với Ethernet, `Length=1`. |
| `3` | Prefix Information: prefix, Prefix Length, cờ `L/A`, valid và preferred lifetimes. | `L=0` không có nghĩa prefix chắc chắn off-link; `A` độc lập với `L`. Mobile IPv6 định nghĩa thêm cờ `R`: khi bật, trường Prefix chứa địa chỉ global của router, không chỉ prefix. Xem [note SLAAC/DHCPv6](/vi/notes/network/dhcpv6-slaac-and-address-lifecycle/) và [Mobile IP](/vi/notes/network/mobile-ip-home-and-care-of-address/). |
| `4` | Redirected Header: phần packet IPv6 khiến router gửi Redirect. | Chỉ dùng trong Redirect; phần trích dẫn bị giới hạn để message không vượt MTU IPv6 tối thiểu. Bài [ICMP error và rate limiting](/vi/notes/network/icmp-errors-and-rate-limits/) giải thích cách dùng nó. |
| `5` | MTU đề xuất cho link, giá trị 32-bit. | Chủ yếu nằm trong RA khi MTU của link cần được quảng bá; các host trên cùng link nên dùng giá trị phù hợp được chấp nhận. |
| `6` | NBMA Shortcut Limit. | Option chuyên biệt cho mạng NBMA, không phải trường cần tìm trong trace Ethernet thông thường. |
| `7` / `8` | Advertisement Interval và Home Agent Information. | Dành cho Mobile IPv6: interval giúp node phát hiện đổi link; option Home Agent nêu preference/lifetime và chỉ phù hợp với router bật cờ `H`. |
| `9` / `10` | Source / Target Address List trong Inverse ND. | Ghép một địa chỉ link-layer đã biết với một hay nhiều địa chỉ IPv6; không phải phần của phân giải neighbor Ethernet thông thường. |
| `11`–`16` | CGA, RSA Signature, Timestamp, Nonce, Trust Anchor và Certificate. | Các option của SEND. Phần SEND phía dưới giải thích riêng điều mỗi option chứng minh và phần nào nó không chứng minh. |
| `17`, `19`, `20`, `27`, `28` | Địa chỉ/prefix, link-layer address, NA acknowledgment và handover key. | Tùy chọn signaling của Fast Mobile IPv6; xem [note Mobile IP](/vi/notes/network/mobile-ip-home-and-care-of-address/), không nhầm với NS/NA dùng để phân giải thường ngày. |
| `21` | PvD ID: nhận diện một miền cấu hình mạng (*Provisioning Domain*, RFC 8801). | Giúp host phân biệt cấu hình thuộc các đường kết nối khác nhau thay vì vô tình trộn gateway/DNS; host hiểu PvD có thể lấy thêm dữ liệu qua HTTPS. |
| `24` | Route Information: prefix off-link, mức ưu tiên router và lifetime route. | Có thể chọn route cụ thể hơn default route; khác với `Prf` ở header RA, vốn nói về độ ưu tiên default router. |
| `25` / `31` | Recursive DNS Server (RDNSS) và DNS Search List (DNSSL). | RA có thể phân phối địa chỉ DNS và search suffix cùng lifetime; xem [note SLAAC/DHCPv6](/vi/notes/network/dhcpv6-slaac-and-address-lifecycle/). |
| `26` | RA Flags Extension, còn gọi Expanded Flags Option. | Mở rộng không gian cờ của RA; đây là option riêng, không phải phần kéo dài trường cờ M/O/H/Prf/P trong header cơ bản. |
| `37` | Captive Portal: URI của API thông tin captive portal (RFC 8910). | Cho host biết mạng có thể đang yêu cầu đăng nhập/chấp thuận điều khoản và nơi hỏi trạng thái; option không tự thực hiện đăng nhập, cũng không xác thực router. |
| `38` | PREF64: prefix NAT64 được quảng bá cho host IPv6 (RFC 8781). | Giúp host biết prefix để tổng hợp địa chỉ IPv6 tới máy chủ IPv4, chẳng hạn khi cần DNS64 phía client; option không tự tạo NAT64 translator hay default route. |
| `144` | Encrypted DNS / DNR: thông tin khám phá resolver DNS mã hóa (RFC 9463). | Có thể mang tên miền xác thực (ADN), địa chỉ IP và tham số dịch vụ cho DoT/DoH/DoQ. Host vẫn phải xác minh chứng thư và tên resolver khi mở kết nối; bản thân RA không được option này xác thực. |
| `253` / `254` | Hai giá trị thử nghiệm theo RFC 3692. | Không dùng như option production nếu không có thỏa thuận thử nghiệm rõ ràng. |

#### RA Flags Extension thêm cờ ở đâu?

RA cơ bản dành sẵn 8 bit cờ trong header cố định, như `M`, `O`, `H`, `Prf` và `P`. **Expanded Flags Option (EFO, ND option Type 26)** là một option riêng nằm bên trong RA; nó không kéo dài header và không đổi ý nghĩa các bit cũ. RFC 5175 dành thêm 48 bit cho các cờ được chuẩn hóa về sau, đánh số 8–55.

Với `Length=1`, option dài đúng 8 byte: 1 byte Type, 1 byte Length và 6 byte chứa 48 bit. Trường Length vẫn đếm đơn vị 8 byte như các ND option khác. Router chỉ gửi EFO trong RA, nhiều nhất một lần, đặt nó trước option nào có ý nghĩa phụ thuộc vào cờ đó, không gửi nếu không bật cờ nào và đặt các bit chưa dùng bằng 0. Receiver bỏ qua EFO nếu nó xuất hiện ngoài RA hoặc Length bằng 0; nếu có nhiều EFO, chỉ xử lý option đầu. Receiver cũng phải bỏ qua bit chưa nhận biết và dùng Length để nhảy qua phần mở rộng mà nó không hiểu.

Khi giải mã một capture, trước tiên xác định Type `26` và Length, rồi đọc các bit theo [registry IANA hiện hành](https://www.iana.org/assignments/icmpv6-parameters); đừng suy ra một bit có ý nghĩa chỉ vì nó có vị trí trong option. Registry có thể thay đổi theo thời gian, còn sự có mặt của EFO không có nghĩa mọi host cùng link đều hiểu cờ đó. EFO cũng không xác thực router: RA vẫn chịu ranh giới tin cậy của Neighbor Discovery, và RFC 5175 lưu ý các bit tùy chọn có thể bị lạm dụng làm kênh mang dữ liệu ẩn.

Bảng trong *TCP/IP Illustrated* là ảnh chụp registry ở thời điểm xuất bản, không phải danh sách đầy đủ hiện nay. IANA đã đăng ký thêm option sau đó, nên khi giải mã Type mới hãy tra [registry ICMPv6 ND Options hiện hành](https://www.iana.org/assignments/icmpv6-parameters) và RFC của option; một mã có mặt trong registry cũng không có nghĩa mọi hệ thống đều triển khai nó.

Một vài option hiện đại giải quyết những vấn đề khác nhau dù đều đến qua RA. **PvD ID** nhóm thông tin cấu hình theo một đường kết nối; **Captive Portal** cho biết nơi lấy trạng thái cổng đăng nhập; **PREF64** cho host biết prefix NAT64; **DNR** giúp tìm resolver DNS mã hóa. Vì vậy, đừng gộp chúng thành “RA cấp địa chỉ”: chúng lần lượt giúp giữ cấu hình đa đường riêng biệt, phát hiện yêu cầu của mạng, đi từ IPv6 tới dịch vụ IPv4 và thiết lập DNS mã hóa.

#### Cờ S của SNAC Router: registry và bản nháp chưa khớp

Tính đến 30/10/2026, [registry IANA](https://www.iana.org/assignments/icmpv6-parameters) có dòng `S — SNAC Router Flag` tại RA flag bit 6 và dẫn tới bản nháp [draft-ietf-6man-snac-router-ra-flag-08](https://datatracker.ietf.org/doc/draft-ietf-6man-snac-router-ra-flag/). Bản nháp mô tả mục đích là giúp phân biệt cấu hình được quảng bá bởi **SNAC router** (*Stub Network Auto-Configuring router*) với router trung chuyển. Tuy vậy, trang trạng thái IETF vẫn đặt tài liệu trong hàng đợi xuất bản RFC, còn nội dung bản `-08` hiện ghi vị trí bit là TBD trong RA Flags Extension; registry và văn bản bản nháp vì thế chưa cho một mô tả wire-format nhất quán. Khi đọc packet hay triển khai, hãy kiểm tra RFC cuối cùng hoặc phiên bản tài liệu mới nhất; đừng tự suy ra vị trí bit chỉ từ tên `S`. Cờ này cũng không phải cơ chế xác thực router.

### Duplicate Address Detection

Trước khi dùng địa chỉ unicast mới, host thường thực hiện **DAD**: NS phát từ địa chỉ nguồn unspecified để hỏi xem target address đã có ai dùng chưa. Nếu phát hiện phản hồi/conflict, địa chỉ candidate không được đưa vào sử dụng bình thường. Vì source lúc này unspecified, NS không mang Source Link-Layer Address option như solicitation thông thường. DAD dựa trên link và xử lý multicast; nó không phải xác thực danh tính, và kết quả phụ thuộc vào thông điệp có tới được host hay không.

### Giới hạn an toàn

ND message dùng IPv6 Hop Limit 255; receiver kiểm tra giá trị này để loại message đã được forward từ link khác, bởi router giảm Hop Limit khi chuyển tiếp. Điều đó không xác thực thiết bị cùng link: rogue RA/NA vẫn có thể quảng bá router hoặc mapping sai. RFC 6980 cấm gửi NS/NA/RS/RA/Redirect và CPS kèm Fragment header. CPA là ngoại lệ có xử lý riêng: bên gửi SHOULD NOT phân mảnh CPA, còn receiver SHOULD normally xử lý CPA đã phân mảnh. Vì vậy SEND cố tách certificate thành nhiều CPA và nên chọn cấu hình khóa/certificate để từng CPA vừa MTU.

Trong mạng quản trị tập trung, **RA Guard** trên switch có thể chỉ cho phép RA từ các cổng router được chỉ định. Hãy kiểm tra thiết bị có parse đúng chuỗi IPv6 extension header hay không; một số cách triển khai từng có thể bị né bằng header chain mà nó không hiểu. Guard không thay thế phân đoạn mạng, giám sát thay đổi neighbor hay xác thực ứng dụng.

#### SEND: phân biệt địa chỉ, chữ ký và quyền quảng bá

SEND (*SEcure Neighbor Discovery*, RFC 3971) bổ sung chữ ký khóa công khai, kiểm tra địa chỉ và cơ chế ủy quyền cho Neighbor Discovery. Hãy tách ba câu hỏi: địa chỉ nguồn có gắn với khóa này không; thông điệp có thật sự được khóa đó ký và còn mới không; router có được phép quảng bá thông tin đang thấy trong RA không. Câu trả lời cho câu đầu không tự trả lời hai câu sau.

| Bằng chứng | SEND kiểm tra điều gì? | Điều đó chưa chứng minh gì? |
| --- | --- | --- |
| **CGA** (*Cryptographically Generated Address*) | Interface Identifier của địa chỉ IPv6 được tạo từ khóa công khai cùng prefix và tham số CGA. Receiver tính lại hash để kiểm tra địa chỉ có khớp với khóa công khai được đưa ra hay không. | Không tự chứng minh người gửi đang giữ private key, cũng không chứng minh router được phép quảng bá một prefix cụ thể. |
| **RSA Signature option** | Chữ ký bao phủ địa chỉ IPv6 nguồn/đích, phần đầu ICMPv6, nội dung ND và các option đứng trước nó. Nó chứng minh người gửi kiểm soát private key tương ứng và nội dung đã ký không bị sửa. | Chữ ký hợp lệ tự nó không cấp quyền làm default router hoặc quảng bá prefix. |
| **Timestamp và Nonce** | Timestamp giúp nhận ra quảng bá hoặc Redirect cũ bị phát lại; Nonce nối phản hồi với lời yêu cầu vừa gửi. | Chúng không thay thế kiểm tra chữ ký hoặc kiểm tra quyền. |
| **Trust anchor và chuỗi certificate** | Khi chính sách yêu cầu, receiver kiểm tra chuỗi certificate tới trust anchor đã cấu hình và kiểm tra các prefix router được ủy quyền. | Một chuỗi không dẫn tới trust anchor được chấp nhận không cấp quyền cho router. |

Ví dụ, host nhận RA có chữ ký đúng của router R. CGA xác nhận địa chỉ nguồn gắn với khóa của R, và chữ ký xác nhận R đã ký chính RA này. Nhưng nếu certificate của R chỉ ủy quyền prefix `2001:db8:10::/48`, còn RA quảng bá `2001:db8:50::/64`, prefix đó nằm ngoài phạm vi được ủy quyền. Nếu chính sách của host yêu cầu xác minh certificate router, host không được xem RA ấy là đã xác thực hợp lệ. Nếu cấu hình chỉ yêu cầu CGA, kết quả xác minh mang ý nghĩa hẹp hơn và không chứng minh quyền sở hữu prefix.

#### Host lấy chuỗi certificate bằng CPS/CPA ra sao?

SEND tách việc chuyển chuỗi certificate khỏi RA vì dữ liệu certificate có thể lớn. Khi host nhận RA nhưng chưa có certificate hoặc đường dẫn xác minh tới trust anchor phù hợp trong cache, nó có thể gửi **Certification Path Solicitation (CPS, ICMPv6 Type 148)**. Nếu host chưa chọn default router, CPS đi tới All Routers; nếu đã chọn, nó gửi tới router đó. CPS dùng Identifier ngẫu nhiên khác 0 để ghép lời đáp với yêu cầu, kèm Trust Anchor option cho biết những trust anchor host chấp nhận. Component bằng 65535 yêu cầu toàn bộ đường dẫn; một giá trị khác có thể yêu cầu một component cụ thể còn thiếu.

Router trả lời bằng **Certification Path Advertisement (CPA, ICMPv6 Type 149)**. CPA phản hồi mang cùng Identifier; trường Component đánh dấu certificate đang gửi, còn All Components cho biết tổng số component của đường dẫn; sách tính cả trust anchor, dù certificate trust anchor không gửi vì đã được cấu hình sẵn. Mỗi certificate đi trong Certificate option riêng. Theo cách trình bày trong sách, đường dẫn được gửi từ phía trust anchor tiến dần tới certificate của router, từng component một; trust anchor không cần gửi vì host đã cấu hình sẵn. Chia thành các CPA nhỏ giúp tránh một message certificate lớn bị phân mảnh. Nếu certificate vẫn khiến CPA vượt MTU, RFC 6980 ghi sender SHOULD NOT phân mảnh CPA; node nhận SHOULD normally xử lý CPA đã phân mảnh theo ngoại lệ riêng của loại message này.

Có thể hình dung trao đổi như sau:

- **Host → router:** CPS Type 148, Identifier 0x41B2, yêu cầu mọi component và nêu trust anchor được chấp nhận.
- **Router → host:** một hay nhiều CPA Type 149 mang Identifier 0x41B2; mỗi CPA cung cấp component certificate tương ứng.
- **Host:** ghép và xác minh từng certificate bắt đầu từ trust anchor đã tin cậy, sau đó kiểm tra certificate của router có cho phép prefix trong RA hay không. Nhận được certificate không đồng nghĩa certificate đã hợp lệ hoặc router đã được cấp quyền.

Router cũng có thể gửi CPA không theo yêu cầu tới All Nodes; trong trường hợp đó Identifier bằng 0 nên host không nhầm nó với phản hồi của một CPS cụ thể. CPS/CPA là cách khám phá và chuyển đường dẫn certificate; quyết định tin RA vẫn cần kiểm tra chữ ký, chuỗi certificate, phạm vi prefix, hiệu lực/revocation và chính sách của host.

#### Đọc cấu trúc sáu option SEND

Mỗi option vẫn bắt đầu bằng Type và Length theo đơn vị 8 byte. Sáu option SEND dùng chung không gian này nhưng mang những bằng chứng khác nhau:

| Type | Trường đáng chú ý | Cách hiểu khi đọc packet |
| ---: | --- | --- |
| `11` CGA | Pad Length, Reserved, CGA Parameters và padding. | Parameters chứa public key cùng dữ liệu cần để kiểm tra địa chỉ CGA. Nếu cùng message có RSA Signature option, public key này phải khớp Key Hash của chữ ký; nếu không, message bị bỏ. |
| `12` RSA Signature | Reserved 16 bit, Key Hash 128 bit, chữ ký độ dài thay đổi và padding. | Key Hash là 128 bit cao nhất của SHA-1(public key) theo RFC 3971. Chữ ký bao phủ SEND CGA Message Type tag 128 bit (verifier suy ra từ ICMPv6 Type, không truyền thành option), IPv6 source/destination, ICMPv6 Type/Code/Checksum, phần ND cố định và mọi option đứng trước RSA Signature. Receiver bỏ qua các option nằm sau signature, cả khi xác minh chữ ký lẫn khi xử lý ND; vì vậy signature thường đặt cuối. |
| `13` Timestamp | Reserved 48 bit và Timestamp 64 bit; Length luôn là 2 đơn vị 8 byte. | Timestamp đếm giây từ Unix epoch theo fixed-point: 48 bit đầu là giây nguyên, 16 bit sau là phần lẻ theo bước 1/65536 giây. Nó giúp kiểm tra quảng bá/Redirect không phải bản tin cũ bị phát lại. |
| `14` Nonce | Một giá trị ngẫu nhiên được chọn ở solicitation. | Dài ít nhất 6 byte; tổng option được đệm để Length là bội số 8 byte. Advertisement trả lời phải chép lại Nonce để host nhận ra đây là phản hồi cho solicitation vừa gửi. |
| `15` Trust Anchor | Name Type, Pad Length, tên và padding. | Name Type `1` chứa DER-encoded X.501 Name; `2` chứa FQDN ở DNS wire format. Nó định danh trust anchor được nêu khi yêu cầu hoặc quảng bá đường dẫn certificate. |
| `16` Certificate | Cert Type, Reserved, certificate và padding. | RFC 3971 định nghĩa Cert Type `1` là X.509v3. Trong CPA, mỗi Certificate option mang một certificate; receiver vẫn phải xác minh certificate thay vì chỉ tin vì nó xuất hiện trên link. |

Các trường Reserved phải được gửi bằng 0 nếu RFC yêu cầu và được receiver bỏ qua. Padding làm option đạt ranh giới 8 byte; quy tắc số 0 của padding được áp dụng ở những trường mà RFC nêu rõ, không nên suy rộng sang mọi option. Timestamp giúp chống phát lại khi chưa có cặp request/response; Nonce ràng buộc phản hồi với một yêu cầu cụ thể. Không option nào thay thế việc kiểm tra chuỗi certificate và quyền của router.

#### CGA được tạo và xác minh thế nào?

CGA Parameters là dữ liệu để receiver tự tính lại liên kết giữa địa chỉ và public key. Cấu trúc được ghép theo thứ tự:

| Thành phần | Kích thước | Vai trò |
| --- | --- | --- |
| Modifier | 128 bit | Giá trị được thử khi tạo Hash2; cũng thêm ngẫu nhiên để các địa chỉ cùng khóa khó bị nối với nhau. |
| Subnet Prefix | 64 bit | Prefix của địa chỉ IPv6. |
| Collision Count | 8 bit | Ban đầu bằng 0; chỉ tăng nếu DAD phát hiện địa chỉ trùng. RFC 3972 chấp nhận 0, 1 hoặc 2. |
| Public Key | Thay đổi | DER-encoded ASN.1 SubjectPublicKeyInfo của chủ địa chỉ. |
| Extension Fields | Tùy chọn | Có thể mở rộng dữ liệu đưa vào hash; RFC 3972 ban đầu chưa định nghĩa extension cụ thể. |

Phép kiểm tra có hai hash với hai mục đích khác nhau:

- **Hash1** = 64 bit trái của SHA-1 trên toàn bộ CGA Parameters. Receiver so sánh Hash1 với Interface Identifier (IID); bỏ qua các bit 0–2 dùng cho Sec và bit 6–7 là u/g. Generator ghi Sec vào ba bit đầu IID và đặt u/g bằng 0.
- **Hash2** = 112 bit trái của SHA-1 trên cùng cấu trúc, nhưng Subnet Prefix và Collision Count được thay bằng 0 — tương đương Modifier, 9 byte 0, public key và extension. 16 × Sec bit trái đầu tiên phải bằng 0.

Khi **tạo** địa chỉ, node chọn Modifier ngẫu nhiên rồi tính Hash2. Nếu điều kiện Sec chưa đạt, nó tăng Modifier và thử lại; sau đó tính Hash1, dựng IID và chạy DAD. Nếu địa chỉ đã có người dùng, Collision Count tăng rồi Hash1 được tính lại; sau ba lần va chạm, thuật toán dừng. Sec càng lớn, xác suất một lần thử Hash2 đạt càng nhỏ nên thời gian tạo tăng theo khoảng 2^(16 × Sec). Khi Sec=0, bước tìm kiếm Hash2 có thể bỏ qua.

Khi **xác minh**, receiver kiểm tra Prefix trong Parameters khớp 64 bit đầu địa chỉ, Collision Count hợp lệ, Hash1 khớp IID sau khi bỏ qua đúng năm bit trên, rồi kiểm tra Hash2. Thành công cho biết public key trong Parameters là khóa gắn với địa chỉ theo cơ chế CGA; riêng bước này chưa chứng minh người gửi giữ private key. SEND cần xác minh RSA Signature riêng để chứng minh message được khóa đó ký.

Trường `Sec` của CGA dài 3 bit nên biểu diễn được `0`–`7`, nhưng registry hiện chỉ gán `000`, `001`, `010` — tương ứng 0, 16, 32 bit 0 đầu tiên trong `Hash2`. Dù vậy, RFC 3972 yêu cầu verifier xử lý mọi giá trị 0–7; chưa được IANA gán không tự có nghĩa là không thể xác minh. Với `Sec` lớn hơn 0, máy tạo địa chỉ đổi `modifier` rồi tính lại `Hash2` cho đến khi `16 × Sec` bit đầu bằng 0; chi phí tạo tăng xấp xỉ `2^(16 × Sec)` lần. Điều này làm khó việc cố tạo một khóa khác nhưng vẫn khớp Interface Identifier của địa chỉ nạn nhân. Đổi lại, tạo địa chỉ tốn tính toán hơn; kiểm tra một CGA đã tạo nhanh hơn nhiều. Có thể kiểm tra liên kết khóa–địa chỉ mà không cần CA, nhưng cách đó không tạo ra sự ủy quyền router.

Trong thiết kế ban đầu của RFC 3971/3972, chữ ký dùng RSASSA-PKCS1-v1_5 với SHA-1 và phép tạo/xác minh CGA dùng SHA-1. Đây là mô tả chính xác của phiên bản đặc tả đó, không phải khuyến nghị chọn thuật toán cho một thiết kế bảo mật mới. SEND cũng không mã hóa ND, không bảo vệ địa chỉ cấu hình tĩnh hay địa chỉ dùng identifier cố định như EUI-64, và không cứu được mạng link-layer vốn không đáng tin. RFC 9099 ghi nhận hỗ trợ thiết bị triển khai rộng còn hạn chế; RFC 9898 (11/2025) ghi không có deployment SEND nào được báo cáo. Vì vậy cần xác minh hỗ trợ và chính sách trên thiết bị thật thay vì giả định rằng SEND đang bảo vệ RA.

ICMPv6 không chỉ là ping; chặn toàn bộ ICMPv6 có thể làm neighbor discovery hoặc Path MTU Discovery lỗi. Firewall IPv6 cần cho phép loại ICMP cần thiết theo policy.


### Inverse Neighbor Discovery

ND còn có một biến thể ít gặp là **Inverse Neighbor Discovery (IND)**. Trường hợp thông thường, máy biết địa chỉ IP của next hop rồi tìm MAC; với IND, máy đã biết địa chỉ link-layer của một node trực tiếp nối cùng link và cần tìm địa chỉ IPv6 tương ứng. RFC 3122 định nghĩa solicitation type `141` và advertisement type `142`, ban đầu cho Frame Relay và các mạng có cách hoạt động tương tự. Đây không phải quy trình phân giải neighbor thông thường trên Ethernet.

## Cache và kiểm tra

`ip neigh` trên Linux xem bảng neighbor, tức bảng ARP cho IPv4 và neighbor mapping cho IPv6. Entry có state như REACHABLE, STALE, DELAY hoặc FAILED; state không giống “MAC chắc chắn online” tại mọi thời điểm. Cache giúp giảm broadcast nhưng entry cũ có thể cần xác minh lại. Xem [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html) để hiểu các lệnh và state mà kernel công bố.

Nếu đích on-link không trả lời ARP, neighbor entry có thể chuyển từ INCOMPLETE sang FAILED sau các lần thử lại; các lần thử và thông báo lỗi phụ thuộc cấu hình Linux. Dùng `ip -s neigh show dev eth0` để xem entry và counter, hoặc `ip monitor neigh` để theo dõi thay đổi theo thời gian.

ARP cache là **soft state**: mapping động hết hạn hoặc được xác minh/làm mới để hệ thống có thể thích nghi khi NIC, topology hay địa chỉ thay đổi. Cache giảm độ trễ và broadcast; đổi lại, mapping cũ hoặc bị đầu độc có thể khiến frame bị gửi sai nơi.

## Giới hạn bảo mật

ARP không xác thực mapping theo thiết kế phổ biến; host độc hại trong LAN có thể giả reply (ARP spoofing). ND cũng cần bảo vệ theo môi trường vì cơ chế link-local này không xác thực mọi peer. Kiểm soát switch, phân đoạn mạng và xác thực đầu-cuối giải quyết các lớp rủi ro khác nhau.

## Tóm tắt

- ARP/ND phân giải IP next-hop sang địa chỉ link-layer.
- Host định tuyến ra ngoài subnet thì tìm MAC của gateway.
- IPv6 ND còn phục vụ router discovery, SLAAC, DAD, reachability và redirect; dùng ICMPv6.
- NS/NA (type 135/136) phân giải neighbor; RS/RA (type 133/134) khám phá router và quảng bá thông tin link. Các message này có phần cố định lần lượt 24, 8 và 16 byte trước option.
- RA tách cờ DHCPv6, Home Agent, độ ưu tiên router, prefix on-link/SLAAC, các timer NUD và lifetime default router; một trường lifetime không tự hủy các option khác.
- Mỗi ND option có Type riêng và Length theo đơn vị 8 byte; Length 0 làm receiver bỏ message. Option type mới trong registry không đồng nghĩa mọi host/router đều hỗ trợ.
- Neighbor cache có trạng thái và thời hạn; xem bằng `ip neigh` trên Linux.
- Hop Limit 255 giúp giới hạn ND ở link nhưng không xác thực peer cùng link.
- SEND tách địa chỉ gắn với khóa, chữ ký/freshness và quyền quảng bá; CPS/CPA (type 148/149) giúp lấy chuỗi certificate, nhưng host vẫn phải tự xác minh theo trust anchor và policy.
- ARP/ND không mặc định xác thực danh tính, nên LAN vẫn cần phòng vệ.

## Tự kiểm tra

**Host gửi ARP hỏi MAC của server ở Internet?** Thường hỏi MAC gateway nếu server ngoài subnet.

**Chặn ICMPv6 có thể phá kết nối IPv6 dù TCP được phép?** Có; ND/PMTUD cần thông điệp ICMPv6 phù hợp.

**ARP cache STALE nghĩa mapping chắc chắn sai?** Không; chỉ cần xác nhận lại khi dùng theo cơ chế neighbor.

**RA prefix A=1 nghĩa địa chỉ đó chắc chắn on-link?** Không. A cho phép SLAAC; cờ L riêng mới nói prefix có thể dùng cho on-link determination.

**Host nhận NA unsolicited kèm một MAC mới. Entry chắc chắn đã `REACHABLE` chưa?** Chưa. Message có thể cập nhật mapping, nhưng chỉ bằng chứng reachability phù hợp mới xác nhận đường đi hai chiều.

**RA có `Router Lifetime = 0` thì prefix và MTU trong cùng RA cũng bị bỏ?** Không. Router không được chọn làm default router; các option khác vẫn được xử lý riêng.

**Host gửi RS từ source `::` có gửi Source Link-Layer Address option không?** Không. Với địa chỉ nguồn unspecified, option đó bị bỏ; phản hồi RA cũng không thể unicast về một source chưa xác định.

**EFO có `Type=26, Length=1` mang bao nhiêu bit cờ mở rộng, và option dài bao nhiêu?** 48 bit cờ trong tổng cộng 8 byte; Length đếm cả Type và Length.

**EFO có chứng minh RA đến từ router được tin cậy không?** Không. Nó chỉ mang thêm cờ; xác thực và quyền quảng bá cần cơ chế, cấu hình và chính sách riêng.

**RA quảng bá PREF64 Type `38` có tự tạo đường đi tới IPv4 không?** Không. Nó cho host biết prefix NAT64; còn translator, định tuyến và cách tổng hợp địa chỉ phải được cấu hình/hỗ trợ riêng.

**Captive Portal Type `37` đã đăng nhập người dùng chưa?** Chưa. Nó chỉ cung cấp URI API để host tìm trạng thái; giao thức đăng nhập và quyền truy cập là bước khác.

**DNR Type `144` có làm resolver đáng tin chỉ vì router gửi nó không?** Không. Host cần xác minh kết nối DNS mã hóa theo Authentication Domain Name và chứng thư; RA tự nó vẫn không được xác thực bởi option.

**Có thể lấy bit chính xác của cờ `S` từ bản nháp `-08` không?** Chưa nên. IANA đã có mục bit 6, nhưng văn bản bản nháp còn ghi TBD và đang chờ xuất bản RFC; cần dùng bản chuẩn cuối hoặc bản cập nhật mới nhất.

**Một RA có ICMPv6 Type `134` chứa Prefix Information Type nào?** Type `3`; Type của option nằm bên trong message và không thay thế ICMPv6 Type của packet.

**ND option có Length `0` hoặc Type không được biết được xử lý ra sao?** Length `0` làm receiver bỏ toàn bộ ND message; option type không được nhận diện thì được bỏ qua theo quy tắc của RFC 4861.

**NUD dùng thời gian nào trước khi probe một neighbor STALE?** Mốc RFC 4861 mặc định là 5 giây ở `DELAY`; sau đó bắt đầu probe unicast, với Retrans Timer mặc định 1.000 ms và tối đa 3 solicitation unicast theo hằng số RFC. Cấu hình thực tế có thể khác.

**Cờ A=1 và M=1 trong RA có nghĩa host phải bỏ SLAAC?** Không. M báo DHCPv6 có thể cấp địa chỉ; A trong Prefix Information vẫn điều khiển việc dùng prefix cho SLAAC. Chính sách của host cũng có thể ảnh hưởng lựa chọn.

**Hop Limit 255 làm ND an toàn trước máy độc hại cùng LAN?** Không. Nó giúp loại ND đã forward từ link khác, nhưng node cùng link vẫn cần được kiểm soát.

**Một RA có chữ ký hợp lệ đã chứng minh router được phép quảng bá mọi prefix trong đó chưa?** Chưa. Chữ ký chứng minh khóa đã ký nội dung; quyền quảng bá prefix cần được xác minh bằng chuỗi certificate tới trust anchor nếu chính sách yêu cầu bước đó.

**Host chưa có certificate của router thì trao đổi SEND nào giúp lấy đường dẫn tới trust anchor?** Host gửi CPS Type 148 với Identifier khác 0 và Trust Anchor option; router trả CPA Type 149 để chuyển các certificate theo component. Host phải xác minh đường dẫn trước khi dùng nó để xét quyền của RA.

**Hash1 và Hash2 có cùng nhiệm vụ không?** Không. Hash1 ràng buộc IID với public key và prefix; Hash2 kiểm tra phần mở rộng độ khó theo Sec. Chữ ký SEND mới chứng minh message được private key ký.

## Đọc tiếp

Network layer còn cần route table và default gateway để quyết định next hop.

---
title: "Firewall, NAT và connection tracking"
category: "Network"
tags: ["network", "firewall", "nat", "conntrack"]
description: "Theo một packet qua firewall và NAT để hiểu policy, mapping, conntrack, NAT traversal và cách kiểm tra sự cố."
updated: 2026-10-29
translationKey: "network/firewalls-nat-conntrack"
---

Hãy hình dung router biên như một cổng kiểm soát. Firewall quyết định packet nào được đi tiếp. NAT đổi địa chỉ hoặc port để packet đi qua ranh giới giữa hai miền địa chỉ. Connection tracking (conntrack) ghi nhớ những flow đã đi qua để firewall nhận ra chiều đi và chiều về. Một thiết bị có thể làm cả ba việc, nhưng mỗi việc giải quyết một câu hỏi khác nhau.

Ví dụ, một laptop trong mạng nhà mở kết nối HTTPS tới máy chủ bên ngoài. Firewall cần quyết định kết nối mới có được phép không; NAT có thể đổi địa chỉ nguồn để máy chủ gửi phản hồi về router; conntrack giữ quan hệ giữa hai chiều packet. Theo lần lượt ba việc đó sẽ giúp ta hiểu vì sao “đã bật NAT” chưa nói gì chắc chắn về chính sách bảo mật.

## Trước hết, tách ba vai trò

| Cơ chế | Câu hỏi nó trả lời | Điều nó không tự làm |
| --- | --- | --- |
| **Firewall** | Packet nào được phép tới host, rời host hoặc đi xuyên qua router? | Không tự mã hóa dữ liệu hay vá ứng dụng. |
| **NAT** | Địa chỉ/port nào cần đổi để hai miền địa chỉ trao đổi packet? | Không tự xác thực người dùng và không phải một chính sách firewall đầy đủ. |
| **Conntrack** | Packet hiện tại thuộc flow nào, chiều nào, và mapping nào đã được tạo? | Không quyết định flow đó có đáng tin hay không. |

Firewall lọc packet ở nhiều lớp. Rule có thể xét interface, địa chỉ nguồn/đích, protocol, port, cờ TCP, trạng thái conntrack và hướng đi. Một proxy ở tầng ứng dụng còn kết thúc kết nối từ client rồi tạo kết nối khác tới server; proxy có thể hiểu request ứng dụng, còn firewall chuyển tiếp packet thì thường không kết thúc kết nối đó.

## Firewall ra quyết định trên đường packet

Với packet đi qua một router Linux, đường xử lý cơ bản là: packet vào interface → hook `prerouting` → tra route → hook `input` nếu gửi tới router hoặc `forward` nếu đi xuyên router → hook `postrouting` → packet ra interface. Packet do chính router tạo đi qua `output` rồi tới `postrouting`. DNAT có thể đổi đích trước khi tra route, nên nó có thể làm packet vốn hướng tới router chuyển sang đường `forward` tới một host bên trong.

Firewall **stateless** xét từng packet riêng. Muốn một request và response đi qua, rule phải mô tả cả hai chiều đủ chính xác. Firewall **stateful** dùng conntrack để nhận ra packet phản hồi thuộc flow đã được cho phép. Trên Linux, nftables đọc các trạng thái như `new`, `established`, `related` và `invalid`; chúng là nhãn của conntrack, không phải lời khẳng định rằng ứng dụng an toàn.

- `new`: conntrack đang xử lý một flow mới hoặc chưa thấy đủ traffic hai chiều.
- `established`: packet thuộc flow mà conntrack đã nhận diện là đang có trao đổi hai chiều.
- `related`: packet thuộc một flow được liên kết với flow đã biết, chẳng hạn một số ICMP error; một số giao thức cần cấu hình helper tường minh.
- `invalid`: packet không khớp trạng thái mà conntrack có thể chấp nhận.

Tên trạng thái conntrack không đồng nghĩa với state machine của TCP. UDP không có handshake hay FIN, nhưng conntrack vẫn có thể tạo entry từ tuple và dọn entry theo timeout. Một packet được đánh dấu `established` cũng không được mã hóa hay xác thực nhờ nhãn đó; nó chỉ được nhận diện trong bảng state.

Rule thường áp dụng trên từng vùng mạng. Mạng inside, outside, server zone và DMZ cần đường đi được cho phép rõ ràng. Thứ tự rule, hook và default policy đều quan trọng: rule rộng đặt trước có thể làm rule hẹp phía sau không còn tác dụng. Phân biệt traffic tới router (`input`), do router tạo (`output`) và đi xuyên router (`forward`) trước khi đọc hay viết policy.

## NAT giữ một mapping giữa hai tuple

Một kết nối TCP được nhận diện bằng địa chỉ và port của hai đầu. Giả sử laptop `10.20.0.25:53120` kết nối tới server `198.51.100.40:443`. Router có địa chỉ Internet `203.0.113.8` và chọn port ngoài `41007`:

| Điểm quan sát | Source | Destination |
| --- | --- | --- |
| Trước NAT, phía LAN | `10.20.0.25:53120` | `198.51.100.40:443` |
| Sau source NAT, phía Internet | `203.0.113.8:41007` | `198.51.100.40:443` |
| Phản hồi trước khi router dịch ngược | `198.51.100.40:443` | `203.0.113.8:41007` |
| Phản hồi sau khi router dịch ngược | `198.51.100.40:443` | `10.20.0.25:53120` |

Router lưu mapping để nhận ra packet trả lời. Nếu port `53120` đã được dùng cho một flow khác có cùng địa chỉ ngoài, NAT có thể chọn port ngoài khác. Với packet đầu tiên, NAT tìm rule phù hợp và tạo mapping; các packet tiếp theo của flow dùng mapping đó thay vì quyết định lại từ đầu. Khi địa chỉ hoặc port thay đổi, checksum liên quan cũng phải được xử lý nhất quán.

Hai kiểu dịch thường gặp là:

- **Basic NAT:** đổi địa chỉ IP, thường ánh xạ từ một pool địa chỉ trong sang pool địa chỉ ngoài; số địa chỉ ngoài giới hạn số máy có thể dùng đồng thời.
- **NAPT/PAT:** đổi địa chỉ và có thể đổi port, nhờ nhiều host dùng chung một địa chỉ ngoài.

Trong mạng IPv4, các dải thường dùng cho địa chỉ riêng là `10.0.0.0/8`, `172.16.0.0/12` và `192.168.0.0/16`. Chúng không được định tuyến như địa chỉ public trên Internet; router biên thường dùng NAPT để các host trong những dải này truy cập dịch vụ public.

Source NAT đổi địa chỉ nguồn khi traffic đi ra; `masquerade` thường chọn địa chỉ của interface đi ra. Destination NAT (DNAT) đổi địa chỉ đích, thường để chuyển kết nối vào một service bên trong. Port forwarding là một mapping DNAT được cấu hình trước; nó mở một đường vào có chủ đích và cần rule firewall tương ứng. Hairpin NAT cho phép client bên trong truy cập service bên trong qua địa chỉ ngoài, nhưng phải cấu hình và kiểm tra theo router cụ thể.

### Hairpin NAT: gọi service trong LAN qua địa chỉ public

Nếu client biết địa chỉ riêng của server và policy cho phép, hai máy cùng subnet có thể kết nối trực tiếp. Hairpin NAT giúp khi client chỉ biết endpoint public, chẳng hạn vì nó dùng cùng một tên miền ở trong và ngoài nhà. Giả sử gateway có địa chỉ `203.0.113.8` và port-forward `203.0.113.8:443 → 192.168.1.20:8443`; client `192.168.1.10:53000` gọi endpoint public đó.

| Bước | Nguồn | Đích | Điều xảy ra |
| --- | --- | --- | --- |
| Client gửi tới endpoint đã biết | `192.168.1.10:53000` | `203.0.113.8:443` | Packet quay lại gateway dù client đang ở LAN. |
| Gateway chuyển packet vòng lại vào LAN | `203.0.113.8:62000` | `192.168.1.20:8443` | Gateway dịch đích theo port-forward và dịch nguồn sang endpoint ngoài đại diện cho client. `62000` là port minh họa; router chọn mapping thực tế. |
| Server trả lời gateway | `192.168.1.20:8443` | `203.0.113.8:62000` | Server gửi phản hồi về địa chỉ nguồn nó vừa thấy. |
| Gateway dịch ngược cho client | `203.0.113.8:443` | `192.168.1.10:53000` | Client nhận phản hồi từ đúng endpoint public mà nó đã gọi. |

Đổi cả nguồn lẫn đích giúp phản hồi quay lại qua gateway, nơi conntrack còn biết mapping hai chiều. Nếu chỉ đổi đích mà giữ source `192.168.1.10:53000`, server cùng subnet có thể trả lời trực tiếp cho client. Khi đó client thấy packet đến từ `192.168.1.20:8443`, khác endpoint `203.0.113.8:443` mà kết nối TCP đã mở; một UDP socket đã gắn peer cũng có thể loại phản hồi không khớp peer. Đây là lý do hairpinning quan tâm cả source address/port, không chỉ DNAT.

Với unicast UDP, [RFC 4787 §6](https://www.rfc-editor.org/rfc/rfc4787.html#section-6) yêu cầu NAT hỗ trợ hairpinning và dùng source address/port phía ngoài; [RFC 5382 §7.2](https://www.rfc-editor.org/rfc/rfc5382.html#section-7.2) đặt yêu cầu tương ứng cho TCP. Đây là yêu cầu hành vi của NAT, không có nghĩa mọi router cũ hoặc cấu hình cụ thể đều đã bật tính năng. Một lựa chọn khác là DNS nội bộ trả địa chỉ riêng của server cho client trong LAN; cách đó tránh hairpin nhưng cần quản lý nhất quán bản ghi trong và ngoài mạng.

Muốn công khai một service, cần kiểm tra cả chuỗi: ứng dụng đang lắng nghe đúng địa chỉ và port; gateway biên có địa chỉ nhận kết nối được hoặc gateway phía trên cấp đường vào; NAT có mapping tới host bên trong; và policy của gateway cho phép traffic đó. PCP, NAT-PMP và UPnP IGD cho phép ứng dụng yêu cầu gateway tạo mapping thay vì người dùng nhập từng luật bằng tay. Chúng làm việc đó theo cách khác nhau:

| Cơ chế | Cách client tìm và yêu cầu mapping | Phạm vi, vòng đời và giới hạn |
| --- | --- | --- |
| **PCP** | Gửi request tới gateway PCP; operation `MAP` xin mapping, còn gateway trả địa chỉ/port ngoài cùng lifetime thực tế. | RFC 6887 là chuẩn IETF và phát triển từ kinh nghiệm NAT-PMP. Hỗ trợ NAT, firewall và CGN; xử lý IPv4/IPv6. Mapping có lease hữu hạn nên client cần làm mới. Option `THIRD_PARTY` cho phép được cấp quyền quản lý mapping cho host khác; CPE nên tắt khả năng đó mặc định. |
| **NAT-PMP** | Client gửi UDP tới port `5351` của default gateway lấy từ DHCP; không cần bước khám phá service riêng. Có thể hỏi địa chỉ IPv4 ngoài hoặc xin mapping TCP/UDP cho chính địa chỉ nguồn của client. Nếu port ngoài client muốn không dùng được, gateway có thể cấp port khác; client phải công bố port trong response. | RFC 6886 là tài liệu thông tin, không phải chuẩn Internet Standards Track; PCP là protocol chuẩn hóa tiếp nối nó. Lease mapping được khuyến nghị là `7200` giây và client nên bắt đầu gia hạn khi đã đi được nửa lease. Thiết kế hướng tới mạng gia đình một gateway, không tạo mapping thay cho host khác. Response có bộ đếm thời gian từ lúc gateway khởi động; notification UDP multicast tới `224.0.0.1:5350` báo địa chỉ ngoài đổi hoặc state có thể bị mất để client tạo lại lease. Quản trị viên cũng nên có cách tắt NAT-PMP. |
| **UPnP IGD** | Ứng dụng điều khiển gateway (control point) tìm thiết bị qua Simple Service Discovery Protocol (SSDP), đọc mô tả service, rồi gọi action SOAP/XML của `WANIPConnection`, chẳng hạn `AddPortMapping`. GENA có thể gửi thông báo event. `AddAnyPortMapping` trong IGD:2 cho gateway chọn port còn trống và trả port đó. | Đây là framework điều khiển thiết bị rộng hơn việc mở port. Entry có thể mang protocol, port ngoài/trong, host đích và lease; tài liệu IGD:2 khuyến nghị lease `3600` giây. IGD:2 còn định nghĩa `WANIPv6FirewallControl` cho IPv6 pinhole. Khả năng và quyền truy cập phụ thuộc version/service của gateway. |

> **Đối chiếu với sách:** dòng cuối trang 339 của *TCP/IP Illustrated* đảo cổng client/server và cổng thông báo multicast so với dòng trước. Theo RFC 6886, client gửi request tới UDP `5351`, còn gateway gửi notification tới `224.0.0.1:5350`; phần này dùng số cổng theo RFC.

Các protocol này không biến một mapping được cấp thành bảo đảm kết nối: mapping vẫn cần service đang nghe, route qua mọi gateway phía trên, địa chỉ ngoài có thể nhận kết nối và policy phù hợp. Lease hết hạn thì đường vào có thể biến mất; client nên ghi nhận port thực tế, thời hạn, chủ sở hữu, gia hạn và xóa mapping khi không còn dùng. Với NAT-PMP, request chỉ được nhận từ phía LAN và ánh xạ cho host gửi request, nhưng thiết bị bị chiếm quyền trong LAN vẫn có thể tự mở service của nó. UPnP IGD:2 yêu cầu chỉ cung cấp service qua LAN, từ chối request đến từ WAN, và khuyến nghị `DeviceProtection` để quản lý xác thực/phân quyền; giới hạn ở LAN không tự làm mọi thiết bị LAN đáng tin. PCP cũng yêu cầu chính sách rõ ràng cho `THIRD_PARTY` và quota mapping.

Nếu địa chỉ public thay đổi, **Dynamic DNS (DDNS)** cập nhật tên miền để nó trỏ tới địa chỉ mới. DDNS chỉ cập nhật bản ghi tên: nó không tạo port forwarding, không làm địa chỉ CGN thành địa chỉ nhận kết nối trực tiếp, và không vượt qua firewall. Vì vậy khi một tên miền phân giải đúng nhưng kết nối vẫn thất bại, hãy kiểm tra mapping, route, policy và tầng NAT riêng từng bước.

NAT có thể phải xử lý ICMP error chứa một phần packet gây lỗi, fragment không mang đủ thông tin port, và tunnel. Giao thức nhúng địa chỉ hoặc port trong payload có thể cần gateway hiểu giao thức, nhưng sửa payload làm tăng độ phức tạp và có thể không theo kịp cơ chế mã hóa ở tầng ứng dụng. Vì vậy thiết kế ứng dụng hiện nay nên tránh phụ thuộc vào việc một NAT sửa nội dung bên trong packet.

TCP cho NAT thấy handshake và các gói đóng, nhưng timeout của NAT vẫn là timeout của thiết bị theo dõi flow; không nên nhầm nó với TCP state machine ở hai endpoint. UDP không có handshake để báo flow đã kết thúc, nên mapping UDP thường được dọn sau thời gian nhàn rỗi. Ứng dụng realtime có thể cần keepalive theo timeout đã đo, nhưng gửi keepalive quá dày làm tăng traffic và vẫn không bảo đảm mọi NAT giữ mapping vô hạn. NAT cho ICMP query có thể cần dịch identifier; ICMP error cần dịch cả địa chỉ trong phần packet được trích dẫn để endpoint nhận ra flow bị lỗi.

Không phải mọi protocol đều được NAT hỗ trợ như TCP/UDP. DCCP và SCTP có semantics riêng; SCTP còn có thể quảng bá nhiều địa chỉ trong association. Nếu ứng dụng dùng protocol hoặc địa chỉ nhúng mà thiết bị trung gian không hiểu, cần kiểm tra khả năng hỗ trợ cụ thể thay vì giả định NAT sẽ xử lý.

Multicast cũng không phải unicast với một địa chỉ đích khác. Mapping unicast của NAT không tự tạo **membership** (receiver báo mình muốn nhận group) hay cây phân phối multicast. Trong một cây đơn giản, **IGMP/MLD proxy** có thể gom membership từ các nhánh downstream rồi báo lên upstream; RFC 4605 giới hạn cơ chế này vào topology dạng cây được cấu hình trong một administrative domain. Topology phức tạp, nhiều đường hoặc nhiều miền cần multicast routing. **IGMP/MLD snooping** trên switch chỉ tối ưu việc chuyển frame multicast trong VLAN; nó không thay router hay xây cây L3. Đọc [Broadcast, multicast và IGMP/MLD](/vi/notes/network/ip-multicast-broadcast/) và [Membership multicast: IGMP, MLD và snooping](/vi/notes/network/multicast-membership-igmp-mld/) để theo trạng thái group và đường chuyển tiếp.

## Mapping và filtering là hai quyết định riêng

**Mapping** cho biết NAT cấp và tái sử dụng địa chỉ/port ngoài ra sao cho packet đi ra. **Filtering** quyết định packet từ endpoint bên ngoài nào được phép quay vào mapping ấy. Hai thuộc tính có thể kết hợp theo những cách khác nhau; thấy một mapping ổn định không đủ để kết luận endpoint bên ngoài nào sẽ được chấp nhận.

Với mapping, có thể phân loại theo thông tin remote mà NAT dùng: **endpoint-independent** tái dùng mapping dù remote endpoint thay đổi; **address-dependent** phụ thuộc remote IP; **address-and-port-dependent** phụ thuộc cả remote IP lẫn port. Filtering cũng được mô tả theo mức độc lập tương tự: sau khi mapping có mặt, NAT có thể cho mọi nguồn tới mapping, chỉ nguồn IP mà host từng liên hệ, hoặc chỉ đúng cặp IP/port đã liên hệ. Mapping và filtering là hai trục khác nhau; một thiết bị có thể kết hợp chúng theo cách riêng.

### Mapping có thể đổi khi socket gửi tới đích khác

Giữ cùng socket UDP `10.0.0.8:5000`. Khi nó gửi tới STUN server `198.51.100.20:3478`, NAT công bố endpoint ngoài `203.0.113.8:62000`. Nếu socket đó gửi tiếp tới peer `198.51.100.30:5000`, loại mapping mô tả điều kiện để NAT dùng lại endpoint ngoài:

| Loại mapping | Khi nào endpoint ngoài được dùng lại? | Trong ví dụ này |
| --- | --- | --- |
| **Endpoint-independent** | Với cùng source IP/port và cùng transport, không phụ thuộc remote IP/port. | NAT dùng lại `203.0.113.8:62000`. |
| **Address-dependent** | Remote IP phải giống; remote port có thể khác. | IP của STUN server và peer khác nhau, nên không dùng lại mapping cũ. |
| **Address-and-port-dependent** | Cả remote IP lẫn remote port phải giống. | Endpoint của peer khác STUN server, nên không dùng lại mapping cũ. |

Với UDP, [RFC 4787 §4.1](https://www.rfc-editor.org/rfc/rfc4787.html#section-4.1) yêu cầu endpoint-independent mapping; [RFC 5382 §4.1](https://www.rfc-editor.org/rfc/rfc5382.html#section-4.1) đặt yêu cầu tương ứng cho TCP. [RFC 7857 §§3–5](https://www.rfc-editor.org/rfc/rfc7857.html#section-3) làm rõ việc trùng port ngoài, ghép địa chỉ pool và việc EIM mặc định tách theo transport protocol. Đây là yêu cầu chuẩn hóa, không chứng minh một thiết bị thực tế tuân thủ. STUN chỉ cho biết endpoint mà server cụ thể nhìn thấy; mapping quan sát trên đường tới STUN không thay thế ICE check tới peer. Ngay cả khi hai phép đo cùng endpoint ngoài, điều đó chưa nói host bên ngoài nào được phép gửi packet vào—đó là filtering.

NAT còn phải chọn public IP và port khi có nhiều mapping:

| Quyết định | Nghĩa | Giới hạn cần nhớ |
| --- | --- | --- |
| **Address pool paired** | Các flow của cùng một host nội bộ thường dùng cùng một IP ngoài; kiểu `arbitrary` có thể chọn IP ngoài khác giữa các flow. | RFC 4787 khuyến nghị `paired`. Nếu IP đang ghép hết port, RFC 7857 nói NAT nên drop session mới của host đó; cấu hình tùy chọn có thể cho mượn port từ IP ngoài khác (`soft-APP`), đổi tính nhất quán lấy khả năng tiếp tục dịch vụ. |
| **Port preservation** | NAT giữ port nguồn ban đầu nếu còn dùng được. | Collision có thể buộc NAT chọn port khác. RFC 4787 cấm **port overloading**: gán cùng IP/port ngoài cho hai flow không thể phân biệt ở phía ngoài. Ứng dụng phải dùng mapping thực tế được báo cho nó. |
| **Reuse một port ngoài cho nhiều flow** | RFC 7857 cho phép NAT44 tùy chọn dùng cùng port ngoài cho flow hướng tới các endpoint khác nhau, nếu lưu đủ 5-tuple. | Cách này không phải port overloading: địa chỉ/port đích giúp phân biệt flow; hai flow có cùng protocol và cùng toàn bộ tuple nhìn từ ngoài vẫn không thể phân biệt. |
| **Port parity** | Giữ chẵn/lẻ của source port. | RFC 4787 khuyến nghị, không bắt buộc; RFC 7857 cho phép mapping động bỏ tự động giữ parity. Ứng dụng nên thương lượng endpoint thật thay vì suy ra port từ chẵn/lẻ. |

Ví dụ, hai host `10.0.0.8:5000` và `10.0.0.9:5000` cùng gửi UDP tới `198.51.100.20:3478`. Nếu NAT có public IP `203.0.113.8` và giữ port 5000 cho cả hai, server sẽ thấy cùng một tuple nguồn `203.0.113.8:5000`; phản hồi từ cùng server cũng có cùng tuple đích bên ngoài, nên NAT không biết phải chuyển về host nào. NAT phải chọn port ngoài khác, chọn public IP khác nếu pool cho phép, hoặc từ chối mapping mới. Giữ nguyên port không được phép làm mất khả năng ghép phản hồi với đúng flow.

Vì vậy port ngoài không nhất thiết bằng port nguồn trong, và cũng không nhất thiết khác nhau giữa mọi destination. Muốn phân loại hành vi một thiết bị, cần giữ nguyên transport và socket, đổi từng phần của remote endpoint có kiểm soát, rồi quan sát cả mapping lẫn filtering; một kết quả đơn lẻ có thể còn bị ảnh hưởng bởi collision hoặc chính sách cấp địa chỉ.

### Mapping UDP động có thể hết hạn

Mapping do traffic tạo ra thường chỉ được giữ trong một khoảng thời gian không có packet đi qua. Với unicast UDP, [RFC 4787 §§4.3–4.3.1](https://www.rfc-editor.org/rfc/rfc4787.html#section-4.3) yêu cầu idle timer không ngắn hơn hai phút, ngoại trừ timer ngắn hơn được cấu hình riêng cho ứng dụng đã biết trên destination port well-known; RFC khuyến nghị timer mặc định ít nhất năm phút. Packet đi từ trong ra ngoài phải làm mới timer. NAT có thể cho packet đi vào làm mới timer, nhưng điều đó không bắt buộc. Các mốc này là yêu cầu và khuyến nghị cho hành vi NAT UDP trong phạm vi RFC, không phải bảo đảm về timeout của router, firewall hay mọi tầng NAT đang dùng.

Một trace giúp phân biệt refresh với việc chỉ nhìn thấy packet:

1. Lúc `t=0`, host gửi UDP ra ngoài; NAT tạo mapping `M` và bắt đầu idle timer `T`.
2. Trước hạn, packet UDP đi ra làm mới `M`, nên hạn mới được tính từ packet đó.
3. Một packet từ ngoài đến nhưng bị security policy riêng drop không nên giữ mapping sống. Với endpoint-independent filtering, [RFC 7857 §7](https://www.rfc-editor.org/rfc/rfc7857.html#section-7) nói packet như vậy không nên refresh mapping; nếu không, kẻ ngoài có thể gửi định kỳ để giữ state tồn tại.
4. Nếu không có outbound traffic hoặc refresh được cấu hình chấp nhận trước khi timer hết, mapping có thể biến mất. Packet trả lời sau đó không còn đường dịch về host cũ.

Application có thể gửi keepalive outbound trước timeout đã quan sát, nhưng phải cân nhắc traffic, pin điện thoại và giới hạn tài nguyên. Mỗi NAT trên đường có timer riêng, nên giữ state ở router gần không đảm bảo giữ state ở CGN. Cũng đừng đồng nhất idle timer của mapping UDP với lease do PCP/NAT-PMP/UPnP cấp hoặc timeout của conntrack: chúng do các cơ chế khác nhau quản lý và cần được kiểm tra riêng.

Một số tài liệu hoặc giao diện gọi chung nhiều kiểu hành vi là “symmetric NAT”. Nhãn đó không nói rõ cả mapping lẫn filtering; khi cần chẩn đoán, hãy quan sát hai hành vi riêng. Cũng không nên suy ra “không có NAT” đồng nghĩa “mọi kết nối vào đều được phép”: firewall vẫn có thể chặn packet độc lập với việc địa chỉ có được dịch hay không.

## Khi cần kết nối peer qua NAT: ICE điều phối các đường

STUN cho biết server nhìn thấy địa chỉ nguồn nào; nó không tự mở port và không chứng minh peer truy cập được địa chỉ đó. ICE trao đổi candidate rồi kiểm tra từng cặp. Nếu đường trực tiếp không hoạt động, TURN chuyển packet qua allocation relay có permission và hạn làm mới riêng. Signaling chỉ chuyển thông tin giữa hai peer, không thay thế data path.

Bài [NAT traversal: STUN kiểm tra, ICE chọn đường, TURN chuyển tiếp](/vi/notes/network/nat-traversal-stun-turn-ice/) đi sâu vào candidate, STUN message, TURN allocation/permission/channel và thứ tự ICE checklist.

## Một địa chỉ public có thể là của router nhà mạng

Trong **CGNAT**, nhà mạng cũng dịch địa chỉ sau router của khách hàng. Router nhà có thể hiển thị một địa chỉ WAN không định tuyến toàn cầu; khi đó tạo port forwarding ở router nhà chưa đủ để nhận kết nối từ Internet. Dải `100.64.0.0/10` được dành cho shared address space giữa nhà mạng và khách hàng. Để chẩn đoán, so địa chỉ WAN trên router với địa chỉ mà một dịch vụ bên ngoài quan sát được, rồi xác định có bao nhiêu tầng NAT.

### CGN phải cân bằng port, fairness và khả năng truy vết

Ở mạng nhà, NAT thường chia sẻ một địa chỉ public giữa vài thiết bị. CGN làm việc tương tự ở quy mô nhà cung cấp: nhiều thuê bao cùng dùng một pool IPv4 public, nên mỗi mapping còn tranh một tài nguyên hữu hạn là cặp **địa chỉ IPv4 ngoài + port ngoài**. TCP và UDP có không gian port riêng. Sức chứa thực tế không đơn giản bằng số port nhân số thuê bao: còn phụ thuộc số địa chỉ public, port dành riêng, cách mapping được tái sử dụng, giới hạn mỗi thuê bao, timeout và số flow đồng thời.

Một ước lượng ban đầu cho số **external endpoint** mà một protocol có thể cấp là:

```text
số external endpoint ≈ số IPv4 public × số port có thể cấp trên mỗi IPv4
```

Con số này không phải số session TCP/UDP tối đa. Nếu chính sách NAT tái sử dụng một external endpoint cho nhiều remote endpoint, một địa chỉ/port có thể phục vụ nhiều session; ngược lại, state memory, quota, filtering, traffic mix và tốc độ cấp mapping có thể trở thành giới hạn trước. Khi lập kế hoạch phải dành headroom cho tải đỉnh, port dành riêng, thời gian giữ port sau khi giải phóng, phân bố không đều giữa thuê bao và quy tắc tái sử dụng mapping. RFC 6888 khuyến nghị CGN chờ ít nhất 120 giây trước khi cấp lại một external port vừa giải phóng, trừ các trường hợp ngoại lệ được nêu trong RFC; cách áp dụng cụ thể cần kiểm tra trên thiết bị. Vì vậy capacity còn phụ thuộc số port đang bị giữ sau khi flow kết thúc. Cần xem cả **số mapping đang mở** lẫn **tốc độ tạo mapping mới**: một bảng state còn chỗ nhưng tốc độ cấp port hoặc logging không theo kịp vẫn có thể gây lỗi.

Một ví dụ trong RFC 7422 cho thấy đánh đổi của cấp port theo block. Nếu dành các port dưới `1024` và cấu hình tỉ lệ chia sẻ `1:16` (14 địa chỉ trong cộng hệ số pool động `D=2`), còn `65,536 − 1,024 = 64,512` port cho mỗi protocol. Chia đều thì mỗi địa chỉ thuê bao trong được block cố định `64,512 / 16 = 4,032` port; phần chưa gán tạo pool động gồm `8,064` port. Trong chính ví dụ đó, giới hạn tối đa là `5,040` port mỗi thuê bao, nên một thuê bao có thể được cấp thêm tối đa `1,008` port động. Block cố định giúp suy ngược thuê bao từ IP/port ngoài bằng cấu hình, giảm log từng connection, nhưng thuê bao dùng ít port vẫn giữ phần đã dành. Pool động giúp thuê bao dùng nhiều hơn phần cơ bản, đổi lại mỗi block động cần được ghi log và có thể tạo tải đột biến lên control plane. Đây là phép tính minh họa cho thiết kế đó, không phải cấu hình khuyến nghị cho mọi CGN.

Port allocation phải cân bằng ba mục tiêu: tận dụng port, hạn chế lượng log, và khiến port khó đoán. Tối ưu một mục tiêu có thể làm mục tiêu khác kém đi. Cấp block lớn giảm số sự kiện log nhưng có thể lãng phí capacity; cấp quá nhỏ tăng churn và log; dải dễ đoán có thể khiến thuê bao dễ bị tấn công. Cấp động và block tĩnh cũng có thể cùng tồn tại để giữ một mức cơ bản rồi cấp thêm cho thuê bao có nhu cầu cao.

Nếu nhà cung cấp cần truy ngược một địa chỉ public được chia sẻ, dữ liệu để đối chiếu thường gồm **protocol, định danh thuê bao, IPv4 nguồn ngoài, port nguồn ngoài và thời điểm**. RFC 6888 liệt kê các trường này để tham khảo, không biến chúng thành yêu cầu bắt buộc. Định danh có thể là địa chỉ trong của thuê bao hoặc endpoint IPv6 của B4 trong DS-Lite; sau đó cần đối chiếu DHCP/PPP hoặc hệ thống cấp phiên để biết địa chỉ/endpoint thuộc thuê bao nào tại thời điểm ấy. RFC 6888 khuyến nghị không ghi địa chỉ/port đích trừ khi có lý do quản trị; log đích tăng rủi ro riêng tư và dung lượng. RFC 6302 khuyến nghị server Internet ghi source address, source port và timestamp UTC chính xác tới giây từ nguồn thời gian có thể truy vết; khi cần phân biệt nhiều transport/port, ghi thêm protocol và destination port.

Độ chính xác thời gian, giữ log đủ lâu theo chính sách áp dụng, bảo vệ quyền đọc, tính toàn vẹn, đồng bộ log qua failover và xử lý log bị trễ đều ảnh hưởng kết quả truy vết. Đây là yêu cầu vận hành và quản trị dữ liệu của nhà cung cấp; chúng không thay đổi quy tắc dịch packet.

Khi không thể cấp mapping mới vì thiếu tài nguyên hoặc vượt quota, RFC 6888 yêu cầu CGN loại packet mở flow mới, nên gửi ICMP báo lỗi và thông báo hệ thống quản trị nếu đã cấu hình, đồng thời không xóa mapping đang hoạt động chỉ để nhường chỗ. Vì vậy các chỉ số cần theo dõi gồm port utilization theo pool/protocol, mapping cấp thất bại, quota từng thuê bao, block được cấp, tốc độ xuất log và log thất lạc/trễ—không chỉ tổng số connection.

IPv6 thường cho phép định tuyến prefix toàn cục tới host mà không cần NAPT. Firewall vẫn phải đặt policy cho traffic tới host: có địa chỉ global không có nghĩa là host nên nhận mọi kết nối mới.

Một số mạng IPv6-only vẫn cần truy cập dịch vụ IPv4:

- **NAT64/DNS64:** DNS64 tổng hợp AAAA từ A; NAT64 chuyển packet giữa IPv6 và IPv4. Ứng dụng có sẵn địa chỉ IPv4 literal hoặc cách dùng DNS không tương thích có thể không đi qua được đường này.
- **464XLAT:** CLAT ở phía client dịch traffic IPv4 sang IPv6; PLAT/NAT64 phía mạng nhà cung cấp dịch tiếp để tới dịch vụ IPv4. Cách này hỗ trợ ứng dụng chỉ biết IPv4 trên một đường truy cập IPv6-only.
- **DS-Lite:** gateway khách hàng đóng gói traffic IPv4 qua mạng IPv6 tới điểm nhà mạng thực hiện NAT dùng chung.

Đây là các lựa chọn kết nối giữa hai thế hệ IP; chúng không thay thế firewall policy. Bài [NAT64 và DNS64: nối IPv6 với dịch vụ IPv4](/vi/notes/network/nat64-dns64-translation/) theo từng bước từ DNS tổng hợp địa chỉ đến dịch packet, state, ICMP và giới hạn tương thích.

## Conntrack là tài nguyên có giới hạn

Mỗi flow được theo dõi tiêu thụ entry, bộ nhớ và công việc xử lý. Nhiều kết nối ngắn, scan, UDP traffic dày hoặc timeout quá dài có thể làm bảng conntrack gần đầy. Khi đó kết nối mới có thể thất bại dù interface vẫn hoạt động. Timeout phụ thuộc kernel, router, protocol và cấu hình; không có một con số chung để áp cho mọi môi trường.

Trên Linux, có thể bắt đầu bằng `nft list ruleset` để xem policy và counter, `conntrack -L` để xem flow, `conntrack -E` để theo dõi event, và đọc `net.netfilter.nf_conntrack_count` cùng `net.netfilter.nf_conntrack_max` để so tải hiện tại với giới hạn. Nếu cần truy dấu, bật trace cho đúng traffic rồi đọc `nft monitor trace`; không bật trace toàn mạng lâu hơn cần thiết.

Khi một flow lỗi, ghi lại tuple ở hai phía firewall, kiểm tra route, rule được match, conntrack entry, counter/drop log và capture packet ở cả ingress lẫn egress. Chỉ tăng timeout hay giới hạn bảng sau khi xác định nguyên nhân và kiểm tra tác động bộ nhớ.

## Cấu hình sai có thể biến gateway thành đường vòng

Firewall thường thất bại vì ruleset không còn phản ánh ý định hiện tại. Ví dụ, một rule source NAT hoặc `masquerade` quá rộng có thể đổi nguồn của packet được chuyển tiếp từ phía Internet, khiến host phía trong chỉ thấy địa chỉ gateway. Nếu rule `forward` cũng cho packet đó đi qua, NAT đã che địa chỉ nguồn nhưng không hề xác thực người gửi. Source NAT nên áp dụng đúng traffic đi từ vùng tin cậy ra ngoài; policy `forward` vẫn phải giới hạn nguồn, đích, protocol và hướng một cách độc lập.

Port forwarding là một lỗ mở có chủ đích. Khi service ngừng dùng, mapping cũ vẫn có thể để lại đường vào; cùng lúc đó, cấu hình đang chạy có thể khác file cấu hình mà người vận hành vừa sửa. Một số thiết bị thay toàn bộ ruleset khi nạp, số khác thêm rule mới vào rule hiện hữu. Vì vậy cần xem ruleset **đang có hiệu lực**, kiểm tra counter/trace của packet thật, và quản lý mỗi mapping với chủ sở hữu, mục đích, ngày hết hạn. Trước khi nạp thay đổi, đọc cách thiết bị áp dụng cấu hình và chuẩn bị rollback. Bài [Firewall Linux: nftables, chain và connection state](/vi/notes/network/linux-firewall-nftables/) đi sâu vào kiểm tra và truy dấu ruleset đang chạy.

Fragment làm lộ giới hạn của lọc theo port. Fragment có offset 0 mang phần đầu của header TCP/UDP; firewall chỉ đọc được port nếu phần header cần thiết đã có mặt. Các fragment sau không mang header transport nên không có port để rule L4 đối chiếu. Tùy cách triển khai, firewall có thể giữ state để ghép fragment với flow, hoặc đợi đủ mảnh để lắp lại datagram; cả hai cách đều tiêu tốn bộ nhớ và thời gian. Nếu fragment đầu đến muộn hoặc mất, fragment sau chưa thể được gắn chắc chắn vào service. Chính sách bỏ mọi fragment chưa nhận diện có thể làm hỏng traffic hợp lệ; cho qua mà không áp policy tương đương cũng có thể tạo khe lọc tùy cách thiết bị xử lý. Hãy dùng đúng quy tắc fragment của hệ thống, giới hạn tài nguyên hàng đợi và kiểm tra cả đường IPv4 lẫn IPv6. Bài [Phân mảnh và chuyển tiếp packet IP](/vi/notes/network/ip-packet-forwarding-fragmentation/) giải thích offset, thứ tự đến và reassembly; bài [NAT64 và DNS64](/vi/notes/network/nat64-dns64-translation/) mô tả riêng state fragment của translator.

## Thiết kế policy và kiểm tra thay đổi

1. Vẽ luồng cần hỗ trợ: nguồn, đích, protocol, port, interface và chiều kết nối.
2. Viết rule cho đúng zone và hook; chỉ mở service cần thiết. Với service phía trong, kiểm tra cả DNAT lẫn rule cho phép `forward`.
3. Cho phép phản hồi của flow đã được theo dõi; quyết định riêng cách xử lý `related` và ICMP cần cho báo lỗi/PMTU.
4. Kiểm tra song song IPv4 và IPv6. Một luật chỉ bao phủ một family có thể khiến policy giữa hai đường khác nhau.
5. Trước khi đổi firewall từ xa, giữ đường quản trị, kiểm tra cấu hình, chuẩn bị rollback có thời hạn và xác nhận từ một kết nối mới.
6. Rà mapping DNAT/PCP theo chủ sở hữu và ngày hết hạn; so sánh cấu hình dự kiến với ruleset đang chạy sau khi nạp.
7. Theo dõi counter, log có giới hạn tốc độ và tài nguyên conntrack sau khi triển khai; dùng trace hoặc test case để xác nhận hành vi với loại fragment hệ thống cần hỗ trợ.

Firewall không thể bảo đảm an toàn nếu ứng dụng được mở ra nhưng chưa cập nhật, không xác thực đúng hoặc không mã hóa dữ liệu nhạy cảm. NAT không che giấu traffic khỏi router, nhà mạng hay dịch vụ đích; nó cũng không phải cơ chế mã hóa.

## Tóm tắt

- Firewall quyết định packet nào đi qua; NAT dịch địa chỉ/port; conntrack ghi nhớ flow. Đừng dùng tên một cơ chế để suy ra chức năng của cơ chế khác.
- NAT giữ mapping hai chiều, còn filtering là quyết định riêng về nguồn packet được nhận vào.
- Mapping có thể phụ thuộc remote IP/port; port ngoài có thể đổi theo pool hoặc collision.
- STUN khám phá/check địa chỉ; ICE chọn candidate; TURN relay khi đường trực tiếp thất bại.
- Một dịch vụ public cần đồng thời có listener, route, mapping và policy; DDNS chỉ giữ tên miền trỏ tới địa chỉ, còn PCP tạo mapping theo yêu cầu có thời hạn.
- Rule NAT quá rộng, port-forward bị quên hoặc ruleset đang chạy lệch cấu hình có thể tạo đường vào ngoài dự kiến; fragment làm giới hạn lọc theo port rõ hơn.
- CGNAT chia sẻ cả IPv4 ngoài lẫn port; capacity phụ thuộc mapping đồng thời, port giữ sau giải phóng, quota và tốc độ cấp/log.
- IPv6 cần firewall dù không dùng NAPT.
- Conntrack có timeout và giới hạn tài nguyên; đo state và counter trước khi thay cấu hình.

## Tự kiểm tra

**Laptop `10.20.0.25:53120` được NAT ra `203.0.113.8:41007`. Phản hồi gửi tới địa chỉ/port nào trước khi NAT dịch ngược?** `203.0.113.8:41007`; mapping cho router biết cần chuyển đích về `10.20.0.25:53120`.

**Có mapping outbound thì mọi host Internet được gửi packet vào mapping đó?** Không. Mapping và filtering là hai hành vi riêng.

**Cùng socket UDP thấy `203.0.113.8:62000` khi gửi tới STUN server và peer. Điều đó chứng minh gì?** Chỉ chứng minh hai phép đo này quan sát cùng mapping; chưa chứng minh mọi destination sẽ dùng mapping đó, filtering sẽ nhận packet từ peer, hay thiết bị luôn có endpoint-independent mapping. ICE vẫn phải kiểm tra candidate pair thật.

**Client và server cùng LAN; client gọi địa chỉ public được port-forward vào server. Vì sao chỉ DNAT có thể chưa đủ?** Nếu server trả lời thẳng về client cùng subnet, phản hồi có thể đi vòng qua gateway và mang source là địa chỉ riêng của server, không phải endpoint public mà client đã gọi. Hairpin NAT giữ đường phản hồi qua gateway và dịch ngược cả hai phía của mapping; khi tránh hairpin bằng DNS nội bộ, client cần gọi đúng địa chỉ riêng.

**STUN trả về một địa chỉ public. Hai peer chắc chắn gọi trực tiếp được?** Không. ICE cần kiểm tra candidate pair; TURN cung cấp relay nếu firewall/NAT chặn đường trực tiếp.

**IPv6 host có global address thì NAT không còn, vậy có thể bỏ firewall?** Không. Định tuyến được tới host không đồng nghĩa policy cho phép nhận kết nối.

**Tăng `nf_conntrack_max` luôn là cách sửa bảng đầy?** Không. Cần xác nhận bảng thực sự cạn, tìm nguồn tạo flow và kiểm tra ngân sách bộ nhớ trước khi đổi giới hạn.

**Vì sao chỉ biết IP public trong một báo cáo abuse chưa đủ để xác định thuê bao sau CGN?** Nhiều thuê bao chia sẻ IP đó. Cần ít nhất source port, protocol và timestamp để tìm mapping đúng, rồi nối subscriber identifier với bản ghi cấp địa chỉ/phiên tại thời điểm đó.

**Cấp một block port cố định cho mỗi thuê bao có luôn tận dụng pool tốt nhất?** Không. Nó giúp giảm log mapping riêng lẻ và suy ngược địa chỉ dễ hơn, nhưng port của thuê bao ít dùng có thể bị giữ trong khi thuê bao khác cần thêm; pool động tăng hiệu suất chia sẻ nhưng tạo thêm log và chi phí vận hành.

**Một ứng dụng cập nhật DDNS thành công nhưng người ngoài vẫn không kết nối được. Ta còn phải kiểm tra gì?** Tên miền chỉ trỏ tới địa chỉ hiện tại. Cần kiểm tra service có lắng nghe không, gateway và upstream có đường định tuyến tới địa chỉ đó không, mapping có còn hiệu lực không, và firewall cho phép đúng flow không. Nếu địa chỉ nằm sau CGN mà nhà cung cấp không cấp đường mapping hoặc relay, DDNS không thể tự mở đường vào.

**Gateway đã cấp mapping qua PCP/NAT-PMP/UPnP IGD. Điều đó chứng minh người ngoài kết nối được chưa?** Chưa. Client cần dùng đúng port/lifetime gateway trả về; ứng dụng phải đang nghe, mapping phải còn hiệu lực, mọi NAT phía trên cũng phải có đường vào, và firewall phải cho phép flow.

**Lease NAT-PMP vẫn còn hạn nhưng router vừa khởi động lại; vì sao mapping có thể biến mất?** Gateway có thể đã mất bảng mapping trong lần khởi động. Client dùng epoch trong response để phát hiện state reset rồi gửi lại request cho các lease đang dùng.

**Fragment thứ hai đến firewall trước fragment đầu. Firewall đã biết port đích chưa?** Chưa: fragment sau không chứa header TCP/UDP. Thiết bị cần ghép nó với state/reassembly tương ứng hoặc xử lý theo chính sách fragment; không nên tự suy port từ fragment đó.

## Đọc tiếp

Đọc [NAT traversal: STUN kiểm tra, ICE chọn đường, TURN chuyển tiếp](/vi/notes/network/nat-traversal-stun-turn-ice/) để theo một phiên từ candidate đến relay; đọc [NAT64 và DNS64](/vi/notes/network/nat64-dns64-translation/) để hiểu dịch IPv4/IPv6; đọc [Firewall Linux: nftables, chain và connection state](/vi/notes/network/linux-firewall-nftables/) để theo một packet qua hook và rule; đọc [Conntrack, NAT state và timeout của firewall](/vi/notes/network/conntrack-nat-state-timeouts/) để hiểu state table cùng chẩn đoán; đọc [Ephemeral port, socket tuple và giới hạn kết nối](/vi/notes/network/socket-nat-ephemeral-ports/) để tính ảnh hưởng của connection churn.

## Tài liệu chuẩn

- [RFC 3022 — Traditional NAT](https://www.rfc-editor.org/rfc/rfc3022.html)
- [RFC 4787 — hành vi NAT cho UDP](https://www.rfc-editor.org/rfc/rfc4787.html), [RFC 5382 — hành vi NAT cho TCP](https://www.rfc-editor.org/rfc/rfc5382.html), [RFC 5508 — hành vi NAT cho ICMP](https://www.rfc-editor.org/rfc/rfc5508.html), [RFC 7857 — cập nhật các yêu cầu này](https://www.rfc-editor.org/rfc/rfc7857.html)
- [RFC 1918 — địa chỉ IPv4 riêng](https://www.rfc-editor.org/rfc/rfc1918.html)
- [RFC 6888 — yêu cầu cho CGN](https://www.rfc-editor.org/rfc/rfc6888.html), [RFC 6598 — shared address space](https://www.rfc-editor.org/rfc/rfc6598.html)
- [RFC 7422 — cấp port theo cách xác định để giảm log CGN](https://www.rfc-editor.org/rfc/rfc7422.html), [RFC 6302 — log source port ở dịch vụ Internet](https://www.rfc-editor.org/rfc/rfc6302.html)
- [RFC 8445 — ICE](https://www.rfc-editor.org/rfc/rfc8445.html), [RFC 8489 — STUN](https://www.rfc-editor.org/rfc/rfc8489.html), [RFC 8656 — TURN](https://www.rfc-editor.org/rfc/rfc8656.html)
- [RFC 6887 — PCP](https://www.rfc-editor.org/rfc/rfc6887.html), [RFC 8835 — transport cho WebRTC](https://www.rfc-editor.org/rfc/rfc8835.html)
- [RFC 6886 — NAT-PMP](https://www.rfc-editor.org/rfc/rfc6886.html), [UPnP InternetGatewayDevice:2](https://upnp.org/specs/gw/UPnP-gw-InternetGatewayDevice-v2-Device.pdf), [WANIPConnection:2](https://upnp.org/specs/gw/UPnP-gw-WANIPConnection-v2-Service.pdf)
- [RFC 8900 — vấn đề vận hành do IP fragmentation](https://www.rfc-editor.org/rfc/rfc8900.html)
- [RFC 4605 — chuyển tiếp multicast dựa trên IGMP/MLD proxy](https://www.rfc-editor.org/rfc/rfc4605.html)
- [RFC 6146 — NAT64](https://www.rfc-editor.org/rfc/rfc6146.html), [RFC 6147 — DNS64](https://www.rfc-editor.org/rfc/rfc6147.html), [RFC 6877 — 464XLAT](https://www.rfc-editor.org/rfc/rfc6877.html)
- [RFC 7915 — thuật toán dịch IP/ICMP](https://www.rfc-editor.org/rfc/rfc7915.html), [RFC 9313 — so sánh IPv4-as-a-Service](https://www.rfc-editor.org/rfc/rfc9313.html)
- [RFC 6092 — bảo vệ mạng IPv6 tại gateway](https://www.rfc-editor.org/rfc/rfc6092.html), [RFC 9099 — vận hành an toàn mạng IPv6](https://www.rfc-editor.org/rfc/rfc9099.html)

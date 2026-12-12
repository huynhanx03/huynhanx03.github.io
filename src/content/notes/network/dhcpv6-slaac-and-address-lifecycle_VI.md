---
title: "IPv6 SLAAC, DHCPv6 và vòng đời địa chỉ"
category: "Network"
tags: ["network", "ipv6", "dhcp"]
description: "Phân biệt RA, SLAAC, DHCPv6, DNS và Prefix Delegation qua một lần host gia nhập mạng."
updated: 2026-10-29
translationKey: "network/dhcpv6-slaac-and-address-lifecycle"
---

Một host IPv6 vừa nối vào link không cần chờ DHCPv6 mới bắt đầu giao tiếp. Interface có thể tự tạo địa chỉ link-local; sau đó router quảng bá thông tin bằng **Router Advertisement (RA)**. Từ các thông báo này, host có thể biết router mặc định, prefix nào dùng được trên link, cách tạo địa chỉ và nơi tìm DNS. DHCPv6 bổ sung một cách quản lý địa chỉ/prefix và tham số mạng khác.

Để thấy các cơ chế không thay thế nhau, giả sử router quảng bá prefix `2001:db8:42::/64` trên LAN. Ta theo dõi host tạo địa chỉ, kiểm tra trùng, chọn router, rồi xem cùng host có thể đồng thời nhận cấu hình DHCPv6 ra sao.

## RA, SLAAC và DHCPv6 trả lời các câu hỏi khác nhau

| Cơ chế | Thông tin hoặc hành động chính | Điều nó không tự làm |
| --- | --- | --- |
| **RA / Neighbor Discovery** | Router mặc định, prefix, lifetime, MTU và một số tham số link. | Không tự đảm bảo mọi host đã được cấp quyền truy cập mạng. |
| **SLAAC** | Host tự tạo địa chỉ từ prefix có cờ A (Autonomous) được bật. | Không cấp default router; router được học qua RA. |
| **DHCPv6 stateful** | Server giữ binding và cấp địa chỉ qua IA_NA, hoặc cấp prefix qua IA_PD. | Không thay RA để thông báo router mặc định. |
| **DHCPv6 stateless** | Host hỏi server để lấy các tham số khác mà không cần server quản lý địa chỉ SLAAC. | Không phải nguồn duy nhất có thể đưa DNS cho host. |
| **DNS option trong RA** | RA có thể quảng bá DNS resolver (RDNSS) và search list (DNSSL). | Không đăng ký tên host vào DNS; đó là quy trình cập nhật riêng. |

RA mang các cờ ở hai cấp khác nhau. Cờ **M** (Managed) cho biết địa chỉ có thể lấy qua DHCPv6; cờ **O** (Other) báo DHCPv6 có tham số cấu hình khác. Theo mô tả Neighbor Discovery, khi M bật thì O dư thừa vì DHCPv6 sẽ trả các tham số có sẵn. Thiết bị vẫn có thể kết hợp thông tin từ RA, DHCPv6 và policy cục bộ.

Trong Prefix Information Option, cờ **A** cho phép dùng prefix để SLAAC tạo địa chỉ; cờ **L** cho biết prefix dùng được để quyết định một đích có ở cùng link hay không. A và L độc lập. Đặc biệt, L tắt **không** có nghĩa host phải kết luận mọi địa chỉ thuộc prefix đều ở ngoài link.

## Host tạo địa chỉ SLAAC và kiểm tra trùng

Khi nhận prefix `2001:db8:42::/64` với A bật, host ghép prefix với interface identifier (IID) để tạo địa chỉ. IID có thể ổn định theo subnet mà không lộ trực tiếp MAC; host cũng có thể tạo địa chỉ tạm thời để hạn chế khả năng theo dõi hoạt động theo một địa chỉ lâu dài. Cơ chế tạo địa chỉ cụ thể phụ thuộc cấu hình hệ điều hành và policy.

Trước khi gán một địa chỉ unicast mới lên interface, host thường chạy **Duplicate Address Detection (DAD)**, dù địa chỉ đến từ SLAAC hay DHCPv6:

1. Địa chỉ ở trạng thái **tentative**; host chưa dùng nó như địa chỉ giao tiếp thông thường.
2. Host gửi Neighbor Solicitation cho địa chỉ mục tiêu từ địa chỉ nguồn unspecified `::` tới solicited-node multicast của mục tiêu.
3. Nếu một thiết bị đang dùng cùng địa chỉ và phản hồi/được phát hiện, candidate bị xem là trùng và không được dùng. Với địa chỉ do DHCPv6 cấp, client có thể gửi `DECLINE` để báo xung đột cho server.
4. Nếu hết thời gian kiểm tra mà không phát hiện xung đột, địa chỉ trở thành usable.

DAD là kiểm tra trùng trên link, không phải xác thực thiết bị hay chống giả mạo RA. Nếu interface đổi link, địa chỉ và thông tin router có thể cần được xác nhận lại trên link mới.

## Preferred và valid lifetime không phải cùng một mốc

Địa chỉ IPv6 có hai thời hạn:

- **Preferred lifetime:** hết hạn này, địa chỉ chuyển sang *deprecated*. Host nên ưu tiên địa chỉ preferred khác khi mở kết nối mới, nhưng có thể giữ địa chỉ deprecated cho kết nối đang chạy để tránh gián đoạn.
- **Valid lifetime:** hết hạn này, địa chỉ trở thành invalid và không được tiếp tục dùng làm địa chỉ nguồn/đích trên interface.

Ví dụ: một prefix cũ được deprecated lúc 14:00 nhưng còn valid tới 14:30. Kết nối TCP đang dùng địa chỉ cũ có thể tiếp tục trong khoảng đó; kết nối mới thường chọn địa chỉ từ prefix mới nếu có địa chỉ phù hợp. Khi valid lifetime hết, địa chỉ cũ không còn hợp lệ.

## Stateful và stateless DHCPv6

DHCPv6 có message format riêng và không dùng message BOOTP của DHCPv4. Với cấp địa chỉ stateful, client gửi SOLICIT từ UDP port 546 tới multicast `ff02::1:2` ở port 547; server có thể trả ADVERTISE, sau đó client gửi REQUEST và nhận REPLY. Nếu cả client lẫn server hỗ trợ Rapid Commit, có thể rút gọn trao đổi thành SOLICIT/REPLY. Client stateless thường gửi INFORMATION-REQUEST với Option Request để hỏi các tham số như DNS rồi nhận REPLY. RFC 9915 đã loại tùy chọn Server Unicast và trạng thái UseMulticast; client không còn dựa vào server option cũ để gửi các message transaction trực tiếp bằng unicast. Client dùng **DUID** làm định danh client; **IAID** phân biệt các Identity Association gắn với interface/loại cấu hình. Các ID phục vụ quản lý binding, không phải chứng thư xác thực.

- **IA_NA** gom địa chỉ non-temporary được DHCPv6 quản lý cùng lifetime và T1/T2 của IA.
- **IA_PD** yêu cầu một prefix được delegate cho router, không phải một địa chỉ host đơn lẻ.

Một điểm trong cách mô hình hóa cũ cần cập nhật: RFC 8415 từng định nghĩa **IA_TA** để cấp địa chỉ tạm thời, nhưng RFC 9915 đã loại IA_TA khỏi DHCPv6 hiện hành. Địa chỉ privacy ngắn hạn thường do host tự tạo theo SLAAC (RFC 8981). Nếu một ứng dụng thật sự cần lease DHCPv6 ngắn hạn, RFC 9915 mô tả cách xin một binding IA_NA riêng rồi gửi `RELEASE` khi không còn cần; đó là vòng đời lease, không phải cơ chế privacy.

### Theo dõi lease qua T1, T2 và lúc đổi mạng

T1 và T2 không phải hai thời điểm lease hết hạn. Chúng là hai mốc để client thử gia hạn theo hai phạm vi server khác nhau; địa chỉ hoặc prefix vẫn còn hạn dùng cho tới khi **valid lifetime** kết thúc.

| Thời điểm | Message | Client gửi cho ai? | Mục đích |
| --- | --- | --- | --- |
| Trước hoặc tại **T1** | `RENEW` | Server đã cấp binding gần nhất; message có `Server Identifier`. | Xin gia hạn lifetime và có thể nhận địa chỉ hoặc prefix mới. |
| T1 đến **T2**, nếu chưa có trả lời | Gửi lại `RENEW` theo quy tắc truyền lại. | Vẫn là server đó. | Tiếp tục thử gia hạn binding hiện có. |
| Tại **T2**, nếu server ấy vẫn không trả lời | `REBIND` | Bất kỳ DHCPv6 server khả dụng nào; message bỏ `Server Identifier`. | Cho phép server khác tiếp tục binding hoặc cấp lại lease. |
| Khi mọi lease đều hết **valid lifetime** | Dừng dùng địa chỉ/prefix cũ rồi khám phá server và xin cấu hình mới. | Server được tìm thấy qua discovery/relay. | Không tiếp tục dùng địa chỉ đã hết hạn chỉ vì client chưa nhận phản hồi. |

Ví dụ, giả sử một IA có T1 ở phút 4, T2 ở phút 7 và valid lifetime tới phút 10. Client bắt đầu `RENEW` ở phút 4. Nếu server đang giữ binding mất kết nối, client vẫn giữ địa chỉ hiện tại trong thời gian nó còn valid, thử lại `RENEW`, rồi chuyển sang `REBIND` ở phút 7 để hỏi server khác. Nếu đến phút 10 không lease nào được gia hạn, địa chỉ cũ phải ngừng được dùng. Các con số chỉ minh họa thứ tự; giá trị thật do server cấp theo từng IA và client phải xử lý các IA có mốc khác nhau.

Có ba giao dịch khác dễ nhầm với gia hạn:

- **`CONFIRM`** giúp client có địa chỉ DHCPv6 kiểm tra các địa chỉ đó còn hợp lệ trên link mới sau khi thông tin mạng thay đổi hay không. Đây không phải cách xác nhận prefix được delegate. Nếu nhận kết quả `NotOnLink` cho toàn bộ địa chỉ, client quay lại khám phá server; nếu không nhận trả lời trước khi giao dịch kết thúc, RFC khuyến nghị tiếp tục dùng cấu hình trước đó theo lifetime đã biết.
- **`DECLINE`** báo cho server rằng địa chỉ được cấp có vẻ đã được một node khác sử dụng, chẳng hạn sau khi kiểm tra trùng. Nó áp dụng cho địa chỉ, không dùng để từ chối một IA_PD. Địa chỉ đang decline không được tiếp tục dùng.
- **`RELEASE`** chủ động nhả lease. Client phải ngừng dùng địa chỉ trước khi gửi; nếu nhả prefix đã quảng bá xuống các LAN, router cần rút prefix bằng RA với preferred và valid lifetime bằng 0. Nếu reply bị mất, client không thể suy ra server đã nhận hay chưa; server vẫn có thể thu hồi binding khi valid lifetime tự hết.

Server cũng có thể gửi **`RECONFIGURE`** nếu client đã cho phép. Đây là tín hiệu yêu cầu client bắt đầu `RENEW`, `REBIND` hoặc `INFORMATION-REQUEST` phù hợp; bản thân nó không phải message cấp địa chỉ và không thay thế việc xác thực theo cơ chế đã cấu hình.

### Khi server cần biết địa chỉ do host tự tạo

Trong mạng doanh nghiệp, DHCP server thường là nơi tra log địa chỉ khi cần xử lý sự cố. Nhưng nếu host tạo địa chỉ bằng SLAAC hoặc cấu hình tĩnh, server không phải bên cấp địa chỉ nên có thể không biết binding đó. RFC 9686 bổ sung một cơ chế **đăng ký địa chỉ**, không phải cơ chế xin địa chỉ:

1. Client hỏi server có hỗ trợ `OPTION_ADDR_REG_ENABLE` (option 148) trong quá trình DHCPv6 thông thường; chỉ tiếp tục nếu server xác nhận.
2. Sau khi tự tạo một địa chỉ global hợp lệ, client gửi `ADDR-REG-INFORM` (message type 36) từ chính địa chỉ cần đăng ký, kèm địa chỉ đó trong IA Address. Mỗi địa chỉ có một message riêng.
3. Server kiểm tra địa chỉ phù hợp với link hoặc prefix được delegate, có thể ghi nhận địa chỉ cùng DUID để hỗ trợ vận hành, rồi trả `ADDR-REG-REPLY` (message type 37) để xác nhận đã nhận message.

Registration không gán địa chỉ, không chứng minh thiết bị đáng tin, và reply không phải bằng chứng rằng địa chỉ đã được xác thực hay được phép truy cập mạng. Client không đăng ký địa chỉ vốn do DHCPv6 cấp bằng cơ chế này. Vì vậy hãy coi nó là tín hiệu phục vụ inventory/troubleshooting trong mạng đã bật hỗ trợ, không phải hàng rào bảo mật.

Một mạng có thể dùng SLAAC để tạo địa chỉ host và dùng DHCPv6 stateless để cung cấp DNS. Mạng khác có thể cấp địa chỉ stateful qua DHCPv6 mà vẫn dùng RA để quảng bá router. Khi xem packet capture, hãy đọc RA và DHCPv6 cùng nhau thay vì kết luận từ riêng cờ M/O.

## Prefix Delegation đưa tiền tố xuống router khách hàng

Giả sử ISP delegate `2001:db8:1200:ab00::/56` cho router gia đình qua IA_PD. Router có thể chia block đó thành các mạng `/64`, chẳng hạn `2001:db8:1200:ab01::/64` cho LAN và `2001:db8:1200:ab02::/64` cho Wi-Fi khách. Trên mỗi LAN, router quảng bá prefix riêng bằng RA; host phía dưới có thể dùng SLAAC.

Router nhận prefix để quản lý các subnet phía sau. Nó không nên quảng bá lifetime cho địa chỉ/prefix con dài hơn thời gian còn lại của prefix được delegate. Khi ISP rút hoặc đổi prefix, router phải cập nhật RA và host dần chuyển khỏi địa chỉ cũ theo preferred/valid lifetime.

## DNS và route mặc định

Địa chỉ DNS có thể đến từ tùy chọn RDNSS/DNSSL trong RA hoặc option của DHCPv6. Một số mạng cung cấp DNS bằng cả hai kênh; client gộp hoặc ưu tiên theo policy riêng. DHCPv6 không cấp default router theo mô hình thông thường: host học router từ RA và theo dõi Router Lifetime cùng trạng thái Neighbor Discovery.

Đây là lý do “đã có IPv6 address” chưa chứng minh máy có kết nối Internet. Có thể thiếu route mặc định, next-hop không reachable, DNS resolver sai hoặc ICMPv6 cần cho Path MTU Discovery bị chặn. Chặn toàn bộ ICMPv6 thường làm hỏng chức năng IPv6 cơ bản.

## DHCP còn có thể phát hiện dịch vụ chuyên biệt

Một số option trong phạm vi sách không cấp địa chỉ hay default route; chúng chỉ giúp client tìm dịch vụ mà ứng dụng hoặc nhà mạng có thể dùng:

| Trường hợp | DHCP có thể cung cấp | DHCP không tự làm |
| --- | --- | --- |
| **Vị trí civic/geospatial** | Địa chỉ hành chính/civic, hoặc tọa độ latitude/longitude/altitude kèm độ phân giải hay độ bất định. | Không đo vị trí thiết bị. Dữ liệu phụ thuộc vào cấu hình của mạng và có thể mô tả jack, thiết bị mạng gần nhất hoặc vị trí khác. |
| **LoST** | Tên miền để client tìm máy chủ Location-to-Service Translation qua DNS. | Không tự biến vị trí thành URL dịch vụ; client dùng giao thức LoST cho bước ánh xạ đó. |
| **MoS / ANDSF** | Địa chỉ IP hoặc tên miền của dịch vụ hỗ trợ khám phá mạng và quyết định chuyển vùng trong một số hệ thống di động. | Không phải một phần bắt buộc của SLAAC, DHCPv6 cấp địa chỉ, hay cấu hình Internet thông thường. |

Đây là các option chuyên biệt, phụ thuộc triển khai. Dữ liệu vị trí nhạy cảm, còn DHCP giả có thể dẫn client tới server dịch vụ giả; chỉ nên dùng khi mạng và ứng dụng có chính sách tin cậy, bảo vệ và xử lý dữ liệu phù hợp.

## Rủi ro và cách kiểm tra

RA giả có thể khiến host chọn router hoặc prefix sai; DHCPv6 server giả có thể đưa tham số không mong muốn. Bảo vệ thường đặt ở access network: chỉ cho phép router phát RA từ port tin cậy, giới hạn dịch vụ DHCPv6 trên đúng VLAN và xác minh cấu hình switch. RA Guard không phải xác thực mật mã đầu-cuối và cần được triển khai phù hợp với cách mạng xử lý IPv6 extension headers.

Trên Linux có thể đối chiếu `ip -6 addr`, `ip -6 route`, `ip -6 neigh`, `resolvectl status` và packet capture ICMPv6/DHCPv6. Đọc chúng theo thứ tự: địa chỉ và state → route/default router → neighbor của next-hop → resolver → lifetime. `rdisc6` chỉ có nếu đã cài công cụ tương ứng.

## Tự kiểm tra

**RA quảng bá prefix với A=1 và L=0. Host có thể dùng prefix để tạo địa chỉ không, và phải kết luận đích nằm ngoài link không?** Có thể dùng prefix cho SLAAC; không được suy ra rằng đích thuộc prefix chắc chắn ở ngoài link. A điều khiển SLAAC, còn L điều khiển thông tin on-link.

**Host nhận DHCPv6 stateful address nhưng không có default route. Có nhất thiết server DHCPv6 cấp sai không?** Không. Default router thường đến qua RA; cần kiểm tra RA và route table.

**Địa chỉ chuyển từ preferred sang deprecated lúc 14:00, valid tới 14:30. Kết nối đang chạy phải dừng ngay không?** Không nhất thiết. Địa chỉ còn valid và có thể tiếp tục phục vụ kết nối hiện hữu; kết nối mới nên chọn địa chỉ preferred phù hợp nếu có.

**T1 đã tới nhưng server cấp lease không phản hồi. Client có phải bỏ địa chỉ ngay không?** Không. Client thử `RENEW` với server đó, sau T2 có thể `REBIND` với server khác, và chỉ phải ngừng dùng lease khi valid lifetime hết hoặc server xác nhận nó không còn hợp lệ.

**Client chuyển sang VLAN khác rồi gửi `CONFIRM` cho prefix delegate cũ?** `CONFIRM` dùng để kiểm tra địa chỉ đã cấp trên link, không xác nhận prefix delegation. Prefix được xử lý qua các giao dịch IA_PD như Renew/Rebind.

**Một địa chỉ SLAAC xuất hiện trong log DHCP có nghĩa DHCP server đã cấp nó không?** Không. Nó có thể chỉ được báo lên qua cơ chế đăng ký địa chỉ RFC 9686; message đó giúp server ghi nhận, không cấp địa chỉ hay xác thực client.

**DHCP trả về tên miền của LoST server có nghĩa DHCP đã định tuyến cuộc gọi khẩn cấp chưa?** Chưa. DHCP chỉ giúp khám phá server; ứng dụng còn phải gửi location/service query bằng LoST và tuân theo quy trình của hệ thống khẩn cấp.

## Nguồn chuẩn

[RFC 9915: DHCPv6 hiện hành, thay RFC 8415](https://www.rfc-editor.org/rfc/rfc9915.html), [RFC 9686: đăng ký địa chỉ IPv6 do host tự tạo](https://www.rfc-editor.org/rfc/rfc9686.html), [RFC 4861: Neighbor Discovery và RA](https://www.rfc-editor.org/rfc/rfc4861.html), [RFC 4862: SLAAC và DAD](https://www.rfc-editor.org/rfc/rfc4862.html), [RFC 8106: DNS options trong RA](https://www.rfc-editor.org/rfc/rfc8106.html), [RFC 7217: IID ổn định, khó suy đoán](https://www.rfc-editor.org/rfc/rfc7217.html), [RFC 8981: địa chỉ SLAAC tạm thời](https://www.rfc-editor.org/rfc/rfc8981.html), [RFC 4776: vị trí civic](https://www.rfc-editor.org/rfc/rfc4776.html), [RFC 6225: vị trí theo tọa độ](https://www.rfc-editor.org/rfc/rfc6225.html), [RFC 5223: khám phá LoST](https://www.rfc-editor.org/rfc/rfc5223.html), [RFC 5678: khám phá Mobility Services](https://www.rfc-editor.org/rfc/rfc5678.html), và [RFC 6153: khám phá ANDSF](https://www.rfc-editor.org/rfc/rfc6153.html).

## Đọc tiếp

Khi host có địa chỉ và route, ICMPv6 giúp kiểm tra next-hop, báo lỗi và vận hành Path MTU Discovery.

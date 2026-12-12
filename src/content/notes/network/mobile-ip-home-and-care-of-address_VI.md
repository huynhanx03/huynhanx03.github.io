---
title: "Mobile IP: home address, care-of address và home agent"
category: "Network"
tags: ["network", "ipv4", "ipv6", "mobility", "routing", "tunnel"]
description: "Hiểu Mobile IP giữ địa chỉ nhận diện khi node đổi mạng: từ agent discovery trên IPv4 đến binding và tunnel trong IPv6."
updated: 2026-10-29
sources:
  - title: "Mobility Support in IPv6 (RFC 6275)"
    url: "https://www.rfc-editor.org/rfc/rfc6275.html"
  - title: "Mobile IPv6 Fast Handovers (RFC 5568)"
    url: "https://www.rfc-editor.org/rfc/rfc5568.html"
  - title: "ICMP Router Discovery Messages (RFC 1256)"
    url: "https://www.rfc-editor.org/rfc/rfc1256.html"
  - title: "IP Mobility Support for IPv4, Revised (RFC 5944)"
    url: "https://www.rfc-editor.org/rfc/rfc5944.html"
  - title: "QUIC: A UDP-Based Multiplexed and Secure Transport (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
translationKey: "network/mobile-ip-home-and-care-of-address"
---

Routing thông thường dựa trên prefix của địa chỉ IP. Khi một thiết bị đổi sang mạng khác, địa chỉ mới thường thuộc prefix mới; nếu giữ địa chỉ cũ thì mạng có thể vẫn định tuyến packet về vị trí cũ. **Mobile IP** giải quyết một trường hợp cụ thể: node di chuyển giữa các mạng nhưng muốn giữ một địa chỉ ổn định để các kết nối tiếp tục nhận diện nó.

Đây là một mô hình protocol chuyên biệt, không phải bước bắt buộc trong mọi Wi-Fi roaming hoặc chuyển mạng điện thoại. Ý tưởng chính dễ nhớ hơn các chi tiết signaling: giữ một địa chỉ làm danh tính, cấp một địa chỉ theo vị trí hiện tại, rồi thông báo quan hệ giữa hai địa chỉ cho một router hỗ trợ di động.

## Bốn thành phần và hai địa chỉ

- **Mobile Node (MN):** thiết bị có thể đổi điểm gắn mạng.
- **Home Address (HoA):** địa chỉ ổn định gắn với home network; peer dùng nó như danh tính IP của node.
- **Care-of Address (CoA):** địa chỉ nhận được ở visited network, phản ánh vị trí mạng hiện tại.
- **Home Agent (HA):** router ở home network lưu binding HoA → CoA và giúp chuyển packet tới node khi node rời nhà.

Binding chỉ có ích nếu được xác thực và còn hiệu lực. Nếu attacker có thể giả binding update, traffic có thể bị chuyển về vị trí do attacker chọn; vì vậy signaling và khóa xác thực là phần quan trọng của thiết kế.

## Cách cơ bản: bidirectional tunneling

Khi MN sang visited network, nó lấy CoA rồi gửi binding update cho HA. HA xác nhận và ghi nhận binding. CN (correspondent node) gửi packet tới HoA như bình thường; route Internet đưa packet về home network, HA bọc packet vào tunnel hướng tới CoA. MN nhận packet đã bọc và xử lý gói gốc. Chiều ngược lại cũng có thể được tunnel qua HA.

Tunnel giúp CN không cần biết MN đã di chuyển: packet ban đầu vẫn hướng tới HoA. Đổi lại, đường đi vòng qua HA có thể dài hơn đường trực tiếp, thêm header và độ trễ. Tunneling không tự mã hóa payload; bảo vệ signaling/binding và bảo vệ nội dung ứng dụng là những vấn đề riêng.

## Route optimization

Bidirectional tunneling giúp hoạt động với CN không biết Mobile IPv6, nhưng có thể khiến hai node ở gần nhau phải chuyển dữ liệu vòng qua HA. **Route optimization** cho CN biết CoA hiện tại để hai đầu gửi packet trực tiếp. Trước khi nhận binding, CN cần kiểm tra rằng MN có thể gửi và nhận qua cả HoA lẫn CoA.

### Return Routability: hai đường kiểm tra

MN phải đăng ký CoA với HA trước. HA xác thực Binding Update bằng IPsec ESP, lưu binding HoA → CoA và gửi Binding Acknowledgement. Bước này cần có trước vì Home Test trả lời về HoA rồi đi qua HA tới MN.

Sau đó MN chạy **Return Routability Procedure (RRP)**. Bốn message dùng Mobility Header của IPv6, có `Next Header = 135`. HoTI và CoTI có thể gửi đồng thời; CN trả lời từng message về đúng địa chỉ nguồn mà nó nhận được yêu cầu.

| Message | Đường đi | Giá trị được kiểm tra |
| --- | --- | --- |
| Home Test Init (`HoTI`) | Từ HoA, qua HA tới CN | Cookie ngẫu nhiên 64 bit gắn với yêu cầu kiểm tra ở HoA |
| Care-of Test Init (`CoTI`) | Từ CoA đi thẳng tới CN | Cookie ngẫu nhiên 64 bit gắn với yêu cầu kiểm tra ở CoA |
| Home Test (`HoT`) | CN trả về HoA; HA chuyển tới MN | Echo cookie HoTI, home keygen token và chỉ số nonce dùng tạo token |
| Care-of Test (`CoT`) | CN trả thẳng về CoA | Echo cookie CoTI, care-of keygen token và chỉ số nonce dùng tạo token |

Cookie giúp MN nhận biết câu trả lời khớp yêu cầu mình gửi; chúng không phải bằng chứng danh tính. Hai keygen token do CN tạo từ secret `Kcn`, nonce và địa chỉ được kiểm tra. RFC 6275 định nghĩa chúng như sau:

```text
home token     = first 64 bits of HMAC-SHA1(Kcn, HoA || nonce || 0x00)
care-of token  = first 64 bits of HMAC-SHA1(Kcn, CoA || nonce || 0x01)
Kbm            = SHA-1(home token || care-of token)
```

Hai token cho MN nguyên liệu để tạo bằng chứng mà CN có thể tự kiểm tra. Khi đã có cả hai, MN gửi Binding Update từ CoA tới CN. Update mang HoA (qua Home Address option), sequence number, chỉ số hai nonce và authenticator 96 bit. RFC tính như sau:

```text
Mobility Data = CoA || CN || MH Data
Authenticator = First(96, HMAC-SHA1(Kbm, Mobility Data))
```

`MH Data` là phần Mobility Header không gồm trường Authenticator; checksum được xem là 0 khi tính MAC. Home Address option không nằm trực tiếp trong chuỗi Mobility Data này, nhưng HoA tham gia tạo `Kbm`, nên authenticator được ràng buộc với HoA.

CN dùng nonce index để chọn lại nonce, dựng lại hai token và `Kbm`, rồi kiểm tra authenticator. Chỉ khi kiểm tra hợp lệ CN mới tạo binding trong Binding Cache. CN có thể gửi Binding Acknowledgement nếu MN yêu cầu. Trước khi nhận update được xác thực, CN không cần giữ trạng thái riêng cho MN.

Các công thức trên mô tả đúng cơ chế quy định trong RFC 6275; không nên bê chúng sang thiết kế giao thức mới. RRP xác nhận khả năng gửi/nhận tại hai địa chỉ, không cấp chứng thư danh tính cho thiết bị hay người dùng. RFC nêu RRP bảo vệ Binding Update trước đối thủ không quan sát được đường HA–CN; người quan sát được đường đó vẫn có thể tấn công. HA phải hỗ trợ IPsec ESP tunnel để bảo vệ HoTI/HoT trên đoạn MN–HA; khi policy bật bảo vệ này, người cùng mạng truy cập hiện tại khó đọc phần trao đổi qua tunnel. CoTI/CoT đi trực tiếp tới/từ CoA, không đi qua tunnel này. ESP không che token trên đường CN–HA, cũng không mã hóa nội dung ứng dụng hay tạo kênh bảo mật đầu-cuối MN–CN.

### Packet trông như thế nào sau khi có binding?

| Hướng | Header IPv6 trên đường truyền | Router và ứng dụng thấy gì? |
| --- | --- | --- |
| MN → CN | Source = CoA; Destination = CN; Home Address option = HoA | Router định tuyến theo CoA làm địa chỉ nguồn hợp lệ theo mạng đang gắn. CN xử lý HoA như địa chỉ nguồn logic ở tầng trên. |
| CN → MN | Source = CN; Destination = CoA; Routing Header Type 2 chứa HoA | Router đưa packet tới CoA. MN xử lý Type 2 header rồi chuyển lên tầng trên với HoA làm đích logic. |

Home Address option và Type 2 Routing header giữ cho tầng trên dùng HoA làm danh tính, trong khi router ngoài Internet vẫn định tuyến theo CoA đang hợp lệ ở vị trí hiện tại. Chiều MN → CN dùng CoA ở IPv6 Source cũng tránh việc packet mang HoA làm nguồn bị ingress filtering loại bỏ.

Route optimization tránh đường vòng qua HA nhưng thêm signaling, trạng thái Binding Cache, xử lý extension header và yêu cầu tương thích ở CN. Nếu CN không hỗ trợ, RRP thất bại hoặc binding không còn hiệu lực, MN có thể tiếp tục hay quay lại bidirectional tunneling qua HA; không thể xem packet tới CoA là dấu hiệu binding đã được chấp nhận.

Ý tưởng “định danh kết nối khác với địa chỉ đường đi hiện thời” còn xuất hiện trong QUIC connection migration. QUIC dùng Connection ID để nhận diện connection qua thay đổi địa chỉ mạng, rồi path validation kiểm tra đường mới trước khi chuyển traffic. Đây là cơ chế ở transport layer, khác Mobile IPv6: nó không cập nhật Home Agent hay cấp một địa chỉ IPv6 ổn định cho mọi ứng dụng.

## ICMPv6 còn mang thông điệp mobility nào?

Mobile IPv6 có hai cặp ICMPv6 riêng cho khám phá Home Agent và cập nhật prefix nhà. Chúng không phải Router Solicitation/Advertisement dùng cho mọi máy IPv6.

**Tìm Home Agent: type `144/145`.** Khi Mobile Node cần tìm Home Agent phù hợp — chẳng hạn Home Agent cũ đã đổi — nó gửi Home Agent Address Discovery Request type `144`, Code `0`, tới địa chỉ anycast Home Agents ứng với prefix nhà, trong phạm vi độ dài prefix mà cơ chế này hỗ trợ. Source thường là CoA hiện tại. Request có Identifier để ghép phản hồi; Home Agent gửi type `145`, Code `0`, trả lại cùng Identifier và một hay nhiều địa chỉ unicast của Home Agent. Response được gửi trực tiếp về source của request, thường là CoA. Identifier giúp ghép hai message, nhưng tự nó không xác thực người gửi.

**Nhận prefix nhà mới: type `146/147`.** Khi HoA sắp hết hiệu lực, node ở mạng khách gửi Mobile Prefix Solicitation type `146` tới HA trên home network. IPv6 source là CoA; Destination Options mang Home Address option để chỉ HoA; Identifier là giá trị ngẫu nhiên giúp ghép câu trả lời. Node phải hỗ trợ IPsec và RFC khuyến nghị dùng IPsec để bảo vệ solicitation.

HA trả Mobile Prefix Advertisement type `147` với Identifier tương ứng, các Prefix Information option và cờ cấu hình `M/O`. Packet trả lời phải có Type 2 Routing Header để đi tới node di động; IPsec phải được hỗ trợ và được khuyến nghị dùng. `M = 1` nghĩa là host dùng cấu hình địa chỉ có trạng thái, đồng thời vẫn có thể có địa chỉ SLAAC; `O = 1` nghĩa là dùng cấu hình có trạng thái cho thông tin khác ngoài địa chỉ. Prefix Information chứa prefix cần dùng cho HoA. Như vậy, message không chỉ báo “đổi prefix”: node còn phải kiểm tra HA, Identifier và bảo vệ message trước khi áp dụng thay đổi.

**Chuẩn bị handover: ICMPv6 type `154`.** Fast Mobile IPv6 cố giảm phần thời gian dành cho phát hiện router và chuẩn bị địa chỉ bằng cách hỏi trước khi node rời access point hiện tại. Router Solicitation for Proxy Advertisement (RtSolPr) dùng subtype `2`, Code `0`, Hop Limit `255`, và phải nêu access point đích trong option link-layer. Proxy Router Advertisement (PrRtAdv) dùng subtype `3`, Hop Limit `255`; nó trả thông tin router/prefix mới cùng Identifier từ request, hoặc Identifier `0` nếu là thông báo không được yêu cầu. Trong bảng dưới, NCoA (*New Care-of Address*) là CoA mới dự kiến dùng trên mạng sắp tới.

| PrRtAdv Code | Cách đọc |
| --- | --- |
| `0` | Trả lời solicitation; dùng thông tin access point/router mới để phát hiện di chuyển và dựng NCoA. |
| `1` | Quảng bá không được yêu cầu; nếu có NCoA mới, node dùng địa chỉ đó và gửi Fast Binding Update ngay để bắt đầu handover do mạng khởi xướng. |
| `2` | Không có thông tin router mới; option cho từng access point cho biết kết quả cụ thể. |
| `3` | Chỉ có thông tin router mới cho một phần access point đã hỏi. |
| `4` | Gửi thông tin lân cận không được yêu cầu, nhưng không tự kích hoạt handover. |
| `5` | Có thể dùng thông tin router để phát hiện di chuyển, nhưng node phải chạy DHCP khi vào link mới; traffic tạm thời vẫn được chuyển tiếp theo CoA cũ (PCoA). |

Ví dụ, khi node còn ở access point A và dự kiến chuyển sang B, RtSolPr hỏi thông tin B. PrRtAdv có thể trả prefix và router của B để node chuẩn bị địa chỉ trước. Cơ chế này giảm phần việc ở tầng IP sau khi đổi link; nó không loại bỏ thời gian radio/link chuyển kết nối, và chỉ hoạt động khi các node/router hỗ trợ Fast Mobile IPv6.

## Mobile IPv4 tìm mobility agent bằng ICMPv4 ra sao?

Mobile IPv4 mở rộng Router Discovery thay vì định nghĩa một quy trình khám phá hoàn toàn tách biệt. Router Advertisement ICMPv4 type `9` có thể mang **Mobility Agent Advertisement Extension** type `16`; khi có extension này, thông điệp cũng quảng bá dịch vụ của mobility agent. Agent Advertisement có TTL bằng `1`, nên chỉ dùng trên link hiện tại. Nếu node chưa nhận được quảng bá định kỳ, nó có thể gửi Agent Solicitation — cùng dạng với Router Solicitation ICMPv4 type `10`, cũng giới hạn TTL bằng `1` và gửi tới nhóm mobility agent `224.0.0.11`.

Phần Router Advertisement gốc có Code, danh sách địa chỉ router, preference và `Lifetime`. Code `0` nói mobility agent cũng xử lý traffic IP thông thường như một router; Code `16` nói nó không định tuyến traffic thông thường, dù Foreign Agent vẫn phải chuyển tiếp traffic của Mobile Node đã đăng ký tới default router. Riêng trong Agent Advertisement, số địa chỉ router ở phần này có thể bằng `0`; vì vậy không phải message nào cũng đưa ra default router. Nếu có địa chỉ, `Num Addrs` đếm số entry, `Addr Entry Size` cho biết độ dài entry theo từ 32 bit (giá trị `2` trong định dạng RFC 1256), còn mỗi entry ghép một địa chỉ IPv4 với một preference 32 bit có dấu; số lớn hơn được ưu tiên hơn. `Lifetime` là số giây host giữ các địa chỉ router quảng bá trong danh sách của mình.

Extension type `16` có `Length`, sequence number, `Registration Lifetime`, các cờ dịch vụ và không hoặc nhiều care-of address. Sequence number đếm các Agent Advertisement đã gửi kể từ khi agent khởi động; `Length` bằng 6 byte cố định cộng 4 byte cho mỗi care-of address. `Registration Lifetime` là thời lượng tối đa agent chấp nhận trong một yêu cầu đăng ký; `0xffff` biểu thị vô hạn. Nó khác `Lifetime` của Router Advertisement: một bộ đếm nói thông tin router/agent discovery còn hợp lệ bao lâu, bộ kia giới hạn thời gian đăng ký Mobile IPv4.

Các cờ cho biết agent hỗ trợ điều gì: `H` là Home Agent, `F` là Foreign Agent, `B` báo Foreign Agent bận và không nhận đăng ký mới, còn `R` yêu cầu đăng ký qua Foreign Agent ngay cả khi node có CoA riêng. `M` và `G` lần lượt quảng bá khả năng nhận tunnel dùng Minimal Encapsulation và GRE; `T` báo hỗ trợ reverse tunneling, `U` là UDP tunneling, `X` là Registration Revocation, còn `I` là Regional Registration. Các bit `r` và reserved phải gửi bằng `0`. Nếu `F` được bật, extension phải có ít nhất một care-of address. Foreign Agent đang bận vẫn tiếp tục quảng bá để node đã đăng ký biết rằng agent chưa biến mất.

Prefix-Lengths Extension type `19` bổ sung một byte prefix length cho mỗi địa chỉ router trong phần Router Advertisement gốc, theo đúng thứ tự của danh sách; trường `Length` bằng số địa chỉ ấy. Các byte này **không** mô tả care-of address nằm trong extension type `16`. Mobile Node có thể so sánh prefix để nhận ra mình vừa chuyển sang subnet khác, nhưng chỉ nên dùng cách này khi có extension ở cả vị trí hiện tại và vị trí mới; nếu dùng CoA tự cấu hình, node còn phải biết prefix của CoA hiện tại. Thiếu dữ liệu không phải bằng chứng rằng node đã di chuyển.

Một ví dụ giúp tách hai loại lifetime: agent gửi Router Advertisement với `Lifetime = 1800` giây và `Registration Lifetime = 3600` giây. Sau 1800 giây không có quảng bá mới, host hết hạn thông tin agent/router; con số 3600 chỉ nói agent cho phép một registration dài tối đa một giờ. Hai đồng hồ phục vụ hai trạng thái khác nhau.

Agent Advertisement chỉ cho biết agent tự công bố dịch vụ nào trên link; nó không tự xác thực agent. TTL `1` giới hạn message ở link cục bộ nhưng không ngăn thiết bị cùng link giả làm router/agent. Registration với Home Agent là bước riêng và có yêu cầu xác thực riêng. Vì vậy, đừng xem một quảng bá type `16` là bằng chứng đủ để tin danh tính của thiết bị gửi.

## Cách suy luận khi đọc sơ đồ hoặc packet capture

1. Hỏi packet đang hướng tới **HoA** hay **CoA** ở IP header ngoài.
2. Nếu thấy encapsulation, tách header ngoài (định tuyến tới vị trí hiện tại) khỏi packet IP gốc (định danh đầu-cuối).
3. Kiểm tra binding update/ack và cơ chế xác thực; đừng coi việc nhận packet ở CoA là bằng chứng đủ về danh tính.
4. So đường đi qua HA với đường tối ưu trực tiếp để nhận ra trade-off giữa tương thích, độ trễ và signaling.

Khái niệm “địa chỉ danh tính” tách khỏi “địa chỉ vị trí” xuất hiện trong nhiều thiết kế mạng. Tuy nhiên, không nên suy ra rằng ứng dụng nhìn thấy tunnel, Mobile IP tự giữ mọi TCP session, hoặc mọi kiểu roaming đều dùng HoA/CoA.

## Tóm tắt

- HoA giữ danh tính IP; CoA cho biết vị trí mạng hiện tại.
- HA giữ binding và có thể tunnel packet giữa home network với CoA.
- Bidirectional tunneling đơn giản với peer không hỗ trợ mobility, nhưng có thể làm đường đi vòng.
- RRP kiểm tra reachability ở cả HoA và CoA; CN chỉ chấp nhận binding update khi MAC dựa trên hai token hợp lệ.
- Route optimization thay địa chỉ ở header ngoài bằng CoA nhưng giữ HoA cho tầng trên qua các extension header.
- Khi RRP hoặc binding không dùng được, HA tunnel là đường dự phòng; RRP không thay thế mã hóa dữ liệu hay danh tính thiết bị.
- Tunnel, xác thực signaling và mã hóa dữ liệu ứng dụng là các lớp chức năng khác nhau.

## Tự kiểm tra

**MN đổi mạng nghĩa HoA tự trở thành địa chỉ trong subnet mới?** Không. CoA phản ánh mạng mới; HA giúp giữ liên hệ với HoA.

**Tunnel qua HA tự mã hóa dữ liệu?** Không. Encapsulation tạo đường chuyển tiếp; confidentiality cần cơ chế mã hóa riêng.

**Route optimization luôn ngắn hơn nếu bật?** Nó có thể tránh đường vòng qua HA, nhưng còn phụ thuộc topology, binding và hỗ trợ của peer.

**CN nhận được Care-of Test nhưng chưa có Home Test thì có nên nhận Binding Update?** Chưa. Một token chỉ chứng minh đường tới CoA; CN cần cả hai token để xác nhận MN nhận được phản hồi qua HoA và CoA.

**RRP có chứng minh thiết bị là chủ sở hữu hợp pháp theo danh tính người dùng không?** Không. Nó kiểm tra khả năng gửi/nhận qua các địa chỉ; đối thủ quan sát được đường cần thiết vẫn có thể tấn công.

**Agent Advertisement type `16` bật `F = 1` và `B = 1` nghĩa là gì?** Nó quảng bá dịch vụ Foreign Agent nhưng báo đang bận, nên node mới không nên kỳ vọng được nhận đăng ký. `Registration Lifetime` trong extension cũng không thay cho `Lifetime` của Router Advertisement: một giá trị giới hạn registration, giá trị kia giữ router/agent discovery trong danh sách.

**Mobile Prefix Advertisement type `147` có `M = 1`, `O = 0` và Identifier trùng với solicitation. Node nên suy ra gì?** Nó có thể xem đây là phản hồi khớp request và xử lý Prefix Information sau khi kiểm tra nguồn HA và Type 2 Routing Header; IPsec được khuyến nghị để bảo vệ trao đổi. `M = 1` cho biết dùng cấu hình địa chỉ có trạng thái, nhưng không tự nói SLAAC phải tắt; `O = 0` không bật yêu cầu cấu hình trạng thái cho thông tin khác.

## Đọc tiếp

Routing thông thường vẫn chuyển packet từng hop theo route table và next hop; xem [routing và next hop](/vi/notes/network/routing-next-hop-and-gateway/).

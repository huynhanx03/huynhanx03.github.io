---
title: "IP multicast và quản lý membership IGMP/MLD"
category: "Network"
tags: ["network", "multicast", "igmp", "mld"]
description: "Theo dõi membership và source filter multicast trên LAN bằng IGMP/MLD; hiểu querier, snooping và timeout."
updated: 2026-10-29
sources:
  - title: "Internet Group Management Protocol, Version 3 (RFC 9776)"
    url: "https://www.rfc-editor.org/rfc/rfc9776.html"
  - title: "Multicast Listener Discovery Version 2 (RFC 9777)"
    url: "https://www.rfc-editor.org/rfc/rfc9777.html"
  - title: "Multicast Listener Discovery for IPv6 (RFC 2710)"
    url: "https://www.rfc-editor.org/rfc/rfc2710.html"
  - title: "Multicast Router Discovery (RFC 4286)"
    url: "https://www.rfc-editor.org/rfc/rfc4286.html"
  - title: "IGMP and MLD Snooping Switch Considerations (RFC 4541)"
    url: "https://www.rfc-editor.org/rfc/rfc4541.html"
  - title: "Lightweight IGMPv3 and MLDv2 (RFC 5790)"
    url: "https://www.rfc-editor.org/rfc/rfc5790.html"
  - title: "Deprecation of the IPv6 Router Alert Option for New Protocols (RFC 9805)"
    url: "https://www.rfc-editor.org/rfc/rfc9805.html"
translationKey: "network/multicast-membership-igmp-mld"
---

Địa chỉ multicast chỉ định **nhóm đích**, không chứa danh sách máy nhận. Ứng dụng đăng ký quan tâm tới group trên một interface; host cập nhật membership và source filter, còn router/switch dùng thông tin đó để quyết định nhánh nào cần nhận traffic. Cơ chế membership không tự định tuyến multicast xuyên mạng.

## IGMP và MLD đóng vai trò gì?

IPv4 dùng **IGMP**. IPv6 dùng **MLD**, được mang trong ICMPv6. Cả hai cho các host báo membership trên link để multicast router không cần gửi mọi group ra mọi interface. Router giữ trạng thái soft state: định kỳ hỏi, làm mới state khi nhận report và xóa state khi hết hạn.

IGMPv1/2 và MLDv1 chủ yếu biểu đạt quan tâm tới group. IGMPv3/MLDv2 thêm source filtering, cần thiết cho **Source-Specific Multicast (SSM)** và cũng biểu đạt các kiểu ASM. Chuẩn hiện hành là RFC 9776 cho IGMPv3 và RFC 9777 cho MLDv2; hai bản chuẩn này được công bố năm 2025, làm rõ cách vận hành và vẫn giữ khả năng liên thông với phiên bản trước. Vì vậy packet capture vẫn có thể thấy nhiều version cùng tồn tại.

## Nhận diện bản tin trong packet capture

Membership protocol chỉ hoạt động trên link trực tiếp; TTL/Hop Limit bằng 1 giúp packet không bị chuyển tiếp như traffic thông thường. Các trường nhận diện phổ biến:

| Bản tin | Cách nhận diện | Ràng buộc trên IP |
| --- | --- | --- |
| IGMPv3 Query | IPv4 protocol number 2, type 0x11 | TTL 1 và IPv4 Router Alert option |
| IGMPv3 Report | IPv4 protocol number 2, type 0x22 | TTL 1 và IPv4 Router Alert option |
| MLDv1 Query / Report / Done | ICMPv6 types 130 / 131 / 132 | Hop Limit 1, Router Alert trong Hop-by-Hop Options; nguồn link-local |
| MLDv2 Query | ICMPv6 type 130 | Hop Limit 1 và Router Alert trong Hop-by-Hop Options |
| MLDv2 Report | ICMPv6 type 143 | Hop Limit 1 và Router Alert trong Hop-by-Hop Options |

MLDv1 dùng type `130` cho Query, `131` cho Report và `132` cho Done; cả ba đều có Code `0`. MLDv1 Report/Done cho biết một group đang có người nghe hoặc không còn listener, nhưng chưa liệt kê nguồn cụ thể. MLDv2 dùng type `143` cho Report và thêm source filtering. Khi đọc capture, type `131/132` cho thấy đang có trao đổi theo MLDv1; Query type `130` thì có ở cả hai phiên bản, nên cần xem độ dài để phân biệt.

MLDv2 dùng địa chỉ nguồn link-local; riêng Report có thể dùng địa chỉ unspecified nếu interface chưa có địa chỉ link-local hợp lệ. RFC 9805 không cho giao thức mới đưa IPv6 Router Alert vào thiết kế, nhưng các giao thức đã dùng như MLD vẫn tiếp tục dùng option này. Khi chẩn đoán, đừng áp quy tắc mới đó thành lý do để chặn packet MLD hiện có.

### MLDv1 có một trường group, không có danh sách nguồn

Ba bản tin MLDv1 có cùng định dạng dài đúng 24 byte: Type (8 bit), Code (8 bit), Checksum (16 bit), `Maximum Response Delay` (16 bit), `Reserved` (16 bit) và `Multicast Address` (128 bit). Code và Reserved được gửi bằng `0`. `Maximum Response Delay` chỉ có nghĩa trong Query và tính bằng mili giây; ở Report/Done trường này cũng được gửi bằng `0`. MLDv1 dùng địa chỉ nguồn link-local, Hop Limit 1 và Router Alert trong Hop-by-Hop Options để router trên link nhận ra bản tin:

| Message | Type | Ý nghĩa của `Multicast Address` |
| --- | ---: | --- |
| Query | `130` | `::` hỏi mọi group; địa chỉ group cụ thể hỏi xem group đó còn listener không. |
| Report | `131` | Group mà host đang nghe. |
| Done | `132` | Group mà host vừa ngừng nghe. |

Đừng nhầm trường `Multicast Address` bên trong MLD với IPv6 Destination ở header ngoài. General Query gửi tới `ff02::1` (mọi node trên link), nhưng trường `Multicast Address` trong payload là `::`. Với Query dành riêng một group, cả trường payload và IPv6 Destination đều chỉ group ấy. MLDv1 Query dài đúng 24 byte; MLDv2 Query có ít nhất 28 byte vì thêm cờ, số nguồn và các trường nguồn. MLDv1 chỉ hỏi theo group; muốn hỏi theo group cộng danh sách nguồn, cần MLDv2.

Ví dụ, router gửi Query tới `ff02::1` với `Multicast Address = ::` và `Maximum Response Delay = 10000 ms`. Host có thể chọn một khoảng chờ ngẫu nhiên không quá 10 giây rồi báo group mình nghe. Nếu một host khác đã gửi Report cho cùng group trước đó, MLDv1 host có thể hủy Report đang chờ để giảm số message. MLDv2 bỏ cơ chế suppression này: host không hủy Report đang chờ chỉ vì nghe Report của host khác.

## Host báo membership ra sao?

Khi ứng dụng join/leave group hoặc đổi tập nguồn, host có thể gửi report unsolicited để báo thay đổi. Router cũng gửi query định kỳ. Host không phải trả lời ngay: nó chọn một khoảng chờ ngẫu nhiên trong giới hạn query, để gom nhiều thay đổi vào một report và giảm burst. MLDv1 có thể suppression Report giữa các host cùng quan tâm một group; MLDv2 không dùng cách đó. Router tổng hợp trạng thái group/source theo interface; switch snooping cần nhìn thấy report trên các port LAN để biết port nào có receiver. Khoảng chờ ngẫu nhiên vẫn giúp dàn đều phản hồi sau query; một report cũng có thể gộp nhiều record group. [RFC 9776](https://www.rfc-editor.org/rfc/rfc9776.html) và [RFC 9777](https://www.rfc-editor.org/rfc/rfc9777.html) mô tả quy tắc hiện hành.

IGMPv3/MLDv2 report có thể chứa nhiều **group records**. Mỗi record mô tả trạng thái hiện tại, đổi filter mode, hoặc thêm/bớt nguồn:

- **INCLUDE(S):** chỉ nhận traffic từ các nguồn trong tập S. Tập rỗng tương ứng không còn quan tâm group theo kiểu này.
- **EXCLUDE(S):** nhận từ các nguồn ngoài S. EXCLUDE với tập rỗng thường biểu thị join group từ bất kỳ nguồn nào.
- **ALLOW_NEW_SOURCES / BLOCK_OLD_SOURCES:** cập nhật danh sách nguồn mà không nhất thiết đổi mode.
- **CHANGE_TO_INCLUDE / CHANGE_TO_EXCLUDE:** chuyển giữa hai mode.

Khi đọc phần byte của report, trường `M` trong header cho biết có bao nhiêu group record trong message. Mỗi record bắt đầu bằng `Record Type` (8 bit), `Aux Data Len` (8 bit, tính theo đơn vị 32 bit), và số nguồn `N` (16 bit); sau đó là địa chỉ group (32 bit trong IGMP, 128 bit trong MLD) và đúng `N` địa chỉ nguồn. Phần auxiliary data có chỗ trong format để dành cho phần mở rộng, nhưng IGMPv3 và MLDv2 hiện hành chưa định nghĩa dữ liệu này: bên gửi phải đặt độ dài bằng 0, bên nhận bỏ qua nếu thấy dữ liệu. Vì vậy một report không đồng nghĩa với một group; dùng `M` và `N` để tìm ranh giới record kế tiếp.

Semantics chính là include/exclude theo group; SSM thường dùng quan tâm cụ thể tới nguồn. Không nhầm membership của ứng dụng với trạng thái multicast routing toàn mạng.

Một số thiết bị còn hỗ trợ **Lightweight IGMPv3/MLDv2** theo RFC 5790: đây là tập con tương thích của giao thức đầy đủ, thường giữ INCLUDE và EXCLUDE với danh sách rỗng, nhưng không hỗ trợ loại trừ tùy ý từng nguồn. Chỉ dựa vào tên phiên bản không đủ để biết thiết bị lọc được nguồn tới mức nào; cần kiểm tra chế độ và khả năng của router/switch thực tế.

## Router query, querier và timer

Query có ba kiểu: **general query** hỏi về mọi group; **group-specific query** kiểm tra một group; **group-and-source-specific query** kiểm tra tập nguồn cụ thể. Query đặc hiệu thường được dùng sau báo cáo thay đổi trước khi router dừng chuyển traffic, để xác nhận không còn listener cần luồng đó.

Các field trong query cho biết router đang hỏi gì và host có bao lâu để trả lời:

| Field | Cách đọc |
| --- | --- |
| Group Address + Number of Sources (`N`) | Địa chỉ group bằng 0 và `N=0`: general query. Group khác 0, `N=0`: group-specific. Group khác 0 và có danh sách nguồn: group-and-source-specific. |
| Maximum Response Code | Giới hạn thời gian host được chờ trước khi gửi report; host chọn một thời điểm ngẫu nhiên trong khoảng đó. IGMPv3 dùng đơn vị 0,1 giây, MLDv2 dùng mili giây; độ rộng trường và ngưỡng chuyển sang mã hóa mở rộng khác nhau. |
| `S` flag | Yêu cầu router nhận query không cập nhật các timer router thông thường. Nó không hủy bầu querier và không ngăn xử lý query phía host. |
| `QRV` | Quảng bá Robustness Variable để các router khác đồng bộ timer. Giá trị 0 có nghĩa receiver dùng mặc định hoặc cấu hình cục bộ phù hợp. |
| `QQIC` | Quảng bá Query Interval theo giây. Đây là trường 8 bit; giá trị từ 128 trở lên dùng dạng exponent/mantissa, giống cách mã hóa khoảng lớn của IGMP Max Resp Code nhưng khác đơn vị và ý nghĩa. |

Danh sách nguồn trong Query bị giới hạn bởi MTU của link. Ví dụ với Ethernet MTU 1500, packet IPv6 dùng 40 byte header cơ sở và 8 byte Hop-by-Hop Options có Router Alert; phần MLD Query đến hết trường `N` dùng thêm 28 byte. Còn `1500 − 40 − 8 − 28 = 1424` byte cho địa chỉ nguồn. Mỗi địa chỉ IPv6 chiếm 16 byte nên Query chứa tối đa `floor(1424 / 16) = 89` nguồn trong giả định này. Link MTU khác hoặc có thêm header thì giới hạn cũng khác.

### Giải mã đúng các trường thời gian

“Mã hóa lũy thừa” không phải một công thức dùng chung. Hãy nhận diện chính xác trường và đơn vị trước khi đổi giá trị:

Trong hai công thức mở rộng, `M` chỉ lấy các bit thấp; cộng `16` hoặc `4096` thêm bit đầu ẩn theo format. Vì hai phần không chồng bit, phép cộng ở đây tương đương phép OR trong RFC.

| Trường | Giá trị tuyến tính | Giá trị mở rộng |
| --- | --- | --- |
| IGMPv3 `Max Resp Code` (8 bit) | Nếu `C < 128`, thời gian tối đa là `C × 0,1 s`. | Nếu `C ≥ 128`: `E = (C >> 4) & 7`, `M = C & 15`; thời gian là `((M + 16) << (E + 3)) × 0,1 s`. |
| MLDv2 `Maximum Response Code` (16 bit) | Nếu `C < 32768`, độ trễ là `C ms`. | Nếu `C ≥ 32768`: `E = (C >> 12) & 7`, `M = C & 4095`; độ trễ là `(M + 4096) << (E + 3) ms`. |
| IGMPv3/MLDv2 `QQIC` (8 bit) | Nếu `C < 128`, Query Interval là `C s`. | Nếu `C ≥ 128`: `E = (C >> 4) & 7`, `M = C & 15`; Query Interval là `(M + 16) << (E + 3) s`. |

Ví dụ kiểm tra điểm chuyển: IGMP code 127 nghĩa là 12,7 giây, còn code 128 nghĩa là 12,8 giây; MLD code 32767 nghĩa là 32.767 giây, còn 32768 nghĩa là 32.768 giây và bắt đầu dùng dạng mở rộng. Không thể dùng công thức của IGMP cho MLD chỉ vì cả hai đều gọi là “maximum response”. Công thức và đơn vị trên theo RFC 9776/9777 hiện hành; packet capture cũ trong sách cần được giải mã theo version của message. Riêng sách ghi ngưỡng MLD là 32769, trong khi RFC 9777 quy định bắt đầu mã hóa mở rộng tại 32768; khi cần giải mã packet, hãy theo RFC hiện hành.

Trong packet capture ở ví dụ của sách, IPv4 destination `224.0.0.1`, Group Address `0.0.0.0` và `N=0` cho biết đây là general query. Max Response Time là 10 giây, QRV là 2 và Query Interval là 125 giây. Đây là giá trị của capture đó, không phải mặc định cho mọi mạng. Query IPv6 tương ứng dùng địa chỉ all-nodes `ff02::1`; cả IGMP và MLD vẫn chỉ có phạm vi trên link.

Nhiều multicast router có thể cùng nối một link, nhưng mỗi subnet chỉ có một **querier** phát query định kỳ. Với IGMP, router có địa chỉ IPv4 thấp hơn trở thành querier; với MLD, router so sánh địa chỉ link-local IPv6. Router còn lại theo dõi query và tiếp quản khi querier không còn hoạt động. IGMPv3/MLDv2 cho phép querier quảng bá Query Interval và Robustness Variable để các router khác đồng bộ state.

Timer quyết định thời gian router giữ membership và lượng control traffic. Query Interval, Query Response Interval, Last Member Query Interval/Count và Robustness Variable tạo thành các khoảng chờ liên quan nhau; tăng robustness chịu mất packet tốt hơn nhưng tạo nhiều report/query hơn. Router có thể quảng bá tham số đang dùng trong IGMPv3/MLDv2 query; khi vận hành, kiểm tra giá trị thực từ querier thay vì áp một bộ số cho mọi mạng. Xem [RFC 9776](https://www.rfc-editor.org/rfc/rfc9776.html) và [RFC 9777](https://www.rfc-editor.org/rfc/rfc9777.html).

## IGMP/MLD snooping trên switch

Switch L2 có thể đọc IGMP/MLD report/query để ghi nhớ port nào có receiver cho group/source. Khi bật snooping đúng cách, multicast chỉ được chuyển tới port liên quan; nếu thiếu snooping hoặc querier, một số switch flood multicast trong VLAN hoặc làm mất state theo timeout. MLD snooping phải phân biệt MLD trong ICMPv6 với các loại ICMPv6 khác; không được chặn ND/PMTUD chỉ vì switch đang xử lý MLD.

Với IGMPv1/v2, host có thể nghe report từ host khác rồi bỏ report của mình. Nếu switch snooping chuyển report sai hướng, nó có thể không học được port của host đã im lặng. Vì vậy snooper phải xử lý riêng đường report tới multicast-router port; đừng suy ra mọi phiên bản IGMP/MLD đều có cùng quy tắc suppression. RFC 4541 là hướng dẫn thông tin cho hành vi switch, không phải chuẩn thay thế IGMP/MLD.

Snooping không thay multicast router. Router membership biết group nào cần được forward qua các interface L3; switch snooping tối ưu nhánh L2 trong VLAN. Querier là cần thiết trên nhiều thiết bị để state snooping được refresh ổn định. Khi multicast bị mất, kiểm tra đồng thời host join, query/report, querier, bảng snooping và routing multicast.

## Switch biết cổng nào dẫn tới multicast router ra sao?

Một bài toán khác với membership là nhận diện cổng nào nối tới multicast router. **Multicast Router Discovery (MRD)** chuẩn hóa trao đổi này để switch snooping biết nên chuyển report, query và multicast data về đâu mà không phụ thuộc vào một protocol định tuyến multicast cụ thể. Chỉ nghe query membership không đủ để nhận diện mọi router: cơ chế suppression có thể khiến một router khác không phát query để switch quan sát.

| Message | IPv4 | IPv6 | Mục đích và đích đến |
| --- | --- | --- | --- |
| Advertisement | IGMP type `0x30` (48) | ICMPv6 type `151` | Router báo rằng interface đang bật multicast forwarding; gửi định kỳ và để trả lời Solicitation tới All-Snoopers (`224.0.0.106` / `ff02::6a`). |
| Solicitation | IGMP type `0x31` (49) | ICMPv6 type `152` | Thiết bị hỏi router multicast trên link để nhận Advertisement; gửi tới All-Routers (`224.0.0.2` / `ff02::2`). |
| Termination | IGMP type `0x32` (50) | ICMPv6 type `153` | Router báo interface không còn chuyển tiếp multicast; gửi tới All-Snoopers. |

Advertisement mang ba giá trị để switch/router đối chiếu cấu hình trên link: `Advertisement Interval` là khoảng phát định kỳ theo giây; `Query Interval` là QQI đang dùng, cũng theo giây; `Robustness Variable` là giá trị đang dùng cho membership. QQI là giá trị đã giải mã, không phải trường mã hóa QQIC trong Query. Nếu interface không chạy IGMP/MLD, Query Interval bằng 0; nếu dùng IGMPv1 hoặc không chạy membership protocol, Robustness Variable bằng 0. RFC 4286 đặt mặc định Advertisement Interval là 20 giây, cho phép cấu hình từ 4 đến 180 giây và thêm jitter bằng 2,5% khoảng này để nhiều router không phát cùng lúc. Với mặc định 20 giây, jitter là 0,5 giây; `NeighborDeadInterval` mặc định bằng ba lần khoảng quảng bá cộng jitter: `3 × (20 + 0,5) = 61,5 giây`.

Các bản tin MRD có phạm vi trên link: IPv4 dùng protocol IGMP, IPv6 dùng ICMPv6; TTL/Hop Limit bằng 1 và có Router Alert. IPv6 source phải là địa chỉ link-local của interface. Advertisement và Termination đi tới All-Snoopers; Solicitation đi tới All-Routers. Mỗi bản tin có checksum; Solicitation và Termination đặt trường Reserved bằng 0. Đây là trao đổi giữa router multicast và thiết bị snooping, không phải membership của ứng dụng hay cơ chế host tìm default gateway.

Switch theo dõi Advertisement theo từng router. Nếu không nhận được Advertisement trước `NeighborDeadInterval`, nó xem router đó không còn reachable. Khi nhận Termination hợp lệ, receiver gửi Solicitation để kiểm tra lại; chỉ xóa router sau khi không có Advertisement trả lời trong khoảng dead interval. Cách kiểm tra này tránh tin một bản tin Termination giả ngay lập tức. MRD vẫn là protocol trên link, nên các bản tin cần được giới hạn tốc độ và thiết bị cần kiểm tra checksum cùng địa chỉ nguồn/đích. Các bước đó không xác thực mật mã danh tính bên gửi; thiết bị lạ trong cùng VLAN vẫn có thể giả Advertisement nếu mạng không có biện pháp bảo vệ bổ sung.

## Robustness và bảo mật

IGMP/MLD dựa trên state và timer. Mất query/report có thể tạo một trong hai lỗi: traffic không mong muốn tiếp tục chảy, hoặc receiver hợp lệ không còn nhận được traffic. State-change report và query đặc hiệu có thể được retransmit; tham số robustness điều chỉnh đánh đổi độ bền với lượng control traffic.

Thiết bị độc hại trên link có thể join nhiều group để tiêu thụ bandwidth hoặc CPU, gửi query gây quá nhiều report, hoặc giả query từ địa chỉ thấp để ảnh hưởng bầu querier và timer trên thiết bị không được bảo vệ. Kiểm soát membership, giới hạn group/source/rate theo khả năng thiết bị và bảo vệ access layer. Đây là control protocol trên link; phạm vi truy cập và lỗ hổng implementation quan trọng hơn việc chỉ chặn mọi multicast.

## Tóm tắt

- IGMP quản membership IPv4; MLD quản membership IPv6 qua ICMPv6.
- Membership gắn với interface và được duy trì như soft state.
- Có thể nhận diện Query/Report qua protocol number hoặc ICMPv6 type; TTL/Hop Limit là 1.
- IGMPv3/MLDv2 thêm source filtering; include/exclude diễn đạt luồng muốn nhận.
- Querier hỏi định kỳ; router xác nhận leave bằng query đặc hiệu và dùng timer/retransmission.
- Switch snooping tối ưu port L2; router multicast vẫn đảm nhiệm chuyển tiếp L3.
- MRD giúp switch tìm port nối tới multicast router; nó không thay membership IGMP/MLD.
- Kiểm tra query, report, querier, snooping và routing cùng nhau khi lỗi multicast.

## Tự kiểm tra

**Join group nghĩa là router Internet biết máy của tôi?** Không. Report chỉ cập nhật membership trên link; routing multicast xuyên mạng là cơ chế khác.

**MLD là protocol riêng ngang IGMP?** Mục đích tương tự, nhưng MLD là các message ICMPv6.

**Không thấy multicast ở port switch chứng minh app chưa join?** Chưa chắc; cần kiểm tra join trên host, VLAN/querier, snooping và trạng thái route.

**Nhận Termination thì switch xóa router ngay?** Không. Nó kiểm tra checksum/địa chỉ, gửi Solicitation, rồi mới xóa nếu không có Advertisement trả lời trong `NeighborDeadInterval`.

**RFC 9805 nói IPv6 Router Alert bị deprecate, vậy MLD có bỏ option này không?** Không. RFC 9805 chỉ cấm giao thức mới sử dụng nó; MLD hiện hành vẫn yêu cầu Router Alert trong Hop-by-Hop Options.

## Đọc tiếp

Để phân biệt địa chỉ group với địa chỉ MAC thực tế trên LAN, xem [Broadcast, multicast và IGMP/MLD](/vi/notes/network/ip-multicast-broadcast/).

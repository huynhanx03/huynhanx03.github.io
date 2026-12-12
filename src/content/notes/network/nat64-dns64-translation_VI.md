---
title: "NAT64 và DNS64: nối IPv6 với dịch vụ IPv4"
category: "Network"
tags: ["network", "ipv6", "ipv4", "nat64", "dns64", "translation"]
description: "Theo một kết nối từ truy vấn DNS đến NAT64, hiểu địa chỉ nhúng, dịch header, ICMP, DNSSEC và giới hạn chuyển đổi."
updated: 2026-10-28
sources:
  - title: "RFC 6052 — IPv6 Addressing of IPv4/IPv6 Translators"
    url: "https://www.rfc-editor.org/rfc/rfc6052.html"
  - title: "RFC 6146 — Stateful NAT64"
    url: "https://www.rfc-editor.org/rfc/rfc6146.html"
  - title: "RFC 6147 — DNS64"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "RFC 7915 — IP/ICMP Translation Algorithm"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "RFC 1191 — Path MTU Discovery"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "RFC 6877 — 464XLAT"
    url: "https://www.rfc-editor.org/rfc/rfc6877.html"
  - title: "RFC 6333 — Dual-Stack Lite"
    url: "https://www.rfc-editor.org/rfc/rfc6333.html"
  - title: "RFC 7050 — Discovery of the IPv6 Prefix Used for IPv6 Address Synthesis"
    url: "https://www.rfc-editor.org/rfc/rfc7050.html"
translationKey: "network/nat64-dns64-translation"
---

Hãy xét một mạng chỉ cấp IPv6 cho client, trong khi dịch vụ cần truy cập chỉ có IPv4. Client không thể gửi một packet IPv4 qua đường IPv6-only. DNS64 và NAT64 phối hợp để giải quyết hai phần khác nhau của bài toán: DNS64 đưa cho ứng dụng một địa chỉ IPv6 có thể gọi tên máy chủ IPv4; NAT64 đổi packet khi nó đi qua ranh giới hai mạng.

Hai chữ “64” trong tên không có nghĩa đây là một giao thức duy nhất. DNS64 xử lý câu trả lời DNS. NAT64 xử lý packet IP và giữ trạng thái của flow. Muốn đường đi hoạt động, DNS64 và NAT64 phải thống nhất prefix dùng để biểu diễn địa chỉ IPv4, và route tới prefix đó phải dẫn packet đến đúng translator.

## DNS64 tìm địa chỉ; NAT64 chuyển packet

Khi ứng dụng hỏi bản ghi `AAAA`, resolver DNS64 trước hết tìm câu trả lời IPv6 thật. Nếu tên không có `AAAA` nhưng có `A`, DNS64 tạo một `AAAA` tổng hợp bằng cách ghép địa chỉ IPv4 vào một prefix IPv6 được cấu hình. Ứng dụng nhận một địa chỉ IPv6 và mở kết nối như thường lệ; nó không nhất thiết biết rằng địa chỉ đích đại diện cho IPv4.

Packet tới một địa chỉ nằm dưới prefix ấy được định tuyến tới NAT64. Translator nhận ra prefix, lấy địa chỉ IPv4 ở phần nhúng, rồi tạo packet IPv4 mới. Ở chiều về, NAT64 dùng trạng thái đã tạo để chuyển phản hồi tới đúng client IPv6 và dựng địa chỉ nguồn IPv6 đại diện cho máy chủ IPv4.

`Pref64::/n` là tên gọi chung cho prefix dịch. DNS64 và NAT64 cần dùng cùng prefix và cùng quy tắc nhúng địa chỉ. Nếu DNS64 tổng hợp địa chỉ dưới prefix A nhưng route lại đưa packet đến translator chỉ biết prefix B, DNS vẫn có thể trả lời thành công trong khi kết nối thực tế thất bại.

## Địa chỉ IPv4 được nhúng vào IPv6 ra sao?

Với prefix `/96`, 96 bit đầu là prefix, 32 bit cuối chứa địa chỉ IPv4. Ví dụ minh họa theo định dạng của RFC 6052:

```text
Pref64:       64:ff9b::/96
IPv4:         192.0.2.33
IPv4 dạng hex: c0 00 02 21
IPv6 tổng hợp: 64:ff9b::c000:221
```

`192.0.2.33` thuộc dải tài liệu mẫu, nên ví dụ này chỉ minh họa cách đặt bit; nó không phải đích dịch vụ công khai có thể truy cập. Trong mạng thật, prefix có thể là Well-Known Prefix `64:ff9b::/96` trong phạm vi RFC cho phép, hoặc Network-Specific Prefix do tổ chức cấu hình.

Không phải mọi prefix đều `/96`. RFC 6052 cho phép các độ dài `/32`, `/40`, `/48`, `/56`, `/64` và `/96`. Với các độ dài ngắn hơn `/96`, địa chỉ IPv4 được chia quanh octet `u` dành riêng và phần suffix; không thể luôn nối thẳng 32 bit IPv4 vào cuối prefix. Well-Known Prefix có độ dài `/96`. Khi chẩn đoán một địa chỉ tổng hợp, hãy biết chính xác `Pref64` và độ dài của nó trước khi giải ngược địa chỉ.

## Theo một kết nối từ truy vấn DNS đến phản hồi

Ví dụ dưới đây dùng các địa chỉ dành riêng cho tài liệu. Client có IPv6 `2001:db8:1::25`; dịch vụ chỉ có IPv4 `192.0.2.33:443`; mạng dùng `64:ff9b::/96` làm prefix minh họa.

| Bước | Điều xảy ra | Thông tin quan trọng |
| --- | --- | --- |
| 1. Ứng dụng hỏi DNS | Client hỏi `AAAA service.example`. | Câu hỏi ban đầu là về IPv6; client chưa gửi packet tới dịch vụ. |
| 2. DNS64 tìm câu trả lời | Tên không có `AAAA`, nhưng có `A = 192.0.2.33`. | DNS64 mã hóa IPv4 dưới `Pref64`, tạo `64:ff9b::c000:221`. |
| 3. Client mở flow | Client gửi packet IPv6 từ `[2001:db8:1::25]:53000` đến `[64:ff9b::c000:221]:443`. | Route cho prefix `64:ff9b::/96` phải đưa packet tới NAT64. |
| 4. NAT64 tạo ánh xạ | NAT64 đọc địa chỉ IPv4 đích, cấp endpoint IPv4 cho phía client và dịch header. | Ví dụ phía IPv4 là `198.51.100.10:41000` → `192.0.2.33:443`. |
| 5. Máy chủ trả lời | Server gửi phản hồi về `198.51.100.10:41000`. | Nếu không có state phù hợp, NAT64 không biết phải chuyển packet vào client nào. |
| 6. NAT64 dịch ngược | Translator tra ánh xạ/session, đổi đích về client IPv6 và tạo source IPv6 từ địa chỉ server. | Client nhìn thấy phản hồi từ địa chỉ tổng hợp tương ứng với `192.0.2.33`. |

Trong NAT64 có trạng thái, translator giữ **binding** giữa địa chỉ vận chuyển IPv6 của client và địa chỉ vận chuyển IPv4 mà translator cấp. Nó cũng theo dõi **session** tới endpoint phía bên kia để lọc packet, cập nhật trạng thái và dọn tài nguyên đúng lúc. Tên bảng và chi tiết triển khai tùy thiết bị; ý quan trọng là phản hồi được ghép bằng state, chứ không phải NAT64 “đoán” client từ địa chỉ đích.

Khi chưa có state hay binding tĩnh, kết nối thường phải do phía IPv6 khởi tạo. Đây là lý do NAT64 không tự tạo một dịch vụ IPv4 inbound có thể gọi tùy ý tới từng client IPv6. Một số kiểu truy cập ngược có thể cấu hình bằng binding tĩnh, nhưng đó là quyết định cấu hình riêng, không phải kết quả tự nhiên của DNS64.

## Stateful NAT64 và SIIT không giữ cùng loại trạng thái

| Cơ chế | Cách dịch | Điều cần nhớ |
| --- | --- | --- |
| **Stateful NAT64** | Nhúng IPv4 trong địa chỉ đích theo `Pref64`; cấp địa chỉ/port IPv4 cho flow IPv6; lưu binding và session để dịch chiều về. | Chia sẻ một hay nhiều IPv4 giữa nhiều client IPv6. Tài nguyên state, port và timeout có giới hạn. RFC 6146 định nghĩa hỗ trợ unicast TCP, UDP và ICMP; không mặc định hỗ trợ mọi giao thức IP. |
| **SIIT (stateless IP/ICMP translation)** | Dịch header theo ánh xạ địa chỉ cấu hình được, không tạo state riêng cho từng flow. | Có thể dịch từng packet mà không tra session NAT64, nhưng vẫn cần một chính sách địa chỉ có thể ánh xạ và firewall thích hợp. “Stateless” không có nghĩa “không cần cấu hình” hoặc “không cần bảo vệ”. |

RFC 7915 mô tả thuật toán SIIT hiện hành và cũng là phần dịch header mà stateful NAT64 sử dụng. Vì vậy “stateless/stateful” nói về việc translator giữ trạng thái flow; nó không thay đổi sự thật rằng cả hai phải xử lý đúng khác biệt giữa header IPv4 và IPv6.

## Translator phải đổi những gì trong packet?

Đây không chỉ là thay 32 bit địa chỉ bằng 128 bit. Header IPv4 và IPv6 có trường khác nhau; packet chứa pseudo-header hoặc thông báo lỗi cũng có thể nhắc lại địa chỉ cũ.

| Thành phần | Việc translator phải làm |
| --- | --- |
| Địa chỉ nguồn/đích | Ánh xạ IPv4 và IPv6 theo `Pref64` hoặc binding NAT64. Với NAT64 stateful, địa chỉ/port nguồn của client thường được cấp từ pool IPv4. |
| TTL và Hop Limit | Chuyển trường tương ứng và giảm giá trị như một router. Nếu hết hạn, sinh lỗi ICMP phù hợp với phía gửi. |
| Header checksum IPv4 | IPv6 không có checksum header tương đương, nên trường này không được mang sang như cũ. |
| Checksum TCP/UDP/ICMP | TCP, UDP và ICMP có pseudo-header hoặc checksum khác nhau giữa hai họ IP. Nếu ánh xạ địa chỉ không bảo toàn checksum, translator phải tính lại checksum cho TCP, UDP có checksum và ICMP. |
| UDP checksum bằng 0 trong IPv4 | IPv6 không cho phép checksum UDP bằng 0. SIIT không trạng thái có thể tính checksum cho datagram đầy đủ hoặc loại packet theo cấu hình; với UDP bị phân mảnh, nó không thể tự tính checksum và nên loại fragment đầu kèm sự kiện quản trị. NAT64 có trạng thái phải ráp lại fragment và tính checksum nếu còn đủ tài nguyên; nếu không, phải loại packet. |
| ICMP error | Đổi loại/mã lỗi giữa ICMPv4 và ICMPv6, dịch header IP được trích dẫn bên trong và cập nhật chiều dài/checksum của thông báo ngoài. TTL/Hop Limit của packet được trích dẫn không bị giảm thêm. |
| MTU và phân mảnh | Điều chỉnh cách báo lỗi `Fragmentation Needed` / `Packet Too Big` qua hai họ IP. Nếu ICMP Packet Too Big bị chặn hoặc dịch sai, kết nối có thể lập được nhưng dữ liệu lớn bị treo do PMTU black hole. |

### Đọc header theo từng chiều

RFC 7915 giữ lại ý nghĩa của các trường tương ứng, nhưng không thể chép nguyên cả header. Bảng dưới tóm tắt các nhánh chính; địa chỉ nguồn/đích vẫn cần ánh xạ theo RFC 6052 hoặc theo binding của NAT64.

| Trường | IPv4 → IPv6 | IPv6 → IPv4 |
| --- | --- | --- |
| TOS / Traffic Class | Sao chép TOS sang Traffic Class theo mặc định; thiết bị nên cho phép cấu hình bỏ giá trị này và đặt Traffic Class bằng 0. | Sao chép Traffic Class sang TOS theo mặc định; thiết bị nên cho phép đặt TOS thành giá trị cấu hình. |
| Flow Label | Đặt bằng 0 vì IPv4 không có trường tương đương. | Không có trường IPv4 tương ứng để giữ lại. |
| Độ dài | Payload IPv6 bằng Total Length trừ độ dài header IPv4 và options. | Tạo header IPv4 dài 20 byte; Total Length gồm payload IPv6 và header này, sau khi bỏ qua các extension header được phép bỏ qua. |
| Protocol / Next Header | ICMPv4 `1` đổi thành ICMPv6 `58`; protocol khác được chép. | ICMPv6 `58` đổi thành ICMPv4 `1`; một số extension header được bỏ qua trước khi lấy protocol cuối. |
| TTL / Hop Limit | Chuyển giá trị tương ứng và giảm đúng một lần vì translator đang định tuyến packet. Nếu giá trị hết hạn, trả lỗi ICMP phù hợp. | Quy tắc tương tự theo chiều ngược lại; đừng giảm cả trước lẫn sau khi thay header. |
| Header checksum | IPv4 header checksum không có trường tương đương trong IPv6. | Tính checksum IPv4 mới sau khi dựng header. |
| Identification và cờ phân mảnh | Chỉ thêm Fragment Header khi packet đã là fragment, hoặc khi DF chưa bật và packet vượt ngưỡng MTU IPv6 do translator cấu hình. | Nếu không có Fragment Header, sinh IPv4 Identification mới; đặt DF bằng 0 khi packet IPv4 sau dịch không quá 1260 byte, còn lớn hơn thì đặt DF bằng 1. |

### Fragment đi qua translator như thế nào?

**Từ IPv4 sang IPv6:** nếu fragment IPv4 đã tồn tại, translator đưa offset và cờ “còn mảnh sau” sang Fragment Header IPv6. Identification IPv4 16 bit được đặt vào 16 bit thấp của Identification IPv6; 16 bit cao bằng 0. ICMPv4 đổi thành ICMPv6 như ở packet không phân mảnh. Nếu IPv4 không đặt DF và packet vượt ngưỡng MTU IPv6 tối thiểu, RFC yêu cầu translator bảo đảm packet đầu ra không vượt ngưỡng; thuật toán khuyến nghị phân mảnh theo giá trị cấu hình, mặc định là 1280 byte. Với header IPv6 40 byte và Fragment Header 8 byte, mỗi mảnh mang tối đa 1232 byte dữ liệu.

Ví dụ: packet IPv4 dài 1500 byte, header 20 byte, DF=0 và ID=`0xBEEF` có 1480 byte dữ liệu. Với ngưỡng IPv6 1280, có thể chia thành các payload 1232 và 248 byte. Mảnh đầu dài 1280 byte trên IPv6, offset 0, M=1; mảnh sau dài 296 byte, offset `1232 / 8 = 154`, M=0. Cả hai dùng ID IPv6 `0x0000BEEF`. Nếu DF=1 và MTU đường kế tiếp không đủ chứa packet sau dịch, translator gửi ICMPv4 `Fragmentation Needed` thay vì tự phân mảnh packet đó.

**Từ IPv6 sang IPv4:** nếu IPv6 có Fragment Header, ID IPv4 lấy 16 bit thấp của ID IPv6; M được chép thành MF, offset được giữ nguyên, còn DF bị xóa để router IPv4 có thể phân mảnh tiếp nếu cần. Chẳng hạn ID IPv6 `0x12345678`, offset 154 và M=1 trở thành ID IPv4 `0x5678`, offset 154 và MF=1. Nếu IPv6 không có Fragment Header, translator tạo ID mới; quy tắc DF dựa trên kích thước packet IPv4 sau dịch như trong bảng.

Stateful NAT64 còn phải nhận dạng fragment đến lệch thứ tự, giới hạn bộ nhớ ráp mảnh để chống cạn tài nguyên và áp dụng timeout. Với IPv4 UDP checksum bằng 0, RFC 6146 yêu cầu ráp lại rồi tính checksum nếu đủ tài nguyên; đây là nhánh khác với SIIT không trạng thái. Fragmented ICMP/ICMPv6 không được dịch theo RFC 7915.

### ICMP đổi theo ý nghĩa, không phải chỉ đổi số type

Một mã lỗi IPv4 không phải lúc nào cũng có mã tương đương một-một trong IPv6. RFC 7915 đổi type/code, tính lại checksum ICMPv6 có pseudo-header và dịch header IP được trích dẫn trong lỗi. Bảng này bao quát các nhánh ICMP được RFC 7915 nêu; lỗi không liệt kê thường bị loại.

| ICMPv4 nhận vào | ICMPv6 tạo ra |
| --- | --- |
| Echo Request type 8 / Echo Reply type 0 | Echo Request type 128 / Echo Reply type 129; tính lại checksum. |
| Destination Unreachable type 3, code 0–1 | Destination Unreachable type 1, code 0: không có đường tới đích. |
| Type 3, code 2: protocol unreachable | Parameter Problem type 4, code 1; pointer trỏ tới Next Header. |
| Type 3, code 3: port unreachable | Destination Unreachable type 1, code 4. |
| Type 3, code 4: Fragmentation Needed | Packet Too Big type 2, code 0. MTU phải tính đến chênh lệch header và không được nhỏ hơn 1280. Nếu router IPv4 gửi MTU=0, translator dùng các plateau MTU của RFC 1191 để ước lượng. |
| Type 3, code 5–8, 11–12 | Destination Unreachable type 1, code 0. |
| Type 3, code 9–10, 13, 15 | Destination Unreachable type 1, code 1: bị chính sách quản trị cấm. |
| Type 3, code 14; type 4 Source Quench; type 5 Redirect; type 6 Alternate Host Address | Loại. |
| Time Exceeded type 11 | Time Exceeded type 3; giữ nguyên code. |
| Parameter Problem type 12, code 0 hoặc 2 | Parameter Problem type 4, code 0; dịch pointer nếu trường được ánh xạ. |
| Parameter Problem type 12, code 1; type/code khác không được liệt kê; IGMP, Router Advertisement/Router Solicitation, Information Request, Timestamp, Address Mask và type không biết | Loại theo RFC 7915. |

| ICMPv6 nhận vào | ICMPv4 tạo ra |
| --- | --- |
| Echo Request type 128 / Echo Reply type 129 | Echo Request type 8 / Echo Reply type 0; tính lại checksum. |
| Destination Unreachable type 1, code 0, 2, 3 | Destination Unreachable type 3, code 1: host không tới được. |
| Type 1, code 1: bị chính sách quản trị cấm | Destination Unreachable type 3, code 10. |
| Type 1, code 4: port unreachable | Destination Unreachable type 3, code 3. |
| Packet Too Big type 2 | Destination Unreachable type 3, code 4: Fragmentation Needed. Điều chỉnh MTU theo chênh lệch header IPv4/IPv6 và MTU của hai chặng. |
| Time Exceeded type 3 | Time Exceeded type 11; giữ nguyên code. |
| Parameter Problem type 4, code 0 | Parameter Problem type 12, code 0; dịch pointer nếu trường có tương đương. |
| Type 4, code 1: Next Header không nhận biết | Destination Unreachable type 3, code 2: protocol unreachable. |
| Type 4, code 2; MLD, Neighbor Discovery và type/code không biết | Loại theo RFC 7915. |

MTU trong hai hướng không chỉ đổi bằng cách cộng hoặc trừ cố định. Khi đổi IPv4 `Fragmentation Needed` sang IPv6 `Packet Too Big`, RFC 7915 yêu cầu giá trị không thấp hơn 1280 và dùng các giới hạn của hai chặng: `max(1280, min(MTU_ICMPv4 + 20, MTU_chặng_IPv6, MTU_chặng_IPv4 + 20))`. Nếu MTU trong lỗi IPv4 bằng 0, translator ước lượng bằng plateau của RFC 1191. Khi đổi IPv6 `Packet Too Big` về IPv4, điều chỉnh theo `min(MTU_ICMPv6 − 20, MTU_chặng_IPv4, MTU_chặng_IPv6 − 20)` và xét Fragment Header của packet được báo lỗi. Các công thức giúp thấy vì sao chỉ chép nguyên trường MTU có thể khiến sender chọn packet quá lớn hoặc nhỏ hơn cần thiết.

ICMP Parameter Problem có pointer chỉ vị trí byte gây lỗi trong header cũ. Một số vị trí tương ứng được đổi như sau: offset IPv4 `TTL=8` → offset IPv6 `Hop Limit=7`; `Protocol=9` → `Next Header=6`; pointer vào địa chỉ nguồn IPv4 (`12–15`) → đầu trường địa chỉ nguồn IPv6 (`8`); địa chỉ đích IPv4 (`16–19`) → đầu trường địa chỉ đích IPv6 (`24`). Theo chiều ngược lại, IPv6 `Payload Length (4–5)` → IPv4 `Total Length (2)`; `Next Header (6)` → `Protocol (9)`; `Hop Limit (7)` → `TTL (8)`; địa chỉ nguồn IPv6 (`8–23`) → đầu trường địa chỉ nguồn IPv4 (`12`); địa chỉ đích IPv6 (`24–39`) → đầu trường địa chỉ đích IPv4 (`16`). Pointer vào trường đã bị bỏ, như Flow Label hoặc IPv4 checksum, không có đích để dịch nên packet có thể bị loại.

Khi đổi một ICMP error, translator chỉ xử lý header IP đầu tiên được nhúng; nếu payload chứa nhiều header lồng nhau, RFC yêu cầu loại packet. TTL/Hop Limit của packet được trích dẫn không bị giảm. Nếu RFC 4884 ICMP extension làm chiều dài thay đổi, translator cập nhật chiều dài extension; extension không được hiểu được chuyển như chuỗi byte thô, nên địa chỉ nằm trong đó có thể vẫn là địa chỉ của họ IP cũ. Đây là lý do thông báo lỗi có thể hợp lệ ở lớp ngoài nhưng phần mở rộng không còn hữu ích cho bên nhận.

### Options và extension headers là ranh giới tương thích

IPv4 options thường bị bỏ qua, không được chuyển sang IPv6; riêng source-route option chưa hết hiệu lực khiến packet bị loại và translator nên gửi ICMPv4 `Source Route Failed`. Ở chiều IPv6 sang IPv4, Hop-by-Hop Options, Destination Options và Routing Header có `Segments Left = 0` được bỏ qua. Routing Header còn `Segments Left` khác 0 không được dịch; translator nên trả ICMPv6 Parameter Problem. Nếu Fragment Header của một fragment IPv6 trỏ tới extension header khác (trừ ESP), RFC khuyến nghị loại và ghi log fragment đó.

Hai chi tiết giúp đọc đúng các trường hợp hiếm:

- **Fragment đầu phải mang đủ header chain.** Theo RFC 7112, fragment đầu tiên của packet IPv6 phải chứa toàn bộ chuỗi header từ IPv6 header qua các extension header đến upper-layer header. Nếu không đủ, host nên loại fragment và có thể gửi ICMPv6 Parameter Problem type 4, code 3, pointer 0. Quy tắc này giúp host và thiết bị trung gian biết packet đang mang giao thức hoặc cổng nào; nó không làm một extension header sau Fragment Header tự nhiên trở nên dịch được. Với SIIT theo RFC 7915, trường hợp Fragment Header trỏ tới extension header (ngoại trừ ESP, gồm cả AH) vẫn thuộc nhánh nên loại và ghi log.
- **Atomic fragment không phải một mảnh đang chờ mảnh khác.** Đây là packet có Fragment Header nhưng `Offset = 0` và `M = 0`. IPv6 xử lý nó như một datagram hoàn chỉnh, bỏ Fragment Header rồi chuyển tiếp lên giao thức phía trên; các fragment khác trùng địa chỉ và Identification vẫn phải được xử lý độc lập. Trong SIIT, RFC 7915 vẫn ánh xạ Identification, offset và cờ `M` sang IPv4; với atomic fragment, IPv4 đầu ra là một datagram đơn (`offset = 0`, `MF = 0`), không phải một tập fragment. Nếu phía sau Fragment Header còn extension header ngoài ESP thì quy tắc tương thích SIIT ở trên vẫn áp dụng.

Protocol number được chép không đồng nghĩa giao thức chắc chắn hoạt động: RFC 7915 bắt buộc cập nhật checksum cho TCP, UDP và ICMP khi ánh xạ không checksum-neutral, còn hỗ trợ giao thức vận chuyển khác là tùy chọn. Một số giao thức có checksum không thể tính lại hoặc bảo vệ header IP, như IPsec AH, có thể thất bại sau translation.

Vì vậy firewall giữa hai mạng cần cho phép các ICMP error cần thiết, nhất là thông báo liên quan MTU. Chặn “toàn bộ ICMP” có thể làm mất phản hồi giúp sender điều chỉnh kích thước packet; lỗi thường chỉ xuất hiện khi truyền dữ liệu lớn, dù bắt tay TCP ban đầu vẫn thành công.

## 464XLAT và DS-Lite giải quyết bài toán khác nhau

**464XLAT** ghép hai translator: CLAT ở phía client dịch traffic IPv4 sang IPv6 theo kiểu stateless; PLAT ở mạng nhà cung cấp thực hiện NAT64 stateful sang IPv4. Nhờ lớp CLAT, ứng dụng chỉ tạo socket IPv4 hoặc dùng IPv4 literal vẫn có thể hoạt động trên mạng truy cập IPv6-only trong phạm vi kiến trúc hỗ trợ. 464XLAT nhắm tới kết nối client–server tới dịch vụ IPv4 công khai; bản thân kiến trúc không cung cấp đầy đủ kết nối IPv4 inbound hay mọi kiểu peer-to-peer. Với ứng dụng dùng DNS, DNS64 có thể tạo đường đi NAT64 trực tiếp và tránh dịch hai lần khi phù hợp.

**DS-Lite** không đổi header IPv4 thành IPv6 tại biên dịch như NAT64. B4 đóng gói nguyên packet IPv4 bên trong IPv6 để đi qua mạng IPv6 của nhà cung cấp tới AFTR; AFTR gỡ tunnel rồi thực hiện NAT IPv4 dùng chung. Hai cơ chế phục vụ những chỗ khác nhau: NAT64 nối một endpoint IPv6 với dịch vụ IPv4 bằng translation; DS-Lite chở traffic IPv4 qua hạ tầng IPv6 bằng encapsulation rồi NAT44 ở phía nhà mạng.

| Thiết kế | Ở phía client | Trong mạng nhà cung cấp | Cần phân biệt |
| --- | --- | --- | --- |
| NAT64 + DNS64 | Ứng dụng dùng tên; DNS64 tổng hợp AAAA. | NAT64 dịch IPv6 ↔ IPv4 và giữ state. | Không giúp mọi ứng dụng có sẵn IPv4 literal hoặc tự nhúng IPv4 vào payload. |
| 464XLAT | CLAT dịch IPv4 ↔ IPv6 cho ứng dụng IPv4. | PLAT/NAT64 dịch tiếp IPv6 ↔ IPv4. | Có hai chặng translation; không phải tunnel IPv4. |
| DS-Lite | Client tiếp tục gửi packet IPv4; B4 đóng gói. | AFTR kết thúc tunnel và làm NAT44. | Packet IP bên trong vẫn là IPv4 trong suốt tunnel IPv6. |

## DNSSEC và các trường hợp DNS64 không thể tự sửa

DNS64 tổng hợp một câu trả lời DNS mới từ dữ liệu authoritative. AAAA tổng hợp không phải bản ghi AAAA nguyên gốc được chủ miền ký. Vì DNSSEC nhằm phát hiện câu trả lời bị sửa, DNS64 và DNSSEC cần phối hợp rõ ràng: resolver DNS64 có thể xác thực dữ liệu gốc rồi tổng hợp theo thiết kế; nhưng một client tự xác thực câu trả lời DNSSEC không thể mặc nhiên coi AAAA tổng hợp là câu trả lời authoritative đã được ký. Mô hình DNS64-aware hoặc tổng hợp cục bộ ở client có thể xử lý tình huống đó.

DNS64 cũng không phải application proxy. Nếu ứng dụng chỉ có IPv4 literal và không dùng DNS để hỏi tên, DNS64 không có truy vấn `AAAA` để tổng hợp. Tương tự, một ứng dụng mã hóa địa chỉ IPv4 trong payload, tự dùng resolver riêng, hoặc không tương thích với NAT có thể cần cách chuyển đổi khác. 464XLAT giải quyết một phần trường hợp ứng dụng phát packet IPv4 ở client, nhưng không làm mọi giao thức IPv4 trở thành tương thích.

Khi client cần tìm `Pref64`, RFC 7050 mô tả cách truy vấn `AAAA` cho `ipv4only.arpa` và nhận diện các địa chỉ IPv4 được biết trước trong câu trả lời tổng hợp. Đây là cơ chế khám phá prefix theo DNS; nó không tự chứng minh NAT64 đang hoạt động hay dịch vụ đích có thể truy cập.

## Lần theo lỗi theo đúng từng lớp

1. Hỏi đúng resolver mà client đang sử dụng: so sánh `A` và `AAAA` của cùng tên. Nếu không có AAAA thật, xác nhận DNS64 có tổng hợp AAAA từ A hay không.
2. Giải ngược địa chỉ tổng hợp theo đúng `Pref64` và độ dài prefix. Đừng mặc định mọi deployment đều dùng `/96`.
3. Kiểm tra route của host tới địa chỉ tổng hợp và xác nhận route đưa tới NAT64 có prefix đó. DNS64 và translator phải cùng hiểu prefix.
4. Bắt packet ở cả phía IPv6 và IPv4 của translator. Nếu thấy SYN IPv6 đi vào nhưng không có packet IPv4 đi ra, kiểm tra route/prefix, policy, state capacity và protocol được hỗ trợ.
5. Nếu packet IPv4 tới server nhưng phản hồi không về client, kiểm tra mapping/session, filtering, timeout và route hồi đáp.
6. Nếu handshake thành công nhưng truyền dữ liệu lớn bị treo, kiểm tra ICMPv4/ICMPv6 Packet Too Big, PMTUD và cách thiết bị xử lý fragment.
7. Nếu chỉ một ứng dụng lỗi, xác định ứng dụng dùng DNS hệ thống, resolver riêng, IPv4 literal, socket IPv4 hay payload có nhúng địa chỉ. Sau đó xem mạng có CLAT/464XLAT hay không.

Thấy DNS trả về AAAA tổng hợp mới xác nhận được phần khám phá tên. Nó không chứng minh packet đã tới translator, state đã được tạo, đường phản hồi tồn tại hay MTU phù hợp.

## Tự kiểm tra

**Tên chỉ có `A = 192.0.2.33`, DNS64 dùng `64:ff9b::/96`. IPv4 nhúng nằm ở 32 bit nào?** 32 bit cuối; địa chỉ tổng hợp là `64:ff9b::c000:221`. Đây là ví dụ tài liệu, không phải địa chỉ dịch vụ công khai.

**DNS64 đã tổng hợp AAAA, vậy NAT64 không cần state?** Không. AAAA chỉ giúp client chọn địa chỉ đích IPv6. NAT64 stateful cần binding/session để cấp endpoint IPv4 và ghép packet trả về.

**Client IPv6-only có thể nhận kết nối IPv4 mới chỉ vì DNS64 đã tạo AAAA không?** Thông thường không. Khi chưa có state, kết nối cần được phía IPv6 khởi tạo; truy cập ngược cần cơ chế như binding tĩnh hoặc một thiết kế khác.

**464XLAT giống DS-Lite vì cả hai đưa traffic qua IPv6?** Không. 464XLAT dịch packet ở client rồi dịch tiếp ở nhà cung cấp; DS-Lite giữ packet IPv4 bên trong tunnel IPv6 tới AFTR để NAT44.

**TCP bắt tay được nhưng file lớn cứ dừng giữa chừng: nên chỉ kiểm tra DNS?** Không. DNS có thể đã xong. Kiểm tra MTU, ICMP Packet Too Big, fragment và hai chiều packet qua translator.

## Đọc tiếp

Đọc [IPv6: địa chỉ, scope và tự cấu hình](/vi/notes/network/ipv6-addressing-autoconfiguration/) để hiểu địa chỉ và route phía host; đọc [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/) để phân biệt translation với policy lọc; đọc [NAT traversal: STUN kiểm tra, ICE chọn đường, TURN chuyển tiếp](/vi/notes/network/nat-traversal-stun-turn-ice/) để so sánh NAT64 với cách các peer tìm đường qua NAT.

## Tài liệu chuẩn

- [RFC 6052 — cách mã hóa địa chỉ IPv4 trong IPv6](https://www.rfc-editor.org/rfc/rfc6052.html)
- [RFC 6147 — DNS64](https://www.rfc-editor.org/rfc/rfc6147.html), [RFC 6146 — NAT64 stateful](https://www.rfc-editor.org/rfc/rfc6146.html)
- [RFC 7915 — dịch header IP/ICMP không trạng thái](https://www.rfc-editor.org/rfc/rfc7915.html), [RFC 1191 — Path MTU Discovery cho IPv4](https://www.rfc-editor.org/rfc/rfc1191.html)
- [RFC 7112 — toàn vẹn header chain trong fragment IPv6](https://www.rfc-editor.org/rfc/rfc7112.html), [RFC 8200 §4.5 — xử lý và ráp lại fragment IPv6](https://www.rfc-editor.org/rfc/rfc8200.html#section-4.5), [RFC 6946 — xử lý atomic fragment](https://www.rfc-editor.org/rfc/rfc6946.html)
- [RFC 7050 — khám phá prefix dịch qua `ipv4only.arpa`](https://www.rfc-editor.org/rfc/rfc7050.html)
- [RFC 6877 — 464XLAT](https://www.rfc-editor.org/rfc/rfc6877.html), [RFC 6333 — DS-Lite](https://www.rfc-editor.org/rfc/rfc6333.html)

---
title: "IPv6 extension header: packet đi qua các lớp xử lý"
category: "Network"
tags: ["network", "ipv6", "extension header", "fragmentation"]
description: "Lần chuỗi Next Header, phân biệt packet được xử lý ở đâu và hiểu fragmentation trong IPv6."
updated: 2026-10-29
sources:
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "Transmission and Processing of IPv6 Extension Headers (RFC 7045)"
    url: "https://www.rfc-editor.org/rfc/rfc7045.html"
  - title: "Operational Security Considerations for IPv6 Networks (RFC 9099)"
    url: "https://www.rfc-editor.org/rfc/rfc9099.html"
  - title: "IPv6 Segment Routing Header (RFC 8754)"
    url: "https://www.rfc-editor.org/rfc/rfc8754.html"
  - title: "Deprecation of Type 0 Routing Headers in IPv6 (RFC 5095)"
    url: "https://www.rfc-editor.org/rfc/rfc5095.html"
  - title: "IPv6 Extension Header Chain Requirements (RFC 7112)"
    url: "https://www.rfc-editor.org/rfc/rfc7112.html"
  - title: "Handling of Overlapping IPv6 Fragments (RFC 5722)"
    url: "https://www.rfc-editor.org/rfc/rfc5722.html"
  - title: "Neighbor Discovery for IPv6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
translationKey: "network/ipv6-extension-headers-and-nd"
---

IPv6 base header luôn dài 40 byte. Khi packet cần thông tin bổ sung, các **extension header** được nối phía sau base header. Trường `Next Header` trong mỗi header cho biết header tiếp theo là gì; muốn biết transport nằm ở đâu, phải lần hết chuỗi thay vì giả định TCP/UDP đứng ngay sau IPv6.

Ví dụ, chuỗi `IPv6 (Next Header = Destination Options) → Destination Options (Next Header = UDP) → UDP` cho biết UDP nằm sau một extension header. `Payload Length` của IPv6 tính cả extension header và phần payload, nhưng không tính 40 byte base header. Giá trị `59` trong `Next Header` biểu thị không có header tiếp theo.

## Những extension header cần nhận ra

| Header | Vai trò | Nơi xử lý chính |
| --- | --- | --- |
| Hop-by-Hop Options | Mang option có thể được xử lý trên đường đi | Chỉ xuất hiện ngay sau base header; router chỉ xử lý khi được cấu hình, nên không giả định mọi router đều đọc option. |
| Destination Options | Mang option cho một hoặc nhiều đích được chỉ định | Node đích tương ứng xử lý; có thể xuất hiện ở vị trí khác nhau tùy chuỗi. |
| Routing | Mô tả xử lý đường đi trong cơ chế routing được hỗ trợ | Node tham gia cơ chế routing xử lý; không cho ứng dụng tùy ý điều khiển Internet. |
| Fragment | Chia packet ở nguồn để vừa PMTU và lắp lại tại đích | Nguồn tạo; đích reassemble; router trung gian không fragment. |
| AH / ESP | Cung cấp chức năng thuộc IPsec | Endpoint theo cấu hình bảo mật xử lý; header tự nó không chứng minh chính sách đã bật. |

RFC 8200 khuyến nghị thứ tự khi nguồn tạo packet có nhiều extension header: base IPv6, Hop-by-Hop Options, Destination Options trước Routing, Routing, Fragment, AH, ESP, Destination Options cuối cùng, rồi upper-layer header. Theo thứ tự này, Destination Options xuất hiện tối đa hai lần: một lần cho các đích trung gian trong Routing header và một lần cho đích cuối. Đây là thứ tự khuyến nghị cho nguồn, không phải lý do để parser đoán packet thực tế luôn theo thứ tự ấy. Packet capture/debugger cần đọc chuỗi thật theo `Next Header`.

## Cách IPv6 option xử lý loại chưa biết

Hop-by-Hop Options và Destination Options chứa các mục dạng **type–length–value (TLV)**: byte đầu xác định loại option, byte kế tiếp cho biết độ dài dữ liệu, rồi đến phần dữ liệu. Các option được xử lý theo đúng thứ tự xuất hiện. Vì implementation có thể gặp một option mới mà nó chưa hiểu, hai bit cao nhất của `Option Type` quy định hành động:

| Hai bit cao | Hành động khi node không nhận ra option |
| --- | --- |
| `00` | Bỏ qua option đó rồi tiếp tục đọc header. |
| `01` | Loại packet. |
| `10` | Loại packet và gửi ICMPv6 Parameter Problem về nguồn, kể cả khi địa chỉ đích là multicast. |
| `11` | Loại packet; chỉ gửi ICMPv6 Parameter Problem nếu địa chỉ đích không phải multicast. |

Bit thứ ba từ trái cho biết dữ liệu của option có thể bị thay đổi trên đường đi hay không; thông tin này liên quan tới việc kiểm tra AH. Các bit này là một phần của mã Option Type, không phải một cờ độc lập. Khi debug packet lạ, nhìn đúng byte đầu tiên sẽ cho biết node chưa hiểu option sẽ bỏ qua, loại packet hay báo lỗi.

## Extension header và đường truyền thực tế

Thiết kế IPv6 cho phép nhiều extension header, nhưng không có nghĩa mọi router, firewall, load balancer hoặc tunnel trên Internet đều xử lý mọi kiểu header giống nhau. Một số thiết bị chuyển tiếp bình thường, một số cần parse thêm, và một số policy chặn loại không được cấu hình. Vì vậy packet có extension header có thể gặp khác biệt liên thông hoặc xử lý chậm.

Ở firewall, policy nên xét đúng chuỗi header và loại traffic cần cho phép; chặn mù mọi packet có extension header có thể làm mất traffic hợp lệ, còn cho qua mọi header mà không giới hạn lại mở rộng bề mặt xử lý. Hop-by-Hop Options đặc biệt cần kiểm tra theo thiết bị và thiết kế mạng: chuẩn cho phép router xử lý nó khi được cấu hình rõ ràng, chứ không buộc mọi router phải parse option trên mọi packet. Tham khảo hướng dẫn vận hành IPv6 khi đặt policy, thay vì suy từ mỗi RFC base.

### Routing header hiện hành

Segment Routing over IPv6 (SRv6) dùng **Segment Routing Header (SRH)** để mang danh sách segment trong một miền mạng có cấu hình hỗ trợ. `Segments Left` cho biết còn bao nhiêu segment sẽ được xử lý; router/endpoint SR chuyển packet theo policy và segment list của miền đó. SRH là công cụ điều khiển đường đi trong hạ tầng được quản trị, không phải source route cho ứng dụng bên ngoài Internet.

### Chính sách firewall cần phân biệt loại Routing Header

IPv6 **Routing Header Type 0 (RH0)** đã bị deprecated. Với RH0, danh sách địa chỉ có thể lặp lại cùng router để packet chạy qua lại nhiều lần, khuếch đại lưu lượng trên đường giữa các mạng và tạo DoS. RFC 5095 yêu cầu node không tiếp tục thực hiện cơ chế RH0 cũ.

Từ đó không suy ra rằng mọi Routing Header đều phải bị chặn. Firewall chặn mù toàn bộ Routing Header có thể làm hỏng cơ chế hợp lệ như Mobile IPv6 Type 2 và cản trở các dạng routing header khác. Policy cần nhận biết loại header, chặn RH0 và đánh giá các loại khác theo cơ chế, peer và miền mạng thực sự cần dùng; chẳng hạn, SRH thuộc miền SRv6 có quản trị. Trong capture, giá trị `Next Header = 43` chỉ cho biết có Routing Header; cần đọc `Routing Type` và cách header đó được dùng trước khi kết luận packet có hợp lệ theo policy hay không. Xem [bài Mobile IPv6](/vi/notes/network/mobile-ip-home-and-care-of-address/) để theo dõi vai trò riêng của Type 2.

## Fragmentation: sender chia, đích lắp

Router IPv6 không chia packet đang forward. Nếu packet lớn hơn Path MTU, router gửi ICMPv6 Packet Too Big để sender giảm kích thước. Nếu protocol cần gửi datagram lớn hơn PMTU, **sender** thêm Fragment header; mỗi fragment có Identification chung, offset tính theo đơn vị 8 byte và cờ `M` báo còn fragment hay không. Fragment có thể tới sai thứ tự, nhưng đích chỉ chuyển datagram lên trên sau khi đủ dữ liệu để reassemble.

### Tính một ví dụ Fragment header

Giả sử MTU là `1.500` byte và không có extension header nào khác ngoài Fragment header. IPv6 base header chiếm `40` byte, Fragment header chiếm `8` byte, nên fragment còn tối đa `1.452` byte cho dữ liệu gốc. Mọi fragment trừ fragment cuối phải mang lượng dữ liệu chia hết cho `8`; vì thế ta lấy `1.448` byte, là bội số lớn nhất của `8` không vượt `1.452`.

Trong ví dụ của *TCP/IP Illustrated*, lệnh `ping` gửi `3.952` byte dữ liệu; cộng header ICMPv6 Echo `8` byte thành `3.960` byte IPv6 payload cần phân mảnh. Cộng thêm base header, packet gốc dài `4.000` byte. Hai fragment đầu mang `1.448` byte mỗi cái, fragment cuối mang `1.064` byte:

| Fragment | Byte trong phần dữ liệu gốc | `Fragment Offset` | Vị trí byte (`Offset × 8`) | IPv6 `Payload Length` | Tổng độ dài packet | `M` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | `0–1447` | `0` | `0` | `8 + 1448 = 1456` | `40 + 1456 = 1496` | `1` |
| 2 | `1448–2895` | `181` | `1448` | `1456` | `1496` | `1` |
| 3 | `2896–3959` | `362` | `2896` | `8 + 1064 = 1072` | `1112` | `0` |

Cả ba fragment giữ cùng Identification; `M=1` ở hai mảnh đầu báo còn mảnh sau, còn `M=0` đánh dấu mảnh cuối. `Payload Length` của mỗi fragment tính Fragment header và dữ liệu fragment nhưng không tính 40 byte IPv6 base header. Các tổng packet ở bảng chưa tính Ethernet header. Nếu có thêm extension header thuộc phần không phân mảnh, dữ liệu tối đa trong mỗi fragment sẽ nhỏ hơn ví dụ này.

Fragment header dài `8` byte: `Next Header` 8 bit, `Reserved` 8 bit, `Fragment Offset` 13 bit, `Res` 2 bit, cờ `M` 1 bit và `Identification` 32 bit. Ví dụ `Offset = 181` nghĩa là dữ liệu fragment bắt đầu ở byte `181 × 8 = 1.448` tính từ đầu phần dữ liệu được phân mảnh, không phải byte 181.

Fragment đầu tiên phải chứa toàn bộ chuỗi header tới hết upper-layer header để thiết bị nhận biết transport/protocol; overlap giữa IPv6 fragments không hợp lệ. Reassembly tốn buffer và một fragment mất có thể làm cả datagram không hoàn tất. Với traffic thông thường, ưu tiên PMTUD/PLPMTUD và packet size vừa đường đi hơn là phụ thuộc vào fragmentation. Xem [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/) và [IPv4 fragmentation](/vi/notes/network/ipv4-fragmentation-details/) để so sánh.

## Neighbor Discovery nằm ở đâu?

Neighbor Discovery chạy trên ICMPv6, tức chuỗi IPv6 có `Next Header = 58`; nó không phải một extension header. NS/NA phân giải neighbor, RS/RA khám phá router và quảng bá cấu hình, còn DAD kiểm tra địa chỉ trùng. Xem [ARP và IPv6 Neighbor Discovery](/vi/notes/network/arp-and-neighbor-discovery/) để theo dõi các message, cache và giới hạn bảo mật.

## Tóm tắt

- Base IPv6 header dài 40 byte; `Next Header` tạo chuỗi tới extension hoặc upper-layer header.
- Header chain thực tế phải được lần từ packet, không đoán transport nằm ngay sau base header.
- TLV option mang quy tắc riêng cho implementation chưa nhận ra loại option; hai bit đầu của Option Type quyết định bỏ qua, loại packet hay gửi ICMPv6.
- Router, firewall và middlebox có thể khác nhau về xử lý extension header; policy cần cụ thể và có chủ đích.
- SRH phục vụ điều khiển đường đi trong miền mạng hỗ trợ SRv6.
- IPv6 router không fragment; sender có thể tạo Fragment header và đích reassemble.
- ICMPv6 Neighbor Discovery không phải extension header; nó được chỉ định bằng Next Header 58.

## Tự kiểm tra

**IPv6 base header dài 40 byte, vậy TCP luôn bắt đầu ở byte 40?** Không. Có thể có một hoặc nhiều extension header trước TCP.

**Firewall thấy `Next Header = 60` có thể mặc định packet là UDP?** Không. Giá trị 60 là Destination Options; phải đọc trường Next Header bên trong header đó.

**Một node chưa nhận ra option có hai bit đầu `11` sẽ gửi Parameter Problem cho packet multicast không?** Không. Nó loại packet nhưng không gửi thông báo lỗi khi địa chỉ đích là multicast.

**Router IPv6 gặp MTU nhỏ thì fragment packet transit?** Không. Router gửi Packet Too Big; sender điều chỉnh size hoặc tạo fragment.

**Trong capture, `Fragment Offset = 181` và `M = 1` cho biết gì?** Fragment bắt đầu tại byte `181 × 8 = 1.448` của phần dữ liệu được phân mảnh; `M = 1` cho biết còn fragment sau.

**Neighbor Solicitation là extension header?** Không. NS là ICMPv6 message với IPv6 Next Header 58.

## Đọc tiếp

Xem [ICMPv6 và Neighbor Discovery](/vi/notes/network/arp-and-neighbor-discovery/) cho RS/RA/NS/NA; xem [IPsec](/vi/notes/network/ipsec-ike-esp-modes/) cho AH/ESP.

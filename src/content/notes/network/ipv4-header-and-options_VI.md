---
title: "Header IP: cách đọc IPv4 và IPv6"
category: "Network"
tags: ["network", "ip", "ipv4", "ipv6", "packet header"]
description: "Đọc các trường IP quan trọng, hiểu checksum, DSCP/ECN và nhận biết giới hạn của IPv4 options."
updated: 2026-10-28
sources:
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IPv6 Flow Label Specification (RFC 6437)"
    url: "https://www.rfc-editor.org/rfc/rfc6437.html"
  - title: "Definition of the Differentiated Services Field (RFC 2474)"
    url: "https://www.rfc-editor.org/rfc/rfc2474.html"
  - title: "Assured Forwarding PHB Group (RFC 2597)"
    url: "https://www.rfc-editor.org/rfc/rfc2597.html"
  - title: "An Expedited Forwarding PHB (RFC 3246)"
    url: "https://www.rfc-editor.org/rfc/rfc3246.html"
  - title: "Explicit Congestion Notification (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "Accurate ECN Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "Filtering of IPv4 Packets Containing IPv4 Options (RFC 7126)"
    url: "https://www.rfc-editor.org/rfc/rfc7126.html"
  - title: "IPv6 Jumbograms (RFC 2675)"
    url: "https://www.rfc-editor.org/rfc/rfc2675.html"
translationKey: "network/ipv4-header-and-options"
---

Khi một packet đi qua mạng, IP header cho router biết **packet thuộc phiên bản nào, phải chuyển về đâu và còn được phép đi qua bao nhiêu hop**. Header cũng mang thông tin về kích thước, cách phân loại traffic và khả năng chia packet. IPv4 và IPv6 cùng cung cấp dịch vụ datagram best-effort, nhưng hai header không cùng định dạng.

IPv4 có header cơ bản 20 byte và có thể dài tối đa 60 byte nếu có options. IPv6 có base header cố định 40 byte; phần mở rộng được đặt trong extension header riêng. Các số nhiều byte được truyền theo network byte order, tức byte có trọng số cao đi trước.

## Đọc header IPv4 theo câu hỏi

| Trường | Câu hỏi nó trả lời | Điều cần nhớ khi đọc capture |
| --- | --- | --- |
| Version, IHL | Đây là IPv4 không, header dài bao nhiêu? | IHL đếm theo đơn vị 4 byte; giá trị thường gặp là 5, tương ứng 20 byte. |
| DS field | Packet được đánh dấu cho cách phục vụ nào? | 6 bit DSCP là nhãn theo policy; 2 bit ECN mang trạng thái báo nghẽn. |
| Total Length | Toàn datagram IPv4 dài bao nhiêu? | Trường 16 bit tính cả IP header và payload, tối đa 65.535 byte; mỗi fragment có độ dài riêng. |
| Identification, Flags, Fragment Offset | Packet có thuộc một datagram bị chia mảnh không? | Offset tính theo khối 8 byte; chỉ cần diễn giải ID cùng các cờ và offset. |
| TTL | Packet còn được đi qua bao nhiêu router? | Router giảm TTL trước khi forward; về 0 thì loại packet và thường gửi ICMP Time Exceeded. |
| Protocol | Header nào nằm ngay sau IPv4? | Ví dụ TCP, UDP, ICMP hoặc một header IP được encapsulate; không phải port. |
| Header Checksum | Các bit của IPv4 header có sai lệch không? | Chỉ bảo vệ header; router phải cập nhật sau khi TTL đổi. |
| Source, Destination | Packet được gán cho địa chỉ nguồn và đích IP nào? | Địa chỉ thường giữ nguyên qua các router; NAT hoặc tunnel có thể làm thay đổi header ngoài. |

IPv6 giữ Version, Traffic Class, Flow Label, Payload Length, Next Header, Hop Limit và hai địa chỉ 128 bit trong base header. Header IPv6 không có IHL, Identification hay checksum. `Next Header` bắt đầu chuỗi extension header hoặc chỉ thẳng tới protocol kế tiếp; `Payload Length` tính phần sau base header, gồm cả extension header. Đây là trường 16 bit nên giá trị thông thường biểu diễn tối đa 65.535 byte. Một trường hợp chuyên biệt là jumbogram: `Payload Length` bằng 0, còn Jumbo Payload option trong Hop-by-Hop Options mang độ dài 32 bit lớn hơn 65.535 byte; packet này không được có Fragment header.

`Flow Label` dài 20 bit. Nguồn có thể gắn cùng một nhãn cho các packet thuộc cùng flow; thiết bị phân loại có thể dùng bộ ba `{Source Address, Destination Address, Flow Label}` để nhận diện flow mà không cần đọc sâu tới port transport. Mạng có thể dùng thông tin đó khi phân phối packet, nhưng router được phép bỏ qua nhãn. Giá trị 0 nghĩa là packet chưa được gắn nhãn; nó không nói rằng packet không thuộc flow, và cũng không cho phép mạng đảo thứ tự packet. Flow Label không đặt trước băng thông, không báo congestion và không phải cơ chế xác thực.

## IPv4 header checksum

Checksum IPv4 tính trên **toàn bộ header**, kể cả options nếu có; trường checksum được đặt bằng 0 trong lúc tính. Header được xem như dãy từ 16-bit: cộng theo one's-complement, đưa carry vòng về bit thấp, rồi đảo các bit của tổng để tạo checksum. Ví dụ hai word `0x1234 + 0x5678 = 0x68AC`; đảo bit được `0x9753`. Header thật có nhiều word hơn nhưng phép tính áp dụng giống vậy.

Khi nhận, thiết bị cộng cả checksum đã truyền vào. Header không lỗi cho kết quả `0xFFFF` trước khi đảo, tương đương checksum kiểm tra bằng 0. Đây là phép phát hiện một số lỗi bit, không phải chữ ký hay mã xác thực. Nó không bảo vệ payload và không chứng minh địa chỉ nguồn là thật. Router đổi TTL nên phải cập nhật checksum IPv4 ở mỗi lần forward.

IPv6 bỏ checksum ở base header để router không phải tính lại trường này tại từng hop. Điều đó không có nghĩa payload không cần kiểm tra: TCP, UDP, ICMPv6 và các cơ chế bảo vệ ở tầng cao hơn có phạm vi checksum hoặc integrity riêng. Khi bắt gói ngay trên máy gửi, checksum hiển thị sai đôi khi chỉ là do NIC chưa chạy checksum offload tại thời điểm capture.

## DSCP và ECN: hai ý khác nhau trong cùng một byte

Byte DS field có 6 bit **DSCP** và 2 bit **ECN**. DSCP giúp classifier trong mạng chọn **per-hop behavior (PHB)**, tức cách một router phục vụ packet ở chính hop đó. CS0 là PHB mặc định. Với Assured Forwarding, `AFxy` dùng `x` để chọn một trong bốn lớp, còn `y` là drop precedence: `AF31` và `AF33` cùng lớp 3, nhưng khi lớp bị nghẽn, packet `AF33` có mức bị loại cao hơn `AF31`. Mức bảo đảm thực tế còn phụ thuộc tài nguyên cấp cho lớp, tải đang đến và policy điều chỉnh traffic ở biên mạng. Expedited Forwarding (EF) là khối xây dựng cho dịch vụ có độ trễ, jitter và mất packet thấp; mạng phải cấu hình tốc độ phục vụ và kiểm soát tải để tránh hàng EF tự nghẽn. Các codepoint không tự tạo hàng đợi hay năng lực phục vụ tương ứng. DSCP không tự cấp băng thông, độ trễ hay quyền ưu tiên đầu-cuối: từng mạng có thể xếp hàng, remark hoặc bỏ qua nhãn.

ECN cho phép một router báo nghẽn bằng cách đánh dấu thay vì chỉ loại packet, nếu transport và đường đi hỗ trợ. Hai bit có bốn giá trị: `00` là Not-ECT; `01` là ECT(1); `10` là ECT(0); `11` là CE (Congestion Experienced). Router có thể đổi ECT thành CE khi gặp nghẽn. Transport nhận dấu hiệu rồi phản hồi theo cơ chế congestion control của nó.

Ví dụ, giả sử packet dùng DSCP CS0 (`000000`) và được đánh dấu ECT(0) (`10`). Hai nhóm bit ghép thành `00000010`. Nếu router ECN-capable gặp nghẽn, nó đổi hai bit cuối thành CE, nên byte thành `00000011`; sáu bit DSCP vẫn là CS0. Bên nhận chuyển dấu hiệu congestion tới transport để transport phản hồi. Với TCP, cách phản hồi và loại feedback phụ thuộc phiên bản ECN được thương lượng; AccECN là cơ chế feedback riêng, không chỉ là việc bật hai bit trong IP header.

## IPv4 options trong thực tế

Options làm header dài hơn, nên tăng chi phí xử lý và có thể không đi qua mọi router/firewall giống packet thường. Vì vậy ứng dụng thông thường không nên phụ thuộc vào options để ghi tuyến hoặc đo đường đi. Router Alert vẫn có mục đích cho một số protocol cần router tham gia xử lý; chỉ bật khi thiết kế mạng và các thiết bị trên đường hỗ trợ rõ ràng. Firewall nên có policy cụ thể cho loại option, thay vì giả định packet có options luôn an toàn hoặc chặn tất cả mà không kiểm tra ảnh hưởng.

## Tóm tắt

- IPv4 header tối thiểu 20 byte; IPv6 base header cố định 40 byte.
- TTL/Hop Limit giới hạn số hop; Protocol/Next Header dẫn tới header kế tiếp.
- DSCP là nhãn xử lý theo policy; ECN là tín hiệu congestion theo cơ chế transport.
- IPv4 checksum chỉ bao phủ header và được cập nhật khi router giảm TTL.
- IPv6 không có base-header checksum; các tầng khác chịu trách nhiệm kiểm tra dữ liệu theo phạm vi của chúng. `Flow Label` nhận diện flow, còn `Payload Length` đếm phần sau base header.
- IPv4 options hiếm khi phù hợp với ứng dụng thông thường và có thể gặp giới hạn trên đường đi.

## Tự kiểm tra

**IPv4 Protocol chứa số port TCP?** Không. Nó chỉ loại header tiếp theo; port nằm trong TCP/UDP header.

**IPv4 header checksum có thể phát hiện mọi lỗi hoặc xác thực nguồn không?** Không. Đây là checksum phát hiện lỗi đơn giản, không phải cơ chế xác thực.

**DSCP cao có bảo đảm packet luôn được ưu tiên?** Không. Nhãn chỉ có ý nghĩa trong policy mà thiết bị trên đường thực sự áp dụng.

**Một packet đổi DS field từ `00000010` sang `00000011` thì phần nào đổi?** Hai bit ECN cuối đổi từ ECT(0) sang CE; sáu bit DSCP vẫn là CS0. CE báo đã gặp congestion, không cho biết packet đã bị drop.

**Trong lớp AF3 đang nghẽn, `AF31` và `AF33` có khác nhau không?** Cùng lớp forwarding, nhưng `AF33` có drop precedence cao hơn nên có khả năng bị loại trước `AF31`. Đây là mức ưu tiên tương đối khi nghẽn, không phải lời hứa một packet cụ thể sẽ bị drop.

**IPv6 Flow Label bằng 0 có nghĩa packet không thuộc flow nào hoặc mạng có thể đảo thứ tự nó?** Không. Nó chỉ có nghĩa nguồn không gắn Flow Label; quy tắc giữ thứ tự packet không phụ thuộc nhãn có bằng 0 hay không.

**ECN `CE` có nghĩa packet đã bị drop?** Không. `CE` là dấu hiệu congestion được ghi vào IP header; transport có thể nhận dấu hiệu và giảm tải.

## Đọc tiếp

IPv6 đưa phần mở rộng ra khỏi base header; xem [extension header và Neighbor Discovery](/vi/notes/network/ipv6-extension-headers-and-nd/).

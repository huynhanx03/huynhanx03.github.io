---
title: "IPv6: địa chỉ, scope và tự cấu hình"
category: "Network"
tags: ["network", "ipv6", "slaac", "addressing"]
description: "Đọc địa chỉ IPv6, phân biệt link-local/global/multicast và hiểu SLAAC cùng DHCPv6."
updated: 2026-10-28
sources:
  - title: "A Recommendation for IPv6 Text Representation (RFC 5952)"
    url: "https://www.rfc-editor.org/rfc/rfc5952.html"
  - title: "IP Version 6 Addressing Architecture (RFC 4291)"
    url: "https://www.rfc-editor.org/rfc/rfc4291.html"
  - title: "Uniform Resource Identifier (URI): Generic Syntax (RFC 3986)"
    url: "https://www.rfc-editor.org/rfc/rfc3986.html"
  - title: "Unique Local IPv6 Unicast Addresses (RFC 4193)"
    url: "https://www.rfc-editor.org/rfc/rfc4193.html"
  - title: "Semantics of the IPv6 Interface Identifier (RFC 7217)"
    url: "https://www.rfc-editor.org/rfc/rfc7217.html"
  - title: "Temporary Address Extensions for Stateless Address Autoconfiguration in IPv6 (RFC 8981)"
    url: "https://www.rfc-editor.org/rfc/rfc8981.html"
  - title: "Default Address Selection for IPv6 (RFC 6724)"
    url: "https://www.rfc-editor.org/rfc/rfc6724.html"
  - title: "Happy Eyeballs Version 2 (RFC 8305)"
    url: "https://www.rfc-editor.org/rfc/rfc8305.html"
translationKey: "network/ipv6-addressing-autoconfiguration"
---

IPv6 dùng địa chỉ 128 bit, chia thành tám nhóm 16 bit gọi là hextet. Prefix CIDR ghi số bit đầu được dùng làm prefix, chẳng hạn `/64`. Địa chỉ có thể có nhiều cách viết tương đương, nên khi hiển thị cần một quy ước nhất quán.

## Viết cùng một địa chỉ theo một dạng nhất quán

Quy tắc viết khuyến nghị trong RFC 5952 làm địa chỉ dễ đọc và dễ so sánh:

1. Bỏ các số `0` ở đầu mỗi hextet; nếu cả nhóm bằng 0 thì viết `0`.
2. Dùng chữ thường cho ký tự hex.
3. Dùng `::` để thay chuỗi hextet 0 dài nhất. Nếu có nhiều chuỗi cùng độ dài, chọn chuỗi bên trái. Không dùng `::` để thay chỉ một hextet 0.
4. Chỉ dùng `::` một lần trong một địa chỉ, vì nếu dùng nhiều lần thì không biết mỗi chỗ đại diện cho bao nhiêu nhóm 0.

Ví dụ, hai địa chỉ dưới đây cùng biểu diễn một giá trị:

```text
2001:0DB8:0000:0000:0001:0000:0000:0012
2001:db8::1:0:0:12
```

Có hai chuỗi 0 dài bằng nhau; dạng rút gọn chọn chuỗi đầu tiên. Một địa chỉ có một hextet 0 đơn lẻ như `2001:db8:0:1:2:3:4:5` giữ nguyên nhóm `0` đó. Các dạng hợp lệ khác vẫn phải được parser chấp nhận; quy tắc canonical giúp tạo output thống nhất, không làm thay đổi giá trị 128 bit.

Khi IPv6 literal có port trong URI, đặt địa chỉ trong ngoặc vuông để dấu `:` của địa chỉ không bị nhầm với dấu phân cách port: `https://[2001:db8::1]:8443/`.

IPv4-mapped IPv6 address như `::ffff:192.0.2.1` biểu diễn một IPv4 address theo prefix đã quy ước và thường xuất hiện ở ranh giới API/socket. Khi gặp dạng này, hãy xác định ứng dụng đang dùng IPv4 hay IPv6 ở lớp mạng thay vì chỉ nhìn chuỗi địa chỉ.

## Các loại địa chỉ thường gặp

- **Global unicast:** có thể được định tuyến toàn cầu theo policy.
- **Link-local (`fe80::/10`):** chỉ có ý nghĩa trên link và thường tự xuất hiện trên interface IPv6.
- **Unique local (`fc00::/7`):** dùng nội bộ theo phạm vi; phần `fd00::/8` thường được tạo tự động bởi tổ chức, còn `fc00::/8` được dành cho cơ chế cấp phát khác trong tương lai.
- **Multicast (`ff00::/8`):** gửi tới nhóm; IPv6 không dùng broadcast như IPv4.
- **Loopback (`::1`):** host tự giao tiếp.

Một interface có thể có nhiều địa chỉ cùng lúc, có scope và thời hạn khác nhau. Địa chỉ tạm thời/privacy address có thể thay đổi theo policy hệ điều hành.

Các nhãn special-purpose không tự bảo đảm địa chỉ có thể được định tuyến ở mọi nơi. Router, firewall và policy của từng mạng quyết định reachability; registry IANA phù hợp ghi thuộc tính của các prefix đã đăng ký.

Interface Identifier (IID) là phần cuối của một số IPv6 unicast address, nhưng hiện nay không cần suy IID từ MAC. Một host có thể tạo stable opaque IID riêng cho prefix để hạn chế liên kết thiết bị giữa các mạng; RFC 7217 mô tả cách tạo địa chỉ ổn định theo prefix. Privacy extensions theo RFC 8981 tạo temporary address để giảm khả năng theo dõi qua các kết nối lâu dài. Vì vậy một interface có thể đồng thời giữ địa chỉ ổn định dùng cho kết nối đến và địa chỉ tạm thời dùng làm source cho kết nối đi; lifetime và chọn source phụ thuộc OS policy.

## Router Advertisement: router, prefix và các option

Host có thể gửi Router Solicitation để yêu cầu router trả Router Advertisement (RA), hoặc chờ RA định kỳ. RA quảng bá router lifetime (host có thể dùng router làm default next hop trong bao lâu), prefix và các tham số của link. Router lifetime bằng 0 có nghĩa router đó không được dùng làm default router; nó không tự vô hiệu các option prefix khác trong cùng RA.

Trong Prefix Information option, cờ **L** cho biết prefix có thể dùng cho on-link determination; cờ **A** cho biết prefix có thể dùng để tự cấu hình địa chỉ bằng SLAAC. Hai vai trò này độc lập. Valid lifetime giới hạn thời gian prefix/address còn hợp lệ; preferred lifetime ngắn hơn có thể khiến địa chỉ chuyển sang deprecated trước khi hết hạn hoàn toàn. Host không nên giả định “cùng prefix” đồng nghĩa on-link nếu không có thông tin xác nhận.

RA có thể mang MTU, route information, recursive DNS server (RDNSS) và DNS search list (DNSSL) nếu router/client hỗ trợ. Vì vậy khi IPv6 có địa chỉ nhưng không phân giải tên hoặc chọn route sai, hãy kiểm tra nội dung RA thật trong capture và policy của host, không chỉ nhìn cờ M/O. DHCPv6 có thể cấp thêm thông tin hoặc địa chỉ theo policy; default router thông thường vẫn được khám phá qua RA.

RS/RA là ICMPv6 Neighbor Discovery. ND message dùng Hop Limit 255 và receiver kiểm tra để giới hạn thông điệp vào link; đây không phải authentication. Rogue RA trong cùng LAN có thể quảng bá router/prefix/DNS giả, nên mạng doanh nghiệp có thể cần RA Guard hoặc biện pháp kiểm soát tương ứng trên switch và theo dõi router được phép.

IPv6 Neighbor Discovery dùng ICMPv6; chặn toàn bộ ICMPv6 thường làm hỏng chức năng nền tảng. Host cần biết prefix on-link, router và neighbor mapping để gửi packet.

## Dual stack và chuyển đổi

Dual stack chạy IPv4 và IPv6 song song. Client có thể nhận cả A và AAAA; cách xếp thứ tự địa chỉ và thử kết nối phụ thuộc policy host/app. Một ứng dụng “có IPv6 address” chưa chứng minh path IPv6 tới dịch vụ hoạt động.

NAT64/DNS64 và tunnel hỗ trợ một số kịch bản chuyển đổi nhưng tạo thêm phụ thuộc và giới hạn. Ưu tiên triển khai native dual-stack khi có thể, sau đó test DNS, firewall, MTU và telemetry của cả hai họ. Bài [NAT64 và DNS64: nối IPv6 với dịch vụ IPv4](/vi/notes/network/nat64-dns64-translation/) theo đường đi từ câu trả lời DNS tổng hợp đến packet dịch ở translator.

## Host chọn địa chỉ nguồn và đích như thế nào?

Một interface IPv6 thường đồng thời có link-local, stable, temporary hoặc deprecated addresses. Khi ứng dụng không chỉ định địa chỉ nguồn, host phải chọn một địa chỉ tương thích với đích và route. RFC 6724 mô tả quy tắc mặc định: tránh địa chỉ không dùng được, ưu tiên scope phù hợp, địa chỉ chưa deprecated, interface/route thích hợp, policy label tương thích và prefix chung dài hơn. Quy tắc mặc định cũng ưu tiên temporary source address trong trường hợp phù hợp; policy của quản trị viên hoặc ứng dụng có thể thay đổi thứ tự. Privacy setting vì vậy ảnh hưởng việc chọn stable hay temporary source.

Đích cũng có thể có nhiều địa chỉ IPv6 hoặc cả IPv4 và IPv6. Host sắp thứ tự địa chỉ theo khả năng kết nối, scope và policy; ứng dụng có thể thử các kết nối cách nhau một khoảng ngắn để một đường hỏng không làm người dùng chờ quá lâu. **Happy Eyeballs v2** là một chuẩn cho cách tổ chức thử nhiều address family, nhưng không thay route lookup, source selection hay PMTUD.

Khi debug, xem cả địa chỉ ứng viên, route và source thực tế. Trên Linux, `ip -6 addr show dev eth0` liệt kê địa chỉ/interface; `ip -6 route get 2001:db8::20` hỏi kernel route và source nó sẽ chọn. Nếu name có cả A và AAAA, so sánh IPv4/IPv6 path riêng thay vì chỉ xác nhận DNS trả lời.

## Tóm tắt

- IPv6 address 128 bit; interface có thể giữ nhiều địa chỉ.
- Link-local, global, unique-local, multicast và loopback có scope khác.
- SLAAC dùng prefix từ RA; DHCPv6 tham gia theo cấu hình.
- Trong RA, cờ L nói prefix có thể dùng cho on-link; cờ A nói prefix có thể dùng cho SLAAC.
- RA có thể cung cấp default router, MTU, route và DNS option; từng lifetime áp dụng cho trường riêng.
- ND dựa trên ICMPv6; firewall cần cho phép thông điệp cần thiết.
- Dual stack cần kiểm tra cả DNS và end-to-end path IPv4/IPv6.
- Source address được chọn theo scope, lifetime, route và policy; nhiều address có thể cùng tồn tại trên một interface.
- Destination selection quyết định thứ tự thử address; Happy Eyeballs có thể giảm chờ nhưng không sửa route/MTU lỗi.

## Tự kiểm tra

**IPv6 bỏ broadcast nhưng không có multicast?** Ngược lại; multicast là cơ chế quan trọng.

**Mọi subnet IPv6 luôn phải `/64`?** `/64` rất phổ biến cho LAN/SLAAC, nhưng có ngoại lệ theo loại link.

**RA quảng bá được nghĩa internet IPv6 hoạt động?** Không; route, firewall, DNS và upstream còn phải đúng.

## Đọc tiếp

DHCPv4/DHCPv6 cùng SLAAC tự cấu hình các phần khác nhau; kế tiếp là lease và lifecycle địa chỉ.

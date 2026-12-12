---
title: "PPPoE: tìm access concentrator và mở phiên PPP"
category: "Network"
tags: ["network", "pppoe", "ppp", "ethernet"]
description: "Theo gói PPPoE từ discovery đến PPP, phân biệt xác thực với kết nối IP và tính đúng giới hạn MTU."
updated: 2026-10-28
translationKey: "network/pppoe-discovery-and-session"
---

Một đường Ethernet có thể nối thiết bị tới nhà cung cấp mà chưa nói người dùng nào đang mở phiên dịch vụ. **PPPoE** tạo một phiên PPP giữa thiết bị khách hàng và access concentrator (AC) của nhà mạng. Nhờ phiên đó, dịch vụ có thể chạy các bước PPP như thương lượng link, xác thực thuê bao và cấu hình IP.

Ví dụ thường gặp là router gia đình mở phiên PPPoE qua modem/ONT đang bridge. Modem/ONT chuyển frame; router khách hàng mới là PPP endpoint. Thiết bị chỉ có carrier/link Ethernet không đồng nghĩa PPPoE session đã mở, và session mở cũng chưa chứng minh IP đã được cấu hình.

## Discovery tìm đúng access concentrator

Giả sử router yêu cầu service `internet`. Giai đoạn discovery chọn một AC và tạo Session ID:

| Thông điệp | Đường đi | Ý nghĩa |
| --- | --- | --- |
| **PADI** | Client broadcast | Hỏi AC nào cung cấp service phù hợp. |
| **PADO** | Một hay nhiều AC trả lời unicast | Mỗi AC nêu tên và service có thể nhận. |
| **PADR** | Client gửi unicast tới AC đã chọn | Yêu cầu AC mở phiên cho service đó. |
| **PADS** | AC trả unicast | Chấp nhận yêu cầu và cấp Session ID; nếu service không được hỗ trợ, response mang lỗi và Session ID bằng 0. |

PADI/PADO/PADR/PADS là message discovery, dùng EtherType `0x8863`. Tag dạng type-length-value có thể mang Service-Name và AC-Name. Client có thể gửi Host-Uniq để tự ghép phản hồi với yêu cầu của mình; AC có thể dùng AC-Cookie nhằm giảm một số kiểu lạm dụng tài nguyên discovery. Đây là metadata/biện pháp giới hạn abuse, không phải xác thực thuê bao.

Sau PADS, phiên được nhận diện bởi Session ID cùng địa chỉ Ethernet hai phía. Session traffic dùng EtherType `0x8864`, Ethernet unicast và payload chứa frame PPP. Session ID ổn định trong phiên đó; không dùng lại nó để suy ra đã có IP.

## PPP mới thương lượng link và cấu hình IP

Sau discovery, hai đầu chạy PPP bên trong session:

1. **LCP** thương lượng các tham số link PPP.
2. Nếu dịch vụ yêu cầu, hai đầu thực hiện xác thực thuê bao theo policy nhà mạng.
3. **IPCP** thương lượng cấu hình IPv4; **IPv6CP** cấu hình tham số PPP cần cho IPv6. Địa chỉ IPv6 toàn cục thường còn phụ thuộc prefix/RA hoặc cơ chế nhà cung cấp sử dụng.
4. Router cài route và DNS theo cấu hình nhận được, rồi mới chuyển tiếp lưu lượng của các thiết bị LAN.

Nếu PADI không nhận PADO, chưa tới bước xác thực PPP: kiểm tra bridge, VLAN/service tag, AC và đường Ethernet. Nếu đã có PADS nhưng IPCP/IPv6CP không mở, xem log LCP, authentication và network control protocol. Nếu đã có IP mà web không chạy, tiếp tục kiểm tra route, DNS, MTU và ICMP thay vì lặp lại discovery.

Phiên có thể kết thúc bằng **PADT** từ một trong hai phía hoặc do PPP/LCP/link nền bị ngắt. Khi PADT đã kết thúc session, các frame PPP tiếp theo không được gửi dưới Session ID cũ; muốn kết nối lại phải tạo session mới.

## MTU 1492 đến từ đâu?

Ethernet thông thường cho phép payload tối đa 1500 byte. Trong PPPoE, payload đó còn cần 6 byte header PPPoE và 2 byte PPP Protocol ID. Do đó, với đường Ethernet MTU 1500:

```text
1500 byte Ethernet payload - 6 byte PPPoE header - 2 byte PPP Protocol ID
= 1492 byte tối đa cho PPP/IP packet
```

Vì vậy PPPoE thường thương lượng MRU/MTU tối đa 1492. Nếu một đầu nghĩ MTU là 1500 còn đoạn PPPoE chỉ hỗ trợ 1492, gói nhỏ vẫn có thể chạy trong khi gói lớn bị phân mảnh, bị loại hoặc làm lộ lỗi PMTUD. Kiểm tra ping nhỏ nhưng không kiểm tra packet lớn sẽ bỏ sót vấn đề này.

RFC 4638 định nghĩa tag `PPP-Max-Payload` để hai đầu báo khả năng nhận payload lớn hơn 1492 trong discovery; chúng vẫn phải thương lượng MRU và toàn bộ Ethernet path phải chịu được frame lớn hơn. Đây là khả năng có điều kiện, không phải mặc định của mọi modem, switch, ISP hay tunnel. Nếu path không đồng nhất, 1492 vẫn là giới hạn an toàn theo PPPoE cơ bản.

## Kết nối không có nghĩa là mã hóa

PPPoE đóng gói PPP qua Ethernet; bản thân nó không mã hóa lưu lượng. Xác thực PPP có thể cho nhà cung cấp biết thuê bao nào đang mở phiên, nhưng không tự tạo tính bí mật cho các packet IP sau đó. Cần dựa vào bảo vệ ở tầng ứng dụng như TLS hoặc cơ chế bảo mật mạng thích hợp; không được suy từ “PPPoE login thành công” ra “đường truyền đã được mã hóa”.

## Tự kiểm tra

**Router gửi PADI nhưng không nhận PADO. Nên tìm lỗi ở PPP authentication hay discovery?** Discovery. Kiểm tra broadcast có qua bridge/VLAN không, service name có đúng không, và AC có trả lời trên segment đó không. Authentication chưa bắt đầu.

**Router nhận PADS và Session ID nhưng chưa có default route. PPPoE có bị lỗi không?** Discovery đã thành công, nhưng chưa đủ kết luận PPP/IP đã sẵn sàng. Kiểm tra LCP, authentication, IPCP/IPv6CP, rồi xem route được cài chưa.

**Đường PPPoE cơ bản mang Ethernet payload 1500 byte. IP MTU tối đa là bao nhiêu, và khi nào có thể cao hơn?** 1492 byte vì 6 byte PPPoE cộng 2 byte PPP Protocol ID. Cao hơn chỉ khi client, server và mọi đoạn Ethernet liên quan hỗ trợ thương lượng mở rộng như PPP-Max-Payload.

## Nguồn chuẩn

[RFC 2516: PPP over Ethernet](https://www.rfc-editor.org/rfc/rfc2516.html) mô tả discovery/session và giới hạn 1492; [RFC 4638: PPPoE MRU lớn hơn 1492](https://www.rfc-editor.org/rfc/rfc4638.html) mô tả khả năng mở rộng có điều kiện.

## Đọc tiếp

Trong session, [LCP, xác thực và NCP](/vi/notes/network/ppp-link-negotiation-and-encapsulation/) quyết định link PPP đã thương lượng được gì và IP được cấu hình ra sao.

---
title: "TCP/IP: các tầng và quá trình đóng gói dữ liệu"
category: "Network"
tags: ["network", "tcp/ip", "encapsulation", "protocol"]
description: "Theo byte từ ứng dụng qua transport, IP và link layer để hiểu mỗi tầng giải quyết bài toán nào."
updated: 2026-10-29
translationKey: "network/tcpip-layers-and-encapsulation"
---

Khi trình duyệt gửi một request, dữ liệu không đi thẳng từ hàm ứng dụng ra dây mạng. Mỗi tầng thêm thông tin điều khiển để tầng dưới biết giao dữ liệu cho ai và xử lý thế nào. Ở máy nhận, các header được đọc ngược lại để chuyển payload lên đúng ứng dụng. Đây là mô hình trách nhiệm: nó giải thích hợp đồng giữa các phần, không khẳng định mọi tầng luôn là một module hay một thiết bị riêng.

## Bốn tầng TCP/IP để suy nghĩ

| Tầng | Câu hỏi chính | PDU thường gặp | Ví dụ |
| --- | --- | --- | --- |
| Application | Dữ liệu có ý nghĩa gì? | Message/record do ứng dụng định nghĩa | HTTP, DNS, SSH |
| Transport | Dữ liệu thuộc endpoint nào, có semantics gì? | TCP segment; UDP datagram | TCP, UDP |
| Internet | Packet đi tới địa chỉ mạng nào? | IP packet/datagram | IPv4, IPv6; ICMP hỗ trợ IP |
| Link | Gửi frame tới next hop trên liên kết này ra sao? | Frame | Ethernet, Wi-Fi |

Mô hình OSI chia thành bảy tầng để phân tích. TCP/IP thường gộp một số tầng; không cần ép mỗi protocol vào một ô nếu nó phục vụ nhiều vai trò.

Mô hình năm tầng thường tách physical khỏi link; mô hình bốn tầng gộp chúng thành network access/link. Khi cần đối chiếu với OSI, application TCP/IP thường gộp vai trò của application, presentation và session; transport tương ứng tầng 4; Internet/network tương ứng tầng 3; link và physical tương ứng tầng 2 và 1. Đây là các cách phân chia để suy nghĩ, không phải ranh giới vật lý bắt buộc trong mọi hệ thống. TCP/IP không có session/presentation layer chuẩn riêng; ứng dụng hoặc thư viện của nó xử lý phiên, encoding và chuyển đổi dữ liệu khi cần.

### Kiến trúc giao thức khác kiến trúc cài đặt

**Kiến trúc giao thức** quy định các peer trao đổi message nào, ý nghĩa field ra sao và một tầng hứa gì với tầng bên trên. **Kiến trúc cài đặt** là cách hệ điều hành, driver, firmware và thư viện biến các quy tắc đó thành code chạy thật. Hai hệ điều hành có thể tổ chức code khác nhau nhưng vẫn giao tiếp được nếu tuân cùng hợp đồng trên dây.

Phân tầng giúp thay đổi một phần mà ít phải viết lại phần khác, nhưng ranh giới không kín tuyệt đối. Một tầng dưới có thể làm lộ giới hạn MTU lên tầng trên; mất gói làm TCP retransmit; firewall có thể kiểm tra header; ứng dụng vẫn cần xử lý lỗi và deadline. Khi debug, coi tầng là các điểm kiểm tra và hợp đồng, không phải bức tường ngăn mọi ảnh hưởng.

## Đóng gói và tháo gói

Ứng dụng tạo message; transport thêm port/sequence/checksum tùy protocol để tạo segment/datagram; IP bọc thành packet với địa chỉ nguồn/đích; link layer bọc thành frame gửi trên liên kết hiện tại.

```text
Ethernet frame [ IP packet [ TCP segment [ HTTP bytes ] ] ]
```

Một lần gọi `write()` không nhất thiết tạo đúng một segment hay một packet. TCP nhìn dữ liệu như byte stream, có thể gộp nhiều lần ghi hoặc chia một lần ghi thành nhiều đoạn. Ví dụ trên chỉ cho thấy quan hệ bao bọc; nếu dùng HTTPS qua TCP, byte của TLS nằm trong stream TCP, còn HTTP/3 thường dùng QUIC trên UDP nên có đường đi khác.

Tên PDU thay đổi theo tài liệu/tầng. Ở router, frame cũ thường được tháo để đọc packet IP rồi bọc frame mới cho link tiếp theo; payload TCP/ứng dụng thường không bị router diễn giải. NAT/firewall/proxy có thể thay đổi hoặc chấm dứt một số phần theo vai trò của chúng.

Mỗi tầng còn **multiplex** nhiều loại dữ liệu dùng chung một tầng dưới, rồi **demultiplex** ở đầu nhận bằng identifier của nó: EtherType/field tương ứng phân biệt payload link, protocol number phân biệt payload IP như TCP/UDP/ICMP, còn port giúp transport giao dữ liệu cho socket phù hợp. Identifier của từng tầng giải quyết phạm vi khác nhau; port không thay địa chỉ IP và MAC không định tuyến xuyên Internet.

Có thể lần một frame Ethernet nhận vào theo thứ tự: link kiểm tra địa chỉ đích và EtherType; IP kiểm tra địa chỉ đích cùng Protocol/Next Header; transport kiểm tra port và trạng thái endpoint để chọn socket. Tunnel là trường hợp một IP packet lại nằm trong payload của IP packet khác. Firewall, NAT và load balancer có thể đọc hoặc sửa thêm field theo chức năng của chúng, nên “payload luôn opaque” là mục tiêu phân lớp, không phải lời hứa rằng mọi thiết bị thật đều không nhìn vào đó.

## Địa chỉ ở nhiều phạm vi

Ethernet MAC address dùng giao tiếp trên link cục bộ; IP address xác định interface trong mạng định tuyến; TCP/UDP port xác định endpoint transport trong host. Ba loại địa chỉ không thay thế nhau.

IP packet có địa chỉ đích cuối, nhưng frame gửi tới next hop trên link hiện tại. Trên Internet, router thay link header qua từng đoạn; địa chỉ IP thường giữ nguyên trừ khi có NAT/tunnel hoặc cơ chế khác.

Một host có thể có nhiều interface hoặc nhiều địa chỉ; đó là trạng thái **multihomed**, chưa tự động biến host thành router. Nó chỉ đóng vai router khi được cấu hình chuyển packet giữa các interface. Tương tự, một máy vật lý có thể vừa chạy ứng dụng như host vừa forward packet như router.

### Tên máy, địa chỉ IP và port trả lời ba câu hỏi khác nhau

Tên như `example.com` dễ nhớ; DNS là ứng dụng phân tán dùng để tra tên thành một hay nhiều địa chỉ IP. Tên không thay địa chỉ IP trong bước forwarding. IP xác định địa chỉ mạng/interface đích; TCP/UDP port giúp chọn dịch vụ hoặc endpoint transport trên host. Cách tra DNS và cache được giải thích trong [DNS và phân giải tên](/vi/notes/network/dns-recursive-resolution-delegation/).

Port là số 16-bit trong namespace của từng transport, không phải số hiệu process và không thể tự chứng minh danh tính dịch vụ. Các dải IANA hiện hành là **System 0–1023**, **User/Registered 1024–49151**, và **Dynamic/Private 49152–65535**; dynamic/private thường được OS chọn cho phía client và không được IANA gán cho service ([RFC 6335](https://www.rfc-editor.org/rfc/rfc6335.html), [IANA registry](https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.xhtml)). Một số OS hạn chế bind System Ports theo quyền, nhưng đó là policy của OS chứ không phải ý nghĩa trên dây.

Server thường giữ một port dịch vụ ổn định; client thường dùng source port tạm thời. Một TCP connection được phân biệt bằng protocol cùng địa chỉ/port hai đầu, không chỉ bằng destination port. Vì thế nhiều client có thể cùng kết nối tới TCP/443 mà kernel vẫn đưa byte tới đúng socket.

## Host, router và switch không xử lý cùng một tầng

End host thường chạy ứng dụng, transport, IP và các giao thức link mà nó kết nối. Router cần IP forwarding cùng các giao thức link của những interface nó nối; switch Ethernet thông thường chuyển frame trong phạm vi link và không cần xử lý transport/application để làm việc đó. Đây là mô hình vai trò cơ bản: thiết bị thật có thể chạy thêm dịch vụ quản trị, firewall, NAT hoặc chức năng host. IP là giao thức đa chặng; link frame chỉ đi qua một chặng tới next hop.

Một số giao thức hỗ trợ được xếp giữa các tầng khi cần mô tả: ARP ánh xạ IPv4 sang địa chỉ link trên mạng đa truy cập; ICMP mang lỗi/thông tin điều khiển cho IP; ICMPv6 còn chứa Neighbor Discovery và chức năng cấu hình địa chỉ IPv6. Chúng thường được gọi là giao thức phụ trợ/adjunct, không phải transport ứng dụng thông thường.

## Giao thức transport cung cấp hợp đồng khác nhau

TCP và UDP cùng nằm ở transport nhưng cung cấp hợp đồng khác nhau. TCP tạo byte stream tin cậy, sắp thứ tự và điều khiển tốc độ; UDP giữ ranh giới datagram nhưng bản thân không đảm bảo giao nhận hay thứ tự. Ứng dụng chọn semantics, không chỉ chọn “nhanh hay chậm”.

TCP và UDP không phải toàn bộ lựa chọn. **SCTP** truyền message tin cậy, hỗ trợ nhiều stream và multihoming trong một association ([RFC 9260](https://www.rfc-editor.org/rfc/rfc9260.html)). **DCCP** cung cấp luồng datagram không tin cậy có congestion control, dành cho ứng dụng muốn tránh retransmission gây trễ nhưng vẫn phải phản ứng với tải mạng ([RFC 4340](https://www.rfc-editor.org/rfc/rfc4340.html)). Chúng minh họa rằng reliability, ranh giới message, ordering và congestion control là các lựa chọn độc lập hơn là một nút “TCP hoặc UDP”.

## Vì sao phân tầng hữu ích?

Ứng dụng có thể dùng TCP qua Ethernet hoặc Wi-Fi mà không viết lại toàn bộ logic. Router thay đổi tuyến và link mà không cần hiểu HTTP. Mỗi tầng cung cấp abstraction và protocol contract riêng.

Phân tầng không có nghĩa các tầng độc lập hoàn toàn. MTU ở link ảnh hưởng packet; latency/loss ở IP/link ảnh hưởng TCP; NAT ảnh hưởng kết nối; TLS chạy phía trên transport nhưng phụ thuộc xác thực tên host. Khi debug phải lần theo nhiều tầng.

## Ứng dụng tổ chức giao tiếp ra sao?

Trong mô hình **client/server**, client gửi yêu cầu tới server đang cung cấp dịch vụ. Đây là vai trò của chương trình, không phải loại máy: cùng một máy có thể chạy cả client lẫn server. Server xử lý tuần tự dễ hiểu nhưng một request chậm có thể chặn các request sau. Server concurrent tách công việc sang process/thread/worker hoặc event loop để phục vụ nhiều client, nhưng phải quản lý state dùng chung, giới hạn queue và xử lý overload.

Trong **peer-to-peer (P2P)**, mỗi peer có thể vừa gửi vừa phục vụ request; nhóm chương trình tạo thành overlay ở tầng ứng dụng. Khó khăn đầu tiên là discovery: peer mới cần bootstrap từ một số địa chỉ có sẵn hoặc cơ chế khác để tìm peer đang hoạt động.

### Theo dấu một yêu cầu qua overlay

Giả sử A cần file `F` và đã được cấu hình một địa chỉ bootstrap là B:

1. A kết nối với B để tham gia overlay. B trả về địa chỉ của một số peer đang hoạt động cùng thông tin về file hoặc dịch vụ chúng cung cấp.
2. A hỏi C về `F`. C không có file nhưng có thể chuyển tiếp yêu cầu tới D.
3. D có thể trả lời. Trong ví dụ này, phản hồi đi ngược qua C về A; một giao thức khác có thể thiết kế đường trả lời khác.

```text
Overlay ứng dụng:  A ── hỏi F ──> C ── chuyển tiếp ──> D
                   A <──────── dữ liệu qua C <──────── D
Mạng IP bên dưới:  định tuyến từng kết nối giữa các peer qua những router thông thường
```

Mũi tên giữa peer là quan hệ logic của ứng dụng, không phải một dây nối hay một router riêng. Các router IP vẫn chuyển tiếp từng packet theo địa chỉ IP của kết nối đang mang request hoặc response. Bootstrap chỉ giúp peer mới tìm được điểm bắt đầu; nó không tự biến mọi trao đổi dữ liệu thành client/server. Ngược lại, P2P cũng không đảm bảo hệ thống hoàn toàn không có thành phần điều phối: một số thiết kế vẫn dùng danh sách bootstrap hoặc dịch vụ tra cứu tập trung. Vì peer có thể rời mạng nhanh, thông tin discovery có thể cũ; giao thức cần cách thử peer khác hoặc làm mới danh sách, nhưng không có một thuật toán duy nhất áp dụng cho mọi overlay.

Dù chọn mô hình nào, chương trình thường dùng socket API của hệ điều hành để tạo endpoint, bind/listen/connect, gửi và nhận dữ liệu. Xem [network service và socket trên Linux](/vi/notes/network/linux-network-services-and-sockets/) cho vòng đời socket/daemon.

## RFC, tiêu chuẩn và implementation

RFC là số hiệu của một tài liệu, không đồng nghĩa mọi RFC đều là tiêu chuẩn. Tài liệu có thể thuộc Standards Track, Best Current Practice, Informational, Experimental hoặc Historic. IETF phát triển nhiều tiêu chuẩn Internet qua working group và quy trình rà soát; [BCP 9 / RFC 2026](https://www.rfc-editor.org/rfc/rfc2026.html) cùng cập nhật [RFC 6410](https://www.rfc-editor.org/rfc/rfc6410.html) mô tả quy trình Standards Track. IEEE thường chuẩn hóa link như Ethernet/Wi‑Fi; W3C tập trung nhiều công nghệ Web; ITU-T xử lý các chuẩn viễn thông.

Tiêu chuẩn mô tả hợp đồng và hành vi cần tương thích, không buộc mọi OS dùng cùng code. Khác biệt về API, mặc định, lỗi triển khai và hiệu năng vẫn có thể xuất hiện; với hành vi cụ thể của Linux, Windows hay một thư viện, hãy tra tài liệu của chính implementation đó.

## TCP/IP đi vào các hệ điều hành phổ biến như thế nào?

Hình lịch sử trong sách cho thấy một lý do Internet phát triển nhanh: giao thức mở chỉ hữu ích khi có implementation đủ phổ biến để nhiều máy thật sự kết nối được. Theo mốc của sách, **4.2BSD năm 1983** là bản BSD đầu tiên phân phối rộng TCP/IP; các bản 4.3BSD tiếp tục cải thiện hiệu năng, rồi Tahoe/Reno đưa các cơ chế TCP như fast retransmit, congestion control và fast recovery vào dòng triển khai này. Các bản phát hành mã mạng BSD đầu thập niên 1990, cùng những stack TCP/IP ban đầu của Linux và Windows, mở rộng khả năng dùng TCP/IP ngoài các máy Unix học thuật.

Đây là lát cắt lịch sử kết thúc khoảng năm 1995, không phải danh sách hệ điều hành hay phiên bản hiện nay. Ý chính cần giữ lại là tiêu chuẩn trên giấy, mã triển khai và cách phân phối implementation cùng quyết định một giao thức có được dùng rộng rãi hay không.

## Tóm tắt

- Mỗi tầng thêm header để phục vụ địa chỉ hóa, giao nhận hoặc ngữ nghĩa ứng dụng.
- MAC, IP và port có phạm vi và vai trò khác nhau.
- Router thường thay frame qua từng link nhưng chuyển tiếp packet IP.
- Tầng giúp thay thế công nghệ độc lập tương đối, không xóa phụ thuộc xuyên tầng.

## Tự kiểm tra

**Ethernet frame chứa địa chỉ IP đích cuối ở header Ethernet?** Không; link header chứa địa chỉ cho liên kết hiện tại, IP header chứa địa chỉ mạng.

**TCP bảo đảm ứng dụng xử lý request đúng một lần?** TCP cung cấp byte stream đáng tin trong kết nối; exactly-once nghiệp vụ cần protocol ứng dụng.

**Router luôn giữ nguyên mọi header?** Không; frame thay theo link và middlebox có thể thay đổi packet/transport.

**Peer C không có file `F` thì request phải thất bại ngay?** Không. Nếu giao thức overlay hỗ trợ, C có thể chuyển tiếp request tới D. IP router vẫn chỉ định tuyến packet cho các kết nối; quyết định chuyển request cho peer khác thuộc về ứng dụng.

**Có địa chỉ bootstrap B có làm hệ thống thành client/server không?** Không tự động. B có thể chỉ giúp peer mới tìm các peer khác; cần xem thành phần nào giữ dữ liệu, xử lý request và điều phối để phân biệt P2P thuần, client/server hay mô hình lai.

## Đọc tiếp

Để đi qua router, host cần địa chỉ IP và biết prefix của mạng. Xem bài về IPv4/IPv6, subnet và CIDR.

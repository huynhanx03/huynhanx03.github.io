---
title: "UDP checksum, pseudo-header và IPv6"
category: "Network"
tags: ["network", "udp", "checksum", "ipv6"]
description: "Theo dõi cách UDP checksum phát hiện lỗi, vì sao nó tính địa chỉ IP và những ngoại lệ hẹp của IPv6."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Internet Protocol, Version 6 (IPv6) Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IPv6 Jumbograms (RFC 2675)"
    url: "https://www.rfc-editor.org/rfc/rfc2675.html"
  - title: "Requirements for Internet Hosts - Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "IPv6 and UDP Checksums for Tunneled Packets (RFC 6935)"
    url: "https://www.rfc-editor.org/rfc/rfc6935.html"
  - title: "Applicability Statement for IPv6 UDP Zero Checksums (RFC 6936)"
    url: "https://www.rfc-editor.org/rfc/rfc6936.html"
  - title: "IP/ICMP Translation Algorithm (RFC 7915)"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "Stateful NAT64 (RFC 6146)"
    url: "https://www.rfc-editor.org/rfc/rfc6146.html"
  - title: "The Effectiveness of Checksums for Embedded Control Networks (Maxino & Koopman, 2009)"
    url: "https://users.ece.cmu.edu/~koopman/pubs/maxino09_checksums.pdf"
updated: 2026-10-29
translationKey: "network/udp-checksum-and-ipv6"
---

Một packet có thể tới đúng port mà vẫn chứa dữ liệu bị hỏng. UDP checksum giúp receiver phát hiện nhiều lỗi ngẫu nhiên trong header và payload. Nhưng checksum chỉ có ích nếu ta hiểu chính xác nó tính trên những byte nào, và vì sao một phần đầu vào lại đến từ IP header.

## Checksum gồm những gì?

UDP checksum tính trên ba phần: pseudo-header của IP, UDP header và UDP payload. Pseudo-header không được gửi như một header riêng; sender và receiver cùng dựng nó từ địa chỉ IP và thông tin protocol.

| IP version | Thành phần chính của pseudo-header | Ý nghĩa |
| --- | --- | --- |
| IPv4 | Source address, destination address, protocol number và UDP length | Ràng buộc checksum với cặp địa chỉ và UDP datagram cụ thể. |
| IPv6 | Source address, destination address, upper-layer packet length và Next Header | Làm cùng việc đó trong IPv6; UDP checksum thường là bắt buộc. |

Pseudo-header không được gửi trên đường truyền. Trong IPv4, nó dài 12 byte; trong IPv6, nó dài 40 byte. Đó là dữ liệu tạm mà hai đầu cùng dựng để phép kiểm tra còn ràng buộc packet với địa chỉ và transport đang dùng.

### Đọc pseudo-header IPv6 khi có extension header

Trường `Next Header` trong pseudo-header phải nhận diện **UDP bằng giá trị 17**. Nó không nhất thiết bằng `Next Header` ở IPv6 header gốc: header gốc có thể trỏ tới một extension header, rồi từng extension header trỏ tiếp cho đến UDP. Khi tính checksum, phải dùng mã của transport cuối cùng, không dùng mã extension header đầu tiên.

Độ dài trong pseudo-header IPv6 là độ dài của **UDP header cộng UDP data**. Nó không gồm các extension header nằm giữa IPv6 header và UDP. Với UDP thông thường, độ dài này cũng chính là UDP Length.

Jumbogram là ngoại lệ dễ nhầm: UDP Length trên dây bằng `0` khi UDP datagram dài hơn `65.535` byte, nhưng checksum vẫn dùng độ dài UDP thực tế, không dùng số `0`. Receiver suy ra độ dài đó từ Jumbo Payload Length rồi trừ đi các extension header đứng trước UDP theo [RFC 2675 §4](https://www.rfc-editor.org/rfc/rfc2675.html#section-4).

Phép tính dùng one's-complement arithmetic trên các từ 16-bit. Nếu tổng có carry vượt quá 16 bit, carry được cộng vòng về đầu; sau đó sender đảo tất cả bit để tạo checksum. Receiver tính lại trên cả checksum nhận được; tổng hợp lệ phải cho kết quả one's-complement toàn bit 1.

Nếu payload có số byte lẻ, byte cuối được ghép với một byte `0` ảo chỉ trong phép tính. Byte đệm này không được thêm vào UDP datagram thật. UDP Length vẫn là độ dài thực của header cộng payload, không tính byte ảo.

### Vì sao phải tính pseudo-header?

Giả sử UDP header và payload không đổi nhưng một lỗi làm destination IP đổi từ `192.0.2.10` sang `192.0.2.11`. Nếu checksum chỉ bao phủ byte UDP, packet có thể được giao nhầm tới host khác mà phần transport vẫn trông hợp lệ. Khi địa chỉ IP nằm trong pseudo-header, receiver dùng địa chỉ mới để tính lại; kết quả không khớp và datagram bị loại.

Đây là phát hiện lỗi, không phải mã hóa. Người tấn công có thể sửa dữ liệu rồi tính checksum mới. Pseudo-header cũng không chứng minh địa chỉ nguồn là thật; nó chỉ làm checksum ràng buộc với địa chỉ mà IP đang báo.

## Phân biệt checksum bằng 0 với checksum đúng ra bằng 0

Trong UDP/IPv4, trường checksum bằng `0x0000` có nghĩa sender bỏ qua checksum. Host IPv4 được yêu cầu bật checksum mặc định; receiver phải loại checksum khác 0 nếu phép kiểm tra thất bại theo [RFC 1122](https://www.rfc-editor.org/rfc/rfc1122.html).

Phép tính hợp lệ đôi khi tạo ra giá trị checksum `0x0000`. Sender mã hóa giá trị ấy thành `0xffff`, để receiver không nhầm nó với tín hiệu “không tính checksum” riêng của IPv4.

Trong UDP/IPv6, checksum thường bắt buộc. Một số tunnel có thể dùng zero checksum theo ngoại lệ hẹp của [RFC 6935](https://www.rfc-editor.org/rfc/rfc6935.html) và điều kiện áp dụng trong [RFC 6936](https://www.rfc-editor.org/rfc/rfc6936.html). Đây không phải nút tùy chọn chung cho ứng dụng: tunnel phải được thiết kế và cấu hình ở hai đầu, middlebox trên đường phải hỗ trợ, receiver mặc định vẫn phải loại zero checksum, và giao thức cần biện pháp kiểm tra đường đi cùng bảo vệ phù hợp. Nếu thiếu checksum UDP ngoài, tunnel phải biết lớp nào khác kiểm tra packet bên trong; zero checksum tự nó không phát hiện packet bị hỏng.

## Khi NAT hoặc translator thay địa chỉ

Do checksum tính cả địa chỉ IP, NAT đổi source/destination address thường phải cập nhật UDP checksum; đổi port cũng làm checksum đổi vì port nằm trong UDP header. Thiết bị có thể cập nhật bằng phép tính bù trừ thay vì cộng lại toàn bộ payload, nhưng giá trị cuối phải tương đương với checksum được tính trên packet mới.

IPv4 cho phép UDP checksum bằng 0, còn UDP/IPv6 thông thường yêu cầu checksum. Vì vậy translator IPv4→IPv6 không thể giữ nguyên zero checksum của datagram không fragment: nó phải tính checksum IPv6 mới hoặc loại datagram. Với datagram IPv4 bị fragment và checksum bằng 0, stateless translator chưa có toàn payload để tính. [RFC 7915 §4.5](https://www.rfc-editor.org/rfc/rfc7915.html#section-4.5) yêu cầu translator loại **first fragment** trong trường hợp này và tạo sự kiện quản trị; stateful NAT64 có thể giữ trạng thái, reassemble datagram rồi tính checksum theo [RFC 6146](https://www.rfc-editor.org/rfc/rfc6146.html).

## Chọn checksum theo lỗi cần phát hiện và chi phí

Một checksum chỉ giữ một lượng thông tin hữu hạn về thông điệp, nên hai thông điệp khác nhau đôi khi có cùng checksum. Với phép cộng byte minh họa đơn giản, `0x01 + 0x02 = 0x03` và `0x00 + 0x03 = 0x03`: dữ liệu đã đổi nhưng tổng không đổi. Đây là ví dụ về va chạm của phép cộng đơn giản, **không phải cách tính UDP checksum**; UDP dùng one's-complement sum trên các từ 16-bit và còn tính pseudo-header.

Các họ thuật toán đổi lấy những mức phát hiện lỗi và chi phí tính toán khác nhau:

| Họ checksum | Đặc điểm để cân nhắc |
| --- | --- |
| Cộng đơn giản / one's-complement | Rẻ, phù hợp khi tài nguyên tính toán rất hạn chế, nhưng có những mẫu lỗi làm kết quả trùng nhau. |
| Fletcher | Duy trì nhiều tổng có quan hệ với nhau; nghiên cứu nguồn xem đây là lựa chọn trung gian giữa chi phí và khả năng phát hiện trong các mô hình lỗi họ đánh giá. |
| CRC | Dùng phép toán đa thức thay vì phép cộng thông thường. Một CRC được chọn tốt có khả năng phát hiện nhiều mẫu lỗi hơn trong phạm vi độ dài thông điệp đã xét, thường với chi phí tính cao hơn; độ rộng và đa thức đều quan trọng. |

Không thể kết luận mọi checksum `k` bit đều bỏ sót lỗi với xác suất đúng bằng `1/2^k`. Kết quả phụ thuộc thuật toán, độ dài codeword, nội dung dữ liệu và kiểu lỗi — ví dụ bit lật độc lập hay lỗi burst. [Maxino và Koopman](https://users.ece.cmu.edu/~koopman/pubs/maxino09_checksums.pdf) so sánh XOR, cộng hai-bù, one's-complement, Fletcher, Adler và CRC trong các mô hình cùng dữ liệu thử nghiệm cụ thể; kết luận cho mạng điều khiển nhúng của họ là bối cảnh nghiên cứu, không phải bảng xếp hạng tuyệt đối cho mọi workload. Khi thiết kế protocol mới, nêu rõ lỗi cần chịu được, độ dài thông điệp, ngân sách CPU và lựa chọn đa thức; khi dùng UDP/TCP đã chuẩn hóa, giữ checksum mà protocol quy định thay vì tự thay nó.

## Checksum không phải hàng rào bảo mật

Checksum Internet phát hiện nhiều lỗi truyền ngẫu nhiên nhưng có thể có collision. Nó không xác thực người gửi và không chống sửa dữ liệu có chủ đích. Khi ứng dụng cần integrity hoặc danh tính peer chống attacker, cần MAC, TLS, DTLS, IPsec hoặc cơ chế bảo mật thích hợp với protocol.

Checksum offload còn làm packet capture ở máy gửi dễ gây hiểu nhầm: hệ điều hành có thể giao packet cho NIC trước khi NIC điền checksum cuối. Capture ở host khi đó có thể đánh dấu checksum sai dù frame rời NIC đã có checksum đúng. So sánh capture ở receiver hoặc kiểm tra offload trước khi kết luận packet trên dây bị hỏng.

## Tóm tắt

- UDP checksum bao phủ pseudo-header IP, UDP header và payload.
- Pseudo-header gắn checksum với địa chỉ nguồn/đích và protocol; nó không phải byte gửi thêm trên mạng.
- Byte 0 ảo chỉ được dùng khi payload lẻ byte.
- UDP/IPv4 zero checksum nghĩa là không tính; giá trị checksum tính ra zero được gửi thành `0xffff`.
- UDP/IPv6 yêu cầu checksum trong trường hợp thông thường; zero checksum chỉ dùng trong các ngoại lệ tunnel có điều kiện.
- NAT/translator phải cập nhật checksum khi thay địa chỉ hoặc port.
- Khả năng phát hiện lỗi phụ thuộc thuật toán, dữ liệu, độ dài và mô hình lỗi; checksum không mặc nhiên có xác suất va chạm `1/2^k`.
- Checksum phát hiện lỗi truyền, không xác thực sender hay chống attacker.

## Tự kiểm tra

**Một NAT đổi destination port nhưng giữ nguyên UDP checksum. Vì sao receiver có thể loại datagram?** Destination port nằm trong UDP header được checksum bao phủ. Nếu NAT không cập nhật checksum, phép tính phía nhận không khớp.

**Có checksum 16-bit thì xác suất lỗi lọt qua luôn là `1/65,536` không?** Không. Xác suất còn phụ thuộc thuật toán, độ dài thông điệp, dữ liệu và kiểu lỗi. `1/2^k` chỉ là một trực giác cho một số mô hình ngẫu nhiên, không phải bảo đảm chung.

**Một translator gặp UDP/IPv4 datagram bị fragment và checksum bằng 0. Vì sao translator stateless khó đổi nó thành UDP/IPv6?** Checksum IPv6 cần toàn bộ pseudo-header cùng UDP header/payload, nhưng một fragment không chứa toàn datagram. RFC 7915 quy định xử lý riêng: stateless translator loại first fragment và ghi nhận sự kiện; translator có trạng thái có thể reassemble rồi tính lại.

**UDP/IPv6 tunnel được phép tắt checksum, vậy mọi ứng dụng IPv6 có thể làm vậy?** Không. Ngoại lệ chỉ áp dụng cho tunnel đủ điều kiện, với cấu hình và hỗ trợ giữa hai endpoint/middlebox; receiver thông thường vẫn loại checksum bằng 0.

## Đọc tiếp

Xem [UDP-Lite và checksum bao phủ một phần](/vi/notes/network/udp-lite-partial-checksum/) để so sánh checksum toàn datagram với một transport cho phép giới hạn vùng được kiểm tra.

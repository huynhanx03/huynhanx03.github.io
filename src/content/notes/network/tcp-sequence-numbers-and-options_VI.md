---
title: "TCP sequence space, header fields và connection options"
category: "Network"
tags: ["network", "tcp", "sequence number", "mss"]
description: "Đọc sequence và ACK theo byte, phân tích TCP header, và hiểu MSS, Window Scale, SACK cùng Timestamps."
sources:
  - title: "Transmission Control Protocol (TCP) (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
updated: 2026-10-30
translationKey: "network/tcp-sequence-numbers-and-options"
---

Một TCP capture thường cho thấy các trường như `Seq`, `Ack`, `Win`, flags và options. Chúng không phải số thứ tự của packet. TCP dùng sequence space để đánh dấu từng byte trong mỗi hướng truyền, còn các trường khác mô tả trạng thái và khả năng nhận của endpoint.

## Tính sequence và ACK bằng byte

Giả sử A mở kết nối với ISN 1000. SYN chiếm một vị trí sequence, nên byte dữ liệu đầu tiên từ A có sequence 1001. Nếu A gửi 500 byte từ 1001 đến 1500, byte kế tiếp là 1501. ACK 1501 từ B có nghĩa B đã nhận liên tục mọi byte trước 1501 và đang chờ byte đó. SYN và FIN mỗi cái chiếm một vị trí; ACK thuần không chiếm vị trí nào.

Hai chiều có sequence space riêng. Một segment có thể mang data A→B, đồng thời chứa ACK và receive window mà B quảng bá cho chiều B→A. Vì vậy không nên đọc Ack như “packet number trả lời cho Seq”: đó là vị trí byte kế tiếp mà bên kia mong muốn.

Sequence number là số không dấu 32-bit và quay vòng modulo `2^32`. TCP dùng cửa sổ nhận, trạng thái kết nối và cách sinh ISN để phân biệt dữ liệu hiện tại với dữ liệu cũ; các phép so sánh sequence phải hiểu theo không gian vòng, không phải như số nguyên tăng mãi.

## Bốn thành phần nhận diện một kết nối

TCP segment được mang trong phần dữ liệu của IP. Protocol của IPv4 hoặc Next Header ở tầng trên cùng của IPv6 nhận diện TCP bằng giá trị 6. Nếu có IPv6 extension header, Next Header trong header cơ sở trỏ tới extension header kế tiếp chứ không nhất thiết trỏ thẳng tới TCP. TCP header có source port và destination port, mỗi trường 16 bit. Kết hợp chúng với địa chỉ IP nguồn và đích sẽ tạo thành 4-tuple:

| Thành phần | Ví dụ |
| --- | --- |
| IP nguồn và source port | `192.0.2.10:53000` |
| IP đích và destination port | `198.51.100.20:443` |

Một server có thể phục vụ nhiều client cùng lúc trên port 443 vì mỗi client có địa chỉ/port nguồn khác. 4-tuple dùng để phân luồng kết nối, không xác thực người gửi; xác thực cần cơ chế như TLS hoặc xác thực ở tầng ứng dụng.

## Các trường trong TCP header

Header cơ bản dài 20 byte. Data Offset đo chiều dài header theo đơn vị 32-bit word; giá trị hợp lệ cho header tối thiểu là 5 words. Options và padding có thể tăng header tối đa lên 60 byte.

| Trường | Kích thước | Cách đọc |
| --- | ---: | --- |
| Source/Destination Port | 16 bit mỗi trường | Chọn endpoint ứng dụng ở hai đầu. |
| Sequence Number | 32 bit | Sequence của byte data đầu tiên trong segment; SYN/FIN cũng chiếm sequence space. |
| Acknowledgment Number | 32 bit | Byte kế tiếp mà sender của ACK mong nhận; chỉ có ý nghĩa khi ACK flag bật. |
| Data Offset | 4 bit | Độ dài TCP header tính theo từ 32 bit. |
| Reserved | 4 bit | Dành cho mục đích tương lai; sender phải gửi bằng 0. Receiver bỏ qua phần chưa hỗ trợ. |
| Control bits | 8 bit | SYN, ACK, FIN, RST, PSH, URG, ECE và CWR. |
| Window | 16 bit | Trong kết nối đã đồng bộ, số byte receiver quảng bá có thể nhận bắt đầu từ ACK number, trước khi áp dụng window scaling. |
| Checksum | 16 bit | Bao phủ TCP header, data và IP pseudo-header. |
| Urgent Pointer | 16 bit | Có ý nghĩa khi URG bật; cộng giá trị này với `SEG.SEQ` để tìm sequence number đầu tiên sau vùng urgent. |
| Options + padding | Thay đổi | Thỏa thuận khả năng/kích thước; padding căn header về ranh giới 32 bit. |

Ba trường Data Offset, Reserved và Control bits chiếm đúng 16 bit sau Acknowledgment Number: `4 + 4 + 8`. Nếu Data Offset bằng 7, header dài `7 × 4 = 28` byte; so với header cơ bản 20 byte, còn 8 byte cho options và padding. Data bắt đầu tại byte 28. Đây cũng là cách đọc Data Offset trong capture: nó đếm toàn bộ header, không chỉ phần option.

### Checksum kiểm tra cả dữ liệu lẫn ngữ cảnh IP

Trước khi tính checksum, sender đặt trường Checksum bằng 0, cộng các word 16 bit bằng phép cộng bù một trên TCP header và data cùng một **pseudo-header** do IP cung cấp, rồi lấy bù một kết quả để ghi vào trường này. Pseudo-header chứa địa chỉ IP nguồn, địa chỉ IP đích, mã protocol/Next Header và độ dài TCP segment. Với IPv6, Next Header ở pseudo-header là giao thức tầng trên — TCP có giá trị 6 — kể cả khi extension header nằm giữa IPv6 header cơ sở và TCP. Pseudo-header chỉ tham gia phép tính, không được gửi như một phần của TCP header. Nếu tổng số byte lẻ, phép tính thêm một byte 0 ở cuối để đủ word 16 bit; byte đệm này không nằm trên wire.

Nhờ pseudo-header, checksum còn giúp receiver phát hiện segment bị ghép với sai ngữ cảnh địa chỉ hoặc protocol. Nó không phải mã hóa hay cơ chế xác thực: một bên chủ động sửa packet có thể tính lại checksum. Theo [RFC 9293 §3.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.1), checksum không được bỏ qua: sender bắt buộc tạo checksum và receiver bắt buộc kiểm tra nó.

### Các flag biểu diễn trạng thái, không phải thông điệp ứng dụng

- **SYN** đồng bộ sequence space khi bắt đầu kết nối.
- **ACK** làm cho Acknowledgment Number có hiệu lực; sau handshake, đa số segment có ACK.
- **FIN** cho biết một phía không còn byte nào để gửi; nó không đóng chiều truyền ngược.
- **RST** báo hủy hoặc từ chối kết nối trong những điều kiện phù hợp với TCP state.
- **PSH** là cờ thúc đẩy giao data lên tầng ứng dụng; đừng dùng nó làm ranh giới message.
- **URG** cho biết Urgent Pointer cần được diễn giải.
- **ECE/CWR** mang thông tin ECN về congestion; cách hiểu phụ thuộc trạng thái handshake và quy tắc ECN hiện hành.

### URG đánh dấu một vùng trong byte stream

Khi `URG=1`, receiver tính điểm cuối vùng urgent bằng `SEG.SEQ + Urgent Pointer`. Giả sử payload của một segment chiếm `[5001,5005)` và Urgent Pointer bằng 2. Điểm đánh dấu là 5003, nên vùng được báo urgent kết thúc trước byte 5003: nó phủ `[5001,5003)`. Byte dữ liệu vẫn nằm trong cùng sequence space, được ACK theo thứ tự và chịu flow control như các byte khác; URG không tạo một kênh riêng có thể vượt qua dữ liệu thường.

Socket API có thể cho ứng dụng nhận thông báo urgent riêng (`MSG_OOB`) hoặc đọc dữ liệu ngay trong stream (`SO_OOBINLINE`). Cách báo mark và lấy dữ liệu phụ thuộc hệ điều hành; trên Linux, API TCP hỗ trợ một byte urgent tại một thời điểm, và dữ liệu urgent mới có thể làm dữ liệu urgent trước đó được đưa vào stream thường. Khi đọc capture Linux, cần phân biệt nghĩa pointer theo RFC với cách socket API ánh xạ pointer thành thông báo cho ứng dụng; `tcp(7)` mô tả chi tiết các tùy chọn liên quan.

[RFC 9293 §3.8.5](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.5) yêu cầu TCP stack tiếp tục hỗ trợ URG nhưng khuyến nghị ứng dụng mới không dùng cơ chế urgent vì khác biệt implementation và middlebox. Nếu protocol cần ưu tiên một loại message, hãy định nghĩa framing và chính sách ưu tiên ở tầng ứng dụng thay vì trông đợi URG tạo đường dữ liệu riêng.

## TCP options thay đổi giới hạn và cách đọc

| Option | Thời điểm và ý nghĩa |
| --- | --- |
| **MSS** | Mỗi bên thường gửi trong SYN để báo lượng TCP data tối đa mà mình sẵn sàng nhận trong một segment. Giá trị này không bao gồm IP/TCP header. |
| **Window Scale** | Được gửi trong SYN. Hai bên phải cùng gửi option thì scaling mới hoạt động; shift factor áp dụng cho receive window của hướng tương ứng, không scale congestion window. |
| **SACK-Permitted / SACK** | SACK-Permitted trong SYN cho phép dùng SACK sau handshake. SACK blocks mô tả các khoảng byte đã nhận ngoài thứ tự; cumulative ACK vẫn xác nhận phần liên tục. |
| **Timestamps** | Nếu hai bên thương lượng trong SYN, timestamps có thể hỗ trợ RTT measurement và PAWS, cơ chế nhận biết segment cũ sau khi sequence space quay vòng. Đây không phải đồng hồ thời gian thực được đồng bộ giữa hai máy. |

Option có giới hạn tổng độ dài header. Một segment vì vậy không thể chứa mọi option với kích thước tùy ý; TCP phải xử lý kích thước MSS, dữ liệu và options trong cùng giới hạn đó.

Không phải segment nào cũng mang application data. SYN, FIN, pure ACK và một số window update có thể chỉ chứa TCP header cùng options. Đếm packet vì thế không cho biết trực tiếp ứng dụng đã gửi bao nhiêu message hoặc gọi `write()` bao nhiêu lần.

## MSS không phải MTU

**MTU** giới hạn kích thước packet ở một tầng/một link cụ thể; **MSS** giới hạn phần TCP data trong một segment mà endpoint sẵn sàng nhận. Ví dụ đơn giản với MTU IP 1500 byte, IPv4 header 20 byte và TCP header 20 byte cho payload tối đa sơ bộ là 1460 byte. Với IPv6 base header 40 byte và TCP header 20 byte, phép trừ tương ứng cho 1440 byte. Đây là ví dụ không có IP/TCP options hay tunnel.

TCP options làm phần header dài hơn; extension header IPv6, tunnel, hoặc PMTU thấp hơn cũng có thể giảm data thực tế trong một segment. MSS được trao đổi lúc mở kết nối không đồng nghĩa mọi segment sau đó luôn có đúng lượng data ấy. [Ghi chú MSS, PMTU và TCP options](/vi/notes/network/tcp-options-mss-window-scaling/) đi sâu vào giới hạn trên đường đi.

## Đọc packet capture có chủ đích

Wireshark có thể hiện `Seq=1` dạng tương đối để dễ đọc một kết nối. Khi cần so sánh byte tuyệt đối, kiểm tra cấu hình relative sequence numbering và đối chiếu ISN. Capture tại host cũng có thể xảy ra trước khi NIC chia segment hoặc hoàn tất checksum: TSO/GSO có thể khiến một đơn vị lớn hơn segment trên wire, còn GRO có thể gộp dữ liệu nhận. Vị trí capture quyết định điều gì được quan sát.

Checksum “incorrect” trong capture gửi đi chưa chắc là packet hỏng trên mạng; NIC có thể tính checksum sau điểm capture. Muốn kết luận, hãy bắt ở phía wire hoặc kiểm tra offload trước khi chẩn đoán lỗi checksum.

## Tự kiểm tra

**A gửi SYN có Seq 1000 rồi 500 byte. Sequence của byte đầu, byte cuối và ACK tiếp theo là gì?** Byte đầu 1001, byte cuối 1500, ACK tiếp theo 1501.

**SACK thay thế ACK thường?** Không. ACK thường xác nhận phần liên tục; SACK bổ sung các block ngoài thứ tự.

**MSS 1460 có nghĩa mọi packet trên Ethernet dài 1460 byte?** Không. MSS chỉ là giới hạn TCP payload; packet còn TCP/IP header và có thể bị giới hạn bởi PMTU hoặc options.

**Data Offset bằng 7 thì TCP data bắt đầu ở đâu?** Header dài `7 × 4 = 28` byte, gồm header cơ bản 20 byte cộng 8 byte options/padding; data bắt đầu ngay sau byte 28.

**Có thể bỏ checksum TCP nếu link Ethernet đã kiểm tra frame không?** Không. TCP checksum là bắt buộc và do TCP ở đầu nhận kiểm tra; kiểm tra ở tầng link có phạm vi khác nên không thay thế nó. TCP checksum phát hiện lỗi ngẫu nhiên, không phát hiện được danh tính hay chống sửa đổi có chủ ý.

**Segment có `SEG.SEQ=5001`, payload dài 4 byte và Urgent Pointer bằng 2. Vùng nào được đánh dấu urgent?** Pointer đánh dấu điểm cuối tại `5001+2=5003`, nên vùng urgent là `[5001,5003)`. Hai byte ấy vẫn nằm trong byte stream và không đi vòng qua các byte còn lại.

## Tóm tắt

- Sequence number đếm byte trong từng chiều; SYN và FIN tiêu thụ sequence space.
- ACK N báo byte kế tiếp cần nhận, không phải số packet vừa nhận.
- TCP checksum bao phủ segment và IP pseudo-header; đây là kiểm tra bắt buộc nhưng không phải xác thực.
- 4-tuple nhận diện một TCP connection; nó không phải danh tính bảo mật.
- MSS, Window Scale, SACK và Timestamps được thương lượng hoặc sử dụng qua options có giới hạn.
- MTU, MSS, TCP options và offload cùng ảnh hưởng điều capture hiển thị.

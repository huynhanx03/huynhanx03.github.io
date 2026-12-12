---
title: "TCP options: MSS, cửa sổ lớn, SACK và timestamp"
category: "Network"
tags: ["network", "tcp", "protocol"]
description: "Theo dõi các TCP option từ lúc mở kết nối đến lúc truyền dữ liệu: mỗi option thay đổi giới hạn hay thông tin nào, và giữ lại giới hạn gì."
updated: 2026-10-28
sources:
  - title: "Transmission Control Protocol (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Options and Maximum Segment Size (RFC 6691)"
    url: "https://www.rfc-editor.org/rfc/rfc6691.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "The TCP Authentication Option (RFC 5925)"
    url: "https://www.rfc-editor.org/rfc/rfc5925.html"
translationKey: "network/tcp-options-mss-window-scaling"
---

TCP giữ nguyên dịch vụ byte stream, nhưng hai đầu thường cần trao đổi thêm thông tin để chọn kích thước segment, biểu diễn cửa sổ lớn hoặc báo những byte đã đến ngoài thứ tự. TCP options mang thông tin đó trong header. Chúng không biến TCP thành giao thức thông điệp và cũng không tự bảo đảm ứng dụng đã xử lý dữ liệu.

## Một giới hạn chung: vùng option chỉ có 40 byte

TCP header cơ bản dài 20 byte. Trường Data Offset dùng đơn vị 4 byte và có thể biểu diễn header dài tối đa 60 byte, nên vùng options có tối đa 40 byte. Hai đầu thường gửi một số option trong SYN để cho biết khả năng hoặc giới hạn mà mình hỗ trợ. Những option khác xuất hiện trong các ACK hay segment dữ liệu khi kết nối đang hoạt động.

Option có mã loại (Kind). Phần lớn option còn có trường độ dài (Length), tính cả hai byte Kind và Length. EOL báo hết danh sách; NOP chèn một byte để căn chỉnh option kế tiếp. Vì không gian nhỏ, hai đầu không phải lúc nào cũng mang được mọi option trên cùng một segment. Một thiết bị trung gian cũng có thể loại hoặc sửa option; khi đó packet capture tại một đầu không nhất thiết cho biết chính xác peer đã nhận gì.

## MSS: giới hạn dữ liệu nhận trong mỗi segment

Maximum Segment Size (MSS) là số byte dữ liệu TCP lớn nhất mà **đầu gửi option sẵn sàng nhận trong một segment**. MSS không tính IP header hay TCP header. Một đầu gửi MSS trong SYN để báo giới hạn nhận của mình; peer dùng giới hạn đó khi gửi theo chiều ngược lại. Hai bên không trao đổi để chọn một MSS chung duy nhất.

Giả sử A gửi SYN có MSS 1460. Điều này có nghĩa A báo cho B rằng A có thể nhận tối đa 1460 byte TCP data trong một segment. Nếu đường đi có PMTU 1500 byte và dùng IPv4 cùng TCP header cơ bản, phép tính thông thường là:

| Thành phần | Số byte |
| --- | ---: |
| PMTU của đường đi | 1500 |
| IPv4 header cơ bản | −20 |
| TCP header cơ bản | −20 |
| Còn cho TCP data | 1460 |

MSS option không phải cam kết rằng mọi packet gửi đi sẽ luôn chứa đúng 1460 byte dữ liệu. Sender còn phải tính header thật của segment đó và giới hạn của đường đi. Chẳng hạn, nếu segment mang thêm 12 byte TCP options trên cùng đường IPv4 1500 byte, tối đa còn 1448 byte data: <code>1500 − 20 − (20 + 12)</code>. Nếu đường đi qua PPPoE có MTU 1492, cùng phép tính cho segment đó còn <code>1492 − 20 − 32 = 1440</code> byte. RFC 6691 vì vậy phân biệt giá trị quảng bá trong MSS option với việc giảm phần data khi packet thực tế có IP/TCP options.

Khi SYN không có MSS option, RFC 9293 quy định giá trị send MSS mặc định là 536 byte cho IPv4 hoặc 1220 byte cho IPv6. Đây là giá trị mặc định để hai bên có thể tương tác; nó không cho biết MTU hiện tại của từng link. Cách phát hiện PMTU và xử lý packet quá lớn được giải thích ở [bài Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/).

## Window Scale: biểu diễn receive window lớn hơn 65.535 byte

Trường Window trong TCP header chỉ có 16 bit, nên giá trị ghi trực tiếp tối đa là 65.535 byte. Trên đường truyền có RTT dài và băng thông cao, lượng dữ liệu cần đang bay trên đường có thể lớn hơn nhiều con số đó. Khi cửa sổ nhận bị giới hạn ở 65.535 byte, sender có thể phải chờ ACK dù receiver còn sức chứa.

Window Scale option cho phép hai đầu diễn giải Window field với một hệ số lũy thừa của hai. Mỗi đầu gửi hệ số của mình trong SYN; hệ số đó cho peer biết cách đọc những cửa sổ mà đầu này quảng bá về sau. Hai chiều có thể dùng hệ số khác nhau. Cả hai đầu phải gửi option để bật cơ chế; nếu thiếu, không có scaling cho kết nối. Hệ số dịch từ 0 đến 14; 0 nghĩa là không scale, còn 14 biểu diễn tối đa 65.535 × 2¹⁴ = 1.073.725.440 byte, xấp xỉ 1 GiB. Window field nằm trong SYN và SYN-ACK không được nhân với hệ số.

Ví dụ, nếu một đầu quảng bá hệ số 7 thì giá trị Window bằng 60.000 trong ACK thông thường biểu diễn <code>60.000 × 2⁷ = 7.680.000</code> byte. Hệ số chỉ mở rộng cách ghi receive window. Nó không tăng dung lượng buffer thật, không bỏ giới hạn <code>cwnd</code> do tắc nghẽn và không làm link nhanh hơn. Thông lượng vẫn phụ thuộc vào lượng dữ liệu được phép gửi, RTT, mất gói và các giới hạn khác. [RFC 7323](https://www.rfc-editor.org/rfc/rfc7323.html) quy định Window Scale cùng TCP Timestamps.

## SACK: chỉ ra phần dữ liệu đã đến ngoài thứ tự

ACK cộng dồn cho biết byte kế tiếp mà receiver còn chờ. Nếu receiver đã nhận byte 2000–2999 nhưng chưa nhận byte 1000–1999, ACK vẫn trỏ tới 1000. Chỉ nhìn ACK cộng dồn, sender biết có một chỗ hổng nhưng không biết những vùng phía sau nào đã tới.

Selective Acknowledgment (SACK) bổ sung các dải byte receiver đã nhận thành công:

| Byte range | Kết quả ở receiver |
| --- | --- |
| 0–999 | Đã nhận liên tục |
| 1000–1999 | Còn thiếu |
| 2000–2999 | Đã nhận ngoài thứ tự |

Trong tình huống này, receiver vẫn ACK 1000, đồng thời có thể gửi SACK block <code>[2000, 3000)</code>. Sender có thể giữ lại vùng đã biết là tới nơi và ưu tiên truyền lại <code>[1000, 2000)</code>. Khi phần bị thiếu đến, byte stream mới có thể tiếp tục giao cho ứng dụng theo thứ tự.

Hai bên báo hỗ trợ SACK-Permitted trong SYN; các SACK block được gửi trong những segment sau. Cumulative ACK vẫn cần thiết: nó xác nhận ranh giới liên tục đã nhận, còn SACK mô tả thêm các vùng bên phải ranh giới ấy. Header chỉ có 40 byte cho tất cả options, nên số block có thể gửi trong một segment bị giới hạn. Sender cũng phải có thuật toán recovery biết dùng các block đó; chỉ nhận SACK option không tự quyết định thời điểm hay thứ tự retransmit. RFC 2018 định nghĩa SACK blocks; phần phục hồi mất gói được trình bày trong [bài retransmission và SACK](/vi/notes/network/tcp-retransmission-rto-sack/).

## Timestamps: đo RTT và nhận ra segment cũ

TCP Timestamps option có Kind `8`, dài 10 byte (có thể cần padding tới 12). `TSval` là clock 32-bit không giảm do bên gửi tạo; `TSecr` phản chiếu timestamp gần đây bên kia đã gửi. `TSecr` chỉ hợp lệ khi segment có ACK; nếu không có ACK thì giá trị này nên bằng 0 và receiver phải bỏ qua nó. Hai đồng hồ không phải đồng hồ lịch và không cần đồng bộ. Option chỉ được thương lượng khi cả SYN và SYN-ACK đều có nó; timestamp trong các segment này khởi tạo state PAWS. Sau khi thương lượng thành công, mọi segment không phải RST phải mang option trong suốt connection. Nếu segment thường thiếu option đã được thương lượng, receiver nên âm thầm bỏ segment nhưng không được hủy connection chỉ vì thiếu option. Nếu handshake không thương lượng, option xuất hiện về sau phải được bỏ qua. Xem [RFC 7323 §3.2](https://www.rfc-editor.org/rfc/rfc7323.html#section-3.2) và [§§5.2–5.3](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.2).

Timestamp có hai ứng dụng chính: RTT Measurement (RTTM), được giải thích ở [bài RTT/RTO](/vi/notes/network/tcp-rtt-estimation-rto/), và PAWS (Protection Against Wrapped Sequences). PAWS bảo vệ một connection đang chạy khỏi segment cũ trong **chính connection đó**, khi sequence number 32-bit quay vòng và số cũ có thể trông như còn nằm trong cửa sổ hiện tại.

### PAWS so sánh timestamp theo modulo 32 bit

`TS.Recent` lưu timestamp mà receiver dùng làm mốc gần nhất. Vì timestamp có 32 bit và quay vòng, không thể so sánh chúng như số nguyên thông thường. RFC dùng serial arithmetic unsigned: `s` cũ hơn `t` nếu `0 < (t − s) mod 2³² < 2³¹`. Ví dụ `TS.Recent=0x00000001` và segment mới tới có `TSval=0xFFFFFFFE`: giá trị sau nhìn lớn hơn nếu so thẳng, nhưng nó cũ hơn 3 tick theo phép trừ modulo, nên PAWS nhận ra bản cũ.

Khi segment đến lần đầu, nếu có Timestamps, timestamp của nó cũ hơn `TS.Recent` còn hợp lệ và segment không phải RST, receiver gửi ACK rồi loại segment trước bước kiểm tra sequence-window thông thường. Quy tắc áp dụng cho data lẫn ACK, không chỉ payload. Segment có timestamp chấp nhận được vẫn phải qua kiểm tra sequence/window của TCP. PAWS không bỏ dữ liệu mới chỉ vì nó đến ngoài thứ tự: receiver có thể xếp segment hợp lệ vào buffer. Timestamp chỉ được kiểm tra khi packet đến lần đầu; khi lấp lỗ hổng và giải phóng các segment đã xếp hàng, receiver không kiểm tra timestamp của chúng lần nữa. Đây là thứ tự xử lý được mô tả trong [RFC 7323 §5.3](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.3).

Receiver không thay `TS.Recent` bằng timestamp mới nhất vừa thấy một cách vô điều kiện. RFC lưu thêm `Last.ACK.sent` và chỉ cập nhật khi cả `SEG.TSval >= TS.Recent` lẫn `SEG.SEQ <= Last.ACK.sent`. Điều kiện sequence giữ mốc timestamp phù hợp với ACK receiver đã phát — đặc biệt khi ACK bị delayed hoặc có hole — thay vì để một segment mới đến ngoài thứ tự đổi mốc quá sớm. Khi lỗ hổng được lấp, timestamp của segment làm tiến byte stream được dùng để tiếp tục cập nhật mốc và echo.

`TS.Recent` có thể trở nên cũ nếu connection im lặng đủ lâu để clock phía peer quay vòng bit dấu. Với clock trong khoảng một tick mỗi 1 ms đến một giây theo RFC 7323, thời gian quay bit đó có thể từ 24,8 ngày tới hàng chục nghìn ngày. Do receiver không biết tốc độ clock của peer, RFC yêu cầu cơ chế vô hiệu hóa `TS.Recent` sau hơn 24 ngày idle; nếu kiểm tra PAWS thất bại nhưng state đã hết hạn, segment được chấp nhận và mốc được cập nhật. Đây là xử lý một connection idle dài, không phải timeout áp dụng cho mọi connection.

RFC cũng ràng buộc clock: timestamp phải tăng đơn điệu; không được quá chậm đến mức không tăng trong mỗi 2³¹ byte đã gửi, và nên tăng ít nhất sau mỗi lượng dữ liệu bằng một cửa sổ nhận để RTTM hữu ích. Nó cũng không được quá nhanh đến mức vòng 32-bit ngắn hơn MSL. RFC 7323 chọn nhịp thiết kế khoảng 1 ms–1 giây; đây không phải cam kết mọi OS dùng đúng cùng một clock. Quy tắc wrap, idle và clock nằm trong [RFC 7323 §§5.4–5.5](https://www.rfc-editor.org/rfc/rfc7323.html#section-5.4).

PAWS không thay thế bảo vệ cho **connection incarnation** mới dùng lại cùng địa chỉ/cổng. Chống segment còn sót từ connection cũ vẫn dựa vào quy tắc MSL và vòng đời TCP; RFC nói rõ PAWS một mình không đủ để bỏ qua các quy tắc đó. RST cũng không bị loại chỉ vì TSval cũ: RFC 7323 không áp PAWS lên RST và không cập nhật state từ option của RST; `TSecr` có thể được dùng trong một kiểm tra chấp nhận RST chặt hơn.

PAWS cũng không sửa được mọi lỗi bên dưới TCP. RFC 7323 lưu ý lỗi ghép lại các IP fragment có thể tạo dữ liệu sai dù TCP đã kiểm tra timestamp; vì thế chuẩn yêu cầu TCP implementation có PAWS cũng phải hỗ trợ Path MTU Discovery để tránh IP fragmentation. Cách phát hiện PMTU thấp hơn MTU interface và black hole do packet lớn bị drop nằm ở [bài Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/).

### Timestamp không phải xác thực và có thể làm lộ dấu vết

PAWS dựa trên thứ tự timestamp, không dựa trên bí mật. Một packet giả mạo nhưng lọt được vào cửa sổ và mang TSval ở “tương lai” có thể làm `TS.Recent` nhảy lên, khiến segment hợp lệ sau đó bị xem là cũ. Vì vậy timestamp không phải chữ ký mật mã; kết nối cần chống giả mạo vẫn cần cơ chế xác thực phù hợp.

Timestamp lấy trực tiếp từ đồng hồ hệ thống còn có thể để lộ nhịp hoạt động hoặc giúp fingerprint hệ điều hành. RFC khuyến nghị cộng offset ngẫu nhiên riêng cho mỗi connection. Thứ tự, tổ hợp và padding của TCP options cũng góp phần fingerprint thiết bị; chỉ randomize timestamp không xóa mọi dấu vết. Xem [RFC 7323 §§7–7.1](https://www.rfc-editor.org/rfc/rfc7323.html#section-7) về bảo mật và riêng tư.

## UTO, TCP-AO và các giới hạn không được nhầm

TCP User Timeout Option (UTO) cho phép một đầu quảng bá thời gian mà nó sẵn sàng duy trì kết nối khi dữ liệu đã gửi vẫn chưa được ACK. Giá trị là thông tin gợi ý để peer cân nhắc; nó không ép peer áp dụng cùng một timeout. UTO khác retransmission timeout (RTO): RTO quyết định lúc TCP thử gửi lại một segment, còn user timeout là ngưỡng rộng hơn để quyết định một kết nối có thể bị đóng sau thời gian chờ kéo dài. Hỗ trợ và cách ứng dụng cấu hình phụ thuộc TCP stack.

TCP Authentication Option (TCP-AO) thêm mã xác thực để peer có khóa phù hợp kiểm tra segment. Hai đầu có thể cấu hình master key rồi dẫn xuất traffic key cho kết nối và dùng key identifier khi chuyển khóa; thỏa thuận và phân phối khóa vẫn nằm ngoài option này. TCP-AO có thể bảo vệ tính xác thực/toàn vẹn của segment TCP theo cấu hình, nhưng không mã hóa dữ liệu ứng dụng. TLS bảo vệ dữ liệu ở tầng ứng dụng theo phiên TLS, nhưng không thay thế mọi biện pháp bảo vệ cho TCP header hay điều khiển kết nối.

## Theo dõi options trong packet capture

Khi đọc SYN/SYN-ACK, hãy kiểm tra MSS, Window Scale, SACK-Permitted và Timestamps để biết hai đầu đã trao đổi khả năng gì. Sau khi bắt tay, quan sát Window field cùng hệ số đã thương lượng; tìm ACK có SACK block khi dữ liệu đến ngoài thứ tự. Nếu capture được lấy từ máy đang gửi, tính năng offload của card mạng có thể khiến ranh giới segment nhìn thấy khác với packet thực sự rời interface.

Đừng suy ra từ một option rằng kết nối đã được mã hóa, ứng dụng đã nhận message, hay mọi thiết bị trên đường truyền giữ nguyên option. Mỗi option giải quyết một vấn đề cụ thể trong phạm vi nhất định.

## Tự kiểm tra

**A quảng bá MSS 1460 cho B. Ai đang nói mình có thể nhận tối đa 1460 byte?** A. B dùng giới hạn đó khi chọn số byte data gửi cho A.

**Window bằng 60.000 và scale 7 luôn có nghĩa sender được gửi ngay 7.680.000 byte?** Không. Đó là receive window được biểu diễn sau scaling; sender còn bị giới hạn bởi lượng dữ liệu chưa ACK, <code>cwnd</code> và trạng thái kết nối.

**Receiver báo SACK <code>[2000, 3000)</code> nhưng ACK vẫn bằng 1000 có mâu thuẫn không?** Không. ACK chỉ byte kế tiếp còn thiếu trong vùng liên tục; SACK báo thêm một vùng phía sau đã tới.

## Đọc tiếp

Xem [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/) để tính kích thước packet theo đường đi, rồi đọc [TCP retransmission và SACK](/vi/notes/network/tcp-retransmission-rto-sack/) để theo dõi sender dùng ACK và SACK khi mất dữ liệu.

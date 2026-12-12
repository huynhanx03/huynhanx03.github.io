---
title: "Kiến trúc Internet: datagram, best effort và end-to-end"
category: "Network"
tags: ["network", "internet", "architecture"]
description: "Nắm các quyết định nền tảng của Internet: packet switching, datagram, best effort, message boundary, end-to-end và fate sharing."
updated: 2026-10-29
translationKey: "network/internet-architecture-end-to-end-best-effort"
---

Internet là một mạng của nhiều mạng: nó nối các công nghệ và hệ thống vốn không giống nhau thành một nơi các chương trình có thể trao đổi dữ liệu. Router chuyển datagram theo địa chỉ trong packet thay vì giữ một mạch riêng cho từng cuộc trao đổi. Thiết kế này ưu tiên khả năng liên kết và chia sẻ tài nguyên; đổi lại, độ trễ và chất lượng của một luồng phụ thuộc traffic khác đang dùng chung bottleneck.

## Bài toán kiến trúc Internet cần giải

Internet không được xây như một đường truyền riêng giữa từng cặp máy. Kiến trúc phải nối nhiều mạng độc lập, cho nhiều hoạt động chạy đồng thời, và cho phép mỗi mạng tiếp tục được quản lý riêng. Những mục tiêu khác gồm hỗ trợ nhiều kiểu dịch vụ, giảm công sức để gắn một mạng mới vào, dùng tài nguyên có hiệu quả và có thể theo dõi việc sử dụng chúng.

“Tiếp tục giao tiếp khi mất một mạng hoặc gateway” là mục tiêu về khả năng thích nghi của toàn hệ thống, không phải lời hứa rằng mọi kết nối vẫn nguyên vẹn sau mọi sự cố. Router có thể tìm đường khác nếu còn đường và thông tin định tuyến phù hợp; một kết nối TCP vẫn có thể timeout, còn ứng dụng vẫn cần quyết định có thử lại hay báo lỗi.

## Packet switching và datagram

Trong circuit switching, tài nguyên/đường truyền được dành cho kết nối trong một khoảng thời gian. Packet switching chia dữ liệu thành packet để multiplex traffic theo nhu cầu; queue và router xử lý packet khi chúng tới. Datagram mang thông tin nguồn/đích trong từng packet, nhờ đó core network không cần duy trì trạng thái kết nối như virtual circuit.

Đây là **statistical multiplexing**: mỗi luồng dùng phần dung lượng nó cần tại thời điểm gửi. Giả sử một link có 10 Mb/s và hai ứng dụng thỉnh thoảng cùng cần 8 Mb/s. Khi chỉ một ứng dụng gửi, nó có thể dùng gần hết link; nếu cả hai gửi cùng lúc, tổng 16 Mb/s vượt khả năng phục vụ và queue tăng. Chia cố định link thành hai phần 5 Mb/s làm dịch vụ dễ dự đoán hơn, nhưng bỏ phí 3 Mb/s khi một bên im lặng còn bên kia cần 8 Mb/s. Packet switching tận dụng lúc rảnh tốt hơn, đổi lại queue có thể làm tăng độ trễ hoặc tràn và làm rơi packet.

Đổi lại, datagram có thể mất, trùng, đến sai thứ tự hoặc đi đường khác nhau. IP cung cấp best-effort delivery: router cố chuyển packet nhưng không hứa reliable, ordered delivery. TCP hoặc ứng dụng có thể bổ sung những semantics cần thiết ở endpoint.

### Datagram khác mạng connection-oriented như thế nào?

Một mạng **virtual circuit** có thể thiết lập kết nối trước khi gửi dữ liệu. Mỗi packet mang nhãn ngắn để switch tra trạng thái per-connection, và signaling tạo/xóa trạng thái trên đường đi. Trong mạng **datagram**, mỗi packet mang thông tin địa chỉ nguồn/đích đủ để mạng tự chuyển tiếp; router không cần lưu trạng thái riêng cho từng cuộc trao đổi. Cách này giảm phụ thuộc vào việc thiết lập một đường cố định và giúp mạng lõi đơn giản hơn, đổi lại mỗi datagram mang địa chỉ và việc tin cậy/thứ tự thường được xử lý ở endpoint. “Connectionless” ở IP không có nghĩa ứng dụng không thể dùng transport connection như TCP.

## Best effort, phát hiện lỗi và điều khiển tốc độ

**Best effort** không có nghĩa mạng bỏ qua lỗi. Link có thể phát hiện lỗi bit bằng checksum/CRC và loại frame hỏng; một số link còn sửa một phần lỗi. Nhưng IP không hứa retransmit datagram bị mất, loại bản sao trùng hay sắp lại thứ tự. Nếu ứng dụng cần reliable delivery, có thể dùng TCP hoặc tự xây semantics phù hợp; retransmission ở tầng thấp có thể hỗ trợ hiệu năng nhưng không thay thế hoàn toàn xác nhận đầu cuối.

**Error control** xử lý hỏng/mất dữ liệu; **flow control** điều chỉnh tốc độ để bên gửi không đẩy dữ liệu nhanh hơn khả năng bên nhận tiêu thụ. Trong Internet, IP thường không điều tiết tốc độ giữa hai ứng dụng. TCP thực hiện kiểm soát luồng đầu cuối; **congestion control** lại điều chỉnh tốc độ khi đường truyền chung bị quá tải. Hai cơ chế đều có thể làm sender chậm lại, nhưng một bên bảo vệ khả năng nhận của peer, bên kia bảo vệ mạng trên đường đi. UDP không tự cung cấp flow control, reliability hay congestion control; ứng dụng dùng UDP phải tự chọn phần nào cần và cách làm an toàn.

Với lưu lượng UDP đi qua Internet, congestion control không chỉ là một tiện ích tùy chọn. Ứng dụng hoặc tunnel phải có cách phản ứng phù hợp với tình trạng đường truyền để không làm nghẽn thêm và chiếm băng thông quá mức; [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html) đưa ra hướng dẫn theo loại lưu lượng.

## Khi một datagram bị mất, tầng nào biết?

Giả sử chương trình gửi ba bản ghi `A`, `B`, `C` qua một đường truyền đang quá tải. Một router có queue đầy nên bỏ packet chứa `B`, còn `A` và `C` vẫn đến đích. Cùng một lần mất packet tạo ra kết quả khác nhau tùy transport:

| Hành vi | UDP | TCP |
| --- | --- | --- |
| Ứng dụng gửi bản ghi | Mỗi lần gửi tạo một datagram; ranh giới bản ghi được giữ. | Dữ liệu đi vào một byte stream; ứng dụng phải tự đóng khung bản ghi. |
| Packet chứa `B` bị bỏ | UDP không tự gửi lại hay sắp thứ tự. Ứng dụng có thể nhận `A` và `C`; nếu cần phát hiện thiếu `B`, nó phải gắn số thứ tự hoặc mã bản ghi. | Khi kết nối còn hoạt động, TCP phát hiện khoảng byte còn thiếu và thử truyền lại. Dữ liệu phía sau khoảng trống có thể phải chờ, nên mất packet làm tăng độ trễ. |
| Điều đã được xác nhận | Nhận được một datagram không chứng minh các datagram khác đã đến. | TCP ACK xác nhận byte ở tầng TCP, không chứng minh ứng dụng đích đã xử lý hay lưu thao tác. |

Nếu client gửi yêu cầu cập nhật rồi timeout trước khi nhận phản hồi, hai khả năng vẫn còn: server chưa nhận yêu cầu, hoặc đã xử lý nhưng phản hồi bị mất. TCP không thể tự phân biệt chúng vì TCP chỉ cung cấp luồng byte. Nếu việc thử lại có thể tạo tác dụng phụ lặp, giao thức ứng dụng cần request ID, thao tác idempotent hoặc cách hỏi trạng thái; không thể suy ra “đúng một lần” từ việc dùng TCP.

## Message boundary khác byte stream

Datagram thường giữ ranh giới message; một lần gửi ứng dụng tương ứng một đơn vị nhận (trong giới hạn protocol). TCP là byte stream: nhiều lần write có thể được gộp, hoặc một write bị chia thành nhiều lần read. Nếu ứng dụng cần framing, nó phải định nghĩa độ dài, delimiter hoặc cấu trúc record của riêng mình.

## End-to-end và fate sharing

End-to-end argument nói một số chức năng như xác nhận ứng dụng đã nhận đúng dữ liệu chỉ endpoint mới có đủ thông tin để làm hoàn chỉnh. Mạng trung gian vẫn có thể cung cấp kiểm tra lỗi hay retransmission để cải thiện hiệu năng, nhưng không thay thế xác nhận ở ứng dụng khi correctness quan trọng.

Fate sharing đặt state cần cho một phiên giao tiếp ở endpoint: nếu endpoint còn tồn tại, lỗi tạm thời trong mạng không nhất thiết phá hủy toàn bộ state của phiên. Cách chọn nơi đặt state là trade-off giữa độ tin cậy, latency, hiệu năng và khả năng quản trị.

Nguyên tắc này không cấm router hoặc link cung cấp sửa lỗi, retransmission hay bảo mật. Những chức năng cục bộ có thể giảm lỗi và độ trễ; nhưng chỉ ứng dụng biết đầy đủ ý nghĩa thao tác để xác nhận điều nó thực sự cần, chẳng hạn một giao dịch đã được xử lý hay chưa.

## Internet, internet riêng và Web

Trong thuật ngữ của sách, **internet** viết thường là nhiều mạng được nối bằng một bộ giao thức chung; **Internet** viết hoa là mạng toàn cầu dùng TCP/IP. Một **intranet** là internet riêng trong một tổ chức. **Extranet** mở một phần tài nguyên cho đối tác được phép. VPN có thể tạo đường hầm để truy cập từ xa, nhưng bản thân VPN không quyết định ai được quyền đọc từng tài nguyên.

**World Wide Web** là một hệ thống ứng dụng chạy trên Internet, gồm trình duyệt, máy chủ, HTTP và các định danh như URL. Web rất phổ biến nên đôi khi bị gọi nhầm là Internet; Internet còn chở DNS, email, SSH, đồng bộ dữ liệu và nhiều giao thức khác.

## Kiến trúc nền không tự xác thực hay mã hóa

Địa chỉ nguồn trong IP giúp định tuyến phản hồi, nhưng một packet không tự chứng minh máy gửi thật sự sở hữu địa chỉ đó. Kẻ gửi có thể giả mạo địa chỉ nguồn trong một số tình huống; đó là một lý do cần lọc nguồn và xác thực ở giao thức phù hợp. Các giao thức Internet ban đầu cũng không mặc định mã hóa nội dung. Mã hóa Wi‑Fi bảo vệ một chặng truy cập, không tự bảo vệ dữ liệu trên toàn đường đi; TLS hoặc một cơ chế end-to-end khác cần bảo vệ nội dung giữa hai endpoint khi ứng dụng yêu cầu.

DoS làm cạn tài nguyên như băng thông, queue, CPU hoặc bảng trạng thái; DDoS phối hợp nhiều máy gửi để tăng áp lực. Đây là giới hạn kiến trúc và vận hành cần được xử lý bằng nhiều lớp, không phải chỉ bằng một giao thức. Bài [nền tảng bảo mật mạng](/vi/notes/network/network-security-foundations-tls/) đi sâu vào xác thực, TLS và phạm vi bảo vệ.

## Tự kiểm tra

**Best effort nghĩa router không làm gì để chuyển packet?** Không; nó cố chuyển nhưng không cam kết giao thành công.

**TCP giữ ranh giới từng lần `write`?** Không.

**End-to-end có nghĩa tầng dưới không được làm reliability?** Không; tầng dưới có thể hỗ trợ performance, nhưng ứng dụng cần xác nhận semantics của chính nó.

**Client gửi yêu cầu qua TCP, chờ quá hạn và không thấy phản hồi. Có thể kết luận server chưa xử lý không?** Không. Byte có thể đã tới server và thao tác có thể đã chạy trước khi phản hồi bị mất. ACK TCP chỉ xác nhận byte với tầng TCP ở peer; ứng dụng cần phản hồi có ý nghĩa và quy tắc retry an toàn.

## Đọc tiếp

Các tầng giao thức chia trách nhiệm giữa link, IP, transport và ứng dụng; encapsulation cho phép mỗi tầng xử lý phần việc của mình. Đọc tiếp [TCP như một byte stream](/vi/notes/network/tcp-service-byte-stream/) và [UDP như các datagram](/vi/notes/network/udp-datagrams-and-design/) để xem hai hợp đồng transport khác nhau được triển khai ra sao.

## Nguồn

- W. Richard Stevens và Kevin R. Fall, *TCP/IP Illustrated, Volume 1*, ấn bản 2, chương 1, §§1.1–1.5, tr. 2–22 — packet switching, best effort, flow/congestion control, end-to-end, fate sharing và các hợp đồng transport.
- [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html) — TCP cung cấp byte stream tin cậy, có thứ tự; ACK và retransmission thuộc tầng TCP.
- [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html) — UDP tối giản và trách nhiệm congestion control của ứng dụng.
- J. H. Saltzer, D. P. Reed và D. D. Clark, [“End-to-End Arguments in System Design”](https://web.mit.edu/Saltzer/www/publications/endtoend/endtoend.pdf), 1984 — lập luận đặt một số bảo đảm ở ứng dụng vì chỉ ứng dụng biết đầy đủ ý nghĩa thao tác.

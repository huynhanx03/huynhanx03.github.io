---
title: "NAT traversal: STUN kiểm tra, ICE chọn đường, TURN chuyển tiếp"
category: "Network"
tags: ["network", "nat", "stun", "turn", "ice", "webrtc"]
description: "Theo một phiên NAT traversal từ địa chỉ ứng viên, STUN check và TURN allocation đến cặp ICE được chọn; hiểu cả state, xác thực và điểm dễ thất bại."
updated: 2026-10-29
translationKey: "network/nat-traversal-stun-turn-ice"
---

Hai ứng dụng nằm sau NAT cần gửi dữ liệu trực tiếp cho nhau. Mỗi bên thường chỉ biết địa chỉ cục bộ của mình; NAT và firewall ở giữa có thể tạo mapping, giới hạn nguồn được phép gửi ngược lại, hoặc thay đổi hành vi theo đích. Vì vậy một server bên ngoài nhìn thấy địa chỉ nào chưa đủ để kết luận peer có thể gửi tới địa chỉ đó.

**ICE** giải quyết bài toán bằng cách tạo nhiều địa chỉ ứng viên, thử các cặp đường đi thực tế, rồi chọn một cặp đã được kiểm tra. **STUN** giúp khám phá địa chỉ quan sát được và mang các thông điệp kiểm tra. **TURN** cấp một địa chỉ relay làm phương án khi hai endpoint không thể trao đổi trực tiếp. Signaling của ứng dụng chuyển candidate và credential giữa hai peer; nó không tự mở firewall và thường không mang media.

## Bốn loại địa chỉ ứng viên

Candidate mô tả transport address (IP, port, transport) cùng metadata như type, priority, foundation và component. Endpoint có thể dùng candidate để nhận dữ liệu. Trong ICE được mô tả ở RFC 8445, connectivity check dùng UDP.

| Candidate | Được tạo từ đâu? | Điều cần nhớ |
| --- | --- | --- |
| **Host** | Interface hoặc socket cục bộ của endpoint | Có thể là địa chỉ private hoặc một interface khác; peer trên Internet có thể không định tuyến tới nó. |
| **Server-reflexive** | STUN server phản hồi địa chỉ/port mà nó quan sát được từ request | Đó là mapping trên đường tới server STUN. NAT có thể tạo mapping khác khi đích là peer. |
| **Relayed** | TURN server cấp địa chỉ nhận trên relay | Peer gửi tới relay; server chuyển packet tới endpoint sở hữu allocation. Đổi lại là băng thông và một hoặc nhiều chặng thêm. |
| **Peer-reflexive** | ICE suy ra từ địa chỉ mapped không khớp candidate đã biết trong một check | Candidate này được phát hiện khi kiểm tra kết nối, không nhất thiết có trong danh sách trao đổi ban đầu. |

Candidate còn có **priority** để xếp hạng và **foundation** để nhận diện các candidate có chung nguồn tạo đường. Priority không bảo đảm một đường sẽ hoạt động; chỉ connectivity check mới xác nhận đường đi và phản hồi ở thời điểm đó.

## STUN cho biết server nhìn thấy gì?

Một STUN message có header nhị phân 20 byte: message type, độ dài, magic cookie và transaction ID 96 bit. Type mã hóa method cùng class như request, success response, error response hoặc indication. Phần sau chứa các attribute dạng Type-Length-Value; request và response dùng transaction ID để ghép đúng một giao dịch.

### Đọc cấu trúc và khả năng tương thích của attribute

Mỗi attribute có `Type` 16 bit, `Length` 16 bit và `Value`. `Length` chỉ đếm byte của value, không tính byte đệm. Attribute tiếp theo phải bắt đầu ở biên 4 byte: nếu value dài 5 byte, sender thêm 3 byte đệm để tổng vùng value chiếm 8 byte; sender đặt byte đệm bằng 0 và receiver bỏ qua chúng. Nếu một type xuất hiện nhiều lần, receiver ít nhất chỉ cần xử lý lần đầu; các bản lặp sau có thể bị bỏ qua nếu định nghĩa attribute không yêu cầu khác.

Bit của type cho biết agent có thể bỏ qua một extension chưa biết hay không:

| Khoảng type | Nghĩa | Khi agent chưa hiểu attribute |
| --- | --- | --- |
| `0x0000–0x7FFF` | Comprehension-required | Không thể xử lý message thành công mà bỏ qua attribute này. |
| `0x8000–0xFFFF` | Comprehension-optional | Phải bỏ qua attribute chưa biết rồi tiếp tục xử lý message. |

Hành động cụ thể còn phụ thuộc message class:

| Nơi có attribute bắt buộc chưa biết | Hành động theo RFC 8489 |
| --- | --- |
| Request | Server trả `420 Unknown Attribute`; `UNKNOWN-ATTRIBUTES` liệt kê type chưa hiểu. |
| Indication | Agent bỏ indication; không có response để báo lỗi. |
| Success response | Client bỏ response và xem transaction thất bại. |
| Error response | Client cũng xem transaction thất bại; không cố đoán ý nghĩa của lỗi. |

Ví dụ, giả sử agent gửi request có type `0x1234` mà server chưa triển khai. Bit cao của type bằng 0 nên đây là attribute bắt buộc; server trả 420 và ghi `0x1234` vào `UNKNOWN-ATTRIBUTES`. Nếu một request có type `0x9234` chưa biết, bit cao bằng 1 nên server bỏ qua attribute đó và vẫn xét các phần còn lại. Không thể chỉ nhìn thấy lỗi 420 trên capture rồi kết luận NAT hỏng: lỗi có thể cho biết hai agent không cùng hiểu extension được gửi.

### Đọc attribute và phản hồi lỗi

Một số attribute quan trọng nằm trong message trả lời, không phải packet IP:

| Attribute | Dùng để làm gì? | Điều cần phân biệt |
| --- | --- | --- |
| `MAPPED-ADDRESS` | Mang địa chỉ/port được quan sát dưới dạng nhị phân trực tiếp. | RFC 8489 giữ nó để tương thích với client classic STUN; `XOR-MAPPED-ADDRESS` là dạng thường dùng hiện nay. |
| `ERROR-CODE` và `UNKNOWN-ATTRIBUTES` | Cho biết lớp/mã lỗi và liệt kê attribute bắt buộc mà server không hiểu. | Với attribute bắt buộc chưa biết, server trả `420 Unknown Attribute`; attribute optional chưa biết được bỏ qua. |
| `REALM` và `NONCE` | Tham gia challenge của xác thực credential dài hạn. | Client dùng realm để chọn credential và nonce để tạo request mới; password không được gửi nguyên văn. |
| `ALTERNATE-SERVER` | Đưa địa chỉ server khác khi usage hỗ trợ chuyển hướng `300 Try Alternate`. | Đây là quyết định của STUN usage; nó không có nghĩa server mới sẽ mở được đường qua NAT. |
| `MESSAGE-INTEGRITY` / `MESSAGE-INTEGRITY-SHA256` | Mang HMAC để kiểm tra tính toàn vẹn của message theo credential. | Bảo vệ message, không mã hóa payload ứng dụng. |
| `FINGERPRINT` | CRC-32 được biến đổi bằng magic constant; nếu có thì nằm cuối message. | Giúp phân biệt STUN với một số protocol khác; CRC không phải MAC và không xác thực người gửi. |
| `SOFTWARE` | Cho biết phần mềm gửi message. | Hữu ích khi chẩn đoán nhưng có thể để lộ phiên bản sản phẩm. |

Như vậy, thấy `FINGERPRINT` không đồng nghĩa message đã được bảo vệ. Cần một cơ chế xác thực và `MESSAGE-INTEGRITY` phù hợp với STUN usage; còn bí mật nội dung vẫn thuộc lớp mã hóa ứng dụng.

### Transport quyết định cách xử lý mất response

STUN có thể chạy trên UDP, TCP, TLS-over-TCP hoặc DTLS-over-UDP tùy usage. Với UDP và DTLS-over-UDP, client truyền lại request theo timer nếu response bị mất; RFC 8489 khuyến nghị `RTO` ban đầu ít nhất 500 ms, trừ khi usage có cơ chế định thời khác hoặc môi trường có đặc tính đã biết. Khoảng chờ tăng gấp đôi sau mỗi lần thử. Indication không yêu cầu response nên không được truyền lại theo cơ chế đó. Với TCP/TLS-over-TCP, TCP xử lý retransmission; STUN chỉ đánh dấu transaction thất bại nếu kết nối hoặc response timeout. Vì vậy “không thấy response” chưa chứng minh server chưa nhận request. Usage cụ thể mới quyết định transport nào được phép, giới hạn message và keepalive cần thiết.

Endpoint gửi STUN Binding Request tới server. Response thường có `XOR-MAPPED-ADDRESS`, cho biết IP và port nguồn mà server quan sát được. Giá trị được XOR với magic cookie; với IPv6, phép XOR còn dùng transaction ID. Đây chỉ là cách mã hóa trường địa chỉ trong message, **không phải mã hóa bảo mật**.

Ví dụ, socket gửi từ `10.0.0.8:5000` nhưng STUN server thấy `203.0.113.10:62000`. Endpoint có thể tạo server-reflexive candidate từ địa chỉ quan sát đó. Nhưng NAT có thể dùng mapping endpoint-dependent hoặc filtering chặt: mapping tới STUN server không nhất thiết giống mapping tới peer, và phản hồi từ một peer chưa được cho phép có thể bị loại.

Địa chỉ quan sát được còn phụ thuộc server nằm ở đâu so với các lớp NAT. Trong Hình 7-7 của *TCP/IP Illustrated*, client B đi qua hai NAT: server S1 ở phía Internet thấy `203.0.113.100`, còn server S2 nằm giữa hai NAT thấy `10.0.1.1`. Cả hai địa chỉ đều đúng với góc nhìn của server tương ứng; không có một địa chỉ “public” duy nhất mà mọi server đều thấy. Nếu các NAT tạo mapping độc lập với endpoint, việc trao đổi địa chỉ quan sát được có thể đủ để hai phía thử hole punching. Nếu mapping hoặc filtering phụ thuộc đích, địa chỉ S1 quan sát chưa chắc dùng được với peer. Vì thế candidate chỉ có nghĩa trong đường đã đo; ICE vẫn phải kiểm tra cặp thực tế.

RFC 5780 mô tả extension thử thêm server address/port để khảo sát NAT có đổi mapping hoặc lọc theo endpoint hay không. Các attribute như `RESPONSE-ORIGIN` và `OTHER-ADDRESS` giúp đọc server nào nhận request và server thay thế nào có thể được thử. Đây là công cụ khảo sát có hỗ trợ phụ thuộc server/NAT; kết quả ở một thời điểm và một đường không bảo đảm kết quả ở đường tới peer. ICE vẫn phải kiểm tra candidate pair thật.

Vì thế STUN giải đáp câu hỏi **“server này nhìn thấy địa chỉ nguồn nào?”**, không giải đáp câu hỏi **“peer kia có thể trao đổi packet với tôi không?”**. STUN không tự tạo relay và cũng không phải lệnh mở port trên NAT.

ICE connectivity check cũng dùng STUN Binding Request, nhưng khác truy vấn Binding đơn giản: hai peer đã trao đổi username fragment và credential qua signaling. Nếu A gửi check cho B, `USERNAME` ghép `ufrag` của B trước `ufrag` của A, ngăn bằng dấu `:`; message-integrity dùng credential mà B đã cấp cho A. B dùng thông tin đó để chọn credential đúng rồi kiểm tra HMAC của message. Credential ngắn hạn và role của ICE giúp bảo vệ check khỏi request giả mạo ngoài phiên; vì credential đi qua signaling, signaling cũng cần được bảo vệ. STUN/ICE check không mã hóa payload ứng dụng; nếu cần bí mật nội dung, lớp ứng dụng hoặc media phải tự bảo vệ.

## TURN cấp một đường relay có state

Khi cần relay, endpoint gửi `Allocate` tới TURN server. Server tạo allocation, gắn nó với đường client–server và relay address, rồi lưu thời hạn cùng các trạng thái liên quan. Allocation mới tạo có danh sách permission và channel binding rỗng; client tạo từng permission hoặc binding riêng sau đó. Response thành công trả `XOR-RELAYED-ADDRESS`; đó là candidate mà peer có thể gửi tới.

Một lần cấp allocation thường diễn ra như sau:

1. Client gửi Allocate Request. Nếu server yêu cầu xác thực và request chưa có credential hợp lệ, server gửi challenge `401` kèm `REALM` và `NONCE`.
2. Client gửi lại request với credential và message-integrity. Server kiểm tra, cấp relay address và trả thời hạn allocation.
3. Client tạo permission cho địa chỉ peer cần liên lạc. Permission giới hạn nguồn có thể gửi packet vào relay.
4. Client truyền dữ liệu qua TURN bằng `Send Indication`; nếu thiết lập `ChannelBind`, có thể dùng `ChannelData` với ít overhead hơn.
5. Client định kỳ gửi `Refresh` để giữ allocation. Gửi application data không tự làm mới allocation.

### Phân biệt challenge `401` và nonce cũ `438`

Hai response này không có cùng nghĩa. Với long-term credential, `401` có thể là challenge đầu tiên: server gửi `REALM` và `NONCE` để client tạo request mới có credential và `MESSAGE-INTEGRITY`. Nếu server trả `401` tiếp cho request đã ký, cần kiểm tra username, password, realm hoặc thuật toán; gửi lại nguyên request với cùng credential không sửa được lỗi xác thực.

`438 Stale Nonce` nói rằng nonce trong request không còn hợp lệ — server có thể hết hạn hoặc chủ động thu hồi nonce. Server trả nonce mới, client tạo transaction mới, chép nonce mới vào request và tính lại message integrity. Đây không tự nó chứng minh password sai.

| Trả lời | Ý nghĩa | Bước tiếp theo của client |
| --- | --- | --- |
| `401` với `REALM`/`NONCE` | Server cần challenge hoặc không chấp nhận thông tin xác thực đã nhận. | Tạo transaction mới với credential phù hợp và integrity được tính từ nội dung mới; nếu vẫn 401, kiểm tra credential/realm/thuật toán thay vì lặp vô hạn. |
| `438` với nonce mới | Nonce cũ hết hiệu lực hoặc bị thu hồi. | Bắt buộc thử lại bằng nonce trong response, giữ đúng realm/username theo cơ chế xác thực và tính lại integrity. |

Luồng mẫu: `Allocate` chưa xác thực → `401(REALM, NONCE)` → `Allocate` có credential → có thể `438(NONCE mới)` nếu nonce đã hết hạn → `Allocate` mới ký theo nonce mới. RFC 8489 đặt quy tắc retry cho STUN long-term authentication; TURN dùng cơ chế này cho các request điều khiển cần xác thực.

TURN tách ba loại state thường bị gộp nhầm:

| State | Định danh chính | Hết hạn mặc định theo RFC 8656 | Dùng để làm gì? |
| --- | --- | ---: | --- |
| **Allocation** | Đường client–server và relay transport address | 600 giây | Giữ địa chỉ relay và trạng thái chuyển tiếp của client. |
| **Permission** | Địa chỉ IP của peer trong allocation | 300 giây | Cho phép packet từ IP đó được relay tới client. Port không được dùng làm khóa của permission. |
| **Channel binding** | Channel number gắn với transport address của peer | 600 giây; làm mới bằng `ChannelBind` | Cho phép dùng message `ChannelData` gọn hơn thay cho cặp Send/Data Indication. |

Các giá trị là mặc định của RFC; server có thể áp dụng chính sách lifetime trong giới hạn protocol. Permission hết hạn thì allocation vẫn có thể còn, nhưng server không chuyển packet từ peer có IP đó. `ChannelBind` cũng làm mới permission tương ứng; vì permission chỉ sống 300 giây còn channel binding sống 600 giây, client phải làm mới permission thường xuyên hơn. Sau khi binding hết hạn, client chờ thêm 5 phút trước khi gán lại channel number hoặc peer address đó cho một binding khác để tránh nhầm dữ liệu đến muộn. Allocation hết hạn thì relay address không còn được giữ. Đây là các nguyên nhân khác nhau khiến một phiên đang chạy đột nhiên im lặng.

Một allocation được nhận diện bằng 5-tuple của endpoint client, địa chỉ/port server và transport giữa hai bên; đổi source port hoặc interface có thể khiến request không còn khớp allocation cũ. Một allocation có thể phục vụ nhiều peer, nhưng mỗi peer vẫn cần permission phù hợp; channel binding gắn riêng channel với peer transport address.

Một `Send Indication` mang peer address cùng application data đến TURN server; server gửi datagram tới peer. Theo chiều ngược lại, server chỉ nhận và chuyển packet từ peer nếu allocation có permission phù hợp. `ChannelBind` gắn một channel number với peer transport address; sau đó `ChannelData` giảm overhead cho luồng lặp lại. Permission vẫn là lớp kiểm soát nguồn, không biến relay thành một đường mở tự do.

### Transport tới TURN server khác transport relay tới peer

Hai chặng có thể dùng transport khác nhau. TURN base dùng `REQUESTED-TRANSPORT` để chọn transport từ relay server tới peer; RFC 8656 định nghĩa UDP cho chặng này. Trong khi đó, client có thể nói chuyện với TURN server qua UDP hoặc TCP, và có thể bọc chặng client–server bằng TLS-over-TCP hoặc DTLS-over-UDP. Bọc TLS chỉ bảo vệ chặng tới relay, không thay cho mã hóa end-to-end giữa hai ứng dụng.

| Phần mở rộng | Thay đổi gì? | Khi nào có ý nghĩa? |
| --- | --- | --- |
| RFC 6062, TCP allocations | Cho phép relay một TCP stream tới peer. Client mở allocation qua TCP/TLS; server tạo kết nối tới peer, rồi client dùng `ConnectionBind` để ghép stream dữ liệu. | Ứng dụng chỉ có thể dùng TCP; đây là TCP ở chặng relay–peer, không chỉ là TURN control chạy trên TCP. |
| RFC 6156 và RFC 8656, địa chỉ IPv4/IPv6 | Cho phép chọn relay address IPv4 hoặc IPv6; RFC 8656 còn định nghĩa dual allocation để xin cả hai family trong cùng một allocation. | Client cần candidate phù hợp với mạng của từng peer, hoặc muốn giữ đồng thời hai đường IPv4 và IPv6. |

### Yêu cầu relay IPv4, IPv6 hoặc cả hai

Địa chỉ client dùng để nói chuyện với TURN server và địa chỉ relay mà peer nhìn thấy là hai việc khác nhau. `REQUESTED-ADDRESS-FAMILY` chọn family của relay address; nó không đổi family của kết nối client–server. Attribute này có giá trị `0x01` cho IPv4 hoặc `0x02` cho IPv6. Nếu bỏ attribute, server mặc định cấp relay address IPv4; nếu server không hỗ trợ IPv4 thì request lỗi `440 Address Family not Supported`, chứ client không được hiểu sự im lặng đó là server sẽ tự chọn IPv6.

| Mục tiêu | Attribute trong Allocate | Kết quả mong đợi |
| --- | --- | --- |
| Chỉ lấy relay IPv4 | Bỏ `REQUESTED-ADDRESS-FAMILY` (mặc định IPv4), hoặc yêu cầu `0x01` | Một `XOR-RELAYED-ADDRESS` IPv4. |
| Chỉ lấy relay IPv6 | `REQUESTED-ADDRESS-FAMILY=0x02` | Một `XOR-RELAYED-ADDRESS` IPv6; family không được hỗ trợ thì server trả lỗi `440`. |
| Lấy cả IPv4 và IPv6 | `ADDITIONAL-ADDRESS-FAMILY=0x02` | Server tạo dual allocation và trả hai `XOR-RELAYED-ADDRESS`, mỗi family một địa chỉ. |

`ADDITIONAL-ADDRESS-FAMILY` chỉ nhận giá trị IPv6 (`0x02`): ý nghĩa của nó là “cấp thêm IPv6 bên cạnh IPv4 mặc định”, không phải “chọn một family tùy ý”. Không gửi đồng thời attribute này với `REQUESTED-ADDRESS-FAMILY`. Nếu server chỉ cấp được một nửa dual allocation, nó có thể trả Allocate thành công với một relay address và kèm `ADDRESS-ERROR-CODE` cho family còn thiếu; mã `440` nghĩa là server/policy không hỗ trợ family đó, còn `508` nghĩa là thiếu tài nguyên. Nếu không tạo được allocation nào, server có thể trả lỗi `508` cho toàn request. Khi nhận `440`, client không được thử lại family đó với server này; với `508` cho một family, client nên chờ ít nhất một phút trước khi xin thêm allocation của family ấy.

Hai relay address của dual allocation vẫn thuộc cùng allocation và cùng đường điều khiển client–server, nhưng mỗi địa chỉ có thời hạn, permission và channel binding riêng. Vì vậy, client có thể Refresh một family bằng `REQUESTED-ADDRESS-FAMILY`; family được nêu phải là family đã cấp và chưa bị xóa, nếu không server trả `443 Peer Address Family Mismatch`. Refresh không có attribute này áp dụng cho mọi family hiện còn. Đặt `LIFETIME=0` cùng family tương ứng sẽ xóa riêng relay address đó mà không buộc phải xóa phần còn lại.

Một số tổ hợp request bị cấm để server không phải đoán ý client: không đặt `REQUESTED-ADDRESS-FAMILY` cùng `ADDITIONAL-ADDRESS-FAMILY`; không dùng `RESERVATION-TOKEN` cùng một trong hai attribute chọn family; và không kết hợp `ADDITIONAL-ADDRESS-FAMILY` với `EVEN-PORT` có bit `R=1`. Đây là lý do các option chọn địa chỉ và giữ chỗ port cần được xem như những yêu cầu allocation có quan hệ với nhau, không phải các cờ độc lập.

### TCP allocation: tách control khỏi từng luồng dữ liệu

RFC 6062 mở rộng TURN để relay TCP. Mỗi transport address được cấp có một **control connection** tới TURN server, chỉ mang thông điệp TURN để quản lý allocation và mở luồng. Mỗi kết nối tới một peer có một cặp **data connection** riêng: một TCP connection từ client tới server và một connection từ server tới peer. Hình 1 của RFC vẽ một control connection quản lý hai cặp data connection tới hai peer; các peer không bị ghép chung vào một TCP stream. Sau `ConnectionBind`, server chuyển byte ứng dụng nguyên dạng giữa đúng hai đầu của cặp đó. Client không thể xin TCP allocation bằng UDP: nó mở control connection bằng TCP hoặc TLS, rồi gửi Allocate với `REQUESTED-TRANSPORT=TCP` (giá trị protocol number 6). Các tùy chọn `DONT-FRAGMENT`, `EVEN-PORT` và `RESERVATION-TOKEN` không áp dụng cho allocation này.

Giả sử A muốn mở TCP tới B qua TURN. A và B đã trao đổi candidate qua signaling. A cần permission cho IP của B nếu B sẽ chủ động kết nối ngược vào relay; permission đó phục vụ chiều peer-khởi-tạo, còn `Connect` là thủ tục riêng để A yêu cầu server mở kết nối đi tới B.

| Bước | Thông điệp hoặc kết nối | State sau bước đó |
| --- | --- | --- |
| 1 | A gửi `Connect` trên control connection, kèm `XOR-PEER-ADDRESS=B`. | Server kiểm tra allocation, địa chỉ, chính sách và xem có Connect đang chạy hoặc đang mở cho đúng peer address chưa. Permission được kiểm tra khi peer chủ động kết nối vào relay. |
| 2 | TURN server mở TCP từ relay transport address tới B. | Nếu lỗi hoặc timeout, server trả `447 Connection Timeout or Failure`; thời gian thử của server ít nhất 30 giây. Cùng peer address không được mở song song hoặc lặp khi kết nối cũ còn pending/active (`446`). |
| 3 | Server trả `Connect Success` cùng `CONNECTION-ID` duy nhất. | Kết nối server–B đang chờ client bind; server có thể đệm data và phải đóng nó nếu không có bind trong 30 giây. |
| 4 | A mở một TCP connection mới tới cùng địa chỉ TURN server, dùng local transport address khác, rồi gửi `ConnectionBind` với ID vừa nhận. | Server ghép connection mới của A với TCP stream tới B. Xác thực dùng cùng phương thức và credential như control connection. |
| 5 | Hai bên trao đổi byte qua data connection. | Server chuyển stream nguyên dạng, không đóng gói thêm TURN message. TCP flow control truyền ngược áp lực khi bên nhận đọc chậm. |

Các lỗi giúp xác định state nào chưa được tạo:

| Kết quả | Nguyên nhân theo RFC 6062 | Điều xảy ra tiếp |
| --- | --- | --- |
| `437 Allocation Mismatch` | `Connect` đến trên control connection không có allocation tương ứng | Không có relay connection để mở. |
| `400 Bad Request` | Thiếu hoặc sai peer address; hoặc `ConnectionBind` thiếu ID/ID không còn trỏ tới kết nối đang chờ | Sửa request/state trước khi thử lại. |
| `403 Forbidden` | Chính sách cục bộ của server không cho phép kết nối | Đây là quyết định policy, không phải bằng chứng NAT đã chặn TCP. |
| `446 Connection Already Exists` | Cùng allocation đã có Connect tới peer address đó đang chạy, pending hoặc active | Không tạo thêm một stream song song tới cùng địa chỉ. |
| `447 Connection Timeout or Failure` | Server không mở được TCP tới peer hoặc lần thử timeout | Server chờ ít nhất 30 giây; client nếu thử lại cùng peer address phải đợi ít nhất 10 giây. |

Mỗi allocation chỉ tạo tối đa một connection tới cùng peer transport address tại một thời điểm. Sau khi `Connect` thành công, ID phải gắn với một pending connection còn tồn tại; nếu `ConnectionBind` không tới trong 30 giây, server đóng peer data connection.

Trước bước 4, server có thể nhận byte từ B nhưng chưa có data connection của A để chuyển tiếp. Nó phải đệm phần này và điều chỉnh receive window theo chỗ đệm còn trống; policy cục bộ có thể giới hạn bộ nhớ và bỏ kết nối khi buffer sắp vượt ngưỡng. Việc buffer này là state thật, không phải một hàng đợi vô hạn.

Chiều ngược bắt đầu khi B chủ động kết nối tới relay address. Server chấp nhận TCP trước; nếu chưa có permission cho IP của B thì đóng kết nối ngay. Nếu có permission, server gửi `ConnectionAttempt` trên control connection, gồm `XOR-PEER-ADDRESS` và `CONNECTION-ID`. A có thể nhận kết nối bằng cách mở TCP connection riêng tới server và gửi `ConnectionBind` với ID đó. Nếu A không bind trong 30 giây, server đóng kết nối đang chờ. Sau khi bind thành công, byte được relay nguyên dạng như chiều A khởi tạo.

Khi client hoặc peer đóng data connection, server đóng connection tương ứng ở đầu kia. Nếu allocation hết hạn, data connection cũng bị đóng; A phải gửi `Refresh` trên control connection để giữ allocation. RFC 6062 không định nghĩa cơ chế riêng để duy trì mọi NAT binding của các luồng data; nếu ứng dụng cần liveness, nó phải dùng cơ chế phù hợp ở tầng cao hơn. TLS trên chặng A–TURN chỉ bảo vệ chặng đó; nội dung end-to-end vẫn cần bảo vệ riêng.

TCP allocation hữu ích khi peer chỉ hỗ trợ TCP, nhưng tốn thêm socket và state cho từng peer. Nó vẫn là relay do ứng dụng yêu cầu, không biến TURN server thành TCP proxy chung: permission, chính sách server và trạng thái allocation giới hạn peer nào được nối.

TURN server có thể được cấu hình trực tiếp hoặc được tìm qua URI/DNS service discovery. Việc tìm relay chỉ cho client biết kết nối tới server nào và dùng transport nào; signaling của ứng dụng vẫn phải đưa candidate tới peer. Nếu server không hỗ trợ family hoặc transport được yêu cầu, allocation thất bại thay vì tự biến thành một đường tương thích.

Một vài attribute allocation phục vụ trường hợp hẹp hơn:

- `EVEN-PORT` có thể yêu cầu relay port chẵn và giữ chỗ port kế tiếp bằng `RESERVATION-TOKEN`, hữu ích cho protocol cần cặp port liền nhau như RTP/RTCP trong một số thiết kế. Request allocation diễn ra theo hai lượt:

| Bước | Request/response | Trạng thái của port |
| --- | --- | --- |
| 1 | Client gửi `Allocate` với `EVEN-PORT` và bit `R=1`. | Server cấp port `N` chẵn cho allocation hiện tại, đồng thời giữ port `N+1` trên cùng relay IP cho lần xin sau. |
| 2 | Phản hồi thành công trả `RESERVATION-TOKEN` dài 8 byte. | Token định danh địa chỉ transport đang được giữ. Server phải giữ chỗ ít nhất 30 giây, nhưng có thể giữ lâu hơn. 30 giây là mức tối thiểu server phải bảo đảm, không phải thời hạn cố định cho mọi server. |
| 3 | Client gửi một `Allocate` khác với token để xin port đã giữ. | Token không gắn riêng với allocation trước đó; request kế tiếp có thể dùng một 5-tuple được phép khác trên server đang phục vụ. Tuy nhiên, không gửi kèm `EVEN-PORT`, `REQUESTED-ADDRESS-FAMILY` hay `ADDITIONAL-ADDRESS-FAMILY`; `REQUESTED-TRANSPORT` vẫn là thuộc tính bắt buộc. |
| 4 | Server chấp nhận token khi địa chỉ còn được giữ và còn dùng được. | Allocation thứ hai nhận `N+1`. Nếu reservation đã hết hoặc địa chỉ không còn khả dụng, server có thể trả `508 Insufficient Capacity`; client không được giả định luôn lấy được cặp port. |

Token xác định một địa chỉ đã đặt chỗ; nó không phải yêu cầu chung kiểu “hãy cấp port kế tiếp”. Nếu lượt hai thất bại, request đầu vẫn chỉ bảo đảm allocation `N` theo response đầu. Hãy ghi lại port và lifetime server thực sự trả, thay vì suy ra từ số port client mong muốn.

### `DONT-FRAGMENT` yêu cầu server giữ nguyên một datagram tới peer

Attribute này không có phần giá trị. Nó xuất hiện ở hai thời điểm với hai ý nghĩa khác nhau:

| Thời điểm | Điều client đang yêu cầu | Nếu server không hỗ trợ |
| --- | --- | --- |
| `Allocate` | Kiểm tra xem server có hỗ trợ `DONT-FRAGMENT` cho các `Send` sau này không. Đây là kiểm tra khả năng, chưa đặt cờ cho mọi packet của allocation. | Server trả `420 Unknown Attribute` và ghi type vào `UNKNOWN-ATTRIBUTES`. Client có thể thử lại `Allocate` mà bỏ attribute. |
| Một `Send` indication | Yêu cầu server không phân mảnh datagram UDP mà nó tạo để gửi tới peer. Yêu cầu chỉ áp dụng cho datagram này. | Nếu không thể đặt cờ cần thiết, server xử lý attribute như comprehension-required chưa biết và bỏ `Send`. Indication không có response TURN để báo riêng lỗi này. |

`DONT-FRAGMENT` phải nằm trong `Send` vì `ChannelData` không mang các STUN attribute. Sau khi đã bind channel, client vẫn được chọn `Send` cho một packet cần yêu cầu này và dùng `ChannelData` cho dữ liệu thường để giảm overhead. Phần dữ liệu ứng dụng tối đa cũng phải tính cả header TURN, IP/UDP và các attribute; cùng một PMTU không đồng nghĩa mọi kiểu message cho phép payload ứng dụng lớn như nhau.

Hãy phân biệt transport từ client tới TURN với transport relay từ TURN tới peer. RFC 8656 quy định hành vi khác nhau theo hai chặng:

| Luồng relay | Hành vi của `DONT-FRAGMENT` |
| --- | --- |
| UDP tới TURN, UDP tới peer; không dịch family và packet peer-facing là IPv4 | `Send` có attribute yêu cầu server đặt DF trên datagram IPv4 gửi tới peer. Nếu không có attribute, hành vi ưu tiên là sao chép DF từ packet ứng dụng đi vào; hành vi thay thế giả định DF bằng 0. Đây chỉ là chặng TURN–peer. |
| Relay UDP–UDP có dịch địa chỉ liên quan IPv6 | Các quy tắc dịch packet ở RFC 8656 §13 yêu cầu bỏ qua attribute; server xử lý fragment theo quy tắc dịch địa chỉ. Không nên tổng quát hóa lý do thành “đầu ra không có cờ DF”: nhánh IPv6-to-IPv4 vẫn tạo header IPv4. |
| Client–TURN dùng TCP/TLS, còn TURN–peer dùng UDP | Đây vẫn là relay TCP–UDP, không phải TCP allocation. Theo §15, với IPv4 phía peer, `Send` có attribute đặt DF còn trường hợp không có attribute đặt DF bằng 0. RFC cũng xét việc TCP tới TURN đi qua IPv6 và dùng attribute để yêu cầu UDP datagram phía peer không bị phân mảnh. |
| Allocation yêu cầu transport tới peer là TCP (`REQUESTED-TRANSPORT=TCP`, RFC 6062) | Attribute không áp dụng: server chuyển tiếp luồng TCP tới peer, không tạo UDP datagram peer-facing để đặt DF. |

Vì vậy, việc `Allocate` thành công chỉ cho biết server chấp nhận kiểm tra khả năng; nó không đo PMTU và không chứng minh một đường cụ thể sẽ chuyển được probe. Router có thể bỏ packet có DF hoặc ICMP báo MTU. Muốn tìm kích thước payload an toàn, ứng dụng cần theo dõi phản hồi của probe ở tầng ứng dụng và tính overhead theo transport/message thực tế; xem thêm bài [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/). Xem [RFC 8656 §§3.7, 11.1–11.2, 13–15 và 18.9](https://www.rfc-editor.org/rfc/rfc8656.html) cho khác biệt giữa probe hỗ trợ, yêu cầu trên từng `Send`, và các nhánh dịch packet.

- Attribute `BANDWIDTH` xuất hiện trong ví dụ của phiên bản tài liệu cũ nhưng không còn là attribute hoạt động trong RFC 8656; đừng dùng nó để tính quota TURN hiện nay.

### TURN chuyển một số lỗi ICMP về cho ứng dụng

TURN không gửi nguyên gói ICMP mà relay UDP nhận được tới client. Với một số lỗi đã biết, server có thể biến thông tin đó thành **Data Indication** chứa `XOR-PEER-ADDRESS` và attribute `ICMP`. Client đọc địa chỉ peer và mã lỗi, rồi báo cho ứng dụng; đây là tín hiệu điều khiển, không phải payload nằm trong `DATA`.

Server chỉ xử lý một tập con: ICMPv4 Destination Unreachable (type 3) và Time Exceeded (type 11); ICMPv6 Destination Unreachable (type 1), Packet Too Big (type 2) và Time Exceeded (type 3). Nó kiểm tra gói IP được trích dẫn trong ICMP có UDP header hay không. Nếu thiếu header đó hoặc lỗi thuộc loại ngoài tập được hỗ trợ, packet bị bỏ.

Điểm dễ nhầm là permission được so với **địa chỉ đích trong packet UDP được trích dẫn**, không phải địa chỉ nguồn của packet ICMP bên ngoài. Địa chỉ IP đó trở thành IP trong `XOR-PEER-ADDRESS`; port đích được giữ lại nếu hệ điều hành cho server đọc được, còn không thì port là `0`. Attribute `ICMP` mang type và code; với IPv4 Fragmentation Needed hoặc IPv6 Packet Too Big, trường `Error Data` mang MTU của next hop, còn trường này bằng `0` với các lỗi khác. Client nên kiểm tra peer còn permission rồi mới báo lỗi cho ứng dụng.

Ví dụ: relay gửi UDP tới peer nhưng nhận IPv4 Destination Unreachable với phần header UDP được trích dẫn. TURN tìm allocation theo địa chỉ relay trong packet gốc, kiểm tra permission của IP đích peer, rồi gửi Data Indication báo `type=3` cùng code tương ứng. Ứng dụng có thể biết đường tới peer đang gặp lỗi; nó không nhận được bản sao nguyên vẹn của packet ICMP.

Xác thực dài hạn bảo vệ request điều khiển như Allocate/Refresh, nhưng `Send` và `Data Indication` là indication nên không được xác thực bằng cơ chế đó. Permission giới hạn nguồn peer theo IP; ứng dụng vẫn cần tự xác thực và mã hóa dữ liệu end-to-end. TURN là relay ở tầng ứng dụng, không phải router IP trong suốt: không giả định TTL/Hop Limit, DS field hoặc ICMP điều khiển của đường gốc sẽ được chuyển nguyên vẹn.

TURN relay dữ liệu, không mặc nhiên cấp tính bí mật cho payload. Server cần xác thực và giới hạn allocation/băng thông vì một TURN service công khai có thể bị lạm dụng như relay hoặc làm cạn tài nguyên. Trong WebRTC, bảo vệ media thường do DTLS-SRTP đảm nhiệm; vai trò bảo vệ nội dung tách biệt với việc ICE tìm đường.

## ICE ghép candidate và thử đường

Mỗi endpoint thu thập host, server-reflexive và, khi cần, relayed candidate. Hai bên trao đổi chúng cùng username fragment và credential qua signaling. Mỗi cặp gồm một candidate local và một candidate remote; ICE sắp xếp các cặp theo pair priority và tổ chức chúng trong checklist. Các cặp tương tự được gom theo foundation để không gửi một loạt check dư thừa cùng lúc.

Một pair có thể ở các trạng thái sau:

| Pair state | Ý nghĩa |
| --- | --- |
| Frozen | Chưa được phép bắt đầu check vì một cặp cùng foundation chưa tiến đủ xa. |
| Waiting | Sẵn sàng chờ lượt kiểm tra. |
| In-Progress | STUN Binding Request đã gửi, đang đợi transaction hoàn tất. |
| Succeeded | Check hợp lệ; cặp có thể vào danh sách valid. |
| Failed | Check timeout hoặc nhận kết quả lỗi không phục hồi được. |

Checklist của một data stream có state riêng như Running, Completed hoặc Failed. Vì vậy `Succeeded` của một pair chưa có nghĩa cả ICE session đã hoàn tất: controlling agent còn phải chọn và nominate cặp dùng cho dữ liệu.

Với candidate priority `G` của controlling agent và `D` của controlled agent, RFC 8445 tính pair priority như sau:

```text
pair priority = 2^32 × min(G, D) + 2 × max(G, D) + (G > D ? 1 : 0)
```

ICE dùng priority để xếp lượt thử, nhưng không chỉ chọn cặp có điểm cao nhất một cách mù quáng. Pair đó vẫn phải vượt qua check. Check được pacing để không tạo burst; request nhận được từ peer có thể kích hoạt một **triggered check** ngược chiều.

Một connectivity check là STUN Binding Request gửi từ địa chỉ nền của candidate local tới candidate remote. Request chứa username/credential của phiên, message-integrity, ICE role và priority. Check thành công khi có response hợp lệ và địa chỉ nguồn/đích của request-response đối xứng như protocol yêu cầu. Nếu địa chỉ mapped trong response khác candidate đã biết, ICE có thể thêm peer-reflexive candidate và tiếp tục tính toán.

### Nếu cả hai peer cùng nhận vai controlling thì sao?

Controlling và controlled là hai vai trò cần phân biệt: controlling chịu trách nhiệm nominate đường được chọn. Vì vậy hai agent không thể cùng giữ một vai trò sau khi xử lý xong xung đột. Trong Binding Request, mỗi bên báo vai trò qua `ICE-CONTROLLING` hoặc `ICE-CONTROLLED` và kèm một tie-breaker 64 bit. Nếu request đến lại báo cùng vai trò với bên nhận, bên nhận so sánh hai tie-breaker: nó có thể đổi vai trò để hai bên bổ sung cho nhau, hoặc trả lỗi STUN `487 Role Conflict` và giữ nguyên vai trò.

Khi agent nhận `487`, nó đảo vai trò đã gửi trong request: `ICE-CONTROLLING` thành controlled, hoặc `ICE-CONTROLLED` thành controlling. Nó cũng đổi tie-breaker, đưa cặp candidate vừa gặp lỗi trở lại hàng đợi triggered-check và gửi lại check với vai trò mới. Việc đổi vai trò có thể làm thay đổi pair priority và bên chịu trách nhiệm nominate.

Ví dụ, A và B đều gửi `ICE-CONTROLLING`. Tie-breaker của A là `100`, của B là `300`. Khi B nhận request của A, B giữ vai controlling và trả `487`; A chuyển sang controlled, đổi tie-breaker rồi thử lại cùng cặp. `487` ở đây là cách ICE sửa xung đột vai trò, không phải bằng chứng NAT chặn đường hay TURN từ chối xác thực.

Một session có một **controlling agent** và một **controlled agent**. Với mỗi component, controlling agent gửi check nomination có attribute `USE-CANDIDATE`; controlled agent kiểm tra và đánh dấu pair được nominate. Khi checklist có pair được nominate cho mọi component và chuyển sang Completed, các pair đó trở thành **selected pair**. Trước khi có selected pair, agent vẫn có thể gửi dữ liệu trên valid pair; sau đó chỉ gửi trên selected pair. Nếu địa chỉ, interface hoặc network path thay đổi, ICE restart có thể tạo credential/candidate mới và chạy lại quy trình.

Trickle ICE cho phép gửi candidate dần ngay khi thu thập được, thay vì đợi gom hết rồi mới signaling. Các connectivity check có thể bắt đầu trong khi candidate khác vẫn đang được tạo, giúp giảm thời gian thiết lập; đây là extension của luồng ICE cơ bản.

Trong RFC 8445, **ICE-lite** là chế độ rút gọn dành cho endpoint luôn có địa chỉ public nhận được packet trực tiếp. Lite chỉ dùng host candidate, không duy trì state machine và không chủ động phát connectivity check; nó dựa vào peer full ICE để làm phần kiểm tra. Lite không phải cách đơn giản hóa ICE cho client đang ở sau NAT. Nếu chọn lite cho host bị NAT hoặc không nhận được packet từ peer, ICE có thể không thiết lập được.

RFC 8445 dùng **regular nomination**: controlling agent để các connectivity check tìm valid pair, chọn một pair rồi gửi check nomination. Cách **aggressive nomination** của RFC 5245 không còn cần thiết, vì ICE đã cho phép gửi dữ liệu trên valid pair trước khi nomination hoàn tất. Khi selected pair được tạo cho data stream, agent chỉ gửi trên các selected pair. Vì vậy, “đã có đường hợp lệ”, “đang gửi trên valid pair” và “ICE đã chọn xong đường” là ba trạng thái cần phân biệt.

## Theo dõi một phiên từ đầu đến khi có đường

Giả sử A và B ở sau hai NAT khác nhau. A có host candidate `10.0.0.8:5000`, STUN quan sát A là `203.0.113.10:62000`, và TURN cấp `198.51.100.10:7000`. B có host candidate `192.168.1.5:6000`, STUN quan sát B là `203.0.113.20:64000`, và TURN cấp `198.51.100.20:8000`.

1. A và B trao đổi sáu candidate cùng credential ICE qua signaling.
2. ICE ghép các cặp host, server-reflexive và relayed, xếp theo priority, rồi gửi Binding checks theo lượt.
3. Cặp host–host không dùng được qua Internet trong topology này vì địa chỉ private không định tuyến tới peer.
4. Cặp server-reflexive–server-reflexive cũng thất bại trong ví dụ này: NAT chỉ cho phép packet khớp mapping/filtering theo đích đã tạo, nên địa chỉ quan sát khi gửi tới STUN server không mở được đường từ peer.
5. Mỗi endpoint đã tạo TURN allocation và permission cho địa chỉ relay của peer. Cặp relay–relay trả lời check được; pair chuyển sang valid.
6. Controlling agent nominate pair hợp lệ bằng `USE-CANDIDATE`. Sau khi peer chấp nhận, ứng dụng gửi dữ liệu qua hai allocation TURN.

Kết quả không phải “STUN tìm ra port rồi mở NAT”. STUN chỉ cung cấp candidate server-reflexive; ICE kiểm tra đường thực; TURN cung cấp một đường relay có state và permission khi direct path thất bại. Một topology khác có thể chọn host hoặc server-reflexive pair ngay từ đầu mà không cần relay.

Trong đường relay–relay, packet đi qua TURN server của bên gửi, tới relay address của bên nhận, rồi server của bên nhận chuyển vào allocation phía client. Cách đi này tăng chặng, latency và chi phí băng thông. Việc relay thành công cũng chỉ chứng minh path ở thời điểm check; nó không đảm bảo service ứng dụng khỏe hoặc mạng sẽ không đổi sau đó.

### Tính tải STUN và TURN thành hai phần riêng

STUN chủ yếu mang giao dịch điều khiển và connectivity check; TURN còn phải nhận rồi chuyển tiếp payload ứng dụng. Vì vậy số người dùng không đủ để dự tính tải relay. Cần ước lượng số phiên đồng thời, tỷ lệ phiên phải dùng TURN, bitrate và số hướng truyền của từng stream, số peer trong một cuộc gọi nhiều bên, cùng overhead packet. ICE pacing giới hạn tốc độ tạo check, nhưng lúc thu thập candidate và kiểm tra đường vẫn tạo tải đáng kể; RFC 8445 mô tả mức lưu lượng pha này xấp xỉ lưu lượng dữ liệu dự kiến sau khi ICE hoàn tất, như một mục tiêu thiết kế chứ không phải hằng số cho mọi ứng dụng.

Ước lượng một luồng media một chiều `2 Mbit/s` đi qua một TURN server: server nhận khoảng `2 Mbit/s` ở phía client và phát khoảng `2 Mbit/s` ở phía relay, tức gần `4 Mbit/s` tổng lưu lượng giao diện trước khi tính header và packet rate. Luồng chiều ngược phải cộng riêng. Nếu ICE chọn đường trực tiếp, payload không đi qua TURN; nếu chọn relay–relay, phải tính tải trên cả hai relay. Do đó, capacity planning cần dùng tỷ lệ relay và mức đồng thời đo được, thay vì lấy số tài khoản hoặc một tỷ lệ NAT cố định làm đại diện.

## Phân biệt signaling, connectivity và dữ liệu

| Lớp việc | Thành phần chính | Câu hỏi được trả lời |
| --- | --- | --- |
| Trao đổi mô tả phiên | Signaling của ứng dụng | Hai peer biết candidate và credential của nhau bằng cách nào? |
| Thử khả năng đi-về | ICE checks bằng STUN | Cặp địa chỉ/port nào đang trao đổi được? |
| Chuyển tiếp thay thế | TURN | Có thể relay qua server nào khi không có direct path? |
| Nội dung ứng dụng/media | Protocol của ứng dụng | Dữ liệu có được xác thực, mã hóa, sắp thứ tự và xử lý mất gói ra sao? |

Signaling có thể hoạt động bình thường trong khi data path chưa có; candidate trao đổi được không có nghĩa connectivity check đã thành công. Tương tự, ICE pair thành công không nói gì về quyền truy cập ứng dụng, chất lượng media hay trạng thái dịch vụ phía sau socket.

## Chẩn đoán khi kết nối không lên

- **Không có candidate:** kiểm tra interface, policy thu thập host address, STUN/TURN URI, DNS, firewall outbound và credential TURN.
- **Có server-reflexive candidate nhưng không có pair thành công:** đừng chỉ kiểm tra địa chỉ STUN; xem candidate pair, hướng request-response, UDP filtering và NAT mapping theo từng đích.
- **TURN Allocate thất bại:** xem mã lỗi, credential, `REALM`, `NONCE`, quota, địa chỉ transport và liệu allocation cũ có còn gắn với 5-tuple đó không.
- **Allocation có nhưng relay không chạy:** kiểm tra CreatePermission/ChannelBind, peer IP, refresh deadline, channel number và relay port có được firewall cho phép không.
- **Pair từng thành công rồi mất:** phân biệt allocation timeout, permission timeout, NAT binding timeout, network/interface change và ứng dụng ngừng gửi dữ liệu.
- **Không biết đã chọn đường nào:** đọc ICE statistics của ứng dụng để xem local/remote candidate type, nominated/selected pair, request/response và byte counter. Không ghi credential hoặc password vào log chẩn đoán.

## Tự kiểm tra

**1. STUN trả `203.0.113.10:62000`; điều đó chứng minh peer truy cập được địa chỉ này không?**

Không. Địa chỉ chỉ là mapping server STUN quan sát trên đường đến nó. ICE phải kiểm tra cặp với peer; NAT có thể tạo mapping hoặc filtering khác theo đích.

**2. Allocate TURN còn sống nhưng peer không gửi được dữ liệu vào relay. Kiểm tra state nào trước?**

Kiểm tra permission cho IP của peer và hạn làm mới 300 giây theo RFC. Allocation và permission là hai state riêng; allocation còn không có nghĩa mọi peer được gửi vào.

**3. Một ICE pair chuyển sang Succeeded. Ứng dụng đã dùng pair đó chưa?**

Có thể. RFC 8445 cho phép agent gửi dữ liệu trên valid pair trước khi selected pair được tạo. Sau khi stream có selected pair, agent chỉ gửi trên pair đã chọn. Vì vậy `Succeeded` cho biết check của pair hợp lệ, không có nghĩa checklist đã hoàn tất.

**4. Candidate relay làm gì khác candidate server-reflexive?**

Server-reflexive là địa chỉ NAT mà STUN server nhìn thấy; packet vẫn cần đi trực tiếp giữa hai endpoint. Relayed candidate là địa chỉ do TURN server cấp và packet được server chuyển tiếp.

**5. Trickle ICE mở thêm port trên firewall của người dùng?**

Không. Nó chỉ cho phép trao đổi candidate sớm và chạy check trong lúc còn thu thập candidate. Tường lửa/NAT vẫn quyết định packet nào đi qua.

**6. STUN message có `FINGERPRINT` thì đã được xác thực chưa?**

Chưa. `FINGERPRINT` là CRC để giúp nhận diện message, không phải MAC. Chỉ cơ chế authentication/message-integrity phù hợp với usage mới kiểm tra nguồn credential và nội dung message; nó vẫn không mã hóa payload ứng dụng.

**7. TURN client dùng TLS tới relay; peer có chắc nhận payload trong một kênh end-to-end đã mã hóa không?**

Không. TLS bảo vệ chặng client–TURN server. Chặng relay–peer và bảo mật nội dung giữa hai ứng dụng là câu hỏi riêng; ứng dụng/media phải có cơ chế end-to-end như DTLS-SRTP khi phù hợp.

**8. TURN control kết nối tới server bằng TCP thì relay tới peer cũng là TCP?**

Không. Đây là hai transport khác nhau. RFC 8656 base dùng UDP giữa relay và peer; muốn TCP ở chặng peer cần TCP allocation theo RFC 6062.

**9. Với TCP allocation, vì sao client phải mở `ConnectionBind` riêng sau khi `Connect` thành công?**

`Connect` yêu cầu TURN server mở TCP tới peer và trả connection ID; nó vẫn đi trên control connection. Client mở một data connection riêng rồi bind ID để server ghép đúng hai stream. Sau khi bind, chặng dữ liệu là byte stream thuần, không còn STUN/TURN message trên data connection.

**10. Peer TCP kết nối vào relay address nhưng chưa có permission. Server vẫn báo cho client để nó quyết định phải không?**

Không. Server đóng kết nối khi chưa có permission cho IP peer. Nếu permission tồn tại, server mới gửi `ConnectionAttempt`; client phải bind connection ID trong 30 giây nếu muốn nhận stream.

**11. Parser nhận STUN request có type `0x1234` chưa biết. Nó có được bỏ qua như `0x9234` không?**

Không. `0x1234` nằm trong dải comprehension-required nên server trả 420 và liệt kê type đó; `0x9234` nằm trong dải comprehension-optional nên có thể bỏ qua. Nếu attribute bắt buộc chưa biết xuất hiện trong indication hoặc response, agent bỏ message theo class tương ứng thay vì xử lý tiếp.

**12. Server trả token giữ port `N+1`. Client đợi 40 giây rồi gửi `Allocate` với token; port đó chắc chắn vẫn thuộc về client chứ?**

Không. Server chỉ bắt buộc giữ reservation ít nhất 30 giây; nó có thể giữ lâu hơn nhưng client không được dựa vào thời gian thêm đó. Request thứ hai phải dùng token mà không kèm `EVEN-PORT` hay attribute chọn address family. Nếu reservation hết hoặc port không còn dùng được, server có thể trả `508`.

**13. TURN trả `438 Stale Nonce`. Có nên đổi password ngay không?**

Không chỉ dựa vào `438`. Client cần dùng nonce mới trong response và tạo lại message-integrity. Mã này báo nonce cũ không còn hợp lệ; nó khác với `401` lặp lại do credential hoặc integrity không được chấp nhận.

**14. ICE connectivity check trả `487 Role Conflict`. Có phải NAT vừa chặn packet không?**

Không. Nếu response này khớp transaction của check, request đã tới peer và response đã quay về; `487` báo xung đột vai trò. Agent nhận lỗi đổi sang vai trò đối diện, cập nhật tie-breaker và thử lại cặp đó. Kết quả chỉ xác nhận check vừa chạy thành công theo đường ấy, không bảo đảm payload ứng dụng sẽ luôn đi được.

**15. Một luồng media một chiều `2 Mbit/s` đi qua một TURN server. Server cần chuyển tiếp gần bao nhiêu?**

Khoảng `2 Mbit/s` nhận vào và `2 Mbit/s` phát ra, tức gần `4 Mbit/s` tổng lưu lượng giao diện trước overhead. Nếu có luồng chiều ngược, tính thêm riêng; nếu direct path được chọn thì payload không đi qua TURN.

**16. Client đã bind channel, dùng `ChannelData` để gửi một probe lớn. Có thể yêu cầu TURN đặt DF cho đúng datagram đó không?**

Không. `ChannelData` không mang STUN attribute. Client phải gửi packet probe bằng `Send` indication kèm `DONT-FRAGMENT`; allocation cần được kiểm tra khả năng trước bằng attribute này trong `Allocate`. Dù vậy, probe vẫn cần phản hồi ở tầng ứng dụng để suy luận PMTU và không chứng minh mọi packet tiếp theo sẽ tới nơi.

**17. Client nối tới TURN bằng TCP nhưng yêu cầu relay UDP. Có thể kết luận `DONT-FRAGMENT` luôn bị bỏ qua vì chặng đầu là TCP không?**

Không. TCP tới TURN rồi TURN gửi UDP tới peer là relay TCP–UDP; RFC 8656 §15 định nghĩa cách dùng attribute này cho datagram phía peer. Phải phân biệt nó với allocation TCP-to-TCP theo RFC 6062, nơi `DONT-FRAGMENT` không áp dụng. Với relay UDP–UDP có dịch địa chỉ liên quan IPv6, §13 lại yêu cầu bỏ qua attribute.

## Đọc tiếp

- [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/) để đặt ICE/TURN trong bức tranh policy, mapping và filtering.
- [TCP, UDP và lựa chọn giao thức truyền tải](/vi/notes/network/udp-datagrams-and-design/) để phân biệt datagram, reliability và trách nhiệm của ứng dụng.

## Tài liệu chuẩn

- [RFC 8445 — Interactive Connectivity Establishment](https://www.rfc-editor.org/rfc/rfc8445.html)
- [RFC 8489 — Session Traversal Utilities for NAT](https://www.rfc-editor.org/rfc/rfc8489.html)
- [RFC 8656 — Traversal Using Relays around NAT](https://www.rfc-editor.org/rfc/rfc8656.html)
- [RFC 6062 — TURN TCP allocations](https://www.rfc-editor.org/rfc/rfc6062.html), [RFC 6156 — TURN giữa IPv4 và IPv6](https://www.rfc-editor.org/rfc/rfc6156.html)
- [RFC 7350 — DTLS cho TURN](https://www.rfc-editor.org/rfc/rfc7350.html), [RFC 8155 — discovery và provisioning TURN](https://www.rfc-editor.org/rfc/rfc8155.html), [RFC 7065 — TURN URI](https://www.rfc-editor.org/rfc/rfc7065.html)
- [RFC 5780 — khảo sát hành vi NAT bằng STUN](https://www.rfc-editor.org/rfc/rfc5780.html)
- [RFC 8838 — Trickle ICE](https://www.rfc-editor.org/rfc/rfc8838.html)
- [RFC 8835 — Transports for WebRTC](https://www.rfc-editor.org/rfc/rfc8835.html)
- [RFC 8827 — kiến trúc bảo mật WebRTC](https://www.rfc-editor.org/rfc/rfc8827.html)

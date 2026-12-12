---
title: "TLS 1.3 handshake và record protocol"
category: "Network"
tags: ["network", "tls", "handshake", "https"]
description: "Theo từng bước handshake TLS 1.3, cách record được mã hóa và cách DTLS 1.3 xử lý mạng datagram."
sources:
  - title: "The Transport Layer Security (TLS) Protocol Version 1.2 (RFC 5246)"
    url: "https://www.rfc-editor.org/rfc/rfc5246.html"
  - title: "The Transport Layer Security (TLS) Protocol Version 1.3 (RFC 9846)"
    url: "https://www.rfc-editor.org/rfc/rfc9846.html"
  - title: "The Datagram Transport Layer Security (DTLS) Protocol Version 1.3 (RFC 9147)"
    url: "https://www.rfc-editor.org/rfc/rfc9147.html"
  - title: "Datagram Transport Layer Security over the Datagram Congestion Control Protocol (RFC 5238)"
    url: "https://www.rfc-editor.org/rfc/rfc5238.html"
  - title: "Recommendations for Secure Use of TLS and DTLS (RFC 9325)"
    url: "https://www.rfc-editor.org/rfc/rfc9325.html"
  - title: "New Protocols Using TLS Must Require TLS 1.3 (RFC 9852)"
    url: "https://www.rfc-editor.org/rfc/rfc9852.html"
  - title: "TLS Certificate Compression (RFC 8879)"
    url: "https://www.rfc-editor.org/rfc/rfc8879.html"
updated: 2026-10-29
translationKey: "network/tls-handshake-record-protocol"
---

TLS 1.3 xác thực peer, thống nhất key và thuật toán, rồi bảo vệ dữ liệu ứng dụng trong các record. RFC hiện hành là [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html); RFC 9852 yêu cầu protocol mới dùng TLS phải yêu cầu TLS 1.3 ([RFC 9852](https://www.rfc-editor.org/rfc/rfc9852.html)).

## Một handshake đầy đủ diễn ra thế nào?

Hãy theo dõi luồng certificate-based với key share mới. Một số message là tùy chọn, nên đây là mô hình để hiểu các vai trò, không phải danh sách bắt buộc có mặt trong mọi kết nối.

| Bước | Thông điệp | Việc nó làm |
|---|---|---|
| 1 | `ClientHello` | Client gửi phiên bản hỗ trợ, bộ AEAD/hash, key share hoặc PSK identity, và extension như SNI/ALPN. |
| 2 | `ServerHello` | Server chọn thông số và gửi key share hoặc chọn PSK. Nếu chưa có key share phù hợp, `HelloRetryRequest` yêu cầu client gửi một `ClientHello` mới. |
| 3 | Các message sau `ServerHello` | Hai phía đã có handshake keys nên các message tiếp theo được mã hóa: `EncryptedExtensions`, có thể có `CertificateRequest`, rồi certificate và thông tin xác thực. |
| 4 | `Certificate` và `CertificateVerify` | Certificate đưa public key và chain; `CertificateVerify` chứng minh peer giữ private key tương ứng và ký trên transcript handshake. Client vẫn phải tự kiểm chain, tên server và policy. |
| 5 | `Finished` | MAC trên transcript xác nhận phía gửi đã hoàn tất phần handshake của mình và có key phù hợp. Client chỉ xử lý protected application data từ server sau khi kiểm tra `Finished` của server; việc xác thực client, nếu có, là một ranh giới riêng. |

Client authentication bằng certificate chỉ xuất hiện khi server yêu cầu. Với PSK handshake, PSK xác thực peer theo cách riêng nên không nhất thiết có `Certificate` hay `CertificateVerify`. PSK kết hợp key share mới có thể cho forward secrecy; PSK-only không có bảo đảm đó. TLS 1.3 core cũng cho phép phần mở rộng định nghĩa key exchange dựa trên KEM; nhóm thuật toán thực tế phụ thuộc profile và hỗ trợ của hai đầu ([RFC 9846, mục 2](https://www.rfc-editor.org/rfc/rfc9846.html#section-2)).

Khi dùng key share để trao đổi khóa bất đối xứng, client và server không được dùng lại key share đó cho kết nối khác. Vì vậy, “session resumption” và “dùng lại ephemeral key” là hai việc khác nhau: ticket PSK có thể được dùng để resume theo quy tắc riêng, còn một key share mới có thể kết hợp với PSK nếu muốn thêm forward secrecy ([RFC 9846, §4.3.8](https://www.rfc-editor.org/rfc/rfc9846.html#section-4.3.8)).

Sau khi gửi `Finished` của mình, server có thể gửi application data trước khi nhận `Certificate`, `CertificateVerify` hoặc `Finished` từ client. Client đã xác minh server, nhưng server chưa xác thực client. Vì vậy dữ liệu đó không chứng minh danh tính hay quyền của client; ứng dụng server phải đợi xác thực client hoàn tất trước khi cấp quyền dựa trên certificate. Client chỉ gửi application data 1-RTT sau `Finished` của chính nó; 0-RTT là ngoại lệ được trình bày riêng bên dưới ([RFC 9846, mục 2](https://www.rfc-editor.org/rfc/rfc9846.html#section-2)).

## Đọc dấu vết TLS 1.2 trong packet capture

Hình handshake trong *TCP/IP Illustrated* mô tả TLS 1.2. Nó vẫn hữu ích khi đọc capture, nhưng thứ tự message khác TLS 1.3. Trong một full handshake có certificate, client gửi `ClientHello`; server thường trả `ServerHello`, `Certificate`, có thể có `ServerKeyExchange` tùy cipher suite, có thể yêu cầu certificate client bằng `CertificateRequest`, rồi kết thúc lượt bằng `ServerHelloDone`. Client trả certificate nếu được yêu cầu, gửi `ClientKeyExchange`, có thể chứng minh giữ private key bằng `CertificateVerify`, rồi gửi `ChangeCipherSpec` và `Finished`. Server cũng gửi `ChangeCipherSpec` rồi `Finished`; sau khi hai phía xác minh Finished, application data có thể bắt đầu.

Các hình 18-31–18-35 là một trace TLS 1.2 cụ thể, không phải cấu hình cipher để sao chép. `ClientHello.random` của TLS 1.2 có trường thời gian Unix 32 bit và 28 byte ngẫu nhiên; dấu thời gian này thuộc cấu trúc TLS 1.2, không phải cách mô tả `Random` của TLS 1.3, và không nên dùng như một đồng hồ đáng tin. `CertificateRequest` có thể liệt kê loại certificate, cặp thuật toán chữ ký và CA mà server chấp nhận để client chọn certificate phù hợp; bản thân yêu cầu đó chưa xác thực client. `CertificateVerify` mới chứng minh client giữ private key và ký trên các handshake message đã trao đổi từ `ClientHello` đến trước message này, nhờ đó ràng buộc bằng chứng vào đúng handshake. Chữ ký CA trên certificate xác nhận một binding khác: CA đã ký certificate gắn public key với danh tính theo policy ([RFC 5246, §§7.4.1.2, 7.4.4, 7.4.8](https://www.rfc-editor.org/rfc/rfc5246.html)).

`ChangeCipherSpec` trong TLS 1.2 là thông điệp riêng, không phải message của Handshake protocol: nó chuyển record layer sang bộ key/thuật toán đã thương lượng. `Finished` là handshake message đầu tiên được bảo vệ bằng bộ thông số mới và xác minh transcript, nên hai message này trả lời hai câu hỏi khác nhau: “từ đây dùng key nào?” và “hai phía có cùng hoàn tất handshake không?”. Cặp `ServerKeyExchange`/`ClientKeyExchange` cũng thuộc cách trao đổi khóa của TLS 1.2; tên và nội dung cụ thể phụ thuộc cipher suite.

TLS 1.2 có thể tiếp tục một session đã lưu bằng abbreviated handshake: hai bên trao đổi `ClientHello`/`ServerHello`, rồi đi thẳng tới `ChangeCipherSpec` và `Finished` ở mỗi chiều, không gửi lại toàn bộ certificate/key exchange. Đây khác TLS 1.3 resumption bằng PSK ticket, và không nên kết luận version chỉ từ một message bị thiếu trong capture.

Để phân biệt hai version, TLS 1.3 không dùng `ServerHelloDone` hay `ClientKeyExchange`; khi dùng (EC)DHE, key share nằm trong `ClientHello`/`ServerHello`, còn PSK-only có thể không có key share mới. TLS 1.3 mã hóa các handshake message sau `ServerHello`. `ChangeCipherSpec` tương thích có thể xuất hiện trong capture TLS 1.3 nhưng không làm nhiệm vụ chuyển cipher state như ở TLS 1.2. Vì vậy hãy đọc version negotiation cùng toàn bộ luồng, không nhận diện version từ riêng tên một message. TLS 1.2 được giữ ở đây để đọc protocol trace; cấu hình mới nên theo khuyến nghị bảo mật hiện hành trong [RFC 9325](https://www.rfc-editor.org/rfc/rfc9325.html).

## Resumption và 0-RTT

Sau handshake, server có thể gửi `NewSessionTicket`. Client dùng ticket-derived PSK ở lần kết nối sau để giảm công việc handshake; client vẫn xác nhận `Finished` trong kết nối mới. Nếu PSK được kết hợp với key share mới, kết nối resumption có thêm forward secrecy.

0-RTT cho phép client gửi một số application data ngay trong flight đầu tiên của kết nối resumption. Dữ liệu này được mã hóa bằng key suy ra từ PSK, trước khi server tham gia handshake mới, nên không có forward secrecy cho phần 0-RTT và có thể bị phát lại giữa các kết nối. Chỉ bật khi application protocol mô tả rõ cách chống tác động của replay; TLS library không thể tự biết một thao tác có an toàn khi lặp hay không. Server cũng có thể từ chối early data, và ứng dụng cần quyết định có gửi lại sau handshake không ([RFC 9846, mục 2.3](https://www.rfc-editor.org/rfc/rfc9846.html#section-2.3), [mục 8](https://www.rfc-editor.org/rfc/rfc9846.html#section-8)).

## Record biến bytes thành dữ liệu được bảo vệ

Record layer chia hoặc ghép handshake messages và application data vào record; mỗi alert phải nằm trọn trong đúng một record, không bị chia hay ghép với alert khác. Giới hạn fragment plaintext cơ bản là 16 KiB. Trước khi bật bảo vệ, record mang type và nội dung ở dạng đọc được trên wire. Với TLS 1.3 sau khi đã bật bảo vệ, header ngoài vẫn lộ `application_data`, phiên bản tương thích và độ dài; phần được AEAD bảo vệ có dạng `content || inner_content_type || padding`. `content` có thể là thông điệp handshake đã mã hóa như `Certificate`/`Finished`, alert hoặc application data — không chỉ riêng bytes của ứng dụng. Receiver giải mã rồi đọc `inner_content_type` để biết cách phân tích `content`; header ngoài được đưa vào bước xác thực AEAD như associated data. Vì vậy capture vẫn cho thấy kích thước record và thời điểm, nhưng không lộ loại thông điệp bên trong hay nội dung sau khi mã hóa. Padding có thể che bớt kích thước theo policy, nhưng không giấu IP/port hoặc loại bỏ hoàn toàn traffic analysis ([RFC 9846, §§5.1–5.2](https://www.rfc-editor.org/rfc/rfc9846.html#section-5)).

Hình 18-29 trong *TCP/IP Illustrated* vẽ đường đi `TLSPlaintext → TLSCompressed → TLSCiphertext`, trong đó nén là tùy chọn. Hãy đọc đây như cấu trúc TLS 1.2 trong sách, không phải pipeline hiện hành: khuyến nghị bảo mật cho TLS 1.2 là không bật nén ở record layer vì rủi ro kiểu CRIME; TLS 1.3 đã bỏ cơ chế nén này. Nén certificate trong TLS 1.3 là extension riêng, không phải nén record hay dữ liệu ứng dụng, và có thể giúp giảm kích thước certificate flight ([RFC 9325, §3.3](https://www.rfc-editor.org/rfc/rfc9325.html#section-3.3), [RFC 8879](https://www.rfc-editor.org/rfc/rfc8879.html)).

TLS dùng stream tin cậy, thường là TCP, nhưng ranh giới record không trùng với ranh giới message của ứng dụng. Một message ứng dụng có thể trải qua nhiều record; chiều ngược lại, TLS có thể gom các bytes ứng dụng liên tiếp vào một record. Ứng dụng không được dùng record boundary để suy ra ranh giới message riêng của protocol của nó.

`KeyUpdate` chỉ đổi traffic key theo chiều gửi của endpoint phát message. Ví dụ client gửi `KeyUpdate` dưới key hiện tại; sau message đó, record tiếp theo client gửi dùng thế hệ key mới. Khi nhận được `KeyUpdate`, server đổi key đọc tương ứng; key gửi từ server sang client vẫn giữ nguyên cho đến khi server tự cập nhật. Sequence number của chiều đó bắt đầu lại từ 0 cùng key mới. Nếu message yêu cầu cập nhật ngược lại, peer phải gửi `KeyUpdate` của chính mình trước application record tiếp theo. Hai bên cần nhìn thấy ranh giới cập nhật được bảo vệ bằng key cũ trước khi chấp nhận traffic dùng key mới, nếu không một message bị thiếu có thể bị hiểu nhầm là stream đã kết thúc. Theo RFC hiện hành, implementation phải cập nhật hoặc đóng kết nối trước giới hạn sử dụng an toàn của bộ key theo cipher; bộ đếm key update gửi cũng không được vượt `2^48 − 1` ([RFC 9846, §§4.7.3, 5.3, 5.5](https://www.rfc-editor.org/rfc/rfc9846.html)).

Proxy TLS kết thúc kết nối sẽ giải mã dữ liệu, vì thế kết nối từ proxy tới backend là một trust boundary khác.

## DTLS 1.3 khi transport là datagram

UDP không tự sắp thứ tự, phát lại hay truyền lại packet. DTLS 1.3 dùng các cơ chế riêng để đưa TLS 1.3 qua datagram:

- **Epoch và sequence number:** giúp chọn đúng traffic key và kiểm tra record theo đúng thứ tự số của nó. Nếu bật anti-replay, receiver dùng cửa sổ sequence để loại record đã nhận hoặc quá cũ; DTLS 1.3 cho phép cơ chế này là tùy chọn. Record vẫn có thể đến sai thứ tự và DTLS không biến UDP thành byte stream có thứ tự.
- **Handshake fragmentation và retransmission:** message handshake lớn được chia mảnh; ACK và timer cho phép gửi lại message bị mất. Message handshake giữ sequence number khi retransmit, còn record mới có sequence number riêng.
- **Cookie trong `HelloRetryRequest`:** server có thể yêu cầu client gửi lại `ClientHello` kèm cookie. Điều này kiểm tra client nhận được packet tại địa chỉ nguồn trước khi server đầu tư nhiều tài nguyên, giảm phản xạ/amplification từ địa chỉ giả. Nó không chặn flood từ client thật.
- **Chống replay:** anti-replay ở record layer là tùy chọn; replay của 0-RTT là vấn đề riêng. Ứng dụng vẫn cần request ID, deduplication hoặc thao tác idempotent khi xử lý lặp có thể gây tác hại.

DTLS 1.3 cũng có thể thương lượng Connection ID để tiếp tục nhận diện association khi địa chỉ/port thay đổi, tùy ứng dụng và triển khai. Cơ chế này không thay authentication hay authorization ([RFC 9147, mục 4–5 và 11](https://www.rfc-editor.org/rfc/rfc9147.html)).

Sách cũng nêu DCCP như một transport có thể dùng với DTLS. Đây là profile riêng được mô tả trong [RFC 5238](https://www.rfc-editor.org/rfc/rfc5238.html), không phải điều tự động có khi một thư viện chỉ hỗ trợ DTLS trên UDP. Khi chọn DCCP, cần kiểm tra stack và cách nó phối hợp handshake, retransmission, congestion control và path MTU; bài này dùng UDP để minh họa DTLS 1.3.

## Đóng TLS an toàn: `close_notify` và alert lỗi

Kết thúc một kết nối TLS cũng cần được báo theo protocol. `close_notify` là alert mức `warning`, cho biết bên gửi sẽ không gửi thêm TLS message trên chiều gửi của nó. Nó không tự đóng chiều đọc của bên kia: mỗi phía có thể kết thúc chiều ghi riêng. Sau khi đã nhận `close_notify`, receiver phải bỏ qua dữ liệu TLS đến sau alert đó. Mỗi bên phải gửi `close_notify` trước khi đóng chiều ghi của mình, trừ khi đã gửi alert lỗi ([RFC 9846, §6.1](https://www.rfc-editor.org/rfc/rfc9846.html#section-6.1)).

TCP FIN chỉ báo rằng luồng TCP đã kết thúc; nó không thay cho `close_notify`. Nếu TCP đóng trước khi alert này tới, receiver không thể biết chắc bên gửi đã chủ ý kết thúc dữ liệu hay đường truyền bị cắt giữa chừng. Vì vậy, các bản ghi TLS đã nhận vẫn có thể xác thực đúng, nhưng ứng dụng vẫn phải coi kết thúc đó là bất thường và dùng quy tắc của protocol ứng dụng để quyết định dữ liệu đã đủ chưa. Với protocol có thể tiếp tục dùng transport sau khi TLS đóng, TLS implementation phải nhận `close_notify` trước khi báo end-of-data cho ứng dụng.

Alert lỗi đi theo nhánh khác: các alert lỗi đã định nghĩa và alert không nhận diện đều mang nghĩa fatal trong TLS 1.3; khi phát hoặc nhận alert fatal, hai bên phải đóng kết nối ngay. `user_canceled` báo hủy handshake vì lý do ngoài lỗi protocol, nhưng không thay cho kết thúc có thứ tự: nó phải được theo sau bởi `close_notify`, và receiver nên tiếp tục đọc đến khi nhận alert đóng. Điều này khác với cách đọc alert TLS 1.2 trong sách, nơi mức warning/fatal được mô tả rộng hơn ([RFC 9846, §6](https://www.rfc-editor.org/rfc/rfc9846.html#section-6)).

## Tóm tắt

- Handshake TLS 1.3 xác thực peer, ràng buộc trao đổi khóa vào transcript và dẫn xuất traffic keys.
- `Finished` xác nhận transcript; certificate path và hostname validation vẫn thuộc trách nhiệm của client.
- 0-RTT giảm một vòng trao đổi nhưng có thể bị replay và không có forward secrecy.
- Record dùng AEAD để bảo vệ bytes; kích thước, thời điểm và địa chỉ IP vẫn lộ.
- DTLS 1.3 thêm cơ chế cho loss, reorder, fragmentation, retransmission và return-routability.

## Tự kiểm tra

**Vì sao 0-RTT cần được application protocol cho phép rõ ràng?** Vì dữ liệu có thể bị phát lại và TLS không biết thao tác nào có thể thực hiện lặp an toàn.

**DTLS 1.3 có bảo đảm message đến đúng thứ tự một lần như TCP?** Không; ứng dụng phải tự xử lý thứ tự, mất gói và trùng lặp khi semantics đòi hỏi.

**Sau `ServerHello`, một record có outer type `application_data` thì chắc chắn chứa dữ liệu ứng dụng?** Không. Trong TLS 1.3, handshake hoặc alert cũng có thể nằm trong phần được mã hóa; receiver phải giải mã rồi xem inner content type.

**TCP FIN đã đủ chứng minh peer kết thúc luồng TLS bình thường chưa?** Chưa. Muốn biết peer chủ ý kết thúc chiều gửi TLS, cần `close_notify`; EOF trước alert có thể là kết nối bị cắt và ứng dụng phải kiểm tra tính đầy đủ theo protocol của nó.

**Client gửi `KeyUpdate` thì key gửi từ server sang client cũng đổi ngay không?** Không. Message đổi key gửi của client và key đọc tương ứng ở server; chiều server gửi sang client có secret và trạng thái sequence riêng.

**Nén certificate trong TLS 1.3 có nghĩa là record layer nén application data không?** Không. Certificate compression là extension áp dụng cho certificate handshake; TLS 1.3 không có TLS-level record compression.

**CA ký certificate client rồi thì đã chứng minh client hiện đang giữ private key trong handshake này chưa?** Chưa. Chữ ký CA gắn public key với danh tính; `CertificateVerify` chứng minh quyền giữ private key và ràng buộc nó vào transcript của handshake hiện tại.

**Server đã gửi `Finished` và application data, nhưng chưa nhận `Finished` của client trong mTLS. Server đã xác thực client chưa?** Chưa. Server phải xác minh certificate path, `CertificateVerify` và `Finished` của client trước khi cấp quyền dựa trên danh tính đó.

**TLS bảo vệ dữ liệu sau khi proxy terminate?** Không trên chặng tiếp theo nếu chưa mã hóa lại.

## Đọc tiếp

Certificate lifecycle và CA chain quyết định liệu server identity có được tin không.

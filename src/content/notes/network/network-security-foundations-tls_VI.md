---
title: "Nền tảng bảo mật mạng và TLS"
category: "Network"
tags: ["network", "security", "tls", "cryptography"]
description: "Phân biệt confidentiality, integrity, authentication và theo dõi TLS bảo vệ kết nối ứng dụng."
sources:
  - title: "DNS Queries over HTTPS (RFC 8484)"
    url: "https://www.rfc-editor.org/rfc/rfc8484.html"
  - title: "TLS Encrypted Client Hello (RFC 9849)"
    url: "https://www.rfc-editor.org/rfc/rfc9849.html"
  - title: "The Transport Layer Security (TLS) Protocol Version 1.3 (RFC 9846)"
    url: "https://www.rfc-editor.org/rfc/rfc9846.html"
  - title: "New Protocols Using TLS Must Require TLS 1.3 (RFC 9852)"
    url: "https://www.rfc-editor.org/rfc/rfc9852.html"
  - title: "Prohibiting SSL 2.0 (RFC 6176)"
    url: "https://www.rfc-editor.org/rfc/rfc6176.html"
  - title: "Deprecating TLS 1.0 and TLS 1.1 (RFC 8996)"
    url: "https://www.rfc-editor.org/rfc/rfc8996.html"
  - title: "TLS Renegotiation Indication Extension (RFC 5746)"
    url: "https://www.rfc-editor.org/rfc/rfc5746.html"
  - title: "Encrypt-then-MAC for TLS and DTLS (RFC 7366)"
    url: "https://www.rfc-editor.org/rfc/rfc7366.html"
  - title: "Secure Use of TLS and DTLS (RFC 9325)"
    url: "https://www.rfc-editor.org/rfc/rfc9325.html"
  - title: "Network Ingress Filtering (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "Enhanced Feasible-Path uRPF (BCP 84 / RFC 8704)"
    url: "https://www.rfc-editor.org/rfc/rfc8704.html"
  - title: "stunnel Manual and Authentication Guide"
    url: "https://www.stunnel.org/manual.html"
  - title: "stunnel Authentication"
    url: "https://www.stunnel.org/auth.html"
updated: 2026-10-29
translationKey: "network/network-security-foundations-tls"
---

Bảo mật mạng không phải một tính chất duy nhất. Một giao thức có thể mã hóa nhưng không xác thực đúng peer, hoặc xác thực mà không bảo vệ dữ liệu sau khi session kết thúc. Trước khi chọn công nghệ, xác định attacker, tài sản cần bảo vệ và ranh giới tin cậy.

## Ba mục tiêu cơ bản

- **Confidentiality:** người ngoài không đọc được nội dung.
- **Integrity:** thay đổi trái phép được phát hiện.
- **Authentication:** xác định peer/key hoặc nguồn dữ liệu theo policy.

Ba mục tiêu kinh điển thường được gọi là CIA: confidentiality, integrity và availability. Authentication, authorization, nonrepudiation và auditability là các thuộc tính liên quan nhưng không đồng nghĩa với CIA. Ví dụ, mã hóa có thể giữ bí mật nội dung nhưng không chứng minh người nhận có quyền dùng nội dung đó; chữ ký có thể gắn thông điệp với một key nhưng không làm dịch vụ luôn sẵn sàng.

Khi phân tích threat model, tách tấn công thụ động và chủ động. Nghe lén có thể lộ nội dung chưa mã hóa. Ngay cả khi payload được mã hóa đúng, traffic analysis vẫn có thể lộ người liên lạc, thời điểm hoặc kích thước. Sửa, xóa, sắp xếp lại hay phát lại thông điệp là tấn công chủ động; DoS nhắm vào availability. Mã hóa giúp giảm một số rủi ro nhưng không che hết metadata, chặn mọi replay nếu protocol không kiểm freshness, hay ngăn flooding.

## Bảo mật ở các lớp khác nhau

Bảo vệ link-layer chỉ đi qua một hop; network-layer như IPsec có thể bảo vệ giữa các host/gateway; TLS bảo vệ một kết nối giữa các process/đầu cuối TLS; DNSSEC xác thực dữ liệu DNS theo chuỗi phân cấp; DKIM ký một số nội dung email theo miền gửi. Chọn lớp theo ranh giới cần tin cậy: khi proxy hoặc VPN gateway giải mã/kết thúc bảo vệ rồi chuyển tiếp, đoạn tiếp theo có thể cần lớp bảo vệ riêng.

Encryption đối xứng dùng cùng secret để mã hóa/giải mã; public-key cryptography hỗ trợ key agreement/chữ ký nhưng tốn chi phí hơn. Hash phát hiện thay đổi nhưng không xác thực nếu attacker thay cả hash; MAC dùng secret chung; chữ ký số xác nhận dữ liệu gắn với private key mà verifier tin cậy.

## Giảm bề mặt dịch vụ

Mỗi listener thêm một chương trình, cấu hình và đường xác thực cần được bảo vệ. Tắt dịch vụ không dùng; giới hạn dịch vụ còn lại theo interface, nguồn truy cập và firewall; dùng account/quyền tối thiểu; giữ hệ điều hành và package public-facing trong thời gian còn nhận security update; theo dõi log và cảnh báo. Firewall giảm đường tiếp cận, nhưng không vá lỗ hổng trong một dịch vụ đã được phép truy cập.

Các sự cố có thể dẫn tới chiếm quyền, từ chối dịch vụ hoặc cài mã độc; mỗi loại cần kiểm soát khác nhau. Telnet và rlogin truyền phiên không mã hóa; đăng nhập FTP thông thường cũng có thể để lộ credential. Không dùng giao thức gửi mật khẩu ở dạng rõ trên mạng không tin cậy; dùng SSH/SFTP hoặc phương án có mã hóa và xác thực endpoint được cấu hình đúng. SSH bảo vệ phiên quản trị nếu client xác minh đúng host key; TLS bảo vệ kết nối tới đúng endpoint khi certificate được kiểm tra. Mã hóa không ngăn app bị khai thác, endpoint bị chiếm quyền, hay flood làm cạn tài nguyên. Linux cũng có thể chạy mã độc: chỉ cài package từ nguồn tin cậy và cập nhật theo quy trình.

Kiểm tra port bằng Nmap chỉ có ý nghĩa trong phạm vi bạn sở hữu hoặc được ủy quyền. Kết quả phản ánh những gì nguồn quét nhìn thấy qua route/firewall tại thời điểm scan; nó không chứng minh ứng dụng không có lỗ hổng. Xem [chẩn đoán bằng packet capture](../network-diagnostics-packet-capture/) và [network service trên Linux](../linux-network-services-and-sockets/) để xác định listener cùng policy đang bảo vệ nó.

## TLS handshake khái quát

Trong TLS 1.3, hai đầu thương lượng key share và thuật toán; certificate cùng `CertificateVerify` xác thực server, còn `Finished` xác nhận transcript handshake. Sau khi dẫn xuất traffic key, record protocol bảo vệ application data. Resumption có thể dùng PSK; 0-RTT cho phép gửi sớm nhưng có nguy cơ replay và không có đầy đủ forward secrecy. RFC hiện hành là [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html); [RFC 9852](https://www.rfc-editor.org/rfc/rfc9852.html) yêu cầu protocol mới dùng TLS phải yêu cầu TLS 1.3. TLS không che IP đích, kích thước hay thời điểm packet. DoH mã hóa trao đổi DNS giữa client và resolver; ECH có thể che hostname thật trong SNI khỏi observer trên đường truyền nếu được triển khai đúng, nhưng vẫn để lộ địa chỉ IP và một số metadata ([RFC 8484](https://www.rfc-editor.org/rfc/rfc8484.html), [RFC 9849](https://www.rfc-editor.org/rfc/rfc9849.html)).

### Khi thương lượng và xử lý lỗi tạo ra kênh rò rỉ

Một attacker không nhất thiết phải phá thuật toán mã hóa. Đôi khi họ chỉ cần làm hai đầu chọn cơ chế yếu hơn dự kiến, hoặc quan sát một khác biệt nhỏ trong cách endpoint báo lỗi.

| Kiểu tấn công | Điều attacker làm hoặc quan sát | Bài học và ranh giới hiện nay |
| --- | --- | --- |
| Hạ cấp phiên bản/cipher | Kẻ đứng giữa can thiệp thông điệp thương lượng để hai đầu tưởng peer chỉ hỗ trợ lựa chọn yếu hơn. Sách minh họa bằng SSL 2.0; đây là ví dụ lịch sử. | Không được thương lượng SSL 2.0; RFC 9846 cũng cấm phiên bản thấp hơn TLS 1.2. TLS 1.3 có downgrade sentinel trong `ServerHello.random`; client cần kiểm tra marker theo RFC 9846. Đừng biến cơ chế cũ thành hướng dẫn bật fallback yếu. |
| Padding oracle với CBC | Nếu endpoint xử lý giải mã, padding và MAC theo thứ tự làm lộ khác biệt qua alert hoặc thời gian, attacker có thể sửa ciphertext rồi hỏi lặp lại. Từng phản hồi chỉ lộ rất ít, nhưng chuỗi phản hồi có thể giúp suy ra plaintext. | TLS 1.3 dùng AEAD. Với TLS 1.2, hướng dẫn hiện hành ưu tiên AEAD; CBC không nên được chọn trừ khi hai bên thương lượng Encrypt-then-MAC theo RFC 7366. Endpoint cũng không nên làm lộ oracle qua phản hồi có thể phân biệt. |
| Chèn prefix qua renegotiation | Attacker gửi dữ liệu trên kết nối TLS của mình, rồi ghép handshake renegotiation do client thật khởi tạo vào cùng kết nối. Nếu server không gắn hai handshake với nhau, nó có thể nhầm prefix của attacker là dữ liệu từ client. | RFC 5746 gắn renegotiation với kết nối trước đó bằng `renegotiation_info`; TLS 1.3 loại bỏ renegotiation. Với TLS 1.2, triển khai phải hỗ trợ secure renegotiation theo RFC 9325. |

Các ví dụ này cho thấy một giao thức phải bảo vệ cả lựa chọn thuật toán, trạng thái handshake và cách xử lý lỗi. Bảo mật của cipher không giúp nếu attacker khiến peer chọn suite yếu, nếu ciphertext không được xác thực trước khi dùng, hoặc nếu hai phiên bị ghép sai danh tính.

§18.12 mở rộng khái niệm tấn công ra ngoài lỗi code: attacker có thể khai thác thuật toán yếu, khóa quá ngắn hoặc dễ đoán, cách ghép các thành phần không an toàn, hay một kênh phụ rò rỉ thông tin. Sách nhắc VENONA như ví dụ lịch sử về cryptanalysis. Khi đọc một case, lần theo bốn câu hỏi: attacker quan sát hoặc sửa được gì; điều kiện nào khiến hệ thống lộ thông tin; thuộc tính nào bị mất; và cơ chế nào thực sự chặn đường đó? Cách hỏi này giúp ta không đồng nhất “dùng thuật toán mạnh” với “cả protocol đã an toàn”.

Địa chỉ nguồn trong IP header tự nó không chứng minh ai đã gửi packet. Nó giúp mạng tìm đường trả lời, nhưng một máy có thể ghi vào header địa chỉ của một máy khác. Vì thế, khi một dịch vụ chỉ tin địa chỉ IP mà không xác thực peer, nó có thể nhầm địa chỉ giả với danh tính thật.

### Theo dấu một packet giả mạo qua biên ISP

Giả sử ISP cấp cho mạng A tiền tố `198.51.100.0/24`. Một máy đã bị chiếm quyền trong mạng A gửi TCP SYN tới máy chủ `203.0.113.80`, nhưng ghi `192.0.2.9` vào địa chỉ nguồn của IP header. Các địa chỉ trong ví dụ này dành cho tài liệu; chúng chỉ giúp theo dõi quan hệ giữa tiền tố và đường đi.

| Điểm quan sát | Điều router thấy | Kết quả |
| --- | --- | --- |
| Gói đi từ mạng A vào ISP | Gói khai `source = 192.0.2.9`, `destination = 203.0.113.80` | Địa chỉ nguồn là một lời khai trong header; riêng nó không chứng minh máy nào đã tạo gói. |
| Cổng khách hàng của ISP | Cổng này chỉ được phép nhận nguồn thuộc `198.51.100.0/24` | Bộ lọc ingress so tiền tố nguồn với phạm vi hợp lệ trên cổng. Vì `192.0.2.9` nằm ngoài phạm vi, ISP loại gói trước khi chuyển tiếp. |
| Nếu biên mạng không lọc | Máy chủ nhận SYN mang địa chỉ nguồn giả | Máy chủ có thể gửi SYN-ACK tới địa chỉ bị giả mạo và giữ tài nguyên chờ phản hồi; trên một đường định tuyến thực, bên thứ ba có thể nhận lưu lượng không mong muốn. Kẻ tấn công làm khó việc truy nguồn, nhưng packet không chứng minh được nó đến từ chủ sở hữu địa chỉ đó. |

Đây là mục tiêu của **source-address validation** ở biên mạng. BCP 38 mô tả việc chỉ cho phép các tiền tố nguồn phù hợp với mạng đi vào từ cổng đó. Biện pháp này chặn spoofing *ngoài* các tiền tố được phép; nó không xác thực từng thiết bị, không ngăn máy bị chiếm quyền dùng một địa chỉ hợp lệ trong tiền tố, và không dừng flood dùng nguồn hợp lệ.

uRPF là một cách kiểm tra nguồn dựa trên bảng định tuyến và interface nhận gói. Strict uRPF có thể loại nhầm packet hợp lệ nếu đường quay về theo route tốt nhất đi qua một interface khác; điều này thường cần được tính đến ở mạng bất đối xứng hoặc multihomed. Các biến thể feasible-path linh hoạt hơn. RFC 8704 mô tả enhanced feasible-path uRPF, có thể chấp nhận một tập đường hợp lệ rộng hơn khi các tiền tố được học từ cùng origin AS trên nhiều interface. Kết quả vẫn phụ thuộc topology, dữ liệu định tuyến đã được kiểm tra và policy triển khai; không có một chế độ uRPF phù hợp cho mọi mạng.

### Lọc tiền tố không phải xác thực danh tính

Nếu kẻ tấn công ghi vào packet một địa chỉ *nằm trong* `198.51.100.0/24`, bộ lọc của ISP có thể cho qua vì nguồn phù hợp với mạng A. Bộ lọc xác nhận tính hợp lý của tiền tố tại một ranh giới mạng; nó không biết user, process hay thiết bị nào đã gửi packet. TLS giải quyết một câu hỏi khác: client xác thực endpoint theo certificate policy và bảo vệ dữ liệu trên kết nối TLS. Dùng cả hai lớp có thể giảm hai rủi ro khác nhau, nhưng không lớp nào tự thay thế lớp kia.

Certificate gắn public key với identity theo CA chain và hostname. Client cần validate chain, thời hạn, hostname và policy. Chấp nhận mọi certificate hoặc tắt verification phá mục tiêu chống MITM.

## Key, nonce và forward secrecy

Ephemeral Diffie-Hellman cho forward secrecy trong thiết kế phù hợp: lộ key dài hạn sau này không nhất thiết giải mã được session đã ghi trước. Nonce cần duy nhất theo yêu cầu cipher; random number yếu có thể phá bảo mật. Không tự thiết kế cipher/protocol.

## TLS giới hạn ở đâu?

TLS bảo vệ một hop từ client tới TLS endpoint. Nếu proxy/terminator giải mã rồi chuyển tiếp plaintext, cần bảo vệ hop tiếp theo. TLS không khắc phục application authorization, injection, compromised endpoint hoặc secret lưu không an toàn.

Ví dụ Hình 5-8 trong *Designing Distributed Systems*: trình duyệt mở HTTPS tới Nginx; Nginx kết thúc TLS rồi gửi HTTP tới Varnish và app. Hình còn chỉ một đường HTTP riêng từ client tới Varnish; đó là lối vào song song nằm ngoài hop TLS ở Nginx. Chứng thư ở edge không làm cho hai hop sau được mã hóa, cũng không bảo vệ đường vào trực tiếp này. Nếu cần bảo vệ end-to-end qua hạ tầng nội bộ, mỗi hop cần một kênh TLS được xác thực riêng, hoặc một lớp tunnel có contract tương ứng; đừng nhầm “HTTPS ở browser” với “mọi request nội bộ đều encrypted”. Ví dụ của sách phản ánh kiến trúc và cấu hình thời điểm xuất bản. Xem [identity, certificate và bảo vệ dữ liệu giữa service](/vi/notes/system-design/service-security-identity-and-secrets/) để chọn trust boundary và quản lý certificate.

Một TLS wrapper như stunnel có thể thêm TLS trước một dịch vụ chỉ hiểu giao thức rõ. Khi đó wrapper là TLS endpoint: đoạn bên ngoài được mã hóa, còn đoạn từ wrapper tới dịch vụ nội bộ có thể vẫn là plaintext. Client mode phải xác minh certificate/hostname của server; chỉ mã hóa mà không xác thực peer vẫn có thể bị MITM. Wrapper cũng không tự thêm quyền người dùng hay bảo vệ ứng dụng khỏi lỗi logic.

## Tóm tắt

- Confidentiality, integrity và authentication là mục tiêu khác nhau.
- Hash, MAC, chữ ký và encryption có semantics khác.
- TLS xác thực peer theo certificate policy rồi bảo vệ dữ liệu trên connection.
- Tắt certificate validation phá chống giả mạo server.
- TLS bảo vệ tới endpoint termination, không thay authorization/application security.

## Tự kiểm tra

**HTTPS nghĩa dữ liệu an toàn sau khi server giải mã?** Không; TLS bảo vệ khi truyền, app vẫn phải bảo vệ dữ liệu.

**Hash file chứng minh tác giả?** Không nếu không có MAC/chữ ký và trust anchor.

**TLS ngăn mọi MITM nếu client bỏ verify?** Không.

**TLS 1.3 có thể đàm phán phiên bản thấp hơn không? Nếu có, vì sao vẫn cần kiểm tra downgrade marker?** Nó có thể kết nối server chỉ hỗ trợ TLS 1.2; marker giúp client phát hiện một số trường hợp server TLS 1.3 bị ép thương lượng thấp hơn. Client vẫn phải kiểm tra kết quả handshake và policy phiên bản.

**Nếu TLS 1.2 CBC endpoint báo lỗi padding nhanh hơn lỗi MAC, có thể coi khác biệt ấy vô hại vì ciphertext đã mã hóa không?** Không. Khác biệt quan sát được có thể thành oracle; dùng AEAD hoặc Encrypt-then-MAC được thương lượng, và không để phản hồi tiết lộ loại lỗi.

**Một packet đi vào ISP qua đường dự phòng có thể bị strict uRPF loại dù địa chỉ nguồn hợp lệ không?** Có. Nếu route tốt nhất để quay về nguồn trỏ sang interface khác, phép kiểm tra nghiêm ngặt theo hướng có thể báo sai. Policy source-validation cần mô tả các đường hợp lệ của mạng; với định tuyến nhiều đường, feasible-path là một lựa chọn cần cấu hình và kiểm tra theo topology.

## Đọc tiếp

IPsec bảo vệ traffic ở tầng IP; EAP/802.1X kiểm soát truy cập vào LAN.

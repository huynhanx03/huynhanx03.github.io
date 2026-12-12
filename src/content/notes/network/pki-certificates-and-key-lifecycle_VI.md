---
title: "Certificate, CA và vòng đời key trong PKI"
category: "Network"
tags: ["network", "security", "pki", "certificate"]
description: "Hiểu X.509 chain, hostname validation, revocation và trách nhiệm vận hành private key."
sources:
  - title: "Internet X.509 Public Key Infrastructure Certificate and CRL Profile (RFC 5280)"
    url: "https://www.rfc-editor.org/rfc/rfc5280.html"
  - title: "Service Identity in TLS (RFC 9525)"
    url: "https://www.rfc-editor.org/rfc/rfc9525.html"
  - title: "Textual Encodings of PKIX, PKCS, and CMS Structures (RFC 7468)"
    url: "https://www.rfc-editor.org/rfc/rfc7468.html"
  - title: "PKCS #12: Personal Information Exchange Syntax (RFC 7292)"
    url: "https://www.rfc-editor.org/rfc/rfc7292.html"
  - title: "PBMAC1 in PKCS #12 Syntax (RFC 9879)"
    url: "https://www.rfc-editor.org/rfc/rfc9879.html"
  - title: "Server-Based Certificate Validation Protocol (RFC 5055)"
    url: "https://www.rfc-editor.org/rfc/rfc5055.html"
  - title: "OpenPGP (RFC 9580)"
    url: "https://www.rfc-editor.org/rfc/rfc9580.html"
updated: 2026-10-29
translationKey: "network/pki-certificates-and-key-lifecycle"
---

Public Key Infrastructure (PKI) liên kết public key với danh tính thông qua certificate và chain CA. Client tin một tập trust anchor, kiểm chữ ký từng certificate lên chain tới anchor, rồi kiểm hostname/time/usage theo policy.

## X.509 chain

Leaf certificate thường chứa subject/SAN, public key, validity interval, key usage và issuer. Intermediate CA ký leaf; root CA được trust store cài sẵn. Root self-signed không tự đáng tin chỉ vì chữ ký hợp lệ; trust đến từ cài đặt/policy client.

Khi xác thực dịch vụ DNS, client phải so tên host với DNS-ID trong Subject Alternative Name (SAN); Common Name không dùng để nhận diện service theo RFC 9525. Certificate hợp lệ cho hostname vẫn không chứng minh backend hiện tại là service mong muốn nếu app kết nối nhầm tên.

Certificate còn có thời hạn, serial number, issuer, public key và extensions quy định phạm vi sử dụng. `Basic Constraints` phân biệt CA với end-entity; `Key Usage`/`Extended Key Usage` giới hạn thao tác hoặc vai trò; SAN có thể chứa nhiều DNS name; AIA/CDP trỏ tới thông tin issuer hoặc trạng thái. Extension được đánh dấu critical phải được client hiểu và chấp nhận, nếu không certificate path cần thất bại theo quy tắc xác thực. Certificate chỉ ràng buộc identity với key trong policy đã ký; nó không cấp quyền ứng dụng tự động.

PKI kiểu CA xây chain từ leaf qua intermediate tới trust anchor có sẵn trong máy. Chữ ký hợp lệ trên từng mắt xích chưa đủ: client còn phải kiểm đường dẫn, thời hạn, mục đích, danh tính/hostname và policy.

Không phải hệ thống nào cũng xây niềm tin theo đúng một mô hình. PKI X.509 thường dùng CA ký certificate để tạo đường dẫn tới trust anchor mà client đã chọn. OpenPGP có thể dựa vào các chữ ký chứng nhận giữa những người dùng và policy cục bộ về việc ai là introducer đáng tin — thường được gọi là *web of trust*. Một chữ ký hợp lệ cho biết key đã ký dữ liệu; chính sách tin cậy mới quyết định chữ ký đó có tạo được đường tin cậy hay không ([RFC 9580](https://www.rfc-editor.org/rfc/rfc9580.html)).

Việc kiểm tra path cũng có thể được giao cho một máy chủ bằng SCVP. Client gửi certificate cùng policy cần áp dụng; server xây hoặc xác minh đường dẫn, có thể gồm kiểm tra trạng thái thu hồi, rồi trả kết quả. Điều này giảm phần xử lý phía client nhưng không xóa câu hỏi “có tin server và policy này không?” SCVP tự nó không mã hóa request/response, nên cần bảo vệ tính toàn vẹn và tính bí mật bằng transport hoặc cơ chế thông điệp phù hợp ([RFC 5055](https://www.rfc-editor.org/rfc/rfc5055.html)).

## Định dạng file và gói chuyển certificate

Hãy tách **cấu trúc dữ liệu** khỏi **cách ghi ra file**. DER là cách mã hóa nhị phân một cấu trúc ASN.1. PEM là dạng văn bản có nhãn `BEGIN`/`END`, thường chứa dữ liệu DER đã được biểu diễn bằng Base64. PEM giúp gửi và kiểm tra bằng công cụ văn bản, nhưng bản thân nó không mã hóa hay bảo vệ private key. Phần mở rộng như `.cer` hoặc `.crt` không phải lúc nào cũng cho biết file chứa DER hay PEM; hãy kiểm tra định dạng thực tế và nội dung file ([RFC 7468](https://www.rfc-editor.org/rfc/rfc7468.html)).

PKCS #12, thường gặp với đuôi `.p12` hoặc `.pfx`, là **container chuyển giao** có thể gói certificate, private key và một số thông tin liên quan. File này có thể mang cả public certificate lẫn bí mật cần bảo vệ; việc đặt mật khẩu không thay cho kiểm tra thuật toán bảo vệ và khả năng tương thích. RFC 9879 bổ sung PBMAC1 vào PKCS #12 để dùng các cơ chế dẫn xuất khóa hiện đại hơn cho kiểm tra toàn vẹn; phần mềm cũ có thể chưa hiểu lựa chọn này. Khi xuất/nhập hoặc chuyển định dạng bằng công cụ như OpenSSL, cần xác nhận container có private key hay không và giới hạn quyền đọc file kết quả ([RFC 7292](https://www.rfc-editor.org/rfc/rfc7292.html), [RFC 9879](https://www.rfc-editor.org/rfc/rfc9879.html)).

## Expiry, revocation và renewal

Certificate hết hạn cần gia hạn trước hạn và reload service đúng cách. Revocation qua CRL/OCSP có các trade-off availability/privacy/cache; một số client soft-fail hoặc không kiểm tra trực tuyến. Không dựa vào revocation như cách duy nhất thu hồi secret/key.

CRL là danh sách đã ký của CA, thường chứa serial bị thu hồi và mốc cập nhật; OCSP trả trạng thái cho certificate cụ thể. Cả hai đòi hỏi client tin chữ ký/trust chain và quyết định xử lý khi không lấy được trạng thái. Certificate bị thu hồi không xóa private key đã lộ, nên phải thay key/certificate và xử lý mọi nơi đang dùng key đó.

## Private key

Private key phải được bảo vệ khỏi đọc/backup/log trái phép; dùng HSM/KMS khi threat model yêu cầu. Rotation cần rollout overlap để client/server có thời gian cập nhật. Một certificate có thể bị copy tới nhiều server; cần biết phạm vi compromise.

## Tóm tắt

- Certificate nối public key với identity qua CA chain.
- Trust anchor đến từ trust store/policy, không chỉ từ chữ ký toán học.
- Hostname, thời hạn và key usage đều cần validate.
- Revocation/renewal có semantics vận hành và availability khác nhau.
- DER/PEM là cách biểu diễn; PKCS #12 là container có thể chứa private key.
- Giao việc kiểm tra cho SCVP không xóa yêu cầu tin validator và policy của nó.
- Private key lifecycle là phần cốt lõi của bảo mật TLS/IPsec.

## Tự kiểm tra

**Certificate chain ký đúng nghĩa client tin?** Chưa; chain phải kết thúc ở trust anchor và hostname/policy đúng.

**Certificate cho `api.example.com` dùng được cho mọi subdomain?** Không trừ khi SAN/wildcard rules cho phép.

**OCSP luôn được kiểm tra và bắt buộc fail closed?** Client behavior khác nhau.

**PEM có tự mã hóa private key không?** Không; đó là cách biểu diễn văn bản. Private key cần được bảo vệ riêng.

**Giao certificate qua PKCS #12 có nghĩa client tự tin certificate?** Không; container chỉ đóng gói dữ liệu. Client vẫn phải kiểm chain, danh tính và policy.

## Đọc tiếp

Quay lại [TLS](/vi/notes/network/network-security-foundations-tls/) để ghép PKI vào handshake.

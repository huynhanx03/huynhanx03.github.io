---
title: "DNSSEC và DKIM: xác thực DNS và email"
category: "Network"
tags: ["network", "dnssec", "dkim", "email security"]
description: "Hiểu chain of trust DNSSEC và chữ ký DKIM, cùng những gì mỗi cơ chế không bảo đảm."
sources:
  - title: "DNS Security Introduction and Requirements (RFC 4033)"
    url: "https://www.rfc-editor.org/rfc/rfc4033.html"
  - title: "Resource Records for the DNS Security Extensions (RFC 4034)"
    url: "https://www.rfc-editor.org/rfc/rfc4034.html"
  - title: "Protocol Modifications for the DNS Security Extensions (RFC 4035)"
    url: "https://www.rfc-editor.org/rfc/rfc4035.html"
  - title: "DNS Security Extensions (DNSSEC)"
    url: "https://www.rfc-editor.org/rfc/rfc9364.html"
  - title: "DNSSEC Hashed Authenticated Denial of Existence (RFC 5155)"
    url: "https://www.rfc-editor.org/rfc/rfc5155.html"
  - title: "Preventing Use of Recursive Nameservers in Reflector Attacks (RFC 5358)"
    url: "https://www.rfc-editor.org/rfc/rfc5358.html"
  - title: "Network Ingress Filtering (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "DNSSEC Cryptographic Algorithm Recommendation Update Process (RFC 9904)"
    url: "https://www.rfc-editor.org/rfc/rfc9904.html"
  - title: "DNSSEC Algorithm Numbers Registry"
    url: "https://www.iana.org/assignments/dns-sec-alg-numbers"
  - title: "DNSSEC DS Digest Algorithms Registry"
    url: "https://www.iana.org/assignments/ds-rr-types"
  - title: "DNS64: DNS Extensions for Network Address Translation from IPv6 Clients to IPv4 Servers (RFC 6147)"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "Secret Key Transaction Authentication for DNS (TSIG) (RFC 8945)"
    url: "https://www.rfc-editor.org/rfc/rfc8945.html"
  - title: "DNS Request and Transaction Signatures (RFC 2931)"
    url: "https://www.rfc-editor.org/rfc/rfc2931.html"
  - title: "DomainKeys Identified Mail (DKIM) Signatures (RFC 6376)"
    url: "https://www.rfc-editor.org/rfc/rfc6376.html"
  - title: "Cryptographic Algorithm and Key Usage Update to DKIM (RFC 8301)"
    url: "https://www.rfc-editor.org/rfc/rfc8301.html"
  - title: "A New Cryptographic Signature Method for DKIM (RFC 8463)"
    url: "https://www.rfc-editor.org/rfc/rfc8463.html"
updated: 2026-10-29
translationKey: "network/dnssec-dkim-integrity"
---

DNSSEC và DKIM dùng chữ ký số để xác thực dữ liệu trong các hệ thống khác nhau. DNSSEC xác thực record DNS theo chain of trust; DKIM gắn chữ ký vào một số header/body email theo domain gửi. Không cơ chế nào mã hóa nội dung hay tự chứng minh người dùng cụ thể là đáng tin.

## DNSSEC chain

Zone ký record set bằng private key; DNSKEY/RRSIG cùng DS ở zone cha nối trust chain từ trust anchor của resolver. NSEC/NSEC3 có thể chứng minh một tên/record không tồn tại theo cách protocol định nghĩa.

Resolver validating kiểm tra chữ ký/thời hạn/chain. Nếu dữ liệu signed không hợp lệ, câu trả lời có thể bị coi bogus và trả SERVFAIL. Key rollover, delegation và registrar DS record cần vận hành đồng bộ.

Trong query, bit `DO` nằm trong OPT của EDNS và cho biết client muốn nhận các record DNSSEC. Bit `CD` trong DNS header cho recursive resolver biết client muốn nhận dữ liệu kể cả khi validation tại resolver thất bại, để phía client có thể tự kiểm tra. Trong response, bit `AD` là xác nhận của resolver rằng dữ liệu liên quan đã được xác thực. Client chỉ nên tin cờ này khi tin resolver và có đường kết nối an toàn tới resolver đó ([RFC 4035](https://www.rfc-editor.org/rfc/rfc4035.html)).

Resolver validating phân loại dữ liệu là secure, insecure, bogus hoặc indeterminate. Một delegation không có DS có thể được xác nhận là insecure; nhưng nếu zone đã được xác thực là secure mà thiếu chữ ký cần thiết, dữ liệu có thể là bogus. Vì vậy, cần diễn giải việc không thấy chữ ký theo trạng thái của chain of trust.

DNSKEY công bố public key trong zone; DS ở zone cha chứa digest để nối key của zone con vào chain; RRSIG ký RRset. NSEC/NSEC3 giúp resolver xác thực câu trả lời phủ định, chẳng hạn tên hoặc loại record không tồn tại. NSEC lộ thứ tự tên zone nên có thể cho phép zone enumeration. NSEC3 băm tên, nhưng không biến DNS thành bí mật: tên đoán được vẫn có thể thử, và DNSSEC không cung cấp confidentiality hay DoS protection. DNSSEC xác thực dữ liệu DNS, không xác thực người dùng ứng dụng.

Zone dùng NSEC3 có thể công bố thêm `NSEC3PARAM`, chứa tham số để phía quản trị tạo chuỗi NSEC3. Resolver dùng các bản ghi NSEC3 trong câu trả lời phủ định để kiểm tra khoảng tên; `NSEC3PARAM` không mã hóa tên và không thay cho bằng chứng NSEC3 trong câu trả lời ([RFC 5155](https://www.rfc-editor.org/rfc/rfc5155.html)).

Một NSEC record có thể cho biết tên owner (*owner name*, tên chủ record) kế tiếp theo thứ tự DNS và các loại record hiện diện ở tên đó. Nếu `alpha.example` trỏ tới `gamma.example`, câu trả lời phủ định nằm giữa hai tên vừa chứng minh rằng tên được hỏi không tồn tại, vừa để lộ đoạn thứ tự tên. Người đọc có thể lần theo các NSEC record để dựng danh sách tên chủ record của zone. NSEC3 che thứ tự tên bằng hash và làm việc thu thập tốn công hơn; nó không phải mã hóa, nên tên phổ biến hoặc dễ đoán vẫn có thể bị thử.

DNSSEC cũng không ngăn phản xạ/khuếch đại. Hãy theo một request UDP bị giả nguồn: attacker gửi query nhỏ tới resolver mở nhưng ghi địa chỉ nạn nhân làm source; resolver trả response lớn hơn, có thể gồm DNSSEC records, và chỉ cần truy vấn đệ quy nếu dữ liệu chưa có trong cache. Response đi tới nạn nhân. Chữ ký xác thực dữ liệu DNS trong response, không xác minh địa chỉ nguồn của query và không ngăn response bị phản xạ. Vì vậy, hạn chế recursion cho đúng client và lọc packet có source giả ở biên mạng; đây là hai lớp vận hành khác nhau ([RFC 5358](https://www.rfc-editor.org/rfc/rfc5358.html), [BCP 38](https://www.rfc-editor.org/rfc/rfc2827.html)).

Sách nêu rằng chữ ký DNSSEC không thể bị thu hồi. Cần hiểu đây là thiếu cơ chế thu hồi tức thời cho mọi bản sao đã cache, không phải chữ ký còn hợp lệ mãi: `RRSIG` có thời điểm bắt đầu và hết hạn, và validator không được dùng chữ ký ngoài khoảng đó. Khi key bị lộ, operator phải thay đổi dữ liệu/chữ ký và đồng bộ key/DS theo quy trình đổi key; cache cũ vẫn khiến thời gian phục hồi phụ thuộc TTL và hạn chữ ký ([RFC 4034](https://www.rfc-editor.org/rfc/rfc4034.html), [RFC 9364](https://www.rfc-editor.org/rfc/rfc9364.html)).

DNSSEC và transaction signature bảo vệ hai việc khác nhau. DNSSEC ký RRset để resolver kiểm tra nguồn gốc và tính toàn vẹn của dữ liệu trong zone. TSIG dùng secret chung để xác thực một giao dịch giữa hai DNS agent đã cấu hình cùng khóa, thường dùng cho dynamic update hoặc zone transfer. SIG(0) ký một DNS message bằng private key; response có thể được gắn với request và server đã trả lời. Nhưng transaction signature không trực tiếp xác thực từng RRset như DNSSEC. Vì vậy, TSIG/SIG(0) không thay thế DNSSEC, và một chữ ký message hợp lệ cũng không tự quyết định quyền cập nhật zone ([RFC 2931](https://www.rfc-editor.org/rfc/rfc2931.html), [RFC 8945](https://www.rfc-editor.org/rfc/rfc8945.html)).

TSIG là bản ghi điều khiển cho một giao dịch, không phải dữ liệu DNS để cache. Khi tính HMAC, DNS message được lấy trước khi thêm TSIG; các trường TSIG như tên khóa, thuật toán, thời gian và cửa sổ `Fudge` cũng tham gia phép tính. Sau đó TSIG được đặt cuối phần Additional. Thời gian được ký giúp giới hạn cửa sổ phát lại. MAC của response còn phụ thuộc MAC request đã xác thực, nên response được buộc vào đúng request. Với zone transfer qua TCP, các thông điệp tiếp theo nối với MAC trước đó để phát hiện stream bị sửa hoặc bị chiếm giữa chừng ([RFC 8945](https://www.rfc-editor.org/rfc/rfc8945.html)).

Hãy tách ví dụ trong sách khỏi cấu hình hiện nay: packet capture ở Hình 18-45 dùng HMAC-MD5 vì đó là cấu hình của lần ghi lại. RFC 8945 quy định triển khai TSIG phải hỗ trợ HMAC-SHA-256 và khuyến nghị dùng thuật toán này; HMAC-MD5 không được dùng (`MUST NOT`). Hai bên vẫn phải thống nhất key name, thuật toán và secret. TSIG không tự phân phối secret, nên việc tạo, lưu và xoay secret là một phần vận hành riêng.

Khi vận hành DNSSEC, chọn thuật toán ký DNSKEY và digest của DS từ hai registry IANA riêng, rồi xác nhận signer, resolver và registrar đều hỗ trợ trước khi chuyển đổi. Hiện ECDSA P-256 với SHA-256 và Ed25519 được khuyến nghị cho ký zone; SHA-256 được khuyến nghị cho digest DS. Hãy kiểm tra lại registry trong mỗi lần thiết kế hoặc rollover vì trạng thái có thể thay đổi ([RFC 9904](https://www.rfc-editor.org/rfc/rfc9904.html), [DNSSEC Algorithm Numbers](https://www.iana.org/assignments/dns-sec-alg-numbers), [DS Digest Algorithms](https://www.iana.org/assignments/ds-rr-types)).

DNS64 có thể tổng hợp AAAA từ A. Bản ghi AAAA tổng hợp không phải RRset gốc được ký, nên resolver phải phối hợp việc tổng hợp với DNSSEC validation; nếu không, client validating có thể xem dữ liệu tổng hợp là bogus. [RFC 6147](https://www.rfc-editor.org/rfc/rfc6147.html) mô tả cách DNS64 tương tác với DNSSEC và giới hạn của cơ chế này.

## DKIM

Mail sender chọn một số header/body canonicalization rồi ký bằng private key. Public key được công bố trong DNS dưới selector. Receiver tra key, kiểm chữ ký và có thể dùng kết quả cùng SPF/DMARC để quyết định xử lý.

DKIM chứng minh message được ký bởi key tương ứng và một số nội dung không đổi theo quy tắc; nó không chứng minh human author hoặc bảo đảm không phishing. Forwarding/list modification có thể ảnh hưởng chữ ký tùy nội dung thay đổi.

Selector `s=` và signing domain `d=` xác định TXT record public key theo tên dạng `<selector>._domainkey.<domain>`. Header `h=` liệt kê các header field được ký; `bh=` là digest của body, còn `b=` chứa chữ ký trên các header field đó cùng header `DKIM-Signature` đã canonicalize (với giá trị `b=` được để trống khi tính chữ ký) ([RFC 6376](https://www.rfc-editor.org/rfc/rfc6376.html)). Canonicalization cho phép một số thay đổi định dạng phổ biến mà chữ ký vẫn hợp lệ, nhưng không thể bảo đảm mọi phần nội dung/metadata email đều được ký. DKIM xác nhận domain sở hữu key đã ký, không nhất thiết là tác giả hiển thị hoặc mailbox người gửi. SPF và DKIM có thể bổ trợ nhau; chính sách nhận thư (ví dụ DMARC) là lớp quyết định riêng.

### Chuẩn hóa trước khi ký: simple và relaxed

Thẻ `c=` chọn cách chuẩn hóa header và body riêng biệt, theo dạng `c=header/body`. Nếu thiếu thẻ này, mặc định là `simple/simple`. Chuẩn hóa tạo bản biểu diễn để tính hash; nó không sửa email sẽ được gửi đi. Hai chế độ khác nhau ở mức thay đổi định dạng nào được bỏ qua:

| Phần | `simple` | `relaxed` |
| --- | --- | --- |
| Header | Giữ nguyên tên field, chữ hoa/thường và khoảng trắng như lúc nhận. | Đổi tên field thành chữ thường, gộp khoảng trắng liên tiếp, bỏ khoảng trắng quanh dấu hai chấm và xử lý dòng header bị xuống hàng. |
| Body | Giữ nguyên khoảng trắng trong các dòng; bỏ các dòng rỗng ở cuối và bảo đảm phần body kết thúc bằng CRLF. | Gộp khoảng trắng liên tiếp trong một dòng thành một dấu cách, bỏ khoảng trắng cuối dòng và các dòng rỗng ở cuối. |

Ví dụ, với header `SUBJECT: <HTAB>Build   systems<SP>`, `simple` giữ nguyên tên field, chữ hoa/thường và khoảng trắng; `relaxed` đưa nó về `subject:Build systems`. Với body `Deploy   now<SP><HTAB><CRLF><CRLF>`, `simple` giữ các dấu cách/tab ở cuối dòng nhưng bỏ dòng rỗng cuối; `relaxed` cho ra `Deploy now<CRLF>`. Vì header và body có lựa chọn độc lập, `c=relaxed/simple` chịu được một số thay đổi khoảng trắng của header nhưng vẫn nhạy với khoảng trắng bên trong body. Chữ ký có thể hỏng nếu một relay thực hiện thay đổi mà chế độ đã chọn không bỏ qua.

Với body mà khoảng cách có ý nghĩa trực quan, `relaxed` cần được chọn cẩn thận: thay đổi khoảng trắng có thể làm hình ASCII hiển thị khác đi trong khi dữ liệu chuẩn hóa vẫn giống nhau và chữ ký vẫn qua kiểm tra. Quy tắc này giúp email chịu được một số thay đổi định dạng, nhưng cũng có nghĩa chữ ký không chứng minh rằng mọi cách trình bày đều giữ nguyên.

### Header nào và bao nhiêu byte thực sự được ký?

`From` bắt buộc phải nằm trong danh sách `h=`. Các tên field lặp lại trong `h=` chọn các header trùng tên từ dưới lên. Chẳng hạn, nếu message có hai dòng `Received` theo thứ tự trên xuống là `mx-A`, rồi `mx-B`, danh sách `h=from:subject:received:received` ký `From`, `Subject`, rồi `Received: mx-B` trước `Received: mx-A`. Do đó, không thể suy ra “header đầu tiên trên màn hình” là field được ký khi cùng tên xuất hiện nhiều lần.

Một signer có thể liệt kê một tên trong `h=` nhiều lần hơn số field đang tồn tại, kỹ thuật này gọi là *oversigning*. Phần chọn còn thiếu được ký như rỗng; nếu một relay thêm field trùng tên sau đó, tập dữ liệu dùng để kiểm chữ ký thay đổi và chữ ký không còn khớp. Đây là cách phát hiện việc chèn thêm một header, không phải quy tắc quyết định ứng dụng email sẽ hiển thị bản nào.

Thẻ `l=` giới hạn hash body vào một tiền tố dài `l` octet sau khi đã chuẩn hóa. Ví dụ, nếu `l=` chỉ phủ câu `Invoice paid.`, nội dung được nối thêm sau câu đó nằm ngoài phần body có chữ ký. Một verifier vẫn có thể báo chữ ký hợp lệ cho phần đã ký, dù phần đuôi chưa được bảo vệ; chính sách nhận thư có thể từ chối trường hợp này. Vì vậy, `l=` có thể giúp tương thích với mailing list thêm footer, nhưng cũng tạo chỗ cho nội dung ngoài chữ ký; `l=0` có nghĩa là body hoàn toàn không được ký. Cần đọc riêng trạng thái DKIM và phần nội dung mà chữ ký thực sự bao phủ.

## Trust và quản trị key

Chữ ký chỉ hữu ích nếu public key được lấy từ DNS đúng selector và private key được bảo vệ. Với DKIM, signer phải dùng `rsa-sha256`; `ed25519-sha256` là lựa chọn chữ ký khác được chuẩn hóa. Khi chọn thuật toán, kiểm tra khả năng tương thích của hệ thống nhận thư; đồng thời lên lịch xoay key, cập nhật TXT record có kiểm soát và theo dõi kết quả xác thực ([RFC 8301](https://www.rfc-editor.org/rfc/rfc8301.html), [RFC 8463](https://www.rfc-editor.org/rfc/rfc8463.html)).

## Tóm tắt

- DNSSEC xác thực DNS data qua chain; không mã hóa query.
- DKIM xác nhận nội dung/header email đã được ký bởi domain key theo selector.
- TSIG xác thực transaction DNS; nó không thay DNSSEC xác thực RRset.
- NSEC3PARAM nêu tham số tạo chuỗi NSEC3; SIG(0) xác thực message, không xác thực zone data.
- DNSSEC không mã hóa, không ngăn DoS và NSEC có thể làm lộ tên trong zone.
- DNSSEC có thể làm response lớn hơn; xác thực nội dung không chặn source spoofing, phản xạ hay khuếch đại.
- Cả hai không chứng minh con người gửi là tốt hay nội dung an toàn.
- DNS key/DS rollover cần đồng bộ và giám sát.
- Trust phụ thuộc bảo vệ private key và kiểm tra đúng public key.

## Tự kiểm tra

**DNSSEC làm DNS query riêng tư?** Không.

**DKIM pass nghĩa email không phải phishing?** Không; attacker có thể ký domain của họ.

**Có public key là đủ tin chữ ký?** Cần tin nguồn phân phối và chain validation.

**Với `c=relaxed/simple`, khoảng trắng thừa ở header và khoảng trắng giữa các từ trong body có cùng được bỏ qua không?** Không. Header dùng `relaxed`, nên một số khác biệt khoảng trắng được chuẩn hóa; body dùng `simple`, nên khoảng trắng bên trong dòng vẫn ảnh hưởng chữ ký.

**Trong `h=from:subject:received:received`, nếu có hai header `Received`, header nào được chọn trước?** Header `Received` nằm thấp hơn trong khối header được chọn trước, rồi mới tới header nằm phía trên.

**Nếu `l=` chỉ bao phủ câu đầu và một dòng mới được nối vào sau đó, body mới có chắc làm DKIM fail không?** Không. Phần nằm sau tiền tố đã ký không góp vào body hash; verifier có thể báo pass cho phần đã ký, còn chính sách của nó quyết định có chấp nhận body chưa được ký hay không.

**Một DNSSEC response hợp lệ có thể xuất hiện trong cuộc tấn công phản xạ không?** Có. Chữ ký xác thực record, còn kiểm soát recursion và source-address filtering mới xử lý việc resolver gửi response tới nguồn giả.

**Một SIG(0) hợp lệ có chứng minh mọi RRset trong message có chữ ký zone đúng không?** Không. Nó xác thực transaction/message theo key đã tin; DNSSEC validation kiểm tra RRset và chain riêng.

## Đọc tiếp

Topic Network Services nối bảo mật với firewall/NAT và các dịch vụ tên miền.

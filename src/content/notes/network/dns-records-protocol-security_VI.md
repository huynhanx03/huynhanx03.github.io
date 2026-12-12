---
title: "DNS record, truy vấn và rủi ro bảo mật"
category: "Network"
tags: ["network", "dns", "records", "dnssec", "security"]
description: "Đọc các RR thường gặp, theo dấu DDDS/NAPTR từ định danh đến dịch vụ và phân biệt DNSSEC với mã hóa đường truyền."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Simple Mail Transfer Protocol (RFC 5321)"
    url: "https://www.rfc-editor.org/rfc/rfc5321.html"
  - title: "A DNS RR for Specifying the Location of Services (DNS SRV) (RFC 2782)"
    url: "https://www.rfc-editor.org/rfc/rfc2782.html"
  - title: "Use of SRV Records for Locating Email Submission/Access Services (RFC 6186)"
    url: "https://www.rfc-editor.org/rfc/rfc6186.html"
  - title: "IANA Registration of Instant Messaging and Presence DNS SRV RRs for SIP (RFC 5509)"
    url: "https://www.rfc-editor.org/rfc/rfc5509.html"
  - title: "A \"Null MX\" No Service Resource Record for Domains That Accept No Mail (RFC 7505)"
    url: "https://www.rfc-editor.org/rfc/rfc7505.html"
  - title: "Classless IN-ADDR.ARPA Delegation (RFC 2317)"
    url: "https://www.rfc-editor.org/rfc/rfc2317.html"
  - title: "DNS Extensions to Support IP Version 6 (RFC 3596)"
    url: "https://www.rfc-editor.org/rfc/rfc3596.html"
  - title: "Locally Served DNS Zones (RFC 6303)"
    url: "https://www.rfc-editor.org/rfc/rfc6303.html"
  - title: "Dynamic Delegation Discovery System: The Comprehensive DDDS (RFC 3401)"
    url: "https://www.rfc-editor.org/rfc/rfc3401.html"
  - title: "Dynamic Delegation Discovery System: The Algorithm (RFC 3402)"
    url: "https://www.rfc-editor.org/rfc/rfc3402.html"
  - title: "Dynamic Delegation Discovery System: The DNS Database (RFC 3403)"
    url: "https://www.rfc-editor.org/rfc/rfc3403.html"
  - title: "The E.164 to URI DDDS Application (ENUM) (RFC 6116)"
    url: "https://www.rfc-editor.org/rfc/rfc6116.html"
  - title: "Session Initiation Protocol: Locating SIP Servers (RFC 3263)"
    url: "https://www.rfc-editor.org/rfc/rfc3263.html"
  - title: "IANA Registration of Enumservices (RFC 6117)"
    url: "https://www.rfc-editor.org/rfc/rfc6117.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "The Lightweight Directory Access Protocol (LDAP): Technical Specification Road Map (RFC 4510)"
    url: "https://www.rfc-editor.org/rfc/rfc4510.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Minimal Responses for ANY Queries (RFC 8482)"
    url: "https://www.rfc-editor.org/rfc/rfc8482.html"
  - title: "DNS Security Extensions (DNSSEC) (RFC 9364)"
    url: "https://www.rfc-editor.org/rfc/rfc9364.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "Preventing Use of Recursive Nameservers in Reflector Attacks (RFC 5358)"
    url: "https://www.rfc-editor.org/rfc/rfc5358.html"
  - title: "Network Ingress Filtering: Defeating Denial of Service Attacks Which Employ IP Source Address Spoofing (BCP 38 / RFC 2827)"
    url: "https://www.rfc-editor.org/rfc/rfc2827.html"
  - title: "Deprecating the Use of SHA-1 in DNSSEC Signature Algorithms (RFC 9905)"
    url: "https://www.rfc-editor.org/rfc/rfc9905.html"
  - title: "Specification for DNS over Transport Layer Security (TLS) (RFC 7858)"
    url: "https://www.rfc-editor.org/rfc/rfc7858.html"
  - title: "DNS Queries over HTTPS (DoH) (RFC 8484)"
    url: "https://www.rfc-editor.org/rfc/rfc8484.html"
  - title: "DNS over Dedicated QUIC Connections (RFC 9250)"
    url: "https://www.rfc-editor.org/rfc/rfc9250.html"
  - title: "Service Binding and Parameter Specification via the DNS (RFC 9460)"
    url: "https://www.rfc-editor.org/rfc/rfc9460.html"
  - title: "Sender Policy Framework (SPF) (RFC 7208)"
    url: "https://www.rfc-editor.org/rfc/rfc7208.html"
  - title: "Resolution of the SPF and Sender ID Experiments (RFC 6686)"
    url: "https://www.rfc-editor.org/rfc/rfc6686.html"
updated: 2026-10-29
translationKey: "network/dns-records-protocol-security"
---

Một tên trong DNS có thể gắn với nhiều loại dữ liệu. Câu hỏi **A của www.example.net.** không giống câu hỏi **MX của example.net.**: tên có thể giống hoặc gần nhau, nhưng loại RR quyết định ý nghĩa của câu trả lời.

DNS vì thế không phải một bảng đơn giản gồm hostname và IP. Nó là tập các RRset có tên, loại, lớp, TTL và dữ liệu riêng.

## Cấu trúc một resource record

Một RR gồm **owner name**, **type**, **class**, **TTL**, **RDLENGTH** và **RDATA**. Type cho biết cách diễn giải RDATA. Ví dụ A chứa địa chỉ IPv4 32 bit; AAAA chứa địa chỉ IPv6 128 bit; MX chứa một giá trị ưu tiên cùng tên máy nhận thư.

Một **RRset** là nhóm record có cùng owner name, class và type nhưng khác RDATA. Ví dụ một tên có thể có hai A record để công bố hai địa chỉ IPv4. TTL của các record trong cùng RRset phải thống nhất. Resolver thường cache và trả về cả RRset theo TTL, nhưng ứng dụng có thể chọn một địa chỉ trong tập đó theo quy tắc riêng.

## Các RR thường gặp và câu hỏi chúng trả lời

| Type | Câu hỏi thực tế | Ý nghĩa |
| --- | --- | --- |
| A, AAAA | Địa chỉ IPv4/IPv6 của tên này là gì? | Trả địa chỉ, không kiểm tra dịch vụ có nghe trên địa chỉ đó hay không. |
| NS | Zone này được phục vụ bởi nameserver nào? | Dùng cho delegation và vận hành zone. |
| SOA | Thông tin quản trị và phiên bản zone là gì? | Chứa MNAME, RNAME, serial và các timer; cũng tham gia negative caching. |
| CNAME | Tên bí danh trỏ tới tên chuẩn nào? | Đưa client sang tên khác, rồi cần phân giải tiếp. |
| DNAME | Cả nhánh tên con được đổi sang nhánh nào? | Áp dụng chuyển hướng theo subtree; khác CNAME chỉ áp dụng cho một owner name. |
| PTR | Địa chỉ này có tên reverse nào? | Dùng trong in-addr.arpa cho IPv4 và ip6.arpa cho IPv6; không tự suy ra từ A/AAAA. |
| MX | Máy nào nhận thư cho domain? | Preference thấp hơn được ưu tiên; đây không phải địa chỉ web của domain. |
| TXT | Văn bản hoặc dữ liệu ứng dụng nào được gắn vào tên? | Được nhiều chuẩn dùng với cú pháp riêng, chẳng hạn SPF, DKIM và DMARC. |
| SRV | Dịch vụ nằm ở host, cổng và transport nào? | Có priority, weight, port và target; client phải hiểu quy ước service. |
| SVCB, HTTPS | Có endpoint hoặc tham số kết nối thay thế nào? | Công bố thông tin binding cho dịch vụ; HTTPS RR dành cho HTTP/HTTPS client hỗ trợ. |
| NAPTR | Quy tắc DDDS nào đổi chuỗi ứng dụng thành đích tiếp theo? | Cơ chế tổng quát hơn cho một số hệ thống như ENUM; không phải lựa chọn mặc định cho mọi service. |

Trong dữ liệu Internet, class thường là IN. Bản ghi NS, A và AAAA tạo nên phần quen thuộc của cây tên; SOA, MX, PTR, SRV, TXT và những loại khác biểu diễn các quan hệ khác nhau.

## Reverse DNS là một cây tên riêng

Phân giải xuôi bắt đầu từ tên như `host.example.net.` để tìm A hoặc AAAA. Reverse DNS bắt đầu từ địa chỉ IP để hỏi tên nào được công bố cho địa chỉ ấy. Hai chiều dùng hai nhánh dữ liệu khác nhau: có A không tự sinh PTR, và có PTR cũng không tự tạo A/AAAA.

Với IPv4 `192.0.2.129`, ta đảo thứ tự bốn octet rồi thêm `in-addr.arpa.`. Câu hỏi PTR vì thế có tên `129.2.0.192.in-addr.arpa.`. Các nhãn octet đảo ngược giúp cây reverse DNS phân quyền theo các khối địa chỉ. Câu trả lời PTR có thể trỏ tới `host129.example.net.`; nếu ứng dụng cần địa chỉ của tên đó, nó có thể phải hỏi A/AAAA riêng.

Với IPv6, trước hết viết đủ địa chỉ thành 32 chữ số hex, bỏ dấu `:` và cả phần `::` rút gọn. Sau đó đảo thứ tự 32 nibble, đặt dấu chấm giữa từng chữ số rồi thêm `ip6.arpa.`. Ví dụ `2001:db8::1` phải được mở rộng thành `2001:0db8:0000:0000:0000:0000:0000:0001` trước khi đảo. IPv6 dùng từng nibble làm nhãn, còn IPv4 dùng từng octet.

### Chia quyền reverse cho một khối IPv4 /25

DNS phân quyền theo ranh giới nhãn; nó không tự hiểu một ranh giới địa chỉ nằm giữa octet. Giả sử tổ chức được giao `192.0.2.128/25`. Reverse name của `192.0.2.129` vẫn là `129.2.0.192.in-addr.arpa.`, nhưng zone cha `2.0.192.in-addr.arpa.` không thể chỉ dùng một nhãn octet để delegate đúng nửa dải. RFC 2317 mô tả một quy ước tương thích: parent tạo alias CNAME cho từng địa chỉ được giao và delegate một zone con có gắn prefix.

```dns
; Trong zone cha 2.0.192.in-addr.arpa.
128/25  NS      ns1.example.net.
129     CNAME   129.128/25.2.0.192.in-addr.arpa.

; Trong zone con 128/25.2.0.192.in-addr.arpa.
129     PTR     host129.example.net.
```

Khi hỏi PTR cho `129.2.0.192.in-addr.arpa.`, resolver nhận CNAME rồi tiếp tục hỏi tên đích. Delegation ở nhãn `128/25` đưa lần hỏi vào zone do tổ chức quản lý, nơi có PTR thật. Đây là quy ước đặt tên để chia quyền; DNS query algorithm không đổi. Parent phải duy trì CNAME và NS khớp với dải được giao, còn tổ chức quản lý PTR trong zone con. Nếu chỉ thêm PTR ở zone con mà thiếu alias/delegation từ parent, resolver ngoài Internet không có đường đi tới dữ liệu đó.

Với địa chỉ private hoặc các dải đặc biệt không có dữ liệu reverse công khai, gửi truy vấn lên Internet thường chỉ tạo lưu lượng vô ích và làm lộ tên nội bộ. RFC 6303 khuyến nghị resolver iterative và recursive phục vụ cục bộ các reverse zone đặc biệt được liệt kê trong chuẩn, trừ khi được cấu hình khác. Một truy vấn PTR thành công vẫn chỉ chứng minh zone reverse đã công bố tên đó; nó không phải bằng chứng mật mã về danh tính máy.

**Tự kiểm tra:** nếu `192.0.2.129` có PTR tới `host129.example.net.` nhưng tên đó không có A trỏ lại `192.0.2.129`, có thể kết luận PTR sai không? Không nhất thiết: reverse và forward do các zone riêng quản lý, có thể chưa đồng bộ hoặc có chủ ý khác nhau. Cần hỏi đúng chủ thể và chính sách của ứng dụng; bản thân PTR không xác thực peer.

## MX chọn máy nhận thư như thế nào?

MX trả lời một câu hỏi riêng với A/AAAA: “MTA gửi thư nên kết nối tới máy nào để chuyển thư cho domain này?” Một bản ghi MX có preference và tên **exchange**. Máy gửi sắp xếp preference theo số tăng dần: số nhỏ hơn được thử trước.

```dns
example.net.  MX  10  mx-a.example.net.
example.net.  MX  10  mx-b.example.net.
example.net.  MX  50  mx-backup.example.net.
```

MTA phân giải A/AAAA của các exchange rồi thử các địa chỉ theo thứ tự. Với hai MX cùng preference, RFC 5321 yêu cầu sender ngẫu nhiên hóa thứ tự nếu không có lý do rõ ràng để ưu tiên một máy; cách đó giúp phân tán lượt gửi nhưng không phải health check hay bảo đảm chia tải đều. Các preference lớn hơn tạo thêm lựa chọn khi những máy ưu tiên hơn không dùng được. MTA có thể phải xếp thư vào hàng đợi và thử lại khi gặp lỗi tạm thời; MX chỉ mô tả thứ tự ứng viên, không cam kết giao thư thành công.

| DNS trả về | MTA diễn giải ra sao? |
| --- | --- |
| Có MX | Dùng các exchange được ghi trong MX, theo preference. Không lấy A/AAAA của chính domain làm đường vòng nếu các MX hỏng. |
| Không có MX | Dùng **implicit MX**: coi chính domain được hỏi là exchange có preference 0, rồi tra A/AAAA của domain đó. |
| MX có target không phân giải được hoặc không có exchange nào dùng được | Báo lỗi giao thư; sự có mặt của MX không cho phép bỏ qua danh sách để tự dùng A/AAAA ở domain gốc. |

Tên exchange phải phân giải trực tiếp ra ít nhất một địa chỉ A/AAAA; không cấu hình exchange làm CNAME. Điều này khác với domain ban đầu trong địa chỉ nhận thư: SMTP có thể theo CNAME của domain ban đầu rồi tra lại MX, nhưng đích trong RDATA của MX phải là tên máy mail hợp lệ.

Một domain không nhận thư có thể công bố **Null MX**: duy nhất một RR dạng `example.net. MX 0 .`. Dấu chấm ở exchange biểu thị “không có máy nhận thư”; theo RFC 7505, không được kèm MX khác. Khai báo này giúp sender biết rõ domain không nhận mail thay vì áp dụng implicit MX rồi thử gửi tới địa chỉ web của domain.

**Tự kiểm tra:** `shop.example.net.` có A trỏ tới web server và có MX 10 `mail-a.shop.example.net.` cùng MX 20 `mail-b.shop.example.net.`. Nếu mail-a tạm thời không nhận kết nối, sender có được bỏ qua MX rồi gửi thư tới A của `shop.example.net.` không? Không. MX đã tồn tại nên sender dùng các exchange trong danh sách; A của domain gốc chỉ trở thành implicit MX khi không có MX nào.

## NAPTR và DDDS: từ định danh đến dịch vụ

SRV có ích khi ứng dụng đã biết tên dịch vụ cần hỏi, chẳng hạn `_submission._tcp.example.net.`. Nhưng đôi khi đầu vào lại là một chuỗi khác, như số điện thoại E.164, còn ứng dụng cần tìm ra dịch vụ hoặc URI tương ứng. **DDDS** (Dynamic Delegation Discovery System) giải quyết bài toán đó bằng một chuỗi quy tắc được tra cứu dần. Với DNS làm cơ sở dữ liệu, khóa là tên miền và các quy tắc được lưu trong NAPTR.

Ứng dụng DDDS phải định nghĩa chuỗi đầu vào duy nhất (**Application Unique String**, AUS), quy tắc đầu tiên để tạo khóa tra cứu, cơ sở dữ liệu được phép dùng và kiểu kết quả cuối. Sau đó luồng xử lý diễn ra như sau:

1. Quy tắc đầu tiên biến AUS thành khóa DNS ban đầu.
2. Client hỏi NAPTR tại khóa đó và xét các quy tắc theo thứ tự mà ứng dụng quy định.
3. Quy tắc biến **AUS ban đầu** thành một URI cuối cùng hoặc thành khóa tiếp theo để tra cứu thêm.
4. Client dừng khi gặp quy tắc kết thúc. Nếu các khóa trung gian quay lại một tên đã đi qua, client cần phát hiện vòng lặp để không truy vấn mãi.

Điểm dễ nhầm là khóa DNS chỉ cho biết **tra quy tắc ở đâu**. Một quy tắc ở bước sau vẫn được áp dụng lên AUS ban đầu, không lấy khóa DNS vừa sinh ở bước trước làm chuỗi thay thế. Trong ENUM, một NAPTR không kết thúc thường để trống Flags và đặt tên miền tiếp theo ở Replacement; NAPTR có cờ `U` kết thúc quá trình và trả về URI.

| Trường NAPTR | Vai trò |
| --- | --- |
| Order | Nhóm thứ tự xử lý; số nhỏ được xét trước. |
| Preference | Ưu tiên giữa các quy tắc cùng Order; không phải cơ chế chia tải như weight của SRV. |
| Flags | Cho biết quy tắc kết thúc hay còn bước tiếp theo theo quy ước của ứng dụng. Trong ENUM, `U` nghĩa là kết quả là URI. |
| Services | Nêu loại dịch vụ mà quy tắc áp dụng; ứng dụng định nghĩa cách hiểu, chẳng hạn `E2U+sip` cho ENUM-to-SIP. |
| Regexp | Biểu thức thay thế áp dụng lên AUS ban đầu để tạo kết quả hoặc khóa tiếp theo. |
| Replacement | Có thể đưa ra tên miền làm khóa tiếp theo. Với quy tắc ENUM không kết thúc, trường này giữ FQDN kế tiếp và Regexp phải để trống. |

### Theo một số E.164 qua ENUM

Giả sử ứng dụng nhận số minh họa `+1-202-555-0142`. Trước tiên, ENUM bỏ dấu phân cách để tạo AUS `+12025550142`. Quy tắc đầu tiên bỏ dấu `+`, đảo thứ tự các chữ số, đặt dấu chấm giữa từng chữ số rồi thêm `.e164.arpa.`:

```text
+12025550142  →  12025550142  →  24105552021
              →  2.4.1.0.5.5.5.2.0.2.1.e164.arpa.
```

Client hỏi NAPTR tại tên đó. Giả sử câu trả lời có đúng một quy tắc minh họa:

| Order | Preference | Flags | Services | Regexp | Replacement |
| ---: | ---: | --- | --- | --- | --- |
| 100 | 10 | `U` | `E2U+sip` | `!^[+]12025550142$!sip:12025550142@example.net!` | `.` |

Biểu thức kiểm tra AUS ban đầu và tạo `sip:12025550142@example.net`. Trong NAPTR, Regexp và Replacement là hai cách viết thay thế cho nhau; dấu `.` ở Replacement nghĩa là không dùng trường đó trong quy tắc này. Cờ `U` cho biết kết quả là URI, còn `E2U+sip` mô tả dịch vụ ENUM-to-SIP. Đây là dữ liệu dạy học, không khẳng định tên miền có bản ghi NAPTR thật hoặc số đó có thể gọi được.

Nhận được URI mới chỉ giải quyết việc **tìm tên đích**. Client SIP còn phải dùng quy trình khám phá máy chủ SIP để tìm địa chỉ, cổng và transport phù hợp; quy trình đó có thể dùng NAPTR rồi SRV theo RFC 3263. DNSSEC, nếu được xác minh, bảo vệ tính toàn vẹn và nguồn gốc của dữ liệu DNS trong chuỗi đã ký; nó không chứng minh người đang trả lời ở đầu kia là đúng người dùng hay dịch vụ. Kết nối ứng dụng vẫn cần cơ chế xác thực danh tính riêng, chẳng hạn kiểm tra TLS khi giao thức yêu cầu.

## SRV tìm máy, giao thức và cổng của một dịch vụ

MX chỉ nói máy nào nhận thư cho domain. **SRV** tổng quát hơn: nó cho client biết một dịch vụ cụ thể nằm trên host nào, dùng giao thức nào và cổng nào. Type của SRV là `33`; client thường hỏi tên có dạng **`_Service._Proto.Name`**, ví dụ **`_submission._tcp.example.net.`**. Dấu gạch dưới tách nhãn dịch vụ và giao thức khỏi những tên host thông thường. Tài liệu của ứng dụng phải định nghĩa tên SRV mà client cần hỏi; tự tạo một nhãn lạ không khiến phần mềm tự động dùng nó.

Một SRV RR có các trường dữ liệu sau:

| Trường | Kích thước | Ý nghĩa |
| --- | ---: | --- |
| Priority | 16 bit | Số nhỏ hơn được thử trước. Các target cùng priority tạo thành một nhóm lựa chọn. |
| Weight | 16 bit | Trọng số tương đối chỉ áp dụng trong cùng priority; trọng số lớn hơn nên có xác suất được chọn cao hơn. |
| Port | 16 bit | Cổng mà dịch vụ đang lắng nghe trên target. |
| Target | Tên miền | Host cung cấp dịch vụ; client cần A/AAAA của tên này để kết nối. |

Client xử lý priority trước weight. Nó sắp nhóm priority tăng dần; chỉ khi các target ưu tiên hơn không dùng được thì mới cần thử nhóm sau. Trong một nhóm cùng priority, RFC 2782 mô tả cách tạo thứ tự ngẫu nhiên theo trọng số: chọn một số trong khoảng từ `0` đến tổng weight, ghép số đó với tổng tích lũy của từng RR rồi chọn target đầu tiên có tổng tích lũy đủ lớn. Với weight `70` và `30`, lần chọn đầu có xác suất xấp xỉ `70.3%` và `29.7%` theo phép chọn số nguyên `0..100`; qua nhiều lần, tần suất tiến gần tỉ lệ 70:30. Đây là lựa chọn ngẫu nhiên, không phải lời hứa rằng mỗi 100 kết nối sẽ chia đúng 70/30.

Ví dụ, mail client biết domain **example.net** nhưng chưa biết máy gửi thư đi. Zone có thể công bố:

```dns
_submission._tcp.example.net. 3600 IN SRV 10 70 587 submit-a.example.net.
_submission._tcp.example.net. 3600 IN SRV 10 30 587 submit-b.example.net.
_submission._tcp.example.net. 3600 IN SRV 20  0 587 submit-backup.example.net.
```

Client thử các target priority `10` trước, với weight điều khiển thứ tự giữa `submit-a` và `submit-b`; nếu các máy đó không nhận được kết nối, `submit-backup` ở priority `20` là lựa chọn sau. Weight chỉ là thông tin phân phối tĩnh được cache cùng RRset. Nó không đo tải hiện thời, không health-check máy chủ và không thể tự chuyển lưu lượng theo CPU hoặc số kết nối đang mở.

Target phải là tên host chứ không phải alias CNAME, và cần có A/AAAA. Server có thể gửi địa chỉ hỗ trợ trong Additional section, nhưng nếu chúng không có hoặc đã hết TTL thì client phải tự hỏi địa chỉ. Target `.` có nghĩa dịch vụ được công bố là **không có ở domain này**, không phải tên host để tiếp tục phân giải.

### SRV giúp mail client tự tìm cấu hình

RFC 6186 cho phép mail client chỉ cần hỏi địa chỉ email của người dùng, lấy domain rồi truy vấn các SRV label đã định nghĩa để tìm mail submission và dịch vụ đọc thư. Một số label thông dụng:

| Tên cần hỏi | Dịch vụ | Cách bắt đầu TLS |
| --- | --- | --- |
| `_submission._tcp` | Gửi thư qua Mail Submission Agent, thường ở cổng `587`. | Có thể dùng `STARTTLS` theo cấu hình và giao thức. |
| `_imap._tcp` | Đọc thư bằng IMAP, thường ở cổng `143`. | Server có thể yêu cầu `STARTTLS` trước khi xác thực. |
| `_imaps._tcp` | IMAP bảo vệ bằng TLS ngay khi kết nối, thường ở cổng `993`. | TLS ngay từ đầu. |
| `_pop3._tcp` | Đọc thư bằng POP3, thường ở cổng `110`. | Server có thể yêu cầu `STLS` trước khi xác thực. |
| `_pop3s._tcp` | POP3 bảo vệ bằng TLS ngay khi kết nối, thường ở cổng `995`. | TLS ngay từ đầu. |

Priority cũng có thể biểu thị domain thích IMAP hơn POP3: mail client hỗ trợ cả hai truy vấn cả hai dịch vụ rồi ưu tiên nhóm có số priority thấp hơn. Nếu domain không công bố SRV, client cần quy trình dự phòng của chính nó, chẳng hạn hỏi người dùng host/cổng hoặc dùng heuristic khác. Dữ liệu SRV giúp tìm endpoint; nó không tự chứng minh endpoint là máy chủ đúng. Khi dùng TLS, client vẫn phải xác thực chứng thư cho danh tính dịch vụ thích hợp trước khi gửi thông tin đăng nhập.

Có ngoại lệ về tên giao thức trong một số dịch vụ SIP. Các truy vấn **`_im._sip.example.com.`** và **`_pres._sip.example.com.`** dùng `_sip` làm nhãn giao thức được đăng ký cho SIP-based instant messaging và presence; ở đây `_sip` không phải `_tcp` hoặc `_udp`. Vì thế client phải tuân theo quy ước service-discovery của ứng dụng, không tự thay mọi nhãn giao thức bằng TCP.

Với HTTP, client tương thích có thể hỏi HTTPS RR. SVCB/HTTPS có thể công bố target, port hoặc tham số giao thức như ALPN; client vẫn cần kiểm tra endpoint và bảo toàn danh tính HTTPS ban đầu khi xác thực TLS. Bản ghi mới chỉ hữu ích khi client và hạ tầng liên quan hỗ trợ nó. Nó không làm mọi thư viện tự động đổi sang một transport mới.

## Ba loại dữ liệu thường bị nhầm

**CNAME không phải địa chỉ.** Nếu **www.example.net.** là CNAME của **edge.cdn.example.**, resolver phải tiếp tục lấy dữ liệu của tên đích. Chuỗi alias dài làm tăng số bước và có thể gặp vòng lặp; một tên có CNAME thường không được đồng thời chứa dữ liệu thông thường khác tại cùng owner.

**PTR không phải ảnh đảo ngược tự động của A/AAAA.** Chủ quản reverse zone phải công bố PTR riêng. Có thể A trỏ tới một địa chỉ nhưng PTR của địa chỉ đó không tồn tại hoặc trỏ tới tên khác. Reverse lookup hữu ích cho điều tra, log hoặc một số chính sách, nhưng không chứng minh danh tính đáng tin cậy của peer.

**TXT không đồng nghĩa với một cấu trúc tùy ý mà mọi phần mềm hiểu giống nhau.** DNS chỉ vận chuyển chuỗi; chuẩn ứng dụng định nghĩa cú pháp và cách xác minh. SPF là một ví dụ: chính sách của nó được công bố dưới TXT, nhưng phần mềm mail mới quyết định cách kiểm tra và diễn giải.

## SPF kiểm tra quyền dùng domain trong email

SPF cho phép domain công bố những máy gửi nào được phép dùng domain đó trong danh tính **SMTP MAIL FROM** hoặc **HELO/EHLO**. Receiver so sánh IP của kết nối SMTP với chính sách TXT của domain. Đây là kiểm tra quyền dùng domain trong envelope của SMTP; SPF không kiểm tra header `From:` mà người đọc nhìn thấy, không xác thực con người gửi thư, và không chứng minh nội dung email an toàn.

Chính sách SPF v1 được công bố trong **một TXT RR** bắt đầu bằng `v=spf1`. Với reverse-path khác rỗng, receiver kiểm tra domain của `MAIL FROM`; với reverse-path rỗng thường dùng danh tính HELO/EHLO. Tại cùng một owner name chỉ nên có một SPF record; nhiều record SPF làm kết quả `PermError`. RR type 99 từng được đề xuất trong lịch sử, nhưng RFC 7208 không dùng type đó để xử lý SPF v1.

Trong ví dụ lịch sử ở sách, TXT của nhà cung cấp còn có dòng `spf2.0/pra`. Đó là định dạng riêng của **Sender ID**, không phải một SPF v1 record thứ hai. SPF v1 hiện được chuẩn hóa riêng trong RFC 7208 và chỉ truy vấn TXT; RFC 6686 kết luận các thử nghiệm Sender ID đã kết thúc, còn SPF là giao thức được triển khai rộng rãi. Vì vậy không nên chép dòng `spf2.0/pra` vào chính sách SPF hiện đại.

```dns
example.net. TXT "v=spf1 ip4:192.0.2.0/24 ip6:2001:db8:10::/48 include:_spf.example.org ~all"
```

Đây là chính sách minh họa, không phải record đang tồn tại. `v=spf1` chọn phiên bản; `ip4` và `ip6` khớp trực tiếp với địa chỉ IP của sender; `include` yêu cầu đánh giá chính sách của domain khác và chỉ khớp khi lần đánh giá đó trả `Pass`; `~all` khớp mọi trường hợp còn lại và cho kết quả `SoftFail`. Trong RFC 7208, `v=spf1` là **version section**, còn `include` và `all` là mechanisms; gọi tất cả các thành phần là “modifier” sẽ làm lẫn các khái niệm.

`include` không chép nguyên danh sách mechanism của domain kia vào policy hiện tại. Nó chạy một lần kiểm tra lồng nhau trên cùng IP và danh tính sender: `Pass` làm `include` khớp; `Fail`, `SoftFail` hoặc `Neutral` làm nó không khớp để policy hiện tại xét tiếp; `TempError`, `PermError` và trường hợp domain kia không có SPF sẽ trở thành lỗi tương ứng theo RFC. Ngược lại, modifier `redirect=domain` là đường lui cho **toàn policy** khi không mechanism nào khớp. Nếu policy đã có `all`, `redirect` bị bỏ qua. Vì vậy `include` thường dùng để ủy quyền một nguồn gửi bên ngoài, còn `redirect` dùng để chia sẻ nguyên policy giữa các domain cùng quản lý.

Máy kiểm tra đọc mechanisms từ trái sang phải và dừng ở mechanism đầu tiên khớp. Qualifier đứng trước mechanism cho biết kết quả:

| Qualifier | Kết quả | Cách hiểu |
| --- | --- | --- |
| `+` hoặc bỏ trống | Pass | Chính sách cho phép IP này dùng domain trong danh tính đang kiểm tra. |
| `-` | Fail | Chính sách nói IP không được phép. |
| `~` | SoftFail | Chính sách đánh dấu IP đáng ngờ, nhưng cách xử lý cuối cùng thuộc receiver. |
| `?` | Neutral | Chính sách không đưa ra kết luận cho trường hợp khớp. |

Vì `all` luôn khớp, vị trí của nó quan trọng: khi đã tới `~all`, các mechanism phía sau sẽ không chạy. SPF cũng trả các kết quả `None`, `TempError` hoặc `PermError` khi thiếu chính sách, DNS tạm thời lỗi, hoặc cấu hình sai/vượt giới hạn. Receiver dùng các kết quả đó theo chính sách cục bộ; SPF không bắt buộc mọi hệ thống phải từ chối thư khi thấy `SoftFail` hay `Fail`.

Có giới hạn truy vấn DNS để một chính sách dài không tạo chuỗi tra cứu quá lớn. Trong toàn bộ lần đánh giá, tổng số mechanism/modifier có thể phát sinh DNS lookup bị giới hạn ở **10**; vượt quá phải trả `PermError`. Các phần tử thường tiêu thụ giới hạn gồm `include`, `a`, `mx`, `ptr`, `exists` và `redirect`; `ip4`, `ip6`, `all` không cần lookup DNS. Vì vậy thêm nhiều `include` lồng nhau có thể làm chính sách lỗi dù từng phần riêng nhìn có vẻ hợp lệ.

Ngoài giới hạn tổng, một `mx` không được dò quá 10 địa chỉ A/AAAA cho mỗi MX host. RFC cũng khuyến nghị giới hạn **void lookup** — truy vấn trả NXDOMAIN hoặc NOERROR nhưng không có answer — ở tối đa hai lần; vượt giới hạn đó dẫn tới `PermError`. Mechanism `ptr` rất tốn truy vấn, chậm và gây tải lên reverse DNS nên RFC khuyến nghị không công bố nó. Các giới hạn này tồn tại để policy không biến mỗi email thành một chuỗi DNS lookup không kiểm soát.

SPF cũng có giới hạn khi thư được forward: receiver nhìn thấy IP của máy forwarder, không còn là IP của server gửi ban đầu, nên SPF có thể fail dù thư hợp lệ. DKIM ký một số nội dung bằng khóa mật mã; DMARC áp chính sách dựa trên alignment với domain hiển thị. Hai cơ chế này xử lý các phần khác nhau và có thể bổ sung cho SPF, nhưng không biến một kết quả SPF thành bằng chứng người gửi là con người có danh tính thật.

**Tự kiểm tra:** nếu `ip4:192.0.2.0/24` khớp, mechanism `-all` ở cuối còn được xét không? Không. SPF dừng ở mechanism khớp đầu tiên, nên kết quả của ví dụ là Pass; `-all` chỉ áp dụng khi không mechanism nào trước nó khớp.

## Vì sao ANY không phải lệnh “lấy mọi thứ”

QTYPE=ANY là một meta-query, không phải cam kết rằng server sẽ trả toàn bộ RR của tên. Theo RFC 8482, authoritative server có thể trả phản hồi tối thiểu vì lý do vận hành hoặc chống lạm dụng. Muốn biết dữ liệu cụ thể, hãy hỏi đúng type như A, AAAA, MX, NS hay TXT. Điều này cũng tránh nhận một tập dữ liệu vừa không đầy đủ vừa khó diễn giải.

## DNSSEC xác thực dữ liệu; DoT, DoH và DoQ bảo vệ kênh

DNSSEC cho validating resolver cách kiểm tra nguồn gốc và tính toàn vẹn của RRset, cùng bằng chứng cho câu trả lời âm trong zone đã ký. Các loại dữ liệu thường gặp gồm DNSKEY, DS, RRSIG và NSEC/NSEC3. DS nối delegation từ zone cha tới khóa của zone con; RRSIG bao chữ ký của RRset; validating resolver lần chuỗi đó tới trust anchor.

DNSSEC không mã hóa tên đang hỏi và không che địa chỉ IP của client. RFC 9905 đã cấm dùng một số thuật toán chữ ký dựa trên SHA-1 khi tạo dữ liệu DNSSEC; nếu vận hành DNSSEC, phải theo thuật toán và tình trạng hỗ trợ hiện hành thay vì sao chép cấu hình lịch sử.

DoT, DoH và DoQ mã hóa và xác thực transport giữa client với resolver được chọn. Chúng giúp giảm việc người đứng giữa đọc hoặc sửa truy vấn trên đường truyền, nhưng không tự chứng minh rằng câu trả lời DNS là dữ liệu đúng của zone. DNSSEC và DNS mã hóa giải quyết hai vấn đề khác nhau. Khi dùng resolver công cộng mã hóa, client vẫn đang chọn tin đơn vị vận hành resolver đó; đơn vị này vẫn nhìn thấy truy vấn cần xử lý.

## Cache poisoning và khuếch đại

Resolver phải ghép response với query đang chờ, bao gồm địa chỉ và port, transaction ID, tên, class và type. RFC 5452 yêu cầu dùng port nguồn và query ID khó đoán để làm response giả khó khớp. Đây là lớp phòng vệ xác suất; DNSSEC thêm kiểm chứng mật mã đối với zone đã ký.

### Theo dấu một lần cache poisoning kiểu Kaminsky

Giả sử cache resolver chưa có `A host.example.test`. Kẻ tấn công có thể kích hoạt nhiều truy vấn cho các tên ngẫu nhiên dưới `example.test`, khiến resolver liên tục gửi query ra ngoài, rồi chạy đua gửi các response giả với transaction ID và source port mà nó phải đoán. Một response giả có thể mang `NS example.test` trỏ tới nameserver do attacker kiểm soát cùng địa chỉ glue trong Additional. Nếu resolver nhận nhầm response và chấp nhận delegation đó, cache bị đầu độc ở cấp zone; các truy vấn sau cho nhiều tên trong zone có thể bị hướng tới server giả, không chỉ riêng `host.example.test`. Đây là một biến thể được sách dùng để giải thích Kaminsky attack; chi tiết thành công còn phụ thuộc việc resolver kiểm tra response và vùng authority được phép đưa vào cache.

RFC 5452 yêu cầu resolver ghép response với toàn bộ query đang chờ: địa chỉ và port hai đầu, query ID, QNAME, QCLASS và QTYPE; đồng thời query ID và source port cần khó đoán. Hai giá trị ngẫu nhiên làm tăng số khả năng attacker phải thử, nhưng vẫn là phòng vệ xác suất. Với zone đã ký, validating resolver còn kiểm tra DNSSEC; chữ ký không giúp nếu tên chưa được ký hoặc client không dùng resolver có validation.

### DNS-0x20 thêm nonce bằng kiểu chữ

Tên DNS không phân biệt chữ hoa với chữ thường. Ý tưởng DNS-0x20 là resolver xáo trộn hoa/thường của các chữ cái ASCII trong QNAME, rồi kiểm tra response có trả lại đúng kiểu chữ đã gửi không. Mẫu đó đóng vai trò nonce phụ: response đoán mò khó khớp hơn. Nó không phải MAC hay chữ ký, phụ thuộc các thiết bị trên đường có giữ kiểu chữ hay không, và không chống được attacker quan sát được query. Hãy xem đây là một lớp entropy bổ sung được sách nhắc tới, không phải thay thế cho response validation hay DNSSEC.

### Phân biệt cache poisoning với DNS reflection

Cache poisoning làm resolver lưu dữ liệu sai để các truy vấn sau nhận câu trả lời giả. Reflection/amplification nhắm vào tính sẵn sàng: attacker giả địa chỉ nguồn của nạn nhân, gửi query nhỏ tới open recursive resolver, rồi để resolver gửi response lớn về nạn nhân. Sách dẫn một vụ năm 2001 dùng query MX nhỏ cho `AOL.COM`, với response lớn khoảng 20 lần; đó là số đo lịch sử của ví dụ ấy, không phải tỷ lệ cố định cho DNS hiện nay. Kích thước query/response, EDNS, DNSSEC và chính sách server đều làm hệ số thay đổi.

RFC 5358 khuyến nghị recursive resolver chỉ phục vụ client dự định, tắt recursion trên server chỉ authoritative, và tách hai vai trò khi điều kiện vận hành cho phép. Authoritative server vẫn có thể bị lợi dụng làm reflector, nhưng thường khuếch đại ít hơn và phải phục vụ truy vấn công khai; vì vậy kiểm soát recursion là điểm quản trị then chốt. BCP 38 giảm giả mạo địa chỉ nguồn bằng lọc ingress ở mạng gửi. Một mạng nội bộ cũng cần kiểm tra resolver nào lắng nghe trên giao diện công cộng, thay vì giả định DNS service chỉ được dùng nội bộ.

## Tự kiểm tra

**Một tên có A, AAAA và CNAME cùng lúc được không?**

Thông thường không được có CNAME cùng dữ liệu thông thường khác tại cùng owner name. Một tên có thể có nhiều A hoặc nhiều AAAA, nhưng CNAME biểu thị alias để resolver tiếp tục theo tên đích.

**SRV trả target và port đúng nhưng ứng dụng vẫn không kết nối được. Còn thiếu bước nào?**

Client cần phân giải A/AAAA của target, có đường mạng tới địa chỉ, firewall cho phép port, dịch vụ đang lắng nghe, và nếu dùng TLS thì chứng thư phải xác thực đúng tên dịch vụ.

**DoH thành công có chứng minh response đã được DNSSEC xác thực không?**

Không. DoH bảo vệ kênh client–resolver. DNSSEC mới kiểm tra chữ ký dữ liệu DNS; client phải tự validation hoặc tin resolver có validation và hiểu cờ AD.

**DNS-0x20 có xác thực response bằng mật mã không?**

Không. Kiểu chữ được xáo trộn chỉ tạo thêm nonce mà response giả phải đoán; nó không phải chữ ký, và attacker quan sát được query có thể biết nonce đó.

**Nếu một quy tắc DDDS tạo ra khóa DNS mới, biểu thức của quy tắc kế tiếp nhận chuỗi nào làm đầu vào?**

Nó vẫn nhận AUS ban đầu, ví dụ `+12025550142`. Khóa mới chỉ quyết định client phải hỏi cơ sở dữ liệu tại đâu; không được đưa đầu ra của quy tắc trước vào biểu thức kế tiếp.

## Đọc tiếp

- [DNS message format, zone transfer và dynamic update](../dns-message-zones-and-updates/)
- [Phân giải tên cục bộ và tìm dịch vụ](../local-name-resolution-and-service-discovery/)
- [Chẩn đoán DNS: NXDOMAIN, SERVFAIL và cache](../dns-troubleshooting-nxdomain-servfail/)

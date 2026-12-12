---
title: "DNS recursive resolver và delegation"
category: "Network"
tags: ["network", "dns", "resolver", "delegation"]
description: "Lần theo một cache miss qua root, TLD và authoritative server; hiểu referral, glue và các cờ trong truy vấn."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "DNS Query Name Minimisation to Improve Privacy (RFC 9156)"
    url: "https://www.rfc-editor.org/rfc/rfc9156.html"
  - title: "NXDOMAIN: There Really Is Nothing Underneath (RFC 8020)"
    url: "https://www.rfc-editor.org/rfc/rfc8020.html"
updated: 2026-10-29
translationKey: "network/dns-recursive-resolution-delegation"
---

Khi gõ một tên miền vào ứng dụng, máy tính thường không gửi câu hỏi tới root server. Nó hỏi một recursive resolver đã được cấu hình. Resolver đó có thể trả lời từ cache; nếu chưa biết, nó tự đi qua các lần ủy quyền trong DNS rồi đem kết quả về.

Để hiểu vì sao đôi khi một câu hỏi tạo ra nhiều truy vấn, hãy theo một lần cache miss từ đầu đến cuối.

## Một lần tra cứu lạnh qua ba tầng

Giả sử máy khách cần địa chỉ A của **www.shop.example.net.**, còn recursive resolver chưa có bản ghi cần thiết.

| Bước | Ai hỏi ai? | Điều gì được trả về? |
| --- | --- | --- |
| 1 | Stub resolver hỏi recursive resolver: A của www.shop.example.net | Client yêu cầu resolver làm trọn việc. |
| 2 | Recursive resolver hỏi root server | Root không giữ địa chỉ host này; nó trả referral để tìm nameserver của **net.** |
| 3 | Resolver hỏi nameserver của net. | TLD trả referral tới nameserver authoritative của **example.net.** |
| 4 | Resolver hỏi nameserver của example.net. | Zone cha trả referral tới nameserver authoritative của **shop.example.net.** |
| 5 | Resolver hỏi nameserver của shop.example.net. | Zone con trả A, hoặc CNAME dẫn tới tên cần phân giải tiếp. |
| 6 | Recursive resolver trả kết quả cho stub | Resolver cache những RR đủ điều kiện đến khi TTL hết hạn. |

### Từ lệnh tra cứu tới gói DNS đầu tiên

Hình 11-9 dùng một mạng nhỏ để nối lệnh của người dùng với vai trò của resolver. Máy **A.HOME** hỏi DNS server đã cấu hình là **GW.HOME** (`10.0.0.1`). GW.HOME phục vụ truy vấn đệ quy cho máy khách: nếu câu trả lời còn trong cache, nó có thể trả ngay; nếu cache miss, nó chuyển việc hỏi tiếp tới DNS server mà ISP cung cấp. Hình rút gọn phần phân giải phía ISP, nên không có nghĩa mỗi máy khách tự gửi gói tới root server.

Trong ví dụ Windows của sách, `ipconfig /flushdns` xóa cache của resolver phía máy khách. Lệnh này không tự xóa cache trên GW.HOME hay các resolver ở phía trên. Sau đó `nslookup` cho biết server mặc định đang được hỏi; dòng **Non-authoritative answer** cho biết phản hồi không được đánh dấu là câu trả lời authoritative của zone, phù hợp với một resolver có thể trả dữ liệu đã cache.

Hình 11-10 phóng to gói query đầu tiên trên đường từ client tới resolver. Đây là UDP/IPv4 từ `10.0.0.120:56288` tới `10.0.0.1:53`: cổng nguồn `56288` là cổng tạm của client trong trace, còn cổng đích 53 là cổng DNS. Message có transaction ID `0x0002`, cờ RD được bật để yêu cầu recursion, một Question cho `berkeley.edu`, QTYPE A và QCLASS IN; Answer, Authority và Additional đều rỗng. Gói này cho thấy client đang giao việc cho resolver, chưa cho thấy các truy vấn upstream mà resolver có thể phát sinh sau đó.

Có thể tự tính độ dài theo cách đếm của ví dụ trong sách:

| Phần | Byte | Lý do |
| --- | ---: | --- |
| DNS Question name | 14 | `08 berkeley 03 edu 00`: hai byte độ dài nhãn, 11 byte ký tự và byte kết thúc root |
| QTYPE + QCLASS | 4 | Mỗi trường 16 bit |
| DNS header | 12 | Header DNS cố định |
| UDP | 8 | Header UDP cố định |
| IPv4 | 20 | Header IPv4 cơ bản, không có options |
| Ethernet header | 14 | Header Ethernet được tính trong hình |
| **Tổng** | **72** | `14 + 4 + 12 + 8 + 20 + 14` |

Vậy DNS message dài 30 byte, UDP datagram dài 38 byte, IPv4 datagram dài 58 byte, rồi cộng Ethernet header thành 72 byte. Đây là phép tính theo các header mà hình nêu; VLAN tag, IPv4 options và phần đóng khung ở tầng vật lý không nằm trong phép cộng này. Nếu cache của GW.HOME đã có câu trả lời, client vẫn gửi một query cùng kiểu tới GW.HOME, nhưng resolver không cần tạo các truy vấn upstream cho lần đó.

### Transaction ID ghép một cặp query/response

Resolver xử lý hai đầu của một lần phân giải: nó nhận query từ client rồi tự tạo query upstream. Transaction ID ghép response với query tương ứng; nó không phải một ID bắt buộc giữ nguyên xuyên suốt cả đường. Hình 11-11–11-13 ghi lại một ví dụ lịch sử:

| Giao dịch trong trace | UDP endpoints | Transaction ID |
| --- | --- | --- |
| Client hỏi resolver cục bộ | `10.0.0.120:52882 → 10.0.0.1:53` | `0x0002` |
| Resolver cục bộ hỏi DNS server upstream | `70.231.136.162:60961 → 206.13.28.12:53` | `0xB0B8` |
| DNS server upstream trả lời resolver | `206.13.28.12:53 → 70.231.136.162:60961` | `0xB0B8` |
| Resolver trả lời client | `10.0.0.1:53 → 10.0.0.120:52882` | `0x0002` |

Resolver ghép câu trả lời upstream với query ID `0xB0B8`, lưu RR `A` nhận được vào cache theo TTL 10 phút trong capture, rồi trả kết quả cho client bằng ID `0x0002` mà client đang chờ. Hai giá trị trong bảng minh họa hai query/response context; chúng có thể trùng số trong một triển khai khác. ID cũng không tự xác thực response: resolver cần khớp question và các thuộc tính của datagram/socket theo chính sách bảo vệ phù hợp. TTL 10 phút là giá trị của trace trong sách, không phải TTL hiện hành của tên đó.

Đây là một lần **recursive** tra cứu từ góc nhìn client: client giao việc hoàn tất cho recursive resolver. Các truy vấn mà resolver gửi root, TLD và authoritative server thường là **iterative**: mỗi server trả dữ liệu mình sở hữu hoặc chỉ tới nơi tiếp theo, thay vì tự đi tiếp thay resolver.

Từng lần hỏi có thể dùng IPv4 hoặc IPv6 độc lập với loại dữ liệu đang tìm. Ví dụ, DNS query chạy trên IPv6 vẫn có thể hỏi A để nhận IPv4; DNS là dữ liệu ứng dụng, còn IP bên dưới chỉ là đường vận chuyển. Hình 11-14 làm rõ điều này bằng một query SOA đi qua IPv6: Answer có SOA, còn Authority/Additional liệt kê nameserver cùng địa chỉ A và AAAA của chúng. Gói đi qua IPv6 không biến QTYPE thành AAAA; QTYPE mới nói client đang hỏi loại RR nào.

## Referral nối các zone

Referral không phải câu trả lời cuối cho A của host. Nó thường chứa NS record cho zone con và, khi cần, glue trong phần additional. Resolver lưu referral vào cache rồi dùng nó để chọn nameserver tiếp theo.

Glue đặc biệt quan trọng khi nameserver được đặt bên trong zone đang được delegate. Nếu **shop.example.net.** nói rằng NS của nó là **ns1.shop.example.net.**, muốn hỏi ns1 thì resolver cần biết địa chỉ ns1 trước. Parent có thể đưa glue để resolver thoát khỏi vòng lặp này. Với nameserver ngoài zone con, resolver có thể phải tra riêng địa chỉ của nó.

Glue giúp tìm tới server nhưng không nên được hiểu là câu trả lời authoritative về địa chỉ của chính host đó. Khi có thể, resolver sẽ kiểm tra dữ liệu authoritative ở nơi chịu trách nhiệm cho tên nameserver.

## Cờ cho biết hai bên đang làm gì

| Cờ | Nơi thường gặp | Cách đọc |
| --- | --- | --- |
| RD | Query từ client | Client yêu cầu server thực hiện recursion. |
| RA | Response | Server báo nó có cung cấp recursion hay không. |
| AA | Response authoritative | Server đánh dấu câu trả lời có thẩm quyền trong ngữ cảnh đó. Referral không phải câu trả lời cuối cho RR được hỏi. |
| TC | Response bị cắt | Câu trả lời không vừa cách truyền hiện tại; client có thể cần thử lại qua TCP. |
| AD | Response của validating resolver | Resolver khẳng định dữ liệu đã được DNSSEC validation theo chính sách của nó. Client phải biết mình có tin resolver đó không. |

RD không ép server phải recursion. Một nameserver authoritative có thể không nhận trách nhiệm truy vấn thay client. Recursive resolver cũng có thể từ chối recursion theo ACL hoặc chính sách mạng. Root và TLD server thường không làm recursive resolution cho client Internet.

## Cache thay đổi số truy vấn

Sau lần tra cứu đầu, recursive resolver thường đã cache nhiều thứ hơn mỗi bản ghi A: referral của .net, delegation của example.net, địa chỉ nameserver, CNAME và câu trả lời âm có thể được lưu riêng theo TTL. Vì vậy một truy vấn sau có thể cần 0, 1 hoặc vài truy vấn upstream, tùy phần nào còn trong cache.

Một câu trả lời trong Answer không nhất thiết do authoritative server tạo ra. Resolver đệ quy có thể trả dữ liệu cache; cờ AA và ngữ cảnh câu trả lời giúp phân biệt. TTL trong phản hồi cache thường giảm dần. Không suy luận rằng server trả lời trực tiếp phải là chủ sở hữu của mọi RR nó gửi.

Nếu tên không tồn tại, NXDOMAIN có thể được cache kèm thông tin SOA. Resolver có thể dùng NXDOMAIN cho các tên con trong một số điều kiện theo RFC 8020. Nếu tên tồn tại nhưng không có loại RR được hỏi, kết quả là NODATA; không nên cache hoặc chẩn đoán nó như NXDOMAIN.

## QNAME minimization giảm dữ liệu gửi lên cây

Theo cách truyền thống, recursive resolver có thể hỏi root bằng toàn bộ tên đang cần, chẳng hạn **www.shop.example.net.**. Với QNAME minimization, resolver hỏi root bằng tên ngắn hơn đủ để nhận referral, sau đó bổ sung nhãn khi hỏi TLD và zone cha. Root chỉ cần biết cách tìm **net.**; nó không cần biết host cụ thể mà client đang tìm.

Điều này giảm mức lộ tên cho các máy chủ ở phần cao hơn của cây, nhưng không ẩn tên khỏi recursive resolver mà client đã chọn. Khi resolver chưa biết vị trí delegation hoặc gặp phản hồi không thông thường, thuật toán có thể cần thêm truy vấn và có giới hạn chống việc tên quá sâu tạo ra quá nhiều truy vấn.

## DNSSEC gắn xác thực vào chuỗi delegation

Trong zone đã ký, DNSSEC cho phép validating resolver kiểm tra chữ ký của RRset và chuỗi tin cậy qua delegation. Ở mức khái niệm, DS ở zone cha nối tới DNSKEY của zone con; RRSIG chứng minh RRset phù hợp với khóa; trust anchor mở đầu chuỗi xác thực.

DNSSEC kiểm tra tính xác thực và toàn vẹn của dữ liệu DNS, không mã hóa câu hỏi, không bảo đảm server đích đang chạy và không thay thế TLS. Nếu validation thất bại, resolver có thể trả SERVFAIL thay vì đưa dữ liệu không xác thực cho client. Cờ AD chỉ có ý nghĩa nếu client tin resolver phát cờ đó và hiểu cấu hình validation của nó.

## Phân biệt dig thông thường với dig +trace

Một lệnh hỏi trực tiếp recursive resolver, ví dụ **dig @192.0.2.53 www.shop.example.net A**, kiểm tra đường đi mà client sử dụng tới resolver đó. Lệnh **dig +trace www.shop.example.net A** thường tự lần referral từ root xuống và vì thế không kiểm tra cùng một recursive cache hay chính sách của resolver mặc định.

Nếu hai lệnh khác kết quả, đó là manh mối về cache, split DNS, DNSSEC validation hoặc delegation; chưa đủ để kết luận một bên “sai”. Hãy xác định máy chủ được hỏi, tên đầy đủ, loại RR và cờ trong từng response.

## Tự kiểm tra

**Vì sao root server có thể giúp tìm www.shop.example.net. dù nó không biết địa chỉ của host đó?**

Root chỉ cần trả referral tới nameserver của .net. Resolver tiếp tục hỏi TLD, nhận referral tới example.net, rồi hỏi authoritative server của zone cuối.

**Nếu response có RA=1 nhưng AA=0, điều đó thường gợi ý gì?**

Server có thể cung cấp recursion và trả kết quả từ cache hoặc từ quá trình resolver tổng hợp; nó không nhất thiết authoritative cho RR đó. Cần xem câu hỏi, Answer/Authority, tên server và bối cảnh.

**Resolver nhận response upstream có ID `0xB0B8`, trong khi query client đang chờ có ID `0x0002`. Nó nên trả ID nào cho client?**

Trả ID `0x0002`, vì đó là query client đang chờ; `0xB0B8` dùng để ghép response upstream với query resolver đã gửi. Resolver vẫn phải khớp question và ngữ cảnh kết nối, không dựa vào ID một mình.

**Lệnh dig +trace thành công nhưng ứng dụng vẫn nhận SERVFAIL khi hỏi resolver công ty. Nên kiểm tra gì?**

So sánh response từ resolver công ty với các bước delegation: cache âm hoặc cũ, DNSSEC validation, split-horizon policy, referral/glue, và khả năng truy cập authoritative server. +trace không kiểm tra cache hay policy của resolver công ty.

## Đọc tiếp

- [DNS: tên, vùng quản trị và cache](../dns-resolution-and-caching/)
- [DNS message format, zone transfer và dynamic update](../dns-message-zones-and-updates/)
- [Chẩn đoán DNS: NXDOMAIN, SERVFAIL và cache](../dns-troubleshooting-nxdomain-servfail/)

---
title: "Chẩn đoán DNS: NXDOMAIN, SERVFAIL và cache"
category: "Network"
tags: ["network", "dns", "troubleshooting", "resolver"]
description: "Tách lỗi ứng dụng, resolver, delegation, cache và transport bằng các truy vấn có kiểm soát."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Negative Caching of DNS Resolution Failures (RFC 9520)"
    url: "https://www.rfc-editor.org/rfc/rfc9520.html"
  - title: "Extended DNS Errors (RFC 8914)"
    url: "https://www.rfc-editor.org/rfc/rfc8914.html"
  - title: "DNS Transport over TCP - Implementation Requirements (RFC 7766)"
    url: "https://www.rfc-editor.org/rfc/rfc7766.html"
  - title: "Measures for Making DNS More Resilient against Forged Answers (RFC 5452)"
    url: "https://www.rfc-editor.org/rfc/rfc5452.html"
  - title: "Serving Stale Data to Improve DNS Resiliency (RFC 8767)"
    url: "https://www.rfc-editor.org/rfc/rfc8767.html"
  - title: "BIND 9 dig manual"
    url: "https://bind9.readthedocs.io/en/latest/manpages.html"
updated: 2026-10-28
translationKey: "network/dns-troubleshooting-nxdomain-servfail"
---

“DNS không chạy” chưa phải là chẩn đoán. Cần ghi lại ứng dụng hỏi tên nào, hỏi loại record nào, dùng resolver nào, nhận RCODE gì và lỗi xảy ra ở bước nào. Cùng một tên có thể cho kết quả khác giữa mạng công ty, VPN, resolver công cộng và DNS mã hóa của trình duyệt.

## Phân biệt kết quả trước khi đổi cấu hình

| Kết quả | Ý nghĩa gần đúng | Hướng kiểm tra đầu tiên |
| --- | --- | --- |
| NOERROR có Answer | Resolver trả dữ liệu. | Xác nhận RR đúng type, TTL, địa chỉ và ứng dụng đang dùng kết quả nào. |
| NOERROR nhưng Answer rỗng | Tên có thể tồn tại nhưng không có RRset đúng loại: NODATA. | Hỏi A và AAAA riêng; xem SOA trong Authority. |
| NXDOMAIN | Tên đầy đủ được hỏi không tồn tại theo câu trả lời. | Kiểm tra chính tả, search suffix, delegation và negative cache. |
| SERVFAIL | Resolver không hoàn tất được truy vấn. | Kiểm tra authoritative server, DNSSEC, delegation, transport và EDE nếu có. |
| REFUSED | Server chủ động từ chối theo policy hoặc quyền truy cập. | Kiểm tra resolver đúng mạng chưa, ACL và policy split DNS. |
| Timeout/không response | Không nhận được response hữu ích đúng hạn. | Kiểm tra route, firewall, port 53, UDP/TCP, server reachability và packet loss. |

NXDOMAIN khác NODATA. Một host có thể có AAAA nhưng không có A; hỏi A nhận NOERROR với Answer rỗng không chứng minh tên không tồn tại. Ngược lại, NXDOMAIN thường được cache cùng SOA nên bản ghi vừa tạo có thể chưa thấy ngay.

Resolver hiện đại còn cache một số lỗi phân giải như SERVFAIL hoặc server unreachable để tránh hỏi upstream liên tục. RFC 9520 yêu cầu cache lỗi phân giải ít nhất 1 giây và không quá 5 phút; thời gian thực tế phụ thuộc resolver. Vì vậy, sửa nguyên nhân chưa chắc làm truy vấn kế tiếp thành công ngay.

## Hỏi đúng tên, đúng loại, đúng resolver

Trên Linux, **getent ahosts api.example.net** đi qua name-service switch của hệ điều hành, gần với đường ứng dụng thường dùng hơn. **dig @192.0.2.53 api.example.net. A** hỏi trực tiếp resolver 192.0.2.53 về tên tuyệt đối có dấu chấm cuối. Dấu chấm cuối tránh việc công cụ hoặc cấu hình nối search domain.

Sau đó hỏi riêng **AAAA**, **CNAME**, hoặc type liên quan. Một lệnh chỉ hỏi A không cho biết ứng dụng có thử AAAA trước hay không. Hãy so sánh:

- Kết quả từ API hệ điều hành và kết quả từ dig.
- Resolver đang cấu hình cho mạng hiện tại với resolver trong VPN.
- Tên tuyệt đối có dấu chấm cuối với tên ngắn dùng search list.
- A, AAAA và chuỗi CNAME, nếu có.

Nếu dig trả lời đúng nhưng ứng dụng vẫn lỗi, nguyên nhân có thể nằm ở /etc/hosts, NSS order, cache hệ điều hành, cache riêng của trình duyệt, proxy hoặc DNS mã hóa của ứng dụng. Trên hệ điều hành khác Linux, dùng công cụ tương ứng; getent là ví dụ Linux, không phải lệnh đa nền tảng.

## Lần theo delegation khi resolver không tìm được tên

**dig +trace api.example.net. A** gửi các truy vấn iterative từ root xuống các zone con. Dùng kết quả để kiểm tra root referral, NS của TLD, delegation của domain và câu trả lời authoritative. Nếu một bước chỉ tới nameserver không reachable hoặc không authoritative cho zone được delegate, cần sửa delegation hoặc máy chủ đó.

+trace thường tự hỏi root và các nameserver authoritative; nó không đi qua cùng cache, DNSSEC policy hay split-horizon view của recursive resolver đang được ứng dụng dùng. Do đó, +trace thành công không chứng minh resolver nội bộ sẽ trả lời giống vậy.

Với từng authoritative server, hỏi trực tiếp type cần thiết và xem AA, Answer, Authority, NS và glue. Kiểm tra target của CNAME, địa chỉ của nameserver, SOA serial và thời hạn TTL. Nếu zone con vừa được tạo, parent cần delegation đúng; chỉ thêm A ở zone con chưa đủ để toàn Internet biết phải hỏi server nào.

## Tách DNSSEC khỏi lỗi dữ liệu thông thường

Dùng **dig +dnssec @resolver api.example.net. A** để yêu cầu các dữ liệu DNSSEC liên quan trong response. Đây không phải bằng chứng client tự xác thực chữ ký; cờ AD nếu có là lời xác nhận của resolver mà client phải tin.

Nếu normal query trả SERVFAIL nhưng truy vấn chẩn đoán có CD (Checking Disabled) trả dữ liệu, đó là manh mối có thể liên quan DNSSEC validation. Ví dụ có thể là chữ ký hết hạn, DS/DNSKEY không khớp hoặc cấu hình chain sai. Dữ liệu nhận được khi bỏ validation không nên dùng như câu trả lời đáng tin; hãy kiểm tra chain và Extended DNS Error (EDE) nếu resolver cung cấp.

EDE có thể cho biết thêm nguyên nhân như DNSSEC Bogus, stale answer hoặc policy, nhưng nó chỉ là dữ liệu chẩn đoán. Nếu không được bảo vệ bằng transport tin cậy hoặc DNSSEC, EDE có thể bị giả mạo; không để nó thay đổi xử lý protocol.

## So sánh UDP và TCP khi có timeout

DNS cổ điển dùng cả UDP và TCP. **dig +tcp @resolver api.example.net. A** ép truy vấn chạy qua TCP port 53. Nếu TCP thành công còn UDP thất bại, hãy kiểm tra firewall, NAT, MTU, fragmentation hoặc middlebox trên đường UDP. Với response lớn, server có thể đặt TC=1 để client thử TCP; chặn TCP/53 có thể làm hỏng các câu trả lời lớn dù query nhỏ vẫn hoạt động.

Một timeout không chỉ có nghĩa “DNS server chết”. Có thể packet đi tới nhưng response bị chặn, authoritative server không reachable, transport thất bại, resolver đang backoff/cache lỗi hoặc ứng dụng hỏi một resolver khác. Hỏi nhiều resolver công cộng để so kết quả có thể làm thay đổi privacy và policy; chỉ làm trong môi trường bạn được phép kiểm tra.

## Đọc Extended DNS Error như manh mối

RCODE SERVFAIL gom nhiều nguyên nhân vào một mã. Khi có EDNS EDE, resolver có thể thêm mã như **DNSSEC Bogus**, **Stale Answer**, hoặc thông tin chẩn đoán khác. EDE không thay thế RCODE và không phải mọi resolver hay client đều gửi hoặc hiển thị nó.

Một số resolver có thể trả stale data khi authoritative servers đang lỗi để tăng khả năng phục vụ. Khi ấy câu trả lời có thể dùng được nhưng cũ; kiểm tra TTL, EDE và resolver policy thay vì cho rằng dữ liệu vừa được đọc từ authoritative server.

## Một quy trình ngắn để khoanh vùng

1. Ghi đầy đủ QNAME, QTYPE, resolver, thời điểm, mạng/VPN và RCODE.
2. Hỏi API hệ điều hành, rồi hỏi trực tiếp resolver bằng tên tuyệt đối có dấu chấm cuối.
3. Thử từng RR type liên quan; phân biệt NXDOMAIN với NODATA.
4. Nếu gặp lỗi, chạy +trace để kiểm tra delegation và hỏi từng authoritative server.
5. Nếu nghi DNSSEC, so response bình thường với truy vấn có DNSSEC/CD và đọc EDE nếu có.
6. Nếu nghi transport, so UDP với TCP; không kết luận chỉ từ một lần thử.
7. Sau khi sửa zone, kiểm tra TTL của cache dương, cache âm và cache lỗi; cache ở ứng dụng có thể độc lập.

## Tự kiểm tra

**Tạo AAAA cho một tên nhưng ứng dụng vẫn báo NXDOMAIN. Vì sao?**

Có thể ứng dụng đang hỏi một tên khác do search list, query vào resolver khác, hoặc cache NXDOMAIN cũ. Ghi QNAME và resolver thực tế; hỏi tên tuyệt đối có dấu chấm cuối và so riêng A/AAAA.

**dig +trace tìm được A nhưng resolver của công ty trả SERVFAIL. Bước nào có thể khác nhau?**

Resolver công ty có thể áp policy riêng, cache lỗi, không liên hệ được authoritative server, hoặc từ chối DNSSEC chain. +trace không dùng cùng cache hay policy; so từng delegation và xem EDE nếu có.

**TCP query thành công nhưng UDP query timeout. Điều đó gợi ý gì?**

DNS service có thể hoạt động nhưng UDP trên đường đi bị lọc hoặc mất do NAT, MTU, fragmentation hay middlebox. Kiểm tra đường UDP và network path; đừng kết luận toàn bộ DNS server ngừng hoạt động.

## Đọc tiếp

- [DNS: tên, vùng quản trị và cache](../dns-resolution-and-caching/)
- [DNS recursive resolver và delegation](../dns-recursive-resolution-delegation/)
- [Phân giải tên cục bộ và tìm dịch vụ](../local-name-resolution-and-service-discovery/)

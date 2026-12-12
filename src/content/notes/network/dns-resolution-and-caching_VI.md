---
title: "DNS: tên, vùng quản trị và cache"
category: "Network"
tags: ["network", "dns", "name resolution", "cache"]
description: "Hiểu DNS như một cơ sở dữ liệu phân tán: tên nằm trong cây nào, ai có quyền trả lời và vì sao câu trả lời cũ còn trong cache."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Negative Caching of DNS Resolution Failures (RFC 9520)"
    url: "https://www.rfc-editor.org/rfc/rfc9520.html"
  - title: "DNS Query Name Minimisation to Improve Privacy (RFC 9156)"
    url: "https://www.rfc-editor.org/rfc/rfc9156.html"
updated: 2026-10-28
translationKey: "network/dns-resolution-and-caching"
---

DNS thường được giới thiệu như cách đổi tên miền thành địa chỉ IP. Cách nói đó đúng nhưng chưa đủ: DNS còn là một cơ sở dữ liệu phân tán có cấu trúc, một giao thức để hỏi dữ liệu, và một hệ thống cache giúp hàng triệu ứng dụng không phải hỏi lại từ đầu mỗi lần.

Điểm cần giữ trong đầu là DNS trả lời câu hỏi về dữ liệu gắn với một tên. Nó không mở kết nối tới máy chủ và cũng không bảo đảm địa chỉ vừa nhận còn hoạt động.

## DNS lưu dữ liệu theo cây tên

Tên miền gồm các nhãn phân cách bằng dấu chấm. Đọc từ phải sang trái là đi từ phần tổng quát tới phần cụ thể: trong **api.shop.example.**, root nằm sau dấu chấm cuối, **example** là miền cấp cao hơn, **shop** là miền con và **api** là nhãn cụ thể hơn.

Dấu chấm cuối biểu thị tên đầy đủ từ root, tức FQDN. Nếu bỏ dấu chấm, phần mềm resolver có thể thử nối tên với một hoặc nhiều search domain. Chẳng hạn, tên ngắn **db** trong một mạng công ty có thể được thử lần lượt thành **db.prod.example.** rồi **db.example.**. Đây là tiện ích cấu hình phía máy khách, không phải quy tắc làm thay đổi bản ghi trong DNS công cộng. Search list sai hoặc quá rộng có thể làm ứng dụng hỏi nhầm tên.

Tên DNS không phân biệt chữ hoa và chữ thường khi so khớp. Mỗi nhãn tối đa 63 octet; tên được mã hóa trên dây có giới hạn 255 octet. Tên quốc tế hóa thường được ứng dụng chuyển thành dạng ASCII A-label bằng IDNA trước khi gửi truy vấn DNS; chuỗi Unicode người dùng nhìn thấy và chuỗi trên dây không nhất thiết giống nhau.

## Domain và zone là hai góc nhìn khác nhau

**Domain** nói về một nhánh trong cây tên. **Zone** nói về phần dữ liệu mà một tổ chức hoặc nhóm máy chủ chịu trách nhiệm quản trị độc lập. Một domain có thể trải qua nhiều zone: **example.** có thể ủy quyền **shop.example.** cho một đội khác, rồi đội đó tiếp tục ủy quyền **eu.shop.example.**.

Bản ghi **NS** ở zone cha tạo điểm delegation sang zone con. Resolver nhận referral, rồi hỏi nameserver của zone con. Nếu tên của nameserver nằm bên trong chính zone đang được ủy quyền, như **ns1.shop.example.**, resolver cần địa chỉ kèm theo trong referral để liên hệ được với nó. Địa chỉ đó gọi là **glue**. Glue giúp phá vòng phụ thuộc; nó là dữ liệu hỗ trợ tìm đường, không thay thế câu trả lời có thẩm quyền của zone sở hữu địa chỉ nameserver.

Máy chủ authoritative trả lời dựa trên dữ liệu của zone mà nó phục vụ. Một secondary authoritative nhận bản sao zone từ primary qua AXFR hoặc IXFR. Primary/secondary mô tả cách dữ liệu được phân phối và quản trị; chúng không có nghĩa primary luôn xử lý mọi truy vấn của người dùng.

## Resolver, authoritative server và ứng dụng

Khi ứng dụng cần địa chỉ, thường có nhiều bước:

1. Ứng dụng gọi API phân giải tên của hệ điều hành.
2. Hệ điều hành có thể kiểm tra cache cục bộ, file hosts hoặc các nguồn theo cấu hình NSS.
3. Stub resolver gửi câu hỏi tới recursive resolver được cấu hình bởi mạng, VPN, thiết bị hoặc ứng dụng.
4. Recursive resolver trả kết quả từ cache; nếu chưa có, nó tìm referral qua cây DNS rồi hỏi authoritative server phù hợp.
5. Kết quả được trả về cho ứng dụng, sau đó ứng dụng mới thử kết nối bằng TCP, UDP hoặc giao thức khác.

Các tầng có thể được gộp trong cùng một tiến trình hoặc máy chủ, nhưng vai trò vẫn khác nhau. Stub thường chuyển câu hỏi; recursive resolver chịu trách nhiệm hoàn tất việc tìm kiếm; authoritative server trả dữ liệu của zone mình quản lý. Một server có thể vừa authoritative vừa recursive, nhưng mở recursion cho mọi người dùng Internet thường tạo rủi ro lạm dụng và khuếch đại lưu lượng.

## Cache giữ kết quả đến hết TTL

Mỗi RR có TTL, tính bằng giây. TTL là khoảng tối đa mà dữ liệu được phép dùng lại trong cache, không phải lời hứa rằng dữ liệu sẽ còn đúng hoặc máy chủ còn khỏe trong suốt thời gian đó.

Giả sử resolver lấy địa chỉ **203.0.113.8** lúc 10:00 với TTL 300 giây. Một máy khách hỏi lúc 10:02 có thể nhận lại cùng địa chỉ với TTL còn khoảng 180 giây. Nếu chủ zone đổi địa chỉ lúc 10:03, cache chưa hết hạn vẫn có thể trả địa chỉ cũ đến khi TTL của bản ghi đó về 0. Đây là nhất quán có độ trễ, không phải lỗi truyền gói.

Khi chuẩn bị đổi địa chỉ, quản trị viên đôi khi giảm TTL trước, chờ TTL cũ hết, rồi mới đổi dữ liệu. Nếu giảm TTL và đổi ngay, cache đã lấy bản ghi với TTL cũ vẫn giữ bản ghi đến hạn cũ. TTL thấp cũng làm tăng số truy vấn và tải lên authoritative server; không nên mặc định đặt TTL rất thấp cho mọi bản ghi.

Cache còn nhớ câu trả lời âm:

- **NXDOMAIN**: tên được hỏi không tồn tại.
- **NOERROR/NODATA**: tên tồn tại nhưng không có RRset đúng loại được hỏi, ví dụ có A nhưng không có AAAA.
- Lỗi phân giải tạm thời cũng được cache theo RFC 9520: resolver phải giữ lỗi ít nhất 1 giây và tối đa 5 phút. Chúng không đồng nghĩa với NXDOMAIN, và có thời hạn riêng với cache câu trả lời âm.

Với câu trả lời âm, SOA trong phần authority thường cung cấp giới hạn TTL để cache. Quy tắc chi tiết về NXDOMAIN, NODATA và cache lỗi khác nhau; không nên suy luận “chưa có dữ liệu trong câu trả lời” thành “tên chắc chắn không tồn tại”.

## Một lần tra cứu không tạo tính nhất quán tức thì

Nếu một bản ghi bị xóa hoặc thay đổi ở authoritative server, resolver vẫn có thể có bản sao cũ hợp lệ theo TTL. Nếu nhiều lớp cache cùng tham gia, thời điểm các lớp làm mới có thể khác nhau. Vì vậy, sau một thay đổi DNS, cần kiểm tra đúng resolver mà máy khách đang sử dụng và chờ TTL liên quan; hỏi một nameserver khác không chứng minh cache của ứng dụng đã cập nhật.

DNS cũng không chọn ứng dụng phải kết nối bằng địa chỉ nào trong mọi tình huống. Máy có thể có nhiều A/AAAA, ứng dụng chọn địa chỉ theo thuật toán riêng, mạng có thể không route được địa chỉ đó, và kết nối TLS còn cần xác thực tên máy chủ. Có bản ghi đúng không đồng nghĩa dịch vụ truy cập được.

## Riêng tư trong quá trình phân giải

Recursive resolver cần biết tên đầy đủ để tìm câu trả lời cuối. Với **QNAME minimization**, resolver gửi cho từng nameserver chỉ phần tên cần thiết để nhận referral, rồi mới gửi thêm nhãn khi đi sâu hơn. Cách này giảm lượng thông tin lộ cho root và TLD, nhưng không giấu tên đầy đủ khỏi recursive resolver mà người dùng đã hỏi; nó cũng có giới hạn vận hành và có thể cần thêm truy vấn.

## Tự kiểm tra

**Một ứng dụng hỏi A cho api.example. và nhận NOERROR nhưng Answer rỗng. Có thể kết luận example không tồn tại không?**

Không. Tên có thể tồn tại nhưng không có A record; có thể có AAAA hoặc loại record khác. Đây là NODATA, khác NXDOMAIN. Cần xem SOA/authority và hỏi đúng loại record.

**Quản trị viên đổi địa chỉ lúc 14:00. Vì sao một người dùng vẫn nhận địa chỉ cũ lúc 14:04?**

Resolver có thể đã cache bản ghi với TTL còn hạn. Thay đổi ở zone authoritative không thu hồi các bản sao cache đã phát hành. Kiểm tra TTL, recursive resolver cụ thể và cache của hệ điều hành hoặc ứng dụng.

**Có A record đúng nhưng kết nối không thành công. Vì sao DNS chưa đủ để giải thích lỗi?**

DNS chỉ cung cấp dữ liệu. Route, firewall, cổng dịch vụ, trạng thái server, lựa chọn IPv4/IPv6, TLS và cấu hình ứng dụng vẫn có thể gây lỗi sau bước phân giải.

## Đọc tiếp

- [DNS recursive resolver và delegation](../dns-recursive-resolution-delegation/)
- [DNS record, query và rủi ro bảo mật](../dns-records-protocol-security/)
- [Chẩn đoán DNS: NXDOMAIN, SERVFAIL và cache](../dns-troubleshooting-nxdomain-servfail/)

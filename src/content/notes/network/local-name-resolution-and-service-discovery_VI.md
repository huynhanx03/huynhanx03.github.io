---
title: "Phân giải tên cục bộ và tìm dịch vụ"
category: "Network"
tags: ["network", "dns", "mdns", "llmnr", "service discovery"]
description: "Lần theo cách hệ điều hành tìm tên và khám phá dịch vụ, từ DNS phân cấp đến mDNS, LLMNR và DNS64."
sources:
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Link-Local Multicast Name Resolution (LLMNR) (RFC 4795)"
    url: "https://www.rfc-editor.org/rfc/rfc4795.html"
  - title: "Multicast DNS (RFC 6762)"
    url: "https://www.rfc-editor.org/rfc/rfc6762.html"
  - title: "DNS-Based Service Discovery (RFC 6763)"
    url: "https://www.rfc-editor.org/rfc/rfc6763.html"
  - title: "DNS64: DNS Extensions for Network Address Translation from IPv6 Clients to IPv4 Servers (RFC 6147)"
    url: "https://www.rfc-editor.org/rfc/rfc6147.html"
  - title: "IPv6 Addressing of IPv4/IPv6 Translators (RFC 6052)"
    url: "https://www.rfc-editor.org/rfc/rfc6052.html"
updated: 2026-10-28
translationKey: "network/local-name-resolution-and-service-discovery"
---

Khi gõ tên máy in trong ứng dụng, máy tính không nhất thiết gửi ngay một truy vấn đến DNS công cộng. Hệ điều hành có thể kiểm tra cấu hình tên cục bộ, cache, DNS theo mạng đang kết nối, rồi mới dùng cơ chế khám phá trên đường truyền cục bộ. Muốn chẩn đoán đúng, cần biết **ứng dụng hỏi tên nào, hệ điều hành tra ở đâu, và câu trả lời thuộc phạm vi mạng nào**.

## Một tên đi qua hệ điều hành như thế nào?

Ứng dụng thường gọi resolver của hệ điều hành thay vì tự đọc DNS packet. Trên Linux, `getent hosts printer` đi qua Name Service Switch (NSS); cấu hình trong `/etc/nsswitch.conf` quyết định các nguồn như `files`, `resolve`, hoặc `dns` được thử theo thứ tự nào. `/etc/hosts` là một nguồn cục bộ thường có mặt, nhưng thứ tự chính xác tùy bản phân phối và cấu hình. Vì thế một truy vấn thành công qua `getent` chưa chứng minh DNS server có bản ghi đó.

Nếu máy dùng `systemd-resolved`, `resolvectl status` cho biết DNS server và domain gắn với từng network link; `resolvectl query printer` hỏi theo cơ chế mà dịch vụ đó cấu hình. VPN có thể thêm một DNS server và một domain riêng, để tên nội bộ chỉ được gửi qua đường VPN. Đây là **split DNS**: cùng một tên có thể cho câu trả lời khác nhau tùy nguồn truy vấn hoặc mạng đang kết nối. Điều này giúp giữ tên nội bộ khỏi DNS công cộng, nhưng cũng khiến một truy vấn từ máy khác không đủ để tái hiện lỗi.

Lệnh `dig printer.example` thường hỏi DNS trực tiếp, không đi qua toàn bộ thứ tự NSS giống ứng dụng. Khi so sánh, hãy dùng `getent` để xem kết quả theo đường của hệ điều hành, `resolvectl` để xem cấu hình của systemd-resolved nếu có, và `dig @server name type` để kiểm tra một DNS server cụ thể.

## LLMNR và mDNS

LLMNR gửi câu hỏi tên trong phạm vi link cục bộ, thường qua UDP multicast; chuẩn cũng định nghĩa TCP cho một số tình huống. Nó hữu ích khi máy không có DNS server dùng chung, nhưng không có delegation từ root và không mang theo chuỗi xác thực của DNS công cộng. RFC 4795 cũng cảnh báo không nên xem câu trả lời LLMNR là danh tính đáng tin cậy.

mDNS dùng định dạng message DNS trên multicast IP trong cùng link. Theo RFC 6762, tên kết thúc bằng `.local.` thuộc không gian tên link-local; IPv4 dùng `224.0.0.251`, IPv6 dùng `ff02::fb`, và cổng UDP là 5353. Máy có thể tự trả lời cho tên của mình mà không cần authoritative server trung tâm. Khi hai máy muốn dùng cùng tên, cơ chế probing và conflict detection giúp phát hiện va chạm; nó không giải quyết tên trùng giữa các link khác nhau.

DNS Service Discovery (DNS-SD) dùng các RR DNS để tìm **dịch vụ**, không chỉ tìm địa chỉ máy. Ví dụ, client muốn tìm máy in IPP có thể hỏi PTR cho `_ipp._tcp.local.`. Kết quả trỏ tới tên instance như `Office Printer._ipp._tcp.local.`; truy vấn SRV tiếp theo cho biết host và port, còn TXT chứa thuộc tính do dịch vụ quy định. Client sau đó tra A/AAAA của host. Từng bước có vai trò riêng: PTR liệt kê instance, SRV chỉ nơi kết nối, TXT mô tả tùy chọn, A/AAAA ánh xạ host sang địa chỉ.

DNS-SD có thể chạy trên mDNS trong mạng gia đình, hoặc dùng DNS unicast trong mạng có zone được quản trị. TXT là metadata, không phải bằng chứng rằng dịch vụ hay máy chủ đã được xác thực. Client vẫn phải dùng xác thực phù hợp ở tầng ứng dụng khi dữ liệu hoặc thông tin đăng nhập có giá trị.

## Chọn đúng nguồn tên

Ứng dụng có thể lấy kết quả từ DNS unicast, mDNS, LLMNR, file hosts hoặc cơ chế của hệ điều hành. Thứ tự tra cứu phụ thuộc OS và cấu hình. Nếu hai nguồn cùng trả lời một tên, khác biệt về thứ tự và trust có thể dẫn đến kết quả bất ngờ. Mạng doanh nghiệp thường vô hiệu hóa hoặc giới hạn một số cơ chế multicast khi chúng không cần thiết.

Kẻ ở cùng link có thể gửi câu trả lời giả trước thiết bị thật và dụ client kết nối nhầm máy. Đây là lý do câu trả lời local-name không nên dùng làm danh tính. Dùng TLS với kiểm tra tên chứng thư hoặc cơ chế xác thực ứng dụng cho dịch vụ nhạy cảm; giới hạn multicast và tắt LLMNR/mDNS ở nơi không cần theo chính sách mạng.

## DNS64 trong mạng IPv6-only

Một máy IPv6-only có thể cần truy cập server chỉ có địa chỉ IPv4. DNS64 nhận câu hỏi AAAA; nếu domain chỉ có A, nó có thể tạo một AAAA tổng hợp bằng cách ghép địa chỉ IPv4 vào prefix NAT64. Gói IPv6 tới địa chỉ tổng hợp được translator NAT64 chuyển tiếp tới server IPv4. DNS64 giúp client IPv6 tìm đường tới dịch vụ IPv4, nhưng địa chỉ tổng hợp không phải AAAA gốc do chủ domain công bố.

DNS64 không thay A bằng AAAA một cách mù quáng. Với truy vấn AAAA, nó kiểm tra AAAA thật trước; nếu tìm thấy địa chỉ AAAA dùng được, DNS64 trả câu trả lời DNS bình thường. Nếu gặp CNAME hoặc DNAME, nó theo chuỗi tới bản ghi kết thúc; chỉ khi kết quả có A nhưng không có AAAA dùng được thì mới tổng hợp AAAA. RR tổng hợp nằm trong Answer section; Additional section được giữ nguyên, nên client có thể phải hỏi thêm. TTL của AAAA tổng hợp bị giới hạn bởi TTL của A gốc và SOA trong câu trả lời phủ định AAAA.

Prefix không mặc định luôn là `/96`. [RFC 6052](https://www.rfc-editor.org/rfc/rfc6052.html) cho phép các độ dài `/32`, `/40`, `/48`, `/56`, `/64` và `/96`; độ dài cụ thể phải khớp cấu hình của DNS64 và NAT64. Prefix dùng chung `64:ff9b::/96` bị giới hạn với địa chỉ IPv4 toàn cục; triển khai cần ánh xạ địa chỉ IPv4 không toàn cục thường dùng prefix riêng của mạng. Vì vậy không thể nhìn một AAAA tổng hợp rồi mặc định tách 32 bit cuối thành địa chỉ IPv4 nếu chưa biết prefix.

PTR ngược cho một địa chỉ IPv6 nằm trong prefix DNS64 cũng cần quy tắc riêng. Tùy thiết kế, DNS64 có thể trả lời tại chỗ cho prefix của mạng hoặc tạo CNAME sang tên reverse IPv4 tương ứng; với prefix không thuộc cấu hình NAT64, truy vấn phải đi theo DNS thông thường. Trên máy có nhiều card hoặc nhiều đường mạng, địa chỉ AAAA tổng hợp chỉ đi được qua đường có NAT64 tương ứng với prefix đó; dùng câu trả lời lấy từ mạng này trên interface khác có thể thất bại.

DNSSEC và DNS64 cần được thiết kế cùng nhau: AAAA tổng hợp không phải RRset được chủ domain ký. Nếu endpoint tự xác thực chữ ký gốc, nó có thể từ chối câu trả lời tổng hợp. Nếu resolver DNS64 thực hiện validation và chế độ query cho phép tổng hợp, nó phải xác thực câu trả lời phủ định cho AAAA trước khi truy vấn A; nếu cả câu trả lời phủ định và A đều hợp lệ, resolver mới có thể tổng hợp theo quy tắc tương ứng. Ví dụ, khi client yêu cầu DNSSEC data bằng các bit DO và CD, validating DNS64 không tổng hợp mà trả dữ liệu gốc để client tự xác thực và xử lý DNS64. Bỏ bước kiểm tra AAAA có thể làm yếu mục đích của DNSSEC. Khi chẩn đoán, hãy kiểm tra riêng AAAA gốc, A gốc, prefix NAT64, trạng thái DNS64, hành vi xác thực DNSSEC và đường đi qua translator.

## DNS không phải bộ cân bằng tải

Một domain có thể có nhiều A/AAAA. Máy chủ DNS đôi khi đổi thứ tự các địa chỉ qua các câu trả lời (round-robin), còn một số resolver sắp thứ tự dựa trên mạng client. Cách này có thể phân tán lượt chọn, nhưng cache giữ câu trả lời trong TTL và client được tự chọn địa chỉ; vì vậy nó không đo tải máy chủ, không bảo đảm phân phối đều, cũng không chọn chắc chắn đường mạng ngắn nhất. Muốn điều phối theo sức khỏe hay tải, cần một lớp cân bằng tải hoặc cơ chế định tuyến phù hợp.

## Phân biệt với LDAP

DNS phân phối RR đã biết theo tên; LDAP hỗ trợ tìm kiếm entry và attribute theo filter trong một directory tree. DNS-SD có thể giúp tìm endpoint của dịch vụ, còn LDAP có thể lưu danh bạ người dùng hoặc thông tin tổ chức. Chúng có thể phối hợp nhưng không thay thế nhau.

## Tự kiểm tra

**Tìm thấy `printer.local` có nghĩa đã xác thực đúng máy in?** Không. Nó chỉ cho biết một thiết bị trên link đã trả lời theo cơ chế local-name.

**DNS-SD chỉ tìm địa chỉ IP?** Không. Nó có thể chỉ ra loại dịch vụ, instance, host, port và metadata để client tiếp tục kết nối.

**mDNS là một phần của delegation root/TLD?** Không. Nó hoạt động trong phạm vi link cục bộ.

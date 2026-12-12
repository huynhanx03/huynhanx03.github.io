---
title: "DNS message, zone transfer và dynamic update"
category: "Network"
tags: ["network", "dns", "edns", "zone", "update"]
description: "Đọc cấu trúc DNS trên dây, theo dõi TCP fallback và hiểu cách cập nhật hoặc sao chép zone an toàn."
sources:
  - title: "Domain Names - Implementation and Specification (RFC 1035)"
    url: "https://www.rfc-editor.org/rfc/rfc1035.html"
  - title: "Domain Names - Concepts and Facilities (RFC 1034)"
    url: "https://www.rfc-editor.org/rfc/rfc1034.html"
  - title: "Negative Caching of DNS Queries (RFC 2308)"
    url: "https://www.rfc-editor.org/rfc/rfc2308.html"
  - title: "Clarifications to the DNS Specification (RFC 2181)"
    url: "https://www.rfc-editor.org/rfc/rfc2181.html"
  - title: "Internationalized Domain Names for Applications (IDNA): Definitions and Document Framework (RFC 5890)"
    url: "https://www.rfc-editor.org/rfc/rfc5890.html"
  - title: "Internationalized Domain Names in Applications (IDNA): Protocol (RFC 5891)"
    url: "https://www.rfc-editor.org/rfc/rfc5891.html"
  - title: "IPv4 Address Blocks Reserved for Documentation (RFC 5737)"
    url: "https://www.rfc-editor.org/rfc/rfc5737.html"
  - title: "Reserved Top Level DNS Names (RFC 2606)"
    url: "https://www.rfc-editor.org/rfc/rfc2606.html"
  - title: "DNS Extensions to Support IP Version 6 (RFC 3596)"
    url: "https://www.rfc-editor.org/rfc/rfc3596.html"
  - title: "Extension Mechanisms for DNS (EDNS(0)) (RFC 6891)"
    url: "https://www.rfc-editor.org/rfc/rfc6891.html"
  - title: "DNS Name Server Identifier (NSID) Option (RFC 5001)"
    url: "https://www.rfc-editor.org/rfc/rfc5001.html"
  - title: "Secret Key Transaction Authentication for DNS (TSIG) (RFC 8945)"
    url: "https://www.rfc-editor.org/rfc/rfc8945.html"
  - title: "Indicating Resolver Support of DNSSEC (RFC 3225)"
    url: "https://www.rfc-editor.org/rfc/rfc3225.html"
  - title: "DNS IANA Considerations (RFC 6895)"
    url: "https://www.rfc-editor.org/rfc/rfc6895.html"
  - title: "Secret Key Establishment for DNS (TKEY RR) (RFC 2930)"
    url: "https://www.rfc-editor.org/rfc/rfc2930.html"
  - title: "DNS Transport over TCP - Implementation Requirements (RFC 7766)"
    url: "https://www.rfc-editor.org/rfc/rfc7766.html"
  - title: "DNS Zone Transfer Protocol (AXFR) (RFC 5936)"
    url: "https://www.rfc-editor.org/rfc/rfc5936.html"
  - title: "Incremental Zone Transfer in DNS (RFC 1995)"
    url: "https://www.rfc-editor.org/rfc/rfc1995.html"
  - title: "A Mechanism for Prompt Notification of Zone Changes (DNS NOTIFY) (RFC 1996)"
    url: "https://www.rfc-editor.org/rfc/rfc1996.html"
  - title: "Dynamic Updates in the Domain Name System (RFC 2136)"
    url: "https://www.rfc-editor.org/rfc/rfc2136.html"
  - title: "Secure Domain Name System (DNS) Dynamic Update (RFC 3007)"
    url: "https://www.rfc-editor.org/rfc/rfc3007.html"
  - title: "DNS Serial Number Arithmetic (RFC 1982)"
    url: "https://www.rfc-editor.org/rfc/rfc1982.html"
updated: 2026-10-29
translationKey: "network/dns-message-zones-and-updates"
---

Một response DNS có thể chỉ vài chục byte nhưng chứa nhiều lớp thông tin: câu hỏi gốc, trạng thái xử lý, câu trả lời, delegation và dữ liệu phụ giúp client đi tiếp. Cùng một định dạng message còn được tái sử dụng cho zone transfer, NOTIFY và dynamic update.

Đọc được message theo từng trường giúp phân biệt “server không biết”, “server từ chối”, “câu trả lời bị cắt” và “đang nhận referral”.

## Header cố định dài 12 byte

| Trường | Kích thước | Vai trò |
| --- | --- | --- |
| ID | 16 bit | Ghép response với query đang chờ; phải kết hợp với các thông tin khác để khớp an toàn. |
| Flags | 16 bit | QR, opcode, AA, TC, RD, RA, Z, AD, CD và RCODE. |
| QDCOUNT | 16 bit | Số câu hỏi. Truy vấn thông thường có một question. |
| ANCOUNT | 16 bit | Số RR trong Answer. |
| NSCOUNT | 16 bit | Số RR trong Authority; tùy message, trường này có thể mang nghĩa khác. |
| ARCOUNT | 16 bit | Số RR trong Additional; có thể chứa OPT của EDNS. |

Trong query thông thường, QR=0; response đặt QR=1. Opcode QUERY là 0, DNS NOTIFY là 4 và DNS UPDATE là 5. RCODE biểu thị kết quả như NOERROR, FORMERR, SERVFAIL, NXDOMAIN hoặc REFUSED; EDNS mở rộng khả năng mang mã lỗi.

Các cờ không thay thế nội dung section. RD cho biết client yêu cầu recursion, RA cho biết server có hỗ trợ, AA đánh dấu câu trả lời authoritative, TC báo message bị cắt. AD/CD liên quan tới DNSSEC validation và phải được hiểu trong quan hệ tin cậy giữa client với resolver.

## Question, RR và các section

### Question mô tả điều truy vấn muốn biết

Question section có số entry bằng QDCOUNT; thông thường một truy vấn có một Question. Mỗi Question gồm tên cần hỏi, loại dữ liệu và class:

| Trường | Kích thước | Ý nghĩa |
| --- | --- | --- |
| QNAME | Thay đổi | Tên miền cần tra; dùng dạng label trên dây đã mô tả ở trên. |
| QTYPE | 16 bit | Loại record cần tìm, chẳng hạn A=`00 01`, AAAA=`00 1c`. |
| QCLASS | 16 bit | Class cần tìm; truy vấn Internet thông thường dùng IN=`00 01`. |

Với tên `www.example.com.` chưa dùng compression, QNAME dài 17 byte. QTYPE A chiếm hai byte `00 01`, QCLASS IN chiếm `00 01`, nên Question dài 21 byte. Không có TTL ở đây: Question nêu câu hỏi, chứ chưa phải câu trả lời có thể lưu cache. DNS UPDATE dùng cùng hình dạng ba trường trong Zone section, nhưng tên trường và ý nghĩa đổi thành ZNAME, ZTYPE và ZCLASS để chỉ zone cần cập nhật.

### Resource Record mô tả một mẩu dữ liệu

Một **resource record (RR)** gắn dữ liệu với một owner name. Hình 11-8 cho thấy phần cố định và phần biến độ dài:

| Trường | Kích thước | Ý nghĩa |
| --- | --- | --- |
| NAME | Thay đổi | Owner name: tên mà dữ liệu này thuộc về. |
| TYPE | 16 bit | Cách diễn giải RDATA; A=`00 01`, chẳng hạn. |
| CLASS | 16 bit | Class của dữ liệu; Internet thông thường là IN=`00 01`. |
| TTL | 32 bit | Số giây tối đa RR được dùng từ cache trước khi cần hỏi lại nguồn. |
| RDLENGTH | 16 bit | Số byte của RDATA được mã hóa ngay sau trường này. |
| RDATA | Thay đổi | Nội dung phụ thuộc TYPE và CLASS. |

Các số nhiều byte của DNS dùng thứ tự byte mạng: byte có trọng số lớn nhất được gửi trước. Ví dụ một RR loại A chưa dùng compression có thể ghi `www.example.com.` → `192.0.2.42`, TTL 300 giây. NAME chiếm 17 byte; TYPE và CLASS mỗi trường hai byte; TTL 300 (`0x012c`) được ghi `00 00 01 2c`; RDLENGTH là `00 04`; RDATA là bốn byte `c0 00 02 2a`. Toàn RR dài 31 byte. Địa chỉ này thuộc dải dành cho tài liệu, không phải máy chủ thật. RDLENGTH giúp parser biết chính xác vùng RDATA kết thúc ở đâu, nhưng parser vẫn phải diễn giải vùng đó theo TYPE và CLASS; A có bốn byte địa chỉ IPv4, còn record khác có cấu trúc khác.

- **Answer** thường chứa RRset trả lời câu hỏi.
- **Authority** có thể chứa SOA cho negative answer hoặc NS referral.
- **Additional** có thể chứa glue, địa chỉ tiện ích hoặc OPT.

Không phải dữ liệu ở Additional đều là “câu trả lời phụ đáng tin”. Client phải biết loại RR và quy tắc nào cho phép dùng nó. RRset thường là đơn vị xử lý; các record cùng owner, class và type phải có cùng TTL.

## Tên trên dây là chuỗi label có byte độ dài

Trong DNS message, tên miền không được gửi như một chuỗi văn bản ngăn cách bằng dấu chấm. Nó được tách thành các label; trước mỗi label là một byte (octet) ghi số byte dữ liệu theo sau. Tên `www.pearson.com.` trong Hình 11-4 vì thế có ba label thông thường rồi tới label gốc, tức nút root không có tên:

| Phần tên | Octet độ dài | Octet của nội dung | Dạng trên dây |
| --- | --- | --- | --- |
| `www` | `03` = 3 | `77 77 77` | `03 77 77 77` |
| `pearson` | `07` = 7 | `70 65 61 72 73 6f 6e` | `07 70 65 61 72 73 6f 6e` |
| `com` | `03` = 3 | `63 6f 6d` | `03 63 6f 6d` |
| Root | `00` = 0 | Không có | `00` |

Ghép các byte ta được `03 77 77 77 07 70 65 61 72 73 6f 6e 03 63 6f 6d 00`, tổng cộng 17 byte. Dấu chấm trong cách viết giúp ta nhìn ra ranh giới label; trên dây, byte độ dài mới là thứ đánh dấu ranh giới đó. Label rỗng cuối cùng có độ dài 0 và đánh dấu root, nhờ đó tên kết thúc rõ ràng.

Octet độ dài dùng sáu bit thấp cho độ dài label thông thường, nên một label tối đa 63 byte. Tên sau khi khai triển tối đa 255 byte, tính cả các byte độ dài và root. Giới hạn tính theo byte, không phải số ký tự; vì vậy một label chứa Unicode không thể được đo an toàn bằng cách đếm ký tự đang hiển thị. DNS có thể mang các byte nhị phân, còn ứng dụng đặt quy tắc riêng cho loại tên mà nó chấp nhận. Với tên quốc tế hóa, ứng dụng hiểu IDNA chuyển từng label Unicode hợp lệ sang A-label ASCII có tiền tố `xn--` để dùng với DNS; DNS không tự chuyển Unicode hay chạy Punycode. Hình 11-4 cho thấy dạng mã hóa chưa nén.

## Compression pointer tái sử dụng hậu tố đã gửi

Hình 11-5 dùng hai tên `usc.edu.` và `ucla.edu.` để cho thấy message không cần gửi lại hậu tố giống nhau. Để đọc sơ đồ, ta tạm lấy byte đầu tiên của vùng tên làm offset 0:

```text
03 75 73 63 03 65 64 75 00
|  usc  |  |  edu  | root
0       4          8
```

Trong sơ đồ, label `edu` bắt đầu tại offset 4. Hai byte pointer là `c0 04`: hai bit cao `11` đánh dấu pointer, còn 14 bit còn lại mã hóa offset 4. Trong một DNS packet thật, offset luôn tính từ đầu toàn message, không phải đầu QNAME hay section. Ví dụ, DNS header dài 12 byte; nếu QNAME bắt đầu ngay sau header thì `usc.edu.` bắt đầu tại offset 12, còn label `edu` tại offset 16. Pointer thật khi đó là `c0 10`, không phải `c0 04`; tên `ucla.edu.` được mã hóa thành `04 75 63 6c 61 c0 10`. Parser nhảy tới offset 16, đọc `edu` cùng label root ở cuối, nên tên sau khi khai triển là `ucla.edu.`. Pointer tự kết thúc tên hiện tại; không thêm một byte root sau nó.

Trong ví dụ này, `ucla.edu.` cần 10 octet nếu gửi đầy đủ: một byte độ dài cộng bốn byte `ucla`, một byte độ dài cộng ba byte `edu`, rồi một byte root. Dùng `c0 04` thay hậu tố ấy còn 7 octet, tiết kiệm 3 octet. Văn xuôi sách ghi tiết kiệm 4 byte, nhưng con số đó không khớp với phép đếm trực tiếp từ cách mã hóa trên. Người gửi được phép không dùng compression để tạo message, nhưng chương trình nhận phải hiểu pointer. Nếu tên nằm trong RDATA có trường RDLENGTH, độ dài ghi nhận số byte thực sự mã hóa trong message, không phải độ dài của tên sau khi khai triển.

Parser vẫn phải xác thực pointer nằm trong message, theo dõi giới hạn độ dài và tránh vòng lặp. Dữ liệu sau mạng là đầu vào không tin cậy; một offset sai không được làm parser đọc ngoài message hoặc lặp vô hạn.

## EDNS mở rộng message, không xóa giới hạn của đường truyền

DNS cổ điển trên UDP giới hạn message ở 512 byte. EDNS(0) mở rộng giao thức bằng một OPT pseudo-RR trong Additional section. Đây là metadata điều khiển cho một giao dịch DNS, không phải dữ liệu zone: OPT không được lưu trong zone, cache hay chuyển tiếp nguyên xi như RR thường, và một message chỉ được có tối đa một OPT. EDNS là **hop-by-hop**: stub resolver, recursive resolver và authoritative server thương lượng riêng trên từng chặng; mỗi resolver tự tạo OPT cho truy vấn kế tiếp.

OPT có Type 41 và Name là root (`0`). Trường CLASS mang kích thước UDP payload tối đa mà bên gửi có thể nhận; ở đây CLASS không mang nghĩa class IN. Trường TTL bốn byte của RR thường được chia lại thành mã lỗi mở rộng, phiên bản EDNS và cờ. RDATA chứa không hoặc nhiều option có dạng code–length–data:

| Trường OPT | Kích thước | Ý nghĩa |
| --- | ---: | --- |
| NAME | một tên DNS | Bắt buộc là root, mã hóa bằng byte `0`. |
| TYPE | 2 byte | Type 41, nhận diện OPT. |
| CLASS | 2 byte | UDP payload tối đa bên gửi có thể nhận; phải phản ánh khả năng thật của máy nhận. |
| TTL | 4 byte | 8 bit Extended RCODE, 8 bit EDNS Version, rồi 16 bit Flags. Version `0` là EDNS(0); cờ DO cho biết resolver có thể nhận các RR DNSSEC, còn các bit Z chưa được định nghĩa phải gửi bằng 0. |
| RDLENGTH | 2 byte | Tổng độ dài RDATA của các option. |
| RDATA | biến đổi | Một chuỗi option; mỗi option có code 2 byte, length 2 byte và đúng số byte data đã khai báo. |

Sách gọi phần cố định dài 10 byte vì đang đếm từ TYPE tới hết RDLENGTH; trên dây còn một byte `0` của root NAME đứng trước chúng, nên OPT không có option chiếm 11 byte. `RDLENGTH` chỉ tính vùng option, không tính phần cố định. Nếu parser gặp code option không hiểu, nó bỏ qua option đó theo quy tắc EDNS thay vì diễn giải nhầm nó thành record DNS.

EDNS ghép 8 bit Extended RCODE trong OPT với 4 bit RCODE của DNS header để tạo mã 12 bit. Ví dụ `BADVERS` có giá trị đầy đủ 16: OPT mang phần cao `1`, còn header mang phần thấp `0`. Đây là phản hồi khi server không hỗ trợ phiên bản EDNS mà request yêu cầu. Nếu request có OPT hợp lệ, responder EDNS đưa OPT vào response tương ứng. Sách liệt kê các mã lỗi cùng xuất hiện trong DNS, nhưng chúng nằm ở những field khác nhau:

| Mã | Ý nghĩa | Field chứa mã |
| ---: | --- | --- |
| 16 | `BADVERS`: phiên bản EDNS không được hỗ trợ | 12-bit RCODE ghép từ OPT và DNS header |
| 16 | `BADSIG`: chữ ký TSIG không hợp lệ | Error của TSIG RR |
| 17 | `BADKEY`: khóa TSIG không được nhận diện | Error của TSIG RR |
| 18 | `BADTIME`: timestamp nằm ngoài cửa sổ được phép | Error của TSIG RR |
| 19 | `BADMODE`: mode TKEY không được hỗ trợ | Error của TKEY RR |
| 20 | `BADNAME`: tên khóa TKEY bị trùng | Error của TKEY RR |
| 21 | `BADALG`: thuật toán TKEY không được hỗ trợ | Error của TKEY RR |
| 22 | `BADTRUNC`: chữ ký TSIG bị cắt không hợp lệ | Error của TSIG RR |

RFC 6895 xác nhận giá trị 16 bị gán trùng một cách ngoài ý muốn giữa `BADVERS` và `BADSIG`; vì thế không thể đọc một con số lỗi nếu chưa biết nó nằm trong header/OPT hay Error của TSIG/TKEY. Bảng trong sách phản ánh các RFC thời điểm xuất bản; khi đọc packet, vị trí của field quyết định ý nghĩa.

Cờ DO có tên “DNSSEC OK”, nhưng ý nghĩa cụ thể là resolver báo mình **có thể nhận** các RR DNSSEC để xử lý; chỉ có DO không đồng nghĩa dữ liệu đã được xác thực. Validation chữ ký, chuỗi tin cậy và kết quả DNSSEC thuộc quy trình validation riêng.

Các option giúp EDNS mở rộng được mà không phải liên tục sửa cấu trúc RR cố định. Chẳng hạn, NSID dùng option code `3`: client gửi yêu cầu rỗng và server có thể trả về một chuỗi byte định danh do operator chọn. Nó hữu ích khi một địa chỉ anycast đại diện cho nhiều resolver; nhưng NSID chỉ trả lời “server nào đã trả lời”, không xác thực server và cũng không tự được chuyển tiếp từ hop này sang hop khác.

512 byte vì thế là giới hạn của định dạng DNS cổ điển khi không dùng EDNS, không phải giới hạn tuyệt đối của DNS hiện đại. Nhưng quảng bá một kích thước UDP lớn không bảo đảm mạng sẽ chuyển được packet lớn: IP fragmentation, firewall và middlebox có thể làm mất response. Nếu response bị cắt, TC=1 báo rằng client cần lấy đầy đủ dữ liệu bằng transport phù hợp.

## TCP là phần bắt buộc của DNS tổng quát

DNS truyền thống dùng UDP và TCP trên port 53. Resolver có thể bắt đầu bằng UDP; khi nhận TC=1 hoặc cần message lớn, nó thử lại bằng TCP. Các triển khai DNS tổng quát phải hỗ trợ cả UDP lẫn TCP theo RFC 7766, gồm stub resolver, recursive server/forwarder và authoritative server.

Trên TCP, DNS thêm prefix 2 byte cho độ dài message rồi mới tới DNS message. TCP stream có thể chia một message qua nhiều segment hoặc gộp nhiều byte liên tiếp; receiver phải dựa vào prefix, không giả định một segment tương ứng một query. Zone transfer AXFR dùng TCP vì toàn zone có thể rất lớn. DoT, DoH và DoQ là transport có bảo mật riêng; không nhầm chúng với DNS cổ điển chạy trực tiếp trên port 53.

## Zone transfer giữ các authoritative server đồng bộ

Mỗi zone có một SOA tại apex, tức tên gốc của zone. Secondary dùng các trường trong SOA để hỏi xem bản sao của mình có cần cập nhật không.

| Trường SOA | Ý nghĩa khi vận hành |
| --- | --- |
| MNAME | Tên server là nguồn dữ liệu chính của zone theo định nghĩa giao thức. |
| RNAME | Tên miền mã hóa địa chỉ của người chịu trách nhiệm cho zone; ví dụ `hostmaster.example.net.` thường biểu diễn `hostmaster@example.net`. |
| SERIAL | Phiên bản zone 32 bit; mỗi lần sửa zone phải tiến lên. Khi so sánh, dùng serial arithmetic có wrap-around, không so như số nguyên vô hạn. |
| REFRESH | Khoảng chờ trước khi secondary hỏi lại SOA để kiểm tra serial. |
| RETRY | Nếu lần kiểm tra không hoàn tất, khoảng chờ trước khi thử lại. |
| EXPIRE | Giới hạn thời gian secondary có thể tiếp tục giữ bản sao cũ mà chưa kiểm tra được với nguồn chính. Hết hạn thì bản sao không còn được xem là authoritative hợp lệ. |
| MINIMUM | Có ý nghĩa lịch sử như “default TTL”; theo RFC 2308, hiện dùng để giới hạn thời gian cache câu trả lời âm. |

Các trường thời gian được tính bằng giây. Luồng cơ bản là: secondary vừa nạp một zone hợp lệ → chờ REFRESH → hỏi SOA của nguồn chính → nếu serial bằng nhau thì bắt đầu chu kỳ REFRESH mới; nếu truy vấn thất bại thì thử lại sau RETRY; nếu serial mới hơn thì lấy thay đổi bằng IXFR hoặc AXFR. Nếu không thể kiểm tra thành công trong toàn bộ thời gian EXPIRE, secondary phải bỏ bản sao đã lỗi thời thay vì tiếp tục trả lời authoritative như thể nó còn mới. Chi tiết lịch chạy có thể khác theo phần mềm, nhưng ý nghĩa các ngưỡng trong SOA là ranh giới vận hành.

**Đừng nhầm EXPIRE với TTL của bản ghi.** EXPIRE điều khiển thời gian bản sao zone trên secondary còn có thể được tin dùng khi mất liên lạc với nguồn chính; TTL điều khiển resolver khác có thể cache một RR sau khi nhận câu trả lời. Vì vậy tăng EXPIRE có thể giúp secondary chịu được sự cố primary lâu hơn, nhưng cũng cho phép nó phục vụ bản sao cũ lâu hơn.

`MINIMUM` cần đọc theo chuẩn hiện hành, không theo cách gọi lịch sử của một số công cụ. RFC 2308 quy định TTL của SOA trong câu trả lời NXDOMAIN/NODATA được đặt bằng giá trị nhỏ hơn giữa `SOA.MINIMUM` và TTL của chính SOA; đó là thời gian resolver có thể cache kết quả âm. Nó không còn là default TTL chung cho mọi RR dương tính trong zone. Trong master file, `$TTL` cung cấp TTL mặc định cho RR không ghi TTL riêng.

Ví dụ trong output Berkeley mà sách ghi lại có `REFRESH=10800` giây, `RETRY=1800` giây và `EXPIRE=3600000` giây; đây là snapshot lịch sử, không phải cấu hình khuyên dùng hiện nay. Công cụ khi đó in `MINIMUM=300` dưới nhãn “default TTL”; để hiểu cấu hình hiện tại, hãy áp dụng nghĩa negative-caching của RFC 2308 thay vì suy ra TTL mặc định cho mọi câu trả lời.

Trường serial trong SOA đóng vai trò phiên bản; khi so sánh serial, DNS dùng số học tuần tự có wrap-around.

- **AXFR** tải toàn bộ zone; thường dùng khi secondary mới chưa có bản phù hợp.
- **IXFR** gửi các thay đổi kể từ serial mà secondary đang có, nếu server giữ đủ lịch sử.
- **NOTIFY** báo cho secondary rằng có thể đã có thay đổi; secondary tự kiểm tra SOA rồi chọn IXFR hoặc AXFR.

NOTIFY là lời nhắc, không phải bản cập nhật zone và cũng không thay thế kiểm tra serial. Nếu NOTIFY bị mất, refresh timer vẫn là đường dự phòng. Secondary chỉ nên chuyển sang bản zone mới sau khi nhận và kiểm tra dữ liệu transfer thành công.

Luồng trong Hình 11-18 có thể đọc như một giao thức đồng bộ: primary gửi NOTIFY (nếu dùng), secondary hỏi SOA để so serial, rồi yêu cầu AXFR hoặc IXFR. Secondary không sao chép nội dung từ message NOTIFY. Hình 11-23 còn cho thấy trace cũ gửi lại NOTIFY hai lần cách nhau 15 giây; đây là hành vi của capture, không phải một chu kỳ chung cho mọi server. RFC 1996 đề xuất mặc định khoảng 60 giây và tối đa năm lần gửi lại, đồng thời cho phép quản trị viên cấu hình khoảng chờ và số lần thử.

IXFR cũng có một trường hợp đáng chú ý trong Hình 11-21–11-22: nếu serial client gửi đã bằng hoặc mới hơn serial server hiện có, response không rỗng. Server trả một SOA hiện tại duy nhất để báo không có delta cần truyền. Nếu serial cũ và server còn lịch sử thay đổi, nó có thể gửi các delta; nếu không có lịch sử phù hợp, server có thể gửi toàn zone như AXFR. Vì thế “IXFR” mô tả kiểu yêu cầu, còn lượng dữ liệu trả về phụ thuộc trạng thái phiên bản và dữ liệu lịch sử server còn giữ.

Zone transfer có thể tiết lộ danh sách host nội bộ. Cần giới hạn nguồn được phép AXFR/IXFR, xác thực kết nối phù hợp như TSIG khi cần, và không bật transfer rộng chỉ để tiện debug.

## DNS UPDATE thay đổi zone theo điều kiện

DNS UPDATE của RFC 2136 gửi yêu cầu tới authoritative server của zone. Message chỉ cập nhật một zone; có thể có prerequisites để yêu cầu trạng thái hiện tại đúng trước khi thêm hoặc xóa RR. Server đánh giá prerequisites trước, rồi áp dụng tập thay đổi như một thao tác logic duy nhất: nếu điều kiện không đạt, không thực hiện phần update.

Ví dụ muốn đổi **api.example.net.** từ **203.0.113.8** sang **203.0.113.9** mà không ghi đè thay đổi mới của người khác:

1. Đặt prerequisite rằng RRset A hiện chứa đúng **203.0.113.8**.
2. Xóa RR cũ và thêm A mới.
3. Server chỉ chấp nhận thay đổi nếu prerequisite còn đúng lúc xử lý.

Điều kiện này giống compare-and-set: nó tránh tình huống đọc giá trị cũ rồi vô tình ghi đè một cập nhật vừa xảy ra. Update vẫn cần phân quyền; RFC 2136 không tự làm request trở nên đáng tin. Secure Dynamic Update dùng cơ chế xác thực giao dịch như TSIG hoặc SIG(0), cùng chính sách cho biết principal nào được sửa tên nào.

Hình 11-16 cho thấy một trace cụ thể được chia theo các section của DNS UPDATE:

| Section | Nội dung trong trace | Ý nghĩa |
| --- | --- | --- |
| Zone | SOA của `dyn.home` | Xác định zone mà request muốn thay đổi. |
| Prerequisite | RRset CNAME của `vista.dyn.home` không tồn tại (`CLASS=NONE`, TTL 0, RDATA rỗng) | Tránh ghi các địa chỉ A/AAAA vào một tên đang là alias. Đây không phải điều kiện rằng địa chỉ A/AAAA cũ bằng một giá trị cụ thể. |
| Update | Xóa RRset A và AAAA hiện có (`CLASS=ANY`, TTL 0, RDATA rỗng), rồi thêm A và AAAA mới với `CLASS=IN` | Thực hiện việc thay thế dữ liệu; server đánh giá prerequisite trước và xử lý tập update như một thao tác nguyên tử. |
| Response | Transaction ID `0x4089`, RCODE NOERROR | Ghép response với request và báo server chấp nhận cập nhật này. |

Response thành công chỉ xác nhận server nhận update theo chính sách của nó; nó không có nghĩa cache của mọi resolver đã hết TTL hay mọi secondary đã đồng bộ xong.

“Dynamic DNS” của nhà cung cấp cho router gia đình thường là API riêng: client đăng nhập, gửi địa chỉ IP công khai mới và gia hạn tên dịch vụ. Đừng nhầm API đó với opcode DNS UPDATE chuẩn.

## Tự kiểm tra

**EDNS quảng bá UDP payload 4096 byte. Có thể kết luận mọi mạng sẽ chuyển response 4096 byte không?**

Không. Giá trị chỉ nói khả năng nhận của đầu DNS. MTU, fragmentation, firewall hoặc middlebox vẫn có thể làm mất packet; server và client cần xử lý truncation và TCP fallback.

**Trong một response, OPT ghi Extended RCODE `1` còn DNS header ghi RCODE `0`. Mã đầy đủ là gì? Có phải `BADSIG` không?**

Mã đầy đủ là `(1 << 4) | 0 = 16`, tức `BADVERS`. `BADSIG` cũng có số 16 nhưng nằm trong Error field của TSIG RR, nên không thể kết luận hai trạng thái là một.

**Secondary nhận NOTIFY. Nó có nên thay zone ngay bằng nội dung của NOTIFY không?**

Không. NOTIFY chỉ báo rằng zone có thể đổi. Secondary kiểm tra SOA serial, yêu cầu IXFR hoặc AXFR, kiểm tra transfer rồi mới phục vụ phiên bản mới.

**SOA.MINIMUM là `300`, còn TTL của chính SOA là `900`. Theo RFC 2308, resolver được cache câu trả lời NXDOMAIN/NODATA authoritative trong bao lâu?**

TTL của câu trả lời âm là giá trị nhỏ hơn: 300 giây. Đây không phải TTL mặc định cho các RR dương tính thông thường; `$TTL` trong zone file cung cấp giá trị mặc định đó khi cần.

**Hai client cùng muốn cập nhật một RR. Làm sao client tránh ghi đè thay đổi của nhau?**

Dùng prerequisite mô tả trạng thái mong đợi của RRset; chỉ áp dụng xóa/thêm nếu trạng thái vẫn khớp. Đây là cập nhật có điều kiện, không chỉ là “ghi giá trị mới”.

**Một DNS message có header 12 byte và QNAME bắt đầu ngay sau header. Nếu QNAME đầu là `usc.edu.`, label `edu` nằm ở offset nào, và pointer nào có thể mã hóa hậu tố đó trong `ucla.edu.`?**

`usc.edu.` bắt đầu ở offset 12; label `edu` nằm sau label `usc` dài 4 byte, nên bắt đầu ở offset 16. Pointer là `c0 10`: hai bit cao đánh dấu pointer, còn offset 16 thay cho việc gửi lại `edu` và root. Tên thứ hai có dạng byte `04 75 63 6c 61 c0 10`.

**Trong một RR loại A, TTL là `00 00 01 2c`, RDLENGTH là `00 04`, RDATA là `c0 00 02 2a`. Ta đọc được điều gì?**

TTL bằng 300 giây, RDATA dài bốn byte, và địa chỉ IPv4 là `192.0.2.42`. Đây là địa chỉ ví dụ dành cho tài liệu. Ta biết RDATA biểu diễn IPv4 vì TYPE là A; chỉ nhìn độ dài bốn byte thì chưa đủ để suy ra ý nghĩa nếu chưa biết TYPE.

## Đọc tiếp

- [DNS recursive resolver và delegation](../dns-recursive-resolution-delegation/)
- [DNS record, truy vấn và rủi ro bảo mật](../dns-records-protocol-security/)
- [Chẩn đoán DNS: NXDOMAIN, SERVFAIL và cache](../dns-troubleshooting-nxdomain-servfail/)
